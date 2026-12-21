// @vitest-environment jsdom
// Forderungen im Ordner des Mieters (#1083, Durchsicht S1, S3): „Im Mietkonto öffnen“ wechselt wie ein Treffer der Suche in
// das Objekt des Mietverhältnisses, sagt es und öffnet das Mietkonto im Jahr der Forderungen, damit die Karte „Sonstige
// Forderungen“ sie zeigt, auch eine längst beglichene eines früheren Mieters.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ArchiveInput } from '../../shared/archiveTree.ts'
import type { Property, Tenancy, Unit } from './types'
import App from './App'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 5000 }

const PROPERTIES: Property[] = [
  { id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
  { id: 'objekt-2', name: 'Am Bach 3', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
]
const UNITS: Unit[] = [
  { id: 'eg', propertyId: 'objekt-1', name: 'Erdgeschoss', areaM2: 80, participates: true },
  { id: 'bach', propertyId: 'objekt-2', name: 'Wohnung 3', areaM2: 70, participates: true },
]
const TENANCIES: Tenancy[] = [
  { id: 't-a', unitId: 'eg', tenantName: 'Schulz', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
  { id: 't-b', unitId: 'bach', tenantName: 'Jürgen Müller', persons: 1, personHistory: [], start: '2019-04-01', end: '2022-12-31', prepayments: [], prepaymentOverrides: {}, baseRents: [] },
]
const ARCHIVE: ArchiveInput = {
  properties: PROPERTIES, units: UNITS, tenancies: TENANCIES, equipment: [], damages: [], works: [], folders: [], documents: [], uploads: [], costItems: [], uploadLinks: {},
  claims: [{
    designation: 'forderung:c1', tenancyId: 't-b', tenantName: 'Jürgen Müller', unitName: 'Wohnung 3', kind: 'key', label: 'Schlüssel: Haustür vom 10.01.2023',
    date: '2023-01-10', amountCents: 4500, paidCents: 4500, openCents: 0, claimId: 'c1', reason: 'Haustür', taxable: true,
    payments: [{ paymentId: 'k', date: '2023-02-01', cents: 4500, fromDeposit: true }],
  }],
}

beforeEach(() => {
  try { localStorage.clear() } catch { /* ohne Speicher nichts zu räumen */ }
  try { sessionStorage.clear() } catch { /* ebenso */ }
  sessionStorage.setItem('mietfuchs.unterlagen', JSON.stringify({ view: 'tree', selected: 'claims:tenancy:t-b', expanded: ['property:objekt-2', 'unit:bach', 'tenancy:t-b'], query: '', year: '', kind: '' }))
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }))
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path = '', query = ''] = url.split('?')
    const property = new URLSearchParams(query).get('property')
    if (path === '/api/archive') return json(ARCHIVE)
    if (path === '/api/properties') return json(PROPERTIES)
    if (path === '/api/settings') return json({ landlordName: '', iban: '', paymentDeadlineDays: 30 })
    if (path === '/api/units') return json(UNITS.filter((u) => !property || u.propertyId === property))
    if (path === '/api/tenancies') return json(TENANCIES.filter((t) => !property || UNITS.find((u) => u.id === t.unitId)?.propertyId === property))
    if (path.startsWith('/api/rentledger/')) return json({ year: Number(path.split('/')[3]), rows: [], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } })
    if (path === '/api/tenant-claims') return json({ claims: ARCHIVE.claims, stale: [] })
    if (path === '/healthz') return json({ ok: true })
    if (path === '/api/update') return json({ current: '0.8.0', mode: 'npm' })
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('„Im Mietkonto öffnen“ in einem anderen Objekt: wechselt, sagt es, Mietkonto im Jahr der Forderung', async () => {
  window.location.hash = '#unterlagen'
  render(<App />)
  const nav = await screen.findByRole('navigation', { name: 'Hauptnavigation' }, SLOW)
  fireEvent.click(within(nav).getByRole('button', { name: 'Unterlagen' }))
  await screen.findByRole('table', { name: 'Forderungen' }, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Im Mietkonto öffnen' }))
  expect(await screen.findByText('Objekt gewechselt: „Am Bach 3“', undefined, SLOW)).toBeTruthy()
  await screen.findByRole('heading', { level: 1, name: /Mietkonto/ }, SLOW)
  await waitFor(() => expect((within(nav).getByRole('combobox', { name: 'Abrechnungsjahr' }) as HTMLSelectElement).value).toMatch(/^2023/), SLOW)
})
