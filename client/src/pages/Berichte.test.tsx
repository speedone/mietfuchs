// @vitest-environment jsdom
// Seite „Berichte“ (#1099, bis #1128 „Auswertungen“): Kacheln nach Fragen, je Kachel Titel, ein Satz, der Ort und ein Knopf, der in die
// vorhandene Ansicht springt. Was nicht zum Bestand passt, fehlt oder nennt den Grund statt des Knopfs.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Berichte from './Berichte'
import { ViewJumpProvider, type ViewJump } from '../viewJump'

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

const page = (units: Unit[] = UNITS, tenancies: Tenancy[] = TENANCIES, jump: ViewJump | null = null, onJumpDone = () => {}) => {
  const navigate = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><ViewJumpProvider value={jump} onDone={onJumpDone}>
    <main><Berichte units={units} tenancies={tenancies} onNavigate={navigate} /></main>
  </ViewJumpProvider></UIProvider></PropertyProvider></PeriodProvider>)
  return navigate
}
const tile = (title: string) => (screen.getByRole('heading', { name: title, level: 3 }).closest('li') ?? expect.fail(`Kachel ${title} fehlt`)) as HTMLElement

test('Fragen als Abschnitte, je Kachel ein Satz, der Ort und ein Knopf; die Seite lädt nichts außer den Objekten', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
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
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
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
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  expect(screen.queryByRole('heading', { name: 'Ergebnis aller Objekte' })).toBeNull()
})

test('ohne Wohnung und Mietverhältnis: der Grund statt des Knopfs, keine gesperrten Knöpfe', async () => {
  page([], [])
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  const byUnit = within(tile('Kosten je Wohnung'))
  expect(byUnit.getByText('Erst mit einer Wohnung in den Stammdaten.')).toBeTruthy()
  expect(byUnit.queryByRole('button')).toBeNull()
  expect(within(tile('Mieterhöhungen im Überblick')).getByText('Erst mit einem Mietverhältnis.')).toBeTruthy()
  expect(screen.getAllByRole('button').every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
})

// #1128, Schritt 2: Ein Bericht öffnet sich in der Seite statt in einem Seitenfenster, über die ganze Breite; „← Alle
// Berichte“ führt zu den Kacheln zurück, der Fokus auf den Knopf der Kachel.
test('„Ansehen“ zeigt den Bericht in der Seite, „Alle Berichte“ führt zurück zur Kachel', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  fireEvent.click(within(tile('Leerstand und Mietausfall')).getByRole('button', { name: 'Ansehen (Leerstand und Mietausfall)' }))
  const report = await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(within(report).getByRole('heading', { name: 'Leerstand und Mietausfall', level: 2 }))
  // Die Kacheln stehen nicht daneben
  expect(screen.queryByRole('heading', { name: 'Was kostet mein Haus?' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(screen.queryByRole('region', { name: 'Leerstand und Mietausfall' })).toBeNull()
  expect(document.activeElement).toBe(within(tile('Leerstand und Mietausfall')).getByRole('button'))
})

test('ein Sprung „berichte:vacancy“ öffnet den Bericht und gilt dann als erledigt', async () => {
  const done = vi.fn()
  page(UNITS, TENANCIES, { tab: 'berichte', view: 'vacancy', seq: 1 }, done)
  expect(await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })).toBeTruthy()
  expect(done).toHaveBeenCalled()
})

// Durchsicht zu #1128 M1: Ein Wechsel von Objekt oder Zeitraum hängt die Seite neu ein; der offene Bericht bleibt (je
// Sitzung gemerkt wie die Reiter), „← Alle Berichte“ vergisst ihn.
test('der offene Bericht übersteht das neue Einhängen der Seite, „Alle Berichte“ vergisst ihn', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  fireEvent.click(within(tile('Leerstand und Mietausfall')).getByRole('button'))
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  cleanup()
  page()
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  cleanup()
  page()
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
})

// Durchsicht zu #1128 N2: Ein Sprung (Suche) öffnet einen Bericht auch, wenn seine Kachel statt des Knopfs einen Grund
// zeigt; zurück steht der Fokus dann auf dem Seitentitel, nicht im Nichts.
test('ohne Knopf an der Kachel geht der Fokus nach „Alle Berichte“ auf den Seitentitel', async () => {
  page([], [], { tab: 'berichte', view: 'vacancy', seq: 1 })
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Berichte', level: 1 }))
})

// Durchsicht zu #1128 N4: Ein Sprung auf den schon offenen Bericht setzt den Fokus wieder auf seinen Titel.
test('ein Sprung auf den offenen Bericht setzt den Fokus auf seinen Titel', async () => {
  const tree = (jump: ViewJump) => (
    <PeriodProvider><PropertyProvider><UIProvider><ViewJumpProvider value={jump} onDone={() => {}}>
      <Berichte units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} />
    </ViewJumpProvider></UIProvider></PropertyProvider></PeriodProvider>
  )
  const { rerender } = render(tree({ tab: 'berichte', view: 'vacancy', seq: 1 }))
  const report = await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  const title = within(report).getByRole('heading', { level: 2, name: 'Leerstand und Mietausfall' })
  screen.getByRole('button', { name: '← Alle Berichte' }).focus()
  rerender(tree({ tab: 'berichte', view: 'vacancy', seq: 2 }))
  await waitFor(() => expect(document.activeElement).toBe(title))
})
