// Kleinreparaturklausel über die Routen (#982): Die Klausel steht am Mietverhältnis (Teilrumpf lässt sie stehen, `null`
// entfernt sie, Unsinn ist eine 400 mit Satz), die Zuordnung einer Reparatur an der Kostenposition (nur „Nicht
// umlagefähig“, nur mit Klausel, nur im Mietverhältnis). `GET /api/small-repairs` nennt je Mietverhältnis und Jahr, was
// angerechnet ist und was bleibt; die Steuer zählt die Erstattung als Einnahme.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { CostItem, Payment, PeriodChangePreview, Property, TaxReport, Tenancy, TenantClaims, Unit } from '../../shared/types.ts'
import type { SmallRepairOverviewRow } from '../../shared/smallRepair.ts'
import { SMALL_REPAIR_MAX_CENTS, SMALL_REPAIR_MAX_PERCENT_TENTHS } from '../../shared/smallRepair.ts'
import { SMALL_REPAIR_MAX_CENTS as DB_MAX_CENTS, SMALL_REPAIR_MAX_PERCENT_TENTHS as DB_MAX_PERCENT } from '../src/db/schema.ts'
import { jsonOf, startServer } from '../testing/api.ts'
import { costItemMark } from '../../shared/costBulk.ts'
import { dumpStock, newest, revert } from '../testing/revert.ts'

test('Kleinreparatur: Grenzen der Eingabe sind in shared und in den CHECKs dieselben', () => {
  assert.equal(DB_MAX_CENTS, SMALL_REPAIR_MAX_CENTS)
  assert.equal(DB_MAX_PERCENT, SMALL_REPAIR_MAX_PERCENT_TENTHS)
})

test('Kleinreparatur: Klausel und Zuordnung gespeichert, geprüft und je Jahr ausgewertet; Steuer zählt die Erstattung', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const put = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'PUT', body: JSON.stringify(body) })
    const raw = (method: string, route: string, body: unknown) => fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 50, participates: true })
    const a = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }],
    })
    assert.equal(a.smallRepair, undefined, 'ohne Angabe keine Klausel')
    const itemBody = { year: 2026, category: 'Nicht umlagefähig', description: 'Wasserhahn', amountCents: 8000, key: 'direct', directUnitId: eg.id, paidOn: '2026-03-10' }

    // Ohne Klausel keine Zuordnung.
    const without = await raw('POST', '/api/costItems', { ...itemBody, smallRepair: { tenancyId: a.id, repairedOn: '2026-03-01' } })
    assert.equal(without.status, 400)
    assert.match((await jsonOf<{ error: string }>(without)).error, /keine Kleinreparaturklausel/)

    const t1 = await put<Tenancy>(`/api/tenancies/${a.id}`, { smallRepair: { perRepairCents: 10000, yearPercentTenths: 10 } })
    assert.deepEqual(t1.smallRepair, { perRepairCents: 10000, yearPercentTenths: 10, yearBasis: 'cold' }, 'Bezug ohne Angabe Nettokaltmiete')
    const t2 = await put<Tenancy>(`/api/tenancies/${a.id}`, { tenantName: 'Becker, Anna' })
    assert.deepEqual(t2.smallRepair, t1.smallRepair, 'ein Teilrumpf lässt die Klausel stehen')
    for (const [body, text] of [
      [{ smallRepair: { yearCents: 30000 } }, /Grenze je Reparatur/],
      [{ smallRepair: { perRepairCents: SMALL_REPAIR_MAX_CENTS + 1, yearCents: 30000 } }, /Grenze je Reparatur/],
      [{ smallRepair: { perRepairCents: 10000, yearPercentTenths: 0 } }, /Anteil/],
      [{ smallRepair: { perRepairCents: 10000, yearCents: 30000, yearBasis: 'cold' } }, /nur mit einem Anteil/],
      [{ smallRepair: 'ja' }, /^Kleinreparaturklausel: /],
    ] as const) {
      const res = await raw('PUT', `/api/tenancies/${a.id}`, body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match((await jsonOf<{ error: string }>(res)).error, text)
    }

    // Teilzahlung (Durchsicht M1): gespeichert wird der gezahlte Betrag, die Steuer nimmt genau ihn. Seit #1035 im
    // Mietkonto als Zahlung der Art „Forderung“ für die Reparatur.
    const item = await post<CostItem>('/api/costItems', { ...itemBody, smallRepair: { tenancyId: a.id, repairedOn: '2026-03-01' } })
    assert.deepEqual(item.smallRepair, { tenancyId: a.id, repairedOn: '2026-03-01' })
    const repaid = await post<{ id: string }>('/api/payments', { tenancyId: a.id, date: '2026-03-20', amountCents: 5000, kind: 'tenantClaim', designatedClaim: `kleinreparatur:${item.id}` })
    const kept = await put<CostItem>(`/api/costItems/${item.id}`, { description: 'Wasserhahn Bad' })
    assert.deepEqual(kept.smallRepair, item.smallRepair, 'ein Teilrumpf lässt die Zuordnung stehen')
    for (const [route, method, body, text] of [
      ['/api/costItems', 'POST', { ...itemBody, category: 'Gartenpflege', key: 'area', smallRepair: { tenancyId: a.id, repairedOn: '2026-03-01' } }, /Nicht umlagefähig/],
      ['/api/costItems', 'POST', { ...itemBody, smallRepair: { tenancyId: a.id, repairedOn: '2024-12-01' } }, /außerhalb des Mietverhältnisses/],
      ['/api/costItems', 'POST', { ...itemBody, smallRepair: { tenancyId: a.id, repairedOn: '01.03.2026' } }, /Tag der Reparatur/],
      ['/api/costItems', 'POST', { ...itemBody, smallRepair: { tenancyId: 'gibt-es-nicht', repairedOn: '2026-03-01' } }, /gibt es nicht/],
      ['/api/costItems', 'POST', { ...itemBody, smallRepair: { tenancyId: a.id, repairedOn: '2026-03-01', paidOn: '2026-03-20', paidCents: 5000 } }, /im Mietkonto als Zahlung der Art „Forderung“/],
    ] as const) {
      const res = await raw(method, route, body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match((await jsonOf<{ error: string }>(res)).error, text)
    }

    const over = await s.api<{ year: number; rows: SmallRepairOverviewRow[] }>('/api/small-repairs?year=2026')
    const [row] = over.rows
    assert.equal(over.rows.length, 1)
    assert.equal(row?.yearLimitCents, 6000, '1 % von 12 × 500 €')
    assert.equal(row?.chargedCents, 6000, 'Rechnung über der Jahresgrenze: nur der Rest bis zur Grenze')
    assert.equal(row?.lines[0]?.reason, 'yearCapPartial')
    assert.equal(row?.lines[0]?.paidCents, 5000)
    assert.equal(row?.lines[0]?.paidDiffers, true, 'gezahlt weicht vom Anteil ab')
    assert.equal(row?.paidCents, 5000)
    assert.equal(row?.openCents, 1000)
    assert.deepEqual(row?.notes, [])
    assert.equal((await fetch(`${s.base}/api/small-repairs?year=26`)).status, 400)

    assert.deepEqual(row?.doubleCount, [], 'ohne Mietzahlung gleicher Höhe kein Verdacht')
    // Dieselbe Überweisung auch als Miete erfasst (Durchsicht M2): Neben der Märzmiete gingen 50 € mehr ein als
    // geschuldet (Gegenprüfung, Soll 2), die Übersicht nennt den Verdacht.
    await post('/api/payments', { tenancyId: a.id, date: '2026-03-03', amountCents: 50000, kind: 'rent' })
    await post('/api/payments', { tenancyId: a.id, date: '2026-03-25', amountCents: 5000, kind: 'rent' })
    const again = await s.api<{ year: number; rows: SmallRepairOverviewRow[] }>('/api/small-repairs?year=2026')
    assert.equal(again.rows[0]?.doubleCount.length, 1)
    assert.equal(again.rows[0]?.doubleCount[0]?.costItemId, item.id)

    // Durchsicht S5: Die Löschfrage des Mietverhältnisses zählt die Zuordnungen mit, davon die bezahlten.
    const deps = await s.api<{ smallRepairs: number; smallRepairsPaid: number }>(`/api/tenancies/${a.id}/dependents`)
    assert.equal(deps.smallRepairs, 1)
    assert.equal(deps.smallRepairsPaid, 1)

    const tax = await s.api<TaxReport>('/api/taxreport/2026')
    assert.equal(tax.income.received?.smallRepairCents, 5000, 'der gezahlte Betrag als Einnahme im Jahr der Zahlung')

    // #1035: die Forderung im Mietkonto, mit Zahlung und offenem Rest; die Liste der Zahlungen zeigt die Zahlung.
    const claims = await s.api<TenantClaims>('/api/tenant-claims')
    assert.deepEqual(claims.claims.map((c) => [c.designation, c.kind, c.amountCents, c.paidCents, c.openCents, c.tenantName, c.unitName]), [[`kleinreparatur:${item.id}`, 'smallRepair', 6000, 5000, 1000, 'Becker, Anna', 'EG']])
    assert.match(claims.claims[0]?.label ?? '', /^Kleinreparatur: Wasserhahn Bad vom 01\.03\.2026$/)
    assert.deepEqual(claims.stale, [])
    const listed = await s.api<Payment[]>('/api/payments')
    assert.deepEqual(listed.filter((p) => p.kind === 'tenantClaim').map((p) => p.id), [repaid.id])
    // Die Zahlung ist keine Miete: Das Mietkonto des Jahres zählt sie nicht.
    const ledger = await s.api<{ rows: { tenancyId: string; months: { paidCents: number }[] }[] }>('/api/rentledger/2026')
    const paidInLedger = (ledger.rows.find((r) => r.tenancyId === a.id)?.months ?? []).reduce((sum, m) => sum + m.paidCents, 0)
    assert.equal(paidInLedger, 50000 + 5000, 'Märzmiete und die als Miete erfasste Doppelung, nicht die Erstattung')

    // Eine Wohnung, deren Mietverhältnis eine Kleinreparatur trägt, wechselt das Objekt nicht (crossPropertyViolations).
    const other = await post<Property>('/api/properties', { name: 'Gartenweg 3' })
    const moved = await raw('PUT', `/api/units/${eg.id}?property=${eg.propertyId}`, { propertyId: other.id })
    assert.equal(moved.status, 400)
    assert.match((await jsonOf<{ error: string }>(moved)).error, /Kleinreparaturen/)

    // Erst die Zahlung entfernen (#1035), dann die Zuordnung.
    assert.equal((await fetch(`${s.base}/api/payments/${repaid.id}?property=${eg.propertyId}`, { method: 'DELETE' })).status, 200)
    const cleared = await put<CostItem>(`/api/costItems/${item.id}?property=${eg.propertyId}`, { smallRepair: null })
    assert.equal(cleared.smallRepair, undefined, 'null entfernt die Zuordnung')
    const t3 = await put<Tenancy>(`/api/tenancies/${a.id}?property=${eg.propertyId}`, { smallRepair: null })
    assert.equal(t3.smallRepair, undefined, 'null entfernt die Klausel')
  } finally {
    await s.stop()
  }
})

test('Kleinreparatur (Durchsicht S1): eine Gewerbeeinheit rechnet nach dem Vertrag, auch ohne Jahresgrenze', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const laden = await post<Unit>('/api/units', { name: 'Laden', areaM2: 80, participates: true, kind: 'gewerbe' })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: laden.id, tenantName: 'Bäckerei', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {},
      baseRents: [{ from: '2025-01', monthlyCents: 100000 }], smallRepair: { perRepairCents: 15000 },
    })
    await post<CostItem>('/api/costItems', {
      year: 2026, category: 'Nicht umlagefähig', description: 'Tür', amountCents: 12000, key: 'direct', directUnitId: laden.id,
      smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' },
    })
    const over = await s.api<{ year: number; rows: SmallRepairOverviewRow[] }>('/api/small-repairs?year=2026')
    const row = over.rows[0] ?? assert.fail('keine Zeile')
    assert.equal(row.commercial, true)
    assert.equal(row.chargedCents, 12000, 'nach dem Vertrag, nicht 0 €')
    assert.equal(row.lines[0]?.reason, 'commercial')
    assert.equal(row.notes.length, 1)
    assert.match(row.notes[0] ?? '', /Wohnraum/)
  } finally {
    await s.stop()
  }
})

// Gegenprüfung, Soll 1: Eine bezahlte Erstattung fiele mit der Zuordnung still aus der Steuer. Solange ein Zahlungstag
// eingetragen ist, lehnt der Server einen Wechsel der Kostenart mit 409 ab; eine unbezahlte Zuordnung fällt weg, die
// Antwort sagt es.
test('Kleinreparatur (Gegenprüfung): Kostenart wechseln nur ohne bezahlte Zuordnung, sonst 409 mit Satz', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const raw = (method: string, route: string, body: unknown) => fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {},
      baseRents: [{ from: '2025-01', monthlyCents: 50000 }], smallRepair: { perRepairCents: 10000, yearCents: 30000 },
    })
    const body = { year: 2026, category: 'Nicht umlagefähig', description: 'Hahn', amountCents: 8000, key: 'direct', directUnitId: eg.id, paidOn: '2026-03-10' }
    const paid = await post<CostItem>('/api/costItems', { ...body, smallRepair: { tenancyId: t.id, repairedOn: '2026-03-01' } })
    await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: t.id, date: '2026-03-20', amountCents: 8000, kind: 'tenantClaim', designatedClaim: `kleinreparatur:${paid.id}` }) })
    const other = await s.api<Tenancy>('/api/tenancies', { method: 'POST', body: JSON.stringify({
      unitId: eg.id, tenantName: 'Weber', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {},
      baseRents: [{ from: '2025-01', monthlyCents: 50000 }], smallRepair: { perRepairCents: 10000, yearCents: 30000 },
    }) })
    // #1035 (Durchsicht des Entwurfs S1): auch Zuordnung entfernen oder einem anderen Mieter geben, solange gezahlt ist.
    for (const change of [{ category: 'Gartenpflege', key: 'area' }, { category: 'Gartenpflege', key: 'area', smallRepair: null }, { smallRepair: null }, { smallRepair: { tenancyId: other.id, repairedOn: '2026-03-01' } }]) {
      const refused = await raw('PUT', `/api/costItems/${paid.id}?property=${eg.propertyId}`, change)
      assert.equal(refused.status, 409, JSON.stringify(change))
      assert.match((await jsonOf<{ error: string }>(refused)).error, /gezahlt.*Mietkonto.*Forderung/s)
    }
    const deleted = await fetch(`${s.base}/api/costItems/${paid.id}?property=${eg.propertyId}`, { method: 'DELETE' })
    assert.equal(deleted.status, 409, 'Löschen ebenso')
    // Durchsicht M2: auch das gemeinsame Löschen mehrerer Positionen (#1012).
    const bulk = await raw('POST', `/api/cost-items/delete?property=${eg.propertyId}`, { items: [{ id: paid.id, mark: costItemMark(paid) }] })
    assert.equal(bulk.status, 409, 'gemeinsames Löschen ebenso')
    assert.match((await jsonOf<{ error: string }>(bulk)).error, /gezahlt.*Mietkonto.*Forderung/s)
    const kept = (await s.api<CostItem[]>('/api/costItems')).find((c) => c.id === paid.id) ?? assert.fail('Position fehlt')
    assert.equal(kept.category, 'Nicht umlagefähig')
    assert.deepEqual(kept.smallRepair, { tenancyId: t.id, repairedOn: '2026-03-01' })
    // Tag der Reparatur ändern bleibt erlaubt.
    assert.equal((await raw('PUT', `/api/costItems/${paid.id}?property=${eg.propertyId}`, { smallRepair: { tenancyId: t.id, repairedOn: '2026-03-02' } })).status, 200)

    const open = await post<CostItem>('/api/costItems', { ...body, description: 'Spülkasten', smallRepair: { tenancyId: t.id, repairedOn: '2026-04-01' } })
    const moved = await raw('PUT', `/api/costItems/${open.id}?property=${eg.propertyId}`, { category: 'Gartenpflege', key: 'area' })
    assert.equal(moved.status, 200)
    const answer = await jsonOf<CostItem & { notes?: string[] }>(moved)
    assert.equal(answer.smallRepair, undefined)
    assert.match((answer.notes ?? []).join(' '), /Kleinreparatur.*Becker.*entfernt/s)
    // Ohne Zuordnung kein Hinweis.
    const again = await jsonOf<CostItem & { notes?: string[] }>(await raw('PUT', `/api/costItems/${open.id}?property=${eg.propertyId}`, { category: 'Nicht umlagefähig', key: 'direct', directUnitId: eg.id }))
    assert.equal(again.notes, undefined)
  } finally {
    await s.stop()
  }
})

// Integrationsdurchsicht, S1: Eine Kleinreparatur ist eine Rechnung mit einem Tag. Der Wechsel des Abrechnungszeitraums
// teilt sie nicht nach Tagen (die Zuordnung lehnte Teile ab, und der Wechsel scheiterte erst beim Speichern), sondern
// legt sie ganz in den Zeitraum ihres Rechnungsdatums (ohne Datum: Tag der Reparatur), mit Zuordnung und Zahlung. Die
// Vorschau nennt das mit einem Satz; der Rücksprung im Verlauf stellt den Stand von vorher her.
test('Kleinreparatur (Integrationsdurchsicht S1): Zeitraumwechsel verschiebt ganz, teilt nicht, Rücksprung stellt her', async () => {
  const s = await startServer()
  try {
    const post = <T>(route: string, body: unknown) => s.api<T>(route, { method: 'POST', body: JSON.stringify(body) })
    const eg = await post<Unit>('/api/units', { name: 'EG', areaM2: 50, participates: true })
    const t = await post<Tenancy>('/api/tenancies', {
      unitId: eg.id, tenantName: 'Becker', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {},
      baseRents: [{ from: '2025-01', monthlyCents: 50000 }], smallRepair: { perRepairCents: 10000, yearCents: 30000 },
    })
    const body = { year: 2025, category: 'Nicht umlagefähig', amountCents: 8000, key: 'direct', directUnitId: eg.id }
    const hahn = await post<CostItem>('/api/costItems', { ...body, description: 'Wasserhahn', paidOn: '2025-01-20', smallRepair: { tenancyId: t.id, repairedOn: '2025-01-15' } })
    await post('/api/payments', { tenancyId: t.id, date: '2025-04-01', amountCents: 8000, kind: 'tenantClaim', designatedClaim: `kleinreparatur:${hahn.id}` })
    const tuer = await post<CostItem>('/api/costItems', { ...body, description: 'Türgriff', amountCents: 6000, invoiceDate: '2025-06-12', smallRepair: { tenancyId: t.id, repairedOn: '2025-06-10' } })
    const before = await dumpStock(s.dataDir)

    const rules = { startMonth: 1, changes: ['2025-05'] }
    const preview = await post<PeriodChangePreview>(`/api/properties/${eg.propertyId}/period/preview`, { rules })
    assert.deepEqual(preview.blocked, [])
    const inGroups = preview.groups.flatMap((g) => g.items.map((i) => i.costItemId))
    assert.ok(!inGroups.includes(hahn.id) && !inGroups.includes(tuer.id), 'keine Kleinreparatur in einer Gruppe zum Teilen')
    assert.ok(!preview.moves.some((m) => m.costItemId === hahn.id), 'der Wasserhahn bleibt in seinem Zeitraum')
    const move = preview.moves.find((m) => m.costItemId === tuer.id) ?? assert.fail('Türgriff fehlt unter den Verschiebungen')
    assert.deepEqual(move.parts.map((p) => [p.period, p.amountCents]), [['2025-05', 6000]], 'ganz, nicht nach Tagen')
    assert.match(move.note ?? '', /Kleinreparatur.*nicht nach Tagen.*Zuordnung/s)

    const res = await fetch(`${s.base}/api/properties/${eg.propertyId}/period`, {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ rules, answers: { groups: {}, overrides: {}, taxYears: {}, token: preview.token, understood: true } }),
    })
    assert.equal(res.status, 200, await res.clone().text())
    const items = await s.api<CostItem[]>(`/api/costItems?property=${eg.propertyId}&period=2025-05`)
    const moved = items.find((c) => c.id === tuer.id) ?? assert.fail('Türgriff nicht im neuen Zeitraum')
    assert.equal(moved.period, '2025-05')
    assert.equal(moved.amountCents, 6000)
    assert.deepEqual(moved.smallRepair, { tenancyId: t.id, repairedOn: '2025-06-10' })
    const stayed = (await s.api<CostItem[]>(`/api/costItems?property=${eg.propertyId}&period=2025-01`)).find((c) => c.id === hahn.id) ?? assert.fail('Wasserhahn fehlt')
    assert.equal(stayed.period, '2025-01')
    assert.equal(stayed.amountCents, 8000)
    assert.deepEqual(stayed.smallRepair, { tenancyId: t.id, repairedOn: '2025-01-15' })

    await revert(s, (await newest(s)).id)
    assert.deepEqual(await dumpStock(s.dataDir), before, 'Rücksprung stellt den Stand vor dem Wechsel her')
  } finally {
    await s.stop()
  }
})
