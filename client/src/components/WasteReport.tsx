// Müllmeldung (#964): Personen je Einheit und Monat, Summe je Eingang und je Objekt. Seit #1144 auch für mehrere Objekte, jedes als
// eigene Meldung (Satzung und Entsorger können verschieden sein), deshalb ohne Summe über alle. Lädt `GET /api/waste-report` je
// Objekt und rechnet nichts selbst; Blatt (wasteReportView.ts) und Datei (shared/wasteReportCsv.ts) entstehen in der Seite.
// Zähltag und Selbstnutzung sind Angaben dieses Berichts und stehen deshalb nicht in der gemeinsamen Leiste.
import { useMemo } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { COUNT_DAY_CHOICE, COUNT_SELF_CHOICE, useStoredChoice, useStoredDay } from '../storedChoice'
import { useReportParts, useWhenFresh } from '../useReportParts'
import {
  cellText, countedText, emptyMonthsText, sumTexts, WASTE_DAY_DEFAULT, WASTE_MONTHS, WASTE_SEPARATE_NOTE, WASTE_SOURCE_NOTE, wasteDayOptions, wasteFacts, wasteIssues, wasteMissing, wasteOmitted, wasteOmittedElsewhere, wasteOmittedShort, wastePrint, wasteReportPath, type WastePart,
} from '../wasteReportView'
import type { WasteReport } from '../../../shared/wasteReport.ts'
import { wasteReportsCsv } from '../../../shared/wasteReportCsv.ts'
import Field from './Field'
import { useToast } from './feedback'
import LoadGate from './LoadGate'
import { NoticeBox } from './Notice'
import ReportBar, { NO_PROPERTY_TEXT, ReportFailures, retryFrom, WAIT_TEXT } from './ReportBar'
import ReportFrame from './ReportFrame'
import Table from './Table'

/** Die Tabelle: je Eingang die Einheiten, ihre Summe und die leeren Monate, am Ende die Summe gesamt. */
function WasteReportTable({ report: r, place }: { report: WasteReport; place: string | null }) {
  return (
    <Table className="sticky-first waste-report-table" aria-label={`Müllmeldung ${r.year}: Personen je Einheit und Monat${place !== null ? `, ${place}` : ''}`}>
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
              {sumTexts(r, g.sums).map((s, i) => <td key={i} className="num">{s}</td>)}
              <td className="num">{g.personMonths}</td>
            </tr>
            {empty && <tr className="waste-note"><td colSpan={14}>{empty}</td></tr>}
          </tbody>
        )
      })}
      <tfoot>
        <tr className="waste-sum">
          <th scope="row">Summe gesamt</th>
          {sumTexts(r, r.sums).map((s, i) => <td key={i} className="num">{s}</td>)}
          <td className="num">{r.personMonths}</td>
        </tr>
      </tfoot>
    </Table>
  )
}

export default function WasteReportView({ onClose }: ReportViewProps) {
  const sel = useReportSelection('wasteReport')
  const { year, several, chosen } = sel
  const [day, setDay] = useStoredDay(COUNT_DAY_CHOICE, WASTE_DAY_DEFAULT)
  const [wantsSelf, setIncludeSelf] = useStoredChoice(COUNT_SELF_CHOICE)
  const includeSelf = wantsSelf ?? true
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, `${year} ${day} ${includeSelf}`,
    (id, signal) => api<WasteReport>(wasteReportPath(id, { year, day, includeSelf }), { signal }))
  const toast = useToast()
  const parts = useMemo((): WastePart[] => loaded.map((p) => ({ id: p.id, name: p.name, report: p.data })), [loaded])
  const filled = parts.filter((p) => p.report.groups.length > 0)
  const csv = () => {
    saveBlob(new Blob([wasteReportsCsv(filled.map((p) => ({ property: p.name, report: p.report })), several)], { type: 'text/csv;charset=utf-8' }), reportFilename('muellmeldung', String(year), sel, failed))
    toast([exportedText('Müllmeldung', sel, failed), ...wasteMissing(parts, year, several, true), ...wasteOmittedShort(parts, several)].join(' '))
  }
  const print = () => wastePrint(parts, several, year, reportFacts(sel, failed, [{ label: 'Kalenderjahr', value: String(year) }, ...wasteFacts({ day, includeSelf })]), chosen.length)
  const shown = useWhenFresh({ filled, several, failed, none: chosen.length === 0, missing: [...wasteMissing(parts, year, several), ...wasteOmittedElsewhere(parts, several)] }, fresh)
  const issues = shown.filled.flatMap((p) => wasteIssues(p.report).map((t) => (shown.several ? `${p.name}, ${t}` : t)))
  return (
    <ReportFrame title="Müllmeldung" subtitle="Personen je Einheit und Monat, mit Summe je Eingang und für das Objekt." onClose={onClose}>
      <ReportBar sel={sel} choices={{ ...(day === WASTE_DAY_DEFAULT ? {} : { [COUNT_DAY_CHOICE.id]: day }), [COUNT_SELF_CHOICE.id]: includeSelf }} groups={[]} ranges={[]} rows={0} print={filled.length > 0 ? print : null} csv={filled.length > 0 ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      <div className="field-grid">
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
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Müllmeldung${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {issues.length > 0 && <NoticeBox level="warning" title="Vor dem Melden prüfen" action={<><ul>{issues.map((t) => <li key={t}>{t}</li>)}</ul></>} />}
          {shown.several && shown.filled.length > 0 && <p className="m-0">{WASTE_SEPARATE_NOTE}</p>}
          {shown.filled.map((p) => (
            <section key={p.id} aria-label={p.name}>
              {shown.several && <h3>{p.name}</h3>}
              {countedText(p.report) !== null && <p className="m-0">{countedText(p.report)}</p>}
              <WasteReportTable report={p.report} place={shown.several ? p.name : null} />
              {wasteOmitted(p.report) !== null && <p className="muted m-0">{wasteOmitted(p.report)}</p>}
            </section>
          ))}
          {shown.missing.map((t) => <p key={t} className="muted m-0">{t}</p>)}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
