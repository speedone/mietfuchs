// Teilnehmer gibt es nur bei Schlüsseln, bei denen sie wirken (#1415), über die echten Routen: Bei Direktzuordnung und
// vereinbarten Anteilen fallen sie beim Speichern weg, und ein alter Bestand mit solchen Teilnehmern lädt und rechnet wie ohne.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import type { CostItem, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import { databaseFile } from '../src/db/open.ts'
import { type Server, startServer } from '../testing/api.ts'

const send = <T>(s: Server, method: string, url: string, body: unknown) => s.api<T>(url, { method, body: JSON.stringify(body) })
const items = (s: Server) => s.api<CostItem[]>('/api/costItems')

test('Direktzuordnung und Anteile nehmen keine Teilnehmer an, ein alter Bestand mit ihnen lädt und rechnet gleich (#1415)', async () => {
  const s = await startServer()
  try {
    const unit = async (name: string) => {
      const u = await send<Unit>(s, 'POST', '/api/units', { name, areaM2: 50, participates: true })
      await send<Tenancy>(s, 'POST', '/api/tenancies', { unitId: u.id, tenantName: `Mieter ${name}`, persons: 1, start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] })
      return u.id
    }
    const [a, b] = [await unit('A'), await unit('B')]
    const base = { year: 2025, category: 'Grundsteuer', description: 'Probe', amountCents: 10000 }
    const add = (over: Record<string, unknown>) => send<CostItem>(s, 'POST', '/api/costItems', { ...base, ...over })
    const direct = await add({ key: 'direct', directUnitId: a, participantUnitIds: [b] })
    assert.equal(direct.participantUnitIds ?? null, null)
    assert.equal((await add({ key: 'custom', customShares: { [a]: 30, [b]: 70 }, participantUnitIds: [b] })).participantUnitIds ?? null, null)
    const area = await add({ key: 'area', participantUnitIds: [b] })
    assert.deepEqual(area.participantUnitIds, [b], 'nach Fläche wirken sie')
    // Ändern: geschickte fallen weg, beim Wechsel des Schlüssels die stehen gebliebenen.
    assert.equal((await send<CostItem>(s, 'PUT', `/api/costItems/${direct.id}`, { participantUnitIds: [b] })).participantUnitIds ?? null, null)
    assert.deepEqual((await send<CostItem>(s, 'PUT', `/api/costItems/${area.id}`, { description: 'Neu' })).participantUnitIds, [b])
    assert.equal((await send<CostItem>(s, 'PUT', `/api/costItems/${area.id}`, { key: 'direct', directUnitId: a })).participantUnitIds ?? null, null)
    assert.ok((await items(s)).every((c) => !c.participantUnitIds), 'gelesen wie gespeichert')

    // Ein Bestand von früher trägt sie noch.
    const shares = async () => (await s.api<Settlement>('/api/settlement/2025')).statements.map((x) => [x.unitName, ...x.rows.map((r) => r.shareCents)])
    const before = await shares()
    const db = new DatabaseSync(databaseFile(s.dataDir))
    try {
      db.prepare('UPDATE cost_items SET participants_limited = 1 WHERE id = ?').run(direct.id)
      db.prepare('INSERT INTO cost_item_participants (cost_item_id, unit_id) VALUES (?, ?)').run(direct.id, b)
    } finally { db.close() }
    assert.deepEqual((await items(s)).find((c) => c.id === direct.id)?.participantUnitIds, [b])
    assert.deepEqual(await shares(), before)
    // Beim nächsten Speichern fallen sie weg.
    assert.equal((await send<CostItem>(s, 'PUT', `/api/costItems/${direct.id}`, { description: 'Geändert' })).participantUnitIds ?? null, null)
  } finally {
    s.stop()
  }
})
