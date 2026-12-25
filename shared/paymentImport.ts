// Zahlungen aus einer CSV-Datei einlesen (#1024): was Server (tableImport/paymentImport.ts) und Fenster (PaymentImportDrawer.tsx) teilen.
import type { ImportDecisions, ImportPreview, ImportQuestion, ImportRow } from './tableImport.ts'

export const PAYMENT_IMPORT_COLUMNS = [
  { id: 'date', label: 'Datum der Zahlung' }, { id: 'tenant', label: 'Mieter' }, { id: 'unit', label: 'Wohnung' }, { id: 'amount', label: 'Betrag' }, { id: 'kind', label: 'Zahlungsart' },
  { id: 'month', label: 'Für Monat' }, { id: 'purpose', label: 'Verwendungszweck' }, { id: 'property', label: 'Objekt' }, { id: 'note', label: 'Notiz' },
] as const
export type PaymentImportColumn = (typeof PAYMENT_IMPORT_COLUMNS)[number]['id']
// Eine Kaution ist eine Kautionsbuchung und nie eine Zahlung im Mietkonto
export type PaymentImportType = 'rent' | 'deposit' | 'settlement'
export const PAYMENT_IMPORT_LABELS: Readonly<Record<PaymentImportType, string>> = { rent: 'Miete', deposit: 'Kaution', settlement: 'Abrechnung (Nachzahlung oder Guthaben)' }

export type PaymentImportDecisions = ImportDecisions<PaymentImportColumn>
export type PaymentImportQuestion = ImportQuestion<'tenancy' | 'kind' | 'purposeKind' | 'purposeMonth' | 'property' | 'dateOrder' | 'amountStyle' | 'sign'>
export type PaymentImportRow = ImportRow & {
  date: string | null
  tenancy: string | null
  type: PaymentImportType | null
  // Für welchen Monat die Miete bestimmt ist („März 2025“); `null`: ohne Bestimmung
  month: string | null
}
// `remark`: Was das Einlesen am Beginn des Mietkontos ändert
export type PaymentImportPreview = ImportPreview<PaymentImportColumn, PaymentImportQuestion['field'], PaymentImportRow> & { remark: string | null }
