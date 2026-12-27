// Das Änderungsjournal (#318, Schritte 2 und 3; Entwurf in
// docs/superpowers/specs/2026-10-24-journal-design.md).
//
// Neben dem Bestand steht, was jede schreibende Anfrage geändert hat: eine Gruppe je Anfrage
// (`change_groups`) und eine Zeile je geänderter Zeile (`change_log`) mit Vorher- und Nachher-Stand.
// Keine Berechnung liest es.
//
// **Die Trigger stehen nicht in der Datei.** Sie entstehen bei jedem Öffnen als TEMP TRIGGER auf den
// Tabellen von `main`, nach der Migrationskette und mit den Spalten, die die Datei gerade hat
// (`ensureJournal`). So verliert ein Migrationsschritt, der eine Tabelle neu baut (drizzle-kit:
// CREATE `__new_x`, kopieren, DROP, RENAME), keine Trigger, und eine neue Tabelle ist ohne Zutun
// dabei. Backup, Vorversionen und `VACUUM INTO` tragen nur die Daten; der Umstieg und der
// eingefrorene Eingang schreiben über eigene Verbindungen ohne Trigger.
//
// **Erfasst wird nur in einer Gruppe, und die Gruppe legt der erste Trigger an.** Die TEMP-Tabelle
// `journal_current` hält Kennung und Angaben der laufenden Gruppe; jeder Trigger legt die Gruppe an,
// wenn es sie noch nicht gibt, bevor er seine Zeile schreibt. Damit entsteht sie in der Transaktion der
// Arbeit: Rollt die zurück, ist auch die Gruppe weg, und ein Schreibvorgang ohne Änderung legt keine
// an. Vorher legte die Schlange die Gruppe vor der Arbeit in einem eigenen Schreibvorgang an und
// bestimmte danach in einem weiteren das Objekt; das waren zwei zusätzliche Festschreibungen je
// Anfrage und verdoppelte die Zeit eines einfachen Speicherns (Durchsicht von PR #430, S2). Gesetzt
// wird `journal_current` allein von der Schlange (open.ts) für einen Schreibvorgang mit Angabe zur
// Gruppe; das ist eine TEMP-Tabelle und kostet keine Festschreibung. Systemarbeit ohne Anfrage
// (Prüfsummen nachtragen, Schnappschuss, Migrationen, Aufräumen) bleibt draußen.
//
// **Das Objekt einer Gruppe wird beim Lesen bestimmt** (`groupProperties`), aus ihren Zeilen über die
// Fremdschlüssel. So kostet es beim Schreiben nichts, und ein später gelöschtes Objekt macht die
// Gruppe von selbst installationsweit (S6).

import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm'
import type { Connection, Database, Executor } from './client.ts'
import { apiSendings, changeGroups, changeLog, type JOURNAL_BARRIERS } from './schema.ts'
import { isJournalActorKind, isJournalKind, JOURNAL_KINDS, type JournalActor, type JournalActorKind, type JournalKind } from '../../../shared/journal.ts'
import { currentDescription, RENAMED_SENTENCES } from '../journalRoutes.ts'
import { periodLabel, periodOfKey } from '../../../shared/period.ts'
import { monthName } from '../../../shared/monthlyInfo.ts'
import type { PeriodRules } from '../../../shared/types.ts'
import { isWorkKind, WORK_KIND_LABELS } from '../../../shared/works.ts'

export { isJournalKind, JOURNAL_KINDS, type JournalKind }

export type JournalBarrier = (typeof JOURNAL_BARRIERS)[number]

// Wie lange Gruppen aufbewahrt werden (Datenschutz, siehe Entwurf). Aufgeräumt wird beim Öffnen und
// danach einmal am Tag (index.ts, zusammen mit der Vorversion).
export const JOURNAL_KEEP_MONTHS = 12

// Nie erfasst: das Journal selbst, die Buchführung von drizzle und SQLite, und der Zähler der Belegnummern
// (`serial_counter`, #802): Ein Rücksprung stellt ein gelöschtes Dokument mit seiner alten Nummer wieder her, der Zähler
// läuft nie zurück, sonst vergäbe er eine Nummer ein zweites Mal (Entwurf 7.1: „Eine gelöschte Nummer wird nicht neu
// vergeben“). Ebenso das Gedächtnis der Schnittstelle (`api_sendings`, #1247): Eine zurückgenommene Ablesung käme sonst mit der
// nächsten Wiederholung des anderen Programms still wieder. Und die Liste der Dokumente aus Paperless-ngx
// (`fetched_documents`, #1246): Liefe sie mit zurück, holte der nächste Lauf den zurückgenommenen Beleg wieder.
const NOT_JOURNALED = new Set(['change_groups', 'change_log', '__drizzle_migrations', 'serial_counter', 'api_sendings', 'fetched_documents'])

// Der eingefrorene Stand einer Abrechnung ist das größte Feld des Bestands und ändert sich nie
// (Abschließen legt ihn an, Wieder öffnen verschiebt ihn in den Verlauf, wo er erhalten bleibt).
// Er steht im Journal nur als Vermerk mit seiner Länge.
export const OMITTED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  closed_settlements: ['settlement'],
  closed_settlement_history: ['settlement'],
  supplementary_settlements: ['settlement'],
  closed_heating_settlements: ['settlement'],
  closed_heating_settlement_history: ['settlement'],
}

export const TRIGGER_PREFIX = 'journal_'
const OPS = ['insert', 'update', 'delete'] as const

export type TableInfo = {
  name: string
  columns: string[]
  // Die Spalten des Primärschlüssels in ihrer Reihenfolge; leer heißt: die rowid.
  key: string[]
  // Fremdschlüssel: eigene Spalte → Tabelle und Spalte darüber.
  parents: { column: string, table: string, to: string }[]
}

export type JournalSchema = Map<string, TableInfo>

const quoteId = (name: string): string => `"${name.replace(/"/g, '""')}"`
const quoteText = (text: string): string => `'${text.replace(/'/g, "''")}'`

// Die Tabellen, die erfasst werden, mit Spalten, Schlüssel und Fremdschlüsseln, so wie die Datei
// sie gerade hat.
export function journalSchema(connection: Pick<Connection, 'rows'>): JournalSchema {
  const names = connection
    .rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .map((row) => String(row[0]))
    .filter((name) => !NOT_JOURNALED.has(name))
  const schema: JournalSchema = new Map()
  for (const name of names) {
    const info = connection.rows(`PRAGMA table_info(${quoteId(name)})`)
    const columns = info.map((row) => String(row[1]))
    const key = info
      .filter((row) => Number(row[5]) > 0)
      .sort((a, b) => Number(a[5]) - Number(b[5]))
      .map((row) => String(row[1]))
    const parents = [
      ...connection
        .rows(`PRAGMA foreign_key_list(${quoteId(name)})`)
        .map((row) => ({ table: String(row[2]), column: String(row[3]), to: String(row[4]) })),
      ...(UNCONSTRAINED_PARENTS[name] ?? []),
    ]
    schema.set(name, { name, columns, key, parents })
  }
  return schema
}

// Verweise ohne Fremdschlüssel, die der Verlauf trotzdem mit Namen zeigt und dem Objekt zuordnet (#801, PR 5, Schritt
// 0120: `documents.equipment_id` und `work_id`; das Repository leert sie selbst).
const UNCONSTRAINED_PARENTS: Record<string, { table: string, column: string, to: string }[]> = {
  documents: [{ table: 'equipment', column: 'equipment_id', to: 'id' }, { table: 'works', column: 'work_id', to: 'id' }, { table: 'damages', column: 'damage_id', to: 'id' },
    // #802 (Schritt 0124): der Ordner der Ablage.
    { table: 'document_folders', column: 'folder_id', to: 'id' }],
  uploads: [{ table: 'document_folders', column: 'folder_id', to: 'id' }],
  // #1148: der Beleg am Darlehen, ohne Fremdschlüssel wie `cost_items.invoice_file`.
  loan_files: [{ table: 'uploads', column: 'file', to: 'file' }],
  // Der Anker eines Ordners (#802): höchstens einer, ohne Fremdschlüssel, damit ein gelöschter Anker den Ordner nicht mitnimmt.
  document_folders: [{ table: 'units', column: 'unit_id', to: 'id' }, { table: 'tenancies', column: 'tenancy_id', to: 'id' },
    { table: 'equipment', column: 'equipment_id', to: 'id' }, { table: 'damages', column: 'damage_id', to: 'id' }, { table: 'works', column: 'work_id', to: 'id' }],
  // #801, PR 7 (Schritt 0122): der Schaden einer Arbeit.
  works: [{ table: 'damages', column: 'damage_id', to: 'id' }],
  // #1224: die Meldung oder der Schaden eines eigenen Termins.
  custom_reminders: [{ table: 'damages', column: 'damage_id', to: 'id' }],
  // #699, #1016: der Mieter eines Versands und einer Einwendung (schema.ts, `closingRef`).
  settlement_dispatches: [{ table: 'tenancies', column: 'tenancy_id', to: 'id' }],
  settlement_objections: [{ table: 'tenancies', column: 'tenancy_id', to: 'id' }],
}

// Ein Wert für `json_object`. Ein BLOB lässt sich dort nicht ablegen („JSON cannot hold BLOB values“),
// und der Trigger risse dann die ganze Änderung mit; er steht deshalb hexadezimal da (S5).
const jsonValue = (ref: string): string => `CASE typeof(${ref}) WHEN 'blob' THEN json_object('$blob', hex(${ref})) ELSE ${ref} END`

// Unter diesem Namen steht die `rowid` einer Zeile im Bild (Schritt 4): Der Rücksprung fügt eine gelöschte Zeile mit
// ihrer alten `rowid` wieder ein, denn die Reihenfolge trägt Bedeutung (read.ts liest `ORDER BY rowid`; zwei
// Ablesungen am selben Tag). Kein Spaltenname beginnt mit `$`. Der Verlauf zeigt sie nicht (`collapse`).
export const ROWID = '$rowid'

// Der Ausdruck für eine Zeile als JSON über alle Spalten; `side` ist OLD oder NEW.
function rowJson(table: TableInfo, side: 'OLD' | 'NEW'): string {
  const omitted = OMITTED_COLUMNS[table.name] ?? []
  const parts = table.columns.map((column) => {
    const ref = `${side}.${quoteId(column)}`
    const value = omitted.includes(column)
      ? `CASE WHEN ${ref} IS NULL THEN NULL ELSE json_object('$omitted', 1, 'length', length(${ref})) END`
      : jsonValue(ref)
    return `${quoteText(column)}, ${value}`
  })
  return `json_object(${parts.join(', ')}, ${quoteText(ROWID)}, ${side}.rowid)`
}

function keyJson(table: TableInfo, side: 'OLD' | 'NEW'): string {
  if (table.key.length === 0) return `json_object('rowid', ${side}.rowid)`
  return `json_object(${table.key.map((c) => `${quoteText(c)}, ${jsonValue(`${side}.${quoteId(c)}`)}`).join(', ')})`
}

export const triggerName = (table: string, op: (typeof OPS)[number]): string => `${TRIGGER_PREFIX}${table}_${op}`

// Legt die laufende Gruppe an, wenn es sie noch nicht gibt; für die Trigger und den Rücksprung (revert.ts).
export const INSERT_CURRENT_GROUP =
  'INSERT INTO change_groups (id, at, method, route, description, subject_table, schema_steps, request_id, actor_kind, actor_name) ' +
  'SELECT group_id, at, method, route, description, subject_table, schema_steps, request_id, actor_kind, actor_name FROM journal_current ' +
  'WHERE NOT EXISTS (SELECT 1 FROM change_groups WHERE id = (SELECT group_id FROM journal_current))'

// Die drei Trigger einer Tabelle. Unqualifizierte Namen im Rumpf: Ein TEMP-Trigger findet
// `journal_current` im temp-Schema und `change_groups`/`change_log` in main; Namen mit Schema lässt
// SQLite in einem Trigger-Rumpf nicht in jeder Fassung zu.
export function triggerSql(table: TableInfo): string[] {
  const target = `main.${quoteId(table.name)}`
  const active = '(SELECT group_id FROM journal_current) IS NOT NULL'
  // Die Gruppe entsteht mit ihrer ersten Zeile, in derselben Transaktion. **Nicht mit `INSERT OR
  // IGNORE`**: Eine Regel für Konflikte im Rumpf eines Triggers ersetzt SQLite durch die des äußeren
  // Befehls. Bei einem Upsert (`ON CONFLICT DO UPDATE`, etwa `recordUpload`) wird daraus ABORT, und das
  // zweite Speichern eines Belegs scheiterte an „UNIQUE constraint failed: change_groups.id“; bei
  // `INSERT OR REPLACE` würde die Gruppe ersetzt und nähme ihre Zeilen mit. Deshalb ohne Konflikt:
  // nur einfügen, wenn es sie noch nicht gibt.
  const insert = (op: string, key: string, before: string, after: string) =>
    `${INSERT_CURRENT_GROUP}; INSERT INTO change_log (group_id, table_name, row_key, op, before, after) VALUES ` +
    `((SELECT group_id FROM journal_current), ${quoteText(table.name)}, ${key}, '${op}', ${before}, ${after});`
  // Ein Update, das nichts ändert (die Repository-Schicht schreibt die Hauptzeile immer), ergibt
  // keine Zeile.
  const changed = table.columns.map((c) => `OLD.${quoteId(c)} IS NOT NEW.${quoteId(c)}`).join(' OR ')
  return [
    `CREATE TEMP TRIGGER ${quoteId(triggerName(table.name, 'insert'))} AFTER INSERT ON ${target} WHEN ${active} ` +
      `BEGIN ${insert('insert', keyJson(table, 'NEW'), 'NULL', rowJson(table, 'NEW'))} END`,
    `CREATE TEMP TRIGGER ${quoteId(triggerName(table.name, 'update'))} AFTER UPDATE ON ${target} WHEN ${active} AND (${changed}) ` +
      `BEGIN ${insert('update', keyJson(table, 'NEW'), rowJson(table, 'OLD'), rowJson(table, 'NEW'))} END`,
    `CREATE TEMP TRIGGER ${quoteId(triggerName(table.name, 'delete'))} AFTER DELETE ON ${target} WHEN ${active} ` +
      `BEGIN ${insert('delete', keyJson(table, 'OLD'), rowJson(table, 'OLD'), 'NULL')} END`,
  ]
}

// Legt `journal_current` und die Trigger an, idempotent: Vorhandene Trigger des Journals werden
// erst entfernt, damit ihre Spaltenliste immer die von heute ist.
export function ensureJournal(connection: Pick<Connection, 'rows' | 'exec'>): JournalSchema {
  // Ein `REPLACE` löscht die alte Zeile, und ohne diese Einstellung feuert dabei kein DELETE-Trigger: Der
  // Vorher-Stand ginge verloren. Andere Trigger als die des Journals gibt es nicht.
  connection.exec('PRAGMA recursive_triggers = ON')
  connection.exec('DROP TABLE IF EXISTS temp.journal_current')
  connection.exec(
    'CREATE TEMP TABLE journal_current (group_id INTEGER, at TEXT, method TEXT, route TEXT, description TEXT, subject_table TEXT, schema_steps INTEGER, request_id TEXT, actor_kind TEXT, actor_name TEXT)',
  )
  connection.exec('INSERT INTO temp.journal_current (group_id) VALUES (NULL)')
  const existing = connection
    .rows(`SELECT name FROM sqlite_temp_master WHERE type = 'trigger' AND name LIKE '${TRIGGER_PREFIX}%'`)
    .map((row) => String(row[0]))
  for (const name of existing) connection.exec(`DROP TRIGGER IF EXISTS temp.${quoteId(name)}`)
  const schema = journalSchema(connection)
  for (const table of schema.values()) for (const statement of triggerSql(table)) connection.exec(statement)
  return schema
}

// ---------- Gruppen ----------

export type JournalMeta = {
  method: string
  route: string
  description: string
  subjectTable: string | null
  // Woran zwei Schreibvorgänge derselben Anfrage erkannt werden (die Anfrage selbst). Eine
  // Anfrage ist eine Gruppe.
  scope: object
  // Die Kennung der Anfrage, gespeichert an der Gruppe (Schritt 4). Schreibt eine Anfrage mehrmals und eine andere
  // dazwischen (etwa während eine KI-Auswertung läuft), entstehen mehrere Gruppen mit derselben Kennung; der Verlauf
  // zeigt sie als einen Eintrag.
  requestId: string
  // Wer die Änderung ausgelöst hat (#1243); fehlt er, war es der Mensch in Mietfuchs.
  actor?: JournalActor
}

// Die Gruppe des zuletzt erfassten Schreibvorgangs. Weil die Schlange alles nacheinander ausführt,
// gehört eine Kennung nur so lange einer Anfrage, bis eine andere schreibt: Kommt danach dieselbe
// Anfrage wieder, bekommt sie eine neue Gruppe, denn ihre alte Kennung könnte inzwischen vergeben
// sein (verschränkte Gruppen, siehe Entwurf).
let last: { scope: object, id: number } | null = null

// Setzt die laufende Gruppe. Liest nur (die nächste Kennung) und schreibt in die TEMP-Tabelle; die
// Gruppe selbst legt der erste Trigger an.
export async function beginGroup(db: Database, meta: JournalMeta, schemaSteps: number, now: Date): Promise<number> {
  let id: number
  if (last && last.scope === meta.scope) {
    id = last.id
  } else {
    // Über die Folge von AUTOINCREMENT, nicht nur über das größte `id`: Eine entfernte jüngste Gruppe
    // soll ihre Kennung nicht weitergeben (eine Liste im Browser blättert mit `before`).
    const next = await db.get<[number]>(sql`SELECT max(
      coalesce((SELECT max(id) FROM change_groups), 0),
      coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'change_groups'), 0)) + 1`)
    id = Number(next?.[0] ?? 1)
    last = { scope: meta.scope, id }
  }
  await db.run(sql`UPDATE temp.journal_current SET group_id = ${id}, at = ${now.toISOString()}, method = ${meta.method},
    route = ${meta.route}, description = ${meta.description}, subject_table = ${meta.subjectTable}, schema_steps = ${schemaSteps},
    request_id = ${meta.requestId}, actor_kind = ${meta.actor?.kind ?? null}, actor_name = ${meta.actor?.name ?? null}`)
  return id
}

// Schließt die Gruppe. **Wirft nie** (K1): Die Arbeit ist geschehen, und ein Fehler hier darf ihr
// Ergebnis nicht überdecken. Zuerst und für sich die Kennung leeren, sonst erfasste ein späterer
// Schreibvorgang ohne Angabe in diese Gruppe.
export async function endGroup(db: Database, id: number): Promise<void> {
  try {
    await db.run(sql`UPDATE temp.journal_current SET group_id = NULL`)
  } catch (err) {
    console.error(`Das Änderungsjournal ließ sich nicht schließen: ${String(err)}`)
    return
  }
  try {
    await dropIfNoChange(db, id)
  } catch (err) {
    console.error(`Das Änderungsjournal ließ sich nicht aufräumen: ${String(err)}`)
  }
}

// Eine Gruppe, die nach dem Zusammenfassen nichts ändert (eine Unterliste gelöscht und gleich wieder
// eingefügt, etwa beim Speichern der Einstellungen), wird gleich wieder entfernt (S4). Gefragt wird
// zuerst billig: Eine Zeile `update` ist immer eine Änderung, denn der Trigger schreibt keine ohne
// Unterschied.
// **Ausgenommen ist ein Rücksprung** (Durchsicht von PR #439, K3): Er kann sich zu nichts zusammenfassen (eine gelöschte
// Wohnung, ihr Rückgängig und der Rücksprung vor beide), muss aber stehen bleiben, denn an ihm hängt `reverted_by` der
// zurückgenommenen Gruppen; fiele er weg, stünden sie wieder als geltend da.
export const REVERT_ROUTE = '/api/journal/:id/revert'
async function dropIfNoChange(db: Database, id: number): Promise<void> {
  const group = await db.select({ route: changeGroups.route }).from(changeGroups).where(eq(changeGroups.id, id)).get()
  if (group?.route === REVERT_ROUTE) return
  const update = await db.select({ id: changeLog.id }).from(changeLog).where(and(eq(changeLog.groupId, id), eq(changeLog.op, 'update'))).limit(1).get()
  if (update) return
  const rows = await db.select().from(changeLog).where(eq(changeLog.groupId, id)).orderBy(changeLog.id).all()
  if (rows.length === 0 || collapse(rows).length > 0) return
  await db.transaction(async (tx) => {
    if (await restoreRowids(tx, rows)) await tx.delete(changeGroups).where(eq(changeGroups.id, id))
  })
}

// Eine Gruppe ohne Änderung hinterlässt auch keine andere `rowid` (#494). Eine unverändert gelöschte und neu eingefügte
// Zeile bekommt eine neue, oft die einer eben gelöschten, und mit der Gruppe fiele die einzige Spur davon weg. Ein
// späterer Rücksprung, der eine früher gelöschte Zeile mit ihrer alten `rowid` wieder einfügt, träfe dann auf die
// verschobene Zeile („UNIQUE constraint failed: ….rowid“, schon die Vorschau scheitert), und ein Rücksprung vor die
// Gruppe ergäbe nicht mehr zeilengleich den Stand. Deshalb bekommt jede solche Zeile ihre alte `rowid` zurück, erst
// eine freie und dann die alte, denn zwei Zeilen können ihre Plätze getauscht haben. Die Trigger schreiben nichts mit
// (`journal_current` ist schon leer). Eine Tabelle mit INTEGER PRIMARY KEY behält sie ohnehin, ihr Inhalt ist gleich.
// **Nur bei derselben Reihenfolge** (Durchsicht S1): Stehen die neu eingefügten Zeilen untereinander anders als vorher
// (dieselbe Unterliste umsortiert), ist das eine Änderung, denn gelesen wird nach `rowid`, und die Antwort der Anfrage
// zeigt schon die neue Reihenfolge. Dann bleibt alles, wie es ist, auch die Gruppe (`false`): Das Journal kennt jede
// `rowid`, ein Rücksprung stellt die alte Reihenfolge her. Die Staffeln eines Mietverhältnisses schreibt
// `writeTenancyChildren` deshalb sortiert, dort entsteht so ein Fall nicht.
async function restoreRowids(db: Executor, rows: LogRow[]): Promise<boolean> {
  const first = new Map<string, { table: string, key: Image, rowid: unknown }>()
  const last = new Map<string, unknown>()
  for (const row of rows) {
    const id = `${row.tableName}\u0000${row.rowKey}`
    if (!first.has(id)) first.set(id, { table: row.tableName, key: parseRow(row.rowKey) ?? {}, rowid: row.op === 'insert' ? null : parseRow(row.before)?.[ROWID] })
    last.set(id, row.op === 'delete' ? null : parseRow(row.after)?.[ROWID])
  }
  const moves = [...first].flatMap(([id, f]) => {
    const now = last.get(id)
    return typeof f.rowid === 'number' && typeof now === 'number' && f.rowid !== now ? [{ table: f.table, key: f.key, rowid: f.rowid, now }] : []
  })
  const tables = new Set(moves.map((m) => m.table))
  for (const table of tables) {
    const mine = moves.filter((m) => m.table === table)
    const order = (rowid: (m: (typeof mine)[number]) => number) => mine.slice().sort((x, y) => rowid(x) - rowid(y)).map((m) => asJson(m.key)).join('\n')
    if (order((m) => m.rowid) !== order((m) => m.now)) return false
  }
  const where = (key: Image) => sql.join(Object.entries(key).map(([c, v]) => (c === 'rowid' ? sql`rowid = ${v}` : sql`${sql.identifier(c)} = ${v}`)), sql` AND `)
  for (const m of moves) {
    const table = sql.identifier(m.table)
    await db.run(sql`UPDATE ${table} SET rowid = (SELECT max(rowid) + 1 FROM ${table}) WHERE ${where(m.key)}`)
  }
  for (const m of moves) await db.run(sql`UPDATE ${sql.identifier(m.table)} SET rowid = ${m.rowid} WHERE ${where(m.key)}`)
  return true
}

// Die Kennung der laufenden Gruppe, `null` ohne. Die Gruppe selbst gibt es erst mit ihrer ersten Zeile.
export async function currentGroupId(db: Executor): Promise<number | null> {
  const row = await db.get<[number | null]>(sql`SELECT group_id FROM temp.journal_current`)
  return row?.[0] === null || row?.[0] === undefined ? null : Number(row[0])
}

// Ein genauerer Satz für die laufende Gruppe als der feste der Route, etwa mit der Zahl der angelegten Zeilen („12
// Mietzahlungen als bezahlt erfasst“, #608; Muster: der Satz des Rücksprungs in revert.ts). Nach dem ersten Schreiben in
// derselben Transaktion aufrufen; ohne Gruppe (Systemarbeit, nichts geschrieben) geschieht nichts.
export async function retitleCurrentGroup(db: Executor, description: string): Promise<void> {
  const id = await currentGroupId(db)
  if (id === null) return
  await db.run(sql`UPDATE change_groups SET description = ${description} WHERE id = ${id}`)
}

// Systemarbeit mitten in einem erfassten Schreibvorgang: Was `work` schreibt, steht nicht im Journal. Für die Zeile, die
// einen schon vorhandenen Beleg nur beschreibt (`placeUpload`, Löschen eines Belegs ohne Zeile): Ihr Anlegen ist keine
// Handlung des Vermieters, und ein Rücksprung, der sie entfernte, legte die Datei in den Papierkorb, obwohl sie vorher
// schon im Belegordner lag.
export async function unjournaled<T>(db: Executor, work: () => Promise<T>): Promise<T> {
  const id = await currentGroupId(db)
  if (id === null) return work()
  await db.run(sql`UPDATE temp.journal_current SET group_id = NULL`)
  try {
    return await work()
  } finally {
    await db.run(sql`UPDATE temp.journal_current SET group_id = ${id}`)
  }
}

// Eine Schranke im Verlauf (Schritt 4): ein eingespieltes Backup, eine Vorversion, der Umstieg. Sie hat keine Zeilen;
// über sie hinweg führt kein Rücksprung (revert.ts), denn der Stand davor steht nicht in dieser Datei.
export const BARRIER_SENTENCES: Readonly<Record<JournalBarrier, string>> = {
  restore: 'Backup eingespielt',
  priorVersion: 'Sicherung eingespielt',
  changeover: 'Daten aus der db.json übernommen (Umstieg)',
}

// `description`: ein eigener Satz für dieselbe Art, etwa den Umzug ins Programmfenster (#517), der wie ein Backup eingespielt wird
export async function addBarrier(db: Executor, barrier: JournalBarrier, schemaSteps: number, now: Date, description: string = BARRIER_SENTENCES[barrier], actor?: JournalActor): Promise<void> {
  await db.insert(changeGroups).values({
    at: now.toISOString(), method: 'POST', route: '', description, subjectTable: null, schemaSteps, barrier, actorKind: actor?.kind ?? null, actorName: actor?.name ?? null,
  })
}

export type LogRow = typeof changeLog.$inferSelect
type Image = Record<string, unknown>

const parseRow = (text: string | null): Image | null => {
  if (text === null) return null
  const value: unknown = JSON.parse(text)
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Image) : null
}

// ---------- Verweise auflösen ----------

// Findet Zeilen über ihre Spalte: zuerst unter den Bildern der eigenen Gruppe, dann im Bestand, dann
// im übrigen Journal (die zuletzt erfasste Fassung einer seither gelöschten Zeile). Ein Treffer wird
// je Lesevorgang gemerkt (K6), denn dieselbe Wohnung steht in vielen Gruppen.
export class Resolver {
  private readonly cache = new Map<string, Image | null>()
  private existing: Set<string> | null = null
  private readonly db: Executor
  private readonly schema: JournalSchema
  constructor(db: Executor, schema: JournalSchema) {
    this.db = db
    this.schema = schema
  }

  async row(table: string, column: string, value: unknown, own?: Map<string, Image>): Promise<Image | null> {
    const k = imageKey(table, column, value)
    const mine = own?.get(k)
    if (mine) return mine
    if (this.cache.has(k)) return this.cache.get(k) ?? null
    const found = await this.lookup(table, column, value)
    this.cache.set(k, found)
    return found
  }

  // Der Rhythmus der Abrechnungszeiträume eines Objekts (Beginnmonat und Wechsel), für die Bezeichnung eines Zeitraums im Titel.
  async periodRules(propertyId: unknown): Promise<PeriodRules | null> {
    if (typeof propertyId !== 'string') return null
    const row = await this.db.get<[number]>(sql`SELECT period_start_month FROM properties WHERE id = ${propertyId}`)
    if (!row) return null
    const changes = await this.db.all<[string]>(sql`SELECT from_month FROM period_changes WHERE property_id = ${propertyId} ORDER BY from_month`)
    return { startMonth: Number(row[0]), changes: changes.map((c) => String(c[0])) }
  }

  private async lookup(table: string, column: string, value: unknown): Promise<Image | null> {
    const info = this.schema.get(table)
    if (!info || !info.columns.includes(column) || (typeof value !== 'string' && typeof value !== 'number')) return null
    const live = await this.db.get<[string]>(
      sql`SELECT ${sql.raw(`json_object(${info.columns.map((c) => `${quoteText(c)}, ${jsonValue(quoteId(c))}`).join(', ')})`)} FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} = ${value} LIMIT 1`,
    )
    if (live) return parseRow(live[0])
    // Gelöscht: die jüngste Fassung im Journal. Über den Index (table_name, row_key), wenn die Spalte
    // der ganze Schlüssel ist, sonst nicht (dann bleibt es ohne Treffer).
    if (info.key.length !== 1 || info.key[0] !== column) return null
    const logged = await this.db
      .select({ before: changeLog.before, after: changeLog.after })
      .from(changeLog)
      .where(and(eq(changeLog.tableName, table), eq(changeLog.rowKey, JSON.stringify({ [column]: value }))))
      .orderBy(desc(changeLog.id))
      .limit(1)
      .get()
    return logged ? (parseRow(logged.after) ?? parseRow(logged.before)) : null
  }

  parentsOf(table: string): TableInfo['parents'] {
    return this.schema.get(table)?.parents ?? []
  }

  async propertyExists(id: string): Promise<boolean> {
    if (!this.existing) {
      const rows = await this.db.all<[string]>(sql`SELECT id FROM properties`)
      this.existing = new Set(rows.map((r) => String(r[0])))
    }
    return this.existing.has(id)
  }

  // Die Objekte, zu denen ein Bild gehört: `property_id` der Zeile, sonst über die Fremdschlüssel.
  async propertiesOf(table: string, image: Image, own: Map<string, Image>, depth = 0): Promise<string[]> {
    if (table === 'properties') return typeof image.id === 'string' ? [image.id] : []
    if (typeof image.property_id === 'string') return [image.property_id]
    if (depth > 6) return []
    for (const parent of this.parentsOf(table)) {
      const value = image[parent.column]
      if (value === null || value === undefined) continue
      const up = await this.row(parent.table, parent.to, value, own)
      if (!up) continue
      const found = await this.propertiesOf(parent.table, up, own, depth + 1)
      if (found.length > 0) return found
    }
    return []
  }
}

const imageKey = (table: string, column: string, value: unknown) => `${table}\u0000${column}\u0000${String(value)}`

function ownImages(rows: LogRow[]): Map<string, Image> {
  const images = new Map<string, Image>()
  for (const row of rows) {
    for (const image of [parseRow(row.before), parseRow(row.after)]) {
      if (!image) continue
      for (const [column, value] of Object.entries(image)) {
        if (value !== null && typeof value !== 'object') images.set(imageKey(row.tableName, column, value), image)
      }
    }
  }
  return images
}

export type GroupProperties = { ids: string[], installationWide: boolean }

// Die Objekte einer Gruppe. Vorher- und Nachher-Bild zählen beide: Wechselt eine Wohnung das Objekt,
// steht die Gruppe bei beiden (K6). **Installationsweit** ist sie, wenn keine Zeile einem Objekt
// zuzuordnen ist (Einstellungen), wenn sie ein Objekt löscht, oder wenn ein Objekt, zu dem sie
// gehört, nicht mehr besteht (S6): Sonst stünde sie bei keinem Objekt mehr und verschwände aus dem
// Verlauf. Ist nur ein Teil nicht zuzuordnen (Einstellungen neben einer Wohnung), bleibt sie bei
// ihren Objekten.
export async function groupProperties(rows: LogRow[], resolver: Resolver): Promise<GroupProperties> {
  const own = ownImages(rows)
  const found = new Set<string>()
  let installationWide = false
  for (const row of rows) {
    if (row.tableName === 'properties' && row.op === 'delete') installationWide = true
    for (const image of [parseRow(row.before), parseRow(row.after)]) {
      if (!image) continue
      for (const id of await resolver.propertiesOf(row.tableName, image, own)) found.add(id)
    }
  }
  const ids: string[] = []
  for (const id of found) {
    if (await resolver.propertyExists(id)) ids.push(id)
    else installationWide = true
  }
  if (ids.length === 0) installationWide = true
  return { ids: ids.sort(), installationWide }
}

// ---------- Aufräumen ----------

export function journalCutoff(now: Date): string {
  const cutoff = new Date(now.getTime())
  cutoff.setUTCMonth(cutoff.getUTCMonth() - JOURNAL_KEEP_MONTHS)
  return cutoff.toISOString()
}

// Entfernt Gruppen, die älter sind als die Aufbewahrungsfrist, samt ihren Zeilen (Kaskade).
export async function pruneJournal(db: Database, now: Date): Promise<number> {
  const cutoff = journalCutoff(now)
  // Das Gedächtnis der Schnittstelle (#1247) nur so lange, wie sich eine Sendung noch zurücknehmen lässt
  // Erst zählen: Ein DELETE ohne Treffer nähme trotzdem die Schreibsperre, und das Öffnen scheiterte an einem anderen Schreiber
  const sendings = await db.get<[number]>(sql`SELECT count(*) FROM api_sendings WHERE at < ${cutoff}`)
  if (Number(sendings?.[0] ?? 0) > 0) await db.delete(apiSendings).where(lt(apiSendings.at, cutoff))
  const old = await db.get<[number]>(sql`SELECT count(*) FROM change_groups WHERE at < ${cutoff}`)
  const count = Number(old?.[0] ?? 0)
  if (count > 0) await db.delete(changeGroups).where(lt(changeGroups.at, cutoff))
  return count
}

// ---------- Lesen (Schritt 3) ----------

export type JournalGroupView = {
  // Die jüngste Gruppe des Eintrags. Schrieb eine Anfrage in mehrere Gruppen (requestId), ist der Eintrag einer, und
  // `firstId` ist seine älteste Gruppe.
  id: number
  firstId: number
  at: string
  method: string
  route: string
  description: string
  title: string
  // Die Objekte der Gruppe; leer und `installationWide` heißt: betrifft alle (siehe groupProperties).
  propertyIds: string[]
  installationWide: boolean
  rows: number
  // Der Rücksprung, der diesen Eintrag zurückgenommen hat (Schritt 4), sonst `null`.
  revertedBy: number | null
  // Eine Schranke (Backup, Vorversion, Umstieg): ohne Zeilen, nie zurückzunehmen.
  barrier: JournalBarrier | null
  // Nur lesbar: vor der letzten Migration oder vor einer Schranke (Schritt 4, revert.ts).
  readOnly: boolean
  // Die neueste Gruppe überhaupt (Durchsicht K4): Nur dann heißt der Rücksprung „Rückgängig“. Der oberste Eintrag einer
  // gefilterten Liste ist es nicht immer.
  newest: boolean
  // Der Auslöser (#1243), nur wenn es nicht der Mensch in Mietfuchs war.
  actor?: JournalActor
}

export type JournalRowView = {
  id: number
  table: string
  key: Record<string, unknown>
  op: 'insert' | 'update' | 'delete'
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  // Bei einer Änderung nur die Spalten, die sich geändert haben, sonst alle.
  changed: string[]
  // Bezeichnungen der Zeilen, auf die Spalten verweisen (`unit_id` → „EG links“), soweit bekannt (K4).
  refs: Record<string, string>
}

// Womit eine Zeile im Verlauf benannt wird, je Tabelle.
const LABEL: Record<string, (row: Image) => string | null> = {
  properties: (r) => text(r.name),
  units: (r) => text(r.name),
  tenancies: (r) => text(r.tenant_name),
  cost_items: (r) => text(r.description),
  meters: (r) => text(r.name),
  heating_plants: (r) => text(r.name),
  fuel_deliveries: (r) => text(r.label),
  uploads: (r) => text(r.original_name),
  closed_settlements: (r) => text(r.period),
  documents: (r) => text(r.title),
  document_folders: (r) => text(r.name),
  equipment: (r) => text(r.label),
  custom_reminders: (r) => text(r.title),
  report_views: (r) => text(r.name),
  loans: (r) => text(r.label),
  free_letter_templates: (r) => text(r.name),
  // Ohne Beschreibung die Art und der Tag, deutsch wie überall in der Oberfläche
  works: (r) => text(r.description) ?? workDayLabel(r.kind, r.done_on),
  damages: (r) => text(r.title),
  contractors: (r) => text(r.name),
  rent_increase_rounds: (r) => text(r.name),
}

// Eine aufgeteilte Rechnung (#455) hat keine eigene Bezeichnung: Sie heißt wie einer ihrer Teile, gesucht zuerst in der
// eigenen Gruppe (auch ein gelöschter Teil), dann im Bestand.
async function rowLabel(table: string, image: Image, resolver: Resolver, own: Map<string, Image>): Promise<string | null> {
  if (table === 'cost_sources') {
    const part = await resolver.row('cost_items', 'source_id', image.id, own)
    return part ? text(part.description) : null
  }
  // Das Schreiben in einer Runde (#1154): Mieter und Monat statt des Schlüssels
  if (table === 'rent_increases') return (await TITLE_LABEL.rent_increases?.(image, resolver, own)) ?? null
  return LABEL[table]?.(image) ?? null
}
const hasLabel = (table: string): boolean => table === 'cost_sources' || table in LABEL

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

// Was der Titel zusätzlich zur Bezeichnung nennt (#764): Gegenstand in Nutzersprache statt innerer Schlüssel, nur aus dem
// Bild der Zeile und den Zeilen, auf die sie verweist (auch gelöschte, solange der Verlauf sie hat). Was fehlt, fehlt im
// Titel; es wird nichts geraten. Nur für Titel: Die Verweise der Einzelheiten (`refs`) bleiben bei `rowLabel`.
const euroText = (cents: unknown): string | null =>
  typeof cents === 'number' ? `${(cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : null
const dayText = (day: unknown): string | null => (typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}` : null)
function workDayLabel(kind: unknown, day: unknown): string | null {
  const when = dayText(day)
  if (when === null) return null
  return `${isWorkKind(kind) ? WORK_KIND_LABELS[kind] : 'Arbeit'} vom ${when}`
}
const joined = (parts: (string | null)[]): string | null => {
  const shown = parts.filter((p): p is string => p !== null)
  return shown.length > 0 ? shown.join(', ') : null
}
// Der Schlüssel ist der Beginn des Zeitraums; wie er heißt, hängt am Rhythmus des Objekts.
async function closedPeriodLabel(r: Image, resolver: Resolver): Promise<string | null> {
  if (typeof r.period !== 'string') return null
  const rules = await resolver.periodRules(r.property_id)
  const period = rules ? periodOfKey(rules, r.period as never) : null
  return period ? periodLabel(period) : `ab ${monthName(r.period)}`
}
// Der Abschluss, zu dem eine Zeile gehört (`closingRef` in schema.ts), auch ein früherer; die Heizperiode mit ihrem Beginn
const CLOSING_TABLES = { closed_id: 'closed_settlements', history_id: 'closed_settlement_history', heating_closed_id: 'closed_heating_settlements', heating_history_id: 'closed_heating_settlement_history' } as const
async function closingLabel(r: Image, resolver: Resolver, own: Map<string, Image>): Promise<string | null> {
  for (const [column, table] of Object.entries(CLOSING_TABLES)) {
    if (typeof r[column] !== 'string') continue
    const closing = await resolver.row(table, 'id', r[column], own)
    return closing ? closedPeriodLabel(closing, resolver) : null
  }
  return null
}
const TITLE_LABEL: Record<string, (image: Image, resolver: Resolver, own: Map<string, Image>) => Promise<string | null>> = {
  payments: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), euroText(r.amount_cents), dayText(r.date)]),
  deposit_entries: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), euroText(r.amount_cents), dayText(r.date)]),
  tenant_claims: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), euroText(r.amount_cents), dayText(r.date)]),
  claim_numbers: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), text(r.number)]),
  installment_plans: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), euroText(r.total_cents), dayText(r.agreed_on)]),
  readings: async (r, resolver, own) => text((await resolver.row('meters', 'id', r.meter_id, own))?.name),
  rent_increases: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), typeof r.effective_from === 'string' ? `ab ${monthName(r.effective_from)}` : null]),
  bank_accounts: async (r) => text(r.label),
  bank_imports: async (r) => text(r.file_name),
  bank_open_lines: async (r) => text(r.file_name),
  bank_refused_statements: async (r) => text(r.file_name),
  closed_settlements: closedPeriodLabel,
  // #699, #1016: wer und welche Abrechnung
  settlement_dispatches: async (r, resolver, own) => joined([text((await resolver.row('tenancies', 'id', r.tenancy_id, own))?.tenant_name), await closingLabel(r, resolver, own)]),
  supplementary_settlements: closingLabel,
  settlement_objections: async (r, resolver, own) => joined([text(r.tenant_name), await closingLabel(r, resolver, own)]),
}

// Verweise auf dieselbe Tabelle wie der Gegenstand, die ihn nicht meinen: Eine Ablösung gehört zum alten Darlehen (#1148).
const SIDE_LINKS = new Set(['loan_repayments.new_loan_id'])

// Die Überschrift: Satz der Route und Bezeichnung der Zeile, um die es geht. Steht sie selbst nicht in
// der Gruppe (ein Mietverhältnis, an dem sich nur eine Staffel geändert hat), kommt sie über den
// Verweis einer Zeile darunter (K5).
export async function groupTitle(stored: string, subjectTable: string | null, rows: LogRow[], resolver: Resolver): Promise<string> {
  // Ein Satz von vor einer Umbenennung erscheint im neuen Wortlaut (journalRoutes.ts, #490)
  const description = currentDescription(stored)
  if (!subjectTable || !(hasLabel(subjectTable) || subjectTable in TITLE_LABEL)) return description
  // Mehrere Zeilen des Gegenstands in einer Gruppe (Monate als bezahlt erfassen): Der Satz nennt schon die Zahl, eine Zeile als Titel täuschte.
  if (subjectTable in TITLE_LABEL && rows.filter((r) => r.tableName === subjectTable).length > 1) return description
  const own = ownImages(rows)
  const direct = rows.find((r) => r.tableName === subjectTable)
  let image = direct ? (parseRow(direct.after) ?? parseRow(direct.before)) : null
  if (!image) {
    for (const row of rows) {
      const child = parseRow(row.after) ?? parseRow(row.before)
      const link = resolver.parentsOf(row.tableName).find((p) => p.table === subjectTable && !SIDE_LINKS.has(`${row.tableName}.${p.column}`))
      if (!child || !link) continue
      image = await resolver.row(subjectTable, link.to, child[link.column], own)
      if (image) break
    }
  }
  const titleLabel = TITLE_LABEL[subjectTable]
  const name = image ? (titleLabel ? await titleLabel(image, resolver, own) : null) ?? await rowLabel(subjectTable, image, resolver, own) : null
  const said = image ? renamedSubject(subjectTable, image, description) : description
  return name ? `${said}: ${name}` : said
}

// Eine Meldung (#893) steht in der Tabelle der Schäden, die Routen sagen „Schaden …“; der Titel nennt sie, wie sie ist.
function renamedSubject(table: string, image: Image, description: string): string {
  if (table === 'damages' && image.kind === 'request' && description.startsWith('Schaden ')) return `Meldung ${description.slice('Schaden '.length)}`
  return description
}

const PAGE_SCAN = 200

// Der Bereich einer Gruppe für den Filter des Verlaufs, abgeleitet aus ihren Tabellen. Jede erfasste Tabelle hat einen
// (Wächter in journal.test.ts), sonst fiele sie aus jedem Filter heraus.
export const TABLE_KINDS: Readonly<Record<string, JournalKind>> = {
  properties: 'settings', period_changes: 'settings', settings: 'settings', ai_slots: 'settings', law_overrides: 'settings', report_views: 'settings', free_letter_templates: 'settings',
  // Darlehen (#1148) gehören keinem Objekt; ihre Karte steht beim Objekt in den Stammdaten.
  loans: 'settings', loan_splits: 'settings', loan_parts: 'settings', loan_terms: 'settings', loan_years: 'settings', loan_repayments: 'settings', loan_files: 'settings',
  // Umsatzsteuer (#316, S1-4): Status in den Einstellungen und am Objekt, die Angaben am Mietverhältnis, das Archiv der
  // ausgestellten Rechnungen (entsteht mit dem Abschluss).
  vat_status: 'settings', property_vat_status: 'settings', property_lock_keys: 'settings',
  tenancy_vat: 'units', tenancy_vat_confirmations: 'units', tenancy_prepayment_invoiced: 'units',
  issued_invoices: 'settlements',
  units: 'units', tenancies: 'units', person_history: 'units', prepayments: 'units', flat_rates: 'units',
  tenancy_direct_charges: 'units', tenancy_parking: 'units', tenancy_parking_units: 'units', parking_rents: 'units', tenancy_caretaker_tasks: 'units', tenancy_caretaker_fees: 'units', tenancy_small_repair: 'units', base_rents: 'units', rent_increases: 'units', rent_increase_rounds: 'units', rent_increase_round_letters: 'units', prepayment_overrides: 'units', prepayment_paid_choices: 'settlements', unit_no_connection: 'units',
  unit_local_rents: 'units', unit_vacancy_rents: 'units', unit_lock_keys: 'units', unit_usage_changes: 'units', unit_kind_changes: 'units', unit_features: 'units',
  cost_items: 'costs', cost_item_shares: 'costs', cost_item_participants: 'costs', cost_item_amounts: 'costs',
  cost_item_contract: 'costs', cost_item_caretaker: 'costs', cost_item_small_repair: 'costs', cost_item_device: 'costs', cost_item_financing: 'costs', cost_item_key_agreed: 'costs', cost_item_commercial_share: 'costs', cost_item_self_amounts: 'costs', cost_sources: 'costs',
  cost_item_meter_rest: 'costs', cost_item_meter_rest_units: 'costs', cost_item_meter_rest_behind: 'costs', cost_item_meter_rest_subs: 'costs',
  meters: 'meters', readings: 'meters', interim_reading_gaps: 'meters',
  payments: 'payments', deposit_entries: 'payments', installment_plans: 'payments', tenant_claims: 'payments', claim_numbers: 'payments', installment_plan_rates: 'payments', installment_plan_months: 'payments',
  bank_accounts: 'payments', bank_imports: 'payments', bank_days: 'payments', bank_open_lines: 'payments', bank_refused_statements: 'payments', bank_transactions: 'payments',
  bank_transaction_links: 'payments', tenancy_payers: 'payments',
  heating_plants: 'heating', heating_plant_units: 'heating', heating_periods: 'heating', heating_period_changes: 'heating',
  heating_separate_spans: 'heating', heating_self_spans: 'heating', heating_service_values: 'heating',
  heating_estimates: 'heating', heating_prepayments: 'heating', heating_prepayment_overrides: 'heating',
  operating_power_estimates: 'heating', operating_power_devices: 'heating',
  fuel_deliveries: 'heating', fuel_delivery_parts: 'heating', fuel_carry_frozen: 'heating', degree_day_values: 'heating',
  co2_statements: 'heating', co2_tenant_reliefs: 'heating', co2_refunds: 'heating', heating_monthly_info: 'heating',
  uploads: 'receipts', assessments: 'receipts', assessment_lines: 'receipts',
  documents: 'documents', document_folders: 'documents', filed_letters: 'documents',
  equipment: 'equipment', equipment_units: 'equipment', equipment_duty_settings: 'equipment', works: 'equipment', work_cost_items: 'equipment', work_equipment: 'equipment', damages: 'equipment', contractors: 'equipment',
  custom_reminders: 'reminders',
  closed_settlements: 'settlements', closed_settlement_history: 'settlements', closed_heating_settlements: 'settlements',
  closed_heating_settlement_history: 'settlements', settlement_dispatches: 'settlements', supplementary_settlements: 'settlements', settlement_objections: 'settlements', letter_texts: 'settlements', property_letter_texts: 'settlements',
  tenancy_letter_texts: 'settlements', tenancy_letter_adjustments: 'settlements', tenancy_letter_taken_steps: 'settlements', letter_design: 'settlements',
  tenancy_letter_offsets: 'settlements', letter_offset_payments: 'settlements',
  property_letter_designs: 'settlements', letter_adjust_rules: 'settlements', property_letter_adjust_rules: 'settlements',
  letter_dates: 'settlements', property_letter_dates: 'settlements',
  // Die Texte des Schreibens zur Mieterhöhung (#793) stehen im Bereich der Verlangen selbst (`rent_increases`: units),
  // nicht bei den Abrechnungen: Sie gehören zum Mietverhältnis und seiner Miete, nicht zu einem Abrechnungszeitraum.
  rent_letter_texts: 'units', property_rent_letter_texts: 'units', demand_letter_texts: 'settings', property_demand_letter_texts: 'settings',
}
export const tablesOfKind = (kind: JournalKind): string[] => Object.keys(TABLE_KINDS).filter((t) => TABLE_KINDS[t] === kind)

export type JournalQuery = {
  propertyId: string | null
  before: number | null
  limit: number
  // Zeitpunkte als ISO-Text (die Oberfläche rechnet Tage in ihrer Zeitzone um), `to` ausschließlich.
  from?: string | null
  to?: string | null
  kind?: JournalKind | null
  // Textsuche in Satz und Inhalt der Zeilen (Namen, Beschreibungen). LIKE übergeht Groß und Klein nur bei ASCII.
  q?: string | null
  // Die Zahl der Migrationsschritte der offenen Datei, für `readOnly`.
  schemaSteps: number
}

type GroupRow = typeof changeGroups.$inferSelect

// Die jüngste Schranke: Davor gibt es keinen Rücksprung.
export async function newestGroupId(db: Executor): Promise<number> {
  const row = await db.get<[number | null]>(sql`SELECT max(id) FROM change_groups`)
  return Number(row?.[0] ?? 0)
}

export async function latestBarrierId(db: Executor): Promise<number> {
  const row = await db.get<[number | null]>(sql`SELECT max(id) FROM change_groups WHERE barrier IS NOT NULL`)
  return Number(row?.[0] ?? 0)
}

export const isReadOnly = (g: Pick<GroupRow, 'id' | 'schemaSteps' | 'barrier'>, schemaSteps: number, barrierId: number): boolean =>
  g.barrier !== null || g.schemaSteps !== schemaSteps || g.id < barrierId

const likeText = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

// Die Gruppen, die ein Eintrag sein können: je Anfrage nur die jüngste (die übrigen gehören zu ihrem Eintrag), mit den
// Filtern, die sich in SQL sagen lassen. Der Filter nach dem Objekt folgt in `listJournal`, denn das Objekt einer Gruppe
// bestimmt erst das Lesen (groupProperties).
async function candidates(db: Executor, options: JournalQuery, before: number | null): Promise<GroupRow[]> {
  const sameEntry = sql`(m.id = g.id OR (g.request_id IS NOT NULL AND m.request_id = g.request_id))`
  const where = [sql`NOT EXISTS (SELECT 1 FROM change_groups n WHERE g.request_id IS NOT NULL AND n.request_id = g.request_id AND n.id > g.id)`]
  if (before !== null) where.push(sql`g.id < ${before}`)
  if (options.from) where.push(sql`g.at >= ${options.from}`)
  if (options.to) where.push(sql`g.at < ${options.to}`)
  if (options.kind) {
    const tables = tablesOfKind(options.kind)
    where.push(sql`EXISTS (SELECT 1 FROM change_log l JOIN change_groups m ON m.id = l.group_id WHERE ${sameEntry} AND l.table_name IN (${sql.join(tables.map((t) => sql`${t}`), sql`, `)}))`)
  }
  if (options.q) {
    const like = likeText(options.q)
    // Ein älterer Satz, dessen neuer Wortlaut den Suchtext enthält, gilt als Treffer (Nachdurchsicht S-C, #490)
    const renamed = Object.entries(RENAMED_SENTENCES).filter(([, now]) => now.toLowerCase().includes(options.q?.toLowerCase() ?? '')).map(([old]) => old)
    const oldSentence = renamed.length > 0 ? sql` OR g.description IN (${sql.join(renamed.map((t) => sql`${t}`), sql`, `)})` : sql``
    // Der Titel nennt den Mieter bzw. den Zähler (`TITLE_LABEL`); die Zeile selbst trägt nur den Verweis. Gefunden wird auch
    // darüber, über die Zeilen des Bestands und, für Gelöschte, über ihr letztes Bild im Verlauf (#764).
    const ids = (table: string, nameColumn: string) => sql`(SELECT id FROM ${sql.identifier(table)} WHERE ${sql.identifier(nameColumn)} LIKE ${like} ESCAPE '\\'
      UNION SELECT json_extract(c.before, '$.id') FROM change_log c WHERE c.table_name = ${table} AND json_extract(c.before, '$.' || ${nameColumn}) LIKE ${like} ESCAPE '\\'
      UNION SELECT json_extract(c.after, '$.id') FROM change_log c WHERE c.table_name = ${table} AND json_extract(c.after, '$.' || ${nameColumn}) LIKE ${like} ESCAPE '\\')`
    const viaName = sql` OR EXISTS (SELECT 1 FROM change_log l JOIN change_groups m ON m.id = l.group_id WHERE ${sameEntry} AND (
      (l.table_name IN ('payments', 'deposit_entries', 'rent_increases') AND (json_extract(l.after, '$.tenancy_id') IN ${ids('tenancies', 'tenant_name')} OR json_extract(l.before, '$.tenancy_id') IN ${ids('tenancies', 'tenant_name')}))
      OR (l.table_name = 'readings' AND (json_extract(l.after, '$.meter_id') IN ${ids('meters', 'name')} OR json_extract(l.before, '$.meter_id') IN ${ids('meters', 'name')}))))`
    where.push(sql`(g.description LIKE ${like} ESCAPE '\\'${oldSentence} OR EXISTS (SELECT 1 FROM change_log l JOIN change_groups m ON m.id = l.group_id WHERE ${sameEntry} AND (l.before LIKE ${like} ESCAPE '\\' OR l.after LIKE ${like} ESCAPE '\\'))${viaName})`)
  }
  const rows = await db.all<[number, string, string, string, string, string | null, number, string | null, number | null, string | null, string | null, string | null]>(
    sql`SELECT g.id, g.at, g.method, g.route, g.description, g.subject_table, g.schema_steps, g.request_id, g.reverted_by, g.barrier, g.actor_kind, g.actor_name
      FROM change_groups g WHERE ${sql.join(where, sql` AND `)} ORDER BY g.id DESC LIMIT ${PAGE_SCAN}`,
  )
  return rows.map((r) => ({
    id: Number(r[0]), at: String(r[1]), method: String(r[2]), route: String(r[3]), description: String(r[4]),
    subjectTable: r[5] === null ? null : String(r[5]), schemaSteps: Number(r[6]), requestId: r[7] === null ? null : String(r[7]),
    revertedBy: r[8] === null ? null : Number(r[8]), barrier: barrierOf(r[9]),
    actorKind: actorKindOf(r[10]), actorName: r[11] === null ? null : String(r[11]),
  }))
}

const barrierOf = (value: unknown): JournalBarrier | null =>
  value === 'restore' || value === 'priorVersion' || value === 'changeover' ? value : null

// Die Zeilen der Einträge in einem Zug (statt einer Abfrage je Gruppe; so bleibt der Verlauf mit 1000 Einträgen unter
// der Grenze aus api-journal-viele.test.ts), dazu die älteste Gruppe je Eintrag. Die Zeilen eines Eintrags aus mehreren
// Gruppen stehen in der Reihenfolge, in der sie entstanden sind.
export async function entryRows(db: Executor, groups: readonly Pick<GroupRow, 'id' | 'requestId'>[]): Promise<{ rows: Map<number, LogRow[]>, first: Map<number, number>, members: Map<number, number[]> }> {
  const ids = groups.map((g) => g.id)
  const requests = [...new Set(groups.flatMap((g) => (g.requestId === null ? [] : [g.requestId])))]
  const linked = requests.length === 0
    ? []
    : await db.select({ id: changeGroups.id, requestId: changeGroups.requestId }).from(changeGroups).where(inArray(changeGroups.requestId, requests)).all()
  // Gruppe → Eintrag (die jüngste Gruppe ihrer Anfrage)
  const entryOf = new Map<number, number>(ids.map((id) => [id, id]))
  const byRequest = new Map(groups.flatMap((g) => (g.requestId === null ? [] : [[g.requestId, g.id] as const])))
  for (const m of linked) {
    const entry = m.requestId === null ? undefined : byRequest.get(m.requestId)
    if (entry !== undefined && m.id <= entry) entryOf.set(m.id, entry)
  }
  const members = new Map<number, number[]>(ids.map((id) => [id, []]))
  for (const [group, entry] of entryOf) members.get(entry)?.push(group)
  const first = new Map<number, number>()
  for (const [entry, list] of members) {
    list.sort((a, b) => a - b)
    first.set(entry, list[0] ?? entry)
  }
  const all = [...entryOf.keys()]
  const rows = new Map<number, LogRow[]>(ids.map((id) => [id, []]))
  for (let i = 0; i < all.length; i += 500) {
    const part = all.slice(i, i + 500)
    for (const row of await db.select().from(changeLog).where(inArray(changeLog.groupId, part)).orderBy(changeLog.id).all()) {
      rows.get(entryOf.get(row.groupId) ?? row.groupId)?.push(row)
    }
  }
  for (const list of rows.values()) list.sort((a, b) => a.id - b.id)
  return { rows, first, members }
}

// Die Einträge, neueste zuerst. Mit `propertyId` die des Objekts und die installationsweiten. Einträge, die nach dem
// Zusammenfassen nichts ändern, fehlen (S4, falls eine ältere Version sie geschrieben hat); eine Schranke steht immer da.
export async function listJournal(db: Executor, schema: JournalSchema, options: JournalQuery): Promise<JournalGroupView[]> {
  const resolver = new Resolver(db, schema)
  const barrierId = await latestBarrierId(db)
  const newestId = await newestGroupId(db)
  const out: JournalGroupView[] = []
  let before = options.before
  while (out.length < options.limit) {
    const groups = await candidates(db, options, before)
    if (groups.length === 0) break
    const { rows: rowsOf, first } = await entryRows(db, groups)
    for (const g of groups) {
      before = g.id
      const rows = rowsOf.get(g.id) ?? []
      const changes = collapse(rows)
      if (changes.length === 0 && g.barrier === null && g.route !== REVERT_ROUTE) continue
      const props = g.barrier === null ? await groupProperties(rows, resolver) : { ids: [], installationWide: true }
      if (options.propertyId !== null && !props.installationWide && !props.ids.includes(options.propertyId)) continue
      out.push(await entryView(g, first.get(g.id) ?? g.id, rows, changes.length, props, resolver, options.schemaSteps, barrierId, newestId))
      if (out.length >= options.limit) break
    }
    if (groups.length < PAGE_SCAN) break
  }
  return out
}

// Eine Art, die diese Fassung nicht kennt, gilt als anderes Programm: Dem Menschen zugeschrieben wird sie nie.
function actorKindOf(value: unknown): JournalActorKind | null {
  if (value === null || value === undefined) return null
  return isJournalActorKind(value) ? value : 'key'
}
function actorOf(g: Pick<GroupRow, 'actorKind' | 'actorName'>): JournalActor | null {
  const kind = actorKindOf(g.actorKind)
  return kind ? { kind, name: g.actorName ?? '' } : null
}

async function entryView(
  g: GroupRow, firstId: number, rows: LogRow[], count: number, props: GroupProperties, resolver: Resolver, schemaSteps: number, barrierId: number, newestId: number,
): Promise<JournalGroupView> {
  const actor = actorOf(g)
  return {
    id: g.id,
    firstId,
    at: g.at,
    method: g.method,
    route: g.route,
    description: currentDescription(g.description),
    title: await groupTitle(g.description, g.subjectTable, rows, resolver),
    propertyIds: props.ids,
    installationWide: props.installationWide,
    rows: count,
    revertedBy: g.revertedBy,
    barrier: barrierOf(g.barrier),
    readOnly: isReadOnly(g, schemaSteps, barrierId),
    newest: g.id === newestId,
    ...(actor ? { actor } : {}),
  }
}

// Ersetzt die Repository-Schicht eine Unterliste (Löschen und neu Einfügen), stehen unveränderte
// Zeilen als Löschen und Einfügen mit gleichem Inhalt da. Für den Verlauf fallen sie weg, eine
// geänderte wird zur Änderung. Die gespeicherten Zeilen bleiben, wie sie sind (Schritt 4 braucht
// die wirkliche Reihenfolge).
export function collapse(rows: LogRow[]): Omit<JournalRowView, 'refs'>[] {
  const views: Omit<JournalRowView, 'refs'>[] = rows.map((r) => ({
    id: r.id,
    table: r.tableName,
    key: parseRow(r.rowKey) ?? {},
    op: r.op,
    before: withoutRowid(parseRow(r.before)),
    after: withoutRowid(parseRow(r.after)),
    changed: [],
  }))
  const out: Omit<JournalRowView, 'refs'>[] = []
  const used = new Set<number>()
  // Je Tabelle und Schlüssel die Einfügungen in ihrer Reihenfolge, damit die Suche zu einer Löschung linear
  // bleibt (Nachprüfung von PR #430, K1: vorher findIndex über alle Zeilen, bei 20.000 Löschungen Sekunden).
  const rowOf = (v: { table: string, key: Record<string, unknown> }) => `${v.table}\u0000${asJson(v.key)}`
  const inserts = new Map<string, number[]>()
  views.forEach((v, k) => {
    if (v.op !== 'insert') return
    const list = inserts.get(rowOf(v))
    if (list) list.push(k)
    else inserts.set(rowOf(v), [k])
  })
  const nextInsert = (key: string, after: number): number => {
    const list = inserts.get(key)
    if (!list) return -1
    while (list.length > 0 && (list[0] <= after || used.has(list[0]))) list.shift()
    return list.length > 0 ? list[0] : -1
  }
  for (let i = 0; i < views.length; i++) {
    if (used.has(i)) continue
    const v = views[i]
    if (v.op === 'delete') {
      const j = nextInsert(rowOf(v), i)
      if (j >= 0) {
        used.add(j)
        const merged = { ...v, op: 'update' as const, after: views[j].after }
        merged.changed = changedColumns(merged.before, merged.after)
        if (merged.changed.length > 0) out.push(merged)
        continue
      }
    }
    v.changed = v.op === 'update' ? changedColumns(v.before, v.after) : Object.keys(v.after ?? v.before ?? {})
    out.push(v)
  }
  return out
}

const asJson = (value: unknown): string => JSON.stringify(value)

// Die `rowid` gehört nicht zum Inhalt: Ein unverändert gelöschter und neu eingefügter Eintrag bekommt eine neue, und der
// Verlauf zeigt sie nicht.
function withoutRowid(image: Image | null): Image | null {
  if (!image || !(ROWID in image)) return image
  const { [ROWID]: _rowid, ...rest } = image
  return rest
}

function changedColumns(before: Image | null, after: Image | null): string[] {
  const columns = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])
  return [...columns].filter((c) => asJson(before?.[c] ?? null) !== asJson(after?.[c] ?? null))
}

export async function journalGroup(db: Executor, schema: JournalSchema, id: number, schemaSteps: number): Promise<(JournalGroupView & { changes: JournalRowView[] }) | null> {
  const group = await db.select().from(changeGroups).where(eq(changeGroups.id, id)).get()
  if (!group) return null
  const resolver = new Resolver(db, schema)
  const { rows: rowsOf, first } = await entryRows(db, [group])
  const rows = rowsOf.get(id) ?? []
  const own = ownImages(rows)
  const changes: JournalRowView[] = []
  for (const change of collapse(rows)) {
    const refs: Record<string, string> = {}
    const image = change.after ?? change.before ?? {}
    for (const parent of resolver.parentsOf(change.table)) {
      const values = [change.before?.[parent.column], change.after?.[parent.column], image[parent.column]]
      for (const value of values) {
        if (value === null || value === undefined) continue
        const up = await resolver.row(parent.table, parent.to, value, own)
        const name = up ? await rowLabel(parent.table, up, resolver, own) : null
        if (name) refs[`${parent.column}=${String(value)}`] = name
      }
    }
    changes.push({ ...change, refs })
  }
  const props = group.barrier === null ? await groupProperties(rows, resolver) : { ids: [], installationWide: true }
  const view = await entryView(group, first.get(id) ?? id, rows, changes.length, props, resolver, schemaSteps, await latestBarrierId(db), await newestGroupId(db))
  return { ...view, changes }
}

// Leert das Journal in einer fremden Datei (der Schnappschuss fürs Backup ohne Verlauf).
export function clearJournal(connection: Pick<Connection, 'exec'>): void {
  connection.exec('DELETE FROM change_log')
  connection.exec('DELETE FROM change_groups')
}
