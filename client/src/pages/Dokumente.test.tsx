// @vitest-environment jsdom
// Die Seite „Dokumente“ (#802, Entwurf 10.5, 11.6): Liste, ehemalige Mieter ausgeblendet mit Mietende, Schloss statt
// „Löschen“ bei einer Sperre, Löschen mit Rückfrage und `confirm=1`.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { StoredDocument } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import Dokumente from './Dokumente'

const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', tenancyId: null, equipmentId: null, workId: null, damageId: null, subjectLabel: 'Wohnung EG', kind: 'versicherung',
  date: '2025-01-10', title: 'Police', file: '0123456789abcdef-p.pdf', originalName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x',
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: false, createdAt: '2025-01-10T00:00:00Z',
  folderId: null, serial: null, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const units = [{ id: 'u1', propertyId: 'p1', name: 'EG' }] as Unit[]
const tenancies = [
  { id: 'alt', unitId: 'u1', tenantName: 'Alt', start: '2015-01-01', end: '2020-12-31' },
  { id: 'neu', unitId: 'u1', tenantName: 'Neu', start: '2021-01-01', end: null },
] as Tenancy[]

let sent: { url: string; method: string }[]
let listed: StoredDocument[]
beforeEach(() => {
  sent = []
  listed = [
    doc({ id: 'police' }),
    doc({ id: 'vertrag-alt', tenancyId: 'alt', kind: 'mietvertrag', title: 'Vertrag Alt', date: '2014-12-01', subjectLabel: 'Mietverhältnis Wohnung EG, ab 01.01.2015 bis 31.12.2020' }),
    doc({ id: 'rechnung', title: 'Rechnung 2025', kind: 'sonstiges', lockedUntil: '2099-12-31', lockRule: 'ustg.invoice-retention-years' }),
  ]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push({ url, method: init?.method ?? 'GET' })
    return new Response(JSON.stringify(init?.method === 'DELETE' ? { ok: true } : listed), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Dokumente ehemaliger Mieter erst auf Wunsch, mit Mietende; ein gesperrtes trägt das Schloss statt „Löschen“', async () => {
  render(<UIProvider><Dokumente units={units} tenancies={tenancies} /></UIProvider>)
  const table = await screen.findByRole('table', { name: 'Dokumente' })
  expect(within(table).getByText('Police')).toBeTruthy()
  expect(within(table).queryByText('Vertrag Alt')).toBeNull()
  fireEvent.click(screen.getByLabelText(/Ehemalige Mieter zeigen \(1\)/))
  expect(within(table).getByText('Vertrag Alt')).toBeTruthy()
  expect(within(table).getByText(/Mietende 31\.12\.2020/)).toBeTruthy()
  const locked = within(table).getByText('Rechnung 2025').closest('tr')
  if (!locked) throw new Error('keine Zeile')
  expect(within(locked).getByText('Aufbewahren mindestens bis 31.12.2099 (§ 14b UStG)')).toBeTruthy()
  expect(within(locked).queryByRole('button', { name: /Löschen/ })).toBeNull()
})

test('Löschen fragt und schickt die Bestätigung mit', async () => {
  render(<UIProvider><Dokumente units={units} tenancies={tenancies} /></UIProvider>)
  const row = (await screen.findByText('Police')).closest('tr')
  if (!row) throw new Error('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: 'Löschen …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText(/„Police“ wird gelöscht\./)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/documents/police?confirm=1')).toBe(true))
})

// Durchsicht S5: Jede Zeile lässt sich bearbeiten, auch eine gesperrte (dort nur Bezug, Haken und Aufbewahrung).
test('„Bearbeiten“ öffnet das Fenster mit dem gespeicherten Stand', async () => {
  render(<UIProvider><Dokumente units={units} tenancies={tenancies} /></UIProvider>)
  const row = (await screen.findByText('Police')).closest('tr')
  if (!row) throw new Error('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: 'Bearbeiten: Police' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument bearbeiten' })
  expect((within(drawer).getByLabelText(/^Titel/) as HTMLInputElement).value).toBe('Police')
})
