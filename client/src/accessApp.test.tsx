// @vitest-environment jsdom
// Die Anmeldung in der App (#528): vor der Schale `GET /api/auth`; ohne Sitzung die Anmeldeseite ohne Seitenleiste,
// mitten in der Arbeit ein Dialog über der Seite, dessen Eingaben stehen bleiben; „Abmelden“ nur mit Sitzung, im
// Übergang „Ohne Passwort im Netz“ mit Sprung zur Karte „Anmeldung“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import type { AccessInfo } from './access'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const info = (over: Partial<AccessInfo> = {}): AccessInfo => ({
  mode: 'password', required: true, signedIn: true, window: false, device: false, reachable: 'network', envFixed: false, minLength: 15, runtime: 'docker', ...over,
})

let auth: AccessInfo
let settingsAnswer: () => Response
// Abgelaufene Sitzung: Die Zähler antworten bis zur Anmeldung mit 401 der Vorschaltung
let expired = false
const calls: { path: string; method: string }[] = []

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  calls.length = 0
  auth = info()
  settingsAnswer = () => json({ ok: true })
  expired = false
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? ''
    const method = init?.method ?? 'GET'
    calls.push({ path, method })
    if (path === '/api/auth') return json(auth)
    if (path === '/api/auth/login') {
      auth = info()
      expired = false
      return json({ ok: true, failedAttempts: 2 })
    }
    if (path === '/api/auth/logout') {
      auth = info({ signedIn: false })
      return json({ ok: true })
    }
    if (path === '/api/meters' && expired) return json({ error: 'Bitte melden Sie sich an.', login: true }, 401)
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/settings' && method === 'PUT') return settingsAnswer()
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path.startsWith('/api/settlement/')) return new Promise<Response>(() => {})
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('ohne Sitzung die Anmeldeseite ohne Seitenleiste; die Schale fragt vorher nichts', async () => {
  auth = info({ signedIn: false })
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Anmelden' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Hauptnavigation' })).toBeNull()
  expect(calls.map((c) => c.path)).toEqual(['/api/auth'])
  fireEvent.change(screen.getByLabelText('Passwort'), { target: { value: 'tisch-garten-wolke-ofen' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anmelden' }))
  expect(await screen.findByRole('navigation', { name: 'Hauptnavigation' })).toBeTruthy()
  // Die Fehlversuche seit der letzten Anmeldung als Mitteilung
  expect(await screen.findByText('2 Fehlversuche seit Ihrer letzten Anmeldung.')).toBeTruthy()
})

test('noch ohne Passwort die Einrichtung', async () => {
  auth = info({ mode: 'setup', signedIn: false })
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Passwort festlegen' })).toBeTruthy()
  expect(screen.queryByRole('navigation', { name: 'Hauptnavigation' })).toBeNull()
})

test('401 mitten im Formular: Dialog über der Seite, Eingaben bleiben, danach Fokus zurück auf den Auslöser', async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Einstellungen/ }))
  const name = await screen.findByLabelText('Name des Vermieters')
  fireEvent.change(name, { target: { value: 'Martina Muster' } })
  settingsAnswer = () => json({ error: 'Bitte melden Sie sich an.', login: true }, 401)
  const save = screen.getAllByRole('button', { name: 'Speichern' })[0]
  if (!save) return expect.fail('kein Knopf „Speichern“')
  save.focus()
  fireEvent.click(save)
  const dialog = await screen.findByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })
  const field = within(dialog).getByLabelText('Passwort')
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect((screen.getByLabelText('Name des Vermieters') as HTMLInputElement).value).toBe('Martina Muster')
  fireEvent.change(field, { target: { value: 'tisch-garten-wolke-ofen' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anmelden' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })).toBeNull())
  expect(document.activeElement).toBe(save)
  expect((screen.getByLabelText('Name des Vermieters') as HTMLInputElement).value).toBe('Martina Muster')
})

test('„Abmelden“ mit Sitzung führt zur Anmeldeseite; im Fenster gibt es keinen Knopf', async () => {
  const { unmount } = render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Abmelden/ }))
  expect(await screen.findByRole('button', { name: 'Anmelden' })).toBeTruthy()
  expect(calls.some((c) => c.path === '/api/auth/logout' && c.method === 'POST')).toBe(true)
  unmount()
  auth = info({ window: true })
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  expect(screen.queryByRole('button', { name: /Abmelden/ })).toBeNull()
})

test('im Übergang „Ohne Passwort im Netz“, führt zur Karte „Anmeldung“', async () => {
  auth = info({ mode: 'transition', required: false, signedIn: false })
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Ohne Passwort im Netz/ }))
  expect(await screen.findByRole('heading', { name: 'Anmeldung' })).toBeTruthy()
  expect(document.body.textContent).toContain('Ab Version 1.0.0-rc.1, der ersten Testversion von 1.0, verlangt Mietfuchs hier ein Passwort.')
  expect(screen.queryByRole('button', { name: /Abmelden/ })).toBeNull()
})

test('401 beim Laden einer Seite: kein „Server nicht erreichbar“, nach der Anmeldung lädt die Seite neu', async () => {
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  expired = true
  fireEvent.click(screen.getByRole('button', { name: /Zähler/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })
  await waitFor(() => expect(document.body.textContent).toContain('Bitte melden Sie sich an'))
  expect(document.body.textContent).not.toContain('Server nicht erreichbar')
  const before = calls.filter((c) => c.path === '/api/meters').length
  fireEvent.change(within(dialog).getByLabelText('Passwort'), { target: { value: 'tisch-garten-wolke-ofen' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anmelden' }))
  await waitFor(() => expect(calls.filter((c) => c.path === '/api/meters').length).toBeGreaterThan(before))
  await waitFor(() => expect(document.body.textContent).not.toContain('Bitte melden Sie sich an'))
  expect(document.body.textContent).not.toContain('Server nicht erreichbar')
})

// #774: Endet die Sitzung, während die App offen ist (30 Minuten ohne Anfrage, Neustart des Containers), erscheint die
// Anmeldung von selbst, wenn das Fenster wieder sichtbar wird oder den Fokus bekommt, und sonst nach spätestens einer
// Minute, nicht erst beim nächsten Klick.
test('Sitzung abgelaufen: Fokus oder Sichtbarkeit zeigen den Dialog von selbst, Eingaben bleiben', async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Einstellungen/ }))
  const name = await screen.findByLabelText('Name des Vermieters')
  fireEvent.change(name, { target: { value: 'Martina Muster' } })
  auth = info({ signedIn: false })
  window.dispatchEvent(new Event('focus'))
  expect(await screen.findByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })).toBeTruthy()
  expect((screen.getByLabelText('Name des Vermieters') as HTMLInputElement).value).toBe('Martina Muster')
})

test('Sitzung abgelaufen: das Fenster wird wieder sichtbar, der Dialog erscheint', async () => {
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  auth = info({ signedIn: false })
  document.dispatchEvent(new Event('visibilitychange'))
  expect(await screen.findByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })).toBeTruthy()
})

test('Sitzung abgelaufen bei offenem, sichtbarem Fenster: nach spätestens einer Minute der Dialog', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  try {
    render(<App />)
    await screen.findByRole('navigation', { name: 'Hauptnavigation' })
    auth = info({ signedIn: false })
    const before = calls.filter((c) => c.path === '/api/auth').length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await screen.findByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })).toBeTruthy()
    expect(calls.filter((c) => c.path === '/api/auth').length).toBeGreaterThan(before)
  } finally {
    vi.useRealTimers()
  }
})

test('angemeldet fragt die Prüfung nur den Zustand und sonst nichts', async () => {
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  await waitFor(() => expect(calls.length).toBeGreaterThan(0))
  await new Promise((r) => setTimeout(r, 50))
  const before = calls.length
  window.dispatchEvent(new Event('focus'))
  await waitFor(() => expect(calls.length).toBe(before + 1))
  expect(calls.at(-1)).toEqual({ path: '/api/auth', method: 'GET' })
  expect(screen.queryByRole('dialog', { name: 'Bitte melden Sie sich wieder an' })).toBeNull()
})

test('Netz weg beim Speichern: der deutsche Satz, nie „Failed to fetch“; die Eingabe bleibt', async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Einstellungen/ }))
  const name = await screen.findByLabelText('Name des Vermieters')
  fireEvent.change(name, { target: { value: 'Martina Muster' } })
  settingsAnswer = () => { throw new TypeError('Failed to fetch') }
  const save = screen.getAllByRole('button', { name: 'Speichern' })[0]
  if (!save) return expect.fail('kein Knopf „Speichern“')
  fireEvent.click(save)
  await waitFor(() => expect(document.body.textContent).toContain('Mietfuchs ist gerade nicht erreichbar.'))
  expect(document.body.textContent).not.toContain('Failed to fetch')
  expect((screen.getByLabelText('Name des Vermieters') as HTMLInputElement).value).toBe('Martina Muster')
})

test('„Abmelden“ heißt für Vorleser genau so, das Zeichen davor ist ausgeblendet', async () => {
  render(<App />)
  expect(await screen.findByRole('button', { name: 'Abmelden' })).toBeTruthy()
})
