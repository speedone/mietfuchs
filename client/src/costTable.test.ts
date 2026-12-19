// Kostenpositionen als Tabelle (#1051, Entwurf Abschnitt 3): Kostenart, Beschreibung, Umlageschlüssel, Betrag; Chips
// Umlage und Beleg; Suche über Kostenart, Beschreibung, Rechnungssteller, Notiz, Betrag; Summe der gezeigten mit
// derselben Ausnahme der laufenden Heizperiode wie die Summe.
import { expect, test } from 'vitest'
import type { CostItem, Unit } from '../../shared/types.ts'
import { applyPrepared, applyTable, EMPTY_TABLE_STATE, prepareTable, visibleFilters } from './tableView'
import { costTableSpec, shownSum } from './costTable'

const units: Unit[] = [{ id: 'u1', propertyId: 'p', name: 'EG', areaM2: 50, participates: true }]
const item = (id: string, patch: Partial<CostItem>): CostItem => ({ id, period: '2026', category: 'Wasser', description: id, amountCents: 10000, key: 'area', ...patch } as CostItem)
const items = [
  item('w', { category: 'Wasserversorgung', description: 'Wasser 2026', amountCents: 84000, vendor: 'Stadtwerke', invoiceFile: 'a.pdf' }),
  item('g', { category: 'Gartenpflege', description: 'Hecke', amountCents: 25000, note: 'Hecke zweimal geschnitten' }),
  item('r', { category: 'Nicht umlagefähig', description: 'Dachrinne', amountCents: 50000 }),
]
const spec = costTableSpec(units)
const shown = (query: string, filters: string[] = []) => {
  const r = applyTable(items, spec, { ...EMPTY_TABLE_STATE, query, filters })
  return r.rows.filter((i) => r.shown.has(i.id)).map((i) => i.id)
}

test('Betrag und Kostenart sortieren', () => {
  expect(applyTable(items, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'amount', dir: 'desc' } }).rows.map((i) => i.id)).toEqual(['w', 'r', 'g'])
  expect(applyTable(items, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'category', dir: 'asc' } }).rows.map((i) => i.id)).toEqual(['g', 'r', 'w'])
})

test('Suche über Rechnungssteller, Notiz und Betrag', () => {
  expect(shown('stadtwerke')).toEqual(['w'])
  expect(shown('zweimal')).toEqual(['g'])
  expect(shown('840')).toEqual(['w'])
})

test('Chips Umlage und Beleg', () => {
  const groups = visibleFilters(items, spec.filters ?? [], [])
  expect(groups.map((g) => [g.group, g.chips.map((c) => `${c.label} ${c.count}`)])).toEqual([
    ['Umlage', ['umlagefähig 2', 'nicht umlagefähig 1']],
    ['Beleg', ['mit Beleg 1', 'ohne Beleg 2']],
  ])
  expect(shown('', ['not-allocable'])).toEqual(['r'])
  expect(shown('', ['allocable', 'without-receipt'])).toEqual(['g'])
})

test('Summe der gezeigten: ohne laufende Heizperiode wie die Summe', () => {
  const running = (i: CostItem) => i.id === 'w'
  expect(shownSum(items, new Set(['w', 'g']), running)).toEqual({ count: 2, cents: 25000, running: true })
  expect(shownSum(items, new Set(['g', 'r']), running)).toEqual({ count: 2, cents: 75000, running: false })
})

// Durchsicht Schritt 2, S1: Eine festgehaltene Zeile, die nicht mehr passt, zählt nicht in „Summe der gezeigten“; wie
// die Zahl „n von m“ darüber.
test('Summe der gezeigten zählt nur Treffer, nicht festgehaltene Zeilen', () => {
  const result = applyPrepared(prepareTable(items, spec), { ...EMPTY_TABLE_STATE, filters: ['with-receipt'] }, new Set(['g']))
  expect(result.shown.has('g')).toBe(true)
  expect(shownSum(items, result.matched, () => false)).toEqual({ count: result.matching, cents: 84000, running: false })
})
