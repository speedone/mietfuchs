// @vitest-environment jsdom
// Die Seite „Unterlagen“ (#802, Entwurf 2026-12-05 Abschnitte 5.3, 5.4): Pfadzeile, Ablage im gewählten Ordner, Tastatur
// des Baums, „Als ZIP“, Suche mit Sprung, Liste als Karten am Handy, Schloss statt „Löschen“ und Löschen mit Rückfrage.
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
    doc({ id: 'gesperrt', title: 'Rechnung 2025', folderId: 'f1', serial: 8, lockedUntil: '2099-12-31', lockRule: 'ustg.invoice-retention-years' }),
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

test('Pfadzeile, Liste mit Nummer, „Als ZIP“ des Ordners und die Liste als Karten am Handy', async () => {
  page()
  const path = await screen.findByRole('navigation', { name: 'Pfad' })
  expect(path.textContent).toBe('Musterstr. 5 › EG links › Schulz (seit 2021) › Streit Nebenkosten 2025')
  const table = screen.getByRole('table', { name: 'Unterlagen in diesem Ordner' })
  expect(table.classList.contains('stacked')).toBe(true)
  expect(within(table).getByText('0007')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Als ZIP' }).getAttribute('href')).toBe('/api/archive/zip?node=folder%3Af1')
  // Gesperrt: Schloss mit Satz statt „Löschen“
  const locked = within(table).getByRole('link', { name: 'Rechnung 2025' }).closest('tr') ?? expect.fail('keine Zeile')
  expect(within(locked).getByText('Aufbewahren mindestens bis 31.12.2099 (§ 14b UStG)')).toBeTruthy()
  expect(within(locked).queryByRole('button', { name: /Löschen/ })).toBeNull()
})

test('„Dateien ablegen“ legt im gewählten Ordner ab: der Rumpf nennt den Ordner und das Mietverhältnis', async () => {
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Dateien ablegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument ablegen' })
  expect(within(drawer).getByText(/Streit Nebenkosten 2025/)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'schreiben' } })
  fireEvent.change(within(drawer).getByLabelText('Datei'), { target: { files: [new File(['%PDF'], 'Mahnung.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ folderId: 'f1', tenancyId: 't1', kind: 'schreiben' }))
  expect(sent.find((s) => s.method === 'POST')?.url).toBe('/api/documents?property=p1')
})

test('Tastatur: Pfeil rechts klappt einen Ordner auf, Pfeil links wieder zu', async () => {
  sessionStorage.clear()
  page()
  const tree = await screen.findByRole('tree', { name: 'Unterlagen' })
  const house = within(tree).getByText('Musterstr. 5').closest('[role="treeitem"]') as HTMLElement
  expect(house.getAttribute('aria-expanded')).toBe('false')
  house.focus()
  fireEvent.keyDown(house, { key: 'ArrowRight' })
  expect(house.getAttribute('aria-expanded')).toBe('true')
  expect(within(tree).getByText('EG links')).toBeTruthy()
  fireEvent.keyDown(house, { key: 'ArrowLeft' })
  expect(house.getAttribute('aria-expanded')).toBe('false')
})

test('Suche nach der Belegnummer zeigt den Platz und springt in den Ordner', async () => {
  page()
  fireEvent.change(await screen.findByLabelText(/^Suchen/), { target: { value: '0142' } })
  const hits = await screen.findByRole('list', { name: 'Treffer' })
  expect(within(hits).getByText('Musterstr. 5 › Haus allgemein')).toBeTruthy()
  fireEvent.click(within(hits).getByRole('button', { name: /Im Ordner zeigen/ }))
  expect((await screen.findByRole('navigation', { name: 'Pfad' })).textContent).toBe('Musterstr. 5 › Haus allgemein')
  expect(screen.getByText('412,30 €')).toBeTruthy()
})

test('Löschen fragt und schickt die Bestätigung mit', async () => {
  page()
  const row = (await screen.findByRole('link', { name: 'Brief' })).closest('tr') ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /Löschen/ }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText(/„Brief“ wird gelöscht\./)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/documents/brief?confirm=1&property=p1')).toBe(true))
})

test('„Bearbeiten“ öffnet das Fenster mit dem gespeicherten Stand und „Gilt dauerhaft“', async () => {
  page()
  const row = (await screen.findByRole('link', { name: 'Brief' })).closest('tr') ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: 'Bearbeiten: Brief' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument bearbeiten' })
  expect((within(drawer).getByLabelText(/^Titel/) as HTMLInputElement).value).toBe('Brief')
  const permanent = within(drawer).getByLabelText('Gilt dauerhaft') as HTMLInputElement
  expect(permanent.checked).toBe(false)
  fireEvent.click(permanent)
  fireEvent.change(within(drawer).getByLabelText(/^Gilt bis/), { target: { value: '2030-12-31' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ permanent: true, validUntil: '2030-12-31' }))
})
