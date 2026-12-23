// @vitest-environment jsdom
// Die Akte des Objekts (#1168) als Fenster: Wohnungen mit Mieter und Offenem, Dokumente nur des Hauses, Wechsel zur Wohnung und
// zum Mieter und zurück zum Objekt im selben Fenster; ohne Mietkonto behauptet nichts „Nichts offen“.
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { FileJump } from '../tenancyFile'
import { PropertyName, TenancyFileHost, type FileTarget } from '../tenancyFileContext'
import { UIProvider } from './feedback'

vi.mock('../property', async (original) => ({
  ...await original<typeof import('../property')>(),
  useOptionalProperty: () => ({ properties: [{ id: 'p2', name: 'Haus Birke', address: 'Birkenweg 1', kind: 'mfh', lockKeys: [{ kind: 'Haustür', count: 5 }] }], property: null }),
}))
const doc = (id: string, over: Record<string, unknown>) => ({ id, propertyId: 'p2', unitId: null, tenancyId: null, subjectLabel: 'Haus', kind: 'notiz', date: '2026-01-01', title: id, file: null, text: 'x', ...over })
let failLedger = false
let upcoming: unknown[] = []
let duties: unknown[] = []
const jumps: [string | null, FileJump][] = []
const asked: string[] = []

beforeEach(() => {
  failLedger = false
  upcoming = []
  duties = []
  jumps.length = 0
  asked.length = 0
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url)
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/tenancies') return json([{ id: 't1', unitId: 'u1', tenantName: 'Erika Muster', persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }])
    if (path === '/api/units') return json([{ id: 'u1', propertyId: 'p2', name: 'EG', areaM2: 50 }, { id: 'u2', propertyId: 'p2', name: 'OG', areaM2: 50 }])
    if (path === '/api/documents') return json([doc('Hausordnung', {}), doc('Grundriss', { unitId: 'u1' }), doc('Mietvertrag', { unitId: 'u1', tenancyId: 't1' })])
    if (path === '/api/duties') return json({ today: '2026-12-23', items: duties })
    if (path === '/api/upcoming') return json({ today: '2026-12-23', until: '2027-03-23', items: upcoming })
    if (path === '/api/tenant-claims') return json({ claims: [], stale: [] })
    if (path === '/api/settlement-claims') return json({ claims: [], unassigned: [], staleDesignations: [] })
    const view = {
      statement: { year: 2026, asOf: '2026-12-23', tenancyId: 't1', tenantName: 'Erika Muster', unitName: 'EG', row: null, months: [], open: [], openTotalCents: 5000,
        account: { notDemandableCents: 0, deferredCents: 0, closingBalanceCents: -5000 }, recording: { rentRecorded: true, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] } },
      depositRentCents: 0, reminder: { asOf: '2026-12-23', open: [], totalCents: 5000 },
    }
    if (path.endsWith('/statements')) return failLedger ? json({ error: 'Datenbank belegt' }, 500) : json([view])
    if (path.includes('/statement/')) return json(view)
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function Page() {
  const [target, setTarget] = useState<FileTarget | null>(null)
  return <UIProvider><TenancyFileHost target={target} onTarget={setTarget} onJump={(p, j) => jumps.push([p, j])}><PropertyName propertyId="p2" name="Haus Birke" /></TenancyFileHost></UIProvider>
}
const openFile = async () => {
  render(<Page />)
  fireEvent.click(screen.getByRole('button', { name: 'Haus Birke, Akte öffnen' }))
  return within(await screen.findByRole('dialog', { name: 'Akte: Haus Birke' }))
}

test('Wohnungen mit Mieter und Offenem, Schlüssel, nur die Dokumente des Hauses; ein einziger Aufruf für alle Auszüge', async () => {
  const d = await openFile()
  const units = within(await d.findByRole('region', { name: 'Wohnungen' }))
  expect(await units.findByText(/1 offen/)).toBeTruthy()
  expect(units.getByRole('button', { name: 'Erika Muster, Akte öffnen' })).toBeTruthy()
  expect(d.getByText('5 × Haustür')).toBeTruthy()
  const docs = within(d.getByRole('region', { name: 'Dokumente' }))
  expect(await docs.findByText('Dokumente (1)')).toBeTruthy()
  expect(docs.queryByText('Mietvertrag')).toBeNull()
  expect(asked.filter((u) => u.includes('/api/rentledger/'))).toHaveLength(1)
  expect(asked.filter((u) => !u.includes('property=p2'))).toEqual([])
  fireEvent.click(d.getByRole('button', { name: 'Öffnen: Erika Muster, Miete' }))
  expect(jumps[0]?.[0]).toBe('p2')
})

test('Zur Wohnung, zum Mieter und zurück zum Objekt im selben Fenster', async () => {
  const d = await openFile()
  fireEvent.click(await d.findByRole('button', { name: 'EG, Akte öffnen' }))
  const unit = within(await screen.findByRole('dialog', { name: 'Akte: EG' }))
  fireEvent.click(await unit.findByRole('button', { name: 'Haus Birke, Akte öffnen' }))
  const again = within(await screen.findByRole('dialog', { name: 'Akte: Haus Birke' }))
  const units = within(await again.findByRole('region', { name: 'Wohnungen' }))
  fireEvent.click(units.getByRole('button', { name: 'Erika Muster, Akte öffnen' }))
  const tenant = within(await screen.findByRole('dialog', { name: 'Akte: Erika Muster' }))
  expect(await tenant.findByRole('button', { name: 'Haus Birke, Akte öffnen' })).toBeTruthy()
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
})

test('Scheitert das Mietkonto, steht der Fehler da, keine Zahl und kein „Nichts offen“', async () => {
  failLedger = true
  const d = await openFile()
  await d.findByText(/Datenbank belegt/)
  expect(d.queryByText(/ichts offen/)).toBeNull()
  expect(d.queryByText(/\d offen/)).toBeNull()
  expect(d.getByRole('region', { name: 'Wohnungen' })).toBeTruthy()
})

test('O1: Eine überfällige gesetzliche Prüfung steht vor den Mieten und führt zur Prüfung', async () => {
  duties = [{ id: 'd1', dutyKey: 'smoke', title: 'Prüfung der Therme', equipmentId: 'g', equipmentLabel: 'Therme', kindLabel: 'Therme', unitId: null, unitName: null, meterId: null, norm: null, setting: null,
    rank: 'due', applies: 'yes', responsible: 'landlord', nextDue: '2026-10-01', latestDue: null, lastDoneOn: '2025-10-01', lastDoneMissing: false, intervalMonths: 12, calendarYears: false, note: null }]
  const d = await openFile()
  const open = within(d.getByRole('region', { name: 'Was ist offen?' }))
  const rows = await open.findAllByRole('listitem')
  expect(rows[0]?.textContent).toContain('Prüfung der Therme')
  fireEvent.click(open.getByRole('button', { name: 'Öffnen: Prüfung der Therme' }))
  expect(jumps[0]).toEqual(['p2', { label: 'Prüfung öffnen', target: 'wartung', focus: { kind: 'duty', id: 'd1' } }])
})

test('Offene Einwendung (#1016): steht im Objekt und führt in den Zeitraum der Abrechnung', async () => {
  upcoming = [{ kind: 'openObjection', id: 'openObjection:1', date: '2026-03-01', period: '2025-01', label: '2025', tenancyId: 't1', tenantName: 'Erika Muster', late: false }]
  const d = await openFile()
  fireEvent.click(await d.findByRole('button', { name: 'Öffnen: Erika Muster, Einwendung' }))
  expect(jumps[0]).toEqual(['p2', { label: 'Einwendung öffnen', target: 'abrechnung', focus: { kind: 'section', section: 'objections' }, period: '2025-01' }])
})
