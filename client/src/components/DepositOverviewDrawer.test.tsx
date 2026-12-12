// @vitest-environment jsdom
// Übersicht der Kautionen (#886): der Knopf unter den Mietverhältnissen, das Seitenfenster mit Zu- und Abflüssen, Stand
// und Summe je Objekt, „alle Objekte“ nur ab zwei Objekten; dieselben Zahlen wie das Seitenfenster „Kaution“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import { DepositOverviewEntry } from './DepositOverviewDrawer'
import DepositDrawer from './DepositDrawer'
import type { DepositEntry, Property, Tenancy, Unit } from '../types'

const property = (id: string, name: string, extra: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...extra })
const unit = (id: string, propertyId: string): Unit => ({ id, propertyId, name: `Whg ${id}`, areaM2: 50, participates: true })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})
const entry = (id: string, tenancyId: string, date: string, kind: DepositEntry['kind'], amountCents: number, extra: Partial<DepositEntry> = {}): DepositEntry =>
  ({ id, tenancyId, date, kind, amountCents, ...extra })

let properties: Property[]
const UNITS: Record<string, Unit[]> = { p1: [unit('A', 'p1'), unit('B', 'p1')], p2: [unit('C', 'p2')], p3: [unit('D', 'p3')] }
const TENANCIES: Record<string, Tenancy[]> = {
  p1: [
    tenancy('jetzt', 'A', '2025-01-01', null, { depositCents: 240000, depositForm: 'account' }),
    tenancy('weg', 'B', '2018-01-01', '2026-10-31', { depositCents: 150000 }),
  ],
  p2: [tenancy('c', 'C', '2020-01-01', null, { depositCents: 90000 })],
  p3: [tenancy('ohne', 'D', '2020-01-01', null)],
}
const ENTRIES: Record<string, DepositEntry[]> = {
  p1: [
    entry('1', 'jetzt', '2025-01-05', 'received', 160000, { note: 'erste Rate' }),
    entry('2', 'jetzt', '2025-12-31', 'interest', 120),
    entry('3', 'jetzt', '2026-03-01', 'applied', 5000, { purpose: 'rent' }),
    entry('4', 'weg', '2018-01-02', 'received', 150000),
  ],
  p2: [entry('5', 'c', '2020-01-02', 'received', 90000)],
  p3: [],
}

beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path, query = ''] = String(url).split('?')
    const id = new URLSearchParams(query).get('property') ?? ''
    if (path === '/api/properties') return json(properties)
    if (id === 'kaputt') return new Response(JSON.stringify({ error: 'Objekt nicht lesbar.' }), { status: 500, headers: { 'content-type': 'application/json' } })
    if (path === '/api/units') return json(UNITS[id] ?? [])
    if (path === '/api/tenancies') return json(TENANCIES[id] ?? [])
    if (path === '/api/deposit-entries') return json(ENTRIES[id] ?? [])
    return json({})
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const renderEntry = () => render(<UIProvider><PropertyProvider><DepositOverviewEntry /></PropertyProvider></UIProvider>)
const text = (el: Element) => (el.textContent ?? '').replace(/ /g, ' ')
const cell = (row: Element, label: string) => text(row.querySelector(`td[data-label="${label}"]`) ?? row)

test('ein Objekt: je Mietverhältnis Zu- und Abflüsse und Stand, ausgezogen mit Geld vorn und benannt, Summe, Buchungen aufklappbar', async () => {
  renderEntry()
  expect(screen.queryByRole('button', { name: /aller Objekte/ })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Kautionen ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Kautionen' })
  const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Eins' })
  const rows = within(table).getAllByRole('row')
  const body = rows.filter((r) => r.closest('tbody'))
  expect(text(body[0]!)).toContain('Mieter weg')
  expect(text(body[0]!)).toContain('ausgezogen am 31.10.2026, Kaution noch nicht abgerechnet')
  expect(within(body[0]! as HTMLElement).getByText('abrechnen').className).toBe('badge amber')
  expect(within(body[1]! as HTMLElement).queryByText('abrechnen')).toBeNull()
  expect(cell(body[0]!, 'Stand')).toBe('1.500,00 €')
  const now = body[1]!
  expect(text(now)).toContain('Mieter jetzt')
  expect(text(now)).toContain('Whg A')
  expect(cell(now, 'Vereinbart')).toContain('2.400,00 €')
  expect(cell(now, 'Vereinbart')).toContain('Kautionskonto oder Sparbuch auf Ihren Namen')
  expect(cell(now, 'Eingegangen')).toBe('1.600,00 €')
  expect(cell(now, 'Zinsen')).toBe('1,20 €')
  expect(cell(now, 'Verrechnet oder ausgezahlt')).toBe('-50,00 €')
  expect(cell(now, 'Stand')).toBe('1.551,20 €')
  expect(text(now)).toContain('noch nicht eingegangen: 800,00 €')
  // Summe je Objekt im Tabellenfuß
  const foot = rows.find((r) => r.closest('tfoot'))!
  expect(cell(foot, 'Eingegangen')).toBe('3.100,00 €')
  expect(cell(foot, 'Stand')).toBe('3.051,20 €')
  expect(text(drawer)).toContain('Davon bei 1 ausgezogenen Mieter noch nicht abgerechnet: 1.500,00 €')
  // Buchungen
  const toggle = within(now).getByRole('button', { name: 'Buchungen (3)' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  const list = within(drawer).getByRole('table', { name: 'Kautionsbuchungen von Mieter jetzt' })
  expect(within(list).getAllByRole('row').slice(1).map(text)).toEqual([
    expect.stringContaining('Eingang'), expect.stringContaining('Ertrag (Zinsen)'), expect.stringContaining('Verrechnung (Mietrückstand)'),
  ])
  expect(text(list)).toContain('erste Rate')
})

test('alle Objekte ab zwei, ohne archivierte; ein Objekt ohne Kaution mit Leerzustand, eines mit Fehler', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei'), property('p3', 'Haus Drei'), property('kaputt', 'Haus Kaputt'), property('alt', 'Haus Alt', { archivedOn: '2025-01-01' })]
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Kautionen aller Objekte ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Kautionen' })
  await within(drawer).findByRole('table', { name: 'Kautionen, Haus Zwei' })
  expect(within(drawer).getByRole('heading', { name: 'Haus Eins' })).toBeTruthy()
  expect(within(drawer).queryByRole('heading', { name: 'Haus Alt' })).toBeNull()
  expect(text(within(drawer).getByRole('region', { name: 'Haus Drei' }))).toContain('Keine Kaution erfasst.')
  expect(text(within(drawer).getByRole('region', { name: 'Haus Kaputt' }))).toContain('Objekt nicht lesbar.')
})

test('dieselben Zahlen wie das Seitenfenster „Kaution“ des Mietverhältnisses', async () => {
  const t = TENANCIES.p1![0]!
  const own = ENTRIES.p1!.filter((e) => e.tenancyId === t.id)
  render(<UIProvider><DepositDrawer tenancy={t} entries={own} onChanged={() => {}} onClose={() => {}} /></UIProvider>)
  const single = await screen.findByRole('dialog', { name: `Kaution von ${t.tenantName}` })
  const sentence = text(single)
  const overviewRow = async () => {
    renderEntry()
    fireEvent.click(await screen.findByRole('button', { name: 'Kautionen ansehen' }))
    const drawer = await screen.findByRole('dialog', { name: 'Kautionen' })
    const table = await within(drawer).findByRole('table', { name: 'Kautionen, Haus Eins' })
    return within(table).getAllByRole('row').find((r) => text(r).includes(t.tenantName))!
  }
  const row = await overviewRow()
  expect(sentence).toContain(`eingegangen ${cell(row, 'Eingegangen')}`)
  expect(sentence).toContain(`Erträge ${cell(row, 'Zinsen')}`)
  expect(sentence).toContain(`verrechnet ${cell(row, 'Verrechnet oder ausgezahlt').replace('-', '')}`)
  expect(sentence).toContain(`bei Ihnen liegen ${cell(row, 'Stand')}`)
})
