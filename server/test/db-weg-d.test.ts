// Getrennte Heizkostenabrechnung ein- und ausschalten (Heizung PR 5, Entwurf 3.1, Testfälle B1/C1,
// C2/D2, C3, C4, D1 Fall 1 und 2, R-g aus 12.2, Review Focus 3).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import type { Database } from '../src/db/client.ts'
import { applySeparate, previewSeparate } from '../src/db/separateSettlement.ts'
import { closeSettlement, createEntity, findEntity, HeatingError, StaleTenancyError, updateEntity } from '../src/db/repository.ts'
import { tenancyStamp } from '../../shared/tenancyStamp.ts'
import { createHeatingPlant, listHeatingPlants, replaceHeatingPlant, updateHeatingPlant } from '../src/db/heating.ts'
import { previewHeatingPeriodChange } from '../src/db/heatingPeriodChange.ts'
import { readStock } from '../src/db/read.ts'
import { closedHeatingSettlements, heatingPlants } from '../src/db/schema.ts'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { heatingSnapshotFor, snapshotFor } from '../src/snapshot.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { CALENDAR_RULES, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import type { SeparatePreview } from '../../shared/types.ts'
import { formatZeroStand } from '../testing/frozenStands.ts'

const TODAY = '2026-10-05'
const MAI = { startMonth: 5, changes: [] }

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-weg-d-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

const fieldOf = (entity: unknown, key: string): unknown =>
  entity !== null && typeof entity === 'object' ? Reflect.get(entity, key) : undefined

// Ein Haus im Kalenderjahr, die Anlage rechnet Mai bis April ab. Die Abrechnung 2024 enthält
// 4.100 € Heizkosten von 10.000 € (41 %, Testfall B1).
async function haus(db: Database, tenancy: Record<string, unknown>): Promise<void> {
  await createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true })
  await createEntity(db, 'tenancies', 't1', { unitId: 'u1', tenantName: 'Müller', persons: 1, start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 30000 }], ...tenancy })
  await createHeatingPlant(db, 'hp1', 'objekt-1', { energy: 'gas', method: 'service' })
  await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, 'hp1'))
  await createEntity(db, 'costItems', 'gs2024', { propertyId: 'objekt-1', period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer 2024', amountCents: 590000, key: 'area' })
  await createEntity(db, 'costItems', 'h2023', { propertyId: 'objekt-1', period: '2023-05', category: HEATING_CATEGORY, description: 'Messdienst 2023/2024', amountCents: 410000, key: 'area', heatingPlantId: 'hp1', taxYear: 2024 })
  await createEntity(db, 'costItems', 'h2025', { propertyId: 'objekt-1', period: '2025-05', category: HEATING_CATEGORY, description: 'Messdienst 2025/2026', amountCents: 150000, key: 'area', heatingPlantId: 'hp1', taxYear: 2026 })
}

const preview = async (opened: OpenedDatabase, body: unknown, today = TODAY): Promise<SeparatePreview> =>
  (await opened.read((db) => previewSeparate(db, 'hp1', body, today))) ?? assert.fail('keine Anlage')
// Mit der Marke der eben erstellten Vorschau, wie die Oberfläche es schickt (wie beim Wechsel des Zeitraums).
const apply = async (opened: OpenedDatabase, body: Record<string, unknown>) => {
  const { answers, ...rest } = body
  const { token } = await preview(opened, rest)
  return opened.write((db) => applySeparate(db, 'hp1', { ...rest, answers: { ...(answers ?? {}), token } }, TODAY))
}
const ein = (opened: OpenedDatabase, month: string, steps: Record<string, number>, extra: Record<string, unknown> = {}) =>
  apply(opened, { separate: true, month, answers: { steps: { t1: steps }, ...extra } })
const tenancyField = async (opened: OpenedDatabase, key: string) => fieldOf(await opened.read((db) => findEntity(db, 'tenancies', 't1')), key)
const schliessen = (opened: OpenedDatabase, period: string) =>
  opened.write((db) => closeSettlement(db, { id: `s${period}`, propertyId: 'objekt-1', period: periodKey(period), closedAt: '2026-03-01', sentAt: null, settlement: formatZeroStand({}) }))
const abrechnung = async (opened: OpenedDatabase, key: string) => {
  const stock = await opened.read(readStock)
  return computeSettlement(snapshotFor(stock, 'objekt-1', periodOfKey(CALENDAR_RULES, periodKey(key)) ?? assert.fail(key)))
}
const heizkosten = async (opened: OpenedDatabase, key: string) => {
  const stock = await opened.read(readStock)
  return computeSettlement(heatingSnapshotFor(stock, 'objekt-1', 'hp1', periodOfKey(MAI, periodKey(key)) ?? assert.fail(key)) ?? assert.fail('keine Anlage'))
}
const mieter = (s: { statements: { tenancyId: string; prepaymentCents: number; prepaymentNote?: string }[] }) =>
  s.statements.find((x) => x.tenancyId === 't1') ?? assert.fail('t1 fehlt')

test('B1/C1: Jede Stufe ab X wird geteilt, vorbelegt mit 41 %; das Mietkonto bleibt bei 300 und 330 €', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }, { from: '2026-01', monthlyCents: 33000 }] }))
    const v = await preview(opened, { separate: true, month: '2025-05' })
    assert.deepEqual([v.way, v.month, v.share], ['separate', '2025-05', { permille: 410, source: 'Abrechnung 2024: Heizkosten 4.100,00 € von 10.000,00 €' }])
    assert.deepEqual(v.steps, [{ tenancyId: 't1', tenantName: 'Müller', rows: [{ from: '2025-05', totalCents: 30000, heatingCents: 12300 }, { from: '2026-01', totalCents: 33000, heatingCents: 13500 }] }])
    assert.deepEqual(v.deadlines, [
      { period: '2025-05', label: '2025/2026', deadline: '2027-04-30', passed: false },
      { period: '2026-05', label: '2026/2027', deadline: '2028-04-30', passed: false },
    ])
    const ohne = await apply(opened, { separate: true, month: '2025-05' })
    assert.ok(ohne && 'error' in ohne)
    assert.match(ohne.error, /Müller: Heizanteil ab 05\/2025 eintragen/)
    const r = await ein(opened, '2025-05', { '2025-05': 12300, '2026-01': 13500 })
    assert.ok(r && 'plant' in r)
    assert.deepEqual([r.plant.separateSettlement, r.plant.separateSpans], [true, [{ from: '2025-05', until: null }]])
    assert.deepEqual(await tenancyField(opened, 'prepayments'), [{ from: '2025-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }, { from: '2026-01', monthlyCents: 19500 }])
    assert.deepEqual(await tenancyField(opened, 'heatingPrepayments'), [{ from: '2025-05', monthlyCents: 12300 }, { from: '2026-01', monthlyCents: 13500 }])
    const stock = await opened.read(readStock)
    for (const [year, soll] of [[2025, 30000], [2026, 33000]] as const) {
      const row = rentLedger(snapshotFor(stock, 'objekt-1', calendarYearPeriod(year))).rows[0] ?? assert.fail('keine Zeile')
      assert.deepEqual(row.months.map((m) => m.sollCents), Array(12).fill(soll), `Soll ${year}`)
    }
  })
})

test('C2/D2: Jahreskorrektur 2026 über 3.300 € neu erfasst; 876 € vorläufig für Mai–Dezember 2026, angerechnet 1.368 €', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { prepaymentOverrides: { '2026-01': 330000 } }))
    const v = await preview(opened, { separate: true, month: '2026-01' })
    assert.deepEqual(v.overrides, [{
      tenancyId: 't1', tenantName: 'Müller', period: '2026-01', label: '2026', cents: 330000,
      asks: [
        { kind: 'total', period: '2026-01', label: '2026', months: '01–12/2026' },
        { kind: 'heating', period: '2025-05', label: '2025/2026', months: '01–04/2026' },
      ],
      remainder: { period: '2026-05', label: '2026/2027', months: '05–12/2026' },
    }])
    const r = await ein(opened, '2026-01', { '2026-01': 12300 }, { totals: { t1: { '2026-01': 212400 } }, overrides: { t1: { '2025-05': 30000 } } })
    assert.ok(r && 'plant' in r)
    assert.deepEqual(await tenancyField(opened, 'heatingPrepaymentOverrides'), [
      { plantId: 'hp1', period: '2025-05', cents: 30000, provisional: false, fromMonth: null, toMonth: null },
      { plantId: 'hp1', period: '2026-05', cents: 87600, provisional: true, fromMonth: '2026-05', toMonth: '2026-12' },
    ])
    assert.equal(mieter(await heizkosten(opened, '2026-05')).prepaymentCents, 136800)
    assert.equal(mieter(await heizkosten(opened, '2025-05')).prepaymentCents, 30000)
    assert.equal(mieter(await abrechnung(opened, '2026-01')).prepaymentCents, 212400)
  })
})

// Durchsicht #311, S1: Die Rückfragen zählten die Monate nach der alten Monatserster-Regel. Bei
// Einzug am 15.01.2026 fehlte der angebrochene Januar in der Rückfrage, die Abrechnung rechnete ihn
// aber anteilig aus der Staffel an. Jetzt gilt dieselbe Monatsregel wie in calc.ts.
test('C2 bei Einzug am 15.01.: der angebrochene Januar steht in den Rückfragen (#311)', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2026-01-15', prepayments: [{ from: '2026-01', monthlyCents: 30000 }], prepaymentOverrides: { '2026-01': 330000 } }))
    const v = await preview(opened, { separate: true, month: '2026-01' })
    assert.deepEqual(v.overrides.map((o) => [o.asks.map((a) => [a.kind, a.period, a.months]), o.remainder?.months]), [[
      [['total', '2026-01', '01–12/2026'], ['heating', '2025-05', '01–04/2026']],
      '05–12/2026',
    ]])
  })
})

test('C2: Beträge über der Jahreskorrektur werden abgelehnt', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { prepaymentOverrides: { '2026-01': 330000 } }))
    const r = await ein(opened, '2026-01', { '2026-01': 12300 }, { totals: { t1: { '2026-01': 300000 } }, overrides: { t1: { '2025-05': 40000 } } })
    assert.ok(r && 'error' in r)
    assert.match(r.error, /übersteigen die Jahreskorrektur 2026 \(3\.300,00 €\)/)
  })
})

test('C3: Nach dem Abschluss von 2025 frühestens ab 01/2026; 2025/2026 rechnet dann vier Monate an', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await schliessen(opened, '2025-01')
    const vorgabe = await preview(opened, { separate: true })
    assert.deepEqual([vorgabe.month, vorgabe.earliestMonth], ['2026-05', '2026-01'])
    const frueh = await preview(opened, { separate: true, month: '2025-05' })
    assert.deepEqual(frueh.blocked, ['Die Vorauszahlungen bis Dezember 2025 sind in der abgeschlossenen Abrechnung 2025 angerechnet. Öffnen Sie sie wieder, wenn Sie früher beginnen wollen.'])
    const abgelehnt = await ein(opened, '2025-05', { '2025-05': 12300 })
    assert.ok(abgelehnt && 'error' in abgelehnt)
    const r = await ein(opened, '2026-01', { '2026-01': 12300 })
    assert.ok(r && 'plant' in r)
    const a = mieter(await heizkosten(opened, '2025-05'))
    assert.deepEqual([a.prepaymentCents, a.prepaymentNote], [4 * 12300, 'Die Vorauszahlungen Mai bis Dezember 2025 sind in der Abrechnung 2025 angerechnet.'])
  })
})

test('C4: Ausschalten ohne Abschluss führt die Staffeln ab W zusammen; ohne Zusammenführen rechnet P beide an', async () => {
  for (const merge of [true, false]) {
    await withDatabase(async (opened) => {
      await opened.write((db) => haus(db, {}))
      await ein(opened, '2025-05', { '2025-05': 12300 })
      const v = await preview(opened, { separate: false })
      assert.deepEqual([v.until, v.earliestUntil, v.keep], ['2025-05', '2025-05', []])
      assert.deepEqual(v.merge, [{ tenancyId: 't1', tenantName: 'Müller', rows: [{ from: '2025-05', prepaymentCents: 30000 }] }])
      const r = await apply(opened, { separate: false, answers: { merge } })
      assert.ok(r && 'plant' in r)
      assert.deepEqual([r.plant.separateSettlement, r.plant.separateSpans], [false, []])
      assert.deepEqual(await tenancyField(opened, 'heatingPrepayments'), merge ? undefined : [{ from: '2025-05', monthlyCents: 12300 }])
      assert.equal(mieter(await abrechnung(opened, '2025-01')).prepaymentCents, 12 * 30000, `merge ${merge}`)
    })
  }
})

test('D1 Fall 1: P 2025 abgeschlossen, Ausschalten wirkt ab 2026/2027; 2025/2026 rechnet zwölf Monate an', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await schliessen(opened, '2025-01')
    const v = await preview(opened, { separate: false })
    assert.deepEqual([v.until, v.keep.map((k) => [k.period, k.deadline])], ['2026-05', [['2025-05', '2027-04-30']]])
    const frueh = await preview(opened, { separate: false, until: '2025-05' })
    assert.match(frueh.blocked.join(' '), /Die Heizperiode 2025\/2026 hat Monate in der abgeschlossenen Abrechnung 2025\. Sie bleiben eigene Heizkostenabrechnungen/)
    const r = await apply(opened, { separate: false, answers: {} })
    assert.ok(r && 'plant' in r)
    assert.deepEqual(r.plant.separateSpans, [{ from: '2025-05', until: '2026-05' }])
    assert.equal(mieter(await heizkosten(opened, '2025-05')).prepaymentCents, 12 * 12300)
    assert.equal(mieter(await abrechnung(opened, '2026-01')).prepaymentCents, 12 * 17700 + 8 * 12300)
  })
})

test('Integrationsdurchsicht 0.13.0 (#435): endet Weg d nach P, heißt der Vorschlag von P ohne Heizung', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await schliessen(opened, '2025-01')
    const r = await apply(opened, { separate: false, answers: { merge: true } })
    assert.ok(r && 'plant' in r)
    await opened.write((db) => createEntity(db, 'costItems', 'gs2026', { propertyId: 'objekt-1', period: '2026-01', category: 'Grundsteuer', description: 'Grundsteuer 2026', amountCents: 600000, key: 'area' }))
    // P 2026 enthält die Heizperiode 2025/2026 nicht (getrennt), 2026/2027 endet erst 2027: Der Vorschlag ist ohne Heizung.
    const p2026 = await abrechnung(opened, '2026-01')
    assert.deepEqual(p2026.separateHeating?.map((h) => h.period.key), ['2025-05'])
    assert.equal(p2026.statements.find((st) => st.tenancyId === 't1')?.suggestedMonthlyCents, 50000)
    assert.equal(p2026.suggestionWithoutHeating, true)
  })
})

test('D1 Fall 2: Heizkostenabrechnung 2025/2026 abgeschlossen; ihre Positionen kommen nicht in P 2026', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await opened.write((db) => db.insert(closedHeatingSettlements).values({ id: 'z', plantId: 'hp1', period: periodKey('2025-05'), closedAt: '2026-06-01', sentAt: null, settlement: {} }))
    const frueh = await preview(opened, { separate: false, until: '2025-05' })
    assert.match(frueh.blocked.join(' '), /Die Heizkostenabrechnung 2025\/2026 ist abgeschlossen/)
    const r = await apply(opened, { separate: false, answers: {} })
    assert.ok(r && 'plant' in r)
    const p2026 = await abrechnung(opened, '2026-01')
    assert.deepEqual(mieter({ statements: p2026.statements }).prepaymentCents, 12 * 17700 + 8 * 12300)
    assert.equal(p2026.statements.flatMap((s) => s.rows).some((row) => row.costItemId === 'h2025'), false)
  })
})

test('Wieder einschalten nach dem Ausschalten: die frühere Spanne bleibt, kein Monat doppelt (Review Focus 3)', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await schliessen(opened, '2025-01')
    await apply(opened, { separate: false, answers: {} })
    const zuFrueh = await preview(opened, { separate: true, month: '2026-01' })
    assert.deepEqual(zuFrueh.blocked, ['Bis April 2026 gilt die frühere getrennte Heizkostenabrechnung. Wählen Sie einen Beginn ab Mai 2026.'])
    const r = await ein(opened, '2026-05', { '2026-05': 12300 })
    assert.ok(r && 'plant' in r)
    assert.deepEqual(r.plant.separateSpans, [{ from: '2025-05', until: '2026-05' }, { from: '2026-05', until: null }])
    assert.equal(mieter(await heizkosten(opened, '2025-05')).prepaymentCents, 12 * 12300)
    assert.equal(mieter(await heizkosten(opened, '2026-05')).prepaymentCents, 12 * 12300)
    // P 2026 rechnet keinen Monat der Heizstaffel an: Januar bis April gehören 2025/2026, Mai bis Dezember 2026/2027.
    assert.equal(mieter(await abrechnung(opened, '2026-01')).prepaymentCents, 12 * 17700)
  })
})

test('R-g: Die Vorschau nennt eine abgelaufene Frist', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    const v = await preview(opened, { separate: true, month: '2025-05' }, '2027-06-01')
    assert.deepEqual(v.deadlines[0], { period: '2025-05', label: '2025/2026', deadline: '2027-04-30', passed: true })
  })
})

test('H = P: Einschalten teilt nur die Vorauszahlung, ohne Spanne und ohne neue Korrekturen (A3)', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, { prepaymentOverrides: { '2025-01': 350000 } })
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
    })
    const v = await preview(opened, { separate: true, month: '2025-01' })
    assert.deepEqual([v.way, v.overrides, v.deadlines], ['samePeriod', [], []])
    const r = await ein(opened, '2025-01', { '2025-01': 12300 })
    assert.ok(r && 'plant' in r)
    assert.deepEqual([r.plant.separateSettlement, r.plant.separateSpans], [true, []])
    assert.equal((await opened.read((db) => listHeatingPlants(db, 'objekt-1')))[0]?.separateSettlement, true)
  })
})

// #704: Bei gleichem Zeitraum lässt sich erneut aufteilen (etwa für ein neues Mietverhältnis ohne Heizstaffel). Die Vorschau
// schlägt dann für eine schon geteilte Stufe ihren Heizanteil vor, nicht wieder den Anteil der letzten Abrechnung; sonst
// überschriebe ein unbesehenes „Speichern“ die vereinbarte Heizvorauszahlung.
test('H = P, erneut aufteilen: eine schon geteilte Stufe behält ihren Heizanteil als Vorschlag, eine ungeteilte bekommt den Anteil', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
      await createEntity(db, 'costItems', 'h2024', { propertyId: 'objekt-1', period: '2024-01', category: HEATING_CATEGORY, description: 'Messdienst 2024', amountCents: 410000, key: 'area', heatingPlantId: 'hp1' })
    })
    const r = await ein(opened, '2025-01', { '2025-01': 10000 })
    assert.ok(r && 'plant' in r)
    await opened.write((db) => createEntity(db, 'tenancies', 't2', { unitId: 'u1', tenantName: 'Neu', persons: 1, start: '2026-06-01', prepayments: [{ from: '2026-06', monthlyCents: 20000 }] }))
    const v = await preview(opened, { separate: true, month: '2025-01' })
    assert.equal(v.way, 'samePeriod')
    assert.ok(v.share, 'der Anteil der letzten Abrechnung ist bekannt')
    assert.deepEqual(v.steps.map((s) => [s.tenantName, s.rows]), [
      ['Müller', [{ from: '2025-01', totalCents: 30000, heatingCents: 10000 }]],
      ['Neu', [{ from: '2026-06', totalCents: 20000, heatingCents: Math.round((20000 * v.share.permille) / 1000 / 100) * 100 }]],
    ])
    const again = await opened.write((db) => applySeparate(db, 'hp1', { separate: true, month: '2025-01', answers: { steps: { t1: { '2025-01': 10000 }, t2: { '2026-06': 8000 } }, token: v.token } }, TODAY))
    assert.ok(again && 'plant' in again)
    const t2 = await opened.read((db) => findEntity(db, 'tenancies', 't2'))
    assert.deepEqual([fieldOf(t2, 'prepayments'), fieldOf(t2, 'heatingPrepayments')], [[{ from: '2026-06', monthlyCents: 12000 }], [{ from: '2026-06', monthlyCents: 8000 }]])
    const t1 = await opened.read((db) => findEntity(db, 'tenancies', 't1'))
    assert.deepEqual(fieldOf(t1, 'heatingPrepayments'), [{ from: '2025-01', monthlyCents: 10000 }])
  })
})

// Durchsicht von #704, K1: Erneut aufteilen ab einem späteren Monat schrieb in beide Staffeln eine zweite Stufe mit
// demselben Betrag; im Mietverhältnis sah das nach einer Änderung aus und wuchs mit jedem Durchgang.
test('H = P, erneut aufteilen ab einem späteren Monat: keine Stufe, die nur den Betrag der vorigen wiederholt', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
    })
    assert.ok('plant' in ((await ein(opened, '2025-01', { '2025-01': 12000 })) ?? {}))
    assert.ok('plant' in ((await ein(opened, '2026-01', { '2026-01': 12000 })) ?? {}))
    assert.deepEqual([await tenancyField(opened, 'prepayments'), await tenancyField(opened, 'heatingPrepayments')],
      [[{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-01', monthlyCents: 18000 }], [{ from: '2025-01', monthlyCents: 12000 }]])
    // Eine wirkliche Änderung bleibt eine Stufe.
    assert.ok('plant' in ((await ein(opened, '2026-01', { '2026-01': 15000 })) ?? {}))
    assert.deepEqual([await tenancyField(opened, 'prepayments'), await tenancyField(opened, 'heatingPrepayments')],
      [[{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-01', monthlyCents: 18000 }, { from: '2026-01', monthlyCents: 15000 }], [{ from: '2025-01', monthlyCents: 12000 }, { from: '2026-01', monthlyCents: 15000 }]])
  })
})

// Durchsicht von #704, K2: Wer die Heizung als Pauschale oder in der Miete zahlt, hat keine Heizvorauszahlung; der Anteil
// der letzten Abrechnung ist für ihn kein Vorschlag.
test('H = P: ein Mietverhältnis mit Heizpauschale, Inklusivmiete oder eigenem Brennstoff ist mit 0 vorbelegt', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, { heatingModel: 'flatRate' })
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true })
      await createEntity(db, 'tenancies', 't2', { unitId: 'u2', tenantName: 'Selbst', persons: 1, start: '2024-01-01', heatingModel: 'selfSupply', prepayments: [{ from: '2024-01', monthlyCents: 10000 }] })
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
      await createEntity(db, 'costItems', 'h2024', { propertyId: 'objekt-1', period: '2024-01', category: HEATING_CATEGORY, description: 'Messdienst 2024', amountCents: 410000, key: 'area', heatingPlantId: 'hp1' })
    })
    const v = await preview(opened, { separate: true, month: '2025-01' })
    assert.ok(v.share)
    assert.deepEqual(v.steps.map((s) => [s.tenantName, s.rows]), [['Müller', [{ from: '2025-01', totalCents: 30000, heatingCents: 0 }]], ['Selbst', [{ from: '2025-01', totalCents: 10000, heatingCents: 0 }]]])
  })
})

// Durchsicht von #704, M4: Ohne Spanne heißt Ausschalten Zusammenführen. Mit `merge: false` blieben die Staffeln geteilt
// und die Abrechnung wies weiter getrennt aus, nur gab es danach keinen Weg mehr zurück.
test('H = P, zusammenführen: auch mit merge: false stehen danach wieder eine Staffel und kein getrennter Ausweis', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
    })
    assert.ok('plant' in ((await ein(opened, '2025-01', { '2025-01': 12000 })) ?? {}))
    const r = await apply(opened, { separate: false, month: '2025-01', answers: { merge: false } })
    assert.ok(r && 'plant' in r)
    assert.equal(r.plant.separateSettlement, false)
    assert.deepEqual([await tenancyField(opened, 'prepayments'), await tenancyField(opened, 'heatingPrepayments')],
      [[{ from: '2024-01', monthlyCents: 30000 }], undefined])
  })
})

// Nachprüfung von #704, B: Beginnt im Monat des Zusammenführens eine Heizstufe von 0 € und galt davor ein Betrag, wurde
// keine 0-Stufe geschrieben; der frühere Heizbetrag lebte wieder auf, zusätzlich zur zusammengeführten Staffel.
test('H = P, zusammenführen im Monat einer Heizstufe von 0 €: die Summe je Monat bleibt, der frühere Heizbetrag lebt nicht auf', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
    })
    assert.ok('plant' in ((await ein(opened, '2025-01', { '2025-01': 12000 })) ?? {}))
    assert.ok('plant' in ((await ein(opened, '2026-01', { '2026-01': 0 })) ?? {}))
    assert.deepEqual(await tenancyField(opened, 'heatingPrepayments'), [{ from: '2025-01', monthlyCents: 12000 }, { from: '2026-01', monthlyCents: 0 }])
    const summe = async (month: string) => {
      const p = await tenancyField(opened, 'prepayments'), h = await tenancyField(opened, 'heatingPrepayments')
      const rate = (list: unknown): number => (Array.isArray(list) ? list : []).reduce<number>((a, e) => (fieldOf(e, 'from') as string <= month ? Number(fieldOf(e, 'monthlyCents')) : a), 0)
      return rate(p) + rate(h)
    }
    const vorher = [await summe('2025-06'), await summe('2026-01'), await summe('2027-03')]
    assert.deepEqual(vorher, [30000, 30000, 30000])
    const r = await apply(opened, { separate: false, month: '2026-01', answers: {} })
    assert.ok(r && 'plant' in r)
    assert.deepEqual([await summe('2025-06'), await summe('2026-01'), await summe('2027-03')], vorher)
  })
})

// Integrationsdurchsicht Geld zu #704, K1: Die Invariante „Abrechnung = Mietkonto“ lief bisher nur über Weg d. Hier über
// die Schreibwege bei gleichem Zeitraum: aufteilen, erneut aufteilen mit anderem Heizanteil, zusammenführen, mit einem
// Mieterwechsel mitten im Monat. Nach jedem Schritt und für jedes Jahr gilt je Mietverhältnis: Was die Abrechnung an
// Vorauszahlung anrechnet, ist das Soll des Mietkontos (übrige und Heizung zusammen), und in jedem vollen Monat bleibt
// die Summe beider Staffeln, was sie vor dem Schritt war.
test('H = P, Aufteilen bis Zusammenführen: je Mietverhältnis und Jahr rechnet die Abrechnung an, was das Mietkonto als Soll führt', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, { end: '2025-06-17' })
      await db.update(heatingPlants).set({ periodStartMonth: null }).where(eq(heatingPlants.id, 'hp1'))
      await createEntity(db, 'tenancies', 't2', { unitId: 'u1', tenantName: 'Nach', persons: 2, start: '2025-06-18', prepayments: [{ from: '2025-06', monthlyCents: 27711 }, { from: '2026-04', monthlyCents: 29900 }] })
      for (const year of [2024, 2025, 2026]) {
        await createEntity(db, 'costItems', `hz${year}`, { propertyId: 'objekt-1', period: `${year}-01`, category: HEATING_CATEGORY, description: `Messdienst ${year}`, amountCents: 150000, key: 'area', heatingPlantId: 'hp1' })
      }
    })
    const summen = async (): Promise<Record<string, number[]>> => {
      const stock = await opened.read(readStock)
      const out: Record<string, number[]> = {}
      for (const year of [2024, 2025, 2026]) {
        const snapshot = snapshotFor(stock, 'objekt-1', calendarYearPeriod(year))
        const ledger = rentLedger(snapshot)
        for (const st of computeSettlement(snapshot).statements) {
          const row = ledger.rows.find((r) => r.tenancyId === st.tenancyId) ?? assert.fail(`Mietkonto ${year}: ${st.tenancyId} fehlt`)
          assert.equal(st.prepaymentCents, row.prepaymentYearCents + (row.heatingPrepaymentYearCents ?? 0), `${year}, ${st.tenantName}: Abrechnung gegen Mietkonto`)
          assert.equal(st.heatingPrepaymentCents ?? 0, row.heatingPrepaymentYearCents ?? 0, `${year}, ${st.tenantName}: Heizvorauszahlung`)
          // Nur volle Monate: Im angebrochenen Ein- oder Auszugsmonat rundet jede Staffel für sich (bis 1 ct, benannt).
          out[`${year}|${st.tenancyId}`] = row.months.filter((m) => m.share === undefined).map((m) => m.prepaymentCents + (m.heatingPrepaymentCents ?? 0))
        }
      }
      return out
    }
    const vorher = await summen()
    // Der Test prüft etwas: beide Mietverhältnisse in ihren Jahren, mit vollen Monaten.
    assert.deepEqual(Object.keys(vorher).sort(), ['2024|t1', '2025|t1', '2025|t2', '2026|t2'])
    assert.ok(Object.values(vorher).every((m) => m.length >= 5))
    const schritt = async (was: string, body: Record<string, unknown>) => {
      const r = await apply(opened, body)
      assert.ok(r && 'plant' in r, `${was}: ${r && 'error' in r ? r.error : 'keine Anlage'}`)
      assert.deepEqual(await summen(), vorher, `${was}: Summe je vollem Monat`)
    }
    await schritt('aufteilen ab 01/2025', { separate: true, month: '2025-01', answers: { steps: { t1: { '2025-01': 12300 }, t2: { '2025-06': 11100, '2026-04': 12000 } } } })
    await schritt('erneut aufteilen ab 01/2026', { separate: true, month: '2026-01', answers: { steps: { t2: { '2026-01': 9000, '2026-04': 14500 } } } })
    await schritt('zusammenführen ab 07/2026', { separate: false, month: '2026-07', answers: {} })
    await schritt('erneut aufteilen ab 03/2026', { separate: true, month: '2026-03', answers: { steps: { t2: { '2026-03': 10000, '2026-04': 10000, '2026-07': 13000 } } } })
    await schritt('zusammenführen ab 01/2025', { separate: false, month: '2025-01', answers: {} })
    assert.equal(await tenancyField(opened, 'heatingPrepayments'), undefined)
  })
})

test('Eine veraltete Vorschau schreibt nichts', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    const { token } = await preview(opened, { separate: true, month: '2025-05' })
    await opened.write((db) => createEntity(db, 'tenancies', 't2', { unitId: 'u1', tenantName: 'Neu', persons: 1, start: '2026-06-01', prepayments: [{ from: '2026-06', monthlyCents: 25000 }] }))
    const r = await opened.write((db) => applySeparate(db, 'hp1', { separate: true, month: '2025-05', answers: { steps: { t1: { '2025-05': 12300 } }, token } }, TODAY))
    assert.ok(r && 'error' in r)
    assert.match(r.error, /nicht mehr aktuell/)
    assert.deepEqual((await opened.read((db) => listHeatingPlants(db, 'objekt-1')))[0]?.separateSpans, [])
  })
})

test('Weg d mit Heizstaffel: Die Liste der versorgten Wohnungen ändert sich nicht still (Durchsicht von #231, Critical 1)', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'OG', areaM2: 40, participates: true })
      await createEntity(db, 'tenancies', 't2', { unitId: 'u2', tenantName: 'Schmidt', persons: 1, start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 30000 }] })
    })
    const v = await preview(opened, { separate: true, month: '2026-01' })
    const steps = Object.fromEntries(v.steps.map((s) => [s.tenancyId, Object.fromEntries(s.rows.map((r) => [r.from, 10000]))]))
    const r = await apply(opened, { separate: true, month: '2026-01', answers: { steps } })
    assert.ok(r && 'plant' in r, JSON.stringify(r))
    const abgelehnt = (e: unknown) => e instanceof HeatingError && e.status === 409 && /Schmidt/.test(e.message) && /Heizvorauszahlung/.test(e.message)
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp1', { units: [{ unitId: 'u1', heatedAreaM2: null }] })), abgelehnt)
    await assert.rejects(opened.write((db) => updateEntity(db, 'units', 'u2', { noConnection: ['waerme'] })), abgelehnt)
    assert.equal((await opened.read((db) => listHeatingPlants(db, 'objekt-1')))[0]?.units, null, 'nichts geschrieben')
    // Ohne Heizstaffel in der Wohnung darf die Liste sich ändern.
    await opened.write((db) => createEntity(db, 'units', 'u3', { propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true }))
    await opened.write((db) => updateEntity(db, 'units', 'u3', { noConnection: ['waerme'] }))
  })
})

test('Weg d mit Heizstaffel: ein Mietverhältnis wechselt nicht still zwischen versorgter und unversorgter Wohnung (Durchsicht von #231, Minor 5)', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, {})
      await createEntity(db, 'units', 'u2', { propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true, noConnection: ['waerme'] })
    })
    const v = await preview(opened, { separate: true, month: '2026-01' })
    const steps = Object.fromEntries(v.steps.map((s) => [s.tenancyId, Object.fromEntries(s.rows.map((r) => [r.from, 10000]))]))
    assert.ok(await apply(opened, { separate: true, month: '2026-01', answers: { steps } }))
    await assert.rejects(opened.write((db) => updateEntity(db, 'tenancies', 't1', { unitId: 'u2' })),
      (e: unknown) => e instanceof HeatingError && e.status === 409 && /Müller/.test(e.message))
  })
})

// Laienprobe B1: Das Formular des Mietverhältnisses war vor dem Einschalten geladen und schickt
// beim Speichern seinen alten Stand, also die ungeteilte Staffel und eine leere Heizstaffel. Ohne
// Marke ersetzte die Route beides, und die Aufteilung war ohne Meldung weg. Mit der Marke des
// geladenen Stands lehnt sie ab, und es bleibt, was das Aufteilen geschrieben hat.
test('Laienprobe B1: ein veraltetes Formular löscht die Heizstaffel nicht, sondern bekommt 409', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }] }))
    const geladen = await opened.read((db) => findEntity(db, 'tenancies', 't1'))
    if (!geladen || !('tenantName' in geladen) || !('prepayments' in geladen)) return assert.fail('t1 fehlt')
    await ein(opened, '2025-05', { '2025-05': 12300 })
    const veraltet = {
      tenantName: 'Müller', phone: '0171 1234567', start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 30000 }], heatingPrepayments: [], flatRates: [], baseRents: [],
      personHistory: [{ from: '2025-01-01', persons: 1 }],
      ifUnchanged: tenancyStamp(geladen),
    }
    await assert.rejects(
      opened.write((db) => updateEntity(db, 'tenancies', 't1', veraltet)),
      (e: unknown) => e instanceof StaleTenancyError && e.status === 409 && /inzwischen/.test(e.message),
    )
    assert.deepEqual(await tenancyField(opened, 'heatingPrepayments'), [{ from: '2025-05', monthlyCents: 12300 }])
    assert.deepEqual(await tenancyField(opened, 'prepayments'), [{ from: '2025-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }])
    // Mit dem neu geladenen Stand geht dasselbe Speichern durch.
    const frisch = await opened.read((db) => findEntity(db, 'tenancies', 't1'))
    if (!frisch || !('prepayments' in frisch)) return assert.fail('t1 fehlt')
    await opened.write((db) => updateEntity(db, 'tenancies', 't1', { phone: '0171 1234567', ifUnchanged: tenancyStamp(frisch) }))
    assert.equal(await tenancyField(opened, 'phone'), '0171 1234567')
    assert.deepEqual(await tenancyField(opened, 'heatingPrepayments'), [{ from: '2025-05', monthlyCents: 12300 }])
  })
})

// Laienprobe B3a: Weg d rückwirkend ab 05/2025. Am 15.01.2027 ist die Frist der Abrechnung 2025
// abgelaufen; das Aufteilen ändert sie trotzdem (sie verliert den Heizanteil Mai bis Dezember). Die
// Vorschau nennt das vorher, mit Frist und Ergebnis vorher und nachher, und speichert nichts.
test('Laienprobe B3a: die Vorschau nennt abgelaufene und laufende Abrechnungen, die das Aufteilen ändert', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }] }))
    const v = await preview(opened, { separate: true, month: '2025-05' }, '2027-01-15')
    const p2025 = v.effects.find((e) => e.label === '2025') ?? assert.fail(JSON.stringify(v.effects))
    assert.deepEqual([p2025.deadline, p2025.passed], ['2026-12-31', true])
    assert.deepEqual(p2025.tenants, [{ tenantName: 'Müller', beforeCents: 360000, afterCents: 360000 - 8 * 12300 }])
    const h = v.effects.find((e) => e.label === 'Heizkosten 2025/2026') ?? assert.fail('Heizkostenabrechnung fehlt')
    assert.deepEqual([h.deadline, h.passed], ['2027-04-30', false])
    assert.deepEqual(h.tenants, [{ tenantName: 'Müller', beforeCents: null, afterCents: 12 * 12300 - 150000 }])
    assert.equal(await tenancyField(opened, 'heatingPrepayments'), undefined, 'der Probelauf hat nichts gespeichert')
  })
})

test('Review Runde 1: Weg d rückwirkend über eine abgelaufene Frist nur mit Bestätigung', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }] }))
    const body = { separate: true, month: '2025-05' }
    const { token } = await preview(opened, body, '2027-01-15')
    const ohne = await opened.write((db) => applySeparate(db, 'hp1', { ...body, answers: { steps: { t1: { '2025-05': 12300 } }, token } }, '2027-01-15'))
    assert.ok(ohne && 'error' in ohne, 'abgelehnt')
    assert.match(ohne.error, /Weil Sie die Vorauszahlung rückwirkend aufteilen, haben Sie die Verspätung zu vertreten/)
    assert.ok(ohne.preview.effects.some((e) => e.passed))
    assert.equal(await tenancyField(opened, 'heatingPrepayments'), undefined)
    const mit = await opened.write((db) => applySeparate(db, 'hp1', { ...body, answers: { steps: { t1: { '2025-05': 12300 } }, token, understood: true } }, '2027-01-15'))
    assert.ok(mit && 'plant' in mit)
  })
})

// Review Runde 3 (N2): Weg d rückwirkend, die Abrechnung 2025 hatte schon eine Nachzahlung; verloren ist
// nur das Mehr (der Heizanteil Mai bis Dezember), nicht die ganze Nachzahlung.
test('Review Runde 3: Weg d, verlorene Nachforderung der Abrechnung 2025 ist das Mehr', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }] })
      await createEntity(db, 'costItems', 'gs2025', { propertyId: 'objekt-1', period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 500000, key: 'area' })
    })
    const v = await preview(opened, { separate: true, month: '2025-05' }, '2027-01-15')
    const e = v.effects.find((x) => x.label === '2025') ?? assert.fail(JSON.stringify(v.effects))
    const [m] = e.tenants
    assert.ok(m && m.beforeCents !== null && m.beforeCents < 0 && m.afterCents < m.beforeCents, JSON.stringify(e.tenants))
    assert.equal(e.lostClaimsCents, m.beforeCents - m.afterCents)
  })
})

// Review Runde 3 (N3): Ein Wechsel der Heizperiode verkürzt die getrennt abgerechnete Heizperiode
// 2025/2026 auf 05/2025–02/2026. Verglichen wird wie beim Zeitraumwechsel mit dem bisherigen Zeitraum
// gleichen Schlüssels; war dessen Frist (30.04.2027) am 01.06.2027 schon abgelaufen, ist nur das Mehr verloren.
test('Review Runde 3: verkürzte Heizperiode nach Weg d, verglichen mit dem bisherigen Zeitraum gleichen Schlüssels', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, { start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 30000 }] }))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    const heute = '2027-06-01'
    const regeln = { startMonth: 5, changes: ['2026-03'] }
    const v = (await opened.read((db) => previewHeatingPeriodChange(db, 'hp1', regeln, heute))) ?? assert.fail('keine Anlage')
    const e = v.effects.find((x) => x.label === 'Heizkosten 01.05.2025–28.02.2026') ?? assert.fail(JSON.stringify(v.effects.map((x) => x.label)))
    assert.deepEqual(e.tenants, [{ tenantName: 'Müller', beforeCents: 12 * 12300 - 150000, afterCents: 10 * 12300 - 150000 }])
    assert.equal(e.lostClaimsCents, 2 * 12300)
  })
})

test('Abdeckung V26: Kesseltausch bei getrennter Heizkostenabrechnung; gesperrt nur, solange die Heizperiode des Tauschs getrennt abgerechnet wird, mit gangbarem Weg', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await schliessen(opened, '2025-01')
    // Tausch mitten in 2025/2026, die getrennt abgerechnet wird: abgelehnt, mit dem Weg in Worten.
    const sperre = /^Die Heizperiode 2025\/2026, in die der Tausch fällt, wird getrennt abgerechnet; einen Kesseltausch darin rechnet Mietfuchs noch nicht ab\. So geht es: Schalten Sie unter Stammdaten bei der Heizanlage die getrennte Heizkostenabrechnung ab dieser Heizperiode aus und erfassen Sie dann den Tausch\. Die Heizkosten beider Anlagen rechnet dann die Betriebskostenabrechnung ab, .* Eine getrennte Heizkostenabrechnung nach einem Kesseltausch kann Mietfuchs noch nicht\.$/
    await assert.rejects(opened.write((db) => replaceHeatingPlant(db, 'hp1', 'hp2', { date: '2026-01-01', energy: 'heatPump' })),
      (e: unknown) => e instanceof HeatingError && e.status === 400 && sperre.test(e.message))
    // Ausgeschaltet ab 2026/2027 (2025/2026 bleibt getrennt, sie hat Monate in der abgeschlossenen Abrechnung 2025).
    const aus = await apply(opened, { separate: false, answers: {} })
    assert.ok(aus && 'plant' in aus)
    assert.deepEqual(aus.plant.separateSpans, [{ from: '2025-05', until: '2026-05' }])
    // Ein Tausch in 2026/2027 geht jetzt; vorher sperrte jede getrennte Spanne, auch eine vergangene.
    const r = await opened.write((db) => replaceHeatingPlant(db, 'hp1', 'hp2', { date: '2026-10-01', energy: 'heatPump' })) ?? assert.fail('keine Anlage')
    assert.deepEqual([r.previous.endsOn, r.previous.separateSpans, r.plant.separateSpans, r.plant.periodStartMonth], ['2026-09-30', [{ from: '2025-05', until: '2026-05' }], [], 5])
    // #1538: Nach dem Tausch schaltet weder die neue noch die beendete Anlage die getrennte Abrechnung ein. Darauf verlassen sich Berechnung,
    // Mietkonto und Fristen: Sie fragen je Wohnung eine Anlage und sehen den letzten Betriebstag nicht.
    for (const id of ['hp1', 'hp2']) {
      await assert.rejects(opened.read((db) => previewSeparate(db, id, { separate: true, month: '2027-05' }, '2027-06-01')), /Nach einem Kesseltausch rechnet Mietfuchs die Heizkosten noch nicht getrennt ab/)
    }
    // Die getrennte Heizkostenabrechnung 2025/2026 der alten Anlage bleibt, wie sie war.
    assert.equal(mieter(await heizkosten(opened, '2025-05')).prepaymentCents, 12 * 12300)
    // Die Abrechnung 2026 rechnet die Heizperiode 2026/2027 nicht, sie endet erst 2027; 2027 enthält beide Anlagen.
    const p2027 = await abrechnung(opened, '2027-01')
    assert.deepEqual(p2027.heatingPeriods?.map((h) => [h.plantId, h.period.key]).sort(), [['hp1', '2026-05'], ['hp2', '2026-05']])
    // Durchsicht #297 S-C: Heizkosten beider Anlagen 2026/2027 (500 + 700 €). Der Vorschlag nach § 560 enthält sie
    // (1.200 / 12 = 100 €) und heißt deshalb nicht „ohne Heizung“; 2025 lief die Heizung getrennt.
    await opened.write(async (db) => {
      await createEntity(db, 'costItems', 'alt', { propertyId: 'objekt-1', period: '2026-05', category: HEATING_CATEGORY, description: 'Messdienst alt', amountCents: 50000, key: 'area', heatingPlantId: 'hp1', taxYear: 2027 })
      await createEntity(db, 'costItems', 'neu', { propertyId: 'objekt-1', period: '2026-05', category: HEATING_CATEGORY, description: 'Messdienst neu', amountCents: 70000, key: 'area', heatingPlantId: 'hp2', taxYear: 2027 })
    })
    const b2027 = await abrechnung(opened, '2027-01')
    const m2027 = b2027.statements.find((st) => st.tenancyId === 't1') ?? assert.fail('kein Mieter')
    assert.deepEqual([m2027.suggestedMonthlyCents, b2027.suggestionWithoutHeating], [10000, false])
    assert.equal((await abrechnung(opened, '2025-01')).suggestionWithoutHeating, true)
  })
})

test('Durchsicht #297 S-A: Kesseltausch am ersten Tag der Heizperiode nach der getrennten; die alte Anlage endet am letzten Tag der getrennten', async () => {
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await schliessen(opened, '2025-01')
    const aus = await apply(opened, { separate: false, answers: {} })
    assert.ok(aus && 'plant' in aus)
    // Getrennt bleibt 2025/2026 (bis 30.04.2026). Tausch zum 01.05.2026 fällt in 2026/2027; vorher abgelehnt mit einem
    // Weg, der hier nicht gangbar ist (2025/2026 hat Monate in der abgeschlossenen Abrechnung 2025).
    const r = await opened.write((db) => replaceHeatingPlant(db, 'hp1', 'hp2', { date: '2026-05-01', energy: 'heatPump' })) ?? assert.fail('keine Anlage')
    assert.deepEqual([r.previous.endsOn, r.plant.separateSpans], ['2026-04-30', []])
    assert.equal(mieter(await heizkosten(opened, '2025-05')).prepaymentCents, 12 * 12300)
  })
  // Gegenprobe: Ist 2026/2027 noch getrennt, sperrt auch der erste Tag.
  await withDatabase(async (opened) => {
    await opened.write((db) => haus(db, {}))
    await ein(opened, '2025-05', { '2025-05': 12300 })
    await assert.rejects(opened.write((db) => replaceHeatingPlant(db, 'hp1', 'hp2', { date: '2026-05-01', energy: 'heatPump' })),
      (e: unknown) => e instanceof HeatingError && /^Die Heizperiode 2026\/2027, in die der Tausch fällt, wird getrennt abgerechnet/.test(e.message))
  })
})
