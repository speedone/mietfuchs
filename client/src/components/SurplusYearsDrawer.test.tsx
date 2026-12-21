// @vitest-environment jsdom
// „Überschuss je Objekt über die Jahre“ (#1100): aus der Kachel der Seite „Auswertungen“ geöffnet, lädt die Zahlen der
// Steuer einmal, zeigt je Jahr Einnahmen, Werbungskosten, Überschuss und Veränderung, wählt „alle Objekte“ ab zwei, druckt
// als Blatt und holt die CSV-Datei vom Server.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider, usePeriod } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Auswertungen from '../pages/Auswertungen'
import type { Property } from '../types'
import type { SurplusYears } from '../../../shared/surplusYears.ts'

const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const sums = (income: number, deductible: number) => ({ incomeCents: income, deductibleCents: deductible, surplusCents: income - deductible })
const DATA: SurplusYears = {
  fromYear: 2022, toYear: 2026,
  properties: [
    { propertyId: 'p1', name: 'Haus Eins', cells: [
      { year: 2023, ok: true, sums: sums(600_000, 100_000) },
      { year: 2024, ok: true, sums: sums(660_000, 110_000) },
      { year: 2025, ok: false, error: 'Die Position Dach ist nur mit einem Teilbetrag abgeflossen.' },
    ] },
    { propertyId: 'p2', name: 'Haus Zwei', cells: [{ year: 2024, ok: true, sums: sums(120_000, 20_000) }] },
  ],
  totals: [
    { year: 2023, sums: sums(600_000, 100_000), failed: [] },
    { year: 2024, sums: sums(780_000, 130_000), failed: [] },
    { year: 2025, sums: sums(0, 0), failed: ['Haus Eins'] },
  ],
}
const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')

let properties: Property[]
let asked: string[]
let data: SurplusYears
beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  data = DATA
  asked = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = String(url).split('?')[0]
    asked.push(String(url))
    if (path === '/api/properties') return json(properties)
    if (String(url).includes('format=csv')) return new Response('\ufeffJahr\r\n', { status: 200, headers: { 'content-disposition': 'attachment; filename="x.csv"' } })
    if (path === '/api/tax/overview/years') return json(data)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-surplus')
})

// Das Kalenderjahr, das Mietkonto und Steuer zeigen (beim Kalenderobjekt der Zeitraum selbst)
function YearProbe() {
  return <output aria-label="Kalenderjahr">{usePeriod().calendarYear}</output>
}

async function open(onNavigate = vi.fn()) {
  render(<PeriodProvider><PropertyProvider><UIProvider><YearProbe /><Auswertungen units={[]} tenancies={[]} onNavigate={onNavigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  const tile = (await screen.findByRole('heading', { name: 'Überschuss je Objekt über die Jahre', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: 'Ansehen (Überschuss je Objekt über die Jahre)' }))
  return screen.findByRole('dialog', { name: 'Überschuss je Objekt über die Jahre' })
}
const rowTexts = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map((r) => plain(r.textContent))

test('dieses Objekt: je Jahr die Zahlen, Veränderung zum Vorjahr, ein Jahr mit Fehler als Satz; der Satz zur Anlage V', async () => {
  const drawer = await open()
  const table = await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  expect(rowTexts(table)).toEqual([
    '2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €',
    '2024Steuer 2024 ansehen6.600,00 €1.100,00 €5.500,00 €+500,00 €+10,0 %',
    '2025Steuer 2025 ansehenNicht berechnet: Die Position Dach ist nur mit einem Teilbetrag abgeflossen.',
  ])
  expect(within(drawer).getByText(/keine Rendite/)).toBeTruthy()
  // Das Diagramm mit drei Reihen über die beiden Jahre mit Zahlen
  expect(within(drawer).getByRole('img', { name: /Einnahmen, Werbungskosten, Überschuss über 2 Einträge/ })).toBeTruthy()
  // Ein Objekt: keine Wahl des Umfangs; geladen wird einmal, ohne ?property=
  expect(within(drawer).queryByRole('combobox', { name: 'Objekte' })).toBeNull()
  expect(asked.filter((u) => u.startsWith('/api/tax/overview/years'))).toEqual(['/api/tax/overview/years'])
})

test('zwei Objekte: „Alle Objekte“ zeigt die Summen und nennt das Objekt, das darin fehlt, ohne neu zu laden', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  const table = await within(drawer).findByRole('table', { name: /Alle Objekte$/ })
  expect(rowTexts(table)).toEqual([
    '2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €',
    '2024Steuer 2024 ansehen7.800,00 €1.300,00 €6.500,00 €+1.500,00 €+30,0 %',
    '2025Ohne Haus Eins: dort nicht berechnet.Steuer 2025 ansehen0,00 €0,00 €0,00 €-6.500,00 €-100,0 %',
  ])
  expect(asked.filter((u) => u.startsWith('/api/tax/overview/years'))).toHaveLength(1)
})

test('ohne gewähltes Objekt: die Summe aller Objekte statt eines leeren Fensters (Durchsicht C3)', async () => {
  properties = []
  const drawer = await open()
  const table = await within(drawer).findByRole('table', { name: /Alle Objekte$/ })
  expect(rowTexts(table)[0]).toBe('2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €')
})

test('ohne Jahr mit Zahlen: ein Satz statt der Tabelle, Drucken und CSV gesperrt', async () => {
  data = { fromYear: null, toYear: 2026, properties: [{ propertyId: 'p1', name: 'Haus Eins', cells: [] }], totals: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/^Noch kein Jahr mit Einnahmen oder Werbungskosten/)).toBeTruthy()
  expect((within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true)
  expect((within(drawer).getByRole('button', { name: 'Als CSV exportieren' }) as HTMLButtonElement).disabled).toBe(true)
})

test('Drucken: das Blatt mit Kopf und Tabelle, die Oberfläche weicht ihm; CSV über die Route mit dem Objekt', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.body.classList.contains('print-surplus')).toBe(true))
  await waitFor(() => expect(window.print).toHaveBeenCalled())
  const sheet = document.body.querySelector('.surplus-print') ?? expect.fail('Blatt fehlt')
  const head = plain(sheet.querySelector('.overview-head')?.textContent)
  expect(head).toMatch(/^ObjektHaus EinsJahre2023 bis 2025Stand\d{2}\.\d{2}\.\d{4}$/)
  expect(sheet.querySelectorAll('tbody tr')).toHaveLength(3)
  expect(sheet.querySelector('button'), 'kein Knopf im Blatt').toBeNull()
  window.dispatchEvent(new Event('afterprint'))
  expect(document.body.classList.contains('print-surplus')).toBe(false)

  const created = vi.fn(() => 'blob:x')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(created).toHaveBeenCalled())
  expect(asked.at(-1)).toBe('/api/tax/overview/years?format=csv&scope=property&property=p1')
})

test('„Steuer {Jahr} ansehen“: dieses Objekt in das Kalenderjahr auf die Seite Steuer', async () => {
  const onNavigate = vi.fn()
  const drawer = await open(onNavigate)
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Steuer 2024 ansehen' }))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('steuer', undefined))
  expect(screen.getByRole('status', { name: 'Kalenderjahr' }).textContent).toBe('2024')
})

test('„Steuer {Jahr} ansehen“ bei allen Objekten: zur Karte „Alle Objekte“ der Steuer im Kalenderjahr', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const onNavigate = vi.fn()
  const drawer = await open(onNavigate)
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  await within(drawer).findByRole('table', { name: /Alle Objekte$/ })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Steuer 2023 ansehen' }))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('steuer', { kind: 'section', section: 'taxOverview' }))
  expect(screen.getByRole('status', { name: 'Kalenderjahr' }).textContent).toBe('2023')
})
