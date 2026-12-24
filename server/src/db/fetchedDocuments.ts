// Welche Dokumente aus Paperless-ngx Mietfuchs schon kennt (#1246), Tabelle `fetched_documents` in schema.ts. Nicht im
// Verlauf: Ein Rücksprung nimmt den Beleg zurück, die Zeile bleibt, und der Beleg kommt nicht von selbst wieder.
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { documents, fetchedDocuments, uploads } from './schema.ts'
import { listProperties } from './repository.ts'
import { recordUpload, type UploadRow } from './uploads.ts'

export type FetchedDocument = typeof fetchedDocuments.$inferSelect
export type FetchedKey = Pick<FetchedDocument, 'documentId' | 'added'>

export const fetchedKey = (d: FetchedKey): string => `${d.documentId} ${d.added}`

export const fetchedRows = (db: Executor): Promise<FetchedDocument[]> => db.select().from(fetchedDocuments).all()

export async function rememberFetched(db: Executor, row: FetchedDocument): Promise<void> {
  await db.insert(fetchedDocuments).values(row).onConflictDoUpdate({ target: [fetchedDocuments.documentId, fetchedDocuments.added], set: { ...row } })
}

// Dieselbe Datei gibt es schon: als Beleg (`upload` nennt ihn), als Dokument in den Unterlagen oder unter einer anderen
// Kennung schon einmal geholt (Paperless-ngx neu aufgesetzt). `null`: nein. `again`: ausdrücklich noch einmal
// gewünscht, dann zählt nur, was es heute wirklich gibt.
async function sameFile(db: Executor, sha256: string, again: boolean): Promise<{ upload: string | null } | null> {
  const [upload] = await db.select({ file: uploads.file }).from(uploads).where(eq(uploads.sha256, sha256)).limit(1).all()
  if (upload) return { upload: upload.file }
  const [document] = await db.select({ id: documents.id }).from(documents).where(eq(documents.sha256, sha256)).limit(1).all()
  if (document) return { upload: null }
  if (again) return null
  const [known] = await db.select({ upload: fetchedDocuments.upload }).from(fetchedDocuments).where(and(eq(fetchedDocuments.sha256, sha256), inArray(fetchedDocuments.outcome, ['taken', 'matched']))).limit(1).all()
  return known ? { upload: known.upload } : null
}

export type NewReceipt = Pick<UploadRow, 'file' | 'originalName' | 'mimeType' | 'size' | 'sha256' | 'uploadedAt'>

// Beleg und Zeile der Liste in einem Zug: Bliebe nur der Beleg stehen, käme er beim nächsten Mal noch einmal. Mit nur
// einem Objekt gehört er dazu, sonst liegt er ohne Zuordnung im Eingang.
export function takeFetched(db: Database, key: FetchedKey & { title: string }, receipt: NewReceipt, again: boolean): Promise<'taken' | 'matched'> {
  return db.transaction(async (tx) => {
    const same = await sameFile(tx, receipt.sha256, again)
    const row = { ...key, sha256: receipt.sha256, fetchedAt: receipt.uploadedAt, note: null }
    if (same) {
      await rememberFetched(tx, { ...row, upload: same.upload, outcome: 'matched' })
      return 'matched'
    }
    const properties = await listProperties(tx)
    await recordUpload(tx, { ...receipt, propertyId: properties.length === 1 ? properties[0].id : null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null })
    await rememberFetched(tx, { ...row, upload: receipt.file, outcome: 'taken' })
    return 'taken'
  })
}

// Einmal geholte Dokumente, deren Datei es hier nicht mehr gibt, weder als Beleg noch in den Unterlagen.
export async function removedFetched(db: Executor): Promise<FetchedDocument[]> {
  return db.select().from(fetchedDocuments).where(and(
    inArray(fetchedDocuments.outcome, ['taken', 'matched']),
    sql`${fetchedDocuments.sha256} NOT IN (SELECT sha256 FROM uploads)`,
    sql`${fetchedDocuments.sha256} NOT IN (SELECT sha256 FROM documents WHERE sha256 IS NOT NULL)`,
  )).all()
}

// Nach dem Einspielen einer Vorversion (nur die Datenbank, der Belegordner bleibt): Was seither geholt wurde, bleibt
// bekannt. Ein Backup bringt seine Belege selbst mit; dort gilt seine eigene Liste, und was danach kam, kommt wieder.
export async function keepFetched(db: Executor, rows: readonly FetchedDocument[]): Promise<void> {
  for (const row of rows) await db.insert(fetchedDocuments).values(row).onConflictDoNothing()
}

// Je Beleg das Dokument, aus dem er kommt oder das ihm gleicht.
export async function fetchedByUpload(db: Executor): Promise<Map<string, FetchedDocument>> {
  const out = new Map<string, FetchedDocument>()
  for (const row of await fetchedRows(db)) if (row.upload !== null && (row.outcome === 'taken' || !out.has(row.upload))) out.set(row.upload, row)
  return out
}
