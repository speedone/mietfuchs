// Die Besitzzeit eines Kalenderjahres bei Kauf oder Verkauf (#1161, #1167), nur für die Kürzung bei verbilligter Vermietung
// (cheapRent.ts). Sie steht am Objekt (`Snapshot.ownership`), nie an den Mietverhältnissen: Ein leer verkauftes Haus hat
// keine, und wer den Mietbeginn auf den Kauftag setzt, bekommt dasselbe wie mit dem wirklichen Beginn.
//
// **Es wird nicht neu verteilt.** Der Anteil eines Mietverhältnisses kommt aus der unveränderten Abrechnung des Jahres. Jeder
// Empfänger dort (Mieter, Leerstand, Eigennutzung …) zählt mit dem Teil seiner Menge, der in die Besitzzeit fällt: seiner Tage,
// oder wo die Abrechnung nicht nach Tagen teilt, seines gemessenen Verbrauchs, seiner Personentage, Gerätetage, Gradtage
// (`KeyUsage`, gerechnet in calc.ts `keyUsageOf`, #1326, #1327). Auch der Rest einer Zeit, in der keine Einheit der Position
// mitrechnet, hat seine Tage (#1406). Das Verhältnis
// dieser Teile ist der Anteil an der ganzen Position, denn die Kosten eines Jahres mit Kauf oder Verkauf trägt der
// Vermieter für seine Besitzzeit. Bei durchgehend gleichen Mietern kürzt sich die Zeit heraus, bei jedem Schlüssel, und alle
// Anteile zusammen sind nie mehr als die Position.
import type { LandlordPart, LandlordReason } from '../../shared/types.ts'
import type { Snapshot, SnapshotCostItem, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'
import { tenancySpan } from '../../shared/monthRate.ts'
import { dayBefore } from '../../shared/time/day.ts'
import { measure } from '../../shared/time/measure.ts'
import { firstDay } from '../../shared/time/month.ts'
import { clip, cut, daysIn as daysWithin, minus, union, type Span } from '../../shared/time/span.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { usageSpans } from '../../shared/unitUsage.ts'

// `null`, wenn das ganze Jahr zählt; `to` vor `from` heißt: kein Tag. Ein Kauf nach dem Jahr zählt nicht: Kosten davor rechnen
// mit den erfassten Mietverhältnissen des Jahres.
export function ownedWindow(ownership: Snapshot['ownership'], year: number): Span | null {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`]
  const bought = ownership?.from
  const sold = ownership?.transferMonth
  const from = bought !== undefined && bought > first && bought <= last ? bought : first
  const to = sold !== undefined && sold <= `${year}-12` ? dayBefore(firstDay(sold)) : last
  return from === first && to === last ? null : { from, to }
}
export const isEmptyWindow = (w: Span): boolean => w.to < w.from

const daysIn = (t: { start: string; end: string | null }, r: Span | null): number => (r === null ? 0 : daysWithin(tenancySpan(t), r))
// Die Tage eines Mietverhältnisses in einer Spanne, für Monate und Kostentage. Ein fehlendes Ende ist offen, ein leeres ('')
// ebenso: dieselbe Lesart wie in der Abrechnung (`tenancySpan`). Im Betrieb kommt '' nicht bis hierher, readableDays.ts macht
// daraus beim Lesen „läuft“.
const clipped = (t: { start: string; end: string | null }, r: Span): Span | null => clip(tenancySpan(t), r)

// Wofür die Position gilt: ihr Leistungszeitraum im Jahr, sonst das ganze Jahr (so auch Einzelbeträge des Messdienstes).
// Liegt er ganz außerhalb der Besitzzeit, sagt er nichts über sie, und es bleibt beim Jahr.
function coveredRange(item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): Span {
  const service = cut({ from: item.serviceFrom ?? year.from, to: item.serviceTo ?? year.to }, year)
  return service === null || cut(service, owned) === null ? year : service
}

// Der Teil der Zeit eines Mietverhältnisses, der in die Besitzzeit fällt (0 bis 1), gemessen mit `lengthOf`.
type Times = { start: string; end: string | null }
function timeFactor(t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span, lengthOf: (t: Times, r: Span | null) => number): number {
  const service = coveredRange(item, year, owned)
  const range = daysIn(t, service) > 0 ? service : year
  const all = lengthOf(t, range)
  return all === 0 ? 0 : lengthOf(t, cut(range, owned)) / all
}
// Nach Tagen: für den Anteil an einer Position, wo ihr Schlüssel keine Menge misst.
const tenancyFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): number => timeFactor(t, item, year, owned, daysIn)

// Nach Monaten wie Miete und ortsübliche Miete, ein angebrochener nach seinen Kalendertagen (`monthShare`): für die Umlagen in der
// Quote. Nach Tagen gezählt (181/365 statt 6/12), kippte sie allein durch den Tag des Verkaufs (#1330).
const monthsIn = (t: Times, r: Span | null): number => (r === null ? 0 : measure('monthShares', clipped(t, r)))
export const monthFactor = (t: Times, item: Pick<SnapshotCostItem, 'serviceFrom' | 'serviceTo'>, year: Span, owned: Span): number => timeFactor(t, item, year, owned, monthsIn)

// Die Tage einer Wohnung mit dieser Nutzung in einer Spanne.
export const usageRanges = (u: SnapshotUnit, usage: UnitUsage, r: Span): Span[] =>
  (isEmptyWindow(r) ? [] : usageSpans(u, r.from, r.to).filter((s) => s.usage === usage).map(({ from, to }) => ({ from, to })))

// **Die Kostentage eines Mietverhältnisses, eine Regel für Abrechnung und Besitzzeit** (#259, #1390): der erste vermietete
// Abschnitt seiner Wohnung in seiner Zeit. Spätere vermietete Abschnitte bleiben beim Vermieter. **Ohne einen vermieteten
// Tag trägt es keine Kosten** (`null`): Ein Mietverhältnis in einer selbstgenutzten oder ausgenommenen Wohnung bekam nie
// einen Kostenanteil. `rented`: die vermieteten Abschnitte der Wohnung, aufsteigend; `own`: die Tage des Mietverhältnisses.
export const costSpan = (rented: readonly Span[], own: Span | null): Span | null => (own === null ? null : rented.flatMap((s) => cut(s, own) ?? [])[0] ?? null)

// Die Kostentage im Jahr für die Besitzzeit, über `costSpan` wie `costTenancies` in calc.ts. Ohne die Wohnung (gelöscht) das
// ganze Mietverhältnis.
export function costDays(t: SnapshotTenancy, u: SnapshotUnit | undefined, year: Span): Span | null {
  const own = clipped(t, year)
  return u ? costSpan(usageRanges(u, 'vermietet', year), own) : own
}

// Die leeren Tage: vermietet, aber ohne Mietverhältnis.
export function vacantRanges(u: SnapshotUnit, tenancies: readonly SnapshotTenancy[], year: Span, r: Span): Span[] {
  let free = usageRanges(u, 'vermietet', r)
  for (const t of tenancies) {
    if (t.unitId !== u.id) continue
    const own = costDays(t, u, year)
    if (own === null) continue
    free = [...minus(union(free), own)]
  }
  return free
}

// Wer die Menge trägt; beim Personenschlüssel zählt ein Mieter mit seinen Personen, der Leerstand anders als die Eigennutzung.
export type UsedBy = SnapshotTenancy | 'vacant' | 'self' | 'outside'

// Die Menge, nach der die Abrechnung eine Position teilt, für einen Teil des Jahres (`keyUsageOf` in calc.ts).
export type KeyUsage = {
  // Zählt jeder Tag eines Empfängers gleich viel? Dann genügen seine Tage.
  byDays: boolean
  amount: (u: SnapshotUnit, ranges: readonly Span[], by: UsedBy) => number
  // Was die Abrechnung unter „außerhalb der Abrechnungseinheit“ führt: Tage außerhalb, dazu beim Zähler einer Wohnung mit
  // Zimmern der Teil von Zimmern, die an der Position nicht teilnehmen. Ihre leeren Tage sind Leerstand (#1368).
  outside: (r: Span) => number
  // Die Zeit, in der die Abrechnung nichts verteilt, weil keine Einheit der Position in der Basis ist oder keine davon beim
  // Schlüssel etwas wiegt: Ihr Teil steht in der Abrechnung als Rest unter „Leerstand“ (#1406)
  unassigned: (r: Span) => number
  // Dasselbe für einen Abschnitt, den die Abrechnung „ohne Geräte“ nennt (Schlüssel nach Geräten).
  noDevices: (r: Span) => number
  // Was der Hauptzähler über die Wohnungszähler hinaus misst, und sein ganzer Verbrauch im Jahr, wenn eine selbstgenutzte Wohnung ohne
  // Zähler am Rest teilhat (sonst 0)
  mainRest: (ranges: readonly Span[]) => number
  mainTotal: number
  measure: (r: Span) => number
}

export type OwnedShareInput = {
  item: SnapshotCostItem
  year: Span
  owned: Span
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
  // Kein Tag im Jahr: nichts in der Besitzzeit
  if (days === null) return 0
  const range = cut(coveredRange(item, year, owned), days) ?? days
  const all = usage.byDays || !u ? 0 : usage.amount(u, [range], t)
  if (!u || !(all > 0)) return tenancyFactor({ start: days.from, end: days.to }, item, year, owned)
  const inside = cut(range, owned)
  return inside === null ? 0 : Math.min(1, Math.max(0, usage.amount(u, [inside], t) / all))
}

export function ownedShares(input: OwnedShareInput): Map<string, number> {
  const { item, year, owned, units, tenancies, usage, shares, landlord } = input
  // Nur Einzelbeträge folgen dem Leistungszeitraum. Alle übrigen Schlüssel verteilt die Abrechnung über das ganze Jahr, auch wenn
  // die Rechnung erst nach dem Kauf beginnt; am Leistungszeitraum gemessen, zählte der Leerstand davor sonst mit (Durchsicht).
  const timed: SnapshotCostItem = item.key === 'amounts' ? item : { ...item, serviceFrom: undefined, serviceTo: undefined }
  const range = coveredRange(timed, year, owned)
  const inside = cut(range, owned)
  const whole = inside === null ? 0 : usage.measure(inside) / Math.max(1, usage.measure(range))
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
  const ratioOf = (amountOf: (r: Span) => number, beyond = false): number => {
    const all = amountOf(range)
    return all > 0 ? (inside === null ? 0 : Math.min(beyond ? Infinity : 1, Math.max(0, amountOf(inside) / all))) : average
  }
  const sumUnits = (of: (u: SnapshotUnit) => number): number => affected.reduce((a, u) => a + of(u), 0)
  const unpaid = tenancies.filter((t) => (shares.get(t.id) ?? 0) === 0)
  const total = sum + landlord.reduce((a, p) => a + p.cents, 0)
  const selfAmount = (r: Span): number => sumUnits((u) => usage.amount(u, usageRanges(u, 'eigen', r), 'self'))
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
      // „Leerstand“ ist in der Abrechnung der Rest beim Vermieter: die leeren Tage und die Zeit ganz ohne Basis.
      case 'vacancy': return ratioOf((r) => sumUnits((u) => usage.amount(u, vacantRanges(u, tenancies, year, r), 'vacant')) + usage.unassigned(r))
      case 'flatRate': case 'inclusive': case 'notAgreed': return ratioOf((r) => sumUnits((u) => unpaid.filter((t) => t.unitId === u.id)
        .reduce((a, t) => { const own = costDays(t, u, year); const days = own === null ? null : cut(own, r); return a + (days === null ? 0 : usage.amount(u, [days], t)) }, 0)))
      // „Ohne Geräte“: ein Abschnitt, in dem keine Einheit der Basis ein Gerät hat; er zählt mit seiner eigenen Zeit (#1406).
      case 'noDevices': return ratioOf(usage.noDevices)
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
