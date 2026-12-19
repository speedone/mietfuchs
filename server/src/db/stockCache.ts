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

type RawConnection = { exec: (sql: string) => void; rows: (sql: string) => unknown[][] }

const quoteId = (name: string): string => `"${name.replaceAll('"', '""')}"`
const quoteText = (text: string): string => `'${text.replaceAll("'", "''")}'`

export function ensureStockCounts(connection: RawConnection): void {
  connection.exec(`DROP TABLE IF EXISTS temp.${COUNTS_TABLE}`)
  for (const row of connection.rows(`SELECT name FROM sqlite_temp_master WHERE type = 'trigger' AND name GLOB '${COUNT_TRIGGER_PREFIX}*'`)) {
    connection.exec(`DROP TRIGGER IF EXISTS temp.${quoteId(String(row[0]))}`)
  }
  connection.exec(`CREATE TEMP TABLE ${COUNTS_TABLE} (name TEXT PRIMARY KEY NOT NULL, n INTEGER)`)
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
      statements.push(`CREATE TEMP TRIGGER ${quoteId(`${COUNT_TRIGGER_PREFIX}${i}_${op.toLowerCase()}`)} AFTER ${op} ON main.${quoteId(name)} BEGIN ${bump} END;`)
    }
  })
  connection.exec(`BEGIN; ${statements.join(' ')} COMMIT;`)
}

export function readStockCounts(connection: RawConnection): Map<string, number | null> {
  return new Map(connection.rows(`SELECT name, n FROM temp.${COUNTS_TABLE}`).map((row) => [String(row[0]), row[1] === null ? null : Number(row[1])]))
}

// Tief einfrieren, auch in ein schon (flach) eingefrorenes Objekt hinein; `seen` hält Kreise aus, die es im
// Bestand nicht gibt. Für den Bestand (read.ts) und die daraus gemerkten Ergebnisse (stockMemo.ts).
export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  Object.freeze(value)
  for (const key of Object.keys(value)) deepFreeze(Reflect.get(value, key), seen)
  return value
}
