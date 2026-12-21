// @vitest-environment jsdom
// Seite „Auswertungen“ (#1099): Kacheln nach Fragen, je Kachel Titel, ein Satz, der Ort und ein Knopf, der in die
// vorhandene Ansicht springt. Was nicht zum Bestand passt, fehlt oder nennt den Grund statt des Knopfs.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Auswertungen from './Auswertungen'

const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = [{
  id: 't1', unitId: 'u1', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
}]

let properties: Property[] = []
let calls: string[] = []
beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  calls = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (String(url).split('?')[0] === '/api/properties') return json(properties)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (units: Unit[] = UNITS, tenancies: Tenancy[] = TENANCIES) => {
  const navigate = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Auswertungen units={units} tenancies={tenancies} onNavigate={navigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  return navigate
}
const tile = (title: string) => (screen.getByRole('heading', { name: title, level: 3 }).closest('li') ?? expect.fail(`Kachel ${title} fehlt`)) as HTMLElement

test('Fragen als Abschnitte, je Kachel ein Satz, der Ort und ein Knopf; die Seite lädt nichts außer den Objekten', async () => {
  page()
  await screen.findByRole('heading', { name: 'Auswertungen', level: 1 })
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Was kostet mein Haus?', 'Was ergibt die Abrechnung?', 'Zahlen die Mieter?', 'Wo ist Luft bei der Miete?', 'Wie ist belegt?', 'Steuer',
  ])
  const costs = within(tile('Kosten im Überblick und zum Vorjahr'))
  expect(costs.getByText(/^Die Kosten des Zeitraums nach Kostenart/)).toBeTruthy()
  expect(costs.getByRole('button', { name: 'Zu Kosten · Überblick & Vorjahr → (Kosten im Überblick und zum Vorjahr)' })).toBeTruthy()
  // Ein Objekt: ohne „Ergebnis aller Objekte“ und ohne die Rückstände über alle Objekte
  expect(screen.queryByRole('heading', { name: 'Ergebnis aller Objekte' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Mietrückstände' })).toBeNull()
  expect(calls.map((u) => u.split('?')[0])).toEqual(['/api/properties'])
})

test('der Knopf springt in Seite und Reiter bzw. öffnet das Fenster dort', async () => {
  const navigate = page()
  await screen.findByRole('heading', { name: 'Auswertungen', level: 1 })
  fireEvent.click(within(tile('Kosten je Wohnung')).getByRole('button'))
  expect(navigate).toHaveBeenLastCalledWith('kosten:wohnungen', undefined)
  fireEvent.click(within(tile('Ergebnis je Mieter')).getByRole('button'))
  expect(navigate).toHaveBeenLastCalledWith('abrechnung', { kind: 'drawer', drawer: 'tenantOverview' })
  fireEvent.click(within(tile('Belegung')).getByRole('button'))
  expect(navigate).toHaveBeenLastCalledWith('stammdaten:wohnungen', { kind: 'drawer', drawer: 'occupancy' })
  fireEvent.click(within(tile('Nachzahlungen und Guthaben aus Abrechnungen')).getByRole('button'))
  expect(navigate).toHaveBeenLastCalledWith('mietkonto:zahlungen', { kind: 'section', section: 'settlementClaims' })
  fireEvent.click(within(tile('Anlage V')).getByRole('button'))
  expect(navigate).toHaveBeenLastCalledWith('steuer', undefined)
})

test('zwei aktive Objekte: „Ergebnis aller Objekte“ und die Mietrückstände im Cockpit; ein archiviertes zählt nicht', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const navigate = page()
  await screen.findByRole('heading', { name: 'Ergebnis aller Objekte' })
  fireEvent.click(within(tile('Mietrückstände')).getByRole('button', { name: /^Zu Cockpit · Alle Objekte →/ }))
  expect(navigate).toHaveBeenLastCalledWith('cockpit', { kind: 'section', section: 'rentArrears' })
  cleanup()

  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei', { archivedOn: '2026-01-01' })]
  page()
  await screen.findByRole('heading', { name: 'Auswertungen', level: 1 })
  expect(screen.queryByRole('heading', { name: 'Ergebnis aller Objekte' })).toBeNull()
})

test('ohne Wohnung und Mietverhältnis: der Grund statt des Knopfs, keine gesperrten Knöpfe', async () => {
  page([], [])
  await screen.findByRole('heading', { name: 'Auswertungen', level: 1 })
  const byUnit = within(tile('Kosten je Wohnung'))
  expect(byUnit.getByText('Erst mit einer Wohnung in den Stammdaten.')).toBeTruthy()
  expect(byUnit.queryByRole('button')).toBeNull()
  expect(within(tile('Mieterhöhungen im Überblick')).getByText('Erst mit einem Mietverhältnis.')).toBeTruthy()
  expect(screen.getAllByRole('button').every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
})
