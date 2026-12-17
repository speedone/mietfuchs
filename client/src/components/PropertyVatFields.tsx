// Umsatzsteuer am Objekt (#316, Plan S1-4.2) im Seitenfenster „Objekt bearbeiten“ bzw. „Objekt anlegen“. Logik in
// vatSettingsForm.ts. Zugeklappt und nur da, wenn Einstellungen oder Objekt schon Angaben zur Umsatzsteuer haben; wer
// keine Umsatzsteuer hat, sieht nichts. Status, Steuernummer und USt-IdNr. nur mit „Hat eigene Angaben“.
import type { LandlordVatStatus } from '../types'
import {
  PROPERTY_VAT_HINT, PROPERTY_VAT_LABEL, PROPERTY_VAT_OWN_OPTIONS, showsPropertyVat, TAX_NUMBER_MAX, VAT_STATUS_HINT,
  VAT_STATUS_OPTIONS, type PropertyVatForm, type PropertyVatSource, type VatSettingsField, type VatSettingsSource,
} from '../vatSettingsForm'
import Field from './Field'

type FieldProps = { id?: string; error?: string; onFix?: () => void }
type Props = {
  form: PropertyVatForm
  onChange: (next: PropertyVatForm) => void
  // Das Gespeicherte des Objekts und die Einstellungen: entscheiden, ob der Abschnitt erscheint.
  saved: PropertyVatSource
  landlord: VatSettingsSource | null | undefined
  field: (f: VatSettingsField) => FieldProps
  // Sprung „Steuernummer eintragen“ (Praxistest 0.22): aufgeklappt, der Fokus in der Steuernummer bzw. in der Frage nach
  // eigenen Angaben.
  jumped?: boolean
}

export default function PropertyVatFields({ form, onChange, saved, landlord, field, jumped = false }: Props) {
  if (!showsPropertyVat(saved, landlord)) return null
  const set = (patch: Partial<PropertyVatForm>) => onChange({ ...form, ...patch })
  const setStep = (i: number, patch: Partial<{ from: string; status: LandlordVatStatus }>) =>
    set({ steps: form.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) })
  return (
    <details className="extra-details" open={form.own === 'own' || jumped || undefined}>
      <summary>Umsatzsteuer</summary>
      <small className="muted">{PROPERTY_VAT_HINT}</small>
      <div className="field-grid">
        <Field label={PROPERTY_VAT_LABEL} width="l">
          <select value={form.own} data-autofocus={(jumped && form.own !== 'own') || undefined} onChange={(e) => set({ own: PROPERTY_VAT_OWN_OPTIONS.find((o) => o.value === e.target.value)?.value ?? form.own })}>
            {PROPERTY_VAT_OWN_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
      {form.own === 'own' && (
        <>
          <small className="muted">{VAT_STATUS_HINT}</small>
          {form.steps.map((s, i) => (
            <div className="row" key={i}>
              <Field label="Ab Tag" width="s" {...field(`vatStatus.${i}.from`)}>
                <input type="date" value={s.from} onChange={(e) => setStep(i, { from: e.target.value })} />
              </Field>
              <Field label="Status" width="l">
                <select value={s.status} onChange={(e) => setStep(i, { status: VAT_STATUS_OPTIONS.find((o) => o.value === e.target.value)?.value ?? s.status })}>
                  {VAT_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
              <button type="button" className="icon-btn danger" title="Zeile entfernen" aria-label="Zeile entfernen" onClick={() => set({ steps: form.steps.filter((_, k) => k !== i) })}>🗑</button>
            </div>
          ))}
          <button type="button" className="btn small secondary field-add" onClick={() => set({ steps: [...form.steps, { from: '', status: 'regular' }] })}>+ weiterer Status ab Tag …</button>
          <div className="field-grid">
            <Field label="Steuernummer" width="m" {...field('taxNumber')}>
              <input value={form.taxNumber} maxLength={TAX_NUMBER_MAX} data-autofocus={jumped || undefined} onChange={(e) => set({ taxNumber: e.target.value })} />
            </Field>
            <Field label="USt-IdNr." width="m" {...field('vatId')}>
              <input value={form.vatId} maxLength={TAX_NUMBER_MAX} onChange={(e) => set({ vatId: e.target.value })} />
            </Field>
          </div>
        </>
      )}
    </details>
  )
}
