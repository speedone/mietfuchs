// #1052: Auswahl der Ausstattung der Wohnung im Fenster „Mieterhöhung“ (rentEquipmentForm.ts).
import { expect, test } from 'vitest'
import type { Equipment } from '../../shared/types.ts'
import { rentEquipmentChoices } from '../../shared/rentEquipment.ts'
import { emptyFeature } from './rentIncreaseForm'
import { rentLetterStart } from './rentIncreaseLetterForm'
import { choiceFeatureProblem, choiceNote, equipmentDay, featureFor, hasFeatureFor, selectedIn, staleChoices, toggleChoice } from './rentEquipmentForm'

const at = { propertyId: 'p', unitId: 'u1', tenancyId: 't1', day: '2027-02-01' }
const eq = (id: string, kind: Equipment['kind'], label: string, over: Partial<Equipment> = {}): Equipment => ({ id, propertyId: 'p', unitId: 'u1', kind, label, quantity: 1, ...over })
const ALL = [eq('k', 'kitchen', 'Einbauküche'), eq('m', 'other', 'Markise', { ownership: 'tenant' }), eq('r', 'smokeAlarm', 'Rauchwarnmelder'), eq('a', 'energyCertificate', 'Energieausweis', { unitId: null })]
const choices = rentEquipmentChoices(ALL, at)
const choice = (id: string) => choices.find((c) => c.id === id) ?? expect.unreachable()

test('Voreinstellung: nichts gewählt', () => {
  expect(rentLetterStart({ tenantName: 'Becker' }).equipmentIds).toEqual([])
})

test('Anhaken und Abwählen; was am Tag nicht mehr zur Wahl steht, fällt weg', () => {
  expect(toggleChoice([], 'k', true)).toEqual(['k'])
  expect(toggleChoice(['k'], 'k', true)).toEqual(['k'])
  expect(toggleChoice(['k', 'r'], 'k', false)).toEqual(['r'])
  expect(selectedIn(['weg', 'r', 'k'], choices)).toEqual(['r', 'k'])
})

test('Zu- oder Abschlag aus einem Punkt: Merkmal mit seiner Bezeichnung, einmal', () => {
  expect(featureFor(choice('k'))).toEqual({ ...emptyFeature(), label: 'Einbauküche' })
  expect(hasFeatureFor([{ ...emptyFeature(), label: ' einbauküche ' }], choice('k'))).toBe(true)
  expect(hasFeatureFor([], choice('k'))).toBe(false)
})

test('Zusatz am Punkt: am Haus, vom Mieter eingebaut, nur zur Übersicht', () => {
  expect(choiceNote(choice('a'))).toBe('am Haus')
  expect(choiceNote(choice('m'))).toBe('vom Mieter eingebaut, bleibt außer Betracht')
  expect(choiceNote(choice('k'))).toBe(null)
  // Durchsicht S8: ein Ausweis älter als zehn Jahre
  expect(choiceNote({ ...choice('a'), expired: true })).toBe('am Haus, älter als zehn Jahre (§ 79 Abs. 3 GModG)')
})

test('Durchsicht: Zu- oder Abschlag zum Energieausweis heißt „Energetische Beschaffenheit“', () => {
  expect(featureFor(choice('a')).label).toBe('Energetische Beschaffenheit')
  expect(hasFeatureFor([{ ...emptyFeature(), label: 'Energetische Beschaffenheit' }], choice('a'))).toBe(true)
})

test('Durchsicht S6: was am Tag nicht zur Wahl steht, nennt das Fenster mit Bezeichnung', () => {
  expect(staleChoices(['k', 'weg', 'alt'], choices, [...ALL, eq('alt', 'windows', 'Holzfenster', { removedOn: '2020' })])).toEqual(['ein gelöschter Punkt', 'Holzfenster'])
})

test('Durchsicht S7: ohne Monat des Wirksamwerdens der Erste des laufenden Monats wie auf dem Server', () => {
  expect(equipmentDay('', null, '2026-11-20')).toBe('2026-11-01')
  expect(equipmentDay('2027-03', '2027-02', '2026-11-20')).toBe('2027-03-01')
  expect(equipmentDay('', '2027-02', '2026-11-20')).toBe('2027-02-01')
})

test('Derselbe Satz wie der Server: kein Zuschlag für den Einbau des Mieters', () => {
  expect(choiceFeatureProblem([{ ...emptyFeature(), label: 'Markise', amount: '5' }], ALL, at, [])).toMatch(/„Markise“ hat der Mieter/)
  expect(choiceFeatureProblem([{ ...emptyFeature(), label: 'Markise', byTenant: true }], ALL, at, [])).toBe(null)
  expect(choiceFeatureProblem([{ ...emptyFeature(), label: '' }], ALL, at, [])).toBe(null)
})
