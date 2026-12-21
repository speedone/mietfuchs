// Schreiben zu einer Forderung gegen den Mieter und Zahlungserinnerung dazu (#1071), ohne DOM.
import { expect, test } from 'vitest'
import { claimLetter, claimLetterChoices, claimLimitationNotice } from './claimLetter'
import type { TenantClaimView } from './types'

const flat = (s: string) => s.replace(/[\u00a0\u202f]/g, " ")
const LANDLORD = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: 'Tel. 0123 456789', iban: 'DE02120300000000202051' }
const PROPERTY = { name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }
const TENANCY = { tenantName: 'Erika Mustermann', correspondenceAddress: 'Neue Straße 5, 99999 Anderswo', letterSalutation: 'Sehr geehrte Frau Mustermann' }
const claim = (over: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: 'forderung:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'damage', reason: 'Brandfleck',
  label: 'Schaden: Brandfleck vom 01.03.2026', date: '2026-03-01', amountCents: 25000, paidCents: 5000, openCents: 20000,
  payments: [{ paymentId: 'p1', date: '2026-04-01', cents: 5000 }], ...over,
})
const base = { tenancy: TENANCY, property: PROPERTY, landlord: LANDLORD, today: '2026-08-01', payBy: '2026-08-15', extra: '', qr: false }

test('Schreiben zur Forderung: Aufstellung mit Betrag, Gezahltem und Offenem, Bitte um Zahlung mit IBAN und Zweck', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim()] })
  expect(l.subject).toBe('Forderung: Schaden: Brandfleck vom 01.03.2026\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(l.salutation).toBe('Sehr geehrte Frau Mustermann,')
  expect(l.intro).toBe('aus dem Mietverhältnis für EG links, Lindenweg 12, 12345 Musterstadt ist mit Stand vom 01.08.2026 die folgende Forderung offen:')
  expect(l.rows.map((r) => [r.key, r.label, flat(r.open)])).toEqual([['forderung:c1', 'Schaden: Brandfleck vom 01.03.2026', '200,00 €']])
  expect(flat(l.rows[0]?.amount ?? '')).toBe('250,00 €')
  expect(flat(l.rows[0]?.paid ?? '')).toBe('50,00 € am 01.04.2026')
  expect(flat(l.total)).toBe('200,00 €')
  expect(flat(l.payment)).toBe('Bitte überweisen Sie den offenen Betrag von 200,00 € bis zum 15.08.2026 auf das Konto mit der IBAN DE02 1203 0000 0000 2020 51 (Petra Vermieterin). Geben Sie als Verwendungszweck bitte „Forderung, EG links“ an.')
  expect(l.qr).toBeNull()
})

test('Zahlungserinnerung: eigener Betreff, mehrere Forderungen, Summe, QR-Code mit derselben Summe und demselben Zweck', () => {
  const two = [claim(), claim({ designation: 'forderung:c2', claimId: 'c2', kind: 'key', label: 'Schlüssel: Haustür vom 02.03.2026', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [] })]
  const l = claimLetter({ ...base, mode: 'reminder', claims: two, qr: true })
  expect(l.subject).toBe('Zahlungserinnerung: Forderungen aus dem Mietverhältnis\nEG links, Lindenweg 12, 12345 Musterstadt')
  expect(l.intro).toMatch(/sind mit Stand vom 01\.08\.2026 die folgenden Forderungen noch offen:$/)
  expect(flat(l.total)).toBe('290,00 €')
  expect(l.rows[1]?.paid).toBeNull()
  expect(l.qr?.amountCents).toBe(29000)
  expect(l.qr?.purpose).toBe('Forderung, EG links')
  expect(l.closing).toMatch(/schon gezahlt, ist dieses Schreiben damit erledigt/)
})

test('ohne IBAN nur die Bitte um Zahlung; zusätzlicher Absatz in Absätzen', () => {
  const l = claimLetter({ ...base, mode: 'statement', claims: [claim()], landlord: { ...LANDLORD, iban: '' }, extra: 'Erster.\n\nZweiter.' })
  expect(flat(l.payment)).toBe('Bitte zahlen Sie den offenen Betrag von 200,00 € bis zum 15.08.2026. Geben Sie dabei bitte „Forderung, EG links“ an.')
  expect(l.extra).toEqual(['Erster.', 'Zweiter.'])
})

test('keine Rechtsfolgen und kein „ich“ oder „wir“ im Brief', () => {
  for (const mode of ['statement', 'reminder'] as const) {
    const l = claimLetter({ ...base, mode, claims: [claim()] })
    const text = [l.subject, l.intro, l.payment, l.closing, ...l.rows.map((r) => r.label)].join(' ')
    expect(text).not.toMatch(/Verzug|Zinse|Kündig|Mahn|Gebühr|Gericht|§/)
    expect(text).not.toMatch(/\b(ich|wir|mir|uns|mein|unser)\b/i)
  }
})

test('Auswahl: nur offene, nicht abgelöste Forderungen dieses Mietverhältnisses, die gewählte zuerst', () => {
  const all = [
    claim({ designation: 'a', openCents: 0 }),
    claim({ designation: 'b' }),
    claim({ designation: 'c', superseded: true }),
    claim({ designation: 'd', tenancyId: 't2' }),
    claim({ designation: 'e', kind: 'other' }),
  ]
  expect(claimLetterChoices(all, 't1', 'e').map((c) => c.designation)).toEqual(['e', 'b'])
})

test('Hinweis zur Verjährung im Fenster: nur mit Ende nach § 548 BGB, nennt § 204 BGB', () => {
  expect(claimLimitationNotice([claim()], '2026-08-01')).toBeNull()
  const c = claim({ limitation: { rule: 'return', returnFrom: '2026-06-30', returnBasis: 'end', returnUntil: '2026-12-30', regularUntil: null } })
  expect(claimLimitationNotice([c], '2026-08-01')).toBe('Die Verjährung nach § 548 Abs. 1 BGB endet für „Schaden: Brandfleck vom 01.03.2026“ mit Ablauf des 30.12.2026. Ein Schreiben oder eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).')
})
