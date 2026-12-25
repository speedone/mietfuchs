// @vitest-environment jsdom
// Belegung der Einheiten (#886), seit #1128 der Bericht `occupancy` der Seite „Berichte“: Stand heute, Filter und die
// Mieter je Einheit; „alle Objekte“ nur ab zwei Objekten, ohne archivierte.
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderReport } from '../testing/reportPage'
import type { ReportFilter } from '../reportFilter'
import OccupancyReport from './OccupancyReport'
import type { Property, Tenancy, Unit } from '../types'

const property = (id: string, name: string, extra: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...extra })
const unit = (id: string, propertyId: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId, name: `Whg ${id}`, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})

let properties: Property[]
let asked: string[]
const UNITS: Record<string, Unit[]> = {
  p1: [unit('A', 'p1', { kind: 'wohnung' }), unit('G', 'p1', { kind: 'stellplatz', name: 'Garage 1' }), unit('B', 'p1')],
  p2: [unit('C', 'p2', { kind: 'wohnung' })],
  p3: [unit('D', 'p3')],
}
const TENANCIES: Record<string, Tenancy[]> = {
  p1: [
    tenancy('alt', 'A', '2015-01-01', '2020-12-31', { baseRents: [{ from: '2015-01', monthlyCents: 50000 }] }),
    tenancy('jetzt', 'A', '2021-01-01', null, { baseRents: [{ from: '2021-01', monthlyCents: 65000 }] }),
    tenancy('g', 'G', '2010-01-01', '2020-06-30'),
  ],
  p2: [tenancy('c', 'C', '2020-01-01', null)],
  p3: [],
}

beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  asked = []
  sessionStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 12, 12))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path, query = ''] = String(url).split('?')
    const id = new URLSearchParams(query).get('property') ?? ''
    if (path === '/api/properties') return json(properties)
    if (path === '/api/units') {
      asked.push(String(url))
      if (id === 'kaputt') return new Response(JSON.stringify({ error: 'Objekt nicht lesbar.' }), { status: 500, headers: { 'content-type': 'application/json' } })
      return json(UNITS[id] ?? [])
    }
    if (path === '/api/tenancies') return json(TENANCIES[id] ?? [])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const close = vi.fn()
const openReport = (filter?: Partial<ReportFilter>) => {
  renderReport(OccupancyReport, { onClose: close, ...(filter ? { filter } : {}) })
  return screen.findByRole('region', { name: 'Belegung' })
}
const text = (el: HTMLElement) => (el.textContent ?? '').replace(/ /g, ' ')

test('ein Objekt: Stand heute je Einheit, Art nur, wo gewählt; Mieter je Einheit aufklappbar, neueste zuerst', async () => {
  const drawer = await openReport()
  const table = await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  const rows = within(table).getAllByRole('row').slice(1)
  expect(text(rows[0] as HTMLElement)).toContain('Whg A')
  expect(text(rows[0] as HTMLElement)).toContain('Wohnung')
  expect(text(rows[0] as HTMLElement)).toContain('vermietet an Mieter jetzt seit 01.01.2021')
  expect(text(rows[1] as HTMLElement)).toContain('frei seit 01.07.2020')
  expect(text(rows[1] as HTMLElement)).toContain('Stellplatz oder Garage')
  expect(text(rows[2] as HTMLElement)).toContain('frei')
  expect((rows[2] as HTMLElement).querySelector('td[data-label="Art"]')?.textContent).toBe('')
  const toggle = within(rows[0] as HTMLElement).getByRole('button', { name: 'Mieter (2)' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  const history = within(drawer).getByRole('table', { name: 'Mieter von Whg A' })
  const lines = within(history).getAllByRole('row').slice(1).map((r) => text(r))
  expect(lines[0]).toContain('Mieter jetzt')
  expect(lines[0]).toContain('seit 01.01.2021')
  expect(lines[0]).toContain('650,00 €')
  expect(lines[1]).toContain('Mieter alt')
  expect(lines[1]).toContain('01.01.2015 bis 31.12.2020')
  expect(lines[1]).toContain('500,00 €')
  expect(asked).toEqual(['/api/units?property=p1'])
})

test('Filter aus der gemeinsamen Leiste: nur freie, nach Nutzungsart; ohne Treffer ein Satz mit dem Weg zurück', async () => {
  const drawer = await openReport({ filters: ['free:yes'] })
  const table = await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  expect(within(table).getAllByRole('row').slice(1).map((r) => text(r))).toEqual([expect.stringContaining('Garage 1'), expect.stringContaining('Whg B')])
  fireEvent.click(within(drawer).getByRole('button', { name: 'Filter (1)' }))
  fireEvent.click(within(within(drawer).getByRole('group', { name: 'Nutzungsart' })).getByRole('button', { name: /^Stellplatz oder Garage/ }))
  expect(within(drawer).getAllByRole('row').slice(1).map((r) => text(r))).toEqual([expect.stringContaining('Garage 1')])
  cleanup()
  const empty = await openReport({ filters: ['usage:gewerbe'] })
  expect(await within(empty).findByText('Zu dieser Auswahl gibt es keine Einheit.')).toBeTruthy()
  // Ein Weg zurück, nicht zwei
  expect(within(empty).queryByRole('button', { name: 'Filter zurücksetzen' })).toBeNull()
  fireEvent.click(within(empty).getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(await within(empty).findByRole('table', { name: 'Belegung, Haus Eins' })).toBeTruthy()
})

test('ein Haus mit wenigen Einheiten, alles Wohnungen: nur Drucken und CSV, kein Filter, auch der Text nennt keinen; das Blatt nennt Fläche und Kaltmiete', async () => {
  const mixed = UNITS.p1 ?? []
  UNITS.p1 = mixed.map((u) => (u.id === 'G' ? unit('G', 'p1', { name: 'Whg G' }) : u))
  onTestFinished(() => { UNITS.p1 = mixed })
  vi.stubGlobal('print', () => {})
  const drawer = await openReport()
  await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  expect(within(drawer).queryByRole('button', { name: /^Filter/ })).toBeNull()
  expect(within(drawer).queryAllByRole('combobox')).toEqual([])
  expect(text(drawer)).not.toContain('Filter')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.list-print')).not.toBeNull())
  const sheet = text(document.querySelector('.list-print') as HTMLElement).replace(/\u00a0/g, ' ')
  expect(sheet).toContain('ObjektHaus EinsStandheute, 12.12.2026')
  expect(sheet).toContain('Whg AWohnung50 m²vermietet an Mieter jetzt seit 01.01.2021650,00 €')
  expect(sheet).toContain('Gesamt: 3 Einheiten, 2 frei')
})

// #991 Schritt 3: Ab zwei Objekten wählt der Bericht „Alle Objekte“ (Ansicht, kein Entwurf).
const allObjects = async () => {
  const drawer = await openReport()
  fireEvent.change(within(drawer).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  return drawer
}

test('ab zwei Objekten: „Alle Objekte“ im Bericht lädt jedes nicht archivierte Objekt, je Objekt eine Tabelle', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei'), property('p3', 'Altbau', { archivedOn: '2025-01-01' })]
  const drawer = await allObjects()
  expect(await within(drawer).findByRole('table', { name: 'Belegung, Haus Zwei' })).toBeTruthy()
  expect(within(drawer).getByRole('table', { name: 'Belegung, Haus Eins' })).toBeTruthy()
  expect(within(drawer).queryByRole('table', { name: 'Belegung, Altbau' })).toBeNull()
  expect([...new Set(asked)].sort()).toEqual(['/api/units?property=p1', '/api/units?property=p2'])
})

test('Durchsicht: ein Objekt, das sich nicht laden lässt, steht mit Satz da; die übrigen bleiben', async () => {
  properties = [property('p1', 'Haus Eins'), property('kaputt', 'Haus Kaputt')]
  const drawer = await allObjects()
  expect(await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })).toBeTruthy()
  const broken = within(drawer).getByRole('region', { name: 'Haus Kaputt' })
  expect(text(broken)).toContain('Objekt nicht lesbar.')
})

test('Durchsicht: „Mieter (n)“ nennt für Vorleser die Einheit', async () => {
  const drawer = await openReport()
  await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  const buttons = within(drawer).getAllByRole('button', { name: /^Mieter \(/ })
  expect(buttons.map((b) => b.getAttribute('aria-describedby') && document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent)).toEqual(['Whg A', 'Garage 1'])
})

test('mit einem Objekt gibt es keine Wahl „Objekte“ im Bericht', async () => {
  const drawer = await openReport()
  expect(within(drawer).queryByRole('combobox', { name: 'Objekte' })).toBeNull()
})

test('kleines Haus: Beim Leeren der Wohnfläche bleibt der offene Filterbereich stehen, der Fokus im Feld', async () => {
  const drawer = await openReport({ ranges: { area: { from: '40', to: '' } } })
  fireEvent.click(await within(drawer).findByRole('button', { name: 'Filter (1)' }))
  const field = within(drawer).getByRole('textbox', { name: 'Wohnfläche von, in m²' })
  field.focus()
  fireEvent.change(field, { target: { value: '' } })
  expect(document.activeElement).toBe(within(drawer).getByRole('textbox', { name: 'Wohnfläche von, in m²' }))
})

// #1276
const spaces = (el: HTMLElement) => text(el).replace(/\u00a0/g, ' ')
const withParking = () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const [path, query = ''] = String(url).split('?')
    const id = new URLSearchParams(query).get('property') ?? ''
    const body = path === '/api/properties' ? properties : path === '/api/settings' ? { vatStatus: [{ from: '2020-01-01', status: 'regular' }] }
      : path === '/api/units' ? [...(UNITS[id] ?? []), unit('S', 'p1', { kind: 'stellplatz', name: 'Hof 2' })]
        : path === '/api/tenancies' ? [
          tenancy('jetzt', 'A', '2021-01-01', null, { baseRents: [{ from: '2021-01', monthlyCents: 65000 }], parking: 'separate', parkingLabel: 'Garage 1', parkingRents: [{ from: '2021-01', monthlyCents: 5000 }] }),
          tenancy('fremd', 'S', '2024-01-01', null, { baseRents: [{ from: '2024-01', monthlyCents: 6000 }], vat: [{ from: '2024-01', treatment: 'parking', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null, amountsBasis: 'net' }] }),
        ] : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
}
test('#1276: Die Miete steht ohne Aufklappen in der Liste, mit Stellplatz und Umsatzsteuer; frei bleibt leer', async () => {
  withParking()
  const drawer = await openReport()
  const table = await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  const rents = within(table).getAllByRole('row').slice(1).map((r) => spaces(r.querySelector('td[data-label="Kaltmiete heute"]') as HTMLElement))
  expect(rents).toEqual(['650,00 €Stellplatz: 50,00 €', '', '', '60,00 €zzgl. 11,40 € Umsatzsteuer'])
  expect(within(table).queryByText(/Stellplatz „Garage 1“$/)).toBeNull()
})
test('#1276: Filter „Stellplatz oder Garage“ zeigt freie und vermietete, auch den Posten an der Wohnung; gleiche Namen fallen auf', async () => {
  withParking()
  const drawer = await openReport({ filters: ['usage:stellplatz'] })
  const table = await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  const rows = within(table).getAllByRole('row').slice(1).map((r) => spaces(r))
  expect(rows).toHaveLength(3)
  expect(rows[0]).toContain('heißt wie der Stellplatz am Mietverhältnis von Mieter jetzt (Whg A): Ist es derselbe, ist er nicht frei; zuordnen können Sie ihn am Mietverhältnis')
  expect(rows[1]).toContain('Hof 2')
  expect(rows[2]).toBe('Stellplatz „Garage 1“am Mietverhältnis: Whg AStellplatz oder Garagevermietet an Mieter jetzt seit 01.01.202150,00 €Stellplatzmiete')
})

// Durchsicht #1276
test('S2: ein kleines Haus mit Wohnung und Garage bekommt den Filter, auf den der Text verweist', async () => {
  const drawer = await openReport()
  await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  expect(text(drawer)).toContain('mit dem Filter „Stellplatz oder Garage“')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Filter' }))
  expect(within(within(drawer).getByRole('group', { name: 'Nutzungsart' })).getByRole('button', { name: 'Stellplatz oder Garage (1)' })).toBeTruthy()
})
test('S1: Einheiten ohne Art und Fläche stehen als Hinweis da, auch wenn der Filter nichts findet; der Filter ist wählbar', async () => {
  const mixed = UNITS.p1 ?? []
  UNITS.p1 = [unit('A', 'p1', { kind: 'wohnung' }), unit('H', 'p1', { name: 'Stellplatz Hof', areaM2: 0 })]
  onTestFinished(() => { UNITS.p1 = mixed })
  const drawer = await openReport()
  await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  expect(text(drawer)).not.toContain('Ohne gewählte Art')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Filter' }))
  fireEvent.click(within(drawer).getByRole('button', { name: /^Stellplatz oder Garage/ }))
  expect(within(drawer).queryByRole('table')).toBeNull()
  expect(text(drawer)).toContain('Ohne gewählte Art und ohne Fläche, deshalb nicht dabei: Stellplatz Hof. Ist es ein Stellplatz, wählen Sie das')
  expect(text(drawer)).toContain('Zu dieser Auswahl gibt es keine Einheit.')
})
test('S3, K3: Der Chip zählt nur laufende Posten und keinen, der in der Zeile eines Stellplatzes steht', async () => {
  const [units, tenancies] = [UNITS.p1 ?? [], TENANCIES.p1 ?? []]
  UNITS.p1 = [unit('A', 'p1', { kind: 'wohnung' }), unit('G', 'p1', { kind: 'stellplatz', name: 'Garage 1' })]
  TENANCIES.p1 = [
    tenancy('a', 'A', '2021-01-01', '2026-12-31', { parking: 'included', parkingLabel: 'Hof 7' }), tenancy('b', 'A', '2027-01-01', null, { parking: 'included', parkingLabel: 'Hof 7' }),
    tenancy('g', 'G', '2021-01-01', null, { parking: 'included', parkingLabel: 'Hof 8' }),
  ]
  onTestFinished(() => { UNITS.p1 = units; TENANCIES.p1 = tenancies })
  const drawer = await openReport({ filters: ['usage:stellplatz'] })
  await within(drawer).findByRole('table', { name: 'Belegung, Haus Eins' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Filter (1)' }))
  expect(within(within(drawer).getByRole('group', { name: 'Nutzungsart' })).getByRole('button', { name: 'Stellplatz oder Garage (2)' })).toBeTruthy()
})
