// Dieselbe Heizperiode Oktober bis September dreimal abgerechnet: als eigene Heizkostenabrechnung, in der Abrechnung eines Hauses, das ab Januar
// abrechnet, und in der eines Hauses, das selbst ab Oktober abrechnet. Für die Anlage V darf das nichts ändern (#1603, #1608).
import type { Tenancy, Unit } from '../../shared/types.ts'
import type { CompareStock } from './kernelStocks.ts'

export const P = 'objekt-1'
export const WAYS = { getrennt: [true, 1], 'im Haus ab Januar': [false, 1], 'Haus ab Oktober': [false, 10] } as const
export type Way = keyof typeof WAYS
export type Item = CompareStock['costItems'][number]

// Der Bestand mit einer Anlage, deren Heizperiode im Oktober `year` − 1 beginnt; `items` sind ihre Positionen.
export function stockOf(stock: CompareStock, items: readonly Item[], year: number, way: Way): CompareStock {
  const [separate, startMonth] = WAYS[way]
  return {
    ...stock, closedSettlements: [], payments: [], heatingPeriodRows: [],
    properties: (stock.properties ?? []).map((p) => ({ ...p, periodRules: { startMonth, changes: [] } })),
    costItems: items.map((c) => ({ ...c, propertyId: P, category: 'Heizung und Warmwasser', heatingPlantId: 'h', period: `${year - 1}-10`, taxYear: year })),
    heatingPlants: [{
      id: 'h', propertyId: P, name: 'Kessel', method: 'manual', source: 'building', supply: 'central', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
      periodStartMonth: 10, periodChanges: [], separateSettlement: separate, separateSpans: separate ? [{ from: '2015-10', until: null }] : [], endsOn: null, replacesPlantId: null,
    }],
  } as unknown as CompareStock
}

// 1.200 € Gas, M 50 m² vermietet, E 50 m² selbst genutzt, jeweils eine Person
export const unit = (id: string, over: Partial<Unit> = {}) => ({ id, propertyId: P, name: id, areaM2: 50, participates: true, kind: 'wohnung', ...over })
export const example = (e: Partial<Unit>, more: ReturnType<typeof unit>[] = [], property: Record<string, unknown> = {}): CompareStock => ({
  properties: [{ id: P, kind: 'mfh', ...property }], units: [unit('M'), unit('E', { selfPersons: 1, ...e }), ...more], meters: [], readings: [], payments: [], closedSettlements: [], costItems: [],
  tenancies: [{ id: 'm', unitId: 'M', tenantName: 'M', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }],
} as unknown as CompareStock)
export const gas = (key: string): Item => ({ id: 'gas', description: 'Gas', amountCents: 120000, key } as unknown as Item)

// ---------- Verbilligt vermietet (#1604) ----------
export const rents = (monthlyCents: number, from = '2020-01') => [{ from, monthlyCents, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
export const tenancy = (id: string, unitId: string, over: Partial<Tenancy> = {}) => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over })
// Zwei verbilligte Wohnungen mit je 50 m², 3 und 1 Person. Ortsüblich 2.000 €, vereinbart 800 und 400 € ohne Umlagen: Quoten 40 und 20 %.
export const two = { ...example({}), units: [unit('A', { localRents: rents(200000) }), unit('B', { localRents: rents(200000) })],
  tenancies: [tenancy('a', 'A', { persons: 3, baseRents: [{ from: '2020-01', monthlyCents: 80000 }] }), tenancy('b', 'B', { baseRents: [{ from: '2020-01', monthlyCents: 40000 }] })] } as unknown as CompareStock
// In A bis 31.12.2026 ein früherer Mieter (Quote 2026), danach ein neuer; die Heizperiode ab Oktober 2026 reicht in beide Zeiten.
export const formerTenant = (localRents: ReturnType<typeof rents>): CompareStock => stockOf({ ...two, units: [unit('A', { localRents }), unit('N')], tenancies: [
    tenancy('Alt', 'A', { end: '2026-12-31', baseRents: [{ from: '2020-01', monthlyCents: 50000 }] }), tenancy('Neu', 'A', { start: '2027-01-01', baseRents: [{ from: '2027-01', monthlyCents: 80000 }] }), tenancy('n', 'N')] } as unknown as CompareStock,
  [gas('area')], 2027, 'getrennt')
// Ebenso, aber A ist ab 2027 selbst genutzt.
export const formerTenantNowOwn = (): CompareStock => stockOf({ ...two, units: [unit('A', { localRents: rents(200000), usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2027-01-01', usage: 'eigen' }] }), unit('N')], tenancies: [
    tenancy('Alt', 'A', { end: '2026-12-31', baseRents: [{ from: '2020-01', monthlyCents: 50000 }] }), tenancy('n', 'N')] } as unknown as CompareStock, [gas('area')], 2027, 'getrennt')

// ---------- Kosten eines anderen Kalenderjahrs, spät oder nach dem Verkauf bezahlt (#1604) ----------
// Versicherung 1.200 € für 2026 (oder `period`), bezahlt im Jahr `taxYear`
export const lateInsurance = (taxYear: number, over: Record<string, unknown> = {}): Item => ({ id: 'vs', propertyId: P, description: 'Versicherung', period: '2026-01', category: 'Sach- und Haftpflichtversicherung', key: 'area', amountCents: 120000, taxYear, ...over } as unknown as Item)
// Der Juni 2027 gehört dem Erwerber, im Besitz sind Januar bis Mai.
export const SOLD = { archivedOn: '2027-05-20', archiveReason: 'verkauft' }
// A bis 31.12.2026 für 450 €, mit 600 € Umlagen sind das 6.000 von 24.000 € ortsüblich, 25 %; danach zahlt Neu die ortsübliche Miete.
// Mit `localFrom` erst später eingetragen, steht für Alt keine Quote fest.
export const lateHouse = (taxYear: number, sold = false, localFrom?: string): CompareStock => ({ ...example({}, [], sold ? SOLD : {}), units: [unit('A', { localRents: rents(200000, localFrom) }), unit('N')], costItems: [lateInsurance(taxYear)], tenancies: [
  tenancy('Alt', 'A', { end: '2026-12-31', baseRents: [{ from: '2020-01', monthlyCents: 45000 }] }), tenancy('Neu', 'A', { start: '2027-01-01', baseRents: [{ from: '2027-01', monthlyCents: 200000 }] }), tenancy('n', 'N')] } as unknown as CompareStock)
// Zwei verbilligte Wohnungen (3 und 1 Person), Kosten 2027 nach Personen, bezahlt im Jahr nach dem Verkauf
export const paidAfterSale = (over: Record<string, unknown> = {}): CompareStock => ({ ...two, properties: [{ id: P, kind: 'mfh', ...SOLD }], costItems: [lateInsurance(2028, { key: 'persons', period: '2027-01', ...over })] } as unknown as CompareStock)
// Derselbe Mieter zahlt 2026 450 € (25 %) und ab 2027 die ortsübliche Miete; die Versicherung für 2026 ist 2027 bezahlt.
export const lateRaised = (monthlyCents = 200000): CompareStock => { const s = lateHouse(2027); return { ...s, tenancies: [tenancy('Alt', 'A', { baseRents: [{ from: '2020-01', monthlyCents: 45000 }, { from: '2027-01', monthlyCents }] }), tenancy('n', 'N')] } as unknown as CompareStock }
// Wie `lateHouse(2028, true)`, aber nur Alt bis Februar 2027, danach nutzt der Vermieter die Wohnung selbst; Verkauf im Mai 2027.
export const movedInBeforeSale = (item: Record<string, unknown> = {}): CompareStock => { const s = lateHouse(2028, true); return {
  ...s, properties: (s.properties ?? []).map((p) => ({ ...p, archivedOn: '2027-05-20' })), units: s.units.map((u) => (u.id === 'A' ? { ...u, selfPersons: 1, usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from: '2027-03-01', usage: 'eigen' }] } : u)),
  tenancies: [tenancy('Alt', 'A', { end: '2027-02-28', baseRents: [{ from: '2020-01', monthlyCents: 45000 }] }), tenancy('n', 'N')], costItems: s.costItems.map((x) => ({ ...x, period: '2027-01', ...item })),
} as unknown as CompareStock }
// Heizperiode Oktober 2026 bis September 2027 in der Abrechnung des Hauses 2027; E ist erst ab `from` selbst genutzt.
export const ownAfterHeatingPeriod = (from = '2027-10-01'): CompareStock => stockOf(example({ usageChanges: [{ from: '2000-01-01', usage: 'vermietet' }, { from, usage: 'eigen' }] }), [gas('units')], 2027, 'im Haus ab Januar')
// Zwei Mieter mit je anderer Quote 2026: A 20 statt 40 %, B 10 % statt ortsüblich; 1.000 und 600 € für 2026, bezahlt 2027.
export const lateRaisedTwo = (sign = 1): CompareStock => { const s = lateHouse(2027); return { ...s, units: [unit('A', { localRents: rents(200000) }), unit('B', { localRents: rents(200000) })],
  costItems: [lateInsurance(2027, { amountCents: 100000 * sign }), lateInsurance(2027, { id: 'gs', description: 'Grundsteuer', category: 'Grundsteuer', amountCents: 60000 * sign })],
  tenancies: [['Alt', 'A', 40000, 80000] as const, ['Bea', 'B', 20000, 200000] as const].map(([id, u, before, after]) => tenancy(id, u, { baseRents: [{ from: '2020-01', monthlyCents: before }, { from: '2027-01', monthlyCents: after }] })) } as unknown as CompareStock }
