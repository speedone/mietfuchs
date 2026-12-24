// #1301: Beendet SQLite eine Transaktion selbst (volle Platte, Lesefehler), wirft das `ROLLBACK` danach. Der erste Fehler
// darf dabei nicht verloren gehen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sql } from 'drizzle-orm'
import { applyMigrations, connect, type Connection, type Migration } from '../src/db/client.ts'

// Eine Datenbank, die nicht mehr wachsen darf: für SQLite dasselbe wie eine volle Platte
async function full(): Promise<Connection> {
  const connection = await connect(':memory:')
  connection.exec('CREATE TABLE fuell (x)')
  connection.exec('PRAGMA max_page_count = 8')
  return connection
}
const TOO_BIG = 'INSERT INTO fuell VALUES (zeroblob(100000))'
const step = (statements: string[]): Migration => ({ tag: '0001_probe', hash: 'probe', folderMillis: 1, statements })
const foreignKeys = (c: Connection) => Number(c.rows('PRAGMA foreign_keys')[0]?.[0])

test('Migration: Hat SQLite die Transaktion schon beendet, nennt die Meldung Schritt und ersten Fehler', async () => {
  for (const [statements, reason] of [[[TOO_BIG], /full/], [['ROLLBACK', 'SELECT * FROM gibt_es_nicht'], /gibt_es_nicht/]] as const) {
    const connection = await full()
    try {
      assert.throws(() => applyMigrations(connection, [step([...statements])], {}), (err: Error) => {
        assert.match(err.message, /0001_probe ließ sich nicht anwenden/)
        assert.match(err.message, reason)
        return true
      })
      assert.equal(connection.inTransaction(), false)
      assert.equal(foreignKeys(connection), 1)
    } finally {
      connection.close()
    }
  }
})

test('Migration: Scheitert ein Schritt in offener Transaktion, wird er weiterhin zurückgerollt', async () => {
  const connection = await full()
  try {
    assert.throws(() => applyMigrations(connection, [step(['CREATE TABLE halb (x)', 'SELECT * FROM gibt_es_nicht'])], {}), /gibt_es_nicht/)
    assert.equal(connection.inTransaction(), false)
    assert.equal(foreignKeys(connection), 1)
    assert.deepEqual(connection.rows("SELECT name FROM sqlite_master WHERE name = 'halb'"), [])
  } finally {
    connection.close()
  }
})

test('Speichern: Auch die Transaktionen von Drizzle nennen den ersten Fehler, verschachtelt ebenso', async () => {
  const connection = await full()
  try {
    const { db } = connection
    const isFull = (err: Error) => /full/.test(`${err.message} ${String(err.cause)}`)
    await assert.rejects(db.transaction(async (tx) => { await tx.run(sql.raw(TOO_BIG)) }), isFull)
    await assert.rejects(db.transaction((tx) => tx.transaction(async (inner) => { await inner.run(sql.raw(TOO_BIG)) })), isFull)
    // Ein gewöhnlicher Fehler rollt zurück, innen und außen
    await assert.rejects(db.transaction(async (tx) => { await tx.run(sql`INSERT INTO fuell VALUES (1)`); throw new Error('Absicht') }), /Absicht/)
    await db.transaction(async (tx) => {
      await assert.rejects(tx.transaction(async (inner) => { await inner.run(sql`INSERT INTO fuell VALUES (2)`); throw new Error('Absicht') }), /Absicht/)
    })
    assert.deepEqual(connection.rows('SELECT x FROM fuell'), [])
    assert.equal(connection.inTransaction(), false)
  } finally {
    connection.close()
  }
})
