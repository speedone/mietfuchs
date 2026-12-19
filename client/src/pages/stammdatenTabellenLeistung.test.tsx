// @vitest-environment jsdom
// Durchsicht S5 (#1051): Die Suche in den Mietverhältnissen rendert die Zeilen der Wohnungen nicht neu, obwohl deren
// Reiter eingehängt bleibt (500 Einheiten). Gezählt über `perM2Text`, das jede Wohnungszeile einmal ruft.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

const calls = vi.hoisted(() => ({ n: 0 }))
vi.mock('../unitTable', async (original) => {
  const real = await original<typeof import('../unitTable')>()
  return { ...real, perM2Text: (c: number | null) => { calls.n++; return real.perM2Text(c) } }
})

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const units: Unit[] = Array.from({ length: 30 }, (_, i) => ({ id: `u${i}`, propertyId: 'objekt-1', name: `Whg ${i}`, areaM2: 50, participates: true }))
const tenancies: Tenancy[] = units.map((u, i) => ({
  id: `t${i}`, unitId: u.id, tenantName: `Mieter ${i}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }],
  start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }],
}))

beforeEach(() => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const body = path === '/api/properties' ? [{ id: 'objekt-1', name: 'Haus A', kind: 'mfh', address: '' }] : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Tippen in der Suche der Mietverhältnisse rendert keine Wohnungszeile', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={units} tenancies={tenancies} settings={null} reload={async () => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await screen.findByText('Whg 3', undefined, SLOW)
  fireEvent.click(screen.getByRole('tab', { name: /Mietverhältnisse/ }))
  const search = await screen.findByRole('searchbox', { name: 'Suchen' }, SLOW)
  await new Promise((r) => setTimeout(r, 50))
  calls.n = 0
  for (const v of ['m', 'mi', 'mie']) fireEvent.change(search, { target: { value: v } })
  await new Promise((r) => setTimeout(r, 50))
  expect(calls.n).toBe(0)
})
