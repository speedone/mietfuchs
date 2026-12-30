// Der Bestand bleibt zwischen zwei Lesevorgängen liegen, solange niemand schreibt (#651).
//
// `readStock` liest alle Tabellen der Installation; bei einem großen Bestand (perf-stock.mjs, Stufe m)
// sind das rund 190 ms je Anfrage, und eine Seite stellt mehrere. Weil alle Zugriffe durch eine
// Schlange laufen, ist „seit dem letzten Lesen wurde nicht geschrieben“ eine sichere Auskunft:
// Die Datenbank zählt eigene Schreibvorgänge, und `PRAGMA data_version` meldet die einer zweiten
// Verbindung (Tests mit `besideServer`).
//
// Geprüft wird, was schiefgehen kann, wenn ein Zwischenspeicher veraltet: ein Schreibvorgang, der
// danach nicht sichtbar wäre, ein Lesen im Schreibvorgang, das den eigenen Stand nicht sähe, ein
// zurückgerollter Vorgang, eine zweite Verbindung, und ein Aufrufer, der den geteilten Bestand
// verändert und damit allen folgenden Anfragen etwas Falsches unterschöbe.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import type { Database } from '../src/db/client.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { readStock, tablesIn } from '../src/db/read.ts'
import { ROW_LOG_KEEP } from '../src/db/stockCache.ts'
import { dryRun } from '../src/db/dryRun.ts'
import { createEntity, insertEntityIn } from '../src/db/repository.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { besideServer } from '../testing/api.ts'
import { makeDice } from '../../shared/testing/random.ts'

async function withDatabase(work: (opened: OpenedDatabase, dataDir: string) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-zwischenspeicher-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened, dataDir)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const unitBody = (name: string) => ({ propertyId: 'objekt-1', name, areaM2: 80, participates: true })
const unitNames = (stock: { units: { name: string }[] }): string[] => stock.units.map((u) => u.name)

test('Zwischenspeicher: zwei Lesevorgänge ohne Schreiben teilen denselben Bestand', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const first = await opened.read((db) => readStock(db))
    const second = await opened.read((db) => readStock(db))
    assert.equal(second, first, 'derselbe Bestand, nicht ein zweites Mal gelesen')
    assert.deepEqual(unitNames(second), ['EG'])
  })
})

test('Zwischenspeicher: nach einem Schreibvorgang wird neu gelesen', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const before = await opened.read((db) => readStock(db))
    await opened.write((db) => createEntity(db, 'units', 'u2', unitBody('OG')))
    const after = await opened.read((db) => readStock(db))
    assert.notEqual(after, before)
    assert.deepEqual(unitNames(after), ['EG', 'OG'])
  })
})

test('Zwischenspeicher: ein Lesen im Schreibvorgang sieht dessen eigene Änderung', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    await opened.read((db) => readStock(db))
    const inside = await opened.write(async (db) => {
      await createEntity(db, 'units', 'u2', unitBody('OG'))
      return unitNames(await readStock(db))
    })
    assert.deepEqual(inside, ['EG', 'OG'])
    // Ein Lesen in einem Schreibvorgang darf auch nicht als Stand nach dem Vorgang liegen bleiben.
    const midway = await opened.write(async (db) => {
      const seen = await readStock(db)
      await createEntity(db, 'units', 'u3', unitBody('DG'))
      return seen
    })
    assert.deepEqual(unitNames(midway), ['EG', 'OG'])
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG', 'OG', 'DG'])
  })
})

test('Zwischenspeicher: ein gescheiterter Schreibvorgang hinterlässt keinen veralteten Stand', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    await opened.read((db) => readStock(db))
    await assert.rejects(opened.write((db) => db.transaction(async (tx) => {
      await insertEntityIn(tx, 'units', 'u2', unitBody('OG'))
      throw new Error('abgebrochen')
    })))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG'])
    // Ohne Transaktion bleibt, was vor dem Fehler geschrieben war; auch das muss zu sehen sein.
    await assert.rejects(opened.write(async (db) => {
      await createEntity(db, 'units', 'u3', unitBody('DG'))
      throw new Error('abgebrochen')
    }))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG', 'DG'])
  })
})

test('Zwischenspeicher: eine Änderung über eine zweite Verbindung wird gesehen', async () => {
  await withDatabase(async (opened, dataDir) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG'])
    const beside = await besideServer(dataDir)
    try {
      beside.exec("UPDATE units SET name = 'Erdgeschoss' WHERE id = 'u1'")
    } finally {
      beside.close()
    }
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['Erdgeschoss'])
  })
})

test('Zwischenspeicher: der geteilte Bestand lässt sich nicht verändern', async () => {
  // Ein Aufrufer, der sortiert, anhängt oder ein Feld setzt, veränderte sonst den Bestand aller
  // folgenden Anfragen, und das fiele erst an einer falschen Zahl auf.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const stock = await opened.read((db) => readStock(db))
    const unit = stock.units[0]
    if (!unit) return assert.fail('die Wohnung fehlt')
    assert.throws(() => { stock.units.push(unit) }, TypeError)
    assert.throws(() => { unit.name = 'anders' }, TypeError)
    assert.throws(() => { stock.settings.houseName = 'anders' }, TypeError)
  })
})

test('Zwischenspeicher: auch ein Schreiben an der Schlange vorbei wird gesehen', async () => {
  // Geschrieben wird nur über `write` (server/src/db/CLAUDE.md, „Die Schlange“). Hielte sich eine künftige Stelle
  // nicht daran, darf daraus kein veralteter Bestand werden: `data_version` sieht eigene Änderungen nicht, deshalb
  // gehört `total_changes()` zur Marke.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG'])
    await opened.read((db) => createEntity(db, 'units', 'u2', unitBody('OG')))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG', 'OG'])
  })
})

test('Zwischenspeicher: ein zurückgerollter Probelauf hinterlässt seinen Stand nicht', async () => {
  // Der Probelauf (db/dryRun.ts) schreibt in einer Transaktion, liest mit `readStock` auf der Verbindung selbst und
  // rollt zurück. Die Routen tun das in `write`; die Tests auch in `read`. Gemerkt werden darf in der Transaktion
  // nichts: `total_changes()` zählt beim Zurückrollen nicht zurück, die Marke danach glich der darin.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG'])
    const seen = await opened.read((db) => dryRun(db, (tx) => insertEntityIn(tx, 'units', 'u2', unitBody('OG')), unitNames))
    assert.deepEqual(seen, ['EG', 'OG'], 'der Probelauf sieht seine Änderung')
    assert.deepEqual(unitNames(await opened.read((db) => readStock(db))), ['EG'], 'danach gilt wieder der gespeicherte Stand')
  })
})

// ---------- Nach dem Schreiben nur neu lesen, was sich geändert hat (#651) ----------
//
// Nach einem Schreibvorgang las `readStock` bisher alle Tabellen der Installation neu, bei 50 Objekten jede Ablesung
// und jede abgeschlossene Abrechnung, obwohl eine neue Ablesung nur eine Tabelle berührt. Jetzt zählt die Verbindung
// je Tabelle die geänderten Zeilen (TEMP-Trigger), und eine Sammlung des Bestands wird nur neu gelesen, wenn eine der
// Tabellen, aus denen sie gelesen wurde, sich geändert hat. Maßstab bleibt: Der gemerkte Bestand gleicht in jedem Fall
// dem frisch gelesenen.

// Frisch gelesen, am Zwischenspeicher vorbei: In einer Transaktion gibt es keine Marke.
const freshStock = (opened: OpenedDatabase) => opened.read((db) => db.transaction((tx) => readStock(tx)))

test('Zwischenspeicher: nach einem Schreiben wird nur die berührte Sammlung neu gelesen', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const before = await opened.read((db) => readStock(db))
    await opened.write((db) => createEntity(db, 'units', 'u2', unitBody('OG')))
    const after = await opened.read((db) => readStock(db))
    assert.notEqual(after, before)
    assert.deepEqual(unitNames(after), ['EG', 'OG'])
    assert.equal(after.readings, before.readings, 'die Ablesungen nicht neu gelesen')
    assert.equal(after.costItems, before.costItems, 'die Kostenpositionen nicht neu gelesen')
    assert.equal(after.settings, before.settings, 'die Einstellungen nicht neu gelesen')
    assert.notEqual(after.units, before.units)
    assert.deepEqual(after, await freshStock(opened))
  })
})

test('Zwischenspeicher: ein Schreibvorgang ohne Änderung behält denselben Bestand', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const before = await opened.read((db) => readStock(db))
    await opened.write(async () => undefined)
    assert.equal(await opened.read((db) => readStock(db)), before)
  })
})

test('Zwischenspeicher: eine Löschung, die über einen Fremdschlüssel weiterläuft, erreicht auch die andere Sammlung', async () => {
  // Löschen einer Wohnung nimmt ihre Anteile an Kostenpositionen mit (ON DELETE CASCADE auf cost_item_shares). Die
  // Wohnungen und die Kostenpositionen sind zwei Sammlungen; die zweite muss trotzdem neu gelesen werden.
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', unitBody('EG'))
      await createEntity(db, 'units', 'u2', unitBody('OG'))
      await createEntity(db, 'costItems', 'k1', { propertyId: 'objekt-1', period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 30000, key: 'area' })
      await db.run(sql`INSERT INTO cost_item_shares (cost_item_id, unit_id, percent) VALUES ('k1', 'u1', 40), ('k1', 'u2', 60)`)
    })
    const before = await opened.read((db) => readStock(db))
    const shareCount = (stock: typeof before) => JSON.stringify(stock.costItems).split('"u2"').length - 1
    assert.ok(shareCount(before) > 0, 'der Anteil von u2 steht in der Position')
    await opened.write((db) => db.run(sql`DELETE FROM units WHERE id = 'u2'`))
    const after = await opened.read((db) => readStock(db))
    assert.equal(shareCount(after), 0, 'der Anteil ist mit der Wohnung gegangen')
    assert.deepEqual(after, await freshStock(opened))
  })
})

test('Zwischenspeicher: ein zurückgerollter Vorgang lässt die Sammlungen gelten', async () => {
  // Rollt ein Vorgang zurück, rollen die Zähler der Tabellen mit (TEMP-Tabelle in derselben Transaktion); der
  // gemerkte Bestand bleibt richtig und wird nicht verworfen.
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const before = await opened.read((db) => readStock(db))
    await assert.rejects(opened.write((db) => db.transaction(async (tx) => {
      await insertEntityIn(tx, 'units', 'u2', unitBody('OG'))
      throw new Error('abgebrochen')
    })))
    const after = await opened.read((db) => readStock(db))
    assert.equal(after.units, before.units)
    assert.deepEqual(after, await freshStock(opened))
  })
})

test('Zwischenspeicher: viele Schreibvorgänge über alle Sammlungen, der Bestand gleicht immer dem frisch gelesenen', async () => {
  await withDatabase(async (opened) => {
    const steps: ((db: Database) => Promise<unknown>)[] = [
      (db) => createEntity(db, 'units', 'u1', unitBody('EG')),
      (db) => createEntity(db, 'units', 'u2', unitBody('OG')),
      (db) => createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Anna Muster', start: '2024-01-01', end: null, persons: 2, prepaymentMonthlyCents: 20000 }),
      (db) => createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', unitId: 'u1', type: 'kaltwasser', label: 'KW 1' }),
      (db) => createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-01-01', value: 10 }),
      (db) => createEntity(db, 'readings', 'r2', { meterId: 'm1', date: '2024-12-31', value: 50 }),
      (db) => createEntity(db, 'costItems', 'k1', { propertyId: 'objekt-1', period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 30000, key: 'area' }),
      (db) => createEntity(db, 'payments', 'p1', { tenancyId: 't1', date: '2024-02-01', amountCents: 20000 }),
      (db) => db.run(sql`UPDATE readings SET value = 55 WHERE id = 'r2'`),
      (db) => db.run(sql`UPDATE properties SET name = 'Haus Nord' WHERE id = 'objekt-1'`),
      (db) => db.run(sql`DELETE FROM payments WHERE id = 'p1'`),
    ]
    for (const step of steps) {
      await opened.read((db) => readStock(db))
      await opened.write(step)
      assert.deepEqual(await opened.read((db) => readStock(db)), await freshStock(opened))
    }
  })
})

test('Zwischenspeicher: nach einer zweiten Verbindung oder einem geänderten Aufbau wird alles neu gelesen', async () => {
  // Die Zählung je Tabelle sieht nur, was diese Verbindung schreibt, und nur auf Tabellen, die beim Öffnen ihre Trigger
  // bekommen haben. Eine fremde Änderung oder eine neu gebaute Tabelle lässt deshalb keine Sammlung stehen.
  await withDatabase(async (opened, dataDir) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    const first = await opened.read((db) => readStock(db))
    const beside = await besideServer(dataDir)
    try {
      beside.exec("UPDATE units SET name = 'Erdgeschoss' WHERE id = 'u1'")
    } finally {
      beside.close()
    }
    const second = await opened.read((db) => readStock(db))
    assert.notEqual(second.readings, first.readings, 'nach fremdem Schreiben auch die Ablesungen neu gelesen')
    assert.deepEqual(unitNames(second), ['Erdgeschoss'])
    await opened.write((db) => db.run(sql`CREATE TABLE probe_aufbau (id TEXT)`))
    const third = await opened.read((db) => readStock(db))
    assert.notEqual(third.readings, second.readings, 'nach geändertem Aufbau alles neu gelesen')
    await opened.write((db) => createEntity(db, 'units', 'u2', unitBody('OG')))
    const fourth = await opened.read((db) => readStock(db))
    assert.notEqual(fourth.readings, third.readings, 'und auch danach, denn die Zählung gilt nicht mehr sicher')
    assert.deepEqual(fourth, await freshStock(opened))
  })
})

test('Zwischenspeicher: liest eine Sammlung an den gezählten Tabellen vorbei, wird sie nie übernommen', () => {
  // Durchsicht: Nur Tabellen von `main` haben eine Zählung. Fragt ein Leser zusätzlich eine TEMP-Tabelle, eine
  // Pragma-Funktion oder `sqlite_master`, ließe sich eine Änderung dort nicht erkennen.
  const counts = new Map<string, number | null>([['units', 0], ['readings', 0]])
  assert.deepEqual(tablesIn(['select "id" from "units"'], counts), ['units'])
  for (const extra of ['select * from temp.probe', 'select * from pragma_table_info(\'units\')', 'select name from sqlite_master', 'select * from sqlite_temp_master']) {
    assert.ok(!tablesIn(['select "id" from "units"', extra], counts).every((t) => counts.has(t)), extra)
  }
})

test('Zwischenspeicher: der übernommene Bestand hat die Felder in derselben Reihenfolge wie ein frisch gelesener', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => createEntity(db, 'units', 'u1', unitBody('EG')))
    await opened.read((db) => readStock(db))
    await opened.write((db) => createEntity(db, 'units', 'u2', unitBody('OG')))
    const after = await opened.read((db) => readStock(db))
    assert.deepStrictEqual(Object.keys(after), Object.keys(await freshStock(opened)))
  })
})

// #1079: Bei 50 Objekten stehen rund 190.000 Ablesungen in der Datei; eine neue Ablesung las alle neu (0,7 bis 0,8 s auf
// der nächsten Seite). Jetzt liest der Bestand nur die geänderten Zeilen nach, die übrigen bleiben dieselben Gegenstände.
test('Zwischenspeicher: nach einer neuen Ablesung bleiben die übrigen Ablesungen dieselben Gegenstände', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', unitBody('EG'))
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', unitId: 'u1', type: 'kaltwasser', label: 'KW 1' })
      await createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-01-01', value: 10 })
      await createEntity(db, 'readings', 'r2', { meterId: 'm1', date: '2024-06-30', value: 30 })
    })
    const before = await opened.read((db) => readStock(db))
    await opened.write((db) => createEntity(db, 'readings', 'r3', { meterId: 'm1', date: '2024-12-31', value: 50 }))
    const after = await opened.read((db) => readStock(db))
    assert.notEqual(after.readings, before.readings)
    assert.deepEqual(after.readings.map((r) => r.date), ['2024-01-01', '2024-06-30', '2024-12-31'])
    assert.equal(after.readings[0], before.readings[0], 'r1 nicht neu gelesen')
    assert.equal(after.readings[1], before.readings[1], 'r2 nicht neu gelesen')
    assert.ok(Object.isFrozen(after.readings) && Object.isFrozen(after.readings[2]), 'auch die neue Zeile ist eingefroren')
    assert.deepEqual(after, await freshStock(opened))
  })
})

// Zufällige Änderungen an Ablesungen und Zahlungen (anlegen, ändern, löschen, auch über einen Fremdschlüssel, zurückgerollt
// und mit vielen Zeilen auf einmal): Der nachgelesene Bestand gleicht nach jedem Schritt dem frisch gelesenen.
test('Zwischenspeicher: nachgelesene Ablesungen und Zahlungen gleichen nach zufälligen Schritten dem frisch gelesenen', async () => {
  await withDatabase(async (opened) => {
    // Jedes Mietverhältnis mit einer Forderung, auf die Zahlungen der Art „Forderung“ gehen
    const tenancyOf = async (db: Parameters<Parameters<typeof opened.write>[0]>[0], u: string): Promise<void> => {
      await createEntity(db, 'tenancies', `t-${u}`, { unitId: u, tenantName: `Mieter ${u}`, start: '2020-01-01', end: null, persons: 1, prepaymentMonthlyCents: 10000 })
      await db.run(sql`INSERT INTO tenant_claims (id, tenancy_id, kind, date, amount_cents, reason) VALUES (${`f-${u}`}, ${`t-${u}`}, 'key', '2024-01-01', 5000000, 'Schlüssel')`)
    }
    await opened.write(async (db) => {
      for (const u of ['u1', 'u2']) {
        await createEntity(db, 'units', u, unitBody(u))
        await createEntity(db, 'meters', `m-${u}`, { propertyId: 'objekt-1', unitId: u, type: 'kaltwasser', label: `KW ${u}` })
        await tenancyOf(db, u)
      }
    })
    const rand = makeDice(1079)
    let next = 0
    const ids = { readings: [] as string[], payments: [] as string[] }
    const day = () => `2024-${String(1 + rand(12)).padStart(2, '0')}-${String(1 + rand(28)).padStart(2, '0')}`
    for (let step = 0; step < 80; step++) {
      // Vor jedem Schritt gemerkt, damit der nächste nachliest statt frisch zu lesen
      await opened.read((db) => readStock(db))
      const kind = rand(9)
      const table = rand(2) === 0 ? 'readings' : 'payments'
      const list = ids[table]
      const unit = rand(2) === 0 ? 'u1' : 'u2'
      if (kind <= 2 || list.length === 0) {
        const id = `${table}-${next++}`
        await opened.write((db) => table === 'readings'
          ? createEntity(db, 'readings', id, { meterId: `m-${unit}`, date: day(), value: rand(1000) })
          : createEntity(db, 'payments', id, { tenancyId: `t-${unit}`, date: day(), amountCents: rand(50000), ...(rand(4) === 0 ? { kind: 'tenantClaim', designatedClaim: `forderung:f-${unit}` } : {}) }))
        list.push(id)
      } else if (kind === 3) {
        const id = list[rand(list.length)] as string
        // Die Forderung gehört zur Einheit der Zahlung, nicht zu einer gewürfelten
        const claim = rand(3) === 0
        await opened.write((db) => (table === 'readings' ? db.run(sql`UPDATE readings SET value = ${rand(1000)} WHERE id = ${id}`)
          : db.run(sql`UPDATE payments SET amount_cents = ${rand(50000)}, kind = ${claim ? 'tenantClaim' : 'rent'}, designated_claim = ${claim ? sql`'forderung:f-' || substr(tenancy_id, 3)` : null} WHERE id = ${id}`)))
      } else if (kind === 4) {
        const id = list.splice(rand(list.length), 1)[0] as string
        await opened.write((db) => (table === 'readings' ? db.run(sql`DELETE FROM readings WHERE id = ${id}`) : db.run(sql`DELETE FROM payments WHERE id = ${id}`)))
      } else if (kind === 5) {
        // Ein Vorgang, der zurückrollt
        await assert.rejects(opened.write((db) => db.transaction(async (tx) => {
          await tx.run(sql`DELETE FROM readings`)
          await tx.run(sql`DELETE FROM payments`)
          throw new Error('abgebrochen')
        })))
      } else if (kind === 6) {
        // Viele Zeilen auf einmal: mehr als die Grenze des Nachlesens, dann wird ganz gelesen
        await opened.write((db) => db.run(sql`UPDATE readings SET note = ${`n${step}`}`))
      } else if (kind === 7) {
        // Mit dem Mietverhältnis gehen seine Zahlungen (ON DELETE CASCADE); danach ein neues
        const t = `t-${unit}`
        await opened.write(async (db) => {
          await db.run(sql`DELETE FROM tenancies WHERE id = ${t}`)
          await tenancyOf(db, unit)
        })
        const left = new Set((await freshStock(opened)).payments.map((p) => p.id).concat((await freshStock(opened)).claimPayments.map((p) => p.id)))
        ids.payments = ids.payments.filter((id) => left.has(id))
      } else {
        // Eine Änderung an einer anderen Sammlung: Ablesungen und Zahlungen bleiben
        await opened.write((db) => db.run(sql`UPDATE units SET name = ${`W${step}`} WHERE id = ${unit}`))
      }
      assert.deepEqual(await opened.read((db) => readStock(db)), await freshStock(opened), `Schritt ${step}`)
    }
  })
})

// Das Protokoll der geänderten Zeilen wird gekürzt (stockCache.ts, `ROW_LOG_KEEP`). Ist verworfen, was eine Sammlung seit
// ihrem Lesen bräuchte, liest sie ganz; sie übersieht keine Änderung, die aus dem Protokoll gefallen ist.
test('Zwischenspeicher: ist eine Änderung aus dem gekürzten Protokoll gefallen, wird die Sammlung ganz gelesen', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', unitBody('EG'))
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', unitId: 'u1', type: 'kaltwasser', label: 'KW 1' })
      await createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-01-01', value: 10 })
      await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Mieter', start: '2020-01-01', end: null, persons: 1, prepaymentMonthlyCents: 10000 })
    })
    await opened.read((db) => readStock(db))
    await opened.write((db) => db.run(sql`UPDATE readings SET value = 11 WHERE id = 'r1'`))
    // Danach so viele Zahlungen, dass die Änderung der Ablesung aus dem Protokoll fällt
    await opened.write((db) => db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${2 * ROW_LOG_KEEP + 10})
      INSERT INTO payments (id, tenancy_id, date, amount_cents) SELECT 'p' || i, 't1', '2024-01-01', i FROM n`))
    const after = await opened.read((db) => readStock(db))
    assert.equal(after.readings[0]?.value, 11)
    assert.deepEqual(after, await freshStock(opened))
  })
})
