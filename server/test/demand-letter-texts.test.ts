// Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225): Platzhalter, Verwendungszweck, Ebenen.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEMAND_LETTER_KINDS, DEMAND_LETTER_SETS, demandSampleValues, demandTemplateProblems, mergeDemandLetterTexts, parseDemandLetterTexts } from '../../shared/demandLetterTexts.ts'

const kinds = DEMAND_LETTER_KINDS.map((k) => k.id)

test('#1225 die Vorgaben sind gültige Texte, jeder Platzhalter der Liste hat ein Beispiel', () => {
  for (const kind of kinds) {
    const set = DEMAND_LETTER_SETS[kind]
    for (const b of set.blocks) assert.deepEqual(demandTemplateProblems(kind, b.id, set.defaults[b.id]), [], `${kind} ${b.id}`)
    for (const [id, example] of Object.entries(demandSampleValues(kind))) assert.notEqual(example, '', id)
  }
})

test('#1225 ein unbekannter Platzhalter ist eine Meldung, ebenso einer am falschen Ort und eine einzelne Klammer', () => {
  assert.match(demandTemplateProblems('rentReminder', 'intro', 'Hallo {Name}').join(' '), /Den Platzhalter \{Name\} gibt es nicht/)
  assert.match(demandTemplateProblems('rentReminder', 'intro', 'Zu {Betreff}').join(' '), /\{Betreff\} gilt nur für „Betreff“/)
  assert.match(demandTemplateProblems('rentReminder', 'closing', 'Bis {ZahlenBis').join(' '), /Geschweifte Klammern/)
  assert.match(demandTemplateProblems('rentReminder', 'intro', '{constructor}').join(' '), /gibt es nicht/)
  assert.deepEqual(demandTemplateProblems('claimStatement', 'intro', '{Mieter} {Wohnung} {Objekt} {Forderung} {Betrag} {ZahlenBis} {Datum} {Vermieter}'), [])
  const bad = parseDemandLetterTexts('rentReminder', { intro: 'Hallo {Name}' })
  assert.match('error' in bad ? bad.error : '', /^Einleitung: Den Platzhalter \{Name\}/)
})

test('#1225 der Verwendungszweck ist frei; wovon die Erkennung im Kontoauszug abhängt, steht am Feld; „Kaution“ geht nicht', () => {
  for (const kind of ['settlementReminder', 'claimStatement', 'claimReminder'] as const) {
    assert.deepEqual(demandTemplateProblems(kind, 'purpose', 'Zahlung {Mieter}'), [])
    assert.match(DEMAND_LETTER_SETS[kind].blocks.find((b) => b.id === 'purpose')?.note ?? '', /unveränderten \{Zweck\}.*gewöhnliche/)
    assert.deepEqual(demandTemplateProblems(kind, 'purpose', 'M-17 {Zweck}'), [])
  }
  assert.deepEqual(demandTemplateProblems('rentReminder', 'purpose', 'Miete {Wohnung} {Mieter}'), [])
  assert.match(demandTemplateProblems('rentReminder', 'purpose', 'Kaution {Wohnung}').join(' '), /ohne das Wort „Kaution“/)
  assert.match(demandTemplateProblems('rentReminder', 'purpose', 'x'.repeat(141)).join(' '), /höchstens 140 Zeichen/)
})

test('#1225 Ebenen: leer heißt bei Betreff, Anrede, Verwendungszweck und Gruß „die Ebene darüber“, sonst „weglassen“', () => {
  const parsed = parseDemandLetterTexts('claimStatement', { subject: ' ', purpose: '', intro: '', closing: ' Danke.\r\nBis bald. ', greeting: null })
  assert.deepEqual(parsed, { texts: { subject: null, purpose: null, intro: '', closing: 'Danke.\nBis bald.', greeting: null } })
  const merged = mergeDemandLetterTexts('claimStatement', { closing: 'A', greeting: 'B' }, { closing: '' }, undefined)
  assert.equal(merged.closing, '')
  assert.equal(merged.greeting, 'B')
  assert.equal(merged.subject, '{Betreff}')
  assert.match(JSON.stringify(parseDemandLetterTexts('claimStatement', { foo: 'x' })), /gibt es im Schreiben nicht/)
})
