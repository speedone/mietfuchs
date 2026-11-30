// @vitest-environment jsdom
// #758, Durchsicht M1 und M2: Wechselt die Auswahl (hier das Kalenderjahr im Mietkonto), während der Abruf der vorigen läuft,
// zählt die letzte ANTWORT und nicht die letzte Anfrage, und solange Auswahl und gezeigte Daten nicht zusammengehören, ist
// der Inhalt nicht bedienbar. Vorher standen die Zahlen von 2025 unter „Soll 2026“, und ein Klick buchte auf den falschen Monat.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PeriodProvider, useSwitchCalendarYear } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { holdingFetch, type Held } from '../testing/heldFetch'
import Mietkonto from './Mietkonto'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const YEAR = new Date().getFullYear() - 1
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const ledger = (year: number, soll: number) => ({ year, rows: [], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: soll, paidYearCents: 0, settlementYearCents: 0, openCents: 0 } })
const TENANCY = { id: 't1', unitId: 'u1', tenantName: 'Meier', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
let held: Held[]

beforeEach(() => {
  held = []
  const inner = (url: string): Response => {
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return ok([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    const m = /^\/api\/rentledger\/(\d{4})$/.exec(path)
    if (m) return ok(ledger(Number(m[1]), Number(m[1]) * 100))
    if (path === '/api/tenancies') return ok([TENANCY])
    return ok([])
  }
  // Gehalten werden die Mietkonten der beiden anderen Jahre; das Ausgangsjahr antwortet sofort
  vi.stubGlobal('fetch', holdingFetch(inner, (p) => p === `/api/rentledger/${YEAR - 1}` || p === `/api/rentledger/${YEAR - 2}`, held))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Years() {
  const switchYear = useSwitchCalendarYear()
  return <>{[1, 2].map((back) => <button key={back} type="button" onClick={() => void switchYear(YEAR - back)}>Jahr minus {back}</button>)}</>
}
const show = () => render(<PeriodProvider><PropertyProvider><UIProvider><Years /><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
const soll = (year: number) => screen.getByText(`Soll ${year} (brutto)`).previousElementSibling?.textContent?.replace(/ /g, ' ')

test('Mietkonto: zwei Jahreswechsel, die Antworten in falscher Reihenfolge: die Zahlen gehören zum gewählten Jahr (M1)', async () => {
  show()
  await screen.findByText(`Soll ${YEAR} (brutto)`, {}, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Jahr minus 1' }))
  await waitFor(() => expect(held).toHaveLength(1), SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Jahr minus 2' }))
  await waitFor(() => expect(held).toHaveLength(2), SLOW)
  // Die Antwort der letzten Anfrage kommt zuerst, die der vorigen danach
  await act(async () => { held[1]?.release(ledger(YEAR - 2, (YEAR - 2) * 100)) })
  await act(async () => { held[0]?.release(ledger(YEAR - 1, (YEAR - 1) * 100)) })
  await screen.findByText(`Soll ${YEAR - 2} (brutto)`, {}, SLOW)
  expect(document.body.textContent).not.toContain(`Soll ${YEAR - 1}`)
  // sollYearCents / 100 = YEAR - 2 Euro
  expect(soll(YEAR - 2)).toBe(`${(YEAR - 2).toLocaleString('de-DE', { minimumFractionDigits: 2 })} €`)
})

test('Mietkonto: solange das neue Jahr lädt, ist der Inhalt nicht bedienbar, und „+ Zahlung anlegen“ ist gesperrt (M2)', async () => {
  show()
  await screen.findByText(`Soll ${YEAR} (brutto)`, {}, SLOW)
  const add = screen.getByRole('button', { name: '+ Zahlung anlegen' }) as HTMLButtonElement
  await waitFor(() => expect(add.disabled).toBe(false), SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Jahr minus 1' }))
  await waitFor(() => expect(held).toHaveLength(1), SLOW)
  const card = screen.getByRole('heading', { name: new RegExp(`Zahlungseingänge ${YEAR - 1}`) })
  expect(card.closest('[inert]')).toBeTruthy()
  expect(add.disabled).toBe(true)
  fireEvent.click(add)
  expect(screen.queryByRole('dialog')).toBeNull()
  await act(async () => { held[0]?.release(ledger(YEAR - 1, 100)) })
  await waitFor(() => expect(screen.getByRole('heading', { name: new RegExp(`Zahlungseingänge ${YEAR - 1}`) }).closest('[inert]')).toBeNull(), SLOW)
  expect((screen.getByRole('button', { name: '+ Zahlung anlegen' }) as HTMLButtonElement).disabled).toBe(false)
})
