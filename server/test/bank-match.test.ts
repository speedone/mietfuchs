// Vorschlag zu einem offenen Kontoumsatz (#188, Teil 2): Mietverhältnis über die IBAN, schon erfasste Zahlung, Art und
// Ampel. Regeln: docs/superpowers/specs/2026-11-12-kontoauszug-design.md, „Zuordnen und Buchen“.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { linkedCents, openCents, suggest, suggestWithSettlement, type MatchContext, type MatchTenancy, type Suggestion } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import { closedBalancesOf, openSettlementsOf, type ClosedBalance, type OpenSettlement, type RentAccount } from '../src/bank/settlementMatch.ts'
import { isReturnBookingText, namesReturn } from '../src/bank/returns.ts'
import { periodKey } from '../../shared/period.ts'
import type { DepositEntry, HeatingPlant, Payment, Property } from '../../shared/types.ts'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { stampFrozen } from '../src/frozenStand.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'

const TENANT = 'DE02120300000000202051'
const PAYER = 'DE44500105175407324931'

const tx = (bookingDate: string, amountCents: number, over: Partial<BankTransaction> = {}): BankTransaction => ({
  id: 'x', accountId: 'a', importId: 'i', bookingDate, valueDate: bookingDate, amountCents, counterpartyName: 'Erika Beispiel',
  counterpartyIban: TENANT, ultimatePartyName: null, purpose: 'Miete', bankReference: null, endToEndId: null, reversal: false,
  fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null, ...over,
})

const tenancy = (over: Partial<MatchTenancy> = {}): MatchTenancy => ({ id: 't1', iban: TENANT, start: '2025-01-01', end: null, depositCents: 240000, ...over })

const ctx = (over: Partial<MatchContext> = {}): MatchContext => ({
  tenancies: [tenancy()], payers: [], payments: [], linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(),
  monthlySollCents: () => 80000, ...over,
})

const payment = (id: string, date: string, amountCents: number, tenancyId = 't1'): Payment => ({ id, tenancyId, date, amountCents, kind: 'rent' })

test('Vorschlag: Mietverhältnis über die IBAN des Mieters, Betrag wie Monatsmiete ist grün', () => {
  assert.deepEqual(suggest(tx('2025-03-03', 80000), ctx()), {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete',
  })
})

test('Vorschlag: über einen gemerkten Zahler; IBAN mit Leerzeichen und klein trifft', () => {
  const viaPayer = suggest(tx('2025-03-03', 80000, { counterpartyIban: PAYER }), ctx({ payers: [{ id: 'z', tenancyId: 't1', iban: PAYER, name: null }] }))
  assert.equal(viaPayer?.tenancyId, 't1')
  const spaced = suggest(tx('2025-03-03', 80000), ctx({ tenancies: [tenancy({ iban: 'de02 1203 0000 0000 2020 51' })] }))
  assert.equal(spaced?.tenancyId, 't1')
})

test('Vorschlag: zwei Mietverhältnisse mit derselben IBAN, nur wenn am Buchungstag genau eines läuft', () => {
  const old = tenancy({ id: 'alt', start: '2024-01-01', end: '2025-02-28' })
  const next = tenancy({ id: 'neu', start: '2025-03-01' })
  assert.equal(suggest(tx('2025-03-03', 80000), ctx({ tenancies: [old, next] }))?.tenancyId, 'neu')
  assert.equal(suggest(tx('2025-02-03', 80000), ctx({ tenancies: [old, next] }))?.tenancyId, 'alt')
  assert.equal(suggest(tx('2025-03-03', 80000), ctx({ tenancies: [tenancy({ id: 'a' }), tenancy({ id: 'b' })] })), null)
  assert.equal(suggest(tx('2023-03-03', 80000), ctx({ tenancies: [old, next] })), null)
})

test('ohne Vorschlag nennt der Server den Grund: keine IBAN, IBAN unbekannt, mehrdeutig (#769)', () => {
  const why = (t: BankTransaction, c: MatchContext) => suggestWithSettlement(t, c).noSuggestion
  assert.deepEqual(why(tx('2025-03-03', 80000, { counterpartyIban: null }), ctx()), { reason: 'noIban' })
  assert.deepEqual(why(tx('2025-03-03', 80000, { counterpartyIban: 'DE75512108001245126199' }), ctx()), { reason: 'unknownIban' })
  const two = ctx({ tenancies: [tenancy({ id: 'a' }), tenancy({ id: 'b' })] })
  assert.deepEqual(why(tx('2025-03-03', 80000), two), { reason: 'ambiguous', tenancyIds: ['a', 'b'] })
  // Beide beendet, keines läuft am Buchungstag: ebenfalls mehrdeutig, mit beiden.
  const ended = ctx({ tenancies: [tenancy({ id: 'a', end: '2025-01-31' }), tenancy({ id: 'b', start: '2025-02-01', end: '2025-02-28' })] })
  assert.deepEqual(why(tx('2025-03-03', 80000), ended), { reason: 'ambiguous', tenancyIds: ['a', 'b'] })
  assert.equal(why(tx('2025-03-03', 80000), ctx()), null, 'mit Vorschlag kein Grund')
})

// #769: Wohnung und Garage desselben Mieters, dieselbe IBAN, beide laufen.
const FLAT = tenancy({ id: 'wohnung' })
// Ohne Kaution: Ein Drittel der Kaution von 2.400 € wäre die Miete der Wohnung (Durchsicht M2b).
const GARAGE = tenancy({ id: 'garage', depositCents: undefined })
const soll = (id: string): number => (id === 'wohnung' ? 80000 : 9500)

test('Vorschlag: dieselbe IBAN an zwei laufenden Mietverhältnissen, der Betrag passt zur Monatsmiete von genau einem: grün (#769, Stufe 1)', () => {
  const both = ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll })
  for (const [amount, id] of [[9500, 'garage'], [80000, 'wohnung']] as const) {
    const s = suggest(tx('2025-03-03', amount), both)
    assert.equal(s?.tenancyId, id)
    assert.equal(s?.light, 'green', 'so grün wie bei einer eindeutigen IBAN')
    assert.deepEqual(s?.target, { type: 'newPayment', kind: 'rent' })
    assert.equal(s?.reason, 'IBAN bekannt, Betrag wie Monatsmiete; die IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis')
  }
})

test('Vorschlag: dieselbe IBAN an zwei laufenden Mietverhältnissen, gelb statt grün, wo der Betrag nicht sicher entscheidet (#769, Stufe 1)', () => {
  const yellowReason = 'IBAN bekannt, Betrag wie Monatsmiete. Die IBAN steht auch bei einem anderen Mietverhältnis, und der Betrag könnte zu diesem gehören, etwa als Miete eines anderen Monats, Kaution, Nachzahlung oder Rückstand. Bitte prüfen Sie.'
  const check = (c: MatchContext, why: string, amount = 9500) => {
    const s = suggest(tx('2025-03-03', amount), c)
    assert.equal(s?.tenancyId, 'garage', why)
    assert.equal(s?.light, 'yellow', why)
    assert.equal(s?.reason, yellowReason, why)
  }
  // Das Soll der Wohnung ist im Buchungsmonat unbekannt: Der Betrag könnte ihre Miete sein.
  check(ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: (id, m) => (id === 'wohnung' ? (m === '2025-03' ? null : 80000) : 9500) }), 'Soll der Wohnung unbekannt')
  // Der Betrag gleicht dem Soll der Wohnung im Vormonat (vor einer Mieterhöhung) oder im Folgemonat (Einzug, anteilig).
  check(ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: (id, m) => (id === 'wohnung' ? (m === '2025-02' ? 9500 : 80000) : 9500) }), 'Soll der Wohnung im Vormonat')
  check(ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: (id, m) => (id === 'wohnung' ? (m === '2025-04' ? 9500 : 80000) : 9500) }), 'Soll der Wohnung im Folgemonat')
  // Die IBAN steht nur als gemerkter Zahler an beiden (etwa ein Amt für zwei Mieter): Das Soll allein ist dann kein sicherer Beleg.
  const payers = [{ id: 'z1', tenancyId: 'wohnung', iban: PAYER, name: null }, { id: 'z2', tenancyId: 'garage', iban: PAYER, name: null }]
  const viaPayer = suggest(tx('2025-03-03', 9500, { counterpartyIban: PAYER }), ctx({ tenancies: [tenancy({ id: 'wohnung', iban: null }), tenancy({ id: 'garage', iban: null })], payers, monthlySollCents: soll }))
  assert.equal(viaPayer?.tenancyId, 'garage')
  assert.equal(viaPayer?.light, 'yellow', 'gemerkter Zahler an mehreren Mietverhältnissen')
  assert.equal(viaPayer?.reason, 'Die IBAN steht bei mehreren Mietverhältnissen; der Betrag passt nur zur Monatsmiete dieses Mietverhältnisses. Bitte prüfen Sie.')
  // Innen gelb bleibt gelb: der Monat laut Verwendungszweck, wenn er die Tilgung ändert.
  const named = suggest(tx('2025-03-03', 9500, { purpose: 'Miete Februar 2025' }), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll }))
  assert.equal(named?.light, 'yellow')
  assert.deepEqual(named?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-02' })
})

test('Vorschlag: dieselbe IBAN an zwei laufenden Mietverhältnissen, passt keines oder beide, bleibt es offen (#769)', () => {
  const sameSoll = ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: () => 80000 })
  assert.equal(suggest(tx('2025-03-03', 80000), sameSoll), null)
  assert.deepEqual(suggestWithSettlement(tx('2025-03-03', 80000), sameSoll).noSuggestion, { reason: 'ambiguous', tenancyIds: ['wohnung', 'garage'] })
  const different = ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll })
  assert.equal(suggest(tx('2025-03-03', 12345), different), null)
  assert.equal(suggest(tx('2025-03-03', -9500), different), null)
})

test('Vorschlag: dieselbe IBAN an zwei laufenden Mietverhältnissen, genau eine erfasste Zahlung löst auf, grün (#769, Stufe 1)', () => {
  const c = ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, payments: [payment('p1', '2025-03-02', 12345, 'garage')] })
  const s = suggest(tx('2025-03-03', 12345), c)
  assert.equal(s?.tenancyId, 'garage')
  assert.equal(s?.light, 'green')
  assert.deepEqual(s?.target, { type: 'existingPayment', paymentId: 'p1' })
  assert.equal(s?.reason, 'Zahlung vom 02.03.2025 schon erfasst; die IBAN steht bei mehreren Mietverhältnissen, der Betrag passt nur zu diesem Mietverhältnis')
  // Ist die Zahlung 8 bis 15 Tage entfernt, ist sie innen nur ein Hinweis: gelb.
  const far = suggest(tx('2025-03-03', 12345), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, payments: [payment('p1', '2025-03-14', 12345, 'garage')] }))
  assert.equal(far?.light, 'yellow')
  // Eine schon verknüpfte Zahlung entscheidet nichts.
  assert.equal(suggest(tx('2025-03-03', 12345), { ...c, linkedPaymentIds: new Set(['p1']) }), null)
})

// #769, Durchsicht M1: Vor- und Folgemonat aller Mietverhältnisse mit dieser IBAN, auch der nicht laufenden.
const sollBy = (table: Record<string, Record<string, number>>) => (id: string, m: string): number | null => table[id]?.[m] ?? null
const greenOrNot = (s: ReturnType<typeof suggest>) => [s?.tenancyId, s?.light]

test('Durchsicht M1: ein Mietverhältnis mit derselben Miete beginnt bald: nicht grün, bei zwei und bei einem laufenden', () => {
  const t1 = tenancy({ id: 't1', start: '2024-01-01' })
  const t0 = tenancy({ id: 't0', start: '2024-01-01' })
  const x = tenancy({ id: 'x', start: '2025-04-02' })
  // X beginnt am 02.04. mit derselben Miete. Eingang am 21.03.: Miete von t1 oder die erste Miete von X im Voraus.
  const wide = sollBy({ t1: { '2025-02': 42500, '2025-03': 42500, '2025-04': 42500 }, t0: { '2025-02': 90000, '2025-03': 90000, '2025-04': 90000 }, x: { '2025-04': 42500 } })
  // Gegenprobe: X mit anderer Miete (anteilig im April, voll erst im Mai).
  const monthly = sollBy({ t1: { '2025-02': 42500, '2025-03': 42500, '2025-04': 42500 }, t0: { '2025-02': 90000, '2025-03': 90000, '2025-04': 90000 }, x: { '2025-04': 41083, '2025-05': 42500 } })
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-21', 42500), ctx({ tenancies: [t1, t0, x], monthlySollCents: wide }))), ['t1', 'yellow'], 'zwei laufen')
  // Nur t1 läuft am Buchungstag (auf main schon grün): ebenso gelb.
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-21', 42500), ctx({ tenancies: [t1, x], monthlySollCents: wide }))), ['t1', 'yellow'], 'eines läuft')
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-21', 42500), ctx({ tenancies: [t1, t0, x], monthlySollCents: monthly }))), ['t1', 'green'])
})

test('Durchsicht M1: ein beendetes Mietverhältnis mit derselben Miete, der Eingang kommt nach dem Ende: nicht grün', () => {
  const ended = tenancy({ id: 'alt', start: '2024-01-01', end: '2025-04-03' })
  const running = tenancy({ id: 'neu', start: '2024-01-01' })
  const garage = tenancy({ id: 'garage', start: '2024-01-01' })
  const monthly = sollBy({ alt: { '2025-03': 70000, '2025-04': 7000 }, neu: { '2025-03': 70000, '2025-04': 70000, '2025-05': 70000 }, garage: { '2025-03': 9500, '2025-04': 9500, '2025-05': 9500 } })
  assert.deepEqual(greenOrNot(suggest(tx('2025-04-18', 70000), ctx({ tenancies: [ended, running, garage], monthlySollCents: monthly }))), ['neu', 'yellow'], 'zwei laufen')
  assert.deepEqual(greenOrNot(suggest(tx('2025-04-18', 70000), ctx({ tenancies: [ended, running], monthlySollCents: monthly }))), ['neu', 'yellow'], 'eines läuft')
  // Ein lange beendetes Mietverhältnis (Mieter zog in eine andere Wohnung desselben Hauses) hindert nichts.
  const long = tenancy({ id: 'alt', start: '2020-01-01', end: '2023-12-31' })
  assert.deepEqual(greenOrNot(suggest(tx('2025-04-18', 70000), ctx({ tenancies: [long, running], monthlySollCents: sollBy({ alt: { '2023-12': 70000 }, neu: { '2025-04': 70000 } }) }))), ['neu', 'green'])
})

test('Durchsicht M2: Betrag gleich zwei oder drei Monatsmieten eines anderen: nicht grün', () => {
  const a = tenancy({ id: 'a' })
  const b = tenancy({ id: 'b' })
  const two = sollBy({ a: { '2025-02': 119000, '2025-03': 119000, '2025-04': 119000 }, b: { '2025-02': 59500, '2025-03': 59500, '2025-04': 59500 } })
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 119000), ctx({ tenancies: [a, b], monthlySollCents: two }))), ['a', 'yellow'], 'zweimal B')
  const three = sollBy({ a: { '2025-02': 120000, '2025-03': 120000, '2025-04': 120000 }, b: { '2025-02': 40000, '2025-03': 40000, '2025-04': 40000 } })
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 120000), ctx({ tenancies: [a, b], monthlySollCents: three }))), ['a', 'yellow'], 'dreimal B')
  // Zwei Monate mit verschiedenem Soll (nach einer Mieterhöhung): Februar und März zusammen.
  const rise = sollBy({ a: { '2025-02': 110000, '2025-03': 110000, '2025-04': 110000 }, b: { '2025-02': 50000, '2025-03': 60000, '2025-04': 60000 } })
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 110000), ctx({ tenancies: [a, b], monthlySollCents: rise }))), ['a', 'yellow'], 'Februar und März von B')
})

test('Durchsicht M2b: Betrag gleich Kaution, Kautionsrate, offener Nachzahlung oder Rückstand eines anderen: nicht grün', () => {
  const a = tenancy({ id: 'a', depositCents: undefined })
  const b = tenancy({ id: 'b', depositCents: 90000 })
  const monthly = sollBy({ a: { '2025-02': 30000, '2025-03': 30000, '2025-04': 30000 }, b: { '2025-02': 80000, '2025-03': 80000, '2025-04': 80000 } })
  const base = { tenancies: [a, b], monthlySollCents: monthly }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx(base))), ['a', 'yellow'], 'Rate der Kaution von B (ein Drittel)')
  const full = { tenancies: [a, tenancy({ id: 'b', depositCents: 30000 })], monthlySollCents: monthly }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx(full))), ['a', 'yellow'], 'Kaution von B')
  // Ist die Kaution von B ganz eingegangen, ist sie kein Kandidat mehr.
  const paid: DepositEntry = { id: 'd1', tenancyId: 'b', date: '2024-01-05', kind: 'received', amountCents: 90000 }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx({ ...base, depositEntries: [paid] }))), ['a', 'green'], 'Kaution gezahlt')
  // Keine Geldkaution (Bürgschaft): kein Kandidat.
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx({ ...base, tenancies: [a, tenancy({ id: 'b', depositCents: 90000, depositForm: 'guarantee' })] }))), ['a', 'green'], 'Bürgschaft')
  const settled = { ...base, depositEntries: [paid] }
  const open: OpenSettlement = { key: 'k', tenancyId: 'b', label: 'Abrechnung 2024', periodTo: '2024-12-31', sentAt: '2025-02-01', closedOn: '2025-02-01', dueCents: 30000, openCents: 30000 }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx({ ...settled, openSettlements: (id) => (id === 'b' ? [open] : []) }))), ['a', 'yellow'], 'Nachzahlung von B')
  const arrears: RentAccount = { arrearsCents: 30000, uncertain: false, month: null }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 30000), ctx({ ...settled, rentAccount: (id) => (id === 'b' ? arrears : { arrearsCents: 0, uncertain: false, month: null }) }))), ['a', 'yellow'], 'Rückstand von B')
})

test('Nachprüfung 1: der Betrag gleicht der Summe der Mieten zweier anderer Mietverhältnisse: nicht grün', () => {
  const flat = tenancy({ id: 'wohnung', depositCents: undefined })
  const parking = tenancy({ id: 'stellplatz', depositCents: undefined })
  const shop = tenancy({ id: 'laden', depositCents: undefined })
  const monthly = (id: string): number | null => ({ wohnung: 85000, stellplatz: 5950, laden: 90950 })[id] ?? null
  const s = suggest(tx('2025-03-03', 90950), ctx({ tenancies: [flat, parking, shop], monthlySollCents: monthly }))
  assert.deepEqual(greenOrNot(s), ['laden', 'yellow'], 'Wohnung und Stellplatz in einer Überweisung')
  assert.deepEqual(s?.doubt, { reason: 'IBAN bekannt, Betrag wie Monatsmiete', tenancyIds: ['wohnung', 'stellplatz'] })
})

test('Nachprüfung 2: die offene Kaution eines längst beendeten Mietverhältnisses hindert nicht; seine Nachzahlung und sein Rückstand schon', () => {
  const old = tenancy({ id: 'alt', start: '2018-01-01', end: '2022-12-31', depositCents: 210000 })
  const current = tenancy({ id: 'neu', start: '2023-01-01', depositCents: undefined })
  const monthly = (id: string): number | null => (id === 'neu' ? 70000 : null)
  const base = { tenancies: [old, current], monthlySollCents: monthly }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 70000), ctx(base))), ['neu', 'green'], 'Kaution 2.100 € offen, Rate 700 €')
  // Beginnt es bald (im Folgemonat), zählt seine Kaution.
  const soon = tenancy({ id: 'bald', start: '2025-04-01', depositCents: 210000 })
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 70000), ctx({ tenancies: [soon, current], monthlySollCents: monthly }))), ['neu', 'yellow'], 'beginnt bald')
  const open: OpenSettlement = { key: 'k', tenancyId: 'alt', label: 'Abrechnung 2022', periodTo: '2022-12-31', sentAt: '2023-02-01', closedOn: '2023-02-01', dueCents: 70000, openCents: 70000 }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 70000), ctx({ ...base, openSettlements: (id) => (id === 'alt' ? [open] : []) }))), ['neu', 'yellow'], 'Nachzahlung')
  const arrears: RentAccount = { arrearsCents: 70000, uncertain: false, month: null }
  assert.deepEqual(greenOrNot(suggest(tx('2025-03-03', 70000), ctx({ ...base, rentAccount: (id) => (id === 'alt' ? arrears : { arrearsCents: 0, uncertain: false, month: null }) }))), ['neu', 'yellow'], 'Rückstand')
})

test('Nachprüfung 3: der gelbe Vorschlag nennt die anderen Mietverhältnisse, zu denen der Betrag gehören kann', () => {
  const a = tenancy({ id: 'a', depositCents: undefined })
  const b = tenancy({ id: 'b', depositCents: undefined })
  const c = tenancy({ id: 'c', depositCents: undefined })
  const monthly = (id: string): number | null => ({ a: 119000, b: 59500, c: 119000 / 7 })[id] ?? null
  const s = suggest(tx('2025-03-03', 119000), ctx({ tenancies: [a, b, c], monthlySollCents: monthly }))
  assert.deepEqual(s?.doubt, { reason: 'IBAN bekannt, Betrag wie Monatsmiete', tenancyIds: ['b'] })
  // Ohne Zweifel kein Feld.
  assert.equal(suggest(tx('2025-03-03', 80000), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll }))?.doubt, undefined)
})

// #769, Stufe 2: Wohnung und Garage in einer Überweisung.
test('Vorschlag: Betrag gleich der Summe der Monatsmieten aller laufenden Mietverhältnisse mit der IBAN: Aufteilung, gelb (#769, Stufe 2)', () => {
  const s = suggest(tx('2025-03-03', 89500), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll }))
  assert.deepEqual(s, {
    tenancyId: 'wohnung', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow',
    reason: 'Betrag wie die Monatsmieten dieser Mietverhältnisse zusammen. Bitte prüfen Sie.',
    parts: [
      { tenancyId: 'wohnung', amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } },
      { tenancyId: 'garage', amountCents: 9500, target: { type: 'newPayment', kind: 'rent' } },
    ],
  })
})

test('Vorschlag: Summe von genau zwei aus drei Mietverhältnissen nur, wenn genau eine Auswahl passt (#769, Stufe 2)', () => {
  const third = tenancy({ id: 'keller' })
  const three = (sollen: Record<string, number | null>) => ctx({ tenancies: [FLAT, GARAGE, third], monthlySollCents: (id) => sollen[id] ?? null })
  const two = suggest(tx('2025-03-03', 89500), three({ wohnung: 80000, garage: 9500, keller: 3000 }))
  assert.deepEqual(two?.parts?.map((p) => [p.tenancyId, p.amountCents]), [['wohnung', 80000], ['garage', 9500]])
  assert.equal(two?.light, 'yellow')
  const all = suggest(tx('2025-03-03', 92500), three({ wohnung: 80000, garage: 9500, keller: 3000 }))
  assert.deepEqual(all?.parts?.map((p) => [p.tenancyId, p.amountCents]), [['wohnung', 80000], ['garage', 9500], ['keller', 3000]])
  // 125 € sind Wohnung und Keller, aber ebenso Garage und Keller: zwei Auswahlen, kein Vorschlag.
  const twice = three({ wohnung: 9500, garage: 9500, keller: 3000 })
  assert.equal(suggest(tx('2025-03-03', 12500), twice), null)
  assert.equal(suggestWithSettlement(tx('2025-03-03', 12500), twice).noSuggestion?.reason, 'ambiguous')
})

test('Vorschlag: keine Aufteilung bei unbekanntem Soll, bei einem Ausgang oder wenn ein einzelnes Soll passt (#769, Stufe 2)', () => {
  const unknown = ctx({ tenancies: [FLAT, GARAGE, tenancy({ id: 'keller' })], monthlySollCents: (id) => (id === 'keller' ? null : soll(id)) })
  assert.equal(suggest(tx('2025-03-03', 89500), unknown), null, 'das unbekannte Soll könnte Teil der Summe sein')
  assert.equal(suggest(tx('2025-03-03', -89500, { reversal: true }), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll })), null)
  assert.equal(suggest(tx('2025-03-03', 89500), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: (id) => (id === 'wohnung' ? 89500 : 9500) }))?.parts, undefined)
  // Gefunden von der Invariante: Zwei gleiche Solls passen einzeln (also mehrdeutig), und zwei andere ergeben zusammen
  // denselben Betrag. Das ist keine Sammelüberweisung, sondern offen.
  const four = ctx({ tenancies: [FLAT, GARAGE, tenancy({ id: 'keller' }), tenancy({ id: 'lager' })], monthlySollCents: (id) => ({ wohnung: 9500, garage: 9500, keller: 3000, lager: 6500 })[id] ?? null })
  assert.equal(suggest(tx('2025-03-03', 9500), four), null)
})

test('Vorschlag: Aufteilung mit einer erfassten Zahlung eines Teils verknüpft diese; liegt sie weiter weg, keine Aufteilung (#769, Stufe 2)', () => {
  const near = suggest(tx('2025-03-03', 89500), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, payments: [payment('p1', '2025-03-01', 9500, 'garage')] }))
  assert.deepEqual(near?.parts, [
    { tenancyId: 'wohnung', amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } },
    { tenancyId: 'garage', amountCents: 9500, target: { type: 'existingPayment', paymentId: 'p1' } },
  ])
  assert.equal(near?.light, 'yellow')
  // Erfasst, aber 12 Tage entfernt: vielleicht eine andere Miete. Dann entscheidet der Vermieter.
  assert.equal(suggest(tx('2025-03-15', 89500), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, payments: [payment('p1', '2025-03-03', 9500, 'garage')] })), null)
})

// #769, Stufe 3: Ein Betrag, der zu keiner Miete passt (beim Melder 9,50 € neben der Stellplatzmiete), und wie er früher
// gebucht wurde.
type Booked = NonNullable<MatchContext['bookedHistory']>[number]
const booked = (id: string, bookingDate: string, amountCents: number, links: Booked['links'], over: Partial<Booked> = {}): Booked =>
  ({ id, bookingDate, counterpartyIban: TENANT, amountCents, setAside: false, links, ...over })
const rentTo = (tenancyId: string, cents: number) => ({ tenancyId, rent: true, cents })
const remembered = (history: readonly Booked[], over: Partial<MatchContext> = {}) =>
  suggestWithSettlement(tx('2025-04-01', 950), ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, bookedHistory: history, ...over }))

test('Vorschlag: frühere Eingänge gleicher IBAN und gleichen Betrags gingen alle an dasselbe Mietverhältnis: dieses, gelb (#769, Stufe 3)', () => {
  const { suggestion } = remembered([booked('a', '2025-02-01', 950, [rentTo('garage', 950)]), booked('b', '2025-03-01', 950, [rentTo('garage', 950)])])
  assert.deepEqual(suggestion, {
    tenancyId: 'garage', target: { type: 'newPayment', kind: 'rent' }, light: 'yellow',
    reason: 'Die IBAN steht bei mehreren Mietverhältnissen; einen Eingang über diesen Betrag haben Sie zuletzt am 01.03.2025 so zugeordnet. Bitte prüfen Sie.',
  })
  // Derselbe Tag zählt (der Melder bekommt beide Eingänge am selben Tag), der Umsatz selbst nicht.
  assert.equal(remembered([booked('a', '2025-04-01', 950, [rentTo('garage', 950)])]).suggestion?.tenancyId, 'garage')
  assert.equal(remembered([booked('x', '2025-03-01', 950, [rentTo('garage', 950)])]).suggestion, null)
})

test('Vorschlag: kein gemerktes Mietverhältnis, wenn die früheren Buchungen nicht übereinstimmen oder nicht passen (#769, Stufe 3)', () => {
  const none = (history: readonly Booked[], why: string, over: Partial<MatchContext> = {}) => {
    const r = remembered(history, over)
    assert.equal(r.suggestion, null, why)
    assert.equal(r.noSuggestion?.reason, 'ambiguous', why)
  }
  none([], 'ohne frühere Buchung')
  none([booked('a', '2025-02-01', 950, [rentTo('garage', 950)]), booked('b', '2025-03-01', 950, [rentTo('wohnung', 950)])], 'an verschiedene Mietverhältnisse')
  none([booked('a', '2025-02-01', 950, [{ tenancyId: 'garage', rent: false, cents: 950 }])], 'als Nachzahlung oder Kaution: ein Einmalbetrag ist kein Muster')
  none([booked('a', '2025-02-01', 950, [rentTo('garage', 950)]), booked('b', '2025-03-01', 950, [], { setAside: true })], 'einer beiseitegelegt')
  none([booked('a', '2025-02-01', 950, [rentTo('garage', 500)])], 'nur zum Teil zugeordnet')
  none([booked('a', '2025-02-01', 950, [rentTo('garage', 500), rentTo('wohnung', 450)])], 'aufgeteilt')
  none([booked('a', '2025-02-01', 1000, [rentTo('garage', 1000)])], 'anderer Betrag')
  none([booked('a', '2025-02-01', 950, [rentTo('garage', 950)], { counterpartyIban: PAYER })], 'andere IBAN')
  none([booked('a', '2025-05-01', 950, [rentTo('garage', 950)])], 'später gebucht')
  // Das frühere Mietverhältnis läuft nicht mehr; die IBAN steht noch an zwei laufenden.
  none([booked('a', '2025-02-01', 950, [rentTo('alt', 950)])], 'früheres Mietverhältnis beendet',
    { tenancies: [FLAT, GARAGE, tenancy({ id: 'alt', end: '2025-02-28' })] })
  // Ein früherer, noch offener Eingang ohne Zuordnung sagt nichts und hindert nichts.
  assert.equal(remembered([booked('a', '2025-02-01', 950, [rentTo('garage', 950)]), booked('b', '2025-03-01', 950, [])]).suggestion?.tenancyId, 'garage')
})

test('Vorschlag: ohne bekannte IBAN keiner, auch wenn der Name des Mieters im Zweck steht', () => {
  assert.equal(suggest(tx('2025-03-03', 80000, { counterpartyIban: 'DE75512108001245126199', purpose: 'Miete Erika Beispiel' }), ctx()), null)
  assert.equal(suggest(tx('2025-03-03', 80000, { counterpartyIban: null }), ctx()), null)
})

test('Vorschlag: schon erfasst, innerhalb von 7 Tagen und unverknüpft', () => {
  const p = payment('p1', '2025-03-03', 80000)
  assert.deepEqual(suggest(tx('2025-03-05', 80000), ctx({ payments: [p] }))?.target, { type: 'existingPayment', paymentId: 'p1' })
  assert.deepEqual(suggest(tx('2025-03-12', 80000), ctx({ payments: [p] }))?.target, { type: 'newPayment', kind: 'rent' })
  assert.deepEqual(suggest(tx('2025-03-05', 80000), ctx({ payments: [p], linkedPaymentIds: new Set(['p1']) }))?.target, { type: 'newPayment', kind: 'rent' })
  assert.deepEqual(suggest(tx('2025-03-05', 80000), ctx({ payments: [p, payment('p2', '2025-03-06', 80000)] }))?.target, { type: 'existingPayment', paymentId: 'p2' }, 'die nächste')
  const tie = suggest(tx('2025-03-05', 80000), ctx({ payments: [p, payment('p3', '2025-03-07', 80000)] }))
  assert.deepEqual(tie?.target, { type: 'newPayment', kind: 'rent' })
  assert.equal(tie?.light, 'yellow')
  assert.equal(tie?.reason, 'Zwei erfasste Zahlungen passen. Bitte wählen Sie.')
  assert.deepEqual(suggest(tx('2025-03-05', 80000), ctx({ payments: [payment('p4', '2025-03-03', 80000, 'anderes')] }))?.target, { type: 'newPayment', kind: 'rent' })
})

test('Vorschlag: Rücklastschrift ist eine negative Mietzahlung, gelb', () => {
  const s = suggest(tx('2025-03-08', -80000, { reversal: true }), ctx({ payments: [payment('p1', '2025-03-03', 80000)] }))
  assert.deepEqual(s?.target, { type: 'newPayment', kind: 'rent' })
  assert.equal(s?.light, 'yellow')
})

test('Vorschlag: Kaution in Höhe der vereinbarten, nahe dem Mietbeginn und ungleich dem Soll', () => {
  const s = suggest(tx('2025-01-11', 240000), ctx())
  assert.deepEqual(s?.target, { type: 'deposit', kind: 'received' })
  assert.equal(s?.light, 'yellow')
  assert.deepEqual(suggest(tx('2025-03-11', 240000), ctx())?.target, { type: 'newPayment', kind: 'rent' }, 'zu weit vom Beginn')
  assert.deepEqual(suggest(tx('2025-01-11', 240000), ctx({ monthlySollCents: () => 240000 }))?.target, { type: 'newPayment', kind: 'rent' }, 'gleich dem Soll')
})

// Systemprüfung: Kaution laut Stammdaten „erhalten“, aber ohne Buchung; Ausgang mit „Kaution zurueck“ im Zweck. Vorbelegt
// war „Nachzahlung oder Guthaben“ (der allgemeine Rest der Regel 3), obwohl der Zweck die Kaution nennt.
test('Vorschlag: Ausgang mit „Kaution“ im Zweck ist eine Rückzahlung der Kaution, kein Guthaben der Abrechnung; gelb', () => {
  const inStock = tenancy({ depositCents: 186000, depositStatus: 'erhalten' })
  const s = suggest(tx('2026-02-10', -186000, { purpose: 'Kaution zurueck' }), ctx({ tenancies: [inStock] }))
  assert.deepEqual(s?.target, { type: 'deposit', kind: 'refunded' })
  assert.equal(s?.light, 'yellow')
  assert.equal(s?.reason, '„Kaution“ im Verwendungszweck')
  // Ohne das Wort bleibt der allgemeine Vorschlag, ebenso ohne vereinbarte Geldkaution (Bürgschaft, keine Kaution).
  assert.deepEqual(suggest(tx('2026-02-10', -186000, { purpose: 'Rueckzahlung' }), ctx({ tenancies: [inStock] }))?.target, { type: 'newPayment', kind: 'settlement' })
  assert.deepEqual(suggest(tx('2026-02-10', -186000, { purpose: 'Kaution zurueck' }), ctx({ tenancies: [tenancy({ depositForm: 'guarantee' })] }))?.target, { type: 'newPayment', kind: 'settlement' })
  assert.deepEqual(suggest(tx('2026-02-10', -186000, { purpose: 'Kaution zurueck' }), ctx({ tenancies: [tenancy({ depositCents: undefined })] }))?.target, { type: 'newPayment', kind: 'settlement' })
  // Durchsicht: Ist die Kaution laut Buchungen schon ganz zurückgezahlt oder verrechnet, bleibt es beim allgemeinen Rest;
  // das Buchen lehnte sonst ohne Weg ab. Liegt noch etwas beim Vermieter, bleibt der Vorschlag.
  const paidOut: DepositEntry[] = [
    { id: 'e', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 186000 },
    { id: 'a', tenancyId: 't1', date: '2025-12-01', kind: 'refunded', amountCents: 186000 },
  ]
  const none = suggest(tx('2026-02-10', -5000, { purpose: 'Kaution Rest' }), ctx({ tenancies: [inStock], depositEntries: paidOut }))
  assert.deepEqual(none?.target, { type: 'newPayment', kind: 'settlement' })
  assert.equal(none?.reason, 'Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung')
  assert.deepEqual(suggest(tx('2026-02-10', -5000, { purpose: 'Kaution Rest' }), ctx({ tenancies: [inStock], depositEntries: paidOut.slice(0, 1) }))?.target, { type: 'deposit', kind: 'refunded' })
  // Eine erfasste Rückzahlung gleichen Betrags geht weiter vor (Regel 2).
  const booked: DepositEntry[] = [{ id: 'r', tenancyId: 't1', date: '2026-02-09', kind: 'refunded', amountCents: 186000 }]
  assert.deepEqual(suggest(tx('2026-02-10', -186000, { purpose: 'Kaution zurueck' }), ctx({ tenancies: [inStock], depositEntries: booked }))?.target, { type: 'existingDeposit', depositEntryId: 'r' })
})

test('Vorschlag: Ausgang an den Mieter ist nach dem Auszug mit Kaution eine Rückzahlung, sonst ein Guthaben; beides gelb', () => {
  const ended = tenancy({ end: '2025-06-30' })
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 240000 }
  const refund = suggest(tx('2025-08-01', -240000), ctx({ tenancies: [ended], depositEntries: [received] }))
  assert.deepEqual(refund?.target, { type: 'deposit', kind: 'refunded' })
  assert.equal(refund?.light, 'yellow')
  const credit = suggest(tx('2025-08-01', -12000), ctx({ tenancies: [ended] }))
  assert.deepEqual(credit?.target, { type: 'newPayment', kind: 'settlement' })
  assert.equal(credit?.light, 'yellow')
  assert.deepEqual(suggest(tx('2025-05-01', -12000), ctx({ tenancies: [ended], depositEntries: [received] }))?.target, { type: 'newPayment', kind: 'settlement' }, 'vor dem Auszug')
})

test('Vorschlag: Ampel gelb bei abweichendem Betrag und ohne Soll', () => {
  const less = suggest(tx('2025-03-03', 79000), ctx())
  assert.equal(less?.light, 'yellow')
  assert.equal(less?.reason, 'Betrag weicht vom Soll ab (800,00 €)')
  const none = suggest(tx('2025-03-03', 80000), ctx({ monthlySollCents: () => null }))
  assert.equal(none?.light, 'yellow')
})

test('openCents und linkedCents', () => {
  assert.equal(openCents(tx('2025-03-03', 160000), [80000]), 80000)
  assert.equal(openCents(tx('2025-03-03', 160000, { setAside: 'other' }), []), 0)
  assert.equal(openCents(tx('2025-03-03', -50000), [-20000]), -30000)
  assert.equal(linkedCents({ id: 'd', tenancyId: 't1', date: '2025-08-01', kind: 'refunded', amountCents: 240000 }), -240000)
  assert.equal(linkedCents({ id: 'd', tenancyId: 't1', date: '2025-08-01', kind: 'interest', amountCents: 100 }), 100)
  assert.equal(linkedCents(payment('p', '2025-03-03', -80000)), -80000)
})

// ---------- Befunde der Durchsicht (Teil 2) ----------

test('Durchsicht I2: eine schon erfasste Kautionsbuchung gleichen Betrags wird verknüpft, nicht doppelt angelegt', () => {
  const hand: DepositEntry = { id: 'd1', tenancyId: 't1', date: '2025-01-08', kind: 'received', amountCents: 240000 }
  const s = suggest(tx('2025-01-11', 240000), ctx({ depositEntries: [hand] }))
  assert.deepEqual(s?.target, { type: 'existingDeposit', depositEntryId: 'd1' })
  // Die Kaution ist mit d1 schon ganz gebucht (Durchsicht 642/4): kein zweiter Vorschlag als Kaution, d1 wird nicht wiederverwendet.
  assert.deepEqual(suggest(tx('2025-01-11', 240000), ctx({ depositEntries: [hand], linkedDepositEntryIds: new Set(['d1']) }))?.target, { type: 'newPayment', kind: 'rent' })
  const refund: DepositEntry = { id: 'd2', tenancyId: 't1', date: '2025-08-03', kind: 'refunded', amountCents: 240000 }
  assert.deepEqual(suggest(tx('2025-08-01', -240000), ctx({ tenancies: [tenancy({ end: '2025-06-30' })], depositEntries: [hand, refund] }))?.target, { type: 'existingDeposit', depositEntryId: 'd2' })
})

test('Durchsicht I3: eine erfasste Zahlung außerhalb von 7 Tagen, aber im Monat drumherum, macht den Vorschlag gelb', () => {
  const s = suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-06-15', 80000)] }))
  assert.deepEqual(s?.target, { type: 'newPayment', kind: 'rent' })
  assert.equal(s?.light, 'yellow')
  assert.equal(s?.reason, 'Am 15.06.2025 ist schon eine Zahlung über denselben Betrag erfasst. Bitte prüfen Sie, ob es dieselbe ist.')
  assert.equal(suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-08-15', 80000)] }))?.light, 'green')
  assert.equal(suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-06-15', 80000)], linkedPaymentIds: new Set(['p1']) }))?.light, 'green')
})

// ---------- Befunde des Praxistests vor 0.18.0 ----------

test('Praxistest 1: eine Kautionsrate wird als Kaution vorgeschlagen, solange Kaution offen ist', () => {
  const rate = suggest(tx('2025-02-04', 80000, { purpose: 'Rate 2' }), ctx({ monthlySollCents: () => 95000 }))
  assert.deepEqual(rate?.target, { type: 'deposit', kind: 'received' }, 'ein Drittel der vereinbarten Kaution in den ersten Monaten')
  assert.equal(rate?.light, 'yellow')
  assert.equal(rate?.reason, 'Betrag wie eine Rate der vereinbarten Kaution (ein Drittel)')
  const byPurpose = suggest(tx('2025-03-04', 56000, { purpose: 'Kaution Rate 2' }), ctx({ monthlySollCents: () => 95000 }))
  assert.deepEqual(byPurpose?.target, { type: 'deposit', kind: 'received' }, '„Kaution“ im Zweck')
  assert.equal(byPurpose?.reason, '„Kaution“ im Verwendungszweck, und die vereinbarte Kaution ist noch nicht ganz eingegangen')
  const paid: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 240000 }
  assert.deepEqual(suggest(tx('2025-02-04', 80000, { purpose: 'Kaution' }), ctx({ depositEntries: [paid], monthlySollCents: () => 95000 }))?.target, { type: 'newPayment', kind: 'rent' }, 'Kaution schon ganz da')
  assert.deepEqual(suggest(tx('2025-02-04', 80000), ctx())?.target, { type: 'newPayment', kind: 'rent' }, 'gleich dem Soll bleibt Miete')
  assert.deepEqual(suggest(tx('2025-09-04', 80000), ctx({ monthlySollCents: () => 95000 }))?.target, { type: 'newPayment', kind: 'rent' }, 'ein Drittel lange nach dem Beginn')
  assert.deepEqual(suggest(tx('2025-03-04', 300000, { purpose: 'Kaution' }), ctx({ monthlySollCents: () => 95000 }))?.target, { type: 'newPayment', kind: 'rent' }, 'mehr als offen')
})

test('Praxistest 2: nur eine erfasste Zahlung gleichen Betrags in der Nähe macht gelb, mit passendem Grund', () => {
  assert.equal(suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-06-15', 79000)] }))?.light, 'green', 'anderer Betrag')
  assert.equal(suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-05-02', 80000)] }))?.light, 'green', 'Miete des Vormonats')
  const near = suggest(tx('2025-05-31', 80000), ctx({ payments: [payment('p1', '2025-06-15', 80000)] }))
  assert.equal(near?.light, 'yellow')
  assert.equal(near?.reason, 'Am 15.06.2025 ist schon eine Zahlung über denselben Betrag erfasst. Bitte prüfen Sie, ob es dieselbe ist.')
})

test('Durchsicht 642/1: ohne oder mit anteiligem Soll ist eine volle Monatsmiete keine Kautionsrate', () => {
  // Garage: Miete 60 €, Kaution 180 €. Beginn 01.04., April-Miete am 29.03. (Soll März null) bzw. Beginn 15.04. (anteilig).
  const garage = tenancy({ start: '2025-04-01', depositCents: 18000 })
  const soll = (_t: string, m: string): number | null => (m < '2025-04' ? null : 6000)
  assert.deepEqual(suggest(tx('2025-03-29', 6000), ctx({ tenancies: [garage], monthlySollCents: soll }))?.target, { type: 'newPayment', kind: 'rent' })
  const mid = tenancy({ start: '2025-04-15', depositCents: 18000 })
  const prorated = (_t: string, m: string): number | null => (m === '2025-04' ? 3200 : m > '2025-04' ? 6000 : null)
  assert.deepEqual(suggest(tx('2025-05-02', 6000), ctx({ tenancies: [mid], monthlySollCents: prorated }))?.target, { type: 'newPayment', kind: 'rent' })
})

test('Durchsicht 642/2: Kaution laut Stammdaten erhalten oder als Bürgschaft: kein Vorschlag als Kaution', () => {
  const kept = suggest(tx('2025-02-04', 80000, { purpose: 'Kaution' }), ctx({ tenancies: [tenancy({ depositStatus: 'erhalten' })], monthlySollCents: () => 95000 }))
  assert.deepEqual(kept?.target, { type: 'newPayment', kind: 'rent' })
  const bond = suggest(tx('2025-01-11', 240000), ctx({ tenancies: [tenancy({ depositForm: 'guarantee' })] }))
  assert.deepEqual(bond?.target, { type: 'newPayment', kind: 'rent' })
  const full: DepositEntry = { id: 'd', tenancyId: 't1', date: '2024-12-01', kind: 'received', amountCents: 240000 }
  assert.deepEqual(suggest(tx('2025-01-11', 240000), ctx({ depositEntries: [full] }))?.target, { type: 'newPayment', kind: 'rent' }, 'volle Kaution schon gebucht')
})

test('Durchsicht 642/3: eine erfasste Zahlung gleichen Betrags geht dem Vorschlag als Kaution vor; die Miete vom 15. des Vormonats nicht', () => {
  const s = suggest(tx('2025-02-04', 80000, { purpose: 'Kaution' }), ctx({ payments: [payment('p1', '2025-02-16', 80000)], monthlySollCents: () => 95000 }))
  assert.match(s?.reason ?? '', /schon eine Zahlung über denselben Betrag/)
  assert.equal(suggest(tx('2025-06-02', 80000), ctx({ payments: [payment('p1', '2025-05-15', 80000)] }))?.light, 'green')
})

// ---------- Nachzahlung und Guthaben aus der abgeschlossenen Abrechnung am Betrag (#308) ----------

const archive = (statements: { tenancyId: string; balanceCents: number; scope?: 'heating' }[]): unknown => ({ statements })
const calendarHouse: Pick<Property, 'id' | 'periodRules'> = { id: 'h', periodRules: { startMonth: 1, changes: [] } }
const plant: Pick<HeatingPlant, 'id' | 'propertyId' | 'periodStartMonth' | 'periodChanges' | 'separateSpans'> =
  { id: 'p', propertyId: 'h', periodStartMonth: 10, periodChanges: [], separateSpans: [{ from: '2024-01', until: null }] }

test('#308: aus jedem Abschluss je Mietverhältnis die Nachzahlung (positiv) oder das Guthaben (negativ), mit Zeitraum und Versand', () => {
  const balances = closedBalancesOf({
    properties: [calendarHouse],
    heatingPlants: [plant],
    closed: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-01T09:30:00.000Z', sentAt: '2026-02-15', settlement: archive([{ tenancyId: 't1', balanceCents: -30000 }, { tenancyId: 't2', balanceCents: 12000 }, { tenancyId: 't3', balanceCents: 0 }]) }],
    closedHeating: [{ plantId: 'p', period: periodKey('2024-10'), closedAt: '2025-11-03T10:00:00.000Z', sentAt: null, settlement: archive([{ tenancyId: 't1', balanceCents: -4500, scope: 'heating' }]) }],
  })
  assert.deepEqual(balances.map((b) => [b.tenancyId, b.label, b.periodTo, b.sentAt, b.closedOn, b.dueCents]), [
    ['t1', 'Abrechnung 2025', '2025-12-31', '2026-02-15', '2026-02-01', 30000],
    ['t2', 'Abrechnung 2025', '2025-12-31', '2026-02-15', '2026-02-01', -12000],
    ['t1', 'Abrechnung Heizkosten 2024/2025', '2025-09-30', null, '2025-11-03', 4500],
  ])
  assert.equal(new Set(balances.map((b) => b.key)).size, 3, 'Kennung je Abrechnung und Mietverhältnis')
  assert.deepEqual(closedBalancesOf({ properties: [calendarHouse], heatingPlants: [], closed: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-01', sentAt: null, settlement: 'kaputt' }], closedHeating: [] }), [], 'unlesbares Archivstück')
})

// Durchsicht PR #654 (Kann): gelesen wie die Nachbarn. Das Archiv des Objekts ohne Mieterabrechnungen der Art Heizung
// (`creditedByTenancy`), das der Anlage nur mit ihnen; ein Abschluss einer Heizperiode, die nicht (mehr) getrennt
// abgerechnet wird, zählt nicht (`settledSeparately` wie in `depositStatements`).
test('#308 Durchsicht: Mieterabrechnungen nach Art getrennt, Heizperiode nur bei getrennter Abrechnung', () => {
  const mixed = archive([{ tenancyId: 't1', balanceCents: -30000 }, { tenancyId: 't1', balanceCents: -4500, scope: 'heating' }])
  const read = (over: { plants?: typeof plant[] } = {}) => closedBalancesOf({
    properties: [calendarHouse],
    heatingPlants: over.plants ?? [plant],
    closed: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-01', sentAt: null, settlement: mixed }],
    closedHeating: [{ plantId: 'p', period: periodKey('2024-10'), closedAt: '2025-11-03', sentAt: null, settlement: mixed }],
  }).map((b) => [b.label, b.dueCents])
  assert.deepEqual(read(), [['Abrechnung 2025', 30000], ['Abrechnung Heizkosten 2024/2025', 4500]])
  assert.deepEqual(read({ plants: [{ ...plant, separateSpans: [] }] }), [['Abrechnung 2025', 30000]], 'nicht getrennt abgerechnet')
})

// Umsatzsteuer S1-6c (#316, Spezifikation 7 Stelle 8): Der Kontoauszug erkennt Nachzahlung und Guthaben am Betrag brutto
// aus `charge.balance` (gleich `balanceCents`, I4a), auch aus einem Stand des Formats 2; die Steuer darin steht daneben.
test('Stelle 8: Kontoauszug erkennt Guthaben 119,00 am Betrag (Fall C1, Format 2)', () => {
  const stand = stampFrozen({ ...computeSettlement(snapshotOf(caseCOption(), VAT_CASE_YEAR)), letters: {} }, '0.22.0')
  const balances = closedBalancesOf({ properties: [calendarHouse], heatingPlants: [], closed: [{ propertyId: 'h', period: periodKey('2025-01'), closedAt: '2026-02-01', sentAt: null, settlement: stand }], closedHeating: [] })
  const laden = balances.find((b) => b.tenancyId === 't-laden') ?? assert.fail('Laden fehlt')
  assert.equal(laden.dueCents, -11900)
  assert.equal(laden.dueVatCents, -1900)
  assert.deepEqual(openSettlementsOf([laden], [settlementPayment('2026-03-01', -11900, 't-laden')]).map((o) => o.openCents), [0], 'Guthaben ausgezahlt')
})

const balance = (over: Partial<ClosedBalance> = {}): ClosedBalance =>
  ({ key: 'h|2025-01|t1', tenancyId: 't1', label: 'Abrechnung 2025', periodTo: '2025-12-31', sentAt: null, closedOn: '2026-01-31', dueCents: 30000, ...over })
const settlementPayment = (date: string, amountCents: number, tenancyId = 't1'): Payment => ({ id: `s${date}${amountCents}`, tenancyId, date, amountCents, kind: 'settlement' })

test('#308: Zahlungen der Art „Abrechnung“ mindern den offenen Betrag, die älteste Abrechnung zuerst; Mieten und frühere Zahlungen nicht', () => {
  const open = (b: ClosedBalance[], p: Payment[]) => openSettlementsOf(b, p).map((o) => [o.label, o.openCents])
  assert.deepEqual(open([balance()], [settlementPayment('2026-03-01', 10000)]), [['Abrechnung 2025', 20000]], 'Teilzahlung')
  assert.deepEqual(open([balance({ closedOn: '2026-05-01' })], [settlementPayment('2026-01-05', 10000)]), [['Abrechnung 2025', 20000]], 'vor dem (erneuten) Abschluss gebucht zählt')
  // (e) Objekt- und getrennte Heizkostenabrechnung desselben Mieters: die ältere (Heizperiode bis 30.09.) zuerst.
  const heating = balance({ key: 'anlage|2024-10|t1', label: 'Abrechnung Heizkosten 2024/2025', periodTo: '2025-09-30', dueCents: 4500 })
  assert.deepEqual(open([balance(), heating], [settlementPayment('2026-03-01', 10000)]), [['Abrechnung 2025', 24500], ['Abrechnung Heizkosten 2024/2025', 0]])
  assert.deepEqual(open([balance(), heating], [settlementPayment('2025-11-01', 10000)]), [['Abrechnung 2025', 30000], ['Abrechnung Heizkosten 2024/2025', 0]], 'vor dem Ende 2025 nur die Heizperiode')
  assert.deepEqual(open([balance()], [settlementPayment('2025-12-15', 10000), payment('r', '2026-03-01', 10000)]), [['Abrechnung 2025', 30000]], 'vor dem Ende des Zeitraums, Miete')
  assert.deepEqual(open([balance()], [settlementPayment('2026-03-01', 10000, 't2')]), [['Abrechnung 2025', 30000]], 'anderes Mietverhältnis')
  const older = balance({ key: 'h|2024-01|t1', label: 'Abrechnung 2024', periodTo: '2024-12-31', dueCents: 20000 })
  assert.deepEqual(open([balance(), older], [settlementPayment('2026-04-01', 25000)]), [['Abrechnung 2025', 25000], ['Abrechnung 2024', 0]])
  assert.deepEqual(open([balance({ dueCents: -12000 })], [settlementPayment('2026-03-01', -12000)]), [['Abrechnung 2025', 0]], 'Guthaben ausgezahlt')
  assert.deepEqual(open([balance({ dueCents: -12000 })], [settlementPayment('2026-03-01', 5000)]), [['Abrechnung 2025', -12000]], 'Zahlung in der Gegenrichtung mindert nichts')
})

const BALANCED: RentAccount = { arrearsCents: 0, uncertain: false, month: { sollCents: 80000, paidCents: 80000, overdue: false } }
const UNPAID_MONTH: RentAccount = { arrearsCents: 0, uncertain: false, month: { sollCents: 80000, paidCents: 0, overdue: false } }
const settled = (open: Partial<OpenSettlement>[] = [{}], account: RentAccount | null = BALANCED, over: Partial<MatchContext> = {}): MatchContext => ctx({
  openSettlements: (id) => open.map((o) => ({ ...balance(), openCents: o.dueCents ?? 30000, ...o })).filter((o) => o.tenancyId === id),
  rentAccount: () => account,
  ...over,
})
const RENT = { type: 'newPayment', kind: 'rent' }

test('#308: Nachzahlung ohne Zweck bei ausgeglichenem Mietkonto wird gelb als Abrechnung vorgeschlagen', () => {
  const s = suggest(tx('2026-03-10', 30000, { purpose: 'Ueberweisung' }), settled())
  assert.deepEqual(s, { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, light: 'yellow', reason: 'Betrag wie die offene Nachzahlung aus der Abrechnung 2025; das Mietkonto ist sonst ausgeglichen' })
  assert.deepEqual(suggest(tx('2026-03-10', 30000), settled([{}], null))?.target, RENT, 'ohne Mietkonto keine Aussage')
  assert.deepEqual(suggest(tx('2026-03-10', 30000), settled([{}], { ...BALANCED, arrearsCents: 80000 }))?.target, RENT, 'Rückstand: vielleicht Miete')
  assert.deepEqual(suggest(tx('2026-03-10', 30000), settled([{}], { ...BALANCED, uncertain: true }))?.target, RENT, 'mehr angerechnet als gezahlt')
  assert.deepEqual(suggest(tx('2026-03-10', 30000), ctx())?.target, RENT, 'ohne Abschluss (nur Live-Berechnung) kein Vorschlag')
  assert.deepEqual(suggest(tx('2026-03-10', 30000), settled([]))?.target, RENT, 'nichts offen')
})

test('#308: Miete und Nachzahlung in einer Überweisung ergeben die Aufteilung', () => {
  const s = suggest(tx('2026-03-02', 110000), settled([{}], UNPAID_MONTH))
  assert.deepEqual(s, {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, light: 'yellow',
    reason: 'Betrag wie Monatsmiete (800,00 €) und offene Nachzahlung aus der Abrechnung 2025 (300,00 €); das Mietkonto ist sonst ausgeglichen',
    parts: [{ amountCents: 80000, target: { type: 'newPayment', kind: 'rent' } }, { amountCents: 30000, target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' } }],
  })
  assert.equal(suggest(tx('2026-03-02', 110000), settled([{}], BALANCED))?.parts, undefined, 'Miete des Monats schon bezahlt')
  const overdue = { sollCents: 80000, paidCents: 0, overdue: true }
  assert.equal(suggest(tx('2026-03-02', 110000), settled([{}], { ...UNPAID_MONTH, month: overdue, arrearsCents: 80000 }))?.parts?.length, 2, 'nur der Monat selbst im Rückstand')
  assert.equal(suggest(tx('2026-03-02', 110000), settled([{}], { ...UNPAID_MONTH, month: overdue, arrearsCents: 160000 }))?.parts, undefined, 'noch ein Monat offen')
  assert.equal(suggest(tx('2026-03-02', 110000), settled([{}], { ...UNPAID_MONTH, arrearsCents: 80000 }))?.parts, undefined, 'ein anderer Monat offen')
  assert.equal(suggest(tx('2026-03-02', 110000), settled([{}], { ...UNPAID_MONTH, month: null }))?.parts, undefined, 'Monat unbekannt')
})

// Zweite Durchsicht 1: Ein Posten mit Ergebnis 0 heißt nicht Guthaben; bestimmt wird er, wenn eine Zahlung auf ihn zeigt.
test('Zweite Durchsicht 1: Erstattung bei Ergebnis 0 heißt nicht „Guthaben“ und bestimmt den Posten, auf den eine Zahlung zeigt', () => {
  const s = suggest(tx('2026-03-10', -10000), settled([{ dueCents: 0, openCents: -10000, designatedPayment: true }], null))
  assert.deepEqual([s?.target, s?.reason], [{ type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, 'Betrag wie der zu erstattende Betrag aus der Abrechnung 2025 (zu viel gezahlt)'])
  const without = suggest(tx('2026-03-10', -10000), settled([{ dueCents: 0, openCents: -10000 }], null))
  assert.deepEqual(without?.target, { type: 'newPayment', kind: 'settlement' })
})

test('#308: Auszahlung eines offenen Guthabens an den Mieter, auch nach dem Auszug mit Kaution', () => {
  const s = suggest(tx('2026-03-10', -12000), settled([{ dueCents: -12000 }], null))
  assert.deepEqual(s, { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, light: 'yellow', reason: 'Betrag wie das offene Guthaben aus der Abrechnung 2025' })
  const ended = tenancy({ end: '2025-12-31' })
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 240000 }
  assert.equal(suggest(tx('2026-03-10', -12000), settled([{ dueCents: -12000 }], null, { tenancies: [ended], depositEntries: [received] }))?.reason, 'Betrag wie das offene Guthaben aus der Abrechnung 2025')
  assert.deepEqual(suggest(tx('2026-03-10', -240000), settled([{ dueCents: -12000 }], null, { tenancies: [ended], depositEntries: [received] }))?.target, { type: 'deposit', kind: 'refunded' }, 'Betrag wie die Kaution')
  assert.equal(suggest(tx('2026-03-10', -10000), settled([{ dueCents: -12000 }], null))?.reason, 'Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung', 'anderer Betrag: wie bisher')
})

test('#308: nach einer Teilzahlung nur beim genauen Rest', () => {
  assert.match(suggest(tx('2026-04-10', 20000), settled([{ openCents: 20000 }]))?.reason ?? '', /offene Nachzahlung aus der Abrechnung 2025/)
  assert.deepEqual(suggest(tx('2026-04-10', 30000), settled([{ openCents: 20000 }]))?.target, RENT)
})

test('#308: zwei offene Abrechnungen: ein Vorschlag nur, wenn genau eine passt', () => {
  const y2024 = { key: 'h|2024-01|t1', label: 'Abrechnung 2024', periodTo: '2024-12-31', dueCents: 30000 }
  assert.deepEqual(suggest(tx('2026-03-10', 30000), settled([{}, y2024]))?.target, RENT, 'beide gleich hoch')
  assert.match(suggest(tx('2026-03-10', 20000), settled([{}, { ...y2024, dueCents: 20000 }]))?.reason ?? '', /Abrechnung 2024/)
  assert.match(suggest(tx('2026-03-10', 30000), settled([{}, { ...y2024, dueCents: 20000 }]))?.reason ?? '', /Abrechnung 2025/)
  assert.deepEqual(suggest(tx('2026-03-02', 110000), settled([{}, { ...y2024, dueCents: 110000 }], UNPAID_MONTH))?.target, RENT, 'die eine genau, die andere mit der Miete')
})

test('#308: nicht vor dem Ende des Zeitraums und nicht vor dem Versand; Monatsmiete und Kaution im Zweck bleiben wie bisher', () => {
  assert.deepEqual(suggest(tx('2025-12-20', 30000), settled())?.target, RENT)
  assert.deepEqual(suggest(tx('2026-02-10', 30000), settled([{ sentAt: '2026-02-15' }]))?.target, RENT)
  assert.match(suggest(tx('2026-02-15', 30000), settled([{ sentAt: '2026-02-15' }]))?.reason ?? '', /Nachzahlung/)
  // Durchsicht PR #654, 1: ohne Versanddatum nicht vor dem Abschluss; ein früheres Versanddatum geht vor.
  assert.deepEqual(suggest(tx('2026-01-05', 30000), settled([{ closedOn: '2026-01-31' }]))?.target, RENT, 'vor dem Abschluss')
  assert.match(suggest(tx('2026-01-31', 30000), settled([{ closedOn: '2026-01-31' }]))?.reason ?? '', /Nachzahlung/, 'am Tag des Abschlusses')
  assert.match(suggest(tx('2026-01-05', 30000), settled([{ closedOn: '2026-01-31', sentAt: '2026-01-03' }]))?.reason ?? '', /Nachzahlung/, 'auf Papier versandt vor dem Abschluss')
  assert.equal(suggest(tx('2026-01-05', -12000), settled([{ dueCents: -12000, closedOn: '2026-01-31' }], null))?.reason, 'Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung', 'Guthaben ebenso')
  assert.equal(suggest(tx('2026-03-02', 80000), settled([{ dueCents: 80000 }]))?.light, 'green', 'gleich dem Soll: Miete')
  assert.deepEqual(suggest(tx('2026-03-10', 30000, { purpose: 'Kaution Rest' }), settled())?.target, RENT)
})

// #693: Nennt der Zweck eindeutig einen Monat, bestimmt der Mieter damit die Schuld (§ 366 Abs. 1 BGB). Vorgeschlagen,
// nie still gesetzt: immer gelb, auch wenn der Betrag der Monatsmiete gleicht.
test('Vorschlag #693: „Miete November“ bei Betrag wie Monatsmiete schlägt den Monat vor, gelb', () => {
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete November' }), ctx()), {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' }, light: 'yellow',
    reason: 'Der Verwendungszweck nennt November 2026. Bitte prüfen Sie den Monat.',
  })
})

// Durchsicht: Wer jeden Monat „Miete 11/2026“ schreibt und nichts schuldet, stünde sonst jeden Monat gelb und fiele aus
// „Alle grünen übernehmen“. Ändert der Monat nichts an der Tilgung, bleibt die Zeile, wie sie ohne Erkennung wäre.
test('Vorschlag #693: ändert der genannte Monat nichts an der Tilgung, bleibt die Zeile grün ohne Monat', () => {
  const asked: unknown[] = []
  const quiet = ctx({ monthChangesNothing: (tenancyId, t, month) => { asked.push([tenancyId, t.bookingDate, t.amountCents, month]); return true } })
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete 11/2026' }), quiet), {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete',
  })
  assert.deepEqual(asked, [['t1', '2026-11-03', 80000, '2026-11']])
  // Ändert er etwas (Rückstand davor), oder fehlt die Auskunft: gelb mit Monat.
  const loud = ctx({ monthChangesNothing: () => false })
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete 11/2026' }), loud)?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' })
  assert.equal(suggest(tx('2026-11-03', 80000, { purpose: 'Miete 11/2026' }), loud)?.light, 'yellow')
  // Gefragt wird nur, wenn überhaupt ein Monat vorgeschlagen würde.
  asked.length = 0
  suggest(tx('2026-11-03', 80000, { purpose: 'Miete' }), quiet)
  suggest(tx('2026-11-03', 50000, { purpose: 'Miete 11/2026' }), quiet)
  assert.deepEqual(asked, [])
})

test('Vorschlag #693: ohne erkennbaren Monat bleibt alles wie bisher', () => {
  for (const purpose of ['Miete', 'Dauerauftrag seit Mai', 'Rechnung vom 03.11.', 'Miete Oktober und November', '']) {
    assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose }), ctx()), {
      tenancyId: 't1', target: { type: 'newPayment', kind: 'rent' }, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete',
    }, purpose)
  }
})

test('Vorschlag #693: kein Monat, wenn der Betrag nicht die Miete des genannten Monats ist oder der Monat nicht im Mietverhältnis liegt', () => {
  // Teilzahlung: Betrag weicht vom Soll ab, wie bisher gelb ohne Monat.
  assert.deepEqual(suggest(tx('2026-11-03', 50000, { purpose: 'Miete November' }), ctx())?.target, RENT)
  // Das Soll des genannten Monats ist ein anderes (Erhöhung zum November), gezahlt wird das alte.
  const raised = ctx({ monthlySollCents: (_t, month) => (month >= '2026-11' ? 85000 : 80000) })
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete November' }), raised)?.target, RENT)
  // Umgekehrt: Nachzahlung des Januars zur damaligen Miete, im November gebucht.
  const january = suggest(tx('2026-11-03', 80000, { purpose: 'Miete Januar 2026' }), raised)
  assert.deepEqual(january?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2026-01' })
  assert.equal(january?.light, 'yellow')
  // Vor dem Mietbeginn bzw. ohne Soll im Mietkonto: kein Monat.
  const late = ctx({ tenancies: [tenancy({ start: '2026-06-01' })], monthlySollCents: (_t, month) => (month >= '2026-06' ? 80000 : null) })
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete Mai 2026' }), late)?.target, RENT)
  const ended = ctx({ tenancies: [tenancy({ end: '2026-10-31' })] })
  assert.deepEqual(suggest(tx('2026-11-03', 80000, { purpose: 'Miete November' }), ended)?.target, RENT)
})

// Die Rückgabe nennt seit #1532 den Monat ihrer Miete: Er sagt dem Mietkonto, welcher Monat wieder offen ist.
test('Vorschlag #693: Kaution, erfasste Zahlung und Ausgang bekommen nie einen Monat, die Rückgabe den ihrer Miete (#1532)', () => {
  const deposit = suggest(tx('2025-01-20', 80000, { purpose: 'Kaution 1. Rate Januar' }), ctx({ monthlySollCents: () => 70000 }))
  assert.deepEqual(deposit?.target, { type: 'deposit', kind: 'received' })
  const reversal = suggest(tx('2026-11-05', -80000, { purpose: 'Miete November', reversal: true }), ctx({ payments: [payment('p0', '2026-11-02', 80000)] }))
  assert.deepEqual(reversal?.target, { ...RENT, designatedMonth: '2026-11' })
  const known = suggest(tx('2026-11-03', 80000, { purpose: 'Miete November' }), ctx({ payments: [payment('p1', '2026-11-02', 80000)] }))
  assert.deepEqual(known?.target, { type: 'existingPayment', paymentId: 'p1' })
  const nearby = suggest(tx('2026-11-14', 80000, { purpose: 'Miete November' }), ctx({ payments: [payment('p1', '2026-11-02', 80000)] }))
  assert.deepEqual(nearby?.target, RENT)
})

// #763: Die Antwort auf die Rückfrage beim Einlesen wird zum Vorschlag, immer gelb; ohne Mietverhältnis keiner.
test('#763: beim Einlesen beantwortet ergibt einen gelben Vorschlag statt „ohne Vorschlag“', () => {
  const answered = (as: 'rent' | 'deposit', tenancyId = 't1') => tx('2025-06-02', 50000, { counterpartyIban: 'DE44500105175407324931', answerTenancyId: tenancyId, answerAs: as })
  const rent = suggestWithSettlement(answered('rent'), ctx())
  assert.equal(rent.noSuggestion, null)
  assert.equal(rent.suggestion?.tenancyId, 't1')
  assert.equal(rent.suggestion?.light, 'yellow')
  assert.match(rent.suggestion?.reason ?? '', /^Aus der Rückfrage beim Einlesen\. /)
  assert.deepEqual(rent.suggestion?.target, { type: 'newPayment', kind: 'rent' })
  const deposit = suggestWithSettlement(answered('deposit'), ctx())
  assert.deepEqual([deposit.suggestion?.target, deposit.suggestion?.light, deposit.suggestion?.reason], [{ type: 'deposit', kind: 'received' }, 'yellow', 'Beim Einlesen als Kaution beantwortet'])
  const gone = suggestWithSettlement(answered('rent', 'weg'), ctx())
  assert.equal(gone.suggestion, null)
  assert.equal(gone.noSuggestion?.reason, 'unknownIban')
})

// #790, vierte Durchsicht S1/S2: nachgezahlte Vorauszahlungen (`laterPrepaymentCents`) am Posten.
test('#790 S1: ohne bisherige Zahlung ist auch der Betrag laut Brief eine Nachzahlung; danach nur der genaue Rest', () => {
  const fresh = [{ dueCents: 30000, laterPrepaymentCents: 10000, openCents: 20000 }]
  assert.deepEqual(suggest(tx('2026-04-10', 30000), settled(fresh)), { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, light: 'yellow', reason: 'Betrag wie die Nachzahlung laut der Abrechnung 2025; das Mietkonto ist sonst ausgeglichen' })
  assert.match(suggest(tx('2026-04-10', 20000), settled(fresh))?.reason ?? '', /offene Nachzahlung aus der Abrechnung 2025/)
  // Mehr nachgezahlt als die Nachzahlung: Der Brief nennt sie trotzdem.
  assert.equal((suggest(tx('2026-04-10', 5000), settled([{ dueCents: 5000, laterPrepaymentCents: 10000, openCents: -5000 }]))?.target as { kind?: string }).kind, 'settlement')
  // Nach einer Teilzahlung zählt nur der Rest.
  assert.deepEqual(suggest(tx('2026-04-10', 30000), settled([{ dueCents: 30000, laterPrepaymentCents: 10000, openCents: 5000, payments: [{ paymentId: 'x', date: '2026-03-10', cents: 15000 }] } as Partial<OpenSettlement>]))?.target, RENT)
})

test('#790 S2: Auszahlung nachgezahlter Vorauszahlungen ohne eigenes Ergebnis wird ohne Bestimmung vorgeschlagen', () => {
  const zero = suggest(tx('2026-04-01', -10000), settled([{ dueCents: 0, laterPrepaymentCents: 10000, openCents: -10000 }], null))
  assert.deepEqual(zero, { tenancyId: 't1', target: { type: 'newPayment', kind: 'settlement' }, light: 'yellow', reason: 'Betrag wie der offene Betrag zugunsten des Mieters aus der Abrechnung 2025 (darin nachgezahlte Vorauszahlungen)' })
  const credit = suggest(tx('2026-04-01', -15000), settled([{ dueCents: -5000, laterPrepaymentCents: 10000, openCents: -15000 }], null))
  assert.deepEqual(credit?.target, { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' })
  assert.equal(credit?.reason, 'Betrag wie der offene Betrag zugunsten des Mieters aus der Abrechnung 2025 (darin nachgezahlte Vorauszahlungen)')
})

// #790, nach der vierten Durchsicht: Was sich mit dem Rückstand im Mietkonto ausgleicht (`rentArrearsOffsetCents`), ist
// keine Auszahlung; vorgeschlagen wird nur der Rest.
test('#790: Auszahlung nur des Rests, der sich nicht mit dem Rückstand im Mietkonto ausgleicht', () => {
  const GENERIC = 'Auszahlung an den Mieter, etwa ein Guthaben aus der Abrechnung'
  const full = [{ dueCents: 0, laterPrepaymentCents: 10000, openCents: -10000, rentArrearsOffsetCents: 10000 }]
  assert.equal(suggest(tx('2026-04-01', -10000), settled(full, null))?.reason, GENERIC, 'ganz ausgeglichen: kein Vorschlag aus der Abrechnung')
  const part = [{ dueCents: -5000, laterPrepaymentCents: 10000, openCents: -15000, rentArrearsOffsetCents: 4000 }]
  assert.deepEqual(suggest(tx('2026-04-01', -11000), settled(part, null))?.target, { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' })
  assert.equal(suggest(tx('2026-04-01', -15000), settled(part, null))?.reason, GENERIC, 'der volle Betrag ist nicht auszuzahlen')
})

test('#790 fünfte Durchsicht S1: ein Guthaben ohne Nachgezahltes wird bei Rückstand im Mietkonto weiter voll erkannt', async () => {
  const { withArrearsOffsets } = await import('../src/settlementClaims.ts')
  const open = withArrearsOffsets([{ ...balance(), dueCents: -20000, openCents: -20000 }], new Map([['t1', 5000]]))
  assert.deepEqual(suggest(tx('2026-03-10', -20000), settled(open, null))?.target, { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' })
})

// #890: Büro mit Stellplätzen als eigenem Posten am selben Mietverhältnis. Der Mieter überweist Büro und Stellplätze
// getrennt; jeder der beiden Teile ist so eindeutig wie die ganze Monatsmiete. Soll 2.315,15 €, davon Stellplatz 190,40 €.
const OFFICE_SOLL = 231515
const OFFICE_PARKING = 19040
const office = (over: Partial<MatchContext> = {}): MatchContext =>
  ctx({ monthlySollCents: () => OFFICE_SOLL, monthlyParkingCents: () => OFFICE_PARKING, ...over })
const RENT_TARGET = { type: 'newPayment', kind: 'rent' } as const

test('#890: Überweisung in Höhe der Stellplatzmiete ist grün und nennt den Teil', () => {
  assert.deepEqual(suggest(tx('2026-11-03', OFFICE_PARKING), office()), {
    tenancyId: 't1', target: RENT_TARGET, light: 'green', reason: 'IBAN bekannt, Betrag wie Stellplatzmiete',
  })
})

test('#890: Überweisung in Höhe der Monatsmiete ohne Stellplatz ist grün und nennt den Teil', () => {
  assert.deepEqual(suggest(tx('2026-11-03', OFFICE_SOLL - OFFICE_PARKING), office()), {
    tenancyId: 't1', target: RENT_TARGET, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete ohne Stellplatz',
  })
  // Die ganze Monatsmiete bleibt, wie sie war.
  assert.deepEqual(suggest(tx('2026-11-03', OFFICE_SOLL), office()), {
    tenancyId: 't1', target: RENT_TARGET, light: 'green', reason: 'IBAN bekannt, Betrag wie Monatsmiete',
  })
})

test('#890: ein anderer Teilbetrag bleibt gelb; keine beliebigen Teilsummen', () => {
  for (const amount of [19000, 19041, OFFICE_SOLL - OFFICE_PARKING + 1, 2 * OFFICE_PARKING, OFFICE_SOLL - 2 * OFFICE_PARKING]) {
    const s = suggest(tx('2026-11-03', amount), office())
    assert.equal(s?.light, 'yellow', String(amount))
    assert.equal(s?.reason, 'Betrag weicht vom Soll ab (2.315,15 €)', String(amount))
  }
})

test('#890: ohne Stellplatz als eigenen Posten bleibt alles wie bisher', () => {
  for (const parking of [() => 0, () => null, undefined]) {
    const c = office({ monthlyParkingCents: parking })
    const s = suggest(tx('2026-11-03', OFFICE_PARKING), c)
    assert.equal(s?.light, 'yellow')
    assert.equal(s?.reason, 'Betrag weicht vom Soll ab (2.315,15 €)')
    assert.equal(suggest(tx('2026-11-03', OFFICE_SOLL), c)?.light, 'green')
  }
})

test('#890: der Teil gilt nur im Buchungsmonat und nur mit dem Stellplatz dieses Monats', () => {
  // Stellplatz ab Dezember teurer: Im November zählt die Novembermiete.
  const raised = office({ monthlyParkingCents: (_t, month) => (month >= '2026-12' ? 21000 : OFFICE_PARKING) })
  assert.equal(suggest(tx('2026-11-03', OFFICE_PARKING), raised)?.light, 'green')
  assert.equal(suggest(tx('2026-11-03', 21000), raised)?.light, 'yellow')
})

test('#890: die IBAN auch an einem anderen Mietverhältnis, dessen Stellplatzmiete gleich ist: gelb mit dem anderen', () => {
  const ended = tenancy({ id: 'alt', start: '2020-01-01', end: '2026-10-31', depositCents: undefined })
  const running = tenancy({ id: 't1', start: '2026-11-01', depositCents: undefined })
  const parkingOf = (id: string): number => (id === 'alt' ? 5000 : OFFICE_PARKING)
  const base = { tenancies: [ended, running], monthlyParkingCents: parkingOf }
  // Der Stellplatz des eben beendeten kostete 50 €: 190,40 € kann nur der Stellplatz von t1 sein.
  assert.equal(suggest(tx('2026-11-03', OFFICE_PARKING), office(base))?.light, 'green', 'Teil nur von t1')
  const same = office({ ...base, monthlyParkingCents: () => OFFICE_PARKING })
  const s = suggest(tx('2026-11-03', OFFICE_PARKING), same)
  assert.equal(s?.tenancyId, 't1')
  assert.equal(s?.light, 'yellow', 'der Betrag kann der Stellplatz des anderen im Vormonat sein')
  assert.deepEqual(s?.doubt, { reason: 'IBAN bekannt, Betrag wie Stellplatzmiete', tenancyIds: ['alt'] })
})

test('#890: Sammelüberweisung und mehrere laufende Mietverhältnisse bleiben unberührt: ein Teil entscheidet nicht zwischen zweien', () => {
  const both = office({ tenancies: [tenancy({ id: 'a', depositCents: undefined }), tenancy({ id: 'b', depositCents: undefined })] })
  const r = suggestWithSettlement(tx('2026-11-03', OFFICE_PARKING), both)
  assert.equal(r.suggestion, null)
  assert.deepEqual(r.noSuggestion, { reason: 'ambiguous', tenancyIds: ['a', 'b'] })
})

test('#890: nennt der Zweck einen Monat, wird er bei einem Teil nicht vorgeschlagen (nur bei genau dem Soll des Monats)', () => {
  const s = suggest(tx('2026-11-03', OFFICE_PARKING, { purpose: 'Stellplatz Miete November 2026' }), office())
  assert.deepEqual(s?.target, RENT_TARGET)
  assert.equal(s?.light, 'green')
})

// #1035, #900: Eine sonstige Forderung (Kleinreparatur) bekommt einen gelben Vorschlag nur bei genau ihrem
// offenen Betrag, nur bei genau einer solchen Forderung und nie, wenn der Betrag dem Soll gleicht.
test('Vorschlag (#1035): Betrag wie genau eine offene sonstige Forderung, nicht wie das Soll: gelb mit Bestimmung', () => {
  const claims = (list: { designation: string; label: string; openCents: number }[]) => ({ openTenantClaims: (id: string) => (id === 't1' ? list : []) })
  const hahn = { designation: 'kleinreparatur:k1', label: 'Kleinreparatur: Hahn vom 01.03.2025', openCents: 8000 }
  assert.deepEqual(suggest(tx('2025-03-20', 8000), ctx(claims([hahn]))), {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }, light: 'yellow',
    reason: 'Betrag wie die offene Forderung „Kleinreparatur: Hahn vom 01.03.2025“. Bitte prüfen Sie.',
  })
  // Zwei Forderungen gleicher Höhe: keine Bestimmung von selbst.
  assert.deepEqual(suggest(tx('2025-03-20', 8000), ctx(claims([hahn, { ...hahn, designation: 'kleinreparatur:k2' }])))?.target, { type: 'newPayment', kind: 'rent' })
  // Betrag wie das Soll: Miete, grün.
  assert.deepEqual(suggest(tx('2025-03-03', 80000), ctx(claims([{ ...hahn, openCents: 80000 }])))?.target, { type: 'newPayment', kind: 'rent' })
  // Eine erfasste Zahlung auf die Forderung in der Nähe: dieselbe Art vorschlagen (Durchsicht des Entwurfs S3).
  const near = suggest(tx('2025-03-21', 8000), ctx({ payments: [{ id: 'f', tenancyId: 't1', date: '2025-03-10', amountCents: 8000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }] }))
  assert.deepEqual(near?.target, { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' })
})

// Integrationsdurchsicht 0.27.0, S1 (#1086): Die Erstattung einer zu viel gezahlten Forderung ist ein Ausgang. Am Betrag
// wird sie als Forderung vorgeschlagen, nicht als Auszahlung aus der Abrechnung; eine schon erfasste Erstattung gleichen
// Betrags (#1086, „Erstattung anlegen“) geht dem vor, sonst stünde sie doppelt im Mietkonto.
test('Integrationsdurchsicht S1: Ausgang wie die Erstattung einer zu viel gezahlten Forderung: Forderung, gelb', () => {
  const claims = (list: { designation: string; label: string; openCents: number }[]) => ({ openTenantClaims: (id: string) => (id === 't1' ? list : []) })
  const over = { designation: 'kleinreparatur:k1', label: 'Kleinreparatur: Hahn vom 01.03.2025', openCents: -3000 }
  assert.deepEqual(suggest(tx('2025-04-02', -3000), ctx(claims([over]))), {
    tenancyId: 't1', target: { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }, light: 'yellow',
    reason: 'Betrag wie die Erstattung zur zu viel gezahlten Forderung „Kleinreparatur: Hahn vom 01.03.2025“. Bitte prüfen Sie.',
  })
  // Ein Eingang gleichen Betrags trifft die Überzahlung nie.
  assert.notDeepEqual(suggest(tx('2025-04-02', 3000), ctx(claims([over])))?.target, { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' })
  // Zwei Überzahlungen gleicher Höhe: keine Bestimmung von selbst, es bleibt beim bisherigen Vorschlag.
  assert.deepEqual(suggest(tx('2025-04-02', -3000), ctx(claims([over, { ...over, designation: 'kleinreparatur:k2' }])))?.target, { type: 'newPayment', kind: 'settlement' })
})

test('Integrationsdurchsicht S1: eine erfasste Erstattung gleichen Betrags geht beim Ausgang dem Vorschlag „Abrechnung“ vor', () => {
  const refund: Payment = { id: 'e', tenancyId: 't1', date: '2025-03-20', amountCents: -3000, kind: 'tenantClaim', designatedClaim: 'kleinreparatur:k1' }
  // Innerhalb von 7 Tagen: verknüpfen, grün (Regel 2).
  assert.deepEqual(suggest(tx('2025-03-25', -3000), ctx({ payments: [refund] }))?.target, { type: 'existingPayment', paymentId: 'e' })
  // Weiter weg, aber in der Nähe: gelb, mit der erfassten verknüpfen (Durchsicht S-a: eine neue Zahlung erstattete doppelt),
  // nie „Abrechnung“.
  const near = suggest(tx('2025-04-02', -3000), ctx({ payments: [refund] }))
  assert.deepEqual([near?.target, near?.light], [{ type: 'existingPayment', paymentId: 'e' }, 'yellow'])
  assert.equal(near?.reason, 'Am 20.03.2025 ist die Erstattung über denselben Betrag schon erfasst. Bitte prüfen Sie, ob es dieselbe ist.')
  // Auch wenn zugleich ein Guthaben aus der Abrechnung gleicher Höhe offen ist.
  const credit = settled([{ dueCents: -3000 }], null)
  assert.deepEqual(suggest(tx('2026-03-12', -3000), credit)?.target, { type: 'newPayment', kind: 'settlement', designatedSettlement: 'h|2025-01' }, 'ohne erfasste Erstattung: das Guthaben')
  const withCredit = suggest(tx('2026-03-12', -3000), settled([{ dueCents: -3000 }], null, { payments: [{ ...refund, date: '2026-03-01' }] }))
  assert.deepEqual(withCredit?.target, { type: 'existingPayment', paymentId: 'e' })
})

// Durchsicht S-b: Die Erstattung am Betrag hat dieselben Schutzregeln wie das Guthaben: „Kaution“ im Zweck oder ein
// Ausgang nach dem Auszug in Höhe der Kaution, die noch beim Vermieter liegt, bleibt die Rückzahlung der Kaution.
test('Integrationsdurchsicht S1, Durchsicht S-b: Kaution geht der Erstattung einer Forderung am Betrag vor', () => {
  const claims = { openTenantClaims: (id: string) => (id === 't1' ? [{ designation: 'kleinreparatur:k1', label: 'Hahn', openCents: -3000 }] : []) }
  assert.deepEqual(suggest(tx('2025-04-02', -3000, { purpose: 'Rueckzahlung Kaution' }), ctx(claims))?.target, { type: 'deposit', kind: 'refunded' })
  const ended = tenancy({ end: '2025-06-30', depositCents: 3000 })
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 3000 }
  assert.deepEqual(suggest(tx('2025-08-01', -3000), ctx({ ...claims, tenancies: [ended], depositEntries: [received] }))?.target, { type: 'deposit', kind: 'refunded' })
})

// #1119: Ab Juli führt ein anderes Programm die Mieten.
test('Vorschlag: keine Miete, die ein anderes Programm führt; davor, Kaution und Forderung wie bisher', () => {
  const elsewhere = (over: Partial<MatchContext> = {}) => ctx({ rentElsewhere: (_id, month) => month >= '2025-07', ...over })
  assert.equal(suggest(tx('2025-06-03', 80000), elsewhere())?.light, 'green')
  for (const t of [tx('2025-07-03', 80000), tx('2025-08-03', 12345), tx('2025-06-28', 80000, { purpose: 'Miete Juli 2025' })]) {
    assert.deepEqual(suggestWithSettlement(t, elsewhere()), { suggestion: null, settlementKey: null, noSuggestion: { reason: 'rentElsewhere', tenancyIds: ['t1'] } }, t.bookingDate)
  }
  // Der Juni ist bezahlt: Der Eingang Ende Juni ist die Julimiete.
  const paid = { arrearsCents: 0, uncertain: false, month: { sollCents: 80000, paidCents: 80000, overdue: false } }
  assert.equal(suggest(tx('2025-06-28', 80000, { purpose: '' }), elsewhere({ rentAccount: () => paid })), null)
  // Ein Rückstand von vorher wird im Juli nachgezahlt.
  assert.equal(suggest(tx('2025-07-10', 50000), elsewhere({ rentAccount: () => ({ arrearsCents: 50000, uncertain: false, month: null }) }))?.target.type, 'newPayment')
  const claim = suggest(tx('2025-08-03', 7000), elsewhere({ openTenantClaims: () => [{ designation: 'forderung:1', label: 'Schlüssel', openCents: 7000 }] }))
  assert.deepEqual(claim?.target, { type: 'newPayment', kind: 'tenantClaim', designatedClaim: 'forderung:1' })
})

test('Rücklastschrift ab dem Monat nur, wenn die zurückgegebene Miete hier erfasst ist (#1119, Gegenprüfung S4)', () => {
  const back = tx('2025-07-08', -80000, { reversal: true })
  const elsewhere = (payments: Payment[]) => ctx({ payments, rentElsewhere: (_id, month) => month >= '2025-07' })
  assert.equal(suggest(back, elsewhere([])), null)
  assert.match(suggest(back, elsewhere([payment('p', '2025-06-03', 80000)]))?.reason ?? '', /^Rückgabe der Miete vom 03\.06\.2025/)
})

// ---------- Kaution an den Erwerber (#1169) ----------
test('Übergabe an den Erwerber: vorgeschlagen nur, wenn genau eine Kaution oder Buchung passt', () => {
  const out = tx('2026-07-04', -150000, { counterpartyIban: 'DE75512108001245126199', purpose: 'Kaution Uebergabe' })
  const sold = (id: string, over: Partial<MatchTenancy> = {}) => tenancy({ id, iban: null, depositCents: 150000, handOverProblem: null, ...over })
  const entry = (id: string, tenancyId: string, kind: DepositEntry['kind'], date = '2024-01-02'): DepositEntry => ({ id, tenancyId, date, kind, amountCents: 150000 })
  const held = [entry('a1', 'a', 'received'), entry('b1', 'b', 'received')]
  const of = (tenancies: MatchTenancy[], depositEntries: DepositEntry[]) => suggest(out, ctx({ tenancies, depositEntries }))
  assert.deepEqual(of([sold('a')], held)?.target, { type: 'deposit', kind: 'handedOver' })
  assert.equal(of([sold('a'), sold('b')], held), null)
  // Endete ein Mietverhältnis vor dem Übergang, ist offen, ob der Erwerber eintritt: nie von selbst vorschlagen
  assert.equal(of([sold('a', { end: '2026-01-31', handOverDoubt: true })], held), null)
  const booked = [...held, entry('a2', 'a', 'handedOver', '2026-07-01'), entry('b2', 'b', 'handedOver', '2026-07-02')]
  assert.deepEqual(of([sold('a')], booked.filter((d) => d.tenancyId === 'a'))?.target, { type: 'existingDeposit', depositEntryId: 'a2' })
  assert.equal(of([sold('a'), sold('b')], booked), null)
})

// ---------- Der Zweck nennt eine Forderung (#1220) ----------
// Schreiben und QR-Code bitten seit #1220 um „<Art>: <Grund> vom <Tag>, <Wohnung>“ (client/src/claimLetter.ts).
const CLAIM_RENT = { designation: 'forderung:m', label: 'Sonstiges: Miete November 2026 vom 03.11.2026', openCents: 80000 }
const CLAIM_KEY = { designation: 'forderung:k', label: 'Schlüssel: Haustürschlüssel verloren vom 03.11.2026', openCents: 4500 }
const CLAIM_DAMAGE = { designation: 'forderung:d', label: 'Schaden: Brandfleck im Parkett vom 20.11.2026', openCents: 4500 }
const withClaims = (list: { designation: string; label: string; openCents: number }[], over: Partial<MatchContext> = {}) =>
  ctx({ openTenantClaims: (id) => (id === 't1' ? list : []), ...over })
const onClaim = (designatedClaim: string) => ({ type: 'newPayment', kind: 'tenantClaim', designatedClaim })

test('#1220: Grund „Miete November 2026“, Betrag wie die Miete: die Forderung, gelb, nie die Miete des Monats', () => {
  for (const purpose of ['Sonstiges: Miete November 2026 vom 03.11.2026, EG links', 'SONSTIGES: MIETE NOVEMBER 2026 VOM 03.11.\n2026, EG LINKS']) {
    const s = suggest(tx('2026-12-05', 80000, { purpose }), withClaims([CLAIM_RENT, CLAIM_KEY]))
    assert.deepEqual([s?.target, s?.light], [onClaim('forderung:m'), 'yellow'], purpose)
    assert.equal(s?.reason, 'Der Verwendungszweck nennt die Forderung „Sonstiges: Miete November 2026 vom 03.11.2026“, und der Betrag passt. Bitte prüfen Sie.')
  }
  // Schon bezahlt: keine Miete von selbst, der Vermieter wählt.
  const gone = suggest(tx('2026-12-05', 80000, { purpose: 'Sonstiges: Miete November 2026 vom 03.11.2026, EG links' }), withClaims([{ ...CLAIM_RENT, openCents: 0 }]))
  assert.deepEqual([gone?.target, gone?.light], [{ type: 'newPayment', kind: 'tenantClaim' }, 'yellow'])
  // Eine Miete, deren Zweck keine Forderung nennt, bleibt, wie sie war.
  assert.deepEqual(suggest(tx('2026-12-05', 80000, { purpose: 'Miete November 2026' }), withClaims([CLAIM_RENT]))?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2026-11' })
})

test('#1220: zwei Forderungen gleicher Höhe: der Zweck entscheidet, auch gekürzt und ohne Umlaute, auch bei einem Teilbetrag', () => {
  const both = withClaims([CLAIM_KEY, CLAIM_DAMAGE])
  assert.deepEqual(suggest(tx('2026-12-05', 4500, { purpose: 'Schaden: Brandfleck im Parkett vom 20.11.2026, EG links' }), both)?.target, onClaim('forderung:d'))
  assert.deepEqual(suggest(tx('2026-12-05', 4500, { purpose: 'SCHLUESSEL: HAUSTUERSCHL... VOM 03.11.2026, EG LINKS' }), both)?.target, onClaim('forderung:k'))
  const part = suggest(tx('2026-12-05', 2000, { purpose: 'Schaden: Brandfleck im Parkett vom 20.11.2026, EG links' }), both)
  assert.deepEqual(part?.target, onClaim('forderung:d'))
  assert.match(part?.reason ?? '', /offen 45,00 €/)
  // Ein anderer Grund am selben Tag ist eine andere Forderung.
  const other = { ...CLAIM_DAMAGE, designation: 'forderung:e', label: 'Schaden: Brandfleck vom 20.11.2026' }
  assert.deepEqual(suggest(tx('2026-12-05', 4500, { purpose: 'Schaden: Brandfleck vom 20.11.2026, EG links' }), withClaims([CLAIM_DAMAGE, other]))?.target, onClaim('forderung:e'))
})

test('#1220: mehrere Forderungen im Zweck: aufgeteilt, wenn die Summe passt; sonst wählt der Vermieter', () => {
  const purpose = 'Schaden vom 20.11.2026, Schlüssel vom 03.11.2026, EG links'
  const s = suggest(tx('2026-12-05', 9000, { purpose }), withClaims([CLAIM_KEY, CLAIM_DAMAGE]))
  assert.deepEqual(s?.parts, [{ amountCents: 4500, target: onClaim('forderung:k') }, { amountCents: 4500, target: onClaim('forderung:d') }])
  assert.equal(s?.light, 'yellow')
  for (const [p, cents] of [[purpose, 80000], ['Forderungen laut Schreiben vom 01.12.2026, EG links', 80000]] as const) {
    const open = suggest(tx('2026-12-05', cents, { purpose: p }), withClaims([CLAIM_KEY, CLAIM_DAMAGE]))
    assert.deepEqual([open?.target, open?.light, open?.parts], [{ type: 'newPayment', kind: 'tenantClaim' }, 'yellow', undefined], p)
  }
})

test('#1220: dieselbe IBAN bei Wohnung und Garage: Der Zweck nennt die Forderung der Garage, der Betrag gleicht der Miete der Wohnung', () => {
  const c = ctx({ tenancies: [FLAT, GARAGE], monthlySollCents: soll, openTenantClaims: (id) => (id === 'garage' ? [CLAIM_RENT] : []) })
  const s = suggest(tx('2026-12-05', 80000, { purpose: 'Sonstiges: Miete November 2026 vom 03.11.2026, Garage' }), c)
  assert.deepEqual([s?.tenancyId, s?.target, s?.light], ['garage', onClaim('forderung:m'), 'yellow'])
})

test('#1220: eine erfasste Miete gleichen Betrags in der Nähe wird nicht verknüpft, sondern genannt; eine Zahlung auf die Forderung schon', () => {
  const purpose = 'Sonstiges: Miete November 2026 vom 03.11.2026, EG links'
  for (const date of ['2026-12-03', '2026-11-25']) {
    const s = suggest(tx('2026-12-05', 80000, { purpose }), withClaims([CLAIM_RENT], { payments: [payment('p', date, 80000)] }))
    assert.deepEqual([s?.target, s?.light], [onClaim('forderung:m'), 'yellow'], date)
    assert.match(s?.reason ?? '', /ist schon eine andere Zahlung über denselben Betrag erfasst\.$/)
  }
  const paid: Payment = { ...payment('f', '2026-12-03', 80000), kind: 'tenantClaim', designatedClaim: 'forderung:m' }
  assert.deepEqual(suggest(tx('2026-12-05', 80000, { purpose }), withClaims([{ ...CLAIM_RENT, openCents: 0 }], { payments: [paid] }))?.target, { type: 'existingPayment', paymentId: 'f' })
})

// ---------- Rückgabe (#1512) ----------
const RETURNED = { reason: 'returned', tenancyIds: ['t1'] }
const WORD = { purpose: 'Ruecklastschrift Miete Juni' }
const june = payment('juni', '2025-06-02', 80000)
const outcome = (t: BankTransaction, c: MatchContext) => {
  const r = suggestWithSettlement(t, c)
  return r.suggestion ? [r.suggestion.target.type === 'newPayment' ? r.suggestion.target.kind : r.suggestion.target.type, r.suggestion.light, r.suggestion.parts?.map((p) => p.amountCents)] : r.noSuggestion
}

test('#1512: Rückgabe laut Bank oder Zweck nimmt die frühere Miete zurück, gebucht oder im selben Auszug vorgeschlagen', () => {
  const rent = ['rent', 'yellow', undefined]
  assert.deepEqual(outcome(tx('2025-06-04', -80000, WORD), ctx({ payments: [june] })), rent)
  assert.deepEqual(outcome(tx('2025-06-04', -80000, { reversal: true }), ctx({ payments: [june] })), rent)
  assert.deepEqual(outcome(tx('2025-06-04', -80000, WORD), ctx({ proposedPayments: [{ tenancyId: 't1', date: '2025-06-02', amountCents: 80000, kind: 'rent', month: null }] })), rent)
  for (const purpose of ['RÜCKLASTSCHRIFT', 'RETURN/REFUND Widerspruch', 'REJECT', 'Lastschriftrückgabe', 'Rückbuchung Miete', 'Retoure']) assert.deepEqual(outcome(tx('2025-06-04', -80000, { purpose }), ctx({ payments: [june] })), rent, purpose)
  // Im Folgemonat, mit Monat im Zweck: Die Rückgabe nennt ihn (#1532), offen ist danach der Juni und nicht der Juli
  const s = suggest(tx('2025-07-05', -80000, WORD), ctx({ payments: [june, payment('juli', '2025-07-02', 80000)] }))
  assert.equal(s?.reason, 'Rückgabe der Miete vom 02.06.2025 (Juni 2025): Diese Zahlung zählt danach im Mietkonto nicht mehr, der Betrag ist wieder offen. Spätere Mieten, die keinen Monat nennen, zählen dann zuerst für ältere Monate. Bitte prüfen Sie.')
  assert.deepEqual(s?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' })
})

test('#1512: ohne eindeutige Miete die Rückfrage, nie ein Guthaben', () => {
  for (const over of [WORD, { reversal: true }]) {
    assert.deepEqual(outcome(tx('2025-06-04', -80000, over), ctx()), RETURNED, 'nichts erfasst')
    assert.deepEqual(outcome(tx('2025-06-04', -40000, over), ctx({ payments: [june] })), RETURNED, 'Teilbetrag')
    assert.deepEqual(outcome(tx('2025-06-01', -80000, over), ctx({ payments: [june] })), RETURNED, 'Miete kam erst danach')
    assert.deepEqual(outcome(tx('2025-06-04', -80000, over), ctx({ payments: [{ ...june, tenancyId: 'anderer' }] })), RETURNED)
    assert.deepEqual(outcome(tx('2025-06-04', -18000, over), ctx({ payments: [june, { ...payment('n', '2025-06-03', 18000), kind: 'settlement' }] })), RETURNED, 'eine Nachzahlung ging zurück')
    assert.deepEqual(outcome(tx('2025-06-04', -80500, over), ctx({ payments: [june, payment('garage', '2025-06-02', 79000)] })), RETURNED, 'zwei Beträge möglich')
  }
})

test('#1512: Was schon zurückging, geht nicht noch einmal zurück; zwei gleiche Mieten gehen zweimal zurück', () => {
  const back = tx('2025-06-20', -80000, WORD)
  const booked = payment('zurueck', '2025-06-04', -80000)
  const linked = { linkedPaymentIds: new Set(['zurueck']) }
  assert.deepEqual(outcome(back, ctx({ payments: [june, booked], ...linked })), RETURNED)
  assert.deepEqual(outcome(back, ctx({ payments: [june, { ...june, id: 'juni2' }, booked], ...linked })), ['rent', 'yellow', undefined])
  // Erneut gezahlt und erneut zurück
  assert.deepEqual(outcome(back, ctx({ payments: [june, booked, payment('neu', '2025-06-10', 80000)], ...linked })), ['rent', 'yellow', undefined])
})

test('#1512: Entgelt der Bank im Betrag: nur die Miete wird zurückgenommen, der Rest ist eine eigene Rückfrage', () => {
  assert.deepEqual(outcome(tx('2025-06-04', -80350, WORD), ctx({ payments: [june] })), ['rent', 'yellow', [-80000]])
  assert.deepEqual(outcome(tx('2025-06-04', -82001, WORD), ctx({ payments: [june] })), RETURNED)
  // Nach einer kleinen Mieterhöhung zählen zuerst die letzten acht Wochen
  assert.deepEqual(outcome(tx('2025-06-04', -80350, WORD), ctx({ payments: [june, payment('alt', '2025-01-02', 79500)] })), ['rent', 'yellow', [-80000]])
  const rest = ctx({ payments: [june], bookedHistory: [{ id: 'x', bookingDate: '2025-06-04', counterpartyIban: TENANT, amountCents: -80350, setAside: false, links: [{ tenancyId: 't1', rent: true, cents: -80000 }] }] })
  assert.deepEqual(suggestWithSettlement(tx('2025-06-04', -350, { ...WORD, id: 'x' }), rest).noSuggestion, { ...RETURNED, rest: true })
})

test('#1512: eine echte Auszahlung bleibt eine, das Wort im Zweck allein deutet sie nicht um', () => {
  const payout = ['settlement', 'yellow', undefined]
  assert.deepEqual(outcome(tx('2025-06-04', -12000, { purpose: 'Guthaben 2024' }), ctx({ payments: [june] })), payout)
  assert.deepEqual(outcome(tx('2025-06-04', -12000, { purpose: 'Guthaben 2024 abzüglich Rücklastschrift' }), ctx({ payments: [june] })), payout)
  assert.deepEqual(outcome(tx('2025-06-04', -80000, { purpose: 'Guthaben 2024 abzüglich Rücklastschrift' }), ctx({ payments: [june] })), RETURNED, 'Betrag wie die Miete: Rückfrage')
  assert.deepEqual(outcome(tx('2025-06-04', -80000, { purpose: 'Rückgabe' }), ctx({ payments: [june] })), payout, '„Rückgabe“ allein sagt nichts')
  assert.match(suggest(tx('2025-06-04', -80000, { purpose: 'Ueberweisung' }), ctx({ payments: [june] }))?.reason ?? '', /Ging eine Miete zurück, wählen Sie die Art „Miete“\.$/)
  // #1570: ebenso mit Entgelt, etwa eine Rückgabe aus 0.29.0 ohne Kennzeichen
  assert.match(suggest(tx('2025-06-04', -80300, { purpose: 'Ueberweisung' }), ctx({ payments: [june] }))?.reason ?? '', /Ging eine Miete über 800,00 € zurück, .*nur diesen Betrag; die übrigen 3,00 € sind dann vermutlich das Entgelt der Bank\.$/)
  // Nicht, wenn der Zweck ein Guthaben nennt oder die Miete länger als acht Wochen her ist
  const reason = (date: string, purpose: string): string => suggest(tx(date, -80300, { purpose }), ctx({ payments: [june] }))?.reason ?? ''
  assert.match(reason('2025-06-04', 'Guthaben Nebenkosten 2024'), /etwa ein Guthaben aus der Abrechnung$/)
  assert.match(reason('2025-09-15', 'Ueberweisung'), /etwa ein Guthaben aus der Abrechnung$/)
})

test('#1512: die eigene Überweisung kam zurück: nie eine Miete, auch nicht grün', () => {
  assert.deepEqual(outcome(tx('2025-06-04', 80000, { reversal: true }), ctx()), RETURNED)
  assert.deepEqual(outcome(tx('2025-06-04', 80000), ctx()), ['rent', 'green', undefined])
})

// ---------- Kaution in Höhe der Monatsmiete (#1517) ----------
const LIKE_RENT = { tenancies: [tenancy({ depositCents: 80000 })] }
const history = (id: string, bookingDate: string, over: Partial<NonNullable<MatchContext['bookedHistory']>[number]> = {}) => ({ id, bookingDate, counterpartyIban: TENANT, amountCents: 80000, setAside: false, purpose: 'Ueberweisung', links: [], ...over })

test('#1517: „Kaution“ im Zweck bei offener Kaution ist gelb die Kaution, auch wenn der Betrag der Miete gleicht', () => {
  const deposit = ['deposit', 'yellow', undefined]
  const named = { purpose: 'Kaution' }
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx(LIKE_RENT)), deposit)
  assert.deepEqual(outcome(tx('2025-06-02', 80000, named), ctx(LIKE_RENT)), deposit, 'auch später')
  // Eine erfasste Miete gleichen Betrags ist nicht dieser Eingang, eine als Miete gebuchte Kaution schon, aber gelb
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx({ ...LIKE_RENT, payments: [payment('p', '2025-01-03', 80000)] })), deposit)
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx({ ...LIKE_RENT, payments: [{ ...payment('p', '2025-01-02', 80000), note: 'Kaution' }] })), ['existingPayment', 'yellow', undefined])
  // Nicht vereinbart, schon eingegangen oder als Bürgschaft: wie bisher
  const green = ['rent', 'green', undefined]
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx({ tenancies: [tenancy({ depositCents: undefined })] })), green)
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx({ tenancies: [tenancy({ depositCents: 80000, depositStatus: 'erhalten' })] })), green)
  assert.deepEqual(outcome(tx('2025-01-02', 80000, named), ctx({ tenancies: [tenancy({ depositCents: 80000, depositForm: 'guarantee' })] })), green)
})

test('#1517: zwei gleiche Eingänge nahe dem Mietbeginn sind gelb, solange die Kaution offen ist; sonst bleibt die Miete grün', () => {
  const at = (date: string, over: Partial<MatchContext>) => { const s = suggest(tx(date, 80000, { purpose: 'Ueberweisung' }), ctx({ ...LIKE_RENT, ...over })); return s?.light }
  assert.equal(at('2025-01-03', { bookedHistory: [history('y', '2025-01-02')] }), 'yellow')
  assert.equal(at('2025-01-02', { bookedHistory: [history('y', '2025-01-03')] }), 'yellow', 'auch der erste von beiden')
  assert.equal(at('2025-01-03', { bookedHistory: [history('y', '2025-01-02', { links: [{ tenancyId: 't1', rent: true, cents: 80000 }] })] }), 'yellow', 'einer schon als Miete gebucht')
  for (const [name, bookedHistory] of Object.entries({
    allein: [], folgemonat: [history('y', '2025-01-31')], genannt: [history('y', '2025-01-02', { purpose: 'Kaution' })], kaution: [history('y', '2025-01-02', { links: [{ tenancyId: 't1', rent: false, cents: 80000 }] })],
    beiseite: [history('y', '2025-01-02', { setAside: true })], fremd: [history('y', '2025-01-02', { counterpartyIban: PAYER })], betrag: [history('y', '2025-01-02', { amountCents: 9500 })],
  })) assert.equal(at('2025-01-03', { bookedHistory }), 'green', name)
  const twin = { bookedHistory: [history('y', '2025-06-02')] }
  assert.equal(at('2025-06-03', twin), 'green', 'lange nach dem Beginn')
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-02', kind: 'received', amountCents: 80000 }
  assert.equal(at('2025-01-03', { bookedHistory: [history('y', '2025-01-02')], depositEntries: [received], linkedDepositEntryIds: new Set(['d']) }), 'green', 'Kaution eingegangen')
  assert.equal(at('2025-01-03', { ...ctx(), tenancies: [tenancy()], bookedHistory: [history('y', '2025-01-02')] }), 'green', 'Kaution in anderer Höhe')
})

// ---------- Fachliche Durchsicht zu #1512 und #1517 ----------
test('#1512: Nennt der Zweck einen Monat ohne passende Miete, kommt die Rückfrage, nie die Rücknahme einer anderen Miete', () => {
  const may = payment('mai', '2025-05-02', 80000)
  const back = (over: Partial<MatchContext>, date = '2025-07-10') => outcome(tx(date, -80000, WORD), ctx(over))
  assert.deepEqual(back({ payments: [may] }), RETURNED, 'Junimiete beiseitegelegt oder nie erfasst')
  const first = { ...payment('z', '2025-06-04', -80000), note: 'Ruecklastschrift Miete Juni' }
  assert.deepEqual(back({ payments: [may, june, first], linkedPaymentIds: new Set(['z']) }), RETURNED, 'zweite Rückgabe des Juni')
  // Die erste kam erst nach der Julimiete: Sie verbraucht den Juni, nicht den Juli
  const july = payment('juli', '2025-07-02', 80000)
  assert.deepEqual(back({ payments: [may, june, july, { ...first, date: '2025-07-07' }], linkedPaymentIds: new Set(['z']) }), RETURNED)
  for (const p of [june, { ...june, date: '2025-05-28' }, { ...june, date: '2025-07-05', note: 'Miete Juni' }]) assert.deepEqual(back({ payments: [may, p] }), ['rent', 'yellow', undefined], p.date)
  assert.deepEqual(back({ payments: [may, { ...june, date: '2025-07-05', note: 'Miete Juli' }] }), RETURNED)
})

test('#1512: Eine später von Hand erfasste Rückgabe nennt der Vorschlag', () => {
  const s = suggest(tx('2025-06-04', -80000, WORD), ctx({ payments: [june, payment('hand', '2025-06-25', -80000)] }))
  assert.match(s?.reason ?? '', /Am 25\.06\.2025 ist schon eine Rückgabe über denselben Betrag erfasst; ist es dieselbe, buchen Sie diese nicht noch einmal\./)
})

test('#1512: Miete und Rückgabe am selben Tag, ohne Monat: Der Vorschlag sagt, dass ein früherer Monat offen sein kann', () => {
  const reason = (date: string) => suggest(tx(date, -80000, { reversal: true }), ctx({ payments: [june] }))?.reason ?? ''
  assert.match(reason('2025-06-02'), /wieder offen\. Weil Miete und Rückgabe am selben Tag stehen, kann er dort bei einem früheren Monat offen sein; die Summe stimmt\./)
  assert.doesNotMatch(reason('2025-06-04'), /selben Tag/)
})

// #1532: Kennt der Vorschlag den Monat der zurückgegangenen Miete (an der Zahlung oder in ihrem Zweck), nennt die Rückgabe
// ihn. Das Mietkonto nimmt dann diesen Monat zurück, auch am selben Tag und nach späteren Mieten.
test('#1532: Die Rückgabe nennt den Monat ihrer Miete, wenn er bekannt ist und im Mietverhältnis liegt', () => {
  const named = { ...june, designatedMonth: '2025-06' }
  const noted = { ...june, note: 'Miete Juni' }
  const july = payment('juli', '2025-07-02', 80000)
  for (const [label, p] of [['Monat an der Zahlung', named], ['Monat im Zweck', noted]] as const) {
    // am selben Tag
    const same = suggest(tx('2025-06-02', -80000, WORD), ctx({ payments: [p] }))
    assert.deepEqual(same?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' }, label)
    assert.equal(same?.reason, 'Rückgabe der Miete vom 02.06.2025 (Juni 2025): Diese Zahlung zählt danach im Mietkonto nicht mehr, der Betrag ist wieder offen. Bitte prüfen Sie.', label)
    assert.equal(same?.light, 'yellow')
    // nach der Julimiete
    const later = suggest(tx('2025-07-05', -80000, WORD), ctx({ payments: [p, july] }))
    assert.deepEqual(later?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' }, label)
    assert.doesNotMatch(later?.reason ?? '', /zuletzt bezahlten/, label)
    // mit Entgelt der Bank trägt der Teil den Monat
    const fee = suggest(tx('2025-06-04', -80350, WORD), ctx({ payments: [p] }))
    assert.deepEqual(fee?.parts, [{ amountCents: -80000, target: { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' } }], label)
  }
  // im selben Auszug vorgeschlagen
  const proposed = suggest(tx('2025-06-02', -80000, WORD), ctx({ proposedPayments: [{ tenancyId: 't1', date: '2025-06-02', amountCents: 80000, kind: 'rent', month: '2025-06' }] }))
  assert.deepEqual(proposed?.target, { type: 'newPayment', kind: 'rent', designatedMonth: '2025-06' })
  // Ohne bekannten Monat bleibt die Rückgabe ohne Monat, mit den bisherigen Sätzen
  assert.deepEqual(suggest(tx('2025-06-02', -80000, { reversal: true }), ctx({ payments: [june] }))?.target, { type: 'newPayment', kind: 'rent' })
  // Ein Monat außerhalb des Mietverhältnisses wird nicht genannt (das Buchen lehnte ihn ab)
  const ended = ctx({ payments: [{ ...june, note: 'Miete Juli' }] })
  const out = suggest(tx('2025-06-04', -80000, { reversal: true }), { ...ended, tenancies: ended.tenancies.map((t) => ({ ...t, end: '2025-06-30' })) })
  assert.deepEqual(out?.target, { type: 'newPayment', kind: 'rent' })
})

// Durchsicht M2: Der Monat steht nur da, wenn der Zweck der Rückgabe ihn sicher nennt, oder wenn er weder Monat noch Datum
// nennt und nur eine Miete infrage kommt. Sonst kein Monat, und der Satz behauptet keinen und keine bestimmte Miete.
const UNSURE = 'Rückgabe einer Miete über 800,00 €. Für welchen Monat, ist nicht sicher: Es passen mehrere Mieten, oder der Verwendungszweck ist nicht eindeutig. Der Betrag ist danach im Mietkonto wieder offen, und zwar bei den zuletzt bezahlten Monaten. Wählen Sie den Monat der zurückgegangenen Miete bei „Für Monat (laut Verwendungszweck)“, sonst steht womöglich ein falscher Monat offen. Bitte prüfen Sie.'
test('#1532: Kommen mehrere Mieten infrage, nennt die Rückgabe nur einen Monat, den ihr Zweck sicher nennt', () => {
  const rents = [payment('mai', '2025-05-02', 80000), payment('juni', '2025-06-02', 80000), payment('juli', '2025-07-02', 80000)].map((p, i) => ({ ...p, note: `Miete ${['Mai', 'Juni', 'Juli'][i]} 2025` }))
  const back = (purpose: string, date = '2025-07-08', payments = rents) => suggest(tx(date, -80000, { purpose, reversal: true }), ctx({ payments }))
  const monthOf = (s: Suggestion | null) => (s?.target.type === 'newPayment' ? s.target.designatedMonth ?? null : assert.fail('kein Vorschlag'))
  for (const [purpose, month, day] of [
    ['Ruecklastschrift Miete Juni 2025', '2025-06', '02.06.2025'], ['Ruecklastschrift Miete Juni vom 02.06.2025', '2025-06', '02.06.2025'],
    ['Ruecklastschrift Miete Mai', '2025-05', '02.05.2025'], ['Rücklastschrift Miete Mai, Widerspruch', '2025-05', '02.05.2025'],
    ['Lastschrift vom 02.06.2025', '2025-06', '02.06.2025'], ['Rueckgabe Lastschrift v. 2.6.25', '2025-06', '02.06.2025'], ['Lastschrift 2025-05-02', '2025-05', '02.05.2025'],
    ['Lastschrift vom 03.06.', '2025-06', '02.06.2025'],
  ] as const) {
    const s = back(purpose)
    assert.equal(monthOf(s), month, purpose)
    assert.ok(s?.reason.startsWith(`Rückgabe der Miete vom ${day} (`), `${purpose}: ${s?.reason}`)
  }
  // Vier Monate später: Es gibt nur einen Juni, in dem eine Miete kam
  assert.equal(monthOf(back('Ruecklastschrift Miete Juni', '2025-10-08', [...rents, { ...payment('okt', '2025-10-02', 80000), note: 'Miete Oktober 2025' }])), '2025-06')
  for (const purpose of ['', 'RETURN', 'RETURN Wohnung 3 Juni 2025', 'Ruecklastschrift Mai Garage', 'Ruecklastschrift Miete Mai Mayer', 'Lastschrift vom 17.06.2025', 'Lastschriften vom 02.06.2025 und 02.07.2025', 'Ruecklastschrift Miete Mai und Juni']) {
    const s = back(purpose)
    assert.equal(monthOf(s), null, purpose)
    assert.equal(s?.reason, UNSURE, purpose)
  }
})

// „Ruecklastschrift vom 03.07.“ nennt den Tag der Rückgabe, nicht den der Lastschrift
test('#1532: Ein Tag kurz vor der Buchung der Rückgabe nennt keinen Monat, außer es ist der Buchungstag einer Miete und heißt Lastschrift', () => {
  const rents = [payment('mai', '2025-05-02', 80000), payment('juni', '2025-06-02', 80000), payment('juli', '2025-07-02', 80000)].map((p, i) => ({ ...p, note: `Miete ${['Mai', 'Juni', 'Juli'][i]} 2025` }))
  const back = (purpose: string, date: string, payments = rents) => suggest(tx(date, -80000, { purpose, reversal: true }), ctx({ payments }))
  const monthOf = (s: Suggestion | null) => (s?.target.type === 'newPayment' ? s.target.designatedMonth ?? null : assert.fail('kein Vorschlag'))
  for (const [purpose, date] of [
    ['Ruecklastschrift vom 03.07.2025', '2025-07-04'], ['Ruecklastschrift vom 02.07.2025', '2025-07-04'], ['Rück-Lastschrift vom 02.07.2025', '2025-07-04'], ['Rueckgabe vom 02.07.2025', '2025-07-02'],
    ['Lastschrift vom 03.07.2025', '2025-07-04'], ['Lastschrift Rueckgabe vom 02.07.2025', '2025-07-04'], ['Ruecklastschrift vom 03.07.2025', '2025-07-07'],
  ] as const) {
    const s = back(purpose, date)
    assert.equal(monthOf(s), null, purpose)
    assert.equal(s?.reason, UNSURE, purpose)
  }
  for (const [purpose, date, month] of [
    ['Lastschrift vom 02.07.2025', '2025-07-04', '2025-07'], ['Rueckgabe Lastschrift v. 2.7.25', '2025-07-04', '2025-07'], ['Rücklastschrift, Einzug vom 02.07.2025', '2025-07-04', '2025-07'], ['Ruecklastschrift vom 03.06.2025', '2025-07-04', '2025-06'],
  ] as const) assert.equal(monthOf(back(purpose, date)), month, purpose)
  // Kommt nur eine Miete infrage, bleibt es bei ihr
  assert.equal(monthOf(back('Ruecklastschrift vom 03.07.2025', '2025-07-04', rents.slice(2))), '2025-07')
})

test('#1532: Ist die Miete sicher, ihr Monat aber nicht lesbar oder doppelt bezahlt, bittet der Vorschlag um die Wahl und sagt, warum', () => {
  const back = (purpose: string, payments: Payment[]) => suggest(tx('2025-06-10', -80000, { purpose, reversal: true }), ctx({ payments, linkedPaymentIds: new Set(payments.map((p) => p.id)) }))
  const CHOOSE = ' Wählen Sie den Monat der zurückgegangenen Miete bei „Für Monat (laut Verwendungszweck)“, sonst steht womöglich ein falscher Monat offen. Bitte prüfen Sie.'
  const unread = back('Ruecklastschrift', [{ ...june, note: 'Wohnung 3' }])
  assert.deepEqual(unread?.target, { type: 'newPayment', kind: 'rent' })
  assert.equal(unread?.reason, `Rückgabe der Miete vom 02.06.2025: Der Betrag ist danach im Mietkonto wieder offen. Für welchen Monat sie war, ist nicht zu erkennen.${CHOOSE}`)
  const twice = back('Lastschrift vom 30.05.2025', [{ ...june, date: '2025-05-30', note: 'Miete Juni 2025' }, { ...payment('juni2', '2025-06-08', 80000), note: 'Miete Juni 2025' }])
  assert.deepEqual(twice?.target, { type: 'newPayment', kind: 'rent' })
  assert.equal(twice?.reason, `Rückgabe der Miete vom 30.05.2025: Der Betrag ist danach im Mietkonto wieder offen, und zwar bei den zuletzt bezahlten Monaten. Für denselben Monat ist eine weitere Zahlung erfasst.${CHOOSE}`)
  // Mit Monat nichts zu wählen
  assert.doesNotMatch(back('Ruecklastschrift', [{ ...june, note: 'Miete Juni 2025' }])?.reason ?? '', /Wählen Sie den Monat/)
})

test('#1532: Zwei Zahlungen für denselben Monat: Die Rückgabe nennt keinen Monat; eine schon zurückgegangene zählt nicht mit', () => {
  const twice = [{ ...june, note: 'Miete Juni 2025' }, { ...payment('juni2', '2025-06-05', 80000), note: 'Miete Juni 2025' }]
  const target = (purpose: string, payments: Payment[], date = '2025-06-10') => suggest(tx(date, -80000, { purpose, reversal: true }), ctx({ payments, linkedPaymentIds: new Set(payments.map((p) => p.id)) }))?.target
  const RENT = { type: 'newPayment', kind: 'rent' }
  for (const purpose of ['Ruecklastschrift Miete Juni 2025', 'Lastschrift vom 02.06.2025', '']) assert.deepEqual(target(purpose, twice), RENT, purpose)
  const gone = { ...payment('weg', '2025-06-04', -80000), designatedMonth: '2025-06' }
  assert.deepEqual(target('Ruecklastschrift Miete Juni 2025', [...twice, gone]), { ...RENT, designatedMonth: '2025-06' })
  // Wer am Monatsende für den nächsten zahlt: Die Zahlung vom 30.06. ist die Julimiete, keine zweite für Juni
  const early = [payment('a', '2025-05-30', 80000), payment('b', '2025-06-30', 80000)]
  assert.deepEqual(target('Ruecklastschrift Miete Juni 2025', early, '2025-07-03'), { ...RENT, designatedMonth: '2025-06' })
  // Nennt der Zweck nichts und kommt nur eine Miete infrage, gilt ihr Monat; ein Monat, der sich nicht sicher lesen lässt, verhindert ihn
  const one = twice.slice(0, 1)
  assert.deepEqual(target('RETURN', one), { ...RENT, designatedMonth: '2025-06' })
  assert.deepEqual(target('RETURN Wohnung 3 Juli 2025', one), RENT)
})

test('#1517: Miete und Kaution im selben Zweck: in Höhe der Miete gelb die Miete, als Summe gelb die Aufteilung', () => {
  assert.deepEqual(outcome(tx('2025-01-02', 80000, { purpose: 'Miete Januar, Kaution folgt' }), ctx(LIKE_RENT)), ['rent', 'yellow', undefined])
  assert.deepEqual(outcome(tx('2025-01-02', 80000, { purpose: 'Mietkaution' }), ctx(LIKE_RENT)), ['deposit', 'yellow', undefined])
  assert.deepEqual(outcome(tx('2025-01-02', 160000, { purpose: 'Miete und Kaution' }), ctx(LIKE_RENT)), ['rent', 'yellow', [80000, 80000]])
  // Eine erfasste Miete gleichen Betrags: verknüpfen nur gelb, es kann auch die Kaution sein
  const linked = suggest(tx('2025-01-02', 80000, { purpose: 'Miete Januar, Kaution folgt' }), ctx({ ...LIKE_RENT, payments: [payment('m', '2025-01-03', 80000)] }))
  assert.deepEqual([linked?.target, linked?.light], [{ type: 'existingPayment', paymentId: 'm' }, 'yellow'])
  // Schon vorgeschlagene Kautionen senken den offenen Rest
  assert.deepEqual(outcome(tx('2025-01-05', 80000, { purpose: 'Kaution' }), ctx({ ...LIKE_RENT, proposedDepositCents: () => 80000 })), ['rent', 'yellow', undefined])
})

// ---------- Code-Durchsicht zu #1512 ----------
test('#1512: die zurückgekommene eigene Überweisung wird auch mit einer erfassten Miete nie grün verknüpft', () => {
  const c = ctx({ payments: [payment('m', '2025-06-03', 80000)] })
  assert.deepEqual(outcome(tx('2025-06-04', 80000, { reversal: true }), c), { ...RETURNED, recordedRentOn: '2025-06-03' })
  assert.deepEqual(outcome(tx('2025-06-04', 80000), c), ['existingPayment', 'green', undefined])
})

test('#1512: Ohne Mietverhältnis kennzeichnet der Server den Ausgang als Rückgabe, eine Auszahlung nur mit Kennzeichen der Bank', () => {
  const why = (over: Partial<BankTransaction>, cents = -80000, c = ctx()) => suggestWithSettlement(tx('2025-06-04', cents, { counterpartyIban: null, purpose: 'x', ...over }), c).noSuggestion
  assert.deepEqual(why(WORD), { reason: 'noIban', returned: true })
  assert.deepEqual(why({ reversal: true }), { reason: 'noIban', returned: true })
  assert.deepEqual(why({ ...WORD, counterpartyIban: PAYER }), { reason: 'unknownIban', returned: true })
  for (const over of [{}, { purpose: 'Rücküberweisung Kaution' }]) assert.deepEqual(why(over), { reason: 'noIban' })
  assert.deepEqual(why(WORD, 80000), { reason: 'noIban' })
  // Mehrdeutige IBAN: keine Aufteilung und kein gemerkter Betrag, auch nicht für die eigene Überweisung, die zurückkam
  const two = ctx({ tenancies: [tenancy(), tenancy({ id: 't2' })] })
  assert.deepEqual(why({ reversal: true, counterpartyIban: TENANT }, 160000, two), { reason: 'ambiguous', tenancyIds: ['t1', 't2'] })
  assert.deepEqual(suggestWithSettlement(tx('2025-06-04', 160000), two).suggestion?.parts?.length, 2)
  assert.deepEqual(why({ ...WORD, counterpartyIban: TENANT }, -80000, two), { reason: 'ambiguous', tenancyIds: ['t1', 't2'], returned: true })
})

test('#1512: Grenzen: 396 Tage, Entgelt genau 20 €, Rest bis 20 €', () => {
  const back = (date: string, cents: number, over: Partial<MatchContext> = {}) => outcome(tx(date, cents, { reversal: true, purpose: 'x' }), ctx({ payments: [june], ...over }))
  assert.deepEqual([back('2026-07-03', -80000), back('2026-07-04', -80000)], [['rent', 'yellow', undefined], RETURNED])
  assert.deepEqual([back('2025-06-04', -82000), back('2025-06-04', -82001)], [['rent', 'yellow', [-80000]], RETURNED])
  // Der Rest nach dem Buchen, nicht bei einer Kaution und nicht über 20 €; eine Miete über denselben kleinen Betrag ändert nichts
  const rest = (cents: number, rent = true) => outcome(tx('2025-06-04', cents, { ...WORD, id: 'x' }), ctx({ payments: [june, payment('klein', '2025-06-03', 2000)],
    bookedHistory: [{ id: 'x', bookingDate: '2025-06-04', counterpartyIban: TENANT, amountCents: -82000, setAside: false, links: [{ tenancyId: 't1', rent, cents: -80000 }] }] }))
  assert.deepEqual(rest(-2000), { ...RETURNED, rest: true })
  assert.deepEqual(rest(-2001), ['rent', 'yellow', [-2000]])
  assert.deepEqual(rest(-2000, false), ['rent', 'yellow', undefined])
})

test('#1512: eine ohne Entgelt erfasste Rückgabe wird verknüpft, zwei passende nicht', () => {
  const hand = (id: string) => payment(id, '2025-06-05', -80000)
  assert.deepEqual(outcome(tx('2025-06-04', -80350, WORD), ctx({ payments: [june, hand('h')] })), ['existingPayment', 'yellow', [-80000]])
  assert.notDeepEqual(outcome(tx('2025-06-04', -80350, WORD), ctx({ payments: [june, hand('h'), hand('i')] })), ['existingPayment', 'yellow', [-80000]])
})

test('#1512: Ein Ausgang mit „Kaution“ bleibt ohne Kennzeichen der Bank die Rückzahlung der Kaution, auch in Miethöhe', () => {
  const c = ctx({ ...LIKE_RENT, payments: [june] })
  assert.deepEqual(outcome(tx('2025-06-04', -80000, { purpose: 'Rücküberweisung Kaution' }), c), ['deposit', 'yellow', undefined])
  assert.deepEqual(outcome(tx('2025-06-04', -80000, { purpose: 'Kaution', reversal: true }), c), RETURNED)
})

test('#1512: Betrag wie Kaution nach dem Auszug, Forderung oder Guthaben: das Wort allein führt nur zur Rückfrage, die Bank entscheidet', () => {
  const back = tx('2025-07-10', -80000, { purpose: 'Rücklastschrift' })
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-02', kind: 'received', amountCents: 80000 }
  const cases: Record<string, MatchContext> = {
    kaution: ctx({ tenancies: [tenancy({ depositCents: 80000, end: '2025-06-30' })], depositEntries: [received], linkedDepositEntryIds: new Set(['d']), payments: [june] }),
    forderung: withClaims([{ designation: 'forderung:1', label: 'Schlüssel', openCents: -80000 }], { payments: [june] }),
    guthaben: { ...settled([{ dueCents: -80000, openCents: -80000 }], null), payments: [june] },
  }
  for (const [name, c] of Object.entries(cases)) {
    const day = name === 'guthaben' ? '2026-07-10' : back.bookingDate
    const at = { ...c, payments: [{ ...june, date: name === 'guthaben' ? '2026-07-02' : june.date }] }
    assert.deepEqual(outcome({ ...back, bookingDate: day }, at), RETURNED, name)
    assert.deepEqual(outcome({ ...back, bookingDate: day, reversal: true }, at), ['rent', 'yellow', undefined], name)
  }
})

test('#1512: Miete in einem anderen Programm: eine hier erfasste Miete geht auch mit Entgelt zurück', () => {
  const elsewhere = (payments: Payment[]) => ctx({ payments, rentElsewhere: () => true })
  assert.deepEqual(outcome(tx('2025-06-04', -80350, WORD), elsewhere([june])), ['rent', 'yellow', [-80000]])
  assert.deepEqual(outcome(tx('2025-06-04', -80350, WORD), elsewhere([])), { reason: 'rentElsewhere', tenancyIds: ['t1'] })
})

test('#1512: Die Antwort „Mieteingang“ endet nie als Kaution', () => {
  const answered = (over: Partial<BankTransaction>) => tx('2025-01-02', 80000, { counterpartyIban: PAYER, answerTenancyId: 't1', answerAs: 'rent', ...over })
  for (const t of [answered({ purpose: 'Kaution' }), answered({ amountCents: 240000 }), answered({ amountCents: 26667 })]) {
    for (const depositCents of [80000, 240000]) assert.deepEqual(outcome(t, ctx({ tenancies: [tenancy({ depositCents: depositCents === 80000 && t.amountCents === 26667 ? 80001 : depositCents })] })), ['rent', 'yellow', undefined])
  }
})

test('#1512: Wörter der Rückgabe: Umlaut in zwei Zeichen, Bindestrich und Abkürzung; ein Druckauftrag nicht', () => {
  for (const text of ['Ru\u0308cklastschrift', 'Rück-Lastschrift', 'Rück Lastschrift', 'Lastschr.-Rückg.', 'Lastschriftrückgabe', 'SEPA-Lastschriftrueckbuchung']) {
    assert.deepEqual([namesReturn(text), isReturnBookingText(text)], [true, true], text)
  }
  for (const text of ['Druckueberweisung', 'Druckbelastung', 'Lastschrift', 'Rücksendung']) assert.deepEqual([namesReturn(text), isReturnBookingText(text)], [false, false], text)
})

// ---------- Satz zur Antwort beim Einlesen (#1524) ----------
test('#1524: „IBAN bekannt“ steht nur da, wenn die IBAN zum gewählten Mietverhältnis gehört', () => {
  const reason = (counterpartyIban: string | null, over: Partial<MatchContext> = {}, cents = 80000) =>
    suggestWithSettlement(tx('2025-06-02', cents, { counterpartyIban, answerTenancyId: 't1', answerAs: 'rent' }), ctx(over)).suggestion?.reason
  const unknown = 'Aus der Rückfrage beim Einlesen. Betrag wie Monatsmiete. Bitte prüfen Sie.'
  assert.equal(reason(null), unknown)
  assert.equal(reason(PAYER), unknown)
  // Die IBAN steht nur bei anderen, dort mehrdeutig
  assert.equal(reason(PAYER, { tenancies: [tenancy(), tenancy({ id: 't2', iban: PAYER }), tenancy({ id: 't3', iban: PAYER })] }), unknown)
  // Mehrdeutig, auch beim gewählten; ebenso als gemerkter Zahler
  const known = 'Aus der Rückfrage beim Einlesen. IBAN bekannt, Betrag wie Monatsmiete. Bitte prüfen Sie.'
  assert.equal(reason(TENANT, { tenancies: [tenancy(), tenancy({ id: 't2' })] }), known)
  // Ein getrennt überwiesener Teil
  assert.equal(reason(null, { monthlySollCents: () => 85950, monthlyParkingCents: () => 5950 }, 5950), 'Aus der Rückfrage beim Einlesen. Betrag wie Stellplatzmiete. Bitte prüfen Sie.')
})

test('#1524: Jeder andere Grund bleibt wörtlich, Ziel und Ampel ändern sich nicht', () => {
  const answered = (over: Partial<BankTransaction>, c: Partial<MatchContext> = {}) =>
    suggestWithSettlement(tx('2025-06-02', 80000, { counterpartyIban: null, answerTenancyId: 't1', answerAs: 'rent', ...over }), ctx(c)).suggestion
  assert.match(answered({ amountCents: 70000 })?.reason ?? '', /^Aus der Rückfrage beim Einlesen\. Betrag weicht vom Soll ab \(800,00\s€\)$/)
  const two = [payment('p', '2025-06-01', 80000), payment('q', '2025-06-03', 80000)]
  assert.equal(answered({}, { payments: two })?.reason, 'Aus der Rückfrage beim Einlesen. Zwei erfasste Zahlungen passen. Bitte wählen Sie.')
  assert.equal(answered({}, { payments: two.slice(0, 1) })?.reason, 'Aus der Rückfrage beim Einlesen. Zahlung vom 01.06.2025 schon erfasst. Bitte prüfen Sie.')
  assert.equal(answered({ answerAs: 'deposit' })?.reason, 'Beim Einlesen als Kaution beantwortet')
  assert.deepEqual([answered({})?.target, answered({})?.light], [RENT_TARGET, 'yellow'])
  assert.equal(suggest(tx('2025-06-02', 80000), ctx())?.reason, 'IBAN bekannt, Betrag wie Monatsmiete')
})

test('#1512: eine zurückgekommene Auszahlung, die schon von Hand erfasst ist, wird gelb verknüpft, nie neu gebucht', () => {
  const back = tx('2025-06-04', 12000, { reversal: true, purpose: 'Rueckueberweisung' })
  const hand = (over: Partial<Payment> = {}): Payment => ({ ...payment('h', '2025-06-05', 12000), kind: 'settlement', ...over })
  const linked = ['existingPayment', 'yellow', undefined]
  const at = (payments: Payment[], over: Partial<MatchContext> = {}) => outcome(back, ctx({ payments, ...over }))
  assert.deepEqual([at([hand()]), at([hand({ kind: 'tenantClaim' })]), at([hand({ date: '2025-06-19' })])], [linked, linked, linked])
  assert.match(suggest(back, ctx({ payments: [hand()] }))?.reason ?? '', /^Zahlung vom 05\.06\.2025 über denselben Betrag schon erfasst\. .*Bitte prüfen Sie/)
  // Eine erfasste Miete liegt näher: verknüpft wird trotzdem die Auszahlung
  assert.equal((suggest(back, ctx({ payments: [hand({ id: 'm', kind: 'rent', date: '2025-06-04' }), hand()] }))?.target as { paymentId?: string }).paymentId, 'h')
  for (const [name, p] of Object.entries({ betrag: hand({ amountCents: 12001 }), richtung: hand({ amountCents: -12000 }), fern: hand({ date: '2025-06-20' }), anderer: hand({ tenancyId: 't2' }) })) assert.deepEqual(at([p]), RETURNED, name)
  assert.deepEqual(at([hand()], { linkedPaymentIds: new Set(['h']) }), RETURNED)
  assert.deepEqual(at([hand(), hand({ id: 'i', date: '2025-06-03' })]), RETURNED, 'zwei gleich nahe')
  // Ein Guthaben gilt weiter als ausgezahlt, bis die Zahlung ihrer Abrechnung zugeordnet ist
  const hinted = (over: Partial<Payment>) => /Für Abrechnung/.test(suggest(back, ctx({ payments: [hand(over)] }))?.reason ?? '')
  assert.deepEqual([hinted({}), hinted({ designatedSettlement: 'objekt:h|2024-01' }), hinted({ kind: 'tenantClaim' })], [true, false, false])
  // Die zurückgekommene Rückzahlung der Kaution, als Eingang der Kaution erfasst
  const entry: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-06-05', kind: 'received', amountCents: 12000 }
  assert.deepEqual(at([], { depositEntries: [entry] }), ['existingDeposit', 'yellow', undefined])
  assert.doesNotMatch(suggest(back, ctx({ depositEntries: [entry] }))?.reason ?? '', /Für Abrechnung/)
  assert.deepEqual(at([], { depositEntries: [{ ...entry, kind: 'refunded' }] }), RETURNED)
  assert.deepEqual(at([hand()], { depositEntries: [entry] }), RETURNED, 'Zahlung und Kaution gleich nah')
  assert.deepEqual(at([hand()], { depositEntries: [{ ...entry, date: '2025-06-04' }] }), ['existingDeposit', 'yellow', undefined], 'die nähere')
  assert.deepEqual(at([hand({ id: 'm', kind: 'rent' })]), { ...RETURNED, recordedRentOn: '2025-06-05' })
})

test('#1512: Nennt nur der Zweck eines Eingangs die Rückgabe, ist er höchstens gelb, mit Hinweis; eine echte Miete behält ihren Vorschlag', () => {
  const paid = ctx({ payments: [june], linkedPaymentIds: new Set(['juni']) })
  for (const purpose of ['RETURN Guthaben Abrechnung', 'Rückzahlung', 'Rueckzahlung Guthaben', 'RÜCKGABE', 'Rückgabe Schlüssel, Miete', 'Retoure', 'Storno Dauerauftrag, Miete neu', 'Rücklastschrift erledigt, Miete', 'Rückerstattung', 'Rückläufer Überweisung', 'Betrag zurück', 'zurückgezahlt', 'Zurueck an Absender']) {
    const s = suggest(tx('2025-06-10', 80000, { purpose }), paid)
    assert.deepEqual([s?.target, s?.light], [RENT_TARGET, 'yellow'], purpose)
    assert.match(s?.reason ?? '', /Der Verwendungszweck nennt eine Rückgabe\. Kam eine eigene Überweisung an den Mieter zurück, ist es keine Miete.*Kam ein Guthaben zurück, .*unter „Für Abrechnung“/)
  }
  // Auch eine erfasste Zahlung wird nur gelb verknüpft
  assert.deepEqual(outcome(tx('2025-06-04', 80000, { purpose: 'RETURN Guthaben Abrechnung' }), ctx({ payments: [june] })), ['existingPayment', 'yellow', undefined])
  // Beim Ausgang schreibt der Vermieter das Wort selbst: Eine erfasste Zahlung bleibt grün
  assert.deepEqual(outcome(tx('2025-06-10', -12000, { purpose: 'Rückzahlung Guthaben' }), ctx({ payments: [{ ...payment('g', '2025-06-10', -12000), kind: 'settlement' }] })), ['existingPayment', 'green', undefined])
  for (const purpose of ['Miete', 'Druckgabe', 'Rücklage', 'Miete, Schlüssel zurückgegeben']) assert.equal(suggest(tx('2025-06-10', 80000, { purpose }), paid)?.light, 'green', purpose)
})

// ---------- Nachprüfung zu #1512 und #1517: Grenzen der Regeln 9 und 10 ----------
test('#1517: Miete und Kaution zusammen nur, wenn beides genannt, beides offen und nichts Näheres erfasst ist', () => {
  const both = { purpose: 'Miete und Kaution' }
  const parts = (cents: number, purpose: string, over: Partial<MatchContext> = {}) => suggest(tx('2025-01-02', cents, { purpose }), ctx({ ...LIKE_RENT, ...over }))?.parts
  assert.equal(parts(160000, both.purpose)?.length, 2)
  assert.equal(parts(160000, 'Kaution'), undefined, 'die Miete ist nicht genannt')
  assert.equal(parts(160000, both.purpose, { payments: [payment('p', '2025-01-12', 160000)] }), undefined, 'schon erfasst')
  // Eine genannte Forderung in derselben Höhe geht vor
  const claim = suggest(tx('2025-01-02', 160000, { purpose: 'Sonstiges: Miete November 2026 vom 03.11.2026, Kaution' }), withClaims([CLAIM_RENT], LIKE_RENT))
  assert.deepEqual(claim?.parts?.map((p) => p.target), [RENT, onClaim('forderung:m')])
  // Schlägt ein anderer Umsatz die Kaution schon vor, bleibt kein Teil über 0 €
  assert.deepEqual(outcome(tx('2025-01-02', 80000, both), ctx({ ...LIKE_RENT, proposedDepositCents: () => 80000 })), ['rent', 'yellow', undefined])
  // Ein Teilbetrag, der beides nennt, ist in den ersten Monaten die Kaution
  assert.deepEqual(outcome(tx('2025-01-02', 40000, both), ctx(LIKE_RENT)), ['deposit', 'yellow', undefined])
  const received: DepositEntry = { id: 'd', tenancyId: 't1', date: '2025-01-02', kind: 'received', amountCents: 80000 }
  assert.deepEqual(outcome(tx('2025-06-02', 80000, { purpose: 'Kaution' }), ctx({ ...LIKE_RENT, depositEntries: [received], linkedDepositEntryIds: new Set(['d']) })), ['rent', 'green', undefined], 'ganz eingegangen')
  // Die Antwort „Mieteingang“ verknüpft auch keine erfasste Kaution
  assert.deepEqual(outcome(tx('2025-01-02', 80000, { counterpartyIban: PAYER, answerTenancyId: 't1', answerAs: 'rent' }), ctx({ ...LIKE_RENT, depositEntries: [received] })), ['rent', 'yellow', undefined])
})

test('#1512: Der Hinweis auf eine erfasste Rückgabe gilt nur einer Miete, die nicht verknüpft ist, bis 56 Tage', () => {
  const hinted = (over: Partial<Payment> = {}, linked: string[] = []) => /schon eine Rückgabe/.test(suggest(tx('2025-06-04', -80000, WORD), ctx({ payments: [june, { ...payment('hand', '2025-06-25', -80000), ...over }], linkedPaymentIds: new Set(linked) }))?.reason ?? '')
  assert.deepEqual([hinted(), hinted({ kind: 'settlement' }), hinted({}, ['hand']), hinted({ date: '2025-07-30' }), hinted({ date: '2025-07-31' })], [true, false, false, true, false])
})

test('#1512: Eine Zahlung ohne Monat zählt für den Folgemonat, wenn sie höchstens zehn Tage davor einging', () => {
  const back = (paid: string) => outcome(tx('2025-06-04', -80000, WORD), ctx({ payments: [payment('p', paid, 80000)] }))
  assert.deepEqual([back('2025-05-22'), back('2025-05-21')], [['rent', 'yellow', undefined], RETURNED])
})
