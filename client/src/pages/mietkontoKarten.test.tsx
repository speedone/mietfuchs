// @vitest-environment jsdom
// Mietkonto je Mieter einklappbar (#765, Punkt 9): Ein Mietverhältnis mit Rückstand steht offen, die übrigen zugeklappt mit
// einer Zeile; „Alle öffnen/schließen“; die Wahl gilt je Sitzung; ein Sprung öffnet sein Ziel; gedruckt wird alles.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 80, participates: true }]
const tenancy = (id: string, name: string, unitId: string): Tenancy => ({ id, unitId, tenantName: name, persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 50000 }] })
const month = (m: number, status: RentMonth['status'] = 'paid'): RentMonth => ({ month: m, baseRentCents: 50000, prepaymentCents: 0, flatRateCents: 0, sollCents: 50000, paidCents: status === 'paid' ? 50000 : 0, status, openPrepaymentCents: 0, openRentCents: status === 'paid' ? 0 : 50000 })
const row = (id: string, name: string, unitName: string, arrears = 0): RentLedgerRow => ({
  tenancyId: id, tenantName: name, unitName, months: Array.from({ length: 12 }, (_, i) => month(i + 1, arrears && i === 11 ? 'open' : 'paid')),
  sollYearCents: 600000, baseRentYearCents: 600000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 600000 - arrears, settlementYearCents: 0, balanceCents: -arrears, dueSollCents: 600000, arrearsCents: arrears, openMonths: arrears ? 1 : 0,
  notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: -arrears,
})
const LEDGER: RentLedger = {
  year: YEAR, rows: [row('t1', 'Becker', 'EG'), row('t2', 'Yilmaz', 'OG', 50000)], carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 1200000, paidYearCents: 1150000, settlementYearCents: 0, openCents: 50000, notDemandableCents: 0 },
}

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': [tenancy('t1', 'Becker', 'u1'), tenancy('t2', 'Yilmaz', 'u2')],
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

const shell = (focus?: { kind: 'rentLedger'; id: string }, onFocusDone = () => {}) => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={focus ?? null} onFocusDone={onFocusDone} /></UIProvider></PropertyProvider></PeriodProvider>)
const card = async (name: string) => (await screen.findByText(name, undefined, { timeout: 5000 })).closest('section') ?? expect.fail(`keine Karte ${name}`)
const toggle = (c: HTMLElement) => within(c).getByRole('button', { name: /^Monate und Beträge/ })
const body = (c: HTMLElement) => document.getElementById(toggle(c).getAttribute('aria-controls') ?? '') ?? expect.fail('kein Inhalt')

test('mit Rückstand offen, ohne zugeklappt mit Soll, gezahlt und Stand; der Inhalt bleibt für den Druck im Dokument', async () => {
  shell()
  const becker = await card('Becker')
  const yilmaz = await card('Yilmaz')
  expect(toggle(yilmaz).getAttribute('aria-expanded')).toBe('true')
  expect(body(yilmaz).classList.contains('hidden')).toBe(false)
  expect(toggle(becker).getAttribute('aria-expanded')).toBe('false')
  expect(toggle(becker).textContent).toBe('Monate und Beträge')
  expect(body(becker).className).toBe('hidden print:block')
  expect(within(becker).getByText(/^Soll 6\.000,00 € · gezahlt 6\.000,00 € · Stand 31\.12\./)).toBeTruthy()
  // Das Abzeichen im Kopf bleibt sichtbar
  expect(within(becker).getByText('vollständig bezahlt')).toBeTruthy()
  fireEvent.click(toggle(becker))
  expect(toggle(becker).getAttribute('aria-expanded')).toBe('true')
  expect(toggle(becker).textContent).toBe('Monate und Beträge schließen')
})

test('„Alle schließen“ und „Alle öffnen“ setzen jede Karte; die Wahl bleibt beim erneuten Öffnen der Seite', async () => {
  shell()
  await card('Yilmaz')
  fireEvent.click(screen.getByRole('button', { name: 'Alle schließen' }))
  expect(screen.getAllByRole('button', { name: /^Monate und Beträge/ }).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
  cleanup()
  shell()
  await card('Yilmaz')
  expect(screen.getAllByRole('button', { name: /^Monate und Beträge/ }).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
  fireEvent.click(screen.getByRole('button', { name: 'Alle öffnen' }))
  expect(screen.getAllByRole('button', { name: /^Monate und Beträge/ }).map((b) => b.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
})

test('ein Sprung auf ein Mietverhältnis öffnet seine Karte, auch wenn sie zugeklappt war', async () => {
  shell()
  fireEvent.click(toggle(await card('Yilmaz')))
  cleanup()
  shell({ kind: 'rentLedger', id: 't2' })
  const yilmaz = await card('Yilmaz')
  await waitFor(() => expect(toggle(yilmaz).getAttribute('aria-expanded')).toBe('true'))
  expect(yilmaz.classList.contains('focus-target')).toBe(true)
  // Durchsicht #1168, K4: Der Fokus steht an der Karte, nicht am Seitentitel
  await waitFor(() => expect(document.activeElement).toBe(toggle(yilmaz)))
})

// Durchsicht #1168, M2: Ein Ziel, das es im Jahr nicht gibt, blieb stehen und rollte die Seite nach einem späteren Wechsel
test('ein Sprung auf ein Mietverhältnis ohne Konto im Jahr ist danach verbraucht', async () => {
  const done = vi.fn()
  shell({ kind: 'rentLedger', id: 'weg' }, done)
  await card('Yilmaz')
  await waitFor(() => expect(done).toHaveBeenCalled())
})

// Nacharbeit #765: Die Reihenfolge der Karten bleibt die des Servers (und des Drucks); wer im Rückstand ist, nennt eine
// Zeile über den Karten, mit Sprung, der die Karte öffnet und hervorhebt.
test('eine Zeile über den Karten nennt den Rückstand; der Sprung öffnet die Karte, die Reihenfolge bleibt', async () => {
  shell()
  await card('Yilmaz')
  fireEvent.click(screen.getByRole('button', { name: 'Alle schließen' }))
  const line = screen.getByText(/^Im Rückstand:/).closest('div') ?? expect.fail('keine Zeile')
  expect(line.classList.contains('no-print')).toBe(true)
  fireEvent.click(within(line).getByRole('button', { name: /Yilmaz \(OG\): 500,00/ }))
  const yilmaz = await card('Yilmaz')
  expect(toggle(yilmaz).getAttribute('aria-expanded')).toBe('true')
  expect(yilmaz.classList.contains('focus-target')).toBe(true)
  const names = [...document.querySelectorAll('section.card h2, section.card h3')].map((h) => h.textContent ?? '').filter((t) => /Becker|Yilmaz/.test(t))
  expect(names.map((t) => t.split(' ')[0])).toEqual(['Becker', 'Yilmaz'])
})

// #792: Der Sprung setzt den Fokus über einen Zeitgeber. Er gehört zu einem Effekt mit Aufräumen: Wird die Seite vorher
// abgebaut, ist er gelöscht und feuert nicht in eine abgebaute Seite.
test('#792: der Sprung aus „Im Rückstand“ fokussiert die Karte; beim Abbau der Seite ist sein Zeitgeber gelöscht', async () => {
  shell()
  await card('Yilmaz')
  const line = screen.getByText(/^Im Rückstand:/).closest('div') ?? expect.fail('keine Zeile')
  fireEvent.click(within(line).getByRole('button', { name: /Yilmaz \(OG\)/ }))
  const yilmaz = await card('Yilmaz')
  await waitFor(() => expect(document.activeElement).toBe(toggle(yilmaz)))
  // Noch einmal, und die Seite wird abgebaut, bevor der Zeitgeber feuert.
  const set = vi.spyOn(globalThis, 'setTimeout')
  const clear = vi.spyOn(globalThis, 'clearTimeout')
  fireEvent.click(within(line).getByRole('button', { name: /Yilmaz \(OG\)/ }))
  const focusTimer = set.mock.results.find((r, i) => set.mock.calls[i]?.[1] === 60)?.value ?? expect.fail('kein Zeitgeber für den Fokus')
  cleanup()
  expect(clear.mock.calls.some(([id]) => id === focusTimer)).toBe(true)
  set.mockRestore()
  clear.mockRestore()
})
