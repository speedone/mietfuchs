// Ablesungen und Zahlungen kommen in den Bestand ohne die Abbildung von Drizzle je Zeile (#1084, `plainRows` in
// db/read.ts). Geprüft wird, dass dabei genau dieselben Einträge entstehen wie über Drizzle (`readReadings`,
// `readPayments`), mit jeder Spalte belegt und leer, Wahrheitswerten aus 0/1 und beiden Arten von Zahlungen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { readPayments, readReadings, readStock } from '../src/db/read.ts'
import { createEntity } from '../src/db/repository.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

test('Bestand ohne Drizzle je Zeile: Ablesungen und Zahlungen wie über Drizzle', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-zeilen-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true })
      await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Anna Muster', start: '2024-01-01', end: null, persons: 2, prepaymentMonthlyCents: 20000 })
      await createEntity(db, 'meters', 'm1', { propertyId: 'objekt-1', unitId: 'u1', type: 'kaltwasser', label: 'KW 1' })
      await createEntity(db, 'readings', 'r1', { meterId: 'm1', date: '2024-01-01', value: 10.5 })
      await createEntity(db, 'readings', 'r2', { meterId: 'm1', date: '2024-06-30', value: 3, replacement: true, oldEndValue: 30.25, note: 'Tausch' })
      await createEntity(db, 'readings', 'r3', { meterId: 'm1', date: '2024-12-31', value: 9, estimated: true, estimateReason: 'kein Zugang' })
      await createEntity(db, 'payments', 'p1', { tenancyId: 't1', date: '2024-02-01', amountCents: 20000 })
      await createEntity(db, 'payments', 'p2', { tenancyId: 't1', date: '2024-03-01', amountCents: 19000, note: 'März', designatedMonth: '2024-03' })
      await db.run(sql`UPDATE readings SET replacement = 0 WHERE id = 'r1'`)
    })
    const stock = await opened.read((db) => readStock(db))
    const viaDrizzle = await opened.read(async (db) => ({ readings: await readReadings(db), payments: await readPayments(db) }))
    assert.equal(viaDrizzle.readings.length, 3)
    assert.deepStrictEqual(stock.readings, viaDrizzle.readings)
    assert.deepStrictEqual(stock.payments, viaDrizzle.payments.filter((p) => p.kind !== 'tenantClaim'))
    assert.deepStrictEqual(stock.claimPayments, viaDrizzle.payments.filter((p) => p.kind === 'tenantClaim'))
    assert.equal(stock.readings[0]?.replacement, false, '0 wird zu false wie in Drizzle')
    assert.equal(stock.readings[1]?.replacement, true)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})
