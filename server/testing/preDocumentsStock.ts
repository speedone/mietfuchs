// Ein Datenordner auf dem Stand von vor 0.22 (vor dem Schritt 0124_unterlagen) mit einem Beleg an einer Kostenposition,
// für die Tests der Belegnummern beim Umzug und beim Einspielen einer Vorversion (Integrationsdurchsicht 0.22).
// Bewusst außerhalb von test/: `node --test` führt jede Quelldatei unter test/ als Test aus.
import fs from 'node:fs'
import path from 'node:path'
import { migrateUpTo } from './migrateUpTo.ts'

export const PRE_DOCUMENTS_RECEIPT = '1700000000000_beleg.pdf'

// Legt in `dataDir` die Datenbank `mietfuchs.sqlite` und den Beleg unter uploads/ an.
export async function preDocumentsStock(dataDir: string): Promise<void> {
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'uploads', PRE_DOCUMENTS_RECEIPT), '%PDF-1.4 beleg')
  const c = await migrateUpTo(dataDir, '0124_unterlagen')
  try {
    c.exec(`INSERT OR IGNORE INTO properties (id, name, kind, address) VALUES ('objekt-1', 'Haus', 'mfh', '')`)
    c.exec(`INSERT INTO uploads (file, original_name, mime_type, size_bytes, sha256, uploaded_at, kind)
      VALUES ('${PRE_DOCUMENTS_RECEIPT}', 'beleg.pdf', 'application/pdf', 14, 'x', '2025-01-01T10:00:00.000Z', 'receipt')`)
    c.exec(`INSERT INTO cost_items (id, period, category, description, amount_cents, key, property_id, invoice_file, participants_limited)
      VALUES ('k1', '2025-01', 'Grundsteuer', 'Grundsteuer', 10000, 'area', 'objekt-1', '${PRE_DOCUMENTS_RECEIPT}', 0)`)
  } finally {
    c.close()
  }
}
