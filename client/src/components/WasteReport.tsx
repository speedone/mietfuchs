// Müllmeldung (#964): Personen je Einheit und Monat, Summe je Eingang und je Objekt. Seit #1144 auch für mehrere Objekte, jedes als
// eigene Meldung (Satzung und Entsorger können verschieden sein), deshalb ohne Summe über alle. Lädt `GET /api/waste-report` je
// Objekt und rechnet nichts selbst; Blatt (wasteReportView.ts) und Datei (shared/wasteReportCsv.ts) entstehen in der Seite.
// Zähltag und Selbstnutzung sind Angaben dieses Berichts und stehen deshalb nicht in der gemeinsamen Leiste.
import { useMemo, useRef } from 'react'
import { api } from '../api'
import { saveBlob } from '../download'
import { useReportSelection } from '../reportFilterState'
import { exportedText, reportFacts, reportFilename } from '../reportOutput'
import type { ReportViewProps } from '../reportViews'
import { COUNT_DAY_CHOICE, COUNT_SELF_CHOICE, useStoredChoice, useStoredDay, useStoredFlag, WASTE_SHORT_CHOICE, WASTE_SUMS_CHOICE } from '../storedChoice'
import { useReportParts, useWhenFresh } from '../useReportParts'
import {
  cellText, countedText, emptyMonthsText, sumTexts, untilText, WASTE_DAY_DEFAULT, WASTE_SEPARATE_NOTE, WASTE_SHORT_NOTE, WASTE_SHORT_SUMS_NOTE, WASTE_SOURCE_NOTE, WASTE_SUMS_NOTE, wasteBlocks, wasteCsvNote, wasteDayOptions, wasteEmptyNotes, wasteFacts, wasteIssues, wasteMissing, wasteOmitted, wasteOmittedElsewhere, wasteOmittedShort, wastePrint, wasteReportPath, type WastePart,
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

/** Die Tabellen: je Eingang die Einheiten, ihre Summe und die leeren Monate, am Ende die Summe gesamt. Kurz (#1251) je Eingang eine eigene,
 * nur Summen (#1392) eine mit einer Zeile je Eingang. */
function WasteReportTables({ report: r, place, short, sums }: { report: WasteReport; place: string | null; short: boolean; sums: boolean }) {
  return wasteBlocks(r, short, sums).map((b) => {
    const span = b.months.length + 2
    const sumCells = (n: readonly number[]) => { const texts = sumTexts(r, n); return b.months.map((m) => <td key={m.index} className="num">{texts[m.index]}</td>) }
    const about = !short || sums ? null : b.head ?? `Eingang ${b.key}`
    return (
      <Table key={b.key} className="sticky-first waste-report-table" aria-label={[`Müllmeldung ${r.year}: Personen je ${sums ? 'Eingang' : 'Einheit'} und Monat`, about, place].filter((t) => t !== null).join(', ')}>
        <thead>
          <tr>
            <th scope="col">{b.groups.length > 0 ? 'Einheit' : 'Eingang'}</th>
            {b.months.map((m) => <th key={m.index} scope="col" className="num">{m.label}{m.until !== null && <>{' '}<small className="waste-until">{untilText(m)}</small></>}</th>)}
            <th scope="col" className="num">Personen&shy;monate</th>
          </tr>
        </thead>
        {b.groups.map((g) => {
          const empty = emptyMonthsText(g.empty)
          return (
            <tbody key={g.address}>
              <tr className="waste-group-head"><th scope="colgroup" colSpan={span}>Eingang {g.address}</th></tr>
              {g.rows.map((row) => (
                <tr key={row.unitId}>
                  <th scope="row">{row.unitName}</th>
                  {b.months.map(({ index }) => { const c = row.cells[index]; return <td key={index} className={c?.status === 'occupied' || c?.status === 'self' ? 'num' : 'num muted'}>{c && cellText(c)}</td> })}
                  <td className="num">{row.personMonths}</td>
                </tr>
              ))}
              <tr className="waste-sum">
                <th scope="row">Summe Eingang</th>
                {/* Nur die Zahl: Die Monate ohne Bewohner nennt die Zeile darunter; „0 (niemand)“ ragte im Druck aus der Spalte. */}
                {sumCells(g.sums)}
                <td className="num">{g.personMonths}</td>
              </tr>
              {empty && <tr className="waste-note"><td colSpan={span}>{empty}</td></tr>}
            </tbody>
          )
        })}
        {(b.head !== null || b.entrances.length > 0) && (
          <tbody>
            {b.head !== null && <tr className="waste-group-head"><th scope="colgroup" colSpan={span}>{b.head}</th></tr>}
            {b.entrances.map((g) => <tr key={g.address}><th scope="row">{g.address}</th>{sumCells(g.sums)}<td className="num">{g.personMonths}</td></tr>)}
          </tbody>
        )}
        {b.total && (
          <tfoot>
            <tr className="waste-sum">
              <th scope="row">Summe gesamt</th>
              {sumCells(r.sums)}
              <td className="num">{r.personMonths}</td>
            </tr>
          </tfoot>
        )}
      </Table>
    )
  })
}

export default function WasteReportView({ onClose }: ReportViewProps) {
  const sel = useReportSelection('wasteReport')
  const { year, several, chosen } = sel
  const [day, setDay] = useStoredDay(COUNT_DAY_CHOICE, WASTE_DAY_DEFAULT)
  const [wantsSelf, setIncludeSelf] = useStoredChoice(COUNT_SELF_CHOICE)
  const includeSelf = wantsSelf ?? true
  const [short, setShort] = useStoredFlag(WASTE_SHORT_CHOICE)
  const [sums, setSums] = useStoredFlag(WASTE_SUMS_CHOICE)
  const csvNote = wasteCsvNote(short, sums)
  const { parts: loaded, failed, state, retry, fresh, progress } = useReportParts(chosen, `${year} ${day} ${includeSelf}`,
    (id, signal) => api<WasteReport>(wasteReportPath(id, { year, day, includeSelf }), { signal }))
  const toast = useToast()
  const parts = useMemo((): WastePart[] => loaded.map((p) => ({ id: p.id, name: p.name, report: p.data })), [loaded])
  const filled = parts.filter((p) => p.report.groups.length > 0)
  const csv = () => {
    saveBlob(new Blob([wasteReportsCsv(filled.map((p) => ({ property: p.name, report: p.report })), several, sums)], { type: 'text/csv;charset=utf-8' }), reportFilename('muellmeldung', String(year), sel, failed))
    toast([exportedText('Müllmeldung', sel, failed), ...wasteMissing(parts, year, several, true), ...wasteOmittedShort(parts, several), ...(csvNote === null ? [] : [csvNote])].join(' '))
  }
  const print = () => wastePrint(parts, several, year, reportFacts(sel, failed, [{ label: 'Kalenderjahr', value: String(year) }, ...wasteFacts({ day, includeSelf, short, sums })]), chosen.length, short, sums)
  const shown = useWhenFresh({ filled, several, failed, none: chosen.length === 0, missing: [...wasteMissing(parts, year, several), ...wasteOmittedElsewhere(parts, several)] }, fresh)
  const issues = shown.filled.flatMap((p) => wasteIssues(p.report).map((t) => (shown.several ? `${p.name}, ${t}` : t)))
  const check = useRef<HTMLDivElement>(null)
  // `scrollIntoView` fehlt in jsdom
  const toIssues = () => { check.current?.focus({ preventScroll: true }); check.current?.scrollIntoView?.({ block: 'center' }) }
  return (
    <ReportFrame title="Müllmeldung" subtitle={sums ? 'Personen je Monat als Summe je Eingang und für das Objekt.' : 'Personen je Einheit und Monat, mit Summe je Eingang und für das Objekt.'} onClose={onClose}>
      <ReportBar sel={sel} choices={{ ...(day === WASTE_DAY_DEFAULT ? {} : { [COUNT_DAY_CHOICE.id]: day }), [COUNT_SELF_CHOICE.id]: includeSelf, ...(short ? { [WASTE_SHORT_CHOICE.id]: true } : {}), ...(sums ? { [WASTE_SUMS_CHOICE.id]: true } : {}) }} groups={[]} ranges={[]} rows={0} print={filled.length > 0 ? print : null} csv={filled.length > 0 ? csv : null} wait={fresh ? null : WAIT_TEXT} />
      {/* Der Kasten steht unter den Angaben, am Telefon weit unter den Knöpfen: Vor dem Drucken soll man ihn kennen */}
      {issues.length > 0 && <NoticeBox level="warning" title={issues.length === 1 ? 'Vor dem Melden ist ein Hinweis zu prüfen' : `Vor dem Melden sind ${issues.length} Hinweise zu prüfen`} fix={{ label: 'Hinweise ansehen', onClick: toIssues }} />}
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
      <label className="checkline">
        <input type="checkbox" checked={short} onChange={(e) => setShort(e.target.checked)} />
        <span>Nur Monate mit Änderung zeigen (Kurzfassung, auch beim Drucken)</span>
      </label>
      <label className="checkline">
        <input type="checkbox" checked={sums} onChange={(e) => setSums(e.target.checked)} />
        <span>Nur Summen zeigen, ohne einzelne Wohnungen (auch beim Drucken und in der CSV-Datei)</span>
      </label>
      {short && <p className="muted fine">{sums ? WASTE_SHORT_SUMS_NOTE : WASTE_SHORT_NOTE}</p>}
      {sums && <p className="muted fine">{WASTE_SUMS_NOTE}</p>}
      <p className="muted fine">{WASTE_SOURCE_NOTE}</p>
      <LoadGate state={state} retry={retryFrom(retry)} what={`die Müllmeldung${progress ? ` (${progress})` : ''}`}>
        <div className="stack">
          {shown.none && <p className="empty m-0">{NO_PROPERTY_TEXT}</p>}
          <ReportFailures failed={shown.failed} retry={retryFrom(retry)} />
          {issues.length > 0 && <div ref={check} tabIndex={-1}><NoticeBox level="warning" title="Vor dem Melden prüfen" action={<><ul>{issues.map((t) => <li key={t}>{t}</li>)}</ul></>} /></div>}
          {shown.several && shown.filled.length > 0 && <p className="m-0">{WASTE_SEPARATE_NOTE}</p>}
          {shown.filled.map((p) => (
            <section key={p.id} aria-label={p.name}>
              {shown.several && <h3>{p.name}</h3>}
              {countedText(p.report) !== null && <p className="m-0">{countedText(p.report)}</p>}
              <WasteReportTables report={p.report} place={shown.several ? p.name : null} short={short} sums={sums} />
              {sums && wasteEmptyNotes(p.report).map((t) => <p key={t} className="muted m-0">{t}</p>)}
              {wasteOmitted(p.report) !== null && <p className="muted m-0">{wasteOmitted(p.report)}</p>}
            </section>
          ))}
          {shown.missing.map((t) => <p key={t} className="muted m-0">{t}</p>)}
        </div>
      </LoadGate>
    </ReportFrame>
  )
}
