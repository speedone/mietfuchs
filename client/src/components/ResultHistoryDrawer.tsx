// Auswertung „Ergebnisse der Abrechnungen über die Jahre“ (#1109), geöffnet aus der Kachel der Seite „Auswertungen“
// (reportViews.tsx). Das Seitenfenster lädt `GET /api/result-history` für das gewählte Objekt und rechnet nichts selbst
// (Texte und Zeilen in resultHistoryView.ts). Oben je Zeitraum Summen und Deckung (zugleich die Tabelle des Diagramms),
// darunter je Mieter das Ergebnis jedes Zeitraums. Drucken hängt das Blatt als Portal an `body` (`print-result-history` in
// tenant-overview.css, A4 quer), „Als CSV exportieren“ holt die Datei vom Server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Drawer from './Drawer'
import Chart from './Chart'
import LoadGate from './LoadGate'
import Table from './Table'
import { TextNotice } from './Notice'
import { useToast } from './feedback'
import { api, errorText, fmtDate } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { startPrint } from '../printJob'
import { useLoad } from '../useLoad'
import type { ReportViewProps } from '../reportViews'
import { EMPTY_TEXT, RESULT_HISTORY_NOTE, noticeLines, periodLines, printedNote, printedReport, resultHistoryChart, resultHistoryPath, tenantLines } from '../resultHistoryView'
import { RESULT_HISTORY_TITLE, resultHistoryFilename, type ResultHistoryReport } from '../../../shared/resultHistory.ts'

// A4 quer: je Zeitraum eine Spalte
export const RESULT_HISTORY_PRINT_CSS = '@page { size: A4 landscape; }'

/** Je Zeitraum Stand, Kosten, Vorauszahlungen, Deckung, Nachzahlungen, Guthaben und Ergebnis. */
export function ResultPeriodTable({ report }: { report: ResultHistoryReport }) {
  return (
    <Table className="stacked" aria-label={`${RESULT_HISTORY_TITLE}: Summe je Zeitraum`}>
      <thead>
        <tr>
          <th scope="col">Zeitraum</th>
          <th scope="col">Stand</th>
          <th scope="col" className="num">Kosten</th>
          <th scope="col" className="num">Vorauszahlungen</th>
          <th scope="col" className="num">Deckung</th>
          <th scope="col" className="num">Nachzahlungen</th>
          <th scope="col" className="num">Guthaben</th>
          <th scope="col" className="num">Ergebnis</th>
        </tr>
      </thead>
      <tbody>
        {periodLines(report).map((l) => (
          <tr key={l.key}>
            <th scope="row">{l.label}</th>
            <td data-label="Stand">{l.stand}</td>
            <td className="num nowrap" data-label="Kosten">{l.costs}</td>
            <td className="num nowrap" data-label="Vorauszahlungen">{l.prepayments}</td>
            <td className="num nowrap" data-label="Deckung">{l.coverage}</td>
            <td className="num nowrap" data-label="Nachzahlungen">{l.backPayment}</td>
            <td className="num nowrap" data-label="Guthaben">{l.credit}</td>
            <td className="num wraps" data-label="Ergebnis">
              {l.balance}
              {l.problems.map((p) => <span key={p} className="cell-sub block">{p}</span>)}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

/** Je Mieter eine Zeile, je Zeitraum das Ergebnis in Worten, mit Heizkosten getrennt darunter. */
export function ResultTenantTable({ report }: { report: ResultHistoryReport }) {
  const labels = report.periods.map((p) => p.label)
  return (
    <Table className="stacked result-history-table" aria-label={`${RESULT_HISTORY_TITLE}: Ergebnis je Mieter`}>
      <thead>
        <tr>
          <th scope="col">Mieter</th>
          {labels.map((l, i) => <th key={report.periods[i]?.key ?? i} scope="col" className="num">{l}</th>)}
        </tr>
      </thead>
      <tbody>
        {tenantLines(report).map((t) => (
          <tr key={t.key}>
            <th scope="row">{t.name}<span className="cell-sub block">{t.unit}</span></th>
            {t.cells.map((c, i) => (
              <td key={report.periods[i]?.key ?? i} className={`num wraps${c.above ? ' result-history-above' : ''}`} data-label={labels[i] ?? ''}>
                <span className="nowrap">{c.result}</span>
                {c.parts.map((p) => <span key={p} className="cell-sub block nowrap">{p}</span>)}
                {c.note !== '' && <span className="cell-sub block">{c.note}</span>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

function ResultNotices({ report }: { report: ResultHistoryReport }) {
  const notices = noticeLines(report)
  if (notices.length === 0) return null
  return <>{notices.map((n) => <TextNotice key={n.key} level="hint" title={n.title} text={n.text} />)}</>
}

/** Das Blatt zum Drucken. Am Bildschirm unsichtbar. */
export function ResultHistorySheet({ report: full }: { report: ResultHistoryReport }) {
  const { report, omitted } = printedReport(full)
  return (
    <div className="result-history-print">
      <h2>{RESULT_HISTORY_TITLE}</h2>
      <dl className="overview-head">
        <div><dt>Objekt</dt><dd>{report.propertyName}</dd></div>
        <div><dt>Stand</dt><dd>{fmtDate(report.today)}</dd></div>
      </dl>
      <ResultPeriodTable report={full} />
      <ResultTenantTable report={report} />
      <ResultNotices report={full} />
      <p className="fine">{[RESULT_HISTORY_NOTE, printedNote(omitted)].filter((t) => t !== '').join(' ')}</p>
    </div>
  )
}

function ResultHistoryPrinter({ report, onDone }: { report: ResultHistoryReport; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-result-history')
    document.body.classList.add('print-result-history')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `${RESULT_HISTORY_TITLE} ${report.propertyName}`, pageCss: RESULT_HISTORY_PRINT_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [report])
  return createPortal(<ResultHistorySheet report={report} />, document.body)
}

export default function ResultHistoryDrawer({ onClose }: ReportViewProps) {
  const toast = useToast()
  const { property } = useProperty()
  const propertyId = property?.id
  const [report, setReport] = useState<ResultHistoryReport | null>(null)
  const [printing, setPrinting] = useState<ResultHistoryReport | null>(null)
  const fetchReport = useCallback(async (signal: AbortSignal) => {
    const r = await api<ResultHistoryReport>(resultHistoryPath(propertyId), { signal })
    if (signal.aborted) return
    setReport(r)
  }, [propertyId])
  const { state, retry } = useLoad(fetchReport)
  const ready = report !== null && state.phase === 'ready' && !state.loading
  const empty = report !== null && report.periods.length === 0
  const chart = report && !empty ? resultHistoryChart(report) : null
  async function csv() {
    try {
      await saveDownload(resultHistoryPath(propertyId, 'csv'), resultHistoryFilename(report?.propertyName ?? ''))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <Drawer
        open
        title={RESULT_HISTORY_TITLE}
        subtitle="Je Abrechnungszeitraum das Ergebnis jedes Mieters, Betriebs- und Heizkosten getrennt, mit Summe und Deckung."
        hint="Esc schließt"
        cancelLabel="Schließen"
        width={1040}
        onClose={onClose}
        // Nur Ansicht: Der Stand ist das Objekt; Schließen fragt nie nach Änderungen.
        value={propertyId}
        actions={<>
          <button className="btn" disabled={!ready || empty} onClick={() => report && setPrinting(report)}>Drucken</button>
          <button className="btn secondary" disabled={!ready || empty} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}
      >
        <LoadGate state={state} retry={retry} what={`die Auswertung „${RESULT_HISTORY_TITLE}“`}>
          <div className="stack">
            {empty && <p className="muted m-0">{EMPTY_TEXT}</p>}
            {report && !empty && <p className="muted fine m-0">{RESULT_HISTORY_NOTE}</p>}
            {report && !empty && (chart
              ? <Chart kind="grouped" title="Nachzahlungen und Guthaben je Zeitraum" categories={chart.categories} series={chart.series} categoryHeader="Zeitraum" table={<ResultPeriodTable report={report} />} />
              : <ResultPeriodTable report={report} />)}
            {report && !empty && <ResultNotices report={report} />}
            {report && !empty && <ResultTenantTable report={report} />}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <ResultHistoryPrinter report={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
