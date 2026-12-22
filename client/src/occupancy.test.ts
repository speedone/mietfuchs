// Belegung der Einheiten (#886): Stand heute je Einheit und die Mieter je Einheit, reine Logik.
import { expect, test } from 'vitest'
import { occupancyRows, type OccupancyRow } from './occupancy'
import { occupancyView } from './occupancyView'
import { EMPTY_REPORT_FILTER } from './reportFilter'
import type { Tenancy, Unit } from './types'

// Der Filter steht seit #1144 in der gemeinsamen Leiste (occupancyView.ts); was er stehen lässt, blieb dasselbe.
const filterOccupancy = (rows: readonly OccupancyRow[], f: { freeOnly: boolean; kind: string }): OccupancyRow[] =>
  occupancyView([{ id: 'p', name: 'P', rows }], { ...EMPTY_REPORT_FILTER, filters: [...(f.freeOnly ? ['free:yes'] : []), ...(f.kind !== '' ? [`usage:${f.kind}`] : [])] }, 'none').blocks.flatMap((b) => b.rows.map((l) => l.row))

const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p1', name: id, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const TODAY = '2026-12-12'
const rowOf = (rows: OccupancyRow[], id: string): OccupancyRow => rows.find((r) => r.unitId === id) ?? expect.fail(`keine Zeile für ${id}`)

test('vermietet: Mieter und Beginn, bei einem Ende auch „bis“', () => {
  const rows = occupancyRows([unit('A'), unit('B')], [
    tenancy('t1', 'A', '2021-03-01', null),
    tenancy('t2', 'B', '2020-01-01', '2027-03-31'),
  ], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ status: 'rented', text: 'vermietet an Mieter t1 seit 01.03.2021', free: false })
  expect(rowOf(rows, 'B').text).toBe('vermietet an Mieter t2 seit 01.01.2020, bis 31.03.2027')
})

test('frei: seit dem Tag nach dem Ende des letzten Mietverhältnisses, ohne je eines nur „frei“', () => {
  const rows = occupancyRows([unit('A'), unit('B')], [
    tenancy('alt', 'A', '2015-01-01', '2019-12-31'),
    tenancy('t1', 'A', '2020-01-01', '2026-09-30'),
  ], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ status: 'free', text: 'frei seit 01.10.2026', free: true })
  expect(rowOf(rows, 'B')).toMatchObject({ status: 'free', text: 'frei', free: true })
})

test('Ende am 31.12.: frei ab dem 01.01. des Folgejahrs (UTC, kein Zeitzonenfehler)', () => {
  const rows = occupancyRows([unit('A')], [tenancy('t1', 'A', '2020-01-01', '2025-12-31')], TODAY)
  expect(rowOf(rows, 'A').text).toBe('frei seit 01.01.2026')
})

test('heute ist der letzte Tag: noch vermietet; heute der erste: schon vermietet', () => {
  const rows = occupancyRows([unit('A'), unit('B')], [
    tenancy('t1', 'A', '2020-01-01', TODAY),
    tenancy('t2', 'B', TODAY, null),
  ], TODAY)
  expect(rowOf(rows, 'A').status).toBe('rented')
  expect(rowOf(rows, 'B').text).toBe('vermietet an Mieter t2 seit 12.12.2026')
})

test('künftiges Mietverhältnis: „vermietet ab“, heute frei; nach einem laufenden als Zusatz „danach“', () => {
  const rows = occupancyRows([unit('A'), unit('B')], [
    tenancy('alt', 'A', '2020-01-01', '2026-10-31'),
    tenancy('neu', 'A', '2027-01-01', null),
    tenancy('t2', 'B', '2020-01-01', '2026-12-31'),
    tenancy('t3', 'B', '2027-01-01', null),
  ], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ status: 'upcoming', text: 'vermietet ab 01.01.2027 an Mieter neu', free: true, notes: ['bis dahin frei seit 01.11.2026'] })
  expect(rowOf(rows, 'B')).toMatchObject({ status: 'rented', free: false, notes: ['danach vermietet ab 01.01.2027 an Mieter t3'] })
})

test('selbst genutzt nach der Nutzung der Einheit, ein Wechsel mit Tag; ein Mietverhältnis geht vor', () => {
  const rows = occupancyRows([
    unit('A', { participates: false, selfUsed: true }),
    unit('B', { usageChanges: [{ from: '2026-05-01', usage: 'eigen' }] }),
    unit('C', { participates: false, selfUsed: true }),
  ], [tenancy('t1', 'B', '2020-01-01', '2026-04-30'), tenancy('t2', 'C', '2026-01-01', null)], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ status: 'self', text: 'selbst genutzt', free: false })
  expect(rowOf(rows, 'B')).toMatchObject({ status: 'self', text: 'selbst genutzt seit 01.05.2026' })
  expect(rowOf(rows, 'C').status).toBe('rented')
})

test('Art heute aus der Staffel, ohne gewählte Art keine; ein Zimmer hat die Art seiner Wohnung', () => {
  const rows = occupancyRows([
    unit('A', { kind: 'lager', kindChanges: [{ from: '2026-01-01', kind: 'stellplatz' }] }),
    unit('B'),
    unit('W', { kind: 'wohnung' }),
    unit('Z1', { parentUnitId: 'W' }),
  ], [], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ kind: 'stellplatz', kindLabel: 'Stellplatz oder Garage' })
  expect(rowOf(rows, 'B')).toMatchObject({ kind: null, kindLabel: null })
  expect(rowOf(rows, 'Z1')).toMatchObject({ kind: 'wohnung', room: true, parentId: 'W' })
})

test('Zimmer stehen unter ihrer Wohnung; die Wohnung nennt, wie viele Zimmer vermietet sind', () => {
  const rows = occupancyRows([unit('Z1', { parentUnitId: 'W' }), unit('A'), unit('W'), unit('Z2', { parentUnitId: 'W' })], [
    tenancy('t1', 'Z1', '2024-01-01', null),
  ], TODAY)
  expect(rows.map((r) => r.unitId)).toEqual(['A', 'W', 'Z1', 'Z2'])
  expect(rowOf(rows, 'W')).toMatchObject({ status: 'rooms', text: 'über die Zimmer vermietet, 1 von 2 Zimmern belegt', free: false })
  expect(rowOf(rows, 'Z2').free).toBe(true)
})

test('#1108: ein Zimmer ohne eigenes Mietverhältnis ist mit der Wohnung vermietet bzw. selbst genutzt, nicht frei', () => {
  const units = [unit('W'), unit('Z1', { parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })]
  const whole = occupancyRows(units, [
    tenancy('z1', 'Z1', '2022-01-01', '2023-12-31'),
    tenancy('w', 'W', '2024-01-01', null),
    tenancy('neu', 'Z2', '2027-02-01', null),
  ], TODAY)
  expect(rowOf(whole, 'W')).toMatchObject({ status: 'rented', free: false })
  expect(rowOf(whole, 'Z1')).toMatchObject({ status: 'withFlat', text: 'mit der Wohnung vermietet', free: false, notes: [] })
  expect(rowOf(whole, 'Z2')).toMatchObject({ status: 'withFlat', text: 'mit der Wohnung vermietet', free: false, notes: ['danach vermietet ab 01.02.2027 an Mieter neu'] })
  expect(filterOccupancy(whole, { freeOnly: true, kind: '' })).toEqual([])
  const self = occupancyRows([unit('W', { participates: false, selfUsed: true }), unit('Z1', { parentUnitId: 'W' })], [], TODAY)
  expect(rowOf(self, 'W')).toMatchObject({ status: 'self', free: false })
  expect(rowOf(self, 'Z1')).toMatchObject({ status: 'self', text: 'mit der Wohnung selbst genutzt', free: false })
})

test('Mieter je Einheit: neueste zuerst, Zeitraum und Kaltmiete heute, am Ende bzw. zu Beginn', () => {
  const rows = occupancyRows([unit('A')], [
    tenancy('alt', 'A', '2018-01-01', '2022-06-30', { baseRents: [{ from: '2018-01', monthlyCents: 50000 }, { from: '2021-01', monthlyCents: 55000 }] }),
    tenancy('jetzt', 'A', '2022-07-01', '2026-12-31', { baseRents: [{ from: '2022-07', monthlyCents: 60000 }, { from: '2027-01', monthlyCents: 99900 }] }),
    tenancy('neu', 'A', '2027-01-01', null, { baseRents: [{ from: '2027-01', monthlyCents: 70000 }] }),
    tenancy('ohne', 'A', '2010-01-01', '2017-12-31'),
  ], TODAY)
  expect(rowOf(rows, 'A').tenancies).toEqual([
    { id: 'neu', tenantName: 'Mieter neu', period: 'ab 01.01.2027', state: 'future', rentLabel: 'Kaltmiete zu Beginn', rentCents: 70000, parking: null },
    { id: 'jetzt', tenantName: 'Mieter jetzt', period: '01.07.2022 bis 31.12.2026', state: 'current', rentLabel: 'Kaltmiete heute', rentCents: 60000, parking: null },
    { id: 'alt', tenantName: 'Mieter alt', period: '01.01.2018 bis 30.06.2022', state: 'former', rentLabel: 'Kaltmiete am Ende', rentCents: 55000, parking: null },
    { id: 'ohne', tenantName: 'Mieter ohne', period: '01.01.2010 bis 31.12.2017', state: 'former', rentLabel: 'Kaltmiete am Ende', rentCents: null, parking: null },
  ])
})

test('laufend ohne Ende: „seit“; eine Staffel, die erst später beginnt, nennt ihre erste Stufe', () => {
  const rows = occupancyRows([unit('A')], [tenancy('t', 'A', '2026-11-15', null, { baseRents: [{ from: '2026-12', monthlyCents: 80000 }] })], '2026-11-20')
  expect(rowOf(rows, 'A').tenancies[0]).toMatchObject({ period: 'seit 15.11.2026', rentCents: 80000 })
})

// Ein Stellplatz am Mietverhältnis (#829) ist Freitext ohne Bezug auf eine Einheit: Er steht bei der Wohnung des
// Mietverhältnisses. Ein Stellplatz mit eigenem Mietverhältnis ist eine eigene Einheit und steht für sich.
test('Stellplatz am Mietverhältnis: bei der Wohnung genannt, als eigener Posten mit Betrag', () => {
  const rows = occupancyRows([unit('A'), unit('G', { kind: 'stellplatz' })], [
    tenancy('t1', 'A', '2024-01-01', null, { parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '2024-01', monthlyCents: 5000 }] }),
    tenancy('t2', 'G', '2025-01-01', null),
    tenancy('alt', 'A', '2020-01-01', '2023-12-31', { parking: 'included' }),
  ], TODAY)
  const a = rowOf(rows, 'A')
  expect(a.notes).toEqual(['mit Stellplatz „Garage 3“ am Mietverhältnis'])
  expect(a.tenancies.map((t) => t.parking?.replace(/\u00a0/g, ' '))).toEqual(['Stellplatz „Garage 3“ als eigener Posten: 50,00 €', 'Stellplatz in der Miete enthalten'])
  expect(rowOf(rows, 'G')).toMatchObject({ status: 'rented', kindLabel: 'Stellplatz oder Garage' })
})

test('Filter: nur freie (auch künftig vermietete), nach Art; eine Wohnung bleibt als Kopf ihrer passenden Zimmer', () => {
  const rows = occupancyRows([
    unit('A', { kind: 'wohnung' }),
    unit('B', { kind: 'wohnung' }),
    unit('G', { kind: 'stellplatz' }),
    unit('W', { kind: 'wohnung' }),
    unit('Z1', { parentUnitId: 'W' }),
    unit('Z2', { parentUnitId: 'W' }),
    unit('C'),
  ], [
    tenancy('t1', 'A', '2020-01-01', null),
    tenancy('t2', 'B', '2027-01-01', null),
    tenancy('t3', 'Z1', '2020-01-01', null),
  ], TODAY)
  const ids = (list: OccupancyRow[]) => list.map((r) => r.unitId)
  expect(ids(filterOccupancy(rows, { freeOnly: false, kind: '' }))).toEqual(['A', 'B', 'G', 'W', 'Z1', 'Z2', 'C'])
  expect(ids(filterOccupancy(rows, { freeOnly: true, kind: '' }))).toEqual(['B', 'G', 'W', 'Z2', 'C'])
  expect(ids(filterOccupancy(rows, { freeOnly: false, kind: 'stellplatz' }))).toEqual(['G'])
  // Ohne gewählte Art zählt C als Wohnung (Durchsicht S4)
  expect(ids(filterOccupancy(rows, { freeOnly: true, kind: 'wohnung' }))).toEqual(['B', 'W', 'Z2', 'C'])
})

// Durchsicht #886
test('S2: selbst genutzt mit künftigem Mietverhältnis bleibt heute selbst genutzt, mit Zusatz „danach“', () => {
  const rows = occupancyRows([unit('A', { participates: false, selfUsed: true })], [tenancy('neu', 'A', '2027-02-01', null)], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ status: 'self', text: 'selbst genutzt', free: false, notes: ['danach vermietet ab 01.02.2027 an Mieter neu'] })
})

test('S3: Wohnung mit Zimmern ohne belegtes Zimmer ist frei, Zahl der Zimmer grammatisch; ein künftiges Mietverhältnis bleibt stehen', () => {
  const one = occupancyRows([unit('W'), unit('Z1', { parentUnitId: 'W' })], [], TODAY)
  expect(rowOf(one, 'W')).toMatchObject({ status: 'free', text: 'frei, 0 von 1 Zimmer belegt', free: true })
  const two = occupancyRows([unit('W'), unit('Z1', { parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })], [
    tenancy('alt', 'W', '2018-01-01', '2022-12-31'),
    tenancy('ganz', 'W', '2027-03-01', null),
  ], TODAY)
  expect(rowOf(two, 'W')).toMatchObject({ status: 'upcoming', text: 'vermietet ab 01.03.2027 an Mieter ganz', free: true })
  expect(rowOf(two, 'W').notes).toEqual(['bis dahin frei seit 01.01.2023', '0 von 2 Zimmern belegt'])
  const taken = occupancyRows([unit('W'), unit('Z1', { parentUnitId: 'W' }), unit('Z2', { parentUnitId: 'W' })], [
    tenancy('z', 'Z1', '2024-01-01', null),
    tenancy('ganz', 'W', '2027-03-01', null),
  ], TODAY)
  expect(rowOf(taken, 'W')).toMatchObject({ status: 'rooms', text: 'über die Zimmer vermietet, 1 von 2 Zimmern belegt', free: false })
  expect(rowOf(taken, 'W').notes).toEqual(['vermietet ab 01.03.2027 an Mieter ganz'])
  const single = occupancyRows([unit('W'), unit('Z1', { parentUnitId: 'W' })], [tenancy('z', 'Z1', '2024-01-01', null)], TODAY)
  expect(rowOf(single, 'W').text).toBe('über die Zimmer vermietet, 1 von 1 Zimmer belegt')
})

test('S4: ohne gewählte Art gilt die Einheit beim Filter als Wohnung (wie unitNounOf), die Spalte bleibt leer', () => {
  const rows = occupancyRows([unit('A'), unit('G', { kind: 'stellplatz' }), unit('L', { kind: 'lager' })], [], TODAY)
  expect(rowOf(rows, 'A').kindLabel).toBeNull()
  expect(filterOccupancy(rows, { freeOnly: false, kind: 'wohnung' }).map((r) => r.unitId)).toEqual(['A'])
  expect(filterOccupancy(rows, { freeOnly: false, kind: 'lager' }).map((r) => r.unitId)).toEqual(['L'])
})

test('S5: „frei seit“ und „selbst genutzt seit“ nehmen das spätere aus Tag nach dem Ende und letztem Nutzungswechsel', () => {
  const rows = occupancyRows([
    unit('A', { usageChanges: [{ from: '2026-08-01', usage: 'eigen' }] }),
    unit('B', { participates: false, selfUsed: true, usageChanges: [{ from: '2025-01-01', usage: 'vermietet' }, { from: '2026-03-01', usage: 'eigen' }] }),
    unit('C', { participates: false, selfUsed: true, usageChanges: [{ from: '2026-02-01', usage: 'vermietet' }] }),
  ], [
    tenancy('a', 'A', '2020-01-01', '2026-10-31'),
    tenancy('b', 'B', '2025-01-01', '2026-02-28'),
    tenancy('c', 'C', '2020-01-01', '2025-12-31'),
  ], TODAY)
  expect(rowOf(rows, 'A').text).toBe('selbst genutzt seit 01.11.2026')
  expect(rowOf(rows, 'B').text).toBe('selbst genutzt seit 01.03.2026')
  expect(rowOf(rows, 'C').text).toBe('frei seit 01.02.2026')
})

test('S6: die erste Stufe gilt rückwirkend nur bis zum Monat nach dem Einzug, sonst „nicht erfasst“', () => {
  const rows = occupancyRows([unit('A'), unit('B')], [
    tenancy('mitte', 'A', '2026-11-15', null, { baseRents: [{ from: '2026-12', monthlyCents: 80000 }] }),
    tenancy('spaet', 'B', '2026-01-01', null, { baseRents: [{ from: '2027-01', monthlyCents: 90000 }] }),
  ], '2026-11-20')
  expect(rowOf(rows, 'A').tenancies[0]?.rentCents).toBe(80000)
  expect(rowOf(rows, 'B').tenancies[0]?.rentCents).toBeNull()
})

test('überlappende Mietverhältnisse: der zweite Mieter steht als Zusatz', () => {
  const rows = occupancyRows([unit('A')], [tenancy('x', 'A', '2020-01-01', null), tenancy('y', 'A', '2024-05-01', null)], TODAY)
  expect(rowOf(rows, 'A')).toMatchObject({ text: 'vermietet an Mieter y seit 01.05.2024', notes: ['zugleich vermietet an Mieter x seit 01.01.2020'] })
})
