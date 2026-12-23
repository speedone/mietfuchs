// @vitest-environment jsdom
// „Leerstand und Mietausfall“ (#1108): aus der Kachel der Seite „Berichte“ geöffnet, lädt das Jahr des gewählten
// Objekts, zeigt Leerstand je Einheit und Rückstand laut Mietkonto, wechselt das Jahr, druckt als Blatt und speichert die CSV-Datei;
// seit #1144 über mehrere Objekte und gefiltert.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
import type { Property, Unit } from '../types'
import type { VacancyReport } from '../../../shared/vacancy.ts'

const property: Property = { id: 'p1', name: 'Haus Eins', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const units: Unit[] = [{ id: 'eg', propertyId: 'p1', name: 'EG', areaM2: 90, participates: true, kind: 'gewerbe' }, { id: 'og', propertyId: 'p1', name: 'OG', areaM2: 60, participates: true }]
const reportOf = (year: number): VacancyReport => ({
  propertyId: 'p1', propertyName: 'Haus Eins', year, window: { from: `${year}-01-01`, to: `${year}-12-31` }, daysInYear: 365,
  units: [{
    unitId: 'og', name: 'OG', room: false, parentId: null, rentedDays: 181, selfDays: 0, vacantDays: 184, vacantMonthsTenths: 60,
    spans: [{ from: `${year}-07-01`, to: `${year}-12-31` }], lostRentCents: 240000, bases: [{ cents: 40000, tenantName: 'Kaya', inclusive: false }], withoutBasisDays: 0, coveredByFlatDays: 0,
  }],
  arrears: [{ tenancyId: 't1', tenantName: 'Meier', unitName: 'EG', cents: 100000, movedOut: null }],
  arrearsAsOf: `${year}-12-31`, arrearsError: null,
  totals: { lostRentCents: 240000, arrearsCents: 100000 },
})
const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')

let asked: string[]
let properties: Property[]
let answers: Record<string, Partial<VacancyReport>>
let saved: { name: string; text: string }[]
beforeEach(() => {
  asked = []
  properties = [property]
  answers = {}
  saved = []
  sessionStorage.clear()
  let blob: Blob | null = null
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: () => {} }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const entry = { name: this.download, text: '' }
    saved.push(entry)
    void blob?.arrayBuffer().then((b) => { entry.text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) })
  })
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = String(url).split('?')[0] ?? ''
    asked.push(String(url))
    if (path === '/api/properties') return json(properties)
    const m = /^\/api\/vacancy\/(\d{4})$/.exec(path)
    const id = new URLSearchParams(String(url).split('?')[1]).get('property') ?? ''
    if (m) return json({ ...reportOf(Number(m[1])), propertyId: id, ...answers[id] })
    if (path === '/api/units') return json(id === 'p1' ? units : [])
    if (path === '/api/tenancies') return json(id === 'p1' ? [{ id: 't1', unitId: 'eg' }] : [])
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
  render(<PeriodProvider><PropertyProvider><UIProvider><Berichte units={units} tenancies={[]} onNavigate={navigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  const tile = (await screen.findByRole('heading', { name: 'Leerstand und Mietausfall', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: 'Ansehen (Leerstand und Mietausfall)' }))
  return screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
}

test('Vorjahr des gewählten Objekts: Leerstand je Einheit, Schätzung mit Satz, Rückstand laut Mietkonto', async () => {
  const drawer = await open()
  const year = new Date().getFullYear() - 1
  const table = await within(drawer).findByRole('table', { name: `Leerstand je Einheit ${year}: Haus Eins` })
  const row = within(table).getAllByRole('row')[1] ?? expect.fail('Zeile fehlt')
  expect(plain(row.textContent)).toBe(`OG184 Tage6,0 Monate01.07.${year} bis 31.12.${year}400,00 € (Kaya)2.400,00 €`)
  expect(within(drawer).getAllByText(/Schätzung/).length).toBeGreaterThan(0)
  expect(plain(within(drawer).getByText(/^Mietrückstand laut Mietkonto \d/).textContent)).toBe(`Mietrückstand laut Mietkonto ${year}, Stand 31.12.${year}: 1.000,00 €.`)
  const arrears = within(drawer).getByRole('table', { name: 'Mietrückstand je Mietverhältnis' })
  expect(within(arrears).getByText('Meier')).toBeTruthy()
  expect(asked).toContain(`/api/vacancy/${year}?property=p1`)
  // Zellen der gestapelten Tabelle tragen ihre Beschriftung
  for (const cell of within(table).getAllByRole('cell')) expect(cell.getAttribute('data-label')).toBeTruthy()
})

test('anderes Jahr lädt neu; ein künftiges gibt es nicht zur Wahl, ein älteres als acht Jahre schon', async () => {
  const report = await open()
  const year = new Date().getFullYear() - 1
  await within(report).findByRole('table', { name: `Leerstand je Einheit ${year}: Haus Eins` })
  const field = within(report).getByRole<HTMLSelectElement>('combobox', { name: 'Kalenderjahr' })
  expect(field.value).toBe(String(year))
  expect([...field.options].map((o) => Number(o.value)).at(0)).toBe(year + 1)
  expect([...field.options].some((o) => Number(o.value) === year - 12)).toBe(true)
  fireEvent.change(field, { target: { value: String(year - 1) } })
  await within(report).findByRole('table', { name: `Leerstand je Einheit ${year - 1}: Haus Eins` })
  // Der Satz zur Zählweise ist der des Leerstands, nicht der der Zahlungen
  expect(within(report).getByText('Zählt die Tage im Kalenderjahr, im laufenden bis heute.')).toBeTruthy()
  expect(within(report).queryByText(/Jahr der Zahlung/)).toBeNull()
})

test('Blatt und Datei aus der Seite: Kopf mit Objekt, Jahr und Stand, dieselben Zeilen', async () => {
  const report = await open()
  const year = new Date().getFullYear() - 1
  await within(report).findByRole('table', { name: `Leerstand je Einheit ${year}: Haus Eins` })
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.list-print')).toBeTruthy())
  const sheet = plain(document.querySelector('.list-print')?.textContent)
  expect(sheet).toMatch(new RegExp(`^Leerstand und Mietausfall ${year}ObjektHaus EinsKalenderjahr${year}Gezählt01.01.${year} bis 31.12.${year}Gedruckt am`))
  expect(sheet).toContain('Mietrückstand laut Mietkonto')
  expect(sheet).toContain('Meier')
  // Betrag und Mieter der Schätzung brechen um, sonst ragen sie aus der Spalte (Druckbreite)
  expect([...document.querySelectorAll('.list-print td.wraps')].some((c) => c.textContent?.includes('(Kaya)'))).toBe(true)
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text).toContain('Rückstand;EG;Meier'))
  expect(saved[0]?.name).toBe(`leerstand-und-mietausfall-Haus-Eins-${year}.csv`)
  expect(asked.some((u) => u.includes('format=csv'))).toBe(false)
})

// #1119: Was ein anderes Programm führt oder das Mietkonto nicht rechnen kann, ist kein „0,00 €“
test('alle Objekte: Summe je Objekt; Rückstand eines anderen Programms oder ohne Mietkonto steht nicht als 0 da', async () => {
  properties = [property, { ...property, id: 'p2', name: 'Haus Zwei' }, { ...property, id: 'p3', name: 'Haus Drei' }]
  const none = { units: [], arrears: [], totals: { lostRentCents: 0, arrearsCents: 0 } }
  answers = { p2: { ...none, rentElsewhere: true }, p3: { ...none, arrearsError: 'Einzug ohne Tag.' } }
  const report = await open()
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  const sums = await within(report).findByRole('table', { name: 'Summe je Objekt' })
  expect(within(sums).getAllByRole('row').slice(1).map((r) => plain(within(r).getAllByRole('cell').at(-1)?.textContent))).toEqual(['1.000,00 €', 'anderes Programm', 'nicht berechnet', '1.000,00 €'])
  expect(within(report).getByText('Ohne die Mieten von Haus Zwei, die Sie in einem anderen Programm einziehen.')).toBeTruthy()
  expect(within(report).getByText(/Der Mietrückstand fehlt für Haus Drei/)).toBeTruthy()
  expect(within(report).getByText('Noch keine Einheiten angelegt: Haus Zwei, Haus Drei.')).toBeTruthy()
})

test('#1199: Tage ohne Grundlage führen mit einem Knopf zur Leerstandsmiete der Einheit, geschätzte nicht', async () => {
  const og = reportOf(2025).units[0] ?? expect.fail('OG')
  answers = { p1: { units: [og, { ...og, unitId: 'eg', name: 'EG', bases: [], lostRentCents: 0, withoutBasisDays: 184 }] } }
  const navigate = vi.fn()
  const drawer = await open(navigate)
  fireEvent.click(await within(drawer).findByRole('button', { name: 'Leerstandsmiete eintragen: EG' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'eg' }))
  expect(within(drawer).queryByRole('button', { name: 'Leerstandsmiete eintragen: OG' })).toBeNull()
})
