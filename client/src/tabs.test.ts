// Reiter (#991, Konzept 2026-12-16 Abschnitt 2): Tastatur und gemerkte Wahl ohne React.
import { expect, test } from 'vitest'
import { nextTab, readStoredTab } from './tabs'

test('Pfeiltasten laufen um, Home und End springen an die Enden, andere Tasten nicht', () => {
  const ids = ['a', 'b', 'c'] as const
  expect(nextTab(ids, 'c', 'ArrowRight')).toBe('a')
  expect(nextTab(ids, 'a', 'ArrowLeft')).toBe('c')
  expect(nextTab(ids, 'a', 'ArrowRight')).toBe('b')
  expect(nextTab(ids, 'b', 'Home')).toBe('a')
  expect(nextTab(ids, 'b', 'End')).toBe('c')
  expect(nextTab(ids, 'b', 'Tab')).toBeNull()
  expect(nextTab(ids, 'b', 'Enter')).toBeNull()
})

test('gemerkte Kennung: gültig, alt (weitergeleitet) oder unbekannt', () => {
  const ids = ['anstehend', 'geraete'] as const
  expect(readStoredTab('geraete', ids, 'anstehend')).toBe('geraete')
  expect(readStoredTab('quatsch', ids, 'anstehend')).toBe('anstehend')
  expect(readStoredTab(null, ids, 'anstehend')).toBe('anstehend')
  expect(readStoredTab('ausstattung', ids, 'anstehend', (r) => (r === 'ausstattung' ? 'geraete' : null))).toBe('geraete')
  // Eine Weiterleitung auf etwas Ungültiges fällt auf den ersten Reiter
  expect(readStoredTab('alt', ids, 'anstehend', () => 'weg' as 'geraete')).toBe('anstehend')
})
