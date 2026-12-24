// Freier Brief (#1226), ohne DOM.
import { expect, test } from 'vitest'
import { EMPTY_FREE_LETTER, parseFreeLetterContent, parseFreeLetterTemplate, parseLettersToFile } from '../../shared/freeLetter.ts'
import { freeLetter, freeLetterProblems, letterGaps, letterParagraphs, tenantRecipient } from './freeLetter'

const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: '', paymentDeadlineDays: 30 }
const PROPERTY = { id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const UNIT = { id: 'u', name: 'EG links' }
const TENANCY = { id: 't', tenantName: 'Erika Mustermann', end: null }
const to = (over: Partial<Parameters<typeof tenantRecipient>[0]> = {}) => tenantRecipient({ tenancy: TENANCY, unit: UNIT, units: [UNIT], property: PROPERTY, landlord: LANDLORD, today: '2026-12-24', ...over })
const texts = { ...EMPTY_FREE_LETTER, subject: 'Schornsteinfeger am 12.01.', body: 'in {Wohnung}, {Objekt}, kommt er am Vormittag.\n\nBitte öffnen Sie, {Name}.' }

test('#1226 Anschrift, Anrede, Ort und Datum wie die übrigen Schreiben, Platzhalter eingesetzt', () => {
  const l = freeLetter(texts, to())
  expect(l.head.recipient).toEqual(['Erika Mustermann', 'Lindenweg 12', '12345 Musterstadt'])
  expect(l.head.info.at(-1)).toEqual({ label: null, value: 'Beispielstadt, 24.12.2026' })
  expect([l.salutation, l.greeting, l.signature]).toEqual(['Guten Tag Erika Mustermann,', 'Mit freundlichen Grüßen', 'Petra Vermieterin'])
  expect(letterParagraphs(l.body)).toEqual(['in EG links, Lindenweg 12, 12345 Musterstadt, kommt er am Vormittag.', 'Bitte öffnen Sie, Erika Mustermann.'])
  const own = freeLetter(texts, to({ tenancy: { ...TENANCY, letterSalutation: 'Sehr geehrte Frau Mustermann', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', end: '2026-06-30' } }))
  expect(own.salutation).toBe('Sehr geehrte Frau Mustermann,')
  expect(own.head.recipient).toEqual(['Erika Mustermann', 'Neue Straße 5', '99999 Anderswo'])
})

test('#1226 fehlende Angaben: keine Anschrift, nach dem Auszug die alte, leerer Platzhalter nur, wenn er vorkommt', () => {
  expect(letterGaps(texts, to())).toEqual([])
  expect(letterGaps(texts, to({ property: { ...PROPERTY, address: '' } })).join(' ')).toMatch(/keine Anschrift/)
  expect(letterGaps(texts, to({ tenancy: { ...TENANCY, end: '2026-06-30' } }))).toHaveLength(1)
  const noUnit = to({ unit: { id: 'u', name: '-' } })
  expect(letterGaps(texts, noUnit).join(' ')).toMatch(/Für \{Wohnung\} ist nichts eingetragen/)
  expect(letterGaps({ ...texts, body: 'Hallo.' }, noUnit)).toEqual([])
})

test('#1226 Prüfung: Betreff und Text fehlen, unbekannter Platzhalter, {Anrede} nur in der Anrede', () => {
  expect(freeLetterProblems('tenant', EMPTY_FREE_LETTER).map((p) => p.field)).toEqual(['texts.subject', 'texts.body'])
  expect(freeLetterProblems('tenant', texts)).toEqual([])
  expect(freeLetterProblems('tenant', { ...texts, body: 'Hallo {Mieter}' })[0]?.text).toMatch(/Den Platzhalter \{Mieter\} gibt es nicht/)
  expect(freeLetterProblems('tenant', { ...texts, body: '{Anrede}' })[0]?.text).toMatch(/gilt nur für „Anrede“/)
  expect(freeLetterProblems('tenant', { ...texts, body: 'a { b' })[0]?.text).toMatch(/etwa \{Name\}/)
})

test('#1226 Vorlage und fertiger Brief kommen unverändert durch die Prüfung des Servers, Unvollständiges nicht', () => {
  expect(parseFreeLetterTemplate({ audience: 'tenant', name: '  Hinweis  1 ', ...texts })).toEqual({ template: { audience: 'tenant', name: 'Hinweis 1', ...texts } })
  for (const bad of [{ audience: 'alle', name: 'x', ...texts }, { audience: 'tenant', name: ' ', ...texts }, { audience: 'tenant', name: 'x', ...texts, body: '{Name' }, { audience: 'tenant', name: 'x', ...texts, body: ' ' }]) expect(parseFreeLetterTemplate(bad)).toHaveProperty('error')
  const content = freeLetter(texts, to())
  expect(parseFreeLetterContent(JSON.parse(JSON.stringify(content)))).toEqual(content)
  expect(parseFreeLetterContent({ ...content, body: '' })).toBeNull()
  expect(parseLettersToFile({ letters: [{ tenancyId: 't', date: '2026-02-30', content }] })).toBeNull()
  expect(parseLettersToFile({ letters: [{ tenancyId: 't', date: '2026-12-24', content }] })).toHaveLength(1)
})
