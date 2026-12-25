// Der Stellplatz am Mietverhältnis (#829) und die Einheit dazu (#1313): ab wann und bis wann er gilt. Beide Seiten fragen
// hier, die Belegung und das Formular im Client, Leerstand, Wächter und Schnittstelle im Server.
//
// Mit `parkingUnitId` belegt das Mietverhältnis diesen Stellplatz für die Zeit aus `parkingSpans`. Das ist nur eine Aussage zur
// Belegung: Abrechnung, Mietkonto und Steuer lesen die Zuordnung nie. Einen Anteil des Stellplatzes an Kosten trägt deshalb
// weiter, wer ihn ohne Mietverhältnis trägt, der Vermieter.
import { monthAfter } from './occupancy.ts'
import type { Tenancy, Unit } from './types.ts'
import { kindAt } from './unitKind.ts'

type ParkingTenancy = Pick<Tenancy, 'start' | 'parking' | 'parkingRents'>

// Ab welchem Tag der Stellplatz am Mietverhältnis gilt, **die eine Regel** für seine Zeile und die der Wohnung (#1276): ab dem Einzug,
// oder ab seiner ersten Stufe, wenn sie später beginnt (dazugemietet). Bei einem Einzug mitten im Monat gilt eine Stufe ab dem
// Folgemonat schon ab dem Einzug, wie bei der Kaltmiete (`rentIn`); bei einem Einzug am Ersten nicht, da nennt auch das Mietkonto
// (`monthSoll`) für den ersten Monat keine Miete.
export function parkingStart(t: ParkingTenancy): string {
  const first = t.parking === 'separate' ? (t.parkingRents ?? []).map((s) => s.from).sort()[0] : undefined
  const startMonth = t.start.slice(0, 7)
  if (first === undefined || first <= startMonth) return t.start
  return first === monthAfter(startMonth) && !t.start.endsWith('-01') ? t.start : `${first}-01`
}

const dayBefore = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000).toISOString().slice(0, 10)

// Die Zeiten, in denen der zugeordnete Stellplatz belegt ist, aufsteigend; leer ohne Stellplatz oder wenn er nie beginnt. Beim eigenen
// Posten sagt es die Staffel: Belegt ist er, solange eine Miete gilt. 0 € heißt zurückgegeben oder noch nicht gemietet, das Formular
// sagt es; dazwischen ist er frei und lässt sich anderweitig vergeben. Ganz ohne Miete ist er nie gemietet; so eine Zuordnung
// lehnen Formular, Wächter und Backup ab (`linkedWithoutRent`). In der Kaltmiete enthalten gilt er vom Einzug bis zum Auszug.
export type ParkingSpan = { start: string; end: string | null }
export function parkingSpans(t: ParkingTenancy & Pick<Tenancy, 'end'>): ParkingSpan[] {
  if (!t.parking) return []
  const steps = [...(t.parkingRents ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const paid = t.parking === 'included' ? [{ start: t.start, end: null }] : steps.flatMap((s, i): ParkingSpan[] => {
    if (s.monthlyCents <= 0 || (steps[i - 1]?.monthlyCents ?? 0) > 0) return []
    const back = steps.slice(i).find((x) => x.monthlyCents <= 0)
    // Nur die erste Stufe kann schon ab einem Einzug mitten im Vormonat gelten (`parkingStart`)
    return [{ start: i === 0 ? parkingStart(t) : `${s.from}-01`, end: back === undefined ? null : dayBefore(`${back.from}-01`) }]
  })
  return paid.flatMap((s) => {
    const start = s.start < t.start ? t.start : s.start
    const end = s.end === null || (t.end !== null && t.end < s.end) ? t.end : s.end
    return end !== null && end < start ? [] : [{ start, end }]
  })
}

// Als eigener Posten zugeordnet, aber nie mit einer Miete über 0 €. Kostenlos überlassen heißt „in der Kaltmiete enthalten“.
export const linkedWithoutRent = (t: Pick<Tenancy, 'parking' | 'parkingRents' | 'parkingUnitId'>): boolean =>
  t.parkingUnitId !== undefined && t.parking === 'separate' && !(t.parkingRents ?? []).some((s) => s.monthlyCents > 0)

export const spansOverlap = (a: { start: string; end: string | null }, b: { start: string; end: string | null }): boolean =>
  (a.end === null || b.start <= a.end) && (b.end === null || a.start <= b.end)

// Zu den Mietverhältnissen die Belegung der zugeordneten Stellplätze, je Abschnitt als Mietverhältnis (gleiche `id`) an der Einheit des Stellplatzes mit
// seiner Zeit und seiner Miete als Kaltmiete. In der Kaltmiete der Wohnung enthalten hat er keine eigene (`baseRents` leer): Sie
// steht schon bei der Wohnung. `parkingOf` nennt die Einheit des Mietverhältnisses. **Nur für Belegung und Leerstand**, nie für
// Abrechnung, Mietkonto oder Steuer.
export type OccupyingTenancy = Tenancy & { parkingOf?: string }
export function withParkingUse(tenancies: readonly Tenancy[]): OccupyingTenancy[] {
  if (!tenancies.some((t) => t.parkingUnitId !== undefined)) return [...tenancies]
  return [...tenancies, ...tenancies.flatMap((t): OccupyingTenancy[] => {
    if (t.parkingUnitId === undefined) return []
    const { parking, parkingLabel: _label, parkingRents, parkingUnitId, costModel: _cost, heatingModel: _heating, ...rest } = t
    return parkingSpans(t).map((span) => ({ ...rest, unitId: parkingUnitId, ...span, baseRents: parking === 'separate' ? parkingRents ?? [] : [], parkingOf: t.unitId }))
  })]
}

// Ob sich eine Einheit am Tag als Stellplatz zuordnen lässt: ihre Art ist „Stellplatz oder Garage“
export const isParkingUnit = (u: Unit, day: string, units: readonly Unit[]): boolean =>
  kindAt(u, day, u.parentUnitId ? units.find((p) => p.id === u.parentUnitId) : undefined) === 'stellplatz'
