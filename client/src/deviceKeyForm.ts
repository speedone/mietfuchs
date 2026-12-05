// Formularlogik zum Schlüssel nach Anzahl der Geräte (#801, Entwurf 7): welche Arten das Objekt anbietet, die Auswahl
// der Art (die gespeicherte steht immer darin, auch wenn ihre Geräte inzwischen gelöscht sind) und die Frage, ob der
// Mietvertrag die Verteilung nach Geräten vorsieht. Rein, ohne React; importiert aus costForm.ts nur Typen, denn
// costForm.ts importiert von hier.
import type { BillingPeriod, Equipment, EquipmentKind, Tenancy, Unit } from './types'
import type { ItemForm } from './costForm'
import { contractTenancies, type ContractTenancy } from './contractAgreement'
import { DEVICE_KEY_KINDS, countsForDeviceKey } from '../../shared/deviceKey.ts'
import { kindSpec } from '../../shared/maintenance/catalog.ts'

// Die Arten, nach denen sich im Objekt verteilen lässt: Geräte an einer Wohnung, die im Schlüssel zählen
// (`countsForDeviceKey`, dieselbe Regel wie die Berechnung), in der Reihenfolge des Katalogs.
export function costDeviceKinds(equipment: readonly Equipment[]): EquipmentKind[] {
  return DEVICE_KEY_KINDS.filter((k) => equipment.some((e) => e.kind === k && countsForDeviceKey(e)))
}

export const NO_DEVICES_SUFFIX = ' (keine Geräte eingetragen)'

// Die Auswahl „Art der Geräte“: die Arten des Objekts und die gespeicherte, damit angezeigt wird, was gespeichert ist.
// Hat die gespeicherte keine Geräte mehr, sagt es ihr Eintrag.
export function deviceKindOptions(kinds: readonly EquipmentKind[], stored: EquipmentKind | ''): { value: EquipmentKind, label: string }[] {
  const offered = kinds.map((k) => ({ value: k, label: kindSpec(k).plural }))
  return stored === '' || kinds.includes(stored) ? offered : [...offered, { value: stored, label: `${kindSpec(stored).plural}${NO_DEVICES_SUFFIX}` }]
}

// ---------- Vereinbarung im Mietvertrag (Entwurf 7.2) ----------

export type DeviceAgreement = 'all' | 'some' | 'none'
export const DEVICE_AGREEMENT_QUESTION = 'Sieht der Mietvertrag die Verteilung nach Anzahl der Geräte vor?'
export const DEVICE_AGREEMENT_OPTIONS: { value: DeviceAgreement, label: string }[] = [
  { value: 'all', label: 'Ja, bei allen' },
  { value: 'some', label: 'Bei einzelnen' },
  { value: 'none', label: 'Nein oder weiß nicht' },
]
// Der Satz zu „Nein oder weiß nicht“: Der Schlüssel bleibt wählbar, die Abrechnung nennt dann je Mieter den Betrag,
// den er kürzen kann (`devices.key-unconfirmed`).
export const DEVICE_AGREEMENT_NONE_HINT = 'Ohne Vereinbarung gilt die Wohnfläche (§ 556a Abs. 1 Satz 1 BGB). Bleiben Sie bei der Verteilung nach Geräten, nennt die Abrechnung je Mieter den Betrag, den er kürzen kann; sonst wählen Sie „nach Wohnfläche“.'

type Period = Pick<BillingPeriod, 'from' | 'to'>

// Die Mietverhältnisse, für die die Frage gilt: dieselben wie bei „nicht im Mietvertrag vereinbart“ (#258).
export const deviceTenancies = (form: ItemForm, units: Unit[], tenancies: Tenancy[], period: Period): ContractTenancy[] =>
  contractTenancies(form, units, tenancies, period)

// Die Antwort, wie sie das Formular zeigt: die gewählte, sonst aus der gespeicherten Liste gelesen.
export function deviceAgreementOf(form: ItemForm, units: Unit[], tenancies: Tenancy[], period: Period): DeviceAgreement {
  if (form.deviceAgreement !== '') return form.deviceAgreement
  const ids = deviceTenancies(form, units, tenancies, period).map((t) => t.tenancyId)
  if (form.keyAgreed.length === 0 || ids.length === 0) return form.keyAgreed.length === 0 ? 'none' : 'some'
  return ids.every((id) => form.keyAgreed.includes(id)) ? 'all' : 'some'
}

// Eine Antwort wählen: „Ja, bei allen“ hakt alle Mietverhältnisse der Position an, „Nein“ leert die Liste, „Bei
// einzelnen“ lässt sie stehen und zeigt die Häkchen.
export function withDeviceAgreement(form: ItemForm, answer: DeviceAgreement, units: Unit[], tenancies: Tenancy[], period: Period): ItemForm {
  const keyAgreed = answer === 'all' ? deviceTenancies(form, units, tenancies, period).map((t) => t.tenancyId)
    : answer === 'none' ? [] : form.keyAgreed
  return { ...form, deviceAgreement: answer, keyAgreed }
}

export function withKeyAgreed(form: ItemForm, tenancyId: string, checked: boolean): ItemForm {
  const rest = form.keyAgreed.filter((id) => id !== tenancyId)
  return { ...form, keyAgreed: checked ? [...rest, tenancyId] : rest }
}
