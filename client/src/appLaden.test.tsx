// @vitest-environment jsdom
// #758: Der Bestand der Schale (Objekte, Wohnungen, Mietverhältnisse, Einstellungen) lädt, bevor eine Seite etwas zeigt.
// Vorher stand beim Start „Legen Sie zuerst eine Wohnung an“, bis die Wohnungen da waren, und nach einem Fehler beim Laden
// eine falsch leere Seite (die Einstellungen sogar ein weißer Bereich).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from './App'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
type Mode = 'pending' | 'failing' | 'ok'
let mode: Mode = 'ok'
const SENTENCE = 'Die Datenbank ist gerade gesperrt. Bitte versuchen Sie es gleich noch einmal.'

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  mode = 'ok'
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? ''
    if (path === '/api/auth') return json({ mode: 'open', required: false, signedIn: true, window: false, device: false, reachable: 'local', envFixed: false, minLength: 15, runtime: 'docker' })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/settings') {
      if (mode === 'pending') return new Promise<Response>(() => {})
      if (mode === 'failing') return json({ error: SENTENCE }, 503)
      return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    }
    if (path.startsWith('/api/settlement/')) return new Promise<Response>(() => {})
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('solange der Bestand lädt, steht „Lade …“ da und kein Leerzustand des Cockpits', async () => {
  mode = 'pending'
  render(<App />)
  await screen.findByText(/Lade Ihre Wohnungen und Einstellungen/)
  expect(document.body.textContent).not.toMatch(/Legen Sie zuerst|Noch nichts für/)
})

test('scheitert das Laden, sagt die Schale, was fehlt, bietet „Erneut versuchen“, und die Hilfe bleibt erreichbar', async () => {
  mode = 'failing'
  render(<App />)
  await screen.findByText(/Nicht geladen: Ihre Wohnungen und Einstellungen/)
  expect(document.body.textContent).toContain(SENTENCE)
  expect(document.body.textContent).not.toMatch(/Legen Sie zuerst/)
  // Die Hilfe braucht den Bestand nicht
  fireEvent.click(screen.getAllByRole('button', { name: /Hilfe & Begriffe/ })[0] as HTMLElement)
  await screen.findByRole('heading', { name: /Hilfe & Begriffe/ })
  expect(screen.queryByText(/Nicht geladen/)).toBeNull()
  // Zurück zu einer Seite mit Bestand und Erneut versuchen
  fireEvent.click(screen.getAllByRole('button', { name: /Cockpit/ })[0] as HTMLElement)
  const retry = await screen.findByRole('button', { name: 'Erneut versuchen' })
  mode = 'ok'
  fireEvent.click(retry)
  await waitFor(() => expect(screen.queryByText(/Nicht geladen/)).toBeNull())
  expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
})
