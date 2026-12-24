// Nummer der Forderung (#1250): Hinweis auf eine doppelte und auf den Verwendungszweck.
import { expect, test } from 'vitest'
import { claimNumberDuplicate, claimNumberPurposeNote } from './claimNumberForm'

const taken = [
  { tenancyId: 't1', designation: 'forderung:a', number: 'RE 12', tenantName: 'Becker', unitName: 'EG', propertyName: 'Haus Birke', label: 'Schaden: Tür vom 01.03.2026' },
  { tenancyId: 't2', designation: 'forderung:weg', number: '77', tenantName: 'Weiß', unitName: 'OG', propertyName: 'Haus Birke', label: null },
]
test('eine doppelte Nummer nennt die andere Forderung, auch eine gelöschte; die eigene zählt nicht', () => {
  expect(claimNumberDuplicate('re  12', { tenancyId: 't2', designation: null }, taken)).toContain('die Forderung „Schaden: Tür vom 01.03.2026“ (Becker, EG, Haus Birke)')
  expect(claimNumberDuplicate('77', { tenancyId: 't1', designation: 'forderung:a' }, taken)).toContain('eine gelöschte Forderung (Weiß, OG, Haus Birke)')
  expect(claimNumberDuplicate('RE 12', { tenancyId: 't1', designation: 'forderung:a' }, taken)).toBeNull()
  expect(claimNumberDuplicate('', { tenancyId: 't1', designation: null }, taken)).toBeNull()
})
test('im selben Schreiben zählt, was gerade im Fenster steht, nicht der gespeicherte Stand', () => {
  const siblings = [{ designation: 'forderung:a', label: 'Tür', number: 'neu' }, { designation: 'forderung:b', label: 'Schloss', number: 'RE 12' }]
  expect(claimNumberDuplicate('RE 12', { tenancyId: 't1', designation: 'forderung:b' }, taken, siblings)).toBeNull()
  expect(claimNumberDuplicate('NEU', { tenancyId: 't1', designation: 'forderung:b' }, taken, siblings)).toContain('„Tür“')
})
test('warum keine Nummer im Verwendungszweck steht', () => {
  expect(claimNumberPurposeNote(['', 'F-20261224-093012'])).toBeNull()
  expect(claimNumberPurposeNote(['', ''])).toBeNull()
  expect(claimNumberPurposeNote(['1', '2'])).toContain('mehrere Forderungen')
  expect(claimNumberPurposeNote(['Kaution 1'])).toContain('nicht im Verwendungszweck')
})
