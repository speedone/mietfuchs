// Auswertung „Betriebskosten je m² im Verlauf“ (#1101), geöffnet aus der Kachel der Seite „Auswertungen“ (reportViews.tsx).
// Das Seitenfenster lädt `GET /api/cost-per-area` für das gewählte Objekt und rechnet nichts selbst (Zeilen und Texte in
// costPerAreaView.ts). Drucken hängt das Blatt als Portal an `body` (`print-cost-per-area` in tenant-overview.css, A4 quer),
// „Als CSV exportieren“ holt die Datei vom Server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Drawer from './Drawer'
import Chart from './Chart'
import LoadGate from './LoadGate'
import Table from './Table'
import { useToast } from './feedback'
import { api, errorText, fmtDate } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { localToday } from '../periodForm'
import { startPrint } from '../printJob'
import { useLoad } from '../useLoad'
import type { ReportViewProps } from '../reportViews'
import { COST_PER_AREA_TITLE, EMPTY_TEXT, PRINT_CATEGORY_PERIODS, categoryLines, costPerAreaChart, costPerAreaPath, hasAnyHeating, hasAnyNotAllocable, overviewLines, printCategoryNote } from '../costPerAreaView'
import { COST_PER_AREA_NOTE, costPerAreaFilename, type CostPerAreaReport } from '../../../shared/costPerArea.ts'

// A4 quer: je Zeitraum eine Spalte in der Tabelle der Kostenarten
export const COST_PER_AREA_PRINT_CSS = '@page { size: A4 landscape; }'

/** Je Zeitraum eine Zeile: Fläche, Betriebskosten und je m², Heizung, nicht umlagefähig, Gesamtkosten wie die Abrechnung. */
export function CostPerAreaOverview({ report }: { report: CostPerAreaReport }) {
  const heating = hasAnyHeating(report)
  const other = hasAnyNotAllocable(report)
  const cols = 6 + (heating ? 1 : 0) + (other ? 1 : 0)
  // Die Veränderung zum Zeitraum davor steht als zweite Zeile unter dem Betrag: als eigene Spalten passten elf Spalten
  // nicht auf die Breite des Blatts (Druckbreite, print-width-views.mjs).
  const change = (text: string) => (text === '' ? null : <span className="cell-sub block">{text}</span>)
  return (
    <Table className="sticky-first cost-per-area-table" aria-label={`${COST_PER_AREA_TITLE}: je Abrechnungszeitraum`}>
      <thead>
        <tr>
          <th scope="col">Zeitraum</th>
          <th scope="col">Stand</th>
          <th scope="col" className="num">Fläche</th>
          <th scope="col" className="num">Betriebs­kosten</th>
          <th scope="col" className="num">je m² (Veränderung)</th>
          {heating && <th scope="col" className="num">Heizung und Warm­wasser (Veränderung)</th>}
          {other && <th scope="col" className="num">Nicht umlage­fähig</th>}
          <th scope="col" className="num">Gesamt­kosten (Veränderung)</th>
        </tr>
      </thead>
      <tbody>
        {overviewLines(report).flatMap((l) => [
          <tr key={l.key}>
            <th scope="row">{l.label}</th>
            <td>{l.state}</td>
            <td className="num">{l.area}</td>
            <td className="num">{l.operating}</td>
            <td className="num wraps">{l.perM2}{change(l.perM2Change)}</td>
            {heating && <td className="num wraps">{l.heating}{change(l.heatingChange)}</td>}
            {other && <td className="num">{l.notAllocable}</td>}
            <td className="num wraps">{l.total}{change(l.totalChange)}</td>
          </tr>,
          ...(l.notes.length > 0 ? [<tr key={`${l.key}-notes`} className="cost-per-area-note"><td colSpan={cols}>{l.notes.join(' ')}</td></tr>] : []),
        ])}
      </tbody>
    </Table>
  )
}

/** Je Kostenart der Betriebskosten eine Zeile, je Zeitraum Betrag, €/m² und Veränderung des Betrags; mit `last` nur die letzten Zeiträume (Druck). */
export function CostPerAreaCategories({ report, last }: { report: CostPerAreaReport; last?: number }) {
  const lines = categoryLines(report, last)
  if (lines.length === 0) return null
  const periods = last === undefined ? report.periods : report.periods.slice(-last)
  return (
    <Table className="sticky-first cost-per-area-table" aria-label={`${COST_PER_AREA_TITLE}: je Kostenart`}>
      <thead>
        <tr>
          <th scope="col">Kostenart</th>
          {periods.map((p) => <th key={p.key} scope="col" className="num">{p.label}</th>)}
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.category}>
            <th scope="row">{l.category}</th>
            {l.cells.map((c, i) => (
              <td key={periods[i]?.key ?? i} className="num wraps">
                {c.amount}
                {c.perM2 !== '' && <span className="cell-sub block">{c.perM2}</span>}
                {c.change !== '' && <span className="cell-sub block">{c.change}</span>}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

/** Das Blatt zum Drucken. Am Bildschirm unsichtbar. */
export function CostPerAreaSheet({ report }: { report: CostPerAreaReport }) {
  // Im Blatt steht kein Diagramm; was es am Bildschirm zu Rumpf, laufendem Zeitraum und getrennter Heizung sagt, schon.
  const chartNotes = costPerAreaChart(report)?.notes ?? []
  return (
    <div className="cost-per-area-print">
      <h2>{COST_PER_AREA_TITLE}</h2>
      <dl className="overview-head">
        <div><dt>Objekt</dt><dd>{report.propertyName}</dd></div>
        <div><dt>Stand</dt><dd>{fmtDate(localToday())}</dd></div>
      </dl>
      <CostPerAreaOverview report={report} />
      {chartNotes.length > 0 && <p className="fine">{chartNotes.join(' ')}</p>}
      <h3>Betriebskosten je Kostenart</h3>
      {printCategoryNote(report) !== '' && <p className="fine">{printCategoryNote(report)}</p>}
      <CostPerAreaCategories report={report} last={PRINT_CATEGORY_PERIODS} />
      <p className="fine">{COST_PER_AREA_NOTE}</p>
    </div>
  )
}

function CostPerAreaPrinter({ report, onDone }: { report: CostPerAreaReport; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-cost-per-area')
    document.body.classList.add('print-cost-per-area')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `${COST_PER_AREA_TITLE} ${report.propertyName}`, pageCss: COST_PER_AREA_PRINT_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [report])
  return createPortal(<CostPerAreaSheet report={report} />, document.body)
}

export default function CostPerAreaDrawer({ onClose }: ReportViewProps) {
  const toast = useToast()
  const { property } = useProperty()
  const propertyId = property?.id
  const [report, setReport] = useState<CostPerAreaReport | null>(null)
  const [printing, setPrinting] = useState<CostPerAreaReport | null>(null)
  const fetchReport = useCallback(async (signal: AbortSignal) => {
    const r = await api<CostPerAreaReport>(costPerAreaPath(propertyId), { signal })
    if (signal.aborted) return
    setReport(r)
  }, [propertyId])
  const { state, retry } = useLoad(fetchReport)
  const ready = report !== null && state.phase === 'ready' && !state.loading
  const empty = report !== null && report.periods.length === 0
  const chart = report ? costPerAreaChart(report) : null
  async function csv() {
    try {
      await saveDownload(costPerAreaPath(propertyId, 'csv'), costPerAreaFilename(report?.propertyName ?? ''))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <Drawer
        open
        title={COST_PER_AREA_TITLE}
        subtitle="Je Abrechnungszeitraum die Kosten der Abrechnung je Kostenart und je m², mit Veränderung zum Zeitraum davor."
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
        <LoadGate state={state} retry={retry} what={`die ${COST_PER_AREA_TITLE}`}>
          <div className="stack">
            {empty && <p className="muted m-0">{EMPTY_TEXT}</p>}
            {report && !empty && <p className="muted fine m-0">{COST_PER_AREA_NOTE}</p>}
            {chart && !empty && <Chart kind="grouped" title="Betriebskosten je m²" categories={chart.categories} series={chart.series} categoryHeader="Zeitraum" />}
            {chart && !empty && chart.notes.length > 0 && <p className="muted fine m-0">{chart.notes.join(' ')}</p>}
            {report && !empty && <CostPerAreaOverview report={report} />}
            {report && !empty && categoryLines(report).length > 0 && <h3 className="m-0">Betriebskosten je Kostenart</h3>}
            {report && !empty && <CostPerAreaCategories report={report} />}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <CostPerAreaPrinter report={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
