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

// Durchsicht #916, Muss 1: Führt das Objekt das Mietkonto schon seit einem früheren Jahr, ist es auch in einem Jahr geführt,
// in dem nur eine Rückzahlung gebucht ist. Dann ist die Vorauszahlung nicht vereinnahmt, und die Rechnung darf sie nicht
// absetzen (§ 14 Abs. 5 Satz 2 UStG); vorher galt sie als gezahlt, während das Mietkonto denselben Rückstand nannte.
test('#916 Durchsicht: Mietkonto seit dem Vorjahr geführt, im Jahr nur eine Rückzahlung: Vorauszahlung offen', () => {
  const s = settleWith([
    { id: 'v', tenancyId: 't-laden', date: `${VAT_CASE_YEAR - 1}-12-03`, amountCents: 23800, kind: 'rent' },
    { id: 'r', tenancyId: 't-laden', date: `${VAT_CASE_YEAR}-06-10`, amountCents: -30000, kind: 'rent' },
  ])
  const c = shop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.openGrossCents], [0, 285600])
  assert.deepEqual(codes(s), ['vat.prepayment-unpaid'])
})

// #929: Fehlende Erfassung ist keine Nichtzahlung, je Mietverhältnis und Monat. Monate vor dem Beginn des Kontos dieses
// Mietverhältnisses (`ledgerTenancy`, wie im Mietkonto) gelten für die Rechnung als laut Staffel gezahlt, wie ein ganzes
// Jahr ohne geführtes Mietkonto; offen ist nur, was das Konto führt. Vorher stand das ganze Jahr offen, und die Rechnung
// setzte gezahlte Vorauszahlungen nicht ab.
test('#929: Dauerauftrag zum Monatsende, Konto ab Januar des Folgejahres: das Jahr gilt als gezahlt', () => {
  const s = settleWith([
    { id: 'd', tenancyId: 't-laden', date: `${VAT_CASE_YEAR}-12-29`, amountCents: 23800, kind: 'rent' },
    { id: 'j', tenancyId: 't-laden', date: `${VAT_CASE_YEAR + 1}-01-29`, amountCents: 23800, kind: 'rent' },
  ])
  const c = shop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openGrossCents, c.prepayment.openVatCents], [285600, 45600, 0, 0])
  assert.deepEqual(codes(s), ['vat.prepayment-assumed'])
})

test('#929: Erfassung beginnt im Juni mit einem anderen Mieter: Januar bis Mai gelten als gezahlt, Juni bis Dezember offen', () => {
  const months = ['06', '07', '08', '09', '10', '11', '12']
  const s = settleWith(months.map((m) => ({ id: `w${m}`, tenancyId: 't-w1', date: `${VAT_CASE_YEAR}-${m}-03`, amountCents: 15000, kind: 'rent' as const })))
  const c = shop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openGrossCents, c.prepayment.openVatCents], [119000, 19000, 166600, 26600])
  assert.deepEqual(codes(s), ['vat.prepayment-assumed', 'vat.prepayment-unpaid'])
  const assumed = s.notices.find((n) => n.code === 'vat.prepayment-assumed')?.text ?? assert.fail('Hinweis fehlt')
  assert.match(assumed, /1\.190,00 €/)
})
