// Ob im Objekt Mieten erfasst sind (#1293): eine Regel für „Offene Posten“, „Mieteinnahmen“, Mietkonto und Schnittstelle.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepsRentOf, rentMissingIn, rentRecorded } from '../../shared/rentRecorded.ts'
import type { RentLedgerRow, RentMonth, RentMonthStatus } from '../../shared/types.ts'

const month = (status: RentMonthStatus, sollCents = 50000): RentMonth => ({ month: 1, baseRentCents: sollCents, prepaymentCents: 0, flatRateCents: 0, sollCents, paidCents: 0, status, openPrepaymentCents: 0, openRentCents: 0 })
const row = (months: RentMonth[], arrearsCents = 50000, paidYearCents = 0): Pick<RentLedgerRow, 'months' | 'arrearsCents' | 'paidYearCents'> => ({ months, arrearsCents, paidYearCents })
const ledger = (...rows: ReturnType<typeof row>[]) => ({ year: 2026, rows })
const paid = (date: string, more: { kind?: string; amountCents?: number; fromDeposit?: boolean } = {}) => ({ kind: 'rent', amountCents: 50000, date, ...more })

test('Fehlt die Miete des Jahres: nur frühere Jahre erfasst, und im Jahr ist etwas im Rückstand', () => {
  const open = ledger(row([month('open')]))
  assert.equal(rentMissingIn(open, [paid('2025-12-02')]), true)
  assert.equal(rentMissingIn(open, []), true)
  assert.equal(rentMissingIn(open, [paid('2025-12-02'), paid('2026-01-02')]), false, 'zahlt einer von mehreren nicht, ist es ein gewöhnlicher Rückstand')
  assert.equal(rentMissingIn(open, [paid('2027-01-02')]), false, 'später wieder erfasst')
  // Was keine erfasste Miete ist: Rücklastschrift, Zahlung aus einer Abrechnung, aus der Kaution verrechnet
  assert.equal(rentMissingIn(open, [paid('2026-01-02', { amountCents: -50000 }), paid('2026-01-02', { kind: 'settlement' }), paid('2026-01-02', { fromDeposit: true })]), true)
})

test('Fehlt die Miete des Jahres: kein Hinweis, solange nichts fällig ist', () => {
  const before = [paid('2025-12-02')]
  assert.equal(rentMissingIn(ledger(row([month('notDue')], 0)), before), false, 'Anfang Januar')
  assert.equal(rentMissingIn(ledger(row([month('notDue')], 50000)), before), false, 'der Rückstand stammt aus dem Vorjahr')
  assert.equal(rentMissingIn(ledger(row([month('paid')], 0)), before), false, 'der Januar ist im Dezember gezahlt')
  assert.equal(rentMissingIn(ledger(), []), false, 'ohne Mietverhältnis im Jahr')
  assert.equal(rentMissingIn(ledger(row([month('notRecorded')], 0)), before), false, 'in einem anderen Programm')
})

test('Je erfasst: jede positive Mietzahlung, sonst nichts', () => {
  assert.equal(rentRecorded([paid('2024-01-02')]), true)
  assert.equal(rentRecorded([paid('2024-01-02', { amountCents: -1 }), paid('2024-01-02', { kind: 'settlement' })]), false)
})

test('Ein Jahr ist hier geführt, wenn ein Monat geführt ist oder etwas einging', () => {
  assert.equal(keepsRentOf(row([month('notRecorded'), month('notDue')])), true)
  assert.equal(keepsRentOf(row([month('notRecorded'), month('paid', 0)])), false, 'ein Monat ohne Miete sagt nichts')
  assert.equal(keepsRentOf(row([month('notRecorded')], 0, 20000)), true)
  assert.equal(keepsRentOf(row([month('open', 0)])), true, 'ohne eingetragene Miete ist nichts eingegangen')
})
