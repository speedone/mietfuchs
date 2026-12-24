// @vitest-environment jsdom
// „Rendite und Geldfluss“ (#1148): aus der Kachel geöffnet, je Jahr eine Zeile, „Kaufpreis eintragen“ führt zum Abschnitt „Kauf“,
// Blatt und Datei aus der Seite.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
import { renderReport } from '../testing/reportPage'
import type { Property, Settings, Tenancy, Unit } from '../types'
import PropertyReturnReport from './PropertyReturnReport'
import { noLines } from '../../../shared/cashFlow.ts'
import type { PropertyReturn } from '../../../shared/propertyReturn.ts'

const TITLE = 'Rendite und Geldfluss'
const property: Property = { id: 'p1', name: 'Haus Eins', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const units: Unit[] = [{ id: 'eg', propertyId: 'p1', name: 'EG', areaM2: 90, participates: true }]
const tenancies = [{ id: 't1', unitId: 'eg' }] as Tenancy[]
const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
let properties: Property[]
let answers: Record<string, PropertyReturn['years']>
let cashOf: Record<string, PropertyReturn['cash']>
let saved: string[]
beforeEach(() => {
  properties = [property]
  answers = { p1: [{ year: 2025, rentCents: 2_640_000, priceCents: 40_000_000 }] }
  cashOf = {}
  saved = []
  sessionStorage.clear()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path = '', query] = String(url).split('?')
    const id = new URLSearchParams(query).get('property') ?? ''
    if (path === '/api/properties') return json(properties)
    if (path === '/api/property-return') return json({ propertyId: id, propertyName: '', years: answers[id] ?? [], cash: cashOf[id] ?? [] })
    if (path === '/api/units') return json(id === 'p1' ? units : [])
    if (path === '/api/tenancies') return json(id === 'p1' ? tenancies : [])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-list')
})
async function open(navigate: Parameters<typeof Berichte>[0]['onNavigate'] = vi.fn()) {
  render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={units} tenancies={tenancies} onNavigate={navigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.click(await screen.findByRole('button', { name: `Ansehen (${TITLE})` }))
  return screen.findByRole('region', { name: TITLE })
}

test('26.400 € und 400.000 € ergeben 6,60 %, mit Formel; Blatt und Datei aus der Seite', async () => {
  const report = await open()
  const table = await within(report).findByRole('table', { name: `${TITLE}: Haus Eins` })
  expect(plain(within(table).getAllByRole('row')[1]?.textContent)).toBe('202526.400,00 €400.000,00 €6,60 %--')
  expect(plain(report.textContent)).toContain('= vereinbarte Kaltmiete des Kalenderjahres ÷ Kaufpreis × 100')
  expect(within(report).getByRole('button', { name: 'Kaufpreis bearbeiten' })).toBeTruthy()
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(plain(document.querySelector('.list-print')?.textContent)).toContain('6,60 %'))
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved).toEqual(['rendite-und-geldfluss-Haus-Eins.csv'])
})

test('ohne Kaufpreis ein Strich; „Kaufpreis eintragen“ öffnet „Objekt bearbeiten“ beim Kauf, auch im anderen Objekt', async () => {
  properties = [property, { ...property, id: 'p2', name: 'Haus Zwei' }]
  answers.p2 = [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap: 'price' }]
  const navigate = vi.fn()
  const report = await open(navigate)
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  const table = await within(report).findByRole('table', { name: `${TITLE}: Haus Zwei` })
  expect(plain(within(table).getAllByRole('row')[1]?.textContent)).toBe('202510.000,00 €---Kaufpreis fehlt.')
  fireEvent.click(within(report).getByRole('button', { name: 'Kaufpreis eintragen: Haus Zwei' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:objekt', { kind: 'property', part: 'purchase' }))
})

test('ohne Gruppierung: jedes Objekt ohne Kaufpreis hat seinen Weg zum Eintragen, beim fehlenden Feld', async () => {
  properties = [property, { ...property, id: 'p2', name: 'Haus Zwei' }]
  answers.p2 = [{ year: 2025, rentCents: 1_000_000, priceCents: null, gap: 'rentedPrice' }]
  const navigate = vi.fn()
  const report = await open(navigate)
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  fireEvent.change(within(report).getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: 'none' } })
  fireEvent.click(await within(report).findByRole('button', { name: 'Kaufpreis des vermieteten Teils eintragen: Haus Zwei' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:objekt', { kind: 'property', part: 'purchaseRented' }))
})

test('Geldfluss: vermutliche Finanzierung mit Betrag, „Ansehen“ öffnet die Position in Objekt und Zeitraum', async () => {
  const entry = { costItemId: 'k1', description: 'Darlehenszinsen Bank', period: '2025-01', cents: 900_000 }
  cashOf.p1 = [{ year: 2025, ok: true, lines: { ...noLines(), rent: 2_640_000, taxCosts: 1_260_000, financing: -900_000 }, financing: [entry], undated: [{ ...entry, costItemId: 'k2', description: 'Reparatur' }] }]
  const navigate = vi.fn()
  const report = await open(navigate)
  const flow = await within(report).findByRole('table', { name: 'Geldfluss vor Finanzierung, vor Einkommensteuer: Haus Eins, 2025' })
  expect(plain(within(flow).getAllByRole('row').at(-1)?.textContent)).toBe('Geldfluss vor Finanzierung22.800,00 €')
  const list = within(report).getByRole('table', { name: 'Vermutlich Finanzierung' })
  expect(plain(list.textContent)).toContain('Darlehenszinsen Bank')
  fireEvent.click(within(list).getByRole('button', { name: 'Position öffnen: Darlehenszinsen Bank' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('kosten', { kind: 'costItem', id: 'k1' }))
  expect(within(report).getByText(/^Kosten ohne Zahlungsdatum \(1\)$/)).toBeTruthy()
})

test('Geldfluss nach Raten: „Zuordnen“ speichert und lädt neu, ein fehlender Jahreswert führt zum Darlehen', async () => {
  const entry = { costItemId: 'k1', description: 'Darlehenszinsen Bank', period: '2025-01', cents: 900_000 }
  const flow = { loanId: 'l1', label: 'Bank', source: 'bank' as const, interestCents: null, principalCents: null, extraCents: 0, restCents: 0 }
  cashOf.p1 = [{ year: 2025, ok: true, lines: { ...noLines(), rent: 2_640_000, taxCosts: 1_260_000, financing: -900_000 }, financing: [entry], undated: [], loans: [flow] }]
  const item = { id: 'k1', propertyId: 'p1', period: '2025-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen Bank', key: 'area', amountCents: 900_000 }
  const loan = { id: 'l1', label: 'Bank', files: [], years: [], terms: [], splits: [], repayments: [] }
  const before = globalThis.fetch
  const sent: { url: string; body: unknown }[] = []
  let reports = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/property-return')) reports += 1
    if (init?.method === 'PUT') sent.push({ url, body: JSON.parse(String(init.body)) })
    const answer = url.startsWith('/api/costItems') ? [item] : url.startsWith('/api/loans') ? [loan] : null
    return answer ? new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }) : before(url, init)
  })
  const navigate = vi.fn()
  const report = await open(navigate)
  expect(await within(report).findByRole('table', { name: 'Geldfluss nach Raten, vor Einkommensteuer: Haus Eins, 2025' })).toBeTruthy()
  const seen = reports
  fireEvent.click(within(report).getByRole('button', { name: 'Zuordnen: Darlehenszinsen Bank' }))
  const drawer = await screen.findByRole('dialog', { name: 'Zur Finanzierung zuordnen' })
  const kind = await within(drawer).findByLabelText(/^Diese Position ist/) as HTMLSelectElement
  expect(kind.value).toBe('')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await within(drawer).findAllByText('Wählen Sie, was diese Position ist.')
  expect(sent).toEqual([])
  fireEvent.change(kind, { target: { value: 'interest' } })
  fireEvent.change(within(drawer).getByLabelText(/^Darlehen/), { target: { value: 'l1' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toEqual([{ url: '/api/costItems/k1/financing?property=p1', body: { decision: 'interest', loanId: 'l1', ifUnchanged: {} } }]))
  await waitFor(() => expect(reports).toBeGreaterThan(seen))
  fireEvent.click(await within(report).findByRole('button', { name: 'Jahreswerte eintragen: Bank 2025' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:objekt', { kind: 'loan', id: 'l1', year: 2025 }))
})

test('das Blatt nennt auf Wunsch den Vermieter (#1223), im Programmfenster geht es auch als PDF (#1195)', async () => {
  properties = [{ ...property, landlordName: 'Erika Muster' }]
  const ready = async () => {
    renderReport(PropertyReturnReport, { settings: { landlordName: '', landlordAddress: '', printLandlord: true } as Settings })
    const button = await screen.findByRole('button', { name: 'Drucken' }) as HTMLButtonElement
    await waitFor(() => expect(button.disabled).toBe(false))
    return button
  }
  fireEvent.click(await ready())
  await waitFor(() => expect(plain(document.querySelector('.list-print')?.textContent).replaceAll('\u200b', '')).toContain('VermieterErika Muster'))
  cleanup()
  vi.stubGlobal('mietfuchsDesktop', { print: async () => {}, pdf: { begin: vi.fn(), write: vi.fn(), end: vi.fn(async () => {}) } })
  await ready()
  expect(screen.getByRole('button', { name: 'Als PDF speichern …' })).toBeTruthy()
})

test('Jahre ohne Bankwert schätzen: ohne Häkchen ein Strich, mit ihm die Schätzung; die Wahl bleibt in der Sitzung, das Blatt nennt sie', async () => {
  const flow = { loanId: 'l1', label: 'Bank', source: 'bank' as const, interestCents: null, principalCents: null, extraCents: 0, restCents: null, estimate: { until: null, interestCents: 1_093_684, principalCents: 646_316, restCents: 0 } }
  cashOf.p1 = [{ year: 2025, ok: true, lines: { ...noLines(), rent: 2_640_000 }, financing: [], undated: [], loans: [flow] }]
  const report = await open()
  const box = await within(report).findByRole('checkbox', { name: 'Darlehen: Jahre ohne Bankwert schätzen' }) as HTMLInputElement
  const table = () => plain(within(report).getByRole('table', { name: /^Geldfluss nach Raten/ }).textContent)
  expect([box.checked, table().includes('Schätzung')]).toEqual([false, false])
  expect(within(report).getByText(/^Ausgeschaltet: Es zählen nur Werte der Bank/)).toBeTruthy()
  fireEvent.click(box)
  await waitFor(() => expect(table()).toContain('10.936,84 €Schätzung'))
  expect(sessionStorage.getItem('mietfuchs.berichte.schaetzung')).toBe('1')
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(plain(document.querySelector('.list-print')?.textContent)).toContain('geschätzt, wo es geht'))
})
