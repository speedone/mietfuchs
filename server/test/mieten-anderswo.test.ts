// Mieteinzug in einem anderen Programm (#1119, Entwurf docs/superpowers/specs/2026-12-22-mieten-anderswo-design.md): Ab
// dem Monat `rentElsewhereFrom` des Objekts führt Mietfuchs keine Mieten. Feste Fälle je Leser und Invarianten über
// zufällige Bestände: Vor diesem Monat bleibt jede Zahl, die Steuer ändert sich nicht, ab ihm ist nichts offen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseRentArrears, computeSettlement, rentLedger, rentStatement, taxReportFor, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { ledgerStatementsFor } from '../src/ledgerStatements.ts'
import { laterPrepayments } from '../src/laterPrepayments.ts'
import { taxOverview } from '../src/taxOverview.ts'
import { surplusYears, surplusYearsCsv } from '../src/surplusYears.ts'
import { incomeCsv } from '../src/taxReceipts.ts'
import { planMarkPaid } from '../src/markPaid.ts'
import { earliestElsewhere, elsewhereQuestion } from '../src/rentElsewhere.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import type { RentLedgerRow, TaxReport } from '../../shared/types.ts'

type Tenancy = TaxSource['tenancies'][number]
type Payment = TaxSource['payments'][number]
const H = 'h'
const tenancy = (id: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: `u${id}`, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 80000 }], ...over,
})
const pay = (tenancyId: string, date: string, amountCents = 100000, over: Partial<Payment> = {}): Payment => ({ id: `${tenancyId}${date}`, tenancyId, date, amountCents, kind: 'rent', ...over })
const months = (id: string, list: number[], year = 2026): Payment[] => list.map((m) => pay(id, `${year}-${String(m).padStart(2, '0')}-02`))
const stock = (from: string | null, payments: Payment[], tenancies = [tenancy('A'), tenancy('B')]): TaxSource => ({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, ...(from === null ? {} : { rentElsewhereFrom: from }) }],
  units: tenancies.map((t) => ({ id: t.unitId, propertyId: H, name: t.unitId, areaM2: 50, participates: true })), tenancies,
  costItems: [{ id: 'g', propertyId: H, period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 500000, key: 'area' }],
  meters: [], readings: [], payments, closedSettlements: [],
})
const at = (s: TaxSource, year = 2026) => snapshotFor(s, H, calendarYearPeriod(year))
const TODAY = { asOf: '2026-12-22' }
const rowOf = (s: TaxSource, id: string, year = 2026, options = TODAY): RentLedgerRow => rentLedger(at(s, year), options).rows.find((r) => r.tenancyId === id) ?? assert.fail('Zeile fehlt')
const settle = (s: TaxSource, year = 2026): ComputedSettlement => computeSettlement(at(s, year), { asOf: '2027-02-01' })
const statuses = (r: RentLedgerRow) => r.months.map((m) => m.status)
// A zahlt bis Juni alles, B im März nur 500 €
const half = [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 4, 5, 6]), pay('B', '2026-03-02', 50000)]

test('Ohne erfasste Mietzahlung ist mit der Angabe kein Monat offen, auch vor ihrem Monat und in früheren Jahren', () => {
  assert.equal(rentLedger(at(stock(null, [])), TODAY).totals.openCents, 2400000, 'ohne Angabe wie bisher')
  for (const year of [2024, 2025, 2026]) {
    const s = at(stock('2025-06', []), year)
    const ledger = rentLedger(s, TODAY)
    assert.equal(ledger.totals.openCents, 0)
    assert.ok(ledger.rows.every((r) => r.months.every((m) => m.status === 'notRecorded') && r.closingBalanceCents === 0))
    assert.deepEqual(rentStatement(s, 'A', TODAY)?.open, [])
    assert.deepEqual(baseRentArrears(s, 'A', TODAY), [])
  }
})

test('Mit erfassten Zahlungen: Rückstand davor bleibt, ab dem Monat ist nichts offen; das Soll dieser Monate steht eigens', () => {
  const s = stock('2026-07', half)
  assert.equal(rentLedger(at(s), TODAY).totals.openCents, 50000)
  const a = rowOf(s, 'A')
  assert.deepEqual(statuses(a), [...Array(6).fill('paid'), ...Array(6).fill('notRecorded')])
  assert.deepEqual(a.rentElsewhere, { from: '2026-07', sollCents: 600000 })
  assert.equal(a.sollYearCents, 1200000, 'die Steuer liest das ganze Soll')
  assert.equal(rentLedger(at(s, 2027), { asOf: '2027-06-01' }).totals.openCents, 50000)
  const later = stock('2026-07', [...half, pay('B', '2026-09-10', 50000)])
  assert.equal(rentLedger(at(later), TODAY).totals.openCents, 0, 'eine Nachzahlung tilgt den offenen Rest, nicht den Juli')
  assert.equal('rentElsewhere' in rowOf(stock(null, half), 'A'), false)
  assert.equal('rentElsewhere' in rowOf(stock('2026-07', half, [tenancy('A', { end: '2026-05-31' }), tenancy('B')]), 'A'), false, 'vorher ausgezogen')
})

test('Nur eine Buchung ab dem Monat: kein Monat geführt, kein „geführt ab“', () => {
  const r = rowOf(stock('2024-01', [pay('A', '2026-09-02', 30000)]), 'A')
  assert.ok(r.months.every((m) => m.status === 'notRecorded'))
  assert.equal(r.arrearsCents, 0)
  assert.equal(r.ledgerStart, undefined)
})

test('Hauswart: die Verrechnung tilgt keinen Monat ab der Angabe und keine ältere Schuld; die Steuer zählt sie weiter', () => {
  const fees = [tenancy('A', { caretakerFees: [{ from: '2024-01', monthlyCents: 10000 }] }), tenancy('B')]
  const paid = [...[1, 2, 3, 5, 6].map((m) => pay('A', `2026-0${m}-02`, 90000)), ...months('B', [1])]
  const off = stock(null, paid, fees)
  const on = stock('2026-07', paid, fees)
  const april = (s: TaxSource) => rowOf(s, 'A', 2026, { asOf: '2026-06-30' }).months[3]
  assert.deepEqual(april(on), april(off))
  assert.equal(rowOf(on, 'A').arrearsCents, 90000)
  const none = rentLedger(at(stock('2024-01', [], fees)), TODAY)
  assert.equal(none.rows[0]?.closingBalanceCents, 0)
  assert.equal(taxReportFor(on, H, 2026).income.received?.totalCents, taxReportFor(off, H, 2026).income.received?.totalCents)
})

test('Abrechnung: ganz ab dem Monat gelten die Vorauszahlungen als gezahlt, darüber hinweg nur die Monate danach', () => {
  const full = settle(stock('2026-01', [...months('A', [12], 2025), pay('B', '2026-02-01', 50000)]))
  assert.equal(full.prepaymentArrears, undefined)
  assert.ok(!full.notices.some((n) => n.code === 'prepayment.arrears'))
  // B zahlt im März nichts: 200 € Vorauszahlung offen, 1.000 € erfasst, 1.200 € ab Juli angenommen
  const s = settle(stock('2026-07', [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 4, 5, 6]).map((p) => ({ ...p, designatedMonth: p.date.slice(0, 7) }))]))
  assert.deepEqual(s.prepaymentArrears?.map(({ tenancyId, agreedCents, paidCents, openCents, assumedCents, assumedFrom }) => ({ tenancyId, agreedCents, paidCents, openCents, assumedCents, assumedFrom })),
    [{ tenancyId: 'B', agreedCents: 240000, paidCents: 220000, openCents: 20000, assumedCents: 120000, assumedFrom: '2026-07' }])
  const text = s.notices.find((n) => n.code === 'prepayment.arrears')?.text ?? assert.fail('Hinweis fehlt')
  assert.match(text, /erfasst sind 1\.000,00 €.*ab Juli 2026.*1\.200,00 €/s)
})

test('Nachgezahltes: Monate ab der Angabe erfinden dem Mieter kein Guthaben (Gegenprüfung M1)', () => {
  const named = months('B', [1, 2, 4, 5, 6]).map((p) => ({ ...p, designatedMonth: p.date.slice(0, 7) }))
  // Tatsächlich gezahlt 1.800 €: fünf Monate hier, vier dort
  const tenancies = [tenancy('B', { prepaymentOverrides: { [calendarPeriod(2026)]: 180000 } })]
  const base = stock('2026-07', named, tenancies)
  const frozen = computeSettlement(at(base), { asOf: '2027-02-01' })
  const closed = [{ period: calendarPeriod(2026), closedAt: '2027-02-01T10:00:00.000Z', sentAt: '2027-02-02', settlement: frozen }]
  const later = (payments: Payment[]): number[] => {
    const now = at({ ...base, payments }, 2027)
    return [...laterPrepayments(now, ledgerStatementsFor(now, closed, [], '2027-12-31', H), '2027-06-30').values()]
  }
  assert.deepEqual(later(named), [])
  assert.deepEqual(later([...named, pay('B', '2027-03-10', 100000, { designatedMonth: '2026-03' })]), [20000])
})

test('Monate als bezahlt erfassen: nie ein Monat ab der Angabe', () => {
  const plan = (from: string | null, payments: Payment[]) => planMarkPaid(at(stock(from, payments)), TODAY, { tenancyIds: ['A', 'B'], through: '2026-12' }).payments.map((p) => `${p.tenancyId}${p.month}`)
  assert.deepEqual(plan('2026-07', half), ['B2026-06'])
  assert.deepEqual(plan('2026-07', []), [])
  assert.ok(plan(null, half).includes('A2026-07'))
})

test('Steuer: der Hinweis hängt an den Monaten, nicht an fehlenden Zahlungen; Einnahmen bleiben, was erfasst ist', () => {
  const report = (from: string | null, year = 2026): TaxReport => taxReportFor(stock(from, half), H, year)
  assert.equal(report(null).rentElsewhere, undefined)
  assert.deepEqual(report('2026-07').rentElsewhere, { from: '2026-07', sollCents: 1200000 })
  assert.deepEqual(report('2026-07', 2027).rentElsewhere, { from: '2026-07', sollCents: 2400000 })
  assert.equal(report('2026-07', 2025).rentElsewhere, undefined)
  assert.equal(report('2026-07').income.received?.totalCents, report(null).income.received?.totalCents)
  // Ohne geführtes Mietkonto fehlen die Mieten jedes Jahres, auch vor dem gespeicherten Monat
  assert.deepEqual(taxReportFor(stock('2026-07', []), H, 2025).rentElsewhere, { from: null, sollCents: 2400000 })
})

test('Steuer: Gesamtsicht, Überschuss je Jahr und beide Dateien sagen, dass die Mieten fehlen; ohne Angabe nichts Neues', () => {
  const props = [{ id: H, name: 'Haus', kind: 'mfh' as const }]
  for (const [from, there] of [['2026-07', true], [null, false]] as const) {
    const s = stock(from, half)
    assert.equal(taxOverview(s, props, 2026).totals.rentElsewhereCents, there ? 1200000 : undefined)
    const csv = surplusYearsCsv(surplusYears(s, props, 2026, taxReportFor), { kind: 'all' })
    assert.equal(csv.includes('2026;Alle Objekte;') && csv.includes('Einnahmen unvollständig'), there)
    const income = incomeCsv(taxReportFor(s, H, 2026))
    assert.equal(income.includes('Nicht enthalten: Mieten in einem anderen Programm, vereinbart 12000,00 EUR'), there)
    const lines = income.trim().split('\r\n').map((l) => l.split(';').length)
    assert.equal(new Set(lines).size, 1, 'jede Zeile hat gleich viele Spalten')
  }
})

test('Überschuss je Jahr: Ein führendes Jahr nur mit Mieten eines anderen Programms fällt weg, solange ein späteres den Hinweis trägt', () => {
  const years = (s: TaxSource) => surplusYears(s, [{ id: H, name: 'Haus', kind: 'mfh' as const }], 2026, taxReportFor).properties[0]?.cells.map((c) => c.year)
  assert.deepEqual(years(stock('2026-07', [])), [2026])
  // Der einzige Hinweis bleibt
  assert.equal(years(stock('2026-07', [], [tenancy('A', { end: '2025-12-31' })]))?.[0], 2025)
})

test('Frühester Monat: nach dem letzten getilgten, nach dem Beginn des Kontos, mit der Zahlung, die ihn bestimmt', () => {
  const of = (payments: Payment[], tenancies?: Tenancy[]) => earliestElsewhere(stock(null, payments, tenancies), H, '2026-12-22')
  assert.deepEqual(of([]), { month: '2024-01' })
  assert.deepEqual(of(half), { month: '2026-07', because: { tenantName: 'A', paidOn: '2026-06-02', month: '2026-06', guessed: true } })
  assert.equal(of([...half, pay('A', '2026-06-20', 200000)]).month, '2026-07', 'zwei Monate im Voraus halten die übrigen nicht auf')
  assert.equal(of([], []).month, '2026-12')
})

const DAY = '2026-12-22'
const NAMED = (tenancyId: string, date: string, month: string, amountCents = 100000) => pay(tenancyId, date, amountCents, { designatedMonth: month })

test('Eine Zahlung für einen Monat des anderen Programms tilgt nur diesen, nie einen Rückstand davor (§ 366 Abs. 1 BGB)', () => {
  const before = [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 3, 4, 5]), pay('B', '2026-06-02', 50000)]
  const s = stock('2026-07', [...before, NAMED('B', '2026-08-03', '2026-08')])
  const b = rowOf(s, 'B')
  assert.equal(b.arrearsCents, 50000)
  assert.deepEqual([b.months[5]?.status, b.months[7]?.status, b.months[7]?.paidCents, b.months[8]?.status], ['partial', 'paid', 100000, 'notRecorded'])
  assert.equal(b.closingBalanceCents, -50000, 'nichts vorausbezahlt')
  assert.equal(b.designatedOutside, undefined, 'der Monat liegt im Mietverhältnis')
  assert.deepEqual(b.rentElsewhere, { from: '2026-07', sollCents: 500000 }, 'der August fehlt der Steuer nicht')
  // Mehr als das Soll des Monats: ohne Forderung, nicht vorausbezahlt und nicht auf den Juni
  const more = rowOf(stock('2026-07', [...before, NAMED('B', '2026-08-03', '2026-08', 120000)]), 'B')
  assert.deepEqual([more.arrearsCents, more.closingBalanceCents, more.rentElsewhere?.unclaimedCents], [50000, -50000, 20000])
  // Ein Teil des Monats: nicht offen, der Rest bleibt „anderswo“
  const part = rowOf(stock('2026-07', [...before, NAMED('B', '2026-08-03', '2026-08', 30000)]), 'B')
  assert.deepEqual([part.months[7]?.status, part.months[7]?.paidCents, part.rentElsewhere?.sollCents, part.arrearsCents], ['notRecorded', 30000, 570000, 50000])
})

test('Eine Zahlung ohne Monat tilgt zuerst den Rückstand davor, dann den Monat ihres Datums; mehr bleibt ohne Forderung', () => {
  const before = [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 3, 4, 5]), pay('B', '2026-06-02', 50000)]
  const b = rowOf(stock('2026-07', [...before, pay('B', '2026-09-10', 180000)]), 'B')
  assert.deepEqual([b.arrearsCents, b.months[8]?.status, b.months[8]?.paidCents, b.months[9]?.paidCents], [0, 'paid', 100000, 0])
  assert.deepEqual([b.closingBalanceCents, b.rentElsewhere?.unclaimedCents], [0, 30000])
  const next = rowOf(stock('2026-07', [...before, pay('B', '2026-09-10', 180000)]), 'B', 2027, { asOf: '2027-06-01' })
  assert.deepEqual([next.openingBalanceCents, next.closingBalanceCents], [0, 0])
})

test('Nach dem Auszug ab dem Monat gezahlt: gilt für den letzten Monat des Mietverhältnisses, der Rest ist kein Guthaben', () => {
  const left = (payments: Payment[], end = '2026-09-30') => rowOf(stock('2026-07', payments, [tenancy('A'), tenancy('B', { end })]), 'B')
  const upToJune = [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 3, 4, 5, 6])]
  const late = left([...upToJune, pay('B', '2026-10-05')])
  assert.deepEqual([late.months[8]?.status, late.closingBalanceCents, late.arrearsCents, late.rentElsewhere?.unclaimedCents], ['paid', 0, 0, undefined])
  // Rückstand im Juni 900 €, danach 1.500 € und nochmals 1.000 €: getilgt, September bezahlt, mehr ohne Forderung
  const debt = left([...upToJune.filter((p) => p.id !== 'B2026-06-02'), pay('B', '2026-06-02', 10000), pay('B', '2026-10-10', 150000), pay('B', '2026-11-10')])
  assert.deepEqual([debt.arrearsCents, debt.months[8]?.status, debt.closingBalanceCents, debt.rentElsewhere?.unclaimedCents], [0, 'paid', 0, 60000])
  // Vor dem Monat ausgezogen: Das ganze Mietverhältnis ist hier geführt, zu viel Gezahltes bleibt Guthaben
  assert.equal(left([...upToJune, pay('B', '2026-10-05')], '2026-06-30').closingBalanceCents, 100000)
})

test('Vorauszahlungen eines Mieters verschieben den Monat für die übrigen nicht und bleiben in ihrem Monat', () => {
  const y2025 = [...months('A', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 2025), ...months('B', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], 2025)]
  for (const [paid, own] of [[NAMED('A', '2025-12-28', '2026-01'), 1], [pay('A', '2025-12-28', 1200000), 12]] as const) {
    const payments = [...y2025, paid]
    const { month } = earliestElsewhere(stock(null, payments), H, DAY)
    assert.equal(month, '2026-01')
    const s = stock(month, payments)
    assert.equal(rentLedger(at(s), TODAY).totals.openCents, 0)
    const a = rowOf(s, 'A')
    assert.equal(a.months.filter((m) => m.status === 'paid').length, own)
    assert.deepEqual([a.openingBalanceCents, a.closingBalanceCents, a.rentElsewhere?.sollCents], [own * 100000, 0, (12 - own) * 100000])
    assert.ok(rowOf(s, 'B').months.every((m) => m.status === 'notRecorded'))
    for (const year of [2025, 2026]) assert.deepEqual(taxReportFor(s, H, year).income.received, taxReportFor(stock(null, payments), H, year).income.received)
  }
  // 03.07. für Juni ergibt Juli
  assert.equal(earliestElsewhere(stock(null, [...months('A', [1, 2, 3, 4, 5]), NAMED('A', '2026-07-03', '2026-06')]), H, DAY).month, '2026-07')
})

test('Einzige Zahlung am 03.07. für Juni: Der Juni ist geführt und bezahlt, kein Guthaben', () => {
  const only = [NAMED('A', '2026-07-03', '2026-06')]
  const earliest = earliestElsewhere(stock(null, only), H, DAY)
  assert.equal(earliest.month, '2026-07')
  const a = rowOf(stock('2026-07', only), 'A')
  assert.deepEqual([a.months[5]?.status, a.closingBalanceCents, a.rentElsewhere?.from], ['paid', 0, '2026-07'])
})

// Der Bestand der Rückfrage trägt auch die Versanddaten der Abschlüsse.
type Asked = Parameters<typeof elsewhereQuestion>[0]
test('Rückfrage mit mehreren Mietern: je Mieter eine Zeile, bei einem bleibt es ein Satz', () => {
  const ask = (s: Asked) => elsewhereQuestion(s, H, DAY, earliestElsewhere(s, H, DAY)) ?? assert.fail('keine Rückfrage')
  const both = stock(null, [...months('A', [1, 2, 4]), ...months('B', [1, 2, 4])].map((p) => ({ ...p, designatedMonth: p.date.slice(0, 7) }))) as Asked
  assert.match(ask(both), /Offen bleiben:\n• A: 1\.000,00 € \(März 2026\)\n• B: 1\.000,00 € \(März 2026\)\nSind diese Mieten/)
  assert.match(ask(stock(null, half) as Asked), /Offen bleiben: B: 500,00 € \([^)]*\)\. Sind diese Mieten/)
})
const asked = (from: string | null, payments: Payment[]): Asked => stock(from, payments) as Asked

test('Rückfrage: je Mieter Betrag und Monate, die offen bleiben, mit dem Weg; Beträge wie im Mietkonto', () => {
  const s = asked(null, [...months('A', [1, 2, 3, 4, 5, 6]), NAMED('A', '2026-11-02', '2026-11'), ...months('B', [1, 2, 3, 4, 5, 6])])
  const text = elsewhereQuestion(s, H, DAY, earliestElsewhere(s, H, DAY)) ?? assert.fail('keine Rückfrage')
  assert.match(text, /nur bis November 2026/)
  assert.match(text, /• A: 4\.000,00 € \(Juli bis Oktober 2026\)\n• B: 5\.000,00 € \(Juli bis November 2026\)\n/)
  assert.match(text, /„Monate als bezahlt erfassen …“/)
  assert.doesNotMatch(text, /früheren Monat/, 'der Monat ist genannt')
  // Verspätete Junimiete ohne Monat tilgt einen Teil des Juli: Der Weg dazu steht dabei
  const late = asked(null, [...months('A', [1, 2, 3, 4, 5]), pay('A', '2026-07-03'), ...months('B', [1, 2, 3, 4, 5, 6])])
  assert.match(elsewhereQuestion(late, H, DAY, earliestElsewhere(late, H, DAY)) ?? '', /War die Zahlung vom 03\.07\.2026 für einen früheren Monat, tragen Sie ihn zuerst an der Zahlung ein/)
  // Abgeschlossene Abrechnung 2025: Die offene Vorauszahlung vom März (200 €) ist nicht mehr einzeln einforderbar
  const gap = [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => { const k = String(m).padStart(2, '0'); return NAMED('B', `2025-${k}-02`, `2025-${k}`) })
  const base = stock(null, gap, [tenancy('B')])
  const settlement = computeSettlement(snapshotFor(base, H, calendarYearPeriod(2025)), { asOf: '2026-02-01' })
  const closed = { ...base, closedSettlements: [{ propertyId: H, period: calendarPeriod(2025), closedAt: '2026-02-01T10:00:00.000Z', sentAt: '2026-02-02', settlement }] } as unknown as Asked
  assert.match(elsewhereQuestion(closed, H, DAY, earliestElsewhere(closed, H, DAY)) ?? '', /beträgt danach 800,00 €/)
})

const SEEDS = Array.from({ length: Number(process.env.INV_TO ?? 25) }, (_, k) => k + 1)
test('Invariante: Setzen ändert keinen Monat davor und keine Einnahme der Steuer; ab dem Monat ist nichts offen; Salden schließen an', () => {
  let cases = 0
  for (const seed of SEEDS) {
    const source = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: seed % 2 === 0 })
    const cut = { ...source, payments: seed % 5 === 0 ? [] : source.payments.filter((p) => p.date < `${2024 + (seed % 4)}-0${1 + (seed % 9)}-01`) }
    const recorded = cut.payments.some((p) => (p.kind ?? 'rent') === 'rent' && p.amountCents > 0)
    const { month } = earliestElsewhere(cut, TAX_STOCK_PROPERTY, '2027-12-31')
    const on: TaxSource = { ...cut, properties: (cut.properties ?? []).map((p) => ({ ...p, rentElsewhereFrom: month })) }
    // Liegt der Monat hinter allem Gezeigten, ändert die Angabe keine Zahl (kein Zweig wirkt über sein Ende hinaus).
    const far: TaxSource = { ...cut, properties: (cut.properties ?? []).map((p) => ({ ...p, rentElsewhereFrom: '2099-01' })) }
    const closing = new Map<string, number>()
    for (const year of TAX_STOCK_YEARS) {
      const options = { asOf: `${year}-12-31` }
      const before = rentLedger(snapshotFor(cut, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options)
      const after = rentLedger(snapshotFor(on, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options)
      if (recorded) assert.deepEqual(rentLedger(snapshotFor(far, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options), before)
      const where = `Startwert ${seed}, ${year}, ab ${month}`
      for (const r of after.rows) {
        const b = before.rows.find((x) => x.tenancyId === r.tenancyId) ?? assert.fail(where)
        r.months.forEach((m, i) => {
          const key = `${year}-${String(m.month).padStart(2, '0')}`
          const was = b.months[i] ?? assert.fail(where)
          if (recorded && key < month) assert.deepEqual([m.status, m.paidCents], [was.status, was.paidCents], `${where}: ${r.tenancyId} ${key}`)
          else {
            assert.ok(m.sollCents <= 0 || m.status === 'notRecorded' || m.status === 'paid', `${where}: ${r.tenancyId} ${key} ${m.status}`)
            assert.deepEqual([m.openPrepaymentCents, m.openRentCents], [0, 0], `${where}: ${r.tenancyId} ${key} offen`)
          }
        })
        // Offen bleibt genau, was vor dem Monat offen war.
        const openOf = (source: TaxSource) => rentStatement(snapshotFor(source, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), r.tenancyId, options)?.open ?? []
        assert.deepEqual(openOf(on), !recorded ? [] : openOf(cut).filter((o) => o.month < month), `${where}: offene Monate ${r.tenancyId}`)
        const last = closing.get(r.tenancyId)
        if (last !== undefined && recorded) assert.equal(r.openingBalanceCents, last, `${where}: Anfangssaldo ${r.tenancyId}`)
        closing.set(r.tenancyId, r.closingBalanceCents)
        cases++
      }
      const [x, y] = [taxReportFor(cut, TAX_STOCK_PROPERTY, year), taxReportFor(on, TAX_STOCK_PROPERTY, year)]
      // Mit einer Hauswart-Vergütung bleibt die Summe: Trifft sie einen im Voraus gezahlten Monat, rückt der Rest ohne die
      // Angabe Monat für Monat weiter und steht mit ihr als Guthaben ohne Forderung.
      if (seed % 2 === 0) assert.equal(y.income.received?.totalCents, x.income.received?.totalCents, `${where}: Einnahmen`)
      else assert.deepEqual(y.income.received, x.income.received, `${where}: Einnahmen`)
      assert.equal(y.surplusReceivedCents, x.surplusReceivedCents, `${where}: Überschuss`)
    }
  }
  assert.ok(cases > SEEDS.length)
})

test('Invariante: Zahlungen eines Mieters ab dem Monat ändern keinen anderen; mit genanntem Monat ab dort bleibt auch sein Rückstand', () => {
  let cases = 0
  for (const seed of SEEDS) {
    const source = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: seed % 2 === 0 })
    const cut = { ...source, payments: source.payments.filter((p) => p.date < `${2024 + (seed % 3)}-0${1 + (seed % 9)}-01`) }
    if (cut.payments.length === 0) continue
    const { month } = earliestElsewhere(cut, TAX_STOCK_PROPERTY, '2027-12-31')
    const on: TaxSource = { ...cut, properties: (cut.properties ?? []).map((p) => ({ ...p, rentElsewhereFrom: month })) }
    const rng = makeRng(seed + 1000)
    const payer = on.tenancies[Math.floor(rng() * on.tenancies.length)] ?? assert.fail('kein Mietverhältnis')
    // Auch weit nach dem Auszug ohne Monat gezahlt: nie mehr Guthaben als vorher
    if (payer.end === null || payer.end.slice(0, 7) >= month) {
      const after = { ...on, payments: [...on.payments, pay(payer.id, '2027-12-15', 1 + Math.floor(rng() * 900000))] }
      const closing = (s: TaxSource) => rentLedger(snapshotFor(s, TAX_STOCK_PROPERTY, calendarYearPeriod(2027)), { asOf: '2027-12-31' }).rows.find((r) => r.tenancyId === payer.id)?.closingBalanceCents
      const [b, a] = [closing(on), closing(after)]
      if (a !== undefined && b !== undefined) assert.ok(a <= Math.max(b, 0), `Startwert ${seed}, ab ${month}: Guthaben ${b} wird ${a}`)
    }
    for (const named of [true, false]) {
      const paid: TaxSource = { ...on, payments: [...on.payments, { ...pay(payer.id, `${month}-15`, 1 + Math.floor(rng() * 300000)), ...(named ? { designatedMonth: month } : {}) }] }
      for (const year of TAX_STOCK_YEARS) {
        const rows = (s: TaxSource) => rentLedger(snapshotFor(s, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), { asOf: `${year}-12-31` }).rows
        const before = rows(on)
        for (const r of rows(paid)) {
          const b = before.find((x) => x.tenancyId === r.tenancyId) ?? assert.fail('Zeile fehlt')
          const where = `Startwert ${seed}, ${year}, ab ${month}, ${r.tenancyId}`
          if (r.tenancyId !== payer.id) assert.deepEqual(r, b, where)
          else if (named && r.designatedOutside === undefined) assert.equal(r.arrearsCents, b.arrearsCents, where)
          else assert.ok(r.arrearsCents <= b.arrearsCents, where)
          cases++
        }
      }
    }
  }
  assert.ok(cases > SEEDS.length)
})
