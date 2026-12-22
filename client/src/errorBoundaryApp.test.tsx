// @vitest-environment jsdom
// #1134: Eine Seite, die beim Zeichnen wirft, ließ eine leere weiße Oberfläche zurück. Jetzt bleibt die Seitenleiste, und der
// Wechsel von Seite oder Objekt führt weiter. Ohne Zugriff auf den Speicher des Browsers startet die App trotzdem.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'

const crash = vi.hoisted(() => ({ page: false, sidebar: false, search: false }))
vi.mock('./pages/Hilfe', () => ({ default: () => { if (crash.page) throw new Error('Probefehler'); return <h1>Hilfe</h1> } }))
vi.mock('./components/Logo', () => ({ default: () => { if (crash.sidebar) throw new Error('Probefehler'); return null } }))
vi.mock('./components/SearchDialog', () => ({ default: () => { if (crash.search) throw new Error('Probefehler'); return null } }))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const property = (id: string, name: string) => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
beforeEach(() => {
  Object.assign(crash, { page: false, sidebar: false, search: false })
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? ''
    if (path === '/api/auth') return json({ mode: 'open', required: false, signedIn: true, window: false, device: false, reachable: 'local', envFixed: false, minLength: 15, runtime: 'docker' })
    if (path === '/api/properties') return json([property('objekt-1', 'Haus'), property('objekt-2', 'Hof')])
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path.startsWith('/api/settlement/')) return new Promise<Response>(() => {})
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const nav = () => screen.findByRole('navigation', { name: 'Hauptnavigation' })
const go = async (name: RegExp) => fireEvent.click(within(await nav()).getByRole('button', { name }))
const TITLE = 'Diese Seite lässt sich gerade nicht anzeigen'

test('die Seitenleiste bleibt, der Wechsel der Seite führt weiter und zurück', async () => {
  crash.page = true
  render(<App />)
  await go(/Hilfe/)
  expect(await screen.findByRole('heading', { name: TITLE })).toBeTruthy()
  expect(screen.getByTestId('crash-report').textContent).toMatch(/Seite: Hilfe/)
  await go(/Einstellungen/)
  await waitFor(() => expect(screen.queryByRole('heading', { name: TITLE })).toBeNull())
  crash.page = false
  await go(/Hilfe/)
  expect(await screen.findByRole('heading', { level: 1, name: 'Hilfe' })).toBeTruthy()
})

test('der Wechsel des Objekts setzt sie zurück', async () => {
  crash.page = true
  render(<App />)
  await go(/Hilfe/)
  await screen.findByRole('heading', { name: TITLE })
  crash.page = false
  fireEvent.change(screen.getByLabelText('Objekt wählen'), { target: { value: 'objekt-2' } })
  expect(await screen.findByRole('heading', { level: 1, name: 'Hilfe' })).toBeTruthy()
})

test('ein Fehler im Suchfenster lässt die Seite stehen', async () => {
  crash.search = true
  render(<App />)
  await go(/Hilfe/)
  await screen.findByRole('heading', { level: 1, name: 'Hilfe' })
  await go(/Suchen/)
  const box = await screen.findByRole('dialog', { name: 'Dieses Fenster lässt sich gerade nicht anzeigen' })
  expect(screen.getByRole('heading', { level: 1, name: 'Hilfe', hidden: true })).toBeTruthy()
  fireEvent.click(within(box).getAllByRole('button', { name: 'Schließen' })[0]!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('ein Fehler in der Schale zeigt die äußere Grenze statt einer leeren Seite', async () => {
  crash.sidebar = true
  delete document.documentElement.dataset.theme
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('dark'), addEventListener: () => {}, removeEventListener: () => {} }))
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Mietfuchs lässt sich gerade nicht anzeigen' })).toBeTruthy()
  expect(document.documentElement.dataset.theme).toBe('dark')
})

test('sperrt der Browser den Speicher für diese Seite, startet die App trotzdem', async () => {
  const denied = () => { throw new DOMException('Access is denied for this document.', 'SecurityError') }
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied, removeItem: denied, clear: denied, key: denied, length: 0 })
  render(<App />)
  expect(await nav()).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Design:/ }))
  expect(document.documentElement.dataset.theme).toBe('light')
})
