// Kosten aus einer CSV-Datei einlesen (#1024): was Server (tableImport/costImport.ts) und Fenster (CostImportDrawer.tsx) teilen.
import type { ImportDecisions, ImportPreview, ImportQuestion, ImportRow } from './tableImport.ts'
import type { CostKey } from './types.ts'

export const COST_IMPORT_COLUMNS = [
  { id: 'invoiceDate', label: 'Rechnungsdatum' }, { id: 'period', label: 'Zeitraum oder Jahr' }, { id: 'serviceFrom', label: 'Zeitraum von' }, { id: 'serviceTo', label: 'Zeitraum bis' },
  { id: 'category', label: 'Kostenart' }, { id: 'description', label: 'Beschreibung' }, { id: 'vendor', label: 'Rechnungssteller' }, { id: 'amount', label: 'Betrag (brutto)' },
  { id: 'labor35a', label: 'Lohnanteil § 35a' }, { id: 'inputVat', label: 'Enthaltene Umsatzsteuer' }, { id: 'paidOn', label: 'Bezahlt am' }, { id: 'property', label: 'Objekt' }, { id: 'note', label: 'Notiz' },
] as const
export type CostImportColumn = (typeof COST_IMPORT_COLUMNS)[number]['id']

export type CostImportDecisions = ImportDecisions<CostImportColumn>
export type CostImportQuestion = ImportQuestion<'category' | 'period' | 'property' | 'dateOrder' | 'amountStyle' | 'sign'>
export type CostImportRow = ImportRow & {
  category: string | null
  // Der Abrechnungszeitraum, bei einer geteilten Rechnung mehrere mit ihrem Anteil
  periods: { label: string; amountCents: number }[]
  key: CostKey | null
}
// `vat`: Ob es Mieter mit Umsatzsteuer gibt; sonst fehlt das Ziel „Enthaltene Umsatzsteuer“
export type CostImportPreview = ImportPreview<CostImportColumn, CostImportQuestion['field'], CostImportRow> & { vat: boolean }
