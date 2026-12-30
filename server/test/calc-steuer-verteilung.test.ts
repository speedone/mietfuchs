// Größeren Erhaltungsaufwand verteilen (§ 82b EStDV, #262 PR 2): die Rechnung der Steuerübersicht, mit Handrechnung.
// Entwurf docs/superpowers/specs/2026-10-30-erhaltungsaufwand-verteilen-design.md, E-3 bis E-7.
//
// § 82b Abs. 1 Satz 1 EStDV: Größere Aufwendungen für die Erhaltung von Gebäuden, die überwiegend Wohnzwecken dienen,
// kann der Steuerpflichtige abweichend von § 11 Abs. 2 EStG auf zwei bis fünf Jahre gleichmäßig verteilen. Verteilt
// wird D = Betrag − privat (Eigennutzung im Jahr des Abflusses, E-3), die erste Rate im Jahr des Abflusses, der Rest-Cent
// in den ersten Jahren (E-4). Bei verbilligter Vermietung wird jede Rate im Jahr ihres Abzugs mit der Quote dieses
// Jahres gekürzt (Anleitung zur Anlage V 2024, S. 7: Aufwendungen in den Zeilen 33 bis 84 in voller Höhe, gekürzt nur
// in den Zeilen 87 und 88). Abs. 2: Rest im Jahr des vorzeitigen Endes. Die Abrechnung für die Mieter liest die Wahl nie.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { carriedRates, computeSettlement, rentLedger, RESERVE_WITHDRAWAL_CATEGORY, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { TAX_STOCK_PROPERTY, type TaxSource } from '../testing/taxStock.ts'
import { CALENDAR_RULES, periodKey, periodOfKey, rulesOf } from '../../shared/period.ts'
import type { LocalRentEntry, PeriodRules, TaxExpenseItem, TaxReport } from '../../shared/types.ts'

type Item = TaxSource['costItems'][number]
type Tenancy = TaxSource['tenancies'][number]
type Unit = TaxSource['units'][number]
const P = TAX_STOCK_PROPERTY

const item = (over: Partial<Item> & Pick<Item, 'id'>): Item => ({
  propertyId: P, period: periodKey('2026-01'), category: 'Nicht umlagefähig', description: 'Dachsanierung', amountCents: 1_000_000, key: 'area', ...over,
})
const tenancy = (id: string, unitId: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 70000 }], ...over,
})
const unit = (id: string, areaM2: number, over: Partial<Unit> = {}): Unit => ({ id, propertyId: P, name: id, areaM2, participates: true, ...over })
const house = (costItems: Item[], over: { units?: Unit[]; tenancies?: Tenancy[]; rules?: PeriodRules; restYear?: number | null } = {}): TaxSource => ({
  properties: [{ id: P, kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: over.rules ?? CALENDAR_RULES, ...(over.restYear !== undefined ? { spreadRestYear: over.restYear } : {}) }],
  units: over.units ?? [unit('eg', 40), unit('og', 60)],
  tenancies: over.tenancies ?? [tenancy('a', 'eg'), tenancy('b', 'og')],
  costItems, meters: [], readings: [], payments: [], closedSettlements: [],
})
const report = (src: TaxSource, year: number): TaxReport => taxReportFor(src, P, year)
const row = (r: TaxReport, id: string): TaxExpenseItem => r.expenses.items.find((x) => x.costItemId === id) ?? assert.fail(`keine Zeile ${id} in ${r.year}`)
// I-2: je Zeile, Kategorie, Gruppe und Summe Betrag = privat + unentgeltlich + verschoben + abziehbar.
const balanced = (r: TaxReport): void => {
  const sum = (x: { privateCents: number; gratuitousCents?: number; deferredCents?: number; deductibleCents: number }) =>
    x.privateCents + (x.gratuitousCents ?? 0) + (x.deferredCents ?? 0) + x.deductibleCents
  for (const i of r.expenses.items) assert.equal(sum(i), i.amountCents, `${r.year} ${i.costItemId}`)
  for (const g of r.expenses.groups) {
    assert.equal(sum(g), g.amountCents, `${r.year} ${g.group}`)
    for (const c of g.categories) assert.equal(sum(c), c.amountCents, `${r.year} ${g.group}/${c.category}`)
  }
  assert.equal(r.expenses.totalCents - r.expenses.privateCents - (r.expenses.gratuitousCents ?? 0) - (r.expenses.deferredCents ?? 0), r.expenses.deductibleCents, `${r.year} Summe`)
}

test('10.000 € auf 3 Jahre ohne Eigennutzung: 3.333,34 / 3.333,33 / 3.333,33, die Position bleibt im Jahr der Zahlung', () => {
  const src = house([item({ id: 'dach', spreadYears: 3 })])
  const r26 = report(src, 2026)
  const dach = row(r26, 'dach')
  assert.deepEqual([dach.amountCents, dach.privateCents, dach.deferredCents, dach.deductibleCents], [1_000_000, 0, 666_666, 333_334])
  assert.deepEqual(dach.spread, {
    years: 3, baseCents: 1_000_000,
    rates: [{ year: 2026, cents: 333_334, grossCents: 333_334 }, { year: 2027, cents: 333_333, grossCents: 333_333 }, { year: 2028, cents: 333_333, grossCents: 333_333 }],
  })
  assert.deepEqual([r26.expenses.totalCents, r26.expenses.deferredCents, r26.expenses.deductibleCents], [1_000_000, 666_666, 333_334])
  // Der Überschuss rechnet mit dem abziehbaren Teil: 2 × 12 × 700 € Kaltmiete Soll − 3.333,34 €.
  assert.equal(r26.surplusSollCents, 2 * 12 * 70_000 - 333_334)
  balanced(r26)

  for (const [year, k, rate, restAfter] of [[2027, 2, 333_333, 333_333], [2028, 3, 333_333, 0]] as const) {
    const r = report(src, year)
    const d = row(r, 'spread:dach:2026')
    assert.deepEqual([d.amountCents, d.privateCents, d.deferredCents, d.deductibleCents, d.labor35aCents], [0, 0, -rate, rate, 0], `${year}`)
    assert.deepEqual(d.spreadFrom, { costItemId: 'dach', outflowYear: 2026, index: k, of: 3, baseCents: 1_000_000, grossRateCents: rate, restAfterCents: restAfter })
    assert.equal(d.description, `Anteil ${k} von 3 aus 2026: Dachsanierung`)
    assert.deepEqual([d.category, d.group], [dach.category, dach.group])
    assert.deepEqual([r.expenses.totalCents, r.expenses.deferredCents, r.expenses.deductibleCents], [0, -rate, rate], `${year}`)
    balanced(r)
  }
  assert.equal(report(src, 2029).expenses.items.length, 0)
  assert.equal(report(src, 2025).expenses.items.length, 0)
})

test('Gruppen und Kategorien führen den verschobenen Teil mit', () => {
  const src = house([item({ id: 'dach', spreadYears: 2 }), item({ id: 'verwaltung', description: 'Verwaltervergütung', amountCents: 36_000 })])
  const r = report(src, 2026)
  const g = r.expenses.groups.find((x) => x.group === row(r, 'dach').group) ?? assert.fail('Gruppe fehlt')
  assert.deepEqual([g.amountCents, g.deferredCents, g.deductibleCents], [1_036_000, 500_000, 536_000])
  const c = g.categories.find((x) => x.category === 'Nicht umlagefähig') ?? assert.fail('Kategorie fehlt')
  assert.deepEqual([c.amountCents, c.deferredCents, c.deductibleCents], [1_036_000, 500_000, 536_000])
  // Folgejahr: Betrag 0, verschoben −Rate.
  const r27 = report(src, 2027)
  const g27 = r27.expenses.groups[0] ?? assert.fail('Gruppe fehlt')
  assert.deepEqual([g27.amountCents, g27.deferredCents, g27.deductibleCents], [0, -500_000, 500_000])
  // Ohne Verteilung fehlt das Feld überall.
  const ohne = report(house([item({ id: 'dach' })]), 2026)
  assert.equal('deferredCents' in ohne.expenses, false)
  assert.ok(ohne.expenses.groups.every((x) => !('deferredCents' in x) && x.categories.every((y) => !('deferredCents' in y))))
  assert.ok(ohne.expenses.items.every((x) => !('deferredCents' in x) && !('spread' in x)))
  assert.equal('spread' in ohne.expenses, false)
})

test('40 % Eigennutzung (Fläche): D = 6.000 €, Raten 2.000 €, Bruttoanteil 3.333,34 / 3.333,33 / 3.333,33, abzugsfähig 60 %', () => {
  const src = house([item({ id: 'dach', spreadYears: 3 })], {
    units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2 }), unit('og', 60)],
    tenancies: [tenancy('b', 'og')],
  })
  const r = report(src, 2026)
  const dach = row(r, 'dach')
  assert.deepEqual([dach.amountCents, dach.privateCents, dach.deferredCents, dach.deductibleCents], [1_000_000, 400_000, 400_000, 200_000])
  assert.deepEqual(dach.spread?.rates, [
    { year: 2026, cents: 200_000, grossCents: 333_334 }, { year: 2027, cents: 200_000, grossCents: 333_333 }, { year: 2028, cents: 200_000, grossCents: 333_333 },
  ])
  assert.deepEqual(r.expenses.spread, {
    started: [{
      costItemId: 'dach', description: 'Dachsanierung', amountCents: 1_000_000, privateCents: 400_000, baseCents: 600_000, deductiblePercent: 60,
      years: 3, grossRateCents: 333_334, rateCents: 200_000, remainingCents: 400_000, direct: false,
    }],
    carried: [],
    thisYearCents: 200_000,
  })
  balanced(r)
  const r27 = report(src, 2027)
  assert.deepEqual(r27.expenses.spread, {
    started: [],
    carried: [{
      costItemId: 'dach', description: 'Dachsanierung', outflowYear: 2026, index: 2, of: 3, baseCents: 600_000, deductiblePercent: 60,
      grossRateCents: 333_333, rateCents: 200_000, remainingCents: 200_000, direct: false,
    }],
    thisYearCents: 200_000,
  })
  // Die Nutzung im Folgejahr ändert D nicht (E-3): Wird die Wohnung 2027 vermietet, bleibt die Rate 2.000 €.
  const vermietet = house(src.costItems, { units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2, usageChanges: [{ from: '2027-01-01', usage: 'vermietet' }] }), unit('og', 60)], tenancies: [tenancy('b', 'og')] })
  assert.equal(row(report(vermietet, 2026), 'dach').privateCents, 400_000)
  assert.equal(row(report(vermietet, 2027), 'spread:dach:2026').deductibleCents, 200_000)
})

// Die Tochter wohnt in „eg“ (60 m²), ortsüblich wären 900 € warm. Kaltmiete 200 € ergibt 22,22 % (Kürzung), 800 €
// ergeben 88,89 % (entgeltlich). Gekürzt wird die Rate im Jahr ihres Abzugs mit der Quote dieses Jahres.
const local = (monthlyCents: number, from = '2020-01'): LocalRentEntry => ({ from, monthlyCents, source: 'Mietspiegel Musterstadt', sourceDate: '2025-04-01' })
const family = (costItems: Item[], rents: { from: string; monthlyCents: number }[]): TaxSource => house(costItems, {
  units: [unit('eg', 60, { localRents: [local(90_000)] }), unit('og', 40)],
  tenancies: [tenancy('tochter', 'eg', { baseRents: rents }), tenancy('fremd', 'og')],
})

test('verbilligte Vermietung, Quote wechselt: Rate 2026 gekürzt (22,22 %), Rate 2027 ungekürzt (88,89 %), und umgekehrt (V1, I-9)', () => {
  const cheapFirst = family([item({ id: 'dach', spreadYears: 2 })], [{ from: '2020-01', monthlyCents: 20_000 }, { from: '2027-01', monthlyCents: 80_000 }])
  const r26 = report(cheapFirst, 2026)
  // Rate 5.000 € × 60/100 × (1 − 2.400/10.800) = 2.333,333… → 2.333,33 € unentgeltlich.
  const dach = row(r26, 'dach')
  assert.deepEqual([dach.amountCents, dach.privateCents, dach.gratuitousCents, dach.deferredCents, dach.deductibleCents], [1_000_000, 0, 233_333, 500_000, 266_667])
  balanced(r26)
  const d27 = row(report(cheapFirst, 2027), 'spread:dach:2026')
  assert.deepEqual([d27.gratuitousCents, d27.deductibleCents], [undefined, 500_000])

  const cheapLater = family([item({ id: 'dach', spreadYears: 2 })], [{ from: '2020-01', monthlyCents: 80_000 }, { from: '2027-01', monthlyCents: 20_000 }])
  assert.deepEqual([row(report(cheapLater, 2026), 'dach').gratuitousCents, row(report(cheapLater, 2026), 'dach').deductibleCents], [undefined, 500_000])
  const r27 = report(cheapLater, 2027)
  const later = row(r27, 'spread:dach:2026')
  assert.deepEqual([later.amountCents, later.gratuitousCents, later.deferredCents, later.deductibleCents], [0, 233_333, -500_000, 266_667])
  assert.ok(later.steps.some((s) => s.term === 'cheapRent'), JSON.stringify(later.steps))
  assert.equal(r27.expenses.gratuitousCents, 233_333)
  balanced(r27)
  // I-9 von Hand: dieselbe Kürzung wie eine unverteilte Position über 5.000 € mit denselben Einheiten im Jahr 2027.
  const twin = family([item({ id: 'zwilling', period: periodKey('2027-01'), amountCents: 500_000 })], [{ from: '2020-01', monthlyCents: 80_000 }, { from: '2027-01', monthlyCents: 20_000 }])
  assert.equal(row(report(twin, 2027), 'zwilling').gratuitousCents, later.gratuitousCents)
})

test('verbilligte Vermietung, direkt der Wohnung zugeordnet: Kürzung der Rate mit Gewicht 1', () => {
  const src = family([item({ id: 'bad', key: 'direct', directUnitId: 'eg', amountCents: 300_000, spreadYears: 3 })], [{ from: '2020-01', monthlyCents: 20_000 }])
  // Rate 1.000 € × (1 − 2.400/10.800) = 777,78 € unentgeltlich, in jedem der drei Jahre.
  assert.deepEqual([row(report(src, 2026), 'bad').gratuitousCents, row(report(src, 2026), 'bad').deductibleCents], [77_778, 22_222])
  assert.deepEqual([row(report(src, 2028), 'spread:bad:2026').gratuitousCents, row(report(src, 2028), 'spread:bad:2026').deductibleCents], [77_778, 22_222])
})

test('Mai bis April, Zahlungsdatum im Folgejahr: die Verteilung beginnt im Jahr der Zahlung', () => {
  const mai: PeriodRules = { startMonth: 5, changes: [] }
  const src = house([item({ id: 'dach', period: periodKey('2025-05'), paidOn: '2026-03-10', spreadYears: 2, amountCents: 400_001 })], { rules: mai })
  assert.equal(report(src, 2025).expenses.items.some((x) => x.costItemId === 'dach' || x.costItemId.startsWith('spread:')), false)
  const dach = row(report(src, 2026), 'dach')
  assert.deepEqual([dach.deferredCents, dach.deductibleCents], [200_000, 200_001])
  assert.deepEqual(dach.outflow, { year: 2026, source: 'paid', paidOn: '2026-03-10' })
  assert.equal(row(report(src, 2027), 'spread:dach:2026').deductibleCents, 200_000)
  assert.equal(report(src, 2028).expenses.items.length, 0)
})

test('Entnahme aus der Erhaltungsrücklage verteilt: Gruppe „Erhaltungsaufwand“ auch in den Folgejahren', () => {
  const src = house([item({ id: 'e', category: RESERVE_WITHDRAWAL_CATEGORY, description: 'Fassade laut Hausgeldabrechnung', amountCents: 124_000, key: 'external', spreadYears: 3 })])
  const r = report(src, 2026)
  assert.deepEqual([row(r, 'e').group, row(r, 'e').deductibleCents, row(r, 'e').deferredCents], ['Erhaltungsaufwand', 41_334, 82_666])
  const d = row(report(src, 2028), 'spread:e:2026')
  assert.deepEqual([d.group, d.category, d.deductibleCents], ['Erhaltungsaufwand', RESERVE_WITHDRAWAL_CATEGORY, 41_333])
})

test('vorzeitiges Ende (§ 82b Abs. 2) am Objekt: der Rest im Jahr des Endes, danach nichts', () => {
  const src = house([item({ id: 'dach', spreadYears: 5, amountCents: 1_000_003 })], { restYear: 2027 })
  const dach = row(report(src, 2026), 'dach')
  assert.deepEqual([dach.deferredCents, dach.deductibleCents], [800_002, 200_001])
  assert.deepEqual(dach.spread?.rates, [{ year: 2026, cents: 200_001, grossCents: 200_001 }, { year: 2027, cents: 800_002, grossCents: 800_002, rest: true }])
  const d = row(report(src, 2027), 'spread:dach:2026')
  assert.deepEqual([d.deductibleCents, d.spreadFrom?.rest, d.spreadFrom?.restAfterCents, d.spreadFrom?.index, d.spreadFrom?.of], [800_002, true, 0, 2, 5])
  assert.equal(report(src, 2028).expenses.items.length, 0)
  // Der Rechenweg nennt den tatsächlichen Zeitraum des Abzugs, nicht den gewählten.
  const step = dach.steps.find((x) => x.label === 'Verteilung nach § 82b EStDV') ?? assert.fail('Schritt fehlt')
  assert.ok(step.value.includes('(2026 bis 2027)') && !step.value.includes('2030'), step.value)
  // Ende im Jahr der Zahlung oder davor: nicht verteilt.
  const early = row(report(house(src.costItems, { restYear: 2026 }), 2026), 'dach')
  assert.deepEqual([early.deductibleCents, 'deferredCents' in early, 'spread' in early], [1_000_003, false, false])
})

test('D = 0 (direkt der selbstgenutzten Wohnung): die Wahl hat keine Wirkung, Folgejahre ohne Zeile', () => {
  const src = house([item({ id: 'bad', key: 'direct', directUnitId: 'eg', spreadYears: 3 })], {
    units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2 }), unit('og', 60)],
    tenancies: [tenancy('b', 'og')],
  })
  const bad = row(report(src, 2026), 'bad')
  assert.deepEqual([bad.privateCents, bad.deferredCents, bad.deductibleCents, bad.spread?.baseCents], [1_000_000, 0, 0, 0])
  assert.equal(report(src, 2027).expenses.items.length, 0)
})

test('eine Wahl, wo nicht verteilt werden kann (Ablage von Hand), zählt nicht und wird genannt', () => {
  const src = house([item({ id: 'gs', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60_000, spreadYears: 2 })])
  const r = report(src, 2026)
  assert.equal(row(r, 'gs').deductibleCents, 60_000)
  assert.deepEqual(r.spreadIgnored, [{ costItemId: 'gs', description: 'Grundsteuer' }])
  assert.equal(report(src, 2027).expenses.items.length, 0)
  assert.equal('spreadIgnored' in report(house([item({ id: 'dach', spreadYears: 2 })]), 2026), false)
})

test('Rechenweg: die Position nennt die Verteilung, die Zeile des Folgejahres ihre Herkunft', () => {
  const src = house([item({ id: 'dach', spreadYears: 3 })])
  const steps = row(report(src, 2026), 'dach').steps
  assert.ok(steps.some((s) => s.label === 'Verteilung nach § 82b EStDV' && s.value.includes('10.000,00 €') && s.value.includes('3 Jahre') && s.value.includes('2026 bis 2028')), JSON.stringify(steps))
  const later = row(report(src, 2027), 'spread:dach:2026').steps
  assert.ok(later.some((s) => s.value.includes('Anteil 2 von 3') && s.value.includes('3.333,33 €')), JSON.stringify(later))
  // #262 PR 3: Beide Schritte verweisen auf den Begriff im Lexikon.
  for (const s of [...steps, ...later].filter((x) => x.label === 'Verteilung nach § 82b EStDV')) assert.equal(s.term, 'spread82b', JSON.stringify(s))
})

test('Sonderumlage unter „Nicht umlagefähig“ mit gewählter Verteilung: Hinweis auch ohne Zahlungsdatum (Durchsicht X3)', () => {
  const r = report(house([item({ id: 's', description: 'Sonderumlage Dach', spreadYears: 3 })]), 2026)
  assert.deepEqual(r.specialLevySuspects, [{ costItemId: 's', description: 'Sonderumlage Dach', amountCents: 1_000_000, category: 'Nicht umlagefähig' }])
  assert.equal('specialLevySuspects' in report(house([item({ id: 's', description: 'Sonderumlage Dach' })]), 2026), false)
})

test('Teile einer Rechnung werden je Teil verteilt, die Summe über alle Jahre bleibt centgenau', () => {
  const src = house([
    item({ id: 'a', sourceId: 'q', amountCents: 500_001, spreadYears: 3 }),
    item({ id: 'b', sourceId: 'q', amountCents: 500_001, spreadYears: 3 }),
  ])
  const years = [2026, 2027, 2028].map((y) => report(src, y).expenses.deductibleCents)
  assert.deepEqual(years, [333_334, 333_334, 333_334])
  assert.equal(years.reduce((a, b) => a + b, 0), 1_000_002)
})

test('die Abrechnung für die Mieter und das Mietkonto lesen die Wahl nicht (I-6, von Hand)', () => {
  const ohne = house([item({ id: 'dach' }), item({ id: 'gs', category: 'Grundsteuer', amountCents: 60_000 })])
  const mit = house([item({ id: 'dach', spreadYears: 5 }), item({ id: 'gs', category: 'Grundsteuer', amountCents: 60_000, spreadYears: 2 })], { restYear: 2027 })
  const p = periodOfKey(rulesOf(ohne.properties?.[0]), periodKey('2026-01')) ?? assert.fail('kein Zeitraum')
  assert.deepEqual(computeSettlement(snapshotFor(mit, P, p)), computeSettlement(snapshotFor(ohne, P, p)))
  assert.deepEqual(rentLedger(snapshotFor(mit, P, p)), rentLedger(snapshotFor(ohne, P, p)))
})

// Entwurf PR 2, Test 7 (Durchsicht): Der Rückgriff auf das Jahr des Abflusses rechnet ohne Tilgung der Einnahmen und ohne
// eigene Vorjahre, je Jahr des Abflusses einmal; ein Bestand ohne Wahl rechnet keinen. Beobachtet über die Naht
// `reportOf` von `carriedRates` (Vorgabe `taxReportFor`).
test('Rückgriff: einmal je Jahr des Abflusses, ohne received und ohne Vorjahre; ohne Wahl gar nicht', () => {
  const calls: { year: number; options: unknown; report: TaxReport }[] = []
  const spy: typeof taxReportFor = (src, pid, year, parts, options) => {
    const r = taxReportFor(src, pid, year, parts, options)
    calls.push({ year, options, report: r })
    return r
  }
  const src = house([item({ id: 'dach', spreadYears: 3 }), item({ id: 'fenster', description: 'Fenster', amountCents: 300_000, spreadYears: 2 })], {
    tenancies: [tenancy('a', 'eg'), tenancy('b', 'og')],
  })
  const withPayments = { ...src, payments: [{ id: 'z1', tenancyId: 'a', date: '2026-03-01', amountCents: 70_000 }] }
  const all = withPayments.costItems
  const rates = carriedRates(withPayments, P, 2027, all, null, spy)
  assert.equal(rates.length, 2)
  assert.deepEqual(calls.map((c) => [c.year, c.options]), [[2026, { carried: false, received: false }]])
  assert.equal(calls[0]?.report.income.received, undefined)
  // Der eigene Bericht des Jahres hat sein Zugeflossenes.
  assert.notEqual(taxReportFor(withPayments, P, 2026).income.received, undefined)
  calls.length = 0
  assert.deepEqual(carriedRates(house([item({ id: 'dach' })]), P, 2027, [item({ id: 'dach' })], null, spy), [])
  assert.equal(calls.length, 0)
})

// Eigennutzung und verbilligte Vermietung zugleich (Durchsicht): EG 40 m² selbstgenutzt, OG 60 m² an die Tochter für
// 200 € kalt, ortsüblich 900 € warm (22,22 %). 10.000 € auf 2 Jahre: privat 4.000 €, D = 6.000 €, Raten 3.000 €,
// Bruttoanteil 5.000 €. Kürzung je Jahr: 5.000 € × 60/100 × (1 − 2.400/10.800) = 2.333,333… → 2.333,33 €, aus der Rate
// genommen: abziehbar 666,67 €. Über beide Jahre 4.666,66 € unentgeltlich, unverteilt wären es 4.666,67 € (Rundung je
// Jahr); Σ abziehbar + unentgeltlich ist in beiden Fällen D.
test('Eigennutzung und verbilligte Vermietung zugleich: Kürzung je Jahr über den Bruttoanteil, privat fest aus dem Jahr der Zahlung', () => {
  const src = house([item({ id: 'dach', spreadYears: 2 })], {
    units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2 }), unit('og', 60, { localRents: [local(90_000)] })],
    tenancies: [tenancy('tochter', 'og', { baseRents: [{ from: '2020-01', monthlyCents: 20_000 }] })],
  })
  const r26 = report(src, 2026)
  const dach = row(r26, 'dach')
  assert.deepEqual([dach.amountCents, dach.privateCents, dach.gratuitousCents, dach.deferredCents, dach.deductibleCents], [1_000_000, 400_000, 233_333, 300_000, 66_667])
  assert.deepEqual(dach.spread?.rates, [{ year: 2026, cents: 300_000, grossCents: 500_000 }, { year: 2027, cents: 300_000, grossCents: 500_000 }])
  balanced(r26)
  const d27 = row(report(src, 2027), 'spread:dach:2026')
  assert.deepEqual([d27.privateCents, d27.gratuitousCents, d27.deferredCents, d27.deductibleCents], [0, 233_333, -300_000, 66_667])
  const unverteilt = row(report(house([item({ id: 'dach' })], { units: src.units, tenancies: src.tenancies }), 2026), 'dach')
  assert.deepEqual([unverteilt.privateCents, unverteilt.gratuitousCents, unverteilt.deductibleCents], [400_000, 466_667, 133_333])
})

// Kein Einfrieren abgegebener Jahre (Entscheidung U-1): Wird eine verteilte Position nach Y0 gelöscht oder auf eine
// Kostenart umgestellt, an der nicht verteilt werden kann, entfällt ihr Anteil im Folgejahr; die übrigen Raten und das
// Jahr Y0 der anderen Position bleiben, wie sie waren.
test('U-1: Position gelöscht oder Kostenart geändert: Folgejahr ohne ihre Zeile, die andere Verteilung unverändert', () => {
  const fenster = item({ id: 'fenster', description: 'Fenster', amountCents: 300_000, spreadYears: 2 })
  const before = house([item({ id: 'dach', spreadYears: 3 }), fenster])
  assert.equal(row(report(before, 2027), 'spread:dach:2026').deductibleCents, 333_333)
  const deleted = house([fenster])
  const changed = house([item({ id: 'dach', category: 'Grundsteuer', spreadYears: 3 }), fenster])
  for (const [label, src] of [['gelöscht', deleted], ['Kostenart geändert', changed]] as const) {
    const r27 = report(src, 2027)
    assert.equal(r27.expenses.items.some((x) => x.costItemId === 'spread:dach:2026'), false, label)
    assert.deepEqual(row(r27, 'spread:fenster:2026'), row(report(before, 2027), 'spread:fenster:2026'), label)
    assert.deepEqual(row(report(src, 2026), 'fenster'), row(report(before, 2026), 'fenster'), label)
  }
  // Umgestellt: in Y0 ganz abgezogen, als nicht verteilte Wahl genannt.
  const r26 = report(changed, 2026)
  assert.deepEqual([row(r26, 'dach').deductibleCents, 'spread' in row(r26, 'dach')], [1_000_000, false])
  assert.deepEqual(r26.spreadIgnored, [{ costItemId: 'dach', description: 'Dachsanierung' }])
})

// #262 PR 4: Ende 2028 bei drei Verteilungen, von Hand gerechnet. Dach 2026: 10.000,03 € auf 5 Jahre, Raten 2.000,01 €
// 2026 und 2027, Rest 2028 = 10.000,03 − 4.000,02 = 6.000,01 €. Fenster 2027: 3.000 € auf 3 Jahre, 1.000 € in 2027,
// Rest 2028 = 2.000 €. Heizung 2028: 900 € auf 2 Jahre, das Ende liegt im Jahr der Zahlung, also nicht verteilt (900 €).
// 2028 zusammen 6.000,01 + 2.000 + 900 = 8.900,01 €; 2029 nichts mehr.
test('Ende 2028 über drei Verteilungen: Rest aus zwei Jahren, eine im Jahr des Endes gar nicht verteilt (Handrechnung)', () => {
  const src = house([
    item({ id: 'dach', spreadYears: 5, amountCents: 1_000_003 }),
    item({ id: 'fenster', description: 'Fenster', period: periodKey('2027-01'), spreadYears: 3, amountCents: 300_000 }),
    item({ id: 'heizung', description: 'Heizung', period: periodKey('2028-01'), spreadYears: 2, amountCents: 90_000 }),
  ], { restYear: 2028 })
  const r27 = report(src, 2027)
  assert.equal(r27.expenses.deductibleCents, 200_001 + 100_000)
  assert.equal('spreadRestBeforeStart' in r27, false)
  const r28 = report(src, 2028)
  balanced(r28)
  assert.equal(r28.expenses.deductibleCents, 890_001)
  assert.deepEqual(r28.expenses.spread?.carried.map((x) => [x.costItemId, x.rateCents, x.rest ?? false, x.remainingCents]), [['dach', 600_001, true, 0], ['fenster', 200_000, true, 0]])
  assert.deepEqual(r28.expenses.spread?.started, [])
  assert.deepEqual(r28.spreadRestBeforeStart, [{ costItemId: 'heizung', description: 'Heizung', restYear: 2028 }])
  assert.equal(row(r28, 'heizung').deductibleCents, 90_000)
  assert.equal(report(src, 2029).expenses.items.length, 0)
  // Ohne Ende kein Eintrag.
  assert.equal('spreadRestBeforeStart' in report(house(src.costItems), 2028), false)
})

// Durchsicht S2 (Abweichung von E-7): Ein Ende vor dem Jahr der Zahlung wirkt auf die Position nicht. Ende 2027, Fenster
// 2029 für 10.000 € auf 5 Jahre: 2029 ein Fünftel (2.000 €), 2030 der zweite Anteil, kein Hinweis „nicht verteilt“.
test('Ende vor dem Jahr der Zahlung: die Position verteilt normal', () => {
  const src = house([item({ id: 'fenster', description: 'Fenster', period: periodKey('2029-01'), spreadYears: 5 })], { restYear: 2027 })
  const r29 = report(src, 2029)
  assert.equal(row(r29, 'fenster').deductibleCents, 200_000)
  assert.equal(row(r29, 'fenster').deferredCents, 800_000)
  assert.equal('spreadRestBeforeStart' in r29, false)
  const d = row(report(src, 2030), 'spread:fenster:2029')
  assert.deepEqual([d.deductibleCents, d.spreadFrom?.rest, d.spreadFrom?.index], [200_000, undefined, 2])
  assert.equal(row(report(src, 2033), 'spread:fenster:2029').deductibleCents, 200_000)
})

// Durchsicht K2: Nur ein Wechsel weg von der Vermietung kann § 82b Abs. 2 auslösen; der Bericht nennt diese Einheiten
// eigens. Ein Einzug von Mietern in eine bisher selbstgenutzte Wohnung zählt nicht.
test('Nutzungswechsel weg von der Vermietung: usageLeftRentalUnits nennt nur diese Einheiten', () => {
  const src = house([item({ id: 'dach', spreadYears: 3 })], {
    units: [
      unit('eg', 40, { usageChanges: [{ from: '2027-07-01', usage: 'eigen' }] }),
      unit('og', 60, { participates: false, selfUsed: true, selfPersons: 1, usageChanges: [{ from: '2027-07-01', usage: 'vermietet' }] }),
    ],
    tenancies: [tenancy('a', 'eg', { end: '2027-06-30' }), tenancy('b', 'og', { start: '2027-07-01' })],
  })
  const r = report(src, 2027)
  assert.deepEqual(r.usageChangedUnits, ['eg', 'og'])
  assert.deepEqual(r.usageLeftRentalUnits, ['eg'])
  assert.equal('usageLeftRentalUnits' in report(src, 2026), false)
})

// #1521: Verkauft (archiviert mit diesem Grund), aber kein Jahr am Objekt eingetragen. § 82b Abs. 2 Satz 1 EStDV: Der Rest
// ist im Jahr der Veräußerung abzusetzen. Von Hand: 1.200 € aus 2025 auf 3 Jahre, je 400 €; Übergang 30.06.2026, also 2025
// 400 €, 2026 der Rest von 800 €, 2027 nichts.
const sold = (src: TaxSource, archivedOn: string, archiveReason: string | null = 'verkauft'): TaxSource =>
  ({ ...src, properties: (src.properties ?? []).map((p) => ({ ...p, archivedOn, archiveReason })) }) as TaxSource
const y2025 = (over: Partial<Item> & Pick<Item, 'id'>): Item => item({ period: periodKey('2025-01'), amountCents: 120_000, spreadYears: 3, ...over })
const deducted = (src: TaxSource): number[] => [2025, 2026, 2027, 2028, 2029, 2030].map((y) => { const r = report(src, y); balanced(r); return r.expenses.deductibleCents })

test('#1521 verkauft ohne eingetragenes Jahr: der Rest im Jahr des Übergangs, danach keine Rate', () => {
  const src = house([y2025({ id: 'dach' })])
  assert.deepEqual(deducted(sold(src, '2026-06-30')), [40_000, 80_000, 0, 0, 0, 0])
  assert.equal(row(report(sold(src, '2026-06-30'), 2026), 'spread:dach:2025').spreadFrom?.rest, true)
  assert.equal(report(sold(src, '2026-06-30'), 2027).expenses.items.length, 0)
  // Silvester und Neujahr: das Jahr des eingetragenen Übergangs.
  assert.deepEqual(deducted(sold(src, '2025-12-31')), [120_000, 0, 0, 0, 0, 0])
  assert.deepEqual(deducted(sold(src, '2026-01-01')), [40_000, 80_000, 0, 0, 0, 0])
  // Im letzten Jahr der Verteilung oder danach: nichts ändert sich.
  for (const day of ['2027-03-31', '2029-03-31']) assert.deepEqual(deducted(sold(src, day)), [40_000, 40_000, 40_000, 0, 0, 0], day)
})

// Dach: 1.000 € aus 2025 auf 5 Jahre, je 200 €, Übergang 30.06.2026: 2026 der Rest von 800 €. Ein eingetragenes Jahr nach dem
// Verkauf ändert daran nichts, ob es die Verteilung kürzte (2027, 2028) oder nicht (2029, 2030).
test('#1521 von eingetragenem Jahr und Verkauf gilt das frühere', () => {
  const dach = (restYear: number) => house([y2025({ id: 'dach', spreadYears: 5, amountCents: 100_000 })], { restYear })
  for (const year of [2026, 2027, 2028, 2029, 2030, 2035]) assert.deepEqual(deducted(sold(dach(year), '2026-06-30')), [20_000, 80_000, 0, 0, 0, 0], String(year))
  // Vermietung 2026 aufgegeben, 2027 verkauft (Satz 2): das Jahr der Aufgabe.
  assert.deepEqual(deducted(sold(dach(2026), '2027-06-30')), [20_000, 80_000, 0, 0, 0, 0])
  // Ohne Verkauf gilt das eingetragene wie bisher.
  assert.deepEqual(deducted(dach(2027)), [20_000, 20_000, 60_000, 0, 0, 0])
  // Und nach dem Verkauf steht, wohin die Rate ging.
  assert.deepEqual(report(sold(dach(2030), '2026-06-30'), 2027).spreadEndedBySale?.map((x) => [x.costItemId, x.restYear]), [['dach', 2026]])
})

// Am Objekt steht noch 2025, das Ende einer früheren Vermietung. Fassade von Hand: 1.000 € aus 2026 auf 5 Jahre, je 200 €;
// Übergang 30.06.2027, also 2026 200 €, 2027 der Rest von 800 €. Dach: 500 € aus 2023 auf 5 Jahre, je 100 €, mit dem
// eingetragenen Jahr 2025 der Rest von 300 €; der Verkauf ändert daran nichts.
test('#1521 ein älteres eingetragenes Jahr verdeckt den Verkauf nicht, je Position entschieden', () => {
  const fassade = y2025({ id: 'fassade', period: periodKey('2026-01'), spreadYears: 5, amountCents: 100_000 })
  const dach = y2025({ id: 'dach', period: periodKey('2023-01'), spreadYears: 5, amountCents: 50_000 })
  assert.deepEqual(deducted(sold(house([fassade], { restYear: 2025 }), '2027-06-30')), [0, 20_000, 80_000, 0, 0, 0])
  assert.deepEqual(deducted(sold(house([dach, fassade], { restYear: 2025 }), '2027-06-30')), [30_000, 20_000, 80_000, 0, 0, 0])
  // Nicht verkauft: Das ältere Jahr wirkt auf die Fassade wie bisher nicht.
  assert.deepEqual(deducted(sold(house([dach, fassade], { restYear: 2025 }), '2027-06-30', 'uebertragen')), [30_000, 20_000, 20_000, 20_000, 20_000, 20_000])
})

test('#1521 spreadEndedBySale: nach dem Verkauf steht, wohin die Rate ging, solange sie sonst noch liefe', () => {
  const src = house([y2025({ id: 'dach', spreadYears: 4 }), y2025({ id: 'spaet', period: periodKey('2027-01') })])
  const ended = (s: TaxSource) => [2025, 2026, 2027, 2028, 2029].map((y) => report(s, y).spreadEndedBySale?.map((x) => `${x.costItemId} ${x.outflowYear} ${x.restYear}`) ?? [])
  assert.deepEqual(ended(sold(src, '2026-06-30')), [[], [], ['dach 2025 2026'], ['dach 2025 2026'], []])
  assert.deepEqual(ended(sold(src, '2026-06-30', 'uebertragen')), [[], [], [], [], []])
  assert.deepEqual(ended(src), [[], [], [], [], []])
})

test('#1521 nur beim Verkauf: übertragen, selbst genutzt, sonstiges und ohne Grund ändern keine Zahl', () => {
  const src = house([y2025({ id: 'dach' })])
  for (const reason of ['uebertragen', 'selbstgenutzt', 'sonstiges', null]) assert.deepEqual(deducted(sold(src, '2026-06-30', reason)), [40_000, 40_000, 40_000, 0, 0, 0], String(reason))
})

// Dach 2025: 1.200 € auf 3 Jahre (400/800 Rest). Fenster 2026, im Jahr des Verkaufs bezahlt: 600 € ganz 2026. Fassade 2025:
// 1.000 € auf 5 Jahre, 200 € und 800 € Rest. Zusammen 2025 600 €, 2026 800 + 600 + 800 = 2.200 €.
test('#1521 mehrere Positionen, eine davon im Jahr des Verkaufs bezahlt', () => {
  const src = sold(house([y2025({ id: 'dach' }), y2025({ id: 'fassade', spreadYears: 5, amountCents: 100_000 }), y2025({ id: 'fenster', description: 'Fenster', period: periodKey('2026-01'), amountCents: 60_000 })]), '2026-06-30')
  assert.deepEqual(deducted(src), [60_000, 220_000, 0, 0, 0, 0])
  assert.deepEqual(report(src, 2026).spreadRestBeforeStart?.map((x) => x.costItemId), ['fenster'])
})

// 40 von 100 m² selbst genutzt: 480 € privat im Jahr der Zahlung, verteilt werden 720 € zu je 240 €; Rest 2026 480 €.
test('#1521 erst nach dem Jahr des Verkaufs oder der Übertragung bezahlt: nicht verteilt, ganz im Jahr der Zahlung', () => {
  // 1.200 € aus 2027 auf 3 Jahre, Übergang 30.06.2026: ganz 2027. Im Jahr des Übergangs bezahlt gilt das bei „verkauft“ ebenso.
  const src = house([y2025({ id: 'spaet', period: periodKey('2027-01') })])
  for (const reason of ['verkauft', 'uebertragen']) {
    assert.deepEqual(deducted(sold(src, '2026-06-30', reason)), [0, 0, 120_000, 0, 0, 0], reason)
    assert.deepEqual(report(sold(src, '2026-06-30', reason), 2027).spreadRestBeforeStart?.map((x) => x.costItemId), ['spaet'], reason)
  }
  // Auch neben einem eingetragenen Jahr; bei den anderen Gründen kann noch vermietet sein.
  assert.deepEqual(deducted(sold(house([y2025({ id: 'spaet', period: periodKey('2027-01') })], { restYear: 2028 }), '2026-06-30')), [0, 0, 120_000, 0, 0, 0])
  for (const reason of ['selbstgenutzt', 'sonstiges']) assert.deepEqual(deducted(sold(src, '2026-06-30', reason)), [0, 0, 40_000, 40_000, 40_000, 0], reason)
})

test('#1521 mit privatem Teil: der Rest ohne den privaten Anteil', () => {
  const src = house([y2025({ id: 'dach' })], { units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2 }), unit('og', 60)], tenancies: [tenancy('b', 'og')] })
  assert.deepEqual(deducted(sold(src, '2026-06-30')), [24_000, 48_000, 0, 0, 0, 0])
})

// Beide Wohnungen zur Hälfte der ortsüblichen Miete, unter 50 % der Warmmiete nach § 21 Abs. 2 EStG: Der Rest wird wie jede
// Rate mit der Quote des Jahres seines Abzugs gekürzt; abziehbar und unentgeltlich zusammen sind der ganze Rest.
test('#1521 verbilligt vermietet: der Rest wird gekürzt, abziehbar und unentgeltlich zusammen 800 €', () => {
  const src = sold({ ...house([y2025({ id: 'dach' })], { units: [unit('eg', 40, { localRents: [{ from: '2020-01', monthlyCents: 200_000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] } as Partial<Unit>), unit('og', 60)] }) }, '2026-06-30')
  const d = row(report(src, 2026), 'spread:dach:2025')
  assert.ok((d.gratuitousCents ?? 0) > 0, 'gekürzt')
  assert.equal(d.deductibleCents + (d.gratuitousCents ?? 0), 80_000)
  assert.equal(report(src, 2027).expenses.items.length, 0)
})

// Verkauf, Eigennutzung und verbilligte Vermietung zusammen: EG 40 m² selbst genutzt, OG 60 m² an die Tochter für 200 € kalt, ortsüblich
// 900 € (22,22 %). 10.000 € aus 2025 auf 5 Jahre: privat 4.000 €, verteilt 6.000 €, je Jahr 1.200 € (Bruttoanteil 2.000 €). 2025: 2.000 €
// × 60/100 × (1 − 2.400/10.800) = 933,33 € unentgeltlich, 266,67 € abziehbar. Übergang 30.06.2026: der Rest von 4.800 € (Bruttoanteil
// 8.000 €), davon 3.733,33 € unentgeltlich, 1.066,67 € abziehbar. Zusammen 4.000 + 4.666,66 + 1.333,34 = 10.000 €.
test('#1521 Verkauf mit Eigennutzung und verbilligter Vermietung: privat, unentgeltlich und abziehbar ergeben über alle Jahre den Aufwand', () => {
  const src = sold(house([y2025({ id: 'dach', amountCents: 1_000_000, spreadYears: 5 })], {
    units: [unit('eg', 40, { participates: false, selfUsed: true, selfPersons: 2 }), unit('og', 60, { localRents: [local(90_000)] })],
    tenancies: [tenancy('tochter', 'og', { baseRents: [{ from: '2020-01', monthlyCents: 20_000 }] })],
  }), '2026-06-30')
  assert.deepEqual(deducted(src), [26_667, 106_667, 0, 0, 0, 0])
  const all = [2025, 2026, 2027, 2028, 2029, 2030].map((y) => report(src, y).expenses)
  const sumOf = (key: 'privateCents' | 'gratuitousCents' | 'deductibleCents' | 'deferredCents'): number => all.reduce((a, e) => a + (e[key] ?? 0), 0)
  assert.deepEqual([sumOf('privateCents'), sumOf('gratuitousCents'), sumOf('deductibleCents'), sumOf('deferredCents')], [400_000, 466_666, 133_334, 0])
})

// #1521: Ende der Vermietung ohne Verkauf. Die Raten bleiben, wie sie sind; der Bericht sagt, dass keine Wohnung mehr
// vermietet ist, auch bei einem Wechsel zum 01.01. und in jedem späteren Jahr.
test('#1521 spreadWithoutRental: Raten in einem Jahr ohne vermietete Wohnung', () => {
  const at = (from: string) => house([y2025({ id: 'dach' })], {
    units: [unit('eg', 40, { usageChanges: [{ from, usage: 'eigen' }] }), unit('og', 60, { usageChanges: [{ from: '2026-01-01', usage: 'eigen' }] })],
    tenancies: [tenancy('a', 'eg', { end: '2025-12-31' }), tenancy('b', 'og', { end: '2025-12-31' })],
  })
  const marks = (src: TaxSource) => [2025, 2026, 2027, 2028].map((y) => report(src, y).spreadWithoutRental ?? false)
  assert.deepEqual(marks(at('2026-01-01')), [false, true, true, false])
  assert.deepEqual(marks(at('2026-07-01')), [false, false, true, false])
  assert.deepEqual(marks(house([y2025({ id: 'dach' })])), [false, false, false, false])
  assert.deepEqual(deducted(at('2026-01-01')), [40_000, 40_000, 40_000, 0, 0, 0])
  // Im ersten Jahr der Verteilung steht nur die begonnene, kein Anteil aus einem Vorjahr. Und ohne Wohnungen ist nichts zu sagen.
  const none = [unit('eg', 40, { participates: false }), unit('og', 60, { participates: false })]
  assert.deepEqual(marks(house([y2025({ id: 'dach' })], { units: none, tenancies: [] })), [true, true, true, false])
  assert.deepEqual(marks(house([y2025({ id: 'dach' })], { units: [], tenancies: [] })), [false, false, false, false])
})
