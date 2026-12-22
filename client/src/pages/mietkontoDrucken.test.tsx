// @vitest-environment jsdom
// Druck je Mietverhältnis im Mietkonto (#696): Jede Karte hat ihren Knopf, er öffnet das Druckfenster dieses einen
// Mieters mit dem Auszug, auch bei zugeklappter Karte; bei einem Ausgezogenen mit offenem Saldo öffnet der Knopf die
// Zahlungserinnerung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { periodKey } from '../../../shared/period.ts'
import type { RentLedger, RentLedgerRow, SettlementClaim, TenantClaimView, Tenancy, Unit } from '../types'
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
let claims: SettlementClaim[]
let others: TenantClaimView[]
const claim = (tenancyId: string, tenantName: string): SettlementClaim => ({
  key: tenancyId, designation: `objekt:h|${YEAR - 1}-01`, tenancyId, tenantName, unitName: 'EG', tenancyEnd: null, label: `Abrechnung ${YEAR - 1}`,
  source: { kind: 'property', propertyId: 'h', period: periodKey(`${YEAR - 1}-01`) }, periodTo: `${YEAR - 1}-12-31`, sentAt: `${YEAR}-01-02`, closedOn: `${YEAR}-01-02`, dueCents: 30000, openCents: 30000, payments: [],
})

beforeEach(() => {
  asked = []
  claims = []
  others = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, state: 'NW' }],
      '/api/tenancies': TENANCIES,
      '/api/payments': [],
      '/api/units': UNITS,
      '/api/settlement-claims': { claims, unassigned: [], staleDesignations: [] },
      '/api/tenant-claims': { claims: others, stale: [] },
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
  fireEvent.click(await screen.findByRole('button', { name: /^Auszug, Stand oder Erinnerung drucken …, Becker$/ }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Auszug, Stand oder Erinnerung: Becker')).toBeTruthy()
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

// #1140, Durchsicht: Wer vor dem Jahr auszog, hat keine Karte; der Stand öffnet sich dort, wo sein Posten steht.
test('Ausgezogener: Der Stand öffnet sich aus den offenen Salden und aus dem Menü an seinem Abrechnungsposten', async () => {
  claims = [claim('t0', 'Altmann'), claim('t1', 'Becker')]
  shell()
  fireEvent.click(await screen.findByRole('button', { name: /^Stand drucken …, Altmann$/ }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Stand des Mietverhältnisses: Altmann')).toBeTruthy()
  expect(within(dialog).getByLabelText('Was drucken?')).toHaveProperty('value', 'standing')
  cleanup()
  shell()
  // Nur er: Wer eine Karte hat, druckt dort
  const more = await screen.findAllByRole('button', { name: /^Mehr zu / })
  expect(more.map((b) => b.textContent)).toEqual([`Mehr zu Altmann, Abrechnung ${YEAR - 1}`])
  fireEvent.click(more[0] ?? expect.fail('kein Menü'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Stand drucken …' }))
  expect(within(await screen.findByRole('dialog')).getByLabelText('Was drucken?')).toHaveProperty('value', 'standing')
})

test('Ausgezogener nur mit einer sonstigen Forderung: Der Stand steht im Menü seiner Zeile, bei Mietern mit Karte nicht', async () => {
  const damage = (tenancyId: string, tenantName: string): TenantClaimView => ({ designation: `forderung:${tenancyId}`, claimId: tenancyId, tenancyId, tenantName, unitName: 'EG', kind: 'damage', label: 'Schaden: Tür', date: `${YEAR - 1}-05-01`, amountCents: 9000, paidCents: 0, openCents: 9000, payments: [] })
  others = [damage('t0', 'Altmann'), damage('t1', 'Becker')]
  shell()
  fireEvent.click(await screen.findByRole('button', { name: /^Mehr zu Becker, Schaden/ }))
  expect(await screen.findByRole('menuitem', { name: /^Löschen …/ })).toBeTruthy()
  expect(screen.queryByRole('menuitem', { name: 'Stand drucken …' })).toBeNull()
  cleanup()
  shell()
  fireEvent.click(await screen.findByRole('button', { name: /^Mehr zu Altmann, Schaden/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Stand drucken …' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('Stand des Mietverhältnisses: Altmann')).toBeTruthy()
})
