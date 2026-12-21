// Die Abrechnungszeiträume eines Objekts, die eine Auswertung über die Jahre zeigt (#1101 Betriebskosten je m², #1109
// Ergebnisse der Abrechnungen): die mit einer Kostenposition oder einem Abschluss, ältester zuerst. Eine Position mit dem
// Schlüssel ihrer Heizperiode zählt im Zeitraum, in dem die Heizperiode endet (`settlementKeyOf`, wie die Abrechnung sie
// einsammelt). Nicht der Beginn eines Mietverhältnisses: Ein Mietverhältnis seit 1985 kostete sonst 40 Abrechnungen.
import type { PeriodKey, PeriodRules } from '../../shared/types.ts'
import { parsePeriodKey, rulesOf } from '../../shared/period.ts'
import { settlementKeyOf, type PlantWay } from '../../shared/heatingPeriod.ts'

export type SettlementPeriodKeysInput = {
  property: { periodRules?: PeriodRules }
  costItems: readonly { period: string; heatingPlantId?: string | null }[]
  plants: readonly (PlantWay & { id: string })[]
  closed: readonly { period: string }[]
}

export function settlementPeriodKeysOf(input: SettlementPeriodKeysInput): PeriodKey[] {
  const rules = rulesOf(input.property)
  const fromCosts = input.costItems.flatMap((c) => {
    const period = parsePeriodKey(c.period)
    return period ? [settlementKeyOf({ period, heatingPlantId: c.heatingPlantId ?? null }, rules, input.plants).key] : []
  })
  return [...new Set<string>([...fromCosts, ...input.closed.map((c) => c.period)])]
    .flatMap((k): PeriodKey[] => { const key = parsePeriodKey(k); return key ? [key] : [] })
    .sort()
}
