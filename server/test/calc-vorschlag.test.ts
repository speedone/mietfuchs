// Vorschlag nach § 560 Abs. 4 BGB im Rumpfzeitraum (#208, Entwurf 3.7, Testfälle Z-B5/R5/A11,
// C5, D3, D3 fest, R11, B4, A1 aus 12.2). Ein Mieter, eine Wohnung: Sein Anteil ist der ganze
// Betrag, und die Zahlen lassen sich gegen den Entwurf lesen.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { annualFactors } from '../src/prepaymentSuggestion.ts'
import { makeDice } from '../../shared/testing/random.ts'
import { snapshotOfPeriod, type SnapshotCostItem, type SnapshotSource } from '../src/snapshot.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { onlyVersion } from '../../shared/law/register.ts'
import { periodKey, periodOfKey, previousPeriod } from '../../shared/period.ts'
import type { BillingPeriod, PeriodRules } from '../../shared/types.ts'

const table = () => onlyVersion(hkvDegreeDays).value
const WINTER: PeriodRules = { startMonth: 1, changes: ['2025-05'] }
const SOMMER: PeriodRules = { startMonth: 5, changes: ['2025-09'] }
const of = (rules: PeriodRules, key: string): BillingPeriod => periodOfKey(rules, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)

const haus = (costItems: SnapshotCostItem[], end: string | null = null): SnapshotSource => ({
  units: [{ id: 'u1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [{ id: 't1', unitId: 'u1', tenantName: 'A', persons: 1, personHistory: [{ from: '2024-01-01', persons: 1 }], start: '2024-01-01', end, prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [] }],
  costItems, meters: [], readings: [], payments: [], closedSettlements: [],
})
const settle = (rules: PeriodRules, key: string, items: SnapshotCostItem[], end: string | null = null) => {
  const p = of(rules, key)
  return computeSettlement(snapshotOfPeriod(haus(items, end), p, previousPeriod(rules, p)))
}
const vorschlag = (rules: PeriodRules, key: string, items: SnapshotCostItem[]) =>
  settle(rules, key, items).statements[0]?.suggestedMonthlyCents ?? assert.fail('kein Mieter')

let n = 0
const kalt = (key: string, amountCents: number, from?: string, to?: string): SnapshotCostItem =>
  ({ id: `k${++n}`, period: periodKey(key), category: 'Müllabfuhr', description: 'Müll', amountCents, key: 'area', ...(from && to ? { serviceFrom: from, serviceTo: to } : {}) })
const heiz = (key: string, description: string, amountCents: number, over: Partial<SnapshotCostItem> = {}): SnapshotCostItem =>
  ({ id: `h${++n}`, period: periodKey(key), category: 'Heizung und Warmwasser', description, amountCents, key: 'amounts', tenancyAmounts: { t1: amountCents }, ...over })
const brennstoff = (key: string, amountCents: number, from?: string, to?: string): SnapshotCostItem =>
  heiz(key, 'Gas', amountCents, { heatingPart: 'fuel', ...(from && to ? { serviceFrom: from, serviceTo: to } : {}) })

test('Winter-Rumpf: kalt nach Tagen, Brennstoff nach Gradtagen, Jahreswartung mit dem Jahresbetrag: 228 € (Z-B5, A11)', () => {
  const items = [
    kalt('2025-01', 40000, '2025-01-01', '2025-04-30'),
    brennstoff('2025-01', 70000, '2025-01-01', '2025-04-30'),
    heiz('2025-01', 'Wartung', 20000, { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }),
  ]
  // 400 · 365/120/12 = 101,39; 700 / 0,530 / 12 = 110,06; 200 / 12 = 16,67 → 228,12 → 228 €
  assert.equal(vorschlag(WINTER, '2025-01', items), 22800)
})

test('Derselbe Rumpf, die Wartung ist nur der Anteil Januar bis April: 262 € (A11)', () => {
  const items = [
    kalt('2025-01', 40000, '2025-01-01', '2025-04-30'),
    brennstoff('2025-01', 70000, '2025-01-01', '2025-04-30'),
    heiz('2025-01', 'Wartung', 20000, { serviceFrom: '2025-01-01', serviceTo: '2025-04-30' }),
  ]
  assert.equal(vorschlag(WINTER, '2025-01', items), 26200)
})

test('Sommer-Rumpf 01.05.–31.08.: Brennstoff 80 € bei 80 ‰ und Jahreswartung: 100 € (Z-B5)', () => {
  const items = [
    brennstoff('2025-05', 8000, '2025-05-01', '2025-08-31'),
    heiz('2025-05', 'Wartung', 20000, { serviceFrom: '2025-05-01', serviceTo: '2026-04-30' }),
  ]
  assert.equal(of(SOMMER, '2025-05').short, true)
  assert.equal(vorschlag(SOMMER, '2025-05', items), 10000)
})

test('Gas-Jahresrechnung 01.03.2024–28.02.2025 im Rumpf: Jahresbetrag 2.400 € → 200 € (C5)', () => {
  assert.equal(vorschlag(WINTER, '2025-01', [brennstoff('2025-01', 240000, '2024-03-01', '2025-02-28')]), 20000)
})

test('Zwei Brennstoffrechnungen über die Vereinigung ihrer Leistungszeiträume: 110,06 € statt 223,21 € (D3)', () => {
  const p = of(WINTER, '2025-01')
  const items = [brennstoff('2025-01', 40000, '2025-01-01', '2025-02-28'), brennstoff('2025-01', 30000, '2025-03-01', '2025-04-30')]
  const basis = annualFactors(p, items, null, table)
  assert.ok(basis.ok)
  const monatlich = items.reduce((a, i) => a + i.amountCents * (basis.factors.get(i.id) ?? 0), 0) / 12
  assert.equal((monatlich / 100).toFixed(2), '110.06')
})

test('Feste Positionen derselben Art über die Vereinigung: 30,42 € statt 60,85 € (D3 der achten Fassung)', () => {
  const p = of(WINTER, '2025-01')
  const items = [
    heiz('2025-01', 'Fernwärme Grundpreis', 6000, { serviceFrom: '2025-01-01', serviceTo: '2025-02-28' }),
    heiz('2025-01', 'Fernwärme Grundpreis', 6000, { serviceFrom: '2025-03-01', serviceTo: '2025-04-30' }),
    brennstoff('2025-01', 1000, '2025-01-01', '2025-04-30'),
  ]
  const basis = annualFactors(p, items, null, table)
  assert.ok(basis.ok)
  const grundpreis = items.slice(0, 2).reduce((a, i) => a + i.amountCents * (basis.factors.get(i.id) ?? 0), 0) / 12
  assert.equal((grundpreis / 100).toFixed(2), '30.42')
})

test('Gasrechnung mit Leistungszeitraum neben einer Öllieferung ohne: kein Vorschlag für den ganzen Heizanteil (R11)', () => {
  const s = settle(WINTER, '2025-01', [kalt('2025-01', 40000), brennstoff('2025-01', 70000, '2025-01-01', '2025-04-30'), brennstoff('2025-01', 300000)])
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 0)
  const n = s.notices.find((x) => x.code === 'prepayment.no-suggestion') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'hint')
  assert.match(n.text, /Aus einer Lieferung lässt sich der Jahresverbrauch nicht ableiten; den Vorschlag gibt es nach der nächsten vollen Abrechnung\./)
})

test('Öllieferung ohne Leistungszeitraum und ohne volle Vorperiode: kein Vorschlag (B4)', () => {
  const s = settle(WINTER, '2025-01', [brennstoff('2025-01', 300000)])
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 0)
  assert.ok(s.notices.some((x) => x.code === 'prepayment.no-suggestion'))
})

test('Öllieferung ohne Leistungszeitraum mit voller Vorperiode: nach der letzten Abrechnung (B4, VIII ZR 294/10)', () => {
  // 2024 ist ein volles Kalenderjahr mit 3.000 € Brennstoff; im Rumpf kamen 1.000 € dazu. Der
  // Jahresbetrag ist der des Vorjahres, also 250 € im Monat.
  const vorjahr = brennstoff('2024-01', 300000)
  const p = of(WINTER, '2025-01')
  const jetzt = brennstoff('2025-01', 100000)
  const s = computeSettlement(snapshotOfPeriod(haus([vorjahr, jetzt]), p, previousPeriod(WINTER, p)))
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 25000)
})

test('Heizpositionen ohne Kennzeichnung als Brennstoff: kein Vorschlag, Hinweis zum Kennzeichnen (D-R5, A1)', () => {
  const s = settle(WINTER, '2025-01', [kalt('2025-01', 40000), heiz('2025-01', 'Gas', 70000, { serviceFrom: '2025-01-01', serviceTo: '2025-04-30' })])
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 0)
  const n = s.notices.find((x) => x.code === 'prepayment.no-suggestion') ?? assert.fail('kein Hinweis')
  assert.match(n.text, /Kennzeichnen Sie die Brennstoffrechnung/)
})

test('Nur kalte Kosten im Rumpf: nach Tagen, kein Hinweis', () => {
  const s = settle(WINTER, '2025-01', [kalt('2025-01', 40000, '2025-01-01', '2025-04-30')])
  // 400 · 365/120/12 = 101,39 → 101 €
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 10100)
  assert.equal(s.notices.some((x) => x.code === 'prepayment.no-suggestion'), false)
})

test('Endet das Mietverhältnis im Rumpf, gibt es keinen Vorschlag und keinen Hinweis', () => {
  const s = settle(WINTER, '2025-01', [brennstoff('2025-01', 300000)], '2025-03-31')
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 0)
  assert.equal(s.notices.some((x) => x.code === 'prepayment.no-suggestion'), false)
})

test('Schaltjahr: Jahreswartung 2028 zählt mit dem Jahresbetrag, der 29.02. mit 150/29 (Review Focus 5)', () => {
  const rules: PeriodRules = { startMonth: 1, changes: ['2028-05'] }
  const p = of(rules, '2028-01')
  const wartung = heiz('2028-01', 'Wartung', 36600, { serviceFrom: '2028-01-01', serviceTo: '2028-12-31' })
  const gas = brennstoff('2028-01', 53000, '2028-01-01', '2028-04-30')
  const basis = annualFactors(p, [wartung, gas], null, table)
  assert.ok(basis.ok)
  assert.equal(basis.factors.get(wartung.id), 1, '366 Tage ab 01.01.2028 sind zwölf Monate')
  assert.ok(Math.abs((basis.factors.get(gas.id) ?? 0) - 1000 / 530) < 1e-9, 'Januar bis April 2028 sind 530 ‰, mit dem 29.02.')
})

test('Ein voller Zeitraum rechnet wie bisher', () => {
  const s = settle({ startMonth: 1, changes: [] }, '2025-01', [kalt('2025-01', 120000)])
  // 1.200 € / 12 = 100 €
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 10000)
})

// Durchsicht von #226 (M3): Kalte Kosten werden mit den Tagen ihres Leistungszeitraums im Rumpf
// hochgerechnet, gleichartige über die Vereinigung (wie D3); ohne Leistungszeitraum gar nicht.
test('Kalt: zwei Müllrechnungen Januar/Februar und März/April zusammen über die Vereinigung, nicht je für sich (M3)', () => {
  // 400 € über 120 Tage: 400 · 365/120 / 12 = 101,39 → 101 €. Je für sich hochgerechnet wären es
  // 200 · 365/59 + 200 · 365/61 im Jahr, also über 200 € im Monat.
  const items = [kalt('2025-01', 20000, '2025-01-01', '2025-02-28'), kalt('2025-01', 20000, '2025-03-01', '2025-04-30')]
  assert.equal(vorschlag(WINTER, '2025-01', items), 10100)
})

test('Kalt: ein Teil einer Jahresrechnung zählt mit den Tagen, die im Rumpf liegen (M3)', () => {
  // Grundsteuer 480 €, davon 157,81 € im Rumpf: 157,81 · 365/120 = 480 € im Jahr, 40 € im Monat.
  assert.equal(vorschlag(WINTER, '2025-01', [kalt('2025-01', 15781, '2025-01-01', '2025-12-31')]), 4000)
})

test('Kalt ohne Leistungszeitraum: als Jahresbetrag, nicht hochgerechnet, mit Hinweis (M3)', () => {
  const s = settle(WINTER, '2025-01', [kalt('2025-01', 40000)])
  // 400 / 12 = 33,33 → 33 €
  assert.equal(s.statements[0]?.suggestedMonthlyCents, 3300)
  const n = s.notices.find((x) => x.code === 'prepayment.annual-assumed') ?? assert.fail('kein Hinweis')
  assert.equal(n.level, 'hint')
  assert.match(n.text, /„Müll“ hat keinen Leistungszeitraum/)
})

test('Kalt: eine Rechnung nur für April wird auf zwölf Monate hochgerechnet, nicht auf die 120 Tage des Rumpfs (M3)', () => {
  // 100 € für 30 Tage: 100 · 365/30 / 12 = 101,39 → 101 €. Nach den Tagen des Rumpfs wären es 25 €.
  assert.equal(vorschlag(WINTER, '2025-01', [kalt('2025-01', 10000, '2025-04-01', '2025-04-30')]), 10100)
})

test('Rumpf mit CO₂-Abzugszeile (Heizung PR 6, Durchsicht M-4): die Abzugszeile wird mit dem Faktor ihrer Heizkosten hochgerechnet', () => {
  const p = of(WINTER, '2025-01')
  const gas = { ...brennstoff('2025-01', 70000, '2025-01-01', '2025-04-30'), heatingPlantId: 'hp' }
  const mit = computeSettlement({
    ...snapshotOfPeriod(haus([gas]), p, previousPeriod(WINTER, p)),
    heatingPlants: [{ id: 'hp', energy: 'gas', method: 'service', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null }],
    co2Statements: [{
      heatingPeriodId: 'h', plantId: 'hp', period: p.key, method: 'serviceShown', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null,
      serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: 7000, serviceUsersTotalCents: 70000, serviceUsersTotalApprox: false,
      serviceUnitsCount: 1, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [],
    }],
  })
  const st = mit.statements[0] ?? assert.fail('kein Mieter')
  assert.equal(st.totalShareCents, 63000)
  // Dasselbe wie ohne CO₂ mit 630 € Brennstoff: Der Abzug gehört zu denselben Heizkosten.
  assert.equal(st.suggestedMonthlyCents, vorschlag(WINTER, '2025-01', [brennstoff('2025-01', 63000, '2025-01-01', '2025-04-30')]))
})

// ---------- Genau ein halber Euro (#1614) ----------

// Rumpf Mai bis Dezember. Die Tabelle der Gradtage zählt dafür 470 von 1.000 Teilen eines Jahres (40 im Sommer, dazu 30, 80, 120, 160
// und der Mai mit 40).
const AB_MAI: PeriodRules = { startMonth: 5, changes: ['2026-01'] }
const abMai = (amountCents: number): number => vorschlag(AB_MAI, '2025-05', [brennstoff('2025-05', amountCents, '2025-05-01', '2025-12-31')])

test('#1614: Genau ein halber Euro wird aufgerundet, ein Cent daneben nicht verschoben', () => {
  assert.deepEqual([of(AB_MAI, '2025-05').to, of(AB_MAI, '2025-05').short], ['2025-12-31', true])
  // 741,66 € × 1000 / 470 / 12 = 131,50 € → 132 €. 741,65 € ergeben 131,498 € → 131 €, 741,67 € ergeben 131,502 € → 132 €.
  assert.deepEqual([74165, 74166, 74167].map(abMai), [13100, 13200, 13200])
  // Im Teiljahr: Einzug am 03.10.2025, 90 von 365 Tagen. 108,00 € × 365 / 90 / 12 = 36,50 € → 37 €, 107,99 € ergeben 36,497 € → 36 €,
  // 108,01 € ergeben 36,503 € → 37 €.
  const teiljahr = (amountCents: number): number => {
    const src = haus([{ ...kalt('2025-01', amountCents), key: 'amounts', tenancyAmounts: { t1: amountCents } }])
    const p = of({ startMonth: 1, changes: [] }, '2025-01')
    const s = computeSettlement(snapshotOfPeriod({ ...src, tenancies: src.tenancies.map((t) => ({ ...t, start: '2025-10-03' })) }, p, previousPeriod({ startMonth: 1, changes: [] }, p)))
    assert.equal(s.statements[0]?.days, 90)
    return s.statements[0]?.suggestedMonthlyCents ?? assert.fail('kein Mieter')
  }
  assert.deepEqual([10799, 10800, 10801].map(teiljahr), [3600, 3700, 3700])
  // Volles Jahr: 1.577,88 € / 12 = 131,49 €, 1.578,00 € / 12 = 131,50 €, 1.578,12 € / 12 = 131,51 €
  assert.deepEqual([157788, 157800, 157812].map((c) => vorschlag({ startMonth: 1, changes: [] }, '2025-01', [kalt('2025-01', c)])), [13100, 13200, 13200])
})

test('Invariante (#1614): Der Vorschlag im Rumpf ist der in ganzen Zahlen gerundete, auch genau auf dem halben Euro', () => {
  // Unabhängig gerechnet mit BigInt, ohne Bruch: Kalte Kosten zählen mit 365/245 (Mai bis Dezember), Brennstoff mit 1000/470, die Wartung
  // über ein ganzes Jahr mit 1. Gemeinsamer Nenner 245 × 470; kaufmännisch gerundet ist floor((2 × Zähler + Nenner) / (2 × Nenner)).
  const dice = makeDice(1614)
  let halves = 0
  for (let i = 0; i < 1500; i++) {
    const kind = dice(3)
    // Jeder dritte Bestand liegt genau auf dem halben Euro: 47 Cent Brennstoff sind 100 Cent im Jahr, 49 Cent kalt sind 73.
    const [cold, fuel] = kind === 0 ? [0, 47 * (12 * dice(400) + 6)] : [dice(300000), 100 + dice(300000)]
    const fixed = kind === 1 ? dice(50000) : 0
    const items = [
      ...(cold > 0 ? [kalt('2025-05', cold, '2025-05-01', '2025-12-31')] : []),
      brennstoff('2025-05', fuel, '2025-05-01', '2025-12-31'),
      ...(fixed > 0 ? [heiz('2025-05', 'Wartung', fixed, { serviceFrom: '2025-05-01', serviceTo: '2026-04-30' })] : []),
    ]
    const numerator = BigInt(cold) * 365n * 470n + BigInt(fuel) * 1000n * 245n + BigInt(fixed) * 245n * 470n
    const denominator = 245n * 470n * 1200n
    const euro = (2n * numerator + denominator) / (2n * denominator)
    if ((2n * numerator) % denominator === 0n && ((2n * numerator) / denominator) % 2n === 1n) halves += 1
    assert.equal(vorschlag(AB_MAI, '2025-05', items), Number(euro) * 100, `Lauf ${i}: kalt ${cold}, Brennstoff ${fuel}, Wartung ${fixed}`)
  }
  assert.ok(halves > 300, `nur ${halves} genaue Hälften`)
})
