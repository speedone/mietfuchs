// Zählerstände zu einem Stichtag (#1004): alle Zähler eines Objekts mit einem Datum auf einmal. Ganz oder gar nicht,
// derselbe Wächter wie POST /api/readings, ein Eintrag im Verlauf, dessen Gruppe die Antwort nennt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, jsonOf, startServer, type Server } from '../testing/api.ts'
import { dumpStock, journalOf, newest } from '../testing/revert.ts'
import type { Meter, Reading, Unit } from '../../shared/types.ts'

const jsonPost = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) })
async function house(s: Server): Promise<{ cold: Meter, main: Meter }> {
  const unit = await s.api<Unit>('/api/units', jsonPost({ name: 'EG links', areaM2: 60, participates: true }))
  const cold = await s.api<Meter>('/api/meters', jsonPost({ name: 'Kaltwasser', unitId: unit.id, type: 'kaltwasser', unit: 'm³' }))
  const main = await s.api<Meter>('/api/meters', jsonPost({ name: 'Hauptzähler', unitId: null, type: 'kaltwasser', unit: 'm³' }))
  await s.api('/api/readings', jsonPost({ meterId: cold.id, date: '2024-12-31', value: 100 }))
  return { cold, main }
}
const post = (s: Server, body: unknown) => fetch(`${s.base}/api/readings/on-date`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

test('Stände zu einem Stichtag: alle in einem Schritt im Verlauf, die Antwort nennt die Gruppe', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    const res = await post(s, { date: '2025-12-31', readings: [{ meterId: cold.id, value: 120.5 }, { meterId: main.id, value: 4567 }] })
    assert.equal(res.status, 200, await res.clone().text())
    const done = await jsonOf<{ ok: true, written: number, sentence: string, groupId: number | null }>(res)
    assert.equal(done.written, 2)
    assert.equal(done.sentence, '2 Zählerstände zum 31.12.2025 erfasst.')
    const top = await newest(s)
    assert.equal(done.groupId, top?.id)
    assert.equal(top?.title, '2 Zählerstände zum 31.12.2025 erfasst')
    const stored = (await s.api<Reading[]>('/api/readings')).filter((r) => r.date === '2025-12-31').map((r) => [r.meterId, r.value]).sort()
    assert.deepEqual(stored, [[cold.id, 120.5], [main.id, 4567]].sort())
  } finally { s.stop() }
})

test('Stände zu einem Stichtag: ist ein Stand ungültig, wird keiner geschrieben, und der Satz nennt den Zähler', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    const before = await dumpStock(s.dataDir)
    const journalBefore = (await journalOf(s)).length
    const res = await post(s, { date: '2025-12-31', readings: [{ meterId: cold.id, value: 120 }, { meterId: main.id, value: -1 }] })
    assert.equal(res.status, 400)
    assert.match(await errorFrom(res), /^Hauptzähler: /)
    assert.deepEqual(await dumpStock(s.dataDir), before)
    assert.equal((await journalOf(s)).length, journalBefore)
  } finally { s.stop() }
})

test('Stände zu einem Stichtag: ohne Datum, ohne Stände, doppelter Zähler oder fremder Zähler ist 400', async () => {
  const s = await startServer()
  try {
    const { cold } = await house(s)
    for (const body of [
      { readings: [{ meterId: cold.id, value: 1 }] },
      { date: '2025-12-31', readings: [] },
      { date: '2025-12-31', readings: [{ meterId: cold.id, value: 1 }, { meterId: cold.id, value: 2 }] },
      { date: '2025-12-31', readings: [{ meterId: 'gibt-es-nicht', value: 1 }] },
    ]) assert.equal((await post(s, body)).status, 400, JSON.stringify(body))
  } finally { s.stop() }
})

// Durchsicht S4: Ein Lauf gehört zu einem Objekt, auch ohne `?property=` (die Route ist neu, kein alter Aufrufer).
test('Stände zu einem Stichtag: Zähler aus zwei Objekten in einem Lauf sind 400, nichts wird geschrieben', async () => {
  const s = await startServer()
  try {
    const { cold } = await house(s)
    const other = await s.api<{ id: string }>('/api/properties', jsonPost({ name: 'Zweites Haus' }))
    const far = await s.api<Meter>(`/api/meters?property=${other.id}`, jsonPost({ propertyId: other.id, name: 'Strom', unitId: null, type: 'strom', unit: 'kWh' }))
    const before = await dumpStock(s.dataDir)
    const res = await post(s, { date: '2025-12-31', readings: [{ meterId: cold.id, value: 120 }, { meterId: far.id, value: 5 }] })
    assert.equal(res.status, 400)
    assert.match(await errorFrom(res), /Objekt/)
    assert.deepEqual(await dumpStock(s.dataDir), before)
  } finally { s.stop() }
})

// Durchsicht K1, K2: Die Notiz steht je Stand; ein Tag, den es nicht gibt, ist ein Satz, nicht einer je Zähler.
test('Stände zu einem Stichtag: Notiz je Stand, ein unmögliches Datum einmal gemeldet', async () => {
  const s = await startServer()
  try {
    const { cold, main } = await house(s)
    const bad = await post(s, { date: '2025-02-30', readings: [{ meterId: cold.id, value: 1 }, { meterId: main.id, value: 2 }] })
    assert.equal(bad.status, 400)
    assert.equal(await errorFrom(bad), 'Bitte geben Sie das Datum der Ablesung an.')
    const res = await post(s, { date: '2025-12-31', readings: [{ meterId: cold.id, value: 130, note: 'abgelesen vom Mieter' }] })
    assert.equal(res.status, 200)
    const stored = (await s.api<Reading[]>('/api/readings')).find((r) => r.date === '2025-12-31') ?? assert.fail('kein Stand')
    assert.equal(stored.note, 'abgelesen vom Mieter')
  } finally { s.stop() }
})
