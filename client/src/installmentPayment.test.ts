// #1094: „Zahlung erfassen“ an einer fälligen Rate belegt die Zahlung des Mietkontos so vor, wie die Vereinbarung sie
// heute erkennt: Nachzahlung mit Art „Abrechnung“ und Bestimmung auf die Abrechnung, Rückstand als Miete mit dem Monat
// der Vereinbarung, den die Rate deckt. Betrag ist der offene Teil der Rate, Datum heute. Gebucht wird erst im Fenster.
import { expect, test } from 'vitest'
import type { InstallmentPlanView } from './types'
import { payableRate, ratePaymentForm, rateRest, rateRestText } from './installmentPayment'

const ARREARS: InstallmentPlanView = {
  id: 'ip', tenancyId: 't1', subject: 'arrears', months: [{ month: '2026-04', cents: 60000 }, { month: '2026-03', cents: 60000 }],
  agreedOn: '2026-05-04', createdOn: '2026-05-04', totalCents: 120000, acceleration: false,
  rates: [
    { dueOn: '2026-06-01', cents: 40000, paidCents: 40000, state: 'paid' },
    { dueOn: '2026-07-01', cents: 40000, paidCents: 10000, state: 'overdue' },
    { dueOn: '2026-08-01', cents: 40000, paidCents: 0, state: 'open' },
  ],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Mietrückstand März und April 2026',
  paidCents: 50000, openCents: 70000, overdueCents: 30000,
  openMonths: [{ month: '2026-03', cents: 10000 }, { month: '2026-04', cents: 60000 }],
}
const SETTLEMENT: InstallmentPlanView = {
  id: 'p1', tenancyId: 't', subject: 'settlement', designation: 'nk:2025', agreedOn: '2026-11-15', createdOn: '2026-11-15', totalCents: 30000, acceleration: false,
  rates: [
    { dueOn: '2026-12-01', cents: 15000, paidCents: 15000, state: 'paid' },
    { dueOn: '2027-01-01', cents: 15000, paidCents: 0, state: 'open' },
  ],
  tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Nachzahlung aus der Betriebskostenabrechnung 2025',
  paidCents: 15000, openCents: 15000, overdueCents: 0,
}

test('nur fällige oder überfällige, nicht gedeckte Raten sind zu erfassen', () => {
  expect(ARREARS.rates.map((_, k) => payableRate(ARREARS, k, '2026-07-15'))).toEqual([false, true, false])
  // Am Fälligkeitstag selbst ist die Rate fällig, auch wenn sie noch nicht überfällig heißt
  expect(payableRate(ARREARS, 2, '2026-08-01')).toBe(true)
  expect(payableRate(SETTLEMENT, 1, '2026-12-31')).toBe(false)
  expect(payableRate(SETTLEMENT, 1, '2027-01-01')).toBe(true)
  // Ist auf die Vereinbarung nichts mehr offen (gedeckelt), gibt es nichts zu erfassen
  expect(payableRate({ ...ARREARS, openCents: 0, capped: true }, 1, '2026-07-15')).toBe(false)
})

test('Rückstand: Miete mit dem ältesten Monat, auf dem noch etwas offen ist, höchstens dessen offener Teil (Durchsicht M1)', () => {
  // Offen sind März 100 € und April 600 €; der offene Teil der zweiten Rate (300 €) liegt auf beiden.
  expect(ratePaymentForm(ARREARS, 1, '2026-07-15')).toEqual({
    tenancyId: 't1', date: '2026-07-15', amount: '100,00', note: 'Rate vom 01.07.2026: Mietrückstand März und April 2026',
    kind: 'rent', designatedMonth: '2026-03',
  })
  expect(rateRest(ARREARS, 1, '2026-07-15')).toEqual({ paidMonth: '2026-03', month: '2026-04', cents: 20000 })
  expect(rateRestText({ paidMonth: '2026-03', month: '2026-04', cents: 20000 }).replace(/\u00a0/g, ' ')).toBe(
    'Diese Zahlung deckt nur den März 2026 der Vereinbarung. Der Rest der Rate, 200,00 €, gilt dem April 2026: Erfassen Sie ihn nach dem Anlegen als zweite Zahlung mit diesem Monat.')
})

test('Durchsicht M1: ist ein späterer Monat schon direkt bezahlt, trifft die Zahlung den noch offenen früheren', () => {
  // Gezahlt 500 € der Vereinbarung, aber auf den April: offen ist der März ganz, der April nur noch mit 200 €.
  const v: InstallmentPlanView = { ...ARREARS, openMonths: [{ month: '2026-03', cents: 60000 }, { month: '2026-04', cents: 10000 }] }
  expect(ratePaymentForm(v, 1, '2026-07-15')).toMatchObject({ amount: '300,00', designatedMonth: '2026-03' })
  expect(rateRest(v, 1, '2026-07-15')).toBeNull()
  // Ohne Angabe je Monat (ältere Fassung des Servers) kein Formular: lieber nichts als ein falscher Monat
  expect(ratePaymentForm({ ...ARREARS, openMonths: undefined }, 1, '2026-07-15')).toBeNull()
})

test('Nachzahlung: Art „Abrechnung“ mit der Abrechnung als Bestimmung', () => {
  expect(ratePaymentForm(SETTLEMENT, 1, '2027-01-04')).toEqual({
    tenancyId: 't', date: '2027-01-04', amount: '150,00', note: 'Rate vom 01.01.2027: Nachzahlung aus der Betriebskostenabrechnung 2025',
    kind: 'settlement', designatedMonth: '', designatedSettlement: 'nk:2025',
  })
})

test('nicht fällig oder bezahlt: kein Formular; höchstens, was auf die Vereinbarung noch offen ist', () => {
  expect(ratePaymentForm(ARREARS, 0, '2026-07-15')).toBeNull()
  expect(ratePaymentForm(ARREARS, 2, '2026-07-15')).toBeNull()
  expect(rateRest(SETTLEMENT, 1, '2027-01-04')).toBeNull()
})
