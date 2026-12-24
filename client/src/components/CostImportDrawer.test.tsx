// @vitest-environment jsdom
// „Kosten einlesen“ (#1024) im gerenderten Zustand: Rückfragen zur Tabelle, Wahl je Zeile, veralteter Stand.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostImportDecisions, CostImportPreview } from '../../../shared/costImport.ts'
import CostImportDrawer from './CostImportDrawer'
import { UIProvider } from './feedback'

const PREVIEW: CostImportPreview = {
  header: true, headerLine: null, notices: [], vat: false, problem: null, ready: true, token: 't1', summary: { total: 3, create: 1, fill: 0, amountCents: 36500, undecided: 2, left: 0, rejected: 0 },
  columns: [{ name: 'Art', sample: 'Müll', target: 'category' }, { name: 'Betrag', sample: '10', target: 'amount' }],
  questions: [{ id: 'category:muell', field: 'category', text: 'Müll', rows: 1, firstLine: 3, options: [{ value: 'Müllabfuhr', label: 'Müllabfuhr' }, { value: 'skip', label: 'Nicht einlesen' }], suggestion: 'Müllabfuhr', hint: null, answer: null }],
  rows: [
    { line: 2, kind: 'new', action: 'create', description: 'Gebäude', category: 'Sach- und Haftpflichtversicherung', amountCents: 36500, periods: [{ label: '2024', amountCents: 18400 }, { label: '2025', amountCents: 18100 }], key: 'area', details: [{ label: 'Rechnungssteller', value: 'Muster AG' }], notes: [] },
    { line: 3, kind: 'open', action: null, description: 'Müll', category: null, amountCents: 1000, periods: [], key: null, details: [], notes: [] },
    { line: 4, kind: 'similar', action: null, description: 'Wartung', category: 'Aufzug', amountCents: 9000, periods: [{ label: '2025', amountCents: 9000 }], key: 'area', details: [], notes: ['Vielleicht schon erfasst: „Lift“ über 90,00 €.'] },
  ],
}
let sent: { url: string; decisions: CostImportDecisions; token: FormDataEntryValue | null }[]
let reply: (url: string) => Response
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
beforeEach(() => {
  sent = []
  reply = (url) => json(url.includes('/plan') ? PREVIEW : { ok: true, created: 1, sentence: 'Eine Kostenposition aus einer Tabelle eingelesen (2025).', rejected: null })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init.body as FormData
    sent.push({ url, decisions: JSON.parse(String(body.get('decisions'))) as CostImportDecisions, token: body.get('token') })
    return reply(url)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const open = (onDone = vi.fn()) => {
  render(<UIProvider><CostImportDrawer propertyId="p2" onClose={vi.fn()} onDone={onDone} /></UIProvider>)
  return { onDone, button: () => screen.getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement }
}
const pick = () => fireEvent.change(screen.getByLabelText('CSV-Datei mit Kosten'), { target: { files: [new File(['x'], 'kosten.csv', { type: 'text/csv' })] } })

test('Rückfrage und Wahl je Zeile planen neu; „Einlesen“ schickt Objekt, Antworten und Marke', async () => {
  const { onDone, button } = open()
  expect(button().disabled).toBe(true)
  pick()
  const table = await screen.findByRole('table', { name: 'Vorschau der Kosten' })
  for (const text of ['wird eingelesen', 'Rückfrage oben offen', 'vielleicht schon erfasst', /^Abrechnung 2024: 184,00/]) expect(within(table).getByText(text)).toBeTruthy()
  expect(within(screen.getByLabelText('Betrag')).queryByText('Enthaltene Umsatzsteuer')).toBeNull()
  fireEvent.change(screen.getByLabelText('Kostenart für „Müll“'), { target: { value: 'Müllabfuhr' } })
  await waitFor(() => expect(sent.at(-1)?.decisions.values).toEqual({ 'category:muell': 'Müllabfuhr' }))
  fireEvent.change(within(table).getByRole('combobox', { name: 'Zeile 4, Wartung' }), { target: { value: 'create' } })
  await waitFor(() => expect(sent.at(-1)?.decisions.answers).toEqual({ 4: 'create' }))
  await waitFor(() => expect(button().disabled).toBe(false))
  fireEvent.click(button())
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringMatching(/^Eine Kostenposition .*Rückgängig/), null))
  expect(sent.at(-1)).toMatchObject({ url: '/api/import/costs?property=p2', token: 't1' })
})

test('veralteter Stand zeigt die neue Vorschau; ein Mangel an den Spalten und eine unlesbare Datei sind Sätze', async () => {
  const { onDone, button } = open()
  pick()
  await screen.findByRole('table')
  await waitFor(() => expect(button().disabled).toBe(false))
  reply = () => json({ error: 'Der Stand hat sich geändert.', preview: { ...PREVIEW, token: 't2' } }, 409)
  fireEvent.click(button())
  await screen.findByText('Der Stand hat sich geändert.')
  expect(onDone).not.toHaveBeenCalled()
  reply = () => json({ ...PREVIEW, rows: [], questions: [], ready: false, problem: 'Bitte wählen Sie, in welcher Spalte der Betrag steht.' })
  fireEvent.change(screen.getByLabelText('Betrag'), { target: { value: '' } })
  await screen.findByText(/in welcher Spalte der Betrag/)
  expect(button().disabled).toBe(true)
  reply = () => json({ error: 'Die Datei ist leer.' }, 400)
  pick()
  await screen.findByText('Die Datei ist leer.')
  expect(screen.queryByRole('table')).toBeNull()
})
