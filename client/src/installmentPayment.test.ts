// #1094: „Zahlung erfassen“ an einer fälligen Rate belegt die Zahlung des Mietkontos vor. Nachzahlung: Art „Abrechnung“
// mit Bestimmung auf die Abrechnung. Rückstand: der Vorschlag des Servers (auf Anfrage, nachgerechnet mit der Tilgung,
// Durchsicht M1, Leistung); die erste Zahlung im Formular, weitere als Satz; ohne Vorschlag ein leeres Formular mit Satz.
import { afterEach, expect, test, vi } from 'vitest'
import type { InstallmentPlanView } from './types'
import { fetchRatePayment, MANUAL_RATE_TEXT, payableRate, ratePayment } from './installmentPayment'

const nb = (s: string | undefined) => (s ?? '').replace(/\u00a0/g, ' ')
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
}
const PROPOSED = [{ designatedMonth: '2026-03', cents: 10000 }, { designatedMonth: '2026-04', cents: 15000 }, { cents: 5000 }]
afterEach(() => { vi.unstubAllGlobals() })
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
  // Nur der geführte Teil einer Rate ist zu erfassen (#1185); sonst nichts
  const partly = (untrackedCents: number): InstallmentPlanView => ({ ...ARREARS, rates: ARREARS.rates.map((r, k) => (k === 1 ? { ...r, untrackedCents } : r)) })
  expect(payableRate(partly(20000), 1, '2026-07-15')).toBe(true)
  expect(payableRate(partly(30000), 1, '2026-07-15')).toBe(false)
  // Ist auf die Vereinbarung nichts mehr offen (gedeckelt), gibt es nichts zu erfassen
  expect(payableRate({ ...ARREARS, openCents: 0, capped: true }, 1, '2026-07-15')).toBe(false)
})

test('Rückstand: die erste Zahlung des Vorschlags im Formular, jede weitere genau im Satz (Durchsicht M1)', () => {
  const got = ratePayment(ARREARS, 1, '2026-07-15', PROPOSED)
  expect(got?.rate).toEqual({ planId: 'ip', index: 1 })
  expect(got?.form).toEqual({
    tenancyId: 't1', date: '2026-07-15', amount: '100,00', note: 'Rate vom 01.07.2026: Mietrückstand März und April 2026',
    kind: 'rent', designatedMonth: '2026-03',
  })
  expect(nb(got?.notice)).toBe('Diese Rate geht nur mit 3 Zahlungen ganz auf die Vereinbarung. Dieses Formular ist die erste '
    + '(100,00 € für März 2026); erfassen Sie danach noch: 150,00 € für April 2026, 50,00 € ohne Monat.')
  // Eine Zahlung allein: kein Satz
  const one = ratePayment(ARREARS, 1, '2026-07-15', [{ designatedMonth: '2026-03', cents: 30000 }])
  expect(one?.form.amount).toBe('300,00')
  expect(one?.notice).toBeUndefined()
  // Ohne Monat vorgeschlagen: das Feld bleibt leer
  expect(ratePayment(ARREARS, 1, '2026-07-15', [{ cents: 30000 }])?.form.designatedMonth).toBe('')
})

test('Rückstand ohne sicheren Vorschlag: leeres Formular (Mietverhältnis, heute, Miete) und der Satz, von Hand zuzuordnen', () => {
  for (const payments of [[], undefined]) {
    const got = ratePayment(ARREARS, 1, '2026-07-15', payments)
    expect(got?.form).toMatchObject({ tenancyId: 't1', date: '2026-07-15', amount: '', kind: 'rent', designatedMonth: '' })
    expect(got?.notice).toBe(MANUAL_RATE_TEXT)
  }
})

test('Nachzahlung: Art „Abrechnung“ mit der Abrechnung als Bestimmung', () => {
  expect(ratePayment(SETTLEMENT, 1, '2027-01-04')).toEqual({ form: {
    tenancyId: 't', date: '2027-01-04', amount: '150,00', note: 'Rate vom 01.01.2027: Nachzahlung aus der Betriebskostenabrechnung 2025',
    kind: 'settlement', designatedMonth: '', designatedSettlement: 'nk:2025',
  } })
})

test('nicht fällig oder bezahlt: nichts', () => {
  expect(ratePayment(ARREARS, 0, '2026-07-15')).toBeNull()
  expect(ratePayment(ARREARS, 2, '2026-07-15')).toBeNull()
})

test('der Vorschlag kommt erst auf Anfrage, mit dem Tag dieses Rechners; eine Ablehnung geht an den Aufrufer (Durchsicht Leistung, Datum, S1)', async () => {
  const urls: string[] = []
  let fail = false
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    if (fail) return new Response(JSON.stringify({ error: 'kaputt' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    return new Response(JSON.stringify({ rate: 1, payments: PROPOSED }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }))
  const got = await fetchRatePayment(ARREARS, 1, '2026-07-15', 'obj')
  expect(urls).toEqual(['/api/installment-plans/ip/rates/1/proposal?today=2026-07-15&property=obj'])
  expect(got?.form.amount).toBe('100,00')
  // Lehnt der Server ab, kommt sein Satz beim Aufrufer an; kein Formular von Hand (Integrationsdurchsicht S1)
  fail = true
  await expect(fetchRatePayment(ARREARS, 1, '2026-07-15', 'obj')).rejects.toThrow('kaputt')
  // Nachzahlung und nicht fällige Raten fragen nicht
  urls.length = 0
  expect(await fetchRatePayment(SETTLEMENT, 1, '2027-01-04', 'obj')).toMatchObject({ form: { kind: 'settlement' } })
  expect(await fetchRatePayment(ARREARS, 2, '2026-07-15', 'obj')).toBeNull()
  expect(urls).toEqual([])
})

test('#1036: Rate einer Forderung belegt Art „Forderung“ mit ihrer Bestimmung vor', () => {
  const plan: InstallmentPlanView = { ...SETTLEMENT, subject: 'claim', designation: 'forderung:c1', label: 'Schaden: Brandfleck vom 10.05.2026' }
  const got = ratePayment(plan, 1, '2027-01-02')
  expect(got?.form).toEqual({
    tenancyId: 't', date: '2027-01-02', amount: '150,00', note: 'Rate vom 01.01.2027: Schaden: Brandfleck vom 10.05.2026',
    kind: 'tenantClaim', designatedMonth: '', designatedClaim: 'forderung:c1',
  })
})
