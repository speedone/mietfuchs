// @vitest-environment jsdom
// Globale Suche in der App (#1060): Knopf „Suchen …“ oben in der Seitenleiste mit Tastenhinweis, Strg+K und „/“ öffnen,
// „/“ auf der Hilfe bleibt deren Suchfeld (Durchsicht des Entwurfs, M2), ein Treffer in einem anderen Objekt wechselt
// das Objekt, sagt es und öffnet die Zeile; der Fokus geht danach nicht an den Knopf zurück.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Settlement, Tenancy, Unit } from './types'
import { calendarYearPeriod, settlementPeriod } from '../../shared/period.ts'
import type { SearchResponse } from '../../shared/search.ts'
import App from './App'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 5000 }

const PROPERTIES: Property[] = [
  { id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
  { id: 'objekt-2', name: 'Am Bach 3', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
]
const UNITS: Unit[] = [
  { id: 'eg', propertyId: 'objekt-1', name: 'Erdgeschoss', areaM2: 80, participates: true },
  { id: 'bach', propertyId: 'objekt-2', name: 'Wohnung 3', areaM2: 70, participates: true },
]
const TENANCIES: Tenancy[] = [
  { id: 't-a', unitId: 'eg', tenantName: 'Schulz', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
  { id: 't-b', unitId: 'bach', tenantName: 'Jürgen Müller', persons: 1, personHistory: [], start: '2024-04-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
]
const YEAR = new Date().getFullYear() - 1
const SETTLEMENT: Settlement = {
  year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, statements: [], landlord: { rows: [], totalCents: 0 },
  selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null,
}
const FOUND: SearchResponse = {
  query: 'mueller',
  groups: [{ kind: 'tenancy', total: 1, hits: [{ kind: 'tenancy', id: 't-b', propertyId: 'objekt-2', propertyName: 'Am Bach 3', title: 'Jürgen Müller', detail: 'Wohnung 3 · seit 04/2024', tier: 1 }] }],
}

// Die Antwort der Suche erst, wenn der Test sie freigibt (`null`: sofort)
let searchGate: Promise<void> | null = null

// Ein Treffer in einem Objekt, das es nicht mehr gibt: Der Sprung bricht ab
const GONE: SearchResponse = {
  query: 'weg',
  groups: [{ kind: 'unit', total: 1, hits: [{ kind: 'unit', id: 't-x', propertyId: 'objekt-9', propertyName: 'Weggezogen 1', title: 'Wegner', detail: 'Wohnung 9', tier: 1 }] }],
}

beforeEach(() => {
  searchGate = null
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  try { sessionStorage.clear() } catch { /* ebenso */ }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path = '', query = ''] = url.split('?')
    const property = new URLSearchParams(query).get('property')
    if (path === '/api/search' && searchGate) await searchGate
    if (path === '/api/search') return json(new URLSearchParams(query).get('q') === 'mueller' ? FOUND : new URLSearchParams(query).get('q') === 'weg' ? GONE : { query: '', groups: [] })
    if (path.startsWith('/api/settlement/')) return json(SETTLEMENT)
    if (path === '/api/properties') return json(PROPERTIES)
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path === '/api/units') return json(UNITS.filter((u) => !property || u.propertyId === property))
    if (path === '/api/tenancies') return json(TENANCIES.filter((t) => !property || UNITS.find((u) => u.id === t.unitId)?.propertyId === property))
    if (path === '/healthz') return json({ ok: true })
    if (path === '/api/update') return json({ current: '0.8.0', mode: 'npm' })
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sidebar = () => screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)
const dialog = () => screen.queryByRole('dialog', { name: 'Suchen' })

test('Knopf oben in der Seitenleiste mit Tastenhinweis; Strg+K öffnet, Esc schließt; „/“ öffnet außerhalb von Feldern', async () => {
  render(<App />)
  const nav = await sidebar()
  const button = within(nav).getByRole('button', { name: /^Suchen …/ })
  expect(button.textContent).toMatch(/Strg K|⌘ K/)
  // Vor der Wahl des Objekts (unter dem Logo, über dem Objekt)
  const picker = nav.querySelector('select') ?? expect.fail('keine Wahl des Objekts')
  expect(button.compareDocumentPosition(picker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(dialog()).toBeNull()
  fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true })
  await waitFor(() => expect(dialog()).not.toBeNull())
  fireEvent.click(within(dialog() ?? expect.fail('kein Fenster')).getByRole('button', { name: /^Esc/ }))
  await waitFor(() => expect(dialog()).toBeNull())
  fireEvent.keyDown(document.body, { key: '/' })
  await waitFor(() => expect(dialog()).not.toBeNull())
})

// CI-Befund: Die Tasten wirkten erst, nachdem React die Effekte nachgeholt hatte; wer Strg+K drückte, sobald der Knopf
// zu sehen war, bekam nichts. Gedrückt wird hier im selben Augenblick, in dem der Knopf ins Dokument kommt.
test('Strg+K wirkt, sobald der Knopf „Suchen …“ zu sehen ist', async () => {
  let pressed = false
  const observer = new MutationObserver(() => {
    if (pressed || !document.querySelector('nav.sidebar button[aria-keyshortcuts]')) return
    pressed = true
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
  })
  observer.observe(document.body, { childList: true, subtree: true })
  try {
    render(<App />)
    await waitFor(() => expect(pressed).toBe(true), SLOW)
    await waitFor(() => expect(dialog()).not.toBeNull())
  } finally {
    observer.disconnect()
  }
})

test('„/“ auf der Hilfe springt in deren Suchfeld, nicht in die globale Suche', async () => {
  render(<App />)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /Hilfe/ }))
  await screen.findByRole('combobox', { name: /Suchen in Anleitungen/ }, SLOW)
  fireEvent.keyDown(document.body, { key: '/' })
  await waitFor(() => expect(document.activeElement?.getAttribute('aria-label') ?? (document.activeElement as HTMLInputElement | null)?.labels?.[0]?.textContent ?? '').toMatch(/Suchen in Anleitungen/))
  expect(dialog()).toBeNull()
})

test('Mieter in einem anderen Objekt: öffnet seine Akte ohne Wechsel; „Bearbeiten“ darin wechselt, sagt es und öffnet das Mietverhältnis', async () => {
  render(<App />)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /^Suchen …/ }))
  const box = await screen.findByRole('combobox', { name: 'Suchen' })
  fireEvent.change(box, { target: { value: 'mueller' } })
  await screen.findByRole('option', { name: /Jürgen Müller/ }, SLOW)
  fireEvent.submit(box.closest('form') ?? expect.fail('kein Formular'))
  const file = await screen.findByRole('dialog', { name: 'Akte: Jürgen Müller' }, SLOW)
  expect(screen.queryByText('Objekt gewechselt: „Am Bach 3“')).toBeNull()
  fireEvent.click(await within(file).findByRole('button', { name: '✎ Bearbeiten: Mietverhältnis' }, SLOW))
  expect(await screen.findByText('Objekt gewechselt: „Am Bach 3“', undefined, SLOW)).toBeTruthy()
  await screen.findByRole('heading', { level: 1, name: /Stammdaten/ }, SLOW)
  expect(screen.queryByRole('dialog', { name: 'Akte: Jürgen Müller' })).toBeNull()
  expect(await screen.findByRole('tab', { name: /^Mietverhältnisse/, selected: true }, SLOW)).toBeTruthy()
  await waitFor(() => expect(document.querySelector('.focus-target')?.textContent ?? '').toMatch(/Jürgen Müller/), SLOW)
  expect(dialog()).toBeNull()
})

// Durchsicht des Zweigs: Ein Sprung auf die Seite, die schon offen ist, ließ den Fokus auf <body>.
test('Sprung auf die schon offene Seite: Fokus auf ihrem Titel, nicht auf body', async () => {
  render(<App />)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /Zähler/ }))
  const title = await screen.findByRole('heading', { level: 1, name: /^Zähler/ }, SLOW)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /^Suchen …/ }))
  const box = await screen.findByRole('combobox', { name: 'Suchen' })
  fireEvent.change(box, { target: { value: 'zaehler' } })
  await screen.findByRole('option', { name: /^Zähler/ }, SLOW)
  fireEvent.submit(box.closest('form') ?? expect.fail('kein Formular'))
  await waitFor(() => expect(dialog()).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(title), SLOW)
})

test('Suche mit der Taste geöffnet und geschlossen, ohne dass vorher etwas den Fokus hatte: Fokus auf dem Seitentitel, nicht auf body', async () => {
  render(<App />)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /Zähler/ }))
  const title = await screen.findByRole('heading', { level: 1, name: /^Zähler/ }, SLOW)
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  fireEvent.keyDown(document.body, { key: '/' })
  await waitFor(() => expect(dialog()).not.toBeNull())
  fireEvent.click(within(dialog() ?? expect.fail('kein Fenster')).getByRole('button', { name: /^Esc/ }))
  await waitFor(() => expect(dialog()).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(title))
})

// Unter Last scheiterte der Test darüber gelegentlich: Kam Enter vor der Antwort der Suche, sprang das Fenster erst mit
// ihr, aus einem Effekt. Der Fokus stand dann noch im Feld des geschlossenen Fensters (blur wirkt dort nicht), der Titel
// bekam ihn deshalb nicht, und mit dem Fenster verschwand das Feld: Der Fokus landete auf <body>.
test('Sprung auf die schon offene Seite mit Enter vor der Antwort der Suche: Fokus auf ihrem Titel', async () => {
  render(<App />)
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /Zähler/ }))
  const title = await screen.findByRole('heading', { level: 1, name: /^Zähler/ }, SLOW)
  let release = () => {}
  searchGate = new Promise<void>((r) => { release = r })
  fireEvent.click(within(await sidebar()).getByRole('button', { name: /^Suchen …/ }))
  const box = await screen.findByRole('combobox', { name: 'Suchen' })
  fireEvent.change(box, { target: { value: 'zaehler' } })
  await screen.findByRole('option', { name: /^Zähler/ }, SLOW)
  fireEvent.submit(box.closest('form') ?? expect.fail('kein Formular'))
  expect(dialog()).not.toBeNull()
  release()
  await waitFor(() => expect(dialog()).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(title), SLOW)
})

// Durchsicht (Könnte 5): Bricht der Sprung ab und stand der Fokus noch im Feld des geschlossenen Fensters, ging er an
// <body>; er geht an den Knopf „Suchen …“ zurück.
test('Abgebrochener Sprung: Fokus auf dem Knopf „Suchen …“, nicht auf body', async () => {
  render(<App />)
  const nav = await sidebar()
  const button = within(nav).getByRole('button', { name: /^Suchen …/ })
  fireEvent.click(button)
  const box = await screen.findByRole('combobox', { name: 'Suchen' })
  fireEvent.change(box, { target: { value: 'weg' } })
  await screen.findByRole('option', { name: /Wegner/ }, SLOW)
  fireEvent.submit(box.closest('form') ?? expect.fail('kein Formular'))
  expect(await screen.findByText('Das Objekt dieses Treffers gibt es nicht mehr.', undefined, SLOW)).toBeTruthy()
  await waitFor(() => expect(dialog()).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(button), SLOW)
})
