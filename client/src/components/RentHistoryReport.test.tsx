// @vitest-environment jsdom
// Bericht „Miete im Verlauf“ (#1107): aus der Kachel unter „Wo ist Luft bei der Miete?“ geöffnet, lädt das Fenster die
// Zahlen des Servers für das gewählte Objekt, zeigt Diagramm und Tabelle (Lücke mit Strich, Abstand), druckt ein Blatt und speichert
// die CSV.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
import type { RentHistoryReport } from '../../../shared/rentHistory.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 62.5, participates: true }]
const TENANCIES: Tenancy[] = [{ id: 't1', unitId: 'u1', tenantName: 'Becker', start: '2024-01-01', end: null, persons: 1, personHistory: [], prepayments: [], baseRents: [], prepaymentOverrides: {} }]
const REPORT: RentHistoryReport = {
  propertyId: 'p1', propertyName: 'Lindenweg', today: '2026-12-21', archivedOn: null, notResidential: 0,
  columns: [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-12-21', today: true }],
  units: [
    {
      unitId: 'u1', unitName: 'EG', room: false, areaM2: 62.5, lastChange: { on: '2026-05-01', kind: 'comparison' },
      cells: [{ tenancyId: 't0', tenantName: 'Alt', rentCents: 55000, perM2Cents: 880, inclusive: false, withParking: false, garageLike: false, inSpread: true }, null, { tenancyId: 't1', tenantName: 'Becker', rentCents: 60000, perM2Cents: 960, inclusive: false, withParking: false, garageLike: false, inSpread: true }],
    },
    {
      unitId: 'u2', unitName: 'OG', room: false, areaM2: 80, lastChange: { on: '2024-03-15', kind: 'newTenancy' },
      cells: [{ tenancyId: 't2', tenantName: 'Aksoy', rentCents: 80000, perM2Cents: 1000, inclusive: false, withParking: false, garageLike: false, inSpread: true }, { tenancyId: 't2', tenantName: 'Aksoy', rentCents: 80000, perM2Cents: 1000, inclusive: false, withParking: false, garageLike: false, inSpread: true }, { tenancyId: 't2', tenantName: 'Aksoy', rentCents: 84000, perM2Cents: 1050, inclusive: false, withParking: false, garageLike: false, inSpread: true }],
    },
  ],
  spreads: [{ group: 'flats', cells: [{ minCents: 880, maxCents: 1000, spreadCents: 120, count: 2 }, null, { minCents: 960, maxCents: 1050, spreadCents: 90, count: 2 }] }],
}

let calls: string[] = []
let saved: { name: string; blob: Blob }[] = []
let properties: Property[] = []
let broken: string[] = []
let report: RentHistoryReport = REPORT
beforeEach(() => {
  calls = []
  saved = []
  broken = []
  properties = [PROPERTY]
  report = REPORT
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json(properties)
    if (u.pathname === '/api/rent-history' && broken.includes(u.searchParams.get('property') ?? '')) return new Response(JSON.stringify({ error: 'Der Einzug fehlt.' }), { status: 400, headers: { 'content-type': 'application/json' } })
    if (u.pathname === '/api/rent-history') return json(report)
    return json([])
  })
  let blob: Blob | null = null
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { blob = b as Blob; return 'blob:x' })
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { if (blob) saved.push({ name: this.download, blob }) })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  sessionStorage.clear()
  localStorage.clear()
})

async function open() {
  render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} /></UIProvider></PropertyProvider></PeriodProvider>)
  const section = (await screen.findByRole('heading', { name: 'Wo ist Luft bei der Miete?' })).closest('section') ?? expect.fail('Abschnitt fehlt')
  const tile = within(section as HTMLElement).getByRole('heading', { name: 'Miete im Verlauf', level: 3 }).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: /^Ansehen/ }))
  return screen.findByRole('region', { name: 'Miete im Verlauf' })
}

const text = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u00ad/g, '')

test('Kachel unter „Wo ist Luft bei der Miete?“ öffnet das Fenster: Diagramm, eine Tabelle mit Lücke, Abstand, letzte Änderung', async () => {
  const drawer = await open()
  const table = await within(drawer).findByRole('table', { name: /je Wohnung/ })
  expect(calls.some((c) => c.startsWith('/api/rent-history?property=p1'))).toBe(true)
  expect(within(drawer).getByRole('img', { name: /^Kaltmiete je m²/ })).toBeTruthy()
  // Das Diagramm nimmt die Tabelle des Fensters, keine zweite
  expect(within(drawer).getAllByRole('table')).toHaveLength(1)
  const rows = within(table).getAllByRole('row')
  expect(rows.map((r) => text(r.querySelector('th') ?? r))).toEqual(['Wohnung', 'EG', 'OG', 'Abstand je m² (Wohnungen)'])
  const eg = rows[1] ?? expect.fail('Zeile EG fehlt')
  const cells = within(eg).getAllByRole('cell')
  expect(cells.map((c) => c.getAttribute('data-label'))).toEqual(['Fläche', '01.01.2025', '01.01.2026', 'heute', 'Letzte Änderung'])
  expect(text(cells[1] ?? eg)).toContain('550,00 €')
  expect(text(cells[1] ?? eg)).toContain('8,80 €/m²')
  expect(text(cells[2] ?? eg)).toBe('-')
  expect(text(cells[4] ?? eg)).toBe('Erhöhung nach § 558 BGB ab 01.05.2026')
  expect(text(rows[3] ?? eg)).toContain('0,90 €/m²9,60 bis 10,50 €/m²')
  expect(within(table).getAllByRole('columnheader').map(text)).toEqual(['Wohnung', 'Fläche', '2025', '2026', 'heute', 'Letzte Änderung'])
})

async function printed(drawer: HTMLElement): Promise<string> {
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  return text(await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt')))
}

test('Drucken hängt das Blatt an body, die CSV entsteht in der Seite', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Wohnung/ })
  const sheet = await printed(drawer)
  expect(sheet).toContain('Lindenweg · Kaltmiete je Wohnung')
  expect(sheet).toContain('9,60 bis 10,50 €/m²')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('miete-im-verlauf-Lindenweg.csv')
  expect((await saved[0]?.blob.text())?.split('\r\n')[0]).not.toContain('Objekt')
})

test('alle Objekte: Durchschnitt je Objekt, darunter die Wohnungen je Objekt; ein gescheitertes ist mit Grund genannt', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafen' }, { ...PROPERTY, id: 'p3', name: 'Turm' }]
  broken = ['p3']
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Wohnung/ })
  fireEvent.change(within(drawer).getByLabelText('Objekte'), { target: { value: 'all' } })
  const averages = await within(drawer).findByRole('table', { name: /Durchschnitt je Objekt/ })
  expect(within(averages).getAllByRole('rowheader').map(text)).toEqual(['Lindenweg', 'Hafen', 'Zusammen'])
  expect(within(within(drawer).getByRole('region', { name: 'Hafen' })).getByRole('table', { name: 'Hafen: Kaltmiete je Wohnung' })).toBeTruthy()
  expect(text(drawer)).toContain('Der Einzug fehlt.')
  expect(await printed(drawer)).toMatch(/Nicht geladen.*Turm/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('miete-im-verlauf-Alle-Objekte-unvollständig.csv')
})

test('ohne Miete ein Satz statt Tabelle, kein Drucken und keine CSV; Schließen fragt nicht', async () => {
  report = { ...REPORT, columns: [], units: [], spreads: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/noch keine Kaltmiete eingetragen/)).toBeTruthy()
  expect(within(drawer).queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Als CSV exportieren' })).toBeNull()
  const close = within(drawer).getByRole('button', { name: '← Alle Berichte' })
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Miete im Verlauf' })).toBeNull())
})
