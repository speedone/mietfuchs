// Stromzähler mit zwei Tarifen (#1023): Verteilt wird die Summe aus HT und NT. Ein solcher Zähler teilt auf den Cent wie
// zwei einzelne Zähler HT und NT an derselben Wohnung, der Weg, den Mietfuchs vorher kannte und weiter kennt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarPeriod } from '../../shared/period.ts'
import { readingQuestions } from '../../shared/readingQuestion.ts'
import { needsBothTariffs, standKind, tariffProblem, tariffSum } from '../../shared/tariffs.ts'
import { computeSettlement, consumptionOverview } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const strom: SnapshotCostItem = { id: 's', period: calendarPeriod(2025), category: 'Allgemeinstrom', description: 'Strom', amountCents: 123457, key: 'meter', meterType: 'strom' }
const tenancy = (id: string, unitId: string, start: string, end: string | null): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true })
const meter = (id: string, unitId: string | null, more: Partial<SnapshotMeter> = {}): SnapshotMeter => ({ id, unitId, type: 'strom', name: id, ...more })
const sourceOf = (s: Partial<SnapshotSource>): SnapshotSource => ({ units: [], tenancies: [], costItems: [strom], meters: [], readings: [], payments: [], closedSettlements: [], ...s })
const settled = (s: SnapshotSource) => computeSettlement(snapshotOf(s, 2025), { asOf: '2026-03-01' })

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Invariante: Ein Zähler mit zwei Tarifen verteilt auf den Cent wie zwei Zähler HT und NT', () => {
  const seen = { change: 0, interim: 0, replaced: 0, estimated: 0, gap: 0, main: 0 }
  for (let seed = 1; seed <= Number(process.env.INV_TO ?? 300); seed++) {
    const r = rng(seed)
    const int = (from: number, to: number) => from + Math.floor(r() * (to - from + 1))
    const day = (): string => new Date(Date.UTC(2025, 0, int(10, 350))).toISOString().slice(0, 10)
    const units: SnapshotUnit[] = [], tenancies: SnapshotTenancy[] = []
    const one: { meters: SnapshotMeter[], readings: SnapshotReading[] } = { meters: [], readings: [] }
    const two: typeof one = { meters: [], readings: [] }
    const count = int(2, 4)
    const addMeter = (id: string, unitId: string | null, dates: string[], replaceOn: string | null, factor = 1) => {
      one.meters.push(meter(id, unitId, { twoTariffs: true }))
      two.meters.push(meter(`${id}-ht`, unitId), meter(`${id}-nt`, unitId))
      let [ht, nt] = [int(0, 90000) / 10, int(0, 90000) / 10]
      for (const date of dates) {
        ht = tariffSum(ht, factor * int(0, 9000) / 10); nt = tariffSum(nt, factor * int(0, 9000) / 10)
        const estimated = r() < 0.1 ? { estimated: true, estimateReason: 'Zugang fehlte' } : {}
        if (estimated.estimated) seen.estimated++
        if (date === replaceOn) {
          const known = r() < 0.8
          seen.replaced++
          if (!known) seen.gap++
          const [nh, nn] = [int(0, 50) / 10, int(0, 50) / 10]
          one.readings.push({ meterId: id, date, value: tariffSum(nh, nn), lowValue: nn, replacement: true, ...(known ? { oldEndValue: tariffSum(ht, nt), oldEndLowValue: nt } : {}) })
          two.readings.push({ meterId: `${id}-ht`, date, value: nh, replacement: true, ...(known ? { oldEndValue: ht } : {}) }, { meterId: `${id}-nt`, date, value: nn, replacement: true, ...(known ? { oldEndValue: nt } : {}) })
          ht = nh; nt = nn
          continue
        }
        one.readings.push({ meterId: id, date, value: tariffSum(ht, nt), lowValue: nt, ...estimated })
        two.readings.push({ meterId: `${id}-ht`, date, value: ht, ...estimated }, { meterId: `${id}-nt`, date, value: nt, ...estimated })
      }
    }
    for (let u = 0; u < count; u++) {
      const id = `w${u}`
      units.push(unit(id))
      const move = r() < 0.4 ? day() : null
      if (move) {
        seen.change++
        tenancies.push(tenancy(`${id}-1`, id, '2020-01-01', move), tenancy(`${id}-2`, id, new Date(Date.parse(move) + 86400000 * int(1, 20)).toISOString().slice(0, 10), null))
      } else tenancies.push(tenancy(`${id}-1`, id, '2020-01-01', null))
      const dates = new Set(['2024-12-31', '2025-12-31'])
      if (move && r() < 0.7) { dates.add(move); seen.interim++ }
      if (r() < 0.3) dates.add(day())
      const replaceOn = r() < 0.3 ? day() : null
      if (replaceOn) dates.add(replaceOn)
      addMeter(`z${u}`, id, [...dates].sort(), replaceOn)
    }
    if (r() < 0.3) { seen.main++; addMeter('haupt', null, ['2024-12-31', '2025-12-31'], null, 6) }
    const base = { units, tenancies }
    const a = settled(sourceOf({ ...base, ...one })), b = settled(sourceOf({ ...base, ...two }))
    assert.deepEqual(a.statements.map((s) => [s.tenancyId, s.totalShareCents]), b.statements.map((s) => [s.tenancyId, s.totalShareCents]), `Startwert ${seed}`)
    assert.equal(a.landlord.totalCents, b.landlord.totalCents, `Startwert ${seed}`)
    assert.equal(a.statements.reduce((n, s) => n + s.totalShareCents, 0) + a.landlord.totalCents, strom.amountCents)
    // Der Verbrauch je Tarif ist der des einzelnen Zählers
    const rows = consumptionOverview(snapshotOf(sourceOf({ ...base, ...one }), 2025)), single = new Map(consumptionOverview(snapshotOf(sourceOf({ ...base, ...two }), 2025)).map((x) => [x.meterId, x.consumption]))
    for (const row of rows) {
      assert.ok(row.tariffs, `Startwert ${seed}: kein Verbrauch je Tarif`)
      assert.ok(Math.abs(row.tariffs.high - (single.get(`${row.meterId}-ht`) ?? NaN)) < 1e-6 && Math.abs(row.tariffs.low - (single.get(`${row.meterId}-nt`) ?? NaN)) < 1e-6, `Startwert ${seed}`)
    }
  }
  for (const [what, n] of Object.entries(seen)) assert.ok(n > 10 || process.env.INV_TO, `${what} kam nur ${n}-mal vor`)
})

test('Vertauschte Stände: Die Übersicht nennt den Tarif, verteilt wird unverändert die Summe', () => {
  const s = sourceOf({
    units: [unit('a')], tenancies: [tenancy('t', 'a', '2020-01-01', null)], meters: [meter('z', 'a', { twoTariffs: true })],
    readings: [{ meterId: 'z', date: '2024-12-31', value: 1500, lowValue: 500 }, { meterId: 'z', date: '2025-12-31', value: 1800, lowValue: 1150 }],
  })
  const [row = assert.fail('keine Zeile')] = consumptionOverview(snapshotOf(s, 2025))
  assert.deepEqual(row.notices.map((n) => n.code), ['meter.tariff-negative'])
  assert.match(row.notices[0]?.text ?? '', /Der Stand HT läuft/)
  assert.equal(row.consumption, 300)
})

test('Vor dem Wechsel auf zwei Tarife kennt der Zähler nur die Summe: kein Verbrauch je Tarif, kein Hinweis', () => {
  const s = sourceOf({
    units: [unit('a')], tenancies: [tenancy('t', 'a', '2020-01-01', null)], meters: [meter('z', 'a', { twoTariffs: true })],
    readings: [{ meterId: 'z', date: '2024-12-31', value: 1500 }, { meterId: 'z', date: '2025-06-30', value: 0, lowValue: 0, replacement: true, oldEndValue: 1700 }, { meterId: 'z', date: '2025-12-31', value: 300, lowValue: 100 }],
  })
  const [row = assert.fail('keine Zeile')] = consumptionOverview(snapshotOf(s, 2025))
  assert.deepEqual([row.consumption, row.tariffs, row.notices], [500, undefined, []])
})

test('Rückfrage: HT und NT vertauscht fällt auf, obwohl die Summe steigt; mit einem Tarif bleibt alles wie bisher', () => {
  const before = [{ meterId: 'z', date: '2024-12-31', value: 1500, lowValue: 500 }]
  const ask = (value: number, lowValue?: number) => readingQuestions({ meterId: 'z', date: '2025-12-31', value, lowValue, replacement: false }, before, { today: '2026-01-10', unit: 'kWh' })
  assert.deepEqual(ask(1800, 600), [])
  assert.deepEqual(ask(1800, 1150).map((q) => q.text), ['Der Stand HT 650 kWh liegt unter dem vorigen Stand HT 1.000 kWh vom 31.12.2024. Prüfen Sie, ob HT und NT vertauscht sind.'])
  assert.deepEqual(ask(1800), [])
  // Fällt die Summe selbst auf, steht nur ihre Frage da
  assert.equal(ask(900, 300).length, 1)
  const next = readingQuestions({ meterId: 'z', date: '2024-06-30', value: 1400, lowValue: 600, replacement: false }, before, { today: '2026-01-10' })
  assert.deepEqual(next.map((q) => q.kind), ['aboveNext'])
})

test('Beide Stände sind Pflicht, außer vor der Umstellung oder dem Wechsel auf zwei Tarife', () => {
  const m = { twoTariffs: true }
  const old = [{ date: '2023-12-31', value: 700 }, { date: '2024-12-31', value: 800 }]
  const change = { date: '2025-06-30', value: 5, lowValue: 1, replacement: true, oldEndValue: 900 }
  assert.equal(needsBothTariffs({}, '2025-12-31', old), false)
  assert.equal(needsBothTariffs(m, '2025-12-31', []), true)
  assert.equal(needsBothTariffs(m, '2025-12-31', old), true)
  // Nachgetragen ohne Übergang: Ob der Stand HT oder die Summe ist, weiß niemand
  assert.equal(needsBothTariffs(m, '2022-12-31', old), true)
  assert.equal(needsBothTariffs(m, '2024-12-31', [{ date: '2025-12-31', value: 8000, lowValue: 3000 }]), true)
  assert.deepEqual(standKind(m, '2024-06-30', [...old, change]), { kind: 'oldMeter', on: '2025-06-30' })
  assert.deepEqual(standKind(m, '2024-06-30', [...old, { ...change, value: 901, lowValue: 1 }]), { kind: 'highOnly', on: '2025-06-30' })
  assert.equal(needsBothTariffs(m, '2025-06-30', [...old, change]), true)
  // Eine erfasste Summe bleibt eine, solange sie niemand ändert; geändert nur, wenn das Feld nach der Summe fragte
  const sum = { date: '2024-12-31', value: 800 }
  assert.equal(tariffProblem(m, { ...sum }, [], { before: sum }), null)
  assert.match(tariffProblem(m, { ...sum, value: 810 }, [], { before: sum }) ?? '', /beide Stände/)
  assert.equal(tariffProblem(m, { ...sum, value: 810 }, [], { before: sum, isSum: true }), null)
  // Hinter eine Umstellung oder einen Zählerwechsel gerückt ist der eine Stand keine Summe, auch wenn das Feld so hieß
  const at = { ...sum, date: '2025-09-30' }
  assert.match(tariffProblem(m, at, [change], { before: sum, isSum: true }) ?? '', /beide Stände/)
  assert.match(tariffProblem(m, at, [{ ...change, oldEndLowValue: 300 }], { before: sum, isSum: true }) ?? '', /beide Stände/)
  assert.equal(tariffProblem(m, { ...sum, date: '2025-03-31' }, [{ ...change, oldEndLowValue: 300 }], { before: sum, isSum: true }), null)
  // Beim Tausch braucht auch der Endstand beide, wenn das alte Gerät schon zwei Tarife hatte
  const swap = { date: '2025-06-30', value: 0, lowValue: 0, replacement: true, oldEndValue: 900 }
  assert.equal(tariffProblem(m, swap, old, { switching: true }), null)
  assert.match(tariffProblem(m, swap, old) ?? '', /auch beim Endstand/)
  assert.match(tariffProblem(m, swap, [{ date: '2024-12-31', value: 9, lowValue: 5 }]) ?? '', /auch beim Endstand/)
})

// Umgestellt am letzten alten Stand (bisher nur HT abgelesen): davor zählt HT, danach HT und NT
const switchOn = (date: string): SnapshotReading[] => [
  { meterId: 'z', date: '2024-12-31', value: 3000 },
  { meterId: 'z', date, value: 6000, lowValue: 2000, replacement: true, oldEndValue: 4000 },
  { meterId: 'z', date: '2025-12-31', value: 8000, lowValue: 3000 },
]
const switched = (readings: SnapshotReading[], move: string | null) => settled(sourceOf({
  units: [unit('a'), unit('b')],
  tenancies: [...(move ? [tenancy('t1', 'a', '2020-01-01', move), tenancy('t2', 'a', '2025-07-01', null)] : [tenancy('t1', 'a', '2020-01-01', null)]), tenancy('t3', 'b', '2020-01-01', null)],
  meters: [meter('z', 'a', { twoTariffs: true }), meter('y', 'b')],
  readings: [...readings, { meterId: 'y', date: '2024-12-31', value: 0 }, { meterId: 'y', date: '2025-12-31', value: 3000 }],
})).notices.filter((n) => n.code === 'meter.tariffs-mixed')

test('Mitten im Zeitraum umgestellt: Die Abrechnung sagt, bis wann nur HT zählt, und beim Mieterwechsel, wer zu viel zahlt', () => {
  const [n, ...more] = switched(switchOn('2025-06-30'), '2025-06-30')
  assert.ok(n, 'kein Hinweis')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'warning')
  assert.deepEqual(n.subject, { kind: 'meter', id: 'z' })
  assert.match(n.text, /Vom 01\.01\.2025 bis zum 30\.06\.2025 zählt .*nur HT.*danach HT und NT/)
  assert.match(n.text, /Der spätere Mieter .*zu viel/)
  const [single] = switched(switchOn('2025-06-30'), null)
  assert.ok(single && !/spätere/.test(single.text))
})

test('Am Ende des Zeitraums umgestellt: Die Abrechnung sagt, dass nur HT zählt, und nennt die Ablesungen, an denen NT fehlt', () => {
  const [first, swap] = switchOn('2025-12-31')
  assert.ok(first && swap)
  const [n] = switched([{ ...first, date: '2023-12-31' }, first, { ...first, date: '2025-06-30', value: 3500 }, swap], null)
  assert.match(n?.text ?? '', /In diesem Zeitraum zählt deshalb nur HT\. .*nacheinander die Ablesungen vom 30\.06\.2025, dann vom 31\.12\.2024 mit „Bearbeiten“/)
  assert.ok(!n?.text.includes('2023'))
})

test('Kein Hinweis zur Umstellung am Beginn des Zeitraums, beim echten Tausch und ohne Stand davor', () => {
  const [first, swap, last] = switchOn('2025-06-30')
  assert.ok(first && swap && last)
  assert.deepEqual(switched([{ ...first, date: '2023-12-31' }, { ...swap, date: '2024-12-31' }, last], null), [])
  assert.deepEqual(switched([first, { ...swap, value: 5, lowValue: 2 }, { ...last, value: 2005, lowValue: 1002 }], null), [])
  assert.deepEqual(switched([swap, last], null), [])
})
