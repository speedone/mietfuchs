// Ein Mietrückstand aus einem anderen Programm mit Zahlung, Verrechnung oder Raten wird nicht nachträglich abgelöst (#1119,
// Durchsicht M1): Er zählte sonst nirgends mehr, und seine Buchungen stünden ohne ihn da. Je Schreibweg ein Test. Ein
// Rückstand vor dem Beginn des geführten Kontos bleibt gültig (S3).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { payments } from '../src/db/schema.ts'
import { errorFrom, inDatabase, restore, withEnv, type Server } from '../testing/api.ts'
import type { DepositEntry, MarkPaidPlan, Payment, Property, RentLedger, StoredTenantClaim, TenantClaims, TenantClaimView, Unit } from '../../shared/types.ts'

const send = (s: Server, method: string, route: string, body?: unknown) =>
  fetch(`${s.base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const ok = async <T,>(s: Server, method: string, route: string, body?: unknown): Promise<T> => {
  const r = await send(s, method, route, body)
  assert.ok(r.ok, `${method} ${route}: ${r.status} ${await r.clone().text()}`)
  return (r.status === 204 ? undefined : await r.json()) as T
}
// Der Satz nennt Mieter, Forderung und den Weg, auch für eine echte Miete.
const HELD = /Mia Muster \(900,00 €\): die Zahlung vom 10\.10\.2025.*danach.*Miete/s
const held = async (s: Server, method: string, route: string, body: unknown, text: RegExp = HELD): Promise<void> => {
  const r = await send(s, method, route, body)
  assert.equal(r.status, 409, await r.clone().text())
  assert.match(await errorFrom(r), text)
}
const IBAN = 'DE02120300000000202051'
const tenancyBody = (unitId: string, over: Record<string, unknown> = {}) => ({
  unitId, tenantName: 'Mia Muster', persons: 1, start: '2025-01-01', end: null, iban: IBAN,
  prepayments: [{ from: '2025-01', monthlyCents: 20000 }], baseRents: [{ from: '2025-01', monthlyCents: 80000 }], depositCents: 300000, ...over,
})
type Case = { s: Server; propertyId: string; unitId: string; tenancyId: string; claimId: string; designation: string; paymentId: string }
// Die Angabe vor dem ersten Mietverhältnis gesetzt (M = 12/2026), nichts geführt; Rückstand 900 € zum 30.09.2025, 600 € gezahlt.
const withHeld = (run: (c: Case) => Promise<void>): Promise<void> => withEnv({ NKA_TEST_TODAY: '2026-12-15' }, async (s) => {
  const propertyId = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  await ok(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, confirmRentElsewhere: true })
  assert.equal((await s.api<Property[]>('/api/properties'))[0]?.rentElsewhereFrom, '2026-12')
  const unit = await ok<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 60, participates: true })
  const t = await ok<{ id: string }>(s, 'POST', '/api/tenancies', tenancyBody(unit.id))
  const claim = await ok<StoredTenantClaim>(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'arrears', date: '2025-09-30', amountCents: 90000, reason: 'Miete August' })
  const designation = `forderung:${claim.id}`
  const paid = await ok<Payment>(s, 'POST', '/api/payments', { tenancyId: t.id, date: '2025-10-10', amountCents: 60000, kind: 'tenantClaim', designatedClaim: designation })
  await run({ s, propertyId, unitId: unit.id, tenancyId: t.id, claimId: claim.id, designation, paymentId: paid.id })
})
const viewOf = async (c: Case, propertyId = c.propertyId): Promise<TenantClaimView> =>
  (await c.s.api<TenantClaims>(`/api/tenant-claims?property=${propertyId}`)).claims.find((x) => x.claimId === c.claimId) ?? assert.fail('Forderung fehlt')
const stands = async (c: Case): Promise<void> => {
  const v = await viewOf(c)
  assert.deepEqual([v.paidCents, v.openCents, v.payable, v.superseded], [60000, 30000, true, undefined])
}
const rent = (c: Case, date: string, amountCents = 100000) => ({ tenancyId: c.tenancyId, date, amountCents, kind: 'rent' })
const secondHouse = async (s: Server) => {
  const other = await ok<Property>(s, 'POST', '/api/properties', { name: 'Haus 2', kind: 'mfh' })
  const unit = await ok<Unit>(s, 'POST', `/api/units?property=${other.id}`, { name: 'H2 EG', areaM2: 60, participates: true, propertyId: other.id })
  return { id: other.id, unitId: unit.id }
}

test('Zahlung anlegen: Miete vor dem Stand 409, danach geht sie, und der Rest bleibt offen und zahlbar', () => withHeld(async (c) => {
  await held(c.s, 'POST', '/api/payments', rent(c, '2025-07-02'))
  assert.equal((await c.s.api<Payment[]>('/api/payments')).length, 1, 'nichts gespeichert')
  await stands(c)
  // Beginnt das geführte Konto erst nach dem Stand, steht der Rückstand dort nicht und bleibt (S3)
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-11-02'))
  await stands(c)
  await ok(c.s, 'POST', '/api/payments', { ...rent(c, '2025-11-10', 30000), kind: 'tenantClaim', designatedClaim: c.designation })
  assert.equal((await viewOf(c)).openCents, 0)
}))

test('Der genannte Weg geht: Buchungen löschen, Miete erfassen, Gelöschtes als Miete neu', () => withHeld(async (c) => {
  await ok(c.s, 'DELETE', `/api/payments/${c.paymentId}`)
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-07-02'))
  assert.equal((await viewOf(c)).superseded, true)
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-10-10', 60000))
  await ok(c.s, 'DELETE', `/api/tenant-claims/${c.claimId}`)
}))

test('Zahlung ändern: Datum zurück 409', () => withHeld(async (c) => {
  const p = await ok<Payment>(c.s, 'POST', '/api/payments', rent(c, '2025-11-02'))
  await held(c.s, 'PUT', `/api/payments/${p.id}`, { date: '2025-07-02' })
  await stands(c)
  await ok(c.s, 'PUT', `/api/payments/${p.id}`, { note: 'November' })
}))

test('Kontoauszug: Mieten vom Juni buchen 409', () => withHeld(async (c) => {
  const file = fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'camt', 'kontoauszug-juni.xml'))
  const decisions = JSON.stringify([{ type: 'account', iban: 'DE89370400440532013000', accept: true }])
  const form = (token?: string) => {
    const fd = new FormData()
    fd.append('statement', new Blob([file]), 'juni.xml')
    fd.append('decisions', decisions)
    if (token) fd.append('token', token)
    return fd
  }
  const preview = await (await fetch(`${c.s.base}/api/bank/import/plan`, { method: 'POST', body: form() })).json() as { token: string }
  assert.equal((await fetch(`${c.s.base}/api/bank/import`, { method: 'POST', body: form(preview.token) })).status, 200)
  const [tx] = await c.s.api<{ id: string; openCents: number }[]>('/api/bank/transactions?state=open')
  assert.ok(tx)
  const links = [{ transactionId: tx.id, parts: [{ tenancyId: c.tenancyId, amountCents: tx.openCents, target: { type: 'newPayment', kind: 'rent' } }] }]
  const plan = await ok<{ token: string }>(c.s, 'POST', '/api/bank/links/plan', { decisions: links })
  await held(c.s, 'POST', '/api/bank/links', { decisions: links, token: plan.token })
  await stands(c)
}))

test('Monate als bezahlt erfassen: 409, wenn das Konto dann vor dem Stand beginnt', () => withHeld(async (c) => {
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-11-02'))
  const body = { tenancyIds: [c.tenancyId], through: '2025-10' }
  const plan = await ok<MarkPaidPlan>(c.s, 'POST', '/api/rentledger/2025/mark-paid/plan', body)
  assert.ok(plan.payments.length > 0)
  await held(c.s, 'POST', '/api/rentledger/2025/mark-paid', { ...body, token: plan.token })
  await stands(c)
}))

test('Mietverhältnis ändern: 409, wenn die Änderung den Rückstand ablöste', () => withHeld(async (c) => {
  // Erste Miete am Monatsende: Das Konto beginnt mit dem Folgemonat Oktober, der Stand liegt davor
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-09-29'))
  await stands(c)
  // Endet das Mietverhältnis im September, ist es die Miete dieses Monats
  await held(c.s, 'PUT', `/api/tenancies/${c.tenancyId}`, { end: '2025-09-30' })
  await held(c.s, 'POST', `/api/tenancies/${c.tenancyId}/change`, { end: '2025-09-30', newTenancy: null, readings: [] })
  await stands(c)
}))

test('Kaution: eine Verrechnung zu Miete umstellen löst nichts ab, der übrige Rückstand bleibt', () => withHeld(async (c) => {
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-11-02', 50000))
  await ok(c.s, 'POST', '/api/deposit-entries', { tenancyId: c.tenancyId, date: '2025-01-05', kind: 'received', amountCents: 300000 })
  const entry = await ok<DepositEntry>(c.s, 'POST', '/api/deposit-entries', { tenancyId: c.tenancyId, date: '2025-07-10', kind: 'applied', purpose: 'rent', amountCents: 10000, designatedClaim: c.designation })
  await ok(c.s, 'PUT', `/api/deposit-entries/${entry.id}`, { designatedClaim: null })
  await stands(c)
}))

test('Wohnung verschieben: 409 auch für die Forderung eines Mieters, der im Zielobjekt wohnt', () => withHeld(async (c) => {
  const other = await secondHouse(c.s)
  const otto = await ok<{ id: string }>(c.s, 'POST', `/api/tenancies?property=${other.id}`, tenancyBody(other.unitId, { tenantName: 'Otto', iban: null }))
  await ok(c.s, 'POST', `/api/payments?property=${other.id}`, { ...rent(c, '2025-03-02'), tenancyId: otto.id })
  await held(c.s, 'PUT', `/api/units/${other.unitId}?property=${other.id}`, { propertyId: c.propertyId })
  await stands(c)
}))

test('Mietverhältnis in eine Wohnung eines anderen Objekts: abgelehnt, die Forderung bleibt beim bisherigen (S1, #1290)', () => withHeld(async (c) => {
  const other = await secondHouse(c.s)
  const r = await send(c.s, 'PUT', `/api/tenancies/${c.tenancyId}`, { unitId: other.unitId })
  assert.equal(r.status, 400)
  assert.match((await r.json() as { error: string }).error, /Mia Muster.*sonstige Forderungen/)
  await stands(c)
}))

test('Wohnung verschieben: Die Rückfrage nennt auch, was sich bei den übrigen Mietern ändert', () => withHeld(async (c) => {
  await ok(c.s, 'DELETE', `/api/payments/${c.paymentId}`)
  const other = await secondHouse(c.s)
  const otto = await ok<{ id: string }>(c.s, 'POST', `/api/tenancies?property=${other.id}`, tenancyBody(other.unitId, { tenantName: 'Otto', iban: null }))
  await ok(c.s, 'POST', `/api/payments?property=${other.id}`, { ...rent(c, '2026-03-02'), tenancyId: otto.id })
  const r = await send(c.s, 'PUT', `/api/units/${other.unitId}?property=${other.id}`, { propertyId: c.propertyId })
  const body = await r.json() as { error: string; question?: string }
  assert.deepEqual([r.status, body.question], [409, 'rentElsewhere'])
  await ok(c.s, 'PUT', `/api/units/${other.unitId}?property=${other.id}`, { propertyId: c.propertyId, confirmRentElsewhere: true })
  const rows = (await c.s.api<RentLedger>(`/api/rentledger/2026?property=${c.propertyId}`)).rows
  const mia = rows.find((x) => x.tenancyId === c.tenancyId)?.arrearsCents ?? 0
  assert.equal(mia, 900000, 'März bis November stehen bei Mia offen')
  assert.match(body.error, /Mia Muster: 9\.000,00 € statt 0,00 €/)
}))

test('Backup mit schon abgelöstem Rückstand: Einspielen geht, und andere Buchungen bleiben möglich', () => withHeld(async (c) => {
  await inDatabase(c.s, (db) => db.insert(payments).values({ id: 'alt', tenancyId: c.tenancyId, date: '2025-07-02', amountCents: 100000, kind: 'rent' }))
  const zip = Buffer.from(await (await fetch(`${c.s.base}/api/backup`)).arrayBuffer())
  const r = await restore(c.s, zip)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal((await viewOf(c)).superseded, true)
  await ok(c.s, 'POST', '/api/payments', rent(c, '2025-08-02'))
}))

test('Ausgezogen vor Beginn des geführten Kontos (S3): Forderung anlegen und die Kaution damit verrechnen', () => withEnv({ NKA_TEST_TODAY: '2026-12-15' }, async (s) => {
  const propertyId = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  const [eg, og] = [await ok<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 60, participates: true }), await ok<Unit>(s, 'POST', '/api/units', { name: 'OG', areaM2: 60, participates: true })]
  const gone = await ok<{ id: string }>(s, 'POST', '/api/tenancies', tenancyBody(eg.id, { end: '2025-06-30' }))
  const stays = await ok<{ id: string }>(s, 'POST', '/api/tenancies', tenancyBody(og.id, { tenantName: 'Neu', iban: null }))
  await ok(s, 'POST', '/api/deposit-entries', { tenancyId: gone.id, date: '2025-01-05', kind: 'received', amountCents: 300000 })
  for (const m of ['09', '10', '11']) await ok(s, 'POST', '/api/payments', { tenancyId: stays.id, date: `2025-${m}-02`, amountCents: 100000, kind: 'rent' })
  await ok(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, confirmRentElsewhere: true })
  const offset = { tenancyId: gone.id, date: '2026-01-10', kind: 'applied', purpose: 'rent', amountCents: 200000 }
  assert.equal((await send(s, 'POST', '/api/deposit-entries', offset)).status, 400, 'ohne Forderung tilgt sie nichts')
  const claim = await ok<StoredTenantClaim>(s, 'POST', '/api/tenant-claims', { tenancyId: gone.id, kind: 'arrears', date: '2025-06-30', amountCents: 200000, reason: 'Mieten Mai, Juni' })
  await ok(s, 'POST', '/api/deposit-entries', { ...offset, designatedClaim: `forderung:${claim.id}` })
  const v = (await s.api<TenantClaims>('/api/tenant-claims')).claims.find((c) => c.claimId === claim.id)
  assert.deepEqual([v?.openCents, v?.superseded], [0, undefined])
  // Beim Mieter mit geführtem Konto bleibt es bei 409, und der Satz nennt die geführten Monate
  await held(s, 'POST', '/api/tenant-claims', { tenancyId: stays.id, kind: 'arrears', date: '2025-10-31', amountCents: 5000, reason: 'Rest' }, /Für September bis November 2025 führt Mietfuchs.*von vor September 2025 oder ab Dezember 2025/)
  await ok(s, 'POST', '/api/tenant-claims', { tenancyId: stays.id, kind: 'arrears', date: '2025-08-31', amountCents: 5000, reason: 'Rest' })
}))

test('Miete löschen: 409, wenn das Konto des Mieters dadurch früher beginnt und den Rückstand ablöste', () => withHeld(async (c) => {
  const upstairs = await ok<Unit>(c.s, 'POST', '/api/units', { name: 'OG', areaM2: 60, participates: true })
  const ben = await ok<{ id: string }>(c.s, 'POST', '/api/tenancies', tenancyBody(upstairs.id, { tenantName: 'Ben', iban: null }))
  // Mias Dauerauftrag vom 29.09. gilt für den Oktober; ohne ihn beginnt ihr Konto mit Bens erster Zahlung im September
  const late = await ok<Payment>(c.s, 'POST', '/api/payments', rent(c, '2025-09-29'))
  await ok(c.s, 'POST', '/api/payments', { ...rent(c, '2025-09-02'), tenancyId: ben.id })
  await stands(c)
  await held(c.s, 'DELETE', `/api/payments/${late.id}`, undefined)
  await stands(c)
}))

test('Angabe setzen: Die Rückfrage nennt einen Mietrückstand, der dadurch wieder offen ist', () => withEnv({ NKA_TEST_TODAY: '2026-12-15' }, async (s) => {
  const propertyId = (await s.api<Property[]>('/api/properties'))[0]?.id ?? assert.fail('kein Objekt')
  const unit = await ok<Unit>(s, 'POST', '/api/units', { name: 'EG', areaM2: 60, participates: true })
  const t = await ok<{ id: string }>(s, 'POST', '/api/tenancies', tenancyBody(unit.id))
  const claim = await ok<StoredTenantClaim>(s, 'POST', '/api/tenant-claims', { tenancyId: t.id, kind: 'arrears', date: '2025-06-30', amountCents: 90000, reason: 'Alt' })
  for (const date of ['2025-09-02', '2025-10-02', '2025-11-02', '2025-12-02']) await ok(s, 'POST', '/api/payments', { tenancyId: t.id, date, amountCents: 100000, kind: 'rent' })
  const open = async () => (await s.api<TenantClaims>(`/api/tenant-claims?property=${propertyId}`)).claims.find((x) => x.claimId === claim.id)?.openCents
  assert.equal(await open(), 0, 'abgelöst')
  await held(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true }, /Wieder offen ist dann als Forderung: Mia Muster: 900,00 € \(Stand 30\.06\.2025\)\. Haben Sie Zahlungen darauf als Miete erfasst, .*Forderung/s)
  await ok(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, confirmRentElsewhere: true })
  assert.equal(await open(), 90000)
}))
