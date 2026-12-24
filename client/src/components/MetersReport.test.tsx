// @vitest-environment jsdom
// Bericht „Zähler“ (#1262) auf der Seite „Berichte“: zwei Häuser, Filter, leere Spalten nur auf dem Blatt, Datei, gemerkte Haken.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Berichte from '../pages/Berichte'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import type { Meter, Property, Unit } from '../types'
import { UIProvider } from './feedback'

const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const UNITS: Record<string, Unit[]> = { p1: [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }], p2: [{ id: 'u2', propertyId: 'p2', name: 'DG', areaM2: 60, participates: true }] }
const meter = (id: string, propertyId: string, unitId: string | null, type: Meter['type'] = 'strom'): Meter => ({ id, propertyId, name: id, unitId, type, unit: type === 'strom' ? 'kWh' : 'm³' })
const METERS: Record<string, Meter[]> = { p1: [meter('Hausstrom', 'p1', null), meter('Strom EG', 'p1', 'u1'), meter('Wasser EG', 'p1', 'u1', 'kaltwasser')], p2: [meter('Strom DG', 'p2', 'u2')] }
const TENANCIES = [{ id: 't1', unitId: 'u1', tenantName: 'Erika', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }]
let saved: Blob[] = []
let plants: unknown[] = []
let metersNow = METERS
beforeEach(() => {
  saved = []
  plants = []
  metersNow = METERS
  vi.stubGlobal('print', vi.fn())
  URL.createObjectURL = (b) => { saved.push(b as Blob); return 'blob:x' }
  URL.revokeObjectURL = () => {}
  sessionStorage.setItem('mietfuchs.berichte.filter', JSON.stringify({ v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: ['meter:strom'] }))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    const id = u.searchParams.get('property') ?? 'p1'
    if (u.pathname === '/api/properties') return json([house('p1', 'Lindenweg'), house('p2', 'Hafen')])
    if (u.pathname === '/api/units') return json(UNITS[id] ?? [])
    if (u.pathname === '/api/tenancies') return json(id === 'p1' ? TENANCIES : [])
    if (u.pathname === '/api/meters') return json(metersNow[id] ?? [])
    if (u.pathname === '/api/heating-plants') return json(plants)
    if (u.pathname === '/api/readings') return json(id === 'p1' ? [{ id: 'r', meterId: 'Hausstrom', date: '2025-12-31', value: 1234 }] : [])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})
const rows = (el: ParentNode): string[] => [...el.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent?.replace(/\u00a0/g, ' ')).join('|'))
async function open(again = false) {
  render(<UIProvider><PropertyProvider><PeriodProvider><Berichte units={UNITS.p1 ?? []} tenancies={[]} onNavigate={vi.fn()} /></PeriodProvider></PropertyProvider></UIProvider>)
  // Der offene Bericht gilt in der Sitzung weiter
  if (!again) fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Zähler)' }))
  const region = within(await screen.findByRole('region', { name: 'Zähler' }))
  await region.findByRole('table', { name: /^Strom/ })
  return region
}

test('alle Stromzähler zweier Häuser in einer Tabelle, danach nur Hauptzähler und leere Wohnungen; Blatt mit leeren Spalten, Datei ohne', async () => {
  const region = await open()
  expect(region.getAllByRole('table')).toHaveLength(1)
  expect(rows(region.getByRole('table'))).toEqual([
    'Lindenweg|Hausstrom|-|Haus (Hauptzähler)|1.234 kWh31.12.2025', 'Lindenweg|Strom EG|-|EG|noch nicht abgelesenzählt kWh', 'Hafen|Strom DG|-|DGsteht leer|noch nicht abgelesenzählt kWh',
  ])
  // „Filter“ kann schon offen stehen, denn Strom ist gewählt
  if (!region.queryByRole('button', { name: /^Hauptzähler/ })) fireEvent.click(region.getByRole('button', { name: /^Filter/ }))
  fireEvent.click(region.getByRole('button', { name: /^Hauptzähler/ }))
  fireEvent.click(region.getByRole('button', { name: /^Zähler leerer Wohnungen/ }))
  await waitFor(() => expect(rows(region.getByRole('table')).map((r) => r.split('|')[1])).toEqual(['Hausstrom', 'Strom DG']))
  fireEvent.click(region.getByRole('checkbox', { name: /leere Spalten zum Eintragen/ }))
  fireEvent.click(region.getByRole('button', { name: /Drucken$/ }))
  const sheet = await waitFor(() => document.querySelector('.list-print') ?? expect.fail('kein Blatt'))
  expect(rows(sheet)).toEqual(['Lindenweg|Hausstrom|-|Haus (Hauptzähler)|1.234 kWh31.12.2025||', 'Hafen|Strom DG|-|DGsteht leer|noch nicht abgelesenzählt kWh||'])
  expect(sheet.querySelectorAll('td.fill')).toHaveLength(4)
  expect(sheet.textContent).toMatch(/Standheute, \d\d\.\d\d\.\d{4}/)
  fireEvent.click(region.getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect((await saved[0]?.text())?.split('\r\n').filter(Boolean)).toHaveLength(3)
})

test('der Haken zum Eintragen gilt in der Sitzung weiter; nach ausgebauten fragt der Bericht nur, wo es welche gibt', async () => {
  const region = await open()
  fireEvent.click(region.getByRole('checkbox', { name: /leere Spalten zum Eintragen/ }))
  expect(region.queryByRole('checkbox', { name: /ausgebaute/ })).toBeNull()
  cleanup()
  expect((await open(true)).getByRole('checkbox', { name: /leere Spalten zum Eintragen/ })).toHaveProperty('checked', true)
})

test('Durchsicht #1267: Sind alle Zähler ausgebaut, steht das da und nicht „Noch kein Zähler angelegt“', async () => {
  sessionStorage.clear()
  plants = [{ id: 'h', name: 'Kessel', endsOn: '2020-12-31' }]
  metersNow = { p1: [{ ...meter('Gaszähler', 'p1', null, 'sonstig'), heatingPlantId: 'h', heatingRole: 'supply' }] }
  render(<UIProvider><PropertyProvider><PeriodProvider><Berichte units={UNITS.p1 ?? []} tenancies={[]} onNavigate={vi.fn()} /></PeriodProvider></PropertyProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Zähler)' }))
  const region = within(await screen.findByRole('region', { name: 'Zähler' }))
  await region.findByText(/Ausgebaute Zähler sind nicht dabei: Gaszähler/)
  expect(region.getByText('Alle Zähler sind ausgebaut.')).toBeTruthy()
  expect(region.queryByText(/Noch kein Zähler angelegt/)).toBeNull()
  fireEvent.click(region.getByRole('checkbox', { name: /ausgebaute Zähler zeigen/ }))
  expect(await region.findByRole('table', { name: /^Sonstig/ })).toBeTruthy()
})
