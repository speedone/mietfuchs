// Schnittstelle, Thema Kosten und Heizkostenabrechnung (#1244): die Rümpfe; beschrieben in costsSpecs.ts. Anleitung in actions.ts.
//
// - **Zu welchem Zeitraum eine Position gehört**, sagt `settlementKeyOf`, nie ihr Schlüssel allein: Heizkosten einer eigenen
//   Heizperiode stehen in dem Zeitraum, in dem sie endet.
// - **Umlagefähig ist eine Eigenschaft der Kostenart**, kein Betrag. Was Mieter tragen, sagt nur die Abrechnung.
import { GEWERBE_ONLY_CATEGORY, isNotAllocable } from '../../../shared/categories.ts'
import { heatingMismatches, plantRules, settlementKeyOf } from '../../../shared/heatingPeriod.ts'
import { periodContaining, periodMismatch, periodOfKey, previousPeriod, resolvePeriodParam, rulesOf, settlementPeriod } from '../../../shared/period.ts'
import { periodCosts, type PeriodCosts } from '../../../shared/periodCosts.ts'
import { isItemCovered, partsBySource } from '../../../shared/receiptCover.ts'
import type { BillingPeriod, CostItem, HeatingPlant, HeatingSettlementInfo, NotSettled, PeriodRules, Property } from '../../../shared/types.ts'
import { KEY_LABELS, validLabor35aCents } from '../calc.ts'
import type { StoredClosedSettlement } from '../db/read.ts'
import { action, ApiProblem, byText, propertyFor, type Action, type ApiStock, type Caller } from './action.ts'
import { getCostComparison, getHeatingSettlements, listCosts } from './costsSpecs.ts'
import { landlordOf, noticesOf, standFrom, sumOf, tenantRow, undistributedOf } from './handlers.ts'
import { safeCategory } from './safeText.ts'

// Was dieses Thema außer dem Bestand braucht, gefüllt in index.ts (`source.costs`)
export type CostSource = {
  // `present`: Dateien in der Ablage; `booked`: je Position die Belege, die über gebuchte Zeilen an ihr hängen
  receipts: () => Promise<{ present: ReadonlySet<string>, booked: ReadonlyMap<string, readonly string[]> }>
  // Wie GET /api/heating-settlements und GET /api/heating-settlement/:plant/:period
  heatingSettlements: (propertyId: string) => Promise<HeatingSettlementInfo[]>
  heatingSettlement: (plantId: string, period: BillingPeriod) => Promise<Record<string, unknown>>
}

const NO_HEATING_STATEMENT = 'Für dieses Mietverhältnis gibt es in diesem Zeitraum keine getrennte Heizkostenabrechnung.'

type Scope = { stock: ApiStock, property: Property, rules: PeriodRules, period: BillingPeriod, plants: HeatingPlant[], items: CostItem[] }
// Die Positionen des Objekts; ohne das Recht auf Namen mit der freigegebenen Kostenart, damit auch Summen nur sie kennen
function scopeOf(stock: ApiStock, caller: Caller, input: { propertyId: string, period: string }): Scope {
  const property = propertyFor(stock, caller, input.propertyId)
  const rules = rulesOf(property)
  const resolved = resolvePeriodParam(rules, input.period)
  if ('error' in resolved) throw new ApiProblem(resolved.status, resolved.error)
  const own = stock.costItems.filter((c) => c.propertyId === property.id)
  return {
    stock, property, rules, period: resolved.period, plants: stock.heatingPlants.filter((p) => p.propertyId === property.id),
    items: caller.granted.has('names') ? own : own.map((c) => ({ ...c, category: safeCategory(c.category) })),
  }
}
const allocationOf = (category: string) => (isNotAllocable(category) ? 'notAllocable' as const : category === GEWERBE_ONLY_CATEGORY ? 'commercialOnly' as const : 'allocable' as const)
function isClosed({ stock, property }: Scope, period: BillingPeriod): boolean {
  const all: readonly Pick<StoredClosedSettlement, 'propertyId' | 'period'>[] = stock.closedSettlements
  return all.some((c) => c.propertyId === property.id && c.period === period.key)
}
function totalsOf(sums: PeriodCosts | undefined) {
  // Nichts erfasst ist nicht „0 €“
  if (!sums) return { totalCents: null, allocableCents: null, notAllocableCents: null, heatingSeparateCents: null }
  const notAllocableCents = [...sums.byCategory].reduce((a, [category, cents]) => a + (isNotAllocable(category) ? cents : 0), 0)
  return { totalCents: sums.totalCents, allocableCents: sums.totalCents - notAllocableCents, notAllocableCents, heatingSeparateCents: sums.separateCents }
}

// Die eigene Heizperiode einer Position, sonst `null`
function heatingPeriodOf(c: CostItem, { plants, rules }: Scope) {
  const plant = plants.find((p) => p.id === c.heatingPlantId)
  if (!plant || plant.periodStartMonth === null) return null
  const period = periodOfKey(plantRules(plant, rules), c.period)
  return period && settlementPeriod(period)
}
function unitIdsOf(c: CostItem): string[] | null {
  if (c.directUnitId && (c.key === 'direct' || isNotAllocable(c.category))) return [c.directUnitId]
  if (isNotAllocable(c.category)) return null
  return c.key === 'custom' && c.customShares ? Object.entries(c.customShares).filter(([, share]) => share > 0).map(([unitId]) => unitId) : c.participantUnitIds ?? null
}

const costs = action(listCosts, async (input, caller, source) => {
  const scope = scopeOf(await source.stock(), caller, input)
  const { items, period, plants, rules } = scope
  const { present, booked } = await source.costs.receipts()
  const parts = partsBySource(items)
  return {
    period: settlementPeriod(period), running: period.to >= source.today(), closed: isClosed(scope, period), ...totalsOf(periodCosts(items, rules, plants).find((p) => p.key === period.key)),
    costs: items.flatMap((c) => {
      const { key, separate } = settlementKeyOf(c, rules, plants)
      if (key !== period.key) return []
      const allocation = allocationOf(c.category)
      const distributed = allocation !== 'notAllocable'
      return [{
        id: c.id, category: c.category, allocation, amountCents: c.amountCents, inputVatCents: c.inputVatCents ?? null, communityTotalCents: distributed && c.key === 'external' ? c.externalBasis?.totalCents ?? null : null,
        key: distributed ? c.key : null, keyLabel: distributed ? KEY_LABELS[c.key] : null, unitIds: unitIdsOf(c),
        serviceFrom: c.serviceFrom ?? null, serviceTo: c.serviceTo ?? null, heatingPeriod: heatingPeriodOf(c, scope), heatingSeparate: separate, includesWater: c.includesWater === true,
        labor35aCents: validLabor35aCents(c) || null, labor35aKind: validLabor35aCents(c) ? c.labor35aKind ?? null : null,
        hasReceipt: isItemCovered(c, present, booked, parts), description: c.description, issuer: c.vendor,
      }]
    }),
  }
})

const comparison = action(getCostComparison, async (input, caller, source) => {
  const scope = scopeOf(await source.stock(), caller, input)
  const { items, period, plants, rules } = scope
  const before = previousPeriod(rules, period)
  const sums = periodCosts(items, rules, plants)
  const [current, previous] = [period, before].map((p) => sums.find((s) => s.key === p.key))
  const side = (p: BillingPeriod, s: PeriodCosts | undefined) => ({ period: settlementPeriod(p), running: p.to >= source.today(), closed: isClosed(scope, p), ...totalsOf(s) })
  const whole = periodMismatch(before, period)
  const heating = heatingMismatches(items, period.key, before.key, rules, plants)
  const names = [...new Set([...current?.byCategory.keys() ?? [], ...previous?.byCategory.keys() ?? []])]
  return {
    current: side(period, current), previous: side(before, previous), notComparable: whole,
    categories: names.map((category) => ({
      category, allocation: allocationOf(category), currentCents: current?.byCategory.get(category) ?? null, previousCents: previous?.byCategory.get(category) ?? null,
      notComparable: whole ?? heating.get(category)?.kind ?? null,
    })).sort((a, b) => (b.currentCents ?? 0) - (a.currentCents ?? 0) || (b.previousCents ?? 0) - (a.previousCents ?? 0) || byText(a.category, b.category)),
  }
})

const heating = action(getHeatingSettlements, async (input, caller, source) => {
  const { stock, property, rules, period, items } = scopeOf(await source.stock(), caller, input)
  const named = caller.granted.has('names')
  const ending = (await source.costs.heatingSettlements(property.id)).filter((h) => periodContaining(rules, h.period.to).key === period.key)
  const settlements = await Promise.all(ending.map(async (h) => {
    const stand = standFrom(await source.costs.heatingSettlement(h.plantId, h.period), { stock, propertyId: property.id, period: h.period, today: source.today() }, caller)
    const { closed } = stand.head
    const running = h.period.to >= source.today()
    // Ein festgeschriebener Stand zählt nach seinen eigenen Kosten
    const costsRecorded = closed ? stand.settlement.totalCostsCents !== 0 || stand.settlement.landlord.rows.length > 0 || stand.settlement.statements.some((st) => st.rows.length > 0)
      : items.some((c) => c.heatingPlantId === h.plantId && c.period === h.period.key)
    return {
      plantId: h.plantId, plantName: h.plantName, heatingPeriod: stand.head.period, closed, running, costsRecorded, draft: stand.head.draft || (!closed && (running || !costsRecorded)), closedAt: stand.closedAt, deadline: stand.deadline, totalCostsCents: stand.settlement.totalCostsCents,
      statements: stand.settlement.statements.filter((st) => input.tenancyId === undefined || st.tenancyId === input.tenancyId)
        .map((st) => ({ ...sumOf(st, stand), rows: input.tenancyId === undefined ? null : st.rows.map((r) => tenantRow(r, named)) })),
      landlord: landlordOf(stand, named), undistributed: undistributedOf(stand),
      // Ein früherer Stand kennt `heatingModel` nicht
      withoutSettlement: (stand.settlement.notSettled ?? []).map((n: Omit<NotSettled, 'heatingModel'> & Partial<Pick<NotSettled, 'heatingModel'>>) => (
        { tenancyId: n.tenancyId, tenantName: stand.tenant(n.tenancyId, n.tenantName), costModel: n.costModel, heatingModel: n.heatingModel ?? null })),
      notices: noticesOf(stand),
    }
  }))
  if (input.tenancyId !== undefined && !settlements.some((s) => s.statements.length > 0)) throw new ApiProblem(404, NO_HEATING_STATEMENT)
  return { period: settlementPeriod(period), settlements }
})

export const COST_ACTIONS: readonly Action[] = [costs, comparison, heating]
