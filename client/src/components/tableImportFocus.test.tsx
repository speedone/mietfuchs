// @vitest-environment jsdom
// Einlesen einer Tabelle: Die Sammelknöpfe verschwinden mit der Antwort; der Fokus darf dabei nicht auf die Seite fallen (#1615).
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { UnitImportRow } from '../../../shared/unitImport.ts'
import { UIProvider } from './feedback'
import UnitImportDrawer from './UnitImportDrawer'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const row = (line: number, patch: Partial<UnitImportRow> = {}): UnitImportRow => ({ line, kind: 'doubt', action: null, description: `Platz ${line}`, amountCents: null, details: [], notes: [], noArea: true, areaM2: 0, unitKind: null, usage: null, ...patch })

test.each([
  ['Alle 2 Zeilen mit 0 m² trotzdem einlesen', [row(2), row(3)]],
  ['Alle 2 fraglichen Zeilen auslassen', [row(2), row(3)]],
  ['Alle 2 vielleicht schon erfassten zusätzlich einlesen', [row(2, { kind: 'similar', noArea: undefined }), row(3, { kind: 'similar', noArea: undefined })]],
])('Nach „%s“ steht der Fokus auf der Zusammenfassung', async (name, rows) => {
  const summary = { total: 2, create: 0, fill: 0, amountCents: 0, undecided: 2, left: 0, rejected: 0 }
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ header: true, headerLine: 1, notices: [], columns: [], problem: null, questions: [], remark: null, rows, summary, ready: false, token: 't' }), { status: 200, headers: { 'content-type': 'application/json' } }))
  render(<UIProvider><UnitImportDrawer propertyId="h" onClose={() => {}} onDone={() => {}} /></UIProvider>)
  fireEvent.change(screen.getByLabelText('CSV-Datei mit Wohnungen'), { target: { files: [new File(['x'], 'w.csv')] } })
  const button = await screen.findByRole('button', { name })
  button.focus()
  fireEvent.click(button)
  await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull())
  expect(document.activeElement?.id).toBe('units-import-why')
  expect(document.activeElement?.getAttribute('role')).toBe('status')
})
