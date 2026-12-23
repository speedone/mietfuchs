// Integrationstests gegen den echten Server: Abschließen einer Abrechnung mit Hinweisen der Stufe
// `error` nur nach Bestätigung (#319), für die Abrechnung des Objekts und die Heizkostenabrechnung.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, FuelDelivery, FuelGapQuestion, HeatingPlant, Notice, PrepaymentArrear, RentLedger, RentStatementView, Settlement, SettlementClaims, TaxReport, Tenancy, Unit } from '../../shared/types.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setSentAt } from '../src/db/repository.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { type Server, besideServer, errorFrom, inDatabase, jsonOf, restore, startServer, startServerIn } from '../testing/api.ts'
import { FROZEN_FORMAT, FROZEN_FORMAT_FIELD, FROZEN_VERSION_FIELD } from '../src/frozenStand.ts'
import { APP_VERSION } from '../src/version.ts'
import { journalOf, previewOf, revertRaw } from '../testing/revert.ts'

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
    // #1014: Die Rückfrage reicht die Teile des Hinweises weiter (die Oberfläche zeigt sie gegliedert), ohne Marke.
    assert.ok(overlap.finding && overlap.text.startsWith(overlap.finding.slice(0, 20)), 'Befund in der Rückfrage')
    assert.doesNotMatch(JSON.stringify(body), /[\uE000-\uE002]/)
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

// ---------- #790: gezahlte statt vereinbarte Vorauszahlungen beim Abschluss ----------

type ArrearsQuestion = Question & { prepaymentArrears?: PrepaymentArrear[]; prepaymentToken?: string }

// Ein Mieter, 500 € kalt + 100 € Vorauszahlung, ausgezogen am 31.12.2025. Januar bis November je 600 € gezahlt,
// Dezember nichts: Offen sind 100 € Vorauszahlung und 500 € Kaltmiete. Kosten 1.000 €, vereinbart 1.200 €, gezahlt 1.100 €.
async function prepaymentInArrears(s: Server): Promise<Tenancy> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
  const tenancy = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
    unitId: unit.id, tenantName: 'Erika', persons: 1, start: '2024-01-01', end: '2025-12-31',
    prepayments: [{ from: '2024-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
  }) })
  for (let m = 1; m <= 11; m++) {
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 60000 }) })
  }
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area' }) })
  return tenancy
}

const arrearsServer = () => startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })

test('Abschließen bei Rückstand (#790): ohne Wahl 409 mit beiden Beträgen und Marke, nichts eingefroren', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const tenancy = await prepaymentInArrears(s)
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(live.prepaymentArrears, [{ tenancyId: tenancy.id, tenantName: 'Erika', unitName: 'EG', agreedCents: 120000, paidCents: 110000, openCents: 10000 }])
    const asked = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(asked.status, 409)
    const body = await jsonOf<ArrearsQuestion>(asked)
    assert.deepEqual(body.prepaymentArrears, live.prepaymentArrears)
    assert.ok(body.prepaymentToken)
    assert.match(body.error, /Erika/)
    assert.match(body.error, /VIII ZR 240\/10/)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null, 'nichts eingefroren')
    // Eine fremde Marke oder eine fehlende Wahl schließt nicht ab; eine Wahl, die es nicht gibt, ist 400.
    assert.equal((await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: { token: 'x', choices: { [tenancy.id]: 'paid' } } })).status, 409)
    assert.equal((await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: { token: body.prepaymentToken, choices: {} } })).status, 409)
    assert.equal((await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: { token: body.prepaymentToken, choices: { [tenancy.id]: 'soll' } } })).status, 400)
    assert.equal((await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: 'paid' })).status, 400)
    assert.equal((await s.api<Settlement>('/api/settlement/2025')).closed, null)
  } finally {
    s.stop()
  }
})

// Invariante: Nach dem Versand wird der Rückstand der Vorauszahlung nie neben dem Saldo der Abrechnung gefordert, bei
// beiden Wahlen. Gefordert wird insgesamt Saldo der Abrechnung + Kaltmiete Dezember, die 100 € höchstens einmal.
for (const choice of ['paid', 'agreed'] as const) {
  test(`Abschließen bei Rückstand (#790): Wahl „${choice}“ friert dieselbe Zahl ein, die Mietkonto, offene Posten und Steuer lesen`, async () => {
    const s = await arrearsServer()
    try {
      const send = sender(s)
      const tenancy = await prepaymentInArrears(s)
      const body = await jsonOf<ArrearsQuestion>(await send('/api/settlement/2025/close', 'POST', {}))
      const closed = await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: { token: body.prepaymentToken, choices: { [tenancy.id]: choice } } })
      assert.equal(closed.status, 201, await closed.clone().text())
      const credited = choice === 'paid' ? 110000 : 120000
      const frozen = await s.api<Settlement>('/api/settlement/2025')
      const st = frozen.statements[0] ?? assert.fail('keine Abrechnung')
      assert.equal(st.prepaymentCents, credited)
      assert.equal(st.prepaymentOverridden, choice === 'paid')
      assert.equal(st.balanceCents, credited - 100000)
      assert.deepEqual(frozen.deviation?.deviations ?? [], [], 'die heutige Rechnung ergibt dasselbe')
      // Abschließende Durchsicht S2: Der Hinweis zum Rückstand wird mit eingefroren; er spricht danach nicht von einem
      // Abschließen, das noch kommt.
      for (const n of (frozen.notices ?? []).filter((x) => x.code === 'prepayment.arrears')) assert.doesNotMatch(n.text, /Spätestens das Abschließen/)
      const stored =(await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === tenancy.id) ?? assert.fail('Mietverhältnis fehlt')
      assert.deepEqual(stored.prepaymentOverrides, choice === 'paid' ? { 2025: 110000 } : {}, 'die Liste nennt die Korrektur eines Kalenderobjekts nach Jahreszahl')
      assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt: '2026-03-01' })).status, 200)
      const ledger = await s.api<RentLedger>('/api/rentledger/2026')
      assert.equal(ledger.totals.openCents, 50000, 'mahnfähig bleibt nur die Kaltmiete Dezember')
      assert.equal(ledger.totals.notDemandableCents, 10000)
      assert.deepEqual(ledger.carriedOnly[0]?.notDemandable.map((n) => n.reason), [choice === 'paid' ? 'inStatement' : 'creditedAsPaid'])
      const claims = await s.api<SettlementClaims>('/api/settlement-claims')
      assert.deepEqual(claims.claims.map((c) => c.dueCents), [-(credited - 100000)], 'offener Posten = Saldo der eingefrorenen Abrechnung')
      // Gefordert insgesamt: Saldo (Nachzahlung positiv) + mahnfähiger Rückstand; die 100 € höchstens einmal.
      const demanded = (claims.claims[0]?.dueCents ?? 0) + ledger.totals.openCents
      assert.equal(demanded, choice === 'paid' ? 100000 - 110000 + 50000 : 100000 - 120000 + 50000)
      const tax = await s.api<TaxReport>('/api/taxreport/2025')
      assert.equal(tax.income.prepaymentSettlementCents, credited, 'die Steuer liest die angerechnete Vorauszahlung aus dem Stand')
    } finally {
      s.stop()
    }
  })
}

test('Abschließen bei Rückstand (#790): mit Jahreskorrektur keine Rückfrage', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const tenancy = await prepaymentInArrears(s)
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ prepaymentOverrides: { [calendarPeriod(2025)]: 115000 } }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(live.prepaymentArrears, undefined)
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
  } finally {
    s.stop()
  }
})

// #790, Durchsicht M1: Die Korrektur aus „Gezahlte ansetzen“ gehört zum Abschluss. Wiederöffnen nimmt sie zurück; danach
// gilt wieder das Mietkonto von jetzt, und erneutes Abschließen fragt nur, wenn noch etwas offen ist.
const closeWith = async (s: Server, choices: (q: ArrearsQuestion) => Record<string, 'paid' | 'agreed'>): Promise<void> => {
  const send = sender(s)
  const q = await jsonOf<ArrearsQuestion>(await send('/api/settlement/2025/close', 'POST', {}))
  const r = await send('/api/settlement/2025/close', 'POST', { prepaymentChoice: { token: q.prepaymentToken, choices: choices(q) } })
  assert.equal(r.status, 201, await r.clone().text())
}
const overridesOf = async (s: Server, id: string): Promise<Record<string, number>> =>
  ((await s.api<Tenancy[]>('/api/tenancies')).find((t) => t.id === id) ?? assert.fail('Mietverhältnis fehlt')).prepaymentOverrides

test('Abschließen bei Rückstand (#790, M1): Wiederöffnen nach „Gezahlte ansetzen“ nimmt die Korrektur zurück; nachgezahlt gilt das Gezahlte', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const tenancy = await prepaymentInArrears(s)
    await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
    assert.deepEqual(await overridesOf(s, tenancy.id), { 2025: 110000 })
    assert.ok((await send('/api/settlement/2025/close', 'DELETE')).ok)
    assert.deepEqual(await overridesOf(s, tenancy.id), {}, 'die Korrektur aus dem Abschluss ist weg')
    // Der Dezember wird nachgezahlt: kein Rückstand, keine Rückfrage, angerechnet 1.200 €, Guthaben 200 €.
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-05', amountCents: 60000 }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.equal(live.prepaymentArrears, undefined)
    assert.equal((await send('/api/settlement/2025/close', 'POST', {})).status, 201)
    const st = (await s.api<Settlement>('/api/settlement/2025')).statements[0] ?? assert.fail('keine Abrechnung')
    assert.deepEqual([st.prepaymentCents, st.balanceCents, st.prepaymentOverridden], [120000, 20000, false])
  } finally {
    s.stop()
  }
})

test('Abschließen bei Rückstand (#790, M1): Wiederöffnen ohne neue Zahlung fragt beim nächsten Abschluss wieder', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const tenancy = await prepaymentInArrears(s)
    await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
    assert.ok((await send('/api/settlement/2025/close', 'DELETE')).ok)
    const asked = await send('/api/settlement/2025/close', 'POST', {})
    assert.equal(asked.status, 409)
    assert.deepEqual((await jsonOf<ArrearsQuestion>(asked)).prepaymentArrears?.map((a) => [a.agreedCents, a.paidCents]), [[120000, 110000]])
  } finally {
    s.stop()
  }
})

test('Abschließen bei Rückstand (#790, M1): eine danach von Hand geänderte Korrektur bleibt beim Wiederöffnen, mit Hinweis unter dem Gezahlten', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const tenancy = await prepaymentInArrears(s)
    await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
    await s.api(`/api/tenancies/${tenancy.id}`, { method: 'PUT', body: JSON.stringify({ prepaymentOverrides: { [calendarPeriod(2025)]: 105000 } }) })
    assert.ok((await send('/api/settlement/2025/close', 'DELETE')).ok)
    assert.deepEqual(await overridesOf(s, tenancy.id), { 2025: 105000 }, 'von Hand eingetragen: bleibt')
    const live = await s.api<Settlement>('/api/settlement/2025')
    const below = (live.notices ?? []).filter((n) => n.code === 'prepayment.override-below-paid')
    assert.equal(below.length, 1)
    assert.match(below[0]?.text ?? '', /1\.050,00 €.*1\.100,00 €/s)
  } finally {
    s.stop()
  }
})

// Durchsicht S4, Probe 2: zwei Mieter, gemischte Wahl, einer mit Heizvorauszahlung ohne Heizanlage (sie gehört dann in
// dieselbe Abrechnung und damit in die Korrektur).
test('Abschließen bei Rückstand (#790): gemischte Wahl, Heizstaffel ohne Anlage', async () => {
  const s = await arrearsServer()
  try {
    const send = sender(s)
    const make = async (name: string, heating: boolean): Promise<Tenancy> => {
      const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: `W-${name}`, areaM2: 60, participates: true }) })
      const t = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
        unitId: unit.id, tenantName: name, persons: 1, start: '2024-01-01', end: '2025-12-31',
        prepayments: [{ from: '2024-01', monthlyCents: 10000 }], ...(heating ? { heatingPrepayments: [{ from: '2024-01', monthlyCents: 5000 }] } : {}),
        prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 50000 }],
      }) })
      for (let m = 1; m <= 11; m++) {
        await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: heating ? 65000 : 60000 }) })
      }
      return t
    }
    const anna = await make('Anna', true)
    const bert = await make('Bert', false)
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area' }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(live.prepaymentArrears?.map((a) => [a.tenantName, a.agreedCents, a.paidCents, a.openCents]).sort(), [['Anna', 180000, 165000, 15000], ['Bert', 120000, 110000, 10000]])
    await closeWith(s, () => ({ [anna.id]: 'paid', [bert.id]: 'agreed' }))
    const frozen = await s.api<Settlement>('/api/settlement/2025')
    const row = (id: string) => frozen.statements.find((x) => x.tenancyId === id) ?? assert.fail('Abrechnung fehlt')
    assert.deepEqual([row(anna.id).prepaymentCents, row(anna.id).prepaymentOverridden, row(anna.id).balanceCents], [165000, true, 115000])
    assert.deepEqual([row(bert.id).prepaymentCents, row(bert.id).prepaymentOverridden, row(bert.id).balanceCents], [120000, false, 70000])
    assert.deepEqual(await overridesOf(s, bert.id), {})
    assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt: '2026-03-01' })).status, 200)
    const ledger = await s.api<RentLedger>('/api/rentledger/2026')
    assert.deepEqual(ledger.carriedOnly.map((c) => [c.tenantName, c.openCents, c.notDemandable.map((n) => [n.reason, n.cents])]).sort(),
      [['Anna', 50000, [['inStatement', 15000]]], ['Bert', 50000, [['creditedAsPaid', 10000]]]])
    // #1168: Der Auszug nennt den Grund auch für vor dem Jahr Ausgezogene, die keine Zeile haben (`row` null)
    for (const [t, reason, cents] of [[anna, 'inStatement', 15000], [bert, 'creditedAsPaid', 10000]] as const) {
      const { statement } = await s.api<RentStatementView>(`/api/rentledger/2026/statement/${t.id}`)
      assert.equal(statement.row, null)
      assert.equal(statement.account?.notDemandableCents, cents)
      assert.deepEqual(statement.account?.notDemandable?.map((n) => [n.reason, n.cents]), [[reason, cents]])
      const before = (await s.api<RentStatementView>(`/api/rentledger/2025/statement/${t.id}`)).statement
      assert.deepEqual(before.account?.notDemandable, before.row?.notDemandable, 'mit Zeile dieselben Gründe')
    }
  } finally {
    s.stop()
  }
})

// Durchsicht S4: Mieterwechsel in der Wohnung. Gefragt wird nur der ausgezogene Mieter mit Rückstand; die Korrektur gilt
// nur seinem Mietverhältnis, der Nachmieter rechnet wie vorher.
test('Abschließen bei Rückstand (#790): Mieterwechsel, nur der Vormieter mit Rückstand wird gefragt', async () => {
  const s = await arrearsServer()
  try {
    const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
    const tenancyOf = (name: string, start: string, end: string) => s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
      unitId: unit.id, tenantName: name, persons: 1, start, end,
      prepayments: [{ from: start.slice(0, 7), monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 50000 }],
    }) })
    const before = await tenancyOf('Vormieter', '2024-01-01', '2025-06-30')
    const after = await tenancyOf('Nachmieter', '2025-07-01', '2026-12-31')
    // Vormieter: Januar bis Mai gezahlt, Juni fehlt; Nachmieter: Juli 2025 bis März 2026 gezahlt.
    for (let m = 1; m <= 5; m++) await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: before.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 60000 }) })
    for (const month of ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']) {
      await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: after.id, date: `${month}-03`, amountCents: 60000 }) })
    }
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area' }) })
    const live = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(live.prepaymentArrears?.map((a) => [a.tenancyId, a.agreedCents, a.paidCents]), [[before.id, 60000, 50000]])
    await closeWith(s, () => ({ [before.id]: 'paid' }))
    assert.deepEqual(await overridesOf(s, before.id), { 2025: 50000 })
    assert.deepEqual(await overridesOf(s, after.id), {})
    const frozen = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(frozen.statements.map((x) => [x.tenancyId, x.prepaymentCents]).sort(), [[before.id, 50000], [after.id, 60000]].sort())
  } finally {
    s.stop()
  }
})

// #790, zweite Durchsicht M1 (P6): Nach „Gezahlte ansetzen“ und Versand zahlt der Mieter den Dezember nach. Die 100 €
// Vorauszahlung Dezember stecken schon im kleineren Guthaben der Abrechnung; die Zahlung darf sie nicht ein zweites Mal
// tilgen, sie steht ihm zu: Das Guthaben wächst um 100 € auf 200 €. Bei „Vereinbarte ansetzen“ rechnete die Abrechnung
// die 100 € schon an; dort bleibt es bei 200 €. Insgesamt gezahlt 7.200 €, geschuldet 6.000 € Kaltmiete + 1.000 € Kosten.
for (const choice of ['paid', 'agreed'] as const) {
  test(`Abschließen bei Rückstand (#790, P6): Wahl „${choice}“, Dezember nach dem Versand nachgezahlt, nichts doppelt angerechnet`, async () => {
    const s = await arrearsServer()
    try {
      const send = sender(s)
      const tenancy = await prepaymentInArrears(s)
      await closeWith(s, () => ({ [tenancy.id]: choice }))
      assert.equal((await send('/api/settlement/2025/close', 'PUT', { sentAt: '2026-03-01' })).status, 200)
      await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: tenancy.id, date: '2026-03-05', amountCents: 60000 }) })
      const claims = await s.api<SettlementClaims>('/api/settlement-claims')
      const claim = claims.claims[0] ?? assert.fail('kein offener Posten')
      assert.equal(claim.dueCents, choice === 'paid' ? -10000 : -20000, 'der Saldo der Abrechnung bleibt, wie zugestellt')
      assert.equal(claim.openCents, -20000, 'offen: 200 € Guthaben')
      assert.equal(claim.laterPrepaymentCents, choice === 'paid' ? 10000 : undefined)
      const ledger = await s.api<RentLedger>('/api/rentledger/2026')
      assert.equal(ledger.totals.openCents, 0)
      // Gezahlt + offen (Guthaben negativ) = geschuldet: 7.200 € − 200 € = 6.000 € Kaltmiete + 1.000 € Kosten.
      const paid = 11 * 60000 + 60000
      assert.equal(paid + claim.openCents + ledger.totals.openCents, 12 * 50000 + 100000)
    } finally {
      s.stop()
    }
  })
}

// #790, Durchsicht: der Vermerk der Wahl („Gezahlte ansetzen“) steht in `prepayment_paid_choices`, je Mietverhältnis und Zeitraum.
const paidChoicesOf = async (dataDir: string): Promise<unknown[][]> => {
  const c = await besideServer(dataDir)
  try {
    return c.rows('SELECT tenancy_id, period, amount_cents FROM prepayment_paid_choices')
  } finally {
    c.close()
  }
}

test('Abschließen bei Rückstand (#790): der Vermerk der Wahl geht durch Backup und Einspielen mit; Wiederöffnen danach nimmt die Korrektur zurück', async () => {
  const s = await arrearsServer()
  const target = await arrearsServer()
  try {
    const tenancy = await prepaymentInArrears(s)
    await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
    assert.equal((await paidChoicesOf(s.dataDir)).length, 1)
    const zip = Buffer.from(await (await fetch(`${s.base}/api/backup`)).arrayBuffer())
    const r = await restore(target, zip)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal((await paidChoicesOf(target.dataDir)).length, 1, 'der Vermerk ist im frischen Ordner angekommen')
    assert.deepEqual(await overridesOf(target, tenancy.id), { 2025: 110000 })
    assert.ok((await sender(target)('/api/settlement/2025/close', 'DELETE')).ok)
    assert.deepEqual(await overridesOf(target, tenancy.id), {}, 'die Korrektur aus dem Abschluss ist weg')
    assert.equal((await paidChoicesOf(target.dataDir)).length, 0, 'und mit ihr der Vermerk')
  } finally {
    s.stop()
    target.stop()
  }
})

test('Abschließen bei Rückstand (#790): Mietverhältnis oder Wohnung löschen nimmt den Vermerk der Wahl mit (Kaskade)', async () => {
  for (const what of ['tenancies', 'units'] as const) {
    const s = await arrearsServer()
    try {
      const tenancy = await prepaymentInArrears(s)
      await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
      assert.equal((await paidChoicesOf(s.dataDir)).length, 1)
      const id = what === 'tenancies' ? tenancy.id : tenancy.unitId
      const del = await sender(s)(`/api/${what}/${id}`, 'DELETE')
      assert.ok(del.ok || del.status === 400 || del.status === 409, `${what}: ${del.status}`)
      if (del.ok) assert.equal((await paidChoicesOf(s.dataDir)).length, 0, `${what}: kein Vermerk ohne Mietverhältnis`)
      else assert.fail(`${what}: Löschen abgelehnt (${del.status}), die Kaskade ist nicht geprüft`)
    } finally {
      s.stop()
    }
  }
})

test('Abschließen bei Rückstand (#790): ein Rücksprung über Abschluss oder Wiederöffnen hinweg wird abgelehnt und lässt den Bestand', async () => {
  const s = await arrearsServer()
  try {
    const tenancy = await prepaymentInArrears(s)
    const before = (await journalOf(s))[0] ?? assert.fail('Verlauf leer')
    await closeWith(s, () => ({ [tenancy.id]: 'paid' }))
    const refused = await previewOf(s, before.id)
    assert.ok(refused.refusals.length > 0, 'über den Abschluss hinweg')
    assert.equal((await revertRaw(s, before.id, 'including', refused.token)).ok, false)
    assert.deepEqual(await overridesOf(s, tenancy.id), { 2025: 110000 })
    assert.equal((await paidChoicesOf(s.dataDir)).length, 1)
    assert.ok((await sender(s)('/api/settlement/2025/close', 'DELETE')).ok)
    const afterReopen = await previewOf(s, before.id)
    assert.ok(afterReopen.refusals.length > 0, 'über das Wiederöffnen hinweg')
    assert.equal((await revertRaw(s, before.id, 'including', afterReopen.token)).ok, false)
    assert.deepEqual(await overridesOf(s, tenancy.id), {})
  } finally {
    s.stop()
  }
})
