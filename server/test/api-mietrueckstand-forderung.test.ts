// Mietrückstand aus einem anderen Programm als vollwertige Forderung (#1119, Teil 2) über die echten Routen: zahlen, in Raten
// vereinbaren, mit der Kaution verrechnen, in der Steuer zählen, und das Zurücknehmen der Angabe am Objekt. Nur mit der
// Angabe „Die Mieten ziehe ich in einem anderen Programm ein“; ohne sie bleibt die Forderung wie bisher (api-forderungen).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { errorFrom, startServer, type Server } from '../testing/api.ts'
import type { DepositEntry, InstallmentOptions, InstallmentPlan, Payment, Property, RentLedger, StoredTenantClaim, TaxReport, TenantClaims, TenantClaimView, Unit } from '../../shared/types.ts'

const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const ok = async <T,>(s: Server, method: string, route: string, body?: unknown): Promise<T> => {
  const r = await send(s, method, route, body)
  assert.ok(r.ok, `${method} ${route}: ${r.status} ${await r.clone().text()}`)
  return (r.status === 204 ? undefined : await r.json()) as T
}
const refused = async (s: Server, method: string, route: string, body: unknown, status: number, text: RegExp): Promise<void> => {
  const r = await send(s, method, route, body)
  assert.equal(r.status, status, await r.clone().text())
  assert.match(await errorFrom(r), text)
}
const YEAR = new Date().getUTCFullYear() - 1
type Case = { s: Server; propertyId: string; unitId: string; tenancyId: string; claimId: string; designation: string; before: { ledger: RentLedger; tax: TaxReport } }
// Miete bis März (März nur 400 € von 1.000 €), danach anderes Programm, Rückstand von dort 900 € zum 30.09., Kaution 3.000 €.
async function withClaim(run: (c: Case) => Promise<void>, vat = false): Promise<void> {
  const s = await startServer()
  try {
    const [property] = await s.api<Property[]>('/api/properties')
    const propertyId = property?.id ?? assert.fail('kein Objekt')
    const unit = await ok<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 60, participates: true, ...(vat ? { usage: 'gewerbe' } : {}) })
    const t = await ok<{ id: string }>(s, 'POST', '/api/tenancies', {
      unitId: unit.id, tenantName: 'Mia Muster', persons: 1, start: `${YEAR}-01-01`, end: null,
      prepayments: [{ from: `${YEAR}-01`, monthlyCents: 20000 }], baseRents: [{ from: `${YEAR}-01`, monthlyCents: 80000 }], depositCents: 300000,
    })
    for (const [m, cents] of [[1, 100000], [2, 100000], [3, 40000]]) await ok(s, 'POST', '/api/payments', { tenancyId: t.id, date: `${YEAR}-0${m}-02`, amountCents: cents, kind: 'rent' })
    await ok(s, 'POST', '/api/deposit-entries', { tenancyId: t.id, date: `${YEAR}-01-05`, kind: 'received', amountCents: 300000 })
    const before = { ledger: await s.api<RentLedger>(`/api/rentledger/${YEAR}`), tax: await s.api<TaxReport>(`/api/taxreport/${YEAR}`) }
    await ok(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, confirmRentElsewhere: true })
    const claim = await ok<StoredTenantClaim>(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'arrears', date: `${YEAR}-09-30`, amountCents: 90000, reason: 'Miete August' })
    await run({ s, propertyId, unitId: unit.id, tenancyId: t.id, claimId: claim.id, designation: `forderung:${claim.id}`, before })
  } finally {
    s.stop()
  }
}
const viewOf = async ({ s, claimId }: Case): Promise<TenantClaimView> => (await s.api<TenantClaims>('/api/tenant-claims')).claims.find((c) => c.claimId === claimId) ?? assert.fail('Forderung fehlt')
const ledgerOf = ({ s }: Case) => s.api<RentLedger>(`/api/rentledger/${YEAR}`)
const taxOf = ({ s }: Case, year = YEAR) => s.api<TaxReport>(`/api/taxreport/${year}`)
const payOn = (c: Case, amountCents: number, date = `${YEAR}-10-10`) => ({ tenancyId: c.tenancyId, date, amountCents, kind: 'tenantClaim', designatedClaim: c.designation })
const apply = (c: Case, amountCents: number, claim: boolean, date = `${YEAR}-11-10`) => ({ tenancyId: c.tenancyId, date, kind: 'applied', purpose: 'rent', amountCents, ...(claim ? { designatedClaim: c.designation } : {}) })

test('Zahlen: mindert die Forderung, nicht den Rückstand im Mietkonto, und steht im Kontoauszug zur Wahl', () => withClaim(async (c) => {
  const before = await ledgerOf(c)
  assert.equal(before.totals.openCents, 60000)
  assert.equal((await viewOf(c)).payable, true)
  await ok(c.s, 'POST', '/api/payments', payOn(c, 40000))
  const v = await viewOf(c)
  assert.deepEqual([v.amountCents, v.paidCents, v.openCents], [90000, 40000, 50000])
  assert.deepEqual(await ledgerOf(c), before)
  const bank = await c.s.api<{ designation: string; openCents: number }[]>('/api/bank/tenant-claims')
  assert.deepEqual(bank.map((x) => [x.designation, x.openCents]), [[c.designation, 50000]])
  // Mit Zahlung bleibt die Art, und die Forderung lässt sich nicht löschen
  await refused(c.s, 'PUT', `/api/tenant-claims/${c.claimId}`, { kind: 'other' }, 409, /Zahlungen erfasst/)
  await refused(c.s, 'DELETE', `/api/tenant-claims/${c.claimId}`, undefined, 409, /Zahlungen erfasst/)
}))

test('Raten: der offene Rest lässt sich vereinbaren, eine Rate zahlt ihn ab', () => withClaim(async (c) => {
  await ok(c.s, 'POST', '/api/payments', payOn(c, 30000))
  const options = await c.s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${c.tenancyId}`)
  assert.deepEqual(options.claims.map((x) => [x.designation, x.openCents]), [[c.designation, 60000]])
  const plan = await ok<InstallmentPlan>(c.s, 'POST', '/api/installment-plans', {
    tenancyId: c.tenancyId, subject: 'claim', designation: c.designation, agreedOn: `${YEAR}-10-15`, rates: [{ dueOn: `${YEAR}-11-01`, cents: 30000 }, { dueOn: `${YEAR + 5}-01-01`, cents: 30000 }],
  })
  const v = await viewOf(c)
  assert.deepEqual([v.installmentPlanId, v.installmentOverdueCents, v.openCents], [plan.id, 30000, 60000])
  await refused(c.s, 'PUT', `/api/tenant-claims/${c.claimId}`, { kind: 'other' }, 409, /Ratenvereinbarung/)
}))

test('Kaution: die Verrechnung mindert die Forderung, legt keine Mietzahlung an; Ändern und Löschen lassen sie aufleben', () => withClaim(async (c) => {
  const before = await ledgerOf(c)
  const entry = await ok<DepositEntry>(c.s, 'POST', '/api/deposit-entries', apply(c, 70000, true))
  assert.equal(entry.designatedClaim, c.designation)
  const v = await viewOf(c)
  assert.deepEqual([v.openCents, v.payments[0]?.fromDeposit], [20000, true])
  assert.deepEqual(await ledgerOf(c), before, 'keine Mietzahlung')
  assert.equal((await c.s.api<Payment[]>('/api/payments')).find((p) => p.id === entry.paymentId)?.kind, 'tenantClaim')
  // Teilrumpf: Betrag ändern lässt die Forderung stehen
  const changed = await ok<DepositEntry>(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { amountCents: 50000 })
  assert.equal(changed.designatedClaim, c.designation)
  assert.equal((await viewOf(c)).openCents, 40000)
  assert.equal((await c.s.api<DepositEntry[]>('/api/deposit-entries')).find((e) => e.id === entry.id)?.designatedClaim, c.designation)
  // Ohne Forderung wird daraus eine Mietzahlung auf den März, und die Forderung lebt auf; dann ganz weg
  await ok(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { designatedClaim: null })
  assert.deepEqual([(await viewOf(c)).openCents, (await ledgerOf(c)).totals.openCents], [90000, 10000])
  await ok(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { designatedClaim: c.designation })
  assert.deepEqual([(await viewOf(c)).openCents, (await ledgerOf(c)).totals.openCents], [40000, 60000])
  assert.ok((await send(c.s, 'DELETE', `/api/deposit-entries/${entry.id}`)).ok)
  assert.equal((await viewOf(c)).openCents, 90000)
  assert.deepEqual(await ledgerOf(c), before)
}))

test('Kaution: Zweck und Forderung passen zusammen', () => withClaim(async (c) => {
  const damage = await ok<StoredTenantClaim>(c.s, 'POST', '/api/tenant-claims', { tenancyId: c.tenancyId, kind: 'damage', date: `${YEAR}-09-30`, amountCents: 5000, reason: 'Fleck' })
  await refused(c.s, 'POST', '/api/deposit-entries', { ...apply(c, 1000, false), designatedClaim: `forderung:${damage.id}` }, 400, /Mietrückstand/)
  await refused(c.s, 'POST', '/api/deposit-entries', { ...apply(c, 1000, true), purpose: 'other' }, 400, /Mietrückstand/)
}))

test('Kaution ohne gewählte Forderung: höchstens bis zum offenen Rückstand vor dem Monat, sonst 400', () => withClaim(async (c) => {
  await refused(c.s, 'POST', '/api/deposit-entries', apply(c, 60001, false), 400, /600,00 €.*Für Forderung/)
  const entry = await ok<DepositEntry>(c.s, 'POST', '/api/deposit-entries', apply(c, 60000, false))
  assert.equal((await ledgerOf(c)).totals.openCents, 0)
  await refused(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { amountCents: 60001 }, 400, /600,00 €/)
  await ok(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { note: 'Rest März', amountCents: 60000 })
  await refused(c.s, 'POST', '/api/deposit-entries', apply(c, 1, false), 400, /0,00 €/)
}))

test('Zurücknehmen der Angabe: 409 mit Zahlung, Verrechnung oder Raten, danach der Stand wie vor dem Setzen', () => withClaim(async (c) => {
  const off = { rentElsewhere: false, confirmRentElsewhere: true }
  const route = `/api/properties/${c.propertyId}`
  const payment = await ok<Payment>(c.s, 'POST', '/api/payments', payOn(c, 40000))
  // S5: Was gelöscht wird, gehört danach als Miete erfasst, sonst fehlt es in der Steuer
  await refused(c.s, 'PUT', route, off, 409, /Mia Muster.*„Zahlungseingänge“.*danach.*als Miete.*Steuer/)
  assert.ok((await send(c.s, 'DELETE', `/api/payments/${payment.id}`)).ok)
  const entry = await ok<DepositEntry>(c.s, 'POST', '/api/deposit-entries', apply(c, 20000, true))
  await refused(c.s, 'PUT', route, off, 409, /Kaution/)
  assert.ok((await send(c.s, 'DELETE', `/api/deposit-entries/${entry.id}`)).ok)
  const plan = await ok<InstallmentPlan>(c.s, 'POST', '/api/installment-plans', { tenancyId: c.tenancyId, subject: 'claim', designation: c.designation, agreedOn: `${YEAR}-10-15`, rates: [{ dueOn: `${YEAR}-11-01`, cents: 90000 }] })
  await refused(c.s, 'PUT', route, off, 409, /Ratenvereinbarung/)
  assert.ok((await send(c.s, 'DELETE', `/api/installment-plans/${plan.id}`)).ok)
  await ok(c.s, 'PUT', route, off)
  assert.deepEqual([await ledgerOf(c), await taxOf(c)], [c.before.ledger, c.before.tax], 'Mietkonto und Steuer wie vor dem Setzen')
  const v = await viewOf(c)
  assert.deepEqual([v.openCents, v.superseded, v.payable], [0, true, undefined])
  await refused(c.s, 'POST', '/api/payments', payOn(c, 100), 400, /erfassen Sie hier keine Zahlung/)
}))

test('Wohnung verschieben: mit Zahlung auf den Rückstand nicht in ein Objekt ohne die Angabe', () => withClaim(async (c) => {
  await ok(c.s, 'POST', '/api/payments', payOn(c, 40000))
  const other = await ok<Property>(c.s, 'POST', '/api/properties', { name: 'Haus 2', kind: 'mfh' })
  await refused(c.s, 'PUT', `/api/units/${c.unitId}?property=${c.propertyId}`, { propertyId: other.id, confirmRentElsewhere: true }, 409, /Mietrückstand aus einem anderen Programm/)
}))

test('Steuer: eigene Zeile im Jahr der Zahlung und der Verrechnung, in keiner anderen', () => withClaim(async (c) => {
  const [before, beforeNext] = [await taxOf(c), await taxOf(c, YEAR + 1)]
  await ok(c.s, 'POST', '/api/payments', payOn(c, 40000))
  await ok(c.s, 'POST', '/api/deposit-entries', apply(c, 20000, true, `${YEAR + 1}-01-20`))
  const [now, next] = [await taxOf(c), await taxOf(c, YEAR + 1)]
  assert.equal(now.income.received?.arrearsClaimCents, 40000)
  assert.equal(now.income.received?.claimCents, undefined)
  assert.equal(now.income.received?.totalCents, (before.income.received?.totalCents ?? 0) + 40000)
  assert.equal(next.income.received?.arrearsClaimCents, 20000)
  assert.equal(next.income.received?.totalCents, (beforeNext.income.received?.totalCents ?? 0) + 20000)
}))

test('Kaution nach dem Auszug ohne gewählte Forderung: 900 € Rückstand vor dem Monat, 1.500 € werden abgelehnt, 900 € tilgen ohne Guthaben', async () => {
  const s = await startServer()
  try {
    const propertyId = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
    const unit = await ok<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 60, participates: true })
    const t = await ok<{ id: string }>(s, 'POST', '/api/tenancies', {
      unitId: unit.id, tenantName: 'Mia Muster', persons: 1, start: `${YEAR}-01-01`, end: `${YEAR}-08-31`,
      prepayments: [{ from: `${YEAR}-01`, monthlyCents: 20000 }], baseRents: [{ from: `${YEAR}-01`, monthlyCents: 80000 }], depositCents: 300000,
    })
    for (const [m, cents] of [[1, 100000], [2, 100000], [3, 10000]]) await ok(s, 'POST', '/api/payments', { tenancyId: t.id, date: `${YEAR}-0${m}-02`, amountCents: cents, kind: 'rent' })
    await ok(s, 'POST', '/api/deposit-entries', { tenancyId: t.id, date: `${YEAR}-01-05`, kind: 'received', amountCents: 300000 })
    await ok(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, confirmRentElsewhere: true })
    const entry = { tenancyId: t.id, date: `${YEAR}-10-10`, kind: 'applied', purpose: 'rent', amountCents: 150000 }
    await refused(s, 'POST', '/api/deposit-entries', entry, 400, /900,00 €/)
    const saved = await ok<DepositEntry>(s, 'POST', '/api/deposit-entries', { ...entry, amountCents: 90000 })
    await refused(s, 'PUT', `/api/deposit-entries/${saved.id}`, { amountCents: 150000 }, 400, /900,00 €/)
    const row = (await s.api<RentLedger>(`/api/rentledger/${YEAR}`)).rows.find((r) => r.tenancyId === t.id) ?? assert.fail('Zeile fehlt')
    assert.deepEqual([row.arrearsCents, row.closingBalanceCents, row.rentElsewhere?.unclaimedCents ?? 0], [0, 0, 0])
  } finally {
    s.stop()
  }
})
