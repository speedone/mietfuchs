// @vitest-environment jsdom
// Monate als bezahlt erfassen (#608): Ein Klick auf einen Monat öffnet die Zahlung für diesen Monat, vorbelegt mit Rest,
// Fälligkeitstag und Monat; „Monate als bezahlt erfassen …“ öffnet ein Seitenfenster mit Vorschau des Servers und legt
// mit dessen Marke an. Gesperrt ohne Mietverhältnisse im Jahr.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { MarkPaidPlan, Payment, RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { fmtEuro } from '../api'
import Mietkonto from './Mietkonto'
import { JUMP_HIGHLIGHT_MS } from '../components/ReceiptParts'

// Ein abgelaufenes Jahr: Vorgabe „Bis Monat“ ist Dezember, kein Fälligkeitstag liegt nach heute.
const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }]
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [], start: `${YEAR}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR}-01`, monthlyCents: 80000 }],
})
const TENANCIES = [tenancy('t1', 'u1', 'Albers'), tenancy('t2', 'u2', 'Brandt')]
const mm = (m: number): string => String(m).padStart(2, '0')
const month = (m: number, paidCents: number): RentMonth => ({
  month: m, baseRentCents: 80000, prepaymentCents: 0, flatRateCents: 0, sollCents: 80000, paidCents,
  status: paidCents >= 80000 ? 'paid' : paidCents > 0 ? 'partial' : 'open', openPrepaymentCents: 0, openRentCents: 80000 - paidCents,
  dueOn: `${YEAR}-${mm(m)}-0${m === 3 ? 5 : 3}`,
})
const row = (tenancyId: string, tenantName: string, unitName: string, paid: (m: number) => number): RentLedgerRow => ({
  tenancyId, tenantName, unitName, months: Array.from({ length: 12 }, (_, i) => month(i + 1, paid(i + 1))), dueRule: { rule: 'startWorkday', agreed: false },
  sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: 0, settlementYearCents: 0,
  balanceCents: 0, dueSollCents: 960000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
})
const ledgerOf = (rows: RentLedgerRow[]): RentLedger => ({
  year: YEAR, asOf: `${YEAR + 1}-01-15`, rows, carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
})
// Albers hat bis Februar gezahlt, im März 300 €; Brandt alles.
const LEDGER = ledgerOf([row('t1', 'Albers', 'EG', (m) => (m <= 2 ? 80000 : m === 3 ? 30000 : 0)), row('t2', 'Brandt', 'OG', () => 80000)])
const planFor = (ids: string[], through: string, over: Partial<MarkPaidPlan> = {}): MarkPaidPlan => {
  const payments = ids.includes('t1') ? [
    { tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: `${YEAR}-03`, date: `${YEAR}-03-05`, amountCents: 50000 },
    { tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: `${YEAR}-04`, date: `${YEAR}-04-03`, amountCents: 80000 },
  ].filter((p) => p.month <= through) : []
  return { payments, totalCents: payments.reduce((a, p) => a + p.amountCents, 0), unresolved: [], othersAffected: [], paidLater: [], token: `marke-${ids.join('+')}-${through}`, ...over }
}

let sent: { url: string; method: string; body: unknown }[]
let ledger: RentLedger
let planReply: (body: { tenancyIds: string[], through: string, includePaidLater?: true }) => MarkPaidPlan | Promise<MarkPaidPlan>
let createReply: () => Response
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  sent = []
  ledger = LEDGER
  planReply = (b) => planFor(b.tenancyIds, b.through)
  createReply = () => json({ ok: true, count: 2, payments: [] })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = url.split('?')[0] ?? url
    if (method !== 'GET') {
      const body: unknown = JSON.parse(String(init?.body ?? 'null'))
      sent.push({ url: path, method, body })
      if (path === `/api/rentledger/${YEAR}/mark-paid/plan`) return json(await planReply(body as { tenancyIds: string[], through: string, includePaidLater?: true }))
      if (path === `/api/rentledger/${YEAR}/mark-paid`) return createReply()
      return json({ id: 'neu' })
    }
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, state: 'NW' }],
      '/api/tenancies': TENANCIES,
      '/api/payments': [] satisfies Payment[],
      '/api/units': UNITS,
    }
    return json(path.startsWith('/api/rentledger/') ? ledger : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? [])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
const openButton = async (): Promise<HTMLButtonElement> => {
  const b = await screen.findByRole('button', { name: /^Monate als bezahlt erfassen …/ })
  if (!(b instanceof HTMLButtonElement)) return expect.fail('kein Knopf')
  return b
}
const drawer = async (): Promise<HTMLElement> => screen.findByRole('dialog', { name: 'Monate als bezahlt erfassen' })
const plans = () => sent.filter((s) => s.url.endsWith('/mark-paid/plan'))

test('Klick auf einen Monat: Zahlung für diesen Monat, vorbelegt mit Rest, Fälligkeitstag und Monat', async () => {
  shell()
  const albers = (await screen.findByText(/^Albers/)).closest('section') ?? document.body
  fireEvent.click(within(albers).getByRole('button', { name: /^Mär/ }))
  const form = await screen.findByRole('dialog', { name: 'Zahlung anlegen' })
  expect((within(form).getByLabelText(/^Datum/) as HTMLInputElement).value).toBe(`${YEAR}-03-05`)
  expect((within(form).getByLabelText(/^Betrag/) as HTMLInputElement).value).toBe('500,00')
  fireEvent.click(within(form).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent.some((s) => s.url === '/api/payments')).toBe(true))
  expect(sent.find((s) => s.url === '/api/payments')?.body).toMatchObject({ tenancyId: 't1', date: `${YEAR}-03-05`, amountCents: 50000, kind: 'rent', designatedMonth: `${YEAR}-03` })
})

test('Monate als bezahlt erfassen: Vorschau aller Mietverhältnisse bis Dezember, Anlegen mit der Marke, Mitteilung, neu laden', async () => {
  shell()
  const open = await openButton()
  await waitFor(() => expect(open.disabled).toBe(false))
  fireEvent.click(open)
  const d = await drawer()
  await waitFor(() => expect(plans()).toHaveLength(1))
  expect(plans()[0]?.body).toEqual({ tenancyIds: ['t1', 't2'], through: `${YEAR}-12` })
  const table = await within(d).findByRole('table')
  const cells = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent))
  expect(cells).toEqual([
    ['Albers · EG', `März ${YEAR}`, `05.03.${YEAR}`, fmtEuro(50000)],
    ['Albers · EG', `April ${YEAR}`, `03.04.${YEAR}`, fmtEuro(80000)],
  ])
  expect(within(d).getByText((_, el) => el?.tagName === 'STRONG' && el.textContent === `Summe: ${fmtEuro(130000)}`)).toBeTruthy()
  expect(within(d).getByText(/Jede gilt dem genannten Monat/)).toBeTruthy()
  const before = sent.length
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent.some((s) => s.url.endsWith('/mark-paid'))).toBe(true))
  expect(sent.slice(before).find((s) => s.url.endsWith('/mark-paid'))?.body).toEqual({ tenancyIds: ['t1', 't2'], through: `${YEAR}-12`, token: `marke-t1+t2-${YEAR}-12` })
  expect(await screen.findByText('2 Zahlungen angelegt.')).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Monate als bezahlt erfassen' })).toBeNull())
})

test('Monate als bezahlt erfassen: jede Änderung lädt die Vorschau neu, eine verspätete Antwort zählt nicht', async () => {
  let release: (p: MarkPaidPlan) => void = () => {}
  planReply = (b) => (b.tenancyIds.length === 2 ? new Promise<MarkPaidPlan>((resolve) => { release = resolve }) : planFor(b.tenancyIds, b.through))
  shell()
  const open = await openButton()
  await waitFor(() => expect(open.disabled).toBe(false))
  fireEvent.click(open)
  const d = await drawer()
  await waitFor(() => expect(plans()).toHaveLength(1))
  const select = within(d).getByLabelText(/^Mietverhältnis/)
  if (!(select instanceof HTMLSelectElement)) return expect.fail('kein Auswahlfeld')
  expect([...select.options].map((o) => o.textContent)).toEqual(['Alle Mietverhältnisse', 'Albers · EG', 'Brandt · OG'])
  fireEvent.change(select, { target: { value: 't2' } })
  await waitFor(() => expect(plans()).toHaveLength(2))
  expect(plans()[1]?.body).toEqual({ tenancyIds: ['t2'], through: `${YEAR}-12` })
  expect(await within(d).findByText(`Bis Dezember ${YEAR} ist nichts offen.`)).toBeTruthy()
  // Die Antwort auf die erste Anfrage kommt zu spät und wird verworfen.
  release(planFor(['t1', 't2'], `${YEAR}-12`))
  await new Promise((r) => setTimeout(r, 20))
  expect(within(d).queryByRole('table')).toBeNull()
  expect((within(d).getByRole('button', { name: /^Anlegen$/ }) as HTMLButtonElement).disabled).toBe(true)
  // Ein Monat nach dem Jahr: Statt der Vorschau steht der Grund, keine Anfrage.
  fireEvent.change(within(d).getByRole('textbox', { name: /^Bis Monat/ }), { target: { value: `3.${YEAR + 1}` } })
  expect(await within(d).findByText(`Bis Monat: Wählen Sie einen Monat im Jahr ${YEAR}.`)).toBeTruthy()
  expect(plans()).toHaveLength(2)
})

test('Monate als bezahlt erfassen: Warnung bei betroffenen Mietverhältnissen, Hinweis bei nicht gedeckten Monaten, 409 zeigt die neue Vorschau', async () => {
  planReply = (b) => planFor(b.tenancyIds, b.through, {
    othersAffected: [{ tenancyId: 't2', tenantName: 'Brandt', unitName: 'OG', year: YEAR, reason: 'recordingStart', beforeCents: 0, afterCents: 160000 }],
    unresolved: [{ tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: `${YEAR}-03`, status: 'partial', openCents: 20000 }],
  })
  let calls = 0
  createReply = () => (++calls === 1 ? json({ error: 'Der Stand hat sich geändert. Bitte prüfen Sie die Vorschau noch einmal.', plan: planFor(['t1'], `${YEAR}-04`, { token: 'neu' }) }, 409) : json({ ok: true, count: 1, payments: [] }))
  shell()
  const open = await openButton()
  await waitFor(() => expect(open.disabled).toBe(false))
  fireEvent.click(open)
  const d = await drawer()
  expect(await within(d).findByText(/Brandt \(OG\), \d{4}: Bisher nicht erfasste Monate zählen mit/)).toBeTruthy()
  expect(within(d).getByText(/Nicht ganz gedeckt bleibt danach: Albers, März/)).toBeTruthy()
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  expect(await within(d).findAllByText(/Der Stand hat sich geändert/)).not.toHaveLength(0)
  await waitFor(() => expect(within(d).queryByText(/Brandt \(OG\), \d{4}: Bisher nicht erfasste Monate zählen mit/)).toBeNull())
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent.filter((s) => s.url.endsWith('/mark-paid'))).toHaveLength(2))
  expect(sent.filter((s) => s.url.endsWith('/mark-paid'))[1]?.body).toMatchObject({ token: 'neu' })
  expect(await screen.findByText('Eine Zahlung angelegt.')).toBeTruthy()
})

// #999: Ohne Mietverhältnis im Jahr sagt der Leerzustand den Grund samt Weg; ein gesperrter Knopf daneben wiederholte ihn.
test('Monate als bezahlt erfassen: ohne Mietverhältnisse im Jahr kein Knopf, der Satz steht einmal', async () => {
  ledger = ledgerOf([])
  shell()
  await waitFor(() => expect(document.querySelector('[data-empty-state]')).toBeTruthy())
  expect(screen.queryByRole('button', { name: /Monate als bezahlt erfassen/ })).toBeNull()
  expect(document.body.textContent?.split(`Für ${YEAR} gibt es keine Mietverhältnisse.`).length).toBe(2)
})

// #888: Albers zahlt erst ab Juli über das erfasste Konto; Januar bis Juni haben die Überweisungen getilgt. Wurden sie
// damals bezahlt, nur nicht erfasst, plant der Server sie mit der Wahl.
test('Monate als bezahlt erfassen: Wahl für Monate vor der ersten erfassten Zahlung geht in Vorschau, Anlegen und Entwurf', async () => {
  const later = Array.from({ length: 6 }, (_, i) => ({ tenancyId: 't1', month: `${YEAR}-${mm(i + 1)}` }))
  const planned = later.map((l) => ({ tenancyId: 't1', tenantName: 'Albers', unitName: 'EG', month: l.month, date: `${l.month}-05`, amountCents: 80000 }))
  let hold: ((p: MarkPaidPlan) => void) | null = null
  planReply = (b) => {
    const reply: MarkPaidPlan = b.includePaidLater
      ? { payments: planned, totalCents: 480000, unresolved: [], othersAffected: [], paidLater: later, token: 'mit-frueher' }
      : { payments: [], totalCents: 0, unresolved: [], othersAffected: [], paidLater: later, token: 'leer' }
    return b.includePaidLater ? new Promise<MarkPaidPlan>((resolve) => { hold = () => resolve(reply) }) : reply
  }
  shell()
  const open = await openButton()
  await waitFor(() => expect(open.disabled).toBe(false))
  fireEvent.click(open)
  const d = await drawer()
  fireEvent.change(within(d).getByRole('textbox', { name: /^Bis Monat/ }), { target: { value: `6.${YEAR}` } })
  expect(await within(d).findByText(`Bis Juni ${YEAR} ist nichts offen. Vor der ersten erfassten Zahlung liegen 6 Monate, die spätere Überweisungen getilgt haben (§ 366 BGB); wurde die Miete damals bezahlt und nur nicht erfasst, setzen Sie unten das Häkchen.`)).toBeTruthy()
  const name = 'Auch Monate vor der ersten erfassten Zahlung anlegen, damals bar oder anders bezahlt (6)'
  const box = within(d).getByRole('checkbox', { name })
  if (!(box instanceof HTMLInputElement)) return expect.fail('kein Häkchen')
  expect(box.checked).toBe(false)
  expect(within(d).getByText(/Nur richtig, wenn die Miete damals bezahlt wurde/)).toBeTruthy()
  fireEvent.click(box)
  await waitFor(() => expect(plans().at(-1)?.body).toEqual({ tenancyIds: ['t1', 't2'], through: `${YEAR}-06`, includePaidLater: true }))
  // Während die Vorschau lädt, bleibt das Häkchen mit seiner Zahl stehen.
  expect((within(d).getByRole('checkbox', { name }) as HTMLInputElement).checked).toBe(true)
  const release: (p: MarkPaidPlan) => void = hold ?? (() => expect.fail('keine Anfrage'))
  release(planFor([], ''))
  await within(d).findByRole('table')
  // Das Häkchen gehört zum Entwurf: Schließen fragt nach.
  fireEvent.click(within(d).getByRole('button', { name: /^Abbrechen$/ }))
  const ask = await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })
  fireEvent.click(within(ask).getByRole('button', { name: /^Abbrechen$/ }))
  await waitFor(() => expect(screen.queryByRole('alertdialog', { name: 'Änderungen verwerfen?' })).toBeNull())
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent.some((s) => s.url.endsWith('/mark-paid'))).toBe(true))
  expect(sent.find((s) => s.url.endsWith('/mark-paid'))?.body).toEqual({ tenancyIds: ['t1', 't2'], through: `${YEAR}-06`, includePaidLater: true, token: 'mit-frueher' })
})

// #1004: Ein Fehlgriff erzeugte bis zu Mieter × Monate Zahlungen, die einzeln zu löschen waren
const revertPreview = (entries: { id: number, title: string }[]) => ({
  kind: 'journal', mode: 'including', entry: { id: 9, firstId: 9, at: `${YEAR + 1}-01-15T10:00:00Z`, title: '2 Mietzahlungen als bezahlt erfasst' }, startId: 9,
  entries: entries.map((e) => ({ ...e, at: `${YEAR + 1}-01-15T10:00:00Z`, rows: 2, reverted: false })), changes: 2, refusals: [],
  files: { restore: 0, trash: 0 }, notes: [], frozen: [], token: 'rueck-9',
})
const createAndUndo = async (): Promise<HTMLElement> => {
  createReply = () => json({ ok: true, count: 2, groupId: 9, payments: [] })
  shell()
  const open = await openButton()
  await waitFor(() => expect(open.disabled).toBe(false))
  fireEvent.click(open)
  const d = await drawer()
  await within(d).findByRole('table')
  fireEvent.click(within(d).getByRole('button', { name: /^Anlegen$/ }))
  const line = (await screen.findByText('2 Zahlungen angelegt.')).closest('[role="status"]') as HTMLElement
  fireEvent.click(within(line).getByRole('button', { name: 'Rückgängig …' }))
  return line
}

test('Monate als bezahlt erfassen: „Rückgängig …“ nimmt genau diesen Lauf zurück, mit Rückfrage', async () => {
  let reverted = false
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/journal/9/revert/preview') { sent.push({ url, method: 'POST', body: JSON.parse(String(init?.body)) }); return json(revertPreview([{ id: 9, title: '2 Mietzahlungen als bezahlt erfasst' }])) }
    if (url === '/api/journal/9/revert') { sent.push({ url, method: 'POST', body: JSON.parse(String(init?.body)) }); reverted = true; return json({ ok: true }) }
    return inner(url, init)
  })
  await createAndUndo()
  expect(sent.find((s) => s.url === '/api/journal/9/revert/preview')?.body).toEqual({ mode: 'including' })
  const ask = await screen.findByRole('alertdialog', { name: '„2 Mietzahlungen als bezahlt erfasst“ rückgängig machen?' })
  const loads = sent.length
  fireEvent.click(within(ask).getByRole('button', { name: 'Rückgängig machen' }))
  await waitFor(() => expect(reverted).toBe(true))
  expect(sent.slice(loads).find((s) => s.url === '/api/journal/9/revert')?.body).toEqual({ mode: 'including', token: 'rueck-9' })
  expect(await screen.findByText('Rückgängig gemacht: „2 Mietzahlungen als bezahlt erfasst“.')).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Rückgängig …' })).toBeNull())
})

test('Monate als bezahlt erfassen: Rückgängig nach weiteren Änderungen nur über den Verlauf', async () => {
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/journal/9/revert/preview') return json(revertPreview([{ id: 10, title: 'Zahlung angelegt' }, { id: 9, title: '2 Mietzahlungen als bezahlt erfasst' }]))
    if (url === '/api/journal/9/revert') return expect.fail('nichts zurücknehmen')
    return inner(url, init)
  })
  const line = await createAndUndo()
  expect((await within(line).findByText(/Seitdem hat sich mehr geändert/)).textContent).toContain('Reiter „Verlauf“')
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// #1004: Von einem bezahlten Monat zu seiner Zahlung; die Liste „Zahlungseingänge“ steht unter allen Mieterkarten
test('Bezahlter Monat: führt zu seinen Zahlungen in „Zahlungseingänge“ und hebt sie hervor', async () => {
  const paidRow = row('t2', 'Brandt', 'OG', () => 80000)
  ledger = ledgerOf([{ ...paidRow, months: paidRow.months.map((m) => (m.month === 2 ? { ...m, paymentIds: ['z2', 'z3'] } : m.month === 1 ? { ...m, paymentIds: ['vorjahr'] } : m)) }])
  const pay = (id: string, date: string, amountCents: number): Payment => ({ id, tenancyId: 't2', date, amountCents, kind: 'rent' })
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    url.split('?')[0] === '/api/payments' && (init?.method ?? 'GET') === 'GET'
      ? json([pay('z2', `${YEAR}-02-03`, 50000), pay('z3', `${YEAR}-02-20`, 30000), pay('z9', `${YEAR}-03-03`, 80000)])
      : inner(url, init))
  shell()
  const brandt = (await screen.findAllByText(/^Brandt/)).map((e) => e.closest('section')).find((x) => x !== null) ?? expect.fail('keine Karte')
  // Januar tilgt eine Zahlung aus dem Vorjahr, die die Liste des Jahres nicht zeigt: kein Knopf
  await within(brandt).findByRole('button', { name: /^Feb.*zu den Zahlungen$/ })
  expect(within(brandt).queryByRole('button', { name: /^Jan/ })).toBeNull()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
  try {
    fireEvent.click(within(brandt).getByRole('button', { name: /^Feb.*zu den Zahlungen$/ }))
    const rows = [...document.querySelectorAll('tr.focus-target')].map((r) => r.getAttribute('data-payment'))
    expect(rows.sort()).toEqual(['z2', 'z3'])
    // Den Fokus bekommt die erste Zahlung in der Reihenfolge der Tilgung; die Liste steht neueste zuerst
    expect(document.activeElement?.getAttribute('data-payment')).toBe('z2')
    // Hervorgehoben nur kurz, wie jeder Sprung (JUMP_HIGHLIGHT_MS, Durchsicht K3)
    act(() => { vi.advanceTimersByTime(JUMP_HIGHLIGHT_MS) })
    expect(document.querySelectorAll('tr.focus-target')).toHaveLength(0)
  } finally { vi.useRealTimers() }
})
