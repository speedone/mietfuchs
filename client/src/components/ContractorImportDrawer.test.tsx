// @vitest-environment jsdom
// „Dienstleister einlesen“ (#1277) im gerenderten Zustand: Vorschau, Wahl je Zeile, Spalten, veralteter Stand.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ContractorImportDecisions, ContractorImportPreview } from '../../../shared/contractorImport.ts'
import ContractorImportDrawer from './ContractorImportDrawer'
import { UIProvider } from './feedback'

const PREVIEW: ContractorImportPreview = {
  header: true, headerLine: null, notices: [{ level: 'warning', text: 'Mehrere Spalten sind ohne Ziel: „A“ und „B“.' }], problem: null, ready: true, token: 't1', summary: { total: 3, create: 1, fill: 0, undecided: 1, rejected: 1 },
  columns: [{ name: 'Firma', sample: 'Klar AG', target: 'name' }, { name: 'Rabatt', sample: '5 %', target: null }, { name: 'Leer', sample: null, target: null }],
  rows: [
    { line: 2, name: 'Klar AG', kind: 'new', action: 'create', details: [{ label: 'Telefon', value: '0351 1' }], targets: [], notes: [] },
    { line: 3, name: 'Fa. Müller', kind: 'similar', action: null, details: [], targets: [{ id: 'c1', name: 'Müller GmbH', fields: ['Telefon'] }], notes: ['Ähnlich wie „Müller GmbH“ im Verzeichnis.'] },
    { line: 4, name: '', kind: 'rejected', action: null, details: [], targets: [], notes: ['Der Name fehlt.'] },
  ],
}
let sent: { url: string; decisions: ContractorImportDecisions; token: FormDataEntryValue | null }[]
let reply: (url: string) => Response
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
beforeEach(() => {
  sent = []
  reply = (url) => json(url.endsWith('/plan') ? PREVIEW : { created: 1, filled: 0, sentence: 'Ein Dienstleister angelegt (aus einer Tabelle).' })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init.body as FormData
    sent.push({ url, decisions: JSON.parse(String(body.get('decisions'))) as ContractorImportDecisions, token: body.get('token') })
    return reply(url)
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const open = (onDone = vi.fn()) => {
  render(<UIProvider><ContractorImportDrawer onClose={vi.fn()} onDone={onDone} /></UIProvider>)
  const button = () => screen.getByRole('button', { name: 'Einlesen' }) as HTMLButtonElement
  return { onDone, button }
}
const pick = () => fireEvent.change(screen.getByLabelText('CSV-Datei mit Dienstleistern'), { target: { files: [new File(['x'], 'liste.csv', { type: 'text/csv' })] } })

test('Vorschau zeigt jede Zeile mit Befund; die Wahl plant neu, und „Einlesen“ schickt Wahl und Marke', async () => {
  const { onDone, button } = open()
  expect(button().disabled).toBe(true)
  pick()
  const table = await screen.findByRole('table', { name: 'Vorschau der Dienstleister' })
  for (const text of ['wird angelegt', 'möglicher Doppeleintrag', 'abgelehnt', 'Der Name fehlt.']) expect(within(table).getByText(text)).toBeTruthy()
  expect(screen.queryByLabelText('Leer')).toBeNull()
  expect(screen.getByText(/ohne Ziel: „A“ und „B“/)).toBeTruthy()
  fireEvent.change(within(table).getByRole('combobox', { name: 'Zeile 3, Fa. Müller' }), { target: { value: 'fill:c1' } })
  await waitFor(() => expect(sent.at(-1)?.decisions.answers).toEqual({ 3: 'fill:c1' }))
  await waitFor(() => expect(button().disabled).toBe(false))
  fireEvent.click(button())
  await waitFor(() => expect(onDone).toHaveBeenCalledWith(expect.stringMatching(/^Ein Dienstleister angelegt .*Rückgängig/)))
  expect(sent.at(-1)).toMatchObject({ url: '/api/import/contractors', token: 't1', decisions: { answers: { 3: 'fill:c1' } } })
})

test('Spalten: die Wahl schickt alle Ziele, und ein Mangel an den Spalten steht statt der Vorschau da', async () => {
  const { button } = open()
  pick()
  fireEvent.change(await screen.findByLabelText('Rabatt'), { target: { value: 'note' } })
  await waitFor(() => expect(sent.at(-1)?.decisions.columns).toEqual(['name', 'note', null]))
  reply = () => json({ ...PREVIEW, rows: [], ready: false, problem: 'Bitte wählen Sie, in welcher Spalte der Name oder die Firma steht.' })
  fireEvent.change(screen.getByLabelText('Firma'), { target: { value: '' } })
  await screen.findByText(/in welcher Spalte der Name/)
  expect(screen.queryByRole('table')).toBeNull()
  expect(button().disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Die erste Zeile enthält die Spaltennamen und wird nicht eingelesen' }))
  await waitFor(() => expect(sent.at(-1)?.decisions).toEqual({ header: false, answers: {} }))
})

test('veralteter Stand zeigt die neue Vorschau; eine unlesbare Datei ist ein Satz', async () => {
  const { onDone, button } = open()
  pick()
  await screen.findByRole('table')
  await waitFor(() => expect(button().disabled).toBe(false))
  reply = () => json({ error: 'Der Stand hat sich geändert.', preview: { ...PREVIEW, token: 't2' } }, 409)
  fireEvent.click(button())
  await screen.findByText('Der Stand hat sich geändert.')
  expect(onDone).not.toHaveBeenCalled()
  reply = () => json({ error: 'Die Datei ist leer.' }, 400)
  pick()
  await screen.findByText('Die Datei ist leer.')
  expect(screen.queryByRole('table')).toBeNull()
})
