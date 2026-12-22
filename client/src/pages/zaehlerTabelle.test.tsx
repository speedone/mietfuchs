// @vitest-environment jsdom
// Zähler als Tabelle (#1051, Entwurf Abschnitt 5): Köpfe sortieren, ab zehn Zählern Suche und Chip „Sparte“; die
// aufgeklappten Ablesungen gehören zu ihrem Zähler und werden mit ihm ausgeblendet.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Meter, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Zaehler from './Zaehler'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
let METERS: Meter[] = []
let CONSUMPTION: { meterId: string; readingCount: number; consumption: number; warnings: string[] }[] = []

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? ''
    // Anlegen wie der Server: der Zähler mit Kennung zurück, beim nächsten Laden in der Liste
    if (path === '/api/meters' && init?.method === 'POST') {
      const created = { ...(JSON.parse(String(init.body)) as Partial<Meter>), id: 'neu', propertyId: 'objekt-1' } as Meter
      METERS = [...METERS, created]
      return json(created)
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '' }])
    if (path === '/api/meters') return json(METERS)
    if (path.startsWith('/api/consumption/')) return json(CONSUMPTION)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<PeriodProvider><PropertyProvider><UIProvider><Zaehler units={UNITS} /></UIProvider></PropertyProvider></PeriodProvider>)
const meter = (i: number, patch: Partial<Meter> = {}): Meter => ({ id: `m${i}`, propertyId: 'objekt-1', name: `Wasser ${i}`, unitId: null, type: 'kaltwasser', unit: 'm³', ...patch })
const firstCells = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).filter((r) => !r.hidden && !r.closest('[hidden]'))
  .map((r) => within(r).queryAllByRole('cell')[0]?.firstChild?.textContent ?? '')

test('wenige Zähler: keine Suche, Verbrauch sortiert nach Sparte, dann Verbrauch', async () => {
  METERS = [meter(1), meter(2, { name: 'Strom', type: 'strom', unit: 'kWh' }), meter(3)]
  CONSUMPTION = [
    { meterId: 'm1', readingCount: 2, consumption: 5, warnings: [] },
    { meterId: 'm2', readingCount: 2, consumption: 900, warnings: [] },
    { meterId: 'm3', readingCount: 2, consumption: 40, warnings: [] },
  ]
  page()
  await screen.findByText('Wasser 3', undefined, SLOW)
  expect(screen.queryByRole('searchbox')).toBeNull()
  const head = screen.getByRole('button', { name: /^Verbrauch/ })
  fireEvent.click(head)
  expect(firstCells()).toEqual(['Wasser 1', 'Wasser 3', 'Strom'])
  fireEvent.click(head)
  expect(firstCells()).toEqual(['Strom', 'Wasser 3', 'Wasser 1'])
  expect(head.closest('th')?.getAttribute('aria-sort')).toBe('descending')
})

test('ab zehn: Suche blendet einen Zähler samt aufgeklappten Ablesungen aus; Chip Sparte', async () => {
  METERS = [...Array.from({ length: 10 }, (_, i) => meter(i + 1)), meter(11, { name: 'Strom Haus', type: 'strom', unit: 'kWh', meterNumber: 'ST-99' })]
  CONSUMPTION = []
  page()
  await screen.findByText('Wasser 3', undefined, SLOW)
  const row1 = screen.getByText('Wasser 1').closest('tr') as HTMLElement
  fireEvent.click(within(row1).getByRole('button', { name: /Ablesungen \(0\)/ }))
  const panel = await screen.findByRole('heading', { name: 'Ablesungen Wasser 1' })
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'st-99' } })
  await waitFor(() => expect(firstCells()).toEqual(['Strom Haus']))
  expect(panel.closest('tr')?.hidden).toBe(true)
  // Nach „von“ im Dativ (#1051, Durchsicht Schritt 3)
  await waitFor(() => expect(screen.getByText('1 von 11 Zählern')).toBeTruthy())
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Strom \(Allgemein\)/ }))
  await waitFor(() => expect(firstCells()).toEqual(['Strom Haus']))
})

test('Sprung auf einen ausgefilterten Zähler nimmt den gemerkten Filter zurück', async () => {
  METERS = [...Array.from({ length: 10 }, (_, i) => meter(i + 1)), meter(11, { name: 'Strom Haus', type: 'strom', unit: 'kWh' })]
  CONSUMPTION = []
  localStorage.setItem('mietfuchs.tabelle.zaehler', JSON.stringify({ v: 1, sort: null, filters: ['type-strom'] }))
  render(<PeriodProvider><PropertyProvider><UIProvider><Zaehler units={UNITS} focus={{ kind: 'meter', id: 'm3' }} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const heading = await screen.findByRole('heading', { name: 'Ablesungen Wasser 3' }, SLOW)
  await waitFor(() => expect(heading.closest('tr')?.hidden).toBe(false))
  expect(screen.getByText('Wasser 3').closest('tr')?.hidden).toBe(false)
})

// Integrationsdurchsicht S3: Ein neuer Zähler bleibt zu sehen, auch wenn die Suche ihn ausblendete; sonst sähe es aus,
// als fehle er, und lüde zur zweiten Eingabe ein.
test('neuer Zähler unter aktiver Suche bleibt zu sehen', async () => {
  METERS = Array.from({ length: 11 }, (_, i) => meter(i + 1))
  CONSUMPTION = []
  page()
  await screen.findByText('Wasser 3', undefined, SLOW)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Wasser 11' } })
  await waitFor(() => expect(firstCells()).toEqual(['Wasser 11']))
  fireEvent.click(screen.getByRole('button', { name: /Zähler anlegen/i }))
  fireEvent.change(screen.getByLabelText(/^Name/i), { target: { value: 'Hauptwasser' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), SLOW)
  await waitFor(() => expect(firstCells()).toEqual(['Wasser 11', 'Hauptwasser']), SLOW)
})
