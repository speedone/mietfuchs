// Integrationstest: Auswertung „Betriebskosten je m² im Verlauf“ (#1101), `GET /api/cost-per-area`. Keine zweite Rechnung:
// Die Summe jedes Zeitraums gleicht centgenau den Gesamtkosten der Seite Abrechnung, offen und abgeschlossen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import type { HeatingPlant, Settlement, Tenancy, Unit } from '../../shared/types.ts'
import type { CostPerAreaReport } from '../../shared/costPerArea.ts'
import { settlementTotals } from '../../shared/settlementTotals.ts'
import { closedSettlements } from '../src/db/schema.ts'
import { COST_PER_AREA_HEADER } from '../src/costPerArea.ts'
import { inDatabase, startServer } from '../testing/api.ts'

test('Betriebskosten je m²: Summe je Zeitraum wie die Gesamtkosten der Abrechnung, Fläche eingefroren, Zeitraum ohne Kosten fehlt', async () => {
  const s = await startServer()
  try {
    const post = <T>(path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    const og = await post<Unit>('/api/units', { name: 'OG', areaM2: 90, participates: true })
    await post<Tenancy>('/api/tenancies', { unitId: eg.id, tenantName: 'Erika Mustermann', persons: 2, start: '2021-01-01', end: null, prepayments: [{ from: '2021-01', monthlyCents: 10000 }] })
    const cost = (period: string, category: string, amountCents: number, key = 'area') => post('/api/costItems', { period, category, description: `${category} ${period}`, amountCents, key })
    await cost('2022-01', 'Grundsteuer', 50000)
    // 2023 ohne Kosten: fehlt in der Auswertung
    await cost('2024-01', 'Grundsteuer', 60000)
    await cost('2024-01', 'Müllabfuhr', 30001, 'units')
    await cost('2024-01', 'Heizung und Warmwasser', 90000)
    await cost('2024-01', 'Nicht umlagefähig', 10000)
    await cost('2025-01', 'Grundsteuer', 66000)
    await cost('2025-01', 'Müllabfuhr', 30000, 'units')
    await cost('2025-01', 'Heizung und Warmwasser', 99000)
    assert.equal((await fetch(`${s.base}/api/settlement/2024/close`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 201)

    const report = await s.api<CostPerAreaReport>('/api/cost-per-area')
    assert.deepEqual(report.periods.map((p) => [p.key, p.closed]), [['2022-01', false], ['2024-01', true], ['2025-01', false]])
    for (const p of report.periods) {
      const settlement = await s.api<Settlement>(`/api/settlement/${p.key.slice(0, 4)}`)
      assert.equal(p.totalCents, settlementTotals(settlement).totalCents, `${p.label}: Gesamtkosten wie die Seite Abrechnung`)
      assert.equal(p.categories.reduce((a, c) => a + c.cents, 0), p.totalCents, `${p.label}: Kostenarten ergeben die Summe`)
      assert.equal(p.operatingCents + p.heatingCents + p.notAllocableCents, p.totalCents)
      assert.equal(p.areaM2, 150, `${p.label}: Verteilbasis nach Wohnfläche, mit Leerstand`)
    }
    const y2024 = report.periods[1] ?? assert.fail('2024 fehlt')
    assert.deepEqual(y2024.categories.map((c) => [c.category, c.group, c.cents]), [
      ['Grundsteuer', 'operating', 60000], ['Müllabfuhr', 'operating', 30001], ['Heizung und Warmwasser', 'heating', 90000], ['Nicht umlagefähig', 'notAllocable', 10000],
    ])
    assert.equal(y2024.operatingCents, 90001)

    // Fläche geändert: Der abgeschlossene Zeitraum behält seine, der offene rechnet mit der neuen.
    await s.api(`/api/units/${og.id}`, { method: 'PUT', body: JSON.stringify({ ...og, areaM2: 100 }) })
    const later = await s.api<CostPerAreaReport>('/api/cost-per-area')
    assert.deepEqual(later.periods.map((p) => p.areaM2), [160, 150, 160])

    // Ein Stand von vor #1101 trägt keine Fläche: Beträge ja, €/m² nein, nie aus heutigen Stammdaten nachgerechnet.
    await inDatabase(s, async (db) => {
      const [row] = await db.select().from(closedSettlements)
      if (!row || row.settlement === null || typeof row.settlement !== 'object') return assert.fail('kein Abschluss')
      const { areaBasisM2: _gone, ...old } = row.settlement as Record<string, unknown>
      await db.update(closedSettlements).set({ settlement: old }).where(eq(closedSettlements.id, row.id))
    })
    const old = (await s.api<CostPerAreaReport>('/api/cost-per-area')).periods[1] ?? assert.fail('2024 fehlt')
    assert.deepEqual([old.areaM2, old.areaMissing, old.totalCents], [null, 'notFrozen', y2024.totalCents])

    const csv = await fetch(`${s.base}/api/cost-per-area?format=csv`)
    assert.equal(csv.status, 200)
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/)
    assert.match(csv.headers.get('content-disposition') ?? '', /betriebskosten-je-m2-/)
    const bytes = Buffer.from(await csv.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM')
    const lines = bytes.toString('utf8').slice(1).split('\r\n')
    assert.equal(lines[0], COST_PER_AREA_HEADER)
    assert.ok(lines.includes('2025;2025-01-01;2025-12-31;offen;Betriebskosten;Summe;960,00;160,00;6,00;;'), 'Summe der Betriebskosten je m², 2024 ohne Fläche: keine Veränderung je m²')
    assert.ok(lines.some((l) => l.startsWith('2024;2024-01-01;2024-12-31;abgeschlossen;Gesamtkosten;;1900,01;;;;Fläche im Abschluss nicht gespeichert')))

    assert.equal((await fetch(`${s.base}/api/cost-per-area?format=xml`)).status, 400)
  } finally {
    s.stop()
  }
})

// Durchsicht #1101 (5): Eine Einheit der Abrechnungseinheit ohne Wohnfläche fehlt im Nenner; der Zeitraum nennt sie, denn
// der Betrag je m² ist dann zu hoch. Eine Einheit mit 0 m² und ohne Bewohner (Garage, Stellplatz) gilt als Angabe.
test('Betriebskosten je m²: Einheiten ohne Wohnfläche stehen am Zeitraum, Garagen ohne Bewohner nicht', async () => {
  const s = await startServer()
  try {
    const post = <T>(path: string, body: unknown) => s.api<T>(path, { method: 'POST', body: JSON.stringify(body) })
    await post<Unit>('/api/units', { name: 'EG', areaM2: 60, participates: true })
    const dg = await post<Unit>('/api/units', { name: 'DG', areaM2: 0, participates: true })
    const garage = await post<Unit>('/api/units', { name: 'Garage', areaM2: 0, participates: true })
    await post<Tenancy>('/api/tenancies', { unitId: garage.id, tenantName: 'Max Mustermann', persons: 0, start: '2021-01-01', end: null, prepayments: [{ from: '2021-01', monthlyCents: 0 }] })
    await post<Tenancy>('/api/tenancies', { unitId: dg.id, tenantName: 'Erika Mustermann', persons: 2, start: '2021-01-01', end: null, prepayments: [{ from: '2021-01', monthlyCents: 10000 }] })
    await post('/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 60000, key: 'units' })
    const [p] = (await s.api<CostPerAreaReport>('/api/cost-per-area')).periods
    assert.deepEqual([p?.areaM2, p?.unitsWithoutArea], [60, ['DG']])
    const settlement = await s.api<Settlement>('/api/settlement/2025')
    assert.deepEqual(settlement.areaBasisMissingUnits, ['DG'])
  } finally {
    s.stop()
  }
})

// #1174: Die Route reicht Nachfolge und letzten Betriebstag der Anlagen weiter. Ohne sie gälten die alte Anlage als
// durchgehend und die neue als eigene, und sechs Monate Gas stünden neben zwölf mit „-50 %“.
test('Betriebskosten je m²: nach einem Anlagentausch mit neuer Heizperiode keine Veränderung bei den Heizkosten', async () => {
  const s = await startServer()
  try {
    const send = <T>(path: string, method: string, body: unknown) => s.api<T>(path, { method, body: JSON.stringify(body) })
    await send<Unit>('/api/units', 'POST', { name: 'EG', areaM2: 100, participates: true })
    const { plant: gas } = await send<{ plant: HeatingPlant }>('/api/heating-plants', 'POST', { energy: 'gas', method: 'manual' })
    const { plant: oil } = await send<{ plant: HeatingPlant }>(`/api/heating-plants/${gas.id}/replace`, 'POST', { date: '2025-07-01', energy: 'oil', method: 'manual' })
    assert.equal(oil.replacesPlantId, gas.id)
    const rules = { startMonth: 1, changes: ['2025-07'] }
    const { token } = await send<{ token: string }>(`/api/heating-plants/${oil.id}/period/preview`, 'POST', { rules })
    await send(`/api/heating-plants/${oil.id}/period`, 'PUT', { rules, answers: { understood: true, token } })
    const cost = (period: string, category: string, amountCents: number, heatingPlantId?: string) =>
      send('/api/costItems', 'POST', { period, category, description: `${category} ${period}`, amountCents, key: 'area', ...(heatingPlantId ? { heatingPlantId, paidOn: `${period.slice(0, 4)}-12-01` } : {}) })
    for (const year of [2024, 2025, 2026]) await cost(`${year}-01`, 'Grundsteuer', 60000)
    await cost('2024-01', 'Heizung und Warmwasser', 300000, gas.id)
    await cost('2025-01', 'Heizung und Warmwasser', 150000, gas.id)
    await cost('2025-07', 'Heizung und Warmwasser', 310000, oil.id)

    const { periods } = await s.api<CostPerAreaReport>('/api/cost-per-area')
    assert.deepEqual(periods.map((p) => [p.key, p.heatingCents, p.heatingMismatch]), [
      ['2024-01', 300000, undefined],
      ['2025-01', 150000, { kind: 'length', before: 'Januar bis Dezember 2024', now: 'Januar bis Juni 2025' }],
      ['2026-01', 310000, { kind: 'length', before: 'Januar bis Juni 2025', now: 'Juli 2025 bis Juni 2026' }],
    ])
  } finally {
    s.stop()
  }
})
