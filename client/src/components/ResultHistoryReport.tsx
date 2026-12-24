// Bericht „Ergebnisse der Abrechnungen über die Jahre“ (#1109), geöffnet auf der Seite „Berichte“. Lädt `GET /api/result-history` je
// gewähltem Objekt (#1144) und rechnet nichts neu: Filter, Jahre, Summen und Texte in resultHistoryView.ts. Oben je Zeitraum Summen
// und Deckung (zugleich die Tabelle des Diagramms), darunter je Mieter das Ergebnis jedes Zeitraums; bei mehreren Objekten davor die
// Summe je Objekt. Blatt (`ListPrint`, A4 quer) und Datei (shared/resultHistoryCsv.ts) entstehen in der Seite.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups, placeText, spanText, type UnitFacts } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import {
  EMPTY_SEVERAL_TEXT, EMPTY_TEXT, entryFacts, RESULT_COLUMNS, RESULT_HISTORY_NOTE, resultCells, resultHistoryPath, resultHistoryPrint, resultHistoryView, resultYears,
  type HistoryPart, type NoticeLine, type PeriodLine, type PropertySum, type ResultHistoryView, type TenantTable,
} from '../resultHistoryView'
import { TenantName, TenantText } from '../tenancyFileContext'
import type { Tenancy, Unit } from '../types'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import { RESULT_HISTORY_TITLE, type ResultHistoryReport as Report } from '../../../shared/resultHistory.ts'
import { resultHistoriesCsv } from '../../../shared/resultHistoryCsv.ts'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import { TextNotice } from './Notice'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import Table from './Table'

async function fetchHistory(propertyId: string, signal: AbortSignal): Promise<Pick<HistoryPart, 'report' | 'tenancies'> & { units: number }> {
  const [report, units, tenancies] = await Promise.all([
    api<Report>(resultHistoryPath(propertyId), { signal }), api<Unit[]>(withProperty('/api/units', propertyId), { signal }), api<Tenancy[]>(withProperty('/api/tenancies', propertyId), { signal }),
  ])
  const facts = unitFactsOf(units, localToday())
  return { report, units: units.length, tenancies: new Map(tenancies.flatMap((t): [string, UnitFacts][] => { const f = facts.get(t.unitId); return f ? [[t.id, f]] : [] })) }
}

const amountClass = (column: string): string => (column === 'Ergebnis' ? 'num wraps' : 'num nowrap')
// Ein Betrag bleibt in einer Zeile, „keine Abrechnung zu dieser Auswahl“ bricht um
const keep = (text: string): string | undefined => (text.includes('€') ? 'nowrap' : undefined)

/** Je Zeitraum Stand, Kosten, Vorauszahlungen, Deckung, Nachzahlungen, Guthaben und Ergebnis. */
function PeriodTable({ name, first, lines }: { name: string; first: string; lines: readonly PeriodLine[] }) {
  return (
    <Table className="stacked" aria-label={name}>
      <thead><tr><th scope="col">{first}</th><th scope="col">Stand</th>{RESULT_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>
        {lines.flatMap((l) => [
          <tr key={l.key}>
            <th scope="row">{l.label}</th>
            <td data-label="Stand">{l.stand}</td>
            {resultCells(l).map((c, i) => {
              const column = RESULT_COLUMNS[i] ?? ''
              return <td key={column} className={amountClass(column)} data-label={column}><span className={keep(c)}>{c}</span></td>
            })}
          </tr>,
          // Die Sätze zum Zeitraum in voller Breite darunter, wie in „Betriebskosten je m²“
          ...(l.problems.length > 0 ? [<tr key={`${l.key}-notes`} className="row-notices report-note"><td colSpan={RESULT_COLUMNS.length + 2}>{l.problems.join(' ')}</td></tr>] : []),
        ])}
      </tbody>
    </Table>
  )
}

function SumTable({ rows, foot }: { rows: readonly PropertySum[]; foot: PropertySum }) {
  const line = (s: PropertySum, strong: boolean) => (
    <tr key={s.key}>
      <th scope="row">{strong ? <strong>{s.name}</strong> : s.name}{s.note && <span className="cell-sub block whitespace-normal">{s.note}</span>}</th>
      {s.cells.map((c, i) => { const column = RESULT_COLUMNS[i] ?? ''; return <td key={column} className={amountClass(column)} data-label={column}><span className={keep(c)}>{strong ? <strong>{c}</strong> : c}</span></td> })}
    </tr>
  )
  return (
    <Table className="stacked" aria-label={`${RESULT_HISTORY_TITLE}: Summe je Objekt`}>
      <thead><tr><th scope="col">Objekt</th>{RESULT_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>{rows.map((r) => line(r, false))}{line(foot, true)}</tbody>
    </Table>
  )
}

/** Je Mieter eine Zeile, je Zeitraum das Ergebnis in Worten, mit Heizkosten getrennt darunter. */
function TenantsTable({ name, table }: { name: string; table: TenantTable }) {
  if (table.lines.length === 0) return null
  return (
    <Table className="stacked result-history-table" aria-label={name}>
      <thead><tr><th scope="col">Mieter</th>{table.columns.map((c) => <th key={c.key} scope="col" className="num">{c.label}</th>)}</tr></thead>
      <tbody>
        {table.lines.map((t) => (
          <tr key={t.key}>
            <th scope="row"><TenantName tenancyId={t.tenancyId} name={t.name} propertyId={t.propertyId} /><span className="cell-sub block">{t.unit}</span></th>
            {t.cells.map((cell, i) => (
              <td key={table.columns[i]?.key ?? i} className={`num wraps${cell.some((c) => c.above) ? ' result-history-above' : ''}`} data-label={table.columns[i]?.label ?? ''}>
                {cell.map((c, k) => (
                  // Zwei Zeiträume in einem Jahr untereinander; einer steht am Handy neben seiner Beschriftung
                  <span key={k} className={cell.length > 1 ? 'block' : undefined}>
                    <span className="nowrap">{c.result}</span>
                    {c.parts.map((p) => <span key={p} className="cell-sub block">{p}</span>)}
                    {c.note !== '' && <span className="cell-sub block">{c.note}</span>}
                  </span>
                ))}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

const Notices = ({ list }: { list: readonly NoticeLine[] }) => <>{list.map((n) => <TextNotice key={n.key} level="hint" title={<TenantText text={n.title} tenants={[n.tenant]} />} text={n.text} />)}</>

function Body({ view }: { view: ResultHistoryView }) {
  const { chart } = view
  const first = view.several ? 'Abrechnungsjahr' : 'Zeitraum'
  const periods = <PeriodTable name={`${RESULT_HISTORY_TITLE}: Summe je ${first}`} first={first} lines={view.periods} />
  return (
    <div className="stack">
      <p className="muted fine m-0">{RESULT_HISTORY_NOTE}</p>
      {chart ? <Chart kind="grouped" title={`Nachzahlungen und Guthaben je ${first}`} categories={chart.categories} series={chart.series} categoryHeader={first} table={periods} /> : periods}
      {[...view.gaps, ...view.remarks].map((t) => <p key={t} className="m-0">{t}</p>)}
      {view.perProperty && <SumTable {...view.perProperty} />}
      {view.blocks.length > 0
        ? <ReportSections count={view.blocks.length}>{view.blocks.map((b) => (
          <ReportSection key={b.id} name={b.name} sum={b.sum} hints={b.hints} count={view.blocks.length} className="stack">
            {b.notes.map((t) => <p key={t} className="muted fine m-0">{t}</p>)}
            <PeriodTable name={`${b.name}: Summe je Zeitraum`} first="Zeitraum" lines={b.periods} />
            <Notices list={b.notices} />
            <TenantsTable name={`${b.name}: Ergebnis je Mieter`} table={b.table} />
          </ReportSection>
        ))}</ReportSections>
        : <><Notices list={view.notices} /><TenantsTable name={`${RESULT_HISTORY_TITLE}: Ergebnis je Mieter`} table={view.table} /></>}
    </div>
  )
}

export default function ResultHistoryReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('resultHistory')
  const { filter, applied, scope, range, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', fetchHistory)
  const toast = useToast()
  const parts = useMemo((): HistoryPart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data, ownedFrom: chosen.find((c) => c.id === p.id)?.ownershipTransferOn ?? null })), [loaded, chosen])
  const view = useMemo(() => resultHistoryView(parts, applied, range, grouping === 'property', several), [parts, applied, range, grouping, several])
  const rows = useMemo(() => parts.flatMap((p) => p.report.tenants.flatMap((t) => t.cells.flatMap((c) => (c?.entries ?? []).map((e) => ({ ...entryFacts(e), unit: p.tenancies.get(t.tenancyId) }))))), [parts])
  const units = useMemo(() => parts.flatMap((p) => p.report.tenants.flatMap((t) => p.tenancies.get(t.tenancyId) ?? [])), [parts])
  const groups = filterGroups(scope, { result: rows.flatMap((r) => r.result ?? []), stage: rows.map((r) => r.stage), usage: rows.flatMap((r) => r.unit?.kind ?? []) }, filter)
  const narrowed = effectiveText(filter, scope)
  const hasData = !view.empty
  const shown = useWhenFresh({ view, failed, range, several, narrowed: narrowed !== '', any: parts.some((p) => p.report.periods.length > 0), loaded: parts.length > 0, none: chosen.length === 0 }, fresh)
  const csv = () => {
    saveBlob(new Blob([resultHistoriesCsv(view.parts.map((p) => ({ property: p.name, report: p.report })), several, narrowed !== '' ? `Nur gefiltert: ${narrowed}` : '')], { type: 'text/csv;charset=utf-8' }),
      reportFilename('ergebnisse-ueber-die-jahre', range ? view.span.replace(' bis ', '-') : '', sel, failed))
    toast([exportedText('Ergebnisse der Abrechnungen', sel, failed), ...view.gaps].join(' '))
  }
  const print = () => resultHistoryPrint(view, placeText(filter, chosen), reportFacts(sel, failed, [{ label: 'Abrechnungsjahre', value: `${view.span} (Beginn des Zeitraums)` }]))
  return (
    <ReportFrame title={RESULT_HISTORY_TITLE} subtitle="Je Abrechnungszeitraum das Ergebnis jedes Mieters, Betriebs- und Heizkosten getrennt, mit Summe und Deckung." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, units.map((u) => u.areaM2), filter)} rows={loaded.reduce((a, p) => a + p.data.units, 0)} dataYears={resultYears(parts)}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Bericht „${RESULT_HISTORY_TITLE}“${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
        {shown.loaded && (!shown.view.empty
          ? <Body view={shown.view} />
          : shown.any
            ? <div><p className="empty m-0">{shown.range && !shown.narrowed ? `Für ${spanText(shown.range)} gibt es zu dieser Auswahl keine Zahlen.` : 'Zu dieser Auswahl gibt es keine Zahlen.'}</p>{shown.view.gaps.map((t) => <p key={t} className="m-0">{t}</p>)}</div>
            : <p className="muted m-0">{shown.several ? EMPTY_SEVERAL_TEXT : EMPTY_TEXT}</p>)}
      </LoadGate>
    </ReportFrame>
  )
}
