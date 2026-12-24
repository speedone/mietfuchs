// Das Gedächtnis der Schnittstelle (#1247), Tabelle `api_sendings` in schema.ts.
//
// Es liegt in der Datenbank und nicht in einer Datei daneben: Nur so entstehen Datensatz und Vermerk in **einer** Transaktion,
// und ein Absturz dazwischen kann weder eine Ablesung ohne Vermerk (die Wiederholung legte sie doppelt an) noch einen Vermerk
// ohne Ablesung hinterlassen. Mit einem Backup oder einer Vorversion geht beides gemeinsam zurück; was danach fehlt, nimmt
// die nächste Wiederholung wieder auf.
import { and, eq } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { insertEntityIn } from './repository.ts'
import { apiSendings, readings, uploads } from './schema.ts'
import { recordUpload, type UploadRow } from './uploads.ts'

export type Sending = typeof apiSendings.$inferSelect

export async function findSending(db: Executor, keyId: string, sendingId: string): Promise<Sending | undefined> {
  return (await db.select().from(apiSendings).where(and(eq(apiSendings.keyId, keyId), eq(apiSendings.sendingId, sendingId))))[0]
}

// Gibt es noch, was die Sendung angelegt hat?
export async function sendingKept(db: Executor, { kind, recordId }: Sending): Promise<boolean> {
  const rows = kind === 'reading'
    ? await db.select({ id: readings.id }).from(readings).where(eq(readings.id, recordId))
    : await db.select({ id: uploads.file }).from(uploads).where(eq(uploads.file, recordId))
  return rows.length > 0
}

export const fileKnown = async (db: Executor, sha256: string): Promise<boolean> =>
  (await db.select({ file: uploads.file }).from(uploads).where(eq(uploads.sha256, sha256)).limit(1)).length > 0

export const insertSentReading = (db: Database, body: { meterId: string, date: string, value: number }, sending: Sending): Promise<void> =>
  db.transaction(async (tx) => {
    await insertEntityIn(tx, 'readings', sending.recordId, body)
    await tx.insert(apiSendings).values(sending)
  })
export const insertSentReceipt = (db: Database, row: UploadRow, sending: Sending): Promise<void> =>
  db.transaction(async (tx) => {
    await recordUpload(tx, row)
    await tx.insert(apiSendings).values(sending)
  })
