// #1022: Gaszähler zählen meist in m³, die Rechnung des Versorgers nennt kWh (m³ × Zustandszahl × Abrechnungsbrennwert,
// DVGW G 685). Steht der Versorgungszähler einer Gasheizung in kWh, ergeben seine Stände aber rund ein Zehntel der kWh
// der Rechnung, zählt er vermutlich in m³; steht er in m³ und ergibt fast genau die kWh der Rechnung, stehen die Stände
// vermutlich in kWh. Ein Hinweis mit Bezug auf den Zähler, kein Betrag ändert sich.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { gasUnitSuspicion } from '../src/gasMeterUnit.ts'
import { snapshotFor, type SnapshotCostItem, type SnapshotHeatingPlant } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { periodKey, periodOfKey } from '../../shared/period.ts'
import type { BillingPeriod, FuelDelivery, HeatingEnergy, Meter, PeriodRules, PersonEntry } from '../../shared/types.ts'

const MAI: PeriodRules = { startMonth: 5, changes: [] }
const P = (key: string): BillingPeriod => periodOfKey(MAI, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)
type Quelle = Parameters<typeof snapshotFor>[0]

const anlage = (energy: HeatingEnergy = 'gas'): SnapshotHeatingPlant & { propertyId: string } => ({
  id: 'hp', name: 'Gas', energy, method: 'manual', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
  propertyId: 'objekt-1',
})
const lieferung = (over: Partial<FuelDelivery> = {}): FuelDelivery => ({
  id: 'd', plantId: 'hp', label: 'Gas 2025/2026', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-03-15', invoiceTo: '2026-03-14', unitId: null,
  amountCents: null, quantity: null, quantityUnit: null, energyKwh: 15000, gasBasis: 'hs', heatingValue: null, fuelGrade: null, emissionsKg: null, co2CostCents: null,
  emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null, ...over,
})
const position: SnapshotCostItem & { propertyId: string } = {
  id: 'gas', propertyId: 'objekt-1', period: periodKey('2025-05'), category: HEATING_CATEGORY, description: 'Gas', amountCents: 650000, key: 'area',
  heatingPlantId: 'hp', fuelDeliveryId: 'd',
}
const zaehler = (unit: string): Meter => ({ id: 'gz', propertyId: 'objekt-1', unitId: null, name: 'Gaszähler Keller', type: 'sonstig', unit, heatingPlantId: 'hp', heatingRole: 'supply' })
// 1.450 m³ über die Rechnung (15.03.2025 bis 14.03.2026): 15.000 kWh ÷ 1.450 ≈ 10,3 kWh je m³
const staende = (delta = 1450): Quelle['readings'] => [
  { meterId: 'gz', date: '2025-03-14', value: 10000 },
  { meterId: 'gz', date: '2026-03-14', value: 10000 + delta },
]
const mieter = (id: string, unitId: string) => ({
  id, unitId, tenantName: `Mieter ${unitId.toUpperCase()}`, persons: 1, personHistory: [] as PersonEntry[], start: '2020-01-01', end: null as string | null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
function quelle(over: Partial<Quelle> = {}): Quelle {
  return {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: MAI }],
    units: [
      { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' },
      { id: 'b', name: 'B', areaM2: 40, participates: true, propertyId: 'objekt-1' },
    ],
    tenancies: [mieter('ta', 'a'), mieter('tb', 'b')],
    costItems: [position],
    meters: [zaehler('kWh')], readings: staende(), payments: [], closedSettlements: [],
    heatingPlants: [anlage()],
    fuelDeliveries: [lieferung()],
    ...over,
  }
}
const settle = (over: Partial<Quelle> = {}): ComputedSettlement => computeSettlement(snapshotFor(quelle(over), 'objekt-1', P('2025-05')))
const gasNotices = (r: ComputedSettlement) => r.notices.filter((n) => n.code.startsWith('meter.gas-unit'))
const shares = (r: ComputedSettlement) => r.statements.map((st) => st.totalShareCents)

test('Gaszähler in kWh, Stände rund ein Zehntel der Rechnung: Hinweis „Zählt der Gaszähler in m³?“ am Zähler', () => {
  const r = settle()
  const [n, ...rest] = gasNotices(r)
  assert.equal(rest.length, 0)
  assert.ok(n, `kein Hinweis, sondern: ${r.notices.map((x) => x.code).join(', ')}`)
  assert.equal(n.code, 'meter.gas-unit-m3')
  assert.equal(n.level, 'hint')
  assert.equal(n.title, 'Zählt der Gaszähler in m³?')
  assert.deepEqual(n.subject, { kind: 'meter', id: 'gz' })
  assert.match(n.text, /„Gaszähler Keller“/)
  assert.match(n.text, /1\.450 kWh/)
  assert.match(n.text, /15\.000 kWh/)
  assert.match(n.text, /„Gas 2025\/2026“/)
  assert.match(n.text, /m³/)
})

test('ohne Einheit am Gaszähler und rund ein Zehntel: derselbe Hinweis, die Einheit fehlt', () => {
  const [n] = gasNotices(settle({ meters: [zaehler('')] }))
  assert.equal(n?.code, 'meter.gas-unit-m3')
  assert.match(n?.text ?? '', /keine Einheit/)
})

test('Gaszähler in m³ mit rund einem Zehntel ist der Normalfall: kein Hinweis; die Menge auch aus `quantity` in kWh', () => {
  assert.deepEqual(gasNotices(settle({ meters: [zaehler('m³')] })), [])
  assert.deepEqual(gasNotices(settle({ meters: [zaehler('m3')] })), [])
  const ausMenge = settle({ fuelDeliveries: [lieferung({ energyKwh: null, quantity: 15000, quantityUnit: 'kWh' })] })
  assert.equal(gasNotices(ausMenge)[0]?.code, 'meter.gas-unit-m3')
})

test('Gaszähler in m³, Stände fast gleich den kWh der Rechnung: Hinweis „Zählt der Gaszähler in kWh?“', () => {
  const [n] = gasNotices(settle({ meters: [zaehler('m³')], readings: staende(14800) }))
  assert.equal(n?.code, 'meter.gas-unit-kwh')
  assert.equal(n?.title, 'Zählt der Gaszähler in kWh?')
  assert.deepEqual(n?.subject, { kind: 'meter', id: 'gz' })
})

test('kein Hinweis: passende Einheit, keine Heizung mit Gas, Stände nicht über die ganze Rechnung, Rechnung ohne kWh, Schätzung', () => {
  assert.deepEqual(gasNotices(settle({ readings: staende(14800) })), [], 'kWh und gleiche Menge passt')
  assert.deepEqual(gasNotices(settle({ heatingPlants: [anlage('districtHeating')] })), [], 'Fernwärme zählt in kWh')
  assert.deepEqual(gasNotices(settle({ readings: [{ meterId: 'gz', date: '2025-06-01', value: 10000 }, { meterId: 'gz', date: '2026-03-14', value: 11450 }] })), [])
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [lieferung({ energyKwh: null })] })), [])
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [lieferung({ energyKwh: null, quantity: 1450, quantityUnit: 'm3' })] })), [])
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [lieferung({ estimated: true, amountCents: 1000 })] })), [])
  assert.deepEqual(gasNotices(settle({ readings: staende(3000) })), [], 'Faktor 5 liegt außerhalb von Brennwert mal Zustandszahl')
})

test('der Hinweis ändert keinen Betrag', () => {
  const mit = settle()
  const ohne = settle({ meters: [zaehler('m³')] })
  assert.deepEqual(shares(mit), shares(ohne))
  assert.equal(mit.landlord.totalCents, ohne.landlord.totalCents)
})

// Durchsicht #1022, Soll 2 und 3 sowie Kann: Text ohne Bezeichnung, Grenzfälle, Sparte, Text des Rückwegs.
test('Lieferung ohne Bezeichnung: der Zeitraum steht einmal', () => {
  const [n] = gasNotices(settle({ fuelDeliveries: [lieferung({ label: '' })] }))
  assert.match(n?.text ?? '', /für die Rechnung vom 15\.03\.2025–14\.03\.2026 1\.450/)
  assert.doesNotMatch(n?.text ?? '', /„15\.03\.2025/)
})

test('kein Hinweis: zwei Versorgungszähler, Rechnung außerhalb des Zeitraums, kWh nicht positiv, Zähler der Sparte Wärme', () => {
  const zweiter: Meter = { ...zaehler('kWh'), id: 'gz2', name: 'Gaszähler 2' }
  assert.deepEqual(gasNotices(settle({ meters: [zaehler('kWh'), zweiter] })), [])
  const alt = lieferung({ invoiceFrom: '2023-03-15', invoiceTo: '2024-03-14' })
  const altStaende: Quelle['readings'] = [{ meterId: 'gz', date: '2023-03-14', value: 5000 }, { meterId: 'gz', date: '2024-03-14', value: 6450 }]
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [alt], readings: altStaende })), [])
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [lieferung({ energyKwh: 0 })] })), [])
  assert.deepEqual(gasNotices(settle({ fuelDeliveries: [lieferung({ energyKwh: -15000, creditNoteKind: 'standalone' })] })), [])
  // Ein Wärmezähler als Versorgungszähler ist kein Gaszähler; der Text spräche sonst von einem.
  assert.deepEqual(gasNotices(settle({ meters: [{ ...zaehler('kWh'), type: 'waerme' }] })), [])
})

test('zwei passende Rechnungen: ein Hinweis je Zähler', () => {
  const zweite = lieferung({ id: 'd2', label: 'Gas Nachtrag', invoiceFrom: '2025-06-01', invoiceTo: '2025-08-31', energyKwh: 2000 })
  const r = settle({ fuelDeliveries: [lieferung(), zweite], readings: [...staende(), { meterId: 'gz', date: '2025-05-31', value: 10300 }, { meterId: 'gz', date: '2025-08-31', value: 10500 }] })
  assert.equal(gasNotices(r).length, 1)
})

test('Rückweg mit Heizwert (`gasBasis: hi`, rund 0,9): Hinweis „in kWh?“, und der Satz nennt die Einheit kWh', () => {
  const [n] = gasNotices(settle({ meters: [zaehler('m³')], readings: staende(16500), fuelDeliveries: [lieferung({ gasBasis: 'hi' })] }))
  assert.equal(n?.code, 'meter.gas-unit-kwh')
  assert.match(n?.text ?? '', /stellen Sie die Einheit auf der Seite Zähler auf kWh/)
})

test('Grenzen der Spannen (gasUnitSuspicion)', () => {
  assert.equal(gasUnitSuspicion('kWh', 7000, 1000), 'm3')
  assert.equal(gasUnitSuspicion('kWh', 13000, 1000), 'm3')
  assert.equal(gasUnitSuspicion('kWh', 6990, 1000), null)
  assert.equal(gasUnitSuspicion('kWh', 13010, 1000), null)
  assert.equal(gasUnitSuspicion('m³', 700, 1000), 'kWh')
  assert.equal(gasUnitSuspicion('m³', 1400, 1000), 'kWh')
  assert.equal(gasUnitSuspicion('m³', 690, 1000), null)
  assert.equal(gasUnitSuspicion('m³', 1410, 1000), null)
  assert.equal(gasUnitSuspicion('kWh', 0, 1000), null)
  assert.equal(gasUnitSuspicion('kWh', 10000, 0), null)
})
