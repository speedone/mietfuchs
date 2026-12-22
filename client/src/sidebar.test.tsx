// @vitest-environment jsdom
// Seitenleiste (#991, Schritt 5; Konzept 2026-12-16 Abschnitt 1): Abschnitte „Laufend“, „Jahresabschluss“, „Haus &
// Verträge“, „Berichte“ für sich (#1128), Einstellungen und Hilfe abgesetzt am Fuß, Liniensymbole statt Emoji, und am Eingang die Zahl dessen, was
// dort für Objekt und Zeitraum ansteht (dieselbe wie auf der Seite Eingang).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property } from './types'
import App from './App'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const PROPERTY: Property = { id: 'objekt-1', name: 'Haus A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
let openAssessments: unknown[] = []
let asked = 0
let uploads: unknown[] = []
let requested: string[] = []

beforeEach(() => {
  openAssessments = [{ id: 'a1', open: true, propertyId: 'objekt-1' }, { id: 'a2', open: true, propertyId: 'objekt-1' }]
  asked = 0
  uploads = []
  requested = []
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    requested.push(url)
    if ((init?.method ?? 'GET') !== 'GET') { uploads = []; return json({ ok: true }) }
    if (path === '/api/uploads') return json(uploads)
    if (path === '/api/properties') return json([PROPERTY])
    if (path === '/api/assessments' && url.includes('open=1')) { asked++; return json(openAssessments) }
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path === '/healthz') return json({ ok: true })
    if (path === '/api/update') return json({ current: '0.9.0' })
    if (/^\/api\/(?:settlement|rentledger|taxreport|consumption)\//.test(path)) return new Promise<Response>(() => {})
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sidebar = () => screen.getByRole('navigation', { name: 'Hauptnavigation' })

test('Abschnitte nach dem, was man tut; Einstellungen und Hilfe abgesetzt am Fuß; Liniensymbole statt Emoji', async () => {
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)
  expect([...nav.querySelectorAll('.nav-section')].map((s) => s.textContent)).toEqual(['Laufend', 'Jahresabschluss', 'Haus & Verträge'])
  const foot = nav.querySelector('.nav-foot') ?? expect.fail('Fuß der Navigation fehlt')
  expect(within(foot as HTMLElement).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Einstellungen', 'Hilfe & Begriffe'])
  expect(within(nav).getByRole('button', { name: /^Zähler$/ })).toBeTruthy()
  // #1128: „Berichte“ steht ohne Überschrift für sich, mit einer Linie abgesetzt; sonst läse es sich als vierter Eintrag
  // von „Haus & Verträge“
  const reports = nav.querySelector('.nav-divider') ?? expect.fail('„Berichte“ ist nicht abgesetzt')
  expect(within(reports as HTMLElement).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Berichte'])
  // Jeder Eintrag trägt ein Symbol als SVG, für Vorleser verborgen; kein Emoji mehr
  for (const button of nav.querySelectorAll('.nav-group button')) {
    expect(button.querySelector('svg.nav-icon')?.getAttribute('aria-hidden'), button.textContent ?? '').toBe('true')
    expect(button.textContent ?? '').not.toMatch(/\p{Extended_Pictographic}/u)
  }
})

test('der Eingang trägt die Zahl, was dort für Objekt und Zeitraum ansteht, und fragt bei jedem Seitenwechsel neu', async () => {
  render(<App />)
  const entry = await within(await screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)).findByRole('button', { name: 'Eingang, 2 offen' }, SLOW)
  expect(entry.querySelector('.nav-count')?.textContent).toContain('2')
  openAssessments = []
  const before = asked
  fireEvent.click(within(sidebar()).getByRole('button', { name: /^Zähler$/ }))
  await waitFor(() => expect(asked).toBeGreaterThan(before), SLOW)
  expect(await within(sidebar()).findByRole('button', { name: 'Eingang' }, SLOW)).toBeTruthy()
})

// #1079: Für die Zahl lädt die Seitenleiste nur die Belege ohne Position, nie die ganze Liste (bei 50 Objekten rund
// 12,7 MB, dazu die Positionen aller Objekte, je Seitenwechsel). Auch die Startseite fragt nur nach denen ihres Objekts.
test('für die Zahl am Eingang lädt die Seitenleiste nur die Belege ohne Position', async () => {
  render(<App />)
  await within(await screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)).findByRole('button', { name: 'Eingang, 2 offen' }, SLOW)
  await waitFor(() => expect(requested.some((u) => u.startsWith('/api/uploads?unlinked=1'))).toBe(true), SLOW)
  expect(requested.filter((u) => u === '/api/uploads')).toEqual([])
})

// Durchsicht Schritt 5, S1: Auf der Seite Eingang folgt die Zahl dem, was die Seite zeigt, auch ohne Seitenwechsel und
// ohne Eintrag der Warteschlange (hier: ein Beleg ohne Position wird gelöscht).
test('auf der Seite Eingang folgt die Zahl der Seite, etwa nach dem Löschen eines Belegs', async () => {
  openAssessments = []
  uploads = [{
    file: '9_lose.pdf', size: 2048, mtime: '2026-01-02T10:00:00.000Z', originalName: 'lose.pdf', mimeType: 'application/pdf',
    uploadedAt: '2026-01-02T10:00:00.000Z', sha256: 'x', propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null,
  }]
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)
  fireEvent.click(await within(nav).findByRole('button', { name: 'Eingang, 1 offen' }, SLOW))
  fireEvent.click(await screen.findByRole('button', { name: 'Beleg lose.pdf löschen' }, SLOW))
  const dialog = (await screen.findByRole('alertdialog', {}, SLOW))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Beleg lose.pdf löschen' })).toBeNull(), SLOW)
  expect(await within(sidebar()).findByRole('button', { name: 'Eingang' }, SLOW)).toBeTruthy()
})
