// Ein Update der Datenbank, das mittendrin scheitert (#1523): Die früheren Schritte sind festgeschrieben, der spätere
// rollt zurück. Dann darf niemand „nichts verändert“ lesen, und genannt wird die Sicherung von vor dem **ersten** Schritt,
// auch nach weiteren Startversuchen.
//
// Der Stand ist der von 0.29.0 (alles vor 0183). Eine im Weg liegende Tabelle lässt Schritt 0191 scheitern, stellvertretend
// für eine volle Platte.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect, loadMigrations, type Connection } from '../src/db/client.ts'
import { copyDatabase, moveDatabase, setAsideCompanions } from '../src/db/databaseFiles.ts'
import { UPDATE_START_NAME } from '../src/db/migrationNotice.ts'
import { backupBeforeMigrating, databaseFile, openDatabase, PARTIAL_BACKUP, UnfinishedUpdateError } from '../src/db/open.ts'
import { type ClientSettings, errorFrom, type HealthReport, inDatabase, jsonOf, restore, startServerIn, waitForExit } from '../testing/api.ts'
import { migrateUpTo } from '../testing/migrateUpTo.ts'

const FIRST = '0183_journal_ausloeser'
const BACKUP = `mietfuchs.sqlite.vor-${FIRST}`

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
const backupsIn = (dir: string): string[] => fs.readdirSync(dir).filter((n) => n.includes('.vor-')).sort()
const stepsIn = (c: Connection): number => Number(c.rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0])
const addUnit = (c: Connection, id: string): void =>
  c.exec(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('${id}', 'objekt-1', '${id}', 50, 1)`)

async function inFile<T>(file: string, work: (c: Connection) => T): Promise<T> {
  const c = await connect(file)
  try {
    return work(c)
  } finally {
    c.close()
  }
}

// Der Ordner mit dem Stand von 0.29.0, einer Wohnung und der Tabelle im Weg.
async function stuckDir(blocker = 'CREATE TABLE bank_open_lines (x text)'): Promise<{ dir: string, before: number }> {
  const dir = tempDir()
  const c = await migrateUpTo(dir, FIRST)
  addUnit(c, 'w1')
  c.exec(blocker)
  const before = stepsIn(c)
  c.close()
  return { dir, before }
}

async function failure(dir: string): Promise<UnfinishedUpdateError> {
  try {
    ;(await openDatabase({ dataDir: dir })).close()
  } catch (err) {
    if (err instanceof UnfinishedUpdateError) return err
    throw err
  }
  return assert.fail('das Öffnen hätte scheitern müssen')
}

test('Abbruch mittendrin: Die Meldung sagt angefangen, nichts fehlt, und nennt Sicherung und Weg zurück', async () => {
  const { dir, before } = await stuckDir()
  try {
    const err = await failure(dir)
    assert.ok(await inFile(databaseFile(dir), stepsIn) > before, 'frühere Schritte sind festgeschrieben, sonst prüft der Test nichts')
    assert.doesNotMatch(err.message, /nichts (daran )?(verändert|geändert)/)
    assert.match(err.message, /nicht fertig/)
    assert.match(err.message, /Es fehlen keine Daten/)
    assert.doesNotMatch(err.message, /Speicherplatz/, 'der Rat zum Platz nur, wenn er fehlt')
    assert.match(err.message, /löschen Sie sie nicht/)
    assert.match(err.message, /mietfuchs\.sqlite-journal gemeinsam/)
    assert.match(err.message, /Kopieren Sie dann die Sicherung/)
    assert.ok(err.message.includes(`„${BACKUP}“`), err.message)
    assert.ok(!err.message.includes(dir), 'kein Pfad in der Meldung')
    assert.equal(await inFile(path.join(dir, BACKUP), stepsIn), before, 'die Sicherung trägt den Stand der vorigen Version')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Weitere Startversuche: Die erste Sicherung bleibt und wird genannt; gelingt es, nennt sie auch der Hinweis', async () => {
  const { dir, before } = await stuckDir()
  try {
    await failure(dir)
    const first = fs.readFileSync(path.join(dir, BACKUP))
    for (let i = 0; i < 2; i++) assert.ok((await failure(dir)).message.includes(`„${BACKUP}“`))
    assert.deepEqual(backupsIn(dir), [BACKUP], 'kein halb umgestellter Stand als weitere Sicherung')
    assert.ok(fs.readFileSync(path.join(dir, BACKUP)).equals(first), 'die erste Sicherung ist unverändert')

    await inFile(databaseFile(dir), (c) => c.exec('DROP TABLE bank_open_lines'))
    const opened = await openDatabase({ dataDir: dir })
    opened.close()
    const all = (await loadMigrations()).length
    assert.equal(opened.schemaSteps, all)
    assert.equal(opened.backup, path.join(dir, BACKUP))
    assert.equal(opened.migrations, all - before, 'gezählt wird das ganze Update')
    assert.equal(fs.existsSync(path.join(dir, UPDATE_START_NAME)), false)
    assert.deepEqual(await inFile(databaseFile(dir), (c) => c.rows('SELECT id FROM units')), [['w1']])

    const again = await openDatabase({ dataDir: dir })
    again.close()
    assert.equal(again.backup, null)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Scheitert schon der erste Schritt, ist wirklich nichts verändert, und die Meldung sagt es', async () => {
  const migrations = await loadMigrations()
  const first = migrations.find((m) => m.tag === FIRST)
  const added = /ADD(?: COLUMN)? `(\w+)`/i.exec(first?.statements.join('\n') ?? '')
  const table = /ALTER TABLE `(\w+)`/i.exec(first?.statements.join('\n') ?? '')
  assert.ok(added && table, 'Schritt 0183 fügt eine Spalte an')
  const { dir, before } = await stuckDir(`ALTER TABLE ${table[1]} ADD COLUMN ${added[1]} text`)
  try {
    await assert.rejects(openDatabase({ dataDir: dir }), (err: unknown) => {
      assert.ok(err instanceof Error && !(err instanceof UnfinishedUpdateError))
      assert.match(err.message, /an Ihren Daten ist nichts verändert/)
      return true
    })
    assert.equal(await inFile(databaseFile(dir), stepsIn), before)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Nach dem Weg zurück und Arbeit mit der vorigen Version sichert der nächste Versuch neu', async () => {
  const { dir } = await stuckDir()
  try {
    await failure(dir)
    // Der Weg aus der Meldung: beiseitelegen, Sicherung kopieren, weiterarbeiten. Der Vermerk nennt dann noch eine
    // vorhandene Sicherung; allein die Zahl der Schritte sagt, dass das Update neu beginnt.
    fs.renameSync(databaseFile(dir), path.join(dir, 'beiseite.sqlite'))
    fs.copyFileSync(path.join(dir, BACKUP), databaseFile(dir))
    await inFile(databaseFile(dir), (c) => addUnit(c, 'w2'))
    assert.ok((await failure(dir)).message.includes(`„${BACKUP}“`))
    assert.deepEqual(await inFile(path.join(dir, BACKUP), (c) => c.rows('SELECT id FROM units ORDER BY rowid')), [['w1'], ['w2']])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Endet Mietfuchs, während die Sicherung geschrieben wird, liegt eine Teil-Datei da. Sie darf nie den Namen einer Sicherung
// tragen: Sonst stünde sie im Verlauf und läge nach dem nächsten Start als `.vom-…` neben der richtigen.
test('Eine unvollständige Sicherung trägt nie den Namen einer Sicherung und wird beim nächsten Start weggeräumt', async () => {
  const { dir } = await stuckDir()
  try {
    // Eine Sicherung aus einem früheren Versuch: Sie bleibt an ihrem Platz, solange die neue nicht vollständig ist
    fs.writeFileSync(path.join(dir, BACKUP), 'früherer Versuch')
    const migrations = await loadMigrations()
    const c = await connect(databaseFile(dir))
    const seen: string[][] = []
    const watched: Connection = {
      ...c,
      exec: (statement) => {
        if (!statement.startsWith('VACUUM INTO')) return c.exec(statement)
        const target = /'(.+)'$/.exec(statement)?.[1] ?? ''
        fs.writeFileSync(target, 'halb')
        fs.writeFileSync(`${target}-journal`, 'halb')
        seen.push(backupsIn(dir))
        throw new Error('database or disk is full')
      },
    }
    assert.throws(() => backupBeforeMigrating(watched, databaseFile(dir), migrations), /disk is full/)
    c.close()
    assert.deepEqual(seen, [[BACKUP]], 'während des Schreibens nur die frühere')
    assert.deepEqual(backupsIn(dir), [BACKUP])
    assert.equal(fs.readFileSync(path.join(dir, BACKUP), 'utf8'), 'früherer Versuch')

    // Der harte Abbruch: Die Teil-Datei liegt noch da
    const partial = `${databaseFile(dir)}${PARTIAL_BACKUP}`
    fs.writeFileSync(partial, 'halb')
    fs.writeFileSync(`${partial}-journal`, 'halb')
    assert.ok((await failure(dir)).message.includes(`„${BACKUP}“`))
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.includes(PARTIAL_BACKUP)), [])
    assert.deepEqual(await inFile(path.join(dir, BACKUP), (b) => b.rows('PRAGMA integrity_check')), [['ok']])
    assert.equal(backupsIn(dir).length, 2, 'der frühere Versuch liegt beiseite')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Die angefangene Umstellung kann genau auf dem Stand einer dazwischenliegenden Version stehen. Wer damit weitergearbeitet
// hat, verlöre mit der alten Sicherung diese Arbeit; das Journal verrät es.
test('Wurde seit dem Abbruch mit den Daten gearbeitet, gilt eine neue Sicherung', async () => {
  const { dir } = await stuckDir()
  try {
    await failure(dir)
    await inFile(databaseFile(dir), (c) => {
      addUnit(c, 'w2')
      c.exec(`INSERT INTO change_groups (id, at, method, route, description, schema_steps) VALUES (77, '2026-12-01T10:00:00.000Z', 'POST', '/api/units', 'Wohnung', 191)`)
    })
    const message = await openDatabase({ dataDir: dir }).then(() => assert.fail('muss scheitern'), (err: Error) => err.message)
    const newer = 'mietfuchs.sqlite.vor-0191_bank_tage_je_import'
    assert.ok(!message.includes(BACKUP), message)
    assert.match(message, /an Ihren Daten ist nichts verändert/, 'seit dieser Sicherung ist kein Schritt dazugekommen')
    assert.deepEqual(backupsIn(dir), [BACKUP, newer])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Konsole, Zustandsbericht und Datenrouten sagen dasselbe', async () => {
  const { dir } = await stuckDir()
  // Eine liegengebliebene db.json ist nicht der Grund und wird nicht als Ort der Daten genannt
  fs.writeFileSync(path.join(dir, 'db.json'), '{}')
  const s = await startServerIn(dir)
  try {
    const res = await fetch(`${s.base}/healthz`)
    assert.equal(res.status, 503)
    const { database } = await jsonOf<HealthReport>(res)
    if (!database) assert.fail('der Zustandsbericht nennt die Datenbank nicht')
    assert.equal(database.open, false)
    assert.equal(database.updateUnfinished, true)
    assert.equal(database.changeover.state, 'none')
    const units = await fetch(`${s.base}/api/units`)
    assert.equal(units.status, 503)
    const answer = await errorFrom(units)
    assert.ok(answer.includes(database.detail), answer)
    assert.ok(!answer.includes(dir), 'die Datenroute nennt keinen Pfad')
    // Die Fehlerausgabe kommt über einen eigenen Strom und kann nach der Startzeile eintreffen
    for (let i = 0; i < 50 && !s.errorOutput().includes(path.join(dir, BACKUP)); i++) await new Promise((r) => setTimeout(r, 50))
    const console = s.errorOutput()
    assert.ok(console.includes(database.detail), console)
    assert.ok(console.includes(path.join(dir, BACKUP)), 'die Konsole nennt den Ort der Sicherung')
    for (const text of [database.detail, answer, console]) {
      assert.doesNotMatch(text, /nichts (daran )?(verändert|geändert)/)
      assert.doesNotMatch(text, /db\.json/)
      assert.ok(text.includes(BACKUP), text)
    }
  } finally {
    s.child.kill()
    await waitForExit(s.child)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---------- Vermerk und Sicherung sind nicht, wie sie sein sollen ----------

for (const [name, harm] of [
  ['die Sicherung fehlt', (dir: string) => fs.rmSync(path.join(dir, BACKUP))],
  ['die Sicherung ist leer', (dir: string) => fs.truncateSync(path.join(dir, BACKUP))],
  ['der Vermerk ist unlesbar', (dir: string) => fs.writeFileSync(path.join(dir, UPDATE_START_NAME), '{"backup": "miet')],
] as const) {
  test(`Weiterer Start, ${name}: Das Update gilt weiter als angefangen, und kein Stand von mittendrin wird als Rückweg genannt`, async () => {
    const { dir } = await stuckDir()
    try {
      await failure(dir)
      harm(dir)
      for (let i = 0; i < 2; i++) {
        const err = await failure(dir)
        assert.equal(err.backup, null)
        // Bei unlesbarem Vermerk liegt die richtige Sicherung noch da: Dann rät der Satz nicht von allen ab
        assert.match(err.message, name.includes('unlesbar') ? /kann Mietfuchs nicht mehr feststellen.*Löschen Sie keine Datei/ : /Die Sicherung von vor dem Update findet Mietfuchs im Datenordner nicht/)
        assert.doesNotMatch(err.message, /vor-0\d{3}/)
        assert.doesNotMatch(err.message, /nichts (daran )?(verändert|geändert)/)
      }
      assert.equal(backupsIn(dir).filter((n) => n.includes('vor-0191')).length, 1, 'höchstens eine Sicherung des Zwischenstands')
      await inFile(databaseFile(dir), (c) => c.exec('DROP TABLE bank_open_lines'))
      const opened = await openDatabase({ dataDir: dir })
      opened.close()
      assert.equal(opened.backup, null, 'auch der Hinweis nach dem Update nennt keine')
      assert.equal(fs.existsSync(path.join(dir, UPDATE_START_NAME)), false)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
}

test('Unlesbarer Vermerk, aber die Datei steht auf dem Stand der vorigen Version: neu gesichert, nichts behauptet', async () => {
  const { dir, before } = await stuckDir()
  try {
    fs.writeFileSync(path.join(dir, UPDATE_START_NAME), 'kaputt')
    assert.equal((await failure(dir)).backup, BACKUP)
    assert.equal(await inFile(path.join(dir, BACKUP), stepsIn), before)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Gesperrt oder schreibgeschützt nach einem Abbruch: Auch dann steht die Sicherung da und nie „nichts verändert“', async (t) => {
  const { dir } = await stuckDir()
  try {
    await failure(dir)
    const check = (err: UnfinishedUpdateError, advice: RegExp) => {
      assert.ok(err.message.includes(`„${BACKUP}“`), err.message)
      assert.match(err.message, advice)
      assert.doesNotMatch(err.message, /nichts (daran )?(verändert|geändert)|verändert nichts/)
    }
    const other = await connect(databaseFile(dir))
    other.exec('BEGIN EXCLUSIVE')
    try {
      check(await failure(dir), /ein zweites Mietfuchs/)
    } finally {
      other.exec('ROLLBACK')
      other.close()
    }
    check(await openDatabase({ dataDir: dir, canWrite: () => false }).then(() => assert.fail('muss scheitern'), (e) => e), /Schreibschutz/)
    if (process.getuid?.() === 0 || process.platform === 'win32') return t.diagnostic('Schreibschutz der Datei hier nicht prüfbar')
    fs.chmodSync(databaseFile(dir), 0o444)
    check(await failure(dir), /Schreibschutz/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Beschädigt, während ein Update angefangen ist: Die Meldung sagt nicht, es fehle nichts, und nennt die Sicherung', async () => {
  const { dir } = await stuckDir()
  try {
    await failure(dir)
    const { size } = fs.statSync(databaseFile(dir))
    fs.writeFileSync(databaseFile(dir), Buffer.alloc(size, 7))
    const err = await failure(dir)
    assert.match(err.message, /beschädigt/)
    assert.doesNotMatch(err.message, /Es fehlen keine Daten|nichts (daran )?(verändert|geändert)/)
    assert.ok(err.message.includes(`„${BACKUP}“`), err.message)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

for (const [reason, advice] of [['im Weg', /Bitte starten Sie Mietfuchs neu/], ['database is locked', /ein zweites Mietfuchs/]] as const)
test(`Scheitert das Öffnen erst nach dem letzten Schritt (${reason}), nennt die Meldung die Sicherung ebenso`, async () => {
  const { dir } = await stuckDir(`
    INSERT INTO change_groups (id, at, method, route, description, schema_steps) VALUES (1, '2001-01-01T00:00:00.000Z', 'POST', '/api/units', 'alt', 183);
    CREATE TRIGGER im_weg BEFORE DELETE ON change_groups BEGIN SELECT RAISE(ABORT, '${reason}'); END`)
  try {
    const err = await failure(dir)
    assert.equal(err.backup, BACKUP)
    assert.match(err.message, advice)
    assert.equal(await inFile(databaseFile(dir), stepsIn), (await loadMigrations()).length, 'alle Schritte sind festgeschrieben')
    await inFile(databaseFile(dir), (c) => c.exec('DROP TRIGGER im_weg'))
    const opened = await openDatabase({ dataDir: dir })
    opened.close()
    assert.equal(opened.backup, path.join(dir, BACKUP))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Endet Mietfuchs, bevor der Hinweis festgehalten ist, nennt der nächste Start die Sicherung noch', async () => {
  const { dir } = await stuckDir('SELECT 1')
  try {
    for (let i = 0; i < 2; i++) {
      const opened = await openDatabase({ dataDir: dir, keepUpdateStart: true })
      opened.close()
      assert.equal(opened.backup, path.join(dir, BACKUP))
    }
    const s = await startServerIn(dir)
    try {
      assert.equal((await s.api<HealthReport>('/healthz')).database?.migrated?.backup, BACKUP)
      assert.equal(fs.existsSync(path.join(dir, UPDATE_START_NAME)), false)
    } finally {
      s.child.kill()
      await waitForExit(s.child)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Lässt sich der Vermerk nicht schreiben, beginnt das Update nicht, und es sammeln sich keine Sicherungen', async () => {
  const { dir, before } = await stuckDir()
  try {
    fs.mkdirSync(path.join(dir, `${UPDATE_START_NAME}.tmp`))
    for (let i = 0; i < 2; i++) await assert.rejects(openDatabase({ dataDir: dir }), /an Ihren Daten ist nichts verändert/)
    assert.deepEqual(backupsIn(dir), [])
    assert.equal(await inFile(databaseFile(dir), stepsIn), before)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---------- Ein anderes Programm hält die Sicherung fest (#1561) ----------
// Unter Windows hält ein Virenscanner oder der Abgleich mit einem Online-Speicher eine frisch geschriebene Datei kurz fest.
// Das Umbenennen ist hineingereicht, weil sich das unter Linux nicht herstellen lässt.
const heldError = (code: string): Error => Object.assign(new Error(`${code}: operation not permitted, rename`), { code })
const freeDir = (): Promise<{ dir: string, before: number }> => stuckDir('SELECT 1')

test('Sicherung kurz festgehalten: Das Umbenennen wird wiederholt, das Update läuft durch', async () => {
  const { dir, before } = await freeDir()
  try {
    let calls = 0
    const opened = await openDatabase({ dataDir: dir, rename: (from, to) => {
      calls++
      if (calls <= 3) throw heldError(calls === 1 ? 'EPERM' : 'EBUSY')
      fs.renameSync(from, to)
    } })
    opened.close()
    assert.equal(calls, 4, 'drei vergebliche Versuche, der vierte gelingt')
    assert.deepEqual(backupsIn(dir), [BACKUP])
    assert.ok(await inFile(databaseFile(dir), stepsIn) > before, 'umgestellt')
    assert.equal(await inFile(path.join(dir, BACKUP), stepsIn), before, 'die Sicherung trägt den Stand von vorher')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Sicherung bleibt festgehalten: Die Meldung nennt das andere Programm und den Neustart, nicht den Speicherplatz', async () => {
  const { dir, before } = await freeDir()
  try {
    let calls = 0
    const rename = (): void => {
      calls++
      throw Object.assign(new Error(`EBUSY: resource busy or locked, rename '${dir}/a' -> '${dir}/b'`), { code: 'EBUSY' })
    }
    await assert.rejects(openDatabase({ dataDir: dir, rename }), (err: Error) => {
      assert.match(err.message, /ein anderes Programm/)
      assert.match(err.message, /Virenscanner/)
      assert.match(err.message, /starten Sie Mietfuchs neu/)
      assert.match(err.message, /an Ihren Daten ist nichts verändert/)
      assert.doesNotMatch(err.message, /Speicherplatz/)
      assert.match(err.message, /Technischer Befund: EBUSY/)
      assert.ok(!err.message.includes(dir), 'kein Pfad in der Meldung')
      return true
    })
    assert.equal(calls, 5, 'so oft wie replaceFile')
    assert.equal(await inFile(databaseFile(dir), stepsIn), before, 'kein Schritt ohne Sicherung')
    assert.deepEqual(backupsIn(dir), [], 'keine Datei unter dem Namen einer Sicherung')
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.includes(PARTIAL_BACKUP) || n === UPDATE_START_NAME), [], 'weder Teil-Datei noch Vermerk')
    // Der nächste Start, bei dem nichts mehr festhält, stellt um
    ;(await openDatabase({ dataDir: dir })).close()
    assert.deepEqual(backupsIn(dir), [BACKUP])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Nicht jede Umgebung erlaubt das Warten im Hauptstrang; dann darf der eigentliche Fehler nicht verloren gehen
test('Sicherung festgehalten, und Atomics.wait ist nicht erlaubt: Wiederholt wird trotzdem, genannt wird der erste Fehler', async (t) => {
  t.mock.method(Atomics, 'wait', () => {
    throw new TypeError('Atomics.wait cannot be called in this context')
  })
  for (const failures of [2, 99]) {
    const { dir } = await freeDir()
    try {
      let calls = 0
      const opening = openDatabase({ dataDir: dir, rename: (from, to) => {
        if (++calls <= failures) throw heldError('EBUSY')
        fs.renameSync(from, to)
      } })
      if (failures === 2) (await opening).close()
      else await assert.rejects(opening, /ein anderes Programm.*Technischer Befund: EBUSY/s)
      assert.equal(calls, failures === 2 ? 3 : 5)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('Sicherung: Der Rat zum Speicherplatz steht nur da, wenn der Datenträger voll ist', async () => {
  const messageFor = async (error: Error): Promise<string> => {
    const { dir } = await freeDir()
    try {
      const rename = (): void => {
        throw error
      }
      await openDatabase({ dataDir: dir, rename })
      return assert.fail('das Öffnen hätte scheitern müssen')
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  // Den zweiten Text meldet SQLite, wenn die Platte beim Schreiben der Sicherung voll wird
  const full = [await messageFor(heldError('ENOSPC')), await messageFor(new Error('database or disk is full'))]
  for (const text of full) {
    assert.match(text, /schaffen Sie freien Speicherplatz/)
    assert.doesNotMatch(text, /Virenscanner/)
  }
  const other = await messageFor(heldError('EIO'))
  assert.doesNotMatch(other, /Speicherplatz/)
  assert.doesNotMatch(other, /Virenscanner/)
  assert.match(other, /starten Sie Mietfuchs neu/)
  for (const text of [...full, other]) assert.match(text, /an Ihren Daten ist nichts verändert/)
})

// ---------- Ein liegengebliebenes Journal (#1530) ----------

const intact = (file: string): Promise<unknown[][]> => inFile(file, (c) => c.rows('PRAGMA integrity_check'))

// Datei samt Journal, wie ein hartes Ende mitten im Schreiben sie hinterlässt: kopiert, während die Transaktion offen ist und
// der kleine Zwischenspeicher schon Seiten in die Datei geschrieben hat.
async function hotDatabase(target: string): Promise<void> {
  const dir = tempDir()
  try {
    const opened = await openDatabase({ dataDir: dir })
    opened.close()
    const c = await connect(databaseFile(dir))
    c.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3000)
      INSERT INTO units (id, property_id, name, area_m2, participates) SELECT 'w' || i, 'objekt-1', 'Wohnung ' || i, 50, 1 FROM n`)
    c.exec('PRAGMA cache_size = 2')
    c.exec('BEGIN')
    c.exec(`UPDATE units SET name = 'halb geschrieben, und deutlich länger als vorher ' || id`)
    c.exec(`DELETE FROM units WHERE rowid % 2 = 0`)
    fs.copyFileSync(databaseFile(dir), target)
    fs.copyFileSync(`${databaseFile(dir)}-journal`, `${target}-journal`)
    c.exec('ROLLBACK')
    c.close()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
const unitCount = (file: string): Promise<number> => inFile(file, (c) => Number(c.rows(`SELECT count(*) FROM units WHERE name LIKE 'Wohnung %'`)[0]?.[0]))

test('Journal: Bewegen und Kopieren nehmen es mit, danach sind alle Dateien heil', async () => {
  const dir = tempDir()
  const at = (name: string) => path.join(dir, name)
  try {
    await hotDatabase(at('a.sqlite'))
    // Gegenprobe: ohne Journal ist die Datei nicht der Stand von vorher
    fs.copyFileSync(at('a.sqlite'), at('allein.sqlite'))
    assert.notEqual(await unitCount(at('allein.sqlite')).catch(() => -1), 3000, 'sonst prüft der Test nichts')

    copyDatabase(at('a.sqlite'), at('kopie.sqlite'))
    fs.writeFileSync(at('b.sqlite-journal'), 'ein altes, das nicht hierher gehört')
    await moveDatabase(at('a.sqlite'), at('b.sqlite'))
    assert.deepEqual(fs.readdirSync(dir).filter((n) => n.startsWith('a.')), [])
    for (const name of ['kopie.sqlite', 'b.sqlite']) {
      assert.equal(await unitCount(at(name)), 3000, name)
      assert.deepEqual(await intact(at(name)), [['ok']], name)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Journal: In jedem Augenblick des Bewegens hat die Datei ihres neben sich, und am Ziel bleibt kein fremdes', async (t) => {
  const dir = tempDir()
  const at = (name: string) => path.join(dir, name)
  const content = (name: string) => fs.existsSync(at(name)) ? fs.readFileSync(at(name), 'utf8') : null
  try {
    for (const suffix of ['-journal', '-wal']) {
      fs.writeFileSync(at('a'), 'Daten')
      fs.writeFileSync(at(`a${suffix}`), 'eigenes')
      const rename = fs.renameSync
      const seen: unknown[] = []
      const mock = t.mock.method(fs, 'renameSync', (from: string, to: string) => {
        seen.push([content(`a${suffix}`), content(`b${suffix}`)])
        rename(from, to)
      })
      await moveDatabase(at('a'), at('b'))
      mock.mock.restore()
      assert.deepEqual(seen, [['eigenes', 'eigenes']], suffix)
      assert.deepEqual([content('b'), content(`b${suffix}`), content(`a${suffix}`)], ['Daten', 'eigenes', null], suffix)

      // Jetzt eine Datei ohne Journal auf denselben Platz: Das alte dort gehörte zu einer anderen
      fs.writeFileSync(at('c'), 'andere')
      await moveDatabase(at('c'), at('b'))
      assert.deepEqual([content('b'), content(`b${suffix}`)], ['andere', null], suffix)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Journal: Lässt sich das alte nicht löschen (Virenscanner), bricht das Bewegen nicht ab; es wird beiseitegelegt', async (t) => {
  const dir = tempDir()
  const target = path.join(dir, 'a')
  try {
    fs.writeFileSync(target, 'Daten')
    fs.writeFileSync(`${target}-journal`, 'eigenes')
    const rm = fs.rmSync
    const mock = t.mock.method(fs, 'rmSync', (file: string, options: fs.RmOptions) => {
      if (file === `${target}-journal`) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
      rm(file, options)
    })
    await moveDatabase(target, path.join(dir, 'b'))
    mock.mock.restore()
    assert.equal(fs.readFileSync(path.join(dir, 'b-journal'), 'utf8'), 'eigenes')
    await setAsideCompanions(target)
    assert.equal(fs.existsSync(`${target}-journal`), false)
    assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('a-journal.vom-')).length, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Journal: Backup und Sicherung einspielen, während eines liegt; beide Stände bleiben heil, auch der beiseitegelegte', async () => {
  const source = await startServerIn(tempDir())
  let archive: Buffer
  try {
    archive = Buffer.from(await (await fetch(`${source.base}/api/backup`)).arrayBuffer())
  } finally {
    source.stop()
  }
  const dir = tempDir()
  fs.writeFileSync(databaseFile(dir), 'keine Datenbank, sondern Text')
  const s = await startServerIn(dir)
  const before = `${databaseFile(dir)}.vor-restore`
  try {
    // Der Server hat keine Datenbank offen; daneben liegt der Rest eines harten Endes
    fs.rmSync(databaseFile(dir))
    await hotDatabase(databaseFile(dir))
    const answer = await restore(s, archive)
    assert.equal(answer.status, 200, JSON.stringify(answer.body))
    assert.deepEqual(await s.api('/api/units'), [])
    assert.equal(fs.existsSync(`${databaseFile(dir)}-journal`), false)

    // Und zurück zum beiseitegelegten Stand, der sein Journal noch neben sich hat
    assert.ok(fs.existsSync(`${before}-journal`))
    const name = path.basename(before)
    const post = async (route: string, body: unknown) => fetch(`${s.base}/api/prior-versions/${name}/${route}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const preview = await jsonOf<{ token: string }>(await post('restore/preview', {}))
    const back = await post('restore', { token: preview.token })
    assert.equal(back.status, 200, await back.clone().text())
    assert.equal((await s.api<unknown[]>('/api/units')).length, 3000)

    const aside = fs.readdirSync(dir).filter((n) => n.startsWith(`${name}.vom-`) && !n.endsWith('-journal'))
    assert.equal(aside.length, 1)
    assert.equal(await unitCount(path.join(dir, aside[0] ?? '')), 3000, 'die beiseitegelegte Sicherung ist heil')
  } finally {
    s.child.kill()
    await waitForExit(s.child)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Journal ohne seine Datenbank: Es wird beiseitegelegt, nicht in den eingespielten Stand gerollt', async () => {
  const dir = tempDir()
  fs.writeFileSync(databaseFile(dir), 'keine Datenbank, sondern Text')
  const s = await startServerIn(dir)
  try {
    const source = await startServerIn(tempDir())
    let archive: Buffer
    try {
      archive = Buffer.from(await (await fetch(`${source.base}/api/backup`)).arrayBuffer())
    } finally {
      source.stop()
    }
    // Jemand hat nur die Datenbank von Hand verschoben
    fs.rmSync(databaseFile(dir))
    await hotDatabase(databaseFile(dir))
    fs.renameSync(databaseFile(dir), path.join(dir, 'woanders.sqlite'))
    assert.equal((await restore(s, archive)).status, 200)
    assert.deepEqual(await s.api('/api/units'), [])
    assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('mietfuchs.sqlite-journal.vom-')).length, 1)
  } finally {
    s.child.kill()
    await waitForExit(s.child)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// Zustimmungen gehören zum Rechner (#439): Ein Backup bringt weder „an“ noch „aus“ mit. Auf einem neuen Rechner gilt deshalb
// keine Antwort, und ohne Zustimmung fragt Mietfuchs nicht nach Updates (nur `on` erlaubt es).
test('Update-Suche: Auf einem neuen Rechner wird sie durch ein Backup nie eingeschaltet, gleich was darin steht', async () => {
  const source = await startServerIn(tempDir())
  try {
    for (const inBackup of ['on', 'off'] as const) {
      await source.api('/api/settings', { method: 'PUT', body: JSON.stringify({ updateCheck: inBackup }) })
      const archive = Buffer.from(await (await fetch(`${source.base}/api/backup`)).arrayBuffer())
      const target = await startServerIn(tempDir())
      try {
        assert.equal((await restore(target, archive)).status, 200)
        assert.equal((await target.api<ClientSettings>('/api/settings')).updateCheck ?? null, null, inBackup)
        assert.equal((await target.api<{ enabled: boolean }>('/api/update')).enabled, false, inBackup)
      } finally {
        target.stop()
      }
      // Auf demselben Rechner bleibt sie aus, auch wenn das Backup sie eingeschaltet kennt
      await source.api('/api/settings', { method: 'PUT', body: JSON.stringify({ updateCheck: 'off' }) })
      assert.equal((await restore(source, archive)).status, 200)
      assert.equal((await source.api<ClientSettings>('/api/settings')).updateCheck, 'off', inBackup)
    }
  } finally {
    source.stop()
  }
})
