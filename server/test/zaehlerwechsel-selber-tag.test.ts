// Zwei Zählerwechsel am selben Tag (#1361): Der Verbrauch hängt nicht daran, in welcher Reihenfolge sie eingetragen
// wurden. Die Wechsel eines Tages werden verkettet: Der Endstand des alten Geräts schließt an den neuen Stand des
// vorigen Wechsels an. Ist das nicht eindeutig, bleibt die gespeicherte Reihenfolge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { consumptionInPeriod, meterSegments } from '../src/kernel/readings.ts'
import { readingsUsedFor } from '../src/calibration.ts'
import { measuredBetween, sortReadings, type SelfReading } from '../src/heating.ts'
import type { SnapshotReading } from '../src/snapshot.ts'
import { meterQuantity } from '../src/fuel.ts'
import { latestOf, orderReadings } from '../../shared/readingOrder.ts'
import { latestReading, readingQuestions } from '../../shared/readingQuestion.ts'
import { replacementUndo } from '../../shared/meterReplacement.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { lastReadingOf } from '../../shared/meterState.ts'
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
  // Eine Ablesung ohne Wechsel am selben Tag behält ihren Platz, und sie ist kein Rand: Steht sie vor den Wechseln und passt
  // zum Tag davor, springt am Rand nichts zurück, und der Tag bleibt, wie er gespeichert ist (wie in 0.29.0).
  const plain = stand('2025-07-01', 1300)
  assert.deepEqual(orderReadings([FIRST, plain, B, A, LAST]), [FIRST, plain, B, A, LAST])
  // Steht sie nach den Wechseln, beginnt der Tag mit einem Wechsel, und der Rand springt zurück: umgestellt.
  const after = stand('2025-07-01', 500)
  assert.deepEqual(orderReadings([FIRST, B, A, after, LAST]), [FIRST, A, B, after, LAST])
})

test('Nicht eindeutig: Es bleibt die gespeicherte Reihenfolge, mit den Hinweisen wie bisher', () => {
  // Kein Ergebnis ohne Rücksprung: Der Stand danach liegt unter beiden neuen Ständen.
  const x = swap('2025-07-01', 1300, 900)
  const y = swap('2025-07-01', 40, 800)
  assert.deepEqual(orderReadings([FIRST, y, x, LAST]), [FIRST, y, x, LAST])
  assert.deepEqual(orderReadings([FIRST, x, y, LAST]), [FIRST, x, y, LAST])
  // Zwei Ergebnisse ohne Rücksprung (der Tag endet bei 5 oder bei 30): Welches stimmt, weiß nur der Vermieter.
  const [p, q, r] = [swap('2025-07-01', 1100, 10), swap('2025-07-01', 20, 30), swap('2025-07-01', 40, 5)]
  const end = stand('2025-12-31', 2000)
  assert.deepEqual(orderReadings([FIRST, q, p, r, end]), [FIRST, q, p, r, end])
  // Zweimal von 0 auf 0: ohne Rücksprung, es bleibt, wie es ist.
  const z1 = swap('2025-07-01', 0, 0)
  const z2 = swap('2025-07-01', 0, 0, { estimated: true })
  assert.deepEqual(orderReadings([z2, z1, LAST]), [z2, z1, LAST])
  // Ein Wechsel ohne Endstand behält seinen Platz.
  const open = stand('2025-07-01', 500, { replacement: true })
  assert.deepEqual(orderReadings([FIRST, open, A, LAST]), [FIRST, open, A, LAST])
  // Ein Wechsel allein und Wechsel an verschiedenen Tagen bleiben, wie sie sind.
  assert.deepEqual(orderReadings([LAST, A, FIRST]), [FIRST, A, LAST])
  const later = swap('2025-08-01', 0, 500)
  assert.deepEqual(orderReadings([FIRST, later, A, LAST]), [FIRST, A, later, LAST])
})

// Die Durchsicht des ersten Wurfs: Das alte Gerät wird zur Prüfung ausgebaut und am selben Tag wieder eingebaut, das
// Ersatzgerät lief dazwischen 0,2. Richtig gespeichert ergab es 300 und 250; die Verkettung allein nach den Ständen des
// Tages drehte es um (-999,8 und 1.550), weil „0,2 auf 1.300, dann 1.300 auf 0“ auch eine Kette ist.
test('Richtig gespeichert bleibt: altes Gerät wieder eingebaut, die andere Reihenfolge wäre auch eine Kette', () => {
  const out = swap('2025-07-01', 1300, 0)
  const back = swap('2025-07-01', 0.2, 1300)
  const rs = [FIRST, out, back, stand('2025-12-31', 1550)]
  assert.deepEqual(orderReadings(rs), rs)
  assert.equal(consumptionInPeriod(rs, '2025-01-01', '2025-07-01'), 300)
  assert.equal(consumptionInPeriod(rs, '2025-07-02', '2025-12-31'), 250)
  // Umgekehrt gespeichert springt es zurück (von 1.000 auf 0,2), und nur die richtige Reihenfolge bleibt.
  assert.deepEqual(orderReadings([FIRST, back, out, stand('2025-12-31', 1550)]), rs)
  // Tippfehler im Endstand (3 statt 0), richtig gespeichert: bleibt.
  const typo = [FIRST, out, swap('2025-07-01', 3, 1300), stand('2025-12-31', 1550)]
  assert.deepEqual(orderReadings(typo), typo)
  // Ohne Ablesung davor und danach springt nichts zurück: bleibt in beiden Reihenfolgen.
  assert.deepEqual(orderReadings([B, A]), [B, A])
  assert.deepEqual(orderReadings([A, B]), [A, B])
  // Nur mit der Ablesung danach: von 500 zum Endstand 1.300 und von 0 auf 750 springt nichts zurück.
  assert.deepEqual(orderReadings([B, A, LAST]), [B, A, LAST])
  // Nur mit der Ablesung davor: B zuerst springt von 1.000 auf 0 zurück.
  assert.deepEqual(orderReadings([FIRST, B, A]), [FIRST, A, B])
})

test('Ab drei Wechseln zählen Ergebnisse, nicht Reihenfolgen: 900 auf 0, 0 auf 0, 0 auf 0', () => {
  const first = stand('2024-12-31', 800)
  const [a, b, c] = [swap('2025-07-01', 900, 0), swap('2025-07-01', 0, 0), swap('2025-07-01', 0, 0, { estimated: true })]
  const end = stand('2025-12-31', 50)
  for (const order of [[a, b, c], [b, a, c], [b, c, a], [c, b, a], [c, a, b], [a, c, b]]) {
    assert.equal(year([first, ...order, end]), 150, order.map((r) => r.oldEndValue).join())
    assert.deepEqual(codes([first, ...order, end]), [])
  }
})

// Der Versorgungszähler der Heizanlage (fuel.ts): Fällt die Grenze der Heizperiode auf den Tag der Wechsel, zählt bis dahin
// der Endstand des ersten und ab dann der neue Stand des letzten. Umgekehrt gespeichert waren es -200 statt 300.
test('Versorgungszähler: Grenze am Tag der beiden Wechsel, dieselbe Menge in beiden Reihenfolgen', () => {
  for (const order of [[FIRST, A, B, LAST], [FIRST, B, A, LAST], [LAST, B, FIRST, A]]) {
    assert.equal(meterQuantity(order, { from: '2025-01-01', to: '2025-07-01' }), 300)
    assert.equal(meterQuantity(order, { from: '2025-07-02', to: '2025-12-31' }), 250)
    assert.equal(meterQuantity(order, { from: '2025-01-01', to: '2025-12-31' }), 550)
  }
})

test('Der jüngste Stand am Tag zweier Wechsel ist der neue Stand des letzten, in beiden Reihenfolgen', () => {
  const ids = (list: SnapshotReading[]) => list.map((r, i) => ({ ...r, id: `r${i}` }))
  for (const order of [[FIRST, A, B], [FIRST, B, A]]) {
    assert.equal(latestOf(order), B)
    assert.equal(latestReading(order), B)
    assert.equal(lastReadingOf('m', ids(order))?.value, 500)
  }
  // Zwei gewöhnliche Ablesungen am selben Tag: die später gespeicherte, wie bisher.
  const [one, two] = [stand('2025-07-01', 5), stand('2025-07-01', 6)]
  assert.equal(latestOf([FIRST, one, two]), two)
  assert.equal(latestOf([]), null)
})

test('Zwei Tarife: Es entscheidet die Summe, HT und NT ergeben hier dieselbe Reihenfolge', () => {
  // Summe und NT: von 1.300 (NT 400) auf 0 (NT 0), dann von 0 (NT 0) auf 500 (NT 100)
  const a = swap('2025-07-01', 1300, 0, { lowValue: 0, oldEndLowValue: 400 })
  const b = swap('2025-07-01', 0, 500, { lowValue: 100, oldEndLowValue: 0 })
  const first = stand('2024-12-31', 1000, { lowValue: 300 })
  const last = stand('2025-12-31', 750, { lowValue: 180 })
  const mixed = [first, b, a, last]
  assert.equal(year(mixed), 550)
  assert.equal(year(tariffReadings(mixed, 'low')), 100 + 0 + 80)
  assert.equal(year(tariffReadings(mixed, 'high')), 200 + 0 + 170)
  // Ein Tippfehler im Endstand NT ändert die Reihenfolge der Summe nicht: Verteilt wird die Summe.
  const wrongLow = swap('2025-07-01', 0, 500, { lowValue: 100, oldEndLowValue: 7 })
  assert.deepEqual(orderReadings([first, wrongLow, a, last]), [first, a, wrongLow, last])
  assert.equal(year([first, wrongLow, a, last]), 550)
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

// Der Ausschnitt eines Zeitraums behält die Reihenfolge der ganzen Liste (#1393). Von Hand: Stand 1.000, am 31.12.2024 Wechsel
// 1.300 auf 0 und 0 auf 800, am Jahresende 750. Mit dem Stand 1.000 davor geht keine Reihenfolge auf, es bleibt die
// gespeicherte: 2025 sind das 750 - 800 = -50, und der Zähler lief zurück. Der Ausschnitt für 2025 beginnt am 31.12. und kennt
// die 1.000 nicht; für sich geordnet ginge 0 auf 800, 1.300 auf 0 auf und ergäbe 750 ohne den Hinweis.
test('Ausschnitt eines Zeitraums: Reihenfolge der ganzen Liste, auch wo er für sich anders ausfiele, und HT + NT ergeben die Summe', () => {
  const list = [
    stand('2024-06-30', 1000, { lowValue: 400 }), swap('2024-12-31', 1300, 0, { oldEndLowValue: 500, lowValue: 0 }),
    swap('2024-12-31', 0, 800, { oldEndLowValue: 0, lowValue: 300 }), stand('2025-12-31', 750, { lowValue: 280 }),
  ]
  const used = readingsUsedFor(list, { from: '2025-01-01', to: '2025-12-31' })
  assert.deepEqual(used, list.slice(1))
  assert.deepEqual(orderReadings(used), list.slice(1))
  assert.equal(year(list), -50)
  assert.equal(year(used), -50)
  assert.deepEqual(codes(used), ['meter.negative'])
  assert.deepEqual([year(tariffReadings(used, 'high')), year(tariffReadings(used, 'low'))], [-30, -20])
  // Der Ausschnitt hinterlässt am Bestand nichts: Ohne die Ablesung davor ordnet sich der Tag neu.
  assert.deepEqual(orderReadings(list.slice(1)).map((r) => r.value), [800, 0, 750])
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

// Die Nachprüfung: Ausgelöst wurde auch durch einen Rücksprung **zwischen** den Wechseln, und ein Tippfehler dort drehte
// einen richtig gespeicherten Tag um. Was 0.29.0 richtig hatte, ändert sich nie: Umgestellt wird nur, wenn die gespeicherte
// Reihenfolge am Rand zurückspringt (Stand davor über dem ersten Endstand, letzter neuer Stand über der Ablesung danach).
test('Tippfehler zwischen den Wechseln: Der richtig gespeicherte Tag bleibt, wie 0.29.0 ihn rechnete', () => {
  // 1.300 auf 5 (statt 0), 0 auf 40, 40 auf 0: Der Zwischenstand springt von 5 auf 0, die Ränder stimmen.
  const typo = [FIRST, swap('2025-07-01', 1300, 5), swap('2025-07-01', 0, 40), swap('2025-07-01', 40, 0), stand('2025-12-31', 250)]
  assert.deepEqual(orderReadings(typo), typo)
  assert.equal(year(typo), 550)
  // Junger Zähler, davor 0 oder nichts: 1.300 auf 5, 0 auf 500, Jahresende 750.
  const young = [swap('2025-07-01', 1300, 5), swap('2025-07-01', 0, 500), stand('2025-12-31', 750)]
  assert.deepEqual(orderReadings(young), young)
  assert.equal(year(young), 250)
  const fromZero = [stand('2024-12-31', 0), ...young]
  assert.deepEqual(orderReadings(fromZero), fromZero)
  assert.equal(year(fromZero), 1550)
  // Drei Wechsel, in der Mitte vertauscht gespeichert: Die Ränder stimmen, es bleibt (mit dem Hinweis wie in 0.29.0).
  const middle = [FIRST, swap('2025-07-01', 1300, 10), swap('2025-07-01', 30, 5), swap('2025-07-01', 10, 30), stand('2025-12-31', 255)]
  assert.deepEqual(orderReadings(middle), middle)
  assert.deepEqual(codes(middle), ['meter.same-day'])
})

// Die dritte Prüfung: Rand ist nur die Ablesung eines anderen Tages, und umgestellt wird nur der Tag, der selbst am Rand
// zurückspringt.
test('Gewöhnliche Ablesung am selben Tag ist kein Rand; ein richtiger Nachbartag wird nicht mit umgestellt', () => {
  // Ablesung 1.300, dann 0 auf 45 (statt 40), 1.300 auf 0, 40 auf 0: 0.29.0 rechnete 550.
  const a = [FIRST, stand('2025-07-01', 1300), swap('2025-07-01', 0, 45), swap('2025-07-01', 1300, 0), swap('2025-07-01', 40, 0), stand('2025-12-31', 250)]
  assert.deepEqual(orderReadings(a), a)
  assert.equal(year(a), 550)
  // Junger Zähler: Stand 0, 40 auf 0, 0 auf 25 (statt 20), Ablesung 20 am selben Tag, Jahresende 100: 120.
  const b = [stand('2024-12-31', 0), swap('2025-07-01', 40, 0), swap('2025-07-01', 0, 25), stand('2025-07-01', 20), stand('2025-12-31', 100)]
  assert.deepEqual(orderReadings(b), b)
  assert.equal(year(b), 120)
  // Tag 1 umgekehrt gespeichert, Tag 2 richtig mit Tippfehler (510 auf 5 statt 0, 0 auf 40, 40 auf 0), Jahresende 240.
  const day2 = [swap('2025-07-02', 510, 5), swap('2025-07-02', 0, 40), swap('2025-07-02', 40, 0)]
  const c = [FIRST, B, A, ...day2, stand('2025-12-31', 240)]
  assert.deepEqual(orderReadings(c), [FIRST, A, B, ...day2, stand('2025-12-31', 240)])
  assert.equal(consumptionInPeriod(c, '2025-07-03', '2025-12-31'), 240)
  assert.equal(year(c), 300 + 10 + 240)
})

// Zwei Tarife: Die Reihenfolge entscheidet die Summe, einmal je Zähler und Tag, und sie gilt für HT und NT mit. Ordnete jede
// Liste für sich, gingen HT und NT nicht mehr in der Summe auf.
test('Zwei Tarife: HT und NT folgen der Reihenfolge der Summe und gehen in ihr auf', () => {
  // Summe 1.000 (NT 0); von 1.500 (NT 460) auf 0, dann von 0 auf 500 (NT 450, ein gebrauchtes Gerät); Jahresende 750 (NT 500).
  // Für sich gelesen spränge NT auch umgekehrt nirgends zurück (0, dann von 450 auf 460, dann von 0 auf 500) und bliebe so.
  const first = stand('2024-12-31', 1000, { lowValue: 0 })
  const a = swap('2025-07-01', 1500, 0, { lowValue: 0, oldEndLowValue: 460 })
  const b = swap('2025-07-01', 0, 500, { lowValue: 450, oldEndLowValue: 0 })
  const last = stand('2025-12-31', 750, { lowValue: 500 })
  for (const order of [[first, a, b, last], [first, b, a, last]]) {
    const [sum, low, high] = [year(order), year(tariffReadings(order, 'low')), year(tariffReadings(order, 'high'))]
    assert.deepEqual([sum, low, high], [750, 510, 240], order.map((r) => r.value).join())
    // Auch ein Ausschnitt der Liste je Tarif behält die Reihenfolge der Summe.
    assert.deepEqual(orderReadings(tariffReadings(order, 'low').slice(1)).map((r) => r.value), [0, 450, 500])
  }
  // Tippfehler im Endstand NT (7 statt 0): Die Summe bleibt richtig, und NT wird nicht für sich umgestellt.
  const wrongLow = swap('2025-07-01', 0, 500, { lowValue: 450, oldEndLowValue: 7 })
  const typo = [first, a, wrongLow, last]
  assert.equal(year(typo), 750)
  assert.equal(year(tariffReadings(typo, 'low')) + year(tariffReadings(typo, 'high')), 750)
})

// Wer sonst den Stand davor oder danach sucht, fragt dieselbe Reihenfolge: Rückfrage beim Eintragen, Sperre beim Löschen
// eines Wechsels, Rechenweg am Bezugszähler. Umgekehrt gespeichert galt überall der zuletzt gespeicherte Wechsel (neuer
// Stand 0 statt 500).
test('Rückfrage und Sperre nehmen den Stand nach beiden Wechseln, in beiden Reihenfolgen', () => {
  const withIds = (list: SnapshotReading[]) => list.map((r, i) => ({ ...r, id: `r${i}` }))
  for (const order of [[FIRST, A, B], [FIRST, B, A]]) {
    // 300 liegt unter dem Stand 500 nach dem zweiten Wechsel: Rückfrage.
    const asked = readingQuestions({ meterId: 'm', date: '2025-09-01', value: 300, replacement: false }, withIds(order), { today: '2026-01-01' })
    assert.deepEqual(asked.map((q) => q.kind), ['belowPrevious'], order.map((r) => r.value).join())
    assert.match(asked[0]?.text ?? '', /500/)
    // Ein Stand vor dem Tag der Wechsel wird am Endstand des ersten gemessen (1.300), nicht am zweiten (0).
    assert.deepEqual(readingQuestions({ meterId: 'm', date: '2025-03-01', value: 1100, replacement: false }, withIds(order), { today: '2026-01-01' }), [])
    // Ein späterer Wechsel (600 auf 0) soll weg, danach steht 300: Ohne ihn liefe es von 500 auf 300 zurück.
    const later = swap('2025-10-01', 600, 0)
    const undo = replacementUndo('strom', later, null, [...order, stand('2025-12-31', 300)])
    assert.ok(undo !== null && 'problem' in undo, JSON.stringify(undo))
  }
})

test('Rechenweg am Bezugszähler: der Stand am Vortag des Zeitraums ist der nach beiden Wechseln', () => {
  for (const day of [[swap('2024-12-31', 1300, 0), swap('2024-12-31', 0, 500)], [swap('2024-12-31', 0, 500), swap('2024-12-31', 1300, 0)]]) {
    const s = computeSettlement(snapshotOf({
      units: [{ id: 'a', name: 'a', areaM2: 50, participates: true }],
      tenancies: [{ id: 't-a', unitId: 'a', tenantName: 't-a', persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }],
      costItems: [{ id: 's', period: calendarPeriod(2025), category: 'Strom', description: 'Strom', amountCents: 40000, key: 'meter', meterType: 'strom', meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } }],
      meters: [{ id: 'za', unitId: 'a', type: 'strom' }, { id: 'zh', unitId: null, type: 'strom' }],
      readings: [{ meterId: 'za', date: '2024-12-31', value: 0 }, { meterId: 'za', date: '2025-12-31', value: 100 },
        { meterId: 'zh', date: '2023-12-31', value: 1000 }, ...day.map((r) => ({ ...r, meterId: 'zh' })), { meterId: 'zh', date: '2025-12-31', value: 700 }],
      payments: [], closedSettlements: [],
    }, 2025))
    const steps = s.statements[0]?.rows[0]?.steps ?? assert.fail('kein Rechenweg')
    assert.match(steps.find((x) => x.term === 'referenceMeter')?.value ?? '', /Stand 500 am 31\.12\.2024, 700 am 31\.12\.2025\): 200/)
  }
})

// Eigener Maßstab, ohne readingOrder.ts: nach dem Tag geordnet (stabil), von Stand zu Stand, beim Wechsel zum Endstand.
const byDay = (rs: readonly SnapshotReading[]): SnapshotReading[] => rs.map((r, i) => ({ r, i })).sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i)).map((x) => x.r)
const reach = (r: SnapshotReading): number | null => (r.replacement ? r.oldEndValue ?? null : r.value)
// Springt die Folge irgendwo zurück? Und der Verbrauch über alles (was am selben Tag zwischen zwei Ständen liegt, fällt heraus).
const walk = (sorted: readonly SnapshotReading[]): { back: boolean; total: number } => {
  let back = false
  let total = 0
  for (let k = 1; k < sorted.length; k++) {
    const [a, b] = [sorted[k - 1] as SnapshotReading, sorted[k] as SnapshotReading]
    const to = reach(b)
    if (to === null) continue
    if (to - a.value < -1e-6) back = true
    if (a.date !== b.date) total += to - a.value
  }
  return { back, total }
}
const permutations = <T,>(list: readonly T[]): T[][] => (list.length <= 1 ? [[...list]] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((p) => [x, ...p])))
// Jede Anordnung der Wechsel an ihren Plätzen, Tag für Tag unabhängig; hier gibt es je Bestand höchstens wenige solche Tage.
const arrangements = (sorted: readonly SnapshotReading[]): SnapshotReading[][] => {
  let all: SnapshotReading[][] = [[...sorted]]
  for (const date of [...new Set(sorted.map((r) => r.date))]) {
    const places = sorted.flatMap((r, k) => (r.date === date && r.replacement && r.oldEndValue != null ? [k] : []))
    if (places.length < 2) continue
    all = all.flatMap((list) => permutations(places.map((k) => list[k] as SnapshotReading)).map((order) => { const next = [...list]; places.forEach((k, n) => { next[k] = order[n] as SnapshotReading }); return next }))
  }
  return all
}
const rounded = (n: number): number => Math.round(n * 1e6) / 1e6

// Die Tage, an deren Rand die Folge zurückspringt: von der Ablesung des Tages davor zur ersten des Tages oder von der
// letzten des Tages zur Ablesung des Tages danach. Nur Tage mit mehreren Wechseln.
const edgeDays = (sorted: readonly SnapshotReading[]): string[] => [...new Set(sorted.map((r) => r.date))].filter((date) => {
  if (sorted.filter((r) => r.date === date && r.replacement && r.oldEndValue != null).length < 2) return false
  const [first, last] = [sorted.findIndex((r) => r.date === date), sorted.findLastIndex((r) => r.date === date)]
  const [before, after] = [sorted[first - 1], sorted[last + 1]]
  const [start, end] = [reach(sorted[first] as SnapshotReading), after ? reach(after) : null]
  return (before !== undefined && start !== null && start - before.value < -1e-6) || (end !== null && end - (sorted[last] as SnapshotReading).value < -1e-6)
})
const edgeBack = (sorted: readonly SnapshotReading[]): boolean => edgeDays(sorted).length > 0

// Der Grundsatz über zufällige Zähler: (1) Eine gespeicherte Reihenfolge, die am Rand nicht zurückspringt, bleibt, ihr
// Ergebnis ändert sich nie. (2) Springt sie am Rand zurück und bleibt genau ein Ergebnis ganz ohne Rücksprung, kommt der
// wahre Verbrauch heraus. (3) Sonst bleibt es bei der gespeicherten Reihenfolge. Gezählt, damit jede Lage vorkommt.
test('Invariante: ohne Rücksprung am Rand bleibt die gespeicherte Reihenfolge; mit ihm und einem einzigen Ergebnis der wahre Verbrauch', () => {
  const rnd = makeRng(1361)
  const int = (n: number): number => Math.floor(rnd() * n)
  const seen = { sameDay: 0, kept: 0, healed: 0, unclear: 0, keptWrong: 0, silent: 0, round: 0, reinstalled: 0 }
  for (let seed = 0; seed < 600; seed++) {
    // Ein Zähler über das Jahr: Stände an zufälligen Tagen, an manchen Tagen ein bis drei Wechsel hintereinander. Die neuen
    // Stände sind krumm, rund (0, oft gleich) oder der Stand des alten Geräts (wieder eingebaut); das Zwischengerät läuft
    // manchmal am selben Tag ein wenig.
    const days = [...new Set(Array.from({ length: 3 + int(6) }, () => 1 + int(360)))].sort((a, b) => a - b)
    const dayOf = (n: number): string => new Date(Date.UTC(2025, 0, n)).toISOString().slice(0, 10)
    const style = int(3)
    let value = 100 + int(900) + int(1000) / 1000
    const withFirst = int(8) !== 0
    const truth: SnapshotReading[] = withFirst ? [stand('2024-12-31', value)] : []
    let expected = 0
    let counted = withFirst
    for (const n of days) {
      const swaps = int(3) === 0 ? 1 + int(3) : 0
      const used = 1 + int(500) + int(1000) / 1000
      if (counted) expected += used
      counted = true
      value = rounded(value + used)
      if (swaps === 0) { truth.push(stand(dayOf(n), value)); continue }
      if (swaps > 1) seen.sameDay++
      const old = value
      for (let k = 0; k < swaps; k++) {
        const back = style === 2 && swaps > 1 && k === swaps - 1
        const fresh = back ? old : style === 1 ? int(2) * 5 : rounded(int(50) + (seed * 7 + k * 13 + n) / 1000 + 0.0005)
        if (style === 1) seen.round++
        if (back) seen.reinstalled++
        truth.push(swap(dayOf(n), value, fresh))
        // Das Zwischengerät läuft am selben Tag etwas, bevor es wieder ausgebaut wird.
        value = k < swaps - 1 && int(3) === 0 ? rounded(fresh + (1 + int(300)) / 1000) : fresh
      }
    }
    if (int(8) !== 0) { value = rounded(value + 10); truth.push(stand('2025-12-31', value)); expected += 10 }
    const want = rounded(walk(byDay(truth)).total)
    assert.ok(!walk(byDay(truth)).back, `Startwert ${seed}: Der wahre Verlauf springt nicht zurück`)
    const total = (rs: SnapshotReading[]): number => rounded(walk(orderReadings(rs)).total)
    assert.equal(total(truth), want, `Startwert ${seed}, wie eingetragen`)
    assert.deepEqual(orderReadings(truth), byDay(truth), `Startwert ${seed}: richtig gespeichert bleibt`)
    for (let k = 0; k < 4; k++) {
      const shuffled = truth.map((r) => ({ r, key: rnd() })).sort((a, b) => a.key - b.key).map((x) => x.r)
      const stored = byDay(shuffled)
      const where = `Startwert ${seed}, gemischt ${k}`
      if (!edgeBack(stored)) {
        // (1) bleibt, auch wenn es nicht der wahre Verlauf ist: Dann ist er nicht eindeutig.
        assert.deepEqual(orderReadings(shuffled), stored, `${where}: ohne Rücksprung am Rand bleibt die gespeicherte Reihenfolge`)
        seen.kept++
        if (rounded(walk(stored).total) !== want) {
          seen.keptWrong++
          if (!codes(shuffled).includes('meter.same-day') && !codes(shuffled).includes('meter.negative')) seen.silent++
        }
        continue
      }
      const free = arrangements(stored).filter((list) => !walk(list).back)
      // Je Tag zählt, womit er beginnt und endet; über den ganzen Zähler ist das die Folge der Stände an den Tagesgrenzen.
      const results = new Set(free.map((list) => list.filter((r, n) => list[n - 1]?.date !== r.date || list[n + 1]?.date !== r.date).map((r, n) => `${list[n - 1]?.date !== r.date ? reach(r) : ''}>${r.value}`).join()))
      const multiDays = new Set(stored.filter((r, n) => r.replacement && stored.some((o, m) => m !== n && o.date === r.date && o.replacement)).map((r) => r.date)).size
      if (results.size === 1 && multiDays === 1) {
        assert.equal(total(shuffled), want, `${where}: genau ein Ergebnis ohne Rücksprung ${JSON.stringify(stored.map((r) => [r.date.slice(5), r.oldEndValue ?? '', r.value]))} geordnet ${JSON.stringify(orderReadings(shuffled).map((r) => [r.date.slice(5), r.oldEndValue ?? '', r.value]))}`)
        assert.equal(rounded(consumptionInPeriod(shuffled, '2025-01-01', '2025-12-31')), rounded(consumptionInPeriod(truth, '2025-01-01', '2025-12-31')), `${where}: Verbrauch im Jahr`)
        seen.healed++
      } else {
        seen.unclear++
        // (3) Tage, an denen es nicht eindeutig ist, bleiben; ganz unverändert, wenn kein Tag eindeutig ist.
        if (results.size === 0) assert.deepEqual(orderReadings(shuffled), stored, `${where}: kein Ergebnis ohne Rücksprung, es bleibt`)
      }
    }
  }
  assert.ok(seen.sameDay > 60 && seen.kept > 300 && seen.healed > 100 && seen.round > 50 && seen.reinstalled > 20, JSON.stringify(seen))
  // Falsch gespeichert und trotzdem ohne Rücksprung ist selten (ab drei Wechseln oder ohne Ablesung davor) und trägt den Hinweis.
  // Falsch gespeichert und am Rand unauffällig bleibt, wie in 0.29.0; ganz ohne Hinweis ist es selten.
  assert.ok(seen.silent < seen.healed / 4, JSON.stringify(seen))
  if (process.env.INV_SHOW) console.log(JSON.stringify(seen))
})

// Derselbe Grundsatz über zufällige Zähler mit zwei Tarifen, falschen Ständen und beliebigen Zeiträumen (#1393). Gerechnet ohne
// readingOrder.ts: Der Ausschnitt ist die ganze Liste in ihrer Reihenfolge, von Hand abgeschritten.
test('Invariante: Ausschnitt eines Zeitraums liest wie die ganze Liste, HT + NT = Summe', () => {
  // Ein eigener Zufall (mulberry32): `makeRng` wiederholt sich zu früh und trifft die Lage hier nie.
  let state = 1393
  const rnd = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number): number => Math.floor(rnd() * n)
  const seen = { swapDays: 0, reordered: 0 }
  for (let seed = 0; seed < 6000; seed++) {
    const months = [...new Set(Array.from({ length: 3 + int(4) }, () => 1 + int(24)))].sort((a, b) => a - b)
    const two = (): { value: number; lowValue: number } => { const low = int(5) * 100; return { lowValue: low, value: low + int(8) * 100 } }
    const list = months.flatMap((m): SnapshotReading[] => {
      const date = new Date(Date.UTC(2024, m, 0)).toISOString().slice(0, 10)
      if (int(2) === 0) return [stand(date, 0, two())]
      return Array.from({ length: 2 + int(2) }, () => { const [end, start] = [two(), two()]; return swap(date, end.value, start.value, { oldEndLowValue: end.lowValue, lowValue: start.lowValue }) })
    })
    const whole = orderReadings(list)
    const from = 1 + int(20)
    const period = { from: new Date(Date.UTC(2024, from - 1, 1)).toISOString().slice(0, 10), to: new Date(Date.UTC(2024, from + int(12), 0)).toISOString().slice(0, 10) }
    const used = readingsUsedFor(list, period)
    if (used.length < 2) continue
    const where = `Startwert ${seed}`
    assert.ok(whole.some((_, k) => isDeepStrictEqual(whole.slice(k, k + used.length), used)), `${where}: zusammenhängend aus der ganzen Liste`)
    assert.deepEqual(orderReadings(used), used, `${where}: Reihenfolge`)
    if (used.filter((r) => r.replacement).length > 1) seen.swapDays++
    if (!isDeepStrictEqual(orderReadings(used.map((r) => ({ ...r }))), used)) seen.reordered++
    const sum = (rs: SnapshotReading[]): number => rounded(walk(rs).total)
    const measured = (rs: SnapshotReading[]): number => rounded(meterSegments(rs).segments.reduce((a, s) => a + s.delta, 0))
    assert.equal(measured(used), sum(used), `${where}: Summe`)
    assert.equal(rounded(measured(tariffReadings(used, 'high')) + measured(tariffReadings(used, 'low'))), sum(used), `${where}: HT + NT`)
  }
  assert.ok(seen.swapDays > 2000 && seen.reordered > 5, JSON.stringify(seen))
})
