// Druckansicht „CO₂-Angaben für den Messdienst“ (Heizung PR 17, #210): die Rechnungen einer Heizperiode
// mit den Angaben nach § 3 Abs. 1 CO2KostAufG, zum Ausdrucken oder Weitergeben. Die Seite Heizkosten zeigt
// sie an Stelle ihrer Karten; die Logik der Texte steht in co2Sheet.ts.
import { useEffect, useState } from 'react'
import { api, errorText } from '../api'
import { SHEET_COLUMNS, sheetFacts, sheetHead, sheetNotes, sheetRows } from '../co2Sheet'
import { listPdfName } from '../pdfExport'
import { localToday } from '../periodForm'
import PageHeader from './PageHeader'
import PrintButtons, { printLabel, usePrintInPage } from './PrintButtons'
import Table from './Table'
import type { Co2Sheet } from '../types'
import { NoticeBox } from './Notice'
import { softBreak } from '../softBreak'
import { useOptionalProperty, withProperty } from '../property'

export default function Co2SheetView({ plantId, period, onClose }: { plantId: string; period: string; onClose: () => void }) {
  const propertyId = useOptionalProperty()?.property?.id
  const [sheet, setSheet] = useState<Co2Sheet | null>(null)
  const [error, setError] = useState('')
  const printSheet = usePrintInPage('[data-co2-sheet]')
  useEffect(() => {
    api<Co2Sheet>(withProperty(`/api/heating-plants/${encodeURIComponent(plantId)}/periods/${encodeURIComponent(period)}/co2-sheet`, propertyId)).then(setSheet).catch((e: unknown) => setError(errorText(e)))
  }, [plantId, period])
  const back = <button className="btn secondary" type="button" onClick={onClose}>Zurück zu den Heizkosten</button>
  if (error) return <div className="card"><NoticeBox level="error" action={error} /><div className="row no-print">{back}</div></div>
  if (!sheet) return <div className="card"><p className="muted">Wird geladen …</p></div>
  const head = sheetHead(sheet)
  const fileTitle = `CO₂-Angaben ${sheet.period.from} bis ${sheet.period.to}`
  const findings = sheet.deliveries.flatMap((d) => d.findings)
  const rows = sheetRows(sheet)
  const notes = sheetNotes(rows)
  // Die Nummer je Zeile, in derselben Reihenfolge wie `sheetNotes`.
  let counter = 0
  const refs = rows.map((r) => (r.sub !== null || r.note !== null ? ++counter : null))
  return (
    <>
    {/* Wie Abrechnung und Steuer: Drucken oben rechts im Seitenkopf, der Rückweg daneben (#991, Durchsicht der Einheitlichkeit) */}
    <div className="no-print">
      <PageHeader title="CO₂-Angaben für den Messdienst" context="property"
        actions={<><PrintButtons className="btn" label={printLabel()} onPrint={(output) => printSheet(output, { title: fileTitle, pdfName: listPdfName({ when: localToday(), title: fileTitle, place: sheet.propertyName }) })} />{back}</>} />
    </div>
    <div className="card" data-co2-sheet="">
      <p className="muted no-print">
        Dieses Blatt fasst die CO₂-Angaben Ihrer Rechnungen für die Heizperiode zusammen. Geben Sie es dem Messdienst, der
        Gemeinschaft oder Ihrem Steuerbüro, wenn diese die CO₂-Kosten aufteilen sollen. Die Rechnungen stehen vollständig darin, auch
        wenn sie über die Heizperiode hinausreichen: Abgegrenzt wird beim Messdienst.
      </p>
      <h2>{head.title}</h2>
      {head.lines.map((l) => <p key={l}>{l}</p>)}
      {sheet.deliveries.length === 0
        ? <p>Für diese Heizperiode sind keine Rechnungen eingetragen.</p>
        : (
          <Table className="print-compact">
            <thead><tr><th>Rechnung</th>{SHEET_COLUMNS.map((c, j) => <th key={c} className={j >= 5 ? 'num' : undefined}>{c}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={`${r.label}:${i}`} className={r.kind === 'sum' || r.kind === 'billing' ? 'subtotal' : undefined}>
                  <td>{softBreak(r.label)}{refs[i] !== null && <sup>{refs[i]}</sup>}</td>
                  {r.cells.map((c, j) => <td key={j} className={j >= 5 ? 'num' : undefined}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      {notes.length > 0 && (
        // Unter der Tabelle und nicht als Zeile darin (Runde 4, W-O1): Die Tabelle scrollt auf dem Handy seitlich,
        // ein Vermerk über ihre ganze Breite lief dort aus dem Bild.
        <ol className="sheet-notes">
          {notes.map((n) => <li key={n.ref} value={n.ref}>{n.label}: {n.lines.join(' ')}</li>)}
        </ol>
      )}
      <ul>{sheetFacts(sheet).map((f) => <li key={f}>{f}</li>)}</ul>
      {sheet.opening?.adminNote && (
        // Die genauen Gründe einer unvollständigen Bestandsrechnung sind für den Vermieter (W-N4).
        <NoticeBox level="hint" className="no-print" title="Vorrat" action={sheet.opening.adminNote} />
      )}
      {findings.length > 0 && (
        // Für den Vermieter, nicht für den Empfänger des Blatts (Durchsicht von #246, R-W2).
        <NoticeBox level="hint" className="no-print" title="Bitte prüfen">
          <ul>{findings.map((f) => <li key={f}>{f}</li>)}</ul>
        </NoticeBox>
      )}
    </div>
    </>
  )
}
