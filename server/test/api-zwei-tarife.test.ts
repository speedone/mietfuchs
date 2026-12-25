// Stromzähler mit zwei Tarifen (#1023) über die Routen: Umstellen eines Zählers, Pflicht beider Stände auf jedem Weg,
// Zählerwechsel, Stände zum Stichtag, Mieterwechsel und Schnittstelle. Ein Zähler mit einem Tarif bleibt wie bisher.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, jsonOf, startServer, type Server } from '../testing/api.ts'
import { bearer, createKey } from '../testing/apiV1.ts'
import type { Meter, Reading, ReadingImportPreview, Tenancy, Unit } from '../../shared/types.ts'

const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const ok = async <T>(res: Promise<Response>): Promise<T> => {
  const r = await res
  assert.ok(r.ok, `${r.status} ${await r.clone().text()}`)
  return jsonOf<T>(r)
}
const refused = async (res: Promise<Response>, status: number, text: RegExp): Promise<void> => {
  const r = await res
  assert.equal(r.status, status, await r.clone().text())
  assert.match(await errorFrom(r), text)
}
const withServer = (run: (s: Server) => Promise<void>) => async () => {
  const s = await startServer()
  try { await run(s) } finally { await s.stop() }
}
const addMeter = (s: Server, more: object = {}) => ok<Meter>(send(s, 'POST', '/api/meters?property=objekt-1', { name: 'Strom', unitId: null, type: 'strom', unit: 'kWh', ...more }))
const add = (s: Server, body: object) => send(s, 'POST', '/api/readings', body)
const readings = (s: Server) => s.api<Reading[]>('/api/readings?property=objekt-1')
const meterNow = async (s: Server, id: string) => (await s.api<Meter[]>('/api/meters?property=objekt-1')).find((m) => m.id === id) ?? assert.fail('Zähler fehlt')

test('Zwei Tarife: beide Stände Pflicht, gespeichert sind Summe und NT; ein Tarif nimmt kein NT', withServer(async (s) => {
  const m = await addMeter(s, { twoTariffs: true })
  assert.equal(m.twoTariffs, true)
  await refused(add(s, { meterId: m.id, date: '2024-12-31', value: 1500 }), 400, /beide Stände an, HT und NT/)
  await refused(add(s, { meterId: m.id, date: '2024-12-31', value: 1500, lowValue: 1600 }), 400, /größer als die Summe/)
  await refused(add(s, { meterId: m.id, date: '2024-12-31', value: 1500, lowValue: '5' }), 400, /keine Zahl/)
  const r = await ok<Reading>(add(s, { meterId: m.id, date: '2024-12-31', value: 1500, lowValue: 500 }))
  assert.deepEqual([r.value, r.lowValue], [1500, 500])
  // Ein alter Tab ändert nur die Summe: abgelehnt, sonst wanderte der Unterschied still zu HT
  await refused(send(s, 'PUT', `/api/readings/${r.id}`, { value: 1600 }), 400, /beide Stände/)
  await refused(send(s, 'PUT', `/api/readings/${r.id}`, { lowValue: null }), 400, /beide Stände/)
  assert.equal((await ok<Reading>(send(s, 'PUT', `/api/readings/${r.id}`, { note: 'x' }))).lowValue, 500)

  const plain = await addMeter(s, { name: 'Ein Tarif' })
  assert.equal('twoTariffs' in plain, false)
  await refused(add(s, { meterId: plain.id, date: '2024-12-31', value: 5, lowValue: 1 }), 400, /nur einen Tarif/)
  assert.equal('lowValue' in (await ok<Reading>(add(s, { meterId: plain.id, date: '2024-12-31', value: 5 }))), false)
  await refused(send(s, 'POST', '/api/meters?property=objekt-1', { name: 'W', unitId: null, type: 'kaltwasser', unit: 'm³', twoTariffs: true }), 400, /nur am Stromzähler/)
}))

test('Umstellen: mit Ständen nur über den Zählerwechsel oder mit ausdrücklicher Bestätigung', withServer(async (s) => {
  const m = await addMeter(s)
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 9000 }))
  await refused(send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: true }), 409, /Zählerwechsel/)
  assert.equal('twoTariffs' in await meterNow(s, m.id), false)

  // Der Zählerwechsel stellt den Zähler im selben Vorgang um; scheitert die Ablesung, bleibt auch der Zähler
  const swap = { meterId: m.id, date: '2025-06-30', replacement: true, oldEndValue: 9500, value: 3, lowValue: 1, newTwoTariffs: true }
  await refused(add(s, { ...swap, lowValue: undefined }), 400, /beide Stände/)
  await refused(add(s, { ...swap, replacement: false }), 400, /Zählerwechsel/)
  assert.equal('twoTariffs' in await meterNow(s, m.id), false)
  const saved = await ok<Reading>(add(s, { ...swap, newCalibratedUntil: 2033 }))
  assert.deepEqual([saved.oldEndValue, saved.oldEndLowValue, saved.lowValue], [9500, undefined, 1])
  const now = await meterNow(s, m.id)
  assert.deepEqual([now.twoTariffs, now.calibratedUntil], [true, 2033])

  // Vor dem Wechsel bleibt es bei einem Stand, danach nicht
  await ok(add(s, { meterId: m.id, date: '2023-12-31', value: 8000 }))
  await refused(add(s, { meterId: m.id, date: '2025-12-31', value: 400 }), 400, /beide Stände/)
  await refused(add(s, { meterId: m.id, date: '2025-12-31', value: 4, lowValue: 2, replacement: true, oldEndValue: 400 }), 400, /Endstand beide/)
  await ok(add(s, { meterId: m.id, date: '2025-12-31', value: 4, lowValue: 2, replacement: true, oldEndValue: 400, oldEndLowValue: 150 }))
  await refused(send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: false }), 409, /eigenen Zähler/)
  await refused(send(s, 'PUT', `/api/meters/${m.id}`, { type: 'sonstig' }), 409, /eigenen Zähler/)

  // Derselbe Zähler, bisherige Stände sind die Summe
  const sum = await addMeter(s, { name: 'Summe' })
  const old = await ok<Reading>(add(s, { meterId: sum.id, date: '2024-12-31', value: 100 }))
  assert.equal((await ok<Meter>(send(s, 'PUT', `/api/meters/${sum.id}`, { twoTariffs: true, readingsAreSum: true }))).twoTariffs, true)
  await refused(send(s, 'PUT', `/api/readings/${old.id}`, { value: 101 }), 400, /beide Stände/)
  assert.equal((await ok<Reading>(send(s, 'PUT', `/api/readings/${old.id}`, { value: 101, valueIsSum: true }))).value, 101)
  await ok(add(s, { meterId: sum.id, date: '2025-12-31', value: 180, lowValue: 70 }))
  // Ohne Stände mit NT geht es zurück
  const empty = await addMeter(s, { name: 'Leer', twoTariffs: true })
  assert.equal('twoTariffs' in await ok<Meter>(send(s, 'PUT', `/api/meters/${empty.id}`, { twoTariffs: false })), false)
}))

test('Rückwirkender Wechsel auf zwei Tarife: spätere Stände ohne NT werden genannt statt still als Summe gezählt', withServer(async (s) => {
  const m = await addMeter(s)
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 9000 }))
  const later = await ok<Reading>(add(s, { meterId: m.id, date: '2025-12-31', value: 500 }))
  const swap = { meterId: m.id, date: '2025-06-30', replacement: true, oldEndValue: 9500, value: 0, lowValue: 0, newTwoTariffs: true }
  await refused(add(s, swap), 409, /Nach diesem Tag .*31\.12\.2025/)
  assert.equal('twoTariffs' in await meterNow(s, m.id), false)
  assert.equal((await readings(s)).length, 2)
  // Der genannte Weg führt zum Ziel: 500 bis zum Wechsel, 800 danach
  await ok(send(s, 'DELETE', `/api/readings/${later.id}`))
  const saved = await ok<Reading>(add(s, swap))
  await ok(add(s, { meterId: m.id, date: '2025-12-31', value: 800, lowValue: 300 }))
  const rows = await s.api<{ meterId: string; consumption: number }[]>('/api/consumption/2025?property=objekt-1')
  assert.equal(rows.find((r) => r.meterId === m.id)?.consumption, 1300)
  // Auch ein verschobenes Datum darf keinen Stand ohne NT hinter den Wechsel bringen
  await ok(add(s, { meterId: m.id, date: '2025-03-31', value: 9200 }))
  await refused(send(s, 'PUT', `/api/readings/${saved.id}`, { date: '2025-02-28' }), 409, /31\.03\.2025/)
}))

test('Umstellen, wenn bisher nur HT abgelesen war: NT zählt erst ab dem letzten alten Stand', withServer(async (s) => {
  const m = await addMeter(s)
  await ok(add(s, { meterId: m.id, date: '2023-12-31', value: 3000 }))
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 4000, note: 'Keller' }))
  const put = (body: object) => send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: true, ...body })
  await refused(put({ lastLowValue: -1 }), 400, /NT/)
  await refused(put({ lastLowValue: 'x' }), 400, /NT/)
  await refused(put({ lastLowValue: 5, readingsAreSum: true }), 400, /nur eines/)
  assert.equal((await ok<Meter>(put({ lastLowValue: 2000 }))).twoTariffs, true)
  const [first, last] = await readings(s)
  assert.deepEqual([first?.value, first?.lowValue], [3000, undefined])
  assert.deepEqual([last?.value, last?.lowValue, last?.replacement, last?.oldEndValue, last?.oldEndLowValue], [6000, 2000, true, 4000, undefined])
  assert.match(last?.note ?? '', /^Keller; .*nur HT/)
  await ok(add(s, { meterId: m.id, date: '2025-12-31', value: 8000, lowValue: 2800 }))
  for (const [year, used] of [[2024, 1000], [2025, 2000]]) {
    const rows = await s.api<{ meterId: string; consumption: number }[]>(`/api/consumption/${year}?property=objekt-1`)
    assert.equal(rows.find((r) => r.meterId === m.id)?.consumption, used, String(year))
  }
  // In der Schnittstelle erkennbar: umgestellt, nicht getauscht
  const { key } = await createKey(s, { name: 'Programm', permissions: ['read'] })
  const get = async (path: string): Promise<any> => ok(fetch(`${s.base}/api/v1${path}`, { headers: bearer(key) }))
  assert.deepEqual((await get('/properties/objekt-1/meters')).meters[0].replacements.map((x: any) => [x.on, x.tariffSwitch]), [['2024-12-31', true]])
  assert.deepEqual((await get('/properties/objekt-1/readings?from=2020-01-01')).readings.map((r: any) => [r.replacement, r.tariffSwitch]), [[false, false], [true, true], [false, false]])
  // Der letzte alte Stand war selbst ein Zählerwechsel: Der alte Endstand bleibt
  const b = await addMeter(s, { name: 'Nach Wechsel' })
  await ok(add(s, { meterId: b.id, date: '2024-12-31', value: 10, replacement: true, oldEndValue: 700 }))
  await ok(send(s, 'PUT', `/api/meters/${b.id}`, { twoTariffs: true, lastLowValue: 4 }))
  assert.deepEqual((await readings(s)).filter((r) => r.meterId === b.id).map((r) => [r.value, r.lowValue, r.oldEndValue]), [[14, 4, 700]])
}))

test('Stichtag und Mieterwechsel nehmen beide Stände, mit einem allein sagen sie, was fehlt, und speichern nichts', withServer(async (s) => {
  const unit = await ok<Unit>(send(s, 'POST', '/api/units?property=objekt-1', { name: 'EG', areaM2: 50 }))
  const t = await ok<Tenancy>(send(s, 'POST', '/api/tenancies?property=objekt-1', { unitId: unit.id, tenantName: 'Alt', start: '2020-01-01', persons: 1 }))
  const m = await addMeter(s, { name: 'Strom EG', unitId: unit.id, twoTariffs: true })
  const onDate = (r: object) => send(s, 'POST', '/api/readings/on-date?property=objekt-1', { date: '2024-12-31', readings: [{ meterId: m.id, ...r }] })
  await refused(onDate({ value: 10 }), 400, /Strom EG: .*beide Stände/)
  await ok(onDate({ value: 10, lowValue: 4 }))
  const change = (r: object) => send(s, 'POST', `/api/tenancies/${t.id}/change?property=objekt-1`, { end: '2025-06-30', readings: [{ meterId: m.id, ...r }], newTenancy: null })
  await refused(change({ value: 20 }), 400, /Strom EG: .*beide Stände/)
  assert.equal((await s.api<Tenancy[]>('/api/tenancies?property=objekt-1')).find((x) => x.id === t.id)?.end, null)
  await ok(change({ value: 20, lowValue: 9 }))
  assert.deepEqual((await readings(s)).map((r) => [r.date, r.value, r.lowValue, r.interimFor]), [['2024-12-31', 10, 4, undefined], ['2025-06-30', 20, 9, '2025-06-30']])
}))

test('Heizungstausch: Der Stand eines Zählers mit zwei Tarifen kommt mit HT und NT an', withServer(async (s) => {
  const { plant } = await ok<{ plant: { id: string } }>(send(s, 'POST', '/api/heating-plants?property=objekt-1', { energy: 'heatPump', supply: 'central', method: 'manual', source: 'building' }))
  const m = await addMeter(s, { twoTariffs: true, heatingPlantId: plant.id, heatingRole: 'supply' })
  const swap = (r: object) => send(s, 'POST', `/api/heating-plants/${plant.id}/replace?property=objekt-1`, { date: '2025-07-01', energy: 'gas', method: 'manual', meterReadings: [{ meterId: m.id, ...r }] })
  await refused(swap({ value: 1500 }), 400, /beide Stände/)
  await ok(swap({ value: 1500, lowValue: 500 }))
  assert.deepEqual((await readings(s)).map((r) => [r.date, r.value, r.lowValue]), [['2025-06-30', 1500, 500]])
}))

test('Schnittstelle: Lesen nennt Summe und NT', withServer(async (s) => {
  const m = await addMeter(s, { twoTariffs: true })
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 1500, lowValue: 500 }))
  await ok(add(s, { meterId: m.id, date: '2025-06-30', value: 3, lowValue: 1, replacement: true, oldEndValue: 1700, oldEndLowValue: 600 }))
  const { key } = await createKey(s, { name: 'Programm', permissions: ['read'] })
  const get = async (path: string): Promise<any> => ok(fetch(`${s.base}/api/v1${path}`, { headers: bearer(key) }))
  const [meter] = (await get('/properties/objekt-1/meters')).meters
  assert.equal(meter.twoTariffs, true)
  assert.deepEqual([meter.lastReading.value, meter.lastReading.lowValue], [3, 1])
  assert.deepEqual(meter.replacements, [{ on: '2025-06-30', oldEndValue: 1700, newStartValue: 3, oldEndLowValue: 600, newStartLowValue: 1, tariffSwitch: false }])
  const list = (await get('/properties/objekt-1/readings?from=2020-01-01')).readings
  assert.deepEqual(list.map((r: any) => [r.value, r.lowValue, r.oldEndLowValue]), [[1500, 500, null], [3, 1, 600]])
}))

test('Zwei Tarife aus der Tabelle: Vorlage nur dann mit „Stand NT“, wenn das Objekt so einen Zähler hat; eingelesen werden Summe und NT', withServer(async (s) => {
  const template = async () => (await fetch(`${s.base}/api/import/readings/template?property=objekt-1`)).text()
  assert.ok(!(await template()).includes('Stand NT'))
  const m = await addMeter(s, { twoTariffs: true, meterNumber: 'ST-1' })
  assert.match(await template(), /Datum;Stand;Stand NT\r\n/)
  const form = (csv: string, more: Record<string, string> = {}) => {
    const fd = new FormData()
    fd.append('table', new Blob([csv], { type: 'text/csv' }), 'staende.csv')
    for (const [k, v] of Object.entries(more)) fd.append(k, v)
    return fd
  }
  const post = (route: string, body: FormData) => fetch(`${s.base}${route}?property=objekt-1`, { method: 'POST', body })
  const csv = 'Zählernummer;Datum;Stand;Stand NT\nST-1;31.12.2024;1000;500\nST-1;31.12.2025;1400;700\n'
  const p = await ok<ReadingImportPreview>(post('/api/import/readings/plan', form(csv)))
  assert.deepEqual(p.rows.map((r) => [r.status, r.value, r.lowValue]), [['new', 1500, 500], ['new', 2100, 700]])
  await ok(post('/api/import/readings', form(csv, { token: p.token })))
  assert.deepEqual((await readings(s)).filter((r) => r.meterId === m.id).map((r) => [r.date, r.value, r.lowValue]), [['2024-12-31', 1500, 500], ['2025-12-31', 2100, 700]])
}))

test('Zwei Tarife über die Schnittstelle: value ist die Summe aus highValue und lowValue, sonst wird mit Grund abgelehnt', withServer(async (s) => {
  const m = await addMeter(s, { twoTariffs: true })
  const plain = await addMeter(s, { name: 'Allgemeinstrom' })
  const { key } = await createKey(s, { name: 'Hausautomation', permissions: ['writeReadings'] })
  const push = async (body: object) => {
    const r = await fetch(`${s.base}/api/v1/readings`, { method: 'POST', headers: { ...bearer(key), 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: r.status, body: await r.json() as any }
  }
  const at = { meterId: m.id, date: '2024-12-31' }
  for (const [body, text] of [
    [{ ...at, value: 1500 }, /beide Stände.*highValue und lowValue/],
    [{ ...at, value: 1500, lowValue: 500 }, /highValue und lowValue/],
    [{ ...at, value: 1000, highValue: 1000, lowValue: 500 }, /Summe/],
    [{ ...at, meterId: plain.id, value: 1500, highValue: 1000, lowValue: 500 }, /nur einen Tarif/],
  ] as const) {
    const r = await push({ ...body, sendingId: 'a' })
    assert.deepEqual([r.status, r.body.reason], [409, 'tariffMismatch'], JSON.stringify(r.body))
    assert.match(r.body.error, text)
  }
  assert.deepEqual(await readings(s), [])
  const body = { ...at, value: 1500.3, highValue: 1000.1, lowValue: 500.2, sendingId: 'a' }
  const first = await push(body)
  assert.equal(first.status, 201, JSON.stringify(first.body))
  assert.deepEqual([first.body.value, first.body.highValue, first.body.lowValue], [1500.3, 1000.1, 500.2])
  assert.deepEqual((await push(body)).body, first.body)
  assert.equal((await push({ ...body, highValue: 1000, lowValue: 500.3 })).body.reason, 'sendingIdReused')
  assert.deepEqual((await readings(s)).map((r) => [r.value, r.lowValue]), [[1500.3, 500.2]])
  const swapped = await push({ ...at, date: '2025-05-01', value: 1600, highValue: 500, lowValue: 1100, sendingId: 'b' })
  assert.equal(swapped.body.reason, 'belowPrevious')
  assert.match(swapped.body.error, /HT und NT vertauscht/)
}))

test('Umstellung mitten im Jahr: Der Weg aus dem Hinweis der Abrechnung geht (NT an der Ablesung davor nachtragen)', withServer(async (s) => {
  const unit = await ok<Unit>(send(s, 'POST', '/api/units?property=objekt-1', { name: 'EG', areaM2: 50 }))
  await ok(send(s, 'POST', '/api/tenancies?property=objekt-1', { unitId: unit.id, tenantName: 'Alt', start: '2020-01-01', persons: 1 }))
  const m = await addMeter(s, { unitId: unit.id })
  await ok(add(s, { meterId: m.id, date: '2023-12-31', value: 2000 }))
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 3000 }))
  await ok(add(s, { meterId: m.id, date: '2025-06-30', value: 4000 }))
  await ok(send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: true, lastLowValue: 2000 }))
  await ok(add(s, { meterId: m.id, date: '2025-12-31', value: 8000, lowValue: 3000 }))
  await ok(send(s, 'POST', '/api/costItems?property=objekt-1', { period: '2025-01', category: 'Allgemeinstrom', description: 'Strom', amountCents: 10000, key: 'meter', meterType: 'strom' }))
  const mixed = async () => (await s.api<{ notices: { code: string; text: string }[] }>('/api/settlement/2025?property=objekt-1')).notices.filter((n) => n.code === 'meter.tariffs-mixed')
  assert.match((await mixed())[0]?.text ?? '', /die Ablesung vom 31\.12\.2024 mit „Bearbeiten“/)
  const on = async (date: string) => (await readings(s)).find((r) => r.date === date) ?? assert.fail(date)
  await refused(send(s, 'PUT', `/api/readings/${(await on('2023-12-31')).id}`, { value: 2900, lowValue: 900 }), 400, /nur den Stand HT/)
  // NT am 31.12.2024 war 1.500; HT läuft mit 3.000 weiter
  await ok(send(s, 'PUT', `/api/readings/${(await on('2024-12-31')).id}`, { value: 4500, lowValue: 1500 }))
  assert.deepEqual((await readings(s)).map((r) => [r.date, r.value, r.lowValue, r.replacement, r.oldEndValue, r.note]), [
    ['2023-12-31', 2000, undefined, undefined, undefined, undefined],
    ['2024-12-31', 4500, 1500, true, 3000, 'Bis hier war nur HT abgelesen, ab hier HT und NT.'],
    ['2025-06-30', 6000, 2000, undefined, undefined, undefined],
    ['2025-12-31', 8000, 3000, undefined, undefined, undefined],
  ])
  assert.deepEqual(await mixed(), [])
  const rows = await s.api<{ meterId: string; consumption: number }[]>('/api/consumption/2025?property=objekt-1')
  assert.equal(rows.find((r) => r.meterId === m.id)?.consumption, 3500)
}))

// Zwei Wohnungen, Position 1.000 €; der Nachbar verbraucht 2025 1.000 kWh. Ergibt den Anteil des Mieters am Zähler in Cent.
async function house(s: Server, more: object = {}) {
  const [eg, og] = [await ok<Unit>(send(s, 'POST', '/api/units?property=objekt-1', { name: 'EG', areaM2: 50, participates: true })), await ok<Unit>(send(s, 'POST', '/api/units?property=objekt-1', { name: 'OG', areaM2: 50, participates: true }))]
  const tenant = await ok<Tenancy>(send(s, 'POST', '/api/tenancies?property=objekt-1', { unitId: eg.id, tenantName: 'A', start: '2020-01-01', persons: 1 }))
  await ok(send(s, 'POST', '/api/tenancies?property=objekt-1', { unitId: og.id, tenantName: 'B', start: '2020-01-01', persons: 1 }))
  const m = await addMeter(s, { unitId: eg.id, ...more })
  const other = await addMeter(s, { name: 'Nachbar', unitId: og.id })
  await ok(add(s, { meterId: other.id, date: '2024-12-31', value: 0 }))
  await ok(add(s, { meterId: other.id, date: '2025-12-31', value: 1000 }))
  await ok(send(s, 'POST', '/api/costItems?property=objekt-1', { period: '2025-01', category: 'Allgemeinstrom', description: 'Strom', amountCents: 100000, key: 'meter', meterType: 'strom' }))
  const share = async () => (await s.api<{ statements: { tenancyId: string; totalShareCents: number }[] }>('/api/settlement/2025?property=objekt-1')).statements.find((x) => x.tenancyId === tenant.id)?.totalShareCents
  return { m, share }
}

test('Nachgetragener Stand vor dem ersten: Ein Wert allein wird abgelehnt, mit HT und NT stimmt der Anteil', withServer(async (s) => {
  const { m, share } = await house(s, { twoTariffs: true })
  await ok(add(s, { meterId: m.id, date: '2025-12-31', value: 8000, lowValue: 3000 }))
  // 4.000 ist HT; als Summe gezählt wären es 4.000 statt 1.600 kWh und 800,00 €
  await refused(add(s, { meterId: m.id, date: '2024-12-31', value: 4000 }), 400, /beide Stände/)
  await refused(send(s, 'POST', '/api/readings/on-date?property=objekt-1', { date: '2024-12-31', readings: [{ meterId: m.id, value: 4000 }] }), 400, /beide Stände/)
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 6400, lowValue: 2400 }))
  assert.equal(await share(), 61538) // 1.600 von 2.600 kWh
}))

test('Die Umstellung löschen: abgelehnt, solange spätere Stände NT haben; danach hat der Zähler wieder einen Tarif', withServer(async (s) => {
  const { m, share } = await house(s)
  await ok(add(s, { meterId: m.id, date: '2023-12-31', value: 1000 }))
  await ok(add(s, { meterId: m.id, date: '2024-12-31', value: 1500 }))
  await ok(send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: true, lastLowValue: 800 }))
  const last = await ok<Reading>(add(s, { meterId: m.id, date: '2025-12-31', value: 3100, lowValue: 1100 }))
  const change = (await readings(s)).find((r) => r.meterId === m.id && r.date === '2024-12-31') ?? assert.fail('Umstellung fehlt')
  await refused(send(s, 'DELETE', `/api/readings/${change.id}`), 409, /31\.12\.2024.*„Bearbeiten“.*31\.12\.2025.*wieder einen Tarif/)
  await refused(send(s, 'PUT', `/api/readings/${change.id}`, { replacement: null, oldEndValue: null }), 400, /Haken stehen/)
  await refused(send(s, 'PUT', `/api/readings/${change.id}`, { oldEndValue: 2300, oldEndLowValue: 800 }), 400, /nur einen/)
  assert.equal(await share(), 44444) // 800 von 1.800 kWh
  // Der Stand davor (nur HT) lässt sich nicht als Summe hinter die Umstellung schieben
  const early = (await readings(s)).find((r) => r.meterId === m.id && r.date === '2023-12-31') ?? assert.fail('Stand fehlt')
  await refused(send(s, 'PUT', `/api/readings/${early.id}`, { date: '2025-06-30', value: 1700, valueIsSum: true }), 400, /beide Stände/)
  // Berichtigt bleibt sie eine Umstellung, auch wenn der Rumpf den Endstand nicht nennt
  assert.equal((await ok<Reading>(send(s, 'PUT', `/api/readings/${change.id}`, { value: 2310, lowValue: 800 }))).oldEndValue, 1510)

  await ok(send(s, 'DELETE', `/api/readings/${last.id}`))
  await ok(send(s, 'DELETE', `/api/readings/${change.id}`))
  assert.equal('twoTariffs' in await meterNow(s, m.id), false)
  // Ohne Umstellung neu eintragen geht nicht mehr still schief
  await refused(add(s, { meterId: m.id, date: '2024-12-31', value: 2300, lowValue: 800 }), 400, /nur einen Tarif/)
}))
