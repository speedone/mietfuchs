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
import { heatingPlants, operatingPowerDevices, operatingPowerEstimates } from '../src/db/schema.ts'
import { eq } from 'drizzle-orm'
import { periodKey } from '../../shared/period.ts'
import type { CostItem, HeatingPeriodView } from '../../shared/types.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { closeSettlement, createEntity, HeatingError, orphanPeriodKeys, removeEntity, updateEntity } from '../src/db/repository.ts'
import { applyHeatingPeriodChange, previewHeatingPeriodChange } from '../src/db/heatingPeriodChange.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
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
    await createHeatingPlant(db, 'hp', 'objekt-1', { name: 'Vorderhaus', energy: 'gas', method })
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

// ---------- Durchsicht #891 ----------

// M1, Probe A: Beim Messdienst zeigt der Abzug auf keine Anlage. Zwei Anlagen am selben Allgemeinstrom: Die Rückfrage von B
// darf den Abzug von A nicht zum Ändern anbieten, und `replace` darauf ist fremd (sonst zahlten die Mieter A doppelt).
test('Durchsicht M1: zwei Messdienst-Anlagen am selben Allgemeinstrom ersetzen nicht den Abzug der anderen', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'vh', { propertyId: 'objekt-1', name: 'Vorderhaus EG', areaM2: 80, participates: true })
      await createEntity(db, 'units', 'hh', { propertyId: 'objekt-1', name: 'Hinterhaus EG', areaM2: 60, participates: true })
      await createHeatingPlant(db, 'hp', 'objekt-1', { name: 'Vorderhaus', energy: 'gas', method: 'service', units: [{ unitId: 'vh', heatedAreaM2: null }] })
      await createHeatingPlant(db, 'hp2', 'objekt-1', { name: 'Hinterhaus', energy: 'gas', method: 'service', buildingWith: 'own', units: [{ unitId: 'hh', heatedAreaM2: null }] })
      await createEntity(db, 'costItems', 'strom25', strom('strom25', '2025-01').body)
    })
    const a = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 10000, basis: 'Vorderhaus' }, ids)) ?? assert.fail('keine Anlage')
    const b = { period: '2025-01', generalItemId: 'strom25', ownCents: 5000, basis: 'Hinterhaus' }
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp2', b, ids)),
      (e: unknown) => e instanceof OperatingPowerQuestion && e.replaceable === null)
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp2', { ...b, replace: a.deduction.id }, ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 400)
    assert.deepEqual((await markierte(opened)).map((c) => c.amountCents), [-10000])
    assert.equal((await opened.read((db) => heatingPeriodViews(db, 'hp2', '2025')))?.[0]?.operatingPower?.estimate, null)
  })
})

// M1, Probe B: Heizperiode Mai bis April; die Stromrechnung 2025 berührt 2024/25 und 2025/26. Der Abzug von 2024/25 gehört
// nicht zur Heizperiode 2025/26.
test('Durchsicht M1: Messdienst Mai–April, der Abzug der Heizperiode 2024/25 wird für 2025/26 nicht angeboten', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method: 'service' })
      await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, 'hp'))
      await createEntity(db, 'costItems', 'strom25', strom('strom25', '2025-01').body)
    })
    const alt = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2024-05', generalItemId: 'strom25', ownCents: 10000, basis: '2024/25' }, ids)) ?? assert.fail('keine Anlage')
    const neu = { period: '2025-05', generalItemId: 'strom25', ownCents: 5000, basis: '2025/26' }
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', neu, ids)),
      (e: unknown) => e instanceof OperatingPowerQuestion && e.replaceable === null)
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', { ...neu, replace: alt.deduction.id }, ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 400)
    // Die eigene Heizperiode ändert ihn weiter.
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2024-05', generalItemId: 'strom25', ownCents: 12000, basis: '2024/25', replace: alt.deduction.id }, ids))
    assert.deepEqual((await markierte(opened)).map((c) => c.amountCents), [-12000])
  })
})

// S1: Hat der Vermieter am Abzug „nicht gemeldet“ gewählt (er trägt den Betriebsstrom selbst, die Steuer rechnet ihn hinzu),
// bleibt die Wahl beim Ändern stehen, und die Beschreibung sagt nicht „an Messdienst gemeldet“.
test('Durchsicht S1: Ändern behält „nicht gemeldet“ am Abzug und schreibt die Beschreibung passend', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened, 'service')
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 10000, basis: 'x' }, ids)) ?? assert.fail('keine Anlage')
    await opened.write((db) => updateEntity(db, 'costItems', erst.deduction.id, { operatingPowerReported: false }))
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 12000, basis: 'y', replace: erst.deduction.id }, ids))
    const [abzug] = await markierte(opened)
    assert.deepEqual([abzug?.amountCents, abzug?.operatingPowerReported, abzug?.description], [-12000, false, 'Abzug Betriebsstrom Heizung (selbst geschätzt)'])
  })
})

// S2, Probe C: Der Abzug steht in der Stromrechnung 2024, deren Abrechnung abgeschlossen ist; die Heizperiode 2024/25 ist
// offen. Die Karte erfährt das vorher (`locked` mit Satz), statt nach dem Klick eine Fehlermeldung zu zeigen.
test('Durchsicht S2: Abzug in einer abgeschlossenen Abrechnung → die Schätzung ist gesperrt, mit Satz', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method: 'service' })
      await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, 'hp'))
      await createEntity(db, 'costItems', 'strom24', strom('strom24', '2024-01').body)
    })
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2024-05', generalItemId: 'strom24', ownCents: 10000, basis: 'x' }, ids)) ?? assert.fail('keine Anlage')
    const offen = await sicht(opened, '2025')
    assert.equal(offen.operatingPower?.locked, undefined)
    await opened.write((db) => closeSettlement(db, { id: 'a24', propertyId: 'objekt-1', period: periodKey('2024-01'), closedAt: '2025-03-01T00:00:00Z', sentAt: null, settlement: formatZeroStand({}) }))
    const v = await sicht(opened, '2025')
    assert.equal(v.closed, false)
    assert.equal(v.operatingPower?.estimate?.deductionId, erst.deduction.id)
    assert.match(v.operatingPower?.locked ?? '', /„Abzug Betriebsstrom Heizung \(selbst geschätzt\), an Messdienst gemeldet“ steht in einer abgeschlossenen Abrechnung/)
    await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', { period: '2024-05', generalItemId: 'strom24', ownCents: 12000, basis: 'y', replace: erst.deduction.id }, ids)),
      (e: unknown) => e instanceof HeatingError && e.status === 409 && e.message === v.operatingPower?.locked)
  })
})

// Integrationsdurchsicht S1: Wechselt die Heizperiode der Anlage, wandert die Schätzung mit ihren Positionen. Vorher blieb sie
// unter dem alten Schlüssel stehen: Die Karte zeigte keine Schätzung, und beim Messdienst bot die Rückfrage kein „Ändern“.
const HEUTE = '2026-10-05'
const JULI = { startMonth: 7, changes: [] }
async function heizperiodeWechseln(opened: OpenedDatabase, rules: unknown, answers: Record<string, unknown> = {}): Promise<void> {
  const v = (await opened.read((db) => previewHeatingPeriodChange(db, 'hp', rules, HEUTE))) ?? assert.fail('keine Anlage')
  assert.deepEqual(v.blocked, [])
  const groups = Object.fromEntries(v.groups.map((g) => [g.from, g.suggested]))
  const r = await opened.write((db) => applyHeatingPeriodChange(db, 'hp', rules, { groups, ...answers, understood: true, token: v.token }, HEUTE))
  assert.ok(r && 'plant' in r, JSON.stringify(r))
}
const schaetzungen = async (opened: OpenedDatabase) =>
  (await opened.read((db) => db.select().from(operatingPowerEstimates))).map((e) => [e.period, e.deductionId])
const sichtVon = async (opened: OpenedDatabase, period: string, key: string): Promise<HeatingPeriodView> =>
  (await opened.read((db) => heatingPeriodViews(db, 'hp', period)))?.find((v) => v.period === key) ?? assert.fail(`keine Heizperiode ${key}`)

for (const method of ['manual', 'service'] as const) {
  test(`Integrationsdurchsicht S1: Heizperiode auf Juli umgestellt, die Schätzung steht danach unter 2024/25 und bleibt änderbar (${method})`, async () => {
    await withDatabase(async (opened) => {
      await einrichten(opened, method)
      const b = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
      await heizperiodeWechseln(opened, JULI)
      if (method === 'manual') assert.equal((await markierte(opened)).find((c) => c.operatingPower === 'included')?.period, '2024-07')
      assert.deepEqual(await schaetzungen(opened), [['2024-07', b.deduction.id]])
      const v = await sichtVon(opened, '2025', '2024-07')
      assert.equal(v.operatingPower?.estimate?.deductionId, b.deduction.id)
      assert.deepEqual(v.operatingPower?.estimate?.devices.map((d) => d.label), ['Brenner', 'Umwälzpumpe', 'Warmwasserpumpe'])
      // Erneut gebucht ohne `replace`: Die Rückfrage bietet das Ändern der vorhandenen Buchung an.
      await assert.rejects(opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ period: '2024-07' }), ids)),
        (e: unknown) => e instanceof OperatingPowerQuestion && e.replaceable === b.deduction.id)
      assert.deepEqual(await opened.read((db) => orphanPeriodKeys(db)), [])
    })
  })
}

// Wählt der Vermieter für zwei Buchungen dieselbe neue Heizperiode, bleibt die jüngere Schätzung; die ältere ist nur eine
// Vorlage (keine Rechnung liest sie), ihre Positionen bleiben unberührt.
test('Integrationsdurchsicht S1: zwei Schätzungen in einer neuen Heizperiode → die jüngere bleibt, der Wechsel gelingt', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const alt = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
    const neu = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung({ period: '2026-01', generalItemId: 'strom26' }), ids)) ?? assert.fail('keine Anlage')
    const bs = alt.heatingItem ?? assert.fail('kein Betriebsstrom')
    await heizperiodeWechseln(opened, JULI, { moves: { [bs.id]: '2025-07', gas25: '2025-07' } })
    assert.deepEqual(await schaetzungen(opened), [['2025-07', neu.deduction.id]])
    assert.equal((await markierte(opened)).length, 4, 'die Positionen bleiben')
  })
})

// Ohne eigene Heizperiode trägt die Schätzung den Schlüssel des Objekts; der Wechsel des Abrechnungszeitraums nimmt sie mit.
for (const method of ['manual', 'service'] as const) {
  test(`Integrationsdurchsicht S1: Wechsel des Objektzeitraums auf Mai, die Schätzung folgt ihrer Buchung (${method})`, async () => {
    await withDatabase(async (opened) => {
      await einrichten(opened, method)
      const b = await opened.write((db) => bookOperatingPower(db, 'hp', schaetzung(), ids)) ?? assert.fail('keine Anlage')
      const rules = { startMonth: 1, changes: ['2025-05'] }
      const v = (await opened.read((db) => previewPeriodChange(db, 'objekt-1', rules, HEUTE))) ?? assert.fail('kein Objekt')
      const groups = Object.fromEntries(v.groups.map((g) => [g.id, g.from === '2025-01' ? '2025-05' : g.suggested]))
      const r = await opened.write((db) => applyPeriodChange(db, 'objekt-1', rules, { understood: true, groups, token: v.token }, ids, HEUTE))
      assert.ok(r && !('error' in r), JSON.stringify(r))
      assert.deepEqual(await schaetzungen(opened), [['2025-05', b.deduction.id]])
      assert.equal((await sichtVon(opened, '2025-05', '2025-05')).operatingPower?.estimate?.deductionId, b.deduction.id)
      assert.deepEqual(await opened.read((db) => orphanPeriodKeys(db)), [])
    })
  })
}

test('Integrationsdurchsicht S1: eine Schätzung unter einer Heizperiode, die es nicht gibt, meldet die Prüfung beim Wiederherstellen', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    await opened.write((db) => db.update(heatingPlants).set({ periodStartMonth: 7 }).where(eq(heatingPlants.id, 'hp')))
    await opened.write((db) => db.insert(operatingPowerEstimates).values({ id: 'waise', plantId: 'hp', period: '2025-01', method: 'own', ownCents: 100, basis: 'x' }))
    assert.match((await opened.read((db) => orphanPeriodKeys(db))).join(' '), /Die Schätzung des Betriebsstroms steht unter der Heizperiode 2025-01/)
  })
})

// Integrationsdurchsicht Geld: Beim Ändern rechnet eine eingetragene enthaltene Steuer an Abzug und Betriebsstrom im
// Verhältnis neuer zu alter Betrag mit (je Satz). Vorher blieb sie stehen: Für den Mieter mit Umsatzsteuer wanderte Netto
// zwischen Allgemeinstrom und Heizung, und war der neue Betrag kleiner als die alte Steuer, lehnte der Server ab.
async function mitSteuer(opened: OpenedDatabase): Promise<{ abzug: string; bs: string }> {
  await einrichten(opened)
  await opened.write((db) => createEntity(db, 'costItems', 'strom119', strom('strom119', '2025-01', { amountCents: 119000, inputVatCents: 19000 }).body))
  const erst = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom119', ownCents: 11900, basis: 'x' }, ids)) ?? assert.fail('keine Anlage')
  const bs = erst.heatingItem?.id ?? assert.fail('kein Betriebsstrom')
  await opened.write((db) => updateEntity(db, 'costItems', erst.deduction.id, { inputVatCents: -1900, inputVatByRate: [{ rate: 19, included: true, netCents: -10000, vatCents: -1900 }] }))
  await opened.write((db) => updateEntity(db, 'costItems', bs, { inputVatCents: 1900, inputVatByRate: [{ rate: 19, included: true, netCents: 10000, vatCents: 1900 }] }))
  return { abzug: erst.deduction.id, bs }
}
const steuer = async (opened: OpenedDatabase, id: string) => {
  const c = (await opened.read((db) => readCostItems(db))).find((x) => x.id === id) ?? assert.fail(`${id} fehlt`)
  return [c.amountCents, c.inputVatCents, c.inputVatByRate?.map((r) => [r.netCents, r.vatCents])]
}

test('Integrationsdurchsicht Geld: Ändern von 119 € auf 357 € rechnet die Steuer mit (−57 € / 57 €, je Satz)', async () => {
  await withDatabase(async (opened) => {
    const { abzug, bs } = await mitSteuer(opened)
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom119', ownCents: 35700, basis: 'y', replace: abzug }, ids))
    assert.deepEqual(await steuer(opened, abzug), [-35700, -5700, [[-30000, -5700]]])
    assert.deepEqual(await steuer(opened, bs), [35700, 5700, [[30000, 5700]]])
  })
})

test('Integrationsdurchsicht Geld: Ändern auf weniger als die alte Steuer (30 kWh → 11,90 €) rechnet sie anteilig, statt abzulehnen', async () => {
  await withDatabase(async (opened) => {
    const { abzug, bs } = await mitSteuer(opened)
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom119', billKwh: 3000, measuredKwh: 30, replace: abzug }, ids))
    assert.deepEqual(await steuer(opened, abzug), [-1190, -190, [[-1000, -190]]])
    assert.deepEqual(await steuer(opened, bs), [1190, 190, [[1000, 190]]])
  })
})

test('Integrationsdurchsicht Geld: ohne eingetragene Steuer bleibt sie beim Ändern leer', async () => {
  await withDatabase(async (opened) => {
    await einrichten(opened)
    const erst = await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 11900, basis: 'x' }, ids)) ?? assert.fail('keine Anlage')
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 35700, basis: 'y', replace: erst.deduction.id }, ids))
    assert.deepEqual(await steuer(opened, erst.deduction.id), [-35700, undefined, undefined])
  })
})

// Durchsicht der Nachbesserung, K3: Hängt das Ändern den Abzug an eine andere Stromrechnung, sagt das Verhältnis der alten
// Rechnung nichts über die Steuer der neuen. Sie wird geleert, der Hinweis fragt sie neu ab.
test('Durchsicht K3: Ändern auf eine andere Stromrechnung leert die enthaltene Steuer an Abzug und Betriebsstrom', async () => {
  await withDatabase(async (opened) => {
    const { abzug, bs } = await mitSteuer(opened)
    await opened.write((db) => bookOperatingPower(db, 'hp', { period: '2025-01', generalItemId: 'strom25', ownCents: 11900, basis: 'y', replace: abzug }, ids))
    assert.deepEqual(await steuer(opened, abzug), [-11900, undefined, undefined])
    assert.deepEqual(await steuer(opened, bs), [11900, undefined, undefined])
  })
})
