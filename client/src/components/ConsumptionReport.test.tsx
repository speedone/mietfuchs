// @vitest-environment jsdom
// „Verbrauch je Wohnung“ (#1147) auf der Seite „Berichte“: lädt je Objekt seinen Zeitraum, filtert nach Zählerart, druckt, und
// „Bearbeiten“ führt zur Seite „Zähler“, dort zum Objekt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Berichte from '../pages/Berichte'
import { PeriodProvider } from '../period'
import { PropertyProvider, useProperty } from '../property'
import type { ConsumptionValue, Property, Unit, UnitConsumptionReport, UnitConsumptionRow } from '../types'
import { UIProvider } from './feedback'

const YEAR = new Date().getFullYear()
const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const UNITS: Record<string, Unit[]> = { p1: [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }], p2: [{ id: 'u2', propertyId: 'p2', name: 'DG', areaM2: 60, participates: true }] }
const value = (v: number): ConsumptionValue => ({ value: v, coveredDays: 365, periodDays: 365, full: true, gaps: [], unread: [], slack: [], interpolated: [], estimated: [], problems: [] })
const row = (unitId: string, type: 'kaltwasser' | 'warmwasser', now: number, before: number): UnitConsumptionRow => ({
  key: `unit|${unitId}|${type}`, place: 'unit', unitId, type, meters: [{ id: `${unitId}-${type}`, name: 'Uhr' }], unit: 'm³', rated: false, replacedOn: null, replacesSince: null, current: value(now), previous: value(before), tenants: [],
})
const report = (id: string, year: number): UnitConsumptionReport => {
  const period = (y: number) => ({ key: `${y}-01`, from: `${y}-01-01`, to: `${y}-12-31`, short: false }) as UnitConsumptionReport['period']
  return { period: period(year), previous: period(year - 1), rows: id === 'p1' ? [row('u1', 'kaltwasser', 44, 40), row('u1', 'warmwasser', 15, 20)] : [row('u2', 'kaltwasser', 7, 7)] }
}
let properties: Property[] = []
let calls: string[] = []
beforeEach(() => {
  properties = [house('p1', 'Lindenweg')]
  calls = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    calls.push(u.pathname + u.search)
    const id = u.searchParams.get('property') ?? 'p1'
    if (u.pathname === '/api/properties') return json(properties)
    if (u.pathname === '/api/units') return json(UNITS[id] ?? [])
    if (u.pathname === '/api/meters') return json([{ id: 'm' }])
    if (u.pathname.startsWith('/api/unit-consumption/')) return json(report(id, Number(u.pathname.split('/')[3]?.slice(0, 4))))
    return json([])
  })
})
afterEach(() => {
  cleanup()
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})
const Current = () => <output aria-label="Objekt links">{useProperty().property?.name ?? ''}</output>
async function open() {
  const navigate = vi.fn()
  render(<UIProvider><PropertyProvider><PeriodProvider><Berichte units={UNITS.p1 ?? []} tenancies={[]} onNavigate={navigate} /><Current /></PeriodProvider></PropertyProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Verbrauch je Wohnung)' }))
  const region = within(await screen.findByRole('region', { name: 'Verbrauch je Wohnung' }))
  await region.findAllByRole('table', { name: /^Kaltwasser/ })
  return { navigate, region }
}

test('ein Objekt: Werte, Veränderung, Blatt mit denselben Zahlen und der Weg zur Seite „Zähler“', async () => {
  const { navigate, region } = await open()
  expect(calls.filter((c) => c.startsWith('/api/unit-consumption/'))).toHaveLength(1)
  expect(within(region.getByRole('table', { name: 'Kaltwasser' })).getAllByRole('row')[1]?.textContent?.replace(/\u00a0/g, ' ')).toBe('EG40 m³44 m³+10 %+4 m³')
  fireEvent.click(region.getByRole('button', { name: /Drucken$/ }))
  const sheet = await waitFor(() => document.querySelector('.list-print') ?? expect.fail('kein Blatt'))
  for (const text of ['40 m³', '44 m³', '+10 %']) expect(sheet.textContent?.replace(/\u00a0/g, ' ')).toContain(text)
  fireEvent.click(region.getByRole('button', { name: 'Bearbeiten in „Zähler“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('zaehler'))
})

test('alle Objekte im gewählten Jahr, nur Kaltwasser: je Objekt ein Abschnitt, „Bearbeiten“ wechselt das Objekt', async () => {
  properties = [house('p1', 'Lindenweg'), house('p2', 'Hafen')]
  sessionStorage.setItem('mietfuchs.berichte.filter', JSON.stringify({ v: 1, properties: { kind: 'all' }, time: { kind: 'year', year: YEAR - 2 }, filters: ['meter:kaltwasser'] }))
  const { navigate, region } = await open()
  expect(calls.filter((c) => c.startsWith('/api/unit-consumption/')).sort()).toEqual([`/api/unit-consumption/${YEAR - 2}-01?property=p1`, `/api/unit-consumption/${YEAR - 2}-01?property=p2`])
  expect(region.queryByRole('table', { name: /^Warmwasser/ })).toBeNull()
  fireEvent.click(within(region.getByRole('region', { name: 'Hafen' })).getByRole('button', { name: 'Bearbeiten: Hafen, Zähler' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('zaehler'))
  expect(screen.getByLabelText('Objekt links').textContent).toBe('Hafen')
})
