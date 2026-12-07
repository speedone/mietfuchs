// Eigene Texte im Schreiben einer Mieterhöhung (#793), ohne DOM: welche Ebene gilt, was angezeigt und was geschickt wird.
import { expect, test } from 'vitest'
import { DEFAULT_RENT_LETTER_TEXTS } from '../../shared/rentLetterTexts.ts'
import { FIXED_PARTS_NOTE, FREE_TEXT_HINT, emptyRentTexts, ownRentTextsBody, rentTextChanges, rentTextLevel, rentTextProblems, setRentText, shownRentText } from './rentLetterTextsForm'
import { rentLetterInput, rentLetterStart } from './rentIncreaseLetterForm'

const layers = { installation: { greeting: 'Viele Grüße', intro: 'Wie angekündigt:' }, property: { greeting: 'Herzliche Grüße' } }
const base = { ...DEFAULT_RENT_LETTER_TEXTS, ...layers.installation, ...layers.property }

test('Eigene Texte: welche Ebene gilt, je Baustein', () => {
  const own = { ...emptyRentTexts(), subject: 'Mieterhöhung' }
  expect(rentTextLevel(own, layers, 'subject')).toBe('own')
  expect(rentTextLevel(own, layers, 'greeting')).toBe('property')
  expect(rentTextLevel(own, layers, 'intro')).toBe('installation')
  expect(rentTextLevel(own, layers, 'closing')).toBe('default')
  // Ein leerer eigener Betreff heißt Vorgabe: es gilt die Ebene darüber.
  expect(rentTextLevel({ ...own, subject: '' }, layers, 'subject')).toBe('default')
  expect(rentTextLevel({ ...own, intro: '' }, layers, 'intro')).toBe('own')
})

test('Eigene Texte: angezeigt wird der eigene Text, sonst der geltende; ein Text gleich dem geltenden ist keiner', () => {
  const own = emptyRentTexts()
  expect(shownRentText(own, base, 'greeting')).toBe('Herzliche Grüße')
  const typed = setRentText(own, base, 'greeting', 'Beste Grüße')
  expect(typed.greeting).toBe('Beste Grüße')
  expect(setRentText(typed, base, 'greeting', 'Herzliche Grüße').greeting).toBeNull()
  // Ein geleerter Betreff bleibt leer im Feld (die Vorgabe springt nicht zurück), gilt aber als Vorgabe.
  expect(shownRentText(setRentText(own, base, 'subject', ''), base, 'subject')).toBe('')
})

test('Eigene Texte: geschickt wird nur, was eigen ist; unbekannte Platzhalter sind Meldungen am Feld', () => {
  const own = { ...emptyRentTexts(), subject: '', intro: '', closing: 'Danke, {Mieter}.' }
  expect(ownRentTextsBody(own)).toEqual({ intro: '', closing: 'Danke, {Mieter}.' })
  expect(rentTextProblems({ ...own, greeting: '{Gruss}' }).map((p) => p.field)).toEqual(['texts.greeting'])
  // Über das Formular des Schreibens: ohne eigene Texte kein Feld `texts`, mit eigenen nur diese.
  const value = rentLetterStart({ tenantName: 'Anna Becker' })
  const ready = { ...value, allLandlordsNamed: true, allTenantsNamed: true }
  const plain = rentLetterInput(ready, 'index')
  expect('body' in plain && !('texts' in plain.body)).toBe(true)
  const withTexts = rentLetterInput({ ...ready, texts: { ...emptyRentTexts(), closing: 'Danke.' } }, 'index')
  expect('body' in withTexts ? withTexts.body.texts : null).toEqual({ closing: 'Danke.' })
  const wrong = rentLetterInput({ ...ready, texts: { ...emptyRentTexts(), intro: '{Foo}' } }, 'index')
  expect('problems' in wrong ? wrong.problems.map((p) => p.field) : []).toEqual(['texts.intro'])
})

test('Vorlage: geschickt wird nur, was sich geändert hat; null nimmt die eigene Zeile weg', () => {
  const saved = { ...emptyRentTexts(), greeting: 'Viele Grüße' }
  const draft = { ...emptyRentTexts(), greeting: null, intro: 'Hallo' }
  expect(rentTextChanges(saved, draft)).toEqual({ greeting: null, intro: 'Hallo' })
})

test('Eigene Texte: die Sätze nennen, warum der Rest fest ist, und warnen vor Änderungen der Mietstruktur', () => {
  expect(FIXED_PARTS_NOTE).toMatch(/§ 558a Abs\. 1 BGB/)
  expect(FIXED_PARTS_NOTE).toMatch(/§ 558b Abs\. 3 BGB/)
  expect(FIXED_PARTS_NOTE).toMatch(/§ 557b Abs\. 3 BGB/)
  expect(FREE_TEXT_HINT).toMatch(/VIII ZR 108\/20/)
  expect(`${FIXED_PARTS_NOTE} ${FREE_TEXT_HINT}`).not.toMatch(/—/)
})
