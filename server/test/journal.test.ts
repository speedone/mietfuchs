// Das Änderungsjournal (#318, Schritte 2 und 3): Trigger, Gruppen, Aufbewahrung, Wächter.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq, sql } from 'drizzle-orm'
import { applyMigrations, connect, loadMigrations, type Database } from '../src/db/client.ts'
import { databaseFile, openDatabase, type OpenedDatabase } from '../src/db/open.ts'
import { changeGroups, changeLog, closedSettlements, meters, payments, properties, readings, tenancies, units, uploads } from '../src/db/schema.ts'
import { JOURNAL_KEEP_MONTHS, OMITTED_COLUMNS, REVERT_ROUTE, INSERT_CURRENT_GROUP, TABLE_KINDS, TRIGGER_PREFIX, addBarrier, collapse, journalGroup, listJournal, pruneJournal, type JournalMeta, type JournalQuery } from '../src/db/journal.ts'
import { applyRevert, previewRevert } from '../src/db/revert.ts'
import type { JournalActor } from '../../shared/journal.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { calendarPeriod, periodKey } from '../../shared/period.ts'

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-journal-'))

const meta = (description = 'Test', scope: object = {}): JournalMeta => ({
  method: 'POST', route: '/test', description, subjectTable: null, scope, requestId: `r${String(Math.random()).slice(2)}`,
})

async function withDb<T>(fn: (opened: OpenedDatabase) => Promise<T>): Promise<T> {
  const dir = tmp()
  const opened = await openFreshDatabase(dir)
  try {
    return await fn(opened)
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function stock(opened: OpenedDatabase): Promise<void> {
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG links', areaM2: 60, participates: true, selfUsed: false })
    await db.insert(tenancies).values({ id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 2, start: '2024-01-01' })
    await db.insert(meters).values({ id: 'm1', propertyId: 'objekt-1', name: 'Wasser EG', unitId: 'u1', type: 'kaltwasser', unit: 'm³' })
    await db.insert(readings).values({ id: 'r1', meterId: 'm1', date: '2024-01-01', value: 10 })
    await db.insert(payments).values({ id: 'p1', tenancyId: 't1', date: '2024-02-01', amountCents: 50000 })
  })
}

const list = (opened: OpenedDatabase, propertyId: string | null, before: number | null = null, limit = 50) =>
  opened.read((db) => listJournal(db, opened.journalSchema, { propertyId, before, limit, schemaSteps: opened.schemaSteps }))
const detail = (opened: OpenedDatabase, id: number) => opened.read((db) => journalGroup(db, opened.journalSchema, id, opened.schemaSteps))

const allLog = (opened: OpenedDatabase) => opened.read((db) => db.select().from(changeLog).orderBy(changeLog.id).all())
const allGroups = (opened: OpenedDatabase) => opened.read((db) => db.select().from(changeGroups).orderBy(changeGroups.id).all())

test('Journal: ohne Angabe zur Gruppe wird nichts erfasst', () => withDb(async (opened) => {
  await stock(opened)
  assert.deepEqual(await allLog(opened), [])
  assert.deepEqual(await allGroups(opened), [])
}))

test('Journal: Einfügen, Ändern und Löschen stehen mit Vorher und Nachher in einer Gruppe', () => withDb(async (opened) => {
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, selfUsed: false })
    await db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1'))
    await db.delete(units).where(eq(units.id, 'u1'))
  }, meta('Wohnung'))
  const groups = await allGroups(opened)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].description, 'Wohnung')
  assert.deepEqual((await list(opened, 'objekt-1')).map((g) => [g.description, g.propertyIds, g.installationWide]), [['Wohnung', ['objekt-1'], false]])
  assert.ok(groups[0].schemaSteps > 60)
  const log = await allLog(opened)
  assert.deepEqual(log.map((l) => [l.tableName, l.op]), [['units', 'insert'], ['units', 'update'], ['units', 'delete']])
  assert.deepEqual(JSON.parse(log[0].rowKey), { id: 'u1' })
  assert.equal(log[0].before, null)
  assert.equal(JSON.parse(log[0].after ?? '').name, 'EG')
  assert.equal(JSON.parse(log[1].before ?? '').name, 'EG')
  assert.equal(JSON.parse(log[1].after ?? '').name, 'EG links')
  // Der Vorher-Stand ist vollständig: jede Spalte der Tabelle, dazu die `rowid` (Schritt 4, Reihenfolge beim Wiedereinfügen).
  assert.deepEqual(Object.keys(JSON.parse(log[2].before ?? '')).sort(),
    ['$rowid', 'address', 'area_m2', 'floor', 'id', 'kind', 'mea', 'name', 'notes', 'parent_unit_id', 'participates', 'property_id', 'rooms', 'self_persons', 'self_used'])
  assert.equal(log[2].after, null)
}))

test('Journal: Ein Update ohne Änderung ergibt keine Zeile, eine leere Gruppe fällt weg', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1')), meta())
  assert.deepEqual(await allLog(opened), [])
  assert.deepEqual(await allGroups(opened), [])
}))

test('Journal: Löschen einer Wohnung erfasst die Kaskade (Mietverhältnis, Zähler, Ablesung, Zahlung)', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.delete(units).where(eq(units.id, 'u1')), meta('Wohnung gelöscht'))
  const log = await allLog(opened)
  const deleted = log.filter((l) => l.op === 'delete').map((l) => l.tableName).sort()
  assert.deepEqual(deleted, ['meters', 'payments', 'readings', 'tenancies', 'units'])
  assert.equal(JSON.parse(log.find((l) => l.tableName === 'tenancies')?.before ?? '{}').tenant_name, 'Müller')
  // Das Objekt ergibt sich auch für die mitgelöschten Zeilen, über die eben gelöschte Wohnung.
  const [group] = await list(opened, null)
  assert.deepEqual(group.propertyIds, ['objekt-1'])
}))

test('Journal: Eine zurückgerollte Transaktion hinterlässt weder Zeilen noch Gruppe', () => withDb(async (opened) => {
  await stock(opened)
  await assert.rejects(opened.write((db) => db.transaction(async (tx) => {
    await tx.update(units).set({ name: 'X' }).where(eq(units.id, 'u1'))
    throw new Error('Abbruch')
  }), meta()))
  assert.deepEqual(await allLog(opened), [])
  assert.deepEqual(await allGroups(opened), [])
}))

test('Journal: Zwei Schreibvorgänge derselben Anfrage bilden eine Gruppe, eine andere Anfrage eine neue', () => withDb(async (opened) => {
  await stock(opened)
  const request = {}
  await opened.write((db) => db.update(units).set({ name: 'A' }).where(eq(units.id, 'u1')), meta('eins', request))
  await opened.write((db) => db.update(units).set({ name: 'B' }).where(eq(units.id, 'u1')), meta('eins', request))
  await opened.write((db) => db.update(units).set({ name: 'C' }).where(eq(units.id, 'u1')), meta('zwei'))
  const groups = await allGroups(opened)
  assert.deepEqual(groups.map((g) => g.description), ['eins', 'zwei'])
  const log = await allLog(opened)
  assert.deepEqual(log.map((l) => l.groupId), [groups[0].id, groups[0].id, groups[1].id])
}))

test('Journal: Einstellungen sind installationsweit, mehrere Objekte ebenso', () => withDb(async (opened) => {
  await opened.write(async (db) => {
    await db.insert(properties).values({ id: 'objekt-2', name: 'Zweites', kind: 'mfh', address: '' })
  }, meta('Objekt'))
  await opened.write((db) => db.run(sql`INSERT INTO letter_texts (block, text) VALUES ('subject', 'Betreff')`), meta('Texte'))
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'a', propertyId: 'objekt-1', name: 'A', areaM2: 1, participates: true, selfUsed: false })
    await db.insert(units).values({ id: 'b', propertyId: 'objekt-2', name: 'B', areaM2: 1, participates: true, selfUsed: false })
  }, meta('Beide'))
  const all = await list(opened, null)
  assert.deepEqual(all.map((g) => [g.description, g.propertyIds, g.installationWide]),
    [['Beide', ['objekt-1', 'objekt-2'], false], ['Texte', [], true], ['Objekt', ['objekt-2'], false]])
  // Eine Gruppe über zwei Objekte steht bei beiden (K6), die Texte bei allen.
  assert.deepEqual((await list(opened, 'objekt-1')).map((g) => g.description), ['Beide', 'Texte'])
  assert.deepEqual((await list(opened, 'objekt-2')).map((g) => g.description), ['Beide', 'Texte', 'Objekt'])
  const page = await list(opened, null, all[0].id, 1)
  assert.deepEqual(page.map((g) => g.description), ['Texte'])
}))

test('Journal: Der eingefrorene Stand einer Abrechnung steht nur als Vermerk', () => withDb(async (opened) => {
  const frozen = { statements: Array.from({ length: 50 }, (_, i) => ({ i, text: 'x'.repeat(100) })) }
  await opened.write((db) => db.insert(closedSettlements).values({
    id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2024), closedAt: '2025-01-10T00:00:00.000Z', settlement: frozen,
  }), meta())
  const [row] = await allLog(opened)
  const after = JSON.parse(row.after ?? '{}')
  assert.equal(after.settlement.$omitted, 1)
  assert.equal(after.settlement.length, JSON.stringify(frozen).length)
  assert.equal(after.period, '2024-01')
  assert.ok((row.after ?? '').length < 400)
}))

test('Journal: Der Verlauf fasst unverändert neu eingefügte Zeilen zusammen', () => {
  const base = { groupId: 1, tableName: 'person_history', rowKey: '{"tenancy_id":"t1","from":"2024-01-01"}' }
  const same = '{"tenancy_id":"t1","from":"2024-01-01","persons":2}'
  const views = collapse([
    { id: 1, ...base, op: 'delete', before: same, after: null },
    { id: 2, ...base, op: 'insert', before: null, after: same },
    { id: 3, ...base, rowKey: '{"tenancy_id":"t1","from":"2024-07-01"}', op: 'delete', before: '{"persons":3}', after: null },
    { id: 4, ...base, rowKey: '{"tenancy_id":"t1","from":"2024-07-01"}', op: 'insert', before: null, after: '{"persons":4}' },
  ])
  assert.equal(views.length, 1)
  assert.equal(views[0].op, 'update')
  assert.deepEqual(views[0].changed, ['persons'])
})

// Nachprüfung von PR #430, K1: `collapse` suchte zu jeder Löschung das passende Einfügen mit findIndex, also
// quadratisch. Eine Wohnung mit vielen Ablesungen ergibt viele Löschungen in einer Gruppe.
test('Journal: collapse bleibt bei 20.000 Löschungen linear', () => {
  const rows: (typeof changeLog.$inferSelect)[] = Array.from({ length: 20_000 }, (_, i) => ({
    id: i + 1, groupId: 1, tableName: 'readings', rowKey: `{"id":"r${i}"}`, op: 'delete', before: `{"id":"r${i}","value":${i}}`, after: null,
  }))
  // Am Ende ein Einfügen zur ersten Löschung, damit die Suche über alle laufen muss.
  rows.push({ id: 20_001, groupId: 1, tableName: 'readings', rowKey: '{"id":"r0"}', op: 'insert', before: null, after: '{"id":"r0","value":1}' })
  const start = performance.now()
  const views = collapse(rows)
  const ms = performance.now() - start
  assert.equal(views.length, 20_000)
  assert.equal(views[0].op, 'update')
  assert.ok(ms < 2000, `${Math.round(ms)} ms`)
})

test('Journal: Einzelheiten einer Gruppe mit Überschrift aus der betroffenen Zeile', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.delete(units).where(eq(units.id, 'u1')), { ...meta('Wohnung gelöscht'), subjectTable: 'units' })
  const [listed] = await list(opened, 'objekt-1', null, 10)
  assert.equal(listed.title, 'Wohnung gelöscht: EG links')
  assert.equal(listed.rows, 5)
  const shown = await detail(opened, listed.id)
  assert.equal(shown?.changes.length, 5)
  // Verweise tragen den Namen der Zeile, auch wenn sie mitgelöscht ist (K4)
  const tenancy = shown?.changes.find((c) => c.table === 'tenancies')
  assert.equal(tenancy?.refs['unit_id=u1'], 'EG links')
  const reading = shown?.changes.find((c) => c.table === 'readings')
  assert.equal(reading?.refs['meter_id=m1'], 'Wasser EG')
  assert.equal(await detail(opened, 999999), null)
}))

// ---------- Befunde der Durchsicht von PR #430 ----------

const sequenceOf = async (opened: OpenedDatabase): Promise<number> =>
  Number((await rawRows(opened, "SELECT coalesce((SELECT seq FROM sqlite_sequence WHERE name = 'change_groups'), 0)"))[0][0])

test('Durchsicht S2: Ein Schreibvorgang ohne Änderung legt keine Gruppe an, auch nicht kurz', () => withDb(async (opened) => {
  await stock(opened)
  const before = await sequenceOf(opened)
  await opened.write((db) => db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1')), meta())
  await assert.rejects(opened.write((db) => db.transaction(async (tx) => {
    await tx.update(units).set({ name: 'X' }).where(eq(units.id, 'u1'))
    throw new Error('Abbruch')
  }), meta()))
  assert.equal(await sequenceOf(opened), before)
  // Und eine echte Änderung bekommt die nächste Kennung.
  await opened.write((db) => db.update(units).set({ name: 'Y' }).where(eq(units.id, 'u1')), meta('echt'))
  assert.deepEqual((await allGroups(opened)).map((g) => [g.id, g.description]), [[before + 1, 'echt']])
}))

// Gefunden im Smoke-Test nach der Umstellung von S2: Im Rumpf eines Triggers gilt die Konfliktregel des äußeren
// Befehls. Ein Upsert machte aus dem Anlegen der Gruppe ein ABORT, ein REPLACE hätte sie samt Zeilen ersetzt.
test('Durchsicht S2: Upsert und REPLACE in einer Gruppe erfassen alles, die Gruppe bleibt eine', () => withDb(async (opened) => {
  const row = { file: 'a.pdf', originalName: 'a.pdf', mimeType: 'application/pdf', size: 1, sha256: 'x', uploadedAt: '2025-01-01T00:00:00.000Z', propertyId: null, year: null, invoiceDate: null, kind: 'receipt' as const }
  const request = {}
  await opened.write((db) => db.insert(uploads).values(row).onConflictDoUpdate({ target: uploads.file, set: { ...row } }), meta('eins', request))
  await opened.write((db) => db.insert(uploads).values({ ...row, sha256: 'y' }).onConflictDoUpdate({ target: uploads.file, set: { sha256: 'y' } }), meta('eins', request))
  await opened.write((db) => db.run(sql`INSERT OR REPLACE INTO letter_texts (block, text) VALUES ('subject', 'A')`), meta('eins', request))
  await opened.write((db) => db.run(sql`INSERT OR REPLACE INTO letter_texts (block, text) VALUES ('subject', 'B')`), meta('eins', request))
  const groups = await allGroups(opened)
  assert.equal(groups.length, 1)
  assert.deepEqual((await allLog(opened)).map((l) => [l.tableName, l.op]),
    [['uploads', 'insert'], ['uploads', 'update'], ['letter_texts', 'insert'], ['letter_texts', 'delete'], ['letter_texts', 'insert']])
}))

test('Durchsicht S4: Löschen und gleich wieder Einfügen ohne Unterschied ergibt keine Gruppe', () => withDb(async (opened) => {
  await opened.write((db) => db.run(sql`INSERT INTO letter_texts (block, text) VALUES ('subject', 'Betreff')`))
  await opened.write(async (db) => {
    await db.run(sql`DELETE FROM letter_texts`)
    await db.run(sql`INSERT INTO letter_texts (block, text) VALUES ('subject', 'Betreff')`)
  }, meta('Texte'))
  assert.deepEqual(await allGroups(opened), [])
  assert.deepEqual(await allLog(opened), [])
  // Mit Unterschied bleibt sie.
  await opened.write(async (db) => {
    await db.run(sql`DELETE FROM letter_texts`)
    await db.run(sql`INSERT INTO letter_texts (block, text) VALUES ('subject', 'Neu')`)
  }, meta('Texte'))
  assert.deepEqual((await list(opened, null)).map((g) => [g.description, g.rows]), [['Texte', 1]])
}))

test('Durchsicht S5: Ein BLOB bricht die Erfassung nicht ab, er steht hexadezimal da', async () => {
  const dir = tmp()
  try {
    ;(await openFreshDatabase(dir)).close()
    const c = await connect(databaseFile(dir))
    c.exec('CREATE TABLE "blob_probe" ("id" blob PRIMARY KEY NOT NULL, "data" blob)')
    c.close()
    const opened = await openDatabase({ dataDir: dir })
    try {
      await opened.write((db) => db.run(sql`INSERT INTO blob_probe (id, data) VALUES (${Buffer.from([1, 2])}, ${Buffer.from([255, 0])})`), meta())
      const [row] = await allLog(opened)
      assert.deepEqual(JSON.parse(row.rowKey), { id: { $blob: '0102' } })
      assert.deepEqual(JSON.parse(row.after ?? '{}').data, { $blob: 'FF00' })
    } finally {
      opened.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Durchsicht S6: Eine Gruppe, die ein Objekt löscht oder deren Objekt fehlt, ist installationsweit', () => withDb(async (opened) => {
  await opened.write((db) => db.insert(properties).values({ id: 'objekt-2', name: 'Zweites', kind: 'mfh', address: '' }), meta('Objekt angelegt'))
  await opened.write((db) => db.insert(units).values({ id: 'b', propertyId: 'objekt-2', name: 'B', areaM2: 1, participates: true, selfUsed: false }), meta('Wohnung angelegt'))
  await opened.write((db) => db.delete(units).where(eq(units.id, 'b')), meta('Wohnung gelöscht'))
  await opened.write((db) => db.delete(properties).where(eq(properties.id, 'objekt-2')), meta('Objekt gelöscht'))
  const shown = await list(opened, 'objekt-1')
  assert.deepEqual(shown.map((g) => [g.description, g.installationWide]),
    [['Objekt gelöscht', true], ['Wohnung gelöscht', true], ['Wohnung angelegt', true], ['Objekt angelegt', true]])
}))

test('Durchsicht K6: Wechselt eine Wohnung das Objekt, steht die Gruppe bei beiden', () => withDb(async (opened) => {
  await opened.write((db) => db.insert(properties).values({ id: 'objekt-2', name: 'Zweites', kind: 'mfh', address: '' }))
  await stock(opened)
  await opened.write((db) => db.update(units).set({ propertyId: 'objekt-2' }).where(eq(units.id, 'u1')), meta('verschoben'))
  for (const property of ['objekt-1', 'objekt-2']) {
    assert.deepEqual((await list(opened, property)).map((g) => g.description), ['verschoben'], property)
  }
}))

test('Durchsicht K5: Ändert sich nur eine Staffel, nennt die Überschrift trotzdem das Mietverhältnis', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.run(sql`INSERT INTO prepayments (tenancy_id, "from", monthly_cents) VALUES ('t1', '2024-01', 15000)`),
    { ...meta('Mietverhältnis geändert'), subjectTable: 'tenancies' })
  assert.deepEqual((await list(opened, 'objekt-1')).map((g) => g.title), ['Mietverhältnis geändert: Müller'])
}))

test('Durchsicht S3: pruneJournal nimmt nur, was älter als die Frist ist', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.update(units).set({ name: 'A' }).where(eq(units.id, 'u1')), meta('alt'))
  await opened.write((db) => db.update(units).set({ name: 'B' }).where(eq(units.id, 'u1')), meta('neu'))
  await opened.write((db) => db.update(changeGroups).set({ at: '2020-01-01T00:00:00.000Z' }).where(eq(changeGroups.description, 'alt')))
  assert.equal(await opened.write((db) => pruneJournal(db, new Date())), 1)
  assert.deepEqual((await allGroups(opened)).map((g) => g.description), ['neu'])
  assert.equal((await allLog(opened)).length, 1)
  assert.equal(await opened.write((db) => pruneJournal(db, new Date())), 0)
}))

// ---------- Wächter ----------

const rawRows = (opened: OpenedDatabase, query: string) => opened.read((db) => db.all<unknown[]>(sql.raw(query)))

test('Wächter: Jede Tabelle außer dem Journal hat ihre drei Trigger mit allen Spalten', () => withDb(async (opened) => {
  const rows = (query: string) => rawRows(opened, query)
  const names = (await rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")).map((r) => String(r[0]))
  // `serial_counter` (#802), `api_sendings` (#1247) und `fetched_documents` (#1246) laufen nie zurück, auch nicht mit einem Rücksprung (NOT_JOURNALED in journal.ts).
  const expected = names.filter((n) => !['change_groups', 'change_log', '__drizzle_migrations', 'serial_counter', 'api_sendings', 'fetched_documents'].includes(n))
  assert.ok(expected.length >= 50, `nur ${expected.length} Tabellen`)
  const triggers = await rows(`SELECT name, tbl_name, sql FROM sqlite_temp_master WHERE type = 'trigger' AND name LIKE '${TRIGGER_PREFIX}%'`)
  for (const table of expected) {
    const own = triggers.filter((t) => t[1] === table)
    assert.deepEqual(own.map((t) => String(t[0])).sort(), ['delete', 'insert', 'update'].map((op) => `${TRIGGER_PREFIX}${table}_${op}`), table)
    const columns = (await rows(`PRAGMA table_info("${table}")`)).map((r) => String(r[1]))
    for (const t of own) {
      for (const column of columns) assert.ok(String(t[2]).includes(`'${column}'`), `${t[0]}: Spalte ${column} fehlt`)
    }
  }
  for (const table of Object.keys(OMITTED_COLUMNS)) assert.ok(expected.includes(table), table)
  // Nichts davon steht in der Datei: Die Trigger sind TEMP.
  assert.deepEqual(await rows("SELECT name FROM sqlite_master WHERE type = 'trigger'"), [])
}))

test('Wächter: Nach einem Neubau-Schritt (CREATE __new, kopieren, DROP, RENAME) sind die Trigger beim nächsten Öffnen wieder da', async () => {
  const dir = tmp()
  try {
    ;(await openFreshDatabase(dir)).close()
    // Ein Schritt, wie drizzle-kit ihn bei einer geänderten Bedingung schreibt, mit einer neuen Spalte.
    const c = await connect(databaseFile(dir))
    c.exec('PRAGMA foreign_keys = OFF')
    c.exec('CREATE TABLE "__new_letter_texts" ("block" text PRIMARY KEY NOT NULL, "text" text NOT NULL, "extra" text)')
    c.exec('INSERT INTO "__new_letter_texts" ("block", "text") SELECT "block", "text" FROM "letter_texts"')
    c.exec('DROP TABLE "letter_texts"')
    c.exec('ALTER TABLE "__new_letter_texts" RENAME TO "letter_texts"')
    c.close()
    const opened = await openDatabase({ dataDir: dir })
    try {
      const sqlText = await rawRows(opened, `SELECT sql FROM sqlite_temp_master WHERE name = '${TRIGGER_PREFIX}letter_texts_insert'`)
      assert.equal(sqlText.length, 1)
      assert.ok(String(sqlText[0][0]).includes("'extra'"))
    } finally {
      opened.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Journal: Die ganze Kette auf einer leeren Datei ergibt Journal und Trigger, nichts davon ist erfasst', async () => {
  const dir = tmp()
  try {
    const opened = await openDatabase({ dataDir: dir })
    try {
      assert.ok(opened.migrations > 60)
      assert.deepEqual(await allGroups(opened), [])
      assert.deepEqual(await allLog(opened), [])
      const triggers = await rawRows(opened, `SELECT count(*) FROM sqlite_temp_master WHERE type = 'trigger' AND name LIKE '${TRIGGER_PREFIX}%'`)
      assert.ok(Number(triggers[0][0]) > 150)
    } finally {
      opened.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---------- Aufbewahrung ----------

test('Integrationsdurchsicht 0.13.0: was das Aufräumen beim Öffnen löscht, steht danach nicht mehr in der Datei', async () => {
  const dir = tmp()
  const marker = 'Geheimname-Zz9Qx-Mieterin'
  try {
    const opened = await openFreshDatabase(dir)
    await opened.write((db) => db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 1, participates: true, selfUsed: false }), meta('neu'))
    await opened.write((db) => db.update(units).set({ name: marker }).where(eq(units.id, 'u1')), meta('alt'))
    await opened.write((db) => db.update(units).set({ name: 'OG' }).where(eq(units.id, 'u1')), meta('alt'))
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString()
    await opened.write((db) => db.update(changeGroups).set({ at: old }).where(eq(changeGroups.description, 'alt')))
    opened.close()
    assert.ok(fs.readFileSync(databaseFile(dir)).includes(Buffer.from(marker)), 'vorher steht der Name im Journal')
    const again = await openDatabase({ dataDir: dir })
    again.close()
    assert.equal(fs.readFileSync(databaseFile(dir)).includes(Buffer.from(marker)), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test(`Aufbewahrung: Beim Öffnen fallen Gruppen älter als ${JOURNAL_KEEP_MONTHS} Monate samt Zeilen weg`, async () => {
  const dir = tmp()
  try {
    const opened = await openFreshDatabase(dir)
    await opened.write((db) => db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 1, participates: true, selfUsed: false }), meta('neu'))
    await opened.write((db) => db.insert(units).values({ id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 1, participates: true, selfUsed: false }), meta('alt'))
    const old = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString()
    await opened.write((db) => db.update(changeGroups).set({ at: old }).where(eq(changeGroups.description, 'alt')))
    opened.close()
    const again = await openDatabase({ dataDir: dir })
    try {
      assert.deepEqual((await allGroups(again)).map((g) => g.description), ['neu'])
      assert.equal((await allLog(again)).length, 1)
    } finally {
      again.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ---------- Schritt 4: Einträge über Anfragen, Filter, Bereiche ----------

test('Schritt 4: Schreiben zwei Anfragen abwechselnd, bleibt jede ein Eintrag (gemeinsame Anfrage-Kennung)', () => withDb(async (opened) => {
  const a = { scope: {}, requestId: 'anfrage-a' }
  const b = { scope: {}, requestId: 'anfrage-b' }
  const at = (m: { scope: object, requestId: string }, description: string): JournalMeta => ({ ...meta(description, m.scope), requestId: m.requestId })
  await opened.write((db) => db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 1, participates: true, selfUsed: false }), at(a, 'Beleg ausgewertet'))
  await opened.write((db) => db.insert(units).values({ id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 1, participates: true, selfUsed: false }), at(b, 'andere'))
  await opened.write((db) => db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1')), at(a, 'Beleg ausgewertet'))
  assert.equal((await allGroups(opened)).length, 3)
  const entries = await list(opened, null)
  assert.deepEqual(entries.map((e) => [e.description, e.rows, e.id - e.firstId]), [['Beleg ausgewertet', 2, 2], ['andere', 1, 0]])
  const one = await detail(opened, entries[0].id)
  assert.deepEqual(one?.changes.map((c) => `${c.table}:${c.op}:${String(c.after?.name)}`), ['units:insert:EG', 'units:update:EG links'])
  // Die `rowid` steht im Journal, im Verlauf nicht.
  assert.ok(one?.changes.every((c) => !('$rowid' in (c.after ?? {}))))
}))

test('Schritt 4: Filter nach Bereich, Text und Zeitraum, mit Blättern', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write((db) => db.insert(units).values({ id: 'u2', propertyId: 'objekt-1', name: 'Dachgeschoss Süd', areaM2: 1, participates: true, selfUsed: false }), meta('Wohnung angelegt'))
  await opened.write((db) => db.insert(payments).values({ id: 'p2', tenancyId: 't1', date: '2024-03-01', amountCents: 1 }), meta('Zahlung angelegt'))
  const query = (q: Partial<JournalQuery>) => opened.read((db) => listJournal(db, opened.journalSchema, { propertyId: null, before: null, limit: 50, schemaSteps: opened.schemaSteps, ...q }))
  assert.deepEqual((await query({ kind: 'payments' })).map((g) => g.description), ['Zahlung angelegt'])
  assert.deepEqual((await query({ kind: 'meters' })).map((g) => g.description), [])
  assert.deepEqual((await query({ q: 'Dachgeschoss' })).map((g) => g.description), ['Wohnung angelegt'])
  assert.deepEqual((await query({ q: 'zahlung' })).map((g) => g.description), ['Zahlung angelegt'])
  // Ein Prozentzeichen ist Text, kein Platzhalter.
  assert.deepEqual(await query({ q: '%' }), [])
  const all = await query({})
  assert.equal(all.length, 2)
  assert.deepEqual(await query({ to: '2000-01-01T00:00:00.000Z' }), [])
  assert.equal((await query({ from: all[1].at })).length, 2)
  const page = await query({ kind: 'units', before: all[0].id })
  assert.deepEqual(page.map((g) => g.description), ['Wohnung angelegt'])
}))

test('Wächter: Jede erfasste Tabelle hat einen Bereich für den Filter des Verlaufs', () => withDb(async (opened) => {
  const missing = [...opened.journalSchema.keys()].filter((t) => !(t in TABLE_KINDS))
  assert.deepEqual(missing, [])
  const unknown = Object.keys(TABLE_KINDS).filter((t) => !opened.journalSchema.has(t))
  assert.deepEqual(unknown, [])
}))

// Durchsicht S5 (#490): Ein älterer Eintrag trägt den Satz von damals („Beleg in der Schnellerfassung ausgewertet“). Der
// Verlauf zeigt den neuen, ohne die gespeicherten Daten zu ändern.
test('Journal: alte Sätze zu umbenannten Seiten erscheinen im neuen Wortlaut, gespeichert bleibt der alte', () => withDb(async (opened) => {
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, selfUsed: false })
  }, { ...meta('Beleg in der Schnellerfassung ausgewertet'), route: '/api/intake' })
  await opened.write(async (db) => {
    await db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1'))
  }, { ...meta('Beleg im Posteingang geändert'), method: 'PUT', route: '/api/uploads/:file' })
  const shown = (await list(opened, null)).map((g) => [g.description, g.title.replace(/:.*$/, '')])
  assert.deepEqual(shown, [
    ['Objekt oder Jahr eines Belegs geändert', 'Objekt oder Jahr eines Belegs geändert'],
    ['Beleg mit KI ausgewertet', 'Beleg mit KI ausgewertet'],
  ])
  assert.deepEqual((await allGroups(opened)).map((g) => g.description), ['Beleg in der Schnellerfassung ausgewertet', 'Beleg im Posteingang geändert'])
}))

// Nachdurchsicht S-C: Die Suche findet ältere Einträge auch unter dem neuen Wortlaut.
test('Journal: die Suche nach dem neuen Wortlaut findet auch Einträge mit dem alten Satz', () => withDb(async (opened) => {
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, selfUsed: false })
  }, { ...meta('Beleg in der Schnellerfassung ausgewertet'), route: '/api/intake' })
  await opened.write(async (db) => {
    await db.update(units).set({ name: 'EG links' }).where(eq(units.id, 'u1'))
  }, meta('Wohnung geändert'))
  const found = await opened.read((db) => listJournal(db, opened.journalSchema, { propertyId: null, before: null, limit: 50, q: 'mit KI', schemaSteps: opened.schemaSteps }))
  assert.deepEqual(found.map((g) => g.description), ['Beleg mit KI ausgewertet'])
}))

// ---------- Titel mit Gegenstand und Zeitraum in Nutzersprache (#764) ----------

const titled = (description: string, subjectTable: string): JournalMeta => ({ ...meta(description), subjectTable })
const titlesOf = async (opened: OpenedDatabase) => (await list(opened, 'objekt-1')).map((g) => g.title)

test('Journal, Titel: eine Zahlung nennt Mieter, Betrag und Datum', () => withDb(async (opened) => {
  await opened.write(async (db) => {
    await db.insert(units).values({ id: 'u1', propertyId: 'objekt-1', name: 'EG links', areaM2: 60, participates: true, selfUsed: false })
    await db.insert(tenancies).values({ id: 't1', unitId: 'u1', tenantName: 'Anna Becker', persons: 2, start: '2024-01-01' })
  })
  await opened.write(async (db) => { await db.insert(payments).values({ id: 'p1', tenancyId: 't1', date: '2025-01-03', amountCents: 93000 }) }, titled('Zahlung angelegt', 'payments'))
  assert.deepEqual(await titlesOf(opened), ['Zahlung angelegt: Anna Becker, 930,00 €, 03.01.2025'])
  // Gelöscht: Die Angaben stehen noch im Bild der Zeile; der Mieter besteht noch.
  await opened.write(async (db) => { await db.delete(payments).where(eq(payments.id, 'p1')) }, titled('Zahlung gelöscht', 'payments'))
  assert.equal((await titlesOf(opened))[0], 'Zahlung gelöscht: Anna Becker, 930,00 €, 03.01.2025')
}))

test('Journal, Titel: eine Ablesung nennt den Zähler', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write(async (db) => { await db.update(readings).set({ value: 12 }).where(eq(readings.id, 'r1')) }, titled('Ablesung geändert', 'readings'))
  assert.deepEqual(await titlesOf(opened), ['Ablesung geändert: Wasser EG'])
}))

test('Journal, Titel: eine abgeschlossene Abrechnung nennt den Zeitraum, nie den inneren Schlüssel', () => withDb(async (opened) => {
  const close = (period: string) => opened.write(async (db) => {
    await db.insert(closedSettlements).values({ id: `c-${period}`, propertyId: 'objekt-1', period: calendarPeriod(2025), closedAt: '2026-01-10T10:00:00Z', settlement: '{}' } as never)
  }, titled('Abrechnung abgeschlossen', 'closed_settlements'))
  await close('2025-01')
  assert.deepEqual(await titlesOf(opened), ['Abrechnung abgeschlossen: 2025'])
  // Rhythmus Mai bis April: derselbe Schlüssel beschreibt ein anderes Jahr.
  await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 5 }).where(eq(properties.id, 'objekt-1')) })
  await opened.write(async (db) => { await db.update(closedSettlements).set({ period: periodKey('2025-05') }).where(eq(closedSettlements.id, 'c-2025-01')) }, titled('Versanddatum der Abrechnung gespeichert', 'closed_settlements'))
  assert.equal((await titlesOf(opened))[0], 'Versanddatum der Abrechnung gespeichert: 2025/2026')
}))

test('Journal, Suche: findet auch, was der Titel zeigt, den Namen des Mieters an einer Zahlung und den Zähler an einer Ablesung (#764)', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write(async (db) => { await db.update(payments).set({ amountCents: 51000 }).where(eq(payments.id, 'p1')) }, titled('Zahlung geändert', 'payments'))
  await opened.write(async (db) => { await db.update(readings).set({ value: 12 }).where(eq(readings.id, 'r1')) }, titled('Ablesung geändert', 'readings'))
  const found = async (q: string) => (await opened.read((db) => listJournal(db, opened.journalSchema, { propertyId: 'objekt-1', before: null, limit: 50, schemaSteps: opened.schemaSteps, q }))).map((g) => g.description)
  assert.deepEqual(await found('Müller'), ['Zahlung geändert'])
  assert.deepEqual(await found('müller'), ['Zahlung geändert'])
  assert.deepEqual(await found('Wasser EG'), ['Ablesung geändert'])
  assert.deepEqual(await found('Niemand'), [])
  // Ein gelöschter Mieter ist über sein Bild im Verlauf weiter zu finden.
  await opened.write(async (db) => { await db.delete(payments).where(eq(payments.id, 'p1')); await db.delete(tenancies).where(eq(tenancies.id, 't1')) }, titled('Mietverhältnis gelöscht', 'tenancies'))
  assert.ok((await found('Müller')).includes('Zahlung geändert'))
}))

// ---------- Der Auslöser (#1243) ----------

const rename = (name: string) => (db: Database) => db.update(units).set({ name }).where(eq(units.id, 'u1'))

test('Auslöser: Schlüssel und KI stehen mit Namen an der Gruppe, beim Menschen fehlt die Angabe', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write(rename('A'), meta('Mensch'))
  await opened.write(rename('B'), { ...meta('Schlüssel'), actor: { kind: 'key', name: 'Ablage im Büro' } })
  await opened.write(rename('C'), { ...meta('KI'), actor: { kind: 'ai', name: 'Assistent' } })
  // Danach wieder der Mensch: Der Auslöser der vorigen Gruppe bleibt nicht stehen.
  await opened.write(rename('D'), meta('wieder Mensch'))
  assert.deepEqual((await allGroups(opened)).map((g) => [g.description, g.actorKind, g.actorName]),
    [['Mensch', null, null], ['Schlüssel', 'key', 'Ablage im Büro'], ['KI', 'ai', 'Assistent'], ['wieder Mensch', null, null]])
  const entries = await list(opened, null)
  assert.deepEqual(entries.map((e) => e.actor), [undefined, { kind: 'ai', name: 'Assistent' }, { kind: 'key', name: 'Ablage im Büro' }, undefined])
  assert.ok(!('actor' in entries[0]), 'beim Menschen fehlt das Feld ganz')
  assert.deepEqual((await detail(opened, entries[1].id))?.actor, { kind: 'ai', name: 'Assistent' })
  assert.ok(!('actor' in (await detail(opened, entries[0].id) ?? assert.fail('Eintrag fehlt'))))
}))

test('Auslöser: Mehrere Gruppen einer Anfrage sind ein Eintrag mit ihrem Auslöser', () => withDb(async (opened) => {
  await stock(opened)
  const ai: JournalMeta = { ...meta('KI'), actor: { kind: 'ai', name: 'Assistent' } }
  await opened.write(rename('A'), ai)
  await opened.write(rename('B'), meta('Mensch dazwischen'))
  await opened.write(rename('C'), ai)
  assert.equal((await allGroups(opened)).length, 3)
  assert.deepEqual((await list(opened, null)).map((e) => [e.description, e.actor?.name]), [['KI', 'Assistent'], ['Mensch dazwischen', undefined]])
}))

test('Auslöser: Ein Rücksprung trägt seinen eigenen, der zurückgenommene Eintrag behält seinen', async () => {
  const dir = tmp()
  const opened = await openFreshDatabase(dir)
  try {
    await stock(opened)
    const revertMeta = (actor?: JournalActor): JournalMeta => ({ ...meta('Rücksprung'), route: REVERT_ROUTE, ...(actor ? { actor } : {}) })
    const undo = async (id: number, actor?: JournalActor): Promise<void> => {
      const preview = await opened.write((db) => previewRevert(db, opened.journalSchema, id, 'including', opened.schemaSteps, dir))
      assert.deepEqual(preview?.refusals, [])
      await opened.write((db) => applyRevert(db, opened.journalSchema, id, 'including', preview?.token, opened.schemaSteps, dir), revertMeta(actor))
    }
    await opened.write(rename('A'), { ...meta('KI'), actor: { kind: 'ai', name: 'Assistent' } })
    const [first] = await list(opened, null)
    await undo(first.id)
    const [second] = await list(opened, null)
    await undo(second.id, { kind: 'key', name: 'Skript' })
    assert.deepEqual((await list(opened, null)).map((e) => [e.description, e.actor]), [
      ['Rückgängig: Rückgängig: KI', { kind: 'key', name: 'Skript' }],
      ['Rückgängig: KI', undefined],
      ['KI', { kind: 'ai', name: 'Assistent' }],
    ])
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Auslöser: Ein Rücksprung ohne geänderte Zeile und eine Schranke tragen ihn auch', () => withDb(async (opened) => {
  await opened.write((db) => db.run(sql.raw(INSERT_CURRENT_GROUP)), { ...meta('leer'), route: REVERT_ROUTE, actor: { kind: 'key', name: 'Skript' } })
  await opened.write((db) => addBarrier(db, 'restore', opened.schemaSteps, new Date(), undefined, { kind: 'key', name: 'Sicherung' }))
  await opened.write((db) => addBarrier(db, 'restore', opened.schemaSteps, new Date()))
  assert.deepEqual((await list(opened, null)).map((e) => e.actor?.name), [undefined, 'Sicherung', 'Skript'])
}))

test('Auslöser: Eine unbekannte Art gilt nicht als Mensch, sondern als anderes Programm mit seinem Namen', () => withDb(async (opened) => {
  await stock(opened)
  await opened.write(rename('A'), { ...meta('fremd'), actor: { kind: 'key', name: 'Neues' } })
  await opened.write((db) => db.run(sql`UPDATE change_groups SET actor_kind = 'plugin'`))
  const [entry] = await list(opened, null)
  assert.deepEqual(entry.actor, { kind: 'key', name: 'Neues' })
  assert.deepEqual((await detail(opened, entry.id))?.actor, { kind: 'key', name: 'Neues' })
}))

test('Auslöser: Einträge aus einer älteren Datei gelten nach der Migration als in Mietfuchs entstanden', async () => {
  const dir = tmp()
  try {
    const connection = await connect(databaseFile(dir))
    const migrations = await loadMigrations()
    const step = migrations.findIndex((m) => m.tag === '0183_journal_ausloeser')
    assert.ok(step > 0, 'Schritt fehlt')
    applyMigrations(connection, migrations.slice(0, step))
    connection.exec(`INSERT INTO change_groups (id, at, method, route, description, schema_steps, barrier) VALUES (1, '${new Date().toISOString()}', 'POST', '', 'Backup eingespielt', ${step}, 'restore')`)
    connection.close()
    const opened = await openDatabase({ dataDir: dir })
    try {
      const entries = await list(opened, null)
      assert.deepEqual(entries.map((e) => [e.description, 'actor' in e]), [['Backup eingespielt', false]])
    } finally {
      opened.close()
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
