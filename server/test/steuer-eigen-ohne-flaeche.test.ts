// Anlage V: Eine selbst genutzte Einheit ohne eingetragene Fläche (etwa eine Garage) nimmt den übrigen selbst genutzten Wohnungen ihren
// privaten Teil nicht (#1556). Von Hand gerechnet: 1.200 € im Jahr 2025, Wohnungen je 50 m².
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReport } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'

const YEAR = 2025
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const own = (id: string, areaM2: number): SnapshotUnit => unit(id, { areaM2, participates: false, selfUsed: true, selfPersons: 1 })
const tenancy = (unitId: string): SnapshotTenancy => ({ id: unitId.toLowerCase(), unitId, tenantName: unitId.toLowerCase(), persons: 1, personHistory: [], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 50000 }] })
const cost = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({ id: 'p', period: calendarPeriod(YEAR), category: 'Müllbeseitigung', description: 'p', amountCents: 120000, key: 'area', ...over })
const house = (units: SnapshotUnit[], rented: string[], item: SnapshotCostItem): SnapshotSource => ({ units, tenancies: rented.map(tenancy), costItems: [item], payments: [], closedSettlements: [], meters: [], readings: [] })
const itemOf = (s: SnapshotSource) => taxReport(snapshotOf(s, YEAR)).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
const split = (s: SnapshotSource): [number, number] => { const x = itemOf(s); return [x.privateCents, x.deductibleCents] }
// Die Abrechnung verteilt nichts: nach Geräten, aber kein Gerät erfasst.
const DEVICES: Partial<SnapshotCostItem> = { key: 'devices', deviceKind: 'smokeAlarm' }
const NOT_ALLOCABLE: Partial<SnapshotCostItem> = { category: 'Nicht umlagefähig' }

test('Eigene Garage ohne Fläche neben eigener und vermieteter Wohnung: Die eigene Wohnung bleibt privat', () => {
  // 1.200 € × 50 m² / 100 m² = 600 €. Die Garage zählt mit 0 m², ihr Teil bleibt ungekürzt.
  for (const over of [DEVICES, NOT_ALLOCABLE]) {
    const s = house([own('Garage', 0), own('B', 50), unit('C')], ['C'], cost(over))
    assert.deepEqual(split(s), [60000, 60000], over.key ?? over.category)
    assert.ok(itemOf(s).steps.some((x) => String(x.value).includes('Garage') && String(x.value).includes('keine Fläche')), 'Der Hinweis nennt die Einheit ohne Fläche')
  }
})

test('Nur selbst genutzte Einheiten, eine ohne Fläche: alles privat', () => {
  for (const over of [DEVICES, NOT_ALLOCABLE]) assert.deepEqual(split(house([own('Garage', 0), own('B', 50)], [], cost(over))), [120000, 0], over.key ?? over.category)
})

test('Hat keine selbst genutzte Einheit eine Fläche, bleibt es bei „nicht aufteilbar“', () => {
  for (const over of [DEVICES, NOT_ALLOCABLE]) {
    const s = house([own('Garage', 0), unit('C')], ['C'], cost(over))
    assert.deepEqual(split(s), [0, 120000], over.key ?? over.category)
    assert.ok(itemOf(s).steps.some((x) => String(x.value).startsWith('nicht aufteilbar')))
  }
})

test('Ohne die Garage, und mit eingetragener Fläche der Garage: wie bisher', () => {
  for (const over of [DEVICES, NOT_ALLOCABLE]) {
    assert.deepEqual(split(house([own('B', 50), unit('C')], ['C'], cost(over))), [60000, 60000])
    // Garage 20 m²: 1.200 € × 70 / 120 = 700 €.
    assert.deepEqual(split(house([own('Garage', 20), own('B', 50), unit('C')], ['C'], cost(over))), [70000, 50000])
  }
})
