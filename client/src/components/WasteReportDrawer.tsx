// Müllmeldung (#964): Personen je Einheit und Monat eines Objekts, Summe je Eingang und gesamt. Das Seitenfenster lädt
// `GET /api/waste-report` und rechnet nichts selbst; Drucken hängt das Blatt als Portal an `body` (waste-report.css,
// `print-waste-report`, A4 quer), „Als CSV exportieren“ holt die Datei vom Server. Einstieg unter der Tabelle der
// Wohnungen in den Stammdaten (`WasteReportLauncher`), neben der Belegung.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Drawer from './Drawer'
import Field from './Field'
import Table from './Table'
import YearField from './YearField'
import { NoticeBox } from './Notice'
import { api, errorText } from '../api'
import { saveDownload } from '../download'
import { useProperty } from '../property'
import { useToast } from './feedback'
import { localToday } from '../periodForm'
import { parseYearText } from '../yearText'
import { startPrint } from '../printJob'
import { focusOpener, useDrawerTarget, type FocusProps } from '../focus'
import { WASTE_DAY_DEFAULT, WASTE_MONTHS, WASTE_SOURCE_NOTE, cellText, emptyMonthsText, wasteDayOptions, wasteHead, wasteIssues, wasteReportPath, type WasteChoice } from '../wasteReportView'
import { wasteReportFilename, type WasteReport } from '../../../shared/wasteReport.ts'

// A4 quer nur für diesen Druck (wie der Jahresplan, #801): zwölf Monate passen hochkant nicht lesbar.
export const WASTE_PRINT_CSS = '@page { size: A4 landscape; }'

/** Die Tabelle: je Eingang die Einheiten, ihre Summe und die leeren Monate, am Ende die Summe gesamt. */
export function WasteReportTable({ report: r }: { report: WasteReport }) {
  return (
    <Table className="sticky-first waste-report-table" aria-label={`Müllmeldung ${r.year}: Personen je Einheit und Monat`}>
      <thead>
        <tr>
          <th scope="col">Einheit</th>
          {WASTE_MONTHS.map((m) => <th key={m} scope="col" className="num">{m}</th>)}
          <th scope="col" className="num">Personen­monate</th>
        </tr>
      </thead>
      {r.groups.map((g) => {
        const empty = emptyMonthsText(g.empty)
        return (
          <tbody key={g.address}>
            <tr className="waste-group-head"><th scope="colgroup" colSpan={14}>Eingang {g.address}</th></tr>
            {g.rows.map((row) => (
              <tr key={row.unitId}>
                <th scope="row">{row.unitName}</th>
                {row.cells.map((c, i) => <td key={i} className={c.status === 'occupied' || c.status === 'self' ? 'num' : 'num muted'}>{cellText(c)}</td>)}
                <td className="num">{row.personMonths}</td>
              </tr>
            ))}
            <tr className="waste-sum">
              <th scope="row">Summe Eingang</th>
              {/* Nur die Zahl: Die Monate ohne Bewohner nennt die Zeile darunter; „0 (niemand)“ ragte im Druck aus der Spalte. */}
              {g.sums.map((s, i) => <td key={i} className="num">{s}</td>)}
              <td className="num">{g.personMonths}</td>
            </tr>
            {empty && <tr className="waste-note"><td colSpan={14}>{empty}</td></tr>}
          </tbody>
        )
      })}
      <tfoot>
        <tr className="waste-sum">
          <th scope="row">Summe gesamt</th>
          {r.sums.map((s, i) => <td key={i} className="num">{s}</td>)}
          <td className="num">{r.personMonths}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

/** Das Blatt: Kopf, Tabelle, Satz zur Herkunft. Am Bildschirm unsichtbar. */
export function WasteReportSheet({ report }: { report: WasteReport }) {
  return (
    <div className="waste-report-print">
      <h2>Müllmeldung {report.year}</h2>
      <dl className="overview-head">
        {wasteHead(report, localToday()).map((h) => <div key={h.label}><dt>{h.label}</dt><dd>{h.value}</dd></div>)}
      </dl>
      <WasteReportTable report={report} />
      {wasteIssues(report).map((t) => <p key={t} className="fine">{t}</p>)}
      <p className="fine">{WASTE_SOURCE_NOTE}</p>
    </div>
  )
}

function WastePrinter({ report, onDone }: { report: WasteReport; onDone: () => void }) {
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  useEffect(() => {
    const clear = () => document.body.classList.remove('print-waste-report')
    document.body.classList.add('print-waste-report')
    window.addEventListener('afterprint', clear)
    const job = startPrint({ title: `Müllmeldung ${report.propertyName} ${report.year}`, pageCss: WASTE_PRINT_CSS, onDone: () => { clear(); doneRef.current() } })
    return () => {
      job.cancel()
      window.removeEventListener('afterprint', clear)
      clear()
    }
  }, [report])
  return createPortal(<WasteReportSheet report={report} />, document.body)
}

export default function WasteReportDrawer({ propertyId, initialYear, onPrint, onClose }: {
  propertyId: string | undefined
  initialYear: number
  onPrint: (r: WasteReport) => void
  onClose: () => void
}) {
  const toast = useToast()
  const [yearText, setYearText] = useState(String(initialYear))
  const [day, setDay] = useState(WASTE_DAY_DEFAULT)
  const [includeSelf, setIncludeSelf] = useState(true)
  const parsed = parseYearText(yearText)
  const choice: WasteChoice | null = parsed.kind === 'year' ? { year: parsed.year, day, includeSelf } : null
  const path = choice ? wasteReportPath(propertyId, choice) : null
  const [data, setData] = useState<WasteReport | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (path === null) return
    const ctrl = new AbortController()
    setError('')
    api<WasteReport>(path, { signal: ctrl.signal }).then(
      (d) => { if (!ctrl.signal.aborted) setData(d) },
      (e: unknown) => { if (!ctrl.signal.aborted) setError(errorText(e)) },
    )
    return () => ctrl.abort()
  }, [path])
  // Nur was zur Auswahl passt, ist bedienbar (Drucken und Datei zeigen dasselbe wie die Tabelle).
  const fresh = data !== null && choice !== null && data.year === choice.year && data.countDay === choice.day && data.includeSelf === choice.includeSelf
  async function csv() {
    if (!choice) return
    try {
      await saveDownload(wasteReportPath(propertyId, choice, 'csv'), wasteReportFilename(data?.propertyName ?? '', choice.year))
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  return (
    <Drawer
      open
      title="Müllmeldung"
      subtitle="Personen je Einheit und Monat, mit Summe je Eingang und für das Objekt."
      hint="Esc schließt"
      cancelLabel="Schließen"
      width={1040}
      onClose={onClose}
      // Nur Ansicht (Durchsicht S3): Jahr und Zähltag sind eine Auswahl, keine Eingabe, die verloren ginge. Der Stand ist der
      // Umfang (das Objekt) wie bei Belegung und Ergebnis je Mieter, sonst fragte Schließen „Änderungen verwerfen?“.
      value={propertyId}
      actions={<>
        <button className="btn" disabled={!fresh || data.groups.length === 0} onClick={() => data && onPrint(data)}>Drucken</button>
        <button className="btn secondary" disabled={!fresh} onClick={() => void csv()}>Als CSV exportieren</button>
      </>}
    >
      <div className="field-grid">
        <YearField label="Jahr" value={yearText} onChange={setYearText} required
          error={parsed.kind === 'invalid' ? parsed.short : undefined} />
        <Field label="Gezählt am" hint="Viele Satzungen zählen am Monatsersten; eine Änderung zählt dann ab dem Folgemonat.">
          <select value={day} onChange={(e) => setDay(Number(e.target.value))}>
            {wasteDayOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      <label className="checkline">
        <input type="checkbox" checked={includeSelf} onChange={(e) => setIncludeSelf(e.target.checked)} />
        <span>Selbst genutzte Wohnungen mitzählen (Personen laut Angabe an der Wohnung)</span>
      </label>
      <p className="muted fine">{WASTE_SOURCE_NOTE}</p>
      {error !== '' && <NoticeBox level="error" action={error} />}
      {error === '' && data === null && <p className="muted" role="status">Wird geladen …</p>}
      {data && data.groups.length === 0 && <p className="muted">In diesem Objekt gibt es keine Wohnung.</p>}
      {data && fresh && wasteIssues(data).length > 0 && (
        <NoticeBox level="warning" title="Vor dem Melden prüfen" action={<><ul>{wasteIssues(data).map((t) => <li key={t}>{t}</li>)}</ul></>} />
      )}
      {data && data.groups.length > 0 && (
        <div aria-busy={!fresh}>
          <WasteReportTable report={data} />
        </div>
      )}
    </Drawer>
  )
}

// Der Knopf; das Fenster gilt dem gewählten Objekt, das Jahr beginnt beim Vorjahr (gemeldet wird meist rückwirkend).
// `focus`: ein Sprung aus der Seite „Auswertungen“ (#1099) öffnet das Fenster wie der Knopf.
export function WasteReportLauncher({ className = 'btn small secondary', focus, onFocusDone }: { className?: string } & FocusProps = {}) {
  const { property } = useProperty()
  const [open, setOpen] = useState(false)
  const [printing, setPrinting] = useState<WasteReport | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  useDrawerTarget(focus, 'wasteReport', true, () => { focusOpener(button.current); setOpen(true) }, onFocusDone)
  return (
    <>
      <button ref={button} type="button" className={className} onClick={() => setOpen(true)}>Müllmeldung …</button>
      {open && <WasteReportDrawer propertyId={property?.id} initialYear={Number(localToday().slice(0, 4)) - 1} onPrint={setPrinting} onClose={() => setOpen(false)} />}
      {printing && <WastePrinter report={printing} onDone={() => setPrinting(null)} />}
    </>
  )
}
