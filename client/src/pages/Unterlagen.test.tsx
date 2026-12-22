// @vitest-environment jsdom
// Die Seite „Unterlagen“ (#802, Entwurf 2026-12-05 Abschnitte 5.3, 5.4): Pfadzeile, Ablage im gewählten Ordner, Tastatur
// des Baums, „Als ZIP“, Suche mit Sprung, Liste als Karten am Handy, Schloss statt „Löschen“ und Löschen mit Rückfrage.
import { deleteInDrawer } from '../testing/deleteInDrawer'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2021-03-01', end: null, tenantNumber: 'M-2021/04' } as unknown as Tenancy],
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

test('„+ Dokument anlegen“ legt im gewählten Ordner ab: der Rumpf nennt den Ordner und das Mietverhältnis', async () => {
  page()
  fireEvent.click(await screen.findByRole('button', { name: '+ Dokument anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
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
  // Durchsicht S3: Ebene, Stelle und Zahl der Geschwister
  const unit = within(tree).getByText('EG links').closest('[role="treeitem"]') as HTMLElement
  expect([unit.getAttribute('aria-level'), unit.getAttribute('aria-posinset'), unit.getAttribute('aria-setsize')]).toEqual(['2', '2', '2'])
  expect([house.getAttribute('aria-posinset'), house.getAttribute('aria-setsize')]).toEqual(['1', '2'])
  fireEvent.keyDown(house, { key: 'ArrowLeft' })
  expect(house.getAttribute('aria-expanded')).toBe('false')
})

test('Suche nach der Belegnummer zeigt den Platz und springt in den Ordner', async () => {
  page()
  fireEvent.change(await screen.findByLabelText(/^Suchen/), { target: { value: '0142' } })
  const hits = await screen.findByRole('table', { name: 'Treffer' })
  fireEvent.click(within(hits).getByRole('button', { name: /^Musterstr. 5 › Haus allgemein/ }))
  expect((await screen.findByRole('navigation', { name: 'Pfad' })).textContent).toBe('Musterstr. 5 › Haus allgemein')
  expect(screen.getByText('412,30 €')).toBeTruthy()
})

test('Der Hinweis am Suchfeld nennt die Mieternummer (#902, Durchsicht S1)', async () => {
  page()
  const field = await screen.findByLabelText(/^Suchen/)
  const hint = (field.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
  expect(hint).toMatch(/Mieternummer/)
})

test('Suche nach der Mieternummer (#902) nennt das Mietverhältnis und springt in seinen Ordner', async () => {
  page()
  fireEvent.change(await screen.findByLabelText(/^Suchen/), { target: { value: 'm-2021/04' } })
  const found = await screen.findByRole('list', { name: 'Mietverhältnisse' })
  expect(within(found).getByText('Schulz (seit 2021)')).toBeTruthy()
  expect(within(found).getByText(/Mieternummer M-2021\/04/)).toBeTruthy()
  // Die Unterlagen des Mieters stehen darunter als Treffer.
  expect(within(screen.getByRole('table', { name: 'Treffer' })).getAllByRole('row').length).toBeGreaterThan(1)
  fireEvent.click(within(found).getByRole('button', { name: /Ordner zeigen/ }))
  expect((await screen.findByRole('navigation', { name: 'Pfad' })).textContent).toBe('Musterstr. 5 › EG links › Schulz (seit 2021)')
})

// Gelöscht wird im Fenster „Dokument bearbeiten“, nicht in der Zeile (Rückmeldung zu #991)
test('Löschen im Fenster „Bearbeiten“ fragt, schickt die Bestätigung mit und schließt das Fenster', async () => {
  page()
  const row = (await screen.findByRole('link', { name: 'Brief' })).closest('tr') ?? expect.fail('keine Zeile')
  expect(within(row).queryByRole('button', { name: /Löschen/ })).toBeNull()
  fireEvent.click(within(row).getByRole('button', { name: '✎ Bearbeiten: Brief' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument bearbeiten' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Löschen …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText(/„Brief“ wird gelöscht\./)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/documents/brief?confirm=1&property=p1')).toBe(true))
  await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: 'Dokument bearbeiten' })).toBeNull())
})

test('Gesperrtes Dokument: „Löschen …“ im Fenster ist gesperrt und nennt die Aufbewahrungsfrist', async () => {
  page()
  const row = (await screen.findByRole('link', { name: 'Rechnung 2025' })).closest('tr') ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: '✎ Bearbeiten: Rechnung 2025' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument bearbeiten' })
  const remove = within(drawer).getByRole('button', { name: 'Löschen …' }) as HTMLButtonElement
  expect(remove.disabled).toBe(true)
  expect(document.getElementById(remove.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Aufbewahren mindestens bis 31.12.2099 (§ 14b UStG)')
})

test('„Bearbeiten“ öffnet das Fenster mit dem gespeicherten Stand und „Gilt dauerhaft“', async () => {
  page()
  const row = (await screen.findByRole('link', { name: 'Brief' })).closest('tr') ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: '✎ Bearbeiten: Brief' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument bearbeiten' })
  expect((within(drawer).getByLabelText(/^Titel/) as HTMLInputElement).value).toBe('Brief')
  const permanent = within(drawer).getByLabelText('Gilt dauerhaft') as HTMLInputElement
  expect(permanent.checked).toBe(false)
  fireEvent.click(permanent)
  fireEvent.change(within(drawer).getByLabelText(/^Gilt bis/), { target: { value: '2030-12-31' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ permanent: true, validUntil: '2030-12-31' }))
})

// Durchsicht S1: Ein Sprung nach „Nach Kostenart“ gilt einmal. App.tsx hält ihn, bis die Seite ihn verbraucht hat; danach
// öffnet ein neues Einhängen die zuletzt gewählte Ansicht.
test('Sprung nach „Nach Kostenart“ wird verbraucht: nach Wechsel zu „Ordner“ bleibt es beim neuen Einhängen dabei', async () => {
  let jump = true
  const mount = () => render(<UIProvider><Unterlagen today="2026-12-05" categoryJump={jump} onCategoryJumpDone={() => { jump = false }} categoryView={<p>Register</p>} /></UIProvider>)
  mount()
  await screen.findByText('Register')
  expect(jump).toBe(false)
  fireEvent.change(screen.getByLabelText('Ansicht'), { target: { value: 'tree' } })
  cleanup()
  mount()
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect((screen.getByLabelText('Ansicht') as HTMLSelectElement).value).toBe('tree')
})

// Durchsicht S2: Der Ordner der Belege hat eigene Entwürfe (Zuordnen, Betrag prüfen). Wer die Ansicht wechselt, verliert sie
// nicht: Die Ansicht bleibt eingehängt und ist nur verborgen, wie früher der Reiter der Seite Belege.
function Draft() {
  const [text, setText] = useState('')
  return <input aria-label="Entwurf" value={text} onChange={(e) => setText(e.target.value)} />
}
test('Wechsel aus „Nach Kostenart“ und zurück behält, was dort offen ist', async () => {
  render(<UIProvider><Unterlagen today="2026-12-05" categoryView={<Draft />} /></UIProvider>)
  fireEvent.change(await screen.findByLabelText('Ansicht'), { target: { value: 'category' } })
  fireEvent.change(await screen.findByLabelText('Entwurf'), { target: { value: 'halb fertig' } })
  fireEvent.change(screen.getByLabelText('Ansicht'), { target: { value: 'tree' } })
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect(screen.queryByRole('region', { name: 'Belege nach Kostenart' })).toBeNull()
  fireEvent.change(screen.getByLabelText('Ansicht'), { target: { value: 'category' } })
  expect((await screen.findByLabelText('Entwurf') as HTMLInputElement).value).toBe('halb fertig')
})

// Durchsicht S5: Ein Beleg eines archivierten Objekts steht unter „Archivierte Objekte“; sein Objekt kommt aus der
// Kostenposition, nicht aus dem obersten Knoten des Pfads (der dort keines hat).
test('Verschieben eines Belegs unter „Archivierte Objekte“ bietet die eigenen Ordner seines Objekts an', async () => {
  const archivedInput = (): ArchiveInput => {
    const i = input()
    return { ...i, properties: [{ ...i.properties[0], archivedOn: '2026-01-01' } as unknown as Property] }
  }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(archivedInput()), { status: 200, headers: { 'content-type': 'application/json' } }))
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'common:p1', expanded: ['archived', 'property:p1'] }))
  page()
  fireEvent.click(await screen.findByRole('button', { name: /^Verschieben nach.*Stadtwerke/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Verschieben nach …' })
  expect(within(drawer).getByRole('option', { name: /Streit Nebenkosten 2025/ })).toBeTruthy()
})

// Durchsicht S4: Am Handy steht der Inhalt unter dem Baum, weit unten; nach der Wahl springt die Seite dorthin.
test('Am Handy führt die Wahl eines Ordners zum Inhalt: Titel der Karte hat den Fokus', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  page()
  const tree = await screen.findByRole('tree')
  fireEvent.click(within(tree).getByText('EG links'))
  const title = await screen.findByRole('heading', { level: 3, name: 'EG links' })
  await vi.waitFor(() => expect(document.activeElement).toBe(title))
  expect(scrolled).toHaveBeenCalled()
})

// Durchsicht S6: „Mappe für die Abrechnung“ im Ordner des Mietverhältnisses öffnet die Mappe seines Objekts (Entwurf 5.5).
test('„Mappe für die Abrechnung“ meldet das Objekt des Mietverhältnisses', async () => {
  const pack = vi.fn()
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'tenancy:t1', expanded: ['property:p1', 'unit:u1'] }))
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenPack={pack} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Mappe für die Abrechnung' }))
  expect(pack).toHaveBeenCalledWith('p1')
})

// Einträge „von Mietfuchs“ (Entwurf 14.2): ohne Datei „Druckansicht“ und „PDF dazulegen …“, mit PDF ein Link wie jedes Dokument.
test('Eintrag „von Mietfuchs“: „Druckansicht“ führt zur Abrechnung, „PDF dazulegen …“ schickt die Datei an den Eintrag', async () => {
  const base = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/archive') {
      const data = input()
      data.documents = [...data.documents, doc({ id: 'gen', title: 'Nebenkostenabrechnung 2025', kind: 'abrechnung', file: null, originalName: null, generatedRef: 'abrechnung:c1:t1:2026-03-10T00:00:00.000Z', serial: 9 })]
      return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return base(url, init)
  })
  const opened = vi.fn()
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenGenerated={opened} /></UIProvider>)
  const row = (await screen.findByRole('button', { name: 'Druckansicht: Nebenkostenabrechnung 2025' })).closest('tr') ?? expect.fail('keine Zeile')
  expect(within(row).getByText(/von Mietfuchs/)).toBeTruthy()
  expect(within(row).queryByRole('link')).toBeNull()
  fireEvent.click(within(row).getByRole('button', { name: 'Druckansicht: Nebenkostenabrechnung 2025' }))
  expect(opened).toHaveBeenCalledWith({ tab: 'abrechnung', propertyId: 'p1', period: null, focus: null })
  fireEvent.change(within(row).getByLabelText('PDF dazulegen … an Nebenkostenabrechnung 2025'), { target: { files: [new File(['%PDF'], 'NK 2025.pdf', { type: 'application/pdf' })] } })
  await vi.waitFor(() => expect(sent.find((s) => s.url === '/api/documents/gen/attach-pdf?property=p1')?.method).toBe('POST'))
  // Ein gewöhnliches Dokument hat beides nicht
  const brief = (await screen.findByRole('link', { name: 'Brief' })).closest('tr') ?? expect.fail('keine Zeile')
  expect(within(brief).queryByRole('button', { name: /Druckansicht/ })).toBeNull()
})

test('Sicht „Kann weg“ (#802, 5.1a): listet nur, ZIP je Ordner, „Löschen …“ fragt mit den Grenzen und löscht nur Dokumente ohne Sperre und ohne laufende Aufbewahrung', async () => {
  const gone = (): ArchiveInput => ({
    ...input(),
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2019-03-01', end: '2021-03-31' } as unknown as Tenancy],
    documents: [doc({ id: 'vertrag', title: 'Mietvertrag', folderId: null }), doc({ id: 'notiz', title: 'Notiz', folderId: null, file: null }), doc({ id: 'aufbewahrt', title: 'Übergabeprotokoll', folderId: null, retainUntil: '2099-12-31' })],
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: null })
    const answer = url === '/api/archive' ? gone()
      : url === '/api/archive/discardable' ? [{ tenancyId: 't1', propertyId: 'p1', propertyName: 'Musterstr. 5', unitName: 'EG links', tenantName: 'Schulz', end: '2021-03-31', from: '2030-01-01', documents: 2 }]
        : { ok: true }
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  page()
  fireEvent.change(await screen.findByLabelText('Ansicht'), { target: { value: 'discard' } })
  const table = await screen.findByRole('table', { name: 'Kann weg' })
  expect(screen.getByText(/Mietfuchs löscht nichts von selbst/)).toBeTruthy()
  const row = within(table).getAllByRole('row')[1] ?? expect.fail('keine Zeile')
  expect(row.textContent).toMatch(/Schulz/)
  expect(row.textContent).toMatch(/31\.03\.2021/)
  expect(row.textContent).toMatch(/01\.01\.2030/)
  expect(within(row).getByRole('link', { name: /Ordner als ZIP herunterladen/ }).getAttribute('href')).toBe('/api/archive/zip?node=tenancy%3At1')
  expect(sent.some((s) => s.method === 'DELETE')).toBe(false)
  fireEvent.click(within(row).getByRole('button', { name: /Löschen …/ }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/§ 147a AO/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent.filter((s) => s.method === 'DELETE').map((s) => s.url)).toEqual(['/api/documents/vertrag?property=p1', '/api/documents/notiz?property=p1']))
  // Ein laufendes „Aufbewahren bis“ bleibt: kein Löschen, nie mit `confirm=1` (Durchsicht)
  expect(sent.some((s) => s.url.includes('aufbewahrt') || s.url.includes('confirm=1'))).toBe(false)
})

test('Wartet etwas im Eingang, sagt die Seite es und springt dorthin; sonst kein Hinweis', async () => {
  const waiting = { ...input(), uploads: [...input().uploads,
    { file: 'neu.pdf', originalName: 'Schornsteinfeger.pdf', kind: 'receipt', serial: null, uploadedAt: '2026-12-01T00:00:00Z', folderId: null } as unknown as UploadInfo,
    { file: 'foto.jpg', originalName: 'Zaehler.jpg', kind: 'meterPhoto', serial: null, uploadedAt: '2026-12-01T00:00:00Z', folderId: null } as unknown as UploadInfo] }
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url === '/api/archive' ? waiting : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  const onOpenInbox = vi.fn()
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenInbox={onOpenInbox} /></UIProvider>)
  expect(await screen.findByText('Im Eingang wartet 1 Datei auf Sie.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Zum Eingang' }))
  expect(onOpenInbox).toHaveBeenCalledTimes(1)
  cleanup()
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url === '/api/archive' ? input() : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenInbox={onOpenInbox} /></UIProvider>)
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect(screen.queryByText(/Im Eingang warte/)).toBeNull()
  // Ohne Sprung (App.tsx setzt ihn immer) kein Hinweis, denn er hätte keinen Ausweg.
  cleanup()
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url === '/api/archive' ? waiting : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><Unterlagen today="2026-12-05" /></UIProvider>)
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect(screen.queryByText(/Im Eingang warte/)).toBeNull()
})

// #892: Ein Schaden steht im Ordner, auch ohne Datei; der Ordner sagt, wo der Schaden selbst steht, und öffnet ihn dort.
// Im Ordner des Mieters steht er als Verweis, Ablegen dort legt am Schaden ab.
test('Schaden ohne Dokument: Satz statt leerem Ordner, „Schaden öffnen“, im Ordner des Mieters mit Hinweis', async () => {
  const withDamage = (): ArchiveInput => ({
    ...input(),
    damages: [{ id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', title: 'Fenster undicht', noticedOn: '2026-03-01' }],
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : null })
    const answer = url === '/api/archive' ? withDamage() : method === 'POST' ? doc({ id: 'neu' }) : { ok: true }
    return new Response(JSON.stringify(answer), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } })
  })
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'damage:dm1', expanded: ['property:p1', 'unit:u1', 'damages:u1'] }))
  const opened = vi.fn()
  const view = render(<UIProvider><Unterlagen today="2026-12-05" onOpenRecord={opened} /></UIProvider>)
  expect(await screen.findByText(/Zu diesem Schaden liegt noch kein Dokument\. Beschreibung, Stand und Arbeiten finden Sie unter „Ausstattung & Wartung“\./)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Schaden öffnen' }))
  expect(opened).toHaveBeenCalledWith('p1', { kind: 'damage', id: 'dm1' })
  view.unmount()

  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'ref:t1:damage:dm1', expanded: ['property:p1', 'unit:u1', 'tenancy:t1', 'damages:tenancy:t1'] }))
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenRecord={opened} /></UIProvider>)
  const path = await screen.findByRole('navigation', { name: 'Pfad' })
  expect(path.textContent).toBe('Musterstr. 5 › EG links › Schulz (seit 2021) › Schäden › Fenster undicht')
  expect(screen.getByText(/steht auch unter „Musterstr\. 5 › EG links › Schäden“\. Was Sie hier ablegen, liegt beim Schaden\./)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '+ Dokument anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'foto' } })
  fireEvent.change(within(drawer).getByLabelText('Datei'), { target: { files: [new File(['x'], 'Fenster.jpg', { type: 'image/jpeg' })] } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ damageId: 'dm1' }))
  expect(sent.find((s) => s.method === 'POST')?.body).not.toHaveProperty('tenancyId')
})

// Durchsicht #892 S2: Trägt eine Arbeit unter dem Schaden Dokumente, sagt der Schaden nicht, es liege keins.
test('Schaden mit Dokument an seiner Arbeit: kein Satz „liegt noch kein Dokument“', async () => {
  const data = (): ArchiveInput => ({
    ...input(),
    damages: [{ id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, title: 'Fenster undicht', noticedOn: '2026-03-01' }],
    works: [{ id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, damageId: 'dm1', kind: 'repair', doneOn: '2026-04-01', costItemIds: [] }],
    documents: [doc({ id: 'rechnung', tenancyId: null, folderId: null, workId: 'w1', title: 'Rechnung Glaser' })],
  })
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/archive' ? data() : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'damage:dm1', expanded: ['property:p1', 'unit:u1', 'damages:u1'] }))
  page()
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect(screen.queryByText(/liegt noch kein Dokument/)).toBeNull()
  expect(screen.queryByText(/liegt noch nichts/)).toBeNull()
})

// Durchsicht #892 H2: Stehen im Ordner des früheren Mieters Schäden, sagt „Löschen …“, dass deren Unterlagen bleiben.
test('„Kann weg“: Rückfrage nennt Schäden, deren Unterlagen beim Schaden bleiben', async () => {
  const gone = (): ArchiveInput => ({
    ...input(),
    tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'Schulz', start: '2019-03-01', end: '2021-03-31' } as unknown as Tenancy],
    damages: [{ id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', title: 'Fenster undicht', noticedOn: '2020-03-01' }],
    documents: [doc({ id: 'vertrag', title: 'Mietvertrag', folderId: null }), doc({ id: 'foto', tenancyId: null, folderId: null, damageId: 'dm1', title: 'Foto' })],
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: null })
    const answer = url === '/api/archive' ? gone()
      : url === '/api/archive/discardable' ? [{ tenancyId: 't1', propertyId: 'p1', propertyName: 'Musterstr. 5', unitName: 'EG links', tenantName: 'Schulz', end: '2021-03-31', from: '2024-01-01', documents: 1 }]
        : { ok: true }
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  page()
  fireEvent.change(await screen.findByLabelText('Ansicht'), { target: { value: 'discard' } })
  const table = await screen.findByRole('table', { name: 'Kann weg' })
  const row = within(table).getAllByRole('row')[1] ?? expect.fail('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /Löschen …/ }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Unterlagen zu Schäden und Meldungen dieses Mietverhältnisses bleiben dort und werden nicht gelöscht\./)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent.filter((s) => s.method === 'DELETE').map((s) => s.url)).toEqual(['/api/documents/vertrag?property=p1']))
})

// Durchsicht der Einheitlichkeit (#991): „+ Ordner anlegen“ gilt der ganzen Seite und steht oben rechts, einmal;
// „+ Unterordner anlegen“ bleibt an der Karte des gewählten Ordners.
test('„+ Ordner anlegen“ steht im Seitenkopf, nicht in der Karte „Ordner“; dazu Dokument und Notiz im gewählten Ordner', async () => {
  page()
  await screen.findByRole('link', { name: 'Brief' })
  expect([...document.querySelectorAll('.page-head-actions button')].map((b) => b.textContent)).toEqual(['+ Dokument anlegen', '+ Notiz anlegen', '+ Ordner anlegen'])
  expect(screen.getAllByRole('button', { name: '+ Dokument anlegen' })).toHaveLength(1)
  expect(screen.getAllByRole('button', { name: '+ Ordner anlegen' })).toHaveLength(1)
})

// S46 (#991): Das Fenster heißt wie der Knopf, der es öffnet.
test('„+ Unterordner anlegen“ öffnet das Fenster „Unterordner anlegen“', async () => {
  page()
  await screen.findByRole('navigation', { name: 'Pfad' })
  fireEvent.click(screen.getByRole('button', { name: '+ Unterordner anlegen' }))
  expect(await screen.findByRole('dialog', { name: 'Unterordner anlegen' })).toBeTruthy()
})

// Gelöscht wird im Fenster „Bearbeiten“ (Rückmeldung zu #991): Der eigene Ordner hat „✎ Bearbeiten“, das Fenster
// „Ordner bearbeiten“ trägt den Namen und „Löschen …“; ein Menü mit nur einem Eintrag gibt es nicht.
test('Eigener Ordner: „✎ Bearbeiten“ öffnet „Ordner bearbeiten“ mit Namen und „Löschen …“, kein Menü „Mehr“', async () => {
  page()
  await screen.findByRole('navigation', { name: 'Pfad' })
  expect(screen.queryByRole('button', { name: /^Mehr zu Streit/ })).toBeNull()
  const drawer = await deleteInDrawer(screen.getByRole('button', { name: '✎ Bearbeiten: Streit Nebenkosten 2025' }), 'Ordner bearbeiten')
  expect((within(drawer).getByRole('textbox', { name: /Name/ }) as HTMLInputElement).value).toBe('Streit Nebenkosten 2025')
  const ask = await screen.findByRole('alertdialog', { name: 'Ordner löschen?' })
  fireEvent.click(within(ask).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ordner bearbeiten' })).toBeNull())
})

// Fünfte Durchsicht der Einheitlichkeit (#991): Ohne Unterlagen nennt die Sicht „Nach Jahr“ den Weg, denn dort steht
// kein Knopf oben rechts.
test('Sicht „Nach Jahr“ ohne Unterlagen nennt den Weg über die Ansicht „Ordner“ und „+ Dokument anlegen“', async () => {
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, view: 'year' }))
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ...input(), documents: [], folders: [], uploads: [] }), { status: 200, headers: { 'content-type': 'application/json' } }))
  page()
  expect(await screen.findByText('Noch keine Unterlagen. Legen Sie sie in der Ansicht „Ordner“ oben rechts mit „+ Dokument anlegen“ an.')).toBeTruthy()
})

// #1004: Ohne gewählten Ordner stand nur „+ Ordner anlegen“ da; wer einen Mietvertrag ablegen wollte, legte einen Ordner
// „Mietverträge“ an, und der Vertrag fehlte in der Akte des Mietverhältnisses. Jetzt fragt das Fenster nach dem Platz.
test('Ohne gewählten Ordner: „+ Dokument anlegen“ fragt „Ablage in“ und legt am gewählten Platz ab', async () => {
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: null }))
  page()
  await screen.findByRole('tree')
  expect([...document.querySelectorAll('.page-head-actions button')].map((b) => b.textContent)).toEqual(['+ Dokument anlegen', '+ Ordner anlegen'])
  fireEvent.click(screen.getByRole('button', { name: '+ Dokument anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  const place = within(drawer).getByLabelText(/^Ablage in/) as HTMLSelectElement
  expect([...place.options].map((o) => o.textContent)).toContain('Musterstr. 5 › EG links › Schulz (seit 2021)')
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'mietvertrag' } })
  fireEvent.change(within(drawer).getByLabelText('Datei'), { target: { files: [new File(['%PDF'], 'Mietvertrag.pdf', { type: 'application/pdf' })] } })
  // Ohne Platz: Meldung am Feld, nichts gesendet
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  expect((await within(drawer).findByRole('alert')).textContent).toContain('Bitte wählen Sie, wo das Dokument abgelegt wird.')
  expect(sent.filter((s) => s.method === 'POST')).toEqual([])
  const option = [...place.options].find((o) => o.textContent === 'Musterstr. 5 › EG links › Schulz (seit 2021)') ?? expect.fail('kein Platz')
  fireEvent.change(place, { target: { value: option.value } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ tenancyId: 't1', kind: 'mietvertrag' }))
  expect(sent.find((s) => s.method === 'POST')?.url).toBe('/api/documents?property=p1')
})

// Globale Suche (#1060, Durchsicht des Entwurfs M1): auch bei offener Seite wählt der Sprung den Ordner des Dokuments
// und fokussiert seine Zeile; verbraucht wird er mit `onDocumentJumpDone`.
test('Sprung aus der Suche auf ein Dokument wählt seinen Ordner, auch wenn die Seite schon offen ist', async () => {
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'property:p1', expanded: ['property:p1'] }))
  const done = vi.fn()
  function Host() {
    const [jump, setJump] = useState<string | null>(null)
    return (
      <UIProvider>
        <button onClick={() => setJump('brief')}>springen</button>
        <Unterlagen today="2026-12-05" documentJump={jump} onDocumentJumpDone={() => { done(); setJump(null) }} />
      </UIProvider>
    )
  }
  render(<Host />)
  const path = await screen.findByRole('navigation', { name: 'Pfad' })
  expect(path.textContent).toBe('Musterstr. 5')
  fireEvent.click(screen.getByRole('button', { name: 'springen' }))
  await waitFor(() => expect(path.textContent).toBe('Musterstr. 5 › EG links › Schulz (seit 2021) › Streit Nebenkosten 2025'))
  await waitFor(() => expect(document.activeElement?.getAttribute('data-entry')).toBe('brief'))
  expect(done).toHaveBeenCalledTimes(1)
})

// #1051 Schritt 3: Die Listen der Unterlagen sortieren über den Baustein der Tabellen; die Wahl ist gemerkt. Eine zweite
// Suche gibt es nicht: Die Suche der Seite gilt allen Ordnern.
const titles = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).filter((r) => !r.hidden).map((r) => within(r).getAllByRole('cell')[3]?.textContent ?? '')

test('Ordner: die Köpfe sortieren statt des Felds „Sortieren“, gemerkt über das Neuladen', async () => {
  const first = page()
  const table = await screen.findByRole('table', { name: 'Unterlagen in diesem Ordner' })
  expect(screen.queryByRole('combobox', { name: 'Sortieren' })).toBeNull()
  expect(titles(table)).toEqual(['Brief', 'Rechnung 2025'])
  fireEvent.click(within(table).getByRole('button', { name: 'Titel' }))
  fireEvent.click(within(table).getByRole('button', { name: 'Titel' }))
  expect(titles(table)).toEqual(['Rechnung 2025', 'Brief'])
  expect(within(table).getByRole('button', { name: 'Titel' }).closest('th')?.getAttribute('aria-sort')).toBe('descending')
  first.unmount()
  page()
  const again = await screen.findByRole('table', { name: 'Unterlagen in diesem Ordner' })
  expect(titles(again)).toEqual(['Rechnung 2025', 'Brief'])
})

const manyDocs = (): ArchiveInput => {
  const data = input()
  for (let i = 0; i < 10; i++) data.documents.push(doc({ id: `foto${i}`, kind: 'foto', title: `Foto ${i}`, serial: 20 + i }))
  return data
}

test('Ordner mit vielen Einträgen: Chips nach Art, keine zweite Suche, nichts passt: Satz und ein Knopf', async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/archive' ? manyDocs() : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  page()
  const table = await screen.findByRole('table', { name: 'Unterlagen in diesem Ordner' })
  expect(screen.getAllByRole('searchbox')).toHaveLength(1)
  const tools = screen.getByRole('group', { name: 'Unterlagen filtern und sortieren' })
  fireEvent.click(within(tools).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(tools).getByRole('button', { name: /^Sonstiges/ }))
  expect(titles(table)).toEqual(['Brief', 'Rechnung 2025'])
  await waitFor(() => expect(screen.getByText('2 von 12 Unterlagen')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: 'Alle zurücksetzen' }))
  expect(titles(table)).toHaveLength(12)
})

test('Sprung auf ein Dokument, das ein Chip ausblendet: Filter zurück, die Zeile hat den Fokus', async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/archive' ? manyDocs() : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  localStorage.setItem('mietfuchs.tabelle.unterlagen.ordner', JSON.stringify({ v: 1, sort: null, filters: ['kind-foto'] }))
  render(<UIProvider><Unterlagen today="2026-12-05" documentJump="brief" onDocumentJumpDone={() => {}} /></UIProvider>)
  await waitFor(() => expect(document.activeElement?.getAttribute('data-entry')).toBe('brief'))
  expect((document.activeElement as HTMLElement).hidden).toBe(false)
})

test('Sicht „Nach Jahr“: sortierbare Köpfe, gemerkt getrennt vom Ordner', async () => {
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'folder:f1', view: 'year', year: '2025' }))
  page()
  const table = await screen.findByRole('table', { name: 'Unterlagen 2025' })
  fireEvent.click(within(table).getByRole('button', { name: 'Betrag' }))
  expect(within(table).getByRole('button', { name: 'Betrag' }).closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect(JSON.parse(localStorage.getItem('mietfuchs.tabelle.unterlagen.jahr') ?? '{}').sort).toEqual({ column: 'amount', dir: 'asc' })
  expect(localStorage.getItem('mietfuchs.tabelle.unterlagen.ordner')).toBeNull()
})

// Durchsicht Schritt 3, S3: Blendet ein Chip alle Dauerunterlagen aus, steht unter der Überschrift ein Satz statt nichts.
test('Sicht „Nach Jahr“: eine Gruppe ohne gezeigte Zeile nennt es unter ihrer Überschrift', async () => {
  const data = manyDocs()
  data.documents.push(doc({ id: 'vertrag', kind: 'mietvertrag', title: 'Mietvertrag', date: '2021-02-15', serial: 3, permanent: true, folderId: null }))
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url === '/api/archive' ? data : { ok: true }), { status: 200, headers: { 'content-type': 'application/json' } }))
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'folder:f1', view: 'year', year: '2025' }))
  page()
  const heading = await screen.findByRole('heading', { name: 'Dauerunterlagen, die 2025 gelten' })
  fireEvent.click(within(screen.getByRole('group', { name: 'Unterlagen filtern und sortieren' })).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(screen.getByRole('group', { name: 'Unterlagen filtern und sortieren' })).getByRole('button', { name: /^Foto/ }))
  expect(heading.nextElementSibling?.textContent).toBe('Keine Unterlage passt zum Filter.')
})

// #1083: Im Ordner des Mieters steht die Gruppe „Forderungen“ mit jeder Forderung: Betrag, Grund, Stand und der Schaden,
// falls verknüpft. Bearbeitet wird im Mietkonto; ein Dokument dazu kommt in den Ordner des Mieters.
test('Forderungen im Ordner des Mieters: Betrag, Grund, Stand, Schaden; „Im Mietkonto öffnen“, Dokument beim Mieter', async () => {
  const withClaims = (): ArchiveInput => ({
    ...input(),
    damages: [{ id: 'dm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', title: 'Brandfleck im Parkett', noticedOn: '2026-03-01' }],
    claims: [
      { designation: 'forderung:c1', tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG links', kind: 'damage', label: 'Schaden: Parkett schleifen vom 10.04.2026', date: '2026-04-10', amountCents: 30000, paidCents: 30000, openCents: 0, claimId: 'c1', reason: 'Parkett schleifen', damageId: 'dm1', taxable: true,
        payments: [{ paymentId: 'k', date: '2026-05-01', cents: 20000, fromDeposit: true }, { paymentId: 'z', date: '2026-05-03', cents: 10000 }] },
      { designation: 'forderung:c2', tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG links', kind: 'key', label: 'Schlüssel: Haustürschlüssel vom 01.06.2026', date: '2026-06-01', amountCents: 4500, paidCents: 0, openCents: 4500, claimId: 'c2', reason: 'Haustürschlüssel', taxable: true, payments: [], note: 'Zwei Schlüssel' },
      { designation: 'forderung:c3', tenancyId: 't1', tenantName: 'Schulz', unitName: 'EG links', kind: 'arrears', label: 'Mietrückstand aus einem anderen Programm: Stand laut Tabelle vom 30.04.2025', date: '2025-04-30', amountCents: 90000, paidCents: 0, openCents: 0, claimId: 'c3', reason: 'Stand laut Tabelle', taxable: true, payments: [], superseded: true },
    ],
  })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : null })
    const answer = url === '/api/archive' ? withClaims() : method === 'POST' ? doc({ id: 'neu' }) : { ok: true }
    return new Response(JSON.stringify(answer), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } })
  })
  sessionStorage.setItem(UNTERLAGEN_KEY, JSON.stringify({ ...EMPTY_UNTERLAGEN_STATE, selected: 'tenancy:t1', expanded: ['property:p1', 'unit:u1', 'tenancy:t1'] }))
  const opened = vi.fn()
  const ledger = vi.fn()
  render(<UIProvider><Unterlagen today="2026-12-05" onOpenRecord={opened} onOpenLedger={ledger} /></UIProvider>)
  const tree = await screen.findByRole('tree', { name: 'Unterlagen' })
  fireEvent.click(within(tree).getByText('Forderungen'))
  const path = await screen.findByRole('navigation', { name: 'Pfad' })
  expect(path.textContent).toBe('Musterstr. 5 › EG links › Schulz (seit 2021) › Forderungen')
  const table = screen.getByRole('table', { name: 'Forderungen' })
  const rows = within(table).getAllByRole('row').slice(1)
  // Die jüngste zuerst
  expect(rows.map((r) => within(r).getAllByRole('cell')[0]?.textContent?.split(/(?<=\d{4})/)[0])).toEqual([
    'Schlüssel: Haustürschlüssel vom 01.06.2026', 'Schaden: Parkett schleifen vom 10.04.2026', 'Mietrückstand aus einem anderen Programm: Stand laut Tabelle vom 30.04.2025',
  ])
  const plainText = (el: HTMLElement): string => (el.textContent ?? '').replace(/\u00a0/g, ' ')
  const [key, damage, arrears] = rows as [HTMLElement, HTMLElement, HTMLElement]
  expect(plainText(key)).toContain('45,00 €')
  expect(plainText(key)).toContain('offen 45,00 €')
  expect(plainText(key)).toContain('Notiz: Zwei Schlüssel')
  expect(plainText(damage)).toContain('300,00 €')
  expect(plainText(damage)).toContain('beglichen, teils mit der Kaution verrechnet')
  expect(plainText(damage)).toContain('mit der Kaution verrechnet 200,00 € am 01.05.2026, gezahlt 100,00 € am 03.05.2026')
  expect(plainText(damage)).toContain('Schaden: Brandfleck im Parkett')
  expect(plainText(arrears)).toContain('abgelöst')
  // Summe ohne den abgelösten Rückstand (Bedienprüfung)
  expect(screen.getByText((t) => t.replace(/\u00a0/g, ' ') === 'Noch offen: 45,00 €')).toBeTruthy()
  fireEvent.click(within(damage).getByRole('button', { name: /Schaden öffnen/ }))
  expect(opened).toHaveBeenCalledWith('p1', { kind: 'damage', id: 'dm1' })
  fireEvent.click(screen.getByRole('button', { name: 'Im Mietkonto öffnen' }))
  expect(ledger).toHaveBeenCalledWith('p1', 2026)
  // Ein Satz unter dem Titel (S37), der Weg zum Ablegen unter der Tabelle
  expect(screen.getByText('Was der Mieter neben dem Mietkonto und den Abrechnungen schuldet, mit Stand.')).toBeTruthy()
  // Kein ZIP, keine Ablage in der Gruppe selbst: Ein Dokument dazu kommt in den Ordner des Mieters.
  expect(screen.queryByRole('link', { name: 'Als ZIP' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '+ Dokument anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  expect(within(drawer).getByText(/Schulz \(seit 2021\)$/)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'schreiben' } })
  fireEvent.change(within(drawer).getByLabelText('Datei'), { target: { files: [new File(['%PDF'], 'Rechnung an Mieter.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ tenancyId: 't1' }))
})
