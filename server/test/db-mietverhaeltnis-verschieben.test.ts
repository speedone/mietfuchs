// Ein Mietverhältnis in eine Wohnung eines anderen Objekts verschieben (#1290). Die Oberfläche bietet das nicht an, die
// interne Adresse nahm es ohne die Prüfungen an, die eine ganze Wohnung durchläuft (db-wohnung-verschieben.test.ts).
// Abgelehnt wird, was beim bisherigen Objekt bleiben müsste; ein Wechsel im selben Objekt bleibt frei.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, createProperty, CrossPropertyError, findEntity, updateEntity } from '../src/db/repository.ts'
import { co2Refunds, closedHeatingSettlements, depositEntries, documents, installmentPlans, issuedInvoices, rentIncreases, tenantClaims } from '../src/db/schema.ts'
import { createHeatingPlant } from '../src/db/heating.ts'
import { periodKey } from '../../shared/period.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'

type Opened = Awaited<ReturnType<typeof openFreshDatabase>>
type Writer = Parameters<Parameters<Opened['write']>[0]>[0]

// Zwei Häuser: im ersten die Wohnungen A (mit Mieterin „t1“ seit 2024) und A2, im zweiten B.
async function withStock(run: (opened: Opened) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-mv-verschieben-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createProperty(db, 'objekt-2', { name: 'Zweites Haus', kind: 'mfh', address: '' })
      for (const [id, propertyId] of [['a', 'objekt-1'], ['a2', 'objekt-1'], ['b', 'objekt-2']] as const) {
        await createEntity(db, 'units', id, { propertyId, name: id.toUpperCase(), areaM2: 50, participates: true })
      }
      await createEntity(db, 'tenancies', 't1', { unitId: 'a', tenantName: 'Mieterin A', persons: 1, start: '2024-01-01', smallRepair: { perRepairCents: 10000, yearCents: 30000 } })
      await createEntity(db, 'payments', 'p1', { tenancyId: 't1', date: '2025-01-03', amountCents: 50000 })
    })
    await run(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const move = (opened: Opened, unitId: string) => opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId }))
const unitOf = async (opened: Opened): Promise<string> => {
  const t = await opened.read((db) => findEntity(db, 'tenancies', 't1'))
  return t && 'tenantName' in t ? t.unitId : assert.fail('Mietverhältnis fehlt')
}
const close = (propertyId: string, statements: object[]) => (db: Writer) => closeSettlement(db, {
  id: `s-${propertyId}`, propertyId, period: periodKey('2024-01'), closedAt: '2025-03-01', sentAt: null, settlement: formatZeroStand({ statements }),
})

const INVOICE: typeof issuedInvoices.$inferInsert = {
  number: 'ABCD-B-2024-EFGH-20250301000000', kind: 'B', propertyId: 'objekt-1', tenancyId: 't1', period: periodKey('2024-01'), plantId: null,
  issuedAt: '2025-03-01T00:00:00.000Z', corrects: null, reason: null, fingerprint: '0'.repeat(64), model: '{}', eInvoice: true,
  lockedUntil: '2035-12-31', lockRule: 'ao.retention-invoice',
}
const REFUND: typeof co2Refunds.$inferInsert = { id: 'e1', tenancyId: 't1', supplierBilledAt: '2025-02-01', claimedAt: '2025-03-01', amountCents: 4000, settlePeriod: periodKey('2025-01') }
const INCREASE: typeof rentIncreases.$inferInsert = {
  id: 'm1', tenancyId: 't1', kind: 'comparison', createdOn: '2025-02-01', effectiveFrom: '2025-06', fromCents: 50000, toCents: 55000, basis: '{}', status: 'draft',
}
const DOCUMENT: typeof documents.$inferInsert = {
  id: 'd1', propertyId: 'objekt-1', unitId: 'a', tenancyId: 't1', subjectLabel: 'Mieterin A', kind: 'notiz', text: 'Schlüssel übergeben', date: '2025-01-01', title: 'Übergabe', inTaxZip: false, createdAt: '2025-01-01',
}

const REFUSED: [string, (db: Writer) => Promise<unknown>, RegExp][] = [
  ['eine abgeschlossene Abrechnung des bisherigen Objekts nennt es', close('objekt-1', [{ tenancyId: 't1', unitId: 'a', tenantName: 'Mieterin A' }]),
    /Mietverhältnis „Mieterin A“ steht in der abgeschlossenen Abrechnung 2024 des bisherigen Objekts/],
  ['eine getrennte Heizkostenabrechnung nennt es', async (db) => {
    await createHeatingPlant(db, 'h1', 'objekt-1', { energy: 'gas' })
    await db.insert(closedHeatingSettlements).values({ id: 'hs1', plantId: 'h1', period: periodKey('2024-01'), closedAt: '2025-03-01', settlement: formatZeroStand({ statements: [{ tenancyId: 't1' }] }) })
  }, /abgeschlossenen Heizkostenabrechnung 2024 des bisherigen Objekts/],
  ['das neue Objekt hat einen Zeitraum des Mietverhältnisses abgeschlossen', close('objekt-2', []), /Zweites Haus.*Abrechnung 2024 schon abgeschlossen.*Mieterin A/],
  ['eine Rechnung nennt das bisherige Objekt', (db) => db.insert(issuedInvoices).values(INVOICE), /Rechnung ABCD-B-2024-EFGH-20250301000000 ausgestellt/],
  ['eine Forderung ohne Schaden', (db) => db.insert(tenantClaims).values({ id: 'f1', tenancyId: 't1', kind: 'key', date: '2025-02-01', amountCents: 9000, reason: 'Schlüssel' }), /sonstige Forderungen/],
  ['eine Ratenvereinbarung', (db) => db.insert(installmentPlans).values({ id: 'r1', tenancyId: 't1', subject: 'arrears', agreedOn: '2025-02-01', createdOn: '2025-02-01', totalCents: 9000 }), /Ratenvereinbarungen/],
  ['eine Verrechnung der Kaution', (db) => db.insert(depositEntries).values([
    { id: 'k1', tenancyId: 't1', date: '2024-01-01', kind: 'received', amountCents: 90000 },
    { id: 'k2', tenancyId: 't1', date: '2025-01-01', kind: 'applied', purpose: 'rent', amountCents: 9000 },
  ]), /Verrechnungen der Kaution/],
  ['eine Kleinreparatur', (db) => createEntity(db, 'costItems', 'c1', {
    propertyId: 'objekt-1', year: 2025, category: 'Nicht umlagefähig', description: 'Wasserhahn', amountCents: 8000, key: 'direct', directUnitId: 'a', smallRepair: { tenancyId: 't1', repairedOn: '2025-03-01' },
  }), /Kleinreparaturen/],
  ['eine in einer Abrechnung verrechnete CO₂-Erstattung', (db) => db.insert(co2Refunds).values(REFUND), /CO₂-Erstattungen/],
  ['ein offenes Verlangen einer Mieterhöhung', (db) => db.insert(rentIncreases).values(INCREASE), /offenes Verlangen einer Mieterhöhung/],
  ['ein Dokument am Mietverhältnis', (db) => db.insert(documents).values(DOCUMENT), /Dokument/],
]

for (const [name, prepare, reason] of REFUSED) {
  test(`Mietverhältnis in ein anderes Objekt: abgelehnt, ${name}`, () => withStock(async (opened) => {
    await opened.write(async (db) => { await prepare(db) })
    await assert.rejects(move(opened, 'b'), (err: unknown) => {
      assert.ok(err instanceof CrossPropertyError, String(err))
      assert.match(err.message, reason)
      assert.match(err.message, /Gespeichert wurde nichts/)
      return true
    })
    assert.equal(await unitOf(opened), 'a', 'gespeichert wurde nichts')
    // Im selben Objekt bleibt der Wechsel frei
    await move(opened, 'a2')
    assert.equal(await unitOf(opened), 'a2')
  }))
}

test('Mietverhältnis in ein anderes Objekt: ohne solche Verweise geht es, die eingegangene Kaution zieht mit', () => withStock(async (opened) => {
  await opened.write((db) => db.insert(depositEntries).values({ id: 'k1', tenancyId: 't1', date: '2024-01-01', kind: 'received', amountCents: 90000 }))
  await move(opened, 'b')
  assert.equal(await unitOf(opened), 'b')
}))
