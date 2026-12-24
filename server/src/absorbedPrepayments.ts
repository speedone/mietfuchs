// Welche offenen Vorauszahlungen eine abgeschlossene Abrechnung in ihren Saldo genommen hat (#790, abschließende
// Durchsicht S1). Rechnet sie je Mietverhältnis weniger an als vereinbart („Gezahlte ansetzen“, die Jahreskorrektur),
// fordert der Brief den Rest mit der Nachzahlung; die Tilgung ohne Bestimmung (rentAllocation.ts, `AbsorbedPrepayment`)
// füllt diese Monatsteile dann nur bis zur Anrechnung. `snapshotFor` setzt das Ergebnis an jedes Mietverhältnis, so lesen
// Mietkonto, Steuer, Abrechnung, nachgezahlte Vorauszahlungen und Kontoauszug dieselbe Tilgung.
//
// Hier steht auch `creditedByTenancy` (ledgerStatements.ts reicht es weiter): Diese Datei importiert nichts aus
// snapshot.ts, damit snapshot.ts sie ohne Kreis lesen kann.
import { dayOfStamp } from '../../shared/today.ts'
import { periodMonths, periodOfKey } from '../../shared/period.ts'
import { separateOwner, servesUnit, type PlantWay } from '../../shared/heatingPeriod.ts'
import { monthSollOf } from '../../shared/monthRate.ts'
import type { PeriodKey, PeriodRules, Unit } from '../../shared/types.ts'
import { openFrozen } from './frozenStand.ts'
import { standExtract } from './db/standText.ts'
import type { AbsorbedPrepayment, AllocationTenancy } from './rentAllocation.ts'

// Die Anrechnung je Mietverhältnis aus einem Archivstück. Ein Archivstück ist ungetypt (eine frühere Version hat es
// geschrieben); gelesen wird nur, was eine Zahl ist. `heating`: nur die Mieterabrechnungen der Heizkostenabrechnung,
// sonst nur die übrigen.
export function creditedByTenancy(settlement: unknown, heating: boolean): Map<string, number> {
  const out = new Map<string, number>()
  const stand = openFrozen(settlement)
  if (stand === null) return out
  const statements: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(statements)) return out
  for (const st of statements) {
    if (st === null || typeof st !== 'object') continue
    const id: unknown = Reflect.get(st, 'tenancyId')
    const cents: unknown = Reflect.get(st, 'prepaymentCents')
    const isHeating = Reflect.get(st, 'scope') === 'heating'
    if (typeof id !== 'string' || typeof cents !== 'number' || isHeating !== heating) continue
    out.set(id, (out.get(id) ?? 0) + cents)
  }
  return out
}

// Je Abschluss des Bestands einmal gezogen, für beide Arten zugleich (#1084, db/standText.ts): Die Steuer aller Objekte
// und die offenen Posten fragen jeden Abschluss mehrfach, auch über das Mietkonto (ledgerStatements.ts).
const creditedPair = standExtract((stand) => ({ object: creditedByTenancy(stand, false), heating: creditedByTenancy(stand, true) }))
export const creditedOf = (entry: object, heating: boolean): ReadonlyMap<string, number> => {
  const pair = creditedPair(entry)
  return heating ? pair.heating : pair.object
}

type Part = AbsorbedPrepayment['parts'][number]

// Ein Abschluss, dessen Tag sich nicht lesen lässt, obwohl er Vorauszahlungen in seinen Saldo genommen hat (Durchsicht
// von 0e56d579, S1). `closedAt` ist NOT NULL und wird beim Abschließen gesetzt; ein anderer Wert kommt nur von außen
// (Datei von Hand geändert). Ohne Tag fehlte der Stichtag, und still darauf zu verzichten hieße, dass eine Zahlung ohne
// Monat die Vorauszahlungen im Brief ein zweites Mal tilgt. Deshalb wie `TenancyStartMissing` (snapshot.ts) ein Satz
// statt einer Rechnung. Gemeldet wird nur, wo die Regel greift: ohne lesbaren Stand oder ohne Unterdeckung ändert der Tag
// nichts.
export class ClosedAtUnreadable extends Error {
  status = 409 as const
}

// Je Mietverhältnis die Abrechnungen, die weniger angerechnet haben als vereinbart. Ein Abschluss ohne lesbaren Stand
// (`settlement` fehlt, etwa in einem von Hand gebauten Bestand) nimmt nichts.
//
// Maßgeblich ist der Tag von `closedAt` (Durchsicht von e91a2ef6, M1), nicht der Versand: `closedAt` trägt jeder Abschluss
// (Spalte NOT NULL, beim Abschließen gesetzt), `sentAt` fehlt, bis der Vermieter den Versand einträgt, und lässt sich
// danach ändern. Mit dem Abschluss steht die Anrechnung fest; was bis zu diesem Tag gezahlt ist, hat getilgt, solange die
// Forderung noch bestand. Wie settlementClaims.ts (`closedOn`) der Tag in UTC.
export function absorbedPrepaymentsOf(input: {
  tenancies: readonly (AllocationTenancy & { id: string; unitId: string })[]
  units: readonly (Pick<Unit, 'id' | 'noConnection'> & { parentUnitId?: string | null })[]
  plants: readonly (PlantWay & { id: string; units: readonly { unitId: string }[] | null })[]
  rules: PeriodRules
  closed: readonly { period: PeriodKey; closedAt: string }[]
  closedHeating: readonly { plantId: string; period: PeriodKey; closedAt: string }[]
}): Map<string, AbsorbedPrepayment[]> {
  const out = new Map<string, AbsorbedPrepayment[]>()
  const unitById = new Map(input.units.map((u) => [u.id, u]))
  // Alle Anlagen, die die Wohnung versorgen (nach einem Kesseltausch mehrere, Durchsicht von e91a2ef6, K1).
  const plantsOf = (unitId: string) => {
    const unit = unitById.get(unitId)
    return unit ? input.plants.filter((p) => servesUnit(p, unit)) : []
  }
  // `after` erst gefragt, wenn die Abrechnung weniger angerechnet hat als vereinbart.
  const add = (t: (typeof input.tenancies)[number], credited: number, after: () => string, parts: Omit<Part, 'sollCents'>[]): void => {
    const withSoll = parts.map((x): Part => ({ ...x, sollCents: Math.max(0, monthSollOf(t, x.month, x.component)) }))
    const agreed = withSoll.reduce((sum, x) => sum + x.sollCents, 0)
    if (credited >= agreed) return
    out.set(t.id, [...(out.get(t.id) ?? []), { parts: withSoll, creditedCents: Math.max(0, credited), after: after() }])
  }
  for (const c of input.closed) {
    const p = periodOfKey(input.rules, c.period)
    if (p === null) continue
    const after = () => closingDay(c.closedAt, `Die abgeschlossene Abrechnung ${dayText(p.from)} bis ${dayText(p.to)}`)
    const credited = creditedOf(c, false)
    for (const t of input.tenancies) {
      const cents = credited.get(t.id)
      if (cents === undefined) continue
      // Die Heizvorauszahlung eines Monats rechnet die Abrechnung des Objekts an, solange keine Anlage der Wohnung ihn
      // getrennt abrechnet.
      const plants = plantsOf(t.unitId)
      const parts = periodMonths(p).flatMap((month): Omit<Part, 'sollCents'>[] => [
        { month, component: 'prepayment' },
        ...(plants.every((plant) => separateOwner(plant, input.rules, month) === null) ? [{ month, component: 'heatingPrepayment' } as const] : []),
      ])
      add(t, cents, after, parts)
    }
  }
  for (const c of input.closedHeating) {
    // Die Anlage dieser Heizkostenabrechnung, nicht die erste, die die Wohnung versorgt.
    const plant = input.plants.find((x) => x.id === c.plantId)
    if (plant === undefined) continue
    const after = () => closingDay(c.closedAt, `Die abgeschlossene Heizkostenabrechnung der Heizperiode ab ${monthText(String(c.period))}`)
    const credited = creditedOf(c, true)
    for (const t of input.tenancies) {
      const cents = credited.get(t.id)
      if (cents === undefined || !plantsOf(t.unitId).includes(plant)) continue
      const parts = monthsOfHeating(plant, input.rules, c.period).map((month) => ({ month, component: 'heatingPrepayment' as const }))
      add(t, cents, after, parts)
    }
  }
  return out
}

// Der Tag des Abschlusses ('JJJJ-MM-TT') nach der Ortszeit aus `closedAt` (ISO-Zeitpunkt in UTC). Lässt sich daraus kein Kalendertag
// bilden, `ClosedAtUnreadable` mit dem Abschluss im Satz.
function closingDay(closedAt: unknown, what: string): string {
  const day = typeof closedAt === 'string' ? dayOfStamp(closedAt) : ''
  const [y, m, d] = day.split('-').map(Number)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(day) && y !== undefined && m !== undefined && d !== undefined ? new Date(Date.UTC(y, m - 1, d)) : null
  if (date !== null && date.toISOString().slice(0, 10) === day) return day
  throw new ClosedAtUnreadable(
    `${what} trägt keinen lesbaren Tag des Abschlusses. Ohne ihn lässt sich nicht sagen, welche Zahlungen die ` +
      'Vorauszahlungen im Saldo dieser Abrechnung noch tilgen. Öffnen Sie die Abrechnung wieder und schließen Sie sie erneut ' +
      'ab; bis dahin lässt sich für dieses Objekt nichts berechnen.',
  )
}

const dayText = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`
const monthText = (month: string): string => `${month.slice(5, 7)}/${month.slice(0, 4)}`

// Die Monate einer getrennt abgerechneten Heizperiode: die, deren Heizvorauszahlung sie nach `separateOwner` anrechnet.
function monthsOfHeating(plant: PlantWay, rules: PeriodRules, key: PeriodKey): string[] {
  const from = new Date(`${String(key)}-01T00:00:00Z`)
  if (Number.isNaN(from.getTime())) return []
  const out: string[] = []
  for (let i = 0; i < 24; i++) {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1))
    const month = d.toISOString().slice(0, 7)
    if (separateOwner(plant, rules, month)?.key === key) out.push(month)
    else if (out.length > 0) break
  }
  return out
}
