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
import { earliestElsewhere } from '../src/rentElsewhere.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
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

test('Frühester Monat: nach dem letzten getilgten, nach dem Beginn des Kontos, mit der Zahlung, die ihn bestimmt', () => {
  const of = (payments: Payment[], tenancies?: Tenancy[]) => earliestElsewhere(stock(null, payments, tenancies), H, '2026-12-22')
  assert.deepEqual(of([]), { month: '2024-01' })
  assert.deepEqual(of(half), { month: '2026-07', because: { tenantName: 'A', paidOn: '2026-06-02', month: '2026-06' } })
  assert.equal(of([...half, pay('A', '2026-06-20', 200000)]).month, '2026-09', 'zwei Monate im Voraus')
  assert.equal(of([], []).month, '2026-12')
})

const SEEDS = Array.from({ length: Number(process.env.INV_TO ?? 25) }, (_, k) => k + 1)
test('Invariante: Setzen ändert keinen Monat davor und keine Einnahme der Steuer; ab dem Monat ist nichts offen; Salden schließen an', () => {
  let cases = 0
  for (const seed of SEEDS) {
    const source = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: seed % 2 === 0 })
    const cut = { ...source, payments: seed % 5 === 0 ? [] : source.payments.filter((p) => p.date < `${2024 + (seed % 4)}-0${1 + (seed % 9)}-01`) }
    const { month } = earliestElsewhere(cut, TAX_STOCK_PROPERTY, '2027-12-31')
    const on: TaxSource = { ...cut, properties: (cut.properties ?? []).map((p) => ({ ...p, rentElsewhereFrom: month })) }
    // Liegt der Monat hinter allem Gezeigten, ändert die Angabe keine Zahl (kein Zweig wirkt über sein Ende hinaus).
    const far: TaxSource = { ...cut, properties: (cut.properties ?? []).map((p) => ({ ...p, rentElsewhereFrom: '2099-01' })) }
    const closing = new Map<string, number>()
    for (const year of TAX_STOCK_YEARS) {
      const options = { asOf: `${year}-12-31` }
      const before = rentLedger(snapshotFor(cut, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options)
      const after = rentLedger(snapshotFor(on, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options)
      if (cut.payments.length > 0) assert.deepEqual(rentLedger(snapshotFor(far, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), options), before)
      const where = `Startwert ${seed}, ${year}, ab ${month}`
      for (const r of after.rows) {
        const b = before.rows.find((x) => x.tenancyId === r.tenancyId) ?? assert.fail(where)
        r.months.forEach((m, i) => {
          const key = `${year}-${String(m.month).padStart(2, '0')}`
          const was = b.months[i] ?? assert.fail(where)
          if (cut.payments.length > 0 && key < month) assert.deepEqual([m.status, m.paidCents], [was.status, was.paidCents], `${where}: ${r.tenancyId} ${key}`)
          else assert.ok(m.sollCents === 0 || m.status === 'notRecorded', `${where}: ${r.tenancyId} ${key} ${m.status}`)
        })
        assert.ok(r.arrearsCents <= b.arrearsCents, `${where}: Rückstand`)
        const last = closing.get(r.tenancyId)
        if (last !== undefined && cut.payments.length > 0) assert.equal(r.openingBalanceCents, last, `${where}: Anfangssaldo ${r.tenancyId}`)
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
