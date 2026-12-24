// Worte und Beschriftungen von „Wohnungen einlesen“ (#1019); das Gemeinsame steht in tableImportView.ts.
import type { UnitImportQuestion } from '../../shared/unitImport.ts'
import type { ImportWords } from './tableImportView'

export const UNIT_WORDS: ImportWords = { credit: '', plain: '', heading: 'keine Wohnung', one: 'Wohnung', many: 'Wohnungen', sum: false }

export function unitQuestionLabel(q: UnitImportQuestion): string {
  switch (q.field) {
    case 'kind': return `Was ist „${q.text}“?`
    case 'usage': return q.text === '' ? 'Nutzung der Zeilen ohne Angabe' : `Nutzung für „${q.text}“`
    case 'property': return q.text === '' ? 'Zeilen ohne Objekt' : `Objekt „${q.text}“`
    case 'parkingArea': return 'Stellplätze und Lager mit Fläche'
  }
}
