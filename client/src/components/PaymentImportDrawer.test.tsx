// @vitest-environment jsdom
// „Zahlungen einlesen“ (#1024) im gerenderten Zustand: Mieter wählen, Gründe der Ablehnung, Meldung danach.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { PaymentImportDecisions, PaymentImportPreview, PaymentImportQuestion } from '../../../shared/paymentImport.ts'
import { paymentQuestionLabel } from '../paymentImportView'
import PaymentImportDrawer from './PaymentImportDrawer'
import { UIProvider } from './feedback'

const question = (field: PaymentImportQuestion['field'], text: string): PaymentImportQuestion =>
  ({ id: `${field}:x`, field, text, rows: 1, firstLine: 3, options: [{ value: 't2', label: 'Hans Alt, OG (seit 01.01.2020)' }], suggestion: 't2', hint: null, answer: null })
const PREVIEW: PaymentImportPreview = {
  header: true, headerLine: null, notices: [], problem: null, ready: true, token: 't1', remark: 'Das Mietkonto des Objekts beginnt früher.',
  summary: { total: 4, create: 1, fill: 0, amountCents: 85000, undecided: 2, left: 0, rejected: 1 },
  columns: [{ name: 'Name', sample: 'Alt', target: 'tenant' }], questions: [question('tenancy', 'Alt')],
  rows: [
    { line: 2, kind: 'new', action: 'create', description: 'Erika Muster', date: '2025-01-03', tenancy: 'Erika Muster, EG (seit 01.01.2020)', type: 'rent', month: 'Januar 2025', amountCents: 85000, details: [], notes: [] },
    { line: 3, kind: 'open', action: null, description: 'Alt', date: '2025-01-03', tenancy: null, type: 'rent', month: null, amountCents: 80000, details: [], notes: [] },
    { line: 4, kind: 'doubt', action: null, credit: true, description: 'Erika Muster', date: '2025-01-03', tenancy: 'Erika Muster, EG (seit 01.01.2020)', type: 'settlement', month: null, amountCents: 4000, details: [], notes: ['Haben Sie das Geld ausgezahlt?'] },
    { line: 5, kind: 'rejected', action: null, description: 'Erika Muster', date: null, tenancy: null, type: null, month: null, amountCents: null, details: [], notes: ['Der Betrag fehlt.'] },
  ],
}
let sent: { url: string; decisions: PaymentImportDecisions }[]
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url, decisions: JSON.parse(String((init.body as FormData).get('decisions'))) as PaymentImportDecisions })
    return json(url.includes('/plan') ? PREVIEW : { ok: true, created: 1, sentence: 'Eine Zahlung aus einer Tabelle eingelesen.', rejected: 'Eine Zeile lässt sich nicht einlesen. Zeile 5: Der Betrag fehlt.' })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('Vorschau nennt Mietverhältnis, Monat, Gründe und den Beginn des Mietkontos; die Meldung reicht die Gründe weiter', async () => {
  const onDone = vi.fn()
  render(<UIProvider><PaymentImportDrawer propertyId="p2" onClose={vi.fn()} onDone={onDone} /></UIProvider>)
  fireEvent.change(screen.getByLabelText('CSV-Datei mit Zahlungen'), { target: { files: [new File(['x'], 'z.csv', { type: 'text/csv' })] } })
  const table = await screen.findByRole('table', { name: 'Vorschau der Zahlungen' })
  for (const text of ['wird eingelesen', 'Rückfrage oben offen', 'abgelehnt', 'Miete für Januar 2025']) expect(within(table).getByText(text)).toBeTruthy()
  expect(screen.getByText(/^Eine Zeile lässt sich nicht einlesen\. Zeile 5: Der Betrag fehlt\./)).toBeTruthy()
  expect(screen.getByText('Das Mietkonto des Objekts beginnt früher.')).toBeTruthy()
  expect(within(within(table).getByRole('combobox', { name: 'Zeile 4, Erika Muster' })).getByText('Als Auszahlung (Minus) einlesen')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Mieter für „Alt“'), { target: { value: 't2' } })
  await waitFor(() => expect(sent.at(-1)?.decisions.values).toEqual({ 'tenancy:x': 't2' }))
  const button = screen.getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringMatching(/^Eine Zahlung .*Rückgängig/), expect.stringMatching(/Zeile 5/)))
  expect(sent.at(-1)?.url).toBe('/api/import/payments?property=p2')
})

test('jede Rückfrage hat ihre Beschriftung', () => {
  expect((['kind', 'purposeKind', 'property', 'dateOrder'] as const).map((f) => paymentQuestionLabel(question(f, 'X')))).toEqual(['Zahlungsart für „X“', 'Zahlungsart, wenn im Verwendungszweck „X“ steht', 'Objekt „X“', 'Wie sind Daten wie „X“ zu lesen?'])
  expect(paymentQuestionLabel(question('purposeKind', ''))).toBe('Zahlungsart der Zeilen mit anderem Verwendungszweck')
  expect(paymentQuestionLabel(question('tenancy', ''))).toBe('Mieter der Zeilen ohne Angabe')
})
