// Goldens der Umsatzsteuer (Umsatzsteuer Stufe 1, Plan Task S1-1.3; Spezifikation 17). Bis S1-4 nur ohne Option: Fall D
// (Laden ohne Option) und C5 (Position nur für Gewerbe laut Vertrag). Die Fälle mit Option (C mit `option: true`, G3, G4,
// B) warten auf die Felder der Umsatzsteuer aus S1-4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { correctionParagraph, lettersOf } from '../../shared/letter.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseC, caseCOption, vatMonthsFor, VAT_CASE_YEAR, type C5Variant, type OptionVariant } from '../testing/vatCases.ts'
import type { SnapshotCostItem, SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { chargeInvariantProblems, invoicePayableCents, splitCharge } from '../../shared/vat.ts'
import { INFORMATIONAL } from '../../shared/notices.ts'
import { correctionDueNotice, correctionPlan, invoiceBlockers, invoiceModelOf, refundSpanOf, standingNotices, toCii, violationsNotice, type InvoiceContext } from '../src/invoice.ts'
import { hasMarks } from '../src/noticeParts.ts'
import { sentences } from '../../shared/noticeText.ts'
import type { Notice } from '../../shared/types.ts'
import { refundSpanText } from '../../shared/letter.ts'
import { en16931Violations } from '../src/eInvoice/write.ts'
import type { MonthVat, TenancyVatStep } from '../../shared/types.ts'

const settle = (c5 = false) => computeSettlement(snapshotOf(caseC({ option: false, c5 }), VAT_CASE_YEAR))
const balanceOf = (s: ReturnType<typeof settle>, tenancyId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.balanceCents ?? assert.fail(`Statement ${tenancyId} fehlt`)
const shareOf = (s: ReturnType<typeof settle>, tenancyId: string, itemId: string): number =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.rows.filter((r) => r.costItemId === itemId).reduce((a, r) => a + r.shareCents, 0) ?? 0

test('Fall D: Laden ohne Option zahlt 104,00 € nach', () => {
  const s = settle()
  assert.equal(balanceOf(s, 't-laden'), -10400)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 600300)
})

test('C5: eine Position „nur Gewerbe laut Vertrag“ landet nur beim Laden', () => {
  const s = settle(true)
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 119000)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(shareOf(s, 't-w2', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-laden'), -129400)
  assert.equal(balanceOf(s, 't-w1'), -5280, 'die Wohnungen merken nichts')
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 719300)
})

test('C5 ohne gewählte Gewerbeeinheit: Vermieter trägt die Position, mit Warnung', () => {
  const source = caseC({ option: false, c5: true })
  const s = computeSettlement(snapshotOf({ ...source, units: source.units.map((u) => ({ ...u, kind: null })) }, VAT_CASE_YEAR))
  for (const t of ['t-laden', 't-w1', 't-w2']) assert.equal(shareOf(s, t, 'verwaltung'), 0, t)
  assert.ok(s.notices?.some((n) => n.code === 'gewerbe.only-no-unit'), 'Warnung fehlt')
})

// Die Position geht ganz auf: Anteile der Mieter und Zeilen des Vermieters ergeben den Betrag, nichts ist negativ.
const itemAddsUp = (s: ReturnType<typeof settle>, itemId: string, cents: number): void => {
  const tenants = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === itemId).map((r) => r.shareCents))
  const landlord = s.landlord.rows.filter((r) => r.costItemId === itemId).map((r) => r.shareCents)
  assert.ok([...tenants, ...landlord].every((c) => c >= 0), 'kein negativer Anteil')
  assert.equal([...tenants, ...landlord].reduce((a, c) => a + c, 0), cents)
}
const withShop = (shop: Partial<SnapshotUnit>, c5Item: C5Variant = {}) => {
  const source = caseC({ option: false, c5: true, c5Item })
  return computeSettlement(snapshotOf({ ...source, units: source.units.map((u) => (u.id === 'laden' ? { ...u, ...shop } : u)) }, VAT_CASE_YEAR))
}

test('M1: „nur Gewerbe“ direkt an eine Wohnung trägt der Vermieter, mit Warnung', () => {
  const s = withShop({}, { key: 'direct', directUnitId: 'w1' })
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-no-unit'), 'Warnung fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  // Direkt an den Laden: der ganze Betrag.
  assert.equal(shareOf(withShop({}, { key: 'direct', directUnitId: 'laden' }), 't-laden', 'verwaltung'), 119000)
})

test('M1: „nur Gewerbe“ mit vereinbarten Anteilen 50/50: nur der Anteil des Ladens', () => {
  const s = withShop({}, { key: 'custom', customShares: { laden: 50, w1: 50 } })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59500)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  itemAddsUp(s, 'verwaltung', 119000)
})

test('M2: Umbau Wohnung → Gewerbe zum 01.07.: der Laden trägt 184 von 365 Tagen, Rest beim Vermieter mit Hinweis', () => {
  const s = withShop({ kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59989)
  assert.equal(shareOf(s, 't-w1', 'verwaltung'), 0)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-kind-changed'), 'Hinweis fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'gewerbe')
})

test('M2: Umbau Gewerbe → Wohnung zum 01.07.: 181 Tage, die Art am Ende ist Wohnung', () => {
  const s = withShop({ kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })
  assert.equal(shareOf(s, 't-laden', 'verwaltung'), 59011)
  assert.ok(s.notices.some((n) => n.code === 'gewerbe.only-kind-changed'), 'Hinweis fehlt')
  itemAddsUp(s, 'verwaltung', 119000)
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'wohnung')
})

test('M2: Art am letzten eigenen Tag des Mietverhältnisses, nicht am Ende des Zeitraums', () => {
  const source = caseC({ option: false })
  const s = computeSettlement(snapshotOf({
    ...source,
    units: source.units.map((u) => (u.id === 'laden' ? { ...u, kind: 'gewerbe' as const, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' as const }] } : u)),
    tenancies: source.tenancies.map((t) => (t.id === 't-laden' ? { ...t, end: '2025-06-30' } : t)),
  }, VAT_CASE_YEAR))
  assert.equal(s.statements.find((st) => st.tenancyId === 't-laden')?.unitKind, 'gewerbe')
})

test('S1: dieselbe Position „nur Gewerbe“ im Vorjahr ist kein Schlüsselwechsel', () => {
  const now = caseC({ option: false, c5: true })
  const before = caseC({ option: false, c5: true, year: VAT_CASE_YEAR - 1 })
  const s = computeSettlement(snapshotOf({ ...now, costItems: [...now.costItems, ...before.costItems.map((c) => ({ ...c, id: `vorjahr-${c.id}` }))] }, VAT_CASE_YEAR))
  assert.deepEqual(s.notices.filter((n) => n.code === 'key.changed-from-previous-year').map((n) => n.text), [])
})

test('M2: Anschreiben nach der Art am Ende: Umbau zum Gewerbe nach Ihrem Vertrag, zurück zur Wohnung § 560 Abs. 4 BGB', () => {
  const letterOf = (s: ReturnType<typeof settle>) => lettersOf(s, {
    settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: null,
    tenancies: [{ id: 't-laden', end: null, prepayments: [{ from: '2020-01', monthlyCents: 20000 }], correspondenceAddress: '' }],
    installation: {}, propertyTexts: {}, own: {}, asOf: '2026-11-01',
  })['t-laden']?.texts.adjustSuggestion ?? assert.fail('kein Anschreiben')
  assert.match(letterOf(withShop({ kind: 'wohnung', kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] })), /nach Ihrem Vertrag/)
  assert.match(letterOf(withShop({ kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })), /§ 560 Abs\. 4 BGB/)
})

test('S2: Abrechnung nur für Gewerbe trägt nonResidential, gemischt nicht', () => {
  assert.equal(settle().nonResidential, undefined)
  const source = caseC({ option: false })
  const only = computeSettlement(snapshotOf({ ...source, tenancies: source.tenancies.filter((t) => t.id === 't-laden') }, VAT_CASE_YEAR))
  assert.equal(only.nonResidential, true)
})

// ---------- S1-6a.1: netto umlegen, `charge`, Saldo (Spezifikation 3, 6.1 Nr. 3 bis 5) ----------
const settleOption = (o: OptionVariant = {}) => computeSettlement(snapshotOf(caseCOption(o), o.year ?? VAT_CASE_YEAR))
const statementOf = (s: ReturnType<typeof settle>, id: string) => s.statements.find((st) => st.tenancyId === id) ?? assert.fail(`Statement ${id} fehlt`)
const chargeOfShop = (s: ReturnType<typeof settle>) => statementOf(s, 't-laden').charge ?? assert.fail('charge fehlt')

test('Fall C1: Laden netto 2.300,00, Steuer 437,00, Vorauszahlung 2.856,00, Guthaben 119,00', () => {
  const s = settleOption()
  const c = chargeOfShop(s)
  assert.equal(c.netCents, 230000)
  assert.equal(c.outputVatCents, 43700)
  assert.equal(c.costsCents, 273700)
  assert.equal(c.assignedInputVatCents, 20400)
  assert.deepEqual([c.prepayment.netCents, c.prepayment.vatCents, c.prepayment.grossCents], [240000, 45600, 285600])
  assert.equal(c.prepayment.invoiced, true)
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [11900, 10000, 1900])
  assert.equal(statementOf(s, 't-laden').balanceCents, 11900)
  assert.equal(balanceOf(s, 't-w1'), -5280)
  assert.equal(balanceOf(s, 't-w2'), 3380)
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0), 600300)
  assert.equal(statementOf(s, 't-w1').charge, undefined, 'Wohnung ohne Steuerstaffel: kein charge')
  assert.deepEqual(chargeInvariantProblems({ ...statementOf(s, 't-laden'), charge: c }), [])
})

test('Fall C1b: Vorauszahlungen nicht in Rechnung gestellt, gleiche Zahlen', () => {
  const c = chargeOfShop(settleOption({ invoiced: false }))
  assert.equal(c.prepayment.invoiced, false)
  assert.deepEqual([c.costsCents, c.prepayment.grossCents, c.balance.grossCents], [273700, 285600, 11900])
})

test('Fall C3: Allgemeinstrom 333,33 mit 53,22 Steuer, Laden 21,29 Steuer, netto 112,04', () => {
  const item: SnapshotCostItem = { id: 'strom', period: calendarPeriod(VAT_CASE_YEAR), category: 'Allgemeinstrom', description: 'strom', amountCents: 33333, key: 'area', inputVatCents: 5322 }
  const row = statementOf(settleOption({ items: [item] }), 't-laden').rows.find((r) => r.costItemId === 'strom') ?? assert.fail('Zeile fehlt')
  assert.equal(row.shareCents, 13333)
  assert.equal(row.inputVatCents, 2129)
  assert.equal(row.shareCents - (row.inputVatCents ?? 0), 11204)
})

test('Fall C5: mit Verwaltung netto 3.300,00, Steuer 627,00, Nachzahlung 1.071,00 = 900,00 + 171,00', () => {
  const c = chargeOfShop(settleOption({ c5: true }))
  assert.deepEqual([c.netCents, c.outputVatCents, c.costsCents], [330000, 62700, 392700])
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [-107100, -90000, -17100])
})

const optedFrom = (from: string, over: Partial<TenancyVatStep> = {}): TenancyVatStep[] =>
  [{ from, treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null, ...over }]

test('Fall G1: Option ab Juli, halbes Jahr steuerpflichtig', () => {
  const s = settleOption({ vat: optedFrom('2025-07') })
  const c = chargeOfShop(s)
  assert.deepEqual([c.netCents, c.outputVatCents, c.exemptCents, c.assignedInputVatCents, c.costsCents], [115000, 21850, 125200, 10200, 262050])
  assert.equal(statementOf(s, 't-laden').prepaymentCents, 262800)
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [750, -200, 950])
})

test('Fall G3: Satzwechsel 2020, zwei Sätze je einmal gerundet', () => {
  const c = chargeOfShop(settleOption({ year: 2020 }))
  assert.deepEqual(c.byRate, [{ rate: 16, included: false, netCents: 115000, vatCents: 18400 }, { rate: 19, included: false, netCents: 115000, vatCents: 21850 }])
  assert.equal(c.outputVatCents, 40250)
})

test('Überschreibung der Vorauszahlung mit Steuer: 2.800,00, Steuer darin 447,06', () => {
  const c = chargeOfShop(settleOption({ override: 280000 }))
  assert.equal(c.prepayment.grossCents, 280000)
  assert.equal(c.prepayment.vatCents, 44706)
  assert.equal(c.prepayment.openGrossCents, 0)
})

test('E24: 101 Cent ohne Steuer, halbes Jahr: keine negative Vorsteuer', () => {
  const month = (m: number, taxable: boolean): { weight: number, vat: MonthVat } =>
    ({ weight: 1, vat: { month: `2025-${String(m).padStart(2, '0')}`, taxable, rate: taxable ? 19 : 0, share: taxable ? 1 : 0, onTop: 'yes', fallback: null, wouldBeRate: 0 } })
  const c = splitCharge([{ shareCents: 101, inputVatCents: 0 }], Array.from({ length: 12 }, (_, i) => month(i + 1, i >= 6)))
  assert.deepEqual([c.netCents, c.exemptCents, c.assignedInputVatCents], [51, 50, 0])
})

test('E21 Fall C6: Zuschlag nicht vereinbart, Steuer herausgerechnet', () => {
  const s = settleOption({ vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) })
  const c = chargeOfShop(s)
  assert.deepEqual([c.costsCents, c.outputVatCents, c.netCents, c.assignedInputVatCents], [250400, 39980, 210420, 20400])
  // Die Steuer der Vorauszahlungen je Monat herausgerechnet (Spezifikation 5.4, 6.1 Nr. 5): 12 × round(200,00 × 19/119)
  // = 12 × 31,93 = 383,16, dieselben Scheiben wie Mietkonto und Voranmeldung.
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents], [240000, 38316])
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [-10400, -8736, -1664])
  assert.equal(statementOf(s, 't-laden').balanceCents, -10400, 'wie Fall D')
})

test('C6: Steuer der Vorauszahlung = Σ paidVatCents des Mietkontos', () => {
  for (const o of [{ vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) }, {}, { unpaid: ['2025-03', '2025-12'] }] satisfies OptionVariant[]) {
    const snap = snapshotOf(caseCOption(o), VAT_CASE_YEAR)
    const c = chargeOfShop(computeSettlement(snap))
    const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't-laden') ?? assert.fail('Zeile des Ladens fehlt')
    assert.equal(c.prepayment.vatCents, row.paidVatCents ?? assert.fail('paidVatCents fehlt'), JSON.stringify(o))
  }
})

test('E22: Dezember nicht gezahlt, abgesetzt nur das Vereinnahmte', () => {
  const s = settleOption({ unpaid: ['2025-12'] })
  const c = chargeOfShop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents], [261800, 41800])
  assert.deepEqual([c.prepayment.openGrossCents, c.prepayment.openVatCents], [23800, 3800])
  assert.equal(statementOf(s, 't-laden').balanceCents, 11900, 'der Saldo bleibt am Soll')
  assert.equal(invoicePayableCents(c), 273700 - 261800)
  assert.deepEqual(chargeInvariantProblems({ ...statementOf(s, 't-laden'), charge: c }), [])
})

test('Fall C4 netto: Wasser nach Zählern 50/30/20, Laden 267,50, darin 17,50, netto 250,00', () => {
  const wasser: SnapshotCostItem = { id: 'wasser', period: calendarPeriod(VAT_CASE_YEAR), category: 'Wasser/Abwasser', description: 'wasser', amountCents: 53500, key: 'meter', meterType: 'kaltwasser', inputVatCents: 3500 }
  const base = caseCOption()
  const meter = (id: string, unitId: string) => ({ id, name: id, unitId, type: 'kaltwasser' as const, unit: 'm³' })
  const read = (meterId: string, date: string, value: number) => ({ meterId, date, value })
  const s = computeSettlement(snapshotOf({
    ...base,
    costItems: base.costItems.map((c) => (c.id === 'wasser' ? wasser : c)),
    meters: [meter('kl', 'laden'), meter('k1', 'w1'), meter('k2', 'w2')],
    readings: [read('kl', '2024-12-31', 0), read('kl', '2025-12-31', 50), read('k1', '2024-12-31', 0), read('k1', '2025-12-31', 30), read('k2', '2024-12-31', 0), read('k2', '2025-12-31', 20)],
  }, VAT_CASE_YEAR))
  const row = statementOf(s, 't-laden').rows.find((r) => r.costItemId === 'wasser') ?? assert.fail('Zeile fehlt')
  assert.equal(row.shareCents, 26750)
  assert.equal(row.inputVatCents, 1750)
  assert.equal(row.shareCents - (row.inputVatCents ?? 0), 25000)
})

// Stelle 13 (Spezifikation 5.8 Nr. 3): Der Vorschlag der neuen Vorauszahlung steht in der Art der Staffel.
const letterSource = (s: ReturnType<typeof settle>, src: ReturnType<typeof caseCOption>) => lettersOf(s, {
  settings: { landlordName: 'Max', iban: '', paymentDeadlineDays: 30 }, property: null,
  tenancies: src.tenancies.map((t) => ({ id: t.id, end: t.end, prepayments: t.prepayments, correspondenceAddress: '' })),
  installation: {}, propertyTexts: {}, own: {}, asOf: '2026-03-01',
})

test('Stelle 13: Vorschlag Laden C1 netto (2.300,00 / 12 auf volle Euro), Anschreiben mit basis net', () => {
  const src = caseCOption()
  const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const st = statementOf(s, 't-laden')
  assert.equal(st.suggestedMonthlyCents, 19200)
  assert.equal(st.prepaymentBasis, 'net')
  const letter = letterSource(s, src)['t-laden'] ?? assert.fail('kein Anschreiben')
  assert.equal(letter.adjustment.newCents, 19200)
  assert.equal(letter.adjustment.basis, 'net')
})

test('Stelle 13: Zuschlag nicht vereinbart (Staffel brutto): Vorschlag brutto wie heute, basis gross', () => {
  const src = caseCOption({ vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) })
  const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const st = statementOf(s, 't-laden')
  assert.equal(st.suggestedMonthlyCents, 20900)
  assert.equal(st.prepaymentBasis, 'gross')
  assert.equal(letterSource(s, src)['t-laden']?.adjustment.basis, 'gross')
})

test('Ende der Option zum Folgejahr: Vorschlag brutto 209,00, basis gross', () => {
  // Durchsicht Geld S1-5, S2: Die Stufe `exempt` erbt beim Ende der Option `amountsBasis 'net'`; ab dann kommt keine Steuer
  // hinzu, der Vorschlag ist also das Bruttozwölftel wie bei einem Mieter ohne Umsatzsteuer (2.504,00 / 12 → 209,00).
  for (const amountsBasis of ['net', 'gross'] as const) {
    const vat = [...optedFrom('2020-01'), { from: '2026-01', treatment: 'exempt' as const, onTop: 'no' as const, amountsBasis, optedAreaM2: null, endReason: 'contractEnd' as const, consentOn: null }]
    const src = caseCOption({ vat })
    const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
    const st = statementOf(s, 't-laden')
    assert.equal(st.suggestedMonthlyCents, 20900, `amountsBasis ${amountsBasis}`)
    assert.equal(st.prepaymentBasis, 'gross')
    assert.equal(letterSource(s, src)['t-laden']?.adjustment.basis, 'gross')
  }
})

test('Stelle 13: Wohnung W1: Vorschlag und Anschreiben wie ohne Umsatzsteuer im Objekt', () => {
  const src = caseCOption()
  const s = computeSettlement(snapshotOf(src, VAT_CASE_YEAR))
  const d = settle()
  const w1 = statementOf(s, 't-w1')
  assert.equal(w1.suggestedMonthlyCents, statementOf(d, 't-w1').suggestedMonthlyCents)
  assert.equal(w1.suggestedMonthlyCents, 15400)
  assert.equal(w1.prepaymentBasis, undefined)
  const dSrc = caseC({ option: false })
  assert.deepEqual(letterSource(s, src)['t-w1']?.adjustment, letterSource(d, { ...dSrc, tenancies: dSrc.tenancies })['t-w1']?.adjustment)
  assert.equal(letterSource(s, src)['t-w1']?.adjustment.basis, undefined)
})

// ---------- Hinweise der Umsatzsteuer in S1-5 (Spezifikation 6.6; Plan E21, E22) ----------
const noticesOf = (s: ReturnType<typeof settle>, code: string) => s.notices.filter((n) => n.code === code)

test('E21 Fall C6: Hinweis vat.not-agreed (hint) beziffert 399,80 € mit Fundstelle, am Mietverhältnis', () => {
  const s = settleOption({ vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) })
  const [n, ...more] = noticesOf(s, 'vat.not-agreed')
  assert.ok(n, 'Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-laden' })
  assert.match(n.text, /399,80 €/)
  assert.match(n.text, /BGH XII ZR 29\/24/)
  assert.ok(s.warnings.includes(n.text), 'warnings nennt den Text')
})

// Durchsicht Geld S1-5, S3: „Nein, sie ist enthalten“ ist eine bewusste Angabe und färbt das Cockpit nicht; „Weiß ich
// nicht“ und ein nicht bestätigter Umstieg verlangen eine Handlung und färben, je mit eigenem Code.
test('vat.not-agreed bei „enthalten“ (onTop no) ist Auskunft und färbt nicht', () => {
  const s = settleOption({ vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) })
  assert.equal(noticesOf(s, 'vat.not-agreed').length, 1)
  assert.ok(INFORMATIONAL.has('vat.not-agreed'))
  assert.deepEqual(noticesOf(s, 'vat.on-top-unknown'), [])
  assert.deepEqual(noticesOf(s, 'vat.staffel-convert'), [])
})

test('vat.on-top-unknown bei „Weiß ich nicht“: färbt, beziffert, mit Fundstelle und Bitte um Prüfung des Vertrags', () => {
  const s = settleOption({ vat: optedFrom('2020-01', { onTop: 'unknown', amountsBasis: 'gross' }) })
  const [n, ...more] = noticesOf(s, 'vat.on-top-unknown')
  assert.ok(n, 'Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'hint')
  assert.equal(INFORMATIONAL.has(n.code), false)
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-laden' })
  assert.match(n.text, /399,80 €/)
  assert.match(n.text, /BGH XII ZR 29\/24/)
  assert.match(n.text, /Mietvertrag/)
  assert.deepEqual(noticesOf(s, 'vat.not-agreed'), [])
  assert.equal(chargeOfShop(s).outputVatCents, 39980, 'gerechnet wie „enthalten“')
})

test('vat.staffel-convert: „zuzüglich“ gesetzt, Umstieg nicht bestätigt: färbt, nennt den Umstieg', () => {
  const s = settleOption({ vat: optedFrom('2020-01', { onTop: 'yes', amountsBasis: 'gross' }) })
  const [n, ...more] = noticesOf(s, 'vat.staffel-convert')
  assert.ok(n, 'Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'hint')
  assert.equal(INFORMATIONAL.has(n.code), false)
  assert.match(n.text, /399,80 €/)
  assert.match(n.text, /„Beträge auf netto umstellen …“/)
  assert.deepEqual(noticesOf(s, 'vat.not-agreed'), [])
  assert.deepEqual(noticesOf(s, 'vat.on-top-unknown'), [])
})

// Geldprüfung S1-6a, K3: „Weiß ich nicht“ und ein nicht bestätigter Umstieg verlangen beide eine Handlung (Mietvertrag
// prüfen, Beträge umstellen). Kommen beide im Zeitraum vor, stehen beide da, je beziffert mit der Steuer ihrer Monate; das
// Cockpit blendet `vat.staffel-convert` aus, „Mietvertrag prüfen“ stünde sonst nirgends.
test('K3: „Weiß ich nicht“ und nicht umgestellt im selben Zeitraum: beide Hinweise, je mit der Steuer ihrer Monate', () => {
  const vat = [...optedFrom('2020-01', { onTop: 'unknown', amountsBasis: 'gross' }), ...optedFrom('2025-07', { onTop: 'yes', amountsBasis: 'gross' })]
  const s = settleOption({ vat })
  const [unknown, ...moreUnknown] = noticesOf(s, 'vat.on-top-unknown')
  const [convert, ...moreConvert] = noticesOf(s, 'vat.staffel-convert')
  assert.ok(unknown && convert, JSON.stringify(s.notices.map((n) => n.code)))
  assert.equal(moreUnknown.length + moreConvert.length, 0)
  assert.deepEqual(noticesOf(s, 'vat.not-agreed'), [])
  const euro = (text: string): number => Math.round(Number((/von ([\d.]+,\d\d) €/.exec(text)?.[1] ?? assert.fail(text)).replace(/\./g, '').replace(',', '.')) * 100)
  const a = euro(unknown.text)
  const b = euro(convert.text)
  assert.ok(a > 0 && b > 0, `${a} ${b}`)
  assert.ok(Math.abs(a + b - 39980) <= 1, `Summe ${a + b} statt 399,80 €`)
})

test('vat.not-agreed fehlt bei vereinbartem Zuschlag (C1) und bei Wohnungen', () => {
  for (const code of ['vat.not-agreed', 'vat.on-top-unknown', 'vat.staffel-convert']) assert.deepEqual(noticesOf(settleOption(), code), [], code)
})

test('E22: Hinweis vat.prepayment-unpaid (hint) mit 238,00 € offen, am Mietkonto, mit Fundstelle', () => {
  const s = settleOption({ unpaid: ['2025-12'] })
  const [n, ...more] = noticesOf(s, 'vat.prepayment-unpaid')
  assert.ok(n, 'Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'hint')
  assert.deepEqual(n.subject, { kind: 'rentLedger', id: 't-laden' })
  assert.match(n.text, /238,00 €/)
  assert.match(n.text, /38,00 € Umsatzsteuer/)
  assert.match(n.text, /§ 14 Abs\. 5 Satz 2 UStG/)
})

test('E22: ohne Rechnung über die Vorauszahlungen (C1b) und ganz bezahlt kein vat.prepayment-unpaid', () => {
  assert.deepEqual(noticesOf(settleOption({ unpaid: ['2025-12'], invoiced: false }), 'vat.prepayment-unpaid'), [])
  assert.deepEqual(noticesOf(settleOption(), 'vat.prepayment-unpaid'), [])
})

test('Mietkonto nicht geführt (keine Mietzahlung im Objekt): Vorauszahlung gilt als vereinnahmt, kein Hinweis', () => {
  const src = caseCOption()
  const s = computeSettlement(snapshotOf({ ...src, payments: [] }, VAT_CASE_YEAR))
  const c = chargeOfShop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openGrossCents, c.prepayment.openVatCents], [285600, 45600, 0, 0])
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [11900, 10000, 1900])
  assert.deepEqual(noticesOf(s, 'vat.prepayment-unpaid'), [])
})

// Durchsicht Geld S1-5, S4: Gilt die Vorauszahlung ohne geführtes Mietkonto als vereinnahmt, sagt ein Hinweis (Auskunft) das,
// beziffert, mit Fundstelle; nur mit Rechnung über die Vorauszahlungen.
test('Mietkonto nicht geführt: Hinweis vat.prepayment-assumed (Auskunft) mit 2.856,00 €, nur bei invoiced', () => {
  const src = caseCOption()
  const s = computeSettlement(snapshotOf({ ...src, payments: [] }, VAT_CASE_YEAR))
  const [n, ...more] = noticesOf(s, 'vat.prepayment-assumed')
  assert.ok(n, 'Hinweis fehlt')
  assert.equal(more.length, 0)
  assert.equal(n.level, 'hint')
  assert.ok(INFORMATIONAL.has(n.code), 'Auskunft, färbt nicht')
  assert.deepEqual(n.subject, { kind: 'rentLedger', id: 't-laden' })
  assert.match(n.text, /2\.856,00 €/)
  assert.match(n.text, /§ 14 Abs\. 5 Satz 2 UStG/)
  assert.match(n.text, /Mietkonto/)
  const c1b = computeSettlement(snapshotOf({ ...caseCOption({ invoiced: false }), payments: [] }, VAT_CASE_YEAR))
  assert.deepEqual(noticesOf(c1b, 'vat.prepayment-assumed'), [], 'ohne Rechnung über die Vorauszahlungen')
  assert.deepEqual(noticesOf(settleOption(), 'vat.prepayment-assumed'), [], 'Mietkonto geführt')
  const w1 = s.notices.filter((x) => x.code === 'vat.prepayment-assumed' && x.subject?.id !== 't-laden')
  assert.deepEqual(w1, [], 'Wohnungen ohne Umsatzsteuer')
})

test('Mietkonto geführt, für den Laden nichts gebucht: alles offen, Hinweis mit 2.856,00 €', () => {
  const src = caseCOption({ unpaid: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`) })
  const s = computeSettlement(snapshotOf({ ...src, payments: [{ id: 'p-w1', tenancyId: 't-w1', date: '2025-01-03', amountCents: 15000, kind: 'rent' }] }, VAT_CASE_YEAR))
  const c = chargeOfShop(s)
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.openGrossCents, c.prepayment.openVatCents], [0, 285600, 45600])
  const n = noticesOf(s, 'vat.prepayment-unpaid')[0] ?? assert.fail('Hinweis fehlt')
  assert.match(n.text, /2\.856,00 €/)
})

// ---------- S1-6a.2: Rückfälle, Satzwechsel, Hinweise (Spezifikation 5.3, 6.3, 6.6, 15.7) ----------
const strom = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem =>
  ({ id: 'strom', period: calendarPeriod(VAT_CASE_YEAR), category: 'Allgemeinstrom', description: 'Allgemeinstrom', amountCents: 33333, key: 'area', ...over })
const ended = (from: string, endReason: TenancyVatStep['endReason']): TenancyVatStep[] => [
  ...optedFrom('2020-01'), { from, treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason, consentOn: null },
]
const one = (s: ReturnType<typeof settle>, code: string) => {
  const [n, ...more] = noticesOf(s, code)
  assert.ok(n, `${code} fehlt`)
  assert.equal(more.length, 0, `${code} mehrfach`)
  return n
}

test('vat.input-unknown: Position ohne Angabe beim Laden ist ein Fehler an der Position und nennt den Mieter', () => {
  const s = settleOption({ items: [strom()] })
  const n = one(s, 'vat.input-unknown')
  assert.equal(n.level, 'error')
  assert.deepEqual(n.subject, { kind: 'costItem', id: 'strom' })
  assert.match(n.text, /„Allgemeinstrom“/)
  assert.match(n.text, /t-laden/)
  assert.doesNotMatch(n.text, /t-w1|t-w2/)
  assert.match(n.text, /BGH XII ZR 29\/24/)
  assert.equal(INFORMATIONAL.has(n.code), false)
})

test('vat.input-unknown: Gebühr ohne Angabe sperrt wie jede Position (E13), „keine“ (0) nicht', () => {
  const src = caseCOption()
  const muell = (inputVatCents: number | null) => computeSettlement(snapshotOf({ ...src, costItems: src.costItems.map((c) => (c.id === 'muell' ? { ...c, inputVatCents } : c)) }, VAT_CASE_YEAR))
  assert.deepEqual(one(muell(null), 'vat.input-unknown').subject, { kind: 'costItem', id: 'muell' })
  assert.deepEqual(noticesOf(muell(0), 'vat.input-unknown'), [])
})

test('E13: Grundsteuer, Versicherung und „laut Gemeinschaftsabrechnung“ ohne Angabe sperren nicht', () => {
  const external = strom({ id: 'hausgeld', category: 'Hauswart', key: 'external', externalBasis: { measure: 'area', total: 250, totalCents: 33333 } })
  const s = settleOption({ items: [external] })
  assert.ok(statementOf(s, 't-laden').rows.some((r) => r.costItemId === 'hausgeld' && r.shareCents > 0), 'Vorbedingung: verteilt auf den Laden')
  assert.ok(statementOf(s, 't-laden').rows.some((r) => r.costItemId === 'grundsteuer' && r.shareCents > 0), 'Vorbedingung: Grundsteuer beim Laden')
  assert.deepEqual(noticesOf(s, 'vat.input-unknown').map((n) => n.subject?.id), [])
})

test('Objekt ohne Mieter mit Umsatzsteuer: keine Hinweise der Umsatzsteuer, auch nicht zu Positionen ohne Angabe', () => {
  const src = caseC({ option: false })
  const s = computeSettlement(snapshotOf({ ...src, costItems: [...src.costItems, strom()] }, VAT_CASE_YEAR))
  assert.deepEqual(s.notices.filter((n) => n.code.startsWith('vat.')).map((n) => n.code), [])
})

test('Mieter mit Option ohne steuerpflichtigen Monat (Status fehlt): kein vat.input-unknown, aber vat.status-missing', () => {
  const s = settleOption({ status: 'none', items: [strom()] })
  assert.deepEqual(noticesOf(s, 'vat.input-unknown'), [])
  assert.ok(noticesOf(s, 'vat.status-missing').length === 1)
})

test('Rückfälle 5.3: Warnung mit der Steuer, die ohne Rückfall angefallen wäre (437,00 €), am Mietverhältnis', () => {
  const cases: [string, OptionVariant][] = [
    ['vat.status-missing', { status: 'none' }],
    ['vat.option-small-business', { status: 'smallBusiness' }],
    ['vat.option-on-home', { kind: 'wohnung' }],
    ['vat.option-refused', { confirmations: [{ year: VAT_CASE_YEAR, answer: 'no', areaM2: null, confirmedOn: `${VAT_CASE_YEAR}-01-10` }] }],
    // Aus einem Backup oder Stufe 2: Teiloption (E4); Stufe 1 rechnet sie nicht und sagt es beziffert.
    ['vat.option-partial', { confirmations: [{ year: VAT_CASE_YEAR, answer: 'partial', areaM2: 40, confirmedOn: `${VAT_CASE_YEAR}-01-10` }] }],
  ]
  for (const [code, variant] of cases) {
    const s = settleOption(variant)
    const n = one(s, code)
    assert.equal(n.level, 'warning', code)
    assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-laden' }, code)
    assert.match(n.text, /437,00 €/, code)
    assert.match(n.text, /t-laden/, code)
    assert.equal(chargeOfShop(s).outputVatCents, 0, `${code}: gerechnet ohne Steuer`)
    for (const other of cases.map(([c]) => c).filter((c) => c !== code)) assert.deepEqual(noticesOf(s, other), [], `${code} neben ${other}`)
  }
})

test('Rückfall nur im halben Jahr: beziffert die Steuer dieser Monate (Status ab Juli Kleinunternehmer → 218,50 €)', () => {
  const s = computeSettlement(snapshotOf((() => {
    const src = caseCOption()
    const vat = src.tenancies.find((t) => t.id === 't-laden')?.vat ?? assert.fail('Staffel fehlt')
    const months = [...vatMonthsFor(vat, '2020-01', '2025-06'), ...vatMonthsFor(vat, '2025-07', '2026-12', { status: 'smallBusiness' })]
    return { ...src, tenancies: src.tenancies.map((t) => (t.id === 't-laden' ? { ...t, vatMonths: months } : t)) }
  })(), VAT_CASE_YEAR))
  assert.match(one(s, 'vat.option-small-business').text, /218,50 €/)
  assert.equal(chargeOfShop(s).outputVatCents, 21850)
})

test('vat.treatment-changed: Option ab Juli (G1) und Satzwechsel (G3) als Hinweis, C1 ohne', () => {
  const g1 = one(settleOption({ vat: optedFrom('2025-07') }), 'vat.treatment-changed')
  assert.equal(g1.level, 'hint')
  assert.deepEqual(g1.subject, { kind: 'tenancy', id: 't-laden' })
  assert.match(g1.text, /Januar bis Juni 2025 ohne Umsatzsteuer/)
  assert.match(g1.text, /Juli bis Dezember 2025 mit 19 %/)
  const g3 = one(settleOption({ year: 2020 }), 'vat.treatment-changed')
  assert.match(g3.text, /16 %/)
  assert.match(g3.text, /19 %/)
  assert.deepEqual(noticesOf(settleOption(), 'vat.treatment-changed'), [])
})

test('vat.usage-left-option: Option endet im Zeitraum oder die Einheit wird Wohnung; nicht am Ende des Mietvertrags', () => {
  const left = one(settleOption({ vat: ended('2025-07', 'usageLeft') }), 'vat.usage-left-option')
  assert.equal(left.level, 'hint')
  assert.match(left.text, /Haben Sie für dieses Gebäude Vorsteuer aus Bau, Kauf oder größeren Arbeiten abgezogen, kann sie für zehn Jahre zu berichtigen sein \(§ 15a UStG\)\. Mietfuchs rechnet das nicht; bitte klären Sie es mit Ihrem Steuerberater\./)
  assert.equal(noticesOf(settleOption({ vat: ended('2025-07', 'withdrawn') }), 'vat.usage-left-option').length, 1)
  assert.equal(noticesOf(settleOption({ kindFrom: { month: '2025-07', kind: 'wohnung' } }), 'vat.usage-left-option').length, 1)
  assert.deepEqual(noticesOf(settleOption({ vat: ended('2025-07', 'contractEnd') }), 'vat.usage-left-option'), [])
  assert.deepEqual(noticesOf(settleOption(), 'vat.usage-left-option'), [])
})

test('jeder Hinweis der Umsatzsteuer trägt seine Fundstelle (Spezifikation 6.6, 2.9)', () => {
  const refused = { confirmations: [{ year: VAT_CASE_YEAR, answer: 'no' as const, areaM2: null, confirmedOn: `${VAT_CASE_YEAR}-01-10` }] }
  const table: [string, OptionVariant, RegExp][] = [
    ['vat.input-unknown', { items: [strom()] }, /BGH XII ZR 29\/24/],
    ['vat.status-missing', { status: 'none' }, /§ 19 UStG/],
    ['vat.option-small-business', { status: 'smallBusiness' }, /§ 19 Abs\. 1 Satz 2 UStG/],
    ['vat.option-on-home', { kind: 'wohnung' }, /§ 9 Abs\. 2 UStG/],
    ['vat.option-refused', refused, /§ 14c Abs\. 1/],
    ['vat.option-refused', refused, /§ 9 Abs\. 2 UStG/],
    ['vat.option-partial', { confirmations: [{ year: VAT_CASE_YEAR, answer: 'partial', areaM2: 40, confirmedOn: `${VAT_CASE_YEAR}-01-10` }] }, /UStAE 9\.1 Abs\. 6/],
    ['vat.not-agreed', { vat: optedFrom('2020-01', { onTop: 'no', amountsBasis: 'gross' }) }, /BGH XII ZR 29\/24/],
    ['vat.on-top-unknown', { vat: optedFrom('2020-01', { onTop: 'unknown', amountsBasis: 'gross' }) }, /BGH XII ZR 29\/24/],
    ['vat.staffel-convert', { vat: optedFrom('2020-01', { onTop: 'yes', amountsBasis: 'gross' }) }, /BGH XII ZR 29\/24/],
    ['vat.prepayment-unpaid', { unpaid: ['2025-12'] }, /§ 14 Abs\. 5 Satz 2 UStG/],
    ['vat.treatment-changed', { vat: optedFrom('2025-07') }, /Rz\. 24/],
    ['vat.usage-left-option', { vat: ended('2025-07', 'usageLeft') }, /§ 15a UStG/],
  ]
  for (const [code, variant, norm] of table) assert.match(one(settleOption(variant), code).text, norm, code)
})

// ---------- Rechenweg (#316, S1-6b) ----------
test('Rechenweg C3: Zeile des Ladens nennt darin Umsatzsteuer 21,29 € von 53,22 € und netto 112,04 €; Wohnung ohne', () => {
  const item: SnapshotCostItem = { id: 'strom', period: calendarPeriod(VAT_CASE_YEAR), category: 'Allgemeinstrom', description: 'strom', amountCents: 33333, key: 'area', inputVatCents: 5322 }
  const s = settleOption({ items: [item] })
  const row = statementOf(s, 't-laden').rows.find((r) => r.costItemId === 'strom') ?? assert.fail('Zeile fehlt')
  const tail = (row.steps ?? []).slice(-2).map((x) => [x.label, x.value.replace(/ /g, ' ')])
  assert.deepEqual(tail, [['darin Umsatzsteuer', '21,29 € (von 53,22 € auf der Rechnung, im Verhältnis Ihres Anteils)'], ['Ihr Anteil netto', '112,04 €']])
  const w1 = statementOf(s, 't-w1').rows.find((r) => r.costItemId === 'strom') ?? assert.fail('Zeile fehlt')
  assert.ok(!(w1.steps ?? []).some((x) => x.label === 'darin Umsatzsteuer'))
})

// ---------- G4 und G4b: Ende der Umsatzsteuer nach ausgestellter Rechnung (Plan S1-7.2, E10; Spezifikation 3, 5.6, 15.16) ----------

const G4_CTX = {
  landlord: { name: 'Erna Eigen', address: 'Lindenweg 2, 12345 Musterstadt', taxNumber: '12/345/67890', vatId: null, iban: null, smallBusiness: false, paymentDeadlineDays: 30 },
  buyer: { name: 'Laden GmbH', address: 'Hauptstr. 5, 12345 Musterstadt' },
  premises: 'Laden, Hauptstr. 5, 12345 Musterstadt',
  periodStart: `${VAT_CASE_YEAR}-01-01`, periodEnd: `${VAT_CASE_YEAR}-12-31`,
  prepaymentAnswer: 'yes' as const, propertyCode: 'HS4K', parking: false,
}
const OPTED: TenancyVatStep = { from: '2020-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }
const withdrawnFrom = (consentOn: string | null): TenancyVatStep[] =>
  [OPTED, { from: `${VAT_CASE_YEAR}-01`, treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn }]
// Die Rechnung aus C1, wie sie am 15.03. des Folgejahres ausgestellt wurde.
const issuedC1 = () => invoiceModelOf(statementOf(settleOption(), 't-laden'), G4_CTX, 'HS4K-B-2025-M7K3-20260315093012', '2026-03-15', null)

test('G4 Rücknahme der Option nach ausgestellter Rechnung: ohne Zustimmung keine Berichtigung, vat.option-withdrawn nennt 437,00 und die drei Schritte', () => {
  const prev = issuedC1()
  assert.equal(prev.charge.outputVatCents, 43700)
  const vat = withdrawnFrom(null)
  const st = statementOf(settleOption({ vat }), 't-laden')
  assert.equal(chargeOfShop(settleOption({ vat })).costsCents, 250400, 'ohne Option trägt der Laden brutto wie in D')
  const plan = correctionPlan(prev, st, { vat, vatConfirmations: [] })
  assert.equal(plan.action, 'blocked')
  const notice = plan.action === 'blocked' ? plan.notices[0] : assert.fail('keine Sperre')
  assert.equal(notice.code, 'vat.option-withdrawn')
  assert.equal(notice.level, 'warning')
  assert.match(notice.text, /437,00 €/)
  assert.match(notice.text, /HS4K-B-2025-M7K3-20260315093012/)
  assert.match(notice.text, /§ 14c Abs\. 1 Satz 3/)
  assert.match(notice.text, /Vorsteuer/)
  assert.match(notice.text, /schriftlich/)
  assert.match(notice.text, /Zustimmung/)
  assert.deepEqual(standingNotices(prev, st, { vat, vatConfirmations: [] }).map((n) => n.code), ['vat.option-withdrawn'])
})

test('G4: W1 korrigierbar, für den Laden keine Berichtigung, solange die Zustimmung fehlt; unverändert bleibt die Rechnung', () => {
  const prev = issuedC1()
  // W1 ändert sich, der Laden nicht: keine neue Rechnung für ihn
  assert.deepEqual(correctionPlan(prev, statementOf(settleOption(), 't-laden'), { vat: [OPTED], vatConfirmations: [] }), { action: 'keep' })
})

test('G4 nach Zustimmung (consentOn 2027-09-01): Berichtigung K ohne Steuer, costsCents 250400, reason withdrawn, EN 16931 ohne Verletzung', () => {
  const prev = issuedC1()
  const vat = withdrawnFrom('2027-09-01')
  const st = statementOf(settleOption({ vat }), 't-laden')
  const plan = correctionPlan(prev, st, { vat, vatConfirmations: [] })
  assert.deepEqual(plan, { action: 'issue', reason: 'withdrawn' })
  const k = invoiceModelOf(st, G4_CTX, 'HS4K-K-2025-M7K3-20270915093012', '2027-09-15', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'withdrawn', eInvoice: prev.eInvoice })
  assert.deepEqual([k.kind, k.reason, k.charge.costsCents, k.charge.outputVatCents, k.eInvoice], ['K', 'withdrawn', 250400, 0, true])
  const cii = toCii(k)
  assert.equal(cii.typeCode, '384')
  assert.deepEqual(cii.precedingInvoice, { number: prev.number, date: '2026-03-15' })
  assert.deepEqual(en16931Violations(cii), [])
  assert.ok(cii.notes.some((n) => n.includes(`Berichtigung der Rechnung Nr. ${prev.number} vom 15.03.2026`)), cii.notes.join(' | '))
  assert.deepEqual(standingNotices(prev, st, { vat, vatConfirmations: [] }).map((n) => n.code), [], 'mit Zustimmung keine Warnung mehr')
})

// V2: Die Berichtigung K setzt die Vorauszahlungen mit dem Entgelt ohne Steuer ab (2.400,00 €, zahlbar 104,00 €); die
// 456,00 € Steuer aus den Vorauszahlungen gehen über das Mietkonto als Guthaben zurück (Soll ohne Steuer). Weil die
// Steuerschuld nur entfällt, wenn auch die Rechnung über die Vorauszahlungen berichtigt wird (UStAE 9.1 Abs. 4 Satz 2,
// 14c.1 Abs. 11; Mietvertrag als Dauerrechnung), nennt BT-22 diesen Ausweis und die Erstattung (UStAE 14c.1 Abs. 5
// Satz 4, Abs. 7 Satz 3).
test('G4 V2: Berichtigung K setzt 2.400,00 € ohne Steuer ab, zahlbar 104,00 €; BT-22 berichtigt die 456,00 € aus den Vorauszahlungen', () => {
  const prev = issuedC1()
  assert.deepEqual([prev.charge.prepayment.grossCents, prev.charge.prepayment.vatCents], [285600, 45600])
  assert.ok(!toCii(prev).notes.some((n) => n.includes('erstattet')), 'die Rechnung B erstattet nichts')
  const vat = withdrawnFrom('2027-09-01')
  const st = statementOf(settleOption({ vat }), 't-laden')
  const k = invoiceModelOf(st, G4_CTX, 'HS4K-K-2025-M7K3-20270915093012', '2027-09-15', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'withdrawn', eInvoice: prev.eInvoice, prev })
  const cii = toCii(k)
  assert.deepEqual([cii.totals.prepaid, cii.totals.payable, cii.totals.tax], [240000, 10400, 0])
  const note = cii.notes.find((n) => n.includes('456,00 €')) ?? assert.fail(cii.notes.join(' | '))
  assert.match(note, /Vorauszahlungen/)
  assert.match(note, /berichtigt/)
  assert.match(note, /erstattet bzw\. im Mietkonto gutgeschrieben/)
  assert.match(note, /§ 14c Abs\. 1 UStG/)
  assert.deepEqual(en16931Violations(cii), [])
  // Wegfall beim Mieter ebenso; eine Berichtigung ohne geänderte Steuer der Vorauszahlungen nennt nichts.
  const confirmations = [{ year: VAT_CASE_YEAR, answer: 'no' as const, areaM2: null, confirmedOn: '2026-05-02' }]
  const kb = invoiceModelOf(statementOf(settleOption({ confirmations }), 't-laden'), G4_CTX, 'HS4K-K-2025-M7K3-20260601093012', '2026-06-01', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'usageLeft', eInvoice: true, prev })
  assert.ok(toCii(kb).notes.some((n) => n.includes('456,00 €') && n.includes('erstattet')), toCii(kb).notes.join(' | '))
  const kr = invoiceModelOf(statementOf(settleOption(), 't-laden'), G4_CTX, 'HS4K-K-2025-M7K3-20260601093012', '2026-06-01', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'reopen', eInvoice: true, prev })
  assert.ok(!toCii(kr).notes.some((n) => n.includes('erstattet')), toCii(kr).notes.join(' | '))
})

test('G4b Wegfall beim Mieter: Antwort „Nein“ für das Jahr, Berichtigung sofort angeboten (reason usageLeft)', () => {
  const prev = issuedC1()
  const confirmations = [{ year: VAT_CASE_YEAR, answer: 'no' as const, areaM2: null, confirmedOn: '2026-05-02' }]
  const st = statementOf(settleOption({ confirmations }), 't-laden')
  assert.equal(st.charge?.outputVatCents, 0)
  assert.ok(settleOption({ confirmations }).notices.some((n) => n.code === 'vat.option-refused'))
  assert.deepEqual(correctionPlan(prev, st, { vat: [OPTED], vatConfirmations: confirmations }), { action: 'issue', reason: 'usageLeft' })
  // Der abgeschlossene Stand trägt noch die Steuer: angeboten wird die Berichtigung, ohne Zustimmung
  const offer = standingNotices(prev, statementOf(settleOption(), 't-laden'), { vat: [OPTED], vatConfirmations: confirmations })
  assert.deepEqual(offer.map((n) => n.code), ['vat.option-refused'])
  assert.match(offer[0].text, /§ 14c Abs\. 1 Satz 2/)
  assert.match(offer[0].text, /wieder und schließen Sie sie neu ab/)
})

// Durchsicht B4: Monate außerhalb von Beginn und Ende des Mietverhältnisses verlieren ihre Steuer nicht durch ein Ende der
// Option, sondern weil es sie für dieses Mietverhältnis nicht gibt (korrigierter Einzug, Steuerbeginn mitgezogen). Sie
// zählen als „andere Änderung“: Berichtigung mit `reopen`, keine Sperre und keine Frage nach dem Grund.
const YEAR_MONTHS = Array.from({ length: 12 }, (_, i) => `${VAT_CASE_YEAR}-${String(i + 1).padStart(2, '0')}`)
const issuedWithMonths = () => invoiceModelOf(statementOf(settleOption(), 't-laden'), G4_CTX, 'HS4K-B-2025-M7K3-20260315093012', '2026-03-15', null, 'B', { taxMonths: YEAR_MONTHS })
const changed = () => statementOf(settleOption({ vat: withdrawnFrom('2027-09-01') }), 't-laden')

test('B4: Einzug von Januar auf März berichtigt (Steuerbeginn mitgezogen): Januar und Februar zählen als andere Änderung, Berichtigung reopen', () => {
  const vat = [{ ...OPTED, from: `${VAT_CASE_YEAR}-03` }]
  const plan = correctionPlan(issuedWithMonths(), changed(), { vat, vatConfirmations: [], start: `${VAT_CASE_YEAR}-03-01`, end: null }, new Set(YEAR_MONTHS.slice(2)))
  assert.deepEqual(plan, { action: 'issue', reason: 'reopen' })
  // Im Mietverhältnis ohne Grund weiter die Sperre (R1).
  const inside = correctionPlan(issuedWithMonths(), changed(), { vat, vatConfirmations: [], start: `${VAT_CASE_YEAR - 1}-01-01`, end: null }, new Set(YEAR_MONTHS.slice(2)))
  assert.equal(inside.action, 'blocked')
  // Auszug vorverlegt: Monate nach dem Ende ebenso.
  const out = correctionPlan(issuedWithMonths(), changed(), { vat: [OPTED, { ...OPTED, from: `${VAT_CASE_YEAR}-11`, treatment: 'exempt', onTop: 'no', endReason: null }], vatConfirmations: [], start: '2020-01-01', end: `${VAT_CASE_YEAR}-10-31` }, new Set(YEAR_MONTHS.slice(0, 10)))
  assert.deepEqual(out, { action: 'issue', reason: 'reopen' })
})

// Durchsicht B5: Die Antwort „Nein“ gilt wie in `vatTreatmentAt` auch für spätere Jahre ohne eigene Antwort
// (`confirmationFor`). „Teilweise“ (§ 9 Abs. 2 Satz 1 UStG: Verzicht nur, „soweit“ der Mieter die Räume für Umsätze mit
// Vorsteuerabzug nutzt; Teiloption, UStAE 9.1 Abs. 6) heißt Wegfall nur für einen Anteil; Stufe 1 rechnet den Anteil nicht
// (der Monat fällt ganz auf steuerfrei zurück, `option-partial`). Eine Berichtigung auf 0 € Steuer wiese zu wenig aus;
// Mietfuchs berichtigt deshalb nicht und sagt es.
test('B5: „Nein“ aus dem Vorjahr gilt weiter (usageLeft); „teilweise“ sperrt die Berichtigung mit Satz', () => {
  const prev = issuedWithMonths()
  const noBefore = [{ year: VAT_CASE_YEAR - 1, answer: 'no' as const, areaM2: null, confirmedOn: '2025-01-10' }]
  assert.deepEqual(correctionPlan(prev, changed(), { vat: [OPTED], vatConfirmations: noBefore, start: '2020-01-01', end: null }, new Set()), { action: 'issue', reason: 'usageLeft' })
  const partial = [{ year: VAT_CASE_YEAR, answer: 'partial' as const, areaM2: 40, confirmedOn: '2026-05-02' }]
  const plan = correctionPlan(prev, changed(), { vat: [OPTED], vatConfirmations: partial, start: '2020-01-01', end: null }, new Set())
  const notice = plan.action === 'blocked' ? plan.notices[0] : assert.fail(`keine Sperre: ${JSON.stringify(plan)}`)
  assert.equal(notice.code, 'vat.option-partial-correction')
  assert.match(notice.text, /HS4K-B-2025-M7K3-20260315093012/)
  assert.match(notice.text, /§ 9 Abs\. 2/)
  assert.match(notice.text, /§ 14c Abs\. 1 Satz 2/)
  assert.deepEqual(standingNotices(prev, statementOf(settleOption(), 't-laden'), { vat: [OPTED], vatConfirmations: partial }).map((n) => n.code), ['vat.option-partial-correction'])
  // „Nein“ aus dem Vorjahr bietet die Berichtigung auch im abgeschlossenen Stand an (wie `vatTreatmentAt`).
  assert.deepEqual(standingNotices(prev, statementOf(settleOption(), 't-laden'), { vat: [OPTED], vatConfirmations: noBefore }).map((n) => n.code), ['vat.option-refused'])
})

// Durchsicht F1: Endet die Option mitten im Zeitraum (Rücknahme mit Zustimmung ab Juli), trägt die Berichtigung für Januar
// bis Juni weiter Steuer, auch in den Vorauszahlungen. Der Satz zur Erstattung nennt dann die Monate, im Brief und in BT-22
// gleich; ohne verbleibende Steuer in den Vorauszahlungen bleibt er, wie er war.
test('F1: Rücknahme ab Juli: BT-22 und Brief nennen die Vorauszahlungen ab Juli 2025, EN 16931 ohne Verletzung', () => {
  const prev = issuedWithMonths()
  const vat: TenancyVatStep[] = [OPTED, { from: `${VAT_CASE_YEAR}-07`, treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason: 'withdrawn', consentOn: '2027-09-01' }]
  const st = statementOf(settleOption({ vat }), 't-laden')
  const k = invoiceModelOf(st, G4_CTX, 'HS4K-K-2025-M7K3-20270915093012', '2027-09-15', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'withdrawn', eInvoice: true, prev, taxMonths: YEAR_MONTHS.slice(0, 6) })
  assert.ok(k.charge.prepayment.vatCents > 0, 'Januar bis Juni tragen weiter Steuer')
  const refund = k.prepaymentVatRefundCents ?? assert.fail('keine Erstattung')
  assert.equal(refund, prev.charge.prepayment.vatCents - k.charge.prepayment.vatCents)
  const cii = toCii(k)
  assert.deepEqual(en16931Violations(cii), [])
  const note = cii.notes.find((n) => n.includes('§ 14c Abs. 1 UStG') && n.includes('Vorauszahlungen')) ?? assert.fail(cii.notes.join(' | '))
  assert.match(note, /in den Vorauszahlungen ab Juli 2025 ausgewiesene/)
  assert.doesNotMatch(note, /01\.01\.2025 bis 31\.12\.2025/)
  const paragraph = correctionParagraph({ number: k.number, corrects: prev.number, correctsOn: prev.issuedOn, issuedOn: k.issuedOn, reason: 'withdrawn', previousBalanceCents: 11900, prepaymentVatRefundCents: refund, prepaymentVatRefundSpan: refundSpanOf(k) }, st.balanceCents)
  assert.match(paragraph, /Ihre Vorauszahlungen ab Juli 2025 sind deshalb ohne Umsatzsteuer abgesetzt/)
  // Ohne verbleibende Steuer in den Vorauszahlungen: wie bisher, ohne Monate.
  const full = invoiceModelOf(statementOf(settleOption({ vat: withdrawnFrom('2027-09-01') }), 't-laden'), G4_CTX, 'HS4K-K-2025-M7K3-20270915093013', '2027-09-15', { number: prev.number, date: prev.issuedOn }, 'K', { reason: 'withdrawn', eInvoice: true, prev, taxMonths: [] })
  assert.equal(refundSpanOf(full), null)
  assert.ok(toCii(full).notes.some((n) => n.includes('Vorauszahlungen für 01.01.2025 bis 31.12.2025')))
})

// Durchsicht 1: Die Monate der Erstattung stehen im Modell, sobald die Monate der berichtigten Rechnung bekannt sind, auch
// wenn die K keine Steuer mehr trägt. Trug die Rechnung nur Juli bis Dezember Steuer (Option ab Juli) und nimmt die K alles
// zurück, nennt BT-22 „ab Juli 2025“, nicht den ganzen Zeitraum.
const exemptFrom = (from: string, endReason: 'withdrawn' | 'misentered', consentOn = '2027-09-01'): TenancyVatStep =>
  ({ from, treatment: 'exempt', onTop: 'no', amountsBasis: 'net', optedAreaM2: null, endReason, consentOn })
const K_NUMBER = 'HS4K-K-2025-M7K3-20270915093012'
const issueK = (prev: ReturnType<typeof issuedC1>, vat: TenancyVatStep[], reason: 'withdrawn' | 'misentered', taxMonths: readonly string[]) =>
  invoiceModelOf(statementOf(settleOption({ vat }), 't-laden'), G4_CTX, K_NUMBER, '2027-09-15', { number: prev.number, date: prev.issuedOn }, 'K', { reason, eInvoice: true, prev, taxMonths })
const refundNote = (m: ReturnType<typeof issuedC1>): string => toCii(m).notes.find((n) => n.includes('§ 14c Abs. 1 UStG') && n.includes('Vorauszahlungen')) ?? assert.fail(toCii(m).notes.join(' | '))

test('Monate der Erstattung (Durchsicht 1): Option ab Juli, Rücknahme ganz: BT-22 und Brief nennen ab Juli 2025, nicht den ganzen Zeitraum', () => {
  const july = [{ ...OPTED, from: `${VAT_CASE_YEAR}-07` }]
  const prev = invoiceModelOf(statementOf(settleOption({ vat: july }), 't-laden'), G4_CTX, 'HS4K-B-2025-M7K3-20260315093012', '2026-03-15', null, 'B', { taxMonths: YEAR_MONTHS.slice(6) })
  assert.ok(prev.charge.prepayment.vatCents > 0)
  const k = issueK(prev, [exemptFrom(`${VAT_CASE_YEAR}-07`, 'withdrawn')], 'withdrawn', [])
  assert.equal(k.charge.prepayment.vatCents, 0)
  assert.equal(k.prepaymentVatRefundCents, prev.charge.prepayment.vatCents)
  assert.deepEqual(k.prepaymentVatRefundMonths, YEAR_MONTHS.slice(6))
  assert.equal(refundSpanOf(k), 'ab Juli 2025')
  assert.match(refundNote(k), /in den Vorauszahlungen ab Juli 2025 ausgewiesene/)
  assert.deepEqual(en16931Violations(toCii(k)), [])
})

// Durchsicht 2: Ohne bekannte Monate (älteres Modell ohne `taxMonths`) und mit Steuer, die in der K bleibt: Der Brief bleibt
// beim Satz ohne Monate, BT-22 sagt, welche Monate gemeint sind, ohne sie zu kennen.
test('Monate der Erstattung (Durchsicht 2): Monate unbekannt, K trägt weiter Steuer: Brief ohne Monate, BT-22 mit den Monaten ohne Umsatzsteuer', () => {
  const { taxMonths: _drop, ...prev } = issuedWithMonths()
  const k = issueK(prev, [OPTED, exemptFrom(`${VAT_CASE_YEAR}-07`, 'withdrawn')], 'withdrawn', YEAR_MONTHS.slice(0, 6))
  assert.ok(k.charge.prepayment.vatCents > 0)
  assert.equal(refundSpanOf(k), null)
  assert.match(refundNote(k), /in den Vorauszahlungen für die Monate, in denen keine Umsatzsteuer mehr anfällt, ausgewiesene/)
  const paragraph = correctionParagraph({ number: K_NUMBER, corrects: prev.number, correctsOn: prev.issuedOn, issuedOn: k.issuedOn, reason: 'withdrawn', previousBalanceCents: 11900, prepaymentVatRefundCents: k.prepaymentVatRefundCents ?? 0, prepaymentVatRefundSpan: refundSpanOf(k) }, 0)
  assert.match(paragraph, / Ihre Vorauszahlungen sind deshalb ohne Umsatzsteuer abgesetzt;/)
  assert.doesNotMatch(paragraph, /Monate ohne Umsatzsteuer/)
})

// Durchsicht 7: `correctionPlan` lässt eine K mit Grund zu, die zugleich Monate mit Steuer gewinnt (falsch eingetragen
// Januar bis März, dafür trägt jetzt Juli bis Dezember Steuer, die B noch nicht hatte). Betrag (Differenz der Steuer der
// Vorauszahlungen) und weggefallene Monate passen dann nicht zusammen: Der Satz nennt keine Monate.
test('Monate der Erstattung (Durchsicht 7): K mit Grund, die zugleich Monate gewinnt: zulässig, Satz ohne Monate', () => {
  const prev = { ...issuedWithMonths(), taxMonths: YEAR_MONTHS.slice(0, 6) }
  const vat = [exemptFrom(`${VAT_CASE_YEAR}-01`, 'misentered'), { ...OPTED, from: `${VAT_CASE_YEAR}-04` }]
  const st = statementOf(settleOption({ vat }), 't-laden')
  const now = YEAR_MONTHS.slice(3)
  assert.deepEqual(correctionPlan(prev, st, { vat, vatConfirmations: [], start: '2020-01-01', end: null }, new Set(now)), { action: 'issue', reason: 'misentered' })
  const k = issueK(prev, vat, 'misentered', now)
  assert.ok((k.prepaymentVatRefundCents ?? 0) > 0)
  assert.deepEqual(k.prepaymentVatRefundMonths, [], 'gewonnene Monate: keine Monate im Satz')
  assert.equal(refundSpanOf(k), null)
  assert.match(refundNote(k), /für die Monate, in denen keine Umsatzsteuer mehr anfällt/)
  assert.match(refundNote(k), /UStAE 14c\.1 Abs\. 5 Satz 4/)
})

// Durchsicht 8: falsch eingetragen mit Monaten: der Satz nennt die Monate und, dass die Berichtigung erst mit der Rückzahlung wirkt.
test('Monate der Erstattung (Durchsicht 8): falsch eingetragen Januar bis März: BT-22 nennt die Monate und die Rückzahlung', () => {
  const prev = issuedWithMonths()
  const k = issueK(prev, [exemptFrom(`${VAT_CASE_YEAR}-01`, 'misentered'), { ...OPTED, from: `${VAT_CASE_YEAR}-04` }], 'misentered', YEAR_MONTHS.slice(3))
  assert.equal(refundSpanOf(k), 'für Januar bis März 2025')
  const note = refundNote(k)
  assert.match(note, /in den Vorauszahlungen für Januar bis März 2025 ausgewiesene/)
  assert.match(note, /UStAE 14c\.1 Abs\. 5 Satz 4/)
})

// Durchsicht 3 und 8: Die Monate als Text.
test('Monate der Erstattung (Durchsicht 3, 8): refundSpanText: Spanne mitten im Zeitraum, mehrere Lücken in einem Jahr, Jahreswechsel, Rückfall', () => {
  assert.equal(refundSpanText(['2025-03', '2025-04', '2025-05'], '2025-01-01', '2025-12-31'), 'für März bis Mai 2025')
  assert.equal(refundSpanText(['2025-02', '2025-04', '2025-05', '2025-08'], '2025-01-01', '2025-12-31'), 'für Februar, April bis Mai und August 2025')
  assert.equal(refundSpanText(['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12'], '2025-01-01', '2025-12-31'), 'ab Juli 2025')
  // Heizperiode Juli bis Juni: Spannen über den Jahreswechsel tragen ihr Jahr je Spanne.
  assert.equal(refundSpanText(['2025-11', '2025-12', '2026-01', '2026-02'], '2025-07-01', '2026-06-30'), 'für November 2025 bis Februar 2026')
  assert.equal(refundSpanText(['2025-08', '2026-03', '2026-04', '2026-05', '2026-06'], '2025-07-01', '2026-06-30'), 'für August 2025 und März 2026 bis Juni 2026')
  assert.equal(refundSpanText(['2026-03', '2026-04', '2026-05', '2026-06'], '2025-07-01', '2026-06-30'), 'ab März 2026')
  assert.equal(refundSpanText([], '2025-01-01', '2025-12-31'), null)
})

// Integrationsdurchsicht Geld S1-10, M1: „Gezahlte ansetzen“ (#790) setzt die Steuer im tatsächlich Gezahlten ab
// (`vatInPaid` je Teil der Tilgung, chronologisch bis zur Höhe der Korrektur); nur ein Rest über dem Gezahlten zählt
// anteilig nach dem offenen Soll.
const H1 = ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06']
const H2 = ['2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12']
test('M1 G1: Juli bis Dezember offen, Korrektur 1.200,00 (gezahlt ohne Steuer): abgesetzt 0,00 Steuer', () => {
  const c = chargeOfShop(settleOption({ vat: optedFrom('2025-07'), unpaid: H2, override: 120000 }))
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents, c.prepayment.openVatCents], [120000, 0, 0])
})

test('M1 G1: Januar bis Juni offen, Korrektur 1.428,00 (gezahlt mit Steuer): abgesetzt 228,00 Steuer', () => {
  const c = chargeOfShop(settleOption({ vat: optedFrom('2025-07'), unpaid: H1, override: 142800 }))
  assert.deepEqual([c.prepayment.grossCents, c.prepayment.vatCents], [142800, 22800])
})

test('M1 G1: Korrektur über dem Gezahlten: der Rest zählt anteilig nach dem offenen Soll', () => {
  // Gezahlt 1.200,00 ohne Steuer, offen 1.428,00 mit 228,00; Korrektur 1.914,00 = 1.200,00 + 714,00 → 114,00
  const c = chargeOfShop(settleOption({ vat: optedFrom('2025-07'), unpaid: H2, override: 191400 }))
  assert.equal(c.prepayment.vatCents, 11400)
  // Unter dem Gezahlten: chronologisch, der angebrochene Monat anteilig (Juli, August, halber September: 95,00)
  assert.equal(chargeOfShop(settleOption({ vat: optedFrom('2025-07'), unpaid: H1, override: 59500 })).prepayment.vatCents, 9500)
})

test('M1: Korrektur gleich dem Gezahlten setzt die Steuer des Mietkontos ab, auch bei Satzwechsel und zuzüglich/enthalten', () => {
  const variants: OptionVariant[] = [
    { vat: optedFrom('2025-07'), unpaid: H1 },
    { year: 2020, unpaid: ['2020-02', '2020-08', '2020-09'] },
    { vat: [...optedFrom('2025-01'), ...optedFrom('2025-07', { onTop: 'no', amountsBasis: 'gross' })], unpaid: ['2025-03', '2025-10'] },
  ]
  for (const o of variants) {
    const year = o.year ?? VAT_CASE_YEAR
    const snap = snapshotOf(caseCOption(o), year)
    const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't-laden') ?? assert.fail('Zeile des Ladens fehlt')
    const paid = row.paidYearCents
    const c = chargeOfShop(computeSettlement(snapshotOf(caseCOption({ ...o, override: paid }), year)))
    assert.equal(c.prepayment.vatCents, row.paidVatCents ?? assert.fail('paidVatCents fehlt'), JSON.stringify(o))
  }
})

// Durchsicht S3: Der Kopf eines Gewerbe-Mieters trägt seine Beschriftungen im Stand; Wohnungen bekommen kein Feld.
test('S3: Beschriftungen des Kopfs nur beim Laden, eingefroren mit dem Stand', () => {
  const s = settle(true)
  assert.deepEqual(statementOf(s, 't-laden').headLabels, { unit: 'Gewerbeeinheit', area: 'Fläche', persons: statementOf(s, 't-laden').rows.some((r) => r.key === 'persons') })
  assert.equal(statementOf(s, 't-w1').headLabels, undefined)
})

// #890: Stellplatz mit Umsatzsteuer (Stufe `parking`, § 4 Nr. 12 Satz 2 UStG). Regelbesteuert rechnet er wie die Option
// (Fall C1, dieselben Zahlen, ohne Frage nach der Nutzung); beim Kleinunternehmer ohne Steuer und ohne Rückfall (§ 19
// UStG), die Abrechnung wie Fall D. Mietkonto und Abrechnung sehen dieselbe Steuer.
const parkingFrom = (from: string): TenancyVatStep[] => optedFrom(from, { treatment: 'parking' })
const asParking = (o: OptionVariant) => {
  const source = caseCOption({ ...o, vat: o.vat ?? parkingFrom('2020-01'), kind: 'stellplatz' })
  return snapshotOf({ ...source, units: source.units.map((u) => (u.id === 'laden' ? { ...u, kind: 'stellplatz' as const } : u)) }, VAT_CASE_YEAR)
}
test('#890: Stellplatz regelbesteuert wie Fall C1: netto 2.300,00, Steuer 437,00, Guthaben 119,00', () => {
  const snap = asParking({ confirmations: [{ year: VAT_CASE_YEAR, answer: 'no', areaM2: null, confirmedOn: '2025-01-05' }] })
  const s = computeSettlement(snap)
  const c = chargeOfShop(s)
  assert.deepEqual([c.netCents, c.outputVatCents, c.costsCents], [230000, 43700, 273700])
  assert.deepEqual([c.prepayment.netCents, c.prepayment.vatCents, c.prepayment.grossCents], [240000, 45600, 285600])
  assert.deepEqual([c.balance.grossCents, c.balance.netCents, c.balance.vatCents], [11900, 10000, 1900])
  assert.deepEqual(chargeInvariantProblems({ ...statementOf(s, 't-laden'), charge: c }), [])
  // Die Antwort „Nein“ zur Nutzung gehört zur Option und ändert beim Stellplatz nichts.
  const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't-laden') ?? assert.fail('Zeile fehlt')
  assert.deepEqual(row.months.map((m) => m.sollCents), Array.from({ length: 12 }, () => 23800))
  assert.equal(row.paidVatCents, c.prepayment.vatCents)
  assert.ok(!(s.notices ?? []).some((n) => n.code.startsWith('vat.option')), 'kein Hinweis zur Option')
})

test('#890: Stellplatz beim Kleinunternehmer: keine Steuer, kein Rückfall, Abrechnung wie Fall D', () => {
  const snap = asParking({ status: 'smallBusiness' })
  const s = computeSettlement(snap)
  const st = statementOf(s, 't-laden')
  assert.equal(st.charge?.outputVatCents ?? 0, 0)
  assert.equal(st.balanceCents, -10400, 'wie Fall D')
  const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't-laden') ?? assert.fail('Zeile fehlt')
  assert.deepEqual(row.months.map((m) => m.sollCents), Array.from({ length: 12 }, () => 20000))
  assert.ok(!(s.notices ?? []).some((n) => n.code === 'vat.option-small-business' || n.code === 'vat.status-missing'), 'kein Rückfall')
})

// Durchsicht M1: Wird die Einheit eines Stellplatzes mit Umsatzsteuer umgestellt (hier Wohnung), bleibt die Stufe stehen,
// gerechnet wird aber ohne Steuer, mit bezifferter Warnung am Mietverhältnis und derselben Zahl im Mietkonto.
test('#890 M1: Stufe parking an einer Wohnung: ohne Steuer, Warnung mit 437,00 €, Mietkonto nennt 456,00 €', () => {
  const source = caseCOption({ vat: parkingFrom('2020-01'), kind: 'wohnung' })
  const snap = snapshotOf({ ...source, units: source.units.map((u) => (u.id === 'laden' ? { ...u, kind: 'wohnung' as const } : u)) }, VAT_CASE_YEAR)
  const s = computeSettlement(snap)
  assert.equal(chargeOfShop(s).outputVatCents, 0)
  const n = one(s, 'vat.parking-not-parking')
  assert.equal(n.level, 'warning')
  assert.deepEqual(n.subject, { kind: 'tenancy', id: 't-laden' })
  assert.match(n.text, /437,00 €/)
  assert.match(n.text, /keine Stellplatz-Einheit/)
  assert.match(n.text, /„Was ist diese Einheit\?“/)
  assert.match(n.text, /§ 4 Nr\. 12/)
  assert.deepEqual(noticesOf(s, 'vat.option-on-home'), [])
  const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't-laden') ?? assert.fail('Zeile fehlt')
  assert.deepEqual(row.months.map((m) => m.sollCents), Array.from({ length: 12 }, () => 20000))
  assert.deepEqual(row.vatParkingNotParking, { months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], vatCents: 45600 })
})

// Durchsicht S1: Endet die Steuer eines Stellplatzes (Grund `usageLeft` oder Umbau weg vom Stellplatz), nennt die Abrechnung
// § 15a UStG wie bei der Option, mit eigenem Text ohne § 9 Abs. 2.
test('#890 S1: Stellplatz mit Umsatzsteuer endet im Zeitraum: Hinweis zu § 15a mit eigenem Text', () => {
  const parkingEnded = [...parkingFrom('2020-01'), { from: '2025-07', treatment: 'exempt' as const, onTop: 'no' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: 'usageLeft' as const, consentOn: null }]
  const n = one(computeSettlement(asParking({ vat: parkingEnded })), 'vat.usage-left-option')
  assert.match(n.text, /Stellplatz/)
  assert.match(n.text, /§ 15a UStG/)
  assert.doesNotMatch(n.text, /§ 9/)
  const moved = caseCOption({ vat: parkingFrom('2020-01'), kind: 'stellplatz', kindFrom: { month: '2025-07', kind: 'wohnung' } })
  assert.equal(noticesOf(computeSettlement(snapshotOf(moved, VAT_CASE_YEAR)), 'vat.usage-left-option').length, 1)
  const contractEnd = [...parkingFrom('2020-01'), { ...parkingEnded[1]!, endReason: 'contractEnd' as const }]
  assert.deepEqual(noticesOf(computeSettlement(asParking({ vat: contractEnd })), 'vat.usage-left-option'), [])
})

// #1014: Die Hinweise zur Umsatzsteuer aus invoice.ts kommen gegliedert wie die der Berechnung: Befund, „zu tun“,
// Begründung. Der Text bleibt Wort für Wort (die Erwartungen unten sind der Wortlaut vor #1014); der Wächter in
// `checkedParts` prüft jeden Hinweis unter Test, hier steht, dass jeder Code Teile trägt, die genau seine Sätze sind.
const ownSentences = (t: string | undefined) => (t ? sentences(t).map((x) => x.trim()) : [])
function assertVatParts(n: Notice | undefined, todo: string | null): Notice {
  if (!n) return assert.fail('kein Hinweis')
  assert.ok(n.finding && n.finding.trim() !== '', `${n.code}: kein Befund`)
  assert.equal(hasMarks(JSON.stringify(n)), false, `${n.code}: Marke im Hinweis`)
  assert.deepEqual([...ownSentences(n.finding), ...ownSentences(n.todo), ...ownSentences(n.reason)].sort(), ownSentences(n.text).sort(), `${n.code}: andere Sätze als im Text`)
  assert.equal(n.todo ?? null, todo, `${n.code}: zu tun`)
  return n
}

test('#1014: Hinweise zur Umsatzsteuer gegliedert, Wortlaut unverändert', () => {
  const shop = statementOf(settleOption(), 't-laden')
  const S = 'Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.'
  const ctx = (over: Partial<InvoiceContext> = {}, landlord: Partial<InvoiceContext['landlord']> = {}): InvoiceContext => ({ ...G4_CTX, ...over, landlord: { ...G4_CTX.landlord, ...landlord } })

  const [missing] = invoiceBlockers(shop, ctx({}, { taxNumber: null, vatId: null }))
  assertVatParts(missing, 'Der Abschluss gilt trotzdem; ausstellen können Sie die Rechnung danach auf der Seite Abrechnung.')
  assert.equal(missing?.text, 't-laden: Rechnung noch nicht ausgestellt: Es fehlt Ihre Steuernummer oder USt-IdNr. (Einstellungen oder Objekt). Eine Rechnung braucht diese Angaben (§ 14 Abs. 4 Nr. 1 und 2 UStG). Der Abschluss gilt trotzdem; ausstellen können Sie die Rechnung danach auf der Seite Abrechnung.')

  const [parking] = invoiceBlockers(shop, ctx({ parking: true }))
  assertVatParts(parking, 'Bitte stellen Sie die Rechnung selbst aus oder fragen Sie Ihren Steuerberater.')
  assert.equal(parking?.text, 't-laden: Rechnung noch nicht ausgestellt: Für einen Stellplatz mit Umsatzsteuer hängen Form und Inhalt der Rechnung davon ab, ob der Mieter ihn als Unternehmer mietet (§ 14 Abs. 2 Satz 2 und § 14 Abs. 4 Satz 1 Nr. 9 UStG). Diese Angabe kann Mietfuchs noch nicht erfassen. Bitte stellen Sie die Rechnung selbst aus oder fragen Sie Ihren Steuerberater.')

  const [unknown] = invoiceBlockers(shop, ctx({ prepaymentAnswer: 'unknown' }))
  assertVatParts(unknown, 'Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.')
  assert.equal(unknown?.text, 't-laden: Rechnung noch nicht ausgestellt: Ob die Vorauszahlungen schon mit Umsatzsteuer in Rechnung gestellt sind (etwa im Mietvertrag mit festem Betrag und ausgewiesener Steuer), ist mit „Weiß ich nicht“ beantwortet. Davon hängt ab, wie die Rechnung die Vorauszahlungen absetzt (§ 14 Abs. 5 Satz 2 UStG). Bitte sehen Sie im Mietvertrag nach oder fragen Sie Ihren Steuerberater.')

  const violations = assertVatParts(violationsNotice(shop, ['BR-CO-15', 'BR-S-08']), 'Bitte prüfen Sie die Angaben zur Umsatzsteuer am Mietverhältnis.')
  assert.equal(violations.code, 'vat.invoice-data-missing')
  assert.equal(violations.text, 't-laden: Rechnung noch nicht ausgestellt: Die E-Rechnung verletzte die Regeln BR-CO-15, BR-S-08 der EN 16931. Bitte prüfen Sie die Angaben zur Umsatzsteuer am Mietverhältnis.')

  // Die Berichtigung, die noch aussteht, nennt die Sperren dahinter; jede beginnt wieder mit ihrem Befund.
  // Zwei Sperren: Jede bringt ihren Befund und ihr „zu tun“ mit.
  const named = { ...shop, tenantName: 'Laden GmbH' }
  const blockers = invoiceBlockers(named, ctx({ parking: true }, { taxNumber: null, vatId: null }), true)
  assert.equal(blockers.length, 2)
  const head = 'Laden GmbH: Die Abrechnung weicht von der Rechnung Nr. HS4K-B-2025-M7K3-20260315093012 ab; die Berichtigung (UStAE 14.11 Abs. 1) ist noch nicht ausgestellt.'
  const due = assertVatParts(correctionDueNotice(named, 'HS4K-B-2025-M7K3-20260315093012', blockers), blockers.map((n) => n.text).join(' '))
  assert.equal(due.code, 'vat.invoice-correction-due')
  assert.equal(due.text, `${head} ${blockers.map((n) => n.text).join(' ')}`)
  // Durchsicht: Jede Sperre bleibt beisammen (ihr Befund vor ihrem Schritt), als „zu tun“ der Berichtigung.
  assert.equal(due.finding, head)
  assert.equal(due.todo, blockers.map((n) => n.text).join(' '))
  // Auch wenn der Name klein beginnt (für die Satzgrenze kein Satzanfang).
  const small = invoiceBlockers(shop, ctx({ parking: true }, { taxNumber: null, vatId: null }), true)
  const dueSmall = correctionDueNotice(shop, 'N1', small)
  assert.deepEqual([dueSmall.finding, dueSmall.todo], ['t-laden: Die Abrechnung weicht von der Rechnung Nr. N1 ab; die Berichtigung (UStAE 14.11 Abs. 1) ist noch nicht ausgestellt.', small.map((n) => n.text).join(' ')])
  assert.equal(assertVatParts(correctionDueNotice(shop, 'N1', []), null).text, 't-laden: Die Abrechnung weicht von der Rechnung Nr. N1 ab; die Berichtigung (UStAE 14.11 Abs. 1) ist noch nicht ausgestellt.')

  const prev = issuedC1()
  const withdrawnVat = withdrawnFrom(null)
  const withdrawn = standingNotices(prev, statementOf(settleOption({ vat: withdrawnVat }), 't-laden'), { vat: withdrawnVat, vatConfirmations: [] })[0]
  assertVatParts(withdrawn, 'Dafür muss erstens der Mieter die Vorsteuer daraus nicht abgezogen oder an das Finanzamt zurückgezahlt haben, zweitens beantragen Sie die Berichtigung schriftlich beim Finanzamt, drittens stimmt das Finanzamt zu. Tragen Sie dann am Mietverhältnis den Tag der Zustimmung ein; beim nächsten Abschluss stellt Mietfuchs die Berichtigung aus. Bis dahin bleibt die Rechnung maßgeblich, auch wenn Sie die Abrechnung wieder öffnen und neu abschließen. ' + S)
  // Durchsicht: Der Hinweis auf die Steuerberatung steht am Ende des Schritts, nicht zwischen Befund und „Dafür muss …“.
  assert.equal(withdrawn?.finding, `t-laden: Sie haben die Option zur Umsatzsteuer zurückgenommen. Die Rechnung Nr. ${prev.number} vom 15.03.2026 weist 437,00 € Umsatzsteuer aus; diese schulden Sie weiter, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG).`)

  const consentVat = withdrawnFrom('2027-09-01')
  const consent = standingNotices(prev, shop, { vat: consentVat, vatConfirmations: [] })[0]
  assertVatParts(consent, 'Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab: Mietfuchs stellt dann die Berichtigung aus. ' + S)
  assert.equal(consent?.text, `t-laden: Das Finanzamt hat der Berichtigung der Rechnung Nr. ${prev.number} am 01.09.2027 zugestimmt (§ 14c Abs. 1 Satz 3, Abs. 2 Satz 5 UStG). Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab: Mietfuchs stellt dann die Berichtigung aus. ${S}`)

  const refusedConfirmations = [{ year: VAT_CASE_YEAR, answer: 'no' as const, areaM2: null, confirmedOn: '2026-05-02' }]
  const refused = standingNotices(prev, shop, { vat: [OPTED], vatConfirmations: refusedConfirmations })[0]
  assertVatParts(refused, 'Öffnen Sie die Abrechnung wieder und schließen Sie sie neu ab: Mietfuchs stellt dann die Berichtigung aus. ' + S)
  assert.equal(refused?.code, 'vat.option-refused')

  const months = issuedWithMonths()
  const partial = standingNotices(months, shop, { vat: [OPTED], vatConfirmations: [{ year: VAT_CASE_YEAR, answer: 'partial' as const, areaM2: 40, confirmedOn: '2026-05-02' }] })[0]
  assertVatParts(partial, 'Bitte berichtigen Sie sie mit Ihrem Steuerberater. ' + S)
  assert.equal(partial?.code, 'vat.option-partial-correction')

  const endless = correctionPlan(months, changed(), { vat: [{ ...OPTED, from: `${VAT_CASE_YEAR}-03` }], vatConfirmations: [], start: `${VAT_CASE_YEAR - 1}-01-01`, end: null }, new Set(YEAR_MONTHS.slice(2)))
  const endReason = endless.action === 'blocked' ? endless.notices[0] : assert.fail(JSON.stringify(endless))
  assertVatParts(endReason, 'Haben Sie die Option zurückgenommen, schulden Sie die Steuer, bis das Finanzamt der Berichtigung zugestimmt hat (§ 14c Abs. 1 Satz 3, Abs. 2 Sätze 3 bis 5 UStG); tragen Sie dann den Tag der Zustimmung ein. Nutzt der Mieter die Räume nicht mehr für Umsätze mit Vorsteuerabzug, berichtigen Sie ohne Zustimmung (§ 14c Abs. 1 Satz 2, § 17 Abs. 1 UStG). Wählen Sie den Grund am Mietverhältnis unter „Umsatzsteuer“ (Stammdaten). ' + S)
  assert.equal(endReason?.code, 'vat.option-end-reason')

  const misVat: TenancyVatStep[] = [{ ...exemptFrom(`${VAT_CASE_YEAR}-01`, 'misentered'), consentOn: null }, { ...OPTED, from: `${VAT_CASE_YEAR}-04` }]
  const mis = correctionPlan(months, statementOf(settleOption({ vat: misVat }), 't-laden'), { vat: misVat, vatConfirmations: [], start: '2020-01-01', end: null }, new Set(YEAR_MONTHS.slice(3)))
  const misentered = mis.action === 'blocked' ? mis.notices[0] : assert.fail(JSON.stringify(mis))
  assertVatParts(misentered, 'Tragen Sie dann am Mietverhältnis den Tag der Zustimmung ein; beim nächsten Abschluss stellt Mietfuchs die Berichtigung aus. Nutzt der Mieter die Räume nicht für Umsätze mit Vorsteuerabzug, war die Option nicht zulässig; wählen Sie dann „Nutzung ohne Vorsteuerabzug“ (§ 14c Abs. 1 Satz 2 UStG, ohne Zustimmung). ' + S)
  assert.equal(misentered?.title, 'Falsch eingetragen: Berichtigung erst nach Zustimmung des Finanzamts')
})
