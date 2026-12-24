// @vitest-environment jsdom
// Gespeicherte Forderungen im Mietkonto (#900): Die Karte steht auch ohne erfasste Miete da und sagt es, „Bearbeiten“
// zeigt in den Auswahlfeldern, was gespeichert ist, und speichert über PUT; „+ Forderung anlegen“ legt über POST an.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentLedger, Tenancy, TenantClaims, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import MietkontoReiter from './MietkontoReiter'
import { NO_LEDGER_TEXT } from '../tenantClaimsView'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
const LEDGER: RentLedger = { year: YEAR, rows: [], carriedOnly: [], settlementOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
const PROPERTIES = [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]
const CLAIMS: TenantClaims = {
  claims: [{
    designation: 'forderung:f1', claimId: 'f1', tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', kind: 'key', reason: 'Haustürschlüssel verloren',
    label: `Schlüssel: Haustürschlüssel verloren vom 02.03.${YEAR}`, date: `${YEAR}-03-02`, amountCents: 9000, paidCents: 0, openCents: 9000, payments: [], taxable: false,
  }],
  stale: [],
}

let sent: { method: string; url: string; body: unknown }[] = []
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') sent.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = { '/api/properties': PROPERTIES, '/api/tenancies': [TENANCY], '/api/units': UNITS, '/api/payments': [], '/api/tenant-claims': CLAIMS }
    const body = method !== 'GET' ? { id: 'neu' } : path.startsWith('/api/rentledger/') ? LEDGER : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<PeriodProvider><PropertyProvider><UIProvider><MietkontoReiter focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
const selectIn = (dialog: HTMLElement, label: string): HTMLSelectElement => {
  const el = within(dialog).getByLabelText(label, { exact: false })
  if (!(el instanceof HTMLSelectElement)) throw new Error(`${label} ist kein Auswahlfeld`)
  return el
}
const shownText = (select: HTMLSelectElement): string => select.selectedOptions[0]?.textContent ?? ''

test('ohne erfasste Miete steht die Karte da und sagt es; Bearbeiten zeigt das Gespeicherte und speichert mit PUT', async () => {
  page()
  expect(await screen.findByText(NO_LEDGER_TEXT, {}, SLOW)).toBeTruthy()
  expect(screen.getAllByRole('button').some((b) => b.textContent?.startsWith('Zahlung anlegen für Becker'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /Schlüssel: Haustürschlüssel verloren .* bearbeiten/ }))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  expect(shownText(selectIn(dialog, 'Art'))).toBe('Schlüssel')
  expect(shownText(selectIn(dialog, 'Mietverhältnis'))).toBe('Becker · EG')
  const taxable = within(dialog).getByRole('checkbox', { name: /als Einnahme/ })
  if (!(taxable instanceof HTMLInputElement)) throw new Error('kein Kästchen')
  expect(taxable.checked).toBe(false)
  fireEvent.change(within(dialog).getByLabelText('Betrag €', { exact: false }), { target: { value: '95,00' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((r) => r.method === 'PUT')).toBe(true), SLOW)
  const put = sent.find((r) => r.method === 'PUT')
  expect(put?.url).toMatch(/^\/api\/tenant-claims\/f1/)
  expect(put?.body).toMatchObject({ kind: 'key', amountCents: 9500, taxable: false, tenancyId: 't1' })
})

test('„+ Forderung anlegen“: ohne Mietkonto steht auch der Mietrückstand zur Wahl, angelegt wird mit POST', async () => {
  page()
  fireEvent.click(await screen.findByRole('button', { name: '+ Forderung anlegen' }, SLOW))
  const dialog = await screen.findByRole('dialog', {}, SLOW)
  const kind = selectIn(dialog, 'Art')
  expect([...kind.options].map((o) => o.textContent)).toContain('Mietrückstand aus einem anderen Programm')
  fireEvent.change(kind, { target: { value: 'damage' } })
  fireEvent.change(within(dialog).getByLabelText('Betrag €', { exact: false }), { target: { value: '250' } })
  fireEvent.change(within(dialog).getByLabelText('Grund', { exact: false }), { target: { value: 'Brandfleck' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((r) => r.method === 'POST' && r.url.startsWith('/api/tenant-claims'))).toBe(true), SLOW)
  expect(sent.find((r) => r.method === 'POST')?.body).toMatchObject({ tenancyId: 't1', kind: 'damage', amountCents: 25000, reason: 'Brandfleck', taxable: true })
})

// #1071: Verjährung an der Zeile und „Schreiben drucken …“
test('Verjährung steht an der Forderung; „Schreiben drucken …“ öffnet das Fenster mit Vorschau, Wahl der Art und Hinweis zu § 204 BGB', async () => {
  const limited: TenantClaims = { ...CLAIMS, claims: CLAIMS.claims.map((c) => ({ ...c, limitation: { rule: 'return' as const, returnFrom: `${YEAR}-06-30`, returnBasis: 'end' as const, returnUntil: `${YEAR}-12-30`, regularUntil: null } })) }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = { '/api/properties': PROPERTIES, '/api/tenancies': [TENANCY], '/api/units': UNITS, '/api/payments': [], '/api/tenant-claims': limited,
      '/api/settings': { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: 'DE02120300000000202051', paymentDeadlineDays: 30 } }
    const body = (init?.method ?? 'GET') !== 'GET' ? { id: 'neu' } : path.startsWith('/api/rentledger/') ? LEDGER : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  page()
  expect(await screen.findByText(new RegExp(`Verjährungsfrist am 30\\.12\\.${YEAR} abgelaufen|Verjährt mit Ablauf des 30\\.12\\.${YEAR}`), {}, SLOW)).toBeTruthy()
  fireEvent.click(screen.getAllByRole('button').find((b) => b.textContent?.startsWith('Schreiben drucken … für Becker')) ?? expect.fail('Knopf fehlt'))
  const dialog = await screen.findByRole('dialog', { name: /Schreiben zur Forderung: Becker/ }, SLOW)
  expect(shownText(selectIn(dialog, 'Was drucken?'))).toBe('Schreiben zur Forderung')
  const preview = within(dialog).getByRole('region', { name: 'Vorschau' })
  expect(within(preview).getByText(/^Forderung: Schlüssel: Haustürschlüssel verloren/)).toBeTruthy()
  expect(within(dialog).getByText(/hemmt die Verjährung nicht \(§ 204 BGB\)/)).toBeTruthy()
  fireEvent.change(selectIn(dialog, 'Was drucken?'), { target: { value: 'reminder' } })
  expect(shownText(selectIn(dialog, 'Was drucken?'))).toBe('Zahlungserinnerung')
  // Die Vorlagen der anderen Art kommen erst vom Server (#1225)
  await waitFor(() => expect(within(within(dialog).getByRole('region', { name: 'Vorschau' })).getByText(/^Zahlungserinnerung: Schlüssel/)).toBeTruthy(), SLOW)
  expect(sent).toEqual([])
})
