// Miete im Verlauf (#1107): Stichtage, Lücken, letzte Änderung, Abstand, CSV. Ohne Server; die Gleichheit mit dem Mietkonto
// prüft api-miete-verlauf.test.ts über die Routen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rentHistoryCsv, rentHistoryReport, type RentHistoryTenancy, type RentHistoryUnitInput } from '../src/rentHistory.ts'
import { RENT_HISTORY_CSV_HEADER } from '../../shared/rentHistory.ts'

const property = { id: 'p', name: 'Haus' }
const unit = (id: string, areaM2: number, more: Partial<RentHistoryUnitInput> = {}): RentHistoryUnitInput => ({ id, propertyId: 'p', name: id, areaM2, ...more })
const tenancy = (id: string, unitId: string, start: string, end: string | null, baseRents: RentHistoryTenancy['baseRents'], more: Partial<RentHistoryTenancy> = {}): RentHistoryTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, start, end, baseRents, ...more,
})

test('Stichtage: 1. Januar ab dem ersten Jahr mit Miete bis heute, dazu heute; Leerstand ist eine Lücke', () => {
  const r = rentHistoryReport({
    property, today: '2026-12-21',
    units: [unit('EG', 60), unit('OG', 80)],
    tenancies: [
      tenancy('a', 'EG', '2023-03-01', '2024-06-30', [{ from: '2023-03', monthlyCents: 60000 }]),
      tenancy('b', 'EG', '2025-02-01', null, [{ from: '2025-02', monthlyCents: 72000 }]),
      tenancy('c', 'OG', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 80000 }, { from: '2026-01', monthlyCents: 84000, reason: 'comparison' }]),
    ],
  })
  assert.deepEqual(r.columns, [
    { day: '2024-01-01', today: false }, { day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-12-21', today: true },
  ], '2023 fällt weg: am 01.01.2023 war nichts vermietet')
  const eg = r.units.find((u) => u.unitId === 'EG') ?? assert.fail('EG fehlt')
  assert.deepEqual(eg.cells.map((c) => c?.rentCents ?? null), [60000, null, 72000, 72000], 'am 01.01.2025 leer: Lücke, keine 0')
  assert.equal(eg.cells[1], null)
  assert.equal(eg.cells[0]?.perM2Cents, 1000)
  assert.deepEqual(eg.lastChange, { on: '2025-02-01', kind: 'newTenancy' })
  const og = r.units.find((u) => u.unitId === 'OG') ?? assert.fail('OG fehlt')
  assert.deepEqual(og.cells.map((c) => c?.perM2Cents ?? null), [1000, 1000, 1050, 1050])
  assert.deepEqual(og.lastChange, { on: '2026-01-01', kind: 'comparison' })
  assert.deepEqual(r.spreads, [{ group: 'flats', cells: [{ minCents: 1000, maxCents: 1000, spreadCents: 0, count: 2 }, null, { minCents: 1050, maxCents: 1200, spreadCents: 150, count: 2 }, { minCents: 1050, maxCents: 1200, spreadCents: 150, count: 2 }] }])
})

test('je m² auf den Cent abgerundet, ohne Stufe im Monat keine Miete, Art fehlt heißt Vereinbarung', () => {
  const r = rentHistoryReport({
    property, today: '2026-05-10',
    units: [unit('W', 75.5)],
    tenancies: [tenancy('a', 'W', '2025-12-15', null, [{ from: '2026-01', monthlyCents: 70000 }, { from: '2026-04', monthlyCents: 71000 }])],
  })
  assert.deepEqual(r.columns.map((c) => c.day), ['2026-01-01', '2026-05-10'])
  const w = r.units[0] ?? assert.fail('keine Einheit')
  assert.equal(w.cells[0]?.perM2Cents, Math.floor((70000 * 100) / 7550))
  assert.deepEqual(w.lastChange, { on: '2026-04-01', kind: 'agreement' })
  const noStage = rentHistoryReport({ property, today: '2026-05-10', units: [unit('W', 50)], tenancies: [tenancy('a', 'W', '2025-01-01', null, [{ from: '2026-03', monthlyCents: 50000 }])] })
  assert.deepEqual(noStage.units[0]?.cells.map((c) => c && { rent: c.rentCents, perM2: c.perM2Cents }), [{ rent: null, perM2: null }, { rent: null, perM2: null }, { rent: 50000, perM2: 1000 }])
})

const ROOMS = { minCents: 1800, maxCents: 2000, spreadCents: 200, count: 2 }
test('Zimmer mit eigenem Abstand, Inklusivmiete nicht im Abstand, Gewerbe fehlt', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01',
    units: [unit('WG', 90), unit('Z1', 15, { parentUnitId: 'WG' }), unit('Z2', 20, { parentUnitId: 'WG' }), unit('A', 50), unit('B', 50), unit('Laden', 100, { kind: 'gewerbe' })],
    tenancies: [
      tenancy('z1', 'Z1', '2025-01-01', null, [{ from: '2025-01', monthlyCents: 30000 }]),
      tenancy('z2', 'Z2', '2025-01-01', null, [{ from: '2025-01', monthlyCents: 36000 }]),
      tenancy('a', 'A', '2025-01-01', null, [{ from: '2025-01', monthlyCents: 50000 }]),
      tenancy('b', 'B', '2025-01-01', null, [{ from: '2025-01', monthlyCents: 90000 }], { costModel: 'inclusive' }),
      tenancy('l', 'Laden', '2025-01-01', null, [{ from: '2025-01', monthlyCents: 200000 }]),
    ],
  })
  assert.deepEqual(r.units.map((u) => u.unitId), ['WG', 'Z1', 'Z2', 'A', 'B'])
  assert.equal(r.notResidential, 1)
  assert.equal(r.units.find((u) => u.unitId === 'B')?.cells[0]?.inclusive, true)
  assert.deepEqual(r.spreads, [
    { group: 'flats', cells: [null, null, null] },
    { group: 'rooms', cells: [ROOMS, ROOMS, ROOMS] },
  ])
})

test('ohne Miete keine Stichtage; zwei Mietverhältnisse am Stichtag: das jüngste', () => {
  assert.deepEqual(rentHistoryReport({ property, today: '2026-06-01', units: [unit('A', 50)], tenancies: [] }).columns, [])
  const r = rentHistoryReport({
    property, today: '2026-06-01', units: [unit('A', 50)],
    tenancies: [tenancy('alt', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 40000 }]), tenancy('neu', 'A', '2026-01-01', null, [{ from: '2026-01', monthlyCents: 55000 }])],
  })
  assert.equal(r.units[0]?.cells.at(-1)?.tenantName, 'Mieter neu')
})

test('CSV: Kopfzeile, je Einheit und Stichtag mit Miete eine Zeile, Lücken fehlen, Formeln entschärft', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01', units: [unit('=EG', 60.5)],
    tenancies: [tenancy('a', '=EG', '2025-01-01', '2025-12-31', [{ from: '2025-01', monthlyCents: 60500 }]), tenancy('b', '=EG', '2026-03-01', null, [{ from: '2026-03', monthlyCents: 66550 }], { tenantName: '@Neu' })],
  })
  const csv = rentHistoryCsv(r)
  assert.ok(csv.startsWith('\ufeff') && csv.endsWith('\r\n'))
  const lines = csv.slice(1).trimEnd().split('\r\n')
  assert.deepEqual(lines, [
    RENT_HISTORY_CSV_HEADER,
    "'=EG;nein;60,5;01.01.2025;Mieter a;605,00;10,00;nein;;",
    "'=EG;nein;60,5;01.06.2026;'@Neu;665,50;11,00;nein;01.03.2026;Neuvermietung",
  ])
})
