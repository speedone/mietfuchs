// Die Belege „Ohne Position“ im Eingang über den Baustein der Tabellen (#1051, Schritt 3, Entwurf
// docs/superpowers/specs/2026-12-19-tabellen-design.md): Suche, Sortierung, Chips nach Dateiart, gemerkt wie die übrigen
// Listen. Die Karten bleiben Karten (Vorschaubild, Zuordnen, Kästchen der Auswahl); von hier kommen nur Reihenfolge und
// welche zu sehen sind. Ursprünglich: die neuesten zuerst, wie der Bestand sie liefert.
import { dateSearchText } from '../../shared/search.ts'
import { receiptName, type ReceiptCard } from './receipts'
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

export const INBOX_SEARCH_IN = 'Name, Rechnungssteller, Rechnungsdatum, Tag der Ablage'

export const inboxTableSpec: TableSpec<ReceiptCard> = {
  key: (c) => c.upload.file,
  text: (c) => [receiptName(c.upload), c.upload.file, c.vendor ?? '', dateSearchText(c.upload.invoiceDate), dateSearchText(c.upload.uploadedAt.slice(0, 10))].join(' '),
  columns: [
    { id: 'name', label: 'Name', value: (c) => receiptName(c.upload) },
    { id: 'uploaded', label: 'Tag der Ablage', value: (c) => c.upload.uploadedAt },
    { id: 'invoiceDate', label: 'Rechnungsdatum', value: (c) => c.upload.invoiceDate },
  ],
  filters: TYPES.map((t) => ({ id: `type-${t.id}`, label: t.label, group: 'Dateiart', test: (c: ReceiptCard) => fileType(c) === t.id })),
}
