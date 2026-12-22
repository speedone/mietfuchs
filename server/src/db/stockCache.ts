// Ob ein gelesener Bestand noch gilt (#651).
//
// `readStock` liest alle Tabellen der Installation, bei einem großen Bestand rund 190 ms, und das
// bisher bei jeder Anfrage, die rechnet oder eine Liste zeigt. Gelesen und geschrieben wird aber
// nur durch die Schlange (createLane in open.ts), also lässt sich genau sagen, wann sich etwas
// geändert haben kann: nach einem eigenen Schreibvorgang oder wenn eine zweite Verbindung
// festgeschrieben hat (`PRAGMA data_version`: ein Test mit `besideServer` oder ein zweites Programm
// auf derselben Datei). `total_changes()` fängt dazu eigene Änderungen an `write` vorbei ab.
//
// Die Datenbank meldet dazu eine **Marke**: einen Stand, dessen `key` sich bei jeder solchen Änderung
// ändert, und `null`, solange ein Schreibvorgang läuft. Während des Schreibens gibt es keinen
// gültigen Stand, denn der Vorgang sieht seine eigenen, noch nicht abgeschlossenen Änderungen.
// Dazu zählt sie je Tabelle die geänderten Zeilen, damit nach einem Schreiben nur neu gelesen wird,
// was sich geändert hat (read.ts).
//
// Eigenes Modul ohne Abhängigkeiten, weil open.ts die Marke anmeldet und read.ts sie abfragt, und
// keine der beiden Dateien die andere importieren soll.

// Der Stand des Augenblicks: `key` ändert sich bei jeder möglichen Änderung (wie bisher die ganze Marke), `foreign`
// nur, wenn eine andere Verbindung festgeschrieben oder sich der Aufbau der Datei geändert hat. Solange `foreign` gleich
// bleibt, sagen die Zähler je Tabelle (`stockCountsOf`), was sich seit dem letzten Lesen geändert hat.
export type StockState = { key: string; foreign: string }

export type StockMark = {
  // Der Stand des Augenblicks, oder `null`, solange ein Schreibvorgang oder eine Transaktion läuft.
  state: () => StockState | null
  // Je Tabelle die Zahl der geänderten Zeilen seit dem Öffnen, gezählt von TEMP-Triggern dieser Verbindung (open.ts).
  // `null` heißt: nicht gezählt, gilt also immer als geändert.
  counts: () => ReadonlyMap<string, number | null>
  // Die Zeilen (rowid) einer großen Tabelle (`ROW_LOGGED_TABLES`), die sich nach `afterSeq` geändert haben, und die
  // Nummer des jüngsten Eintrags (#1079). `null`, wenn mehr als `limit` Zeilen geändert sind (dann lohnt das Nachlesen
  // einzelner Zeilen nicht) oder die Tabelle nicht mitgeschrieben wird.
  changedRows: (table: string, afterSeq: number, limit: number) => { seq: number, rowids: number[] } | null
  // Die Nummer des jüngsten Eintrags im Protokoll der Zeilen (0 ohne Eintrag).
  rowLogSeq: () => number
}

const marks = new WeakMap<object, StockMark>()

// Meldet die Marke einer Verbindung an. Nur open.ts tut das, für die Verbindung des Servers;
// eine Transaktion oder eine zweite Verbindung hat keine und wird immer frisch gelesen.
export function registerStockMark(db: object, mark: StockMark): void {
  marks.set(db, mark)
}

// Der Stand des Augenblicks, oder `null`, wenn der Bestand frisch zu lesen ist.
export function stockStateOf(db: object): StockState | null {
  return marks.get(db)?.state() ?? null
}

// Die Zähler je Tabelle, oder `null` ohne angemeldete Marke.
export function stockCountsOf(db: object): ReadonlyMap<string, number | null> | null {
  return marks.get(db)?.counts() ?? null
}

// Die geänderten Zeilen einer Tabelle seit `afterSeq` (#1079), oder `null` ohne angemeldete Marke, bei zu vielen oder
// für eine Tabelle ohne Protokoll.
export function stockChangedRowsOf(db: object, table: string, afterSeq: number, limit: number): { seq: number, rowids: number[] } | null {
  return marks.get(db)?.changedRows(table, afterSeq, limit) ?? null
}

// Die Nummer des jüngsten Eintrags im Protokoll der Zeilen, oder `null` ohne angemeldete Marke.
export function stockRowLogSeqOf(db: object): number | null {
  return marks.get(db)?.rowLogSeq() ?? null
}

// Die Zählung je Tabelle (#651): eine TEMP-Tabelle mit einer Zeile je Tabelle von `main` und je Tabelle drei
// TEMP-Trigger, die bei jeder eingefügten, geänderten oder gelöschten Zeile hochzählen. TEMP, damit nichts davon in der
// Datei steht (wie die Trigger des Journals, journal.ts); die Zählung gehört zur Transaktion der Änderung und rollt mit
// ihr zurück. Auch Zeilen, die ein Fremdschlüssel mitlöscht (ON DELETE CASCADE), lösen die Trigger aus. Nicht gezählt
// (Zeile mit `NULL`, also „immer geändert“) wird das Journal selbst: Es schreibt zu jeder erfassten Zeile eine weitere
// und gehört nicht zum Bestand. Nur nach der Migrationskette aufrufen; baut danach etwas eine Tabelle neu, gingen ihre
// Trigger verloren, deshalb vergleicht `foreign` auch `schema_version`.
export const UNCOUNTED_TABLES: ReadonlySet<string> = new Set(['change_groups', 'change_log', '__drizzle_migrations'])
const COUNTS_TABLE = 'stock_counts'
const COUNT_TRIGGER_PREFIX = 'stock_count_'
// Die großen Sammlungen (#1079): Bei 50 Objekten stehen rund 190.000 Ablesungen und 63.000 Zahlungen in der Datei, und
// eine neue Ablesung las bisher alle neu (0,7 bis 0,8 s auf der nächsten Seite). Für diese Tabellen schreiben dieselben
// Trigger zusätzlich die rowid jeder geänderten Zeile in ein TEMP-Protokoll; read.ts liest dann nur diese Zeilen nach.
// Die rowid einer Zeile bleibt in der Datei des Servers stehen (ein VACUUM läuft nur auf Kopien, backup.ts), und das
// Protokoll rollt mit einem Vorgang zurück wie die Zählung. Es wächst mit jeder geänderten Zeile dieser Tabellen und wird
// beim nächsten Öffnen neu angelegt; gelesen wird es über seinen Schlüssel ab der zuletzt gesehenen Nummer.
//
// **Es wächst nicht ohne Ende**: Jeder `ROW_LOG_KEEP`-te Eintrag löscht, was älter als `ROW_LOG_KEEP` Einträge ist
// (ein Trigger auf dem Protokoll selbst, also im selben Schreibvorgang, nie beim Lesen). Wer danach nach Änderungen seit
// einer verworfenen Nummer fragt, bekommt `null` und liest ganz. Die Nummern sind lückenlos: `seq` ohne AUTOINCREMENT
// ist das Höchste plus eins, und ein zurückgerollter Eintrag gibt seine Nummer wieder frei.
export const ROW_LOGGED_TABLES: ReadonlySet<string> = new Set(['readings', 'payments'])
const ROW_LOG_TABLE = 'stock_row_log'
export const ROW_LOG_KEEP = 5000

type RawConnection = { exec: (sql: string) => void; rows: (sql: string) => unknown[][] }

const quoteId = (name: string): string => `"${name.replaceAll('"', '""')}"`
const quoteText = (text: string): string => `'${text.replaceAll("'", "''")}'`

export function ensureStockCounts(connection: RawConnection): void {
  connection.exec(`DROP TABLE IF EXISTS temp.${COUNTS_TABLE}`)
  connection.exec(`DROP TABLE IF EXISTS temp.${ROW_LOG_TABLE}`)
  for (const row of connection.rows(`SELECT name FROM sqlite_temp_master WHERE type = 'trigger' AND name GLOB '${COUNT_TRIGGER_PREFIX}*'`)) {
    connection.exec(`DROP TRIGGER IF EXISTS temp.${quoteId(String(row[0]))}`)
  }
  connection.exec(`CREATE TEMP TABLE ${COUNTS_TABLE} (name TEXT PRIMARY KEY NOT NULL, n INTEGER)`)
  connection.exec(`CREATE TEMP TABLE ${ROW_LOG_TABLE} (seq INTEGER PRIMARY KEY, name TEXT NOT NULL, rid INTEGER NOT NULL)`)
  connection.exec(`CREATE TEMP TRIGGER ${ROW_LOG_TABLE}_prune AFTER INSERT ON ${ROW_LOG_TABLE} WHEN new.seq % ${ROW_LOG_KEEP} = 0 BEGIN DELETE FROM ${ROW_LOG_TABLE} WHERE seq <= new.seq - ${ROW_LOG_KEEP}; END;`)
  const names = connection.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name").map((row) => String(row[0]))
  // Alles in einem Zug (Durchsicht): rund 450 Anweisungen, je einzeln ausgeführt, verlangsamten jedes Öffnen.
  const statements: string[] = []
  names.forEach((name, i) => {
    const counted = !UNCOUNTED_TABLES.has(name)
    statements.push(`INSERT INTO temp.${COUNTS_TABLE} (name, n) VALUES (${quoteText(name)}, ${counted ? 0 : 'NULL'});`)
    if (!counted) return
    // Unqualifiziert im Rumpf, wie beim Journal: SQLite findet die TEMP-Tabelle, Namen mit Schema lässt es in einem
    // Trigger-Rumpf nicht in jeder Fassung zu. Ein UPDATE kennt keinen Konflikt, die Regel des äußeren Befehls
    // (journal.ts, `triggerSql`) trifft es also nicht.
    const bump = `UPDATE ${COUNTS_TABLE} SET n = n + 1 WHERE name = ${quoteText(name)};`
    for (const op of ['INSERT', 'UPDATE', 'DELETE']) {
      // Ein UPDATE, das die rowid ändert, nennt beide; INSERT die neue, DELETE die alte.
      const rows = !ROW_LOGGED_TABLES.has(name) ? []
        : (op === 'INSERT' ? ['new'] : op === 'DELETE' ? ['old'] : ['old', 'new'])
          .map((r) => `INSERT INTO ${ROW_LOG_TABLE} (name, rid) VALUES (${quoteText(name)}, ${r}.rowid);`)
      statements.push(`CREATE TEMP TRIGGER ${quoteId(`${COUNT_TRIGGER_PREFIX}${i}_${op.toLowerCase()}`)} AFTER ${op} ON main.${quoteId(name)} BEGIN ${bump} ${rows.join(' ')} END;`)
    }
  })
  connection.exec(`BEGIN; ${statements.join(' ')} COMMIT;`)
}

export function readStockCounts(connection: RawConnection): Map<string, number | null> {
  return new Map(connection.rows(`SELECT name, n FROM temp.${COUNTS_TABLE}`).map((row) => [String(row[0]), row[1] === null ? null : Number(row[1])]))
}

export function readRowLogSeq(connection: RawConnection): number {
  return Number(connection.rows(`SELECT coalesce(max(seq), 0) FROM temp.${ROW_LOG_TABLE}`)[0]?.[0] ?? 0)
}

// Die geänderten Zeilen einer Tabelle nach `afterSeq`, ohne Doppelte; `null` bei mehr als `limit` Einträgen.
export function readChangedRows(connection: RawConnection, table: string, afterSeq: number, limit: number): { seq: number, rowids: number[] } | null {
  if (!ROW_LOGGED_TABLES.has(table)) return null
  // Schon verworfen, was nach `afterSeq` kam: dann lässt sich nicht mehr sagen, welche Zeilen sich geändert haben
  const oldest = Number(connection.rows(`SELECT coalesce(min(seq), 0) FROM temp.${ROW_LOG_TABLE}`)[0]?.[0] ?? 0)
  if (oldest > afterSeq + 1) return null
  const rows = connection.rows(`SELECT seq, rid FROM temp.${ROW_LOG_TABLE} WHERE seq > ${Math.trunc(afterSeq)} AND name = ${quoteText(table)} ORDER BY seq LIMIT ${Math.trunc(limit) + 1}`)
  if (rows.length > limit) return null
  const rowids = [...new Set(rows.map((r) => Number(r[1])))]
  return { seq: readRowLogSeq(connection), rowids }
}

// Tief einfrieren, auch in ein schon (flach) eingefrorenes Objekt hinein; `seen` hält Kreise aus, die es im
// Bestand nicht gibt. Für den Bestand (read.ts) und die daraus gemerkten Ergebnisse (stockMemo.ts).
// Gegenstände, die schon tief eingefroren sind oder ihren Inhalt selbst eingefroren herausgeben (#1084, Abschlüsse in
// read.ts, deren Stand erst beim Zugriff entpackt wird): `deepFreeze` geht nicht hinein, denn das Lesen eines Feldes
// entpackte, was gerade aufgeschoben werden soll.
const frozenThrough = new WeakSet<object>()
export function markFrozenThrough<T extends object>(value: T): T {
  Object.freeze(value)
  frozenThrough.add(value)
  return value
}
// Tief einfrieren, was frisch aus `JSON.parse` oder einer Zeile kommt (#1084): ein Baum aus Arrays und einfachen
// Objekten, ohne Kreise und ohne Zugriffsfunktionen, also ohne die Buchführung von `deepFreeze`. Bei den 110 MB der
// eingefrorenen Stände auf dem Messbestand `xl` rund ein Drittel schneller.
export function freezeTree<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  Object.freeze(value)
  if (Array.isArray(value)) for (let i = 0; i < value.length; i++) freezeTree(value[i])
  else for (const key in value) freezeTree(value[key])
  return value
}
export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object' || seen.has(value) || frozenThrough.has(value)) return value
  seen.add(value)
  Object.freeze(value)
  for (const key of Object.keys(value)) deepFreeze(Reflect.get(value, key), seen)
  return value
}
