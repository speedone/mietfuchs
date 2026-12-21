// @vitest-environment jsdom
// Der Beleg an seiner Auswertung im Eingang (#490, Nachdurchsicht): Löschen, Objekt und Zuordnen stehen hinter dem
// Aufklapper „Beleg einordnen oder löschen“ (am Handy war der Eingang sonst fast 6000 px lang). Wer den Beleg löscht oder
// in ein anderes Objekt verschiebt, sieht danach kein „✓ übernommen“ (S-A); Zuordnen verwirft die Vorschläge der KI
// mit Rückfrage, damit „Alle grünen übernehmen“ ihn nicht zusätzlich bucht (K1); an der Karte steht nur ein Jahr (K2).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Extraction, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Belege from './Belege'
import { EvaluationQueueProvider, useEvaluationQueue } from '../evaluationQueue'
import { fakeBooking, type FakeBooking } from '../testing/fakeBooking'
import { calendarPeriod } from '../../../shared/period.ts'
import { uploadAnswer } from '../testing/storedUpload'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const YEAR = new Date().getFullYear() - 1
const EXTRACTION: Extraction = { vendor: 'Stadtwerke', invoiceDate: `${YEAR}-12-31`, positions: [{ description: 'Frischwasser', category: 'Wasser/Abwasser', amountEur: 700 }] } as Extraction
// Eine Position ohne Beleg einer anderen Kostenart: Kandidat fürs Zuordnen, macht die Zeile aber nicht gelb
const GRUNDSTEUER: CostItem = { id: 'gs', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'Grundsteuer B', amountCents: 60000, key: 'area' }

let fake: FakeBooking
let files: string[]
// Belege, die nicht mehr da sind oder nicht mehr im gewählten Objekt (gelöscht, verschoben)
let gone: Set<string>
let sent: { url: string; method: string }[]
// Der Bestand kennt die Auswertung noch nicht (sie ist fertig geworden, nachdem er geladen war; Durchsicht C2)
let stockBeforeEvaluation: boolean
// Läuft einmal vor der nächsten Buchung (eine andere Sitzung kommt zuvor; Durchsicht C1)
let beforeBook: (() => Promise<void>) | null

beforeEach(() => {
  fake = fakeBooking({ items: [GRUNDSTEUER], units: UNITS })
  files = []
  gone = new Set()
  sent = []
  stockBeforeEvaluation = false
  beforeBook = null
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/upload') return uploadAnswer(init)
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } })
    const method = init?.method ?? 'GET'
    const path = url.split('?')[0] ?? url
    if (method !== 'GET') sent.push({ url: path, method })
    if (beforeBook && path.endsWith('/book')) { const run = beforeBook; beforeBook = null; await run() }
    if (path === '/api/intake') {
      const file = `beleg-${files.length + 1}.pdf`
      files.push(file)
      return json({ file, kind: 'rechnung', extraction: EXTRACTION, assessment: fake.evaluate(file, EXTRACTION, { year: YEAR }) })
    }
    if (method === 'DELETE' && path.startsWith('/api/uploads/')) { gone.add(decodeURIComponent(path.slice('/api/uploads/'.length))); return json({ ok: true }) }
    if (method === 'PUT' && path.startsWith('/api/uploads/')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { propertyId?: string }
      if (body.propertyId && body.propertyId !== 'objekt-1') gone.add(decodeURIComponent(path.slice('/api/uploads/'.length)))
      return json({ ok: true })
    }
    if (path === '/api/assessments' && method === 'GET') {
      const res = await fake.handle(url, init)
      const list = res ? (await res.json()) as { file: string }[] : []
      return json(list.filter((v) => !gone.has(v.file)))
    }
    const handled = await fake.handle(url, init)
    if (handled) return handled
    if (path === '/api/properties') return json([
      { id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
      { id: 'objekt-2', name: 'Garten', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
    ])
    if (path === '/api/uploads') {
      return json(files.filter((f) => !gone.has(f)).map((file) => ({
        file, size: 4, mtime: '2026-01-01T00:00:00.000Z', originalName: file, mimeType: 'image/jpeg', uploadedAt: '2026-01-01T00:00:00.000Z',
        sha256: file, propertyId: 'objekt-1', year: YEAR, invoiceDate: null, kind: 'receipt', bookedItemIds: [],
        ...(stockBeforeEvaluation ? {} : { assessment: { id: fake.assessments.find((a) => a.file === file)?.id ?? '', propertyId: 'objekt-1', open: true } }),
      })))
    }
    return json(method === 'GET' ? [] : { ok: true })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function evaluated() {
  const { container } = render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  const input = await waitFor(() => container.querySelector('input[aria-label="Dateien auswählen"]') as HTMLInputElement ?? expect.fail('kein Dateifeld'))
  fireEvent.change(input, { target: { files: [new File(['JPEG'], 'beleg.jpg', { type: 'image/jpeg' })] } })
  await screen.findByRole('combobox', { name: 'Was geschieht mit „Frischwasser“?' }, SLOW)
  // Der Beleg selbst steht zugeklappt an der Auswertung
  const open = await screen.findByRole('button', { name: 'Beleg einordnen oder löschen' }, SLOW)
  expect(open.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByLabelText('beleg-1.pdf einer Position zuordnen')).toBeNull()
  fireEvent.click(open)
  return within(document.querySelector('[data-assessment] li[data-file="beleg-1.pdf"]') as HTMLElement ?? expect.fail('kein Beleg an der Auswertung'))
}

test('Aufklapper: der Beleg an der Auswertung steht zugeklappt, mit nur einem Jahresfeld (dem der Buchung)', async () => {
  const card = await evaluated()
  expect(card.getByLabelText('Objekt für beleg-1.pdf')).toBeTruthy()
  expect(card.queryByLabelText('Jahr für beleg-1.pdf')).toBeNull()
  expect(screen.queryAllByRole('combobox', { name: /Jahr/ })).toEqual([])
  expect(screen.getByText(`Jahr der Buchung: ${YEAR}`)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Einordnen schließen' }).getAttribute('aria-expanded')).toBe('true')
})

test('S-A: Löschen an der Auswertung hinterlässt kein „übernommen“', async () => {
  const card = await evaluated()
  fireEvent.click(card.getByRole('button', { name: 'Beleg beleg-1.pdf löschen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(document.querySelector('[data-assessment]')).toBeNull(), SLOW)
  expect(screen.queryByText(/übernommen/)).toBeNull()
  expect(screen.queryByRole('button', { name: '→ Kosten ansehen' })).toBeNull()
})

test('S-A: in ein anderes Objekt verschoben, hinterlässt die Auswertung kein „übernommen“', async () => {
  const card = await evaluated()
  fireEvent.change(card.getByLabelText('Objekt für beleg-1.pdf'), { target: { value: 'objekt-2' } })
  fireEvent.click(card.getByRole('button', { name: 'Speichern (Objekt für beleg-1.pdf)' }))
  await waitFor(() => expect(document.querySelector('[data-assessment]')).toBeNull(), SLOW)
  expect(screen.queryByText(/übernommen/)).toBeNull()
  expect(screen.queryByRole('button', { name: '→ Kosten ansehen' })).toBeNull()
})

test('K1: Zuordnen fragt nach, verwirft die Vorschläge, und „Alle grünen übernehmen“ bucht den Beleg nicht', async () => {
  const card = await evaluated()
  expect(await screen.findByRole('button', { name: /^Alle grünen übernehmen \(\d+\)$/ })).toBeTruthy()
  fireEvent.change(card.getByLabelText('beleg-1.pdf einer Position zuordnen'), { target: { value: 'gs' } })
  fireEvent.click(card.getByRole('button', { name: 'Speichern (Position für beleg-1.pdf)' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Die Vorschläge der KI zu diesem Beleg werden verworfen/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verwerfen und zuordnen' }))
  await waitFor(() => expect(sent.some((r) => r.url === '/api/costItems/gs' && r.method === 'PUT')).toBe(true), SLOW)
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Alle grünen übernehmen \(\d+\)$/ })).toBeNull(), SLOW)
  expect(fake.items.filter((i) => i.category === 'Wasser/Abwasser')).toEqual([])
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.lines.map((l) => l.state)).toEqual(['dismissed'])
})

test('K1: „Abbrechen“ in der Rückfrage ordnet nichts zu, die Wahl bleibt', async () => {
  const card = await evaluated()
  fireEvent.change(card.getByLabelText('beleg-1.pdf einer Position zuordnen'), { target: { value: 'gs' } })
  fireEvent.click(card.getByRole('button', { name: 'Speichern (Position für beleg-1.pdf)' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.filter((r) => r.url === '/api/costItems/gs')).toEqual([])
  expect((card.getByLabelText('beleg-1.pdf einer Position zuordnen') as HTMLSelectElement).value).toBe('gs')
})

// Nutzerrückmeldung: „Jahr der Buchung“ steht als Text mit „Jahr ändern“; das Feld erst auf Wunsch, mit einem Entwurf
// oder wenn das Jahr vom gewählten abweicht.
test('Jahr der Buchung: als Text mit „Jahr ändern“, das Feld auf Wunsch; mit Entwurf bleibt es offen', async () => {
  await evaluated()
  expect(screen.getByText(`Jahr der Buchung: ${YEAR}`)).toBeTruthy()
  expect(screen.queryByRole('combobox', { name: 'Jahr der Buchung' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Jahr ändern' }))
  const box = screen.getByRole('combobox', { name: 'Jahr der Buchung' }) as HTMLSelectElement
  expect(document.activeElement).toBe(box)
  fireEvent.change(box, { target: { value: String(YEAR - 1) } })
  expect(screen.getByRole('button', { name: 'Speichern (Jahr der Buchung)' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Jahr ändern' })).toBeNull()
})

// #791: Im Kopf des Eingangs standen drei Ampelpunkte mit Zahl ohne Beschriftung; die Zahl trägt jetzt ihr Wort, die Punkte
// sind nur Schmuck.
test('Ampelzählung im Kopf: jede Zahl mit ihrem Wort, die Punkte für Vorleser ausgeblendet', async () => {
  await evaluated()
  const line = await screen.findByText(/erkannt/, { selector: 'div' }, SLOW)
  expect(line.textContent?.replace(/\s+/g, ' ')).toMatch(/^1 Vorschlag erkannt: \d+ grün · \d+ gelb · \d+ rot$/)
  expect([...line.querySelectorAll('.ampel')].every((d) => d.getAttribute('aria-hidden') === 'true')).toBe(true)
})

// #1106: Ein Beleg mit offener Auswertung, der schon von Hand an einer Position hängt, stand im Eingang ohne Karte zum
// Löschen (er hat eine Position); hinaus ging es nur über „Verwerfen“ je Zeile, „Vorschau“ und „Buchen“, schwer zu finden.
// „Vorschläge verwerfen“ an der Auswertung verwirft die offenen Zeilen; der Beleg bleibt an seiner Position, nichts wird
// gelöscht.
function stored(): void {
  files = ['beleg-1.pdf']
  fake.evaluate('beleg-1.pdf', EXTRACTION, { year: YEAR })
}

test('#1106: hängt der Beleg schon an einer Position, verwirft „Vorschläge verwerfen“ die Auswertung, der Beleg bleibt', async () => {
  stored()
  fake.patchItem('gs', { invoiceFile: 'beleg-1.pdf' })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await screen.findByRole('combobox', { name: 'Was geschieht mit „Frischwasser“?' }, SLOW)
  // Der Beleg hat eine Position: keine Karte zum Löschen an der Auswertung
  expect(screen.queryByRole('button', { name: 'Beleg einordnen oder löschen' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Vorschläge verwerfen (beleg-1.pdf)' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Der Beleg bleibt an „Grundsteuer B“/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Vorschläge verwerfen' }))
  await waitFor(() => expect(document.querySelector('[data-assessment]')).toBeNull(), SLOW)
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.lines.map((l) => l.state)).toEqual(['dismissed'])
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.open).toBe(false)
  expect(sent.filter((r) => r.method === 'DELETE' || r.url.startsWith('/api/costItems'))).toEqual([])
  expect(fake.items.find((i) => i.id === 'gs')?.invoiceFile).toBe('beleg-1.pdf')
})

test('#1106: „Abbrechen“ bei „Vorschläge verwerfen“ lässt die Auswertung offen', async () => {
  stored()
  fake.patchItem('gs', { invoiceFile: 'beleg-1.pdf' })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Vorschläge verwerfen (beleg-1.pdf)' }, SLOW))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.open).toBe(true)
  expect(sent.filter((r) => r.url.startsWith('/api/assessments/'))).toEqual([])
})

// #1106, Ursache: „Aus dem Eingang …“ im Ordner hängte einen Beleg mit offener Auswertung an eine Position, ohne die
// Vorschläge zu verwerfen. Wie „Zuordnen“ im Eingang (K1) fragt es jetzt und verwirft sie.
test('#1106: „Aus dem Eingang …“ im Ordner fragt bei offener Auswertung und verwirft die Vorschläge', async () => {
  stored()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="ordner" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.change((await screen.findAllByRole('combobox', { name: 'Vorhandenen Beleg für Grundsteuer B zuordnen' }, SLOW))[0] ?? expect.fail('keine Auswahl'), { target: { value: 'beleg-1.pdf' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Beleg für Grundsteuer B)' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Die Vorschläge der KI zu diesem Beleg werden verworfen/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Verwerfen und zuordnen' }))
  await waitFor(() => expect(sent.some((r) => r.url === '/api/costItems/gs' && r.method === 'PUT')).toBe(true), SLOW)
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.lines.map((l) => l.state)).toEqual(['dismissed'])
})

test('#1106: „Abbrechen“ im Ordner ordnet nichts zu und verwirft nichts', async () => {
  stored()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="ordner" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.change((await screen.findAllByRole('combobox', { name: 'Vorhandenen Beleg für Grundsteuer B zuordnen' }, SLOW))[0] ?? expect.fail('keine Auswahl'), { target: { value: 'beleg-1.pdf' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Beleg für Grundsteuer B)' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(sent.filter((r) => r.url === '/api/costItems/gs' || r.url.startsWith('/api/assessments/'))).toEqual([])
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.open).toBe(true)
})

// Durchsicht C1: Kommt beim Verwerfen eine andere Sitzung zuvor (dort ist die Zeile schon angelegt), lädt der Eingang
// neu und zeigt den Stand des Servers, statt die alte Karte stehen zu lassen.
test('#1106: scheitert „Vorschläge verwerfen“, weil der Stand sich geändert hat, zeigt der Eingang den neuen Stand', async () => {
  stored()
  fake.patchItem('gs', { invoiceFile: 'beleg-1.pdf' })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  beforeBook = async () => {
    const v = fake.assessments[0] ?? expect.fail('keine Auswertung')
    const id = v.id
    const fields = v.lines[0]?.suggestion?.fields ?? expect.fail('kein Vorschlag')
    const body = (token?: string) => ({ method: 'POST', body: JSON.stringify({ decisions: [{ idx: 0, action: 'create', fields, despiteCandidates: true }], ...(token ? { token } : {}) }) })
    const plan = await (await fake.handle(`/api/assessments/${id}/plan`, body()) ?? expect.fail('kein Plan')).json() as { token: string }
    expect((await fake.handle(`/api/assessments/${id}/book`, body(plan.token)))?.status).toBe(200)
  }
  fireEvent.click(await screen.findByRole('button', { name: 'Vorschläge verwerfen (beleg-1.pdf)' }, SLOW))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Vorschläge verwerfen' }))
  await screen.findByText(/Die Vorschläge wurden nicht verworfen/, undefined, SLOW)
  await waitFor(() => expect(document.querySelector('[data-assessment]')).toBeNull(), SLOW)
})

// Durchsicht C3: Jeder Knopf „Vorschläge verwerfen“ nennt für Vorleser seinen Beleg, wie die übrigen Knöpfe der Karten.
test('#1106: „Vorschläge verwerfen“ nennt den Beleg im Namen des Knopfs', async () => {
  stored()
  fake.patchItem('gs', { invoiceFile: 'beleg-1.pdf' })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  expect(await screen.findByRole('button', { name: 'Vorschläge verwerfen (beleg-1.pdf)' }, SLOW)).toBeTruthy()
})

// Durchsicht C2: Der Bestand des Ordners stammt von vor dem Ende der Auswertung und kennt sie nicht. „Aus dem Eingang …“
// fragt trotzdem und verwirft ihre Vorschläge, denn es fragt den Server.
test('#1106: „Aus dem Eingang …“ verwirft die Vorschläge auch, wenn der geladene Bestand die Auswertung noch nicht kennt', async () => {
  stored()
  stockBeforeEvaluation = true
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="ordner" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.change((await screen.findAllByRole('combobox', { name: 'Vorhandenen Beleg für Grundsteuer B zuordnen' }, SLOW))[0] ?? expect.fail('keine Auswahl'), { target: { value: 'beleg-1.pdf' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Beleg für Grundsteuer B)' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', undefined, SLOW)).getByRole('button', { name: 'Verwerfen und zuordnen' }))
  await waitFor(() => expect(sent.some((r) => r.url === '/api/costItems/gs' && r.method === 'PUT')).toBe(true), SLOW)
  expect(fake.assessments.find((a) => a.file === 'beleg-1.pdf')?.open).toBe(false)
})

// Durchsicht S1: Der Eintrag der Warteschlange zur Auswertung (fertig, offen) zählte nach „Aus dem Eingang …“ weiter in der
// Zahl am Eingang und in der Seitenleiste (inboxOpen). Nach dem Verwerfen ist er erledigt.
function QueueProbe() {
  const { queue } = useEvaluationQueue()
  return <output data-testid="warteschlange">{queue.filter((x) => x.status === 'fertig').length}</output>
}

test('#1106: „Aus dem Eingang …“ nimmt den Eintrag der Auswertung aus der Warteschlange', async () => {
  const page = (view: 'eingang' | 'ordner') => (
    <EvaluationQueueProvider><QueueProbe /><PeriodProvider><PropertyProvider><UIProvider>
      <Belege view={view} units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider></EvaluationQueueProvider>
  )
  const { container, rerender } = render(page('eingang'))
  const input = await waitFor(() => container.querySelector('input[aria-label="Dateien auswählen"]') as HTMLInputElement ?? expect.fail('kein Dateifeld'))
  fireEvent.change(input, { target: { files: [new File(['JPEG'], 'beleg.jpg', { type: 'image/jpeg' })] } })
  await screen.findByRole('combobox', { name: 'Was geschieht mit „Frischwasser“?' }, SLOW)
  await waitFor(() => expect(screen.getByTestId('warteschlange').textContent).toBe('1'), SLOW)
  rerender(page('ordner'))
  fireEvent.change((await screen.findAllByRole('combobox', { name: 'Vorhandenen Beleg für Grundsteuer B zuordnen' }, SLOW))[0] ?? expect.fail('keine Auswahl'), { target: { value: 'beleg-1.pdf' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern (Beleg für Grundsteuer B)' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', undefined, SLOW)).getByRole('button', { name: 'Verwerfen und zuordnen' }))
  await waitFor(() => expect(sent.some((r) => r.url === '/api/costItems/gs' && r.method === 'PUT')).toBe(true), SLOW)
  expect(screen.getByTestId('warteschlange').textContent).toBe('0')
})

// #1106, zweiter Weg dorthin: Wer alle Zeilen eines Belegs von ihrer Position löst, behält den Beleg an der Position
// (bookingPlan.ts: ohne verknüpfte Zeile bleiben Betrag und Beleg), und die Zeilen sind wieder offen. Das bleibt so, denn
// „lösen“ heißt neu entscheiden; hinaus führt „Vorschläge verwerfen“, ohne die Position anzufassen.
test('#1106: alle Zeilen gelöst, steht an der Auswertung „Vorschläge verwerfen“, und die Position behält ihren Beleg', async () => {
  stored()
  const post = async (path: string, decisions: unknown, token?: string) =>
    (await fake.handle(path, { method: 'POST', body: JSON.stringify({ decisions, ...(token ? { token } : {}) }) }) ?? expect.fail('keine Antwort')).json() as Promise<{ token: string }>
  const book = async (decisions: unknown) => {
    const id = fake.assessments[0]?.id ?? expect.fail('keine Auswertung')
    const { token } = await post(`/api/assessments/${id}/plan`, decisions)
    const reply = await post(`/api/assessments/${id}/book`, decisions, token)
    if ('error' in reply) expect.fail(String(reply.error))
  }
  await book([{ idx: 0, action: 'link', costItemId: 'gs', despiteCandidates: true }])
  const linked = fake.items.find((i) => i.id === 'gs') ?? expect.fail('keine Position')
  expect(linked.invoiceFile).toBe('beleg-1.pdf')
  await book([{ idx: 0, action: 'release' }])
  expect(fake.assessments[0]?.open).toBe(true)
  expect(fake.items.find((i) => i.id === 'gs')).toMatchObject({ amountCents: linked.amountCents, invoiceFile: 'beleg-1.pdf' })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Vorschläge verwerfen (beleg-1.pdf)' }, SLOW))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/Der Beleg bleibt an „Grundsteuer B“/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Vorschläge verwerfen' }))
  await waitFor(() => expect(fake.assessments[0]?.open).toBe(false), SLOW)
  expect(fake.items.find((i) => i.id === 'gs')).toMatchObject({ amountCents: linked.amountCents, invoiceFile: 'beleg-1.pdf' })
})
