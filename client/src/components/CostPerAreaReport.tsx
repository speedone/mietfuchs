// Bericht „Betriebskosten je m² im Verlauf“ (#1101), geöffnet auf der Seite „Berichte“. Lädt `GET /api/cost-per-area` je gewähltem
// Objekt (#1144) und rechnet nichts neu: Filter, Jahre, Summen und Sätze in costPerAreaView.ts. Mehrere Objekte stehen zuerst je
// Abrechnungsjahr zusammen, darunter je Objekt. Blatt (`ListPrint`, A4 quer) und Datei (shared/costPerAreaCsv.ts) entstehen in der Seite.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { costsPerAreaCsv } from '../../../shared/costPerAreaCsv.ts'
import type { CostPerAreaReport as Report } from '../../../shared/costPerArea.ts'
import type { Unit } from '../../../shared/types.ts'
import {
  areaNote, categoryLines, COST_PER_AREA_TITLE, costPerAreaPath, costPerAreaPrint, costPerAreaView, costYears, EMPTY_SEVERAL_TEXT, EMPTY_TEXT, overviewCells, overviewColumns,
  type AreaBlock, type AreaPart, type AreaView, type CategoryTable, type OverviewLine, type PropertyTable,
} from '../costPerAreaView'
import { effectiveText, filterGroups, placeText, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import { withProperty } from '../property'
import type { ReportViewProps } from '../reportViews'
import { useReportParts, useWhenFresh } from '../useReportParts'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import Table from './Table'

// Die Einheiten nur für ihre Zahl: „Filter“ gibt es bei einem Haus ab zehn, wie in den übrigen Berichten
async function fetchReport(propertyId: string, signal: AbortSignal): Promise<{ report: Report; units: number }> {
  const [report, units] = await Promise.all([api<Report>(costPerAreaPath(propertyId), { signal }), api<Unit[]>(withProperty('/api/units', propertyId), { signal })])
  return { report, units: units.length }
}

// Eine Zelle mit mehreren Zeilen: Wert, darunter je m², Veränderung oder was einschränkt. Beträge bleiben zusammen, Worte brechen um
function Cell({ label, lines, strong }: { label: string; lines: readonly string[]; strong?: boolean }) {
  const [value = '', ...more] = lines
  return <td className="num wraps" data-label={label}><span className="nowrap">{strong ? <strong>{value}</strong> : value}</span>{more.map((t) => <span key={t} className={`cell-sub block${/[€%]/.test(t) ? ' nowrap' : ''}`}>{t}</span>)}</td>
}

function OverviewTable({ name, first, lines, view }: { name: string; first: string; lines: readonly OverviewLine[]; view: AreaView }) {
  const columns = overviewColumns(view)
  return (
    <Table className="stacked" aria-label={name}>
      <thead><tr><th scope="col">{first}</th><th scope="col">Stand</th>{columns.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>
        {lines.flatMap((l) => [
          <tr key={l.key}>
            <th scope="row">{l.label}</th>
            <td data-label="Stand">{l.state}</td>
            {overviewCells(l, view).map((c, i) => <Cell key={columns[i]} label={columns[i] ?? ''} lines={c} />)}
          </tr>,
          ...(l.notes.length > 0 ? [<tr key={`${l.key}-notes`} className="row-notices report-note"><td colSpan={columns.length + 2}>{l.notes.join(' ')}</td></tr>] : []),
        ])}
      </tbody>
    </Table>
  )
}

function CategoriesTable({ name, table }: { name: string; table: CategoryTable }) {
  return (
    <Table className="stacked" aria-label={name}>
      <thead><tr><th scope="col">Kostenart</th>{table.columns.map((c) => <th key={c.key} scope="col" className="num">{c.label}</th>)}</tr></thead>
      <tbody>
        {table.lines.map((l) => <tr key={l.category}><th scope="row">{l.category}</th>{l.cells.map((c, i) => <Cell key={table.columns[i]?.key ?? i} label={table.columns[i]?.label ?? ''} lines={categoryLines(c)} />)}</tr>)}
      </tbody>
    </Table>
  )
}

function PerPropertyTable({ table }: { table: PropertyTable }) {
  return (
    <Table className="stacked" aria-label={table.title}>
      <thead><tr><th scope="col">Objekt</th>{table.columns.map((c) => <th key={c.key} scope="col" className="num">{c.label}</th>)}</tr></thead>
      <tbody>
        {table.rows.map((r) => <tr key={r.id}><th scope="row">{r.name}</th>{r.cells.map((c, i) => <Cell key={table.columns[i]?.key ?? i} label={table.columns[i]?.label ?? ''} lines={c} />)}</tr>)}
        <tr><th scope="row"><strong>Zusammen</strong></th>{table.foot.map((c, i) => <Cell key={table.columns[i]?.key ?? i} label={table.columns[i]?.label ?? ''} lines={c} strong />)}</tr>
      </tbody>
    </Table>
  )
}

function Categories({ block, name, heading: Heading }: { block: AreaBlock; name: string; heading: 'h3' | 'h4' }) {
  if (block.categories.lines.length === 0) return null
  return <><Heading className="m-0">Betriebskosten je Kostenart</Heading><CategoriesTable name={`${name}: je Kostenart`} table={block.categories} /></>
}

function Body({ view }: { view: AreaView }) {
  const { chart, all } = view
  return (
    <div className="stack">
      <p className="muted fine m-0">{areaNote(view)}</p>
      {chart && <Chart kind="grouped" title="Betriebskosten je m²" categories={chart.categories} series={chart.series} categoryHeader={view.several ? 'Abrechnungsjahr' : 'Zeitraum'} />}
      {chart && chart.notes.length > 0 && <p className="muted fine m-0">{chart.notes.join(' ')}</p>}
      <OverviewTable name={`${COST_PER_AREA_TITLE}: ${view.several ? 'je Abrechnungsjahr' : 'je Abrechnungszeitraum'}`} first={view.several ? 'Abrechnungsjahr' : 'Zeitraum'} lines={all.lines} view={view} />
      {[...view.gaps, ...view.remarks].map((t) => <p key={t} className="m-0">{t}</p>)}
      {view.perProperty && <><h3 className="m-0">{view.perProperty.title}</h3><PerPropertyTable table={view.perProperty} /></>}
      {view.blocks.length > 0
        ? <ReportSections count={view.blocks.length}>{view.blocks.map((b) => (
          <ReportSection key={b.id} name={b.name} sum={b.latest} hints={b.hints} count={view.blocks.length} className="stack">
            {b.notes.map((t) => <p key={t} className="muted fine m-0">{t}</p>)}
            <OverviewTable name={`${b.name}: je Abrechnungszeitraum`} first="Zeitraum" lines={b.lines} view={view} />
            {b.chartNotes.length > 0 && <p className="muted fine m-0">{b.chartNotes.join(' ')}</p>}
            <Categories block={b} name={b.name} heading="h4" />
          </ReportSection>
        ))}</ReportSections>
        : <Categories block={all} name={COST_PER_AREA_TITLE} heading="h3" />}
    </div>
  )
}

export default function CostPerAreaReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('costPerM2')
  const { filter, applied, scope, range, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', fetchReport)
  const toast = useToast()
  const parts = useMemo((): AreaPart[] => loaded.map((p) => ({ id: p.id, name: p.name, report: p.data.report, ownedFrom: chosen.find((c) => c.id === p.id)?.ownershipTransferOn ?? null })), [loaded, chosen])
  const view = useMemo(() => costPerAreaView(parts, applied, range, grouping === 'property', several), [parts, applied, range, grouping, several])
  // Der Ausgleich zur Abrechnung ist keine Kostenart und nichts zum Filtern
  const costs = useMemo(() => parts.flatMap((p) => p.report.periods.flatMap((x) => x.categories.filter((c) => c.group !== 'balance'))), [parts])
  const groups = filterGroups(scope, { cost: costs.map((c) => c.category), alloc: costs.map((c) => (c.group === 'notAllocable' ? 'no' : 'yes')) }, filter)
  const narrowed = effectiveText(filter, scope)
  const hasData = !view.empty
  const shown = useWhenFresh({ view, failed, range, several, narrowed: narrowed !== '', any: parts.some((p) => p.report.periods.length > 0), loaded: parts.length > 0, none: chosen.length === 0 }, fresh)
  const csv = () => {
    saveBlob(new Blob([costsPerAreaCsv(view.parts.map((p) => ({ property: p.name, report: p.report, shown: view.shows })), several, narrowed !== '' ? `Nur gefiltert: ${narrowed}` : '')], { type: 'text/csv;charset=utf-8' }),
      reportFilename('betriebskosten-je-m2', range ? view.span.replace(' bis ', '-') : '', sel, failed))
    toast([exportedText('Betriebskosten je m²', sel, failed), ...view.gaps].join(' '))
  }
  const print = () => costPerAreaPrint(view, placeText(filter, chosen), reportFacts(sel, failed, [{ label: 'Abrechnungsjahre', value: `${view.span} (Beginn des Zeitraums)` }]))
  return (
    <ReportFrame title={COST_PER_AREA_TITLE} subtitle="Je Abrechnungszeitraum die Kosten der Abrechnung je Kostenart und je m², mit Veränderung zum Zeitraum davor." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={[]} rows={loaded.reduce((a, p) => a + p.data.units, 0)} dataYears={costYears(parts)} print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`die ${COST_PER_AREA_TITLE}${progress ? ` (${progress})` : ''}`}>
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
