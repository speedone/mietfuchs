// @vitest-environment jsdom
// Seitenfenster „Zählerstände einlesen“ (#695): Vorschau je Zeile, Zählerwahl und Bestätigung planen neu, „Einlesen“
// schickt Datei, Antworten und Marke; 409 zeigt die neue Vorschau. Der Server ist nachgebaut. Dazu der Weg „Aus PDF oder
// Bild lesen (KI)“ (#896): Die gelesene Liste geht als CSV-Datei denselben Weg, mit dem Text der Datei je Zeile.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from './feedback'
import type { AiStatus, ReadingImportDecisions, ReadingImportPreview, ReadingImportRow, ReadingListResult } from '../types'
import ReadingImportDrawer from './ReadingImportDrawer'

const row = (line: number, status: ReadingImportRow['status'], over: Partial<ReadingImportRow> = {}): ReadingImportRow =>
  ({ line, meterText: 'Nr. KW-100', dateText: '31.12.2025', valueText: '120', status, ...over })
const METERS = [{ id: 'm1', label: 'Kaltwasser (EG links, Nr. KW-100)', unit: 'm³' }, { id: 'm2', label: 'Hauptzähler (Haus)', unit: 'm³' }]
const CHOICE = { key: '|wasseruhr|', text: 'Wasseruhr', reason: 'Einen Zähler „Wasseruhr“ gibt es in diesem Objekt nicht.', candidates: ['m1', 'm2'], lines: [2] }

// Der nachgebaute Plan: Zeile 2 braucht den Zähler, Zeile 3 eine Bestätigung, Zeile 4 ist glatt, Zeile 5 abgelehnt.
function planFor(d: ReadingImportDecisions): ReadingImportPreview {
  const chosen = d.meters[CHOICE.key]
  const first: ReadingImportRow = chosen === undefined ? row(2, 'choose', { meterText: 'Wasseruhr', choiceKey: CHOICE.key })
    : chosen === '' ? row(2, 'skipped', { meterText: 'Wasseruhr' }) : row(2, 'new', { meterText: 'Wasseruhr', meterId: chosen })
  const confirmed = d.confirmed.includes(3)
  const rows = [
    first,
    row(3, 'question', { meterId: 'm1', value: 90, valueText: '90', message: 'Der Stand 90 m³ liegt unter dem vorigen Stand 100 m³ vom 31.12.2024; der Verbrauch dazwischen wäre negativ.', confirmed }),
    row(4, 'new', { meterId: 'm1', value: 1234.5, valueText: '1.234,5', dateText: '31.03.2026' }),
    row(5, 'rejected', { dateText: '31.02.2025', message: 'Zeile 5: Das Datum „31.02.2025“ gibt es nicht.' }),
  ]
  const write = rows.filter((r) => r.status === 'new' || (r.status === 'question' && r.confirmed)).length
  const open = rows.filter((r) => r.status === 'choose').length
  return {
    rows, choices: [CHOICE], meters: METERS,
    summary: { total: 4, write, unconfirmed: confirmed ? 0 : 1, open, ambiguous: 0, skipped: rows.filter((r) => r.status === 'skipped').length, duplicates: 0, rejected: 1 },
    ready: open === 0 && write > 0, token: `marke:${JSON.stringify(d)}`,
  }
}

type Sent = { url: string; fields: Record<string, string> }
let sent: Sent[]
let importReply: (fields: Record<string, string>) => Response
let aiStatus: AiStatus
let readReply: () => Response | Promise<Response>
// Wie die nachgebaute Vorschau eine gelesene Liste trägt: Text der Datei, von der KI gelesen, oder ohne Text.
let listSource: 'text' | 'read' | 'none'
const LIST_RESULT: ReadingListResult = {
  csv: '\ufeffZählernummer;Zählername;Wohnung;Datum;Stand;Text aus der Datei\r\n',
  rows: 4, pages: 2,
  dropped: [{ page: 1, text: 'KW-200 31.12.2025 12', reason: 'Der gelesene Stand 999 steht nicht in der gelesenen Zeile.' }],
  shortened: [2],
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  sent = []
  importReply = () => json({ ok: true, written: 3, sentence: '3 Zählerstände aus einer Tabelle eingelesen.' })
  aiStatus = { ok: true }
  readReply = () => json(LIST_RESULT)
  listSource = 'text'
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const fields = init?.body instanceof FormData
      ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `Datei ${(v as File).name}`]))
      : {}
    if (url.startsWith('/api/import/')) sent.push({ url, fields })
    if (url.startsWith('/api/import/readings/plan')) {
      const plan = planFor(JSON.parse(fields.decisions ?? '{"meters":{},"confirmed":[]}') as ReadingImportDecisions)
      // Eine gelesene Liste trägt je Zeile den Text der Datei.
      if (fields.table === 'Datei liste-gelesen.csv' && listSource !== 'none')
        plan.rows = plan.rows.map((r) => ({ ...r, sourceText: `Text der Zeile ${r.line}`, ...(listSource === 'read' ? { sourceRead: true as const } : {}) }))
      return json(plan)
    }
    if (url.startsWith('/api/import/readings/read')) return readReply()
    if (url.startsWith('/api/ai/status')) return json(aiStatus)
    if (url.startsWith('/api/import/readings')) return importReply(fields)
    return json({ ok: true })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function open(onDone = vi.fn(), onClose = vi.fn()) {
  render(<UIProvider><ReadingImportDrawer propertyId="objekt-1" onClose={onClose} onDone={onDone} /></UIProvider>)
  return { onDone, onClose }
}
const chooseFile = () => {
  const input = screen.getByLabelText('CSV-Datei mit Zählerständen')
  fireEvent.change(input, { target: { files: [new File(['Zähler;Datum;Stand\n'], 'staende.csv', { type: 'text/csv' })] } })
}
const lineOf = (line: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`tr[data-line="${line}"]`)
  if (!el) throw new Error(`Zeile ${line} fehlt`)
  return el
}

test('Ohne Datei: Vorlage zum Herunterladen, „Einlesen“ gesperrt, nichts gefragt', () => {
  open()
  expect(screen.getByRole('link', { name: 'Vorlage herunterladen (CSV)' }).getAttribute('href')).toBe('/api/import/readings/template?property=objekt-1')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' }).disabled).toBe(true)
  expect(sent).toEqual([])
  expect(screen.queryByText(/Stand NT/)).toBeNull()
  cleanup()
  render(<UIProvider><ReadingImportDrawer propertyId="objekt-1" twoTariffs onClose={vi.fn()} onDone={vi.fn()} /></UIProvider>)
  expect(screen.getByText(/in der Spalte „Stand NT“/)).toBeTruthy()
})

test('Vorschau je Zeile mit Kennzeichen und Grund; die Zählerwahl plant neu und zeigt den gewählten Wert', async () => {
  open()
  chooseFile()
  await screen.findByText(/1 Zählerstand wird eingelesen \(von 4 Zeilen\); 1 Zeile wird abgelehnt\. Gespeichert wird erst mit „Einlesen“\./)
  expect(sent[0]?.url).toBe('/api/import/readings/plan?property=objekt-1')
  expect(sent[0]?.fields.table).toBe('Datei staende.csv')
  expect(within(lineOf(2)).getByText('Zähler wählen')).toBeTruthy()
  expect(within(lineOf(3)).getByText('Rückfrage')).toBeTruthy()
  expect(within(lineOf(3)).getByText(/liegt unter dem vorigen Stand 100 m³/)).toBeTruthy()
  expect(within(lineOf(4)).getByText('wird eingelesen')).toBeTruthy()
  expect(within(lineOf(4)).getByText('Kaltwasser (EG links, Nr. KW-100)')).toBeTruthy()
  // Was die Datei nannte, steht immer dabei, und der Stand ist der gelesene Wert mit Einheit.
  expect(within(lineOf(4)).getByText('Datei: Nr. KW-100')).toBeTruthy()
  expect(within(lineOf(4)).getByText('1234,5 m³ (Datei: 1.234,5)')).toBeTruthy()
  expect(within(lineOf(3)).getByText('90 m³')).toBeTruthy()
  expect(within(lineOf(5)).getByText('abgelehnt')).toBeTruthy()
  expect(within(lineOf(5)).getByText('Zeile 5: Das Datum „31.02.2025“ gibt es nicht.')).toBeTruthy()
  // Solange der Zähler fehlt, ist „Einlesen“ gesperrt und sagt warum.
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' })
  expect(submit.disabled).toBe(true)
  expect(document.getElementById(submit.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/Bitte wählen Sie zuerst oben den Zähler für 1 Zeile\./)

  const select = screen.getByLabelText<HTMLSelectElement>(/Welcher Zähler ist „Wasseruhr“\?/)
  expect([...select.options].map((o) => o.textContent)).toEqual(['Bitte wählen', 'Kaltwasser (EG links, Nr. KW-100)', 'Hauptzähler (Haus)', 'Nicht einlesen'])
  expect(select.value).toBe('')
  fireEvent.change(select, { target: { value: 'm2' } })
  await waitFor(() => expect(within(lineOf(2)).getByText('wird eingelesen')).toBeTruthy())
  // Der angezeigte Wert des Auswahlfelds ist der, der geschickt wurde.
  expect(screen.getByLabelText<HTMLSelectElement>(/Welcher Zähler ist „Wasseruhr“\?/).value).toBe('m2')
  expect(JSON.parse(sent.at(-1)?.fields.decisions ?? '')).toEqual({ meters: { [CHOICE.key]: 'm2' }, confirmed: [] })
  expect(within(lineOf(2)).getByText('Hauptzähler (Haus)')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' }).disabled).toBe(false)
  expect(screen.getByText(/1 Zeile mit Rückfrage wird nur eingelesen, wenn Sie „Trotzdem einlesen“ anhaken\./)).toBeTruthy()
})

test('„Nicht einlesen“ und „Trotzdem einlesen“ gehen als Antworten mit; „Einlesen“ schickt Marke und Antworten und meldet den Rückweg', async () => {
  const { onDone } = open()
  chooseFile()
  const select = await screen.findByLabelText<HTMLSelectElement>(/Welcher Zähler ist „Wasseruhr“\?/)
  fireEvent.change(select, { target: { value: '__skip' } })
  await waitFor(() => expect(within(lineOf(2)).getByText('nicht einlesen')).toBeTruthy())
  fireEvent.click(within(lineOf(3)).getByLabelText(/Trotzdem einlesen/))
  await screen.findByText(/2 Zählerstände werden eingelesen/)
  const decisions = { meters: { [CHOICE.key]: '' }, confirmed: [3] }
  fireEvent.click(screen.getByRole('button', { name: 'Einlesen' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  const last = sent.at(-1)
  expect(last?.url).toBe('/api/import/readings?property=objekt-1')
  expect(JSON.parse(last?.fields.decisions ?? '')).toEqual(decisions)
  expect(last?.fields.token).toBe(`marke:${JSON.stringify(decisions)}`)
  expect(onDone).toHaveBeenCalledWith('3 Zählerstände eingelesen. Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das Einlesen mit „Rückgängig …“ in einem Schritt zurück.')
})

test('409 beim Einlesen: Die neue Vorschau steht da, mit dem Satz des Servers, und nichts gilt als eingelesen', async () => {
  const { onDone } = open()
  chooseFile()
  fireEvent.change(await screen.findByLabelText(/Welcher Zähler ist „Wasseruhr“\?/), { target: { value: 'm1' } })
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' }).disabled).toBe(false))
  const fresh = planFor({ meters: { [CHOICE.key]: 'm1' }, confirmed: [] })
  fresh.rows[2] = row(4, 'duplicate', { meterId: 'm1', message: 'Dieser Stand ist schon erfasst.' })
  importReply = () => json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: { ...fresh, token: 'neu' } }, 409)
  fireEvent.click(screen.getByRole('button', { name: 'Einlesen' }))
  await screen.findByText('Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.')
  expect(within(lineOf(4)).getByText('schon erfasst')).toBeTruthy()
  expect(onDone).not.toHaveBeenCalled()
})

test('Eine Ablehnung der Datei steht als Fehler da, ohne Vorschau', async () => {
  vi.stubGlobal('fetch', async () => json({ error: 'Der Tabelle fehlt die Spalte „Datum“.' }, 400))
  open()
  chooseFile()
  await screen.findByText('Der Tabelle fehlt die Spalte „Datum“.')
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' }).disabled).toBe(true)
})

test('Mehrdeutiger Stand: Die Vorschau fragt nach der Schreibweise, zeigt danach den gelesenen Wert, und die Wahl geht mit', async () => {
  const question = { example: '123.456', german: 123456, technical: 123.456, lines: [2], conflict: false }
  const planned = (d: ReadingImportDecisions): ReadingImportPreview => {
    const value = d.numbers === 'german' ? 123456 : d.numbers === 'technical' ? 123.456 : undefined
    const rows = [value === undefined
      ? row(2, 'ambiguous', { valueText: '123.456', message: 'Zeile 2: Der Stand „123.456“ ist mehrdeutig: 123,456 oder 123456? Bitte wählen Sie oben, wie die Datei Zahlen schreibt.' })
      : row(2, 'new', { meterId: 'm1', valueText: '123.456', value })]
    return {
      rows, choices: [], meters: METERS, numberQuestion: question,
      summary: { total: 1, write: value === undefined ? 0 : 1, unconfirmed: 0, open: 0, ambiguous: value === undefined ? 1 : 0, skipped: 0, duplicates: 0, rejected: 0 },
      ready: value !== undefined, token: `marke:${d.numbers ?? ''}`,
    }
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const fields = init?.body instanceof FormData
      ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `Datei ${(v as File).name}`]))
      : {}
    if (url.startsWith('/api/import/')) sent.push({ url, fields })
    if (url.startsWith('/api/import/readings/plan')) return json(planned(JSON.parse(fields.decisions ?? '{}') as ReadingImportDecisions))
    return json({ ok: true, written: 1 })
  })
  const { onDone } = open()
  chooseFile()
  const select = await screen.findByLabelText<HTMLSelectElement>(/Wie schreibt die Datei Zahlen\? „123\.456“ bedeutet:/)
  expect([...select.options].map((o) => o.textContent)).toEqual(['Bitte wählen', '123,456 (Punkt vor den Nachkommastellen)', '123456 (Punkt trennt Tausender)'])
  expect(select.value).toBe('')
  expect(within(lineOf(2)).getByText('Schreibweise wählen')).toBeTruthy()
  // Ungelesen steht der Text der Datei da, kein gelesener Wert.
  expect(within(lineOf(2)).getByText('123.456')).toBeTruthy()
  const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' })
  expect(submit.disabled).toBe(true)
  expect(document.getElementById(submit.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/Bitte wählen Sie zuerst oben, wie die Datei Zahlen schreibt/)

  fireEvent.change(select, { target: { value: 'technical' } })
  await waitFor(() => expect(within(lineOf(2)).getByText('123,456 m³ (Datei: 123.456)')).toBeTruthy())
  expect(screen.getByLabelText<HTMLSelectElement>(/Wie schreibt die Datei Zahlen/).value).toBe('technical')
  expect(JSON.parse(sent.at(-1)?.fields.decisions ?? '')).toEqual({ meters: {}, confirmed: [], numbers: 'technical' })
  fireEvent.click(screen.getByRole('button', { name: 'Einlesen' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  expect(JSON.parse(sent.at(-1)?.fields.decisions ?? '')).toEqual({ meters: {}, confirmed: [], numbers: 'technical' })
  expect(sent.at(-1)?.fields.token).toBe('marke:technical')
})

const chooseList = () => {
  fireEvent.change(screen.getByLabelText('PDF oder Foto der Ableseliste'), { target: { files: [new File(['JPEG'], 'liste.jpg', { type: 'image/jpeg' })] } })
}

test('Ableseliste per KI: Das Foto geht an den Server, die gelesene Liste in die Vorschau mit dem Text der Datei je Zeile', async () => {
  open()
  chooseList()
  const said = await screen.findByText(/Die KI hat auf 2 Seiten 4 Zählerstände gelesen\./)
  // Eine gekürzt gelesene Seite steht im selben Satz.
  expect(said.textContent).toContain('Der Text der Seite 2 war zu lang und wurde gekürzt gelesen')
  const read = sent.find((s) => s.url === '/api/import/readings/read?property=objekt-1')
  expect(read?.fields.pages).toBe('Datei liste.jpg')
  expect(read?.fields.requestId).toMatch(/^[0-9a-f]{32}$/)
  // Weggelassen wird mit Ort und Grund, die gelesene Liste lässt sich herunterladen.
  expect(screen.getByRole('list', { name: 'Weggelassene Zeilen' }).textContent).toBe('Seite 1: „KW-200 31.12.2025 12“: Der gelesene Stand 999 steht nicht in der gelesenen Zeile.')
  expect(screen.getByRole('link', { name: 'Gelesene Liste herunterladen (CSV)' }).getAttribute('download')).toBe('liste-gelesen.csv')
  // Danach derselbe Weg wie eine Tabelle: geplant mit der gelesenen Liste, gelesener Stand neben dem Text der Datei.
  await waitFor(() => expect(within(lineOf(4)).getByText('Text der Zeile 4')).toBeTruthy())
  expect(sent.find((s) => s.url.startsWith('/api/import/readings/plan'))?.fields.table).toBe('Datei liste-gelesen.csv')
  expect(screen.getByRole('columnheader', { name: 'Text aus der Datei' })).toBeTruthy()
  expect(within(lineOf(4)).getByText('1234,5 m³ (Datei: 1.234,5)')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Einlesen' }).disabled).toBe(true)
})

// Befund 4 und 5 der Durchsicht: Von einem Bild heißt die Spalte, was sie ist; ein Datum aus der Kopfzeile wird genannt.
test('Ableseliste per KI: Zeilen von einem Bild heißen „Von der KI gelesene Zeile“, ein Datum außerhalb der Zeile wird genannt', async () => {
  listSource = 'read'
  open()
  chooseList()
  await waitFor(() => expect(within(lineOf(4)).getByText('Text der Zeile 4')).toBeTruthy())
  expect(screen.getByRole('columnheader', { name: 'Von der KI gelesene Zeile' })).toBeTruthy()
  expect(screen.queryByRole('columnheader', { name: 'Text aus der Datei' })).toBeNull()
  expect(within(lineOf(4)).getByText('1234,5 m³ (von der KI gelesen: 1.234,5)')).toBeTruthy()
  expect(within(lineOf(4)).getByText('steht nicht in der Zeile, wohl aus dem Kopf der Liste')).toBeTruthy()
})

// Befund 3: Ob die Vorschau eine gelesene Liste zeigt, sagt der Weg, nicht ein Text an den Zeilen. Sonst blieben Zeilen
// hinter der Grenze von 200 ungesehen, sobald der Text fehlt; und eine eigene Tabelle danach ist keine gelesene Liste.
test('Ableseliste per KI: die Vorschau der gelesenen Liste gilt nach dem Weg, nicht nach dem Text der Zeilen', async () => {
  listSource = 'none'
  open()
  chooseList()
  await waitFor(() => expect(lineOf(4)).toBeTruthy())
  expect(screen.getByRole('columnheader', { name: 'Text aus der Datei' })).toBeTruthy()
  chooseFile()
  await waitFor(() => expect(sent.at(-1)?.fields.table).toBe('Datei staende.csv'))
  await waitFor(() => expect(lineOf(4)).toBeTruthy())
  expect(screen.queryByRole('columnheader', { name: 'Text aus der Datei' })).toBeNull()
})

// Befund 10: Beim Start des Lesens verschwindet die alte Vorschau; wählt jemand währenddessen eine Tabelle, gilt sie.
test('Ableseliste per KI: das Lesen räumt die alte Vorschau, und eine währenddessen gewählte Tabelle bleibt', async () => {
  let release: (r: Response) => void = () => {}
  readReply = () => new Promise<Response>((ok) => { release = ok })
  open()
  chooseFile()
  await waitFor(() => expect(lineOf(4)).toBeTruthy())
  chooseList()
  await waitFor(() => expect(document.querySelector('tr[data-line="4"]')).toBeNull())
  // Eine Tabelle während des Lesens: Sie wird geplant, und die Liste, die danach ankommt, verdrängt sie nicht.
  chooseFile()
  await waitFor(() => expect(lineOf(4)).toBeTruthy())
  release(json(LIST_RESULT))
  await screen.findByText(/Die KI hat auf 2 Seiten 4 Zählerstände gelesen\./)
  expect(sent.some((s) => s.fields.table === 'Datei liste-gelesen.csv')).toBe(false)
  expect(screen.queryByRole('columnheader', { name: 'Text aus der Datei' })).toBeNull()
})

test('Ableseliste per KI: liest die KI nichts, bleibt keine alte Vorschau stehen', async () => {
  readReply = () => json({ ...LIST_RESULT, rows: 0 })
  open()
  chooseFile()
  await waitFor(() => expect(lineOf(4)).toBeTruthy())
  chooseList()
  await screen.findByText(/Die KI hat/)
  expect(document.querySelector('tr[data-line="4"]')).toBeNull()
})

test('Ableseliste per KI: Scheitert die KI, steht der Grund mit dem Weg in die KI-Einstellungen da, nichts wird geplant', async () => {
  readReply = () => json({ error: 'Bitte bestätigen Sie die Übermittlung in den KI-Einstellungen.', reason: 'consent', service: '192.0.2.1:11434' }, 502)
  const onOpenAiSettings = vi.fn()
  render(<UIProvider><ReadingImportDrawer propertyId="objekt-1" onClose={vi.fn()} onDone={vi.fn()} onOpenAiSettings={onOpenAiSettings} /></UIProvider>)
  chooseList()
  await screen.findByText(/Die Übermittlung an 192\.0\.2\.1:11434 ist noch nicht bestätigt\./)
  fireEvent.click(screen.getByRole('button', { name: 'KI-Einstellungen öffnen' }))
  expect(onOpenAiSettings).toHaveBeenCalledTimes(1)
  expect(sent.some((s) => s.url.startsWith('/api/import/readings/plan'))).toBe(false)
  expect(screen.getByLabelText('PDF oder Foto der Ableseliste')).toBeTruthy()
})

test('Ohne KI bleibt der Weg sichtbar, gesperrt mit dem Hinweis zur Einrichtung; die CSV-Datei geht weiter', async () => {
  aiStatus = { ok: false, reason: 'unreachable' } as AiStatus
  const onOpenAiSettings = vi.fn()
  render(<UIProvider><ReadingImportDrawer propertyId="objekt-1" onClose={vi.fn()} onDone={vi.fn()} onOpenAiSettings={onOpenAiSettings} /></UIProvider>)
  await screen.findByText(/Eine KI ist nicht eingerichtet oder antwortet gerade nicht\./)
  const input = screen.getByLabelText<HTMLInputElement>('PDF oder Foto der Ableseliste')
  expect(input.disabled).toBe(true)
  expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/„KI-Belegauswertung“/)
  fireEvent.click(screen.getByRole('button', { name: 'KI-Einstellungen öffnen' }))
  expect(onOpenAiSettings).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'Erneut prüfen' })).toBeTruthy()
  expect(screen.getByLabelText<HTMLInputElement>('CSV-Datei mit Zählerständen').disabled).toBe(false)
})

test('„Alle offenen Zähler nicht einlesen“ beantwortet jede offene Wahl mit „Nicht einlesen“', async () => {
  const choices = [CHOICE, { ...CHOICE, key: '|fremd|', text: 'Fremd', lines: [6] }]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const fields = init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : 'Datei'])) : {}
    if (url.startsWith('/api/import/')) sent.push({ url, fields })
    if (url.startsWith('/api/import/readings/plan')) return json({ ...planFor(JSON.parse(fields.decisions ?? '{}') as ReadingImportDecisions), choices })
    return json({ ok: true })
  })
  open()
  chooseFile()
  fireEvent.click(await screen.findByRole('button', { name: 'Alle 2 offenen Zähler nicht einlesen' }))
  await waitFor(() => expect(JSON.parse(sent.at(-1)?.fields.decisions ?? '{}')).toEqual({ meters: { [CHOICE.key]: '', '|fremd|': '' }, confirmed: [] }))
  expect(screen.getByLabelText<HTMLSelectElement>(/Welcher Zähler ist „Fremd“\?/).value).toBe('__skip')
  expect(screen.queryByRole('button', { name: /offenen Zähler nicht einlesen/ })).toBeNull()
})
