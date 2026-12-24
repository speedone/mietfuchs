// Mietkonto und Kautionen über die Schnittstelle (#1244): dieselben Beträge wie die internen Routen, Fälligkeit und Vorzeichen,
// Objektgrenze. Den Vergleich mit dem Bericht „Offene Posten“ führt client/src/openItemsApi.server.test.ts.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import type { DepositEntry, InstallmentPlanView, Payment, RentLedger, RentStatementView, SettlementClaims, TenantClaims } from '../../shared/types.ts'
import { inDatabase, startServerIn, type Server } from '../testing/api.ts'
import { tenancies } from '../src/db/schema.ts'
import { call, createKey, newDir } from '../testing/apiV1.ts'
import { LEDGER_TODAY, ledgerStock } from '../testing/ledgerStock.ts'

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
const sum = (list: readonly { cents: number }[]): number => list.reduce((a, x) => a + x.cents, 0)

test('Offene Posten: Fälliges, Gestundetes, Zahlungsfrist und Guthaben stehen getrennt', async () => {
  const open = await accountsOf(b.first.id)
  assert.equal(open.asOf, LEDGER_TODAY)
  assert.equal(open.rentPaymentsRecorded, true)
  const late = await accountOf(b.late)
  // November: die überfällige Rate 400 € abzüglich 150 € Vorauszahlung, die nur noch über die Abrechnung läuft
  assert.deepEqual(late.rent.arrearsMonths, [{ month: '2025-11', dueOn: '2025-11-05', openCents: 25000 }, { month: '2025-12', dueOn: '2025-12-03', openCents: 65000 }, { month: '2026-02', dueOn: '2026-02-04', openCents: 95000 }])
  assert.equal(late.rent.arrearsCents, 185000)
  assert.equal(late.rent.arrearsSince, '2025-11-05')
  assert.equal(late.rent.deferredCents, 55000)
  assert.equal(late.dueCents, 185000, 'die Nachzahlung in der Zahlungsfrist ist kein Rückstand')
  assert.equal(late.notDueCents, 55000 + late.claims[0].openCents)
  assert.equal(late.claims[0].dueCents, 0)
  assert.equal(late.claims[0].dueOn, '2026-03-14')

  const even = await accountOf(b.even)
  assert.equal(even.rent.arrearsCents, 0)
  const credit = even.claims.find((c: { kind: string }) => c.kind === 'settlement')
  assert.equal(credit.openCents, -15000, 'ein Guthaben des Mieters ist negativ')
  assert.deepEqual([credit.dueCents, credit.dueOn], [0, null])
  assert.equal(even.creditCents, 15000)
  assert.equal(even.dueCents, 3000, 'vom Schlüssel nur die überfällige Rate, das Guthaben mindert nichts')
  assert.equal(even.notDueCents, 6000)

  const gone = await accountOf(b.gone)
  assert.equal(gone.end, '2026-01-31')
  assert.equal(gone.rent.overpaidCents, 5000)
  assert.equal(gone.dueCents, 15000)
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
  assert.equal((await rentAccount(b.away, 2026, b.second.id)).arrearsCents, null)
})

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
        assert.equal(api.closingBalanceCents, view.statement.account?.closingBalanceCents ?? null)
        assert.equal(api.openingBalanceCents, row?.openingBalanceCents ?? null)
        assert.equal(api.rentReceivedCents, row?.paidYearCents ?? null)
        for (const mo of view.statement.months) {
          const got = api.months.find((m: { month: string }) => m.month === mo.month)
          if (!got) { assert.equal(mo.sollCents + mo.paidCents, 0, mo.month); continue }
          compared++
          assert.deepEqual([got.expectedCents, got.paidCents, got.status, got.dueOn], [mo.sollCents, mo.paidCents, mo.status, mo.dueOn ?? null])
          assert.equal(got.baseRentCents + got.prepaymentCents + got.heatingPrepaymentCents + got.flatRateCents + got.parkingRentCents, got.expectedCents)
          assert.equal(sum(got.payments), got.paidCents + got.paidLaterCents)
        }
        assert.deepEqual(api.payments.map((p: Payment) => [p.id, p.amountCents]).sort(), payments.filter((p) => p.tenancyId === id && p.date.startsWith(String(year))).map((p) => [p.id, p.amountCents]).sort())
        const own = [...settlements.claims.filter((c) => c.tenancyId === id).map((c) => [c.dueCents, c.openCents]), ...claims.claims.filter((c) => c.tenancyId === id).map((c) => [c.amountCents, c.openCents])]
        assert.deepEqual(api.claims.map((c: { amountCents: number, openCents: number }) => [c.amountCents, c.openCents]), own)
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
    assert.deepEqual([p.totalCents, p.paidCents, p.openCents, p.overdueCents, p.accelerationSince], [v.totalCents, v.paidCents, v.openCents, v.overdueCents, v.lapsedOn ?? null])
    assert.deepEqual(p.rates.map((r: { state: string }) => r.state), v.rates.map((r) => r.state))
    assert.equal(p.rates.reduce((a: number, r: { openCents: number }) => a + r.openCents, 0), v.openCents)
  }
})

test('Kautionen: vereinbart, eingegangen, offen, abgerechnet', async () => {
  const { deposits } = await answer(`/properties/${b.first.id}/deposits`)
  const of = (id: string) => deposits.find((d: { tenancyId: string }) => d.tenancyId === id)
  const gone = of(b.gone)
  assert.deepEqual([gone.receivedCents, gone.interestCents, gone.appliedCents, gone.refundedCents, gone.balanceCents, gone.missingCents, gone.unsettledAfterMoveOut], [240000, 1500, 4000, 100000, 137500, 0, true])
  const stored = (await s.api<DepositEntry[]>(`/api/deposit-entries?property=${b.first.id}`)).filter((e) => e.tenancyId === b.gone)
  assert.deepEqual(gone.entries.map((e: DepositEntry) => [e.id, e.amountCents]).sort(), stored.map((e) => [e.id, e.amountCents]).sort())
  const even = of(b.even)
  assert.deepEqual([even.status, even.missingCents, even.overdueCents, even.unsettledAfterMoveOut], ['teilweise', 60000, 60000, false])
  // Ohne Buchung ist kein Betrag bekannt, die Raten stehen trotzdem offen
  const late = of(b.late)
  assert.deepEqual([late.agreedCents, late.fromEntries, late.balanceCents, late.missingCents, late.overdueCents], [240000, false, null, null, 240000])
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
