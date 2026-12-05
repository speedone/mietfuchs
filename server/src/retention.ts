// Die harte Aufbewahrung (#802, Entwurf 11.3, Schnittstelle Umsatzsteuer 13): Eine Zeile mit `locked_until ≥ heute`
// verschwindet durch nichts, was Mietfuchs selbst tut. Löschen und Ändern lehnt die Route ab (db/documents.ts); hier
// steht, was der Rücksprung im Verlauf und das Einspielen eines Backups, einer Sicherung oder des Umzugs tun:
//
// - **Rücksprung**: Er nimmt seinen Bereich vollständig zurück; danach stellt `keepLocked` jede vorher gesperrte Zeile
//   wieder her, wie sie war. Ihren Bezug darf der Rücksprung zurücksetzen, die geschützten Spalten nicht; zeigt ein Bezug
//   auf eine Zeile, die der Rücksprung entfernt hat (Objekt, Wohnung, Mietverhältnis), steht er danach auf NULL, der
//   Bezug in Worten bleibt.
// - **Einspielen** (Muster `keepConsent`): Gesperrte Zeilen des bisherigen Stands, die der eingespielte nicht hat, kommen
//   mit, ihre Datei liegt ohnehin noch in `dokumente/`. Hat der eingespielte Stand die Zeile ohne Sperre oder anders
//   (ein Backup, eine Vorversion von vor der Sperre), bekommt sie ihre geschützten Spalten von vorher zurück, sonst ließe
//   sich die Sperre über ein älteres Backup aufheben. Fehlt ihr Bezug, steht er auf NULL.
//
// In beiden Fällen gilt der Bezug des Stands danach; das Objekt folgt der Wohnung bzw. dem Mietverhältnis, auf das das
// Dokument zeigt, damit es keine Objektgrenze überschreitet.
//
// **Lässt sich der eingespielte Stand nicht gleich öffnen** (die Datenbank nach dem Austausch, ein gescheiterter Neuaufbau
// aus einer db.json), öffnet ihn erst der nächste Start. Bis dahin liegen die gesperrten Zeilen in `LOCKED_PENDING_FILE`
// im Datenordner (`keepLockedPending`, vor dem Austausch geschrieben); übernommen werden sie, sobald eine Datenbank offen
// ist, beim Einspielen selbst oder beim Start, erst danach geht die Datei weg. Ein zweites Einspielen, während sie noch
// liegt, ergänzt sie (der Stand dazwischen ließ sich ja nicht lesen).
//
// In 0.22 setzt nichts eine Sperre außer Testhelfern; die Umsatzsteuer (#316) setzt sie für ausgestellte Rechnungen und
// über `retentionLock`. Weitere Tabellen mit Sperre (`uploads` bei Vorsteuerabzug) gehören in `LOCKED_TABLES` und
// bekommen hier ihren Teil.
import { nextSerial, serialTaken } from './db/serials.ts'
import fs from 'node:fs'
import path from 'node:path'
import { eq, gte } from 'drizzle-orm'
import type { Executor } from './db/client.ts'
import { damages, documents, equipment, properties, tenancies, units, works } from './db/schema.ts'
import { testTodayOf } from './testToday.ts'
import { createLawLog, law } from '../../shared/law/register.ts'
import { ustgInvoiceRetentionYears } from '../../shared/law/ustg.ts'

export const LOCKED_TABLES = ['documents'] as const

// § 14b Abs. 1 UStG: die Jahre aus dem Register (seit 2025 acht), beginnend mit dem Schluss des Kalenderjahres, in dem
// die Rechnung ausgestellt wurde; gesperrt bis einschließlich 31.12. des letzten Jahres. `lock_rule` ist die Kennung
// des Parameters (Entwurf 11.3), so lässt sich jede Sperre auf ihre Fassung zurückführen.
export function retentionLock(issuedOn: string): { lockedUntil: string, lockRule: string } {
  const years = law(ustgInvoiceRetentionYears, { date: issuedOn }, createLawLog())
  return { lockedUntil: `${Number(issuedOn.slice(0, 4)) + years}-12-31`, lockRule: ustgInvoiceRetentionYears.id }
}

// Der Tag, an dem die Sperre gilt; mit dem Testgriff `NKA_TEST_TODAY` wie in index.ts.
export const retentionToday = (): string => testTodayOf(process.env.NKA_TEST_TODAY).value ?? new Date().toISOString().slice(0, 10)

export type LockedRow = typeof documents.$inferSelect

export const LOCKED_PENDING_FILE = 'gesperrt-vor-restore.json'

// Die noch nicht übernommenen gesperrten Zeilen; fehlt die Datei oder ist sie unlesbar, keine (eine unlesbare bleibt
// liegen, damit nichts still verloren geht).
export function readLockedPending(dataDir: string): LockedRow[] {
  const file = path.join(dataDir, LOCKED_PENDING_FILE)
  if (!fs.existsSync(file)) return []
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'))
  return Array.isArray(parsed) ? parsed as LockedRow[] : []
}

// Vor dem Austausch: die gesperrten Zeilen von jetzt zusammen mit denen, die noch auf ihre Übernahme warten (die von
// jetzt gehen vor). Gibt alle zurück; ohne Zeile wird nichts geschrieben. Über Zwischendatei und Umbenennen.
export function keepLockedPending(dataDir: string, now: readonly LockedRow[]): LockedRow[] {
  const byId = new Map(readLockedPending(dataDir).map((row) => [row.id, row]))
  for (const row of now) byId.set(row.id, row)
  const all = [...byId.values()]
  if (all.length === 0) return all
  const file = path.join(dataDir, LOCKED_PENDING_FILE)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all))
  fs.renameSync(`${file}.tmp`, file)
  return all
}

export function clearLockedPending(dataDir: string): void {
  fs.rmSync(path.join(dataDir, LOCKED_PENDING_FILE), { force: true })
}

export async function lockedRows(db: Executor, today = retentionToday()): Promise<LockedRow[]> {
  return db.select().from(documents).where(gte(documents.lockedUntil, today))
}

// Die Spalten, die eine Sperre schützt. Der Bezug gehört nicht dazu, auch der Haken fürs Steuer-ZIP nicht: Ein Dokument
// ins Steuer-ZIP zu nehmen ändert es nicht (Durchsicht S2).
const PROTECTED = ['kind', 'date', 'title', 'file', 'originalName', 'mimeType', 'sizeBytes', 'sha256', 'text', 'issuedInvoiceNumber', 'lockedUntil', 'lockRule', 'createdAt'] as const

const exists = async (db: Executor, table: typeof properties | typeof units | typeof tenancies | typeof equipment | typeof works | typeof damages, id: string | null | undefined): Promise<boolean> =>
  id != null && (await db.select({ id: table.id }).from(table).where(eq(table.id, id))).length > 0

// Verweise auf Zeilen, die es nicht (mehr) gibt, auf NULL; der Bezug in Worten bleibt. Das Objekt kommt von der Wohnung
// (über das Mietverhältnis, wenn keine Wohnung genannt ist), sobald es eine gibt. Gerät und Arbeit (#801, PR 5) haben
// keinen Fremdschlüssel; fehlen sie, fällt auch ihr Verweis weg, ebenso der Schaden (#801, PR 7; fehlt in einer Datei
// von vorher).
type Refs = Pick<LockedRow, 'propertyId' | 'unitId' | 'tenancyId' | 'equipmentId' | 'workId' | 'damageId'>
async function reachable(db: Executor, row: Refs): Promise<Refs> {
  const equipmentId = (await exists(db, equipment, row.equipmentId)) ? row.equipmentId : null
  const workId = (await exists(db, works, row.workId)) ? row.workId : null
  const damageId = (await exists(db, damages, row.damageId)) ? row.damageId : null
  const tenancyId = (await exists(db, tenancies, row.tenancyId)) ? row.tenancyId : null
  const unitId = (await exists(db, units, row.unitId)) ? row.unitId : null
  const [tenancy] = tenancyId === null ? [] : await db.select({ unitId: tenancies.unitId }).from(tenancies).where(eq(tenancies.id, tenancyId))
  const ownerUnit = unitId ?? tenancy?.unitId ?? null
  const [unit] = ownerUnit === null ? [] : await db.select({ propertyId: units.propertyId }).from(units).where(eq(units.id, ownerUnit))
  const propertyId = unit?.propertyId ?? ((await exists(db, properties, row.propertyId)) ? row.propertyId : null)
  return { propertyId, unitId, tenancyId, equipmentId, workId, damageId }
}

// Stellt die gesperrten Zeilen von vorher wieder her: Eine vorhandene Zeile bekommt ihre geschützten Spalten zurück, ihr
// Bezug bleibt, wie der Rücksprung bzw. der eingespielte Stand ihn hat; eine fehlende kommt wieder. Gleich für Rücksprung
// und Einspielen. Liefert, wie viele Zeilen es betraf.
export async function keepLocked(db: Executor, before: readonly LockedRow[]): Promise<number> {
  let kept = 0
  for (const row of before) {
    const [now] = await db.select().from(documents).where(eq(documents.id, row.id))
    if (!now) {
      // Ist seine Nummer inzwischen vergeben (eingespielter Stand, Durchsicht Daten D1), bekommt es eine neue.
      const serial = row.serial !== null && await serialTaken(db, row.serial, row.id) ? await nextSerial(db) : row.serial
      await db.insert(documents).values({ ...row, serial, ...(await reachable(db, row)) })
      kept++
      continue
    }
    const refs = await reachable(db, now)
    const changed = PROTECTED.some((c) => now[c] !== row[c])
    const lost = refs.propertyId !== now.propertyId || refs.unitId !== now.unitId || refs.tenancyId !== now.tenancyId
      || refs.equipmentId !== now.equipmentId || refs.workId !== now.workId
    if (!changed && !lost) continue
    const restored = changed ? Object.fromEntries(PROTECTED.map((c) => [c, row[c]])) : {}
    await db.update(documents).set({ ...restored, ...refs }).where(eq(documents.id, row.id))
    if (changed) kept++
  }
  return kept
}

export const keptLockedNote = (n: number): string =>
  n === 1 ? 'Ein Dokument in der Aufbewahrungsfrist bleibt erhalten.' : `${n} Dokumente in der Aufbewahrungsfrist bleiben erhalten.`
