// Mietkonto mit Umsatzsteuer (#316, Plan S1-5.1, Spezifikation 5.4): Das Soll eines Mieters mit Umsatzsteuer ist brutto
// samt der Steuer darauf, die Tilgung bleibt brutto wie heute (rentAllocation.ts), und das Mietkonto nennt je Monat
// „davon USt“ (`sollVatCents`) und die Steuer im Gezahlten (`paidVatCents`, `vatInPaid` kumulativ). Fall C der
// Spezifikation: Laden 1.500,00 + 285,00 und 200,00 + 38,00, Soll 2.023,00 € je Monat.
//
// I6 (Spezifikation 6.2): Σ Steuer im Gezahlten eines voll bezahlten Monats = Steuer des Monats-Solls, über drei Jahre
// mit Teilzahlungen und Rücknahmen (Zufallsbestand mit festem Startwert, Review Focus 4).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computePrepaymentCents, rentLedger } from '../src/calc.ts'
import { snapshotOf, type Snapshot, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { monthSoll } from '../../shared/monthRate.ts'
import { planMarkPaid } from '../src/markPaid.ts'
import { suggest, type MatchContext } from '../src/bank/match.ts'
import type { BankTransaction } from '../src/bank/model.ts'
import type { RentLedgerRow, TenancyVatStep } from '../../shared/types.ts'
import { addMonths, randomRentStock } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { vatMonthsFor } from '../testing/vatCases.ts'

const TENANT_IBAN = 'DE02120300000000202051'
const opted = (from: string, over: Partial<TenancyVatStep> = {}): TenancyVatStep =>
  ({ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null, ...over })

// Der Laden aus Fall C: 1.500,00 Kaltmiete und 200,00 Vorauszahlung, jeweils zuzüglich Umsatzsteuer.
const laden = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => {
  const vat = over.vat ?? [opted('2026-01')]
  return {
    id: 't-laden', unitId: 'laden', tenantName: 'Bäckerei Korn', persons: 0, personHistory: [], start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 150000 }],
    ...over, vat, vatMonths: vatMonthsFor(vat, '2026-01', '2027-12'),
  }
}
let seq = 0
const pay = (date: string, amountCents: number, over: Partial<SnapshotPayment> = {}): SnapshotPayment =>
  ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId: 't-laden', date, amountCents, kind: 'rent', ...over })
const snapshot = (tenancy: SnapshotTenancy, payments: SnapshotPayment[], year = 2026): Snapshot => {
  const source: SnapshotSource = {
    units: [{ id: tenancy.unitId, name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }],
    tenancies: [tenancy], costItems: [], meters: [], readings: [], payments, closedSettlements: [],
  }
  return { ...snapshotOf(source, year), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } }
}
const rowOf = (s: Snapshot, options: Parameters<typeof rentLedger>[1] = {}): RentLedgerRow =>
  rentLedger(s, options).rows[0] ?? assert.fail('Zeile des Mietkontos fehlt')

test('Mietkonto Laden: Soll 2.023,00, davon 323,00 USt', () => {
  const row = rowOf(snapshot(laden(), []))
  const march = row.months[2] ?? assert.fail('März fehlt')
  assert.equal(march.sollCents, 202300)
  assert.equal(march.baseRentCents, 178500)
  assert.equal(march.prepaymentCents, 23800)
  assert.equal(march.sollVatCents, 32300)
  assert.equal(row.sollYearCents, 12 * 202300)
  assert.equal(row.sollVatCents, 12 * 32300)
})

test('Mietkonto: ohne Staffel der Umsatzsteuer keine Felder der Steuer', () => {
  const plain: SnapshotTenancy = { ...laden(), vat: [], vatMonths: undefined }
  const row = rowOf(snapshot(plain, []))
  assert.equal(row.months[0]?.sollCents, 170000)
  assert.equal('sollVatCents' in (row.months[0] ?? {}), false)
  assert.equal('sollVatCents' in row, false)
  assert.equal('paidVatCents' in row, false)
})

test('Mietkonto: Teilzahlungen 1.700,00 und 323,00 tilgen brutto, die Steuer im Gezahlten ist kumulativ', () => {
  const row = rowOf(snapshot(laden(), [pay('2026-03-03', 170000, { designatedMonth: '2026-03' }), pay('2026-03-20', 32300, { designatedMonth: '2026-03' })]))
  const march = row.months[2] ?? assert.fail('März fehlt')
  assert.equal(march.status, 'paid')
  assert.equal(march.paidCents, 202300)
  assert.equal(march.paidVatCents, 32300)
  assert.equal(row.paidVatCents, 32300)
})

test('Abrechnung und Mietkonto zeigen dieselbe Vorauszahlung (Laden mit Umsatzsteuer)', () => {
  const s = snapshot(laden(), [])
  assert.equal(computePrepaymentCents(laden(), calendarYearPeriod(2026)).cents, 285600)
  assert.equal(rowOf(s).prepaymentYearCents, 285600)
})

test('Monate als bezahlt plant brutto: Betrag 2.023,00', () => {
  const p = planMarkPaid(snapshot(laden(), []), { asOf: '2026-04-20' }, { tenancyIds: ['t-laden'], through: '2026-02' })
  assert.deepEqual(p.payments.map((x) => [x.month, x.amountCents]), [['2026-01', 202300], ['2026-02', 202300]])
})

test('Rückstand brutto: zwei offene Monate sind 4.046,00', () => {
  const row = rowOf(snapshot(laden(), [pay('2026-01-02', 202300)]), { asOf: '2026-03-31' })
  assert.equal(row.arrearsCents, 2 * 202300)
})

test('Kontoauszug: 2.023,00 ist grün wie heute (Soll brutto)', () => {
  const row = rowOf(snapshot(laden(), []))
  const ctx: MatchContext = {
    tenancies: [{ id: 't-laden', iban: TENANT_IBAN, start: '2026-01-01', end: null }], payers: [], payments: [],
    linkedPaymentIds: new Set(), depositEntries: [], linkedDepositEntryIds: new Set(),
    monthlySollCents: (_id, month) => row.months[Number(month.slice(5, 7)) - 1]?.sollCents ?? null,
  }
  const tx: BankTransaction = {
    id: 'x', accountId: 'a', importId: 'i', bookingDate: '2026-03-03', valueDate: '2026-03-03', amountCents: 202300, counterpartyName: 'Bäckerei Korn',
    counterpartyIban: TENANT_IBAN, ultimatePartyName: null, purpose: 'Miete', bankReference: null, endToEndId: null, reversal: false,
    fingerprint: 'f', batchReference: null, batchPart: null, batchParts: null, batchTotalCents: null, setAside: null, answerTenancyId: null, answerAs: null,
  }
  assert.equal(suggest(tx, ctx)?.light, 'green')
})

test('Option ab Juli, Zuschlag nicht vereinbart: Juni ohne Steuer, Juli mit Steuer darin, Soll gleich', () => {
  const t = laden({ vat: [opted('2026-07', { onTop: 'no', amountsBasis: 'gross' })] })
  const row = rowOf(snapshot(t, []))
  assert.equal(row.months[5]?.sollCents, 170000)
  assert.equal(row.months[5]?.sollVatCents, 0)
  assert.equal(row.months[6]?.sollCents, 170000)
  // 150000 × 19/119 = 23949,58 → 23950; 20000 × 19/119 = 3193,28 → 3193.
  assert.equal(row.months[6]?.sollVatCents, 23950 + 3193)
})

test('Monate nach dem Ende der aufgelösten Liste behalten die letzte Behandlung', () => {
  // Die Liste reicht bis 2027-12; eine Zahlung für 2028 tilgt ein Soll mit Steuer.
  const s = snapshot(laden(), [], 2028)
  assert.equal(rowOf(s).months[0]?.sollCents, 202300)
  assert.equal(monthSoll(laden(), '2025-12').baseRent, 0, 'vor Beginn kein Soll')
})

// I6 über drei Jahre (2025 bis 2027), Option ab einem zufälligen Monat, zuzüglich oder enthalten.
const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 120)
test('I6: ein voll bezahlter Monat trägt genau die Steuer seines Solls, Teilzahlungen und Rücknahmen eingeschlossen', () => {
  let checked = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const rnd = makeRng(seed)
    const stock = randomRentStock(rnd)
    const start = stock.tenancy.start.slice(0, 7)
    const from = addMonths(start, Math.floor(rnd() * 18))
    const vat = [opted(from, rnd() < 0.7 ? {} : { onTop: 'no', amountsBasis: 'gross' })]
    const last = addMonths(start, 60)
    const tenancy: SnapshotTenancy = { ...stock.tenancy, id: 't-laden', vat, vatMonths: vatMonthsFor(vat, from, last) }
    const payments = stock.payments.map((p) => ({ ...p, tenancyId: 't-laden' }))
    for (const year of [Number(start.slice(0, 4)), Number(start.slice(0, 4)) + 1, Number(start.slice(0, 4)) + 2]) {
      const row = rentLedger(snapshot(tenancy, payments, year)).rows[0]
      if (!row) continue
      for (const m of row.months) {
        assert.equal(typeof m.sollVatCents, 'number', `Startwert ${seed}: davon USt fehlt`)
        if (m.status !== 'paid' || m.paidCents !== m.sollCents || m.sollCents <= 0) continue
        assert.equal(m.paidVatCents, m.sollVatCents, `Startwert ${seed}, ${year}-${m.month}: Steuer im Gezahlten ≠ Steuer des Solls`)
        checked++
      }
    }
  }
  assert.ok(checked > 200, `zu wenige voll bezahlte Monate geprüft (${checked})`)
})
