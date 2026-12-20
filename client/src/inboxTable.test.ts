// Sortierung, Suche und Filter der Belege „Ohne Position“ im Eingang (#1051, Schritt 3) über den Baustein der Tabellen.
import { expect, test } from 'vitest'
import { applyTable, EMPTY_TABLE_STATE } from './tableView'
import { inboxTableSpec } from './inboxTable'
import type { ReceiptCard } from './receipts'
import type { UploadInfo } from '../../shared/types.ts'

const card = (file: string, extra: Partial<UploadInfo> = {}, vendor: string | null = null): ReceiptCard => ({
  upload: {
    file, size: 1, mtime: '', originalName: `${file}.pdf`, mimeType: 'application/pdf', uploadedAt: '2026-01-02T10:00:00.000Z', sha256: file,
    propertyId: null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null, ...extra,
  } as UploadInfo,
  items: [], vendor, amountCents: 0, propertyIds: [], years: [],
})
const cards = [
  card('b', { uploadedAt: '2026-03-01T08:00:00.000Z', invoiceDate: '2026-02-14' }, 'Stadtwerke Süd'),
  card('a', { uploadedAt: '2026-02-01T08:00:00.000Z', mimeType: 'image/jpeg', originalName: 'Müllabfuhr.jpg' }),
  card('c', { uploadedAt: '2026-01-01T08:00:00.000Z', mimeType: 'application/xml', originalName: 'rechnung.xml', invoiceDate: '2025-12-01' }),
]
const run = (state: Partial<typeof EMPTY_TABLE_STATE>) => applyTable(cards, inboxTableSpec, { ...EMPTY_TABLE_STATE, ...state })
const shownFiles = (state: Partial<typeof EMPTY_TABLE_STATE>) => { const r = run(state); return r.rows.filter((c) => r.shown.has(c.upload.file)).map((c) => c.upload.file) }

test('Sortieren nach Name, Tag der Ablage und Rechnungsdatum; ohne Rechnungsdatum unten', () => {
  expect(shownFiles({})).toEqual(['b', 'a', 'c'])
  expect(shownFiles({ sort: { column: 'name', dir: 'asc' } })).toEqual(['b', 'a', 'c'])
  expect(shownFiles({ sort: { column: 'uploaded', dir: 'asc' } })).toEqual(['c', 'a', 'b'])
  expect(shownFiles({ sort: { column: 'invoiceDate', dir: 'desc' } })).toEqual(['b', 'c', 'a'])
  expect(inboxTableSpec.columns.map((c) => c.label)).toEqual(['Name', 'Tag der Ablage', 'Rechnungsdatum'])
})

test('Suche über Namen, Rechnungssteller und Rechnungsdatum, gefaltet wie die Tabellen', () => {
  expect(shownFiles({ query: 'mullabfuhr' })).toEqual(['a'])
  expect(shownFiles({ query: 'stadtwerke sud' })).toEqual(['b'])
  expect(shownFiles({ query: '12.2025' })).toEqual(['c'])
})

test('Chips nach Dateiart: PDF, Bild, E-Rechnung', () => {
  expect(shownFiles({ filters: ['type-image'] })).toEqual(['a'])
  expect(shownFiles({ filters: ['type-xml', 'type-pdf'] })).toEqual(['b', 'c'])
})
