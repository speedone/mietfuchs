import { expect, test } from 'vitest'
import { STAMMDATEN_TABS, stammdatenTabOf } from './stammdatenTabs'
import { PAGE_VIEWS } from './nav'

// #991 Schritt 3: Ein Sprung in die Stammdaten öffnet zuerst den Reiter, in dem sein Ziel steht.
test('Sprung in die Stammdaten: jedes Ziel liegt in seinem Reiter', () => {
  expect(stammdatenTabOf({ kind: 'property', part: 'tax' })).toBe('objekt')
  expect(stammdatenTabOf({ kind: 'section', section: 'units' })).toBe('wohnungen')
  expect(stammdatenTabOf({ kind: 'unit', id: 'w1' })).toBe('wohnungen')
  expect(stammdatenTabOf({ kind: 'new', what: 'unit' })).toBe('wohnungen')
  expect(stammdatenTabOf({ kind: 'section', section: 'tenancies' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'tenancy', id: 't1' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'new', what: 'tenancy' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'deposit', tenancyId: 't1' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'rentIncrease', tenancyId: 't1' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'installments', tenancyId: 't1' })).toBe('mietverhaeltnisse')
  expect(stammdatenTabOf({ kind: 'heatingPlant', id: '' })).toBe('heizung')
  expect(stammdatenTabOf({ kind: 'costItem', id: 'k1' })).toBeNull()
  expect(stammdatenTabOf(null)).toBeNull()
})

test('Reiter der Stammdaten: dieselben wie die Sprungziele in nav.ts, Objekt zuerst', () => {
  expect([...STAMMDATEN_TABS]).toEqual(Object.keys(PAGE_VIEWS.stammdaten))
  expect(STAMMDATEN_TABS[0]).toBe('objekt')
})
