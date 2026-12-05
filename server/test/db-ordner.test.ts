// Eigene Ordner in der Datenbank (#802, db/folders.ts): `reconcileFolders` läuft nach jedem Schreibvorgang und darf
// deshalb nicht mit dem Bestand wachsen (Durchsicht Daten D4), und Ändern wie Löschen eines Ordners geschehen ganz oder
// gar nicht (D5).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import type { Executor } from '../src/db/client.ts'
import { reconcileFolders, removeFolder, updateFolder } from '../src/db/folders.ts'
import { properties } from '../src/db/schema.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

// Scheitert beim `n`-ten Aufruf von `update`, auch innerhalb einer Transaktion.
function failingAt(db: Executor, n: number): Executor {
  let updates = 0
  const wrap = (target: Executor): Executor => new Proxy(target, {
    get(t, key, receiver) {
      const value = Reflect.get(t, key, receiver) as unknown
      if (typeof value !== 'function') return value
      if (key === 'transaction') return (cb: (tx: Executor) => Promise<unknown>) => (value as (c: (tx: Executor) => Promise<unknown>) => unknown).call(t, (tx: Executor) => cb(wrap(tx)))
      return (...args: unknown[]) => {
        if (key === 'update' && ++updates === n) throw new Error('Für den Test gescheitert')
        return (value as (...a: unknown[]) => unknown).apply(t, args)
      }
    },
  })
  return wrap(db)
}

// Zählt die Abfragen, die über den Executor gehen (je Aufruf von select, insert, update, delete, run, all, get).
function counting(db: Executor): { db: Executor, count: () => number } {
  let n = 0
  const counted = new Set(['select', 'selectDistinct', 'insert', 'update', 'delete', 'run', 'all', 'get', 'values'])
  const proxy = new Proxy(db, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver) as unknown
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        if (counted.has(String(key))) n++
        return (value as (...a: unknown[]) => unknown).apply(target, args)
      }
    },
  })
  return { db: proxy, count: () => n }
}

test('Ordner: der Abgleich nach jedem Schreibvorgang braucht eine feste Zahl Abfragen, auch mit 300 Belegen in Ordnern', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ordner-'))
  const opened = await openFreshDatabase(dir)
  try {
    const property = await opened.read(async (db) => (await db.select().from(properties))[0]?.id ?? assert.fail('kein Objekt'))
    await opened.write(async (db) => {
      for (let f = 0; f < 30; f++) {
        await db.run(sql`INSERT INTO document_folders (id, parent_folder_id, property_id, name, created_at) VALUES (${`f${f}`}, ${f === 0 ? null : `f${f - 1}`}, ${property}, ${`Ordner ${f}`}, '2025-01-01')`)
      }
      for (let i = 0; i < 300; i++) {
        await db.run(sql`INSERT INTO uploads (file, original_name, mime_type, size_bytes, sha256, uploaded_at, kind, folder_id)
          VALUES (${`b${i}.pdf`}, 'b.pdf', 'application/pdf', 1, 'x', '2025-01-01T00:00:00.000Z', 'receipt', ${`f${i % 30}`})`)
        await db.run(sql`INSERT INTO cost_items (id, period, category, description, amount_cents, key, property_id, invoice_file, participants_limited)
          VALUES (${`c${i}`}, '2025-01', 'Grundsteuer', 'Grundsteuer', 100, 'area', ${property}, ${`b${i}.pdf`}, 0)`)
      }
    })
    const counter = await opened.write(async (db) => {
      const c = counting(db)
      await reconcileFolders(c.db)
      return c
    })
    assert.ok(counter.count() <= 12, `${counter.count()} Abfragen`)
    // Nichts ist verrutscht: Jeder Beleg liegt weiter in seinem Ordner.
    const placed = await opened.read((db) => db.all<[number]>(sql`SELECT count(*) FROM uploads WHERE folder_id IS NOT NULL`))
    assert.equal(Number(placed[0]?.[0]), 300)
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Ordner: Verschieben und Löschen geschehen ganz oder gar nicht', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-ordner-'))
  const opened = await openFreshDatabase(dir)
  try {
    const property = await opened.read(async (db) => (await db.select().from(properties))[0]?.id ?? assert.fail('kein Objekt'))
    await opened.write(async (db) => {
      await db.run(sql`INSERT INTO properties (id, name, kind, address) VALUES ('p2', 'Zweites Haus', 'mfh', '')`)
      await db.run(sql`INSERT INTO document_folders (id, parent_folder_id, property_id, name, created_at) VALUES ('a', NULL, ${property}, 'A', '2025-01-01')`)
      await db.run(sql`INSERT INTO document_folders (id, parent_folder_id, property_id, name, created_at) VALUES ('c', 'a', ${property}, 'C', '2025-01-01')`)
    })
    const rows = () => opened.read((db) => db.all<[string, string | null, string | null]>(sql`SELECT id, parent_folder_id, property_id FROM document_folders ORDER BY id`))
    const before = await rows()
    await assert.rejects(opened.write((db) => updateFolder(failingAt(db, 2), 'a', { parentFolderId: null, anchor: { propertyId: 'p2' } }, true)), /Für den Test/)
    assert.deepEqual(await rows(), before, 'Verschieben halb ausgeführt')
    await assert.rejects(opened.write((db) => removeFolder(failingAt(db, 2), 'a')), /Für den Test/)
    assert.deepEqual(await rows(), before, 'Löschen halb ausgeführt')
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
