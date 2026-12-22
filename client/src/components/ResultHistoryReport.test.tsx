// @vitest-environment jsdom
// Bericht „Ergebnisse der Abrechnungen über die Jahre“ (#1109): aus der Kachel unter „Was ergibt die Abrechnung?“
// geöffnet, lädt das Fenster die Zahlen des Servers für das gewählte Objekt, zeigt Diagramm, Summen je Zeitraum, den
// Hinweis nach § 560 Abs. 4 BGB und je Mieter das Ergebnis, druckt ein Blatt und speichert die CSV. Die Kachel der offenen
// Posten („Nachzahlungen und Guthaben aus Abrechnungen“) bleibt daneben.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
import type { ResultHistoryCell, ResultHistoryPeriod, ResultHistoryReport } from '../../../shared/resultHistory.ts'
import type { OverviewSums } from '../../../shared/tenantOverview.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 62.5, participates: true }]
const TENANCIES: Tenancy[] = [{ id: 't1', unitId: 'u1', tenantName: 'Becker', start: '2024-01-01', end: null, persons: 1, personHistory: [], prepayments: [], baseRents: [], prepaymentOverrides: {} }]

const sums = (balanceCents: number): OverviewSums => ({ count: 1, costsCents: 200000, prepaymentCents: 200000 + balanceCents, creditCents: Math.max(balanceCents, 0), backPaymentCents: Math.max(-balanceCents, 0), balanceCents })
const period = (year: number, balanceCents: number, more: Partial<ResultHistoryPeriod> = {}): ResultHistoryPeriod => ({
  key: `${year}-01`, label: String(year), from: `${year}-01-01`, to: `${year}-12-31`, state: { kind: 'sent', closedAt: `${year + 1}-02-01T09:00:00.000Z`, sentAt: `${year + 1}-02-03` },
  provisional: false, running: false, sums: { operating: sums(balanceCents), heating: { ...sums(0), count: 0 }, total: sums(balanceCents) }, coverageTenths: Math.round(((200000 + balanceCents) * 1000) / 200000), problems: [], deviation: null, ...more,
})
const cell = (balanceCents: number, more: Partial<ResultHistoryCell> = {}): ResultHistoryCell => ({
  entries: [], unsettled: null, operatingCents: balanceCents, heatingCents: null, balanceCents, costsCents: 100000, prepaymentCents: 100000 + balanceCents,
  monthlyPrepaymentCents: 10000, monthlySource: 'letter', aboveMonthly: balanceCents < -10000, ...more,
})
const REPORT: ResultHistoryReport = {
  propertyId: 'p1', propertyName: 'Lindenweg', today: '2026-03-10',
  periods: [period(2023, -24000), period(2024, -30000), period(2025, 5000, { state: { kind: 'draft' }, provisional: true })],
  tenants: [
    { tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', notice: { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'law', todaysSchedule: false }, cells: [cell(-24000), cell(-30000, { operatingCents: -32000, heatingCents: 2000 }), cell(5000)] },
    { tenancyId: 't2', tenantName: 'Pauschal', unitName: 'DG', notice: null, cells: [null, cell(0, { balanceCents: null, operatingCents: null, unsettled: { reasonCode: 'Pauschale', reason: 'Betriebskostenpauschale' } }), null] },
  ],
}

let calls: string[] = []
let saved: { name: string; blob: Blob }[] = []
let properties: Property[] = []
let broken: string[] = []
let report: ResultHistoryReport = REPORT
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
    if (u.pathname === '/api/result-history' && broken.includes(u.searchParams.get('property') ?? '')) return new Response(JSON.stringify({ error: 'Der Einzug fehlt.' }), { status: 400, headers: { 'content-type': 'application/json' } })
    if (u.pathname === '/api/result-history') return json(report)
    if (u.pathname === '/api/units') return json(UNITS)
    if (u.pathname === '/api/tenancies') return json(TENANCIES)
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

const TITLE = 'Ergebnisse der Abrechnungen über die Jahre'
async function open() {
  render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} /></UIProvider></PropertyProvider></PeriodProvider>)
  const section = (await screen.findByRole('heading', { name: 'Was ergibt die Abrechnung?' })).closest('section') ?? expect.fail('Abschnitt fehlt')
  const tile = within(section as HTMLElement).getByRole('heading', { name: TITLE, level: 3 }).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: /^Ansehen/ }))
  return screen.findByRole('region', { name: TITLE })
}

const text = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u00ad/g, '')

test('beide Kacheln: offene Posten im Mietkonto und die Ergebnisse über die Jahre', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} /></UIProvider></PropertyProvider></PeriodProvider>)
  // Die offenen Posten stehen im Mietkonto; seit #1128 in der Liste „Zahlen in den Arbeitsseiten“
  expect(await screen.findByRole('button', { name: /\(Nachzahlungen und Guthaben aus Abrechnungen\)$/ })).toBeTruthy()
  expect(screen.getByRole('heading', { name: TITLE, level: 3 })).toBeTruthy()
})

test('Fenster: Diagramm mit der Tabelle je Zeitraum, Hinweis nach § 560 Abs. 4, je Mieter das Ergebnis in Worten', async () => {
  const drawer = await open()
  const periods = await within(drawer).findByRole('table', { name: /Summe je Zeitraum/ })
  expect(calls.some((c) => c.startsWith('/api/result-history?property=p1'))).toBe(true)
  expect(within(drawer).getByRole('img', { name: /^Nachzahlungen und Guthaben je Zeitraum/ })).toBeTruthy()
  // Das Diagramm nimmt die Tabelle je Zeitraum, dazu die Tabelle je Mieter: zwei, keine dritte
  expect(within(drawer).getAllByRole('table')).toHaveLength(2)
  const rows = within(periods).getAllByRole('row')
  expect(text(rows[1] ?? periods)).toContain('versendet')
  expect(text(rows[1] ?? periods)).toContain('88,0 %')
  expect(text(rows[3] ?? periods)).toContain('vorläufig')
  expect(text(drawer)).toContain('in 2 abgeschlossenen Abrechnungen in Folge (2023, 2024)')
  const tenants = within(drawer).getByRole('table', { name: /Ergebnis je Mieter/ })
  const becker = within(tenants).getAllByRole('row')[1] ?? expect.fail('Zeile fehlt')
  const cells = within(becker).getAllByRole('cell')
  expect(cells.map((c) => c.getAttribute('data-label'))).toEqual(['2023', '2024', '2025'])
  expect(text(cells[1] ?? becker)).toContain('Nachzahlung 300,00 €')
  expect(text(cells[1] ?? becker)).toContain('Heizkosten: Guthaben 20,00 €')
  expect(cells[1]?.className).toContain('result-history-above')
  const pauschal = within(tenants).getAllByRole('row')[2] ?? expect.fail('Zeile fehlt')
  expect(within(pauschal).getAllByRole('cell').map(text)).toEqual(['-', 'Pauschale', '-'])
})

async function printed(drawer: HTMLElement): Promise<string> {
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  return text(await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt')))
}

test('Drucken hängt das Blatt an body, die CSV entsteht in der Seite', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Summe je Zeitraum/ })
  const sheet = await printed(drawer)
  expect(sheet).toContain('Lindenweg · Ergebnis je Mieter')
  expect(sheet).toContain('§ 560 Abs. 4 BGB')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('ergebnisse-ueber-die-jahre-Lindenweg.csv')
  expect((await saved[0]?.blob.text())?.split('\r\n')[0]).not.toContain('Objekt')
})

test('alle Objekte: Summe je Abrechnungsjahr und je Objekt, je Objekt die Mieter; ein gescheitertes ist mit Grund genannt', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafen' }, { ...PROPERTY, id: 'p3', name: 'Turm' }]
  broken = ['p3']
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Summe je Zeitraum/ })
  fireEvent.change(within(drawer).getByLabelText('Objekte'), { target: { value: 'all' } })
  const years = await within(drawer).findByRole('table', { name: /Summe je Abrechnungsjahr/ })
  expect(text(within(years).getAllByRole('row')[1] ?? years)).toContain('Nachzahlung 480,00 €')
  expect(within(within(drawer).getByRole('region', { name: 'Hafen' })).getByRole('table', { name: 'Hafen: Ergebnis je Mieter' })).toBeTruthy()
  expect(text(within(drawer).getByRole('table', { name: /Summe je Objekt/ }))).toContain('Summe über 2 Objekte')
  expect(text(drawer)).toContain('Der Einzug fehlt.')
  expect(await printed(drawer)).toMatch(/Nicht geladen.*Turm/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('ergebnisse-ueber-die-jahre-Alle-Objekte-unvollständig.csv')
})

test('ohne Zeitraum ein Satz statt Tabelle, kein Drucken und keine CSV', async () => {
  report = { ...REPORT, periods: [], tenants: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/noch keine Abrechnung mit Kosten/)).toBeTruthy()
  expect(within(drawer).queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Als CSV exportieren' })).toBeNull()
})
