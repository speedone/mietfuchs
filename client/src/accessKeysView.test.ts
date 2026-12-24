// Zugänge für andere Programme (#1244): Prüfung, Rumpf und Sätze der Karte
import { expect, test } from 'vitest'
import type { Meter } from '../../shared/types.ts'
import { apiReachText, EMPTY_KEY_FORM, keyInput, keyProblems, meterIdGroups, meterIdProperties, scopeLine, usageLine } from './accessKeysView'

const TODAY = '2026-12-24'

test('Anfangs liest ein Zugang nur, ohne Namen und ohne Bankdaten', () => {
  expect(keyInput({ ...EMPTY_KEY_FORM, name: ' Tabelle ', kind: 'program' })).toEqual({ name: 'Tabelle', kind: 'program', permissions: ['read'], properties: 'all', expiresOn: null })
  expect(keyInput({ ...EMPTY_KEY_FORM, name: 'x', kind: 'ai', names: true, bank: true, scope: 'some', properties: ['a'], expiresOn: '2027-01-31' }))
    .toEqual({ name: 'x', kind: 'ai', permissions: ['read', 'names', 'bank'], properties: ['a'], expiresOn: '2027-01-31' })
})

test('Eintragen darf ein Zugang nur auf Wunsch, auch ohne zu lesen; ganz ohne Recht geht es nicht (#1247)', () => {
  const form = { ...EMPTY_KEY_FORM, name: 'x', kind: 'program' as const }
  expect([form.read, form.writeReadings, form.addReceipts]).toEqual([true, false, false])
  expect(keyInput({ ...form, writeReadings: true, addReceipts: true }).permissions).toEqual(['read', 'writeReadings', 'addReceipts'])
  // Ohne „Daten lesen“ gelten auch die beiden Zusätze nicht, die dann nicht mehr dastehen
  expect(keyInput({ ...form, read: false, names: true, bank: true, writeReadings: true }).permissions).toEqual(['writeReadings'])
  expect(keyProblems({ ...form, read: false, names: true }, TODAY).map((p) => p.field)).toEqual(['rights'])
  expect(keyProblems({ ...form, read: false, addReceipts: true }, TODAY)).toEqual([])
  expect(scopeLine({ kind: 'program', permissions: ['writeReadings', 'addReceipts'], properties: 'all' }, [])).toBe('Programm, liest nichts, schreibt Ablesungen, legt Belege ab · alle Objekte')
})

test('Kennungen stehen nur für Objekte da, in denen ein Zugang Ablesungen schreibt (#1247)', () => {
  const properties = [{ id: 'a', name: 'Lindenweg 12' }, { id: 'b', name: 'Birkenhof 3' }, { id: 'c', name: 'ohne Zähler' }]
  const meter = (id: string, propertyId: string): Meter => ({ id, propertyId, name: 'Wasser', unitId: null, type: 'kaltwasser', unit: 'm³', meterNumber: id === 'z1' ? '4711' : undefined })
  const meters = [meter('z1', 'a'), meter('z2', 'b')]
  const ids = (keys: Parameters<typeof meterIdProperties>[0]) => meterIdProperties(keys, properties).map((p) => p.id)
  expect(ids([{ permissions: ['read'], properties: 'all' }])).toEqual([])
  expect(ids([{ permissions: ['read'], properties: 'all' }, { permissions: ['writeReadings'], properties: ['a'] }])).toEqual(['a'])
  expect(ids([{ permissions: ['writeReadings'], properties: 'all' }])).toEqual(['a', 'b', 'c'])
  expect(meterIdGroups(properties, [], meters).map((p) => p.id)).toEqual(['a', 'b'])
  expect(meterIdGroups(properties, [], meters)[0]).toEqual({ id: 'a', name: 'Lindenweg 12', meters: [{ id: 'z1', label: 'Wasser, Haus (Hauptzähler), Lindenweg 12, Kaltwasser in m³, Nr. 4711' }] })
  // Zwei gleichnamige Zähler unterscheidet nur die Wohnung; mit nur einem Objekt steht dessen Name nicht dabei
  const units = [{ id: 'eg', name: 'EG' }, { id: 'og', name: 'OG' }]
  const twins = [{ ...meter('h1', 'a'), name: 'Wohnzimmer', unitId: 'eg' }, { ...meter('h2', 'a'), name: 'Wohnzimmer', unitId: 'og' }, { ...meter('h3', 'a'), scope: 'common' as const }]
  expect(meterIdGroups(properties.slice(0, 1), units, twins)[0]?.meters.map((m) => m.label)).toEqual([
    'Wohnzimmer, EG, Kaltwasser in m³', 'Wohnzimmer, OG, Kaltwasser in m³', 'Wasser, Haus (Teil des Hauses), Kaltwasser in m³',
  ])
  expect(meterIdGroups(properties, units, twins, ' og ')[0]?.meters.map((m) => m.id)).toEqual(['h2'])
})

test('Alle Probleme auf einmal, je mit Feld', () => {
  expect(keyProblems({ ...EMPTY_KEY_FORM, scope: 'some', expiresOn: '2026-12-23' }, TODAY).map((p) => p.field)).toEqual(['name', 'kind', 'properties', 'expiresOn'])
  expect(keyProblems({ ...EMPTY_KEY_FORM, name: 'x'.repeat(61) }, TODAY)[0]?.text).toContain('60 Zeichen')
  expect(keyProblems({ ...EMPTY_KEY_FORM, name: 'x', kind: 'ai', expiresOn: TODAY }, TODAY, ['y'])).toEqual([])
  expect(keyProblems({ ...EMPTY_KEY_FORM, name: ' tabelle ', kind: 'program' }, TODAY, ['Tabelle']).map((p) => p.short)).toEqual(['Name schon vergeben'])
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
  expect(usageLine({ ...base, lastUsedAt: '2026-12-20T10:00:00.000Z', expiresOn: '2026-12-23', expired: true })).toBe('angelegt am 01.12.2026, zuletzt benutzt am 20.12.2026 · galt bis 23.12.2026')
})

test('Von wo die Adresse gilt', () => {
  const at = (over: object) => apiReachText({ reachable: 'network', window: false, loopback: false, secure: false, ...over })
  expect(at({ reachable: 'local' })).toBe('Die Adresse gilt nur für Programme auf diesem Rechner und nur, solange Mietfuchs läuft.')
  expect(at({ reachable: 'local', window: true })).toContain('Nach einem Neustart')
  expect(at({})).toContain('ohne HTTPS lesbar')
  expect(at({ secure: true })).toMatch(/Zertifikat vertrauen/)
  expect(at({ secure: true })).not.toContain('lesbar')
  expect(at({ loopback: true })).toContain('ersetzen Sie ihren Anfang')
})
