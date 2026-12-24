// @vitest-environment jsdom
// Karte „Jahresauszüge der Bank“ (#1148, Schritt 6): erscheint und verschwindet, alle Darlehen in einem Fenster, die
// Gegenprobe fragt nach dem Speichern, „Prüfe ich später“ wird gespeichert.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Loan, Property } from '../../../shared/types.ts'
import type { Settings } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import LoanStatementsCard from './LoanStatementsCard'

vi.setConfig({ testTimeout: 30000 })
const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const loan = (id: string, label: string, propertyId: string, over: Partial<Loan> = {}): Loan => ({
  id, label, lender: null, iban: null, amountCents: 10_000_000, paidOutOn: '2020-01-01', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId, unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...over,
})
let loans: Loan[]
let urls: string[]
let costs: unknown[]
let writes: { method: string; url: string; body: Record<string, unknown> }[]
beforeEach(() => {
  loans = []
  urls = []
  costs = []
  writes = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    urls.push(url)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
    if (method !== 'GET') writes.push({ method, url, body })
    const put = /^\/api\/loans\/(\w+)\/years\/(\d+)/.exec(url)
    let answer: unknown = url.startsWith('/api/properties') ? [house('a', 'Haus A'), house('b', 'Haus B')] : url === '/api/loans?all=1' ? loans
      : url === '/api/costItems?property=a' ? costs : url.startsWith('/api/costItems?') || url.startsWith('/api/item-financing?') ? [] : {}
    if (put) {
      const { ifUnchanged: _seen, ...values } = body
      loans = loans.map((l) => (l.id === put[1] ? { ...l, years: [...l.years.filter((y) => y.year !== Number(put[2])), { year: Number(put[2]), ...values } as Loan['years'][number]] } : l))
      answer = loans.find((l) => l.id === put[1])
    }
    if (url === '/api/upload') answer = { file: 'neu.pdf' }
    const attach = /^\/api\/loans\/(\w+)\/files/.exec(url)
    if (attach) {
      loans = loans.map((l) => (l.id === attach[1] ? { ...l, files: [...l.files, { file: 'neu.pdf', year: Number(body.year), originalName: 'Auszug.pdf', inUse: false }] } : l))
      answer = loans.find((l) => l.id === attach[1])
    }
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })
function show(today = '2027-01-10', settings: Partial<Settings> = {}) {
  const navigate = vi.fn()
  const changed = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><p>da</p><LoanStatementsCard today={today} settings={settings as Settings} onChanged={changed} onNavigate={navigate} /></UIProvider></PropertyProvider></PeriodProvider>)
  return { navigate, changed }
}
const type = (box: HTMLElement, label: RegExp, value: string) => fireEvent.change(within(box).getByLabelText(label), { target: { value } })

test('ohne Darlehen kein Hinweis; außerhalb von Januar bis März und nach „Prüfe ich später“ wird nicht einmal gefragt', async () => {
  show()
  await waitFor(() => expect(urls).toContain('/api/loans?all=1'))
  expect(screen.queryByText('Jahresauszüge der Bank')).toBeNull()
  cleanup()
  loans = [loan('l1', 'Kauf', 'a')]
  for (const [today, later] of [['2027-04-01', undefined], ['2026-12-31', undefined], ['2027-01-10', '2027-02-01']] as const) {
    urls = []
    show(today, later ? { loanStatementsLater: later } : {})
    await screen.findByText('da')
    expect(urls).not.toContain('/api/loans?all=1')
    expect(screen.queryByText('Jahresauszüge der Bank')).toBeNull()
    cleanup()
  }
})

test('alle Darlehen beider Objekte in einem Fenster; sind alle Werte da, verschwindet die Karte', async () => {
  loans = [loan('l1', 'Kauf', 'a'), loan('l2', 'Dach', 'b', { years: [{ year: 2026, interestCents: 100, principalCents: 0, balanceCents: null }] }), loan('l3', 'Alt', 'b', { endsOn: '2024-06-30' })]
  show()
  await screen.findByText(/Für 2026 fehlen noch Werte bei 2 Darlehen/)
  expect(screen.getByText(/Dach \(Haus B\)/).textContent).toMatch(/Restschuld fehlt$/)
  expect(screen.queryByText(/Alt/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Jahreswerte eintragen' }))
  const drawer = await screen.findByRole('dialog')
  const first = within(drawer).getByRole('region', { name: 'Kauf' })
  type(first, /^Zinsen/, '1.000')
  type(first, /^Tilgung/, '2.000')
  type(first, /^Restschuld/, '90.000')
  type(within(drawer).getByRole('region', { name: 'Dach' }), /^Restschuld/, '5.000')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(writes.map((w) => [w.method, w.url])).toEqual([['PUT', '/api/loans/l1/years/2026?property=a'], ['PUT', '/api/loans/l2/years/2026?property=b']])
  expect(writes[1]?.body).toMatchObject({ interestCents: 100, principalCents: 0, balanceCents: 500_000, ifUnchanged: { interestCents: 100 } })
  expect(screen.queryByText(/fehlen noch Werte/)).toBeNull()
})

test('passt die Restschuld nicht zum Vorjahr, fragt das Fenster und ändert nichts; der Knopf führt zum Darlehen', async () => {
  loans = [loan('l1', 'Kauf', 'a', { years: [{ year: 2025, interestCents: 0, principalCents: 0, balanceCents: 10_000_000 }] })]
  const { navigate } = show()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahreswerte eintragen' }))
  const box = within(await screen.findByRole('dialog')).getByRole('region', { name: 'Kauf' })
  type(box, /^Zinsen/, '1.000')
  type(box, /^Tilgung/, '5.000')
  type(box, /^Restschuld/, '90.000')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await screen.findByText(/Gab es eine Sondertilgung, einen Tilgungszuschuss oder eine Ablösung/)
  expect(writes).toHaveLength(1)
  expect(writes[0]?.body).toMatchObject({ principalCents: 500_000, balanceCents: 9_000_000 })
  // Gespeichert ist alles: Ohne neue Eingabe schließt der Knopf, statt nach Werten zu fragen; mit einer speichert er wieder
  expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull()
  const again = within(await screen.findByRole('dialog')).getByRole('region', { name: 'Kauf' })
  const stored = (within(again).getByLabelText(/^Zinsen/) as HTMLInputElement).value
  type(again, /^Zinsen/, '1.100')
  expect(screen.getByRole('button', { name: 'Speichern' })).toBeTruthy()
  type(again, /^Zinsen/, stored)
  expect(screen.getByRole('button', { name: 'Stimmt so, schließen' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Jahreswerte und Dokumente öffnen/ }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:objekt', { kind: 'loan', id: 'l1' }))
  expect(writes).toHaveLength(1)
})

test('nach der Gegenprobe ohne neue Eingabe: „Stimmt so, schließen“ schließt ohne Meldung und ohne zweites Speichern', async () => {
  loans = [loan('l1', 'Kauf', 'a', { years: [{ year: 2025, interestCents: 0, principalCents: 0, balanceCents: 10_000_000 }] })]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahreswerte eintragen' }))
  const box = within(await screen.findByRole('dialog')).getByRole('region', { name: 'Kauf' })
  type(box, /^Zinsen/, '1.000')
  type(box, /^Tilgung/, '5.000')
  type(box, /^Restschuld/, '90.000')
  fireEvent.change(within(box).getByLabelText('Jahresauszug der Bank: Kauf'), { target: { files: [new File(['%PDF'], 'auszug.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  const settled = await screen.findByRole('button', { name: 'Stimmt so, schließen' })
  // Der gespeicherte Auszug steht da, sonst lüde man ihn ein zweites Mal hoch
  expect(screen.getByRole('link', { name: 'Auszug.pdf' }).getAttribute('href')).toBe('/uploads/neu.pdf')
  fireEvent.click(settled)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(writes.map((w) => w.url)).toEqual(['/api/loans/l1/years/2026?property=a', '/api/upload', '/api/loans/l1/files?property=a'])
})

test('scheitert das zweite Darlehen, kommt die Nachfrage zum ersten mit dem nächsten Speichern, auch wenn das zweite wieder leer ist', async () => {
  const prev = { years: [{ year: 2025, interestCents: 0, principalCents: 0, balanceCents: 10_000_000 }] }
  const fine = globalThis.fetch
  for (const emptied of [false, true]) {
    loans = [loan('l1', 'Kauf', 'a', prev), loan('l2', 'Dach', 'b', prev)]
    writes = []
    let broken = true
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (broken && init?.method === 'PUT' && url.includes('/l2/')
      ? new Response(JSON.stringify({ error: 'Kaputt' }), { status: 500, headers: { 'content-type': 'application/json' } }) : fine(url, init)))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Jahreswerte eintragen' }))
    const box = (name: string) => within(screen.getByRole('dialog')).getByRole('region', { name })
    for (const [name, balance] of [['Kauf', '90.000'], ['Dach', '95.000']] as const) {
      type(box(name), /^Zinsen/, '1.000')
      type(box(name), /^Tilgung/, '5.000')
      type(box(name), /^Restschuld/, balance)
    }
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await screen.findByText(/Schon gespeichert: Kauf/)
    broken = false
    if (emptied) for (const label of [/^Zinsen/, /^Tilgung/, /^Restschuld/]) type(box('Dach'), label, '')
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
    await screen.findByText(/Gab es eine Sondertilgung/)
    expect(writes).toHaveLength(emptied ? 1 : 2)
    cleanup()
  }
})

test('die Karte sagt bei fehlender Tilgung, dass bei reiner Zinszahlung 0 einzutragen ist; steht die Art der Rate fest, nur bei endfälligen', async () => {
  const term = (repaymentKind: 'annuity' | 'bullet') => [{ validFrom: null, rateMilli: null, paymentCents: null, repaymentKind, fixedUntil: null }]
  for (const [over, there] of [[{}, true], [{ terms: term('bullet') }, true], [{ terms: term('annuity') }, false], [{ years: [{ year: 2026, interestCents: 1, principalCents: 0, balanceCents: null }] }, false]] as const) {
    loans = [loan('l1', 'Kauf', 'a', over as Partial<Loan>)]
    show()
    await screen.findByText(/Für 2026 fehlen noch Werte bei einem Darlehen\./)
    expect(screen.queryByText(/tragen Sie bei der Tilgung 0 ein/) !== null).toBe(there)
    cleanup()
  }
})

test('steht nach dem Ende noch eine Restschuld laut Bank, nennt die Karte den Grund; ist es nur die letzte Rate, fragt sie nicht', async () => {
  const over = (balanceCents: number): Partial<Loan> => ({
    endsOn: '2025-12-31', years: [{ year: 2025, interestCents: 1, principalCents: 1, balanceCents }],
    terms: [{ validFrom: null, rateMilli: 3_800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null }],
  })
  loans = [loan('l1', 'Kauf', 'a', over(5_000_000)), loan('l2', 'Dach', 'a', over(145_000))]
  show()
  await screen.findByText(/Für 2026 fehlen noch Werte bei einem Darlehen\./)
  expect(screen.getByText(/nach dem „Ende des Darlehens“ noch eine Restschuld\. Prüfen Sie beide Angaben/)).toBeTruthy()
})

test('deckt eine Ablösung laut Schätzung nur einen Teil, nennt die Karte in den Jahren danach die Ursache und den Ausweg', async () => {
  loans = [loan('l1', 'Kauf', 'a', {
    paidOutOn: '2020-01-01', repayments: [{ id: 'p', kind: 'payoff', date: '2024-06-30', amountCents: 100_000, newLoanId: null }],
    terms: [{ validFrom: null, rateMilli: 3_800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: '2024-06-30' }],
  })]
  show()
  expect(await screen.findByText(/Die Ablösung vom 30\.06\.2024 deckt nur einen Teil .* tragen Sie diesen Tag als „Ende des Darlehens“ ein/)).toBeTruthy()
})

test('„Prüfe ich später“ speichert den Tag, ab dem wieder gefragt wird', async () => {
  loans = [loan('l1', 'Kauf', 'a')]
  const { changed } = show()
  fireEvent.click(await screen.findByRole('button', { name: 'Prüfe ich später' }))
  await waitFor(() => expect(changed).toHaveBeenCalled())
  expect(writes).toEqual([{ method: 'PUT', url: '/api/settings', body: { loanStatementsLater: '2027-02-01' } }])
})

test('Zinsen schon als Kostenposition erfasst: Nach dem Speichern fragt auch das Sammelfenster, je Darlehen einmal', async () => {
  costs = [{ id: 'k1', propertyId: 'a', period: '2026-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 480_000, key: 'area' }]
  loans = [loan('l1', 'Kauf', 'a'), loan('l2', 'Dach', 'b')]
  show()
  await screen.findByText(/Für 2026 fehlen noch Werte bei 2 Darlehen/)
  fireEvent.click(screen.getByRole('button', { name: 'Jahreswerte eintragen' }))
  const box = await screen.findByRole('dialog')
  for (const name of ['Kauf', 'Dach']) {
    const part = within(box).getByRole('region', { name })
    type(part, /^Zinsen €/, '4.800')
    type(part, /^Tilgung €/, '100')
    type(part, /^Restschuld €/, '90.000')
  }
  fireEvent.click(within(box).getByRole('button', { name: 'Speichern' }))
  const question = await screen.findByRole('dialog', { name: 'Zinsen 2026 schon als Kostenposition erfasst?' })
  const tick = within(question).getByLabelText(/Darlehenszinsen/) as HTMLInputElement
  expect([tick.checked, writes.length]).toEqual([false, 2])
  fireEvent.click(tick)
  fireEvent.click(within(question).getByRole('button', { name: 'Speichern' }))
  // „Dach“ gehört zu Haus B, dort ist nichts erfasst: keine zweite Frage
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(writes[2]).toMatchObject({ method: 'PUT', url: '/api/costItems/k1/financing?property=a', body: { decision: 'interest', loanId: 'l1' } })
})

test('Gegenprobe, dann „Jahreswerte und Dokumente öffnen“: Die Frage nach erfassten Zinsen geht nicht verloren', async () => {
  costs = [{ id: 'k1', propertyId: 'a', period: '2026-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 100_000, key: 'area' }]
  loans = [loan('l1', 'Kauf', 'a', { years: [{ year: 2025, interestCents: 0, principalCents: 0, balanceCents: 10_000_000 }] })]
  const { navigate } = show()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahreswerte eintragen' }))
  const box = within(await screen.findByRole('dialog')).getByRole('region', { name: 'Kauf' })
  type(box, /^Zinsen/, '1.000'); type(box, /^Tilgung/, '5.000'); type(box, /^Restschuld/, '90.000')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Jahreswerte und Dokumente öffnen/ }))
  await waitFor(() => expect(navigate.mock.calls.length + screen.queryAllByText(/schon als Kostenposition erfasst/).length).toBeGreaterThan(0))
  expect(urls.some((u) => u.startsWith('/api/costItems?')), 'nach Kostenpositionen gesehen').toBe(true)
  fireEvent.click(within(await screen.findByRole('dialog', { name: /schon als Kostenposition erfasst/ })).getByRole('button', { name: 'Überspringen' }))
  await waitFor(() => expect(navigate).toHaveBeenCalled())
})
test('Gegenprobe, dann ✕: Die Frage kommt', async () => {
  costs = [{ id: 'k1', propertyId: 'a', period: '2026-01', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', amountCents: 100_000, key: 'area' }]
  loans = [loan('l1', 'Kauf', 'a', { years: [{ year: 2025, interestCents: 0, principalCents: 0, balanceCents: 10_000_000 }] })]
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahreswerte eintragen' }))
  const box = within(await screen.findByRole('dialog')).getByRole('region', { name: 'Kauf' })
  type(box, /^Zinsen/, '1.000'); type(box, /^Tilgung/, '5.000'); type(box, /^Restschuld/, '90.000')
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  await screen.findByRole('button', { name: /^Jahreswerte und Dokumente öffnen/ })
  fireEvent.click(screen.getAllByRole('button', { name: 'Schließen' }).at(-1) as HTMLElement)
  await screen.findByRole('dialog', { name: /schon als Kostenposition erfasst/ })
})
