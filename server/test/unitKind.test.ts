// Art der Einheit (Umsatzsteuer Stufe 1, Plan Task S1-1.2; Spezifikation 4 „An der Einheit“, 5.2). Ohne gewählte Art
// (`null`) gilt die Vermutung von #135 unverändert (`isGarageLike` in calc.ts); mit gewählter Art entscheidet nur sie.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calendarPeriod } from '../../shared/period.ts'
import { daysOfKind, garageLike, isNonResidential, kindAt, kindChangesOf, UNIT_KIND_LABELS } from '../../shared/unitKind.ts'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const unit = (id: string, areaM2: number, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2, participates: true, ...over })
const tenancy = (id: string, unitId: string, persons: number): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons, personHistory: [{ from: '2020-01-01', persons }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const item = (id: string, key: SnapshotCostItem['key']): SnapshotCostItem => ({ id, period: calendarPeriod(2025), category: 'Grundsteuer', description: id, amountCents: 100000, key })
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))

test('Art: Beschriftungen der vier Antworten', () => {
  assert.deepEqual(UNIT_KIND_LABELS, {
    wohnung: 'Wohnung', gewerbe: 'Gewerbe (Laden, Praxis, Büro)', stellplatz: 'Stellplatz oder Garage', lager: 'Lager oder Keller',
  })
})

test('Art: nicht gewählt bleibt null', () => {
  assert.equal(kindAt({}, '2026-01-01'), null)
  assert.equal(kindAt({ kind: null }, '2026-01-01'), null)
})

test('Art ab Tag: Umbau zum 01.09.', () => {
  const u = { kind: 'gewerbe' as const, kindChanges: [{ from: '2026-09-01', kind: 'wohnung' as const }] }
  assert.equal(kindAt(u, '2026-08-31'), 'gewerbe')
  assert.equal(kindAt(u, '2026-09-01'), 'wohnung')
  // Eine erst später gewählte Art: vorher nicht gewählt.
  const later = { kind: null, kindChanges: [{ from: '2026-03-01', kind: 'lager' as const }] }
  assert.equal(kindAt(later, '2026-02-28'), null)
  assert.equal(kindAt(later, '2026-03-01'), 'lager')
})

test('Art ab Tag: am selben Tag gilt der letzte, ungültige Einträge fallen weg', () => {
  const changes = kindChangesOf({ kindChanges: [
    { from: '2026-09-01', kind: 'wohnung' }, { from: '2026-02-30', kind: 'lager' }, { from: '2026-09-01', kind: 'gewerbe' }, { from: '2026-01-01', kind: 'stellplatz' },
  ] })
  assert.deepEqual(changes, [{ from: '2026-01-01', kind: 'stellplatz' }, { from: '2026-09-01', kind: 'gewerbe' }])
})

test('Zimmer erbt die Art der Wohnung', () => {
  const flat = { kind: 'gewerbe' as const, kindChanges: [{ from: '2026-07-01', kind: 'wohnung' as const }] }
  const room = { kind: 'lager' as const, parentUnitId: 'w' }
  assert.equal(kindAt(room, '2026-06-30', flat), 'gewerbe')
  assert.equal(kindAt(room, '2026-07-01', flat), 'wohnung')
  // Ohne die Wohnung (etwa gelöscht) gilt die eigene Angabe.
  assert.equal(kindAt(room, '2026-07-01'), 'lager')
})

test('Art: Nicht-Wohnraum sind Gewerbe, Stellplatz und Lager', () => {
  assert.deepEqual((['wohnung', 'gewerbe', 'stellplatz', 'lager', null] as const).map(isNonResidential), [false, true, true, true, false])
})

test('Art: garagenähnlich nach der Art, ohne Wahl nach der Vermutung', () => {
  assert.equal(garageLike(null, true), true)
  assert.equal(garageLike(null, false), false)
  assert.equal(garageLike('wohnung', true), false)
  assert.equal(garageLike('gewerbe', true), false)
  assert.equal(garageLike('stellplatz', false), true)
  assert.equal(garageLike('lager', false), true)
  // Mit Fläche nie garagenähnlich, auch nicht mit gewählter Art (Durchsicht S3).
  assert.equal(garageLike('lager', false, 30), false)
  assert.equal(garageLike('stellplatz', false, 0), true)
})

test('Art: nicht gewählt bleibt null und rechnet mit der Vermutung', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('garage', 0)],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('tg', 'garage', 0)],
    costItems: [item('flaeche', 'area')],
  })
  assert.deepEqual(s.garageLikeUnitIds, ['garage'])
})

test('Art Wohnung schaltet die Vermutung ab', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('garage', 0, { kind: 'wohnung' })],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('tg', 'garage', 0)],
    costItems: [item('flaeche', 'area')],
  })
  assert.deepEqual(s.garageLikeUnitIds, [])
  // Die 0 m² sind dann eine vergessene Fläche, wie bei jeder Wohnung.
  assert.ok(s.notices?.some((n) => n.code === 'basis.unit-no-area'), 'Hinweis auf die fehlende Fläche')
})

test('Art Stellplatz ohne Fläche ist garagenähnlich, mit Fläche nicht (Durchsicht S3)', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('stellplatz', 0, { kind: 'stellplatz' }), unit('lager', 30, { kind: 'lager' })],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('ts', 'stellplatz', 0), tenancy('tl', 'lager', 0)],
    costItems: [item('flaeche', 'area')],
  })
  assert.deepEqual(s.garageLikeUnitIds, ['stellplatz'])
})

test('Durchsicht S3: ein beheiztes Lager mit 30 m² bleibt in der Prüfung nach HeizkostenV samt Kürzung nach § 12', () => {
  const s = settle({
    units: [unit('wohnung', 80), unit('lager', 30, { kind: 'lager' })],
    tenancies: [tenancy('tw', 'wohnung', 2), tenancy('tl', 'lager', 0)],
    costItems: [{ ...item('heizung', 'area'), category: 'Heizung und Warmwasser', description: 'Heizung' }],
  })
  const cut = s.notices.find((n) => n.code === 'heating.not-by-consumption')?.text ?? assert.fail('kein Hinweis zur Kürzung')
  assert.match(cut, /lager/)
  assert.match(cut, /§ 12 Abs\. 1 HeizkostenV/)
})

test('Art: Statement trägt die gewählte Art am Ende des Zeitraums, ohne Wahl fehlt das Feld', () => {
  const s = settle({
    units: [unit('laden', 100, { kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }), unit('eg', 80)],
    tenancies: [tenancy('tl', 'laden', 0), tenancy('te', 'eg', 2)],
    costItems: [item('flaeche', 'area')],
  })
  assert.equal(s.statements.find((st) => st.tenancyId === 'tl')?.unitKind, 'gewerbe')
  assert.equal('unitKind' in (s.statements.find((st) => st.tenancyId === 'te') ?? assert.fail('Statement fehlt')), false)
})

test('Art: Tage einer Art in einem Zeitraum, mit Umbau und Zimmer', () => {
  const u = { kind: 'wohnung' as const, kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' as const }] }
  assert.equal(daysOfKind(u, 'gewerbe', '2025-01-01', '2025-12-31'), 184)
  assert.equal(daysOfKind(u, 'wohnung', '2025-01-01', '2025-12-31'), 181)
  assert.equal(daysOfKind(u, 'gewerbe', '2025-01-01', '2025-06-30'), 0)
  assert.equal(daysOfKind({ kind: 'gewerbe' }, 'gewerbe', '2024-01-01', '2024-12-31'), 366)
  assert.equal(daysOfKind({}, 'gewerbe', '2025-01-01', '2025-12-31'), 0)
  assert.equal(daysOfKind({ parentUnitId: 'w' }, 'gewerbe', '2025-01-01', '2025-12-31', u), 184)
  assert.equal(daysOfKind(u, 'gewerbe', '2025-12-31', '2025-01-01'), 0)
})
