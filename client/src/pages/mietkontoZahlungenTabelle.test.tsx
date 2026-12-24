// @vitest-environment jsdom
// Zahlungseingänge als Tabelle (#1051, Entwurf Abschnitt 4): Köpfe sortieren, ab zehn Zahlungen Suche und Chip „Art“;
// eine Zeile mit offenem Entwurf bleibt zu sehen; der Sprung von einem bezahlten Monat nimmt Suche und Filter zurück.
// Aufbau wie mietkontoAlsBezahlt.test.tsx.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { MarkPaidPlan, Payment, RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { fmtEuro } from '../api'
import Mietkonto from './Mietkonto'
import { JUMP_HIGHLIGHT_MS } from '../components/ReceiptParts'

// Ein abgelaufenes Jahr: Vorgabe „Bis Monat“ ist Dezember, kein Fälligkeitstag liegt nach heute.
const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }]
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [], start: `${YEAR}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR}-01`, monthlyCents: 80000 }],
})
const TENANCIES = [tenancy('t1', 'u1', 'Albers'), tenancy('t2', 'u2', 'Brandt')]
const mm = (m: number): string => String(m).padStart(2, '0')
const month = (m: number, paidCents: number): RentMonth => ({
  month: m, baseRentCents: 80000, prepaymentCents: 0, flatRateCents: 0, sollCents: 80000, paidCents,
  status: paidCents >= 80000 ? 'paid' : paidCents > 0 ? 'partial' : 'open', openPrepaymentCents: 0, openRentCents: 80000 - paidCents,
  dueOn: `${YEAR}-${mm(m)}-0${m === 3 ? 5 : 3}`,
})
const row = (tenancyId: string, tenantName: string, unitName: string, paid: (m: number) => number): RentLedgerRow => ({
  tenancyId, tenantName, unitName, months: Array.from({ length: 12 }, (_, i) => month(i + 1, paid(i + 1))), dueRule: { rule: 'startWorkday', agreed: false },
  sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: 0, settlementYearCents: 0,
  balanceCents: 0, dueSollCents: 960000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
})
const ledgerOf = (rows: RentLedgerRow[]): RentLedger => ({
  year: YEAR, asOf: `${YEAR + 1}-01-15`, rows, carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
})
// Albers hat bis Februar gezahlt, im März 300 €; Brandt alles.
const LEDGER = ledgerOf([row('t1', 'Albers', 'EG', (m) => (m <= 2 ? 80000 : m === 3 ? 30000 : 0)), row('t2', 'Brandt', 'OG', () => 80000)])
const planFor = (ids: string[], through: string, over: Partial<MarkPaidPlan> = {}): MarkPaidPlan => {
  const payments = ids.includes('t1') ? [
    { tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: `${YEAR}-03`, date: `${YEAR}-03-05`, amountCents: 50000 },
    { tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: `${YEAR}-04`, date: `${YEAR}-04-03`, amountCents: 80000 },
  ].filter((p) => p.month <= through) : []
  return { payments, totalCents: payments.reduce((a, p) => a + p.amountCents, 0), unresolved: [], othersAffected: [], paidLater: [], token: `marke-${ids.join('+')}-${through}`, ...over }
}

let PAYMENTS: Payment[] = []
let CLAIMS: unknown
let sent: { url: string; method: string; body: unknown }[]
let ledger: RentLedger
let planReply: (body: { tenancyIds: string[], through: string, includePaidLater?: true }) => MarkPaidPlan | Promise<MarkPaidPlan>
let createReply: () => Response
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  sent = []
  CLAIMS = []
  ledger = LEDGER
  planReply = (b) => planFor(b.tenancyIds, b.through)
  createReply = () => json({ ok: true, count: 2, payments: [] })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = url.split('?')[0] ?? url
    if (method !== 'GET') {
      const body: unknown = JSON.parse(String(init?.body ?? 'null'))
      sent.push({ url: path, method, body })
      if (path === `/api/rentledger/${YEAR}/mark-paid/plan`) return json(await planReply(body as { tenancyIds: string[], through: string, includePaidLater?: true }))
      if (path === `/api/rentledger/${YEAR}/mark-paid`) return createReply()
      return json({ id: 'neu' })
    }
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, state: 'NW' }],
      '/api/tenancies': TENANCIES,
      '/api/payments': PAYMENTS,
      '/api/units': UNITS,
      '/api/tenant-claims': CLAIMS,
    }
    return json(path.startsWith('/api/rentledger/') ? ledger : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? [])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
const pay = (id: string, tenancyId: string, m: number, amountCents: number, patch: Partial<Payment> = {}): Payment => ({ id, tenancyId, date: `${YEAR}-${mm(m)}-03`, amountCents, kind: 'rent', ...patch })
const card = async () => (await screen.findByRole('heading', { name: /Zahlungseingänge/ }, { timeout: 5000 })).closest('section') as HTMLElement
const shownIds = (section: HTMLElement) => [...section.querySelectorAll<HTMLElement>('tr[data-payment]')].filter((r) => !r.hidden).map((r) => r.dataset.payment)

test('wenige Zahlungen: keine Suche; Betrag sortiert über den Kopf', async () => {
  PAYMENTS = [pay('p1', 't1', 1, 80000), pay('p2', 't2', 2, 30000), pay('p3', 't1', 3, 50000)]
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toEqual(['p3', 'p2', 'p1']))
  expect(within(section).queryByRole('searchbox')).toBeNull()
  fireEvent.click(within(section).getByRole('button', { name: 'Betrag' }))
  expect(shownIds(section)).toEqual(['p2', 'p3', 'p1'])
})

test('ab zehn: Suche nach Mieter und Chip Art; Zeile mit offenem Entwurf bleibt zu sehen', async () => {
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('b1', 't2', 1, 80000), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toHaveLength(12))
  // Ein Entwurf in der Zeile a3: Art auf „Abrechnung“, noch nicht gespeichert
  fireEvent.change(within(section).getByRole('combobox', { name: `Art der Zahlung vom 03.03.${YEAR}` }), { target: { value: 'settlement' } })
  fireEvent.change(within(section).getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'brandt' } })
  await waitFor(() => expect(shownIds(section)).toEqual(['s1', 'a3', 'b1']))
  fireEvent.change(within(section).getByRole('searchbox', { name: 'Suchen' }), { target: { value: '' } })
  fireEvent.click(within(section).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(section).getByRole('button', { name: /^Abrechnung/ }))
  await waitFor(() => expect(shownIds(section)).toEqual(['s1', 'a3']))
})

test('Sprung von einem bezahlten Monat nimmt den gemerkten Filter zurück', async () => {
  const paidRow = row('t2', 'Brandt', 'OG', () => 80000)
  ledger = ledgerOf([{ ...paidRow, months: paidRow.months.map((m) => (m.month === 2 ? { ...m, paymentIds: ['z2'] } : m)) }])
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('z2', 't2', 2, 80000), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  localStorage.setItem('mietfuchs.tabelle.zahlungen', JSON.stringify({ v: 1, sort: null, filters: ['kind-settlement'] }))
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toEqual(['s1']))
  const brandt = (await screen.findAllByText(/^Brandt/)).map((e) => e.closest('section')).find((x) => x !== null && x !== section) ?? expect.fail('keine Karte')
  fireEvent.click(await within(brandt).findByRole('button', { name: /^Feb.*zu den Zahlungen$/ }))
  await waitFor(() => expect(shownIds(section)).toHaveLength(12))
})

// Globale Suche (#1060): Sprung auf eine Zahlung zeigt sie trotz gemerktem Filter, hebt sie hervor und gibt ihr den Fokus.
test('Sprung aus der Suche auf eine Zahlung nimmt den Filter zurück, hebt hervor und fokussiert', async () => {
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('z2', 't2', 2, 80000), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  localStorage.setItem('mietfuchs.tabelle.zahlungen', JSON.stringify({ v: 1, sort: null, filters: ['kind-settlement'] }))
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'payment', id: 'z2' }} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>)
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toContain('z2'))
  await waitFor(() => expect(document.activeElement?.getAttribute('data-payment')).toBe('z2'))
  expect(done).toHaveBeenCalled()
})

// Durchsicht Schritt 2, M1: Nach dem Speichern passt die Zeile nicht mehr zum Chip; sie bleibt trotzdem zu sehen, bis
// sich Suche oder Filter ändern, damit der Fokus nicht in einer ausgeblendeten Zeile landet.
test('gespeicherte Zeile, die nicht mehr zum Chip passt, bleibt zu sehen', async () => {
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  localStorage.setItem('mietfuchs.tabelle.zahlungen', JSON.stringify({ v: 1, sort: null, filters: ['kind-rent'] }))
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toHaveLength(10))
  fireEvent.change(within(section).getByRole('combobox', { name: `Art der Zahlung vom 03.03.${YEAR}` }), { target: { value: 'settlement' } })
  const a3 = section.querySelector('tr[data-payment="a3"]') as HTMLElement
  fireEvent.click(within(a3).getByRole('button', { name: /^Speichern/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Art umstellen' }))
  // Der Server hat gespeichert; die Liste lädt neu mit der neuen Art
  PAYMENTS = PAYMENTS.map((p) => (p.id === 'a3' ? { ...p, kind: 'settlement' } : p))
  await waitFor(() => expect(sent.some((s) => s.method === 'PUT' && s.url.endsWith('/api/payments/a3'))).toBe(true))
  await waitFor(() => expect(within(section).getByRole('combobox', { name: `Art der Zahlung vom 03.03.${YEAR}` }).closest('tr')?.querySelector('button')?.textContent).not.toMatch(/^Speichern/))
  await new Promise((r) => setTimeout(r, 100))
  expect((section.querySelector('tr[data-payment="a3"]') as HTMLElement).hidden).toBe(false)
})

// Integrationsdurchsicht S3: Eine neue Zahlung bleibt zu sehen, auch wenn der Chip sie ausblendete; sonst sähe es aus,
// als fehle sie, und lüde zur zweiten Eingabe ein.
test('neue Zahlung unter aktivem Filter bleibt zu sehen', async () => {
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  localStorage.setItem('mietfuchs.tabelle.zahlungen', JSON.stringify({ v: 1, sort: null, filters: ['kind-settlement'] }))
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toEqual(['s1']))
  const albers = (await screen.findAllByText(/^Albers/)).map((e) => e.closest('section')).find((x) => x !== null && x !== section) ?? expect.fail('keine Karte')
  fireEvent.click(within(albers).getByRole('button', { name: /^Dez/ }))
  const form = await screen.findByRole('dialog', { name: 'Zahlung anlegen' })
  PAYMENTS = [...PAYMENTS, pay('neu', 't1', 12, 80000)]
  fireEvent.click(within(form).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Zahlung anlegen' })).toBeNull())
  await waitFor(() => expect(shownIds(section)).toEqual(['neu', 's1']))
})

// Integrationsdurchsicht S3: ebenso, was „Monate als bezahlt erfassen“ anlegt (Kennungen aus der Antwort)
test('als bezahlt erfasste Monate bleiben unter aktivem Filter zu sehen', async () => {
  PAYMENTS = [...Array.from({ length: 10 }, (_, i) => pay(`a${i + 1}`, 't1', i + 1, 80000)), pay('s1', 't2', 6, -12000, { kind: 'settlement' })]
  localStorage.setItem('mietfuchs.tabelle.zahlungen', JSON.stringify({ v: 1, sort: null, filters: ['kind-settlement'] }))
  createReply = () => json({ ok: true, count: 2, groupId: null, payments: [{ id: 'm3' }, { id: 'm4' }] })
  shell()
  const section = await card()
  await waitFor(() => expect(shownIds(section)).toEqual(['s1']))
  const open = await screen.findByRole('button', { name: /^Monate als bezahlt erfassen …/ })
  await waitFor(() => expect((open as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(open)
  const d = await screen.findByRole('dialog', { name: 'Monate als bezahlt erfassen' })
  await within(d).findByRole('table')
  PAYMENTS = [...PAYMENTS, pay('m3', 't1', 3, 50000), pay('m4', 't1', 4, 80000)]
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Monate als bezahlt erfassen' })).toBeNull())
  await waitFor(() => expect(shownIds(section)).toEqual(['s1', 'm4', 'm3']))
})

// Integrationsdurchsicht, Kann: Suche und Chips stehen wie auf den anderen Seiten gleich unter dem Kopf der Karte.
test('Werkzeugzeile steht gleich unter dem Kopf der Karte', async () => {
  PAYMENTS = Array.from({ length: 11 }, (_, i) => pay(`a${i + 1}`, 't1', (i % 12) + 1, 80000))
  shell()
  const section = await card()
  const tools = await within(section).findByRole('search')
  const hint = within(section).getByText(/^Für Monat:/)
  expect(tools.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

// #1250: ebenso auf eine Forderung
test('Sprung aus der Suche auf eine Forderung nimmt den Filter zurück, hebt hervor und fokussiert ihre Zeile; eine fehlende lässt nichts hängen', async () => {
  PAYMENTS = []
  const other = (id: string, tenancyId: string, openCents: number) => ({ designation: `forderung:${id}`, claimId: id, tenancyId, tenantName: 'Brandt', unitName: 'OG', kind: 'other', reason: 'Reinigung', label: `Sonstiges: Reinigung ${id} vom 10.05.${YEAR}`, date: `${YEAR}-05-10`, amountCents: 5000, paidCents: 5000 - openCents, openCents, payments: [] })
  CLAIMS = { claims: [...Array.from({ length: 11 }, (_, i) => other(`c${i}`, 't1', 5000)), other('ziel', 't2', 0)], stale: [] }
  localStorage.setItem('mietfuchs.tabelle.forderungen', JSON.stringify({ v: 1, sort: null, filters: ['open'] }))
  const done = vi.fn()
  const page = (id: string) => <PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'claim', id }} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>
  const { rerender } = render(page('t2|forderung:ziel'))
  await waitFor(() => expect(document.activeElement?.getAttribute('data-claim')).toBe('t2|forderung:ziel'), { timeout: 5000 })
  expect(document.activeElement?.classList.contains('focus-target')).toBe(true)
  expect((document.activeElement as HTMLTableRowElement).hidden).toBe(false)
  expect(done).toHaveBeenCalledTimes(1)
  rerender(page('t2|forderung:weg'))
  await waitFor(() => expect(done).toHaveBeenCalledTimes(2))
})
