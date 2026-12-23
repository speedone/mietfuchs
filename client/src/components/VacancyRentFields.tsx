// Leerstandsmiete der Einheit (#1199) im Formular „Wohnung bearbeiten“, aufklappbar und als Staffel „gültig ab“. Eigener
// Baustein, damit der Bereich beim Entfernen der letzten Zeile offen bleibt und der Fokus im Fenster.
import { useRef, useState } from 'react'
import { localToday } from '../periodForm'
import { vacancyRentField, type UnitForm } from '../unitForm'
import Field from './Field'
import MonthField from './MonthField'

type Rows = UnitForm['vacancyRents']
type FieldErrorProps = { id: string; error?: string }

export default function VacancyRentFields({ rows, hasRooms, errorOf, onChange, onRemoved }: {
  rows: Rows
  // Wohnung mit Zimmern: ihr Betrag zählt nur, solange alle Zimmer frei sind (server/src/vacancy.ts)
  hasRooms: boolean
  errorOf: (field: ReturnType<typeof vacancyRentField>) => FieldErrorProps
  onChange: (rows: Rows) => void
  onRemoved: () => void
}) {
  const [open, setOpen] = useState(rows.length > 0)
  const summary = useRef<HTMLElement>(null)
  const setRow = (i: number, patch: Partial<Rows[number]>) => onChange(rows.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  return (
    <details className="extra-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary ref={summary}>Leerstandsmiete - für die Schätzung bei Leerstand (optional)</summary>
      <div className="field-group">
        {rows.map((e, i) => (
          <div className="staffel-row" key={i}>
            <MonthField label="Leerstandsmiete gültig ab" required value={e.from} today={localToday()} {...errorOf(vacancyRentField(i, 'from'))} onChange={(from) => setRow(i, { from })} />
            <Field label="Kaltmiete €/Monat" required {...errorOf(vacancyRentField(i, 'amount'))}>
              <input inputMode="decimal" value={e.amount} placeholder="z. B. 650,00" onChange={(ev) => setRow(i, { amount: ev.target.value })} />
            </Field>
            <button type="button" className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => { onRemoved(); summary.current?.focus(); onChange(rows.filter((_, k) => k !== i)) }}>🗑</button>
          </div>
        ))}
        <small className="muted">Was die Einheit leer im Monat bringen könnte. Der Bericht „Leerstand und Mietausfall“ rechnet damit ab dem Monat statt mit der letzten Miete, auch nach einem späteren Mietverhältnis; ändert sich der Betrag, fügen Sie eine Zeile hinzu. Davor und ohne Eintrag gilt die letzte Miete. Mietkonto, Abrechnung und Steuer ändern sich nicht.</small>
        {hasRooms && <small className="muted">Hier an der Wohnung zählt der Betrag nur, solange alle Zimmer frei sind, und dann statt der Beträge der Zimmer. Vermieten Sie die Zimmer einzeln, tragen Sie ihn an den Zimmern ein.</small>}
        <button type="button" className="btn small secondary field-add" onClick={() => onChange([...rows, { from: '', amount: '' }])}>+ Leerstandsmiete ab Monat …</button>
      </div>
    </details>
  )
}
