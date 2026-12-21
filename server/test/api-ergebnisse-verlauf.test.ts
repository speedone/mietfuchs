// Ergebnisse der Abrechnungen über die Jahre über die Route (#1109): Jede Zelle gleicht dem, was „Ergebnis je Mieter“
// (`GET /api/settlement-overview?scope=property&period=`) für diesen Zeitraum und dieses Mietverhältnis zeigt, centgenau, und
// die Summen je Zeitraum gleichen denen der Übersicht. Zwei Bestände: ein über die Routen angelegter (drei Jahre, zwei
// abgeschlossen, Mieterwechsel, Pauschale, Heizung mit eigener Heizperiode und aufgeteilter Vorauszahlung) und der Bestand
// aus 0.19.0 mit Ständen vor der Formatkennung (eingespielt über die echte Wiederherstellung). Server mit NKA_DATA_DIR auf
// einem Wegwerf-Ordner (startServerIn setzt CI, NKA_UPDATE_URL und NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Property, Tenancy, Unit } from '../../shared/types.ts'
import type { SettlementOverview } from '../../shared/tenantOverview.ts'
import { RESULT_HISTORY_CSV_HEADER, noticeText, type ResultHistoryReport } from '../../shared/resultHistory.ts'
import { type Server, errorFrom, jsonOf, restore, startServerIn } from '../testing/api.ts'

const send = (s: Server, url: string, method: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const NO_RESULT = new Set(['running', 'noCosts', 'undistributed'])
const sum = (xs: readonly number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0))

// Vergleicht jede Zelle mit der Übersicht ihres Zeitraums; gibt die Zahl der verglichenen Zellen zurück.
async function compareWithOverview(s: Server, report: ResultHistoryReport, query: string): Promise<number> {
  let compared = 0
  for (const [i, p] of report.periods.entries()) {
    const overview = await s.api<SettlementOverview>(`/api/settlement-overview?scope=property&period=${p.key}${query}`)
    const part = overview.parts[0] ?? assert.fail(`${p.key}: kein Teil`)
    assert.deepEqual(p.sums, part.sums, `${p.key}: Summen wie die Übersicht`)
    assert.deepEqual(p.problems, part.problems, `${p.key}: Sätze wie die Übersicht`)
    assert.deepEqual(p.state, part.state, `${p.key}: Stand`)
    assert.equal(p.provisional, part.state.kind === 'draft')
    const ids = new Set(part.rows.map((r) => r.tenancyId))
    for (const t of report.tenants) {
      const cell = t.cells[i]
      const rows = part.rows.filter((r) => r.tenancyId === t.tenancyId)
      const at = `${t.tenantName} ${p.key}`
      if (!ids.has(t.tenancyId)) { assert.equal(cell, null, `${at}: nicht in der Übersicht`); continue }
      if (!cell) return assert.fail(`${at}: Zelle fehlt`)
      const settled = rows.flatMap((r) => (r.settled ? [r] : []))
      const counted = settled.filter((r) => !NO_RESULT.has(r.caveat ?? ''))
      // Anpassung und bisherige Rate: abgeschlossen aus dem eingefrorenen Brief wie die Übersicht, offen ohne Anschreiben
      assert.deepEqual(cell.entries, settled.map((r) => ({
        kind: r.kind, plantName: r.plantName, periodLabel: r.periodLabel, state: r.state, caveat: r.caveat, costsCents: r.costsCents, prepaymentCents: r.prepaymentCents, balanceCents: r.balanceCents,
        ...(r.state.kind === 'draft' ? { adjustment: 'noLetter', beforeMonthlyCents: null } : { adjustment: r.adjustment, beforeMonthlyCents: r.beforeMonthlyCents }),
      })), at)
      assert.equal(cell.operatingCents, sum(counted.filter((r) => r.kind === 'operating').map((r) => r.balanceCents)), `${at}: Betriebskosten`)
      assert.equal(cell.heatingCents, sum(counted.filter((r) => r.kind === 'heating').map((r) => r.balanceCents)), `${at}: Heizkosten`)
      assert.equal(cell.balanceCents, sum(counted.map((r) => r.balanceCents)), `${at}: Ergebnis`)
      const unsettled = rows.find((r) => !r.settled)
      assert.deepEqual(cell.unsettled, unsettled && !unsettled.settled ? { reasonCode: unsettled.reasonCode, reason: unsettled.reason } : null, `${at}: ohne Abrechnung`)
      compared++
    }
    assert.equal(report.tenants.filter((t) => ids.has(t.tenancyId)).length, ids.size, `${p.key}: jedes Mietverhältnis der Übersicht steht da`)
  }
  return compared
}

test('#1109 Ergebnisse über die Jahre: jede Zelle wie „Ergebnis je Mieter“, Hinweis nach § 560 Abs. 4, CSV', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const unit = (name: string, areaM2: number) => post<Unit>(s, '/api/units', { name, areaM2, participates: true })
    const tenancy = (unitId: string, tenantName: string, start: string, end: string | null, monthlyCents: number, more: Record<string, unknown> = {}) =>
      post<Tenancy>(s, '/api/tenancies', { unitId, tenantName, persons: 1, start, end, prepayments: [{ from: start.slice(0, 7), monthlyCents }], ...more })
    const eg = await unit('EG', 60)
    const og = await unit('OG', 80)
    const dg = await unit('DG', 50)
    const anna = await tenancy(eg.id, 'Anna', '2023-01-01', null, 10000)
    const bert = await tenancy(og.id, 'Bert', '2023-01-01', '2024-03-31', 12000)
    const clara = await tenancy(og.id, 'Clara', '2024-04-01', null, 15000)
    const dora = await tenancy(dg.id, 'Dora', '2023-01-01', null, 0, { prepayments: [], costModel: 'flatRate', heatingModel: 'flatRate', flatRates: [{ from: '2023-01', monthlyCents: 15000 }] })
    // Heizung mit eigener Heizperiode Mai bis April, getrennt abgerechnet ab Mai 2024, Vorauszahlung aufgeteilt
    const { plant } = await jsonOf<{ plant: { id: string } }>(await send(s, '/api/heating-plants', 'POST', { name: 'Kessel', buildingWith: 'own', energy: 'gas', method: 'service', units: [{ unitId: eg.id, heatedAreaM2: null }, { unitId: og.id, heatedAreaM2: null }] }))
    const rules = { startMonth: 5, changes: [] }
    const zeitraum = await jsonOf<{ token: string }>(await send(s, `/api/heating-plants/${plant.id}/period/preview`, 'POST', { rules }))
    assert.equal((await send(s, `/api/heating-plants/${plant.id}/period`, 'PUT', { rules, answers: { understood: true, token: zeitraum.token } })).status, 200)
    const getrennt = await jsonOf<{ token: string, way: string }>(await send(s, `/api/heating-plants/${plant.id}/separate/preview`, 'POST', { separate: true, month: '2024-05' }))
    assert.equal(getrennt.way, 'separate')
    const split = await send(s, `/api/heating-plants/${plant.id}/separate`, 'PUT', { separate: true, month: '2024-05', answers: { understood: true, steps: { [anna.id]: { '2024-05': 4000 }, [clara.id]: { '2024-05': 5000 } }, token: getrennt.token } })
    assert.equal(split.status, 200, await split.clone().text())
    for (const year of [2023, 2024, 2025]) {
      await post(s, '/api/costItems', { period: `${year}-01`, category: 'Grundsteuer', description: `Grundsteuer ${year}`, amountCents: 570000, key: 'area' })
    }
    await post(s, '/api/costItems', { period: '2024-05', category: 'Heizung und Warmwasser', description: 'Gas', amountCents: 200000, key: 'area', heatingPlantId: plant.id, taxYear: 2025 })
    assert.equal((await send(s, '/api/settlement/2023/close', 'POST', { sentAt: '2024-03-01' })).status, 201)
    assert.equal((await send(s, '/api/settlement/2024/close', 'POST', {})).status, 201)

    const report = await s.api<ResultHistoryReport>('/api/result-history')
    assert.deepEqual(report.periods.map((p) => [p.label, p.state.kind, p.provisional, p.running]), [['2023', 'sent', false, false], ['2024', 'closed', false, false], ['2025', 'draft', true, false]])
    assert.deepEqual(report.tenants.map((t) => t.tenantName).sort(), ['Anna', 'Bert', 'Clara', 'Dora'])
    assert.equal(await compareWithOverview(s, report, ''), 3 + 4 + 3, 'drei, vier und drei Mietverhältnisse')

    const byId = (id: string) => report.tenants.find((t) => t.tenancyId === id) ?? assert.fail(`${id} fehlt`)
    // Heizkosten der Heizperiode 2024/2025 stehen im Zeitraum 2025 getrennt
    const annaCells = byId(anna.id).cells
    assert.ok(annaCells[2]?.heatingCents !== null && annaCells[2]?.entries.some((e) => e.kind === 'heating' && e.plantName === 'Kessel'), JSON.stringify(annaCells[2]))
    // 2024 trägt nur die Betriebskosten (die Heizperiode endet 2025); der Brief nennt bisher 60 € ohne Heizung
    assert.deepEqual([annaCells[1]?.monthlyPrepaymentCents, annaCells[1]?.monthlySource], [6000, 'letter'])
    // Der jüngste Abschluss (2024) kündigt eine Anpassung an; 2025 ist vorläufig und zählt nicht
    assert.equal(annaCells[1]?.entries[0]?.adjustment, 'announced')
    assert.equal(byId(anna.id).notice, null)
    assert.deepEqual(byId(bert.id).cells.map((c) => c === null), [false, false, true], 'Bert zieht 2024 aus')
    assert.equal(byId(dora.id).cells[0]?.unsettled?.reasonCode, 'Pauschale')
    assert.equal(byId(dora.id).notice, null)
    for (const p of report.periods) assert.equal(p.coverageTenths, Math.round((p.sums.total.prepaymentCents * 1000) / p.sums.total.costsCents))

    const res = await fetch(`${s.base}/api/result-history?format=csv`)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-disposition') ?? '', /ergebnisse-ueber-die-jahre-/)
    const lines = (await res.text()).replace(/^\ufeff/, '').trimEnd().split('\r\n')
    assert.equal(lines[0], RESULT_HISTORY_CSV_HEADER)
    assert.equal(lines.length, 1 + 10 + 3, 'je Zelle eine Zeile, je Zeitraum die Summe')
    assert.ok(lines.some((l) => l.startsWith('2025;01.01.2025;31.12.2025;vorläufig;') && l.includes(';Anna;')), lines.join('\n'))

    // Integrationsdurchsicht 0.28 (C1): Ergäbe die heutige Rechnung für einen Abschluss andere Beträge, sagt es der Zeitraum
    // mit demselben Satz wie „Ergebnis je Mieter“
    assert.deepEqual(report.periods.map((p) => p.deviation), [null, null, null])
    await post(s, '/api/costItems', { period: '2024-01', category: 'Müllabfuhr', description: 'Nachberechnung 2024', amountCents: 30000, key: 'area' })
    const later = await s.api<ResultHistoryReport>('/api/result-history')
    const overview2024 = await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2024')
    const expected = overview2024.parts[0]?.deviation ?? assert.fail('keine Abweichung in der Übersicht')
    assert.match(expected, /andere Beträge als dieser Abschluss/)
    assert.deepEqual(later.periods.map((p) => p.deviation), [null, expected, null])
    const laterCsv = (await (await fetch(`${s.base}/api/result-history?format=csv`)).text()).split('\r\n')
    assert.ok(laterCsv.some((l) => l.startsWith('2024;') && l.includes(';Summe;') && l.includes(expected)), laterCsv.join('\n'))

    const bad = await fetch(`${s.base}/api/result-history?format=xls`)
    assert.equal(bad.status, 400)
    assert.ok((await errorFrom(bad)).length > 0)
  } finally {
    s.stop()
  }
})

// Abschlüsse aus 0.19.0 (vor der Formatkennung, Format 0), mit eingefrorener Heizkostenabrechnung: dieselben Leser wie die
// Übersicht, jede Zelle gleich.
test('#1109 Ergebnisse über die Jahre: Bestand aus 0.19.0, jede Zelle wie „Ergebnis je Mieter“', async () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'releases', '0.19.0+heizung')
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8')) as { today: string }
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: expected.today })
  try {
    const restored = await restore(s, fs.readFileSync(path.join(dir, 'backup.zip')))
    assert.equal(restored.status, 200, JSON.stringify(restored.body))
    const properties = await s.api<Property[]>('/api/properties')
    let compared = 0
    let closed = 0
    for (const p of properties) {
      const report = await s.api<ResultHistoryReport>(`/api/result-history?property=${p.id}`)
      compared += await compareWithOverview(s, report, `&property=${p.id}`)
      closed += report.periods.filter((x) => !x.provisional).length
    }
    assert.ok(compared >= 5, `nur ${compared} Zellen verglichen`)
    assert.ok(closed >= 1, 'kein abgeschlossener Zeitraum aus 0.19.0')
  } finally {
    s.stop()
  }
})

// Durchsicht S1, S3: Gewerbe bekommt nur die Tatsache ohne Norm; ein abgeschlossener Zeitraum nimmt die bisherige Rate
// seines Briefs, auch wenn die Staffel heute anders steht.
test('#1109 Hinweis: Gewerbe nach Vertrag, Monatsrate aus dem eingefrorenen Brief trotz geänderter Staffel', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const laden = await post<Unit>(s, '/api/units', { name: 'Laden', areaM2: 60, participates: true, kind: 'gewerbe' })
    const tenancy = (unitId: string, tenantName: string) => post<Tenancy>(s, '/api/tenancies', { unitId, tenantName, persons: 1, start: '2023-01-01', end: null, prepayments: [{ from: '2023-01', monthlyCents: 10000 }] })
    const anna = await tenancy(eg.id, 'Anna')
    const shop = await tenancy(laden.id, 'Shop GmbH')
    for (const y of [2023, 2024]) await post(s, '/api/costItems', { period: `${y}-01`, category: 'Grundsteuer', description: `Grundsteuer ${y}`, amountCents: 570000, key: 'area' })
    assert.equal((await send(s, '/api/settlement/2023/close', 'POST', {})).status, 201)
    // 2024 kündigt der Brief nichts an, sonst gäbe es keinen Hinweis
    for (const t of [anna, shop]) assert.equal((await send(s, `/api/settlement/2024/letters/${t.id}`, 'PUT', { adjustment: { mode: 'none' } })).status, 200)
    assert.equal((await send(s, '/api/settlement/2024/close', 'POST', {})).status, 201)
    assert.equal((await send(s, `/api/tenancies/${anna.id}`, 'PUT', { prepayments: [{ from: '2023-01', monthlyCents: 60000 }] })).status, 200)

    const report = await s.api<ResultHistoryReport>('/api/result-history')
    assert.equal(await compareWithOverview(s, report, ''), 4)
    const byId = (id: string) => report.tenants.find((t) => t.tenancyId === id) ?? assert.fail(`${id} fehlt`)
    assert.deepEqual(byId(anna.id).cells.map((c) => [c?.monthlyPrepaymentCents, c?.monthlySource]), [[10000, 'letter'], [60000, 'today']], '2023 bisher laut Brief, 2024 ohne Rate im Brief: heutige Staffel')
    assert.deepEqual(byId(anna.id).notice, { fromKey: '2023-01', toKey: '2024-01', labels: ['2023', '2024'], basis: 'law', todaysSchedule: true })
    const shopNotice = byId(shop.id).notice ?? assert.fail('kein Hinweis beim Laden')
    assert.equal(shopNotice.basis, 'contract')
    assert.doesNotMatch(noticeText(shopNotice), /§ 560/)
  } finally {
    s.stop()
  }
})

// Durchsicht C4: 30 Jahre Abrechnungen bleiben in vertretbarer Zeit (ohne Kappung).
test('#1109 dreißig Abrechnungszeiträume: Laufzeit', async () => {
  const s = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-03-10' })
  try {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 80, participates: true })
    for (const u of [eg, og]) await post<Tenancy>(s, '/api/tenancies', { unitId: u.id, tenantName: `Mieter ${u.name}`, persons: 1, start: '1996-01-01', end: null, prepayments: [{ from: '1996-01', monthlyCents: 10000 }] })
    for (let y = 1996; y <= 2025; y++) await post(s, '/api/costItems', { period: `${y}-01`, category: 'Grundsteuer', description: `Grundsteuer ${y}`, amountCents: 240000, key: 'area' })
    const started = performance.now()
    const report = await s.api<ResultHistoryReport>('/api/result-history')
    const ms = performance.now() - started
    assert.equal(report.periods.length, 30)
    assert.ok(ms < 20000, `30 Zeiträume brauchten ${Math.round(ms)} ms`)
    console.log(`#1109: 30 Zeiträume in ${Math.round(ms)} ms`)
  } finally {
    s.stop()
  }
})
