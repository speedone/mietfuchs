// Ratenvereinbarung (#988): Vorschlag gleicher Raten, Stand je Rate und Verteilung der Raten auf die Monate eines
// Mietrückstands. Rein; Routen in api-ratenzahlung.test.ts, Tilgung in rentAllocation-stundung.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { equalRates, monthAfter, paidParts, ratePaidParts } from '../../shared/installments.ts'
import { deferralParts, planStatus } from '../src/installments.ts'
import type { InstallmentPlan, TenantClaimView } from '../../shared/types.ts'

const plan = (over: Partial<InstallmentPlan> = {}): InstallmentPlan => ({
  id: 'r1', tenancyId: 't1', subject: 'settlement', designation: 'objekt:o1|2025', agreedOn: '2026-01-10', createdOn: '2026-01-10', totalCents: 90000,
  rates: [{ dueOn: '2026-02-01', cents: 30000 }, { dueOn: '2026-03-01', cents: 30000 }, { dueOn: '2026-04-01', cents: 30000 }],
  acceleration: false, ...over,
})

test('Vorschlag: n gleiche Raten im Monatsabstand, Rest-Cent auf der letzten', () => {
  assert.deepEqual(equalRates(100000, 3, '2026-02-15'), [
    { dueOn: '2026-02-15', cents: 33333 }, { dueOn: '2026-03-15', cents: 33333 }, { dueOn: '2026-04-15', cents: 33334 },
  ])
})

test('Vorschlag: ein Tag am Monatsende rückt im kürzeren Monat auf dessen letzten Tag', () => {
  assert.deepEqual(equalRates(3000, 3, '2026-01-31').map((r) => r.dueOn), ['2026-01-31', '2026-02-28', '2026-03-31'])
  assert.equal(monthAfter('2028-01-31', 1), '2028-02-29')
})

test('Vorschlag: Summe immer gleich dem Betrag, keine Rate unter 1 Cent', () => {
  for (const [total, n] of [[1, 1], [7, 3], [100001, 12], [5, 5]] as const) {
    const rates = equalRates(total, n, '2026-05-01')
    assert.equal(rates.reduce((a, r) => a + r.cents, 0), total)
    assert.ok(rates.every((r) => r.cents >= 1))
  }
  assert.throws(() => equalRates(2, 3, '2026-05-01'))
})

test('Stand: Gezahltes der Reihe nach auf die Raten, überfällig nach dem Fälligkeitstag, hier einem Sonntag, erst nach dem Montag', () => {
  const s = planStatus(plan(), 40000, '2026-03-02')
  assert.deepEqual(s.rates.map((r) => [r.paidCents, r.state]), [[30000, 'paid'], [10000, 'partial'], [0, 'open']])
  assert.equal(s.overdueCents, 0)
  const later = planStatus(plan(), 40000, '2026-03-03')
  assert.deepEqual(later.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  assert.equal(later.overdueCents, 20000)
  assert.equal(later.openCents, 50000)
  assert.equal(later.paidCents, 40000)
})

test('Stand: mit Verfallklausel nennt er die erste überfällige Rate, ohne nicht', () => {
  assert.equal(planStatus(plan(), 0, '2026-02-03').lapsedOn, undefined)
  assert.equal(planStatus(plan({ acceleration: true }), 0, '2026-02-03').lapsedOn, '2026-02-01')
  assert.equal(planStatus(plan({ acceleration: true }), 30000, '2026-02-03').lapsedOn, undefined)
})

test('Stand: mehr gezahlt als vereinbart zählt höchstens den Betrag, weniger als 0 nie', () => {
  assert.equal(planStatus(plan(), 120000, '2026-05-01').paidCents, 90000)
  assert.equal(planStatus(plan(), -500, '2026-05-01').paidCents, 0)
})

test('Stand: offen höchstens, was vom Gegenstand noch offen ist; ohne offenen Betrag kein Verfall (Durchsicht S1)', async () => {
  const { paidOf } = await import('../src/installments.ts')
  // Am 02.03. ist die erste Rate überfällig; offen sind vom Gegenstand aber nur noch 300 € (Abrechnung kleiner neu
  // abgeschlossen), ohne dass seit der Vereinbarung gezahlt wurde.
  const capped = planStatus(plan({ acceleration: true }), paidOf(plan(), 30000), '2026-03-02', 0)
  assert.equal(capped.openCents, 30000)
  assert.equal(capped.overdueCents, 0)
  assert.equal(capped.lapsedOn, undefined)
  assert.equal(capped.capped, true)
  assert.deepEqual(capped.rates.map((r) => r.state), ['paid', 'paid', 'open'])
  const nothing = planStatus(plan({ acceleration: true }), paidOf(plan(), 0), '2026-05-02', 0)
  assert.equal(nothing.openCents, 0)
  assert.equal(nothing.overdueCents, 0)
  assert.equal(nothing.lapsedOn, undefined)
  assert.equal(nothing.capped, true)
  // Mehr offen als verlangt: nichts gezahlt, wie bisher, ohne Kennzeichen.
  assert.equal(planStatus(plan({ acceleration: true }), paidOf(plan(), 200000), '2026-03-02', 0).lapsedOn, '2026-02-01')
  assert.equal(planStatus(plan(), paidOf(plan(), 90000), '2026-03-02', 0).capped, undefined)
  // Erklären Zahlungen seit der Vereinbarung das Weniger, kein Kennzeichen; auch nicht bei vorab gezahlten Raten.
  const explained = planStatus(plan(), paidOf(plan(), 60000), '2026-03-02', 30000)
  assert.equal(explained.capped, undefined)
  assert.equal(explained.openCents, 60000)
  assert.equal(planStatus(plan(), paidOf(plan(), 0), '2026-01-20', 90000).capped, undefined)
})

test('Offene Posten: die Erinnerung fordert höchstens, was vom Posten offen ist (Durchsicht S1)', async () => {
  const { withInstallments } = await import('../src/installments.ts')
  const c = { tenancyId: 't1', designation: 'objekt:o1|2025', openCents: 20000, payments: [] as { paymentId: string; date: string; cents: number }[] }
  const [x] = withInstallments([c], [plan()], '2026-03-02')
  assert.equal(x?.installmentOverdueCents, 0)
  assert.equal(x?.installmentSuggestedCents, 20000)
})

test('Monate: Raten verteilen sich der Reihe nach auf die Monate, älteste zuerst', () => {
  const parts = deferralParts(plan({
    subject: 'arrears', totalCents: 120000, months: [{ month: '2025-11', cents: 80000 }, { month: '2025-12', cents: 40000 }],
    rates: [{ dueOn: '2026-02-03', cents: 50000 }, { dueOn: '2026-03-03', cents: 50000 }, { dueOn: '2026-04-03', cents: 20000 }],
  }))
  assert.deepEqual(parts, [
    { month: '2025-11', cents: 50000, dueOn: '2026-02-03' },
    { month: '2025-11', cents: 30000, dueOn: '2026-03-03' },
    { month: '2025-12', cents: 20000, dueOn: '2026-03-03' },
    { month: '2025-12', cents: 20000, dueOn: '2026-04-03' },
  ])
})

test('Offene Posten: vorgeschlagen wird die fällige Rate, sonst die nächste', async () => {
  const { withInstallments } = await import('../src/installments.ts')
  const c = { tenancyId: 't1', designation: 'objekt:o1|2025', openCents: 90000, payments: [] as { paymentId: string; date: string; cents: number }[] }
  // Erste Rate (01.02.) überfällig, zweite (01.03.) heute fällig: beide zusammen.
  assert.equal(withInstallments([c], [plan()], '2026-03-01')[0]?.installmentSuggestedCents, 60000)
  // Vor der ersten Fälligkeit: die erste Rate.
  assert.equal(withInstallments([c], [plan()], '2026-01-20')[0]?.installmentSuggestedCents, 30000)
  // Erste Rate zur Hälfte bezahlt, vor dem 01.03.: der Rest der ersten.
  const paid = { ...c, openCents: 80000, payments: [{ paymentId: 'x', date: '2026-01-15', cents: 10000 }] }
  assert.equal(withInstallments([paid], [plan()], '2026-02-10')[0]?.installmentSuggestedCents, 20000)
  // Alles bezahlt: nichts.
  const all = { ...c, openCents: 0, payments: [{ paymentId: 'x', date: '2026-01-15', cents: 90000 }] }
  assert.equal(withInstallments([all], [plan()], '2026-02-10')[0]?.installmentSuggestedCents, 0)
})

test('Zwei Vereinbarungen mit Raten an denselben Tagen: jede zählt nur, was auf ihre Monate getilgt ist (Durchsicht S7)', async () => {
  const { planViews, deferredRentOf } = await import('../src/installments.ts')
  const { allocateRentPayments } = await import('../src/rentAllocation.ts')
  const { rentPayment, rentTenancy } = await import('../testing/rentStock.ts')
  const rates = [{ dueOn: '2026-01-15', cents: 40000 }, { dueOn: '2026-02-15', cents: 40000 }]
  const a = plan({ id: 'a', tenancyId: 't', subject: 'arrears', designation: undefined, agreedOn: '2025-12-20', createdOn: '2025-12-20', totalCents: 80000, rates, months: [{ month: '2025-11', cents: 80000 }] })
  const b = plan({ id: 'b', tenancyId: 't', subject: 'arrears', designation: undefined, agreedOn: '2026-01-02', createdOn: '2026-01-02', totalCents: 80000, rates, months: [{ month: '2025-12', cents: 80000 }] })
  const tenancy = rentTenancy({ id: 't', start: '2025-11-01', baseRents: [{ from: '2025-11', monthlyCents: 60000 }], prepayments: [{ from: '2025-11', monthlyCents: 20000 }], deferredRent: deferredRentOf([a, b], 't') })
  const slices = allocateRentPayments(tenancy, [rentPayment('jan', '2026-01-20', 140000)])
  const views = planViews([a, b], { today: '2026-01-20', claims: [], slicesOf: () => slices, openOf: () => new Map([['2025-11', 40000], ['2025-12', 40000]]), names: () => ({ tenantName: 'M', unitName: 'EG' }) })
  // 1.400 € am 20.01.: November 400 (fällig, älter), Dezember 400, Januar 600.
  assert.deepEqual(views.map((v) => [v.id, v.paidCents, v.openCents, v.overdueCents]), [['a', 40000, 40000, 0], ['b', 40000, 40000, 0]])
  assert.equal(views.some((v) => v.capped), false)
})

test('Stand: gezahlt ist der vereinbarte Betrag minus dem noch Offenen; eine Zahlung vom Tag des Anlegens zählt nicht doppelt (Gegenprüfung)', async () => {
  const { withInstallments } = await import('../src/installments.ts')
  // Angelegt am 10.01. über die beim Anlegen offenen 900 €; die 100 € vom 10.01. sind darin schon abgezogen.
  const c = { tenancyId: 't1', designation: 'objekt:o1|2025', openCents: 90000, payments: [{ paymentId: 'x', date: '2026-01-10', cents: 10000 }] }
  const [x] = withInstallments([c], [plan()], '2026-03-03')
  assert.equal(x?.installmentOverdueCents, 60000)
  // Danach gezahlte 250 € tilgen die erste Rate fast ganz.
  const later = { ...c, openCents: 65000, payments: [...c.payments, { paymentId: 'y', date: '2026-01-20', cents: 25000 }] }
  assert.equal(withInstallments([later], [plan()], '2026-03-03')[0]?.installmentOverdueCents, 35000)
})

test('#1036: Forderung in Raten: Stand aus dem offenen Rest der Forderung, gelöscht heißt prüfen; Liste der Forderungen mit Vereinbarung', async () => {
  const { planViews, withClaimInstallments } = await import('../src/installments.ts')
  const { mergeInstallmentPlan } = await import('../src/db/installments.ts')
  const p = plan({ subject: 'claim', designation: 'forderung:c1' })
  const claim: TenantClaimView = {
    designation: 'forderung:c1', tenancyId: 't1', tenantName: 'M', unitName: 'EG', kind: 'damage', label: 'Schaden: Fleck vom 01.01.2026', date: '2026-01-01',
    amountCents: 90000, paidCents: 30000, openCents: 60000, payments: [{ paymentId: 'z', date: '2026-02-01', cents: 30000 }], claimId: 'c1',
  }
  const ctx = { today: '2026-03-10', claims: [], tenantClaims: [claim], slicesOf: () => [], openOf: () => new Map<string, number>(), names: () => ({ tenantName: 'M', unitName: 'EG' }) }
  const [view] = planViews([p], ctx)
  assert.equal(view?.label, 'Schaden: Fleck vom 01.01.2026')
  assert.deepEqual(view?.rates.map((r) => r.state), ['paid', 'overdue', 'open'])
  assert.equal(view?.capped, undefined)
  const [gone] = planViews([p], { ...ctx, tenantClaims: [] })
  assert.equal(gone?.label, 'Forderung, die es nicht mehr gibt')
  assert.equal(gone?.capped, true)
  // Durchsicht zu #1289: Was der Vereinbarung zugeordnet gezahlt ist, bleibt gezahlt, auch ohne Posten; nicht, was davor lag
  const paid = (designation: string) => [{ date: '2026-03-05', cents: 20000, designation }, { date: '2025-12-01', cents: 5000, designation }, { date: '2026-03-05', cents: 7000, designation: 'andere' }]
  assert.equal(gone?.explainedCents, 0)
  assert.equal(planViews([p], { ...ctx, tenantClaims: [], assignedOf: () => paid('forderung:c1') })[0]?.explainedCents, 20000)
  const withdrawn = plan({ subject: 'settlement', designation: 'objekt-1|2024-01' })
  assert.equal(planViews([withdrawn], { ...ctx, assignedOf: () => paid('objekt-1|2024-01') })[0]?.explainedCents, 20000)
  const [marked] = withClaimInstallments([claim], [p], '2026-03-10')
  assert.equal(marked?.installmentPlanId, 'r1')
  assert.equal(marked?.installmentOverdueCents, 30000)
  // Eine abgelöste Forderung trägt keine Vereinbarung
  assert.equal(withClaimInstallments([{ ...claim, superseded: true, openCents: 0 }], [p], '2026-03-10')[0]?.installmentPlanId, undefined)
  // Schreiben: ohne Grenze für Forderungen keine Vereinbarung, mit Grenze höchstens der offene Rest
  const body = { tenancyId: 't1', subject: 'claim', designation: 'forderung:c1', agreedOn: '2026-03-01', rates: [{ dueOn: '2026-04-01', cents: 60000 }] }
  assert.throws(() => mergeInstallmentPlan(null, 'n', body, [], { settlements: new Map(), months: new Map() }, '2026-03-10'), /nicht offen/)
  assert.throws(() => mergeInstallmentPlan(null, 'n', body, [], { settlements: new Map(), months: new Map(), claims: new Map([['forderung:c1', 50000]]) }, '2026-03-10'), /offen sind aus dieser Forderung/)
  assert.equal(mergeInstallmentPlan(null, 'n', body, [], { settlements: new Map(), months: new Map(), claims: new Map([['forderung:c1', 60000]]) }, '2026-03-10').subject, 'claim')
  // Eine Nachzahlung mit derselben Bestimmung sperrt die Forderung nicht (anderer Gegenstand)
  const other = plan({ id: 'x', subject: 'settlement', designation: 'forderung:c1' })
  assert.equal(mergeInstallmentPlan(null, 'n', body, [other], { settlements: new Map(), months: new Map(), claims: new Map([['forderung:c1', 60000]]) }, '2026-03-10').designation, 'forderung:c1')
})

// Durchsicht #1036, S1: Was offen ist und in keiner Rate steht (Forderung nachträglich erhöht, ältere Vereinbarung über einen
// Teil), ist fällig und nicht gestundet; eine Zahlung geht zuerst darauf (§ 366 Abs. 2 BGB, die fällige Schuld).
test('Rest außerhalb der Vereinbarung wird mit eingefordert; danach zählen die Raten', async () => {
  const { withInstallments, withClaimInstallments } = await import('../src/installments.ts')
  const p = plan({ subject: 'claim', designation: 'forderung:c1' })
  const claim = (openCents: number): TenantClaimView => ({
    designation: 'forderung:c1', tenancyId: 't1', tenantName: 'M', unitName: 'EG', kind: 'damage', label: 'Schaden', date: '2026-01-01',
    amountCents: 100000, paidCents: 100000 - openCents, openCents, payments: [], claimId: 'c1',
  })
  const demand = (open: number, day: string) => withClaimInstallments([claim(open)], [p], day)[0]?.installmentOverdueCents
  assert.equal(demand(100000, '2026-01-20'), 10000, 'vor der ersten Rate nur der Rest außerhalb')
  assert.equal(demand(100000, '2026-02-05'), 40000, 'dazu die überfällige erste Rate')
  assert.equal(demand(90000, '2026-02-05'), 30000, 'der Rest ist bezahlt, die erste Rate offen')
  const c = { tenancyId: 't1', designation: 'objekt:o1|2025', openCents: 100000, payments: [] as { paymentId: string; date: string; cents: number }[] }
  const [x] = withInstallments([c], [plan()], '2026-01-20')
  assert.equal(x?.installmentOverdueCents, 10000)
  assert.equal(x?.installmentSuggestedCents, 10000)
})

test('Eine neue Vereinbarung über Nachzahlung oder Forderung deckt den ganzen offenen Rest', async () => {
  const { mergeInstallmentPlan } = await import('../src/db/installments.ts')
  const limits = { settlements: new Map([['a', 60000]]), months: new Map<string, number>(), claims: new Map([['f', 60000]]) }
  for (const [subject, designation] of [['settlement', 'a'], ['claim', 'f']]) {
    const body = { tenancyId: 't1', subject, designation, agreedOn: '2026-03-01', rates: [{ dueOn: '2026-04-01', cents: 40000 }] }
    assert.throws(() => mergeInstallmentPlan(null, 'n', body, [], limits, '2026-03-01'), /erste Rate/)
  }
})

// Durchsicht #1036, M3: § 193 BGB. Der 01.08.2027 ist ein Sonntag, der Montag noch pünktlich.
test('Fällt die Rate auf kein Werktag, ist sie erst nach dem nächsten Werktag überfällig, mit ihr die Verfallklausel', () => {
  const p = plan({ rates: [{ dueOn: '2027-08-01', cents: 90000 }], acceleration: true })
  assert.equal(planStatus(p, 0, '2027-08-02').overdueCents, 0)
  assert.equal(planStatus(p, 0, '2027-08-02').lapsedOn, undefined)
  assert.equal(planStatus(p, 0, '2027-08-03').overdueCents, 90000)
  assert.equal(planStatus(p, 0, '2027-08-03').lapsedOn, '2027-08-01')
})

// Gegenprüfung #1142: Eine Forderung kann wachsen (Kleinreparatur mit korrigierter Rechnung, ältere Teilvereinbarung).
test('Wächst die Forderung, bleibt eine gezahlte Rate gezahlt; der Teil außerhalb wird mit eingefordert', async () => {
  const { withInstallments } = await import('../src/installments.ts')
  const p = plan({ createdOn: '2026-09-15', agreedOn: '2026-09-15', totalCents: 30000, acceleration: true, rates: [{ dueOn: '2026-10-01', cents: 10000 }, { dueOn: '2026-11-02', cents: 10000 }, { dueOn: '2026-12-01', cents: 10000 }] })
  const at = (date: string, today: string, openCents = 30000) => withInstallments([{ tenancyId: 't1', designation: p.designation ?? '', openCents, payments: [{ paymentId: 'x', date, cents: 10000 }] }], [p], today)[0]
  // 400 € statt 300 €, 100 € am 01.10. gezahlt: nur die 100 € außerhalb, keine Rate überfällig
  assert.equal(at('2026-10-01', '2026-10-15')?.installmentOverdueCents, 10000)
  assert.equal(at('2026-09-20', '2026-09-25')?.installmentOverdueCents, 10000)
  assert.equal(at('2026-10-01', '2026-11-04')?.installmentOverdueCents, 20000)
  // Nicht gewachsen: nichts; eine Zahlung vom Tag des Anlegens steckt im Betrag
  assert.equal(at('2026-10-01', '2026-10-15', 20000)?.installmentOverdueCents, 0)
  assert.equal(at('2026-09-15', '2026-09-20')?.installmentOverdueCents, 0)
})

// #1289: eine Regel für Schnittstelle, Fenster und Blätter
test('Gezahlt und anders erledigt: zusammen das Erledigte, Zahlungen zuerst auf die ältesten Raten', () => {
  const p = plan()
  const total = p.totalCents
  for (const [settled, explained] of [[60000, 0], [60000, 25000], [total, total - 1], [40000, 90000]] as const) {
    const s = planStatus(p, settled, '2026-03-02', explained)
    const { paid, otherwise } = paidParts(s)
    assert.equal(paid, Math.min(settled, explained))
    assert.equal(paid + otherwise, s.paidCents)
    const rates = ratePaidParts(s)
    assert.deepEqual(rates.map((r) => r.paid + r.otherwise), s.rates.map((r) => r.paidCents))
    assert.equal(rates.reduce((a, r) => a + r.paid, 0), paid)
  }
})
