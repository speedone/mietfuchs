// @vitest-environment jsdom
// Druck je Mietverhältnis im Mietkonto (#696): Jede Karte hat ihren Knopf, er öffnet das Druckfenster dieses einen
// Mieters mit dem Auszug, auch bei zugeklappter Karte; bei einem Ausgezogenen mit offenem Saldo öffnet der Knopf die
// Zahlungserinnerung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { RentLedger, RentLedgerRow, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear()
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const tenancy = (id: string, tenantName: string, end: string | null): Tenancy => ({ id, unitId: 'u1', tenantName, persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 80000 }] })
const TENANCIES = [tenancy('t1', 'Becker', null), tenancy('t0', 'Altmann', `${YEAR - 1}-06-30`)]
const ROW: RentLedgerRow = {
  tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', months: [],
  sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 0, settlementYearCents: 0, balanceCents: -960000, dueSollCents: 0, arrearsCents: 0, openMonths: 0,
  notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: -960000,
}
const LEDGER: RentLedger = {
  year: YEAR, asOf: `${YEAR}-01-02`, rows: [ROW], settlementOnly: [],
  carriedOnly: [{ tenancyId: 't0', tenantName: 'Altmann', unitName: 'EG', end: `${YEAR - 1}-06-30`, openCents: 80000, notDemandableCents: 0, notDemandable: [] }],
  totals: { sollYearCents: 960000, paidYearCents: 0, settlementYearCents: 0, openCents: 80000, notDemandableCents: 0 },
}
let asked: string[]

beforeEach(() => {
  asked = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, state: 'NW' }],
      '/api/tenancies': TENANCIES,
      '/api/payments': [],
      '/api/units': UNITS,
      '/api/settlement-claims': { claims: [], unassigned: [], staleDesignations: [] },
      '/api/settings': { landlordName: 'Petra Vermieterin', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' },
    }
    // Die Auskunft des Druckfensters bleibt hier aus (404): Geprüft wird nur, welches Fenster sich öffnet.
    const body = path.startsWith('/api/rentledger/') && !path.includes('/statement/') ? LEDGER : responses[path]
    return new Response(JSON.stringify(body ?? { error: 'nicht nachgestellt' }), { status: body === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)

test('Karte eines Mietverhältnisses: Der Knopf steht auch an der zugeklappten Karte und öffnet das Druckfenster dieses Mieters mit dem Auszug', async () => {
  shell()
  // Ohne Rückstand ist die Karte zugeklappt; der Knopf steht trotzdem in ihrer Kopfzeile.
  expect(await screen.findByRole('button', { name: 'Monate und Beträge' })).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: /^Auszug oder Zahlungserinnerung drucken …, Becker$/ }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Auszug oder Zahlungserinnerung: Becker')).toBeTruthy()
  expect(within(dialog).getByLabelText('Was drucken?')).toHaveProperty('value', 'statement')
  expect(asked.some((u) => /^\/api\/rentledger\/\d{4}\/statement\/t1\?/.test(u))).toBe(true)
})

test('Ausgezogener mit offenem Saldo: Der Knopf öffnet die Zahlungserinnerung', async () => {
  shell()
  fireEvent.click(await screen.findByRole('button', { name: /^Zahlungserinnerung drucken …, Altmann$/ }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Zahlungserinnerung an Altmann')).toBeTruthy()
  expect(within(dialog).getByLabelText('Was drucken?')).toHaveProperty('value', 'reminder')
  expect(asked.some((u) => /^\/api\/rentledger\/\d{4}\/statement\/t0\?/.test(u))).toBe(true)
})
