// Die Tabelle der Wohnungen (#1051): Werte je Einheit aus der Belegung, Größenklassen, Sortierung nach je m² (#1041).
import { describe, expect, test } from 'vitest'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { applyTable, columnIn, EMPTY_TABLE_STATE, sortOptions } from './tableView'
import { perM2Text, unitChoices, unitTableRows, unitTableSpec } from './unitTable'

const TODAY = '2026-12-19'
const unit = (id: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: id, areaM2: 50, participates: true, ...patch })
const tenancy = (id: string, unitId: string, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2020-01', monthlyCents: 50000 }], ...patch,
})
const spec = unitTableSpec({ all: false, floor: false })

describe('Werte je Einheit', () => {
  const rows = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A',
    units: [unit('w1', { areaM2: 62.5 }), unit('w2'), unit('w3', { areaM2: 0, kind: 'stellplatz' }), unit('w4')],
    tenancies: [
      tenancy('t1', 'w1', { baseRents: [{ from: '2020-01', monthlyCents: 85000 }] }),
      tenancy('t2', 'w2', { start: '2010-01-01', end: '2019-12-31' }),
      tenancy('t3', 'w3', { baseRents: [] }),
      tenancy('t4', 'w4', { start: '2027-02-01' }),
    ],
  }], TODAY)
  const byId = (id: string) => rows.find((r) => r.unit.id === id) ?? expect.fail(`keine Zeile ${id}`)
  test('vermietet: Mieter, Kaltmiete heute, je m², Stand ohne Namen', () => {
    const r = byId('w1')
    expect(r.key).toBe('p1:w1')
    expect(r.tenants).toEqual(['Mieter t1'])
    expect(r.rentCents).toBe(85000)
    expect(r.perM2Cents).toBe(1360)
    expect(perM2Text(r.perM2Cents)).toMatch(/^13,60\s€$/)
    expect(r.statusText).toBe('vermietet seit 01.01.2020')
    expect(r.statusText).not.toContain('Mieter')
  })
  test('frei seit dem Tag nach dem Auszug, ohne Mieter und Miete', () => {
    const r = byId('w2')
    expect(r.tenants).toEqual([])
    expect(r.rentCents).toBeNull()
    expect(r.rentMissing).toBe(false)
    expect(r.free).toBe(true)
    expect(r.statusText).toBe('frei seit 01.01.2020')
  })
  test('ohne Fläche kein Wert je m², ohne erfasste Miete „nicht erfasst“', () => {
    const r = byId('w3')
    expect(r.perM2Cents).toBeNull()
    expect(r.rentMissing).toBe(true)
  })
  test('künftig vermietet: frei, mit dem künftigen Mieter', () => {
    const r = byId('w4')
    expect(r.free).toBe(true)
    expect(r.upcoming).toBe('ab 01.02.2027: Mieter t4')
    expect(r.statusText).toBe('vermietet ab 01.02.2027')
  })
})

// Durchsicht S4: Eine Inklusiv- oder Warmmiete enthält Nebenkosten; je m² neben Nettokaltmieten verfälschte den
// Vergleich (#1041). Die Zeile zeigt die Miete gekennzeichnet, je m² bleibt leer und sortiert unten.
test('Inklusivmiete: gekennzeichnet, ohne Wert je m², findbar', () => {
  const rows = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A',
    units: [unit('w1'), unit('w2')],
    tenancies: [
      tenancy('t1', 'w1', { costModel: 'inclusive', baseRents: [{ from: '2020-01', monthlyCents: 90000 }] }),
      tenancy('t2', 'w2', { heatingModel: 'inclusive', baseRents: [{ from: '2020-01', monthlyCents: 70000 }] }),
    ],
  }], TODAY)
  for (const r of rows) {
    expect(r.rentInclusive).toBe(true)
    expect(r.perM2Cents).toBeNull()
  }
  expect(applyTable(rows, spec, { ...EMPTY_TABLE_STATE, query: 'inkl nebenkosten' }).matching).toBe(2)
})

describe('Filter und Sortierung', () => {
  const units = [
    unit('klein', { areaM2: 38 }), unit('a', { areaM2: 65 }), unit('b', { areaM2: 70 }), unit('c', { areaM2: 75 }),
    unit('gross', { areaM2: 120 }), unit('garage', { areaM2: 15, kind: 'stellplatz' }), unit('flat', { areaM2: 90 }),
    unit('zimmer', { areaM2: 18, parentUnitId: 'flat' }),
  ]
  const rows = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A', units,
    tenancies: [
      tenancy('ta', 'a', { baseRents: [{ from: '2020-01', monthlyCents: 65000 }] }),
      tenancy('tb', 'b', { baseRents: [{ from: '2020-01', monthlyCents: 84000 }] }),
      tenancy('tc', 'c', { baseRents: [{ from: '2020-01', monthlyCents: 72000 }] }),
      tenancy('tz', 'zimmer', { baseRents: [{ from: '2020-01', monthlyCents: 40000 }] }),
    ],
  }], TODAY)
  const shown = (state: Partial<typeof EMPTY_TABLE_STATE>) => {
    const r = applyTable(rows, spec, { ...EMPTY_TABLE_STATE, ...state })
    return r.rows.filter((x) => r.shown.has(x.key)).map((x) => x.unit.id)
  }
  test('#1041: Größenklasse 60 bis unter 80 m², dann je m² absteigend', () => {
    expect(shown({ filters: ['size-80'], sort: { column: 'perM2', dir: 'desc' } })).toEqual(['b', 'a', 'c'])
  })
  test('Stellplätze und Zimmer gehören zu keiner Größenklasse', () => {
    expect(shown({ filters: ['size-40'] })).toEqual(['klein'])
  })
  test('passt ein Zimmer, bleibt seine Wohnung stehen; über die Zimmer vermietet zählt als vermietet', () => {
    expect(shown({ filters: ['rented'] })).toEqual(['a', 'b', 'c', 'flat', 'zimmer'])
    expect(shown({ query: 'mieter tz' })).toEqual(['flat', 'zimmer'])
  })
  test('Leerstand: frei', () => {
    expect(shown({ filters: ['free'] })).toEqual(['klein', 'gross', 'garage'])
  })
  test('Suche über Betrag und Objekt', () => {
    expect(shown({ query: '840' })).toEqual(['b'])
    expect(shown({ query: 'haus a 650,00' })).toEqual(['a'])
  })
})

describe('Spalten', () => {
  test('Objekt und Lage nur, wenn gezeigt', () => {
    expect(unitTableSpec({ all: false, floor: false }).columns.filter((c) => columnIn(c, 'sort')).map((c) => c.id)).toEqual(['name', 'area', 'tenant', 'rent', 'perM2', 'status'])
    expect(unitTableSpec({ all: true, floor: true }).columns.filter((c) => columnIn(c, 'sort')).map((c) => c.id)).toEqual(['property', 'name', 'floor', 'area', 'tenant', 'rent', 'perM2', 'status'])
  })
  test('über alle Objekte sind Schlüssel je Objekt eindeutig', () => {
    const rows = unitTableRows([
      { propertyId: 'p1', propertyName: 'A', units: [unit('w1')], tenancies: [] },
      { propertyId: 'p2', propertyName: 'B', units: [unit('w1', { propertyId: 'p2' })], tenancies: [] },
    ], TODAY)
    expect(rows.map((r) => r.key)).toEqual(['p1:w1', 'p2:w1'])
  })
})

// Durchsicht K1: Das Feld „Sortieren nach“ (am Handy) nennt die Spalten wie ihre Köpfe.
test('Sortieren nach: dieselben Namen wie die Spaltenköpfe', () => {
  const labels = sortOptions(unitTableSpec({ all: true, floor: true }).columns).map((o) => o.label)
  expect(labels).toContain('Name aufsteigend')
  expect(labels).toContain('Kaltmiete heute absteigend')
  expect(labels).toContain('Kaltmiete je m² absteigend')
})

// Durchsicht K6: Innerhalb desselben Stands nach Namen (natürliche Reihenfolge), nicht in der Reihenfolge der Erfassung.
test('Stand sortiert innerhalb des Stands nach Namen', () => {
  const rows = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A',
    units: [unit('W10'), unit('W2'), unit('W1'), unit('W3')],
    tenancies: [tenancy('a', 'W10'), tenancy('b', 'W2'), tenancy('c', 'W3', { start: '2010-01-01', end: '2019-12-31' })],
  }], TODAY)
  const sorted = applyTable(rows, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'status', dir: 'asc' } }).rows.map((r) => r.unit.id)
  expect(sorted).toEqual(['W2', 'W10', 'W1', 'W3'])
})

// Integrationsdurchsicht, Kann: Inklusiv- und Warmmieten sortieren in „Kaltmiete heute“ wie in „je m²“ ans Ende, in
// beiden Richtungen, statt zwischen den Nettokaltmieten.
test('Inklusivmiete steht beim Sortieren nach Kaltmiete am Ende', () => {
  const rows = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A',
    units: [unit('a'), unit('b'), unit('c')],
    tenancies: [
      tenancy('t1', 'a', { baseRents: [{ from: '2020-01', monthlyCents: 40000 }] }),
      tenancy('t2', 'b', { costModel: 'inclusive', baseRents: [{ from: '2020-01', monthlyCents: 90000 }] }),
      tenancy('t3', 'c', { baseRents: [{ from: '2020-01', monthlyCents: 60000 }] }),
    ],
  }], TODAY)
  const order = (dir: 'asc' | 'desc') => applyTable(rows, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'rent', dir } }).rows.map((r) => r.unit.id)
  expect(order('asc')).toEqual(['a', 'c', 'b'])
  expect(order('desc')).toEqual(['c', 'a', 'b'])
})

// Integrationsdurchsicht, Kann: Laufen zwei Mietverhältnisse zugleich (WG ohne Zimmer, Überschneidung, #204), zählt die
// Wohnung beide Mieten: zusammen als Kaltmiete und je m², einzeln in der Reihenfolge der Mieter.
test('zwei laufende Mietverhältnisse: beide Mieten, zusammen und einzeln', () => {
  const [r] = unitTableRows([{
    propertyId: 'p1', propertyName: 'Haus A',
    units: [unit('w', { areaM2: 80 })],
    tenancies: [
      tenancy('t1', 'w', { baseRents: [{ from: '2020-01', monthlyCents: 40000 }] }),
      tenancy('t2', 'w', { start: '2021-01-01', baseRents: [{ from: '2021-01', monthlyCents: 36000 }] }),
    ],
  }], TODAY)
  if (!r) return expect.fail('keine Zeile')
  expect(r.tenants).toHaveLength(2)
  expect(r.rentCents).toBe(76000)
  expect(r.perM2Cents).toBe(950)
  expect(r.tenants).toEqual(['Mieter t2', 'Mieter t1'])
  expect(r.rentParts).toEqual([36000, 40000])
})

describe('Merkmale (#1156)', () => {
  const rows = unitTableRows([
    { propertyId: 'p1', propertyName: 'Haus A', units: [unit('w1', { features: ['Balkon', 'Dusche'], rooms: 2 }), unit('w2', { features: ['Balkon'], rooms: 2 }), unit('w3', { rooms: 2 })], tenancies: [tenancy('t1', 'w1')] },
    { propertyId: 'p2', propertyName: 'Haus B', units: [unit('w4', { propertyId: 'p2', features: ['Balkon', 'Dusche', 'Große Küche'], rooms: 3 })], tenancies: [] },
  ], TODAY)
  const all = unitTableSpec({ all: true, floor: false, choices: unitChoices(rows) })
  const ids = (filters: string[], query = '') => { const r = applyTable(rows, all, { ...EMPTY_TABLE_STATE, filters, query }); return r.rows.filter((x) => r.shown.has(x.key)).map((x) => x.unit.id) }
  const chip = (label: string) => all.filters?.find((f) => f.group === 'Merkmale' && f.label === label)?.id ?? expect.fail(label)
  test('mehrere Merkmale müssen alle zutreffen, zusammen mit Stand, Zimmern und Objekt', () => {
    expect(ids([chip('Balkon')])).toEqual(['w1', 'w2', 'w4'])
    expect(ids([chip('Balkon'), chip('Dusche')])).toEqual(['w1', 'w4'])
    expect(ids([chip('Balkon'), chip('Dusche'), 'free'])).toEqual(['w4'])
    expect(ids([chip('Balkon'), 'rooms-2', 'free'])).toEqual(['w2'])
    expect(ids([chip('Dusche'), 'property-p1'])).toEqual(['w1'])
    expect(ids([chip('Dusche'), 'rooms-2', 'rooms-3'])).toEqual(['w1', 'w4'])
  })
  test('die Suche findet Merkmale, auch ohne Umlaut', () => {
    expect(ids([], 'grosse kuche')).toEqual(['w4'])
  })
  test('Druck und CSV haben die Spalte nur, wenn es Merkmale gibt; ohne gibt es auch keinen Filter', () => {
    const column = all.columns.find((c) => c.id === 'features') ?? expect.fail('keine Spalte')
    expect(columnIn(column, 'print') && columnIn(column, 'csv')).toBe(true)
    expect(columnIn(column, 'sort')).toBe(false)
    expect(rows.map((r) => column.value(r))).toEqual(['Balkon, Dusche', 'Balkon', null, 'Balkon, Dusche, Große Küche'])
    expect(spec.columns.some((c) => c.id === 'features')).toBe(false)
    expect(spec.filters?.some((f) => f.group === 'Merkmale')).toBe(false)
  })
})

test('Schlüssel (#1198): in der Suche und als letzte Spalte von Druck und CSV, nur wenn eine Einheit welche hat', () => {
  const rows = (lockKeys?: { kind: string; count: number }[]) => unitTableRows([{ propertyId: 'p1', propertyName: 'Haus A', units: [unit('w1', lockKeys ? { lockKeys } : {})], tenancies: [] }], TODAY)
  const with2 = rows([{ kind: 'Garage', count: 2 }, { kind: 'Keller', count: 1 }])
  const spec = unitTableSpec({ all: false, floor: false, choices: unitChoices(with2) })
  const last = spec.columns.at(-1) ?? expect.fail('keine Spalte')
  const row = with2[0] ?? expect.fail('keine Zeile')
  expect([last.label, last.in, last.value(row)]).toEqual(['Schlüssel', ['print', 'csv'], '2 × Garage, 1 × Keller'])
  expect(spec.text(row)).toContain('Garage')
  expect(unitTableSpec({ all: false, floor: false, choices: unitChoices(rows()) }).columns.some((c) => c.id === 'lockKeys')).toBe(false)
})
