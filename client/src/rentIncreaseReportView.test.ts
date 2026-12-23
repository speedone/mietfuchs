// „Mieterhöhungen im Überblick“ als Bericht (#1145): Zellen, Stände und Summe wie das Fenster ohne Vergleichsmiete und Mindestbetrag.
import { expect, test } from 'vitest'
import type { RentIncreaseOverviewRow } from '../../shared/types.ts'
import { listCsv } from './listExport'
import { EMPTY_REPORT_FILTER, type GroupingId, type ReportFilter } from './reportFilter'
import { increaseState, overviewSpec, overviewViewRows } from './rentIncreaseOverview'
import { rentIncreaseCsv, rentIncreasePrint, rentIncreaseView, type IncreasePart } from './rentIncreaseReportView'
import { applyTable, EMPTY_TABLE_STATE, sumsText } from './tableView'

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const row = (id: string, over: Partial<RentIncreaseOverviewRow> = {}): RentIncreaseOverviewRow => ({
  tenancyId: id, propertyId: 'A', propertyName: 'Haus A', unitId: `u${id}`, unitName: `Whg ${id}`, areaM2: 60, unitKind: null, room: false, tenantName: `Mieter ${id}`, rentKind: 'free', inclusive: false,
  rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01', receivedOn: '2026-12-22', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-03',
  cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 20, reduced: false, modernizationCents: 0, limitCents: 60000 },
  comparisonLimitCents: null, maxCents: null, increaseCents: 10000, rentCapUnknown: false, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0, ...over,
})
const ROWS = [
  row('1'), row('2', { status: 'later', receivedOn: '2027-04-02', areaM2: 90 }), row('3', { status: 'missing', needs: ['rentKind'], cap: null, increaseCents: null }),
  row('4', { status: 'excluded', reason: 'Vertraglich ausgeschlossen.', cap: null, increaseCents: null }), row('5', { status: 'open', openIncrease: { status: 'sent', effectiveFrom: '2027-02' } }),
]
const part = (id: string, rows: RentIncreaseOverviewRow[], notResidential = 0): IncreasePart => ({ id, name: `Haus ${id}`, archivedOn: null, data: { today: '2026-12-22', comparisonCentsPerM2: null, rows, notResidential } })
const view = (parts: IncreasePart[], patch: Partial<ReportFilter> = {}, grouping: GroupingId = 'property') => plain(rentIncreaseView(parts, { ...EMPTY_REPORT_FILTER, ...patch }, grouping, parts.length > 1))

test('ein Haus: Zellen mit Grund, ohne Betrag ein Strich, Summe wie im Fenster', () => {
  const v = view([part('A', ROWS, 1)])
  const cells = v.blocks[0]?.table.rows.map((r) => r.cells.map((c) => c.join(' / '))) ?? []
  expect(cells[0]).toEqual(['Whg 1, 60 m² / Mieter 1', 'Jetzt möglich / Vergleichsmiete nicht geprüft', '500,00 € / 8,33 € je m²', '01.01.2020', 'heute / wirksam ab März 2027', '600,00 € / mit 20 %', '+ 100,00 € / höchstens auf 600,00 €'])
  expect(cells[2]?.slice(-3)).toEqual(['-', '-', '-'])
  expect(cells[2]?.[1]).toContain('Es fehlen: Art der Miete.')
  expect(v.total).toBe('5 Mietverhältnisse, 1 jetzt möglich (höchstens 100,00 € im Monat), 1 später (100,00 €)')
  expect(plain(sumsText(overviewSpec({ all: false }), overviewViewRows(ROWS, null, false)))).toContain('200,00 €')
  expect(v.notes.join(' ')).toContain('Gewerbe, Stellplatz oder Lager')
})

test('mehrere Häuser: Summe je Objekt, ohne Betrag ein Strich; gruppiert nach Stand', () => {
  const v = view([part('A', ROWS), part('B', [row('6', { status: 'excluded', cap: null, increaseCents: null })])])
  expect(v.perProperty?.rows.map((r) => r.cells.map((c) => c[0]))).toEqual([['Haus A', '5', '1', '1', '200,00 €'], ['Haus B', '1', '0', '0', '-']])
  // Der Betrag umfasst jetzt und später mögliche
  expect(v.perProperty?.columns.at(-1)?.label).toBe('Mehrbetrag höchstens im Monat, jetzt und später')
  expect(v.perProperty?.foot?.map((c) => c[0])).toEqual(['Summe über 2 Objekte', '6', '1', '1', '200,00 €'])
  expect(view([part('A', ROWS)], {}, 'status').blocks.map((b) => b.title)).toEqual(['Jetzt möglich', 'Später möglich', 'Angaben fehlen', 'Verlangen offen', 'Nicht möglich oder ausgeschlossen'])
})

test('Filter nach Stand und Fläche, mit der Zahl der weggelassenen', () => {
  expect(view([part('A', ROWS)], { filters: ['increase:now'] })).toMatchObject({ hidden: 'Nicht enthalten: 4 Mietverhältnisse.', rows: [{ tenancyId: '1' }] })
  expect(view([part('A', ROWS)], { ranges: { area: { from: '80', to: '' } } }).rows.map((r) => r.tenancyId)).toEqual(['2'])
})

test('jeder Stand hat genau einen Chip des Fensters', () => {
  const spec = overviewSpec({ all: false })
  for (const r of overviewViewRows(ROWS, null, false)) expect((spec.filters ?? []).filter((f) => f.group === 'Stand' && f.test(r)).map((f) => f.id)).toEqual([increaseState(r)])
})

test('Datei wie im Fenster, Blatt mit denselben Zellen wie der Bildschirm', () => {
  const spec = overviewSpec({ all: false })
  const rows = overviewViewRows(ROWS, null, false)
  const v = view([part('A', ROWS)])
  expect(plain(rentIncreaseCsv(v))).toBe(plain(listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(rows, spec, EMPTY_TABLE_STATE) })))
  expect(rentIncreaseCsv(view([part('A', ROWS), part('B', [])])).split('\r\n')[0]).toMatch(/^\ufeffObjekt;/)
  expect(plain(rentIncreasePrint(v, [])).sections?.[0]?.groups[0]?.rows).toEqual(v.blocks[0]?.table.rows.map((r) => r.cells.map((c) => c.join('\n'))))
})

test('Summe: ohne Betrag keine Klammer, nur Späteres trägt den vollen Wortlaut', () => {
  expect(view([part('A', [ROWS[2] as RentIncreaseOverviewRow])]).total).toBe('1 Mietverhältnis, 0 jetzt möglich')
  expect(view([part('A', [ROWS[1] as RentIncreaseOverviewRow])]).total).toBe('1 Mietverhältnis, 0 jetzt möglich, 1 später (höchstens 100,00 € im Monat)')
})

test('„m²“ steht nie allein in der nächsten Zeile', () => {
  const cells = rentIncreaseView([part('A', ROWS)], EMPTY_REPORT_FILTER, 'none', false).blocks[0]?.table.rows[0]?.cells
  expect(cells?.[0]?.[0]).toBe('Whg 1, 60\u00a0m²')
  expect(cells?.[2]?.[1]).toBe('8,33\u00a0€\u00a0je\u00a0m²')
})

test('#1154 Runde: die Datei trägt dieselbe Spalte wie die des Fensters', () => {
  const rounds = [{ id: 'r', name: 'Mieterhöhung Dezember 2026', createdOn: '2026-12-20', letters: [{ tenancyId: '5', status: 'sent' as const }] }]
  const spec = overviewSpec({ all: false, rounds })
  const own = { ...part('A', ROWS), data: { ...part('A', ROWS).data, rounds } }
  const csv = plain(rentIncreaseCsv(view([own])))
  expect(csv).toBe(plain(listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(overviewViewRows(ROWS, null, false), spec, EMPTY_TABLE_STATE) })))
  expect(csv.split('\r\n').map((l) => l.split(';').at(-1))).toEqual(['Runde', '', '', '', '', 'Mieterhöhung Dezember 2026', ''])
})
