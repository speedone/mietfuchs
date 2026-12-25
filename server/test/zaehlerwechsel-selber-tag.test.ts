// Zwei Zählerwechsel am selben Tag (#1361): Der Verbrauch hängt nicht daran, in welcher Reihenfolge sie eingetragen
// wurden. Die Wechsel eines Tages werden verkettet: Der Endstand des alten Geräts schließt an den neuen Stand des
// vorigen Wechsels an. Ist das nicht eindeutig, bleibt die gespeicherte Reihenfolge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { consumptionInPeriod, meterSegments } from '../src/calc.ts'
import { readingsUsedFor } from '../src/calibration.ts'
import { measuredBetween, sortReadings, type SelfReading } from '../src/heating.ts'
import type { SnapshotReading } from '../src/snapshot.ts'
import { orderReadings } from '../../shared/readingOrder.ts'
import { tariffReadings } from '../../shared/tariffs.ts'
import { makeRng } from '../testing/taxStock.ts'

const stand = (date: string, value: number, over: Partial<SnapshotReading> = {}): SnapshotReading => ({ meterId: 'm', date, value, ...over })
const swap = (date: string, oldEndValue: number, value: number, over: Partial<SnapshotReading> = {}): SnapshotReading => stand(date, value, { replacement: true, oldEndValue, ...over })
const year = (readings: SnapshotReading[]): number => consumptionInPeriod(readings, '2025-01-01', '2025-12-31')
const codes = (readings: SnapshotReading[]): string[] => meterSegments(readings).notices.map((n) => n.code)

// Das Beispiel aus dem Issue: Stand 1.000, am 01.07. Wechsel A (Endstand 1.300, neu 0) und Wechsel B (Endstand 0, neu
// 500), Stand 750 am Jahresende. 300 + 0 + 250 = 550.
const A = swap('2025-07-01', 1300, 0)
const B = swap('2025-07-01', 0, 500)
const FIRST = stand('2024-12-31', 1000)
const LAST = stand('2025-12-31', 750)

test('Zwei Wechsel am selben Tag: derselbe Verbrauch in beiden Reihenfolgen der Eingabe, ohne Hinweis', () => {
  assert.equal(year([FIRST, A, B, LAST]), 550)
  assert.equal(year([FIRST, B, A, LAST]), 550, 'umgekehrt eingetragen ergab es -250')
  assert.deepEqual(codes([FIRST, B, A, LAST]), [])
  assert.deepEqual(meterSegments([FIRST, B, A, LAST]).segments, meterSegments([FIRST, A, B, LAST]).segments)
  // Auch wenn der Bestand ganz ungeordnet ankommt
  assert.equal(year([LAST, B, FIRST, A]), 550)
})

test('Drei Wechsel am selben Tag und eine gewöhnliche Ablesung daneben', () => {
  const C = swap('2025-07-01', 500, 20)
  const end = stand('2025-12-31', 120)
  for (const order of [[A, B, C], [C, B, A], [B, C, A], [C, A, B]]) assert.equal(year([FIRST, ...order, end]), 300 + 0 + 0 + 100, order.map((r) => r.value).join())
  // Eine Ablesung ohne Wechsel am selben Tag behält ihren Platz in der gespeicherten Reihenfolge.
  const plain = stand('2025-07-01', 1300)
  assert.deepEqual(orderReadings([FIRST, plain, B, A, LAST]), [FIRST, plain, A, B, LAST])
})

test('Nicht eindeutig: Es bleibt die gespeicherte Reihenfolge, mit den Hinweisen wie bisher', () => {
  // Keine Kette: Kein Endstand schließt an einen neuen Stand an.
  const x = swap('2025-07-01', 1300, 0)
  const y = swap('2025-07-01', 40, 500)
  assert.deepEqual(orderReadings([FIRST, y, x, LAST]), [FIRST, y, x, LAST])
  assert.deepEqual(orderReadings([FIRST, x, y, LAST]), [FIRST, x, y, LAST])
  // Beide Ketten gehen auf: zweimal von 0 auf 0.
  const z1 = swap('2025-07-01', 0, 0)
  const z2 = swap('2025-07-01', 0, 0, { estimated: true })
  assert.deepEqual(orderReadings([FIRST, z2, z1, LAST]), [FIRST, z2, z1, LAST])
  // Ein Wechsel ohne Endstand nimmt an der Kette nicht teil.
  const open = stand('2025-07-01', 500, { replacement: true })
  assert.deepEqual(orderReadings([FIRST, open, A, LAST]), [FIRST, open, A, LAST])
  // Ein Wechsel allein und Wechsel an verschiedenen Tagen bleiben, wie sie sind.
  assert.deepEqual(orderReadings([LAST, A, FIRST]), [FIRST, A, LAST])
  const later = swap('2025-08-01', 0, 500)
  assert.deepEqual(orderReadings([FIRST, later, A, LAST]), [FIRST, A, later, LAST])
})

test('Zwei Tarife: Die Kette verlangt beide Stände, HT und NT ergeben dieselbe Reihenfolge wie die Summe', () => {
  // Summe und NT: von 1.300 (NT 400) auf 0 (NT 0), dann von 0 (NT 0) auf 500 (NT 100)
  const a = swap('2025-07-01', 1300, 0, { lowValue: 0, oldEndLowValue: 400 })
  const b = swap('2025-07-01', 0, 500, { lowValue: 100, oldEndLowValue: 0 })
  const first = stand('2024-12-31', 1000, { lowValue: 300 })
  const last = stand('2025-12-31', 750, { lowValue: 180 })
  const mixed = [first, b, a, last]
  assert.equal(year(mixed), 550)
  assert.equal(year(tariffReadings(mixed, 'low')), 100 + 0 + 80)
  assert.equal(year(tariffReadings(mixed, 'high')), 200 + 0 + 170)
  // Passt die Summe, aber nicht NT, ist es keine Kette.
  const wrongLow = swap('2025-07-01', 0, 500, { lowValue: 100, oldEndLowValue: 7 })
  assert.deepEqual(orderReadings([first, wrongLow, a, last]), [first, wrongLow, a, last])
})

// Die Ablesungen, aus denen der Verbrauch eines Zeitraums entsteht (Verbrauch je Wohnung, Eichfrist): Endet der Zeitraum
// vor dem Tag der Wechsel, gehört der erste Wechsel der Kette dazu (sein Endstand schließt den Zeitraum), beginnt er
// danach, der letzte (sein neuer Stand ist der Anfang). Umgekehrt eingetragen war es je der falsche.
test('Ablesungen eines Zeitraums neben dem Tag der Wechsel: der erste Wechsel der Kette davor, der letzte danach', () => {
  for (const order of [[FIRST, A, B, LAST], [FIRST, B, A, LAST]]) {
    assert.deepEqual(readingsUsedFor(order, { from: '2025-01-01', to: '2025-05-31' }), [FIRST, A], 'Zeitraum vor den Wechseln')
    assert.deepEqual(readingsUsedFor(order, { from: '2025-08-01', to: '2025-12-31' }), [B, LAST], 'Zeitraum nach den Wechseln')
    assert.deepEqual(meterSegments(readingsUsedFor(order, { from: '2025-01-01', to: '2025-05-31' })).notices, [])
  }
})

// Die eigene Heizkostenabrechnung summiert von Ablesung zu Ablesung; über beide Wechsel hinweg ist die Summe in jeder
// Reihenfolge dieselbe. Fällt aber eine Grenze der Heizperiode auf den Tag, beginnt sie mit der ersten Ablesung des Tages,
// und das muss der erste Wechsel der Kette sein: ab dort 0 + 250, umgekehrt eingetragen waren es 800 + 750.
test('Eigene Heizkostenabrechnung: Grenze am Tag der beiden Wechsel, derselbe Verbrauch in beiden Reihenfolgen', () => {
  const self = (r: SnapshotReading): SelfReading => ({ meterId: r.meterId, date: r.date, value: r.value, ...(r.replacement ? { replacement: true, oldEndValue: r.oldEndValue ?? null } : {}) })
  for (const order of [[FIRST, A, B, LAST], [FIRST, B, A, LAST]]) {
    const sorted = sortReadings(order.map(self))
    const [from, to] = [sorted[0], sorted[sorted.length - 1]]
    const atSwap = sorted.find((r) => r.date === '2025-07-01')
    if (!from || !to || !atSwap) assert.fail('keine Ablesungen')
    assert.deepEqual(measuredBetween(sorted, from, to), { value: 550 })
    assert.deepEqual(measuredBetween(sorted, atSwap, to), { value: 250 })
    assert.deepEqual(measuredBetween(sorted, from, atSwap), { value: 300 })
  }
})

test('Invariante: Die Reihenfolge der Eingabe ändert den Verbrauch nicht, über zufällige Zähler mit Wechseln am selben Tag', () => {
  const rnd = makeRng(1361)
  const int = (n: number): number => Math.floor(rnd() * n)
  let sameDay = 0
  for (let seed = 0; seed < 400; seed++) {
    // Ein Zähler über das Jahr: Stände an zufälligen Tagen, an manchen Tagen ein bis drei Wechsel hintereinander. Die
    // Stände sind krumm genug, dass nur die wirkliche Reihenfolge eine Kette ist.
    const days = [...new Set(Array.from({ length: 3 + int(6) }, () => 1 + int(360)))].sort((a, b) => a - b)
    const dayOf = (n: number): string => new Date(Date.UTC(2025, 0, n)).toISOString().slice(0, 10)
    let value = 100 + int(900) + int(1000) / 1000
    const truth: SnapshotReading[] = [stand('2024-12-31', value)]
    let expected = 0
    for (const n of days) {
      const swaps = int(3) === 0 ? 1 + int(3) : 0
      const used = 1 + int(500) + int(1000) / 1000
      expected += used
      value += used
      if (swaps === 0) { truth.push(stand(dayOf(n), value)); continue }
      if (swaps > 1) sameDay++
      for (let k = 0; k < swaps; k++) {
        const fresh = int(50) + (seed * 7 + k * 13 + n) / 1000 + 0.0005
        truth.push(swap(dayOf(n), value, fresh))
        value = fresh
      }
    }
    truth.push(stand('2025-12-31', value += 10))
    expected += 10
    const total = (rs: SnapshotReading[]): number => Math.round(consumptionInPeriod(rs, '2025-01-01', '2025-12-31') * 1e6) / 1e6
    const want = Math.round(expected * 1e6) / 1e6
    assert.equal(total(truth), want, `Startwert ${seed}, wie eingetragen`)
    for (let k = 0; k < 4; k++) {
      const shuffled = truth.map((r) => ({ r, key: rnd() })).sort((a, b) => a.key - b.key).map((x) => x.r)
      assert.equal(total(shuffled), want, `Startwert ${seed}, gemischt`)
      assert.deepEqual(codes(shuffled), [], `Startwert ${seed}: kein Hinweis`)
    }
  }
  assert.ok(sameDay > 30, `${sameDay} Tage mit mehreren Wechseln`)
})
