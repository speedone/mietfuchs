// @vitest-environment jsdom
// Gespeicherte Ansichten auf der Seite „Berichte“ (#1147): speichern, öffnen, ändern, umbenennen, löschen, und was dabei schiefgehen
// kann. Der Bericht dahinter ist „Leerstand und Mietausfall“ (Jahr, Filter), wie in Berichte.test.tsx mit leerer Antwort.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, SavedReportView, Tenancy, Unit } from '../../../shared/types.ts'
import type { VacancyReport } from '../../../shared/vacancy.ts'
import { UIProvider } from '../components/feedback'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Berichte from './Berichte'

const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = [{ id: 't1', unitId: 'u1', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }]
const VIEW: SavedReportView = { id: 'v1', name: 'Leerstand gesamt', report: 'vacancy', settings: { v: 1, properties: { kind: 'all' }, time: { kind: 'year', year: 2024 }, filters: [] } }
const YEAR = new Date().getFullYear()

let properties: Property[]
let views: SavedReportView[]
let sent: { method: string; url: string; body: Record<string, unknown> }[]
let refuse: { status: number; body: unknown } | null
beforeEach(() => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  views = []
  sent = []
  refuse = null
  sessionStorage.clear()
  localStorage.clear()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = String(url).split('?')[0] ?? ''
    const method = init?.method ?? 'GET'
    if (path === '/api/properties') return json(properties)
    if (path.startsWith('/api/report-views')) {
      if (method === 'GET') return json(views)
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ method, url: path, body })
      if (refuse) return json(refuse.body, refuse.status)
      if (method === 'POST') { const v = { id: 'neu', ...body } as unknown as SavedReportView; views = [...views, v]; return json(v, 201) }
      const id = path.split('/').at(-1)
      const old = views.find((v) => v.id === id)
      if (method === 'DELETE') { views = views.filter((v) => v.id !== id); return json({ ok: true }) }
      const { ifUnchanged: _seen, ...rest } = body
      const next = { ...old, ...rest } as SavedReportView
      views = views.map((v) => (v.id === id ? next : v))
      return json(next)
    }
    if (path.startsWith('/api/vacancy/')) {
      const year = Number(path.slice(13, 17))
      const id = new URLSearchParams(String(url).split('?')[1] ?? '').get('property') ?? ''
      return json({ propertyId: id, propertyName: id, year, window: { from: `${year}-01-01`, to: `${year}-12-31` }, daysInYear: 365, units: [], arrears: [], arrearsAsOf: `${year}-12-31`, arrearsError: null, totals: { lostRentCents: 0, arrearsCents: 0 } } satisfies VacancyReport)
    }
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const page = async (): Promise<void> => {
  render(<PeriodProvider><PropertyProvider><UIProvider><main><Berichte units={UNITS} tenancies={TENANCIES} onNavigate={() => {}} /></main></UIProvider></PropertyProvider></PeriodProvider>)
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
}
const openVacancy = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Ansehen (Leerstand und Mietausfall)' }))
  return screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
}
const openSaved = async (name = VIEW.name) => {
  fireEvent.click(await screen.findByRole('button', { name: `Ansehen (${name})` }))
  return screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
}
const saveButton = (report: HTMLElement) => within(report).findByRole('button', { name: 'Ansicht speichern' })
const dialog = () => screen.findByRole('dialog')
const field = (box: HTMLElement, name: RegExp) => within(box).getByRole('combobox', { name }) as HTMLSelectElement
const typeName = (box: HTMLElement, value: string) => fireEvent.change(within(box).getByRole('textbox', { name: /^Name/ }), { target: { value } })

test('ohne Ansicht steht auf der Seite nichts davon; im Bericht ein Knopf', async () => {
  await page()
  const report = await openVacancy()
  await saveButton(report)
  expect(within(report).queryByRole('group', { name: 'Gespeicherte Ansicht' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(screen.queryByRole('heading', { name: 'Gespeicherte Ansichten' })).toBeNull()
})

test('speichern: Vorgabe ist das Jahr der Seitenleiste und dieses Objekt, beides in einem Satz; danach steht die Ansicht oben', async () => {
  await page()
  const report = await openVacancy()
  fireEvent.click(await saveButton(report))
  const box = await dialog()
  expect(field(box, /^Zeitraum/).selectedOptions[0]?.textContent).toMatch(/^Jeweils das Jahr der Seitenleiste \(gerade \d{4}\)$/)
  expect(box.textContent).toContain('Sie zeigt das Jahr, das beim Öffnen in der Seitenleiste gewählt ist, also das, an dem Sie gerade arbeiten.')
  expect(field(box, /^Objekt/).selectedOptions[0]?.textContent).toBe('Immer Haus Eins')
  typeName(box, '  Leerstand   Haus Eins ')
  fireEvent.click(within(box).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toEqual({ method: 'POST', url: '/api/report-views', body: { name: 'Leerstand Haus Eins', report: 'vacancy', settings: { v: 1, properties: { kind: 'some', items: [{ id: 'p1', name: 'Haus Eins' }] }, time: { kind: 'default' }, filters: [] } } })
  const row = await screen.findByRole('group', { name: 'Gespeicherte Ansicht' })
  expect(row.textContent).toBe('Ansicht Leerstand Haus Eins')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement?.hasAttribute('data-report-title')).toBe(true))
  expect(screen.queryByRole('button', { name: 'Ansicht speichern' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(await screen.findByRole('heading', { name: 'Gespeicherte Ansichten', level: 2 })).toBeTruthy()
  expect(screen.getByText('Leerstand und Mietausfall · Haus Eins · Jahr der Seitenleiste')).toBeTruthy()
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ansehen (Leerstand Haus Eins)' })))
})

test('ein im Bericht gewähltes Jahr wird als festes vorgeschlagen; mit einem Haus fragt niemand nach dem Objekt', async () => {
  properties = [property('p1', 'Haus Eins')]
  await page()
  const report = await openVacancy()
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: String(YEAR - 3) } })
  fireEvent.click(await saveButton(report))
  const box = await dialog()
  expect(field(box, /^Zeitraum/).selectedOptions[0]?.textContent).toBe(`Immer ${YEAR - 3}`)
  expect(within(box).queryByRole('combobox', { name: /^Objekt/ })).toBeNull()
  fireEvent.change(field(box, /^Zeitraum/), { target: { value: 'moving' } })
  typeName(box, 'Leerstand')
  fireEvent.click(within(box).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]?.body.settings).toEqual({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [] }))
  // Der Bericht zeigt danach, was gespeichert ist
  await waitFor(() => expect((within(report).getByRole('combobox', { name: 'Kalenderjahr' }) as HTMLSelectElement).value).not.toBe(String(YEAR - 3)))
  expect((await screen.findByRole('group', { name: 'Gespeicherte Ansicht' })).textContent).toBe('Ansicht Leerstand')
})

test('Name fehlt, ist zu lang oder schon vergeben: Meldung am Feld, nichts geht an den Server', async () => {
  views = [VIEW]
  await page()
  const report = await openVacancy()
  fireEvent.click(await saveButton(report))
  const box = await dialog()
  for (const [value, text] of [['  ', /geben Sie der Ansicht einen Namen/], ['x'.repeat(81), /höchstens 80 Zeichen/], [' LEERSTAND  gesamt', /„Leerstand gesamt“ gibt es schon/]] as const) {
    typeName(box, value)
    fireEvent.click(within(box).getByRole('button', { name: 'Speichern' }))
    await waitFor(() => expect(within(box).getAllByText(text).length).toBeGreaterThan(0))
  }
  expect(sent).toEqual([])
})

test('öffnen: Objekte und Jahr der Ansicht gelten; ändern bietet „Änderungen speichern“ und die neue Ansicht an', async () => {
  views = [VIEW]
  await page()
  const report = await openSaved()
  expect(((await within(report).findByRole('combobox', { name: 'Kalenderjahr' })) as HTMLSelectElement).value).toBe('2024')
  expect((within(report).getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement).value).toBe('all')
  const row = within(report).getByRole('group', { name: 'Gespeicherte Ansicht' })
  expect(within(row).queryByRole('button')).toBeNull()
  fireEvent.change(within(report).getByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: '2023' } })
  expect(row.textContent).toContain('(geändert, nicht gespeichert)')
  expect(within(row).getByRole('button', { name: 'Als neue Ansicht speichern' })).toBeTruthy()
  fireEvent.click(within(row).getByRole('button', { name: 'Änderungen speichern' }))
  await waitFor(() => expect(sent).toEqual([{ method: 'PUT', url: '/api/report-views/v1', body: { settings: { ...VIEW.settings, time: { kind: 'year', year: 2023 } }, ifUnchanged: VIEW } }]))
  await waitFor(() => expect(within(row).queryByRole('button')).toBeNull())
  expect(await screen.findByText('Ansicht „Leerstand gesamt“ gespeichert: Leerstand und Mietausfall · Alle Objekte · immer 2023.')).toBeTruthy()
})

test('ein anderer Bericht aus seiner Kachel gehört nicht mehr zur Ansicht', async () => {
  views = [VIEW]
  await page()
  await openSaved()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Gespeicherte Ansichten' })
  const report = await openVacancy()
  await saveButton(report)
  expect(within(report).queryByRole('group', { name: 'Gespeicherte Ansicht' })).toBeNull()
})

test('zwei Fenster: abgelehnt, mit Satz und dem neuen Stand; die eigene Wahl bleibt', async () => {
  views = [VIEW]
  await page()
  const report = await openSaved()
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: '2023' } })
  views = [{ ...VIEW, name: 'Anders' }]
  refuse = { status: 409, body: { error: 'Die Ansicht wurde inzwischen geändert.', stale: true, current: views[0] } }
  fireEvent.click(within(report).getByRole('button', { name: 'Änderungen speichern' }))
  expect(await within(report).findByText(/Gespeichert wurde nichts/)).toBeTruthy()
  await waitFor(() => expect(within(report).getByRole('group', { name: 'Gespeicherte Ansicht' }).textContent).toContain('Ansicht Anders'))
  expect((within(report).getByRole('combobox', { name: 'Kalenderjahr' }) as HTMLSelectElement).value).toBe('2023')
})

test('gelöschtes Objekt: ein Satz im Bericht, die Auswahl springt nicht still auf das gewählte Objekt', async () => {
  views = [{ ...VIEW, settings: { ...VIEW.settings, properties: { kind: 'some', items: [{ id: 'weg', name: 'Verkauft' }] } } }]
  await page()
  const report = await openSaved()
  expect(await within(report).findByText(/„Verkauft“ gibt es nicht mehr\. Kein gewähltes Objekt ist übrig/)).toBeTruthy()
  expect((within(report).getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement).value).toBe('some')
  // Ohne ein Objekt gibt es nichts zu speichern
  expect(within(report).queryByRole('button', { name: 'Änderungen speichern' })).toBeNull()
  fireEvent.change(within(report).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  fireEvent.click(await within(report).findByRole('button', { name: 'Änderungen speichern' }))
  await waitFor(() => expect(within(report).queryByText(/gibt es nicht mehr/)).toBeNull())
})

test('unbekannter Bericht: kein „Ansehen“, aber der Grund und „Bearbeiten“', async () => {
  views = [{ ...VIEW, report: 'marsbericht' }]
  await page()
  expect(await screen.findByText(/^Diesen Bericht kennt diese Fassung/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: `Ansehen (${VIEW.name})` })).toBeNull()
  expect(screen.getByRole('button', { name: `✎ Bearbeiten: ${VIEW.name}` })).toBeTruthy()
})

test('umbenennen und löschen an der Ansicht, löschen mit Rückfrage', async () => {
  views = [VIEW]
  await page()
  fireEvent.click(await screen.findByRole('button', { name: `✎ Bearbeiten: ${VIEW.name}` }))
  const box = await dialog()
  typeName(box, 'Neuer Name')
  fireEvent.click(within(box).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]).toEqual({ method: 'PUT', url: '/api/report-views/v1', body: { name: 'Neuer Name', ifUnchanged: VIEW } }))
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Neuer Name' }))
  fireEvent.click(within(await dialog()).getByRole('button', { name: /^Löschen/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(sent.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/report-views/v1' }))
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Gespeicherte Ansichten' })).toBeNull())
})
