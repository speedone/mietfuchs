// Vorgänge, die rechnen und schreiben, bei krumm gespeicherten Tagen und Monaten (#1374): Sie rechnen wie beim richtigen
// Wert, brechen nicht ab, und was der Vorgang nicht ändert, bleibt gespeichert, wie es war, auch Unlesbares.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import type { OpenedDatabase } from '../src/db/open.ts'
import type { Database } from '../src/db/client.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { applyPeriodChange, previewPeriodChange } from '../src/db/periodChange.ts'
import { applyHeatingPeriodChange, previewHeatingPeriodChange } from '../src/db/heatingPeriodChange.ts'
import { applySeparate, openHeatingSplit, previewSeparate } from '../src/db/separateSettlement.ts'
import { createHeatingPlant, listHeatingPlants, removeHeatingPlant, replaceHeatingPlant, updateHeatingPlant } from '../src/db/heating.ts'
import { setUpSelf } from '../src/db/heatingSelf.ts'
import { depositStatements, moveToDeposit } from '../src/db/deposits.ts'
import { readBankState } from '../src/db/bank.ts'
import { placeAssessment, readAssessment, saveAssessment, uploadLinks } from '../src/db/assessments.ts'
import { parkingOverlaps } from '../src/db/parkingUnits.ts'
import { changeTenant, createEntity, patchCostItemIn, patchTenancyIn, updateEntity } from '../src/db/repository.ts'
import { readCostItems, readStock, readTenancies } from '../src/db/read.ts'
import { asStored, withReadableDays } from '../src/readableDays.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'

const TODAY = '2026-02-01'
const [PROPERTY, PLANT] = ['objekt-1', 'hp1']

async function house(db: Database): Promise<void> {
  for (const [id, name, areaM2] of [['u1', 'EG', 60], ['u2', 'OG', 40]] as const) await createEntity(db, 'units', id, { propertyId: PROPERTY, name, areaM2, participates: true })
  const steps = [{ from: '2024-01', monthlyCents: 20000 }, { from: '2025-07', monthlyCents: 30000 }, { from: '2025-10', monthlyCents: 40000 }]
  await createEntity(db, 'tenancies', 'alt', { unitId: 'u1', tenantName: 'Alt', persons: 1, start: '2024-01-01', end: '2025-09-30', prepayments: steps, baseRents: [{ from: '2024-01', monthlyCents: 50000 }] })
  await createEntity(db, 'tenancies', 'neu', { unitId: 'u1', tenantName: 'Neu', persons: 1, start: '2025-10-01', end: null, prepayments: [{ from: '2025-10', monthlyCents: 25000 }] })
  await createEntity(db, 'tenancies', 'og', { unitId: 'u2', tenantName: 'Oben', persons: 2, personHistory: [{ from: '2024-02-01', persons: 2 }], start: '2024-02-01', end: null, prepayments: steps, baseRents: [{ from: '2024-02', monthlyCents: 40000 }, { from: '2025-07', monthlyCents: 45000 }], prepaymentOverrides: { '2025-01': 300000 } })
  await createHeatingPlant(db, PLANT, PROPERTY, { energy: 'gas', method: 'manual', supply: 'central' })
  await createEntity(db, 'costItems', 'heiz', { propertyId: PROPERTY, period: '2025-01', category: HEATING_CATEGORY, description: 'Gas', amountCents: 200000, key: 'area', heatingPlantId: PLANT })
  await createEntity(db, 'costItems', 'steuer', { propertyId: PROPERTY, period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })
  await createEntity(db, 'meters', 'kw', { propertyId: PROPERTY, unitId: 'u1', name: 'KW', type: 'kaltwasser' })
  await createEntity(db, 'readings', 'r1', { meterId: 'kw', date: '2025-06-30', value: 5 })
  await createEntity(db, 'payments', 'p1', { tenancyId: 'og', date: '2025-07-03', amountCents: 75000 })
}
// Dieselben Werte, krumm geschrieben: Als Text stünden sie hinter 2025-10
const BENT = [
  `UPDATE tenancies SET start = '2025-10-1' WHERE id = 'neu'`, `UPDATE tenancies SET "end" = '2025-9-30' WHERE id = 'alt'`, `UPDATE tenancies SET start = '2024-2-1', "end" = '' WHERE id = 'og'`,
  `UPDATE prepayments SET "from" = '2025-7' WHERE "from" = '2025-07'`, `UPDATE base_rents SET "from" = '2025-7' WHERE "from" = '2025-07'`, `UPDATE person_history SET "from" = '2024-2-1' WHERE tenancy_id = 'og'`,
  `UPDATE readings SET date = '2025-6-30'`, `UPDATE payments SET date = '2025-7-3'`,
]
// Was niemand lesen kann; gerechnet wird ohne
const UNREADABLE = [`INSERT INTO prepayments (tenancy_id, "from", monthly_cents) VALUES ('og', 'Sommer', 99900)`, `UPDATE heating_plants SET capture_installed_on = 'alt'`]

async function stock(bent: boolean, work: (o: OpenedDatabase) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-krumm-'))
  const o = await openFreshDatabase(dir)
  try {
    await o.write(house)
    if (bent) await o.write(async (db) => { for (const line of [...BENT, ...UNREADABLE]) await db.run(sql.raw(line)) })
    await work(o)
  } finally {
    o.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
// Dasselbe an beiden Beständen
async function both<T>(work: (o: OpenedDatabase, bent: boolean) => Promise<T>): Promise<T> {
  const out: T[] = []
  for (const bent of [false, true]) await stock(bent, async (o) => { out.push(await work(o, bent)) })
  assert.deepEqual(out[1], out[0])
  return out[0] ?? assert.fail('kein Ergebnis')
}
const tenancyIn = async (o: OpenedDatabase, id: string) => (await o.read(readTenancies)).find((t) => t.id === id) ?? assert.fail(id)
const keepsDays = async (o: OpenedDatabase): Promise<void> => {
  const [alt, neu, og] = [await tenancyIn(o, 'alt'), await tenancyIn(o, 'neu'), await tenancyIn(o, 'og')]
  assert.deepEqual([alt.end, neu.start, og.start, og.personHistory?.[0]?.from], ['2025-9-30', '2025-10-1', '2024-2-1', '2024-2-1'])
}
// Was gerechnet wird: der gelesene Bestand, ohne die Hinweise zu den krummen Werten
const computed = async (o: OpenedDatabase) => {
  const s = await o.read(readStock)
  return { tenancies: s.tenancies.map((t) => ({ id: t.id, start: t.start, end: t.end, prepayments: t.prepayments, heatingPrepayments: t.heatingPrepayments, overrides: t.prepaymentOverrides, baseRents: t.baseRents })), items: s.costItems }
}

test('Wechsel des Abrechnungszeitraums: Vorschau und Ausführung wie beim richtigen Datum, krumme Werte bleiben gespeichert', async () => {
  const rules = { startMonth: 7, changes: [] }
  await both(async (o, bent) => {
    const preview = await o.read((db) => previewPeriodChange(db, PROPERTY, rules, TODAY)) ?? assert.fail('keine Vorschau')
    let n = 0
    const answers = {
      understood: true, token: preview.token, groups: Object.fromEntries(preview.groups.map((g) => [g.id, g.suggested || 'split'])),
      overrides: Object.fromEntries(preview.overrides.map((x) => [x.tenancyId, Object.fromEntries(x.ask.map((a) => [a.period, null]))])),
    }
    const done = await o.write((db) => applyPeriodChange(db, PROPERTY, rules, answers, () => `n${++n}`, TODAY))
    assert.ok(done !== null && !('error' in done), JSON.stringify(done).slice(0, 400))
    if (bent) await keepsDays(o)
    return { preview: { ...preview, token: '' }, after: await computed(o) }
  })
})

test('Eigene Heizperiode: Vorschau und Ausführung wie beim richtigen Datum', async () => {
  const rules = { startMonth: 5, changes: [] }
  await both(async (o, bent) => {
    const preview = await o.read((db) => previewHeatingPeriodChange(db, PLANT, rules, TODAY)) ?? assert.fail('keine Vorschau')
    const groups = Object.fromEntries(preview.groups.map((g) => [g.from, g.suggested]))
    await o.write((db) => applyHeatingPeriodChange(db, PLANT, rules, { understood: true, token: preview.token, groups }, TODAY))
    if (bent) await keepsDays(o)
    return { preview: { ...preview, token: '' }, after: await computed(o) }
  })
})

test('Vorauszahlung für die Heizung abteilen und wieder zusammenführen: gleiche Beträge, frühere und unlesbare Stufen bleiben', async () => {
  await both(async (o, bent) => {
    const start = { separate: true, month: '2025-01' }
    const preview = await o.read((db) => previewSeparate(db, PLANT, start, TODAY)) ?? assert.fail('keine Vorschau')
    const steps = Object.fromEntries(preview.steps.map((x) => [x.tenancyId, Object.fromEntries(x.rows.map((r) => [r.from, 5000]))]))
    const overrides = Object.fromEntries((preview.overrides ?? []).map((x) => [x.tenancyId, {}]))
    const done = await o.write((db) => applySeparate(db, PLANT, { ...start, answers: { steps, overrides, token: preview.token } }, TODAY))
    assert.ok(done !== null && !('error' in done), JSON.stringify(done).slice(0, 600))
    const split = await o.read((db) => openHeatingSplit(db, PLANT, TODAY))
    const after = await computed(o)
    if (bent) {
      await keepsDays(o)
      const kept = (await tenancyIn(o, 'og')).prepayments
      assert.ok(kept.some((e) => e.from === 'Sommer' && e.monthlyCents === 99900), JSON.stringify(kept))
      assert.ok(kept.some((e) => e.from === '2024-01'), 'die Stufe davor')
    }
    return { preview: { ...preview, token: '' }, split, after }
  })
})

test('Kaution, Kontoauszug, Stellplätze: Auskünfte wie beim richtigen Datum', async () => {
  await both(async (o) => o.read(async (db) => ({
    deposits: await depositStatements(db, PROPERTY, TODAY), bank: (await readBankState(db, { monthlySollCents: () => null })).ctx.tenancies, parking: await parkingOverlaps(db),
  })))
})

test('Stufe eintragen und Position ändern mit dem gelesenen Stand: geschrieben wird nur die Änderung', async () => {
  await stock(true, async (o) => {
    const read = (await o.read(readStock)).tenancies.find((t) => t.id === 'og') as Parameters<typeof patchTenancyIn>[1]
    assert.deepEqual(read.baseRents.map((e) => e.from), ['2024-02', '2025-07'])
    await o.write((db) => db.transaction((tx) => patchTenancyIn(tx, read, { baseRents: [...read.baseRents, { from: '2026-03', monthlyCents: 50000 }] })))
    const og = await tenancyIn(o, 'og')
    assert.deepEqual([og.start, og.baseRents.map((e) => e.from).sort()], ['2024-2-1', ['2024-02', '2025-7', '2026-03']])
    assert.deepEqual(og.prepayments.map((e) => e.from).sort(), ['2024-01', '2025-10', '2025-7', 'Sommer'])
    // Dieselbe Stufe geändert ersetzt die krumme
    await o.write((db) => db.transaction((tx) => patchTenancyIn(tx, read, { baseRents: [{ from: '2024-02', monthlyCents: 40000 }, { from: '2025-07', monthlyCents: 46000 }] })))
    assert.deepEqual((await tenancyIn(o, 'og')).baseRents, [{ from: '2024-02', monthlyCents: 40000 }, { from: '2025-07', monthlyCents: 46000 }])

    await o.write((db) => db.run(sql.raw(`UPDATE cost_items SET paid_on = '2025-02-30' WHERE id = 'steuer'`)))
    const item = (await o.read(readStock)).costItems.find((c) => c.id === 'steuer') as Parameters<typeof patchCostItemIn>[1]
    assert.equal(item.paidOn, '2025-03-02')
    await o.write((db) => db.transaction((tx) => patchCostItemIn(tx, item, { amountCents: 61000 })))
    const saved = (await o.read(readCostItems)).find((c) => c.id === 'steuer')
    assert.deepEqual([saved?.amountCents, saved?.paidOn], [61000, '2025-02-30'])
  })
})

test('Heizanlage ändern, selbst abrechnen, Mieterwechsel: ein krummer Tag hält nichts auf und bleibt stehen', async () => {
  await stock(true, async (o) => {
    const plant = async () => (await o.read((db) => listHeatingPlants(db, PROPERTY))).find((p) => p.id === PLANT)
    assert.equal((await plant())?.captureInstalledOn, 'alt', 'das Formular zeigt den gespeicherten Wert')
    await o.write((db) => updateHeatingPlant(db, PLANT, { name: 'Keller' }))
    assert.deepEqual([(await plant())?.name, (await plant())?.captureInstalledOn], ['Keller', 'alt'])
    let n = 0
    const self = await o.write((db) => setUpSelf(db, PLANT, { period: '2025-01', capture: 'heatMeter', insulationRule: 'notApplies', hotWater: 'none', heatConsumptionPct: 70, items: [{ id: 'heiz', heatingPart: 'fuel', heatingTarget: 'heating' }] }, TODAY, () => `z${++n}`))
    assert.equal(self?.converted, 1)
    assert.equal((await plant())?.captureInstalledOn, 'alt')
    await o.write((db) => updateHeatingPlant(db, PLANT, { captureInstalledOn: null }))
    assert.equal((await plant())?.captureInstalledOn, null, 'berichtigen geht')

    await assert.rejects(o.write((db) => changeTenant(db, PROPERTY, 'neu', { end: '2025-09-15' }, () => 'x')), /vor dem Einzug/)
    await o.write((db) => changeTenant(db, PROPERTY, 'neu', { end: '2026-01-31' }, () => 'x'))
    const neu = await tenancyIn(o, 'neu')
    assert.deepEqual([neu.start, neu.end], ['2025-10-1', '2026-01-31'])
    // Auszug vor dem krumm gespeicherten Einzug
    await assert.rejects(o.write((db) => updateEntity(db, 'tenancies', 'og', { end: '2024-01-15' })), /liegt vor dem Einzug/)
  })
})

test('Kesseltausch bei krummem letztem Betriebstag der Vorgängerin und asStored ohne krumme Werte', async () => {
  await stock(true, async (o) => {
    const done = await o.write((db) => replaceHeatingPlant(db, PLANT, 'hp2', { date: '2026-01-01', energy: 'oil' }))
    assert.ok(done)
    await o.write((db) => db.run(sql.raw(`UPDATE heating_plants SET ends_on = '2025-12-31T00:00' WHERE id = '${PLANT}'`)))
    await o.write((db) => updateHeatingPlant(db, 'hp2', { name: 'Neu' }))
    const plants = await o.read((db) => listHeatingPlants(db, PROPERTY))
    assert.deepEqual(plants.map((p) => [p.id, p.endsOn]), [[PLANT, '2025-12-31T00:00'], ['hp2', null]])
    await o.write((db) => replaceHeatingPlant(db, 'hp2', 'hp3', { date: '2026-02-01', energy: 'oil' }))
    assert.match(JSON.stringify(await o.write((db) => removeHeatingPlant(db, 'hp2'))), /ab dem 1\. Januar 2026|01\.01\.2026/)
  })
  const t = { id: 't', start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 1 }] }
  assert.equal(asStored('tenancies', t, t), t)
  const bent = { ...t, start: '2024-1-1' }
  const [read] = withReadableDays({ tenancies: [bent] }).source.tenancies
  assert.deepEqual(asStored('tenancies', bent, read ?? t), bent)
  assert.equal(asStored('tenancies', bent, { ...bent, start: '2024-03-01' }).start, '2024-03-01')
})

test('Auswertung eines Belegs mit krummem Leistungszeitraum: gleiche Zeiträume, das Umziehen schreibt die Tage nicht um', async () => {
  await both(async (o, bent) => {
    await o.write((db) => saveAssessment(db, {
      file: 'r.pdf', propertyId: PROPERTY, year: 2025, requestedYear: 2025, detectedYear: 2025, vendor: 'Werk', invoiceDate: '2026-01-05', totalGrossCents: 1000,
      amountsAdjusted: null, laborFromTotal: false, byPayment: false, paidOn: null, serviceFrom: '2025-07-01', serviceTo: '2026-06-30', lines: [],
    }, { id: 'a1', now: '2026-01-06T00:00:00Z' }))
    if (bent) await o.write((db) => db.run(sql.raw(`UPDATE assessments SET service_from = '2025-7-1', service_to = '30.06.2026', invoice_date = '2026-1-5'`)))
    const before = [...await o.read(uploadLinks)]
    assert.equal(await o.write((db) => placeAssessment(db, 'a1', { year: 2026 })), 'ok')
    if (bent) assert.deepEqual(await o.read((db) => db.all(sql.raw('SELECT service_from, service_to, invoice_date FROM assessments'))), [['2025-7-1', '30.06.2026', '2026-1-5']])
    return { before, after: [...await o.read(uploadLinks)], record: await o.read((db) => readAssessment(db, 'a1')) }
  })
})

test('Unlesbarer Einzug: jeder Vorgang rechnet oder sagt es in einem Satz, keiner bricht mit einem Programmfehler ab', async () => {
  await stock(true, async (o) => {
    await o.write((db) => db.run(sql.raw(`UPDATE tenancies SET start = 'Frühjahr' WHERE id = 'og'`)))
    const steps: [string, (db: Database) => Promise<unknown>][] = [
      ['Zeitraum', (db) => previewPeriodChange(db, PROPERTY, { startMonth: 7, changes: [] }, TODAY)],
      ['Heizperiode', (db) => previewHeatingPeriodChange(db, PLANT, { startMonth: 5, changes: [] }, TODAY)],
      ['Abteilen', (db) => previewSeparate(db, PLANT, { separate: true, month: '2025-01' }, TODAY)],
      ['Kaution', (db) => depositStatements(db, PROPERTY, TODAY)],
      ['Kontoauszug', (db) => readBankState(db, { monthlySollCents: () => null })],
      ['Stellplätze', parkingOverlaps],
    ]
    const failed: string[] = []
    for (const [name, step] of steps) await o.read(step).catch((e: unknown) => { if (!(e instanceof Error && 'status' in e)) failed.push(`${name}: ${String(e)}`) })
    assert.deepEqual(failed, [])
    assert.equal((await tenancyIn(o, 'og')).start, 'Frühjahr')
  })
})

test('Zahlung als Kaution umbuchen: die neue Buchung trägt den gelesenen Tag', async () => {
  await stock(true, async (o) => {
    assert.equal((await o.write((db) => moveToDeposit(db, 'p1', () => 'd1')))?.date, '2025-07-03')
  })
})
