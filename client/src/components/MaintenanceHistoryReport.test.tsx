// @vitest-environment jsdom
// Bericht „Instandhaltung je Objekt“ (#1110): aus der Kachel unter „Was kostet mein Haus?“ geöffnet, lädt das Fenster
// die Zahlen des Servers für das gewählte Objekt, zeigt Diagramm, die Tabellen je Jahr und je Einheit, das Mittel ohne
// Empfehlung und die Arbeiten; druckt ein Blatt und speichert die CSV. Seit #1144 über mehrere Objekte und Jahre, mit Filter.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import Berichte from '../pages/Berichte'
import type { MaintenanceHistory } from '../../../shared/maintenanceHistory.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = []
const TAX = { amountCents: 140000, privateCents: 20000, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: 120000 }
const HISTORY: MaintenanceHistory = {
  propertyId: 'p1', propertyName: 'Lindenweg', toYear: 2026, cappedFrom: null, areaM2: 80,
  rows: [{ unitId: 'u1', name: 'EG', areaM2: 80 }, { unitId: null, name: 'Ganzes Haus', areaM2: 80 }],
  years: [
    {
      year: 2025, ok: true, cells: [80000, 60000], totalCents: 140000, fromWorksCents: 80000, tax: TAX,
      groups: [{ unitId: 'u1', works: [{ id: 'w1', doneOn: '2025-05-10', kind: 'repair', contractor: 'Sanitär Muster', description: null }],
        items: [{ costItemId: 'c1', description: 'Bad EG', category: 'Nicht umlagefähig', vendor: null, amountCents: 80000 }], amountCents: 80000 }],
      unpriced: [],
    },
    { year: 2026, ok: true, cells: [0, 0], totalCents: 0, fromWorksCents: 0, groups: [], tax: { ...TAX, amountCents: 0, privateCents: 0, deductibleCents: 0 },
      unpriced: [{ unitId: null, work: { id: 'w2', doneOn: '2026-03-01', kind: 'repair', contractor: 'Hausmeister', description: null }, reason: 'noCostItem' }] },
  ],
  average: { fromYear: 2025, toYear: 2025, years: 1, skipped: [], endedIn: null, cells: [{ avgCents: 80000, perM2Cents: 1000 }, { avgCents: 60000, perM2Cents: 750 }], total: { avgCents: 140000, perM2Cents: 1750 } },
}

let calls: string[] = []
let history: MaintenanceHistory = HISTORY
let properties: Property[] = [PROPERTY]
let saved: { blob: Blob; name: string }[] = []
beforeEach(() => {
  calls = []
  saved = []
  properties = [PROPERTY]
  history = HISTORY
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json(properties)
    if (u.pathname === '/api/maintenance-history') return u.searchParams.get('property') === 'kaputt' ? new Response(JSON.stringify({ error: 'Lesefehler.' }), { status: 500, headers: { 'content-type': 'application/json' } }) : json(history)
    if (u.pathname === '/api/units') return json(UNITS)
    return json([])
  })
  let last: Blob | null = null
  URL.createObjectURL = vi.fn((b: Blob) => { last = b; return 'blob:x' }) as typeof URL.createObjectURL
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { if (last) saved.push({ blob: last, name: this.download }) })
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
  const section = (await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })).closest('section') ?? expect.fail('Abschnitt fehlt')
  const tile = within(section as HTMLElement).getByRole('heading', { name: 'Instandhaltung je Objekt', level: 3 }).closest('li') ?? expect.fail('Kachel fehlt')
  fireEvent.click(within(tile as HTMLElement).getByRole('button', { name: /^Ansehen/ }))
  return screen.findByRole('region', { name: 'Instandhaltung je Objekt' })
}

const text = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ').replace(/\u00ad/g, '')

test('Kachel öffnet das Fenster: Diagramm, je Jahr mit Werbungskosten und Grund, je Einheit mit Mittel, Arbeiten ohne Betrag', async () => {
  const drawer = await open()
  const years = await within(drawer).findByRole('table', { name: /je Jahr/ })
  expect(calls.some((c) => c.startsWith('/api/maintenance-history?property=p1'))).toBe(true)
  expect(within(drawer).getByRole('img', { name: /^Erhaltung im Verlauf/ })).toBeTruthy()
  expect(text(years)).toContain('Werbungskosten 1.200,00 €: 200,00 € selbst genutzt.')
  // Integrationsdurchsicht 0.28 (C3): welche Fläche je m² nimmt, und dass sie von „Betriebskosten je m²“ abweicht
  expect(within(drawer).getByText(/Je m² mit der heutigen Fläche aller Einheiten des Objekts, anders als „Betriebskosten je m² im Verlauf“/)).toBeTruthy()
  const units = within(drawer).getByRole('table', { name: /je Einheit/ })
  const eg = within(units).getAllByRole('row').find((r) => text(r).startsWith('EG')) ?? expect.fail('Zeile EG fehlt')
  const cells = within(eg).getAllByRole('cell')
  expect(cells.map((c) => c.getAttribute('data-label'))).toEqual(['Fläche', '2025', '2026', 'Mittel je Jahr', 'je m² und Jahr'])
  expect(text(cells[1] ?? eg)).toBe('800,00 €')
  expect(text(drawer)).toContain('Eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage.')
  // Alle nicht umlagefähigen Kosten zählen, auch Verwaltung; eine als Betriebskosten gebuchte Wartung ohne Betrag
  expect(text(drawer)).toContain('auch Verwaltung')
  expect(text(drawer)).toContain('Eine als Betriebskosten gebuchte Wartung steht ohne Betrag.')
  // Die Arbeiten je Jahr, eine ohne Kostenposition ohne Betrag
  expect(text(drawer)).toContain('Reparatur am 10.05.2025 Sanitär Muster')
  expect(text(drawer)).toContain('ohne Betrag: ohne Kostenposition')
})

test('Drucken hängt das Blatt an body, die CSV entsteht in der Seite', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Jahr/ })
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  const sheet = await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(text(sheet)).toContain('Lindenweg')
  expect(text(sheet)).toContain('Reparatur am 10.05.2025')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('instandhaltung-Lindenweg.csv')
  expect((await saved[0]?.blob.text())?.split('\r\n')[1]).toBe('2025;EG;80;800,00;800,00;10,00;;Reparatur am 10.05.2025 Sanitär Muster;')
})

test('ohne Erhaltung und Arbeit ein Satz statt Tabelle, kein Drucken und keine CSV', async () => {
  history = { ...HISTORY, years: [], average: null }
  const drawer = await open()
  expect(await within(drawer).findByText(/noch keine Erhaltung bezahlt/)).toBeTruthy()
  expect(within(drawer).queryByRole('button', { name: 'Drucken' })).toBeNull()
  expect(within(drawer).queryByRole('button', { name: 'Als CSV exportieren' })).toBeNull()
})

test('Druckbreite: Text aus Eingaben in den Arbeiten bricht um, „ohne Betrag“ in der Spalte Betrag ebenso', async () => {
  // print-width-check, Fall `instandhaltung`: ein Wort ohne Trennstelle in der Beschreibung einer Position machte das Blatt
  // breiter als A4 quer, und die Notbremse griff
  const long = 'Wartungsvertragsverlängerungsvereinbarungsnachtrag'
  const [y2025, y2026] = HISTORY.years
  if (!y2025?.ok || !y2026) return expect.fail('Jahre fehlen')
  history = { ...HISTORY, years: [{ ...y2025, groups: y2025.groups.map((g) => ({ ...g, items: g.items.map((it) => ({ ...it, description: `Bad ${long}` })) })) }, y2026] }
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Jahr/ })
  const print = within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement
  await waitFor(() => expect(print.disabled).toBe(false))
  fireEvent.click(print)
  const sheet = await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))
  const items = [...sheet.querySelectorAll('td')].find((c) => text(c).includes('Bad')) ?? expect.fail('Zelle fehlt')
  expect(items.textContent).toContain('\u200b')
  expect(text(items).replace(/\u200b/g, '')).toBe(`Bad ${long}`)
  const unpriced = [...sheet.querySelectorAll('td')].find((c) => text(c).startsWith('ohne Betrag')) ?? expect.fail('Zelle fehlt')
  expect(unpriced.classList.contains('wraps')).toBe(true)
})

test('alle Objekte: Summe je Objekt, je Objekt ein Abschnitt; ein Objekt, das nicht lädt, nennen Seite, Blatt, Dateiname und Meldung', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafen' }, { ...PROPERTY, id: 'kaputt', name: 'Garagen' }]
  const drawer = await open()
  await within(drawer).findByRole('table', { name: 'Instandhaltung je Objekt: je Jahr' })
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  const summary = await within(drawer).findByRole('table', { name: /Summe je Objekt/ })
  expect(within(summary).getAllByRole('row').slice(1).map(text)).toEqual([
    'LindenwegMittel 2025.80 m²1.400,00 €1.400,00 €17,50 €/m²', 'HafenMittel 2025.80 m²1.400,00 €1.400,00 €17,50 €/m²', 'Summe über 2 Objekte160 m²2.800,00 €2.800,00 €17,50 €/m²',
  ])
  expect(within(drawer).getByText('Alle Summen ohne Garagen (nicht geladen).')).toBeTruthy()
  // Die Arbeiten je Objekt erst beim Aufklappen
  const second = within(drawer).getByRole('region', { name: 'Hafen' })
  expect(within(second).queryByRole('table', { name: /Arbeiten und Positionen/ })).toBeNull()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  const sheet = await waitFor(() => document.querySelector('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(text(sheet.querySelector('.overview-head') ?? sheet)).toContain('Nicht geladenGaragen')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('instandhaltung-Alle-Objekte-unvollständig.csv')
  expect(screen.getByText(/Nicht dabei: Garagen \(nicht geladen\)/)).toBeTruthy()
})

test('Jahre wählen und zurück: nur Auswahl, kein neuer Abruf; ein Jahr ohne Zahlen nennt es', async () => {
  const drawer = await open()
  await within(drawer).findByRole('table', { name: /je Jahr/ })
  const loads = calls.length
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: '2025' } })
  expect(within(within(drawer).getByRole('table', { name: /je Jahr/ })).getAllByRole('row')).toHaveLength(2)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe('instandhaltung-Lindenweg-2025.csv')
  expect(calls.length).toBe(loads)
})

test('ein Merkmal, das der Bericht nicht kennt, steht grau da und lässt nichts weg', async () => {
  sessionStorage.setItem('mietfuchs.berichte.filter', JSON.stringify({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: ['alloc:yes'] }))
  const drawer = await open()
  expect(text(await within(drawer).findByRole('table', { name: /je Jahr/ }))).toContain('1.400,00 €')
  expect(within(drawer).getByRole('button', { name: /Betriebskosten.*gilt hier nicht/ })).toBeTruthy()
})
