// `GET /api/unit-consumption/:period` (#1147): dieselben Zahlen wie `/api/consumption` (Seite „Zähler“) und wie die Abrechnung, je
// Objekt in seinem Abrechnungszeitraum.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Meter, Property, Settlement, Tenancy, Unit, UnitConsumptionReport } from '../../shared/types.ts'
import { startServer } from '../testing/api.ts'

test('Verbrauch je Wohnung: wie Zähler-Seite und Abrechnung, mit Vorjahr; ein anderes Objekt zählt nicht mit', async () => {
  const s = await startServer()
  try {
    const post = <T>(path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 90, participates: true })
    const tenants: Tenancy[] = []
    for (const u of [eg, og]) tenants.push(await post<Tenancy>('/api/tenancies', { unitId: u.id, tenantName: `Mieter ${u.name}`, persons: 1, start: '2021-01-01', end: null, prepayments: [] }))
    const meters: Meter[] = []
    for (const [u, values] of [[eg, [0, 40, 100]], [og, [0, 50, 90]]] as const) {
      const m = await post<Meter>('/api/meters', { name: `Wasser ${u.name}`, unitId: u.id, type: 'kaltwasser', unit: 'm³' })
      meters.push(m)
      for (const [i, value] of values.entries()) await post('/api/readings', { meterId: m.id, date: `${2023 + i}-12-31`, value })
    }
    await post('/api/costItems', { period: '2025-01', category: 'Wasserversorgung', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser' })
    const report = await s.api<UnitConsumptionReport>('/api/unit-consumption/2025')
    assert.deepEqual([report.period.key, report.previous.key], ['2025-01', '2024-01'])
    assert.deepEqual(report.rows.map((r) => [r.unitId, r.unit, r.previous.value, r.current.value, r.current.full]), [[eg.id, 'm³', 40, 60, true], [og.id, 'm³', 50, 40, true]])
    const page = await s.api<{ meterId: string; consumption: number }[]>('/api/consumption/2025')
    assert.deepEqual(report.rows.map((r) => r.current.value), meters.map((m) => page.find((c) => c.meterId === m.id)?.consumption))
    const settlement = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(report.rows.map((r) => (r.current.value ?? 0) * 100), tenants.map((t) => settlement.statements.find((x) => x.tenancyId === t.id)?.totalShareCents))
    const other = await post<Property>('/api/properties', { name: 'Zweites Haus' })
    assert.deepEqual((await s.api<UnitConsumptionReport>(`/api/unit-consumption/2025?property=${other.id}`)).rows, [])
    assert.equal((await fetch(`${s.base}/api/unit-consumption/unsinn`)).status, 400)
  } finally {
    s.stop()
  }
})
