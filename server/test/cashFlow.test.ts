// Geldfluss vor Finanzierung (#1148, Schritt 2, server/src/cashFlow.ts, shared/cashFlow.ts): einzelne Fälle. Die Gleichheit mit
// Mietkonto und Steuerübersicht über zufällige Bestände prüft invariant-geldfluss.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashFlowOf } from '../src/cashFlow.ts'
import { propertyReturnOf } from '../src/propertyReturn.ts'
import { taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { cashRows, costsOf, flowOf, incomeOf, type CashFlowYear } from '../../shared/cashFlow.ts'
import { returnRows, yieldText } from '../../shared/propertyReturn.ts'
import { looksLikeFinancing } from '../../shared/categories.ts'
import type { TaxSource } from '../testing/taxStock.ts'

const P = 'p'
type Item = Partial<TaxSource['costItems'][number]> & { id: string; amountCents: number }
const item = ({ id, ...x }: Item): TaxSource['costItems'][number] => ({ id, propertyId: P, period: '2025-01', category: 'Nicht umlagefähig', description: id, key: 'area', ...x }) as TaxSource['costItems'][number]
type Case = { items?: Item[]; payments?: { date: string; cents: number; kind?: 'rent' | 'settlement' }[]; property?: Record<string, unknown>; selfUse?: boolean; tenancy?: Record<string, unknown>; extra?: Partial<TaxSource>; today?: string }
function run({ items = [], payments = [{ date: '2025-01-03', cents: 2_640_000 }], property = {}, selfUse = false, tenancy = {}, extra = {}, today = '2026-12-23' }: Case) {
  const source = {
    properties: [{ id: P, name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, purchasePriceCents: 40_000_000, purchaseCostsCents: 4_000_000, ...property }],
    units: [{ id: 'A', propertyId: P, name: 'EG', areaM2: 50, participates: true }, ...(selfUse ? [{ id: 'B', propertyId: P, name: 'OG', areaM2: 50, participates: false, selfUsed: true }] : [])],
    tenancies: [{ id: 't', unitId: 'A', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 220_000 }], ...tenancy }],
    costItems: items.map(item), meters: [], readings: [], closedSettlements: [],
    payments: payments.map((p, i) => ({ id: `z${i}`, tenancyId: 't', date: p.date, amountCents: p.cents, kind: p.kind ?? 'rent' })), ...extra,
  } as unknown as TaxSource
  const flow = cashFlowOf({ source, propertyId: P, today, reportOf: (year) => taxReportFor(source, P, year, undefined, { asOf: today }) })
  const stored = source.properties?.[0] as unknown as Parameters<typeof propertyReturnOf>[0]['property']
  const data = { ...propertyReturnOf({ property: stored, snapshot: snapshotFor(source, P, calendarYearPeriod(Number(today.slice(0, 4)))), today, ownCosts: flow.ownCosts }), cash: flow.years }
  const at = (year: number): Extract<CashFlowYear, { ok: true }> => { const y = data.cash.find((c) => c.year === year); return y?.ok ? y : assert.fail(`${year} fehlt`) }
  const yieldAt = (year: number) => returnRows([data]).find((r) => r.year === year) ?? assert.fail(`${year} fehlt`)
  return { data, at, yieldAt }
}

test('Beispiel: 26.400 € Miete, 3.600 € nicht umlegbar, 440.000 € mit Kaufnebenkosten: 22.800 € und 5,18 %', () => {
  const r = run({ items: [{ id: 'Reparatur', amountCents: 360_000 }] })
  assert.deepEqual([incomeOf(r.at(2025).lines), costsOf(r.at(2025).lines), flowOf(r.at(2025).lines)], [2_640_000, 360_000, 2_280_000])
  const y = r.yieldAt(2025)
  assert.deepEqual([y.net?.rentCents, y.net?.costsCents, y.net?.baseCents, yieldText(y.netHundredths)], [2_640_000, 360_000, 44_000_000, '5,18 %'])
  assert.equal(yieldText(y.yieldHundredths), '6,60 %', 'vor Kosten bleibt, wie es war')
})

test('umlagefähige Kosten zählen im Geldfluss, nicht in der Rendite nach Kosten', () => {
  const r = run({ items: [{ id: 'Reparatur', amountCents: 360_000 }, { id: 'Grundsteuer', category: 'Grundsteuer', amountCents: 50_000 }] })
  assert.equal(flowOf(r.at(2025).lines), 2_640_000 - 410_000)
  assert.equal(yieldText(r.yieldAt(2025).netHundredths), '5,18 %')
})

test('ohne Kaufnebenkosten, bei Inklusivmiete und im laufenden Jahr keine Rendite nach Kosten, mit Grund', () => {
  const none = run({ property: { purchaseCostsCents: null } }).yieldAt(2025)
  assert.deepEqual([none.netHundredths, none.yieldHundredths], [null, 660])
  assert.match(none.notes.join(' '), /Kaufnebenkosten fehlen/)
  assert.equal(run({ property: { purchaseCostsCents: 0 } }).yieldAt(2025).netHundredths, 660, 'keine Nebenkosten sind eine Angabe')
  const inclusive = run({ tenancy: { costModel: 'inclusive' } }).yieldAt(2025)
  assert.equal(inclusive.netHundredths, null)
  assert.match(inclusive.notes.join(' '), /nach Kosten.*Miete.*Betriebskosten/i)
  assert.equal(run({}).yieldAt(2026).netHundredths, null)
})

test('Rücklage: die Zuführung zählt, die Entnahme nicht, je in eigener Zeile', () => {
  const l = run({ items: [{ id: 'z', category: 'Zuführung Erhaltungsrücklage', amountCents: 60_000 }, { id: 'e', category: 'Entnahme Erhaltungsrücklage', amountCents: 500_000 }] })
  assert.deepEqual([l.at(2025).lines.reserve, l.at(2025).lines.taxCosts, l.at(2025).lines.withdrawal, costsOf(l.at(2025).lines)], [60_000, 500_000, -500_000, 60_000])
  assert.equal(l.yieldAt(2025).net?.costsCents, 60_000)
})

test('Zinsen und Raten: als vermutliche Finanzierung herausgenommen, mit Position und Betrag', () => {
  const r = run({ items: [{ id: 'Darlehenszinsen Bank', amountCents: 900_000 }, { id: 'Kreditrate Mai', category: 'Sonstige Betriebskosten', amountCents: 100_000 }, { id: 'Reparatur', amountCents: 360_000 }] })
  const y = r.at(2025)
  assert.deepEqual([y.lines.taxCosts, y.lines.financing, costsOf(y.lines)], [1_360_000, -1_000_000, 360_000])
  assert.deepEqual(y.financing.map((x) => [x.costItemId, x.cents, x.period]), [['Darlehenszinsen Bank', 900_000, '2025-01'], ['Kreditrate Mai', 100_000, '2025-01']])
  assert.equal(yieldText(r.yieldAt(2025).netHundredths), '5,18 %')
})

test('was nach Finanzierung aussieht und was nicht', () => {
  for (const t of ['Darlehenszinsen 2025', 'Zinsen', 'Zinsanteil Kredit Bank', 'Tilgung', 'Kreditrate', 'Annuität', 'Vorfälligkeitsentschädigung', 'Disagio', 'Finanzierungskosten', 'Bereitstellungszinsen']) assert.equal(looksLikeFinancing(t), true, t)
  for (const t of ['', 'Reparatur Heizung', 'Kontoführung', 'Erbbauzins 2025', 'Zinsen Mietkaution', 'Guthabenzinsen', 'KfW-Zuschuss', 'Notarkosten', 'Sanierung Dach', 'Zinsen Rücklage', 'Zuführung Rücklage', 'Gebäudeversicherung Darlehen Sicherungsschein', null]) assert.equal(looksLikeFinancing(t), false, String(t))
})

test('Eigennutzung: nur der vermietete Teil zählt, der private in eigener Zeile, auch an der Rücklage', () => {
  const y = run({ selfUse: true, items: [{ id: 'Dach', amountCents: 100_000 }, { id: 'z', category: 'Zuführung Erhaltungsrücklage', amountCents: 60_000 }] }).at(2025)
  assert.deepEqual([y.lines.taxCosts, y.lines.reserve, y.lines.private, costsOf(y.lines)], [100_000, 60_000, -80_000, 80_000])
})

test('Eigennutzung: Bezug nach Kosten ist der vermietete Teil mit seinem Anteil an den Kaufnebenkosten', () => {
  const y = run({ selfUse: true, property: { rentedPurchasePriceCents: 30_000_000 } }).yieldAt(2025)
  assert.equal(y.net?.baseCents, 33_000_000)
  const unknown = run({ selfUse: true, property: { purchasePriceCents: null, rentedPurchasePriceCents: 30_000_000 } }).yieldAt(2025)
  assert.deepEqual([unknown.yieldHundredths !== null, unknown.netHundredths], [true, null])
  assert.match(unknown.notes.join(' '), /ganze Kaufpreis/)
})

test('Kauf im Jahr: was vor dem Übergang floss, ist herausgenommen und benannt', () => {
  const y = run({
    property: { ownershipTransferOn: '2025-07-01' }, payments: [{ date: '2025-06-03', cents: 220_000 }, { date: '2025-07-03', cents: 220_000 }],
    items: [{ id: 'vorher', amountCents: 10_000, paidOn: '2025-06-30' }, { id: 'nachher', amountCents: 20_000, paidOn: '2025-07-01' }],
  }).at(2025)
  assert.deepEqual([y.lines.beforePurchase, incomeOf(y.lines)], [-220_000, 220_000])
  assert.deepEqual([y.lines.costsBeforePurchase, costsOf(y.lines)], [-10_000, 20_000])
})

test('Verkauf: Miete, die nach dem Übergang für den Erwerber einging, zählt nicht; späte Kosten der eigenen Zeit zählen', () => {
  const y = run({
    property: { archivedOn: '2025-07-01', archiveReason: 'verkauft' }, payments: [{ date: '2025-06-03', cents: 1_320_000 }, { date: '2025-08-03', cents: 220_000 }], items: [{ id: 'spät', amountCents: 10_000, paidOn: '2025-09-01' }],
  }).at(2025)
  assert.deepEqual([y.lines.acquirer, incomeOf(y.lines), costsOf(y.lines), y.afterSaleCents], [-220_000, 1_320_000, 10_000, 10_000])
})

test('Nachzahlung, Guthaben und Forderungen stehen getrennt; aus der Kaution Verrechnetes ist benannt', () => {
  const y = run({
    payments: [{ date: '2025-01-03', cents: 100_000 }, { date: '2025-05-03', cents: 5_000, kind: 'settlement' }, { date: '2025-06-03', cents: -7_000, kind: 'settlement' }],
    extra: { claimPayments: [{ id: 'f1', tenancyId: 't', date: '2025-08-01', amountCents: 30_000, designatedClaim: 'forderung:x' }], tenantClaims: [{ id: 'x', tenancyId: 't', taxable: false }], depositPaymentIds: ['f1'] } as unknown as Partial<TaxSource>,
  }).at(2025)
  assert.deepEqual([y.lines.rent, y.lines.backPayments, y.lines.refunds, y.lines.claims, y.fromDepositCents], [100_000, 5_000, -7_000, 30_000, 30_000])
})

test('Kosten ohne Zahlungsdatum werden genannt, mit Zeitraum für den Sprung', () => {
  const y = run({ items: [{ id: 'offen', amountCents: 10_000 }, { id: 'jahr', amountCents: 20_000, taxYear: 2025 }, { id: 'datum', amountCents: 30_000, paidOn: '2025-03-01' }, { id: 'z', category: 'Zuführung Erhaltungsrücklage', amountCents: 60_000 }] }).at(2025)
  assert.deepEqual(y.undated.map((x) => [x.costItemId, x.cents, x.period]), [['offen', 10_000, '2025-01']])
})

test('keine Zahlung erfasst, aber Miete vereinbart: kein Geldfluss statt eines Minus', () => {
  const r = run({ payments: [], items: [{ id: 'Reparatur', amountCents: 360_000 }] })
  assert.equal(r.at(2025).gap, 'noPayments')
  const row = cashRows([{ name: 'Haus', years: r.data.cash }]).find((x) => x.year === 2025) ?? assert.fail()
  assert.deepEqual([row.incomeCents, row.costsCents, row.flowCents], [null, 360_000, null])
  assert.match(row.notes.join(' '), /keine Zahlung erfasst/)
})

test('mehrere Objekte: je Zeile addiert, eines ohne Geldfluss zählt ganz nicht und wird genannt', () => {
  const a = run({ items: [{ id: 'Reparatur', amountCents: 360_000 }] }).data.cash
  const sum = cashRows([{ name: 'A', years: a }, { name: 'B', years: a }]).find((x) => x.year === 2025) ?? assert.fail()
  assert.equal(sum.flowCents, 2 * 2_280_000)
  const none = run({ payments: [], items: [{ id: 'Reparatur', amountCents: 360_000 }] }).data.cash
  const mixed = cashRows([{ name: 'A', years: a }, { name: 'C', years: none }, { name: 'D', years: [{ year: 2025, ok: false, error: 'Rechnet nicht.' }] }]).find((x) => x.year === 2025) ?? assert.fail()
  assert.equal(mixed.flowCents, 2_280_000)
  const early = cashRows([{ name: 'A', years: a }, { name: 'E', years: [] }, { name: 'F', ownedFrom: '2026-01-01', years: [] }]).find((x) => x.year === 2025)
  assert.deepEqual(early?.notes, ['Ohne E: keine Zahlungen und Kosten der Vermietung erfasst.'])
  assert.match(mixed.notes.join(' '), /Ohne C: .*Ohne D: Rechnet nicht\./)
})
