// „Kosten einlesen“ (#1024) ohne DOM: Antworten und Sätze
import { expect, test } from 'vitest'
import type { CostImportQuestion, CostImportRow } from '../../shared/costImport.ts'
import { COST_WORDS, questionLabel } from './costImportView'
import { answerOptions, answerValue, importSummaryText, NO_CHOICES, questionHint, rowBadge, shownImportRows, skipWaiting, suggestionCount, takeNoArea, takeSimilar, withAnswer, withColumn, withSuggestions, withValue } from './tableImportView'

const row = (line: number, kind: CostImportRow['kind'], more: Partial<CostImportRow> = {}): CostImportRow =>
  ({ line, kind, action: kind === 'new' ? 'create' : null, description: 'Wartung', category: 'Aufzug', amountCents: 100, periods: [], key: 'area', details: [], notes: [], ...more })
const question = (id: string, suggestion: string | null, answer: string | null = null): CostImportQuestion =>
  ({ id, field: 'category', text: 'Müll', rows: 2, firstLine: 3, options: [{ value: 'Müllabfuhr', label: 'Müllabfuhr' }, { value: 'skip', label: 'Nicht einlesen' }], suggestion, hint: null, answer })

test('eine andere Antwort zur Tabelle nimmt Bestätigungen einzelner Zeilen zurück, Auslassen bleibt', () => {
  const before = { values: { a: 'x' }, answers: { 2: 'create', 3: 'skip', 4: 'credit' } as const }
  expect(withValue(before, 'b', 'y')).toEqual({ values: { a: 'x', b: 'y' }, answers: { 3: 'skip' } })
  expect(withValue(before, 'a', '').values).toEqual({})
  expect(withColumn<string>(before, { columns: [{ target: 'note' }] }, 0, null)).toEqual({ values: { a: 'x' }, answers: {}, columns: [null] })
})

test('Vorschläge trägt nur der Knopf ein, und nur wo noch keine Antwort steht', () => {
  const questions = [question('a', 'Müllabfuhr'), question('b', null), question('c', 'Müllabfuhr', 'skip')]
  expect(suggestionCount(questions)).toBe(1)
  expect(withSuggestions(NO_CHOICES, questions).values).toEqual({ a: 'Müllabfuhr' })
  expect([questionLabel(questions[0]!), questionHint(questions[0]!)]).toEqual(['Kostenart für „Müll“', '2 Zeilen, zuerst Zeile 3. Vorschlag: Müllabfuhr.'])
})

test('je Zeile: Gutschrift nur bei Zweifel am Vorzeichen; auf einmal geht nur das Auslassen', () => {
  expect(answerOptions(row(2, 'doubt', { credit: true }), COST_WORDS).map((o) => o.value)).toEqual(['', 'credit', 'create', 'skip'])
  expect(answerOptions(row(2, 'similar')).map((o) => o.label)).toEqual(['Bitte wählen', 'Zusätzlich einlesen', 'Auslassen'])
  for (const kind of ['known', 'open', 'rejected', 'other', 'left', 'heading'] as const) expect(answerOptions(row(2, kind))).toEqual([])
  expect(withAnswer({ 2: 'skip' }, row(2, 'new'), 'create')).toEqual({})
  expect(skipWaiting([row(2, 'new'), row(3, 'similar'), row(4, 'doubt'), row(5, 'open')], { 4: 'create' })).toEqual({ 3: 'skip', 4: 'create' })
  expect(answerValue(row(2, 'similar'), { 2: 'credit' })).toBe('')
  expect(rowBadge(row(2, 'similar'), 'skip', COST_WORDS).text).toBe('wird ausgelassen')
})

test('der Satz nennt Summe, Offenes, Ausgelassenes und Abgelehntes; Zeilen mit Befund stehen immer da', () => {
  expect(importSummaryText({ total: 5, create: 2, fill: 0, amountCents: 12345, undecided: 1, left: 1, rejected: 1 }, COST_WORDS)).toMatch(/^Von 5 Zeilen: 2 Rechnungen werden eingelesen, zusammen 123,45\s€\. 1 Zeile wartet auf Ihre Wahl\. 1 Zeile bleibt aus\./)
  const rows = [row(2, 'new'), row(3, 'new'), row(4, 'rejected'), row(5, 'known', { notes: ['Genau so schon erfasst.'] }), row(6, 'new', { notes: ['x'] })]
  expect([shownImportRows(rows, 1).rows.map((r) => r.line), shownImportRows(rows, 1).hidden]).toEqual([[2, 4, 6], 2])
})

test('zusätzlich einlesen geht gesammelt nur für vielleicht schon Erfasstes', () => {
  const rows = [row(2, 'similar'), row(3, 'doubt'), row(4, 'repeated'), row(5, 'similar', { credit: true }), row(6, 'similar')]
  expect(takeSimilar(rows, { 6: 'skip' })).toEqual({ 2: 'create', 6: 'skip' })
})

test('mit 0 m² einlesen geht gesammelt nur für Zeilen, die allein deshalb warten (#1615)', () => {
  const rows = [row(2, 'doubt', { noArea: true }), row(3, 'doubt'), row(4, 'similar'), row(5, 'doubt', { noArea: true }), row(6, 'doubt', { noArea: true })]
  expect(takeNoArea(rows, { 6: 'skip' })).toEqual({ 2: 'create', 5: 'create', 6: 'skip' })
})
