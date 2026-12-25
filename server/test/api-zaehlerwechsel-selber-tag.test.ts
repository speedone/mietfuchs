// Zwei Zählerwechsel am selben Tag über die Routen (#1361): Der zweite ist zuerst eingetragen. Schnittstelle, jüngster Stand
// und das Umstellen auf zwei Tarife nehmen die Reihenfolge, in der gerechnet wird (shared/readingOrder.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonOf, startServer, type Server } from '../testing/api.ts'
import { bearer, createKey } from '../testing/apiV1.ts'
import type { Meter, Reading } from '../../shared/types.ts'

const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const ok = async <T>(res: Promise<Response>): Promise<T> => {
  const r = await res
  assert.ok(r.ok, `${r.status} ${await r.clone().text()}`)
  return jsonOf<T>(r)
}

test('Zweiter Wechsel zuerst eingetragen: Schnittstelle, Verbrauch und Umstellen auf zwei Tarife lesen die wirkliche Folge', async () => {
  const s = await startServer()
  try {
    const m = await ok<Meter>(send(s, 'POST', '/api/meters?property=objekt-1', { name: 'Strom', unitId: null, type: 'strom', unit: 'kWh' }))
    const add = (body: object) => ok<Reading>(send(s, 'POST', '/api/readings', { meterId: m.id, ...body }))
    await add({ date: '2023-12-31', value: 1000 })
    // Am 01.07.2024 von 1.300 auf 0 und von 0 auf 500; eingetragen ist der zweite Wechsel zuerst.
    const second = await add({ date: '2024-07-01', value: 500, replacement: true, oldEndValue: 0 })
    const first = await add({ date: '2024-07-01', value: 0, replacement: true, oldEndValue: 1300 })
    await add({ date: '2024-12-31', value: 750 })
    const rows = await s.api<{ meterId: string; consumption: number; warnings: string[] }[]>('/api/consumption/2024?property=objekt-1')
    assert.deepEqual(rows.filter((r) => r.meterId === m.id).map((r) => [r.consumption, r.warnings]), [[550, []]])

    const { key } = await createKey(s, { name: 'Programm', permissions: ['read'] })
    const get = async (path: string): Promise<any> => ok(fetch(`${s.base}/api/v1${path}`, { headers: bearer(key) }))
    const [meter] = (await get('/properties/objekt-1/meters')).meters
    assert.deepEqual(meter.replacements.map((x: any) => [x.oldEndValue, x.newStartValue]), [[1300, 0], [0, 500]])
    assert.deepEqual((await get('/properties/objekt-1/readings?from=2020-01-01')).readings.map((r: any) => r.id), [(await s.api<Reading[]>('/api/readings?property=objekt-1'))[0]?.id, first.id, second.id, (await s.api<Reading[]>('/api/readings?property=objekt-1'))[3]?.id])

    // Ohne die Ablesung zum Jahresende ist der Tag der Wechsel der jüngste: Stand 500.
    const all = await s.api<Reading[]>('/api/readings?property=objekt-1')
    await ok(send(s, 'DELETE', `/api/readings/${all.find((r) => r.date === '2024-12-31')?.id}`))
    assert.deepEqual([(await get('/properties/objekt-1/meters')).meters[0].lastReading.value], [500])
    // Bisher nur HT abgelesen: Der Stand NT gehört an den letzten Wechsel (neuer Stand 500), nicht an den zuletzt eingetragenen.
    await ok(send(s, 'PUT', `/api/meters/${m.id}`, { twoTariffs: true, lastLowValue: 200 }))
    const now = await s.api<Reading[]>('/api/readings?property=objekt-1')
    assert.deepEqual(now.filter((r) => r.date === '2024-07-01').map((r) => [r.id === second.id ? 'zweiter' : 'erster', r.value, r.lowValue ?? null, r.oldEndValue]).sort(), [['erster', 0, null, 1300], ['zweiter', 700, 200, 0]])
  } finally { await s.stop() }
})
