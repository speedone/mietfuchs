// @vitest-environment jsdom
// „Leerstand und Mietausfall“ (#1108): aus der Kachel der Seite „Auswertungen“ geöffnet, lädt das Jahr des gewählten
// Objekts, zeigt Leerstand je Einheit und Rückstand laut Mietkonto, wechselt das Jahr, druckt als Blatt und holt die CSV-Datei
// vom Server.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Auswertungen from '../pages/Auswertungen'
import type { Property, Unit } from '../types'
import type { VacancyReport } from '../../../shared/vacancy.ts'

const property: Property = { id: 'p1', name: 'Haus Eins', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const units: Unit[] = [{ id: 'og', propertyId: 'p1', name: 'OG', areaM2: 60, participates: true }]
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
beforeEach(() => {
  asked = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = String(url).split('?')[0] ?? ''
    asked.push(String(url))
    if (path === '/api/properties') return json([property])
    if (String(url).includes('format=csv')) return new Response('\ufeffJahr\r\n', { status: 200, headers: { 'content-disposition': 'attachment; filename="x.csv"' } })
    const m = /^\/api\/vacancy\/(\d{4})$/.exec(path)
    if (m) return json(reportOf(Number(m[1])))
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-vacancy')
})

async function open() {
  render(<PeriodProvider><PropertyProvider><UIProvider><Auswertungen units={units} tenancies={[]} onNavigate={vi.fn()} /></UIProvider></PropertyProvider></PeriodProvider>)
  const tile = (await screen.findByRole('heading', { name: 'Leerstand und Mietausfall', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: 'Ansehen (Leerstand und Mietausfall)' }))
  return screen.findByRole('dialog', { name: 'Leerstand und Mietausfall' })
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

test('anderes Jahr lädt neu; ein künftiges Jahr lädt nicht und sperrt Drucken', async () => {
  const drawer = await open()
  const year = new Date().getFullYear() - 1
  await within(drawer).findByRole('table', { name: `Leerstand je Einheit ${year}: Haus Eins` })
  fireEvent.change(within(drawer).getByLabelText(/^Jahr/), { target: { value: String(year - 1) } })
  await within(drawer).findByRole('table', { name: `Leerstand je Einheit ${year - 1}: Haus Eins` })
  fireEvent.change(within(drawer).getByLabelText(/^Jahr/), { target: { value: String(year + 5) } })
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true))
  // Kein altes Ergebnis unter einem Jahr, zu dem es nicht gehört (Durchsicht C6)
  expect(within(drawer).queryByRole('table', { name: /Leerstand je Einheit/ })).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/^Jahr/), { target: { value: '20x' } })
  expect(within(drawer).queryByRole('table', { name: /Leerstand je Einheit/ })).toBeNull()
  expect(asked.some((u) => u.includes(`/api/vacancy/${year + 5}`))).toBe(false)
})

test('Drucken legt das Blatt an, die CSV-Datei kommt vom Server', async () => {
  const drawer = await open()
  const year = new Date().getFullYear() - 1
  await within(drawer).findByRole('table', { name: `Leerstand je Einheit ${year}: Haus Eins` })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.vacancy-print')).toBeTruthy())
  expect(document.body.classList.contains('print-vacancy')).toBe(true)
  expect(plain(document.querySelector('.vacancy-print')?.textContent)).toMatch(/Leerstand und Mietausfall.*Objekt:?Haus Eins/)
  // Druckbreite: Betrag und Mieter der Schätzung stehen in einer Zelle `num`; ohne `wraps` bricht sie im Druck nicht um und
  // ragt aus ihrer Spalte (print-width-check, Fall `leerstand`: „450,00 € (Ehemals Krause)“)
  const basis = document.querySelector('.vacancy-print td[data-label="Zuletzt vereinbarte Kaltmiete"]') ?? expect.fail('Zelle fehlt')
  expect(basis.classList.contains('wraps')).toBe(true)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(asked).toContain(`/api/vacancy/${year}?format=csv&property=p1`))
})
