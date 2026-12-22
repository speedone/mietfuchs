// Liste drucken und als CSV exportieren (#1140): genau die gezeigte, sortierte und gruppierte Liste aus den Spalten.
import { expect, test } from 'vitest'
import { applyTable, EMPTY_TABLE_STATE, type TableSpec, type TableState } from './tableView'
import { listCsv, listFilename, listPlan, narrowedText } from './listExport'

type Row = { id: string; name: string; house: string; area: number; rent: number | null; from: string; tenant: string }
const rows: Row[] = [
  { id: 'a', name: 'Wohnung 2', house: 'Süd', area: 62.5, rent: 123456, from: '2020-01-31', tenant: '=1+1' },
  { id: 'b', name: 'Wohnung 1', house: 'Nord', area: 40, rent: null, from: '', tenant: 'Müller; "Max"' },
  { id: 'c', name: 'Laden', house: 'Süd', area: 80, rent: -500, from: '2021-02-01', tenant: '' },
]
const spec: TableSpec<Row> = {
  key: (r) => r.id,
  text: (r) => `${r.name} ${r.tenant}`,
  columns: [
    { id: 'name', label: 'Name', value: (r) => r.name },
    { id: 'tenant', label: 'Mieter', value: (r) => r.tenant || null },
    { id: 'area', label: 'Fläche', value: (r) => r.area, format: 'area' },
    { id: 'rent', label: 'Miete', value: (r) => r.rent, format: 'cents' },
    { id: 'rank', label: 'Rang', value: () => 1, in: ['sort'] },
    { id: 'from', label: 'Seit', value: (r) => r.from || null, format: 'date', in: ['print', 'csv'] },
    { id: 'empty', label: 'Leer', value: () => null, in: ['print', 'csv'] },
  ],
  filters: [{ id: 'big', label: 'groß', group: 'Größe', test: (r) => r.area > 50 }],
  groupings: [{ id: 'house', label: 'Objekt', of: (r) => ({ key: r.house, label: r.house }) }],
  sums: [{ label: 'Miete', format: 'cents', of: (l) => l.reduce((a, r) => a + (r.rent ?? 0), 0), note: (l) => (l.some((r) => r.rent === null) ? 'eine nicht erfasst' : null) }],
  ranges: [{ id: 'area', label: 'Fläche', unit: 'm²', kind: 'number', value: (r) => r.area }],
}
const view = (s: Partial<TableState> = {}) => {
  const state = { ...EMPTY_TABLE_STATE, ...s }
  return { spec, state, result: applyTable(rows, spec, state) }
}
const norm = (t: string) => t.replace(/\u00a0/g, ' ')

test('CSV: BOM, Semikolon, CRLF, deutsche Zahlen, Einheit im Kopf, Formelschutz', () => {
  expect(listCsv(view())).toBe('\ufeff' + [
    'Name;Mieter;Fläche (m²);Miete (EUR);Seit;Leer',
    "Wohnung 2;'=1+1;62,5;1234,56;31.01.2020;",
    'Wohnung 1;"Müller; ""Max""";40;;;',
    'Laden;;80;-5,00;01.02.2021;',
  ].join('\r\n') + '\r\n')
})
test('CSV: nur Gezeigtes, in der Reihenfolge der Ansicht, die Gruppe als erste Spalte', () => {
  const csv = listCsv(view({ filters: ['big'], group: 'house', sort: { column: 'name', dir: 'asc' } }))
  expect(csv.split('\r\n').slice(0, 3).map((l) => l.replace('\ufeff', '').split(';').slice(0, 2))).toEqual([['Objekt', 'Name'], ['Süd', 'Laden'], ['Süd', 'Wohnung 2']])
  expect(csv.split('\r\n')).toHaveLength(4)
})
test('Druck: leere Spalten entfallen, Gruppen mit Anzahl und Summe, am Ende die Gesamtsumme', () => {
  const plan = listPlan(view({ group: 'house' }))
  expect(plan.columns.map((c) => c.label)).toEqual(['Name', 'Mieter', 'Fläche', 'Miete', 'Seit'])
  expect(plan.columns.map((c) => c.num)).toEqual([false, false, true, true, false])
  expect(plan.sections[0]?.groups.map((g) => norm(g.head ?? ''))).toEqual(['Nord (1) · Miete 0,00 € (eine nicht erfasst)', 'Süd (2) · Miete 1.229,56 €'])
  expect(plan.sections[0]?.groups[1]?.rows[0]?.cells.map(norm)).toEqual(['Wohnung 2', '=1+1', '62,5 m²', '1.234,56 €', '31.01.2020'])
  expect(norm(plan.total ?? '')).toBe('Miete 1.229,56 € (eine nicht erfasst)')
  expect(plan.count).toBe(3)
  expect(plan.groupedBy).toBe('Objekt')
})
test('Abschnitte: eigene Überschriften, nur ihre gezeigten Zeilen, leere entfallen', () => {
  const v = view({ filters: ['big'] })
  const plan = listPlan(v, [{ title: 'Laufende', rows: [rows[0] as Row, rows[1] as Row] }, { title: 'Frühere', rows: [] }])
  expect(plan.sections.map((s) => [s.title, s.groups[0]?.rows.map((r) => r.key)])).toEqual([['Laufende', ['a']]])
  expect(plan.count).toBe(1)
  expect(listCsv(v, [{ title: 'Laufende', rows: [rows[0] as Row] }]).split('\r\n')).toHaveLength(3)
})
test('Abschnitte: eine Spalte, die nur die Überschrift ihres Teils wiederholt, entfällt auf dem Blatt und bleibt in der Datei', () => {
  const own: TableSpec<Row> = { ...spec, columns: [{ id: 'house', label: 'Haus', value: (r) => r.house, in: ['print', 'csv'] }, ...spec.columns] }
  const v = { ...view(), spec: own }
  const south = rows.filter((r) => r.house === 'Süd')
  const north = rows.filter((r) => r.house === 'Nord')
  const byHouse = [{ title: 'Süd', rows: south }, { title: 'Nord', rows: north }]
  expect(listPlan(v, byHouse).columns.map((c) => c.label)).not.toContain('Haus')
  expect(listPlan(v, [{ title: 'Alle', rows }]).columns.map((c) => c.label)).toContain('Haus')
  expect(listCsv(v, byHouse).split('\r\n')[1]?.split(';')[0]).toBe('Süd')
})
test('der Vermerk nennt Suche, Chips und Grenzen', () => {
  expect(narrowedText(spec, view({ query: ' laden ', filters: ['big'], ranges: { area: { from: '40', to: '' } } }).state)).toBe('Suche „laden“, Filter: groß, Fläche ab 40 m²')
  expect(narrowedText(spec, view({ ranges: { area: { from: '40', to: '60,5' } } }).state)).toBe('Filter: Fläche 40 bis 60,5 m²')
  expect(narrowedText(spec, view({ ranges: { area: { from: 'x', to: '60' } } }).state)).toBe('Filter: Fläche bis 60 m²')
  expect(narrowedText(spec, view().state)).toBe('')
})
test('Dateiname', () => {
  expect(listFilename('Wohnungen', 'Lindenweg 12', '2025')).toBe('Wohnungen-Lindenweg-12-2025.csv')
  expect(listFilename('Mieterhöhungen im Überblick', '')).toBe('Mieterhöhungen-im-Überblick.csv')
})

test('Merkmale stehen im Druckvermerk mit „und“, weil alle zutreffen müssen (#1156)', () => {
  const tags = ['Balkon', 'Dusche'].map((t) => ({ id: t, label: t, group: 'Merkmale', match: 'all' as const, test: () => true }))
  const both = { ...spec, filters: [...(spec.filters ?? []), ...tags] }
  expect(narrowedText(both, view({ filters: ['big', 'Balkon', 'Dusche'] }).state)).toBe('Filter: groß, Balkon und Dusche')
})
