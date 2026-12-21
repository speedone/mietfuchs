// „Leerstand und Mietausfall“ (#1108, Entwurf docs/superpowers/specs/2026-12-21-auswertungen-design.md): das Seitenfenster
// der Seite „Auswertungen“ für das gewählte Objekt und ein Kalenderjahr. Lädt `GET /api/vacancy/:year` und rechnet nichts
// selbst: Leerstand je Einheit nach der Regel der Belegung, entgangene Kaltmiete als Schätzung, Rückstand laut Mietkonto aus
// dem Mietkonto. Druck als Blatt am Ende von body (tenant-overview.css, `print-vacancy`), die CSV-Datei vom Server.
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { api, errorText, fmtEuro } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { usePeriod } from '../period'
import { localToday } from '../periodForm'
import { startPrint } from '../printJob'
import { isFresh, useLoad } from '../useLoad'
import { parseYearText } from '../yearText'
import { VACANCY_NOTE, type VacancyReport } from '../../../shared/vacancy.ts'
import {
  arrearsLine, vacancyArrearsRows, vacancyFilename, vacancyHead, vacancyPath, vacancyStartYear, vacancyUnitRows, windowText,
} from '../vacancyView'
import type { ReportViewProps } from '../reportViews'
import Drawer from './Drawer'
import LoadGate from './LoadGate'
import Table from './Table'
import YearField from './YearField'
import { useToast } from './feedback'

export const VACANCY_TITLE = 'Leerstand und Mietausfall'

/** Leerstand je Einheit, Zimmer unter ihrer Wohnung; die Summe der Schätzung im Fuß. */
export function VacancyUnitsTable({ report }: { report: VacancyReport }) {
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">Leerstand je Einheit {report.year}: {report.propertyName}</caption>
      <thead>
        <tr>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Leerstand</th>
          <th scope="col">Zeiträume</th>
          <th scope="col" className="num">Zuletzt vereinbarte Kaltmiete</th>
          <th scope="col" className="num">Entgangene Kaltmiete (Schätzung)</th>
        </tr>
      </thead>
      <tbody>
        {vacancyUnitRows(report).map((r) => (
          <tr key={r.key}>
            <th scope="row" data-label="Einheit" className={r.room ? 'vacancy-room' : undefined}>
              {r.name}
              {r.note && <div className="muted cell-sub whitespace-normal">{r.note}</div>}
            </th>
            <td className="num" data-label="Leerstand">
              {r.vacant}
              {r.months && <div className="muted cell-sub">{r.months}</div>}
            </td>
            <td className="whitespace-normal" data-label="Zeiträume">{r.spans}</td>
            <td className="num wraps" data-label="Zuletzt vereinbarte Kaltmiete">{r.basis}</td>
            <td className="num" data-label="Entgangene Kaltmiete (Schätzung)">{r.lost}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={4} data-label="Summe">Summe der Schätzung</th>
          <td className="num" data-label="Entgangene Kaltmiete (Schätzung)">{fmtEuro(report.totals.lostRentCents)}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

/** Rückstand je Mietverhältnis, wie das Mietkonto des Jahres (Stand heute). */
export function VacancyArrearsTable({ report }: { report: VacancyReport }) {
  const rows = vacancyArrearsRows(report)
  if (rows.length === 0) return null
  return (
    <Table className="stacked">
      <caption className="text-left text-s text-muted">Mietrückstand je Mietverhältnis</caption>
      <thead>
        <tr>
          <th scope="col">Mieter</th>
          <th scope="col">Einheit</th>
          <th scope="col" className="num">Rückstand</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" data-label="Mieter">
              {r.tenant}
              {r.note && <div className="muted cell-sub">{r.note}</div>}
            </th>
            <td data-label="Einheit">{r.unit}</td>
            <td className="num" data-label="Rückstand">{r.amount}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={2} data-label="Summe">Summe</th>
          <td className="num" data-label="Rückstand">{fmtEuro(report.totals.arrearsCents)}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

/** Das Blatt: Kopf, beide Tabellen, Satz zur Schätzung. Am Bildschirm unsichtbar. */
export function VacancySheet({ report }: { report: VacancyReport }) {
  return (
    <div className="vacancy-print">
      <h2>{VACANCY_TITLE}</h2>
      <dl className="overview-head">
        {vacancyHead(report, localToday()).map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{h.value}</dd></div>)}
      </dl>
      <VacancyUnitsTable report={report} />
      <h3>Mietrückstand laut Mietkonto</h3>
      <p>{arrearsLine(report)}</p>
      <VacancyArrearsTable report={report} />
      <p className="fine">{VACANCY_NOTE}</p>
    </div>
  )
}

function VacancyPrinter({ report, onDone }: { report: VacancyReport; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-vacancy')
    document.body.classList.add('print-vacancy')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `Leerstand und Mietausfall ${report.propertyName} ${report.year}`, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [report])
  return createPortal(<VacancySheet report={report} />, document.body)
}

export default function VacancyDrawer({ onClose }: ReportViewProps) {
  const toast = useToast()
  const { property } = useProperty()
  const { calendarYear } = usePeriod()
  const today = localToday()
  const currentYear = Number(today.slice(0, 4))
  const [yearText, setYearText] = useState(() => String(vacancyStartYear(calendarYear, today)))
  const parsed = parseYearText(yearText)
  const year = parsed.kind === 'year' && parsed.year <= currentYear ? parsed.year : null
  const [data, setData] = useState<VacancyReport | null>(null)
  const [printing, setPrinting] = useState<VacancyReport | null>(null)
  const propertyId = property?.id
  const load = useCallback(async (signal: AbortSignal) => {
    if (year === null) return
    const next = await api<VacancyReport>(vacancyPath(propertyId, year), { signal })
    if (!signal.aborted) setData(next)
  }, [propertyId, year])
  const { state, retry } = useLoad(load)
  const fresh = data !== null && year !== null && data.year === year && isFresh(state)
  const yearError = parsed.kind === 'invalid' ? parsed.short : parsed.kind === 'year' && parsed.year > currentYear ? 'Jahr liegt in der Zukunft' : undefined

  async function csv() {
    if (!data || year === null) return
    try {
      await saveDownload(vacancyPath(propertyId, year, 'csv'), vacancyFilename(data))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }

  return (
    <>
      <Drawer open title={VACANCY_TITLE} subtitle="Dieses Objekt, je Kalenderjahr."
        hint="Esc schließt" cancelLabel="Schließen" width={960} onClose={onClose}
        // Nur Ansicht: Das Jahr ist eine Auswahl, keine Eingabe, die beim Schließen verloren ginge
        value={propertyId}
        actions={<>
          <button type="button" className="btn" disabled={!fresh} onClick={() => data && setPrinting(data)}>Drucken</button>
          <button type="button" className="btn secondary" disabled={!fresh} onClick={() => void csv()}>Als CSV exportieren</button>
        </>}>
        <p className="muted fine">{VACANCY_NOTE}</p>
        <div className="field-grid">
          <YearField label="Jahr" value={yearText} onChange={setYearText} required max={currentYear} error={yearError} />
        </div>
        <LoadGate state={state} retry={retry} what="den Leerstand">
          <div className="stack">
            {/* Nur ein Ergebnis, das zum Jahr im Feld passt (Durchsicht C6) */}
            {data && year !== null && data.year === year && (
              <>
                <p className="muted">{data.window ? `Gezählt: ${windowText(data)}` : windowText(data)}</p>
                {data.units.length === 0
                  ? <p className="muted">In diesem Objekt gibt es keine Wohnung.</p>
                  : <VacancyUnitsTable report={data} />}
                <h3>Mietrückstand laut Mietkonto</h3>
                <p>{arrearsLine(data)}</p>
                <VacancyArrearsTable report={data} />
              </>
            )}
          </div>
        </LoadGate>
      </Drawer>
      {printing && <VacancyPrinter report={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
