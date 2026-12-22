// Instandhaltung je Objekt über die Route (#1110): Je Jahr gleicht die Erhaltung der Spalte „Erhaltung und Reparatur“ in
// „Kosten je Wohnung“ (`GET /api/costs-by-unit`) je Einheit und gesamt, und der Abgleich mit der Steuer gleicht den
// Werbungskosten der Erhaltung im Bericht (`GET /api/taxreport/:year`) centgenau; Abweichungen nur mit benanntem Grund
// (selbst genutzt, § 82b EStDV verteilt). Eine Position mit zwei Arbeiten zählt einmal, eine Arbeit ohne Position steht
// ohne Betrag. Server mit NKA_DATA_DIR auf einem Wegwerf-Ordner (withEnv/startServerIn setzt CI, NKA_UPDATE_URL, NKA_HOST).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, CostsByUnit, TaxReport, Unit, WorkEntry } from '../../shared/types.ts'
import type { MaintenanceHistory } from '../../shared/maintenanceHistory.ts'
import { MAINTENANCE_CATEGORIES } from '../../shared/works.ts'
import { MAINTENANCE_CSV_HEADER } from '../src/maintenanceHistory.ts'
import { type Server, withEnv } from '../testing/api.ts'

const TODAY = '2026-12-05'
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

test('#1110 Instandhaltung: je Jahr gleich „Kosten je Wohnung“ (Erhaltung) und den Werbungskosten der Erhaltung, Arbeiten, Mittel, CSV', async () => {
  await withEnv({ NKA_TEST_TODAY: TODAY }, async (s) => {
    const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
    const og = await post<Unit>(s, '/api/units', { name: 'OG', areaM2: 60, participates: true })
    // Selbst genutzt: Ein Teil der Erhaltung am ganzen Haus ist privat (Grund der Abweichung zur Steuer)
    await post<Unit>(s, '/api/units', { name: 'DG', areaM2: 60, participates: false, selfUsed: true })
    const cost = (body: Record<string, unknown>) => post<CostItem>(s, '/api/costItems', { key: 'area', ...body })
    const badEg = await cost({ year: 2023, category: 'Nicht umlagefähig', description: 'Bad EG', amountCents: 80000, key: 'direct', directUnitId: eg.id, vendor: 'Sanitär Muster' })
    const fenster = await cost({ year: 2024, category: 'Nicht umlagefähig', description: 'Fenster OG', amountCents: 120000, key: 'direct', directUnitId: og.id })
    await cost({ year: 2024, category: 'Nicht umlagefähig', description: 'Dachrinne', amountCents: 30000 })
    // Verteilt nach § 82b EStDV auf drei Jahre (Grund der Abweichung in 2025 und 2026)
    await cost({ year: 2025, category: 'Nicht umlagefähig', description: 'Dachsanierung', amountCents: 900000, spreadYears: 3 })
    const heizung = await cost({ year: 2025, category: 'Sonstige Betriebskosten', description: 'Wartung Aufzug', amountCents: 25000 })
    await cost({ year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000 })
    await post<WorkEntry>(s, '/api/works', { unitId: eg.id, kind: 'repair', doneOn: '2023-05-10', contractor: 'Sanitär Muster', costItemIds: [badEg.id] })
    // Eine Position, zwei Arbeiten: zählt einmal
    await post<WorkEntry>(s, '/api/works', { unitId: og.id, kind: 'renewal', doneOn: '2024-04-01', contractor: 'Fensterbau', costItemIds: [fenster.id] })
    await post<WorkEntry>(s, '/api/works', { unitId: og.id, kind: 'repair', doneOn: '2024-04-20', contractor: 'Fensterbau', costItemIds: [fenster.id] })
    const ohne = await post<WorkEntry>(s, '/api/works', { unitId: null, kind: 'repair', doneOn: '2026-03-02', contractor: 'Hausmeister', costItemIds: [] })
    const wartung = await post<WorkEntry>(s, '/api/works', { unitId: null, kind: 'maintenance', doneOn: '2025-09-01', contractor: 'Aufzugsdienst', costItemIds: [heizung.id] })

    const h = await s.api<MaintenanceHistory>('/api/maintenance-history')
    assert.deepEqual(h.years.map((y) => y.year), [2023, 2024, 2025, 2026])
    assert.deepEqual(h.rows.map((r) => [r.name, r.areaM2]), [['DG', 60], ['EG', 80], ['OG', 60], ['Ganzes Haus', 200]])
    assert.equal(h.areaM2, 200)
    assert.equal(h.cappedFrom, null)

    let reasons = 0
    for (const y of h.years) {
      if (!y.ok) return assert.fail(`${y.year}: ${y.error}`)
      // Gleich „Kosten je Wohnung“, je Einheit und gesamt
      const byUnit = await s.api<CostsByUnit>(`/api/costs-by-unit?year=${y.year}`)
      const erhaltung = byUnit.rows.reduce((a, r) => a + r.maintenanceCents, 0)
      assert.equal(y.totalCents, erhaltung, `${y.year}: Summe gleich Erhaltung in „Kosten je Wohnung“`)
      for (const [i, row] of h.rows.entries()) {
        const theirs = byUnit.rows.find((r) => r.unitId === row.unitId)?.maintenanceCents ?? 0
        assert.equal(y.cells[i], theirs, `${y.year} ${row.name}`)
      }
      assert.equal(y.groups.reduce((a, g) => a + g.amountCents, 0), y.totalCents, `${y.year}: Gruppen ergeben die Summe`)
      // Gleich den Werbungskosten der Erhaltung in der Steuer
      const tax = await s.api<TaxReport>(`/api/taxreport/${y.year}`)
      const cats = tax.expenses.groups.flatMap((g) => g.categories).filter((c) => MAINTENANCE_CATEGORIES.includes(c.category))
      const deductible = cats.reduce((a, c) => a + c.deductibleCents, 0)
      if (!y.tax) return assert.fail('die Antwort nennt die Werbungskosten immer')
      assert.equal(y.tax.deductibleCents, deductible, `${y.year}: Werbungskosten der Erhaltung`)
      assert.equal(y.tax.amountCents, y.totalCents, `${y.year}: Betrag der Steuer gleich Erhaltung`)
      assert.equal(y.tax.amountCents - y.tax.privateCents - y.tax.gratuitousCents - y.tax.deferredOutCents + y.tax.carriedInCents, deductible,
        `${y.year}: Abweichung nur mit benanntem Grund`)
      if (y.tax.deductibleCents !== y.totalCents) reasons++
    }
    assert.ok(reasons >= 3, 'die Beispiele weichen mit Grund ab')
    const [y2023, y2024, y2025, y2026] = h.years
    if (!y2023?.ok || !y2024?.ok || !y2025?.ok || !y2026?.ok || !y2024.tax || !y2025.tax || !y2026.tax) return assert.fail('vier gerechnete Jahre erwartet')
    assert.ok(y2025.tax.deferredOutCents > 0 && y2026.tax.carriedInCents > 0, '§ 82b EStDV: verschoben und aus Vorjahren')
    assert.ok(y2024.tax.privateCents > 0, 'selbst genutzter Teil der Dachrinne')
    assert.equal(y2023.fromWorksCents, 80000)
    // Die Position mit zwei Arbeiten genau einmal
    const fensterGroups = y2024.groups.filter((g) => g.items.some((i) => i.costItemId === fenster.id))
    assert.equal(fensterGroups.length, 1)
    assert.equal(fensterGroups[0]?.works.length, 2)
    assert.equal(fensterGroups[0]?.amountCents, 120000)
    assert.equal(y2024.fromWorksCents, 120000)
    // Arbeiten ohne Betrag
    assert.deepEqual(y2026.unpriced.map((u) => [u.work.id, u.reason]), [[ohne.id, 'noCostItem']])
    assert.deepEqual(y2025.unpriced.map((u) => [u.work.id, u.reason]), [[wartung.id, 'running']])
    // Mittel der vollen Jahre 2023 bis 2025, je m² über die Fläche aller Wohnungen
    const avg = h.average ?? assert.fail('Mittel erwartet')
    assert.deepEqual([avg.fromYear, avg.toYear, avg.years], [2023, 2025, 3])
    const sum = y2023.totalCents + y2024.totalCents + y2025.totalCents
    assert.equal(avg.total.avgCents, Math.round(sum / 3))
    assert.equal(avg.total.perM2Cents, Math.round(sum / 3 / 200))
    const egAvg = avg.cells[1] ?? assert.fail('EG fehlt')
    assert.deepEqual(egAvg, { avgCents: Math.round(80000 / 3), perM2Cents: Math.round(80000 / 3 / 80) })

    const csv = await fetch(`${s.base}/api/maintenance-history?format=csv`)
    assert.equal(csv.status, 200)
    // Dateiname wie die übrigen klein mit Bindestrichen (Integrationsdurchsicht 0.28); das Objekt hat hier keinen Namen
    assert.match(csv.headers.get('content-disposition') ?? '', /filename="?instandhaltung-objekt\.csv"?$/)
    const text = await csv.text()
    assert.equal(text.replace(/^\ufeff/, '').split('\r\n')[0], MAINTENANCE_CSV_HEADER)
    assert.match(text, /\r\n2024;Summe;200;1500,00;/)
    assert.equal((await fetch(`${s.base}/api/maintenance-history?format=xml`)).status, 400)
  })
})
