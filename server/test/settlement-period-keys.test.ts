// Die Auswahl der Zeiträume, die Betriebskosten je m² (#1101) und Ergebnisse über die Jahre (#1109) teilen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settlementPeriodKeysOf } from '../src/settlementPeriodKeys.ts'

test('Zeiträume aus Kostenpositionen und Abschlüssen: jeder einmal, ältester zuerst, Unlesbares fällt weg', () => {
  const keys = settlementPeriodKeysOf({
    property: {},
    costItems: [{ period: '2025-01' }, { period: '2023-01' }, { period: '2025-01', heatingPlantId: null }, { period: 'kaputt' }],
    plants: [],
    closed: [{ period: '2024-01' }, { period: '2023-01' }, { period: '' }],
  })
  assert.deepEqual(keys, ['2023-01', '2024-01', '2025-01'])
})

test('ohne Kostenposition und Abschluss kein Zeitraum', () => {
  assert.deepEqual(settlementPeriodKeysOf({ property: {}, costItems: [], plants: [], closed: [] }), [])
})
