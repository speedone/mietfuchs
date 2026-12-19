// Schlüssel nach Anzahl der Geräte (#801, Entwurf 7) im Seitenfenster der Kostenposition: die Art der Geräte und die
// Frage, ob der Mietvertrag diese Verteilung vorsieht. Logik in deviceKeyForm.ts. Speichert nichts selbst: Jede Wahl
// ändert das Formular über `onChange`, gespeichert wird mit „Speichern“ im Fuß des Fensters.
import type { BillingPeriod, EquipmentKind, Tenancy, Unit } from '../types'
import type { ItemForm } from '../costForm'
import { DEVICE_AGREEMENT_NONE_HINT, DEVICE_AGREEMENT_OPTIONS, DEVICE_AGREEMENT_QUESTION, deviceAgreementOf, deviceKindOptions, deviceTenancies, withDeviceAgreement, withKeyAgreed } from '../deviceKeyForm'
import Field from './Field'
import Term from './Term'

type Props = {
  form: ItemForm
  units: Unit[]
  tenancies: Tenancy[]
  period: Pick<BillingPeriod, 'from' | 'to'>
  // Die Arten mit Geräten im Objekt (`costDeviceKinds`)
  kinds: readonly EquipmentKind[]
  onChange: (next: ItemForm) => void
  field?: { id?: string; error?: string; onFix?: () => void }
}

export default function DeviceKeyFields({ form, units, tenancies, period, kinds, onChange, field }: Props) {
  if (form.key !== 'devices') return null
  const options = deviceKindOptions(kinds, form.deviceKind)
  const answer = deviceAgreementOf(form, units, tenancies, period)
  const own = deviceTenancies(form, units, tenancies, period)
  return (
    <>
      <Field required label="Art der Geräte" {...field} hint={kinds.length === 0 ? 'Im Objekt sind keine Geräte eingetragen, nach denen sich verteilen lässt. Tragen Sie sie unter „Ausstattung & Wartung“ ein.' : undefined}>
        <select value={form.deviceKind} onChange={(e) => onChange({ ...form, deviceKind: options.find((o) => o.value === e.target.value)?.value ?? '' })}>
          {form.deviceKind === '' && <option value="">Bitte wählen</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </Field>
      {own.length > 0 && (
        <fieldset className="basis-full grid gap-2">
          <legend className="field-legend">{DEVICE_AGREEMENT_QUESTION}</legend>
          <small className="muted">Mehr dazu: <Term id="deviceKey">Umlage nach Anzahl der Geräte</Term></small>
          {DEVICE_AGREEMENT_OPTIONS.map((o) => (
            <label key={o.value} className="checkline">
              <input type="radio" name="device-agreement" checked={answer === o.value} onChange={() => onChange(withDeviceAgreement(form, o.value, units, tenancies, period))} />
              {o.label}
            </label>
          ))}
          {answer === 'some' && (
            <div role="group" aria-label="Vereinbart bei" className="checks pl-6">
              {own.map((t) => (
                <label key={t.tenancyId} className="checkline">
                  <input type="checkbox" checked={form.keyAgreed.includes(t.tenancyId)} onChange={(e) => onChange(withKeyAgreed(form, t.tenancyId, e.target.checked))} />
                  {`${t.tenantName} (${t.unitName})`}
                </label>
              ))}
            </div>
          )}
          {answer === 'none' && <small className="muted">{DEVICE_AGREEMENT_NONE_HINT}</small>}
        </fieldset>
      )}
    </>
  )
}
