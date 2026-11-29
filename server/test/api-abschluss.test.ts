// Integrationstests gegen den echten Server: Abschließen einer Abrechnung mit Hinweisen der Stufe
// `error` nur nach Bestätigung (#319), für die Abrechnung des Objekts und die Heizkostenabrechnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, FuelDelivery, FuelGapQuestion, HeatingPlant, Notice, Settlement, Unit } from '../../shared/types.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setSentAt } from '../src/db/repository.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { type Server, besideServer, errorFrom, inDatabase, jsonOf, restore, startServer, startServerIn } from '../testing/api.ts'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD } from '../src/frozenStand.ts'
import { APP_VERSION } from '../src/version.ts'

type Question = { error: string; errorNotices?: Notice[]; errorToken?: string; fuelGaps?: FuelGapQuestion[] }

const sender = (s: Server) => (url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

// Zwei Mietverhältnisse einer Wohnung, die sich im Juli überschneiden: `tenancy.overlap`, Stufe `error`.
async function overlapping(s: Server, unitId: string) {
  await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId, tenantName: 'A', persons: 1, start: '2024-01-01', end: '2025-07-31', prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
  await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId, tenantName: 'B', persons: 1, start: '2025-07-01', end: null, prepayments: [{ from: '2025-07', monthlyCents: 10000 }] }) })
}

test('Abschließen (#319): Fehler fragen nach, Bestätigung schließt ab, ein Tab ohne Bestätigung schließt nicht still ab', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await overlapping(s, unit.id)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((live.notices ?? []).some((n) => n.code === 'tenancy.overlap' && n.level === 'error'), 'Vorbedingung: ein Fehler in der Abrechnung')

    // Wie ein Tab von vor dem Update: ohne Bestätigung.
    const gefragt = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(gefragt.status, 409)
    const body = await jsonOf<Question>(gefragt)
    assert.match(body.error, /Fehler/)
    assert.match(body.error, /Mietverhältnisse überschneiden sich/)
    assert.equal(body.fuelGaps, undefined, 'ohne Lücke keine Liste, sonst fragte ein alter Tab nach einer Schätzung')
    const overlap = body.errorNotices?.find((n) => n.code === 'tenancy.overlap')
    assert.ok(overlap, 'die Liste nennt den Fehler')
    assert.equal(overlap.title, 'Mietverhältnisse überschneiden sich')
    assert.ok(overlap.text.length > 0)
    assert.equal(overlap.subject?.kind, 'tenancy')
    assert.ok((body.errorNotices ?? []).every((n) => n.level === 'error'))
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null, 'nichts eingefroren')

    assert.equal((await send('/api/settlement/2025/close', 'POST', { despiteErrors: 'ja' })).status, 409, 'eine fremde Marke bestätigt nichts')
    assert.equal((await send('/api/settlement/2025/close', 'POST', { despiteErrors: true })).status, 400, 'eine Bestätigung ohne Marke gibt es nicht')
    const markeA = body.errorToken ?? assert.fail('keine Prüfmarke')

    // S1: Kommt zwischen Rückfrage und Bestätigung ein Fehler dazu, gilt die Bestätigung nicht.
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Gartenpflege', description: 'Garten', amountCents: 10000, key: 'custom', customShares: { [unit.id]: 150 } }) })
    const neu = await send('/api/settlement/2025/close', 'POST', { despiteErrors: markeA })
    assert.equal(neu.status, 409)
    const neuBody = await jsonOf<Question>(neu)
    assert.ok(neuBody.errorNotices?.some((n) => n.code === 'custom.over-100'), 'die neue Liste nennt den neuen Fehler')
    assert.notEqual(neuBody.errorToken, markeA)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)

    assert.equal((await send('/api/settlement/2025/close', 'POST', { despiteErrors: neuBody.errorToken })).status, 201)
    assert.notEqual((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

test('Abschließen (#319): Hinweise der Stufe warning und hint brauchen keine Bestätigung', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    // Eine Wohnung ohne Fläche beim Flächenschlüssel: `basis.unit-no-area`, Stufe `warning`.
    const ohneFlaeche = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'OG', areaM2: 0, participates: true }) })
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    for (const [u, name] of [[unit.id, 'A'], [ohneFlaeche.id, 'B']] as const) {
      await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: u, tenantName: name, persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
    }
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.ok((live.notices ?? []).some((n) => n.level === 'warning'), 'Vorbedingung: eine Warnung')
    assert.ok(!(live.notices ?? []).some((n) => n.level === 'error'), 'Vorbedingung: kein Fehler')
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
  } finally {
    s.stop()
  }
})

// Systemprüfung: drei Wohnungen mit Kaltwasserzähler, einer läuft rückwärts (Endstand 250 nach Anfang 300). Vorher
// verteilte die Abrechnung 900 € als 900, 900 und -900, ohne Hinweis, und ließ sich mit 201 abschließen.
test('Abschließen: negativer Verbrauch im Verteilschlüssel ist ein Fehler der Abrechnung und fragt nach', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    for (const [name, from, to] of [['A', 100, 150], ['B', 200, 250], ['C', 300, 250]] as const) {
      const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 60, participates: true }) })
      await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: name, persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
      const meter = await s.api<{ id: string }>('/api/meters', { method: 'POST', body: JSON.stringify({ name: `Wasser ${name}`, unitId: unit.id, type: 'kaltwasser', unit: 'm³' }) })
      await s.api('/api/readings', { method: 'POST', body: JSON.stringify({ meterId: meter.id, date: '2024-12-31', value: from }) })
      await s.api('/api/readings', { method: 'POST', body: JSON.stringify({ meterId: meter.id, date: '2025-12-31', value: to }) })
    }
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 90000, key: 'meter', meterType: 'kaltwasser' }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual((live.notices ?? []).filter((n) => n.level === 'error').map((n) => [n.code, n.subject?.kind]), [['meter.negative-in-key', 'meter']])
    assert.deepEqual(live.statements.map((st) => st.totalShareCents), [0, 0, 0], 'kein Mieter trägt mehr als die Rechnung, keiner einen negativen Anteil')
    const gefragt = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(gefragt.status, 409)
    const body = await jsonOf<Question>(gefragt)
    assert.deepEqual(body.errorNotices?.map((n) => n.code), ['meter.negative-in-key'])
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null, 'nichts eingefroren')
    assert.equal((await send('/api/settlement/2025/close', 'POST', { despiteErrors: body.errorToken })).status, 201)
  } finally {
    s.stop()
  }
})

test('Abschließen der Heizkostenabrechnung (#319): Fehler fragen nach, Bestätigung schließt ab', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    await overlapping(s, unit.id)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(`/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(`/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 5000]))]))
    const ein = await send(`/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })
    assert.equal(ein.status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 }) })
    const url = `/api/heating-settlement/${plant.id}/2025-05`
    const live = await s.api<Settlement>(url)
    assert.ok((live.notices ?? []).some((n) => n.level === 'error'), 'Vorbedingung: ein Fehler in der Heizkostenabrechnung')

    const gefragt = await send(`${url}/close`, 'POST', {})
    assert.equal(gefragt.status, 409)
    const body = await jsonOf<Question>(gefragt)
    assert.ok((body.errorNotices ?? []).length > 0)
    assert.ok((body.errorNotices ?? []).every((n) => n.level === 'error'))
    assert.equal((await s.api<Settlement>(url)).closed, null)
    assert.equal((await send(`${url}/close`, 'POST', { despiteErrors: body.errorToken })).status, 201)
    assert.notEqual((await s.api<Settlement>(url)).closed, null)
  } finally {
    s.stop()
  }
})

test('Abschließen (#319): Lücke und Fehler in einer Rückfrage; eine Schätzung ohne Bestätigung fällt zurück', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 80, participates: true }) })
    await overlapping(s, unit.id)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'manual' }))
    // Die Rechnung reicht bis Ende Juni; für das zweite Halbjahr fehlt sie.
    const d = await jsonOf<FuelDelivery>(await send(`/api/heating-plants/${plant.id}/deliveries`, 'POST', { label: 'Gas 1. Halbjahr', invoiceFrom: '2025-01-01', invoiceTo: '2025-06-30' }))
    await s.api<CostItem>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 300000, key: 'area', heatingPlantId: plant.id, fuelDeliveryId: d.id }) })

    const gefragt = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(gefragt.status, 409)
    const body = await jsonOf<Question>(gefragt)
    assert.equal(body.fuelGaps?.length, 1, 'die Lücke')
    assert.ok(body.errorNotices?.some((n) => n.code === 'tenancy.overlap'), 'und der Fehler in derselben Antwort')
    assert.match(body.error, /fehlt eine Rechnung/)
    assert.match(body.error, /Fehler/)

    // Ein Tab von vor dem Update beantwortet nur die Lücke: Es bleibt bei der Rückfrage, und die Schätzung fällt zurück.
    const nurLuecke = await send('/api/settlement/2025/close', 'POST', { fuelEstimates: 'estimate' })
    assert.equal(nurLuecke.status, 409)
    const zweite = await jsonOf<Question>(nurLuecke)
    assert.equal(zweite.fuelGaps, undefined)
    assert.ok((zweite.errorNotices ?? []).length > 0)
    assert.ok(!(await s.api<FuelDelivery[]>(`/api/heating-plants/${plant.id}/deliveries`)).some((x) => x.estimated), 'keine Schätzung ohne Abschluss')
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)

    assert.equal((await send('/api/settlement/2025/close', 'POST', { fuelEstimates: 'estimate', despiteErrors: zweite.errorToken })).status, 201)
    assert.ok((await s.api<FuelDelivery[]>(`/api/heating-plants/${plant.id}/deliveries`)).some((x) => x.estimated))
  } finally {
    s.stop()
  }
})

// #337: Ein Versanddatum nach heute meldete die Frist als „gewahrt“, eines vor dem Ende des Zeitraums kann nicht stimmen.
// Beide Grenzen gelten (inklusiv). „Heute“ hat einen Tag Spielraum: Die Oberfläche rechnet in der Zeitzone des Browsers,
// der Server in UTC. Ein gespeichertes Datum, das so nicht mehr angenommen würde, bleibt lesbar und lässt sich leeren.
test('Versanddatum (#337): nicht nach heute, nicht vor dem Ende des Zeitraums; ein gespeichertes bleibt lesbar', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const send = sender(s)
    const closed = async () => (await s.api<Settlement>('/api/settlement/2025')).closed
    const zukunft = await send('/api/settlement/2025/close', 'POST', { sentAt: '2026-03-12' })
    assert.equal(zukunft.status, 400)
    assert.equal(await errorFrom(zukunft), 'Das Versanddatum liegt nach heute. Tragen Sie den Tag ein, an dem die Abrechnung an die Mieter ging.')
    const vorher = await send('/api/settlement/2025/close', 'POST', { sentAt: '2025-12-30' })
    assert.equal(vorher.status, 400)
    assert.match(await errorFrom(vorher), /vor dem Ende des Abrechnungszeitraums am 31\.12\.2025/)
    assert.equal(await closed(), null, 'nichts eingefroren')

    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    for (const [sentAt, status] of [['2025-12-31', 200], ['2026-03-10', 200], ['2026-03-11', 200], ['2026-03-12', 400], ['2025-12-30', 400]] as const) {
      assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt })).status, status, sentAt)
    }
    assert.equal((await closed())?.sentAt, '2026-03-11', 'ein abgelehntes Datum ändert nichts')

    // Bestand: ein Datum von vor #337, das heute abgelehnt würde.
    const property = (await s.api<{ id: string }[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    await inDatabase(s, (db) => setSentAt(db, property, calendarPeriod(2025), '2027-01-01'))
    assert.equal((await closed())?.sentAt, '2027-01-01', 'gelesen wird es weiter')
    assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt: '2027-01-01' })).status, 200, 'unverändert geschickt ist es keine Änderung')
    assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt: null })).status, 200, 'leeren geht')
    assert.equal((await closed())?.sentAt, null)
  } finally {
    s.stop()
  }
})

// ---------- Formatkennung im eingefrorenen Stand (#759) ----------

// Der gespeicherte Stand einer Tabelle, roh aus der Datei gelesen (ohne den Leser des Servers, der sie gerade prüft).
async function storedStands(s: Server, table: string): Promise<Record<string, unknown>[]> {
  const beside = await besideServer(s.dataDir)
  try {
    return beside.rows(`SELECT settlement FROM ${table} ORDER BY rowid`).map((row) => {
      const stand: unknown = JSON.parse(String(row[0]))
      return stand !== null && typeof stand === 'object' && !Array.isArray(stand) ? Object.fromEntries(Object.entries(stand)) : assert.fail(`${table}: kein Objekt`)
    })
  } finally {
    beside.close()
  }
}

async function oneTenancy(s: Server): Promise<Unit> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
  await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'A', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
  return unit
}

test('Formatkennung (#759): Abschließen schreibt Format und Programmversion, Wiederöffnen behält sie im Verlauf, Wiederabschließen schreibt neu', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await oneTenancy(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const [first] = await storedStands(s, 'closed_settlements')
    assert.equal(first?.[FROZEN_FORMAT_FIELD], FROZEN_FORMAT)
    assert.equal(first?.[FROZEN_VERSION_FIELD], APP_VERSION)
    assert.equal(typeof first?.selfUsedShareCents, 'number', 'der Stand selbst ist der, den die Berechnung lieferte')

    assert.equal((await send('/api/settlement/2025/close', 'DELETE')).status, 200)
    const [history] = await storedStands(s, 'closed_settlement_history')
    assert.equal(history?.[FROZEN_FORMAT_FIELD], FROZEN_FORMAT, 'der Verlauf trägt die Kennung des zugestellten Stands')
    assert.equal(history?.[FROZEN_VERSION_FIELD], APP_VERSION)

    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const [again] = await storedStands(s, 'closed_settlements')
    assert.equal(again?.[FROZEN_FORMAT_FIELD], FROZEN_FORMAT)
    assert.equal(again?.[FROZEN_VERSION_FIELD], APP_VERSION)
    // Die Seite bekommt den Stand samt Kennung; sie liest nur, was sie kennt.
    const page = await s.api<Settlement>('/api/settlement/2025')
    assert.notEqual(page.closed, null)
  } finally {
    s.stop()
  }
})

test('Formatkennung (#759): auch die getrennt abgeschlossene Heizkostenabrechnung (Weg d) trägt Format und Version', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await oneTenancy(s)
    const { plant } = await jsonOf<{ plant: HeatingPlant }>(await send('/api/heating-plants', 'POST', { energy: 'gas', method: 'service' }))
    const marke = async (url: string, body: unknown) => (await jsonOf<{ token: string }>(await send(url, 'POST', body))).token
    const regeln = { startMonth: 5, changes: [] }
    await send(`/api/heating-plants/${plant.id}/period`, 'PUT', { rules: regeln, answers: { understood: true, token: await marke(`/api/heating-plants/${plant.id}/period/preview`, { rules: regeln }) } })
    const getrennt = { separate: true, month: '2025-05' }
    const vorschau = await jsonOf<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(await send(`/api/heating-plants/${plant.id}/separate/preview`, 'POST', getrennt))
    const stufen = Object.fromEntries(vorschau.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 5000]))]))
    assert.equal((await send(`/api/heating-plants/${plant.id}/separate`, 'PUT', { ...getrennt, answers: { understood: true, steps: stufen, token: vorschau.token } })).status, 200)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-05', category: 'Heizung und Warmwasser', description: 'Messdienst', amountCents: 150000, key: 'area', heatingPlantId: plant.id, taxYear: 2026 }) })
    const url = `/api/heating-settlement/${plant.id}/2025-05`
    const live = await s.api<Settlement>(url)
    const token = (live.notices ?? []).some((n) => n.level === 'error') ? (await jsonOf<Question>(await send(`${url}/close`, 'POST', {}))).errorToken : undefined
    assert.equal((await send(`${url}/close`, 'POST', token ? { despiteErrors: token } : {})).status, 201)
    const [stand] = await storedStands(s, 'closed_heating_settlements')
    assert.equal(stand?.[FROZEN_FORMAT_FIELD], FROZEN_FORMAT)
    assert.equal(stand?.[FROZEN_VERSION_FIELD], APP_VERSION)
  } finally {
    s.stop()
  }
})

test('Formatkennung (#759): ein Stand aus einem neueren Format wird nicht still mit 0 gelesen, die Datenrouten sagen es', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await oneTenancy(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    assert.equal((await send('/api/taxreport/2025', 'GET')).status, 200)
    // Wie ihn eine neuere Version schriebe, die ein Feld umbenannt hat.
    const beside = await besideServer(s.dataDir)
    try {
      beside.exec(`UPDATE closed_settlements SET settlement = json_set(json_remove(settlement, '$.selfUsedShareCents'), '$.ownShareCents', 0, '$.${FROZEN_FORMAT_FIELD}', ${FROZEN_FORMAT + 1}, '$.${FROZEN_VERSION_FIELD}', '9.0.0')`)
    } finally {
      beside.close()
    }
    for (const route of ['/api/settlement/2025', '/api/taxreport/2025', '/api/rentledger/2025']) {
      const res = await send(route, 'GET')
      assert.equal(res.status, 503, `${route}: HTTP ${res.status}`)
      const message = await errorFrom(res)
      assert.match(message, /neueren Version von Mietfuchs \(9\.0\.0\)/)
      assert.match(message, /rechnet deshalb nicht mit ihr/)
    }
  } finally {
    s.stop()
  }
})

test('Formatkennung (#759, K2): mit einem Stand aus einem neueren Format gehen Backup und Wiederherstellen weiter, die Meldung nennt den Rückweg', async () => {
  const s = await startServer()
  try {
    const send = sender(s)
    await oneTenancy(s)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }) })
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const before = await fetch(`${s.base}/api/backup`)
    assert.equal(before.status, 200)
    const backupBefore = Buffer.from(await before.arrayBuffer())
    const beside = await besideServer(s.dataDir)
    try {
      beside.exec(`UPDATE closed_settlements SET settlement = json_set(settlement, '$.${FROZEN_FORMAT_FIELD}', ${FROZEN_FORMAT + 1}, '$.${FROZEN_VERSION_FIELD}', '9.0.0')`)
    } finally {
      beside.close()
    }
    const blocked = await send('/api/settlement/2025', 'GET')
    assert.equal(blocked.status, 503)
    assert.match(await errorFrom(blocked), /spielen Sie ein Backup von vor dem Wechsel zurück/)
    // Der Bestand lässt sich trotzdem sichern, so wie er ist ...
    const backup = await fetch(`${s.base}/api/backup`)
    assert.equal(backup.status, 200, await backup.clone().text())
    assert.equal(backup.headers.get('content-type'), 'application/zip')
    // ... und ein Backup von vorher zurückspielen: Danach rechnet der Server wieder.
    const restored = await restore(s, backupBefore)
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    assert.equal((await send('/api/settlement/2025', 'GET')).status, 200)
  } finally {
    s.stop()
  }
})
