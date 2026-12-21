// Auswertung „Miete im Verlauf“ (#1107), geöffnet aus der Kachel der Seite „Auswertungen“ (reportViews.tsx). Das
// Seitenfenster lädt `GET /api/rent-history` für das gewählte Objekt und rechnet nichts selbst (Texte und Zeilen in
// rentHistoryView.ts). Das Diagramm nimmt die Tabelle des Fensters als seine Tabelle (`table` an `Chart`), denn sie nennt
// jede seiner Zahlen. Drucken hängt das Blatt als Portal an `body` (`print-rent-history` in tenant-overview.css, A4 quer),
// „Als CSV exportieren“ holt die Datei vom Server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Drawer from './Drawer'
import Chart from './Chart'
import LoadGate from './LoadGate'
import Table from './Table'
import { useToast } from './feedback'
import { api, errorText, fmtDate, fmtEuro } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { startPrint } from '../printJob'
import { useLoad } from '../useLoad'
import type { ReportViewProps } from '../reportViews'
import { EMPTY_TEXT, RENT_HISTORY_TITLE, columnHead, columnLabel, notResidentialText, printedNote, printedReport, rentHistoryChart, rentHistoryPath, spreadLines, unitLines } from '../rentHistoryView'
import { RENT_HISTORY_NOTE, rentHistoryFilename, type RentHistoryReport } from '../../../shared/rentHistory.ts'

// A4 quer: je Stichtag eine Spalte
export const RENT_HISTORY_PRINT_CSS = '@page { size: A4 landscape; }'

/** Je Wohnung eine Zeile, je Stichtag Kaltmiete und je m² mit Mieter; darunter der Abstand je m². Die Spalten heißen
 *  nach dem Jahr (Stand am 1. Januar) und „heute“, jede Zelle nennt ihren Tag als Beschriftung. */
export function RentHistoryTable({ report }: { report: RentHistoryReport }) {
  const labels = report.columns.map(columnLabel)
  const heads = report.columns.map(columnHead)
  return (
    <Table className="stacked rent-history-table" aria-label={`${RENT_HISTORY_TITLE}: Kaltmiete je Wohnung`}>
      <thead>
        <tr>
          <th scope="col">Wohnung</th>
          <th scope="col" className="num">Fläche</th>
          {heads.map((h, i) => <th key={report.columns[i]?.day ?? i} scope="col" className="num">{h}</th>)}
          <th scope="col">Letzte Änderung</th>
        </tr>
      </thead>
      <tbody>
        {unitLines(report).map((l) => (
          <tr key={l.key}>
            <th scope="row">{l.name}</th>
            <td className="num" data-label="Fläche">{l.area}</td>
            {l.cells.map((c, i) => (
              <td key={report.columns[i]?.day ?? i} className="num wraps" data-label={labels[i] ?? ''}>
                <span className="nowrap">{c.rent}</span>
                {c.perM2 !== '' && <span className="cell-sub block nowrap">{c.perM2}</span>}
                {c.tenant !== '' && <span className="cell-sub block">{c.tenant}</span>}
                {c.note !== '' && <span className="cell-sub block">{c.note}</span>}
              </td>
            ))}
            <td data-label="Letzte Änderung">{l.lastChange}</td>
          </tr>
        ))}
        {spreadLines(report).map((s) => (
          <tr key={s.key} className="rent-history-spread">
            <th scope="row">{s.label}</th>
            <td className="num" data-label="Fläche" />
            {s.cells.map((c, i) => (
              <td key={report.columns[i]?.day ?? i} className="num wraps" data-label={labels[i] ?? ''}>
                <span className="nowrap">{c.spread}</span>
                {c.range !== '' && <span className="cell-sub block">{c.range}</span>}
              </td>
            ))}
            <td data-label="Letzte Änderung" />
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

/** Das Blatt zum Drucken. Am Bildschirm unsichtbar. */
export function RentHistorySheet({ report: full }: { report: RentHistoryReport }) {
  const { report, omitted } = printedReport(full)
  const other = notResidentialText(report.notResidential)
  const cut = printedNote(omitted)
  return (
    <div className="rent-history-print">
      <h2>{RENT_HISTORY_TITLE}</h2>
      <dl className="overview-head">
        <div><dt>Objekt</dt><dd>{report.propertyName}</dd></div>
        <div><dt>Stand</dt><dd>{fmtDate(report.today)}</dd></div>
      </dl>
      <RentHistoryTable report={report} />
      <p className="fine">{[RENT_HISTORY_NOTE, other, cut].filter((t) => t !== '').join(' ')}</p>
    </div>
  )
}

function RentHistoryPrinter({ report, onDone }: { report: RentHistoryReport; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-rent-history')
    document.body.classList.add('print-rent-history')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `${RENT_HISTORY_TITLE} ${report.propertyName}`, pageCss: RENT_HISTORY_PRINT_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [report])
  return createPortal(<RentHistorySheet report={report} />, document.body)
}

const perM2Format = (cents: number): string => `${fmtEuro(cents)}/m²`

export default function RentHistoryDrawer({ onClose }: ReportViewProps) {
  const toast = useToast()
  const { property } = useProperty()
  const propertyId = property?.id
  const [report, setReport] = useState<RentHistoryReport | null>(null)
  const [printing, setPrinting] = useState<RentHistoryReport | null>(null)
  const fetchReport = useCallback(async (signal: AbortSignal) => {
    const r = await api<RentHistoryReport>(rentHistoryPath(propertyId), { signal })
    if (signal.aborted) return
    setReport(r)
  }, [propertyId])
  const { state, retry } = useLoad(fetchReport)
  const ready = report !== null && state.phase === 'ready' && !state.loading
  const empty = report !== null && report.columns.length === 0
  const chart = report && !empty ? rentHistoryChart(report) : null
  const other = report ? notResidentialText(report.notResidential) : ''
  async function csv() {
    try {
      await saveDownload(rentHistoryPath(propertyId, 'csv'), rentHistoryFilename(report?.propertyName ?? ''))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <Drawer
        open
        title={RENT_HISTORY_TITLE}
        subtitle="Je Wohnung die Kaltmiete am 1. Januar jedes Jahres (Spalte je Jahr) und heute, je m², mit letzter Änderung und Abstand."
        hint="Esc schließt"
        cancelLabel="Schließen"
        width={1040}
        onClose={onClose}
        // Nur Ansicht: Der Stand ist das Objekt, wie bei der Müllmeldung; Schließen fragt nie nach Änderungen.
        value={propertyId}
        actions={<>
          <button className="btn" disabled={!ready || empty} onClick={() => report && setPrinting(report)}>Drucken</button>
          <button className="btn secondary" disabled={!ready || empty} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}
      >
        <LoadGate state={state} retry={retry} what={`die Auswertung „${RENT_HISTORY_TITLE}“`}>
          <div className="stack">
            {empty && <p className="muted m-0">{EMPTY_TEXT}</p>}
            {report && !empty && <p className="muted fine m-0">{RENT_HISTORY_NOTE}{other !== '' ? ` ${other}` : ''}</p>}
            {report && !empty && (chart
              ? <Chart kind="line" title="Kaltmiete je m²" categories={chart.categories} series={chart.series} format={perM2Format} categoryHeader="Stichtag" table={<RentHistoryTable report={report} />} />
              : <RentHistoryTable report={report} />)}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <RentHistoryPrinter report={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
