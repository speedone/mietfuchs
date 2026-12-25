// Das Gedächtnis der Schnittstelle (#1247), Tabelle `api_sendings` in schema.ts.
//
// Es liegt in der Datenbank und nicht in einer Datei daneben: Nur so entstehen Datensatz und Vermerk in **einer** Transaktion,
// und ein Absturz dazwischen kann weder eine Ablesung ohne Vermerk (die Wiederholung legte sie doppelt an) noch einen Vermerk
// ohne Ablesung hinterlassen. Mit einem Backup oder einer Vorversion geht beides gemeinsam zurück; was danach fehlt, nimmt
// die nächste Wiederholung wieder auf.
import { and, eq, gt, lte, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { insertEntityIn } from './repository.ts'
import { apiSendings, documents, readings, uploads } from './schema.ts'
import { recordUpload, type UploadRow } from './uploads.ts'

export type Sending = typeof apiSendings.$inferSelect

export async function findSending(db: Executor, keyId: string, sendingId: string): Promise<Sending | undefined> {
  return (await db.select().from(apiSendings).where(and(eq(apiSendings.keyId, keyId), eq(apiSendings.sendingId, sendingId))))[0]
}

const inDocuments = async (db: Executor, sha256: string): Promise<boolean> =>
  (await db.select({ id: documents.id }).from(documents).where(eq(documents.sha256, sha256)).limit(1)).length > 0

// Gibt es noch, was die Sendung angelegt hat? Ein Beleg, der jetzt als Dokument in den Unterlagen liegt, ist nicht entfernt.
export async function sendingKept(db: Executor, { kind, recordId, answer }: Sending): Promise<boolean> {
  if (kind === 'reading') return (await db.select({ id: readings.id }).from(readings).where(eq(readings.id, recordId))).length > 0
  if ((await db.select({ id: uploads.file }).from(uploads).where(eq(uploads.file, recordId))).length > 0) return true
  return typeof answer.sha256 === 'string' && inDocuments(db, answer.sha256)
}

export const fileKnown = async (db: Executor, sha256: string): Promise<boolean> =>
  (await db.select({ file: uploads.file }).from(uploads).where(eq(uploads.sha256, sha256)).limit(1)).length > 0 || inDocuments(db, sha256)

// Wie viele Belege ein Zugang nach `since` und bis `until` abgelegt hat (ohne die einer Uhr, die einmal vorging) und wie groß die noch vorhandenen sind
export async function receiptsSince(db: Executor, keyId: string, since: string, until: string): Promise<{ count: number, bytes: number }> {
  const [row] = await db.select({ count: sql<number>`count(*)`, bytes: sql<number>`coalesce(sum(${uploads.size}), 0)` }).from(apiSendings)
    .leftJoin(uploads, eq(uploads.file, apiSendings.recordId))
    .where(and(eq(apiSendings.keyId, keyId), eq(apiSendings.kind, 'receipt'), gt(apiSendings.at, since), lte(apiSendings.at, until)))
  return row ?? { count: 0, bytes: 0 }
}

export const insertSentReading = (db: Database, body: { meterId: string, date: string, value: number, lowValue?: number }, sending: Sending): Promise<void> =>
  db.transaction(async (tx) => {
    await insertEntityIn(tx, 'readings', sending.recordId, body)
    await tx.insert(apiSendings).values(sending)
  })
export const insertSentReceipt = (db: Database, row: UploadRow, sending: Sending): Promise<void> =>
  db.transaction(async (tx) => {
    await recordUpload(tx, row)
    await tx.insert(apiSendings).values(sending)
  })
