// @vitest-environment jsdom
// Übersicht des Mietkontos über alle Mieter (#1140) und ihre Filter (#1139): Eingegrenzt bleiben nur die passenden Karten,
// das Blatt nennt Jahr, Filter und Rückstand und zeigt keinen, der ausgeblendet ist.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const ids = Array.from({ length: 11 }, (_, i) => `t${i + 1}`)
const units = ids.map((id) => ({ id: `u-${id}`, propertyId: 'o1', name: `Wohnung ${id}`, areaM2: 50, participates: true })) as Unit[]
const tenancies = ids.map((id): Tenancy => ({ id, unitId: `u-${id}`, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 80000 }] }))
const months = (open: boolean): RentMonth[] => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, baseRentCents: 80000, prepaymentCents: 0, flatRateCents: 0, sollCents: 80000, paidCents: open && i === 11 ? 0 : 80000, status: open && i === 11 ? 'open' : 'paid', openPrepaymentCents: 0, openRentCents: open && i === 11 ? 80000 : 0 }))
const row = (id: string, open: boolean): RentLedgerRow => ({
  tenancyId: id, tenantName: `Mieter ${id}`, unitName: `Wohnung ${id}`, months: months(open), sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: open ? 880000 : 960000,
  settlementYearCents: 0, balanceCents: open ? -80000 : 0, dueSollCents: 960000, arrearsCents: open ? 80000 : 0, openMonths: open ? 1 : 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: open ? -80000 : 0,
})
const ledger: RentLedger = {
  year: YEAR, asOf: `${YEAR + 1}-02-15`, rows: ids.map((id) => row(id, id === 't3')), settlementOnly: [],
  carriedOnly: [{ tenancyId: 'alt', tenantName: 'Mieter alt', unitName: 'Laden', end: `${YEAR - 1}-06-30`, openCents: 5000, notDemandableCents: 0, notDemandable: [] }],
  totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 85000, notDemandableCents: 0 },
}
let more: Record<string, unknown> = {}
beforeEach(() => {
  more = {}
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const replies: Record<string, unknown> = { '/api/properties': [{ id: 'o1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, state: 'NW' }], '/api/tenancies': tenancies, '/api/units': units }
    return new Response(JSON.stringify(path.startsWith('/api/rentledger/') ? ledger : more[path] ?? replies[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const cards = () => [...document.querySelectorAll<HTMLElement>('section.card')].filter((c) => !c.hidden && /Monate und Beträge/.test(c.textContent ?? ''))

test('nur Mieter im Rückstand: die übrigen Karten sind weg, das Blatt hat dieselben mit Soll, gezahlt und Rückstand', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
  await screen.findByRole('heading', { name: /Mieter t3/ })
  expect(cards()).toHaveLength(11)
  const tools = screen.getByRole('search', { name: 'Mietkonten durchsuchen und filtern' })
  fireEvent.click(tools.querySelector<HTMLElement>('[aria-expanded]') ?? expect.fail('Filter fehlt'))
  fireEvent.click(screen.getByRole('button', { name: /^Im Rückstand \(\d/ }))
  await waitFor(() => expect(cards()).toHaveLength(1))
  expect(screen.getByText(/Mieter alt, ausgezogen/)).toBeTruthy()
  const print = tools.querySelector<HTMLButtonElement>('button[aria-label="Liste drucken"]') ?? expect.fail('Drucken fehlt')
  expect(print.disabled).toBe(false)
  fireEvent.click(print)
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  const text = (sheet.textContent ?? '').replace(/\u00a0/g, ' ')
  expect(text).toContain('Lindenweg 12')
  expect(text).toContain(String(YEAR))
  expect(text).toContain('Filter: Im Rückstand')
  expect(text).toContain('Rückstand 850,00 €')
  expect(text).toContain('Frühere Mietverhältnisse')
  expect(text).not.toContain('Mieter t4')
})

test('nach Status gruppiert: Überschriften über den Karten, keine geht verloren', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
  await screen.findByRole('heading', { name: /Mieter t3/ })
  fireEvent.change(screen.getByRole('search', { name: 'Mietkonten durchsuchen und filtern' }).querySelectorAll('select')[1] ?? expect.fail('Gruppieren fehlt'), { target: { value: 'standing' } })
  expect((await screen.findAllByRole('heading', { name: /^(Im Rückstand|Kein Rückstand)/ })).map((h) => h.textContent?.split(' ·')[0])).toEqual(['Im Rückstand (1)', 'Kein Rückstand (10)'])
  expect(cards()).toHaveLength(11)
})

const post = (tenancyId: string, openCents: number) => ({
  key: `p-${tenancyId}`, designation: `a-${tenancyId}`, tenancyId, tenantName: `Mieter ${tenancyId}`, unitName: `Wohnung ${tenancyId}`, tenancyEnd: null, label: `Abrechnung ${YEAR}`, source: { kind: 'property', period: `${YEAR}-01` },
  periodTo: `${YEAR}-12-31`, sentAt: `${YEAR + 1}-02-01`, closedOn: `${YEAR + 1}-02-01`, dueCents: openCents, openCents, payments: [],
})
const mount = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)

test('Rückstand und Mietkonten stehen vor den Nachzahlungen, „Alle öffnen“ an der Werkzeugzeile, die Farben zugeklappt', async () => {
  more = { '/api/settlement-claims': { claims: [post('t1', 30000)], unassigned: [], staleDesignations: [] } }
  mount()
  await screen.findByRole('heading', { name: /Mieter t3/ })
  const at = (el: Element) => [...document.querySelectorAll('*')].indexOf(el)
  const order = [screen.getByText('Im Rückstand:'), screen.getByRole('search', { name: 'Mietkonten durchsuchen und filtern' }), screen.getByRole('button', { name: 'Alle öffnen' }), screen.getByRole('heading', { name: /Mieter t1 / }), screen.getByRole('heading', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })].map(at)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(screen.getByText(/^Grün heißt bezahlt/).closest('details')?.open).toBe(false)
})

test('Blatt: Was in keiner Zeile steht, wird mit Betrag genannt, ebenso was sich nicht laden ließ', async () => {
  more = {
    '/api/settlement-claims': { claims: [post('t1', 30000), post('weg', 7000)], unassigned: [{ paymentId: 'x', tenancyId: 't1', date: `${YEAR}-05-01`, cents: 4000, reason: 'noSettlement' }], staleDesignations: [] },
    '/api/tenant-claims': { claims: [], stale: [{ paymentId: 'y', tenancyId: 't1', date: `${YEAR}-06-01`, cents: 1500 }] },
  }
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string) => (url.startsWith('/api/installment-plans') ? new Response('{}', { status: 500 }) : inner(url)))
  mount()
  await screen.findByRole('heading', { name: /Mieter t3/ })
  fireEvent.click(screen.getByRole('search', { name: 'Mietkonten durchsuchen und filtern' }).querySelector('button[aria-label="Liste drucken"]') ?? expect.fail('Drucken fehlt'))
  const text = (await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))).textContent?.replace(/\u00a0/g, ' ').replace(/\u200b|\u00ad/g, '') ?? ''
  expect(text).toContain('Nachzahlungen offen')
  expect(text).toContain('Mieter weg, Wohnung weg (70,00 € aus Abrechnungen offen)')
  expect(text).toContain('1 Zahlung der Art „Abrechnung“ ohne passende Abrechnung (40,00 € eingegangen)')
  expect(text).toContain('1 Zahlung zu einer Forderung, die es nicht mehr gibt (15,00 € eingegangen)')
  expect(text).toContain('Ratenvereinbarungen (ließen sich nicht laden)')
})

test('„Im Rückstand“ führt zum Mietkonto, auch wenn Suche und Filter es ausblenden', async () => {
  localStorage.setItem('mietfuchs.tabelle.mietkonto', JSON.stringify({ v: 1, sort: null, filters: ['credit'] }))
  mount()
  const jump = await screen.findByRole('button', { name: /^Mieter t3/ })
  expect(cards()).toHaveLength(0)
  fireEvent.click(jump)
  await waitFor(() => expect(cards()).toHaveLength(11))
})

test('eine neue Forderung bleibt zu sehen, auch wenn der Filter nicht passt', async () => {
  const claim = (id: string, openCents: number) => ({ designation: `forderung:${id}`, claimId: id, tenancyId: 't1', tenantName: 'Mieter t1', unitName: 'Wohnung t1', kind: 'other', label: `Posten ${id}`, date: `${YEAR}-03-01`, amountCents: 5000, paidCents: 5000 - openCents, openCents, payments: [] })
  const claims = [claim('alt', 0)]
  more = { '/api/tenant-claims': { claims, stale: [] } }
  localStorage.setItem('mietfuchs.tabelle.forderungen', JSON.stringify({ v: 1, sort: null, filters: ['settled'] }))
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/tenant-claims') && init?.method === 'POST') { claims.push(claim('neu', 5000)); return new Response(JSON.stringify({ id: 'neu' }), { status: 201, headers: { 'content-type': 'application/json' } }) }
    return inner(url)
  })
  mount()
  await screen.findByText('Posten alt')
  fireEvent.click(screen.getByRole('button', { name: /Forderung anlegen/ }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText(/^Mietverhältnis/), { target: { value: 't1' } })
  fireEvent.change(within(dialog).getByLabelText(/^Betrag/), { target: { value: '50' } })
  fireEvent.change(within(dialog).getByLabelText(/^Art/), { target: { value: 'damage' } })
  fireEvent.change(within(dialog).getByLabelText(/^Grund/), { target: { value: 'Neu' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(screen.getByText('Posten neu').closest('tr')?.hidden).toBe(false))
})
