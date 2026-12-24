// @vitest-environment jsdom
// Vermieter im Kopf gedruckter Blätter (#1223): Er richtet sich nach den Zeilen, die wirklich gedruckt werden.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Settings } from './types'
import type { TableSpec } from './tableView'
import { UIProvider } from './components/feedback'
import TableTools, { type ListInfo } from './components/TableTools'
import OccupancyReport from './components/OccupancyReport'
import WasteReportView from './components/WasteReport'
import YearPlan from './components/YearPlan'
import Stammdaten from './pages/Stammdaten'
import { PeriodProvider } from './period'
import { PropertyProvider } from './property'
import { propertiesOfSheet, SheetLandlordProvider, withLandlord } from './sheetLandlord'
import { renderReport } from './testing/reportPage'
import { useTableView } from './useTableView'
import type { Property, Unit } from './types'
import type { WasteReport } from '../../shared/wasteReport.ts'

const property = (id: string, over: Partial<Property> = {}): Property => ({ id, name: `Haus ${id}`, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...over })
const PROPERTIES = [property('a'), property('b', { landlordName: 'Max Beispiel', landlordAddress: 'Weg 2, 50667 Köln' }), property('alt', { landlordName: 'Früher', archivedOn: '2020-01-01' })]
const SETTINGS = { landlordName: 'Erika Muster', iban: '', paymentDeadlineDays: 30, landlordAddress: 'Hauptstr. 1, 10115 Berlin', printLandlord: true } as Settings

type Row = { id: string; house: string | null }
const spec: TableSpec<Row> = {
  key: (r) => r.id, text: (r) => r.id,
  columns: [{ id: 'id', label: 'Wohnung', value: (r) => r.id }],
  filters: ['a', 'b'].map((h) => ({ id: h, label: `Haus ${h}`, group: 'Objekt', test: (r) => r.house === h })),
}
function Demo({ rows, list }: { rows: Row[]; list: ListInfo<Row> }) {
  const view = useTableView({ id: 'demo', rows, spec })
  return <TableTools view={view} noun={{ one: 'Wohnung', many: 'Wohnungen', none: 'Keine Wohnung' }} searchIn="Wohnung" list={list} />
}
const ROWS: Row[] = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, house: i % 2 ? 'b' : 'a' }))
const ALL: ListInfo<Row> = { title: 'Wohnungen', place: 'Alle Objekte', propertyOf: (r) => r.house }

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(PROPERTIES), { status: 200, headers: { 'content-type': 'application/json' } }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
  sessionStorage.clear()
  document.body.className = ''
})
async function printed(list: ListInfo<Row>, { rows = ROWS, settings = SETTINGS, filter }: { rows?: Row[]; settings?: Settings; filter?: RegExp } = {}): Promise<Record<string, string>> {
  render(<PropertyProvider><UIProvider><SheetLandlordProvider settings={settings}><Demo rows={rows} list={list} /></SheetLandlordProvider></UIProvider></PropertyProvider>)
  await screen.findByRole('button', { name: 'Liste drucken' })
  await new Promise((r) => setTimeout(r, 20))
  if (filter) {
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
    fireEvent.click(screen.getByRole('button', { name: filter }))
  }
  fireEvent.click(screen.getByRole('button', { name: 'Liste drucken' }))
  return Object.fromEntries([...document.querySelectorAll('.list-print dl > div')].map((d) => [d.querySelector('dt')?.textContent ?? '', (d.querySelector('dd')?.textContent ?? '').replaceAll('\u200b', '')]))
}

test('Liste über alle Objekte: beide Namen ohne Anschrift; auf ein Haus eingegrenzt nur dessen Vermieter', async () => {
  const both = await printed(ALL)
  expect(both.Vermieter).toBe('Erika Muster und Max Beispiel')
  expect(Object.keys(both).slice(0, 2)).toEqual(['Objekt', 'Vermieter'])
  cleanup()
  expect((await printed(ALL, { filter: /^Haus b \(/ })).Vermieter).toBe('Max Beispiel · Weg 2, 50667 Köln')
})
test('Liste des gewählten Objekts: dessen Vermieter; ohne den Schalter steht keiner da', async () => {
  expect((await printed({ title: 'Wohnungen' })).Vermieter).toBe('Erika Muster · Hauptstr. 1, 10115 Berlin')
  cleanup()
  expect(await printed(ALL, { settings: { ...SETTINGS, printLandlord: false } })).not.toHaveProperty('Vermieter')
})
test('Zeile ohne Objekt: Es zählen alle nicht archivierten; ein archiviertes nur, wenn es selbst dasteht', () => {
  const ids = (about: (string | null)[]) => propertiesOfSheet(about, PROPERTIES).map((p) => p.id)
  expect(ids([null])).toEqual(['a', 'b'])
  expect(ids(['alt'])).toEqual(['alt'])
  expect(ids(['a', null])).toEqual(['a', 'b'])
  expect(ids(['weg'])).toEqual(['a', 'b'])
  expect(ids([])).toEqual([])
})
test('Ein Bericht, der den Vermieter schon nennt, nennt ihn nur einmal', () => {
  const facts = [{ label: 'Objekte', value: 'A' }, { label: 'Jahr', value: '2025' }, { label: 'Vermieter', value: 'Erika Muster' }]
  expect(withLandlord(facts, null)).toBe(facts)
  expect(withLandlord(facts, 'Erika Muster · Weg 1').map((f) => f.label)).toEqual(['Objekte', 'Vermieter', 'Jahr'])
})
test('Jahresplan: eine Druckzeile mit dem Vermieter des gewählten Objekts, ohne den Schalter keine', async () => {
  const plan = (settings: Settings) => <PropertyProvider><UIProvider><SheetLandlordProvider settings={settings}><YearPlan groups={[]} works={[]} today="2026-05-01" /></SheetLandlordProvider></UIProvider></PropertyProvider>
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  const lines = () => [...document.querySelectorAll('.print-only')].map((p) => p.textContent?.replaceAll('\u200b', ''))
  const { rerender } = render(plan(SETTINGS))
  await waitFor(() => expect(lines()).toEqual(['Jahresplan 2026', 'Vermieter: Erika Muster · Hauptstr. 1, 10115 Berlin']))
  rerender(plan({ ...SETTINGS, printLandlord: false }))
  expect(lines()).toEqual(['Jahresplan 2026'])
})

// Die Aufrufer: Was sie als Objekte des Blatts nennen, entscheidet über den Vermieter. Fehlt es, zählten alle Objekte.
const sheetFacts = () => Object.fromEntries([...document.querySelectorAll('.list-print dl > div')].map((d) => [d.querySelector('dt')?.textContent ?? '', (d.querySelector('dd')?.textContent ?? '').replaceAll('\u200b', '')]))
const answer = (byPath: (path: string, property: string) => unknown, all = PROPERTIES) => vi.stubGlobal('fetch', async (url: string) => {
  const [path = '', query = ''] = url.split('?')
  return new Response(JSON.stringify(path === '/api/properties' ? all : byPath(path, new URLSearchParams(query).get('property') ?? '')), { status: 200, headers: { 'content-type': 'application/json' } })
})
const unit = (id: string, propertyId: string): Unit => ({ id, propertyId, name: id, areaM2: 50, participates: true, kind: 'wohnung' })
const printReport = async () => {
  const button = await screen.findByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(document.querySelector('.list-print')).not.toBeNull())
  return sheetFacts()
}
test('Bericht: Der Vermieter richtet sich nach den gewählten Objekten', async () => {
  answer((path, id) => (path === '/api/units' ? [unit(`w-${id}`, id)] : []))
  renderReport(OccupancyReport, { settings: SETTINGS, filter: { properties: { kind: 'some', ids: ['b'] } } })
  expect((await printReport()).Vermieter).toBe('Max Beispiel · Weg 2, 50667 Köln')
  cleanup()
  renderReport(OccupancyReport, { settings: SETTINGS, filter: { properties: { kind: 'all' } } })
  expect((await printReport()).Vermieter).toBe('Erika Muster und Max Beispiel')
})
test('Müllmeldung: Ein gewähltes Objekt ohne Wohnung steht nicht auf dem Blatt, sein Vermieter auch nicht', async () => {
  const twelve = <T,>(value: T): T[] => Array.from({ length: 12 }, () => value)
  answer((path, id) => (path !== '/api/waste-report' ? [] : {
    propertyId: id, propertyName: `Haus ${id}`, year: 2025, countDay: 1, includeSelf: true, days: twelve('2025-01-01'), sums: twelve(2), personMonths: 24,
    groups: id !== 'b' ? [] : [{ address: 'Weg 2, 50667 Köln', rows: [{ unitId: 'w', unitName: 'EG', cells: twelve({ persons: 2, status: 'occupied' }), personMonths: 24 }], sums: twelve(2), empty: twelve(false), personMonths: 24 }],
  } satisfies WasteReport))
  renderReport(WasteReportView, { settings: SETTINGS, filter: { properties: { kind: 'all' } } })
  expect((await printReport()).Vermieter).toBe('Max Beispiel · Weg 2, 50667 Köln')
})
test('Liste der Wohnungen über alle Objekte: nur die Vermieter der Häuser, von denen Zeilen dastehen', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  const units = [unit('A1', 'a')]
  answer((path, id) => (path !== '/api/units' ? [] : id === 'b' ? [unit('B1', 'b')] : id === 'a' ? units : []), [...PROPERTIES, property('leer', { landlordName: 'Dritte Person' })])
  render(<PeriodProvider><PropertyProvider><UIProvider><SheetLandlordProvider settings={SETTINGS}>
    <Stammdaten units={units} tenancies={[]} settings={null} reload={async () => {}} onNavigate={() => {}} focus={null} onFocusDone={() => {}} />
  </SheetLandlordProvider></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.change(await screen.findByRole('combobox', { name: 'Objekte' }, { timeout: 5000 }), { target: { value: 'all' } })
  await screen.findByText('B1', undefined, { timeout: 5000 })
  const button = screen.getByRole('button', { name: 'Liste drucken' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  expect(sheetFacts().Vermieter).toBe('Erika Muster und Max Beispiel')
})
