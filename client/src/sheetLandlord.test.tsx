// @vitest-environment jsdom
// Vermieter im Kopf gedruckter Blätter (#1223): Er richtet sich nach den Zeilen, die wirklich gedruckt werden.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Settings } from './types'
import type { TableSpec } from './tableView'
import { UIProvider } from './components/feedback'
import TableTools, { type ListInfo } from './components/TableTools'
import YearPlan from './components/YearPlan'
import { PropertyProvider } from './property'
import { propertiesOfSheet, SheetLandlordProvider, withLandlord } from './sheetLandlord'
import { useTableView } from './useTableView'
import type { Property } from './types'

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
