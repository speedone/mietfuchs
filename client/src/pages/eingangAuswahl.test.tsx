// @vitest-environment jsdom
// Mehrere Belege im Eingang auf einmal (#974): Unter „Ohne Position“ wählt man Belege aus (je Beleg und „Alle
// auswählen“ mit Teilzustand); eine Leiste nur bei Auswahl nennt die Zahl und bietet „Per KI auswerten“ (nacheinander,
// mit Fortschritt und Abbruch), „Ist keine Rechnung“ und „Löschen …“ (eine Rückfrage, ein Schritt). Die Regeln prüft
// inboxSelection.test.ts; hier, was nur die Seite zeigt und schickt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Settings, UploadInfo } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Eingang from './Eingang'
import { EvaluationQueueProvider, useEvaluationQueue } from '../evaluationQueue'

vi.mock('../pdfIntake', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../pdfIntake')>()),
  buildUpload: async (file: File) => { const fd = new FormData(); fd.append('file', file); return fd },
}))

const PROPS = [{ id: 'p1', name: 'Lindenstraße', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }] as Property[]
const LOCAL = { aiExternal: { text: false, images: false } } as unknown as Settings
const YEAR = new Date().getFullYear() - 1

const up = (file: string, extra: Partial<UploadInfo> = {}): UploadInfo => ({
  file, size: 10, mtime: '2026-01-02T10:00:00.000Z', originalName: `${file}.pdf`, mimeType: 'application/pdf',
  uploadedAt: '2026-01-02T10:00:00.000Z', sha256: file, propertyId: 'p1', year: YEAR, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, ...extra,
})

let sent: { url: string; method: string; body: Record<string, unknown> }[]
let uploads: UploadInfo[]
let aiStatus: { ok: boolean; reason?: string }
// Die Antwort der KI je Beleg (existingFile); ohne Eintrag hält die Auswertung an, bis der Test endet
let intake: Map<string, Record<string, unknown>>

beforeEach(() => {
  localStorage.clear()
  sent = []
  uploads = [up('a'), up('b'), up('c')]
  aiStatus = { ok: true }
  intake = new Map()
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = new URL(url, 'http://x')
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    // Wie fetch: Mit einem schon abgebrochenen Signal geht nichts hinaus
    if (init?.signal?.aborted) throw new DOMException('abgebrochen', 'AbortError')
    if (method !== 'GET') {
      const body = init?.body instanceof FormData
        ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : (v as File).name]))
        : JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ url: u.pathname, method, body })
      if (u.pathname === '/api/uploads/delete') {
        const files = body.files as string[]
        uploads = uploads.filter((x) => !files.includes(x.file))
        return json({ deleted: files, inUse: [], missing: [] })
      }
      if (method === 'DELETE' && u.pathname.startsWith('/api/uploads/')) {
        const file = decodeURIComponent(u.pathname.slice('/api/uploads/'.length))
        uploads = uploads.filter((x) => x.file !== file)
        return json({ ok: true })
      }
      if (u.pathname === '/api/intake') {
        const answer = intake.get(String(body.existingFile))
        // Wie fetch: ein Abbruch beendet die Anfrage
        if (!answer) {
          return new Promise<Response>((_, reject) => {
            const stop = () => reject(new DOMException('abgebrochen', 'AbortError'))
            if (init?.signal?.aborted) stop()
            else init?.signal?.addEventListener('abort', stop)
          })
        }
        return json({ ...answer, file: String(body.existingFile), kept: true }, 502)
      }
      return json({ ok: true })
    }
    if (u.pathname === '/api/properties') return json(PROPS)
    if (u.pathname === '/api/uploads') return json(uploads)
    if (u.pathname === '/api/ai/status') return json(aiStatus)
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
        <Eingang units={[]} settings={LOCAL} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
      </PropertyProvider>
    </PeriodProvider>
  </UIProvider>,
)
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const all = () => screen.getByRole('checkbox', { name: /^Alle auswählen/ }) as HTMLInputElement
const bar = () => screen.queryByRole('group', { name: 'Aktionen für die ausgewählten Belege' })
const inboxReady = () => screen.findByRole('checkbox', { name: 'a.pdf auswählen' })

test('Auswahl je Beleg und „Alle auswählen“ mit Teilzustand; die Leiste steht nur bei Auswahl und nennt die Zahl', async () => {
  renderInbox()
  await inboxReady()
  expect(all().checked).toBe(false)
  expect(all().indeterminate).toBe(false)
  expect(bar()).toBeNull()
  // Am Handy ist das Kästchen selbst klein: Die Tippfläche ist ein Label um es herum, so groß wie `--target`
  const label = box('a.pdf auswählen').closest('label.receipt-select') ?? expect.fail('kein Label um das Kästchen')
  fireEvent.click(label)
  expect(box('a.pdf auswählen').checked).toBe(true)
  fireEvent.click(box('a.pdf auswählen'))
  fireEvent.click(box('a.pdf auswählen'))
  expect(all().indeterminate).toBe(true)
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('1 Beleg ausgewählt')).toBeTruthy()
  fireEvent.click(all())
  expect([box('a.pdf auswählen').checked, box('b.pdf auswählen').checked, box('c.pdf auswählen').checked]).toEqual([true, true, true])
  expect(all().checked).toBe(true)
  expect(all().indeterminate).toBe(false)
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('3 Belege ausgewählt')).toBeTruthy()
  fireEvent.click(all())
  expect(bar()).toBeNull()
  fireEvent.click(box('b.pdf auswählen'))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Auswahl aufheben' }))
  expect(bar()).toBeNull()
  expect(box('b.pdf auswählen').checked).toBe(false)
})

test('Löschen fragt einmal mit der Zahl, schickt alle in einem Aufruf, und die Auswahl ist danach leer', async () => {
  renderInbox()
  await inboxReady()
  fireEvent.click(box('a.pdf auswählen'))
  fireEvent.click(box('c.pdf auswählen'))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(within(dialog).getByText('2 Belege löschen?')).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'a.pdf auswählen' })).toBeNull())
  expect(sent.filter((r) => r.url.startsWith('/api/uploads'))).toEqual([{ url: '/api/uploads/delete', method: 'POST', body: { files: ['a', 'c'] } }])
  expect(screen.queryByRole('checkbox', { name: 'c.pdf auswählen' })).toBeNull()
  expect(box('b.pdf auswählen').checked).toBe(false)
  expect(bar()).toBeNull()
  expect(await screen.findByText('2 Belege gelöscht. Der Verlauf holt sie aus dem Papierkorb zurück.')).toBeTruthy()
  // Die Leiste ist weg, der Fokus steht auf „Alle auswählen“
  await waitFor(() => expect(document.activeElement).toBe(all()))
})

test('„Abbrechen“ in der Rückfrage löscht nichts, die Auswahl bleibt', async () => {
  renderInbox()
  await inboxReady()
  fireEvent.click(box('a.pdf auswählen'))
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.some((r) => r.url === '/api/uploads/delete')).toBe(false)
  expect(box('a.pdf auswählen').checked).toBe(true)
})

test('„Ist keine Rechnung“ stellt alle zur Bestätigung als Dokument; ein schon ausgewerteter bleibt außen vor', async () => {
  uploads = [up('a'), up('b'), { ...up('x'), assessment: { id: 'ax', open: true } } as UploadInfo]
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Ist keine Rechnung' }))
  expect(await screen.findByRole('heading', { name: 'Dokumente bestätigen (2)' })).toBeTruthy()
  expect(screen.getByText('1 Beleg ist schon ausgewertet und wird mit „Weiter prüfen“ geprüft; er bleibt außen vor.')).toBeTruthy()
  // Bestätigt werden sie dort; unter „Ohne Position“ steht nur noch der ausgewertete, nicht ausgewählt
  expect(screen.queryByRole('checkbox', { name: 'a.pdf auswählen' })).toBeNull()
  expect(box('x.pdf auswählen').checked).toBe(false)
  expect(bar()).toBeNull()
})

test('„Per KI auswerten“: nacheinander, mit Fortschritt; Fehler je Beleg werden gesammelt und am Ende genannt', async () => {
  for (const f of ['a', 'b', 'c']) intake.set(f, { error: 'zu lange', reason: 'timeout' })
  intake.delete('b')
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }))
  // Die Auswahl ist danach leer; die Belege stehen in der Warteschlange
  await waitFor(() => expect(bar()).toBeNull())
  const progress = await screen.findByText(/^Per KI auswerten: \d von 3 erledigt$/)
  expect(progress.closest('[role="status"]')).toBeTruthy()
  await waitFor(() => expect(document.activeElement).toBe(progress.closest('[data-batch]')))
  // b hängt: Nacheinander heißt, c wartet, bis b fertig ist
  await waitFor(() => expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a', 'b']))
  expect(screen.getByText('Per KI auswerten: 1 von 3 erledigt')).toBeTruthy()
  // Abbrechen über die Leiste der Auswahl: b läuft und bricht ab, c beginnt nicht mehr
  fireEvent.click(screen.getByRole('button', { name: 'Auswertung abbrechen' }))
  await screen.findByText(/^Per KI auswerten: 0 von 3 Belegen ausgewertet, 1 nicht ausgewertet, 2 abgebrochen\./)
  expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a', 'b'])
  expect(screen.getByText(/a\.pdf: Die Auswertung hat zu lange gedauert\./)).toBeTruthy()
  // Abgebrochene stehen wieder unter „Ohne Position“, auswählbar
  expect(await screen.findByRole('checkbox', { name: 'c.pdf auswählen' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Meldung schließen' }))
  expect(screen.queryByText(/^Per KI auswerten:/)).toBeNull()
})

test('„Per KI auswerten“ läuft bis zum Ende, auch wenn jeder Beleg scheitert', async () => {
  for (const f of ['a', 'b', 'c']) intake.set(f, { error: 'kaputt', reason: 'other' })
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }))
  await screen.findByText(/^Per KI auswerten: 0 von 3 Belegen ausgewertet, 3 nicht ausgewertet\./)
  expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a', 'b', 'c'])
})

test('scheitert es an der KI selbst (Zustimmung fehlt), hält der Rest an und der Satz sagt warum', async () => {
  intake.set('a', { error: 'nicht bestätigt', reason: 'consent', service: 'api.example.com' })
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }))
  await screen.findByText(/^Per KI auswerten angehalten: Die Übermittlung an api\.example\.com ist noch nicht bestätigt\./)
  expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a'])
})

test('ohne erreichbare KI ist „Per KI auswerten“ gesperrt und nennt den Grund', async () => {
  aiStatus = { ok: false, reason: 'unreachable' }
  renderInbox()
  await inboxReady()
  fireEvent.click(box('a.pdf auswählen'))
  const button = within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(true))
  const reason = document.getElementById(button.getAttribute('aria-describedby') ?? '') ?? expect.fail('kein Grund')
  expect(reason.textContent).toMatch(/KI ist nicht eingerichtet oder antwortet gerade nicht/)
})

test('ein Beleg, der verschwindet, fällt aus der Auswahl', async () => {
  renderInbox()
  await inboxReady()
  fireEvent.click(box('a.pdf auswählen'))
  fireEvent.click(box('b.pdf auswählen'))
  // b wird einzeln gelöscht (Papierkorb an der Karte)
  fireEvent.click(screen.getByRole('button', { name: 'Beleg b.pdf löschen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'b.pdf auswählen' })).toBeNull())
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('1 Beleg ausgewählt')).toBeTruthy()
})

test('„Per KI auswerten“ übergeht einen Beleg mit ungespeichertem Jahr und sagt es', async () => {
  for (const f of ['a', 'b', 'c']) intake.set(f, { error: 'kaputt', reason: 'other' })
  renderInbox()
  await inboxReady()
  fireEvent.change(screen.getByRole('combobox', { name: 'Jahr für b.pdf' }), { target: { value: '' } })
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }))
  expect(await screen.findByText('1 Beleg hat ungespeicherte Angaben zu Objekt oder Jahr und wurde nicht ausgewertet. Speichern oder verwerfen Sie sie zuerst.')).toBeTruthy()
  await screen.findByText(/^Per KI auswerten: 0 von 2 Belegen ausgewertet/)
  expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a', 'c'])
})

test('nach „alle löschen“ steht der Fokus nicht am Anfang der Seite, obwohl „Alle auswählen“ weg ist', async () => {
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('checkbox', { name: /^Alle auswählen/ })).toBeNull())
  await waitFor(() => expect(document.activeElement).not.toBe(document.body))
  expect(document.activeElement?.closest('[data-view="eingang"]')).toBeTruthy()
})

test('nach „alle keine Rechnung“ steht der Fokus auf „Dokumente bestätigen“', async () => {
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Ist keine Rechnung' }))
  const heading = await screen.findByRole('heading', { name: 'Dokumente bestätigen (3)' })
  await waitFor(() => expect(document.activeElement).toBe(heading))
})

test('nach „Meldung schließen“ steht der Fokus auf „Alle auswählen“', async () => {
  for (const f of ['a', 'b', 'c']) intake.set(f, { error: 'kaputt', reason: 'other' })
  renderInbox()
  await inboxReady()
  fireEvent.click(all())
  fireEvent.click(within(bar() ?? expect.fail('keine Leiste')).getByRole('button', { name: 'Per KI auswerten' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Meldung schließen' }))
  await waitFor(() => expect(document.activeElement).toBe(all()))
})

test('hält die Schlange einen Lauf an, während der Eingang zu ist, stehen die übrigen Belege nicht doppelt da', async () => {
  intake.set('a', { error: 'nicht bestätigt', reason: 'consent', service: 'api.example.com' })
  // Wie nach „Per KI auswerten“ und dem Wechsel auf eine andere Seite: die Gruppe in der Schlange der App, ohne Eingang
  let start: () => void = () => {}
  function Elsewhere() {
    const { addStoredNames } = useEvaluationQueue()
    start = () => { addStoredNames(['a', 'b', 'c'].map((f) => ({ stored: f, fileName: `${f}.pdf` })), { propertyId: 'p1', year: YEAR }) }
    return <p>anderswo</p>
  }
  const page = (inbox: boolean) => (
    <UIProvider>
      <PeriodProvider>
        <PropertyProvider>
          <EvaluationQueueProvider>
            {inbox ? <Eingang units={[]} settings={LOCAL} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} /> : <Elsewhere />}
          </EvaluationQueueProvider>
        </PropertyProvider>
      </PeriodProvider>
    </UIProvider>
  )
  const { rerender } = render(page(false))
  await screen.findByText('anderswo')
  start()
  await waitFor(() => expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a']))
  // Die Antwort der KI (Zustimmung fehlt) hält b und c an; dann zurück in den Eingang
  await new Promise((r) => setTimeout(r, 50))
  rerender(page(true))
  expect(await screen.findByRole('checkbox', { name: 'c.pdf auswählen' })).toBeTruthy()
  expect(screen.getByRole('checkbox', { name: 'b.pdf auswählen' })).toBeTruthy()
  expect(screen.queryByText('abgebrochen')).toBeNull()
  expect(sent.filter((r) => r.url === '/api/intake').map((r) => r.body.existingFile)).toEqual(['a'])
})

// #1051 Schritt 3: „Ohne Position“ sucht, sortiert und filtert über den Baustein der Tabellen, ab zehn Belegen. Ausgewählt
// werden kann nur, was zu sehen ist (wie auf der Seite Kosten); ein ausgeblendeter Beleg fällt aus der Auswahl.
const twelve = () => Array.from({ length: 12 }, (_, i) => up(`r${String(i + 1).padStart(2, '0')}`))
const cardFiles = () => [...document.querySelectorAll<HTMLElement>('[data-view="eingang"] li.receipt-card[data-file]')].filter((li) => !li.closest('[hidden]')).map((li) => li.dataset.file)

test('ab zehn Belegen: Suche mit Hinweis, „Alle auswählen“ nimmt nur die gezeigten, Ausgeblendetes fällt aus der Auswahl', async () => {
  uploads = twelve()
  renderInbox()
  await screen.findByRole('checkbox', { name: 'r01.pdf auswählen' })
  const search = screen.getByRole('searchbox', { name: 'Suchen' })
  const hint = (search.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
  expect(hint).toBe('Sucht in: Name, Rechnungssteller, Rechnungsdatum, Tag der Ablage')
  fireEvent.click(box('r01.pdf auswählen'))
  fireEvent.change(search, { target: { value: 'r03' } })
  await waitFor(() => expect(cardFiles()).toEqual(['r03']))
  // „von 12 Belegen“, nicht „von 12 Belege“ (Dativ)
  await waitFor(() => expect(screen.getByText('1 von 12 Belegen')).toBeTruthy())
  expect(all().closest('label')?.textContent).toContain('Alle auswählen (1)')
  expect(bar()).toBeNull()
  fireEvent.click(all())
  expect(within(bar() ?? expect.fail('keine Leiste')).getByText('1 Beleg ausgewählt')).toBeTruthy()
  fireEvent.change(search, { target: { value: '' } })
  await waitFor(() => expect(cardFiles()).toHaveLength(12))
  expect(box('r03.pdf auswählen').checked).toBe(true)
  expect(box('r01.pdf auswählen').checked).toBe(false)
})

test('„Sortieren nach“ steht bei Karten bei jeder Breite und ist gemerkt; unter zehn Belegen keine Werkzeuge', async () => {
  uploads = twelve()
  const first = renderInbox()
  await screen.findByRole('checkbox', { name: 'r01.pdf auswählen' })
  const sort = screen.getByRole('combobox', { name: 'Sortieren nach' })
  expect(sort.closest('.table-sort-narrow')).toBeNull()
  fireEvent.change(sort, { target: { value: 'name:desc' } })
  await waitFor(() => expect(cardFiles()[0]).toBe('r12'))
  first.unmount()
  renderInbox()
  await screen.findByRole('checkbox', { name: 'r01.pdf auswählen' })
  expect(cardFiles()[0]).toBe('r12')
  cleanup()
  localStorage.clear()
  uploads = [up('a'), up('b')]
  renderInbox()
  await inboxReady()
  expect(screen.queryByRole('searchbox', { name: 'Suchen' })).toBeNull()
})

test('Sprung auf einen Beleg, den ein gemerkter Filter ausblendet: Filter zurück, der Beleg hat den Fokus', async () => {
  uploads = [...twelve(), up('foto', { mimeType: 'image/jpeg', originalName: 'foto.jpg' })]
  localStorage.setItem('mietfuchs.tabelle.eingang', JSON.stringify({ v: 1, sort: null, filters: ['type-image'] }))
  const done = vi.fn()
  render(
    <UIProvider>
      <PeriodProvider>
        <PropertyProvider>
          <Eingang units={[]} settings={LOCAL} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} focusFile="r05" onFocusDone={done} />
        </PropertyProvider>
      </PeriodProvider>
    </UIProvider>,
  )
  await waitFor(() => expect(done).toHaveBeenCalled())
  expect(cardFiles()).toContain('r05')
  expect(document.activeElement?.closest('li.receipt-card')?.getAttribute('data-file')).toBe('r05')
})

// Durchsicht Schritt 3, K5: Unter einer gewählten Sortierung holt der Knopf nicht „Ältere“, sondern die nächsten.
test('„Weitere anzeigen“ statt „Ältere anzeigen“, wenn sortiert ist', async () => {
  uploads = Array.from({ length: 25 }, (_, i) => up(`s${String(i + 1).padStart(2, '0')}`))
  localStorage.setItem('mietfuchs.tabelle.eingang', JSON.stringify({ v: 1, sort: { column: 'uploaded', dir: 'asc' }, filters: [] }))
  renderInbox()
  expect(await screen.findByRole('button', { name: 'Weitere anzeigen (5)' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /^Ältere anzeigen/ })).toBeNull()
})

test('Gruppiert nennt der Kopf alle Belege der Gruppe, nicht nur die ersten 20, und der Knopf heißt „Weitere anzeigen“', async () => {
  uploads = Array.from({ length: 25 }, (_, i) => up(`s${String(i + 1).padStart(2, '0')}`))
  localStorage.setItem('mietfuchs.tabelle.eingang', JSON.stringify({ v: 1, sort: null, filters: [], group: 'type' }))
  renderInbox()
  expect(await screen.findByRole('button', { name: 'Weitere anzeigen (5)' })).toBeTruthy()
  expect([...document.querySelectorAll('.card-group')].map((h) => h.textContent)).toEqual(['PDF (25)'])
  expect(document.querySelectorAll('li.receipt-card')).toHaveLength(20)
})

test('Hebt die Suche eine Auswahl auf, sagt es ein Satz neben „Alle auswählen“', async () => {
  uploads = Array.from({ length: 12 }, (_, i) => up(`s${String(i + 1).padStart(2, '0')}`))
  renderInbox()
  const pick = async (n: string) => fireEvent.click(await screen.findByRole('checkbox', { name: new RegExp(`^${n}.* auswählen`) }))
  await pick('s01')
  await pick('s02')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 's01' } })
  expect(await screen.findByText(/1 ausgewählter Beleg passt nicht zu Suche oder Filter und ist nicht mehr ausgewählt/)).toBeTruthy()
})
