// Ratenvereinbarung über die Routen (#988): anlegen, ändern, löschen; die Prüfungen vor dem Schreiben; Stand je Rate;
// Mietkonto (gestundeter Rückstand), offene Posten (überfällige Rate), Verlauf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { InstallmentOptions, InstallmentPlan, InstallmentPlanView, RentLedger, SettlementClaims, Tenancy, Unit } from '../../shared/types.ts'
import { errorFrom, withEnv, type Server } from '../testing/api.ts'
import { journalOf } from '../testing/revert.ts'

const send = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = <T>(s: Server, url: string, body: unknown) => s.api<T>(url, { method: 'POST', body: JSON.stringify(body) })

// 800 € Kaltmiete und 150 € Vorauszahlung ab Oktober 2025.
async function tenancyOf(s: Server): Promise<Tenancy> {
  const unit = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  return post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: 'Erika Mustermann', persons: 1, start: '2025-10-01', end: null,
    prepayments: [{ from: '2025-10', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-10', monthlyCents: 80000 }],
  })
}
const rent = (s: Server, tenancyId: string, date: string, amountCents: number) => post(s, '/api/payments', { tenancyId, date, amountCents, kind: 'rent' })
const arrearsOf = async (s: Server, tenancyId: string): Promise<number> =>
  (await s.api<RentLedger>('/api/rentledger/2026')).rows.find((r) => r.tenancyId === tenancyId)?.arrearsCents ?? assert.fail('keine Zeile')

test('Mietrückstand in Raten: angelegt, im Mietkonto gestundet, Stand je Rate, geändert, gelöscht', () => withEnv({ NKA_TEST_TODAY: '2026-02-20' }, async (s) => {
  const t = await tenancyOf(s)
  // Oktober gezahlt, November und Dezember offen, Januar und Februar gezahlt mit Monat.
  await rent(s, t.id, '2025-10-02', 95000)
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-01-03', amountCents: 95000, kind: 'rent', designatedMonth: '2026-01' })
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-02-03', amountCents: 95000, kind: 'rent', designatedMonth: '2026-02' })
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  assert.deepEqual(options.months, [{ month: '2025-11', cents: 95000 }, { month: '2025-12', cents: 95000 }])
  assert.deepEqual(options.settlements, [])
  assert.equal(await arrearsOf(s, t.id), 190000)

  const body = { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-02-20', months: options.months, rates: [{ dueOn: '2026-03-15', cents: 95000 }, { dueOn: '2026-04-15', cents: 95000 }] }
  const res = await send(s, 'POST', '/api/installment-plans', body)
  assert.equal(res.status, 201, await res.clone().text())
  const plan = await res.json() as InstallmentPlan
  assert.equal(plan.totalCents, 190000)
  assert.equal(plan.acceleration, false)

  // Gestundet: kein Rückstand mehr, und die Monate sind nicht mehr wählbar.
  assert.equal(await arrearsOf(s, t.id), 0)
  assert.deepEqual((await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).months, [])
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.equal(view.label, 'Mietrückstand 11/2025 bis 12/2025')
  assert.equal(view.tenantName, 'Erika Mustermann')
  assert.deepEqual(view.rates.map((r) => r.state), ['open', 'open'])
  assert.equal(view.overdueCents, 0)

  // Eine zweite Vereinbarung über denselben Monat: 409.
  assert.equal((await send(s, 'POST', '/api/installment-plans', body)).status, 409)

  // Ändern: andere Aufteilung, Verfallklausel; Betrag bleibt.
  const changed = await s.api<InstallmentPlan>(`/api/installment-plans/${plan.id}`, { method: 'PUT', body: JSON.stringify({ rates: [{ dueOn: '2026-03-15', cents: 63334 }, { dueOn: '2026-04-15', cents: 63333 }, { dueOn: '2026-05-15', cents: 63333 }], acceleration: true }) })
  assert.equal(changed.rates.length, 3)
  assert.equal(changed.acceleration, true)
  const other = await send(s, 'PUT', `/api/installment-plans/${plan.id}`, { rates: [{ dueOn: '2026-03-15', cents: 1000 }] })
  assert.equal(other.status, 400)
  assert.match(await errorFrom(other), /neue Vereinbarung/)

  const titles = (await journalOf(s)).map((e) => e.title)
  assert.ok(titles.some((x) => x.startsWith('Ratenvereinbarung angelegt')), titles.join(' | '))

  assert.equal((await send(s, 'DELETE', `/api/installment-plans/${plan.id}`)).status, 200)
  assert.equal((await send(s, 'DELETE', `/api/installment-plans/${plan.id}`)).status, 404)
  assert.equal(await arrearsOf(s, t.id), 190000)
}))

test('Mietrückstand in Raten: abgelehnt wird, was keine Vereinbarung ist', () => withEnv({ NKA_TEST_TODAY: '2026-02-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  const base = { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-02-20', months: [{ month: '2025-11', cents: 95000 }], rates: [{ dueOn: '2026-03-15', cents: 95000 }] }
  const refused = async (patch: Record<string, unknown>, status: number, text: RegExp) => {
    const res = await send(s, 'POST', '/api/installment-plans', { ...base, ...patch })
    assert.equal(res.status, status, JSON.stringify(patch))
    assert.match(await errorFrom(res), text, JSON.stringify(patch))
  }
  await refused({ subject: 'kaution' }, 400, /worüber/)
  await refused({ agreedOn: '2026-02-30' }, 400, /Tag der Vereinbarung/)
  await refused({ rates: [] }, 400, /mindestens eine Rate/)
  await refused({ rates: [{ dueOn: '2026-02-19', cents: 95000 }] }, 400, /vor dem Tag der Vereinbarung/)
  await refused({ rates: [{ dueOn: '2026-04-15', cents: 45000 }, { dueOn: '2026-03-15', cents: 50000 }] }, 400, /ordnen/)
  await refused({ rates: [{ dueOn: '2026-03-15', cents: 90000 }] }, 400, /gewählten Monate/)
  await refused({ months: [{ month: '2025-11', cents: 99000 }], rates: [{ dueOn: '2026-03-15', cents: 99000 }] }, 400, /offen/)
  await refused({ months: [{ month: '2025-09', cents: 1000 }], rates: [{ dueOn: '2026-03-15', cents: 1000 }] }, 400, /offen/)
  await refused({ rates: [{ dueOn: '2026-03-15', cents: 0 }] }, 400, /größer als 0/)
}))

test('Nachzahlung in Raten: angelegt, offene Posten tragen die Vereinbarung, nur Überfälliges ist anzumahnen', () => withEnv({ NKA_TEST_TODAY: '2026-04-20' }, async (s) => {
  const t = await tenancyOf(s)
  for (const m of ['10', '11', '12']) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2025-${m}` })
  for (const m of ['01', '02', '03', '04']) await post(s, '/api/payments', { tenancyId: t.id, date: `2026-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2026-${m}` })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 600000, key: 'area' })
  const closed = await send(s, 'POST', '/api/settlement/2025-01/close', { sentAt: '2026-02-01' })
  assert.equal(closed.status, 201, await closed.clone().text())
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  const [claim] = options.settlements
  assert.ok(claim, 'eine offene Nachzahlung')
  const third = Math.floor(claim.openCents / 3)
  const rates = [{ dueOn: '2026-03-01', cents: third }, { dueOn: '2026-04-01', cents: third }, { dueOn: '2026-05-01', cents: claim.openCents - 2 * third }]
  const tooMuch = await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-02-15', rates: [{ dueOn: '2026-03-01', cents: claim.openCents + 1 }] })
  assert.equal(tooMuch.status, 400)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-02-15', rates })
  // Die erste Rate kam am 02.03., die zweite nicht.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-02', amountCents: third, kind: 'settlement', designatedSettlement: claim.designation })
  const claims = await s.api<SettlementClaims>('/api/settlement-claims')
  const own = claims.claims.find((c) => c.designation === claim.designation)
  assert.ok(own)
  assert.equal(own.installmentPlanId, plan.id)
  assert.equal(own.installmentOverdueCents, third)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.deepEqual(view.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  assert.equal(view.label, `Nachzahlung aus der ${own.label}`)
  // Eine zweite Vereinbarung über dieselbe Nachzahlung: 409.
  assert.equal((await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-02-15', rates: [{ dueOn: '2026-03-01', cents: 100 }] })).status, 409)
}))
