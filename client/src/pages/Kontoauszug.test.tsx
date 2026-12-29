// @vitest-environment jsdom
// Seite „Kontoauszug“ (#188, Teil 3): Einlesen mit Vorschau und Rückfragen, offene Umsätze zuordnen, Konten. Der
// Server ist nachgebaut; geprüft wird, was die Seite schickt und zeigt.
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import { PropertyProvider } from '../property'
import { formatIban } from '../../../shared/iban.ts'
import type { BankAccountInfo, BankImportPreview, BankLinkPreview, BankTransactionView } from '../types'
import type { BankTableDecisions, BankTablePreview } from '../../../shared/bankTable.ts'
import { BANK_COLUMNS_KEY } from '../bankTableView'
import { LATER_ENTRY_HINT, REFUND_ENTRY_HINT } from '../bankView'
import Kontoauszug from './Kontoauszug'

const OWN = 'DE89370400440532013000'
const tenancies = [{ id: 't1', label: 'Erika Beispiel, EG (Haus A)' }, { id: 't2', label: 'Max Muster, OG (Haus A)' }]
const SOLD_TENANCY = { id: 't3', label: 'Paul Probe, DG (Haus B)', mayHandOver: true, handOverQuestion: 'Das Mietverhältnis endete vor dem Übergang.' }
let moreTenancies: { id: string; label: string; mayHandOver?: boolean; handOverQuestion?: string; problem?: string }[]

const tx = (id: string, amountCents: number, over: Partial<BankTransactionView> = {}): BankTransactionView => ({
  id, bookingDate: '2025-06-02', valueDate: null, amountCents, counterpartyName: 'Erika Beispiel', counterpartyIban: 'DE02120300000000202051',
  ultimatePartyName: null, purpose: 'Miete Juni', reversal: false, setAside: null, openCents: amountCents, links: [],
  suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete' }, ...over,
})
const account = (over: Partial<BankAccountInfo> = {}): BankAccountInfo => ({
  id: 'a1', iban: OWN, otherId: null, label: 'Konto 3000', kind: 'mixed', rentalConfirmedAt: null, coverage: { from: '2025-06-01', to: '2025-06-30' },
  imports: [{ id: 'i1', fileName: 'juni.xml', format: 'camt.053', fromDate: '2025-06-01', toDate: '2025-06-30', importedAt: '2025-07-01T08:00:00Z' }], ...over,
})
const preview = (over: Partial<BankImportPreview> = {}): BankImportPreview => ({
  questions: [{ type: 'account', iban: OWN, otherId: null }], findings: [], summary: { stored: 2, knownDays: 0, pending: 0 },
  sentence: '2 Umsätze übernommen.', ready: false, token: 'marke-1', ...over,
})

type Sent = { url: string; method: string; body: unknown }
let sent: Sent[]
let open: BankTransactionView[]
let done: BankTransactionView[]
let accounts: BankAccountInfo[]
let planReply: (decisions: unknown, table: BankTableDecisions) => BankImportPreview
let importReply: () => Response
let linkPlanReply: (decisions: unknown) => BankLinkPreview
let linkReply: () => Response
let deleteStatus: number // für „Erledigt“ am abgelehnten Auszug
let payers: { id: string; tenancyId: string; iban: string; name: string | null }[]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  sent = []
  open = []
  done = []
  accounts = []
  payers = []
  deleteStatus = 200
  moreTenancies = []
  planReply = (d) => preview(Array.isArray(d) && d.length > 0 ? { questions: [], ready: true, token: 'marke-2' } : {})
  importReply = () => json({ ok: true, sentence: '2 Umsätze übernommen.' })
  linkPlanReply = () => ({ problems: [], sentence: '1 Zahlung gebucht.', token: 'link-1' })
  linkReply = () => json({ ok: true, sentence: '1 Zahlung gebucht.' })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const [path, query] = url.split('?')
    let body: unknown = null
    if (init?.body instanceof FormData) {
      body = Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : `Datei ${(v as File).name}`]))
    } else if (typeof init?.body === 'string') body = JSON.parse(init.body)
    sent.push({ url, method, body })
    if (path === '/api/bank/accounts' && method === 'GET') return json(accounts)
    if (path === '/api/bank/tenancies') return json([...tenancies, ...moreTenancies])
    if (path === '/api/bank/payers' && method === 'GET') return json(payers)
    if (path === '/api/bank/transactions' && method === 'GET') return json(query === 'state=done' ? done : open)
    if (path === '/api/bank/import/plan') return json(planReply(JSON.parse(String((body as Record<string, string>).decisions ?? '[]')), JSON.parse(String((body as Record<string, string>).table ?? '{}'))))
    if (path === '/api/bank/import') return importReply()
    if (path === '/api/bank/links/plan') return json(linkPlanReply((body as { decisions: unknown }).decisions))
    if (path === '/api/bank/links') return linkReply()
    if (path?.startsWith('/api/bank/refused-statements/') && deleteStatus !== 200) return json({ error: 'Das ging nicht.' }, deleteStatus)
    return json({ ok: true })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPage = () => render(<UIProvider><Kontoauszug /></UIProvider>)
const posts = (path: string) => sent.filter((s) => s.method !== 'GET' && s.url.split('?')[0] === path)
const chooseFile = async () => {
  const input = await screen.findByLabelText('Datei mit Kontoauszügen', { selector: 'input' })
  fireEvent.change(input, { target: { files: [new File(['<x/>'], 'juni.xml', { type: 'text/xml' })] } })
}
const confirmDialog = async (label: string) => {
  const dialog = await screen.findByRole('alertdialog')
  fireEvent.click(within(dialog).getByRole('button', { name: label }))
  return dialog
}

test('Leerzustand: ein Satz und der Knopf zum Einlesen, keine leere Tabelle; der Satz zur Aufbewahrung steht da', async () => {
  renderPage()
  expect(await screen.findByText(/Noch kein Kontoauszug eingelesen/)).toBeTruthy()
  // Sichtprüfung vor 0.19: der Knopf nur einmal, im Leerzustand (nicht auch im Seitenkopf).
  expect(screen.getAllByRole('button', { name: 'Kontoauszug einlesen' })).toHaveLength(1)
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByText('Bewahren Sie die Kontoauszüge Ihrer Bank selbst auf. Mietfuchs ersetzt sie nicht.')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/GoBD|revisionssicher|Einnahmen vollständig/)
})

test('Einlesen: Vorschau mit Rückfrage zum Konto, Antwort plant neu, „Einlesen“ schickt Datei, Antworten und Marke', async () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem')
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  expect(within(drawer).getByText(`Das Konto ${formatIban(OWN)} wurde noch nie eingelesen. Ist es Ihr Konto für Mieteingänge?`)).toBeTruthy()
  expect(within(drawer).getByText('Ein Kautionskonto lesen Sie hier bitte nicht ein.')).toBeTruthy()
  // #644: Mit offener Rückfrage steht noch kein Satz zum Ergebnis da
  expect(within(drawer).queryByText(/Umsätze (übernommen|werden eingelesen)/)).toBeNull()
  const read = within(drawer).getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement
  expect(read.disabled).toBe(true)
  fireEvent.click(within(drawer).getByLabelText('Ja, mein Konto für Mieteingänge'))
  await waitFor(() => expect(posts('/api/bank/import/plan').length).toBe(2))
  expect(JSON.parse(String((posts('/api/bank/import/plan')[1]?.body as Record<string, string>).decisions))).toEqual([{ type: 'account', iban: OWN, accept: true }])
  await waitFor(() => expect(read.disabled).toBe(false))
  // Durchsicht: Die Vorschau sagt, was das Einlesen tun wird, mit demselben Wort wie die Mitteilung danach.
  expect(within(drawer).getByText('2 Umsätze werden eingelesen; gebucht wird dabei noch nichts.')).toBeTruthy()
  expect(within(drawer).queryByText(/übernommen/)).toBeNull()
  fireEvent.click(read)
  await waitFor(() => expect(posts('/api/bank/import').length).toBe(1))
  expect(posts('/api/bank/import')[0]?.body).toEqual({ statement: 'Datei juni.xml', decisions: JSON.stringify([{ type: 'account', iban: OWN, accept: true }]), token: 'marke-2' })
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  // Die Mitteilung sagt „eingelesen“, nicht „übernommen“: Gebucht ist noch nichts.
  expect(await screen.findByText('2 Umsätze eingelesen, gebucht ist noch nichts. Ordnen Sie sie unter „Offene Umsätze“ zu und klicken Sie dort auf „Buchen“.')).toBeTruthy()
  expect(setItem.mock.calls.filter(([, v]) => String(v).includes('Erika') || String(v).includes(OWN))).toEqual([])
})

test('Einlesen: Rückfrage je Eingang mit Mietverhältnis und „als Zahler merken“, ab Werk an', async () => {
  planReply = () => preview({ questions: [{ type: 'entry', key: '0:2025-06-02:1', bookingDate: '2025-06-02', amountCents: 50000, counterpartyName: 'Neues Konto', counterpartyIban: 'DE75512108001245126199', purpose: 'Miete Juni' }] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  const kind = within(drawer).getByLabelText(/Was ist der Eingang/) as HTMLSelectElement
  expect([...kind.options].map((o) => o.text)).toEqual(['Bitte wählen', 'Mieteingang', 'Kaution', 'privat'])
  fireEvent.change(kind, { target: { value: 'rent' } })
  fireEvent.change(within(drawer).getByLabelText('Mietverhältnis'), { target: { value: 't1' } })
  expect((within(drawer).getByLabelText('Dieses Konto als Zahler merken') as HTMLInputElement).checked).toBe(true)
  await waitFor(() => expect(posts('/api/bank/import/plan').length).toBeGreaterThanOrEqual(2))
  const last = posts('/api/bank/import/plan').at(-1)?.body as Record<string, string>
  expect(JSON.parse(last.decisions ?? '[]')).toEqual([{ type: 'entry', key: '0:2025-06-02:1', as: 'rent', tenancyId: 't1', rememberPayer: true }])
})

test('Einlesen: 409 zeigt die neue Vorschau mit Satz; Abbrechen verwirft alles', async () => {
  importReply = () => json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: preview({ questions: [], ready: true, token: 'marke-3', sentence: '1 Umsatz übernommen.', summary: { stored: 1, knownDays: 0, pending: 0 } }) }, 409)
  planReply = () => preview({ questions: [], ready: true })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Einlesen' }))
  expect(await within(drawer).findByText('Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.')).toBeTruthy()
  expect(within(drawer).getByText('1 Umsatz wird eingelesen; gebucht wird dabei noch nichts.')).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await chooseFile()
  const again = await screen.findByRole('dialog')
  expect(within(again).queryByText(/1 Umsatz wird eingelesen/)).toBeNull()
})

// Nachzug zu #1374: Ein unlesbarer Einzug sperrt die Seite nicht; sie nennt den Satz mit Mietverhältnis und Weg.
test('#1374: ein Mietverhältnis ohne lesbaren Einzug steht als Hinweis da, die Umsätze bleiben', async () => {
  accounts = [account()]
  open = [tx('x1', 85000)]
  const sentence = 'Beim Mietverhältnis „Familie Krumm“ (Wohnung „OG“) fehlt der Einzug oder er ist kein Datum. Tragen Sie ihn in den Stammdaten ein; bis dahin lässt sich für dieses Objekt nichts berechnen.'
  moreTenancies = [{ id: 'krumm', label: 'Familie Krumm, OG (Zweites Haus)', problem: sentence }]
  renderPage()
  await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(screen.getByText(`${sentence} Für Umsätze dieses Objekts gibt es hier bis dahin keinen Vorschlag.`)).toBeTruthy()
})

// #791 (Abnahme 0.20.0): Bei breitem Fenster nahm die Spalte „Zuordnung“ mit ihren Feldern den Platz, und der Grund in
// der Spalte „Ampel“ lief über viele Zeilen. Die Spalte hat eine Mindestbreite (jsdom misst nicht, geprüft wird die Angabe).
test('#791: Offene Umsätze: die Spalte „Ampel“ hat eine Mindestbreite', async () => {
  accounts = [account()]
  open = [tx('x1', 85000)]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  const head = within(table).getByRole('columnheader', { name: /Ampel/ })
  expect(head.className).toMatch(/(^|\s)min-w-\d+(\s|$)/)
})

// Nutzerrückmeldung (Fenster gut 1100 px breit): Als fünfte Spalte war das Auswahlfeld „Mietverhältnis“ so breit wie das
// längste Mietverhältnis („Name, Wohnung (Objekt), bis …“), und die Tabelle lief über die Karte hinaus, mit dem Satz
// „Weitere Spalten rechts“. Gemessen im Browser bei 1280 px: Tabelle 1655 px in 904 px Karte, Spalte „Zuordnung“ 1074 px.
// Die Zuordnung steht deshalb in einer eigenen Zeile unter dem Umsatz über alle Spalten (jsdom misst nicht, geprüft wird
// der Aufbau).
test('Offene Umsätze: die Zuordnung steht in eigener Zeile über die ganze Breite, nicht als Spalte', async () => {
  accounts = [account()]
  open = [tx('x1', 85000)]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  const heads = within(table).getAllByRole('columnheader')
  expect(heads.map((h) => h.textContent)).not.toContain('Zuordnung')
  const [info, fields] = within(table).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement]
  expect(info.dataset.transaction).toBe('x1')
  expect(within(info).queryByLabelText('Mietverhältnis')).toBeNull()
  const cell = within(fields).getByLabelText('Mietverhältnis').closest('td')
  if (!cell) return assert.fail('Das Feld „Mietverhältnis“ steht in keiner Zelle.')
  expect(cell.colSpan).toBe(heads.length)
  // Am Handy gehört die Zeile zur Karte des Umsatzes (index.css, `tr.row-notices`).
  expect(fields.classList.contains('row-notices')).toBe(true)
  expect(within(fields).getByRole('button', { name: /^Buchen/ })).toBeTruthy()
})

test('Offene Umsätze: Zeile mit Ampel und Grund als Text, „Alle grünen übernehmen (n)“ fragt einmal und bucht genau die grünen', async () => {
  accounts = [account()]
  open = [tx('x1', 85000), tx('x2', 30000, { suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow', reason: 'Betrag weicht vom Soll ab (850,00 €)' } })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(within(table).getByText('IBAN bekannt, Betrag wie Monatsmiete')).toBeTruthy()
  expect(within(table).getByText('Betrag weicht vom Soll ab (850,00 €)')).toBeTruthy()
  expect(within(table).getAllByText('02.06.2025').length).toBe(2)
  const rentSelect = within(table).getAllByLabelText('Mietverhältnis')[0] as HTMLSelectElement
  expect(rentSelect.value).toBe('t1')
  expect(rentSelect.selectedOptions[0]?.text).toBe('Erika Beispiel, EG (Haus A)')
  fireEvent.click(screen.getByRole('button', { name: 'Alle grünen übernehmen (1)' }))
  // Neunte Durchsicht (#991): Die Rückfrage bestätigt mit dem Verb ihres Knopfs
  const dialog = await confirmDialog('Alle grünen übernehmen')
  expect(dialog.textContent).toMatch(/1 Umsatz über 850,00\s€/)
  // #1517: Die Rückfrage nennt die Art
  expect(dialog.textContent).toMatch(/Miete: 1 Umsatz, 850,00\s€/)
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(1))
  expect(posts('/api/bank/links')[0]?.body).toEqual({ decisions: [{ transactionId: 'x1', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] }], token: 'link-1' })
})

test('#693: der Monat aus dem Zweck steht gelb als Vorschlag im Monatsfeld, zählt nicht zu den grünen und wird mit „Buchen“ gesendet; von Hand lässt er sich setzen und leeren', async () => {
  accounts = [account()]
  const named = { tenancyId: 't1', target: { type: 'newPayment' as const, kind: 'rent' as const, designatedMonth: '2025-06' }, light: 'yellow' as const, reason: 'Der Verwendungszweck nennt Juni 2025. Bitte prüfen Sie den Monat.' }
  open = [tx('x1', 85000, { suggestion: named }), tx('x2', 85000, { bookingDate: '2025-06-03', purpose: 'Miete' })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  // Je Umsatz zwei Zeilen: der Umsatz mit der Ampel, darunter seine Zuordnung.
  const [head, first, , second] = within(table).getAllByRole('row').slice(1) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
  expect(within(head).getByText('gelb')).toBeTruthy()
  expect(within(head).getByText('Der Verwendungszweck nennt Juni 2025. Bitte prüfen Sie den Monat.')).toBeTruthy()
  const month = within(first).getByRole('textbox', { name: /Für Monat \(laut Verwendungszweck\)/ }) as HTMLInputElement
  expect(month.value).toBe('Juni 2025')
  expect(within(first).getByText('Vorschlag aus dem Zweck')).toBeTruthy()
  // Die Wirkung steht in einem Satz am Feld, sobald ein Monat darin steht.
  expect(within(first).getByText(/Mit Monat tilgt die Zahlung diesen Monat statt der ältesten offenen Forderung\. Das ändert auch, was die Steuerübersicht/)).toBeTruthy()
  expect(within(second).queryByText(/Mit Monat tilgt die Zahlung/)).toBeNull()
  expect(screen.getByRole('button', { name: 'Alle grünen übernehmen (1)' })).toBeTruthy()
  fireEvent.click(within(first).getByRole('button', { name: /^Buchen/ }))
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(1))
  expect(posts('/api/bank/links')[0]?.body).toEqual({ decisions: [{ transactionId: 'x1', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' } }] }], token: 'link-1' })
  // Ohne Vorschlag ist das Feld leer; von Hand gesetzt geht der Monat mit, und die Zeile ist nicht mehr „wie vorgeschlagen“.
  const own = within(second).getByRole('textbox', { name: /Für Monat \(laut Verwendungszweck\)/ }) as HTMLInputElement
  expect(own.value).toBe('')
  expect(within(second).queryByText('Vorschlag aus dem Zweck')).toBeNull()
  fireEvent.change(own, { target: { value: '5.2025' } })
  expect(screen.queryByRole('button', { name: /Alle grünen übernehmen/ })).toBeNull()
  fireEvent.click(within(second).getByRole('button', { name: /^Buchen/ }))
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(2))
  expect((posts('/api/bank/links')[1]?.body as { decisions: unknown }).decisions).toEqual([{ transactionId: 'x2', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-05' } }] }])
})

test('#693: ein geleerter Vorschlag bucht ohne Monat; bei einer anderen Art gibt es kein Monatsfeld', async () => {
  accounts = [account()]
  open = [tx('x1', 85000, { suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' }, light: 'yellow', reason: 'Der Verwendungszweck nennt Juni 2025. Bitte prüfen Sie den Monat.' } })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  fireEvent.change(within(table).getByRole('textbox', { name: /Für Monat/ }), { target: { value: '' } })
  expect(within(table).queryByText('Vorschlag aus dem Zweck')).toBeNull()
  fireEvent.click(within(table).getByRole('button', { name: /^Buchen/ }))
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(1))
  expect((posts('/api/bank/links')[0]?.body as { decisions: unknown }).decisions).toEqual([{ transactionId: 'x1', parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }] }])
  fireEvent.change(within(table).getByLabelText('Art'), { target: { value: 'settlement' } })
  expect(within(table).queryByRole('textbox', { name: /Für Monat/ })).toBeNull()
})

test('Offene Umsätze: 409 nennt den Grund, nichts ist gebucht, die Auswahl bleibt; ein Problem steht an der Zeile', async () => {
  accounts = [account()]
  open = [tx('x1', 85000)]
  linkReply = () => json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', preview: { problems: [], sentence: '', token: 'link-2' } }, 409)
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  fireEvent.change(within(table).getAllByLabelText('Mietverhältnis')[0] as HTMLSelectElement, { target: { value: 't2' } })
  fireEvent.click(within(table).getByRole('button', { name: /^Buchen/ }))
  expect(await screen.findByText('Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.')).toBeTruthy()
  expect((within(screen.getByRole('table', { name: 'Offene Umsätze' })).getAllByLabelText('Mietverhältnis')[0] as HTMLSelectElement).value).toBe('t2')
  linkPlanReply = () => ({ problems: [{ transactionId: 'x1', message: 'Die Teile ergeben mehr als den Umsatz (900,00 € statt 850,00 €).' }], sentence: '', token: 'link-3' })
  fireEvent.click(within(screen.getByRole('table', { name: 'Offene Umsätze' })).getByRole('button', { name: /^Buchen/ }))
  expect(await screen.findByText('Die Teile ergeben mehr als den Umsatz (900,00 € statt 850,00 €).')).toBeTruthy()
})

test('Konten: Art, Satz zur Lückenlosigkeit, Import zurücknehmen und „nur für die Vermietung“ mit Rückfrage', async () => {
  accounts = [account()]
  renderPage()
  expect(await screen.findByText('Konto lückenlos eingelesen vom 01.06.2025 bis 30.06.2025.')).toBeTruthy()
  expect(screen.getByText(/Mischkonto/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Zurücknehmen …/ }))
  expect((await confirmDialog('Zurücknehmen')).textContent).toMatch(/Tage, die auch in anderen Dateien standen, fehlen danach ebenfalls: Lesen Sie diese Dateien noch einmal ein\./)
  await waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/bank/imports/i1')).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Nur für die Vermietung …' }))
  const dialog = await confirmDialog('Nur für die Vermietung')
  expect(dialog.textContent).toMatch(/Ab jetzt wird jeder Umsatz dieses Kontos einzeln gespeichert, auch ein privater\./)
  await waitFor(() => expect(sent.find((s) => s.method === 'PUT' && s.url === '/api/bank/accounts/a1')?.body).toEqual({ kind: 'rental', confirm: true }))
})

test('Konten: ein offener Tag ist ein Hinweis, eine Warnung erst mit einem späteren Import', async () => {
  const openDays = { days: ['2025-06-05'], from: '2025-06-05' }
  accounts = [account({ openDays }), account({ id: 'a2', label: 'Zweitkonto', openDays: { ...openDays, late: true } })]
  renderPage()
  const box = async (name: string) => (await screen.findByRole('region', { name })).textContent ?? ''
  expect(await box(account().label)).toMatch(/Hinweis.*Noch offen.*ab dem 05\.06\.2025/)
  expect(await box(account().label)).not.toMatch(/Warnung|Tage fehlen/)
  expect(await box('Zweitkonto')).toMatch(/Warnung.*Tage fehlen.*ab dem 05\.06\.2025/)
})

test('#1387 Konten: ein Hinweis zu fremder Währung lässt sich je Tag erledigen und wieder öffnen', async () => {
  accounts = [account({ foreignDays: [{ day: '2025-06-09', count: 1 }, { day: '2025-06-12', count: 1, done: true }] })]
  renderPage()
  expect(await screen.findByText(/aber es ist noch ein Hinweis zu fremder Währung offen/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Erledigt: fremde Währung am 09.06.2025' }))
  await waitFor(() => expect(sent.find((s) => s.url === '/api/bank/accounts/a1/foreign-days/2025-06-09')?.body).toEqual({ done: true }))
  fireEvent.click(screen.getByRole('button', { name: 'Wieder öffnen: fremde Währung am 12.06.2025' }))
  await waitFor(() => expect(sent.find((s) => s.url === '/api/bank/accounts/a1/foreign-days/2025-06-12')?.body).toEqual({ done: false }))
})

test('#1409 Konten: ein abgelehnter Auszug steht mit Datei und Zeitraum da und lässt sich erledigen, viele stehen eingeklappt', async () => {
  const refusal = (n: number) => ({ id: `r${n}`, fileName: `auszug-${n}.xml`, innerName: null, fromDate: `2025-0${n}-01`, toDate: `2025-0${n}-28` })
  accounts = [account({ refused: [refusal(5)] }), account({ id: 'a2', label: 'Zweitkonto', refused: [1, 2, 3, 4, 5, 6, 7].map(refusal) })]
  renderPage()
  const first = await screen.findByRole('region', { name: account().label })
  expect(first.textContent).toMatch(/Warnung.*Auszug nicht übernommen.*01\.05\.2025 bis 28\.05\.2025, aus „auszug-5\.xml“/)
  const second = await screen.findByRole('region', { name: 'Zweitkonto' })
  expect(second.textContent).toMatch(/7 Auszüge nicht übernommen/)
  expect(second.textContent).not.toMatch(/auszug-6/)
  fireEvent.click(screen.getByRole('button', { name: 'Alle 7 zeigen' }))
  expect(second.textContent).toMatch(/auszug-7/)
  fireEvent.click(screen.getAllByRole('button', { name: 'Erledigt: abgelehnter Auszug 01.05.2025 bis 28.05.2025, aus „auszug-5.xml“' })[0] ?? expect.fail())
  await waitFor(() => expect(sent.find((s) => s.url === '/api/bank/refused-statements/r5')?.method).toBe('DELETE'))
})

test('#1409 Konten: ist der Hinweis schon weg, geht die Zeile; andere Fehler lassen sie stehen', async () => {
  accounts = [account({ refused: [{ id: 'r1', fileName: 'auszuege.zip', innerName: 'mai.xml', fromDate: '2025-05-01', toDate: '2025-05-31' }] })]
  renderPage()
  const region = await screen.findByRole('region', { name: account().label })
  expect(region.textContent).toMatch(/01\.05\.2025 bis 31\.05\.2025, aus „mai\.xml“ in „auszuege\.zip“/)
  const button = () => screen.getByRole('button', { name: /^Erledigt: abgelehnter Auszug/ })
  deleteStatus = 500
  fireEvent.click(button())
  await screen.findByText('Das ging nicht.')
  expect(button()).toBeTruthy()
  deleteStatus = 404
  accounts = [account()]
  fireEvent.click(button())
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Erledigt: abgelehnter Auszug/ })).toBeNull())
  expect(screen.getByText('Hinweis erledigt.')).toBeTruthy()
})

test('#1437 Konten: viele Importe stehen eingeklappt, die jüngsten sind zu sehen', async () => {
  const [one = expect.fail()] = account().imports
  const days = Array.from({ length: 12 }, (_, n) => `2025-06-${String(n + 1).padStart(2, '0')}`)
  accounts = [account({ imports: days.map((d) => ({ ...one, id: d, fileName: `tag-${d}.xml`, fromDate: d, toDate: d })) })]
  renderPage()
  const region = await screen.findByRole('region', { name: account().label })
  expect(region.textContent).toMatch(/tag-2025-06-12/)
  expect(region.textContent).not.toMatch(/tag-2025-06-02/)
  fireEvent.click(screen.getByRole('button', { name: /^Alle 12 Importe zeigen/ }))
  expect(region.textContent).toMatch(/tag-2025-06-01/)
})

test('Erledigte Umsätze: „Lösen …“ behält die Zahlung ab Werk', async () => {
  accounts = [account()]
  done = [tx('x9', 85000, { openCents: 0, suggestion: null, links: [{ id: 'l1', paymentId: 'p1', depositEntryId: null, created: true, cents: 85000, tenancyId: 't1' }] })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Erledigte Umsätze zeigen' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Lösen …/ }))
  await confirmDialog('Lösen, Zahlung behalten')
  await waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/bank/links/l1')).toBe(true))
})

test('Durchsicht W3: eine beiseitegelegte grüne Zeile zählt nicht in „Alle grünen übernehmen“', async () => {
  accounts = [account()]
  open = [tx('x1', 85000), tx('x2', 30000)]
  renderPage()
  expect(await screen.findByRole('button', { name: 'Alle grünen übernehmen (2)' })).toBeTruthy()
  const table = screen.getByRole('table', { name: 'Offene Umsätze' })
  fireEvent.change(within(table).getAllByLabelText('Beiseitelegen')[1] as HTMLSelectElement, { target: { value: 'notRental' } })
  fireEvent.click(screen.getByRole('button', { name: 'Alle grünen übernehmen (1)' }))
  const dialog = await confirmDialog('Alle grünen übernehmen')
  expect(dialog.textContent).toMatch(/1 Umsatz über 850,00\s€ wird wie vorgeschlagen gebucht/)
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(1))
  expect((posts('/api/bank/links')[0]?.body as { decisions: { transactionId: string }[] }).decisions.map((d) => d.transactionId)).toEqual(['x1'])
})

test('Durchsicht W4: wer das Konto doch ablehnt, wird nicht mehr nach seinen Eingängen gefragt', async () => {
  const entryQuestion = { type: 'entry' as const, key: '0:2025-06-02:1', bookingDate: '2025-06-02', amountCents: 50000, counterpartyName: 'Neues Konto', counterpartyIban: 'DE75512108001245126199', purpose: 'Miete Juni' }
  planReply = (d) => {
    const decisions = d as { type: string; accept?: boolean }[]
    const account = decisions.find((x) => x.type === 'account')
    if (!account) return preview()
    if (account.accept === false) return preview({ questions: [], ready: true, sentence: '0 Umsätze übernommen.', token: 'marke-nein' })
    return preview({ questions: decisions.some((x) => x.type === 'entry') ? [] : [entryQuestion], ready: decisions.some((x) => x.type === 'entry'), token: 'marke-ja' })
  }
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  fireEvent.click(within(drawer).getByLabelText('Ja, mein Konto für Mieteingänge'))
  expect(await within(drawer).findByLabelText(/Was ist der Eingang/)).toBeTruthy()
  fireEvent.click(within(drawer).getByLabelText('Nein, nicht einlesen'))
  await waitFor(() => expect(within(drawer).queryByLabelText(/Was ist der Eingang/)).toBeNull())
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement).disabled).toBe(false))
})

test('Integration D3: ein Konto nur für die Vermietung lässt sich zum Mischkonto zurückstellen', async () => {
  accounts = [account({ kind: 'rental', rentalConfirmedAt: '2025-07-01T08:00:00Z' })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Zurück zum Mischkonto …' }))
  const dialog = await confirmDialog('Zurück zum Mischkonto')
  expect(dialog.textContent).toMatch(/Bisher einzeln gespeicherte Umsätze bleiben/)
  await waitFor(() => expect(sent.find((s) => s.method === 'PUT' && s.url === '/api/bank/accounts/a1')?.body).toEqual({ kind: 'mixed' }))
})

test('#1324: dieselbe Zahlung an zwei Stellen: Auswahl ohne Voreinstellung, „Einlesen“ geht auch ohne Antwort', async () => {
  const line = { counterpartyName: 'Max Muster', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'Seite 2' }
  planReply = (d) => preview({
    questions: (d as { type: string }[]).some((x) => x.type === 'line') ? [] : [{ type: 'line', key: '1:2025-06-17:1', bookingDate: '2025-06-17', amountCents: 85000, count: 1, ...line, other: { ...line, counterpartyName: null, place: 'Seite 1' } }],
    findings: [{ level: 'warning', where: 'juni.xml, Seite 1', message: 'Bitte vergleichen.' }], ready: true, summary: { stored: 8, knownDays: 0, pending: 0, open: 1 }, token: 'marke-frage',
  })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  const group = await within(drawer).findByRole('group', { name: /17\.06\.2025: 850,00\s€/ })
  expect(within(group).getByText('Seite 1: ohne Namen, Miete')).toBeTruthy()
  expect(within(group).getByText('Seite 2: Max Muster, Miete')).toBeTruthy()
  const [one, two] = [within(group).getByLabelText('Das ist eine Zahlung') as HTMLInputElement, within(group).getByLabelText('Das sind zwei Zahlungen') as HTMLInputElement]
  expect([one.checked, two.checked]).toEqual([false, false])
  expect(within(drawer).getByText(/8 Umsätze werden eingelesen.*1 Umsatz mit offener Frage bleibt zurück/)).toBeTruthy()
  // Nichts davon verhindert das Einlesen, also gelb statt rot
  expect(drawer.querySelector('.error')).toBeNull()
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(two)
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'line', key: '1:2025-06-17:1', separate: true }]))
  // Die beantwortete Frage bleibt stehen und lässt sich ändern
  expect((within(drawer).getByLabelText('Das sind zwei Zahlungen') as HTMLInputElement).checked).toBe(true)
})

test('#1324: viele gleiche Zeilen sind eine Frage: Man trägt ein, wie viele davon zusätzliche Zahlungen sind', async () => {
  const line = { counterpartyName: 'Max Muster', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'Seite 2' }
  planReply = (d) => preview({ questions: (d as { type: string }[]).some((x) => x.type === 'line') ? [] : [{ type: 'line', key: 'k', bookingDate: '2025-06-17', amountCents: 85000, count: 12, ...line, other: { ...line, place: 'Seite 1' } }], ready: true, summary: { stored: 0, knownDays: 0, pending: 0, open: 12 } })
  renderPage()
  await chooseFile()
  const group = await screen.findByRole('group', { name: /17\.06\.2025: 12-mal 850,00\s€/ })
  const field = within(group).getByLabelText(/Wie viele davon sind zusätzliche Zahlungen/) as HTMLInputElement
  expect(field.value).toBe('')
  fireEvent.change(field, { target: { value: '13' } })
  expect(await within(group).findByText('Bitte eine ganze Zahl von 0 bis 12.')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(field, { target: { value: '5' } })
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'line', key: 'k', separate: true, extra: 5 }]))
  fireEvent.change(field, { target: { value: '0' } })
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'line', key: 'k', separate: false }]))
})

test('#1449: kennt Mietfuchs die Zahlung schon, fragt es, wie oft sie insgesamt auf dem Konto steht', async () => {
  const line = { counterpartyName: 'Max Muster', counterpartyIban: null, purpose: 'Miete', parts: 0, place: 'Auszug 1' }
  planReply = (d) => preview({ questions: (d as { type: string }[]).some((x) => x.type === 'line') ? [] : [{ type: 'line', key: 'k', bookingDate: '2025-06-03', amountCents: 85000, count: 2, counted: 1, ...line, other: { ...line, place: 'schon eingelesen aus „tag.xml“' }, also: [{ ...line, place: 'Auszug 2' }] }], ready: true, summary: { stored: 0, knownDays: 0, pending: 0, open: 2 } })
  renderPage()
  await chooseFile()
  const group = await screen.findByRole('group', { name: /03\.06\.2025: 850,00\s€/ })
  expect(within(group).getByText(/Mietfuchs hat diese Zahlung schon einmal, diese Datei mitgerechnet/)).toBeTruthy()
  expect(within(group).getByText('Auszug 2: Max Muster, Miete')).toBeTruthy()
  const field = within(group).getByLabelText(/Wie oft steht sie insgesamt auf Ihrem Konto/) as HTMLInputElement
  fireEvent.change(field, { target: { value: '0' } })
  expect(await within(group).findByText('Bitte eine ganze Zahl von 1 bis 3. Eine hat Mietfuchs schon, diese Datei mitgerechnet.')).toBeTruthy()
  fireEvent.change(field, { target: { value: '2' } })
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'line', key: 'k', separate: true, extra: 1 }]))
  fireEvent.change(field, { target: { value: '1' } })
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'line', key: 'k', separate: false }]))
})

test('#1324: Umsätze mit offener Frage stehen am Konto mit Tag und Betrag und dem Weg dorthin, nicht „lückenlos eingelesen“', async () => {
  accounts = [account({ coverage: { from: '2025-06-01', to: '2025-06-30' }, openLines: [
    { id: 'o1', bookingDate: '2025-06-17', amountCents: 85000, count: 2, fileName: 'juni.zip' },
    { id: 'o2', bookingDate: '2025-06-18', amountCents: null, count: 1, fileName: 'juni.zip' },
  ] })]
  renderPage()
  expect(await screen.findByText('3 Umsätze mit offener Frage')).toBeTruthy()
  expect(screen.queryByText(/Konto lückenlos eingelesen/)).toBeNull()
  expect(screen.getByText(/17\.06\.2025: 2-mal 850,00\s€/)).toBeTruthy()
  expect(screen.getByText('18.06.2025: ein Umsatz, der nicht zur Vermietung gehört')).toBeTruthy()
  expect(screen.getByText(/Lesen Sie „juni\.zip“ noch einmal ein/)).toBeTruthy()
})

test('Klicktest B2: „schon eingelesen“ steht einmal, ohne Fehlerrahmen', async () => {
  planReply = () => preview({ questions: [], ready: true, sentence: 'Dieser Auszug wurde am 13.11.2026 schon eingelesen.', summary: { stored: 0, knownDays: 0, pending: 0, alreadyImportedOn: '2026-11-13' }, findings: [{ level: 'warning', where: 'juni.xml, Auszug 2025-06', message: 'Dieser Auszug wurde am 13.11.2026 schon eingelesen.' }] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  await within(drawer).findByText('Dieser Auszug wurde am 13.11.2026 schon eingelesen.')
  expect(within(drawer).getAllByText(/schon eingelesen/).length).toBe(1)
  expect(drawer.textContent).not.toMatch(/::/)
})

test('Klicktest B3: ein teilweise zugeordneter Umsatz zeigt seine Zuordnung mit „Lösen …“', async () => {
  accounts = [account()]
  open = [tx('x1', 85000, { openCents: 35000, links: [{ id: 'l1', paymentId: 'p1', depositEntryId: null, created: true, cents: 50000, tenancyId: 't1' }] })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(within(table).getByText(/Schon zugeordnet: Zahlung über 500,00\s€ \(Erika Beispiel, EG \(Haus A\)\)/)).toBeTruthy()
  fireEvent.click(within(table).getByRole('button', { name: /^Lösen …/ }))
  await confirmDialog('Lösen, Zahlung behalten')
  await waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/bank/links/l1')).toBe(true))
})

test('Nachtrag 13.11.: ein Vorschlag des Servers belegt die Rückfrage vor und nennt den Grund am Feld', async () => {
  planReply = () => preview({ questions: [{ type: 'entry', key: '0:2025-06-02:1', bookingDate: '2025-06-02', amountCents: 85000, counterpartyName: 'Erika Beispiel',
    counterpartyIban: 'DE02120300000000202051', purpose: 'Miete Juni', suggestion: { tenancyId: 't1', reason: 'Name und Betrag passen zu Erika Beispiel.' } }] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  const kind = await within(drawer).findByLabelText(/Was ist der Eingang/) as HTMLSelectElement
  await waitFor(() => expect(kind.value).toBe('rent'))
  const tenancy = within(drawer).getByLabelText(/Mietverhältnis/) as HTMLSelectElement
  expect(tenancy.value).toBe('t1')
  expect(within(drawer).getByText('Vorschlag: Name und Betrag passen zu Erika Beispiel.')).toBeTruthy()
  // Durchsicht: Ein Vorschlag merkt kein Konto; das entscheidet nur der Vermieter selbst
  expect((within(drawer).getByLabelText('Dieses Konto als Zahler merken') as HTMLInputElement).checked).toBe(false)
  await waitFor(() => expect(posts('/api/bank/import/plan').length).toBeGreaterThanOrEqual(2))
  expect(JSON.parse((posts('/api/bank/import/plan').at(-1)?.body as Record<string, string>).decisions ?? '[]'))
    .toEqual([{ type: 'entry', key: '0:2025-06-02:1', as: 'rent', tenancyId: 't1' }])
  // Eine andere Wahl nimmt den Satz zum Vorschlag weg
  fireEvent.change(tenancy, { target: { value: 't2' } })
  expect(within(drawer).queryByText(/^Vorschlag:/)).toBeNull()
})

test('Nachtrag 13.11.: gemerkte Zahler stehen mit Mietverhältnis und lassen sich nach Rückfrage entfernen', async () => {
  accounts = [account()]
  payers = [{ id: 'p1', tenancyId: 't1', iban: 'DE02120300000000202051', name: 'Erika Beispiel' }]
  renderPage()
  const card = (await screen.findByRole('heading', { name: 'Gemerkte Zahler' })).closest('section') as HTMLElement
  expect(within(card).getByText(/Erika Beispiel, EG \(Haus A\)/)).toBeTruthy()
  expect(within(card).getByText(/DE02120300000000202051/)).toBeTruthy()
  fireEvent.click(within(card).getByRole('button', { name: /^Löschen …/ }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/fragt das Einlesen wieder nach/)
  payers = []
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(posts('/api/bank/payers/p1').map((p) => p.method)).toEqual(['DELETE']))
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Gemerkte Zahler' })).toBeNull())
  // Neunte Durchsicht (#991): Die Mitteilung sagt das Verb des Knopfs
  expect(await screen.findByText('Gemerkten Zahler gelöscht.')).toBeTruthy()
})

test('#644: auch bei „Kaution“ lässt sich das Konto als Zahler merken, ab Werk an', async () => {
  planReply = () => preview({ questions: [{ type: 'entry', key: '0:2025-06-02:1', bookingDate: '2025-06-02', amountCents: 160000, counterpartyName: 'Neues Konto', counterpartyIban: 'DE75512108001245126199', purpose: 'Kaution' }] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/Was ist der Eingang/), { target: { value: 'deposit' } })
  fireEvent.change(within(drawer).getByLabelText(/Mietverhältnis/), { target: { value: 't1' } })
  expect((within(drawer).getByLabelText('Dieses Konto als Zahler merken') as HTMLInputElement).checked).toBe(true)
  await waitFor(() => expect(JSON.parse((posts('/api/bank/import/plan').at(-1)?.body as Record<string, string>).decisions ?? '[]'))
    .toEqual([{ type: 'entry', key: '0:2025-06-02:1', as: 'deposit', tenancyId: 't1', rememberPayer: true }]))
})

test('#644: ein beiseitegelegter Umsatz mit Teilzuordnung zeigt unter „Erledigte Umsätze“ auch seine Zuordnung', async () => {
  accounts = [account()]
  done = [tx('d1', 100000, { setAside: 'other', openCents: 0, suggestion: null,
    links: [{ id: 'l1', tenancyId: 't1', paymentId: 'p1', depositEntryId: null, cents: 85000, created: true }] })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Erledigte Umsätze zeigen' }))
  const table = await screen.findByRole('table', { name: 'Erledigte Umsätze' })
  expect(within(table).getByRole('button', { name: /Zurückholen/ })).toBeTruthy()
  expect(within(table).getByText('Zahlung über 850,00 €')).toBeTruthy()
  expect(within(table).getByRole('button', { name: /Lösen …/ })).toBeTruthy()
})

test('Klicktest 13.11.: die Ampel ist farbig gekennzeichnet und behält ihr Wort', async () => {
  accounts = [account()]
  open = [tx('x1', 85000), tx('x2', 30000, { suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow', reason: 'Betrag weicht vom Soll ab (850,00 €)' } }), tx('x3', 1000, { suggestion: null })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(within(table).getByText('grün').className).toBe('badge green')
  expect(within(table).getByText('gelb').className).toBe('badge amber')
  expect(within(table).getByText('ohne Vorschlag').className).toBe('badge gray')
})

test('Nachtrag 13.11.: „Ja, ein Konto nur für die Vermietung“ schickt die Bestätigung mit und nennt vorher, was sie bedeutet', async () => {
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  expect(within(drawer).getByText(/speichert jeden Umsatz einzeln, auch einen privaten/)).toBeTruthy()
  fireEvent.click(within(drawer).getByLabelText('Ja, ein Konto nur für die Vermietung'))
  await waitFor(() => expect(JSON.parse((posts('/api/bank/import/plan').at(-1)?.body as Record<string, string>).decisions ?? '[]'))
    .toEqual([{ type: 'account', iban: OWN, accept: true, rental: true }]))
})

test('Nachtrag 13.11.: „Alle übrigen als privat“ beantwortet jede offene Rückfrage mit „privat“ und lässt Antworten stehen', async () => {
  const q = (key: string, amountCents: number) => ({ type: 'entry' as const, key, bookingDate: '2025-06-02', amountCents, counterpartyName: `Zahler ${key}`, counterpartyIban: `DE7551210800124512619${key}`, purpose: '' })
  planReply = () => preview({ questions: [q('1', 1000), q('2', 2000), q('3', 3000)] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  const kinds = within(drawer).getAllByLabelText(/Was ist der Eingang/) as HTMLSelectElement[]
  fireEvent.change(kinds[0] as HTMLSelectElement, { target: { value: 'rent' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Alle übrigen als privat (2)' }))
  expect(kinds.map((k) => k.value)).toEqual(['rent', 'private', 'private'])
  expect(within(drawer).queryByRole('button', { name: /Alle übrigen als privat/ })).toBeNull()
})

test('Nachtrag 13.11.: „Alle Ausgänge ohne Vorschlag beiseitelegen“ fragt einmal und legt genau die Ausgänge ohne Vorschlag als „Sonstiges“ beiseite', async () => {
  accounts = [account()]
  // Durchsicht: Ein Eingang ohne Vorschlag (etwa die erste Miete eines neuen Zahlers) bleibt offen
  open = [tx('x1', 85000), tx('x2', -18500, { suggestion: null, counterpartyName: 'Stadtwerke' }), tx('x3', -31240, { suggestion: null, counterpartyName: 'Stadtkasse' }),
    tx('x4', 84000, { suggestion: null, counterpartyName: 'Jobcenter' })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: 'Alle Ausgänge ohne Vorschlag beiseitelegen (2) …' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog.textContent).toMatch(/2 Ausgänge ohne Vorschlag/)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Beiseitelegen' }))
  await waitFor(() => expect(posts('/api/bank/links/plan').length).toBe(1))
  expect((posts('/api/bank/links/plan')[0]?.body as { decisions: unknown }).decisions).toEqual([
    { transactionId: 'x2', setAside: 'other' }, { transactionId: 'x3', setAside: 'other' },
  ])
})

test('#769: ohne Vorschlag steht der Grund, die IBAN auch neben dem Namen, und bei mehreren Mietverhältnissen stehen diese oben', async () => {
  accounts = [account()]
  open = [
    tx('u1', 85000, { suggestion: null, noSuggestion: { reason: 'unknownIban' } }),
    tx('u2', 1000, { suggestion: null, counterpartyName: null, counterpartyIban: null, noSuggestion: { reason: 'noIban' } }),
    tx('u3', 9500, { suggestion: null, noSuggestion: { reason: 'ambiguous', tenancyIds: ['t2'] } }),
  ]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(within(table).getAllByText('ohne Vorschlag')).toHaveLength(3)
  expect(within(table).getByText(/^Diese IBAN steht bei keinem Mietverhältnis\./)).toBeTruthy()
  expect(within(table).getByText('Der Umsatz nennt keine IBAN. Bitte wählen Sie das Mietverhältnis.')).toBeTruthy()
  expect(within(table).getByText(/^Diese IBAN steht bei mehreren Mietverhältnissen: Max Muster, OG \(Haus A\)\./)).toBeTruthy()
  // Die IBAN steht in Vierergruppen unter dem Namen.
  expect([...table.querySelectorAll('[data-iban]')].map((e) => e.textContent)).toEqual(['DE02 1203 0000 0000 2020 51', 'DE02 1203 0000 0000 2020 51'])
  // Die Felder stehen in der Zeile unter dem Umsatz.
  const row = table.querySelector('tr[data-transaction="u3"] + tr') as HTMLElement
  const group = within(row).getByRole('group', { name: 'Mit dieser IBAN' })
  expect(within(group).getAllByRole('option').map((o) => o.textContent)).toEqual(['Max Muster, OG (Haus A)'])
})

// #769: Sackgasse beim Einlesen. Ein Eingang ist auch ohne Mietverhältnis als Miete einzulesen; er steht danach unter
// „Offene Umsätze“.
const entryQuestion = { type: 'entry' as const, key: '0:2025-06-02:1', bookingDate: '2025-06-02', amountCents: 50000, counterpartyName: 'Neues Konto', counterpartyIban: 'DE75512108001245126199', purpose: 'Miete Juni' }
const lastDecisions = () => JSON.parse((posts('/api/bank/import/plan').at(-1)?.body as Record<string, string>).decisions ?? '[]')

test('#769: „Mieteingang“ ohne Mietverhältnis: erster Eintrag „später zuordnen“, kein Pflichtfeld, der Satz sagt, wo es weitergeht', async () => {
  planReply = () => preview({ questions: [entryQuestion] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/Was ist der Eingang/), { target: { value: 'rent' } })
  const tenancy = within(drawer).getByLabelText(/Mietverhältnis/) as HTMLSelectElement
  expect([...tenancy.options].map((o) => o.text)).toEqual(['später zuordnen', 'Erika Beispiel, EG (Haus A)', 'Max Muster, OG (Haus A)'])
  expect(tenancy.value).toBe('')
  expect(within(drawer).getByText('Der Eingang steht danach unter „Offene Umsätze“ und wird dort zugeordnet.')).toBeTruthy()
  expect((within(drawer).getByLabelText('Dieses Konto als Zahler merken') as HTMLInputElement).checked).toBe(false)
  await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'entry', key: entryQuestion.key, as: 'rent' }]))
  expect(within(drawer).queryByText(/Bitte wählen Sie das Mietverhältnis/)).toBeNull()
  // Mit Haken braucht es das Mietverhältnis.
  fireEvent.click(within(drawer).getByLabelText('Dieses Konto als Zahler merken'))
  expect(await within(drawer).findByText(/Zum Merken des Kontos wählen Sie bitte das Mietverhältnis/)).toBeTruthy()
})

test('#769: ohne jedes Mietverhältnis sagt das Fenster das, statt eine leere Pflichtauswahl zu zeigen', async () => {
  const saved = tenancies.splice(0)
  try {
    planReply = () => preview({ questions: [entryQuestion] })
    renderPage()
    await chooseFile()
    const drawer = await screen.findByRole('dialog')
    fireEvent.change(within(drawer).getByLabelText(/Was ist der Eingang/), { target: { value: 'rent' } })
    expect(within(drawer).getByText('Noch kein Mietverhältnis angelegt; der Eingang steht danach unter „Offene Umsätze“.')).toBeTruthy()
    expect(within(drawer).queryByLabelText(/Mietverhältnis/)).toBeNull()
    expect(within(drawer).queryByLabelText('Dieses Konto als Zahler merken')).toBeNull()
    await waitFor(() => expect(lastDecisions()).toEqual([{ type: 'entry', key: entryQuestion.key, as: 'rent' }]))
  } finally {
    tenancies.push(...saved)
  }
})

test('#769: der Haken „als Zahler merken“, den die Wahl eines Mietverhältnisses gesetzt hat, fällt mit „später zuordnen“ weg; ein von Hand gesetzter bleibt', async () => {
  planReply = () => preview({ questions: [entryQuestion] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/Was ist der Eingang/), { target: { value: 'rent' } })
  const tenancy = within(drawer).getByLabelText(/Mietverhältnis/) as HTMLSelectElement
  const remember = within(drawer).getByLabelText('Dieses Konto als Zahler merken') as HTMLInputElement
  fireEvent.change(tenancy, { target: { value: 't1' } })
  expect(remember.checked).toBe(true)
  fireEvent.change(tenancy, { target: { value: '' } })
  expect(remember.checked).toBe(false)
  expect(within(drawer).queryByText(/Zum Merken des Kontos/)).toBeNull()
  // Von Hand gesetzt: bleibt und meldet, bis ein Mietverhältnis gewählt ist.
  fireEvent.click(remember)
  expect(remember.checked).toBe(true)
  expect(await within(drawer).findByText(/Zum Merken des Kontos/)).toBeTruthy()
  fireEvent.change(tenancy, { target: { value: 't1' } })
  fireEvent.change(tenancy, { target: { value: '' } })
  expect(remember.checked).toBe(true)
})

// Wie jede Liste (Rückmeldung zu #991): „✎ Bearbeiten“ öffnet „Konto bearbeiten“, darin Bezeichnung und „Löschen …“
const editAccount = async (label = 'Konto 3000') => {
  fireEvent.click(await screen.findByRole('button', { name: `✎ Bearbeiten: ${label}` }))
  return screen.findByRole('dialog', { name: 'Konto bearbeiten' })
}

test('Konten: Bezeichnung im Fenster „Konto bearbeiten“, gesendet wird die Bezeichnung (#764)', async () => {
  accounts = [account()]
  renderPage()
  expect(screen.queryByRole('button', { name: /^Umbenennen|^Konto entfernen/ })).toBeNull()
  const dialog = await editAccount()
  const field = within(dialog).getByLabelText(/^Bezeichnung/) as HTMLInputElement
  expect(field.value).toBe('Konto 3000')
  fireEvent.change(field, { target: { value: '  Mietkonto Haus A ' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.find((s) => s.method === 'PUT' && s.url === '/api/bank/accounts/a1')?.body).toEqual({ label: 'Mietkonto Haus A' }))
})

test('Konten: „Löschen …“ ist gesperrt, solange Importe daran hängen, und nennt den Grund im Fenster', async () => {
  accounts = [account()]
  renderPage()
  const dialog = await editAccount()
  const button = within(dialog).getByRole('button', { name: 'Löschen …' }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  expect(within(dialog).getByText(/Nehmen Sie zuerst alle Importe mit „Zurücknehmen …“ zurück/)).toBeTruthy()
  expect(button.getAttribute('aria-describedby')).toBeTruthy()
})

test('Konten: ohne Import fragt „Löschen …“ im Fenster und löscht das Konto', async () => {
  accounts = [account({ imports: [], coverage: null })]
  renderPage()
  fireEvent.click(within(await editAccount()).getByRole('button', { name: 'Löschen …' }))
  const dialog = await screen.findByRole('alertdialog', { name: 'Konto „Konto 3000“ löschen?' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'DELETE' && s.url === '/api/bank/accounts/a1')).toBe(true))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Konto bearbeiten' })).toBeNull())
})

test('Konten: gibt es weitere Konten, nennt die Rückfrage die Folge für Umbuchungen (#764)', async () => {
  accounts = [account({ imports: [], coverage: null }), account({ id: 'a2', iban: 'DE02120300000000202051', label: 'Zweitkonto', imports: [], coverage: null })]
  renderPage()
  fireEvent.click(within(await editAccount()).getByRole('button', { name: 'Löschen …' }))
  expect((await screen.findByRole('alertdialog')).textContent).toMatch(/Umbuchungen von diesem Konto auf Ihre anderen Konten erscheinen danach dort als Eingang unbekannter Herkunft/)
})

test('Konten: das einzige Konto nennt keine Folge für Umbuchungen', async () => {
  accounts = [account({ imports: [], coverage: null })]
  renderPage()
  fireEvent.click(within(await editAccount()).getByRole('button', { name: 'Löschen …' }))
  expect((await screen.findByRole('alertdialog')).textContent).not.toMatch(/Umbuchungen/)
})

test('#769: grün über den Betrag zählt bei „Alle grünen übernehmen“, die Sammelüberweisung nicht; sie steht mit beiden Mietverhältnissen vorbelegt da', async () => {
  accounts = [account()]
  const byAmountReason = 'IBAN bekannt, Betrag wie Monatsmiete; die IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis'
  open = [
    tx('x1', 5950, { suggestion: { tenancyId: 't2', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: byAmountReason } }),
    tx('x2', 90950, { suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow', reason: 'Betrag wie die Monatsmieten dieser Mietverhältnisse zusammen. Bitte prüfen Sie.',
      parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }, { tenancyId: 't2', amountCents: 5950, target: { type: 'newPayment', kind: 'rent' } }] } }),
  ]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  expect(within(table).getByText(byAmountReason)).toBeTruthy()
  expect(within(table).getByText('Betrag wie die Monatsmieten von Erika Beispiel, EG (Haus A) und Max Muster, OG (Haus A) zusammen. Bitte prüfen Sie.')).toBeTruthy()
  const row = table.querySelector('tr[data-transaction="x2"] + tr') as HTMLElement
  const selects = within(row).getAllByLabelText('Mietverhältnis') as HTMLSelectElement[]
  expect(selects.map((sel) => [sel.value, sel.selectedOptions[0]?.text])).toEqual([['t1', 'Erika Beispiel, EG (Haus A)'], ['t2', 'Max Muster, OG (Haus A)']])
  fireEvent.click(screen.getByRole('button', { name: 'Alle grünen übernehmen (1)' }))
  const dialog = await confirmDialog('Alle grünen übernehmen')
  expect(dialog.textContent).toMatch(/1 Umsatz über 59,50\s€/)
  await waitFor(() => expect(posts('/api/bank/links').length).toBe(1))
  expect(posts('/api/bank/links')[0]?.body).toEqual({ decisions: [{ transactionId: 'x1', parts: [{ tenancyId: 't2', amountCents: 5950, target: { type: 'newPayment', kind: 'rent' } }] }], token: 'link-1' })
})

test('#769 Durchsicht K1/K2: jeder Teil einer Aufteilung steht für sich; nach einer Änderung gilt der Grund des Vorschlags nicht mehr', async () => {
  accounts = [account()]
  const reason = 'Betrag wie die Monatsmieten von Erika Beispiel, EG (Haus A) und Max Muster, OG (Haus A) zusammen. Bitte prüfen Sie.'
  open = [tx('x2', 90950, { suggestion: { tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow', reason: 'Betrag wie die Monatsmieten dieser Mietverhältnisse zusammen. Bitte prüfen Sie.',
    parts: [{ tenancyId: 't1', amountCents: 85000, target: { type: 'newPayment', kind: 'rent' } }, { tenancyId: 't2', amountCents: 5950, target: { type: 'newPayment', kind: 'rent' } }] } })]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  const row = table.querySelector('tr[data-transaction="x2"]') as HTMLElement
  const ampel = row.querySelector('td[data-label="Ampel"]') as HTMLElement
  expect(within(ampel).getByText(reason)).toBeTruthy()
  // K1: je Teil eine Gruppe mit eigenem „Teil entfernen“.
  const groups = within(row.nextElementSibling as HTMLElement).getAllByRole('group', { name: /^Teil \d$/ })
  expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Teil 1', 'Teil 2'])
  expect(groups.map((g) => within(g).getAllByRole('button', { name: 'Teil entfernen' }).length)).toEqual([1, 1])
  // K2: Teil entfernt, der Satz des Vorschlags gilt nicht mehr.
  fireEvent.click(within(groups[1] as HTMLElement).getByRole('button', { name: 'Teil entfernen' }))
  expect(within(ampel).queryByText(reason)).toBeNull()
  expect(ampel.textContent).toContain('geändert')
  expect(ampel.textContent).toContain(`Der Vorschlag war: ${reason}`)
})

test('#791: „+ weiterer Teil“ bei vollem ersten Teil; nach dem Kürzen trägt der zweite den Rest', async () => {
  accounts = [account()]
  open = [tx('x1', 85000)]
  renderPage()
  const table = await screen.findByRole('table', { name: 'Offene Umsätze' })
  const row = table.querySelector('tr[data-transaction="x1"] + tr') as HTMLElement
  fireEvent.click(within(row).getByRole('button', { name: '+ weiterer Teil' }))
  fireEvent.change(within(row).getByLabelText('Betrag Teil 1'), { target: { value: '600,00' } })
  expect((within(row).getByLabelText('Betrag Teil 2') as HTMLInputElement).value).toBe('250,00')
  expect(within(row).queryByText(/bleibt offen/)).toBeNull()
})

test('Erledigte Umsätze gelten für alle Objekte: das Blatt nennt nicht das gewählte; Beiseitegelegtes nennt seinen Grund (#1140)', async () => {
  accounts = [account()]
  done = [tx('d1', 80000, { openCents: 0, setAside: 'notRental', links: [] }), tx('d2', 70000, { bookingDate: '2025-07-02', openCents: 0, links: [{ id: 'l1', tenancyId: 't2', paymentId: 'p1', depositEntryId: null, cents: 70000, created: true }] })]
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.split('?')[0] === '/api/properties'
    ? json([{ id: 'a', name: 'Haus Nord', kind: 'mfh', address: '' }, { id: 'b', name: 'Haus Süd', kind: 'mfh', address: '' }]) : inner(url, init)))
  render(<UIProvider><PropertyProvider><Kontoauszug /></PropertyProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Erledigte Umsätze zeigen' }))
  const table = await screen.findByRole('table', { name: 'Erledigte Umsätze' })
  expect(within(table).getByText('beiseitegelegt (gehört nicht zur Vermietung)')).toBeTruthy()
  // Neueste zuerst, wie die Gruppen nach Monat
  expect([...table.querySelectorAll('td[data-label="Datum"]')].map((c) => c.textContent)).toEqual(['02.07.2025', '02.06.2025'])
  fireEvent.click(screen.getByRole('button', { name: 'Liste drucken' }))
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(sheet.textContent).toContain('ObjektAlle Objekte')
  expect(sheet.textContent).not.toContain('Haus Nord')
})

// #1169, S4: Endete das Mietverhältnis vor dem Übergang, fragt die Seite vor dem Buchen einer Übergabe nach
test('Kaution an den Erwerber nach einem Mietende vor dem Übergang: Rückfrage vor dem Buchen', async () => {
  accounts = [account()]
  moreTenancies = [SOLD_TENANCY]
  open = [tx('x1', -85000, { suggestion: { tenancyId: 't3', target: { type: 'deposit', kind: 'handedOver' }, light: 'yellow', reason: '' } })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /^Buchen/ }))
  expect((await screen.findByRole('alertdialog')).textContent).toContain('Das Mietverhältnis endete vor dem Übergang.')
  await confirmDialog('Abbrechen')
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(posts('/api/bank/links/plan')).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: /^Buchen/ }))
  await confirmDialog('Übergabe buchen')
  await waitFor(() => expect(posts('/api/bank/links')).toHaveLength(1))
})

test('Kaution an den Erwerber: bei mehreren Rückfragen steht der Mieter davor, bei einer nicht', async () => {
  accounts = [account()]
  moreTenancies = [SOLD_TENANCY, { ...SOLD_TENANCY, id: 't4', label: 'Rita Rest, EG (Haus B)' }]
  open = [tx('x1', -85000, { suggestion: { tenancyId: 't3', target: { type: 'deposit', kind: 'handedOver' }, light: 'yellow', reason: '' } })]
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /^Buchen/ }))
  expect((await screen.findByRole('alertdialog')).textContent).not.toContain('Paul Probe')
  await confirmDialog('Abbrechen')
  fireEvent.click(screen.getByRole('button', { name: '+ weiterer Teil' }))
  const last = (label: string) => screen.getAllByLabelText(label).at(-1) ?? assert.fail(label)
  fireEvent.change(last('Mietverhältnis'), { target: { value: 't4' } })
  fireEvent.change(last('Art'), { target: { value: 'depositHandedOver' } })
  fireEvent.change(screen.getByLabelText('Betrag Teil 1'), { target: { value: '500,00' } })
  fireEvent.change(screen.getByLabelText('Betrag Teil 2'), { target: { value: '350,00' } })
  fireEvent.click(screen.getByRole('button', { name: /^Buchen/ }))
  const asked = (await screen.findByRole('alertdialog')).textContent
  expect(asked).toContain('Paul Probe, DG (Haus B): Das Mietverhältnis endete')
  expect(asked).toContain('Rita Rest, EG (Haus B): Das Mietverhältnis endete')
})

const doubled = { importId: 'i1', fileName: 'auszuege.zip', fromDate: '2025-06-01', toDate: '2025-06-30', certain: true, booked: 0, transactions: [{ id: 'd1', ids: ['d1', 'd2'], bookingDate: '2025-06-03', amountCents: 85000, counterpartyName: 'Erika Beispiel', purpose: 'Miete Juni', times: 2 }] }

test('#1324 doppelt gespeicherte Umsätze: Hinweis am Konto mit Umsatz und Weg; löschen tut er nichts', async () => {
  accounts = [account({ duplicates: [doubled] })]
  renderPage()
  const box = (await screen.findByText('Umsatz mehrfach gespeichert')).closest('.notice-item')
  assert(box instanceof HTMLElement)
  expect(within(box).getByText(/^03\.06\.2025: 850,00\s€, Erika Beispiel, Miete Juni \(2-mal gespeichert\)$/)).toBeTruthy()
  expect(within(box).getByText(/Bitte nehmen Sie den Import „01\.06\.2025 bis 30\.06\.2025, auszuege\.zip“ unten mit „Zurücknehmen …“ zurück und lesen Sie die Datei neu ein/)).toBeTruthy()
  expect(sent.filter((x) => x.method !== 'GET')).toEqual([])
})

test('#1324 schon gebucht: der Weg nennt das Lösen; ohne Beweis ist es eine Frage', async () => {
  accounts = [account({ duplicates: [{ ...doubled, certain: false, booked: 2 }] })]
  renderPage()
  const box = (await screen.findByText('Steht dieser Umsatz zu oft da?')).closest('.notice-item')
  assert(box instanceof HTMLElement)
  expect(within(box).getByText(/Sind es dort wirklich mehrere gleiche Umsätze, müssen Sie nichts tun/)).toBeTruthy()
  expect(within(box).getByText(/Steht dort nur einer: Bitte öffnen Sie .*„Lösen und Zahlung löschen“.*„Beiseitelegen“/)).toBeTruthy()
})

// ---------- CSV-Datei der Bank (#1018) ----------
const csvReply = (_: unknown, t: BankTableDecisions): BankImportPreview => {
  const target = (i: number, own: BankTablePreview['columns'][number]['target']) => (t.columns ? t.columns[i] ?? null : own)
  const later = t.values?.['complete:2025-06-03'] ?? ''
  const table: BankTablePreview = {
    header: true, headerLine: null, notices: [], problem: null,
    columns: [{ name: 'Buchungstag', sample: '03.06.2025', target: target(0, 'bookingDate') }, { name: 'Text', sample: 'Miete', target: target(1, null) }, { name: 'Betrag', sample: '850,00', target: target(2, 'amount') }],
    questions: [{ id: 'complete:2025-06-03', label: 'Haben Sie die Datei erst nach dem 03.06.2025 heruntergeladen?', hint: null, options: [{ value: 'yes', label: 'Ja' }, { value: 'no', label: 'Nein' }], answer: later, problem: null }],
    sample: [{ line: 2, bookingDate: '2025-06-03', amountCents: 85000, party: 'Erika Beispiel', purpose: 'Miete' }],
    sums: { count: 1, from: '2025-06-03', to: '2025-06-03', credits: 1, creditCents: 85000, debits: 0, debitCents: 0 },
  }
  return later === '' ? preview({ questions: [], token: '', summary: { stored: 0, knownDays: 0, pending: 0 }, sentence: '', table }) : preview({ questions: [], ready: true, token: 'marke-3', table })
}
const chooseCsv = async () => {
  fireEvent.change(await screen.findByLabelText('Datei mit Kontoauszügen', { selector: 'input' }), { target: { files: [new File(['x'], 'umsaetze.csv')] } })
  return screen.findByRole('dialog')
}
test('#1018 CSV: Spalten, erste Umsätze und Rückfrage zur Datei; die Zuordnung gilt beim nächsten Mal', async () => {
  localStorage.removeItem(BANK_COLUMNS_KEY)
  planReply = csvReply
  renderPage()
  const drawer = await chooseCsv()
  expect(await within(drawer).findByText(/^1 gebuchter Umsatz vom 03\.06\.2025 bis 03\.06\.2025: 1 Eingang über/)).toBeTruthy()
  // Ohne Antwort zur Datei kein Satz mit 0 Umsätzen und kein Einlesen
  expect(within(drawer).queryByText(/0 Umsätze/)).toBeNull()
  const button = within(drawer).getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  // #1524: Der Fuß nennt die Fragen zur Datei, nicht „nichts einzulesen“
  expect(within(drawer).getByText('Bitte beantworten Sie zuerst die Rückfragen zur Datei.')).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Text/), { target: { value: 'purpose' } })
  fireEvent.change(within(drawer).getByLabelText(/^Haben Sie die Datei/), { target: { value: 'yes' } })
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const last = posts('/api/bank/import')[0]?.body as Record<string, string>
  expect(JSON.parse(last.table ?? '')).toEqual({ values: { 'complete:2025-06-03': 'yes' }, columns: ['bookingDate', 'purpose', 'amount'], answers: {} })
  expect(last.token).toBe('marke-3')
  // Gemerkt sind Spaltennamen und Ziele, kein Umsatz
  expect(localStorage.getItem(BANK_COLUMNS_KEY)).toBe('[{"names":["Buchungstag","Text","Betrag"],"columns":["bookingDate","purpose","amount"]}]')
  const again = await chooseCsv()
  expect(await within(again).findByText('Die Spalten sind zugeordnet wie beim letzten Einlesen einer solchen Datei.')).toBeTruthy()
  expect((within(again).getByLabelText(/^Text/) as HTMLSelectElement).value).toBe('purpose')
  localStorage.removeItem(BANK_COLUMNS_KEY)
})

test('#1524: die Frage zum Konto ist Pflicht und am Fuß genannt; eingetragene Vorschläge und „später zuordnen“ stehen da', async () => {
  const entry = (key: string, more = {}) => ({ type: 'entry' as const, key, bookingDate: '2025-06-02', amountCents: 85000, counterpartyName: 'Erika Beispiel', counterpartyIban: null, purpose: 'Miete', ...more })
  planReply = () => preview({ questions: [entry('1', { suggestion: { tenancyId: 't1', reason: 'Name und Betrag passen zu Erika Beispiel.' } }), { type: 'account', iban: OWN, otherId: null }] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  expect(await within(drawer).findByText(/^Einen Eingang hat Mietfuchs schon beantwortet\./)).toBeTruthy()
  expect(await within(drawer).findByText(`Bitte wählen Sie noch unter „Konto“, ob ${formatIban(OWN)} Ihr Konto für Mieteingänge ist.`)).toBeTruthy()
  const group = within(drawer).getByRole('group', { name: 'Konto' })
  const mixed = within(group).getByLabelText<HTMLInputElement>('Ja, mein Konto für Mieteingänge')
  expect(mixed.required).toBe(true)
  expect(document.getElementById(mixed.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/auch private Umsätze/)
  expect(document.getElementById(within(group).getByLabelText('Ja, ein Konto nur für die Vermietung').getAttribute('aria-describedby') ?? '')?.textContent).toMatch(/nichts Privates.*jeden Umsatz einzeln, auch einen privaten/)
})

test('#1524: Solange ein Eingang offen ist, steht der Weg über „später zuordnen“ da', async () => {
  const entry = { type: 'entry' as const, key: '1', bookingDate: '2025-06-02', amountCents: 85000, counterpartyName: 'Erika Beispiel', counterpartyIban: null, purpose: 'Miete' }
  planReply = () => preview({ questions: [entry] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  expect(await within(drawer).findByText(LATER_ENTRY_HINT)).toBeTruthy()
  expect(within(drawer).getByText('Bitte sagen Sie noch, was der Eingang vom 02.06.2025 ist.')).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Was ist der Eingang/), { target: { value: 'private' } })
  await waitFor(() => expect(within(drawer).queryByText(LATER_ENTRY_HINT)).toBeNull())
})

test('#1559: Solange ein Eingang offen ist, nennt die Rückfrage den Weg für die Gutschrift eines Versorgers, auch ohne Mietverhältnis', async () => {
  const entry = { type: 'entry' as const, key: '1', bookingDate: '2025-06-02', amountCents: 12000, counterpartyName: 'Stadtwerke Musterstadt', counterpartyIban: null, purpose: 'Gutschrift Jahresabrechnung Wasser' }
  planReply = () => preview({ questions: [entry] })
  renderPage()
  await chooseFile()
  const drawer = await screen.findByRole('dialog')
  expect(REFUND_ENTRY_HINT).toBe('Eine Erstattung oder Gutschrift, etwa der Stadtwerke oder einer Versicherung, ist kein Mieteingang: Wählen Sie „privat“ und erfassen Sie sie auf der Seite Kosten als Kostenposition mit Minus, damit sie die Abrechnung mindert.')
  expect(await within(drawer).findByText(REFUND_ENTRY_HINT)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Was ist der Eingang/), { target: { value: 'private' } })
  await waitFor(() => expect(within(drawer).queryByText(REFUND_ENTRY_HINT)).toBeNull())
})
