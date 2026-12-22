// Gruppen, von/bis-Filter und gemerkte Ansicht der gemeinsamen Werkzeugzeile (#1139, #1140, Entwurf Schritt 4).
import { describe, expect, test } from 'vitest'
import {
  applyPrepared, applyTable, EMPTY_TABLE_STATE, effectiveTable, groupTable, parseRange, prepareTable, rangeProblem, readStoredTable, serializeTable, showsTools, sortOptions, visibleRanges, type TableSpec, type TableState,
} from './tableView'

type Row = { id: string; name: string; house: string; area: number; rent: number | null; parent?: string }
const rows: Row[] = [
  { id: 'a', name: 'Wohnung 1', house: 'Süd', area: 62.5, rent: 61000 },
  { id: 'b', name: 'Wohnung 2', house: 'Nord', area: 40, rent: null },
  { id: 'c', name: 'Wohnung 3', house: 'Süd', area: 80, rent: 90000 },
  { id: 'd', name: 'Lager', house: '', area: 0, rent: 5000 },
]
const spec: TableSpec<Row> = {
  key: (r) => r.id,
  text: (r) => r.name,
  parent: (r) => r.parent ?? null,
  columns: [
    { id: 'name', label: 'Wohnung', value: (r) => r.name },
    { id: 'area', label: 'Wohnfläche', value: (r) => r.area || null, format: 'area' },
    { id: 'note', label: 'Notiz', value: () => null, in: ['csv'] },
  ],
  groupings: [{ id: 'house', label: 'Objekt', of: (r) => (r.house ? { key: r.house, label: r.house } : null), none: 'Ohne Objekt' }],
  sums: [
    { label: 'Wohnfläche', format: 'area', of: (l) => l.reduce((a, r) => a + r.area, 0) },
    { label: 'Kaltmiete', format: 'cents', of: (l) => l.reduce((a, r) => a + (r.rent ?? 0), 0) },
  ],
  ranges: [
    { id: 'area', label: 'Wohnfläche', unit: 'm²', kind: 'number', value: (r) => r.area || null },
    { id: 'perM2', label: 'Kaltmiete je m²', unit: '€', kind: 'cents', value: (r) => (r.rent !== null && r.area ? r.rent / r.area : null) },
  ],
}
const with_ = (s: Partial<TableState>): TableState => ({ ...EMPTY_TABLE_STATE, ...s })
const groupsOf = (s: Partial<TableState>) => {
  const p = prepareTable(rows, spec)
  const state = with_(s)
  return groupTable(p.spec, state, applyPrepared(p, state))
}

describe('Gruppieren', () => {
  test('ohne Wahl keine Gruppen', () => expect(groupsOf({})).toBeNull())
  test('Kopf mit Anzahl und Summen, ohne Angabe zuletzt, Sortierung innerhalb der Gruppe', () => {
    const g = groupsOf({ group: 'house', sort: { column: 'area', dir: 'desc' } }) ?? []
    expect(g.map((x) => x.label)).toEqual(['Nord', 'Süd', 'Ohne Objekt'])
    expect(g.map((x) => x.rows.map((r) => r.id))).toEqual([['b'], ['c', 'a'], ['d']])
    expect(g[1]?.count).toBe(2)
    expect(g[1]?.sums?.replace(/\u00a0/g, ' ')).toBe('Wohnfläche 142,5 m² · Kaltmiete 1.510,00 €')
  })
  test('gezählt und summiert wird nur, was zu sehen ist; eine leere Gruppe bleibt mit 0 (ausgeblendet)', () => {
    const g = groupsOf({ group: 'house', query: 'wohnung 3' }) ?? []
    expect(g.map((x) => x.count)).toEqual([0, 1, 0])
    expect(g[1]?.sums).toContain('80 m²')
    expect(g[1]?.rows).toHaveLength(2)
  })
  test('die Wohnung eines Zimmers steht nur in dessen Gruppe als Rahmen', () => {
    const list: Row[] = [
      { id: 'w', name: 'Flat', house: 'Süd', area: 1, rent: null },
      { id: 'z', name: 'Zimmer', house: 'Nord', area: 1, rent: null, parent: 'w' },
      { id: 'y', name: 'Zimmer', house: 'Süd', area: 1, rent: null, parent: 'w' },
    ]
    expect([...applyTable(list.slice(0, 2), spec, with_({ group: 'house', query: 'zimmer' })).shown]).toEqual(['z'])
    const both = applyTable(list, spec, with_({ group: 'house', query: 'zimmer' }))
    expect([...both.shown].sort()).toEqual(['w', 'y', 'z'])
    expect([...both.counted].sort()).toEqual(['y', 'z'])
  })
})

describe('von/bis', () => {
  const ids = (s: Partial<TableState>) => [...applyTable(rows, spec, with_(s)).shown].sort()
  test('deutsche Eingabe, Grenzen eingeschlossen, leere Grenze offen, unbekannt fällt heraus', () => {
    expect(ids({ ranges: { area: { from: '62,5', to: '' } } })).toEqual(['a', 'c'])
    expect(ids({ ranges: { area: { from: '', to: '62,5' } } })).toEqual(['a', 'b'])
    expect(ids({ ranges: { area: { from: '', to: ' ' } } })).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Beträge vergleichen, was dasteht (auf Cent gerundet)', () => {
    // 610 / 62,5 = 9,76; 900 / 80 = 11,25
    expect(ids({ ranges: { perM2: { from: '9,76', to: '11,25' } } })).toEqual(['a', 'c'])
    const third: Row[] = [{ id: 'x', name: 'x', house: '', area: 3, rent: 2000 }] // 6,666… steht als 6,67 da
    expect(applyTable(third, spec, with_({ ranges: { perM2: { from: '6,67', to: '' } } })).matching).toBe(1)
  })
  test('eine unlesbare Grenze wirkt nicht und wird gemeldet, ebenso vertauschte Grenzen', () => {
    const area = spec.ranges?.[0] ?? expect.fail()
    expect(parseRange(area, { from: 'abc', to: '70' })).toEqual({ from: null, to: 70 })
    expect(ids({ ranges: { area: { from: 'abc', to: '' } } })).toHaveLength(4)
    expect(rangeProblem(area, { from: 'abc', to: '' })).toContain('Zahl')
    expect(rangeProblem(area, { from: '80', to: '40' })).toContain('kleiner')
    expect(rangeProblem(area, { from: '40', to: '' })).toBeNull()
    // „8,“ auf dem Weg zu „8,5“ gilt als 8; vertauschte Grenzen filtern nicht (Durchsicht S4)
    expect(parseRange(area, { from: '8,', to: '9.' })).toEqual({ from: 8, to: 9 })
    expect(parseRange({ kind: 'cents' }, { from: '8,', to: '' })).toEqual({ from: 800, to: null })
    expect(rangeProblem(area, { from: '8,', to: '' })).toBeNull()
    expect(ids({ ranges: { area: { from: '80', to: '40' } } })).toHaveLength(4)
  })
  test('grenzt ein und zeigt die Werkzeuge auch bei wenigen Zeilen', () => {
    const s = with_({ ranges: { area: { from: '50', to: '' } } })
    expect(applyTable(rows, spec, s).narrowed).toBe(true)
    expect(showsTools(3, s, false)).toBe(true)
    expect(showsTools(3, with_({ group: 'house' }), false)).toBe(true)
    expect(showsTools(3, with_({ ranges: { area: { from: '', to: '' } } }), false)).toBe(false)
  })
  test('angeboten nur, wo sich Werte unterscheiden, oder solange eine Grenze gesetzt ist', () => {
    expect(visibleRanges(rows, spec, EMPTY_TABLE_STATE).map((r) => r.id)).toEqual(['area', 'perM2'])
    expect(visibleRanges(rows.slice(0, 1), spec, EMPTY_TABLE_STATE)).toEqual([])
    expect(visibleRanges(rows.slice(0, 1), spec, with_({ ranges: { area: { from: '3', to: '' } } })).map((r) => r.id)).toEqual(['area'])
  })
})

describe('gemerkt', () => {
  test('Gruppe und Grenzen hin und zurück', () => {
    const s = with_({ group: 'house', ranges: { area: { from: '40', to: '' } } })
    expect(readStoredTable(serializeTable(s))).toEqual(s)
  })
  test('ein alter Stand bleibt lesbar, ein neuer ohne Gruppe sieht aus wie bisher', () => {
    expect(readStoredTable('{"v":1,"sort":{"column":"area","dir":"asc"},"filters":["free"]}')).toEqual({ sort: { column: 'area', dir: 'asc' }, query: '', filters: ['free'] })
    expect(serializeTable(EMPTY_TABLE_STATE)).toBe('{"v":1,"sort":null,"filters":[]}')
  })
  test('Kaputtes und Unbekanntes wirkt nicht', () => {
    const raw = readStoredTable('{"v":1,"group":3,"ranges":{"area":{"from":4},"perM2":"x","weg":{"from":"1","to":""}}}')
    expect(raw).toEqual(with_({ ranges: { weg: { from: '1', to: '' } } }))
    expect(effectiveTable(raw, spec, [])).toEqual(EMPTY_TABLE_STATE)
    expect(effectiveTable(with_({ group: 'weg' }), spec, [])).toEqual(EMPTY_TABLE_STATE)
    // Nach einer Spalte, die nur in der Datei steht, sortiert man nicht
    expect(effectiveTable(with_({ sort: { column: 'note', dir: 'asc' } }), spec, []).sort).toBeNull()
    expect(sortOptions(spec.columns).some((o) => o.label.startsWith('Notiz'))).toBe(false)
  })
})

test('5.000 Zeilen gruppieren und summieren in unter 50 ms', () => {
  const many: Row[] = Array.from({ length: 5000 }, (_, i) => ({ id: `r${i}`, name: `W ${i}`, house: `Haus ${i % 50}`, area: i % 140, rent: i * 10 }))
  const prepared = prepareTable(many, spec)
  const state = with_({ group: 'house', sort: { column: 'name', dir: 'asc' }, ranges: { area: { from: '20', to: '' } } })
  let best = Number.POSITIVE_INFINITY
  // Bis zu 20 Versuche: Eine Lastspitze des Rechners fällt nicht durch, wirklich langsamer Code hält die Grenze nie ein
  for (let run = 0; run < 20 && best >= 50; run++) {
    const start = performance.now()
    groupTable(spec, state, applyPrepared(prepared, state))
    best = Math.min(best, performance.now() - start)
  }
  expect(best).toBeLessThan(50)
})
