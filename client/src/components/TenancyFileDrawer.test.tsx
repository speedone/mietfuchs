// @vitest-environment jsdom
// Die Akte des Mieters (#1168) als Fenster: aus dem Namen geöffnet, mit dem Stand des Servers, Sprung zum Eintrag im richtigen
// Objekt; scheitert der Stand, bleiben Eckdaten und Dokumente erreichbar und nichts behauptet „Nichts offen“.
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { FileJump } from '../tenancyFile'
import { TenancyFileHost, TenantName, type FileTarget } from '../tenancyFileContext'
import { UIProvider } from './feedback'

const TENANCY = { id: 't1', unitId: 'u1', tenantName: 'Erika Muster', persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
const claim = (i: number) => ({
  designation: `forderung:${i}`, tenancyId: 't1', tenantName: 'Erika Muster', unitName: 'EG', kind: 'key', label: `Schlüssel ${i}`, date: `2025-0${i}-01`,
  amountCents: 1000, paidCents: i === 1 ? 0 : 1000, openCents: i === 1 ? 1000 : 0, payments: i === 1 ? [] : [{ paymentId: `z${i}`, date: `2025-0${i}-15`, cents: 1000 }],
})
let failClaims = false
let failDocs = false
const jumps: [string | null, FileJump][] = []

beforeEach(() => {
  failClaims = false
  failDocs = false
  jumps.length = 0
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/tenancies') return json([TENANCY])
    if (path === '/api/documents' && failDocs) return json({ error: 'Ordner fehlt' }, 500)
    if (path === '/api/units') return json([{ id: 'u1', propertyId: 'p2', name: 'EG', areaM2: 50 }])
    if (path === '/api/upcoming') return json({ today: '2026-12-23', until: '2027-03-23', items: [] })
    if (path === '/api/tenant-claims') return failClaims ? json({ error: 'Datenbank belegt' }, 500) : json({ claims: [1, 2, 3, 4, 5].map(claim), stale: [] })
    if (path === '/api/settlement-claims') return json({ claims: [], unassigned: [], staleDesignations: [] })
    if (path.startsWith('/api/rentledger/')) {
      return json({
        statement: { year: 2026, asOf: '2026-12-23', tenancyId: 't1', tenantName: 'Erika Muster', unitName: 'EG', row: null, months: [], open: [], openTotalCents: 0, account: null,
          recording: { rentRecorded: true, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] } },
        depositRentCents: 0, reminder: { asOf: '2026-12-23', open: [], totalCents: 0 },
      })
    }
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Page() {
  const [target, setTarget] = useState<FileTarget | null>(null)
  return <UIProvider><TenancyFileHost target={target} onTarget={setTarget} onJump={(p, j) => jumps.push([p, j])}><TenantName tenancyId="t1" name="Erika Muster" propertyId="p2" /></TenancyFileHost></UIProvider>
}
const openFile = async () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('button', { name: 'Erika Muster, Akte öffnen' }))
  return within(await screen.findByRole('dialog', { name: 'Akte: Erika Muster' }))
}

test('Offenes mit Sprung, bezahlte Forderung im Verlauf; der Sprung schließt das Fenster und nennt Objekt und Jahr', async () => {
  const d = await openFile()
  const open = within(await d.findByRole('region', { name: 'Was ist offen?' }))
  expect(open.getAllByRole('listitem')).toHaveLength(1)
  const history = within(d.getByRole('region', { name: 'Verlauf' }))
  // Zehn Einträge: Mietbeginn, fünf Forderungen, vier Zahlungen; gezeigt acht
  expect(history.getAllByRole('listitem')).toHaveLength(8)
  fireEvent.click(history.getByRole('button', { name: 'Alle 10 Einträge zeigen' }))
  expect(history.getAllByRole('listitem')).toHaveLength(10)
  fireEvent.click(history.getByRole('button', { name: /^Öffnen: Schlüssel 3: .*gezahlt vom 15\.03\.2025$/ }))
  expect(jumps).toEqual([['p2', { label: 'Im Mietkonto öffnen', target: 'mietkonto:zahlungen', focus: { kind: 'section', section: 'tenantClaims' }, year: 2025 }]])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('Scheitert der Stand, steht der Fehler da; Eckdaten und Dokumente bleiben, „Nichts offen“ steht nicht da', async () => {
  failClaims = true
  const d = await openFile()
  await d.findByRole('region', { name: 'Eckdaten' })
  await d.findByText(/Datenbank belegt/)
  expect(d.queryByText(/ichts offen/)).toBeNull()
  expect(d.queryByRole('region', { name: 'Verlauf' })).toBeNull()
  expect(d.getByRole('button', { name: '+ Dokument anlegen' })).toBeTruthy()
})

test('Durchsicht S4: Scheitern die Dokumente, steht keine Anzahl da', async () => {
  failDocs = true
  const d = await openFile()
  await d.findByText(/Ordner fehlt/)
  expect(d.getByRole('heading', { name: 'Dokumente' })).toBeTruthy()
  expect(d.queryByText(/Dokumente \(0\)/)).toBeNull()
})
