// @vitest-environment jsdom
// Tag der Rückgabe der Wohnung am Mietverhältnis (#1071, § 548 BGB): das Feld erst mit Auszug, gespeichert als Tag,
// geleert als null, vor dem Einzug eine Meldung am Feld.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })

const UNITS: Unit[] = [{ id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const tenancy = (id: string, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: 'eg', tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2021-01-01', persons: 1 }], start: '2021-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})

let sent: { url: string; method: string; body: Record<string, unknown> }[] = []
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') {
      sent.push({ url, method: init?.method ?? '', body: JSON.parse(String(init?.body ?? '{}')) })
      return json({ ok: true })
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (tenancies: Tenancy[]) => render(
  <PeriodProvider><PropertyProvider><UIProvider>
    <Stammdaten units={UNITS} tenancies={tenancies} settings={null} reload={async () => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>,
)

const open = async (name: string) => {
  const cell = await screen.findByText(name)
  fireEvent.click(within(cell.closest('tr') as HTMLElement).getByLabelText(/^Mietverhältnis bearbeiten/))
  return screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
}

test('ohne Auszug kein Feld, mit Auszug erscheint es mit dem Satz zu § 548 BGB', async () => {
  page([tenancy('a'), tenancy('b', { end: '2026-06-30', returnedOn: '2026-06-20' })])
  const running = await open('Mieter a')
  expect(within(running).queryByLabelText(/^Wohnung zurückerhalten am/)).toBeNull()
  fireEvent.change(within(running).getByLabelText<HTMLInputElement>(/^Auszug/), { target: { value: '2026-09-30' } })
  const field = within(running).getByLabelText<HTMLInputElement>(/^Wohnung zurückerhalten am/)
  expect(within(running).getByText(/sechs Monaten \(§ 548 BGB\)/)).toBeTruthy()
  expect(field.value).toBe('')
})

test('vorbelegt; geleert geht null an den Server; vor dem Einzug eine Meldung am Feld', async () => {
  page([tenancy('b', { end: '2026-06-30', returnedOn: '2026-06-20' })])
  const form = await open('Mieter b')
  const field = within(form).getByLabelText<HTMLInputElement>(/^Wohnung zurückerhalten am/)
  expect(field.value).toBe('2026-06-20')
  fireEvent.change(field, { target: { value: '2020-01-01' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  expect(await within(form).findByText(/liegt vor dem Einzug/)).toBeTruthy()
  expect(sent.some((s) => s.method === 'PUT')).toBe(false)
  fireEvent.change(field, { target: { value: '2026-06-25' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ returnedOn: '2026-06-25' }))
  sent = []
  const again = await open('Mieter b')
  fireEvent.change(within(again).getByLabelText<HTMLInputElement>(/^Wohnung zurückerhalten am/), { target: { value: '' } })
  fireEvent.click(within(again).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ returnedOn: null }))
})
