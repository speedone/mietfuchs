// Bericht „Zähler“ (#1262): Tabellen je Zählerart, Hauptzähler oder leere Wohnungen, letzter Stand, Spalten zum Eintragen, Datei.
import { assert, expect, test } from 'vitest'
import { metersCsv, METERS_CSV_HEADER, METERS_VACANT_NOTE, metersPrint, metersView, meterLines, type MetersPart } from './metersReportView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import type { HeatingPlant, Meter, Reading, Tenancy, Unit } from './types'

const TODAY = '2026-12-24'
const unit = (id: string, propertyId: string, name: string): Unit => ({ id, propertyId, name, areaM2: 60, participates: true })
const meter = (id: string, over: Partial<Meter> = {}): Meter => ({ id, propertyId: 'p1', name: id, unitId: null, type: 'strom', unit: 'kWh', ...over })
const reading = (meterId: string, date: string, value: number, over: Partial<Reading> = {}): Reading => ({ id: `${meterId}-${date}`, meterId, date, value, ...over })
const tenancy = (unitId: string, end: string | null): Tenancy => ({ id: `t-${unitId}`, unitId, tenantName: 'Erika', persons: 1, personHistory: [], start: '2020-01-01', end, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
const part = (id: string, name: string, over: Partial<MetersPart>): MetersPart => ({ id, name, units: [], tenancies: [], meters: [], readings: [], plants: [], archivedOn: null, ...over })

const linden = part('p1', 'Lindenweg', {
  units: [unit('eg', 'p1', 'EG'), unit('og', 'p1', 'OG')],
  // Das OG ist seit dem 01.12. leer
  tenancies: [tenancy('eg', null), tenancy('og', '2026-11-30')],
  meters: [
    meter('Strom OG', { unitId: 'og', meterNumber: 'ST-3', marketLocation: '41373559241' }), meter('Strom EG', { unitId: 'eg', meterNumber: 'ST-2' }),
    meter('Treppenlicht', { scope: 'common' }), meter('Hausstrom', { meterNumber: 'ST-1' }), meter('Wasser EG', { unitId: 'eg', type: 'kaltwasser', unit: 'm³' }),
  ],
  readings: [reading('Hausstrom', '2026-12-31', 9999), reading('Hausstrom', '2025-12-31', 1234.5), reading('Hausstrom', '2024-12-31', 1000), reading('Strom OG', '2026-11-30', 77, { estimated: true, estimateReason: 'kein Zugang' })],
})
const hafen = part('p2', 'Hafen', { units: [unit('dg', 'p2', 'DG')], tenancies: [], meters: [meter('Strom HT', { propertyId: 'p2', unitId: 'dg' }), meter('Strom NT', { propertyId: 'p2', unitId: 'dg' })], readings: [reading('Strom HT', '2026-01-01', 5), reading('Strom NT', '2026-02-01', 7)] })
const filter = (...filters: string[]): ReportFilter => ({ ...EMPTY_REPORT_FILTER, filters })
const view = (parts: MetersPart[], f = EMPTY_REPORT_FILTER, over: { grouping?: 'none' | 'property'; removed?: boolean } = {}) =>
  metersView(parts, meterLines(parts, TODAY), f, over.grouping ?? 'none', parts.length > 1, over.removed ?? false)
const names = (v: ReturnType<typeof view>) => v.lines.map((l) => l.meter.name)

test('getrennt nach Zählerart; Hauptzähler zuerst, dann Teil des Hauses, dann die Wohnungen in ihrer Reihenfolge', () => {
  const v = view([linden])
  expect(v.blocks.map((b) => b.tables.map((t) => [t.title, t.table.rows.map((r) => r.cells[0]?.[0])]))).toEqual([[['Kaltwasser', ['Wasser EG']], ['Strom (Allgemein)', ['Hausstrom', 'Treppenlicht', 'Strom EG', 'Strom OG']]]])
  expect(v.blocks[0]?.tables.every((t) => t.table.foot === null)).toBe(true)
})

test('letzter Stand mit Datum: der jüngste bis heute, geschätzt genannt, ohne Ablesung mit Einheit; jedes Zählwerk für sich', () => {
  const by = Object.fromEntries(meterLines([linden, hafen], TODAY).map((l) => [l.meter.name, l.last]))
  expect(by.Hausstrom).toMatchObject({ value: 1234.5, date: '2025-12-31' })
  const cells = view([linden, hafen], filter('meter:strom')).blocks[0]?.tables[0]?.table.rows.map((r) => r.cells.at(-1)?.map((t) => t.replace(/\u00a0/g, ' ')))
  expect(cells).toEqual([['1.234,5 kWh', '31.12.2025'], ['noch nicht abgelesen', 'zählt kWh'], ['noch nicht abgelesen', 'zählt kWh'], ['77 kWh', '30.11.2026, geschätzt'], ['5 kWh', '01.01.2026'], ['7 kWh', '01.02.2026']])
})

test('Prüffrage: alle Stromzähler zweier Häuser in einer Tabelle, danach nur Hauptzähler und leere Wohnungen', () => {
  const all = view([linden, hafen], filter('meter:strom'))
  expect(all.blocks).toHaveLength(1)
  expect(all.blocks[0]?.tables).toHaveLength(1)
  expect(all.blocks[0]?.tables[0]?.table.columns.map((c) => c.label)).toEqual(['Objekt', 'Zähler', 'Zählernummer', 'Marktlokation', 'Zuordnung', 'Letzter Stand'])
  expect(names(all)).toEqual(['Hausstrom', 'Treppenlicht', 'Strom EG', 'Strom OG', 'Strom HT', 'Strom NT'])
  // Beides zusammen ist ein Oder
  const own = view([linden, hafen], filter('meter:strom', 'meterPlace:main', 'meterPlace:vacant'))
  expect(names(own)).toEqual(['Hausstrom', 'Strom OG', 'Strom HT', 'Strom NT'])
  expect(own.blocks[0]?.tables[0]?.table.rows[1]?.cells[4]).toEqual(['OG', 'steht leer'])
  expect(names(view([linden, hafen], filter('meterPlace:main')))).toEqual(['Hausstrom'])
})

test('leer ist, was am Stichtag weder vermietet noch selbst genutzt ist', () => {
  const self = part('p1', 'Haus', { units: [{ ...unit('eg', 'p1', 'EG'), participates: false, selfUsed: true }, unit('og', 'p1', 'OG')], tenancies: [{ ...tenancy('og', null), start: '2027-01-01' }], meters: [meter('a', { unitId: 'eg' }), meter('b', { unitId: 'og' }), meter('c', { unitId: 'weg' })] })
  expect(meterLines([self], TODAY).map((l) => [l.meter.name, l.place])).toEqual([['a', 'occupied'], ['b', 'vacant'], ['c', 'occupied']])
})

test('Zähler der Heizanlage sind keine Hauptzähler; ausgebaute fehlen, außer auf Wunsch', () => {
  const p = part('p1', 'Haus', {
    units: [unit('eg', 'p1', 'EG')], plants: [{ id: 'h1', name: 'Kessel', endsOn: '2025-12-31' } as HeatingPlant, { id: 'h2', name: 'Pumpe' } as HeatingPlant],
    meters: [
      meter('Gas alt', { type: 'sonstig', unit: 'm³', heatingPlantId: 'h1', heatingRole: 'supply' }), meter('Pumpenstrom', { heatingPlantId: 'h2', heatingRole: 'supply' }),
      meter('HKV alt', { type: 'hkv', unit: 'Einheiten', unitId: 'eg' }), meter('HKV neu', { type: 'hkv', unit: 'Einheiten', unitId: 'eg' }),
    ],
    readings: [reading('HKV alt', '2024-12-31', 5), reading('HKV neu', '2024-12-31', 0), reading('HKV neu', '2025-12-31', 9)],
  })
  const v = view([p])
  expect(v.lines.map((l) => [l.meter.name, l.place])).toEqual([['HKV neu', 'vacant'], ['Pumpenstrom', 'plant']])
  expect(v.notes).toContain('Ausgebaute Zähler sind nicht dabei: HKV alt, Gas alt.')
  const all = view([p], EMPTY_REPORT_FILTER, { removed: true })
  expect(names(all)).toEqual(['HKV alt', 'HKV neu', 'Pumpenstrom', 'Gas alt'])
  expect(all.blocks[0]?.tables[0]?.table.rows[0]?.cells[0]).toEqual(['HKV alt', 'ausgebaut'])
})

test('nach Objekt gruppiert je Haus ein Abschnitt; Nutzungsart oder Fläche lässt die Zähler des Hauses weg und sagt es', () => {
  const v = view([linden, hafen, part('p3', 'Neubau', {})], filter('meter:strom'), { grouping: 'property' })
  expect(v.blocks.map((b) => [b.name, b.count])).toEqual([['Lindenweg', '4 Zähler'], ['Hafen', '2 Zähler']])
  expect(view([linden, part('p3', 'Neubau', {})]).notes).toContain('Ohne Zähler und deshalb nicht gezeigt: Neubau.')
  const flats = view([linden], filter('usage:wohnung'))
  expect(names(flats)).toEqual(['Wasser EG', 'Strom EG', 'Strom OG'])
  expect(flats.notes).toContain('Mit einem Filter nach Nutzungsart oder Wohnfläche ohne die Zähler des Hauses.')
})

test('Blatt: auf Wunsch zwei leere Spalten zum Eintragen, sonst dieselben Zellen wie der Bildschirm', () => {
  const v = view([linden], filter('meter:strom'))
  expect(metersPrint(v, [], false).sections?.[0]?.columns?.map((c) => c.label)).toEqual(['Zähler', 'Zählernummer', 'Marktlokation', 'Zuordnung', 'Letzter Stand'])
  const sheet = metersPrint(v, [], true).sections?.[0] ?? assert.fail('kein Teil')
  expect(sheet.columns?.slice(-2)).toEqual([{ label: 'Abgelesen am', fill: true }, { label: 'Neuer Stand', fill: true }])
  expect(sheet.groups[0]?.rows[0]?.slice(-2)).toEqual(['', ''])
})

test('Datei: feste Spalten, Zahlen mit Komma, Belegung und Schätzung als Wort', () => {
  const lines = metersCsv(view([linden], filter('meter:strom'))).split('\r\n')
  expect(lines[0]).toBe(`\ufeff${METERS_CSV_HEADER}`)
  expect(lines[1]).toBe('Lindenweg;Strom (Allgemein);Hausstrom;ST-1;Haus (Hauptzähler);;1234,5;kWh;31.12.2025;;;;')
  expect(lines[4]).toBe('Lindenweg;Strom (Allgemein);Strom OG;ST-3;OG;leer;77;kWh;30.11.2026;ja;;41373559241;')
  expect(METERS_CSV_HEADER.split(';')).toHaveLength(13)
})

// Durchsicht #1267
test('zwei Zimmer gleichen Namens in zwei Wohnungen: Die Zuordnung nennt die Wohnung, auch in der Datei', () => {
  const rooms = ['a', 'b'].flatMap((id) => [unit(id, 'p1', `WG ${id}`), { ...unit(`${id}1`, 'p1', 'Zimmer 1'), parentUnitId: id }])
  const v = view([part('p1', 'Haus', { units: rooms, meters: [meter('S1', { unitId: 'a1' }), meter('S2', { unitId: 'b1' })] })])
  expect(v.blocks[0]?.tables[0]?.table.rows.map((r) => r.cells[2])).toEqual([['Zimmer 1', 'Zimmer von WG a', 'steht leer'], ['Zimmer 1', 'Zimmer von WG b', 'steht leer']])
  expect(metersCsv(v).split('\r\n')[1]).toContain(';Zimmer 1, Zimmer von WG a;leer;')
})

test('„Hauptzähler“ und „Zähler leerer Wohnungen“: ein Allgemeinstromzähler als Teil des Hauses fehlt nicht ohne Hinweis', () => {
  const said = 'Zähler für einen Teil des Hauses sind keine Hauptzähler und deshalb nicht dabei: Treppenlicht. Wählen Sie dazu „Zähler für einen Teil des Hauses“.'
  expect(view([linden], filter('meter:strom', 'meterPlace:main', 'meterPlace:vacant')).notes).toContain(said)
  expect(view([linden], filter('meter:kaltwasser', 'meterPlace:main')).notes).toEqual([])
  expect(view([linden], filter('meterPlace:vacant')).notes).toEqual([])
  const all = view([linden], filter('meter:strom', 'meterPlace:main', 'meterPlace:vacant', 'meterPlace:part'))
  expect(names(all)).toEqual(['Hausstrom', 'Treppenlicht', 'Strom OG'])
  expect(all.notes).toEqual([])
  expect(METERS_VACANT_NOTE).toContain('Teil des Hauses')
})
