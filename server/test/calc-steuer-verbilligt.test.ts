// Verbilligte Vermietung nach § 21 Abs. 2 EStG (#257), mit Handrechnung.
//
// Die Quote ist Entgelt durch ortsübliche Warmmiete. Entgelt ist die vereinbarte Kaltmiete (BFH, Urteil vom 22.02.2021,
// IX R 7/20, Rz. 11) zuzüglich der gezahlten Umlagen (BMF-Schreiben vom 08.10.2004, BStBl I S. 933, Rz. 11); die
// Umlagen nimmt Mietfuchs aus der Abrechnung des Kalenderjahres, sonst aus dem Soll der Vorauszahlungen. Unter der
// Grenze von Satz 1 werden die Werbungskosten der Wohnung auf den entgeltlichen Teil gekürzt, zwischen den Grenzen gibt
// es nur einen Hinweis (Totalüberschussprognose), ab der Grenze von Satz 2 ist die Vermietung entgeltlich.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReport, taxReportFor } from '../src/calc.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import type { CheapRentTenancy, LocalRentEntry, TaxExpenseItem, TaxReport } from '../../shared/types.ts'
import { CALENDAR_RULES, calendarPeriod } from '../../shared/period.ts'

const tenancy = (id: string, unitId: string, monthlyCents: number, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: '2010-01-01', persons: 1 }], start: '2010-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents }], ...over,
})
const local = (monthlyCents: number, from = '2010-01'): LocalRentEntry => ({ from, monthlyCents, source: 'Mietspiegel Musterstadt', sourceDate: '2024-04-01' })
const rented = (id: string, areaM2: number, localRents?: LocalRentEntry[]): SnapshotUnit => ({ id, name: id, areaM2, participates: true, ...(localRents ? { localRents } : {}) })
const own = (id: string, areaM2: number): SnapshotUnit => ({ id, name: id, areaM2, participates: false, selfUsed: true, selfPersons: 2 })
const item = (id: string, year: number, over: Partial<SnapshotCostItem>): SnapshotCostItem => ({
  id, period: calendarPeriod(year), category: 'Nicht umlagefähig', description: id, amountCents: 100000, key: 'area', ...over,
})
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over,
})
const tax = (s: SnapshotSource, year = 2025): TaxReport => taxReport(snapshotOf(s, year))
const itemOf = (r: TaxReport, id: string): TaxExpenseItem => {
  const found = r.expenses.items.find((x) => x.costItemId === id)
  if (!found) assert.fail(`keine Position ${id} in der Steuerübersicht`)
  return found
}
const tenancyOf = (r: TaxReport, id: string): CheapRentTenancy => {
  const found = r.cheapRent?.units.flatMap((u) => u.tenancies).find((t) => t.tenancyId === id)
  if (!found) assert.fail(`kein Mietverhältnis ${id} in der Prüfung der verbilligten Vermietung`)
  return found
}

// Zwei Wohnungen, 60 und 40 m². Die Tochter wohnt in „a“ für 200 € kalt ohne Vorauszahlung, ortsüblich wären 900 € warm.
const family = (year: number, kalt: number, over: Partial<SnapshotSource> = {}): SnapshotSource => source({
  units: [rented('a', 60, [local(90000)]), rented('b', 40)],
  tenancies: [tenancy('tochter', 'a', kalt), tenancy('fremd', 'b', 80000)],
  costItems: [
    item('dach', year, { amountCents: 100000 }),
    item('a-direkt', year, { amountCents: 30000, key: 'direct', directUnitId: 'a' }),
    item('b-direkt', year, { amountCents: 50000, key: 'direct', directUnitId: 'b' }),
  ],
  ...over,
})

test('unter 50 %: die Werbungskosten der Wohnung werden auf den entgeltlichen Teil gekürzt', () => {
  const r = tax(family(2025, 20000))
  const t = tenancyOf(r, 'tochter')
  // 12 × 200 € = 2.400 € gegen 12 × 900 € = 10.800 €: 22,22 %.
  assert.deepEqual([t.entgeltCents, t.comparisonCents, t.quotePercent, t.verdict, t.chargesSource], [240000, 1080000, 22.22, 'split', 'settlement'])
  // Dach nach Fläche: 1.000 € × 60/100 × (1 − 2.400/10.800) = 466,666… → 466,67 € unentgeltlich.
  assert.deepEqual([itemOf(r, 'dach').gratuitousCents, itemOf(r, 'dach').deductibleCents], [46667, 53333])
  // Direkt der Wohnung zugeordnet: 300 € × 7/9 = 233,33 €.
  assert.deepEqual([itemOf(r, 'a-direkt').gratuitousCents, itemOf(r, 'a-direkt').deductibleCents], [23333, 6667])
  // Die andere Wohnung bleibt ungekürzt.
  assert.equal(itemOf(r, 'b-direkt').gratuitousCents, undefined)
  assert.equal(itemOf(r, 'b-direkt').deductibleCents, 50000)
  assert.equal(r.expenses.gratuitousCents, 70000)
  assert.equal(r.expenses.deductibleCents, 180000 - 70000)
  assert.equal(r.surplusSollCents, r.income.sollCents - 110000)
  const unit = r.cheapRent?.units.find((u) => u.unitId === 'a')
  assert.equal(unit?.gratuitousCents, 70000)
  assert.ok(Math.abs((unit?.paidFactor ?? 0) - 2 / 9) < 1e-9)
  // Die Gruppe trägt den unentgeltlichen Teil mit.
  const g = r.expenses.groups.find((x) => x.group === 'Verwaltung & Instandhaltung')
  assert.deepEqual([g?.amountCents, g?.gratuitousCents, g?.deductibleCents], [180000, 70000, 110000])
  // Der Rechenweg nennt die Kürzung.
  assert.ok(itemOf(r, 'dach').steps.some((s) => /§ 21 Abs\. 2 EStG/.test(s.value) || /verbilligt/i.test(s.label)), JSON.stringify(itemOf(r, 'dach').steps))
})

test('50 bis unter 66 %: nur ein Hinweis auf die Totalüberschussprognose, keine Kürzung', () => {
  // 12 × 550 € = 6.600 € gegen 10.800 €: 61,11 %.
  const r = tax(family(2025, 55000))
  assert.deepEqual([tenancyOf(r, 'tochter').quotePercent, tenancyOf(r, 'tochter').verdict], [61.11, 'forecast'])
  assert.equal(r.expenses.gratuitousCents, undefined)
  assert.equal(itemOf(r, 'dach').deductibleCents, 100000)
})

test('ab 66 %: entgeltlich', () => {
  const r = tax(family(2025, 60000))
  assert.deepEqual([tenancyOf(r, 'tochter').quotePercent, tenancyOf(r, 'tochter').verdict], [66.66, 'paid'])
  assert.equal(r.expenses.gratuitousCents, undefined)
})

test('genau an den Grenzen: 50 % ist keine Aufteilung, 66 % ist entgeltlich', () => {
  assert.equal(tenancyOf(tax(family(2025, 45000)), 'tochter').verdict, 'forecast')
  // 594 € von 900 € sind genau 66 %.
  assert.equal(tenancyOf(tax(family(2025, 59400)), 'tochter').verdict, 'paid')
})

test('bis 2020 gilt die frühere Fassung: Aufteilung unter 66 %, ohne Prognosebereich', () => {
  const r = tax(family(2020, 55000), 2020)
  assert.deepEqual([tenancyOf(r, 'tochter').verdict, r.cheapRent?.law?.split, r.cheapRent?.law?.paid], ['split', 66, 66])
  // 1.000 € × 60/100 × (1 − 6.600/10.800) = 233,33 €.
  assert.equal(itemOf(r, 'dach').gratuitousCents, 23333)
})

test('vor 2012 führt das Register keine Fassung: keine Prüfung, keine Kürzung', () => {
  const r = tax(family(2011, 20000), 2011)
  assert.equal(r.cheapRent?.law, null)
  assert.deepEqual(r.cheapRent?.units, [])
  assert.equal(r.expenses.gratuitousCents, undefined)
})

test('ohne Eintrag gibt es keine Prüfung, und keine Zahl ändert sich', () => {
  const mit = family(2025, 20000)
  const ohne = { ...mit, units: [rented('a', 60), rented('b', 40)] }
  const r = tax(ohne)
  assert.equal(r.cheapRent, undefined)
  assert.equal(r.expenses.gratuitousCents, undefined)
  assert.ok(r.expenses.items.every((i) => i.gratuitousCents === undefined))
  assert.equal(r.expenses.deductibleCents, 180000)
})

test('Mieter heizt selbst: die Quote ist nur eine Untergrenze, unter 66 % keine Kürzung', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { heatingModel: 'selfSupply' }), tenancy('fremd', 'b', 80000)] })
  assert.equal(tenancyOf(r, 'tochter').verdict, 'lowerBound')
  assert.equal(r.expenses.gratuitousCents, undefined)
})

test('Wohnung zeitweise außerhalb der Abrechnung: Die Quote ist nur eine Untergrenze, bis die Umlagen dieser Zeit eingetragen sind (#1423)', () => {
  // Miete 400 €, ortsüblich 1.000 €, Grundsteuer 6.000 € auf zwei gleiche Wohnungen. Ganzes Jahr: (4.800 + 3.000) / 12.000 = 65 %. Ab
  // 01.07. außerhalb: Umlagen 3.000 € × 181/365 = 1.487,67 €, (4.800 + 1.487,67) / 12.000 = 52,39 %, ohne den zweiten Teil.
  const quote = (usageChanges: SnapshotUnit['usageChanges'], over: Partial<SnapshotTenancy> = {}, rent = 40000) => {
    const r = tax(source({ units: [{ ...rented('a', 50, [local(100000)]), usageChanges }, rented('b', 50)],
      tenancies: [tenancy('a1', 'a', rent, over), tenancy('b1', 'b', 80000)], costItems: [item('gs', 2025, { category: 'Grundsteuer', amountCents: 600000 })] }))
    const t = tenancyOf(r, 'a1')
    return { quote: t.quotePercent, verdict: t.verdict, unbilled: t.unbilled, cut: r.expenses.gratuitousCents }
  }
  const out: SnapshotUnit['usageChanges'] = [{ from: '2025-07-01', usage: 'ausgenommen' }]
  const span = [{ from: '2025-07-01', to: '2025-12-31' }]
  assert.deepEqual(quote([]), { quote: 65, verdict: 'forecast', unbilled: undefined, cut: undefined })
  assert.deepEqual(quote(out), { quote: 52.39, verdict: 'lowerBound', unbilled: span, cut: undefined })
  // Auch unter 50 % (300 €: 42,39 %) kürzt Mietfuchs nicht, solange der Teil fehlt.
  assert.deepEqual(quote(out, {}, 30000), { quote: 42.39, verdict: 'lowerBound', unbilled: span, cut: undefined })
  // Ein Betrag ab dem Beginn dieser Zeit beantwortet es: 250 € im Monat ergeben 1.500 €, (4.800 + 1.487,67 + 1.500) / 12.000 = 64,89 %; auch
  // 0 €. Mit 300 € Miete und 0 € wird gekürzt.
  assert.deepEqual(quote(out, { directCharges: [{ from: '2025-07', monthlyCents: 25000 }] }), { quote: 64.89, verdict: 'forecast', unbilled: undefined, cut: undefined })
  assert.equal(quote(out, { directCharges: [{ from: '2025-07', monthlyCents: 0 }] }).verdict, 'forecast')
  const zero = quote(out, { directCharges: [{ from: '2025-07', monthlyCents: 0 }] }, 30000)
  assert.equal(zero.verdict, 'split')
  assert.ok((zero.cut ?? 0) > 0)
  // Ein älterer Betrag gilt anderen Kosten. Ab der oberen Grenze bleibt es entgeltlich: Mehr Umlagen heben die Quote nur.
  assert.equal(quote(out, { directCharges: [{ from: '2024-01', monthlyCents: 1000 }] }).verdict, 'lowerBound')
  assert.equal(quote(out, {}, 60000).verdict, 'paid')
  // Zieht der Mieter vorher aus, fehlt nichts.
  assert.equal(quote(out, { end: '2025-06-30' }).unbilled, undefined)
})

// Haus mit gleich großen Wohnungen. `rent` und `localRent` in Cent; ohne `localRent` ist die Wohnung nicht verbilligt.
type Home = { id: string; rent?: number; localRent?: number; unit?: Partial<SnapshotUnit>; tenancy?: Partial<SnapshotTenancy> }
const homes = (list: Home[], costItems: SnapshotCostItem[], over: Partial<SnapshotSource> = {}): SnapshotSource => source({
  units: list.map((h) => ({ ...(h.rent === undefined ? own(h.id, 50) : rented(h.id, 50, h.localRent === undefined ? undefined : [local(h.localRent)])), ...h.unit })),
  tenancies: list.flatMap((h) => (h.rent === undefined ? [] : [tenancy(h.id, h.id, h.rent, h.tenancy)])), costItems, ...over,
})
const answered = (from: string): Partial<SnapshotTenancy> => ({ directCharges: [{ from, monthlyCents: 0 }] })
const leaves = (from: string): Partial<SnapshotUnit> => ({ usageChanges: [{ from, usage: 'ausgenommen' }] })
const property = item('gs', 2025, { category: 'Grundsteuer', amountCents: 120000 })
const cutOf = (r: TaxReport, id: string): number => itemOf(r, id).gratuitousCents ?? 0

test('Ein Tag außerhalb hebt die Kürzung nicht auf: Ausgesetzt wird nur, wenn die fehlenden Umlagen die Grenze erreichen können (#1423)', () => {
  // A 50 € kalt, ortsüblich 1.000 €. Am 31.12. außerhalb: Umlagen 600 € × 364/365 = 598,36 €, Quote (600 + 598,36) / 12.000 = 9,98 %. Für den
  // einen Tag fehlen höchstens 950 € / 31. Nicht umlagefähig 12.000 €: 6.000 € × (1 − 1.198,36/12.000) = 5.400,82 €.
  const costs = [property, item('v', 2025, { category: 'Nicht umlagefähig', amountCents: 1200000 })]
  const house = (from: string | null, over: Partial<SnapshotTenancy> = {}) => tax(homes([
    { id: 'A', rent: 5000, localRent: 100000, unit: from === null ? {} : leaves(from), tenancy: over }, { id: 'B', rent: 60000 }], costs))
  const day = house('2025-12-31')
  assert.deepEqual([tenancyOf(day, 'A').quotePercent, tenancyOf(day, 'A').verdict, cutOf(day, 'v')], [9.98, 'split', 540082])
  assert.deepEqual(tenancyOf(day, 'A').unbilled, [{ from: '2025-12-31', to: '2025-12-31' }])
  // Fehlen elf Monate oder das ganze Jahr, kann die Grenze erreicht sein; mit einer Antwort nicht mehr.
  for (const from of ['2025-02-01', '2025-01-02', '2025-01-01']) {
    assert.deepEqual([tenancyOf(house(from), 'A').verdict, cutOf(house(from), 'v')], ['lowerBound', 0], from)
    assert.equal(tenancyOf(house(from, answered(from.slice(0, 7))), 'A').verdict, 'split', from)
  }
  // Vereinbarte Vorauszahlungen zählen in der Zeit außerhalb mit ihrem Soll, wie bei einer Wohnung, die das ganze Jahr außerhalb ist: 50 € im
  // Monat, also 10 % an jedem Tag des Wechsels.
  const paid = { prepayments: [{ from: '2010-01', monthlyCents: 5000 }] }
  for (const from of ['2025-01-01', '2025-01-02', '2025-07-01', '2025-12-31']) {
    const r = house(from, paid)
    assert.deepEqual([tenancyOf(r, 'A').verdict, tenancyOf(r, 'A').unbilled], ['split', undefined], from)
    assert.ok(Math.abs(cutOf(r, 'v') - 540000) <= 1000, `${from}: ${cutOf(r, 'v')}`)
  }
  // Zwischen den Grenzen: 640 € von 1.000 € und ein fehlender Tag, höchstens 360 € / 31, erreichen 66 % nicht.
  const between = tax(homes([{ id: 'A', rent: 60000, localRent: 100000, unit: leaves('2025-12-31') }, { id: 'B', rent: 60000 }], [item('gs', 2025, { category: 'Grundsteuer', amountCents: 96000 })]))
  assert.equal(tenancyOf(between, 'A').verdict, 'forecast')
  // Bei einer Pauschale fehlt nichts: Ihr Soll zählt das ganze Jahr.
  assert.equal(tenancyOf(house('2025-07-01', { costModel: 'flatRate', flatRates: [{ from: '2010-01', monthlyCents: 5000 }] }), 'A').unbilled, undefined)
})

test('Nach einer Zeit außerhalb wieder vermietet: Der Hinweis nennt auch die Zeit danach, und sie wird nach Fläche gekürzt (#1452)', () => {
  const back: Partial<SnapshotUnit> = { usageChanges: [{ from: '2025-04-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }] }
  const house = (over: Partial<SnapshotTenancy>) => tax(homes([{ id: 'A', rent: 20000, localRent: 70000, unit: back, tenancy: over }, { id: 'B', rent: 60000 }], [property]))
  // Die Abrechnung bucht Januar bis März: 600 € × 90/365 = 147,95 €.
  assert.deepEqual([tenancyOf(house({}), 'A').verdict, tenancyOf(house({}), 'A').unbilled], ['lowerBound', [{ from: '2025-04-01', to: '2025-12-31' }]])
  // Mit Antwort: Quote (2.400 + 147,95) / 8.400 = 30,33 %, gekürzt wird das halbe Haus: 600 € × (1 − 2.547,95/8.400) = 418,00 €.
  const r = house(answered('2025-04'))
  assert.deepEqual([tenancyOf(r, 'A').quotePercent, cutOf(r, 'gs')], [30.33, 41800])
})

test('fehlt für einen Monat die ortsübliche Miete, wird nicht gerechnet', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, units: [rented('a', 60, [local(90000, '2025-07')]), rented('b', 40)] })
  const t = tenancyOf(r, 'tochter')
  assert.deepEqual([t.verdict, t.quotePercent, t.missingMonths], ['incomplete', null, [1, 2, 3, 4, 5, 6]])
  assert.equal(r.expenses.gratuitousCents, undefined)
})

test('ein halbes Jahr verbilligt: gekürzt wird nach den Tagen des Mietverhältnisses', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { end: '2025-06-30' }), tenancy('fremd', 'b', 80000)] })
  const t = tenancyOf(r, 'tochter')
  // 6 × 200 € gegen 6 × 900 €: 22,22 %, an 181 von 365 Tagen.
  assert.deepEqual([t.days, t.quotePercent, t.verdict], [181, 22.22, 'split'])
  // 1.000 € × 0,6 × 7/9 × 181/365 = 231,41 €.
  assert.equal(itemOf(r, 'dach').gratuitousCents, Math.round(100000 * 0.6 * (7 / 9) * (181 / 365)))
})

test('Umlagen aus der Abrechnung des Kalenderjahres: der Anteil des Mieters an den Kosten', () => {
  // Grundsteuer 1.000 € nach Fläche: Die Tochter trägt 600 €; Vorauszahlung 100 € im Monat.
  const s = family(2025, 20000)
  const r = tax({
    ...s,
    tenancies: [tenancy('tochter', 'a', 20000, { prepayments: [{ from: '2010-01', monthlyCents: 10000 }] }), tenancy('fremd', 'b', 80000)],
    costItems: [...s.costItems, item('grundsteuer', 2025, { category: 'Grundsteuer', amountCents: 100000 })],
  })
  const t = tenancyOf(r, 'tochter')
  assert.deepEqual([t.chargesSource, t.chargesCents, t.entgeltCents], ['settlement', 60000, 300000])
})

test('mit eigener Wohnung: privater Teil und unentgeltlicher Teil zählen nicht doppelt', () => {
  // 100 m² eigen, 100 m² an die Tochter für 200 € statt 900 €. Dach 2.000 € nach Fläche: 1.000 € privat, vom Rest
  // 1.000 € × 7/9 = 777,78 € unentgeltlich.
  const r = tax(source({
    units: [own('eigen', 100), rented('a', 100, [local(90000)])],
    tenancies: [tenancy('tochter', 'a', 20000)],
    costItems: [item('dach', 2025, { amountCents: 200000 })],
  }))
  const x = itemOf(r, 'dach')
  assert.deepEqual([x.privateCents, x.gratuitousCents, x.deductibleCents], [100000, 77778, 22222])
  assert.equal(x.privateCents + (x.gratuitousCents ?? 0) + x.deductibleCents, x.amountCents)
})

test('eine Gutschrift wird spiegelbildlich gekürzt', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, costItems: [item('erstattung', 2025, { amountCents: -10000 })] })
  // −100 € × 0,6 × 7/9 = −46,67 €.
  assert.deepEqual([itemOf(r, 'erstattung').gratuitousCents, itemOf(r, 'erstattung').deductibleCents], [-4667, -5333])
})

test('fehlt der Wohnung die Fläche, bleibt eine Position nach Fläche ungekürzt und wird genannt', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, units: [rented('a', 0, [local(90000)]), rented('b', 40)] })
  assert.equal(itemOf(r, 'dach').gratuitousCents, undefined)
  assert.deepEqual(r.cheapRent?.units.find((u) => u.unitId === 'a')?.unallocated.map((u) => u.costItemId), ['dach'])
  // Direkt zugeordnet geht weiter.
  assert.equal(itemOf(r, 'a-direkt').gratuitousCents, 23333)
})

test('Betriebsstrom: gekürzt wird die Stromrechnung, nicht ihr Abzug, sonst fehlte der Ausschnitt (Durchsicht)', () => {
  // Allgemeinstrom 1.000 € nach Fläche, davon 100 € Betriebsstrom der Heizung abgezogen und selbst getragen. Die bezahlte
  // Rechnung bleibt 1.000 € (Ausgleichszeile +100 €). Die Tochter trägt laut Abrechnung 900 € × 0,6 = 540 € Umlagen, ihr
  // Entgelt ist 2.940 € von 10.800 €; gekürzt wird 1.000 € × 0,6 × 7.860/10.800 = 436,67 €.
  const s = family(2025, 20000)
  const r = tax({
    ...s,
    costItems: [
      item('strom', 2025, { category: 'Beleuchtung/Allgemeinstrom', amountCents: 100000 }),
      item('abzug', 2025, { category: 'Beleuchtung/Allgemeinstrom', amountCents: -10000, operatingPower: 'deduction' }),
    ],
  })
  assert.equal(tenancyOf(r, 'tochter').entgeltCents, 294000)
  assert.equal(itemOf(r, 'strom').gratuitousCents, 43667)
  assert.equal(itemOf(r, 'abzug').gratuitousCents, undefined)
  assert.equal(r.expenses.gratuitousCents, 43667)
})

test('überschneiden sich zwei verbilligte Mietverhältnisse, ist höchstens alles unentgeltlich', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000), tenancy('sohn', 'a', 10000), tenancy('fremd', 'b', 80000)] })
  const u = r.cheapRent?.units.find((x) => x.unitId === 'a')
  assert.ok((u?.paidFactor ?? -1) >= 0, String(u?.paidFactor))
})

// Vom Mieter unmittelbar an Dritte gezahlte umlagefähige Kosten (#257, Entscheidung in PR #422): Sie gehören zum
// Entgelt (BFH IX R 7/20, Rz. 21; OFD Frankfurt, Tz. 3), nie in die Werbungskosten oder die Abrechnung.
test('direkt an Dritte gezahlte Kosten zählen zum Entgelt: 200 € kalt + 150 € Gas gegen 900 € warm', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { directCharges: [{ from: '2010-01', monthlyCents: 15000 }] }), tenancy('fremd', 'b', 80000)] })
  const t = tenancyOf(r, 'tochter')
  // 12 × 350 € = 4.200 € von 10.800 €: 38,88 % (abgeschnitten).
  assert.deepEqual([t.directChargesCents, t.entgeltCents, t.quotePercent, t.verdict], [180000, 420000, 38.88, 'split'])
  // Dach: 1.000 € × 0,6 × 6.600/10.800 = 366,67 €.
  assert.equal(itemOf(r, 'dach').gratuitousCents, 36667)
  // Die Werbungskosten selbst ändert der Betrag nicht: Brutto bleibt Brutto.
  assert.equal(r.expenses.totalCents, 180000)
})

test('direkt gezahlte Kosten heben über die Grenze: dann keine Kürzung', () => {
  const s = family(2025, 20000)
  // 200 € + 400 € = 600 € von 900 €: 66,67 %, entgeltlich.
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { directCharges: [{ from: '2010-01', monthlyCents: 40000 }] }), tenancy('fremd', 'b', 80000)] })
  assert.equal(tenancyOf(r, 'tochter').verdict, 'paid')
  assert.equal(r.expenses.gratuitousCents, undefined)
})

test('Mieter heizt selbst mit eingetragenen direkt gezahlten Kosten: es wird normal gerechnet', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { heatingModel: 'selfSupply', directCharges: [{ from: '2010-01', monthlyCents: 15000 }] }), tenancy('fremd', 'b', 80000)] })
  assert.equal(tenancyOf(r, 'tochter').verdict, 'split')
  assert.equal(itemOf(r, 'dach').gratuitousCents, 36667)
})

test('direkt gezahlte Kosten im angebrochenen Monat nach Tagen, ab ihrem Monat', () => {
  const s = family(2025, 20000)
  const r = tax({ ...s, tenancies: [tenancy('tochter', 'a', 20000, { directCharges: [{ from: '2025-07', monthlyCents: 15000 }] }), tenancy('fremd', 'b', 80000)] })
  assert.equal(tenancyOf(r, 'tochter').directChargesCents, 90000)
})

// ---------- Durchsicht von PR #422 ----------

test('S1: umlagefähige Position mit Einzelbeträgen: gekürzt wird der Anteil des Mieters laut Abrechnung, nicht die Fläche', () => {
  // Heizung 1.000 € nach Einzelbeträgen, die Tochter trägt 100 €, ihre Wohnung hat 50 % der Fläche. Entgelt 2.400 € + 100 €
  // Umlagen = 2.500 € von 10.800 €; unentgeltlich 8.300/10.800. Gekürzt 100 € × 8.300/10.800 = 76,85 €, nicht
  // 1.000 € × 0,5 × 8.300/10.800 = 384,26 €.
  const r = tax(source({
    units: [rented('a', 50, [local(90000)]), rented('b', 50)],
    tenancies: [tenancy('tochter', 'a', 20000), tenancy('fremd', 'b', 80000)],
    costItems: [item('heizung', 2025, { category: 'Heizung und Warmwasser', amountCents: 100000, key: 'amounts', tenancyAmounts: { tochter: 10000, fremd: 90000 } })],
  }))
  assert.equal(tenancyOf(r, 'tochter').entgeltCents, 250000)
  assert.equal(itemOf(r, 'heizung').gratuitousCents, 7685)
})

test('S1: Pauschale: der Anteil steht nicht in der Abrechnung, dann gilt die Fläche', () => {
  const r = tax(source({
    units: [rented('a', 50, [local(90000)]), rented('b', 50)],
    tenancies: [tenancy('tochter', 'a', 20000, { costModel: 'flatRate', flatRates: [{ from: '2010-01', monthlyCents: 0 }] }), tenancy('fremd', 'b', 80000)],
    costItems: [item('grundsteuer', 2025, { category: 'Grundsteuer', amountCents: 100000 })],
  }))
  // 1.000 € × 0,5 × (1 − 2.400/10.800) = 388,89 €.
  assert.equal(itemOf(r, 'grundsteuer').gratuitousCents, 38889)
})

test('S3: die Quote wird abgeschnitten, nicht gerundet: 49,999 % ist 49,99 % und aufgeteilt', () => {
  const s = source({
    units: [rented('a', 60, [local(100000)]), rented('b', 40)],
    tenancies: [tenancy('tochter', 'a', 49999), tenancy('fremd', 'b', 80000)],
    costItems: [item('dach', 2025, {})],
  })
  assert.deepEqual([tenancyOf(tax(s), 'tochter').quotePercent, tenancyOf(tax(s), 'tochter').verdict], [49.99, 'split'])
  const s2 = { ...s, tenancies: [tenancy('tochter', 'a', 65999), tenancy('fremd', 'b', 80000)] }
  assert.deepEqual([tenancyOf(tax(s2), 'tochter').quotePercent, tenancyOf(tax(s2), 'tochter').verdict], [65.99, 'forecast'])
})

test('K3: eine vermietete Wohnung außerhalb der Abrechnungseinheit wird geprüft', () => {
  const house = (over: Partial<SnapshotTenancy>): TaxReport => tax(source({
    units: [{ id: 'gewerbe', name: 'gewerbe', areaM2: 60, participates: false, selfUsed: false, localRents: [local(90000)] }, rented('b', 40)],
    tenancies: [tenancy('tochter', 'gewerbe', 20000, over), tenancy('fremd', 'b', 80000)],
    costItems: [item('dach', 2025, {})],
  }))
  // Keine Abrechnung und keine Vorauszahlung: Was die Tochter an Umlagen zahlt, ist offen (#1423). Mit 0 € wird gekürzt.
  assert.deepEqual([tenancyOf(house({}), 'tochter').verdict, tenancyOf(house({}), 'tochter').unbilled], ['lowerBound', [{ from: '2025-01-01', to: '2025-12-31' }]])
  const r = house({ directCharges: [{ from: '2010-01', monthlyCents: 0 }] })
  assert.equal(tenancyOf(r, 'tochter').verdict, 'split')
  assert.equal(itemOf(r, 'dach').gratuitousCents, 46667)
})

test('K4: eine verrechnete CO₂-Erstattung mindert das Entgelt nicht (wie beim Vorschlag nach § 560)', () => {
  // Die Erstattung von 240 € steht als Gutschriftzeile in der Abrechnung der Tochter; sie fällt nicht wieder an und ist
  // keine Minderung der Umlagen (`recurringShareCents`). Grundsteuer 1.000 € nach Fläche: Die Tochter trägt 600 €.
  const s = family(2025, 20000)
  const snapshot = snapshotOf({
    ...s,
    tenancies: [tenancy('tochter', 'a', 20000, { heatingModel: 'selfSupply', directCharges: [{ from: '2010-01', monthlyCents: 15000 }] }), tenancy('fremd', 'b', 80000)],
    costItems: [item('grundsteuer', 2025, { category: 'Grundsteuer', amountCents: 100000 })],
  }, 2025)
  const r = taxReport({
    ...snapshot,
    co2Refunds: [{
      id: 'e', tenancyId: 'tochter', supplierBilledAt: '2025-01-20', claimedAt: '2025-03-01', amountCents: 24000, settlePeriod: calendarPeriod(2025), paidOutOn: null,
      billedFrom: null, billedTo: null, emissionsKg: null, co2CostCents: null, areaM2: 60, ownAppliances: false, commercialUse: false, commercialMetered: false,
      nonResidential: false, restriction: 'none', halfSplitFrom: null, gridFeeCents: null, bioCostCents: null,
    }],
  })
  assert.equal(tenancyOf(r, 'tochter').chargesCents, 60000)
})

// #259: Die Prüfung liest die Nutzung nach Tagen. Wohnung a ist bis 30.06.2025 selbstgenutzt und ab 01.07. verbilligt an
// die Tochter vermietet: geprüft wird sie trotzdem, und gekürzt nur für die 184 vermieteten Tage.
test('Nutzungswechsel: eine erst ab Juli vermietete Wohnung wird geprüft und nach den vermieteten Tagen gekürzt', () => {
  const s = family(2025, 20000)
  const r = tax({
    ...s,
    units: [{ ...rented('a', 60, [local(90000)]), participates: false, selfUsed: true, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }, rented('b', 40)],
    tenancies: [tenancy('tochter', 'a', 20000, { start: '2025-07-01', personHistory: [{ from: '2025-07-01', persons: 1 }] }), tenancy('fremd', 'b', 80000)],
  })
  const t = tenancyOf(r, 'tochter')
  assert.deepEqual([t.days, t.quotePercent, t.verdict], [184, 22.22, 'split'])
  // Privat (selbstgenutzt Januar bis Juni) 1.000 € × 60 × 181/365 / 100 = 297,53 €; unentgeltlich 1.000 € × 0,6 × 7/9 × 184/365.
  assert.equal(itemOf(r, 'dach').privateCents, Math.round(100000 * 0.6 * 181 / 365))
  assert.equal(itemOf(r, 'dach').gratuitousCents, Math.round(100000 * 0.6 * (7 / 9) * (184 / 365)))
})

test('Nutzungswechsel: ein Mietverhältnis in einer Zeit der Eigennutzung zählt nicht als verbilligte Tage', () => {
  const s = family(2025, 20000)
  const r = tax({
    ...s,
    units: [{ ...rented('a', 60, [local(90000)]), usageChanges: [{ from: '2025-07-01', usage: 'eigen' }], selfPersons: 1 }, rented('b', 40)],
    tenancies: [tenancy('tochter', 'a', 20000), tenancy('fremd', 'b', 80000)],
  })
  // Bis 30.06. vermietet (181 Tage), danach selbstgenutzt: das Mietverhältnis zählt nur 181 Tage.
  assert.equal(tenancyOf(r, 'tochter').days, 181)
})

// Integrationsdurchsicht 0.13.0, M1 (#422 × #419): Ein Abzug des Betriebsstroms, der als dem Messdienst gemeldet gilt,
// steht in der Steuer als eigene negative Position (er steckt im Betrag des Messdienstes). Er gehört zur Wohnung wie jede
// andere Position und wird mitgekürzt; nur ein Abzug, der in der Ausgleichszeile steckt, bleibt außen vor.
test('M1: ein dem Messdienst gemeldeter Abzug des Betriebsstroms wird bei verbilligter Vermietung mitgekürzt', () => {
  type Source = Parameters<typeof taxReportFor>[0]
  type Plant = NonNullable<Source['heatingPlants']>[number]
  type Item = Source['costItems'][number]
  const plant: Plant = {
    id: 'hp1', propertyId: 'objekt-1', name: 'Kessel', method: 'service', source: 'building', supply: 'central',
    energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
    periodStartMonth: null, periodChanges: [], separateSpans: [], separateSettlement: false, endsOn: null, replacesPlantId: null,
  }
  const pos = (id: string, amountCents: number, over: Partial<Item> = {}): Item => ({ id, propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Grundsteuer', description: id, amountCents, key: 'area', ...over })
  const house = (deduction: Partial<Item>): Source => ({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
    units: [{ ...rented('eg', 60, [local(150000)]), propertyId: 'objekt-1' }, { ...rented('og', 40), propertyId: 'objekt-1' }],
    tenancies: [tenancy('tochter', 'eg', 20000), tenancy('fremd', 'og', 80000)],
    costItems: [
      pos('md', 300000, { category: HEATING_CATEGORY, heatingPlantId: 'hp1' }),
      pos('hs', 100000, { category: 'Beleuchtung/Allgemeinstrom', key: 'units' }),
      pos('ab', -20000, { category: 'Beleuchtung/Allgemeinstrom', key: 'units', operatingPower: 'deduction', operatingPowerGeneralId: 'hs', ...deduction }),
    ],
    meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [plant],
  })
  // Ohne Angabe gilt der Abzug ohne Verweis beim Messdienst als gemeldet, ebenso mit „gemeldet“.
  for (const over of [{}, { operatingPowerReported: true }] as Partial<Item>[]) {
    const r = taxReportFor(house(over), 'objekt-1', 2025)
    // Unentgeltlich 74,44 %. Die Tochter trägt 1.800 € Messdienst, 500 € Allgemeinstrom und −100 € Abzug:
    // (1.800 + 500 − 100) × 74,44 % = 1.637,78 € statt 1.712,22 €, wenn der Abzug fehlte.
    assert.equal(r.expenses.gratuitousCents, 163778)
    assert.ok((itemOf(r, 'ab').gratuitousCents ?? 0) < 0, 'der Abzug wird mitgekürzt')
  }
  // „Nicht gemeldet, selbst getragen“: der Abzug steckt in der Ausgleichszeile und wird nicht gekürzt.
  const kept = taxReportFor(house({ operatingPowerReported: false }), 'objekt-1', 2025)
  assert.equal(itemOf(kept, 'ab').gratuitousCents ?? 0, 0)
})

test('Kauf mitten im Monat: Kürzung, genannte Quote und entgeltlicher Anteil kommen aus derselben ungerundeten Quote (#1438)', () => {
  // Kauf am 17.12.: 15 von 31 Tagen. Miete 120 € von ortsüblich 400 € sind an jedem Tag genau 30 %. In Cent 58,06 € von 193,55 € =
  // 29,997 %: Damit gerechnet, standen „30 %“ und „29,99 %“ nebeneinander, und von 10.000 € fielen 7.000,26 € statt 7.000,00 € weg.
  const bought = (rent: number, localRent: number, from = '2025-12-17'): TaxReport => taxReport({
    ...snapshotOf(source({ units: [rented('A', 50, [local(localRent)])], tenancies: [tenancy('a', 'A', rent)], costItems: [item('v', 2025, { category: 'Nicht umlagefähig', amountCents: 1000000 })] }), 2025),
    ownership: { from },
  })
  const r = bought(12000, 40000)
  assert.deepEqual([tenancyOf(r, 'a').entgeltCents, tenancyOf(r, 'a').comparisonCents, tenancyOf(r, 'a').quotePercent], [5806, 19355, 30])
  assert.ok(Math.abs((r.cheapRent?.units[0]?.paidFactor ?? 0) - 0.3) < 1e-12)
  assert.deepEqual([itemOf(r, 'v').gratuitousCents, itemOf(r, 'v').deductibleCents], [700000, 300000])
  // Genau auf den Grenzen: 50 % wird nicht aufgeteilt, 66 % gilt als entgeltlich, ein Cent Miete weniger liegt darunter.
  const verdict = (rent: number, localRent: number): (string | number | null)[] => { const t = tenancyOf(bought(rent, localRent), 'a'); return [t.verdict, t.quotePercent] }
  assert.deepEqual([verdict(20000, 40000), verdict(19999, 40000)], [['forecast', 50], ['split', 49.99]])
  assert.deepEqual([verdict(26400, 40000), verdict(26399, 40000)], [['paid', 66], ['forecast', 65.99]])
  // Gleichbleibende Miete: Die Quote ist Miete durch ortsübliche Miete, an welchem Tag der Kauf auch liegt.
  for (let i = 0; i < 400; i++) {
    const [rent, localRent] = [5000 + ((i * 7919) % 30000), 72000 + ((i * 104729) % 90000)]
    const r = bought(rent, localRent, new Date(Date.UTC(2025, 0, 2 + ((i * 37) % 364))).toISOString().slice(0, 10))
    const exact = rent / localRent
    const text = JSON.stringify({ i, rent, localRent })
    assert.equal(tenancyOf(r, 'a').quotePercent, Math.floor(exact * 10000 + 1e-7) / 100, text)
    assert.equal(itemOf(r, 'v').gratuitousCents, Math.round(1000000 * (1 - exact) + 1e-7), text)
  }
})

test('Kauf oder Verkauf im Jahr: Umlagen zählen nur in den Monaten, für die die Abrechnung sie bucht (#1439)', () => {
  type Owned = NonNullable<ReturnType<typeof snapshotOf>['ownership']>
  const flat = (over: Partial<SnapshotUnit>, t: Partial<SnapshotTenancy>, ownership?: Owned): TaxReport => taxReport({
    ...snapshotOf(source({
      units: [{ ...rented('A', 50, [local(52000)]), ...over }, rented('B', 50)], tenancies: [tenancy('a', 'A', 20000, t), tenancy('b', 'B', 50000)],
      costItems: [item('g', 2025, { category: 'Grundsteuer', amountCents: 210000 }), item('v', 2025, { category: 'Nicht umlagefähig', amountCents: 120000 })],
    }), 2025), ...(ownership ? { ownership } : {}),
  })
  // A ab 01.10. außerhalb, für diese Zeit 0 € eingetragen: 2.100 € × 1/2 × 273/365 = 785,34 € für neun Monate. Kauf am 01.07.: drei davon,
  // 261,78 €; Quote (1.200 + 261,78) / 3.120 = 46,85 %. Über alle zwölf Monate verteilt waren es 392,67 € und 51,04 %, also keine Kürzung.
  const out = { usageChanges: [{ from: '2025-10-01', usage: 'ausgenommen' as const }] }
  const none = { directCharges: [{ from: '2025-10', monthlyCents: 0 }] }
  const r = flat(out, none, { from: '2025-07-01' })
  assert.deepEqual([tenancyOf(r, 'a').chargesCents, tenancyOf(r, 'a').quotePercent, tenancyOf(r, 'a').verdict], [26178, 46.85, 'split'])
  assert.deepEqual([itemOf(r, 'v').gratuitousCents, itemOf(r, 'v').deductibleCents], [31889, 88111])
  // Verkauf zum 01.07.: sechs von neun Monaten
  assert.equal(tenancyOf(flat(out, none, { transferMonth: '2025-07' }), 'a').chargesCents, 52356)

  // Beliebige Tage: Der Teil der Umlagen ist die Summe der Monatsanteile (Tage durch Tage des Monats) der gebuchten Tage in der Besitzzeit durch
  // die aller gebuchten Tage, Tag für Tag gezählt.
  const day = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
  const months = (from: number, to: number): number => { let sum = 0; for (let n = from; n <= to; n++) sum += 1 / new Date(Date.UTC(2025, Number(day(n).slice(5, 7)), 0)).getUTCDate(); return sum }
  for (let i = 0; i < 300; i++) {
    const [start, change, end] = [(i * 37) % 150, 160 + ((i * 53) % 100), 270 + ((i * 29) % 90)]
    const early = i % 2 === 0 // vermietet bis zum Wechsel, sonst erst ab ihm
    const over = early ? { usageChanges: [{ from: day(change), usage: 'ausgenommen' as const }] }
      : { participates: false, selfUsed: i % 4 === 1, usageChanges: [{ from: day(change), usage: 'vermietet' as const }] }
    const t = { start: day(start), end: day(end), ...none }
    const billed = early ? [start, change - 1] as const : [change, end] as const
    const all = tenancyOf(flat(over, t), 'a').chargesCents
    const [bought, sold] = [1 + ((i * 41) % 250), 5 + (i % 8)]
    const month = `2025-${String(sold).padStart(2, '0')}`
    const lastDay = Math.round((Date.UTC(2025, sold - 1, 0) - Date.UTC(2025, 0, 1)) / 86400000)
    for (const [ownership, from, to] of [[{ from: day(bought) }, bought, 364], [{ transferMonth: month }, 0, lastDay]] as const) {
      if (from > end || to < start) continue
      const [a, b] = [Math.max(from, billed[0]), Math.min(to, billed[1])]
      const expected = all * (a > b ? 0 : months(a, b)) / months(billed[0], billed[1])
      const got = tenancyOf(flat(over, t, ownership), 'a').chargesCents
      assert.ok(Math.abs(got - expected) <= 1, JSON.stringify({ i, over, t, ownership, got, expected }))
    }
  }
})

test('Position ohne Menge: Die Kürzung folgt Fläche und Tagen statt auszufallen, und Karte und Rechenweg sagen es (#1441)', () => {
  type Reading = SnapshotSource['readings'][number]
  const stands = (id: string, ...steps: [string, number][]): Reading[] => steps.map(([date, value]) => ({ id: `${id}${date}`, meterId: id, date, value }) as Reading)
  const water = (areas: [number, number], readings: Reading[], over: Partial<SnapshotCostItem> = {}, start = '2010-01-01'): SnapshotSource => source({
    units: [rented('A', areas[0], [local(90000)]), rented('B', areas[1])], tenancies: [tenancy('a', 'A', 20000, { start }), tenancy('b', 'B', 60000)],
    costItems: [item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 120000, ...over })],
    meters: ['A', 'B'].map((id) => ({ id: `m${id}`, name: id, unitId: id, type: 'kaltwasser', unit: 'm³' })) as SnapshotSource['meters'], readings,
  })
  const before = [...stands('mA', ['2024-12-31', 0], ['2025-06-30', 30], ['2025-12-31', 30]), ...stands('mB', ['2024-12-31', 0], ['2025-06-30', 20], ['2025-12-31', 20])]
  const bought = (s: SnapshotSource, from: string): TaxReport => taxReport({ ...snapshotOf(s, 2025), ownership: { from } })
  const cut = (r: TaxReport): number => itemOf(r, 'w').gratuitousCents ?? 0
  const notes = (r: TaxReport): string[] => r.cheapRent?.units[0]?.notes ?? []
  // Keine Ablesung: 1.200 € × 1/2 × (1 − 200/900) = 466,67 €. Bisher 0 €.
  const unread = tax(water([50, 50], []))
  assert.equal(cut(unread), 46667)
  assert.equal(notes(unread).length, 1)
  assert.match(notes(unread)[0] ?? '', /nicht verteilt.*nach Wohnfläche und Tagen/)
  assert.ok(itemOf(unread, 'w').steps.some((x) => x.value === notes(unread)[0]))
  // Kauf am 01.07., der Verbrauch liegt davor: Umlagen 720 € × 6/12, Quote 1.560 / 5.400; 1.200 € × 1/2 × (1 − 1.560/5.400) = 426,67 €
  const late = bought(water([50, 50], before), '2025-07-01')
  assert.equal(cut(late), 42667)
  assert.match(notes(late)[0] ?? '', /Besitzzeit.*nach Wohnfläche und Tagen/)
  // Gibt es eine Menge, gilt sie, und es steht kein Satz da: ganzes Jahr 30 von 50 m³
  const measured = tax(water([50, 50], before))
  assert.deepEqual([cut(measured), notes(measured)], [Math.round(72000 * (1 - 312000 / 1080000)), []])
  // Einzelbetrag eines anderen Mieters: Der Schlüssel nennt ihn, A trägt nichts, auch in der Besitzzeit.
  const named = water([50, 50], [], { key: 'amounts', tenancyAmounts: { b: 120000 } })
  assert.deepEqual([cut(tax(named)), cut(bought(named, '2025-07-01'))], [0, 0])
  // Beliebige Flächen, Einzugs- und Kauftage: Betrag × Fläche × Tage in der Besitzzeit × (1 − 200/900), denn ohne Umlagen ist die Quote fest.
  for (let i = 0; i < 200; i++) {
    const [areaA, areaB, moved, buy] = [20 + ((i * 17) % 90), 20 + ((i * 31) % 70), (i * 13) % 200, 1 + ((i * 37) % 300)]
    const on = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
    const r = bought(water([areaA, areaB], [], {}, on(moved)), on(buy))
    const expected = 120000 * (areaA / (areaA + areaB)) * (1 - 200 / 900) * (365 - Math.max(moved, buy)) / (365 - buy)
    // Die Miete des angebrochenen Einzugsmonats ist auf Cent gerundet, die Quote deshalb um höchstens 1 / 90.000 anders.
    assert.ok(Math.abs(cut(r) - expected) <= 2, JSON.stringify({ i, areaA, areaB, moved, buy, got: cut(r), expected }))
  }
})

test('Wohnung außerhalb neben Anteilen laut Abrechnung: ihr Teil nach Fläche zuerst, der Rest nach der Abrechnung (#1442)', () => {
  const zero = { unit: { participates: false }, tenancy: answered('2025-01') }
  const cheap = (id: string, over: Partial<Home> = {}): Home => ({ id, rent: 20000, localRent: 70000, ...over })
  const house = (...list: Home[]): TaxReport => tax(homes(list, [property]))
  const perUnit = (r: TaxReport): number[] => (r.cheapRent?.units ?? []).map((u) => u.gratuitousCents)
  // A außerhalb, 200 von 700 €: 600 € × 5/7 = 428,57 €. B trägt laut Abrechnung 1.200 €, Quote 300 von 700 €; übrig sind 600 € × 4/7 = 342,86 €.
  const both = house(cheap('A', zero), cheap('B'))
  assert.deepEqual([cutOf(both, 'gs'), itemOf(both, 'gs').deductibleCents, perUnit(both)], [77143, 42857, [42857, 34286]])
  assert.match(both.cheapRent?.units[0]?.notes?.[0] ?? '', /den Rest nach den Anteilen laut Abrechnung/)
  assert.match(both.cheapRent?.units[1]?.notes?.[0] ?? '', /ein anderer Betrag als der Anteil laut Abrechnung/)
  // Drei Wohnungen, C zahlt normal: A 400 € × 5/7, B die Hälfte der übrigen 800 € mit Quote 250 von 700 €: 285,71 + 257,14 = 542,86 €.
  assert.equal(cutOf(house(cheap('A', zero), cheap('B'), { id: 'C', rent: 60000 }), 'gs'), 54286)
  // A außerhalb zahlt normal: B trägt trotzdem nur seine Hälfte, 342,86 € statt 685,71 €.
  assert.equal(cutOf(house({ id: 'A', rent: 60000, ...zero }, cheap('B')), 'gs'), 34286)
  // Dazu eine selbst genutzte Wohnung: 1/3 privat, die übrigen 800 € je zur Hälfte. B trägt laut Abrechnung 600 €, Quote 250 von 700 €.
  const self = house(cheap('A', zero), cheap('B'), { id: 'C' })
  assert.deepEqual([itemOf(self, 'gs').privateCents, cutOf(self, 'gs')], [40000, Math.round(40000 * (5 / 7) + 40000 * (4.5 / 7))])
  // A ab 01.07. außerhalb, B normal: 297,53 € laut Abrechnung und 302,47 € nach Fläche sind 600 €, Quote 2.697,53 / 8.400: 407,32 €.
  const from = (d: string): number => cutOf(house(cheap('A', { unit: leaves(d), tenancy: answered(d.slice(0, 7)) }), { id: 'B', rent: 60000 }), 'gs')
  assert.equal(from('2025-07-01'), 40732)
  // Nur in B verbilligt und normal in A: nichts kommt dazu, der Anteil laut Abrechnung bleibt.
  assert.equal(cutOf(house({ id: 'A', rent: 60000 }, cheap('B')), 'gs'), Math.round(60000 * (4.5 / 7)))
})

test('Anlage V nach Fläche: Die Kürzung ist für jeden Wechsel das Verhältnis der Flächen des ganzen Gebäudes, Tag für Tag (#1442)', () => {
  // Eigene Rechnung: Nach Fläche geteilte Kosten treffen eine Wohnung mit ihrer Fläche durch die aller Wohnungen, gleich ob sie zur Abrechnung
  // gehört. Kürzung = 1.200 € × Σ Fläche/Gebäude × Tage/365 × (1 − Quote), mit der Quote aus dem Bericht.
  const on = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
  for (let i = 0; i < 400; i++) {
    const uses = ['in', 'out', 'self', 'leaves', 'joins', 'returns'] as const
    const flats = Array.from({ length: 2 + (i % 4) }, (_, k) => ({ id: `u${k}`, area: 20 + ((i * 17 + k * 41) % 90), use: k === 0 ? 'in' : uses[(i * 5 + k * 7 + (i >> 3)) % 6] ?? 'in', rent: 5000 + ((i * 7919 + k * 13007) % 60000), day: 1 + ((i * 37 + k * 101) % 330), cheap: (i + k) % 3 !== 2 }))
    const changes: Record<string, (d: number) => SnapshotUnit['usageChanges']> = {
      leaves: (d) => [{ from: on(d), usage: 'ausgenommen' }], joins: (d) => [{ from: '2024-01-01', usage: 'ausgenommen' }, { from: on(d), usage: 'vermietet' }],
      returns: (d) => [{ from: on(d), usage: 'ausgenommen' }, { from: on(d + 20), usage: 'vermietet' }] }
    const s = source({
      units: flats.map((f) => (f.use === 'self' ? own(f.id, f.area) : { ...rented(f.id, f.area, f.cheap ? [local(70000)] : undefined), ...(f.use === 'out' ? { participates: false } : {}), ...(changes[f.use] ? { usageChanges: changes[f.use]?.(f.day) } : {}) })),
      tenancies: flats.flatMap((f) => (f.use === 'self' ? [] : [tenancy(f.id, f.id, f.rent, { directCharges: Array.from({ length: 24 }, (_, m) => ({ from: `${2024 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`, monthlyCents: 0 })) })])),
      costItems: [property],
    })
    const r = tax(s)
    const area = flats.reduce((a, f) => a + f.area, 0)
    const expected = (r.cheapRent?.units ?? []).flatMap((u) => u.tenancies.filter((t) => t.verdict === 'split').map((t) => (120000 * (flats.find((f) => f.id === u.unitId)?.area ?? 0)) / area * (t.days / 365) * (1 - t.entgeltCents / t.comparisonCents))).reduce((a, x) => a + x, 0)
    assert.ok(Math.abs(cutOf(r, 'gs') - expected) <= 2, JSON.stringify({ i, flats, got: cutOf(r, 'gs'), expected }))
  }
})

test('Ein Tag früher oder später ändert die Kürzung nur um den Teil eines Tages, bei jedem Schlüssel (#1423, #1442, #1451)', () => {
  const on = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
  const readings = ['A', 'B', 'C'].flatMap((id, k) => [['2024-12-31', 0], ['2025-12-31', 30 + 20 * k]].map(([date, value]) => ({ id: `${id}${date}`, meterId: `m${id}`, date, value }))) as SnapshotSource['readings']
  const meters = ['A', 'B', 'C'].map((id) => ({ id: `m${id}`, name: id, unitId: id, type: 'kaltwasser', unit: 'm³' })) as SnapshotSource['meters']
  const keys: [string, Partial<SnapshotCostItem>, Partial<SnapshotSource>][] = [
    ['Fläche', {}, {}], ['Einheiten', { key: 'units' }, {}], ['Personen', { key: 'persons' }, {}], ['direkt', { key: 'direct', directUnitId: 'A' }, {}],
    ['Anteile', { key: 'custom', customShares: { A: 20, B: 50, C: 30 } }, {}],
    ['Verbrauch', { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' }, { meters, readings }],
    ['Verbrauch, A nicht abgelesen', { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser' }, { meters, readings: readings.filter((r) => r.meterId !== 'mA') }],
  ]
  for (const [name, over, more] of keys) for (const back of [false, true]) {
    // Alle verbilligt, A verlässt die Abrechnung am Tag `d` (0: das ganze Jahr außerhalb, 365: nie) und kommt vielleicht nach 40 Tagen zurück.
    const at = (d: number): number => cutOf(tax(homes((['A', 'B', 'C'] as const).map((id) => ({ id, rent: 20000, localRent: 90000,
      ...(id === 'A' ? { unit: { usageChanges: [{ from: on(d), usage: 'ausgenommen' as const }, ...(back ? [{ from: on(d + 40), usage: 'vermietet' as const }] : [])] },
        tenancy: { directCharges: Array.from({ length: 12 }, (_, m) => ({ from: `2025-${String(m + 1).padStart(2, '0')}`, monthlyCents: 0 })) } } : {}) })),
    [item('gs', 2025, { category: 'Grundsteuer', amountCents: 120000, ...over })], more)), 'gs')
    const values = Array.from({ length: 366 }, (_, d) => at(d))
    // Mit Rückkehr erst ab Tag 1: An Tag 0 ist die Zeit nach der Rückkehr der erste abgerechnete Abschnitt, davor nur der Neujahrstag (#1452).
    // Ein Tag Kosten sind 3,29 €; dazu die Quote, die sich um höchstens einen Tag Umlagen ändert.
    values.forEach((v, d) => { if (d > (back ? 1 : 0)) assert.ok(Math.abs(v - (values[d - 1] ?? 0)) <= 700, `${name}${back ? ', zurück' : ''}: Tag ${d - 1} ${values[d - 1]}, Tag ${d} ${v}`) })
  }
})

test('Fehlt nur für die verbilligte Wohnung die Menge, wird nach Fläche und Tagen gekürzt; eine abgelesene 0 bleibt 0 (#1451)', () => {
  type Reading = SnapshotSource['readings'][number]
  const stands = (id: string, end: number): Reading[] => [['2024-12-31', 0], ['2025-12-31', end]].map(([date, value]) => ({ id: `${id}${date}`, meterId: id, date, value }) as Reading)
  const meter = (id: string, unitId: string | null) => ({ id, name: id, unitId, type: 'kaltwasser', unit: 'm³' })
  const house = (over: Partial<SnapshotCostItem>, meters: object[] = [], readings: Reading[] = [], a: Partial<Home> = {}): TaxReport => tax(homes(
    [{ id: 'A', rent: 20000, localRent: 70000, ...a }, { id: 'B', rent: 60000 }],
    [item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 100000, ...over })], { meters: meters as SnapshotSource['meters'], readings }))
  const [mA, mB, main] = [meter('mA', 'A'), meter('mB', 'B'), meter('H', null)]
  // 1.000 € × 1/2 × (1 − 200/700) = 357,14 €
  const unread = house({}, [mA, mB], stands('mB', 40))
  assert.equal(cutOf(unread, 'w'), 35714)
  assert.match(unread.cheapRent?.units[0]?.notes?.[0] ?? '', /fehlt eine Angabe.*nach Wohnfläche und Tagen/)
  // Mit Hauptzähler (100 m³) ist der Rest von 60 m³ der Verbrauch von A: 600 € × 5/7 = 428,57 €, nicht die Hälfte nach Fläche.
  assert.equal(cutOf(house({}, [main, mB], [...stands('H', 100), ...stands('mB', 40)]), 'w'), 42857)
  assert.equal(cutOf(house({ key: 'amounts', tenancyAmounts: {} }), 'w'), 35714)
  assert.equal(cutOf(house({ key: 'external', externalBasis: { measure: 'mea', total: 1000 } as SnapshotCostItem['externalBasis'] }, [], [], {}), 'w'), 35714)
  // Miteigentumsanteil nur bei B eingetragen: Die Abrechnung teilt im Verhältnis der eingetragenen Anteile, B trägt alles, für A fehlt die Angabe. Ein
  // kleiner Anteil fehlt nicht: 1.000 € × 0,1 / 400,1 = 0,25 €, davon 5/7 = 0,18 €.
  const mea = (a?: number): TaxReport => tax(homes([{ id: 'A', rent: 20000, localRent: 70000, unit: { mea: a } }, { id: 'B', rent: 60000, unit: { mea: 400 } }],
    [item('w', 2025, { category: 'Wasser/Abwasser', key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: 100000 }, amountCents: 100000 })]))
  assert.equal(cutOf(mea(), 'w'), 35714)
  assert.equal(cutOf(mea(0.1), 'w'), 18)
  // Einzelbeträge: Nur was übrig ist, geht nach Fläche. B 700 €, übrig 300 € × 5/7 = 214,29 €; B alles: nichts. Eine eingetragene 0 ist eine
  // Angabe; die offenen 600 € gehören dann beiden (#1509): 300 € × 5/7 = 214,29 €.
  assert.equal(cutOf(house({ key: 'amounts', tenancyAmounts: { B: 70000 } }), 'w'), 21429)
  assert.equal(cutOf(house({ key: 'amounts', tenancyAmounts: { B: 100000 } }), 'w'), 0)
  assert.equal(cutOf(house({ key: 'amounts', tenancyAmounts: { A: 0, B: 40000 } }), 'w'), 21429)
  assert.equal(cutOf(house({ key: 'amounts', tenancyAmounts: { A: 0, B: 100000 } }), 'w'), 0)
  // Abgelesen und kein Verbrauch, oder kein Anschluss: 0 € bleiben 0 €.
  assert.equal(cutOf(house({}, [mA, mB], [...stands('mA', 0), ...stands('mB', 40)]), 'w'), 0)
  assert.equal(cutOf(house({}, [mB], stands('mB', 40), { unit: { noConnection: ['kaltwasser'] } }), 'w'), 0)
})

test('Wohnung außerhalb mit eigenem Zähler: Es zählt ihr gemessener Verbrauch, nicht die Fläche (#1454)', () => {
  // Kaltwasser 1.200 €, A außerhalb mit 10 von 100 m³: 120 € × 5/7 = 85,71 €; nach Fläche waren es 600 € × 5/7 = 428,57 €.
  const meters = ['A', 'B'].map((id) => ({ id: `m${id}`, name: id, unitId: id, type: 'kaltwasser', unit: 'm³' })) as SnapshotSource['meters']
  const readings = [['A', 10], ['B', 90]].flatMap(([id, end]) => [['2024-12-31', 0], ['2025-12-31', end]].map(([date, value]) => ({ id: `${id}${date}`, meterId: `m${id}`, date, value }))) as SnapshotSource['readings']
  const house = (unit: Partial<SnapshotUnit>, from: string): TaxReport => tax(homes([{ id: 'A', rent: 20000, localRent: 70000, unit, tenancy: answered(from) }, { id: 'B', rent: 60000 }],
    [item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 120000 })], { meters, readings }))
  assert.equal(cutOf(house({ participates: false }, '2025-01'), 'w'), 8571)
  // Ab 01.07. außerhalb: 120 € × 181/365 laut Abrechnung und 120 € × 184/365 außerhalb, Quote (2.400 + 59,51) / 8.400 = 29,28 %: 84,86 €
  assert.equal(cutOf(house(leaves('2025-07-01'), '2025-07'), 'w'), Math.round(12000 * (1 - (240000 + 5951) / 840000)))
})

test('Vorauszahlungen zählen in der Zeit außerhalb von selbst, auch im Folgejahr; ein Eintrag dafür wird genannt (#1423)', () => {
  // Miete 200 €, Vorauszahlung 200 €, ortsüblich 1.000 €, ab 01.07.2025 außerhalb: 2026 sind es (2.400 + 2.400) / 12.000 = 40 %. Von 6.000 €
  // Grundsteuer entfällt die Hälfte auf A: 3.000 € × 60 % = 1.800 €.
  const charged = (year: number, over: Partial<SnapshotTenancy> = {}): TaxReport => tax(homes([
    { id: 'A', rent: 20000, localRent: 100000, unit: leaves('2025-07-01'), tenancy: { prepayments: [{ from: '2010-01', monthlyCents: 20000 }], ...over } }, { id: 'B', rent: 60000 }],
  [item('gs', year, { category: 'Grundsteuer', amountCents: 600000 })]), year)
  const of = (r: TaxReport) => { const t = tenancyOf(r, 'A'); return [t.quotePercent, t.verdict, t.unbilled, t.prepaidOutsideCents, t.directWithPrepaidCents, cutOf(r, 'gs')] }
  assert.deepEqual(of(charged(2026)), [40, 'split', undefined, undefined, undefined, 180000])
  // 2025: Umlagen 3.000 € × 181/365 = 1.487,67 € und sechs Vorauszahlungen, 1.200 €: (2.400 + 2.687,67) / 12.000 = 42,39 %.
  assert.deepEqual(of(charged(2025)), [42.39, 'split', undefined, 120000, undefined, 172808])
  // 200 € „direkt gezahlt“ ab Juli 2025: Das heißt zusätzlich an Dritte und zählt dazu. Die Karte nennt den Betrag, der doppelt sein kann.
  const extra = { directCharges: [{ from: '2025-07', monthlyCents: 20000 }] }
  assert.deepEqual(of(charged(2025, extra)).slice(0, 5), [52.39, 'forecast', undefined, 120000, 120000])
  assert.deepEqual(of(charged(2026, extra)).slice(0, 5), [60, 'forecast', undefined, undefined, 240000])
  // Ein Betrag, der schon vorher galt, meint andere Kosten.
  const older = { directCharges: [{ from: '2025-01', monthlyCents: 5000 }] }
  assert.equal(tenancyOf(charged(2026, older), 'A').directWithPrepaidCents, undefined)
  // Die ganze Vermietung außerhalb: Dort zählte die Vorauszahlung schon immer, wer etwas eingetragen hat, meinte es dazu.
  assert.equal(tenancyOf(charged(2026, { start: '2025-07-01', ...extra }), 'A').directWithPrepaidCents, undefined)
})

test('Beginnt die Zeit außerhalb im Vorjahr, gilt ein Betrag aus ihrem früheren Teil; einer nach ihr beantwortet nichts (#1423)', () => {
  // Außerhalb vom 01.10.2024 bis 30.06.2025, danach wieder in der Abrechnung. Miete 250 €, ortsüblich 700 €.
  const back: Partial<SnapshotUnit> = { usageChanges: [{ from: '2024-10-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }] }
  const of = (from?: string) => tenancyOf(tax(homes([{ id: 'A', rent: 25000, localRent: 70000, unit: back, tenancy: from ? answered(from) : {} }, { id: 'B', rent: 60000 }], [property])), 'A')
  // Bis Juni kann ein Betrag gelten; ab Juli zählt wieder die Abrechnung, deshalb nennt `until` den Juli.
  assert.deepEqual([of().verdict, of().unbilled], ['lowerBound', [{ from: '2025-01-01', to: '2025-06-30', until: '2025-07' }]])
  for (const from of ['2024-10', '2024-12', '2025-01', '2025-06']) assert.equal(of(from).unbilled, undefined, from)
  // Vor der Zeit außerhalb gilt ein Betrag anderen Kosten, nach ihr der Zeit danach.
  for (const from of ['2024-09', '2025-07', '2025-12']) assert.equal(of(from).verdict, 'lowerBound', from)
})

test('Drin, draußen, wieder drin und drin, eigen, drin: Auch die Zeit nach dem abgerechneten Abschnitt ist genannt (#1452)', () => {
  const of = (usage: 'ausgenommen' | 'eigen', over: Partial<SnapshotTenancy> = {}) => tax(homes([
    { id: 'A', rent: 20000, localRent: 70000, unit: { usageChanges: [{ from: '2025-04-01', usage }, { from: '2025-07-01', usage: 'vermietet' }] }, tenancy: over }, { id: 'B', rent: 60000 }], [property]))
  // Selbst genutzt von April bis Juni: Diese Zeit ist privat, offen ist nur die danach.
  assert.deepEqual(tenancyOf(of('eigen'), 'A').unbilled, [{ from: '2025-07-01', to: '2025-12-31' }])
  assert.deepEqual(tenancyOf(of('ausgenommen'), 'A').unbilled, [{ from: '2025-04-01', to: '2025-12-31' }])
  // Mit Antwort: 274 vermietete Tage. Umlagen 600 € × 90/365 = 147,95 €; privat 600 € × 91/365; gekürzt 600 € × 274/365 × (1 − Quote).
  const r = of('eigen', answered('2025-07'))
  const t = tenancyOf(r, 'A')
  assert.deepEqual([t.days, t.verdict], [274, 'split'])
  assert.equal(itemOf(r, 'gs').privateCents, Math.round(60000 * 91 / 365))
  assert.ok(Math.abs(cutOf(r, 'gs') - 60000 * (274 / 365) * (1 - t.entgeltCents / t.comparisonCents)) <= 2, `${cutOf(r, 'gs')}`)
})

test('Durchgehender Vertrag und Mieterwechsel am Tag des Wechsels: dieselbe Kürzung, nach Fläche und Tagen (#1442)', () => {
  // 1.200 €, A und B je 50 m², A 200 von 700 €. Umlagen 600 € × Tage/365, 600 € × (1 − Quote): ab 01.02. 424,93 €, ab 01.04. 418,00 €, ab
  // 01.07. 407,32 €, ab 01.10. 396,52 €.
  for (const [from, cents] of [['2025-02-01', 42493], ['2025-04-01', 41800], ['2025-07-01', 40732], ['2025-10-01', 39652]] as const) {
    const flats = [{ ...rented('A', 50, [local(70000)]), ...leaves(from) }, rented('B', 50)]
    const lastDay = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10)
    const through = tax(source({ units: flats, tenancies: [tenancy('A', 'A', 20000, answered(from.slice(0, 7))), tenancy('B', 'B', 60000)], costItems: [property] }))
    assert.ok(Math.abs(cutOf(through, 'gs') - cents) <= 1, `${from}: ${cutOf(through, 'gs')}`)
    // Zwei Mietverhältnisse nacheinander haben jedes seine eigene Quote; zusammen bleibt es bei höchstens wenigen Cent.
    const split = tax(source({ units: flats, tenancies: [tenancy('A', 'A', 20000, { end: lastDay }), tenancy('A2', 'A', 20000, { start: from, ...answered(from.slice(0, 7)) }), tenancy('B', 'B', 60000)], costItems: [property] }))
    assert.ok(Math.abs(cutOf(split, 'gs') - cents) <= 25, `${from}: ${cutOf(split, 'gs')} geteilt`)
  }
})

test('Nicht vereinbarte Kostenart oder selbst erledigte Arbeit: Zur Wohnung gehören die Kosten trotzdem, gekürzt nach Fläche (#1458)', () => {
  // Gartenpflege 1.200 €, A 200 von 1.000 €. Vereinbart: Umlage 600 €, Quote 25 %: 450 € nicht abziehbar. Für A nicht vereinbart: Die
  // Abrechnung führt ihren Anteil beim Vermieter; Quote 2.400 / 12.000 = 20 %, nicht abziehbar 600 € × 80 % = 480 €. Bisher waren es 0 €.
  const of = (over: Partial<SnapshotCostItem>, unit: Partial<SnapshotUnit> = {}, more: Partial<SnapshotTenancy> = {}) =>
    tax(homes([{ id: 'A', rent: 20000, localRent: 100000, unit, tenancy: more }, { id: 'B', rent: 80000 }], [item('gp', 2025, { category: 'Gartenpflege', amountCents: 120000, ...over })]))
  assert.equal(cutOf(of({}), 'gp'), 45000)
  assert.equal(cutOf(of({ notAgreedTenancyIds: ['A'] }), 'gp'), 48000)
  assert.equal(cutOf(of({ notAgreedTenancyIds: ['A', 'B'] }), 'gp'), 48000)
  assert.equal(cutOf(of({ notAgreedTenancyIds: ['B'] }), 'gp'), 45000)
  // Ab 01.07. außerhalb und nie vereinbart: ebenso das ganze Jahr nach Fläche.
  assert.equal(cutOf(of({ notAgreedTenancyIds: ['A'] }, leaves('2025-07-01'), answered('2025-07')), 'gp'), 48000)
  // Erledigt der Mieter die Arbeit selbst, das ganze Jahr: dasselbe. Nur ab 01.07. (184 Tage): Seine Umlage ist 600 € × 181/365 = 297,53 €,
  // Quote 2.697,53 / 12.000 = 22,48 %; gekürzt wird der ungeminderte Anteil: 600 € × (1 − Quote) = 465,12 €.
  const works = (from: string): Partial<SnapshotTenancy> => ({ caretakerTasks: [{ task: 'Gartenpflege', from }] })
  assert.equal(cutOf(of({ doneByCaretaker: true }, {}, works('2010-01')), 'gp'), 48000)
  assert.ok(Math.abs(cutOf(of({ doneByCaretaker: true }, {}, works('2025-07')), 'gp') - 46512) <= 1)
  // Ab 01.07. außerhalb (#1476): Was der Mieter erst dann selbst erledigt, mindert seine Umlage nicht, 297,53 € wie ohne Tätigkeit, und gekürzt
  // werden 600 € × (1 − 2.697,53 / 12.000) = 465,12 €. Erledigt er die abgerechnete Zeit ganz selbst, ist seine Umlage 0: 480 € wie oben.
  const away = leaves('2025-07-01')
  const until = (from: string, last: string): Partial<SnapshotTenancy> => ({ caretakerTasks: [{ task: 'Gartenpflege', from, until: last }], ...answered('2025-07') })
  assert.equal(cutOf(of({}, away, answered('2025-07')), 'gp'), 46512)
  assert.equal(cutOf(of({ doneByCaretaker: true }, away, { ...works('2025-07'), ...answered('2025-07') }), 'gp'), 46512)
  assert.equal(cutOf(of({ doneByCaretaker: true }, away, until('2025-01', '2025-06')), 'gp'), 48000)
})

test('Hinweise zur Kürzung: je Grund ein Satz mit allen Positionen, Zählerstände nur beim Verbrauch, nichts doppelt (#1441, #1442)', () => {
  const garden = (id: string, description: string): SnapshotCostItem => item(id, 2025, { category: 'Gartenpflege', amountCents: 120000, description })
  const r = tax(homes([{ id: 'A', rent: 20000, localRent: 70000, unit: leaves('2025-07-01'), tenancy: answered('2025-07') }, { id: 'B', rent: 60000 }],
    [garden('g1', 'Hecke'), garden('g2', 'Rasen'), garden('g3', 'Rasen'), item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 50000, description: 'Wasser' }),
      item('m', 2025, { category: 'Müllabfuhr', key: 'custom', customShares: {}, amountCents: 50000, description: 'Müll' })]))
  const notes = r.cheapRent?.units[0]?.notes ?? []
  assert.equal(new Set(notes).size, notes.length)
  assert.equal(notes.filter((x) => x.startsWith('„Hecke“, „Rasen“: Für A stehen')).length, 1)
  assert.match(notes.find((x) => x.includes('„Wasser“')) ?? '', /etwa weil Zählerstände fehlen/)
  assert.doesNotMatch(notes.find((x) => x.includes('„Müll“')) ?? '', /Zählerstände/)
  // Im Rechenweg derselbe Satz, nur mit der eigenen Position.
  assert.ok(itemOf(r, 'g2').steps.some((x) => x.value.startsWith('„Rasen“: Für A stehen')))
})

test('Vereinbarte Anteile: Für eine Wohnung außerhalb zählt ihr vereinbarter Anteil, nicht die Fläche (#1442)', () => {
  // Grundsteuer 1.200 €, vereinbart je 50 %, A 50 m², X 100 m². Die Abrechnung legt den Anteil einer Wohnung außerhalb nicht um: A trägt 600 €.
  const of = (a: Partial<Home>, x: Partial<Home>, over: Partial<SnapshotCostItem> = {}): number => {
    const r = tax(homes([{ id: 'A', rent: 60000, ...a }, { id: 'X', rent: 60000, ...x, unit: { areaM2: 100, ...x.unit } }], [item('gs', 2025, { category: 'Grundsteuer', amountCents: 120000, key: 'custom', customShares: { A: 50, X: 50 }, ...over })]))
    assert.doesNotMatch(JSON.stringify([itemOf(r, 'gs').steps, r.cheapRent?.units.map((u) => u.notes)]), /Wohnfläche und Tagen/)
    return cutOf(r, 'gs')
  }
  const cheap = { rent: 20000, localRent: 70000 }
  const outside = { unit: { participates: false } }
  // A verbilligt, X das ganze Jahr außerhalb: Quote (200 + 50) / 700, 600 € × 450/700 = 385,71 € (nach Fläche wären es nur 400 € × 450/700).
  assert.equal(of(cheap, outside), 38571)
  // Dasselbe, wenn für X keine Fläche eingetragen ist.
  assert.equal(of(cheap, { unit: { participates: false, areaM2: 0 } }), 38571)
  // X verbilligt und außerhalb: 600 € × 5/7 = 428,57 €, nicht zwei Drittel der Fläche. Ab 01.07.: Umlagen 600 € × 181/365 = 297,53 €, Quote
  // 2.697,53 / 8.400, 600 € × 67,89 % = 407,32 €.
  assert.equal(of({}, { ...cheap, ...outside, tenancy: answered('2025-01') }), 42857)
  assert.equal(of({}, { ...cheap, unit: leaves('2025-07-01'), tenancy: answered('2025-07') }), 40732)
  // Mit A nicht vereinbart: Zur Wohnung gehört ihr vereinbarter Anteil, 600 € × 5/7 (#1458).
  assert.equal(of(cheap, {}, { category: 'Gartenpflege', notAgreedTenancyIds: ['A'] }), 42857)
})

test('Kürzung außerhalb der Abrechnung: Teilnehmer aus einem früheren Schlüssel gehen vereinbarte Anteile nichts an (#1440)', () => {
  // A ist das ganze Jahr außerhalb. Anteile 50 : 50 mit gespeicherter Teilnehmerliste nur B: Für A zählt trotzdem ihr Anteil von 50 %, 600 € × 5/7.
  const of = (over: Partial<SnapshotCostItem>) => cutOf(tax(homes([{ id: 'A', rent: 20000, localRent: 70000, unit: { participates: false }, tenancy: answered('2025-01') }, { id: 'B', rent: 60000 }],
    [item('gs', 2025, { category: 'Grundsteuer', amountCents: 120000, key: 'custom', customShares: { A: 50, B: 50 }, ...over })])), 'gs')
  assert.equal(of({}), 42857)
  assert.equal(of({ participantUnitIds: ['B'] }), 42857)
  assert.equal(of({ key: 'area', participantUnitIds: ['B'] }), 0)
})

test('Position ohne Menge, Grenzen der Regel: Teil nicht verteilt, Einzelbeträge vor dem Kauf, Betrag von einem Cent (#1441)', () => {
  type Meters = SnapshotSource['meters']
  const meter = (id: string, unitId: string | null) => ({ id, name: id, unitId, type: 'kaltwasser', unit: 'm³' })
  const stands = (...list: [string, number][]) => list.flatMap(([id, end]) => [['2024-12-31', 0], ['2025-12-31', end]].map(([date, value]) => ({ id: `${id}${date}`, meterId: id, date, value }))) as SnapshotSource['readings']
  // Wasser 1.000 €, Hauptzähler 100 m³, A und B je 40 m³, der Rest von 20 m³ nach Personen, aber niemand hat eine Personenzahl: Die Abrechnung
  // lässt 200 € beim Vermieter, A trägt 400 €. Für die Steuer gehen sie nach Fläche an A und B (#1502): 500 €. Quote (2.400 + 400) / 8.400 = 1/3: 333,33 €.
  const nobody = { persons: 0, personHistory: [] }
  const rest = tax(homes([{ id: 'A', rent: 20000, localRent: 70000, tenancy: nobody }, { id: 'B', rent: 60000, tenancy: nobody }],
    [item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 100000, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'persons', unitIds: null, subMeters: [] } })],
    { meters: [meter('mA', 'A'), meter('mB', 'B'), meter('H', null)] as Meters, readings: stands(['mA', 40], ['mB', 40], ['H', 100]) }))
  assert.equal(cutOf(rest, 'w'), 33333)
  // Kauf am 01.07.; den Einzelbetrag trägt ein Mieter, der im März ausgezogen ist, für A steht 0 €. Das ist eine Angabe: keine Kürzung.
  const gone = homes([{ id: 'A', rent: 20000, localRent: 70000 }, { id: 'B', rent: 60000, tenancy: { end: '2025-03-31' } }], [item('w', 2025, { category: 'Wasser/Abwasser', key: 'amounts', tenancyAmounts: { A: 0, B: 100000 }, amountCents: 100000 })])
  const bought = taxReport({ ...snapshotOf(gone, 2025), ownership: { from: '2025-07-01' } })
  assert.deepEqual([cutOf(bought, 'w'), bought.cheapRent?.units[0]?.notes], [0, undefined])
  // Ein Cent, nicht abgelesen: Die Kürzung ist 0 €, also gibt es nichts zu sagen.
  const cent = tax(homes([{ id: 'A', rent: 20000, localRent: 70000 }, { id: 'B', rent: 60000 }], [item('w', 2025, { category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', amountCents: 1 })]))
  assert.deepEqual([cutOf(cent, 'w'), cent.cheapRent?.units[0]?.notes], [0, undefined])
})

test('Höchstens denkbare Umlagen: Was die Miete von der ortsüblichen Warmmiete schon deckt, fehlt nicht (#1423)', () => {
  // A 200 € kalt, ortsüblich 1.000 €, ab 01.09. außerhalb, keine Umlagen: 2.400 von 12.000 € = 20 %. Vier Monate fehlen, höchstens je 800 €, also
  // höchstens (2.400 + 3.200) / 12.000 = 46,67 %: Die Grenze von 50 % ist nicht zu erreichen, gekürzt wird. Mit vollen 1.000 € wären es 53,33 %.
  // Nicht umlagefähig 1.000 €, halbes Haus: 500 € × 80 % = 400 €.
  const house = (from: string) => tax(homes([{ id: 'A', rent: 20000, localRent: 100000, unit: leaves(from) }, { id: 'B', rent: 90000 }], [item('v', 2025, {})]))
  assert.deepEqual([tenancyOf(house('2025-09-01'), 'A').verdict, cutOf(house('2025-09-01'), 'v')], ['split', 40000])
  // Ab 01.08. fehlen fünf Monate: höchstens (2.400 + 4.000) / 12.000 = 53,33 %, also keine Kürzung.
  assert.deepEqual([tenancyOf(house('2025-08-01'), 'A').verdict, cutOf(house('2025-08-01'), 'v')], ['lowerBound', 0])
})

test('Kauf am 01.07., B danach selbst genutzt, C außerhalb: Der Anteil von A ist höchstens sein Drittel der Besitzzeit (#1442)', () => {
  const r = taxReport({ ...snapshotOf(homes([{ id: 'A', rent: 20000, localRent: 70000 }, { id: 'B', rent: 60000, tenancy: { end: '2025-06-30' }, unit: { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }], selfPersons: 1 } },
    { id: 'C', rent: 60000, unit: { participates: false } }], [property]), 2025), ownership: { from: '2025-07-01' } })
  // Grundsteuer 1.200 €, drei gleich große Wohnungen: In der Besitzzeit entfallen auf A 400 €. Quote (200 + 50) / 700 = 35,71 %: 257,14 €. Der private
  // Teil von B zählt noch über das ganze Jahr (#1434); dem Anteil von A darf das nichts dazugeben (sonst 600 €, 385,71 €).
  assert.equal(cutOf(r, 'gs'), 25714)
})
