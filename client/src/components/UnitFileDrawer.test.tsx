// @vitest-environment jsdom
// Die Akte der Wohnung (#1168) als Fenster: aus dem Namen geöffnet, Wechsel zum Mieter und zurück im selben Fenster, Fokus danach
// wieder am Auslöser; scheitert das Geld oder kennt Mietfuchs die Mieten nicht, behauptet nichts „Nichts offen“.
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { FileJump } from '../tenancyFile'
import { TenancyFileHost, UnitName, type FileTarget } from '../tenancyFileContext'
import { UIProvider } from './feedback'

const TENANCY = { id: 't1', unitId: 'u1', tenantName: 'Erika Muster', persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
let failLedger = false
let upcoming: unknown[] = []
let duties: unknown[] = []
let failDocs = false
let rentRecorded = true
let arrears = 0
const jumps: [string | null, FileJump][] = []
const asked: string[] = []

beforeEach(() => {
  failLedger = false
  upcoming = []
  duties = []
  failDocs = false
  rentRecorded = true
  arrears = 0
  jumps.length = 0
  asked.length = 0
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/tenancies') return json([TENANCY])
    if (path === '/api/units') return json([{ id: 'u1', propertyId: 'p2', name: 'EG', areaM2: 50 }])
    if (path === '/api/documents' && failDocs) return json({ error: 'Ordner fehlt' }, 500)
    if (path === '/api/deposit-entries' || path === '/api/rent-increases' || path === '/api/installment-plans') return json([])
    if (path === '/api/duties') return json({ today: '2026-12-23', items: duties })
    if (path === '/api/upcoming') return json({ today: '2026-12-23', until: '2027-03-23', items: upcoming })
    if (path === '/api/tenant-claims') return json({ claims: [], stale: [] })
    if (path === '/api/settlement-claims') return json({ claims: [], unassigned: [], staleDesignations: [] })
    if (path === '/api/meters') return json([{ id: 'm1', name: 'Küche', unitId: 'u1', type: 'kaltwasser', meterNumber: '77', unit: 'm³' }])
    const view = {
      statement: { year: 2026, asOf: '2026-12-23', tenancyId: 't1', tenantName: 'Erika Muster', unitName: 'EG', row: null, months: [], open: [], openTotalCents: arrears,
        account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -arrears }, recording: { rentRecorded, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] } },
      depositRentCents: 0, reminder: { asOf: '2026-12-23', open: [], totalCents: arrears },
    }
    if (path.endsWith('/statements')) return failLedger ? json({ error: 'Datenbank belegt' }, 500) : json([view])
    if (path.includes('/statement/')) return json(view)
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Page() {
  const [target, setTarget] = useState<FileTarget | null>(null)
  return <UIProvider><TenancyFileHost target={target} onTarget={setTarget} onJump={(p, j) => jumps.push([p, j])}><UnitName unitId="u1" name="EG" propertyId="p2" /></TenancyFileHost></UIProvider>
}
const openFile = async () => {
  render(<Page />)
  const opener = screen.getByRole('button', { name: 'EG, Akte öffnen' })
  opener.focus()
  fireEvent.click(opener)
  return within(await screen.findByRole('dialog', { name: 'Akte: EG' }))
}

test('Alles an einem Ort, jede Abfrage im Objekt der Wohnung; „Öffnen“ schließt und springt zum Zähler', async () => {
  const d = await openFile()
  expect(await d.findByText('Nichts offen.')).toBeTruthy()
  for (const name of ['Mieter', 'Eckdaten', 'Zähler', 'Verlauf', 'Dokumente']) expect(d.getByRole('region', { name })).toBeTruthy()
  expect(asked.filter((u) => !u.includes('property=p2'))).toEqual([])
  fireEvent.click(d.getByRole('button', { name: 'Öffnen: Küche (Kaltwasser)' }))
  expect(jumps).toEqual([['p2', { label: 'Zähler öffnen', target: 'zaehler', focus: { kind: 'meter', id: 'm1' } }]])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('Zum Mieter und zurück zur Wohnung im selben Fenster; nach dem Schließen liegt der Fokus wieder am Auslöser', async () => {
  const d = await openFile()
  const link = within(await d.findByRole('region', { name: 'Mieter' })).getByRole('button', { name: 'Erika Muster, Akte öffnen' })
  link.focus()
  fireEvent.click(link)
  const tenant = within(await screen.findByRole('dialog', { name: 'Akte: Erika Muster' }))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  fireEvent.click(await tenant.findByRole('button', { name: 'EG, Akte öffnen' }))
  const again = within(await screen.findByRole('dialog', { name: 'Akte: EG' }))
  const [close] = again.getAllByRole('button', { name: 'Schließen' })
  if (!close) throw new Error('Schließen fehlt')
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'EG, Akte öffnen' })))
})

test('Scheitert das Mietkonto, steht der Fehler da und der Rest bleibt', async () => {
  failLedger = true
  const d = await openFile()
  await d.findByText(/Datenbank belegt/)
  expect(d.queryByText(/ichts offen/)).toBeNull()
  expect(d.getByRole('region', { name: 'Zähler' })).toBeTruthy()
})

test('Nie eine Miete erfasst: kein „Nichts offen“, sondern zuerst der Grund', async () => {
  rentRecorded = false
  const d = await openFile()
  await d.findByRole('region', { name: 'Eckdaten' })
  const open = within(d.getByRole('region', { name: 'Was ist offen?' }))
  expect(await open.findByText(/keine Mietzahlungen erfasst/)).toBeTruthy()
  expect(open.getByText('Sonst ist nichts offen.')).toBeTruthy()
  expect(d.queryByText('Nichts offen.')).toBeNull()
})

test('Rückstand mit Namen und Sprung zum Mietkonto des Mieters', async () => {
  arrears = 5000
  const d = await openFile()
  fireEvent.click(await d.findByRole('button', { name: 'Öffnen: Erika Muster, Miete' }))
  expect(jumps[0]?.[1].focus).toEqual({ kind: 'rentLedger', id: 't1' })
})

test('Scheitern die Dokumente, steht keine Anzahl da', async () => {
  failDocs = true
  const d = await openFile()
  await d.findByText(/Ordner fehlt/)
  expect(d.queryByText(/Dokumente \(0\)/)).toBeNull()
})
