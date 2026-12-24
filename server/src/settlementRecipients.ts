// Wer im Zeitraum eine Abrechnung bekommt (#1233, #1239): die Abrechnung des Objekts oder die getrennte Heizkostenabrechnung
// einer Anlage. Die eine Stelle für die Fristen (upcomingDeadlines.ts) und die Aufstellung zur Kaution (db/deposits.ts); wie
// `mayGetSettlementIn` nie enger als die Berechnung, denn eine Frist zu viel ist harmloser als eine verlorene. Prüfstein ist
// die Gegenprobe in api-frist-heizkosten.test.ts: Wer in der Berechnung eine Abrechnung bekommt, löst die Frist aus.
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { allocationModel, hasHeatingCost, itemReaches, mayGetSettlementIn } from '../../shared/heatingModel.ts'
import { hasOwnRhythm, heatingPeriodsEndingIn, plantRules, separateOwner, servesUnit, settledSeparately } from '../../shared/heatingPeriod.ts'
import { shiftMonths } from '../../shared/law/register.ts'
import { periodContaining, periodMonths, periodOfKey } from '../../shared/period.ts'
import type { BillingPeriod, CostItem, HeatingPlant, PeriodRules, Tenancy, Unit } from '../../shared/types.ts'
import { compareText } from './apportion.ts'

export type RecipientTenancy = Pick<Tenancy, 'id' | 'unitId' | 'start' | 'end' | 'costModel' | 'heatingModel' | 'prepayments' | 'heatingPrepayments' | 'prepaymentOverrides'>
export type RecipientUnit = Pick<Unit, 'id'> & Partial<Pick<Unit, 'noConnection' | 'parentUnitId'>>
export type RecipientPlant = Pick<HeatingPlant, 'id' | 'periodStartMonth' | 'periodChanges' | 'separateSpans' | 'units'> & Partial<Pick<HeatingPlant, 'method'>>
export type RecipientItem = Pick<CostItem, 'period' | 'category' | 'serviceFrom' | 'serviceTo'>
  & Partial<Pick<CostItem, 'heatingPlantId' | 'fuelDeliveryId' | 'key' | 'directUnitId' | 'tenancyAmounts' | 'customShares' | 'participantUnitIds'>>
// Der Bestand des Objekts
export type RecipientStock = { rules: PeriodRules; units: readonly RecipientUnit[]; plants: readonly RecipientPlant[]; costItems: readonly RecipientItem[] }
type Span = Pick<BillingPeriod, 'from' | 'to'>

export const livesIn = (t: Pick<Tenancy, 'start' | 'end'>, p: Span): boolean => compareText(t.start, p.to) <= 0 && (t.end === null || compareText(t.end, p.from) >= 0)
export const plantServes = (plant: Pick<HeatingPlant, 'units'>, u: RecipientUnit): boolean =>
  servesUnit(plant, { id: u.id, noConnection: u.noConnection ?? [], parentUnitId: u.parentUnitId ?? null })

// Die getrennte Heizkostenabrechnung bekommt nur, wessen Heizung abgerechnet wird, auch „Mieter heizt selbst“; Pauschale und
// Heizung in der Miete nicht, auch wenn die kalten Kosten abgerechnet werden.
const getsHeatingSettlement = (t: Pick<Tenancy, 'heatingModel'>): boolean => allocationModel(t.heatingModel) === 'settlement'

type MonthlySteps = readonly { from: string; monthlyCents: number }[] | null | undefined
const rateAt = (steps: MonthlySteps, month: string): number =>
  [...(steps ?? [])].filter((s) => compareText(s.from, month) <= 0).sort((a, b) => compareText(a.from, b.from)).at(-1)?.monthlyCents ?? 0

// Die Tage, über die die Abrechnung des Objekts eine Heizposition verteilt; `null`, wenn sie dort nicht steht. Eine Position
// einer Anlage mit eigener Heizperiode trägt deren Schlüssel und gehört in den Zeitraum, in dem diese endet.
function spanInObject(c: RecipientItem, p: BillingPeriod, { rules, plants }: Pick<RecipientStock, 'rules' | 'plants'>): Span | null {
  if (c.category !== HEATING_CATEGORY) return null
  const plant = c.heatingPlantId ? plants.find((x) => x.id === c.heatingPlantId) : undefined
  const h = plant && hasOwnRhythm(plant) ? periodOfKey(plantRules(plant, rules), c.period) : null
  if (plant && h) return h.to >= p.from && h.to <= p.to && !settledSeparately(plant, rules, h) ? h : null
  return hasHeatingCost([c], p) ? p : null
}

// Kann Mietfuchs einen Teil der Position über ihre Lieferung in den Zeitraum buchen? Ja in der eigenen Heizperiode und den
// benachbarten. Die eine Regel für die Abrechnung des Objekts und die getrennte Heizkostenabrechnung.
function deliveryTouches(c: RecipientItem, p: Span, { rules, plants }: Pick<RecipientStock, 'rules' | 'plants'>): boolean {
  const plant = c.fuelDeliveryId ? plants.find((x) => x.id === c.heatingPlantId) : undefined
  const h = plant ? periodOfKey(plantRules(plant, rules), c.period) : null
  return h !== null && compareText(shiftMonths(h.from, -12), p.to) <= 0 && compareText(shiftMonths(h.to, 12), p.from) >= 0
}

// Steht im Zeitraum etwas in der Abrechnung des Objekts, das unter einem anderen Schlüssel erfasst ist? Eine Heizposition mit
// eigener Heizperiode, oder eine Rechnung, deren Teil Mietfuchs über ihre Lieferung in eine benachbarte Heizperiode bucht.
export const hasHeatingInObject = (p: BillingPeriod, stock: Pick<RecipientStock, 'rules' | 'plants' | 'costItems'>): boolean =>
  stock.costItems.some((c) => spanInObject(c, p, stock) !== null || deliveryTouches(c, p, stock))
// Dasselbe für die getrennte Heizkostenabrechnung der Anlage über die Heizperiode H
export const hasHeatingInPlant = (plant: RecipientPlant, h: BillingPeriod, stock: Pick<RecipientStock, 'rules' | 'plants' | 'costItems'>): boolean =>
  stock.costItems.some((c) => c.heatingPlantId === plant.id && (c.period === h.key || deliveryTouches(c, h, stock)))

// Trifft die Position die Wohnung? Auch über ihre Anlage hinaus (#1239), etwa direkt einer fremden Wohnung zugeordnet. Zimmer
// und ihre Wohnung gelten hier als eins.
function reaches(c: RecipientItem, t: RecipientTenancy, units: readonly RecipientUnit[]): boolean {
  if (c.key === undefined) return true
  const item = { key: c.key, directUnitId: c.directUnitId ?? null, tenancyAmounts: c.tenancyAmounts, customShares: c.customShares, participantUnitIds: c.participantUnitIds }
  const flat = units.find((u) => u.id === t.unitId)?.parentUnitId ?? null
  return units.some((u) => (u.id === t.unitId || u.id === flat || u.parentUnitId === t.unitId) && itemReaches(item, u.id, t.id))
}

// Der letzte Tag, bis zu dem ein Zeitraum des Objekts noch Heizkosten dieses Mietverhältnisses enthalten kann: das Ende der
// Heizperiode, in der es endet (#1241). Für die Aufstellung zur Kaution; ob es so ist, sagt `getsObjectSettlement`.
export const lastHeatingDay = (end: string, { rules, plants }: Pick<RecipientStock, 'rules' | 'plants'>): string =>
  plants.map((x) => periodContaining(plantRules(x, rules), end).to).reduce((a, b) => (compareText(b, a) > 0 ? b : a), end)

// Trifft eine Position der Anlage die Wohnung in der Heizperiode H, auch über den Teil einer Rechnung aus der Nachbarperiode?
export const plantItemReaches = (t: RecipientTenancy, plant: Pick<HeatingPlant, 'id'>, h: BillingPeriod, { units, costItems }: Pick<RecipientStock, 'units' | 'costItems'>): boolean =>
  costItems.some((c) => c.category === HEATING_CATEGORY && c.heatingPlantId === plant.id && (c.period === h.key || !!c.fuelDeliveryId) && reaches(c, t, units))

// Die getrennte Heizkostenabrechnung der Anlage über die Heizperiode H: die Mieter der versorgten Wohnungen und wen eine
// Position der Anlage trotzdem trifft.
export function getsPlantSettlement(t: RecipientTenancy, plant: RecipientPlant, h: BillingPeriod, stock: Pick<RecipientStock, 'units' | 'costItems'>): boolean {
  if (!getsHeatingSettlement(t) || !livesIn(t, h)) return false
  const unit = stock.units.find((u) => u.id === t.unitId)
  return (unit !== undefined && plantServes(plant, unit)) || plantItemReaches(t, plant, h, stock)
}

// Die Abrechnung des Objekts. Werden nur die Heizkosten abgerechnet und gehört davon etwas in eine getrennte
// Heizkostenabrechnung (#1239), bleibt für sie nur, was dort nicht steht. Dann braucht es einen Anlass wie in der Berechnung
// („Ohne Abrechnung“ in calc.ts): eine angerechnete Vorauszahlung oder Heizkosten dieses Zeitraums. Alles andere entscheidet
// `mayGetSettlementIn`.
export function getsObjectSettlement(t: RecipientTenancy, p: BillingPeriod, stock: RecipientStock): boolean {
  const { rules, units, plants, costItems } = stock
  const ending = plants.flatMap((plant) => heatingPeriodsEndingIn(plantRules(plant, rules), p).map((h) => ({ plant, h, separate: settledSeparately(plant, rules, h) })))
  // Außer beim Messdienst bucht Mietfuchs Brennstoff ohne eigene Position: den Teil einer Rechnung aus der Nachbarperiode oder
  // den Vorrat, mit dem Schlüssel jener Position und damit auch an Wohnungen anderer Anlagen. Beim Messdienst nicht: Dort
  // bucht `plantFuel` (fuel.ts, `withItems`) nie einen Übertrag, auch wenn ein verändertes Backup eine Verknüpfung enthält.
  const fuel = ending.some((e) => !e.separate && e.plant.method !== undefined && e.plant.method !== 'service' && livesIn(t, e.h))
  const heatingHere = (reach: boolean): boolean => fuel || costItems.some((c) => {
    const span = spanInObject(c, p, stock)
    return span !== null && livesIn(t, span) && (!reach || reaches(c, t, units))
  })

  // Schon ausgezogen, aber noch in der Heizperiode, die hier endet: eine Abrechnung nur mit Heizkosten (`heatingOnly`, #1241)
  if (!livesIn(t, p)) return getsHeatingSettlement(t) && heatingHere(true)
  if (!mayGetSettlementIn(t, p, heatingHere(false))) return false
  const unit = units.find((u) => u.id === t.unitId)
  if ((t.costModel ?? 'settlement') === 'settlement' || unit === undefined) return true
  const serving = plants.filter((x) => plantServes(x, unit))
  const elsewhere = (m: string): boolean => serving.some((x) => separateOwner(x, rules, m) !== null)
  if (!periodMonths(p).some(elsewhere) && !ending.some((e) => e.separate && serving.includes(e.plant))) return true

  const months = periodMonths(p).filter((m) => compareText(m, t.start.slice(0, 7)) >= 0 && (t.end === null || compareText(m, t.end.slice(0, 7)) <= 0))
  const corrected = t.prepaymentOverrides?.[p.key]
  const prepaid = corrected != null ? corrected > 0
    : months.some((m) => rateAt(t.prepayments, m) > 0 || (!elsewhere(m) && rateAt(t.heatingPrepayments, m) > 0))
  return prepaid || heatingHere(true)
}
