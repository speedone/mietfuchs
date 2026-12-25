// Belegung über mehrere Objekte (#1144): Filter, Gruppen nach Objekt und Stand, Blatt und Datei.
import { describe, expect, test } from 'vitest'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { occupancyRows } from './occupancy'
import { parkingLines } from './occupancyParking'
import { FRAME_NOTE, OCCUPANCY_CSV_HEADER, occupancyCsv, occupancyPrint, occupancyView, type OccupancyPart } from './occupancyView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'

const TODAY = '2026-12-12'
const unit = (id: string, propertyId: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId, name: `Whg ${id}`, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const A: OccupancyPart = { id: 'a', name: 'Haus A', rows: occupancyRows(
  [unit('1', 'a', { kind: 'wohnung', areaM2: 71.5 }), unit('G', 'a', { kind: 'stellplatz', name: '=Garage', areaM2: 0 }), unit('W', 'a', { name: 'WG' }), unit('Z1', 'a', { name: 'Zimmer 1', parentUnitId: 'W', areaM2: 14 }), unit('Z2', 'a', { name: 'Zimmer 2', parentUnitId: 'W', areaM2: 18 })],
  [tenancy('eins', '1', '2021-01-01', null, { baseRents: [{ from: '2021-01', monthlyCents: 65000 }] }), tenancy('z', 'Z1', '2024-01-01', null), tenancy('g', 'G', '2027-02-01', null)], TODAY) }
const B: OccupancyPart = { id: 'b', name: 'Haus B', rows: occupancyRows([unit('B1', 'b', { usageChanges: [{ from: '2020-01-01', usage: 'eigen' }] }), unit('B2', 'b')], [], TODAY) }
const labels = (v: ReturnType<typeof occupancyView>) => v.blocks.map((b) => [b.title, b.rows.map((r) => r.label)])

test('ohne Filter alle Zeilen in der Reihenfolge von heute, je Objekt', () => {
  const v = occupancyView([A, B], EMPTY_REPORT_FILTER, 'property')
  expect(labels(v)).toEqual([['Haus A', A.rows.map((r) => r.name)], ['Haus B', B.rows.map((r) => r.name)]])
  expect(v.counts).toEqual({ units: 7, free: 3 })
})
test('nach Stand: jede Einheit in genau einer Gruppe, ein Zimmer mit seiner Wohnung, die Summe stimmt', () => {
  const v = occupancyView([A, B], EMPTY_REPORT_FILTER, 'status')
  expect(labels(v)).toEqual([
    ['Vermietet', ['Haus A · Whg 1', 'Haus A · WG', 'Haus A · WG · Zimmer 1']],
    ['Selbst genutzt', ['Haus B · Whg B1']],
    ['Frei', ['Haus A · =Garage', 'Haus A · WG · Zimmer 2', 'Haus B · Whg B2']],
  ])
  expect(v.blocks.map((b) => b.sum)).toEqual(['3 Einheiten', '1 Einheit', '3 Einheiten'])
  for (const g of ['none', 'property', 'status'] as const) {
    const x = occupancyView([A, B], EMPTY_REPORT_FILTER, g)
    expect(x.blocks.reduce((n, b) => n + b.counts.units, 0)).toBe(x.counts.units)
    expect(x.blocks.reduce((n, b) => n + b.counts.free, 0)).toBe(x.counts.free)
  }
})
describe('Filter', () => {
  test('nur freie: die Wohnung bleibt als Rahmen ihres freien Zimmers stehen, zählt aber nicht', () => {
    const v = occupancyView([A], filter({ filters: ['free:yes'] }), 'none')
    expect(v.blocks[0]?.rows.map((r) => [r.label, r.frame])).toEqual([['=Garage', false], ['WG', true], ['Zimmer 2', false]])
    expect(v.counts).toEqual({ units: 2, free: 2 })
  })
  test('ohne gewählte Art zählt die Einheit als Wohnung; Fläche 0 ist keine Angabe', () => {
    const count = (f: Partial<ReportFilter>) => occupancyView([A, B], filter(f), 'none').counts.units
    expect(count({ filters: ['usage:wohnung'] }) + count({ filters: ['usage:stellplatz', 'usage:gewerbe', 'usage:lager'] as string[] })).toBe(7)
    expect(count({ ranges: { area: { from: '', to: '20' } } })).toBe(2)
  })
  test('ein Filter, den der Bericht nicht kennt, ändert nichts', () => {
    expect(occupancyView([A], filter({ filters: ['cost:Grundsteuer', 'alloc:no'] }), 'none')).toEqual(occupancyView([A], EMPTY_REPORT_FILTER, 'none'))
  })
})
test('Datei: feste Köpfe, Objekt in jeder Zeile, Rahmen nicht dabei, Formelschutz', () => {
  const lines = occupancyCsv(occupancyView([A, B], EMPTY_REPORT_FILTER, 'property')).split('\r\n')
  expect(lines[0]).toBe('\ufeffObjekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis;Stellplatz am Mietverhältnis;Stellplatzmiete (EUR)')
  expect(lines[1]).toBe('Haus A;Whg 1;;Wohnung;71,5;vermietet;Mieter eins;650,00;vermietet an Mieter eins seit 01.01.2021;;')
  expect(lines[2]).toBe("Haus A;'=Garage;;Stellplatz oder Garage;;frei;;;vermietet ab 01.02.2027 an Mieter g;;")
  expect(lines[4]).toBe('Haus A;WG;Zimmer 1;;14;vermietet;Mieter z;;vermietet an Mieter z seit 01.01.2024;;')
  expect(lines).toHaveLength(9)
  expect(occupancyCsv(occupancyView([A], filter({ filters: ['free:yes'] }), 'none')).split('\r\n')).toHaveLength(4)
})
test('Blatt: je Gruppe ein Teil, Zahl der Einheiten darunter', () => {
  const sheet = occupancyPrint(occupancyView([A, B], EMPTY_REPORT_FILTER, 'property'), [])
  expect(sheet.sections?.map((s) => s.title)).toEqual(['Haus A (5 Einheiten, 2 frei)', 'Haus B (2 Einheiten, 1 frei)'])
  expect(sheet.total).toBe('7 Einheiten, 3 frei')
})

test('docs/daten-backup.md nennt Kopfzeile und feste Werte der Datei wortgleich', async () => {
  // Ohne Typen von Node im Client: der Name des Moduls als Wert, wie in ledgerView.test.ts
  const fsModule = 'node:fs'
  const fs = (await import(/* @vite-ignore */ fsModule)) as { readFileSync: (path: URL, encoding: 'utf8') => string }
  const doc = fs.readFileSync(new URL('../../docs/daten-backup.md', import.meta.url), 'utf8')
  for (const text of [OCCUPANCY_CSV_HEADER, 'vermietet', 'frei', 'selbst genutzt', 'über die Zimmer vermietet', 'mit der Wohnung vermietet', 'später vermietet']) expect(doc).toContain(`\`${text}\``)
})

test('Blatt: ein laufendes Mietverhältnis ohne Kaltmiete steht als „nicht erfasst“ da, auch neben einem zweiten', () => {
  const rows = occupancyRows([unit('x', 'a')], [tenancy('m1', 'x', '2021-01-01', null, { baseRents: [{ from: '2021-01', monthlyCents: 50000 }] }), tenancy('m2', 'x', '2020-01-01', null)], TODAY)
  const cells = occupancyPrint(occupancyView([{ id: 'a', name: 'A', rows }], EMPTY_REPORT_FILTER, 'none'), []).sections?.[0]?.groups[0]?.rows[0]
  expect(cells?.at(-1)?.replace(/\u00a0/g, ' ')).toBe('500,00 €\nnicht erfasst')
})
test('nur freie: „2 freie Einheiten von 5“, und ein Satz zur Wohnung, die nur wegen ihres Zimmers dasteht', () => {
  const v = occupancyView([A], filter({ filters: ['free:yes'] }), 'none')
  expect(v.sum).toBe('2 freie Einheiten von 5')
  const sheet = occupancyPrint(v, [])
  expect(sheet.total).toBe('2 freie Einheiten von 5')
  expect(sheet.notes).toContain(FRAME_NOTE)
  expect(occupancyPrint(occupancyView([A], EMPTY_REPORT_FILTER, 'none'), []).notes).not.toContain(FRAME_NOTE)
  expect(occupancyView([A, B], filter({ filters: ['free:yes'] }), 'property').blocks.map((b) => b.sum)).toEqual(['2 freie Einheiten von 5', '1 freie Einheit von 2'])
})

// #1276: Posten am Mietverhältnis, die keine Einheit sind
const UNITS = [unit('1', 'c'), unit('2', 'c'), unit('3', 'c'), unit('G', 'c', { name: 'Garage 1', kind: 'stellplatz', areaM2: 0 })]
const TENANCIES = [
  tenancy('p', '1', '2021-01-01', null, { baseRents: [{ from: '2021-01', monthlyCents: 65000 }], parking: 'separate', parkingLabel: '=P1', parkingRents: [{ from: '2021-01', monthlyCents: 5000 }] }),
  tenancy('q', '2', '2022-01-01', null, { baseRents: [{ from: '2022-01', monthlyCents: 70000 }], parking: 'included' }),
  tenancy('r', '3', '2027-02-01', null, { parking: 'included', parkingLabel: 'P3' }),
]
const C: OccupancyPart = { id: 'c', name: 'Haus C', rows: occupancyRows(UNITS, TENANCIES, TODAY), parking: parkingLines(UNITS, TENANCIES, TODAY) }
const parkingOf = (v: ReturnType<typeof occupancyView>) => v.blocks.map((b) => [b.title, b.parking.map((l) => l.line.tenancyId)])
const spaces = (s: string | undefined) => s?.replace(/\u00a0/g, ' ')

describe('Stellplätze am Mietverhältnis', () => {
  test('ohne Filter stehen sie nur bei ihrer Wohnung, mit „Stellplatz oder Garage“ für sich; als Einheit zählen sie nie', () => {
    const plain = occupancyView([C], EMPTY_REPORT_FILTER, 'none')
    expect([parkingOf(plain), plain.parking, plain.sum]).toEqual([[[null, []]], 0, '4 Einheiten, 2 frei'])
    const v = occupancyView([C], filter({ filters: ['usage:stellplatz'] }), 'none')
    expect(v.blocks[0]?.rows.map((r) => r.label)).toEqual(['Garage 1'])
    expect(parkingOf(v)).toEqual([[null, ['p', 'q', 'r']]])
    expect(v.counts).toEqual({ units: 1, free: 1 })
    expect(v.sum).toBe('1 Einheit, 1 frei, dazu 2 Stellplätze am Mietverhältnis und 1 später vermieteter')
  })
  test('jeder Posten genau einmal: Steht seine Wohnung da, steht er bei ihr', () => {
    const v = occupancyView([C], filter({ filters: ['usage:stellplatz', 'usage:wohnung'] }), 'none')
    expect([v.blocks[0]?.rows.length, v.parking]).toEqual([4, 0])
  })
  test('nur freie und eine Grenze der Fläche lassen sie weg: Ein Posten ist nie frei und hat keine Fläche', () => {
    expect(occupancyView([C], filter({ filters: ['usage:stellplatz', 'free:yes'] }), 'none')).toMatchObject({ parking: 0, sum: '1 freie Einheit von 4' })
    expect(occupancyView([C], filter({ filters: ['usage:stellplatz'], ranges: { area: { from: '0', to: '20' } } }), 'none').parking).toBe(0)
  })
  test('nach Stand: vermietete zu „Vermietet“, spätere in eigener Gruppe, nie unter „Frei“', () => {
    const v = occupancyView([C, A], filter({ filters: ['usage:stellplatz'] }), 'status')
    expect(parkingOf(v)).toEqual([['Vermietet', ['p', 'q']], ['Frei', []], ['Später vermietet', ['r']]])
    expect(v.blocks.map((b) => b.sum)).toEqual(['2 Stellplätze am Mietverhältnis', '2 Einheiten', '1 später vermieteter Stellplatz am Mietverhältnis'])
    expect(v.blocks[0]?.parking[0]?.place).toBe('Haus C · Whg 1')
  })
  test('ein Objekt ohne Stellplatz-Einheit steht mit seinen Posten da', () => {
    const only: OccupancyPart = { ...C, rows: C.rows.filter((r) => r.unitId !== 'G') }
    const v = occupancyView([only], filter({ filters: ['usage:stellplatz'] }), 'property')
    expect(v.blocks.map((b) => [b.title, b.sum])).toEqual([['Haus C', '2 Stellplätze am Mietverhältnis und 1 später vermieteter']])
  })
  test('Datei: eigene Zeile mit der Einheit des Mietverhältnisses, die Miete nur in der Spalte des Stellplatzes', () => {
    const lines = occupancyCsv(occupancyView([C], filter({ filters: ['usage:stellplatz'] }), 'property')).trimEnd().split('\r\n').slice(1)
    expect(lines).toEqual([
      'Haus C;Garage 1;;Stellplatz oder Garage;;frei;;;frei;;',
      "Haus C;Whg 1;;Stellplatz oder Garage;;vermietet;Mieter p;;vermietet an Mieter p seit 01.01.2021;'=P1;50,00",
      'Haus C;Whg 2;;Stellplatz oder Garage;;vermietet;Mieter q;;vermietet an Mieter q seit 01.01.2022, in der Miete enthalten;Stellplatz;',
      'Haus C;Whg 3;;Stellplatz oder Garage;;später vermietet;;;vermietet ab 01.02.2027 an Mieter r, in der Miete enthalten;P3;',
    ])
  })
  test('Datei ohne Filter: Die Zeile der Wohnung nennt Stellplatz und seine Miete, die Kaltmiete bleibt', () => {
    const lines = occupancyCsv(occupancyView([C], EMPTY_REPORT_FILTER, 'property')).split('\r\n')
    expect(lines[1]).toBe("Haus C;Whg 1;;;50;vermietet;Mieter p;650,00;vermietet an Mieter p seit 01.01.2021, mit Stellplatz „=P1“ am Mietverhältnis;'=P1;50,00")
    expect(lines[2]?.endsWith(';Stellplatz;')).toBe(true)
  })
  test('Datei: Ein Zimmer steht in seiner Spalte; ein Posten, der erst später dazukommt, steht noch nicht bei der Wohnung', () => {
    const units = [unit('W', 'd', { name: 'WG' }), unit('Z', 'd', { name: 'Zimmer 1', parentUnitId: 'W' })]
    const tenancies = [tenancy('z', 'Z', '2024-01-01', null, { parking: 'separate', parkingLabel: 'P7', parkingRents: [{ from: '2027-03', monthlyCents: 5000 }] })]
    const part: OccupancyPart = { id: 'd', name: 'Haus D', rows: occupancyRows(units, tenancies, TODAY), parking: parkingLines(units, tenancies, TODAY) }
    const file = (f: Partial<ReportFilter>) => occupancyCsv(occupancyView([part], filter(f), 'property')).trimEnd().split('\r\n')
    expect(file({ filters: ['usage:stellplatz'] })[1]).toBe('Haus D;WG;Zimmer 1;Stellplatz oder Garage;;später vermietet;;;vermietet ab 01.03.2027 an Mieter z;P7;')
    expect(file({})[2]?.endsWith(';;')).toBe(true)
  })
  test('Blatt: dieselben Zeilen und Beträge wie die Seite', () => {
    const cells = (f: Partial<ReportFilter>) => occupancyPrint(occupancyView([C], filter(f), 'none'), []).sections?.[0]?.groups[0]?.rows.map((r) => r.map(spaces))
    expect(cells({ filters: ['usage:stellplatz'] })?.slice(1)).toEqual([
      ['Stellplatz „=P1“\nam Mietverhältnis: Whg 1', 'Stellplatz oder Garage', '', 'vermietet an Mieter p seit 01.01.2021', '50,00 €\nStellplatzmiete'],
      ['Stellplatz\nam Mietverhältnis: Whg 2', 'Stellplatz oder Garage', '', 'vermietet an Mieter q seit 01.01.2022', 'in der Miete enthalten'],
      ['Stellplatz „P3“\nam Mietverhältnis: Whg 3', 'Stellplatz oder Garage', '', 'vermietet ab 01.02.2027 an Mieter r', ''],
    ])
    expect(cells({})?.slice(0, 2).map((r) => r.at(-1))).toEqual(['650,00 €\nStellplatz: 50,00 €', '700,00 €\nStellplatz in der Miete enthalten'])
  })
})

// Durchsicht #1276, S1
describe('ohne gewählte Art und ohne Fläche', () => {
  const part: OccupancyPart = { id: 'e', name: 'Haus E', rows: occupancyRows([
    unit('1', 'e'), unit('H', 'e', { name: 'Stellplatz Hof', areaM2: 0 }), unit('F', 'e', { name: 'Platz 2', areaM2: 0 }), unit('L', 'e', { kind: 'lager', areaM2: 0 }),
    unit('W', 'e', { name: 'WG', areaM2: 0 }), unit('Z', 'e', { name: 'Zimmer', parentUnitId: 'W', areaM2: 0 }),
  ], [tenancy('h', 'H', '2024-01-01', null)], TODAY) }
  const names = (f: string[], ranges?: ReportFilter['ranges']) => occupancyView([part], filter({ filters: f, ...(ranges ? { ranges } : {}) }), 'none').withoutKind.map((x) => x.name)
  test('mit dem Stellplatz-Filter genannt, nicht mitgezählt; Wohnung mit Fläche, andere Art und Zimmer nicht', () => {
    expect(names(['usage:stellplatz'])).toEqual(['Stellplatz Hof', 'Platz 2'])
    const v = occupancyView([part], filter({ filters: ['usage:stellplatz'] }), 'none')
    expect([v.counts.units, v.blocks]).toEqual([0, []])
  })
  test('nur freie: nur die freien; steht die Einheit als Wohnung da oder filtert die Fläche, kein Hinweis', () => {
    expect(names(['usage:stellplatz', 'free:yes'])).toEqual(['Platz 2'])
    expect(names([])).toEqual([])
    expect(names(['usage:stellplatz', 'usage:wohnung'])).toEqual([])
    expect(names(['usage:stellplatz'], { area: { from: '10', to: '' } })).toEqual([])
  })
  test('Blatt: derselbe Satz über den Tabellen, bei mehreren Objekten mit Objekt', () => {
    const f = filter({ filters: ['usage:stellplatz'] })
    expect(occupancyPrint(occupancyView([part, C], f, 'none'), []).intro).toEqual(['Ohne gewählte Art und ohne Fläche, deshalb nicht dabei: Haus E · Stellplatz Hof, Haus E · Platz 2. Ist es ein Stellplatz, wählen Sie das in den Stammdaten an der Einheit bei „Was ist diese Einheit?“.'])
    expect(occupancyPrint(occupancyView([C], f, 'none'), []).intro).toBeUndefined()
  })
})
