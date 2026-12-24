// „Kautionen“ (#1145): dieselben Zeilen, Summen und derselbe Satz wie der Reiter im Mietkonto; ausgezogene Mieter mit offener Kaution
// stehen vorn, ohne Buchung steht kein Betrag.
import { expect, test } from 'vitest'
import { depositOverview, depositTotalsText } from './depositOverview'
import { depositTableRows, depositTableSpec } from './depositTable'
import { depositsCsv, depositsPrint, depositsView, type DepositsPart } from './depositsReportView'
import { listCsv } from './listExport'
import { EMPTY_REPORT_FILTER, type GroupingId } from './reportFilter'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'
import type { DepositEntry, Tenancy } from './types'

const TODAY = '2026-12-22'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const tenancy = (id: string, start: string, end: string | null, patch: Partial<Tenancy> = {}): Tenancy => ({ id, unitId: `u-${id}`, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...patch })
const entry = (tenancyId: string, date: string, kind: DepositEntry['kind'], amountCents: number): DepositEntry => ({ id: `${tenancyId}-${date}-${kind}`, tenancyId, date, kind, amountCents, note: null } as unknown as DepositEntry)
const TENANTS = [
  tenancy('a', '2020-01-01', null, { depositCents: 150000, depositForm: 'account' }), tenancy('b', '2018-01-01', '2026-06-30', { depositCents: 90000 }),
  tenancy('c', '2021-01-01', null, { depositCents: 60000, depositStatus: 'erhalten' }), tenancy('d', '2022-01-01', null),
]
const ENTRIES = [entry('a', '2020-01-05', 'received', 100000), entry('b', '2018-01-05', 'received', 90000)]
const part = (id: string, tenancies: Tenancy[], entries: DepositEntry[], patch: Partial<DepositsPart> = {}): DepositsPart => ({
  id, name: `Haus ${id}`, tenancies, overview: depositOverview(tenancies, tenancies.map((t) => ({ id: t.unitId, name: `W ${t.id}` })), entries, TODAY),
  units: new Map(tenancies.map((t) => [t.id, { kind: 'wohnung' as const, areaM2: 50 }])), archivedOn: null, ownedFrom: null, ...patch,
})
const HOUSE = part('A', TENANTS, ENTRIES)
const view = (parts: DepositsPart[], filters: string[] = [], grouping: GroupingId = 'property') => plain(depositsView(parts, { ...EMPTY_REPORT_FILTER, filters }, grouping, parts.length > 1))

test('ein Haus: Zeilen, Summen und Satz wie der Reiter „Kautionen“, die abzurechnende Kaution des Ausgezogenen zuerst', () => {
  const v = view([HOUSE])
  expect(v.rows.map((r) => r.tenancyId)).toEqual(HOUSE.overview.rows.map((r) => r.tenancyId))
  expect(v.total).toBe(plain(depositTotalsText(HOUSE.overview.totals)))
  const [first, second, third] = v.blocks[0]?.table.rows ?? []
  expect(first?.cells[0]?.slice(0, 2)).toEqual(['Mieter b', 'W b, 01.01.2018 bis 30.06.2026'])
  expect(first?.cells.at(-1)).toEqual(['erhalten', 'abrechnen', 'ausgezogen am 30.06.2026, Kaution noch nicht abgerechnet'])
  expect(second?.cells.slice(1, 6).map((c) => c[0])).toEqual(['1.500,00 €', '1.000,00 €', '0,00 €', '0,00 €', '1.000,00 €'])
  // Ohne Buchung kein Betrag
  expect(third?.cells.slice(1, 6).map((c) => c[0])).toEqual(['600,00 €', '-', '-', '-', '-'])
  expect(third?.cells.at(-1)).toContain('keine Kautionsbuchung')
  expect(v.blocks[0]?.table.foot?.map((c) => c[0])).toEqual(['Summe laut Buchungen', '', '1.900,00 €', '0,00 €', '0,00 €', '1.900,00 €', ''])
  expect(v.notes.join(' ')).toContain('Ohne eingetragene Kaution, laufend oder künftig: Mieter d (W d).')
})

test('mehrere Häuser: Summe je Objekt, ohne Buchung ein Strich, Archiviertes nur mit Offenem', () => {
  const v = view([HOUSE, part('B', [TENANTS[2] as Tenancy], []), part('C', [tenancy('x', '2015-01-01', '2020-12-31', { depositCents: 50000, depositStatus: 'zurückgezahlt' })], [], { archivedOn: '2021-01-01' }), part('D', [TENANTS[1] as Tenancy], [ENTRIES[1] as DepositEntry], { archivedOn: '2026-08-01' })])
  expect(v.perProperty?.rows.map((r) => r.cells.map((c) => c[0]))).toEqual([['Haus A', '3', '1.900,00 €', '900,00 €'], ['Haus B', '1', '-', '-'], ['Haus D', '1', '900,00 €', '900,00 €']])
  expect(v.perProperty?.foot?.map((c) => c[0])).toEqual(['Summe über 3 Objekte', '5', '2.800,00 €', '1.800,00 €'])
  expect(v.notes.join(' ')).toContain('Archiviert, laut Mietfuchs liegt dort keine Kaution mehr: Haus C (01.01.2021).')
  expect(v.notes.join(' ')).toContain('Archiviert: Haus D (01.08.2026).')
  expect(view([HOUSE, part('B', [TENANTS[2] as Tenancy], [])]).blocks.map((b) => b.sum)).toEqual(['Stand laut Buchungen 1.900,00 €', 'Ohne Kautionsbuchung'])
  expect(view([HOUSE, part('B', [TENANTS[2] as Tenancy], [])], [], 'status').blocks.map((b) => [b.title, b.table.rows.length])).toEqual([['erhalten', 3], ['teilweise erhalten', 1]])
})

test('gekauft: wo die Kaution eines übernommenen Mieters fehlt, steht der Satz, sonst nicht', () => {
  const has = (p: DepositsPart) => view([p]).notes.some((n) => n.includes('§ 566a BGB'))
  expect(has({ ...HOUSE, ownedFrom: '2021-06-01' })).toBe(true)
  expect(has({ ...HOUSE, ownedFrom: '2010-06-01' })).toBe(false)
  expect(has(part('B', [TENANTS[2] as Tenancy], [], { ownedFrom: '2024-01-01' }))).toBe(false)
})

test('Filter: was fehlt, steht mit Betrag da', () => {
  const v = view([HOUSE], ['deposit:todo'])
  expect(v.rows.map((r) => r.tenancyId)).toEqual(['b'])
  expect(v.hidden).toBe('Nicht enthalten: 2 Kautionen (Stand laut Buchungen 1.000,00 €).')
})

test('die Datei ist die des Reiters, mit mehreren Objekten auch deren Namen; das Blatt hat dieselben Zellen', () => {
  const parts = [{ id: 'A', name: 'Haus A', rows: HOUSE.overview.rows }]
  const spec = depositTableSpec(parts)
  expect(plain(depositsCsv(view([HOUSE])))).toBe(plain(listCsv({ spec, state: EMPTY_TABLE_STATE, result: applyTable(depositTableRows(parts), spec, EMPTY_TABLE_STATE) })))
  const v = view([HOUSE, part('B', [TENANTS[2] as Tenancy], [])])
  expect(depositsCsv(v).trimEnd().split('\r\n')).toHaveLength(5)
  const sheet = plain(depositsPrint(v, []))
  expect(sheet.sections?.[1]?.groups[0]?.rows).toEqual(v.blocks[0]?.table.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(sheet.total).toBe(v.total)
})

test('viele Objekte: die Sätze bleiben kurz', () => {
  const v = view(Array.from({ length: 25 }, (_, i) => part(String(i), TENANTS, ENTRIES, { archivedOn: '2026-05-01', ownedFrom: '2021-06-01' })))
  for (const n of v.notes) expect(n.length, n).toBeLessThan(520)
})

test('archiviert und nicht gezeigt: „keine Kaution mehr“ nur, wo eine erfasst war; laut Stammdaten erhalten bleibt stehen', () => {
  const back = part('C', [tenancy('x', '2015-01-01', '2020-12-31', { depositCents: 50000, depositStatus: 'zurückgezahlt' })], [], { archivedOn: '2021-01-01' })
  const none = part('E', [tenancy('y', '2015-01-01', null)], [], { archivedOn: '2026-02-01' })
  const held = part('G', [TENANTS[2] as Tenancy], [], { archivedOn: '2026-03-01' })
  const v = view([HOUSE, back, none, held])
  expect(v.notes.join(' ')).toContain('Archiviert, laut Mietfuchs liegt dort keine Kaution mehr: Haus C (01.01.2021).')
  expect(v.notes.join(' ')).toContain('Archiviert, keine erhaltene Kaution erfasst: Haus E (01.02.2026).')
  expect(v.notes.join(' ')).not.toContain('nichts mehr offen')
  expect(v.perProperty?.rows.map((r) => r.cells[0]?.[0])).toEqual(['Haus A', 'Haus G'])
})

test('verkauft mit laufendem Mietverhältnis: „etwas zu tun“ zählt die Kaution, die dem Erwerber zu übergeben ist', () => {
  const t = tenancy('v', '2020-01-01', null, { depositCents: 150000 })
  const sold = part('S', [t], [], { archivedOn: '2026-06-30', overview: depositOverview([t], [{ id: 'u-v', name: 'W v' }], [entry('v', '2020-01-05', 'received', 150000)], TODAY, { archivedOn: '2026-06-30', archiveReason: 'verkauft' }) })
  expect(view([sold], ['deposit:todo']).blocks[0]?.table.rows[0]?.cells.at(-1)?.slice(0, 2)).toEqual(['erhalten', 'noch dem Erwerber zu übergeben'])
})

// #1169: Bericht, Blatt und CSV nennen die Übergabe in einer eigenen Spalte; ohne Übergabe bleibt alles, wie es ist
test('dem Erwerber übergeben: eigene Spalte in Tabelle, Fuß, Blatt und Datei, nicht unter „ausgezahlt“', () => {
  const t = tenancy('v', '2020-01-01', null, { depositCents: 150000 })
  const archive = { archivedOn: '2026-06-30', archiveReason: 'verkauft' as const }
  const sold = part('S', [t], [], { archivedOn: '2026-06-30', overview: depositOverview([t], [{ id: 'u-v', name: 'W v' }], [entry('v', '2020-01-05', 'received', 150000), entry('v', '2026-07-01', 'handedOver', 150000)], TODAY, archive) })
  const v = view([sold])
  const table = v.blocks[0]?.table
  const at = table?.columns.findIndex((h) => h.label === 'Dem Erwerber übergeben') ?? -1
  expect(at).toBe(5)
  expect([table?.rows[0]?.cells[4]?.[0], table?.rows[0]?.cells[5]?.[0], table?.rows[0]?.cells[6]?.[0]]).toEqual(['0,00 €', '1.500,00 €', '0,00 €'])
  expect(table?.foot?.map((c) => c[0])).toEqual(['Summe laut Buchungen', '', '1.500,00 €', '0,00 €', '0,00 €', '1.500,00 €', '0,00 €', ''])
  // Der Satz zur Haftung steht einmal darunter, auch auf dem Blatt; in der Datei nur der Status
  expect(table?.rows[0]?.cells.at(-1)?.filter((x) => x !== '')).toEqual(['an den Erwerber übergeben'])
  expect(v.notes.filter((n) => n.includes('Sie haften weiter'))).toHaveLength(1)
  expect(depositsPrint(v, []).notes?.filter((n) => n.includes('Sie haften weiter'))).toHaveLength(1)
  expect(depositsCsv(v)).toContain('an den Erwerber übergeben')
  expect(depositsCsv(v)).not.toContain('haften')
  const [head, line] = plain(depositsCsv(v)).split('\r\n')
  const column = (head ?? '').split(';').findIndex((h) => h.includes('Dem Erwerber übergeben'))
  expect(column).toBeGreaterThan(0)
  expect((line ?? '').split(';')[column]).toContain('1500,00')
  expect(JSON.stringify(depositsPrint(v, []))).toContain('Dem Erwerber übergeben')
  expect(depositsCsv(view([HOUSE]))).not.toContain('Erwerber')
  expect(JSON.stringify(depositsPrint(view([HOUSE]), []))).not.toContain('Erwerber')
  // Mit weiteren Objekten steht das verkaufte nicht mehr in der Liste, der Satz nennt den Grund
  expect(view([HOUSE, sold]).notes.join(' ')).toContain('Archiviert, die Kaution ist dem Erwerber übergeben: Haus S (30.06.2026).')
})

// #1252: nach Bestand, Status und Kautionsart
const MIXED = [
  tenancy('a', '2020-01-01', null, { depositCents: 150000, depositForm: 'account' }), tenancy('b', '2018-01-01', '2024-06-30', { depositCents: 90000, depositForm: 'account' }),
  tenancy('c', '2021-01-01', null, { depositCents: 60000, depositStatus: 'erhalten', depositForm: 'guarantee' }), tenancy('d', '2022-01-01', null, { depositCents: 50000 }),
  tenancy('e', '2016-01-01', '2020-06-30', { depositCents: 40000, depositStatus: 'zurückgezahlt' }), tenancy('f', '2023-01-01', null),
]
const MIXED_ENTRIES = [entry('a', '2020-01-05', 'received', 150000), entry('b', '2018-01-05', 'received', 90000), entry('b', '2024-07-05', 'applied', 20000), entry('b', '2024-07-10', 'refunded', 70000)]
const MIX = part('M', MIXED, MIXED_ENTRIES)
const ids = (filters: string[]) => view([MIX], filters).rows.map((r) => r.tenancyId).sort()

test('Filter „noch bestehend“: was bei Ihnen liegt, auch laut Stammdaten; der Rest ist genannt, Summen und Datei zählen nur das Gezeigte', () => {
  const v = view([MIX], ['depositHeld:yes'])
  expect(v.rows.map((r) => r.tenancyId).sort()).toEqual(['a', 'c'])
  expect(ids(['depositHeld:no'])).toEqual(['b', 'd', 'e'])
  expect(v.total).toContain('1.500,00 €')
  expect(v.hidden).toBe('Nicht enthalten: 3 Kautionen (Stand laut Buchungen 0,00 €).')
  expect(v.notes.join(' ')).toContain('Ohne eingetragene Kaution, laufend oder künftig: Mieter f (W f).')
  expect(depositsCsv(v).trim().split('\r\n')).toHaveLength(3)
  expect(depositsPrint(v, []).notes?.[0]).toBe(v.hidden)
})

test('Filter nach Status und Kautionsart: dieselben Wörter wie die Spalte, mehrere einer Gruppe zusammen, Gruppen miteinander', () => {
  expect(ids(['depositStatus:received'])).toEqual(['a', 'c'])
  expect(ids(['depositStatus:unpaid'])).toEqual(['d'])
  // „abgerechnet“ und „zurückgezahlt“ sind zweierlei, wie in der Spalte
  expect(ids(['depositStatus:accounted'])).toEqual(['b'])
  expect(ids(['depositStatus:returned', 'depositStatus:accounted'])).toEqual(['b', 'e'])
  expect(ids(['depositForm:account'])).toEqual(['a', 'b'])
  expect(ids(['depositForm:none'])).toEqual(['d', 'e'])
  expect(ids(['depositForm:account', 'depositHeld:yes'])).toEqual(['a'])
})
