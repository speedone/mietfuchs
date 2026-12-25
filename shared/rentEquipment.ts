// Die Ausstattung der eigenen Wohnung im Schreiben einer Mieterhöhung (#1052, Entwurf
// docs/superpowers/specs/2026-12-20-mieterhoehung-ausstattung-design.md), für Server und Oberfläche: was zur Wahl steht,
// in welcher Gruppe, mit welchem Text, und welche Zu- oder Abschläge abgelehnt werden.
//
// - Zur Wahl steht, was am Tag (erster Tag des Wirksamwerdens) in der Wohnung oder am Haus des Objekts vorhanden ist.
// - „Ausstattung“ bildet den Wohnwert (§ 558 Abs. 2 Satz 1 BGB: Art, Ausstattung, Beschaffenheit einschließlich der
//   energetischen), „Geräte und Anlagen“ ist Technik mit bloßer Prüfpflicht oder ohne Wohnwert; sie steht nur zur
//   Übersicht im Schreiben, nie mit Zu- oder Abschlag.
// - Was der Mieter auf eigene Kosten eingebaut und nicht erstattet bekommen hat, bleibt außer Betracht (BGH, Urteil vom
//   24.10.2018, VIII ZR 52/18; Register `bgb.tenant-fixtures-excluded`): nie ein Zuschlag.
// - Der Energieausweis nennt, was § 87 Abs. 1 GModG für Anzeigen verlangt und Mieter deshalb zum Vergleich kennen: Art
//   des Ausweises, Endenergiebedarf bzw. -verbrauch, Effizienzklasse (Anlage 10), wesentlicher Energieträger.
import { endOf, ENERGY_BASIS_LABELS, FUEL_LABELS, startOf } from './equipment.ts'
import type { Equipment, EquipmentKind, RentEquipmentGroup, RentFeature, RentLetterEquipment } from './types.ts'

export const RENT_EQUIPMENT_MAX = 40

// Die Arten mit Wohnwert; alle übrigen sind Geräte und Anlagen. Abgeglichen mit `EquipmentKind` (rent-equipment.test.ts).
export const RENT_VALUE_EQUIPMENT_KINDS: ReadonlySet<EquipmentKind> = new Set<EquipmentKind>([
  'kitchen', 'bathroom', 'flooring', 'windows', 'doors', 'heating', 'gasHeater', 'heatPump', 'stove', 'hotWater',
  // Die Elektroinstallation führen Mietspiegel als Wohnwertmerkmal (Durchsicht des Entwurfs, S7).
  'electrical', 'elevator', 'roof', 'facade', 'energyCertificate', 'other',
])
export const rentEquipmentGroup = (kind: EquipmentKind): RentEquipmentGroup => (RENT_VALUE_EQUIPMENT_KINDS.has(kind) ? 'fittings' : 'devices')

export const RENT_EQUIPMENT_GROUP_LABELS: Readonly<Record<RentEquipmentGroup, string>> = {
  fittings: 'Ausstattung',
  devices: 'Geräte und Anlagen',
}

// Von diesem Mieter (oder ohne Angabe, wer) auf eigene Kosten eingebaut und nicht erstattet; dieselbe Regel wie
// `tenantFixtureFeatures` (client/src/equipmentForm.ts). Einbauten eines Vormieters gelten nicht als solche, ein
// Energieausweis nie.
export const isTenantFixture = (e: Pick<Equipment, 'kind' | 'ownership' | 'tenantReimbursed' | 'tenantTenancyId'>, tenancyId: string): boolean =>
  e.kind !== 'energyCertificate' && e.ownership === 'tenant' && e.tenantReimbursed !== true && (!e.tenantTenancyId || e.tenantTenancyId === tenancyId)

// Vorhanden am Tag: eingebaut bis zum Tag (ein Jahr oder Monat ab seinem Ersten), nicht vor dem Tag ausgebaut (ein Jahr
// oder Monat bis zu seinem Letzten), wie `isRemoved` in shared/equipment.ts.
const presentOn = (e: Pick<Equipment, 'installedOn' | 'removedOn'>, day: string): boolean =>
  (!e.installedOn || startOf(e.installedOn) <= day) && (!e.removedOn || endOf(e.removedOn) >= day)

// Der Text eines Punkts, wie er gedruckt wird.
export function rentEquipmentText(e: Pick<Equipment, 'kind' | 'label' | 'quantity' | 'answers'>): string {
  const label = e.label.trim()
  if (e.kind !== 'energyCertificate') return `${label}${e.quantity > 1 ? ` (${e.quantity})` : ''}`
  const a = e.answers ?? {}
  const basis = a.energyBasis ? ENERGY_BASIS_LABELS[a.energyBasis] : null
  const values: string[] = []
  if (typeof a.energyKwh === 'number') {
    const word = a.energyBasis === 'demand' ? 'Endenergiebedarf' : a.energyBasis === 'consumption' ? 'Endenergieverbrauch' : 'Endenergie'
    values.push(`${word} ${a.energyKwh} kWh/(m²·a)`)
  }
  if (a.energyClass) values.push(`Energieeffizienzklasse ${a.energyClass}`)
  if (a.fuel) values.push(`Energieträger ${FUEL_LABELS[a.fuel]}`)
  return `${label}${basis ? ` (${basis})` : ''}${values.length > 0 ? `: ${values.join(', ')}` : ''}`
}

// Welche Energieausweise für eine Wohnung gelten (#1074): die, die sie nennen, sonst die für das ganze Objekt. Ein Ausweis
// gilt für ein Gebäude (§ 79 Abs. 2 GModG). Ein Zimmer hat den seiner Wohnung. Vorher wählt der Aufrufer, was am Tag vorliegt;
// sonst verdrängte ein ersetzter den gültigen.
export function certificatesFor<T extends Partial<Pick<Equipment, 'forUnitIds'>>>(certificates: readonly T[], unitId: string, parentUnitId?: string | null): T[] {
  const named = certificates.filter((c) => c.forUnitIds?.some((id) => id === unitId || id === parentUnitId))
  return named.length > 0 ? named : certificates.filter((c) => !c.forUnitIds)
}

// `parentUnitId`: bei einem Zimmer seine Wohnung
export type RentEquipmentPlace = { propertyId: string; unitId: string; parentUnitId?: string | null; tenancyId: string; day: string }
// `expired`: ein Energieausweis, ausgestellt mehr als zehn Jahre vor dem Tag (§ 79 Abs. 3 Satz 1 GModG: zehn Jahre
// gültig); er steht mit Vermerk zur Wahl, denn ob er noch die Beschaffenheit trifft, entscheidet der Vermieter.
export type RentEquipmentChoice = { id: string; kind: EquipmentKind; group: RentEquipmentGroup; label: string; text: string; byTenant: boolean; atHouse: boolean; expired: boolean }

const CERTIFICATE_YEARS = 10
const expiredOn = (e: Pick<Equipment, 'kind' | 'installedOn'>, day: string): boolean => {
  if (e.kind !== 'energyCertificate' || !e.installedOn) return false
  const issued = startOf(e.installedOn)
  return `${Number(issued.slice(0, 4)) + CERTIFICATE_YEARS}${issued.slice(4)}` < day
}

// Was zur Wahl steht: erst die Ausstattung, dann die Geräte, je in der Reihenfolge von „Ausstattung & Wartung“, die
// Wohnung vor dem Haus.
export function rentEquipmentChoices(all: readonly Equipment[], at: RentEquipmentPlace): RentEquipmentChoice[] {
  const present = all.filter((e) => e.propertyId === at.propertyId && (e.unitId === at.unitId || e.unitId === null) && presentOn(e, at.day))
  const certificates = new Set(certificatesFor(present.filter((e) => e.kind === 'energyCertificate'), at.unitId, at.parentUnitId))
  const own = present.filter((e) => e.kind !== 'energyCertificate' || certificates.has(e))
  const ordered = [...own.filter((e) => e.unitId !== null), ...own.filter((e) => e.unitId === null)]
  const choices = ordered.map((e): RentEquipmentChoice => ({
    id: e.id, kind: e.kind, group: rentEquipmentGroup(e.kind), label: e.label.trim(), text: rentEquipmentText(e), byTenant: isTenantFixture(e, at.tenancyId), atHouse: e.unitId === null, expired: expiredOn(e, at.day),
  }))
  return [...choices.filter((c) => c.group === 'fittings'), ...choices.filter((c) => c.group === 'devices')]
}

// Die Kennungen aus dem Rumpf (`equipmentIds`), doppelte einmal.
export function rentEquipmentIdsOf(raw: unknown): string[] | { problem: string } {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || x === '' || x.length > 100)) return { problem: 'Die gewählte Ausstattung ist unlesbar. Bitte laden Sie die Seite neu.' }
  const ids = [...new Set(raw as string[])]
  if (ids.length > RENT_EQUIPMENT_MAX) return { problem: `Bitte wählen Sie höchstens ${RENT_EQUIPMENT_MAX} Punkte der Ausstattung.` }
  return ids
}

// Die gewählten Punkte, eingefroren für das Schreiben, in der Reihenfolge der Wahl (Ausstattung vor Geräten).
export function rentLetterEquipmentOf(ids: readonly string[], all: readonly Equipment[], at: RentEquipmentPlace): { items: RentLetterEquipment[] } | { problem: string } {
  const choices = rentEquipmentChoices(all, at)
  const items: RentLetterEquipment[] = []
  for (const c of choices) {
    if (!ids.includes(c.id)) continue
    items.push({ group: c.group, label: c.label, text: c.text, ...(c.byTenant ? { byTenant: true as const } : {}), ...(c.atHouse ? { atHouse: true as const } : {}) })
  }
  const missing = ids.find((id) => !choices.some((c) => c.id === id))
  if (missing !== undefined) {
    const known = all.find((e) => e.id === missing)
    const on = at.day.split('-').reverse().join('.')
    return { problem: known
      ? known.kind === 'energyCertificate'
        ? `„${known.label.trim()}“ gehört nicht zum Haus der Wohnung oder liegt am ${on} nicht vor. Bitte prüfen Sie die Auswahl der Ausstattung.`
        : `„${known.label.trim()}“ gehört nicht zur Wohnung oder ihrem Haus oder ist am ${on} nicht eingebaut. Bitte prüfen Sie die Auswahl der Ausstattung.`
      : 'Ein gewählter Punkt der Ausstattung ist nicht mehr vorhanden. Bitte laden Sie die Seite neu.' }
  }
  return { items }
}

const same = (a: string, b: string): boolean => a.trim().toLocaleLowerCase('de') === b.trim().toLocaleLowerCase('de')

// Ein Zu- oder Abschlag, den das Schreiben nicht tragen darf (Satz), sonst `null`: ein Zuschlag für etwas, das der Mieter
// eingebaut hat (ein Abschlag bleibt möglich, etwa wenn der Ausgangswert eine Küche voraussetzt, die der Mieter selbst
// gestellt hat), oder ein Zu- oder Abschlag für ein gewähltes Gerät. Erkannt am Namen des Merkmals.
export function rentEquipmentFeatureProblem(features: readonly RentFeature[], all: readonly Equipment[], at: RentEquipmentPlace, selected: readonly string[]): string | null {
  const choices = rentEquipmentChoices(all, at)
  for (const f of features) {
    if (f.byTenant) continue
    const tenant = f.amount > 0 ? choices.find((c) => c.byTenant && same(c.label, f.label)) : undefined
    if (tenant) return `„${tenant.label}“ hat der Mieter auf eigene Kosten eingebaut (Ausstattung & Wartung); dafür gibt es keinen Zuschlag, es bleibt bei der Vergleichsmiete außer Betracht (BGH, Urteil vom 24.10.2018, VIII ZR 52/18). Haken Sie beim Merkmal „Vom Mieter auf eigene Kosten geschaffen“ an.`
    const device = choices.find((c) => c.group === 'devices' && selected.includes(c.id) && same(c.label, f.label))
    if (device) return `„${device.label}“ steht unter den Geräten und Anlagen; sie nennt das Schreiben nur zur Übersicht, ohne Zu- oder Abschlag. Entfernen Sie das Merkmal oder die Auswahl.`
  }
  return null
}
