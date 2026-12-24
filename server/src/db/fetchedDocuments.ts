// Welche Dokumente aus Paperless-ngx Mietfuchs schon kennt (#1246), Tabelle `fetched_documents` in schema.ts. Nicht im
// Verlauf: Ein Rücksprung nimmt den Beleg zurück, die Zeile bleibt, und der Beleg kommt nicht von selbst wieder.
import { createHash } from 'node:crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { documents, fetchedDocuments, uploads } from './schema.ts'
import { listProperties } from './repository.ts'
import { recordUpload, type UploadRow } from './uploads.ts'

export type FetchedDocument = typeof fetchedDocuments.$inferSelect
export type FetchedKey = Pick<FetchedDocument, 'documentId' | 'added'>

export const fetchedKey = (d: FetchedKey): string => `${d.documentId} ${d.added}`

// Dokumente mehrerer Paperless-ngx auseinanderhalten: Jedes zählt seine Kennungen für sich.
export const archiveSource = (url: string): string => createHash('sha256').update(url).digest('hex').slice(0, 16)

export const fetchedRows = (db: Executor): Promise<FetchedDocument[]> => db.select().from(fetchedDocuments).all()
export const fetchedFrom = (db: Executor, source: string): Promise<FetchedDocument[]> =>
  db.select().from(fetchedDocuments).where(eq(fetchedDocuments.source, source)).all()

export async function rememberFetched(db: Executor, row: FetchedDocument): Promise<void> {
  await db.insert(fetchedDocuments).values(row).onConflictDoUpdate({ target: [fetchedDocuments.source, fetchedDocuments.documentId, fetchedDocuments.added], set: { ...row } })
}

// Dasselbe Archiv unter neuer Adresse: Kennung und Zeitpunkt der Aufnahme (auf die Millisekunde) stimmen überein, das
// tun sie bei zwei verschiedenen nicht. Seine Dokumente sind bekannt, ohne sie noch einmal zu laden, auch wenn dort
// inzwischen eine neue Fassung liegt.
export const knownElsewhere = (rows: readonly FetchedDocument[], source: string): Map<string, FetchedDocument> => {
  const own = new Set(rows.filter((r) => r.source === source).map(fetchedKey))
  return new Map(rows.filter((r) => r.source !== source && r.outcome !== 'refused' && r.added !== '' && !own.has(fetchedKey(r)))
    .sort((a, b) => (a.fetchedAt < b.fetchedAt ? -1 : 1)).map((r) => [fetchedKey(r), r]))
}
export async function adoptMoved(db: Database, source: string, listed: ReadonlySet<string>): Promise<void> {
  const rows = [...knownElsewhere(await fetchedRows(db), source)].filter(([key]) => listed.has(key))
  if (rows.length > 0) await db.transaction(async (tx) => { for (const [, r] of rows) await rememberFetched(tx, { ...r, source, tagged: true }) })
}

// Was heute das Schlagwort trägt (`tagged`), nach jeder gelesenen Liste. Ein abgelehntes Dokument ohne Schlagwort ist
// vergessen: Bekommt es das Schlagwort wieder, etwa nach einer Korrektur, ist das ein neuer Versuch.
export async function noteTagged(db: Database, source: string, tagged: ReadonlySet<string>): Promise<void> {
  const changed = (await fetchedFrom(db, source)).filter((r) => r.tagged !== tagged.has(fetchedKey(r)))
  if (changed.length === 0) return
  await db.transaction(async (tx) => {
    for (const r of changed) {
      const row = and(eq(fetchedDocuments.source, source), eq(fetchedDocuments.documentId, r.documentId), eq(fetchedDocuments.added, r.added))
      if (r.outcome === 'refused' && r.tagged) await tx.delete(fetchedDocuments).where(row)
      else await tx.update(fetchedDocuments).set({ tagged: !r.tagged }).where(row)
    }
  })
}

// Dieselbe Datei gibt es schon: als Beleg (`upload` nennt ihn), als Dokument in den Unterlagen oder unter einer anderen
// Kennung schon einmal geholt (Paperless-ngx neu aufgesetzt). `null`: nein. `again`: ausdrücklich noch einmal
// gewünscht, dann zählt nur, was es heute wirklich gibt.
async function sameFile(db: Executor, sha256: string, again: boolean): Promise<{ upload: string | null, here: boolean } | null> {
  const [upload] = await db.select({ file: uploads.file }).from(uploads).where(eq(uploads.sha256, sha256)).limit(1).all()
  if (upload) return { upload: upload.file, here: true }
  const [document] = await db.select({ id: documents.id }).from(documents).where(eq(documents.sha256, sha256)).limit(1).all()
  if (document) return { upload: null, here: true }
  if (again) return null
  const [known] = await db.select({ upload: fetchedDocuments.upload }).from(fetchedDocuments).where(and(eq(fetchedDocuments.sha256, sha256), inArray(fetchedDocuments.outcome, ['taken', 'matched']))).limit(1).all()
  return known ? { upload: known.upload, here: false } : null
}

export type NewReceipt = Pick<UploadRow, 'file' | 'originalName' | 'mimeType' | 'size' | 'sha256' | 'uploadedAt'>

// Beleg und Zeile der Liste in einem Zug: Bliebe nur der Beleg stehen, käme er beim nächsten Mal noch einmal. Mit nur
// einem Objekt gehört er dazu, sonst liegt er ohne Zuordnung im Eingang.
// `deleted`: einmal geholt, hier aber nicht mehr da.
export function takeFetched(db: Database, key: FetchedKey & { source: string, title: string }, receipt: NewReceipt, again: boolean): Promise<'taken' | 'matched' | 'deleted'> {
  return db.transaction(async (tx) => {
    const same = await sameFile(tx, receipt.sha256, again)
    const row = { ...key, sha256: receipt.sha256, fetchedAt: receipt.uploadedAt, note: null, tagged: true }
    if (same) {
      await rememberFetched(tx, { ...row, upload: same.upload, outcome: 'matched' })
      return same.here ? 'matched' : 'deleted'
    }
    const properties = await listProperties(tx)
    await recordUpload(tx, { ...receipt, propertyId: properties.length === 1 ? properties[0].id : null, year: null, invoiceDate: null, kind: 'receipt', folderId: null, serial: null })
    await rememberFetched(tx, { ...row, upload: receipt.file, outcome: 'taken' })
    return 'taken'
  })
}

// Einmal geholte Dokumente, deren Datei es hier nicht mehr gibt, weder als Beleg noch in den Unterlagen, und die dort noch
// das Schlagwort tragen. Je Datei eines: Dort zweimal aufgenommen, kommt sie trotzdem nur einmal.
export async function removedFetched(db: Executor, source: string): Promise<FetchedDocument[]> {
  const rows = await db.select().from(fetchedDocuments).where(and(
    eq(fetchedDocuments.source, source), eq(fetchedDocuments.tagged, true), inArray(fetchedDocuments.outcome, ['taken', 'matched']),
    sql`${fetchedDocuments.sha256} NOT IN (SELECT sha256 FROM uploads)`,
    sql`${fetchedDocuments.sha256} NOT IN (SELECT sha256 FROM documents WHERE sha256 IS NOT NULL)`,
  )).all()
  return [...new Map(rows.reverse().map((r) => [r.sha256, r])).values()]
}

// Nach dem Einspielen einer Vorversion (nur die Datenbank, der Belegordner bleibt): Was seither geholt wurde, bleibt
// bekannt. Ein Backup bringt seine Belege selbst mit; dort gilt seine eigene Liste, und was danach kam, kommt wieder.
export async function keepFetched(db: Executor, rows: readonly FetchedDocument[]): Promise<void> {
  for (const row of rows) await db.insert(fetchedDocuments).values(row).onConflictDoNothing()
}

// Je Beleg das Dokument, aus dem er kommt oder das ihm gleicht. `linked`: Es liegt in dem Paperless-ngx, das heute
// verbunden ist (`source`, auch wenn der Beleg unter einer anderen Adresse kam), und seine Kennung gehört dort nicht inzwischen einem anderen (neu aufgesetzt).
export async function fetchedByUpload(db: Executor, source: string | null): Promise<Map<string, FetchedDocument & { linked: boolean }>> {
  const rows = await fetchedRows(db)
  const newest = new Map<number, FetchedDocument>()
  for (const r of rows) if (r.source === source && (newest.get(r.documentId)?.fetchedAt ?? '') < r.fetchedAt) newest.set(r.documentId, r)
  const rank = (r: FetchedDocument & { linked: boolean }): number => (r.linked ? 2 : 0) + (r.outcome === 'taken' ? 1 : 0)
  const out = new Map<string, FetchedDocument & { linked: boolean }>()
  for (const row of rows) {
    if (row.upload === null) continue
    const entry = { ...row, linked: row.added !== '' && newest.get(row.documentId)?.added === row.added }
    const before = out.get(row.upload)
    if (!before || rank(entry) > rank(before)) out.set(row.upload, entry)
  }
  // Die Liste nennt nur den zuletzt geholten Beleg. Holt ein Rücksprung einen früheren desselben Dokuments zurück, hilft
  // die Prüfsumme; gibt es den genannten daneben noch, gleicht dieser ihm nur.
  const files = await db.select({ file: uploads.file, sha256: uploads.sha256 }).from(uploads).all()
  const here = new Set(files.map((f) => f.file))
  const bySha = new Map<string, FetchedDocument & { linked: boolean }>()
  for (const entry of out.values()) {
    const before = bySha.get(entry.sha256)
    if (entry.sha256 !== '' && (!before || rank(entry) > rank(before))) bySha.set(entry.sha256, entry)
  }
  for (const f of files) {
    const same = out.has(f.file) || !f.sha256 ? undefined : bySha.get(f.sha256)
    if (same) out.set(f.file, { ...same, outcome: same.upload !== null && here.has(same.upload) ? 'matched' : same.outcome })
  }
  return out
}
