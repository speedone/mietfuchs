// @vitest-environment jsdom
// Der Eingang nimmt jede Datei (#802, Entwurf 8, 14.3, 14.5): Was er am Namen als Dokument erkennt, wird nur gespeichert,
// geht nie an die KI und steht mit Art, Platz und Datum zur Bestätigung; „Passt“ legt es in die Unterlagen. Die
// Entscheidung je Datei prüft intakeClassify.test.ts; hier, was nur die Seite zeigt und schickt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Settings, Tenancy, Unit, UploadInfo } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Eingang from './Eingang'

const PROPS = [{ id: 'p1', name: 'Lindenstraße', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }] as Property[]
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG links', areaM2: 70, participates: true }]
const TENANCIES = [{ id: 't1', unitId: 'u1', tenantName: 'Anna Schulz', start: '2021-03-01', end: null, persons: 2, prepayments: [], prepaymentOverrides: {} }] as unknown as Tenancy[]
const LOCAL = { aiExternal: { text: false, images: false } } as unknown as Settings

const up = (file: string, originalName: string, mimeType = 'application/pdf'): UploadInfo => ({
  file, size: 10, mtime: '2026-01-02T10:00:00.000Z', originalName, mimeType,
  uploadedAt: '2026-01-02T10:00:00.000Z', sha256: file, propertyId: 'p1', year: new Date().getFullYear() - 1, invoiceDate: null, kind: 'receipt', folderId: null, serial: null,
})

let sent: { url: string; method: string; body: Record<string, unknown> }[]
let uploads: UploadInfo[]
let folders: Record<string, unknown>[]
let refuseAsDocument = false
let fetched: string[]

beforeEach(() => {
  localStorage.clear()
  sent = []
  uploads = []
  folders = []
  refuseAsDocument = false
  fetched = []
  let n = 0
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = new URL(url, 'http://x')
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      const body = init?.body instanceof FormData
        ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : (v as File).name]))
        : JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ url: u.pathname, method, body })
      if (u.pathname === '/api/upload') {
        const name = String(body.file)
        const file = `${++n}_${name}`
        uploads = [...uploads, up(file, name, /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'application/pdf')]
        return json({ file })
      }
      if (u.pathname.endsWith('/as-document')) {
        if (refuseAsDocument) return json({ error: 'Dieser Beleg hängt an einer Kostenposition und bleibt deshalb eine Rechnung.' }, 409)
        const file = decodeURIComponent(u.pathname.split('/')[3] ?? '')
        uploads = uploads.filter((x) => x.file !== file)
        return json({ id: 'd1', ...body, serial: 1 }, 201)
      }
      if (u.pathname === '/api/document-folders') {
        const folder = { id: `f${folders.length + 1}`, parentFolderId: body.parentFolderId ?? null, propertyId: null, unitId: null, tenancyId: null, equipmentId: null, damageId: null, workId: null, ...(body.anchor as object ?? {}), name: body.name }
        folders = [...folders, folder]
        return json(folder, 201)
      }
      if (u.pathname === '/api/intake') return json({ error: 'nicht erreichbar', reason: 'unreachable', kept: true, file: String(body.existingFile ?? '') }, 502)
      return json({ ok: true })
    }
    fetched.push(u.pathname)
    if (u.pathname === '/api/properties') return json(PROPS)
    if (u.pathname === '/api/uploads') return json(uploads)
    if (u.pathname === '/api/tenancies') return json(TENANCIES)
    if (u.pathname === '/api/document-folders') return json(folders)
    if (u.pathname === '/api/ai/status') return json({ ok: true })
    if (u.pathname.startsWith('/api/settlement/')) return json({ statements: [], landlord: { rows: [], totalCents: 0 } })
    if (u.pathname.startsWith('/uploads/')) return new Response(new Blob(['%PDF'], { type: 'application/pdf' }), { status: 200 })
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderInbox = () => render(
  <UIProvider>
    <PeriodProvider>
      <PropertyProvider>
        <Eingang units={UNITS} settings={LOCAL} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>
  </UIProvider>,
)
// Bereit, wenn die Mietverhältnisse für den Platz da sind
const ready = async (container: HTMLElement) => {
  await waitFor(() => expect(container.querySelector('input[aria-label="Dateien auswählen"]')).toBeTruthy())
  await waitFor(() => expect(fetched).toContain('/api/tenancies'))
  await new Promise((r) => setTimeout(r, 0))
}
const dropInto = (container: HTMLElement, files: File[]) =>
  fireEvent.change(container.querySelector('input[aria-label="Dateien auswählen"]') as HTMLInputElement, { target: { files } })
const rowOf = (file: string) => document.querySelector<HTMLElement>(`[data-intake-file="${file}"]`) ?? expect.fail(`keine Zeile für ${file}`)

test('ein Mietvertrag wird gespeichert, geht nicht an die KI und steht mit Art und Mieter zur Bestätigung', async () => {
  const { container } = renderInbox()
  await ready(container)
  dropInto(container, [new File(['%PDF'], 'Mietvertrag_Schulz_2021-02-15.pdf', { type: 'application/pdf' })])
  await screen.findByRole('heading', { name: /Dokumente bestätigen \(1\)/ })
  const row = rowOf('1_Mietvertrag_Schulz_2021-02-15.pdf')
  // Der angezeigte Wert jedes Auswahlfelds ist der gespeicherte (client/CLAUDE.md, Tests)
  const kind = within(row).getByLabelText(/^Art/) as HTMLSelectElement
  expect(kind.selectedOptions[0]?.textContent).toBe('Mietvertrag')
  const place = within(row).getByLabelText(/^Platz/) as HTMLSelectElement
  expect(place.selectedOptions[0]?.textContent).toBe('EG links: Anna Schulz (ab 2021)')
  expect((within(row).getByLabelText(/^Datum/) as HTMLInputElement).value).toBe('2021-02-15')
  expect(sent.some((r) => r.url === '/api/intake')).toBe(false)

  fireEvent.click(within(row).getByRole('button', { name: /Passt/ }))
  await waitFor(() => expect(sent.find((r) => r.url.endsWith('/as-document'))).toBeTruthy())
  expect(sent.find((r) => r.url.endsWith('/as-document'))).toEqual({
    url: `/api/uploads/${encodeURIComponent('1_Mietvertrag_Schulz_2021-02-15.pdf')}/as-document`, method: 'POST',
    body: { kind: 'mietvertrag', date: '2021-02-15', title: 'Mietvertrag Schulz 2021-02-15', propertyId: 'p1', tenancyId: 't1' },
  })
  await waitFor(() => expect(screen.queryByRole('heading', { name: /Dokumente bestätigen/ })).toBeNull())
  expect(sent.some((r) => r.url === '/api/intake')).toBe(false)
})

test('ohne Art kein „Passt“; ein Fehler steht an der Zeile, die Zeile bleibt', async () => {
  const { container } = renderInbox()
  await ready(container)
  dropInto(container, [new File(['x'], 'Notizen.docx', { type: 'application/msword' })])
  const row = await waitFor(() => rowOf('1_Notizen.docx'))
  fireEvent.click(within(row).getByRole('button', { name: /Passt/ }))
  expect(await within(row).findByText('Bitte wählen Sie die Art des Dokuments.')).toBeTruthy()
  expect(sent.some((r) => r.url.endsWith('/as-document'))).toBe(false)
  fireEvent.change(within(row).getByLabelText(/^Art/), { target: { value: 'sonstiges' } })
  refuseAsDocument = true
  fireEvent.click(within(row).getByRole('button', { name: /Passt/ }))
  expect(await within(row).findByText(/bleibt deshalb eine Rechnung/)).toBeTruthy()
  expect(rowOf('1_Notizen.docx')).toBeTruthy()
})

test('„Ist eine Rechnung oder ein Zählerfoto“ gibt die Datei an die Auswertung zurück', async () => {
  const { container } = renderInbox()
  await ready(container)
  dropInto(container, [new File(['%PDF'], 'Angebot Dach.jpg', { type: 'image/jpeg' })])
  const row = await waitFor(() => rowOf('1_Angebot Dach.jpg'))
  fireEvent.click(within(row).getByRole('button', { name: /ist eine Rechnung oder ein Zählerfoto/ }))
  await waitFor(() => expect(sent.find((r) => r.url === '/api/intake')?.body.existingFile).toBe('1_Angebot Dach.jpg'))
})

test('„Ist keine Rechnung“ an einem Beleg ohne Position stellt ihn zur Bestätigung, ein Bild als Foto', async () => {
  uploads = [up('7_IMG_2025.jpg', 'IMG_2025.jpg', 'image/jpeg')]
  renderInbox()
  fireEvent.click(await screen.findByRole('button', { name: 'IMG_2025.jpg ist keine Rechnung' }, { timeout: 5000 }))
  const row = await waitFor(() => rowOf('7_IMG_2025.jpg'))
  expect((within(row).getByLabelText(/^Art/) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Foto')
  expect((within(row).getByLabelText(/^Platz/) as HTMLSelectElement).selectedOptions[0]?.textContent).toBe('Haus allgemein')
  // Er steht nicht zugleich unter „Ohne Position“
  expect(screen.queryByRole('button', { name: 'IMG_2025.jpg ist keine Rechnung' })).toBeNull()
})

test('„Ordner übernehmen“ legt die Unterordner am Platz an, einmal je Pfad', async () => {
  const { container } = renderInbox()
  await ready(container)
  fireEvent.click(screen.getByRole('checkbox', { name: /Ordner übernehmen/ }))
  const withPath = (name: string, path: string) => {
    const f = new File(['%PDF'], name, { type: 'application/pdf' })
    Object.defineProperty(f, 'webkitRelativePath', { value: path })
    return f
  }
  fireEvent.change(container.querySelector('input[aria-label="Ordner einlesen"]') as HTMLInputElement, {
    target: { files: [withPath('Brief_2024-01-10.pdf', 'Haus/Schulz/Schriftverkehr/Brief_2024-01-10.pdf'), withPath('Kündigung_2024-02-01.pdf', 'Haus/Schulz/Schriftverkehr/Kündigung_2024-02-01.pdf')] },
  })
  await screen.findByRole('heading', { name: /Dokumente bestätigen \(2\)/ })
  fireEvent.click(screen.getByRole('button', { name: 'Alle bestätigen (2)' }))
  await waitFor(() => expect(sent.filter((r) => r.url.endsWith('/as-document')).length).toBe(2))
  expect(sent.filter((r) => r.url === '/api/document-folders').map((r) => r.body)).toEqual([
    { name: 'Schriftverkehr', anchor: { propertyId: 'p1', unitId: null, tenancyId: 't1' } },
  ])
  expect(sent.filter((r) => r.url.endsWith('/as-document')).map((r) => r.body.folderId)).toEqual(['f1', 'f1'])
})
