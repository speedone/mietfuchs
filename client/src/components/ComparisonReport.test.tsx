// @vitest-environment jsdom
// „Objektvergleich“ (#1146): erst ab zwei Objekten, ohne Wahl alle; die schnellen Spalten stehen vor den Betriebskosten da, und der
// Knopf unter der Tabelle öffnet den Bericht mit denselben Objekten und demselben Jahr.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Berichte from '../pages/Berichte'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { storedFilter } from '../testing/reportPage'
import type { Property } from '../types'
import { UIProvider } from './feedback'

const LAST = new Date().getFullYear() - 1
const house = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
let properties: Property[]
let calls: string[]
let broken: string | null
let release: (() => void) | null
beforeEach(() => {
  properties = [house('p1', 'Lindenweg'), house('p2', 'Hafenstraße')]
  calls = []
  broken = null
  release = null
  const costs = new Promise<void>((resolve) => { release = resolve })
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    calls.push(u.pathname + u.search)
    if (u.pathname === '/api/properties') return json(properties)
    const id = u.searchParams.get('property') ?? 'p1'
    if (broken !== null && u.pathname.startsWith(broken)) return json({ error: 'Gerade nicht zu lesen.' }, 503)
    if (u.pathname === '/api/rent-history') return json({ propertyId: id, propertyName: '', today: `${LAST + 1}-01-02`, archivedOn: null, notResidential: 0, columns: [{ day: `${LAST}-01-01`, today: false }], units: [], spreads: [] })
    if (u.pathname.startsWith('/api/vacancy/')) return json({ propertyId: id, propertyName: '', year: LAST, window: { from: `${LAST}-01-01`, to: `${LAST}-12-31` }, daysInYear: 365, units: [], arrears: [], arrearsAsOf: `${LAST}-12-31`, arrearsError: null, totals: { lostRentCents: 0, arrearsCents: 0 } })
    if (u.pathname === '/api/maintenance-history') return json({ propertyId: id, propertyName: '', toYear: LAST + 1, cappedFrom: null, areaM2: 100, rows: [], years: [], average: null })
    if (u.pathname === '/api/tax/overview/years') return json({ fromYear: LAST, toYear: LAST, properties: [{ propertyId: 'p1', name: 'Lindenweg', cells: [{ year: LAST, ok: true, sums: { incomeCents: 500000, deductibleCents: 0, surplusCents: 500000 } }] }], totals: [] })
    if (u.pathname === '/api/cost-per-area') { await costs; return json({ propertyName: '', periods: [] }) }
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear() })

const page = () => render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={[]} tenancies={[]} onNavigate={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
async function open() {
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Objektvergleich)' }))
  return screen.findByRole('region', { name: 'Objektvergleich' })
}
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\u00a0/g, ' ')

test('mit einem Haus, auch neben einem archivierten, gibt es den Vergleich nicht', async () => {
  properties = [house('p1', 'Lindenweg'), house('p2', 'Alt', { archivedOn: '2020-01-01' })]
  page()
  await screen.findByRole('button', { name: 'Ansehen (Überschuss je Objekt über die Jahre)' })
  expect(screen.queryByText('Objektvergleich')).toBeNull()
})

test('ohne Wahl stehen alle Objekte da; die schnellen Spalten vor den Betriebskosten, gedruckt wird erst das Ganze', async () => {
  const report = await open()
  await waitFor(() => expect(text(within(report).getByRole('table', { name: 'Objektvergleich' }))).toContain('5.000,00 €'))
  expect((within(report).getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement).value).toBe('all')
  expect(within(report).getAllByRole('row')).toHaveLength(4)
  await waitFor(() => expect(text(within(report).getByRole('status'))).toContain('Wird noch geladen: Betriebskosten je m²'))
  // Die Tabelle wächst noch; Knöpfe darunter rückten mit (#1273)
  expect(within(report).queryByRole('button', { name: 'Leerstand und Mietausfall' })).toBeNull()
  // Die langsame Rechnung fängt erst an, wenn die übrigen da sind
  const first = calls.findIndex((c) => c.startsWith('/api/cost-per-area'))
  for (const p of ['/api/rent-history', '/api/vacancy/', '/api/maintenance-history', '/api/tax/']) expect(calls.map((c) => c.startsWith(p)).lastIndexOf(true), p).toBeLessThan(first)
  release?.()
  await waitFor(() => expect(text(within(report).getByRole('status'))).toBe(''))
  expect(text(within(report).getByRole('table', { name: 'Objektvergleich' }))).not.toContain('wird geladen')
  expect(within(report).getByRole('button', { name: 'Leerstand und Mietausfall' })).toBeTruthy()
})

test('scheitert eine Spalte, stehen die übrigen da, und die Meldung nennt sie', async () => {
  broken = '/api/vacancy/'
  release?.()
  const report = await open()
  expect(await within(report).findByText(/^Leerstand: alle Objekte\. Gerade nicht zu lesen/)).toBeTruthy()
  await waitFor(() => expect(text(within(report).getByRole('table', { name: 'Objektvergleich' }))).toContain('5.000,00 €'))
  broken = null
  fireEvent.click(within(report).getByRole('button', { name: 'Erneut versuchen' }))
  await waitFor(() => expect(within(report).queryByText(/^Leerstand: alle Objekte/)).toBeNull())
})

test('der Weg zum Bericht nimmt Objekte und Jahr mit', async () => {
  release?.()
  const report = await open()
  fireEvent.click(await within(report).findByRole('button', { name: 'Leerstand und Mietausfall' }))
  expect(await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })).toBeTruthy()
  await waitFor(() => expect(storedFilter()).toMatchObject({ properties: { kind: 'all' }, time: { kind: 'year', year: LAST } }))
})

test('ein alter Filter bleibt beim Sprung nicht stehen, sonst zeigte der Bericht eine andere Zahl als der Vergleich', async () => {
  sessionStorage.setItem('mietfuchs.berichte.filter', JSON.stringify({ v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: ['usage:gewerbe'], ranges: { area: { from: 20, to: null } }, groups: { vacancy: 'none' } }))
  release?.()
  const report = await open()
  fireEvent.click(await within(report).findByRole('button', { name: 'Leerstand und Mietausfall' }))
  await waitFor(() => expect(storedFilter()).toMatchObject({ properties: { kind: 'all' }, time: { kind: 'year', year: LAST }, filters: [] }))
  expect(storedFilter()).not.toHaveProperty('ranges.area')
})
