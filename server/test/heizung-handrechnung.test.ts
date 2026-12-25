// Drei Handrechnungen zur eigenen Heizkostenabrechnung (#1340), weil der unabhängige Rechner (dayByDay.ts) die
// Heizkostenverordnung nicht deckt. Jede Erwartung ist aus Verordnung und Gesetz hergeleitet, nicht aus dem Code; der
// Rechenweg steht in fixtures/heating/<Fixture>/README.md, jede Zahl hier steht dort.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { periodKey } from '../../shared/period.ts'
import type { CostItem, FuelDelivery, HeatingPeriodData, HeatingPlant, Meter, Reading, Tenancy, Unit } from '../../shared/types.ts'
import { TAX_STOCK_PROPERTY } from '../testing/taxStock.ts'
import { selfPlant, settleAll, type BranchStock } from '../testing/branchStocks.ts'
import { selfDelivery, selfMeter, selfReading, selfRow, selfTenancy, selfUnit } from '../testing/selfHeating.ts'

const KEY = periodKey('2025-01')
const [START, END] = ['2024-12-31', '2025-12-31']
const gas = (amountCents: number, over: Partial<CostItem> = {}): CostItem => ({
  id: 'gas', propertyId: TAX_STOCK_PROPERTY, period: KEY, category: HEATING_CATEGORY, description: 'Erdgas', amountCents, key: 'heatingSystem',
  heatingPlantId: 'hp', heatingPart: 'fuel', heatingTarget: 'heating', fuelDeliveryId: 'd1', ...over,
})
const noWater: Partial<HeatingPlant> = { hotWater: 'none', selfSpans: [{ from: KEY, until: null, hotWater: 'none' }] }
// Ein Wärmezähler je Wohnung mit Anfangs- und Endstand, dazwischen wahlweise eine Zwischenablesung.
const heat = (unitId: string, end: number, interim?: [string, number]): { meter: Meter, readings: Reading[] } => ({
  meter: selfMeter(`wz-${unitId}`, unitId, `Wärme ${unitId.toUpperCase()}`, 'waerme'),
  readings: [selfReading(`wz-${unitId}`, START, 0), ...(interim ? [selfReading(`wz-${unitId}`, interim[0], interim[1])] : []), selfReading(`wz-${unitId}`, END, end)],
})
const water = (unitId: string, end: number): { meter: Meter, readings: Reading[] } => ({
  meter: selfMeter(`xw-${unitId}`, unitId, `Warmwasser ${unitId.toUpperCase()}`, 'warmwasser'),
  readings: [selfReading(`xw-${unitId}`, START, 0), selfReading(`xw-${unitId}`, END, end)],
})
type Case = { units: Unit[], tenancies: Tenancy[], devices: { meter: Meter, readings: Reading[] }[], costItems: CostItem[], plant: Partial<HeatingPlant>, row: Partial<HeatingPeriodData>, delivery: Partial<FuelDelivery> }
function settle(c: Case) {
  const source: BranchStock = {
    properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null }],
    units: c.units, tenancies: c.tenancies, costItems: c.costItems, meters: c.devices.map((d) => d.meter), readings: c.devices.flatMap((d) => d.readings),
    payments: [], closedSettlements: [], heatingPlants: [selfPlant('hp', 2025, c.plant)], heatingPeriodRows: [selfRow(c.row, 2025)],
    fuelDeliveries: [selfDelivery({ gasBasis: 'hi', emissionsKg: null, co2CostCents: null, ...c.delivery }, 2025)], heatingServiceValues: [],
  }
  const [{ settlement } = assert.fail('keine Abrechnung')] = settleAll(source, { from: 2025, to: 2025 })
  assert.deepEqual(settlement.notices.filter((n) => n.level === 'error').map((n) => n.code), [], 'der Bestand ist verteilbar')
  const statement = (tenancyId: string) => settlement.statements.find((s) => s.tenancyId === tenancyId) ?? assert.fail(`keine Abrechnung für ${tenancyId}`)
  return {
    total: (tenancyId: string): number => statement(tenancyId).totalShareCents,
    row: (tenancyId: string, what: string): number => statement(tenancyId).rows.filter((r) => (r.kind ?? r.costItemId) === what).reduce((a, r) => a + r.shareCents, 0),
    landlord: settlement.landlord.rows.reduce((a, r) => a + r.shareCents, 0),
  }
}

test('F18: Warmwasseranteil nach der Menge, 2,5 kWh je m³ und Kelvin (§ 9 Abs. 2 HeizkostenV)', () => {
  const s = settle({
    units: [selfUnit('a', 60), selfUnit('b', 40)],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    devices: [heat('a', 6000), heat('b', 4000), water('a', 50), water('b', 150)],
    costItems: [gas(400000, { heatingTarget: 'both' })],
    plant: { heatGeneration: 'single' },
    row: { dhwMethod: 'volumeFormula', dhwUnmeasurable: true, dhwVolumeM3: 200, dhwTempC: 60 },
    delivery: { energyKwh: 50000 },
  })
  // Q = 2,5 × 200 × 50 = 25.000 kWh von 50.000 kWh: 50 %. A 1.200,00 + 710,00, B 800,00 + 1.290,00.
  assert.deepEqual([s.total('A'), s.total('B'), s.landlord], [191000, 209000, 0])
})

test('F19: Mieterwechsel mit Zwischenablesung, Grundkosten der Wohnung nach Gradtagen (§ 9b Abs. 2 HeizkostenV)', () => {
  const s = settle({
    units: [selfUnit('a', 50), selfUnit('b', 50)],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B1', 'b', '2020-01-01', '2025-03-31'), selfTenancy('B2', 'b', '2025-04-01', null)],
    devices: [heat('a', 5000), heat('b', 5000, ['2025-03-31', 3000])],
    costItems: [gas(300000)],
    plant: noWater, row: { dhwMethod: null }, delivery: { energyKwh: 30000 },
  })
  // Grundkosten 450,00 je Wohnung, B1 450 ‰ (Januar bis März), B2 550 ‰; Verbrauch 1.050,00 / 630,00 / 420,00.
  assert.deepEqual([s.total('A'), s.total('B1'), s.total('B2'), s.landlord], [150000, 83250, 66750, 0])
})

test('F20: CO₂-Kosten nach dem Stufenmodell, 30 kg je m²: Vermieter 40 % (§ 5 und § 7 CO2KostAufG)', () => {
  const s = settle({
    units: [selfUnit('a', 180), selfUnit('b', 120)],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    devices: [heat('a', 5000), heat('b', 15000)],
    costItems: [gas(500000)],
    plant: noWater, row: { dhwMethod: null, heatConsumptionPct: 50 },
    delivery: { energyKwh: 45000, emissionsKg: 9000, co2CostCents: 60000 },
  })
  // Heizkosten A 2.125,00 (42,5 %), B 2.875,00; Anteil des Vermieters 600,00 × 40 % = 240,00, je Mieter nach seinem Anteil.
  assert.deepEqual([s.row('A', 'gas'), s.row('B', 'gas')], [212500, 287500])
  assert.deepEqual([s.row('A', 'co2Relief'), s.row('B', 'co2Relief')], [-10200, -13800])
  assert.deepEqual([s.total('A'), s.total('B'), s.landlord], [202300, 273700, 24000])
})
