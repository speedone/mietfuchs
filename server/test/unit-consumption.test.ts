// Bericht „Verbrauch je Wohnung“ (#1147): derselbe Verbrauch wie auf der Seite „Zähler“ und im Umlageschlüssel „nach Verbrauch“, je
// Wohnung und Zählerart, mit dem Zeitraum davor. Lücken stehen da, hochgerechnet wird nichts. Die Invariante am Ende vergleicht über
// zufällige Bestände mit der Abrechnung.
import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview } from '../src/calc.ts'
import { snapshotOf, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { unitConsumption } from '../src/unitConsumption.ts'
import { knownUnit } from '../../shared/meterUnits.ts'
import type { UnitConsumptionReport, UnitConsumptionRow } from '../../shared/types.ts'

const ASOF = '2026-03-01'
const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string): SnapshotUnit => ({ id, name: `Wohnung ${id.toUpperCase()}`, areaM2: 50, participates: true })
const meter = (id: string, unitId: string | null, over: Partial<SnapshotMeter> = {}): SnapshotMeter => ({ id, unitId, type: 'kaltwasser', name: `Wasser ${id}`, unit: 'm³', ...over })
const read = (meterId: string, ...values: [string, number, Partial<SnapshotReading>?][]): SnapshotReading[] => values.map(([date, value, over]) => ({ meterId, date, value, ...over }))
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [unit('a'), unit('b')], tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')], costItems: [], meters: [meter('za', 'a')], readings: [], payments: [], closedSettlements: [], ...s,
})
const report = (s: Partial<SnapshotSource>, year = 2025): UnitConsumptionReport => unitConsumption(snapshotOf(source(s), year), { asOf: ASOF })
const only = (r: UnitConsumptionReport): UnitConsumptionRow => {
  assert.equal(r.rows.length, 1, JSON.stringify(r.rows.map((x) => x.key)))
  return r.rows[0] ?? assert.fail('keine Zeile')
}
const three: [string, number][] = [['2023-12-31', 0], ['2024-12-31', 100], ['2025-12-31', 180]]
const near = (a: number | null | undefined, b: number, at = ''): void => assert.ok(typeof a === 'number' && Math.abs(a - b) < 1e-6, `${at} ${a} statt ${b}`)

test('Zwei ganze Jahre: Verbrauch, Vorjahr und beide ohne Lücke', () => {
  const r = only(report({ readings: read('za', ...three) }))
  assert.deepEqual([r.place, r.unitId, r.type, r.unit, r.current.value, r.previous.value], ['unit', 'a', 'kaltwasser', 'm³', 80, 100])
  assert.deepEqual([r.current.full, r.previous.full, r.current.gaps, r.current.unread, r.current.problems, r.current.interpolated], [true, true, [], [], [], []])
})

test('Küche und Bad zusammen, je Einheit umgerechnet; beide Jahre in derselben Einheit', () => {
  const r = only(report({
    meters: [meter('k', 'a', { type: 'waerme', unit: 'kWh' }), meter('b', 'a', { type: 'waerme', unit: 'MWh' })],
    readings: [...read('k', ['2023-12-31', 0], ['2024-12-31', 1000], ['2025-12-31', 3000]), ...read('b', ['2023-12-31', 0], ['2024-12-31', 1], ['2025-12-31', 2.5])],
  }))
  assert.equal(r.unit, 'kWh')
  near(r.current.value, 3500)
  near(r.previous.value, 2000)
})

test('Zählerwechsel an der Ablesung und als neuer Zähler: derselbe Verbrauch, ohne Lücke', () => {
  const swapped = only(report({ readings: read('za', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 5, { replacement: true, oldEndValue: 140 }], ['2025-12-31', 45]) }))
  near(swapped.current.value, 80)
  assert.equal(swapped.current.full, true)
  const replaced = only(report({
    meters: [meter('za', 'a'), meter('zn', 'a', { name: 'Wasser neu' })],
    readings: [...read('za', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 140]), ...read('zn', ['2025-06-30', 5], ['2025-12-31', 45])],
  }))
  near(replaced.current.value, 80)
  assert.deepEqual([replaced.current.full, replaced.previous.full, replaced.previous.unread], [true, true, []])
})

test('Wechsel ohne Endstand: Widerspruch, kein ganzer Wert', () => {
  const r = only(report({ readings: read('za', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 5, { replacement: true }], ['2025-12-31', 45]) }))
  assert.deepEqual(r.current.problems, [{ kind: 'replacement', meter: 'Wasser za' }])
  assert.equal(r.current.full, false)
  assert.equal(r.previous.full, true)
})

test('Rücklauf: genannt nur in dem Zeitraum, in dem er liegt', () => {
  const r = only(report({ readings: read('za', ['2023-12-31', 200], ['2024-12-31', 100], ['2025-12-31', 180]) }))
  assert.deepEqual([r.previous.problems, r.previous.full], [[{ kind: 'negative', meter: 'Wasser za' }], false])
  assert.deepEqual([r.current.problems, r.current.full], [[], true])
})

test('Nichts hochgerechnet: ein halbes Jahr bleibt ein halbes Jahr, die Lücke steht da', () => {
  const r = only(report({ readings: read('za', ['2025-06-30', 0], ['2025-12-31', 40]) }))
  assert.deepEqual([r.current.value, r.current.coveredDays, r.current.periodDays, r.current.full], [40, 184, 365, false])
  assert.deepEqual(r.current.gaps, [{ meter: 'Wasser za', from: '2025-01-01', to: '2025-06-30' }])
  assert.deepEqual([r.previous.value, r.previous.unread], [null, [{ meter: 'Wasser za', last: '2025-12-31', readings: 2 }]])
})

test('Erst zur Jahresmitte bewohnt: keine Lücke der Ablesung, aber auch kein ganzer Zeitraum', () => {
  const r = only(report({ tenancies: [tenancy('t-a', 'a', { start: '2025-07-01' })], readings: read('za', ['2025-06-30', 0], ['2025-12-31', 40]) }))
  assert.deepEqual([r.current.gaps, r.current.full, r.current.coveredDays], [[], false, 184])
})

test('Nur ein Anfangsstand, gar keine Ablesung: Strich mit Grund, nie 0', () => {
  const one = only(report({ readings: read('za', ['2024-12-31', 7]) }))
  assert.deepEqual([one.current.value, one.current.full, one.current.unread], [null, false, [{ meter: 'Wasser za', last: '2024-12-31', readings: 1 }]])
  const none = only(report({}))
  assert.deepEqual([none.current.value, none.current.unread], [null, [{ meter: 'Wasser za', last: null, readings: 0 }]])
})

test('Einer von zwei Zählern nicht abgelesen: Teilwert, nicht ganz', () => {
  const r = only(report({ meters: [meter('za', 'a'), meter('bad', 'a', { name: 'Bad' })], readings: read('za', ...three) }))
  assert.deepEqual([r.current.value, r.current.full, r.current.unread.map((u) => u.meter)], [80, false, ['Bad']])
})

test('Stand einige Tage neben dem Stichtag: zwischen zwei Ablesungen tagesanteilig, am Rand im Spielraum', () => {
  const r = only(report({ readings: read('za', ['2023-12-31', 0], ['2025-01-05', 100], ['2025-12-28', 180]) }))
  assert.equal(r.current.full, true)
  assert.deepEqual(r.current.slack, [{ from: '2025-12-29', to: '2025-12-31' }])
  assert.deepEqual(r.current.interpolated, [{ day: '2024-12-31', before: '2023-12-31', after: '2025-01-05' }])
})

test('Geschätzter Stand und Ablesung in der Zukunft stehen dabei und lassen den Wert gelten', () => {
  const r = only(report({ readings: read('za', ['2023-12-31', 0], ['2024-12-31', 100, { estimated: true, estimateReason: 'kein Zutritt' }], ['2026-12-31', 260]) }))
  assert.deepEqual([r.current.estimated, r.previous.estimated, r.current.full], [['2024-12-31'], ['2024-12-31'], true])
  assert.deepEqual(r.current.problems, [{ kind: 'future', meter: 'Wasser za' }])
})

test('Mieterwechsel: je Mietverhältnis sein Teil, mit und ohne Zwischenablesung', () => {
  const change = [tenancy('alt', 'a', { end: '2025-06-30' }), tenancy('neu', 'a', { start: '2025-07-01' })]
  const measured = only(report({ tenancies: change, readings: read('za', ['2024-12-31', 100], ['2025-06-30', 160], ['2025-12-31', 180]) }))
  assert.deepEqual(measured.tenants.map((t) => [t.tenancyId, t.from, t.to, t.value, t.measured]), [['alt', '2025-01-01', '2025-06-30', 60, true], ['neu', '2025-07-01', '2025-12-31', 20, true]])
  const daily = only(report({ tenancies: change, readings: read('za', ['2024-12-31', 100], ['2025-12-31', 180]) }))
  assert.deepEqual(daily.tenants.map((t) => t.measured), [false, false])
  near(daily.tenants.reduce((a, t) => a + (t.value ?? 0), 0), 80)
})

test('Heizkostenverteiler: mit ihrem Faktor zusammen; fehlt einer, je Gerät eine Zeile', () => {
  const hkv = (id: string, over: Partial<SnapshotMeter>): SnapshotMeter => meter(id, 'a', { type: 'hkv', unit: 'Einheiten', name: id, ...over })
  const readings = [...read('h1', ['2024-12-31', 0], ['2025-12-31', 100]), ...read('h2', ['2024-12-31', 0], ['2025-12-31', 50])]
  const rated = only(report({ meters: [hkv('h1', { hcaScale: 'unit', ratingFactor: 1.5 }), hkv('h2', { hcaScale: 'product' })], readings }))
  assert.deepEqual([rated.current.value, rated.rated], [200, true])
  const raw = report({ meters: [hkv('h1', { hcaScale: 'unit' }), hkv('h2', { hcaScale: 'product' })], readings })
  assert.deepEqual(raw.rows.map((r) => [r.current.value, r.rated]), [[100, false], [50, true]])
})

test('„Sonstiges“ und nicht umrechenbare Einheiten: je Zähler eine Zeile', () => {
  const meters = [meter('x', 'a', { type: 'sonstig', unit: 'm³' }), meter('y', 'a', { type: 'sonstig', unit: 'm³' })]
  assert.equal(report({ meters, readings: [...read('x', ...three), ...read('y', ...three)] }).rows.length, 2)
  const odd = [meter('p', 'a', { unit: 'Pumpenhübe' }), meter('q', 'a', { unit: 'm³' })]
  assert.deepEqual(report({ meters: odd, readings: [...read('p', ...three), ...read('q', ...three)] }).rows.map((r) => r.unit).sort(), ['Pumpenhübe', 'm³'])
})

test('Hauptzähler, Teil des Hauses und Anlage stehen nach den Wohnungen, ein Gerät von früher gar nicht', () => {
  const meters = [meter('teil', null, { scope: 'common' }), meter('anlage', null, { type: 'waerme', unit: 'kWh', heatingPlantId: 'hp' }), meter('haus', null), meter('alt', 'b'), meter('za', 'a')]
  const readings = [...['teil', 'anlage', 'haus', 'za'].flatMap((id) => read(id, ...three)), ...read('alt', ['2019-12-31', 0], ['2020-12-31', 5])]
  const withSuccessor = report({ meters: [...meters, meter('neu', 'b')], readings: [...readings, ...read('neu', ['2020-12-31', 0], ['2025-12-31', 50])] })
  assert.deepEqual(withSuccessor.rows.map((r) => [r.place, r.unitId, r.current.unread.length]), [['unit', 'a', 0], ['unit', 'b', 0], ['house', null, 0], ['common', null, 0], ['plant', null, 0]])
})

// ---------- Invariante ----------

const RUNS = Number(process.env.INV_RUNS ?? 200)
function makeRng(seed: number): () => number {
  let s = seed
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
}

test(`Invariante #1147: Abrechnung und Zähler-Seite nennen denselben Verbrauch wie der Bericht (${RUNS} Bestände)`, () => {
  const rnd = makeRng(20261222)
  const int = (a: number, b: number): number => a + Math.floor(rnd() * (b - a + 1))
  const DAY = 86400000
  const day = (from: string, n: number): string => new Date(Date.parse(`${from}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
  let shared = 0
  let changes = 0
  for (let i = 0; i < RUNS; i++) {
    const units = Array.from({ length: int(1, 4) }, (_, k) => unit(`u${k}`))
    const type = (['kaltwasser', 'waerme', 'strom'] as const)[int(0, 2)] ?? 'kaltwasser'
    const names = type === 'kaltwasser' ? ['m³', 'l'] : ['kWh', 'MWh']
    const tenancies: SnapshotTenancy[] = []
    const meters: SnapshotMeter[] = []
    const readings: SnapshotReading[] = []
    for (const u of units) {
      const end = rnd() < 0.4 ? day('2025-01-01', int(20, 330)) : null
      tenancies.push(tenancy(`${u.id}-1`, u.id, { end }))
      if (end) tenancies.push(tenancy(`${u.id}-2`, u.id, { start: day(end, 1) }))
      for (let k = 0; k < int(1, 2); k++) {
        const id = `z-${u.id}-${k}`
        const name = names[int(0, 1)] ?? 'm³'
        meters.push(meter(id, u.id, { type, unit: name }))
        const dates = [...new Set(['2023-12-31', day('2024-12-20', int(0, 24)), ...(end && rnd() < 0.5 ? [end] : []), day('2025-01-15', int(0, 300)), day('2025-12-20', int(0, 30))])].sort()
        let value = int(0, 500)
        dates.forEach((date, n) => {
          if (n > 0) value += int(0, 400)
          if (n > 0 && rnd() < 0.1) {
            readings.push({ meterId: id, date, value: 0, replacement: true, oldEndValue: value })
            value = 0
          } else readings.push({ meterId: id, date, value })
        })
      }
    }
    const stock = snapshotOf(source({ units, tenancies, meters, readings, costItems: [{ id: 'k', period: calendarPeriod(2025), category: 'Wasser', description: 'x', amountCents: 1_000_000, key: 'meter', meterType: type }] }), 2025)
    const rows = unitConsumption(stock, { asOf: ASOF }).rows
    // Zähler-Seite: je Zähler auf zwei Stellen gerundet, hier in die Einheit der Zeile gebracht
    const overview = new Map(consumptionOverview(stock, { asOf: ASOF }).map((r) => [r.meterId, r.consumption]))
    const base = (name: string): number => { const k = knownUnit(type, name); return k ? k.num / k.den : assert.fail(name) }
    for (const r of rows) {
      const fromPage = r.meters.reduce((a, m) => a + (overview.get(m.id) ?? 0) * base(meters.find((x) => x.id === m.id)?.unit ?? '') / base(r.unit), 0)
      const slack = r.meters.reduce((a, m) => a + 0.0051 * base(meters.find((x) => x.id === m.id)?.unit ?? '') / base(r.unit), 0)
      assert.ok(Math.abs((r.current.value ?? 0) - fromPage) <= slack, `Bestand ${i}, ${r.key}: ${r.current.value} statt ${fromPage}`)
      near(r.tenants.reduce((a, t) => a + (t.value ?? 0), 0), r.current.value ?? 0, `Bestand ${i}, ${r.key}: Mieter`)
      if (r.tenants.length > 1) changes++
    }
    const total = rows.reduce((a, r) => a + (r.current.value ?? 0), 0)
    if (total <= 0) continue
    const s = computeSettlement(stock, { asOf: ASOF })
    for (const t of rows.flatMap((r) => r.tenants)) {
      const share = s.statements.find((x) => x.tenancyId === t.tenancyId)?.totalShareCents ?? assert.fail(t.tenancyId)
      assert.ok(Math.abs(share - ((t.value ?? 0) / total) * 1_000_000) <= 1, `Bestand ${i}, ${t.tenancyId}: ${share} Cent bei ${t.value} von ${total}`)
      shared++
    }
  }
  assert.ok(shared > RUNS && changes > RUNS / 4, `nur ${shared} Anteile, ${changes} Wechsel`)
})
