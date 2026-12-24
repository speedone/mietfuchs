import { expect, test } from 'vitest'
import type { ContractorImportRow } from '../../shared/contractorImport.ts'
import { answerAll, answerOptions, answerValue, importSummaryText, rowBadge, shownImportRows, withColumn } from './contractorImportView'

const row = (line: number, over: Partial<ContractorImportRow> = {}): ContractorImportRow => ({ line, name: `F${line}`, kind: 'new', action: 'create', details: [], targets: [], notes: [], ...over })
const similar = row(3, { kind: 'similar', action: null, targets: [{ id: 'c1', name: 'Klar', fields: ['Telefon', 'E-Mail'] }] })

test('#1277 Wahl je Zeile: der gezeigte Wert ist immer einer der Einträge', () => {
  expect(answerValue(row(2), {})).toBe('create')
  expect(answerValue(similar, {})).toBe('')
  expect(answerValue(similar, { 3: 'fill:c1' })).toBe('fill:c1')
  expect(answerValue(similar, { 3: 'fill:weg' })).toBe('')
  expect(answerOptions(similar).map((o) => o.label)).toEqual(['Bitte wählen', 'Zusätzlich anlegen', 'Bei „Klar“ ergänzen: Telefon und E-Mail', 'Auslassen'])
  expect(answerOptions(row(4, { kind: 'known', action: null }))).toEqual([])
  expect(rowBadge(similar, '').text).toBe('möglicher Doppeleintrag')
  expect(rowBadge(similar, 'skip').text).toBe('wird ausgelassen')
})

test('#1277 Sammelwahl lässt mögliche Doppeleinträge in Ruhe; eine Spalte zu ändern behält die übrigen', () => {
  expect(answerAll([row(2), similar, row(5, { kind: 'fill' })], 'new', 'skip', { 3: 'create' })).toEqual({ 2: 'skip', 3: 'create' })
  const columns = [{ name: 'A', sample: null, target: 'name' as const }, { name: 'B', sample: null, target: null }]
  expect(withColumn({ answers: {} }, { columns }, 1, 'note').columns).toEqual(['name', 'note'])
})

test('#1277 Sätze und Kürzung: Zeilen mit Befund stehen immer da', () => {
  expect(importSummaryText({ total: 4, create: 1, fill: 2, undecided: 1, rejected: 0 }))
    .toBe('Von 4 Zeilen: 1 Dienstleister wird angelegt, bei 2 Dienstleistern werden Angaben ergänzt. 1 Zeile wartet auf Ihre Wahl und bleibt sonst aus. Gespeichert wird erst mit „Einlesen“.')
  const rows = [...Array.from({ length: 5 }, (_, i) => row(i + 2)), row(9, { notes: ['PLZ'] }), similar]
  expect(shownImportRows(rows, 2)).toMatchObject({ hidden: 3, rows: [{ line: 2 }, { line: 3 }, { line: 9 }, { line: 3 }] })
})
