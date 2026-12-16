// Eigene Heizkostenabrechnung und eigener Zeitraum der Heizung (Systemprüfung 20.11.2026): Wer zuerst die eigene
// Abrechnung einrichtet, kann den Zeitraum der Heizung danach nicht ändern, denn die Heizperiode trägt Angaben. Die
// Ablehnung nennt den Weg, und der Weg stimmt: Nach dem Zurückstellen auf „Niemand“ bleibt keine Angabe zurück.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { openDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity } from '../src/db/repository.ts'
import { createHeatingPlant, updateHeatingPlant } from '../src/db/heating.ts'
import { setUpSelf } from '../src/db/heatingSelf.ts'
import { previewHeatingPeriodChange } from '../src/db/heatingPeriodChange.ts'
import { saveCo2Statement } from '../src/db/co2.ts'
import { heatingPeriods } from '../src/db/schema.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'

type Opened = Awaited<ReturnType<typeof openDatabase>>
async function withDatabase(run: (opened: Opened) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-heizperiode-eigene-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await run(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}
let ids = 0
const newId = () => `neu-${++ids}`
const TODAY = '2026-02-01'
const OWN = { startMonth: 5, changes: [] }
const SETUP = {
  period: '2025-01', heatConsumptionPct: 70, waterConsumptionPct: 70, insulationRule: 'notApplies', hotWater: 'combined', capture: 'heatMeter', dhwHeatMeter: true, totalHeatMeter: false,
  items: [{ id: 'gas', heatingPart: 'fuel', heatingTarget: 'both' }],
}

async function haus(opened: Opened): Promise<void> {
  await opened.write(async (db) => {
    for (const [u, area] of [['a', 60], ['b', 80]] as const) {
      await createEntity(db, 'units', u, { propertyId: 'objekt-1', name: u.toUpperCase(), areaM2: area, participates: true })
      await createEntity(db, 'tenancies', `t${u}`, { unitId: u, tenantName: `Mieter ${u.toUpperCase()}`, persons: 1, start: '2020-01-01' })
    }
    await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method: 'manual' })
    await createEntity(db, 'costItems', 'gas', { propertyId: 'objekt-1', period: '2025-01', category: HEATING_CATEGORY, description: 'Gas', amountCents: 600000, key: 'area' })
  })
}
const preview = async (opened: Opened) => (await opened.read((db) => previewHeatingPeriodChange(db, 'hp', OWN, TODAY))) ?? assert.fail('keine Vorschau')

test('Zeitraum der Heizung nach der eigenen Abrechnung: die Ablehnung nennt den Weg über „Niemand“', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', SETUP, TODAY, newId))
    const blocked = (await preview(opened)).blocked
    assert.equal(blocked.length, 1)
    // #761: Die Sperre nennt, was erfasst ist; das automatische Warmwasser der Einrichtung gehört zum Anteil.
    assert.match(blocked[0], /^Für die Heizperiode 2025 ist erfasst: der Anteil nach Verbrauch\. /)
    assert.match(blocked[0], /an der Anlage auf „✎ Bearbeiten“.*„Niemand“.*„Zeitraum der Heizung ändern“.*richten.*danach neu ein\.$/s)
    assert.doesNotMatch(blocked[0], /späteren Version|Entfernen Sie/)
  })
})

// #761: Messdienst mit gespeicherten CO₂-Angaben. Vorher sprach die Sperre zuerst von der eigenen Heizkostenabrechnung und
// „Niemand“; beides gibt es beim Messdienst nicht. Jetzt nennt sie die CO₂-Angaben und den Weg über die Seite Heizkosten.
test('#761: Zeitraum der Heizung beim Messdienst mit CO₂-Angaben: die Sperre nennt die CO₂-Angaben, nicht „Niemand“', async () => {
  await withDatabase(async (opened) => {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'a', { propertyId: 'objekt-1', name: 'A', areaM2: 60, participates: true })
      await createEntity(db, 'tenancies', 'ta', { unitId: 'a', tenantName: 'Mieter A', persons: 1, start: '2020-01-01' })
      await createHeatingPlant(db, 'hp', 'objekt-1', { energy: 'gas', method: 'service' })
      await createEntity(db, 'costItems', 'ms', { propertyId: 'objekt-1', period: '2025-01', category: HEATING_CATEGORY, description: 'Messdienst', amountCents: 100500, key: 'amounts', tenancyAmounts: { ta: 100000 } })
      await saveCo2Statement(db, 'hp', '2025-01', { method: 'serviceDeducted', serviceUsersTotalCents: 100000, serviceLandlordCents: 500, serviceUnitsCount: 1, serviceEmissionsKg: 2400, serviceAreaM2: 60 })
    })
    const blocked = (await preview(opened)).blocked
    assert.equal(blocked.length, 1)
    assert.match(blocked[0], /^Für die Heizperiode 2025 ist erfasst: CO₂-Angaben\. Den Zeitraum einer Heizperiode mit solchen Angaben ändert Mietfuchs nicht\. Entfernen Sie CO₂-Angaben zuerst auf der Seite Heizkosten bei dieser Heizperiode \(Karte „CO₂-Kosten“\)/)
    assert.doesNotMatch(blocked[0], /Niemand|eigenen Heizkostenabrechnung/)
  })
})

test('Zurück auf „Niemand“: die Angaben der Einrichtung sind weg, der Zeitraum der Heizung lässt sich ändern', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', { ...SETUP, above70Agreed: true, heatConsumptionPct: 80 }, TODAY, newId))
    // Durchsicht: Die Rückfrage nennt alles, was mit entfällt, nicht nur die Anteile.
    await assert.rejects(opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'manual' })),
      (e: unknown) => e instanceof Error && /Anteile nach Verbrauch der offenen Heizperioden werden dabei verworfen, ebenso die Angabe, dass ein höherer Anteil nach Verbrauch vereinbart ist \(§ 10 HeizkostenV\), und beim Warmwasser die Angabe „gemessen“ aus der Einrichtung/.test(e.message))
    await opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'manual', convertItems: 'area' }))
    assert.deepEqual(await opened.read((db) => db.select().from(heatingPeriods).where(eq(heatingPeriods.plantId, 'hp'))), [])
    assert.deepEqual((await preview(opened)).blocked, [])
  })
})

test('Zurück auf „Niemand“: eine eigene Angabe zum Warmwasser bleibt, und die Sperre mit ihr', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', SETUP, TODAY, newId))
    await opened.write((db) => db.update(heatingPeriods).set({ dhwMethod: 'volumeFormula', dhwVolumeM3: 120, dhwTempC: 60 }).where(eq(heatingPeriods.plantId, 'hp')))
    await opened.write((db) => updateHeatingPlant(db, 'hp', { method: 'manual', convertItems: 'area' }))
    const [row] = await opened.read((db) => db.select().from(heatingPeriods).where(eq(heatingPeriods.plantId, 'hp')))
    assert.deepEqual([row?.dhwMethod, row?.dhwVolumeM3, row?.heatConsumptionPct], ['volumeFormula', 120, null])
    assert.equal((await preview(opened)).blocked.length, 1)
  })
})

// Durchsicht K4: Eigene Abrechnung ohne Anteil (zurück auf „Niemand“), eine eigene Angabe zum Warmwasser bleibt. Der Satz nennt
// die Karte auf der Seite Heizkosten statt nur die Seite, und keinen Weg über „Niemand“.
test('#761 K4: eigene Abrechnung ohne Anteil, Warmwasser erfasst: der Satz nennt die Karte „Warmwasser“', async () => {
  await withDatabase(async (opened) => {
    await haus(opened)
    await opened.write((db) => setUpSelf(db, 'hp', SETUP, TODAY, newId))
    await opened.write((db) => db.update(heatingPeriods).set({ heatConsumptionPct: null, waterConsumptionPct: null, insulationRule: null, above70Agreed: null, dhwMethod: 'volumeFormula', dhwVolumeM3: 120, dhwTempC: 60 }).where(eq(heatingPeriods.plantId, 'hp')))
    const [text] = (await preview(opened)).blocked
    assert.equal(text, 'Für die Heizperiode 2025 ist erfasst: Angaben zum Warmwasser. Den Zeitraum einer Heizperiode mit solchen Angaben ändert Mietfuchs nicht. Entfernen Sie Angaben zum Warmwasser zuerst auf der Seite Heizkosten bei dieser Heizperiode (Karte „Warmwasser“) und tragen Sie sie nach dem Wechsel in der neuen Heizperiode wieder ein.')
  })
})
