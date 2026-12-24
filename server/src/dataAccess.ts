// Lesen und Schreiben der Routen (#1243 aus index.ts herausgelöst). Die offene Datenbank und ihr Zustand gehören dem Server
// und wechseln (Start, Einspielen eines Backups); sie kommen deshalb als Funktionen herein und werden je Zugriff gefragt.
import type { Database } from './db/client.ts'
import { addBarrier, type JournalBarrier } from './db/journal.ts'
import type { OpenedDatabase } from './db/open.ts'
import { databaseUnavailable, NO_DATABASE, type DatabaseState } from './health.ts'
import { currentActor, journalMeta } from './requestContext.ts'

// ---------- Der Zugang zu den Daten ----------
//
// **Jeder Zugriff geht durch die Spur** (siehe db/open.ts): Lesen wie Schreiben reihen sich ein,
// weil alle Anfragen sich eine Verbindung teilen und ein Lesevorgang daneben den noch nicht
// festgeschriebenen Stand einer fremden Transaktion sähe. Diese beiden Helfer sind der einzige
// Weg dorthin; eine Route, die `database.db` unmittelbar benutzte, ginge daran vorbei.
//
// **Ohne Datenbank gibt es keine Daten mehr.** Das ist die Umkehrung des bisherigen Zustands:
// Bis zum Umstellen der Routen war eine nicht geöffnete Datenbank harmlos, weil Mietfuchs mit
// der db.json weiterarbeitete. Jetzt liegen die Daten dort, und ein Start ohne sie ist ein
// Start ohne Daten.
// Eine leere Liste wäre die schlimmste Antwort: Sie sähe aus wie „Sie haben noch nichts
// erfasst". Deshalb 503 und nicht 500: Der Dienst ist vorübergehend nicht verfügbar, an den
// Daten ist nichts kaputt.
// Die Frage „trägt die Datenbank den Bestand?“ und ihre beiden Gründe stehen in health.ts, damit
// der Zustandsbericht und die Routen hier nicht Verschiedenes sagen können.
const refuseData = <T>(reason: string): Promise<T> =>
  Promise.reject(Object.assign(new Error(reason), { status: 503 }))

export type DataAccess = {
  onDatabase: <T>(work: (opened: OpenedDatabase) => Promise<T>) => Promise<T>
  readData: <T>(work: (db: Database) => Promise<T>) => Promise<T>
  writeData: <T>(work: (db: Database) => Promise<T>) => Promise<T>
  writeBarrier: (barrier: JournalBarrier, at: Date, description?: string) => Promise<void>
}

export function dataAccess(currentDatabase: () => OpenedDatabase | null, databaseState: () => DatabaseState): DataAccess {
  const onDatabase = <T>(work: (opened: OpenedDatabase) => Promise<T>): Promise<T> => {
    const reason = databaseUnavailable(databaseState())
    const database = currentDatabase()
    // `databaseState()` meldet `open: true` genau dann, wenn `database` steht; ohne Grund gibt es
    // sie also. Der Übersetzer sieht diesen Zusammenhang nicht, daher die zweite Frage.
    if (!database) return refuseData(reason ?? NO_DATABASE)
    return reason ? refuseData(reason) : work(database)
  }

  const readData = <T>(work: (db: Database) => Promise<T>): Promise<T> => onDatabase((opened) => opened.read(work))
  const writeData = <T>(work: (db: Database) => Promise<T>): Promise<T> => onDatabase((opened) => opened.write(work, journalMeta()))
  // Die Schranke im Verlauf (`addBarrier`) ist Systemarbeit ohne Gruppe, ihr Auslöser ist trotzdem der der laufenden Anfrage,
  // etwa beim Einspielen eines Backups (#1243). Fragt den Zustand nicht: Sie entsteht mitten im Einspielen.
  const writeBarrier = async (barrier: JournalBarrier, at: Date, description?: string): Promise<void> => {
    const opened = currentDatabase()
    const actor = currentActor()
    if (opened) await opened.write((db) => addBarrier(db, barrier, opened.schemaSteps, at, description, actor))
  }
  return { onDatabase, readData, writeData, writeBarrier }
}
