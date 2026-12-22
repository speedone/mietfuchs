// @vitest-environment jsdom
// Reiter „Mietverhältnisse“ mit Sortierung und Suche (#1051): eine Ansicht für laufende und frühere, die früheren klappen
// bei einem Treffer auf.
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const units: Unit[] = Array.from({ length: 12 }, (_, i) => ({ id: `u${i + 1}`, propertyId: 'objekt-1', name: `Whg ${i + 1}`, areaM2: 50, participates: true }))
const tenancy = (i: number, patch: Partial<Tenancy> = {}): Tenancy => ({
  id: `t${i}`, unitId: `u${i}`, tenantName: `Mieter ${String.fromCharCode(64 + i)}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }],
  start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 40000 + i * 1000 }], ...patch,
})

let created: Tenancy | null = null

beforeEach(() => {
  created = null
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'mietverhaeltnisse')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus A', kind: 'mfh', address: '' }])
    if (path === '/api/tenancies' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Partial<Tenancy>
      created = { ...tenancy(12), ...body, id: 't-neu' }
      return json(created)
    }
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (tenancies: Tenancy[]) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider>
        <Stammdaten units={units} tenancies={tenancies} settings={null} reload={async () => {}} />
      </UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)
const firstCells = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.firstChild?.textContent ?? '')

test('Kaltmiete absteigend sortiert beide Tabellen', async () => {
  page([tenancy(1), tenancy(2), tenancy(3), tenancy(4, { end: '2021-12-31' }), tenancy(5, { end: '2022-12-31' })])
  await screen.findByText('Mieter A', undefined, SLOW)
  const rent = screen.getAllByRole('button', { name: 'Kaltmiete je Monat' })[0]
  if (!rent) throw new Error('kein Kopf')
  fireEvent.click(rent)
  fireEvent.click(rent)
  const tables = screen.getAllByRole('table', { hidden: true })
  expect(firstCells(tables[0] as HTMLElement)).toEqual(['Mieter C', 'Mieter B', 'Mieter A'])
  expect(firstCells(tables[1] as HTMLElement)).toEqual(['Mieter E', 'Mieter D'].map((x) => x))
  // Beide Köpfe zeigen dieselbe Sortierung
  for (const b of screen.getAllByRole('button', { name: 'Kaltmiete je Monat', hidden: true })) expect(b.closest('th')?.getAttribute('aria-sort')).toBe('descending')
})

test('ab zehn: die Suche findet auch frühere, klappt sie einmal auf und nennt die Zahl', async () => {
  const list = [...Array.from({ length: 9 }, (_, i) => tenancy(i + 1)), tenancy(10, { tenantName: 'Zacharias', end: '2021-12-31' }), tenancy(11, { tenantName: 'Zora', end: '2022-12-31' })]
  page(list)
  await screen.findByText('Mieter A', undefined, SLOW)
  const details = document.querySelector('details') as HTMLDetailsElement
  expect(details.open).toBe(false)
  fireEvent.change(screen.getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'zacharias' } })
  await waitFor(() => expect(details.open).toBe(true))
  expect(details.querySelector('summary')?.textContent).toBe('Frühere Mietverhältnisse (1 von 2)')
  expect(screen.getByText('Kein laufendes oder künftiges Mietverhältnis passt zu Suche und Filter.')).toBeTruthy()
  // Nach „von“ im Dativ (#1051 Schritt 3)
  await waitFor(() => expect(screen.getByText('1 von 11 Mietverhältnissen')).toBeTruthy())
  // Von Hand zugeklappt bleibt zu, bis sich die Suche ändert
  fireEvent.click(details.querySelector('summary') as HTMLElement)
  details.open = false
  fireEvent(details, new Event('toggle'))
  await new Promise((r) => setTimeout(r, 50))
  expect(details.open).toBe(false)
})

test('Filter „Beendet“ klappt die früheren auf', async () => {
  page([...Array.from({ length: 9 }, (_, i) => tenancy(i + 1)), tenancy(10, { tenantName: 'Zacharias', end: '2021-12-31' })])
  await screen.findByText('Mieter A', undefined, SLOW)
  const details = document.querySelector('details') as HTMLDetailsElement
  fireEvent.click(screen.getByRole('button', { name: 'Filter' }))
  fireEvent.click(screen.getByRole('button', { name: /^Beendet \(/ }))
  await waitFor(() => expect(details.open).toBe(true))
})

test('unter zehn keine Suche', async () => {
  page([tenancy(1), tenancy(2)])
  await screen.findByText('Mieter A', undefined, SLOW)
  expect(screen.queryByRole('searchbox')).toBeNull()
})

// Integrationsdurchsicht S3: Ein neues Mietverhältnis, das die Suche gerade ausblendete, bleibt zu sehen; sonst sähe es
// aus, als fehle es, und lüde zur zweiten Eingabe ein.
test('neues Mietverhältnis unter aktiver Suche bleibt zu sehen', async () => {
  const list = Array.from({ length: 11 }, (_, i) => tenancy(i + 1))
  function Harness() {
    const [tenancies, setTenancies] = useState(list)
    return (
      <PeriodProvider>
        <PropertyProvider>
          <UIProvider>
            <Stammdaten units={units} tenancies={tenancies} settings={null} reload={async () => { if (created) setTenancies([...list, created]) }} />
          </UIProvider>
        </PropertyProvider>
      </PeriodProvider>
    )
  }
  render(<Harness />)
  fireEvent.change(await screen.findByRole('searchbox', { name: 'Suchen' }, SLOW), { target: { value: 'Mieter A' } })
  fireEvent.click(screen.getByRole('button', { name: /Mietverhältnis anlegen/ }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Mieter\W*$/ }), { target: { value: 'Neumann' } })
  fireEvent.change(within(dialog).getByLabelText(/^Einzug/), { target: { value: '2025-03-01' } })
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Personen/ }), { target: { value: '2' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), SLOW)
  const name = await screen.findByText('Neumann', undefined, SLOW)
  await waitFor(() => expect(name.closest('[hidden]')).toBeNull(), SLOW)
})
