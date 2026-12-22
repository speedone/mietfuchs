// @vitest-environment jsdom
// Bericht „Betriebskosten je m² im Verlauf“ (#1101): aus der Kachel der Seite „Berichte“ geöffnet, lädt das Fenster die
// Zahlen des Servers je gewähltem Objekt, zeigt Diagramm und Tabellen mit den Gründen, druckt ein Blatt und speichert die CSV.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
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
let saved: { name: string; blob: Blob }[] = []
let properties: Property[] = []
// Objekte, deren Antwort scheitert
let broken: string[] = []
let report: CostPerAreaReport = REPORT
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
    const id = u.searchParams.get('property') ?? ''
    if (u.pathname === '/api/cost-per-area' && broken.includes(id)) return new Response(JSON.stringify({ error: 'Der Einzug fehlt.' }), { status: 400, headers: { 'content-type': 'application/json' } })
    if (u.pathname === '/api/cost-per-area') return json(report)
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
  const tile = (await screen.findByRole('heading', { name: 'Betriebskosten je m² im Verlauf', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: /^Ansehen/ }))
  return screen.findByRole('region', { name: 'Betriebskosten je m² im Verlauf' })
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

const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ').replace(/\u00ad/g, '')
async function printed(drawer: HTMLElement): Promise<string> {
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  return plain((await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))).textContent)
}

test('Drucken hängt das Blatt an body, die CSV entsteht in der Seite', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Abrechnungszeitraum/ })
  const sheet = await printed(drawer)
  expect(sheet).toContain('Lindenweg · Kosten je Zeitraum · 2024 bis 2025')
  expect(sheet).toContain('Betriebskosten je Kostenart')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('betriebskosten-je-m2-Lindenweg.csv')
  expect((await saved[0]?.blob.text())?.split('\r\n')[0]).not.toContain('Objekt')
  // Ein Haus mit wenigen Einheiten: kein Filter, keine Objekte, keine Gruppen
  expect(within(drawer).queryByRole('button', { name: /^Filter/ })).toBeNull()
  expect(within(drawer).queryByLabelText('Gruppieren nach')).toBeNull()
})

test('alle Objekte: je Abrechnungsjahr zusammen, je Objekt darunter; ein gescheitertes ist mit Grund genannt, auch auf dem Blatt und im Dateinamen', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafen' }, { ...PROPERTY, id: 'p3', name: 'Turm' }]
  broken = ['p3']
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Abrechnungszeitraum/ })
  fireEvent.change(within(drawer).getByLabelText('Objekte'), { target: { value: 'all' } })
  const years = await within(drawer).findByRole('table', { name: /je Abrechnungsjahr/ })
  // 2 mal 660 € durch 2 mal 150 m²
  expect(plain(within(years).getAllByRole('row').find((r) => plain(r.textContent).startsWith('2025'))?.textContent)).toContain('300 m²1.320,00 €4,40 €/m²')
  expect(within(drawer).getByRole('table', { name: 'Betriebskosten je m² je Objekt' })).toBeTruthy()
  expect(within(drawer).getByRole('region', { name: 'Hafen' })).toBeTruthy()
  expect(plain(drawer.textContent)).toContain('Der Einzug fehlt.')
  expect(await printed(drawer)).toMatch(/Nicht geladen.*Turm/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('betriebskosten-je-m2-Alle-Objekte-unvollständig.csv')
  const lines = (await saved[0]?.blob.text() ?? '').trim().split('\r\n')
  expect(lines[0]?.endsWith(';Objekt')).toBe(true)
  expect(new Set(lines.slice(1).map((l) => l.split(';').at(-1)))).toEqual(new Set(['Lindenweg', 'Hafen']))
})

test('ohne Zeitraum mit Kosten ein Satz statt Tabelle, kein Drucken und keine CSV; Schließen fragt nicht', async () => {
  report = { propertyName: 'Lindenweg', periods: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/noch keinen Abrechnungszeitraum mit Kosten/)).toBeTruthy()
  expect(within(drawer).queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Als CSV exportieren' })).toBeNull()
  const close = within(drawer).getByRole('button', { name: '← Alle Berichte' })
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Betriebskosten je m² im Verlauf' })).toBeNull())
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
  expect(await printed(drawer)).toContain('Die Kostenarten ergeben 10,00 € weniger')
})
