// Mietkonto und Kautionen über die Schnittstelle (#1244): dieselben Beträge wie die internen Routen, Fälligkeit und Vorzeichen,
// Objektgrenze. Den Vergleich mit dem Bericht „Offene Posten“ führt client/src/openItemsApi.server.test.ts.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import * as z from 'zod'
import type { DepositEntry, InstallmentPlanView, Payment, Property, RentLedger, RentStatementView, SettlementClaims, Tenancy, TenantClaims, Unit } from '../../shared/types.ts'
import { inDatabase, startServerIn, withEnv, type Server } from '../testing/api.ts'
import { getRentAccount } from '../src/api/ledgerSpecs.ts'
import { tenancies } from '../src/db/schema.ts'
import { call, createKey, newDir, startFixture } from '../testing/apiV1.ts'
import { LEDGER_TODAY, ledgerStock, moveTenancyInStock } from '../testing/ledgerStock.ts'

let s: Server
let b: Awaited<ReturnType<typeof ledgerStock>>
let key = ''
before(async () => {
  s = await startServerIn(newDir(), { NKA_TEST_TODAY: LEDGER_TODAY })
  b = await ledgerStock(s)
  key = (await createKey(s)).key
})
after(() => s.stop())

const answer = async (path: string, k = key) => {
  const res = await call(s, k, path)
  assert.equal(res.status, 200, res.text)
  return res.body
}
const accountsOf = async (propertyId: string) => (await answer(`/properties/${propertyId}/open-items`))
const accountOf = async (tenancyId: string) => (await accountsOf(b.first.id)).accounts.find((x: { tenancyId: string }) => x.tenancyId === tenancyId) ?? assert.fail('fehlt')
const rentAccount = (tenancyId: string, year: number, propertyId = b.first.id) => answer(`/properties/${propertyId}/tenancies/${tenancyId}/rent-account/${year}`)
const sum = (list: readonly { coveredCents: number }[]): number => list.reduce((a, x) => a + x.coveredCents, 0)

test('Offene Posten: Fälliges, Gestundetes, Zahlungsfrist und Guthaben stehen getrennt', async () => {
  const open = await accountsOf(b.first.id)
  assert.equal(open.asOf, LEDGER_TODAY)
  assert.equal(open.rentPaymentsRecorded, true)
  const late = await accountOf(b.late)
  // November: die überfällige Rate 400 € abzüglich 150 € Vorauszahlung, die nur noch über die Abrechnung läuft
  assert.deepEqual(late.rent.arrearsMonths, [{ month: '2025-11', dueOn: '2025-11-05', arrearsCents: 25000 }, { month: '2025-12', dueOn: '2025-12-03', arrearsCents: 65000 }, { month: '2026-02', dueOn: '2026-02-04', arrearsCents: 95000 }])
  assert.equal(late.rent.arrearsCents, 185000)
  // Der November gehört zu Raten: Überfällig ist die Rate vom 10.02., der älteste Rückstand ist damit der Dezember, wie im Bericht
  assert.deepEqual([late.rent.arrearsSince, late.dueSince], ['2025-12-03', '2025-12-03'])
  assert.equal(late.rent.deferredCents, 55000)
  assert.equal(late.dueCents, 185000, 'die Nachzahlung in der Zahlungsfrist ist kein Rückstand')
  assert.equal(late.notDueCents, 55000 + late.claims[0].tenantStillOwesCents)
  assert.equal(late.claims[0].dueCents, 0)
  assert.equal(late.claims[0].dueOn, '2026-03-14')

  const even = await accountOf(b.even)
  assert.equal(even.rent.arrearsCents, 0)
  const credit = even.claims.find((c: { kind: string }) => c.kind === 'settlement')
  assert.equal(credit.tenantStillOwesCents, -15000, 'ein Guthaben des Mieters ist negativ')
  assert.deepEqual([credit.dueCents, credit.dueOn], [0, null])
  assert.equal(even.creditCents, 15000)
  assert.equal(even.dueCents, 3000, 'vom Schlüssel nur die überfällige Rate, das Guthaben mindert nichts')
  assert.equal(even.notDueCents, 6000)

  const gone = await accountOf(b.gone)
  assert.equal(gone.end, '2026-01-31')
  assert.equal(gone.rent.overpaidCents, 5000)
  assert.equal(gone.dueCents, 15000)
  assert.equal(late.rent.overpaidCents, null, 'solange das Mietverhältnis läuft, gibt es kein Ergebnis')
  const flat = await accountOf(b.flat)
  assert.equal(flat.dueCents, 92000)
  assert.deepEqual(flat.claims, [], 'eine Pauschale wird nicht abgerechnet')
  assert.deepEqual(open.accounts.map((x: { dueCents: number }) => x.dueCents), [185000, 92000, 15000, 3000])
  assert.equal(open.dueCents, 295000)
})

test('Offene Posten: Wo Mietfuchs die Mieten nicht kennt, steht null und nicht 0', async () => {
  const away = await accountsOf(b.second.id)
  assert.equal(away.rentElsewhereFrom, '2025-01')
  assert.equal(away.dueCents, null)
  const [x] = away.accounts
  assert.deepEqual([x.rent.arrearsCents, x.dueCents], [null, null])
  // Nicht versandte Abrechnung und eine Forderung, deren Tag noch kommt
  assert.deepEqual(x.claims.map((c: { sentOn: unknown, dueCents: number, dueOn: unknown }) => [c.sentOn, c.dueCents, c.dueOn]), [[null, 0, null], [null, 0, '2026-03-05']])
  const blind = await accountsOf(b.third.id)
  assert.equal(blind.rentPaymentsRecorded, false, 'sagt, dass der Rückstand nichts bedeutet')
  assert.deepEqual([(await rentAccount(b.away, 2026, b.second.id)).arrearsCents, (await rentAccount(b.away, 2026, b.second.id)).rentReceivedCents], [null, null])
})

test('Im laufenden Jahr keine Mietzahlung erfasst: Die Schnittstelle sagt es, nicht Geführtes ist null (#1293)', () => withEnv({ NKA_TEST_TODAY: '2026-02-20' }, async (x) => {
  const from = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const home = await post<Unit>(x, `/api/units?property=${from}`, { name: 'EG', areaM2: 50, participates: true })
  const t = await post<Tenancy>(x, `/api/tenancies?property=${from}`, { unitId: home.id, tenantName: 'Still', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 50000 }] })
  const { key: token } = await createKey(x)
  const flags = async () => { const o = (await call(x, token, `/properties/${from}/open-items`)).body; return [o.rentPaymentsRecorded, o.rentPaymentsMissing, o.dueCents] }
  const account = async (year: number) => { const a = (await call(x, token, `/properties/${from}/tenancies/${t.id}/rent-account/${year}`)).body; return [a.rentPaymentsMissing, a.rentReceivedCents] }
  assert.deepEqual(await flags(), [false, true, 100000], 'nie erfasst')
  for (let m = 1; m <= 12; m++) await post(x, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-02`, amountCents: 50000, kind: 'rent' })
  assert.deepEqual(await flags(), [true, true, 100000], 'nur 2025 erfasst')
  assert.deepEqual([await account(2025), await account(2026)], [[true, 600000], [true, 0]], 'der Rückstand ist in jedem Jahr der von heute')
  await x.api(`/api/properties/${from}`, { method: 'PUT', body: JSON.stringify({ rentElsewhere: true, rentElsewhereFrom: '2026-01', confirmRentElsewhere: true }) })
  assert.deepEqual([await account(2025), await account(2026)], [[false, 600000], [false, null]], 'ab 2026 in einem anderen Programm')
}))

test('Mietkonto: jeder Betrag wie auf der Seite, in jedem Jahr und Objekt', async () => {
  let compared = 0
  for (const [propertyId, ids] of [[b.first.id, [b.late, b.even, b.flat, b.gone]], [b.second.id, [b.away]], [b.third.id, [b.blind]]] as const) {
    const q = `?property=${propertyId}`
    const payments = await s.api<Payment[]>(`/api/payments${q}`)
    const settlements = await s.api<SettlementClaims>(`/api/settlement-claims${q}`)
    const claims = await s.api<TenantClaims>(`/api/tenant-claims${q}`)
    const now = await s.api<RentLedger>(`/api/rentledger/2026${q}`)
    for (const year of [2024, 2025, 2026, 2027]) {
      const ledger = await s.api<RentLedger>(`/api/rentledger/${year}${q}`)
      for (const id of ids) {
        const api = await rentAccount(id, year, propertyId)
        const row = ledger.rows.find((r) => r.tenancyId === id)
        const view = await s.api<RentStatementView>(`/api/rentledger/${year}/statement/${id}${q}`)
        assert.equal(api.arrearsCents ?? 0, now.rows.find((r) => r.tenancyId === id)?.arrearsCents ?? now.carriedOnly.find((c) => c.tenancyId === id)?.openCents ?? 0)
        // Das Jahresende steht erst fest, wenn das Jahr vorbei ist
        assert.equal(api.running, year >= 2026)
        const closing = view.statement.account?.closingBalanceCents
        assert.equal(api.tenantOwesAtYearEndCents, year >= 2026 || closing === undefined ? null : 0 - closing)
        assert.equal(api.tenantOwesAtYearStartCents, year > 2026 || row === undefined ? null : 0 - row.openingBalanceCents)
        // Kein Monat des Jahres hier geführt: nicht bekannt statt 0 (#1293)
        const kept = row !== undefined && (row.paidYearCents !== 0 || row.months.some((m) => m.sollCents > 0 && m.status !== 'notRecorded'))
        assert.equal(api.rentReceivedCents, kept ? row.paidYearCents : null)
        for (const mo of view.statement.months) {
          const got = api.months.find((m: { month: string }) => m.month === mo.month)
          if (!got) { assert.equal(mo.sollCents + mo.paidCents, 0, mo.month); continue }
          compared++
          assert.deepEqual([got.expectedCents, got.paidCents, got.status, got.dueOn], [mo.sollCents, mo.paidCents, mo.status, mo.dueOn ?? null])
          assert.equal(got.baseRentCents + got.prepaymentCents + got.heatingPrepaymentCents + got.flatRateCents + got.parkingRentCents, got.expectedCents)
          assert.equal(sum(got.payments), got.paidCents + got.paidLaterCents)
        }
        assert.deepEqual(api.payments.map((p: { id: string, receivedCents: number }) => [p.id, p.receivedCents]).sort(), payments.filter((p) => p.tenancyId === id && p.date.startsWith(String(year))).map((p) => [p.id, p.amountCents]).sort())
        const own = [...settlements.claims.filter((c) => c.tenancyId === id).map((c) => [c.dueCents, c.openCents]), ...claims.claims.filter((c) => c.tenancyId === id).map((c) => [c.amountCents, c.openCents])]
        assert.deepEqual(api.claims.map((c: { tenantOwesCents: number, tenantStillOwesCents: number }) => [c.tenantOwesCents, c.tenantStillOwesCents]), own)
      }
    }
  }
  assert.ok(compared > 60, String(compared))
  const flat = await rentAccount(b.flat, 2025)
  assert.deepEqual([flat.months[0].flatRateCents, flat.months[0].prepaymentCents], [12000, 0], 'eine Pauschale ist keine Vorauszahlung')
  const late = await rentAccount(b.late, 2025)
  assert.deepEqual(late.months.map((m: { month: string, arrearsCents: number, deferredCents: number, onlyInSettlementCents: number }) => [m.month, m.arrearsCents, m.deferredCents, m.onlyInSettlementCents]), [['2025-10', 0, 0, 0], ['2025-11', 25000, 55000, 15000], ['2025-12', 65000, 0, 0]])
})

test('Raten: Stand je Vereinbarung wie auf der Seite', async () => {
  const { plans } = await answer(`/properties/${b.first.id}/installment-plans`)
  const views = await s.api<InstallmentPlanView[]>(`/api/installment-plans?property=${b.first.id}`)
  assert.equal(plans.length, 2)
  for (const v of views) {
    const p = plans.find((x: { id: string }) => x.id === v.id)
    assert.deepEqual([p.totalCents, p.settledCents, p.openCents, p.dueCents, p.accelerationSince], [v.totalCents, v.paidCents, v.openCents, v.overdueCents, v.lapsedOn ?? null])
    assert.deepEqual(p.rates.map((r: { settledCents: number }) => r.settledCents), v.rates.map((r) => r.paidCents))
    assert.deepEqual(p.rates.map((r: { state: string }) => r.state), v.rates.map((r) => r.state))
    assert.equal(p.rates.reduce((a: number, r: { openCents: number }) => a + r.openCents, 0), v.openCents)
  }
  // 150 € des Novembers stecken in der Abrechnung: erledigt, aber nie gezahlt
  const late = plans.find((x: { tenancyId: string }) => x.tenancyId === b.late)
  assert.deepEqual([late.settledCents, late.paidCents, late.needsReview], [15000, 0, true])
  assert.equal(views.find((v) => v.tenancyId === b.late)?.viaStatementCents, 15000, 'mit Grund: nur noch über die Abrechnung (#1289)')
  assert.deepEqual((await rentAccount(b.late, 2025)).months.find((m: { month: string }) => m.month === '2025-11').payments, [])
})

test('Kautionen: vereinbart, eingegangen, offen, abgerechnet', async () => {
  const { deposits } = await answer(`/properties/${b.first.id}/deposits`)
  const of = (id: string) => deposits.find((d: { tenancyId: string }) => d.tenancyId === id)
  const gone = of(b.gone)
  assert.deepEqual([gone.receivedCents, gone.interestCents, gone.appliedCents, gone.refundedCents, gone.heldCents, gone.missingCents, gone.unsettledAfterMoveOut], [240000, 1500, 4000, 100000, 137500, 0, true])
  const stored = (await s.api<DepositEntry[]>(`/api/deposit-entries?property=${b.first.id}`)).filter((e) => e.tenancyId === b.gone)
  assert.deepEqual(gone.entries.map((e: DepositEntry) => [e.id, e.amountCents]).sort(), stored.map((e) => [e.id, e.amountCents]).sort())
  const even = of(b.even)
  assert.deepEqual([even.status, even.missingCents, even.dueCents, even.unsettledAfterMoveOut], ['teilweise', 60000, 60000, false])
  // Ohne Buchung ist kein Betrag bekannt, die Raten stehen trotzdem offen
  const late = of(b.late)
  assert.deepEqual([late.agreedCents, late.fromEntries, late.heldCents, late.missingCents, late.dueCents], [240000, false, null, null, 240000])
  assert.equal(of(b.flat), undefined)
})

test('Objektgrenze und Angaben in der Adresse', async () => {
  const status = async (path: string, k = key) => (await call(s, k, path)).status
  assert.equal(await status(`/properties/${b.first.id}/tenancies/${b.away}/rent-account/2025`), 404, 'Mietverhältnis eines anderen Objekts')
  assert.equal(await status(`/properties/${b.first.id}/tenancies/${b.late}/rent-account/2028`), 400)
  assert.equal(await status(`/properties/${b.first.id}/tenancies/${b.late}/rent-account/1949`), 400)
  const { key: only } = await createKey(s, { name: 'Nur ein Objekt', properties: [b.second.id] })
  for (const name of ['open-items', 'installment-plans', 'deposits', `tenancies/${b.late}/rent-account/2025`]) {
    assert.equal(await status(`/properties/${b.first.id}/${name}`, only), 404, name)
  }
  assert.equal(await status(`/properties/${b.second.id}/open-items`, only), 200)
})

test('Umzug in ein anderes Objekt: Die Nachzahlung bleibt beim Objekt der Abrechnung, sonst nichts', async () => {
  const { claims } = await s.api<SettlementClaims>(`/api/settlement-claims?property=${b.fourth.id}`)
  const [claim] = claims
  assert.ok(claim && claim.tenancyId === b.moved && claim.openCents > 0)
  const { key: old } = await createKey(s, { name: 'Nur das alte', permissions: ['read', 'names'], properties: [b.fourth.id] })
  const { key: target } = await createKey(s, { name: 'Nur das neue', permissions: ['read', 'names'], properties: [b.third.id] })
  const before = (await call(s, old, `/properties/${b.fourth.id}/open-items`))
  const [a, ...more] = before.body.accounts
  assert.equal(more.length, 0)
  assert.deepEqual([a.tenancyId, a.movedAway, a.unitId, a.unitName, a.end, a.dueCents, a.rent.arrearsCents, a.rent.overpaidCents], [b.moved, true, null, null, null, claim.openCents, null, null])
  assert.deepEqual([a.claims.length, a.claims[0].tenantStillOwesCents, a.claims[0].arrearsOffsetCents], [1, claim.openCents, null])
  assert.doesNotMatch(before.text, /Neue Wohnung/)
  // Vom neuen Objekt aus: das Mietverhältnis ohne die Forderung des alten
  const now = (await call(s, target, `/properties/${b.third.id}/open-items`)).body.accounts.find((x: { tenancyId: string }) => x.tenancyId === b.moved)
  assert.deepEqual([now?.claims ?? [], now?.movedAway ?? false], [[], false])
  const account = (await call(s, target, `/properties/${b.third.id}/tenancies/${b.moved}/rent-account/2026`))
  assert.deepEqual(account.body.claims, [])
  assert.equal((await call(s, old, `/properties/${b.fourth.id}/tenancies/${b.moved}/rent-account/2026`)).status, 404)
  assert.deepEqual((await call(s, old, `/properties/${b.fourth.id}/deposits`)).body.deposits, [])
  for (const k of [old, target]) {
    const text = (await call(s, k, `/properties/${k === old ? b.fourth.id : b.third.id}/deadlines?days=730`)).text
    assert.ok(!text.includes(k === old ? b.third.id : b.fourth.id) && (k === target || !text.includes('Neue Wohnung')), text)
  }
})

test('Umzug mit Ratenvereinbarung über die Nachzahlung: Stand und Fälligkeit beim Objekt der Abrechnung', () => withEnv({ NKA_TEST_TODAY: '2026-06-15' }, async (x) => {
  const from = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const to = (await post<Property>(x, '/api/properties', { name: 'Ziel' })).id
  const [home, next] = [await post<Unit>(x, `/api/units?property=${from}`, { name: 'EG', areaM2: 50, participates: true }), await post<Unit>(x, `/api/units?property=${to}`, { name: 'OG', areaM2: 50, participates: true })]
  const t = await post<Tenancy>(x, `/api/tenancies?property=${from}`, { unitId: home.id, tenantName: 'Umzug', persons: 1, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] , costModel: 'settlement' })
  await post(x, `/api/costItems?property=${from}`, { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' })
  await post(x, `/api/settlement/2025/close?property=${from}`, { sentAt: '2026-02-01' })
  await post(x, `/api/installment-plans?property=${from}`, { tenancyId: t.id, subject: 'settlement', designation: `objekt:${from}|2025-01`, agreedOn: '2026-05-01', rates: [{ dueOn: '2026-06-01', cents: 20000 }, { dueOn: '2026-09-01', cents: 40000 }], acceleration: false })
  await moveTenancyInStock(x, t.id, next.id)
  const [a] = (await read(x, `/properties/${from}/open-items`)).accounts
  assert.deepEqual([a.movedAway, a.dueCents, a.dueSince, a.notDueCents], [true, 20000, '2026-06-01', 40000])
  const [p] = (await read(x, `/properties/${from}/installment-plans`)).plans
  assert.deepEqual([p.movedAway, p.openCents, p.dueCents, p.settledCents, p.paidCents, p.unitId], [true, 60000, 20000, 0, 0, null])
  assert.deepEqual((await read(x, `/properties/${to}/installment-plans`)).plans, [], 'dort gibt es die Abrechnung nicht')
}))

test('Mit dem Recht auf Namen stehen Name und Bezeichnung dabei, Notizen nie', async () => {
  const { key: named } = await createKey(s, { name: 'Mit Namen', permissions: ['read', 'names'] })
  const plain = (await call(s, key, `/properties/${b.first.id}/open-items`)).text
  assert.doesNotMatch(plain, /Ausgezogen|Schlüssel|label/)
  const text = (await call(s, named, `/properties/${b.first.id}/open-items`)).text + (await call(s, named, `/properties/${b.first.id}/deposits`)).text
  assert.match(text, /Anton Ausgezogen/)
  assert.match(text, /Tür der Familie Ausgezogen/)
  assert.doesNotMatch(text, /Notiz zur Kaution|Überweisung/)
})

test('Fehlt ein Einzug, nennt die Antwort weder Mieter noch Wohnung', async () => {
  const own = await startServerIn(newDir(), { NKA_TEST_TODAY: LEDGER_TODAY })
  try {
    const c = await ledgerStock(own)
    const { key: k } = await createKey(own, { permissions: ['read', 'names'] })
    await inDatabase(own, (db) => db.update(tenancies).set({ start: '' }).where(eq(tenancies.id, c.late)))
    const res = await call(own, k, `/properties/${c.first.id}/open-items`)
    assert.equal(res.status, 409, res.text)
    assert.match(res.text, /fehlt der Einzug/)
    assert.doesNotMatch(res.text, /Rosa|Wohnung/)
  } finally {
    await own.stop()
  }
})

const post = <T>(x: Server, url: string, body: unknown) => x.api<T>(url, { method: 'POST', body: JSON.stringify(body) })
const read = async (x: Server, path: string) => {
  const res = await call(x, (await createKey(x, { name: path.slice(-40) })).key, path)
  assert.equal(res.status, 200, res.text)
  return res.body
}

// Wie #790 in api-offene-posten.test.ts: Eine nachgezahlte Vorauszahlung wird zum Guthaben, die Miete vom März fehlt dafür
test('Guthaben, das sich mit dem Rückstand ausgleicht: beide Beträge stehen ungekürzt da, der Ausgleich daneben', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const unit = await post<Unit>(x, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(x, '/api/tenancies', { unitId: unit.id, tenantName: 'Erika Muster', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: { '2025-01': 165000 }, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
  const rent = (date: string, designatedMonth: string) => post(x, '/api/payments', { tenancyId: t.id, date, amountCents: 85000, designatedMonth })
  for (let m = 1; m <= 11; m++) await rent(`2025-${String(m).padStart(2, '0')}-03`, `2025-${String(m).padStart(2, '0')}`)
  await post(x, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 200000, key: 'area' })
  await post(x, '/api/settlement/2025/close', { sentAt: '2026-02-20' })
  for (const [date, month] of [['2026-01-03', '2026-01'], ['2026-02-03', '2026-02'], ['2026-03-03', '2025-12'], ['2026-04-03', '2026-04'], ['2026-05-04', '2026-05']] as const) await rent(date, month)
  await post(x, '/api/payments', { tenancyId: t.id, date: '2026-02-25', amountCents: 35000, kind: 'settlement' })
  const [a] = (await read(x, `/properties/${property}/open-items`)).accounts
  const [c] = a.claims
  assert.deepEqual([c.tenantOwesCents, c.laterPrepaymentCents, c.tenantStillOwesCents, c.arrearsOffsetCents], [35000, 15000, -15000, 15000])
  assert.deepEqual([a.rent.arrearsCents, a.rent.arrearsOffsetCents, a.dueCents, a.creditCents], [85000, 15000, 85000, 15000])
}))

test('Umsatzsteuer: Miete, Forderung und Abrechnung stehen brutto da, die Steuer daneben', () => withEnv({ NKA_TEST_TODAY: '2026-02-20' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  await x.api('/api/settings', { method: 'PUT', body: JSON.stringify({ vatStatus: [{ from: '2025-01-01', status: 'regular' }] }) })
  const shop = await post<Unit>(x, '/api/units', { name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' })
  const t = await post<Tenancy>(x, '/api/tenancies', {
    unitId: shop.id, tenantName: 'Laden Muster', persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 100000 }],
    vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true,
  })
  for (let m = 1; m <= 12; m++) await post(x, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 142800, designatedMonth: `2025-${String(m).padStart(2, '0')}` })
  const year = await read(x, `/properties/${property}/tenancies/${t.id}/rent-account/2025`)
  const [first] = year.months
  assert.deepEqual([first.expectedCents, first.baseRentCents, first.prepaymentCents, first.expectedVatCents, first.status], [142800, 119000, 23800, 22800, 'paid'])
  assert.equal(year.tenantOwesAtYearEndCents, 0)
  const now = await read(x, `/properties/${property}/open-items`)
  assert.equal(now.dueCents, 285600, 'Januar und Februar brutto')
  await post(x, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 300000, key: 'area', inputVatCents: 0 })
  const st = (await read(x, `/properties/${property}/settlements/2025-01`)).statements[0]
  assert.deepEqual([st.costsCents, st.prepaymentCents, st.tenantOwesCents], [357000, 285600, 71400])
}))

test('Getrennte Heizkosten: eigene Forderung mit ihrer Heizperiode, derselbe Betrag wie in der Heizkostenabrechnung', async () => {
  const x = await startFixture('0.28.0+heizung', { NKA_TEST_TODAY: '2026-12-05' })
  try {
    const { key: k } = await createKey(x)
    let heating = 0
    let settlements = 0
    for (const p of (await call(x, k, '/properties')).body.properties) {
      const internal = await x.api<SettlementClaims>(`/api/settlement-claims?property=${p.id}`)
      const owed = new Map<string, number>()
      for (const year of [2023, 2024, 2025, 2026]) {
        const operating = (await call(x, k, `/properties/${p.id}/settlements/${year}-01`)).body
        if (operating.closed) for (const st of operating.statements) owed.set(`${st.tenancyId}|${operating.period.key}|null|null`, st.tenantOwesCents)
        for (const h of (await call(x, k, `/properties/${p.id}/heating-settlements/${year}-01`)).body.settlements) {
          if (h.closed) for (const st of h.statements) owed.set(`${st.tenancyId}|${year}-01|${h.heatingPeriod.key}|${h.heatingPlantId}`, st.tenantOwesCents)
        }
      }
      for (const t of (await call(x, k, `/properties/${p.id}/tenancies`)).body.tenancies) {
        const { claims } = (await call(x, k, `/properties/${p.id}/tenancies/${t.id}/rent-account/2025`)).body
        const own = internal.claims.filter((c) => c.tenancyId === t.id)
        assert.deepEqual(claims.map((c: any) => [c.tenantOwesCents, c.tenantStillOwesCents]), own.map((c) => [c.dueCents, c.openCents]))
        for (const c of claims) {
          assert.equal(c.kind === 'heatingSettlement', c.heatingPeriodKey !== null)
          // Mit periodKey findet get_heating_settlements genau diese Abrechnung
          assert.equal(c.tenantOwesCents, owed.get(`${t.id}|${c.periodKey}|${c.heatingPeriodKey}|${c.heatingPlantId}`), `${c.kind} ${c.periodKey} ${c.heatingPeriodKey}`)
          if (c.tenantOwesCents === 0) continue
          if (c.kind === 'heatingSettlement') heating++; else settlements++
        }
      }
    }
    assert.ok(heating > 0 && settlements > 0, `${heating} und ${settlements}`)
  } finally {
    await x.stop()
  }
})

test('Ohne durchgehend eingetragene Kaltmiete nach dem Auszug kein Guthaben, sondern null', () => withEnv({ NKA_TEST_TODAY: '2026-06-15' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const unit = await post<Unit>(x, '/api/units', { name: 'EG', areaM2: 50, participates: true })
  const t = await post<Tenancy>(x, '/api/tenancies', { unitId: unit.id, tenantName: 'Ohne', persons: 1, start: '2025-01-01', end: '2025-12-31', prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-07', monthlyCents: 50000 }] })
  for (let m = 1; m <= 12; m++) await post(x, '/api/payments', { tenancyId: t.id, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 65000 })
  assert.deepEqual((await read(x, `/properties/${property}/open-items`)).accounts, [])
  const ledger = await x.api<{ creditOnly?: unknown[] }>(`/api/rentledger/2026?propertyId=${property}`)
  assert.equal(ledger.creditOnly, undefined)
}))

test('#1297: Kaltmiete für 2024 vergessen: der mögliche Mehrbetrag steht für sich, in keiner Summe', () => withEnv({ NKA_TEST_TODAY: '2027-02-20' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const tenant = async (name: string, end: string | null, unpaidFrom: number): Promise<string> => {
    const unit = await post<Unit>(x, '/api/units', { name, areaM2: 50, participates: true })
    const t = await post<Tenancy>(x, '/api/tenancies', { unitId: unit.id, tenantName: name, persons: 1, start: '2024-01-01', end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
    for (let k = 0; k < unpaidFrom; k++) await post(x, '/api/payments', { tenancyId: t.id, date: `${2024 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}-03`, amountCents: 60000 })
    return t.id
  }
  const olga = await tenant('Olga', null, 24)
  const gone = await tenant('Weg', '2026-06-30', 24)
  const ledger = await x.api<RentLedger>(`/api/rentledger/2027?propertyId=${property}`)
  assert.deepEqual([ledger.totals.openCents, ledger.rentGaps?.map((g) => [g.tenancyId, g.end, g.possiblyMoreCents])], [120000, [[olga, null, 720000], [gone, '2026-06-30', 360000]]])
  const open = await read(x, `/properties/${property}/open-items`)
  assert.deepEqual([open.dueCents, open.accounts.map((a: any) => [a.tenancyId, a.dueCents, a.creditCents, a.rent.arrearsCents, a.rent.possiblyMoreDueCents])], [120000, [[olga, 120000, 0, 120000, 720000], [gone, 0, 0, 0, 360000]]])
  assert.equal((await read(x, `/properties/${property}/tenancies/${olga}/rent-account/2025`)).possiblyMoreDueCents, 720000)
  // Die Erinnerung fordert nur den Rückstand; das Fenster bekommt die Lücke dazu
  const view = await x.api<RentStatementView>(`/api/rentledger/2026/statement/${olga}?propertyId=${property}`)
  assert.deepEqual([view.reminder.totalCents, view.reminder.rentGap], [120000, { from: '2024-01', to: '2024-12', possiblyMoreCents: 720000 }])
}))

// #1295: Beschreibung und Verhalten der Salden: `null` nur, wenn rechnerisch mehr gezahlt ist als eingetragen
test('Salden ohne eingetragene Kaltmiete: genau das Eingetragene gezahlt ist eine Zahl, mehr gezahlt ist null', () => withEnv({ NKA_TEST_TODAY: '2026-06-15' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const balances = async (name: string, paidCents: number): Promise<unknown[]> => {
    const unit = await post<Unit>(x, '/api/units', { name, areaM2: 50, participates: true })
    const t = await post<Tenancy>(x, '/api/tenancies', { unitId: unit.id, tenantName: name, persons: 1, start: '2025-01-01', end: null, prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [] })
    await post(x, '/api/payments', { tenancyId: t.id, date: '2025-01-03', amountCents: paidCents })
    const a = await read(x, `/properties/${property}/tenancies/${t.id}/rent-account/2025`)
    return [a.tenantOwesAtYearStartCents, a.tenantOwesAtYearEndCents]
  }
  assert.deepEqual(await balances('Genau', 180000), [0, 0])
  assert.deepEqual(await balances('Weniger', 150000), [0, 30000])
  assert.deepEqual(await balances('Mehr', 650000), [null, null])
  const { tenantOwesAtYearStartCents: start, tenantOwesAtYearEndCents: end } = getRentAccount.output.shape
  for (const s of [start, end]) {
    const text = JSON.stringify(z.toJSONSchema(s))
    for (const part of ['keine Kaltmiete (auch nicht 0 €)', 'mehr gezahlt', 'nicht mehr gezahlt, zählt nur das Eingetragene']) assert.ok(text.includes(part), part)
  }
}))

test('Überzahlte Miete: auch wer im Vorjahr auszog, steht mit seinem Guthaben da', () => withEnv({ NKA_TEST_TODAY: '2026-06-15' }, async (x) => {
  const property = (await x.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('ohne Objekt')
  const tenant = async (name: string, end: string): Promise<string> => {
    const unit = await post<Unit>(x, '/api/units', { name, areaM2: 50, participates: true })
    return (await post<Tenancy>(x, '/api/tenancies', { unitId: unit.id, tenantName: name, persons: 1, start: '2025-01-01', end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 59000 }] })).id
  }
  const over = await tenant('Zuviel', '2025-04-30')
  const even = await tenant('Genau', '2025-04-30')
  const back = await tenant('Zurück', '2025-04-30')
  for (const id of [over, even, back]) for (const m of ['01', '02', '03', '04']) await post(x, '/api/payments', { tenancyId: id, date: `2025-${m}-03`, amountCents: 59000 })
  await post(x, '/api/payments', { tenancyId: over, date: '2025-05-02', amountCents: 59000 })
  // Erst im laufenden Jahr zurückgezahlt: Dann ist nichts mehr offen
  await post(x, '/api/payments', { tenancyId: back, date: '2025-05-02', amountCents: 59000 })
  await post(x, '/api/payments', { tenancyId: back, date: '2026-02-02', amountCents: -59000 })
  const open = await read(x, `/properties/${property}/open-items`)
  assert.deepEqual(open.accounts.map((a: any) => [a.tenancyId, a.rent.overpaidCents, a.creditCents, a.dueCents]), [[over, 59000, 59000, 0]])
  // Das Kautionsfenster nennt dasselbe Guthaben; ohne Guthaben fehlt das Feld
  await post(x, '/api/deposit-entries', { tenancyId: over, date: '2025-01-02', kind: 'received', amountCents: 100000 })
  await post(x, '/api/deposit-entries', { tenancyId: even, date: '2025-01-02', kind: 'received', amountCents: 100000 })
  const statements = await x.api<{ tenancyId: string; rentCreditCents?: number }[]>(`/api/deposit-entries/statements?property=${property}`)
  assert.deepEqual([over, even].map((id) => statements.find((s) => s.tenancyId === id)?.rentCreditCents), [59000, undefined])
  assert.equal((await read(x, `/properties/${property}/tenancies/${over}/rent-account/2025`)).tenantOwesAtYearEndCents, -59000)
}))
