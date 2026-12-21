// Auswertung „Instandhaltung je Objekt“ (#1110), geöffnet aus der Kachel der Seite „Auswertungen“ (reportViews.tsx). Das
// Seitenfenster lädt `GET /api/maintenance-history` für das gewählte Objekt und rechnet nichts selbst (Texte und Zeilen in
// maintenanceHistoryView.ts): je Jahr die Erhaltung mit Abgleich zu den Werbungskosten, je Einheit über die Jahre mit
// Mittel und je m², je Jahr die Arbeiten. Drucken hängt das Blatt als Portal an `body` (`print-maintenance-history` in
// tenant-overview.css, A4 quer), „Als CSV exportieren“ holt die Datei vom Server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Drawer from './Drawer'
import Chart from './Chart'
import LoadGate from './LoadGate'
import Table from './Table'
import { useToast } from './feedback'
import { api, errorText } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { startPrint } from '../printJob'
import { softBreak } from '../softBreak'
import { useLoad } from '../useLoad'
import type { ReportViewProps } from '../reportViews'
import { EMPTY_TEXT, MAINTENANCE_TITLE, averageText, breakdownLines, cappedText, maintenanceChart, maintenancePath, PRINTED_YEARS, printedUnitNote, unitTable, yearLines } from '../maintenanceHistoryView'
import { MAINTENANCE_NOTE, maintenanceFilename, type MaintenanceHistory } from '../../../shared/maintenanceHistory.ts'

// A4 quer: je Jahr eine Spalte in der Tabelle je Einheit
export const MAINTENANCE_PRINT_CSS = '@page { size: A4 landscape; }'

export function MaintenanceYearTable({ history }: { history: MaintenanceHistory }) {
  return (
    <Table className="stacked" aria-label={`${MAINTENANCE_TITLE}: je Jahr`}>
      <thead>
        <tr>
          <th scope="col">Jahr</th>
          <th scope="col" className="num">Erhaltung</th>
          <th scope="col" className="num">je m²</th>
          <th scope="col" className="num">davon aus Arbeiten</th>
          <th scope="col" className="num">Werbungskosten (Steuer)</th>
          <th scope="col">Hinweis</th>
        </tr>
      </thead>
      <tbody>
        {yearLines(history).map((l) => (
          <tr key={l.key}>
            <th scope="row">{l.year}</th>
            <td className="num" data-label="Erhaltung">{l.total}</td>
            <td className="num" data-label="je m²">{l.perM2}</td>
            <td className="num" data-label="davon aus Arbeiten">{l.fromWorks}</td>
            <td className="num" data-label="Werbungskosten (Steuer)">{l.tax}</td>
            <td data-label="Hinweis">{l.note}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

export function MaintenanceUnitTable({ history, last }: { history: MaintenanceHistory; last?: number }) {
  const { years, lines } = unitTable(history, last)
  return (
    <Table className="stacked maintenance-unit-table" aria-label={`${MAINTENANCE_TITLE}: je Einheit`}>
      <thead>
        <tr>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Fläche</th>
          {years.map((y) => <th key={y} scope="col" className="num">{y}</th>)}
          <th scope="col" className="num">Mittel je Jahr</th>
          <th scope="col" className="num">je m² und Jahr</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.key} className={l.key === 'summe' ? 'maintenance-sum' : undefined}>
            <th scope="row">{l.name}</th>
            <td className="num" data-label="Fläche">{l.area}</td>
            {l.cells.map((c, i) => <td key={years[i] ?? i} className="num nowrap" data-label={String(years[i] ?? '')}>{c}</td>)}
            <td className="num nowrap" data-label="Mittel je Jahr">{l.avg}</td>
            <td className="num nowrap" data-label="je m² und Jahr">{l.perM2}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  )
}

function BreakdownTable({ year, lines }: ReturnType<typeof breakdownLines>[number]) {
  return (
    <Table className="stacked" aria-label={`Arbeiten und Positionen ${year}`}>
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

/** Das Blatt zum Drucken: beide Tabellen, das Mittel und je Jahr die Arbeiten. Am Bildschirm unsichtbar. */
export function MaintenanceSheet({ history }: { history: MaintenanceHistory }) {
  return (
    <div className="maintenance-history-print">
      <h2>{MAINTENANCE_TITLE}</h2>
      <dl className="overview-head">
        <div><dt>Objekt</dt><dd>{history.propertyName}</dd></div>
        <div><dt>Bis</dt><dd>{history.toYear}</dd></div>
      </dl>
      <MaintenanceYearTable history={history} />
      <MaintenanceUnitTable history={history} last={PRINTED_YEARS} />
      <p className="fine">{[averageText(history), printedUnitNote(history), MAINTENANCE_NOTE, cappedText(history)].filter((t) => t !== '').join(' ')}</p>
      {breakdownLines(history).filter((b) => b.lines.length > 0).map((b) => (
        <section key={b.year}>
          <h3>{`Arbeiten und Positionen ${b.year}`}</h3>
          <BreakdownTable {...b} />
        </section>
      ))}
    </div>
  )
}

function MaintenancePrinter({ history, onDone }: { history: MaintenanceHistory; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-maintenance-history')
    document.body.classList.add('print-maintenance-history')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `${MAINTENANCE_TITLE} ${history.propertyName}`, pageCss: MAINTENANCE_PRINT_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [history])
  return createPortal(<MaintenanceSheet history={history} />, document.body)
}

export default function MaintenanceHistoryDrawer({ onClose }: ReportViewProps) {
  const toast = useToast()
  const { property } = useProperty()
  const propertyId = property?.id
  const [history, setHistory] = useState<MaintenanceHistory | null>(null)
  const [printing, setPrinting] = useState<MaintenanceHistory | null>(null)
  const fetchHistory = useCallback(async (signal: AbortSignal) => {
    const r = await api<MaintenanceHistory>(maintenancePath(propertyId), { signal })
    if (signal.aborted) return
    setHistory(r)
  }, [propertyId])
  const { state, retry } = useLoad(fetchHistory)
  const ready = history !== null && state.phase === 'ready' && !state.loading
  const empty = history !== null && history.years.length === 0
  const chart = history && !empty ? maintenanceChart(history) : null
  async function csv() {
    try {
      await saveDownload(maintenancePath(propertyId, 'csv'), maintenanceFilename(history?.propertyName ?? ''))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <>
      <Drawer
        open
        title={MAINTENANCE_TITLE}
        subtitle="Je Jahr und Wohnung die nicht umlagefähigen Kosten (Reparatur, Erneuerung, auch Verwaltung) mit den Arbeiten und dem Mittel je m²."
        hint="Esc schließt"
        cancelLabel="Schließen"
        width={1040}
        onClose={onClose}
        // Nur Ansicht: Der Stand ist das Objekt; Schließen fragt nie nach Änderungen.
        value={propertyId}
        actions={<>
          <button className="btn" disabled={!ready || empty} onClick={() => history && setPrinting(history)}>Drucken</button>
          <button className="btn secondary" disabled={!ready || empty} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}
      >
        <LoadGate state={state} retry={retry} what={`die Auswertung „${MAINTENANCE_TITLE}“`}>
          <div className="stack">
            {empty && <p className="muted m-0">{EMPTY_TEXT}</p>}
            {history && !empty && (
              <>
                <p className="muted fine m-0">{[MAINTENANCE_NOTE, cappedText(history)].filter((t) => t !== '').join(' ')}</p>
                {chart && chart.categories.length > 0 && (
                  <Chart kind="stacked" title="Erhaltung im Verlauf" categories={chart.categories} series={chart.series} categoryHeader="Jahr" />
                )}
                <MaintenanceYearTable history={history} />
                <p className="m-0">{averageText(history)}</p>
                <MaintenanceUnitTable history={history} />
                <h3 className="m-0">Arbeiten und Positionen je Jahr</h3>
                <div className="grid gap-2">
                  {breakdownLines(history).map((b) => (
                    <details key={b.year} open={b.year === history.years[history.years.length - 1]?.year}>
                      <summary>{`${b.year}: ${b.lines.length === 0 ? 'keine Erhaltung, keine Arbeit' : `${b.lines.length} ${b.lines.length === 1 ? 'Eintrag' : 'Einträge'}`}`}</summary>
                      {b.lines.length > 0 && <BreakdownTable {...b} />}
                    </details>
                  ))}
                </div>
              </>
            )}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <MaintenancePrinter history={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
