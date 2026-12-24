// @vitest-environment jsdom
// Eine erfasste Zahlung berichtigen (#764): Datum, Betrag und Notiz im Fenster, verknüpfte Zahlungen gesperrt.

import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Payment, PaymentListItem, RentLedger, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const tenancy = (id: string, tenantName: string, start: string, end: string | null): Tenancy => ({
  id, unitId: 'u1', tenantName, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 80000 }],
})
const TENANCIES: Tenancy[] = [tenancy('t1', 'Müller', `${YEAR}-01-01`, null), tenancy('t0', 'Schmidt', '2015-01-01', `${YEAR - 1}-12-31`)]
const month = (m: number): RentMonth => ({ month: m, baseRentCents: 80000, prepaymentCents: 0, flatRateCents: 0, sollCents: 80000, paidCents: 80000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0 })
const LEDGER: RentLedger = {
  year: YEAR,
  rows: [{
    tenancyId: 't1', tenantName: 'Müller', unitName: 'EG', months: Array.from({ length: 12 }, (_, i) => month(i + 1)),
    sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0,
    paidYearCents: 960000, settlementYearCents: -20000, balanceCents: 0, dueSollCents: 960000, arrearsCents: 0, openMonths: 0,
    notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
  }],
  carriedOnly: [],
  settlementOnly: [{ tenancyId: 't0', tenantName: 'Schmidt', unitName: 'EG', settlementYearCents: 12345 }],
  totals: { sollYearCents: 960000, paidYearCents: 960000, settlementYearCents: -20000 + 12345, openCents: 0, notDemandableCents: 0 },
}
const PAYMENTS: Payment[] = [
  { id: 'p1', tenancyId: 't1', date: `${YEAR}-06-15`, amountCents: -20000, kind: 'settlement' },
  { id: 'p2', tenancyId: 't0', date: `${YEAR}-04-10`, amountCents: 12345, kind: 'settlement' },
]

let sent: { url: string; method: string; body: unknown }[]
let ledger: RentLedger
let payments: PaymentListItem[]

beforeEach(() => {
  sent = []
  ledger = LEDGER
  payments = PAYMENTS
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? 'null')) })
      return new Response(JSON.stringify({ id: 'neu' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': TENANCIES,
      '/api/payments': payments,
      '/api/units': UNITS,
    }
    const body = path.startsWith('/api/rentledger/') ? ledger : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
const edit = async (what: RegExp) => {
  fireEvent.click(await screen.findByRole('button', { name: what }))
  return await screen.findByRole('dialog')
}

test('Zahlung bearbeiten: Datum, Betrag und Notiz ändern, gesendet wird nur das Geänderte mit dem gesehenen Stand', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent', note: 'März' }]
  shell()
  const dialog = await edit(new RegExp(`Zahlung vom 20\\.03\\.${YEAR} bearbeiten`))
  expect(within(dialog).getByText(/Mietverhältnis einer Zahlung lässt sich nicht ändern/)).toBeTruthy()
  expect((within(dialog).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('930,00')
  fireEvent.change(within(dialog).getByLabelText(/^Betrag/), { target: { value: '900,00' } })
  fireEvent.change(within(dialog).getByLabelText(/^Datum/), { target: { value: `${YEAR}-03-25` } })
  fireEvent.change(within(dialog).getByLabelText(/^Notiz/), { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.method).toBe('PUT')
  expect(sent[0]?.url).toContain('/api/payments/p3')
  expect(sent[0]?.body).toMatchObject({ date: `${YEAR}-03-25`, amountCents: 90000, note: null, ifUnchanged: { id: 'p3', amountCents: 93000 } })
})

test('Zahlung bearbeiten: ein falscher Betrag steht am Feld, gesendet wird nichts', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent' }]
  shell()
  const dialog = await edit(/bearbeiten/)
  fireEvent.change(within(dialog).getByLabelText(/^Betrag/), { target: { value: 'abc' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  expect((await within(dialog).findAllByText(/Geben Sie den Betrag als Zahl ein/)).length).toBeGreaterThan(0)
  expect(sent).toHaveLength(0)
})

test('Zahlung bearbeiten: einem Kontoumsatz zugeordnet sind Datum und Betrag gesperrt, die Notiz nicht', async () => {
  payments = [{ id: 'pb', tenancyId: 't1', date: `${YEAR}-12-02`, amountCents: 80000, kind: 'rent', note: 'Miete Dezember', fromBank: true }]
  shell()
  const dialog = await edit(/bearbeiten/)
  expect((within(dialog).getByLabelText(/^Betrag/) as HTMLInputElement).disabled).toBe(true)
  expect((within(dialog).getByLabelText(/^Datum/) as HTMLInputElement).disabled).toBe(true)
  expect(within(dialog).getByText(/lösen Sie im Mietkonto im Reiter „Kontoauszug“ die Zuordnung mit „Lösen …“/)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText(/^Notiz/), { target: { value: 'Dauerauftrag' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ note: 'Dauerauftrag' })
  expect(sent[0]?.body).not.toHaveProperty('amountCents')
})

test('Zahlung bearbeiten: eine Zahlung aus der Kaution wird dort geändert, wo sie entstand', async () => {
  payments = [{ id: 'pk', tenancyId: 't1', date: `${YEAR}-12-20`, amountCents: 80000, kind: 'rent', note: 'Aus der Kaution verrechnet', fromDeposit: true }]
  shell()
  await screen.findByText('Aus der Kaution verrechnet')
  expect(screen.queryByRole('button', { name: /bearbeiten/ })).toBeNull()
})

test('Zahlung bearbeiten: lehnt der Server als veraltet ab, steht „Inzwischen geändert“ im Fuß und die Eingabe bleibt', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent' }]
  const original = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      return new Response(JSON.stringify({ error: 'Die Zahlung wurde inzwischen geändert.', stale: true, current: { ...payments[0], amountCents: 91000 } }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    return original(url, init)
  })
  shell()
  const dialog = await edit(/bearbeiten/)
  fireEvent.change(within(dialog).getByLabelText(/^Betrag/), { target: { value: '900,00' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  expect((await within(dialog).findAllByText(/Inzwischen geändert: Betrag \(jetzt 910,00 €\)/)).length).toBeGreaterThan(0)
  expect((within(dialog).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('900,00')
})

test('Zahlung bearbeiten: Art und Monat stehen im Fenster; eine Umstellung der Art fragt wie in der Zeile', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent', designatedMonth: `${YEAR}-03` }]
  shell()
  const dialog = await edit(/bearbeiten/)
  expect((within(dialog).getByLabelText(/^Art$/) as HTMLSelectElement).value).toBe('rent')
  expect(within(dialog).getAllByLabelText(/^Für Monat/).length).toBeGreaterThan(0)
  fireEvent.change(within(dialog).getByLabelText(/^Art$/), { target: { value: 'settlement' } })
  expect(within(dialog).queryByLabelText(/^Für Monat/)).toBeNull()
  expect(within(dialog).getByText(/ein ausgezahltes Guthaben mit Minus/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  fireEvent.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Art umstellen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ kind: 'settlement', designatedMonth: null })
})

test('Zahlung bearbeiten: ein offener Entwurf der Zeile geht ins Fenster, danach steht in der Zeile kein „Speichern/Verwerfen“', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent' }]
  shell()
  const art = await screen.findByLabelText(new RegExp(`Art der Zahlung vom 20\\.03\\.${YEAR}`))
  fireEvent.change(art, { target: { value: 'settlement' } })
  expect(screen.getByRole('button', { name: /^Verwerfen/ })).toBeTruthy()
  const dialog = await edit(/bearbeiten/)
  expect((within(dialog).getByLabelText(/^Art$/) as HTMLSelectElement).value).toBe('settlement')
  fireEvent.change(within(dialog).getByLabelText(/^Notiz/), { target: { value: 'neu' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  fireEvent.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Art umstellen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Verwerfen/ })).toBeNull())
})

test('Zahlung bearbeiten: eine Miete, die in ein Jahr ohne Mietverhältnis rutscht, fragt wie das Anlegen; die Meldung nennt das Jahr', async () => {
  payments = [{ id: 'p3', tenancyId: 't1', date: `${YEAR}-03-20`, amountCents: 93000, kind: 'rent' }]
  shell()
  const dialog = await edit(/bearbeiten/)
  fireEvent.change(within(dialog).getByLabelText(/^Datum/), { target: { value: `${YEAR - 1}-12-31` } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  const question = await screen.findByRole('alertdialog')
  expect(question.textContent).toMatch(new RegExp(`Mietverhältnis von Müller besteht in ${YEAR - 1} nicht`))
  expect(sent).toHaveLength(0)
  fireEvent.click(within(question).getByRole('button', { name: 'Trotzdem als Miete speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await screen.findByText(new RegExp(`Sie steht jetzt im Jahr ${YEAR - 1} und erscheint unter ${YEAR} nicht mehr`))
})
