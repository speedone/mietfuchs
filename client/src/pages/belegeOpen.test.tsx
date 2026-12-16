// @vitest-environment jsdom
// „Position öffnen“ aus dem Ordner der Belege (#170, #490; seit #802 in den Unterlagen) bei einer Position eines anderen Objekts: Der
// Ordner zeigt alle Objekte, die Seite Kosten nur das gewählte. Ohne Umschalten öffnete sich dort nichts. Jetzt
// schaltet die App erst auf das Objekt der Position um und öffnet dann die Position im Formular.
import { calendarPeriod } from '../../../shared/period.ts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Property, UploadInfo } from '../types'
import App from '../App'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const YEAR = new Date().getFullYear() - 1

const objekt = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const PROPERTIES = [objekt('objekt-1', 'Haus A'), objekt('objekt-2', 'Haus B')]
const HG: CostItem = { id: 'hg', propertyId: 'objekt-2', period: calendarPeriod(YEAR), category: 'Hauswart', description: 'Hauswart laut Hausgeld', amountCents: 48000, key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 4800000 } }
const INBOX: UploadInfo = {
  file: '5_hausgeld.pdf', size: 2048, mtime: '2026-01-02T10:00:00.000Z', originalName: 'hausgeld.pdf', mimeType: 'application/pdf',
  uploadedAt: '2026-01-02T10:00:00.000Z', sha256: 'x', propertyId: 'objekt-2', year: YEAR, invoiceDate: null, kind: 'receipt', folderId: null, serial: null,
}

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') return json({ ok: true })
    const [path, query = ''] = url.split('?')
    const property = new URLSearchParams(query).get('property') ?? ''
    if (path === '/api/properties') return json(PROPERTIES)
    if (path === '/api/archive') return json({ properties: PROPERTIES, units: [], tenancies: [], equipment: [], damages: [], works: [], folders: [], documents: [], uploads: [], costItems: [], uploadLinks: {} })
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path === '/api/uploads') return json([INBOX])
    if (path === '/api/costItems') return json(property === 'objekt-2' ? [HG] : [])
    // Cockpit und Abrechnung bekommen keine Antwort, sie zählen hier nicht.
    if (path?.startsWith('/api/settlement/')) return new Promise<Response>(() => {})
    if (path === '/healthz') return json({ ok: true })
    if (path === '/api/update') return json({ current: '0.8.0' })
    return json([])
  })
})

// Der Ordner der Belege steht seit #802 in den Unterlagen, Ansicht „Nach Kostenart“.
const openFolder = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Unterlagen$/ }, SLOW))
  fireEvent.change(await screen.findByLabelText('Ansicht', {}, SLOW), { target: { value: 'category' } })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('„Position öffnen“ bei einer Position eines anderen Objekts schaltet erst auf dieses Objekt um', async () => {
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: /^Eingang(, \d+ offen)?$/ }, SLOW))
  await waitFor(() => expect((screen.getByLabelText('Objekt wählen') as HTMLSelectElement).value).toBe('objekt-1'), SLOW)
  // Im Ordner Belege aller Objekte, gewählt bleibt Haus A
  await openFolder()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Belege aller Objekte zeigen' }, SLOW))
  fireEvent.change(await screen.findByLabelText('Vorhandenen Beleg für Hauswart laut Hausgeld zuordnen', {}, SLOW), { target: { value: '5_hausgeld.pdf' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Beleg für Hauswart laut Hausgeld)' }))
  const check = await screen.findByRole('status', { name: 'Betrag prüfen' }, SLOW)
  // Bis das Speichern fertig ist, zählt die Wahl als offener Entwurf (#309).
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Speich.*\(Beleg für Hauswart laut Hausgeld\)$/ })).toBeNull(), SLOW)
  fireEvent.click(within(check).getByRole('button', { name: 'Position öffnen' }))
  await waitFor(() => expect((screen.getByLabelText('Objekt wählen') as HTMLSelectElement).value).toBe('objekt-2'), SLOW)
  await waitFor(() => expect((screen.getByLabelText(/Beschreibung/) as HTMLInputElement).value).toBe('Hauswart laut Hausgeld'), SLOW)
})

// Rückwege im Ordner: „Position öffnen“ am Beleg einer Position eines anderen Jahres (Ordner mit „Belege aller Jahre
// zeigen“). Die Kostenliste zeigt nur den gewählten Zeitraum; ohne Wechsel stünde das Formular über einer Liste, in der
// die Position fehlt.
test('„Position öffnen“ am Beleg im Ordner wechselt erst in Objekt und Zeitraum der Position', async () => {
  const OLD: CostItem = { id: 'alt', propertyId: 'objekt-2', period: calendarPeriod(YEAR - 1), category: 'Hauswart', description: 'Hauswart Vorjahr', amountCents: 30000, key: 'area', invoiceFile: '6_vorjahr.pdf' }
  const receipt: UploadInfo = { ...INBOX, file: '6_vorjahr.pdf', originalName: 'vorjahr.pdf', year: YEAR - 1 }
  const fetchBefore = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path, query = ''] = url.split('?')
    if ((init?.method ?? 'GET') === 'GET' && path === '/api/uploads') return json([receipt])
    if ((init?.method ?? 'GET') === 'GET' && path === '/api/costItems') return json(new URLSearchParams(query).get('property') === 'objekt-2' ? [OLD] : [])
    return fetchBefore(url, init)
  })
  render(<App />)
  await openFolder()
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Belege aller Objekte zeigen' }, SLOW))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Belege aller Jahre zeigen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Position öffnen (Hauswart Vorjahr)' }, SLOW))
  await waitFor(() => expect((screen.getByLabelText('Objekt wählen') as HTMLSelectElement).value).toBe('objekt-2'), SLOW)
  await waitFor(() => expect((screen.getByLabelText(/Beschreibung/) as HTMLInputElement).value).toBe('Hauswart Vorjahr'), SLOW)
  // Die Liste darunter zeigt den Zeitraum der Position
  expect(document.querySelector('tr[data-item="alt"]')).not.toBeNull()
})
