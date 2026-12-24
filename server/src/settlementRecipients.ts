// Wer im Zeitraum eine Abrechnung bekommt (#1233, #1239): die Abrechnung des Objekts oder die getrennte Heizkostenabrechnung
// einer Anlage. Die eine Stelle für die Fristen (upcomingDeadlines.ts) und die Aufstellung zur Kaution (db/deposits.ts); wie
// `mayGetSettlementIn` nie enger als die Berechnung, denn eine Frist zu viel ist harmloser als eine verlorene.
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { allocationModel, hasHeatingCost, mayGetSettlementIn } from '../../shared/heatingModel.ts'
import { heatingPeriodsEndingIn, plantRules, separateOwner, servesUnit, settledSeparately, settlementKeyOf } from '../../shared/heatingPeriod.ts'
import { periodMonths } from '../../shared/period.ts'
import type { BillingPeriod, CostItem, HeatingPlant, PeriodRules, Tenancy, Unit } from '../../shared/types.ts'
import { compareText } from './apportion.ts'

export type RecipientTenancy = Pick<Tenancy, 'start' | 'end' | 'costModel' | 'heatingModel' | 'prepayments' | 'heatingPrepayments' | 'prepaymentOverrides'>
export type RecipientUnit = Pick<Unit, 'id'> & Partial<Pick<Unit, 'noConnection' | 'parentUnitId'>>
export type RecipientPlant = Pick<HeatingPlant, 'id' | 'periodStartMonth' | 'periodChanges' | 'separateSpans' | 'units'> & Partial<Pick<HeatingPlant, 'method'>>
export type RecipientItem = Pick<CostItem, 'period' | 'category' | 'serviceFrom' | 'serviceTo'> & Partial<Pick<CostItem, 'heatingPlantId'>>
type Span = Pick<BillingPeriod, 'from' | 'to'>

export const livesIn = (t: Pick<Tenancy, 'start' | 'end'>, p: Span): boolean => compareText(t.start, p.to) <= 0 && (t.end === null || compareText(t.end, p.from) >= 0)
export const plantServes = (plant: Pick<HeatingPlant, 'units'>, u: RecipientUnit): boolean =>
  servesUnit(plant, { id: u.id, noConnection: u.noConnection ?? [], parentUnitId: u.parentUnitId ?? null })

// Die getrennte Heizkostenabrechnung bekommt nur, wessen Heizung abgerechnet wird, auch „Mieter heizt selbst“; Pauschale und
// Heizung in der Miete nicht, auch wenn die kalten Kosten abgerechnet werden. `unit` versorgt die Anlage (`plantServes`).
export const getsHeatingSettlement = (t: Pick<Tenancy, 'heatingModel'>): boolean => allocationModel(t.heatingModel) === 'settlement'

type MonthlySteps = readonly { from: string; monthlyCents: number }[] | null | undefined
const rateAt = (steps: MonthlySteps, month: string): number =>
  [...(steps ?? [])].filter((s) => compareText(s.from, month) <= 0).sort((a, b) => compareText(a.from, b.from)).at(-1)?.monthlyCents ?? 0

// Die Abrechnung des Objekts. Werden nur die Heizkosten abgerechnet und gehört davon etwas in eine getrennte
// Heizkostenabrechnung (#1239), bleibt für sie nur, was dort nicht steht. Dann braucht es einen Anlass wie in der Berechnung
// („Ohne Abrechnung“ in calc.ts): eine angerechnete Vorauszahlung, eine Heizposition dieses Zeitraums oder eine Anlage, deren
// Kosten Mietfuchs selbst berechnet. Alles andere entscheidet `mayGetSettlementIn`.
export function getsObjectSettlement(
  t: RecipientTenancy, unit: RecipientUnit | undefined, p: BillingPeriod,
  { rules, plants, costItems }: { rules: PeriodRules; plants: readonly RecipientPlant[]; costItems: readonly RecipientItem[] },
): boolean {
  // Eine Heizposition trägt den Schlüssel ihrer Heizperiode und gehört in den Zeitraum, in dem diese endet (`settlementKeyOf`).
  const jointHere = (c: RecipientItem): boolean => {
    if (c.category !== HEATING_CATEGORY || !c.heatingPlantId) return false
    const at = settlementKeyOf({ period: c.period, heatingPlantId: c.heatingPlantId }, rules, plants)
    return !at.separate && at.key === p.key
  }
  if (!mayGetSettlementIn(t, p, hasHeatingCost(costItems, p) || costItems.some(jointHere))) return false
  if ((t.costModel ?? 'settlement') === 'settlement' || unit === undefined) return true
  const serving = plants.filter((x) => plantServes(x, unit))
  const months = periodMonths(p).filter((m) => compareText(m, t.start.slice(0, 7)) >= 0 && (t.end === null || compareText(m, t.end.slice(0, 7)) <= 0))
  const elsewhere = (m: string): boolean => serving.some((x) => separateOwner(x, rules, m) !== null)
  const endingIn = serving.flatMap((x) => heatingPeriodsEndingIn(plantRules(x, rules), p).map((h) => ({ plant: x, separate: settledSeparately(x, rules, h), h })))
  if (!periodMonths(p).some(elsewhere) && !endingIn.some((e) => e.separate)) return true

  const corrected = t.prepaymentOverrides?.[p.key]
  const prepaid = corrected != null ? corrected > 0
    : months.some((m) => rateAt(t.prepayments, m) > 0 || (!elsewhere(m) && rateAt(t.heatingPrepayments, m) > 0))
  if (prepaid) return true
  if (endingIn.some((e) => !e.separate && e.plant.method === 'self' && livesIn(t, e.h))) return true
  return costItems.some((c) => (c.heatingPlantId ? jointHere(c) && serving.some((x) => x.id === c.heatingPlantId) : hasHeatingCost([c], p)))
}
