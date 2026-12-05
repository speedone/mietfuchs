// Die harte Aufbewahrung (#802, Entwurf 11.3): Ende der Sperre einer Rechnung nach § 14b Abs. 1 UStG. Seit dem
// 01.01.2025 acht statt zehn Jahre, für jede Rechnung, deren Frist am 31.12.2024 noch lief (§ 27 Abs. 40 UStG).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { keepLocked, lockedRows, retentionLock } from '../src/retention.ts'
import { documents, properties } from '../src/db/schema.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { ustgInvoiceRetentionYears } from '../../shared/law/ustg.ts'

test('Aufbewahrung: acht Jahre ab dem Schluss des Jahres der Ausstellung, die Regel ist ein Parameter des Registers', () => {
  assert.deepEqual(retentionLock('2025-03-01'), { lockedUntil: '2033-12-31', lockRule: ustgInvoiceRetentionYears.id })
  assert.equal(retentionLock('2026-12-31').lockedUntil, '2034-12-31')
  // Ausgestellt 2015: nach altem Recht bis Ende 2025, am 31.12.2024 also noch nicht abgelaufen; es gelten acht Jahre.
  assert.equal(retentionLock('2015-06-30').lockedUntil, '2023-12-31')
  // Gegenprüfung K-B: Ausgestellt 2014 endete die alte Frist mit Ablauf des 31.12.2024, an diesem Tag lief sie also noch
  // (§ 27 Abs. 40 Satz 1 UStG); es gelten acht Jahre. Erst 2013 war sie am 31.12.2024 abgelaufen.
  assert.equal(retentionLock('2014-06-30').lockedUntil, '2022-12-31')
  assert.equal(retentionLock('2013-06-30').lockedUntil, '2023-12-31')
})

// #802, Durchsicht Daten D1: Kommt ein gesperrtes Dokument nach dem Einspielen zurück und trägt inzwischen ein anderes
// seine Nummer, bekommt es eine neue; keine Nummer steht zweimal.
test('Aufbewahrung: ein zurückgeholtes gesperrtes Dokument mit vergebener Nummer bekommt eine neue', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-retention-'))
  const opened = await openFreshDatabase(dir)
  let PROPERTY = ''
  try {
    const row = (id: string, serial: number, lockedUntil: string | null) => ({
      id, propertyId: PROPERTY, subjectLabel: 'Objekt', kind: 'notiz' as const, date: '2025-01-01', title: id, text: id,
      inTaxZip: false, createdAt: '2025-01-01T00:00:00.000Z', serial, permanent: false, lockedUntil, lockRule: lockedUntil === null ? null : 'ustg.invoice-retention',
    })
    await opened.write(async (db) => {
      PROPERTY = (await db.select().from(properties))[0]?.id ?? assert.fail('kein Objekt in der Vorlage')
      await db.insert(documents).values(row('gesperrt', 5, '2099-12-31'))
    })
    const locked = await opened.read((db) => lockedRows(db, '2026-01-01'))
    await opened.write(async (db) => {
      await db.delete(documents).where(eq(documents.id, 'gesperrt'))
      await db.insert(documents).values(row('neu', 5, null))
    })
    await opened.write((db) => keepLocked(db, locked))
    const serials = await opened.read((db) => db.select({ id: documents.id, serial: documents.serial }).from(documents))
    assert.deepEqual(serials.map((r) => [r.id, r.serial]).sort(), [['gesperrt', 6], ['neu', 5]])
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
