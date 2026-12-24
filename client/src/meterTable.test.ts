// Tabelle der Zähler (#1051, Entwurf Abschnitt 5): Sparte, dann Verbrauch; Suche über Name, Nummer, Zuordnung.
import { assert, expect, test } from 'vitest'
import type { Meter } from '../../shared/types.ts'
import { applyTable, EMPTY_TABLE_STATE, visibleFilters } from './tableView'
import { meterTableSpec, meterTableSpecOf, type MeterTableRow } from './meterTable'

const meter = (id: string, patch: Partial<Meter> = {}): Meter => ({ id, propertyId: 'p', name: id, unitId: null, type: 'kaltwasser', unit: 'm³', ...patch })
const row = (m: Meter, place: string, consumption: number | null): MeterTableRow => ({ meter: m, place, consumption })
const rows: MeterTableRow[] = [
  row(meter('Wasser EG', { meterNumber: 'KW-4711', unitId: 'u1' }), 'EG', 12.5),
  row(meter('Strom Haus', { type: 'strom', unit: 'kWh' }), 'Haus (Hauptzähler)', 900),
  row(meter('Wasser OG', { unitId: 'u2' }), 'OG', null),
  row(meter('Wasser DG', { unitId: 'u3' }), 'DG', 12.25),
  row(meter('Strom Treppe', { type: 'strom', unit: 'kWh' }), 'Haus (Teil des Hauses)', 80),
]
const ids = (list: MeterTableRow[]) => list.map((r) => r.meter.id)

// Die Sparten in der Reihenfolge der Auswahl (Kaltwasser, Warmwasser, Strom …), absteigend umgekehrt
test('Verbrauch sortiert nach Sparte, dann Verbrauch; ohne Verbrauch unten in der Sparte', () => {
  const sort = (dir: 'asc' | 'desc') => ids(applyTable(rows, meterTableSpec, { ...EMPTY_TABLE_STATE, sort: { column: 'consumption', dir } }).rows)
  expect(sort('asc')).toEqual(['Wasser DG', 'Wasser EG', 'Wasser OG', 'Strom Treppe', 'Strom Haus'])
  expect(sort('desc')).toEqual(['Strom Haus', 'Strom Treppe', 'Wasser EG', 'Wasser DG', 'Wasser OG'])
})

test('Suche über Zählernummer und Zuordnung', () => {
  expect(applyTable(rows, meterTableSpec, { ...EMPTY_TABLE_STATE, query: 'kw-4711' }).matching).toBe(1)
  expect(applyTable(rows, meterTableSpec, { ...EMPTY_TABLE_STATE, query: 'hauptzahler' }).matching).toBe(1)
})

test('Chips Sparte nur für vorhandene Sparten', () => {
  const groups = visibleFilters(rows, meterTableSpec.filters ?? [], [])
  expect(groups.map((g) => [g.group, g.chips.map((c) => `${c.label} ${c.count}`)])).toEqual([['Sparte', ['Kaltwasser 3', 'Strom (Allgemein) 2']]])
  expect(applyTable(rows, meterTableSpec, { ...EMPTY_TABLE_STATE, filters: ['type-strom'] }).matching).toBe(2)
})

// Durchsicht Schritt 2, K2: In „Sonstiges“ können m³ und kWh stehen; Verbrauch vergleicht nur gleiche Einheiten.
test('Verbrauch gruppiert innerhalb der Sparte nach Einheit', () => {
  const mixed = [
    row(meter('Gas', { type: 'sonstig', unit: 'm³' }), 'Haus', 900),
    row(meter('PV', { type: 'sonstig', unit: 'kWh' }), 'Haus', 5000),
    row(meter('Gas 2', { type: 'sonstig', unit: 'm³' }), 'Haus', 1200),
  ]
  expect(ids(applyTable(mixed, meterTableSpec, { ...EMPTY_TABLE_STATE, sort: { column: 'consumption', dir: 'asc' } }).rows)).toEqual(['PV', 'Gas', 'Gas 2'])
})

// #1263: Die Marktlokation steht in Suche, Druck und Datei, als letzte Spalte und nur, wenn eine eingetragen ist.
test('Marktlokation: in der Suche, als letzte Spalte in Druck und Datei, ohne eine bleibt alles, wie es war', () => {
  const withMarket = [row(meter('Hausstrom', { type: 'strom', unit: 'kWh', marketLocation: '41373559241' }), 'Haus (Hauptzähler)', 900), ...rows]
  expect(applyTable(withMarket, meterTableSpec, { ...EMPTY_TABLE_STATE, query: '41373559241' }).matching).toBe(1)
  expect(meterTableSpecOf(rows)).toBe(meterTableSpec)
  const columns = meterTableSpecOf(withMarket).columns
  expect(columns.slice(0, -1)).toEqual(meterTableSpec.columns)
  const last = columns.at(-1) ?? assert.fail('keine Spalte')
  expect([last.label, last.in, last.value(withMarket[0] ?? assert.fail()), last.value(rows[0] ?? assert.fail())]).toEqual(['Marktlokation', ['print', 'csv'], '41373559241', null])
})
