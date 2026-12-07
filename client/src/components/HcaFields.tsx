// Skala und Bewertungsfaktor eines Heizkostenverteilers im Zählerformular (Heizung PR 12, Entwurf 8.1).
// Die Auswahl zeigt den gespeicherten Wert (CLAUDE.md, Kosten.test.tsx); ohne Skala steht „bitte wählen“.
import type { ReactNode } from 'react'
import Term from './Term'
import Field from './Field'
import { asksFactorConfirm, HCA_SCALE_OPTIONS, scaleOfOption, type HcaFieldsForm } from '../hcaForm'

// `required`, `hint` und die Meldung am Feld (#723) kommen vom Zählerformular (`scaleRequired`, `SCALE_HELP`,
// `meterScaleHint` in meterForm.ts); die Skala ist dort Pflicht.
type Props = {
  form: HcaFieldsForm
  onChange: (f: HcaFieldsForm) => void
  required?: boolean
  hint?: ReactNode
  // Aus `useFormError().field('hcaScale')`: Kennung, Meldung und `onFix`.
  field?: { id: string; error?: string; onFix: () => void }
  // Dasselbe für den Bewertungsfaktor (`hcaFactor`, Praxistest 0.22)
  factorField?: { id: string; error?: string; onFix: () => void }
}

export default function HcaFields({ form, onChange, required, hint, field, factorField }: Props) {
  return (
    <>
      <Field label={<>Skala des <Term id="heatCostAllocator">Heizkostenverteilers</Term></>} required={required === true} hint={hint} {...field}>
        <select value={form.scale} onChange={(e) => onChange({ ...form, scale: scaleOfOption(e.target.value) })}>
          {HCA_SCALE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {form.scale === 'unit' && (
        <Field label="Bewertungsfaktor des Heizkörpers" hint="Nachkommastellen mit Komma, etwa 0,875." {...factorField}>
          <input inputMode="decimal" value={form.factor} onChange={(e) => onChange({ ...form, factor: e.target.value, confirmed: false })} placeholder="z. B. 1,25" className="input-num" />
        </Field>
      )}
      {form.scale === 'unit' && asksFactorConfirm(form) && (
        <label className="checkline">
          <input type="checkbox" checked={form.confirmed === true} onChange={(e) => onChange({ ...form, confirmed: e.target.checked })} />
          Der Faktor ist so hoch richtig
        </label>
      )}
    </>
  )
}
