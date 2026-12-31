// Zimmer einer Wohnung (#573) in der Rechnung: wirksame Fläche, Name, die Wohnung zählt einmal.
// Gebaut wird unmittelbar ein Schnappschuss; die db.json kennt keine Zimmer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { calendarPeriod, calendarYearPeriod, periodKey } from '../../shared/period.ts'
import { co2SheetFor } from '../src/co2Sheet.ts'
import { co2Source } from '../testing/co2Snapshot.ts'
import { computeSettlement, taxReport, type ComputedSettlement } from '../src/calc.ts'
import { unitsAsBilled } from '../src/kernel/roomAreas.ts'
import { snapshotFor, snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { servesUnit } from '../../shared/heatingPeriod.ts'
import type { MeterRest, MeterRestTarget } from '../../shared/types.ts'
import { dwellingsOf, roomView } from '../../shared/rooms.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { assertControlSums, assertLandlordParts } from '../testing/landlordParts.ts'
import { heatedRooms, selfDelivery, selfMeter, selfMeters, selfReading, selfReadings, selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import { agreeableFor } from '../src/db/heatingInfo.ts'
import { tenancies as tenancyTable, units as unitTable } from '../src/db/schema.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const item = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'gs', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area', ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const shareOf = (s: ComputedSettlement, tenancyId: string): number => s.statements.find((st) => st.tenancyId === tenancyId)?.totalShareCents ?? 0
const statementOf = (s: ComputedSettlement, tenancyId: string) => {
  const st = s.statements.find((x) => x.tenancyId === tenancyId)
  if (!st) assert.fail(`keine Abrechnung für ${tenancyId}`)
  return st
}

// Haus mit Wohnung A (60 m², vermietet) und einer WG von 80 m² mit drei Zimmern, ohne Anteil an Küche und Bad.
const wgHouse = (flatArea = 80, extra: Partial<SnapshotSource> = {}): SnapshotSource => source({
  units: [
    unit('a', { name: 'A', areaM2: 60 }),
    unit('wg', { name: 'WG', areaM2: flatArea, participates: false }),
    unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
    unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
    unit('z3', { name: 'Zimmer 3', areaM2: 16, parentUnitId: 'wg' }),
  ],
  tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3')],
  costItems: [item()],
  ...extra,
})

test('Orakel Fläche: die übrigen Mieter tragen wie mit der WG als einer 80-m²-Wohnung, die Zimmer nach wirksamer Fläche', () => {
  const mitZimmern = computeSettlement(snapshotOf(wgHouse(), 2025))
  const ohne = computeSettlement(snapshotOf(source({
    units: [unit('a', { name: 'A', areaM2: 60 }), unit('wg', { name: 'WG', areaM2: 80 })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-wg', 'wg')],
    costItems: [item()],
  }), 2025))
  assert.equal(shareOf(ohne, 't-a'), 42857)
  assert.equal(shareOf(mitZimmern, 't-a'), shareOf(ohne, 't-a'))
  assert.deepEqual(['t-z1', 't-z2', 't-z3'].map((id) => shareOf(mitZimmern, id)), [17143, 17143, 22857])
  assert.equal(['t-z1', 't-z2', 't-z3'].reduce((a, id) => a + shareOf(mitZimmern, id), 0), shareOf(ohne, 't-wg'))
  assert.equal(mitZimmern.landlord.totalCents, 0)
})

test('Rechenweg und Name des Zimmers', () => {
  const s = computeSettlement(snapshotOf(wgHouse(), 2025))
  const st = statementOf(s, 't-z1')
  assert.equal(st.unitName, 'Zimmer 1 in der Wohnung WG')
  const text = (st.rows[0]?.steps ?? []).map((x) => `${x.label}: ${x.value}`).join('\n')
  assert.match(text, /12,00 m²|24,00 m²/)
  assert.match(text, /12,00 m²/)
  assert.match(text, /24,00 m²/)
  assert.match(text, /Anteil an 80/)
  assert.equal(s.notices.some((n) => n.code === 'unit.rooms-area'), false)
})

test('Hinweis unit.rooms-area: Wohnung mit Zimmern ohne Fläche, die Zimmerflächen gelten, wie sie stehen', () => {
  const s = computeSettlement(snapshotOf(wgHouse(0), 2025))
  const n = s.notices.find((x) => x.code === 'unit.rooms-area')
  if (!n) assert.fail('kein Hinweis unit.rooms-area')
  assert.equal(n.level, 'warning')
  assert.match(n.text, /WG/)
  assert.doesNotMatch(n.text, /\u2014/)
  // A 60 von 100 m², die Zimmer 12/12/16 von 100 m².
  assert.deepEqual(['t-a', 't-z1', 't-z2', 't-z3'].map((id) => shareOf(s, id)), [60000, 12000, 12000, 16000])
})

test('Ohne parentUnitId (Zimmer als eigene Wohnungen, Umweg aus #573) rechnet alles wie bisher', () => {
  const src = source({
    units: [
      unit('a', { name: 'A', areaM2: 60 }),
      unit('z1', { name: 'WG, Zimmer 1', areaM2: 12 }),
      unit('z2', { name: 'WG, Zimmer 2', areaM2: 12 }),
      unit('z3', { name: 'WG, Zimmer 3', areaM2: 16 }),
    ],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3')],
    costItems: [item(), item({ id: 'pz', category: 'Gartenpflege', description: 'Garten', key: 'custom', customShares: { z1: 30, z2: 30, z3: 40 } })],
  })
  const snap = snapshotOf(src, 2025)
  assert.equal(snap.units, src.units)
  assert.equal('rooms' in snap, false)
  const s = computeSettlement(snap)
  assert.deepEqual(['t-a', 't-z1', 't-z2', 't-z3'].map((id) => shareOf(s, id)), [60000, 12000 + 30000, 12000 + 30000, 16000 + 40000])
  assert.equal(statementOf(s, 't-z1').unitName, 'WG, Zimmer 1')
})

// ---------- Wohnungszahl ----------

const zfh = (s: Snapshot): Snapshot => ({ ...s, property: { kind: 'zfh', cableBuiltBeforeDec2021: null } })
const heating = item({ id: 'hz', category: 'Heizung und Warmwasser', description: 'Heizung', amountCents: 50000 })

test('Wohnungszahl in der Rechnung: EG selbstgenutzt und WG mit zwei vermieteten Zimmern ist ein Zweifamilienhaus', () => {
  const s = computeSettlement(zfh(snapshotOf(source({
    units: [
      unit('eg', { name: 'EG', areaM2: 70, participates: false, selfUsed: true, selfPersons: 2 }),
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 16, parentUnitId: 'wg' }),
    ],
    tenancies: [tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')],
    costItems: [heating],
  }), 2025)))
  assert.equal(s.notices.some((n) => n.code === 'property.kind-mismatch'), false)
})

test('Wohnungszahl in der Rechnung: Eine dritte Einheit ohne Fläche zählt, wenn dort jemand wohnte, mit und ohne Nutzungswechsel (#1428)', () => {
  // § 2 HeizkostenV gilt nur bis zwei Wohnungen. EG selbstgenutzt, OG vermietet, dazu g ohne Fläche: ganz außerhalb und bewohnt
  // zählte sie schon immer als dritte Wohnung; bis 30.06. außerhalb und bewohnt, danach leer, jetzt ebenso. Mit 0 Personen
  // (Garage) bleibt es beim Zweifamilienhaus.
  const mismatch = (g: Partial<SnapshotUnit>, persons: number): boolean => computeSettlement(zfh(snapshotOf(source({
    units: [unit('eg', { participates: false, selfUsed: true, selfPersons: 2 }), unit('og'), unit('g', { areaM2: 0, participates: false, ...g })],
    tenancies: [tenancy('t-og', 'og'), tenancy('t-g', 'g', { end: '2025-06-30', persons, personHistory: [{ from: '2025-01-01', persons }] })],
    costItems: [heating],
  }), 2025))).notices.some((n) => n.code === 'property.kind-mismatch')
  const change: Partial<SnapshotUnit> = { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }
  assert.deepEqual([mismatch({}, 1), mismatch(change, 1), mismatch({}, 0), mismatch(change, 0)], [true, true, false, false])
})

test('Einliegerwohnung: eine WG mit Zimmern ist eine angelegte Wohnung', () => {
  const s = computeSettlement(snapshotOf(source({
    units: [
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 16, parentUnitId: 'wg' }),
    ],
    tenancies: [tenancy('t-z1', 'z1', { heatingModel: 'flatRate' }), tenancy('t-z2', 'z2', { heatingModel: 'flatRate' })],
    costItems: [heating],
  }), 2025))
  const n = s.notices.find((x) => x.code === 'heating.flat-rate')
  if (!n) assert.fail('kein Hinweis heating.flat-rate')
  assert.match(n.text, /legen Sie Ihre eigene Wohnung/)
})

async function agreeable(rows: { units: (typeof unitTable.$inferInsert)[]; tenancies: (typeof tenancyTable.$inferInsert)[] }): Promise<boolean> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-zimmer-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      for (const u of rows.units) await db.insert(unitTable).values(u)
      for (const t of rows.tenancies) await db.insert(tenancyTable).values(t)
    })
    return await opened.read((db) => agreeableFor(db, 'objekt-1'))
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
const row = (id: string, over: Partial<typeof unitTable.$inferInsert> = {}): typeof unitTable.$inferInsert => ({ propertyId: 'objekt-1', id, name: id, areaM2: 12, participates: true, ...over })
const lease = (id: string, unitId: string): typeof tenancyTable.$inferInsert => ({ id, unitId, tenantName: id, persons: 1, start: '2025-01-01' })

test('agreeableFor: dieselbe Regel, die WG zählt einmal', async () => {
  assert.equal(await agreeable({
    units: [row('eg', { areaM2: 70, participates: false, selfUsed: true }), row('wg', { areaM2: 80, participates: false }), row('z1', { parentUnitId: 'wg' }), row('z2', { parentUnitId: 'wg' })],
    tenancies: [lease('t1', 'z1'), lease('t2', 'z2')],
  }), true)
  assert.equal(await agreeable({
    units: [row('eg', { areaM2: 70 }), row('wg', { areaM2: 80, participates: false }), row('z1', { parentUnitId: 'wg', participates: false, selfUsed: true }), row('z2', { parentUnitId: 'wg' })],
    tenancies: [lease('t0', 'eg'), lease('t2', 'z2')],
  }), false)
})

// ---------- Leser außerhalb des Schnappschusses ----------

test('CO₂-Blatt: die versorgte Fläche zählt die WG einmal, wie ohne Zimmer', () => {
  const base = co2Source(2025, {})
  const withRooms = {
    ...base,
    units: [
      { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' },
      { id: 'b', name: 'B', areaM2: 40, participates: false, propertyId: 'objekt-1' },
      { id: 'z1', name: 'Zimmer 1', areaM2: 10, participates: true, propertyId: 'objekt-1', parentUnitId: 'b' },
      { id: 'z2', name: 'Zimmer 2', areaM2: 10, participates: true, propertyId: 'objekt-1', parentUnitId: 'b' },
    ],
    tenancies: base.tenancies.map((t) => (t.unitId === 'b' ? { ...t, unitId: 'z1' } : t)).concat([{ ...tenancy('tz2', 'z2'), start: '2020-01-01' }]),
  }
  const P = calendarYearPeriod(2025)
  const ohne = co2SheetFor(base, 'objekt-1', 'hp', P, '2026-10-07') ?? assert.fail('kein Blatt')
  const mit = co2SheetFor(withRooms, 'objekt-1', 'hp', P, '2026-10-07') ?? assert.fail('kein Blatt')
  assert.equal(ohne.areaM2, 100)
  assert.equal(mit.areaM2, ohne.areaM2)
})

// ---------- Zähler der Wohnung auf die Zimmer, Einheiten, Hinweise (Task 3) ----------

const used = (meterId: string, amount: number): SnapshotReading[] => [
  { meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: amount },
]
const gauge = (id: string, unitId: string | null, type: SnapshotMeter['type'] = 'kaltwasser'): SnapshotMeter => ({ id, name: id, unitId, type })
const water = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => item({
  id: 'w', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 60000, key: 'meter', meterType: 'kaltwasser', ...over,
})
// WG mit drei Zimmern 12/12/16 m², Wohnung 80 m² mit Kaltwasserzähler 100 m³; A mit eigenem Zähler 50 m³; Hauptzähler 150 m³.
const waterHouse = (over: Partial<SnapshotSource> = {}, items: SnapshotCostItem[] = [water()]): SnapshotSource => wgHouse(80, {
  meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg')],
  readings: [...used('zh', 150), ...used('za', 50), ...used('zw', 100)],
  costItems: items,
  ...over,
})
const settle = (src: SnapshotSource) => computeSettlement(snapshotOf(src, 2025))
const shares = (s: ComputedSettlement, ids: string[]) => ids.map((id) => shareOf(s, id))
const landlordPart = (s: ComputedSettlement, reason: string): number =>
  s.landlord.rows.reduce((a, r) => a + (r.landlordParts ?? []).filter((p) => p.reason === reason).reduce((b, p) => b + p.cents, 0), 0)
const codes = (s: ComputedSettlement) => s.notices.map((n) => n.code)
const ROOMS = ['t-z1', 't-z2', 't-z3']

test('Wohnungszähler nach Fläche (roomSplit fehlt): A 200 €, Zimmer 120/120/160 €, kein Rest des Hauptzählers', () => {
  const s = settle(waterHouse())
  assert.equal(shareOf(s, 't-a'), 20000)
  assert.deepEqual(shares(s, ROOMS), [12000, 12000, 16000])
  assert.equal(s.landlord.totalCents, 0)
  assert.equal(landlordPart(s, 'mainMeterRest'), 0)
  assert.ok(!codes(s).includes('meter.unit-without-meter'), codes(s).join())
  assert.ok(!codes(s).includes('meter.rest-mixed'))
  const text = (statementOf(s, 't-z1').rows[0]?.steps ?? []).map((x) => `${x.label}: ${x.value}`).join('\n')
  assert.match(text, /Zähler der Wohnung WG/)
})

test('Orakel Zähler: die Summe der Zimmer ist der Anteil der WG als Wohnung mit eigenem Zähler und einem Mieter', () => {
  const ohne = settle(source({
    units: [unit('a', { name: 'A', areaM2: 60 }), unit('wg', { name: 'WG', areaM2: 80 })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-wg', 'wg')],
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg')],
    readings: [...used('zh', 150), ...used('za', 50), ...used('zw', 100)],
    costItems: [water()],
  }))
  const mit = settle(waterHouse())
  assert.equal(shareOf(mit, 't-a'), shareOf(ohne, 't-a'))
  assert.equal(ROOMS.reduce((a, id) => a + shareOf(mit, id), 0), shareOf(ohne, 't-wg'))
})

test('Wohnungszähler nach Personentagen: Zimmer 3 halbes Jahr leer, sein leerer Teil beim Vermieter, die anderen zahlen nicht mehr', () => {
  const persons = water({ roomSplit: 'persons' })
  const full = settle(waterHouse({}, [persons]))
  const half = settle(waterHouse({ tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3', { end: '2025-06-30' })] }, [persons]))
  assert.equal(shareOf(half, 't-a'), 20000)
  assert.ok(shareOf(half, 't-z1') <= shareOf(full, 't-z1'), `${shareOf(half, 't-z1')} > ${shareOf(full, 't-z1')}`)
  assert.ok(shareOf(half, 't-z2') <= shareOf(full, 't-z2'))
  assert.ok(Math.abs(shareOf(half, 't-z1') - 13333) <= 1)
  // 400 € × 181 / 1095 Personentagen
  assert.ok(Math.abs(shareOf(half, 't-z3') - 6612) <= 1, String(shareOf(half, 't-z3')))
  const landlord = half.landlord.totalCents
  assert.ok(Math.abs(landlord - (40000 - 13333 * 2 - 6612)) <= 2, String(landlord))
  assert.deepEqual([landlordPart(half, 'vacancy'), landlordPart(half, 'outsideUnit')], [landlord, 0])
  assert.equal(half.selfUsedShareCents, 0)
})

test('Leeres Zimmer am Zähler der Wohnung (#1368): Leerstand, nicht „außerhalb“', () => {
  for (const roomSplit of ['area', 'persons'] as const) {
    for (const key of [null, 'meter', 'area', 'standard'] as const) {
      const s = settle(source({
        units: [unit('wg', { name: 'WG', areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'wg' }), unit('z2', { areaM2: 20, parentUnitId: 'wg' })],
        tenancies: [tenancy('t-z1', 'z1')], meters: [gauge('zh', null), gauge('zw', 'wg')], readings: [...used('zh', 100), ...used('zw', 80)],
        costItems: [water({ amountCents: 10000, roomSplit, ...(key ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } } : {}) })],
      }))
      assert.deepEqual([shareOf(s, 't-z1'), landlordPart(s, 'vacancy'), landlordPart(s, 'outsideUnit')], [5000, 5000, 0], `${roomSplit} ${key}`)
    }
  }
})

// Zimmer 3 (160 € von 400 €) gehört ab dem 1. Juli nicht mehr zur Abrechnung; 184 von 365 Tagen sind 80,66 €
const partlyRoom = (items: SnapshotCostItem[], main = 150): SnapshotSource => {
  const src = waterHouse({ tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3', { end: '2025-06-30' })] }, items)
  return {
    ...src, readings: [...used('zh', main), ...used('za', 50), ...used('zw', 100)],
    units: src.units.map((u) => (u.id === 'z3' ? { ...u, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' as const }] } : u)),
  }
}
test('Zeitweise ausgenommenes Zimmer am Zähler der Wohnung (#1367): Seine Zeit außerhalb nimmt nichts vom Rest auf', () => {
  for (const roomSplit of ['area', 'persons'] as const) {
    const s = settle(partlyRoom([water({ amountCents: 75000, roomSplit, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } })], 187.5))
    // 4 € je m³. Außerhalb: 184 Tage von Zimmer 3; der Rest von 37,5 m³ geht auf alles Übrige
    const room = roomSplit === 'area' ? 40 : 100 / 3
    const outside = (room * 184) / 365
    const factor = 400 * (1 + 37.5 / (150 - outside))
    assert.ok(Math.abs(shareOf(s, 't-a') - 50 * factor) <= 1, `${roomSplit}: ${shareOf(s, 't-a')} statt ${50 * factor}`)
    assert.ok(Math.abs(shareOf(s, 't-z3') - (room - outside) * factor) <= 1, `${roomSplit}: ${shareOf(s, 't-z3')}`)
    assert.ok(Math.abs(s.landlord.totalCents - outside * 400) <= 1, `${roomSplit}: ${s.landlord.totalCents} statt ${outside * 400}`)
  }
})

test('Zimmer erst leer, dann ausgenommen (#1368): Leerstand und „außerhalb“ stehen getrennt', () => {
  for (const roomSplit of ['area', 'persons'] as const) {
    for (const key of [null, 'standard'] as const) {
      const src = partlyRoom([water({ roomSplit, ...(key ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } } : {}) })], 165)
      const s = settle({ ...src, tenancies: src.tenancies.filter((t) => t.id !== 't-z3') })
      const room = roomSplit === 'area' ? 16000 : 40000 / 3
      const where = `${roomSplit} ${key}`
      assert.ok(Math.abs(landlordPart(s, 'vacancy') - (room * 181) / 365) <= 1, `${where}: ${landlordPart(s, 'vacancy')}`)
      assert.ok(Math.abs(landlordPart(s, 'outsideUnit') - (room * 184) / 365) <= 1, `${where}: ${landlordPart(s, 'outsideUnit')}`)
    }
  }
})

test('Zähler der Wohnung nach Personentagen: Ein Zimmer ohne Fläche ist bewohnt, auch wenn sein Mieter nur in der Zeit außerhalb dort war (#1428)', () => {
  // 100 € am Zähler der WG. Zimmer 1: eine Person, 365 Personentage. Zimmer 2: bis 30.06. außerhalb und bewohnt, danach leer; es
  // zählt mit einer Person an allen 365 Tagen (181 außerhalb, 184 leer). Zimmer 1: 50,00 €; leer 100 € × 184/730 = 25,21 €;
  // außerhalb 100 € × 181/730 = 24,79 €. Ebenso mit eingetragener Fläche; bisher trug Zimmer 1 ohne sie die ganzen 100 €.
  for (const areaM2 of [0, 12]) {
    const s = settle(source({
      units: [unit('wg', { areaM2: 40, participates: false }), unit('z1', { areaM2: 12, parentUnitId: 'wg' }), unit('z2', { areaM2, parentUnitId: 'wg', participates: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
      tenancies: [tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2', { end: '2025-06-30' })],
      meters: [gauge('zh', null), gauge('zw', 'wg')], readings: [...used('zh', 100), ...used('zw', 100)],
      costItems: [water({ amountCents: 10000, roomSplit: 'persons' })],
    }))
    assert.deepEqual([shareOf(s, 't-z1'), landlordPart(s, 'vacancy'), landlordPart(s, 'outsideUnit')], [5000, 2521, 2479], `Fläche ${areaM2}`)
  }
})

test('Zähler der Wohnung nach Personentagen: Den Rechtswert für Leerstand nennt die Abrechnung nur mit leeren Tagen (#1367)', () => {
  const named = (src: SnapshotSource): boolean => settle(src).legalBasis.values.some((v) => v.id === 'practice.vacancy-persons')
  const persons = [water({ roomSplit: 'persons' })]
  assert.equal(named(waterHouse({}, persons)), false)
  assert.equal(named(waterHouse({ tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')] }, persons)), true)
})

test('Zimmer nicht in den Teilnehmern: sein Teil beim Vermieter, Hinweis rooms.outside-basis mit Betrag', () => {
  const s = settle(waterHouse({}, [water({ participantUnitIds: ['a', 'z1', 'z3'] })]))
  assert.equal(shareOf(s, 't-a'), 20000)
  assert.deepEqual(shares(s, ['t-z1', 't-z2', 't-z3']), [12000, 0, 16000])
  assert.equal(landlordPart(s, 'outsideUnit'), 12000)
  const n = s.notices.find((x) => x.code === 'rooms.outside-basis') ?? assert.fail(`kein Hinweis: ${codes(s).join()}`)
  assert.equal(n.level, 'warning')
  assert.match(n.text, /120,00 €/)
  assert.match(n.text, /Zimmer 2 in der Wohnung WG/)
  assert.doesNotMatch(n.text, /\u2014/)
})

test('Selbstgenutztes Zimmer: sein Teil des Wohnungszählers ist Eigenanteil', () => {
  const s = settle(waterHouse({
    units: [
      unit('a', { name: 'A', areaM2: 60 }),
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg', participates: false, selfUsed: true, selfPersons: 1 }),
      unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
      unit('z3', { name: 'Zimmer 3', areaM2: 16, parentUnitId: 'wg' }),
    ],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3')],
  }))
  assert.deepEqual(shares(s, ['t-a', 't-z2', 't-z3']), [20000, 12000, 16000])
  assert.equal(s.selfUsedShareCents, 12000)
  assert.equal(s.landlord.totalCents, 12000)
})

test('Zimmer mit eigenem Kaltwasserzähler: gemischte WG, meter.rest-mixed, Position nicht verteilt', () => {
  const s = settle(waterHouse({
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg'), gauge('z1m', 'z1')],
    readings: [...used('zh', 150), ...used('za', 50), ...used('zw', 100), ...used('z1m', 10)],
  }))
  const n = s.notices.find((x) => x.code === 'meter.rest-mixed') ?? assert.fail(`kein Fehler: ${codes(s).join()}`)
  assert.equal(n.level, 'error')
  assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [0, 0, 0, 0])
  assert.equal(s.landlord.totalCents, 60000)
})

test('Bezugszähler (#98) mit Wohnungszähler dahinter: gleiche Beträge wie ohne', () => {
  const s = settle(waterHouse({}, [water({ meterRest: { referenceMeterId: null, behindMeterIds: ['za', 'zw'], key: 'area', unitIds: null, subMeters: [] } })]))
  assert.equal(shareOf(s, 't-a'), 20000)
  assert.deepEqual(shares(s, ROOMS), [12000, 12000, 16000])
  assert.equal(s.landlord.totalCents, 0)
  assert.ok(!codes(s).includes('meter.rest-mixed'), codes(s).join())
})

test('Bezugszähler mit Rest nach Verbrauch: die Zimmer bekommen den Rest im Verhältnis ihrer Teile', () => {
  const s = settle(waterHouse({ readings: [...used('zh', 180), ...used('za', 50), ...used('zw', 100)] },
    [water({ meterRest: { referenceMeterId: null, behindMeterIds: ['za', 'zw'], key: 'meter', unitIds: null, subMeters: [] } })]))
  assert.equal(shareOf(s, 't-a'), 20000)
  assert.deepEqual(shares(s, ROOMS), [12000, 12000, 16000])
})

const muell = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => item({ id: 'm', category: 'Müllabfuhr', description: 'Müll', amountCents: 30000, key: 'units', ...over })

test('Einheiten-Schlüssel: die WG ist eine Einheit, die Zimmer nach eingetragener Fläche', () => {
  for (const over of [{}, { participantUnitIds: ['a', 'z1', 'z2', 'z3'] }]) {
    const s = settle(wgHouse(80, { costItems: [muell(over)] }))
    assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [15000, 4500, 4500, 6000], JSON.stringify(over))
    assert.equal(s.landlord.totalCents, 0)
  }
  const s = settle(wgHouse(80, { costItems: [muell()] }))
  const text = (statementOf(s, 't-z1').rows[0]?.steps ?? []).map((x) => `${x.label}: ${x.value}`).join('\n')
  assert.match(text, /1 von 2 Einheiten, davon 30 % für dieses Zimmer/)
})

test('Einheiten-Schlüssel: ein leeres Zimmer trägt sein Gewicht beim Vermieter, eines außerhalb der Teilnehmer mit Hinweis', () => {
  const leer = settle(wgHouse(80, { tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')], costItems: [muell()] }))
  assert.deepEqual(shares(leer, ['t-a', 't-z1', 't-z2']), [15000, 4500, 4500])
  assert.equal(leer.landlord.totalCents, 6000)
  const aussen = settle(wgHouse(80, { costItems: [muell({ participantUnitIds: ['a', 'z1', 'z3'] })] }))
  assert.deepEqual(shares(aussen, ['t-a', ...ROOMS]), [15000, 4500, 0, 6000])
  assert.equal(landlordPart(aussen, 'outsideUnit'), 4500)
  const n = aussen.notices.find((x) => x.code === 'rooms.outside-basis') ?? assert.fail('kein Hinweis')
  assert.match(n.text, /45,00 €/)
})

test('Einheiten-Schlüssel mit Nutzungswechsel (Abschnitte): ein ausgenommenes Zimmer belastet die übrigen Zimmer nicht', () => {
  const house = (z3: Partial<SnapshotUnit>, leases: SnapshotTenancy[]) => settle(source({
    units: [
      unit('a', { name: 'A', areaM2: 60, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }),
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
      unit('z3', { name: 'Zimmer 3', areaM2: 16, parentUnitId: 'wg', ...z3 }),
    ],
    tenancies: [tenancy('t-a', 'a', { end: '2025-06-30' }), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), ...leases],
    costItems: [muell()],
  }))
  const vermietet = house({}, [tenancy('t-z3', 'z3')])
  const ausgenommen = house({ participates: false }, [])
  assert.equal(shareOf(ausgenommen, 't-z1'), shareOf(vermietet, 't-z1'))
  assert.equal(shareOf(ausgenommen, 't-a'), shareOf(vermietet, 't-a'))
  assert.equal(landlordPart(ausgenommen, 'outsideUnit') - landlordPart(vermietet, 'outsideUnit'), shareOf(vermietet, 't-z3'))
  assert.ok(ausgenommen.notices.some((n) => n.code === 'rooms.outside-basis'))
})

// Laut Gemeinschaftsabrechnung (#573, Gesamtdurchsicht C1): Die Wohnung zählt im Maßstab der Gemeinschaft genau einmal,
// ihre MEA geht nach dem Verhältnis der Zimmerflächen auf die Zimmer, bei „Wohneinheiten“ trägt sie eine Einheit.
const gemeinschaft = (measure: 'mea' | 'units' | 'area', over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => item({
  id: 'hg', category: 'Hausmeister', description: 'Hausmeister', amountCents: 14000, key: 'external',
  externalBasis: { measure, total: measure === 'mea' ? 1000 : measure === 'units' ? 20 : 2000, totalCents: measure === 'mea' ? 100000 : measure === 'units' ? 140000 : 200000 },
  ...over,
})
const etw = (src: SnapshotSource) => computeSettlement({ ...snapshotOf(src, 2025), property: { kind: 'etw', cableBuiltBeforeDec2021: null } })

test('Orakel Gemeinschaft (MEA, Wohneinheiten, Fläche): A trägt wie mit der WG als einer Wohnung, die Zimmer zusammen den Anteil der WG', () => {
  for (const measure of ['mea', 'units', 'area'] as const) {
    const withMea = (src: SnapshotSource): SnapshotSource => ({ ...src, units: src.units.map((u) => (u.id === 'a' ? { ...u, mea: 60 } : u.id === 'wg' ? { ...u, mea: 80 } : u)) })
    const mitZimmern = etw(withMea(wgHouse(80, { costItems: [gemeinschaft(measure)] })))
    const ohne = etw(withMea(source({
      units: [unit('a', { name: 'A', areaM2: 60 }), unit('wg', { name: 'WG', areaM2: 80 })],
      tenancies: [tenancy('t-a', 'a'), tenancy('t-wg', 'wg')],
      costItems: [gemeinschaft(measure)],
    })))
    assert.equal(shareOf(mitZimmern, 't-a'), shareOf(ohne, 't-a'), measure)
    assert.equal(ROOMS.reduce((a, id) => a + shareOf(mitZimmern, id), 0), shareOf(ohne, 't-wg'), measure)
    assert.equal(mitZimmern.landlord.totalCents, 0, measure)
    assert.deepEqual(mitZimmern.notices.filter((n) => n.code.startsWith('external.')).map((n) => n.code), [], measure)
    if (measure === 'mea') assert.deepEqual(shares(mitZimmern, ['t-a', ...ROOMS]), [6000, 2400, 2400, 3200])
    if (measure === 'units') assert.deepEqual(shares(mitZimmern, ['t-a', ...ROOMS]), [7000, 2100, 2100, 2800])
  }
})

test('Gemeinschaft nach Wohneinheiten: ein Zimmer außerhalb der Teilnehmer trägt sein Gewicht beim Vermieter, nie die übrigen Zimmer', () => {
  const s = etw(wgHouse(80, { costItems: [gemeinschaft('units', { participantUnitIds: ['a', 'z1', 'z3'] })] }))
  assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [7000, 2100, 0, 2800])
  assert.equal(landlordPart(s, 'outsideUnit'), 2100)
  assert.ok(s.notices.some((n) => n.code === 'rooms.outside-basis'))
  assert.ok(!s.notices.some((n) => n.code === 'external.amount-mismatch'))
})

test('Gemeinschaft: ein Zimmer mit 0 m² neben Zimmern mit Fläche bekommt einen passenden Hinweis, nicht external.value-missing', () => {
  for (const measure of ['mea', 'units', 'area'] as const) {
    const src = wgHouse(80, { costItems: [gemeinschaft(measure)] })
    const s = etw({ ...src, units: src.units.map((u) => (u.id === 'a' ? { ...u, mea: 60 } : u.id === 'wg' ? { ...u, mea: 80 } : u.id === 'z2' ? { ...u, areaM2: 0 } : u)) })
    assert.ok(!s.notices.some((n) => n.code === 'external.value-missing'), measure)
    const n = s.notices.find((x) => x.code === 'rooms.zero-area') ?? assert.fail(`kein Hinweis rooms.zero-area (${measure})`)
    assert.match(n.text, /Zimmer 2 in der Wohnung WG/)
    assert.doesNotMatch(n.text, /keine Miteigentumsanteile|keine Wohnfläche hinterlegt/)
    // Der Anteil der WG bleibt bei ihren Zimmern: A trägt wie ohne Zimmer. Zimmer 2 zählt mit 14 m², dem Durchschnitt aus 12 und 16 (#1627), also 12, 14 und
    // 16 von 42: von 80 € sind das 22,86 €, 26,67 € und 30,48 €, von 70 € 20 €, 23,33 € und 26,67 €. Den Restcent trägt keiner zu viel.
    assert.deepEqual(shares(s, ['t-a', ...ROOMS]), measure === 'units' ? [7000, 2000, 2333, 2667] : [6000, 2286, 2667, 3047], measure)
  }
})

test('rooms.outside-basis: ein nur zeitweise ausgenommenes Zimmer bekommt keinen Rat zu den Teilnehmern (Gesamtdurchsicht M1)', () => {
  const s = settle(source({
    units: [
      unit('a', { name: 'A', areaM2: 60 }),
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
      unit('z3', { name: 'Zimmer 3', areaM2: 16, parentUnitId: 'wg', usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }),
    ],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3', { end: '2025-06-30' })],
    costItems: [muell()],
  }))
  const n = s.notices.find((x) => x.code === 'rooms.outside-basis') ?? assert.fail('kein Hinweis')
  assert.doesNotMatch(n.text, /Teilnehmer/)
  assert.match(n.text, /zeitweise/)
  assert.match(n.text, /Nutzung/)
  const teilnehmer = settle(wgHouse(80, { costItems: [muell({ participantUnitIds: ['a', 'z1', 'z3'] })] }))
  const m = teilnehmer.notices.find((x) => x.code === 'rooms.outside-basis') ?? assert.fail('kein Hinweis')
  assert.match(m.text, /nehmen Sie das Zimmer in die Teilnehmer der Position auf/)
})

test('rooms.household-cost: Internet nur für die Zimmer der WG und Stromzähler der Wohnung, nicht Wasser', () => {
  const internet = item({ id: 'i', category: 'Sonstige Betriebskosten', description: 'Internet', amountCents: 36000, key: 'area', participantUnitIds: ['z1', 'z2', 'z3'] })
  const s1 = settle(wgHouse(80, { costItems: [internet] }))
  const n = s1.notices.find((x) => x.code === 'rooms.household-cost') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'warning')
  assert.match(n.text, /Kosten nur dieser Wohnung, etwa Strom oder Internet der WG, sind keine Betriebskosten, auch nicht mit einer Vereinbarung im Mietvertrag\. Verlangen können Sie sie nur aus einer gesonderten Abrede, etwa als Pauschale\. In der Betriebskostenabrechnung kann der Mieter sie zurückweisen\./)
  const strom = item({ id: 's', category: 'Strom', description: 'Strom', amountCents: 20000, key: 'meter', meterType: 'strom' })
  const s2 = settle(wgHouse(80, { meters: [gauge('sa', 'a', 'strom'), gauge('sw', 'wg', 'strom')], readings: [...used('sa', 1000), ...used('sw', 3000)], costItems: [strom] }))
  assert.ok(codes(s2).includes('rooms.household-cost'), codes(s2).join())
  const s3 = settle(waterHouse({}, [water({ participantUnitIds: ['z1', 'z2', 'z3'] })]))
  assert.ok(!codes(s3).includes('rooms.household-cost'))
  const s4 = settle(waterHouse())
  assert.ok(!codes(s4).includes('rooms.household-cost'))
})

// ---------- Anlage mit Liste, gemeinsame Regel der Wohnung (Rulings aus der Durchsicht von Task 2) ----------

test('servesUnit: nennt die Liste der Anlage die Wohnung, versorgt sie ihre Zimmer', () => {
  const plant = { units: [{ unitId: 'wg' }] }
  assert.equal(servesUnit(plant, { id: 'z1', parentUnitId: 'wg' }), true)
  assert.equal(servesUnit(plant, { id: 'z1', parentUnitId: 'andere' }), false)
  assert.equal(servesUnit(plant, { id: 'x' }), false)
})

test('roomView und dwellingsOf: dieselbe Regel für die Wohnung, auch bei krummem Bestand (Wiederherstellen)', () => {
  // p verweist auf eine Einheit, die es nicht gibt, x auf p: Für die Sicht ist p kein Zimmer und deshalb auch x keines.
  const units = [unit('p', { areaM2: 40, parentUnitId: 'weg' }), unit('x', { areaM2: 12, parentUnitId: 'p' })]
  assert.equal(roomView(units).roomsOf.size, 0)
  assert.deepEqual(dwellingsOf(units, () => true).map((d) => d.members.map((m) => m.id)), [['p'], ['x']])
  // Zwei Ebenen: c liegt in einem Zimmer und ist selbst keines.
  const chain = [unit('a', { areaM2: 80, participates: false }), unit('b', { areaM2: 12, parentUnitId: 'a' }), unit('c', { areaM2: 12, parentUnitId: 'b' })]
  assert.deepEqual([...roomView(chain).roomsOf.keys()], ['a'])
  assert.deepEqual(dwellingsOf(chain, () => true).map((d) => d.members.map((m) => m.id)), [['c'], ['b']])
})

test('Rechenweg der Heizung: Grundkosten nach Fläche nennen die Fläche des Zimmers', () => {
  const s = computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', 40, { parentUnitId: 'c' })],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('R1', 'r1', '2020-01-01', null), selfTenancy('R2', 'r2', '2020-01-01', null)],
    meters: selfMeters().map((m) => (m.unitId === 'c' ? { ...m, unitId: 'r1' } : m)).concat([selfMeter('wz-r2', 'r2', 'Wärme R2', 'waerme'), selfMeter('xw-r2', 'r2', 'Warmwasser R2', 'warmwasser')]),
    readings: selfReadings().filter((r) => r.date !== '2025-09-30').concat([selfReading('wz-r2', '2024-12-31', 0), selfReading('wz-r2', '2025-12-31', 3000), selfReading('xw-r2', '2024-12-31', 0), selfReading('xw-r2', '2025-12-31', 5)]),
  }))
  const st = statementOf(s, 'R1')
  const steps = (st.rows.find((r) => r.costItemId === 'wz')?.steps ?? assert.fail('keine Zeile wz')).map((x) => `${x.label}: ${x.value}`).join('\n')
  assert.match(steps, /Grundkosten Heizung: 30 von 230 m²/)
  assert.match(steps, /Fläche des Zimmers: 30,00 m² wirksam: 20,00 m² eingetragen, Anteil an 90,00 m² der Wohnung C/)
})

// ---------- Invariante über zufällige Bestände mit Zimmern ----------

test('Invariante: Bestände mit Zimmern - Summe, Vorzeichen, Eigenanteil im Vermieteranteil', () => {
  let items = 0
  let split = 0
  // Abgedeckt: Rest am Bezugszähler mit Warmwasser im Zimmer und Rest nach Verbrauch, mit Zwischenzähler, als Eigenanteil.
  const covered = { warmRest: 0, sub: 0, self: 0 }
  for (let i = 0; i < 1500; i++) {
    const r = makeRng(573_000 + i * 7919)
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
    const units: SnapshotUnit[] = []
    const tenancies: SnapshotTenancy[] = []
    const meters: SnapshotMeter[] = []
    const readings: SnapshotReading[] = []
    // Ein Teil der Bestände ganz und ganzjährig vermietet: Ohne Leerstand und Eigennutzung fällt auf, wenn mehr als die
    // Rechnung an die Mieter geht (der Vermieter trüge dann gegen das Vorzeichen der Position).
    const full = r() < 0.25
    const usageOf = () => (full ? 'vermietet' : pick(['vermietet', 'vermietet', 'vermietet', 'eigen', 'ausgenommen'] as const))
    const addUnit = (id: string, over: Partial<SnapshotUnit>) => {
      const usage = usageOf()
      units.push(unit(id, { name: id, areaM2: r() < 0.15 ? 0 : Math.round(r() * 30), participates: usage === 'vermietet', selfUsed: usage === 'eigen', selfPersons: usage === 'eigen' ? Math.floor(r() * 3) : undefined, ...over }))
      if (usage === 'vermietet' && (full || r() < 0.8)) {
        const start = !full && r() < 0.3 ? `2025-0${1 + Math.floor(r() * 9)}-01` : '2024-01-01'
        const end = !full && r() < 0.3 ? `2025-${String(10 + Math.floor(r() * 3))}-15` : null
        const persons = Math.floor(r() * 3)
        tenancies.push(tenancy(`t-${id}`, id, { start, end, persons, personHistory: [{ from: start, persons }], ...(r() < 0.1 ? { costModel: 'flatRate' as const } : {}) }))
      }
    }
    const reading = (id: string, unitId: string | null, type: SnapshotMeter['type'], value: number) => {
      meters.push(gauge(id, unitId, type))
      readings.push({ meterId: id, date: r() < 0.9 ? '2024-12-31' : '2025-05-31', value: 0 }, { meterId: id, date: '2025-12-31', value })
    }
    for (let k = 0; k < Math.floor(r() * 3); k++) {
      addUnit(`u${k}`, {})
      if (r() < 0.6) reading(`m-u${k}`, `u${k}`, pick(['kaltwasser', 'strom'] as const), Math.round(r() * 100))
    }
    units.push(unit('wg', { name: 'WG', areaM2: r() < 0.2 ? 0 : 40 + Math.round(r() * 60), participates: false }))
    const roomIds = Array.from({ length: 2 + Math.floor(r() * 3) }, (_, k) => `z${k}`)
    for (const id of roomIds) {
      addUnit(id, { parentUnitId: 'wg' })
      if (r() < 0.1) reading(`m-${id}`, id, 'kaltwasser', Math.round(r() * 30))
      // Ein Warmwasserzähler im Zimmer misst eine eigene Leitung neben dem Kaltwasser der Wohnung.
      if (r() < 0.5) reading(`w-${id}`, id, 'warmwasser', Math.round(r() * 30))
    }
    if (r() < 0.85) reading('m-wg', 'wg', 'kaltwasser', Math.round(r() * 200))
    if (r() < 0.5) reading('m-wgs', 'wg', 'strom', Math.round(r() * 2000))
    if (r() < 0.6) reading('m-main', null, 'kaltwasser', 100 + Math.round(r() * 400))
    // Ein Zähler für einen Teil des Hauses (Garten) als Zwischenzähler.
    const garden = r() < 0.4
    if (garden) {
      reading('m-garden', null, 'kaltwasser', Math.round(r() * 40))
      const g = meters[meters.length - 1] ?? assert.fail('kein Gartenzähler')
      g.scope = 'common'
    }
    const ids = units.filter((u) => u.id !== 'wg').map((u) => u.id)
    const unitMeters = meters.filter((m) => m.unitId !== null && (m.type === 'kaltwasser' || m.type === 'warmwasser')).map((m) => m.id)
    const key = pick(['area', 'persons', 'units', 'meter', 'meter', 'meter'] as const)
    const amount = 1 + Math.floor(r() * 200000)
    const drawn: SnapshotCostItem = item({
      id: 'c', category: pick(['Wasser/Abwasser', 'Müllabfuhr', 'Sonstige Betriebskosten'] as const), description: 'P', key,
      amountCents: r() < 0.15 ? -amount : amount,
      ...(key === 'meter' ? { meterType: pick(['kaltwasser', 'kaltwasser', 'strom'] as const), ...(r() < 0.5 ? { roomSplit: 'persons' as const } : {}) } : {}),
      ...(r() < 0.3 ? { participantUnitIds: ids.filter(() => r() < 0.7) } : {}),
    })
    const withRest = key === 'meter' && drawn.meterType === 'kaltwasser' && r() < 0.5
    const subTarget = (): MeterRestTarget => pick([
      'landlord', 'selfUse', 'excluded', { key: 'area', unitIds: ids.filter(() => r() < 0.6) }, { key: 'direct', unitIds: [pick(ids)] },
    ] as const)
    const one: SnapshotCostItem = withRest
      ? {
        ...drawn,
        meterRest: {
          referenceMeterId: null, behindMeterIds: r() < 0.5 ? null : unitMeters,
          key: pick(['area', 'persons', 'units', 'meter', 'meter', 'landlord', 'selfUse', 'standard', 'standard'] as const), unitIds: null,
          subMeters: garden ? [{ meterId: 'm-garden', target: subTarget() }] : [],
        },
      }
      : drawn
    const context = `Fall ${i}\n${JSON.stringify({ units, tenancies, meters, readings, one })}`
    const s = settle(source({ units, tenancies, meters, readings, costItems: [one] }))
    items++
    const tenants = s.statements.flatMap((st) => st.rows.filter((x) => x.costItemId === 'c'))
    const landlord = s.landlord.rows.filter((x) => x.costItemId === 'c').reduce((a, x) => a + x.shareCents, 0)
    assert.equal(tenants.reduce((a, x) => a + x.shareCents, 0) + landlord, one.amountCents, `Summe: ${context}`)
    for (const x of tenants) assert.ok(x.shareCents === 0 || Math.sign(x.shareCents) === Math.sign(one.amountCents), `Vorzeichen ${x.shareCents}: ${context}`)
    // Auch der Vermieter trägt nie gegen das Vorzeichen der Position: Sonst gingen an die Mieter mehr als 100 % hinaus.
    assert.ok(landlord === 0 || Math.sign(landlord) === Math.sign(one.amountCents), `Vorzeichen Vermieter ${landlord}: ${context}`)
    const self = s.selfUsedShareCents
    assert.ok(self === 0 || Math.sign(self) === Math.sign(landlord), `Eigenanteil ${self}, Vermieter ${landlord}: ${context}`)
    assert.ok(Math.abs(self) <= Math.abs(landlord), `Eigenanteil ${self} > Vermieter ${landlord}: ${context}`)
    assertLandlordParts(s, tenancies.length, context)
    assertControlSums(s, context)
    if (key === 'meter' && meters.some((m) => m.unitId === 'wg' && m.type === one.meterType) && tenants.some((x) => x.shareCents !== 0)) split++
    const restKey = one.meterRest?.key
    const distributed = !s.notices.some((n) => n.level === 'error')
    if (distributed && (restKey === 'meter' || restKey === 'standard') && meters.some((m) => m.type === 'warmwasser') && tenants.some((x) => x.shareCents !== 0)) covered.warmRest++
    if (distributed && (one.meterRest?.subMeters.length ?? 0) > 0) covered.sub++
    if (distributed && (restKey === 'selfUse' || restKey === 'standard') && self !== 0) covered.self++
  }
  assert.ok(items === 1500 && split >= 200, `zu wenige Fälle mit Wohnungszähler: ${split}`)
  assert.ok(covered.warmRest >= 20 && covered.sub >= 20 && covered.self >= 10, `zu wenige Fälle mit Bezugszähler: ${JSON.stringify(covered)}`)
})

// ---------- „Wie bisher“ und ohne Angabe (#1371) ----------

const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T
const asBefore = { referenceMeterId: null, behindMeterIds: null, key: 'standard' as const, unitIds: null, subMeters: [] }
test('Ganzjährig ausgenommenes Zimmer (#1371): „wie bisher“ rechnet wie ohne Angabe, der Rest geht auch auf seinen Teil', () => {
  const [ohne, gewählt] = [{}, { meterRest: asBefore }].map((chosen) => settle(source({
    units: [unit('a', { areaM2: 20 }), unit('wg', { name: 'WG', areaM2: 40, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'wg' }), unit('z2', { areaM2: 20, parentUnitId: 'wg', participates: false })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1')], meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg')],
    readings: [...used('zh', 100), ...used('za', 40), ...used('zw', 40)], costItems: [water({ amountCents: 100000, ...chosen })],
  })))
  for (const s of [ohne, gewählt]) {
    if (!s) assert.fail('keine Abrechnung')
    assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-z1'), landlordPart(s, 'outsideUnit')], [50000, 25000, 25000])
    assert.match(s.notices.find((n) => n.code === 'rooms.outside-basis')?.text ?? '', /250,00 €/)
  }
})

// Alles außer den Worten: Der Rechenweg nennt mit einer Wahl den Bezugszähler, und die Hinweise zum Rest haben eigene Sätze.
const withoutWords = (s: ComputedSettlement) => ({
  ...JSON.parse(JSON.stringify(s, (key, value: unknown) => (['steps', 'basisText', 'basis', 'notices', 'warnings', 'legalBasis'].includes(key) ? undefined : value))) as object,
  rooms: s.notices.filter((n) => n.code.startsWith('rooms.')).map((n) => n.text),
})
test('Invariante (#1371): „wie bisher“ und ohne Angabe ergeben in zufälligen Beständen mit Zimmern dieselbe Abrechnung', () => {
  const seen = { outsideRoom: 0, partly: 0, rest: 0, ownRest: 0, noPersons: 0, warm: 0, short: 0 }
  for (let i = 0; i < 1500; i++) {
    const r = makeRng(1_371_000 + i * 7919)
    const int = (n: number): number => Math.floor(r() * n)
    const day = (from: number, span: number): string => `2025-${String(from + int(span)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const noArea = r() < 0.15
    const units: SnapshotUnit[] = [unit('wg', { areaM2: noArea ? 0 : 40 + int(60), participates: false })]
    const tenancies: SnapshotTenancy[] = []
    const persons = r() < 0.3 ? 0 : 1 + int(3)
    const add = (id: string, over: Partial<SnapshotUnit>) => {
      const kind = int(8)
      const change = day(3, 8)
      const usage = kind === 0 ? 'ausgenommen' : kind === 1 ? 'eigen' : 'vermietet'
      const next = kind === 2 ? 'ausgenommen' : kind === 3 ? 'eigen' : null
      units.push(unit(id, { areaM2: r() < 0.1 || (noArea && 'parentUnitId' in over) ? 0 : 8 + int(25), participates: usage === 'vermietet', selfUsed: usage === 'eigen', selfPersons: 1, ...(next ? { usageChanges: [{ from: change, usage: next }] } : {}), ...over }))
      if (usage !== 'vermietet' || kind === 4) return
      const end = next ? `2025-0${1 + int(2)}-15` : r() < 0.3 ? day(4, 8) : null
      tenancies.push(tenancy(`t-${id}`, id, { start: '2024-01-01', end, persons, personHistory: [{ from: '2024-01-01', persons }] }))
    }
    const others = Array.from({ length: 1 + int(3) }, (_, k) => `u${k}`)
    const rooms = Array.from({ length: 2 + int(3) }, (_, k) => `z${k}`)
    for (const id of others) add(id, {})
    for (const id of rooms) add(id, { parentUnitId: 'wg' })
    const metered = others.filter(() => r() < 0.85)
    const warm = r() < 0.2 ? [gauge('w0', pick(r, [...others, ...rooms]), 'warmwasser')] : []
    const meters = [gauge('zh', null), gauge('zwg', 'wg'), ...metered.map((id) => gauge(`m${id}`, id)), ...warm]
    const amounts = new Map(meters.filter((m) => m.unitId).map((m) => [m.id, 1 + int(80)]))
    const main = [...amounts.values()].reduce((a, x) => a + x, 0) + (r() < 0.15 ? -5 : int(50))
    const short = r() < 0.1
    const costItems = [water({ amountCents: (r() < 0.2 ? -1 : 1) * (1000 + int(200000)), roomSplit: r() < 0.5 ? 'persons' : 'area' })]
    const src = source({ units, tenancies, meters, readings: [...[...amounts].flatMap(([id, x]) => used(id, x)), ...(short ? [{ meterId: 'zh', date: '2025-04-30', value: 0 }, { meterId: 'zh', date: '2025-12-31', value: main }] : used('zh', main))], costItems })
    const [ohne, gewählt] = [settle(src), settle({ ...src, costItems: costItems.map((c) => ({ ...c, meterRest: asBefore })) })]
    assert.deepEqual(withoutWords(gewählt), withoutWords(ohne), `Fall ${i}: ${JSON.stringify(src)}`)
    if (rooms.some((id) => units.some((u) => u.id === id && !u.participates && !u.selfUsed))) seen.outsideRoom++
    if (rooms.some((id) => units.some((u) => u.id === id && u.usageChanges?.[0]?.usage === 'ausgenommen'))) seen.partly++
    if (codes(ohne).some((c) => c === 'meter.main-rest-shared' || c === 'meter.main-gap')) seen.rest++
    if (landlordPart(ohne, 'mainMeterRest') !== 0) seen.ownRest++
    if (codes(ohne).includes('item.no-basis')) seen.noPersons++
    if (warm.length > 0) seen.warm++
    if (short) seen.short++
  }
  assert.ok(Object.values(seen).every((n) => n > 5), JSON.stringify(seen))
})

// ---------- Nachbesserung Task 3 (Durchsicht) ----------

test('Wohnungszähler nach Personentagen ohne Personen: Hinweis item.no-basis mit Betrag, Teil sichtbar beim Vermieter', () => {
  const zero = (id: string, unitId: string) => tenancy(id, unitId, { persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }] })
  const leases = [tenancy('t-a', 'a'), zero('t-z1', 'z1'), zero('t-z2', 'z2'), zero('t-z3', 'z3')]
  for (const meterRest of [undefined, { referenceMeterId: null, behindMeterIds: ['za', 'zw'], key: 'area' as const, unitIds: null, subMeters: [] }]) {
    const s = settle(waterHouse({ tenancies: leases }, [water({ roomSplit: 'persons', ...(meterRest ? { meterRest } : {}) })]))
    assert.equal(shareOf(s, 't-a'), 20000)
    assert.deepEqual(shares(s, ROOMS), [0, 0, 0])
    assert.equal(s.landlord.totalCents, 40000)
    const n = s.notices.find((x) => x.code === 'item.no-basis') ?? assert.fail(`kein Hinweis: ${codes(s).join()}`)
    assert.match(n.text, /keine Personen/)
    assert.match(n.text, /400,00 €/)
  }
})

test('Wohnungszähler nach Fläche mit überschneidenden Mietverhältnissen in einem Zimmer (#204): kein negativer Teil, Summen stimmen', () => {
  const rest = { referenceMeterId: null, behindMeterIds: ['za', 'zw'], key: 'area' as const, unitIds: null, subMeters: [] }
  const overlap = [tenancy('t-a', 'a'), tenancy('t-z1', 'z1'), tenancy('t-z1b', 'z1', { start: '2025-07-01' }), tenancy('t-z2', 'z2')]
  for (const meterRest of [undefined, rest]) {
    for (const z3 of [tenancy('t-z3', 'z3'), tenancy('t-z3', 'z3', { end: '2025-06-30' })]) {
      const leases = [...overlap, z3]
      const s = settle(waterHouse({ tenancies: leases }, [water(meterRest ? { meterRest } : {})]))
      const context = `${meterRest ? 'Bezug' : 'ohne'} ${z3.end ?? 'ganzjährig'} ${JSON.stringify(s.landlord.rows)}`
      assertLandlordParts(s, leases.length, context)
      assertControlSums(s, context)
      // Gerechnet wie erfasst (#204), wie bei jeder Wohnung nach Fläche oder Verbrauch: Beide Mietverhältnisse von
      // Zimmer 1 tragen ihren Teil, Hinweis tenancy.overlap, und der Mehrbetrag steht als negativer Leerstand beim
      // Vermieter. Kein anderer Grund wird negativ, auch nicht der Teil außerhalb.
      for (const r of s.landlord.rows) for (const p of r.landlordParts ?? []) if (p.reason !== 'vacancy') assert.ok(p.cents >= 0, `${p.reason} ${p.cents}: ${context}`)
      assert.equal(shareOf(s, 't-z1'), 12000, context)
      assert.ok(s.notices.some((n) => n.code === 'tenancy.overlap'), context)
      // Der Vermieter trägt den leeren Teil von Zimmer 3 (160 € × 184 / 365) abzüglich des Mehrbetrags von Zimmer 1, wie
      // die eine Verteilung (#202) jeden Mehrbetrag aus #204 mit dem Rest des Vermieters verrechnet.
      const empty = z3.end ? Math.round(16000 * 184 / 365) : 0
      assert.ok(Math.abs(s.landlord.totalCents - (empty - shareOf(s, 't-z1b'))) <= 1, `${s.landlord.totalCents}: ${context}`)
    }
  }
})

test('rooms.household-cost: nicht bei Entwässerung (Niederschlagswasser)', () => {
  const regen = item({ id: 'n', category: 'Niederschlagswasser', description: 'Niederschlagswasser', amountCents: 12000, key: 'area', participantUnitIds: ['z1', 'z2', 'z3'] })
  const s = settle(wgHouse(80, { costItems: [regen] }))
  assert.ok(!codes(s).includes('rooms.household-cost'), codes(s).join())
})

// ---------- Nachtrag zu #573: Warmwasserzähler im Zimmer, beheizte Fläche der Wohnung ----------

test('Zimmer mit eigenem Warmwasserzähler neben dem Kaltwasserzähler der Wohnung: nicht gemischt, Zimmer zahlt Teil der Wohnung plus eigenes Warmwasser', () => {
  // Kaltwasser- und Warmwasserzähler messen getrennte Leitungen (wie bei jeder Wohnung mit beiden Zählern, `measures`):
  // 50 m³ A, 100 m³ kalt in der WG, 10 m³ warm in Zimmer 1, zusammen 160 m³ für 600 €.
  const s = settle(waterHouse({
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg'), gauge('z1w', 'z1', 'warmwasser')],
    readings: [...used('zh', 160), ...used('za', 50), ...used('zw', 100), ...used('z1w', 10)],
  }))
  assert.ok(!codes(s).includes('meter.rest-mixed'), codes(s).join())
  // A 50/160, die WG 100/160 = 375 € nach Fläche 112,50/112,50/150, Zimmer 1 dazu 10/160 = 37,50 €.
  assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [18750, 15000, 11250, 15000])
  assert.equal(s.landlord.totalCents, 0)
  assert.ok(!codes(s).includes('meter.unit-without-meter'), codes(s).join())
})

test('Warmwasserzähler im Zimmer, Verteilung über den Bezugszähler (#98): ebenso nicht gemischt', () => {
  const s = settle(waterHouse({
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg'), gauge('z1w', 'z1', 'warmwasser')],
    readings: [...used('zh', 160), ...used('za', 50), ...used('zw', 100), ...used('z1w', 10)],
  }, [water({ meterRest: { referenceMeterId: null, behindMeterIds: ['za', 'zw', 'z1w'], key: 'area', unitIds: null, subMeters: [] } })]))
  assert.ok(!codes(s).includes('meter.rest-mixed'), codes(s).join())
  assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [18750, 15000, 11250, 15000])
  assert.equal(s.landlord.totalCents, 0)
})

test('Beheizte Fläche in der Liste der Anlage nur für die Wohnung: geht nach dem Verhältnis der Zimmerflächen auf die Zimmer', () => {
  const s = computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', 40, { parentUnitId: 'c' })],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('R1', 'r1', '2020-01-01', null), selfTenancy('R2', 'r2', '2020-01-01', null)],
    meters: selfMeters().map((m) => (m.unitId === 'c' ? { ...m, unitId: 'r1' } : m)).concat([selfMeter('wz-r2', 'r2', 'Wärme R2', 'waerme'), selfMeter('xw-r2', 'r2', 'Warmwasser R2', 'warmwasser')]),
    readings: selfReadings().filter((r) => r.date !== '2025-09-30').concat([selfReading('wz-r2', '2024-12-31', 0), selfReading('wz-r2', '2025-12-31', 3000), selfReading('xw-r2', '2024-12-31', 0), selfReading('xw-r2', '2025-12-31', 5)]),
    plant: { areaBasisHeat: 'heatedArea', units: [{ unitId: 'a', heatedAreaM2: 50, volumeM3: null }, { unitId: 'b', heatedAreaM2: 70, volumeM3: null }, { unitId: 'c', heatedAreaM2: 75, volumeM3: null }] },
  }))
  assert.ok(!s.notices.some((n) => n.level === 'error'), s.notices.filter((n) => n.level === 'error').map((n) => n.text).join('\n'))
  const steps = (id: string) => (statementOf(s, id).rows.find((r) => r.costItemId === 'wz')?.steps ?? assert.fail(`keine Zeile wz bei ${id}`)).map((x) => `${x.label}: ${x.value}`).join('\n')
  // 75 m² der Wohnung C nach 20 : 40 eingetragener Zimmerfläche: 25 und 50 m², zusammen 195 m².
  assert.match(steps('R1'), /Grundkosten Heizung: 25 von 195 m²/)
  assert.match(steps('R2'), /Grundkosten Heizung: 50 von 195 m²/)
  assert.match(steps('A'), /Grundkosten Heizung: 50 von 195 m²/)
})

test('Umbauter Raum nur für die Wohnung: ebenso nach dem Verhältnis der Zimmerflächen, ein eigener Eintrag des Zimmers geht vor', () => {
  const s = computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', 40, { parentUnitId: 'c' })],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('R1', 'r1', '2020-01-01', null), selfTenancy('R2', 'r2', '2020-01-01', null)],
    meters: selfMeters().map((m) => (m.unitId === 'c' ? { ...m, unitId: 'r1' } : m)).concat([selfMeter('wz-r2', 'r2', 'Wärme R2', 'waerme'), selfMeter('xw-r2', 'r2', 'Warmwasser R2', 'warmwasser')]),
    readings: selfReadings().filter((r) => r.date !== '2025-09-30').concat([selfReading('wz-r2', '2024-12-31', 0), selfReading('wz-r2', '2025-12-31', 3000), selfReading('xw-r2', '2024-12-31', 0), selfReading('xw-r2', '2025-12-31', 5)]),
    plant: { areaBasisHeat: 'volume', units: [{ unitId: 'a', heatedAreaM2: null, volumeM3: 150 }, { unitId: 'b', heatedAreaM2: null, volumeM3: 200 }, { unitId: 'c', heatedAreaM2: null, volumeM3: 240 }, { unitId: 'r2', heatedAreaM2: null, volumeM3: 100 }] },
  }))
  assert.ok(!s.notices.some((n) => n.level === 'error'), s.notices.filter((n) => n.level === 'error').map((n) => n.text).join('\n'))
  const steps = (id: string) => (statementOf(s, id).rows.find((r) => r.costItemId === 'wz')?.steps ?? assert.fail(`keine Zeile wz bei ${id}`)).map((x) => `${x.label}: ${x.value}`).join('\n')
  // R1 ohne eigenen Eintrag: 240 m³ × 20/60 = 80 m³; R2 mit eigenem Eintrag 100 m³. Zusammen 150 + 200 + 80 + 100 = 530.
  assert.match(steps('R1'), /Grundkosten Heizung: 80 von 530 m³/)
  assert.match(steps('R2'), /Grundkosten Heizung: 100 von 530 m³/)
})

test('Selbstgenutztes Zimmer mit Warmwasserzähler: Teil der Wohnung und eigenes Warmwasser sind Eigenanteil, auf beiden Wegen', () => {
  const units = [
    unit('a', { name: 'A', areaM2: 60 }),
    unit('wg', { name: 'WG', areaM2: 80, participates: false }),
    unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg', participates: false, selfUsed: true, selfPersons: 1 }),
    unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
    unit('z3', { name: 'Zimmer 3', areaM2: 16, parentUnitId: 'wg' }),
  ]
  const over = {
    units, tenancies: [tenancy('t-a', 'a'), tenancy('t-z2', 'z2'), tenancy('t-z3', 'z3')],
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg'), gauge('z1w', 'z1', 'warmwasser')],
    readings: [...used('zh', 160), ...used('za', 50), ...used('zw', 100), ...used('z1w', 10)],
  }
  for (const it of [water(), water({ meterRest: { referenceMeterId: null, behindMeterIds: ['za', 'zw', 'z1w'], key: 'area', unitIds: null, subMeters: [] } })]) {
    const s = settle(waterHouse(over, [it]))
    assert.deepEqual(shares(s, ['t-a', 't-z2', 't-z3']), [18750, 11250, 15000], it.meterRest ? 'Bezugszähler' : 'ohne')
    assert.equal(s.selfUsedShareCents, 15000, it.meterRest ? 'Bezugszähler' : 'ohne')
    assert.equal(s.landlord.totalCents, 15000)
  }
})

// ---------- Integrationsdurchsicht #573 mit #98: Rest am Bezugszähler und WG-Zimmer ----------

const restAt = (key: 'meter' | 'standard' | 'selfUse', subMeters: NonNullable<SnapshotCostItem['meterRest']>['subMeters'] = []) =>
  ({ meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters } })

test('Rest nach Verbrauch mit Warmwasserzähler im Zimmer: genau 100 % verteilt, wie ohne Angabe und wie zwei Wohnungen 70/50', () => {
  // WG mit zwei Zimmern je 12 m², Kaltwasser der Wohnung 100, Warmwasser in Zimmer 1 20, Hauptzähler 150, 1.500 €.
  // Zimmer 1 verbraucht 50 + 20 = 70, Zimmer 2 50; der Rest 30 geht im Verhältnis 70 : 50.
  const src = (it: SnapshotCostItem) => source({
    units: [
      unit('wg', { name: 'WG', areaM2: 80, participates: false }),
      unit('z1', { name: 'Zimmer 1', areaM2: 12, parentUnitId: 'wg' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 12, parentUnitId: 'wg' }),
    ],
    tenancies: [tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')],
    meters: [gauge('zh', null), gauge('zw', 'wg'), gauge('z1w', 'z1', 'warmwasser')],
    readings: [...used('zh', 150), ...used('zw', 100), ...used('z1w', 20)],
    costItems: [it],
  })
  for (const key of ['meter', 'standard', null] as const) {
    const s = settle(src(water({ amountCents: 150000, ...(key ? restAt(key) : {}) })))
    assert.deepEqual(shares(s, ['t-z1', 't-z2']), [87500, 62500], `Rest ${key ?? 'ohne Angabe'}`)
    assert.equal(s.landlord.totalCents, 0, `Rest ${key ?? 'ohne Angabe'}: ${JSON.stringify(s.landlord.rows)}`)
  }
})

test('Rest nach Verbrauch mit Warmwasserzählern in allen Zimmern und einer Wohnung daneben: wie ohne Angabe', () => {
  // A 50, WG 100 (Zimmer 12/12/16 m²), Warmwasser je Zimmer 10, Hauptzähler 200, 2.000 €: Rest 20 nach Verbrauch.
  const over = {
    meters: [gauge('zh', null), gauge('za', 'a'), gauge('zw', 'wg'), gauge('w1', 'z1', 'warmwasser'), gauge('w2', 'z2', 'warmwasser'), gauge('w3', 'z3', 'warmwasser')],
    readings: [...used('zh', 200), ...used('za', 50), ...used('zw', 100), ...used('w1', 10), ...used('w2', 10), ...used('w3', 10)],
  }
  for (const key of ['meter', 'standard', null] as const) {
    const s = settle(waterHouse(over, [water({ amountCents: 200000, ...(key ? restAt(key) : {}) })]))
    assert.deepEqual(shares(s, ['t-a', ...ROOMS]), [55556, 44444, 44444, 55556], `Rest ${key ?? 'ohne Angabe'}`)
    assert.equal(s.landlord.totalCents, 0, `Rest ${key ?? 'ohne Angabe'}: ${JSON.stringify(s.landlord.rows)}`)
  }
})

test("Rest als Eigenanteil ('selfUse', 'standard') bei einer über den Wohnungszähler gemessenen WG: der Eigenanteil bleibt", () => {
  // E 60 m² selbstgenutzt ohne Zähler, WG mit zwei Zimmern und Kaltwasserzähler 100, Hauptzähler 140, Garten (Teil des Hauses) 10.
  const src = (it: SnapshotCostItem, rooms: boolean) => source({
    units: [
      unit('e', { name: 'E', areaM2: 60, participates: false, selfUsed: true, selfPersons: 1 }),
      ...(rooms
        ? [unit('wg', { name: 'WG', areaM2: 80, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'wg' }), unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'wg' })]
        : [unit('wg', { name: 'WG', areaM2: 80 })]),
    ],
    tenancies: rooms ? [tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')] : [tenancy('t-wg', 'wg')],
    meters: [gauge('zh', null), gauge('zw', 'wg'), { ...gauge('garten', null), scope: 'common' }],
    readings: [...used('zh', 140), ...used('zw', 100), ...used('garten', 10)],
    costItems: [it],
  })
  for (const rooms of [true, false]) {
    const label = rooms ? 'mit Zimmern' : 'Gegenprobe ohne Zimmer'
    // Ohne Zwischenzähler: der ganze Rest 40 ist der Verbrauch von E.
    const own = settle(src(water({ amountCents: 140000, ...restAt('selfUse') }), rooms))
    assert.equal(own.selfUsedShareCents, 40000, `selfUse ${label}`)
    assert.equal(landlordPart(own, 'selfUse'), 40000, `selfUse ${label}`)
    assert.equal(landlordPart(own, 'mainMeterRest'), 0, `selfUse ${label}`)
    // Garten an den Vermieter, wie die Oberfläche es als 'standard' speichert: Rest 30 Eigenanteil, Garten 10 abziehbar.
    const standard = settle(src(water({ amountCents: 140000, ...restAt('standard', [{ meterId: 'garten', target: 'landlord' }]) }), rooms))
    assert.equal(standard.selfUsedShareCents, 30000, `standard ${label}`)
    assert.equal(landlordPart(standard, 'selfUse'), 30000, `standard ${label}`)
    assert.equal(landlordPart(standard, 'mainMeterRest'), 10000, `standard ${label}`)
  }
})

// Leeres Zimmer neben dem eigenen Zimmer ohne Personenzahl (#1450): Wasser 1.000 € für 10 m³, Wohnung A 8 m³ (800 €), Wohnung W 2 m³
// (200 €), nach Personen auf ihre Zimmer geteilt.
const ownRoomHouse = (own: Partial<SnapshotUnit>, tenants: SnapshotTenancy[], over: Partial<SnapshotCostItem> = {}, main?: number) => settle(source({
  units: [unit('a', { name: 'A' }), unit('w', { name: 'W', areaM2: 40, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'w' }),
    unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true, ...own })],
  tenancies: [tenancy('t-a', 'a'), ...tenants],
  meters: [gauge('za', 'a'), gauge('zw', 'w'), ...(main === undefined ? [] : [gauge('hz', null)])],
  readings: [...used('za', 8), ...used('zw', 2), ...(main === undefined ? [] : used('hz', main))],
  costItems: [water({ amountCents: 100000, roomSplit: 'persons', ...over })],
}))
const reasonsOf = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))

test('Zähler nach Personen auf Zimmer: Neben dem eigenen Zimmer ohne Personenzahl gilt der Leerstand der übrigen als Eigenanteil (#1450)', () => {
  // Zimmer 1 steht das ganze Jahr leer (eine Person): mit eingetragener Person je 100 €, ohne Angabe 200 € Eigenanteil (bisher Leerstand).
  assert.deepEqual(reasonsOf(ownRoomHouse({ selfPersons: 1 }, [])), { selfUse: 10000, vacancy: 10000 })
  const none = ownRoomHouse({}, [])
  assert.deepEqual([shareOf(none, 't-a'), reasonsOf(none), none.selfUsedShareCents], [80000, { selfUse: 20000 }, 20000])
  // Ein Hinweis mit Ursache, Betrag und Abhilfe, nicht zwei (#1472).
  const hints = none.notices.filter((n) => n.code === 'basis.self-no-persons').map((n) => n.text)
  assert.equal(hints.length, 1)
  assert.match(hints[0] ?? '', /Für Zimmer 2 .*ist keine Personenzahl hinterlegt.*200,00 € .*in der Anlage V privat.*Tragen Sie bei dem Zimmer die „Personen im eigenen Haushalt“/s)
  // Eine eingetragene 0 ist eine Angabe.
  assert.deepEqual(reasonsOf(ownRoomHouse({ selfPersons: 0 }, [])), { vacancy: 20000 })
  // Zimmer 1 bis 30.06. vermietet (181 Tage), dann leer (184): 200 × 184/365 = 100,82 €. Der Mieter zahlt unverändert 99,18 €.
  const half = [tenancy('t-z1', 'z1', { end: '2025-06-30' })]
  const partly = ownRoomHouse({}, half)
  assert.deepEqual([shareOf(partly, 't-z1'), reasonsOf(partly)], [9918, { selfUse: 10082 }])
  // Zimmer 2 nur bis 30.06. selbst genutzt, danach leer; Zimmer 1 steht immer leer: 181 von 549 Personentagen neben der Eigennutzung.
  const leaves = { usageChanges: [{ from: '2025-07-01', usage: 'vermietet' as const }] }
  assert.deepEqual(reasonsOf(ownRoomHouse(leaves, [])), { selfUse: 6594, vacancy: 13406 })
  // Trägt auch der Mieter von Zimmer 1 keine Personen, gibt es keinen Maßstab: der ganze Teil der Wohnung ist Eigenanteil, bei
  // Eigennutzung bis 30.06. und einem Mieter ohne Personen danach 200 × 181/365 = 99,18 €.
  const zero = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}) => tenancy(id, unitId, { persons: 0, personHistory: [], ...over })
  const nobody = ownRoomHouse({}, [zero('t-z1', 'z1')])
  assert.deepEqual([shareOf(nobody, 't-a'), shareOf(nobody, 't-z1'), reasonsOf(nobody)], [80000, 0, { selfUse: 20000 }])
  assert.deepEqual(reasonsOf(ownRoomHouse(leaves, [zero('t-z1', 'z1'), zero('t-z2', 'z2', { start: '2025-07-01' })])), { selfUse: 9918, outsideUnit: 10082 })
  // Hauptzähler 12,5 m³, der Rest geht nach den Zählern: Jeder m³ kostet 80 € und bekommt ein Viertel dazu, also dieselben Beträge.
  for (const key of ['meter', 'standard'] as const) {
    const s = ownRoomHouse({}, half, { meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } }, 12.5)
    assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-z1'), reasonsOf(s)], [80000, 9918, { selfUse: 10082 }], key)
  }
})

test('Eigene Rechnung über Zufallsbestände: Leerstand neben dem eigenen Zimmer ohne Personenzahl, Tag für Tag (#1450)', () => {
  const rnd = makeRng(1450)
  const days = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10))
  const dayAt = () => days[Math.floor(rnd() * 365)] ?? '2025-07-01'
  let moved = 0
  for (let i = 0; i < 300; i++) {
    const rooms = Array.from({ length: 2 + Math.floor(rnd() * 3) }, (_, k) => {
      const kind = k === 0 ? 'own' : rnd() < 0.3 ? 'own' : 'let'
      const [change, from, to] = [rnd() < 0.4 ? dayAt() : null, dayAt(), dayAt()]
      return { id: `z${k}`, kind, change, persons: 1 + Math.floor(rnd() * 3), selfPersons: rnd() < 0.6 ? undefined : Math.floor(rnd() * 3), stay: rnd() < 0.7 ? [from < to ? from : to, from < to ? to : from] as const : null }
    })
    const snapshot = snapshotOf(source({
      units: [unit('a'), unit('w', { areaM2: 80, participates: false }), ...rooms.map((r) => unit(r.id, { areaM2: 20, parentUnitId: 'w',
        ...(r.kind === 'own' ? { participates: false, selfUsed: true, ...(r.selfPersons === undefined ? {} : { selfPersons: r.selfPersons }), ...(r.change ? { usageChanges: [{ from: r.change, usage: 'vermietet' as const }] } : {}) } : {}) }))],
      tenancies: [tenancy('t-a', 'a'), ...rooms.flatMap((r) => (r.kind === 'let' && r.stay ? [tenancy(`t-${r.id}`, r.id, { persons: r.persons, personHistory: [], start: r.stay[0], end: r.stay[1] })] : []))],
      meters: [gauge('za', 'a'), gauge('zw', 'w')], readings: [...used('za', 5), ...used('zw', 5)], costItems: [water({ amountCents: 100000, roomSplit: 'persons' })],
    }), 2025)
    let [all, own, vacant, whole] = [0, 0, 0, 0]
    for (const d of days) {
      const isOwn = (r: (typeof rooms)[number]) => r.kind === 'own' && (r.change === null || d < r.change)
      const missing = rooms.some((r) => isOwn(r) && r.selfPersons === undefined)
      if (missing) whole++
      for (const r of rooms) {
        const lives = r.kind === 'let' && r.stay !== null && r.stay[0] <= d && d <= r.stay[1]
        const w = isOwn(r) ? r.selfPersons ?? 0 : lives ? r.persons : 1
        all += w
        if (isOwn(r)) own += w
        else if (!lives) { if (missing) { own += w; moved++ } else vacant += w }
      }
    }
    const s = computeSettlement(snapshot)
    const got = reasonsOf(s)
    const want = all > 0 ? { own: (50000 * own) / all, vacant: (50000 * vacant) / all } : { own: (50000 * whole) / 365, vacant: 0 }
    assert.ok(Math.abs((got.selfUse ?? 0) - want.own) <= 1.01 && Math.abs((got.vacancy ?? 0) - want.vacant) <= 1.01, `Fall ${i}: ${JSON.stringify(got)}, von Hand ${JSON.stringify(want)}`)
    assert.equal(s.selfUsedShareCents, got.selfUse ?? 0)
  }
  assert.ok(moved > 5000, `nur ${moved} leere Tage neben einem eigenen Zimmer ohne Angabe`)
})

// #1416: Fehlt beim selbst genutzten Zimmer die Personenzahl, hat es beim Teilen des Zählers nach Personen keinen Personentag,
// und die Mieter der übrigen Zimmer tragen seinen Verbrauch mit. Die Beträge bleiben, die Abrechnung sagt es.
test('Zähler nach Personen auf Zimmer: Fehlt beim selbst genutzten Zimmer die Personenzahl, meldet die Abrechnung es (#1416)', () => {
  // Wasser 1.000 € nach Verbrauch, Wohnung A 8 m³ (800 €), Wohnung W 2 m³ (200 €). In W ist Zimmer 1 an eine Person vermietet,
  // Zimmer 2 selbst genutzt.
  const run = (selfPersons: number | undefined, roomSplit: 'persons' | 'area' = 'persons') => settle(source({
    units: [unit('a', { name: 'A' }), unit('w', { name: 'W', areaM2: 40, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'w' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true, ...(selfPersons === undefined ? {} : { selfPersons }) })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1')],
    meters: [gauge('za', 'a'), gauge('zw', 'w')],
    readings: [...used('za', 8), ...used('zw', 2)],
    costItems: [water({ amountCents: 100000, roomSplit })],
  }))
  const hint = (s: ComputedSettlement) => s.notices.filter((n) => n.code === 'basis.self-no-persons')
  // Ohne Angabe und mit ausdrücklicher 0: Zimmer 1 trägt die ganzen 200 €, kein Eigenanteil. Der Hinweis nennt das Zimmer, die
  // Wohnung und die Folge und hängt am Zimmer (daran liest das Cockpit den Punkt „Verteilbasis“).
  for (const none of [undefined, 0]) {
    const s = run(none)
    assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-z1'), s.selfUsedShareCents], [80000, 20000, 0], String(none))
    assert.equal(hint(s).length, 1, String(none))
    assert.deepEqual(hint(s)[0]?.subject, { kind: 'unit', id: 'z2' })
    assert.match(hint(s)[0]?.text ?? '', /Zimmer 2/)
    assert.match(hint(s)[0]?.text ?? '', /Wohnung W/)
    assert.match(hint(s)[0]?.text ?? '', /nach Personen/)
    assert.doesNotMatch(hint(s)[0]?.text ?? '', /Zimmer Zimmer|in der Wohnung W in der Wohnung W/)
    assert.match(hint(s)[0]?.text ?? '', /tr(ä|a)g(t|en) .* mit/)
  }
  // Gegenprobe: mit einer eingetragenen Person je die Hälfte, kein Hinweis.
  const one = run(1)
  assert.deepEqual([shareOf(one, 't-z1'), one.selfUsedShareCents, hint(one).length], [10000, 10000, 0])
  // Nach Fläche geteilt zählt die Personenzahl nicht: kein Hinweis.
  assert.equal(hint(run(undefined, 'area')).length, 0)
  // Beide Wege zugleich: Dieselben Zimmer nehmen auch an einer Position nach Personen teil (Müll 300 €). Dann meldet schon der
  // Personenschlüssel das Zimmer; es bleibt bei dem einen Hinweis je Zimmer, kein zweiter für den Zähler. Müll: A und Zimmer 1
  // je eine Person das ganze Jahr, Zimmer 2 ohne Personen: je 150 €. Wasser wie oben.
  const both = settle(source({
    units: [unit('a', { name: 'A' }), unit('w', { name: 'W', areaM2: 40, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'w' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1')],
    meters: [gauge('za', 'a'), gauge('zw', 'w')],
    readings: [...used('za', 8), ...used('zw', 2)],
    costItems: [water({ amountCents: 100000, roomSplit: 'persons' }), item({ id: 'm', category: 'Müllbeseitigung', description: 'Müll', amountCents: 30000, key: 'persons' })],
  }))
  assert.deepEqual([shareOf(both, 't-a'), shareOf(both, 't-z1'), both.selfUsedShareCents], [80000 + 15000, 20000 + 15000, 0])
  assert.equal(hint(both).length, 1)
  assert.deepEqual(hint(both)[0]?.subject, { kind: 'unit', id: 'z2' })
  assert.match(hint(both)[0]?.text ?? '', /Personenschlüssel verteilt nur auf die Mieter/)
  // Gilt die Position nach Personen nur für A, meldet der Personenschlüssel das Zimmer nicht, das Teilen des Zählers schon.
  const apart = settle(source({
    units: [unit('a', { name: 'A' }), unit('w', { name: 'W', areaM2: 40, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'w' }),
      unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1')],
    meters: [gauge('za', 'a'), gauge('zw', 'w')],
    readings: [...used('za', 8), ...used('zw', 2)],
    costItems: [water({ amountCents: 100000, roomSplit: 'persons' }), item({ id: 'm', category: 'Müllbeseitigung', description: 'Müll', amountCents: 30000, key: 'persons', participantUnitIds: ['a'] })],
  }))
  assert.equal(hint(apart).length, 1)
  assert.match(hint(apart)[0]?.text ?? '', /Zähler der Wohnung W wird nach Personen auf die Zimmer geteilt/)
  // Der Satz nennt das Zimmer einmal bei seinem Namen (der die Wohnung schon enthält).
  assert.match(hint(apart)[0]?.text ?? '', /„Wasser“: Für Zimmer 2 in der Wohnung W \(selbst genutzt\) ist keine Personenzahl hinterlegt\. Der Zähler der Wohnung W wird nach Personen/)
  // Zwei Positionen teilen den Zähler nach Personen (Wasser und Abwasser): ein Hinweis je Zimmer, nicht je Position.
  const rooms = [unit('a', { name: 'A' }), unit('w', { name: 'W', areaM2: 40, participates: false }), unit('z1', { name: 'Zimmer 1', areaM2: 20, parentUnitId: 'w' }),
    unit('z2', { name: 'Zimmer 2', areaM2: 20, parentUnitId: 'w', participates: false, selfUsed: true })]
  const base = { units: rooms, tenancies: [tenancy('t-a', 'a'), tenancy('t-z1', 'z1')], meters: [gauge('za', 'a'), gauge('zw', 'w')], readings: [...used('za', 8), ...used('zw', 2)] }
  const twice = settle(source({ ...base, costItems: [water({ amountCents: 100000, roomSplit: 'persons' }), water({ id: 'w2', description: 'Abwasser', amountCents: 50000, roomSplit: 'persons' })] }))
  assert.equal(hint(twice).length, 1)
  // Nimmt das selbst genutzte Zimmer an der Position nicht teil (Teilnehmer: A und Zimmer 1), teilt die Position seinen Teil
  // nicht nach seinen Personen: Er steht als „außerhalb“ beim Vermieter, und der Hinweis entfällt. Zimmer 1 trägt 200,00 €,
  // weil nur es Personentage hat.
  const outside = settle(source({ ...base, costItems: [water({ amountCents: 100000, roomSplit: 'persons', participantUnitIds: ['a', 'z1'] })] }))
  assert.equal(hint(outside).length, 0)
})

// ---------- Zimmer mit 0 m² am Zähler der Wohnung (#1615) ----------

// Wasser 1.200 €, der Zähler der Wohnung WG misst alles. `areas`: die eingetragenen Zimmerflächen.
const waterWg = (areas: readonly number[], rooms: Record<string, Partial<SnapshotUnit>> = {}, over: Partial<SnapshotCostItem> = {}, extra: Partial<SnapshotSource> = {}): SnapshotSource => {
  const ids = areas.map((_, i) => `z${i + 1}`)
  return source({
    units: [unit('wg', { name: 'WG', areaM2: 80, participates: false }), ...ids.map((id, i) => unit(id, { name: `Zimmer ${i + 1}`, areaM2: areas[i] ?? 0, parentUnitId: 'wg', ...rooms[id] }))],
    tenancies: ids.filter((id) => rooms[id]?.participates !== false).map((id) => tenancy(`t-${id}`, id)),
    costItems: [item({ id: 'wasser', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 120000, key: 'meter', meterType: 'kaltwasser', ...over })],
    meters: [{ id: 'zw', unitId: 'wg', type: 'kaltwasser', name: 'zw', unit: 'm³' }],
    readings: [{ meterId: 'zw', date: '2024-12-31', value: 0 }, { meterId: 'zw', date: '2025-12-31', value: 100 }],
    ...extra,
  })
}
const SELF: Partial<SnapshotUnit> = { participates: false, selfUsed: true, selfPersons: 1 }
const AWAY: Partial<SnapshotUnit> = { participates: false }
const zeroNotices = (s: ComputedSettlement) => s.notices.filter((n) => n.code === 'rooms.zero-area')

test('#1615: Ein bewohntes Zimmer mit 0 m² zählt am Zähler der Wohnung mit der durchschnittlichen Fläche der übrigen, mit Hinweis', () => {
  // Zwei Zimmer, 20 m² und 0: der Durchschnitt der übrigen ist 20, also je die Hälfte von 1.200 €. Vorher trug Zimmer 1 alles.
  const two = computeSettlement(snapshotOf(waterWg([20, 0]), 2025))
  assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(two, id)), [60000, 60000])
  // 20, 10 und 0: Durchschnitt 15, zusammen 45. 1.200 × 20/45 = 533,33 €, × 10/45 = 266,67 €, × 15/45 = 400 €.
  const three = computeSettlement(snapshotOf(waterWg([20, 10, 0]), 2025))
  assert.deepEqual(['t-z1', 't-z2', 't-z3'].map((id) => shareOf(three, id)), [53333, 26667, 40000])
  const [n, ...more] = zeroNotices(three)
  assert.ok(n !== undefined && more.length === 0)
  assert.equal(n.level, 'warning')
  assert.deepEqual(n.subject, { kind: 'unit', id: 'z3' })
  assert.match(n.text, /Zimmer 3 in der Wohnung WG/)
  assert.match(n.text, /mit 15 m², der durchschnittlichen Fläche der übrigen beteiligten Zimmer/)
  assert.match(n.text, /Tragen Sie in den Stammdaten die Zimmerfläche ein/)
  // Auch die Zeile sagt es, beim Zimmer selbst und bei den übrigen.
  const text = (id: string): string => statementOf(three, id).rows.map((r) => r.basisText).join()
  assert.match(text('t-z3'), /geschätzt/)
  assert.match(text('t-z1'), /geschätzt/)
  // Selbst genutzt oder leer: Der Teil des Zimmers steht beim Vermieter, der Mieter zahlt nur seine Hälfte.
  for (const [over, reason] of [[SELF, 'selfUse'], [{}, 'vacancy']] as const) {
    const src = waterWg([20, 0], { z2: over })
    const s = computeSettlement(snapshotOf({ ...src, tenancies: src.tenancies.filter((t) => t.id === 't-z1') }, 2025))
    assert.equal(shareOf(s, 't-z1'), 60000, reason)
    assert.equal(s.landlord.rows[0]?.landlordParts?.find((x) => x.reason === reason)?.cents, 60000, reason)
    assert.equal(zeroNotices(s).length, 1)
  }
  // Zwei Positionen nach demselben Zähler: ein Hinweis.
  const src = waterWg([20, 0])
  const both = computeSettlement(snapshotOf({ ...src, costItems: [...src.costItems, ...src.costItems.map((c) => ({ ...c, id: 'abwasser', description: 'Abwasser' }))] }, 2025))
  assert.equal(zeroNotices(both).length, 1)
})

test('#1615: Ohne Schätzung bleibt es bei allen Zimmern ohne Fläche, nach Personen und beim nicht beteiligten Zimmer', () => {
  // Alle 0: zu gleichen Teilen, wie bisher. Nach Personen zählt die Fläche nicht.
  for (const s of [computeSettlement(snapshotOf(waterWg([0, 0]), 2025)), computeSettlement(snapshotOf(waterWg([20, 0], {}, { roomSplit: 'persons' }), 2025))]) {
    assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(s, id)), [60000, 60000])
    assert.equal(zeroNotices(s).length, 0)
  }
  // Ein Abstellraum, das ganze Jahr „nicht beteiligt“ und ohne Mietverhältnis: Seine 0 ist eine Angabe; das sagt eine Auskunft.
  const shed = computeSettlement(snapshotOf(waterWg([20, 0], { z2: AWAY }), 2025))
  assert.equal(shareOf(shed, 't-z1'), 120000)
  assert.equal(zeroNotices(shed).length, 0)
  const told = shed.notices.find((n) => n.code === 'rooms.zero-area-outside') ?? assert.fail('kein Hinweis')
  assert.equal(told.level, 'hint')
  assert.match(told.text, /Zimmer 2 in der Wohnung WG/)
  // Nur einen Teil des Jahres nicht beteiligt (ab 01.07.): bewohnt, also geschätzt. z2 trägt 181 von 365 Tagen der Hälfte, 297,53 €.
  const half = computeSettlement(snapshotOf(waterWg([20, 0], { z2: { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] } }), 2025))
  assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(half, id)), [60000, 29753])
})

test('#1615: Dieselbe Schätzung hinter dem Hauptzähler und in der getrennten Heizkostenabrechnung', () => {
  // Hauptzähler 120 m³, Wohnung A 20, WG 100 m³: 1.200 € sind 10 € je m³, die Zimmer je 500 €.
  const src = waterWg([20, 0], {}, { meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord', unitIds: null, subMeters: [] } })
  const behind = computeSettlement(snapshotOf({ ...src, units: [...src.units, unit('a', { name: 'A' })], tenancies: [...src.tenancies, tenancy('t-a', 'a')],
    meters: [...src.meters, { id: 'zh', unitId: null, type: 'kaltwasser', name: 'zh', unit: 'm³' }, { id: 'za', unitId: 'a', type: 'kaltwasser', name: 'za', unit: 'm³' }],
    readings: [...src.readings, ...[['zh', 120], ['za', 20]].flatMap(([m, v]) => [{ meterId: String(m), date: '2024-12-31', value: 0 }, { meterId: String(m), date: '2025-12-31', value: Number(v) }])] }, 2025))
  assert.deepEqual(['t-a', 't-z1', 't-z2'].map((id) => shareOf(behind, id)), [20000, 50000, 50000])
  assert.equal(zeroNotices(behind).length, 1)
  const plant = { id: 'hp', propertyId: 'h', name: 'Heizung', method: 'manual', source: 'building', energy: 'gas', units: null, separateSpans: [], separateSettlement: true } as unknown as NonNullable<Snapshot['heatingPlants']>[number]
  for (const kind of ['heatingPart', 'heating'] as const) {
    const s = computeSettlement({ ...snapshotOf(waterWg([20, 0], {}, { category: 'Heizung und Warmwasser', heatingPlantId: 'hp' }), 2025), heatingPlants: [plant], scope: { kind, plant } })
    assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(s, id)), [60000, 60000], kind)
    assert.equal(zeroNotices(s).length, 1, kind)
  }
})

test('#1615: Die Anlage V rechnet mit derselben Schätzung und nennt sie, auch im Kaufjahr', () => {
  const src = waterWg([20, 0], { z2: SELF })
  const itemOf = (snap: Snapshot) => taxReport(snap).expenses.items[0] ?? assert.fail('Position fehlt')
  const whole = itemOf(snapshotOf(src, 2025))
  assert.deepEqual([whole.privateCents, whole.deductibleCents], [60000, 60000])
  assert.ok(whole.steps.some((x) => x.label === 'Hinweis' && /Zimmer 2 in der Wohnung WG.*Schätzung.*Fläche/.test(x.value)))
  // Gekauft am 01.07.: Die Hälfte jedes Tages ist privat, von den 1.200 € also wieder 600 €.
  const bought = itemOf({ ...snapshotOf(src, 2025), ownership: { from: '2025-07-01' } })
  assert.deepEqual([bought.privateCents, bought.deductibleCents], [60000, 60000])
  assert.ok(!itemOf(snapshotOf(waterWg([20, 10], { z2: SELF }), 2025)).steps.some((x) => /Schätzung/.test(x.value)))
  // Misst der Zähler der Wohnung nichts, teilt die Anlage V nach Fläche, mit derselben Schätzung (#1627; vorher 0 € privat).
  const unread = itemOf(snapshotOf(waterWg([20, 0], { z2: SELF }, {}, { readings: [] }), 2025))
  assert.deepEqual([unread.allocation, unread.privateCents], ['area', 60000])
  assert.ok(unread.steps.some((x) => /Schätzung/.test(x.value)))
})

// Haus mit Hauptzähler 120 m³ für 1.200 €, also 10 € je m³: Wohnung A 40 m³, WG 60 m³ (je Zimmer 30, 300 €), Rest 20 m³ (200 €).
const houseWg = (areaA: number, over: Partial<SnapshotCostItem>, rooms: Record<string, Partial<SnapshotUnit>> = {}, more: { areas?: readonly number[], meters?: readonly (readonly [string, string | null, number])[] } = {}): SnapshotSource => {
  const src = waterWg(more.areas ?? [20, 0], rooms, over)
  const meters = more.meters ?? [['zh', null, 120], ['za', 'a', 40], ['zw', 'wg', 60]]
  return { ...src, units: [...src.units, unit('a', { name: 'A', areaM2: areaA, ...rooms.a })], tenancies: [...src.tenancies, ...(rooms.a ? [] : [tenancy('t-a', 'a')])],
    meters: meters.map(([id, unitId]) => ({ id, unitId, type: 'kaltwasser' as const, name: id, unit: 'm³', ...(unitId === null && id !== 'zh' ? { scope: 'common' as const } : {}) })),
    readings: meters.flatMap(([meterId, , value]) => [{ meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value }]) }
}
const restBy = (key: MeterRest['key'], subMeters: MeterRest['subMeters'] = []): Partial<SnapshotCostItem> => ({ meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters } })
const taxItem = (snap: Snapshot) => taxReport(snap).expenses.items[0] ?? assert.fail('Position fehlt')
const guessSteps = (snap: Snapshot): string[] => taxItem(snap).steps.flatMap((x) => (/Schätzung/.test(x.value) ? [x.value] : []))

test('#1615: Auch der Rest des Hauptzählers und ein Zwischenzähler rechnen das Zimmer mit 0 m² mit dem Durchschnitt', () => {
  // Rest nach Fläche, A und WG je 80 m²: jedes Zimmer 40 von 160 m², 50 €; A 100 €. Nach Einheiten zählen A und WG je eine: dasselbe.
  for (const key of ['area', 'units'] as const) {
    const s = computeSettlement(snapshotOf(houseWg(80, restBy(key)), 2025))
    assert.deepEqual(['t-a', 't-z1', 't-z2'].map((id) => shareOf(s, id)), [50000, 35000, 35000], key)
    assert.equal(zeroNotices(s).length, 1, key)
  }
  // Zwischenzähler 12 m³ (120 €) nach Fläche nur auf die beiden Zimmer: je 60 €; der übrige Rest, 8 m³, bleibt beim Vermieter.
  const sub = houseWg(60, restBy('landlord', [{ meterId: 'zg', target: { key: 'area', unitIds: ['z1', 'z2'] } }]), {}, { meters: [['zh', null, 120], ['za', 'a', 40], ['zw', 'wg', 60], ['zg', null, 12]] })
  const s = computeSettlement(snapshotOf(sub, 2025))
  assert.deepEqual([...['t-a', 't-z1', 't-z2'].map((id) => shareOf(s, id)), s.landlord.totalCents], [40000, 36000, 36000, 8000])
  // Ohne Zähler an der WG geht nur der Rest von 80 m³ (800 €) nach Fläche; auch dann steht der Hinweis da. A 80 m² ohne Zähler, jedes Zimmer 40 m².
  const alone = computeSettlement(snapshotOf(houseWg(80, restBy('area'), {}, { meters: [['zh', null, 120]] }), 2025))
  assert.deepEqual(['t-a', 't-z1', 't-z2'].map((id) => shareOf(alone, id)), [60000, 30000, 30000])
  assert.equal(zeroNotices(alone).length, 1)
})

test('#1615: Der Rest des Hauptzählers in der Anlage V, wenn das Zimmer mit 0 m² selbst genutzt ist', () => {
  // 300 € vom Zähler der WG, dazu 40 von 160 m² am Rest von 200 €: 50 €. Beim Vermieter ist der Rest für die Steuer nach Fläche geteilt.
  for (const key of ['landlord', 'area', 'units'] as const) {
    const snap = snapshotOf(houseWg(80, restBy(key), { z2: SELF }), 2025)
    assert.deepEqual([taxItem(snap).privateCents, taxItem(snap).deductibleCents], [35000, 85000], key)
    assert.ok(guessSteps(snap).some((x) => /Zimmer 2 in der Wohnung WG.*Zähler der Wohnung.*Rest des Hauptzählers/.test(x)), `${key}: ${guessSteps(snap).join()}`)
  }
  // Ohne Zähler an A (80 m², selbst genutzt) und WG: 100 von 120 m³ sind ihr Verbrauch, geschätzt nach Fläche, 80 von 160 m²: 500 € privat.
  const src = houseWg(80, {}, { a: SELF }, { meters: [['zh', null, 120], ['zb', 'b', 20]] })
  const snap = snapshotOf({ ...src, units: [...src.units, unit('b', { name: 'B' })], tenancies: [...src.tenancies, tenancy('t-b', 'b')] }, 2025)
  assert.equal(computeSettlement(snap).landlord.rows[0]?.landlordParts?.find((x) => x.reason === 'selfUse')?.cents, 50000)
  assert.equal(taxItem(snap).privateCents, 50000)
})

test('#1615: Der Durchschnitt kommt nur aus beteiligten Zimmern, und ohne jede Fläche teilen nur sie', () => {
  // 20, 0 und ein Abstellraum mit 5 m²: Zimmer 2 zählt mit 20 m², nicht mit 12,5. 1.200 × 20/45 = 533,33 €; 133,33 € bleiben beim Vermieter.
  const shed = computeSettlement(snapshotOf(waterWg([20, 0, 5], { z3: AWAY }), 2025))
  assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(shed, id)), [53333, 53333])
  assert.match(zeroNotices(shed)[0]?.text ?? '', /mit 20 m²/)
  // Hat kein beteiligtes Zimmer eine Fläche, geht es zu gleichen Teilen nur auf sie, mit und ohne Fläche des Abstellraums und der Wohnung.
  for (const size of [0, 5]) for (const flat of [80, 0]) {
    const src = waterWg([0, 0, size], { z3: AWAY })
    const snap = snapshotOf({ ...src, units: src.units.map((u) => (u.id === 'wg' ? { ...u, areaM2: flat } : u)) }, 2025)
    const s = computeSettlement(snap)
    assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(s, id)), [60000, 60000], `${size}/${flat}`)
    // Der Abstellraum fällt nicht still heraus.
    assert.ok(s.notices.some((n) => n.code.startsWith('rooms.zero-area') && /Zimmer 3/.test(n.text)), `${size}/${flat}`)
    assert.equal(taxItem(snap).privateCents, 0)
  }
})

test('#1615: Rest nach Einheiten, alle Zimmer 0 m², eines nicht beteiligt: Der Raum trägt nichts vom Rest, und ein Hinweis sagt es', () => {
  // WG nach Personen geteilt: 600 €. Der unbeteiligte Raum ohne Fläche und ohne Bewohner ist keine leere Wohnung, gleich ob die anderen Zimmer eine Fläche haben
  // (#1627; vorher standen für ihn 200 € beim Vermieter, sobald alle 0 m² hatten): je 300 €. Vom Rest (200 €) trägt die WG als eine von
  // zwei Einheiten 100 €, nur auf die beiden beteiligten Zimmer, je 50 €: wie bei 20, 20 und 0 m², wo der Abstellraum auch nichts trägt.
  // Hat der Raum selbst 5 m², ist er nach Personen eine leere Wohnung: 200 € des Zählers beim Vermieter, der Rest bleibt bei den beteiligten.
  for (const [size, key] of [[0, 'units'], [5, 'units'], [0, 'area']] as const) {
    const s = computeSettlement(snapshotOf(houseWg(80, { ...restBy(key), roomSplit: 'persons' }, { z3: AWAY }, { areas: [0, 0, size] }), 2025))
    assert.deepEqual([...['t-a', 't-z1', 't-z2'].map((id) => shareOf(s, id)), s.landlord.totalCents], size > 0 ? [50000, 25000, 25000, 20000] : [50000, 35000, 35000, 0], `${size}/${key}`)
    const [n, ...more] = zeroNotices(s)
    assert.ok(n !== undefined && more.length === 0, `${size}/${key}`)
    assert.match(n.text, /zu gleichen Teilen auf die beteiligten Zimmer\. Zimmer 3 in der Wohnung WG ist nicht beteiligt und zählt dabei nicht mit\. Das gilt bei allen Kosten, die nach den Zimmerflächen geteilt werden\./)
  }
  // Wie mit 20, 20 und 0 m²; mit 20 m² ist der Raum eine leere Wohnung außerhalb und zählt mit einer Person.
  const at = (areas: readonly number[]) => computeSettlement(snapshotOf(houseWg(80, { ...restBy('landlord'), roomSplit: 'persons' }, { z3: AWAY }, { areas }), 2025))
  assert.deepEqual([[0, 0, 0], [20, 20, 0], [20, 20, 20]].map((x) => shareOf(at(x), 't-z1')), [30000, 30000, 20000])
})

test('#1615: Ist kein Zimmer beteiligt und keines hat eine Fläche, sagt kein Hinweis, sie zählten nicht mit', () => {
  const codes = (areas: readonly number[]): string[] => computeSettlement(snapshotOf(waterWg(areas, { z1: AWAY, z2: AWAY }), 2025)).notices.map((n) => n.code).filter((c) => c.startsWith('rooms.'))
  // Geteilt wird zu gleichen Teilen, je 600 € beim Vermieter; das sagt je Zimmer der andere Hinweis.
  assert.deepEqual(codes([0, 0]), ['rooms.outside-basis', 'rooms.outside-basis'])
  // Hat eines eine Fläche, trägt es alles, und das andere zählt wirklich nicht mit.
  assert.deepEqual(codes([20, 0]).sort(), ['rooms.outside-basis', 'rooms.zero-area-outside'])
})

test('#1615: Die Zeile nennt Flächen, die zusammen die Wohnung ergeben', () => {
  const textOf = (s: ComputedSettlement, id: string): string => statementOf(s, id).rows.map((r) => r.basisText).join()
  // Wie mit eingetragenen 20 m²: je Zimmer die Hälfte der 80 m².
  const two = computeSettlement(snapshotOf(waterWg([20, 0]), 2025))
  assert.match(textOf(two, 't-z1'), /Fläche: 40 von 80 m², davon 40 m² geschätzt für Zimmer 2/)
  assert.match(textOf(two, 't-z2'), /Fläche: 40 von 80 m², geschätzt/)
})

test('#1615: Der Satz der Anlage V steht nur, wo der Zähler der Wohnung wirklich geteilt ist', () => {
  // Nur ein Warmwasserzähler an der Wohnung zählt beim Kaltwasser mit: geteilt, also mit Satz.
  const warm = waterWg([20, 0], { z2: SELF }, {}, { meters: [{ id: 'zw', unitId: 'wg', type: 'warmwasser', name: 'zw', unit: 'm³' }] })
  assert.equal(taxItem(snapshotOf(warm, 2025)).privateCents, 60000)
  assert.equal(guessSteps(snapshotOf(warm, 2025)).length, 1)
  // Der Zähler der WG hängt nicht hinter dem Bezugszähler: Die Abrechnung verteilt die Position nicht (`meter.rest-mixed`), die Anlage V teilt
  // nach Fläche: Zimmer 2 zählt mit 40 von 160 m², 300 € privat (#1627; vorher 0 €). Der Satz steht deshalb auch hier, einmal.
  const apart = houseWg(80, { meterRest: { referenceMeterId: null, behindMeterIds: ['za'], key: 'persons', unitIds: null, subMeters: [] } }, { z2: SELF })
  assert.deepEqual([taxItem(snapshotOf(apart, 2025)).allocation, taxItem(snapshotOf(apart, 2025)).privateCents, guessSteps(snapshotOf(apart, 2025)).length], ['area', 30000, 1])
  // Ist das geschätzte Zimmer vermietet und nichts selbst genutzt, teilt die Fläche nichts: kein Satz.
  assert.deepEqual(guessSteps(snapshotOf(houseWg(80, { meterRest: { referenceMeterId: null, behindMeterIds: ['za'], key: 'persons', unitIds: null, subMeters: [] } }), 2025)), [])
})

test('#1615: Der Hinweis rät nicht zu „nicht beteiligt“, wo das Zimmer schon so steht, und gilt auch für eine Position nach Fläche daneben', () => {
  const src = waterWg([20, 0], { z2: AWAY })
  const s = computeSettlement(snapshotOf({ ...src, tenancies: [...src.tenancies, tenancy('t-z2', 'z2')] }, 2025))
  const text = zeroNotices(s)[0]?.text ?? assert.fail('kein Hinweis')
  assert.doesNotMatch(text, /wählen Sie/)
  assert.match(text, /steht dort auf „nicht beteiligt“, hat aber ein Mietverhältnis/)
  // Daneben Grundsteuer 100 € nach Fläche: Auch dort zählt es mit 20 m², Zimmer 1 trägt 50 € (#1627). Ein Hinweis für beides.
  const plain = waterWg([20, 0])
  const beside = computeSettlement(snapshotOf({ ...plain, costItems: [...plain.costItems, item({ id: 'steuer', amountCents: 10000 })] }, 2025))
  assert.deepEqual(['t-z1', 't-z2'].map((id) => shareOf(beside, id)), [65000, 65000])
  assert.equal(zeroNotices(beside).length, 1)
  assert.doesNotMatch(zeroNotices(beside)[0]?.text ?? '', /weiter mit 0 m²/)
})

test('Invariante (#1615): 0 m² rechnet in Abrechnung und Anlage V wie der von Hand eingetragene Durchschnitt der übrigen beteiligten Zimmer', () => {
  const rng = makeRng(1615)
  const int = (from: number, to: number): number => from + Math.floor(rng() * (to - from + 1))
  const rests: (Partial<SnapshotCostItem> | null)[] = [null, null, restBy('area'), restBy('units'), restBy('landlord'), restBy('selfUse'), restBy('persons'), restBy('landlord', [{ meterId: 'zg', target: { key: 'area', unitIds: ['z1', 'z2', 'z3'] } }])]
  let compared = 0
  for (let i = 0; i < 400; i++) {
    // Zwei bis vier Zimmer mit Fläche, das letzte ohne; z1 mitunter ein unbeteiligter Raum, der den Durchschnitt nicht ändert.
    const known = int(2, 4)
    const areas = Array.from({ length: known }, () => int(8, 30))
    const last = `z${known + 1}`
    const over: Record<string, Partial<SnapshotUnit>> = { [last]: [{}, SELF, { usageChanges: [{ from: `2025-0${int(2, 9)}-01`, usage: 'ausgenommen' as const }] }][int(0, 2)] ?? {}, z1: rng() < 0.3 ? SELF : rng() < 0.3 ? AWAY : {} }
    const taking = over.z1 === AWAY ? areas.slice(1) : areas
    const average = taking.reduce((a, x) => a + x, 0) / taking.length
    const [rest, areaA, seen] = [rests[i % rests.length] ?? null, int(30, 90), rng()]
    if (seen < 0.2) over.a = SELF
    const meters: [string, string | null, number][] = [['zh', null, 150], ...(seen < 0.4 ? [] : [['za', 'a', 40] as [string, string, number]]), ...(seen > 0.8 ? [] : [['zw', 'wg', 60] as [string, string, number]]), ...(rest?.meterRest?.subMeters.length ? [['zg', null, 12] as [string, null, number]] : [])]
    const amounts = { amountCents: 1000 + i * 737 }
    const build = (size: number): Snapshot => {
      const src = rest === null && i % 16 === 0 ? waterWg([...areas, size], over, amounts) : houseWg(areaA, { ...rest, ...amounts }, over, { areas: [...areas, size], meters })
      return { ...snapshotOf({ ...src, units: src.units.map((u) => (u.id === 'wg' && i % 5 === 0 ? { ...u, areaM2: 0 } : u)), tenancies: src.tenancies.map((t, k) => (k === 1 ? { ...t, start: '2025-04-15' } : t)) }, 2025), ...(i % 3 === 0 ? { ownership: { from: '2025-05-01' } } : {}) }
    }
    const [zero, filled] = [build(0), build(average)]
    // Auch die Flächen im Rechenweg sind dieselben, sie ergeben also zusammen die Wohnung; nur der Zusatz zur Schätzung kommt dazu.
    const bare = (text: string): string => text.replaceAll(', geschätzt mit der durchschnittlichen Fläche der übrigen beteiligten Zimmer', '').replace(/, davon [\d.,]+ m² geschätzt für Zimmer \d in der Wohnung WG|, die Fläche für Zimmer \d in der Wohnung WG ist geschätzt/g, '')
    const money = (snap: Snapshot) => { const s = computeSettlement(snap); const t = taxReport(snap).expenses.items[0]
      return { tenants: s.statements.map((st) => [st.tenancyId, st.totalShareCents, st.rows.map((r) => bare(r.basisText ?? ''))]), landlord: s.landlord.rows.map((r) => r.landlordParts),
        tax: [t?.privateCents, t?.deductibleCents] } }
    const [got, want] = [money(zero), money(filled)]
    assert.deepEqual(got, want, `Lauf ${i}: ${areas.join('/')}`)
    compared++
  }
  assert.equal(compared, 400)
})

// ---------- Zimmer mit 0 m² bei den übrigen Schlüsseln (#1627) ----------

// Wohnung A und die WG (80 m²) ohne Zähler, eine Position.
const wgItem = (over: Partial<SnapshotCostItem>, areas: readonly number[] = [20, 0], rooms: Record<string, Partial<SnapshotUnit>> = {}, extra: (src: SnapshotSource) => Partial<SnapshotSource> = () => ({})): SnapshotSource => {
  const src = houseWg(80, {}, rooms, { areas, meters: [] })
  const made = { ...src, costItems: [item({ id: 'k', category: 'Müllabfuhr', description: 'Müll', amountCents: 120000, ...over })] }
  return { ...made, ...extra(made) }
}
const trio = (s: ComputedSettlement): number[] => ['t-a', 't-z1', 't-z2'].map((id) => shareOf(s, id))
const OWN_UNASKED: Partial<SnapshotUnit> = { participates: false, selfUsed: true }
// Rauchwarnmelder je Einheit; wie im Betrieb gehören sie zum Schnappschuss des Objekts.
const withAlarms = (snap: Snapshot, list: readonly (readonly [string, number])[]): Snapshot => ({ ...snap, equipment: list.map(([unitId, quantity], k) => ({ id: `g${k}`, propertyId: 'p', unitId, kind: 'smokeAlarm' as const, label: 'Rauchwarnmelder', quantity, installedOn: '2010', removedOn: null, ownership: null, responsible: null })) })

test('#1627: Wohneinheiten, Fläche, Geräte und Gemeinschaft rechnen das Zimmer mit 0 m² mit dem Durchschnitt, in Abrechnung und Anlage V', () => {
  const mea = (src: SnapshotSource): Partial<SnapshotSource> => ({ units: src.units.map((u) => (u.id === 'a' || u.id === 'wg' ? { ...u, mea: 100 } : u)) })
  const external = (measure: 'mea' | 'units' | 'area') => ({ key: 'external' as const, externalBasis: { measure, total: measure === 'mea' ? 200 : measure === 'units' ? 2 : 160, totalCents: 120000 } })
  // A und die WG tragen je 600 €, die Zimmer je 300 €. Vorher zahlte Zimmer 1 die 600 € allein.
  const overs: Partial<SnapshotCostItem>[] = [{ key: 'units' }, { key: 'area' }, external('mea'), external('units'), external('area'), { key: 'devices', deviceKind: 'smokeAlarm' }]
  for (const over of overs) {
    const name = JSON.stringify(over)
    const at = (rooms: Record<string, Partial<SnapshotUnit>>): Snapshot => withAlarms(snapshotOf(wgItem(over, [20, 0], rooms, mea), 2025), [['a', 3], ['wg', 3]])
    const s = computeSettlement(at({}))
    assert.deepEqual(trio(s), [60000, 30000, 30000], name)
    assert.equal(zeroNotices(s).length, 1, name)
    const own = at({ z2: SELF })
    assert.deepEqual([taxItem(own).privateCents, taxItem(own).deductibleCents], [30000, 90000], name)
    assert.equal(guessSteps(own).length, 1, name)
  }
  // Geräte aus dem Issue: 60 €, A 2 Melder, WG 4, also 10 € je Melder: Zimmer 1 zahlt 20 € statt 40 €.
  assert.deepEqual(trio(computeSettlement(withAlarms(snapshotOf(wgItem({ key: 'devices', deviceKind: 'smokeAlarm', amountCents: 6000 }), 2025), [['a', 2], ['wg', 4]]))), [2000, 2000, 2000])
  // Beträge ohne Bezug zur Fläche der Zimmer: kein Hinweis.
  for (const over of [{ key: 'persons' }, { key: 'direct', directUnitId: 'z1' }, { key: 'custom', customShares: { a: 1, z1: 1 } }] as const) assert.equal(zeroNotices(computeSettlement(snapshotOf(wgItem(over), 2025))).length, 0, over.key)
})

test('#1627: Hat die Wohnung selbst keine Fläche, wächst sie um die Schätzung, und der Hinweis nennt die Summe', () => {
  // A 80 m², Zimmer 20 und geschätzt 20: 1.200 € auf 120 m². Vorher 960 € und 240 €: A trug den Teil von Zimmer 2 zu vier Fünfteln mit.
  const bare = (src: SnapshotSource) => ({ units: src.units.map((u) => (u.id === 'wg' ? { ...u, areaM2: 0 } : u)) })
  const s = computeSettlement(snapshotOf(wgItem({ key: 'area' }, [20, 0], {}, bare), 2025))
  assert.deepEqual(trio(s), [80000, 20000, 20000])
  assert.match(zeroNotices(s)[0]?.text ?? '', /Bei der Wohnung WG selbst ist keine Fläche eingetragen; sie zählt deshalb mit 40 m²/)
  // Mit Fläche der Wohnung bleibt ihre Summe, und der Satz fehlt.
  assert.doesNotMatch(zeroNotices(computeSettlement(snapshotOf(wgItem({ key: 'area' }), 2025)))[0]?.text ?? '', /selbst ist keine Fläche/)
})

test('#1627: Ein ganzjährig leeres Zimmer mit 0 m² ist beim Personenschlüssel und am Zähler nach Personen eine leere Wohnung', () => {
  const empty = (src: SnapshotSource) => ({ tenancies: src.tenancies.filter((t) => t.id !== 't-z2') })
  // A, Zimmer 1 und das leere Zimmer je eine Person: je 400 €, vorher 600 € für A und Zimmer 1.
  const s = computeSettlement(snapshotOf(wgItem({ key: 'persons' }, [20, 0], {}, empty), 2025))
  assert.deepEqual([shareOf(s, 't-a'), shareOf(s, 't-z1'), s.landlord.rows[0]?.landlordParts], [40000, 40000, [{ reason: 'vacancy', cents: 40000 }]])
  assert.equal(zeroNotices(s).length, 1)
  assert.ok(!s.notices.some((n) => n.code === 'basis.vacancy-no-area'))
  // Aus dem Issue: Zähler der Wohnung 720 €, Zimmer 1 zahlt 360 €.
  const metered = waterWg([20, 0], {}, { roomSplit: 'persons', amountCents: 72000 })
  const byMeter = computeSettlement(snapshotOf({ ...metered, ...empty(metered) }, 2025))
  assert.deepEqual([shareOf(byMeter, 't-z1'), byMeter.landlord.rows[0]?.landlordParts], [36000, [{ reason: 'vacancy', cents: 36000 }]])
  assert.equal(zeroNotices(byMeter).length, 1)
})

test('#1627: Alle Zimmer 0 m², eines nicht beteiligt: Die beteiligten teilen gleich, wie mit gleichen Flächen', () => {
  for (const key of ['area', 'units'] as const) {
    const s = computeSettlement(snapshotOf(wgItem({ key }, [0, 0, 0], { z3: AWAY }), 2025))
    assert.deepEqual([...trio(s), s.landlord.totalCents], [60000, 30000, 30000, 0], key)
    assert.match(zeroNotices(s)[0]?.text ?? '', /zu gleichen Teilen auf die beteiligten Zimmer/)
  }
  // Neben Zimmern mit Fläche nennt eine Auskunft den Raum.
  assert.ok(computeSettlement(snapshotOf(wgItem({ key: 'area' }, [20, 20, 0], { z3: AWAY }), 2025)).notices.some((n) => n.code === 'rooms.zero-area-outside'))
})

test('#1627: Grundkosten der eigenen Heizkostenabrechnung: das Zimmer mit 0 m² trägt seinen Teil, die Fläche der Wohnung bleibt', () => {
  const at = (area: number, flat = 90) => {
    const snap = selfSnapshot({ units: [{ ...selfUnit('w', flat), participates: false }, { ...selfUnit('a', 20), parentUnitId: 'w' }, { ...selfUnit('b', area), parentUnitId: 'w' }, selfUnit('c', 60)] })
    return computeSettlement(snap)
  }
  const cents = (s: ComputedSettlement): number[] => s.statements.map((x) => x.totalShareCents)
  const [zero, filled] = [at(0), at(20)]
  assert.ok(filled.statements.length === 4 && cents(filled).every((x) => x > 0))
  assert.deepEqual(cents(zero), cents(filled))
  assert.deepEqual([shareOf(zero, 'A'), shareOf(zero, 'B')], [179426, 220962])
  assert.equal(zeroNotices(zero).length, 1)
  assert.deepEqual(cents(at(0, 0)), cents(at(20, 0)))
})

test('#1627: Personenschlüssel in der Anlage V, wenn dem eigenen Zimmer mit 0 m² die Personenzahl fehlt', () => {
  // Zimmer 1 ist ohne Personen vermietet, Zimmer 2 selbst genutzt ohne Angabe: Niemand trägt Personen. Wie mit eingetragenen 20 m².
  const none = { persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }] }
  const at = (area: number, over: Partial<SnapshotCostItem>, meters: boolean): Snapshot => {
    const src = meters ? houseWg(80, over, { z2: OWN_UNASKED }, { areas: [20, area], meters: [['zh', null, 120]] }) : wgItem(over, [20, area], { z2: OWN_UNASKED })
    return snapshotOf({ ...src, tenancies: src.tenancies.map((t) => ({ ...t, ...none })) }, 2025)
  }
  for (const [over, meters] of [[{ key: 'persons' }, false], [restBy('persons'), true], [restBy('landlord', [{ meterId: 'zh', target: { key: 'persons', unitIds: ['a', 'z1', 'z2'] } }]), true], [{ participantUnitIds: ['z1', 'z2'] }, true]] as [Partial<SnapshotCostItem>, boolean][]) {
    const [zero, filled] = [taxItem(at(0, over, meters)), taxItem(at(20, over, meters))]
    assert.deepEqual([zero.privateCents, zero.deductibleCents], [filled.privateCents, filled.deductibleCents], JSON.stringify(over))
    // Wo die Abrechnung nichts verteilt und die Anlage V nach Fläche teilt, sagt der Rechenweg die Schätzung; ist alles privat, teilt sie nichts.
    assert.equal(guessSteps(at(0, over, meters)).length, zero.allocation === 'area' ? 1 : 0, JSON.stringify(over))
  }
  // Nur die WG nimmt teil, und nichts ist abgelesen: nach Fläche je 40 von 80 m², 600 € privat; vorher 0 €.
  assert.deepEqual([taxItem(at(0, { participantUnitIds: ['z1', 'z2'] }, true)).allocation, taxItem(at(0, { participantUnitIds: ['z1', 'z2'] }, true)).privateCents], ['area', 60000])
  // Niemand sonst trägt Personen, und bei der eigenen Wohnung fehlt die Angabe: Die Position ist ganz privat (#1424), mit und ohne Fläche.
  assert.equal(taxItem(at(0, { key: 'persons' }, false)).privateCents, 120000)
  const codes = (area: number): string[] => computeSettlement(at(area, { key: 'persons' }, false)).notices.map((n) => n.code).filter((c) => c !== 'rooms.zero-area').sort()
  assert.deepEqual(codes(0), codes(20))
})

// Die Bestände hinter den Beträgen aus #1627 (Issue und beide Kommentare), jeder von Hand nachgerechnet; `area` ist die Fläche des Zimmers, dem sie fehlt.
const NOBODY = { persons: 0, personHistory: [{ from: '2020-01-01', persons: 0 }] }
const rents = (monthlyCents: number): Partial<SnapshotTenancy> => ({ start: '2020-01-01', baseRents: [{ from: '2020-01', monthlyCents }], directCharges: [{ from: '2020-01', monthlyCents: 0 }] })
// 200 € Miete bei ortsüblich 900 €: 2/9 entgeltlich, 7/9 = 77,78 % des Teils sind nicht abziehbar.
const CHEAP: Partial<SnapshotUnit> = { localRents: [{ from: '2024-01', monthlyCents: 90000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }
const metersOf = (list: readonly (readonly [string, string | null, number, string?])[]): Pick<SnapshotSource, 'meters' | 'readings'> => ({
  meters: list.map(([id, unitId]) => gauge(id, unitId)),
  readings: list.flatMap(([meterId, , value, from]) => [{ meterId, date: from ?? '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value }]),
})
const parts = (snap: Snapshot): (number | undefined)[] => { const x = taxItem(snap); return [x.privateCents, x.gratuitousCents, x.deductibleCents] }

test('#1627, Beträge aus dem Issue: Eigene Heizkostenabrechnung, Zimmer 1 zahlt 1.651,58 € statt 2.014,38 €', () => {
  const at = (area: number) => computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', area, { parentUnitId: 'c' })],
    ...heatedRooms(),
  }))
  const s = at(0)
  // Die Grundkosten der Wohnung gehen auf 45 und 45 m² statt auf 90 und 0: Um 362,80 € (45 m² Grundkosten) zahlt Zimmer 1 weniger und Zimmer 2 mehr.
  assert.deepEqual(['R1', 'R2'].map((id) => shareOf(s, id)), [201438 - 36280, 28186 + 36279])
  assert.deepEqual(['A', 'B', 'R1', 'R2'].map((id) => shareOf(s, id)), ['A', 'B', 'R1', 'R2'].map((id) => shareOf(at(20), id)))
  assert.equal(shareOf(s, 'R1'), 165158)
})

test('#1627, Beträge aus dem Issue: Zähler der Wohnung nach Personen, unentgeltlich 777,78 € statt 388,89 €', () => {
  // Wasser 1.200 €, WG 100 von 120 m³ = 1.000 €. Niemand in der WG ist mit Personen eingetragen; Zimmer 2 ist ab 1.7. nicht beteiligt und zählt dann als
  // Wohnung mit einer Person, also trägt es den ganzen Zähler. Es ist zu 2/9 der ortsüblichen Miete vermietet: 1.000 € × 7/9 = 777,78 €.
  const at = (area: number): Snapshot => snapshotOf(source({
    units: [unit('wg', { areaM2: 80, participates: false }), unit('b', { areaM2: 45 }), unit('z1', { areaM2: 20, parentUnitId: 'wg' }), unit('z2', { areaM2: area, parentUnitId: 'wg', usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }], ...CHEAP })],
    tenancies: [tenancy('t-b', 'b'), tenancy('t-z1', 'z1', NOBODY), tenancy('t-z2', 'z2', { ...NOBODY, ...rents(20000), directCharges: [{ from: '2020-01', monthlyCents: 0 }, { from: '2025-07', monthlyCents: 0 }] })],
    costItems: [water({ amountCents: 120000, roomSplit: 'persons' })], ...metersOf([['zw', 'wg', 100], ['zb', 'b', 20]]),
  }), 2025)
  assert.deepEqual(parts(at(0)), [0, 77778, 42222])
  assert.deepEqual(parts(at(20)), [0, 77778, 42222])
})

test('#1627, Beträge aus dem Issue: Eigenes Zimmer mit 0 m² ohne Personenzahl, privat 500,54 € statt 250,27 €, mit Hinweis', () => {
  // 1.054,84 € × 149 von 314 m³ = 500,54 € für die WG. Kein Zimmer trägt Personen, und bei dem eigenen fehlt die Angabe: Eigenanteil, nicht zur Hälfte.
  const at = (area: number): Snapshot => snapshotOf(source({
    units: [unit('a', { areaM2: 60 }), unit('b', { areaM2: 45 }), unit('wg', { areaM2: 97, participates: false }), unit('z1', { areaM2: 30, parentUnitId: 'wg', ...CHEAP }), unit('z2', { areaM2: area, parentUnitId: 'wg', ...OWN_UNASKED })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b'), tenancy('t-z1', 'z1', { ...NOBODY, ...rents(20000) })],
    costItems: [water({ amountCents: 105484, roomSplit: 'persons' })], ...metersOf([['zh', null, 314], ['zw', 'wg', 149], ['zb', 'b', 39]]),
  }), 2025)
  for (const area of [0, 30]) {
    assert.deepEqual(parts(at(area)), [50054, undefined, 55430], `${area} m²`)
    assert.ok(codes(computeSettlement(at(area))).includes('basis.self-no-persons'), `${area} m²`)
  }
})

test('#1627, Beträge aus dem Issue: Rest nach Personen, niemand mit Personenzahl, unentgeltlich 26,45 € statt 18,26 €', () => {
  // 525,93 € auf 112 m³: B 46, A 37 (selbst genutzt), WG 15, Rest 14. WG: 70,44 €, zu je einem Drittel auf die Zimmer, 23,48 € × 7/9 = 18,26 €.
  // Dazu der Rest nach Fläche: Zimmer 2 hat 97/3 = 32,33 von 202 m², 65,74 € × 32,33/202 = 10,52 € × 7/9 = 8,18 €. Mit 0 m² fehlte dieser zweite Teil.
  const at = (area: number): Snapshot => snapshotOf(source({
    units: [unit('a', { areaM2: 60, ...SELF }), unit('b', { areaM2: 45 }), unit('wg', { areaM2: 97, participates: false }), unit('z1', { areaM2: 27, parentUnitId: 'wg' }),
      unit('z2', { areaM2: area, parentUnitId: 'wg', ...CHEAP }), unit('z3', { areaM2: area, parentUnitId: 'wg' })],
    tenancies: [tenancy('t-b', 'b'), tenancy('t-z1', 'z1', { ...NOBODY, ...rents(80000) }), tenancy('t-z2', 'z2', { ...NOBODY, ...rents(20000) }), tenancy('t-z3', 'z3', { ...NOBODY, ...rents(80000) })],
    costItems: [water({ amountCents: 52593, roomSplit: 'persons', ...restBy('persons') })], ...metersOf([['zh', null, 112], ['zw', 'wg', 15], ['zb', 'b', 46], ['za', 'a', 37, '2025-05-01']]),
  }), 2025)
  assert.deepEqual(parts(at(0)), [20661, 1826 + 819, 29287])
  assert.deepEqual(parts(at(27)), [20661, 2645, 29287])
})

test('#1627, Beträge aus dem Issue: Rest „wie bisher“ mit Teilnehmern, nichts verteilt, privat 309,17 € von 2.808,76 €', () => {
  // Der Zähler von A ist erst ab 1.5. abgelesen: Die Abrechnung verteilt nichts, die Anlage V teilt nach Fläche. Kein beteiligtes Zimmer hat eine Fläche,
  // also je 97/3 = 32,33 m². Zimmer 1 ist ab 25.4. selbst genutzt, 251 von 365 Tagen: 2.808,76 € × 32,33 × 251/365 / 202 = 309,17 €; vorher 0 €.
  // Die 114 Tage davor war es zu 2/9 vermietet: 2.808,76 € × 32,33 × 114/365 / 202 × 7/9 = 109,21 € unentgeltlich.
  const at = (area: number, shed: number): Snapshot => snapshotOf(source({
    units: [unit('a', { areaM2: 60 }), unit('b', { areaM2: 45 }), unit('wg', { areaM2: 97, participates: false }), unit('z1', { areaM2: area, parentUnitId: 'wg', selfPersons: 1, usageChanges: [{ from: '2025-04-25', usage: 'eigen' }], ...CHEAP }),
      unit('z2', { areaM2: shed, parentUnitId: 'wg', participates: false }), unit('z3', { areaM2: area, parentUnitId: 'wg' }), unit('z4', { areaM2: area, parentUnitId: 'wg' })],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b'), tenancy('t-z1', 'z1', { ...rents(20000), end: '2025-04-24' }), tenancy('t-z3', 'z3', rents(80000)), tenancy('t-z4', 'z4', rents(80000))],
    costItems: [water({ amountCents: 280876, roomSplit: 'area', participantUnitIds: ['a', 'b', 'z1', 'z3', 'z4'], ...restBy('standard') })],
    ...metersOf([['zh', null, 360], ['zw', 'wg', 175], ['zb', 'b', 54], ['za', 'a', 88, '2025-05-01']]),
  }), 2025)
  assert.deepEqual(parts(at(0, 17)), [30917, 10921, 239038])
  assert.deepEqual(parts(at(10, 0)), [30917, 10921, 239038])
})

test('#1627: Die Schätzung senkt die CO₂-Stufe nicht: Ohne Fläche der Wohnung zählt nur, was eingetragen ist, mit Hinweis', () => {
  // A 60 m², Zimmer 1 20 m², Zimmer 2 ohne Angabe; 2.000 kg CO₂ mit 100 €. Eingetragen sind 80 m²: 25 kg/m², der Vermieter trägt 30 %. Mit geschätzten
  // 100 m² wären es 20 kg/m² und 20 %, also 10 € mehr bei den Mietern, nur weil eine Angabe fehlt.
  const at = (flat: number, area: number) => {
    const base = co2Source(2025, { emissionsKg: 2000, co2CostCents: 10000 })
    const src = { ...base,
      units: [
        { id: 'a', name: 'A', areaM2: 60, participates: true, propertyId: 'objekt-1' }, { id: 'b', name: 'B', areaM2: flat, participates: false, propertyId: 'objekt-1' },
        { id: 'z1', name: 'Zimmer 1', areaM2: 20, participates: true, propertyId: 'objekt-1', parentUnitId: 'b' }, { id: 'z2', name: 'Zimmer 2', areaM2: area, participates: true, propertyId: 'objekt-1', parentUnitId: 'b' },
      ],
      tenancies: base.tenancies.map((t) => (t.unitId === 'b' ? { ...t, unitId: 'z1' } : t)).concat([{ ...tenancy('tz2', 'z2'), start: '2020-01-01' }]),
    }
    const P = calendarYearPeriod(2025)
    const s = computeSettlement(snapshotFor(src, 'objekt-1', P))
    const co2 = s.heating?.[0]?.co2 ?? assert.fail('keine CO₂-Aufteilung')
    const sheet = co2SheetFor(src, 'objekt-1', 'hp', P, '2026-10-07') ?? assert.fail('kein Blatt')
    return { figures: [co2.areaM2, co2.kgPerM2, co2.landlordPermille], sheet: sheet.areaM2, notice: s.notices.find((n) => n.code === 'co2.room-area-missing') }
  }
  const bare = at(0, 0)
  assert.deepEqual([bare.figures, bare.sheet], [[80, 25, 300], 80])
  assert.match(bare.notice?.text ?? '', /Zimmer 2 in der Wohnung B hat die Zimmerfläche 0 m².*nur mit den eingetragenen 80 m².*zu Ihren Lasten.*Tragen Sie in den Stammdaten die Zimmerfläche ein/)
  // Ist die Fläche eingetragen, an der Wohnung oder am Zimmer, gilt sie, ohne Hinweis.
  for (const [flat, area] of [[40, 0], [40, 20], [0, 20]] as const) {
    const x = at(flat, area)
    assert.deepEqual([x.figures, x.sheet, x.notice], [[100, 20, 200], 100, undefined], `${flat}/${area}`)
  }
})

test('#1627: Grundkosten nach beheizter Fläche oder umbautem Raum: Fehlt dem Zimmer mit 0 m² auch dieser Wert, zählt der Durchschnitt, statt nichts zu verteilen', () => {
  // A 50, B 70, Zimmer 1 40; Zimmer 2 ohne Angabe zählt mit 40, dem Durchschnitt der übrigen beteiligten Zimmer mit Wert: 200 statt 160.
  for (const field of ['heatedAreaM2', 'volumeM3'] as const) for (const listed of [true, false]) {
    const value = (unitId: string, v: number | null) => ({ unitId, heatedAreaM2: null, volumeM3: null, [field]: v })
    const at = (area: number, own: number | null, first: number | null = 40) => {
      const values = [value('a', 50), value('b', 70), value('r1', first), value('r2', own)]
      return computeSettlement(selfSnapshot({
        units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', area, { parentUnitId: 'c' })],
        ...heatedRooms(), plant: { areaBasisHeat: field === 'volumeM3' ? 'volume' : 'heatedArea', units: listed ? values : null, basisValues: listed ? [] : values },
      }))
    }
    const name = `${field}, Liste ${listed}`
    const [guessed, filled] = [at(0, null), at(20, 40)]
    assert.ok(!codes(guessed).includes('heating.self-incomplete') && guessed.notices.every((n) => n.level !== 'error'), name)
    assert.deepEqual(guessed.statements.map((x) => [x.tenancyId, x.totalShareCents]), filled.statements.map((x) => [x.tenancyId, x.totalShareCents]), name)
    const step = statementOf(guessed, 'R2').rows.flatMap((r) => r.steps ?? []).find((x) => x.label === 'Grundkosten Heizung')?.value ?? ''
    assert.match(step, field === 'volumeM3' ? /^40 von 200 m³, geschätzt/ : /^40 von 200 m², geschätzt/, name)
    assert.match(zeroNotices(guessed)[0]?.text ?? '', field === 'volumeM3' ? /umbaute Raum.*40 m³/ : /beheizte Fläche.*40 m²/, name)
    assert.doesNotMatch(zeroNotices(at(0, 40))[0]?.text ?? '', /beheizte Fläche|umbaute Raum/, name)
    // Fehlt der Wert auch dort, wo die Fläche steht, gibt es keinen Durchschnitt: laut, wie bisher.
    assert.ok(at(0, null, null).notices.some((n) => n.level === 'error'), name)
  }
  // Die Anlage versorgt von der Wohnung nur das Zimmer ohne Fläche, und niemand kann seinen Wert schätzen: Es trägt wie bisher keine Grundkosten, mit Hinweis,
  // statt dass die ganze Heizung unverteilt bleibt.
  const alone = computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 90, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', 0, { parentUnitId: 'c' })],
    ...heatedRooms(), plant: { areaBasisHeat: 'heatedArea', units: [['a', 50], ['b', 70], ['r2', null]].map(([unitId, v]) => ({ unitId: String(unitId), heatedAreaM2: v === null ? null : Number(v), volumeM3: null })) },
  }))
  assert.ok(alone.notices.every((n) => n.level !== 'error'))
  assert.match(zeroNotices(alone)[0]?.text ?? '', /die übrigen Wohnungen tragen diesen Teil mit/)
})

test('#1627: Die CO₂-Stufe bei jedem Schlüssel: 299,30 € beim Vermieter statt 239,44 €, A zahlt 1.900,23 €, mit Hinweis', () => {
  // Gas 6.000 € nach Personen, 2.900 kg, CO₂-Kosten 598,59 €. 2.900 kg auf eingetragene 60 + 20 = 80 m² sind 36,3 kg/m²: 50 % beim Vermieter = 299,30 €.
  // Mit geschätzten 100 m² wären es 29 kg/m² und 40 %. Jeder der drei Mieter zahlt (6.000 − 299,30) / 3 = 1.900,23 €.
  const at = (key: 'persons' | 'area' | 'custom', area: number) => computeSettlement(selfSnapshot({
    units: [selfUnit('a', 60), selfUnit('c', 0, { participates: false }), selfUnit('r1', 20, { parentUnitId: 'c' }), selfUnit('r2', area, { parentUnitId: 'c' })],
    tenancies: ['a', 'r1', 'r2'].map((u) => selfTenancy(u.toUpperCase(), u, '2020-01-01', null)), meters: [], readings: [],
    costItems: [{ id: 'gas', propertyId: 'objekt-1', period: periodKey('2025-01'), category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 600000, key, ...(key === 'custom' ? { customShares: { a: 1, r1: 1, r2: 1 } } : {}), heatingPlantId: 'hp', heatingPart: 'fuel', fuelDeliveryId: 'd1' }],
    deliveries: [selfDelivery({ emissionsKg: 2900 })], plant: { method: 'manual', selfSpans: [] },
  }))
  for (const key of ['persons', 'area', 'custom'] as const) {
    const s = at(key, 0)
    const co2 = s.heating?.[0]?.co2
    assert.deepEqual([co2?.areaM2, co2?.landlordPermille, co2?.landlordCents], [80, 500, 29930], key)
    assert.ok(codes(s).includes('co2.room-area-missing'), key)
    assert.ok(!codes(at(key, 20)).includes('co2.room-area-missing'), key)
  }
  assert.equal(shareOf(at('persons', 0), 'A'), 190023)
})

test('#1627: Ein unbeteiligter Raum mit Fläche bleibt nach Personen eine leere Wohnung, auch wenn kein beteiligtes Zimmer eine Fläche hat', () => {
  // Zähler 600 € nach Personen, zwei Mieter, der dritte Raum gehört nicht zur Abrechnung: 200 € je Mieter und 200 € beim Vermieter, wie mit 20/20/5.
  const at = (areas: readonly number[], flat: number, over: Partial<SnapshotCostItem> = {}) => {
    const src = waterWg(areas, { z3: AWAY }, { roomSplit: 'persons', amountCents: 60000, ...over })
    return computeSettlement(snapshotOf({ ...src, units: src.units.map((u) => (u.id === 'wg' ? { ...u, areaM2: flat } : u)) }, 2025))
  }
  for (const flat of [80, 0]) for (const areas of [[0, 0, 5], [20, 20, 5]]) {
    const s = at(areas, flat)
    assert.deepEqual([shareOf(s, 't-z1'), shareOf(s, 't-z2'), s.landlord.totalCents], [20000, 20000, 20000], `${flat}: ${areas.join('/')}`)
    assert.ok(!codes(s).some((c) => c.startsWith('rooms.zero-area')), areas.join('/'))
  }
  // Ohne jede Fläche zählt der Raum nicht, und nach Fläche teilen die beteiligten zu gleichen Teilen.
  assert.deepEqual([at([0, 0, 0], 80), at([0, 0, 5], 80, { roomSplit: 'area' })].map((s) => [shareOf(s, 't-z1'), s.landlord.totalCents]), [[30000, 0], [30000, 0]])
})

test('#1627: Anlage V nach Personen: Teilt die Steuer Zeiten nach Fläche, nennt der Rechenweg die Schätzung', () => {
  const at = (area: number): Snapshot => {
    const src = wgItem({ key: 'persons' }, [20, area], { z1: { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }, z2: SELF })
    return snapshotOf({ ...src, tenancies: src.tenancies.map((t) => (t.id === 't-z1' ? { ...t, end: '2025-06-30' } : t)) }, 2025)
  }
  assert.deepEqual([taxItem(at(0)).privateCents, taxItem(at(20)).privateCents], [42521, 42521])
  assert.deepEqual([guessSteps(at(0)).length, guessSteps(at(20)).length], [1, 0])
})

test('#1627: Rechenweg, Zeile und Anlage V kennzeichnen die geschätzte Fläche', () => {
  const bare = (src: SnapshotSource) => ({ units: src.units.map((u) => (u.id === 'wg' ? { ...u, areaM2: 0 } : u)) })
  const s = computeSettlement(snapshotOf(wgItem({ key: 'area' }), 2025))
  const line = (x: ComputedSettlement, id: string): string => statementOf(x, id).rows[0]?.basisText ?? ''
  assert.equal(line(s, 't-z1'), '40 von 160 m², die Fläche für Zimmer 2 in der Wohnung WG ist geschätzt')
  assert.equal(line(s, 't-z2'), '40 von 160 m², geschätzt mit der durchschnittlichen Fläche der übrigen beteiligten Zimmer')
  const flatless = computeSettlement(snapshotOf(wgItem({ key: 'area' }, [20, 0], {}, bare), 2025))
  assert.equal(line(flatless, 't-z1'), '20 von 120 m²')
  const step = (id: string) => statementOf(flatless, id).rows[0]?.steps?.find((x) => x.label === 'Fläche des Zimmers')?.value
  assert.deepEqual([step('t-z1'), step('t-z2')], [undefined, '0,00 m² eingetragen, gerechnet mit 20,00 m², dem Durchschnitt der übrigen beteiligten Zimmer (geschätzt)'])
  assert.match(flatless.notices.find((n) => n.code === 'unit.rooms-area')?.text ?? '', /mit den Flächen der Zimmer, für Zimmer 2 in der Wohnung WG mit einer Schätzung, sonst wie sie eingetragen sind/)
  const paid = snapshotOf({ ...wgItem({ key: 'area' }), payments: [{ id: 'p', tenancyId: 't-z1', date: '2025-02-01', amountCents: 10000 }] }, 2025)
  assert.deepEqual([taxReport(paid).estimatedRooms, taxReport(paid).income.received?.byUnit.map((u) => u.areaEstimated)], [['Zimmer 2 in der Wohnung WG'], [true]])
  assert.equal(taxReport(snapshotOf(wgItem({ key: 'area' }, [20, 20]), 2025)).estimatedRooms, undefined)
})

test('#1627: Die Flächen für Brief, Einrichtung und Monatsinformation sind die der Rechnung, geschätzte gekennzeichnet', () => {
  const list = (area: number, flat = 90) => {
    const units = [unit('a', { areaM2: 60 }), unit('wg', { areaM2: flat, participates: false }), unit('z1', { areaM2: 20, parentUnitId: 'wg' }), unit('z2', { areaM2: area, parentUnitId: 'wg' }), unit('g', { areaM2: 0 })]
    return unitsAsBilled(units, [tenancy('t-z1', 'z1'), tenancy('t-z2', 'z2')], calendarYearPeriod(2025)).map((u) => [u.id, u.areaM2, u.areaEstimated])
  }
  assert.deepEqual(list(0), [['a', 60, undefined], ['wg', 0, undefined], ['z1', 45, true], ['z2', 45, true], ['g', 0, undefined]])
  assert.deepEqual(list(20).map((x) => x[2]), [undefined, undefined, undefined, undefined, undefined])
  assert.deepEqual(list(0, 0).slice(2, 4), [['z1', 20, undefined], ['z2', 20, true]])
})

test('Invariante (#1627): Bei jedem Schlüssel rechnet 0 m² wie der von Hand eingetragene Durchschnitt, in Beträgen, Hinweisen und Anlage V', () => {
  const rng = makeRng(1627)
  const int = (from: number, to: number): number => from + Math.floor(rng() * (to - from + 1))
  const chance = (p: number): boolean => rng() < p
  let moved = 0
  for (let i = 0; i < 300; i++) {
    const count = int(2, 4)
    const none = i % 6 === 5 // kein beteiligtes Zimmer hat eine Fläche
    const areas = Array.from({ length: count }, () => int(8, 30))
    const last = `z${count + 1}`
    const shed = chance(0.3)
    const over: Record<string, Partial<SnapshotUnit>> = {
      [last]: [{}, SELF, OWN_UNASKED, { usageChanges: [{ from: `2025-0${int(2, 9)}-01`, usage: 'ausgenommen' as const }] }][int(0, 3)] ?? {}, z1: shed ? AWAY : chance(0.2) ? SELF : {}, ...(chance(0.2) ? { a: SELF } : {}),
    }
    const taking = shed ? areas.slice(1) : areas
    const average = none ? 7 : taking.reduce((a, x) => a + x, 0) / taking.length
    const noFlatArea = !none && i % 4 === 0
    const only = chance(0.3) ? { participantUnitIds: ['a', 'z2', last] } : {}
    const [emptyLast, noPersons, late] = [chance(0.4), chance(0.2), `2025-0${int(2, 9)}-15`]
    const cents = (): number => int(5000, 200000)
    const costItems = [
      { key: 'area' }, { key: 'units' }, { key: 'persons' }, { key: 'devices', deviceKind: 'smokeAlarm' }, { key: 'custom', customShares: { a: 2, z1: 1, [last]: 1 } },
      ...(['mea', 'area', 'units'] as const).map((measure) => ({ key: 'external', externalBasis: { measure, total: 500, totalCents: 500000 } })),
      { key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }, { key: 'meter', meterType: 'kaltwasser', roomSplit: 'area' },
    ].map((x, k) => item({ id: `k${k}`, category: 'Hausmeister', description: `K${k}`, amountCents: cents(), ...only, ...x } as Partial<SnapshotCostItem>))
    const alarms = [['a', int(1, 4)], ['wg', int(1, 6)], ...(chance(0.5) ? [['z2', 1] as const] : [])] as const
    const build = (fill: boolean): Snapshot => {
      const known = areas.map((x, k) => (none && !(shed && k === 0) ? (fill ? average : 0) : none ? 0 : x))
      const src = houseWg(70, {}, over, { areas: [...known, fill ? average : 0], meters: [['za', 'a', 40], ['zw', 'wg', 60]] })
      return { ...withAlarms(snapshotOf({ ...src, costItems, units: src.units.map((u) => (u.id === 'wg' ? { ...u, mea: 90, areaM2: noFlatArea ? 0 : 80 } : u.id === 'a' ? { ...u, mea: 60 } : u)),
        tenancies: src.tenancies.filter((t) => !(emptyLast && t.unitId === last)).map((t, k) => ({ ...t, ...(k === 0 ? { start: late } : {}), ...(noPersons ? { persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }] } : {}) })) }, 2025), alarms), ...(i % 3 === 0 ? { ownership: { from: '2025-05-01' } } : {}) }
    }
    const result = (snap: Snapshot) => {
      const s = computeSettlement(snap)
      return { tenants: s.statements.map((st) => [st.tenancyId, st.rows.map((r) => [r.costItemId, r.shareCents])]), landlord: s.landlord.rows.map((r) => [r.costItemId, r.landlordParts]), area: s.areaBasisM2,
        notices: s.notices.map((n) => n.code).filter((c) => !c.startsWith('rooms.zero-area')).sort(),
        tax: taxReport(snap).expenses.items.map((x) => [x.costItemId, x.privateCents, x.gratuitousCents, x.deductibleCents]) }
    }
    const [zero, filled] = [build(false), build(true)]
    assert.deepEqual(result(zero), result(filled), `Lauf ${i}: ${areas.join('/')} ${JSON.stringify(over)}`)
    if (!none) assert.equal(zeroNotices(computeSettlement(zero)).length, 1, `Lauf ${i}`)
    moved++
  }
  assert.equal(moved, 300)
})
