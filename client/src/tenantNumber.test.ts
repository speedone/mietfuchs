// Mieternummer am Mietverhältnis (#902): Rumpf des Formulars, Hinweis auf dieselbe Nummer an einem anderen
// Mietverhältnis (über alle Objekte, kein Verbot) und die Zeile in der Liste.
import { expect, test } from 'vitest'
import type { TenantNumberEntry } from '../../shared/types.ts'
import { tenantNumberBody, tenantNumberClash, tenantNumberLine } from './tenantNumber'

const entry = (patch: Partial<TenantNumberEntry>): TenantNumberEntry => ({
  tenancyId: 't2', tenantNumber: 'M-17', tenantName: 'Schulz', propertyId: 'p2', propertyName: 'Haus B', unitName: 'OG', ...patch,
})

test('Rumpf: getrimmt, leer heißt null, damit ein geleertes Feld auch gespeichert gelöscht wird', () => {
  expect(tenantNumberBody('  M-17 ')).toEqual({ tenantNumber: 'M-17' })
  expect(tenantNumberBody('')).toEqual({ tenantNumber: null })
  expect(tenantNumberBody('   ')).toEqual({ tenantNumber: null })
})

test('Hinweis: dieselbe Nummer an einem anderen Mietverhältnis, auch in einem anderen Objekt; Groß und Klein gleich', () => {
  const list = [entry({}), entry({ tenancyId: 't1', tenantName: 'Becker', propertyId: 'p1', propertyName: 'Haus A', unitName: 'EG' })]
  expect(tenantNumberClash(' m-17', 't1', list)).toBe('Diese Mieternummer steht schon bei Schulz (Haus B, OG). Das ist erlaubt, etwa wenn sie beim Mieterwechsel mitgeht; prüfen Sie nur, ob sie gemeint ist.')
  expect(tenantNumberClash('M-17', undefined, list)).toBe('Diese Mieternummer steht schon bei Schulz (Haus B, OG) und Becker (Haus A, EG). Das ist erlaubt, etwa wenn sie beim Mieterwechsel mitgeht; prüfen Sie nur, ob sie gemeint ist.')
})

test('Kein Hinweis: eigenes Mietverhältnis, andere Nummer, leeres Feld', () => {
  const list = [entry({ tenancyId: 't1' })]
  expect(tenantNumberClash('M-17', 't1', list)).toBeNull()
  expect(tenantNumberClash('M-18', 't9', list)).toBeNull()
  expect(tenantNumberClash('  ', 't9', [entry({ tenantNumber: ' ' })])).toBeNull()
})

test('Zeile in der Liste nur mit Nummer', () => {
  expect(tenantNumberLine({ tenantNumber: 'M-17' })).toBe('Mieternummer M-17')
  expect(tenantNumberLine({})).toBeNull()
})

// Integrationsdurchsicht 0.27.0, Durchsicht S-d: wie beim Einlesen des Kontoauszugs (importSuggest.ts) zählt mehrfacher
// Leerraum innen wie einer; „M 17“ und „M  17“ sind dieselbe Nummer.
test('Hinweis auf dieselbe Nummer: Leerraum innen wie beim Kontoauszug', () => {
  expect(tenantNumberClash('M  17', 't1', [entry({ tenantNumber: 'm 17' })])).toMatch(/^Diese Mieternummer steht schon bei Schulz/)
})
