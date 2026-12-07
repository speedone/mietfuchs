// Eigene Texte im Schreiben einer Mieterhöhung (#793), ohne DOM: welche Ebene gilt, was angezeigt und was geschickt wird.
import { expect, test } from 'vitest'
import { DEFAULT_RENT_LETTER_TEXTS, RENT_LETTER_FIELDS } from '../../shared/rentLetterTexts.ts'
import { fixedPartsNote, freeTextHint, rentTextWarnings, emptyRentTexts, ownRentTextsBody, rentTextChanges, rentTextLevel, rentTextProblems, setRentText, shownRentText } from './rentLetterTextsForm'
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

test('Eigene Texte: die Sätze nennen je Art, warum der Rest fest ist, und warnen vor Änderungen der Mietstruktur', () => {
  const comparison = fixedPartsNote('comparison')
  expect(comparison).toMatch(/§ 558a Abs\. 1 BGB/)
  expect(comparison).toMatch(/§ 558b Abs\. 3 BGB/)
  // Durchsicht S3: behoben durch ein neues Verlangen oder im Rechtsstreit, dann läuft die Zustimmungsfrist erneut; kein „erst“.
  expect(comparison).toMatch(/neues Verlangen/)
  expect(comparison).toMatch(/Rechtsstreit/)
  expect(comparison).not.toMatch(/\berst\b/)
  expect(fixedPartsNote('index')).toMatch(/§ 557b Abs\. 3 BGB/)
  expect(fixedPartsNote('index')).not.toMatch(/§ 558/)
  // K3: der BGH-Satz nur bei der Vergleichsmiete, mit der nachgelesenen Randnummer; bei der Indexmiete § 557b Abs. 3.
  expect(freeTextHint('comparison')).toMatch(/VIII ZR 108\/20, Rn\. 18/)
  expect(freeTextHint('index')).toMatch(/§ 557b Abs\. 3 BGB/)
  expect(freeTextHint('index')).not.toMatch(/VIII ZR/)
  for (const k of ['comparison', 'index'] as const) expect(`${fixedPartsNote(k)} ${freeTextHint(k)}`).not.toMatch(/—/)
})

test('Eigene Texte (Durchsicht S2): Beträge, Prozente, Monate und Jahre ohne Platzhalter sind eine Warnung, keine Sperre', () => {
  for (const t of ['Die Miete steigt auf 550 €.', 'Die Miete steigt auf 550,00 EUR.', 'um 5 %', 'ab März', 'seit 2020 unverändert', 'ab 1. Februar']) {
    expect(rentTextWarnings(t), t).toHaveLength(1)
  }
  for (const t of ['{NeueMiete} ab {AbMonat}', 'Wohnung 12, 2. OG', 'Guten Tag {Mieter},', '']) expect(rentTextWarnings(t), t).toEqual([])
  expect(rentTextWarnings('550 €')[0]).toMatch(/\{NeueMiete\}, \{BisherigeMiete\}, \{AbMonat\}/)
  // Gesperrt wird nichts: das Formular prüft nur Platzhalter.
  expect(rentTextProblems({ ...emptyRentTexts(), intro: 'Die Miete steigt auf 550 €.' })).toEqual([])
})

test('Platzhalter (K4): {NeueMiete} und {BisherigeMiete} sagen, was sie enthalten', () => {
  const label = (id: string) => RENT_LETTER_FIELDS.find((f) => f.id === id)?.label ?? ''
  expect(label('NeueMiete')).toMatch(/ohne Stellplatz und Vorauszahlungen/)
  expect(label('NeueMiete')).toMatch(/Inklusivmiete/)
  expect(label('BisherigeMiete')).toMatch(/ohne Stellplatz und Vorauszahlungen/)
})
