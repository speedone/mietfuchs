// Goldens der Umsatzsteuer (Umsatzsteuer Stufe 1, Plan Task S1-1.3; Spezifikation 17). Bis S1-4 nur ohne Option: Fall D
// (Laden ohne Option) und C5 (Position nur für Gewerbe laut Vertrag). Die Fälle mit Option (C mit `option: true`, G3, G4,
// B) warten auf die Felder der Umsatzsteuer aus S1-4.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { lettersOf } from '../../shared/letter.ts'
import { snapshotOf } from '../src/snapshot.ts'
import { caseC, caseCOption, VAT_CASE_YEAR, type C5Variant, type OptionVariant } from '../testing/vatCases.ts'
import type { SnapshotCostItem, SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { chargeInvariantProblems, invoicePayableCents, splitCharge } from '../../shared/vat.ts'
import { INFORMATIONAL } from '../../shared/notices.ts'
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
