// #916: Ob das Objekt das Mietkonto führt (`ledgerInUse` in calc.ts), entscheiden nur Mietzahlungen über 0, dieselbe
// Regel wie der Beginn des Kontos (`recordingStart`, #914). Eine Rückzahlung an den Mieter zeigt nicht an, dass Mieten
// erfasst werden; sonst stünden bei einem Mieter mit Umsatzsteuer alle Vorauszahlungen des Jahres offen, und die
// Rechnung zöge sie nicht ab.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment } from '../src/snapshot.ts'
import { caseCOption, VAT_CASE_YEAR } from '../testing/vatCases.ts'

const settleWith = (payments: SnapshotPayment[]) => computeSettlement(snapshotOf({ ...caseCOption(), payments }, VAT_CASE_YEAR))
const shop = (s: ReturnType<typeof settleWith>) => s.statements.find((x) => x.tenancyId === 't-laden')?.charge ?? assert.fail('charge fehlt')
const codes = (s: ReturnType<typeof settleWith>) => s.notices.map((n) => n.code).filter((c) => c.startsWith('vat.prepayment-')).sort()

test('#916: allein eine Rückzahlung im Jahr, Mieten erst danach: Vorauszahlung gilt als vereinnahmt wie ohne Buchung', () => {
  const refund: SnapshotPayment = { id: 'r', tenancyId: 't-laden', date: `${VAT_CASE_YEAR}-12-20`, amountCents: -30000, kind: 'rent' }
  const later: SnapshotPayment[] = ['01', '02'].map((m) => ({ id: `n${m}`, tenancyId: 't-laden', date: `${VAT_CASE_YEAR + 1}-${m}-03`, amountCents: 23800, kind: 'rent' }))
  const without = settleWith(later)
  const s = settleWith([refund, ...later])
  const c = shop(s)
  const w = shop(without)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openGrossCents, c.prepayment.openVatCents],
    [w.prepayment.grossCents, w.prepayment.vatCents, w.prepayment.openGrossCents, w.prepayment.openVatCents])
  assert.equal(c.prepayment.openGrossCents, 0)
  assert.deepEqual(codes(s), ['vat.prepayment-assumed'])
})
