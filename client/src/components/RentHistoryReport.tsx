// Bericht „Miete im Verlauf“ (#1107), geöffnet auf der Seite „Berichte“. Lädt `GET /api/rent-history` je gewähltem Objekt (#1144) und
// rechnet nichts neu: Filter, Jahre, Durchschnitt und Texte in rentHistoryView.ts. Bei einem Objekt nimmt das Diagramm die Tabelle des
// Berichts als seine Tabelle (`table` an `Chart`), denn sie nennt jede seiner Zahlen; bei mehreren steht davor der Durchschnitt je
// Objekt. Blatt (`ListPrint`, A4 quer) und Datei (shared/rentHistoryCsv.ts) entstehen in der Seite.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import {
  EMPTY_SEVERAL_TEXT, EMPTY_TEXT, perM2Text, RENT_HISTORY_TITLE, rentHistoryPath, rentHistoryPrint, rentHistoryView, rentYears,
  type AverageLine, type AverageTable, type RentPart, type RentTable, type RentView,
} from '../rentHistoryView'
import { areaRanges, effectiveText, placeText, spanText } from '../reportFilter'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { TenantText } from '../tenancyFileContext'
import { useReportParts, useWhenFresh } from '../useReportParts'
import type { RentHistoryReport as Report } from '../../../shared/rentHistory.ts'
import { rentHistoriesCsv } from '../../../shared/rentHistoryCsv.ts'
import Chart from './Chart'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import ReportBar, { missingText, NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import ReportSection, { ReportSections } from './ReportSection'
import Table from './Table'

const fetchReport = (propertyId: string, signal: AbortSignal): Promise<Report> => api<Report>(rentHistoryPath(propertyId), { signal })

/** Je Wohnung eine Zeile, je Stichtag Kaltmiete und je m² mit Mieter; darunter der Abstand je m². Die Spalten heißen
 *  nach dem Jahr (Stand am 1. Januar) und „heute“, jede Zelle nennt ihren Tag als Beschriftung. */
function UnitsTable({ name, table: t }: { name: string; table: RentTable }) {
  return (
    <Table className="stacked rent-history-table" aria-label={name}>
      <thead>
        <tr>
          <th scope="col">Wohnung</th>
          <th scope="col" className="num">Fläche</th>
          {t.columns.map((c) => <th key={c.key} scope="col" className="num">{c.head}</th>)}
          {t.change && <th scope="col">Letzte Änderung</th>}
        </tr>
      </thead>
      <tbody>
        {t.lines.map((l) => (
          <tr key={l.key}>
            <th scope="row">{l.name}</th>
            <td className="num" data-label="Fläche">{l.area}</td>
            {l.cells.map((c, i) => (
              <td key={t.columns[i]?.key ?? i} className="num wraps" data-label={t.columns[i]?.label ?? ''}>
                <span className="nowrap">{c.rent}</span>
                {c.perM2 !== '' && <span className="cell-sub block nowrap">{c.perM2}</span>}
                {c.tenant !== '' && <span className="cell-sub block"><TenantText text={c.tenant} tenants={c.ref ? [c.ref] : []} /></span>}
                {c.note !== '' && <span className="cell-sub block">{c.note}</span>}
              </td>
            ))}
            {t.change && <td data-label="Letzte Änderung">{l.lastChange}</td>}
          </tr>
        ))}
        {t.spreads.map((s) => (
          <tr key={s.key} className="rent-history-spread">
            <th scope="row">{s.label}</th>
            <td className="num" data-label="Fläche" />
            {s.cells.map((c, i) => (
              <td key={t.columns[i]?.key ?? i} className="num wraps" data-label={t.columns[i]?.label ?? ''}>
                <span className="nowrap">{c.spread}</span>
                {c.range !== '' && <span className="cell-sub block">{c.range.replace(/ bis .*$/, ' bis ')}<span className="nowrap">{c.range.replace(/^.* bis /, '')}</span></span>}
              </td>
            ))}
            {t.change && <td data-label="Letzte Änderung" />}
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

function AveragesTable({ table: t }: { table: AverageTable }) {
  const line = (l: AverageLine, strong: boolean) => (
    <tr key={l.key}>
      <th scope="row">{strong ? <strong>{l.name}</strong> : l.name}</th>
      {l.cells.map(([value, count], i) => (
        <td key={t.columns[i]?.key ?? i} className="num" data-label={t.columns[i]?.label ?? ''}>{strong ? <strong>{value}</strong> : value}{count && <span className="cell-sub block">{count}</span>}</td>
      ))}
    </tr>
  )
  return (
    <Table className="stacked" aria-label={`${RENT_HISTORY_TITLE}: Durchschnitt je Objekt`}>
      <thead><tr><th scope="col">Objekt</th>{t.columns.map((c) => <th key={c.key} scope="col" className="num">{c.head}</th>)}</tr></thead>
      <tbody>{t.lines.map((l) => line(l, false))}{t.foot.map((l) => line(l, true))}</tbody>
    </Table>
  )
}

function Body({ view }: { view: RentView }) {
  const { chart } = view
  const own = view.averages ? <AveragesTable table={view.averages} /> : <UnitsTable name={`${RENT_HISTORY_TITLE}: Kaltmiete je Wohnung`} table={view.table} />
  return (
    <div className="stack">
      <p className="muted fine m-0">{view.notes.join(' ')}</p>
      {chart
        ? <Chart kind="line" title={view.several ? 'Durchschnittliche Kaltmiete je m²' : 'Kaltmiete je m²'} categories={chart.categories} series={chart.series} format={perM2Text} categoryHeader="Stichtag" table={own} />
        : own}
      {[...view.gaps, ...view.remarks].map((t) => <p key={t} className="m-0">{t}</p>)}
      {view.several && (view.blocks.length > 0
        ? <ReportSections count={view.blocks.length}>{view.blocks.map((b) => (
          <ReportSection key={b.id} name={b.name} sum={b.latest} hints={b.hints} count={view.blocks.length} className="stack">
            {b.notes.length > 0 && <p className="muted fine m-0">{b.notes.join(' ')}</p>}
            <UnitsTable name={`${b.name}: Kaltmiete je Wohnung`} table={b.table} />
          </ReportSection>
        ))}</ReportSections>
        : <UnitsTable name={`${RENT_HISTORY_TITLE}: Kaltmiete je Wohnung`} table={view.table} />)}
    </div>
  )
}

export default function RentHistoryReport({ onClose }: ReportViewProps) {
  const sel = useReportSelection('rentHistory')
  const { filter, applied, scope, range, grouping, several, chosen } = sel
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, '', fetchReport)
  const toast = useToast()
  const parts = useMemo((): RentPart[] => loaded.map((p) => ({ id: p.id, name: p.name, report: p.data, ownedFrom: chosen.find((c) => c.id === p.id)?.ownershipTransferOn ?? null })), [loaded, chosen])
  const view = useMemo(() => rentHistoryView(parts, applied, range, grouping === 'property', several), [parts, applied, range, grouping, several])
  const units = useMemo(() => parts.flatMap((p) => p.report.units), [parts])
  const narrowed = effectiveText(filter, scope)
  const hasData = !view.empty
  const archived = !several && parts.some((p) => p.report.archivedOn)
  const last = archived ? (view.table.change ? 'am Tag des Übergangs' : '') : view.now ? 'heute' : ''
  const shown = useWhenFresh({ view, failed, range, several, narrowed: narrowed !== '', any: parts.some((p) => p.report.columns.length > 0), loaded: parts.length > 0, none: chosen.length === 0, last }, fresh)
  const csv = () => {
    saveBlob(new Blob([rentHistoriesCsv(view.parts.map((p) => ({ property: p.name, report: p.report })), several)], { type: 'text/csv;charset=utf-8' }), reportFilename('miete-im-verlauf', range ? view.span.replace(' bis ', '-') : '', sel, failed))
    toast([exportedText('Miete im Verlauf', sel, failed), ...view.gaps].join(' '))
  }
  const print = () => rentHistoryPrint(view, placeText(filter, chosen), reportFacts(sel, failed, [{ label: 'Jahre', value: `${view.span} (Stand am 1. Januar)` }]))
  return (
    <ReportFrame title={RENT_HISTORY_TITLE} subtitle={`Je Wohnung die Kaltmiete am 1. Januar jedes Jahres (Spalte je Jahr)${shown.last === '' ? ', je m² und mit Abstand' : ` und ${shown.last}, je m², mit letzter Änderung und Abstand`}.`} onClose={onClose}>
      <ReportBar sel={sel} groups={[]} ranges={areaRanges(scope, units.map((u) => (u.areaM2 > 0 ? u.areaM2 : null)), filter)} rows={units.length} dataYears={rentYears(parts)}
        print={hasData ? print : null} csv={hasData ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <LoadGate state={state} retry={retryFrom(retry)} what={`den Bericht „${RENT_HISTORY_TITLE}“${progress ? ` (${progress})` : ''}`}>
        {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
        <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
        {shown.failed.length > 0 && !shown.view.empty && <p className="m-0">{`Der Durchschnitt ist ${missingText(shown.failed)}.`}</p>}
        {shown.loaded && (!shown.view.empty
          ? <Body view={shown.view} />
          : shown.any
            ? <div><p className="empty m-0">{shown.range && !shown.narrowed ? `Für ${spanText(shown.range)} gibt es zu dieser Auswahl keine Zahlen.` : 'Zu dieser Auswahl gibt es keine Zahlen.'}</p>{shown.view.gaps.map((t) => <p key={t} className="m-0">{t}</p>)}</div>
            : <p className="muted m-0">{shown.several ? EMPTY_SEVERAL_TEXT : EMPTY_TEXT}</p>)}
      </LoadGate>
    </ReportFrame>
  )
}
