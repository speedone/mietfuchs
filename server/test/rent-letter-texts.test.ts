// Eigene Texte im Schreiben einer Mieterhöhung (#793, shared/rentLetterTexts.ts): frei sind Betreff, Anrede, Einleitung,
// Schluss und Gruß; Platzhalter wie im Anschreiben der Abrechnung, ein unbekannter ist eine Meldung am Feld; Ebenen
// Vorgabe, Vorlage für alle Objekte, Objekt, Schreiben.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_RENT_LETTER_TEXTS, RENT_LETTER_BLOCK_IDS, mergeRentLetterTexts, parseRentLetterTexts, rentLetterOwnTexts, rentTemplateProblems, resolveRentTemplate } from '../../shared/rentLetterTexts.ts'
import { rentIncreaseLetterOf } from '../../shared/rentIncreaseLetter.ts'

test('Eigene Texte: Vorgaben ergeben das Schreiben wie bisher (Betreff nach Art, Anrede, Gruß; ohne Einleitung und Schluss)', () => {
  assert.deepEqual(RENT_LETTER_BLOCK_IDS, ['subject', 'salutation', 'intro', 'closing', 'greeting'])
  assert.deepEqual(DEFAULT_RENT_LETTER_TEXTS, { subject: '{Art}', salutation: '{Anrede}', intro: '', closing: '', greeting: 'Mit freundlichen Grüßen' })
})

test('Eigene Texte: unbekannter Platzhalter, einzelne Klammer und zu langer Text sind Meldungen', () => {
  assert.deepEqual(rentTemplateProblems('subject', 'Mieterhöhung {Wohnung} ab {AbMonat}'), [])
  assert.match(rentTemplateProblems('intro', 'Hallo {Name}').join(' '), /Den Platzhalter \{Name\} gibt es nicht/)
  assert.match(rentTemplateProblems('intro', 'Hallo {Mieter').join(' '), /Geschweifte Klammern/)
  assert.match(rentTemplateProblems('subject', 'x'.repeat(301)).join(' '), /höchstens 300 Zeichen/)
  assert.deepEqual(rentTemplateProblems('intro', 'x'.repeat(1500)), [])
  assert.match(rentTemplateProblems('intro', 'x'.repeat(1501)).join(' '), /höchstens 1\.500 Zeichen/)
})

test('Eigene Texte: Werte einsetzen, ein leerer Wert nimmt das Leerzeichen davor mit', () => {
  assert.equal(resolveRentTemplate('{Art}, Wohnung {Wohnung}', { Art: 'Mieterhöhungsverlangen', Wohnung: 'EG' }), 'Mieterhöhungsverlangen, Wohnung EG')
  assert.equal(resolveRentTemplate('Gruß {Vermieter}.', { Vermieter: '' }), 'Gruß.')
  // Ein Wert mit geschweiften Klammern wird nicht noch einmal gelesen.
  assert.equal(resolveRentTemplate('{Mieter}', { Mieter: 'Anna {Datum}', Datum: 'X' }), 'Anna {Datum}')
})

test('Eigene Texte: Ebenen übereinander, ein leerer Text bei Einleitung und Schluss heißt weglassen', () => {
  const merged = mergeRentLetterTexts({ intro: 'Hallo', greeting: 'Viele Grüße' }, { intro: '' }, { subject: 'Mieterhöhung' })
  assert.deepEqual(merged, { subject: 'Mieterhöhung', salutation: '{Anrede}', intro: '', closing: '', greeting: 'Viele Grüße' })
})

test('Eigene Texte: Vorlage aus einem Rumpf, leer bei Betreff, Anrede und Gruß heißt Vorgabe (null)', () => {
  assert.deepEqual(parseRentLetterTexts({ subject: ' ', intro: '', closing: 'Danke.\r\n', greeting: null }), { texts: { subject: null, intro: '', closing: 'Danke.', greeting: null } })
  assert.match(String(Reflect.get(parseRentLetterTexts({ verlangen: 'x' }), 'error')), /Einen Text „verlangen“ gibt es im Schreiben nicht/)
  assert.match(String(Reflect.get(parseRentLetterTexts({ intro: 'Hallo {Name}' }), 'error')), /Einleitung: Den Platzhalter \{Name\}/)
  assert.match(String(Reflect.get(parseRentLetterTexts({ intro: 3 }), 'error')), /kein Text/)
})

test('Eigene Texte im Schreiben: je Feld eine Meldung, leer bei Betreff, Anrede und Gruß fällt weg', () => {
  const problems: { field: string; text: string }[] = []
  assert.deepEqual(rentLetterOwnTexts({ subject: '', intro: 'Wie besprochen, {Mieter}:', closing: '' }, problems), { intro: 'Wie besprochen, {Mieter}:', closing: '' })
  assert.deepEqual(problems, [])
  const more: { field: string; text: string }[] = []
  rentLetterOwnTexts({ greeting: '{Gruss}' }, more)
  assert.deepEqual(more.map((p) => p.field), ['texts.greeting'])
})

test('Schreiben: ohne eigene Texte trägt der Rumpf kein Feld `texts`, mit eigenen nur diese', () => {
  const base = { recipientName: 'Anna Becker', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' }
  const plain = rentIncreaseLetterOf(base, 'index')
  assert.ok('letter' in plain && !('texts' in plain.letter))
  const own = rentIncreaseLetterOf({ ...base, texts: { subject: 'Anpassung Ihrer Miete', greeting: '' } }, 'index')
  assert.ok('letter' in own)
  if ('letter' in own) assert.deepEqual(own.letter.texts, { subject: 'Anpassung Ihrer Miete' })
  const wrong = rentIncreaseLetterOf({ ...base, texts: { intro: '{Foo}' } }, 'index')
  assert.deepEqual('problems' in wrong ? wrong.problems.map((p) => p.field) : [], ['texts.intro'])
})
