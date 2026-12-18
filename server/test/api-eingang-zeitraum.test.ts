// Integrationstests gegen den echten Server: Belege im Posteingang nach Abrechnungszeitraum (#1029) und die Zeiträume,
// deren Positionen beim Zuordnen in Frage kommen (#1030). Die Oberfläche leitet daraus Gruppen, Filter, Zähler, Sprünge
// und Kandidaten ab (client/src/belegeView.ts, `inboxPeriodKey`, `attachPeriods`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import { periodChanges as periodChangesTable, properties as propertiesTable } from '../src/db/schema.ts'
import type { UploadEntry } from '../../shared/types.ts'
import {
  PDF, RECHNUNGEN, type Server, assessmentOf, evaluate, inDatabase, jsonOf, putJson, startServer, uploadBelegFile, withOllama, withProperties,
} from '../testing/api.ts'

const entryOf = async (s: Server, file: string): Promise<UploadEntry> =>
  (await s.api<UploadEntry[]>('/api/uploads')).find((u) => u.file === file) ?? assert.fail(`der Beleg ${file} fehlt`)

// Rumpf 01.01.–31.07.2026, ab August 2026 August bis Juli: Zwei Zeiträume beginnen 2026.
async function rumpfUndAugust(s: Server): Promise<void> {
  await inDatabase(s, async (db) => { await db.insert(periodChangesTable).values([{ propertyId: 'objekt-1', fromMonth: '2026-08' }]) })
}

test('Posteingang (#1029): Rumpf und neuer Zeitraum im selben Jahr, der Zeitraum der Seite bleibt am Beleg', async () => {
  const s = await startServer()
  try {
    await rumpfUndAugust(s)
    const august = await uploadBelegFile(s, `${PDF}%AUGUST\n`, 'august.pdf', { propertyId: 'objekt-1', year: '2026', period: '2026-08' })
    const rumpf = await uploadBelegFile(s, `${PDF}%RUMPF\n`, 'rumpf.pdf', { propertyId: 'objekt-1', year: '2026', period: '2026-01' })
    assert.equal((await entryOf(s, august)).period, '2026-08')
    assert.equal((await entryOf(s, rumpf)).period, '2026-01')
    // Ein Schlüssel, der für das Objekt kein Zeitraum ist oder nicht im Jahr beginnt, gilt nicht; der Beleg bleibt.
    const krumm = await uploadBelegFile(s, `${PDF}%KRUMM\n`, 'krumm.pdf', { propertyId: 'objekt-1', year: '2026', period: '2026-03' })
    assert.equal((await entryOf(s, krumm)).period ?? null, null)
    const anderesJahr = await uploadBelegFile(s, `${PDF}%JAHR\n`, 'jahr.pdf', { propertyId: 'objekt-1', year: '2025', period: '2026-08' })
    assert.equal((await entryOf(s, anderesJahr)).period ?? null, null)

    // Am Beleg gewählt: Zeitraum und Jahr zusammen.
    const gewaehlt = await putJson(s, `/api/uploads/${rumpf}`, { year: 2026, period: '2026-08' })
    assert.equal(gewaehlt.status, 200, await gewaehlt.clone().text())
    assert.equal((await jsonOf<UploadEntry>(gewaehlt)).period, '2026-08')
    // Ein Zeitraum, den es nicht gibt oder der nicht im Jahr beginnt, ist 400, und nichts ändert sich.
    for (const body of [{ year: 2026, period: '2026-03' }, { year: 2025, period: '2026-08' }, { period: 'August' }]) {
      const falsch = await putJson(s, `/api/uploads/${rumpf}`, body)
      assert.equal(falsch.status, 400, JSON.stringify(body))
    }
    assert.equal((await entryOf(s, rumpf)).period, '2026-08')
    // Ein älterer Tab ändert nur das Jahr: Der Zeitraum gehört zum Jahr und fällt weg.
    assert.equal((await putJson(s, `/api/uploads/${rumpf}`, { year: 2025 })).status, 200)
    const nurJahr = await entryOf(s, rumpf)
    assert.deepEqual([nurJahr.year, nurJahr.period ?? null], [2025, null])
    // Dasselbe Jahr noch einmal lässt den Zeitraum stehen.
    assert.equal((await putJson(s, `/api/uploads/${august}`, { year: 2026 })).status, 200)
    assert.equal((await entryOf(s, august)).period, '2026-08')
  } finally {
    s.stop()
  }
})

// Durchsicht K1: Beim Kalenderobjekt ist der Zeitraum das Jahr; gespeichert wird keiner, auch wenn einer kommt.
test('Posteingang (#1029): beim Kalenderobjekt speichert der Beleg keinen Zeitraum, nur das Jahr', async () => {
  const s = await startServer()
  try {
    const file = await uploadBelegFile(s, `${PDF}%KALENDER\n`, 'kalender.pdf', { propertyId: 'objekt-1', year: '2026', period: '2026-01' })
    const entry = await entryOf(s, file)
    assert.deepEqual([entry.year, entry.period ?? null], [2026, null])
    const gesetzt = await putJson(s, `/api/uploads/${file}`, { year: 2025, period: '2025-01' })
    assert.equal(gesetzt.status, 200, await gesetzt.clone().text())
    const danach = await entryOf(s, file)
    assert.deepEqual([danach.year, danach.period ?? null], [2025, null])
  } finally {
    s.stop()
  }
})

// Durchsicht K2: Mit dem Objekt geht auch der Zeitraum am Beleg; ohne Objekt gälte er nach keinen Regeln.
test('Posteingang (#1029): ein gelöschtes Objekt nimmt den Zeitraum seiner Belege mit', async () => {
  await withProperties(async (s, b) => {
    await inDatabase(s, async (db) => { await db.update(propertiesTable).set({ periodStartMonth: 7 }).where(eq(propertiesTable.id, b.id)) })
    const file = await uploadBelegFile(s, `${PDF}%WEG\n`, 'weg.pdf', { propertyId: b.id, year: '2025', period: '2025-07' })
    assert.equal((await entryOf(s, file)).period, '2025-07')
    assert.equal((await fetch(`${s.base}/api/properties/${b.id}`, { method: 'DELETE' })).status, 200)
    const entry = await entryOf(s, file)
    assert.deepEqual([entry.propertyId, entry.year, entry.period ?? null], [null, 2025, null])
  })
})

// #1030: Juli bis Juni, abgelegt auf der Seite 2025/2026, Rechnung vom 01.03.2026. Nach der Auswertung trägt der Beleg das
// Kalenderjahr 2026; der Zeitraum, in den die Auswertung bucht, ist 2025/2026, und dessen Positionen kommen in Frage.
test('Eingang (#1030): nach der Auswertung nennt der Beleg den Zeitraum der Buchung, bei Juli bis Juni 2025/2026', async () => {
  await withOllama(async (s) => {
    await inDatabase(s, async (db) => { await db.update(propertiesTable).set({ periodStartMonth: 7 }).where(eq(propertiesTable.id, 'objekt-1')) })
    const file = await uploadBelegFile(s, `${PDF}%NACHTRAG\n`, 'nachtrag.pdf', { propertyId: 'objekt-1', year: '2025', period: '2025-07' })
    const a = assessmentOf(await evaluate(s, 'NACHTRAG', { existingFile: file, propertyId: 'objekt-1', year: '2025', period: '2025-07' }))
    assert.equal(a.targetPeriod, '2025-07')
    const entry = await entryOf(s, file)
    assert.equal(entry.year, 2026, 'das Jahr am Beleg ist das Kalenderjahr der Rechnung')
    assert.equal(entry.period ?? null, null, 'das geänderte Jahr leert den Zeitraum der Seite')
    assert.equal(entry.assessment?.period, '2025-07')
    assert.deepEqual(entry.assessment?.periods, ['2025-07'])
    // Durchsicht S1: Der Zeitraum folgt der Auswertung; ein anderer am Beleg wird abgelehnt statt still übergangen.
    const anders = await putJson(s, `/api/uploads/${file}`, { year: 2026, period: '2026-07' })
    assert.equal(anders.status, 409, await anders.clone().text())
    assert.match((await jsonOf<{ error: string }>(anders)).error, /folgt der Auswertung/)
    const unveraendert = await entryOf(s, file)
    assert.deepEqual([unveraendert.year, unveraendert.period ?? null, unveraendert.assessment?.period], [2026, null, '2025-07'])
    // Nachprüfung S1: Ein Zeitraum in einem anderen Jahr bleibt wählbar, und die Auswertung zieht mit wie auf main.
    const frueher = await putJson(s, `/api/uploads/${file}`, { year: 2024, period: '2024-07' })
    assert.equal(frueher.status, 200, await frueher.clone().text())
    const gezogen = await entryOf(s, file)
    assert.deepEqual([gezogen.year, gezogen.period ?? null, gezogen.assessment?.period], [2024, '2024-07', '2024-07'])
  }, { invoices: RECHNUNGEN })
})

// Nachprüfung S1: Ob ein Zeitraum geht, entscheidet allein, wohin die Auswertung danach bucht (`periodAfterPlacing`). Sie
// zieht in genau den gewählten Zeitraum, auch wenn zwei im Jahr beginnen (Rumpf 01.01.–31.07.2026 und ab August).
test('Eingang (#1029): die Auswertung zieht in den gewählten Zeitraum, außer das Rechnungsdatum bindet sie', async () => {
  await withOllama(async (s) => {
    await rumpfUndAugust(s)
    const vorjahr = assessmentOf(await evaluate(s, 'VORJAHR', { propertyId: 'objekt-1', year: '2025', period: '2025-01' }))
    assert.equal((await entryOf(s, vorjahr.file)).assessment?.period, '2025-01')
    const august = await putJson(s, `/api/uploads/${vorjahr.file}`, { year: 2026, period: '2026-08' })
    assert.equal(august.status, 200, await august.clone().text())
    const gezogen = await entryOf(s, vorjahr.file)
    assert.deepEqual([gezogen.year, gezogen.period ?? null, gezogen.assessment?.period], [2026, '2026-08', '2026-08'])
    // Im selben Jahr zurück in den Rumpf: Das Rechnungsdatum (2025) bindet nicht, die Auswertung zieht mit.
    const rumpf = await putJson(s, `/api/uploads/${vorjahr.file}`, { year: 2026, period: '2026-01' })
    assert.equal(rumpf.status, 200, await rumpf.clone().text())
    assert.equal((await entryOf(s, vorjahr.file)).assessment?.period, '2026-01')

    // Ohne Rechnungsdatum, Ziel der Rumpf: im selben Jahr in den August (vorher 409 über das Startjahr).
    const ohneDatum = assessmentOf(await evaluate(s, 'HAUSMEISTER', { propertyId: 'objekt-1', year: '2026', period: '2026-01' }))
    assert.equal((await entryOf(s, ohneDatum.file)).assessment?.period, '2026-01')
    const august2 = await putJson(s, `/api/uploads/${ohneDatum.file}`, { year: 2026, period: '2026-08' })
    assert.equal(august2.status, 200, await august2.clone().text())
    const gezogen2 = await entryOf(s, ohneDatum.file)
    assert.deepEqual([gezogen2.year, gezogen2.period ?? null, gezogen2.assessment?.period], [2026, '2026-08', '2026-08'])

    // Bindet das Rechnungsdatum (01.03.2026 im Rumpf), führt das Jahr 2026 nicht in den August: 409, nichts geändert.
    const nachtrag = assessmentOf(await evaluate(s, 'NACHTRAG', { propertyId: 'objekt-1', year: '2026', period: '2026-01' }))
    assert.equal((await putJson(s, `/api/uploads/${nachtrag.file}`, { year: 2025, period: '2025-01' })).status, 200)
    const gebunden = await putJson(s, `/api/uploads/${nachtrag.file}`, { year: 2026, period: '2026-08' })
    assert.equal(gebunden.status, 409, await gebunden.clone().text())
    const stehen = await entryOf(s, nachtrag.file)
    assert.deepEqual([stehen.year, stehen.period ?? null, stehen.assessment?.period], [2025, '2025-01', '2025-01'])
  }, { invoices: RECHNUNGEN })
})

// Nachprüfung S1: Mit dem Objekt wechselt die Auswertung in dessen Regeln; dieselbe Voraussage entscheidet. Rechnung vom
// 01.03.2026, neues Objekt Juli bis Juni: 2026/2027 bucht sie nicht (das Datum führt nach 2025/2026), 2025/2026 schon.
test('Eingang (#1029): beim Wechsel des Objekts entscheidet dieselbe Voraussage', async () => {
  await withOllama(async (s) => {
    const b = await s.api<{ id: string }>('/api/properties', { method: 'POST', body: JSON.stringify({ name: 'Gartenweg 3', kind: 'etw' }) })
    await inDatabase(s, async (db) => { await db.update(propertiesTable).set({ periodStartMonth: 7 }).where(eq(propertiesTable.id, b.id)) })
    const nachtrag = assessmentOf(await evaluate(s, 'NACHTRAG', { propertyId: 'objekt-1', year: '2026' }))
    const falsch = await putJson(s, `/api/uploads/${nachtrag.file}`, { propertyId: b.id, year: 2026, period: '2026-07' })
    assert.equal(falsch.status, 409, await falsch.clone().text())
    const stehen = await entryOf(s, nachtrag.file)
    assert.deepEqual([stehen.propertyId, stehen.year, stehen.assessment?.propertyId], ['objekt-1', 2026, 'objekt-1'])
    const richtig = await putJson(s, `/api/uploads/${nachtrag.file}`, { propertyId: b.id, year: 2025, period: '2025-07' })
    assert.equal(richtig.status, 200, await richtig.clone().text())
    const gezogen = await entryOf(s, nachtrag.file)
    assert.deepEqual([gezogen.propertyId, gezogen.period ?? null, gezogen.assessment?.propertyId, gezogen.assessment?.period], [b.id, '2025-07', b.id, '2025-07'])
  }, { invoices: RECHNUNGEN })
})

// #1030 mit #1027: Ein Leistungszeitraum über zwei Zeiträume bietet die Positionen beider an; mit #985 (S1) der gewählte
// Zeitraum, wenn nur das Rechnungsdatum woandershin bucht.
test('Eingang (#1030): Leistungszeitraum über zwei Zeiträume und gewählter Zeitraum als zweites Ziel', async () => {
  await withOllama(async (s) => {
    await inDatabase(s, async (db) => { await db.update(propertiesTable).set({ periodStartMonth: 7 }).where(eq(propertiesTable.id, 'objekt-1')) })
    const jahr = assessmentOf(await evaluate(s, 'JAHRESBESCHEID', { propertyId: 'objekt-1', year: '2026', period: '2026-07' }))
    const geteilt = await entryOf(s, jahr.file)
    assert.equal(geteilt.assessment?.period, jahr.targetPeriod)
    assert.deepEqual([...(geteilt.assessment?.periods ?? [])].sort(), ['2025-07', '2026-07'])
    // Gewählt 2023/2024, Rechnung vom 01.03.2026: gebucht wird nach dem Datum in 2025/2026, der gewählte steht zur Wahl.
    const nachtrag = assessmentOf(await evaluate(s, 'NACHTRAG', { propertyId: 'objekt-1', year: '2023', period: '2023-07' }))
    assert.equal(nachtrag.targetPeriod, '2025-07')
    assert.deepEqual((await entryOf(s, nachtrag.file)).assessment?.periods, ['2025-07', '2023-07'])
  }, { invoices: RECHNUNGEN })
})
