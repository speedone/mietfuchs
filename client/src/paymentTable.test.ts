// Zahlungseingänge als Tabelle (#1051, Entwurf Abschnitt 4): Datum, Mietverhältnis, Art, Betrag; Chip „Art“; Suche über
// Mietverhältnis, Notiz, Betrag und Monat.
import { expect, test } from 'vitest'
import type { PaymentListItem } from '../../shared/types.ts'
import { applyTable, EMPTY_TABLE_STATE, visibleFilters } from './tableView'
import { paymentTableSpec } from './paymentTable'

const pay = (id: string, patch: Partial<PaymentListItem> = {}): PaymentListItem => ({ id, tenancyId: 't1', date: '2026-03-01', amountCents: 80000, kind: 'rent', ...patch } as PaymentListItem)
const list = [
  pay('a', { date: '2026-03-03', amountCents: 80000, designatedMonth: '2026-03' }),
  pay('b', { date: '2026-02-01', tenancyId: 't2', amountCents: 65000, note: 'Dauerauftrag' }),
  pay('c', { date: '2026-05-10', kind: 'settlement', amountCents: -12000 }),
]
const spec = paymentTableSpec(new Map([['t1', 'Anna Becker'], ['t2', 'Jonas Hartmann']]))
const ids = (rows: PaymentListItem[]) => rows.map((p) => p.id)

test('Betrag und Datum sortieren', () => {
  expect(ids(applyTable(list, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'amount', dir: 'desc' } }).rows)).toEqual(['a', 'b', 'c'])
  expect(ids(applyTable(list, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'date', dir: 'asc' } }).rows)).toEqual(['b', 'a', 'c'])
  expect(ids(applyTable(list, spec, { ...EMPTY_TABLE_STATE, sort: { column: 'tenancy', dir: 'desc' } }).rows)).toEqual(['b', 'a', 'c'])
})

test('Suche über Mieter, Notiz, Betrag und Monat', () => {
  const find = (query: string) => ids(applyTable(list, spec, { ...EMPTY_TABLE_STATE, query }).rows.filter((_, i, all) => applyTable(list, spec, { ...EMPTY_TABLE_STATE, query }).shown.has(all[i]?.id ?? '')))
  expect(find('hartmann')).toEqual(['b'])
  expect(find('dauerauftrag')).toEqual(['b'])
  expect(find('650')).toEqual(['b'])
  expect(find('märz')).toEqual(['a'])
})

test('Chip Art nur mit vorhandenen Arten', () => {
  const groups = visibleFilters(list, spec.filters ?? [], [])
  expect(groups.map((g) => g.chips.map((c) => `${c.label} ${c.count}`))).toEqual([['Miete 2', 'Abrechnung 1']])
  expect(visibleFilters(list.slice(0, 2), spec.filters ?? [], [])).toEqual([])
})
