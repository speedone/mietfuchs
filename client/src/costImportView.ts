// Worte und Beschriftungen von „Kosten einlesen“ (#1024); das Gemeinsame steht in tableImportView.ts.
import type { CostImportQuestion } from '../../shared/costImport.ts'
import type { ImportWords } from './tableImportView'

export const COST_WORDS: ImportWords = { credit: 'Als Gutschrift', plain: 'Als Kosten', heading: 'keine Rechnung', one: 'Rechnung', many: 'Rechnungen' }
export function questionLabel(q: CostImportQuestion): string {
  if (q.field === 'sign') return 'Was bedeuten Beträge mit Minus?'
  if (q.field === 'amountStyle') return `Wie sind Beträge wie „${q.text}“ zu lesen?`
  if (q.field === 'dateOrder') return `Wie sind Daten wie „${q.text}“ zu lesen?`
  if (q.field === 'category') return q.text === '' ? 'Kostenart der Zeilen ohne Angabe' : `Kostenart für „${q.text}“`
  if (q.field === 'property') return q.text === '' ? 'Zeilen ohne Objekt' : `Objekt „${q.text}“`
  return q.text === '' ? 'Abrechnungszeitraum der Zeilen ohne Angabe' : `Abrechnungszeitraum für „${q.text}“`
}
