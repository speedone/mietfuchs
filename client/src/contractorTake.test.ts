import { expect, test } from 'vitest'
import type { Contractor, ContractorList } from '../../shared/types.ts'
import { doubtNote, doubtText, isDoubtful, takeBody, takeRows, takeState, toggleAll } from './contractorTake'

const contractor = (id: string, name: string, over: Partial<Contractor> = {}): Contractor =>
  ({ id, name, trade: null, contactPerson: null, address: null, phone: null, emergencyPhone: null, email: null, customerNumber: null, note: null, ...over })
const list: ContractorList = { contractors: [contractor('c1', 'Müller GmbH')], suggestions: ['Dach Meier', 'Fa. Müller', 'Hans Müller'], vendors: ['Stadtwerke', 'Klar AG', 'Klar'] }

test('#1277 mögliche Doppeleinträge gegen das Verzeichnis und in der Liste; gleicher Nachname ist keiner', () => {
  const rows = takeRows(list)
  expect(rows.map((r) => [r.name, r.source, isDoubtful(r)])).toEqual([
    ['Dach Meier', 'work', false], ['Fa. Müller', 'work', true], ['Hans Müller', 'work', false], ['Stadtwerke', 'invoice', false], ['Klar AG', 'invoice', true], ['Klar', 'invoice', true],
  ])
  expect(doubtText(rows[1]!)).toBe('Im Verzeichnis steht schon „Müller GmbH“. Ankreuzen legt „Fa. Müller“ zusätzlich an.')
  expect(doubtText(rows[4]!)).toContain('Ähnlich in dieser Liste: „Klar“.')
  expect(doubtNote(rows)).toBe('3 mögliche Doppeleinträge wählen Sie einzeln.')
})

test('#1277 „Alle auswählen“ nimmt nur Zeilen ohne Zweifel; einzeln Angekreuztes bleibt und geht mit Bestätigung', () => {
  const rows = takeRows(list)
  expect(takeState(rows, new Set())).toBe('none')
  const some = new Set(['fa. müller'])
  expect(takeState(rows, some)).toBe('some')
  const all = toggleAll(rows, some)
  expect(takeState(rows, all)).toBe('all')
  expect(takeBody(rows, all)).toEqual({ create: [{ name: 'Dach Meier' }, { name: 'Fa. Müller', despiteSimilar: true }, { name: 'Hans Müller' }, { name: 'Stadtwerke' }], fill: [] })
  expect([...toggleAll(rows, all)]).toEqual(['fa. müller'])
})
