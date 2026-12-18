// Vorwegabzug für Gewerbe (#1015) im Seitenfenster der Kostenposition: Art (keiner, Prozentsatz, fester Betrag), Wert und
// die Vorschau. Logik in commercialShareForm.ts; gespeichert wird mit „Speichern“ im Fuß des Fensters.
import type { ItemForm } from '../costForm'
import type { Unit } from '../types'
import { COMMERCIAL_MODE_OPTIONS, COMMERCIAL_SHARE_HINT, commercialModeOf, commercialSharePreview, showsCommercialShare } from '../commercialShareForm'
import Field from './Field'
import Term from './Term'

type Props = {
  form: ItemForm
  units: readonly Unit[]
  onChange: (next: ItemForm) => void
  field?: { id?: string; error?: string; onFix?: () => void }
}

export default function CommercialShareFields({ form, units, onChange, field }: Props) {
  if (!showsCommercialShare(form, units)) return null
  const preview = commercialSharePreview(form)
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
          hint={preview ?? COMMERCIAL_SHARE_HINT}
          {...field}
        >
          <input inputMode="decimal" value={form.commercialValue} onChange={(e) => onChange({ ...form, commercialValue: e.target.value })} />
        </Field>
      )}
    </div>
  )
}
