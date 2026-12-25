// Ergebnis der abgeschlossenen Abrechnung als offener Posten (#763) über die Route `GET /api/settlement-claims`:
// Nachzahlung und Guthaben je Mietverhältnis, auch ausgezogen, Teilzahlung, Löschen, Wiederöffnen und neuer Abschluss.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { DepositStatementInfo, Payment, RentStatementView, SettlementClaims, Tenancy, Unit } from '../../shared/types.ts'
import type { SettlementOverview } from '../../shared/tenantOverview.ts'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { besideServer, startServerIn, waitForExit, withEnv, type Server } from '../testing/api.ts'

const json = (s: Server, method: string, url: string, body?: unknown) =>
  fetch(`${s.base}${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

async function tenancy(s: Server, name: string, over: Record<string, unknown> = {}): Promise<Tenancy> {
  const unit = await s.api<Unit>('/api/units', { method: 'POST', body: JSON.stringify({ name, areaM2: 80, participates: true }) })
  return s.api<Tenancy>('/api/tenancies', {
    method: 'POST',
    body: JSON.stringify({ unitId: unit.id, tenantName: `Mieter ${name}`, persons: 1, start: '2025-01-01', end: null,
      prepayments: [{ from: '2025-01', monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 70000 }], ...over }),
  })
}
const close = async (s: Server, sentAt: string) => {
  const closed = await json(s, 'POST', '/api/settlement/2025-01/close', {})
  assert.equal(closed.status, 201, await closed.clone().text())
  assert.equal((await json(s, 'PUT', '/api/settlement/2025-01/close', { sentAt })).status, 200)
}
const claims = (s: Server) => s.api<SettlementClaims>('/api/settlement-claims')
const row = (c: SettlementClaims) => c.claims.map((x) => [x.tenantName, x.label, x.dueCents, x.openCents, x.payments.map((p) => p.cents)])
const pay = (s: Server, tenancyId: string, date: string, amountCents: number) =>
  s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId, date, amountCents, kind: 'settlement' }) })

test('#763: Nachzahlung und Guthaben als offener Posten, Teilzahlung, Löschen, Wiederöffnen, neuer Abschluss', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  // Zwei Mieter mit je 1.800 € Vorauszahlung; einer zieht Mitte des Jahres aus (900 €).
  const a = await tenancy(s, 'EG')
  const b = await tenancy(s, 'OG', { end: '2025-06-30' })
  assert.deepEqual((await claims(s)).claims, [], 'nichts abgeschlossen: nichts Neues')
  // 4.200 € Grundsteuer nach Fläche, je Wohnung 2.100 € übers Jahr: EG 300 € Nachzahlung, OG anteilig 1.050 € gegen 900 €.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 420000, key: 'area' }) })
  // Die Live-Berechnung allein ergibt keinen Posten.
  assert.deepEqual((await claims(s)).claims, [])
  await close(s, '2026-02-20')
  const first = await claims(s)
  const eg = first.claims.find((c) => c.tenancyId === a.id) ?? assert.fail('Posten EG fehlt')
  const og = first.claims.find((c) => c.tenancyId === b.id) ?? assert.fail('Posten des Ausgezogenen fehlt')
  assert.ok(eg.dueCents > 0 && eg.openCents === eg.dueCents, 'Nachzahlung offen')
  assert.equal(og.tenancyEnd, '2025-06-30', 'ausgezogen, trotzdem da')

  const p1 = await pay(s, a.id, '2026-03-10', 10000)
  const partial = (await claims(s)).claims.find((c) => c.tenancyId === a.id)
  assert.deepEqual([partial?.openCents, partial?.payments.map((p) => p.cents)], [eg.dueCents - 10000, [10000]], 'Teilzahlung')

  // Eine Miete zählt nie.
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: a.id, date: '2026-03-11', amountCents: 10000 }) })
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, eg.dueCents - 10000)

  // Löschen stellt den Rest wieder her.
  assert.equal((await json(s, 'DELETE', `/api/payments/${p1.id}`)).status, 200)
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, eg.dueCents)
  const p2 = await pay(s, a.id, '2026-03-12', 10000)

  // Wieder geöffnet: kein Posten mehr, die Zahlung steht als nicht zugeordnet da und zählt nicht doppelt.
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  const reopened = await claims(s)
  assert.deepEqual(reopened.claims, [])
  assert.deepEqual(reopened.unassigned.map((u) => [u.paymentId, u.cents, u.tenantName]), [[p2.id, 10000, 'Mieter EG']])

  // Mit höheren Kosten neu abgeschlossen: Dieselbe Zahlung rechnet gegen das neue Ergebnis.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 20000, key: 'area' }) })
  await close(s, '2026-03-20')
  const again = await claims(s)
  const eg2 = again.claims.find((c) => c.tenancyId === a.id) ?? assert.fail('Posten EG fehlt')
  assert.ok(eg2.dueCents > eg.dueCents)
  assert.equal(eg2.openCents, eg2.dueCents - 10000)
  assert.deepEqual(again.unassigned, [])
  // Der Rest bezahlt: beglichen.
  await pay(s, a.id, '2026-04-01', eg2.openCents)
  assert.equal((await claims(s)).claims.find((c) => c.tenancyId === a.id)?.openCents, 0)
  assert.equal(row(await claims(s)).length, 2)
}))

test('#763: Guthaben ausgezahlt (negative Zahlung) ist beglichen; Vorzeichen nie vertauscht', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const a = await tenancy(s, 'EG')
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 120000, key: 'area' }) })
  await close(s, '2026-02-20')
  const credit = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.equal(credit.dueCents, -60000, 'Guthaben 600 €')
  await pay(s, a.id, '2026-03-01', 25000)
  assert.equal((await claims(s)).claims[0]?.openCents, -60000, 'eine Zahlung des Mieters mindert kein Guthaben')
  await pay(s, a.id, '2026-03-02', -60000)
  assert.equal((await claims(s)).claims[0]?.openCents, 0)
}))

// Wiedereröffnet, und das Ergebnis kehrt sich um: Eine Zahlung, die dieser Abrechnung zugeordnet ist, gehört weiter zu
// ihr, auch gegen die Richtung des neuen Ergebnisses. Sonst stünde die Auszahlung als nicht zugeordnet da, und offen wäre
// nur die neue Nachzahlung (104 €) statt Nachzahlung plus schon ausgezahltes Guthaben (223 €). Ohne Zuordnung bleibt es
// bei der Regel nach Richtung (mehrdeutig: welche Abrechnung, ob überhaupt eine).
const turnAround = async (s: Server, first: number, second: number, designate: boolean, cents: number) => {
  const a = await tenancy(s, 'EG')
  // Vorauszahlungen 1.800 €; Kosten `first` ergeben das erste Ergebnis, mit `second` dazu das zweite.
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: first, key: 'area' }) })
  const extra = second > 0
    ? null
    : await s.api<{ id: string }>('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: -second, key: 'area' }) })
  await close(s, '2026-02-20')
  const before = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.equal(before.dueCents, cents)
  const paid = await s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({
    tenancyId: a.id, date: '2026-04-01', amountCents: cents, kind: 'settlement', ...(designate ? { designatedSettlement: before.designation } : {}),
  }) })
  assert.equal((await claims(s)).claims[0]?.openCents, 0, 'beglichen')
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  if (extra) assert.equal((await json(s, 'DELETE', `/api/costItems/${extra.id}`)).status, 200)
  else await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: second, key: 'area' }) })
  await close(s, '2026-05-02')
  return { a, paid, after: await claims(s) }
}

test('Wiedereröffnet: ausgezahltes Guthaben (zugeordnet) zählt gegen die neue Nachzahlung; offen 223 € überall', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { a, paid, after } = await turnAround(s, 168100, 22300, true, -11900)
  const c = after.claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([c.dueCents, c.openCents, c.payments.map((p) => [p.paymentId, p.cents])], [10400, 22300, [[paid.id, -11900]]])
  assert.deepEqual(after.unassigned, [], 'die Auszahlung gehört zur Abrechnung')
  // Übersicht „Ergebnis je Mieter“ aus derselben Stelle (Vorzeichen des Briefs: negativ schuldet der Mieter).
  const overview = await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2025')
  const shown = overview.parts[0]?.rows.find((r) => r.settled && r.tenancyId === a.id)
  assert.deepEqual(shown?.settled ? shown.openBalanceCents : null, -22300)
  // Der Mieter zahlt die 223 €: beglichen, nichts übrig.
  await pay(s, a.id, '2026-05-10', 22300)
  const done = await claims(s)
  assert.deepEqual([done.claims[0]?.openCents, done.unassigned], [0, []])
}))

test('Wiedereröffnet: gezahlte Nachzahlung (zugeordnet) zählt gegen das neue Guthaben; zu erstatten 223 €', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { a, paid, after } = await turnAround(s, 168100, -22300, true, 10400)
  const c = after.claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([c.dueCents, c.openCents, c.payments.map((p) => [p.paymentId, p.cents])], [-11900, -22300, [[paid.id, 10400]]])
  assert.deepEqual(after.unassigned, [])
  await pay(s, a.id, '2026-05-10', -22300)
  const done = await claims(s)
  assert.deepEqual([done.claims[0]?.openCents, done.unassigned], [0, []])
}))

test('Wiedereröffnet: ohne Zuordnung bleibt eine Zahlung gegen die Richtung des neuen Ergebnisses nicht zugeordnet', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { paid, after } = await turnAround(s, 168100, 22300, false, -11900)
  assert.deepEqual(after.claims.map((c) => [c.dueCents, c.openCents]), [[10400, 10400]])
  assert.deepEqual(after.unassigned.map((u) => [u.paymentId, u.cents]), [[paid.id, -11900]])
}))

// Durchsicht des Zweigs, B1: Das Ergebnis verkleinert sich in derselben Richtung. Die zugeordnete Zahlung zählt ganz; zu
// viel Ausgezahltes ist zurückzufordern, zu viel Gezahltes zu erstatten, nichts ist nicht zugeordnet.
test('B1: Guthaben 119 € ausgezahlt (zugeordnet), neu Guthaben 50 €: 69 € zurückzufordern', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { a, paid, after } = await turnAround(s, 168100, 6900, true, -11900)
  const c = after.claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([c.dueCents, c.openCents, c.payments.map((p) => [p.paymentId, p.cents])], [-5000, 6900, [[paid.id, -11900]]])
  assert.deepEqual(after.unassigned, [])
  const overview = await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2025')
  const shown = overview.parts[0]?.rows.find((r) => r.settled && r.tenancyId === a.id)
  assert.deepEqual(shown?.settled ? shown.openBalanceCents : null, -6900)
  // Zweite Durchsicht, 3: die Aufstellung zur Kaution aus derselben Stelle (Vorzeichen des Briefs)
  const info = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === a.id)
  assert.deepEqual(info?.last, { label: '2025', balanceCents: 5000, openCents: -6900 })
}))

test('B1: Nachzahlung 300 € gezahlt (zugeordnet), neu Nachzahlung 100 €: 200 € zu erstatten', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { a, paid, after } = await turnAround(s, 190000, -20000, true, 30000)
  const info = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === a.id)
  assert.deepEqual(info?.last, { label: '2025', balanceCents: -10000, openCents: 20000 })
  const c = after.claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([c.dueCents, c.openCents, c.payments.map((p) => [p.paymentId, p.cents])], [10000, -20000, [[paid.id, 30000]]])
  assert.deepEqual(after.unassigned, [])
}))

test('B4: Ergebnis 0 nach Wiederöffnen: der Posten bleibt mit der zugeordneten Auszahlung, keine veraltete Zuordnung', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const { paid, after } = await turnAround(s, 168100, 11900, true, -11900)
  assert.deepEqual(after.claims.map((c) => [c.dueCents, c.openCents, c.payments.map((p) => p.paymentId)]), [[0, 11900, [paid.id]]])
  assert.deepEqual([after.unassigned, after.staleDesignations], [[], []])
}))

// Nachprüfung (a): Eine Bestimmung für eine Abrechnung, in der das Mietverhältnis kein Ergebnis hat, wäre sofort veraltet.
test('#763: Für Abrechnung lehnt eine Abrechnung ab, in der das Mietverhältnis kein Ergebnis hat', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  await tenancy(s, 'EG')
  const later = await tenancy(s, 'OG', { start: '2026-01-01', prepayments: [{ from: '2026-01', monthlyCents: 15000 }], baseRents: [{ from: '2026-01', monthlyCents: 70000 }] })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 210000, key: 'area' }) })
  await close(s, '2026-02-20')
  const d = (await claims(s)).claims[0]?.designation ?? assert.fail('Posten fehlt')
  const res = await json(s, 'POST', '/api/payments', { tenancyId: later.id, date: '2026-03-01', amountCents: 1000, kind: 'settlement', designatedSettlement: d })
  assert.equal(res.status, 400)
  assert.match(((await res.json()) as { error: string }).error, /kein Ergebnis/)
}))

// #790: Nachgezahlte Vorauszahlung und Rückstand im Mietkonto gleichen sich aus. Achte Durchsicht: Der Ausgleich ist Anzeige,
// gebucht wird nichts (das Verrechnen als Buchung folgt mit der Aufrechnung). Der Zustand „offen −X, Ausgleich X“ bleibt
// stehen, und es gibt keine Route, die ihn bucht.
test('#790: Ausgleich der nachgezahlten Vorauszahlung mit dem Rückstand im Mietkonto ist Anzeige', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  // Gezahlt sind Januar bis November 2025 (je 850 €, davon 150 € Vorauszahlung); angesetzt sind die gezahlten 1.650 €.
  const a = await tenancy(s, 'EG', { prepaymentOverrides: { '2025-01': 165000 } })
  const rent = (date: string, month?: string) => s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: a.id, date, amountCents: 85000, ...(month ? { designatedMonth: month } : {}) }) })
  for (let m = 1; m <= 11; m++) await rent(`2025-${String(m).padStart(2, '0')}-03`, `2025-${String(m).padStart(2, '0')}`)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 200000, key: 'area' }) })
  await close(s, '2026-02-20')
  await rent('2026-01-03', '2026-01')
  await rent('2026-02-03', '2026-02')
  await pay(s, a.id, '2026-02-25', 35000)
  // Die Miete vom März bestimmt der Mieter für den Dezember 2025: 150 € Vorauszahlung nachgezahlt, der März offen. Ohne
  // Monat tilgte sie die Vorauszahlung im Saldo der Abrechnung nicht mehr (abschließende Durchsicht S1).
  await rent('2026-03-03', '2025-12')
  await rent('2026-04-03', '2026-04')
  await rent('2026-05-04', '2026-05')
  const before = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([before.openCents, before.laterPrepaymentCents, before.rentArrearsOffsetCents], [-15000, 15000, 15000])
  const arrears = async () => (await s.api<{ rows: { tenancyId: string; arrearsCents: number }[] }>('/api/rentledger/2026')).rows.find((r) => r.tenancyId === a.id)?.arrearsCents
  assert.equal(await arrears(), 85000)
  const again = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([again.openCents, again.rentArrearsOffsetCents], [-15000, 15000], 'stabil')
  // Abschließende Durchsicht K1: Das Ergebnis je Mieter nennt denselben Ausgleich wie Mietkonto und offene Posten.
  const overview = await s.api<SettlementOverview>('/api/settlement-overview?scope=property&period=2025')
  const shown = overview.parts[0]?.rows.find((r) => r.settled && r.tenancyId === a.id)
  assert.deepEqual(shown?.settled ? [shown.openBalanceCents, shown.openOffsetCents] : [], [15000, 15000])
  // Integrationsdurchsicht 0.21 S1: Die Zahlungserinnerung zur Miete (#696) nennt die offenen Monate wie das Mietkonto,
  // fordert aber nur, was nach dem Ausgleich bleibt (850 € offen, davon 150 € ausgeglichen, zu zahlen 700 €).
  const reminder = (await s.api<RentStatementView>(`/api/rentledger/2026/statement/${a.id}`)).reminder
  assert.equal(reminder.totalCents, 85000)
  assert.deepEqual(reminder.arrearsOffset, { cents: 15000, labels: [before.label], remainingCents: 70000, creditCents: 15000 })
  assert.equal((await s.api<RentStatementView>(`/api/rentledger/2025/statement/${a.id}`)).reminder.arrearsOffset?.remainingCents, 70000, 'auch aus dem Auszug eines Vorjahres')
  assert.equal((await json(s, 'POST', '/api/settlement-claims/offset', { key: before.key, cents: 15000 })).status, 404, 'keine Buchung des Ausgleichs')
  assert.equal((await s.api<Payment[]>('/api/payments')).length, 17)
}))

// #790, siebte Durchsicht M2, achte Durchsicht: Das Guthaben laut Brief ausgezahlt, danach tilgt eine Miete mit dem Monat
// Dezember 2025 die alte Vorauszahlung (ohne Monat nicht mehr, abschließende Durchsicht S1). Offen bleibt genau das Nachgezahlte (15000), und der Rückstand ist um dieselbe Miete höher; der
// Ausgleich ist nach der Formel min(Rückstand, offenes Guthaben, Nachgezahltes) = 15000. Die Auszahlung des Briefguthabens
// mindert ihn nicht, weil sie das Nachgezahlte nicht berührt.
test('#790 siebte Durchsicht M2: eine Auszahlung des Briefguthabens mindert den Ausgleich nicht', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const a = await tenancy(s, 'EG', { prepaymentOverrides: { '2025-01': 165000 } })
  const rent = (date: string, month?: string, cents = 85000, kind?: string) => s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: a.id, date, amountCents: cents, ...(kind ? { kind } : {}), ...(month ? { designatedMonth: month } : {}) }) })
  for (let m = 1; m <= 11; m++) await rent(`2025-${String(m).padStart(2, '0')}-03`, `2025-${String(m).padStart(2, '0')}`)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 150000, key: 'area' }) })
  await close(s, '2026-02-20')
  const due = (await claims(s)).claims[0]?.dueCents ?? assert.fail('Posten fehlt')
  assert.ok(due < 0, 'Guthaben laut Brief')
  await rent('2026-01-03', '2026-01'); await rent('2026-02-03', '2026-02')
  await rent('2026-02-25', undefined, due, 'settlement')
  await rent('2026-03-03', '2025-12')
  await rent('2026-04-03', '2026-04'); await rent('2026-05-04', '2026-05')
  const c = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
  assert.deepEqual([c.openCents, c.laterPrepaymentCents, c.rentArrearsOffsetCents], [-15000, 15000, 15000])
}))

// #790, abschließende Durchsicht S1: der häufigste Ablauf. Vorauszahlung 100 € im Monat, November und Dezember 2025 gar
// nicht gezahlt; abgeschlossen mit „Gezahlte ansetzen“ (1.000 statt 1.200 €), der Brief verlangt die 200 € mit. Der Mieter
// zahlt den Briefbetrag als „Abrechnung“, danach die offene Kaltmiete und jede Miete ohne Monat. Die offenen
// Vorauszahlungen stecken in der Nachzahlung des Briefs; eine spätere Zahlung ohne Monat tilgt sie nicht noch einmal.
// Sonst stünden dauerhaft 200 € Rückstand im Mietkonto und ein Ausgleich am Posten.
test('#790: nach „Gezahlte ansetzen“ tilgt eine Miete ohne Monat nicht die Vorauszahlung im Brief', async () => {
  // Abgeschlossen am 02.01.2026, gezahlt wird danach: ein zweiter Start auf demselben Ordner mit späterem Tag.
  const first = await startServerIn(fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-test-')), { NKA_TEST_TODAY: '2026-01-02' })
  let tenancyId = ''
  let due = 0
  try {
    const a = await tenancy(first, 'EG', { prepayments: [{ from: '2025-01', monthlyCents: 10000 }] })
    tenancyId = a.id
    for (let m = 1; m <= 10; m++) await first.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId, date: `2025-${String(m).padStart(2, '0')}-03`, amountCents: 80000 }) })
    await first.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 120000, key: 'area' }) })
    const asked = await json(first, 'POST', '/api/settlement/2025-01/close', {})
    assert.equal(asked.status, 409, await asked.clone().text())
    const token = ((await asked.json()) as { prepaymentToken?: string }).prepaymentToken ?? assert.fail('keine Rückfrage zu den Vorauszahlungen')
    const closed = await json(first, 'POST', '/api/settlement/2025-01/close', { prepaymentChoice: { token, choices: { [tenancyId]: 'paid' } } })
    assert.equal(closed.status, 201, await closed.clone().text())
    assert.equal((await json(first, 'PUT', '/api/settlement/2025-01/close', { sentAt: '2026-01-02' })).status, 200)
    due = (await claims(first)).claims[0]?.dueCents ?? assert.fail('Posten fehlt')
    assert.equal(due, 20000, 'Kosten 1.200 €, angesetzt 1.000 € von 1.200 €: Nachzahlung 200 €')
  } catch (e) {
    first.stop()
    throw e
  }
  first.child.kill()
  await waitForExit(first.child)
  // Abgeschlossen am 02.01.2026: `closedAt` setzt der Server nach der Uhr des Rechners, nicht nach NKA_TEST_TODAY. Maßgeblich
  // ist dieser Tag (absorbedPrepayments.ts); die Zahlungen danach sind die, die sich an die Anrechnung halten.
  const beside = await besideServer(first.dataDir)
  beside.exec("UPDATE closed_settlements SET closed_at = '2026-01-02T10:00:00.000Z'")
  beside.close()
  const s = await startServerIn(first.dataDir, { NKA_TEST_TODAY: '2026-05-15' })
  try {
    const rent = (date: string, cents = 80000) => s.api<Payment>('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId, date, amountCents: cents }) })
    await pay(s, tenancyId, '2026-01-20', due)
    await rent('2026-01-03')
    await rent('2026-01-25', 140000)
    for (let m = 2; m <= 5; m++) await rent(`2026-0${m}-03`)
    const c = (await claims(s)).claims[0] ?? assert.fail('Posten fehlt')
    assert.deepEqual([c.openCents, c.laterPrepaymentCents, c.rentArrearsOffsetCents], [0, undefined, undefined])
    const ledger = await s.api<{ rows: { tenancyId: string; arrearsCents: number }[] }>('/api/rentledger/2026')
    assert.equal(ledger.rows.find((r) => r.tenancyId === tenancyId)?.arrearsCents, 0, 'kein Rückstand')
    // Wieder geöffnet, gehören die Vorauszahlungen keiner abgeschlossenen Abrechnung mehr an: Die Miete ohne Monat tilgt
    // sie wieder (§ 366 Abs. 2 BGB), und die 200 € fehlen wie vor dem Abschluss im Mietkonto.
    assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
    const reopened = await s.api<{ rows: { tenancyId: string; arrearsCents: number }[] }>('/api/rentledger/2026')
    assert.equal(reopened.rows.find((r) => r.tenancyId === tenancyId)?.arrearsCents, 20000, 'die Tilgung wie ohne Abschluss')
  } finally {
    s.stop()
  }
})

// Zweite Durchsicht, 1: Ergebnis 0 nach dem Wiederöffnen, der Posten besteht nur durch die zugeordnete Auszahlung. Die
// Rückzahlung lässt sich ihm zuordnen; ohne Zuordnung tilgte sie die ältere Nachzahlung aus 2024.
test('Zweite Durchsicht 1: Rückzahlung lässt sich einem Posten mit Ergebnis 0 zuordnen, die ältere Nachzahlung bleibt offen', () => withEnv({ NKA_TEST_TODAY: '2026-05-15' }, async (s) => {
  const a = await tenancy(s, 'EG', { start: '2024-01-01', prepayments: [{ from: '2024-01', monthlyCents: 15000 }], baseRents: [{ from: '2024-01', monthlyCents: 70000 }] })
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2024-01', category: 'Grundsteuer', description: 'Grundsteuer 2024', amountCents: 190000, key: 'area' }) })
  assert.equal((await json(s, 'POST', '/api/settlement/2024-01/close', {})).status, 201)
  assert.equal((await json(s, 'PUT', '/api/settlement/2024-01/close', { sentAt: '2025-02-20' })).status, 200)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer 2025', amountCents: 168100, key: 'area' }) })
  await close(s, '2026-02-20')
  const credit = (await claims(s)).claims.find((c) => c.dueCents === -11900) ?? assert.fail('Posten 2025 fehlt')
  await s.api('/api/payments', { method: 'POST', body: JSON.stringify({ tenancyId: a.id, date: '2026-03-01', amountCents: -11900, kind: 'settlement', designatedSettlement: credit.designation }) })
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: '2025-01', category: 'Müllabfuhr', description: 'Müll', amountCents: 11900, key: 'area' }) })
  await close(s, '2026-05-02')
  const before = await claims(s)
  assert.deepEqual(before.claims.map((c) => [c.label, c.dueCents, c.openCents, c.designatedPayment ?? false]), [['Abrechnung 2025', 0, 11900, true], ['Abrechnung 2024', 10000, 10000, false]])
  const res = await json(s, 'POST', '/api/payments', { tenancyId: a.id, date: '2026-05-10', amountCents: 11900, kind: 'settlement', designatedSettlement: credit.designation })
  assert.equal(res.status, 201, await res.clone().text())
  assert.deepEqual((await claims(s)).claims.map((c) => [c.label, c.openCents]), [['Abrechnung 2025', 0], ['Abrechnung 2024', 10000]])
}))

test('#1336: 2025 bezahlt, danach 2024 abgeschlossen: überall bleibt 2025 bezahlt, auch nach Wiederöffnen und neuem Abschluss ohne Versanddatum', () => withEnv({ NKA_TEST_TODAY: '2026-12-01' }, async (s) => {
  const a = await tenancy(s, 'EG', { start: '2024-01-01', end: '2025-12-31', prepayments: [{ from: '2024-01', monthlyCents: 15000 }] })
  // Vorauszahlung je Jahr 1.800 €: Nachzahlung 2024 150 €, 2025 200 €
  for (const [year, amountCents] of [[2024, 195000], [2025, 200000]] as const) {
    await s.api('/api/costItems', { method: 'POST', body: JSON.stringify({ period: `${year}-01`, category: 'Grundsteuer', description: 'Grundsteuer', amountCents, key: 'area' }) })
  }
  const closeYear = async (year: number, sentAt?: string) => {
    const url = `/api/settlement/${year}-01/close`
    const res = await json(s, 'POST', url, {})
    assert.equal(res.status, 201, await res.clone().text())
    if (sentAt !== undefined) assert.equal((await json(s, 'PUT', url, { sentAt })).status, 200)
  }
  const open = async () => {
    const list = (await claims(s)).claims
    const overview = async (year: number) => { const r = (await s.api<SettlementOverview>(`/api/settlement-overview?scope=property&period=${year}`)).parts[0]?.rows.find((x) => x.settled && x.tenancyId === a.id); return r?.settled ? r.openBalanceCents : null }
    const deposit = (await s.api<DepositStatementInfo[]>('/api/deposit-entries/statements')).find((x) => x.tenancyId === a.id)?.last
    return { claims: list.map((c) => [c.label, c.openCents]), overview: [await overview(2024), await overview(2025)], deposit: deposit?.openCents }
  }
  await closeYear(2025, '2026-03-01')
  await pay(s, a.id, '2026-03-10', 20000)
  await closeYear(2024)
  const expected = { claims: [['Abrechnung 2025', 0], ['Abrechnung 2024', 15000]], overview: [-15000, 0], deposit: 0 }
  assert.deepEqual(await open(), expected)
  assert.equal((await json(s, 'DELETE', '/api/settlement/2025-01/close')).status, 200)
  await closeYear(2025)
  assert.deepEqual(await open(), expected)
}))
