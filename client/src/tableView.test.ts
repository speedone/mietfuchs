// Sortierung, Suche, Filter und gemerkte Ansicht der Tabellen (#1051), als reine Regel ohne Seitenaufbau.
import { describe, expect, test } from 'vitest'
import {
  groupTable, applyPrepared, applyTable, centsSearchText, compareLabel, prepareTable, foldSearch, nextSort, parseStoredTable, serializeTable, showsTools, sortOptions, visibleFilters,
  EMPTY_TABLE_STATE, TOOLS_FROM, type TableSpec, type TableState,
} from './tableView'

type Row = { id: string; name: string; area: number | null; rent: number | null; tenant: string; status: 'rented' | 'free' }
const rows: Row[] = [
  { id: 'a', name: 'Wohnung 10', area: 80, rent: 800, tenant: 'Müller', status: 'rented' },
  { id: 'b', name: 'Wohnung 2', area: 45.5, rent: null, tenant: '', status: 'free' },
  { id: 'c', name: 'Älter', area: null, rent: 500, tenant: 'Straßer', status: 'rented' },
  { id: 'd', name: 'Zaun', area: 80, rent: 600, tenant: 'Öztürk', status: 'free' },
]
const spec: TableSpec<Row> = {
  key: (r) => r.id,
  text: (r) => [r.name, r.tenant].join(' '),
  columns: [
    { id: 'name', label: 'Wohnung', value: (r) => r.name },
    { id: 'area', label: 'Wohnfläche', value: (r) => r.area },
    { id: 'rent', label: 'Kaltmiete', value: (r) => r.rent },
  ],
  filters: [
    { id: 'rented', label: 'Vermietet', group: 'Stand', test: (r) => r.status === 'rented' },
    { id: 'free', label: 'Frei', group: 'Stand', test: (r) => r.status === 'free' },
    { id: 'big', label: 'ab 60 m²', group: 'Größe', test: (r) => (r.area ?? 0) >= 60 },
    { id: 'small', label: 'unter 60 m²', group: 'Größe', test: (r) => r.area !== null && r.area < 60 },
  ],
}
const ids = (state: Partial<TableState>) => {
  const r = applyTable(rows, spec, { ...EMPTY_TABLE_STATE, ...state })
  return r.rows.filter((x) => r.shown.has(x.id)).map((x) => x.id)
}
const order = (state: Partial<TableState>) => applyTable(rows, spec, { ...EMPTY_TABLE_STATE, ...state }).rows.map((r) => r.id)

describe('Sortierung', () => {
  test('ohne Sortierung die Reihenfolge der Seite', () => {
    expect(order({})).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Text deutsch und mit Zahlen in natürlicher Folge', () => {
    expect(order({ sort: { column: 'name', dir: 'asc' } })).toEqual(['c', 'b', 'a', 'd'])
    expect(order({ sort: { column: 'name', dir: 'desc' } })).toEqual(['d', 'a', 'b', 'c'])
    expect(compareLabel('Wohnung 2', 'Wohnung 10')).toBeLessThan(0)
    expect(compareLabel('Älter', 'Zaun')).toBeLessThan(0)
  })
  test('Zahlen numerisch, leere Werte in beiden Richtungen unten, Gleichstand stabil', () => {
    expect(order({ sort: { column: 'area', dir: 'asc' } })).toEqual(['b', 'a', 'd', 'c'])
    expect(order({ sort: { column: 'area', dir: 'desc' } })).toEqual(['a', 'd', 'b', 'c'])
    expect(order({ sort: { column: 'rent', dir: 'desc' } })).toEqual(['a', 'd', 'c', 'b'])
  })
  test('ein leerer Text gilt als leer', () => {
    const spec2: TableSpec<Row> = { ...spec, columns: [{ id: 'tenant', label: 'Mieter', value: (r) => r.tenant }] }
    expect(applyTable(rows, spec2, { ...EMPTY_TABLE_STATE, sort: { column: 'tenant', dir: 'asc' } }).rows.map((r) => r.id)).toEqual(['a', 'd', 'c', 'b'])
    expect(applyTable(rows, spec2, { ...EMPTY_TABLE_STATE, sort: { column: 'tenant', dir: 'desc' } }).rows.map((r) => r.id)).toEqual(['c', 'd', 'a', 'b'])
  })
  test('ein Klick schaltet aufsteigend, absteigend, ursprünglich; eine andere Spalte beginnt aufsteigend', () => {
    expect(nextSort(null, 'area')).toEqual({ column: 'area', dir: 'asc' })
    expect(nextSort({ column: 'area', dir: 'asc' }, 'area')).toEqual({ column: 'area', dir: 'desc' })
    expect(nextSort({ column: 'area', dir: 'desc' }, 'area')).toBeNull()
    expect(nextSort({ column: 'area', dir: 'desc' }, 'rent')).toEqual({ column: 'rent', dir: 'asc' })
  })
  test('eine unbekannte Spalte sortiert nicht', () => {
    expect(order({ sort: { column: 'weg', dir: 'asc' } })).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Optionen für das Feld „Sortieren nach“ enthalten jeden Zustand', () => {
    const options = sortOptions(spec.columns)
    expect(options[0]).toEqual({ value: '', label: 'Ursprüngliche Reihenfolge' })
    expect(options.map((o) => o.value)).toEqual(['', 'name:asc', 'name:desc', 'area:asc', 'area:desc', 'rent:asc', 'rent:desc'])
    expect(options.find((o) => o.value === 'area:desc')?.label).toBe('Wohnfläche absteigend')
  })
})

// Zweiter Schlüssel (#1051 Schritt 2): Zähler nach Sparte, dann Verbrauch; leere zweite Werte unten in ihrer Gruppe.
test('then: bei Gleichstand der zweite Schlüssel in derselben Richtung, leere unten', () => {
  type M = { id: string; type: string; use: number | null }
  const list: M[] = [
    { id: 'a', type: 'Wasser', use: 12.5 }, { id: 'b', type: 'Strom', use: 900 }, { id: 'c', type: 'Wasser', use: null },
    { id: 'd', type: 'Wasser', use: 12.25 }, { id: 'e', type: 'Strom', use: 80 },
  ]
  const s: TableSpec<M> = { key: (m) => m.id, text: (m) => m.type, columns: [{ id: 'use', label: 'Verbrauch', value: (m) => m.type, then: (m) => m.use }] }
  expect(applyTable(list, s, { ...EMPTY_TABLE_STATE, sort: { column: 'use', dir: 'asc' } }).rows.map((m) => m.id)).toEqual(['e', 'b', 'd', 'a', 'c'])
  expect(applyTable(list, s, { ...EMPTY_TABLE_STATE, sort: { column: 'use', dir: 'desc' } }).rows.map((m) => m.id)).toEqual(['a', 'd', 'c', 'b', 'e'])
})

describe('Suche', () => {
  test('jedes Wort muss vorkommen, ohne Groß- und Kleinschreibung', () => {
    expect(ids({ query: 'wohnung' })).toEqual(['a', 'b'])
    expect(ids({ query: 'wohnung 10' })).toEqual(['a'])
    expect(ids({ query: '   ' })).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Umlaute, ß und Akzente zählen wie ihr Grundbuchstabe', () => {
    expect(ids({ query: 'muller' })).toEqual(['a'])
    expect(ids({ query: 'MÜLLER' })).toEqual(['a'])
    expect(ids({ query: 'strasser' })).toEqual(['c'])
    expect(ids({ query: 'oztürk' })).toEqual(['d'])
    expect(foldSearch('CO₂ Straße Café')).toBe('co2 strasse cafe')
    expect(ids({ query: 'mueller' })).toEqual(['a'])
    expect(ids({ query: 'oeztuerk' })).toEqual(['d'])
  })
  test('Beträge in deutscher und technischer Schreibweise', () => {
    expect(centsSearchText(123456)).toBe('1.234,56 1234,56 1234.56')
    expect(centsSearchText(-5)).toBe('-0,05 -0,05 -0.05')
    // Durchsicht K4: „800 €“ und „800€“ finden 800,00 €
    expect(foldSearch('800 €').trim()).toBe(foldSearch('800'))
    expect(foldSearch('800€').trim()).toBe(foldSearch('800'))
    expect(foldSearch(centsSearchText(123456)).includes(foldSearch('1234'))).toBe(true)
  })
  test('die Suche ändert die Reihenfolge nicht', () => {
    expect(applyTable(rows, spec, { ...EMPTY_TABLE_STATE, query: 'wohnung', sort: { column: 'name', dir: 'asc' } }).rows.map((r) => r.id)).toEqual(['c', 'b', 'a', 'd'])
  })
})

describe('Filter-Chips', () => {
  test('in einer Gruppe „oder“, zwischen Gruppen „und“', () => {
    expect(ids({ filters: ['free'] })).toEqual(['b', 'd'])
    expect(ids({ filters: ['free', 'rented'] })).toEqual(['a', 'b', 'c', 'd'])
    expect(ids({ filters: ['free', 'big'] })).toEqual(['d'])
    expect(ids({ filters: ['rented', 'small'] })).toEqual([])
  })
  test('Suche und Filter zusammen, Zahlen im Ergebnis', () => {
    const r = applyTable(rows, spec, { ...EMPTY_TABLE_STATE, filters: ['rented'], query: 'müller' })
    expect([...r.shown]).toEqual(['a'])
    expect(r.total).toBe(4)
    expect(r.matching).toBe(1)
    expect(r.narrowed).toBe(true)
    expect(applyTable(rows, spec, EMPTY_TABLE_STATE).narrowed).toBe(false)
  })
  test('ein unbekannter Filter wirkt nicht', () => {
    expect(ids({ filters: ['weg'] })).toEqual(['a', 'b', 'c', 'd'])
  })
  test('Chips nennen ihre Zahl über alle Zeilen; leere Chips und Gruppen mit einem Chip entfallen', () => {
    const groups = visibleFilters(rows, spec.filters ?? [], [])
    expect(groups.map((g) => [g.group, g.chips.map((c) => `${c.id}:${c.count}`)])).toEqual([
      ['Stand', ['rented:2', 'free:2']],
      ['Größe', ['big:2', 'small:1']],
    ])
    const onlyFree = rows.filter((r) => r.status === 'free')
    expect(visibleFilters(onlyFree, spec.filters ?? [], []).map((g) => g.group)).toEqual(['Größe'])
  })
  test('ein gewählter Chip bleibt stehen, auch ohne Zeilen, damit man ihn abwählen kann', () => {
    const onlyFree = rows.filter((r) => r.status === 'free')
    expect(visibleFilters(onlyFree, spec.filters ?? [], ['rented']).map((g) => [g.group, g.chips.map((c) => c.id)])).toEqual([
      ['Stand', ['rented', 'free']],
      ['Größe', ['big', 'small']],
    ])
  })
})

describe('Zugehörige und festgehaltene Zeilen', () => {
  test('passt ein Zimmer, bleibt seine Wohnung als Kopf stehen, zählt aber nicht als Treffer', () => {
    const withRoom: TableSpec<Row> = { ...spec, parent: (r) => (r.id === 'b' ? 'a' : null) }
    const r = applyTable(rows, withRoom, { ...EMPTY_TABLE_STATE, filters: ['free'] })
    expect([...r.shown].sort()).toEqual(['a', 'b', 'd'])
    expect(r.matching).toBe(2)
  })
  test('eine eben gespeicherte Zeile bleibt zu sehen, auch wenn sie nicht mehr passt', () => {
    const r = applyPrepared(prepareTable(rows, spec), { ...EMPTY_TABLE_STATE, query: 'zaun' }, new Set(['a', 'weg']))
    expect([...r.shown].sort()).toEqual(['a', 'd'])
    expect(r.matching).toBe(1)
  })
})

describe('gemerkte Ansicht', () => {
  test('Sortierung, Filter und Umfang hin und zurück, die Suche nicht', () => {
    const state: TableState = { sort: { column: 'area', dir: 'desc' }, query: 'müller', filters: ['free'], scope: 'all' }
    const raw = serializeTable(state)
    expect(raw).not.toContain('müller')
    expect(parseStoredTable(raw, spec, ['property', 'all'])).toEqual({ ...state, query: '' })
  })
  test('Unbekanntes fällt weg, Kaputtes ergibt die Voreinstellung', () => {
    expect(parseStoredTable(JSON.stringify({ v: 1, sort: { column: 'weg', dir: 'asc' }, filters: ['free', 'weg', 3], scope: 'mars' }), spec, ['property', 'all']))
      .toEqual({ ...EMPTY_TABLE_STATE, filters: ['free'] })
    expect(parseStoredTable(JSON.stringify({ v: 1, sort: { column: 'area', dir: 'quer' } }), spec, [])).toEqual(EMPTY_TABLE_STATE)
    expect(parseStoredTable('{kaputt', spec, [])).toEqual(EMPTY_TABLE_STATE)
    expect(parseStoredTable(null, spec, [])).toEqual(EMPTY_TABLE_STATE)
    expect(parseStoredTable(JSON.stringify({ v: 2, filters: ['free'] }), spec, [])).toEqual(EMPTY_TABLE_STATE)
  })
})

describe('Ruhe bei kleinen Beständen', () => {
  test(`Suche und Chips erst ab ${TOOLS_FROM} Zeilen, oder wenn ein Filter wirkt oder ein Umfang wählbar ist`, () => {
    expect(showsTools(TOOLS_FROM - 1, EMPTY_TABLE_STATE, false)).toBe(false)
    expect(showsTools(TOOLS_FROM, EMPTY_TABLE_STATE, false)).toBe(true)
    expect(showsTools(3, { ...EMPTY_TABLE_STATE, filters: ['free'] }, false)).toBe(true)
    expect(showsTools(3, { ...EMPTY_TABLE_STATE, query: 'x' }, false)).toBe(true)
    expect(showsTools(3, EMPTY_TABLE_STATE, true)).toBe(true)
    // Eine Sortierung allein braucht die Werkzeuge nicht, die Köpfe zeigen sie
    expect(showsTools(3, { ...EMPTY_TABLE_STATE, sort: { column: 'area', dir: 'asc' } }, false)).toBe(false)
    // Eine Seite kann früher anfangen (Wohnungen mit Merkmalen, #1156)
    expect(showsTools(2, EMPTY_TABLE_STATE, false, 2)).toBe(true)
    expect(showsTools(1, EMPTY_TABLE_STATE, false, 2)).toBe(false)
  })
})

describe('Leistung', () => {
  // Wie im Hook: einmal je Bestand vorbereitet, je Eingabe nur `applyPrepared`. Bestes von drei Läufen, weil die volle
  // Testsuite parallel läuft und einzelne Läufe verdrängt werden.
  test('5.000 Zeilen suchen, filtern und sortieren in unter 50 ms', () => {
    const many: Row[] = Array.from({ length: 5000 }, (_, i) => ({
      id: `r${i}`, name: `Wohnung ${i}`, area: (i * 37) % 140, rent: i % 7 === 0 ? null : (i * 53) % 2000, tenant: i % 3 === 0 ? '' : `Mieter ${i}`, status: i % 4 === 0 ? 'free' : 'rented',
    }))
    const prepared = prepareTable(many, spec)
    const state: TableState = { ...EMPTY_TABLE_STATE, query: 'mieter 1', filters: ['rented', 'big'], sort: { column: 'name', dir: 'asc' } }
    let best = Number.POSITIVE_INFINITY
    let matching = 0
    // Bis zu 20 Versuche: Eine Lastspitze des Rechners fällt nicht durch, wirklich langsamer Code hält die Grenze nie ein
    for (let run = 0; run < 20 && best >= 50; run++) {
      const start = performance.now()
      matching = applyPrepared(prepared, state).matching
      best = Math.min(best, performance.now() - start)
    }
    expect(best).toBeLessThan(50)
    expect(matching).toBeGreaterThan(0)
  })

})

// Integrationsdurchsicht S2
test('visible zählt Treffer und festgehaltene Zeilen, nicht die Wohnung nur als Rahmen', () => {
  const rows = [{ id: 'w1', name: 'Wohnung', parent: null }, { id: 'z1', name: 'Zimmer Rot', parent: 'w1' }, { id: 'z2', name: 'Zimmer Blau', parent: 'w1' }]
  const spec: TableSpec<(typeof rows)[number]> = { key: (r) => r.id, text: (r) => r.name, columns: [], parent: (r) => r.parent }
  const state = { sort: null, filters: [], query: 'rot' }
  expect(applyTable(rows, spec, state).visible).toBe(1)
  const pinned = applyPrepared(prepareTable(rows, spec), state, new Set(['z2', 'z1']))
  expect(pinned.visible).toBe(2)
  expect(pinned.shown.size).toBe(3)
})

test('Eine bloße Zahl trifft Beträge, Nummern und Namen, aber kein Datum; ein Datum trifft nur, was danach aussieht', () => {
  const rows = ['12.04.2026 Becker 30,00', '03.12.2026 Wohnung 12 45,00', '2026-12-03 Schulz 12,50', '01.01.2025 Alt 1.204,00', 'Dezember 12/2026 Neu']
  const find = (query: string) => [...applyTable(rows, { key: (r: string) => r, text: (r) => r, columns: [] }, { ...EMPTY_TABLE_STATE, query }).shown].map((r) => rows.indexOf(r))
  expect(find('12')).toEqual([1, 2])
  expect(find('04')).toEqual([3])
  expect(find('12.04')).toEqual([0])
  expect(find('03.12.2026')).toEqual([1])
  expect(find('2026-12')).toEqual([2])
  expect(find('2025')).toEqual([3])
  expect(find('12/2026')).toEqual([4])
  expect(find('becker 30')).toEqual([0])
})

test('Ohne Zeilen grenzt ein gemerkter Filter nichts ein und gruppiert nichts', () => {
  const spec = { key: (r: string) => r, text: (r: string) => r, columns: [], filters: [{ id: 'f', label: 'F', group: 'G', test: () => false }], groupings: [{ id: 'g', label: 'G', of: () => null }] }
  const state = { ...EMPTY_TABLE_STATE, filters: ['f'], group: 'g' }
  const result = applyTable([], spec, state)
  expect(result.narrowed).toBe(false)
  expect(groupTable(spec, state, result)).toBeNull()
})

describe('Gruppe, in der alles zutreffen muss (#1156)', () => {
  type T = { id: string; tags: string[] }
  const list: T[] = [{ id: '1', tags: ['a', 'b'] }, { id: '2', tags: ['a'] }, { id: '3', tags: [] }]
  const filters = ['a', 'b'].map((t) => ({ id: t, label: t, group: 'Merkmale', match: 'all' as const, test: (r: T) => r.tags.includes(t) }))
  test('ein einzelner Chip bleibt, solange er etwas ausblendet; die Gruppe trägt ihr Kennzeichen', () => {
    expect(visibleFilters(list, filters.slice(0, 1), [])).toEqual([{ group: 'Merkmale', all: true, chips: [{ id: 'a', label: 'a', count: 2, pressed: false }] }])
    expect(visibleFilters(list.slice(0, 2), filters.slice(0, 1), [])).toEqual([])
    expect(visibleFilters(list, filters, []).map((g) => g.all)).toEqual([true])
  })
})
