// Handrechnungen zur eigenen Heizkostenabrechnung (#1340), weil der unabhängige Rechner (dayByDay.ts) die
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

test('F20: CO₂-Kosten nach dem Stufenmodell, 30 kg je m²: Vermieter 40 % (§ 5 Abs. 2 mit Anlage, § 7 Abs. 1 CO2KostAufG)', () => {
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

test('F21: Gas nach dem Brennwert abgerechnet, Wärme für das Warmwasser mal 1,11 (§ 9 Abs. 2 Satz 6 Nr. 1 HeizkostenV)', () => {
  const s = settle({
    units: [selfUnit('a', 60), selfUnit('b', 40)],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    devices: [heat('a', 6000), heat('b', 4000), water('a', 50), water('b', 150)],
    costItems: [gas(400000, { heatingTarget: 'both' })],
    plant: { heatGeneration: 'single' },
    row: { dhwMethod: 'volumeFormula', dhwUnmeasurable: true, dhwVolumeM3: 200, dhwTempC: 60 },
    delivery: { energyKwh: 50000, gasBasis: 'hs' },
  })
  // Q = 25.000 × 1,11 = 27.750 kWh von 50.000 kWh: 55,5 %. A 1.068,00 + 788,10, B 712,00 + 1.431,90.
  assert.deepEqual([s.total('A'), s.total('B'), s.landlord], [185610, 214390, 0])
})

test('F22: Eine Abrechnung, die nicht glatt aufgeht: einmal gerundet, der Restcent an den größten Rest', () => {
  const s = settle({
    units: [selfUnit('a', 50), selfUnit('b', 60), selfUnit('c', 70)],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C', 'c', '2020-01-01', null)],
    devices: [heat('a', 1000), heat('b', 1000), heat('c', 1000)],
    costItems: [gas(100000)],
    plant: noWater, row: { dhwMethod: null }, delivery: { energyKwh: 4000 },
  })
  // Genau 316,6667 / 333,3333 / 350,00 €; abgerundet fehlen 0,01 €, sie gehen an A.
  assert.deepEqual([s.total('A'), s.total('B'), s.total('C'), s.landlord], [31667, 33333, 35000, 0])
})

test('F23: Die Stufentabelle des CO2KostAufG, jede Stufe an beiden Rändern, und die Rundung auf eine Nachkommastelle (§ 5 mit Anlage)', () => {
  // kg CO₂ je m² und Jahr → Anteil des Vermieters in Prozent, wie die Anlage sie nennt.
  const TABLE: [number, number][] = [
    [0.1, 0], [11.9, 0], [12, 10], [16.9, 10], [17, 20], [21.9, 20], [22, 30], [26.9, 30], [27, 40], [31.9, 40],
    [32, 50], [36.9, 50], [37, 60], [41.9, 60], [42, 70], [46.9, 70], [47, 80], [51.9, 80], [52, 95], [80, 95],
    // § 5 Abs. 1: auf eine Nachkommastelle gerundet.
    [11.94, 0], [11.96, 10], [31.94, 40], [31.96, 50],
  ]
  for (const [kgPerM2, landlordPercent] of TABLE) {
    const s = settle({
      units: [selfUnit('a', 500), selfUnit('b', 500)],
      tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
      devices: [heat('a', 10000), heat('b', 10000)],
      costItems: [gas(1000000)],
      plant: noWater, row: { dhwMethod: null, heatConsumptionPct: 50 },
      delivery: { energyKwh: 90000, emissionsKg: Math.round(kgPerM2 * 1000), co2CostCents: 100000 },
    })
    const landlord = 1000 * landlordPercent
    assert.deepEqual([s.landlord, s.row('A', 'co2Relief'), s.row('B', 'co2Relief')], [landlord, landlord === 0 ? 0 : -landlord / 2, landlord === 0 ? 0 : -landlord / 2], `${kgPerM2} kg je m²: Vermieter ${landlordPercent} %`)
    assert.deepEqual([s.total('A'), s.total('B')], [500000 - landlord / 2, 500000 - landlord / 2], `${kgPerM2} kg je m²`)
  }
})
