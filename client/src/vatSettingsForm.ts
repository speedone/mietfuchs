// Status zur Umsatzsteuer, Steuernummer und USt-IdNr. (#316, Plan S1-4.2) in den Einstellungen und am Objekt mit eigenen
// Angaben. Rein, ohne React; die Karte und die Felder am Objekt rendern nur. **Wer nichts mit Umsatzsteuer zu tun hat,
// sieht nichts**: Gezeigt wird erst, wenn ein Status oder eine Nummer gespeichert ist (`showsVatSettings`); den ersten
// Status setzt die Option am Mietverhältnis (E6).
import type { LandlordVatStatus, LandlordVatStep, Property } from './types'
import type { Problem } from './formProblems'

export const VAT_SETTINGS_KEYS = ['vatStatus', 'taxNumber', 'vatId'] as const
export type VatSettingsSource = { vatStatus?: LandlordVatStep[]; taxNumber?: string | null; vatId?: string | null }
export type VatSettingsForm = { steps: { from: string; status: LandlordVatStatus }[]; taxNumber: string; vatId: string }
export type VatSettingsField = `vatStatus.${number}.from` | 'taxNumber' | 'vatId'
export type VatSettingsBody = { vatStatus?: LandlordVatStep[]; taxNumber?: string | null; vatId?: string | null }

export const VAT_STATUS_OPTIONS: readonly { value: LandlordVatStatus; label: string }[] = [
  { value: 'none', label: 'Keine Umsatzsteuer (nur steuerfreie Vermietung)' },
  { value: 'smallBusiness', label: 'Kleinunternehmer (§ 19 UStG)' },
  { value: 'regular', label: 'Regelbesteuert' },
]
export const VAT_STATUS_HINT = 'Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung. Ändert sich der Status in Monaten, in denen ein Mietverhältnis mit Umsatzsteuer vermietet ist, fragt Mietfuchs vor dem Speichern nach.'
export const TAX_NUMBER_MAX = 40

export const showsVatSettings = (s: VatSettingsSource | null | undefined): boolean =>
  (s?.vatStatus?.length ?? 0) > 0 || (s?.taxNumber ?? '') !== '' || (s?.vatId ?? '') !== ''

export function vatSettingsFormOf(s: VatSettingsSource | null | undefined): VatSettingsForm {
  return {
    steps: [...(s?.vatStatus ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).map((x) => ({ from: x.from, status: x.status })),
    taxNumber: s?.taxNumber ?? '',
    vatId: s?.vatId ?? '',
  }
}

export const isValidVatSettings = (f: VatSettingsForm): boolean => f.steps.every((s) => VAT_STATUS_OPTIONS.some((o) => o.value === s.status))

const isDay = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
const sameSteps = (a: readonly LandlordVatStep[], b: readonly LandlordVatStep[]): boolean =>
  a.length === b.length && a.every((x, i) => x.from === b[i]?.from && x.status === b[i]?.status)

// Nur, was sich gegenüber dem Gespeicherten geändert hat (eine Karte mit mehreren Feldern, client/CLAUDE.md „Entwürfe“).
export function vatSettingsBody(f: VatSettingsForm, saved: VatSettingsSource | null | undefined): { body: VatSettingsBody } | { problems: Problem<VatSettingsField>[] } {
  const problems: Problem<VatSettingsField>[] = []
  f.steps.forEach((s, i) => {
    if (!isDay(s.from)) problems.push({ field: `vatStatus.${i}.from`, short: 'Kein Datum', text: 'Umsatzsteuer: Geben Sie den Tag an, ab dem der Status gilt.' })
  })
  const days = f.steps.map((s) => s.from)
  if (new Set(days).size !== days.length) problems.push({ field: `vatStatus.${days.length - 1}.from`, short: 'Doppelt', text: 'Umsatzsteuer: An jedem Tag gilt nur ein Status.' })
  if (f.taxNumber.trim().length > TAX_NUMBER_MAX) problems.push({ field: 'taxNumber', short: 'Zu lang', text: `Steuernummer: höchstens ${TAX_NUMBER_MAX} Zeichen.` })
  if (f.vatId.trim().length > TAX_NUMBER_MAX) problems.push({ field: 'vatId', short: 'Zu lang', text: `USt-IdNr.: höchstens ${TAX_NUMBER_MAX} Zeichen.` })
  if (problems.length > 0) return { problems }
  const steps = [...f.steps].sort((a, b) => (a.from < b.from ? -1 : 1))
  const body: VatSettingsBody = {}
  if (!sameSteps(steps, vatSettingsFormOf(saved).steps)) body.vatStatus = steps
  const taxNumber = f.taxNumber.trim() || null
  if (taxNumber !== (saved?.taxNumber ?? null)) body.taxNumber = taxNumber
  const vatId = f.vatId.trim() || null
  if (vatId !== (saved?.vatId ?? null)) body.vatId = vatId
  return { body }
}

// Die Antwort des Servers auf einen Wechsel, der Mietverhältnisse mit Umsatzsteuer berührt (409 mit `vatStatusTouches`).
export function statusTouchQuestion(message: string, data: Record<string, unknown>): { title: string; message: string; confirmLabel: string } | null {
  if (!Array.isArray(data.vatStatusTouches) || data.vatStatusTouches.length === 0) return null
  return { title: 'Status zur Umsatzsteuer ändern?', message, confirmLabel: 'Speichern' }
}

// ---------- Am Objekt ----------
// Spezifikation Abschnitt 4, „Beim Vermieter“: Ein Objekt gehört umsatzsteuerlich zum Vermieter der Einstellungen
// (Voreinstellung) oder hat eigene Angaben, etwa ein Haus, das er mit anderen gemeinsam besitzt. Nur mit eigenen Angaben
// gelten Status, Steuernummer und USt-IdNr. des Objekts (shared/vat.ts, Schnappschuss). Der Abschnitt erscheint erst,
// wenn die Einstellungen oder das Objekt Angaben zur Umsatzsteuer haben (Tabelle 2.1 Stelle 3).
export type PropertyVatOwn = 'settings' | 'own'
export type PropertyVatSource = Pick<Property, 'ownVatEntity' | 'vatStatus' | 'taxNumber' | 'vatId'>
export type PropertyVatForm = VatSettingsForm & { own: PropertyVatOwn }
export type PropertyVatBody = { ownVatEntity?: boolean; vatStatus?: LandlordVatStep[]; taxNumber?: string | null; vatId?: string | null }
export const PROPERTY_VAT_LABEL = 'Umsatzsteuerlich'
export const PROPERTY_VAT_OWN_OPTIONS: readonly { value: PropertyVatOwn; label: string }[] = [
  { value: 'settings', label: 'Gehört zu Ihnen (wie in den Einstellungen)' },
  { value: 'own', label: 'Hat eigene Angaben' },
]
export const PROPERTY_VAT_HINT = 'Eigene Angaben etwa für ein Haus, das Sie mit anderen gemeinsam besitzen. Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.'

export const showsPropertyVat = (p: PropertyVatSource, landlord: VatSettingsSource | null | undefined): boolean =>
  p.ownVatEntity === true || showsVatSettings(p) || showsVatSettings(landlord)

export function propertyVatFormOf(p: PropertyVatSource): PropertyVatForm {
  return { ...vatSettingsFormOf(p), own: p.ownVatEntity === true ? 'own' : 'settings' }
}

// Nur Geändertes. „Wie in den Einstellungen“ leert Status, Steuernummer und USt-IdNr. des Objekts, damit keine Angabe
// stehen bleibt, die nicht mehr gilt; Meldungen nur mit eigenen Angaben.
export function propertyVatBody(f: PropertyVatForm, saved: PropertyVatSource): { body: PropertyVatBody } | { problems: Problem<VatSettingsField>[] } {
  const target: VatSettingsForm = f.own === 'own' ? f : { steps: [], taxNumber: '', vatId: '' }
  const built = vatSettingsBody(target, saved)
  if ('problems' in built) return built
  const body: PropertyVatBody = {}
  if ((f.own === 'own') !== (saved.ownVatEntity === true)) body.ownVatEntity = f.own === 'own'
  return { body: { ...body, ...built.body } }
}
