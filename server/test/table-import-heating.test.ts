// Einlesen aus einer Tabelle (#695, Durchsicht 2, S4): eine abgeschlossene getrennte Heizkostenabrechnung (Weg d) sperrt
// Stände der Zähler der Heizkostenabrechnung darin und Mietverhältnisse, die sie berühren. Ohne Server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closedHeatingPeriods, heatingClosedForReading, heatingClosedForTenancy } from '../src/tableImport/heatingClosed.ts'
import type { PeriodKey } from '../../shared/types.ts'

const calendar = { startMonth: 1, changes: [] }
const units = [
  { id: 'u1', noConnection: [] },
  { id: 'u2', noConnection: [] },
  { id: 'u3', noConnection: ['waerme' as const] },
]
// Anlage A mit eigener Heizperiode ab Mai, versorgt u1; Anlage B ohne Liste (alle mit Anschluss), Rhythmus des Objekts.
const plants = [
  { id: 'A', periodStartMonth: 5, periodChanges: [], units: [{ unitId: 'u1' }] },
  { id: 'B', periodStartMonth: null, periodChanges: [], units: null },
]
const closed = [
  { plantId: 'A', period: '2024-05' as PeriodKey },
  { plantId: 'B', period: '2023-01' as PeriodKey },
  { plantId: 'weg', period: '2024-01' as PeriodKey },
]
const periods = closedHeatingPeriods(plants, closed, calendar)

test('Abgeschlossene Heizperioden je Anlage nach ihrem Rhythmus; eine unbekannte Anlage zählt nicht', () => {
  assert.deepEqual(periods.map((p) => [p.plantId, p.from, p.to]), [['A', '2024-05-01', '2025-04-30'], ['B', '2023-01-01', '2023-12-31']])
})

test('Ablesung: Heizkostenverteiler, Wärme- und Warmwasserzähler einer versorgten Wohnung oder jeder Zähler der Anlage im abgeschlossenen Zeitraum', () => {
  const at = (meter: Parameters<typeof heatingClosedForReading>[0], day: string) => heatingClosedForReading(meter, day, periods, plants, units)
  const hca = { type: 'hkv' as const, unitId: 'u1' }
  assert.equal(at(hca, '2024-05-01'), periods[0]?.label)
  assert.equal(at(hca, '2025-04-30'), periods[0]?.label, 'der Stichtag am Ende gehört dazu')
  assert.equal(at(hca, '2025-05-01'), null)
  assert.equal(at({ type: 'waerme', unitId: 'u1' }, '2024-12-31'), periods[0]?.label)
  // u2 versorgt nur B (ohne Liste), deren Abschluss 2023 betrifft.
  assert.equal(at({ type: 'hkv', unitId: 'u2' }, '2024-12-31'), null)
  assert.equal(at({ type: 'hkv', unitId: 'u2' }, '2023-06-30'), periods[1]?.label)
  // Kein Anschluss an die Wärme: B versorgt u3 nicht.
  assert.equal(at({ type: 'hkv', unitId: 'u3' }, '2023-06-30'), null)
  // Wärmezähler der Anlage selbst (ohne Wohnung).
  assert.equal(at({ type: 'waerme', unitId: null, heatingPlantId: 'A' }, '2024-12-31'), periods[0]?.label)
  // Warmwasserzähler der Wohnung verteilen den Warmwasseranteil (calc.ts, Töpfe `water`; HEAT_CAPTURE in shared/heating.ts).
  assert.equal(at({ type: 'warmwasser', unitId: 'u1' }, '2024-12-31'), periods[0]?.label)
  assert.equal(at({ type: 'warmwasser', unitId: 'u3' }, '2023-06-30'), null, 'eine nicht versorgte Wohnung')
  // Jeder Zähler der Anlage zählt mit, gleich welcher Art: Versorgung (Gaszähler „Sonstiges“), Wärme fürs Warmwasser, Wärme gesamt.
  assert.equal(at({ type: 'sonstig', unitId: null, heatingPlantId: 'A' }, '2024-12-31'), periods[0]?.label)
  assert.equal(at({ type: 'warmwasser', unitId: null, heatingPlantId: 'A' }, '2024-12-31'), periods[0]?.label)
  // Kaltwasser, Strom und Sonstiges einer Wohnung berührt die Heizkostenabrechnung nicht.
  assert.equal(at({ type: 'sonstig', unitId: 'u1' }, '2024-12-31'), null)
  assert.equal(at({ type: 'kaltwasser', unitId: 'u1' }, '2024-12-31'), null)
  assert.equal(at({ type: 'strom', unitId: 'u1' }, '2024-12-31'), null)
})

test('Mietverhältnis: berührt die Spanne einen abgeschlossenen Zeitraum einer Anlage der Wohnung, die Bezeichnung', () => {
  const at = (unitId: string, start: string, end: string | null) => heatingClosedForTenancy(unitId, { start, end }, periods, plants, units)
  assert.equal(at('u1', '2025-03-01', null), periods[0]?.label)
  assert.equal(at('u1', '2024-01-01', '2024-05-01'), periods[0]?.label)
  assert.equal(at('u1', '2025-05-01', null), null)
  assert.equal(at('u1', '2024-01-01', '2024-04-30'), null)
  // B versorgt u1 auch (ohne Liste): 2023 ist dort abgeschlossen.
  assert.equal(at('u1', '2023-06-01', '2023-12-31'), periods[1]?.label)
  assert.equal(at('u2', '2024-01-01', null), null)
  assert.equal(at('u2', '2023-12-31', null), periods[1]?.label)
  assert.equal(at('u3', '2023-01-01', null), null)
})
