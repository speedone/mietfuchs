import { expect, test } from 'vitest'
import { kostenTabOf, KOSTEN_TABS, MIETKONTO_TABS } from './mietkontoTabs'
import { PAGE_VIEWS } from './nav'

test('Reiter von Mietkonto und Kosten stehen in PAGE_VIEWS', () => {
  expect([...MIETKONTO_TABS]).toEqual(Object.keys(PAGE_VIEWS.mietkonto))
  expect([...KOSTEN_TABS]).toEqual(Object.keys(PAGE_VIEWS.kosten))
})

test('ein Sprung auf „Kosten je Wohnung“ öffnet den Vergleich, jeder andere die Positionen', () => {
  expect(kostenTabOf({ kind: 'section', section: 'costsByUnit' })).toBe('vergleich')
  expect(kostenTabOf({ kind: 'costItem', id: 'k1' })).toBe('positionen')
  expect(kostenTabOf({ kind: 'new', what: 'costItem' })).toBe('positionen')
  expect(kostenTabOf(null)).toBeNull()
})
