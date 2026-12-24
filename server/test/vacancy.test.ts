// Leerstand und Mietausfall je Objekt und Jahr (#1108, server/src/vacancy.ts): Tage nach der Regel der Belegung
// (shared/occupancy.ts), Schätzung der entgangenen Kaltmiete zur zuletzt vereinbarten Miete, gezählter Zeitraum.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countWindow, vacancyOfUnits } from '../src/vacancy.ts'
import { statesOn } from '../../shared/occupancy.ts'
import type { Tenancy, Unit } from '../../shared/types.ts'
import type { VacancyUnit } from '../../shared/vacancy.ts'

const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, rents: { from: string; monthlyCents: number }[], extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: rents, ...extra,
})
const YEAR_2025 = { from: '2025-01-01', to: '2025-12-31' }
const only = (rows: VacancyUnit[], id: string): VacancyUnit => rows.find((r) => r.unitId === id) ?? assert.fail(`Einheit ${id} fehlt`)

test('Leerstand zwischen zwei Mietverhältnissen: Tage, Monate, Zeitraum und Schätzung zur zuletzt vereinbarten Miete', () => {
  const rows = vacancyOfUnits([unit('A')], [
    tenancy('t1', 'A', '2024-01-01', '2025-03-31', [{ from: '2024-01', monthlyCents: 50000 }, { from: '2025-01', monthlyCents: 60000 }]),
    tenancy('t2', 'A', '2025-07-01', null, [{ from: '2025-07', monthlyCents: 70000 }]),
  ], YEAR_2025, 365)
  const a = only(rows, 'A')
  assert.deepEqual({ rented: a.rentedDays, self: a.selfDays, vacant: a.vacantDays, tenths: a.vacantMonthsTenths }, { rented: 274, self: 0, vacant: 91, tenths: 30 })
  assert.deepEqual(a.spans, [{ from: '2025-04-01', to: '2025-06-30' }])
  assert.equal(a.lostRentCents, 180000)
  assert.deepEqual(a.bases, [{ cents: 60000, tenantName: 'Mieter t1', inclusive: false, tenancyId: 't1' }])
  assert.equal(a.withoutBasisDays, 0)
})

test('angebrochener Monat anteilig nach Tagen des Monats, gerundet; im laufenden Jahr nur bis heute', () => {
  const rows = vacancyOfUnits([unit('A')], [tenancy('t1', 'A', '2024-01-01', '2025-04-15', [{ from: '2024-01', monthlyCents: 60000 }])],
    { from: '2025-01-01', to: '2025-05-10' }, 365)
  const a = only(rows, 'A')
  assert.equal(a.vacantDays, 15 + 10)
  // April 15/30 von 600 € = 300 €, Mai 10/31 = 193,548… → 193,55 €
  assert.equal(a.lostRentCents, 30000 + 19355)
})

test('selbst genutzt ist kein Leerstand, „ausgenommen“ ohne Mietverhältnis schon', () => {
  const rows = vacancyOfUnits([
    unit('S', { usageChanges: [{ from: '2025-04-01', usage: 'eigen' }] }),
    unit('G', { participates: false, selfUsed: false }),
  ], [tenancy('t1', 'S', '2024-01-01', '2025-03-31', [{ from: '2024-01', monthlyCents: 50000 }])], YEAR_2025, 365)
  assert.deepEqual([only(rows, 'S').selfDays, only(rows, 'S').vacantDays, only(rows, 'S').lostRentCents], [275, 0, 0])
  const g = only(rows, 'G')
  assert.equal(g.vacantDays, 365)
  // Nie vermietet: keine vereinbarte Miete, also keine Schätzung
  assert.deepEqual([g.lostRentCents, g.withoutBasisDays, g.bases.length], [0, 365, 0])
})

test('künftiges Mietverhältnis: bis zum Beginn frei, ohne frühere Miete keine Schätzung', () => {
  const rows = vacancyOfUnits([unit('N')], [tenancy('t1', 'N', '2025-03-01', null, [{ from: '2025-03', monthlyCents: 80000 }])], YEAR_2025, 365)
  const n = only(rows, 'N')
  assert.deepEqual([n.vacantDays, n.rentedDays, n.lostRentCents, n.withoutBasisDays], [59, 306, 0, 59])
})

test('Zimmer unter ihrer Wohnung: ein vermietetes Zimmer belegt die Wohnung, das freie Zimmer zählt für sich', () => {
  const units = [unit('W'), unit('Z1', { parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })]
  const tenancies = [
    tenancy('r1', 'Z1', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 40000 }]),
    tenancy('r2', 'Z2', '2024-01-01', '2024-12-31', [{ from: '2024-01', monthlyCents: 30000 }]),
  ]
  const rows = vacancyOfUnits(units, tenancies, YEAR_2025, 365)
  assert.deepEqual(rows.map((r) => [r.unitId, r.room, r.parentId]), [['W', false, null], ['Z1', true, 'W'], ['Z2', true, 'W']])
  assert.deepEqual([only(rows, 'W').vacantDays, only(rows, 'W').rentedDays], [0, 365])
  assert.deepEqual([only(rows, 'Z2').vacantDays, only(rows, 'Z2').lostRentCents], [365, 360000])
  // Dieselbe Regel wie die Belegung am Tag
  assert.equal(statesOn(units, tenancies, '2025-06-01').get('W'), 'rooms')
})

test('ganze Wohnung mit Zimmern frei: geschätzt einmal, mit der Miete der Wohnung; ohne sie mit den Zimmern', () => {
  const units = [unit('W'), unit('Z1', { parentUnitId: 'W' })]
  const withFlat = vacancyOfUnits(units, [
    tenancy('w', 'W', '2023-01-01', '2024-12-31', [{ from: '2023-01', monthlyCents: 90000 }]),
    tenancy('z', 'Z1', '2023-01-01', '2023-12-31', [{ from: '2023-01', monthlyCents: 40000 }]),
  ], YEAR_2025, 365)
  assert.deepEqual([only(withFlat, 'W').lostRentCents, only(withFlat, 'Z1').lostRentCents, only(withFlat, 'Z1').vacantDays, only(withFlat, 'Z1').coveredByFlatDays], [1080000, 0, 365, 365])
  const roomsOnly = vacancyOfUnits(units, [tenancy('z', 'Z1', '2023-01-01', '2024-12-31', [{ from: '2023-01', monthlyCents: 40000 }])], YEAR_2025, 365)
  assert.deepEqual([only(roomsOnly, 'W').lostRentCents, only(roomsOnly, 'W').withoutBasisDays, only(roomsOnly, 'Z1').lostRentCents], [0, 365, 480000])
})

test('gezählter Zeitraum: Kalenderjahr, im laufenden bis heute, ab Eigentumsübergang, vor dem Übergang beim Archivieren', () => {
  assert.deepEqual(countWindow({}, 2025, '2026-03-01'), YEAR_2025)
  assert.deepEqual(countWindow({}, 2026, '2026-03-01'), { from: '2026-01-01', to: '2026-03-01' })
  assert.deepEqual(countWindow({ ownershipTransferOn: '2025-05-01' }, 2025, '2026-03-01'), { from: '2025-05-01', to: '2025-12-31' })
  assert.deepEqual(countWindow({ archivedOn: '2025-10-01' }, 2025, '2026-03-01'), { from: '2025-01-01', to: '2025-09-30' })
  assert.equal(countWindow({ ownershipTransferOn: '2026-05-01' }, 2025, '2026-03-01'), null)
  assert.equal(countWindow({}, 2027, '2026-03-01'), null)
})

test('Durchsicht M1/S1: Zimmer sind mit der vermieteten bzw. selbst genutzten Wohnung belegt, kein Leerstand, keine Schätzung', () => {
  const units = [unit('W'), unit('Z1', { parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })]
  const tenancies = [
    tenancy('z1', 'Z1', '2022-01-01', '2023-12-31', [{ from: '2022-01', monthlyCents: 40000 }]),
    tenancy('z2', 'Z2', '2022-01-01', '2023-12-31', [{ from: '2022-01', monthlyCents: 40000 }]),
    tenancy('w', 'W', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 90000 }]),
  ]
  const rows = vacancyOfUnits(units, tenancies, YEAR_2025, 365)
  for (const id of ['W', 'Z1', 'Z2']) assert.deepEqual([only(rows, id).vacantDays, only(rows, id).rentedDays, only(rows, id).lostRentCents], [0, 365, 0], id)
  assert.equal(statesOn(units, tenancies, '2025-06-01').get('Z1'), 'withFlat')
  const self = vacancyOfUnits([unit('W', { participates: false, selfUsed: true }), unit('Z1', { parentUnitId: 'W' })],
    [tenancy('z1', 'Z1', '2023-01-01', '2024-12-31', [{ from: '2023-01', monthlyCents: 40000 }])], YEAR_2025, 365)
  assert.deepEqual([only(self, 'Z1').selfDays, only(self, 'Z1').vacantDays, only(self, 'Z1').lostRentCents], [365, 0, 0])
})

test('Durchsicht C3/C4: Mietverhältnis mit Ende vor Beginn zählt nicht als Grundlage; Inklusivmiete ist gekennzeichnet', () => {
  const broken = vacancyOfUnits([unit('A')], [
    tenancy('a', 'A', '2025-01-01', '2025-06-30', [{ from: '2025-01', monthlyCents: 50000 }]),
    tenancy('b', 'A', '2025-03-01', '2025-02-01', [{ from: '2025-03', monthlyCents: 90000 }]),
  ], YEAR_2025, 365)
  assert.deepEqual(only(broken, 'A').bases, [{ cents: 50000, tenantName: 'Mieter a', inclusive: false, tenancyId: 'a' }])
  assert.equal(only(broken, 'A').lostRentCents, 6 * 50000)
  const warm = vacancyOfUnits([unit('A')], [tenancy('a', 'A', '2024-01-01', '2024-12-31', [{ from: '2024-01', monthlyCents: 70000 }], { costModel: 'inclusive' })], YEAR_2025, 365)
  assert.deepEqual(only(warm, 'A').bases, [{ cents: 70000, tenantName: 'Mieter a', inclusive: true, tenancyId: 'a' }])
})

test('Leerstandsmiete (#1199): geht ab ihrem Monat der letzten Miete vor, auch mehrere Werte und ohne Mietverhältnis davor', () => {
  const rents = [{ from: '2025-06', monthlyCents: 70000 }, { from: '2025-03', monthlyCents: 65000 }]
  const old = tenancy('t1', 'A', '2020-01-01', '2024-12-31', [{ from: '2020-01', monthlyCents: 50000 }])
  const a = only(vacancyOfUnits([unit('A', { vacancyRents: rents })], [old], YEAR_2025, 365), 'A')
  // Januar und Februar 500 €, März bis Mai 650 €, ab Juni 700 €
  assert.equal(a.lostRentCents, 2 * 50000 + 3 * 65000 + 7 * 70000)
  assert.deepEqual(a.bases, [
    { cents: 50000, tenantName: 'Mieter t1', inclusive: false, tenancyId: 't1' },
    { cents: 65000, tenantName: '', inclusive: false, ownFrom: '2025-03' },
    { cents: 70000, tenantName: '', inclusive: false, ownFrom: '2025-06' },
  ])
  const never = only(vacancyOfUnits([unit('N', { vacancyRents: rents })], [], YEAR_2025, 365), 'N')
  assert.deepEqual([never.lostRentCents, never.withoutBasisDays], [3 * 65000 + 7 * 70000, 59])
  // Ein vermieteter Tag bleibt vermietet
  const rented = only(vacancyOfUnits([unit('A', { vacancyRents: rents })], [{ ...old, end: null }], YEAR_2025, 365), 'A')
  assert.deepEqual([rented.lostRentCents, rented.bases], [0, []])
})

test('Leerstandsmiete (#1199) bei Zimmern: die der Wohnung schätzt die ganz freie Wohnung einmal, sonst schätzen die Zimmer', () => {
  const own = (monthlyCents: number): Partial<Unit> => ({ vacancyRents: [{ from: '2020-01', monthlyCents }] })
  const flat = vacancyOfUnits([unit('W', own(90000)), unit('Z', { parentUnitId: 'W', ...own(40000) })], [], YEAR_2025, 365)
  assert.deepEqual([only(flat, 'W').lostRentCents, only(flat, 'Z').lostRentCents, only(flat, 'Z').coveredByFlatDays], [12 * 90000, 0, 365])
  const room = vacancyOfUnits([unit('W'), unit('Z', { parentUnitId: 'W', ...own(40000) })], [], YEAR_2025, 365)
  assert.deepEqual([only(room, 'W').lostRentCents, only(room, 'Z').lostRentCents], [0, 12 * 40000])
})
