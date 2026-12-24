// Eigene Texte in Zahlungserinnerungen und im Schreiben zur Forderung (#1225), ohne DOM. Den Wortlaut ohne eigene Texte halten
// rentLetter.test.ts, claimLetter.test.ts und settlementReminder.test.ts fest.
import { expect, test } from 'vitest'
import { claimsInPurpose } from '../../server/src/bank/purposeClaims.ts'
import { DEMAND_LETTER_SETS, mergeDemandLetterTexts } from '../../shared/demandLetterTexts.ts'
import { periodKey } from '../../shared/period.ts'
import { claimLetter } from './claimLetter'
import { demandGaps, demandTextWarnings, PURPOSE_NOTHING_LEFT, PURPOSE_TOO_LONG } from './demandLetter'
import { rentReminderLetter } from './rentLetter'
import { reminderView } from './settlementReminder'
import type { RentStatementView, SettlementClaim, TenantClaimView } from './types'

const flat = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')
const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: 'DE02120300000000202051' }
const PROPERTY = { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const TENANCY = { tenantName: 'Erika Mustermann', letterSalutation: 'Sehr geehrte Frau Mustermann' }
const base = { tenancy: TENANCY, property: PROPERTY, landlord: LANDLORD, today: '2026-08-01', payBy: '2026-08-15' }
const claim = (over: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'claim:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'damage', reason: 'Brandfleck',
  label: 'Schaden: Brandfleck vom 01.03.2026', date: '2026-03-01', amountCents: 25000, paidCents: 5000, openCents: 20000, payments: [], ...over,
})
const VIEW: RentStatementView = {
  statement: {
    year: 2026, asOf: '2026-08-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', row: null, months: [], open: [], openTotalCents: 60000,
    account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: 0 }, recording: { rentRecorded: true, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] },
  },
  depositRentCents: 0,
  reminder: { asOf: '2026-08-01', totalCents: 60000, open: [{ month: '2026-07', dueOn: '2026-07-03', openCents: 60000 }] },
}
const SETTLEMENT: SettlementClaim = {
  key: 'k', designation: 'objekt:h|2025-01', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', tenancyEnd: null,
  label: 'Abrechnung 2025', source: { kind: 'property', propertyId: 'h', period: periodKey('2025-01') }, periodTo: '2025-12-31',
  sentAt: null, closedOn: '2026-02-18', dueCents: 30000, openCents: 20000, payments: [],
}
const purposeIn = (text: string): string => /„(.*)“/.exec(text)?.[1] ?? ''

test('#1225 ohne eigene Texte ist jedes Schreiben dasselbe wie mit den ausdrücklichen Vorgaben', () => {
  const rent = { ...base, view: VIEW, extra: '', qr: true }
  expect(rentReminderLetter({ ...rent, texts: mergeDemandLetterTexts('rentReminder') })).toEqual(rentReminderLetter(rent))
  for (const mode of ['statement', 'reminder'] as const) {
    const input = { ...base, mode, claims: [claim()], extra: '', qr: true }
    expect(claimLetter({ ...input, texts: mergeDemandLetterTexts(mode === 'reminder' ? 'claimReminder' : 'claimStatement') })).toEqual(claimLetter(input))
  }
  const due = { ...base, claim: SETTLEMENT }
  expect(reminderView({ ...due, texts: mergeDemandLetterTexts('settlementReminder') })).toEqual(reminderView(due))
})

test('#1225 eigene Texte stehen an ihrer Stelle, Satz mit dem Stand, Beträge und Konto bleiben', () => {
  const texts = { subject: 'Erinnerung {Wohnung}', salutation: 'Liebe {Mieter},', intro: 'leider fehlt noch {Betrag}.', purpose: 'Miete {Wohnung} {Mieter}', closing: 'Bis zum {ZahlenBis}, danke.', greeting: 'Viele Grüße' }
  const v = rentReminderLetter({ ...base, view: VIEW, extra: '', qr: true, texts })
  expect([v.subject, v.salutation, flat(v.lead ?? ''), v.closing, v.greeting]).toEqual(['Erinnerung EG links', 'Liebe Erika Mustermann,', 'leider fehlt noch 600,00 €.', 'Bis zum 15.08.2026, danke.', 'Viele Grüße'])
  // Der feste Satz folgt als neuer Absatz und beginnt deshalb groß
  expect(v.intro).toMatch(/^Im Mietkonto für EG links/)
  expect(flat(v.payment)).toBe('Bitte überweisen Sie den offenen Betrag von 600,00 € bis zum 15.08.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin). Geben Sie als Verwendungszweck bitte „Miete EG links Erika Mustermann“ an.')
  expect(v.qr?.purpose).toBe('Miete EG links Erika Mustermann')
  expect(v.purposeProblem).toBeNull()

  const s = reminderView({ ...base, claim: SETTLEMENT, texts: { intro: 'es geht um die {Forderung}.', purpose: '{Zweck} {Mieter}', closing: '' } })
  expect(s.lead).toBe('es geht um die Abrechnung 2025.')
  expect(s.paragraphs).toHaveLength(2)
  expect(s.paragraphs[0]).toMatch(/^Aus der Abrechnung 2025 für/)
  expect(purposeIn(s.paragraphs[1] ?? '')).toBe('Abrechnung 2025, EG links Erika Mustermann')
})

test('#1225 leere Texte: Betreff, Anrede, Gruß und Zweck fallen auf die Vorgabe zurück, Einleitung und Schluss entfallen', () => {
  const plain = claimLetter({ ...base, mode: 'reminder', claims: [claim()], extra: '', qr: false })
  const v = claimLetter({ ...base, mode: 'reminder', claims: [claim()], extra: '', qr: false, unit: null, texts: { subject: '  ', salutation: '', greeting: '', intro: '', closing: '', purpose: '{Zweck}' } })
  expect([v.subject, v.salutation, v.greeting, v.payment]).toEqual([plain.subject, plain.salutation, plain.greeting, plain.payment])
  expect([v.lead, v.closing]).toEqual([null, null])
  expect(v.intro).toBe(plain.intro)
})

test('#1225 der eigene Zweck zur Forderung: Text und QR-Code gleich, höchstens 140 Zeichen, und mit {Zweck} am Anfang erkennt der Kontoauszug jede Forderung', () => {
  const claims = [claim(), claim({ designation: 'claim:c2', label: `Schlüssel: ${'Haustür und Briefkasten '.repeat(9).trim()} vom 02.03.2026`, date: '2026-03-02' }), claim({ designation: 'claim:c3', label: 'Schaden: Brandfleck im Flur vom 01.03.2026' })]
  for (const purpose of ['{Zweck}', '{Zweck} / {Mieter}', '{Zweck} – danke „sehr“']) {
    for (const c of claims) {
      const v = claimLetter({ ...base, mode: 'statement', claims: [c], extra: '', qr: true, texts: { purpose } })
      const text = purposeIn(v.payment)
      expect(v.purposeProblem).toBeNull()
      expect(text.length).toBeLessThanOrEqual(140)
      expect(v.qr?.purpose).toBe(text)
      expect(claimsInPurpose(text, claims)?.claims.map((x) => x.designation), text).toEqual([c.designation])
    }
  }
})

test('#1225 ein eingesetzt zu langer Zweck ist eine Meldung und wird nicht still gekürzt', () => {
  const long = { ...TENANCY, tenantName: 'Erika Mustermann und Maximilian von und zu Beispielhausen-Langenfeld' }
  const texts = { purpose: '{Zweck} {Mieter} {Mieter} {Objekt}' }
  expect(rentReminderLetter({ ...base, tenancy: long, view: VIEW, extra: '', qr: true, texts }).purposeProblem).toBe(PURPOSE_TOO_LONG)
  expect(claimLetter({ ...base, tenancy: long, mode: 'statement', claims: [claim()], extra: '', qr: true, texts }).purposeProblem).toBe(PURPOSE_TOO_LONG)
})

test('#1225 nach einer Anrede mit Ausrufezeichen beginnt der erste Satz groß', () => {
  const rent = { ...base, view: VIEW, extra: '', qr: true }
  expect(rentReminderLetter(rent).intro).toMatch(/^im Mietkonto/)
  expect(rentReminderLetter({ ...rent, texts: { salutation: 'Hallo {Mieter}!' } }).intro).toMatch(/^Im Mietkonto/)
})

test('#1225 ein benutzter Platzhalter ohne Wert wird vor dem Druck genannt', () => {
  const v = rentReminderLetter({ ...base, landlord: { ...LANDLORD, landlordName: '' }, view: VIEW, extra: '', qr: true })
  expect(demandGaps('rentReminder', undefined, v.values)).toBeNull()
  expect(demandGaps('rentReminder', { closing: 'Gruß von {Vermieter} aus {Wohnung}' }, v.values)).toBe('Für {Vermieter} ist nichts eingetragen; an dieser Stelle steht im Schreiben nichts.')
})

test('#1225 der Zweck in der Vorschau nur mit den Zeichen einer Überweisung; bleibt nichts, sagt es ein Hinweis', () => {
  expect(DEMAND_LETTER_SETS.rentReminder.shown?.('purpose', 'Miete „Mai“ \u{1F642}')).toBe("Miete 'Mai'")
  expect(DEMAND_LETTER_SETS.rentReminder.shown?.('intro', '„Mai“ \u{1F642}')).toBe('„Mai“ \u{1F642}')
  expect(demandTextWarnings('purpose', '\u{1F642}')).toEqual([PURPOSE_NOTHING_LEFT])
  expect(demandTextWarnings('purpose', '{Mieter} \u{1F642}')).toEqual([])
})
