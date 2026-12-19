// Vorwegabzug für Gewerbe (#1015) im Seitenfenster der Kostenposition: Art (keiner, Prozentsatz, fester Betrag), Wert und
// die Vorschau. Logik in commercialShareForm.ts; gespeichert wird mit „Speichern“ im Fuß des Fensters.
import type { ItemForm } from '../costForm'
import type { CommercialShare, Unit } from '../types'
import { COMMERCIAL_MODE_OPTIONS, commercialClosedNotice, commercialModeOf, commercialValueHint, showsCommercialShare, type CommercialPart } from '../commercialShareForm'
import Field from './Field'
import { TextNotice } from './Notice'
import Term from './Term'

type Props = {
  form: ItemForm
  units: readonly Unit[]
  onChange: (next: ItemForm) => void
  // Die gespeicherte Position und ihr Zeitraum: Am Teil einer geteilten Rechnung nennt die Vorschau den Tagesanteil.
  part?: CommercialPart | null
  // Der gespeicherte Vorwegabzug und die abgeschlossenen Zeiträume anderer Teile derselben Rechnung (Durchsicht S1): Weicht
  // die Eingabe ab, sagt ein Hinweis, dass der Server sie ablehnt.
  stored?: CommercialShare | null
  closedLabels?: readonly string[]
  field?: { id?: string; error?: string; onFix?: () => void }
}

export default function CommercialShareFields({ form, units, onChange, field, part = null, stored = null, closedLabels = [] }: Props) {
  if (!showsCommercialShare(form, units)) return null
  const closedNotice = commercialClosedNotice(form, stored, closedLabels)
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
          hint={commercialValueHint(form, part)}
          {...field}
        >
          <input inputMode="decimal" value={form.commercialValue} onChange={(e) => onChange({ ...form, commercialValue: e.target.value })} />
        </Field>
      )}
      {closedNotice !== null && <TextNotice level="warning" text={closedNotice} className="basis-full" />}
    </div>
  )
}
