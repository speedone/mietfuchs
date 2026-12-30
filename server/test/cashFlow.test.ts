// Geldfluss vor Finanzierung (#1148, Schritt 2, server/src/cashFlow.ts, shared/cashFlow.ts): einzelne Fälle. Die Gleichheit mit
// Mietkonto und Steuerübersicht über zufällige Bestände prüft invariant-geldfluss.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashFlowOf } from '../src/cashFlow.ts'
import { loanEstimatesOf, loanFixedEndsOf, loanFlowsOf } from '../src/loanFlow.ts'
import { propertyReturnOf } from '../src/propertyReturn.ts'
import { taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { cashRows, costsOf, flowOf, incomeOf, type CashFlowYear } from '../../shared/cashFlow.ts'
import { returnRows, yieldText } from '../../shared/propertyReturn.ts'
import { LOAN_REPAYMENT_TEXT, looksLikeFinancing, unclearCostText } from '../../shared/categories.ts'
import type { ItemFinancing, Loan } from '../../shared/types.ts'
import type { TaxSource } from '../testing/taxStock.ts'

const P = 'p'
type Item = Partial<TaxSource['costItems'][number]> & { id: string; amountCents: number }
const item = ({ id, ...x }: Item): TaxSource['costItems'][number] => ({ id, propertyId: P, period: '2025-01', category: 'Nicht umlagefähig', description: id, key: 'area', ...x }) as TaxSource['costItems'][number]
type Case = { items?: Item[]; payments?: { date: string; cents: number; kind?: 'rent' | 'settlement' }[]; property?: Record<string, unknown>; selfUse?: boolean; tenancy?: Record<string, unknown>; extra?: Partial<TaxSource>; loans?: Loan[]; decisions?: ItemFinancing[]; id?: string; today?: string }
function run({ items = [], payments = [{ date: '2025-01-03', cents: 2_640_000 }], property = {}, selfUse = false, tenancy = {}, extra = {}, loans = [], decisions = [], id = P, today = '2026-12-23' }: Case) {
  const source = {
    properties: [{ id, name: 'Haus', kind: 'mfh', cableBuiltBeforeDec2021: null, purchasePriceCents: 40_000_000, purchaseCostsCents: 4_000_000, ...property }],
    units: [{ id: 'A', propertyId: id, name: 'EG', areaM2: 50, participates: true }, ...(selfUse ? [{ id: 'B', propertyId: id, name: 'OG', areaM2: 50, participates: false, selfUsed: true }] : [])],
    tenancies: [{ id: 't', unitId: 'A', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-01', monthlyCents: 220_000 }], ...tenancy }],
    costItems: items.map((i) => ({ ...item(i), propertyId: id })), meters: [], readings: [], closedSettlements: [],
    payments: payments.map((p, i) => ({ id: `z${i}`, tenancyId: 't', date: p.date, amountCents: p.cents, kind: p.kind ?? 'rent' })), ...extra,
  } as unknown as TaxSource
  const flow = cashFlowOf({ source, propertyId: id, today, loans, decisions, reportOf: (year) => taxReportFor(source, id, year, undefined, { asOf: today }) })
  const stored = source.properties?.[0] as unknown as Parameters<typeof propertyReturnOf>[0]['property']
  const data = { ...propertyReturnOf({ property: stored, snapshot: snapshotFor(source, id, calendarYearPeriod(Number(today.slice(0, 4)))), today, ownCosts: flow.ownCosts }), cash: flow.years }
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
  const yes = [
    'Darlehenszinsen 2025', 'Zinsen', 'Zinsen Sparkasse', 'Sollzinsen', 'Zinsen Hypothek', 'Hypothek', 'Hypothekenzinsen',
    'Hypothekendarlehen', 'Kreditrate', 'Rate Sparkasse', 'Bankrate', 'Monatsrate Bank', 'Annuität', 'Annuitäten 2025',
    'Annuitätendarlehen', 'Baufinanzierung', 'Immobilienkredit', 'Immobiliendarlehen', 'Bankdarlehen', 'KfW-Darlehen', 'KfW 261',
    'KfW Rate', 'KfW-Zinsen', 'Bauspardarlehen', 'Bausparrate', 'Zins und Tilgung', 'Zins/Tilgung', 'Tilgungsrate', 'Tilgung',
    'Sondertilgung', 'Kapitaldienst', 'Schuldendienst', 'Kreditzinsen', 'Bankzinsen', 'Zinszahlung', 'Zinsen lt. Jahresbescheinigung',
    'Zinsaufwand', 'Zinsbelastung 2025', 'Jahreszins', 'Zinsanteil Kredit Bank', 'Bereitstellungszinsen',
    'Vorfälligkeitsentschädigung', 'Grundschuldbestellung', 'Disagio', 'Restschuldversicherung', 'Kontokorrentzinsen',
    'Darlehen Nr. 123456', 'Darlehenskonto 4711', 'Kredit Bank', 'Finanzierung Haus', 'Finanzierungsrate', 'Finanzierungskosten',
    'Privatdarlehen Eltern', 'Zinsen an Eltern', 'Zinsen und Gebühren Bank', 'Rückzahlung Kredit', 'Darlehnszinsen', 'Kreditkosten',
    'Umschuldung', 'Darlehen der WEG', 'Modernisierungskredit', 'Heizung, Kreditrate Mai',
  ]
  const no = [
    '', 'Reparatur', 'Reparatur Heizung', 'Verzugszinsen Handwerker', 'Säumniszuschlag', 'Mahnkosten Zinsen Grundsteuer',
    'Nachzahlungszinsen Finanzamt', 'Grundsteuer 3. Rate', 'Zinsen Grundsteuer', 'Stundungszinsen Stadt', 'Ratenzahlung Dachdecker',
    '2. Rate Fenster', 'Erbbauzins 2025', 'Erbpacht', 'Kautionszinsen Auszahlung', 'Zinsen Kaution', 'Zinsen Mietkaution',
    'Zinsen Mietsicherheit', 'Guthabenzinsen', 'Kontoführung', 'Bankgebühren', 'Dach, finanziert über Kredit',
    'Heizung (über KfW-Kredit bezahlt)', 'Neue Heizung, Kredit Sparkasse', 'Reparatur Heizung, bezahlt aus Kredit',
    'Fenster finanziert mit KfW-Darlehen', 'Sanierung Bad, Finanzierung Bank', 'Energieberatung KfW-Darlehen', 'KfW-Zuschuss',
    'Tilgungszuschuss KfW', 'Kreditorennummer 700123', 'Kreditkarte Baumarkt', 'Zinshaus Verwaltung', 'Zinsstraße 5 Reparatur',
    'Abwasser inkl. Zinsen', 'Versicherung Rate 1', 'Gebäudeversicherung Bankdarlehen',
    'Gebäudeversicherung Darlehen Sicherungsschein', 'Zinsen Rücklage', 'Zuführung Rücklage', 'Sonderumlage Dach Darlehen WEG',
    'Anwalt wegen Darlehen', 'Notarkosten', 'Notarkosten Löschung Grundschuld', 'Sanierung Dach', 'Heizöl Rate', 'Abschlag Strom Rate',
  ]
  assert.deepEqual(yes.filter((t) => !looksLikeFinancing(t)), [], 'nicht erkannt')
  assert.deepEqual(no.filter((t) => looksLikeFinancing(t)), [], 'fälschlich erkannt')
  assert.equal(looksLikeFinancing(null), false)
})

test('die weitere Erkennung gilt nur für den Geldfluss, nicht für den Vorschlag der Kostenart', () => {
  for (const t of ['Hypothek', 'Bankrate', 'Kapitaldienst', 'Umschuldung']) assert.equal(unclearCostText(t), null, t)
  assert.equal(unclearCostText('Neue Heizung, Kredit Sparkasse'), LOAN_REPAYMENT_TEXT)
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
  assert.deepEqual(y.beforePurchase?.map((x) => x.costItemId), ['vorher'])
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

// Durchsicht zu Schritt 2
test('Geld aus dem Jahr vor dem Übergang: eigenes Jahr, jede Position genannt, nichts davon zählt', () => {
  const r = run({
    property: { ownershipTransferOn: '2026-01-01' }, tenancy: { start: '2026-01-01' }, payments: [{ date: '2025-12-30', cents: 100_000 }, { date: '2026-02-02', cents: 100_000 }],
    items: [{ id: 'Renovierung', amountCents: 800_000, paidOn: '2025-12-20' }, { id: 'ohne Tag', amountCents: 5_000 }, { id: 'z', category: 'Zuführung Erhaltungsrücklage', amountCents: 7_000 }],
  })
  const y = r.at(2025)
  assert.deepEqual([y.lines.rent, y.lines.beforePurchase, y.lines.taxCosts, y.lines.reserve, y.lines.costsBeforePurchase], [100_000, -100_000, 805_000, 7_000, -812_000])
  assert.deepEqual([flowOf(y.lines), y.gap, y.undated.length], [0, undefined, 0])
  assert.deepEqual(y.beforePurchase?.map((x) => x.costItemId).sort(), ['Renovierung', 'ohne Tag', 'z'])
  assert.deepEqual(r.data.cash.map((c) => c.year), [2025, 2026])
  assert.deepEqual(r.data.years.map((c) => c.year), [2026], 'die Rendite beginnt mit dem Besitz')
})

test('Rendite nach Kosten: herausgenommene Finanzierung steht mit Betrag und Position dabei', () => {
  const y = run({ items: [{ id: 'Darlehenszinsen Bank', amountCents: 900_000 }, { id: 'Kreditrate Mai', category: 'Sonstige Betriebskosten', amountCents: 100_000 }] }).yieldAt(2025)
  assert.deepEqual(y.net?.costsCents, 0)
  assert.ok(y.notes.includes('Nach Kosten ohne vermutliche Finanzierung von 9.000,00 €, erkannt nur an der Beschreibung: „Darlehenszinsen Bank“.'), y.notes.join(' '))
})

test('Umsatzsteuer: abziehbare Vorsteuer zählt nicht zu den Kosten, ohne Option der volle Betrag, je nach Fläche ein Teil', () => {
  const vat = { vat: [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true }
  const status = { ownVatEntity: true, vatStatus: [{ from: '2020-01-01', status: 'regular' }] }
  const office = { id: 'A', propertyId: P, name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }
  const home = { id: 'B', propertyId: P, name: 'OG', areaM2: 150, participates: true, kind: 'wohnung' }
  const rep: Item = { id: 'Reparatur', amountCents: 119_000, inputVatCents: 19_000 }
  const costs = (c: Case) => { const y = run(c).yieldAt(2025); return [y.net?.costsCents, y.notes.join(' ')] as const }
  const shop = (units: object[], items: Item[]): Case => ({ property: status, tenancy: vat, items, extra: { units } as unknown as Partial<TaxSource> })
  assert.equal(costs(shop([office], [rep]))[0], 100_000)
  assert.match(costs(shop([office], [rep]))[1], /ohne abziehbare Vorsteuer von 190,00 €/)
  assert.equal(costs(shop([office, home], [rep]))[0], 119_000 - 4_750, 'ein Viertel der Fläche ist steuerpflichtig vermietet')
  assert.equal(costs({ items: [rep] })[0], 119_000, 'ohne Option kein Vorsteuerabzug')
  const open = costs(shop([office], [{ id: 'Reparatur', amountCents: 119_000 }]))
  assert.equal(open[0], 119_000)
  assert.match(open[1], /Bei 1 Position fehlt die enthaltene Umsatzsteuer, sie zählt mit dem vollen Betrag/)
  assert.equal(flowOf(run(shop([office], [rep])).at(2025).lines), 2_640_000 - 119_000, 'der Geldfluss zählt, was geflossen ist')
})

test('Umsatzsteuer: Sieben von zehn Monaten steuerpflichtig, die abziehbare Vorsteuer liegt genau auf dem halben Cent und wird aufgerundet (#1432)', () => {
  // Miete ab 01.03., Umsatzsteuer ab 01.06.2025: 19,05 € Vorsteuer × 7 / 10 = 13,335 € → 13,34 €. Kosten 120,00 € − 13,34 € = 106,66 €.
  const vat = { start: '2025-03-01', vat: [{ from: '2025-06', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true }
  const units = [{ id: 'A', propertyId: P, name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }]
  const y = run({ property: { ownVatEntity: true, vatStatus: [{ from: '2020-01-01', status: 'regular' }] }, tenancy: vat, items: [{ id: 'Reparatur', amountCents: 12_000, inputVatCents: 1_905 }], extra: { units } as unknown as Partial<TaxSource> }).yieldAt(2025)
  assert.equal(y.net?.costsCents, 10_666)
})

test('Jahr ohne eine einzige Zahlung oder Kostenposition: keine Rendite nach Kosten, mit Grund', () => {
  const y = run({ tenancy: { start: '2015-01-01', baseRents: [{ from: '2015-01', monthlyCents: 100_000 }] } }).yieldAt(2016)
  assert.deepEqual([y.yieldHundredths, y.netHundredths], [300, null])
  assert.match(y.notes.join(' '), /keine Zahlungen und Kosten erfasst/)
})

test('Pauschalen: Hinweis auf eine mögliche Unterdeckung an der Rendite nach Kosten', () => {
  const y = run({ tenancy: { costModel: 'flatRate', flatRates: [{ from: '2025-01', monthlyCents: 20_000 }] } }).yieldAt(2025)
  assert.match(y.notes.join(' '), /Decken die Pauschalen die Betriebskosten nicht/)
})

test('viele Objekte: Hinweis einmal mit addiertem Betrag und gekürzten Namen, für die Datei mit allen', () => {
  const y = { ...run({}).at(2025), fromDepositCents: 1_000 }
  const parts = Array.from({ length: 14 }, (_, i) => ({ name: `H${i + 1}`, years: [y] }))
  assert.deepEqual(cashRows(parts)[0]?.notes, ['H1, H2 und 12 weitere: Davon 140,00 € aus einbehaltener Kaution.'])
  assert.match(cashRows(parts, true)[0]?.notes[0] ?? '', /^H1, H2, H3, .*H13 und H14: Davon/)
})

// Nachprüfung zu Schritt 1 und 2
test('Umsatzsteuer: ganzjährig leer nach steuerpflichtiger Vermietung gilt die letzte weiter, mit Hinweis; nach steuerfreier nicht', () => {
  const vat = { vat: [{ from: '2024-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }], vatEnteredNet: true }
  const units = [{ id: 'A', propertyId: P, name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }]
  const at = (tenancy: Record<string, unknown>) => run({
    property: { ownVatEntity: true, vatStatus: [{ from: '2020-01-01', status: 'regular' }] }, payments: [], items: [{ id: 'Reparatur', amountCents: 119_000, inputVatCents: 19_000 }],
    tenancy: { start: '2024-01-01', end: '2024-12-31', baseRents: [{ from: '2024-01', monthlyCents: 100_000 }], ...tenancy }, extra: { units } as unknown as Partial<TaxSource>,
  }).yieldAt(2025)
  assert.equal(at(vat).net?.costsCents, 100_000)
  assert.match(at(vat).notes.join(' '), /leer stehenden Einheiten gilt dafür die letzte Vermietung/)
  assert.equal(at({}).net?.costsCents, 119_000)
})

test('Kaufjahr: Was nur vor dem Übergang bezahlt ist, macht das Jahr nicht zu Leerstand', () => {
  const at = (paidOn: string) => run({ property: { ownershipTransferOn: '2025-07-01' }, tenancy: { start: '2026-03-01' }, payments: [], items: [{ id: 'Renovierung', amountCents: 500_000, paidOn }] }).yieldAt(2025)
  assert.deepEqual([at('2025-05-01').yieldHundredths, at('2025-05-01').rentCents], [null, null])
  assert.deepEqual([at('2025-08-01').yieldHundredths, at('2025-08-01').rentCents], [0, 0])
})

// ---------- Schritt 4: Geldfluss nach Raten ----------

const loan = (x: Partial<Loan> & { id: string }): Loan => ({
  label: x.id, lender: null, iban: null, amountCents: 30_000_000, paidOutOn: '2020-01-01', firstPaymentOn: null, endsOn: null, note: null,
  splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: null }] }], terms: [], years: [], repayments: [], files: [], ...x,
})
const year = (interestCents: number | null, principalCents: number | null, y = 2025, balanceCents: number | null = null) => ({ year: y, interestCents, principalCents, balanceCents })
const BANK = loan({ id: 'Bankdarlehen', years: [year(1_093_684, 646_316)] })
const KFW = loan({ id: 'Förderdarlehen', years: [year(213_432, 233_214)], repayments: [{ id: 'g', kind: 'grant', date: '2025-06-30', amountCents: 500_000, newLoanId: null }] })
const rowsOf = (...cases: Case[]) => cashRows(cases.map((c, i) => ({ name: `Haus ${i + 1}`, years: run(c).data.cash })))
const rowAt = (c: Case, y = 2025) => rowsOf(c).find((r) => r.year === y) ?? assert.fail(`${y} fehlt`)
const REPAIR: Item = { id: 'Reparatur', amountCents: 360_000 }

test('Leitbeispiel: 22.800,00 € vor Finanzierung, 21.866,46 € Raten, 933,54 € bleiben, Deckung 104 %', () => {
  const r = rowAt({ items: [REPAIR], loans: [BANK, KFW] })
  assert.deepEqual([r.flowCents, r.after?.interestCents, r.after?.principalCents, r.after?.extraCents, r.after?.leftCents], [2_280_000, 1_307_116, 879_530, 0, 93_354])
  assert.deepEqual([r.after?.coverageHundredths, r.after?.restCents, r.after?.origin, r.withLoans], [10_426, 0, 'bank', true])
  assert.match(r.notes.join(' '), /Tilgungszuschuss am 30\.06\.2025 \(„Förderdarlehen“\): 5\.000,00 €/)
})

test('Zinsen zählen einmal: Die zugeordnete Position fällt heraus, der Wert der Bank zählt, die Abweichung wird genannt', () => {
  const items = [REPAIR, { id: 'Schuldzinsen Haus', amountCents: 1_090_000 }]
  const decided = { items, loans: [BANK, KFW], decisions: [{ costItemId: 'Schuldzinsen Haus', decision: 'interest' as const, loanId: 'Bankdarlehen' }] }
  const r = rowAt(decided)
  assert.deepEqual([r.flowCents, r.after?.leftCents, r.lines?.loanInterest, r.lines?.financing], [2_280_000, 93_354, -1_090_000, 0])
  assert.match(r.notes.join(' '), /„Bankdarlehen“: Zinsen als Kostenposition 10\.900,00 €, laut Bank 10\.936,84 €\. Gezählt ist der Wert der Bank\./)
  assert.deepEqual(run(decided).at(2025).decided?.map((x) => [x.costItemId, x.decision, x.loanLabel, x.cents]), [['Schuldzinsen Haus', 'interest', 'Bankdarlehen', 1_090_000]])
  assert.equal(yieldText(run(decided).yieldAt(2025).netHundredths), '5,18 %')
  // Noch nicht zugeordnet: herausgenommen wie bisher und mit Betrag genannt
  const open = rowAt({ items, loans: [BANK, KFW] })
  assert.deepEqual([open.after?.leftCents, open.lines?.financing], [93_354, -1_090_000])
  assert.match(open.notes.join(' '), /Noch nicht zugeordnet und nicht abgezogen: vermutliche Finanzierung von 10\.900,00 €/)
  // Auch eine Position, die der Text nicht verrät, und eine, die er zu Unrecht verrät
  const hidden = rowAt({ items: [REPAIR, { id: 'Lastschrift 4711', amountCents: 1_093_684 }], loans: [BANK, KFW], decisions: [{ costItemId: 'Lastschrift 4711', decision: 'interest', loanId: 'Bankdarlehen' }] })
  assert.deepEqual([hidden.flowCents, hidden.after?.leftCents], [2_280_000, 93_354])
  assert.doesNotMatch(hidden.notes.join(' '), /laut Bank/)
  const none = rowAt({ items: [{ id: 'Kreditrate Mai', amountCents: 100_000 }], decisions: [{ costItemId: 'Kreditrate Mai', decision: 'none', loanId: null }] })
  assert.deepEqual([none.costsCents, none.lines?.financing, none.withLoans], [100_000, 0, false])
})

test('Andere Finanzierungskosten gehen einmal nach den Raten ab und zählen nicht zur Deckung', () => {
  const c: Case = { items: [REPAIR, { id: 'Vorfälligkeitsentschädigung', amountCents: 50_000 }], loans: [BANK, KFW], decisions: [{ costItemId: 'Vorfälligkeitsentschädigung', decision: 'other', loanId: null }] }
  const r = rowAt(c)
  assert.deepEqual([r.flowCents, r.after?.otherCents, r.after?.leftCents, r.after?.coverageHundredths], [2_280_000, 50_000, 43_354, 10_426])
  assert.equal(yieldText(run(c).yieldAt(2025).netHundredths), '5,18 %')
  const without = rowAt({ ...c, loans: [] })
  assert.deepEqual([without.withLoans, without.after?.leftCents, without.after?.coverageHundredths], [true, 2_230_000, null])
})

test('Sondertilgung ist Geldfluss, Zuschuss und Ablösung sind es nicht, mit und ohne neues Darlehen', () => {
  const pay = (kind: 'extra' | 'grant' | 'payoff', newLoanId: string | null = null) => rowAt({ items: [REPAIR], loans: [{ ...BANK, repayments: [{ id: 'r', kind, date: '2025-07-01', amountCents: 1_000_000, newLoanId }] }, KFW] })
  assert.deepEqual([pay('extra').after?.extraCents, pay('extra').after?.leftCents, pay('extra').after?.coverageHundredths], [1_000_000, -906_646, 10_426])
  for (const r of [pay('grant'), pay('payoff'), pay('payoff', 'Förderdarlehen')]) assert.deepEqual([r.after?.extraCents, r.after?.leftCents], [0, 93_354])
  assert.match(pay('payoff', 'Förderdarlehen').notes.join(' '), /Ablösung am 01\.07\.2025 \(„Bankdarlehen“ durch „Förderdarlehen“\): 10\.000,00 €/)
})

test('fehlender Jahreswert: Strich mit dem Namen des Darlehens, der Geldfluss vor Finanzierung bleibt', () => {
  const r = rowAt({ items: [REPAIR], loans: [BANK, { ...KFW, years: [] }] })
  assert.deepEqual([r.flowCents, r.after?.interestCents, r.after?.principalCents, r.after?.leftCents, r.after?.coverageHundredths, r.after?.restCents], [2_280_000, null, null, null, null, null])
  assert.match(r.notes.join(' '), /Zinsen und Tilgung fehlen: „Förderdarlehen“/)
  const half = rowAt({ items: [REPAIR], loans: [{ ...BANK, years: [year(1_093_684, null)] }] })
  assert.deepEqual([half.after?.interestCents, half.after?.principalCents, half.after?.leftCents], [1_093_684, null, null])
  assert.match(half.notes.join(' '), /Tilgung fehlt \(0 eintragen.*„Bankdarlehen“/)
  assert.equal(rowAt({ items: [REPAIR], loans: [BANK] }, 2026).after?.leftCents, null, 'im laufenden Jahr ebenso')
})

test('vor der Auszahlung, nach dem Ende, nach der Ablösung und nach Restschuld 0 fehlt kein Jahreswert', () => {
  const at = (x: Partial<Loan>) => rowAt({ items: [REPAIR], loans: [{ ...BANK, years: [], ...x }] })
  for (const [name, x] of Object.entries<Partial<Loan>>({
    später: { paidOutOn: '2026-02-01' }, beendet: { endsOn: '2024-11-30' }, abgelöst: { repayments: [{ id: 'a', kind: 'payoff', date: '2024-05-01', amountCents: 1, newLoanId: null }] },
    getilgt: { years: [year(100, 200, 2024, 0)] },
  })) assert.deepEqual([at(x).after?.leftCents, at(x).withLoans], [2_280_000, false], name)
  assert.equal(at({ endsOn: '2025-01-31' }).after?.leftCents, null, 'im Jahr des Endes fehlt er')
  assert.equal(at({ paidOutOn: '2026-02-01', years: [year(5_000, 0)] }).after?.leftCents, 2_275_000, 'Zinsen vor der Auszahlung zählen')
})

test('geteiltes Darlehen: Summe der Objekte plus privater Teil ist die Rate, der private Teil steht nur einmal da', () => {
  const shared = loan({ id: 'Kauf', amountCents: 30_000_000, years: [year(1_000_001, 500_000)], repayments: [{ id: 's', kind: 'extra', date: '2025-03-01', amountCents: 100_001, newLoanId: null }],
    splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: 10_000_000 }, { propertyId: 'q', unitId: null, amountCents: 15_000_000 }] }] })
  const a = run({ loans: [shared] })
  const b = run({ loans: [shared], id: 'q' })
  const one = cashRows([{ name: 'A', years: a.data.cash }]).find((r) => r.year === 2025)?.after
  const sum = cashRows([{ name: 'A', years: a.data.cash }, { name: 'B', years: b.data.cash }]).find((r) => r.year === 2025)?.after
  assert.equal((sum?.interestCents ?? 0) + (sum?.principalCents ?? 0) + (sum?.extraCents ?? 0) + (sum?.restCents ?? 0), 1_600_002)
  assert.equal(sum?.restCents, one?.restCents)
  assert.ok((one?.restCents ?? 0) > 0)
})

test('Aufteilung im Jahr geändert: als Näherung gekennzeichnet', () => {
  const r = rowAt({ loans: [{ ...BANK, splits: [...BANK.splits, { validFrom: '2025-07-01', parts: [{ propertyId: P, unitId: null, amountCents: 15_000_000 }] }] }] })
  assert.match(r.notes.join(' '), /Näherung.*„Bankdarlehen“/)
  assert.ok((r.after?.restCents ?? 0) > 0)
})

test('Zuordnung geht vor „vor dem Übergang beim Kauf bezahlt“: Zinsen vor dem Übergang hat der Käufer gezahlt', () => {
  const r = run({ property: { ownershipTransferOn: '2025-04-01' }, items: [{ id: 'Bereitstellungszinsen', amountCents: 20_000, paidOn: '2025-02-10' }], loans: [], decisions: [{ costItemId: 'Bereitstellungszinsen', decision: 'other', loanId: null }] }).at(2025)
  assert.deepEqual([r.lines.costsBeforePurchase, r.lines.loanOther], [0, -20_000])
})

// ---------- Schritt 5: Schätzung für Jahre ohne Bankwert ----------

const terms = (rateMilli: number, paymentCents: number, x: Partial<Loan['terms'][number]> = {}): Loan['terms'] => [{ validFrom: null, rateMilli, paymentCents, repaymentKind: 'annuity', fixedUntil: null, ...x }]
const guessAt = (c: Case, y: number) => cashRows([{ name: 'Haus 1', years: run(c).data.cash }], false, true).find((r) => r.year === y) ?? assert.fail(`${y} fehlt`)
// Das zweite Beispiel aus #1148: beide Darlehen nur mit Konditionen
const BANK_TERMS = loan({ id: 'Bankdarlehen', paidOutOn: '2024-12-31', terms: terms(3_800, 145_000) })
// Das erste Beispiel: 600.000 € zu 3,6 % mit 2.800 € Rate
const SPLIT = loan({ id: 'Umschuldung', amountCents: 60_000_000, paidOutOn: '2023-12-31', terms: terms(3_600, 280_000),
  splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: 36_000_000 }, { propertyId: 'q', unitId: null, amountCents: 20_000_000 }] }] })

test('Schätzung nur auf Wunsch; ein Wert der Bank ersetzt sie ganz und füllt nichts auf', () => {
  const c: Case = { items: [REPAIR], loans: [BANK_TERMS, KFW] }
  assert.deepEqual([rowAt(c).after?.interestCents, rowAt(c).after?.origin], [null, null], 'ohne Häkchen bleibt der Strich')
  const r = guessAt(c, 2025)
  const e = run(c).at(2025).loans?.[0]?.estimate
  if (!e || 'reason' in e) return assert.fail('keine Schätzung')
  assert.deepEqual([r.after?.interestCents, r.after?.principalCents, r.after?.origin], [e.interestCents + 213_432, e.principalCents + 233_214, 'estimate'])
  assert.equal(r.after?.leftCents, 2_280_000 - e.interestCents - e.principalCents - 213_432 - 233_214)
  assert.ok(r.notes.some((n) => n === 'Schätzung aus den Konditionen, kein Wert der Bank: „Bankdarlehen“.'), r.notes.join(' '))
  for (const years of [[year(1_093_684, 646_316)], [year(1_093_684, null)], [year(null, null, 2025, 29_000_000)]]) {
    const known: Case = { ...c, loans: [{ ...BANK_TERMS, years }, KFW] }
    assert.equal(run(known).at(2025).loans?.[0]?.estimate, undefined)
    assert.deepEqual(guessAt(known, 2025), rowAt(known), 'mit Häkchen dieselbe Zeile')
  }
})

test('beide Beispiele durch den Bericht: 20.953,47 € im zweiten vollen Jahr, geteilt nach dem Anteil', () => {
  const all = { ...SPLIT, splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: null }] }] }
  const paid = [{ date: '2025-01-03', cents: 2_640_000 }, { date: '2026-01-03', cents: 2_640_000 }]
  const early = { ...all, paidOutOn: '2024-12-31' }
  assert.equal(guessAt({ payments: paid, loans: [early], today: '2026-12-31' }, 2026).after?.interestCents, 2_095_347)
  const bank = loan({ id: 'Bankdarlehen', paidOutOn: '2024-06-30', terms: terms(3_800, 145_000) })
  assert.equal(guessAt({ payments: paid, loans: [bank], today: '2026-12-31' }, 2026).after?.interestCents, 1_093_684)
  const own = guessAt({ payments: paid, loans: [{ ...SPLIT, paidOutOn: '2024-12-31' }], today: '2026-12-31' }, 2026).after
  assert.equal(own?.interestCents, Math.round(2_095_347 * 0.6))
})

test('laufendes Jahr bis heute; fehlt etwas, steht der Grund da und der Strich bleibt', () => {
  const now = guessAt({ loans: [BANK_TERMS] }, 2026)
  assert.ok(now.notes.some((n) => /gerechnet bis 23\.12\.2026: „Bankdarlehen“/.test(n)), now.notes.join(' '))
  const r = guessAt({ loans: [{ ...BANK_TERMS, terms: [] }, KFW] }, 2025)
  assert.deepEqual([r.after?.leftCents, r.after?.origin], [null, null])
  assert.ok(r.notes.includes('Keine Schätzung möglich für „Bankdarlehen“: Dafür fehlt der Sollzins.'), r.notes.join(' '))
  const ended = guessAt({ loans: [{ ...BANK_TERMS, terms: terms(3_800, 145_000, { fixedUntil: '2025-06-30' }) }] }, 2025)
  assert.ok(ended.notes.some((n) => n.includes('Ab dem 01.07.2025 fehlen die neuen Konditionen.')), ended.notes.join(' '))
})

test('Ende und Ablösung: die Schlusszahlung zählt nur ohne Ablösung, nichts doppelt', () => {
  const at = (x: Partial<Loan>) => guessAt({ loans: [{ ...BANK_TERMS, ...x }] }, 2025)
  const payoff = (date: string, amountCents: number): Loan['repayments'] => [{ id: 'p', kind: 'payoff', date, amountCents, newLoanId: null }]
  const alone = at({ endsOn: '2025-06-30' })
  assert.ok((alone.after?.principalCents ?? 0) > 29_900_000 && alone.notes.some((n) => n.includes('geschätzte Schlusszahlung')))
  const replaced = at({ endsOn: '2025-06-30', repayments: payoff('2025-07-15', 29_800_000) })
  assert.ok((replaced.after?.principalCents ?? 0) < 400_000 && !replaced.notes.some((n) => n.includes('Schlusszahlung')))
  const late = at({ endsOn: '2025-06-30', repayments: payoff('2025-09-30', 29_800_000) })
  assert.deepEqual([late.after?.principalCents, late.after?.leftCents], [null, null], 'spät abgelöst: Strich statt eines Abflusses, den es nicht gab')
  assert.ok(late.notes.some((n) => n.includes('erst am 30.09.2025 abgelöst')) && !late.notes.some((n) => n.includes('Schlusszahlung')), late.notes.join(' '))
})

test('Aufteilung im Jahr geändert: Das laufende Jahr zählt nur Tage bis heute, die Schlusszahlung gehört dem Objekt ihres Tages', () => {
  const to = (validFrom: string): Loan['splits'] => [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: 30_000_000 }] }, { validFrom, parts: [{ propertyId: 'q', unitId: null, amountCents: 30_000_000 }] }]
  const flow = (l: Loan, y: number, today: string, id = P) => { const e = loanFlowsOf([l], id, y, loanEstimatesOf([l], 2025, today))[0]?.estimate; return !e || 'reason' in e ? assert.fail('keine Schätzung') : e }
  const whole = flow(BANK_TERMS, 2025, '2025-06-30')
  assert.equal(flow({ ...BANK_TERMS, splits: to('2025-10-01') }, 2025, '2025-06-30').interestCents, whole.interestCents)
  assert.equal(flow({ ...BANK_TERMS, splits: to('2025-06-01') }, 2025, '2025-06-30').interestCents, Math.round((whole.interestCents * 151) / 181))
  const ended = { ...BANK_TERMS, endsOn: '2025-06-30' }
  const [all, p, q] = [flow(ended, 2025, '2026-12-23'), flow({ ...ended, splits: to('2025-06-01') }, 2025, '2026-12-23'), flow({ ...ended, splits: to('2025-06-01') }, 2025, '2026-12-23', 'q')]
  assert.deepEqual([p.finalCents ?? 0, q.finalCents], [0, all.finalCents])
  assert.ok(p.principalCents < 400_000 && q.principalCents >= (q.finalCents ?? 0))
  assert.equal(p.principalCents + q.principalCents, all.principalCents)
})

test('Ein Darlehen besteht, bis es abgelöst oder die Restschuld null ist, auch nach dem eingetragenen Ende', () => {
  const YEARS = [2023, 2024, 2025, 2026]
  const c = (x: Partial<Loan>): Case => ({
    payments: YEARS.map((y) => ({ date: `${y}-01-03`, cents: 2_640_000 })), tenancy: { start: '2023-01-01', baseRents: [{ from: '2023-01', monthlyCents: 220_000 }] },
    loans: [loan({ id: 'Altdarlehen', endsOn: '2023-06-30', ...x })],
  })
  const late: Loan['repayments'] = [{ id: 'p', kind: 'payoff', date: '2026-02-15', amountCents: 28_000_000, newLoanId: null }]
  for (const x of [{ repayments: late }, { repayments: late, terms: terms(3_800, 145_000) }]) for (const y of YEARS) for (const r of [rowAt(c(x), y), guessAt(c(x), y)]) {
    assert.equal(r.after?.leftCents, null, `${y}`)
    assert.match(r.notes.join(' '), /„Altdarlehen“: Die Restschuld ist erst am 15\.02\.2026 abgelöst/)
  }
  // Ohne Ablösung, aber mit Restschuld laut Bank nach dem Ende; mit der Null ist Schluss
  const owed = c({ years: [year(1, 1, 2023, 9_000), year(1, 9_000, 2025, 0)] })
  assert.deepEqual(YEARS.map((y) => rowAt(owed, y).after?.leftCents), [2_639_998, null, 2_630_999, 2_640_000])
  assert.match(rowAt(owed, 2024).notes.join(' '), /„Altdarlehen“: Laut Bank besteht nach dem „Ende des Darlehens“ noch eine Restschuld/)
  assert.deepEqual(YEARS.slice(1).map((y) => rowAt(c({}), y).after?.leftCents), [2_640_000, 2_640_000, 2_640_000], 'ohne beides gilt das Ende')
})

test('Schlusszahlung neben einem Strich: kein Satz, sie sei in der Tilgung enthalten', () => {
  const ended = { ...BANK_TERMS, endsOn: '2025-06-30' }
  assert.ok(guessAt({ loans: [ended] }, 2025).notes.some((n) => n.includes('Schlusszahlung')))
  const r = guessAt({ loans: [ended, { ...KFW, years: [] }] }, 2025)
  assert.deepEqual([r.after?.principalCents, r.notes.some((n) => n.includes('Schlusszahlung'))], [null, false])
})

test('am 31.12. ausgezahlt: Für dieses Jahr fehlt nichts', () => {
  const paidOut = { ...BANK_TERMS, paidOutOn: '2024-12-31' }
  assert.deepEqual([loanFlowsOf([paidOut], P, 2024), loanFlowsOf([paidOut], P, 2025).length], [[], 1])
  assert.equal(loanFlowsOf([{ ...paidOut, paidOutOn: '2024-12-30' }], P, 2024).length, 1)
})

test('Restschuld am Ende der Zinsbindung: ganz, als Anteil und mit Grund; nicht bei fremden Objekten', () => {
  const l = { ...SPLIT, terms: terms(3_600, 280_000, { fixedUntil: '2030-06-30' }) }
  const [end] = loanFixedEndsOf([l], P, '2026-12-23')
  if (!end || 'reason' in end) return assert.fail('keine Restschuld')
  assert.equal(end.ownCents, Math.round(end.balanceCents * 0.6))
  assert.deepEqual(loanFixedEndsOf([l], 'fremd', '2026-12-23'), [])
  assert.deepEqual(loanFixedEndsOf([{ ...l, terms: [{ ...l.terms[0], rateMilli: null } as Loan['terms'][number]] }], P, '2026-12-23').map((x) => 'reason' in x && x.reason), ['missingRate'])
})

const dec = (costItemId: string, decision: 'interest' | 'other' | 'none', loanId: string | null = null): ItemFinancing => ({ costItemId, decision, loanId })

test('Zinsposition mit falschem Jahr (Darlehen erst ab 2026): zählt als Finanzierungskosten, der Bericht nennt sie', () => {
  const r = rowAt({ items: [REPAIR, { id: 'Darlehenszinsen', amountCents: 500_000 }], loans: [{ ...BANK, paidOutOn: '2026-01-10', years: [] }], decisions: [dec('Darlehenszinsen', 'interest', 'Bankdarlehen')] })
  assert.equal(r.lines?.loanInterest, -500_000)
  assert.match(r.notes.join(' '), /5\.000,00 €, auf dieses Objekt entfällt.*Prüfen Sie ihr Jahr/, JSON.stringify(r.notes))
  assert.deepEqual([r.flowCents, r.after?.otherCents, r.after?.leftCents, r.after?.coverageHundredths], [2_280_000, 500_000, 1_780_000, null])
})
test('Zinsposition nach dem Ende des Darlehens', () => {
  const r = rowAt({ items: [REPAIR, { id: 'Darlehenszinsen', amountCents: 500_000 }], loans: [{ ...BANK, endsOn: '2024-12-31', years: [] }], decisions: [dec('Darlehenszinsen', 'interest', 'Bankdarlehen')] })
  assert.match(r.notes.join(' '), /5\.000,00 €/, JSON.stringify(r.notes))
})
test('Objekt später aus der Aufteilung genommen', () => {
  const r = rowAt({ items: [REPAIR, { id: 'Darlehenszinsen', amountCents: 500_000 }], loans: [{ ...BANK, splits: [{ validFrom: null, parts: [{ propertyId: 'q', unitId: null, amountCents: null }] }] }], decisions: [dec('Darlehenszinsen', 'interest', 'Bankdarlehen')] })
  assert.match(r.notes.join(' '), /5\.000,00 €/, JSON.stringify(r.notes))
})
test('Deckung: ein Cent zu wenig ist nicht 100 %', () => {
  const r = rowAt({ payments: [{ date: '2025-01-03', cents: 2_186_645 }], loans: [BANK, KFW] })
  assert.equal(r.after?.leftCents, -1)
  assert.ok((r.after?.coverageHundredths ?? 0) < 10_000, `Deckung ${r.after?.coverageHundredths}`)
})
test('andere Finanzierungskosten bei Eigennutzung: nur der vermietete Teil geht ab', () => {
  const c: Case = { selfUse: true, items: [{ id: 'Vorfälligkeitsentschädigung', amountCents: 500_000 }] }
  const plain = rowAt({ ...c, decisions: [dec('Vorfälligkeitsentschädigung', 'none')] })
  const other = rowAt({ ...c, decisions: [dec('Vorfälligkeitsentschädigung', 'other')] })
  assert.equal(plain.flowCents, 2_640_000 - 250_000)
  assert.equal(other.after?.leftCents, 2_640_000 - 250_000)
  assert.match(other.notes.join(' '), /privater? Teil.* 2\.500,00 €/)
  // Derselbe Anteil, wenn eine zugeordnete Zinsposition zurückfällt
  const back = rowAt({ ...c, loans: [{ ...BANK, paidOutOn: '2026-01-10', years: [] }], decisions: [dec('Vorfälligkeitsentschädigung', 'interest', 'Bankdarlehen')] })
  assert.equal(back.after?.leftCents, 2_640_000 - 250_000)
})
test('Zinsen im Jahr vor der ersten Zahlung', () => {
  const rows = rowsOf({ items: [REPAIR], loans: [{ ...BANK, paidOutOn: '2024-05-01', years: [year(400_000, 0, 2024), year(1_093_684, 646_316)] }], property: { ownershipTransferOn: '2024-06-01' } })
  assert.equal(rows.find((r) => r.year === 2024)?.after?.interestCents, 400_000, JSON.stringify(rows.map((r) => r.year)))
})
test('Zuschuss mit 0,00 € wird nicht genannt', () => {
  const l = loan({ id: 'L', years: [year(100, 100)], splits: [{ validFrom: null, parts: [{ propertyId: P, unitId: null, amountCents: 30_000_000 }] }, { validFrom: '2025-07-01', parts: [{ propertyId: 'q', unitId: null, amountCents: 30_000_000 }] }], repayments: [{ id: 'g', kind: 'grant', date: '2025-09-01', amountCents: 500_000, newLoanId: null }] })
  assert.doesNotMatch(rowAt({ loans: [l] }).notes.join(' '), / 0,00 €/)
})
test('Sondertilgung nach Verkauf/Archiv', () => {
  const rows = rowsOf({ items: [REPAIR], today: '2028-06-01', property: { archivedOn: '2026-03-01' }, tenancy: { end: '2026-02-28' }, loans: [{ ...BANK, years: [year(1, 1), year(1, 1, 2026), year(100_000, 100_000, 2027)] }] })
  assert.ok(rows.some((r) => r.year === 2027), JSON.stringify(rows.map((r) => r.year)))
})

test('ganz selbst bewohntes Haus mit Darlehen: weiterhin kein Geldfluss', () => {
  const own = { units: [{ id: 'A', propertyId: P, name: 'EG', areaM2: 50, participates: false, selfUsed: true }], tenancies: [] } as unknown as Partial<TaxSource>
  assert.deepEqual(run({ payments: [], loans: [BANK], extra: own }).data.cash, [])
})

test('abweichendes Wirtschaftsjahr: Zinsen und Position zählen im Kalenderjahr der Zahlung', () => {
  const c: Case = { property: { periodRules: { startMonth: 7, changes: [] } }, items: [{ id: 'Darlehenszinsen', amountCents: 1_093_684, period: '2025-07' as never, taxYear: 2026 }], loans: [{ ...BANK, years: [year(900_000, 100_000), year(1_093_684, 646_316, 2026)] }], decisions: [dec('Darlehenszinsen', 'interest', 'Bankdarlehen')] }
  assert.deepEqual([rowAt(c).lines?.loanInterest, rowAt(c).after?.interestCents, rowAt(c, 2026).lines?.loanInterest, rowAt(c, 2026).after?.interestCents], [0, 900_000, -1_093_684, 1_093_684])
  assert.doesNotMatch(rowAt(c, 2026).notes.join(' '), /Kostenposition/)
})

test('auf Jahre verteilte Position: Zugeordnet zählt sie einmal, im Jahr der Zahlung', () => {
  const c: Case = { items: [{ id: 'Umbau', amountCents: 300_000, paidOn: '2025-03-01', spreadYears: 3 }], loans: [BANK], decisions: [dec('Umbau', 'other', 'Bankdarlehen')], today: '2028-06-01' }
  assert.deepEqual(rowsOf(c).map((r) => r.after?.otherCents), [300_000, 0, 0, 0])
})

test('Verkauf im Jahr: Zinsen bis zur Ablösung zählen, danach fehlt kein Jahreswert', () => {
  const c: Case = { items: [REPAIR], property: { archivedOn: '2026-06-01', archiveReason: 'verkauft' }, tenancy: { end: null }, today: '2028-01-10',
    loans: [{ ...BANK, years: [year(1_000_000, 600_000), year(400_000, 200_000, 2026)], repayments: [{ id: 'x', kind: 'extra', date: '2026-06-02', amountCents: 5_000_000, newLoanId: null }], endsOn: '2026-06-02' }] }
  const rows = rowsOf(c)
  assert.deepEqual(rows.map((r) => r.year), [2025, 2026])
  assert.deepEqual([rows[1]?.after?.interestCents, rows[1]?.after?.principalCents, rows[1]?.after?.extraCents], [400_000, 200_000, 5_000_000])
  assert.deepEqual(rows.flatMap((r) => r.missingLoans), [])
})

// ---------- Eigener Nachrechner: exakte Brüche mit BigInt, keine Funktion des Programms ----------

const DAY = 86_400_000
const dn = (s: string): number => Date.parse(`${s}T00:00:00Z`) / DAY
type Piece = { who: string; w: bigint }
function hare(total: number, ps: Piece[]): Map<string, number> {
  const sum = ps.reduce((a, p) => a + p.w, 0n)
  const rows = ps.map((p) => ({ ...p, q: (BigInt(total) * p.w) / sum, r: (BigInt(total) * p.w) % sum }))
  let left = total - Number(rows.reduce((a, x) => a + x.q, 0n))
  rows.sort((a, b) => (a.r > b.r ? -1 : a.r < b.r ? 1 : a.who < b.who ? -1 : 1))
  const out = new Map<string, number>()
  for (const x of rows) out.set(x.who, Number(x.q) + (left-- > 0 ? 1 : 0))
  return out
}
const pieces = (l: Loan, day: string): Piece[] => {
  const s = [...l.splits].filter((x) => x.validFrom === null || x.validFrom <= day).sort((a, b) => ((a.validFrom ?? '') < (b.validFrom ?? '') ? -1 : 1)).at(-1)!
  const whole = BigInt(l.amountCents ?? 1)
  const ps = s.parts.map((p) => ({ who: `${p.propertyId}/${p.unitId ?? ''}`, w: p.amountCents === null ? whole : BigInt(p.amountCents) }))
  const rest = whole - ps.reduce((a, p) => a + p.w, 0n)
  return rest > 0n ? [...ps, { who: '', w: rest }] : ps
}
function yearPieces(l: Loan, y: number): Piece[] {
  let a = dn(`${y}-01-01`), b = dn(`${y}-12-31`)
  if (l.paidOutOn && dn(l.paidOutOn) > a) a = dn(l.paidOutOn)
  if (l.endsOn && dn(l.endsOn) < b) b = dn(l.endsOn)
  if (a > b) { a = dn(`${y}-01-01`); b = dn(`${y}-12-31`) }
  const acc = new Map<string, bigint>()
  for (let d = a; d <= b; d++) for (const p of pieces(l, new Date(d * DAY).toISOString().slice(0, 10))) acc.set(p.who, (acc.get(p.who) ?? 0n) + p.w)
  return [...acc].map(([who, w]) => ({ who, w }))
}
const of = (m: Map<string, number>, id: string) => [...m].reduce((a, [k, v]) => a + (id === '' ? (k === '' ? v : 0) : k.startsWith(id + '/') ? v : 0), 0)

test('Zufall: Geldfluss nach Raten gegen den eigenen Nachrechner, je Objekt und zusammen', () => {
  const seen = { rows: 0, nulls: 0, negative: 0, uncovered: 0 }
  for (let seed = 1; seed <= 200; seed++) {
    let st = seed * 48271 % 2147483647
    const rnd = () => (st = st * 48271 % 2147483647) / 2147483647
    const int = (m: number) => Math.floor(rnd() * m)
    const date = (y: number) => `${y}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const loans: Loan[] = Array.from({ length: int(4) }, (_, i) => {
      const amount = 1_000_000 + int(40_000_000)
      const parts = () => { const k = int(4); if (k === 0) return [{ propertyId: rnd() < 0.5 ? P : 'q', unitId: null, amountCents: null }]
        const a = 1 + int(amount / 3), b = 1 + int(amount / 3), c = 1 + int(amount / 3)
        const full = rnd() < 0.3 ? amount - a - b : c
        return [{ propertyId: P, unitId: null, amountCents: a }, { propertyId: 'q', unitId: null, amountCents: b }, ...(k > 1 ? [{ propertyId: 'q', unitId: 'A', amountCents: full }] : [])] }
      return loan({ id: `L${i}`, amountCents: amount, paidOutOn: rnd() < 0.3 ? date(2025) : '2020-01-01', endsOn: rnd() < 0.3 ? date(2027) : null,
        splits: [{ validFrom: null, parts: parts() }, ...(rnd() < 0.4 ? [{ validFrom: date(2026), parts: parts() }] : [])],
        years: [2025, 2026, 2027, 2028].filter(() => rnd() < 0.9).map((y) => ({ year: y, interestCents: rnd() < 0.06 ? null : int(2_000_000), principalCents: rnd() < 0.06 ? null : int(2_000_000), balanceCents: null })),
        repayments: Array.from({ length: int(4) }, (_, j) => ({ id: `L${i}r${j}`, kind: (['extra', 'grant', 'payoff'] as const)[int(j === 0 ? 3 : 2)]!, date: date(2025 + int(4)), amountCents: 1 + int(900_000), newLoanId: null })) })
    })
    // Liegt das Ende deutlich nach der Ablösung, hängt es am Betrag; das prüft loanLife.test.ts, hier bleibt es ohne Schwellen
    for (const l of loans) if (l.endsOn !== null && l.repayments.some((r) => r.kind === 'payoff' && dn(l.endsOn ?? '') - dn(r.date) > 31)) l.endsOn = null
    const mk = (id: string): Case => {
      const items: Item[] = [], decisions: ItemFinancing[] = []
      for (let k = int(5); k > 0; k--) { const cid = `${id}${k}`; items.push({ id: cid, amountCents: 1 + int(900_000), period: `202${5 + int(4)}-01` as never, description: rnd() < 0.4 ? 'Darlehenszinsen' : 'Reparatur' })
        if (loans[0] && rnd() < 0.6) { const d = (['interest', 'other', 'none'] as const)[int(3)]!; decisions.push({ costItemId: cid, decision: d, loanId: d === 'interest' ? loans[0].id : null }) } }
      return { id, items, decisions, loans, payments: [2025, 2026, 2027, 2028].map((y) => ({ date: `${y}-02-03`, cents: 1 + int(4_000_000) })), today: '2028-12-31' }
    }
    const cs = [mk(P), mk('q')]
    // Ohne Konditionen und ohne Restschuld laut Bank beendet die Ablösung das Darlehen, was immer sie beträgt; eine vor der
    // Auszahlung zählt nicht. Bis 31 Tage nach dem eingetragenen Ende bleibt es bei diesem.
    const ends = (l: Loan): string | null => {
      const payoff = l.repayments.find((r) => r.kind === 'payoff' && r.date >= (l.paidOutOn ?? ''))?.date
      if (payoff === undefined || l.endsOn === null) return payoff ?? l.endsOn
      return payoff < l.endsOn || dn(payoff) - dn(l.endsOn) > 31 ? payoff : l.endsOn
    }
    const expect = (list: Case[], y: number) => {
      let inc = 0, cost = 0, other = 0, int_: number | null = 0, pri: number | null = 0, extra = 0, rest: number | null = 0
      const touched = new Set<string>()
      for (const c of list) {
        // Zugeordnete Zinsen fallen weg, wenn das Darlehen in dem Jahr etwas kostet, sonst gehen sie nach den Raten ab
        let booked = 0, covered = false
        for (const p of c.payments!) if (p.date.startsWith(String(y))) inc += p.cents
        for (const i of c.items!) if (String(i.period).startsWith(String(y))) {
          const d = c.decisions!.find((x) => x.costItemId === i.id)?.decision
          if (d === 'other') other += i.amountCents
          else if (d === 'interest') booked += i.amountCents
          else if (d === 'none' || (d === undefined && i.description === 'Reparatur')) cost += i.amountCents
        }
        for (const l of loans) {
          const yr = l.years.find((v) => v.year === y), yp = yearPieces(l, y)
          const pays = l.repayments.filter((r) => r.date.startsWith(String(y))).map((r) => ({ r, m: hare(r.amountCents, pieces(l, r.date)) }))
          const e = ends(l), exists = (l.paidOutOn! <= `${y}-12-31`) && (e === null || e >= `${y}-01-01`)
          const has = yr && (yr.interestCents !== null || yr.principalCents !== null)
          if (!has && !pays.length && !exists) continue
          if (!yp.some((p) => p.who.startsWith(c.id + '/')) && !pays.some((p) => of(p.m, c.id!) !== 0)) continue
          if (l.id === 'L0') covered = true
          const share = (v: number | null | undefined, id: string) => (v == null ? (has || exists ? null : 0) : of(hare(v, yp), id))
          const add = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b)
          int_ = add(int_, share(yr?.interestCents, c.id!)); pri = add(pri, share(yr?.principalCents, c.id!))
          for (const p of pays) if (p.r.kind === 'extra') extra += of(p.m, c.id!)
          if (!touched.has(l.id)) { touched.add(l.id)
            rest = add(add(rest, share(yr?.interestCents, '')), share(yr?.principalCents, ''))
            if (rest !== null) for (const p of pays) if (p.r.kind === 'extra') rest += of(p.m, '') }
        }
        if (!covered) other += booked
      }
      const left = int_ === null || pri === null ? null : inc - cost - int_ - pri - extra - other
      return { flow: inc - cost, int: int_, pri, extra, other, rest, left }
    }
    for (const list of [[cs[0]!], [cs[1]!], cs]) for (const r of rowsOf(...list)) {
      if (!r.after) continue
      const e = expect(list, r.year)
      assert.deepEqual({ flow: r.flowCents, int: r.after.interestCents, pri: r.after.principalCents, extra: r.after.extraCents, other: r.after.otherCents, rest: r.after.restCents, left: r.after.leftCents }, e, `Start ${seed}, ${r.year}, ${list.map((c) => c.id)}\n${JSON.stringify(loans)}`)
      seen.rows++
      if (e.left === null) seen.nulls++
      else if (e.left < 0) seen.negative++
      if (r.notes.some((x) => x.includes('entfällt in diesem Jahr aber kein Teil'))) seen.uncovered++
    }
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n >= 20, `zu selten geprüft: ${k} (${n})`)
})

test('Haus bis 2024 selbst bewohnt, ab 2025 vermietet: Raten der eigenen Wohnzeit sind kein Geldfluss der Vermietung', () => {
  const units = [{ id: 'A', propertyId: P, name: 'EG', areaM2: 100, participates: false, selfUsed: true, usageChanges: [{ from: '2025-01-01', usage: 'vermietet' }] }]
  const L = loan({ id: 'L', years: [2022, 2023, 2024, 2025].map((y) => year(1_000_000, 500_000, y)) })
  const rows = rowsOf({ items: [REPAIR], loans: [L], extra: { units } as never })
  assert.deepEqual([rows.find((r) => r.year === 2025)?.after?.interestCents, rows.filter((r) => r.year < 2026).flatMap((r) => r.missingLoans)], [1_000_000, []])
  assert.ok(!rows.some((r) => r.year < 2025 && (r.after?.leftCents ?? 0) < 0 && !/selbst|Eigennutz/.test(r.notes.join(' '))))
})

test('Jahre nur mit Raten ändern Rendite und die übrigen Jahre nicht, auch über zwei Objekte', () => {
  const L = loan({ id: 'L', paidOutOn: '2022-01-01', years: [year(100_000, 50_000, 2022), year(1, 1)] })
  const c: Case = { items: [REPAIR] }
  const a = run(c), b = run({ ...c, loans: [L] })
  assert.deepEqual(returnRows([a.data]).filter((r) => r.year >= 2025), returnRows([b.data]).filter((r) => r.year >= 2025))
  const rows = rowsOf({ ...c, loans: [L] })
  assert.equal(rows[0]?.after?.leftCents, -150_000)
  const two = rowsOf({ ...c, loans: [L] }, { ...c, id: 'q' })
  assert.equal(two.find((r) => r.year === 2025)?.after?.leftCents, 2 * 2_280_000 - 2)
})

test('Zufall: kein Geld verschwindet, keins zählt doppelt; Eigennutzung mit unterjährigem Wechsel', () => {
  let n = 0, un = 0, priv = 0
  for (let seed = 1; seed <= 120; seed++) {
    let st = seed * 48271 % 2147483647
    const rnd = () => (st = st * 48271 % 2147483647) / 2147483647
    const int = (m: number) => Math.floor(rnd() * m)
    const d = (y: number) => `${y}-${String(1 + int(12)).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const months = (y: number) => `${y}-${String(1 + int(12)).padStart(2, '0')}-01`
    const self = rnd() < 0.5
    const units = [{ id: 'A', propertyId: P, name: 'EG', areaM2: 40 + int(60), participates: true },
      { id: 'B', propertyId: P, name: 'OG', areaM2: 40 + int(60), participates: !self, selfUsed: self, usageChanges: rnd() < 0.7 ? [{ from: months(2026), usage: self ? 'vermietet' : 'eigen' }] : [] }]
    const kind = int(5)
    const only = (p: string) => [{ validFrom: null, parts: [{ propertyId: p, unitId: null, amountCents: null }] }]
    // 0 läuft, 1 beginnt später, 2 beendet, 3 anderes Haus, 4 ab Mitte 2026 anderes Haus
    const l = loan({ id: 'L', paidOutOn: kind === 1 ? d(2027) : '2020-01-01', endsOn: kind === 2 ? d(2025) : null,
      splits: kind === 3 ? only('q') : kind === 4 ? [...only(P), { validFrom: d(2026), parts: [{ propertyId: 'q', unitId: null, amountCents: null }] }] : only(P),
      years: [2025, 2026, 2027].filter((y) => (kind === 1 ? y === 2027 : kind === 2 ? y === 2025 : true)).map((y) => year(int(900_000), int(900_000), y)) })
    const items: Item[] = Array.from({ length: 1 + int(4) }, (_, i) => ({ id: `k${i}`, description: `Lastschrift ${i}`, amountCents: 1 + int(700_000), period: `202${5 + int(3)}-01` as never, ...(rnd() < 0.4 ? { paidOn: d(2025 + int(3)) } : {}), ...(rnd() < 0.3 ? { taxUnits: undefined } : {}) }))
    const target = items[0]!
    const rows = (decision: ItemFinancing[], list = items) => { const c: Case = { items: list, loans: [l], decisions: decision, extra: { units } as never, today: '2028-06-01', payments: [2025, 2026, 2027].map((y) => ({ date: `${y}-02-01`, cents: 900_000 })) }; return { rows: rowsOf(c), cash: run(c).data.cash } }
    const pick = (x: ItemFinancing['decision']) => rows([{ costItemId: target.id, decision: x, loanId: x === 'interest' ? 'L' : null }])
    const [none, other, interest, without] = [pick('none'), pick('other'), pick('interest'), rows([], items.slice(1))]
    for (const r of none.rows) {
      const at = `Start ${seed} (${kind}), ${r.year}`
      const o = other.rows.find((x) => x.year === r.year), i = interest.rows.find((x) => x.year === r.year), w = without.rows.find((x) => x.year === r.year)
      assert.equal(o?.after?.leftCents, r.after?.leftCents, `${at}: andere wie gewöhnliche`)
      const y = interest.cash.find((x) => x.year === r.year)
      const dec = y?.ok ? y.decided?.[0] : undefined
      if (!dec) { assert.equal(i?.after?.leftCents, r.after?.leftCents, `${at}: anderes Jahr`); continue }
      n++
      if (dec.uncovered) {
        un++
        assert.equal(i?.after?.leftCents, r.after?.leftCents, `${at}: ungedeckt zählt`)
        assert.match(i?.notes.join(' ') ?? '', /kein Teil des Darlehens/, at)
      } else if (w) assert.equal(i?.after?.leftCents, w.after?.leftCents, `${at}: gedeckt zählt nur die Bank`)
      if (/private Teil/.test(i?.notes.join(' ') ?? '')) priv++
    }
  }
  assert.ok(n > 60 && un > 12 && priv > 3, JSON.stringify({ n, un, priv }))
})

test('Haus nur einen Teil des Jahres selbst bewohnt: Die Raten zählen ganz, ein Hinweis am Wechseljahr sagt es', () => {
  const home = { id: 'A', propertyId: P, name: 'EG', areaM2: 100, participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }
  const L = loan({ id: 'L', years: [2023, 2024, 2025, 2026].map((y) => year(1_000_000, 500_000, y)) })
  const c = (units: unknown[], loans = [L]): Case => ({ items: [REPAIR], loans, extra: { units } as never, payments: [{ date: '2025-08-01', cents: 1_000_000 }, { date: '2026-02-01', cents: 1_000_000 }], today: '2027-02-01' })
  const hinted = (x: Case) => rowsOf(x).filter((r) => /Einen Teil des Jahres ganz selbst bewohnt.*das ganze Jahr/.test(r.notes.join(' '))).map((r) => r.year)
  assert.equal(rowAt(c([home])).after?.interestCents, 1_000_000)
  assert.deepEqual(hinted(c([home])), [2025])
  assert.deepEqual(hinted(c([{ ...home, selfUsed: false, participates: true, usageChanges: [{ from: '2026-04-01', usage: 'eigen' }] }])), [2026])
  assert.deepEqual(hinted(c([home], [])), [], 'ohne Raten')
  // Geschätzte Raten zählen nur mit dem Häkchen, der Hinweis ebenso
  const guess = loan({ id: 'L', terms: [{ validFrom: null, rateMilli: 3_800, paymentCents: 145_000, repaymentKind: 'annuity', fixedUntil: null }] })
  const said = (estimates: boolean) => cashRows([{ name: 'Haus', years: run(c([home], [guess])).data.cash }], false, estimates).filter((r) => r.notes.some((n) => n.startsWith('Einen Teil des Jahres'))).map((r) => r.year)
  assert.deepEqual([said(true), said(false)], [[2025], []])
  assert.deepEqual(hinted(c([home, { id: 'B', propertyId: P, name: 'OG', areaM2: 50, participates: true }])), [], 'eine Wohnung war immer vermietet')
  assert.deepEqual(hinted(c([{ ...home, usageChanges: [{ from: '2025-01-01', usage: 'vermietet' }] }])), [], 'Wechsel zum Jahresbeginn')
})
