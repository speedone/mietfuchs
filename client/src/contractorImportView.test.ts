import { expect, test } from 'vitest'
import type { ContractorImportRow } from '../../shared/contractorImport.ts'
import { answerAll, answerOptions, answerValue, importSummaryText, rowBadge, shownImportRows, withAnswer, withColumn } from './contractorImportView'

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

test('#1277 keine alte Antwort legt einen Doppeleintrag still an', () => {
  const rows = [row(2), row(3)]
  // „Alle neuen anlegen“ nimmt nur das Auslassen zurück; „anlegen“ ist bei einer neuen Zeile keine Antwort, die später nachwirkt
  expect(answerAll(rows, 'new', 'create', { 2: 'skip', 3: 'skip', 9: 'fill' })).toEqual({ 9: 'fill' })
  expect(withAnswer({ 2: 'skip' }, row(2), 'create')).toEqual({})
  expect(withAnswer({}, similar, 'create')).toEqual({ 3: 'create' })
  expect(withAnswer({ 3: 'create' }, similar, '')).toEqual({})
  const columns = [{ name: 'A', sample: null, target: 'name' as const }, { name: 'B', sample: null, target: null }]
  expect(withColumn({ header: true, answers: { 2: 'create' } }, { columns }, 1, 'note')).toEqual({ header: true, columns: ['name', 'note'], answers: {} })
})

test('#1277 gleicher Name, andere Anschrift: die Wahl nennt den Namen, unter dem angelegt würde', () => {
  const second = row(4, { name: 'Hans Müller', kind: 'repeated', action: null, createAs: 'Hans Müller (München)' })
  expect(answerOptions(second).map((o) => [o.value, o.label])).toEqual([['', 'Bitte wählen'], ['create', 'Als „Hans Müller (München)“ anlegen'], ['skip', 'Auslassen']])
  expect(answerOptions({ ...second, createAs: 'Hans Müller' }).map((o) => o.label)).toEqual(['Bitte wählen', 'Anlegen', 'Auslassen'])
  expect(answerOptions({ ...second, createAs: undefined })).toEqual([])
  expect(rowBadge(second, '').text).toBe('gleicher Name')
  const known = row(5, { name: 'Hans Müller', kind: 'known', action: null, createAs: 'Hans Müller (München)' })
  expect(answerOptions(known).map((o) => o.label)).toEqual(['Bitte wählen', 'Als „Hans Müller (München)“ zusätzlich anlegen', 'Nichts ändern'])
  expect(rowBadge(row(6, { kind: 'heading', action: null }), '').text).toBe('Spaltennamen')
})

test('#1277 die Sammelwahl ergänzt nichts, wo eine vorhandene Angabe abweicht', () => {
  const same = row(2, { kind: 'fill', action: null, targets: [{ id: 'c1', name: 'F2', fields: ['Telefon'] }] })
  const other = row(3, { kind: 'fill', action: null, differs: true, targets: [{ id: 'c2', name: 'F3', fields: ['Telefon'] }] })
  expect(answerAll([same, other], 'fill', 'fill', {})).toEqual({ 2: 'fill' })
  expect(answerOptions(other).map((o) => o.value)).toEqual(['', 'fill:c2', 'skip'])
  expect(rowBadge(other, '').text).toBe('weicht vom Verzeichnis ab')
})

test('#1277 heißt die erste Zeile wie eine Spalte, ist nichts vorausgewählt und die Sammelwahl lässt sie aus', () => {
  const first = row(1, { name: 'Firma', action: null, asks: true })
  expect(answerOptions(first).map((o) => o.value)).toEqual(['', 'create', 'skip'])
  expect(answerValue(first, {})).toBe('')
  expect(withAnswer({}, first, 'create')).toEqual({ 1: 'create' })
  expect(answerAll([first, row(2)], 'new', 'skip', {})).toEqual({ 2: 'skip' })
  expect(rowBadge(first, '').text).toBe('Überschrift?')
})
