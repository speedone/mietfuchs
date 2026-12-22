// #916: Ob das Objekt das Mietkonto führt (`ledgerInUse` in calc.ts), entscheiden nur Mietzahlungen über 0, dieselbe
// Regel wie der Beginn des Kontos (`recordingStart`, #914). Eine Rückzahlung an den Mieter zeigt nicht an, dass Mieten
// erfasst werden; sonst stünden bei einem Mieter mit Umsatzsteuer alle Vorauszahlungen des Jahres offen, und die
// Rechnung zöge sie nicht ab.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { caseCOption, VAT_CASE_YEAR, vatMonthsFor } from '../testing/vatCases.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { TenancyVatStep } from '../../shared/types.ts'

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
  // Durchsicht #929, K2: Monate mit „für“, und der Weg, wenn nicht gezahlt: Mietkonto erfasst erst ab Juni, also die
  // Jahreskorrektur an der Zeile der Vorauszahlungen.
  assert.match(assumed, /Vorauszahlungen für Januar bis Mai 2025 über 1\.190,00 €/)
  assert.match(assumed, /„✎ anpassen“/)
})

// Durchsicht #929, M1: Stufen unter 0 vor dem Beginn des Kontos sind in den angenommenen Monaten schon mit Vorzeichen
// verrechnet. Die Steuer des Mehr über dem Soll kommt nur aus den Stufen unter 0, die das Konto führt; vorher zählte die
// steuerfreie Stufe im Februar mit, und offen standen 0,00 € mit −8,68 € Steuer.
test('#929 Durchsicht M1: Stufe unter 0 vor dem Beginn, steuerfrei vor der Option: Steuer 437,00 €, nichts offen', () => {
  const vat: TenancyVatStep[] = [
    { from: '2024-01', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null },
    { from: '2025-04', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null },
  ]
  const shopTenancy: SnapshotTenancy = {
    id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
    prepayments: [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-02', monthlyCents: -10000 }, { from: '2025-03', monthlyCents: 30000 },
      { from: '2025-08', monthlyCents: -10000 }, { from: '2025-09', monthlyCents: 30000 }],
    prepaymentOverrides: {}, baseRents: [], vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
    prepaymentInvoiced: [{ from: '2024-01', answer: 'yes' }],
  }
  const flat: SnapshotTenancy = {
    id: 'w', unitId: 'w1', tenantName: 'W', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
    prepayments: [{ from: '2020-01', monthlyCents: 10000 }], prepaymentOverrides: {}, baseRents: [],
  }
  const payments: SnapshotPayment[] = [
    ...['06', '07', '08', '09', '10', '11', '12'].map((m) => ({ id: `w${m}`, tenancyId: 'w', date: `2025-${m}-03`, amountCents: 10000, kind: 'rent' as const })),
    ...['06', '07', '09', '10', '11', '12'].map((m) => ({ id: `t${m}`, tenancyId: 't', date: `2025-${m}-03`, amountCents: 35700, kind: 'rent' as const })),
  ]
  const source: SnapshotSource = {
    units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }, { id: 'w1', name: 'W1', areaM2: 50, participates: true, kind: 'wohnung' }],
    tenancies: [shopTenancy, flat],
    costItems: [{ id: 'g', period: calendarPeriod(2025), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
    meters: [], readings: [], payments, closedSettlements: [],
  }
  const s = computeSettlement({ ...snapshotOf(source, 2025), property: { kind: 'mfh', cableBuiltBeforeDec2021: false, state: 'NW' } })
  const c = s.statements.find((x) => x.tenancyId === 't')?.charge ?? assert.fail('charge fehlt')
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openGrossCents, c.prepayment.openVatCents], [323700, 43700, 0, 0])
})

// #1119 (Gegenprüfung M4): Ab Juli führt ein anderes Programm die Mieten. Die Monate ab dort nimmt die Rechnung als gezahlt
// an und sagt es, auch wenn die Vermieterin die gezahlte Summe beim Abschluss als Korrektur eingetragen hat.
const elsewhere = (payments: SnapshotPayment[], paidCents?: number) => {
  const source = caseCOption()
  const from = `${VAT_CASE_YEAR}-07`
  const base = snapshotOf({ ...source, payments, tenancies: source.tenancies.map((t) => (t.id === 't-laden' && paidCents !== undefined ? { ...t, prepaymentOverrides: { [calendarPeriod(VAT_CASE_YEAR)]: paidCents } } : t)) }, VAT_CASE_YEAR)
  return computeSettlement({ ...base, tenancies: base.tenancies.map((t) => ({ ...t, rentElsewhereFrom: from })), property: { kind: 'mfh', cableBuiltBeforeDec2021: null, ...base.property, rentElsewhereFrom: from } })
}
test('#1119: Monate im anderen Programm gelten in der Rechnung als gezahlt, mit eigenem Satz; auch neben einer Korrektur', () => {
  // Im März nichts gezahlt: fünf Monate erfasst, sechs angenommen
  const paid: SnapshotPayment[] = ['01', '02', '04', '05', '06'].map((m) => ({ id: m, tenancyId: 't-laden', date: `${VAT_CASE_YEAR}-${m}-03`, amountCents: 23800, kind: 'rent', designatedMonth: `${VAT_CASE_YEAR}-${m}` }))
  for (const s of [elsewhere(paid), elsewhere(paid, 11 * 23800)]) {
    assert.equal(shop(s).prepayment.grossCents, 11 * 23800)
    const text = s.notices.find((n) => n.code === 'vat.prepayment-assumed' && n.text.includes('anderes Programm'))?.text ?? assert.fail('Hinweis fehlt')
    assert.match(text, /Juli bis Dezember 2025 über 1\.428,00 €/)
    assert.match(text, /„✎ anpassen“/)
    assert.doesNotMatch(text, /erfassen Sie die Zahlungen im Mietkonto/)
  }
  // Eine eigene Korrektur mit anderem Betrag ist keine Annahme mehr
  assert.ok(!elsewhere(paid, 200000).notices.some((n) => n.code === 'vat.prepayment-assumed' && n.text.includes('anderes Programm')))
})
