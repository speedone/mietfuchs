// @vitest-environment jsdom
// Rückweg nach einem Sprung (#1004): Wer aus einer Seite auf eine andere springt (etwa „Mietverhältnisse prüfen“ im
// leeren Mietkonto), sieht dort oben „Zurück zu „Mietkonto““. Der Knopf führt zurück, der Fokus steht wieder auf dem
// Knopf, von dem der Sprung ausging. Die Navigation selbst legt keinen Rückweg an und beendet ihn.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from './types'
import App from './App'
import { focusKeyOf, findByFocusKey } from './backTrail'

const PROPERTIES: Property[] = [
  { id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
  { id: 'objekt-2', name: 'Birkenweg 3', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
]
const UNITS: Unit[] = [{ id: 'u-a', propertyId: 'objekt-1', name: 'DG', areaM2: 60, participates: true }]
const TENANCIES: Tenancy[] = [{ id: 't-a', unitId: 'u-a', tenantName: 'Müller', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: '2020-12-31', prepayments: [], prepaymentOverrides: {}, baseRents: [] }]

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? ''
    if (path === '/api/properties') return json(PROPERTIES)
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path === '/api/units') return json(UNITS)
    if (path === '/api/tenancies') return json(TENANCIES)
    if (path.startsWith('/api/rentledger/')) return json({ year: 2025, rows: [], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } })
    if (path.startsWith('/api/settlement/')) return new Promise<Response>(() => {})
    if (path === '/healthz') return json({ ok: true })
    if (path === '/api/update') return json({ current: '0.8.0', mode: 'npm' })
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sidebar = () => screen.getByRole('navigation', { name: 'Hauptnavigation' })

test('Rückweg: nach dem Sprung „Zurück zu „Mietkonto““, zurück mit dem Fokus auf dem Knopf des Sprungs', async () => {
  render(<App />)
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: /Mietkonto/ }))
  const jump = await screen.findByRole('button', { name: 'Mietverhältnisse prüfen' }, { timeout: 5000 })
  jump.focus()
  fireEvent.click(jump)
  const back = await screen.findByRole('button', { name: /Zurück zu „Mietkonto“/ })
  expect(screen.getByRole('heading', { level: 1, name: 'Stammdaten' })).toBeTruthy()
  fireEvent.click(back)
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Mietverhältnisse prüfen'))
  expect(screen.queryByRole('button', { name: /Zurück zu „/ })).toBeNull()
})

// Durchsicht S2: Safari und Firefox auf dem Mac fokussieren beim Klick keinen Knopf; der Rückweg merkt sich deshalb
// auch den zuletzt gedrückten Knopf in `main`.
test('Rückweg: auch ohne Fokus beim Klick steht der Fokus danach wieder auf dem Knopf des Sprungs', async () => {
  render(<App />)
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: /Mietkonto/ }))
  const jump = await screen.findByRole('button', { name: 'Mietverhältnisse prüfen' }, { timeout: 5000 })
  ;(document.activeElement as HTMLElement | null)?.blur()
  fireEvent.pointerDown(jump)
  fireEvent.click(jump)
  fireEvent.click(await screen.findByRole('button', { name: /Zurück zu „Mietkonto“/ }))
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Mietverhältnisse prüfen'))
})

// Durchsicht S3: Nach einem Wechsel des Objekts führte der Rückweg auf die Seite eines anderen Objekts und konnte dort
// einen gleich beschrifteten Knopf fokussieren. Er gilt nur im Objekt und Zeitraum, in dem gesprungen wurde.
test('Rückweg: ein Wechsel des Objekts beendet ihn', async () => {
  render(<App />)
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: /Mietkonto/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Mietverhältnisse prüfen' }, { timeout: 5000 }))
  await screen.findByRole('button', { name: /Zurück zu „Mietkonto“/ })
  fireEvent.change(screen.getByLabelText('Objekt wählen'), { target: { value: 'objekt-2' } })
  await waitFor(() => expect((screen.getByLabelText('Objekt wählen') as HTMLSelectElement).value).toBe('objekt-2'))
  expect(screen.queryByRole('button', { name: /Zurück zu „/ })).toBeNull()
})

test('Rückweg: die Navigation legt keinen an und beendet einen bestehenden', async () => {
  render(<App />)
  fireEvent.click(within(await screen.findByRole('navigation', { name: 'Hauptnavigation' })).getByRole('button', { name: /Mietkonto/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Mietverhältnisse prüfen' }, { timeout: 5000 }))
  await screen.findByRole('button', { name: /Zurück zu „Mietkonto“/ })
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Cockpit/ }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /Zurück zu „/ })).toBeNull())
})

test('Fokus-Schlüssel: derselbe Text an derselben Stelle findet das neu gezeichnete Element', () => {
  document.body.innerHTML = '<main><button>Öffnen</button><button>Öffnen</button><a href="#">Weiter</a></main>'
  const main = document.querySelector('main') as HTMLElement
  const second = main.querySelectorAll('button')[1] as HTMLElement
  const key = focusKeyOf(second, main)
  expect(key).toEqual({ text: 'Öffnen', index: 1 })
  document.body.innerHTML = '<main><p>neu</p><button>Öffnen</button><button>Öffnen</button></main>'
  const again = document.querySelector('main') as HTMLElement
  expect(findByFocusKey(again, key)).toBe(again.querySelectorAll('button')[1])
  expect(findByFocusKey(again, { text: 'Fehlt', index: 0 })).toBeNull()
  expect(focusKeyOf(document.body, again)).toBeNull()
})
