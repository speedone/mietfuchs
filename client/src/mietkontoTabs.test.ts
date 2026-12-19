import { expect, test } from 'vitest'
import { kostenTabContext, kostenTabOf, KOSTEN_TABS, MIETKONTO_TABS } from './mietkontoTabs'
import { PAGE_VIEWS } from './nav'

test('Reiter von Mietkonto und Kosten stehen in PAGE_VIEWS', () => {
  expect([...MIETKONTO_TABS]).toEqual(Object.keys(PAGE_VIEWS.mietkonto))
  expect([...KOSTEN_TABS]).toEqual(Object.keys(PAGE_VIEWS.kosten))
})

// #1010: „Kosten je Wohnung“ ist ein eigener Reiter (vorher eine Karte im Vergleich zum Vorjahr)
test('ein Sprung auf „Kosten je Wohnung“ öffnet deren Reiter, jeder andere die Positionen', () => {
  expect(kostenTabOf({ kind: 'section', section: 'costsByUnit' })).toBe('wohnungen')
  expect(kostenTabOf({ kind: 'costItem', id: 'k1' })).toBe('positionen')
  expect(kostenTabOf({ kind: 'new', what: 'costItem' })).toBe('positionen')
  expect(kostenTabOf(null)).toBeNull()
})

// #1010, Konzept Regel 6: Die Kontextzeile gehört dem offenen Reiter. „Kosten je Wohnung“ zählt das Jahr der Zahlung wie
// die Steuer, also das Kalenderjahr; Positionen und Überblick stehen im Abrechnungszeitraum.
test('Kontextzeile je Reiter der Kosten: Kosten je Wohnung im Kalenderjahr', () => {
  expect(kostenTabContext('positionen')).toBe('period')
  expect(kostenTabContext('vergleich')).toBe('period')
  expect(kostenTabContext('wohnungen')).toBe('calendar')
})
