// @vitest-environment jsdom
// Notiz zum Lesen (#886): Eine Notiz im Ordner öffnet sich zum Lesen, ohne das Formular; „Bearbeiten“ ist ein eigener Knopf
// im Fenster und führt in dasselbe Fenster wie „Bearbeiten“ in der Zeile.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { ArchiveInput } from '../../../shared/archiveTree.ts'
import type { DocumentFolder, Property, StoredDocument, Tenancy, Unit, UploadInfo } from '../../../shared/types.ts'
import { UNTERLAGEN_KEY, EMPTY_UNTERLAGEN_STATE } from '../unterlagenView'
import Unterlagen from './Unterlagen'

const doc = (patch: Partial<StoredDocument>): StoredDocument => ({
  id: 'd1', propertyId: 'p1', unitId: 'u1', tenancyId: 't1', equipmentId: null, workId: null, damageId: null, subjectLabel: 'Mietverhältnis', kind: 'sonstiges',
  date: '2025-01-10', title: 'Brief', file: '0123456789abcdef-b.pdf', originalName: 'b.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'x',
  text: null, issuedInvoiceNumber: null, lockedUntil: null, lockRule: null, retainUntil: null, retainRule: null, inTaxZip: false, createdAt: '2025-01-10T00:00:00Z',
  folderId: 'f1', serial: 7, permanent: false, validUntil: null, generatedRef: null,
  ...patch,
})
const folder: DocumentFolder = { id: 'f1', parentFolderId: null, propertyId: 'p1', unitId: null, tenancyId: 't1', equipmentId: null, damageId: null, workId: null, name: 'Streit Nebenkosten 2025', createdAt: '2025-01-01T00:00:00Z' }
const input = (): ArchiveInput => ({
  properties: [{ id: 'p1', name: 'Musterstr. 5', kind: 'mehrfamilienhaus', archivedOn: null } as unknown as Property],
  units: [{ id: 'u1', propertyId: 'p1', name: 'EG links', parentUnitId: null } as unknown as Unit],
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null } as unknown as Tenancy],
  equipment: [], damages: [], works: [], folders: [folder],
  documents: [
    doc({ id: 'brief' }),
    doc({ id: 'notiz', kind: 'notiz', title: 'Telefonat mit Frau Schulz', file: null, originalName: null, mimeType: null, sizeBytes: null, sha256: null, text: 'Rauchmelder im Flur piept.\nTermin am Montag.', serial: 9 }),
  ],
  uploads: [{ file: 'rechnung.pdf', originalName: 'Stadtwerke.pdf', kind: 'receipt', serial: 142, invoiceDate: '2025-01-14', uploadedAt: '2025-01-15T00:00:00Z', folderId: null } as unknown as UploadInfo],
  costItems: [{ id: 'c1', propertyId: 'p1', category: 'Wasser', description: 'Wasser 2025', vendor: 'Stadtwerke', amountCents: 41230, invoiceFile: 'rechnung.pdf', directUnitId: null, participantUnitIds: null, tenancyAmounts: null, customShares: null, paidOn: null }] as unknown as ArchiveInput['costItems'],
  uploadLinks: {},
})

let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'folder:f1', expanded: ['property:p1', 'unit:u1', 'tenancy:t1'] }))
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : init?.body ? JSON.parse(String(init.body)) : null })
    const answer = url === '/api/archive' ? input() : method === 'POST' ? doc({ id: 'neu' }) : { ok: true }
    return new Response(JSON.stringify(answer), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<UIProvider><Unterlagen today="2026-12-05" /></UIProvider>)

test('„Notiz lesen“ zeigt den Text ohne Formular; „Bearbeiten“ im Fenster öffnet das Formular der Notiz', async () => {
  page()
  const table = await screen.findByRole('table', { name: 'Unterlagen in diesem Ordner' })
  // Nur eine Notiz hat den Knopf
  expect(within(table).getAllByRole('button', { name: /^Notiz lesen/ })).toHaveLength(1)
  fireEvent.click(within(table).getByRole('button', { name: 'Notiz lesen: Telefonat mit Frau Schulz' }))
  const reader = await screen.findByRole('dialog', { name: 'Telefonat mit Frau Schulz' })
  expect(within(reader).getByText(/Rauchmelder im Flur piept\./).textContent).toBe('Rauchmelder im Flur piept.\nTermin am Montag.')
  expect(within(reader).queryByRole('textbox')).toBeNull()
  fireEvent.click(within(reader).getByRole('button', { name: '✎ Bearbeiten' }))
  const form = await screen.findByRole('dialog', { name: /Notiz|Dokument/ })
  expect((within(form).getByRole('textbox', { name: /Text/ }) as HTMLTextAreaElement).value).toBe('Rauchmelder im Flur piept.\nTermin am Montag.')
  expect(screen.queryByRole('dialog', { name: 'Telefonat mit Frau Schulz' })).toBeNull()
})
