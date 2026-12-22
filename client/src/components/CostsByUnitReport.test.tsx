// @vitest-environment jsdom
// #801 (Entwurf 2026-12-05 9.1): „Kosten je Wohnung“ mit Grafik, Tabelle derselben Zahlen, Positionen je Einheit und CSV;
// seit #1128 ein Bericht der Seite „Berichte“ (vorher ein Reiter der Kosten, #1010).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { CostsByUnit, Property, Unit } from '../types'
import { renderReport, storedFilter } from '../testing/reportPage'
import CostsByUnitReport from './CostsByUnitReport'

const YEAR = new Date().getFullYear() - 1
const SLOW = { timeout: 5000 }
const REPORT: CostsByUnit = { year: YEAR, totalCents: 48900, rows: [
  { unitId: 'u1', name: 'EG', runningCents: 18900, maintenanceCents: 0, fromWorksCents: 18900, totalCents: 18900, items: [
    { costItemId: 'c1', category: 'Heizung und Warmwasser', description: 'Wartung Therme', vendor: 'Heizung Huber', invoiceFile: '7_Wartung Therme.pdf', amountCents: 18900, maintenance: false,
      works: [{ id: 'w1', doneOn: `${YEAR}-03-04`, kind: 'maintenance', contractor: 'Heizung Huber' }] },
  ] },
  { unitId: null, name: 'Ganzes Haus', runningCents: 0, maintenanceCents: 30000, fromWorksCents: 0, totalCents: 30000, items: [
    { costItemId: 'c2', category: 'Nicht umlagefähig', description: 'Dachreparatur', vendor: null, invoiceFile: null, amountCents: 30000, maintenance: true, works: [] },
  ] },
] }

const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const unit = (id: string, propertyId: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId, name: id, areaM2: 60, participates: true, ...extra })
let properties: Property[]
let broken: Set<string>
let hold: Promise<void> | null
let asked: string[]
let saved: { name: string; text: string }[]

beforeEach(() => {
  properties = [property('objekt-1', 'Haus A')]
  broken = new Set()
  hold = null
  asked = []
  saved = []
  sessionStorage.clear()
  let blob: Blob | null = null
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: () => {} }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const entry = { name: this.download, text: '' }
    saved.push(entry)
    void blob?.arrayBuffer().then((b) => { entry.text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) })
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path = url, query = ''] = url.split('?')
    const q = new URLSearchParams(query)
    const id = q.get('property') ?? ''
    if (path === '/api/properties') return json(properties)
    if (path === '/api/units') return json([unit('u1', id, { kind: id === 'objekt-2' ? 'gewerbe' : 'wohnung' })])
    if (path === '/api/costs-by-unit') {
      asked.push(url)
      if (hold && id === 'objekt-2') await hold
      if (broken.has(id)) return new Response(JSON.stringify({ error: 'Objekt nicht lesbar.' }), { status: 500, headers: { 'content-type': 'application/json' } })
      return json({ ...REPORT, year: Number(q.get('year')) })
    }
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('Kosten je Wohnung: Grafik mit Tabelle derselben Zahlen, Positionen und CSV; „Alle Berichte“ schließt', async () => {
  const close = vi.fn()
  renderReport(CostsByUnitReport, { onClose: close })
  const title = /^Kosten je Wohnung \d{4}$/
  expect(await screen.findByRole('img', { name: /^Kosten je Wohnung \d{4}\./ }, SLOW)).toBeTruthy()
  const table = screen.getByRole('table', { name: title })
  expect(within(table).getByText('Ganzes Haus')).toBeTruthy()
  expect(within(table).getAllByText('300,00 €').length).toBeGreaterThan(0)
  expect(screen.getByText(/davon aus eingetragenen Arbeiten 189,00 €/)).toBeTruthy()
  const positions = screen.getByRole('table', { name: 'Positionen: EG' })
  expect(positions.textContent).toContain(`Wartung am 04.03.${YEAR}`)
  expect(within(positions).getByText('Heizung Huber')).toBeTruthy()
  expect(within(positions).getByRole('link', { name: 'Beleg zu Wartung Therme' }).getAttribute('href')).toBe('/uploads/7_Wartung%20Therme.pdf')
  // Ein Haus mit wenigen Zeilen: Jahr, Drucken und CSV, sonst nichts
  expect(screen.queryByRole('combobox', { name: 'Objekte' })).toBeNull()
  expect(screen.queryByRole('combobox', { name: 'Gruppieren nach' })).toBeNull()
  expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Drucken' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text).toMatch(/^\ufeffEinheit;/))
  expect(saved[0]?.name).toBe(`Kosten je Wohnung ${YEAR}.csv`)
  expect(saved[0]?.text.split('\r\n')[0]).not.toContain('Objekt')
  expect(screen.getByRole('region', { name: 'Kosten je Wohnung' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(close).toHaveBeenCalled()
})

const text = (el: Element | null) => (el?.textContent ?? '').replace(/\u00a0/g, ' ')
const two = () => { properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')] }

test('alle Objekte: Summe je Objekt mit Grafik, je Objekt eine Tabelle, Datei mit Spalte „Objekt“', async () => {
  two()
  renderReport(CostsByUnitReport)
  const table = () => screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  await table()
  fireEvent.change(screen.getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  await screen.findByRole('region', { name: 'Haus B' }, SLOW)
  const rows = within(await table()).getAllByRole('row').map((r) => text(r))
  expect(rows[1]).toContain('Haus A189,00 €300,00 €189,00 €489,00 €')
  expect(rows[3]).toContain('Summe über 2 Objekte378,00 €600,00 €378,00 €978,00 €')
  expect(text(within(screen.getByRole('region', { name: 'Haus B' })).getAllByRole('row').at(-1) ?? null)).toContain('Summe Haus B')
  // Haus A war schon geladen: Nur das neue kommt dazu
  expect(asked.map((u) => new URLSearchParams(u.split('?')[1]).get('property'))).toEqual(['objekt-1', 'objekt-2'])
  fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text.split('\r\n')).toHaveLength(8))
  expect(saved[0]?.name).toBe(`Kosten-je-Wohnung-Alle-Objekte-${YEAR}.csv`)
})

test('solange ein Objekt lädt, steht keine Teilsumme da und Drucken und CSV sind gesperrt, mit Grund', async () => {
  two()
  let release = () => {}
  hold = new Promise((ok) => { release = ok })
  renderReport(CostsByUnitReport)
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  fireEvent.change(screen.getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  await screen.findByText(/1 von 2 Objekten geladen/)
  expect(screen.queryByText(/Summe über/)).toBeNull()
  const print = screen.getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  expect(print.disabled).toBe(true)
  expect((screen.getByRole('button', { name: 'Als CSV exportieren' }) as HTMLButtonElement).disabled).toBe(true)
  expect(document.getElementById(print.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Drucken und CSV gehen, sobald alles geladen ist.')
  await act(async () => { release(); await hold })
  await screen.findByText(/^Summe über 2 Objekte$/)
  expect((screen.getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false)
})

test('ein Objekt lädt nicht: Der Bericht, die Summen, das Blatt und die Datei nennen es; „Erneut versuchen“ holt nur dieses', async () => {
  two()
  broken = new Set(['objekt-2'])
  renderReport(CostsByUnitReport, { filter: { properties: { kind: 'all' } } })
  expect(text(await screen.findByRole('region', { name: 'Haus B' }, SLOW))).toContain('Objekt nicht lesbar.')
  expect(screen.getByText('Alle Summen ohne Haus B (nicht geladen).')).toBeTruthy()
  expect(screen.getByText('Summe über 1 Objekt')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe(`Kosten-je-Wohnung-Alle-Objekte-${YEAR}-unvollständig.csv`)
  expect(await screen.findByText(/Nicht dabei: Haus B \(nicht geladen\)/)).toBeTruthy()
  vi.stubGlobal('print', () => {})
  fireEvent.click(screen.getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(text(document.querySelector('.list-print'))).toContain('Nicht geladenHaus B'))
  broken = new Set()
  asked = []
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }))
  await screen.findByText('Summe über 2 Objekte', {}, SLOW)
  expect(asked).toHaveLength(1)
})

test('Filter: wirkt ohne Nachladen, nennt das fehlende ganze Haus; ein fremder steht grau da und nie auf dem Blatt', async () => {
  two()
  vi.stubGlobal('print', () => {})
  renderReport(CostsByUnitReport, { filter: { properties: { kind: 'all' }, filters: ['usage:gewerbe', 'free:yes'] } })
  expect(await screen.findByText('Nicht enthalten: 600,00 €, die jeweils das ganze Haus betreffen.', { normalizer: (s) => s.replace(/\u00a0/g, ' ') }, SLOW)).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Haus A' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Filter (1)' })).toBeTruthy()
  const marks = within(screen.getByRole('group', { name: 'Gesetzte Filter' }))
  expect(marks.getByRole('button', { name: 'Nur freie Einheiten (gilt hier nicht: ohne Belegung): Filter entfernen' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.list-print')).not.toBeNull())
  const sheet = text(document.querySelector('.list-print'))
  expect(sheet).toContain('FilterGewerbe (Laden, Praxis, Büro)')
  expect(sheet).not.toContain('Nur freie')
  expect(sheet).not.toContain('gilt hier nicht')
  const before = asked.length
  fireEvent.click(marks.getByRole('button', { name: /^Gewerbe/ }))
  expect(await screen.findByRole('region', { name: 'Haus A' })).toBeTruthy()
  expect(asked.length).toBe(before)
  // Der fremde bleibt gemerkt und gilt im nächsten Bericht wieder
  expect(storedFilter().filters).toEqual(['free:yes'])
  fireEvent.click(screen.getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(storedFilter()).toEqual({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [] })
})

test('nichts übrig: ein Satz, was beim ganzen Haus steht, und ein Weg zurück; kein Drucken', async () => {
  renderReport(CostsByUnitReport, { filter: { filters: ['usage:lager'] } })
  expect(await screen.findByText('Zu dieser Auswahl gibt es keine Zahlen.', {}, SLOW)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(screen.getByText(/^Nicht enthalten: /).textContent?.replace(/\u00a0/g, ' ')).toBe('Nicht enthalten: 300,00 €, die das ganze Haus betreffen.')
  expect(screen.queryByRole('button', { name: 'Filter zurücksetzen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` })).toBeTruthy()
})

test('„Mehrere auswählen“ öffnet den Filterbereich bei den Objekten; ohne eines steht ein Satz da, keine Summe', async () => {
  two()
  renderReport(CostsByUnitReport)
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  const select = screen.getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement
  fireEvent.change(select, { target: { value: 'some' } })
  const list = within(screen.getByRole('group', { name: 'Objekte' }))
  expect(list.getByRole('button', { name: 'Haus A' }).getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(list.getByRole('button', { name: 'Haus A' }))
  expect(await screen.findByText('Wählen Sie oben in der Liste „Objekte“ (unter „Filter“) mindestens ein Objekt.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Drucken' })).toBeNull()
  fireEvent.click(list.getByRole('button', { name: 'Haus B' }))
  await waitFor(() => expect(select.selectedOptions[0]?.textContent).toBe('Mehrere (1)'))
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  expect(asked.at(-1)).toContain('property=objekt-2')
})

test('ein Haus mit wenigen Zeilen: Auch mit eigenem Jahr oder fremdem Filter erscheinen weder „Filter“ noch „Gruppieren nach“', async () => {
  renderReport(CostsByUnitReport, { filter: { time: { kind: 'year', year: YEAR - 1 }, filters: ['free:yes'] } })
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR - 1}` }, SLOW)
  // Das Jahr zeigt das Feld darüber, zurück geht es über „Alle zurücksetzen“
  expect(screen.queryByRole('button', { name: /^Jahr/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Alle zurücksetzen' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Filter( \(\d+\))?$/ })).toBeNull()
  expect(screen.queryByRole('combobox', { name: 'Gruppieren nach' })).toBeNull()
})

test('Jahr gewechselt: Bis zur Antwort bleiben Filterbereich und Knöpfe stehen, die Ausgabe ist gesperrt', async () => {
  let release = () => {}
  properties = [property('objekt-2', 'Haus B')]
  renderReport(CostsByUnitReport, { filter: { filters: ['alloc:no'] } })
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Filter (1)' }))
  const chips = () => within(screen.getByRole('group', { name: 'Kosten' })).getAllByRole('button').map((b) => text(b))
  const before = chips()
  hold = new Promise((ok) => { release = ok })
  fireEvent.change(screen.getByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: String(YEAR - 1) } })
  expect(chips()).toEqual(before)
  expect((screen.getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(true)
  await act(async () => { release(); await hold })
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR - 1}` }, SLOW)
  expect((screen.getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false)
})

test('mehr als ein Objekt: Der Dateiname nennt auch das gewählte; nach Kostenart steht sie in der Datei', async () => {
  two()
  renderReport(CostsByUnitReport, { filter: { groups: { costsByUnit: 'category' } } })
  await screen.findByRole('table', { name: 'Summe je Kostenart' }, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text).toMatch(/;Summe \(EUR\);Kostenart\r\n/))
  expect(saved[0]?.name).toBe(`Kosten-je-Wohnung-Haus-A-${YEAR}.csv`)
})

test('das Jahr der Vorgabe zu wählen setzt nichts; Objekte stehen im Filterbereich zuerst, nach Namen', async () => {
  properties = [property('objekt-2', 'Zeile'), property('objekt-1', 'Haus A'), property('objekt-3', 'Anger')]
  renderReport(CostsByUnitReport)
  await screen.findByRole('table', { name: `Kosten je Wohnung ${YEAR}` }, SLOW)
  const year = screen.getByRole('combobox', { name: 'Kalenderjahr' }) as HTMLSelectElement
  expect(year.selectedOptions[0]?.textContent).toBe(`${YEAR} (Vorgabe)`)
  fireEvent.change(year, { target: { value: String(YEAR - 1) } })
  fireEvent.change(year, { target: { value: String(YEAR) } })
  expect(storedFilter().time).toEqual({ kind: 'default' })
  expect(screen.queryByRole('button', { name: 'Alle zurücksetzen' })).toBeNull()
  fireEvent.change(screen.getByRole('combobox', { name: 'Objekte' }), { target: { value: 'some' } })
  const [first] = [...document.querySelectorAll('[data-filter-panel] [role="group"]')]
  expect(first?.getAttribute('aria-label')).toBe('Objekte')
  expect(within(first as HTMLElement).getAllByRole('button').map((b) => b.textContent)).toEqual(['Anger', 'Haus A', 'Zeile'])
})

test('„Erneut versuchen“ gibt den Fokus an den Titel des Berichts', async () => {
  two()
  broken = new Set(['objekt-2'])
  renderReport(CostsByUnitReport, { filter: { properties: { kind: 'all' } } })
  const button = await screen.findByRole('button', { name: 'Erneut versuchen' }, SLOW)
  button.focus()
  broken = new Set()
  fireEvent.click(button)
  await screen.findByText('Summe über 2 Objekte', {}, SLOW)
  expect(document.activeElement?.textContent).toBe('Kosten je Wohnung')
})
