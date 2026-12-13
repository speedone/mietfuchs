// Positionen gleicher Kostenart zusammenfassen (#946) über die echten Routen: der Schalter am Objekt, die Aufstellung
// offen und abgeschlossen. Der Abschluss friert die zusammengefasste Aufstellung mit ein: Eine abgeschlossene Abrechnung
// druckt, wie sie beim Abschluss stand, auch wenn der Schalter danach umgestellt wird. Nach dem Wiederöffnen gilt der
// Schalter von heute. Eine falsche Angabe lehnt der Server mit Satz ab.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, startServer, type Server } from '../testing/api.ts'
import type { Property, Settlement, Unit } from '../../shared/types.ts'

const send = (s: Server, route: string, method: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

const chimney = (description: string, amountCents: number) => ({ period: '2025-01', category: 'Schornsteinreinigung', description, amountCents, key: 'area' })

async function setUp(s: Server): Promise<string> {
  const [property] = await s.api<Property[]>('/api/properties')
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'EG', areaM2: 60, participates: true }) })
  await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name: 'OG', areaM2: 90, participates: true }) })
  await s.api('/api/tenancies', { method: 'POST', body: JSON.stringify({ unitId: unit.id, tenantName: 'A', persons: 1, start: '2024-01-01', end: null, prepayments: [{ from: '2024-01', monthlyCents: 10000 }] }) })
  for (const [d, c] of [['Kehrung', 12000], ['Messung', 8000], ['Nachkehrung', 4000]] as const) {
    const r = await send(s, '/api/costItems', 'POST', chimney(d, c))
    assert.equal(r.status, 201, await r.clone().text())
  }
  return property?.id ?? assert.fail('kein Objekt')
}

const lines = async (s: Server) => {
  const st = (await s.api<Settlement>('/api/settlement/2025')).statements[0] ?? assert.fail('keine Abrechnung')
  return st.combinedRows?.map((r) => ({ description: r.description, totalCents: r.totalCents, shareCents: r.shareCents })) ?? null
}

test('Zusammenfassen: der Schalter am Objekt, offen sofort, abgeschlossen eingefroren', async () => {
  const s = await startServer()
  try {
    const id = await setUp(s)
    assert.equal(await lines(s), null, 'ohne Schalter jede Position einzeln')
    const on = await send(s, `/api/properties/${id}`, 'PUT', { combineSameCategory: true })
    assert.equal(on.status, 200, await on.clone().text())
    const combined = [{ description: '3 Positionen zusammengefasst', totalCents: 24000, shareCents: 9600 }]
    assert.deepEqual(await lines(s), combined)

    const closed = await send(s, '/api/settlement/2025/close', 'POST', {})
    assert.equal(closed.status, 201, await closed.clone().text())
    assert.equal((await send(s, `/api/properties/${id}`, 'PUT', { combineSameCategory: false })).status, 200)
    assert.deepEqual(await lines(s), combined, 'abgeschlossen druckt, wie beim Abschluss')

    assert.equal((await send(s, '/api/settlement/2025/close', 'DELETE')).status, 200)
    assert.equal(await lines(s), null, 'wieder offen gilt der Schalter von heute')
  } finally {
    s.stop()
  }
})

test('Zusammenfassen: eine Angabe, die nicht ja oder nein ist, lehnt der Server mit Satz ab', async () => {
  const s = await startServer()
  try {
    const [property] = await s.api<Property[]>('/api/properties')
    const r = await send(s, `/api/properties/${property?.id ?? ''}`, 'PUT', { combineSameCategory: 'ja' })
    assert.equal(r.status, 400)
    assert.match(await errorFrom(r), /„Positionen gleicher Kostenart zusammenfassen“ ist ja oder nein\./)
  } finally {
    s.stop()
  }
})
