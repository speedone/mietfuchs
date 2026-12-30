// Bezugszähler und verteilter Rest (#98): Zähler für einen Teil des Hauses.

import { calendarPeriod } from '../../shared/period.ts'
import { dayBefore } from '../../shared/time/day.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { consumptionOverview, taxReport } from '../src/calc.ts'
import { swappedCoverage } from '../src/kernel/readings.ts'
import type { MeterRest } from '../../shared/types.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true })
const meter = (id: string, unitId: string | null, scope?: 'common'): SnapshotMeter => ({
  id, unitId, type: 'strom', ...(scope ? { scope } : {}),
})
const used = (meterId: string, amount: number): SnapshotReading[] => [
  { meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: amount },
]
const strom: SnapshotCostItem = { id: 's', period: calendarPeriod(2025), category: 'Strom', description: 'Strom', amountCents: 40000, key: 'meter', meterType: 'strom' }
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf({
  units: [], tenancies: [], costItems: [strom], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))
const share = (s: ComputedSettlement, id: string) => s.statements.find((st) => st.tenancyId === id)?.totalShareCents
const codes = (s: ComputedSettlement) => s.notices.map((n) => n.code)

const base = (scope?: 'common'): Partial<SnapshotSource> => ({
  units: [unit('a'), unit('b')],
  tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
  meters: [meter('za', 'a'), meter('zb', 'b'), meter('zg', null, scope)],
  readings: [...used('za', 100), ...used('zb', 300), ...used('zg', 1000)],
})

test('common-Zähler wirkt in keine Position ohne meterRest', () => {
  const s = settle(base('common'))
  assert.equal(share(s, 't-a'), 10000)
  assert.equal(share(s, 't-b'), 30000)
  assert.equal(s.landlord.totalCents, 0)
  assert.ok(!codes(s).includes('meter.main-gap'))
})

test('Gegenprobe: derselbe Zähler ohne scope ist Hauptzähler wie bisher', () => {
  const s = settle(base())
  assert.equal(share(s, 't-a'), 10000)
  assert.equal(share(s, 't-b'), 30000)
  assert.ok(codes(s).includes('meter.main-gap'))
})

// #761: Wasser nach Zählern, alle Wohnungen gemessen, der Hauptzähler zeigt mehr: Die Differenz ging ohne Angabe still im
// Verhältnis der Wohnungszähler an die Wohnungen (unter 20 % ohne jeden Hinweis). Jetzt sagt es ein Hinweis mit den
// Mengen; keine Zahl ändert sich, und mit einer gewählten Verteilung des Rests entfällt er.
test('#761: Differenz zum Hauptzähler ohne Angabe: Hinweis mit Mengen, Beträge unverändert, mit Wahl kein Hinweis', () => {
  const mit = (main: number, item: SnapshotCostItem = strom) => settle({ ...base(), readings: [...used('za', 100), ...used('zb', 300), ...used('zg', main)], costItems: [item] })
  const s = mit(440)
  const n = s.notices.find((x) => x.code === 'meter.main-rest-shared') ?? assert.fail(codes(s).join(', '))
  assert.equal(n.level, 'hint')
  assert.equal(n.text, '„Strom“: Der Hauptzähler zeigt 440, die Wohnungszähler zusammen 400. Die Differenz von 40 (9,1 %) verteilt Mietfuchs ohne andere Angabe im Verhältnis der Wohnungszähler; die Wohnungen tragen sie also mit. Soll sie anders verteilt werden, wählen Sie bei der Position unter „Verbrauch ohne eigenen Zähler“ einen Schlüssel; ist es so gewollt, setzen Sie dort bei „wie bisher: nach den Wohnungszählern“ den Haken „So gewollt“. Mit einer Wahl entfällt dieser Hinweis, die Beträge bleiben.')
  assert.deepEqual(n.subject, { kind: 'costItem', id: 's' })
  assert.deepEqual([share(s, 't-a'), share(s, 't-b')], [10000, 30000])
  // Ohne Differenz kein Hinweis; über 20 % der bisherige `meter.main-gap`, jetzt mit demselben Satz zur Differenz.
  assert.ok(!codes(mit(400)).includes('meter.main-rest-shared'))
  const gross = mit(1000)
  assert.deepEqual([codes(gross).includes('meter.main-rest-shared'), codes(gross).includes('meter.main-gap')], [false, true])
  assert.match(gross.notices.find((x) => x.code === 'meter.main-gap')?.text ?? '', /die Differenz tragen damit die Wohnungen im Verhältnis ihrer Zähler mit\.$/)
  // Durchsicht (K2): „wie bisher“ ausdrücklich gewählt (Schlüssel `standard` ohne Zwischenzähler): kein Hinweis, centgleich.
  // Beispiel des Prüfers: Hauptzähler 110, Wohnungszähler 60 und 40, 1.100 € → 660 € und 440 €, mit und ohne Wahl.
  const wasser: SnapshotCostItem = { ...strom, amountCents: 110000 }
  const beispiel = (item: SnapshotCostItem) => settle({ ...base(), readings: [...used('za', 60), ...used('zb', 40), ...used('zg', 110)], costItems: [item] })
  const ohneWahl = beispiel(wasser)
  const soGewollt = beispiel({ ...wasser, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] } })
  assert.deepEqual([share(ohneWahl, 't-a'), share(ohneWahl, 't-b'), share(soGewollt, 't-a'), share(soGewollt, 't-b')], [66000, 44000, 66000, 44000])
  assert.deepEqual([codes(ohneWahl).includes('meter.main-rest-shared'), codes(soGewollt).includes('meter.main-rest-shared')], [true, false])
  // Gewählt „im Verhältnis der Zähler“: kein Hinweis.
  const gewaehlt = mit(440, { ...strom, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } })
  assert.ok(!codes(gewaehlt).includes('meter.main-rest-shared'), codes(gewaehlt).join(', '))
})

// ---------- Rest des Bezugszählers und Zwischenzähler (#98, Task 4) ----------

type Over = Partial<SnapshotUnit>
const room = (id: string, areaM2: number, over: Over = {}): SnapshotUnit => ({ id, name: id, areaM2, participates: true, ...over })
const lease = (id: string, unitId: string, start = '2025-01-01', end: string | null = null, persons = 1): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const gauge = (id: string, unitId: string | null, type: SnapshotMeter['type'], scope?: 'common'): SnapshotMeter => ({
  id, name: id, unitId, type, ...(scope ? { scope } : {}),
})
const rest = (over: Partial<MeterRest> = {}): MeterRest => ({ referenceMeterId: null, behindMeterIds: null, key: 'area', unitIds: null, subMeters: [], ...over })
const water = (amountCents: number, meterRest: MeterRest | null, over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'w', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser', amountCents, key: 'meter', meterType: 'kaltwasser',
  ...(meterRest ? { meterRest } : {}), ...over,
})
const run = (s: Partial<SnapshotSource>, items: SnapshotCostItem[]): ComputedSettlement => computeSettlement(snapshotOf({
  units: [], tenancies: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s, costItems: items,
}, 2025))
const part = (s: ComputedSettlement, reason: string): number =>
  s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).filter((p) => p.reason === reason).reduce((b, p) => b + p.cents, 0), 0)
const notice = (s: ComputedSettlement, code: string) => s.notices.find((n) => n.code === code)

// Zwei Wohnungen mit Zähler (40 und 60 m²), ein Hauptzähler.
const pair = (main: number, a = 400, b = 600): Partial<SnapshotSource> => ({
  units: [room('a', 40), room('b', 60)],
  tenancies: [lease('t-a', 'a'), lease('t-b', 'b')],
  meters: [gauge('za', 'a', 'kaltwasser'), gauge('zb', 'b', 'kaltwasser'), gauge('zm', null, 'kaltwasser')],
  readings: [...used('za', a), ...used('zb', b), ...used('zm', main)],
})

test('Messdifferenz nach Fläche: 400 + 40 und 600 + 60 €', () => {
  const s = run(pair(1100), [water(110000, rest())])
  assert.equal(share(s, 't-a'), 44000)
  assert.equal(share(s, 't-b'), 66000)
  assert.equal(s.landlord.totalCents, 0)
  assert.ok(!codes(s).includes('meter.rest-high'))
  // Bei gleichen Flächen unterscheidet sich das vom Verhältnis der Zähler: 400 + 50 und 600 + 50 €.
  const even = pair(1100)
  const t = run({ ...even, units: [room('a', 50), room('b', 50)] }, [water(110000, rest())])
  assert.equal(share(t, 't-a'), 45000)
  assert.equal(share(t, 't-b'), 65000)
})

test("Messdifferenz im Verhältnis der Zähler ('meter'): genau die heutigen Anteile (Orakel)", () => {
  for (const [main, a, b, amount] of [[1100, 400, 600, 110000], [1000, 333.3, 555.5, 123457], [987.65, 321.1, 600.2, 99999]] as const) {
    const today = run(pair(main, a, b), [water(amount, null)])
    const made = run(pair(main, a, b), [water(amount, rest({ key: 'meter' }))])
    assert.deepEqual([share(made, 't-a'), share(made, 't-b'), made.landlord.totalCents], [share(today, 't-a'), share(today, 't-b'), today.landlord.totalCents], `${main}/${a}/${b}`)
  }
})

// #1367: B gehört nur im zweiten Halbjahr zur Abrechnung; ihr Zähler zeigt vorher 20 und danach 20 m³, A 40, der Hauptzähler 100.
const partlyOutside = (over: Partial<SnapshotSource> = {}): Partial<SnapshotSource> => ({
  units: [room('a', 50), room('b', 50, { participates: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
  tenancies: [lease('t-a', 'a'), lease('t-b', 'b', '2025-07-01')],
  meters: [gauge('za', 'a', 'kaltwasser'), gauge('zb', 'b', 'kaltwasser'), gauge('zm', null, 'kaltwasser')],
  readings: [...used('za', 40), { meterId: 'zb', date: '2024-12-31', value: 0 }, { meterId: 'zb', date: '2025-06-30', value: 20 }, { meterId: 'zb', date: '2025-12-31', value: 40 }, ...used('zm', 100)],
  ...over,
})
test('Zeitweise ausgenommene Einheit (#1367): Ihre Zeit außerhalb nimmt nichts vom Rest auf, wie eine Einheit, die immer außerhalb ist', () => {
  const s = run(partlyOutside(), [water(100000, rest({ key: 'meter' }))])
  // 200 € gemessen außerhalb; der Rest von 20 m³ geht auf 40 und 20 m³
  assert.deepEqual([share(s, 't-a'), share(s, 't-b'), part(s, 'outsideUnit'), s.landlord.totalCents], [53333, 26667, 20000, 20000])
  // Dasselbe mit zwei Einheiten statt einer mit Wechsel
  const p = partlyOutside()
  const two = run({
    ...p, units: [room('a', 50), room('b', 50), room('x', 50, { participates: false })], tenancies: [lease('t-a', 'a'), lease('t-b', 'b')],
    meters: [...(p.meters ?? []), gauge('zx', 'x', 'kaltwasser')], readings: [...used('za', 40), ...used('zb', 20), ...used('zx', 20), ...used('zm', 100)],
  }, [water(100000, rest({ key: 'meter' }))])
  assert.deepEqual([share(two, 't-a'), share(two, 't-b'), part(two, 'outsideUnit')], [53333, 26667, 20000])
  // Ohne Angabe und „wie bisher“ nehmen die Zähler außerhalb weiter teil: 20 von 80 m³
  for (const chosen of [null, rest({ key: 'standard' })]) {
    const old = run(partlyOutside(), [water(100000, chosen)])
    assert.deepEqual([share(old, 't-a'), share(old, 't-b'), part(old, 'outsideUnit')], [50000, 25000, 25000])
  }
})
test('Zeitweise ausgenommene Einheit (#1367): Zeigen die Zähler nur in der Zeit außerhalb etwas, bleibt der Rest beim Vermieter', () => {
  const p = partlyOutside()
  const s = run({ ...p, readings: [...used('za', 0), { meterId: 'zb', date: '2024-12-31', value: 0 }, { meterId: 'zb', date: '2025-06-30', value: 20 }, { meterId: 'zb', date: '2025-12-31', value: 20 }, ...used('zm', 100)] }, [water(100000, rest({ key: 'meter' }))])
  assert.deepEqual([share(s, 't-a'), share(s, 't-b'), part(s, 'outsideUnit'), part(s, 'mainMeterRest')], [0, 0, 20000, 80000])
})

// Maßstab unabhängig von der Berechnung: Menge je Einheit und Nutzung aus den Ablesungen am Tag des Wechsels, der Rest auf alles
// Gemessene innerhalb. Ohne Wechsel im Bestand dieselbe Formel, also auch dieselben Zahlen wie bisher.
test('Invariante (#1367): Der Rest nach den Zählern geht nur auf Verbrauch innerhalb der Abrechnung, bei zufälligen Nutzungswechseln', () => {
  const r = makeRng(1367)
  const int = (n: number): number => Math.floor(r() * n)
  let changed = 0
  let own = 0
  for (let k = 0; k < 400; k++) {
    const day = `2025-${String(2 + int(11)).padStart(2, '0')}-01`
    const eve = dayBefore(day)
    const list = Array.from({ length: 2 + int(4) }, (_, i) => ({ id: `u${i}`, before: 1 + int(60), after: 1 + int(60), kind: i === 0 ? 'rented' : (['rented', 'joins', 'leaves', 'ownThenOut', 'out', 'empty'] as const)[int(6)] ?? 'rented' }))
    const usages = { rented: ['vermietet', 'vermietet'], empty: ['vermietet', 'vermietet'], joins: ['ausgenommen', 'vermietet'], leaves: ['vermietet', 'ausgenommen'], ownThenOut: ['eigen', 'ausgenommen'], out: ['ausgenommen', 'ausgenommen'] } as const
    const measured = list.reduce((a, u) => a + u.before + u.after, 0)
    const extra = int(40)
    const cents = (r() < 0.2 ? -1 : 1) * (10000 + int(300000))
    const s = run({
      units: list.map((u) => room(u.id, 50, { participates: usages[u.kind][0] === 'vermietet', selfUsed: usages[u.kind][0] === 'eigen', ...(usages[u.kind][0] === usages[u.kind][1] ? {} : { usageChanges: [{ from: day, usage: usages[u.kind][1] }] }) })),
      tenancies: list.flatMap((u) => (u.kind === 'rented' ? [lease(`t-${u.id}`, u.id)] : u.kind === 'joins' ? [lease(`t-${u.id}`, u.id, day)] : u.kind === 'leaves' ? [lease(`t-${u.id}`, u.id, '2025-01-01', eve)] : [])),
      meters: [...list.map((u) => gauge(`z${u.id}`, u.id, 'kaltwasser')), gauge('zm', null, 'kaltwasser')],
      readings: [...list.flatMap((u) => [{ meterId: `z${u.id}`, date: '2024-12-31', value: 0 }, { meterId: `z${u.id}`, date: eve, value: u.before }, { meterId: `z${u.id}`, date: '2025-12-31', value: u.before + u.after }]), ...used('zm', measured + extra)],
    }, [water(cents, rest({ key: 'meter' }))])
    const sum = (use: string): number => list.reduce((a, u) => a + (usages[u.kind][0] === use ? u.before : 0) + (usages[u.kind][1] === use ? u.after : 0), 0)
    const outside = sum('ausgenommen')
    const per = cents / (measured + extra)
    const factor = per * (1 + extra / (measured - outside))
    const near = (got: number, raw: number, what: string): void => assert.ok(Math.abs(got - raw) < 1.001, `Fall ${k}, ${what}: ${got} statt ${raw}`)
    for (const u of list) {
      const qty = u.kind === 'rented' ? u.before + u.after : u.kind === 'joins' ? u.after : u.kind === 'leaves' ? u.before : null
      if (qty !== null) near(share(s, `t-${u.id}`) ?? assert.fail(u.id), qty * factor, u.kind)
    }
    near(part(s, 'outsideUnit'), outside * per, 'außerhalb')
    near(part(s, 'selfUse'), sum('eigen') * factor, 'Eigennutzung')
    near(part(s, 'vacancy'), list.filter((u) => u.kind === 'empty').reduce((a, u) => a + u.before + u.after, 0) * factor, 'Leerstand')
    if (extra > 0 && list.some((u) => u.kind === 'joins' || u.kind === 'leaves')) changed++
    if (sum('eigen') > 0) own++
  }
  assert.ok(changed > 100 && own > 50, `${changed} ${own}`)
})

// Gewerbe mit Zähler, zwei Wohnungen ohne (50/50 m²).
const shop = (over: Partial<SnapshotSource> = {}): Partial<SnapshotSource> => ({
  units: [room('g', 100), room('w1', 50), room('w2', 50)],
  tenancies: [lease('t-g', 'g'), lease('t-w1', 'w1'), lease('t-w2', 'w2')],
  meters: [gauge('zg', 'g', 'kaltwasser'), gauge('zm', null, 'kaltwasser')],
  readings: [...used('zg', 200), ...used('zm', 1000)],
  ...over,
})

test('Gewerbe mit Zähler, Wohnungen ohne: Rest an die Wohnungen nach Fläche', () => {
  const s = run(shop(), [water(100000, rest({ unitIds: ['w1', 'w2'] }))])
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(share(s, 't-w1'), 40000)
  assert.equal(share(s, 't-w2'), 40000)
  assert.equal(s.landlord.totalCents, 0)
  // Bei ungemessener Gruppe ist der Rest kein Messfehler: keine Schwelle.
  assert.ok(!codes(s).includes('meter.rest-high'))
  assert.ok(!codes(s).includes('meter.unit-without-meter'), s.warnings.join(' | '))
})

test('Gruppe mit Nutzungswechsel: der Rest geht je Abschnitt nur an Mietverhältnisse der Gruppe', () => {
  const s = run(shop({
    units: [room('g', 100), room('w1', 50), room('w2', 50, { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    tenancies: [lease('t-g', 'g'), lease('t-w1', 'w1'), lease('t-w2', 'w2', '2025-01-01', '2025-06-30')],
  }), [water(100000, rest({ unitIds: ['w1', 'w2'] }))])
  // Rest 80.000 ct: 181 Tage je zur Hälfte, 184 Tage allein an w1.
  const first = 80000 * (181 / 365)
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(share(s, 't-w2'), Math.round(first / 2))
  assert.equal(share(s, 't-w1'), 100000 - 20000 - Math.round(first / 2))
})

test('Allgemeinstrom: Wohnungsstromzähler zählen nicht, Garage über Zwischenzähler direkt, Rest nach Fläche', () => {
  const s = run({
    units: [room('a', 50), room('b', 50), room('c', 0)],
    tenancies: [lease('t-a', 'a'), lease('t-b', 'b'), lease('t-c', 'c')],
    meters: [gauge('za', 'a', 'strom'), gauge('zb', 'b', 'strom'), gauge('zall', null, 'strom', 'common'), gauge('zgar', null, 'strom', 'common')],
    readings: [...used('za', 1500), ...used('zb', 2500), ...used('zall', 2000), ...used('zgar', 200)],
  }, [{
    id: 'as', period: calendarPeriod(2025), category: 'Beleuchtung/Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 100000, key: 'meter', meterType: 'strom',
    meterRest: rest({ referenceMeterId: 'zall', behindMeterIds: [], subMeters: [{ meterId: 'zgar', target: { key: 'direct', unitIds: ['c'] } }] }),
  }])
  assert.equal(share(s, 't-c'), 10000)
  assert.equal(share(s, 't-a'), 45000)
  assert.equal(share(s, 't-b'), 45000)
})

test('Gartenwasser beim Abwasser (excluded): verteilt wie 400/600 auf den ganzen Betrag', () => {
  const p = pair(1200)
  const s = run({ ...p, meters: [...(p.meters ?? []), gauge('zgarten', null, 'kaltwasser', 'common')], readings: [...(p.readings ?? []), ...used('zgarten', 200)] },
    [water(100000, rest({ subMeters: [{ meterId: 'zgarten', target: 'excluded' }] }))])
  assert.equal(share(s, 't-a'), 40000)
  assert.equal(share(s, 't-b'), 60000)
})

test("Bauwasser an den Vermieter ('landlord'): Grund mainMeterRest", () => {
  const p = pair(1100)
  const s = run({ ...p, meters: [...(p.meters ?? []), gauge('zbau', null, 'kaltwasser', 'common')], readings: [...(p.readings ?? []), ...used('zbau', 100)] },
    [water(110000, rest({ subMeters: [{ meterId: 'zbau', target: 'landlord' }] }))])
  assert.equal(share(s, 't-a'), 40000)
  assert.equal(share(s, 't-b'), 60000)
  assert.equal(part(s, 'mainMeterRest'), 10000)
  assert.equal(s.selfUsedShareCents, 0)
})

test("Garten des Vermieters ('selfUse'): Eigenanteil und privat in der Steuer", () => {
  const p = pair(1200)
  const src: SnapshotSource = {
    units: [...(p.units ?? []), room('e', 50, { participates: false, selfUsed: true })],
    tenancies: p.tenancies ?? [],
    meters: [...(p.meters ?? []), gauge('ze', 'e', 'kaltwasser'), gauge('zgarten', null, 'kaltwasser', 'common')],
    readings: [...(p.readings ?? []), ...used('ze', 100), ...used('zgarten', 100)],
    costItems: [water(120000, rest({ subMeters: [{ meterId: 'zgarten', target: 'selfUse' }] }))],
    payments: [], closedSettlements: [],
  }
  const s = computeSettlement(snapshotOf(src, 2025))
  assert.equal(share(s, 't-a'), 40000)
  assert.equal(share(s, 't-b'), 60000)
  assert.equal(s.selfUsedShareCents, 20000)
  const tax = taxReport(snapshotOf(src, 2025))
  const row = tax.expenses.items.find((x) => x.costItemId === 'w') ?? assert.fail('Position fehlt in der Steuerübersicht')
  assert.equal(row.privateCents, 20000)
})

test('Teilnehmer mit Hauptzähler als Bezug: der Verbrauch der Nicht-Teilnehmer geht an den Vermieter', () => {
  const p = pair(1400)
  const s = run({
    ...p, units: [...(p.units ?? []), room('c', 50)], tenancies: [...(p.tenancies ?? []), lease('t-c', 'c')],
    meters: [...(p.meters ?? []), gauge('zc', 'c', 'kaltwasser')], readings: [...(p.readings ?? []), ...used('zc', 300)],
  }, [water(140000, rest(), { participantUnitIds: ['a', 'b'] })])
  assert.equal(share(s, 't-a'), 44000)
  assert.equal(share(s, 't-b'), 66000)
  assert.equal(share(s, 't-c'), 0)
  assert.equal(part(s, 'outsideUnit'), 30000)
})

test('ungemessener bewohnter Nicht-Teilnehmer hinter dem Hauptzähler: rest-mixed, nichts verteilt', () => {
  const s = run(shop({ units: [room('g', 100), room('w1', 50), room('w2', 50), room('x', 30)], tenancies: [lease('t-g', 'g'), lease('t-w1', 'w1'), lease('t-w2', 'w2'), lease('t-x', 'x')] }),
    [water(100000, rest({ unitIds: ['w1', 'w2'] }), { participantUnitIds: ['g', 'w1', 'w2'] })])
  assert.ok(codes(s).includes('meter.rest-mixed'))
  assert.equal(s.landlord.totalCents, 100000)
  assert.match(notice(s, 'meter.rest-mixed')?.text ?? '', /x/)
})

test('gemischte Gruppe: rest-mixed', () => {
  const s = run(shop({ meters: [gauge('zg', 'g', 'kaltwasser'), gauge('zw1', 'w1', 'kaltwasser'), gauge('zm', null, 'kaltwasser')], readings: [...used('zg', 200), ...used('zw1', 300), ...used('zm', 1000)] }),
    [water(100000, rest({ unitIds: ['w1', 'w2'] }))])
  assert.ok(codes(s).includes('meter.rest-mixed'))
  assert.equal(notice(s, 'meter.rest-mixed')?.level, 'error')
  assert.equal(s.landlord.totalCents, 100000)
})

test('Bezugszähler deckt den Zeitraum nicht: ungemessene Gruppe rest-unavailable, gemessene nach den Zählern', () => {
  const short: SnapshotReading[] = [{ meterId: 'zm', date: '2025-03-31', value: 0 }, { meterId: 'zm', date: '2025-12-31', value: 900 }]
  const s = run(shop({ readings: [...used('zg', 200), ...short] }), [water(100000, rest({ unitIds: ['w1', 'w2'] }))])
  assert.ok(codes(s).includes('meter.rest-unavailable'))
  assert.equal(s.landlord.totalCents, 100000)
  assert.equal(share(s, 't-g'), 0)
  const p = pair(0)
  const m = run({ ...p, readings: [...used('za', 400), ...used('zb', 600), ...short] }, [water(100000, rest())])
  assert.equal(share(m, 't-a'), 40000)
  assert.equal(share(m, 't-b'), 60000)
  assert.ok(codes(m).includes('meter.main-partial'))
  assert.ok(!codes(m).includes('meter.rest-unavailable'))
})

test('Rest unter 0: ungemessene Gruppe rest-unavailable, gemessene nach den Zählern mit sub-exceeds-main', () => {
  const s = run(shop({ readings: [...used('zg', 200), ...used('zm', 150)] }), [water(100000, rest({ unitIds: ['w1', 'w2'] }))])
  assert.ok(codes(s).includes('meter.rest-unavailable'))
  const m = run(pair(900), [water(100000, rest())])
  assert.equal(share(m, 't-a'), 40000)
  assert.ok(codes(m).includes('meter.sub-exceeds-main'))
})

test('Zwischenzähler ohne ganzen Zeitraum: sub-incomplete, nichts verteilt', () => {
  const p = pair(1200)
  const s = run({ ...p, meters: [...(p.meters ?? []), gauge('zgarten', null, 'kaltwasser', 'common')], readings: [...(p.readings ?? []), { meterId: 'zgarten', date: '2025-06-30', value: 0 }, { meterId: 'zgarten', date: '2025-12-31', value: 50 }] },
    [water(100000, rest({ subMeters: [{ meterId: 'zgarten', target: 'landlord' }] }))])
  assert.ok(codes(s).includes('meter.sub-incomplete'))
  assert.equal(s.landlord.totalCents, 100000)
})

// ---------- Getauschter Zwischenzähler (#1554) ----------

const read = (meterId: string, ...stands: [string, number][]): SnapshotReading[] => stands.map(([date, value]) => ({ meterId, date, value }))
// Hauptzähler 1.200 m³, Wohnungen 400 und 600 m³, Garten 200 m³ über `garden`; 1.000 €, der Garten zählt nicht mit.
const gardenHouse = (garden: SnapshotReading[], over: Partial<MeterRest> = {}, cents = 100000): ComputedSettlement => {
  const p = pair(1200)
  const ids = [...new Set(garden.map((r) => r.meterId))]
  return run({ ...p, meters: [...(p.meters ?? []), ...ids.map((id) => gauge(id, null, 'kaltwasser', 'common'))], readings: [...(p.readings ?? []), ...garden] },
    [water(cents, rest({ subMeters: ids.map((meterId) => ({ meterId, target: 'excluded' as const })), ...over }))])
}

test('Zwischenzähler ohne Lücke getauscht (#1554): zählt wie ein durchgehender', () => {
  // Durchgehend: 1.200 − 200 = 1.000 m³ für 1.000 €, also 400 und 600 €. Getauscht am 30.06. (120 + 80 m³) dasselbe.
  const whole = gardenHouse(used('g1', 200))
  const swapped = gardenHouse([...read('g1', ['2024-12-31', 0], ['2025-06-30', 120]), ...read('g2', ['2025-06-30', 0], ['2025-12-31', 80])])
  for (const s of [whole, swapped]) {
    assert.deepEqual([share(s, 't-a'), share(s, 't-b'), s.landlord.totalCents], [40000, 60000, 0])
    assert.ok(!codes(s).includes('meter.sub-incomplete'))
  }
  // Im Jahr danach steht der alte noch an der Position: Er misst nichts mehr, der neue das ganze Jahr.
  const after = gardenHouse([...read('g1', ['2023-12-31', 0], ['2024-06-30', 120]), ...read('g2', ['2024-06-30', 0], ['2024-12-31', 80], ['2025-12-31', 280])])
  assert.deepEqual([share(after, 't-a'), share(after, 't-b'), codes(after).includes('meter.sub-incomplete')], [40000, 60000, false])
  // Dreimal getauscht, und als Zwischenzähler an einen Empfänger: 200 von 1.200 m³ für 1.200 € sind 200 € für „a“ dazu.
  const twice = gardenHouse([...read('g1', ['2024-12-31', 0], ['2025-03-31', 50]), ...read('g2', ['2025-03-31', 7], ['2025-06-30', 77]), ...read('g3', ['2025-06-30', 0], ['2025-12-31', 80])],
    { subMeters: ['g3', 'g1', 'g2'].map((meterId) => ({ meterId, target: { key: 'direct', unitIds: ['a'] } })) }, 120000)
  assert.deepEqual([share(twice, 't-a'), share(twice, 't-b'), twice.landlord.totalCents], [60000, 60000, 0])
})

test('Zwischenzähler mit Lücke, gemeinsamen Tagen oder anderem Ziel (#1554): kein Tausch, weiter sub-incomplete', () => {
  const first = read('g1', ['2024-12-31', 0], ['2025-06-30', 120])
  const none = (s: ComputedSettlement, names: RegExp) => {
    assert.match(notice(s, 'meter.sub-incomplete')?.text ?? assert.fail(codes(s).join(', ')), names)
    assert.equal(s.landlord.totalCents, 100000)
  }
  none(gardenHouse([...first, ...read('g2', ['2025-07-01', 0], ['2025-12-31', 80])]), /„g1“ und „g2“/)
  // Zehn gemeinsame Tage: Ob beide nebeneinander messen (zwei Zapfstellen) oder ein Stand den falschen Tag trägt, steht nirgends.
  none(gardenHouse([...first, ...read('g2', ['2025-06-20', 0], ['2025-12-31', 80])]), /„g1“ und „g2“/)
  none(gardenHouse([...first, ...read('g2', ['2025-06-30', 0], ['2025-11-30', 80])]), /„g1“ und „g2“/)
  const other = [...first, ...read('g2', ['2025-06-30', 0], ['2025-12-31', 80])]
  none(gardenHouse(other, { subMeters: [{ meterId: 'g1', target: 'excluded' }, { meterId: 'g2', target: 'landlord' }] }), /„g1“ und „g2“/)
  // Nur einer an der Position gewählt, oder zwei neue nach einem alten: Einer löst nur einen ab.
  none(gardenHouse(other, { subMeters: [{ meterId: 'g1', target: 'excluded' }] }), /„g1“ deckt/)
  none(gardenHouse([...other, ...read('g3', ['2025-06-30', 0], ['2025-12-31', 80])]), /Der Zwischenzähler „g3“ deckt/)
})

test('Zwischenzähler verschiedener Art lösen einander nicht ab (#1554)', () => {
  // Der Warmwasserzähler beginnt am Tag, an dem der Kaltwasserzähler endet: Das ist kein Tausch.
  const p = pair(1200)
  const garden = [...read('g1', ['2024-12-31', 0], ['2025-06-30', 120]), ...read('g2', ['2025-06-30', 0], ['2025-12-31', 80])]
  const s = run({ ...p, meters: [...(p.meters ?? []), gauge('g1', null, 'kaltwasser', 'common'), gauge('g2', null, 'warmwasser', 'common')], readings: [...(p.readings ?? []), ...garden] },
    [water(100000, rest({ subMeters: ['g1', 'g2'].map((meterId) => ({ meterId, target: 'excluded' as const })) }))])
  assert.ok(codes(s).includes('meter.sub-incomplete'))
  assert.equal(s.landlord.totalCents, 100000)
})

test('Welche Zwischenzähler zusammen decken (#1554): ein einzelner Stand und eine Lücke im Vorjahr ergeben keinen Tausch', () => {
  const year = { from: '2025-01-01', to: '2025-12-31' }
  const [old, fresh] = [read('g1', ['2024-12-31', 0], ['2025-06-30', 120]), read('g2', ['2025-06-30', 0], ['2025-12-31', 80])]
  // Ein dritter mit nur einem Stand am Tauschtag misst nichts und gehört nicht dazu, in keiner Reihenfolge.
  const single = read('g0', ['2025-06-30', 5])
  assert.deepEqual(swappedCoverage([old, single, fresh], year), [true, false, true])
  assert.deepEqual(swappedCoverage([fresh, single, old], year), [true, false, true])
  // Der alte hörte im Vorjahr auf, der neue begann erst einen Monat später: Er deckt 2025 allein, der alte nicht.
  assert.deepEqual(swappedCoverage([read('g1', ['2023-12-31', 0], ['2024-06-30', 9]), read('g2', ['2024-07-31', 0], ['2025-12-31', 80])], year), [false, true])
  assert.deepEqual(swappedCoverage([read('g1', ['2023-12-31', 0], ['2024-06-30', 9]), read('g2', ['2024-06-30', 0], ['2025-12-31', 80])], year), [true, true])
})

// Maßstab: derselbe Bestand mit einem Zähler, der durchläuft und an den Tauschtagen abgelesen ist.
test('Invariante (#1554): Ein Zwischenzähler, beliebig oft ohne Lücke getauscht, ergibt jeden Betrag wie ein durchgehender', () => {
  const r = makeRng(1554)
  const int = (n: number): number => Math.floor(r() * n)
  const targets: MeterRest['subMeters'][number]['target'][] = ['excluded', 'landlord', 'selfUse', { key: 'direct', unitIds: ['a'] }, { key: 'area', unitIds: ['b', 'a'] }]
  let gaps = 0
  for (let k = 0; k < 300; k++) {
    const days = [...new Set(Array.from({ length: 1 + int(3) }, () => `2025-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`))].sort()
    const dates = ['2024-12-31', ...days, '2025-12-31']
    const amounts = dates.slice(1).map(() => int(80))
    const target = targets[int(targets.length)] ?? 'excluded'
    const key = (['area', 'units', 'meter', 'standard', 'landlord'] as const)[int(5)] ?? 'area'
    const cents = (r() < 0.2 ? -1 : 1) * (10000 + int(200000))
    let stand = 0
    const through = read('g', ...dates.map((d, i): [string, number] => [d, stand += i === 0 ? 0 : amounts[i - 1] ?? 0]))
    // Die Kennungen in zufälliger Folge: Wer wen ablöst, sagen die Tage, nicht die Namen.
    const names = amounts.map((_, i) => `g${(i * 7 + int(3)) % 100}${i}`)
    const parts = names.flatMap((id, i) => { const start = int(500); return read(id, [dates[i] ?? '', start], [dates[i + 1] ?? '', start + (amounts[i] ?? 0)]) })
    const over = (ids: string[]): Partial<MeterRest> => ({ key, subMeters: [...ids].sort(() => r() - 0.5).map((meterId) => ({ meterId, target })) })
    const money = (s: ComputedSettlement) => [share(s, 't-a'), share(s, 't-b'), part(s, 'selfUse'), part(s, 'mainMeterRest'), s.landlord.totalCents]
    const [one, many] = [gardenHouse(through, over(['g']), cents), gardenHouse(parts, over(names), cents)]
    assert.deepEqual(money(many), money(one), `Fall ${k}: ${JSON.stringify({ dates, amounts, target, key, cents })}`)
    // Gegenprobe: Beginnt der letzte einen Tag später, fehlt ein Tag, und nichts wird verteilt.
    const late = parts.map((x, i) => (i === parts.length - 2 ? { ...x, date: new Date(Date.parse(`${x.date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) } : x))
    if (names.length < 2 || late[late.length - 2]?.date === '2025-12-31') continue
    const s = gardenHouse(late, over(names), cents)
    assert.deepEqual([codes(s).includes('meter.sub-incomplete'), s.landlord.totalCents], [true, cents], `Fall ${k}`)
    gaps++
  }
  assert.ok(gaps > 200, String(gaps))
})

// Hauptzähler 1.000 m³, „g“ vermietet mit Zähler (300), „e“ gleich groß, selbst bewohnt und ohne Zähler; dazu die Zwischenzähler aus `subs`.
const taxOf = (subs: SnapshotReading[], over: Partial<MeterRest>, ownership?: { from?: string, transferMonth?: string }, cents = 100000) => {
  const ids = [...new Set(subs.map((r) => r.meterId))]
  const src: SnapshotSource = { units: [room('g', 80), ownUnit], tenancies: [lease('t-g', 'g')], meters: [gauge('zg', 'g', 'kaltwasser'), gauge('zm', null, 'kaltwasser'), ...ids.map((id) => gauge(id, null, 'kaltwasser', 'common'))],
    readings: [...used('zg', 300), ...used('zm', 1000), ...subs], costItems: [water(cents, rest(over))], payments: [], closedSettlements: [] }
  return taxReport({ ...snapshotOf(src, 2025), ...(ownership ? { ownership } : {}) })
}

test('Getauschter Zwischenzähler in der Anlage V (#1554): derselbe private Teil wie durchgehend', () => {
  // Der Zwischenzähler (200 m³) gehört zur Hälfte zu „e“: 100 m³. Dazu der Rest, 1.000 − 300 − 200 = 500 m³, den nur „e“ verbraucht: 600 von 1.000 €.
  const over = (...ids: string[]): Partial<MeterRest> => ({ key: 'landlord', subMeters: ids.map((meterId) => ({ meterId, target: 'landlord' as const })) })
  const privateCents = (t: ReturnType<typeof taxOf>) => t.expenses.items.map((x) => x.privateCents)
  assert.deepEqual(privateCents(taxOf(used('g1', 200), over('g1'))), [60000])
  assert.deepEqual(privateCents(taxOf([...read('g1', ['2024-12-31', 0], ['2025-06-30', 120]), ...read('g2', ['2025-06-30', 0], ['2025-12-31', 80])], over('g1', 'g2'))), [60000])
})

test('Invariante (#1554): Ein ohne Lücke getauschter Zwischenzähler ergibt in der Anlage V jeden Betrag wie ein durchgehender, auch mit Kauf', () => {
  const r = makeRng(15542)
  const int = (n: number): number => Math.floor(r() * n)
  const targets: MeterRest['subMeters'][number]['target'][] = ['excluded', 'landlord', 'selfUse', { key: 'direct', unitIds: ['g'] }, { key: 'direct', unitIds: ['e'] }, { key: 'area', unitIds: ['g', 'e'] }, { key: 'units', unitIds: ['g', 'e'] }, { key: 'persons', unitIds: ['g', 'e'] }]
  const keys = ['area', 'units', 'persons', 'meter', 'standard', 'landlord', 'selfUse'] as const
  const day = (): string => `2025-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
  let bought = 0
  for (let k = 0; k < 280; k++) {
    const dates = ['2024-12-31', ...[...new Set(Array.from({ length: 1 + int(3) }, day))].sort(), '2025-12-31']
    const amounts = dates.slice(1).map(() => int(80))
    const target = targets[k % targets.length] ?? 'excluded'
    const key = keys[k % keys.length] ?? 'area'
    const from = day()
    const ownership = [undefined, { from }, { transferMonth: from.slice(0, 7) }][int(3)]
    if (ownership) bought++
    let stand = 0
    const through = read('g0', ...dates.map((d, i): [string, number] => [d, stand += i === 0 ? 0 : amounts[i - 1] ?? 0]))
    const names = amounts.map((_, i) => `s${(i * 7 + int(3)) % 100}${i}`)
    const parts = names.flatMap((id, i) => read(id, [dates[i] ?? '', 5], [dates[i + 1] ?? '', 5 + (amounts[i] ?? 0)]))
    const items = (subs: SnapshotReading[], ids: string[]) => taxOf(subs, { key, subMeters: ids.map((meterId) => ({ meterId, target })) }, ownership, 10000 + 137 * k).expenses
    assert.deepEqual(items(parts, names), items(through, ['g0']), `Fall ${k}: ${JSON.stringify({ dates, amounts, target, key, ownership })}`)
  }
  assert.ok(bought > 100, String(bought))
})

// Küche und Bad können nebeneinander messen, und bei einem Tausch zeigen beide zusammen den Verbrauch, auch wenn der Endstand des alten zu spät
// datiert ist. Welche der beiden Lagen es ist, steht nirgends, auch nicht in der Marktlokation (HT und NT haben dieselbe): Betrag und Frage bleiben.
test('Zwei Zähler einer Wohnung mit gemeinsamen Tagen (#1554): Beide zählen, und die Abrechnung fragt nach', () => {
  // „a“: alt 190 m³ bis 10.07., neu 180 m³ ab 30.06., zusammen 370; „b“ 370: je die Hälfte von 1.000 €.
  const s = run({ units: [room('a', 50), room('b', 50)], tenancies: [lease('t-a', 'a'), lease('t-b', 'b')],
    meters: [gauge('alt', 'a', 'strom'), gauge('neu', 'a', 'strom'), gauge('zb', 'b', 'strom')],
    readings: [...read('alt', ['2024-12-31', 0], ['2025-07-10', 190]), ...read('neu', ['2025-06-30', 0], ['2025-12-31', 180]), ...used('zb', 370)] },
  [{ ...strom, amountCents: 100000 }])
  assert.deepEqual([share(s, 't-a'), share(s, 't-b')], [50000, 50000])
  assert.ok(codes(s).includes('meter.replaced-assumed'), codes(s).join(', '))
})

test('Mieterwechsel mit Personen: der Rest über den Zeitraum, nach Personentagen', () => {
  const s = run(shop({
    tenancies: [lease('t-g', 'g'), lease('t1', 'w1', '2025-01-01', '2025-06-30', 2), lease('t2', 'w1', '2025-07-01', null, 1), lease('t3', 'w2')],
  }), [water(100000, rest({ unitIds: ['w1', 'w2'], key: 'persons' }))])
  // Personentage: t1 2 × 181 = 362, t2 184, t3 365, zusammen 911; Rest 80.000 ct.
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(share(s, 't1'), 31789)
  assert.equal(share(s, 't2'), 16158)
  assert.equal(share(s, 't3'), 32053)
})

test('rest-high ab mehr als 20 % bei ganz gemessener Gruppe, mit Betrag je Mieter', () => {
  const s = run(pair(1500), [water(150000, rest())])
  const n = notice(s, 'meter.rest-high') ?? assert.fail(s.warnings.join(' | '))
  assert.equal(n.level, 'warning')
  // Rest 500 von 1.500 = 50.000 ct, nach Fläche 40/60.
  assert.match(n.text, /200,00 €/)
  assert.match(n.text, /300,00 €/)
  assert.ok(!codes(run(pair(1250), [water(125000, rest())])).includes('meter.rest-high'), 'genau 20 % ist noch keine Warnung')
  assert.ok(s.legalBasis?.values.some((v) => v.id === 'practice.meter-rest-high'), 'Schwelle im Rechtsstand')
})

test('Rechenweg: Bezugszähler mit Anfangs- und Endstand, Summe der Zähler, Rest, Schlüssel', () => {
  const s = run(pair(1100), [water(110000, rest())])
  const steps = s.statements.find((st) => st.tenancyId === 't-a')?.rows[0]?.steps ?? assert.fail('kein Rechenweg')
  const text = steps.map((x) => `${x.label}: ${x.value}`).join('\n')
  assert.match(text, /Bezugszähler: „zm“.*0 am 31\.12\.2024.*1\.100 am 31\.12\.2025/)
  assert.match(text, /Zähler dahinter: .*1\.000/)
  assert.match(text, /Allgemeinverbrauch: 1\.100 − 1\.000 = 100/)
  assert.match(text, /Wohnfläche/)
  assert.ok(steps.some((x) => x.term === 'referenceMeter') && steps.some((x) => x.term === 'meterRest'))
})

// ---------- Fix-Runde 1: Rest beim Vermieter oder als Eigenanteil, Eichfrist ----------

// Gewerbe mit Zähler (200 von 1.000), dazu eine Einheit e ohne Zähler.
const withOwn = (e: SnapshotUnit, extra: SnapshotTenancy[] = [], readings: SnapshotReading[] = used('zg', 200)): SnapshotSource => ({
  units: [room('g', 100), e],
  tenancies: [lease('t-g', 'g'), ...extra],
  meters: [gauge('zg', 'g', 'kaltwasser'), gauge('zm', null, 'kaltwasser')],
  readings: [...readings, ...used('zm', 1000)],
  costItems: [], payments: [], closedSettlements: [],
})
const settleSrc = (src: SnapshotSource, item: SnapshotCostItem) => computeSettlement(snapshotOf({ ...src, costItems: [item] }, 2025))
const privateOf = (src: SnapshotSource, item: SnapshotCostItem) =>
  (taxReport(snapshotOf({ ...src, costItems: [item] }, 2025)).expenses.items.find((x) => x.costItemId === item.id) ?? assert.fail('Position fehlt')).privateCents
const ownUnit = room('e', 80, { participates: false, selfUsed: true })

test("Rest 'landlord': an den Vermieter als mainMeterRest", () => {
  const src = withOwn(room('e', 80), [lease('t-e', 'e')])
  const s = settleSrc(src, water(100000, rest({ key: 'landlord' })))
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(share(s, 't-e'), 0)
  assert.equal(part(s, 'mainMeterRest'), 80000)
  assert.equal(s.selfUsedShareCents, 0)
})

test("Rest 'selfUse' bei nur selbstgenutzter Einheit ohne Zähler: Eigenanteil, privat in der Steuer", () => {
  const src = withOwn(ownUnit)
  const item = water(100000, rest({ key: 'selfUse' }))
  const s = settleSrc(src, item)
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(s.selfUsedShareCents, 80000)
  assert.equal(privateOf(src, item), 80000)
})

test("Rest 'selfUse' bei vermieteter Einheit ohne Zähler: kein Eigenanteil, beim Vermieter mit Hinweis", () => {
  const src = withOwn(room('e', 80), [lease('t-e', 'e')])
  const item = water(100000, rest({ key: 'selfUse' }))
  const s = settleSrc(src, item)
  assert.equal(s.selfUsedShareCents, 0)
  assert.equal(part(s, 'mainMeterRest'), 80000)
  assert.equal(privateOf(src, item), 0)
  // Ohne selbstgenutzte Einheit wie bei #116 ohne den Satz zum Eigenanteil.
  assert.match(notice(s, 'meter.unit-without-meter')?.text ?? '', /für e gibt es keinen abgelesenen Zähler.*geht an den Vermieter/)
})

test("Rest 'selfUse' bei Lücke im Zähler eines Mieters: geschätzt geteilt nach Fläche und Tagen ohne Messwert (#1469)", () => {
  const gap: SnapshotReading[] = [{ meterId: 'zg', date: '2025-03-31', value: 0 }, { meterId: 'zg', date: '2025-12-31', value: 150 }]
  const s = settleSrc(withOwn(ownUnit, [], gap), water(100000, rest({ key: 'selfUse' })))
  // Rest 850 m³ = 850,00 €. e 80 m² an 365 Tagen, g 100 m² an 90 Tagen: 850 × 29.200/38.200 = 649,74 € Eigenanteil.
  assert.equal(s.selfUsedShareCents, 64974)
  assert.match(notice(s, 'meter.unit-partial')?.text ?? '', /rund 649,74 € sind Ihr Eigenanteil.*rund 200,26 € bleiben beim Vermieter/)
})

test("Rest 'selfUse' ohne Einheit ohne Zähler: Messdifferenz, kein Eigenanteil", () => {
  const p = pair(1100)
  const s = run(p, [water(110000, rest({ key: 'selfUse' }))])
  assert.equal(s.selfUsedShareCents, 0)
  assert.equal(part(s, 'mainMeterRest'), 10000)
  assert.ok(codes(s).includes('meter.rest-not-self'), s.warnings.join(' | '))
})

test("Rest 'selfUse' bei Nutzungswechsel: Eigenanteil nur für die Tage, an denen die Einheit ohne Zähler selbstgenutzt ist", () => {
  const e = room('e', 80, { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })
  const s = settleSrc(withOwn(e, [lease('t-e', 'e', '2025-07-01')]), water(100000, rest({ key: 'selfUse' })))
  // 181 von 365 Tagen selbstgenutzt: 80.000 × 181/365 = 39.671,23 ct Eigenanteil, der Rest beim Vermieter.
  assert.equal(s.selfUsedShareCents, Math.round(80000 * 181 / 365))
  assert.ok(codes(s).includes('meter.unit-without-meter'))
  // Steht e danach leer, steckt im Rest nur eigener Verbrauch (#1469).
  assert.equal(settleSrc(withOwn(e), water(100000, rest({ key: 'selfUse' }))).selfUsedShareCents, 80000)
})

test('Eichfrist gilt auch für Bezugs- und Zwischenzähler ohne Wohnung (scope common)', () => {
  const snap = snapshotOf({
    units: [room('a', 50)], tenancies: [lease('t-a', 'a')], costItems: [], payments: [], closedSettlements: [],
    meters: [{ ...gauge('zall', null, 'kaltwasser', 'common'), calibratedUntil: 2020 }, { ...gauge('zm', null, 'kaltwasser'), calibratedUntil: 2020 }],
    readings: [...used('zall', 100), ...used('zm', 100)],
  }, 2025)
  const overview = consumptionOverview(snap)
  for (const id of ['zall', 'zm']) {
    assert.ok(overview.find((r) => r.meterId === id)?.notices.some((n) => n.code === 'meter.calibration-overdue'), id)
  }
})

test('Allgemeinstrom ohne Zähler dahinter: kein „0 gemessen“ in der Verteilbasis', () => {
  const s = run({
    units: [room('a', 50), room('b', 50)], tenancies: [lease('t-a', 'a'), lease('t-b', 'b')],
    meters: [gauge('za', 'a', 'strom'), gauge('zall', null, 'strom', 'common')], readings: [...used('za', 1500), ...used('zall', 2000)],
  }, [{ id: 'as', period: calendarPeriod(2025), category: 'Beleuchtung/Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 100000, key: 'meter', meterType: 'strom', meterRest: rest({ referenceMeterId: 'zall', behindMeterIds: [] }) }])
  const row = s.statements.find((st) => st.tenancyId === 't-a')?.rows[0] ?? assert.fail('keine Zeile')
  assert.doesNotMatch(row.basisText ?? '', /gemessen/)
  assert.equal(row.shareCents, 50000)
})

test('Zwischenzähler direkt an eine selbstgenutzte Wohnung: ein Mietverhältnis ohne Abrechnung dort zählt zur Eigennutzung', () => {
  // Wie die Direktzuordnung: e ist selbstgenutzt, ein dort eingetragenes Mietverhältnis hat keine Abrechnung.
  const p = pair(1100)
  const s = run({
    ...p, units: [...(p.units ?? []), room('e', 50, { participates: false, selfUsed: true })], tenancies: [...(p.tenancies ?? []), lease('t-e', 'e')],
    meters: [...(p.meters ?? []), gauge('ze', 'e', 'kaltwasser'), gauge('zgarten', null, 'kaltwasser', 'common')],
    readings: [...(p.readings ?? []), ...used('ze', 0), ...used('zgarten', 100)],
  }, [water(110000, rest({ subMeters: [{ meterId: 'zgarten', target: { key: 'direct', unitIds: ['e'] } }] }))])
  assert.equal(s.selfUsedShareCents, 10000)
  assert.equal(part(s, 'outsideUnit'), 0)
})

// ---------- Fix-Runde 2: Hinweise beim Eigenanteil wie bei #116 ----------

test("'selfUse' mit Bezugszähler der Einliegerwohnung: eine vermietete Wohnung mit eigenem Zähler, der nicht dahinter hängt, wird genannt, mit Rat zu den Teilnehmern", () => {
  const src: SnapshotSource = {
    units: [room('g', 60), room('e', 80, { participates: false, selfUsed: true }), room('h', 70)],
    tenancies: [lease('t-g', 'g'), lease('t-h', 'h')],
    meters: [gauge('zg', 'g', 'kaltwasser'), gauge('zh', 'h', 'kaltwasser'), gauge('zref', null, 'kaltwasser', 'common')],
    readings: [...used('zg', 200), ...used('zh', 300), ...used('zref', 1000)],
    costItems: [], payments: [], closedSettlements: [],
  }
  const s = settleSrc(src, water(100000, rest({ referenceMeterId: 'zref', behindMeterIds: ['zg'], key: 'selfUse' })))
  // Ob h doch dahinter hängt, ist offen: Der Rest (800,00 €) wird nach Fläche geteilt, 80 zu 70 m² (#1469).
  assert.equal(s.selfUsedShareCents, 42667)
  const texts = s.notices.filter((n) => n.code === 'meter.unit-without-meter').map((n) => n.text)
  assert.ok(texts.some((t) => /h hat einen Zähler „Kaltwasser“, der nicht hinter dem Bezugszähler hängt/.test(t) && /nur bestimmte Wohnungen beteiligen/.test(t)), texts.join(' | '))
  assert.ok(texts.every((t) => !/für e und h gibt es keinen/.test(t)), texts.join(' | '))
  // Mit den Teilnehmern, die hinter dem Bezug hängen, ist der Rest Eigenanteil.
  const narrowed = settleSrc(src, water(100000, rest({ referenceMeterId: 'zref', behindMeterIds: ['zg'], key: 'selfUse' }), { participantUnitIds: ['g', 'e'] }))
  assert.equal(narrowed.selfUsedShareCents, 80000)
})

test("'selfUse': die Lücke im Zähler einer vermieteten Einheit außerhalb der Abrechnungseinheit wird genannt", () => {
  const gap: SnapshotReading[] = [{ meterId: 'zx', date: '2025-03-31', value: 0 }, { meterId: 'zx', date: '2025-12-31', value: 50 }]
  const src = withOwn(ownUnit, [lease('t-x', 'x')])
  const s = settleSrc({ ...src, units: [...src.units, room('x', 40, { participates: false })], meters: [...src.meters, gauge('zx', 'x', 'kaltwasser')], readings: [...src.readings, ...gap] },
    water(100000, rest({ key: 'selfUse' })))
  // Rest 750,00 €; e 80 m² × 365, x 40 m² × 90 Tage: 750 × 29.200/32.800 = 667,68 € (#1469).
  assert.equal(s.selfUsedShareCents, 66768)
  assert.match(notice(s, 'meter.unit-partial')?.text ?? '', /x \(/)
})

test("'selfUse' mit Lücke und vermieteter Einheit ohne Zähler: beide Hinweise wie bei #116", () => {
  const gap: SnapshotReading[] = [{ meterId: 'zg', date: '2025-03-31', value: 0 }, { meterId: 'zg', date: '2025-12-31', value: 150 }]
  const src = withOwn(ownUnit, [lease('t-r', 'r')], gap)
  const s = settleSrc({ ...src, units: [...src.units, room('r', 40)] }, water(100000, rest({ key: 'selfUse' })))
  assert.ok(codes(s).includes('meter.unit-partial'))
  // Rest 850,00 €: e 80 × 365, r 40 × 365, g 100 × 90: 850 × 29.200/52.800 = 470,08 € (#1469). Die Schätzung steht nur einmal da.
  assert.equal(s.selfUsedShareCents, 47008)
  assert.match(notice(s, 'meter.unit-without-meter')?.text ?? '', /auf e, r und g: rund 470,08 € sind Ihr Eigenanteil/)
  assert.match(notice(s, 'meter.unit-partial')?.text ?? '', /den Mietfuchs zwischen Eigenanteil und Vermieter schätzt \(siehe den Hinweis zu den Einheiten ohne Zähler\)/)
})

test("'selfUse' ohne gemeinsamen Tag der Eigennutzung: Der Rest hängt daran, wer in der übrigen Zeit dort wohnt (#1469)", () => {
  const e1 = room('e1', 40, { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })
  const e2 = room('e2', 40, { participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })
  const src = withOwn(e1)
  const s = settleSrc({ ...src, units: [...src.units, e2] }, water(100000, rest({ key: 'selfUse' })))
  // In der übrigen Zeit wohnt niemand dort: Der Rest ist eigener Verbrauch.
  assert.deepEqual([s.selfUsedShareCents, codes(s).includes('meter.unit-without-meter')], [80000, false])
  // Wohnt in e1 ab Juli ein Mieter: eigene Tage 181 + 184, seine 184, gleiche Fläche: 800 × 365/549 = 531,88 €.
  const let_ = settleSrc({ ...src, units: [...src.units, e2], tenancies: [...src.tenancies, lease('t-e1', 'e1', '2025-07-01')] }, water(100000, rest({ key: 'selfUse' })))
  assert.equal(let_.selfUsedShareCents, 53188)
  assert.match(notice(let_, 'meter.unit-without-meter')?.text ?? assert.fail(let_.warnings.join(' | ')), /auf e1 und e2: rund 531,88 € sind Ihr Eigenanteil/)
})

// ---------- Abschlussdurchsicht (#98) ----------

// I1: Der Abzug beim Betriebsstrom ist ein Ausschnitt seiner Stromrechnung. Rechnet er ohne deren Angabe zum Bezugszähler,
// zahlen die Mieter den Abzug zu wenig ab (400/600 statt 320/480 €); das muss der Hinweis sagen.
test('Betriebsstrom: Abzug ohne die Angabe zum Bezugszähler seiner Stromrechnung ergibt heating.operating-power-key', () => {
  const general = rest({ referenceMeterId: 'as', behindMeterIds: [] })
  const g: SnapshotCostItem = { id: 'g', period: calendarPeriod(2025), category: 'Beleuchtung/Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 100000, key: 'meter', meterType: 'strom', meterRest: general }
  const d: SnapshotCostItem = { id: 'd', period: calendarPeriod(2025), category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom', amountCents: -20000, key: 'meter', meterType: 'strom', operatingPower: 'deduction', operatingPowerGeneralId: 'g' }
  const src: Partial<SnapshotSource> = {
    units: [room('a', 40), room('b', 60)], tenancies: [lease('t-a', 'a'), lease('t-b', 'b')],
    meters: [gauge('as', null, 'strom', 'common')], readings: used('as', 5000),
  }
  const without = run(src, [g, d])
  assert.ok(codes(without).includes('heating.operating-power-key'), without.warnings.join(' | '))
  const copied = run(src, [g, { ...d, meterRest: general }])
  assert.deepEqual([share(copied, 't-a'), share(copied, 't-b'), copied.landlord.totalCents], [32000, 48000, 0])
  assert.ok(!codes(copied).includes('heating.operating-power-key'))
})

// M3: Ein anderer Empfänger des Allgemeinverbrauchs ist ein anderer Schlüssel als im Vorjahr.
test('Schlüssel gegenüber dem Vorjahr: ein anderer Rest-Schlüssel ergibt key.changed-from-previous-year', () => {
  const before = water(110000, rest({ key: 'area' }), { id: 'alt', period: calendarPeriod(2024) })
  const changed = (now: MeterRest | null) => computeSettlement(snapshotOf({
    ...pair(1100), costItems: [before, water(110000, now)], payments: [], closedSettlements: [],
  } as SnapshotSource, 2025)).notices.filter((n) => n.code === 'key.changed-from-previous-year')
  assert.equal(changed(rest({ key: 'area' })).length, 0)
  const found = changed(rest({ key: 'meter' }))
  assert.equal(found.length, 1)
  assert.match(found[0]?.text ?? '', /Allgemeinverbrauch/)
  assert.equal(changed(null).length, 1)
})

// ---------- Abschlussdurchsicht I2: „tragen Sie (wie bisher)“ mit Zwischenzähler ('standard') ----------

// Ohne Zwischenzähler rechnet 'standard' Zahl für Zahl wie ohne Angabe (#116): ganz gemessen nach den Zählern (auch die
// Zähler außerhalb der Abrechnungseinheit nehmen die Differenz mit auf), sonst Rest beim Vermieter oder als Eigenanteil,
// bei kurzem oder zu kleinem Hauptzähler nach den Zählern.
test("'standard' ohne Zwischenzähler, am Hauptzähler und ohne Teilnehmer: dieselben Beträge wie ohne Angabe (#116) in diesen Beständen", () => {
  const outside: Partial<SnapshotSource> = (() => {
    const p = pair(1250)
    return { ...p, units: [...(p.units ?? []), room('x', 30, { participates: false })], tenancies: [...(p.tenancies ?? []), lease('t-x', 'x')],
      meters: [...(p.meters ?? []), gauge('zx', 'x', 'kaltwasser')], readings: [...(p.readings ?? []), ...used('zx', 100)] }
  })()
  const short = (s: Partial<SnapshotSource>): Partial<SnapshotSource> => ({ ...s, readings: [...(s.readings ?? []).filter((r) => r.meterId !== 'zm'), { meterId: 'zm', date: '2025-06-30', value: 0 }, { meterId: 'zm', date: '2025-12-31', value: 900 }] })
  const cases: [string, Partial<SnapshotSource>][] = [
    ['ganz gemessen', pair(1100)], ['krumm', pair(987.65, 321.1, 600.2)], ['Zähler außerhalb', outside],
    ['vermietet ohne Zähler', shop()], ['selbstgenutzt ohne Zähler', withOwn(ownUnit)],
    ['Lücke', withOwn(ownUnit, [], [{ meterId: 'zg', date: '2025-03-31', value: 0 }, { meterId: 'zg', date: '2025-12-31', value: 150 }])],
    ['Hauptzähler kurz', short(shop())], ['Hauptzähler zu klein', pair(900)],
  ]
  const watched = ['meter.unit-without-meter', 'meter.main-partial', 'meter.sub-exceeds-main', 'meter.unit-partial']
  const money = (s: ComputedSettlement) => ({
    shares: s.statements.map((st) => [st.tenancyId, st.totalShareCents]), landlord: s.landlord.totalCents, self: s.selfUsedShareCents,
    parts: ['mainMeterRest', 'outsideUnit', 'vacancy', 'selfUse'].map((r) => part(s, r)),
  })
  for (const [label, src] of cases) {
    const today = run(src, [water(123457, null)])
    const made = run(src, [water(123457, rest({ key: 'standard' }))])
    assert.deepEqual(money(made), money(today), label)
    // Zeigt der Hauptzähler weniger als die Zähler, sagen es beide Wege (Praxistest vor 0.22: vorher prüfte #116 den
    // Hauptzähler ganz gemessen nicht, und nur 'standard' warnte).
    assert.deepEqual(codes(made).filter((c) => watched.includes(c)).sort(), codes(today).filter((c) => watched.includes(c)).sort(), label)
    if (label === 'Hauptzähler zu klein') assert.ok(codes(today).includes('meter.sub-exceeds-main'), label)
    assert.ok(!made.notices.some((n) => n.level === 'error'), `${label}: ${made.warnings.join(' | ')}`)
  }
})

// Der Garten des Vermieters (50 m³ von 1.150 m³) an den Vermieter, der Rest wie bisher: im ganz gemessenen Haus nach den
// Zählern, also wie im Verhältnis der Zähler (Zahlen der Durchsicht: 440/660 €, Vermieter 50 €).
const garden = (s: Partial<SnapshotSource>, value = 50): Partial<SnapshotSource> => ({
  ...s, meters: [...(s.meters ?? []), gauge('zgarten', null, 'kaltwasser', 'common')], readings: [...(s.readings ?? []), ...used('zgarten', value)],
})
const toLandlord = [{ meterId: 'zgarten', target: 'landlord' as const }]

test("'standard' mit Garten im ganz gemessenen Haus: wie im Verhältnis der Zähler", () => {
  const src = garden(pair(1150))
  const made = run(src, [water(115000, rest({ key: 'standard', subMeters: toLandlord }))])
  const meter = run(src, [water(115000, rest({ key: 'meter', subMeters: toLandlord }))])
  assert.deepEqual([share(made, 't-a'), share(made, 't-b'), made.landlord.totalCents], [44000, 66000, 5000])
  assert.deepEqual([share(made, 't-a'), share(made, 't-b'), made.landlord.totalCents], [share(meter, 't-a'), share(meter, 't-b'), meter.landlord.totalCents])
})

test("'standard' mit Garten und vermieteter Einheit ohne Zähler: Rest beim Vermieter mit dem Hinweis von #116", () => {
  const s = run(garden(shop(), 100), [water(100000, rest({ key: 'standard', subMeters: toLandlord }))])
  assert.deepEqual([share(s, 't-g'), share(s, 't-w1'), share(s, 't-w2')], [20000, 0, 0])
  assert.equal(part(s, 'mainMeterRest'), 80000)
  assert.equal(s.selfUsedShareCents, 0)
  assert.match(notice(s, 'meter.unit-without-meter')?.text ?? '', /für w1 und w2 gibt es keinen abgelesenen Zähler.*geht an den Vermieter/)
})

test("'standard' mit Garten und nur selbstgenutzter Einheit ohne Zähler: Rest als Eigenanteil", () => {
  const src = garden(withOwn(ownUnit) as Partial<SnapshotSource>, 100) as SnapshotSource
  const item = water(100000, rest({ key: 'standard', subMeters: toLandlord }))
  const s = settleSrc(src, item)
  assert.equal(share(s, 't-g'), 20000)
  assert.equal(s.selfUsedShareCents, 70000)
  assert.equal(part(s, 'mainMeterRest'), 10000)
  assert.ok(!codes(s).includes('meter.rest-not-self'))
})

test("'standard' mit Garten und kurzem Hauptzähler: nach den Zählern wie bei #116, kein Fehler", () => {
  const src = garden(shop(), 100)
  const s = run({ ...src, readings: [...(src.readings ?? []).filter((r) => r.meterId !== 'zm'), { meterId: 'zm', date: '2025-06-30', value: 0 }, { meterId: 'zm', date: '2025-12-31', value: 900 }] },
    [water(90000, rest({ key: 'standard', subMeters: toLandlord }))])
  assert.ok(!codes(s).includes('meter.rest-unavailable'), s.warnings.join(' | '))
  assert.ok(codes(s).includes('meter.main-partial'))
  assert.ok(codes(s).includes('meter.unit-without-meter'))
  // 200 m³ der Gewerbeeinheit und 100 m³ Garten: 60.000 und 30.000.
  assert.deepEqual([share(s, 't-g'), share(s, 't-w1'), part(s, 'mainMeterRest')], [60000, 0, 30000])
})

// M1: Eine selbstgenutzte Einheit, deren eigener Zähler nicht hinter dem Bezug hängt, ist gemessen (nur woanders); ihr
// Verbrauch steckt nicht im Rest. Vorher galt sie als Einheit ohne Zähler, und der ganze Rest (600 von 1.000 €) wurde
// still privat.
test("'selfUse': selbstgenutzte Einheit mit Zähler, der nicht hinter dem Bezug hängt, macht den Rest nicht still zum Eigenanteil", () => {
  const src: SnapshotSource = {
    units: [room('a', 40), room('s', 60, { selfUsed: true, participates: false, selfPersons: 1 })], tenancies: [lease('t-a', 'a')],
    meters: [gauge('za', 'a', 'kaltwasser'), gauge('zs', 's', 'kaltwasser'), gauge('ref', null, 'kaltwasser', 'common')],
    readings: [...used('za', 400), ...used('zs', 300), ...used('ref', 1000)], costItems: [], payments: [], closedSettlements: [],
  }
  const s = settleSrc(src, water(100000, rest({ referenceMeterId: 'ref', behindMeterIds: ['za'], key: 'selfUse' })))
  assert.equal(share(s, 't-a'), 40000)
  assert.equal(s.selfUsedShareCents, 0)
  assert.equal(part(s, 'mainMeterRest'), 60000)
  assert.ok(codes(s).includes('meter.rest-not-self'), s.warnings.join(' | '))
  assert.ok(s.notices.some((n) => n.code === 'meter.unit-without-meter' && /s hat einen Zähler „Kaltwasser“, der nicht hinter dem Bezugszähler hängt/.test(n.text)), s.warnings.join(' | '))
})

// Nachprüfung der Abschlussdurchsicht: „wie bisher“ gibt es nur am Hauptzähler, ohne Empfänger und ohne Teilnehmer; #116 nimmt den Hauptzähler nie,
// wenn Teilnehmer gesetzt sind. Kommt eine solche Angabe doch an (Backup, alte Schnittstelle), wird die Position nicht
// still anders verteilt, sondern gar nicht, mit Fehler, und der Vermieter trägt sichtbar. Zahlen der Durchsicht: ohne
// Angabe trägt a 1.150 €; mit 'standard' gingen still 690 € bzw. 710 € an den Vermieter.
test("'standard' mit Teilnehmern, anderem Bezugszähler oder Empfängern: Fehler, nicht verteilt", () => {
  const src = garden(pair(1150))
  const plain = run(src, [water(115000, null, { participantUnitIds: ['a'] })])
  assert.deepEqual([share(plain, 't-a'), plain.landlord.totalCents], [115000, 0])
  const cases: [string, SnapshotCostItem][] = [
    ['Teilnehmer', water(115000, rest({ key: 'standard' }), { participantUnitIds: ['a'] })],
    ['Teilnehmer und Garten', water(115000, rest({ key: 'standard', subMeters: toLandlord }), { participantUnitIds: ['a'] })],
    ['anderer Bezug', water(115000, rest({ key: 'standard', referenceMeterId: 'zgarten', behindMeterIds: ['za'] }))],
    ['Empfänger', water(115000, rest({ key: 'standard', unitIds: ['a'] }))],
  ]
  for (const [label, item] of cases) {
    const s = run(src, [item])
    const n = notice(s, 'meter.rest-unavailable') ?? assert.fail(`${label}: ${s.warnings.join(' | ')}`)
    assert.equal(n.level, 'error', label)
    assert.match(n.text, /wie bisher/, label)
    assert.deepEqual([share(s, 't-a'), share(s, 't-b'), s.landlord.totalCents], [0, 0, 115000], label)
  }
})
