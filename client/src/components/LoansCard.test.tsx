// @vitest-environment jsdom
// Karte „Darlehen“ (#1148, Schritt 3): anlegen ohne und mit Aufteilung, Jahreswert mit Auszug, Entfernen mit Rückfrage.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { periodKey } from '../../../shared/period.ts'
import type { CostItem, Loan, Property } from '../../../shared/types.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import LoansCard from './LoansCard'
import { InterestQuestion } from './InterestDrawer'

vi.setConfig({ testTimeout: 30000 })
const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const saved: Loan = {
  id: 'l1', label: 'Kauf', lender: null, iban: null, amountCents: 10_000_000, paidOutOn: null, firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [],
  files: [{ file: 'v.pdf', year: null, originalName: 'Vertrag.pdf', inUse: false }],
}
type Call = { method: string; url: string; body: unknown }
let calls: Call[]
let loans: Loan[]
let conflict: unknown
let costs: unknown[]
beforeEach(() => {
  calls = []
  loans = []
  conflict = null
  costs = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = url.split('?')[0] ?? ''
    if (method !== 'GET') calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    if (conflict && method === 'PUT') return new Response(JSON.stringify(conflict), { status: 409, headers: { 'content-type': 'application/json' } })
    const year = /^\/api\/loans\/l1\/years\/(\d+)$/.exec(path)
    const answer: unknown = path === '/api/properties' ? [house('a', 'Haus A'), house('b', 'Haus B')]
      : path === '/api/units' ? (url.includes('property=b') ? [{ id: 'b1', propertyId: 'b', name: 'EG', areaM2: 50, participates: true }] : [])
        : path === '/api/costItems' ? costs : path === '/api/upload' ? { file: 'neu.pdf' }
          : path === '/api/loans' && method === 'GET' ? loans
            : year ? { ...saved, years: [{ year: Number(year[1]), interestCents: 0, principalCents: null, balanceCents: null }], files: [{ file: 'a.pdf', year: Number(year[1]), originalName: 'Auszug.pdf', inUse: false }] }
              : path.startsWith('/api/loans') ? saved : []
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })
const show = () => render(<PropertyProvider><UIProvider><LoansCard today="2026-12-05" /></UIProvider></PropertyProvider>)

test('ohne Darlehen steht nur ein Satz; anlegen braucht nur die Bezeichnung und gehört ganz zum Objekt', async () => {
  show()
  await screen.findByText(/Noch kein Darlehen eingetragen/)
  fireEvent.click(screen.getByRole('button', { name: '+ Darlehen anlegen' }))
  const drawer = await screen.findByRole('dialog')
  expect(within(drawer).getByText('Das Darlehen gehört ganz zu „Haus A“.')).toBeTruthy()
  expect(within(drawer).queryByText(/Grundschuld/)).toBeNull()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await within(drawer).findAllByText(/Geben Sie dem Darlehen eine Bezeichnung/)
  expect(calls).toEqual([])
  fireEvent.change(within(drawer).getByLabelText(/^Bezeichnung/), { target: { value: 'Kauf' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ method: 'POST', url: '/api/loans?property=a', body: { label: 'Kauf', splits: saved.splits, terms: [] } })
})

test('„Auf mehrere aufteilen“: eine Wohnung im anderen Haus, der Rest steht da', async () => {
  loans = [saved]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Kauf/ }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Auf mehrere aufteilen' }))
  await within(drawer).findAllByRole('option', { name: 'Haus B: EG' })
  fireEvent.change(within(drawer).getByLabelText('1. Teil €'), { target: { value: '60.000' } })
  fireEvent.change(within(drawer).getByLabelText('2. Teil: Haus oder Wohnung'), { target: { value: 'b/b1' } })
  fireEvent.change(within(drawer).getByLabelText('2. Teil €'), { target: { value: '50.000' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  expect((await within(drawer).findAllByText(/Die Teile ergeben zusammen 110\.000/)).length).toBeGreaterThan(0)
  expect(calls).toEqual([])
  fireEvent.change(within(drawer).getByLabelText('2. Teil €'), { target: { value: '30.000' } })
  expect(within(drawer).queryByText(/Die Teile ergeben zusammen/)).toBeNull()
  expect(within(drawer).getByText('Rest: 10.000,00 €, privat oder nicht zugeordnet.')).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ method: 'PUT', url: '/api/loans/l1?property=a', body: { ifUnchanged: { id: 'l1' }, splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: 6_000_000 }, { propertyId: 'b', unitId: 'b1', amountCents: 3_000_000 }] }] } })
})

test('ein neues Jahr mit Auszug: erst die Werte, dann die Datei; leer bleibt leer', async () => {
  loans = [saved]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '+ Jahr anlegen' }))
  const drawer = await screen.findByRole('dialog')
  expect((within(drawer).getByLabelText(/^Jahr$/) as HTMLInputElement).value).toBe('2025')
  fireEvent.change(within(drawer).getByLabelText('Zinsen €'), { target: { value: '0' } })
  fireEvent.change(within(drawer).getByLabelText('Jahresauszug der Bank'), { target: { files: [new File(['%PDF'], 'auszug.pdf', { type: 'application/pdf' })] } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(calls).toHaveLength(3))
  expect(calls.map((c) => [c.method, c.url])).toEqual([['PUT', '/api/loans/l1/years/2025?property=a'], ['POST', '/api/upload'], ['POST', '/api/loans/l1/files?property=a']])
  expect(calls[0]?.body).toEqual({ interestCents: 0, principalCents: null, balanceCents: null, ifUnchanged: { year: 2025, interestCents: null, principalCents: null, balanceCents: null } })
  expect(calls[2]?.body).toEqual({ file: 'neu.pdf', year: 2025 })
})

test('Zinsen schon als Kostenposition erfasst: Mietfuchs fragt, nichts ist angehakt, der Auszug geht auf Wunsch mit', async () => {
  loans = [saved]
  const cost = { id: 'k1', propertyId: 'a', period: '2025', category: 'Nicht umlagefähig', description: 'Darlehenszinsen', key: 'area', amountCents: 480_000 }
  costs = [cost, { ...cost, id: 'k2', description: 'Dach', amountCents: 1 }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: '+ Jahr anlegen' }))
  fireEvent.change(within(await screen.findByRole('dialog')).getByLabelText('Zinsen €'), { target: { value: '4.800' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: /Zinsen 2025 schon als Kostenposition erfasst/ })
  expect(within(drawer).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([false])
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await within(drawer).findAllByText(/Haken Sie mindestens eine Position an/)
  fireEvent.click(within(drawer).getByLabelText(/Darlehenszinsen/))
  fireEvent.click(within(drawer).getByLabelText(/Jahresauszug 2025 auch als Beleg/))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(calls).toHaveLength(2))
  expect(calls[1]).toEqual({ method: 'PUT', url: '/api/costItems/k1/financing?property=a', body: { decision: 'interest', loanId: 'l1', statementFile: 'a.pdf', ifUnchanged: {} } })
  // Danach steht wieder die Liste da
  expect(await screen.findByRole('button', { name: '+ Jahr anlegen' })).toBeTruthy()
})

test('alle Jahreswerte geleert: erst die Rückfrage, dann drei leere Werte; der Auszug bleibt', async () => {
  const year = { year: 2025, interestCents: 600_000, principalCents: null, balanceCents: 100 }
  loans = [{ ...saved, years: [year], files: [{ file: 'a.pdf', year: 2025, originalName: 'Auszug.pdf', inUse: false }] }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Bearbeiten.*2025/ }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText('Zinsen €'), { target: { value: '' } })
  fireEvent.change(within(drawer).getByLabelText(/^Restschuld/), { target: { value: '' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await screen.findByText('Jahreswerte 2025 entfernen?')
  expect(calls).toEqual([])
  fireEvent.click(screen.getAllByRole('button', { name: 'Entfernen' }).at(-1) as HTMLElement)
  await waitFor(() => expect(calls).toEqual([{ method: 'PUT', url: '/api/loans/l1/years/2025?property=a', body: { interestCents: null, principalCents: null, balanceCents: null, ifUnchanged: year } }]))
})

test('Aufstockung: das Fenster fragt nach dem Grund und öffnet danach ein vorbelegtes zweites Darlehen', async () => {
  loans = [{ ...saved, years: [{ year: 2025, interestCents: 1, principalCents: null, balanceCents: null }] }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Kauf/ }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/^Darlehensbetrag/), { target: { value: '120.000' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await within(drawer).findAllByText(/Wählen Sie, ob er falsch eingetragen war/)
  expect(calls).toEqual([])
  fireEvent.click(within(drawer).getByLabelText('Das Darlehen wurde aufgestockt'))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern und zweites anlegen' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject({ method: 'PUT', body: { amountCents: 10_000_000 } })
  await waitFor(() => expect((screen.getByLabelText(/^Bezeichnung/) as HTMLInputElement).value).toBe('Kauf (Aufstockung)'))
  expect((screen.getByLabelText(/^Darlehensbetrag/) as HTMLInputElement).value).toMatch(/^20\.?000/)
  // Der Mehrbetrag steht noch nirgends: Abbrechen fragt, auch ohne Eingabe
  expect(screen.getByText(/Mehrbetrag der Aufstockung ist noch nicht gespeichert/)).toBeTruthy()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Abbrechen' }))
  await screen.findByText('Änderungen verwerfen?')
})

test('in zwei Fenstern bearbeitet: genannt wird nur, was sich geändert hat, die Eingabe bleibt', async () => {
  const { id: _id, years: _y, repayments: _r, files: _f, ...core } = saved
  loans = [{ ...saved, repayments: [{ id: 'r', kind: 'extra', date: '2025-01-01', amountCents: 1, newLoanId: null }] }]
  conflict = { error: 'Das Darlehen „Kauf“ wurde inzwischen geändert.', code: 'STALE_RECORD', stale: true, current: { ...core, lender: 'Erste Bank' } }
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Kauf/ }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/^Bank/), { target: { value: 'Zweite Bank' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await within(drawer).findByText(/Inzwischen geändert: Bank\. Ihre Eingabe/)
  expect((within(drawer).getByLabelText(/^Bank/) as HTMLInputElement).value).toBe('Zweite Bank')
})

test('aus der Suche öffnet sich das Fenster des Darlehens', async () => {
  loans = [saved]
  render(<PropertyProvider><UIProvider><LoansCard today="2026-12-05" focus={{ kind: 'loan', id: 'l1' }} onFocusDone={() => undefined} /></UIProvider></PropertyProvider>)
  await within(await screen.findByRole('dialog')).findByRole('button', { name: '+ Jahr anlegen' })
})

test('mit Jahr öffnet sich gleich dessen Eingabe (Sprung aus dem Bericht)', async () => {
  loans = [saved]
  render(<PropertyProvider><UIProvider><LoansCard today="2026-12-05" focus={{ kind: 'loan', id: 'l1', year: 2023 }} onFocusDone={() => undefined} /></UIProvider></PropertyProvider>)
  const drawer = await screen.findByRole('dialog', { name: /Jahr anlegen/ })
  expect((within(drawer).getByLabelText(/^Jahr\b(?!es)/) as HTMLInputElement).value).toBe('2023')
  fireEvent.change(within(drawer).getByLabelText(/^Zinsen/), { target: { value: '100' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(calls.map((c) => [c.method, c.url])).toEqual([['PUT', '/api/loans/l1/years/2023?property=a']]))
})

test('ein Dokument entfernen fragt vorher und nennt den Papierkorb', async () => {
  loans = [saved]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Vom Darlehen entfernen …: Vertrag.pdf/ }))
  await screen.findByText(/kommt in den Papierkorb/)
  expect(calls).toEqual([])
  fireEvent.click(screen.getAllByRole('button', { name: 'Entfernen' }).at(-1) as HTMLElement)
  await waitFor(() => expect(calls.map((c) => [c.method, c.url])).toEqual([['DELETE', '/api/loans/l1/files/v.pdf?property=a']]))
})

test('Schätzung (#1148, Schritt 5): steht an jeder Zahl, „Bankwert eintragen“ übernimmt nichts, Konditionen öffnen sich', async () => {
  loans = [{ ...saved, paidOutOn: '2024-12-31', terms: [{ validFrom: null, rateMilli: 3800, paymentCents: 50_000, repaymentKind: 'annuity', fixedUntil: null }] }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  const list = await screen.findByRole('dialog')
  const row = within(list).getByRole('button', { name: 'Bankwert eintragen: 2025' }).closest('tr') ?? expect.fail('Zeile fehlt')
  expect(within(row).getAllByText('Schätzung')).toHaveLength(3)
  fireEvent.click(within(row).getByRole('button', { name: 'Bankwert eintragen: 2025' }))
  const year = await screen.findByRole('dialog')
  for (const name of ['Zinsen €', /^Tilgung/, /^Restschuld/]) expect((within(year).getByLabelText(name) as HTMLInputElement).value).toBe('')
  fireEvent.click(within(year).getByRole('button', { name: 'Speichern' }))
  expect((await within(year).findAllByText(/Tragen Sie mindestens einen Wert ein/)).length).toBeGreaterThan(0)
  expect(calls).toEqual([])
  fireEvent.click(within(year).getByRole('button', { name: 'Abbrechen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Konditionen bearbeiten' }))
  const drawer = await screen.findByRole('dialog', { name: /Darlehen bearbeiten/ })
  const section = within(drawer).getByText('Konditionen', { selector: 'summary' }).closest('details')
  expect(section?.open).toBe(true)
  fireEvent.change(within(drawer).getByLabelText('Art der Rückzahlung'), { target: { value: 'linear' } })
  fireEvent.change(within(drawer).getByLabelText('Tilgung im Monat €, ohne Zinsen'), { target: { value: '400' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]?.body).toMatchObject({ terms: [{ validFrom: null, rateMilli: 3800, paymentCents: 40_000, repaymentKind: 'linear', fixedUntil: null }] })
})
test('Bankwert eintragen steht auch an einer Sammelzeile, bei Auszahlung am 31.12. nicht für ihr Jahr', async () => {
  loans = [{ ...saved, paidOutOn: '2021-12-31', terms: [{ validFrom: null, rateMilli: 3800, paymentCents: 50_000, repaymentKind: 'annuity', fixedUntil: '2022-12-31' }] }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Jahreswerte und Dokumente: Kauf/ }))
  const list = await screen.findByRole('dialog')
  expect(within(list).getByText('keiner nötig').closest('tr')?.querySelector('button')).toBeNull()
  fireEvent.click(within(list).getByRole('button', { name: /^Bankwert \d{4} eintragen$/ }))
  expect(await screen.findByRole('dialog', { name: /^Jahr \d{4} bearbeiten$/ })).toBeTruthy()
})
test('ein neues Darlehen hat die Konditionen zugeklappt', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: '+ Darlehen anlegen' }))
  expect(within(await screen.findByRole('dialog')).getByText('Konditionen', { selector: 'summary' }).closest('details')?.open).toBe(false)
})
test('Aufstockung: Die Rate aus der anfänglichen Tilgung rechnet mit dem bisherigen Betrag, wie beim Speichern', async () => {
  loans = [{ ...saved, amountCents: 30_000_000, years: [{ year: 2024, interestCents: 1, principalCents: 1, balanceCents: 1 }], terms: [{ validFrom: null, rateMilli: 3800, paymentCents: null, repaymentKind: 'annuity', fixedUntil: null }] }]
  show()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Kauf/ }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText('Oder anfängliche Tilgung %'), { target: { value: '2' } })
  fireEvent.change(within(drawer).getByLabelText(/^Darlehensbetrag/), { target: { value: '600.000' } })
  expect(within(drawer).getByText(/Das ergibt eine Monatsrate von 2\.900,00/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('radio', { name: /aufgestockt/ }))
  expect(within(drawer).getByText(/Das ergibt eine Monatsrate von 1\.450,00/)).toBeTruthy()
})

test('Sprung aus dem Bericht „Jahreswerte eintragen: Kauf 2023“ öffnet die Eingabe für 2023', async () => {
  loans = [saved]
  render(<PropertyProvider><UIProvider><LoansCard today="2026-12-05" focus={{ kind: 'loan', id: 'l1', year: 2023 }} onFocusDone={() => undefined} /></UIProvider></PropertyProvider>)
  const drawer = await screen.findByRole('dialog')
  expect(within(drawer).queryByLabelText('Zinsen €'), drawer.textContent ?? '').toBeTruthy()
  expect((within(drawer).getByRole('textbox', { name: /^Jahr( |$)/ }) as HTMLInputElement).value).toBe('2023')
  // Schon eingetragene Werte stehen da, und gespeichert wird mit ihrem Stand
  cleanup()
  const year = { year: 2023, interestCents: 480_000, principalCents: null, balanceCents: null }
  loans = [{ ...saved, years: [year] }]
  render(<PropertyProvider><UIProvider><LoansCard today="2026-12-05" focus={{ kind: 'loan', id: 'l1', year: 2023 }} onFocusDone={() => undefined} /></UIProvider></PropertyProvider>)
  const filled = await screen.findByRole('dialog', { name: /Jahr 2023 bearbeiten/ })
  expect((within(filled).getByLabelText('Zinsen €') as HTMLInputElement).value).toBe('4.800,00')
  fireEvent.change(within(filled).getByLabelText(/^Tilgung €/), { target: { value: '100' } })
  fireEvent.click(within(filled).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(calls[0]?.body).toMatchObject({ principalCents: 10_000, ifUnchanged: year }))
})

test('Frage nach erfassten Zinsen: Ein Beleg, der schon als Auszug eines anderen Jahres beim Darlehen liegt, wird nicht angeboten', () => {
  const cost = (id: string, invoiceFile: string) => ({ id, propertyId: 'a', period: periodKey('2026-01'), category: 'Nicht umlagefähig', description: id, key: 'area', amountCents: 1, invoiceFile }) as CostItem
  const question = (c: CostItem) => <InterestQuestion loanLabel="Kauf" year={2026} candidates={[c]} hasStatement={false} loanFiles={[{ file: 'a.pdf', year: 2025, originalName: 'Auszug.pdf', inUse: true }]} chosen={{ ids: [c.id], receipt: false }} setChosen={() => undefined} />
  const { rerender } = render(question(cost('alt', 'a.pdf')))
  expect(screen.queryByText(/beim Darlehen ablegen/)).toBeNull()
  rerender(question(cost('neu', 'b.pdf')))
  expect(screen.getByText(/beim Darlehen ablegen/)).toBeTruthy()
})
