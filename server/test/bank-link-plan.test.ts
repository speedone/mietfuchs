// Zuordnungen planen (#188, Teil 2): aus den Entscheidungen des Vermieters werden Zahlungen, Kautionsbuchungen und
// Verknüpfungen, oder Probleme. Nichts ohne Entscheidung; der Monat wird nie gesetzt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkToken, parseLinkDecisions, planBankLinks, type LinkDecision, type LinkPart } from '../src/bank/linkPlan.ts'
import type { MatchContext } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import type { Payment } from '../../shared/types.ts'

const tx = (id: string, amountCents: number, over: Partial<BankTransaction> = {}): BankTransaction => ({
  id, accountId: 'a', importId: 'i', bookingDate: '2025-03-03', valueDate: null, amountCents, counterpartyName: 'Erika Beispiel',
  counterpartyIban: 'DE02120300000000202051', ultimatePartyName: null, purpose: 'Miete März', bankReference: null, endToEndId: null,
  reversal: false, fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null, ...over,
})
const open = (...txs: BankTransaction[]) => txs.map((t) => ({ tx: t, openCents: t.amountCents }))

const payment = (id: string, amountCents: number, tenancyId = 't1'): Payment => ({ id, tenancyId, date: '2025-03-01', amountCents, kind: 'rent' })

const ctx = (over: Partial<MatchContext> = {}): MatchContext => ({
  tenancies: [{ id: 't1', start: '2025-01-01', end: null }, { id: 't2', start: '2025-01-01', end: null }],
  payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(), monthlySollCents: () => 80000, ...over,
})

const rent = (transactionId: string, amountCents: number, tenancyId = 't1'): LinkDecision =>
  ({ transactionId, parts: [{ tenancyId, amountCents, target: { type: 'newPayment', kind: 'rent' } }] })

test('Zuordnung: eine Mietzahlung je Entscheidung, Datum ist der Buchungstag, Notiz der gekürzte Zweck, kein Monat', () => {
  const long = 'Miete '.repeat(60)
  const p = planBankLinks([rent('x', 80000)], open(tx('x', 80000, { purpose: long })), ctx())
  assert.deepEqual(p.problems, [])
  assert.deepEqual(p.writes.payments, [{ transactionId: 'x', tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'rent', note: long.slice(0, 200) }])
  assert.ok(!('designatedMonth' in (p.writes.payments[0] ?? {})))
  assert.equal(p.sentence, '1 Zahlung gebucht.')
})

test('Zuordnung: aufteilen auf zwei Mietverhältnisse; mehr als der Umsatz ist ein Problem, weniger lässt den Rest offen', () => {
  const split: LinkDecision = { transactionId: 'x', parts: [
    { tenancyId: 't1', amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } },
    { tenancyId: 't2', amountCents: 70000, target: { type: 'newPayment', kind: 'rent' } },
  ] }
  const ok = planBankLinks([split], open(tx('x', 150000)), ctx())
  assert.deepEqual(ok.problems, [])
  assert.deepEqual(ok.writes.payments.map((w) => [w.tenancyId, w.amountCents]), [['t1', 80000], ['t2', 70000]])
  const tooMuch = planBankLinks([split], open(tx('x', 149999)), ctx())
  assert.deepEqual(tooMuch.problems, [{ transactionId: 'x', message: 'Die Teile ergeben mehr als den Umsatz (1.500,00 € statt 1.499,99 €).' }])
  const less = planBankLinks([rent('x', 80000)], open(tx('x', 150000)), ctx())
  assert.deepEqual(less.problems, [])
})

test('Zuordnung: ein Teil mit anderem Vorzeichen als der Umsatz oder über 0 € ist ein Problem', () => {
  assert.match(planBankLinks([rent('x', -80000)], open(tx('x', 80000)), ctx()).problems[0]?.message ?? '', /Vorzeichen/)
  assert.match(planBankLinks([rent('x', 0)], open(tx('x', 80000)), ctx()).problems[0]?.message ?? '', /Vorzeichen|0 €/)
})

test('Zuordnung: eine Kaution wird Kautionsbuchung mit positivem Betrag, auch die Rückzahlung', () => {
  const received = planBankLinks([{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 240000, target: { type: 'deposit', kind: 'received' } }] }], open(tx('x', 240000)), ctx())
  assert.deepEqual(received.writes.depositEntries, [{ transactionId: 'x', tenancyId: 't1', date: '2025-03-03', kind: 'received', amountCents: 240000, note: 'Miete März' }])
  assert.deepEqual(received.writes.payments, [])
  const refunded = planBankLinks([{ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: -240000, target: { type: 'deposit', kind: 'refunded' } }] }], open(tx('y', -240000)), ctx({ depositEntries: [{ id: 'd0', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 240000 }] }))
  assert.equal(refunded.writes.depositEntries[0]?.amountCents, 240000)
  assert.equal(refunded.writes.depositEntries[0]?.kind, 'refunded')
  const wrong = planBankLinks([{ transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: -240000, target: { type: 'deposit', kind: 'received' } }] }], open(tx('y', -240000)), ctx())
  assert.equal(wrong.problems.length, 1)
})

test('Zuordnung: erfasste Zahlung nur mit gleichem Mietverhältnis und Betrag und nur einmal', () => {
  const link = (paymentId: string, tenancyId = 't1', amountCents = 80000): LinkDecision => ({ transactionId: 'x', parts: [{ tenancyId, amountCents, target: { type: 'existingPayment', paymentId } }] })
  const c = ctx({ payments: [payment('p1', 80000), payment('p2', 80000, 't2')], linkedPaymentIds: new Set(['p2']) })
  const ok = planBankLinks([link('p1')], open(tx('x', 80000)), c)
  assert.deepEqual(ok.writes.existing, [{ transactionId: 'x', paymentId: 'p1' }])
  assert.equal(ok.sentence, '1 Umsatz mit erfasster Zahlung verknüpft.')
  assert.equal(planBankLinks([link('p1', 't2')], open(tx('x', 80000)), c).problems.length, 1, 'anderes Mietverhältnis')
  assert.equal(planBankLinks([link('p1', 't1', 70000)], open(tx('x', 80000)), c).problems.length, 1, 'anderer Betrag')
  assert.equal(planBankLinks([link('p2', 't2')], open(tx('x', 80000)), c).problems[0]?.message, 'Diese Zahlung ist schon einem Kontoumsatz zugeordnet.')
  assert.equal(planBankLinks([link('fehlt')], open(tx('x', 80000)), c).problems.length, 1)
  const twice = planBankLinks([link('p1'), { ...link('p1'), transactionId: 'y' }], open(tx('x', 80000), tx('y', 80000)), c)
  assert.equal(twice.problems.length, 1)
})

test('Zuordnung: ein erledigter Umsatz, ein fremdes Mietverhältnis und zwei Entscheidungen zu einem Umsatz sind Probleme', () => {
  assert.deepEqual(planBankLinks([rent('weg', 80000)], open(tx('x', 80000)), ctx()).problems, [{ transactionId: 'weg', message: 'Dieser Umsatz ist schon zugeordnet.' }])
  assert.match(planBankLinks([rent('x', 80000, 'fremd')], open(tx('x', 80000)), ctx()).problems[0]?.message ?? '', /Mietverhältnis/)
  assert.equal(planBankLinks([rent('x', 40000), rent('x', 40000)], open(tx('x', 80000)), ctx()).problems.length, 1)
})

test('Zuordnung: beiseitelegen und der Satz mit Einzahl und Mehrzahl', () => {
  const decisions: LinkDecision[] = [
    rent('a', 80000), rent('b', 80000), rent('c', 80000),
    { transactionId: 'd', parts: [{ tenancyId: 't1', amountCents: 240000, target: { type: 'deposit', kind: 'received' } }] },
    { transactionId: 'e', parts: [{ tenancyId: 't1', amountCents: 80000, target: { type: 'existingPayment', paymentId: 'p1' } }] },
    { transactionId: 'f', setAside: 'transfer' }, { transactionId: 'g', setAside: 'notRental' },
  ]
  const p = planBankLinks(decisions, open(tx('a', 80000), tx('b', 80000), tx('c', 80000), tx('d', 240000), tx('e', 80000), tx('f', -5000), tx('g', 100)), ctx({ payments: [payment('p1', 80000)] }))
  assert.deepEqual(p.problems, [])
  assert.deepEqual(p.writes.setAside, [{ transactionId: 'f', reason: 'transfer' }, { transactionId: 'g', reason: 'notRental' }])
  assert.equal(p.sentence, '3 Zahlungen gebucht, 1 Kautionsbuchung, 1 Umsatz mit erfasster Zahlung verknüpft, 2 beiseitegelegt.')
})

test('Zuordnung: die Marke hängt an Entscheidungen und Plan', () => {
  const a = planBankLinks([rent('x', 80000)], open(tx('x', 80000)), ctx())
  assert.equal(linkToken(a, [rent('x', 80000)]), linkToken(planBankLinks([rent('x', 80000)], open(tx('x', 80000)), ctx()), [rent('x', 80000)]))
  const b = planBankLinks([rent('x', 70000)], open(tx('x', 80000)), ctx())
  assert.notEqual(linkToken(a, [rent('x', 80000)]), linkToken(b, [rent('x', 70000)]))
  const other = planBankLinks([rent('x', 80000)], open(tx('x', 80000, { purpose: 'anders' })), ctx())
  assert.notEqual(linkToken(a, [rent('x', 80000)]), linkToken(other, [rent('x', 80000)]))
})

// Systemprüfung: Die Stammdaten führen die Kaution als „erhalten“, gebucht ist nichts. Die Ablehnung nennt dann den Weg.
test('Zuordnung: Rückzahlung der Kaution ohne gebuchten Eingang nennt den Weg über „Kaution führen“', () => {
  const refund: LinkDecision = { transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: -186000, target: { type: 'deposit', kind: 'refunded' } }] }
  const y = tx('y', -186000, { bookingDate: '2026-02-10' })
  const inStock = planBankLinks([refund], open(y), ctx({ tenancies: [{ id: 't1', start: '2025-01-01', end: null, depositCents: 186000, depositStatus: 'erhalten' }] }))
  assert.equal(inStock.problems[0]?.message,
    'Mehr als die Kaution hergibt: Am 10.02.2026 fehlten 1.860,00 €. Für dieses Mietverhältnis ist noch kein Eingang der Kaution gebucht; „erhalten“ in den Stammdaten ist nur eine Angabe ohne Buchung. Buchen Sie zuerst den Eingang: in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Kaution führen“. Danach lässt sich die Rückzahlung hier zuordnen.')
  const plain = planBankLinks([refund], open(y), ctx())
  assert.equal(plain.problems[0]?.message,
    'Mehr als die Kaution hergibt: Am 10.02.2026 fehlten 1.860,00 €. Für dieses Mietverhältnis ist noch kein Eingang der Kaution gebucht. Buchen Sie zuerst den Eingang: in den Stammdaten beim Mietverhältnis unter „Mehr“ bei „Kaution führen“. Danach lässt sich die Rückzahlung hier zuordnen.')
  // Mit gebuchtem Eingang, der nur nicht reicht, bleibt es beim bisherigen Satz.
  const short = planBankLinks([refund], open(y), ctx({ depositEntries: [{ id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 100000 }] }))
  assert.equal(short.problems[0]?.message, 'Mehr als die Kaution hergibt: Am 10.02.2026 fehlten 860,00 €.')
  // Eingang und Rückzahlung im selben Lauf: Der Eingang ist dann gebucht, kein Hinweis.
  const receipt: LinkDecision = { transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 100000, target: { type: 'deposit', kind: 'received' } }] }
  const both = planBankLinks([receipt, refund], open(tx('x', 100000, { bookingDate: '2025-01-05' }), y), ctx())
  assert.equal(both.problems[0]?.message, 'Mehr als die Kaution hergibt: Am 10.02.2026 fehlten 860,00 €.')
})

test('parseLinkDecisions: lehnt alles ab, was nicht der Form entspricht, mit einem Satz', () => {
  assert.deepEqual(parseLinkDecisions([rent('x', 80000), { transactionId: 'y', setAside: 'other' }]), { decisions: [rent('x', 80000), { transactionId: 'y', setAside: 'other' }] })
  for (const bad of [null, 'x', [{}], [{ transactionId: 'x' }], [{ transactionId: 'x', parts: [] }], [{ transactionId: 'x', setAside: 'privat' }],
    [{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 1.5, target: { type: 'newPayment', kind: 'rent' } }] }],
    [{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 100, target: { type: 'newPayment', kind: 'kaution' } }] }],
    [{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 100, target: { type: 'deposit', kind: 'applied' } }] }],
    [{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 100, target: { type: 'existingPayment' } }] }]]) {
    const r = parseLinkDecisions(bad)
    assert.ok('error' in r, JSON.stringify(bad))
    assert.match(r.error, /^Die Zuordnungen /)
  }
})

// ---------- Befunde der Durchsicht (Teil 2) ----------

test('Durchsicht I2: Verknüpfen mit einer erfassten Kautionsbuchung, nur passend und unverknüpft', () => {
  const d = { id: 'd1', tenancyId: 't1', date: '2025-03-01', kind: 'received' as const, amountCents: 240000 }
  const link = (depositEntryId: string, amountCents = 240000): LinkDecision => ({ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents, target: { type: 'existingDeposit', depositEntryId } }] })
  const ok = planBankLinks([link('d1')], open(tx('x', 240000)), ctx({ depositEntries: [d] }))
  assert.deepEqual(ok.problems, [])
  assert.deepEqual(ok.writes.existingDeposits, [{ transactionId: 'x', depositEntryId: 'd1' }])
  assert.equal(ok.sentence, '1 Umsatz mit erfasster Kautionsbuchung verknüpft.')
  assert.equal(planBankLinks([link('d1', 200000)], open(tx('x', 200000)), ctx({ depositEntries: [d] })).problems.length, 1, 'anderer Betrag')
  assert.equal(planBankLinks([link('d1')], open(tx('x', 240000)), ctx({ depositEntries: [d], linkedDepositEntryIds: new Set(['d1']) })).problems.length, 1)
  assert.equal(planBankLinks([link('d1', -240000)], open(tx('x', -240000)), ctx({ depositEntries: [d] })).problems.length, 1, 'Eingang an Ausgang')
})

test('Durchsicht I4: eine Rückzahlung über den Kautionsstand ist schon in der Vorschau ein Problem dieses Umsatzes', () => {
  const refund: LinkDecision = { transactionId: 'y', parts: [{ tenancyId: 't1', amountCents: -85000, target: { type: 'deposit', kind: 'refunded' } }] }
  const p = planBankLinks([rent('x', 80000), refund], open(tx('x', 80000), tx('y', -85000)), ctx())
  assert.deepEqual(p.problems.map((x) => x.transactionId), ['y'])
  assert.match(p.problems[0]?.message ?? '', /Mehr als die Kaution hergibt/)
  assert.equal(p.writes.payments.length, 1, 'der andere Umsatz bleibt buchbar')
  const enough = planBankLinks([refund], open(tx('y', -85000)), ctx({ depositEntries: [{ id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 240000 }] }))
  assert.deepEqual(enough.problems, [])
})

// #693: Der Monat laut Verwendungszweck kommt nur als Entscheidung, nie aus dem Zweck von selbst.
const rentFor = (transactionId: string, designatedMonth: string, over: { kind?: 'rent' | 'settlement' } = {}): LinkDecision =>
  ({ transactionId, parts: [{ tenancyId: 't1', amountCents: 80000, target: { type: 'newPayment', kind: over.kind ?? 'rent', designatedMonth } }] })

test('Zuordnung #693: ein Monat in der Entscheidung steht an der Zahlung, ohne ihn keiner, auch wenn der Zweck einen nennt', () => {
  const withMonth = planBankLinks([rentFor('x', '2025-01')], open(tx('x', 80000)), ctx())
  assert.deepEqual(withMonth.problems, [])
  assert.deepEqual(withMonth.writes.payments, [{ transactionId: 'x', tenancyId: 't1', date: '2025-03-03', amountCents: 80000, kind: 'rent', designatedMonth: '2025-01', note: 'Miete März' }])
  const without = planBankLinks([rent('x', 80000)], open(tx('x', 80000)), ctx())
  assert.ok(!('designatedMonth' in (without.writes.payments[0] ?? {})))
  assert.notEqual(linkToken(withMonth, [rentFor('x', '2025-01')]), linkToken(without, [rent('x', 80000)]))
})

test('Zuordnung #693: ein Monat außerhalb des Mietverhältnisses oder an einer Abrechnungszahlung ist ein Problem', () => {
  const ended = ctx({ tenancies: [{ id: 't1', start: '2025-02-10', end: '2025-06-30' }] })
  assert.deepEqual(planBankLinks([rentFor('x', '2025-02')], open(tx('x', 80000)), ended).problems, [])
  assert.deepEqual(planBankLinks([rentFor('x', '2025-06')], open(tx('x', 80000)), ended).problems, [])
  for (const month of ['2025-01', '2025-07']) {
    const p = planBankLinks([rentFor('x', month)], open(tx('x', 80000)), ended)
    assert.deepEqual(p.problems, [{ transactionId: 'x', message: 'Der Monat laut Verwendungszweck liegt außerhalb des Mietverhältnisses. Das Mietverhältnis besteht von 10.02.2025 bis 30.06.2025.' }])
    assert.deepEqual(p.writes.payments, [])
  }
  const settlement = planBankLinks([rentFor('x', '2025-03', { kind: 'settlement' })], open(tx('x', 80000)), ctx())
  assert.deepEqual(settlement.problems, [{ transactionId: 'x', message: 'Eine Zahlung aus der Abrechnung gilt dem Saldo, nicht einem Monat. Entfernen Sie den Monat laut Verwendungszweck oder stellen Sie die Art auf Miete.' }])
})

test('Zuordnung #693: der Monat wird als JJJJ-MM gelesen, alles andere ist nicht lesbar', () => {
  const body = (designatedMonth: unknown) => [{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 80000, target: { type: 'newPayment', kind: 'rent', designatedMonth } }] }]
  assert.deepEqual(parseLinkDecisions(body('2025-03')), { decisions: [rentFor('x', '2025-03')] })
  assert.deepEqual(parseLinkDecisions(body(undefined)), { decisions: [rent('x', 80000)] })
  for (const bad of ['2025-13', '03/2025', 'März', '', 202503, null]) assert.ok('error' in parseLinkDecisions(body(bad)), String(bad))
})

test('Zuordnung #769: eine Sammelüberweisung, ein Teil neu, einer mit der erfassten Zahlung des anderen Mietverhältnisses', () => {
  const flat: LinkPart = { tenancyId: 't1', amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } }
  const parking: LinkPart = { tenancyId: 't2', amountCents: 5950, target: { type: 'existingPayment', paymentId: 'p2' } }
  const both: LinkDecision = { transactionId: 'x', parts: [flat, parking] }
  const plan = planBankLinks([both], open(tx('x', 85950)), ctx({ payments: [payment('p2', 5950, 't2')] }))
  assert.deepEqual(plan.problems, [])
  assert.deepEqual(plan.writes.payments.map((w) => [w.tenancyId, w.amountCents, w.transactionId]), [['t1', 80000, 'x']])
  assert.deepEqual(plan.writes.existing, [{ transactionId: 'x', paymentId: 'p2' }])
  assert.equal(plan.sentence, '1 Zahlung gebucht, 1 Umsatz mit erfasster Zahlung verknüpft.')
  // Die erfasste Zahlung gehört zum anderen Mietverhältnis: Problem des Umsatzes, nichts wird gebucht.
  const wrong = planBankLinks([{ transactionId: 'x', parts: [flat, { ...parking, tenancyId: 't1' }] }], open(tx('x', 85950)), ctx({ payments: [payment('p2', 5950, 't2')] }))
  assert.equal(wrong.problems.length, 1)
  assert.deepEqual(wrong.writes.payments, [])
})

test('Zuordnung (#1035): Zahlung auf eine Forderung nur mit Bestimmung, ohne Monat; die Forderung prüft der Bestand', () => {
  const claim = (target: LinkPart['target']): LinkDecision => ({ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 8000, target }] })
  const ok = planBankLinks([claim({ type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' })], open(tx('x', 8000)), ctx())
  assert.deepEqual(ok.problems, [])
  assert.deepEqual(ok.writes.payments.map((p) => [p.kind, p.designatedClaim]), [['tenantClaim', 'kleinreparatur:k1']])
  for (const [target, text] of [
    [{ type: 'newPayment', kind: 'tenantClaim' }, /Für Forderung/],
    [{ type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1', designatedMonth: '2025-03' }, /nicht einem Monat/],
    [{ type: 'newPayment', kind: 'rent', designatedClaim: 'kleinreparatur:k1' }, /Nur eine Zahlung der Art „Forderung“/],
  ] as const) {
    const p = planBankLinks([claim(target)], open(tx('x', 8000)), ctx())
    assert.match(p.problems.map((x) => x.message).join(' '), text, JSON.stringify(target))
  }
  const gone = planBankLinks([claim({ type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:weg' })], open(tx('x', 8000)), ctx(), () => null, () => 'Diese Kleinreparatur ist keinem Mieter (mehr) zugeordnet.')
  assert.match(gone.problems[0]?.message ?? '', /keinem Mieter/)
  // Lesen: Art und Form der Bestimmung.
  const parsed = parseLinkDecisions([{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 8000, target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' } }] }])
  assert.ok('decisions' in parsed)
  assert.ok('error' in parseLinkDecisions([{ transactionId: 'x', parts: [{ tenancyId: 't1', amountCents: 8000, target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'quatsch' } }] }]))
})
