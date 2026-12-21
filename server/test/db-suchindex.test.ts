// Der Index der globalen Suche veraltet nie (#1060, nach #1062).
//
// Er besteht aus drei Teilen: Was im Bestand steht (Objekte, Wohnungen, Mieter, Kosten, Zahlungen, Zähler, Ausstattung),
// wird am Bestand gemerkt und bleibt, solange der Bestand derselbe Gegenstand ist. Dokumente und Schäden stehen nicht im
// Bestand; ihr Teil hängt zusätzlich an den Zählern ihrer Tabellen. Belege liegen auch auf der Platte und werden je
// Anfrage neu gelesen. Geprüft wird, dass jedes Schreiben sofort zu finden ist und ein Schreiben außerhalb des Bestands
// den gemerkten Teil des Bestands stehen lässt.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { OpenedDatabase } from '../src/db/open.ts'
import { createEntity, createProperty } from '../src/db/repository.ts'
import { insertDamage } from '../src/db/damages.ts'
import { insertReminder } from '../src/db/customReminders.ts'
import { readSearchIndex } from '../src/searchIndex.ts'
import { runSearch } from '../src/search.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

async function withDatabase(work: (opened: OpenedDatabase, uploadDir: string) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-suchindex-'))
  const uploadDir = path.join(dataDir, 'uploads')
  fs.mkdirSync(uploadDir)
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 't', { unitId: 'u', tenantName: 'Mieterin Sonnenschein', persons: 1, start: '2025-01-01' })
    })
    await work(opened, uploadDir)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const kinds = (opened: OpenedDatabase, uploadDir: string, q: string) =>
  opened.read(async (db) => {
    const parts = await readSearchIndex(db, uploadDir)
    return runSearch([parts.stock, parts.records, parts.uploads], q).groups.map((g) => g.kind)
  })

test('Suchindex: ohne Schreiben bleiben alle gemerkten Teile dieselben', async () => {
  await withDatabase(async (opened, uploadDir) => {
    const first = await opened.read((db) => readSearchIndex(db, uploadDir))
    const second = await opened.read((db) => readSearchIndex(db, uploadDir))
    assert.equal(second.stock, first.stock)
    assert.equal(second.records, first.records)
  })
})

test('Suchindex: eine neue Zahlung ist sofort zu finden', async () => {
  await withDatabase(async (opened, uploadDir) => {
    const before = await opened.read((db) => readSearchIndex(db, uploadDir))
    assert.deepEqual(await kinds(opened, uploadDir, '987,65'), [])
    await opened.write((db) => createEntity(db, 'payments', 'p1', { tenancyId: 't', date: '2025-03-03', amountCents: 98765 }))
    assert.deepEqual(await kinds(opened, uploadDir, '987,65'), ['payment'])
    const after = await opened.read((db) => readSearchIndex(db, uploadDir))
    assert.notEqual(after.stock, before.stock)
  })
})

test('Suchindex: auch eine Zahlung auf eine Forderung (#1035) ist zu finden', async () => {
  await withDatabase(async (opened, uploadDir) => {
    await opened.write(async (db) => {
      await createEntity(db, 'tenancies', 't2', { unitId: 'u', tenantName: 'Becker', persons: 1, start: '2025-01-01', smallRepair: { perRepairCents: 10000, yearPercentTenths: 10 } })
      await createEntity(db, 'costItems', 'k', { propertyId: 'objekt-1', year: 2025, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: 'u', smallRepair: { tenancyId: 't2', repairedOn: '2025-03-01' } })
      await createEntity(db, 'payments', 'pf', { tenancyId: 't2', date: '2025-03-20', amountCents: 54321, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k' })
    })
    assert.deepEqual(await kinds(opened, uploadDir, '543,21'), ['payment'])
  })
})

test('Suchindex: ein Schaden ist sofort zu finden, der Teil des Bestands bleibt stehen', async () => {
  await withDatabase(async (opened, uploadDir) => {
    const before = await opened.read((db) => readSearchIndex(db, uploadDir))
    await opened.write((db) => insertDamage(db, 'd1', 'objekt-1', { title: 'Wasserfleck im Keller', noticedOn: '2025-04-01' }, '2025-04-02'))
    assert.deepEqual(await kinds(opened, uploadDir, 'Wasserfleck'), ['damage'])
    const after = await opened.read((db) => readSearchIndex(db, uploadDir))
    assert.equal(after.stock, before.stock, 'der Bestand hat sich nicht geändert')
    assert.notEqual(after.records, before.records)
  })
})

test('Suchindex: ein Schreiben außerhalb des Bestands und der Suche lässt den ganzen Index stehen', async () => {
  await withDatabase(async (opened, uploadDir) => {
    const before = await opened.read((db) => readSearchIndex(db, uploadDir))
    await opened.write((db) => createEntity(db, 'payments', 'p0', { tenancyId: 't', date: '2025-02-03', amountCents: 100 }))
    const mid = await opened.read((db) => readSearchIndex(db, uploadDir))
    // Eine eigene Erinnerung steht weder im Bestand noch in der Suche.
    await opened.write((db) => insertReminder(db, 'e1', 'objekt-1', { title: 'Dachrinne reinigen', dueOn: '2025-10-01' }))
    const after = await opened.read((db) => readSearchIndex(db, uploadDir))
    assert.notEqual(mid.stock, before.stock)
    assert.equal(after.stock, mid.stock)
    assert.equal(after.records, mid.records)
  })
})

test('Suchindex: ein Beleg im Ordner ist sofort zu finden, auch ohne Zeile in der Datenbank', async () => {
  await withDatabase(async (opened, uploadDir) => {
    assert.deepEqual(await kinds(opened, uploadDir, 'Heizoelrechnung'), [])
    fs.writeFileSync(path.join(uploadDir, 'Heizoelrechnung.pdf'), '%PDF-1.4')
    assert.deepEqual(await kinds(opened, uploadDir, 'Heizoelrechnung'), ['receipt'])
  })
})

test('Suchindex: ein Schaden an einer Wohnung nennt die Wohnung und ist über ihren Namen zu finden', async () => {
  await withDatabase(async (opened, uploadDir) => {
    await opened.write((db) => insertDamage(db, 'd2', 'objekt-1', { title: 'Wasserfleck', unitId: 'u', noticedOn: '2025-04-01' }, '2025-04-02'))
    const hits = await opened.read(async (db) => {
      const parts = await readSearchIndex(db, uploadDir)
      return runSearch([parts.stock, parts.records, parts.uploads], 'Wasserfleck EG').groups.flatMap((g) => g.hits)
    })
    assert.equal(hits.length, 1, 'über den Namen der Wohnung zu finden')
    assert.match(hits[0]?.detail ?? '', /Schaden · EG/)
  })
})

// #1120: Die Teile für Dokumente/Schäden und Belege bekommen Objekte und Wohnungen nur zum Nachschlagen. Vorher machte
// jeder Teil daraus eigene Treffer: jedes Objekt dreifach, jede Wohnung doppelt.
test('Suchindex: jedes Objekt und jede Wohnung genau einmal unter den Treffern, der Schaden nennt seine Wohnung', async () => {
  await withDatabase(async (opened, uploadDir) => {
    await opened.write(async (db) => {
      await createProperty(db, 'rosenhof', { name: 'Rosenhof 4', kind: 'mfh' })
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'Dachgeschoss Lindenblick', areaM2: 40, participates: true })
      await insertDamage(db, 'd1', 'objekt-1', { unitId: 'u2', title: 'Riss in der Wand', noticedOn: '2025-04-01' }, '2025-04-02')
    })
    const groups = await opened.read(async (db) => {
      const parts = await readSearchIndex(db, uploadDir)
      const all = [parts.stock, parts.records, parts.uploads]
      return { lindenblick: runSearch(all, 'Lindenblick').groups, property: runSearch(all, 'Rosenhof').groups, riss: runSearch(all, 'Riss').groups }
    })
    const units = groups.lindenblick.find((g) => g.kind === 'unit') ?? assert.fail('keine Wohnung')
    assert.equal(units.total, 1, 'die Wohnung genau einmal')
    const properties = groups.property.find((g) => g.kind === 'property') ?? assert.fail('kein Objekt')
    assert.equal(properties.total, 1, 'das Objekt genau einmal')
    const damage = groups.riss.find((g) => g.kind === 'damage')?.hits[0] ?? assert.fail('kein Schaden')
    assert.match(damage.detail ?? '', /Dachgeschoss Lindenblick/)
  })
})
