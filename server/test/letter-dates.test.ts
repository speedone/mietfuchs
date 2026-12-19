// #1038: Termine im Anschreiben unabhängig voneinander (shared/letterDates.ts, Entwurf
// docs/superpowers/specs/2026-12-19-vorlage-daten-design.md): ein festes Zahlungsdatum `{Zahlungstag}`, der Tag der
// Erstattung `{Erstattungstag}`, eigene Tage bis zum Einzug und der Monat der neuen Vorauszahlung als Vorgabe der Vorlage.
// Ohne Angabe gilt das Verhalten vorher.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LETTER_TEXTS, LETTER_FIELDS, RENDER_FIELDS, adjustFromFor, lettersOf, renderLetterText, templateProblems, letterPrintDays } from '../../shared/letter.ts'
import { ADJUST_FROM_MONTHS_MAX, CREDIT_DAYS_MAX, DEFAULT_ADJUST_FROM_MONTHS, effectiveLetterDates, parseLetterDates, payDateOf, creditDateOf, letterDatesLabel } from '../../shared/letterDates.ts'
import { GLOSSARY } from '../../shared/glossary.ts'
import { GUIDES } from '../../shared/guides.ts'
import type { LetterDates, Property, TenancyLetter } from '../../shared/types.ts'
import { calendarYearPeriod, settlementPeriod } from '../../shared/period.ts'

const plain = (s: string | null | undefined): string => (s ?? '').replace(/\s/g, ' ')

test('#1038: ohne Angabe gelten die Vorgaben, die das bisherige Verhalten ergeben', () => {
  assert.deepEqual(effectiveLetterDates(undefined, undefined), { creditDays: null, debitDays: null, adjustFromMonths: DEFAULT_ADJUST_FROM_MONTHS })
  assert.equal(DEFAULT_ADJUST_FROM_MONTHS, 2)
  // Der übernächste Monat wie bisher, nie im abgerechneten Zeitraum
  assert.equal(adjustFromFor('2026-03-15', '2025-12-31'), '2026-05')
  assert.equal(adjustFromFor('2026-03-15', '2025-12-31', 1), '2026-04')
  assert.equal(adjustFromFor('2026-03-15', '2025-12-31', 6), '2026-09')
  assert.equal(adjustFromFor('2025-11-20', '2025-12-31', 1), '2026-01')
})

test('#1038: das Objekt erbt je Angabe von der Vorlage aller Objekte', () => {
  assert.deepEqual(effectiveLetterDates({ creditDays: 10, adjustFromMonths: 3 }, { adjustFromMonths: 1, debitDays: null }), { creditDays: 10, debitDays: null, adjustFromMonths: 1 })
  assert.deepEqual(effectiveLetterDates({ debitDays: 21 }, { debitDays: 28 }), { creditDays: null, debitDays: 28, adjustFromMonths: 2 })
})

test('#1038: parseLetterDates nimmt nur gültige Angaben, die Lastschrift nie unter 14 Tagen', () => {
  assert.deepEqual(parseLetterDates({ creditDays: 14, debitDays: 14, adjustFromMonths: 1 }), { dates: { creditDays: 14, debitDays: 14, adjustFromMonths: 1 } })
  assert.deepEqual(parseLetterDates({ creditDays: null }), { dates: { creditDays: null } })
  for (const bad of [{ creditDays: 0 }, { creditDays: CREDIT_DAYS_MAX + 1 }, { creditDays: 1.5 }, { debitDays: 13 }, { adjustFromMonths: 0 }, { adjustFromMonths: ADJUST_FROM_MONTHS_MAX + 1 }, { adjustFromMonths: '2' }, { other: 1 }]) {
    assert.ok('error' in parseLetterDates(bad), JSON.stringify(bad))
  }
  assert.ok('error' in parseLetterDates(null))
})

test('#1038: Zahlungstag und Erstattungstag rechnen vom Datum des Briefs, nie vor ihm', () => {
  assert.equal(payDateOf('2026-03-15', 30), '2026-04-14')
  // 0 oder ohne Angabe: wie {Zahlungsfrist} 30 Tage
  assert.equal(payDateOf('2026-03-15', 0), '2026-04-14')
  assert.equal(payDateOf('2026-03-15', null), '2026-04-14')
  assert.equal(creditDateOf('2026-03-15', 7, 30), '2026-03-22')
  // ohne eigene Erstattungsfrist die Zahlungsfrist
  assert.equal(creditDateOf('2026-03-15', null, 21), '2026-04-05')
})

test('#1038: neue Platzhalter sind Druckfelder in ihren Bausteinen', () => {
  assert.ok(RENDER_FIELDS.includes('Zahlungstag'))
  assert.ok(RENDER_FIELDS.includes('Erstattungstag'))
  assert.deepEqual(LETTER_FIELDS.find((f) => f.id === 'Zahlungstag')?.only, ['backPayment'])
  assert.deepEqual(LETTER_FIELDS.find((f) => f.id === 'Erstattungstag')?.only, ['credit', 'creditMovedOut'])
  assert.deepEqual(templateProblems('backPayment', 'Bitte zahlen Sie bis zum {Zahlungstag}.'), [])
  assert.equal(templateProblems('credit', 'bis zum {Zahlungstag}').length, 1)
  assert.deepEqual(templateProblems('creditMovedOut', 'bis zum {Erstattungstag}'), [])
  // Die Vorgabetexte bleiben wortgleich
  assert.ok(!Object.values(DEFAULT_LETTER_TEXTS).some((t) => t.includes('{Zahlungstag}') || t.includes('{Erstattungstag}')))
  const print = { date: '2026-03-15', attachments: 0, deadlineDays: 30, creditDays: 10, debitDays: 21 }
  assert.equal(renderLetterText('bis zum {Zahlungstag}', print), 'bis zum 14.04.2026')
  assert.equal(renderLetterText('bis zum {Erstattungstag}', print), 'bis zum 25.03.2026')
  assert.equal(renderLetterText('am {Einzugstag}', print), 'am 05.04.2026')
  // ohne eigene Tage wie bisher die Zahlungsfrist, bei Lastschrift mindestens 14
  assert.equal(renderLetterText('am {Einzugstag}', { date: '2026-03-15', attachments: 0, deadlineDays: 7 }), 'am 29.03.2026')
  assert.equal(renderLetterText('am {Erstattungstag}', { date: '2026-03-15', attachments: 0, deadlineDays: 7 }), 'am 22.03.2026')
})

const house: Property = { id: 'p', name: 'Haus', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const settlement = (balanceCents: number) => ({
  statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Erika', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: '2025-01-01', periodEnd: '2025-12-31', rows: [], totalShareCents: 1, total35aCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 11000, balanceCents }],
  period: settlementPeriod(calendarYearPeriod(2025)),
  daysInYear: 365,
})
const letterWith = (dates?: LetterDates, own: Record<string, TenancyLetter> = {}, balanceCents = -100) => lettersOf(settlement(balanceCents), {
  settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 },
  property: house,
  tenancies: [{ id: 't1', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }], correspondenceAddress: '' }],
  installation: { backPayment: 'Bitte überweisen Sie {Betrag} bis zum {Zahlungstag}.' }, propertyTexts: {}, own, asOf: '2026-03-15',
  ...(dates ? { letterDates: dates } : {}),
}).t1 ?? assert.fail('kein Anschreiben')

test('#1038: ohne Vorgabe der Termine trägt das Anschreiben keine Tage, der Monat bleibt der übernächste', () => {
  const letter = letterWith()
  assert.equal(letter.dates, undefined)
  assert.equal(letter.adjustment.from, '2026-05')
  // Der Platzhalter bleibt für den Druck stehen
  assert.equal(plain(letter.texts.backPayment), 'Bitte überweisen Sie 1,00 € bis zum {Zahlungstag}.')
  assert.deepEqual(letterPrintDays(letter), { deadlineDays: 30 })
})

test('#1038: der Monat der Vorlage gilt, eine Wahl am Mieter geht vor', () => {
  assert.equal(letterWith({ creditDays: null, debitDays: null, adjustFromMonths: 4 }).adjustment.from, '2026-07')
  const own = { t1: { texts: {}, adjustment: { mode: 'suggestion' as const, cents: null, from: '2026-06' } } }
  assert.equal(letterWith({ creditDays: null, debitDays: null, adjustFromMonths: 4 }, own).adjustment.from, '2026-06')
  // Durchsicht: Eine abweichende Vorgabe friert ein (der Versand prüft gegen sie), geht aber nicht in die Tage des Drucks.
  const four = letterWith({ creditDays: null, debitDays: null, adjustFromMonths: 4 })
  assert.deepEqual(four.dates, { adjustFromMonths: 4 })
  assert.deepEqual(letterPrintDays(four), { deadlineDays: 30 })
})

test('#1038: eigene Tage frieren mit dem Anschreiben ein und gehen in den Druck', () => {
  const letter = letterWith({ creditDays: 10, debitDays: 21, adjustFromMonths: 2 })
  assert.deepEqual(letter.dates, { creditDays: 10, debitDays: 21 })
  assert.deepEqual(letterPrintDays(letter), { deadlineDays: 30, creditDays: 10, debitDays: 21 })
  assert.deepEqual(letterWith({ creditDays: 10, debitDays: null, adjustFromMonths: 2 }).dates, { creditDays: 10 })
})

// Durchsicht #1038, K2: Die Meldungen nennen die Felder so, wie sie im Fenster heißen.
test('#1038: Beschriftungen der Meldungen wie die Felder', () => {
  assert.equal(letterDatesLabel('debitDays'), 'Einzug per Lastschrift nach Tagen')
  assert.equal(letterDatesLabel('adjustFromMonths'), 'Neue Vorauszahlung ab')
  assert.equal(letterDatesLabel('creditDays'), 'Erstattung nach Tagen')
})

// Durchsicht #1038, K1: „nicht ohne Mahnung in Verzug“ gilt so nur bei einem Verbraucher; bei einem gewerblichen Mieter
// tritt Verzug spätestens 30 Tage nach Fälligkeit und Zugang ein (§ 286 Abs. 3 BGB). Lexikon und Anleitung sagen beides.
test('#1038: Verzug nach § 286 Abs. 3 BGB bei gewerblichen Mietern in Lexikon und Anleitung', () => {
  const glossary = JSON.stringify(GLOSSARY.letterDates)
  const guides = JSON.stringify(GUIDES)
  for (const text of [glossary, guides.slice(guides.indexOf('{Zahlungstag}), rechnet Mietfuchs'), guides.indexOf('{Zahlungstag}), rechnet Mietfuchs') + 1200)]) {
    assert.match(text, /gewerblich/, 'nennt den gewerblichen Mieter')
    assert.match(text, /§ 286 Abs\. 3 BGB/)
  }
})
