// @vitest-environment jsdom
// #1094: „Zahlung erfassen“ an einer Rate der Ratenvereinbarung springt ins Mietkonto und öffnet dort das gewohnte
// Formular „Zahlung anlegen“, vorbelegt. Gebucht wird erst mit „Anlegen“, über dieselbe Route wie jede Zahlung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentLedger, RentMonth, SettlementClaim, Tenancy, Unit } from '../types'
import type { PaymentForm } from '../paymentForm'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'
import { calendarPeriod } from '../../../shared/period.ts'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 60000 }] }
const month = (m: number): RentMonth => ({ month: m, baseRentCents: 60000, prepaymentCents: 0, flatRateCents: 0, sollCents: 60000, paidCents: 60000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0 })
const LEDGER: RentLedger = {
  year: YEAR,
  rows: [{
    tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', months: Array.from({ length: 12 }, (_, i) => month(i + 1)),
    sollYearCents: 720000, baseRentYearCents: 720000, prepaymentYearCents: 0, flatRateYearCents: 0,
    paidYearCents: 720000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 720000, arrearsCents: 0, openMonths: 0,
    notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
  }],
  carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 720000, paidYearCents: 720000, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
}
const CLAIM: SettlementClaim = {
  key: 'k', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', tenancyEnd: null, designation: 'objekt-1|2024-01', label: 'Abrechnung 2024',
  source: { kind: 'property', propertyId: 'objekt-1', period: calendarPeriod(YEAR - 1) }, periodTo: `${YEAR - 1}-12-31`, sentAt: null, closedOn: `${YEAR}-02-01`, dueCents: 30000, openCents: 15000, payments: [],
  installmentPlanId: 'p1', installmentOverdueCents: 15000, installmentSuggestedCents: 15000,
}

let sent: { url: string; method: string; body: Record<string, unknown> }[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? 'null')) })
      return json({ id: 'neu' })
    }
    const path = url.split('?')[0] ?? url
    if (path.startsWith('/api/rentledger/')) return json(LEDGER)
    if (path === '/api/settlement-claims') return json({ claims: [CLAIM], unassigned: [] })
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': [TENANCY],
      '/api/units': UNITS,
    }
    return json(responses[path] ?? [])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Der Aufrufer nimmt das Ziel nicht zurück (`onFocusDone` ist hier nur ein Spion): Das Mietkonto wendet es trotzdem nur
// einmal an (Durchsicht C4).
const shell = (form: PaymentForm, onFocusDone = vi.fn(), notice?: string) => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'newPayment', form, ...(notice ? { notice } : {}) }} onFocusDone={onFocusDone} /></UIProvider></PropertyProvider></PeriodProvider>)
  return onFocusDone
}

test('Rückstand: das Formular öffnet als Miete mit Betrag und Monat; gebucht wird erst mit „Anlegen“', async () => {
  const done = shell({ tenancyId: 't1', date: `${YEAR}-03-05`, amount: '300,00', note: 'Rate vom 01.03.: Mietrückstand', kind: 'rent', designatedMonth: `${YEAR - 1}-10` })
  const dialog = await screen.findByRole('dialog', { name: 'Zahlung anlegen' }, { timeout: 5000 })
  expect(done).toHaveBeenCalled()
  expect((within(dialog).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('300,00')
  expect(sent).toEqual([])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && s.url.startsWith('/api/payments'))).toBe(true))
  const post = sent.find((s) => s.method === 'POST' && s.url.startsWith('/api/payments')) ?? expect.fail('nichts gesendet')
  expect(post.body).toMatchObject({ tenancyId: 't1', amountCents: 30000, kind: 'rent', date: `${YEAR}-03-05`, designatedMonth: `${YEAR - 1}-10` })
})

test('Nachzahlung: Art „Abrechnung“, die Auswahl zeigt die Abrechnung der Vereinbarung und sendet sie', async () => {
  shell({ tenancyId: 't1', date: `${YEAR}-03-05`, amount: '150,00', note: 'Rate', kind: 'settlement', designatedMonth: '', designatedSettlement: 'objekt-1|2024-01' })
  const dialog = await screen.findByRole('dialog', { name: 'Zahlung anlegen' }, { timeout: 5000 })
  const art = within(dialog).getByLabelText(/^Art$/) as HTMLSelectElement
  expect(art.value).toBe('settlement')
  const target = await within(dialog).findByLabelText(/^Für Abrechnung/) as HTMLSelectElement
  await waitFor(() => expect(target.options[target.selectedIndex]?.textContent).toMatch(/^Abrechnung 2024/))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST')).toBe(true))
  const post = sent.find((s) => s.method === 'POST') ?? expect.fail('nichts gesendet')
  expect(post.body).toMatchObject({ amountCents: 15000, kind: 'settlement', designatedSettlement: 'objekt-1|2024-01' })
})

test('Durchsicht C4: das Ziel gilt einmal; nach dem Anlegen öffnet das Formular nicht wieder, auch wenn der Aufrufer neu zeichnet', async () => {
  const form: PaymentForm = { tenancyId: 't1', date: `${YEAR}-03-05`, amount: '300,00', note: 'Rate', kind: 'rent', designatedMonth: `${YEAR - 1}-10` }
  const focus = { kind: 'newPayment' as const, form }
  const page = (done: () => void) => <PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={focus} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>
  const { rerender } = render(page(() => {}))
  const dialog = await screen.findByRole('dialog', { name: 'Zahlung anlegen' }, { timeout: 5000 })
  fireEvent.change(within(dialog).getByLabelText(/^Betrag/), { target: { value: '120,00' } })
  // Neu gezeichnet mit einem neuen Rückruf (wie ein Aufrufer mit Pfeilfunktion): Die Eingabe bleibt
  rerender(page(() => {}))
  expect((within(screen.getByRole('dialog', { name: 'Zahlung anlegen' })).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('120,00')
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Zahlung anlegen' })).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST')).toBe(true))
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ amountCents: 12000 })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Zahlung anlegen' })).toBeNull())
  rerender(page(() => {}))
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByRole('dialog', { name: 'Zahlung anlegen' })).toBeNull()
})

test('Durchsicht M1: liegt die Rate auf zwei Monaten, nennt das Formular den Rest mit Monat und Betrag', async () => {
  const notice = 'Diese Zahlung deckt nur den Oktober der Vereinbarung. Der Rest der Rate, 50,00 €, gilt dem November: Erfassen Sie ihn nach dem Anlegen als zweite Zahlung mit diesem Monat.'
  shell({ tenancyId: 't1', date: `${YEAR}-03-05`, amount: '150,00', note: 'Rate', kind: 'rent', designatedMonth: `${YEAR - 1}-10` }, vi.fn(), notice)
  const dialog = await screen.findByRole('dialog', { name: 'Zahlung anlegen' }, { timeout: 5000 })
  expect(within(dialog).getByText(notice)).toBeTruthy()
})
