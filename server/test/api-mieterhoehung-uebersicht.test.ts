// Übersicht der Mieterhöhungen über die Route (#1067): Jede Zeile gleicht dem Plan, den das Fenster „Mieterhöhung“ über
// `POST /api/tenancies/:id/rent-increase/plan` mit denselben Eingaben und dem Zugang der Zeile zeigt. Umfang je Objekt
// und alle Objekte, offene Verlangen, 400 mit Satz. Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (startServerIn
// setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Property, RentIncreaseOverview, RentIncreasePlan, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, startServerIn } from '../testing/api.ts'

const post = <T>(s: { api: <R>(url: string, init?: RequestInit) => Promise<R> }, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const BASE = { personHistory: [], end: null, prepayments: [], prepaymentOverrides: {}, persons: 1, rentIncreaseExcluded: false }
const CONFIRMED = { allStepsEntered: true, residential: true, noThirdPartyFunds: true }

test('#1067 Übersicht: jede Zeile gleicht dem Plan des Fensters zum selben Zugang; alle Objekte; offenes Verlangen', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-'))
  const s = await startServerIn(dataDir, { NKA_TEST_TODAY: '2026-11-20' })
  try {
    const a = await post<Property>(s, '/api/properties', { name: 'Haus A', kind: 'mfh', address: 'Gartenweg 1\n12345 Musterstadt', rentCapReduced: true, state: 'BY' })
    const b = await post<Property>(s, '/api/properties', { name: 'Haus B', kind: 'mfh', address: 'Ahornweg 3\n12345 Musterstadt', state: 'BY' })
    const unit = (p: Property, name: string, areaM2: number) => post<Unit>(s, `/api/units?property=${p.id}`, { name, areaM2, participates: true })
    const tenancy = (p: Property, u: Unit, tenantName: string, more: Record<string, unknown>) => post<Tenancy>(s, `/api/tenancies?property=${p.id}`, { ...BASE, unitId: u.id, tenantName, ...more })
    const u1 = await unit(a, 'EG', 60)
    const u2 = await unit(a, 'OG', 75.5)
    const u3 = await unit(a, 'DG', 40)
    const u4 = await unit(b, 'EG', 80)
    const t1 = await tenancy(a, u1, 'Alt', { start: '2019-01-01', rentKind: 'free', baseRents: [{ from: '2019-01', monthlyCents: 45000, reason: 'agreement' }, { from: '2025-06', monthlyCents: 50000, reason: 'modernization' }] })
    const t2 = await tenancy(a, u2, 'Neu', { start: '2025-11-15', rentKind: 'free', baseRents: [{ from: '2025-11', monthlyCents: 70000, reason: 'agreement' }] })
    const t3 = await tenancy(a, u3, 'Spät', { start: '2015-01-01', rentKind: 'free', baseRents: [{ from: '2024-06', monthlyCents: 40000, reason: 'agreement' }] })
    const t4 = await tenancy(b, u4, 'Haus B', { start: '2020-01-01', rentKind: 'free', baseRents: [{ from: '2020-01', monthlyCents: 60000, reason: 'agreement' }] })

    for (const comparison of [null, 1050]) {
      const q = comparison === null ? '' : `&comparison=${comparison}`
      const all = await s.api<RentIncreaseOverview>(`/api/rent-increase-overview?scope=all${q}`)
      assert.deepEqual(all.rows.map((r) => r.tenancyId).sort(), [t1.id, t2.id, t3.id, t4.id].sort())
      for (const row of all.rows) {
        const plan = await post<RentIncreasePlan>(s, `/api/tenancies/${row.tenancyId}/rent-increase/plan?property=${row.propertyId}`, {
          kind: 'comparison', ...CONFIRMED, receivedOn: row.receivedOn, ...(row.effectiveFrom ? { effectiveFrom: row.effectiveFrom } : {}), ...(comparison !== null ? { comparisonCentsPerM2: comparison } : {}),
        })
        const at = `${row.tenantName}, Vergleichsmiete ${comparison}`
        assert.equal(row.earliestReceivedOn, plan.earliestReceivedOn, at)
        assert.equal(row.effectiveFrom, plan.effectiveFrom, at)
        assert.equal(row.currentSince, plan.currentSince, at)
        assert.deepEqual(row.cap, plan.cap, at)
        assert.equal(row.maxCents, plan.maxCents, at)
      }
      const alt = all.rows.find((r) => r.tenancyId === t1.id) ?? assert.fail('Alt fehlt')
      assert.equal(alt.currentSince, '2019-01-01', 'die Modernisierung zählt nicht für die Fristen')
      assert.equal(alt.cap?.modernizationCents, 5000, 'Modernisierung innerhalb der drei Jahre obendrauf')
      assert.equal(alt.cap?.limitCents, 51750 + 5000, 'Verordnung am Objekt: 15 %')
      const spaet = all.rows.find((r) => r.tenancyId === t3.id) ?? assert.fail('Spät fehlt')
      assert.equal(spaet.status, 'missing')
      assert.deepEqual(spaet.needs, ['rentAtCapDate'])
      assert.equal(all.rows.find((r) => r.tenancyId === t2.id)?.status, 'later')
    }

    const onlyA = await s.api<RentIncreaseOverview>(`/api/rent-increase-overview?scope=property&property=${a.id}`)
    assert.deepEqual(onlyA.rows.map((r) => r.propertyName), ['Haus A', 'Haus A', 'Haus A'])

    // Ein Entwurf für Haus B: die Zeile steht als offenes Verlangen da.
    const request = { kind: 'comparison', ...CONFIRMED, comparisonCentsPerM2: 1000 }
    const plan = await post<{ token: string }>(s, `/api/tenancies/${t4.id}/rent-increase/plan?property=${b.id}`, request)
    const letter = { justification: 'survey', survey: { name: 'Mietspiegel', asOf: '2026-01', field: 'A1', rangeLowCentsPerM2: null, rangeHighCentsPerM2: null, availableAt: '' }, comparables: [], qualifiedSurvey: 'no', recipientName: 'Haus B', allLandlordsNamed: true, allTenantsNamed: true, extraParagraph: '' }
    const created = await fetch(`${s.base}/api/tenancies/${t4.id}/rent-increases?property=${b.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request, letter, token: plan.token }) })
    assert.equal(created.status, 201, await created.clone().text())
    const after = await s.api<RentIncreaseOverview>('/api/rent-increase-overview?scope=all')
    const rowB = after.rows.find((r) => r.tenancyId === t4.id)
    assert.equal(rowB?.status, 'open')
    assert.equal(rowB?.openIncrease?.status, 'draft')

    for (const bad of ['scope=irgendwo', 'scope=all&comparison=abc', 'scope=all&comparison=0']) {
      const res = await fetch(`${s.base}/api/rent-increase-overview?${bad}`)
      assert.equal(res.status, 400, bad)
      assert.ok((await errorFrom(res)).length > 0)
    }
  } finally {
    s.stop()
  }
})
