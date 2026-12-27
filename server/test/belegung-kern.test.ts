// Die Belegung (#1345, kernel/occupancy.ts): wer eine Einheit an welchem Tag hält. Feste Fälle zur Regel; dass sie dasselbe
// ergibt wie die heutigen Stellen der Abrechnung und der Besitzzeit, prüft invariant-belegung.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conflictOf, daysOf, holdersOf, livedSpans, occupancyOf, type OccupancyTenancy, type OccupancyUnit, type UnitOccupancy } from '../src/kernel/occupancy.ts'
import type { Span } from '../../shared/time/span.ts'

const YEAR: Span = { from: '2025-01-01', to: '2025-12-31' }
const unit = (id: string, over: Partial<OccupancyUnit> = {}): OccupancyUnit => ({ id, participates: true, ...over })
const tenancy = (id: string, unitId: string, start: string, end: string | null = null): OccupancyTenancy => ({ id, unitId, start, end })
const one = (u: OccupancyUnit, tenancies: OccupancyTenancy[], period: Span = YEAR): UnitOccupancy =>
  occupancyOf({ period, units: [u], tenancies }).byUnit.get(u.id) ?? assert.fail('keine Belegung')
const plain = (spans: readonly Span[]): string[] => spans.map((s) => `${s.from} bis ${s.to}`)
const held = (o: UnitOccupancy): [string, number][] => holdersOf(o).map((h) => [h.holder.kind === 'tenancy' ? h.holder.tenancyId : h.holder.kind, daysOf(h.spans)])

test('Vermietete Einheit: Mieter halten ihre Tage, die Lücke dazwischen ist Leerstand', () => {
  const o = one(unit('a'), [tenancy('A', 'a', '2020-01-01', '2025-06-30'), tenancy('B', 'a', '2025-08-01')])
  assert.deepEqual(held(o), [['A', 181], ['B', 153], ['vacant', 31]])
  assert.deepEqual(plain(o.vacant), ['2025-07-01 bis 2025-07-31'])
  assert.equal(daysOf(livedSpans(o)), 334)
  assert.deepEqual(o.stays.map((s) => conflictOf(s)), [{ notRented: 0, later: 0 }, { notRented: 0, later: 0 }])
  assert.deepEqual(o.overlaps, [])
})

test('Ohne Mietverhältnis hält die Nutzung: Leerstand, Eigennutzung, außerhalb', () => {
  assert.deepEqual(held(one(unit('a'), [])), [['vacant', 365]])
  assert.deepEqual(held(one(unit('a', { participates: false, selfUsed: true }), [])), [['self', 365]])
  assert.deepEqual(held(one(unit('a', { participates: false }), [])), [['outside', 365]])
})

test('Nutzungswechsel: Ein Mietverhältnis hält nur den ersten vermieteten Abschnitt; danach steht es daneben', () => {
  // vermietet bis 30.06., selbstgenutzt bis 30.09., wieder vermietet ab 01.10.; der Mieter läuft das ganze Jahr.
  const u = unit('a', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }, { from: '2025-10-01', usage: 'vermietet' }] })
  const o = one(u, [tenancy('T', 'a', '2024-01-01')])
  const [stay = assert.fail('kein Aufenthalt')] = o.stays
  assert.deepEqual(stay.cost, { from: '2025-01-01', to: '2025-06-30' })
  // Der spätere vermietete Abschnitt ist Leerstand, obwohl das Mietverhältnis läuft: So zählt ihn der Personenschlüssel.
  assert.deepEqual(held(o), [['T', 181], ['vacant', 92], ['self', 92]])
  assert.deepEqual(plain(o.vacant), ['2025-10-01 bis 2025-12-31'])
  // Es läuft das ganze Jahr; daneben steht es ab 01.07.
  assert.deepEqual([plain([stay.own]), plain(livedSpans(o))], [['2025-01-01 bis 2025-12-31'], ['2025-01-01 bis 2025-12-31']])
  assert.deepEqual(conflictOf(stay), { notRented: 92, later: 92 })
  assert.equal(stay.rentedDays, 273)
})

test('Mietverhältnis in einer Einheit, die in seiner Zeit nie vermietet ist: kein Halter, es steht nur daneben', () => {
  const self = one(unit('a', { participates: false, selfUsed: true }), [tenancy('T', 'a', '2025-03-01', '2025-03-31')])
  assert.deepEqual(held(self), [['self', 365]])
  assert.deepEqual(self.stays.map((s) => [s.cost, conflictOf(s)]), [[null, { notRented: 31, later: 0 }]])
  // Erst ab 01.07. vermietet, der Mieter zieht am 31.05. aus.
  const later = one(unit('a', { participates: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }), [tenancy('T', 'a', '2024-01-01', '2025-05-31')])
  assert.deepEqual(held(later), [['vacant', 184], ['outside', 181]])
  assert.deepEqual(later.stays.map((s) => s.cost), [null])
})

test('Überschneidung: An den gemeinsamen Tagen halten beide, der Leerstand wird davon nicht negativ', () => {
  const o = one(unit('a'), [tenancy('B', 'a', '2025-07-01'), tenancy('A', 'a', '2020-01-01', '2025-07-31')])
  // Reihenfolge des Bestands; zusammen 396 Tage in einem Jahr mit 365.
  assert.deepEqual(held(o), [['B', 184], ['A', 212]])
  assert.equal(daysOf(livedSpans(o)), 365)
  assert.equal(daysOf(o.vacant), 0)
  // Das früher eingezogene zuerst.
  assert.deepEqual(o.overlaps.map((x) => [x.first.id, x.second.id, x.from, x.to, x.span]), [['A', 'B', '2025-07-01', '2025-07-31', { from: '2025-07-01', to: '2025-07-31' }]])
})

test('Überschneidung zählt die ganze Zeit der Mietverhältnisse, nicht nur ihre Kostentage', () => {
  // Ab 01.07. selbstgenutzt; beide Mietverhältnisse laufen weiter und überschneiden sich im August.
  const u = unit('a', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })
  const o = one(u, [tenancy('A', 'a', '2024-01-01', '2025-08-31'), tenancy('B', 'a', '2025-08-01')])
  assert.deepEqual(o.stays.map((s) => s.cost), [{ from: '2025-01-01', to: '2025-06-30' }, null])
  assert.deepEqual(o.overlaps.map((x) => [x.first.id, x.second.id, x.span]), [['A', 'B', { from: '2025-08-01', to: '2025-08-31' }]])
})

test('Ränder: ohne Tag im Bereich kein Aufenthalt; ein leeres Ende heißt offen; eine fremde Einheit zählt nirgends', () => {
  const { byUnit: all } = occupancyOf({
    period: YEAR, units: [unit('a')],
    tenancies: [tenancy('frueher', 'a', '2020-01-01', '2024-12-31'), tenancy('spaeter', 'a', '2026-01-01'), tenancy('fremd', 'weg', '2020-01-01'), tenancy('leer', 'a', '2025-12-01', '')],
  })
  assert.deepEqual([...all.keys()], ['a'])
  const o = all.get('a') ?? assert.fail('keine Belegung')
  assert.deepEqual(o.stays.map((s) => [s.tenancy.id, s.own]), [['leer', { from: '2025-12-01', to: '2025-12-31' }]])
  assert.deepEqual(held(o), [['leer', 31], ['vacant', 334]])
})

test('Je Bereich eine eigene Belegung: Wer im Januar auszog, hält in der Heizperiode, im Jahr danach nicht', () => {
  const u = unit('a')
  const tenancies = [tenancy('alt', 'a', '2020-01-01', '2025-01-31'), tenancy('neu', 'a', '2025-02-01')]
  assert.deepEqual(held(one(u, tenancies, { from: '2024-10-01', to: '2025-09-30' })), [['alt', 123], ['neu', 242]])
  assert.deepEqual(held(one(u, tenancies, { from: '2025-02-01', to: '2025-12-31' })), [['neu', 334]])
  // Tage in einem Teil des Bereichs
  assert.equal(daysOf(one(u, []).vacant, { from: '2025-03-01', to: '2025-03-31' }), 31)
})
