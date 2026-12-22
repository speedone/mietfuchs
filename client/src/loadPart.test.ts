// @vitest-environment jsdom
// #1134, Durchsicht: Fehlt ein nachgeladener Programmteil, entscheidet eine kurze Probe, ob die Verbindung weg ist oder Mietfuchs
// aktualisiert wurde. „Laden Sie die Seite neu“ ohne Verbindung kostete sonst die offenen Eingaben.
import { afterEach, expect, test, vi } from 'vitest'
import { OFFLINE_TEXT, setOffline } from './access'
import { errorText } from './api'
import { CHUNK_TEXT, crashKind } from './crashReport'
import { loadPart, PROBE_MS } from './loadPart'

const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: http://x/assets/a.js'))
const textOf = (load: () => Promise<unknown>) => loadPart(load).then(() => 'geladen', errorText)
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); setOffline(false) })

test('Server antwortet: aktualisiert', async () => {
  const fetch = vi.fn(async () => new Response('{"app":"mietfuchs"}', { status: 503 }))
  vi.stubGlobal('fetch', fetch)
  expect(await textOf(missing)).toBe(CHUNK_TEXT)
  expect(fetch).toHaveBeenCalledTimes(1)
})
test('Verbindung weg, schon bekannt oder erst durch die Probe: nicht erreichbar', async () => {
  const fetch = vi.fn(async () => { throw new TypeError('Failed to fetch') })
  vi.stubGlobal('fetch', fetch)
  expect(await textOf(missing)).toBe(OFFLINE_TEXT)
  expect(await textOf(missing)).toBe(OFFLINE_TEXT)
  expect(fetch).toHaveBeenCalledTimes(2)
})
test('nur ein Zwischenserver antwortet: nicht erreichbar', async () => {
  for (const [body, status] of [['', 502], ['<html>Wartung</html>', 503], ['{"status":"ok"}', 200]] as const) {
    vi.stubGlobal('fetch', async () => new Response(body, { status }))
    expect(await textOf(missing)).toBe(OFFLINE_TEXT)
  }
})
test('nach einem Neustart noch als getrennt gemerkt: Es zählt die Antwort, nicht das Gemerkte', async () => {
  setOffline(true)
  vi.stubGlobal('fetch', async () => new Response('{"app":"mietfuchs"}'))
  expect(await textOf(missing)).toBe(CHUNK_TEXT)
})
test('die Probe hängt: nach kurzer Zeit nicht erreichbar', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_ok, no) => { init.signal!.addEventListener('abort', () => no(new DOMException('x', 'AbortError'))) }))
  const text = textOf(missing)
  await vi.advanceTimersByTimeAsync(PROBE_MS)
  expect(await text).toBe(OFFLINE_TEXT)
})
test('andere Fehler und Erfolg gehen unverändert durch, ohne Probe', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  expect(await textOf(async () => { throw new Error('PDF beschädigt') })).toBe('PDF beschädigt')
  expect(await loadPart(async () => 7)).toBe(7)
  expect(fetch).not.toHaveBeenCalled()
})
test('auch die Fehlergrenze nennt die fehlende Verbindung', async () => {
  vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
  expect(crashKind(await loadPart(missing).catch((e: unknown) => e))).toBe('offline')
})
