// Worte und Beschriftungen von „Zahlungen einlesen“ (#1024); das Gemeinsame steht in tableImportView.ts.
import type { PaymentImportQuestion } from '../../shared/paymentImport.ts'
import type { ImportWords } from './tableImportView'

export const PAYMENT_WORDS: ImportWords = { credit: 'Als Auszahlung (Minus)', plain: 'Als Eingang', heading: 'keine Zahlung', one: 'Zahlung', many: 'Zahlungen' }

export function paymentQuestionLabel(q: PaymentImportQuestion): string {
  switch (q.field) {
    case 'sign': return 'Die meisten Beträge haben ein Minus. Was sind sie?'
    case 'amountStyle': return `Wie sind Beträge wie „${q.text}“ zu lesen?`
    case 'dateOrder': return `Wie sind Daten wie „${q.text}“ zu lesen?`
    case 'tenancy': return q.text === '' ? 'Mieter der Zeilen ohne Angabe' : `Mieter für „${q.text}“`
    case 'kind': return q.text === '' ? 'Zahlungsart der Zeilen ohne Angabe' : `Zahlungsart für „${q.text}“`
    case 'purposeKind': return q.text === '' ? 'Zahlungsart der Zeilen mit anderem Verwendungszweck' : `Zahlungsart, wenn im Verwendungszweck „${q.text}“ steht`
    case 'purposeMonth': return 'Der Verwendungszweck nennt einen Monat. Gilt die Miete dafür?'
    case 'property': return q.text === '' ? 'Zeilen ohne Objekt' : `Objekt „${q.text}“`
  }
}
