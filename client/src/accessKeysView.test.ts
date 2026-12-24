// Zugänge für andere Programme (#1244): Prüfung, Rumpf und Sätze der Karte
import { expect, test } from 'vitest'
import { EMPTY_KEY_FORM, keyInput, keyProblems, scopeLine, usageLine } from './accessKeysView'

const TODAY = '2026-12-24'

test('Anfangs liest ein Zugang nur, ohne Namen und ohne Bankdaten', () => {
  expect(keyInput({ ...EMPTY_KEY_FORM, name: ' Tabelle ' })).toEqual({ name: 'Tabelle', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null })
  expect(keyInput({ ...EMPTY_KEY_FORM, name: 'x', kind: 'ai', names: true, bank: true, scope: 'some', properties: ['a'], expiresOn: '2027-01-31' }))
    .toEqual({ name: 'x', kind: 'ai', permissions: ['read', 'names', 'bank'], properties: ['a'], expiresOn: '2027-01-31' })
})

test('Alle Probleme auf einmal, je mit Feld', () => {
  expect(keyProblems({ ...EMPTY_KEY_FORM, scope: 'some', expiresOn: '2026-12-23' }, TODAY).map((p) => p.field)).toEqual(['name', 'properties', 'expiresOn'])
  expect(keyProblems({ ...EMPTY_KEY_FORM, name: 'x'.repeat(61) }, TODAY)[0]?.text).toContain('60 Zeichen')
  expect(keyProblems({ ...EMPTY_KEY_FORM, name: 'x', expiresOn: TODAY }, TODAY)).toEqual([])
})

test('Die Zeile sagt, was der Zugang liest und wo', () => {
  const properties = [{ id: 'a', name: 'Lindenweg 12' }, { id: 'b', name: '' }]
  expect(scopeLine({ kind: 'program', permissions: ['read'], properties: 'all' }, properties)).toBe('Programm, ohne Namen · alle Objekte')
  expect(scopeLine({ kind: 'ai', permissions: ['read', 'names', 'bank'], properties: ['a', 'b', 'weg'] }, properties)).toBe('KI, mit Namen und Kontaktdaten, mit Bankdaten · Lindenweg 12, Ohne Namen')
  expect(scopeLine({ kind: 'program', permissions: ['read'], properties: ['weg'] }, properties)).toContain('kein Objekt mehr')
})

test('Letzte Nutzung und Ablauf', () => {
  const base = { createdAt: '2026-12-01T10:00:00.000Z', lastUsedAt: null, expiresOn: null, expired: false }
  expect(usageLine(base)).toBe('angelegt am 01.12.2026, noch nicht benutzt')
  expect(usageLine({ ...base, lastUsedAt: '2026-12-20T10:00:00.000Z', expiresOn: '2026-12-23', expired: true })).toBe('angelegt am 01.12.2026, zuletzt benutzt am 20.12.2026 · abgelaufen am 23.12.2026')
})
