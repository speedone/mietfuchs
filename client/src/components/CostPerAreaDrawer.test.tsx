// @vitest-environment jsdom
// Auswertung „Betriebskosten je m² im Verlauf“ (#1101): aus der Kachel der Seite „Auswertungen“ geöffnet, lädt das Fenster die
// Zahlen des Servers für das gewählte Objekt, zeigt Diagramm und Tabellen mit den Gründen, druckt ein Blatt und holt die CSV.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Auswertungen from '../pages/Auswertungen'
import type { CostPerAreaReport } from '../../../shared/costPerArea.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = []
const REPORT: CostPerAreaReport = {
  propertyName: 'Lindenweg',
  periods: [
    {
      key: '2024-01', label: '2024', from: '2024-01-01', to: '2024-12-31', months: 12, closed: true, running: false, areaM2: null, areaMissing: 'notFrozen', unitsWithoutArea: [], balanceCents: 0,
      categories: [{ category: 'Grundsteuer', group: 'operating', cents: 60000 }, { category: 'Heizung und Warmwasser', group: 'heating', cents: 90000 }],
      operatingCents: 60000, heatingCents: 90000, notAllocableCents: 0, totalCents: 150000, separateHeating: false,
    },
    {
      key: '2025-01', label: '2025', from: '2025-01-01', to: '2025-12-31', months: 12, closed: false, running: false, areaM2: 150, areaMissing: null, unitsWithoutArea: [], balanceCents: 0,
      categories: [{ category: 'Grundsteuer', group: 'operating', cents: 66000 }, { category: 'Heizung und Warmwasser', group: 'heating', cents: 99000 }],
      operatingCents: 66000, heatingCents: 99000, notAllocableCents: 0, totalCents: 165000, separateHeating: false,
    },
  ],
}

let calls: string[] = []
let report: CostPerAreaReport = REPORT
beforeEach(() => {
  calls = []
  report = REPORT
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json([PROPERTY])
    if (u.pathname === '/api/cost-per-area' && u.searchParams.get('format') === 'csv') {
      return new Response('\ufeffZeitraum', { status: 200, headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="betriebskosten-je-m2-Lindenweg.csv"' } })
    }
    if (u.pathname === '/api/cost-per-area') return json(report)
    return json([])
  })
  URL.createObjectURL = vi.fn(() => 'blob:x')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-cost-per-area')
})

async function open() {
  render(<PeriodProvider><PropertyProvider><UIProvider><Auswertungen units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} /></UIProvider></PropertyProvider></PeriodProvider>)
  const tile = (await screen.findByRole('heading', { name: 'Betriebskosten je m² im Verlauf', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: /^Ansehen/ }))
  return screen.findByRole('dialog', { name: 'Betriebskosten je m² im Verlauf' })
}

test('Kachel unter „Was kostet mein Haus?“ öffnet das Fenster: Zeiträume, je m², Heizung getrennt, Grund ohne Fläche', async () => {
  const drawer = await open()
  const tables = await within(drawer).findAllByRole('table')
  const overview = within(drawer).getByRole('table', { name: /je Abrechnungszeitraum/ })
  expect(calls.some((c) => c.startsWith('/api/cost-per-area?property=p1'))).toBe(true)
  const rows = within(overview).getAllByRole('row').map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u00ad/g, ''))
  expect(rows[0]).toContain('Heizung und Warmwasser')
  expect(rows.find((r) => r.startsWith('2025'))).toContain('4,40 €/m²')
  expect(rows.find((r) => r.startsWith('2025'))).toContain('+10,0 %')
  expect(rows.some((r) => r.includes('Fläche im Abschluss nicht gespeichert'))).toBe(true)
  // Integrationsdurchsicht 0.28 (C3): welche Fläche ein abgeschlossener Zeitraum nimmt, steht im Fenster
  expect(within(drawer).getByText(/abgeschlossener Zeitraum teilt durch die Fläche, die mit seinem Abschluss gespeichert wurde/)).toBeTruthy()
  // Diagramm nur mit Fläche: ein Balken für 2025, die Tabelle des Diagramms nennt ihn
  expect(tables.some((t) => (t.textContent ?? '').includes('Betriebskosten je m²'))).toBe(true)
  const categories = within(drawer).getByRole('table', { name: /je Kostenart/ })
  expect(within(categories).getAllByRole('row').map((r) => r.querySelector('th')?.textContent)).toEqual(['Kostenart', 'Grundsteuer'])
})

test('Drucken hängt das Blatt an body, CSV kommt vom Server', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Abrechnungszeitraum/ })
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  await waitFor(() => expect(document.body.classList.contains('print-cost-per-area')).toBe(true))
  const sheet = document.querySelector('.cost-per-area-print')
  expect(sheet?.textContent).toContain('Lindenweg')
  expect(sheet?.textContent).toContain('Betriebskosten je Kostenart')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(calls).toContain('/api/cost-per-area?format=csv&property=p1'))
})

test('ohne Zeitraum mit Kosten ein Satz statt Tabelle, Drucken und CSV gesperrt; Schließen fragt nicht', async () => {
  report = { propertyName: 'Lindenweg', periods: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/noch keinen Abrechnungszeitraum mit Kosten/)).toBeTruthy()
  expect((within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true)
  expect((within(drawer).getByRole('button', { name: 'Als CSV exportieren' }) as HTMLButtonElement).disabled).toBe(true)
  const close = within(drawer).getAllByRole('button', { name: 'Schließen' }).at(-1) ?? expect.fail('Schließen fehlt')
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Betriebskosten je m² im Verlauf' })).toBeNull())
})

test('Durchsicht #1101: Ausgleich zur Abrechnung und laufender Zeitraum stehen sichtbar im Fenster und im Blatt', async () => {
  const [first, second] = REPORT.periods
  if (!first || !second) return expect.fail('Zeiträume fehlen')
  report = {
    ...REPORT,
    periods: [first, {
      ...second, running: true, balanceCents: 1000, totalCents: second.totalCents + 1000,
      categories: [...second.categories, { category: 'Ausgleich zur Abrechnung', group: 'balance', cents: 1000 }],
    }],
  }
  const drawer = await open()
  const overview = await within(drawer).findByRole('table', { name: /je Abrechnungszeitraum/ })
  const text = (overview.textContent ?? '').replace(/\u00a0/g, ' ')
  expect(text).toContain('Die Kostenarten ergeben 10,00 € weniger als die Gesamtkosten der Abrechnung')
  expect(text).toContain('läuft noch')
  expect(text).not.toContain('+10,0 %')
  expect(within(drawer).getByText(/läuft noch: Es fehlen noch Kosten/)).toBeTruthy()
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  await waitFor(() => expect(document.querySelector('.cost-per-area-print')?.textContent?.replace(/\u00a0/g, ' ')).toContain('Die Kostenarten ergeben 10,00 € weniger'))
})
