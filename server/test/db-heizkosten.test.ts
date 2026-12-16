// Lesen und Schreiben der eigenen Heizkostenabrechnung (Heizung PR 10): Einrichtung in einer
// Transaktion, Anteil nur vor Beginn der Heizperiode änderbar (§ 6 Abs. 4), Schlüssel und Ziel
// passen zur Anlage, Antworten zu fehlenden Zwischenablesungen, Mieterwechsel mit eigenem Ablesedatum.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { readStock } from '../src/db/read.ts'
import { changeTenant, closeSettlement, createEntity, createProperty, removeEntity, updateEntity } from '../src/db/repository.ts'
import { selfClosedEndsOf, snapshotFor } from '../src/snapshot.ts'
import { CALENDAR_RULES, periodKey, periodOfKey } from '../../shared/period.ts'
import { createHeatingPlant, heatingPlantViolations, updateHeatingPlant } from '../src/db/heating.ts'
import { CaptureQuestion, differsFromLine, removeInterimGap, saveDistribution, saveInterimGap, SelfItemsError, setUpSelf } from '../src/db/heatingSelf.ts'
import { saveServiceValues } from '../src/db/serviceValues.ts'
import { heatingPeriodViews } from '../src/db/co2.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { heatingPeriods, heatingPlants, heatingPlantUnits } from '../src/db/schema.ts'
import { computeSettlement } from '../src/calc.ts'
import { eq } from 'drizzle-orm'
import { formatZeroStand } from '../testing/frozenStands.ts'

type Opened = Awaited<ReturnType<typeof openDatabase>>
async function withDatabase(run: (opened: Opened) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-heizkosten-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await run(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
const status = (code: number, text: RegExp) => (e: unknown) =>
  e instanceof Error && 'status' in e && (e as { status: unknown }).status === code && text.test(e.message)

let ids = 0
const newId = () => `neu-${++ids}`

// Drei Wohnungen, je ein Mieter, Gasheizung mit freien Schlüsseln und eine Heizposition nach Fläche.
async function haus(opened: Opened, energy = 'gas'): Promise<void> {
  await opened.write(async (db) => {
    for (const [u, area] of [['a', 60], ['b', 80], ['c', 60]] as const) {
      await createEntity(db, 'units', u, { propertyId: 'objekt-1', name: u.toUpperCase(), areaM2: area, participates: true })
      await createEntity(db, 'tenancies', `t${u}`, { unitId: u, tenantName: `Mieter ${u.toUpperCase()}`, persons: 1, start: '2020-01-01' })
    }
    await createHeatingPlant(db, 'hp', 'objekt-1', { energy, method: 'manual' })
    await createEntity(db, 'costItems', 'gas', { propertyId: 'objekt-1', period: '2025-01', category: HEATING_CATEGORY, description: 'Gas', amountCents: 600000, key: 'area' })
  })
}
const SETUP = { period: '2025-01', heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'combined', capture: 'heatMeter', dhwHeatMeter: true, totalHeatMeter: false }

test('Review Focus 3: Umstellen auf die eigene Abrechnung nennt erst die offenen Positionen, dann alles in einer Transaktion', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const erst = opened.write((db) => setUpSelf(db, 'hp', SETUP, '2026-02-01', newId))
    await assert.rejects(erst, (e: unknown) => e instanceof SelfItemsError && e.status === 409 && e.items.map((i) => [i.id, i.key]).join() === 'gas,area')
    let stock = await opened.read(readStock)
    assert.equal(stock.heatingPlants.find((p) => p.id === 'hp')?.method, 'manual', 'nichts geschrieben')
    assert.equal(stock.meters.length, 0)
    const done = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }] }, '2026-02-01', newId))
    assert.ok(done)
    assert.deepEqual([done.plant.method, done.plant.capture, done.plant.hotWater, done.converted], ['self', 'heatMeter', 'combined', 1])
    stock = await opened.read(readStock)
    const gas = stock.costItems.find((c) => c.id === 'gas')
    assert.deepEqual([gas?.key, gas?.heatingPart, gas?.heatingTarget], ['heatingSystem', 'fuel', 'both'])
    // Je Wohnung ein Wärme- und ein Warmwasserzähler, dazu der Wärmezähler am Speicher.
    assert.deepEqual(stock.meters.map((m) => [m.unitId, m.type, m.heatingRole ?? null]).sort(), [
      ['a', 'waerme', null], ['a', 'warmwasser', null], ['b', 'waerme', null], ['b', 'warmwasser', null], ['c', 'waerme', null], ['c', 'warmwasser', null], [null, 'waerme', 'dhwHeat'],
    ].sort())
    const row = stock.heatingPeriodRows.find((r) => r.plantId === 'hp' && r.period === '2025-01')
    assert.deepEqual([row?.heatConsumptionPct, row?.waterConsumptionPct, row?.insulationRule, row?.dhwMethod], [70, 70, 'notApplies', 'heatMeter'])
  })
})

test('Einrichtung: Anteil 50 bis 70 %, Pflichtanteil bei gedämmten Leitungen, Warmwasseranteil bei Heizöl mit dem Heizwert (Heizung PR 11)', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, heatConsumptionPct: 75 }, '2026-02-01', newId)), status(400, /§ 10 HeizkostenV.*vereinbart/))
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, heatConsumptionPct: 45 }, '2026-02-01', newId)), status(400, /mindestens 50/))
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, heatConsumptionPct: 60, insulationRule: 'applies' }, '2026-02-01', newId)), status(400, /70 %.*§ 7 Abs\. 1 Satz 2/))
    // § 8 Abs. 1: Der Anteil beim Warmwasser ist eine eigene Wahl, nie still der der Heizung (Abweichung 14).
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, waterConsumptionPct: undefined }, '2026-02-01', newId)), status(400, /Warmwasser.*§ 8 Abs\. 1/))
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'heating' }] }, '2026-02-01', newId)), status(400, /§ 9 Abs\. 1/))
  })
  await withDatabase(async (opened) => {
    await haus(opened, 'oil')
    // Heizung PR 11: Warmwasseranteil mit dem Heizwert laut Rechnung (§ 9 Abs. 3 HeizkostenV); die Sperre
    // aus PR 10 (Abweichung 10) fällt.
    const verbunden = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }] }, '2026-02-01', newId))
    assert.deepEqual([verbunden?.plant.method, verbunden?.plant.hotWater], ['self', 'combined'])
  })
})

test('Eigene Abrechnung nur über die Einrichtung; zurück auf freie Schlüssel nur mit Bestätigung', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'self', capture: 'heatMeter' })), status(400, /Einrichtung/))
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }] }, '2026-02-01', newId))
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'manual' })), (e: unknown) => e instanceof SelfItemsError && e.items.length === 1)
    const back = await opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'manual', convertItems: 'area' }))
    assert.equal(back?.method, 'manual')
    const gas = (await opened.read(readStock)).costItems.find((c) => c.id === 'gas')
    assert.deepEqual([gas?.key, gas?.heatingTarget ?? null], ['area', null])
  })
})

test('Schlüssel und Ziel: nach Heizkostenverordnung nur bei eigener Abrechnung, dort nur so, und das Ziel passt zum Warmwasser', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const neu = (id: string, body: Record<string, unknown>) => opened.write((db) => createEntity(db, 'costItems', id, {
      propertyId: 'objekt-1', period: '2025-01', category: HEATING_CATEGORY, description: 'Wartung', amountCents: 24000, ...body,
    }))
    await assert.rejects(neu('w1', { key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'both' }), status(400, /eigener Heizkostenabrechnung/))
    // „Nur Heizung“ bei freien Schlüsseln (A2, B7) ist erlaubt.
    await neu('w2', { key: 'area', heatingTarget: 'heating' })
    await assert.rejects(
      opened.write((db) => createEntity(db, 'costItems', 'gs', { propertyId: 'objekt-1', period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 48000, key: 'area', heatingTarget: 'heating' })),
      status(400, /Heizung und Warmwasser/),
    )
    await opened.write((db) => setUpSelf(db, 'hp', {
      ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }, { id: 'w2', heatingPart: 'operating', heatingTarget: 'heating' }],
    }, '2026-02-01', newId))
    await assert.rejects(neu('w3', { key: 'area' }), status(400, /nach Heizkostenverordnung/))
    await assert.rejects(neu('w4', { key: 'heatingSystem', heatingPart: 'fuel', heatingTarget: 'water' }), status(400, /§ 9 Abs\. 1/))
    await neu('w5', { key: 'heatingSystem', heatingPart: 'metering', heatingTarget: 'water' })
    const w2 = (await opened.read(readStock)).costItems.find((c) => c.id === 'w2')
    assert.deepEqual([w2?.key, w2?.heatingTarget], ['heatingSystem', 'heating'])
  })
})

test('R-A7: der Anteil einer begonnenen Heizperiode bleibt; ein neuer gilt ab der nächsten und ist ein Wechsel', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, heatConsumptionPct: 50, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }] }, '2025-03-01', newId))
    // 2025 hat am 01.01. begonnen: Die Einrichtung hat den bisherigen Anteil festgehalten, ändern geht nicht mehr.
    await assert.rejects(opened.write((db) => saveDistribution(db, 'hp', '2025-01', { heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies' }, '2025-03-01')), status(400, /§ 6 Abs\. 4/))
    const next = await opened.write((db) => saveDistribution(db, 'hp', '2026-01', { heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies' }, '2025-11-15'))
    assert.deepEqual([next?.own.heating, next?.effective?.heating, next?.inherited, next?.begun], [70, 70, false, false])
    const [view] = await opened.read((db) => heatingPeriodViews(db, 'hp', '2025', '2025-03-01')) ?? assert.fail('keine Anlage')
    assert.deepEqual([view?.distribution?.effective?.heating, view?.distribution?.begun, view?.distribution?.first], [50, true, false])
  })
})

test('Fehlende Zwischenablesung: Antwort speichern, ändern, entfernen', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const gap = await opened.write((db) => saveInterimGap(db, 'c', '2025-09-30', { status: 'missed', reason: '' }))
    assert.deepEqual(gap, { unitId: 'c', date: '2025-09-30', status: 'missed', reason: '' })
    await opened.write((db) => saveInterimGap(db, 'c', '2025-09-30', { status: 'impossible', reason: 'Wohnung nicht zugänglich' }))
    assert.deepEqual((await opened.read(readStock)).interimGaps, [{ unitId: 'c', date: '2025-09-30', status: 'impossible', reason: 'Wohnung nicht zugänglich' }])
    await assert.rejects(opened.write((db) => saveInterimGap(db, 'c', '2025-09-30', { status: 'vergessen' })), status(400, /nicht möglich/))
    await assert.rejects(opened.write((db) => saveInterimGap(db, 'c', '30.09.2025', { status: 'missed' })), status(400, /Datum/))
    assert.equal(await opened.write((db) => saveInterimGap(db, 'zz', '2025-09-30', { status: 'missed' })), null)
    assert.equal(await opened.write((db) => removeInterimGap(db, 'c', '2025-09-30')), true)
    assert.deepEqual((await opened.read(readStock)).interimGaps, [])
  })
})

test('Mieterwechsel: Ablesung mit eigenem Datum neben dem Auszug, und die Antwort ohne Zwischenablesung', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => createEntity(db, 'meters', 'wc', { propertyId: 'objekt-1', name: 'Wärme C', unitId: 'c', type: 'waerme', unit: 'kWh' }))
    await opened.write((db) => createEntity(db, 'meters', 'xc', { propertyId: 'objekt-1', name: 'Warmwasser C', unitId: 'c', type: 'warmwasser', unit: 'm³' }))
    await opened.write((db) => createEntity(db, 'meters', 'wb', { propertyId: 'objekt-1', name: 'Wärme B', unitId: 'b', type: 'waerme', unit: 'kWh' }))
    const r = await opened.write((db) => changeTenant(db, 'objekt-1', 'tc', {
      end: '2025-09-30',
      readings: [{ meterId: 'wc', value: 7800, date: '2025-10-03' }],
      interimGap: null,
      newTenancy: { tenantName: 'Mieter C2', persons: 1, personHistory: [{ from: '2025-10-01', persons: 1 }], start: '2025-10-01', baseRents: [], prepayments: [], prepaymentOverrides: {} },
    }, newId))
    assert.deepEqual(r?.readings.map((x) => [x.meterId, x.date, x.value, x.interimFor]), [['wc', '2025-10-03', 7800, '2025-09-30']])
    await assert.rejects(
      opened.write((db) => changeTenant(db, 'objekt-1', 'tb', { end: '2025-06-30', readings: [{ meterId: 'wb', value: 1, date: '30.06.2025' }], newTenancy: null }, newId)),
      status(400, /Ablesedatum/),
    )
    await opened.write((db) => changeTenant(db, 'objekt-1', 'ta', { end: '2025-06-30', readings: [], interimGap: { status: 'impossible', reason: 'Mieter verreist' }, newTenancy: null }, newId))
    assert.deepEqual((await opened.read(readStock)).interimGaps, [{ unitId: 'a', date: '2025-06-30', status: 'impossible', reason: 'Mieter verreist' }])
  })
})

test('Beheizte Fläche: bei Grundkosten nach beheizter Fläche braucht jede angeschlossene Wohnung eine', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'heatedArea' }, '2026-02-01', newId)), status(400, /beheizte Fläche/))
    await opened.write((db) => updateHeatingPlant(db, 'hp', { units: [{ unitId: 'a', heatedAreaM2: 50 }, { unitId: 'b', heatedAreaM2: 70 }, { unitId: 'c', heatedAreaM2: 55 }] }))
    const ok = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'heatedArea' }, '2026-02-01', newId))
    assert.equal(ok?.plant.areaBasisHeat, 'heatedArea')
  })
})

test('#322: Grundkosten nach umbautem Raum brauchen bei jeder Wohnung mit Fläche den Rauminhalt; die Einrichtung trägt ihn ein', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    // Ohne Werte abgelehnt, ebenso mit einem fehlenden und mit einem Wert, der kein Rauminhalt ist. Die Meldung nennt den Weg (Durchsicht S3).
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume' }, '2026-02-01', newId)), status(400, /umbauten Raum.*m³.*A, B und C.*„Heizanlage ändern“/s))
    const teil = [{ unitId: 'a', volumeM3: 150 }, { unitId: 'b', volumeM3: 200 }]
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues: teil }, '2026-02-01', newId)), status(400, /: C\b/))
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues: [...teil, { unitId: 'c', volumeM3: -5 }] }, '2026-02-01', newId)), status(400, /: C\b/))
    assert.equal((await opened.read(readStock)).heatingPlants.find((p) => p.id === 'hp')?.method, 'manual', 'nichts gespeichert')
    const ok = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues: [...teil, { unitId: 'c', volumeM3: 150.5 }] }, '2026-02-01', newId))
    assert.equal(ok?.plant.areaBasisHeat, 'volume')
    // Durchsicht M1 (a): Die Liste der Wohnungen bleibt, wie der Vermieter sie eingerichtet hat („alle“); die Werte stehen daneben.
    assert.equal(ok?.plant.units, null)
    assert.deepEqual(ok?.plant.basisValues, [{ unitId: 'a', heatedAreaM2: null, volumeM3: 150 }, { unitId: 'b', heatedAreaM2: null, volumeM3: 200 }, { unitId: 'c', heatedAreaM2: null, volumeM3: 150.5 }])
    // Ändern ohne Werte im Rumpf behält sie; berichtigen geht mit `unitValues` (das Feld in „Heizanlage ändern“, Durchsicht M1 b).
    assert.deepEqual((await opened.write((db) => updateHeatingPlant(db, 'hp', { name: 'Zentralheizung' })))?.basisValues?.map((u) => u.volumeM3), [150, 200, 150.5])
    assert.deepEqual((await opened.write((db) => updateHeatingPlant(db, 'hp', { unitValues: [{ unitId: 'b', volumeM3: 220 }] })))?.basisValues?.map((u) => u.volumeM3), [150, 220, 150.5])
    // Ausdrücklich geleert: abgelehnt, solange die Grundkosten danach gehen.
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp', { unitValues: [{ unitId: 'a', volumeM3: null }] })), status(400, /umbauten Raum.*: A\b/s))
    // Mit ausdrücklicher Liste bleiben die Werte an den Wohnungen der Liste, auch wenn der Eintrag sie nicht nennt (K1).
    const liste = await opened.write((db) => updateHeatingPlant(db, 'hp', { units: [{ unitId: 'a' }, { unitId: 'b' }, { unitId: 'c' }] }))
    assert.deepEqual(liste?.units, [{ unitId: 'a', heatedAreaM2: null, volumeM3: 150 }, { unitId: 'b', heatedAreaM2: null, volumeM3: 220 }, { unitId: 'c', heatedAreaM2: null, volumeM3: 150.5 }])
    // Die Bedingung der Datenbank: kein Rauminhalt bis 0.
    await assert.rejects(opened.write((db) => db.update(heatingPlantUnits).set({ volumeM3: 0 }).where(eq(heatingPlantUnits.unitId, 'a'))))
  })
})

test('#322, Durchsicht M1: eine später angelegte Wohnung ohne Rauminhalt ist ein Fehler an der Anlage, nachgetragen wird verteilt', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    const unitValues = [{ unitId: 'a', volumeM3: 150 }, { unitId: 'b', volumeM3: 200 }, { unitId: 'c', volumeM3: 150 }]
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues }, '2026-02-01', newId))
    await opened.write((db) => createEntity(db, 'units', 'd', { propertyId: 'objekt-1', name: 'D', areaM2: 50, participates: true }))
    const p = periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail('kein Zeitraum')
    const missing = async () => computeSettlement(snapshotFor(await opened.read(readStock), 'objekt-1', p)).notices.filter((n) => n.code === 'heating.self-incomplete' && /umbaute Raum/.test(n.text))
    const [n] = await missing()
    assert.match(n?.text ?? '', /An D fehlt der umbaute Raum in m³.*„Heizanlage ändern“/s)
    // Die neue Wohnung hängt an der Anlage (Liste „alle“), sie wird nicht still ausgelassen.
    assert.equal((await opened.read(readStock)).heatingPlants.find((x) => x.id === 'hp')?.units, null)
    await opened.write((db) => updateHeatingPlant(db, 'hp', { unitValues: [{ unitId: 'd', volumeM3: 125 }] }))
    assert.deepEqual(await missing(), [])
  })
})

test('#322: wechselt eine Wohnung ohne Mietverhältnis das Objekt, entfallen ihre Werte an der Anlage ohne Liste', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await opened.write((db) => createEntity(db, 'units', 'd', { propertyId: 'objekt-1', name: 'D', areaM2: 50, participates: true }))
    const unitValues = [{ unitId: 'a', volumeM3: 150 }, { unitId: 'b', volumeM3: 200 }, { unitId: 'c', volumeM3: 150 }, { unitId: 'd', volumeM3: 120 }]
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues }, '2026-02-01', newId))
    for (const m of (await opened.read(readStock)).meters.filter((x) => x.unitId === 'd')) await opened.write((db) => removeEntity(db, 'meters', m.id))
    await opened.write((db) => createProperty(db, 'objekt-2', { name: 'Zweites Haus' }))
    await opened.write((db) => updateEntity(db, 'units', 'd', { propertyId: 'objekt-2' }))
    assert.deepEqual((await opened.read(readStock)).heatingPlants.find((x) => x.id === 'hp')?.basisValues?.map((u) => u.unitId), ['a', 'b', 'c'])
    assert.deepEqual(await opened.read((db) => heatingPlantViolations(db)), [])
  })
})

test('#322, Durchsicht S1: eine Einheit ohne Fläche braucht keinen Rauminhalt und bekommt keinen Wärmezähler', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => createEntity(db, 'units', 'g', { propertyId: 'objekt-1', name: 'Garage', areaM2: 0, participates: true }))
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    const unitValues = [{ unitId: 'a', volumeM3: 150 }, { unitId: 'b', volumeM3: 200 }, { unitId: 'c', volumeM3: 150 }]
    const ok = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'volume', unitValues }, '2026-02-01', newId))
    assert.ok(!ok?.created.some((m) => m.unitId === 'g'), 'kein Zähler für die Garage')
  })
})

test('#322, Durchsicht K2: den Maßstab der Grundkosten ändert bei eigener Abrechnung nur die Einrichtung', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items }, '2026-02-01', newId))
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp', { areaBasisHeat: 'volume' })), status(409, /im Fenster „Eigene Heizkostenabrechnung einrichten“/))
  })
})

test('#322: beheizte Fläche über die Einrichtung eintragen', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    const unitValues = [{ unitId: 'a', heatedAreaM2: 50 }, { unitId: 'b', heatedAreaM2: 70 }, { unitId: 'c', heatedAreaM2: 55 }]
    const ok = await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items, areaBasisHeat: 'heatedArea', unitValues }, '2026-02-01', newId))
    assert.deepEqual(ok?.plant.basisValues?.map((u) => u.heatedAreaM2), [50, 70, 55])
  })
})

test('Schnappschuss: Anlage, Heizperiode, Ziel und Antworten zu Zwischenablesungen (Entwurf 5.8)', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }] }, '2026-02-01', newId))
    await opened.write((db) => saveInterimGap(db, 'c', '2025-09-30', { status: 'impossible', reason: 'Wohnung nicht zugänglich' }))
    const p = periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail('kein Zeitraum')
    const s = snapshotFor(await opened.read(readStock), 'objekt-1', p)
    const plant = s.heatingPlants?.find((x) => x.id === 'hp') ?? assert.fail('keine Anlage')
    assert.deepEqual([plant.method, plant.hotWater, plant.capture, plant.areaBasisHeat, plant.changeSplit], ['self', 'combined', 'heatMeter', 'area', 'degreeDays'])
    const row = s.heatingPeriodRows?.find((r) => r.plantId === 'hp' && r.period === '2025-01') ?? assert.fail('keine Zeile')
    assert.deepEqual([row.heatConsumptionPct, row.waterConsumptionPct, row.insulationRule, row.dhwMethod], [70, 70, 'notApplies', 'heatMeter'])
    assert.equal(s.costItems.find((c) => c.id === 'gas')?.heatingTarget, 'both')
    assert.deepEqual(s.interimGaps, [{ unitId: 'c', date: '2025-09-30', status: 'impossible', reason: 'Wohnung nicht zugänglich' }])
  })
})

test('Schnappschuss: der eingefrorene Endstand einer abgeschlossenen Heizperiode (Abweichung 9)', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const frozen = { heating: [{ plantId: 'hp', period: '2024-01', to: '2024-12-31', self: { units: [{ readings: [
      { meterId: 'wa', meterName: 'Wärme A', pot: 'heating', boundary: '2024-12-31', date: '2024-12-31', value: 1000 },
      { meterId: 'wa', meterName: 'Wärme A', pot: 'heating', boundary: '2023-12-31', date: '2023-12-31', value: 0 },
      { meterId: 'wb', meterName: 'Wärme B', pot: 'heating', boundary: '2024-12-31', date: null, value: null },
    ] }] } }] }
    await opened.write((db) => closeSettlement(db, { id: 's24', propertyId: 'objekt-1', period: periodKey('2024-01'), closedAt: '2025-03-01', sentAt: null, settlement: formatZeroStand(frozen) }))
    const p = periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail('kein Zeitraum')
    const s = snapshotFor(await opened.read(readStock), 'objekt-1', p)
    assert.deepEqual(s.selfClosedEnds, [{ plantId: 'hp', boundary: '2024-12-31', meterId: 'wa', date: '2024-12-31', value: 1000 }])
    // Ein eingefrorener Stand ohne den Ausweis der eigenen Abrechnung ergibt nichts.
    assert.deepEqual(selfClosedEndsOf({ heating: [{ plantId: 'hp' }] }), [])
    assert.deepEqual(selfClosedEndsOf(null), [])
  })
})

// Durchsicht von #407: Hatte die Anlage vor dem Kesseltausch kein Warmwasser, legt die neue ihren Warmwasser-Anteil in
// derselben Heizperiode erstmals fest; der Anteil der Heizung bleibt der der Linie.
test('Kesseltausch: erstmals ein Warmwasser-Anteil weicht nicht von der Linie ab, ein anderer Anteil der Heizung schon', () => {
  assert.equal(differsFromLine({ heatConsumptionPct: 60, waterConsumptionPct: null }, { heating: 60, water: 50 }), false)
  assert.equal(differsFromLine({ heatConsumptionPct: 60, waterConsumptionPct: 55 }, { heating: 60, water: 50 }), true)
  assert.equal(differsFromLine({ heatConsumptionPct: 60, waterConsumptionPct: null }, { heating: 65, water: 50 }), true)
})

// #690 Punkt 3: Die Erfassung ließ sich nur über „Niemand“ ändern, und das verwarf Anteile, Teil und Ziel jeder Position.
test('#690: nur die Erfassung ändern (`captureOnly`): Anteile, Warmwasser, Maßstab, Teil und Ziel der Positionen bleiben', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    // Ohne eigene Abrechnung in dieser Heizperiode gibt es nichts, was bleiben könnte.
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'hca', captureOnly: true }, '2026-02-01', newId)), status(400, /nur bei einer eigenen Heizkostenabrechnung/))
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, heatConsumptionPct: 60, waterConsumptionPct: 55, capture: 'hca', items }, '2026-02-01', newId))
    await opened.write((db) => db.update(heatingPeriods).set({ dhwMethod: 'areaFormula' }).where(eq(heatingPeriods.plantId, 'hp')))
    const before = await opened.read(readStock)
    const metersBefore = before.meters.length
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'verdunster', captureOnly: true }, '2026-02-01', newId)), status(400, /Erfassung/))
    // Mitten in der begonnenen Heizperiode: eine Tatsache, kein Maßstab nach § 6 Abs. 4.
    const done = await opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'serviceValues', captureOnly: true }, '2026-02-01', newId))
    assert.deepEqual([done?.plant.method, done?.plant.capture, done?.plant.hotWater, done?.converted], ['self', 'serviceValues', 'combined', 0])
    const after = await opened.read(readStock)
    assert.deepEqual(after.heatingPeriodRows, before.heatingPeriodRows, 'Anteile, Wärmeschutz und Verfahren des Warmwassers bleiben')
    assert.deepEqual(after.costItems, before.costItems, 'Schlüssel, Teil und Ziel bleiben')
    assert.equal(after.meters.length, metersBefore, 'beim Ablesedienst entsteht kein Zähler')
    const plant = after.heatingPlants.find((p) => p.id === 'hp') ?? assert.fail('Anlage fehlt')
    assert.deepEqual((plant.selfSpans ?? []).map((s) => [s.from, s.until, s.capture, s.hotWater]), [['2025-01', null, 'serviceValues', 'combined']])
    assert.equal(plant.areaBasisHeat, before.heatingPlants.find((p) => p.id === 'hp')?.areaBasisHeat)
    // Zurück zu Wärmezählern: die fehlenden Wärmezähler der Wohnungen entstehen, sonst nichts.
    const back = await opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'heatMeter', captureOnly: true }, '2026-02-01', newId))
    assert.deepEqual(back?.created.map((m) => [m.unitId, m.type]).sort(), [['a', 'waerme'], ['b', 'waerme'], ['c', 'waerme']])
    assert.deepEqual((await opened.read(readStock)).heatingPeriodRows, before.heatingPeriodRows)
  })
})

// #690, Durchsicht: Was nach dem Wechsel der Erfassung nicht mehr zählt, sagt der Server vorher (409 mit `question:
// 'capture'`), statt es still liegen zu lassen. Gelöscht wird nichts; mit `confirmCapture` wird gewechselt.
test('#690: Wechsel der Erfassung fragt nach, wenn Werte des Ablesedienstes oder Ablesungen nicht mehr zählen; gelöscht wird nichts', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, capture: 'serviceValues', items }, '2026-02-01', newId))
    await opened.write((db) => saveServiceValues(db, 'hp', '2025-01', { values: [{ unitId: 'a', from: '2025-01-01', to: '2025-12-31', heatValue: 900, heatUnit: 'units' }] }))
    const before = await opened.read(readStock)
    const frage = opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'hca', captureOnly: true }, '2026-02-01', newId))
    await assert.rejects(frage, (e: unknown) => e instanceof CaptureQuestion && e.status === 409 &&
      /Heizperiode 2025/.test(e.message) && /Werte des Ablesedienstes für 1 Wohnung/.test(e.message) && /Gelöscht wird nichts/.test(e.message))
    assert.deepEqual((await opened.read(readStock)).heatingPlants, before.heatingPlants, 'ohne Bestätigung ändert sich nichts')
    const done = await opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'hca', captureOnly: true, confirmCapture: true }, '2026-02-01', newId))
    assert.equal(done?.plant.capture, 'hca')
    assert.equal((await opened.read(readStock)).heatingServiceValues.length, 1, 'die Werte bleiben gespeichert')
    // Zurück: Heizkostenverteiler ohne Ablesung, nichts wird unbrauchbar, also keine Frage.
    const back = await opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'serviceValues', captureOnly: true }, '2026-02-01', newId))
    assert.equal(back?.plant.capture, 'serviceValues')
    // Ablesungen eines Heizkostenverteilers ab dem Beginn der Heizperiode zählen nach dem Wechsel nicht mehr.
    await opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'hca', captureOnly: true, confirmCapture: true }, '2026-02-01', newId))
    await opened.write(async (db) => {
      await createEntity(db, 'meters', 'hkv-a', { propertyId: 'objekt-1', unitId: 'a', name: 'HKV Bad', type: 'hkv', unit: 'Einheiten', hcaScale: 'product' })
      await createEntity(db, 'readings', 'r1', { meterId: 'hkv-a', date: '2025-01-01', value: 0 })
      await createEntity(db, 'readings', 'r2', { meterId: 'hkv-a', date: '2025-12-31', value: 400 })
    })
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { period: '2025-01', capture: 'heatMeter', captureOnly: true }, '2026-02-01', newId)),
      (e: unknown) => e instanceof CaptureQuestion && /Ablesungen von 1 Heizkostenverteiler/.test(e.message) && !/Ablesedienst/.test(e.message))
  })
})

// #690, Durchsicht: Eine Berichtigung zurück auf die Erfassung der Spanne davor ergab zwei aneinanderstoßende Spannen
// mit derselben Einstellung; sie sind eine.
test('#690: zurück zur Erfassung der vorigen Spanne führt die Spannen wieder zusammen', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    const items = [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }]
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, capture: 'hca', items }, '2026-02-01', newId))
    await opened.write((db) => setUpSelf(db, 'hp', { period: '2026-01', capture: 'serviceValues', captureOnly: true }, '2026-02-01', newId))
    const back = await opened.write((db) => setUpSelf(db, 'hp', { period: '2026-01', capture: 'hca', captureOnly: true }, '2026-02-01', newId))
    assert.deepEqual((back?.plant.selfSpans ?? []).map((s) => [s.from, s.until, s.capture]), [['2025-01', null, 'hca']])
  })
})

// #690, Durchsicht S4 (Geld): Ein Wechsel ab 2026 lässt 2025 centgleich, und das Zurückwechseln ergibt 2026 centgleich
// wie vorher. Gerechnet wird mit Heizkostenverteilern, die wirklich abgelesen sind.
const geld = (s: ReturnType<typeof computeSettlement>) => ({
  mieter: s.statements.map((st) => [st.tenancyId, st.totalShareCents, st.balanceCents]),
  vermieter: s.landlord.rows.map((r) => [r.costItemId, r.shareCents]),
})
const jahr = async (opened: Opened, key: string) =>
  computeSettlement(snapshotFor(await opened.read(readStock), 'objekt-1', periodOfKey(CALENDAR_RULES, periodKey(key)) ?? assert.fail('kein Zeitraum')))
async function hkvJeWohnung(opened: Opened, dates: readonly string[]): Promise<void> {
  await opened.write(async (db) => {
    for (const [u, step] of [['a', 300], ['b', 500], ['c', 200]] as const) {
      await createEntity(db, 'meters', `hkv-${u}`, { propertyId: 'objekt-1', unitId: u, name: `HKV ${u}`, type: 'hkv', unit: 'Einheiten', hcaScale: 'product' })
      for (const [i, date] of dates.entries()) await createEntity(db, 'readings', `r-${u}-${i}`, { meterId: `hkv-${u}`, date, value: i * step + (u === 'b' ? i * i * 40 : 0) })
    }
  })
}
const OHNE_WW = { ...SETUP, hotWater: 'none', waterConsumptionPct: null, dhwHeatMeter: false, capture: 'hca' }

test('#690 S4: Geld vor dem Wechsel, nach dem Wechsel und nach dem Zurückwechseln', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', { ...OHNE_WW, items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'heating' }] }, '2026-02-01', newId))
    await opened.write((db) => createEntity(db, 'costItems', 'gas26', { propertyId: 'objekt-1', period: '2026-01', category: HEATING_CATEGORY, description: 'Gas 2026', amountCents: 540000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'fuel', heatingTarget: 'heating' }))
    await hkvJeWohnung(opened, ['2025-01-01', '2025-12-31', '2026-12-31'])
    const vorher25 = geld(await jahr(opened, '2025-01'))
    const vorher26 = geld(await jahr(opened, '2026-01'))
    assert.ok(vorher26.mieter.every(([, cents]) => typeof cents === 'number' && cents > 0), 'nach Verbrauch verteilt')
    const spansBefore = (await opened.read(readStock)).heatingPlants.find((p) => p.id === 'hp')?.selfSpans
    await opened.write((db) => setUpSelf(db, 'hp', { period: '2026-01', capture: 'serviceValues', captureOnly: true, confirmCapture: true }, '2026-02-01', newId))
    assert.deepEqual(geld(await jahr(opened, '2025-01')), vorher25, '2025 centgleich')
    assert.notDeepEqual(geld(await jahr(opened, '2026-01')), vorher26, '2026 rechnet ohne die Heizkostenverteiler')
    await opened.write((db) => setUpSelf(db, 'hp', { period: '2026-01', capture: 'hca', captureOnly: true }, '2026-02-01', newId))
    assert.deepEqual(geld(await jahr(opened, '2026-01')), vorher26, 'zurückgewechselt centgleich')
    assert.deepEqual(geld(await jahr(opened, '2025-01')), vorher25)
    assert.deepEqual((await opened.read(readStock)).heatingPlants.find((p) => p.id === 'hp')?.selfSpans, spansBefore)
  })
})

// Heizperiode Juli bis Juni: Die Abrechnung 2026 enthält die Heizperiode 2025/2026 und ist abgeschlossen. Ein Wechsel in ihr
// wird abgelehnt, ab 2026/2027 geht er, und die Rechnung des Jahres 2026 bleibt centgleich.
test('#690 S4: Heizperiode Juli bis Juni mit abgeschlossener Abrechnung bleibt beim Wechsel centgleich', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      for (const [u, area] of [['a', 60], ['b', 80], ['c', 60]] as const) {
        await createEntity(db, 'units', u, { propertyId: 'objekt-1', name: u.toUpperCase(), areaM2: area, participates: true })
        await createEntity(db, 'tenancies', `t${u}`, { unitId: u, tenantName: `Mieter ${u.toUpperCase()}`, persons: 1, start: '2020-01-01' })
      }
      await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method: 'manual' })
      await db.update(heatingPlants).set({ periodStartMonth: 7 }).where(eq(heatingPlants.id, 'hp'))
    })
    await opened.write((db) => setUpSelf(db, 'hp', { ...OHNE_WW, period: '2025-07' }, '2026-08-01', newId))
    await opened.write((db) => createEntity(db, 'costItems', 'gas26', { propertyId: 'objekt-1', period: '2025-07', category: HEATING_CATEGORY, description: 'Gas 2025/2026', amountCents: 480000, taxYear: 2026, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'fuel', heatingTarget: 'heating' }))
    await hkvJeWohnung(opened, ['2025-07-01', '2026-06-30', '2027-06-30'])
    const s26 = await jahr(opened, '2026-01')
    const vorher = geld(s26)
    assert.ok(vorher.mieter.every(([, cents]) => typeof cents === 'number' && cents > 0), 'nach Verbrauch verteilt')
    await opened.write((db) => closeSettlement(db, { id: 'p2026', propertyId: 'objekt-1', period: periodKey('2026-01'), closedAt: '2027-01-15', sentAt: null, settlement: formatZeroStand(s26) }))
    await assert.rejects(opened.write((db) => setUpSelf(db, 'hp', { period: '2025-07', capture: 'serviceValues', captureOnly: true, confirmCapture: true }, '2026-08-01', newId)), status(409, /abgeschlossen/))
    const done = await opened.write((db) => setUpSelf(db, 'hp', { period: '2026-07', capture: 'serviceValues', captureOnly: true, confirmCapture: true }, '2026-08-01', newId))
    assert.deepEqual((done?.plant.selfSpans ?? []).map((s) => [s.from, s.until, s.capture]), [['2025-07', '2026-07', 'hca'], ['2026-07', null, 'serviceValues']])
    assert.deepEqual(geld(await jahr(opened, '2026-01')), vorher, 'die Heizperiode 2025/2026 rechnet weiter mit Heizkostenverteilern')
  })
})
