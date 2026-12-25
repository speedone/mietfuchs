// Einen Bestand in eine Datenbank bringen, so wie es beim Nutzer geschieht.
//
// `legacy/write.ts` schreibt auf den Stand von Migration 0000, denn dafür ist es gebaut: Der
// Umstieg importiert dorthin und lässt erst danach die übrige Kette darüber laufen. Seit #92
// verlangt der neueste Stand an Wohnungen, Zählern, Kostenpositionen und Abschlüssen ein Objekt,
// das es auf 0000 nicht gibt. Ein Bestand direkt in eine voll migrierte Datenbank geschrieben
// scheiterte deshalb, und zwar zu Recht.
//
// Dieser Helfer geht denselben Weg wie der Umstieg: Datei auf 0000 anlegen, Bestand hinein, die
// Kette beim Öffnen nachholen. Was die Tests danach lesen, ist damit genau das, was ein Vermieter
// nach dem Update in seiner Datenbank hätte.
//
// Bewusst außerhalb von test/: `node --test` führt jede Quelldatei unter test/ als Test aus.

import { applyMigrations, connect, loadMigrations } from '../src/db/client.ts'
import { databaseFile, openDatabase, type OpenedDatabase } from '../src/db/open.ts'
import type { StraightDb } from '../src/legacy/migrate.ts'
import { writeStock } from '../src/legacy/write.ts'

export async function openDatabaseWithStock(dataDir: string, stock: StraightDb): Promise<OpenedDatabase> {
  const connection = await connect(databaseFile(dataDir))
  try {
    const [baseline] = await loadMigrations()
    if (!baseline) throw new Error('Migration 0000 fehlt')
    applyMigrations(connection, [baseline])
    await writeStock(connection.db, stock)
  } finally {
    connection.close()
  }
  const opened = await openDatabase({ dataDir })
  await readPendingInput()
  return opened
}

// Die Migrationskette rechnet ohne Unterbrechung, unter Last über sechs Sekunden. So lange hält der Server eine ruhende
// Verbindung, danach schließt er sie wie angekündigt. Schickte der Test gleich danach eine Anfrage, nahm `fetch` die längst
// geschlossene Verbindung, denn ihr Ende war noch nicht gelesen: „other side closed“ (#866). Zwei Runden der
// Ereignisschleife, denn erst die zweite liegt sicher ganz hinter dem Lesen der Verbindungen.
async function readPendingInput(): Promise<void> {
  for (let i = 0; i < 2; i++) await new Promise((resolve) => setImmediate(resolve))
}
