// Wer mit Mietfuchs 2024 beginnt, hat für die Jahre davor nichts erfasst (#1255): Eine Brennstoffrechnung über einen Zeitraum
// macht den leeren davor nicht überfällig, weder beim Objekt noch bei der getrennten Heizkostenabrechnung. Die Gegenrichtung
// und die Invariante stehen in api-frist-heizkosten.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startServer, withEnv } from '../testing/api.ts'
import { json, ok, post } from '../testing/dispatchHouse.ts'
import type { HeatingPlant, UpcomingDeadlines } from '../../shared/types.ts'

test('Eine Gasrechnung über 2024 macht 2023 nicht überfällig', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-12-24' }, async () => {
    const s = await startServer()
    try {
      const unit = await post<{ id: string }>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
      await post(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2020-01-01', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 70000 }] })
      const { plant } = await post<{ plant: { id: string } }>(s, '/api/heating-plants', { name: 'Therme', energy: 'gas', method: 'manual' })
      const d = await post<{ id?: string; delivery?: { id: string } }>(s, `/api/heating-plants/${plant.id}/deliveries`, { label: 'Erdgas 2024', invoiceFrom: '2024-01-01', invoiceTo: '2024-12-31', invoiceDate: '2025-01-15', energyKwh: 20000, gasBasis: 'hs', emissionsKg: 3600, co2CostCents: 19000 })
      await post(s, '/api/costItems', { year: 2024, category: 'Heizung und Warmwasser', description: 'Erdgas 2024', amountCents: 200000, key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', fuelDeliveryId: d.id ?? d.delivery?.id })
      const up = await s.api<UpcomingDeadlines>('/api/upcoming')
      const settlements = up.items.filter((i) => i.kind === 'settlement').map((i) => i.id)
      assert.ok(!settlements.includes('settlement:2023-01'), `2023 gilt als überfällig: ${settlements.join(', ')}`)
      // 2025 (Frist 31.12.2026) bleibt, 2024 mit Kosten auch
      assert.ok(settlements.includes('settlement:2024-01'))
    } finally {
      s.stop()
    }
  })
})

test('Eine Gasrechnung über eine Heizperiode macht die leere davor nicht überfällig', async () => {
  await withEnv({ NKA_TEST_TODAY: '2026-12-24' }, async () => {
    const s = await startServer()
    try {
      const unit = await post<{ id: string }>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
      await post(s, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Beispiel', persons: 1, start: '2020-01-01', end: null, prepayments: [{ from: '2020-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 70000 }] })
      const { plant } = await post<{ plant: HeatingPlant }>(s, '/api/heating-plants', { name: 'Therme', energy: 'gas', method: 'manual' })
      const url = `/api/heating-plants/${plant.id}`, rules = { startMonth: 5, changes: [] }
      const { token } = await post<{ token: string }>(s, `${url}/period/preview`, { rules })
      await ok(await json(s, 'PUT', `${url}/period`, { rules, answers: { understood: true, token } }))
      const wanted = { separate: true, month: '2022-05' }
      const pv = await post<{ token: string; steps: { tenancyId: string; rows: { from: string }[] }[] }>(s, `${url}/separate/preview`, wanted)
      const steps = Object.fromEntries(pv.steps.map((st) => [st.tenancyId, Object.fromEntries(st.rows.map((r) => [r.from, 2000]))]))
      await ok(await json(s, 'PUT', `${url}/separate`, { ...wanted, answers: { understood: true, steps, token: pv.token } }))
      const heating = async () => (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'settlement' && i.id.includes(':heating:')).map((i) => i.id.split(':').at(-1))
      assert.ok(!(await heating()).includes('2023-05'), 'ohne Rechnung nicht überfällig')
      const d = await post<{ id: string }>(s, `${url}/deliveries`, { label: 'Gas', invoiceFrom: '2024-05-01', invoiceTo: '2025-04-30' })
      await post(s, '/api/costItems', { period: '2024-05', category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 240000, key: 'area', heatingPlantId: plant.id, heatingPart: 'fuel', fuelDeliveryId: d.id, taxYear: 2025 })
      const after = await heating()
      assert.ok(!after.includes('2023-05'), `2023/2024 gilt als überfällig: ${after.join(', ')}`)
    } finally {
      s.stop()
    }
  })
})
