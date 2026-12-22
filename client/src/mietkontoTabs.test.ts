import { expect, test } from 'vitest'
import { kostenTabOf, KOSTEN_TABS, MIETKONTO_TABS } from './mietkontoTabs'
import { PAGE_VIEWS } from './nav'

test('Reiter von Mietkonto und Kosten stehen in PAGE_VIEWS', () => {
  expect([...MIETKONTO_TABS]).toEqual(Object.keys(PAGE_VIEWS.mietkonto))
  expect([...KOSTEN_TABS]).toEqual(Object.keys(PAGE_VIEWS.kosten))
})

// #1128: „Kosten je Wohnung“ ist ein Bericht der Seite „Berichte“ (vorher ein Reiter der Kosten, #1010); jedes Ziel der
// Seite Kosten liegt in den Positionen.
test('jeder Sprung auf die Seite Kosten öffnet die Positionen', () => {
  expect(KOSTEN_TABS).toEqual(['positionen', 'vergleich'])
  expect(kostenTabOf({ kind: 'costItem', id: 'k1' })).toBe('positionen')
  expect(kostenTabOf({ kind: 'new', what: 'costItem' })).toBe('positionen')
  expect(kostenTabOf(null)).toBeNull()
})
