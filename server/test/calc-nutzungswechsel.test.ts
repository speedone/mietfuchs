// Nutzungswechsel einer Einheit (#259): Die Nutzung ist eine Staffel „ab Datum“, die erste Stufe
// ist die Angabe an der Einheit. Handrechnungen je Schlüssel, der Widerspruch mit einem
// Mietverhältnis und eine Invariante über Zufallsbestände mit Wechseln.
// Entwurf: docs/superpowers/specs/2026-10-23-nutzungswechsel-design.md

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport, taxReportFor, type ComputedSettlement } from '../src/calc.ts'
import { TAX_STOCK_PROPERTY, type TaxSource } from '../testing/taxStock.ts'
import { periodKey } from '../../shared/period.ts'
import type { PeriodRules } from '../../shared/types.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { assertLandlordParts } from '../testing/landlordParts.ts'
import { selfMeter, selfReading, selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import type { ChangeSplit, CostItem, Unit } from '../../shared/types.ts'
import { tenancyRentedWithin, usageAt, usageSpans, unitAsOf } from '../../shared/unitUsage.ts'
import type { CostKey, UnitUsage } from '../../shared/types.ts'

const tenancy = (id: string, unitId: string, start = '2025-01-01', end: string | null = null, persons = 1): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: start, persons }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const eigen = { participates: false, selfUsed: true } as const
const item = (over: Partial<SnapshotCostItem> & Pick<SnapshotCostItem, 'key'>): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Gartenpflege', description: 'Probe', amountCents: 100000, ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const settle = (s: SnapshotSource): ComputedSettlement => computeSettlement(snapshotOf(s, 2025))
const shareOf = (s: ComputedSettlement, tenancyId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.totalShareCents ?? 0
const partOf = (s: ComputedSettlement, reason: string): number =>
  s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).filter((p) => p.reason === reason).reduce((b, p) => b + p.cents, 0), 0)
const codes = (s: ComputedSettlement): string[] => s.notices.map((n) => n.code)
const parts = (s: ComputedSettlement): Record<string, number> => {
  const m: Record<string, number> = {}
  for (const r of s.landlord.rows) for (const p of r.landlordParts ?? []) m[p.reason] = (m[p.reason] ?? 0) + p.cents
  return m
}

// ---------- Die Staffel selbst ----------

test('Nutzung am Tag: vor dem ersten Wechsel gilt die Angabe an der Einheit, danach der Wechsel', () => {
  const u = unit('b', { ...eigen, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }, { from: '2026-01-01', usage: 'ausgenommen' }] })
  assert.equal(usageAt(u, '2025-06-30'), 'eigen')
  assert.equal(usageAt(u, '2025-07-01'), 'vermietet')
  assert.equal(usageAt(u, '2026-03-01'), 'ausgenommen')
  assert.deepEqual(usageSpans(u, '2025-01-01', '2025-12-31'), [
    { from: '2025-01-01', to: '2025-06-30', usage: 'eigen', days: 181 },
    { from: '2025-07-01', to: '2025-12-31', usage: 'vermietet', days: 184 },
  ])
  // Ende vor Beginn: ein Abschnitt ohne Tag, wie bisher.
  assert.deepEqual(usageSpans(u, '2025-08-01', '2025-07-15'), [{ from: '2025-08-01', to: '2025-07-15', usage: 'vermietet', days: -16 }])
  // Die Oberfläche fragt mit dem gespeicherten Mietverhältnis: Ein krummer Tag heißt „nein“, kein Absturz.
  assert.equal(tenancyRentedWithin(u, { start: '2025-08-01', end: null }, '2025-01-01', '2025-12-31'), true)
  assert.equal(tenancyRentedWithin(u, { start: '2025-8-1', end: null }, '2025-01-01', '2025-12-31'), false)
  assert.equal(tenancyRentedWithin(u, { start: '2025-08-01', end: '31.12.2025' }, '2025-01-01', '2025-12-31'), false)
  // Zwei Einträge am selben Tag: es gilt der letzte.
  const twice = unit('c', { usageChanges: [{ from: '2025-03-01', usage: 'eigen' }, { from: '2025-03-01', usage: 'ausgenommen' }] })
  assert.equal(usageAt(twice, '2025-03-01'), 'ausgenommen')
  // Ohne Wechsel am Stichtag dasselbe Objekt, damit keine Zahl wandert.
  const fixed = unit('d')
  assert.equal(unitAsOf(fixed, '2025-12-31'), fixed)
  assert.deepEqual({ ...unitAsOf(u, '2025-12-31') }, { ...u, participates: true, selfUsed: false, usageChanges: [] })
})

// ---------- Ohne Wechsel im Zeitraum ändert sich nichts ----------

test('ein Wechsel vor dem Zeitraum rechnet wie die feste Angabe', () => {
  for (const key of ['area', 'units', 'persons'] as const) {
    const vorher = settle(source({
      units: [unit('a'), unit('b', { usageChanges: [{ from: '2024-05-01', usage: 'eigen' }], selfPersons: 2 })],
      tenancies: [tenancy('t-a', 'a')],
      costItems: [item({ key })],
    }))
    const fest = settle(source({
      units: [unit('a'), unit('b', { ...eigen, selfPersons: 2 })],
      tenancies: [tenancy('t-a', 'a')],
      costItems: [item({ key })],
    }))
    assert.equal(shareOf(vorher, 't-a'), shareOf(fest, 't-a'), key)
    assert.equal(vorher.selfUsedShareCents, fest.selfUsedShareCents, key)
    assert.deepEqual(codes(vorher), codes(fest), key)
  }
})

test('ein Wechsel genau am Beginn des Zeitraums rechnet wie die feste Angabe, bei jedem Schlüssel (S5)', () => {
  const meters: SnapshotSource['meters'] = [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mb', unitId: 'b', type: 'kaltwasser' }]
  const readings: SnapshotSource['readings'] = [
    { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 70 },
    { meterId: 'mb', date: '2024-12-31', value: 0 }, { meterId: 'mb', date: '2025-12-31', value: 30 },
  ]
  for (const target of ['eigen', 'ausgenommen'] as const) {
    for (const over of [{ key: 'area' }, { key: 'units' }, { key: 'persons' }, { key: 'meter', meterType: 'kaltwasser' }, { key: 'direct', directUnitId: 'b' }, { key: 'custom', customShares: { a: 50, b: 30 } }] as const) {
      const run = (b: SnapshotUnit) => settle(source({ units: [unit('a'), b], tenancies: [tenancy('t-a', 'a')], meters, readings, costItems: [item({ ...over })] }))
      const wechsel = run(unit('b', { selfPersons: 2, usageChanges: [{ from: '2025-01-01', usage: target }] }))
      const fest = run(unit('b', { participates: false, selfUsed: target === 'eigen', selfPersons: 2 }))
      const what = `${target} ${over.key}`
      assert.equal(shareOf(wechsel, 't-a'), shareOf(fest, 't-a'), what)
      assert.deepEqual(parts(wechsel), parts(fest), what)
      assert.deepEqual(codes(wechsel), codes(fest), what)
    }
  }
})

test('Verbrauch: was der Zähler in der Zeit außerhalb misst, trägt der Vermieter als außerhalb', () => {
  const s = settle(source({
    units: [unit('a'), unit('b', { participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    meters: [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mb', unitId: 'b', type: 'kaltwasser' }],
    readings: [
      { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 100 },
      { meterId: 'mb', date: '2024-12-31', value: 0 }, { meterId: 'mb', date: '2025-06-30', value: 40 }, { meterId: 'mb', date: '2025-12-31', value: 100 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser' })],
  }))
  assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-b'), partOf(s, 'outsideUnit')], [50000, 30000, 20000])
})

// ---------- Handrechnungen ----------

// Wohnung b: bis 30.06. selbstgenutzt, ab 01.07. vermietet an t-b. 181 und 184 Tage.
const switching = (over: Partial<SnapshotUnit> = {}) =>
  unit('b', { ...eigen, selfPersons: 2, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }], ...over })

test('Fläche: der Eigenanteil gilt nur für die Tage der Eigennutzung', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'area' })],
  }))
  // 100.000 × 50/100 × 184/365 = 25.205,48 und × 181/365 = 24.794,52 Cent.
  assert.equal(shareOf(s, 't-a'), 50000)
  assert.equal(shareOf(s, 't-b'), 25205)
  assert.equal(s.selfUsedShareCents, 24795)
  assert.equal(partOf(s, 'vacancy'), 0)
  assertLandlordParts(s, 2, 'Fläche')
  assert.ok(codes(s).includes('usage.changed'))
})

test('Fläche: eine Zeit außerhalb der Abrechnungseinheit zählt nicht zur Verteilbasis', () => {
  const s = settle(source({
    units: [unit('a'), unit('b', { participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'area' })],
  }))
  // Je Abschnitt (Durchsicht S1): Januar bis Juni trägt t-a allein 100.000 × 181/365 = 49.589,04, ab Juli je die
  // Hälfte von 50.410,96. t-a 74.794,52, t-b 25.205,48; vorher 66.485 und 33.515 (Basis über das Jahr gemittelt).
  assert.equal(shareOf(s, 't-a'), 74795)
  assert.equal(shareOf(s, 't-b'), 25205)
  assert.equal(s.landlord.totalCents, 0)
  assert.match(s.statements.find((x) => x.tenancyId === 't-b')?.rows[0]?.basisText ?? '', /50 von 100 m² 01\.07\.–31\.12\.2025/)
})

test('Einheiten und Gemeinschaft: je Abschnitt verteilt, wenn eine Einheit zwischen drinnen und außerhalb wechselt', () => {
  for (const key of ['units', 'external'] as const) {
    const s = settle(source({
      units: [unit('a', { mea: 100 }), unit('b', { mea: 100, participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
      tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
      costItems: [item({ key, ...(key === 'external' ? { externalBasis: { measure: 'mea' as const, total: 1000, totalCents: 500000 } } : {}) })],
    }))
    assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-b')], [74795, 25205], key)
    if (key === 'units') assert.doesNotMatch(s.statements.find((x) => x.tenancyId === 't-b')?.rows[0]?.basisText ?? '', /1,5/)
  }
})

test('Hauptzähler: der Rest einer nur teilweise selbstgenutzten Einheit ohne Zähler wird nach Tagen geteilt (S2)', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    meters: [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mm', unitId: null, type: 'kaltwasser' }],
    readings: [
      { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 100 },
      { meterId: 'mm', date: '2024-12-31', value: 0 }, { meterId: 'mm', date: '2025-12-31', value: 200 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser' })],
  }))
  // Rest 50.000: 181/365 Eigenanteil (24.794,52), der übrige Teil beim Vermieter als Rest des Hauptzählers.
  assert.equal(shareOf(s, 't-a'), 50000)
  assert.equal(s.selfUsedShareCents, 24795)
  assert.equal(partOf(s, 'mainMeterRest'), 25205)
  const n = s.notices.find((x) => x.code === 'meter.unit-without-meter') ?? assert.fail('Hinweis fehlt')
  assert.match(n.text, /nach Tagen/)
})

test('Hauptzähler: mehrere Einheiten ohne Zähler, Eigenanteil ist der Rest für die Tage, an denen dort kein Mieter wohnt (Nachprüfung S-b, #1469)', () => {
  const run = (more: ReturnType<typeof tenancy>[]) => settle(source({
    units: [unit('a'), unit('b', { ...eigen, selfPersons: 1 }), unit('c', { ...eigen, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    tenancies: [tenancy('t-a', 'a'), ...more],
    meters: [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mm', unitId: null, type: 'kaltwasser' }],
    readings: [
      { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 100 },
      { meterId: 'mm', date: '2024-12-31', value: 0 }, { meterId: 'mm', date: '2025-12-31', value: 200 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser' })],
  }))
  // Rest 50.000. Ab Juli liegt c außerhalb und steht leer: Dort verbraucht niemand etwas, der Rest ist eigener Verbrauch.
  const s = run([])
  assert.deepEqual([shareOf(s, 't-a'), s.selfUsedShareCents, partOf(s, 'mainMeterRest')], [50000, 50000, 0])
  // Wohnt dort ab Juli jemand, gehören seine 184 Tage nicht in den Eigenanteil (#116): 365 + 181 von 730 Tagen, 37.397,26.
  const let_ = run([tenancy('t-c', 'c', '2025-07-01')])
  assert.deepEqual([shareOf(let_, 't-a'), let_.selfUsedShareCents, partOf(let_, 'mainMeterRest')], [50000, 37397, 12603])
  // Ganzjährig beide selbstgenutzt: alles Eigenanteil, wie vor #259.
  const fest = settle(source({
    units: [unit('a'), unit('b', { ...eigen, selfPersons: 1 }), unit('c', { ...eigen, selfPersons: 1 })],
    tenancies: [tenancy('t-a', 'a')],
    meters: [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mm', unitId: null, type: 'kaltwasser' }],
    readings: [
      { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 100 },
      { meterId: 'mm', date: '2024-12-31', value: 0 }, { meterId: 'mm', date: '2025-12-31', value: 200 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser' })],
  }))
  assert.equal(fest.selfUsedShareCents, 50000)
})

test('§ 2 HeizkostenV: selbst bewohnt nur, wenn die Einheit an jedem Tag selbstgenutzt ist (S4)', () => {
  assert.ok(codes(computeSettlement({ ...snapshotOf(source({
    units: [unit('a'), unit('b', { ...eigen, selfPersons: 1 })], tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'area', category: 'Heizung und Warmwasser' })],
  }), 2025), property: { kind: 'zfh' } })).every((c) => c !== 'property.kind-mismatch'), 'ganzjährig selbst bewohnt: Ausnahme gilt')
  const zfh = computeSettlement({ ...snapshotOf(source({
    units: [unit('a'), unit('b', { ...eigen, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'area', category: 'Heizung und Warmwasser' })],
  }), 2025), property: { kind: 'zfh' } })
  assert.ok(codes(zfh).includes('property.kind-mismatch'), 'nur bis Juni selbst bewohnt: Ausnahme gilt nicht')
})


test('Fläche: Leerstand zwischen Eigennutzung und Einzug bleibt beim Vermieter', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-10-01')],
    costItems: [item({ key: 'area' })],
  }))
  // Juli bis September: 92 Tage Leerstand, 12.602,74 Cent; t-b 92 Tage, ebenso viel.
  assert.equal(shareOf(s, 't-b'), 12603)
  assert.equal(partOf(s, 'vacancy'), 12603)
  assert.equal(s.selfUsedShareCents, 24794)
  assert.equal(shareOf(s, 't-a') + shareOf(s, 't-b') + s.landlord.totalCents, 100000)
})

test('Einheiten: der Eigenanteil zählt die Tage', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'units' })],
  }))
  assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-b'), s.selfUsedShareCents], [50000, 25205, 24795])
})

test('Personen: die eigenen Personen zählen nur in der Zeit der Eigennutzung', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'persons' })],
  }))
  // 365 + 184 + 2 × 181 = 911 Personentage.
  assert.equal(shareOf(s, 't-a'), Math.round(100000 * 365 / 911))
  assert.equal(shareOf(s, 't-b'), Math.round(100000 * 184 / 911))
  assert.equal(s.selfUsedShareCents, 100000 - Math.round(100000 * 365 / 911) - Math.round(100000 * 184 / 911))
})

test('Personen: Leerstand nach der Eigennutzung zählt mit einer Person je Tag (#177)', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'persons' })],
  }))
  // 365 (t-a) + 362 (eigen) + 184 (Leerstand) = 911.
  assert.equal(shareOf(s, 't-a'), Math.round(100000 * 365 / 911))
  assert.equal(partOf(s, 'vacancy'), Math.round(100000 * 184 / 911))
})

test('Vereinbarte Anteile: außerhalb verfällt der Anteil nur für diese Tage', () => {
  const s = settle(source({
    units: [unit('a'), unit('b', { participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'custom', customShares: { a: 60, b: 40 } })],
  }))
  assert.equal(shareOf(s, 't-a'), 60000)
  // 40 % × 184/365 Eigenanteil, 40 % × 181/365 außerhalb.
  assert.equal(s.selfUsedShareCents, 20164)
  assert.equal(partOf(s, 'outsideUnit'), 19836)
})

test('Direktzuordnung: Eigennutzung und Mieter teilen nach Tagen', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'direct', directUnitId: 'b' })],
  }))
  assert.equal(shareOf(s, 't-a'), 0)
  assert.equal(shareOf(s, 't-b'), 50411)
  assert.equal(s.selfUsedShareCents, 49589)
})

test('Verbrauch: was der Zähler in der Zeit der Eigennutzung misst, ist Eigenanteil', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    meters: [{ id: 'ma', unitId: 'a', type: 'kaltwasser' }, { id: 'mb', unitId: 'b', type: 'kaltwasser' }],
    readings: [
      { meterId: 'ma', date: '2024-12-31', value: 0 }, { meterId: 'ma', date: '2025-12-31', value: 100 },
      { meterId: 'mb', date: '2024-12-31', value: 0 }, { meterId: 'mb', date: '2025-06-30', value: 30 },
      { meterId: 'mb', date: '2025-12-31', value: 100 },
    ],
    costItems: [item({ key: 'meter', meterType: 'kaltwasser' })],
  }))
  // Basis 200 m³: a 100, b 30 eigen, 70 Mieter.
  assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-b'), s.selfUsedShareCents], [50000, 35000, 15000])
})

test('Ein Mietverhältnis in der Zeit der Eigennutzung zählt erst ab der Vermietung und wird gemeldet', () => {
  const s = settle(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-04-01')],
    costItems: [item({ key: 'area' })],
  }))
  assert.equal(shareOf(s, 't-b'), 25205)
  assert.equal(s.selfUsedShareCents, 24795)
  const n = s.notices.find((x) => x.code === 'usage.tenancy-conflict') ?? assert.fail('Hinweis fehlt')
  assert.equal(n.level, 'error')
  assert.match(n.text, /t-b/)
  assert.match(n.text, /an 91 Tagen/)
  assert.doesNotMatch(n.text, /spätere vermietete Zeit/)
})

test('Ein Mietverhältnis über vermietet, Eigennutzung, vermietet zählt im ersten Abschnitt; der Hinweis trennt beide Teile', () => {
  const s = settle(source({
    units: [unit('a'), unit('b', { usageChanges: [{ from: '2025-04-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    costItems: [item({ key: 'area' })],
  }))
  // Januar bis März 90 Tage: 100.000 × 50/100 × 90/365 = 12.328,77.
  assert.equal(shareOf(s, 't-b'), 12329)
  // Eigennutzung April bis Juni 91 Tage: 12.465,75; Juli bis Dezember Leerstand, denn das Mietverhältnis zählt dort nicht.
  assert.equal(s.selfUsedShareCents, 12466)
  assert.equal(partOf(s, 'vacancy'), 25205)
  const n = s.notices.find((x) => x.code === 'usage.tenancy-conflict') ?? assert.fail('Hinweis fehlt')
  assert.match(n.text, /an 91 Tagen in einer Zeit/)
  assert.match(n.text, /die übrigen 184 Tage nicht/)
})

// Integrationsdurchsicht 0.13.0, S1: Ein Mietverhältnis ganz in einer Zeit ohne Vermietung bekommt keine Abrechnung.
// Es verschwindet nicht still: Es steht unter „Ohne Abrechnung“, und der Hinweis nennt die Vorauszahlungen, die in
// keiner Abrechnung angerechnet werden.
test('S1: ein Mietverhältnis ganz in einer Zeit ohne Vermietung steht ohne Abrechnung, mit seinen Vorauszahlungen', () => {
  for (const b of [unit('b', { usageChanges: [{ from: '2025-03-01', usage: 'eigen' }] }), unit('b', { usageChanges: [{ from: '2025-03-01', usage: 'ausgenommen' }] })]) {
    const s = settle(source({
      units: [unit('a'), b],
      tenancies: [tenancy('t-a', 'a'), { ...tenancy('t-b', 'b', '2025-03-01'), prepayments: [{ from: '2025-03', monthlyCents: 10000 }] }],
      costItems: [item({ key: 'area' })],
    }))
    assert.equal(s.statements.some((st) => st.tenancyId === 't-b'), false)
    const ns = s.notSettled.find((n) => n.tenancyId === 't-b') ?? assert.fail('t-b fehlt unter „Ohne Abrechnung“')
    assert.deepEqual(ns.usageConflict, { prepaymentCents: 100000 })
    const n = s.notices.find((x) => x.code === 'usage.tenancy-conflict') ?? assert.fail('Hinweis fehlt')
    assert.match(n.text, /keine Abrechnung/)
    assert.match(n.text, /1\.000,00 €/)
  }
})

// #1287: Dieselbe Lage ohne eingetragenen Wechsel. Die Wohnung ist im ganzen Zeitraum selbstgenutzt oder außerhalb, und
// jemand hat ein Mietverhältnis darin.
const steady = (u: Partial<SnapshotUnit>, t: Partial<SnapshotTenancy> = {}) => settle(source({
  units: [unit('a'), unit('b', { name: 'EG links', ...u })],
  tenancies: [tenancy('t-a', 'a'), { ...tenancy('t-b', 'b', '2025-10-01'), tenantName: 'Erika Muster', prepayments: [{ from: '2025-10', monthlyCents: 10000 }], ...t }],
  costItems: [item({ key: 'area' })],
}))
const outside = { participates: false, selfUsed: false } as const
const usageCodes = (s: ComputedSettlement): string[] => codes(s).filter((c) => c.startsWith('usage.'))

test('#1287: ein Mietverhältnis in einer durchgehend selbstgenutzten Wohnung fehlt nicht still', () => {
  const s = steady(eigen)
  const n = s.notices.find((x) => x.code === 'usage.tenancy-conflict') ?? assert.fail('Hinweis fehlt')
  assert.equal(n.level, 'error')
  // „Hier beheben“ führt zu dem, was der erste Rat nennt: die Einheit
  assert.deepEqual(n.subject, { kind: 'unit', id: 'b' })
  assert.match(n.finding ?? '', /^Erika Muster \(EG links\): .*selbstgenutzt.*keine Abrechnung.*300,00 €/)
  assert.match(n.todo ?? '', /Nutzungswechsel.*ab dem 01\.10\.2025.*vermietet/)
  assert.deepEqual(s.notSettled.map((x) => [x.tenancyId, x.usageConflict]), [['t-b', { prepaymentCents: 30000 }]])
  // Kein Cent ändert sich gegenüber derselben Wohnung ohne Mietverhältnis
  const without = settle(source({ units: [unit('a'), unit('b', eigen)], tenancies: [tenancy('t-a', 'a')], costItems: [item({ key: 'area' })] }))
  assert.deepEqual([shareOf(s, 't-a'), s.selfUsedShareCents, parts(s)], [shareOf(without, 't-a'), without.selfUsedShareCents, parts(without)])
})

// Der Vermieter hat die Wohnung nach dem Auszug auf „selbstgenutzt“ gestellt, ohne Nutzungswechsel: Der Mieter wohnte dort bis
// Ende Juni. Zwei Wechsel sind einzutragen; mit dem ersten allein wäre das zweite Halbjahr Leerstand statt Eigennutzung, und
// die Anlage V zöge es ab.
test('Rat bei Eigennutzung ohne Nutzungswechsel: Endet das Mietverhältnis, nennt er auch den Tag, ab dem die Wohnung wieder selbstgenutzt ist', () => {
  const past = { start: '2020-01-01', end: '2025-06-30', prepayments: [{ from: '2020-01', monthlyCents: 10000 }] }
  const todoOf = (s: ComputedSettlement, code: string): string => s.notices.find((x) => x.code === code)?.todo ?? assert.fail('Hinweis fehlt')
  const s = steady(eigen, past)
  assert.match(todoOf(s, 'usage.tenancy-conflict'), /unter „Nutzungswechsel“ ein, dass sie ab dem 01\.01\.2020 vermietet ist und ab dem 01\.07\.2025 wieder selbstgenutzt\./)
  assert.match(todoOf(steady(eigen, { ...past, prepayments: [] }), 'usage.tenancy-self-use'), /ab dem 01\.07\.2025 wieder selbstgenutzt\./)
  assert.match(todoOf(steady(outside, past), 'usage.tenancy-outside'), /ab dem 01\.07\.2025 wieder nicht beteiligt\./)
  // Befolgt: Der Mieter hat seine Abrechnung über 181 Tage, der Rest bleibt Eigennutzung, und nichts steht leer.
  const rented = { from: '2020-01-01', usage: 'vermietet' as const }
  const done = steady({ ...eigen, usageChanges: [rented, { from: '2025-07-01', usage: 'eigen' }] }, past)
  assert.deepEqual([done.statements.find((st) => st.tenancyId === 't-b')?.days, done.selfUsedShareCents > 0, parts(done).vacancy], [181, true, undefined])
  assert.deepEqual(usageCodes(done), ['usage.changed'])
  const half = steady({ ...eigen, usageChanges: [rented] }, past)
  assert.deepEqual([half.selfUsedShareCents, (parts(half).vacancy ?? 0) > 0], [0, true])
  // Ein früherer Mieter, der vorher auszog, ist kein Nachmieter.
  const before = settle(source({
    units: [unit('a'), unit('b', eigen)], costItems: [item({ key: 'area' })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-c', 'b', '2020-01-01', '2024-06-30'), { ...tenancy('t-b', 'b', '2024-08-01', '2025-08-31'), prepayments: [{ from: '2024-08', monthlyCents: 10000 }] }],
  }))
  assert.match(todoOf(before, 'usage.tenancy-conflict'), /ab dem 01\.08\.2024 vermietet ist und ab dem 01\.09\.2025 wieder selbstgenutzt\./)
  // Ein Eintrag am Einzugstag, der nichts ändert (weiter selbstgenutzt), ist kein Wechsel zurück.
  assert.match(todoOf(steady({ ...eigen, usageChanges: [{ from: '2020-01-01', usage: 'eigen' }] }, past), 'usage.tenancy-conflict'), /ab dem 01\.07\.2025 wieder selbstgenutzt\./)
  // Ohne Auszug, mit einem Nachmieter ab dem nächsten Tag oder einem schon eingetragenen späteren Wechsel bleibt es beim ersten Satz.
  assert.doesNotMatch(todoOf(steady(eigen), 'usage.tenancy-conflict'), /wieder/)
  assert.doesNotMatch(todoOf(steady({ ...eigen, usageChanges: [{ from: '2026-01-01', usage: 'eigen' }] }, { end: '2025-12-31' }), 'usage.tenancy-conflict'), /wieder/)
  const next = settle(source({
    units: [unit('a'), unit('b', eigen)], costItems: [item({ key: 'area' })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2020-01-01', '2025-06-30'), tenancy('t-c', 'b', '2025-07-01')],
  }))
  assert.doesNotMatch(next.notices.filter((x) => x.code.startsWith('usage.tenancy-')).map((x) => x.text).join(' '), /wieder/)
})

test('#1287: ohne Vorauszahlung nur eine Warnung, und der Rat für Angehörige und Untermieter hilft', () => {
  const s = steady(eigen, { prepayments: [] })
  assert.deepEqual(usageCodes(s), ['usage.tenancy-self-use'])
  const n = s.notices.find((x) => x.code === 'usage.tenancy-self-use') ?? assert.fail('Hinweis fehlt')
  assert.equal(n.level, 'warning')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-b' })
  assert.match(n.todo ?? '', /^[^.]*„Betriebskosten“ und bei „Heizung und Warmwasser“ „Pauschale \(keine Abrechnung\)“ oder „in der Miete enthalten \(Inklusiv-\/Warmmiete\)“/)
  assert.match(n.todo ?? '', /ab dem 01\.10\.2025 vermietet/)
  // Der Rat steht auch beim Fehler mit Vorauszahlungen
  assert.match(steady(eigen).notices.find((x) => x.code === 'usage.tenancy-conflict')?.todo ?? '', /„Pauschale \(keine Abrechnung\)“/)
  // Befolgt: kein Hinweis mehr, auch kein anderer
  const before = codes(steady(eigen, { unitId: 'weg' }))
  for (const m of ['flatRate', 'inclusive'] as const) assert.deepEqual(codes(steady(eigen, { prepayments: [], costModel: m, heatingModel: m })), before)
})

test('#1425: Bei Eigennutzung sagt der Hinweis, dass die Kosten privat sind und die Anlage V nicht mindern; außerhalb und im Leerstand nicht', () => {
  const privat = /Kosten der Eigennutzung gelten als privat und mindern die Anlage V nicht, auch bei Pauschale oder Inklusivmiete; das ändert erst ein Nutzungswechsel zu „vermietet“\./
  const textOf = (s: ComputedSettlement, code: string): string => s.notices.find((x) => x.code === code)?.text ?? assert.fail(`${code} fehlt`)
  assert.match(textOf(steady(eigen), 'usage.tenancy-conflict'), privat)
  assert.match(textOf(steady(eigen, { prepayments: [] }), 'usage.tenancy-self-use'), privat)
  assert.doesNotMatch(textOf(steady(outside), 'usage.tenancy-outside'), privat)
  // Mit Wechsel im Zeitraum: nur, wenn das Mietverhältnis in die Eigennutzung läuft.
  assert.match(textOf(steady({ usageChanges: [{ from: '2025-12-01', usage: 'eigen' }] }), 'usage.tenancy-conflict'), privat)
  assert.doesNotMatch(textOf(steady({ usageChanges: [{ from: '2025-12-01', usage: 'ausgenommen' }] }), 'usage.tenancy-conflict'), privat)
  assert.doesNotMatch(textOf(steady({ ...eigen, usageChanges: [{ from: '2025-02-01', usage: 'ausgenommen' }] }), 'usage.tenancy-conflict'), privat)
})

test('#1287: die Warnung nennt die Abrechnungsfrist, bei Gewerbe nicht', () => {
  const told = (u: Partial<SnapshotUnit>) => steady({ ...eigen, ...u }, { prepayments: [] }).notices.find((x) => x.code === 'usage.tenancy-self-use')?.text ?? assert.fail('Hinweis fehlt')
  assert.match(told({}), /Nach Ablauf der Abrechnungsfrist[^.]*meist nicht mehr[^.]*§ 556 Abs\. 3 BGB/)
  assert.doesNotMatch(told({ kind: 'gewerbe' }), /556|Abrechnungsfrist/)
})

test('#1287: eine vereinbarte, für das Jahr auf 0 € berichtigte Vorauszahlung bleibt ein Fehler', () => {
  const s = steady(eigen, { prepaymentOverrides: { [calendarPeriod(2025)]: 0 } })
  const n = s.notices.find((x) => x.code.startsWith('usage.tenancy-')) ?? assert.fail('Hinweis fehlt')
  assert.deepEqual([n.code, n.level, n.subject], ['usage.tenancy-conflict', 'error', { kind: 'unit', id: 'b' }])
  assert.match(n.finding ?? '', /300,00 €.*auf 0,00 € berichtigt/)
  // Eine Staffel, die erst nach dem Zeitraum beginnt, zählt nicht
  assert.deepEqual(usageCodes(steady(eigen, { prepayments: [{ from: '2026-01', monthlyCents: 10000 }] })), ['usage.tenancy-self-use'])
})

test('#1287: ein Stellplatz ohne Fläche hat kein Feld für die Heizung, der Rat nennt es nicht und hilft', () => {
  const lot = { ...eigen, areaM2: 0, kind: 'stellplatz' } as const
  const n = steady(lot, { prepayments: [] }).notices.find((x) => x.code === 'usage.tenancy-self-use') ?? assert.fail('Hinweis fehlt')
  assert.doesNotMatch(n.text, /Heizung/)
  assert.deepEqual(usageCodes(steady(lot, { prepayments: [], costModel: 'inclusive' })), [])
})

test('#1287: vergessener Auszug, der Rat nennt zuerst den Auszug und kein Datum, das nicht hilft', () => {
  const since = { usageChanges: [{ from: '2024-05-01', usage: 'eigen' }, { from: '2024-08-01', usage: 'eigen' }] } satisfies Partial<SnapshotUnit>
  for (const prepayments of [[], [{ from: '2020-01', monthlyCents: 10000 }]]) {
    const s = steady(since, { start: '2020-01-01', prepayments })
    const n = s.notices.find((x) => x.code.startsWith('usage.tenancy-')) ?? assert.fail('Hinweis fehlt')
    assert.equal(n.level, prepayments.length > 0 ? 'error' : 'warning')
    assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-b' })
    assert.match(n.finding ?? '', /seit dem 01\.05\.2024/)
    assert.match(n.todo ?? '', /^[^.]*ausgezogen[^.]*Auszug/)
    assert.match(n.todo ?? '', /Nutzungswechsel vom 01\.05\.2024/)
    assert.doesNotMatch(n.text, /01\.01\.2020/)
  }
  // Befolgt: Auszug eingetragen
  assert.deepEqual(usageCodes(steady(since, { start: '2020-01-01', end: '2024-04-30' })), [])
  // Einzug am Tag des Wechsels: ein zweiter Wechsel am selben Tag wäre falsch, der vorhandene ist zu berichtigen
  const same = steady({ usageChanges: [{ from: '2024-05-01', usage: 'eigen' }] }, { start: '2024-05-01' })
  const todo = same.notices.find((x) => x.code === 'usage.tenancy-conflict')?.todo ?? ''
  assert.match(todo, /Nutzungswechsel vom 01\.05\.2024/)
  assert.doesNotMatch(todo, /ausgezogen|ab dem 01\.05\.2024 vermietet/)
  // Einzug nach dem Wechsel: Der Wechsel ab Einzug hilft
  const later = [{ from: '2024-05-01', usage: 'eigen' as const }]
  assert.match(steady({ usageChanges: later }).notices.find((x) => x.code === 'usage.tenancy-conflict')?.todo ?? '', /ab dem 01\.10\.2025 vermietet/)
  assert.ok(steady({ usageChanges: [...later, { from: '2025-10-01', usage: 'vermietet' }] }).statements.some((st) => st.tenancyId === 't-b'))
  // Dasselbe außerhalb der Abrechnungseinheit
  const out = steady({ usageChanges: [{ from: '2024-05-01', usage: 'ausgenommen' }] }, { start: '2020-01-01' }).notices.find((x) => x.code === 'usage.tenancy-outside')
  assert.match(out?.todo ?? '', /Nutzungswechsel vom 01\.05\.2024/)
  assert.doesNotMatch(out?.text ?? '', /01\.01\.2020/)
})

test('#1287: Betriebskosten pauschal und „Mieter heizt selbst“ ohne Anlass löst nichts aus', () => {
  const over: Partial<SnapshotTenancy> = { costModel: 'flatRate', heatingModel: 'selfSupply', prepayments: [] }
  for (const u of [eigen, outside]) {
    assert.deepEqual(usageCodes(steady(u, over)), [])
    assert.equal(steady(u, over).notSettled.length, 0)
    assert.equal(usageCodes(steady(u, { ...over, prepayments: [{ from: '2025-10', monthlyCents: 10000 }] })).length, 1)
  }
  // Eine Heizposition zählt nur als Anlass, wenn sie die Wohnung treffen kann
  const heating = (participantUnitIds: string[]) => settle(source({
    units: [unit('a'), unit('b', eigen)], tenancies: [tenancy('t-a', 'a'), { ...tenancy('t-b', 'b'), ...over }],
    costItems: [item({ key: 'area', category: HEATING_CATEGORY, participantUnitIds })],
  }))
  assert.deepEqual(usageCodes(heating(['a'])), [])
  assert.deepEqual(usageCodes(heating(['a', 'b'])), ['usage.tenancy-self-use'])
})

test('#1287: in einer Wohnung außerhalb der Abrechnungseinheit nur ein Hinweis, denn das kann gewollt sein', () => {
  const s = steady(outside)
  assert.deepEqual(usageCodes(s), ['usage.tenancy-outside'])
  const n = s.notices.find((x) => x.code === 'usage.tenancy-outside') ?? assert.fail('Hinweis fehlt')
  assert.equal(n.level, 'hint')
  assert.match(n.text, /^Erika Muster \(EG links\): .*300,00 €.*Rechnen Sie die Einheit gesondert ab, ist nichts zu tun/)
})

test('#1287: kein Hinweis bei gewollten Fällen', () => {
  for (const u of [eigen, outside]) {
    // Ausdrücklich nicht abgerechnet, etwa ein Untermieter mit Inklusivmiete
    assert.deepEqual(usageCodes(steady(u, { costModel: 'inclusive', heatingModel: 'inclusive', prepayments: [] })), [])
    assert.deepEqual(usageCodes(steady(u, { costModel: 'flatRate', heatingModel: 'flatRate', prepayments: [] })), [])
    // Nur außerhalb des Zeitraums
    assert.deepEqual(usageCodes(steady(u, { start: '2026-01-01' })), [])
    assert.deepEqual(usageCodes(steady(u, { start: '2023-01-01', end: '2024-12-31' })), [])
    // Gelöschte Wohnung
    assert.deepEqual(usageCodes(steady(u, { unitId: 'weg' })), [])
  }
  // Vermietet; und die Nutzung ab dem Einzug umgestellt, wie der Hinweis es rät
  assert.deepEqual(usageCodes(steady({})), [])
  const followed = steady({ ...eigen, usageChanges: [{ from: '2025-10-01', usage: 'vermietet' }] })
  assert.deepEqual(usageCodes(followed), ['usage.changed'])
  assert.ok(followed.statements.some((st) => st.tenancyId === 't-b'))
})

test('Eigene Heizkostenabrechnung: ein Mietverhältnis ganz in der Zeit der Eigennutzung ist Eigenanteil (S3)', () => {
  const units = [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, { selfPersons: 1, usageChanges: [{ from: '2025-10-01', usage: 'eigen' }] })]
  const base = [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C1', 'c', '2020-01-01', '2025-09-30')]
  const ohne = computeSettlement(selfSnapshot({ units, tenancies: base }))
  const mit = computeSettlement(selfSnapshot({ units, tenancies: [...base, selfTenancy('C2', 'c', '2025-10-01', null)] }))
  // Ohne C2 trägt die Eigennutzung ab Oktober; mit C2 (Widerspruch) ebenso, nicht „außerhalb“.
  assert.equal(partOf(ohne, 'selfUse'), 75075)
  assert.equal(partOf(mit, 'selfUse'), 75075)
  assert.equal(partOf(mit, 'outsideUnit'), 0)
  const n = mit.notices.find((x) => x.code === 'usage.tenancy-conflict') ?? assert.fail('Hinweis fehlt')
  assert.doesNotMatch(n.text, /bleibt er dagegen Nutzer/)
})

// Integrationsdurchsicht 0.13.0, K2 (#421 × #259): Läuft ein Mietverhältnis über einen Wechsel in eine Zeit ohne
// Vermietung, trägt es Kosten nur für die vermieteten Tage. Der Vorschlag nach § 560 rechnet deshalb auf diese Tage
// hoch, nicht auf die Tage des Mietverhältnisses; sonst halbierte er sich bei einem Wechsel zur Jahresmitte.
test('K2: der Vorschlag nach § 560 rechnet bei einem Widerspruch auf die Tage, an denen das Mietverhältnis Kosten trägt', () => {
  const run = (b: SnapshotUnit) => settle(source({
    units: [unit('a'), b],
    tenancies: [tenancy('t-a', 'a'), { ...tenancy('t-b', 'b', '2020-01-01'), prepayments: [{ from: '2020-01', monthlyCents: 10000 }] }],
    costItems: [item({ key: 'area', amountCents: 240000 })],
  }))
  const plain = run(unit('b'))
  assert.equal(plain.statements.find((st) => st.tenancyId === 't-b')?.suggestedMonthlyCents, 10000)
  for (const b of [unit('b', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }), unit('b', { ...eigen, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })]) {
    const st = run(b).statements.find((x) => x.tenancyId === 't-b') ?? assert.fail('t-b fehlt')
    // 1.200 € im Jahr für die Hälfte der Fläche: hochgerechnet auf die vermieteten Tage wieder 100 € im Monat.
    assert.equal(st.suggestedMonthlyCents, 10000)
  }
})

// Seit #1425 ist der Mieter in der eigenen Heizkostenabrechnung Nutzer nur in den Tagen, für die er Kosten trägt. Vorher trug
// er dort seine ganze Zeit (S3 von #259), und seine Heizzeilen rechneten auf sie hoch (Durchsicht von PR #426, S-1).
// Seit #1464 nach dem Maß der Teilung: Heizung nach Gradtagen, Warmwasser und kalte Kosten nach Tagen.
test('S-1: der Vorschlag nach § 560 rechnet auch die Heizzeilen der eigenen Heizkostenabrechnung auf die Zeit mit Kosten hoch', () => {
  // Januar bis Juni: 170 + 150 + 130 + 80 + 40 + 30 Tage zu 40/92 = 583,0435 ‰ der Gradtage, 181 von 365 Tagen.
  const [byDegrees, byDays] = [1000 / (570 + 30 * 40 / 92), 365 / 181]
  const heatYear = (x: ReturnType<typeof computeSettlement>): number => {
    const user = (x.heating ?? []).flatMap((h) => h.self?.units ?? []).flatMap((u) => u.users).find((u) => u.tenancyId === 'C') ?? assert.fail('C ist kein Nutzer')
    return ((user.heatingCents ?? 0) - (user.heatingCo2Cents ?? 0)) * byDegrees + ((user.waterCents ?? 0) - (user.waterCo2Cents ?? 0)) * byDays
  }
  const euros = (year: number): number => Math.round(year / 12 / 100) * 100
  const units = [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })]
  const tenancies = [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C', 'c', '2020-01-01', null)]
  const s = computeSettlement(selfSnapshot({ units, tenancies }))
  const st = s.statements.find((x) => x.tenancyId === 'C') ?? assert.fail('C fehlt')
  assert.ok(codes(s).includes('usage.tenancy-conflict'))
  assert.ok(st.rows.length > 0 && st.rows.every((r) => r.costItemId.startsWith('co2:') || r.costItemId.startsWith('gmodg:') || ['gas', 'strom', 'wartung', 'imm', 'wz', 'wwz'].includes(r.costItemId)), 'nur Heizzeilen erwartet')
  // Die Heizzeilen decken die Zeit bis zum 30.06.: auf das Jahr hochgerechnet, ein Zwölftel, auf volle Euro.
  assert.equal(st.suggestedMonthlyCents, euros(heatYear(s)))
  // Eine kalte Position nach Fläche rechnet daneben nach Tagen hoch.
  const cold: CostItem = { id: 'muell', propertyId: 'objekt-1', period: periodKey('2025-01'), category: 'Müllabfuhr', description: 'Müll', amountCents: 200000, key: 'area' }
  const mit = computeSettlement(selfSnapshot({ units, tenancies, costItems: [...selfSnapshot({ units, tenancies }).costItems.map((c): CostItem => ({ ...c, propertyId: 'objekt-1' })), cold] }))
  const c2 = mit.statements.find((x) => x.tenancyId === 'C') ?? assert.fail('C fehlt')
  assert.ok(c2.rows.some((r) => r.costItemId === 'muell'))
  const muell = c2.rows.find((r) => r.costItemId === 'muell')?.shareCents ?? assert.fail('Müll fehlt')
  assert.equal(c2.suggestedMonthlyCents, euros(heatYear(mit) + muell * byDays))
  // Mit eigener Heizvorauszahlung nennt er auch deren Teil, und der Satz im Anschreiben behauptet nicht, von den 365 Tagen
  // des Mietverhältnisses sei nichts hochgerechnet.
  const two = computeSettlement(selfSnapshot({ units, tenancies: tenancies.map((t) => (t.id === 'C' ? { ...t, heatingPrepayments: [{ from: '2020-01', monthlyCents: 5000 }] } : t)), costItems: [...selfSnapshot({ units, tenancies }).costItems.map((c): CostItem => ({ ...c, propertyId: 'objekt-1' })), cold] }))
  const c3 = two.statements.find((x) => x.tenancyId === 'C') ?? assert.fail('C fehlt')
  const heat = c3.rows.filter((r) => r.costItemId !== 'muell').reduce((a, r) => a + r.shareCents, 0)
  assert.ok(heat > 0)
  assert.equal(c3.suggestedHeatingMonthlyCents, euros(heatYear(two)))
  assert.equal(c3.suggestionScaling, 'mixed')
})

// Integrationsdurchsicht 0.13.0 (#417 × #259): Wohnung A, Mieter A1 bis 31.05., A2 ab 01.09.; dazwischen eine Zeit des
// Vermieters. Abgelesen wird zum Aus- und Einzug, nicht zwischen zwei Rollen des Vermieters.
const gapRun = (split: ChangeSplit, a: Unit) => computeSettlement(selfSnapshot({
  plant: { changeSplit: split, hotWater: 'none' },
  units: [a, selfUnit('b', 70)],
  tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-05-31'), selfTenancy('A2', 'a', '2025-09-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
  meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme')],
  readings: [selfReading('wz-a', '2024-12-31', 0), selfReading('wz-a', '2025-05-31', 5000), selfReading('wz-a', '2025-08-31', 5300), selfReading('wz-a', '2025-12-31', 9000), selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 10000)],
  deliveries: [],
  costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
  row: { waterConsumptionPct: null, dhwMethod: null },
}))

test('S2: ein Wechsel nur zwischen Rollen des Vermieters braucht keine Zwischenablesung', () => {
  // Juni leer, Juli und August selbstgenutzt: Am 30.06. wechselt nur der Vermieter mit sich selbst.
  for (const changes of [[{ from: '2025-07-01', usage: 'eigen' }, { from: '2025-09-01', usage: 'vermietet' }], [{ from: '2025-06-01', usage: 'eigen' }, { from: '2025-07-01', usage: 'ausgenommen' }, { from: '2025-09-01', usage: 'vermietet' }]] as const) {
    for (const split of ['degreeDays', 'time'] as const) {
      const s = gapRun(split, selfUnit('a', 70, { usageChanges: [...changes] }))
      assert.ok(!codes(s).some((c) => c.startsWith('heating.no-interim-reading') || c.startsWith('heating.interim-reading')), `${split}: ${codes(s).join(', ')}`)
      const bounds = (s.heating ?? []).flatMap((h) => h.self?.units ?? []).find((u) => u.unitId === 'a')?.boundaries ?? assert.fail('Wohnung A fehlt im Ausweis')
      assert.deepEqual(bounds.filter((b) => b.kind === 'change').map((b) => b.date), ['2025-05-31', '2025-08-31'])
      // Die Mieter tragen dasselbe wie mit einer Zeit des Vermieters ohne Wechsel darin.
      const plain = gapRun(split, selfUnit('a', 70, { usageChanges: [{ from: '2025-06-01', usage: 'eigen' }, { from: '2025-09-01', usage: 'vermietet' }] }))
      for (const t of ['A1', 'A2', 'B']) assert.equal(shareOf(s, t), shareOf(plain, t), `${split} ${t}`)
    }
  }
})

// Durchsicht von PR #426, S-2: An einer Grenze nur zwischen Rollen des Vermieters wird eine ferne Ablesung nicht still
// verwendet, sondern automatisch nach § 9b Abs. 3 geteilt, als fehlte sie (Festlegung: kein Mieter ist betroffen, also
// keine Frage und kein Befund). A1 bis 31.01., Februar Leerstand, März bis Oktober Eigennutzung, A2 ab 01.11.; die
// Grenze 28.02. ist erst am 05.04. abgelesen.
test('S-2: eine ferne Ablesung an einer Grenze nur des Vermieters teilt nach § 9b Abs. 3, ohne Frage', () => {
  const run = (changes: Unit['usageChanges'], far: boolean) => computeSettlement(selfSnapshot({
    plant: { changeSplit: 'degreeDays', hotWater: 'none' },
    units: [selfUnit('a', 70, { usageChanges: changes }), selfUnit('b', 70)],
    tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-01-31'), selfTenancy('A2', 'a', '2025-11-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme')],
    readings: [
      selfReading('wz-a', '2024-12-31', 0), selfReading('wz-a', '2025-01-31', 2000), ...(far ? [selfReading('wz-a', '2025-04-05', 4500)] : []),
      selfReading('wz-a', '2025-10-31', 7000), selfReading('wz-a', '2025-12-31', 9000), selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 10000),
    ],
    deliveries: [],
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
    row: { waterConsumptionPct: null, dhwMethod: null },
  }))
  const changes: Unit['usageChanges'] = [{ from: '2025-03-01', usage: 'eigen' }, { from: '2025-11-01', usage: 'vermietet' }]
  const s = run(changes, true)
  assert.ok(!codes(s).some((c) => c.includes('interim')), codes(s).join(', '))
  assert.ok(s.statements.every((st) => st.rows.length > 0), 'die Heizkosten werden verteilt')
  // Wie ohne die ferne Ablesung: Leerstand und Eigennutzung teilen den Verbrauch vom 31.01. bis 31.10. nach Gradtagen.
  const ohne = run(changes, false)
  for (const t of ['A1', 'A2', 'B']) assert.equal(shareOf(s, t), shareOf(ohne, t), t)
  assert.deepEqual(parts(s), parts(ohne))
  // Die Mieter tragen dasselbe wie ohne diese Grenze (Februar schon selbstgenutzt): Ihre Verbräuche begrenzen die
  // Ablesungen zum 31.01. und 31.10., die Grenze dazwischen betrifft nur die Zeilen des Vermieters.
  const ohneGrenze = run([{ from: '2025-02-01', usage: 'eigen' }, { from: '2025-11-01', usage: 'vermietet' }], true)
  for (const t of ['A1', 'A2', 'B']) assert.equal(shareOf(s, t), shareOf(ohneGrenze, t), t)
})

test('K1: eine Zeit außerhalb der Abrechnungseinheit wird beim Vergleich nach § 9b Abs. 2 wie Leerstand und Eigennutzung genannt', () => {
  const a = selfUnit('a', 70, { usageChanges: [{ from: '2025-06-01', usage: 'ausgenommen' }, { from: '2025-09-01', usage: 'vermietet' }] })
  const dd = gapRun('degreeDays', a)
  const n = dd.notices.find((x) => x.code === 'heating.change-split-degree-days') ?? assert.fail('Hinweis zum Vergleich fehlt')
  assert.match(n.text, /Außerhalb der Abrechnungseinheit in A \(01\.06\.2025 bis 31\.08\.2025\)/)
  const steps = dd.statements.find((st) => st.tenancyId === 'A1')?.rows.flatMap((r) => r.steps ?? []) ?? []
  assert.ok(steps.some((x) => x.label === 'Zum Vergleich zeitanteilig'), 'Rechenweg ohne Vergleich')
  const time = gapRun('time', a)
  const nt = time.notices.find((x) => x.code === 'heating.change-split-time') ?? assert.fail('Hinweis zum Vergleich fehlt')
  assert.match(nt.text, /Außerhalb der Abrechnungseinheit in A/)
  const stepsT = time.statements.find((st) => st.tenancyId === 'A1')?.rows.flatMap((r) => r.steps ?? []) ?? []
  assert.ok(stepsT.some((x) => x.label === 'Zum Vergleich nach Gradtagen'), 'Rechenweg ohne Vergleich')
})

test('„Nur Heizung“ nach Gradtagen: Eigenanteil nach demselben Maß wie der Mieter, kein Schein-Leerstand (Nachprüfung M-b)', () => {
  for (const key of ['area', 'direct'] as const) {
    const s = computeSettlement(selfSnapshot({
      plant: { method: 'manual', changeSplit: 'degreeDays', hotWater: 'none' },
      units: [selfUnit('a', 50), selfUnit('b', 50, { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
      tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2025-07-01', null)],
      meters: [], readings: [], deliveries: [],
      costItems: [{ id: 'k', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 100000, key, ...(key === 'direct' ? { directUnitId: 'b' } : {}), heatingPlantId: 'hp', heatingTarget: 'heating' }],
    }))
    // Vorher: B 20.848 nach Gradtagen, Eigenanteil 24.794 nach Tagen und 4.358 Schein-Leerstand.
    const half = key === 'area' ? 50000 : 100000
    assert.equal(partOf(s, 'vacancy'), 0, key)
    assert.equal(shareOf(s, 'B') + s.selfUsedShareCents, half, key)
    assert.equal(shareOf(s, 'B'), key === 'area' ? 20848 : 41696, key)
  }
})

// ---------- Steuerübersicht (Teil 1) ----------

test('Steuer: umlagefähige Kosten folgen dem tagesgenauen Eigenanteil, der Wechsel wird genannt', () => {
  const r = taxReport(snapshotOf(source({
    units: [unit('a'), switching()],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b', '2025-07-01')],
    costItems: [item({ key: 'area' }), item({ id: 'g', key: 'area', category: 'Nicht umlagefähig', description: 'Dach' })],
  }), 2025))
  const x = r.expenses.items.find((i) => i.costItemId === 'k') ?? assert.fail('Position fehlt')
  assert.equal(x.privateCents, 24795)
  assert.deepEqual(r.usageChangedUnits, ['b'])
  assert.equal(r.selfUseChangedInYear, false)
  // Nach Fläche tagesgenau (Durchsicht M1): 100.000 × 50 × 181/365 / 100 = 24.794,52; vorher nach dem Jahresende 0.
  assert.equal(r.expenses.items.find((i) => i.costItemId === 'g')?.privateCents, 24795)
})

test('Steuer: nach Fläche tagesgenau, auch bei Einheiten außerhalb (M1, Probe P2 und P3)', () => {
  // P2: x selbst bis 30.06., dann außerhalb. Die Abrechnung: 24.795 Eigenanteil; die Steuer teilt nach dem Gebäude, weil
  // x an Tagen außerhalb liegt: 100.000 × (50 × 181/365) / 100 = 24.794,52.
  const p2 = taxReport(snapshotOf(source({
    units: [unit('a'), unit('x', { ...eigen, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'area' }), item({ id: 'g', key: 'area', category: 'Nicht umlagefähig', description: 'Dach' })],
  }), 2025))
  assert.deepEqual(p2.expenses.items.map((i) => [i.costItemId, i.privateCents]), [['k', 24795], ['g', 24795]])
  assert.equal(p2.selfOccupiedExists, true)
  // P3: x vermietet bis November, ab Dezember selbst, y ganz außerhalb: Gebäude 150 m², selbst 50 × 31/365.
  const p3 = taxReport(snapshotOf(source({
    units: [unit('a'), unit('x', { usageChanges: [{ from: '2025-12-01', usage: 'eigen' }], selfPersons: 1 }), unit('y', { participates: false, selfUsed: false })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-x', 'x', '2025-01-01', '2025-11-30')],
    costItems: [item({ key: 'area' })],
  }), 2025))
  const k = p3.expenses.items.find((i) => i.costItemId === 'k') ?? assert.fail('Position fehlt')
  assert.deepEqual([k.privateCents, k.settlementPrivateCents], [2831, 4247])
  // Die Fläche im Kopf der Anlage V nach Tagen (Auslegung): 50 × 31/365.
  assert.equal(p3.selfUsedAreaM2, Math.round(50 * 31 / 365 * 100) / 100)
})

// Nachprüfung M-a und S-a: Die Nutzung gilt über den ganzen Zeitraum des Teils, nicht nur über seinen Schnitt mit dem
// Steuerjahr (eine spät bezahlte Position hätte sonst die Angabe von Anfang an gelesen).
const steuerHaus = (rules: PeriodRules, from: string, costItems: { id: string, period: string, key: 'area' | 'direct', category: string, paidOn?: string, taxYear?: number }[]): TaxSource => ({
  properties: [{ id: TAX_STOCK_PROPERTY, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }],
  units: [
    { id: 'eg', propertyId: TAX_STOCK_PROPERTY, name: 'EG', areaM2: 50, participates: true, usageChanges: [{ from, usage: 'eigen' }] },
    { id: 'og', propertyId: TAX_STOCK_PROPERTY, name: 'OG', areaM2: 50, participates: true },
  ],
  tenancies: [{ id: 't1', unitId: 'og', tenantName: 'A', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }],
  costItems: costItems.map((c) => ({ ...c, period: periodKey(c.period), propertyId: TAX_STOCK_PROPERTY, description: c.id, amountCents: 100000, ...(c.key === 'direct' ? { directUnitId: 'eg' } : {}) })),
  meters: [], readings: [], payments: [], closedSettlements: [],
} as TaxSource)

test('Steuer: eine spät bezahlte Position liest die Nutzung ihres Zeitraums (Nachprüfung M-a)', () => {
  const src = steuerHaus({ startMonth: 1, changes: [] }, '2023-06-01', [
    { id: 'dir', period: '2024-01', key: 'direct', category: 'Nicht umlagefähig', paidOn: '2025-02-10' },
    { id: 'fl', period: '2024-01', key: 'area', category: 'Nicht umlagefähig', paidOn: '2025-02-10' },
  ])
  const r = taxReportFor(src, TAX_STOCK_PROPERTY, 2025)
  assert.deepEqual(r.expenses.items.map((i) => [i.costItemId, i.privateCents]), [['dir', 100000], ['fl', 50000]])
})

test('Steuer: bei Mai bis April hängt der private Teil nicht vom Jahr der Zahlung ab (Nachprüfung S-a)', () => {
  const MAI: PeriodRules = { startMonth: 5, changes: [] }
  // EG ab 01.01.2026 selbst: 120 von 365 Tagen des Zeitraums 05/2025 bis 04/2026; 100.000 × 50/100 × 120/365 = 16.438,36.
  for (const taxYear of [2025, 2026]) {
    const src = steuerHaus(MAI, '2026-01-01', [
      { id: 'um', period: '2025-05', key: 'area', category: 'Sach- und Haftpflichtversicherung', taxYear },
      { id: 'nu', period: '2025-05', key: 'area', category: 'Nicht umlagefähig', taxYear },
    ])
    const r = taxReportFor(src, TAX_STOCK_PROPERTY, taxYear)
    assert.deepEqual(r.expenses.items.map((i) => [i.costItemId, i.privateCents]), [['um', 16438], ['nu', 16438]], String(taxYear))
  }
})

test('Steuer: ohne Wechsel keine Angabe zum Nutzungswechsel', () => {
  const r = taxReport(snapshotOf(source({
    units: [unit('a'), unit('b', eigen)],
    tenancies: [tenancy('t-a', 'a')],
    costItems: [item({ key: 'area' })],
  }), 2025))
  assert.equal(r.usageChangedUnits, undefined)
})

// ---------- Invariante über Zufallsbestände mit Wechseln ----------

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}

test('Invariante je Einheit bei gleichbleibender Basis: Eigenanteil nach Tagen, Leerstand nur aus vermieteten Tagen (S5)', () => {
  // Nur vermietet und selbstgenutzt: Die Basis bleibt, und der Eigenanteil einer Position nach Fläche ist genau
  // Σ Betrag × Fläche / Basis × Tage selbstgenutzt / Tage (bis auf die Rundung, ein Cent je Position).
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed * 31)
    const day = () => `2025-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
    const units: SnapshotUnit[] = []
    const tenancies: SnapshotTenancy[] = []
    for (let i = 0; i < 2 + Math.floor(r() * 3); i++) {
      const base = r() < 0.5 ? 'vermietet' : 'eigen'
      const changes = Array.from({ length: Math.floor(r() * 3) }, () => ({ from: day(), usage: (r() < 0.5 ? 'vermietet' : 'eigen') as UnitUsage }))
      const u = unit(`u${i}`, { areaM2: 20 + Math.floor(r() * 80), participates: base === 'vermietet', selfUsed: base === 'eigen', usageChanges: changes })
      units.push(u)
      // Ein Mietverhältnis in jedem vermieteten Abschnitt, mit Zufallslücke am Anfang (Leerstand).
      for (const [k, sp] of usageSpans(u, '2025-01-01', '2025-12-31').entries()) {
        if (sp.usage !== 'vermietet' || r() < 0.3) continue
        const start = r() < 0.5 ? sp.from : sp.to
        tenancies.push(tenancy(`t${i}-${k}`, u.id, start, sp.to))
      }
    }
    const amount = 1000 + Math.floor(r() * 300000)
    const s = settle(source({ units, tenancies, costItems: [item({ key: 'area', amountCents: amount })] }))
    const basis = units.reduce((a, u) => a + u.areaM2, 0)
    const share = (u: SnapshotUnit, k: UnitUsage) => usageSpans(u, '2025-01-01', '2025-12-31').filter((x) => x.usage === k).reduce((a, x) => a + x.days, 0) / 365
    const expectedSelf = units.reduce((a, u) => a + amount * (u.areaM2 / basis) * share(u, 'eigen'), 0)
    const rentedMax = units.reduce((a, u) => a + amount * (u.areaM2 / basis) * share(u, 'vermietet'), 0)
    assert.ok(Math.abs(s.selfUsedShareCents - expectedSelf) <= 1, `Startwert ${seed}: Eigenanteil ${s.selfUsedShareCents} statt ${expectedSelf}`)
    assert.ok((parts(s).vacancy ?? 0) <= rentedMax + 1, `Startwert ${seed}: Leerstand über den vermieteten Tagen`)
    assert.equal(parts(s).outsideUnit ?? 0, 0, `Startwert ${seed}: nichts außerhalb`)
  }
})

test('Invariante: Summen, keine negativen Anteile, Eigenanteil ≤ Vermieteranteil, auch mit Nutzungswechseln', () => {
  const usages: UnitUsage[] = ['vermietet', 'eigen', 'ausgenommen']
  const keys: CostKey[] = ['area', 'units', 'persons', 'custom', 'direct', 'meter']
  for (let seed = 1; seed <= 300; seed++) {
    const r = rng(seed)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
    const day = () => `2025-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
    const units: SnapshotUnit[] = []
    const tenancies: SnapshotTenancy[] = []
    const readings: SnapshotSource['readings'] = []
    const meters: SnapshotSource['meters'] = []
    const n = 2 + Math.floor(r() * 3)
    for (let i = 0; i < n; i++) {
      const base = pick(usages)
      const changes = Array.from({ length: Math.floor(r() * 3) }, () => ({ from: day(), usage: pick(usages) }))
      units.push(unit(`u${i}`, {
        areaM2: Math.floor(r() * 3) === 0 ? 0 : 20 + Math.floor(r() * 80),
        participates: base === 'vermietet', selfUsed: base === 'eigen', selfPersons: Math.floor(r() * 3),
        usageChanges: changes,
      }))
      // Ohne Überschneidung (#204 rechnet sie bewusst doppelt): bis zu zwei Mietverhältnisse nacheinander.
      const pts = [day(), day(), day(), day()].sort()
      const tCount = Math.floor(r() * 3)
      for (let k = 0; k < tCount; k++) {
        const start = pts[2 * k] as string
        const end = pts[2 * k + 1] as string
        if (k === 1 && start <= (pts[1] as string)) break
        tenancies.push(tenancy(`t${i}-${k}`, `u${i}`, start, k === tCount - 1 && r() < 0.3 ? null : end, Math.floor(r() * 4)))
      }
      if (r() < 0.7) {
        meters.push({ id: `m${i}`, unitId: `u${i}`, type: 'kaltwasser' })
        let v = 0
        readings.push({ meterId: `m${i}`, date: '2024-12-31', value: 0 })
        for (const d of ['2025-03-31', '2025-06-30', '2025-12-31']) { v += Math.floor(r() * 50); readings.push({ meterId: `m${i}`, date: d, value: v }) }
      }
    }
    const costItems = Array.from({ length: 4 }, (_, k) => {
      const key = pick(keys)
      return item({
        id: `k${k}`, key, amountCents: 1000 + Math.floor(r() * 200000),
        ...(key === 'custom' ? { customShares: Object.fromEntries(units.map((u) => [u.id, Math.floor(r() * 30)])) } : {}),
        ...(key === 'direct' ? { directUnitId: pick(units).id } : {}),
        ...(key === 'meter' ? { meterType: 'kaltwasser' as const } : {}),
      })
    })
    const s = settle(source({ units, tenancies, meters, readings, costItems }))
    const ctx = `Startwert ${seed}`
    const tenants = s.statements.reduce((a, st) => a + st.totalShareCents, 0)
    assert.equal(tenants + s.landlord.totalCents, costItems.reduce((a, c) => a + c.amountCents, 0), ctx)
    for (const st of s.statements) for (const row of st.rows) assert.ok(row.shareCents >= 0, `${ctx}: negativer Anteil ${row.shareCents}`)
    for (const row of s.landlord.rows) assert.ok(row.shareCents >= 0, `${ctx}: negativer Vermieteranteil`)
    assert.ok(s.selfUsedShareCents >= 0 && s.selfUsedShareCents <= s.landlord.totalCents, `${ctx}: Eigenanteil ${s.selfUsedShareCents} über Vermieteranteil ${s.landlord.totalCents}`)
    assertLandlordParts(s, tenancies.length, ctx)
  }
})
