// @vitest-environment jsdom
// „Überschuss je Objekt über die Jahre“ (#1100): aus der Kachel der Seite „Berichte“ geöffnet, lädt die Zahlen der
// Steuer einmal, zeigt je Jahr Einnahmen, Werbungskosten, Überschuss und Veränderung, wählt „alle Objekte“ ab zwei, druckt
// als Blatt und speichert die CSV-Datei. Jahre und Gruppen der gemeinsamen Leiste (#1144) wählen nur aus und laden nicht nach.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider, usePeriod } from '../period'
import { PropertyProvider, useProperty } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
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
    if (path === '/api/tax/overview/years') return json(data)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  sessionStorage.clear()
  localStorage.clear()
})

// Das Kalenderjahr, das Mietkonto und Steuer zeigen (beim Kalenderobjekt der Zeitraum selbst)
function YearProbe() {
  return <><output aria-label="Kalenderjahr">{usePeriod().calendarYear}</output><output aria-label="Objekt">{useProperty().property?.name}</output></>
}

async function open(onNavigate = vi.fn()) {
  render(<PeriodProvider><PropertyProvider><UIProvider><YearProbe /><Berichte units={[]} tenancies={[]} onNavigate={onNavigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  const tile = (await screen.findByRole('heading', { name: 'Überschuss je Objekt über die Jahre', level: 3 })).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: 'Ansehen (Überschuss je Objekt über die Jahre)' }))
  return screen.findByRole('region', { name: 'Überschuss je Objekt über die Jahre' })
}
// Die nächste gespeicherte Datei: Name und Inhalt
function saved() {
  let blob: Blob | null = null
  let name = ''
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { name = this.download })
  return { name: () => name, text: async () => (blob ? await (blob as Blob).text() : expect.fail('keine Datei')) }
}
const rowTexts = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map((r) => plain(r.textContent))

test('dieses Objekt: je Jahr die Zahlen, Veränderung zum Vorjahr, ein Jahr mit Fehler als Satz; der Satz zur Anlage V', async () => {
  const drawer = await open()
  const table = await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  expect(rowTexts(table)).toEqual([
    '2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €-',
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
    '2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €-',
    '2024Steuer 2024 ansehen7.800,00 €1.300,00 €6.500,00 €+1.500,00 €+30,0 %',
    // Kein Objekt gerechnet: der Grund, nicht 0,00 €
    '2025Steuer 2025 ansehenNicht berechnet: Haus Eins: Die Position Dach ist nur mit einem Teilbetrag abgeflossen.',
  ])
  expect(asked.filter((u) => u.startsWith('/api/tax/overview/years'))).toHaveLength(1)
})

test('ohne gewähltes Objekt: die Summe aller Objekte statt eines leeren Fensters (Durchsicht C3)', async () => {
  properties = []
  const drawer = await open()
  const table = await within(drawer).findByRole('table', { name: /Alle Objekte$/ })
  expect(rowTexts(table)[0]).toBe('2023Steuer 2023 ansehen6.000,00 €1.000,00 €5.000,00 €-')
})

test('ohne Jahr mit Zahlen: ein Satz statt der Tabelle, kein Drucken und kein CSV', async () => {
  data = { fromYear: null, toYear: 2026, properties: [{ propertyId: 'p1', name: 'Haus Eins', cells: [] }], totals: [] }
  const drawer = await open()
  expect(await within(drawer).findByText(/^Noch kein Jahr mit Einnahmen oder Werbungskosten/)).toBeTruthy()
  expect(within(drawer).queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Als CSV exportieren' })).toBeNull()
})

test('Drucken und CSV: das Blatt nennt Objekt und Jahre, die Datei entsteht in der Seite', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  const sheet = await waitFor(() => document.body.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))
  await waitFor(() => expect(window.print).toHaveBeenCalled())
  expect(plain(sheet.querySelector('.overview-head')?.textContent)).toMatch(/^ObjektHaus EinsJahre2023 bis 2025Gedruckt am\d{2}\.\d{2}\.\d{4}$/)
  expect(plain(sheet.querySelector('thead')?.textContent).replace(/\u200b/g, '')).toContain('Haus Eins · Überschuss nach Anlage V je Kalenderjahr · 2023 bis 2025')
  expect(sheet.querySelectorAll('tbody tr')).toHaveLength(3)
  expect(sheet.querySelector('button'), 'kein Knopf im Blatt').toBeNull()
  window.dispatchEvent(new Event('afterprint'))

  const file = saved()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(file.name()).toBe('ueberschuss-je-jahr-Haus-Eins.csv')
  expect((await file.text()).split('\r\n')[2]).toBe('2024;Haus Eins;6600,00;1100,00;5500,00;500,00;10,0;')
  expect(asked.filter((u) => u.startsWith('/api/tax/overview/years'))).toHaveLength(1)
})

test('Jahre: „Von … bis …“ und „Letzte 5 Jahre“ kürzen Tabelle und Dateinamen, ohne neu zu laden; die Grenzen kreuzen sich nie', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  const year = () => within(drawer).getByRole('combobox', { name: 'Kalenderjahr' }) as HTMLSelectElement
  expect([...year().options].map((o) => o.text)).toEqual(['Alle Jahre', `Letzte 5 Jahre (mit ${new Date().getFullYear()})`, 'Von … bis …', '2025', '2024', '2023'])
  // Die Kontextzeile der Seite nennt dieselben Jahre wie das Feld
  expect(screen.getByText(/Alle Kalenderjahre/)).toBeTruthy()
  fireEvent.change(year(), { target: { value: 'span' } })
  expect(screen.getByText(/Kalenderjahre 2023 bis 2025/)).toBeTruthy()
  const from = within(drawer).getByRole('combobox', { name: 'Von' }) as HTMLSelectElement
  const to = within(drawer).getByRole('combobox', { name: 'Bis' }) as HTMLSelectElement
  expect([from.value, to.value]).toEqual(['2023', '2025'])
  fireEvent.change(to, { target: { value: '2024' } })
  expect(rowTexts(within(drawer).getByRole('table', { name: /2023 bis 2024: Haus Eins$/ }))).toHaveLength(2)
  fireEvent.change(from, { target: { value: '2025' } })
  expect([from.value, to.value]).toEqual(['2025', '2025'])
  fireEvent.change(to, { target: { value: '2024' } })
  expect([from.value, to.value]).toEqual(['2024', '2024'])
  // Das erste gezeigte Jahr behält seine Veränderung
  expect(rowTexts(within(drawer).getByRole('table', { name: /2024: Haus Eins$/ }))[0]).toContain('+500,00 €')
  // Das Feld zeigt die Jahre, also keine Marke dazu; zurück geht es über „Alle zurücksetzen“
  expect(within(drawer).queryByRole('button', { name: /2024 bis|Jahr 2024/ })).toBeNull()
  const file = saved()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(file.name()).toBe('ueberschuss-je-jahr-Haus-Eins-2024.csv')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(year().value).toBe('all')
  expect(asked.filter((u) => u.startsWith('/api/tax/overview/years'))).toHaveLength(1)
})

test('nach Objekt gruppiert: Summe je Objekt und je Objekt eine Tabelle; „Steuer {Jahr} ansehen“ dort wechselt das Objekt', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const onNavigate = vi.fn()
  const drawer = await open(onNavigate)
  await within(drawer).findByRole('table', { name: /Haus Eins$/ })
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  const grouping = within(drawer).getByRole('combobox', { name: 'Gruppieren nach' }) as HTMLSelectElement
  expect(grouping.value, 'zuerst die Summe je Jahr').toBe('none')
  fireEvent.change(grouping, { target: { value: 'property' } })
  expect(rowTexts(within(drawer).getByRole('table', { name: 'Summe je Objekt, 2023 bis 2025' }))).toEqual([
    'Haus EinsOhne 2025: nicht berechnet.12.600,00 €2.100,00 €10.500,00 €',
    'Haus Zwei1.200,00 €200,00 €1.000,00 €',
    'Summe über 2 ObjekteOhne Haus Eins (2025): dort nicht berechnet.13.800,00 €2.300,00 €11.500,00 €',
  ])
  const second = within(drawer).getByRole('region', { name: 'Haus Zwei' })
  fireEvent.click(within(second).getByRole('button', { name: 'Steuer 2024 ansehen' }))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('steuer', undefined))
  expect(screen.getByRole('status', { name: 'Kalenderjahr' }).textContent).toBe('2024')
  expect(screen.getByRole('status', { name: 'Objekt' }).textContent).toBe('Haus Zwei')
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
