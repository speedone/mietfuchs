// Sonstige Forderungen gegen den Mieter (#1035): Zahlungen der Art „Forderung“ (`tenantClaim`) stehen im Bestand getrennt
// von Miete und Abrechnung (`claimPayments`), die Schritte 0155 bis 0157 machen aus der an der Kleinreparatur gespeicherten
// Zahlung eine solche Zahlung, und die Bedingungen halten Art und Bestimmung zusammen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { applyMigrations, connect, loadMigrations } from '../src/db/client.ts'
import { readStock } from '../src/db/read.ts'
import { createEntity, updateEntity } from '../src/db/repository.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'

const tempDir = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-forderung-'))

test('Kette 0155-0157: eine an der Kleinreparatur gespeicherte Zahlung wird eine Zahlung der Art „Forderung“, die Spalten entfallen', async () => {
  const dir = tempDir()
  try {
    const c = await connect(path.join(dir, 'db.sqlite'))
    const migrations = await loadMigrations()
    const bis = migrations.findIndex((m) => m.tag === '0155_forderung_zahlung')
    if (bis < 0) assert.fail('Schritt 0155_forderung_zahlung fehlt')
    applyMigrations(c, migrations.slice(0, bis))
    c.exec(`INSERT INTO units (id, property_id, name, area_m2, participates) VALUES ('u', 'objekt-1', 'EG', 50, 1)`)
    c.exec(`INSERT INTO tenancies (id, unit_id, tenant_name, persons, start) VALUES ('t', 'u', 'Becker', 1, '2025-01-01')`)
    for (const id of ['k1', 'k2']) {
      c.exec(`INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key) VALUES ('${id}', 'objekt-1', '2026-01', 'Nicht umlagefähig', 'Hahn', 8000, 'direct')`)
    }
    c.exec(`INSERT INTO cost_item_small_repair (cost_item_id, tenancy_id, repaired_on, paid_on, paid_cents) VALUES ('k1', 't', '2026-03-01', '2026-03-20', 5000)`)
    c.exec(`INSERT INTO cost_item_small_repair (cost_item_id, tenancy_id, repaired_on) VALUES ('k2', 't', '2026-04-01')`)
    c.exec(`INSERT INTO payments (id, tenancy_id, date, amount_cents) VALUES ('m', 't', '2026-03-03', 50000)`)
    applyMigrations(c, migrations)
    assert.deepEqual(
      c.rows(`SELECT id, tenancy_id, date, amount_cents, note, kind, designated_claim FROM payments ORDER BY id`),
      [
        ['kleinreparatur-k1', 't', '2026-03-20', 5000, 'Erstattung Kleinreparatur', 'tenantClaim', 'kleinreparatur:k1'],
        ['m', 't', '2026-03-03', 50000, null, 'rent', null],
      ],
    )
    assert.deepEqual(c.rows(`SELECT name FROM pragma_table_info('cost_item_small_repair') ORDER BY cid`), [['cost_item_id'], ['tenancy_id'], ['repaired_on']])
    assert.deepEqual(c.rows(`SELECT cost_item_id FROM cost_item_small_repair ORDER BY cost_item_id`), [['k1'], ['k2']], 'Zuordnungen bleiben')
    // Bedingungen: Bestimmung nur an der Art „Forderung“, nur in der Form des Schlüssels, kein Monat.
    assert.throws(() => c.exec(`INSERT INTO payments (id, tenancy_id, date, amount_cents, kind, designated_claim) VALUES ('x', 't', '2026-03-03', 1, 'rent', 'kleinreparatur:k1')`), /payments_designated_claim_valid/)
    assert.throws(() => c.exec(`INSERT INTO payments (id, tenancy_id, date, amount_cents, kind, designated_claim) VALUES ('x', 't', '2026-03-03', 1, 'tenantClaim', 'irgendwas')`), /payments_designated_claim_valid/)
    assert.throws(() => c.exec(`INSERT INTO payments (id, tenancy_id, date, amount_cents, kind, designated_claim, designated_month) VALUES ('x', 't', '2026-03-03', 1, 'tenantClaim', 'kleinreparatur:k1', '2026-03')`), /payments_claim_fields_valid/)
    c.close()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Bestand: Zahlungen der Art „Forderung“ stehen nur in claimPayments, nie unter payments', async () => {
  const dir = tempDir()
  const opened = await openFreshDatabase(dir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 't', { unitId: 'u', tenantName: 'Becker', persons: 1, start: '2025-01-01', smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
      await createEntity(db, 'costItems', 'k', { propertyId: 'objekt-1', period: '2026-01', category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: 'u', smallRepair: { tenancyId: 't', repairedOn: '2026-03-01' } })
      await createEntity(db, 'payments', 'm', { tenancyId: 't', date: '2026-03-03', amountCents: 50000 })
      await createEntity(db, 'payments', 'f', { tenancyId: 't', date: '2026-03-20', amountCents: 5000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k' })
    })
    const stock = await opened.read((db) => readStock(db))
    assert.deepEqual(stock.payments.map((p) => p.id), ['m'])
    assert.deepEqual(stock.claimPayments.map((p) => [p.id, p.kind, p.designatedClaim]), [['f', 'tenantClaim', 'kleinreparatur:k']])
    // Der Bestand folgt einer Änderung der Art (Stock-Cache, #1062).
    await opened.write((db) => updateEntity(db, 'payments', 'f', { kind: 'rent', designatedClaim: null }))
    const after = await opened.read((db) => readStock(db))
    assert.deepEqual(after.payments.map((p) => p.id).sort(), ['f', 'm'])
    assert.deepEqual(after.claimPayments, [])
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Zahlung der Art „Forderung“: Bestimmung Pflicht, nur auf eine Forderung des eigenen Mietverhältnisses, kein Monat', async () => {
  const dir = tempDir()
  const opened = await openFreshDatabase(dir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'u', { propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true })
      await createEntity(db, 'tenancies', 't', { unitId: 'u', tenantName: 'Becker', persons: 1, start: '2025-01-01', smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
      await createEntity(db, 'tenancies', 't2', { unitId: 'u', tenantName: 'Weber', persons: 1, start: '2025-01-01' })
      await createEntity(db, 'costItems', 'k', { propertyId: 'objekt-1', period: '2026-01', category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: 'u', smallRepair: { tenancyId: 't', repairedOn: '2026-03-01' } })
    })
    const refused = async (body: Record<string, unknown>, text: RegExp): Promise<void> => {
      await assert.rejects(opened.write((db) => createEntity(db, 'payments', `x${Math.random()}`, { tenancyId: 't', date: '2026-03-20', amountCents: 5000, ...body })), (e: unknown) => e instanceof Error && 'status' in e && e.status === 400 && text.test(e.message), JSON.stringify(body))
    }
    await refused({ kind: 'tenantClaim' }, /auf welche Forderung der Mieter gezahlt hat/)
    await refused({ kind: 'tenantClaim', designatedClaim: 'kleinreparatur:gibt-es-nicht' }, /keinem Mieter \(mehr\) zugeordnet/)
    await refused({ kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k', tenancyId: 't2' }, /einem anderen Mietverhältnis zugeordnet/)
    await refused({ kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k', designatedMonth: '2026-03' }, /Monat/)
    await refused({ kind: 'rent', designatedClaim: 'kleinreparatur:k' }, /Nur eine Zahlung der Art „Forderung“ gilt einer Forderung/)
    await refused({ kind: 'tenantClaim', designatedClaim: 'irgendwas' }, /Forderung/)
  } finally {
    opened.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
