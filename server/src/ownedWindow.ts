// Die Besitzzeit eines Kalenderjahres bei Kauf oder Verkauf (#1161, #1167), nur für die Kürzung bei verbilligter Vermietung
// (cheapRent.ts). Sie steht am Objekt (`Snapshot.ownership`), nie an den Mietverhältnissen: Ein leer verkauftes Haus hat
// keine, und wer den Mietbeginn auf den Kauftag setzt, bekommt dasselbe wie mit dem wirklichen Beginn.
//
// **Es wird nicht neu verteilt.** Der Anteil eines Mietverhältnisses kommt aus der unveränderten Abrechnung des Jahres. Jeder
// Empfänger dort (Mieter, Leerstand, Eigennutzung …) zählt mit dem Teil seiner Menge, der in die Besitzzeit fällt: seiner Tage,
// oder wo die Abrechnung nicht nach Tagen teilt, seines gemessenen Verbrauchs, seiner Personentage, Gerätetage, Gradtage
// (`KeyUsage`, gerechnet in calc.ts `keyUsageOf`, #1326, #1327). Das Verhältnis
// dieser Teile ist der Anteil an der ganzen Position, denn die Kosten eines Jahres mit Kauf oder Verkauf trägt der
// Vermieter für seine Besitzzeit. Bei durchgehend gleichen Mietern kürzt sich die Zeit heraus, bei jedem Schlüssel, und alle
// Anteile zusammen sind nie mehr als die Position.
import type { LandlordPart, LandlordReason } from '../../shared/types.ts'
import type { Snapshot, SnapshotCostItem, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'
import type { DayRange } from '../../shared/degreeDays.ts'
import { monthShare } from '../../shared/monthRate.ts'
import { dayAfter, dayBefore } from '../../shared/time/day.ts'
import { daysIn as daysWithin } from '../../shared/time/span.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { usageSpans } from '../../shared/unitUsage.ts'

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
const daysIn = (t: { start: string; end: string | null }, r: DayRange): number => daysWithin({ from: t.start, to: t.end }, r)

// Wofür die Position gilt: ihr Leistungszeitraum im Jahr, sonst das ganze Jahr (so auch Einzelbeträge des Messdienstes).
// Liegt er ganz außerhalb der Besitzzeit, sagt er nichts über sie, und es bleibt beim Jahr.
function coveredRange(item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange): DayRange {
  const service = cut({ from: item.serviceFrom ?? year.from, to: item.serviceTo ?? year.to }, year)
  return isEmptyWindow(cut(service, owned)) ? year : service
}

// Der Teil der Zeit eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1), gemessen mit `lengthOf`.
type Times = { start: string; end: string | null }
function timeFactor(t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange, lengthOf: (t: Times, r: DayRange) => number): number {
  const service = coveredRange(item, year, owned)
  const range = daysIn(t, service) > 0 ? service : year
  const all = lengthOf(t, range)
  return all === 0 ? 0 : lengthOf(t, cut(range, owned)) / all
}
// Nach Tagen: für den Anteil an einer Position, wo ihr Schlüssel keine Menge misst.
const tenancyFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange): number => timeFactor(t, item, year, owned, daysIn)

// Nach Monaten wie Miete und ortsübliche Miete, ein angebrochener nach seinen Kalendertagen (`monthShare`): für die Umlagen in der
// Quote. Nach Tagen gezählt (181/365 statt 6/12), kippte sie allein durch den Tag des Verkaufs (#1330).
const monthsIn = (t: Times, r: DayRange): number => {
  const days = cut({ from: t.start, to: t.end ?? r.to }, r)
  if (isEmptyWindow(days)) return 0
  const year = days.from.slice(0, 4)
  return Array.from({ length: 12 }, (_, i) => monthShare({ start: days.from, end: days.to }, `${year}-${String(i + 1).padStart(2, '0')}`)).reduce((a, m) => a + m.days / m.of, 0)
}
export const monthFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: DayRange, owned: DayRange): number => timeFactor(t, item, year, owned, monthsIn)

// Die Tage einer Wohnung mit dieser Nutzung in einer Spanne.
export const usageRanges = (u: SnapshotUnit, usage: UnitUsage, r: DayRange): DayRange[] =>
  (isEmptyWindow(r) ? [] : usageSpans(u, r.from, r.to).filter((s) => s.usage === usage).map(({ from, to }) => ({ from, to })))

// Die Tage, für die ein Mietverhältnis Kosten trägt: der erste vermietete Abschnitt seiner Wohnung im Jahr, wie `costTenancies`
// in calc.ts. Ohne einen solchen das ganze Mietverhältnis.
export function costDays(t: SnapshotTenancy, u: SnapshotUnit | undefined, year: DayRange): DayRange {
  const own = cut({ from: t.start, to: t.end ?? year.to }, year)
  const rented = u ? usageRanges(u, 'vermietet', year).map((s) => cut(s, own)).find((s) => !isEmptyWindow(s)) : undefined
  return rented ?? own
}

// Die leeren Tage: vermietet, aber ohne Mietverhältnis.
export function vacantRanges(u: SnapshotUnit, tenancies: readonly SnapshotTenancy[], year: DayRange, r: DayRange): DayRange[] {
  let free = usageRanges(u, 'vermietet', r)
  for (const t of tenancies) {
    if (t.unitId !== u.id) continue
    const own = costDays(t, u, year)
    if (isEmptyWindow(own)) continue
    free = free.flatMap((f) => [cut(f, { from: f.from, to: dayBefore(own.from) }), cut(f, { from: dayAfter(own.to), to: f.to })].filter((x) => !isEmptyWindow(x)))
  }
  return free
}

// Wer die Menge trägt; beim Personenschlüssel zählt ein Mieter mit seinen Personen, der Leerstand anders als die Eigennutzung.
export type UsedBy = SnapshotTenancy | 'vacant' | 'self' | 'outside'

// Die Menge, nach der die Abrechnung eine Position teilt, für einen Teil des Jahres (`keyUsageOf` in calc.ts).
export type KeyUsage = {
  // Zählt jeder Tag eines Empfängers gleich viel? Dann genügen seine Tage.
  byDays: boolean
  amount: (u: SnapshotUnit, ranges: readonly DayRange[], by: UsedBy) => number
  // Was die Abrechnung unter „außerhalb der Abrechnungseinheit“ führt: Tage außerhalb, dazu beim Zähler einer Wohnung mit
  // Zimmern der Teil von Zimmern, die an der Position nicht teilnehmen. Ihre leeren Tage sind Leerstand (#1368).
  outside: (r: DayRange) => number
  // Was der Hauptzähler über die Wohnungszähler hinaus misst, und sein ganzer Verbrauch im Jahr, wenn eine selbstgenutzte Wohnung ohne
  // Zähler am Rest teilhat (sonst 0)
  mainRest: (ranges: readonly DayRange[]) => number
  mainTotal: number
  measure: (r: DayRange) => number
}

export type OwnedShareInput = {
  item: SnapshotCostItem
  year: DayRange
  owned: DayRange
  units: readonly SnapshotUnit[]
  tenancies: readonly SnapshotTenancy[]
  usage: KeyUsage
  // Die Anteile laut Abrechnung in Cent: je Mietverhältnis und je Grund beim Vermieter.
  shares: ReadonlyMap<string, number>
  landlord: readonly LandlordPart[]
}

// Der Teil der Menge eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1), nur für den Anteil an der Position.
function usageFactor(t: SnapshotTenancy, item: SnapshotCostItem, input: Pick<OwnedShareInput, 'year' | 'owned' | 'units' | 'usage'>): number {
  const { year, owned, usage } = input
  if (item.key === 'amounts') return tenancyFactor(t, item, year, owned)
  const u = input.units.find((x) => x.id === t.unitId)
  const days = costDays(t, u, year)
  const service = cut(coveredRange(item, year, owned), days)
  const range = isEmptyWindow(service) ? days : service
  const all = usage.byDays || !u ? 0 : usage.amount(u, [range], t)
  if (!u || !(all > 0)) return tenancyFactor({ start: days.from, end: days.to }, item, year, owned)
  const inside = cut(range, owned)
  return isEmptyWindow(inside) ? 0 : Math.min(1, Math.max(0, usage.amount(u, [inside], t) / all))
}

export function ownedShares(input: OwnedShareInput): Map<string, number> {
  const { item, year, owned, units, tenancies, usage, shares, landlord } = input
  // Nur Einzelbeträge folgen dem Leistungszeitraum. Alle übrigen Schlüssel verteilt die Abrechnung über das ganze Jahr, auch wenn
  // die Rechnung erst nach dem Kauf beginnt; am Leistungszeitraum gemessen, zählte der Leerstand davor sonst mit (Durchsicht).
  const timed: SnapshotCostItem = item.key === 'amounts' ? item : { ...item, serviceFrom: undefined, serviceTo: undefined }
  const range = coveredRange(timed, year, owned)
  const inside = cut(range, owned)
  const whole = isEmptyWindow(inside) ? 0 : usage.measure(inside) / Math.max(1, usage.measure(range))
  const parts = tenancies.flatMap((t) => { const cents = shares.get(t.id); return cents === undefined ? [] : [{ id: t.id, cents, owned: cents * usageFactor(t, timed, input) }] })
  const sum = parts.reduce((a, p) => a + p.cents, 0)
  const sumOwned = parts.reduce((a, p) => a + p.owned, 0)
  // Reste, die keine eigene Zeit haben (Einzelbeträge, CO₂-Anteil), folgen den Mietern derselben Position.
  const average = sum === 0 ? whole : sumOwned / sum

  const affected = item.key === 'direct' ? units.filter((u) => u.id === item.directUnitId)
    : item.participantUnitIds ? units.filter((u) => item.participantUnitIds?.includes(u.id)) : units
  // `beyond`: Der Teil in der Besitzzeit darf größer sein als das Ganze. Das gilt nur für den Rest des Hauptzählers (#1380): Er ist
  // eine Differenz, und liegt der Verbrauch der Wohnungen vor allem außerhalb der Besitzzeit, misst der Hauptzähler in ihr mehr Rest
  // als im ganzen Jahr, wo ein Teil davon gegen die Wohnungszähler aufgeht. Ein negativer Rest zählt als 0 (`mainRest`). Jede andere
  // Menge wächst mit der Zeit, ihr Teil ist nie mehr als das Ganze.
  const ratioOf = (amountOf: (r: DayRange) => number, beyond = false): number => {
    const all = amountOf(range)
    return all > 0 ? (isEmptyWindow(inside) ? 0 : Math.min(beyond ? Infinity : 1, Math.max(0, amountOf(inside) / all))) : average
  }
  const sumUnits = (of: (u: SnapshotUnit) => number): number => affected.reduce((a, u) => a + of(u), 0)
  const unpaid = tenancies.filter((t) => (shares.get(t.id) ?? 0) === 0)
  const total = sum + landlord.reduce((a, p) => a + p.cents, 0)
  const selfAmount = (r: DayRange): number => sumUnits((u) => usage.amount(u, usageRanges(u, 'eigen', r), 'self'))
  // Welcher Teil des Rests am Hauptzähler Eigenanteil ist, entscheidet die Abrechnung (`selfRestShare`); hier steht er im Betrag: der
  // Eigenanteil ohne den eigenen Verbrauch (#1331). Bei teilweiser Eigennutzung steht der übrige Rest unter `mainMeterRest`.
  const selfRest = ((): number => {
    const rest = usage.mainTotal > 0 && total !== 0 ? usage.mainRest([year]) : 0
    if (!(rest > 0)) return 0
    const own = landlord.reduce((a, p) => a + (p.reason === 'selfUse' ? p.cents : 0), 0)
    return Math.min(1, Math.max(0, ((own / total) * usage.mainTotal - selfAmount(year)) / rest))
  })()
  const factorOf = (reason: LandlordReason): number => {
    switch (reason) {
      case 'selfUse': return ratioOf((r) => selfAmount(r) + (selfRest > 0 ? selfRest * usage.mainRest([r]) : 0), selfRest > 0)
      case 'outsideUnit': return ratioOf(usage.outside)
      case 'vacancy': return ratioOf((r) => sumUnits((u) => usage.amount(u, vacantRanges(u, tenancies, year, r), 'vacant')))
      case 'flatRate': case 'inclusive': case 'notAgreed': return ratioOf((r) => sumUnits((u) => unpaid.filter((t) => t.unitId === u.id)
        .reduce((a, t) => { const days = cut(costDays(t, u, year), r); return a + (isEmptyWindow(days) ? 0 : usage.amount(u, [days], t)) }, 0)))
      case 'mainMeterRest': return ratioOf((r) => usage.mainRest([r]), true)
      case 'customRest': return whole
      default: return average
    }
  }
  const totalOwned = sumOwned + landlord.reduce((a, p) => a + p.cents * factorOf(p.reason), 0)
  // Zusammen nie mehr als die Position, auch wenn sich Mietverhältnisse überschneiden (dann ist der Leerstand negativ).
  const basis = Math.abs(totalOwned) > Math.abs(sumOwned) ? totalOwned : sumOwned
  return new Map(parts.map((p) => [p.id, basis === 0 ? 0 : (p.owned * total) / basis]))
}
