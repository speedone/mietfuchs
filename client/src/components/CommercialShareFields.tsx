// Vorwegabzug für Gewerbe (#1015) im Seitenfenster der Kostenposition: Art (keiner, Prozentsatz, fester Betrag), Wert und
// die Vorschau. Logik in commercialShareForm.ts; gespeichert wird mit „Speichern“ im Fuß des Fensters.
import type { ItemForm } from '../costForm'
import type { Unit } from '../types'
import type { CommercialClosedPart } from '../../../shared/commercialShare.ts'
import { COMMERCIAL_MODE_OPTIONS, commercialClosedNotice, commercialModeOf, commercialValueHint, showsCommercialShare, type CommercialPart, type CommercialSource } from '../commercialShareForm'
import Field from './Field'
import { TextNotice } from './Notice'
import Term from './Term'

type Props = {
  form: ItemForm
  units: readonly Unit[]
  onChange: (next: ItemForm) => void
  // Die gespeicherte Position und ihr Zeitraum: Am Teil einer geteilten Rechnung nennt die Vorschau den Tagesanteil.
  part?: CommercialPart | null
  // Die übrigen Teile derselben Rechnung (zweite Durchsicht, S2): Die Vorschau nennt, welche keinen Vorwegabzug tragen.
  source?: CommercialSource | null
  // Die Teile in einer abgeschlossenen Abrechnung mit ihren Werten (Durchsicht S1): Träfe die Eingabe einen davon, sagt ein
  // Hinweis, dass der Server sie ablehnt.
  closedParts?: readonly CommercialClosedPart[]
  field?: { id?: string; error?: string; onFix?: () => void }
}

export default function CommercialShareFields({ form, units, onChange, field, part = null, source = null, closedParts = [] }: Props) {
  if (!showsCommercialShare(form, units)) return null
  const closedNotice = commercialClosedNotice(form, closedParts, source?.stored ?? null)
  return (
    <div className="field-grid basis-full">
      <label className="field">
        <Term id="commercialPreDeduction">Vorwegabzug für Gewerbe</Term>
        <select value={form.commercialMode} onChange={(e) => onChange({ ...form, commercialMode: commercialModeOf(e.target.value) })}>
          {COMMERCIAL_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      {form.commercialMode !== '' && (
        <Field
          required
          label={form.commercialMode === 'percent' ? 'Anteil für Gewerbe (%)' : 'Betrag für Gewerbe (€)'}
          hint={commercialValueHint(form, part, source)}
          {...field}
        >
          <input inputMode="decimal" value={form.commercialValue} onChange={(e) => onChange({ ...form, commercialValue: e.target.value })} />
        </Field>
      )}
      {closedNotice !== null && <TextNotice level="warning" text={closedNotice} className="basis-full" />}
    </div>
  )
}
