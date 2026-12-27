// Die Belegung (Schritt 8 des Umbaus, #1345): **wer eine Einheit an welchem Tag hält**, unabhängig vom Schlüssel einer
// Position und von Personenzahlen. Je Bereich einmal gerechnet (Abrechnungszeitraum, Heizperiode nach Weg b, Kalenderjahr
// der Besitzzeit); dieselben Einheiten haben in zwei Bereichen zwei Belegungen.
//
// **Die Regel** (wie `costTenancies` und der Leerstand beim Personenschlüssel seit #259, #1390):
// - Ein Mietverhältnis hält seine Einheit nur in seinen **Kostentagen**: dem ersten vermieteten Abschnitt der Einheit in
//   seiner Zeit (`costSpan`). Spätere vermietete Abschnitte und Tage, an denen die Einheit nicht vermietet ist, hält es
//   nicht; es steht dort nur daneben (`besideOf`).
// - Jeder andere Tag gehört nach der Nutzung der Einheit an dem Tag: vermietet ohne Halter ist **Leerstand** (`vacant`),
//   selbstgenutzt `self`, ausgenommen `outside`. Ein Mietverhältnis daneben ändert daran nichts.
// - Überschneiden sich zwei Mietverhältnisse, halten an den gemeinsamen Kostentagen beide. Die Tage der Halter zusammen
//   liegen dann über den Tagen der Einheit; das ist ein erlaubter Fehler der Eingabe, gemeldet über `overlaps`.
//
// **Nicht hier:** wer bei welchem Schlüssel trägt (ein Halter ist noch kein Träger), Mengen, „bewohnt“ und „Wohnung“
// (brauchen Personenzahlen), der Bericht „Leerstand und Mietausfall“ (shared/occupancy.ts fragt, ob Miete entgeht, und
// liest ein Mietverhältnis vor der Nutzung).
//
import { clip, cut, days as spanDays, minus, union, type Span, type Spans } from '../../../shared/time/span.ts'
import { tenancySpan } from '../../../shared/monthRate.ts'
import { commonPeriod, tenancyOverlaps } from '../../../shared/tenancyOverlap.ts'
import { usageSpans, type UsageSpan, type UsageUnit } from '../../../shared/unitUsage.ts'
import type { UnitUsage } from '../../../shared/types.ts'

export type OccupancyUnit = UsageUnit & { id: string }
export type OccupancyTenancy = { id: string, unitId: string, start: string, end: string | null }
export type OccupancyScope<T extends OccupancyTenancy = OccupancyTenancy> = { period: Span, units: readonly OccupancyUnit[], tenancies: readonly T[] }

// Ein Mietverhältnis in seiner Einheit, soweit es im Bereich einen Tag hat.
export type Stay<T extends OccupancyTenancy = OccupancyTenancy> = {
  readonly tenancy: T
  // Seine Tage im Bereich. Ein leeres Ende ('' aus einem alten Bestand) heißt offen, wie überall in der Abrechnung.
  readonly own: Span
  // Seine Kostentage; `null`, wenn die Einheit in seiner Zeit an keinem Tag vermietet ist.
  readonly cost: Span | null
  // Seine Tage in vermieteter Zeit der Einheit, über alle Abschnitte; mehr als die Kostentage nur, wenn es über einen
  // Wechsel der Nutzung hinweg in einen späteren vermieteten Abschnitt reicht.
  readonly rentedDays: number
}

// Zwei Mietverhältnisse derselben Einheit mit gemeinsamen Tagen im Bereich, das früher eingezogene zuerst. `from`/`to`: ihre
// gemeinsame Zeit, auch über den Bereich hinaus (`to: null`: beide laufen noch); `span`: der Teil davon im Bereich.
export type Overlap<T extends OccupancyTenancy = OccupancyTenancy> = { readonly first: T, readonly second: T, readonly from: string, readonly to: string | null, readonly span: Span }

export type UnitOccupancy<T extends OccupancyTenancy = OccupancyTenancy> = {
  readonly unitId: string
  // Lückenlose Abschnitte gleicher Nutzung im Bereich (shared/unitUsage.ts).
  readonly usage: readonly UsageSpan[]
  // In der Reihenfolge des Bestands.
  readonly stays: readonly Stay<T>[]
  // Vermietete Tage, an denen kein Mietverhältnis Kosten trägt.
  readonly vacant: Spans
  readonly self: Spans
  readonly outside: Spans
  // Überschneidungen (shared/tenancyOverlap.ts, dieselbe Regel wie beim Speichern). Gefragt wird die ganze Zeit der
  // Mietverhältnisse, nicht nur ihre Kostentage.
  readonly overlaps: readonly Overlap<T>[]
}

export type Occupancy<T extends OccupancyTenancy = OccupancyTenancy> = {
  readonly byUnit: ReadonlyMap<string, UnitOccupancy<T>>
  // Alle Aufenthalte in der Reihenfolge der Mietverhältnisse im Bestand, über alle Einheiten.
  readonly stays: readonly Stay<T>[]
  // Alle Überschneidungen, über alle Einheiten nach dem Einzug des früheren Mietverhältnisses geordnet (bei gleichem Tag
  // nach Kennung): die Reihenfolge, in der die Abrechnung sie meldet.
  readonly overlaps: readonly Overlap<T>[]
}

export type Holder =
  | { readonly kind: 'tenancy', readonly tenancyId: string }
  | { readonly kind: 'vacant' }
  | { readonly kind: 'self' }
  | { readonly kind: 'outside' }

// **Die Kostentage eines Mietverhältnisses, eine Regel für Abrechnung und Besitzzeit** (#259, #1390): der erste vermietete
// Abschnitt seiner Wohnung in seiner Zeit. Spätere vermietete Abschnitte bleiben beim Vermieter. **Ohne einen vermieteten
// Tag trägt es keine Kosten** (`null`): Ein Mietverhältnis in einer selbstgenutzten oder ausgenommenen Wohnung bekam nie
// einen Kostenanteil. `rented`: die vermieteten Abschnitte der Wohnung, aufsteigend; `own`: die Tage des Mietverhältnisses.
export const costSpan = (rented: readonly Span[], own: Span | null): Span | null => (own === null ? null : rented.flatMap((s) => cut(s, own) ?? [])[0] ?? null)

const spansOf = (usage: readonly UsageSpan[], kind: UnitUsage): Spans => union(usage.filter((s) => s.usage === kind))

// Die Nutzung je Einheit im Bereich: der erste Teil der Belegung, für sich fragbar. Die Abrechnung baut daraus ihre
// Einheiten, bevor sie die Mietverhältnisse liest, und reicht das Ergebnis an `occupancyOf` weiter.
// Tragen zwei Einheiten dieselbe Kennung (krummer Bestand), gilt die spätere, wie überall, wo nach Kennung nachgeschlagen wird.
export type UsageByUnit = ReadonlyMap<string, readonly UsageSpan[]>
export const usageOf = (period: Span, units: readonly OccupancyUnit[]): UsageByUnit => new Map(units.map((u) => [u.id, usageSpans(u, period.from, period.to)]))

export function occupancyOf<T extends OccupancyTenancy>(scope: OccupancyScope<T>, usage: UsageByUnit = usageOf(scope.period, scope.units)): Occupancy<T> {
  const { period } = scope
  const rentedIn = new Map([...usage].map(([unitId, spans]) => [unitId, spans.filter((s) => s.usage === 'vermietet')]))
  // Jedes Mietverhältnis in der Reihenfolge des Bestands; gelesen wird seine Zeit auch, wenn es seine Einheit nicht gibt.
  const stays: (Stay<T> & { unitId: string })[] = []
  for (const t of scope.tenancies) {
    const own = clip(tenancySpan(t), period)
    const rented = rentedIn.get(t.unitId)
    if (own === null || rented === undefined) continue
    stays.push({ unitId: t.unitId, tenancy: t, own, cost: costSpan(rented, own), rentedDays: rented.reduce((a, s) => a + commonDays(s, own), 0) })
  }
  const overlaps = tenancyOverlaps(stays.map((s) => s.tenancy)).flatMap((o): Overlap<T>[] => {
    const inside = commonPeriod({ start: o.from, end: o.to }, { start: period.from, end: period.to })
    // Das Ende im Bereich ist nie offen, weil der Bereich eines hat; `?? period.to` sagt das nur dem Übersetzer.
    return inside ? [{ first: o.first, second: o.second, from: o.from, to: o.to, span: { from: inside.from, to: inside.to ?? period.to } }] : []
  })
  const byUnit = new Map<string, UnitOccupancy<T>>()
  for (const [unitId, spans] of usage) {
    const mine = stays.filter((s) => s.unitId === unitId)
    byUnit.set(unitId, {
      unitId, usage: spans, stays: mine, overlaps: overlaps.filter((o) => o.first.unitId === unitId),
      vacant: minus(union(rentedIn.get(unitId) ?? []), union(mine.flatMap((s) => s.cost ?? []))),
      self: spansOf(spans, 'eigen'),
      outside: spansOf(spans, 'ausgenommen'),
    })
  }
  return { byUnit, stays, overlaps }
}
const commonDays = (a: Span, b: Span): number => { const c = cut(a, b); return c === null ? 0 : spanDays(c) }

// Die Halter einer Einheit mit ihren Tagen. Ohne Überschneidung ergeben sie zusammen genau die Tage des Bereichs, jeder
// Tag einmal; mit Überschneidung zählen die gemeinsamen Kostentage bei jedem der Mietverhältnisse.
export function holdersOf(o: UnitOccupancy): { holder: Holder, spans: Spans }[] {
  return [
    ...o.stays.flatMap((s) => (s.cost ? [{ holder: { kind: 'tenancy' as const, tenancyId: s.tenancy.id }, spans: union([s.cost]) }] : [])),
    { holder: { kind: 'vacant' as const }, spans: o.vacant },
    { holder: { kind: 'self' as const }, spans: o.self },
    { holder: { kind: 'outside' as const }, spans: o.outside },
  ].filter((h) => h.spans.length > 0)
}

// Tage einer Liste von Spannen, auf Wunsch nur die in `within`.
export const daysOf = (spans: Spans, within?: Span): number =>
  spans.reduce((a, s) => a + (within ? commonDays(s, within) : spanDays(s)), 0)

// Die Tage, an denen mindestens ein Mietverhältnis die Einheit hält (Überschneidungen einmal gezählt).
export const heldDays = (o: UnitOccupancy): number => daysOf(union(o.stays.flatMap((s) => s.cost ?? [])))

// Die Tage, an denen in der Einheit jemand wohnt: Eigennutzung und die ganze Zeit ihrer Mietverhältnisse, jeder Tag einmal.
// **Gefragt ist, wer wohnt, nicht wer hält** (#1408): Ein Mieter verbraucht Wasser, ob sein Mietverhältnis für den Tag einen
// Kostenanteil bekommt oder nicht. Daran misst sich, wie viele Tage ein Zähler der Einheit abdecken muss.
export const livedSpans = (o: UnitOccupancy): Spans => union([...o.self, ...tenantSpans(o)])
// Die Tage, an denen ein Mietverhältnis in der Einheit besteht, mit oder ohne Kostenanteil, jeder Tag einmal.
export const tenantSpans = (o: UnitOccupancy): Spans => union(o.stays.map((s) => s.own))

// Die Tage, an denen ein Mietverhältnis in der Einheit besteht, ohne sie zu halten: in einer Zeit ohne Vermietung oder in
// einem späteren vermieteten Abschnitt. An diesen Tagen hält die Einheit `vacant`, `self` oder `outside`.
export const besideOf = (s: Stay): Spans => minus(s.own, s.cost)

// Wie weit ein Mietverhältnis über seine Kostentage hinausreicht (Hinweis `usage.tenancy-conflict`): `notRented` Tage in
// einer Zeit ohne Vermietung, `later` Tage in einem späteren vermieteten Abschnitt. Beides 0: kein Konflikt.
export const conflictOf = (s: Stay): { notRented: number, later: number } => ({
  notRented: spanDays(s.own) - s.rentedDays,
  later: s.rentedDays - (s.cost ? spanDays(s.cost) : 0),
})
