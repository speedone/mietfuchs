// Umsatzsteuer der Gegenbuchungen beim Vermieter (#316, Umbau nach S1-6e, Commit 5): Ein Übertrag aus einer anderen
// Heizperiode und die Übertragsposten des Vorrats tragen Steuer; ihre Gegenbuchung beim Vermieter trug bisher keine, und die
// Summe der Steuer über Übertrag und Gegenbuchung ging nicht auf 0. Fälle aus calc-fuel.test.ts (Gasrechnung über zwei
// Heizperioden) und vat-heizung-abgeleitet.test.ts (Heizöl im Vorrat), hier mit Steuer an den Positionen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor, snapshotOf, type SnapshotCostItem, type SnapshotHeatingPlant } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import type { BillingPeriod, FuelDelivery, PeriodRules, PersonEntry } from '../../shared/types.ts'
import type { StockDeliveryInput, StockPeriodInput } from '../src/fuelStock.ts'

// Σ Steuer aller Zeilen (Mieter und Vermieter), deren Kennung mit `prefix` beginnt.
const vatSum = (r: ComputedSettlement, prefix: string): number =>
  [...r.statements.flatMap((st) => st.rows), ...r.landlord.rows].filter((row) => row.costItemId.startsWith(prefix)).reduce((a, row) => a + (row.inputVatCents ?? 0), 0)
const counterVat = (r: ComputedSettlement, id: string): number | undefined =>
  (r.landlord.rows.find((row) => row.costItemId === id) ?? assert.fail(`keine Gegenbuchung ${id}`)).inputVatCents

// ---------- Übertrag einer Gasrechnung (wie calc-fuel.test.ts) ----------
const MAI: PeriodRules = { startMonth: 5, changes: [] }
const P = (key: string): BillingPeriod => periodOfKey(MAI, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)
type Quelle = Parameters<typeof snapshotFor>[0]
const anlage: SnapshotHeatingPlant & { propertyId: string } = {
  id: 'hp', name: 'Gas', energy: 'gas', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
  propertyId: 'objekt-1',
}
const lieferung: FuelDelivery = {
  id: 'd', plantId: 'hp', label: 'Gas 2025/2026', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-03-15', invoiceTo: '2026-03-14', unitId: null,
  amountCents: null, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: null, co2CostCents: null,
  emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null,
}
const gas = (vat: number | undefined): SnapshotCostItem & { propertyId: string } => ({
  id: 'gas', propertyId: 'objekt-1', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: 'Gas', amountCents: 650000, key: 'area',
  heatingPlantId: 'hp', fuelDeliveryId: 'd', ...(vat !== undefined ? { inputVatCents: vat } : {}),
})
const mieter = (id: string, unitId: string) => ({
  id, unitId, tenantName: `Mieter ${unitId.toUpperCase()}`, persons: 1, personHistory: [] as PersonEntry[], start: '2020-01-01', end: null as string | null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const quelle = (vat: number | undefined): Quelle => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: MAI }],
  units: [
    { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' },
    { id: 'b', name: 'B', areaM2: 40, participates: true, propertyId: 'objekt-1' },
  ],
  tenancies: [mieter('ta', 'a'), mieter('tb', 'b')],
  costItems: [gas(vat)],
  meters: [], readings: [], payments: [], closedSettlements: [],
  heatingPlants: [anlage],
  fuelDeliveries: [lieferung],
})
const settleGas = (key: string, vat: number | undefined) => computeSettlement(snapshotFor(quelle(vat), 'objekt-1', P(key)))

test('Übertrag einer Gasrechnung mit Steuer: Σ Steuer über Übertrag und Gegenbuchung ist 0, in beiden Heizperioden', () => {
  // Gas 6.500,00 € mit 1.037,82 € Steuer (19/119); der Anteil für 2024/2025 ist 983,39 € (151,29 ‰).
  for (const key of ['2025-05', '2024-05']) {
    const r = settleGas(key, 103782)
    const other = key === '2025-05' ? '2024-05' : '2025-05'
    const id = `fuel:d:${key}:${other}`
    assert.notEqual(vatSum(r, `${id}:`), 0, `${key}: der Übertrag trägt Steuer`)
    assert.equal(counterVat(r, id), -vatSum(r, `${id}:`), `${key}: die Gegenbuchung trägt dieselbe Steuer mit anderem Vorzeichen`)
    assert.equal(vatSum(r, id), 0, key)
  }
  // Die Rechnung über beide Heizperioden: Σ Steuer aller Zeilen = Steuer der Position.
  const h = settleGas('2025-05', 103782)
  const h1 = settleGas('2024-05', 103782)
  const all = (r: ComputedSettlement) => [...r.statements.flatMap((st) => st.rows), ...r.landlord.rows].reduce((a, row) => a + (row.inputVatCents ?? 0), 0)
  assert.equal(all(h) + all(h1), 103782)
})

test('Übertrag ohne Steuer an der Position: Gegenbuchung ohne Feld (vat-neutral)', () => {
  const r = settleGas('2025-05', undefined)
  assert.equal('inputVatCents' in (r.landlord.rows.find((row) => row.costItemId === 'fuel:d:2025-05:2024-05') ?? assert.fail('keine Gegenbuchung')), false)
})

// ---------- Vorrat (wie vat-heizung-abgeleitet.test.ts, M1) ----------
const Y = calendarYearPeriod(2025)
const unit = (id: string) => ({ id, name: id, areaM2: 100, participates: true, kind: 'wohnung' })
const ten = (id: string, u: string) => ({
  id, unitId: u, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [{ from: '2020-01', monthlyCents: 0 }], prepaymentOverrides: {}, baseRents: [],
})
const lief = (id: string, date: string, q: number, c: number, vatCents: number): StockDeliveryInput =>
  ({ id, label: id, date, invoiceDate: date, quantity: q, quantityUnit: 'l', costCents: c, emissionsKg: 0, co2Cents: 0, vatCents })
const vorrat = (endsOn: string | null): StockPeriodInput => ({
  key: Y.key, label: '2025', from: Y.from, to: Y.to, unit: 'l',
  ownOpening: { quantity: 2000, costCents: 238000, emissionsKg: 0, co2Cents: 0, invoicedBefore2023: true, vatCents: 38000 },
  closingQuantity: 1800, closingMeasuredOn: endsOn ?? '2025-12-31', deliveries: [lief('d1', '2025-03-15', 3000, 357000, 57000), lief('d2', '2025-10-10', 2000, 238000, 38000)],
  laterDeliveries: [], frozenClosing: null,
})
const oel = (id: string, a: number, d: string, vat: number) => ({
  id, period: Y.key, category: HEATING_CATEGORY, description: id, amountCents: a, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: d, inputVatCents: vat,
})
function settleOil(endsOn: string | null) {
  const src = { units: [unit('a'), unit('b'), unit('c')], tenancies: [ten('ta', 'a'), ten('tb', 'b'), ten('tc', 'c')], costItems: [oel('r1', 357000, 'd1', 57000), oel('r2', 238000, 'd2', 38000)], meters: [], readings: [], payments: [], closedSettlements: [] }
  const plant = { id: 'hp', name: 'Öl', energy: 'oil', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null, ...(endsOn ? { endsOn } : {}) }
  // Der Schnappschuss von Hand wie in vat-heizung-abgeleitet.test.ts; die Typen des Modells deckt er nicht ab.
  const s = { ...snapshotOf(src as never, 2025), heatingPlants: [plant], co2Statements: [], stockChains: [{ plantId: 'hp', period: Y.key, chain: [vorrat(endsOn)] }] }
  return computeSettlement(s as never)
}

test('Vorrat mit Steuer: Gegenbuchung −(Steuer Anfang − Steuer Ende), Σ über die Übertragsposten und die Gegenbuchung ist 0', () => {
  const r = settleOil(null)
  // Anfangsbestand 2.380,00 mit 380,00, Endbestand 2.142,00 mit 342,00: Gegenbuchung −(380,00 − 342,00) = −38,00.
  assert.equal(counterVat(r, 'stock:hp:2025-01'), -3800)
  assert.equal(vatSum(r, 'stock:hp:2025-01'), 0)
})

test('Vorrat einer stillgelegten Anlage: Gegenbuchung −Steuer Anfang, Restbestand +Steuer Ende, Σ ist 0', () => {
  const r = settleOil('2025-12-31')
  assert.equal(counterVat(r, 'stock:hp:2025-01'), -38000)
  assert.equal(counterVat(r, 'stock:hp:2025-01:remaining'), 34200)
  assert.equal(vatSum(r, 'stock:hp:2025-01'), 0)
})

// Durchsicht B2: Ohne Steuer ist `netVat` null. Gleicht sich der Vorrat aus (Anfang = Ende, keine Lieferung), entstand mit
// `netVat !== 0` eine Gegenbuchung über 0,00 € beim Vermieter, die es vorher nicht gab (vat-neutral).
test('Vorrat ohne Steuer, Anfang gleich Ende, keine Lieferung: keine Gegenbuchung beim Vermieter (vat-neutral)', () => {
  const chain: StockPeriodInput = {
    key: Y.key, label: '2025', from: Y.from, to: Y.to, unit: 'l',
    ownOpening: { quantity: 2000, costCents: 238000, emissionsKg: 5352.6, co2Cents: 0, invoicedBefore2023: true },
    closingQuantity: 2000, closingMeasuredOn: '2025-12-31', deliveries: [], laterDeliveries: [], frozenClosing: null,
  }
  const wartung = { id: 'w', period: Y.key, category: HEATING_CATEGORY, description: 'Wartung', amountCents: 20000, key: 'area', heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: null }
  const src = { units: [unit('a'), unit('b')], tenancies: [ten('ta', 'a'), ten('tb', 'b')], costItems: [wartung], meters: [], readings: [], payments: [], closedSettlements: [] }
  const plant = { id: 'hp', name: 'Öl', energy: 'oil', method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null }
  const s = { ...snapshotOf(src as never, 2025), heatingPlants: [plant], stockChains: [{ plantId: 'hp', period: Y.key, chain: [chain] }] }
  const r = computeSettlement(s as never)
  assert.deepEqual(r.landlord.rows.filter((row) => row.costItemId.startsWith('stock:')).map((row) => [row.costItemId, row.totalCents]), [])
})
