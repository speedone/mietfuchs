// Die Besitzzeit eines Kalenderjahres bei Kauf oder Verkauf (#1161, #1167), nur für die Kürzung bei verbilligter Vermietung
// (cheapRent.ts). Sie steht am Objekt (`Snapshot.ownership`), nie an den Mietverhältnissen: Ein leer verkauftes Haus hat
// keine, und wer den Mietbeginn auf den Kauftag setzt, bekommt dasselbe wie mit dem wirklichen Beginn.
//
// **Es wird nicht neu verteilt.** Der Anteil eines Mietverhältnisses kommt aus der unveränderten Abrechnung des Jahres. Jeder
// Empfänger dort (Mieter, Leerstand, Eigennutzung …) zählt mit dem Teil seiner Tage, der in die Besitzzeit fällt; das
// Verhältnis dieser Teile ist der Anteil an der ganzen Position, denn die Kosten eines Jahres mit Kauf oder Verkauf trägt der
// Vermieter für seine Besitzzeit. Bei durchgehend gleichen Mietern kürzt sich die Zeit heraus, bei jedem Schlüssel, und alle
// Anteile zusammen sind nie mehr als die Position.
import type { LandlordPart, LandlordReason } from '../../shared/types.ts'
import type { Snapshot, SnapshotCostItem, SnapshotEquipment, SnapshotMeter, SnapshotReading, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'
import type { DayRange } from '../../shared/degreeDays.ts'
import { overlapDays } from '../../shared/monthRate.ts'
import { usageDays, usageSpans } from '../../shared/unitUsage.ts'

// `null`, wenn das ganze Jahr zählt; `to` vor `from` heißt: kein Tag. Ein Kauf nach dem Jahr zählt nicht: Kosten davor rechnen
// mit den erfassten Mietverhältnissen des Jahres.
export function ownedWindow(ownership: Snapshot['ownership'], year: number): DayRange | null {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`]
  const bought = ownership?.from
  const sold = ownership?.transferMonth
  const from = bought !== undefined && bought > first && bought <= last ? bought : first
  const to = sold !== undefined && sold <= `${year}-12` ? new Date(Date.parse(`${sold}-01T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : last
  return from === first && to === last ? null : { from, to }
}
export const isEmptyWindow = (w: DayRange): boolean => w.to < w.from

const cut = (a: DayRange, b: DayRange): DayRange => ({ from: a.from > b.from ? a.from : b.from, to: a.to < b.to ? a.to : b.to })
const daysIn = (t: { start: string; end: string | null }, r: DayRange): number => (r.to < r.from ? 0 : overlapDays(t.start, t.end, r.from, r.to))

// Wofür die Position gilt: ihr Leistungszeitraum im Jahr, sonst das ganze Jahr (so auch Einzelbeträge des Messdienstes).
// Liegt er ganz außerhalb der Besitzzeit, sagt er nichts über sie, und es bleibt beim Jahr.
function coveredRange(item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange): DayRange {
  const service = cut({ from: item.serviceFrom ?? year.from, to: item.serviceTo ?? year.to }, year)
  return isEmptyWindow(cut(service, owned)) ? year : service
}

// Der Teil der Tage eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1).
export function tenancyFactor(t: { start: string; end: string | null }, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange): number {
  const service = coveredRange(item, year, owned)
  const range = daysIn(t, service) > 0 ? service : year
  const all = daysIn(t, range)
  return all === 0 ? 0 : daysIn(t, cut(range, owned)) / all
}

export type OwnedShareInput = {
  item: SnapshotCostItem
  year: DayRange
  owned: DayRange
  units: readonly SnapshotUnit[]
  tenancies: readonly SnapshotTenancy[]
  equipment: readonly SnapshotEquipment[]
  meters: readonly SnapshotMeter[]
  readings: readonly SnapshotReading[]
  // Die Anteile laut Abrechnung in Cent: je Mietverhältnis und je Grund beim Vermieter.
  shares: ReadonlyMap<string, number>
  landlord: readonly LandlordPart[]
}

export function ownedShares({ item, year, owned, units, tenancies, equipment, meters, readings, shares, landlord }: OwnedShareInput): Map<string, number> {
  // Nur Einzelbeträge folgen dem Leistungszeitraum. Alle übrigen Schlüssel verteilt die Abrechnung über das ganze Jahr, auch wenn
  // die Rechnung erst nach dem Kauf beginnt; am Leistungszeitraum gemessen, zählte der Leerstand davor sonst mit (Durchsicht).
  const timed = item.key === 'amounts' ? item : {}
  const range = coveredRange(timed, year, owned)
  const inside = cut(range, owned)
  const whole = daysIn({ start: inside.from, end: inside.to }, inside) / Math.max(1, daysIn({ start: range.from, end: range.to }, range))
  const parts = tenancies.flatMap((t) => { const cents = shares.get(t.id); return cents === undefined ? [] : [{ id: t.id, cents, owned: cents * tenancyFactor(t, timed, year, owned) }] })
  const sum = parts.reduce((a, p) => a + p.cents, 0)
  const sumOwned = parts.reduce((a, p) => a + p.owned, 0)
  // Reste, die keine eigene Zeit haben (Einzelbeträge, Hauptzähler, CO₂-Anteil), folgen den Mietern derselben Position.
  const average = sum === 0 ? whole : sumOwned / sum

  const affected = item.key === 'direct' ? units.filter((u) => u.id === item.directUnitId)
    : item.participantUnitIds ? units.filter((u) => item.participantUnitIds?.includes(u.id)) : units
  const consumed = (meterId: string): number => {
    const values = readings.filter((r) => r.meterId === meterId && r.date >= `${Number(year.from.slice(0, 4)) - 1}-12-01` && r.date <= year.to).sort((a, b) => (a.date < b.date ? -1 : 1)).map((r) => r.value)
    return Math.max(0, (values[values.length - 1] ?? 0) - (values[0] ?? 0))
  }
  // Das Gewicht einer Wohnung für Leerstand, Eigennutzung und Zeit außerhalb, nach dem Schlüssel: bei
  // Zählern der Verbrauch aus erstem und letztem Stand im Jahr, bei der eigenen Heizkostenabrechnung die Fläche als Näherung.
  // Beide zählen nur, wo mehrere Wohnungen zu verschiedenen Zeiten leer stehen.
  const weight = (u: SnapshotUnit): number => {
    if (item.key === 'units' || item.key === 'persons' || item.key === 'direct') return 1
    if (item.key === 'devices') return equipment.filter((e) => e.unitId === u.id && e.kind === item.deviceKind).reduce((a, e) => a + e.quantity, 0)
    if (item.key === 'meter') return meters.filter((m) => m.unitId === u.id && m.type === item.meterType).reduce((a, m) => a + consumed(m.id), 0)
    if (item.key === 'custom') return item.customShares?.[u.id] ?? 0
    if (item.key === 'external' && item.externalBasis?.measure === 'units') return 1
    if (item.key === 'external' && item.externalBasis?.measure === 'mea') return u.mea ?? 0
    return u.areaM2 || 0
  }
  const ratio = (daysOf: (u: SnapshotUnit, r: DayRange) => number): number => {
    let all = 0
    let own = 0
    for (const u of affected) {
      all += weight(u) * daysOf(u, range)
      own += weight(u) * daysOf(u, inside)
    }
    return all > 0 ? own / all : average
  }
  const rentedDays = (u: SnapshotUnit, r: DayRange, list: readonly SnapshotTenancy[]): number => (isEmptyWindow(r) ? 0
    : usageSpans(u, r.from, r.to).filter((s) => s.usage === 'vermietet').reduce((a, s) => a + list.filter((t) => t.unitId === u.id).reduce((b, t) => b + daysIn(t, s), 0), 0))
  const factorOf = (reason: LandlordReason): number => {
    switch (reason) {
      case 'selfUse': return ratio((u, r) => usageDays(u, r.from, r.to).eigen)
      case 'outsideUnit': return ratio((u, r) => usageDays(u, r.from, r.to).ausgenommen)
      case 'vacancy': return ratio((u, r) => Math.max(0, usageDays(u, r.from, r.to).vermietet - rentedDays(u, r, tenancies)))
      case 'flatRate': case 'inclusive': case 'notAgreed': return ratio((u, r) => rentedDays(u, r, tenancies.filter((t) => (shares.get(t.id) ?? 0) === 0)))
      case 'customRest': return whole
      default: return average
    }
  }
  const total = sum + landlord.reduce((a, p) => a + p.cents, 0)
  const totalOwned = sumOwned + landlord.reduce((a, p) => a + p.cents * factorOf(p.reason), 0)
  // Zusammen nie mehr als die Position, auch wenn sich Mietverhältnisse überschneiden (dann ist der Leerstand negativ).
  const basis = Math.abs(totalOwned) > Math.abs(sumOwned) ? totalOwned : sumOwned
  return new Map(parts.map((p) => [p.id, basis === 0 ? 0 : (p.owned * total) / basis]))
}
