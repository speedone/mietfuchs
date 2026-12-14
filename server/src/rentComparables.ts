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
import type { Property, RentComparableCandidate, RentComparableOffer, RentComparableSkipped, Tenancy, Unit } from '../../shared/types.ts'
import { compareName } from '../../shared/compareName.ts'
import { compareText } from './apportion.ts'
import { entranceOf, unitAddress } from '../../shared/landlord.ts'

export type RentComparablesInput = {
  today: string // 'JJJJ-MM-TT'
  tenancyId: string
  properties: readonly Pick<Property, 'id' | 'name' | 'kind' | 'address'>[]
  units: readonly Pick<Unit, 'id' | 'propertyId' | 'name' | 'areaM2' | 'floor' | 'parentUnitId' | 'address'>[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'start' | 'end' | 'persons' | 'baseRents' | 'costModel' | 'heatingModel' | 'parking'>[]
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
    if (u.id === ownUnit.id || isRoom(u) !== isRoom(ownUnit)) continue
    // Bei zwei laufenden Mietverhältnissen (Auszug und Einzug am selben Tag) zählt das spätere.
    const t = input.tenancies.filter((x) => x.unitId === u.id && running(x)).sort((a, b) => compareText(a.start, b.start)).at(-1)
    if (!t) continue
    const property = input.properties.find((p) => p.id === u.propertyId)
    if (property?.kind === 'sonstiges' || (hundredths(u.areaM2) <= 0 && t.persons === 0)) continue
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
    })
  }
  const distance = (c: RentComparableCandidate): number => Math.abs(hundredths(c.areaM2) - hundredths(ownUnit.areaM2))
  candidates.sort((a, b) => Number(b.sameProperty) - Number(a.sameProperty) || distance(a) - distance(b) || compareName(a.propertyName, b.propertyName) || compareName(a.unitName, b.unitName))
  return { candidates, skipped }
}
