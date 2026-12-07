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
// **Das Archiv der ausgestellten Rechnungen** (`issued_invoices`, #316, Plan E9) ist die zweite Tabelle mit Sperre: Jede
// Zeile trägt `locked_until = retentionLock(Ausstellung)`. Sie hat keinen Bezug, der sich ändern dürfte; eine gesperrte
// Zeile kommt nach Rücksprung und Einspielen vollständig zurück, wie sie war. Weitere Tabellen mit Sperre (`uploads` bei
// Vorsteuerabzug) gehören in `LOCKED_TABLES` und bekommen hier ihren Teil.
//
// Die Sperrliste ist je Tabelle (`LockedRows`); eine Datei `LOCKED_PENDING_FILE` im früheren Format (reine Liste der
// Dokumente, der Stand vor dem Zusammenführen mit der Umsatzsteuer, #316) wird weiter gelesen.
import { nextSerial, serialTaken } from './db/serials.ts'
import fs from 'node:fs'
import path from 'node:path'
import { eq, gte } from 'drizzle-orm'
import type { Executor } from './db/client.ts'
import { damages, documents, equipment, issuedInvoices, properties, tenancies, units, works } from './db/schema.ts'
import { testTodayOf } from './testToday.ts'
import { createLawLog, law } from '../../shared/law/register.ts'
import { ustgInvoiceRetentionYears } from '../../shared/law/ustg.ts'

export const LOCKED_TABLES = ['documents', 'issued_invoices'] as const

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
export type LockedInvoiceRow = typeof issuedInvoices.$inferSelect
// Die gesperrten Zeilen je Tabelle aus `LOCKED_TABLES`.
export type LockedRows = { documents: LockedRow[]; issued_invoices: LockedInvoiceRow[] }
export const NO_LOCKED_ROWS: LockedRows = { documents: [], issued_invoices: [] }
export const lockedCount = (rows: LockedRows): number => rows.documents.length + rows.issued_invoices.length

export const LOCKED_PENDING_FILE = 'gesperrt-vor-restore.json'

// Liest die Datei in beiden Formen: eine reine Liste (Dokumente, 0.22) oder je Tabelle.
function lockedRowsOf(parsed: unknown): LockedRows {
  if (Array.isArray(parsed)) return { documents: parsed as LockedRow[], issued_invoices: [] }
  if (typeof parsed !== 'object' || parsed === null) return { documents: [], issued_invoices: [] }
  const r = parsed as Record<string, unknown>
  return {
    documents: Array.isArray(r.documents) ? r.documents as LockedRow[] : [],
    issued_invoices: Array.isArray(r.issued_invoices) ? r.issued_invoices as LockedInvoiceRow[] : [],
  }
}

// Die noch nicht übernommenen gesperrten Zeilen; fehlt die Datei oder ist sie unlesbar, keine (eine unlesbare bleibt
// liegen, damit nichts still verloren geht).
export function readLockedPending(dataDir: string): LockedRows {
  const file = path.join(dataDir, LOCKED_PENDING_FILE)
  if (!fs.existsSync(file)) return { documents: [], issued_invoices: [] }
  return lockedRowsOf(JSON.parse(fs.readFileSync(file, 'utf8')))
}

// Vor dem Austausch: die gesperrten Zeilen von jetzt zusammen mit denen, die noch auf ihre Übernahme warten (die von
// jetzt gehen vor). Gibt alle zurück; ohne Zeile wird nichts geschrieben. Über Zwischendatei und Umbenennen.
export function keepLockedPending(dataDir: string, now: LockedRows): LockedRows {
  const pending = readLockedPending(dataDir)
  const documentsById = new Map(pending.documents.map((row) => [row.id, row]))
  for (const row of now.documents) documentsById.set(row.id, row)
  const invoicesByNumber = new Map(pending.issued_invoices.map((row) => [row.number, row]))
  for (const row of now.issued_invoices) invoicesByNumber.set(row.number, row)
  const all: LockedRows = { documents: [...documentsById.values()], issued_invoices: [...invoicesByNumber.values()] }
  if (lockedCount(all) === 0) return all
  const file = path.join(dataDir, LOCKED_PENDING_FILE)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(all))
  fs.renameSync(`${file}.tmp`, file)
  return all
}

export function clearLockedPending(dataDir: string): void {
  fs.rmSync(path.join(dataDir, LOCKED_PENDING_FILE), { force: true })
}

export async function lockedRows(db: Executor, today = retentionToday()): Promise<LockedRows> {
  return {
    documents: await db.select().from(documents).where(gte(documents.lockedUntil, today)),
    issued_invoices: await db.select().from(issuedInvoices).where(gte(issuedInvoices.lockedUntil, today)),
  }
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
export async function reachable(db: Executor, row: Refs): Promise<Refs> {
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
// und Einspielen. Eine ausgestellte Rechnung kommt ganz zurück, wie sie war (`keepLockedInvoices`). Liefert, wie viele
// Dokumente es betraf, und wie viele Rechnungen.
export async function keepLocked(db: Executor, before: LockedRows): Promise<number> {
  return (await keepLockedRows(db, before)).documents
}
export type KeptLocked = { documents: number; invoices: number }
export async function keepLockedRows(db: Executor, before: LockedRows): Promise<KeptLocked> {
  const documentsKept = await keepLockedDocuments(db, before.documents)
  return { documents: documentsKept, invoices: await keepLockedInvoices(db, before.issued_invoices) }
}

// Das Archiv der Rechnungen (#316, E9): Eine fehlende Zeile kommt wieder, eine geänderte bekommt jede Spalte zurück.
async function keepLockedInvoices(db: Executor, before: readonly LockedInvoiceRow[]): Promise<number> {
  let kept = 0
  for (const row of before) {
    const [now] = await db.select().from(issuedInvoices).where(eq(issuedInvoices.number, row.number))
    if (!now) {
      await db.insert(issuedInvoices).values(row)
      kept++
      continue
    }
    const changed = (Object.keys(row) as (keyof LockedInvoiceRow)[]).some((c) => now[c] !== row[c])
    if (!changed) continue
    const { number: _number, ...rest } = row
    await db.update(issuedInvoices).set(rest).where(eq(issuedInvoices.number, row.number))
    kept++
  }
  return kept
}

async function keepLockedDocuments(db: Executor, before: readonly LockedRow[]): Promise<number> {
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
export const keptInvoicesNote = (n: number): string =>
  n === 1 ? 'Eine ausgestellte Rechnung in der Aufbewahrungsfrist bleibt erhalten.' : `${n} ausgestellte Rechnungen in der Aufbewahrungsfrist bleiben erhalten.`
// Beide Sätze, je nach Zahl.
export const keptNotes = (kept: KeptLocked): string[] => [
  ...(kept.documents > 0 ? [keptLockedNote(kept.documents)] : []),
  ...(kept.invoices > 0 ? [keptInvoicesNote(kept.invoices)] : []),
]
