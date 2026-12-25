// Rücksprung im Verlauf (#318, Schritt 4): „Zu diesem Stand zurückkehren“.
//
// Zurückgenommen wird immer ein **Ende** des Journals: ein Eintrag und alles danach (Stand vor dem Eintrag) oder nur
// alles danach (Stand nach dem Eintrag), streng rückwärts, neueste Zeile zuerst, in einer Transaktion durch die
// Schreibschlange. „Rückgängig“ am obersten Eintrag ist derselbe Weg mit genau einem Eintrag.
//
// **Warum kein selektives Rückgängig**: Ein Rücksprung kehrt in einen Zustand zurück, der nachweislich gültig war (er
// bestand, und jede Schreibprüfung hatte ihn zugelassen). Einen einzelnen Eintrag mitten aus dem Verlauf
// herauszunehmen bräuchte eine Regel, welche späteren Änderungen von ihm abhängen; jeder Fehler darin ergäbe einen
// Bestand, den es nie gab und den keine Prüfung gesehen hat, in einem Programm, das Geld verteilt.
//
// **Wie**: Für jede Zeile des Journals ab der ersten zurückzunehmenden Gruppe, von der neuesten zur ältesten, das
// Gegenstück: ein Einfügen wird gelöscht, ein Löschen mit seinem Vorher-Bild samt `rowid` wieder eingefügt, eine
// Änderung bekommt ihr Vorher-Bild. Die Fremdschlüssel werden bis zum Ende der Transaktion aufgeschoben
// (`defer_foreign_keys`): Eine Kaskade erfasst Eltern und Kinder in einer Reihenfolge, die SQLite bestimmt, und
// rückwärts eingefügt kämen Kinder sonst vor ihre Eltern. Am Ende prüfen `PRAGMA foreign_key_check` und die Prüfungen
// des Wiederherstellens den ganzen Bestand (das Sicherheitsnetz; durch die Bauart greift es nicht, die Invariante in
// invariant-ruecksprung.test.ts bestätigt das).
//
// **Grenzen** (jede mit Satz in der Vorschau):
// - Abschluss und Wiederöffnen (`FROZEN_TABLES`): Liegt im Bereich eine Gruppe, die eine dieser Tabellen ändert, wird
//   abgelehnt. So verschwindet nie still ein zugestellter, eingefrorener Stand, und es entsteht keiner, den niemand
//   abgeschlossen hat. Über „Wieder öffnen“ (mit Verlauf der Abschlüsse) geht es bewusst; danach ist der Rücksprung bis
//   nach dem Wiederöffnen möglich, nicht darüber hinweg.
// - „Rechnung ausstellen“ (#316, D4): eine Gruppe mit neuer Zeile in `issued_invoices`; die Rechnung bleibt im Archiv.
// - Gruppen von vor der letzten Migration (`schema_steps`): nur lesbar.
// - Schranken (`barrier`: Backup, Vorversion, Umstieg): Der Stand davor steht nicht in dieser Datei.
// - Dateien: Ein Beleg oder ein Logo, das der Stand wieder nennt, kommt aus dem Papierkorb zurück; fehlt es dort,
//   wird abgelehnt, außer sie fehlte schon, als der Eintrag zuletzt ausgetragen wurde (`goneBefore`). Ist die Datei
//   inzwischen wieder da und ihr Beleg nachgetragen, nimmt die alte Zeile dessen Platz ein (`replaceBackfilled`).
//
// Die Vorschau trägt `kind: 'journal'`. Geht ein Stand Schritt für Schritt nicht, aber liegt er als Sicherung vor, nimmt
// die Route stattdessen die Vorschau mit `kind: 'snapshot'` (snapshotPreview.ts, `snapshotFallback` in index.ts).

import { keepLockedRows, type KeptLocked, keptNotes, lockedRows } from '../retention.ts'
import { createHash } from 'node:crypto'
import { and, eq, gte, inArray, ne, sql } from 'drizzle-orm'
import type { Database, Executor } from './client.ts'
import { changeGroups, changeLog, uploads } from './schema.ts'
import { collapse, currentGroupId, groupTitle, INSERT_CURRENT_GROUP, latestBarrierId, Resolver, ROWID, type JournalSchema, type LogRow } from './journal.ts'
import { crossPropertyViolations, orphanPeriodKeys } from './repository.ts'
import { heatingPlantViolations } from './heating.ts'
import { existsIn, linkIn, moveToTrash, restoreFromTrash, storeDir, trashDir, type FileStore } from '../trash.ts'
import { referencedFiles } from './fileRefs.ts'
import { MISSING_FILE_ROUTE, REVERT_ROUTE } from '../journalRoutes.ts'

// Die Tabellen der Abschlüsse. Eine neue Abschlusstabelle gehört hierher (Checkliste in db/CLAUDE.md).
export const FROZEN_TABLES = ['closed_settlements', 'closed_settlement_history', 'closed_heating_settlements', 'closed_heating_settlement_history', 'supplementary_settlements'] as const

// Ausdrückliche Zustimmungen des Nutzers (Durchsicht von PR #439, M2): Ein Rücksprung setzt und entfernt sie nie, ein
// Widerruf bleibt ein Widerruf. Eine neue Spalte, die eine Zustimmung hält, gehört hierher (Wächter in journal.test.ts:
// jede Spalte, deren Name nach Zustimmung klingt).
// `fallback`: die Werte einer Zeile, die es vorher nicht gab, wenn NULL nicht erlaubt ist. Die Kontoart (#188,
// Integrationsdurchsicht D3) ist eine Zustimmung: „nur für die Vermietung“ heißt, dass jeder Umsatz einzeln gespeichert
// wird, auch ein privater; ohne Bestätigung jetzt gilt das Mischkonto. Art und Zeitpunkt fallen nur zusammen zurück
// (Bedingung `bank_accounts_rental_valid`), deshalb in einer Anweisung.
export const CONSENT_COLUMNS: Readonly<Record<string, { key: string, columns: readonly string[], fallback?: readonly unknown[] }>> = {
  ai_slots: { key: 'slot', columns: ['consent_url', 'consent_model', 'consent_date'] },
  settings: { key: 'id', columns: ['update_check'] },
  bank_accounts: { key: 'id', columns: ['kind', 'rental_confirmed_at'], fallback: ['mixed', null] },
}

export type ConsentSnapshot = Map<string, Map<string, unknown[]>>

// Die Zustimmungen vor dem Rücksprung, je Tabelle und Schlüssel.
export async function consentSnapshot(db: Executor): Promise<ConsentSnapshot> {
  const out: ConsentSnapshot = new Map()
  for (const [table, { key, columns }] of Object.entries(CONSENT_COLUMNS)) {
    const rows = await db.all<unknown[]>(sql`SELECT ${sql.identifier(key)}, ${sql.join(columns.map((c) => sql.identifier(c)), sql`, `)} FROM ${sql.identifier(table)}`)
    out.set(table, new Map(rows.map((r) => [String(r[0]), r.slice(1)])))
  }
  return out
}

// Danach: Jede Zeile trägt die Zustimmung von vorher; eine Zeile, die es vorher nicht gab, trägt keine. So setzt ein
// Rücksprung nie eine Zustimmung, die gerade nicht besteht, und holt keinen Widerruf zurück. (Eine Zeile, die der
// Rücksprung entfernt, nimmt ihre Zustimmung mit; das ist erlaubt.)
export async function restoreConsent(db: Executor, before: ConsentSnapshot): Promise<void> {
  for (const [table, { key, columns, fallback }] of Object.entries(CONSENT_COLUMNS)) {
    const rows = await db.all<unknown[]>(sql`SELECT ${sql.identifier(key)} FROM ${sql.identifier(table)}`)
    for (const [k] of rows) {
      const values = before.get(table)?.get(String(k)) ?? fallback ?? columns.map(() => null)
      const sets = columns.map((c, i) => sql`${sql.identifier(c)} = ${values[i] ?? null}`)
      await db.run(sql`UPDATE ${sql.identifier(table)} SET ${sql.join(sets, sql`, `)} WHERE ${sql.identifier(key)} = ${k}`)
    }
  }
}

export type RevertMode = 'including' | 'after'
export const isRevertMode = (value: unknown): value is RevertMode => value === 'including' || value === 'after'

export type RevertEntry = { id: number, at: string, title: string, rows: number, reverted: boolean }

export type RevertPreview = {
  kind: 'journal'
  mode: RevertMode
  entry: { id: number, firstId: number, at: string, title: string }
  // Die erste zurückzunehmende Gruppe; alles ab ihr wird zurückgenommen.
  startId: number
  // Was zurückgenommen wird, je Eintrag, neueste zuerst.
  entries: RevertEntry[]
  changes: number
  // Leer heißt: Der Rücksprung geht. Sonst je Grenze ein Satz.
  refusals: string[]
  files: { restore: number, trash: number }
  // Was außerdem zu wissen ist (M2: Zustimmungen bleiben, wie sie sind).
  notes: string[]
  // Die Abrechnungen, deren Abschluss, Wiederöffnen oder Versanddatum im Bereich liegt (Objekt und Jahr). Dann führt
  // auch kein Weg über eine Sicherung (Durchsicht von PR #442, M2).
  frozen: string[]
  token: string
}

export const CONSENT_NOTE =
  'Zustimmungen (die Übermittlung an einen KI-Dienst, die Abfrage nach Updates) nimmt der Rücksprung nicht zurück; sie bleiben, wie sie gerade sind.'

// Ein Rücksprung, der nicht geht (409). `preview` trägt die neue Vorschau, wenn die Marke nicht mehr stimmte.
export class RevertRefused extends Error {
  readonly preview: RevertPreview | null
  constructor(message: string, preview: RevertPreview | null = null) {
    super(message)
    this.preview = preview
  }
}

type GroupRow = typeof changeGroups.$inferSelect
type Image = Record<string, unknown>

const parseImage = (text: string | null): Image | null => {
  if (text === null) return null
  const value: unknown = JSON.parse(text)
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Image) : null
}

// Ein Zeitpunkt für einen Satz, wie ihn ein Vermieter in Deutschland liest.
export function berlinTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
  } catch {
    return iso.slice(0, 16).replace('T', ' ')
  }
}

// Die Gruppen eines Eintrags (eine Anfrage, siehe `requestId`): die jüngste ist der Eintrag.
async function entryGroups(db: Executor, id: number): Promise<GroupRow[] | null> {
  const group = await db.select().from(changeGroups).where(sql`${changeGroups.id} = ${id}`).get()
  if (!group) return null
  if (group.requestId === null) return [group]
  return db.select().from(changeGroups).where(sql`${changeGroups.requestId} = ${group.requestId} AND ${changeGroups.id} <= ${id}`).orderBy(changeGroups.id).all()
}

type Range = { mode: RevertMode, entry: RevertPreview['entry'], startId: number, groups: GroupRow[], rows: Map<number, LogRow[]> }

async function rangeOf(db: Executor, schema: JournalSchema, id: number, mode: RevertMode): Promise<Range | null> {
  const own = await entryGroups(db, id)
  if (!own) return null
  const resolver = new Resolver(db, schema)
  const ownRows = await db.select().from(changeLog).where(inArray(changeLog.groupId, own.map((g) => g.id))).orderBy(changeLog.id).all()
  const newest = own[own.length - 1]
  const entry = {
    id: newest.id,
    firstId: own[0].id,
    at: newest.at,
    title: await groupTitle(newest.description, newest.subjectTable, ownRows, resolver),
  }
  const startId = mode === 'including' ? entry.firstId : entry.id + 1
  const groups = await db.select().from(changeGroups).where(gte(changeGroups.id, startId)).orderBy(changeGroups.id).all()
  const rows = new Map<number, LogRow[]>(groups.map((g) => [g.id, []]))
  for (const row of await db.select().from(changeLog).where(gte(changeLog.groupId, startId)).orderBy(changeLog.id).all()) rows.get(row.groupId)?.push(row)
  return { mode, entry, startId, groups, rows }
}

// Die Einträge des Bereichs, neueste zuerst: Gruppen einer Anfrage zusammen.
async function entriesOf(db: Executor, schema: JournalSchema, range: Range): Promise<RevertEntry[]> {
  const resolver = new Resolver(db, schema)
  const byEntry = new Map<string, GroupRow[]>()
  for (const g of range.groups) {
    const key = g.requestId === null ? `#${g.id}` : `r${g.requestId}`
    const list = byEntry.get(key)
    if (list) list.push(g)
    else byEntry.set(key, [g])
  }
  const out: RevertEntry[] = []
  for (const list of byEntry.values()) {
    const newest = list[list.length - 1]
    const rows = list.flatMap((g) => range.rows.get(g.id) ?? []).sort((a, b) => a.id - b.id)
    out.push({
      id: newest.id,
      at: newest.at,
      title: newest.barrier !== null ? newest.description : await groupTitle(newest.description, newest.subjectTable, rows, resolver),
      rows: collapse(rows).length,
      reverted: newest.revertedBy !== null,
    })
  }
  return out.sort((a, b) => b.id - a.id)
}

const BARRIER_TEXT: Record<string, (at: string) => string> = {
  restore: (at) =>
    `Am ${at} wurde ein Backup eingespielt. Schritt für Schritt führt kein Rücksprung über das Einspielen hinweg, denn der Stand davor steht nicht in diesem Verlauf. Er steht als Sicherung „Vor dem Einspielen eines Backups“ in der Zeitachse; von dort kehren Sie zu ihm zurück.`,
  priorVersion: (at) =>
    `Am ${at} wurde eine Sicherung eingespielt. Schritt für Schritt führt kein Rücksprung über das Einspielen hinweg, denn der Stand davor steht nicht in diesem Verlauf. Er steht als Sicherung „Vor dem Einspielen eines Backups“ in der Zeitachse; von dort kehren Sie zu ihm zurück.`,
  changeover: (at) =>
    `Am ${at} hat Mietfuchs Ihre Daten aus der früheren db.json übernommen. Davor gibt es keinen Verlauf; der frühere Stand liegt im Datenordner als „db.json.abgeloest“.`,
}

const SCHEMA_TEXT =
  'Im Bereich liegen Änderungen von vor dem letzten Update von Mietfuchs. Sie lassen sich lesen, aber nicht Schritt für Schritt zurücknehmen, denn ein Update kann den Aufbau der Daten ändern. ' +
  'Den Stand vor dem Update enthält die Sicherung „Vor dem Update …“ in der Zeitachse; von dort kehren Sie zu ihm zurück.'

const INVOICE_TAIL =
  'Eine ausgestellte Rechnung bleibt im Archiv (Aufbewahrung nach § 14b UStG), deshalb führt kein Rücksprung über diesen Eintrag. ' +
  'Ändern sich die Zahlen, stellt Mietfuchs beim nächsten Abschluss eine Berichtigung aus.'
const FROZEN_TAIL =
  'Ein Abschluss und ein Wiederöffnen lassen sich im Verlauf nicht zurücknehmen, damit kein zugestellter, eingefrorener Stand still verschwindet oder ohne Abschluss entsteht. ' +
  'Öffnen Sie die Abrechnung bei Bedarf bewusst mit „Wieder öffnen“ auf der Seite Abrechnung (der eingefrorene Stand bleibt dort im Verlauf der Abschlüsse). Danach können Sie bis zu diesem Wiederöffnen zurückkehren, aber nicht darüber hinweg.'
const SUPPLEMENT_TAIL = 'Eine Nachberechnung ist eingefroren wie die Abrechnung und lässt sich im Verlauf nicht zurücknehmen. Löschen lässt sie sich auf der Seite Abrechnung, solange kein Versanddatum eingetragen ist.'
// #699: Das gemeinsame Versanddatum steht am Abschluss selbst, das eines Mieters in einer eigenen Zeile.
const SENT_AT_TAIL =
  'Das gemeinsame Versanddatum gehört zum Abschluss und lässt sich nur auf der Seite Abrechnung ändern, auch wieder auf den alten Tag. ' +
  'Zurücknehmen lässt sich im Verlauf ein Versand, der nur für einen Mieter eingetragen ist.'

// Ein Zeitraum für einen Satz: das Kalenderjahr, sonst der Monat des Beginns.
const periodText = (period: unknown): string => {
  if (typeof period !== 'string') return ''
  const m = /^(\d{4})-(\d{2})$/.exec(period)
  if (!m) return period
  return m[2] === '01' ? m[1] : `ab ${m[2]}.${m[1]}`
}

// Welche Abrechnungen die Zeilen der Abschlusstabellen betreffen, als Text mit Objekt und Jahr („Abrechnung 2024 für
// „Lindenweg 12““, „Heizkostenabrechnung 2024 der Anlage „Gas“ für „Lindenweg 12““). Durchsicht von PR #442, M2: Der
// Vermieter soll wissen, welcher zugestellte Stand betroffen ist. Objekt und Anlage aus dem Bestand; fehlen sie dort,
// steht die Abrechnung ohne Namen da.
export async function frozenLabels(db: Executor, rows: readonly LogRow[]): Promise<string[]> {
  const out = new Set<string>()
  const nameOf = async (table: 'properties' | 'heating_plants', id: unknown): Promise<{ name: string, propertyId: unknown } | null> => {
    if (typeof id !== 'string') return null
    const row = table === 'properties'
      ? await db.get<[string, string]>(sql`SELECT name, id FROM properties WHERE id = ${id}`)
      : await db.get<[string, string]>(sql`SELECT name, property_id FROM heating_plants WHERE id = ${id}`)
    return row ? { name: String(row[0]), propertyId: row[1] } : null
  }
  for (const r of rows) {
    if (!(FROZEN_TABLES as readonly string[]).includes(r.tableName)) continue
    const image = parseImage(r.after) ?? parseImage(r.before) ?? {}
    const period = periodText(image.period)
    if (r.tableName === 'supplementary_settlements') {
      const closed = typeof image.closed_id === 'string' ? await db.get<[string, string]>(sql`SELECT period, property_id FROM closed_settlements WHERE id = ${image.closed_id}`) : undefined
      const property = closed ? await nameOf('properties', closed[1]) : null
      out.add(`Nachberechnung${closed ? ` ${periodText(closed[0])}` : ''}${property ? ` für „${property.name}“` : ''}`)
    } else if (r.tableName.includes('heating')) {
      const plant = await nameOf('heating_plants', image.plant_id)
      const property = plant ? await nameOf('properties', plant.propertyId) : null
      out.add(`Heizkostenabrechnung ${period}${plant?.name ? ` der Anlage „${plant.name}“` : ''}${property ? ` für „${property.name}“` : ''}`)
    } else {
      const property = await nameOf('properties', image.property_id)
      out.add(`Abrechnung ${period}${property ? ` für „${property.name}“` : ''}`)
    }
  }
  return [...out]
}

// Die Grenzen, die sich ohne Probelauf erkennen lassen, und die Abrechnungen, deren Abschluss im Bereich liegt.
async function staticRefusals(db: Executor, schema: JournalSchema, range: Range, schemaSteps: number): Promise<{ refusals: string[], frozen: string[] }> {
  const out: string[] = []
  if (range.groups.length === 0) return { refusals: ['Nach diesem Eintrag gibt es keine Änderung, also ist nichts zurückzunehmen.'], frozen: [] }
  const barrierId = await latestBarrierId(db)
  for (const g of range.groups) {
    if (g.barrier !== null) out.push(BARRIER_TEXT[g.barrier]?.(berlinTime(g.at)) ?? 'Über diese Stelle des Verlaufs führt kein Rücksprung.')
  }
  if (out.length === 0 && range.startId < barrierId) out.push('Über das Einspielen eines Backups oder einer Sicherung hinweg führt kein Rücksprung.')
  if (range.groups.some((g) => g.schemaSteps !== schemaSteps)) out.push(SCHEMA_TEXT)
  const resolver = new Resolver(db, schema)
  const frozen = range.groups.filter((g) => (range.rows.get(g.id) ?? []).some((r) => (FROZEN_TABLES as readonly string[]).includes(r.tableName)))
  const labels = new Set<string>()
  for (const g of frozen) {
    const rows = range.rows.get(g.id) ?? []
    const main = rows.find((r) => r.tableName === 'closed_settlements' || r.tableName === 'closed_heating_settlements')
    const supplement = main ? undefined : rows.find((r) => r.tableName === 'supplementary_settlements')
    const what = supplement ? (supplement.op === 'insert' ? 'legt eine Nachberechnung an' : supplement.op === 'delete' ? 'löscht eine Nachberechnung' : 'ändert das Versanddatum einer Nachberechnung')
      : main?.op === 'insert' ? 'schließt eine Abrechnung ab' : main?.op === 'delete' ? 'öffnet eine abgeschlossene Abrechnung wieder' : 'ändert eine abgeschlossene Abrechnung'
    const these = await frozenLabels(db, rows)
    for (const l of these) labels.add(l)
    out.push(`„${await groupTitle(g.description, g.subjectTable, rows, resolver)}“ vom ${berlinTime(g.at)} ${what}.${these.length > 0 ? ` Betroffen: ${these.join(', ')}.` : ''}`)
  }
  const supplements = frozen.filter((g) => (range.rows.get(g.id) ?? []).some((r) => r.tableName === 'supplementary_settlements'))
  if (frozen.length > supplements.length) out.push(FROZEN_TAIL)
  if (supplements.length > 0) out.push(SUPPLEMENT_TAIL)
  if (frozen.some((g) => (range.rows.get(g.id) ?? []).some((r) => r.op === 'update' && (r.tableName === 'closed_settlements' || r.tableName === 'closed_heating_settlements')))) out.push(SENT_AT_TAIL)
  // #316 (D4): „Rechnung ausstellen“ legt Zeilen im Archiv der Rechnungen an (gesperrt, § 14b UStG). Ein Rücksprung holte
  // sie danach zurück (`keepLockedRows`), der Stand vor dem Eintrag entstünde also nicht; die Rechnung ist ausgestellt.
  // Abschlüsse mit Rechnung lehnt schon `FROZEN_TABLES` ab.
  for (const g of range.groups) {
    if (frozen.includes(g)) continue
    const rows = range.rows.get(g.id) ?? []
    if (!rows.some((r) => r.tableName === 'issued_invoices' && r.op === 'insert')) continue
    out.push(`„${await groupTitle(g.description, g.subjectTable, rows, resolver)}“ vom ${berlinTime(g.at)} stellt eine Rechnung aus. ${INVOICE_TAIL}`)
  }
  return { refusals: out, frozen: [...labels] }
}

// ---------- Dateien ----------

type FilePlan = { restore: [FileStore, string][], trash: [FileStore, string][], missing: [FileStore, string][] }

function filePlan(dataDir: string, before: Map<FileStore, Set<string>>, after: Map<FileStore, Set<string>>): FilePlan {
  const plan: FilePlan = { restore: [], trash: [], missing: [] }
  for (const [store, names] of after) {
    const had = before.get(store) ?? new Set()
    for (const name of names) {
      if (had.has(name) || existsIn(storeDir(dataDir, store), name)) continue
      if (existsIn(trashDir(dataDir, store), name) || linkIn(trashDir(dataDir, store), name)) plan.restore.push([store, name])
      else plan.missing.push([store, name])
    }
    for (const name of had) {
      if (!names.has(name) && (existsIn(storeDir(dataDir, store), name) || linkIn(storeDir(dataDir, store), name))) plan.trash.push([store, name])
    }
  }
  return plan
}

// Dateien, die schon fehlten, als ihr Eintrag ausgetragen wurde (#1294, `MISSING_FILE_ROUTE`): Der Rücksprung bringt den
// Eintrag zurück, wie er war, ohne Datei. Es zählt nur das jüngste Löschen eines Namens: Kam die Datei wieder und wurde
// der Beleg danach gewöhnlich gelöscht, muss sie im Papierkorb liegen. Ein Rücksprung zählt dabei nicht, er wiederholt nur
// ein früheres Löschen; so geht auch „Rückgängig“ zu einem Rücksprung.
async function goneBefore(db: Executor): Promise<Set<string>> {
  const rows = await db.select({ before: changeLog.before, route: changeGroups.route }).from(changeLog).innerJoin(changeGroups, eq(changeGroups.id, changeLog.groupId))
    .where(and(ne(changeGroups.route, REVERT_ROUTE), inArray(changeLog.tableName, ['uploads', 'documents']), eq(changeLog.op, 'delete'))).orderBy(changeLog.id)
  const last = new Map<unknown, string>(rows.map((r) => [parseImage(r.before)?.file, r.route]))
  return new Set([...last].flatMap(([file, route]) => (typeof file === 'string' && route === MISSING_FILE_ROUTE ? [file] : [])))
}

// Verschiebt die Dateien **nach dem Festschreiben** (Durchsicht von PR #439, K1): Vorher hieße ein Fehler beim
// Festschreiben, dass Dateien schon verschoben sind, deren Zeilen es nicht gibt. Scheitert hier eine Datei, steht das auf
// der Konsole: Eine, die zurück sollte, holt der Abgleich beim nächsten Start (`reconcileFiles`), eine, die in den
// Papierkorb sollte, bleibt im Belegordner liegen (harmlos; der Abgleich legt nie etwas in den Papierkorb).
async function moveFiles(dataDir: string, plan: FilePlan): Promise<void> {
  for (const [store, name] of plan.restore) {
    try {
      await restoreFromTrash(dataDir, store, name)
    } catch (err) {
      console.error(`Rücksprung: ${name} ließ sich nicht aus dem Papierkorb zurückholen (${String(err)}); der nächste Start versucht es erneut.`)
    }
  }
  for (const [store, name] of plan.trash) {
    try {
      await moveToTrash(dataDir, store, name)
    } catch (err) {
      console.error(`Rücksprung: ${name} ließ sich nicht in den Papierkorb legen (${String(err)}); er bleibt im Ordner liegen.`)
    }
  }
}

// ---------- Zurücknehmen ----------

function sqlValue(value: unknown): unknown {
  if (value !== null && typeof value === 'object') {
    if ('$blob' in value && typeof value.$blob === 'string') return Buffer.from(value.$blob, 'hex')
    // Ein ausgelassener eingefrorener Stand (`OMITTED_COLUMNS`) lässt sich nicht wiederherstellen; Abschlusstabellen
    // sind deshalb gesperrt, und hier kommt keiner an.
    throw new RevertRefused('Eine Zeile des Verlaufs ist nicht vollständig gespeichert und lässt sich nicht wiederherstellen.')
  }
  return value
}

const keyCondition = (table: string, key: Image) => {
  const parts = Object.entries(key).map(([column, value]) =>
    column === 'rowid' ? sql`rowid = ${sqlValue(value)}` : sql`${sql.identifier(column)} = ${sqlValue(value)}`)
  if (parts.length === 0) throw new Error(`Zeile ohne Schlüssel in ${table}`)
  return sql.join(parts, sql` AND `)
}

// Kommt eine Datei ohne Zeile in den Belegordner zurück, trägt die Liste der Belege ihre Zeile nach, ohne Verlauf (#1294).
// Beim Zurücknehmen des Löschens steht sie dann im Weg, und die alte Zeile nimmt ihren Platz ein. Was der Verlauf über die
// nachgetragene kennt, ist hier schon zurückgenommen; trägt sie trotzdem Angaben, gingen sie still verloren. Größe und
// Prüfsumme bleiben die der Datei, die jetzt daliegt.
async function replaceBackfilled(db: Executor, before: Image): Promise<boolean> {
  if (typeof before.file !== 'string') return false
  const [standing] = await db.select().from(uploads).where(eq(uploads.file, before.file))
  if (!standing) return false
  const { propertyId, year, period, invoiceDate, folderId, serial, kind } = standing
  if ([propertyId, year, period, invoiceDate, folderId, serial].some((v) => v !== null) || kind !== 'receipt') {
    throw new RevertRefused(`Der Beleg „${standing.originalName}“ ist inzwischen wieder eingetragen und trägt eigene Angaben, die der Rücksprung überschriebe. Deshalb ist nichts geändert. Löschen Sie den Beleg zuerst im Eingang, wenn Sie zu diesem Stand zurückkehren möchten.`)
  }
  const sets = Object.keys(before).filter((c) => !['file', 'size_bytes', 'sha256'].includes(c))
    .map((c) => sql`${c === ROWID ? sql.raw('rowid') : sql.identifier(c)} = ${sqlValue(before[c])}`)
  await db.run(sql`UPDATE uploads SET ${sql.join(sets, sql`, `)} WHERE file = ${before.file}`)
  return true
}

async function inverse(db: Executor, row: LogRow): Promise<void> {
  const table = sql.identifier(row.tableName)
  const key = parseImage(row.rowKey) ?? {}
  if (row.op === 'insert') {
    await db.run(sql`DELETE FROM ${table} WHERE ${keyCondition(row.tableName, key)}`)
    return
  }
  const before = parseImage(row.before)
  if (!before) throw new Error(`Zeile ohne Vorher-Stand in ${row.tableName}`)
  const columns = Object.keys(before).filter((c) => c !== ROWID)
  if (row.op === 'delete') {
    const rowid = before[ROWID]
    // Trägt eine Zeile mit anderem Schlüssel die alte `rowid`, rückt sie ans Ende (#494). Jede erfasste Zeile danach
    // ist schon zurückgenommen; dort steht also eine, deren `rowid` das Journal nicht kennt: eine ohne Journal
    // entstandene (`unjournaled`, die Zeile eines Belegs ohne Zeile) oder eine, die in 0.13 eine Gruppe ohne Änderung
    // verschoben hat, bevor `restoreRowids` sie zurückgab. Das heilt auch einen schon betroffenen Verlauf. Das
    // Verschieben selbst wird nicht erfasst (nur die `rowid` ändert sich, der Trigger sieht keine Spalte): Nach der
    // Rücknahme des Rücksprungs steht die Zeile nicht wieder auf ihrer alten `rowid`, harmlos, es betrifft nur die
    // Reihenfolge. Eine Zeile mit demselben Schlüssel bleibt, wo sie ist (bei INTEGER PRIMARY KEY ist die `rowid` der
    // Schlüssel), und das Einfügen scheitert wie bisher.
    if (typeof rowid === 'number') {
      await db.run(sql`UPDATE ${table} SET rowid = (SELECT max(rowid) + 1 FROM ${table}) WHERE rowid = ${rowid} AND NOT (${keyCondition(row.tableName, key)})`)
    }
    if (row.tableName === 'uploads' && await replaceBackfilled(db, before)) return
    const names = [...(typeof rowid === 'number' ? [sql.raw('rowid')] : []), ...columns.map((c) => sql.identifier(c))]
    const values = [...(typeof rowid === 'number' ? [sql`${rowid}`] : []), ...columns.map((c) => sql`${sqlValue(before[c])}`)]
    await db.run(sql`INSERT INTO ${table} (${sql.join(names, sql`, `)}) VALUES (${sql.join(values, sql`, `)})`)
    return
  }
  const sets = columns.map((c) => sql`${sql.identifier(c)} = ${sqlValue(before[c])}`)
  await db.run(sql`UPDATE ${table} SET ${sql.join(sets, sql`, `)} WHERE ${keyCondition(row.tableName, key)}`)
}

// Das Sicherheitsnetz nach dem Zurücknehmen: dieselben Prüfungen wie beim Wiederherstellen eines Backups.
async function stockProblems(db: Executor): Promise<string[]> {
  const fk = await db.all<[string, number, string, number]>(sql`PRAGMA foreign_key_check`)
  const out = fk.slice(0, 3).map((r) => `Eine Zeile in „${String(r[0])}“ verwiese auf eine fehlende in „${String(r[2])}“.`)
  out.push(...(await crossPropertyViolations(db)), ...(await orphanPeriodKeys(db)), ...(await heatingPlantViolations(db)))
  return out
}

async function applyRange(db: Executor, range: Range, dataDir: string): Promise<FilePlan & { keptLocked: KeptLocked }> {
  const before = await referencedFiles(db)
  await db.run(sql`PRAGMA defer_foreign_keys = ON`)
  const rows = range.groups.flatMap((g) => range.rows.get(g.id) ?? []).sort((a, b) => b.id - a.id)
  const consent = await consentSnapshot(db)
  // Gesperrte Dokumente (#802, retention.ts): Der Rücksprung entfernt und ändert sie nie, nur ihren Bezug.
  const locked = await lockedRows(db)
  for (const row of rows) await inverse(db, row)
  await restoreConsent(db, consent)
  const keptLocked = await keepLockedRows(db, locked)
  const problems = await stockProblems(db)
  if (problems.length > 0) {
    throw new RevertRefused(`Nach dem Rücksprung stimmte der Bestand nicht; deshalb ist nichts geändert. ${problems.slice(0, 3).join(' ')}`)
  }
  const plan = filePlan(dataDir, before, await referencedFiles(db))
  if (plan.missing.length > 0) {
    const gone = await goneBefore(db)
    plan.missing = plan.missing.filter(([, name]) => !gone.has(name))
  }
  if (plan.missing.length > 0) {
    const names = plan.missing.slice(0, 3).map(([, name]) => `„${name}“`).join(', ')
    throw new RevertRefused(
      `Der Stand nennt ${plan.missing.length === 1 ? 'eine Datei' : `${plan.missing.length} Dateien`} (${names}), die weder im Datenordner noch im Papierkorb liegt; ` +
        'ohne sie wäre der Beleg, das Dokument bzw. das Logo verloren. Deshalb ist nichts geändert. Der Papierkorb wird mit dem Verlauf nach zwölf Monaten geleert.',
    )
  }
  return { ...plan, keptLocked }
}

class Rollback extends Error {
  readonly plan: FilePlan & { keptLocked: KeptLocked }
  constructor(plan: FilePlan & { keptLocked: KeptLocked }) {
    super('Probelauf')
    this.plan = plan
  }
}

// Die Marke steht für den Bereich: welche Einträge mit wie vielen Änderungen. Kommt ein Eintrag hinzu, ändert sie sich.
const tokenOf = (p: Pick<RevertPreview, 'kind' | 'mode' | 'entry' | 'startId' | 'entries' | 'changes'>): string =>
  createHash('sha256').update(JSON.stringify([p.kind, p.mode, p.entry, p.startId, p.entries, p.changes])).digest('hex').slice(0, 32)

type Plan = { range: Range, entries: RevertEntry[], refusals: string[], frozen: string[], token: string }

// Bereich, Einträge, die Grenzen ohne Probelauf und die Marke.
// `blocked`: Gründe des Aufrufers, etwa eine laufende KI-Auswertung (K2).
async function planOf(db: Executor, schema: JournalSchema, id: number, mode: RevertMode, schemaSteps: number, blocked: readonly string[]): Promise<Plan | null> {
  const range = await rangeOf(db, schema, id, mode)
  if (!range) return null
  const found = await staticRefusals(db, schema, range, schemaSteps)
  const refusals = [...blocked, ...found.refusals]
  const entries = await entriesOf(db, schema, range)
  const changes = entries.reduce((sum, e) => sum + e.rows, 0)
  return { range, entries, refusals, frozen: found.frozen, token: tokenOf({ kind: 'journal', mode, entry: range.entry, startId: range.startId, entries, changes }) }
}

// Die Vorschau: was zurückgenommen würde, und ob es geht. Der Probelauf schreibt in einer Transaktion und rollt
// zurück; er läuft durch die Schreibschlange ohne Gruppe (DRY_RUN_ROUTES).
export async function previewRevert(
  db: Database, schema: JournalSchema, id: number, mode: RevertMode, schemaSteps: number, dataDir: string, blocked: readonly string[] = [],
): Promise<RevertPreview | null> {
  const plan = await planOf(db, schema, id, mode, schemaSteps, blocked)
  if (!plan) return null
  const refusals = [...plan.refusals]
  let files = { restore: 0, trash: 0 }
  let keptLocked: KeptLocked = { documents: 0, invoices: 0 }
  if (refusals.length === 0) {
    try {
      await db.transaction(async (tx) => {
        throw new Rollback(await applyRange(tx, plan.range, dataDir))
      })
    } catch (err) {
      if (err instanceof Rollback) {
        files = { restore: err.plan.restore.length, trash: err.plan.trash.length }
        keptLocked = err.plan.keptLocked
      }
      else if (err instanceof RevertRefused) refusals.push(err.message)
      else throw err
    }
  }
  return {
    kind: 'journal',
    mode,
    entry: plan.range.entry,
    startId: plan.range.startId,
    entries: plan.entries,
    changes: plan.entries.reduce((sum, e) => sum + e.rows, 0),
    refusals,
    files,
    notes: [CONSENT_NOTE, ...keptNotes(keptLocked)],
    frozen: plan.frozen,
    token: plan.token,
  }
}

// Der Satz der Gruppe des Rücksprungs.
function revertDescription(range: Range, entries: RevertEntry[]): string {
  const at = berlinTime(range.entry.at)
  if (range.mode === 'including' && entries.length === 1) return `Rückgängig: ${range.entry.title}`
  return range.mode === 'including'
    ? `Zurückgekehrt zum Stand vor „${range.entry.title}“ vom ${at}`
    : `Zurückgekehrt zum Stand nach „${range.entry.title}“ vom ${at}`
}

// Der Rücksprung. Läuft in der Schreibschlange mit Gruppe (der Satz der Route wird hier durch den genauen ersetzt); die
// Marke muss die der Vorschau sein, sonst 409 mit neuer Vorschau. Ohne Zustimmung wird nichts geschrieben.
export async function applyRevert(
  db: Database, schema: JournalSchema, id: number, mode: RevertMode, token: unknown, schemaSteps: number, dataDir: string, blocked: readonly string[] = [],
): Promise<{ groupId: number | null, reverted: number } | null> {
  const plan = await planOf(db, schema, id, mode, schemaSteps, blocked)
  if (!plan) return null
  const refuse = async (message: string) => new RevertRefused(message, await previewRevert(db, schema, id, mode, schemaSteps, dataDir, blocked))
  if (token !== plan.token) throw await refuse('Der Verlauf hat sich inzwischen geändert. Bitte prüfen Sie den Rücksprung noch einmal.')
  if (plan.refusals.length > 0) throw await refuse(plan.refusals.join(' '))
  const { range, entries } = plan
  let groupId: number | null = null
  let files: FilePlan | null = null
  try {
    await db.transaction(async (tx) => {
      files = await applyRange(tx, range, dataDir)
      groupId = await currentGroupId(tx)
      if (groupId !== null) {
        // Die Gruppe des Rücksprungs gibt es, sobald er eine Zeile geändert hat; ohne Zeile (nur leere Gruppen im
        // Bereich) entsteht sie hier, damit die Markierung einen Bezug hat.
        await tx.run(sql.raw(INSERT_CURRENT_GROUP))
        // Was ein zurückgenommener Rücksprung zurückgenommen hatte, gilt wieder (außer es liegt selbst im Bereich).
        await tx.run(sql`UPDATE change_groups SET reverted_by = NULL WHERE reverted_by IN (SELECT id FROM change_groups WHERE id >= ${range.startId} AND id <> ${groupId})`)
        await tx.run(sql`UPDATE change_groups SET reverted_by = ${groupId} WHERE id >= ${range.startId} AND id <> ${groupId} AND reverted_by IS NULL`)
        await tx.run(sql`UPDATE change_groups SET description = ${revertDescription(range, entries)} WHERE id = ${groupId}`)
      }
    })
  } catch (err) {
    // Das Sicherheitsnetz oder eine fehlende Datei: zurückgerollt, die Antwort trägt die Vorschau mit dem Grund.
    if (err instanceof RevertRefused) throw await refuse(err.message)
    throw err
  }
  if (files) await moveFiles(dataDir, files)
  return { groupId, reverted: entries.length }
}
