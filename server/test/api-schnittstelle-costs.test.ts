// Schnittstelle, Thema Kosten und getrennte Heizkostenabrechnung (#1244): Zahlen gegen die internen Routen, Zuordnung zum
// Zeitraum, umlagefähig oder nicht, Beleg. Namen und Objektgrenze prüfen die gemeinsamen Tests über testing/apiThemes/costs.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import type { CostItem, HeatingSettlementInfo, Settlement } from '../../shared/types.ts'
import { besideServer, jsonOf, withProperties, type Server } from '../testing/api.ts'
import { call, createKey, startFixture } from '../testing/apiV1.ts'

const TODAY = '2026-12-05'
const read = async (s: Server, key: string, p: string): Promise<any> => {
  const a = await call(s, key, p)
  assert.equal(a.status, 200, `${p}: ${a.text}`)
  return a.body
}
const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0)

test('Kosten: jede Position genau einmal, Summen und Anteile wie Kostenliste und Abrechnung', async () => {
  const s = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: TODAY })
  try {
    const { key } = await createKey(s)
    let separate = 0
    for (const { id } of (await read(s, key, '/properties')).properties) {
      const items = await jsonOf<CostItem[]>(await fetch(`${s.base}/api/costItems?property=${id}`))
      const seen: string[] = []
      for (const year of [2022, 2023, 2024, 2025, 2026]) {
        const list = await read(s, key, `/properties/${id}/costs/${year}-01`)
        for (const c of list.costs) {
          seen.push(c.id)
          assert.equal(c.amountCents, items.find((i) => i.id === c.id)?.amountCents)
        }
        const amounts = (keep: (c: any) => boolean) => sum(list.costs.filter(keep).map((c: any) => c.amountCents))
        const known = list.costs.length > 0
        assert.equal(list.totalCostsCents, known ? amounts(() => true) : null)
        assert.equal(list.allocableCents, known ? amounts((c) => c.allocation !== 'notAllocable') : null)
        assert.equal(list.heatingSeparateCents, known ? amounts((c) => c.heatingSeparate) : null)
        assert.equal(list.running, year === 2026)
        separate += list.heatingSeparateCents
        // Was in der Betriebskostenabrechnung steht, ergibt ihre Gesamtkosten
        const internal = await jsonOf<Settlement>(await fetch(`${s.base}/api/settlement/${year}-01?property=${id}`))
        assert.equal(list.totalCostsCents - list.heatingSeparateCents, internal.totalCostsCents, `${id} ${year}`)
        assert.equal(list.closed, internal.closed !== null)
        const compared = await read(s, key, `/properties/${id}/cost-comparison/${year}-01`)
        const before = await read(s, key, `/properties/${id}/costs/${year - 1}-01`)
        assert.deepEqual([compared.current.totalCostsCents, compared.previous.totalCostsCents], [list.totalCostsCents, before.totalCostsCents])
        for (const c of compared.categories) {
          const of = (l: any) => { const own = l.costs.filter((x: any) => x.category === c.category).map((x: any) => x.amountCents); return own.length > 0 ? sum(own) : null }
          assert.deepEqual([c.currentCents, c.previousCents], [of(list), of(before)], c.category)
        }
      }
      assert.deepEqual(seen.sort(), items.map((i) => i.id).sort())
    }
    assert.ok(separate > 0, 'eine getrennt abgerechnete Heizung ist dabei')
  } finally {
    await s.stop()
  }
})

test('Heizkostenabrechnung: gleicht der internen Route auf den Cent, offen und abgeschlossen, im Zeitraum ihres Endes', async () => {
  const s = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: TODAY })
  try {
    const { key } = await createKey(s)
    const closed = new Set<boolean>()
    let rows = 0
    let ofOne = 0
    for (const { id } of (await read(s, key, '/properties')).properties) {
      const infos = await jsonOf<HeatingSettlementInfo[]>(await fetch(`${s.base}/api/heating-settlements?property=${id}`))
      const seen: string[] = []
      for (const year of [2023, 2024, 2025, 2026, 2027]) {
        const url = `/properties/${id}/heating-settlements/${year}-01`
        const { settlements } = await read(s, key, url)
        // Jede Antwort zur Betriebskostenabrechnung sagt, dass die Heizkosten fehlen, auch die eines Mieters
        const operating = await read(s, key, `/properties/${id}/settlements/${year}-01`)
        const parts = [operating, await read(s, key, `/properties/${id}/settlements/${year}-01/notices`)]
        for (const st of operating.statements) parts.push(await read(s, key, `/properties/${id}/settlements/${year}-01/statements/${st.tenancyId}`))
        assert.deepEqual(parts.map((x) => x.heatingSeparate), parts.map(() => settlements.length > 0), `${id} ${year}`)
        ofOne += settlements.length > 0 ? operating.statements.length : 0
        for (const h of settlements) {
          seen.push(h.heatingPeriod.key)
          assert.equal(h.heatingPeriod.to.slice(0, 4), String(year))
          const internal = await jsonOf<Settlement>(await fetch(`${s.base}/api/heating-settlement/${h.heatingPlantId}/${h.heatingPeriod.key}`))
          assert.deepEqual([h.totalCostsCents, h.landlord.totalShareCents, h.closed, h.deadline], [internal.totalCostsCents, internal.landlord.totalCents, internal.closed !== null, internal.deadline])
          assert.deepEqual(h.statements.map((t: any) => [t.tenancyId, t.prepaymentCents, 0 - t.tenantOwesCents, t.prepaymentCents - t.costsCents, t.rows]), internal.statements.map((t) => [t.tenancyId, t.prepaymentCents, t.balanceCents, t.balanceCents, null]))
          assert.equal(h.heatingPlantName, undefined)
          // Ohne Kosten oder vor dem Ende ist nichts davon ein Ergebnis
          assert.equal(h.draft, h.draftReasons.length > 0)
          assert.equal(h.draftReasons.includes('running'), !h.closed && h.heatingPeriod.to >= TODAY)
          if (!h.closed && h.totalCostsCents === 0) assert.ok(h.draftReasons.includes('noCosts'))
          if (h.closed) assert.equal(h.draft, false)
          closed.add(h.closed)
          for (const st of internal.statements) {
            const one = (await read(s, key, `${url}?tenancyId=${st.tenancyId}`)).settlements.find((x: any) => x.heatingPeriod.key === h.heatingPeriod.key)
            assert.equal(one.statements.length, 1)
            assert.deepEqual(one.statements[0].rows.map((r: any) => [r.costItemId, r.shareCents]), st.rows.map((r) => [r.costItemId, r.shareCents]))
            rows += st.rows.length
          }
        }
      }
      assert.deepEqual(seen.sort(), infos.map((h) => h.period.key).sort())
      assert.equal((await call(s, key, `/properties/${id}/heating-settlements/2025-01?tenancyId=unbekannt`)).status, 404)
    }
    assert.deepEqual([...closed].sort(), [false, true])
    assert.ok(rows > 0 && ofOne > 0)
  } finally {
    await s.stop()
  }
})

test('Kosten: nicht Umlagefähiges trägt keinen Schlüssel, einzelne Gebäude, § 35a, Beleg und freie Kostenart', async () => {
  await withProperties(async (s, b) => {
    const post = async <T>(url: string, body: unknown): Promise<T> => {
      const res = await fetch(`${s.base}${url}?property=${b.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      if (!res.ok) assert.fail(`${url}: ${res.status} ${await res.text()}`)
      return jsonOf<T>(res)
    }
    const front = await post<{ id: string }>('/api/units', { name: 'Vorderhaus', areaM2: 50, participates: true })
    const rear = await post<{ id: string }>('/api/units', { name: 'Hinterhaus', areaM2: 70, participates: true })
    const item = (over: object) => post<{ id: string }>('/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Bescheid', amountCents: 10000, key: 'area', ...over })
    await fs.promises.writeFile(path.join(s.dataDir, 'uploads', 'beleg.pdf'), '%PDF-1.4')
    const lift = await item({ category: 'Aufzug', amountCents: 40000, participantUnitIds: [front.id], labor35aCents: 9000, labor35aKind: 'handwerk', vendor: 'Aufzug Weber' })
    const repair = await item({ category: 'Nicht umlagefähig', amountCents: 25000, directUnitId: rear.id })
    const receipt = await item({ category: 'Hauswart', amountCents: 1200 })
    const lost = await item({ category: 'Gartenpflege', amountCents: 1100 })
    const [own, second] = [await item({}), await item({ description: 'zweite' })]
    const community = await item({ category: 'Müllabfuhr', amountCents: 5000, key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 50000 } })
    await item({ period: '2024-01', category: 'Aufzug', amountCents: 38000 })
    const c = await besideServer(s.dataDir)
    try {
      c.exec(`UPDATE cost_items SET invoice_file = 'beleg.pdf' WHERE id = '${receipt.id}'`)
      c.exec(`UPDATE cost_items SET invoice_file = 'fehlt.pdf' WHERE id = '${lost.id}'`)
      c.exec("INSERT INTO assessments (id, file, year, created_at) VALUES ('a1', 'beleg.pdf', 2025, '2025-01-01T00:00:00.000Z')")
      c.exec(`INSERT INTO assessment_lines (assessment_id, idx, description, category, booking, cost_item_id) VALUES ('a1', 0, 'Zeile', 'Müllabfuhr', 'linked', '${community.id}')`)
      c.exec(`UPDATE cost_items SET category = 'Weber Eins' WHERE id = '${own.id}'`)
      c.exec(`UPDATE cost_items SET category = 'Weber Zwei' WHERE id = '${second.id}'`)
    } finally {
      c.close()
    }
    const { key } = await createKey(s)
    const list = await read(s, key, `/properties/${b.id}/costs/2025`)
    const of = (id: string) => list.costs.find((x: any) => x.id === id) ?? assert.fail(id)
    assert.deepEqual([of(repair.id).allocation, of(repair.id).key, of(repair.id).keyLabel, of(repair.id).unitIds], ['notAllocable', null, null, [rear.id]])
    assert.deepEqual([of(lift.id).allocation, of(lift.id).key, of(lift.id).unitIds, of(lift.id).labor35aCents, of(lift.id).labor35aKind], ['allocable', 'area', [front.id], 9000, 'handwerk'])
    assert.deepEqual([of(community.id).amountCents, of(community.id).communityTotalCents], [5000, 50000])
    assert.deepEqual([receipt, community, lost, lift].map((x) => of(x.id).hasReceipt), [true, true, false, false])
    assert.deepEqual([list.notAllocableCents, list.totalCostsCents], [25000, 92300])
    // Ohne das Recht auf Namen fallen frei benannte Kostenarten in einer Zeile zusammen
    const compared = await read(s, key, `/properties/${b.id}/cost-comparison/2025`)
    assert.deepEqual(compared.categories.filter((x: any) => x.category === 'Andere Kostenart').map((x: any) => x.currentCents), [20000])
    assert.deepEqual([compared.categories[0].category, compared.categories[0].previousCents, compared.notComparable, compared.previous.totalCostsCents], ['Aufzug', 38000, null, 38000])
    assert.deepEqual(compared.categories.find((x: any) => x.category === 'Hauswart').previousCents, null)
    const nothing = await read(s, key, `/properties/${b.id}/cost-comparison/2021`)
    assert.deepEqual([nothing.current.totalCostsCents, nothing.previous.totalCostsCents, nothing.categories], [null, null, []])
    assert.ok(!JSON.stringify([list, compared]).includes('Weber'))
    const { key: named } = await createKey(s, { name: 'mit Namen', permissions: ['read', 'names'] })
    const full = (await read(s, named, `/properties/${b.id}/costs/2025`)).costs.find((x: any) => x.id === lift.id)
    assert.deepEqual([full.issuer, full.description], ['Aufzug Weber', 'Bescheid'])
    assert.ok(!JSON.stringify(await read(s, named, `/properties/${b.id}/costs/2025`)).includes('beleg.pdf'))
  })
})

test('Vergleich: Passen die Heizperioden nicht zusammen, ist nur die Kostenart Heizung nicht vergleichbar', async () => {
  const s = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: TODAY })
  try {
    const { key } = await createKey(s)
    const c = await besideServer(s.dataDir)
    const [plant, property] = c.rows('SELECT id, property_id FROM heating_plants WHERE period_start_month = 5')[0] ?? assert.fail('keine Anlage')
    // Die Anlage endet am 31.08.2024: 2024 stehen zwölf Monate Heizkosten, 2025 noch vier (Mai bis August)
    c.exec(`UPDATE heating_plants SET ends_on = '2024-08-31' WHERE id = '${plant}'`)
    c.exec(`INSERT INTO cost_items (id, property_id, period, category, description, amount_cents, key, heating_plant_id) VALUES ('h2023', '${property}', '2023-05', 'Heizung und Warmwasser', 'Messdienst', 90000, 'area', '${plant}')`)
    c.close()
    const compared = await read(s, key, `/properties/${property}/cost-comparison/2025-01`)
    assert.equal(compared.notComparable, null)
    assert.deepEqual(compared.categories.map((x: any) => [x.category, x.notComparable]).sort(), [['Grundsteuer', null], ['Heizung und Warmwasser', 'length']])
  } finally {
    await s.stop()
  }
})

test('Heizkostenabrechnung: Ein festgeschriebener Stand mit unbekannten Werten gibt den Satz dazu, keinen Fehler 500', async () => {
  const s = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: TODAY })
  try {
    const c = await besideServer(s.dataDir)
    const [rowid, stand, property] = c.rows('SELECT h.rowid, h.settlement, p.property_id FROM closed_heating_settlements h JOIN heating_plants p ON p.id = h.plant_id LIMIT 1')[0] ?? assert.fail('kein Stand')
    const next = JSON.parse(String(stand))
    next.landlord.rows.push({ ...next.statements[0].rows[0], landlordParts: [{ reason: 'spaeter', cents: 1 }] })
    c.exec(`UPDATE closed_heating_settlements SET settlement = '${JSON.stringify(next).replaceAll("'", "''")}' WHERE rowid = ${String(rowid)}`)
    c.close()
    const { key } = await createKey(s)
    const answers = await Promise.all([2023, 2024, 2025, 2026].map((year) => call(s, key, `/properties/${String(property)}/heating-settlements/${year}-01`)))
    assert.deepEqual([...new Set(answers.map((a) => a.status))].sort(), [200, 409], answers.map((a) => a.status).join())
    assert.match(answers.find((a) => a.status === 409)?.body.error, /anderen Version/)
  } finally {
    await s.stop()
  }
})
