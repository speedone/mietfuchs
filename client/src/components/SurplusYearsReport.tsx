// „Überschuss je Objekt über die Jahre“ (#1100), geöffnet auf der Seite „Berichte“. Lädt `GET /api/tax/overview/years` einmal
// (installationsweit, dieselbe Rechnung wie die Steuer) und rechnet nichts selbst: Objekte, Jahre und Gruppen der gemeinsamen
// Leiste (#1144) wählen nur aus (surplusView.ts), deshalb lädt auch keine Wahl nach. Diagramm über `Chart` mit eigener Tabelle;
// Blatt (`ListPrint`) und Datei (shared/surplusCsv.ts) entstehen in der Seite. „Steuer {Jahr} ansehen“ stellt das Kalenderjahr
// und, wenn nötig, das Objekt ein und springt auf die Seite Steuer, aus einer Summe zu deren Karte „Alle Objekte {Jahr}“.
import { useCallback, useMemo, useState } from 'react'
import { api, fmtEuro } from '../api'
import { saveBlob } from '../download'
import { useSwitchCalendarYear, useSwitchPropertyYear } from '../period'
import { surplusCsv } from '../../../shared/surplusCsv.ts'
import { SURPLUS_NOTE, type SurplusYears } from '../../../shared/surplusYears.ts'
import { listFilename } from '../listExport'
import { placeText, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import {
  silentText, surplusCells, surplusChartOf, surplusChosen, surplusDataYears, surplusFileBlocks, surplusPrint, surplusView, SURPLUS_EMPTY, SURPLUS_PATH, SURPLUS_TITLE,
  type SurplusSummary, type SurplusView, type SurplusViewRow,
} from '../surplusView'
import { isFresh, useLoad } from '../useLoad'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { NO_PROPERTY_TEXT, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import Table from './Table'

// Die Tabelle je Jahr; ein Jahr mit Fehler nennt den Grund statt der Beträge.
function SurplusTable({ rows, caption, onOpenYear }: { rows: readonly SurplusViewRow[]; caption: string; onOpenYear: (year: number) => void }) {
  const open = (year: number) => (
    <div>
      <button type="button" className="btn small ghost" onClick={() => onOpenYear(year)}>Steuer {year} ansehen</button>
    </div>
  )
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Jahr</th>
          <th scope="col" className="num">Einnahmen</th>
          <th scope="col" className="num">Werbungskosten</th>
          <th scope="col" className="num">Überschuss</th>
          <th scope="col" className="num">Veränderung zum Vorjahr</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (r.ok
          ? (
            <tr key={r.year}>
              <th scope="row" data-label="Jahr">
                {r.year}
                {r.note && <div className="muted cell-sub whitespace-normal">{r.note}</div>}
                {open(r.year)}
              </th>
              <td className="num" data-label="Einnahmen">{fmtEuro(r.sums.incomeCents)}</td>
              <td className="num" data-label="Werbungskosten">{fmtEuro(r.sums.deductibleCents)}</td>
              <td className="num" data-label="Überschuss">{fmtEuro(r.sums.surplusCents)}</td>
              <td className="num" data-label="Veränderung zum Vorjahr">
                {r.changeAmount || '-'}
                {r.changePercent && <div className="muted cell-sub">{r.changePercent}</div>}
              </td>
            </tr>
          )
          : (
            <tr key={r.year}>
              <th scope="row" data-label="Jahr">{r.year}{open(r.year)}</th>
              <td colSpan={4} className="whitespace-normal" data-label="Hinweis">{r.note}</td>
            </tr>
          )))}
      </tbody>
    </Table>
  )
}

function PropertySums({ view, total }: { view: SurplusView; total: SurplusSummary }) {
  const line = (s: SurplusSummary, strong: boolean) => (
    <tr key={s.id}>
      <th scope="row" data-label="Objekt">{strong ? <strong>{s.name}</strong> : s.name}{s.note && <div className="muted cell-sub whitespace-normal">{s.note}</div>}</th>
      {surplusCells(s.sums).map((c, i) => <td key={i} className="num" data-label={['Einnahmen', 'Werbungskosten', 'Überschuss'][i]}>{strong ? <strong>{c}</strong> : c}</td>)}
    </tr>
  )
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">{`Summe je Objekt, ${view.years}`}</caption>
      <thead><tr><th scope="col">Objekt</th><th scope="col" className="num">Einnahmen</th><th scope="col" className="num">Werbungskosten</th><th scope="col" className="num">Überschuss</th></tr></thead>
      <tbody>{view.perProperty.map((s) => line(s, false))}{line(total, true)}</tbody>
    </Table>
  )
}

export default function SurplusYearsReport({ onClose, onNavigate }: ReportViewProps) {
  const sel = useReportSelection('surplus')
  const { filter, chosen, range, grouping, current } = sel
  const toast = useToast()
  const switchCalendarYear = useSwitchCalendarYear()
  const switchPropertyYear = useSwitchPropertyYear()
  const [data, setData] = useState<SurplusYears | null>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    const next = await api<SurplusYears>(SURPLUS_PATH, { signal })
    if (!signal.aborted) setData(next)
  }, [])
  const { state, retry } = useLoad(load)
  const everything = chosen.length === 0 && filter.properties.kind !== 'some'
  const properties = useMemo(() => (data ? surplusChosen(data, chosen, everything) : []), [data, chosen, everything])
  const view = useMemo(() => surplusView(properties, range, grouping === 'property'), [properties, range, grouping])
  const place = everything ? 'Alle Objekte' : placeText(filter, chosen)
  const { rows, years } = view
  const fresh = isFresh(state)
  const hasData = rows.length > 0
  const chart = surplusChartOf(rows)
  const silent = silentText(view, range)

  // `propertyId` null: eine Summe, dann die Karte „Alle Objekte“ der Steuer
  async function openYear(year: number, propertyId: string | null) {
    const other = propertyId !== null && propertyId !== current?.id
    if (!(await (other ? switchPropertyYear(propertyId, year) : switchCalendarYear(year)))) return
    onNavigate('steuer', propertyId === null ? { kind: 'section', section: 'taxOverview' } : undefined)
  }
  const csv = () => {
    saveBlob(new Blob([surplusCsv(surplusFileBlocks(view, place))], { type: 'text/csv;charset=utf-8' }), listFilename('ueberschuss-je-jahr', place, range ? years.replace(' bis ', '-') : ''))
    toast([exportedText('Überschuss je Jahr', sel, []), ...(silent ? [silentText(view, range, true)] : []), ...(view.gap ? [view.gap] : [])].join(' '))
  }
  const print = () => surplusPrint(view, place, range, reportFacts(sel, [], [{ label: 'Jahre', value: years }]))

  return (
    <ReportFrame title={SURPLUS_TITLE} subtitle="Einnahmen, Werbungskosten und Überschuss nach Anlage V je Kalenderjahr." onClose={onClose}>
      <ReportBar sel={sel} groups={[]} ranges={[]} rows={0} dataYears={surplusDataYears(properties)} print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <p className="muted fine">{SURPLUS_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what="den Überschuss je Jahr">
        <div className="stack">
          {data && (chosen.length === 0 && !everything
            ? <p className="empty m-0">{NO_PROPERTY_TEXT}</p>
            : !hasData
              ? <p className={range ? 'empty m-0' : 'muted'}>{range ? `Für ${spanText(range)} gibt es zu dieser Auswahl keine Zahlen.` : SURPLUS_EMPTY}</p>
              : (
                <>
                  <Chart kind="grouped" title={`Überschuss je Kalenderjahr: ${place}`} categories={chart.categories} series={chart.series} categoryHeader="Jahr"
                    table={<SurplusTable rows={rows} caption={`Überschuss nach Anlage V je Kalenderjahr, ${years}: ${place}`} onOpenYear={(y) => void openYear(y, view.several || everything ? null : properties[0]?.propertyId ?? null)} />} />
                  {view.total && <PropertySums view={view} total={view.total} />}
                  <ReportSections count={view.blocks.length}>{view.blocks.map((b, i) => (
                    <ReportSection key={b.id} name={b.name} sum={`Überschuss ${surplusCells(view.perProperty[i]?.sums ?? null)[2] ?? ''}`} hints={new Set(b.rows.flatMap((r) => (r.note === '' ? [] : [r.note]))).size + (b.gap ? 1 : 0)} count={view.blocks.length} className="grid gap-2">
                      <SurplusTable rows={b.rows} caption={`Überschuss nach Anlage V je Kalenderjahr: ${b.name}`} onOpenYear={(y) => void openYear(y, b.id)} />
                      {b.gap && <p className="m-0">{b.gap}</p>}
                    </ReportSection>
                  ))}</ReportSections>
                  {silent && <p className="muted m-0">{silent}</p>}
                  {view.gap && <p className="m-0">{view.gap}</p>}
                </>
              ))}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
