// @vitest-environment jsdom
// Karte „Darlehen“ (#1148, Schritt 3): anlegen ohne und mit Aufteilung, Jahreswert mit Auszug, Entfernen mit Rückfrage.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Loan, Property } from '../../../shared/types.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import LoansCard from './LoansCard'

vi.setConfig({ testTimeout: 30000 })
const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const saved: Loan = {
  id: 'l1', label: 'Kauf', lender: null, iban: null, amountCents: 10_000_000, paidOutOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: 'a', unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [],
  files: [{ file: 'v.pdf', year: null, originalName: 'Vertrag.pdf', inUse: false }],
}
type Call = { method: string; url: string; body: unknown }
let calls: Call[]
let loans: Loan[]
beforeEach(() => {
  calls = []
  loans = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = url.split('?')[0] ?? ''
    if (method !== 'GET') calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const year = /^\/api\/loans\/l1\/years\/(\d+)$/.exec(path)
    const answer: unknown = path === '/api/properties' ? [house('a', 'Haus A'), house('b', 'Haus B')]
      : path === '/api/units' ? (url.includes('property=b') ? [{ id: 'b1', propertyId: 'b', name: 'EG', areaM2: 50, participates: true }] : [])
        : path === '/api/upload' ? { file: 'neu.pdf' }
          : path === '/api/loans' && method === 'GET' ? loans
            : year ? { ...saved, years: [{ year: Number(year[1]), interestCents: 0, principalCents: null, balanceCents: null }] }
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
