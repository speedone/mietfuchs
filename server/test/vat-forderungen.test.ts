// Steuer je Zahlung auf einen offenen Posten mit Umsatzsteuer (#316, Integrationsdurchsicht Geld S1-10, M3): Zahlungen
// nach Datum, Steuer mit Vorzeichen kumuliert und auf das Ergebnis begrenzt (`paymentVat` in settlementClaims.ts). Was
// über das Ergebnis hinaus gezahlt und zurückgezahlt wird, trägt keine Steuer; nach dem Wiederöffnen gilt das jeweils
// aktuelle Ergebnis, `openVatCents` = Steuer des Ergebnisses minus Steuer bis heute.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Payment } from '../../shared/types.ts'
import { paymentVat, settlementLedgerOf, settlementVatInYear, type ClosedBalance } from '../src/settlementClaims.ts'

const KEY = 'objekt:p|2026-01'
const balance = (dueCents: number, dueVatCents: number, over: Partial<ClosedBalance> = {}): ClosedBalance =>
  ({ key: `${KEY}|t1`, tenancyId: 't1', label: 'Abrechnung 2026', periodTo: '2026-12-31', sentAt: null, closedOn: '2027-03-01', dueCents, dueVatCents, source: { kind: 'property', propertyId: 'p', period: '2026-01' }, ...over }) as ClosedBalance
const pay = (id: string, date: string, amountCents: number, designated = false): Payment =>
  ({ id, tenancyId: 't1', date, amountCents, kind: 'settlement', ...(designated ? { designatedSettlement: KEY } : {}) }) as Payment

function run(b: ClosedBalance, payments: Payment[]) {
  const { open } = settlementLedgerOf([b], payments)
  const o = open[0]
  if (!o || o.dueVatCents === undefined) return assert.fail('kein offener Posten mit Steuer')
  const vats = paymentVat(o.dueCents, o.dueVatCents, o.payments)
  const byDate = o.payments.map((p, i) => [p.date, p.cents, vats[i]] as const).sort((x, y) => (x[0] < y[0] ? -1 : 1))
  return { openCents: o.openCents, payments: byDate, openVatCents: o.dueVatCents - vats.reduce((a, v) => a + v, 0), y2027: settlementVatInYear(open, 2027).get('t1') ?? 0, y2028: settlementVatInYear(open, 2028).get('t1') ?? 0 }
}

test('M3 S3b: Nachzahlung 119,00 (19,00), 150,00 gezahlt, 31,00 zurück: die Erstattung trägt keine Steuer', () => {
  const r = run(balance(11900, 1900), [pay('a', '2027-12-20', 15000), pay('b', '2028-01-10', -3100, true)])
  assert.deepEqual(r.payments, [['2027-12-20', 15000, 1900], ['2028-01-10', -3100, 0]])
  assert.deepEqual([r.openCents, r.openVatCents, r.y2027, r.y2028], [0, 0, 1900, 0])
})

test('M3 S1: nach dem Wiederöffnen Guthaben 50,00 (−7,98), 119,00 gezahlt: Zahlung ohne Steuer, offen −169,00 mit −7,98', () => {
  const r = run(balance(-5000, -798), [pay('a', '2027-04-10', 11900, true)])
  assert.deepEqual(r.payments, [['2027-04-10', 11900, 0]])
  assert.deepEqual([r.openCents, r.openVatCents, r.y2027], [-16900, -798, 0])
  // Ausgezahlt 2028: die Auszahlung trägt die Steuer des Guthabens, im Jahr der Auszahlung
  const paid = run(balance(-5000, -798), [pay('a', '2027-04-10', 11900, true), pay('b', '2028-02-01', -16900, true)])
  assert.deepEqual(paid.payments, [['2027-04-10', 11900, 0], ['2028-02-01', -16900, -798]])
  assert.deepEqual([paid.openCents, paid.openVatCents, paid.y2027, paid.y2028], [0, 0, 0, -798])
})

test('M3 S2: spiegelbildlich, Guthaben 119,00 ausgezahlt, wiederöffnet Nachzahlung 50,00 (7,98)', () => {
  const r = run(balance(5000, 798), [pay('a', '2027-04-10', -11900, true)])
  assert.deepEqual(r.payments, [['2027-04-10', -11900, 0]])
  assert.deepEqual([r.openCents, r.openVatCents, r.y2027], [16900, 798, 0])
})

test('M3 S5: nachgezahlte Vorauszahlungen (Regel 3) tragen keine Steuer des Ergebnisses', () => {
  const r = run(balance(11900, 1900, { laterPrepaymentCents: 20000 }), [pay('a', '2027-04-10', 11900)])
  assert.deepEqual(r.payments, [['2027-04-10', 11900, 1900]])
  assert.deepEqual([r.openCents, r.openVatCents, r.y2027], [-20000, 0, 1900])
})

test('M3: Zahlungen zählen nach Datum, nicht nach Reihenfolge im Posten; Teilzahlungen ohne verlorenen Cent', () => {
  // Zugeordnete Zahlungen stehen im Posten vorn; die Steuer folgt trotzdem dem Datum
  const r = run(balance(11900, 1900), [pay('a', '2027-04-10', 15000), pay('b', '2027-05-10', -3100, true)])
  assert.deepEqual(r.payments, [['2027-04-10', 15000, 1900], ['2027-05-10', -3100, 0]])
  assert.deepEqual(paymentVat(10000, 1597, [{ date: '2027-02-01', cents: 3333 }, { date: '2027-01-01', cents: 3333 }, { date: '2027-03-01', cents: 3334 }]), [533, 532, 532])
})

test('M3 S6: netto und Steuer in verschiedener Richtung (Guthaben 7,50, Steuer +9,50)', () => {
  const half = run(balance(-750, 950), [pay('a', '2027-04-10', -375)])
  assert.deepEqual([half.payments, half.openVatCents], [[['2027-04-10', -375, 475]], 475])
})
