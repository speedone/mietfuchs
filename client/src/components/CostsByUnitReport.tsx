// „Kosten je Wohnung“ (#801, PR 5, Entwurf 6.5, E11, E19, E29): je Wohnung und „Ganzes Haus“ die im Kalenderjahr
// abgeflossenen Kosten, getrennt nach Betriebskosten und Erhaltung, davon aus Arbeiten. Seit #1128 ein Bericht der Seite
// „Berichte“ (`costsByUnit`), seit #1144 über mehrere Objekte, mit Filter, Gruppen, Druck und CSV-Datei aus der Seite. Die Zahlen
// rechnet allein der Server (`GET /api/costs-by-unit`, aus dem Bericht der Steuer), je Objekt einmal; weggelassen und addiert wird in
// costsByUnitView.ts. Ein Objekt ohne Gruppen steht da wie vorher: Grafik mit Tabelle, darunter die Positionen je Einheit.
import { Fragment, useMemo, useState } from 'react'
import { api, fmtDate, fmtEuro } from '../api'
import { saveBlob } from '../download'
import { costsByUnitCsv } from '../../../shared/costsByUnitCsv.ts'
import type { CostsByUnit, CostsByUnitRow, Unit } from '../../../shared/types.ts'
import { kindAt } from '../../../shared/unitKind.ts'
import { blockSumLabel, COSTS_COLUMNS, costCells, costsPrint, costsSummaries, costsView, houseText, totalLabel, type CostsBlock, type CostsPart, type CostsView } from '../costsByUnitView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { costsChartOf, workKindLabel } from '../workForm'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import Table from './Table'

export const COSTS_BY_UNIT_INTRO = 'Bei einer Wohnung steht, was nur sie betrifft (direkt zugeordnet, nur sie beteiligt oder „Betrifft“ in der Steuer), alles andere beim ganzen Haus. Nichts wird nach Fläche verteilt.'

export const COSTS_BY_UNIT_SUBTITLE = 'Was je Wohnung im Kalenderjahr bezahlt wurde, mit den Kosten aus eingetragenen Arbeiten.'

// Über so vielen Säulen trägt die Tabelle die Aussage allein
const MAX_BARS = 12

async function fetchCosts(propertyId: string, year: number, signal: AbortSignal): Promise<Pick<CostsPart, 'report' | 'units'>> {
  const [report, units] = await Promise.all([
    api<CostsByUnit>(withProperty(`/api/costs-by-unit?year=${year}`, propertyId), { signal }),
    api<Unit[]>(withProperty('/api/units', propertyId), { signal }),
  ])
  const byId = new Map(units.map((u) => [u.id, u]))
  const today = localToday()
  return { report, units: units.map((u) => ({ id: u.id, kind: kindAt(u, today, u.parentUnitId ? byId.get(u.parentUnitId) : undefined) ?? 'wohnung', areaM2: u.areaM2 > 0 ? u.areaM2 : null })) }
}

function Positions({ label, row, lazy }: { label: string; row: CostsByUnitRow; lazy: boolean }) {
  // Über viele Objekte erst beim Aufklappen gezeichnet: Hunderte geschlossene Tabellen hielten jeden Klick auf
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{`Positionen: ${label} (${fmtEuro(row.totalCents)})`}</summary>
      {(!lazy || open) && (
        <Table aria-label={`Positionen: ${label}`} className="stacked">
          <thead>
            <tr><th>Position</th><th>Rechnungssteller</th><th>Kostenart</th><th>Arbeit</th><th>Beleg</th><th className="num">Betrag</th></tr>
          </thead>
          <tbody>
            {row.items.map((item) => (
              <tr key={item.costItemId}>
                <td data-label="Position">{item.description}</td>
                <td data-label="Rechnungssteller">{item.vendor ?? '-'}</td>
                <td data-label="Kostenart">{item.category}</td>
                <td data-label="Arbeit">{item.works.map((w) => `${workKindLabel(w.kind)} am ${fmtDate(w.doneOn)}`).join(', ') || '-'}</td>
                <td data-label="Beleg">
                  {item.invoiceFile
                    ? <a href={`/uploads/${encodeURIComponent(item.invoiceFile)}`} target="_blank" rel="noopener noreferrer"
                      aria-label={`Beleg zu ${item.description}`}>Öffnen</a>
                    : '-'}
                </td>
                <td data-label="Betrag" className="num">{fmtEuro(item.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </details>
  )
}

function SumTable({ name, first, rows, foot }: { name: string; first: string; rows: { key: string; cells: string[] }[]; foot: string[] }) {
  const line = (cells: string[], key: string, strong: boolean) => (
    <tr key={key}>{cells.map((c, i) => <td key={i} className={i > 0 ? 'num' : undefined} data-label={i === 0 ? first : COSTS_COLUMNS[i - 1]}>{strong ? <strong>{c}</strong> : c}</td>)}</tr>
  )
  return (
    <Table aria-label={name} className="stacked">
      <thead><tr><th>{first}</th>{COSTS_COLUMNS.map((c) => <th key={c} className="num">{c}</th>)}</tr></thead>
      <tbody>{rows.map((r) => line(r.cells, r.key, false))}{line(foot, 'summe', true)}</tbody>
    </Table>
  )
}

// Abstand zwischen den Aufklappern: Ohne lägen die Zeilen „Positionen: …“ dicht aufeinander, und axe meldete target-size
// (24 px, WCAG 2.5.8).
const PositionList = ({ block, lazy }: { block: CostsBlock; lazy: boolean }) => (
  <div className="grid gap-2">{block.rows.filter((r) => r.row.items.length > 0).map((r) => <Positions key={r.key} label={r.label} row={r.row} lazy={lazy} />)}</div>
)

function CostsBody({ view, year }: { view: CostsView; year: number }) {
  const title = `Kosten je Wohnung ${year}`
  const { several, blocks, perProperty, total } = view
  const one = !several ? view.parts[0]?.report : undefined
  const chart = one ? costsChartOf(one) : null
  const units = chart && <Chart kind="stacked" title={title} categories={chart.categories} series={chart.series} categoryHeader="Einheit" />
  const [first, ...rest] = costsSummaries(view).map((s) => {
    // Bei einem Objekt trägt das Diagramm die Zahlen je Einheit schon in seiner Tabelle
    if (s.kind === 'unit') return <Fragment key={s.kind}>{units}</Fragment>
    const table = <SumTable key={s.kind} name={s.kind === 'property' ? title : s.title} first={s.first} rows={s.rows.map((r) => ({ key: r.key, cells: [r.label, ...costCells(r.sums)] }))} foot={[totalLabel(view), ...costCells(total)]} />
    if (s.kind === 'category' || perProperty.length > MAX_BARS) return table
    return <Chart key={s.kind} kind="stacked" title={title} categories={perProperty.map((p) => p.name)} categoryHeader="Objekt" table={table} series={[
      { key: 'running', label: 'Betriebskosten', values: perProperty.map((p) => p.sums.runningCents) },
      { key: 'maintenance', label: 'Erhaltung und Reparatur', values: perProperty.map((p) => p.sums.maintenanceCents) },
    ]} />
  })
  return (
    <div className="stack">
      <p className="muted m-0">{COSTS_BY_UNIT_INTRO}</p>
      {first ?? units}
      <p className="m-0">{`Summe ${fmtEuro(total.totalCents)}, davon aus eingetragenen Arbeiten ${fmtEuro(total.fromWorksCents)}.`}</p>
      {houseText(view) && <p className="m-0">{houseText(view)}</p>}
      {rest}
      {!several && view.grouping === 'none'
        ? blocks.map((b) => <PositionList key={b.key} block={b} lazy={false} />)
        : blocks.map((b) => (
          <section key={b.key} aria-label={b.title ?? 'Alle Einheiten'} className="grid gap-2">
            {b.title !== null && <h3 className="m-0">{b.title}</h3>}
            <SumTable name={`Kosten je Wohnung, ${b.title ?? 'alle Einheiten'}`} first="Einheit" rows={b.rows.map((r) => ({ key: r.key, cells: [r.label, ...costCells(r.row)] }))}
              foot={[blockSumLabel(view, b), ...costCells(b.sums)]} />
            <PositionList block={b} lazy />
          </section>
        ))}
    </div>
  )
}

export default function CostsByUnitReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('costsByUnit')
  const { filter, scope, year, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, String(year), (id, signal) => fetchCosts(id, year, signal))
  const toast = useToast()
  const parts = useMemo((): CostsPart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data })), [loaded])
  const view = useMemo(() => costsView(parts, filter, grouping, several), [parts, filter, grouping, several])
  const all = useMemo(() => parts.flatMap((p) => p.report.rows.flatMap((r) => r.items)), [parts])
  const units = useMemo(() => parts.flatMap((p) => p.units), [parts])
  const groups = filterGroups(scope, { usage: units.map((u) => u.kind), cost: all.map((i) => i.category), alloc: all.map((i) => (i.maintenance ? 'no' : 'yes')) }, filter)
  const hasData = parts.length > 0 && !view.empty
  const shown = useWhenFresh({ view, year, several, failed, loaded: parts.length > 0, none: chosen.length === 0, narrowed: all.length > 0 && effectiveText(filter, scope) !== '' }, fresh)
  const csv = () => {
    saveBlob(new Blob([costsByUnitCsv(view.parts.map((p) => ({ property: p.name, report: p.report })), several, grouping === 'category')], { type: 'text/csv;charset=utf-8' }), reportFilename('Kosten je Wohnung', String(year), sel, failed, `Kosten je Wohnung ${year}`))
    toast(exportedText('Kosten je Wohnung', sel, failed))
  }
  const print = () => costsPrint(view, reportFacts(sel, failed, [{ label: 'Kalenderjahr', value: `${year} (Jahr der Zahlung, wie in der Steuer)` }]), COSTS_BY_UNIT_INTRO)
  return (
    <ReportFrame title="Kosten je Wohnung" subtitle={COSTS_BY_UNIT_SUBTITLE} onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, units.map((u) => u.areaM2), filter)} rows={units.length}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Kosten je Wohnung${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
        {shown.loaded && (!shown.view.empty
          ? <CostsBody view={shown.view} year={shown.year} />
          : shown.narrowed
            ? <div><p className="empty m-0">Zu dieser Auswahl gibt es keine Zahlen.</p>{houseText(shown.view) && <p className="m-0">{houseText(shown.view)}</p>}</div>
            : <p className="muted m-0">{`Im Jahr ${shown.year} sind in ${shown.several ? 'diesen Objekten' : 'diesem Objekt'} keine Kosten bezahlt worden.`}</p>)}
      </LoadGate>
    </ReportFrame>
  )
}
