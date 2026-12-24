import { expect, test } from 'vitest'
import type { DocumentArchiveResult } from '../../shared/types.ts'
import { resultText, runningText } from './documentArchiveView'

const result = (r: Partial<DocumentArchiveResult>): DocumentArchiveResult => ({ at: '2026-12-24T08:00:00.000Z', auto: false, taken: 0, stuck: 0, matched: 0, deleted: 0, refused: [], notes: [], cancelled: false, error: null, ...r })

test('Ergebnis eines Laufs: Einzahl, Mehrzahl, nichts Neues; ein Fehler steht für sich', () => {
  // Alles hängt noch fest: Das sagt der Hinweis, „nichts Neues“ wäre falsch
  expect(resultText(result({ stuck: 2 }))).toBe('')
  expect(resultText(result({ taken: 1 }))).toBe('1 Beleg liegt neu im Eingang.')
  expect(resultText(result({ taken: 3, matched: 1 }))).toBe('3 Belege liegen neu im Eingang. 1 Dokument gab es in Mietfuchs schon.')
  expect(resultText(result({}))).toBe('Es gab nichts Neues.')
  expect(resultText(result({ error: 'weg' }))).toBe('')
  expect(resultText(result({ cancelled: true }))).toBe('')
  expect(runningText({ auto: false, done: 0, total: null })).toBe('Mietfuchs fragt Paperless-ngx …')
})
