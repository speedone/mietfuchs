// Der Bestand, wie er beim Abschluss war, gerechnet mit der heutigen Berechnung (#1373): Der Verlauf nimmt alles zurück, was
// seitdem geändert wurde, in einer Transaktion, die immer zurückrollt (dryRun.ts). Weicht das Ergebnis vom eingefrorenen Stand
// ab, rechnet Mietfuchs anders als damals; weicht es von der heutigen Abrechnung ab, haben sich Angaben geändert.
//
// **`null` heißt „nicht feststellbar“, nie „nichts geändert“**: Der Verlauf reicht nicht bis zum Abschluss zurück (zwölf
// Monate, ein Backup ohne Verlauf), dazwischen wurde ein Backup eingespielt, ein Update hat den Aufbau der betroffenen Angaben
// geändert, oder eine Zeile steht nicht so da, wie der Verlauf sie zuletzt hinterließ (dann hat etwas am Verlauf vorbei
// geändert). Anders als der Rücksprung (revert.ts) geht es deshalb auch über ein Update hinweg: Jede Zeile wird vorher geprüft,
// und festgeschrieben wird nichts.
import { and, asc, count, desc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { dryRun } from './dryRun.ts'
import { ROWID, type LogRow } from './journal.ts'
import { stockTables, type Stock } from './read.ts'
import { FROZEN_TABLES } from './revert.ts'
import { changeGroups, changeLog } from './schema.ts'

export type ReplayAnchor = { table: 'closed_settlements' | 'closed_heating_settlements' | 'supplementary_settlements'; id: string }

type Image = Record<string, unknown>
class NotReplayable extends Error {}

const imageOf = (text: string | null): Image => {
  const value: unknown = text === null ? null : JSON.parse(text)
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new NotReplayable()
  return value as Image
}
const plain = (value: unknown): unknown => {
  if (value === null || typeof value !== 'object') return value
  if ('$blob' in value && typeof value.$blob === 'string') return Buffer.from(value.$blob, 'hex')
  throw new NotReplayable()
}
const whereKey = (key: Image) =>
  sql.join(Object.entries(key).map(([c, v]) => (c === 'rowid' ? sql`rowid = ${plain(v)}` : sql`${sql.identifier(c)} = ${plain(v)}`)), sql` AND `)

// Höchstens so viele Zeilen nimmt ein Versuch zurück: Je Zeile gut 1 ms, und so lange steht der Server (gemessen; bleibt unter
// 2 s). Was die Abrechnung nicht liest, etwa ein eingelesener Kontoauszug, zählt nicht mit (`neededTables`).
export const REPLAY_LIMIT = 1200

// Belege und Ablage gehen in keine Berechnung ein; Mietfuchs trägt dort auch ohne Verlauf nach (#1294, #802).
const SKIPPED = new Set(['uploads', 'documents', 'document_folders'])

async function undo(tx: Executor, row: LogRow, columnsOf: (table: string) => Promise<Set<string>>, ownerOf: Owner, bornSince: ReadonlySet<string>): Promise<void> {
  const frozen = (FROZEN_TABLES as readonly string[]).includes(row.tableName)
  // Am Abschluss selbst ändert sich nur das Versanddatum. Ein seitdem wieder geöffneter Abschluss desselben Objekts wirkt über
  // Überträge und Vorauszahlungen auf andere Zeiträume, und sein Stand steht nicht im Verlauf. Einer, der erst seitdem entstand
  // und wieder verschwand, ist zusammen nichts.
  if (frozen && row.op === 'update') return
  if (frozen && row.op === 'delete') {
    if (bornSince.has(row.rowKey)) return
    if ((row.tableName === 'closed_settlements' || row.tableName === 'closed_heating_settlements') && await ownerOf(imageOf(row.before))) throw new NotReplayable()
    return
  }
  const table = sql.identifier(row.tableName)
  const known = await columnsOf(row.tableName)
  if (known.size === 0) throw new NotReplayable()
  const where = whereKey(imageOf(row.rowKey))
  if (row.op === 'insert') { await tx.run(sql`DELETE FROM ${table} WHERE ${where}`); return }
  const before = imageOf(row.before)
  if (row.op === 'delete') {
    const columns = Object.keys(before).filter((c) => c !== ROWID)
    if (columns.some((c) => !known.has(c))) throw new NotReplayable()
    const rowid = before[ROWID]
    // Wie im Rücksprung: Eine Zeile ohne Verlauf auf dieser `rowid` rückt ans Ende
    if (typeof rowid === 'number') await tx.run(sql`UPDATE ${table} SET rowid = (SELECT max(rowid) + 1 FROM ${table}) WHERE rowid = ${rowid} AND NOT (${where})`)
    const names = [...(typeof rowid === 'number' ? [sql.raw('rowid')] : []), ...columns.map((c) => sql.identifier(c))]
    const values = [...(typeof rowid === 'number' ? [sql`${rowid}`] : []), ...columns.map((c) => sql`${plain(before[c])}`)]
    await tx.run(sql`INSERT INTO ${table} (${sql.join(names, sql`, `)}) VALUES (${sql.join(values, sql`, `)})`)
    return
  }
  const after = imageOf(row.after)
  const changed = Object.keys(before).filter((c) => c !== ROWID && JSON.stringify(before[c]) !== JSON.stringify(after[c]))
  if (changed.length === 0) return
  if (changed.some((c) => !known.has(c))) throw new NotReplayable()
  const now = await tx.all<unknown[]>(sql`SELECT ${sql.join(changed.map((c) => sql.identifier(c)), sql`, `)} FROM ${table} WHERE ${where}`)
  const same = (value: unknown, c: string): boolean => { const was = plain(after[c]); return Buffer.isBuffer(was) ? value instanceof Uint8Array && was.equals(value) : value === was }
  if (now.length !== 1 || !changed.every((c, i) => same(now[0]?.[i], c))) throw new NotReplayable()
  await tx.run(sql`UPDATE ${table} SET ${sql.join(changed.map((c) => sql`${sql.identifier(c)} = ${plain(before[c])}`), sql`, `)} WHERE ${where}`)
}

type Owner = (closed: Image) => Promise<boolean>

// Welche Tabellen mit Einträgen zurückzunehmen sind: die der Bestand liest, und solche, deren Zeilen das Zurücknehmen einer
// neuen Zeile im Bestand verhinderten (Fremdschlüssel mit RESTRICT auf eine Tabelle, in der seitdem etwas angelegt wurde).
async function neededTables(db: Database, logged: readonly { tableName: string; op: string }[]): Promise<string[]> {
  const read = await stockTables(db)
  const names = [...new Set(logged.map((l) => l.tableName))].filter((t) => !SKIPPED.has(t))
  if (read === null) return names
  const born = new Set(logged.filter((l) => l.op === 'insert').map((l) => l.tableName))
  const out: string[] = []
  for (const name of names) {
    if (read.has(name) || (FROZEN_TABLES as readonly string[]).includes(name)) { out.push(name); continue }
    const parents = await db.all<[string, string]>(sql`SELECT "table", on_delete FROM pragma_foreign_key_list(${name})`)
    if (parents.some(([parent, onDelete]) => onDelete === 'RESTRICT' && born.has(parent))) out.push(name)
  }
  return out
}

// Rechnet `measure` mit dem Bestand unmittelbar nach dem Anlegen von `anchor`; `tooMany`, wenn dafür mehr als `limit` Zeilen
// zurückzunehmen wären. Nur in der Schlange aufrufen (open.ts).
export async function measureAtClosing<T>(db: Database, anchor: ReplayAnchor, propertyId: string, measure: (stock: Stock) => T, limit = REPLAY_LIMIT): Promise<T | 'tooMany' | null> {
  const born = await db.select({ groupId: changeLog.groupId }).from(changeLog)
    .where(and(eq(changeLog.tableName, anchor.table), eq(changeLog.op, 'insert'), eq(changeLog.rowKey, JSON.stringify({ id: anchor.id })))).orderBy(asc(changeLog.id)).get()
  if (!born) return null
  const barrier = await db.select({ id: changeGroups.id }).from(changeGroups).where(and(gt(changeGroups.id, born.groupId), isNotNull(changeGroups.barrier))).limit(1).get()
  if (barrier) return null
  const logged = await db.select({ tableName: changeLog.tableName, op: changeLog.op, rows: count() }).from(changeLog).where(gt(changeLog.groupId, born.groupId)).groupBy(changeLog.tableName, changeLog.op).all()
  const needed = await neededTables(db, logged)
  if (logged.reduce((a, l) => a + (needed.includes(l.tableName) ? l.rows : 0), 0) > limit) return 'tooMany'
  const rows = await db.select().from(changeLog).where(and(gt(changeLog.groupId, born.groupId), inArray(changeLog.tableName, needed))).orderBy(desc(changeLog.id)).all()
  const bornSince = new Set(rows.filter((r) => r.op === 'insert' && (FROZEN_TABLES as readonly string[]).includes(r.tableName)).map((r) => r.rowKey))
  const columns = new Map<string, Set<string>>()
  return dryRun(db, async (tx) => {
    // Fremdschlüssel prüft erst das Festschreiben, und das gibt es hier nicht
    await tx.run(sql`PRAGMA defer_foreign_keys = ON`)
    const columnsOf = async (table: string): Promise<Set<string>> => {
      const found = columns.get(table) ?? new Set((await tx.all<[string]>(sql`SELECT name FROM pragma_table_info(${table})`)).map((r) => String(r[0])))
      columns.set(table, found)
      return found
    }
    const ownerOf: Owner = async (closed) => {
      if (typeof closed.property_id === 'string') return closed.property_id === propertyId
      const [plant] = await tx.all<[string]>(sql`SELECT property_id FROM heating_plants WHERE id = ${plain(closed.plant_id)}`)
      return plant === undefined || plant[0] === propertyId
    }
    for (const row of rows) await undo(tx, row, columnsOf, ownerOf, bornSince)
  }, measure)
}
