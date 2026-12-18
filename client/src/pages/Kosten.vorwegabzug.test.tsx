// @vitest-environment jsdom
// Vorwegabzug für Gewerbe im Kostenformular (#1015): angeboten nur mit einer Gewerbeeinheit, angezeigt wie gespeichert,
// gesendet wie gewählt, mit Meldung am Feld und Vorschau.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CostItem, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { calendarPeriod } from '../../../shared/period.ts'
import Kosten from './Kosten'

const SHOP: Unit = { id: 'u0', propertyId: 'objekt-1', name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }
const FLATS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 50, participates: true },
]
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const TENANCIES = [tenancy('t0', 'u0', 'Bäckerei Korn'), tenancy('t1', 'u1', 'Anna Becker'), tenancy('t2', 'u2', 'Jonas Hartmann')]
const YEAR = new Date().getFullYear() - 1

let costItems: CostItem[] = []
let sent: { url: string; method: string; body: Record<string, unknown> }[] = []

beforeEach(() => {
  costItems = []
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/costItems': costItems,
    }
    return new Response(JSON.stringify(responses[url.split('?')[0] ?? url] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (units: Unit[]) => render(<PeriodProvider><PropertyProvider><Kosten units={units} settings={null} tenancies={TENANCIES} /></PropertyProvider></PeriodProvider>)
const select = (label: RegExp) => screen.getByLabelText(label) as HTMLSelectElement

test('Ohne Gewerbeeinheit kein Feld; mit ihr Prozentsatz mit Vorschau, Meldung am Feld und Rumpf wie gewählt', async () => {
  page(FLATS)
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  expect(screen.queryByLabelText(/Vorwegabzug für Gewerbe/)).toBeNull()
  cleanup()

  page([SHOP, ...FLATS])
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(select(/Kostenart/i), { target: { value: 'Müllabfuhr' } })
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: 'Müllabfuhr' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '1.000,00' } })
  fireEvent.change(select(/Umlageschlüssel/i), { target: { value: 'area' } })
  expect(select(/Vorwegabzug für Gewerbe/).value).toBe('')
  fireEvent.change(select(/Vorwegabzug für Gewerbe/), { target: { value: 'percent' } })
  expect(select(/Vorwegabzug für Gewerbe/).value).toBe('percent')
  const value = screen.getByLabelText(/Anteil für Gewerbe/) as HTMLInputElement
  fireEvent.change(value, { target: { value: '120' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ }))
  expect((await screen.findAllByText(/höchstens bei 100/)).length).toBeGreaterThan(0)
  expect(sent).toEqual([])
  fireEvent.change(value, { target: { value: '30' } })
  expect(screen.getByText(/300,00\s€ vorweg auf die Gewerbeeinheiten, 700,00\s€ verteilt/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ key: 'area', commercialShare: { mode: 'percent', basisPoints: 3000 } })
})

test('Gespeicherter fester Betrag: angezeigt wie gespeichert; „Kein Vorwegabzug“ sendet null', async () => {
  costItems = [{
    id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Müllabfuhr', description: 'Müllabfuhr', amountCents: 100000,
    key: 'area', commercialShare: { mode: 'amount', amountCents: 25000 },
  }]
  page([SHOP, ...FLATS])
  fireEvent.click(await screen.findByRole('button', { name: /^Kostenposition bearbeiten/ }))
  await waitFor(() => expect(select(/Vorwegabzug für Gewerbe/).value).toBe('amount'))
  expect((screen.getByLabelText(/Betrag für Gewerbe/) as HTMLInputElement).value).toBe('250,00')
  fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ commercialShare: { mode: 'amount', amountCents: 25000 } })
  sent = []
  fireEvent.click(await screen.findByRole('button', { name: /^Kostenposition bearbeiten/ }))
  await waitFor(() => expect(select(/Vorwegabzug für Gewerbe/).value).toBe('amount'))
  fireEvent.change(select(/Vorwegabzug für Gewerbe/), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ commercialShare: null })
})
