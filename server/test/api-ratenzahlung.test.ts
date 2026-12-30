// Ratenvereinbarung über die Routen (#988): anlegen, ändern, löschen; die Prüfungen vor dem Schreiben; Stand je Rate;
// Mietkonto (gestundeter Rückstand), offene Posten (überfällige Rate), Verlauf.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eq } from 'drizzle-orm'
import type { InstallmentOptions, InstallmentPlan, InstallmentPlanView, Property, RatePaymentProposal, RentLedger, RentStatement, SettlementClaims, Tenancy, TenantClaims, Unit, UpcomingDeadlines } from '../../shared/types.ts'
import { errorFrom, inDatabase, jsonOf, withEnv, type Server } from '../testing/api.ts'
import { installmentPlans } from '../src/db/schema.ts'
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

// #1094, Durchsicht M1: Der Vorschlag für „Zahlung erfassen“ kommt auf Anfrage vom Server (nicht in der Liste, Durchsicht
// Leistung), mit dem Tag des Browsers.
const proposalOf = async (s: Server, v: InstallmentPlanView, rate: number, today: string): Promise<RatePaymentProposal> => {
  const res = await send(s, 'GET', `/api/installment-plans/${v.id}/rates/${rate}/proposal?today=${today}`)
  assert.equal(res.status, 200, await res.clone().text())
  return jsonOf<RatePaymentProposal>(res)
}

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
  // #1599: Das Mietkonto des Folgejahrs nennt, was aus dem Vorjahr gestundet ist; im Jahr selbst steht es an den Monaten.
  const deferredEarlier = async (year: number) => (await s.api<RentLedger>(`/api/rentledger/${year}`)).rows.find((r) => r.tenancyId === t.id)?.deferredEarlierCents
  assert.equal(await deferredEarlier(2026), 190000)
  assert.equal(await deferredEarlier(2025), undefined)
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
  await refused({ agreedOn: '2026-02-30' }, 400, /Ratenvereinbarung: Der 30\.02\.2026 ist kein Datum/)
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
  // Die Rate vom 02.03. ist erst nach dem Anlegen eingetragen; ab dem gedruckten Tag gezahlt ist sie eine Rate, kein Anlass zur Prüfung.
  assert.equal(view.capped, undefined)
  // Eine zweite Vereinbarung über dieselbe Nachzahlung: 409.
  assert.equal((await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-02-15', rates: [{ dueOn: '2026-03-01', cents: 100 }] })).status, 409)
}))

// Durchsicht M2: Der Server setzt den Tag des Anlegens (`createdOn`), der Rumpf kann ihn nicht vorgeben. Um „angelegt am
// 20.12., angesehen am 20.01.“ zu prüfen, läuft der Server mit heute = 20.01. und der Tag des Anlegens wird danach in der
// Datei zurückgesetzt, so wie er am 20.12. geschrieben worden wäre (der Server liest den Bestand nach einer fremden
// Änderung neu).
const createdOnSet = (s: Server, id: string, day: string) => inDatabase(s, async (db) => { await db.update(installmentPlans).set({ createdOn: day }).where(eq(installmentPlans.id, id)) })

test('Mietrückstand in Raten: eine Zahlung vor dem Anlegen zählt nicht als Rate, auch wenn der gedruckte Tag früher liegt (Durchsicht M2)', () => withEnv({ NKA_TEST_TODAY: '2026-01-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  // November offen; am 10.12. zahlt der Mieter 500 € (ohne Bestimmung: die Vorauszahlungen von November und Dezember,
  // dann 200 € Kaltmiete des Novembers), am 20.12. werden die übrigen 600 € des Novembers vereinbart, gedruckt mit dem 05.12.
  await rent(s, t.id, '2025-12-10', 50000)
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  const november = options.months.find((m) => m.month === '2025-11')
  assert.deepEqual(november, { month: '2025-11', cents: 60000 })
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2025-12-05', createdOn: '2025-01-01', months: [november], rates: [{ dueOn: '2026-01-15', cents: 30000 }, { dueOn: '2026-02-15', cents: 30000 }] })
  assert.equal(plan.createdOn, '2026-01-20', 'den Tag des Anlegens setzt der Server')
  await createdOnSet(s, plan.id, '2025-12-20')
  // Am 05.01. zahlt der Mieter 950 € ohne Bestimmung: Sie tilgen die fälligen Vorauszahlungen und den Dezember, nicht den
  // gestundeten November; vom Januar bleiben 800 € offen.
  await rent(s, t.id, '2026-01-05', 95000)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.equal(view.createdOn, '2025-12-20')
  assert.equal(view.paidCents, 0, 'die 500 € vom 10.12. stecken schon im vereinbarten Betrag')
  assert.equal(view.openCents, 60000)
  assert.equal(view.overdueCents, 30000)
  assert.equal(view.capped, undefined)
  // Mietkonto und Zahlungserinnerung sagen dasselbe: November mit der überfälligen ersten Rate, dazu der Januar.
  const { statement, reminder } = await s.api<{ statement: RentStatement; reminder: { open: { month: string; openCents: number }[]; totalCents: number } }>(`/api/rentledger/2026/statement/${t.id}`)
  assert.equal(reminder.open.find((m) => m.month === '2025-11')?.openCents, view.overdueCents)
  assert.equal(reminder.open.find((m) => m.month === '2025-12')?.openCents, undefined)
  assert.equal(statement.openTotalCents, 30000 + 80000)
  // #1140: der Rest der Vereinbarung ist gestundet, nicht im Rückstand
  assert.equal(statement.account?.deferredCents, view.openCents - view.overdueCents)
  assert.equal(await arrearsOf(s, t.id), 30000 + 80000)
}))

test('Nachzahlung in Raten: eine Zahlung vor dem Anlegen zählt nicht als Rate, auch wenn der gedruckte Tag früher liegt (Durchsicht M2)', () => withEnv({ NKA_TEST_TODAY: '2026-05-10' }, async (s) => {
  const t = await tenancyOf(s)
  for (const m of ['10', '11', '12']) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2025-${m}` })
  for (const m of ['01', '02', '03', '04', '05']) await post(s, '/api/payments', { tenancyId: t.id, date: `2026-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2026-${m}` })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 600000, key: 'area' })
  assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', { sentAt: '2026-02-01' })).status, 201)
  const [claim] = (await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).settlements
  assert.ok(claim)
  // Am 05.03. zahlt der Mieter 100 €; am 01.04. wird der Rest vereinbart, gedruckt mit dem 01.03.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-05', amountCents: 10000, kind: 'settlement', designatedSettlement: claim.designation })
  const open = claim.openCents - 10000
  const half = Math.floor(open / 2)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-03-01', rates: [{ dueOn: '2026-05-01', cents: half }, { dueOn: '2026-06-01', cents: open - half }] })
  await createdOnSet(s, plan.id, '2026-04-01')
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.equal(view.paidCents, 0, 'die 100 € vom 05.03. stecken schon im vereinbarten Betrag')
  assert.equal(view.overdueCents, half)
  assert.equal(view.capped, undefined)
  const own = (await s.api<SettlementClaims>('/api/settlement-claims')).claims.find((c) => c.designation === claim.designation)
  assert.ok(own)
  assert.equal(own.openCents, open)
  assert.equal(own.installmentOverdueCents, view.overdueCents)
}))

test('Nachzahlung in Raten: nach dem Wiederöffnen der Abrechnung ist nichts offen und die Vereinbarung zu prüfen; neu abgeschlossen gilt sie wieder (Durchsicht S7)', () => withEnv({ NKA_TEST_TODAY: '2026-04-20' }, async (s) => {
  const t = await tenancyOf(s)
  for (const m of ['10', '11', '12']) await post(s, '/api/payments', { tenancyId: t.id, date: `2025-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2025-${m}` })
  for (const m of ['01', '02', '03', '04']) await post(s, '/api/payments', { tenancyId: t.id, date: `2026-${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: `2026-${m}` })
  const item = await post<{ id: string }>(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 600000, key: 'area' })
  assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', { sentAt: '2026-02-01' })).status, 201)
  const [claim] = (await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).settlements
  assert.ok(claim)
  await post(s, '/api/installment-plans', { tenancyId: t.id, subject: 'settlement', designation: claim.designation, agreedOn: '2026-02-15', acceleration: true, rates: [{ dueOn: '2026-03-01', cents: claim.openCents }] })
  const before = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0]
  assert.equal(before?.lapsedOn, '2026-03-01')
  const part = await post<{ id: string }>(s, '/api/payments', { tenancyId: t.id, date: '2026-03-05', amountCents: 10000, kind: 'settlement', designatedSettlement: claim.designation })

  assert.equal((await send(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  const reopened = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0]
  assert.ok(reopened)
  assert.equal(reopened.label, 'Nachzahlung aus einer Abrechnung, die nicht mehr abgeschlossen ist')
  assert.equal(reopened.openCents, 0)
  assert.equal(reopened.overdueCents, 0)
  assert.equal(reopened.lapsedOn, undefined)
  assert.equal(reopened.capped, true)
  // Durchsicht zu #1289: Was auf die Abrechnung gezahlt ist, bleibt gezahlt, auch solange sie zurückgenommen ist
  assert.equal(reopened.explainedCents, 10000)
  assert.equal((await send(s, 'DELETE', `/api/payments/${part.id}`)).status, 200)

  // Kleiner neu abgeschlossen: offen ist der kleinere Posten, die Vereinbarung bleibt zu prüfen.
  assert.equal((await send(s, 'PUT', `/api/costItems/${item.id}`, { amountCents: 300000 })).status, 200)
  assert.equal((await send(s, 'POST', '/api/settlement/2025-01/close', { sentAt: '2026-02-01' })).status, 201)
  const own = (await s.api<SettlementClaims>('/api/settlement-claims')).claims.find((c) => c.designation === claim.designation)
  assert.ok(own)
  assert.ok(own.openCents < claim.openCents && own.openCents > 0)
  const again = (await s.api<InstallmentPlanView[]>('/api/installment-plans'))[0]
  assert.ok(again)
  assert.equal(again.openCents, own.openCents)
  assert.equal(again.overdueCents, own.openCents)
  assert.equal(again.capped, true)
  assert.equal(own.installmentOverdueCents, own.openCents)
}))

test('Mietrückstand in Raten: eine Zahlung vom Tag des Anlegens steckt im vereinbarten Betrag; Fenster und Mietkonto sagen dasselbe (Gegenprüfung)', () => withEnv({ NKA_TEST_TODAY: '2026-01-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  // Am 20.12. werden 300 € erfasst (Vorauszahlung November und Dezember, 100 € Kaltmiete November); offen bleiben vom
  // November 650 €. Am selben Tag wird die Vereinbarung darüber angelegt.
  await rent(s, t.id, '2025-12-20', 30000)
  const november = (await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).months.find((m) => m.month === '2025-11')
  assert.ok(november)
  const half = Math.floor(november.cents / 2)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2025-12-20', months: [november], rates: [{ dueOn: '2026-01-15', cents: half }, { dueOn: '2026-02-15', cents: november.cents - half }] })
  await createdOnSet(s, plan.id, '2025-12-20')
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.equal(view.paidCents, 0)
  assert.equal(view.overdueCents, half)
  const { reminder } = await s.api<{ reminder: { open: { month: string; openCents: number }[] } }>(`/api/rentledger/2026/statement/${t.id}`)
  assert.equal(reminder.open.find((m) => m.month === '2025-11')?.openCents, view.overdueCents)
}))

// #1094, Durchsicht M1: „Zahlung erfassen“ belegt die Zahlung mit dem ältesten Monat der Vereinbarung vor, auf dem noch
// etwas offen ist (`openMonths` der Ansicht), höchstens mit dessen offenem Teil. Hier die Zahlungen, die das Formular
// (client/src/installmentPayment.ts) daraus macht; sie müssen die Rate decken und auf den Monaten der Vereinbarung liegen.
const threeRates = (tenancyId: string) => ({
  tenancyId, subject: 'arrears', agreedOn: '2026-02-20', months: [{ month: '2025-11', cents: 95000 }, { month: '2025-12', cents: 95000 }],
  rates: [{ dueOn: '2026-03-01', cents: 63334 }, { dueOn: '2026-03-15', cents: 63333 }, { dueOn: '2026-04-15', cents: 63333 }],
})

test('#1094: die vorbelegte Zahlung trifft den Monat, der noch offen ist, auch wenn ein späterer schon direkt bezahlt ist (Durchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  for (const m of ['2026-01', '2026-02', '2026-03']) await post(s, '/api/payments', { tenancyId: t.id, date: `${m}-03`, amountCents: 95000, kind: 'rent', designatedMonth: m })
  const created = await send(s, 'POST', '/api/installment-plans', threeRates(t.id))
  assert.equal(created.status, 201, await created.clone().text())
  // Dezember direkt bezahlt (mit Monat): Auf die Vereinbarung sind 950 € gezahlt, offen ist nur noch der November.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-05', amountCents: 95000, kind: 'rent', designatedMonth: '2025-12' })
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.deepEqual(view.openMonths, [{ month: '2025-11', cents: 95000 }, { month: '2025-12', cents: 0 }])
  assert.deepEqual(view.rates.map((r) => [r.paidCents, r.state]), [[63334, 'paid'], [31666, 'overdue'], [0, 'open']])
  assert.deepEqual((await proposalOf(s, view, 1, '2026-03-20')).payments, [{ designatedMonth: '2025-11', cents: 31667 }])
  // Was das Formular für die zweite Rate vorbelegt: November (nicht Dezember, dort ist nichts offen), 316,67 €.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-20', amountCents: 31667, kind: 'rent', designatedMonth: '2025-11' })
  const [after] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(after)
  assert.deepEqual(after.rates.map((r) => r.state), ['paid', 'paid', 'open'])
  assert.equal(after.overdueCents, 0)
  // Das Geld liegt auf dem November der Vereinbarung (das Mietkonto 2025 zählt nur Zahlungen bis zum 31.12.)
  assert.deepEqual(after.openMonths, [{ month: '2025-11', cents: 63333 }, { month: '2025-12', cents: 0 }])
}))

test('#1094: liegt der offene Teil einer Rate auf zwei Monaten, deckt die erste vorbelegte Zahlung den älteren, die zweite den Rest (Durchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  for (const m of ['2026-01', '2026-02', '2026-03']) await post(s, '/api/payments', { tenancyId: t.id, date: `${m}-03`, amountCents: 95000, kind: 'rent', designatedMonth: m })
  assert.equal((await send(s, 'POST', '/api/installment-plans', threeRates(t.id))).status, 201)
  // Erste Rate: November, 633,34 €.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-20', amountCents: 63334, kind: 'rent', designatedMonth: '2025-11' })
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.deepEqual(view.openMonths, [{ month: '2025-11', cents: 31666 }, { month: '2025-12', cents: 95000 }])
  assert.deepEqual(view.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  assert.deepEqual((await proposalOf(s, view, 1, '2026-03-20')).payments, [{ designatedMonth: '2025-11', cents: 31666 }, { designatedMonth: '2025-12', cents: 31667 }])
  // Zweite Rate (633,33 €) liegt auf November (316,66 €) und Dezember (316,67 €): erst der November ...
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-20', amountCents: 31666, kind: 'rent', designatedMonth: '2025-11' })
  const [part] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(part)
  assert.deepEqual(part.rates.map((r) => [r.paidCents, r.state]), [[63334, 'paid'], [31666, 'overdue'], [0, 'open']])
  // ... dann der Rest mit Dezember.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-20', amountCents: 31667, kind: 'rent', designatedMonth: '2025-12' })
  const [done] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(done)
  assert.deepEqual(done.rates.map((r) => r.state), ['paid', 'paid', 'open'])
  assert.deepEqual(done.openMonths, [{ month: '2025-11', cents: 0 }, { month: '2025-12', cents: 63333 }])
}))

// #1094, Durchsicht M1 (zweite Prüfung): Der Vorschlag kommt vom Server (`rateProposals` der Ansicht), nachgerechnet mit
// derselben Tilgung: angenommen nur, wenn das Gezahlte der Vereinbarung um genau die Summe steigt. Gebucht werden hier
// genau die vorgeschlagenen Zahlungen, mit dem Tag von heute.
async function bookProposal(s: Server, tenancyId: string, today: string, v: InstallmentPlanView, rate: number): Promise<void> {
  const proposal = await proposalOf(s, v, rate, today)
  assert.ok(proposal.payments.length > 0, 'Vorschlag leer')
  for (const p of proposal.payments) {
    await post(s, '/api/payments', { tenancyId, date: today, amountCents: p.cents, kind: 'rent', ...(p.designatedMonth ? { designatedMonth: p.designatedMonth } : {}) })
  }
}

test('#1094: Monat mit Vorauszahlung im Saldo einer versandten Abrechnung; kein Vorschlag, der die Abrechnung träfe (Durchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-15' }, async (s) => {
  const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', {
    unitId: eg.id, tenantName: 'Schulz', persons: 1, start: '2025-01-01', end: null,
    prepayments: [{ from: '2025-01', monthlyCents: 16000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 56000 }],
  })
  await post(s, '/api/costItems', { period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area' })
  for (const m of ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']) {
    await post(s, '/api/payments', { tenancyId: t.id, date: `${m}-03`, amountCents: 72000, kind: 'rent', designatedMonth: m })
  }
  const close = (body: unknown) => send(s, 'POST', '/api/settlement/2025/close', body)
  const asked = await close({ sentAt: '2026-02-01' })
  if (asked.status === 409) {
    const { prepaymentToken } = await jsonOf<{ prepaymentToken: string }>(asked)
    assert.equal((await close({ sentAt: '2026-02-01', prepaymentChoice: { token: prepaymentToken, choices: { [t.id]: 'paid' } } })).status, 201)
  } else assert.equal(asked.status, 201)
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  const total = options.months.reduce((a, m) => a + m.cents, 0)
  assert.ok(total > 0)
  assert.equal((await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-03-01', months: options.months, rates: [{ dueOn: '2026-03-10', cents: total }] })).status, 201)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  // Jede Mietzahlung, mit dem Juni oder ohne Monat, tilgte zuerst die Vorauszahlung im Saldo der Abrechnung (160 €) und
  // ließe die Rate überfällig. Ohne Bestimmung nur auf die Kaltmiete (die Oberfläche kann sie nicht setzen) gibt es
  // keinen sicheren Vorschlag: Die Rate ist von Hand zuzuordnen, statt still auf die Abrechnung zu buchen.
  assert.deepEqual((await proposalOf(s, view, 0, '2026-03-15')).payments, [])
}))

test('#1094: Rest über drei Monate, davor ein offener Monat außerhalb der Vereinbarung; jede Zahlung höchstens das Offene ihres Monats (Durchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const eg = await post<Unit>(s, '/api/units', { name: 'EG', areaM2: 80, participates: true })
  const t = await post<Tenancy>(s, '/api/tenancies', { unitId: eg.id, tenantName: 'A', persons: 1, start: '2025-10-01', end: null,
    prepayments: [{ from: '2025-10', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-10', monthlyCents: 80000 }] })
  for (const [m, c] of [['2025-10', 90000], ['2025-11', 90000], ['2025-12', 90000], ['2026-02', 95000], ['2026-03', 95000]] as const) {
    await post(s, '/api/payments', { tenancyId: t.id, date: `${m}-03`, amountCents: c, kind: 'rent', designatedMonth: m })
  }
  const months = [{ month: '2025-11', cents: 5000 }, { month: '2025-12', cents: 5000 }, { month: '2026-01', cents: 95000 }]
  assert.equal((await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'arrears', agreedOn: '2026-03-01', months, rates: [{ dueOn: '2026-03-10', cents: 52500 }, { dueOn: '2026-04-10', cents: 52500 }] })).status, 201)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  // Die künftige Rate: nichts vorzuschlagen
  assert.equal((await send(s, 'GET', `/api/installment-plans/${view.id}/rates/1/proposal?today=2026-03-20`)).status, 409)
  assert.deepEqual((await proposalOf(s, view, 0, '2026-03-20')).payments, [{ designatedMonth: '2025-11', cents: 5000 }, { designatedMonth: '2025-12', cents: 5000 }, { designatedMonth: '2026-01', cents: 42500 }])
  await bookProposal(s, t.id, '2026-03-20', view, 0)
  const [after] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(after)
  assert.deepEqual(after.rates.map((r) => r.state), ['paid', 'open'])
  // Alles Gezahlte ging auf die Vereinbarung, nichts auf den Oktober außerhalb
  assert.equal(after.paidCents - view.paidCents, 52500)
  assert.equal(after.overdueCents, 0)
}))

test('#1094: Vorschlag nur auf Anfrage; die Liste rechnet keinen, der Tag des Browsers gilt nur nahe am Tag des Servers (Durchsicht Leistung, Datum)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  for (const m of ['2026-01', '2026-02', '2026-03']) await post(s, '/api/payments', { tenancyId: t.id, date: `${m}-03`, amountCents: 95000, kind: 'rent', designatedMonth: m })
  assert.equal((await send(s, 'POST', '/api/installment-plans', threeRates(t.id))).status, 201)
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  assert.ok(view)
  assert.equal('rateProposals' in view, false)
  // Kurz nach Mitternacht beim Mieter (Browser schon am 21.) wie am 19.: beides gilt
  for (const day of ['2026-03-19', '2026-03-21']) assert.deepEqual((await proposalOf(s, view, 0, day)).payments, [{ designatedMonth: '2025-11', cents: 63334 }])
  for (const bad of ['2026-03-23', '20.03.2026', '']) assert.equal((await send(s, 'GET', `/api/installment-plans/${view.id}/rates/0/proposal?today=${bad}`)).status, 400, bad)
  assert.equal((await send(s, 'GET', `/api/installment-plans/${view.id}/rates/9/proposal?today=2026-03-20`)).status, 404)
  assert.equal((await send(s, 'GET', '/api/installment-plans/gibtsnicht/rates/0/proposal?today=2026-03-20')).status, 404)
}))

// #1094, Integrationsdurchsicht M1: Der Beginn der Erfassung hängt am ganzen Objekt (rentAllocation.ts, Zahlungen aller
// Mieter). Rechnete der Vorschlag nur mit dem einen Mietverhältnis, fielen ältere Monate der Vereinbarung heraus.
async function namedTenancy(s: Server, name: string): Promise<Tenancy> {
  const unit = await post<Unit>(s, '/api/units', { name, areaM2: 80, participates: true })
  return post<Tenancy>(s, '/api/tenancies', {
    unitId: unit.id, tenantName: name, persons: 1, start: '2025-06-01', end: null,
    prepayments: [{ from: '2025-06', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-06', monthlyCents: 80000 }],
  })
}
async function planAfterOtherTenant(s: Server, ownMonths: readonly string[]): Promise<InstallmentPlanView> {
  const a = await namedTenancy(s, 'A')
  const b = await namedTenancy(s, 'B')
  for (const m of ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']) await post(s, '/api/payments', { tenancyId: b.id, date: `${m}-02`, amountCents: 95000, kind: 'rent', designatedMonth: m })
  for (const m of ownMonths) await post(s, '/api/payments', { tenancyId: a.id, date: `${m}-03`, amountCents: 95000, kind: 'rent', designatedMonth: m })
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${a.id}`)
  const total = options.months.reduce((x, m) => x + m.cents, 0)
  const res = await send(s, 'POST', '/api/installment-plans', { tenancyId: a.id, subject: 'arrears', agreedOn: '2026-02-20', months: options.months, rates: [{ dueOn: '2026-03-15', cents: 200000 }, { dueOn: '2026-04-15', cents: total - 200000 }] })
  assert.equal(res.status, 201, await res.clone().text())
  const [view] = await s.api<InstallmentPlanView[]>('/api/installment-plans')
  return view ?? assert.fail('keine Vereinbarung')
}
test('#1094: Vorschlag rechnet mit dem ganzen Objekt; die Erfassung beginnt mit der Zahlung eines anderen Mieters (Integrationsdurchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const view = await planAfterOtherTenant(s, ['2025-12', '2026-02', '2026-03'])
  assert.deepEqual(view.openMonths, [{ month: '2025-10', cents: 95000 }, { month: '2025-11', cents: 95000 }, { month: '2026-01', cents: 95000 }])
  assert.deepEqual((await proposalOf(s, view, 0, '2026-03-20')).payments, [{ designatedMonth: '2025-10', cents: 95000 }, { designatedMonth: '2025-11', cents: 95000 }, { designatedMonth: '2026-01', cents: 10000 }])
}))
test('#1094: eigene Zahlungen erst nach den Monaten der Vereinbarung; die überfällige Rate bekommt trotzdem einen Vorschlag (Integrationsdurchsicht M1)', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const view = await planAfterOtherTenant(s, ['2026-03'])
  assert.equal(view.rates[0]?.state, 'overdue')
  const proposal = await proposalOf(s, view, 0, '2026-03-20')
  assert.equal(proposal.payments.reduce((x, p) => x + p.cents, 0), 200000)
  assert.equal(proposal.payments[0]?.designatedMonth, view.openMonths?.[0]?.month)
}))

// #1036: Die Raten stehen in „Demnächst fällig“ und in der Kalenderdatei, bezahlte nicht.
test('Raten in „Demnächst fällig“ und im Kalender', () => withEnv({ NKA_TEST_TODAY: '2026-03-20' }, async (s) => {
  const t = await tenancyOf(s)
  await rent(s, t.id, '2025-10-02', 95000)
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-01-03', amountCents: 95000, kind: 'rent', designatedMonth: '2026-01' })
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-02-03', amountCents: 95000, kind: 'rent', designatedMonth: '2026-02' })
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-03-03', amountCents: 95000, kind: 'rent', designatedMonth: '2026-03' })
  const none = await s.api<UpcomingDeadlines>('/api/upcoming')
  assert.equal(none.items.filter((i) => i.kind === 'installment').length, 0)
  const plan = await post<InstallmentPlan>(s, '/api/installment-plans', {
    tenancyId: t.id, subject: 'arrears', agreedOn: '2026-03-01', months: [{ month: '2025-11', cents: 95000 }],
    rates: [{ dueOn: '2026-03-15', cents: 45000 }, { dueOn: '2026-04-15', cents: 50000 }],
  })
  const items = (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'installment')
  assert.deepEqual(items.map((i) => [i.date, i.kind === 'installment' ? i.openCents : 0]), [['2026-03-15', 45000], ['2026-04-15', 50000]])
  assert.ok(items.every((i) => i.kind === 'installment' && i.planId === plan.id && i.unitName === 'EG'))
  const ics = await (await send(s, 'GET', '/api/calendar.ics')).text()
  assert.match(ics, /Rate 1 von 2 fällig\\, EG/)
  assert.doesNotMatch(ics, /Mustermann/)

  // Durchsicht S4: mit einem zweiten Objekt stehen die Raten nur unter ihrem Objekt, die UID trägt dessen Kennung.
  const [home] = await s.api<{ id: string }[]>('/api/properties')
  const other = await post<{ id: string }>(s, '/api/properties', { name: 'Gartenweg 3' })
  const of = async (id: string) => (await s.api<UpcomingDeadlines>(`/api/upcoming?property=${id}`)).items.filter((i) => i.kind === 'installment').length
  assert.equal(await of(home?.id ?? assert.fail('Objekt fehlt')), 2)
  assert.equal(await of(other.id), 0)
  const both = await (await send(s, 'GET', '/api/calendar.ics')).text()
  assert.match(both, new RegExp(`UID:${home.id}:installment:${plan.id}:0:2026-03-15@mietfuchs`))
  assert.equal(both.match(/:installment:/g)?.length, 2)
}))

// #1036: Raten über eine sonstige Forderung (Schaden, Schlüssel, Sonstiges, Kleinreparatur). Gezahlt wird mit der Art
// „Forderung“ auf die Forderung; offen und gezahlt kommen aus derselben Stelle wie die Karte im Mietkonto.
test('Forderung in Raten: angeboten, angelegt, Stand aus den Zahlungen auf die Forderung, Zahlungserinnerung nur über Überfälliges', () => withEnv({ NKA_TEST_TODAY: '2026-06-20' }, async (s) => {
  const t = await tenancyOf(s)
  const claim = await post<{ id: string }>(s, '/api/tenant-claims', { tenancyId: t.id, kind: 'damage', date: '2026-05-10', amountCents: 30000, reason: 'Brandfleck im Parkett' })
  const designation = `forderung:${claim.id}`
  const options = await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)
  assert.deepEqual(options.claims, [{ designation, label: 'Schaden: Brandfleck im Parkett vom 10.05.2026', openCents: 30000 }])

  // Mehr als offen: 400
  const tooMuch = await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'claim', designation, agreedOn: '2026-06-01', rates: [{ dueOn: '2026-06-15', cents: 40000 }] })
  assert.equal(tooMuch.status, 400)
  assert.match(await errorFrom(tooMuch), /offen/)
  // Ohne Forderung: 400
  const none = await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'claim', agreedOn: '2026-06-01', rates: [{ dueOn: '2026-06-15', cents: 100 }] })
  assert.equal(none.status, 400)

  const body = { tenancyId: t.id, subject: 'claim', designation, agreedOn: '2026-06-01', rates: [{ dueOn: '2026-06-15', cents: 10000 }, { dueOn: '2026-07-15', cents: 10000 }, { dueOn: '2026-08-15', cents: 10000 }] }
  const res = await send(s, 'POST', '/api/installment-plans', body)
  assert.equal(res.status, 201, await res.clone().text())
  const plan = await res.json() as InstallmentPlan
  assert.equal(plan.subject, 'claim')
  assert.equal(plan.designation, designation)
  assert.equal((await send(s, 'POST', '/api/installment-plans', body)).status, 409, 'eine Forderung höchstens in einer Vereinbarung')
  assert.deepEqual((await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).claims, [])
  // Durchsicht S4: Mit Vereinbarung lässt sich die Forderung weder löschen noch zum Mietrückstand machen
  const removed = await send(s, 'DELETE', `/api/tenant-claims/${claim.id}`)
  assert.equal(removed.status, 409)
  assert.match(await errorFrom(removed), /Ratenvereinbarung/)
  assert.equal((await send(s, 'PUT', `/api/tenant-claims/${claim.id}`, { kind: 'arrears' })).status, 409)
  assert.equal((await send(s, 'PUT', `/api/tenant-claims/${claim.id}`, { amountCents: 20000 })).status, 409, 'weniger sähe wie eine gezahlte Rate aus')
  assert.equal((await send(s, 'PUT', `/api/tenant-claims/${claim.id}`, { amountCents: 40000 })).status, 409, 'mehr stünde in keiner Rate')
  assert.equal((await send(s, 'PUT', `/api/tenant-claims/${claim.id}`, { note: 'Foto liegt bei' })).status, 200)

  const viewOf = async () => (await s.api<InstallmentPlanView[]>('/api/installment-plans')).find((v) => v.id === plan.id) ?? assert.fail('Vereinbarung fehlt')
  let view = await viewOf()
  assert.equal(view.label, 'Schaden: Brandfleck im Parkett vom 10.05.2026')
  assert.deepEqual(view.rates.map((r) => r.state), ['overdue', 'open', 'open'])
  assert.equal(view.overdueCents, 10000)
  let claims = (await s.api<TenantClaims>('/api/tenant-claims')).claims
  const marked = claims.find((c) => c.designation === designation) ?? assert.fail('Forderung fehlt')
  assert.equal(marked.installmentPlanId, plan.id)
  assert.equal(marked.installmentOverdueCents, 10000)

  // Zahlung auf die Forderung: die erste Rate ist bezahlt.
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-06-18', amountCents: 10000, kind: 'tenantClaim', designatedClaim: designation })
  view = await viewOf()
  assert.deepEqual(view.rates.map((r) => r.state), ['paid', 'open', 'open'])
  assert.equal(view.paidCents, 10000)
  assert.equal(view.capped, undefined)
  claims = (await s.api<TenantClaims>('/api/tenant-claims')).claims
  assert.equal(claims.find((c) => c.designation === designation)?.installmentOverdueCents, 0)
  const items = (await s.api<UpcomingDeadlines>('/api/upcoming')).items.filter((i) => i.kind === 'installment')
  assert.deepEqual(items.map((i) => i.date), ['2026-07-15', '2026-08-15'])

  // Eine Forderung mit Vereinbarung lässt sich nicht löschen, solange Zahlungen darauf stehen (wie bisher); die Vereinbarung
  // fällt mit dem Mietverhältnis, nicht mit der Forderung.
  assert.equal((await send(s, 'DELETE', `/api/installment-plans/${plan.id}`)).status, 200)
  claims = (await s.api<TenantClaims>('/api/tenant-claims')).claims
  assert.equal(claims.find((c) => c.designation === designation)?.installmentPlanId, undefined)
}))

test('Forderung in Raten: Beglichenes steht nicht zur Wahl', () => withEnv({ NKA_TEST_TODAY: '2026-06-20' }, async (s) => {
  const t = await tenancyOf(s)
  const paid = await post<{ id: string }>(s, '/api/tenant-claims', { tenancyId: t.id, kind: 'key', date: '2026-05-01', amountCents: 5000, reason: 'Schlüssel verloren' })
  await post(s, '/api/payments', { tenancyId: t.id, date: '2026-05-20', amountCents: 5000, kind: 'tenantClaim', designatedClaim: `forderung:${paid.id}` })
  assert.deepEqual((await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).claims, [])
}))

// Durchsicht #1036, M1: Auf einen Mietrückstand aus einem anderen Programm bucht Mietfuchs keine Zahlung, und mit der ersten
// Mietzahlung des Objekts ist er abgelöst. Eine Vereinbarung darüber zeigte dann alles als bezahlt.
test('Mietrückstand aus einem anderen Programm: nicht in Raten vereinbar', () => withEnv({ NKA_TEST_TODAY: '2026-06-20' }, async (s) => {
  const t = await tenancyOf(s)
  const claim = await post<{ id: string }>(s, '/api/tenant-claims', { tenancyId: t.id, kind: 'arrears', date: '2026-05-31', amountCents: 30000, reason: 'Stand laut Tabelle' })
  assert.deepEqual((await s.api<InstallmentOptions>(`/api/installment-plans/options?tenancyId=${t.id}`)).claims, [])
  const res = await send(s, 'POST', '/api/installment-plans', { tenancyId: t.id, subject: 'claim', designation: `forderung:${claim.id}`, agreedOn: '2026-06-01', rates: [{ dueOn: '2026-07-15', cents: 30000 }] })
  assert.equal(res.status, 400)
}))

// #1185: Monate, die das Mietkonto nicht mehr führt, sind nicht gezahlt. Zwei Mieter mit 500 € ab Januar 2026.
async function twoHouses(s: Server) {
  const house = async (name: string, tenantName: string, start: string) => {
    const p = await post<Property>(s, '/api/properties', { name, kind: 'mfh' })
    const u = await post<Unit>(s, `/api/units?property=${p.id}`, { name: `W ${name}`, areaM2: 50, participates: true })
    const t = await post<Tenancy>(s, `/api/tenancies?property=${p.id}`, {
      unitId: u.id, tenantName, persons: 1, start, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: 50000 }],
    })
    return { p, u, t, q: `?property=${p.id}` }
  }
  return { a: await house('Alt', 'Anna', '2026-01-01'), b: await house('Neu', 'Cem', '2026-06-01') }
}
const rentFor = (s: Server, h: { t: Tenancy; q: string }, month: string, date = `${month}-02`, amountCents = 50000) =>
  post(s, `/api/payments${h.q}`, { tenancyId: h.t.id, date, amountCents, kind: 'rent', designatedMonth: month })
const viewIn = async (s: Server, q: string): Promise<InstallmentPlanView> => (await s.api<InstallmentPlanView[]>(`/api/installment-plans${q}`))[0] ?? assert.fail('keine Vereinbarung')
const upcomingIn = async (s: Server, q: string) => (await s.api<UpcomingDeadlines>(`/api/upcoming${q}`)).items.flatMap((i) => (i.kind === 'installment' ? [[i.date, i.openCents]] : []))

test('Wohnung mit Rückstand in Raten in ein Objekt mit anderem Programm: die Rückfrage nennt ihn, danach gilt nichts als bezahlt (#1185)', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  const { a, b } = await twoHouses(s)
  for (let m = 1; m <= 10; m++) await rentFor(s, a, `2026-${String(m).padStart(2, '0')}`)
  await send(s, 'PUT', `/api/properties/${b.p.id}`, { rentElsewhere: true, confirmRentElsewhere: true })
  await post(s, `/api/installment-plans${a.q}`, {
    tenancyId: a.t.id, subject: 'arrears', agreedOn: '2026-12-10', months: [{ month: '2026-11', cents: 50000 }, { month: '2026-12', cents: 50000 }],
    rates: [{ dueOn: '2027-01-15', cents: 50000 }, { dueOn: '2027-02-15', cents: 50000 }],
  })
  assert.deepEqual(await upcomingIn(s, a.q), [['2027-01-15', 50000], ['2027-02-15', 50000]])
  const move = (extra: object = {}) => send(s, 'PUT', `/api/units/${a.u.id}${a.q}`, { propertyId: b.p.id, ...extra })
  const asked = await move()
  assert.equal(asked.status, 409)
  assert.match(await errorFrom(asked), /Raten.*Anna: 1\.000,00 € \(Mieten ab November 2026\)/s)
  assert.equal((await move({ confirmRentElsewhere: true })).status, 200)
  const v = await viewIn(s, b.q)
  assert.deepEqual([v.paidCents, v.openCents, v.overdueCents, v.capped], [0, 0, 0, undefined])
  assert.deepEqual(v.untracked, [{ reason: 'elsewhere', from: '2026-11', cents: 100000 }])
  assert.deepEqual(v.rates.map((r) => [r.paidCents, r.state]), [[0, 'untracked'], [0, 'untracked']])
  assert.deepEqual(await upcomingIn(s, b.q), [])
}))

test('Verkauft archiviert, Vereinbarung über Monate vor und nach dem Übergang: offen bleibt der eigene Teil, gezahlt nur Gezahltes (#1185)', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  const { a } = await twoHouses(s)
  for (let m = 1; m <= 8; m++) await rentFor(s, a, `2026-${String(m).padStart(2, '0')}`)
  await post(s, `/api/installment-plans${a.q}`, {
    tenancyId: a.t.id, subject: 'arrears', agreedOn: '2026-12-01', months: ['2026-09', '2026-10', '2026-11', '2026-12'].map((month) => ({ month, cents: 50000 })),
    rates: [{ dueOn: '2026-12-10', cents: 60000 }, { dueOn: '2027-01-15', cents: 70000 }, { dueOn: '2027-02-15', cents: 70000 }],
  })
  await rentFor(s, a, '2026-09', '2026-12-05', 20000)
  await send(s, 'PUT', `/api/properties/${a.p.id}/archive`, { archivedOn: '2026-10-31', reason: 'verkauft' })
  const v = await viewIn(s, a.q)
  assert.deepEqual(v.untracked, [{ reason: 'acquirer', from: '2026-11', cents: 100000 }])
  assert.deepEqual([v.paidCents, v.openCents, v.overdueCents, v.capped], [20000, 80000, 40000, undefined])
  assert.deepEqual(v.rates.map((r) => [r.paidCents, r.untrackedCents ?? 0, r.state]), [[20000, 0, 'overdue'], [0, 30000, 'open'], [0, 70000, 'untracked']])
  assert.equal(v.openMonths?.reduce((x, m) => x + m.cents, 0), 80000)
  assert.deepEqual(await upcomingIn(s, a.q), [['2026-12-10', 40000], ['2027-01-15', 40000]])
  // Fenster und Mietkonto nennen dasselbe überfällig
  assert.equal((await s.api<RentLedger>(`/api/rentledger/2026${a.q}`)).rows.find((r) => r.tenancyId === a.t.id)?.arrearsCents, 40000)
  const [first] = (await jsonOf<RatePaymentProposal>(await send(s, 'GET', `/api/installment-plans/${v.id}/rates/0/proposal${a.q}&today=2026-12-20`))).payments
  assert.deepEqual(first, { designatedMonth: '2026-09', cents: 30000 })
  // Eine Zahlung für einen Monat nach dem Übergang, die doch hier einging, ist gezahlt
  await rentFor(s, a, '2026-11', '2026-12-15', 50000)
  const paid = await viewIn(s, a.q)
  assert.deepEqual([paid.paidCents, paid.openCents, paid.overdueCents, paid.untracked], [70000, 80000, 0, [{ reason: 'acquirer', from: '2026-12', cents: 50000 }]])
  assert.equal((await s.api<RentLedger>(`/api/rentledger/2026${a.q}`)).rows.find((r) => r.tenancyId === a.t.id)?.arrearsCents, 0)
}))

test('Fällige Rate, zum Teil über Monate nach dem Übergang: vorgeschlagen wird nur der eigene Teil (#1185, Durchsicht K2)', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  const { a } = await twoHouses(s)
  for (let m = 1; m <= 8; m++) await rentFor(s, a, `2026-${String(m).padStart(2, '0')}`)
  await post(s, `/api/installment-plans${a.q}`, {
    tenancyId: a.t.id, subject: 'arrears', agreedOn: '2026-12-01', months: ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, cents: 50000 })),
    rates: [{ dueOn: '2026-12-10', cents: 60000 }, { dueOn: '2026-12-15', cents: 90000 }],
  })
  await send(s, 'PUT', `/api/properties/${a.p.id}/archive`, { archivedOn: '2026-10-31', reason: 'verkauft' })
  const v = await viewIn(s, a.q)
  assert.deepEqual(v.rates.map((r) => r.untrackedCents ?? 0), [0, 50000])
  const { payments } = await jsonOf<RatePaymentProposal>(await send(s, 'GET', `/api/installment-plans/${v.id}/rates/1/proposal${a.q}&today=2026-12-20`))
  assert.equal(payments.reduce((x, pay) => x + pay.cents, 0), 40000, JSON.stringify(payments))
}))

// #1188: Das Zielobjekt ist erst ab Juni erfasst; März und April führt das Konto dort nicht, bezahlt sind sie nicht.
test('Wohnung mit Raten über Monate vor der Erfassung des neuen Objekts: die Rückfrage nennt sie, danach gilt nichts als bezahlt (#1188)', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  const { a, b } = await twoHouses(s)
  // Cem zahlt ab Juni; Anna zahlt nie, ihr Haus ist über einen anderen Mieter ab Januar erfasst
  for (let m = 6; m <= 12; m++) await rentFor(s, b, `2026-${String(m).padStart(2, '0')}`)
  const u2 = await post<Unit>(s, `/api/units${a.q}`, { name: 'W 2', areaM2: 50, participates: true })
  const dora = await post<Tenancy>(s, `/api/tenancies${a.q}`, { unitId: u2.id, tenantName: 'Dora', persons: 1, start: '2026-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 50000 }] })
  await rentFor(s, { t: dora, q: a.q }, '2026-01')
  await post(s, `/api/installment-plans${a.q}`, {
    tenancyId: a.t.id, subject: 'arrears', agreedOn: '2026-12-10', months: [{ month: '2026-03', cents: 50000 }, { month: '2026-04', cents: 50000 }],
    rates: [{ dueOn: '2027-01-15', cents: 50000 }, { dueOn: '2027-02-15', cents: 50000 }],
  })
  assert.equal((await viewIn(s, a.q)).openCents, 100000)
  const move = (extra: object = {}) => send(s, 'PUT', `/api/units/${a.u.id}${a.q}`, { propertyId: b.p.id, ...extra })
  const asked = await move()
  assert.equal(asked.status, 409)
  const text = await errorFrom(asked)
  assert.match(text, /Raten.*Anna: 1\.000,00 € \(Mieten ab März 2026\)/s)
  assert.doesNotMatch(text, /anderen Programm/)
  assert.equal((await move({ confirmRentElsewhere: true })).status, 200)
  const v = await viewIn(s, b.q)
  assert.deepEqual([v.paidCents, v.openCents, v.overdueCents, v.capped], [0, 0, 0, undefined])
  assert.deepEqual(v.untracked, [{ reason: 'unrecorded', from: '2026-03', cents: 100000 }])
}))

test('Wohnung mit Raten in ein verkauftes Objekt: die Rückfrage behauptet keinen späteren Beginn (#1188, Durchsicht K1)', () => withEnv({ NKA_TEST_TODAY: '2026-12-20' }, async (s) => {
  const { a, b } = await twoHouses(s)
  await rentFor(s, a, '2026-01')
  await send(s, 'PUT', `/api/properties/${b.p.id}/archive`, { archivedOn: '2026-03-31', reason: 'verkauft' })
  await post(s, `/api/installment-plans${a.q}`, {
    tenancyId: a.t.id, subject: 'arrears', agreedOn: '2026-12-10', months: [{ month: '2026-03', cents: 50000 }, { month: '2026-04', cents: 50000 }],
    rates: [{ dueOn: '2027-01-15', cents: 50000 }, { dueOn: '2027-02-15', cents: 50000 }],
  })
  const text = await errorFrom(await send(s, 'PUT', `/api/units/${a.u.id}${a.q}`, { propertyId: b.p.id }))
  assert.match(text, /Anna: 500,00 € \(Mieten ab April 2026\)/)
  assert.doesNotMatch(text, /späteren Monat/)
}))
