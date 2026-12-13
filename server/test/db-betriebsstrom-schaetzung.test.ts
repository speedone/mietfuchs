// #891: Die Schätzung des Betriebsstroms bleibt an der Heizanlage gespeichert (je Heizperiode, mit Geräten). Die nächste
// Heizperiode übernimmt die Geräte, eine gebuchte Schätzung lässt sich wieder öffnen und ändern, und das erneute Buchen
// ändert die vorhandenen Positionen, statt zweite anzulegen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHeatingPlant, removeHeatingPlant } from '../src/db/heating.ts'
import { bookOperatingPower, OperatingPowerQuestion } from '../src/db/operatingPower.ts'
import { heatingPeriodViews } from '../src/db/co2.ts'
import { readCostItems } from '../src/db/read.ts'
import { operatingPowerDevices, operatingPowerEstimates } from '../src/db/schema.ts'
import { periodKey } from '../../shared/period.ts'
import type { CostItem, HeatingPeriodView } from '../../shared/types.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, HeatingError, removeEntity } from '../src/db/repository.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-betriebsstrom-schaetzung-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

let n = 0
const ids = () => `neu-${++n}`
const strom = (id: string, period: string, over: Record<string, unknown> = {}) =>
  ({ id, body: { propertyId: 'objekt-1', period, category: 'Beleuchtung/Allgemeinstrom', description: `Hausstrom ${period.slice(0, 4)}`, amountCents: 105000, key: 'area', ...over } })
const gas = (id: string, period: string) => ({
  id, body: { propertyId: 'objekt-1', period, category: 'Heizung und Warmwasser', description: `Gas ${period.slice(0, 4)}`, amountCents: 300000, key: 'area', heatingPart: 'fuel', heatingPlantId: 'hp' },
})
const geraete = [{ label: 'Brenner', watts: 120, hoursPerDay: 6 }, { label: 'Umwälzpumpe', watts: 45, hoursPerDay: 24 }, { label: 'Warmwasserpumpe', watts: 25, hoursPerDay: 2, days: 365 }]
const schaetzung = (over: Record<string, unknown> = {}) => ({ period: '2025-01', generalItemId: 'strom25', billKwh: 3000, devices: geraete, heatingDays: 220, ...over })

async function einrichten(opened: OpenedDatabase, method: 'manual' | 'service' = 'manual'): Promise<void> {
  await opened.write(async (db) => {
    await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method })
    for (const c of [strom('strom25', '2025-01'), strom('strom26', '2026-01'), ...(method === 'manual' ? [gas('gas25', '2025-01'), gas('gas26', '2026-01')] : [])]) {
      await createEntity(db, 'costItems', c.id, c.body)
    }
  })
}

const sicht = async (opened: OpenedDatabase, period: string): Promise<HeatingPeriodView> =>
  (await opened.read((db) => heatingPeriodViews(db, 'hp', period)))?.[0] ?? assert.fail(`keine Heizperiode ${period}`)
const markierte = async (opened: OpenedDatabase): Promise<CostItem[]> => (await opened.read((db) => readCostItems(db))).filter((c) => c.operatingPower !== undefined)

test('#891: die Schätzung steht nach dem Buchen an der Anlage, mit Geräten, Heiztagen und dem gebuchten Abzug', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const b = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    const v = await sicht(opened, '2025')
    const s = v.operatingPower?.estimate ?? assert.fail('keine gespeicherte Schätzung')
    assert.deepEqual(
      { method: s.method, generalItemId: s.generalItemId, billKwh: s.billKwh, heatingDays: s.heatingDays, deductionId: s.deductionId },
      { method: 'estimate', generalItemId: 'strom25', billKwh: 3000, heatingDays: 220, deductionId: b.deduction.id },
    )
    assert.deepEqual(s.devices, [
      { label: 'Brenner', watts: 120, hoursPerDay: 6, days: null },
      { label: 'Umwälzpumpe', watts: 45, hoursPerDay: 24, days: null },
      { label: 'Warmwasserpumpe', watts: 25, hoursPerDay: 2, days: 365 },
    ])
    assert.deepEqual(v.operatingPower?.devices, s.devices)
  })
})

test('#891: die nächste Heizperiode ist mit den Geräten vorbelegt, ohne Heiztage und ohne Buchung', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const leer = await sicht(opened, '2025')
    assert.deepEqual(leer.operatingPower, { estimate: null, devices: [] })
    await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids))
    const v = await sicht(opened, '2026')
    assert.equal(v.operatingPower?.estimate, null)
    assert.deepEqual(v.operatingPower?.devices.map((d) => d.label), ['Brenner', 'Umwälzpumpe', 'Warmwasserpumpe'])
    // Gemessen oder selbst geschätzt hat keine Geräte; vorbelegt bleiben die zuletzt geschätzten.
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2026-01', generalItemId: 'strom26', billKwh: 3000, measuredKwh: 400 }, ids))
    const danach = await sicht(opened, '2026')
    assert.equal(danach.operatingPower?.estimate?.method, 'measured')
    assert.deepEqual(danach.operatingPower?.estimate?.devices, [])
    assert.deepEqual(danach.operatingPower?.devices.map((d) => d.label), ['Brenner', 'Umwälzpumpe', 'Warmwasserpumpe'])
  })
})

test('#891 b: erneut gebucht mit `replace` ändert Betriebsstrom und Abzug, statt zweite anzulegen', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    const heizung = erst.heatingItem ?? assert.fail('kein Betriebsstrom')
    await opened.write((db) => createEntity(db, 'costItems', 'strom25b', strom('strom25b', '2025-01', { description: 'Hausstrom Hinterhaus', key: 'units' }).body))
    const neu = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ heatingDays: 200, generalItemId: 'strom25b', replace: erst.deduction.id }), ids)) ?? assert.fail('keine Anlage')
    assert.equal(neu.replaced, true)
    assert.equal(neu.deduction.id, erst.deduction.id)
    assert.equal(neu.heatingItem?.id, heizung.id)
    const alle = await markierte(opened)
    assert.equal(alle.length, 2, 'keine zweite Buchung')
    const abzug = alle.find((c) => c.id === erst.deduction.id) ?? assert.fail('Abzug fehlt')
    const bs = alle.find((c) => c.id === heizung.id) ?? assert.fail('Betriebsstrom fehlt')
    assert.equal(bs.amountCents, neu.share.cents)
    assert.ok(neu.share.cents !== erst.share.cents)
    assert.deepEqual([abzug.amountCents, abzug.operatingPowerGeneralId, abzug.key, abzug.operatingPowerItemId], [-neu.share.cents, 'strom25b', 'units', heizung.id])
    assert.match(bs.operatingPowerBasis ?? '', /200 Tage/)
    assert.equal(abzug.operatingPowerBasis, bs.operatingPowerBasis)
    assert.equal((await sicht(opened, '2025')).operatingPower?.estimate?.heatingDays, 200)
  })
})

test('#891: beim Messdienst ändert `replace` nur den Abzug', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened, 'service')
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    assert.equal((await sicht(opened, '2025')).operatingPower?.estimate?.deductionId, erst.deduction.id)
    const neu = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 20000, basis: 'Zwischenablesung', replace: erst.deduction.id }, ids)) ?? assert.fail('keine Anlage')
    const alle = await markierte(opened)
    assert.deepEqual(alle.map((c) => [c.id, c.amountCents, c.operatingPowerReported]), [[erst.deduction.id, -20000, true]])
    assert.equal(neu.heatingItem, null)
    assert.match(alle[0]?.description ?? '', /selbst geschätzt/)
  })
})

test('#891: eine alte Buchung ohne gespeicherte Schätzung fragt zurück und bietet das Ersetzen an', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    // So legte die Karte vor #891 an: Betriebsstrom und Abzug, aber keine Schätzung an der Anlage.
    await opened.write(async (db) => {
      await createEntity(db, 'costItems', 'alt-bs', { propertyId: 'objekt-1', period: '2025-01', category: 'Heizung und Warmwasser', description: 'Betriebsstrom Heizung (geschätzt)', amountCents: 14000, key: 'area', heatingPart: 'operating', operatingPower: 'included', heatingPlantId: 'hp' })
      await createEntity(db, 'costItems', 'alt-ab', { propertyId: 'objekt-1', period: '2025-01', category: 'Beleuchtung/Allgemeinstrom', description: 'Abzug Betriebsstrom Heizung (geschätzt)', amountCents: -14000, key: 'area', operatingPower: 'deduction', operatingPowerItemId: 'alt-bs', operatingPowerGeneralId: 'strom25' })
    })
    assert.equal((await sicht(opened, '2025')).operatingPower?.estimate, null)
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)),
      (e: unknown) => e instanceof OperatingPowerQuestion && e.replaceable === 'alt-ab')
    const neu = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ replace: 'alt-ab' }), ids)) ?? assert.fail('keine Anlage')
    assert.deepEqual((await markierte(opened)).map((c) => [c.id, c.amountCents]), [['alt-bs', neu.share.cents], ['alt-ab', -neu.share.cents]])
    assert.equal((await sicht(opened, '2025')).operatingPower?.estimate?.deductionId, 'alt-ab')
  })
})

test('#891: Ersetzen gibt es nur, wo genau eine Buchung eindeutig ist; sonst die Rückfrage wie bisher', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const body = { period: '2025-01', generalItemId: 'strom25', ownCents: 20000, basis: 'alter Kessel' }
    await opened.write((db) => bookOperatingPower(db, 'hp', body, ids))
    await opened.write((db) => bookOperatingPower(db, 'hp', { ...body, basis: 'neuer Kessel', despiteExisting: true }, ids))
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', body, ids)),
      (e: unknown) => e instanceof OperatingPowerQuestion && e.replaceable === null)
    // Mit `replace` auf eine der beiden: geändert wird sie ohne Rückfrage, die andere bleibt; die Summe zählt die andere mit.
    const zweite = (await sicht(opened, '2025')).operatingPower?.estimate?.deductionId ?? assert.fail('keine gebuchte Schätzung')
    await opened.write((db) => bookOperatingPower(db, 'hp', { ...body, ownCents: 25000, replace: zweite }, ids))
    assert.deepEqual((await markierte(opened)).filter((c) => c.operatingPower === 'deduction').map((c) => c.amountCents).sort((a, b) => a - b), [-25000, -20000])
  })
})

test('#891: `replace` auf eine fremde oder unpassende Position → 400, nichts geändert', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    for (const replace of ['strom25', 'gibt-es-nicht', erst.heatingItem?.id ?? '']) {
      await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ replace, heatingDays: 100 }), ids)),
        (e: unknown) => e instanceof HeatingError && e.status === 400, replace)
    }
    // Eine andere Heizperiode derselben Anlage ist ebenfalls fremd.
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ period: '2026-01', generalItemId: 'strom26', replace: erst.deduction.id }), ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 400)
    assert.deepEqual((await markierte(opened)).map((c) => Math.abs(c.amountCents)), [erst.share.cents, erst.share.cents])
  })
})

test('#891: eine Buchung in einer abgeschlossenen Abrechnung ändert `replace` nicht (409)', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened, 'service')
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    await opened.write((db) => closeSettlement(db, { id: 'a1', propertyId: 'objekt-1', period: periodKey('2025-01'), closedAt: '2026-03-01T00:00:00Z', sentAt: null, settlement: formatZeroStand({}) }))
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ heatingDays: 100, replace: erst.deduction.id }), ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 409)
    assert.deepEqual((await markierte(opened)).map((c) => c.amountCents), [-erst.share.cents])
  })
})

test('#891: Positionen gelöscht → die Schätzung bleibt ohne Buchung; Anlage entfernt → Schätzung und Geräte weg', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    await opened.write((db) => removeEntity(db, 'costItems', erst.deduction.id))
    await opened.write((db) => removeEntity(db, 'costItems', erst.heatingItem?.id ?? ''))
    const v = (await sicht(opened, '2025')).operatingPower
    assert.equal(v?.estimate?.deductionId, null)
    assert.equal(v?.estimate?.heatingDays, 220)
    // Ein `replace` auf den gelöschten Abzug ist eine fremde Kennung.
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ replace: erst.deduction.id }), ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 400)
    await opened.write(async (db) => {
      await removeEntity(db, 'costItems', 'gas25')
      await removeEntity(db, 'costItems', 'gas26')
    })
    const r = await opened.write((db) => removeHeatingPlant(db, 'hp', '2026-12-13'))
    assert.equal(r.removed, true)
    assert.deepEqual([await opened.read((db) => db.select().from(operatingPowerEstimates)), await opened.read((db) => db.select().from(operatingPowerDevices))], [[], []])
  })
})
