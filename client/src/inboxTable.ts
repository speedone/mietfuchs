// Die Belege „Ohne Position“ im Eingang über den Baustein der Tabellen (#1051, Schritt 3, Entwurf
// docs/superpowers/specs/2026-12-19-tabellen-design.md): Suche, Sortierung, Chips nach Dateiart, gemerkt wie die übrigen
// Listen. Die Karten bleiben Karten (Vorschaubild, Zuordnen, Kästchen der Auswahl); von hier kommen nur Reihenfolge und
// welche zu sehen sind. Ursprünglich: die neuesten zuerst, wie der Bestand sie liefert.
import { dayOfStamp } from '../../shared/today.ts'
import { dateSearchText } from '../../shared/search.ts'
import { receiptName, type ReceiptCard } from './receipts'
import { fmtDate } from './api'
import { monthLabel } from './monthText'
import type { TableSpec } from './tableView'

type FileType = 'pdf' | 'image' | 'xml' | 'other'
// E-Rechnungen erkennt der Server an der Endung .xml (wie `isXmlFile`), der Typ allein genügt dort nicht
function fileType(c: ReceiptCard): FileType {
  const u = c.upload
  if (/\.xml$/i.test(u.originalName || u.file) || /xml/.test(u.mimeType)) return 'xml'
  if (u.mimeType === 'application/pdf' || /\.pdf$/i.test(u.originalName || u.file)) return 'pdf'
  if (u.mimeType.startsWith('image/')) return 'image'
  return 'other'
}
const TYPES: { id: FileType; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'image', label: 'Bild' },
  { id: 'xml', label: 'E-Rechnung' },
  { id: 'other', label: 'Sonstige' },
]

// `uploadedAt` ist ein Zeitstempel (ISO); in der Liste zählt der örtliche Tag.
const uploadedOn = (c: ReceiptCard): string => dayOfStamp(c.upload.uploadedAt)

export const INBOX_SEARCH_IN = 'Name, Rechnungssteller, Rechnungsdatum, Tag der Ablage'

export const inboxTableSpec: TableSpec<ReceiptCard> = {
  key: (c) => c.upload.file,
  text: (c) => [receiptName(c.upload), c.upload.file, c.vendor ?? '', dateSearchText(c.upload.invoiceDate), dateSearchText(dayOfStamp(c.upload.uploadedAt))].join(' '),
  columns: [
    { id: 'name', label: 'Name', value: (c) => receiptName(c.upload) },
    { id: 'uploaded', label: 'Tag der Ablage', value: (c) => c.upload.uploadedAt, show: (c) => fmtDate(uploadedOn(c)) },
    { id: 'invoiceDate', label: 'Rechnungsdatum', value: (c) => c.upload.invoiceDate, format: 'date' },
    { id: 'vendor', label: 'Rechnungssteller', value: (c) => c.vendor, in: ['print', 'csv'] },
    { id: 'type', label: 'Dateiart', value: (c) => TYPES.find((t) => t.id === fileType(c))?.label ?? null, in: ['print', 'csv'] },
  ],
  groupings: [
    { id: 'type', label: 'Dateiart', of: (c) => { const at = TYPES.findIndex((t) => t.id === fileType(c)); return { key: String(at), label: TYPES[at]?.label ?? 'Sonstige', order: at } } },
    { id: 'month', label: 'Monat der Ablage', of: (c) => { const m = uploadedOn(c).slice(0, 7); return { key: m, label: monthLabel(m), order: -Number(m.replace('-', '')) } } },
    { id: 'vendor', label: 'Rechnungssteller', none: 'Rechnungssteller nicht bekannt', of: (c) => (c.vendor ? { key: c.vendor, label: c.vendor } : null) },
  ],
  filters: TYPES.map((t) => ({ id: `type-${t.id}`, label: t.label, group: 'Dateiart', test: (c: ReceiptCard) => fileType(c) === t.id })),
}

// Mit dem, was die Karte sonst noch sagt (doppelter Beleg, nicht ausgewertet, ohne Objekt), für Blatt und CSV (#1140)
export const inboxListSpec = (remark: (c: ReceiptCard) => string | null): TableSpec<ReceiptCard> => ({
  ...inboxTableSpec, columns: [...inboxTableSpec.columns, { id: 'hint', label: 'Hinweis', value: remark, in: ['print', 'csv'] }],
})
