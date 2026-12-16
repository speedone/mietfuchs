import { expect, test } from 'vitest'
import { SETTINGS_TABS, tabOfSection } from './settingsTabs'
import { PAGE_VIEWS } from './nav'

// #991 Schritt 2: Ein Sprung auf eine Karte der Einstellungen öffnet zuerst ihren Reiter.
test('Karte der Einstellungen: jede liegt in ihrem Reiter', () => {
  expect(tabOfSection('landlord')).toBe('briefe')
  expect(tabOfSection('vat')).toBe('briefe')
  expect(tabOfSection('ai')).toBe('ki')
  expect(tabOfSection('backup')).toBe('daten')
  expect(tabOfSection('access')).toBe('zugang')
  expect(tabOfSection('about')).toBe('ueber')
  expect(tabOfSection('tenancies')).toBeNull()
})

test('Reiter der Einstellungen: dieselben wie die Sprungziele in nav.ts, Vermieter & Briefe zuerst', () => {
  expect([...SETTINGS_TABS]).toEqual(Object.keys(PAGE_VIEWS.einstellungen))
  expect(SETTINGS_TABS[0]).toBe('briefe')
})
