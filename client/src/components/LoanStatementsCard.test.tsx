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
let writes: { method: string; url: string; body: Record<string, unknown> }[]
beforeEach(() => {
  loans = []
  urls = []
  writes = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    urls.push(url)
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
    if (method !== 'GET') writes.push({ method, url, body })
    const put = /^\/api\/loans\/(\w+)\/years\/(\d+)/.exec(url)
    let answer: unknown = url.startsWith('/api/properties') ? [house('a', 'Haus A'), house('b', 'Haus B')] : url === '/api/loans?all=1' ? loans : {}
    if (put) {
      const { ifUnchanged: _seen, ...values } = body
      loans = loans.map((l) => (l.id === put[1] ? { ...l, years: [...l.years.filter((y) => y.year !== Number(put[2])), { year: Number(put[2]), ...values } as Loan['years'][number]] } : l))
      answer = loans.find((l) => l.id === put[1])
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
  fireEvent.click(screen.getByRole('button', { name: /^Jahreswerte und Dokumente öffnen/ }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:objekt', { kind: 'loan', id: 'l1' }))
  expect(writes).toHaveLength(1)
})

test('„Prüfe ich später“ speichert den Tag, ab dem wieder gefragt wird', async () => {
  loans = [loan('l1', 'Kauf', 'a')]
  const { changed } = show()
  fireEvent.click(await screen.findByRole('button', { name: 'Prüfe ich später' }))
  await waitFor(() => expect(changed).toHaveBeenCalled())
  expect(writes).toEqual([{ method: 'PUT', url: '/api/settings', body: { loanStatementsLater: '2027-02-01' } }])
})
