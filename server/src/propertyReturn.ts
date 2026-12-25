// Rendite und Geldfluss eines Objekts (#1148, Schritt 1): je Kalenderjahr die vereinbarte Kaltmiete und der Kaufpreis, auf den sie
// sich bezieht. Geteilt und über Objekte addiert wird in shared/propertyReturn.ts.
//
// **Keine zweite Auslegung der Miete**: Jeder Monat kommt aus `monthSollWithVat`, derselben Stelle wie im Mietkonto (Kaltmiete und
// Stellplatz als eigener Posten), hier ohne die Umsatzsteuer darin. Vereinbart, nicht gezahlt.
//
// **Nur die Besitzzeit, nie hochgerechnet**: Vor dem Übergang beim Kauf zählt nichts (der Monat nach Tagen), ab dem Monat, in dem die
// Miete dem Erwerber gebührt (`rentTransferFrom`, #1161), ebenso. Das Jahr nennt seinen Teil.
//
// **Welcher Kaufpreis**: ohne Eigennutzung der ganze, sonst der des vermieteten Teils. Der gilt für eine Aufteilung; wechselt sie im Jahr
// oder war sie früher anders als zuletzt, gibt es keinen passenden, und statt einer falschen Rendite steht der Grund da.
//
// **Leerstand ist eine Null, eine fehlende Angabe nicht**: Ein Jahr vor dem ersten Mietverhältnis zählt nur als Leerstand mit 0 €, wenn
// darin eine Zahlung oder Kostenposition erfasst ist. Wer 2005 gekauft hat und seit 2022 mit Mietfuchs arbeitet, hatte davor Mieter.
// Ohne Erfassung steht der Grund da, und das Objekt zählt in der Summe weder mit Miete noch mit Kaufpreis (`noTenancy`). Ebenso,
// solange ein Mietverhältnis läuft, dessen Kaltmiete nicht erfasst ist (`noRent`).
import type { Property } from '../../shared/types.ts'
import type { NetGap, OwnCosts, PropertyReturn, PropertyReturnYear } from '../../shared/propertyReturn.ts'
import { monthShare, monthSollWithVat, vatMonthOf } from '../../shared/monthRate.ts'
import { daysIn } from '../../shared/time/span.ts'
import { kindAt } from '../../shared/unitKind.ts'
import { usageAt, usageChangesOf, usageDays } from '../../shared/unitUsage.ts'
import { compareText } from './apportion.ts'
import { isEmptyWindow, ownedWindow } from './ownedWindow.ts'
import type { Snapshot, SnapshotTenancy, SnapshotUnit } from './snapshot.ts'
import { PLAUSIBLE_FROM } from './surplusYears.ts'

export type PropertyReturnInput = {
  property: Pick<Property, 'id' | 'name'> & Partial<Pick<Property, 'purchasePriceCents' | 'purchaseCostsCents' | 'rentedPurchasePriceCents' | 'archivedOn'>>
  // Der Schnappschuss des laufenden Jahres: Seine Mietverhältnisse tragen Staffeln und Steuer aller Jahre
  snapshot: Pick<Snapshot, 'units' | 'tenancies' | 'ownership'>
  today: string
  // Je Jahr mit einer Erfassung die nicht umgelegten Kosten aus `cashFlowOf`; `null`, wenn die Steuer des Jahres nicht rechnet
  ownCosts: ReadonlyMap<number, OwnCosts | null>
}

const monthsOf = (year: number): string[] => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)

function rentOfMonth(t: SnapshotTenancy, month: string): number {
  if (t.rentTransferFrom !== undefined && compareText(month, t.rentTransferFrom) >= 0) return 0
  const { gross, vat } = monthSollWithVat(t, month, vatMonthOf(t, month))
  return gross.baseRent + gross.parkingRent - vat.baseRent - vat.parkingRent
}

// Ist bis zu diesem Tag eine Kaltmiete erfasst, auch eine von 0 €?
const hasRentBy = (t: SnapshotTenancy, day: string): boolean => [...(t.baseRents ?? []), ...(t.parkingRents ?? [])].some((s) => compareText(s.from, day) <= 0)

// Die selbst genutzten Einheiten an einem Tag, als Text zum Vergleichen; '' ohne Eigennutzung
const selfUsedOn = (units: readonly SnapshotUnit[], day: string): string => units.filter((u) => usageAt(u, day) === 'eigen').map((u) => u.id).sort(compareText).join('\n')
// Nutzt der Vermieter an diesem Tag alles selbst? Dann gibt es keinen vermieteten Teil
const allSelfUsedOn = (units: readonly SnapshotUnit[], day: string): boolean => {
  const usages = units.map((u) => usageAt(u, day)).filter((u) => u !== 'ausgenommen')
  return usages.length > 0 && usages.every((u) => u === 'eigen')
}

export function propertyReturnOf({ property, snapshot: { units, tenancies, ownership }, today, ownCosts }: PropertyReturnInput): Omit<PropertyReturn, 'cash'> {
  const thisYear = Number(today.slice(0, 4))
  const bought = ownership?.from
  // Der Mietbeginn auf den Tag des Übergangs gekürzt; wer davor auszog, zählt nicht
  const owned = tenancies.filter((t) => bought === undefined || t.end === null || t.end >= bought).map((t) => (bought !== undefined && t.start < bought ? { ...t, start: bought } : t))

  // Ein geplanter Wechsel im laufenden Jahr zählt wie die Miete bis 31.12., sonst spränge die Rendite an seinem Tag
  const changes = [...new Set(units.flatMap((u) => usageChangesOf(u).map((c) => c.from)))].filter((d) => d <= `${thisYear}-12-31`).sort(compareText)
  // Der Stand, für den der Kaufpreis des vermieteten Teils eingetragen ist: der letzte mit einem selbst genutzten Teil bis heute
  const entered = ['0000-01-01', ...changes].filter((d) => d <= today && !allSelfUsedOn(units, d)).map((d) => selfUsedOn(units, d)).filter((s) => s !== '').at(-1) ?? ''
  const priceOf = (from: string, to: string): Pick<PropertyReturnYear, 'priceCents' | 'gap' | 'rentedPart'> => {
    const states = new Set([from, ...changes.filter((d) => d > from && d <= to)].map((d) => selfUsedOn(units, d)))
    const [state = ''] = states
    if (states.size === 1 && allSelfUsedOn(units, from)) return { priceCents: null, gap: 'allSelfUsed' }
    if (states.size > 1 || (state !== '' && state !== entered)) return { priceCents: null, gap: 'selfUseChanged' }
    if (state !== '') return property.rentedPurchasePriceCents != null ? { priceCents: property.rentedPurchasePriceCents, rentedPart: true } : { priceCents: null, gap: 'rentedPrice' }
    return property.purchasePriceCents != null ? { priceCents: property.purchasePriceCents } : { priceCents: null, gap: 'price' }
  }

  // Nach Kosten: dieselbe Miete, Bezug samt Kaufnebenkosten, bei Eigennutzung mit dem Anteil des vermieteten Teils daran
  const netOf = (year: number, price: Pick<PropertyReturnYear, 'priceCents' | 'rentedPart'>, inclusive: boolean): Pick<PropertyReturnYear, 'net' | 'netGap'> => {
    if (price.priceCents === null) return {}
    if (year === thisYear) return { netGap: 'running' }
    if (inclusive) return { netGap: 'inclusive' }
    if (!ownCosts.has(year)) return { netGap: 'nothingRecorded' }
    const fees = property.purchaseCostsCents
    if (fees == null) return { netGap: 'purchaseCosts' }
    const whole = price.rentedPart ? property.purchasePriceCents : price.priceCents
    if (whole == null && fees > 0) return { netGap: 'wholePrice' }
    const costs = ownCosts.get(year)
    if (costs == null) return { netGap: 'failed' }
    return { net: { ...costs, baseCents: price.priceCents + (whole ? Math.round((fees * price.priceCents) / whole) : 0) } }
  }

  const starts = owned.flatMap((t) => [...(t.baseRents ?? []), ...(t.parkingRents ?? [])].map((s) => Number((s.from > t.start ? s.from : t.start).slice(0, 4)))).filter((y) => y >= PLAUSIBLE_FROM)
  // Ohne ein einziges Mietverhältnis nur, wenn etwas zu vermieten ist; mit Mietverhältnissen ohne Kaltmiete gibt es nichts zu zeigen
  const rentable = starts.length > 0 || (owned.length === 0 && [bought ?? '', ...changes].some((d) => units.some((u) => usageAt(u, d) === 'vermietet')))
  const boughtYear = bought === undefined ? null : Number(bought.slice(0, 4))
  // Ohne Tag des Übergangs mit dem ersten Mietverhältnis: Kosten davor belegen keinen Leerstand, etwa beim Bau
  const possible = [...starts, ...owned.map((t) => Number(t.start.slice(0, 4)))].filter((y) => y >= PLAUSIBLE_FROM)
  const first = !rentable ? thisYear + 1 : boughtYear !== null && boughtYear >= PLAUSIBLE_FROM ? boughtYear : starts.length > 0 ? Math.min(...possible) : thisYear + 1
  const years: PropertyReturnYear[] = []
  for (let year = first; year <= thisYear; year++) {
    const window = ownedWindow(ownership, year)
    if (window && isEmptyWindow(window)) break
    const { from, to } = window ?? { from: `${year}-01-01`, to: `${year}-12-31` }
    const months = monthsOf(year)
    const rents = owned.filter((t) => daysIn({ from: t.start, to: t.end }, { from, to }) > 0).map((t) => ({ t, byMonth: months.map((m) => rentOfMonth(t, m)) }))
    const sumOf = (list: readonly number[]): number => list.reduce((a, c) => a + c, 0)
    const rentCents = rents.reduce((a, r) => a + sumOf(r.byMonth), 0)
    // Nach dem Archivieren steht ein Jahr ohne Miete nicht mehr da
    if (rentCents === 0 && property.archivedOn && compareText(property.archivedOn, `${year}-01-01`) < 0) continue
    // Erstes Jahr mit Miete, davor ist nichts bekannt
    const firstDay = (years.length > 0 ? years.every((y) => y.gap === 'noTenancy' || y.gap === 'noRent') : bought === undefined) ? firstRentDay(rents, months) : null
    const paying = rents.filter((r) => sumOf(r.byMonth) !== 0)
    const inclusive = paying.filter(({ t }) => t.costModel === 'inclusive' || t.heatingModel === 'inclusive').map(({ t }) => t.tenantName)
    const withoutRent = rents.filter((r) => sumOf(r.byMonth) === 0).map(({ t }) => t.tenantName)
    const before = rents.length === 0 && !owned.some((t) => t.start < from)
    const ofPrice = priceOf(from, to)
    const unknown = ofPrice.gap === 'allSelfUsed' ? null : before && !ownCosts.has(year) ? 'noTenancy' as const : rentCents === 0 && rents.some(({ t }) => !hasRentBy(t, to)) ? 'noRent' as const : null
    const price = unknown === null ? ofPrice : { priceCents: null, gap: unknown }
    // Vermietbar, aber noch nie mit Mietverhältnis: vielleicht leer, vielleicht nur nicht erfasst. Wohnung und Zimmer darin gelten zusammen
    const everLet = new Set(tenancies.filter((t) => t.start <= to).map((t) => t.unitId))
    const known = (u: SnapshotUnit): boolean => units.some((x) => everLet.has(x.id) && (x.id === u.id || x.parentUnitId === u.id || x.id === u.parentUnitId))
    const never = rents.length === 0 ? [] : units.filter((u) => usageDays(u, from, to).vermietet > 0 && !known(u))
    years.push({
      year, rentCents, ...price, ...(before && unknown === null && price.gap !== 'allSelfUsed' ? { noTenancy: true as const } : {}),
      ...(never.length > 0 && unknown === null ? { neverLet: { count: never.length, homes: never.every((u) => !u.parentUnitId && (kindAt(u, to) ?? 'wohnung') === 'wohnung') } } : {}),
      ...(paying.some(({ t }) => t.costModel === 'flatRate') ? { flatRate: true as const } : {}),
      ...netOf(year, price, inclusive.length > 0),
      ...(from > `${year}-01-01` ? { from } : {}), ...(to < `${year}-12-31` ? { to } : {}),
      ...(firstDay !== null && firstDay > `${year}-01-01` ? { rentFrom: firstDay } : {}),
      ...(year === thisYear ? { running: true as const } : {}),
      ...(inclusive.length > 0 ? { inclusive } : {}), ...(withoutRent.length > 0 && unknown === null ? { withoutRent } : {}),
    })
  }
  return { propertyId: property.id, propertyName: property.name, ...(property.archivedOn ? { archivedOn: property.archivedOn } : {}), ...(bought !== undefined ? { ownedFrom: bought } : {}), years }
}

// Der erste Tag mit Miete im ersten Jahr: im ersten Monat mit Miete der Einzug, sonst der Monatserste
function firstRentDay(rents: readonly { t: SnapshotTenancy; byMonth: readonly number[] }[], months: readonly string[]): string | null {
  const days = rents.flatMap(({ t, byMonth }) => {
    const month = months[byMonth.findIndex((c) => c !== 0)]
    if (month === undefined) return []
    const { days: n, of } = monthShare(t, month)
    return [n < of && t.start.slice(0, 7) === month ? t.start : `${month}-01`]
  })
  return days.sort(compareText)[0] ?? null
}
