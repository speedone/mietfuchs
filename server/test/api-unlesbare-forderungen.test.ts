// Forderung, Rate und eigener Termin mit einem gespeicherten Tag, den es nicht gibt (#1395): Sie bleiben sichtbar, nennen den
// gespeicherten Wert, tragen keine erfundene Frist, und „Demnächst fällig“ weist auf sie hin. Im Kalender stehen sie nicht, denn
// dort braucht jeder Eintrag einen Tag. Berichtigt über das gewohnte Formular, sind sie wieder wie jeder andere Eintrag.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import type { CustomReminder, InstallmentOptions, InstallmentPlan, InstallmentPlanView, Payment, Property, RentLedger, StoredTenantClaim, TaxOverview, TaxReport, TenantClaims, UpcomingDeadline, UpcomingDeadlines } from '../../shared/types.ts'
import { databaseFile } from '../src/db/open.ts'
import { withEnv, type Server } from '../testing/api.ts'
import { call, createKey } from '../testing/apiV1.ts'
import { house, json, ok, post } from '../testing/dispatchHouse.ts'

const NOW = { NKA_TEST_TODAY: '2026-02-20' }
const BAD = '2026-13-01'
function sql(s: Server, text: string, ...values: string[]): void {
  const db = new DatabaseSync(databaseFile(s.dataDir))
  try { assert.ok(Number(db.prepare(text).run(...values).changes) > 0, text) } finally { db.close() }
}
const upcoming = async (s: Server): Promise<UpcomingDeadline[]> => (await s.api<UpcomingDeadlines>('/api/upcoming')).items
const unreadable = async (s: Server) => (await upcoming(s)).flatMap((i) => (i.kind === 'unreadableDay' ? [i] : []))
const calendar = async (s: Server): Promise<string> => {
  const res = await fetch(`${s.base}/api/calendar.ics?names=1`)
  assert.equal(res.status, 200)
  return (await res.text()).replaceAll('\r\n ', '')
}
const claimOf = (s: Server, tenancyId: string, over: object = {}) => post<StoredTenantClaim>(s, '/api/tenant-claims', { tenancyId, kind: 'damage', date: '2026-01-10', amountCents: 18_000, reason: 'Tür ersetzt', ...over })

test('Forderung mit unlesbarem Tag: sichtbar mit dem gespeicherten Wert, ohne Frist, mit ihren Zahlungen, und wieder da nach dem Berichtigen', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  const claim = await claimOf(s, a.id)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2026-02-01', amountCents: 5_000, kind: 'tenantClaim', designatedClaim: `forderung:${claim.id}` })
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  const view = await s.api<TenantClaims>('/api/tenant-claims')
  assert.deepEqual([view.claims, view.stale], [[], []])
  const c = view.unreadable?.[0] ?? assert.fail('Forderung fehlt')
  assert.deepEqual([c.claimId, c.date, c.dateUnreadable, c.label, c.amountCents, c.openCents, c.limitation], [claim.id, BAD, true, 'Schaden: Tür ersetzt', 18_000, 13_000, undefined])
  const [row] = await unreadable(s)
  assert.ok(row && row.about === 'claim')
  assert.deepEqual([row.stored, row.label, row.openCents, row.date], [BAD, 'Schaden: Tür ersetzt', 13_000, '2026-02-20'])
  assert.doesNotMatch(await calendar(s), /Tür ersetzt/)
  // Der Weg, den der Satz nennt: „✎ Bearbeiten“ und den Tag eintragen
  await ok(await json(s, 'PUT', `/api/tenant-claims/${claim.id}`, { tenancyId: a.id, kind: 'damage', date: '2026-01-10', amountCents: 18_000, reason: 'Tür ersetzt', damageId: null, taxable: true, note: null }))
  const fixed = await s.api<TenantClaims>('/api/tenant-claims')
  assert.deepEqual([fixed.claims.map((x) => [x.date, x.openCents]), fixed.unreadable], [[['2026-01-10', 13_000]], undefined])
  assert.deepEqual(await unreadable(s), [])
}))

test('beglichene Forderung mit unlesbarem Tag: in der Liste, aber kein Eintrag unter „Demnächst fällig“', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  const claim = await claimOf(s, a.id)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2026-02-01', amountCents: 18_000, kind: 'tenantClaim', designatedClaim: `forderung:${claim.id}` })
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  assert.equal((await s.api<TenantClaims>('/api/tenant-claims')).unreadable?.[0]?.openCents, 0)
  assert.deepEqual(await unreadable(s), [])
}))

test('Rate mit unlesbarem Tag: bleibt im Plan mit ihrem Betrag, ist nie überfällig, die übrigen Raten zählen wie zuvor', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  const claim = await claimOf(s, a.id)
  const rates = [{ dueOn: '2026-02-10', cents: 6_000 }, { dueOn: '2026-03-10', cents: 6_000 }, { dueOn: '2026-04-10', cents: 6_000 }]
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation: `forderung:${claim.id}`, agreedOn: '2026-01-15', rates })
  sql(s, "UPDATE installment_plan_rates SET due_on = ? WHERE due_on = '2026-03-10'", BAD)
  const v = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0] ?? assert.fail('Vereinbarung fehlt')
  assert.deepEqual(v.rates.map((r) => [r.dueOn, r.dueOnUnreadable, r.cents, r.state]), [['2026-02-10', undefined, 6_000, 'overdue'], [BAD, true, 6_000, 'open'], ['2026-04-10', undefined, 6_000, 'open']])
  assert.deepEqual([v.openCents, v.overdueCents], [18_000, 6_000])
  assert.equal((await s.api<TenantClaims>('/api/tenant-claims')).claims[0]?.installmentOverdueCents, 6_000)
  const [row] = await unreadable(s)
  assert.ok(row && row.about === 'installment')
  assert.deepEqual([row.stored, row.rate, row.count, row.openCents, row.planId], [BAD, 1, 3, 6_000, plan.id])
  assert.deepEqual((await upcoming(s)).flatMap((i) => (i.kind === 'installment' ? [i.date] : [])), ['2026-02-10', '2026-04-10'])
  assert.match(await calendar(s), /Rate 3 von 3/)
  await ok(await json(s, 'PUT', `/api/installment-plans/${plan.id}`, { agreedOn: '2026-01-15', rates, acceleration: false, note: '' }))
  assert.deepEqual(await unreadable(s), [])
}))

test('Vereinbarung mit unlesbarem „Vereinbart am“ und Vereinbarung über eine Forderung mit unlesbarem Tag bleiben mit ihren Raten da', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  const claim = await claimOf(s, a.id)
  await post(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation: `forderung:${claim.id}`, agreedOn: '2026-01-15', rates: [{ dueOn: '2026-03-10', cents: 18_000 }] })
  sql(s, 'UPDATE installment_plans SET agreed_on = ?', BAD)
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  const v = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0] ?? assert.fail('Vereinbarung fehlt')
  assert.deepEqual([v.agreedOn, v.agreedOnUnreadable, v.label, v.openCents, v.rates.map((r) => r.state)], [BAD, true, 'Schaden: Tür ersetzt', 18_000, ['open']])
  assert.deepEqual((await upcoming(s)).flatMap((i) => (i.kind === 'installment' ? [i.date] : [])), ['2026-03-10'])
}))

test('eigener Termin mit unlesbarem Tag: Hinweis statt Datum, „Erledigt“ mit Wiederholung sagt, was fehlt; ein überlaufender Tag steht im Kalender', () => withEnv(NOW, async (s) => {
  await house(s)
  const make = (title: string, repeatMonths: number | null) => post<CustomReminder>(s, '/api/custom-reminders', { allProperties: false, title, dueOn: '2026-03-01', repeatMonths, note: null })
  const bad = await make('Dachrinne reinigen', 12)
  const rolls = await make('Heizöl bestellen', null)
  sql(s, 'UPDATE custom_reminders SET due_on = ? WHERE id = ?', BAD, bad.id)
  sql(s, "UPDATE custom_reminders SET due_on = '2026-02-30' WHERE id = ?", rolls.id)
  const [row] = await unreadable(s)
  assert.ok(row && row.about === 'custom')
  assert.deepEqual([row.stored, row.title, row.reminderId, row.allProperties], [BAD, 'Dachrinne reinigen', bad.id, false])
  assert.deepEqual((await upcoming(s)).flatMap((i) => (i.kind === 'custom' ? [[i.title, i.date]] : [])), [['Heizöl bestellen', '2026-03-02']])
  const ics = await calendar(s)
  assert.match(ics, /Heizöl bestellen/)
  assert.doesNotMatch(ics, /Dachrinne/)
  const done = await json(s, 'POST', `/api/custom-reminders/${bad.id}/done`, {})
  assert.equal(done.status, 400)
  assert.match(((await done.json()) as { error: string }).error, /„2026-13-01“.*Tragen Sie den Tag/)
  await ok(await json(s, 'PUT', `/api/custom-reminders/${bad.id}`, { title: 'Dachrinne reinigen', dueOn: '2026-03-05', repeatMonths: 12, note: null }))
  assert.deepEqual(await unreadable(s), [])
}))

test('Rate eines Mietrückstands mit unlesbarem Tag: im Mietkonto ungestundet, wie das Fenster es sagt; die Schnittstelle nennt keinen Tag', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  await claimOf(s, a.id)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-01-02', amountCents: 100, kind: 'rent' })
  const arrears = async () => { const l = await s.api<RentLedger>('/api/rentledger/2026'); return l.rows.find((r) => r.tenancyId === a.id)?.arrearsCents ?? 0 }
  const first = (await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${a.id}`)).months[0] ?? assert.fail('kein Rückstand')
  const full = await arrears()
  const part = first.cents - 1_000
  await post(s, '/api/installment-plans', { tenancyId: a.id, subject: 'arrears', months: [first], agreedOn: '2026-02-01', rates: [{ dueOn: '2026-03-10', cents: 1_000 }, { dueOn: '2026-04-10', cents: part }] })
  assert.equal(await arrears(), full - first.cents)
  sql(s, "UPDATE installment_plan_rates SET due_on = ? WHERE due_on = '2026-03-10'", BAD)
  sql(s, 'UPDATE tenant_claims SET date = ?', BAD)
  assert.equal(await arrears(), full - part)
  const [house1] = await s.api<Property[]>('/api/properties')
  const { key } = await createKey(s)
  const of = async (path: string) => { const res = await call(s, key, `/properties/${house1?.id}/${path}`); assert.equal(res.status, 200, res.text); return res }
  const plans = await of('installment-plans')
  assert.match(plans.text, /"dueOn":null/)
  assert.doesNotMatch(plans.text, /2026-13-01/)
  const open = await of('open-items')
  assert.match(open.text, /Schaden: Tür ersetzt/)
  assert.doesNotMatch(open.text, /2026-13-01/)
  const deadlines = await of('deadlines')
  assert.match(deadlines.text, /"unreadableDay"/)
  sql(s, 'UPDATE installment_plans SET agreed_on = ?', BAD)
  assert.equal(await arrears(), full)
  await of('installment-plans')
}))

// Durchsicht M1: Was wegen eines unlesbaren Tags nicht gestundet ist, steht schon im Rückstand und zählt nicht noch einmal
test('Mietrückstand in Raten: fällig und nicht fällig ergeben in der Schnittstelle zusammen immer denselben Betrag', () => withEnv(NOW, async (s) => {
  const { a, propertyId } = await house(s)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-01-02', amountCents: 100, kind: 'rent' })
  const first = (await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${a.id}`)).months[0] ?? assert.fail('kein Rückstand')
  await post(s, '/api/installment-plans', { tenancyId: a.id, subject: 'arrears', months: [first], agreedOn: '2026-01-15', rates: [{ dueOn: '2026-02-10', cents: 1_000 }, { dueOn: '2026-04-10', cents: first.cents - 1_000 }] })
  const { key } = await createKey(s)
  const total = async () => {
    const o = JSON.parse((await call(s, key, `/properties/${propertyId}/open-items`)).text) as { accounts: { tenancyId: string; dueCents: number; notDueCents: number }[] }
    const x = o.accounts.find((t) => t.tenancyId === a.id) ?? assert.fail('Mieter fehlt')
    return x.dueCents + x.notDueCents
  }
  const valid = await total()
  const cases = [["UPDATE installment_plans SET agreed_on = ? WHERE agreed_on = ?", '2026-01-15'], ['UPDATE installment_plan_rates SET due_on = ? WHERE due_on = ?', '2026-02-10'], ['UPDATE installment_plan_rates SET due_on = ? WHERE due_on = ?', '2026-04-10']] as const
  for (const [text, day] of cases) {
    sql(s, text, BAD, day)
    assert.equal(await total(), valid, `${text} ${day}`)
    sql(s, text, day, BAD)
  }
}))

// Durchsicht M2: Ohne lesbaren Tag lässt sich nicht sagen, ob das Mietkonto die Monate schon enthält
test('Mietrückstand aus einem anderen Programm mit unlesbarem Tag: sichtbar, zählt nirgends mit, nimmt nichts an, die Zahlungen darauf bleiben', () => withEnv(NOW, async (s) => {
  const { a, propertyId } = await house(s)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-01-02', amountCents: 100, kind: 'rent' })
  await ok(await json(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, rentElsewhereFrom: '2026-01', confirmRentElsewhere: true }))
  const claim = await claimOf(s, a.id, { kind: 'arrears', date: '2026-01-31', amountCents: 50_000, reason: 'Stand' })
  const designatedClaim = `forderung:${claim.id}`
  const paid = await post<{ id: string }>(s, '/api/payments', { tenancyId: a.id, date: '2026-02-01', amountCents: 5_000, kind: 'tenantClaim', designatedClaim })
  const { key } = await createKey(s)
  const open = async () => JSON.parse((await call(s, key, `/properties/${propertyId}/open-items`)).text) as { accounts: { dueCents: number; notDueCents: number }[] }
  const sum = async () => (await open()).accounts.reduce((n, x) => n + (x.dueCents ?? 0) + x.notDueCents, 0)
  const before = await sum()
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  assert.equal(await sum(), before - 45_000)
  const view = await s.api<TenantClaims>('/api/tenant-claims')
  const c = view.unreadable?.[0] ?? assert.fail('Forderung fehlt')
  assert.deepEqual([c.uncounted, c.payable, c.openCents, c.amountCents, c.paidCents, c.payments.length, view.stale], [true, undefined, 0, 50_000, 5_000, 1, []])
  const [row] = await unreadable(s)
  assert.ok(row && row.about === 'claim')
  assert.deepEqual([row.openCents, row.uncounted], [45_000, true])
  const refused = await json(s, 'POST', '/api/payments', { tenancyId: a.id, date: '2026-02-05', amountCents: 1_000, kind: 'tenantClaim', designatedClaim })
  assert.equal(refused.status, 400)
  assert.match(((await refused.json()) as { error: string }).error, /„2026-13-01“.*doppelt/)
  // Anderes bleibt möglich, solange der Tag nicht stimmt; berichtigt zählt sie wieder samt Zahlung
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-12-05', amountCents: 200, kind: 'rent' })
  await ok(await json(s, 'PUT', `/api/tenant-claims/${claim.id}`, { tenancyId: a.id, kind: 'arrears', date: '2026-01-31', amountCents: 50_000, reason: 'Stand', damageId: null, taxable: true, note: null }))
  const fixed = await s.api<TenantClaims>('/api/tenant-claims')
  assert.deepEqual([fixed.claims[0]?.openCents, fixed.claims[0]?.payable, fixed.claims[0]?.payments[0]?.paymentId], [45_000, true, paid.id])
}))

// Durchsicht, Soll a
test('Forderung mit unlesbarem Tag in Raten: fällig ist nur die überfällige Rate, die Vereinbarung steht dabei', () => withEnv(NOW, async (s) => {
  const { a, propertyId } = await house(s)
  const claim = await claimOf(s, a.id)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation: `forderung:${claim.id}`, agreedOn: '2026-01-15', rates: [{ dueOn: '2026-02-10', cents: 6_000 }, { dueOn: '2026-04-10', cents: 12_000 }] })
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  const c = (await s.api<TenantClaims>('/api/tenant-claims')).unreadable?.[0]
  assert.deepEqual([c?.installmentPlanId, c?.installmentOverdueCents], [plan.id, 6_000])
  const { key } = await createKey(s)
  const o = JSON.parse((await call(s, key, `/properties/${propertyId}/open-items`)).text) as { accounts: { claims: { installmentPlanId: string | null; dueCents: number }[] }[] }
  assert.deepEqual(o.accounts.flatMap((x) => x.claims.map((k) => [k.installmentPlanId, k.dueCents])), [[plan.id, 6_000]])
}))

test('nicht steuerbare Forderung mit unlesbarem Tag bleibt für die Steuer nicht steuerbar, und die Steuerseite nennt den Betrag (#1397)', () => withEnv(NOW, async (s) => {
  const { a } = await house(s)
  const claim = await claimOf(s, a.id, { taxable: false })
  await post(s, '/api/payments', { tenancyId: a.id, date: '2026-02-01', amountCents: 10_000, kind: 'tenantClaim', designatedClaim: `forderung:${claim.id}` })
  const all = async () => [await s.api<TaxReport>('/api/taxreport/2026'), await s.api<TaxOverview>('/api/tax/overview?year=2026')] as const
  const valid = await all()
  assert.equal(valid[0].income.received?.claimsNotTaxedCents, 10_000)
  sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  const [report, overview] = await all()
  assert.deepEqual(overview, valid[1])
  const { claimsNotTaxedUndated, ...received } = report.income.received ?? assert.fail('keine Zahlungen')
  assert.deepEqual({ ...report, income: { ...report.income, received } }, valid[0])
  assert.deepEqual(claimsNotTaxedUndated, [{ tenantName: 'Adler', reason: 'Tür ersetzt', stored: BAD }])
}))

// Nachprüfung zu M2: ein Rückstand aus einem anderen Programm mit Zahlung, Tag unlesbar
async function undatedArrears(s: Server) {
  const { a, propertyId } = await house(s)
  await post(s, '/api/payments', { tenancyId: a.id, date: '2025-01-02', amountCents: 100, kind: 'rent' })
  await ok(await json(s, 'PUT', `/api/properties/${propertyId}`, { rentElsewhere: true, rentElsewhereFrom: '2026-01', confirmRentElsewhere: true }))
  // Den Monat wählt die Oberfläche; hier soll das Mietkonto das ganze Jahr 2025 führen
  sql(s, "UPDATE properties SET rent_elsewhere_from = '2026-01' WHERE id = ?", propertyId)
  const claim = await claimOf(s, a.id, { kind: 'arrears', date: '2026-01-31', amountCents: 50_000, reason: 'Stand' })
  const designation = `forderung:${claim.id}`
  const paid = await post<Payment>(s, '/api/payments', { tenancyId: a.id, date: '2026-02-01', amountCents: 5_000, kind: 'tenantClaim', designatedClaim: designation })
  const garble = () => sql(s, 'UPDATE tenant_claims SET date = ? WHERE id = ?', BAD, claim.id)
  return { a, propertyId, claim, designation, paid, garble }
}

test('Raten über einen Rückstand, der ohne lesbaren Tag nicht zählt: Stand nicht bestimmbar statt „bezahlt“, nichts zu prüfen, keine Termine', () => withEnv(NOW, async (s) => {
  const { a, propertyId, designation, garble } = await undatedArrears(s)
  await post(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation, agreedOn: '2026-02-02', rates: [{ dueOn: '2026-02-10', cents: 20_000 }, { dueOn: '2026-03-10', cents: 25_000 }] })
  garble()
  const v = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0] ?? assert.fail('Vereinbarung fehlt')
  assert.deepEqual([v.undetermined, v.capped, v.paidCents, v.openCents, v.overdueCents], [true, undefined, 0, 0, 0])
  assert.deepEqual(v.rates.map((r) => [r.state, r.paidCents, r.cents]), [['undetermined', 0, 20_000], ['undetermined', 0, 25_000]])
  assert.deepEqual((await upcoming(s)).filter((i) => i.kind === 'installment'), [])
  const { key } = await createKey(s)
  const res = await call(s, key, `/properties/${propertyId}/installment-plans`)
  assert.equal(res.status, 200, res.text)
  const [p] = (JSON.parse(res.text) as { plans: { needsReview: boolean; openCents: number; rates: { state: string; openCents: number }[] }[] }).plans
  assert.deepEqual([p?.needsReview, p?.openCents, p?.rates.map((r) => [r.state, r.openCents])], [false, 0, [['undetermined', 0], ['undetermined', 0]]])
}))

// #1400: Löst das Mietkonto den Rückstand ab, nennt es ihn selbst. Die Raten sind dann weder bezahlt noch offen. 500,00 €, 50,00 €
// vor der Vereinbarung gezahlt, 450,00 € in zwei Raten, darauf 30,00 €: Gezahlt sind 30,00 €, und keine Rate ist erledigt.
test('Raten über einen Rückstand, den das Mietkonto abgelöst hat: „abgelöst“ statt „bezahlt“, in Fenster und Schnittstelle gleich', () => withEnv(NOW, async (s) => {
  const { a, propertyId, claim, designation } = await undatedArrears(s)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: a.id, subject: 'claim', designation, agreedOn: '2026-02-02', rates: [{ dueOn: '2026-02-10', cents: 20_000 }, { dueOn: '2026-03-10', cents: 25_000 }] })
  const { key } = await createKey(s)
  const both = async () => {
    const v = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0] ?? assert.fail('Vereinbarung fehlt')
    const res = await call(s, key, `/properties/${propertyId}/installment-plans`)
    assert.equal(res.status, 200, res.text)
    const p = (JSON.parse(res.text) as { plans: { id: string; label: string; needsReview: boolean; settledCents: number; paidCents: number; openCents: number; dueCents: number; rates: { state: string; settledCents: number; openCents: number }[] }[] }).plans[0] ?? assert.fail('Vereinbarung fehlt der Schnittstelle')
    assert.deepEqual([p.id, p.label, p.needsReview, p.settledCents, p.openCents, p.dueCents, p.rates.map((r) => r.state)], [plan.id, v.label, v.capped === true, v.paidCents, v.openCents, v.overdueCents, v.rates.map((r) => r.state)])
    return { v, p }
  }
  const before = await both()
  assert.deepEqual([before.v.superseded, before.v.openCents, before.v.rates.map((r) => r.state)], [undefined, 45_000, ['overdue', 'open']])
  for (const paid of [0, 3_000]) {
    if (paid > 0) sql(s, "UPDATE payments SET amount_cents = 3000, date = '2026-02-12' WHERE designated_claim = ?", designation)
    // Ein Bestand, der schon so ist (eingespieltes Backup): Der Rückstand stammt aus einem Monat, den das Mietkonto führt
    sql(s, "UPDATE tenant_claims SET date = '2025-05-31' WHERE id = ?", claim.id)
    const { v, p } = await both()
    assert.deepEqual([v.superseded, v.capped, v.label, v.paidCents, v.openCents, v.overdueCents], [true, undefined, 'Mietrückstand aus einem anderen Programm: Stand vom 31.05.2025', paid, 0, 0])
    assert.deepEqual(v.rates.map((r) => [r.state, r.paidCents, r.cents]), [['superseded', 0, 20_000], ['superseded', 0, 25_000]])
    assert.deepEqual(p.rates.map((r) => [r.settledCents, r.openCents]), [[0, 0], [0, 0]])
    assert.deepEqual((await upcoming(s)).filter((i) => i.kind === 'installment'), [])
  }
}))

test('wahrer Tag in einem Monat, den das Mietkonto führt: speichern geht, der Rückstand gilt als abgelöst, seine Zahlung bleibt', () => withEnv(NOW, async (s) => {
  const { a, claim, garble, paid } = await undatedArrears(s)
  const arrears = async () => (await s.api<RentLedger>('/api/rentledger/2025')).rows.find((r) => r.tenancyId === a.id)?.arrearsCents
  const before = await arrears()
  const body = { tenancyId: a.id, kind: 'arrears', date: '2025-05-31', amountCents: 50_000, reason: 'Stand', damageId: null, taxable: true, note: null }
  // Mit lesbarem Tag bleibt es beim Nein: Der Rest stünde sonst nirgends mehr
  await ok(await json(s, 'PUT', `/api/tenant-claims/${claim.id}`, body), 409)
  garble()
  await ok(await json(s, 'PUT', `/api/tenant-claims/${claim.id}`, body))
  const view = await s.api<TenantClaims>('/api/tenant-claims')
  assert.deepEqual([view.unreadable, view.stale, view.claims.map((c) => [c.date, c.superseded, c.openCents, c.payments.map((p) => p.paymentId)])], [undefined, [], [['2025-05-31', true, 0, [paid.id]]]])
  assert.equal(await arrears(), before)
}))

test('gebuchte Zahlung und Verrechnung auf einen Rückstand ohne lesbaren Tag: mehr wird abgelehnt wie eine neue, Notiz und weniger gehen', () => withEnv(NOW, async (s) => {
  const { a, designation, garble, paid } = await undatedArrears(s)
  await post(s, '/api/deposit-entries', { tenancyId: a.id, kind: 'received', date: '2025-01-02', amountCents: 20_000 })
  const entry = { tenancyId: a.id, kind: 'applied', purpose: 'rent', date: '2026-02-03', amountCents: 1_000, designatedClaim: designation }
  const offset = await post<{ id: string }>(s, '/api/deposit-entries', entry)
  garble()
  for (const [url, body] of [[`/api/payments/${paid.id}`, { ...paid, amountCents: 5_100 }], [`/api/deposit-entries/${offset.id}`, { ...entry, amountCents: 1_100 }]] as const) {
    const res = await json(s, 'PUT', url, body)
    assert.equal(res.status, 400, url)
    assert.match(((await res.json()) as { error: string }).error, /„2026-13-01“.*doppelt/)
  }
  await ok(await json(s, 'PUT', `/api/payments/${paid.id}`, { ...paid, note: 'x' }))
  await ok(await json(s, 'PUT', `/api/payments/${paid.id}`, { ...paid, amountCents: 4_900 }))
}))
