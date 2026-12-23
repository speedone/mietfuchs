import { expect, test } from 'vitest'
import { lockKeysText } from '../../shared/lockKeys.ts'
import type { Problem } from './formProblems'
import { lockKeyRows, lockKeysBody, type LockKeyRow } from './lockKeysForm'
import { EMPTY_PROPERTY_FORM, propertyBody, propertySummary, propertyToForm } from './propertyForm'
import { buildUnitBody, EMPTY_UNIT_FORM, unitToForm } from './unitForm'
import type { Property, Unit } from './types'

const read = (rows: LockKeyRow[]) => {
  const problems: Problem[] = []
  const keys = lockKeysBody(rows, problems)
  return { keys, problems: problems.map((p) => [p.field, p.short]) }
}

test('Zeilen hin und zurück; leere zählen nicht, ohne Schlüssel null', () => {
  const keys = [{ kind: 'Wohnungstür', count: 3 }, { kind: 'Briefkasten', count: 1 }]
  expect(read(lockKeyRows(keys))).toEqual({ keys, problems: [] })
  expect(read([{ kind: ' ', count: '1' }, { kind: '', count: '' }])).toEqual({ keys: null, problems: [] })
  expect(lockKeysText(keys)).toBe('3 × Wohnungstür, 1 × Briefkasten')
})

test('Meldungen je Feld: Bezeichnung fehlt, doppelt, Anzahl fehlt oder ist keine', () => {
  expect(read([{ kind: '', count: '2' }, { kind: 'Tor', count: '' }, { kind: 'tor ', count: '0' }, { kind: 'Keller', count: '1,5' }]).problems).toEqual([
    ['lockKey.0.kind', 'Bezeichnung fehlt'], ['lockKey.1.count', 'Anzahl fehlt'], ['lockKey.2.kind', 'Steht schon da'], ['lockKey.2.count', 'Keine Anzahl'], ['lockKey.3.count', 'Keine Anzahl'],
  ])
})

test('Wohnung und Objekt: aus dem Bestand ins Formular und in den Rumpf; das Objekt sendet nur eine Änderung', () => {
  const unit: Unit = { id: 'a', propertyId: 'p', name: 'OG', areaM2: 60, participates: true, lockKeys: [{ kind: 'Keller', count: 2 }] }
  const built = buildUnitBody(unitToForm(unit))
  expect('body' in built && built.body.lockKeys).toEqual([{ kind: 'Keller', count: 2 }])
  expect('problems' in buildUnitBody({ ...EMPTY_UNIT_FORM, name: 'OG', areaM2: '60', lockKeys: [{ kind: '', count: '3' }] })).toBe(true)
  const haus: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, lockKeys: [{ kind: 'Haustür', count: 6 }] }
  const form = propertyToForm(haus)
  expect('lockKeys' in propertyBody(form)).toBe(false)
  expect(propertyBody({ ...form, lockKeys: [] })).toMatchObject({ lockKeys: null })
  expect(propertyBody({ ...EMPTY_PROPERTY_FORM, name: 'Neu', lockKeys: [{ kind: 'Tor', count: '2' }] })).toMatchObject({ lockKeys: [{ kind: 'Tor', count: 2 }] })
  expect(propertySummary(haus)).toContainEqual({ label: 'Schlüssel', value: '6 × Haustür' })
})

test('Die geleerte Art eines gespeicherten Schlüssels ist eine fehlende Angabe, kein stilles Löschen; unsichtbare Zeichen sind keine Art', () => {
  const [row] = lockKeyRows([{ kind: 'Briefkasten', count: 1 }])
  expect(read([{ ...row, kind: '', count: '1' }]).problems).toEqual([['lockKey.0.kind', 'Bezeichnung fehlt']])
  expect(read([{ kind: '\u200b', count: '2' }]).problems).toEqual([['lockKey.0.kind', 'Bezeichnung fehlt']])
})
