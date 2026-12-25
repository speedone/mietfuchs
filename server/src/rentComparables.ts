// Vergleichswohnungen aus dem eigenen Bestand (#793, Nachtrag zu #191). § 558a Abs. 2 Nr. 4 BGB lässt zur Begründung
// die Entgelte vergleichbarer Wohnungen zu, auch des Vermieters selbst; das Fenster „Mieterhöhung“ bietet deshalb die
// übrigen vermieteten Wohnungen aller Objekte an, mit der Kaltmiete des laufenden Monats. Rein, ohne Datenbank.
//
// Was Mietfuchs nicht weiß, entscheidet der Vermieter: Art, Ausstattung, Beschaffenheit und Lage (§ 558 Abs. 2 BGB).
// Gefiltert wird nur, was sich sicher sagen lässt:
// - die Wohnung des Mieters selbst nie;
// - nur Wohnungen mit einem laufenden Mietverhältnis (heute zwischen Beginn und Ende);
// - ein Zimmer (#573, `parentUnitId`) vergleicht mit Zimmern, eine Wohnung mit Wohnungen;
// - keine Wohnung und deshalb weder angeboten noch genannt (Durchsicht S4): Einheiten eines Objekts der Art „Sonstiges“
//   (etwa ein Garagenhof) und Einheiten ohne Fläche, die ohne Bewohner vermietet sind (Garage, Stellplatz; dieselbe
//   Erkennung wie `isGarageLike` in calc.ts). Gewerbe und preisgebundenen Wohnraum kennt das Modell nicht; das sagt der
//   Hinweis im Fenster;
// - mit Grund weggelassen: Inklusivmiete (die Kaltmiete enthält Betriebskosten, die Nettokaltmiete je m² ist unbekannt;
//   eine Pauschale ist eine eigene Staffel und stört nicht), Kaltmiete mit Stellplatz (#829, der Anteil des Stellplatzes
//   ist unbekannt; ein Stellplatz als eigener Posten stört nicht), keine Wohnfläche, keine Kaltmiete im laufenden Monat.
// Sortiert: zuerst das Objekt der Wohnung, dann nach dem Abstand der Fläche, dann nach Namen. Die Reihenfolge ist ein
// Angebot, keine Aussage über die Vergleichbarkeit.
import type { Equipment, EquipmentKind, Property, RentComparableCandidate, RentComparableOffer, RentComparableSkipped, RentComparableUse, RentIncrease, Tenancy, Unit } from '../../shared/types.ts'
import { LETTER_TEXT_MAX } from '../../shared/rentIncreaseLetter.ts'
import { isRemoved, startOf } from '../../shared/equipment.ts'
import { certificatesFor, rentEquipmentText } from '../../shared/rentEquipment.ts'
import { compareName } from '../../shared/compareName.ts'
import { compareText } from './apportion.ts'
import { entranceOf, unitAddress } from '../../shared/landlord.ts'
import { everInhabited } from '../../shared/personStages.ts'

export type RentComparablesInput = {
  today: string // 'JJJJ-MM-TT'
  tenancyId: string
  properties: readonly Pick<Property, 'id' | 'name' | 'kind' | 'address'>[]
  units: readonly Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2' | 'floor' | 'parentUnitId' | 'address'>[]
  tenancies: readonly (Pick<Tenancy, 'id' | 'unitId' | 'start' | 'end' | 'persons' | 'baseRents' | 'costModel' | 'heatingModel' | 'parking'> & Partial<Pick<Tenancy, 'personHistory'>>)[]
  // #1041: die Ausstattung aller Objekte (Vorschlag für das freie Feld) und die Mietverhältnisse mit offenem Verlangen
  equipment?: readonly (Pick<Equipment, 'unitId' | 'kind' | 'label' | 'quantity' | 'installedOn' | 'removedOn' | 'ownership' | 'tenantReimbursed'> & Partial<Pick<Equipment, 'propertyId' | 'answers' | 'forUnitIds'>>)[]
  openIncreaseTenancyIds?: ReadonlySet<string>
  // #1044: die Wohnungen der Mitglieder einer Gruppe. Sie sind angeboten (einem anderen Mitglied dienen sie als
  // Vergleich, Nachtrag nach der Rückmeldung zu #1041) und tragen `groupMember`. Fehlt außerhalb einer Gruppe.
  groupUnitIds?: ReadonlySet<string>
}

// #1041: Die Ausstattung einer Vergleichswohnung als Vorschlag, wie sie das Fenster in das freie Feld übernimmt: was heute
// in der Wohnung eingebaut ist, mit Stückzahl, in der Reihenfolge von „Ausstattung & Wartung“. Nicht darin: Ausgebautes,
// erst später Eingebautes, was der Mieter auf eigene Kosten eingebaut hat (der Vermieter stellt es nicht; VIII ZR 52/18,
// Register bgb.tenant-fixtures-excluded) und Rauchwarnmelder (gesetzliche Pflicht, kein Wohnwertmerkmal). Höchstens so
// viel, wie das Feld fasst; der Vermieter prüft und ändert den Text.
// Durchsicht #1041 S3: Nur Arten, die den Wohnwert bilden (§ 558 Abs. 2 BGB: Art, Ausstattung, Beschaffenheit), kommen in
// den Vorschlag; Technik mit Prüfpflicht (Rauchwarnmelder, Elektroanlage, Gasleitung, Feuerlöscher, Trinkwasser, Blitzschutz
// …) und das Gebäude als Ganzes (Dach, Fassade, Aufzug, Spielplatz) nicht. Abgeglichen mit `EquipmentKind` (shared/types.ts).
export const COMPARABLE_EQUIPMENT_KINDS: ReadonlySet<EquipmentKind> = new Set<EquipmentKind>(['kitchen', 'bathroom', 'flooring', 'windows', 'doors', 'heating', 'gasHeater', 'heatPump', 'stove', 'hotWater', 'other'])

// #1052: am Ende der heute vorhandene Energieausweis des Hauses (`propertyId`), mit Art, Kennwert und Klasse; Häuser
// lassen sich so nach der energetischen Beschaffenheit vergleichen (§ 558 Abs. 2 Satz 1 BGB).
export function comparableEquipmentText(equipment: NonNullable<RentComparablesInput['equipment']>, unitId: string, today: string, propertyId?: string, parentUnitId?: string | null): string {
  const parts: string[] = []
  let length = 0
  // Durchsicht S9: Der Text des Ausweises trägt Kommas; mit ihm trennt „; “ (gleich lang wie „, “).
  let certificate = false
  // #1074: der Ausweis des Gebäudes, zu dem die Wohnung gehört
  const house = propertyId === undefined ? [] : certificatesFor(equipment.filter((e) => e.kind === 'energyCertificate' && e.unitId === null && e.propertyId === propertyId && !isRemoved(e, today) && !(e.installedOn && startOf(e.installedOn) > today)), unitId, parentUnitId)
  for (const e of [...equipment.filter((x) => x.kind !== 'energyCertificate'), ...house]) {
    if (e.kind === 'energyCertificate') {
      const part = rentEquipmentText({ kind: e.kind, label: e.label, quantity: e.quantity, answers: e.answers ?? {} })
      const next = length + (parts.length > 0 ? 2 : 0) + part.length
      if (part === '' || next > LETTER_TEXT_MAX) break
      certificate = true
      parts.push(part)
      length = next
      continue
    }
    if (e.unitId !== unitId || !COMPARABLE_EQUIPMENT_KINDS.has(e.kind) || isRemoved(e, today)) continue
    if (e.installedOn && startOf(e.installedOn) > today) continue
    if (e.ownership === 'tenant' && e.tenantReimbursed !== true) continue
    const part = `${e.label.trim()}${e.quantity > 1 ? ` (${e.quantity})` : ''}`
    if (part === '') continue
    const next = length + (parts.length > 0 ? 2 : 0) + part.length
    if (next > LETTER_TEXT_MAX) break
    parts.push(part)
    length = next
  }
  return parts.join(certificate ? '; ' : ', ')
}

// Mehrzeilige Anschrift des Objekts als eine Zeile, wie sie im Schreiben steht.
const oneLine = (address: string): string => address.split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '').join(', ')
// Fläche in Hundertstel m², damit 738,00 € auf 61,5 m² genau 12,00 € je m² ergeben und nicht 11,99 €.
const hundredths = (areaM2: number): number => Math.round(areaM2 * 100)

export function rentComparablesOf(input: RentComparablesInput): RentComparableOffer | null {
  const own = input.tenancies.find((t) => t.id === input.tenancyId)
  const ownUnit = own ? input.units.find((u) => u.id === own.unitId) : undefined
  if (!own || !ownUnit) return null
  const month = input.today.slice(0, 7)
  const isRoom = (u: Pick<Unit, 'parentUnitId'>): boolean => u.parentUnitId != null && u.parentUnitId !== ''
  const running = (t: Pick<Tenancy, 'start' | 'end'>): boolean => compareText(t.start, input.today) <= 0 && (t.end === null || compareText(t.end, input.today) >= 0)
  const candidates: RentComparableCandidate[] = []
  const skipped: RentComparableSkipped[] = []
  for (const u of input.units) {
    // #1044 Durchsicht S1: In einer Gruppe ist die Wohnung, an der die Auswahl misst, ein Mitglied wie die anderen und
    // dient ihnen als Vergleich; die Sperre für sich selbst prüft `ownComparableProblem`.
    if ((u.id === ownUnit.id && input.groupUnitIds?.has(u.id) !== true) || isRoom(u) !== isRoom(ownUnit)) continue
    // Bei zwei laufenden Mietverhältnissen (Auszug und Einzug am selben Tag) zählt das spätere.
    const t = input.tenancies.filter((x) => x.unitId === u.id && running(x)).sort((a, b) => compareText(a.start, b.start)).at(-1)
    if (!t) continue
    const property = input.properties.find((p) => p.id === u.propertyId)
    if (property?.kind === 'sonstiges' || (hundredths(u.areaM2) <= 0 && !everInhabited(t))) continue
    const propertyName = property?.name ?? ''
    const label = propertyName === '' ? u.name : `${propertyName}, ${u.name}`
    const skip = (reason: string) => skipped.push({ unitId: u.id, label, reason })
    if (t.costModel === 'inclusive' || t.heatingModel === 'inclusive') {
      skip('Inklusivmiete: Die Miete enthält Betriebskosten, die Nettokaltmiete je m² geht daraus nicht hervor.')
      continue
    }
    if (t.parking === 'included') {
      skip('Kaltmiete mit Stellplatz: Die Miete schließt einen Stellplatz ein, die Nettokaltmiete der Wohnung je m² geht daraus nicht hervor.')
      continue
    }
    if (hundredths(u.areaM2) <= 0) {
      skip('Keine Wohnfläche eingetragen.')
      continue
    }
    const step = [...t.baseRents].sort((a, b) => compareText(a.from, b.from)).filter((r) => compareText(r.from, month) <= 0).at(-1)
    if (!step || step.monthlyCents <= 0) {
      skip('Für den laufenden Monat ist keine Kaltmiete eingetragen.')
      continue
    }
    candidates.push({
      unitId: u.id,
      propertyName,
      sameProperty: u.propertyId === ownUnit.propertyId,
      unitName: u.name,
      // #964: die Anschrift des Eingangs der Vergleichswohnung, ohne sie die des Objekts
      address: oneLine(unitAddress(entranceOf(u, input.units), property)),
      // Mit Geschoss nur das Geschoss (Durchsicht S3): Der freie Name der Wohnung kann den Namen eines Mieters tragen
      // („Wohnung Müller“) und wiederholte sonst das Geschoss („1. OG, OG rechts“). Ohne Geschoss bleibt nur der Name.
      location: u.floor?.trim() || u.name.trim(),
      areaM2: u.areaM2,
      centsPerM2: Math.floor((step.monthlyCents * 100) / hundredths(u.areaM2)),
      rentSince: step.from,
      equipment: comparableEquipmentText(input.equipment ?? [], u.id, input.today, u.propertyId, u.parentUnitId),
      increaseOpen: input.openIncreaseTenancyIds?.has(t.id) === true,
      // Genannt wird die Miete des laufenden Monats (`step`), auch wenn die Wohnung in derselben Runde steigt
      ...(input.groupUnitIds?.has(u.id) ? { groupMember: true } : {}),
    })
  }
  const distance = (c: RentComparableCandidate): number => Math.abs(hundredths(c.areaM2) - hundredths(ownUnit.areaM2))
  candidates.sort((a, b) => Number(b.sameProperty) - Number(a.sameProperty) || distance(a) - distance(b) || compareName(a.propertyName, b.propertyName) || compareName(a.unitName, b.unitName))
  return { candidates, skipped }
}

// #1041: Wo dient die Wohnung des Mietverhältnisses als Vergleichswohnung? Gesucht wird in den offenen Verlangen der übrigen
// Mietverhältnisse (Entwurf oder versandt ohne Antwort, wie `isOpen` in rentIncreaseSave.ts) nach der Wohnung, aus der eine
// Vergleichswohnung „Aus Ihrem Bestand“ übernommen ist (`RentComparable.unitId`). Von Hand eingegebene Wohnungen erkennt
// Mietfuchs nicht. Eine Grundlage, die sich nicht lesen lässt (andere Fassung), zählt nicht. Das Fenster „Mieterhöhung“
// zeigt daraus einen Hinweis, nichts wird gesperrt: Das Gesetz verbietet die Erhöhung einer Vergleichswohnung nicht.
export function comparableUses(input: {
  tenancyId: string
  units: readonly Pick<Unit, 'id' | 'propertyId' | 'name'>[]
  properties: readonly Pick<Property, 'id' | 'name'>[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName'>[]
  increases: readonly RentIncrease[]
}): RentComparableUse[] {
  const own = input.tenancies.find((t) => t.id === input.tenancyId)
  if (!own) return []
  const out: RentComparableUse[] = []
  for (const x of input.increases) {
    if (x.tenancyId === own.id || x.kind !== 'comparison' || (x.status !== 'draft' && x.status !== 'sent')) continue
    const letter: unknown = (x.basis as { letter?: unknown } | null)?.letter
    const list: unknown = letter && typeof letter === 'object' ? (letter as { comparables?: unknown }).comparables : null
    if (!Array.isArray(list) || !list.some((c: unknown) => typeof c === 'object' && c !== null && (c as { unitId?: unknown }).unitId === own.unitId)) continue
    const t = input.tenancies.find((y) => y.id === x.tenancyId)
    const u = t ? input.units.find((y) => y.id === t.unitId) : undefined
    const propertyName = u ? input.properties.find((p) => p.id === u.propertyId)?.name ?? '' : ''
    out.push({
      increaseId: x.id, tenancyId: x.tenancyId, tenantName: t?.tenantName ?? '',
      label: [propertyName, u?.name ?? ''].filter((s) => s !== '').join(', '), status: x.status, effectiveFrom: x.effectiveFrom,
    })
  }
  return out
}
