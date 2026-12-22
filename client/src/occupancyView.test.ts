// Belegung über mehrere Objekte (#1144): Filter, Gruppen nach Objekt und Stand, Blatt und Datei.
import { describe, expect, test } from 'vitest'
import type { Tenancy, Unit } from '../../shared/types.ts'
import { occupancyRows } from './occupancy'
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
  expect(lines[0]).toBe('\ufeffObjekt;Einheit;Zimmer;Art;Fläche (m²);Stand;Mieter;Kaltmiete (EUR);Hinweis')
  expect(lines[1]).toBe('Haus A;Whg 1;;Wohnung;71,5;vermietet;Mieter eins;650,00;vermietet an Mieter eins seit 01.01.2021')
  expect(lines[2]).toBe("Haus A;'=Garage;;Stellplatz oder Garage;;frei;;;vermietet ab 01.02.2027 an Mieter g")
  expect(lines[4]).toBe('Haus A;WG;Zimmer 1;;14;vermietet;Mieter z;;vermietet an Mieter z seit 01.01.2024')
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
  for (const text of [OCCUPANCY_CSV_HEADER, 'vermietet', 'frei', 'selbst genutzt', 'über die Zimmer vermietet', 'mit der Wohnung vermietet']) expect(doc).toContain(`\`${text}\``)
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
