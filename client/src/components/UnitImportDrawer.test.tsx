// @vitest-environment jsdom
// „Wohnungen einlesen“ (#1019) im gerenderten Zustand: Vorhandenes bleibt ohne Wahl, „Leeres ergänzen“ geht mit, ohne Beträge.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { UnitImportDecisions, UnitImportPreview, UnitImportQuestion } from '../../../shared/unitImport.ts'
import { unitQuestionLabel } from '../unitImportView'
import { UIProvider } from './feedback'
import UnitImportDrawer from './UnitImportDrawer'

const preview = (fill: boolean): UnitImportPreview => ({
  header: true, headerLine: null, notices: [], problem: null, ready: true, token: 't1', remark: 'Prüfen Sie, dass keine doppelt ist.', questions: [],
  summary: { total: 2, create: 1, fill: fill ? 1 : 0, amountCents: 0, undecided: 0, left: fill ? 0 : 1, rejected: 0 }, columns: [{ name: 'Name', sample: 'EG', target: 'name' }],
  rows: [
    { line: 2, kind: 'new', action: 'create', description: 'OG', amountCents: null, areaM2: 70.5, unitKind: 'wohnung', usage: 'vermietet', details: [], notes: [] },
    { line: 3, kind: 'existing', action: fill ? 'fill' : null, description: 'EG', amountCents: null, areaM2: 60, unitKind: null, usage: 'eigen', details: [], notes: ['Schon angelegt; leer ist dort noch: Etage „EG“.'] },
  ],
})
let sent: UnitImportDecisions[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    const decisions = JSON.parse(String((init.body as FormData).get('decisions'))) as UnitImportDecisions
    sent.push(decisions)
    return new Response(JSON.stringify(preview(decisions.answers['3'] === 'fill')), { headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('Vorhandenes bleibt, bis „Leeres ergänzen“ gewählt ist', async () => {
  render(<UIProvider><UnitImportDrawer propertyId="p1" onClose={vi.fn()} onDone={vi.fn()} /></UIProvider>)
  fireEvent.change(screen.getByLabelText('CSV-Datei mit Wohnungen'), { target: { files: [new File(['x'], 'w.csv', { type: 'text/csv' })] } })
  const table = await screen.findByRole('table', { name: 'Vorschau der Wohnungen' })
  for (const text of ['70,5 m²', 'Wohnung, vermietet', 'wird eingelesen', 'schon erfasst']) expect(within(table).getByText(text)).toBeTruthy()
  expect(screen.getByText('Von 2 Zeilen: 1 Wohnung wird eingelesen. 1 Zeile bleibt aus. Gespeichert wird erst mit „Einlesen“.')).toBeTruthy()
  expect(screen.getByText('Prüfen Sie, dass keine doppelt ist.')).toBeTruthy()
  const choice = within(table).getByRole('combobox', { name: 'Zeile 3, EG' }) as HTMLSelectElement
  expect(choice.value).toBe('')
  fireEvent.change(choice, { target: { value: 'fill' } })
  expect(await within(table).findByText('wird ergänzt')).toBeTruthy()
  expect(sent.at(-1)?.answers).toEqual({ 3: 'fill' })
  await waitFor(() => expect(screen.getByText(/1 Wohnung wird eingelesen\. 1 vorhandene wird ergänzt\./)).toBeTruthy())
})

test('jede Rückfrage hat ihre Beschriftung', () => {
  const q = (field: UnitImportQuestion['field'], text: string) => unitQuestionLabel({ id: 'x', field, text, rows: 1, firstLine: 2, options: [], suggestion: null, hint: null, answer: null })
  expect([q('kind', 'X'), q('usage', ''), q('property', 'X'), q('parkingArea', '')]).toEqual(['Was ist „X“?', 'Nutzung der Zeilen ohne Angabe', 'Objekt „X“', 'Stellplätze und Lager mit Fläche'])
})
