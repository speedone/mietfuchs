// @vitest-environment jsdom
// Mietkonto in Reitern (#991, Schritt 4): Zahlungen, Kontoauszug (vorher eine eigene Seite) und Kautionen
// (vorher ein Fenster der Stammdaten). Die Knöpfe gehören dem Reiter, die Kontextzeile auch.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { RentLedger, Tenancy, Unit } from '../types'
import type { JumpTarget } from '../focus'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import MietkontoReiter from './MietkontoReiter'
import { PROPERTY_RENT_ELSEWHERE_TARGET } from '../jumpTargets'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const KEY = 'mietfuchs.mietkonto.reiter'
const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 50000 }], depositCents: 150000, depositStatus: 'erhalten' }
const LEDGER: RentLedger = { year: YEAR, rows: [], carriedOnly: [], settlementOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
const PROPERTIES = [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]

let fetched: string[] = []
let openCents = 0
beforeEach(() => {
  fetched = []
  openCents = 0
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = { '/api/properties': PROPERTIES, '/api/tenancies': [TENANCY], '/api/units': UNITS, '/api/payments': [] }
    return new Response(JSON.stringify(path.startsWith('/api/rentledger/') ? { ...LEDGER, totals: { ...LEDGER.totals, openCents } } : responses[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (focus: JumpTarget | null = null) => render(
  <PeriodProvider><PropertyProvider><UIProvider><MietkontoReiter focus={focus} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>,
)
const selected = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent
const headActions = () => document.querySelector('.page-head-actions') as HTMLElement

test('drei Reiter, Zahlungen zuerst; der Knopf „+ Zahlung anlegen“ steht im Seitenkopf', async () => {
  page()
  const tabs = await screen.findAllByRole('tab', {}, SLOW)
  expect(tabs.map((t) => t.textContent)).toEqual(['Zahlungen', 'Kontoauszug', 'Kautionen'])
  expect(selected()).toBe('Zahlungen')
  expect(screen.getByRole('heading', { level: 1, name: 'Mietkonto' })).toBeTruthy()
  await waitFor(() => expect(headActions().textContent).toContain('+ Zahlung anlegen'), SLOW)
  // Kontoauszug und Kautionen laden erst, wenn jemand sie öffnet
  expect(fetched.some((u) => u.startsWith('/api/bank'))).toBe(false)
  expect(fetched.some((u) => u.startsWith('/api/deposit-entries'))).toBe(false)
})

test('Reiter „Kontoauszug“: eigene Knöpfe im Kopf, die Kontextzeile ohne Objekt', async () => {
  page()
  fireEvent.click(await screen.findByRole('tab', { name: 'Kontoauszug' }, SLOW))
  await waitFor(() => expect(fetched.some((u) => u.startsWith('/api/bank'))).toBe(true), SLOW)
  expect(headActions().textContent).not.toContain('+ Zahlung anlegen')
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(screen.queryByTestId('page-context')?.textContent ?? '').not.toContain('Lindenweg 12')
})

test('Reiter „Kautionen“: die Übersicht der Kautionen des Objekts, Kontextzeile mit dem Objekt', async () => {
  page()
  fireEvent.click(await screen.findByRole('tab', { name: 'Kautionen' }, SLOW))
  expect(await screen.findByRole('button', { name: 'Kaution führen Becker' }, SLOW)).toBeTruthy()
  expect(fetched.some((u) => u.startsWith('/api/deposit-entries'))).toBe(true)
  await waitFor(() => expect(screen.getByTestId('page-context').textContent).toContain('Lindenweg 12'), SLOW)
  // Ein Objekt: keine Wahl „Alle Objekte“
  expect(screen.queryByLabelText('Objekte')).toBeNull()
})

test('ein Sprung auf ein Mietkonto öffnet den Reiter Zahlungen, auch aus einem anderen Reiter', async () => {
  sessionStorage.setItem(KEY, 'kautionen')
  page({ kind: 'rentLedger', id: 't1' })
  await waitFor(() => expect(selected()).toBe('Zahlungen'), SLOW)
})

test('der gewählte Reiter gilt je Sitzung', async () => {
  sessionStorage.setItem(KEY, 'kontoauszug')
  page()
  await waitFor(() => expect(selected()).toBe('Kontoauszug'), SLOW)
})

// Durchsicht Schritt 4, M1: Ein Reiter bleibt eingehängt; zurück in einem Reiter lädt er neu, sonst stünde nach dem
// Buchen im Kontoauszug der Monat unter „Zahlungen“ weiter offen, und wer ihn dann von Hand bucht, bucht doppelt.
test('zurück in einem Reiter lädt er seine Daten neu (Zahlungen, Kontoauszug, Kautionen)', async () => {
  page()
  const count = (prefix: string) => fetched.filter((u) => u.startsWith(prefix)).length
  await waitFor(() => expect(count('/api/rentledger/')).toBeGreaterThan(0), SLOW)
  const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }))
  tab('Kontoauszug')
  await waitFor(() => expect(count('/api/bank')).toBeGreaterThan(0), SLOW)
  tab('Kautionen')
  await waitFor(() => expect(count('/api/deposit-entries')).toBeGreaterThan(0), SLOW)
  const ledger = count('/api/rentledger/'), bank = count('/api/bank'), deposits = count('/api/deposit-entries')
  tab('Zahlungen')
  await waitFor(() => expect(count('/api/rentledger/')).toBeGreaterThan(ledger), SLOW)
  tab('Kontoauszug')
  await waitFor(() => expect(count('/api/bank')).toBeGreaterThan(bank), SLOW)
  tab('Kautionen')
  await waitFor(() => expect(count('/api/deposit-entries')).toBeGreaterThan(deposits), SLOW)
})

test('noch nie eine Miete erfasst (#1119): ein Satz führt zum Häkchen am Objekt; ohne Offenes steht er nicht da', async () => {
  openCents = 600000
  const onNavigate = vi.fn()
  const view = render(
    <PeriodProvider><PropertyProvider><UIProvider><MietkontoReiter focus={null} onFocusDone={() => {}} onNavigate={onNavigate} /></UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Am Objekt einstellen' }, SLOW))
  expect(onNavigate).toHaveBeenCalledWith('stammdaten', PROPERTY_RENT_ELSEWHERE_TARGET)
  view.unmount()
  openCents = 0
  page()
  await waitFor(() => expect(headActions().textContent).toContain('+ Zahlung anlegen'), SLOW)
  expect(screen.queryByRole('button', { name: 'Am Objekt einstellen' })).toBeNull()
})
