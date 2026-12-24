// @vitest-environment jsdom
// Mietkonto mit Umsatzsteuer (#316, Plan S1-5.1): Ein Mietverhältnis mit Steuerstaffel zeigt im Jahr „davon
// Umsatzsteuer“ zum Soll und zum Gezahlten und je Monat im Text der Kachel; ohne Steuerstaffel nichts davon.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'Laden', areaM2: 100, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 80, participates: true }]
const tenancy = (id: string, name: string, unitId: string): Tenancy => ({ id, unitId, tenantName: name, persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 150000 }] })
const month = (m: number, vat: boolean): RentMonth => ({
  month: m, baseRentCents: 178500, prepaymentCents: 23800, flatRateCents: 0, sollCents: 202300, paidCents: 202300, status: 'paid', openPrepaymentCents: 0, openRentCents: 0,
  ...(vat ? { sollVatCents: 32300, paidVatCents: 32300 } : {}),
})
const row = (id: string, name: string, unitName: string, vat: boolean): RentLedgerRow => ({
  tenancyId: id, tenantName: name, unitName, months: Array.from({ length: 12 }, (_, i) => month(i + 1, vat)),
  sollYearCents: 12 * 202300, baseRentYearCents: 12 * 178500, prepaymentYearCents: 12 * 23800, flatRateYearCents: 0,
  paidYearCents: 12 * 202300, settlementYearCents: 0, balanceCents: 0, dueSollCents: 12 * 202300, arrearsCents: 0, openMonths: 0,
  notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
  ...(vat ? { sollVatCents: 12 * 32300, paidVatCents: 12 * 32300 } : {}),
})
const LEDGER: RentLedger = {
  year: YEAR, rows: [row('t1', 'Bäckerei Korn', 'Laden', true), row('t2', 'Yilmaz', 'OG', false)], carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 24 * 202300, paidYearCents: 24 * 202300, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
}

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': [tenancy('t1', 'Bäckerei Korn', 'u1'), tenancy('t2', 'Yilmaz', 'u2')],
      '/api/payments': [],
      '/api/units': UNITS,
    }
    return new Response(JSON.stringify(path.startsWith('/api/rentledger/') ? LEDGER : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const card = async (name: string) => (await screen.findByText(name, undefined, { timeout: 5000 })).closest('section') ?? expect.fail(`keine Karte ${name}`)

test('Mieter mit Umsatzsteuer: davon Umsatzsteuer im Soll, im Gezahlten und je Monat; ohne Steuerstaffel nicht', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const shop = await card('Bäckerei Korn')
  expect(within(shop).getByText('davon Umsatzsteuer im Soll')).toBeTruthy()
  expect(within(shop).getByText('davon Umsatzsteuer im Gezahlten')).toBeTruthy()
  expect(within(shop).getAllByText('3.876,00 €').length).toBe(2)
  expect(within(shop).getAllByTitle(/davon USt 323,00 €/).length).toBe(12)
  const flat = await card('Yilmaz')
  expect(within(flat).queryByText(/Umsatzsteuer/)).toBeNull()
  expect(within(flat).queryAllByTitle(/USt/).length).toBe(0)
})
