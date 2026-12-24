// @vitest-environment jsdom
// Die Anmeldung in der App (#528): vor der Schale `GET /api/auth`; ohne Sitzung die Anmeldeseite ohne Seitenleiste,
// mitten in der Arbeit ein Dialog über der Seite, dessen Eingaben stehen bleiben; „Abmelden“ nur mit Sitzung, im
// Übergang „Ohne Passwort im Netz“ mit Sprung zur Karte „Anmeldung“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import App from './App'
import type { AccessInfo } from './access'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const info = (over: Partial<AccessInfo> = {}): AccessInfo => ({
  mode: 'password', required: true, signedIn: true, window: false, device: false, reachable: 'network', envFixed: false, minLength: 15, runtime: 'docker', ...over,
})

let auth: AccessInfo
let settingsAnswer: () => Response
let activityAnswer: () => Response
// Netz weg: jeder Abruf scheitert wie im Browser
let offline = false
// Abgelaufene Sitzung: Die Zähler antworten bis zur Anmeldung mit 401 der Vorschaltung
let expired = false
const calls: { path: string; method: string }[] = []

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  calls.length = 0
  auth = info()
  settingsAnswer = () => json({ ok: true })
  activityAnswer = () => json({ endsInMs: 30 * 60_000 })
  offline = false
  expired = false
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? ''
    const method = init?.method ?? 'GET'
    calls.push({ path, method })
    if (offline) throw new TypeError('Failed to fetch')
    if (path === '/api/auth') return json(auth)
    if (path === '/api/auth/activity') return activityAnswer()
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
    if (path === '/api/access-keys') return json({ keys: [], problem: null, createRefusal: null })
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

// #774: Der Server nennt das Ende der Sitzung (`session`); die Oberfläche zeigt die Anmeldung von selbst, wenn es erreicht
// ist, und prüft, wenn das Fenster wieder sichtbar wird oder den Fokus bekommt. Die Anmeldung verdeckt die Seite (inert),
// Eingaben bleiben. Tippen und Klicken melden sich sparsam; kurz vor dem Ende eine Vorwarnung mit „Angemeldet bleiben“.
const LOGIN = 'Bitte melden Sie sich wieder an'
const withSession = (endsInMs: number, idleMs: number): AccessInfo => info({ session: { endsInMs, idleMs } })
const activities = () => calls.filter((c) => c.path === '/api/auth/activity')

test('Sitzung endet ohne Zutun: die Anmeldung erscheint von selbst, verdeckt die Seite, Eingaben bleiben', async () => {
  auth = withSession(400, 30 * 60_000)
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /Einstellungen/ }))
  const name = await screen.findByLabelText('Name des Vermieters')
  fireEvent.change(name, { target: { value: 'Martina Muster' } })
  auth = info({ signedIn: false })
  const dialog = await screen.findByRole('dialog', { name: LOGIN })
  expect(name.closest('[inert]')).not.toBeNull()
  expect(dialog.closest('[inert]')).toBeNull()
  expect(dialog.className).toContain('login-cover')
  expect((screen.getByLabelText('Name des Vermieters', { selector: 'input' }) as HTMLInputElement).value).toBe('Martina Muster')
  fireEvent.change(within(dialog).getByLabelText('Passwort'), { target: { value: 'tisch-garten-wolke-ofen' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anmelden' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: LOGIN })).toBeNull())
  expect(name.closest('[inert]')).toBeNull()
  expect((screen.getByLabelText('Name des Vermieters') as HTMLInputElement).value).toBe('Martina Muster')
})

test('verdeckt: Druck zeigt nur einen Satz, Mitteilungen stehen nicht über der Anmeldung', async () => {
  auth = withSession(30 * 60_000, 30 * 60_000)
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  expect(document.documentElement.classList.contains('access-covered')).toBe(false)
  auth = info({ signedIn: false })
  window.dispatchEvent(new Event('focus'))
  await screen.findByRole('dialog', { name: LOGIN })
  await waitFor(() => expect(document.documentElement.classList.contains('access-covered')).toBe(true))
  // Die Regel für den Druck prüft uiRules.test.ts (`access-covered`); die Mitteilungen sind ausgeblendet
  await waitFor(() => expect(document.querySelector('.toast-wrap')?.hasAttribute('hidden')).toBe(true))
  const dialog = screen.getByRole('dialog', { name: LOGIN })
  fireEvent.change(within(dialog).getByLabelText('Passwort'), { target: { value: 'tisch-garten-wolke-ofen' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Anmelden' }))
  await waitFor(() => expect(document.documentElement.classList.contains('access-covered')).toBe(false))
})

test('Mausrad und Wischen zählen als Nutzung', async () => {
  auth = withSession(1_200, 1_200)
  activityAnswer = () => json({ endsInMs: 1_200 })
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  await new Promise((r) => setTimeout(r, 250))
  fireEvent.wheel(document.body, { deltaY: 40 })
  await waitFor(() => expect(activities().length).toBe(1))
  await new Promise((r) => setTimeout(r, 250))
  fireEvent.touchMove(document.body)
  await waitFor(() => expect(activities().length).toBe(2))
})

test('kurzer Netzaussetzer: sobald Mietfuchs wieder antwortet, lädt die Seite von selbst nach', async () => {
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  offline = true
  fireEvent.click(screen.getByRole('button', { name: /Zähler/ }))
  await waitFor(() => expect(document.body.textContent).toContain('Mietfuchs ist gerade nicht erreichbar.'))
  const before = calls.filter((c) => c.path === '/api/meters').length
  offline = false
  await waitFor(() => expect(calls.filter((c) => c.path === '/api/meters').length).toBeGreaterThan(before), { timeout: 6_000 })
  await waitFor(() => expect(document.body.textContent).not.toContain('Mietfuchs ist gerade nicht erreichbar.'))
}, 10_000)

test('Rückkehr zum Fenster: Fokus oder Sichtbarkeit prüfen einmal', async () => {
  auth = withSession(30 * 60_000, 30 * 60_000)
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  auth = info({ signedIn: false })
  document.dispatchEvent(new Event('visibilitychange'))
  expect(await screen.findByRole('dialog', { name: LOGIN })).toBeTruthy()
})

test('Vorwarnung kurz vor dem Ende, angesagt, „Angemeldet bleiben“ verlängert', async () => {
  auth = withSession(800, 6_000)
  activityAnswer = () => json({ endsInMs: 6_000 })
  render(<App />)
  const warning = await screen.findByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })
  expect(warning.textContent).toContain('bleibt stehen')
  fireEvent.click(within(warning).getByRole('button', { name: 'Angemeldet bleiben' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })).toBeNull())
  expect(activities().length).toBe(1)
  expect(screen.queryByRole('dialog', { name: LOGIN })).toBeNull()
})

// #791: „Schließen“ verlängert nicht (der Klick darauf ist keine Arbeit), und die Vorwarnung kommt danach nicht wieder.
test('#791: „Schließen“ in der Vorwarnung meldet keine Aktivität, die Vorwarnung bleibt weg', async () => {
  auth = withSession(800, 6_000)
  activityAnswer = () => json({ endsInMs: 6_000 })
  render(<App />)
  const warning = await screen.findByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })
  // länger als der Abstand der Aktivitätsmeldung (ein Sechstel von 6 s), sonst fiele der Klick ohnehin nicht ins Gewicht
  await new Promise((r) => setTimeout(r, 1_100))
  const close = within(warning).getByRole('button', { name: 'Schließen' })
  fireEvent.pointerDown(close)
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })).toBeNull())
  await new Promise((r) => setTimeout(r, 300))
  expect(screen.queryByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })).toBeNull()
  expect(activities().length).toBe(0)
})

test('Tippen verlängert sparsam, ohne Vorwarnung', async () => {
  auth = withSession(1_200, 1_200)
  activityAnswer = () => json({ endsInMs: 1_200 })
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  const started = Date.now()
  while (Date.now() - started < 2_000) {
    fireEvent.keyDown(document.body, { key: 'a' })
    await new Promise((r) => setTimeout(r, 50))
  }
  expect(activities().length).toBeGreaterThanOrEqual(5)
  expect(activities().length).toBeLessThanOrEqual(11)
  expect(screen.queryByRole('alertdialog', { name: 'Ihre Anmeldung endet gleich' })).toBeNull()
  expect(screen.queryByRole('dialog', { name: LOGIN })).toBeNull()
})

test('Programmfenster, gekoppeltes Fenster und ohne Anmeldung: keine Prüfung, keine Aktivitätsmeldung, keine Vorwarnung', async () => {
  for (const variant of [info({ window: true }), info({ device: true }), info({ mode: 'none', required: false, signedIn: false, reachable: 'local' })]) {
    auth = variant
    const { unmount } = render(<App />)
    await screen.findByRole('navigation', { name: 'Hauptnavigation' })
    const before = calls.filter((c) => c.path === '/api/auth').length
    fireEvent.keyDown(document.body, { key: 'a' })
    fireEvent.pointerDown(document.body)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 300))
    expect(activities()).toEqual([])
    expect(calls.filter((c) => c.path === '/api/auth').length).toBe(before)
    unmount()
  }
})

test('zwei Tabs: Abmelden und Anmelden wirken sofort im anderen', async () => {
  auth = withSession(30 * 60_000, 30 * 60_000)
  render(<App />)
  await screen.findByRole('navigation', { name: 'Hauptnavigation' })
  const other = new BroadcastChannel('mietfuchs-anmeldung')
  try {
    auth = info({ signedIn: false })
    other.postMessage('signedOut')
    expect(await screen.findByRole('dialog', { name: LOGIN })).toBeTruthy()
    auth = withSession(30 * 60_000, 30 * 60_000)
    other.postMessage('signedIn')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: LOGIN })).toBeNull())
  } finally {
    other.close()
  }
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

// #1134, Durchsicht: Hängt die erste Frage, blieb die Seite leer.
test('antwortet Mietfuchs beim Start nicht, steht das nach zehn Sekunden da; „Erneut versuchen“ fragt neu', async () => {
  vi.useFakeTimers()
  try {
    const answering = globalThis.fetch
    let hangs = true
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (!hangs || !url.startsWith('/api/auth')) return answering(url, init)
      if (init?.signal) signals.push(init.signal)
      return new Promise<Response>(() => {})
    })
    const { container } = render(<App />)
    await act(async () => { await vi.advanceTimersByTimeAsync(9_900) })
    expect(container.textContent).toBe('')
    await act(async () => { await vi.advanceTimersByTimeAsync(200) })
    expect(screen.getByRole('alert').textContent).toMatch(/antwortet/)
    hangs = false
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' })) })
    expect(signals.at(-1)?.aborted).toBe(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(screen.getByRole('navigation', { name: 'Hauptnavigation' })).toBeTruthy()
  } finally {
    vi.useRealTimers()
  }
})
