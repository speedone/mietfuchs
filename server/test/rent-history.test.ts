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
  // Durchsicht S1: Stichtage, an denen keine Miete eingetragen ist, fallen vorn weg
  assert.deepEqual(noStage.units[0]?.cells.map((c) => c && { rent: c.rentCents, perM2: c.perM2Cents }), [{ rent: 50000, perM2: 1000 }])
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
  assert.deepEqual(r.units.map((u) => u.unitId), ['A', 'B', 'WG', 'Z1', 'Z2'])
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

// Durchsicht zu #1107: S1, S2, C1 bis C6
const plain = (rent: number, from = '2025-01') => [{ from, monthlyCents: rent }]

test('S1: führende Stichtage ohne Miete fallen weg, auch wenn das Mietverhältnis schon lief; ohne jede Miete leer', () => {
  const r = rentHistoryReport({ property, today: '2026-06-01', units: [unit('A', 50)], tenancies: [tenancy('a', 'A', '1998-04-01', null, plain(50000, '2024-01'))] })
  assert.deepEqual(r.columns.map((c) => c.day), ['2024-01-01', '2025-01-01', '2026-01-01', '2026-06-01'])
  const none = rentHistoryReport({ property, today: '2026-06-01', units: [unit('A', 50)], tenancies: [tenancy('a', 'A', '2010-01-01', null, [])] })
  assert.deepEqual(none.columns, [])
  assert.deepEqual(none.units[0]?.cells, [])
})

test('S2, C1: Stellplatz in der Kaltmiete und eine Stufe 0 stehen da, zählen aber nicht im Abstand', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01', units: [unit('A', 50), unit('B', 50), unit('C', 50)],
    tenancies: [
      tenancy('a', 'A', '2025-01-01', null, plain(50000)),
      tenancy('b', 'B', '2025-01-01', null, plain(60000), { parking: 'included' }),
      tenancy('c', 'C', '2025-01-01', null, plain(0)),
    ],
  })
  const b = r.units.find((u) => u.unitId === 'B')?.cells.at(-1) ?? assert.fail('B fehlt')
  assert.equal(b.withParking, true)
  assert.equal(b.inSpread, false)
  assert.equal(r.units.find((u) => u.unitId === 'C')?.cells.at(-1)?.inSpread, false)
  assert.equal(r.units.find((u) => u.unitId === 'A')?.cells.at(-1)?.inSpread, true)
  assert.deepEqual(r.spreads[0]?.cells.at(-1), null, 'nur ein Wert im Abstand')
})

test('C2: die Art gilt je Stichtag; der frühere Laden zählt nicht, die Wohnung behält ihre Jahre', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01',
    units: [unit('A', 50, { kind: 'gewerbe', kindChanges: [{ from: '2025-01-01', kind: 'wohnung' }] }), unit('B', 50), unit('C', 50, { kind: 'wohnung', kindChanges: [{ from: '2026-01-01', kind: 'gewerbe' }] })],
    tenancies: [
      tenancy('a', 'A', '2024-01-01', '2024-12-31', plain(150000, '2024-01')),
      tenancy('a2', 'A', '2025-01-01', null, plain(50000)),
      tenancy('b', 'B', '2024-01-01', null, plain(45000, '2024-01')),
      tenancy('c', 'C', '2024-01-01', null, plain(40000, '2024-01')),
    ],
  })
  assert.deepEqual(r.columns.map((c) => c.day), ['2024-01-01', '2025-01-01', '2026-01-01', '2026-06-01'])
  assert.deepEqual(r.units.find((u) => u.unitId === 'A')?.cells.map((c) => c?.rentCents ?? null), [null, 50000, 50000, 50000])
  assert.deepEqual(r.units.find((u) => u.unitId === 'C')?.cells.map((c) => c?.rentCents ?? null), [40000, 40000, null, null])
  assert.deepEqual(r.spreads[0]?.cells[0], { minCents: 800, maxCents: 900, spreadCents: 100, count: 2 }, '2024 ohne den Laden')
  assert.equal(r.notResidential, 0)
})

test('C3: heute ist der 1. Januar, eine Spalte für den Tag', () => {
  const r = rentHistoryReport({ property, today: '2026-01-01', units: [unit('A', 50)], tenancies: [tenancy('a', 'A', '2025-01-01', null, plain(50000))] })
  assert.deepEqual(r.columns, [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: true }])
})

test('C4: Stufe vor dem Einzugsmonat ist die Neuvermietung, gleicher Betrag ist keine Änderung', () => {
  const lc = (baseRents: RentHistoryTenancy['baseRents']) =>
    rentHistoryReport({ property, today: '2026-06-01', units: [unit('A', 50)], tenancies: [tenancy('a', 'A', '2025-03-15', null, baseRents)] }).units[0]?.lastChange
  assert.deepEqual(lc([{ from: '2025-01', monthlyCents: 50000 }, { from: '2025-03', monthlyCents: 52000 }]), { on: '2025-03-15', kind: 'newTenancy' })
  assert.deepEqual(lc([{ from: '2025-03', monthlyCents: 50000 }, { from: '2025-09', monthlyCents: 50000, reason: 'staggered' }]), { on: '2025-03-15', kind: 'newTenancy' })
  assert.deepEqual(lc([{ from: '2025-03', monthlyCents: 50000 }, { from: '2025-09', monthlyCents: 52000, reason: 'index' }, { from: '2026-01', monthlyCents: 52000 }]), { on: '2025-09-01', kind: 'index' })
})

test('C5: Zimmer unter ihrer Wohnung, Namen in deutscher Reihenfolge', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01',
    units: [unit('Z2', 15, { name: 'Zimmer 2', parentUnitId: 'WG' }), unit('Ö', 50, { name: 'Öko' }), unit('WG', 90, { name: 'Dach' }), unit('Z1', 15, { name: 'Zimmer 1', parentUnitId: 'WG' }), unit('Z', 50, { name: 'Zaun' })],
    tenancies: [tenancy('o', 'Ö', '2025-01-01', null, plain(50000))],
  })
  assert.deepEqual(r.units.map((u) => u.unitName), ['Dach', 'Zimmer 1', 'Zimmer 2', 'Öko', 'Zaun'])
})

test('C6: vermietet ohne Bewohner (Garage ohne Art) zählt nicht im Abstand', () => {
  const r = rentHistoryReport({
    property, today: '2026-06-01', units: [unit('A', 50), unit('B', 50), unit('G', 18)],
    tenancies: [
      tenancy('a', 'A', '2025-01-01', null, plain(50000), { personHistory: [{ from: '2025-01-01', persons: 2 }] }),
      tenancy('b', 'B', '2025-01-01', null, plain(55000), { personHistory: [{ from: '2025-01-01', persons: 1 }] }),
      tenancy('g', 'G', '2025-01-01', null, plain(9000), { personHistory: [{ from: '2025-01-01', persons: 0 }], persons: 0 }),
    ],
  })
  const g = r.units.find((u) => u.unitId === 'G')?.cells.at(-1) ?? assert.fail('G fehlt')
  assert.equal(g.garageLike, true)
  assert.equal(g.inSpread, false)
  assert.deepEqual(r.spreads[0]?.cells.at(-1), { minCents: 1000, maxCents: 1100, spreadCents: 100, count: 2 })
})

test('erste Stufe nach dem Einzugsmonat: erste erfasste Miete am Tag der Stufe, nicht Neuvermietung', () => {
  const lc = (baseRents: RentHistoryTenancy['baseRents']) =>
    rentHistoryReport({ property, today: '2026-06-01', units: [unit('A', 50)], tenancies: [tenancy('a', 'A', '1998-04-01', null, baseRents)] }).units[0]?.lastChange
  assert.deepEqual(lc([{ from: '2024-01', monthlyCents: 50000 }]), { on: '2024-01-01', kind: 'firstRecorded' })
  assert.deepEqual(lc([{ from: '2024-01', monthlyCents: 50000 }, { from: '2025-01', monthlyCents: 50000 }]), { on: '2024-01-01', kind: 'firstRecorded' })
  assert.deepEqual(lc([{ from: '2024-01', monthlyCents: 50000 }, { from: '2025-01', monthlyCents: 52000, reason: 'comparison' }]), { on: '2025-01-01', kind: 'comparison' })
})

test('Integrationsdurchsicht 0.28 (C5): archiviertes Objekt endet am Tag des Archivierens, keine Spalte „heute“', () => {
  const input = {
    units: [unit('EG', 60)],
    tenancies: [tenancy('a', 'EG', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 60000 }, { from: '2026-09', monthlyCents: 66000, reason: 'comparison' as const }])],
  }
  const r = rentHistoryReport({ property: { ...property, archivedOn: '2026-06-30' }, today: '2027-03-10', ...input })
  assert.deepEqual(r.columns, [
    { day: '2024-01-01', today: false }, { day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-06-30', today: true, archived: true },
  ], 'kein 1. Januar 2027 und kein heute nach dem Übergang')
  assert.equal(r.archivedOn, '2026-06-30')
  const eg = r.units[0] ?? assert.fail('EG fehlt')
  assert.deepEqual(eg.cells.map((c) => c?.rentCents ?? null), [60000, 60000, 60000, 60000], 'die Stufe nach dem Übergang zählt nicht')
  assert.deepEqual(eg.lastChange, { on: '2024-01-01', kind: 'newTenancy' })
  const csv = rentHistoryCsv(r).split('\r\n')
  assert.ok(csv.some((l) => l.startsWith('EG;nein;60;30.06.2026;Mieter a;600,00;10,00;nein;01.01.2024;')), csv.join('\n'))
  // Ohne Archiv oder mit einem Tag nach heute bleibt es bei heute
  assert.equal(rentHistoryReport({ property, today: '2027-03-10', ...input }).columns.at(-1)?.day, '2027-03-10')
  assert.equal(rentHistoryReport({ property, today: '2027-03-10', ...input }).archivedOn, null)
  assert.deepEqual(rentHistoryReport({ property: { ...property, archivedOn: '2027-05-01' }, today: '2027-03-10', ...input }).columns.at(-1), { day: '2027-03-10', today: true })
})
