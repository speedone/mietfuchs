// Bericht „Instandhaltung je Objekt“ (#1110), geöffnet auf der Seite „Berichte“. Lädt `GET /api/maintenance-history` je gewähltem
// Objekt (#1144) und rechnet nichts neu: Filter, Jahre, Summen und Texte in maintenanceHistoryView.ts. Je Jahr die Erhaltung mit
// Abgleich zu den Werbungskosten, je Einheit über die Jahre mit Mittel und je m², je Jahr die Arbeiten; bei mehreren Objekten davor
// die Summe je Objekt. Blatt (`ListPrint`, A4 quer) und Datei (shared/maintenanceHistoryCsv.ts) entstehen in der Seite.
import { useMemo, useState } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { MAINTENANCE_NOTE, type MaintenanceHistory } from '../../../shared/maintenanceHistory.ts'
import { maintenanceHistoriesCsv } from '../../../shared/maintenanceHistoryCsv.ts'
import type { Unit } from '../../../shared/types.ts'
import {
  averageText, breakdownLines, cappedText, EMPTY_SEVERAL_TEXT, EMPTY_TEXT, maintenanceChart, maintenancePath, maintenancePrint, maintenanceView, maintenanceYears, MAINTENANCE_TITLE, SUMMARY_COLUMNS, summaryCells,
  sumYears, totalOf, unitTable, viewAverageText, YEAR_COLUMNS, yearCells, type BreakdownLine, type MaintenancePart, type MaintenanceSummary, type MaintenanceSumYear, type MaintenanceUnitLine, type MaintenanceView,
} from '../maintenanceHistoryView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { areaRanges, effectiveText, filterGroups, placeText, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { softBreak } from '../softBreak'
import { unitFactsOf } from '../unitFacts'
import { useReportParts, useWhenFresh } from '../useReportParts'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import Table from './Table'

async function fetchHistory(propertyId: string, signal: AbortSignal): Promise<Pick<MaintenancePart, 'history' | 'units'>> {
  const [history, units] = await Promise.all([
    api<MaintenanceHistory>(maintenancePath(propertyId), { signal }),
    api<Unit[]>(withProperty('/api/units', propertyId), { signal }),
  ])
  return { history, units: [...unitFactsOf(units, localToday())].map(([id, facts]) => ({ id, ...facts })) }
}

function YearTable({ name, years }: { name: string; years: readonly MaintenanceSumYear[] }) {
  return (
    <Table className="stacked" aria-label={name}>
      <thead>
        <tr><th scope="col">Jahr</th>{YEAR_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}<th scope="col">Hinweis</th></tr>
      </thead>
      <tbody>
        {years.map((y) => (
          <tr key={y.year}>
            <th scope="row">{y.year}</th>
            {yearCells(y).map((c, i) => <td key={YEAR_COLUMNS[i]} className="num" data-label={YEAR_COLUMNS[i]}>{c}</td>)}
            <td data-label="Hinweis">{y.note}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

function UnitTable({ name, parts }: { name: string; parts: MaintenanceView['parts'] }) {
  const { years, lines, sum } = unitTable(parts)
  const row = (l: MaintenanceUnitLine) => (
    <tr key={l.key} className={l.key === 'summe' ? 'maintenance-sum' : undefined}>
      <th scope="row">{l.name}</th>
      <td className="num" data-label="Fläche">{l.area}</td>
      {l.cells.map((c, i) => <td key={years[i] ?? i} className="num nowrap" data-label={String(years[i] ?? '')}>{c}</td>)}
      <td className="num nowrap" data-label="Mittel je Jahr">{l.avg}</td>
      <td className="num nowrap" data-label="je m² und Jahr">{l.perM2}</td>
    </tr>
  )
  return (
    <Table className="stacked maintenance-unit-table" aria-label={name}>
      <thead>
        <tr>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Fläche</th>
          {years.map((y) => <th key={y} scope="col" className="num">{y}</th>)}
          <th scope="col" className="num">Mittel je Jahr</th>
          <th scope="col" className="num">je m² und Jahr</th>
        </tr>
      </thead>
      <tbody>{lines.map(row)}{row(sum)}</tbody>
    </Table>
  )
}

function SummaryTable({ view }: { view: MaintenanceView }) {
  const line = (s: MaintenanceSummary, strong: boolean) => (
    <tr key={s.id} className={strong ? 'maintenance-sum' : undefined}>
      <th scope="row">{s.name}{s.note && <div className="muted cell-sub whitespace-normal">{s.note}</div>}</th>
      {summaryCells(s).map((c, i) => <td key={SUMMARY_COLUMNS[i]} className="num" data-label={SUMMARY_COLUMNS[i]}>{c}</td>)}
    </tr>
  )
  return (
    <Table className="stacked maintenance-unit-table" aria-label={`${MAINTENANCE_TITLE}: Summe je Objekt`}>
      <thead><tr><th scope="col">Objekt</th>{SUMMARY_COLUMNS.map((c) => <th key={c} scope="col" className="num">{c}</th>)}</tr></thead>
      <tbody>{view.perProperty.map((s) => line(s, false))}{line(totalOf(view), true)}</tbody>
    </Table>
  )
}

function BreakdownTable({ name, lines }: { name: string; lines: readonly BreakdownLine[] }) {
  return (
    <Table className="stacked" aria-label={name}>
      <thead>
        <tr><th scope="col">Einheit</th><th scope="col">Arbeit</th><th scope="col">Positionen</th><th scope="col" className="num">Betrag</th></tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.key}>
            <td data-label="Einheit">{softBreak(l.unit)}</td>
            <td data-label="Arbeit">{softBreak(l.works)}</td>
            <td data-label="Positionen">{l.items ? softBreak(l.items) : '-'}</td>
            <td className="num wraps" data-label="Betrag">{l.amount}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

// `place`: ein Abschnitt je Objekt. Dort zugeklappt und erst beim Öffnen gezeichnet, sonst hielten Hunderte Tabellen jeden Klick auf
function YearDetails({ year, lines, place, first }: { year: number; lines: readonly BreakdownLine[]; place: string | null; first: boolean }) {
  const [open, setOpen] = useState(first)
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{`${year}: ${lines.length === 0 ? 'keine Erhaltung, keine Arbeit' : `${lines.length} ${lines.length === 1 ? 'Eintrag' : 'Einträge'}`}`}</summary>
      {(open || !place) && lines.length > 0 && <BreakdownTable name={`Arbeiten und Positionen ${year}${place ? `, ${place}` : ''}`} lines={lines} />}
    </details>
  )
}

// Je Einheit und die Arbeiten: für ein Objekt, oder ohne Gruppen für alle zusammen (dann steht das Objekt vor der Einheit)
function Details({ parts, place, heading: Heading, unfold }: { parts: MaintenanceView['parts']; place: string | null; heading: 'h3' | 'h4'; unfold: boolean }) {
  const breakdown = breakdownLines(parts)
  return (
    <>
      <UnitTable name={`${place ?? MAINTENANCE_TITLE}: je Einheit`} parts={parts} />
      <Heading className="m-0">Arbeiten und Positionen je Jahr</Heading>
      <div className="grid gap-2">{breakdown.map((b, i) => <YearDetails key={b.year} {...b} place={place} first={unfold && i === 0} />)}</div>
    </>
  )
}

function Body({ view, capped }: { view: MaintenanceView; capped: string }) {
  const chart = maintenanceChart(view.years)
  return (
    <div className="stack">
      <p className="muted fine m-0">{[MAINTENANCE_NOTE, capped].filter((t) => t !== '').join(' ')}</p>
      {chart.categories.length > 0 && <Chart kind="stacked" title="Erhaltung im Verlauf" categories={chart.categories} series={chart.series} categoryHeader="Jahr" />}
      <YearTable name={`${MAINTENANCE_TITLE}: je Jahr`} years={view.years} />
      {view.gaps.map((t) => <p key={t} className="m-0">{t}</p>)}
      <p className="m-0">{viewAverageText(view)}</p>
      {view.several && <SummaryTable view={view} />}
      {view.grouped
        ? <ReportSections count={view.parts.length}>{view.parts.map((p, i) => (
          <ReportSection key={p.id} name={p.name} sum={`Erhaltung ${summaryCells(view.perProperty[i] ?? totalOf(view))[1] ?? ''}`} hints={p.history.years.filter((y) => !y.ok).length + (p.gap ? 1 : 0)} count={view.parts.length} className="stack">
            <YearTable name={`${p.name}: je Jahr`} years={sumYears([p])} />
            <p className="m-0">{averageText(p.history, p.noAverage)}</p>
            {p.gap && <p className="m-0">{p.gap}</p>}
            <Details parts={[p]} place={p.name} heading="h4" unfold={false} />
          </ReportSection>
        ))}</ReportSections>
        : <Details parts={view.parts} place={null} heading="h3" unfold={!view.several} />}
    </div>
  )
}

export default function MaintenanceHistoryReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('maintenance')
  const { filter, applied, scope, range, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', fetchHistory)
  const toast = useToast()
  const parts = useMemo((): MaintenancePart[] => loaded.map((p) => ({ id: p.id, name: p.name, ...p.data })), [loaded])
  const view = useMemo(() => maintenanceView(parts, applied, range, grouping === 'property', several), [parts, applied, range, grouping, several])
  const units = useMemo(() => parts.flatMap((p) => p.units), [parts])
  const categories = useMemo(() => parts.flatMap((p) => p.history.years.flatMap((y) => (y.ok ? y.groups.flatMap((g) => g.items.map((i) => i.category)) : []))), [parts])
  const groups = filterGroups(scope, { usage: units.map((u) => u.kind), cost: categories }, filter)
  const capped = cappedText(parts, range)
  const narrowed = effectiveText(filter, scope)
  const hasData = !view.empty
  const shown = useWhenFresh({ view, capped, failed, range, several, narrowed: narrowed !== '', any: parts.some((p) => p.history.years.length > 0), loaded: parts.length > 0, none: chosen.length === 0 }, fresh)
  const csv = () => {
    const tag = range ? view.span.replace(' bis ', '-') : ''
    saveBlob(new Blob([maintenanceHistoriesCsv(view.parts.map((p) => ({ property: p.name, history: p.history })), several, narrowed !== '' ? `Nur gefiltert: ${narrowed}` : '')], { type: 'text/csv;charset=utf-8' }),
      reportFilename('instandhaltung', tag, sel, failed))
    toast([exportedText('Instandhaltung', sel, failed), ...view.gaps].join(' '))
  }
  const print = () => maintenancePrint(view, placeText(filter, chosen), reportFacts(sel, failed, [{ label: 'Kalenderjahre', value: `${view.span} (Jahr der Zahlung, wie in der Steuer)` }]), capped)
  return (
    <ReportFrame title={MAINTENANCE_TITLE} subtitle="Je Jahr und Wohnung die nicht umlagefähigen Kosten (Reparatur, Erneuerung, auch Verwaltung) mit den Arbeiten und dem Mittel je m²." onClose={onClose}>
      <ReportBar sel={sel} groups={groups} ranges={areaRanges(scope, units.map((u) => u.areaM2), filter)} rows={units.length} dataYears={maintenanceYears(parts)}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Bericht „${MAINTENANCE_TITLE}“${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Alle Summen ${missingText(shown.failed)}.`}</p>}
        {shown.loaded && (!shown.view.empty
          ? <Body view={shown.view} capped={shown.capped} />
          : shown.any
            ? <div><p className="empty m-0">{shown.range && !shown.narrowed ? `Für ${spanText(shown.range)} gibt es zu dieser Auswahl keine Zahlen.` : 'Zu dieser Auswahl gibt es keine Zahlen.'}</p>{shown.view.gaps.map((t) => <p key={t} className="m-0">{t}</p>)}</div>
            : <p className="muted m-0">{shown.several ? EMPTY_SEVERAL_TEXT : EMPTY_TEXT}</p>)}
      </LoadGate>
    </ReportFrame>
  )
}
