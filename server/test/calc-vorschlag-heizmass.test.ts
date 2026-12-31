// Der Vorschlag nach § 560 Abs. 4 BGB und das Maß der Heizkosten (#1464, #1465, #1466): Eine Heizzeile wird mit dem Kehrwert des Maßes
// auf ein Jahr gerechnet, nach dem sie geteilt ist (Gradtage oder Tage), jedes Jahr der Heizung zählt einmal, und ohne Grundlage
// für die Heizung gibt es keinen Vorschlag. Beispiel überall: eine Wohnung, 1.460 € Heizung und 365 € Grundsteuer im Jahr, also
// 1.825 € / 12 = 152,08 → 152 € im Monat, egal, wann der Mieter eingezogen ist.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frozenWithoutHeating } from '../src/prepaymentSteps.ts'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { heatingSnapshotFor, snapshotFor, type SnapshotReading } from '../src/snapshot.ts'
import { piecesOf, strandsOf } from '../src/kernel/strands.ts'
import { CALENDAR_RULES, calendarPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { lettersOf } from '../../shared/letter.ts'
import { selfMeters, selfReading, selfReadings, selfSnapshot, selfTenancy, selfUnit } from '../testing/selfHeating.ts'
import * as half from '../testing/halfSplitSnapshot.ts'
import { eachDay } from '../testing/dayByDay.ts'

type Source = Parameters<typeof snapshotFor>[0]
// Die Gradtagstabelle, von Hand: Promille je Monat, Juni bis August zusammen 40 auf 92 Tage.
const MONTH = [170, 150, 130, 80, 40, 0, 0, 0, 30, 80, 120, 160]
const degreesOn = (day: string): number => {
  const [y, m] = [Number(day.slice(0, 4)), Number(day.slice(5, 7))]
  return m >= 6 && m <= 8 ? 40 / 92 : (MONTH[m - 1] ?? 0) / new Date(Date.UTC(y, m, 0)).getUTCDate()
}
const permille = (from: string, to: string): number => (from > to ? 0 : eachDay(from, to).reduce((a, d) => a + degreesOn(d), 0))

const plant = (over: Record<string, unknown> = {}) => ({
  id: 'hp1', propertyId: 'objekt-1', name: '', method: 'manual', source: 'building', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown',
  newDevicesInstall: null, units: null, periodStartMonth: null, periodChanges: [], separateSpans: [], separateSettlement: false, changeSplit: 'degreeDays', hotWater: 'none', ...over,
})
const tenant = (start: string, over: Record<string, unknown> = {}) => ({
  id: 'N', unitId: 'u1', tenantName: 'N', persons: 1, personHistory: [{ from: start, persons: 1 }], start, end: null,
  prepayments: [{ from: start.slice(0, 7), monthlyCents: 15000 }], prepaymentOverrides: {}, baseRents: [], ...over,
})
const position = (id: string, key: string, amountCents: number, over: Record<string, unknown> = {}) =>
  ({ id, propertyId: 'objekt-1', period: periodKey(key), category: 'Grundsteuer', description: id, amountCents, key: 'area', ...over })
const heating = (id: string, key: string, amountCents: number, over: Record<string, unknown> = {}) =>
  position(id, key, amountCents, { category: HEATING_CATEGORY, heatingPlantId: 'hp1', heatingPart: 'fuel', heatingTarget: 'heating', ...(key === '2025-01' ? {} : { taxYear: 2025 }), ...over })
const settle = (over: Record<string, unknown>): ComputedSettlement => computeSettlement(snapshotFor({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [plant()], landlordVatStatus: [{ from: '2015-01-01', status: 'regular' }], ...over,
} as unknown as Source, 'objekt-1', periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail()))
const statement = (s: ComputedSettlement) => s.statements.find((x) => x.tenancyId === 'N') ?? assert.fail('N fehlt')
const reason = (s: ComputedSettlement): string => s.notices.find((n) => n.code === 'prepayment.no-suggestion')?.text ?? ''
const TAX = position('grundsteuer', '2025-01', 36500)
const startOf = (month: number): string => (month === 1 ? '2025-01' : `2024-${String(month).padStart(2, '0')}`)
const ownPeriod = (month: number, moveIn: string, over: Record<string, unknown> = {}) =>
  settle({ heatingPlants: [plant(month === 1 ? {} : { periodStartMonth: month })], tenancies: [tenant(moveIn)], costItems: [heating('gas', startOf(month), 146000, over), TAX] })

test('#1464: Nach Gradtagen geteilte Heizkosten werden nach Gradtagen aufs Jahr gerechnet, mit und ohne eigene Heizperiode', () => {
  // Heizperiode ab Monat, Einzug, Anteil an der Heizung in Cent (1.460 € × Promille der Kostentage), Vorschlag vorher.
  for (const [month, moveIn, share, before] of [
    [1, '2025-12-01', 23360, 260], [1, '2025-06-01', 62780, 120], // ohne eigene Heizperiode: 160 ‰, 430 ‰
    [3, '2025-02-01', 21900, 268], [3, '2025-01-01', 46720, 271], // März bis Februar: 150 ‰, 320 ‰
    [5, '2025-01-01', 77380, 227], // Mai bis April: 530 ‰
    [7, '2025-06-01', 1904, 50], // Juli bis Juni: Juni 40 × 30/92 = 13,04 ‰
  ] as const) {
    const s = ownPeriod(month, moveIn)
    const n = statement(s)
    assert.deepEqual([n.rows.find((r) => r.costItemId === 'gas')?.shareCents, n.suggestedMonthlyCents], [share, 15200], `ab ${month}, Einzug ${moveIn}, vorher ${before} €`)
    assert.equal(n.suggestionScaling, 'mixed')
    // Womit gerechnet ist, friert ein.
    assert.ok(s.legalBasis.values.some((v) => v.id === 'hkv.degree-days'))
  }
  // Nach Tagen geteilt: nach Tagen hochgerechnet, wie bisher. Kombiniert mit Warmwasser geht nach Tagen, auch bei Gradtagen an der Anlage.
  assert.equal(statement(ownPeriod(1, '2025-12-01', { heatingTarget: 'both' })).suggestedMonthlyCents, 15200)
  assert.equal(statement(ownPeriod(1, '2025-12-01', { heatingTarget: 'both' })).suggestionScaling, 'days')
})

test('#1464: Aus wenigen Sommertagen gibt es keinen Vorschlag, und der Hinweis sagt warum', () => {
  // Heizperiode bis 30.06., Einzug 15.06.: 16 Tage mit 40/92 ‰ sind 7 ‰.
  const s = ownPeriod(7, '2025-06-15')
  assert.deepEqual([statement(s).suggestedMonthlyCents, statement(s).suggestionScaling], [0, undefined])
  assert.match(reason(s), /^Für N schlägt Mietfuchs in der Abrechnung 2025 keine neue Vorauszahlung vor: .* nur 7 von 1\.000 Teilen der Heizkosten eines Jahres\./)
  // Beträge des Messdienstes enthalten Verbrauch: Aus dem Mai und Juni (53 ‰) folgt kein Jahr, aus März bis Juni (263 ‰) schon.
  const service = (moveIn: string) => ownPeriod(7, moveIn, { key: 'amounts', tenancyAmounts: { N: Math.round(146 * permille(moveIn, '2025-06-30')) } })
  assert.equal(statement(service('2025-05-01')).suggestedMonthlyCents, 0)
  assert.match(reason(service('2025-05-01')), /nur 53 von 1\.000 Teilen/)
  assert.equal(statement(service('2025-03-01')).suggestedMonthlyCents, 15200)
  // Warmwasser des Messdienstes fällt nach Tagen an.
  const water = ownPeriod(1, '2025-12-01', { key: 'amounts', heatingTarget: 'water', heatingPart: undefined, tenancyAmounts: { N: 400 * 31 } })
  assert.equal(statement(water).suggestedMonthlyCents, 15200)
})

test('#1464: Eigene Heizkostenabrechnung: Grundkosten nach der Teilung, abgelesene Wärme nach Gradtagen, Warmwasser nach Tagen', () => {
  // Beispiel A mit Einzug von C2 zu verschiedenen Tagen und Ablesung am Tag davor; Wärme fällt genau nach Gradtagen an, Warmwasser
  // gleichmäßig. Der Vorschlag ist dann der eines Mieters, der das ganze Jahr da war.
  const run = (moveIn: string | null, changeSplit: 'degreeDays' | 'time') => {
    const before = moveIn === null ? null : new Date(Date.parse(moveIn) - 86_400_000).toISOString().slice(0, 10)
    const readings = [...selfReadings().filter((r) => !((r.meterId === 'wz-c' || r.meterId === 'xw-c') && r.date === '2025-09-30')),
      ...(before === null ? [] : [selfReading('wz-c', before, 500 + 12 * permille('2025-01-01', before)), selfReading('xw-c', before, 5 + (50 * eachDay('2025-01-01', before).length) / 365)])]
    const c = moveIn === null ? [selfTenancy('C2', 'c', '2020-01-01', null)] : [selfTenancy('C1', 'c', '2020-01-01', before), selfTenancy('C2', 'c', moveIn, null)]
    const s = computeSettlement(selfSnapshot({ plant: { changeSplit }, readings, tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), ...c] }))
    return s.statements.find((x) => x.tenancyId === 'C2') ?? assert.fail()
  }
  for (const changeSplit of ['degreeDays', 'time'] as const) {
    const want = run(null, changeSplit)
    assert.ok(want.suggestedMonthlyCents > 10000)
    assert.equal(run(null, changeSplit).suggestionScaling, 'none')
    for (const moveIn of ['2025-03-01', '2025-05-15', '2025-07-01', '2025-10-01', '2025-11-20', '2025-12-01']) {
      assert.equal(run(moveIn, changeSplit).suggestedMonthlyCents, want.suggestedMonthlyCents, `${changeSplit}, Einzug ${moveIn}`)
    }
    // Ab dem 20.12. sind es 62 ‰: kein Vorschlag.
    assert.equal(run('2025-12-20', changeSplit).suggestedMonthlyCents, 0)
  }
})

test('#1464: Eigene Heizkostenabrechnung mit Eigennutzung ab 01.07.: Es zählen nur die vermieteten Tage', () => {
  // Heizung 4.000 €, ganz nach Fläche verteilt, Wohnung c (60 von 200 m²) ab 01.03. vermietet, ab 01.07. selbst genutzt. Der Mieter
  // trägt März bis Juni: 130 + 80 + 40 + 40 × 30/92 = 263,04 ‰ von 1.200 € = 315,65 €. Aufs Jahr sind es wieder 1.200 €, also 100 €.
  const s = computeSettlement(selfSnapshot({
    plant: { hotWater: 'none' }, row: { waterConsumptionPct: null, dhwMethod: null }, deliveries: [], meters: [], readings: [],
    units: [selfUnit('a', 60), selfUnit('b', 80), selfUnit('c', 60, { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C2', 'c', '2025-03-01', null)],
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'metering', heatingTarget: 'heating' }],
  }))
  const c = s.statements.find((x) => x.tenancyId === 'C2') ?? assert.fail()
  assert.deepEqual([c.totalShareCents, c.suggestedMonthlyCents], [31565, 10000])
})

test('#1465: Enden zwei Heizperioden im selben Jahr, zählt die Heizung im Vorschlag einmal', () => {
  // Mai 2024 bis April 2025 1.460 €, Rumpf Mai bis Dezember 2025 680 € (470 ‰, aufs Jahr 1.446,81 €), 365 € Grundsteuer.
  // Vorher 1.460 + 1.446,81 + 365 = 3.271,81 / 12 → 273 €.
  const run = (moveIn: string, extra: unknown[] = []) => settle({
    heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'] })], tenancies: [tenant(moveIn, { heatingPrepayments: [{ from: '2020-01', monthlyCents: 5000 }] })],
    costItems: [heating('g1', '2024-05', 146000, { serviceFrom: '2024-05-01', serviceTo: '2025-04-30' }), heating('g2', '2025-05', 68000, { serviceFrom: '2025-05-01', serviceTo: '2025-12-31' }), TAX, ...extra],
  })
  // Von Anfang an da: die volle Heizperiode, (1.460 + 365) / 12 = 152,08 €; davon Heizung 121,67 → 122 €.
  const old = statement(run('2020-01-01'))
  assert.deepEqual([old.totalShareCents, old.suggestedMonthlyCents, old.suggestedHeatingMonthlyCents, old.suggestionScaling], [250500, 15200, 12200, 'mixed'])
  // Einzug 01.03.2025: 210 ‰ der ersten, 470 ‰ der zweiten: diese zählt, (1.446,81 + 365) / 12 = 150,98 €.
  assert.equal(statement(run('2025-03-01')).suggestedMonthlyCents, 15100)
  // Einzug 01.11.2024: 181 Tage und 810 ‰ der ersten, 245 Tage und 470 ‰ der zweiten: die erste zählt.
  assert.equal(statement(run('2024-11-01')).suggestedMonthlyCents, 15200)
  assert.equal(statement(run('2025-09-01')).suggestedMonthlyCents, 15100)
  // Eine Wartung nur in der vollen Heizperiode zählt ganz mit: (1.460 + 120 + 365) / 12 = 162,08 €.
  assert.equal(statement(run('2020-01-01', [heating('wartung', '2024-05', 12000, { heatingPart: 'operating' })])).suggestedMonthlyCents, 16200)
})

test('#1466: Einzug nach dem Ende der Heizperiode: kein Vorschlag ohne die Heizung, und der Hinweis sagt warum', () => {
  // Heizperiode Juli bis Juni, Einzug 01.08.2025: Die Abrechnung 2025 enthält für ihn nur die Grundsteuer; vorher 30 €.
  const s = ownPeriod(7, '2025-08-01')
  assert.deepEqual([statement(s).rows.map((r) => r.costItemId), statement(s).suggestedMonthlyCents, statement(s).suggestionScaling], [['grundsteuer'], 0, undefined])
  assert.match(reason(s), /Heizperiode 2024\/2025, und in dieser Zeit trug der Mieter noch keine Kosten\. Ein Vorschlag ohne die Heizung wäre zu niedrig\./)
  // Zahlt er die Heizung nicht über die Abrechnung, oder rechnet die Heizung getrennt ab, bleibt es beim Vorschlag für den Rest.
  const own = (tenancy: Record<string, unknown>, over: Record<string, unknown> = {}) => statement(settle({
    heatingPlants: [plant({ periodStartMonth: 7, ...over })], tenancies: [tenant('2025-08-01', tenancy)], costItems: [heating('gas', '2024-07', 146000), TAX],
  })).suggestedMonthlyCents
  assert.equal(own({ heatingModel: 'flatRate' }), 3000)
  assert.equal(own({}, { separateSettlement: true, separateSpans: [{ from: '2025-07', until: null }] }), 3000)
  assert.equal(own({}, { separateSettlement: true, separateSpans: [{ from: '2024-07', until: null }] }), 3000)
  assert.equal(own({}, { units: ['u2'] }), 3000)
})

test('Hochgerechnet wird ohne die CO₂-Erstattung und ohne eine Heizung, die danach getrennt abgerechnet wird', () => {
  // Einzug 01.12.2025. Der Mieter heizt selbst: 600 € Grundsteuer im Jahr sind 50 €, mit und ohne 100 € verrechnete Erstattung.
  const refund = { id: 'e1', tenancyId: 'N', supplierBilledAt: '2024-12-01', claimedAt: '2025-06-01', amountCents: 10000, settlePeriod: periodKey('2025-01'), paidOutOn: null, billedFrom: '2024-01-01', billedTo: '2024-12-31', emissionsKg: 1000, co2CostCents: 20000, areaM2: 60,
    ownAppliances: true, commercialUse: false, commercialMetered: false, nonResidential: false, restriction: 'none', halfSplitFrom: null, gridFeeCents: null, bioCostCents: null }
  const source = {
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant('2025-12-01', { heatingModel: 'selfSupply' })], costItems: [position('grundsteuer', '2025-01', 60000)], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [],
  }
  const base = snapshotFor(source as unknown as Source, 'objekt-1', periodOfKey(CALENDAR_RULES, periodKey('2025-01')) ?? assert.fail())
  const withRefund = statement(computeSettlement({ ...base, co2Refunds: [refund], settlementsSent: [] } as unknown as typeof base))
  assert.ok(withRefund.rows.some((r) => r.kind === 'co2Refund' && r.shareCents === -10000))
  assert.deepEqual([withRefund.suggestedMonthlyCents, statement(computeSettlement(base)).suggestedMonthlyCents], [5000, 5000])
  // Dazu Warmwasser aus einer Heizperiode Juli bis Juni, also zwei Maße nebeneinander: Einzug 01.02.2025, 600 € + 730 € = 1.330 € / 12 = 110,83 €.
  const water = snapshotFor({ ...source, tenancies: [tenant('2025-02-01', { heatingModel: 'selfSupply' })], heatingPlants: [plant({ periodStartMonth: 7 })],
    costItems: [position('grundsteuer', '2025-01', 60000), position('wasser', '2024-07', 73000, { category: HEATING_CATEGORY, heatingPlantId: 'hp1', heatingTarget: 'water', taxYear: 2025 })] } as unknown as Source, 'objekt-1', base.period)
  const mixed = statement(computeSettlement({ ...water, co2Refunds: [refund], settlementsSent: [] } as unknown as typeof base))
  assert.deepEqual([mixed.rows.map((r) => r.shareCents), mixed.suggestedMonthlyCents], [[54904, 30000, -10000], 11100])
  // Die Heizperiode ab Juli 2025 wird getrennt abgerechnet, die bis Juni steht noch hier: Der Vorschlag gilt den übrigen Kosten,
  // 365 € / 12 = 30,42 → 30 €. Einzug 01.02.2025.
  const later = settle({ heatingPlants: [plant({ periodStartMonth: 7, separateSettlement: true, separateSpans: [{ from: '2025-07', until: null }] })], tenancies: [tenant('2025-02-01')], costItems: [heating('gas', '2024-07', 146000), TAX] })
  assert.equal(statement(later).rows.length, 2)
  assert.deepEqual([statement(later).suggestedMonthlyCents, statement(later).suggestionScaling], [3000, 'days'])
})

test('#1477: Übertrag aus dem Brennstoffvorrat zählt im Vorschlag zur Heizung, auch aus einer eigenen Heizperiode', () => {
  // Heizöl, Juli 2024 bis Juni 2025: Rechnung 1.460 €, Anfangsbestand 1.000 l zu 950 €, Endbestand 400 l zu 380 €: 2.030 € Heizung.
  const oil = (over: Record<string, unknown>, tenancy: Record<string, unknown> = {}, month: number | null = 7, moveIn = '2020-01-01') => statement(settle({
    heatingPlants: [plant({ energy: 'oil', periodStartMonth: month, ...over })], tenancies: [tenant(moveIn, tenancy)],
    costItems: [heating('oel', month === null ? '2025-01' : '2024-07', 146000), TAX],
    heatingPeriodRows: [{
      plantId: 'hp1', period: periodKey(month === null ? '2025-01' : '2024-07'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 2676,
      openingCo2Cents: 0, openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 400, closingMeasuredOn: month === null ? '2025-12-31' : '2025-06-30',
    }],
  }))
  const separate = { separateSettlement: true, separateSpans: [{ from: '2025-07', until: null }] }
  // Ab Juli 2025 rechnet die Heizung getrennt ab: 365 € / 12 = 30,42 → 30 €, vorher 78 € (365 + 950 - 380).
  const later = oil(separate)
  assert.deepEqual(later.rows.map((r) => r.shareCents).sort((a, b) => a - b), [-38000, 36500, 95000, 146000])
  assert.deepEqual([later.suggestedMonthlyCents, later.suggestionScaling], [3000, 'none'])
  // Mit eigener Heizvorauszahlung nennt er ihren Teil: 2.395 € / 12 = 199,58 → 200 €, davon 2.030 € / 12 = 169,17 → 169 €, vorher 122 €.
  const own = { heatingPrepayments: [{ from: '2020-01', monthlyCents: 10000 }] }
  // Ohne eigene Heizperiode stand der Übertrag schon richtig darin.
  for (const month of [7, null]) {
    const st = oil({}, own, month)
    assert.deepEqual([st.suggestedMonthlyCents, st.suggestedHeatingMonthlyCents], [20000, 16900], `Heizperiode ab ${month ?? 'Januar'}`)
  }
  // Einzug 01.02.2025: Rechnung und Übertrag nach denselben Gradtagen hochgerechnet, dasselbe Jahr.
  assert.deepEqual([oil({}, own, 7, '2025-02-01')].map((x) => [x.suggestedMonthlyCents, x.suggestedHeatingMonthlyCents]), [[20000, 16900]])
})

// Rumpf Mai bis Dezember 2025: 40 + 40 + 30 + 80 + 120 + 160 = 470 von 1.000 Promille. `own`: eine Heizperiode, die im Mai begann
// und auf das Kalenderjahr umgestellt wird; sonst ist der Abrechnungszeitraum selbst der Rumpf.
const shortCase = (own: boolean, plantOver: Record<string, unknown>, costItems: unknown[], over: Record<string, unknown> = {}): ComputedSettlement => {
  const rules = own ? CALENDAR_RULES : { startMonth: 5, changes: ['2026-01'] }
  return computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant('2025-05-01')], costItems, meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [plant({ ...(own ? { periodStartMonth: 5, periodChanges: ['2026-01'] } : {}), ...plantOver })], landlordVatStatus: [{ from: '2015-01-01', status: 'regular' }], ...over,
  } as unknown as Source, 'objekt-1', periodOfKey(rules, periodKey(own ? '2025-01' : '2025-05')) ?? assert.fail()))
}
const coldOf = (own: boolean) => position('grundsteuer', own ? '2025-01' : '2025-05', 36500, own ? {} : { serviceFrom: '2025-01-01', serviceTo: '2025-12-31', amountCents: 24500 })

test('#1478: Im Rumpf zählt der Übertrag aus dem Brennstoffvorrat zum Verbrauch, als Heizperiode und als Abrechnungszeitraum', () => {
  // Rechnung 680 €, Anfangsbestand 1.000 l zu 950 €. Endbestand 0 l: Verbrauch 1.630 €, 400 l (380 €): 1.250 €, 1.000 l (950 €): 680 €.
  // Jahr: 1.630 / 0,47 + 365 = 3.833,09 € → 319 €; 1.250 / 0,47 + 365 = 3.024,57 € → 252 €; 680 / 0,47 + 365 = 1.811,81 € → 151 €.
  const oil = (own: boolean, closing: number, range: boolean): ReturnType<typeof statement> => statement(shortCase(own, { energy: 'oil' },
    [heating('oel', '2025-05', 68000, range ? { serviceFrom: '2025-05-01', serviceTo: '2025-12-31' } : {}), coldOf(own)],
    { heatingPeriodRows: [{
      plantId: 'hp1', period: periodKey('2025-05'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'l', openingQuantity: 1000, openingCostCents: 95000, openingEmissionsKg: 2676, openingCo2Cents: 0,
      openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: closing, closingMeasuredOn: '2025-12-31',
    }] }))
  for (const own of [true, false]) for (const [closing, expected] of [[0, 31900], [400, 25200], [1000, 15100]] as const) {
    // Mit dem gemessenen Verbrauch kommt es auf den Leistungszeitraum der Lieferung nicht an.
    for (const range of [true, false]) assert.equal(oil(own, closing, range).suggestedMonthlyCents, expected, `${own ? 'Heizperiode' : 'Zeitraum'}, Endbestand ${closing} l, Leistungszeitraum ${range}`)
  }
})

test('#1478: Im Rumpf zählt auch der Anteil aus einer Rechnung, die in der nächsten Heizperiode endet', () => {
  // Gas: Mai bis August 80 € (80 ‰), September 2025 bis April 2026 1.840 € (920 ‰), davon 390 ‰ bis Dezember: 780 €. Zusammen
  // 860 € für 470 ‰: 1.829,79 + 365 = 2.194,79 € → 183 €. Nur aus der Sommerrechnung wären es 1.000 + 365 = 1.365 € → 114 €.
  const delivery = (id: string, from: string, to: string) => ({
    id, plantId: 'hp1', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: from, invoiceTo: to, unitId: null, amountCents: null, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null,
    heatingValue: null, fuelGrade: null, emissionsKg: null, co2CostCents: null, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null,
  })
  for (const own of [true, false]) {
    const s = shortCase(own, {}, [
      heating('sommer', '2025-05', 8000, { serviceFrom: '2025-05-01', serviceTo: '2025-08-31', fuelDeliveryId: 'd1' }),
      heating('winter', '2026-01', 184000, { serviceFrom: '2025-09-01', serviceTo: '2026-04-30', fuelDeliveryId: 'd2', taxYear: 2026 }), coldOf(own),
    ], { fuelDeliveries: [delivery('d1', '2025-05-01', '2025-08-31'), delivery('d2', '2025-09-01', '2026-04-30')] })
    const n = statement(s)
    assert.deepEqual(n.rows.filter((r) => r.category === HEATING_CATEGORY).map((r) => r.shareCents).sort((a, b) => a - b), [8000, 78000], String(own))
    assert.equal(n.suggestedMonthlyCents, 18300, String(own))
  }
})

test('Rumpf nur aus Sommertagen: kein Vorschlag, und der Hinweis sagt warum (Refs #1478)', () => {
  // Rechnung nur für Juli: 40 × 31/92 = 13,5 ‰. 30 € wären 2.225,81 € im Jahr. Mai bis August (80 ‰) reicht.
  const gas = (from: string, to: string, amountCents: number) => shortCase(true, {}, [heating('gas', '2025-05', amountCents, { serviceFrom: from, serviceTo: to }), coldOf(true)])
  const july = gas('2025-07-01', '2025-07-31', 3000)
  assert.equal(statement(july).suggestedMonthlyCents, 0)
  assert.match(reason(july), /nur 13,5 von 1\.000 Teilen der Heizkosten eines Jahres/)
  assert.equal(statement(gas('2025-05-01', '2025-08-31', 8000)).suggestedMonthlyCents, 11400)
  // Trug er davor länger Kosten einer alten Anlage, nennt der Hinweis deren Lage und nicht die Rechnung für Juli.
  const swap = shortCase(true, {}, [heating('g1', '2024-07', 146000), heating('g2', '2025-05', 3000, { heatingPlantId: 'hp2', serviceFrom: '2025-07-01', serviceTo: '2025-07-31' }), coldOf(true)], {
    heatingPlants: [plant({ periodStartMonth: 7, endsOn: '2025-04-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 5, periodChanges: ['2026-01'] })], tenancies: [tenant('2025-01-05')],
  })
  assert.equal(statement(swap).suggestedMonthlyCents, 0)
  assert.match(reason(swap), /wurde getauscht, und der Mieter trug nur in einem Teil der Zeit/)
  // Wer in dieser Vorauszahlung keine Heizkosten trägt, behält seinen Vorschlag: 365 € / 12 = 30 €.
  const without = shortCase(true, {}, [heating('gas', '2025-05', 3000, { serviceFrom: '2025-07-01', serviceTo: '2025-07-31' }), coldOf(true)], { tenancies: [tenant('2025-05-01', { heatingModel: 'inclusive' })] })
  assert.equal(statement(without).suggestedMonthlyCents, 3000)
})

// Eine Wohnung, Heizung nach dem eigenen Zähler. `between`: Stände zwischen dem 31.12.2024 (0) und dem 31.12.2025 (10.000), aus der
// Kälte; `null` ohne Zwischenablesung zum Einzug.
const meterCase = (type: string, target: string | undefined, moveIn: string, dates: string[], over: Record<string, unknown> = {}) => settle({
  tenancies: [tenant(moveIn)], meters: [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'u1', type, unit: type === 'hkv' ? 'Einheiten' : 'kWh' }],
  readings: ['2024-12-31', ...dates, '2025-12-31'].map((date) => ({ id: date, meterId: 'w', date, value: Math.round(10 * permille('2025-01-01', date)) })),
  costItems: [heating('gas', '2025-01', 146000, { key: 'meter', meterType: type, heatingTarget: target }), TAX], ...over,
})
const eve = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

test('#1464: Heizung nach Zähler wird mit dem Maß hochgerechnet, nach dem der Verbrauch auf den Mieter kam, mit und ohne Zwischenablesung', () => {
  for (const [type, target] of [['waerme', 'heating'], ['hkv', 'heating'], ['waerme', undefined], ['hkv', undefined]] as const) for (const moveIn of ['2025-02-01', '2025-07-01', '2025-10-15', '2025-12-01']) {
    // Ohne Zwischenablesung teilt der Zähler nach Tagen: Einzug 01.12. trägt 31/365 von 1.460 € = 124 €. Mit ihr trägt er 160 ‰.
    for (const dates of [[], [eve(moveIn)], ['2025-05-31']]) {
      const n = statement(meterCase(type, target, moveIn, dates))
      assert.ok(Math.abs(n.suggestedMonthlyCents - 15200) <= 100, `${type} ${target} ${moveIn} [${dates.join()}]: ${n.suggestedMonthlyCents}`)
    }
  }
  assert.equal(statement(meterCase('waerme', 'heating', '2025-12-01', [])).rows.find((r) => r.costItemId === 'gas')?.shareCents, 12400)
  // Grundkosten nach Fläche (Gradtage) neben Verbrauch nach Zähler (Tage): 876 + 584 + 365 € im Jahr = 1.825 € → 152 €.
  for (const moveIn of ['2025-07-01', '2025-10-01', '2025-12-01']) {
    const s = meterCase('waerme', 'heating', moveIn, [], { costItems: [heating('grund', '2025-01', 87600), heating('verbrauch', '2025-01', 58400, { key: 'meter', meterType: 'waerme' }), TAX] })
    assert.equal(statement(s).suggestedMonthlyCents, 15200, moveIn)
  }
})

test('#1464: Endet die Vermietung im Jahr durch einen Nutzungswechsel, wird trotzdem nach dem Maß der Teilung hochgerechnet', () => {
  // Mieter seit 2020, die Wohnung nutzt der Vermieter ab 01.07. selbst: Januar bis Juni sind 583 ‰, nicht 181/365.
  for (const key of ['area', 'amounts'] as const) for (const from of ['2025-07-01', '2025-04-01']) {
    const s = settle({
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, usageChanges: [{ from, usage: 'eigen' }] }], tenancies: [tenant('2020-01-01')],
      costItems: [heating('gas', '2025-01', 146000, { key, ...(key === 'amounts' ? { tenancyAmounts: { N: Math.round(146 * permille('2025-01-01', eve(from))) } } : {}) }), TAX],
    })
    assert.equal(statement(s).suggestedMonthlyCents, 15200, `${key} bis ${from}`)
  }
})

function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 }
}

test('Invariante: Bei gleichmäßigen Kosten hängt der Vorschlag nicht vom Einzugstag ab, auch netto und mit CO₂-Abzug', () => {
  const r = rng(1456)
  const seen = { days: 0, degrees: 0, own: 0, net: 0, co2: 0, none: 0, two: 0, metered: 0, unread: 0 }
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)] ?? assert.fail()
  for (let i = 0; i < 800; i += 1) {
    const month = r() < 0.4 ? 1 : 2 + Math.floor(r() * 11)
    const [from, to] = month === 1 ? ['2025-01-01', '2025-12-31'] : [`${startOf(month)}-01`, new Date(Date.UTC(2025, month - 1, 0)).toISOString().slice(0, 10)]
    const changeSplit = pick(['degreeDays', 'time'] as const)
    // Mit CO₂-Abzug steht der Betrag des Messdienstes da: der Heizung nach der Kälte, dem Warmwasser nach Tagen.
    const service = r() < 0.35
    const target = pick(service ? ['heating', 'heating', 'water'] as const : ['heating', 'heating', 'both', 'water'] as const)
    const key = service ? 'amounts' as const : pick(['area', 'units', 'custom', 'direct', ...(target === 'heating' ? ['meter', 'meter'] as const : [])] as const)
    const [heat, water, tax] = [20000 + Math.floor(r() * 400000), r() < 0.5 ? 0 : 10000 + Math.floor(r() * 60000), 10000 + Math.floor(r() * 100000)]
    const moveIn = eachDay('2025-01-01', '2025-12-20')[Math.floor(r() * 354)] ?? assert.fail()
    // Mit Umsatzsteuer steht der Vorschlag netto da: 19 % in der Heizung, keine in der Grundsteuer.
    const net = r() < 0.3
    const vatOf = (cents: number): number => Math.round((cents * 19) / 119)
    const co2 = service ? Math.floor(heat * 0.05) : 0
    const begin = moveIn > from ? moveIn : from
    // Nach Zähler zählt nicht die Anlage, sondern ob zum Einzug abgelesen ist: dann die Kälte, sonst die Tage.
    const read = key === 'meter' && r() < 0.5
    const degrees = target === 'heating' && (service || (key === 'meter' ? read : changeSplit === 'degreeDays'))
    const evidence = permille(begin, to)
    // Der Teil der Heizung, den der Mieter trägt.
    const part = begin > to ? 0 : degrees ? evidence / permille(from, to) : eachDay(begin, to).length / eachDay(from, to).length
    const share = key === 'meter' ? { meterType: 'waerme' } : key === 'custom' ? { customShares: { u1: 100 } } : key === 'direct' ? { directUnitId: 'u1' } : service && begin <= to ? { tenancyAmounts: { N: Math.round(heat * part) } } : {}
    const s = settle({
      heatingPlants: [plant({ periodStartMonth: month === 1 ? null : month, changeSplit, ...(service ? { method: 'service' } : {}), ...(target === 'heating' && water === 0 ? {} : { hotWater: 'combined' }) })],
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true, ...(net ? { kind: 'gewerbe' } : {}) }],
      tenancies: [tenant(moveIn, { heatingPrepayments: [{ from: moveIn.slice(0, 7), monthlyCents: 5000 }], ...(net ? { vat: [{ from: moveIn.slice(0, 7), treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }] } : {}) })],
      costItems: [heating('gas', startOf(month), heat, { heatingTarget: target, key, ...share, inputVatCents: net ? vatOf(heat) : null }), { ...TAX, amountCents: tax, inputVatCents: 0 },
        ...(water > 0 ? [heating('wasser', startOf(month), water, { heatingTarget: 'water', heatingPart: 'operating', inputVatCents: net ? vatOf(water) : null })] : [])],
      ...(key === 'meter' ? {
        meters: [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'u1', type: 'waerme', unit: 'kWh' }],
        readings: [eve(from), ...(read && begin > from && begin <= to ? [eve(begin)] : []), to].map((date) => ({ id: date, meterId: 'w', date, value: 1000 * permille(from, date) })),
      } : {}),
      ...(co2 > 0 ? { co2Statements: [{
        heatingPeriodId: 'h', plantId: 'hp1', period: periodKey(startOf(month)), method: 'serviceShown', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null,
        serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: co2, serviceUsersTotalCents: heat, serviceUsersTotalApprox: false,
        serviceUnitsCount: 1, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [],
      }] } : {}),
    })
    const n = statement(s)
    const where = `Lauf ${i}: ab ${month}, ${changeSplit}, ${target}, ${key}, Einzug ${moveIn}, netto ${net}, CO₂ ${co2}, Zeilen ${n.rows.map((x) => `${x.costItemId}:${x.shareCents}`).join(' ')}`
    if (begin > to || (degrees && begin > from && evidence < (service || key === 'meter' ? 100 : 10))) {
      assert.equal(n.suggestedMonthlyCents, 0, where)
      assert.notEqual(reason(s), '', where)
      seen.none += 1
      continue
    }
    const relief = n.rows.find((x) => x.kind === 'co2Relief')
    const yearRelief = relief ? (relief.shareCents - (net ? relief.inputVatCents ?? 0 : 0)) / part : 0
    const heatYear = heat - (net ? vatOf(heat) : 0) + water - (net && water > 0 ? vatOf(water) : 0) + yearRelief
    const year = heatYear + tax
    // Auf volle Euro gerundet; dazu die Rundung des Anteils auf Cent, hochgerechnet.
    const slack = 50 + (3 * 1) / part / 12
    assert.ok(Math.abs(n.suggestedMonthlyCents - year / 12) <= slack, `${where}: ${n.suggestedMonthlyCents} statt ${year / 12}`)
    if (n.suggestedHeatingMonthlyCents !== undefined) { assert.ok(Math.abs(n.suggestedHeatingMonthlyCents - heatYear / 12) <= slack, where); seen.two += 1 }
    if (net) { assert.equal(n.prepaymentBasis, 'net', where); seen.net += 1 }
    if (relief) seen.co2 += 1
    if (month !== 1) seen.own += 1
    if (key === 'meter') seen[read ? 'metered' : 'unread'] += 1
    seen[degrees ? 'degrees' : 'days'] += 1
  }
  assert.ok(Object.values(seen).every((x) => x > 25), JSON.stringify(seen))
})

test('Von Anfang an da: Der Vorschlag bleibt das Zwölftel, und die Gradtagstabelle friert nicht ein', () => {
  const s = ownPeriod(1, '2020-01-01', { heatingTarget: 'both' })
  assert.deepEqual([statement(s).suggestedMonthlyCents, statement(s).suggestionScaling], [15200, 'none'])
  assert.equal(s.legalBasis.values.some((v) => v.id === 'hkv.degree-days'), false)
  assert.equal(s.period.from, calendarPeriodStart)
})
const calendarPeriodStart = `${String(calendarPeriod(2025)).slice(0, 4)}-01-01`

// Zwei Einheiten mit je 60 m² und 365 € Grundsteuer; N zieht in u2 ein. Ohne Heizung: 182,50 / 12 = 15,21 → 15 € im Monat.
const twoUnits = (heatingItem: Record<string, unknown>, over: { unit?: Record<string, unknown>, tenancy?: Record<string, unknown>, plant?: Record<string, unknown>, start?: string, plants?: unknown[] } = {}) => settle({
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true, ...over.unit }],
  tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant(over.start ?? '2025-08-01', { unitId: 'u2', ...over.tenancy })],
  heatingPlants: over.plants ?? [plant({ periodStartMonth: 7, ...over.plant })], costItems: [heating('gas', '2024-07', 146000, heatingItem), { ...TAX, key: 'units' }],
})

test('#1466: Wer an der Heizung nichts trägt, behält den Vorschlag, auch wenn er nach der Heizperiode einzieht', () => {
  const noArea = { areaM2: 0 }
  for (const [name, item, over] of [
    ['Stellplatz', {}, { unit: { ...noArea, kind: 'stellplatz' } }], ['Lager', {}, { unit: { ...noArea, kind: 'lager' } }], ['0 m²', {}, { unit: { ...noArea, kind: 'wohnung' } }],
    ['nicht beteiligt', { participantUnitIds: ['u1'] }, {}], ['anderer Wohnung zugeordnet', { key: 'direct', directUnitId: 'u1' }, {}], ['ohne Anteil', { key: 'custom', customShares: { u1: 100 } }, {}],
    ['kein Anschluss', {}, { unit: { noConnection: ['waerme'] } }], ['heizt selbst', {}, { tenancy: { heatingModel: 'selfSupply' } }], ['Pauschale', {}, { tenancy: { heatingModel: 'flatRate' } }],
  ] as const) {
    const s = twoUnits(item, over)
    assert.deepEqual([statement(s).suggestedMonthlyCents, reason(s)], [1500, ''], name)
  }
  // Wer teilnimmt, bekommt weiter keinen Vorschlag ohne die Heizung.
  for (const item of [{}, { key: 'units' }, { key: 'custom', customShares: { u1: 50, u2: 50 } }, { participantUnitIds: ['u1', 'u2'] }, { key: 'direct', directUnitId: 'u2' }]) {
    const s = twoUnits(item)
    assert.equal(statement(s).suggestedMonthlyCents, 0, JSON.stringify(item))
    assert.match(reason(s), /in dieser Zeit trug der Mieter noch keine Kosten/)
  }
})

test('#1480: Sind die Heizkosten nicht verteilt, gibt es keinen Vorschlag nur aus den übrigen Kosten', () => {
  // Nach Wärmezähler, aber es gibt keinen (Warnung); Einzelbeträge über der Rechnung (Fehler). Beide Male wird die Position nicht verteilt.
  const lost = { key: 'meter', meterType: 'waerme' }
  const exceeds = { key: 'amounts', tenancyAmounts: { N: 150000 } }
  // Als Abrechnungszeitraum und als eigene Heizperiode.
  for (const own of [false, true]) for (const bad of [lost, exceeds]) {
    const run = (over: Record<string, unknown> = {}, items: unknown[] = []) => settle({
      heatingPlants: [plant(own ? { periodStartMonth: 7 } : {})], tenancies: [tenant('2020-01-01', over)], costItems: [heating('gas', own ? '2024-07' : '2025-01', 146000, bad), TAX, ...items],
    })
    const s = run()
    assert.ok(s.landlord.rows.some((r) => r.costItemId === 'gas' && r.landlordParts?.some((x) => x.reason === 'noBasis')))
    assert.deepEqual([statement(s).suggestedMonthlyCents, statement(s).suggestionScaling], [0, undefined], `eigene Heizperiode ${own}`)
    assert.match(reason(s), /^Für N schlägt Mietfuchs in der Abrechnung 2025 keine neue Vorauszahlung vor: Die Heizkosten sind noch nicht verteilt \(„gas“\)\./)
    // Eine verteilte Wartung ersetzt den Brennstoff nicht.
    assert.equal(statement(run({}, [heating('wartung', own ? '2024-07' : '2025-01', 12000, { heatingPart: 'operating' })])).suggestedMonthlyCents, 0)
    // Wer keine Heizkosten in dieser Vorauszahlung trägt, behält seinen Vorschlag: 365 / 12 → 30 €.
    for (const heatingModel of ['selfSupply', 'flatRate', 'inclusive']) assert.equal(statement(run({ heatingModel })).suggestedMonthlyCents, 3000, heatingModel)
  }
  // Getrennt abgerechnet; ohne Heizkosten im Objekt; Stellplatz neben der nicht verteilten Heizung.
  assert.equal(statement(settle({ heatingPlants: [plant({ periodStartMonth: 7, separateSettlement: true, separateSpans: [{ from: '2024-07', until: null }] })], tenancies: [tenant('2020-01-01')], costItems: [heating('gas', '2024-07', 146000, lost), TAX] })).suggestedMonthlyCents, 3000)
  for (const month of [null, 7]) assert.equal(statement(settle({ heatingPlants: [plant({ periodStartMonth: month })], tenancies: [tenant('2020-01-01')], costItems: [TAX] })).suggestedMonthlyCents, 3000)
  assert.equal(statement(settle({ heatingPlants: [], tenancies: [tenant('2020-01-01')], costItems: [TAX] })).suggestedMonthlyCents, 3000)
  assert.equal(statement(twoUnits(lost, { unit: { areaM2: 0, kind: 'stellplatz' }, start: '2020-01-01' })).suggestedMonthlyCents, 1500)
})

test('#1480: Endet im Rumpf keine Heizperiode, gibt es keinen Vorschlag nur aus den übrigen Kosten', () => {
  // Abrechnungszeitraum September bis Dezember 2025, Heizperiode Juli bis Juni.
  const rules = { startMonth: 9, changes: ['2026-01'] }
  const run = (over: Record<string, unknown> = {}, plants: unknown[] = [plant({ periodStartMonth: 7 })]) => computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant('2020-01-01', over)], heatingPlants: plants, meters: [], readings: [], payments: [], closedSettlements: [],
    costItems: [position('grundsteuer', '2025-09', 12200, { serviceFrom: '2025-09-01', serviceTo: '2025-12-31' })],
  } as unknown as Source, 'objekt-1', periodOfKey(rules, periodKey('2025-09')) ?? assert.fail()))
  const s = run()
  assert.ok(s.notices.some((n) => n.code === 'period.no-heating-period'))
  assert.equal(statement(s).suggestedMonthlyCents, 0)
  assert.match(reason(s), /endet keine Heizperiode/)
  // 122 € auf 122 Tage sind 365 € im Jahr.
  assert.equal(statement(run({ heatingModel: 'selfSupply' })).suggestedMonthlyCents, 3000)
  assert.equal(statement(run({}, [])).suggestedMonthlyCents, 3000)
  assert.equal(statement(run({}, [plant()])).suggestedMonthlyCents, 3000)
})

test('#1481: Nach einem Kesseltausch zählen alte und neue Anlage im Vorschlag als eine Heizung', () => {
  // Alte Anlage bis 30.06.2025, neue ab 01.07. mit 610 €: Juli bis Dezember sind 417 ‰, aufs Jahr 1.463 €. (1.463 + 365) / 12 → 152 €.
  const swap = (moveIn: string, old: number | null, next: Record<string, unknown>, nextKey: string, end = '2025-06-30', over: Record<string, unknown> = {}) => {
    const s = settle({
      heatingPlants: [plant({ periodStartMonth: old, endsOn: end }), plant({ id: 'hp2', replacesPlantId: 'hp1', ...next })], tenancies: [tenant(moveIn)],
      costItems: [...(over.costItems as unknown[] | undefined ?? [heating('g1', old === null ? '2025-01' : '2024-07', old === null ? 85100 : 146000)]), heating('g2', nextKey, 61000, { heatingPlantId: 'hp2', serviceFrom: '2025-07-01', serviceTo: '2025-12-31' }), TAX],
    })
    return [statement(s).suggestedMonthlyCents, reason(s)]
  }
  for (const moveIn of ['2020-01-01', '2025-02-01', '2025-05-01', '2025-10-01']) {
    assert.deepEqual(swap(moveIn, 7, { periodStartMonth: 7, periodChanges: ['2026-01'] }, '2025-07'), [15200, ''], `eigene Heizperiode, ${moveIn}`)
    // Rechnet die neue Anlage im Kalenderjahr ab, heizte sie nur einen Teil davon, und wer erst danach einzog, trug auch nur einen Teil:
    // Aus beidem zusammen folgt kein Betrag.
    const next = swap(moveIn, 7, {}, '2025-01')
    if (moveIn < '2025-07-01') assert.deepEqual(next, [15200, ''], `Nachfolger im Kalenderjahr, ${moveIn}`)
    else { assert.equal(next[0], 0); assert.match(String(next[1]), /Die Heizungsanlage wurde getauscht/) }
    assert.deepEqual(swap(moveIn, null, {}, '2025-01'), [15200, ''], `beide im Kalenderjahr, ${moveIn}`)
  }
  // Die neue Anlage rechnet erst im nächsten Jahr ab: 851 € der alten bis Juni (583 ‰) sind 1.460 € im Jahr.
  const later = settle({ heatingPlants: [plant({ endsOn: '2025-06-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 7 })], tenancies: [tenant('2020-01-01')], costItems: [heating('g1', '2025-01', 85100), TAX] })
  assert.equal(statement(later).suggestedMonthlyCents, 15200)
  // Tausch mitten in derselben Heizperiode: Beide zusammen sind ein Jahr, 973 + 487 €.
  const within = settle({ heatingPlants: [plant({ periodStartMonth: 7, endsOn: '2025-01-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 7 })], tenancies: [tenant('2020-01-01')],
    costItems: [heating('g1', '2024-07', 97300), heating('g2', '2024-07', 48700, { heatingPlantId: 'hp2' }), TAX] })
  assert.equal(statement(within).suggestedMonthlyCents, 15200)
  // Zwei Anlagen, die einander nicht ablösen, zählen weiter beide: (1.460 + 610 + 365) / 12 → 203 €.
  const both = settle({ heatingPlants: [plant({ periodStartMonth: 7 }), plant({ id: 'hp2' })], tenancies: [tenant('2020-01-01')], costItems: [heating('g1', '2024-07', 146000), heating('g2', '2025-01', 61000, { heatingPlantId: 'hp2' }), TAX] })
  assert.equal(statement(both).suggestedMonthlyCents, 20300)
})

test('#1481: Einzug nach dem Kesseltausch: 152 € oder kein Vorschlag, der den Tausch nennt, nie die Heizung doppelt', () => {
  const cents = (from: string, to: string): number => Math.round(146 * permille(from, to))
  const run = (moveIn: string, plants: unknown[], costItems: unknown[]) => { const s = settle({ heatingPlants: plants, tenancies: [tenant(moveIn)], costItems: [...costItems, TAX] }); return [statement(s).suggestedMonthlyCents, reason(s)] as const }
  // Alte Anlage Oktober bis September, ausgebaut am 31.12.2024; die neue rechnet 2025 ganz ab. Vorher 274 €: Die alte zählte mit.
  for (const moveIn of ['2025-02-01', '2025-06-01']) {
    assert.deepEqual(run(moveIn, [plant({ periodStartMonth: 10, endsOn: '2024-12-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })],
      [heating('g1', '2024-10', cents('2024-10-01', '2024-12-31')), heating('g2', '2025-01', 146000, { heatingPlantId: 'hp2' })]), [15200, ''], moveIn)
  }
  // Beträge des Messdienstes, neue Anlage ab 01.07. im Kalenderjahr. Vorher 322 €: zweimal aufs Jahr gerechnet.
  const service = run('2025-08-01', [plant({ method: 'service', periodStartMonth: 7, endsOn: '2025-06-30' }), plant({ id: 'hp2', method: 'service', replacesPlantId: 'hp1' })],
    [heating('g1', '2024-07', 146000, { key: 'amounts', tenancyAmounts: {} }), heating('g2', '2025-01', cents('2025-07-01', '2025-12-31'), { heatingPlantId: 'hp2', key: 'amounts', tenancyAmounts: { N: cents('2025-08-01', '2025-12-31') } })])
  assert.equal(service[0], 0)
  assert.match(service[1], /Die Heizungsanlage wurde getauscht, und der Mieter trug nur in einem Teil der Zeit Kosten, für die abgerechnet ist/)
  // Beide Anlagen teilen sich den Rumpf Mai bis Dezember: Zusammen sind sie ein Jahr. Vorher 274 €: jede für sich.
  const rhythm = { periodStartMonth: 5, periodChanges: ['2026-01'] }
  for (const moveIn of ['2020-01-01', '2025-11-01']) {
    assert.deepEqual(run(moveIn, [plant({ ...rhythm, endsOn: '2025-09-30' }), plant({ id: 'hp2', ...rhythm, replacesPlantId: 'hp1' })], [
      heating('g0', '2024-05', 146000), heating('g1', '2025-05', cents('2025-05-01', '2025-09-30'), { serviceFrom: '2025-05-01', serviceTo: '2025-09-30' }),
      heating('g2', '2025-05', cents('2025-10-01', '2025-12-31'), { heatingPlantId: 'hp2', serviceFrom: '2025-10-01', serviceTo: '2025-12-31' }),
    ]), [15200, ''], moveIn)
  }
})

test('Invariante #1481: Mit einem Kesseltausch trifft der Vorschlag bei gleichmäßigen Kosten das Jahr, oder es gibt keinen', () => {
  const r = rng(1481)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)] ?? assert.fail()
  const seen = { right: 0, refused: 0, stayed: 0, amounts: 0, meter: 0, area: 0 }
  const later = (a: string, b: string): string => (a > b ? a : b)
  const sooner = (a: string, b: string): string => (a < b ? a : b)
  const next = (day: string): string => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  for (let i = 0; i < 700; i += 1) {
    const end = eachDay('2024-09-01', '2025-12-20')[Math.floor(r() * 475)] ?? assert.fail()
    const moveIn = r() < 0.2 ? '2020-01-01' : eachDay('2024-06-01', '2025-11-30')[Math.floor(r() * 547)] ?? assert.fail()
    const key = pick(['area', 'amounts', 'meter'] as const)
    const [heat, tax] = [150000 + Math.floor(r() * 300000), 30000 + Math.floor(r() * 100000)]
    const [first, second] = [pick([1, 1 + Math.floor(r() * 12)]), pick([1, 1 + Math.floor(r() * 12)])]
    const days = new Set(['2023-12-31', '2025-12-31', eve(moveIn), end])
    const sources = [{ id: 'hp1', month: first, from: '2000-01-01', to: end }, { id: 'hp2', month: second, from: next(end), to: '2099-12-31' }].flatMap(({ id, month, from, to }) => {
      const period = month === 1 ? { from: '2025-01-01', to: '2025-12-31' } : { from: `${startOf(month)}-01`, to: new Date(Date.UTC(2025, month - 1, 0)).toISOString().slice(0, 10) }
      days.add(eve(period.from)).add(period.to)
      const active = { from: later(from, period.from), to: sooner(to, period.to) }
      return active.from > active.to ? [] : [{ id, month, period, active, cost: Math.round((heat * permille(active.from, active.to)) / 1000), mine: permille(later(active.from, moveIn), active.to) }]
    })
    const s = settle({
      heatingPlants: [plant({ periodStartMonth: first === 1 ? null : first, endsOn: end }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: second === 1 ? null : second })].map((p) => ({ ...p, method: key === 'amounts' ? 'service' : 'manual' })),
      tenancies: [tenant(moveIn)],
      costItems: [{ ...TAX, amountCents: tax }, ...sources.filter((x) => x.cost > 0).map((x) => heating(`g-${x.id}`, startOf(x.month), x.cost, {
        heatingPlantId: x.id, key, ...(key === 'meter' ? { meterType: 'waerme' } : key === 'amounts' ? { tenancyAmounts: { N: Math.floor((heat * x.mine) / 1000) } } : {}),
      }))],
      ...(key === 'meter' ? {
        meters: [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'u1', type: 'waerme', unit: 'kWh' }],
        readings: [...days].filter((d) => d >= '2023-12-31' && d <= '2025-12-31').map((date) => ({ id: date, meterId: 'w', date, value: 1000 * permille('2024-01-01', date) })),
      } : {}),
    })
    const n = statement(s)
    const where = `Lauf ${i}: ${key}, ab ${first}/${second}, Tausch ${end}, Einzug ${moveIn}, Zeilen ${n.rows.map((x) => `${x.costItemId}:${x.shareCents}`).join(' ')}`
    const year = (heat + tax) / 12
    if (n.suggestedMonthlyCents === 0) {
      assert.notEqual(reason(s), '', where)
      seen.refused += 1
      // Wer über beide Betriebszeiten da war, bekommt seinen Vorschlag, sobald mehr als ein Sommer abgerechnet ist.
      assert.ok(moveIn !== '2020-01-01' || Math.max(...sources.map((x) => permille(x.active.from, x.active.to)), 0) <= 41, where)
      continue
    }
    assert.ok(Math.abs(n.suggestedMonthlyCents - year) <= 50 + 0.03 * year, `${where}: ${n.suggestedMonthlyCents} statt ${year}`)
    seen.right += 1
    seen[key] += 1
    if (moveIn === '2020-01-01') seen.stayed += 1
  }
  assert.ok(Object.values(seen).every((x) => x > 50), JSON.stringify(seen))
})

test('#1480: Nennt die Einrichtung niemanden für die ganze Heizung, gibt es keinen Vorschlag nur aus den übrigen Kosten', () => {
  const both = (item: Record<string, unknown>, unit: Record<string, unknown> = {}, extra: unknown[] = []) => {
    const s = settle({
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true, ...unit }],
      tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], costItems: [heating('gas', '2025-01', 146000, item), { ...TAX, key: 'units' }, ...extra],
    })
    return [statement(s).suggestedMonthlyCents, s.notices.some((x) => x.code === 'prepayment.no-suggestion' && /^Für (N|M und N) schlägt/.test(x.text) && /noch nicht verteilt|fehlt der Betrag/.test(x.text))]
  }
  for (const [name, item] of [
    ['Beträge leer', { key: 'amounts', tenancyAmounts: {} }], ['nur M hat einen Betrag', { key: 'amounts', tenancyAmounts: { M: 73000 } }], ['Schlüssel leer', { key: 'custom', customShares: {} }],
    ['Wohnung gibt es nicht mehr', { key: 'direct', directUnitId: 'weg' }], ['keine Wohnung beteiligt', { participantUnitIds: [] }],
  ] as const) {
    assert.deepEqual(both(item), [0, true], name)
    // Wer nicht teilnehmen kann, behält ihn: 182,50 / 12 → 15 €.
    assert.deepEqual(both(item, { areaM2: 0, kind: 'stellplatz' }), [1500, false], `${name}, Stellplatz`)
    assert.deepEqual(both(item, { noConnection: ['waerme'] }), [1500, false], `${name}, kein Anschluss`)
  }
  // Ein eingetragener Betrag von 0 € ist eine Angabe, ein Schlüssel nur für M auch.
  assert.deepEqual(both({ key: 'amounts', tenancyAmounts: { M: 73000, N: 0 } }), [1500, false])
  assert.deepEqual(both({ key: 'custom', customShares: { u1: 100 } }), [1500, false])
  // Auch eine einzelne Position ohne Empfänger ist offen: Der Betrag wäre ohne sie zu niedrig, und gemeldet ist sie schon.
  assert.deepEqual(both({}, {}, [heating('wartung', '2025-01', 12000, { heatingPart: 'operating', key: 'custom', customShares: {} })]), [0, true])
})

test('#1480: Eine Heizperiode vor dem Einbau der neuen Anlage zählt nicht als beendete Heizperiode', () => {
  // Abrechnungszeitraum Januar bis Mai 2025; alte Anlage August bis Juli, neue ab 01.09. mit Mai bis April.
  const rules = { startMonth: 1, changes: ['2025-06'] }
  const s = computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant('2020-01-01')], heatingPlants: [plant({ periodStartMonth: 8, endsOn: '2025-08-31' }), plant({ id: 'hp2', periodStartMonth: 5, replacesPlantId: 'hp1' })], meters: [], readings: [], payments: [], closedSettlements: [],
    costItems: [position('grundsteuer', '2025-01', 15100, { serviceFrom: '2025-01-01', serviceTo: '2025-05-31' })],
  } as unknown as Source, 'objekt-1', periodOfKey(rules, periodKey('2025-01')) ?? assert.fail()))
  assert.equal(statement(s).suggestedMonthlyCents, 0)
  assert.match(reason(s), /endet keine Heizperiode/)
})

test('#1480: Abgelesen und wirklich nichts verbraucht ist kein Fehler', () => {
  // Heizung nach Fläche, Warmwasser nach Zähler mit gleichem Stand am Anfang und am Ende: (1.460 + 365) / 12 → 152 €.
  const run = (dates: string[]) => settle({
    tenancies: [tenant('2020-01-01')], meters: [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'u1', type: 'warmwasser', unit: 'm³' }], readings: dates.map((date) => ({ id: date, meterId: 'w', date, value: 20 })),
    heatingPlants: [plant({ hotWater: 'combined' })], costItems: [heating('gas', '2025-01', 146000), heating('wasser', '2025-01', 12000, { heatingTarget: 'water', key: 'meter', meterType: 'warmwasser' }), TAX],
  })
  assert.equal(statement(run(['2024-12-31', '2025-12-31'])).suggestedMonthlyCents, 15200)
  // Fehlt der Stand am Ende, ist die Position offen.
  assert.equal(statement(run(['2024-12-31'])).suggestedMonthlyCents, 0)
})

// ---------- Gibt es einen Vorschlag? Je Lage eines Mieters genau ein Ausgang (`heatVerdict` in calc.ts) ----------

const METER = [{ id: 'w', propertyId: 'objekt-1', name: 'W', unitId: 'u1', type: 'waerme', unit: 'kWh' }]
const readings = (list: Record<string, number>) => Object.entries(list).map(([date, value]) => ({ id: date, meterId: 'w', date, value }))
const byMeter = { key: 'meter', meterType: 'waerme' }
const parking = { areaM2: 0, kind: 'stellplatz' }
const separateUntilJune = { separateSpans: [{ from: '2024-07', until: '2025-06' }] }
const twoPeriods = (moveIn: string, first: Record<string, unknown> = {}, second: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => settle({
  heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'] })], tenancies: [tenant(moveIn)], costItems: [
    heating('g1', '2024-05', 146000, { serviceFrom: '2024-05-01', serviceTo: '2025-04-30', ...first }), heating('g2', '2025-05', 68000, { serviceFrom: '2025-05-01', serviceTo: '2025-12-31', ...second }), TAX,
  ], ...over,
})
const one = (moveIn: string, plantOver: Record<string, unknown>, item: Record<string, unknown> | null, over: Record<string, unknown> = {}, tenancy: Record<string, unknown> = {}) =>
  settle({ heatingPlants: [plant(plantOver)], tenancies: [tenant(moveIn, tenancy)], costItems: [...(item ? [heating('gas', plantOver.periodStartMonth === 7 ? '2024-07' : '2025-01', 146000, item)] : []), TAX], ...over })
const own7 = { periodStartMonth: 7 }
const pair = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }]
// Eine Wohnung mit einem Zimmer, daneben die Wohnung von N.
const rooms = [{ id: 'u1', propertyId: 'objekt-1', name: 'WG', areaM2: 60, participates: false, kind: 'wohnung' }, { id: 'z', propertyId: 'objekt-1', name: 'Z', areaM2: 60, participates: true, parentUnitId: 'u1' }, { ...pair[1] }]
// Zwei Wohnungen mit Wärmezählern: N in u2, M in u1.
const metered = (n: Record<string, number>, m: Record<string, number>, over: Record<string, unknown> = {}) => settle({
  units: pair, meters: [...METER, { ...METER[0], id: 'w2', name: 'W2', unitId: 'u2' }], readings: [...readings(m), ...readings(n).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' }))],
  tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], heatingPlants: [plant(own7)], costItems: [heating('gas', '2024-07', 146000, byMeter), { ...TAX, key: 'units' }], ...over,
})
// Eine Anlage bis 30.06.2025 im Kalenderjahr, 583 Promille von 1.460 € sind 851 €.
const successor = plant({ id: 'hp2', replacesPlantId: 'hp1' })
const ended = (moveIn: string, next: unknown[] = [], over: { first?: Record<string, unknown>; cents?: number; item?: Record<string, unknown>; extra?: unknown[] } = {}) => settle({
  heatingPlants: [plant({ endsOn: '2025-06-30', ...over.first }), ...next], tenancies: [tenant(moveIn)], costItems: [heating('gas', '2025-01', over.cents ?? 85100, over.item), ...(over.extra ?? []), TAX],
})
const chain = (moveIn: string) => settle({
  heatingPlants: [plant({ ...own7, endsOn: '2025-01-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1', endsOn: '2025-06-30' }), plant({ id: 'hp3', replacesPlantId: 'hp2' })], tenancies: [tenant(moveIn)],
  costItems: [heating('g1', '2024-07', Math.round(146 * permille('2024-07-01', '2025-01-31'))), heating('g2', '2025-01', 60000, { heatingPlantId: 'hp2' }), TAX],
})
const late = (moveIn: string, item: Record<string, unknown> = {}, extra: unknown[] = []) => settle({
  heatingPlants: [plant({ endsOn: '2025-06-30' }), successor], tenancies: [tenant(moveIn)], costItems: [heating('g2', '2025-01', 61000, { heatingPlantId: 'hp2', ...item }), ...extra, TAX],
})
const swapped = (moveIn: string, first: Record<string, unknown>) => settle({
  heatingPlants: [plant({ ...own7, endsOn: '2025-06-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [tenant(moveIn)],
  costItems: [heating('g1', '2024-07', 146000, first), heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2', serviceFrom: '2025-07-01', serviceTo: '2025-12-31' }), TAX],
})
// Zwei gleiche Wohnungen im Kalenderjahr, 1.460 € Heizung und 365 € Grundsteuer je Wohnung; M in u1 ist abgelesen, N in u2 hat die Stände `n`
// oder keinen Zähler.
const TAX2 = { ...TAX, amountCents: 73000, key: 'units' }
const wg = {
  units: [{ ...pair[0], id: 'w', name: 'WG', participates: false, kind: 'wohnung' }, { ...pair[0], parentUnitId: 'w' }, { ...pair[1], parentUnitId: 'w' }], meters: METER.map((m) => ({ ...m, unitId: 'w' })),
}
// N allein im Zimmer u1 der Wohnung w, Heizperiode Juli bis Juni.
const inRoom = (moveIn: string, item: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  settle({ units: wg.units.slice(0, 2), heatingPlants: [plant(own7)], tenancies: [tenant(moveIn)], costItems: [heating('gas', '2024-07', 146000, item), { ...TAX, key: 'units' }], ...over })
const readFor = (n: Record<string, number> | null, over: Record<string, unknown> = {}, moveIn = '2020-01-01') => settle({
  units: pair, meters: [...METER, ...(n === null ? [] : [{ ...METER[0], id: 'w2', name: 'W2', unitId: 'u2' }])], readings: [...readings({ '2024-12-31': 0, '2025-12-31': 5000 }), ...readings(n ?? {}).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' }))],
  tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant(moveIn, { unitId: 'u2' })], costItems: [heating('gas', '2025-01', 292000, byMeter), TAX2], ...over,
})
const july = { serviceFrom: '2025-07-01', serviceTo: '2025-07-31', amountCents: 3000 }

test('Gibt es einen Vorschlag? Jede Lage hat genau einen Ausgang', () => {
  // Allein in der Wohnung: 152 € mit, 30 € ohne Heizung. Zu zweit (`twoUnits`): 15 € ohne Heizung.
  const cases: [name: string, s: ComputedSettlement, euros: number, reason: RegExp | null][] = [
    ['trägt Heizkosten', one('2020-01-01', own7, {}), 152, null],
    ['Stellplatz, wenige Tage in der Heizperiode', twoUnits({}, { unit: parking, start: '2025-06-15' }), 15, null],
    ['wenige Tage in der Heizperiode', one('2025-06-15', own7, {}), 0, /nur 7 von 1\.000/],
    // Abgelesen 0: aus einem Jahr belegt, aus vier Wochen im Juni nicht.
    ['0 kWh, das ganze Jahr', one('2020-01-01', own7, byMeter, { meters: METER, readings: readings({ '2024-06-30': 9900, '2025-06-30': 9900 }) }), 30, null],
    ['0 kWh seit 01.06.', one('2025-06-01', own7, byMeter, { meters: METER, readings: readings({ '2024-06-30': 0, '2025-05-31': 9900, '2025-06-30': 9900 }) }), 0, /nur 13 von 1\.000/],
    ['0 € vom Messdienst, das ganze Jahr', twoUnits({ key: 'amounts', tenancyAmounts: { M: 146000, N: 0 } }, { start: '2020-01-01' }), 15, null],
    ['0 € vom Messdienst seit 15.06.', twoUnits({ key: 'amounts', tenancyAmounts: { M: 146000, N: 0 } }, { start: '2025-06-15' }), 0, /nur 7 von 1\.000/],
    ['Betrag des Messdienstes fehlt', twoUnits({ key: 'amounts', tenancyAmounts: { M: 146000 } }, { start: '2020-01-01' }), 0, /^Für N .*An „gas“ fehlt der Betrag des Messdienstes\..*auch wenn er 0 € ist/],
    ['Betrag fehlt, Wartung verteilt', one('2020-01-01', own7, { key: 'amounts', tenancyAmounts: {} }, { costItems: [heating('gas', '2024-07', 146000, { key: 'amounts', tenancyAmounts: {} }), heating('wartung', '2024-07', 12000, { heatingPart: 'operating' }), TAX] }), 0, /fehlt der Betrag/],
    // Der alte Kessel und eine Rechnung vor seinem Einzug gehen N nichts an: 1.460 € × 390 ‰ + 122 € Grundsteuer, aufs Jahr 1.825 €.
    ['Betrag fehlt nur für die Zeit vor dem Einzug', settle({
      heatingPlants: [plant({ endsOn: '2025-05-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [{ ...tenant('2020-01-01', { end: '2025-08-31' }), id: 'M', tenantName: 'M' }, tenant('2025-09-01')],
      costItems: [heating('g1', '2025-01', 83220, { key: 'amounts', tenancyAmounts: { M: 83220 } }), heating('sommer', '2025-01', 5840, { heatingPlantId: 'hp2', key: 'amounts', tenancyAmounts: { M: 5840 }, serviceFrom: '2025-06-01', serviceTo: '2025-08-31' }), heating('g2', '2025-01', 56940, { heatingPlantId: 'hp2', key: 'amounts', tenancyAmounts: { N: 56940 }, serviceFrom: '2025-09-01', serviceTo: '2025-12-31' }), TAX],
    }), 152, null],
    // Nicht verteilt, mit und ohne Anlage; ein Zeitraum ist offen, der andere nicht.
    ['ohne Anlage, nicht verteilt', settle({ heatingPlants: [], tenancies: [tenant('2020-01-01')], costItems: [heating('gas', '2025-01', 146000, { heatingPlantId: null, key: 'amounts', tenancyAmounts: { N: 150000 } }), TAX] }), 0, /noch nicht verteilt/],
    ['nur ein Zeitraum nicht verteilt', twoPeriods('2020-01-01', byMeter), 151, null],
    ['beide nicht verteilt', twoPeriods('2020-01-01', byMeter, byMeter), 0, /noch nicht verteilt/],
    // Zu wenig Heizzeit in einem Zeitraum, der nicht zählt.
    ['zwei Tage der ersten Heizperiode, die ganze zweite', twoPeriods('2025-04-29'), 151, null],
    ['zweite Heizperiode nur mit einer Rechnung für Juli', twoPeriods('2020-01-01', {}, july), 152, null],
    ['Stellplatz, Rechnung nur für Juli', settle({
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'P', participates: true, ...parking }], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })],
      heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'] })], costItems: [heating('g2', '2025-05', 3000, july), { ...TAX, key: 'units' }],
    }), 15, null],
    // Danach oder bisher getrennt abgerechnet: Der Vorschlag ist der ohne Heizung.
    ['ab Juli getrennt, wenige Tage davor', one('2025-06-15', { ...own7, separateSettlement: true, separateSpans: [{ from: '2025-07', until: null }] }, {}), 30, null],
    ['ab Oktober getrennt, Rechnung nur für Juli', twoPeriods('2025-05-01', {}, july, { heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2025-10'], separateSettlement: true, separateSpans: [{ from: '2025-10', until: null }] })] }), 30, null],
    ['bis Juni getrennt', one('2020-01-01', { ...own7, ...separateUntilJune }, {}), 30, null],
    // Keine Kosten in seiner Zeit.
    ['Einzug nach der Heizperiode', one('2025-08-01', own7, {}), 0, /gelten für die Heizperiode 2024\/2025, und in dieser Zeit trug der Mieter noch keine Kosten/],
    ['Anlage außer Betrieb', one('2025-08-01', { endsOn: '2025-06-30' }, { amountCents: 85100 }), 0, /außer Betrieb\. Die Heizkosten darin gelten nur für die Zeit vom 01\.01\.2025 bis 30\.06\.2025, .*Schätzen Sie/],
    ['Tausch, die neue rechnet später ab', settle({ heatingPlants: [plant({ endsOn: '2025-06-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 7 })], tenancies: [tenant('2025-08-01')], costItems: [heating('gas', '2025-01', 85100), TAX] }), 0, /wurde getauscht\. .*bis 30\.06\.2025/],
    // Keine Heizkosten erfasst: Der Vorschlag bleibt; der Hinweis dazu steht im nächsten Test.
    ['keine Heizkosten erfasst', one('2020-01-01', own7, null), 30, null],
    ['Rechnung über 0 €', one('2025-08-01', own7, { amountCents: 0 }), 30, null],
    ['Anlage schon vorher außer Betrieb', one('2020-01-01', { ...own7, endsOn: '2024-06-30' }, null), 30, null],
    // Ein Lager mit Zähler oder Betrag nimmt teil, eines ohne nicht.
    ['Lager mit Zähler, Einzug nach der Heizperiode', settle({
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'L', participates: true, areaM2: 0, kind: 'lager' }], meters: METER, readings: readings({ '2024-06-30': 0, '2025-06-30': 9900 }),
      heatingPlants: [plant(own7)], tenancies: [{ ...tenant('2020-01-01', { end: '2025-07-31' }), id: 'M', tenantName: 'M' }, tenant('2025-08-01')], costItems: [heating('gas', '2024-07', 146000, byMeter), { ...TAX, key: 'units' }],
    }), 0, /noch keine Kosten/],
    ['Lager mit Betrag des Vormieters', settle({
      units: [{ id: 'u1', propertyId: 'objekt-1', name: 'L', participates: true, areaM2: 0, kind: 'lager' }], heatingPlants: [plant(own7)],
      tenancies: [{ ...tenant('2020-01-01', { end: '2025-07-31' }), id: 'M', tenantName: 'M' }, tenant('2025-08-01')], costItems: [heating('gas', '2024-07', 146000, { key: 'amounts', tenancyAmounts: { M: 146000 } }), { ...TAX, key: 'units' }],
    }), 0, /noch keine Kosten/],
    // Der Zähler der anderen Wohnung läuft rückwärts, also ist nichts verteilt; der eigene Verbrauch von 900 kWh ist keine Null.
    ['eigener Zähler abgelesen, trotzdem nicht verteilt', metered({ '2024-06-30': 0, '2025-06-30': 900 }, { '2024-06-30': 900, '2025-06-30': 0 }), 0, /noch nicht verteilt/],
    // Nur der Teil einer anderen Wohnung ist nicht verteilt, seiner schon: 1.460 € × 900/1.000 + 182,50 € sind 1.496,50 €.
    ['nur bei anderen nicht verteilt', metered({ '2024-06-30': 0, '2025-06-30': 900 }, { '2024-06-30': 0, '2025-06-30': 100 }, { units: rooms, tenancies: [{ ...tenant('2020-01-01', { unitId: 'z', persons: 0, personHistory: [{ from: '2020-01-01', persons: 0 }] }), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], costItems: [heating('gas', '2024-07', 146000, { ...byMeter, roomSplit: 'persons' }), { ...TAX, key: 'units' }] }), 125, null],
    // 0 kWh seit Mai: Dass die Rechnung nur für Juli gilt, ändert an 0 € nichts.
    ['0 kWh, Rechnung nur für Juli, dazu die Wartung', metered({ '2025-04-30': 900, '2025-12-31': 900 }, { '2025-04-30': 0, '2025-12-31': 900 }, {
      heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'] })],
      costItems: [heating('g2', '2025-05', 3000, { ...july, ...byMeter }), heating('wartung', '2025-05', 24500, { heatingPart: 'operating', heatingTarget: 'both', serviceFrom: '2025-05-01', serviceTo: '2025-12-31' }), { ...TAX, key: 'units' }],
    }), 30, null],
    // Nur an dem zweiten Zeitraum beteiligt, und der ist offen.
    ['am ersten Zeitraum nicht beteiligt', twoPeriods('2020-01-01', { key: 'custom', customShares: { u9: 100 } }, byMeter), 0, /noch nicht verteilt/],
    ['Rechnung nur für Juni bis August', twoPeriods('2025-05-01', {}, { serviceFrom: '2025-06-01', serviceTo: '2025-08-31', amountCents: 5840 }), 0, /nur 40 von 1\.000/],
    ['Warmwasser: 0 € vom Messdienst seit 15.06.', twoUnits({ key: 'amounts', heatingTarget: 'water', tenancyAmounts: { M: 146000, N: 0 } }, { start: '2025-06-15', plant: { hotWater: 'separate' } }), 15, null],
    ['früherer Tausch, Einzug nach der Heizperiode', settle({ heatingPlants: [plant({ id: 'hp0', endsOn: '2020-06-30' }), plant({ ...own7, replacesPlantId: 'hp0' })], tenancies: [tenant('2025-08-01')], costItems: [heating('gas', '2024-07', 146000), TAX] }), 0, /keine neue Vorauszahlung vor: Die Heizkosten darin gelten für/],
    // Beide Anlagen im gemeinsamen Rumpf Mai bis Dezember; allein hätte die alte nur 40 Promille.
    ['Tausch im Rumpf, die alte nur im Sommer', settle({
      heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'], endsOn: '2025-08-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 5, periodChanges: ['2026-01'] })], tenancies: [tenant('2020-01-01')],
      costItems: [heating('g1', '2025-05', 5840, { serviceFrom: '2025-06-01', serviceTo: '2025-08-31' }), heating('g2', '2025-05', 56940, { heatingPlantId: 'hp2', serviceFrom: '2025-09-01', serviceTo: '2025-12-31' }), TAX],
    }), 152, null],
    // Die Anlage endet am 30.06., und für die Zeit danach ist nichts erfasst (#1485): Aus 851 € wären es 101 €.
    ['Tausch, die neue ohne Kosten', ended('2020-01-01', [successor]), 0, /wurde getauscht, und für die Zeit ab dem 01\.07\.2025 sind keine Heizkosten erfasst\. .*Tragen Sie die Heizkosten der neuen Anlage ein/],
    ['Tausch, die neue ohne Kosten, Einzug davor', ended('2025-02-01', [successor]), 0, /für die Zeit ab dem 01\.07\.2025/],
    ['Tausch, die neue ohne Kosten, Einzug danach', ended('2025-09-01', [successor]), 0, /für die Zeit ab dem 01\.07\.2025/],
    ['Tausch, die neue mit einer Rechnung über 0 €', ended('2020-01-01', [successor], { extra: [heating('g2', '2025-01', 0, { heatingPlantId: 'hp2' })] }), 0, /für die Zeit ab dem 01\.07\.2025/],
    ['Ende ohne Nachfolger', ended('2020-01-01'), 0, /ist seit dem 30\.06\.2025 außer Betrieb, und für die Zeit danach sind keine Heizkosten erfasst\. .*zu niedrig\. .*Hat eine neue Anlage/],
    ['Ende ohne Nachfolger, Einzug davor', ended('2025-02-01'), 0, /ist seit dem 30\.06\.2025 außer Betrieb/],
    ['zweiter Tausch, danach Ende ohne Nachfolger', ended('2020-01-01', [{ ...successor, endsOn: '2025-09-30' }], { extra: [heating('g2', '2025-01', 10220, { heatingPlantId: 'hp2' })] }), 0, /ist seit dem 30\.09\.2025 außer Betrieb/],
    // Kein Loch: Die neue hat Kosten oder rechnet in einem eigenen Zeitraum ab, die alte endet mit dem Zeitraum, die Rechnung gilt darüber
    // hinaus, oder eine zweite Anlage ohne Verweis auf die alte trägt die Zeit danach.
    // Umgekehrt: Die alte hat keine Kosten (#1491). 583 Promille fehlen, 610 € und 365 € sind 81 € im Monat.
    ['Tausch, die alte ohne Kosten', late('2020-01-01'), 0, /wurde getauscht, und für die Zeit bis zum 30\.06\.2025 sind keine Heizkosten erfasst\. .*Tragen Sie die Heizkosten der alten Anlage ein/],
    ['Tausch, die alte ohne Kosten, Einzug davor', late('2025-02-01'), 0, /für die Zeit bis zum 30\.06\.2025/],
    ['Tausch, die alte mit einer Rechnung über 0 €', late('2020-01-01', {}, [heating('g1', '2025-01', 0)]), 0, /für die Zeit bis zum 30\.06\.2025/],
    ['Tausch, die alte ohne Kosten, Einzug danach', late('2025-07-01', { serviceFrom: '2025-07-01', serviceTo: '2025-12-31' }), 0, /für die Zeit bis zum 30\.06\.2025/],
    ['Tausch vor der Heizperiode, beide rechnen Januar bis Dezember', settle({ heatingPlants: [plant({ periodStartMonth: 1, endsOn: '2024-09-19' }), { ...successor, periodStartMonth: 1 }], tenancies: [tenant('2020-01-01')], costItems: [heating('g2', '2025-01', 146000, { heatingPlantId: 'hp2' }), TAX] }), 152, null],
    ['Tausch, die alte ohne Kosten, die Rechnung der neuen gilt ab Januar', late('2020-01-01', { amountCents: 146000, serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }), 152, null],
    ['Tausch, beide mit Kosten', ended('2020-01-01', [successor], { extra: [heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2' })] }), 152, null],
    ['Tausch, die neue rechnet später ab, schon immer da', ended('2020-01-01', [{ ...successor, periodStartMonth: 7 }]), 152, null],
    ['Tausch im Vorjahr, die Kosten stehen noch an der alten Anlage', ended('2020-01-01', [successor], { first: { endsOn: '2024-06-30' }, cents: 146000 }), 152, null],
    ['Ende mit dem Abrechnungsjahr', ended('2020-01-01', [], { first: { endsOn: '2025-12-31' }, cents: 146000 }), 152, null],
    ['Ende mit der Heizperiode', settle({ heatingPlants: [plant({ ...own7, endsOn: '2025-06-30' })], tenancies: [tenant('2020-01-01')], costItems: [heating('gas', '2024-07', 146000), TAX] }), 152, null],
    ['Jahresrechnung an der alten Anlage', ended('2020-01-01', [successor], { cents: 146000, item: { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' } }), 152, null],
    ['zweite Anlage ohne Verweis', ended('2020-01-01', [{ ...successor, replacesPlantId: null }], { extra: [heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2', serviceFrom: '2025-07-01', serviceTo: '2025-12-31' })] }), 152, null],
    ['Ende ohne Nachfolger, zweite Heizung einer anderen Wohnung', ended('2020-01-01', [], { extra: [heating('kamin', '2025-01', 6000, { heatingPlantId: null, key: 'custom', customShares: { u9: 100 } })] }), 0, /außer Betrieb/],
    // Erste Anlage mit eigener Heizperiode bis Januar, zweite im Kalenderjahr bis Juni, die dritte ohne Kosten.
    ['zwei Tausche, die dritte ohne Kosten, schon immer da: die Heizperiode der ersten zählt', chain('2020-01-01'), 152, null],
    ['zwei Tausche, die dritte ohne Kosten, Einzug am 15.01.', chain('2025-01-15'), 0, /für die Zeit ab dem 01\.07\.2025/],
    ['Ende ohne Nachfolger, Kaminkehrer ohne Anlage', ended('2020-01-01', [], { extra: [heating('fegen', '2025-01', 6000, { heatingPlantId: null, heatingPart: 'operating' })] }), 0, /außer Betrieb/],
    ['Tausch, die neue ohne Kosten, daneben eine zweite Heizung', ended('2020-01-01', [successor], { extra: [heating('kamin', '2025-01', 6000, { heatingPlantId: null })] }), 0, /für die Zeit ab dem 01\.07\.2025/],
    ['Ende ohne Nachfolger, zweite Heizung nur mit einer Rechnung bis Juni', ended('2020-01-01', [], { extra: [heating('kamin', '2025-01', 6000, { heatingPlantId: null, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' })] }), 0, /außer Betrieb/],
    ['gemeinsame Heizperiode, Tausch darin, die neue ohne Kosten', settle({ heatingPlants: [plant({ ...own7, endsOn: '2025-01-31' }), plant({ ...own7, id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [tenant('2020-01-01')], costItems: [heating('gas', '2024-07', 87600), TAX] }), 0, /für die Zeit ab dem 01\.02\.2025/],
    ['Stellplatz, Ende ohne Nachfolger', twoUnits({}, { unit: parking, start: '2020-01-01', plant: { periodStartMonth: null, endsOn: '2025-06-30' } }), 15, null],
    // Der Grund kommt aus dem Zeitraum, aus dem er am meisten trägt, und wo eine Angabe fehlt, steht zuerst sie (#1481).
    ['drei Tage der alten Anlage, vier Monate der neuen', settle({
      heatingPlants: [plant({ periodStartMonth: 9, endsOn: '2025-08-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [tenant('2025-08-29')], costItems: [heating('g1', '2024-09', 146000), heating('g2', '2025-01', 56940, { heatingPlantId: 'hp2' }), TAX],
    }), 0, /wurde getauscht, und der Mieter trug nur in einem Teil der Zeit Kosten, für die abgerechnet ist\./],
    ['Tausch, Einzug davor, der Betrag der alten Heizperiode fehlt', swapped('2025-02-01', { key: 'amounts', tenancyAmounts: {} }), 0, /An „g1“ fehlt der Betrag des Messdienstes/],
    ['dasselbe mit Betrag', swapped('2025-02-01', { key: 'amounts', tenancyAmounts: { N: Math.round(146 * permille('2025-02-01', '2025-06-30')) } }), 152, null],
    // Nur M ist abgelesen, 2.920 € für zwei gleiche Wohnungen: Ohne Stand ist nicht belegt, dass N nichts verbraucht hat (#1480).
    ['kein Zähler', readFor(null), 0, /Für „gas“ fehlt der abgelesene Verbrauch \(OG\)\. .*Tragen Sie auf der Seite Zähler/],
    ['Zähler ohne Stände', readFor({}), 0, /fehlt der abgelesene Verbrauch/],
    ['nur der Anfangsstand', readFor({ '2024-12-31': 0 }), 0, /fehlt der abgelesene Verbrauch(?!.*getauscht)/],
    ['Einzug im Juni, nur der Stand zum Einzug', readFor({ '2025-05-31': 5 }, {}, '2025-06-01'), 0, /fehlt der abgelesene Verbrauch/],
    ['nur der Anfangsstand, Grundkosten nach Fläche', readFor({ '2024-12-31': 0 }, { costItems: [heating('grund', '2025-01', 87600), heating('gas', '2025-01', 204400, byMeter), TAX2] }), 0, /Für „gas“ fehlt der abgelesene Verbrauch/],
    ['kein Zähler für Warmwasser', readFor(null, { meters: [{ ...METER[0], type: 'warmwasser' }], costItems: [heating('wasser', '2025-01', 40000, { ...byMeter, meterType: 'warmwasser', heatingTarget: 'water' }), TAX2] }), 0, /Für „wasser“ fehlt der abgelesene Verbrauch/],
    ['zwei Zähler, 0 kWh am einen, am anderen fehlt der Endstand', readFor({ '2024-12-31': 5, '2025-12-31': 5 }, { meters: [...METER, { ...METER[0], id: 'w2', name: 'W2', unitId: 'u2' }, { ...METER[0], id: 'w3', name: 'W3', unitId: 'u2' }], readings: [...readings({ '2024-12-31': 0, '2025-12-31': 5000 }), ...readings({ '2024-12-31': 5, '2025-12-31': 5 }).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' })), { id: 'o', meterId: 'w3', date: '2024-12-31', value: 7 }] }), 0, /fehlt der abgelesene Verbrauch/],
    // Belegt oder nicht beteiligt: 0 kWh mit beiden Ständen, der Rest des Hauptzählers, kein Anschluss, die Rechnung vor dem Einzug.
    ['0 kWh mit beiden Ständen', readFor({ '2024-12-31': 5, '2025-12-31': 5 }), 30, null],
    ['kein Zähler, der Rest des Hauptzählers bleibt beim Vermieter', readFor(null, { meters: [...METER, { ...METER[0], id: 'h', name: 'Haus', unitId: null, scope: 'house' }], readings: [...readings({ '2024-12-31': 0, '2025-12-31': 5000 }), ...readings({ '2024-12-31': 0, '2025-12-31': 10000 }).map((x) => ({ ...x, id: `h${x.id}`, meterId: 'h' }))] }), 0, /fehlt der abgelesene Verbrauch/],
    // N wohnt im Zimmer u2; der Zähler der Wohnung ist abgelesen und geht je zur Hälfte auf beide Zimmer.
    ['Zimmer ohne Zähler, die Wohnung ist abgelesen', readFor(null, wg), 152, null],
    // Bis zum letzten Stand ist er gemessen und trägt 1.075,40 €; danach fehlt sein Verbrauch (#1491).
    ['Zwischenstand, der Endstand fehlt', readFor({ '2024-12-31': 0, '2025-06-30': 2915 }), 0, /Für „gas“ fehlt der abgelesene Verbrauch \(OG\)/],
    ['der letzte Stand vier Tage vor dem Ende', readFor({ '2024-12-31': 0, '2025-12-27': 5000 }), 152, null],
    ['der letzte Stand 16 Tage vor dem Ende', readFor({ '2024-12-31': 0, '2025-12-15': 4800 }), 0, /fehlt der abgelesene Verbrauch/],
    ['der letzte Stand am 30.11.', readFor({ '2024-12-31': 0, '2025-11-30': 4500 }), 0, /fehlt der abgelesene Verbrauch/],
    ['ein Anteil unter einem halben Cent, abgelesen', readFor({ '2024-12-31': 0, '2025-12-31': 1 }, { costItems: [heating('gas', '2025-01', 1000, byMeter), TAX2] }), 30, null],
    ['kein Zähler, kein Anschluss an die Heizung', readFor(null, { units: [pair[0], { ...pair[1], noConnection: ['waerme'] }] }), 30, null],
    ['kein Zähler für Warmwasser, kein Anschluss daran', readFor(null, { units: [pair[0], { ...pair[1], noConnection: ['warmwasser'] }], meters: [{ ...METER[0], type: 'warmwasser' }], costItems: [heating('wasser', '2025-01', 40000, { ...byMeter, meterType: 'warmwasser', heatingTarget: 'water' }), TAX2] }), 30, null],
    ['kein Zähler, die Rechnung danach liegt vor dem Einzug', readFor(null, { costItems: [heating('grund', '2025-01', 292000), heating('gas', '2025-01', 9000, { ...byMeter, serviceFrom: '2025-01-01', serviceTo: '2025-02-28' }), TAX2] }, '2025-07-01'), 152, null],
    // Ein Zimmer nimmt an dem teil, was seiner Wohnung zugeordnet ist, und an ihrem Zähler.
    ['Zimmer, direkt der Wohnung zugeordnet, Einzug nach der Heizperiode', inRoom('2025-08-01', { key: 'direct', directUnitId: 'w' }), 0, /noch keine Kosten/],
    ['Zimmer, nur die Wohnung beteiligt, Einzug nach der Heizperiode', inRoom('2025-08-01', { participantUnitIds: ['w'] }), 0, /noch keine Kosten/],
    ['Zimmer, Zähler der Wohnung mit 0 kWh', inRoom('2020-01-01', { ...byMeter, roomSplit: 'area' }, { meters: wg.meters, readings: readings({ '2024-06-30': 5, '2025-06-30': 5 }) }), 30, null],
    ['nur ein Stellplatz beteiligt', settle({ units: [pair[0], { ...pair[0], id: 'p', name: 'P', ...parking }], tenancies: [tenant('2020-01-01')], costItems: [heating('gas', '2025-01', 146000, { participantUnitIds: ['p'] }), { ...TAX, key: 'units' }] }), 0, /noch nicht verteilt/],
    // Nullverbrauch belegen nur Zähler der Art, nach der verteilt wird, und alle davon.
    ['0 kWh Wärme seit 01.06., das Warmwasser läuft', one('2025-06-01', own7, byMeter, { meters: [...METER, { ...METER[0], id: 'x', type: 'warmwasser' }], readings: [...readings({ '2024-06-30': 0, '2025-05-31': 9900, '2025-06-30': 9900 }), ...readings({ '2024-06-30': 0, '2025-05-31': 50, '2025-06-30': 60 }).map((r) => ({ ...r, id: `x${r.id}`, meterId: 'x' }))] }), 0, /nur 13 von 1\.000/],
    ['0 kWh an zwei Zählern, nur einer mit Zwischenstand', one('2025-06-01', own7, byMeter, { meters: [...METER, { ...METER[0], id: 'x' }], readings: [...readings({ '2024-06-30': 0, '2025-05-31': 9900, '2025-06-30': 9900 }), ...readings({ '2024-06-30': 7, '2025-06-30': 7 }).map((r) => ({ ...r, id: `x${r.id}`, meterId: 'x' }))] }), 0, /nur 13 von 1\.000/],
    ['außer Betrieb erst im nächsten Jahr, Einzug nach der Heizperiode', one('2025-08-01', { ...own7, endsOn: '2026-03-31' }, {}), 0, /vor: Die Heizkosten darin gelten für die Heizperiode 2024\/2025.*mit der nächsten Abrechnung/],
    // Welcher Grund dasteht, wenn mehrere zutreffen.
    ['eine Heizperiode vor dem Einzug, die andere nicht verteilt', settle({ heatingPlants: [plant({ ...own7, endsOn: '2025-06-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [tenant('2025-08-01')], costItems: [heating('g1', '2024-07', 146000), heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2', ...byMeter }), TAX] }), 0, /„g2“/],
    ['zwei Heizungen, zwei Gründe: der erste', settle({ heatingPlants: [plant(own7), plant({ id: 'hp2' })], tenancies: [tenant('2025-08-01')], costItems: [heating('g1', '2024-07', 146000), heating('g2', '2025-01', 50000, { heatingPlantId: 'hp2', ...byMeter }), TAX] }), 0, /noch keine Kosten/],
    ['ein Betrag fehlt, und ein Schlüssel nennt niemanden', one('2020-01-01', {}, {}, { costItems: [heating('gas', '2025-01', 146000, { key: 'amounts', tenancyAmounts: {} }), heating('wartung', '2025-01', 12000, { heatingPart: 'operating', key: 'custom', customShares: {} }), TAX] }), 0, /noch nicht verteilt \(„gas“ und „wartung“\)/],
    ['Tausch erst im nächsten Jahr', settle({ heatingPlants: [plant({ ...own7, endsOn: '2026-03-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], tenancies: [tenant('2025-08-01')], costItems: [heating('gas', '2024-07', 146000), TAX] }), 0, /vor: Die Heizkosten darin gelten/],
    ['zwei Heizperioden vor dem Einzug', settle({ heatingPlants: [plant({ ...own7, periodChanges: ['2025-10'] })], tenancies: [tenant('2025-10-05')], costItems: [heating('g1', '2024-07', 146000), heating('g2', '2025-07', 8400), TAX] }), 0, /gelten für die Heizperioden 2024\/2025 und /],
    // Ein Stellplatz trägt nach Einheiten mit; ein Betrag von 0 € für ihn belegt keinen Verbrauch.
    ['Stellplatz nach Einheiten, wenige Tage', twoUnits({ key: 'units' }, { unit: parking, start: '2025-06-15' }), 0, /nur 7 von 1\.000/],
    ['Stellplatz mit 0 € und einer Wartung nach Einheiten', settle({
      units: [pair[0], { ...pair[1], ...parking }], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2025-12-20', { unitId: 'u2' })],
      costItems: [heating('gas', '2025-01', 146000, { key: 'amounts', tenancyAmounts: { M: 146000, N: 0 } }), heating('wartung', '2025-01', 36500, { heatingPart: 'operating', heatingTarget: 'both', key: 'units' }), { ...TAX, key: 'units' }],
    }), 30, null],
  ]
  for (const [name, s, euros, why] of cases) {
    const n = statement(s)
    assert.equal(n.suggestedMonthlyCents, euros * 100, `${name}: ${reason(s)}`)
    if (why) { assert.match(reason(s), why, name); assert.equal(n.suggestionScaling, undefined, name) } else assert.doesNotMatch(reason(s), /\bN\b/, name)
  }
  // Ohne Betrag bleibt auch vom Teil der Heizung nichts stehen.
  const split = (moveIn: string) => statement(one(moveIn, own7, {}, {}, { heatingPrepayments: [{ from: '2020-01', monthlyCents: 5000 }] })).suggestedHeatingMonthlyCents
  assert.deepEqual([split('2020-01-01'), split('2025-06-15')], [12200, undefined])
})

test('Im Rumpf ohne beendete Heizperiode behält ein Stellplatz den Vorschlag, und der Hinweis steht einmal für alle Wohnungen', () => {
  const rules = { startMonth: 9, changes: ['2026-01'] }
  const s = computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }],
    units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }, { id: 'u3', propertyId: 'objekt-1', name: 'P', participates: true, ...parking }],
    tenancies: [tenant('2020-01-01', { unitId: 'u3' }), { ...tenant('2020-01-01'), id: 'A', tenantName: 'A' }, { ...tenant('2020-01-01', { unitId: 'u2' }), id: 'B', tenantName: 'B' }],
    heatingPlants: [plant(own7)], meters: [], readings: [], payments: [], closedSettlements: [], costItems: [position('grundsteuer', '2025-09', 36600, { key: 'units', serviceFrom: '2025-09-01', serviceTo: '2025-12-31' })],
  } as unknown as Source, 'objekt-1', periodOfKey(rules, periodKey('2025-09')) ?? assert.fail()))
  assert.deepEqual(s.statements.map((x) => [x.tenancyId, x.suggestedMonthlyCents]).sort(), [['A', 0], ['B', 0], ['N', 3000]])
  const notes = s.notices.filter((x) => x.code === 'prepayment.no-suggestion')
  assert.equal(notes.length, 1)
  assert.match(notes[0]?.text ?? '', /^Für A und B schlägt Mietfuchs .*endet keine Heizperiode/)
  assert.deepEqual(notes[0]?.subject, { kind: 'heatingPlant', id: 'hp1' })
})

test('#1491: Fehlt einer Wohnung Zähler oder Stand, tragen die anderen ihren Verbrauch mit: kein Vorschlag für alle, die daran teilnehmen', () => {
  const of = (s: ComputedSettlement) => s.statements.map((x) => x.suggestedMonthlyCents / 100)
  const why = (s: ComputedSettlement) => s.notices.filter((x) => x.code === 'prepayment.no-suggestion').map((x) => x.text)
  const meter = (id: string, unitId: string | null, over: Record<string, unknown> = {}) => ({ ...METER[0], id, name: id, unitId, ...over })
  const readAt = (id: string, list: Record<string, number>) => readings(list).map((x) => ({ ...x, id: id + x.id, meterId: id }))
  const full = { '2024-12-31': 0, '2025-12-31': 5000 }
  // M allein hätte 274 € (mit Grundkosten nach Fläche 237 €), N 30 €; richtig sind je 152 €.
  const half = { costItems: [heating('grund', '2025-01', 87600), heating('gas', '2025-01', 204400, byMeter), TAX2] }
  for (const [name, s] of [['kein Zähler', readFor(null)], ['kein Endstand', readFor({ '2024-12-31': 0 })], ['nur ein Zwischenstand', readFor({ '2024-12-31': 0, '2025-06-30': 2915 })], ['mit Grundkosten', readFor(null, half)]] as const) {
    assert.deepEqual(of(s), [0, 0], name)
    assert.equal(why(s).length, 1, name)
    assert.match(why(s)[0] ?? '', /^Für (?:M und N|N und M) schlägt .*Für „gas“ fehlt der abgelesene Verbrauch \(OG\)\. .*Seite Zähler/, name)
  }
  assert.deepEqual(of(readFor(full)), [152, 152])
  // Auch die selbstgenutzte Wohnung: ganz, oder nur einen Teil des Jahres. Mit Zähler bleibt der Vorschlag.
  const self = (unit: Record<string, unknown>, read: boolean) => readFor(null, {
    units: [pair[0], { ...pair[1], ...unit }], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }], meters: [...METER, ...(read ? [meter('e', 'u2')] : [])], readings: [...readings(full), ...readAt('e', read ? full : {})],
  })
  for (const unit of [{ participates: false, selfUsed: true }, { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }]) {
    assert.deepEqual([of(self(unit, false)), of(self(unit, true))], [[0], [152]], JSON.stringify(unit))
    assert.match(why(self(unit, false))[0] ?? '', /\(OG\)/)
  }
  // Wer nicht daran teilnimmt, nimmt niemandem den Vorschlag: Stellplatz, ohne Anschluss, nicht beteiligt, außerhalb, leer, eigene Heizung.
  const beside = (unit: Record<string, unknown>, over: Record<string, unknown> = {}, tenancy: Record<string, unknown> | null = {}) => of(readFor(null, {
    units: [pair[0], { ...pair[1], ...unit }], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, ...(tenancy ? [tenant('2020-01-01', { unitId: 'u2', ...tenancy })] : [])], costItems: [heating('gas', '2025-01', 146000, byMeter), TAX], ...over,
  }))[0]
  assert.equal(beside(parking), 152)
  for (const [name, euros] of [
    ['ohne Anschluss', beside({ noConnection: ['waerme'] })], ['nicht beteiligt', beside({}, { costItems: [heating('gas', '2025-01', 146000, { ...byMeter, participantUnitIds: ['u1'] }), TAX] })],
    ['andere Anlage', beside({}, { heatingPlants: [plant({ units: [{ unitId: 'u1' }] })] })], ['leer', beside({}, {}, null)],
  ] as const) assert.equal(euros, 137, name)
  assert.equal(beside({ participates: false }), 152, 'außerhalb der Abrechnungseinheit')
  assert.equal(beside({}, {}, { heatingModel: 'selfSupply' }), 137, 'der Nachbar heizt selbst')
  for (const [name, unit, over] of [
    ['Stellplatz des Vermieters', parking, {}], ['selbstgenutzt, nicht beteiligt', {}, { costItems: [heating('gas', '2025-01', 146000, { ...byMeter, participantUnitIds: ['u1'] }), TAX] }],
  ] as const) assert.ok((beside({ ...unit, participates: false, selfUsed: true }, over, null) ?? 0) > 0, name)
  // Warmwasser zählt nach Tagen: 13 fehlende sind wenig, im Dezember aber viel Heizzeit.
  const until18 = (target: string) => of(readFor({ '2024-12-31': 0, '2025-12-18': 4800 }, { costItems: [heating('gas', '2025-01', 292000, { ...byMeter, heatingTarget: target }), TAX2] }))
  assert.deepEqual(until18('heating'), [0, 0])
  assert.ok(until18('water').every((x) => x > 140), String(until18('water')))
  // Wer vor der neuen Anlage auszog, dessen Verbrauch zählt trotzdem in ihrer Verteilung: M trüge 203 € statt 174 €.
  const before = (n: Record<string, number> | null) => of(readFor(n, { heatingPlants: [plant({ endsOn: '2025-06-30' }), successor], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2', end: '2025-03-31' })],
    costItems: [heating('g1', '2025-01', 170200), heating('g2', '2025-01', 121800, { ...byMeter, heatingPlantId: 'hp2' }), TAX2] }))[0]
  assert.deepEqual([before(null), before({ '2024-12-31': 0, '2025-03-31': 2000, '2025-12-31': 2000 })], [0, 174])
  // Der Hauptzähler misst den Rest: M trägt nur seinen Verbrauch.
  const house = (over: Record<string, unknown>) => readFor(null, { meters: [...METER, meter('h', null, { scope: 'house' })], readings: [...readings(full), ...readAt('h', { '2024-12-31': 0, '2025-12-31': 10000 })], ...over })
  assert.deepEqual(of(house({})), [152, 0])
  // Er zählt nur, wenn er den ganzen Zeitraum misst und nicht weniger als die Wohnungszähler, und nicht bei einem Teil der Wohnungen.
  const houseReads = (to: string, value: number) => ({ readings: [...readings(full), ...readAt('h', { '2024-12-31': 0, [to]: value })] })
  for (const over of [houseReads('2025-12-27', 10000), houseReads('2025-12-31', 4000), { costItems: [heating('gas', '2025-01', 292000, { ...byMeter, participantUnitIds: ['u1', 'u2'] }), TAX2] }]) assert.deepEqual(of(house(over)), [0, 0], JSON.stringify(over))
  // Hat N Stände bis Juni, rechnet Mietfuchs nicht mit dem Hauptzähler, und M trägt den Rest des Jahres mit.
  assert.deepEqual(of(house({ meters: [...METER, meter('h', null, { scope: 'house' }), meter('w2', 'u2')], readings: [...readings(full), ...readAt('h', { '2024-12-31': 0, '2025-12-31': 10000 }), ...readAt('w2', { '2024-12-31': 0, '2025-06-30': 2915 })] })), [0, 0])
})

test('#1491: Stellplatz mit Fläche, Vormieter der Heizperiode, Warmwasser und Sommertage', () => {
  const of = (s: ComputedSettlement) => s.statements.map((x) => [x.tenancyId, x.suggestedMonthlyCents / 100])
  const full = { '2024-12-31': 0, '2025-12-31': 5000 }
  // Ein Stellplatz oder Lager ohne Zähler nimmt nicht teil, auch mit Fläche. Mit Zähler zählt er wie eine Wohnung.
  for (const kind of ['stellplatz', 'lager']) {
    const units = [pair[0], { ...pair[1], kind, areaM2: 12 }]
    for (const [n, m] of [[null, 274], [{ '2024-12-31': 0 }, 0], [full, 152]] as const) assert.deepEqual(of(readFor(n, { units, tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })] }))[0], ['M', m], `${kind} ${JSON.stringify(n)}`)
    assert.ok(Number(of(readFor(null, { units }))[1]?.[1]) > 0, `${kind}: er selbst`)
  }
  // Heizperiode Juli bis Juni: Der Vormieter V zog am 31.12. aus, und in seiner Wohnung fehlt der Anfangsstand.
  const before = (first: Record<string, number>) => of(settle({
    units: pair, meters: [...METER, { ...METER[0], id: 'w2', name: 'W2', unitId: 'u2' }], heatingPlants: [plant({ periodStartMonth: 7 })],
    readings: [...readings({ '2024-06-30': 0, '2025-06-30': 5000 }), ...readings({ ...first, '2024-12-31': 2000, '2025-06-30': 5000 }).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' }))],
    tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { id: 'V', tenantName: 'V', unitId: 'u2', end: '2024-12-31' }), tenant('2025-01-01', { unitId: 'u2' })],
    costItems: [heating('gas', '2024-07', 292000, { ...byMeter, taxYear: 2025 }), TAX2],
  }))
  assert.deepEqual([before({ '2024-06-30': 0 }), before({})], [[['M', 152], ['N', 156], ['V', 0]], [['M', 0], ['N', 0], ['V', 0]]])
  // Am Warmwasserzähler zählen Tage, auch ohne Angabe des Teils. Enthält die Position Heizung und Warmwasser, darf an beidem nur wenig
  // fehlen, sonst nur an der Heizzeit. Der letzte Stand ist vom 05.06., danach fehlen 87 Tage und 32 ‰ der Heizzeit.
  const summer = (type: string, item: Record<string, unknown>, hotWater: string, last = '2025-06-05') => of(settle({
    units: pair, meters: [{ ...METER[0], type }, { ...METER[0], type, id: 'w2', name: 'W2', unitId: 'u2' }], heatingPlants: [plant({ periodStartMonth: 9, hotWater })],
    readings: [...readings({ '2024-08-31': 0, '2025-08-31': 5000 }), ...readings({ '2024-08-31': 0, [last]: 4800 }).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' }))],
    tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], costItems: [heating('gas', '2024-09', 292000, { key: 'meter', meterType: type, taxYear: 2025, heatingTarget: undefined, ...item }), TAX2],
  })).every(([, x]) => Number(x) > 0)
  assert.deepEqual([
    summer('warmwasser', {}, 'combined'), summer('warmwasser', {}, 'combined', '2025-08-18'), summer('waerme', {}, 'combined'), summer('waerme', {}, 'combined', '2025-08-18'),
    summer('waerme', { heatingTarget: 'heating' }, 'combined'), summer('waerme', {}, 'none'),
  ], [false, true, false, true, true, true])
  // Umgekehrt im Dezember: 13 Tage sind wenig Warmwasser, aber viel Heizzeit.
  const december = (type: string) => of(readFor(null, { meters: [{ ...METER[0], type }, { ...METER[0], type, id: 'w2', unitId: 'u2' }], readings: [...readings(full), ...readings({ '2024-12-31': 0, '2025-12-18': 4800 }).map((x) => ({ ...x, id: `n${x.id}`, meterId: 'w2' }))],
    costItems: [heating('gas', '2025-01', 292000, { key: 'meter', meterType: type, heatingTarget: undefined }), TAX2], heatingPlants: [plant({ hotWater: 'combined' })] })).every(([, x]) => Number(x) > 0)
  assert.deepEqual([december('warmwasser'), december('waerme')], [true, false])
})

test('#1491: Zählertausch als zwei Zähler, zwei Stränge, Zimmer, halb gemessener Nachbar', () => {
  const of = (s: ComputedSettlement) => s.statements.map((x) => x.suggestedMonthlyCents / 100)
  const full = { '2024-12-31': 0, '2025-12-31': 5000 }
  const M = { ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }
  const meter = (id: string, unitId: string | null, over: Record<string, unknown> = {}) => ({ ...METER[0], id, name: id, unitId, ...over })
  const readAt = (id: string, list: Record<string, number>) => readings(list).map((x) => ({ ...x, id: id + x.id, meterId: id }))
  const with2 = (...lists: Record<string, number>[]) => of(readFor(null, { meters: [...METER, ...lists.map((_, i) => meter(`n${i}`, 'u2'))], readings: [...readings(full), ...lists.flatMap((x, i) => readAt(`n${i}`, x))] }))
  // Der neue Zähler schließt an den alten an, oder ein stillgelegter endet vor dem Zeitraum: lückenlos.
  assert.deepEqual(with2({ '2024-12-31': 0, '2025-06-30': 2915 }, { '2025-06-30': 0, '2025-12-31': 2085 }), [152, 152])
  assert.deepEqual(with2({ '2022-12-31': 0, '2023-12-31': 4000 }, full), [152, 152])
  assert.deepEqual(with2({ '2024-12-31': 0, '2025-06-30': 2915 }, { '2025-06-30': 0, '2025-12-27': 2085 }), [152, 152])
  // Zwei Stränge nebeneinander, einer mit Lücke, oder zwischen altem und neuem fehlt der Winter.
  assert.deepEqual(with2(full, { '2024-12-31': 0, '2025-06-30': 2915 }), [0, 0])
  assert.deepEqual(with2({ '2024-12-31': 0, '2025-01-31': 850 }, { '2025-03-31': 0, '2025-12-31': 2800 }), [0, 0])
  // Beide zeigen 0: Das ganze Jahr ist belegt, auch wenn der neue erst im Dezember kam.
  assert.deepEqual(with2({ '2024-12-31': 7, '2025-12-20': 7 }, { '2025-12-20': 0, '2025-12-31': 0 }), [274, 30])
  assert.deepEqual(with2({ '2022-12-31': 0, '2023-12-31': 4000 }, { '2024-12-31': 7, '2025-12-31': 7 }), [274, 30])
  // Ein Zimmer ohne Zähler, und die Position nennt nur die Wohnung.
  const room = [pair[0], { id: 'flat', propertyId: 'objekt-1', name: 'WG', areaM2: 60, participates: false, kind: 'wohnung' }, { id: 'z', propertyId: 'objekt-1', name: 'Z', areaM2: 20, participates: true, parentUnitId: 'flat' }]
  assert.deepEqual(of(readFor(null, { units: room, tenancies: [M, tenant('2020-01-01', { unitId: 'z' })], costItems: [heating('gas', '2025-01', 292000, { ...byMeter, participantUnitIds: ['u1', 'flat'] }), TAX2] })), [0, 0])
  // Hauptzähler, u2 ganz ohne Zähler, u3 nur bis Juni: Der Rest steht beim Vermieter, u1 trägt nur seinen Verbrauch.
  assert.deepEqual(of(readFor(null, {
    units: [...pair, { ...pair[1], id: 'u3', name: 'DG' }], tenancies: [M, tenant('2020-01-01', { unitId: 'u2' }), tenant('2020-01-01', { id: 'O', tenantName: 'O', unitId: 'u3' })],
    meters: [...METER, meter('h', null, { scope: 'house' }), meter('w3', 'u3')], readings: [...readings(full), ...readAt('h', { '2024-12-31': 0, '2025-12-31': 15000 }), ...readAt('w3', { '2024-12-31': 0, '2025-06-30': 2915 })],
    costItems: [heating('gas', '2025-01', 438000, byMeter), { ...TAX2, amountCents: 109500 }],
  })), [152, 0, 0])
})

test('#1491: Nach dem Tausch gelten nur Kosten für Brennstoff als erfasst, eine Wartung nicht; ein fehlender Verbrauch steht vor der Lücke', () => {
  const plants = [plant({ endsOn: '2025-06-30' }), successor]
  const with_ = (...costItems: unknown[]) => settle({ heatingPlants: plants, tenancies: [tenant('2020-01-01')], costItems: [...costItems, TAX] })
  const why = (s: ComputedSettlement) => [s.statements[0]?.suggestedMonthlyCents, s.notices.find((x) => x.code === 'prepayment.no-suggestion')?.text ?? '']
  const care = (over: Record<string, unknown> = {}) => heating('wartung', '2025-01', 12000, { heatingPart: 'operating', ...over })
  for (const [s, reason] of [
    [with_(care(), heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2' })), /für die Zeit bis zum 30\.06\.2025/],
    [with_(heating('g1', '2025-01', 85100), care({ heatingPlantId: 'hp2' })), /für die Zeit ab dem 01\.07\.2025/],
    [with_(heating('g1', '2025-01', 85100), care({ serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })), /für die Zeit ab dem 01\.07\.2025/],
  ] as const) { assert.equal(why(s)[0], 0); assert.match(String(why(s)[1]), reason) }
  assert.ok(Number(why(with_(care(), care({ id: 'w2', heatingPlantId: 'hp2' })))[0]) > 0, 'Brennstoff kommt in keiner Anlage vor')
  // Fehlt beides im selben Zeitraum, nennt der Hinweis zuerst den Verbrauch. In zwei Zeiträumen nennt er die fehlenden Kosten.
  const text = (s: ComputedSettlement) => s.notices.filter((x) => x.code === 'prepayment.no-suggestion').map((x) => x.text).join(' ')
  assert.match(text(readFor({ '2024-12-31': 0 }, { heatingPlants: plants })), /fehlt der abgelesene Verbrauch/)
  const rhythm = { periodStartMonth: 5, periodChanges: ['2026-01'] }
  assert.match(text(readFor(null, { heatingPlants: [plant({ ...rhythm, endsOn: '2025-08-31' }), plant({ ...rhythm, id: 'hp2', replacesPlantId: 'hp1' })], readings: readings({ '2024-04-30': 0, '2025-04-30': 5000 }), costItems: [
    heating('g1', '2024-05', 292000, byMeter), heating('g2', '2025-05', 30000, { serviceFrom: '2025-05-01', serviceTo: '2025-08-31' }), TAX2,
  ] })), /für die Zeit ab dem 01\.09\.2025/)
})

test('#1491: Lösen Zähler einander ab, sind sie für Hochrechnung und Vollständigkeit ein Strang; Versatz und Überlappung am Tausch', () => {
  const J = '2024-12-31', D = '2025-12-31'
  // `works`: von wann bis wann das Gerät eingebaut war, wo es anders abgelesen ist.
  type Run = [share: number, dates: string[], works?: [from: string, to: string], unit?: 'MWh']
  // Beide Wohnungen verbrauchen gleich viel; jeder Zähler von u2 zählt seinen Teil seit seinem ersten Stand.
  const run = (moveIn: string, runs: Run[], type = 'waerme') => {
    // Seit dem 31.12.2024, davor negativ: Ein Zähler von 2023 hat auch 2024 gezählt.
    const size = (from: string, to: string): number => (from > to ? 0 : type === 'waerme' ? 5 * permille(from, to) : (5000 * eachDay(from, to).length) / 365)
    const used = (day: string): number => (day <= J ? size(day, day) - size(day, J) : size('2025-01-01', day))
    const meters = [{ ...METER[0], type }, ...runs.map(([, , , unit], i) => ({ ...METER[0], id: `n${i}`, name: `N${i}`, unitId: 'u2', type, ...(unit ? { unit } : {}) }))]
    const stands = [...readings({ [J]: 0, [D]: used(D) }), ...runs.flatMap(([share, dates, works, unit], i) => dates.map((date) => {
      const at = (day: string): number => used(works && day < works[0] ? works[0] : works && day > works[1] ? works[1] : day)
      return { id: `n${i}${date}`, meterId: `n${i}`, date, value: (share * (at(date) - at(dates[0] ?? date))) / (unit ? 1000 : 1) }
    }))]
    const before = new Date(Date.parse(`${moveIn}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    const s = settle({ units: pair, meters, readings: stands, costItems: [heating('gas', '2025-01', 292000, { key: 'meter', meterType: type, ...(type === 'waerme' ? {} : { heatingTarget: undefined }) }), TAX2],
      tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, ...(moveIn > '2021' ? [{ ...tenant('2020-01-01', { unitId: 'u2' }), id: 'V', tenantName: 'V', end: before }] : []), tenant(moveIn, { unitId: 'u2' })] })
    return ['M', 'N'].map((id) => (s.statements.find((x) => x.tenancyId === id)?.suggestedMonthlyCents ?? -100) / 100)
  }
  const swap = (last: string, first: string, share = 1): Run[] => [[share, [J, last]], [share, [first, D]]]
  // Getauscht am `day`, der alte bis `last` und der neue ab `first` abgelesen: In der Überlappung zählt an jedem Tag nur einer.
  const overlap = (day: string, last: string, first: string): Run[] => [[1, [J, last], [J, day]], [1, [first, D], [day, D]]]
  const right: [name: string, got: number[]][] = [
    ...['2025-10-01', '2025-11-20'].flatMap((moveIn): [string, number[]][] => [
      [`Überlappung im Winter, nur der neue zählt, Einzug ${moveIn}`, run(moveIn, overlap('2025-12-05', '2025-12-19', '2025-12-05'))],
      [`nur der alte zählt, Einzug ${moveIn}`, run(moveIn, overlap('2025-12-05', '2025-12-05', '2025-11-21'))],
      [`Verbrauch auf beiden, Einzug ${moveIn}`, run(moveIn, overlap('2025-12-05', '2025-12-12', '2025-11-28'))],
    ]),
    ['der neue zählt in MWh', run('2025-10-01', [[1, [J, '2025-12-19'], [J, '2025-12-05']], [1, ['2025-12-05', D], ['2025-12-05', D], 'MWh']])],
    ['zwei am selben Tag getauscht, die alten eine Woche später abgelesen', run('2025-11-15', [[0.6, [J, '2025-12-12'], [J, '2025-12-05']], [0.4, [J, '2025-12-12'], [J, '2025-12-05']], [0.6, ['2025-12-05', D]], [0.4, ['2025-12-05', D]]])],
    ['zwei am selben Tag getauscht, der große neue zählt in MWh', run('2025-12-13', [[0.9, [J, '2025-12-08']], [0.1, [J, '2025-12-08']], [0.9, ['2025-11-24', D], ['2025-12-08', D], 'MWh'], [0.1, ['2025-12-08', D]]])],
    ['Warmwasser, der neue neun Tage vor dem Einbau angelegt', run('2025-10-12', overlap('2025-10-04', '2025-10-04', '2025-09-25'), 'warmwasser')],
    ['Warmwasser, der alte neun Tage nach dem Ausbau abgelesen', run('2025-10-01', overlap('2025-10-04', '2025-10-13', '2025-10-04'), 'warmwasser')],
    ['Tausch im Vorjahr, 25 Tage dazwischen', run('2020-01-01', [[1, ['2023-12-31', '2024-11-15']], [1, ['2024-12-10', J, D]]])],
    ['zwei Stränge, Tausche kurz nacheinander', run('2020-01-01', [[0.5, [J, '2025-08-20']], [0.5, [J, '2025-09-16']], [0.5, ['2025-09-03', D]], [0.5, ['2025-09-09', D], ['2025-09-16', D]]])],
    ['Einzug vor dem Tausch', run('2025-04-01', swap('2025-06-30', '2025-06-30'))],
    ['mit Zwischenstand', run('2025-04-01', [[1, [J, '2025-03-31', '2025-06-30']], [1, ['2025-06-30', D]]])],
    ['Tausch im Herbst', run('2025-06-01', swap('2025-09-30', '2025-09-30'))],
    ['zwei Tausche', run('2025-06-01', [[1, [J, '2025-02-28']], [1, ['2025-02-28', '2025-09-30']], [1, ['2025-09-30', D]]])],
    ['Einzug nach dem Tausch', run('2025-10-01', swap('2025-06-30', '2025-06-30'))],
    ['zwei Stränge', run('2025-04-01', [[0.5, [J, D]], [0.5, [J, D]]])],
    ['ein Strang voll, der andere getauscht', run('2025-04-01', [[0.5, [J, D]], ...swap('2025-06-30', '2025-06-30', 0.5)])],
    ['zwei Stränge, beide getauscht, verschieden viel', run('2025-04-01', [...swap('2025-06-30', '2025-06-30', 0.2), ...swap('2025-07-08', '2025-07-08', 0.8)])],
    ['Tausch in einem Zähler', run('2025-04-01', [[1, [J, '2025-06-30', D]]])],
    ['Warmwasser', run('2025-04-01', swap('2025-06-30', '2025-06-30'), 'warmwasser')],
    ['ein Tag Versatz', run('2020-01-01', swap('2025-06-30', '2025-07-01'))],
    ['zehn Tage im Sommer', run('2020-01-01', swap('2025-06-30', '2025-07-10'))],
    ['ein Tag im Januar', run('2020-01-01', swap('2025-01-15', '2025-01-16'))],
    ['Überlappung', run('2020-01-01', swap('2025-06-30', '2025-06-25'))],
    ['Überlappung von 14 Tagen, Einzug davor', run('2025-04-01', swap('2025-06-30', '2025-06-16'))],
    ['neuer Zähler erst nach dem Zeitraum', run('2020-01-01', [[1, [J, '2025-12-29']], [1, ['2026-01-05', '2026-02-05']]])],
    ['neuer Zähler im Februar danach, nur sein Einbaustand', run('2020-01-01', [[1, [J, D]], [1, ['2026-02-15']]])],
    ['stillgelegt, ein einziger Stand Ende 2023', run('2020-01-01', [[1, ['2023-12-31']], [1, [J, D]]])],
    ['erster Stand am 03.01.', run('2020-01-01', [[1, ['2025-01-03', D]]])],
    ['zwei Stränge, jeder schließt an seinen an', run('2020-01-01', [[0.5, [J, '2025-06-20']], [0.5, [J, '2025-06-30']], [0.5, ['2025-06-20', D]], [0.5, ['2025-07-10', D]]])],
    ['neuer Zähler am letzten Tag, nur sein Einbaustand', run('2020-01-01', [[1, [J, D]], [1, [D]]])],
  ]
  for (const [name, got] of right) for (const x of got) assert.ok(Math.abs(x - 152) <= 2, `${name}: ${got.join(' / ')}`)
  const blocked: [name: string, got: number[]][] = [
    ['zehn Tage im Januar', run('2020-01-01', swap('2025-01-10', '2025-01-20'))],
    ['Überlappung von 15 Tagen: zwei Stränge', run('2020-01-01', swap('2025-06-30', '2025-06-15'))],
    ['Lücke am Tausch und am Ende zusammen über der Grenze', run('2020-01-01', [[1, [J, '2025-01-15']], [1, ['2025-01-20', '2025-12-27']]])],
    ['neuer Zähler mit nur einem Stand mitten im Jahr', run('2020-01-01', [[1, [J, '2025-06-30']], [1, ['2025-06-30']]])],
    ['nur ein Zähler, der am letzten Tag beginnt', run('2020-01-01', [[1, [D]]])],
    ['zweiter Strang erst ab der Übergabe abgelesen', run('2025-04-01', [[0.5, [J, D]], [0.5, ['2025-03-31', D]]])],
    ['zwei im Vorjahr beendet, nur einer ersetzt', run('2020-01-01', [[0.5, ['2023-12-31', '2024-11-15']], [0.5, ['2023-12-31', '2024-11-20']], [0.5, ['2024-12-10', D]]])],
    ['stillgelegt gilt nach dem Zeitraum, nicht nach der Mietzeit', run('2025-10-01', [[0.5, ['2023-12-31', J, D]], [0.5, ['2023-12-31', '2024-06-30']]])],
    ['Kurzläufer neben dem Ende des anderen', run('2020-01-01', [[1, [J, D]], [1, ['2025-12-20', '2025-12-28']]])],
    ['vorn und hinten zusammen über der Grenze', run('2020-01-01', [[1, ['2025-01-06', '2025-12-26']]])],
    // Am selben Tag begonnen und nur ein paar Tage abgelesen: ein früher Tausch oder ein vergessener Endstand, in den Daten dasselbe.
    ['der zweite nur bis zum 08.01. abgelesen', run('2020-01-01', [[0.5, [J, D]], [0.5, [J, '2025-01-08']]])],
    ['Tausch in den ersten Tagen, beide ab demselben Tag', run('2020-01-01', overlap('2025-01-05', '2025-01-06', J))],
    ['der zweite Zähler hat nur den Anfangsstand', run('2020-01-01', [[1, [J, D]], [1, [J]]])],
    ['der zweite ist seit Juni davor nicht abgelesen', run('2020-01-01', [[0.5, ['2023-12-31', J, D]], [0.5, ['2023-12-31', '2024-06-30']]])],
    ['der zweite hat keinen Stand', run('2020-01-01', [[1, [J, D]], [1, []]])],
  ]
  for (const [name, got] of blocked) assert.deepEqual(got, [0, 0], name)
  // Auch ob alles abgelesen ist, richtet sich nach dem Verbrauch je Gradtag, beim Warmwasser je Tag. Der große alte zählte schon 2024, der kleine nur im
  // Januar: Je Tag vertauscht sich der Rang, und dem kleinen fehlten vorn und am Tausch zusammen über 40 ‰.
  const seasons: Run[] = [[0.6, ['2023-12-31', J, '2025-01-31']], [0.4, ['2025-01-04', '2025-01-31']], [0.6, ['2025-02-06', D]], [0.4, ['2025-01-31', D]]]
  assert.deepEqual(run('2020-01-01', seasons), [154, 150])
  const water: Run[] = [[0.4, ['2023-12-31', J, '2025-01-31']], [0.6, ['2025-01-04', '2025-01-31']], [0.4, ['2025-02-14', D]], [0.6, ['2025-01-31', D]]]
  assert.ok(run('2020-01-01', water, 'warmwasser').every((x) => Math.abs(x - 152) <= 6), `Warmwasser: ${run('2020-01-01', water, 'warmwasser')}`)
  // Bei zwei Zählern mit demselben ersten Ablesetag nennt der Hinweis den Ausweg für einen echten Tausch, sonst nicht.
  const said = (own: [id: string, dates: string[]][]): string => settle({ units: pair, meters: [...METER, ...own.map(([id]) => ({ ...METER[0], id, name: id, unitId: 'u2' }))],
    readings: [...readings({ [J]: 0, [D]: 5000 }), ...own.flatMap(([id, dates]) => dates.map((date, i) => ({ id: id + date, meterId: id, date, value: i * 100 })))],
    costItems: [heating('gas', '2025-01', 292000, { key: 'meter', meterType: 'waerme' }), TAX2], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })] })
    .notices.filter((n) => n.code === 'prepayment.no-suggestion').map((n) => n.text).join('\n')
  const way = 'Wurde der Zähler getauscht, führen Sie beide Geräte als einen Zähler und kreuzen bei der Ablesung am Tag des Tauschs „Zählerwechsel“ an, oder lassen Sie die Ablesungen des neuen Zählers erst am Einbautag beginnen.'
  assert.ok(said([['alt', [J, '2025-01-06']], ['neu', [J, D]]]).includes(way))
  for (const own of [[['alt', [J, '2025-01-10']], ['neu', ['2025-01-20', D]]], [['a', [J, D]], ['b', [J]]], [['a', [J, '2025-06-30']], ['b', [J, '2025-06-30']]]] as [string, string[]][][]) assert.match(said(own), /fehlt der abgelesene Verbrauch(?!.*getauscht)/)
  // Zwei Stränge am selben Tag getauscht, einer groß, einer klein: Wer wen ablöst, sagt der Verbrauch, nicht die Reihenfolge der Anlage.
  const sameDay: Run[] = [[0.1, [J, '2025-12-06']], [0.9, [J, '2025-12-06'], [J, '2025-12-05']], [0.1, ['2025-12-06', D]], [0.9, ['2025-11-26', D], ['2025-12-05', D]]]
  for (const order of [[0, 1, 2, 3], [1, 0, 2, 3], [0, 1, 3, 2], [3, 2, 1, 0]]) {
    const got = run('2025-10-01', order.flatMap((i) => sameDay[i] ? [sameDay[i]] : []))
    assert.ok(got.every((x) => Math.abs(x - 152) <= 3), `zwei Tausche am selben Tag, Reihenfolge ${order}: ${got}`)
  }
  // Auch wo beiden neuen derselbe alte am ähnlichsten ist, entscheidet nicht die Reihenfolge.
  const contested: Run[] = [[0.1, [J, '2025-12-06']], [0.5, [J, '2025-12-06']], [0.45, ['2025-11-26', D]], [0.9, ['2025-11-26', D], ['2025-12-05', D]]]
  assert.deepEqual(run('2025-10-01', [0, 1, 3, 2].flatMap((i) => contested[i] ? [contested[i]] : [])), run('2025-10-01', contested))
  // In welcher Reihenfolge die Zähler angelegt sind, ist gleich.
  for (const runs of [swap('2025-06-30', '2025-06-30'), [[1, [J, '2025-02-28']], [1, ['2025-02-28', '2025-09-30']], [1, ['2025-09-30', D]]] as Run[], [[0.5, [J, D]], ...swap('2025-01-08', '2025-01-08', 0.5)] as Run[]]) {
    assert.deepEqual(run('2025-04-01', [...runs].reverse()), run('2025-04-01', runs))
  }
})

test('#1491: Am Tausch entscheidet, was die Überlappung berührt, nicht der Verbrauch davor und danach', () => {
  const at = (rows: [string, number][]) => ({ scale: 1, readings: rows.map(([date, value]) => ({ id: date, meterId: 'x', date, value })) as SnapshotReading[] })
  const all = { from: '2025-01-01', to: '2025-12-31' }
  // Der alte zählt bis zum 08.12. und ist am 11.12. abgelesen. Bis zum 30.11. war es ein Zehntel des späteren Verbrauchs.
  const pieces = piecesOf([at([['2024-12-31', 0], ['2025-11-30', 334], ['2025-12-11', 414]]), at([['2025-12-05', 0], ['2025-12-31', 230]])], all, (x) => eachDay(x.from, x.to).length)
  assert.deepEqual(pieces.map((x) => x.of), [{ from: '2025-01-01', to: '2025-11-30' }, { from: '2025-12-01', to: '2025-12-08' }, { from: '2025-12-09', to: '2025-12-31' }])
  // Dasselbe beim neuen: Eingebaut am 08.12., wenig bis zum 20.12., danach das Zehnfache.
  const after = piecesOf([at([['2024-12-31', 0], ['2025-12-11', 342]]), at([['2025-12-05', 0], ['2025-12-20', 12], ['2025-12-31', 122]])], all, (x) => eachDay(x.from, x.to).length)
  assert.deepEqual(after.map((x) => x.of), [{ from: '2025-01-01', to: '2025-12-08' }, { from: '2025-12-09', to: '2025-12-20' }, { from: '2025-12-21', to: '2025-12-31' }])
})

test('#1491: Endeten mehrere Zähler am selben Tag, geht es nach dem Rang im Verbrauch, in jeder Reihenfolge der Anlage', () => {
  type M = [name: string, from: string, to: string, used: number]
  // `size`: ein Wintertag zählt zehn, ein Tag ab April einen.
  const chains = (list: M[], size = (x: { from: string; to: string }) => eachDay(x.from, x.to).length): string[] =>
    strandsOf(list, ([name, from, to, used]) => [[from, 0], [to, used]].map(([date, value]) => ({ id: `${name}${date}`, meterId: name, date, value })) as SnapshotReading[], { scaleOf: () => 1, size })
      .map((x) => x.items.map(([name]) => name).join('')).sort()
  const [J, M, D] = ['2024-12-31', '2025-06-30', '2025-12-31']
  const both = (list: M[], want: string[], size?: (x: { from: string; to: string }) => number): void => {
    for (const order of [list, [...list].reverse()]) assert.deepEqual(chains(order, size), want)
  }
  // Der kleine neue liegt näher am großen alten: Der Rang entscheidet, nicht der Abstand.
  both([['a', J, M, 1810], ['b', J, M, 3620], ['c', M, D, 3500], ['d', M, D, 7360]], ['ac', 'bd'])
  // Der große alte begann früher und steht deshalb vorn.
  both([['a', '2025-02-28', M, 1220], ['b', J, M, 3620], ['c', M, D, 1840], ['d', M, D, 3680]], ['ac', 'bd'])
  // Nur einer hat einen Nachfolger: der ähnlichste.
  both([['a', J, M, 1810], ['b', J, M, 3620], ['c', M, D, 3500]], ['a', 'bc'])
  // Zwei neue für einen alten, am selben Tag begonnen.
  both([['a', J, M, 1810], ['c', M, D, 1840], ['d', M, D, 3680]], ['ac', 'd'])
  both([['a', J, M, 1810], ['c', M, '2025-12-30', 1840], ['d', M, D, 3680]], ['ac', 'd'])
  // Ohne Verbrauch entscheidet, welcher zuerst endete.
  both([['a', J, M, 0], ['c', M, '2025-12-30', 0], ['d', M, D, 0]], ['ac', 'd'])
  // Verglichen wird nach dem Maß der Position: Je Tag zählt a mehr als b, je Gradtag weniger.
  both([['a', J, '2025-04-30', 1200], ['b', '2025-03-31', '2025-04-30', 200], ['c', '2025-04-30', D, 250], ['d', '2025-04-30', D, 500]], ['ac', 'bd'],
    (x) => eachDay(x.from, x.to).reduce((a, day) => a + (day < '2025-04-01' ? 10 : 1), 0))
})

test('#1491: Auch die Frage, ob alles abgelesen ist, paart nach dem Verbrauch in gleicher Einheit; Warmwasser braucht keine Gradtage', () => {
  const [J, D, S] = ['2024-12-31', '2025-12-31', '2025-02-10']
  // `since`: ab wann das Gerät eingebaut ist, wo es früher angelegt wurde.
  const swap = (type: string, own: [id: string, unit: string, share: number, dates: string[], since?: string][], moveIn: string) => { const used = (day: string): number => (type === 'waerme' ? 5 * permille('2025-01-01', day) : 10 * eachDay('2025-01-01', day).length); return settle({ units: pair,
    meters: [{ ...METER[0], type }, ...own.map(([id, unit]) => ({ ...METER[0], id, name: id, unitId: 'u2', type, unit }))],
    readings: [...readings({ [J]: 0, [D]: 5000 }), ...own.flatMap(([id, unit, share, dates, since]) => dates.map((date) => ({ id: id + date, meterId: id, date, value: (share * Math.max(0, used(date) - used(since ?? dates[0] ?? date))) / (unit === 'MWh' ? 1000 : 1) })))],
    costItems: [heating('gas', '2025-01', 292000, { key: 'meter', meterType: type, ...(type === 'waerme' ? {} : { heatingTarget: undefined }) }), TAX2],
    tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant(moveIn, { unitId: 'u2' })] }) }
  // Dem kleinen fehlen drei Tage im Januar, dem großen sieben am Tausch: Jeder für sich bleibt unter der Grenze, vertauscht nicht.
  const s = swap('waerme', [['groß', 'kWh', 0.9, [J, S]], ['klein', 'kWh', 0.1, ['2025-01-03', S]], ['großNeu', 'MWh', 0.9, ['2025-02-17', D]], ['kleinNeu', 'kWh', 0.1, [S, D]]], '2020-01-01')
  assert.ok(s.statements.every((x) => x.suggestedMonthlyCents > 0))
  const water = swap('warmwasser', [['alt', 'kWh', 1, [J, '2025-10-04']], ['neu', 'kWh', 1, ['2025-09-25', D], '2025-10-04']], '2025-10-12')
  assert.ok(water.statements.some((x) => x.suggestionScaling === 'mixed') && !water.legalBasis.values.some((v) => v.id === 'hkv.degree-days'))
  // Ohne Überlappung bleibt es beim Warmwasser bei den Tagen des Mieters.
  const apart = swap('warmwasser', [['alt', 'kWh', 1, [J, '2025-10-20']], ['neu', 'kWh', 1, ['2025-10-22', D]]], '2025-10-12')
  assert.deepEqual(apart.statements.map((x) => x.suggestionScaling), ['none', 'days'])
})

test('Trifft ein Grund mehrere Mieter, steht er einmal da, auch bei Einzug nach der Heizperiode, Tausch und zu wenig Heizzeit', () => {
  const two = (heatingPlants: unknown[], start: string, costItems: unknown[]) => settle({ units: pair, heatingPlants, tenancies: [{ ...tenant(start), id: 'M', tenantName: 'M' }, tenant(start, { unitId: 'u2' })], costItems: [...costItems, TAX] })
    .notices.filter((x) => x.code === 'prepayment.no-suggestion').map((x) => x.text)
  const gas = heating('gas', '2024-07', 146000)
  for (const [name, notes, why] of [
    ['Einzug nach der Heizperiode', two([plant(own7)], '2025-08-01', [gas]), /in dieser Zeit trug der Mieter noch keine Kosten/],
    ['außer Betrieb', two([plant({ endsOn: '2025-06-30' })], '2025-08-01', [heating('gas', '2025-01', 85100)]), /in dieser Zeit trug der Mieter keine Kosten/],
    ['Tausch', two([plant({ endsOn: '2025-06-30' }), plant({ id: 'hp2', replacesPlantId: 'hp1', periodStartMonth: 7 })], '2025-02-01', [heating('gas', '2025-01', 85100)]), /wurde getauscht, und der Mieter trug nur/],
    ['wenige Tage', two([plant(own7)], '2025-06-15', [gas]), /nur 7 von 1\.000/],
  ] as const) {
    assert.equal(notes.length, 1, name)
    assert.match(notes[0] ?? '', /^Für M und N schlägt/, name)
    assert.match(notes[0] ?? '', why, name)
  }
})

test('Wer ausgezogen ist, bekommt weder einen Vorschlag noch einen Hinweis, dass es keinen gibt', () => {
  const s = settle({ tenancies: [tenant('2020-01-01', { end: '2025-12-31' })], costItems: [heating('gas', '2025-01', 146000, byMeter), TAX] })
  assert.deepEqual([statement(s).suggestedMonthlyCents, reason(s)], [0, ''])
})

test('Sind gar keine Heizkosten erfasst, bleibt der Vorschlag, und ein Hinweis sagt, was fehlt', () => {
  const note = (s: ComputedSettlement): string => s.notices.find((x) => x.code === 'prepayment.without-heating')?.text ?? ''
  for (const plantOver of [own7, {}]) assert.match(note(one('2020-01-01', plantOver, null)), /^Der Vorschlag für die neue Vorauszahlung von N enthält keine Heizkosten, denn zur Heizungsanlage von EG sind in der Abrechnung 2025 keine erfasst\. Legen Sie Heizkosten um, .*Legen Sie keine um, ist nichts zu tun\.$/)
  // Zwei Anlagen: Nur die von u2 hat keine Heizkosten. Trägt N welche der anderen, enthält sein Vorschlag Heizkosten.
  const two = (item: Record<string, unknown>) => twoUnits(item, { start: '2020-01-01', plants: [plant({ ...own7, units: [{ unitId: 'u1', heatedAreaM2: null }] }), plant({ ...own7, id: 'hp2', units: [{ unitId: 'u2', heatedAreaM2: null }] })] })
  assert.match(note(two({ participantUnitIds: ['u1'] })), /von N enthält keine Heizkosten, denn zur Heizungsanlage von OG/)
  assert.equal(note(two({})), '')
  // Eine Rechnung über 0 € erfasst nichts. 0 € des Messdienstes an einer Anlage sind erfasst, auch wenn eine zweite Anlage keine hat.
  assert.match(note(one('2020-01-01', {}, { amountCents: 0 })), /enthält keine Heizkosten/)
  assert.equal(note(settle({ units: pair, heatingPlants: [plant(), plant({ id: 'hp2' })], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], costItems: [heating('gas', '2025-01', 146000, { key: 'amounts', tenancyAmounts: { M: 146000, N: 0 } }), TAX] })), '')
  // Nicht, wo Heizkosten stehen, keine Anlage ist, er keine trägt oder es keinen Vorschlag gibt.
  assert.equal(note(one('2020-01-01', own7, {})), '')
  assert.equal(note(settle({ heatingPlants: [], tenancies: [tenant('2020-01-01')], costItems: [TAX] })), '')
  assert.equal(note(one('2020-01-01', own7, null, {}, { heatingModel: 'selfSupply' })), '')
  assert.equal(note(one('2020-01-01', own7, null, {}, { end: '2025-12-31' })), '')
})

test('Ein Zeitraum, der im Vorschlag nicht zählt, zählt auch mit seinem CO₂-Abzug nicht; die Gradtage der Wahl stehen im Rechtsstand', () => {
  // Alte Anlage Juli bis Juni, danach die neue im Kalenderjahr: Es zählt die ganze Heizperiode der alten, 1.460 €.
  const co2 = { heatingPeriodId: 'h', plantId: 'hp2', period: periodKey('2025-01'), method: 'serviceShown', areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null, serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: 30000, serviceUsersTotalCents: 60900, serviceUsersTotalApprox: false, serviceUnitsCount: 1, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [] }
  const snapshot = (statements: unknown[], changeSplit = 'degreeDays') => settle({
    heatingPlants: [plant({ ...own7, endsOn: '2025-06-30', changeSplit }), plant({ id: 'hp2', replacesPlantId: 'hp1', changeSplit, method: 'service' })], tenancies: [tenant('2020-01-01')], co2Statements: statements,
    costItems: [heating('g1', '2024-07', 146000), heating('g2', '2025-01', 60900, { heatingPlantId: 'hp2', key: 'amounts', tenancyAmounts: { N: 60900 }, serviceFrom: '2025-07-01', serviceTo: '2025-12-31' }), TAX],
  })
  const s = snapshot([co2])
  assert.equal(statement(s).rows.find((x) => x.kind === 'co2Relief')?.shareCents, -30000)
  assert.deepEqual([statement(s).suggestedMonthlyCents, statement(snapshot([])).suggestedMonthlyCents], [15200, 15200])
  // Umgekehrt: Zählt das Kalenderjahr der neuen Anlage, zählt auch ihr Abzug, (1.460 - 300 + 365) / 12 = 127 €.
  const both = settle({
    heatingPlants: [plant({ ...own7, endsOn: '2024-12-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1', method: 'service' })], tenancies: [tenant('2020-01-01')], co2Statements: [{ ...co2, serviceUsersTotalCents: 146000 }],
    costItems: [heating('g1', '2024-07', 60900), heating('g2', '2025-01', 146000, { heatingPlantId: 'hp2', key: 'amounts', tenancyAmounts: { N: 146000 } }), TAX],
  })
  assert.deepEqual([statement(both).rows.find((x) => x.kind === 'co2Relief')?.shareCents, statement(both).suggestedMonthlyCents], [-30000, 12700])
  // Lieferungen nach Tagen geteilt: Nur die Wahl zwischen beiden Zeiträumen braucht die Gradtage.
  const delivery = { serviceFrom: undefined, serviceTo: undefined, heatingTarget: 'both' }
  assert.ok(twoPeriods('2020-01-01', delivery, delivery, { heatingPlants: [plant({ periodStartMonth: 5, periodChanges: ['2026-01'], changeSplit: 'time' })] }).legalBasis.values.some((v) => v.id === 'hkv.degree-days'))
})

test('Auch der Abzug nach § 5a zählt nur mit seinem Zeitraum', () => {
  // Alte Anlage Juli 2027 bis Juni 2028, danach die neue nach § 43 GModG im Abrechnungszeitraum Mai bis April: Es zählt die Heizperiode der alten.
  const run = (gridFeeCents: number | null) => half.settle('2028-05', {
    heatingPlants: [half.plant({ id: 'alt', periodStartMonth: 7, endsOn: '2028-06-30', gmodg43InstalledOn: null }), half.plant({ replacesPlantId: 'alt', gmodg43InstalledOn: '2028-07-01' })],
    costItems: [half.item({ id: 'g1', period: periodKey('2027-07'), taxYear: 2028, heatingPlantId: 'alt', fuelDeliveryId: null }), half.item({ id: 'gas', period: periodKey('2028-05') })],
    fuelDeliveries: [half.delivery({ invoiceFrom: '2028-07-01', invoiceTo: '2029-04-30', gridFeeCents, bioCostCents: 0 })],
  })
  assert.ok(half.reliefOf(run(200000), 'ta', 'gmodgRelief') < 0)
  const suggested = (s: ComputedSettlement): number => s.statements.find((x) => x.tenancyId === 'ta')?.suggestedMonthlyCents ?? 0
  // 9.000 € × 300/600 m² / 12 = 375 €.
  assert.deepEqual([suggested(run(null)), suggested(run(200000))], [37500, 37500])
})

test('Zwei Kessel im selben Zeitraum mit einer Lücke dazwischen: kein Vorschlag, der die Lücke mitzählt', () => {
  // hp1 bis 31.03., hp2 mit eigener Heizperiode bis 30.09., hp3 ab 01.10.: Im Kalenderjahr heizen hp1 und hp3 an zwei Spannen.
  const s = settle({
    heatingPlants: [plant({ endsOn: '2025-03-31' }), plant({ id: 'hp2', replacesPlantId: 'hp1', endsOn: '2025-09-30', periodStartMonth: 12 }), plant({ id: 'hp3', replacesPlantId: 'hp2' })], tenancies: [tenant('2020-01-01')],
    costItems: [heating('g1', '2025-01', 65700, { serviceFrom: '2025-01-01', serviceTo: '2025-03-31' }), heating('g3', '2025-01', 52560, { heatingPlantId: 'hp3', serviceFrom: '2025-10-01', serviceTo: '2025-12-31' }), TAX],
  })
  assert.equal(statement(s).suggestedMonthlyCents, 0)
  // N war immer da: Es liegt nicht an seiner Zeit.
  assert.match(reason(s), /wurde getauscht, und ein Teil der Heizkosten dieser Zeit steht in einer anderen Heizperiode\. Daraus/)
})

test('Zimmer: Der Anteil am Zähler der Wohnung wird nach dem Maß aufs Jahr gerechnet, nach dem er auf die Zimmer geht', () => {
  const run = (moveIn: string, roomSplit: string, changeSplit = 'degreeDays') => {
    const n = statement(settle({
      heatingPlants: [plant({ changeSplit })],
      units: [{ id: 'w', propertyId: 'objekt-1', name: 'WG', areaM2: 60, participates: false, kind: 'wohnung' }, { id: 'u1', propertyId: 'objekt-1', name: 'Z1', areaM2: 60, participates: true, parentUnitId: 'w' }],
      meters: METER.map((m) => ({ ...m, unitId: 'w' })), readings: readings({ '2024-12-31': 0, '2025-12-31': 5000 }),
      tenancies: [{ ...tenant('2020-01-01', { end: '2025-09-30' }), id: 'M', tenantName: 'M' }, tenant(moveIn)], costItems: [heating('gas', '2025-01', 146000, { ...byMeter, roomSplit }), TAX],
    }))
    return [n.rows.find((r) => r.costItemId === 'gas')?.shareCents, n.suggestedMonthlyCents]
  }
  // Ab 01.10.: 360 ‰ von 1.460 € sind 525,60 €, 92 von 365 Tagen 368 €; aufs Jahr beides 1.460 €. Vorher nach Fläche 204 €.
  assert.deepEqual(run('2025-10-01', 'area'), [52560, 15200])
  assert.deepEqual(run('2025-10-01', 'area', 'time'), [36800, 15200])
  assert.deepEqual(run('2025-10-01', 'persons'), [36800, 15200])
})

test('Eigene Heizkostenabrechnung: Eine Wohnung ohne Gerät trägt nach Tagen geteilt, also auch aufs Jahr nach Tagen, auch wenn nur die Fläche zählt', () => {
  // C hat keinen Wärmezähler (Durchschnitt je m²), der Wechsel wird nach Tagen geteilt. Fehlt auch der von B, geht die Heizung nur nach Fläche.
  const run = (moveIn: string | null, lost: string[], read: string[] = []) => computeSettlement(selfSnapshot({
    plant: { changeSplit: 'time' }, units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)],
    meters: selfMeters().filter((m) => !lost.includes(m.id)), readings: [...selfReadings(2025).filter((r) => !lost.includes(r.meterId) && r.date !== '2025-09-30'), ...read.map((id) => selfReading(id, '2025-12-19', id === 'wz-c' ? 12000 : 53))],
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
    tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), ...(moveIn ? [selfTenancy('C2', 'c', moveIn, null)] : [selfTenancy('C2', 'c', '2020-01-01', null)])],
  })).statements.find((x) => x.tenancyId === 'C2') ?? assert.fail()
  for (const lost of [['wz-c'], ['wz-c', 'wz-b'], ['wz-a']]) {
    const want = run(null, lost).suggestedMonthlyCents
    assert.ok(want > 3000, String(want))
    for (const moveIn of ['2025-03-01', '2025-07-01', '2025-12-20']) assert.ok(Math.abs(run(moveIn, lost).suggestedMonthlyCents - want) <= 100, `${lost.join()}, ${moveIn}: ${run(moveIn, lost).suggestedMonthlyCents} statt ${want}`)
  }
  // Mit abgelesenem Zähler zum Einzug, aber nur nach Fläche verteilt (A ohne Gerät): Der Verbrauch zählt nicht, also auch nicht die Gradtage.
  assert.ok(Math.abs(run('2025-12-20', ['wz-a'], ['wz-c', 'xw-c']).suggestedMonthlyCents - run(null, ['wz-a']).suggestedMonthlyCents) <= 100)
})

// Zwei gleiche Wohnungen, Gas 2.920 € mit Lieferung im Jahr und Grundsteuer 365 €; N zieht in u2 ein. Mietfuchs teilt die CO₂-Kosten selbst auf:
// 6.000 kg auf 120 m² sind 50 kg/m², also 80 % von 392,70 € beim Vermieter, 314,16 €, davon 157,08 € für N im Jahr.
// Ein Jahr von N: (1.460 + 182,50 - 157,08) / 12 = 123,79 → 124 €.
const ownCo2 = (start: string, extra: unknown[] = [], over: { plant?: Record<string, unknown>, gas?: Record<string, unknown>, more?: Record<string, unknown>, deliveries?: Record<string, unknown>[] } = {}) => settle({
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }, { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true }],
  tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant(start, { unitId: 'u2' })],
  heatingPlants: [plant({ changeSplit: 'time', ...over.plant })],
  costItems: [heating('gas', '2025-01', 292000, { heatingTarget: 'both', fuelDeliveryId: 'd1', ...over.gas }), TAX, ...extra],
  fuelDeliveries: (over.deliveries ?? [{}]).map((x) => ({ id: 'd1', plantId: 'hp1', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-01-01', invoiceTo: '2025-12-31', unitId: null, amountCents: 292000, quantity: null, quantityUnit: null,
    energyKwh: null, gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: 6000, co2CostCents: 39270, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null, ...x })),
  ...over.more,
})
const fee = (cents: number, over: Record<string, unknown> = {}) => heating('gebuehr', '2025-01', cents, { heatingPart: 'operating', heatingTarget: 'both', key: 'amounts', tenancyAmounts: { N: cents }, ...over })

test('#1499: Der CO₂-Abzug der eigenen Aufteilung geht wie der Brennstoff aufs Jahr, auch neben einer Position nach Einzelbeträgen', () => {
  // Die Gebühr geht nach Gradtagen aufs Jahr: ab 1. Juli 417 ‰ → 1 € wird 2,40 € und 5 € werden 12 €, ab 1. Dezember 160 ‰ → 6,25 € und 31,25 €.
  for (const [start, cents, euros] of [
    ['2025-07-01', 0, 124], ['2025-07-01', 100, 124], ['2025-07-01', 500, 125], // 123,99 und 124,79
    ['2025-12-01', 0, 124], ['2025-12-01', 100, 124], ['2025-12-01', 500, 126], // 124,31 und 126,39
    ['2020-01-01', 0, 124], ['2020-01-01', 500, 124], // 124,20
  ] as const) {
    assert.equal(statement(ownCo2(start, cents > 0 ? [fee(cents)] : [])).suggestedMonthlyCents, euros * 100, `Einzug ${start}, Gebühr ${cents}`)
  }
})

test('#1499: Eine Gebühr von 1 Cent ändert den Vorschlag in keiner Mischung', () => {
  const meters = ['u1', 'u2'].map((id) => ({ id: `w-${id}`, propertyId: 'objekt-1', name: id, unitId: id, type: 'waerme', unit: 'kWh' }))
  const read = ['u1', 'u2'].flatMap((id) => ['2024-12-31', '2025-06-30', '2025-12-31'].map((date) => ({ id: `${id}-${date}`, meterId: `w-${id}`, date, value: 1000 * permille('2025-01-01', date) })))
  const second = { gas: { participantUnitIds: ['u2'] }, more: { heatingPlants: [plant({ changeSplit: 'time', units: [{ unitId: 'u2', heatedAreaM2: null }] }), plant({ id: 'hp2', method: 'service', units: [{ unitId: 'u1', heatedAreaM2: null }] })] } }
  for (const [name, extra, over, expected] of [
    ['nach Gradtagen', [], { plant: { changeSplit: 'degreeDays' }, gas: { heatingTarget: 'heating' } }, 12400],
    ['nach Zähler', [], { gas: { key: 'meter', meterType: 'waerme', heatingTarget: 'heating' }, more: { meters, readings: read } }, 12400],
    // Wartung 200 € nach Einheiten: 100 € mehr im Jahr, 132,12 €.
    ['Wartung nach Einheiten', [heating('wartung', '2025-01', 20000, { heatingPart: 'operating', heatingTarget: 'both', key: 'units' })], {}, 13200],
    // Gutschrift 200 € auf den Brennstoff: 100 € weniger im Jahr, der Abzug bleibt nach dem Anteil am Brennstoff die Hälfte, 115,45 €.
    ['Gutschrift', [heating('gutschrift', '2025-01', -20000, { heatingTarget: 'both' })], {}, 11500],
    // Eine zweite Anlage mit Einzelbeträgen für M: N trägt das Gas allein, bei 100 kg/m² gehen 95 % von 392,70 € ab, (2.920 + 182,50 - 373,07) / 12 = 227,45 €.
    ['zweite Anlage beim Messdienst', [heating('messdienst', '2025-01', 120000, { heatingPlantId: 'hp2', heatingTarget: 'both', key: 'amounts', tenancyAmounts: { M: 120000 } })], second, 22700],
  ] as const) {
    const run = (more: unknown[]) => statement(ownCo2('2025-07-01', [...extra, ...more], over as Record<string, never>))
    const [without, withFee] = [run([]), run([fee(1)])]
    assert.ok(without.rows.some((r) => r.kind === 'co2Relief'), name)
    assert.deepEqual([without.suggestedMonthlyCents, withFee.suggestedMonthlyCents], [expected, expected], name)
  }
})

test('#1499: Auch der Abzug nach § 5a geht mit dem Brennstoff aufs Jahr, neben einer Gebühr nach Einzelbeträgen', () => {
  // A trägt die Hälfte von 9.000 €, ab 1. November nach Gradtagen 810 ‰. § 5a gilt ab 01.01.2028, das sind 530 ‰: Netzentgelte 2.000 € × 0,53 / 2 = 530 €,
  // CO₂-Kosten 773,79 € × (0,47 × 60 % + 0,53 × 50 %) = 423,26 €, davon je die Hälfte. (4.500 - 265 - 211,63) / 12 = 335,28 € im Monat.
  const run = (start: string, extra: ReturnType<typeof half.item>[]) => half.settle('2027-05', {
    heatingPlants: [half.plant({ changeSplit: 'degreeDays' })], tenancies: [{ ...half.tenant('ta', 'a'), start }, half.tenant('tb', 'b'), half.tenant('tc', 'c')],
    costItems: [half.item({ id: 'gas', heatingTarget: 'heating' }), ...extra], fuelDeliveries: [half.delivery({ gridFeeCents: 200000, bioCostCents: 0 })],
  })
  // Eine Wartung von 1.200 €, nach Tagen geteilt, ändert am Abzug nichts: 600 € mehr im Jahr, 385,28 €.
  const service = half.item({ id: 'wartung', amountCents: 120000, heatingPart: 'operating', heatingTarget: 'both', fuelDeliveryId: null })
  for (const start of ['2020-01-01', '2027-11-01']) assert.equal(run(start, [service]).statements.find((x) => x.tenancyId === 'ta')?.suggestedMonthlyCents, 38500, `${start}, Wartung`)
  for (const start of ['2020-01-01', '2027-11-01']) for (const extra of [[], [half.item({ id: 'gebuehr', amountCents: 1, key: 'amounts', tenancyAmounts: { ta: 1 }, heatingPart: 'operating', heatingTarget: 'both', fuelDeliveryId: null })]]) {
    const s = run(start, extra)
    assert.ok(half.reliefOf(s, 'ta', 'gmodgRelief') < 0)
    assert.equal(s.statements.find((x) => x.tenancyId === 'ta')?.suggestedMonthlyCents, 33500, `${start}, ${extra.length}`)
  }
})

test('#1499: Bei Etagenheizungen geht der Abzug mit den Positionen der eigenen Wohnung aufs Jahr, auch wenn nur die andere gekennzeichnet ist', () => {
  // Je Wohnung Gas 2.920 € und 100 kg/m²: 95 % von 392,70 € gehen ab, 373,07 €. (2.920 + 182,50 - 373,07) / 12 = 227,45 €.
  const fuel = { key: 'direct', heatingTarget: 'heating' }
  const run = (start: string, own: Record<string, unknown>, extra: unknown[] = []) => {
    const made = ownCo2(start, [heating('gas1', '2025-01', 292000, { ...fuel, directUnitId: 'u1', fuelDeliveryId: 'd9' }), ...extra],
      { plant: { supply: 'perUnit', changeSplit: 'degreeDays' }, gas: { ...fuel, directUnitId: 'u2', ...own }, deliveries: [{ unitId: 'u2' }, { id: 'd9', unitId: 'u1' }] })
    assert.equal(statement(made).rows.some((r) => r.kind === 'co2Relief'), true)
    return statement(made).suggestedMonthlyCents
  }
  for (const start of ['2020-01-01', '2025-07-01', '2025-12-01']) {
    assert.equal(run(start, {}), 22700, `${start}, beide gekennzeichnet`)
    assert.equal(run(start, { fuelDeliveryId: null, heatingPart: undefined }), 22700, `${start}, nur die andere gekennzeichnet`)
    // Der Abzug ist auch nach dem Anteil an der Wartung verteilt, und die geht nach Tagen: 600 € im Jahr dazu, 277,45 €.
    assert.equal(run(start, {}, [heating('wartung', '2025-01', 60000, { heatingPart: 'operating', heatingTarget: 'both', key: 'direct', directUnitId: 'u2' })]), 27700, `${start}, mit Wartung`)
  }
})

test('#1500: Nach einem Kesseltausch schlägt die getrennte Heizkostenabrechnung keinen Teil des Jahres vor', () => {
  const own = { periodStartMonth: 5, separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] }
  const MAY = { startMonth: 5, changes: [] }
  const run = (plantId: string, key: string, plants: unknown[], costItems: unknown[], start = '2020-01-01') => {
    const source = {
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
      tenancies: [tenant(start, { heatingPrepayments: [{ from: '2025-05', monthlyCents: 10000 }] })], costItems, meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: plants,
    } as unknown as Source
    return computeSettlement(heatingSnapshotFor(source, 'objekt-1', plantId, periodOfKey(MAY, periodKey(key)) ?? assert.fail()) ?? assert.fail('keine Anlage'))
  }
  const swap = [plant({ ...own, endsOn: '2025-12-31' }), plant({ ...own, id: 'hp2', replacesPlantId: 'hp1' })]
  const items = [heating('alt', '2025-05', 86000), heating('neu', '2025-05', 60000, { heatingPlantId: 'hp2' }), heating('voll', '2026-05', 146000, { heatingPlantId: 'hp2' })]
  const seen = (s: ComputedSettlement) => [statement(s).totalShareCents, statement(s).suggestedMonthlyCents, statement(s).suggestionScaling]
  // Vorher 72 € und 50 €; zusammen wären es 1.460 € / 12 = 121,67 €. Die Abrechnung selbst bleibt.
  const [before, after] = [run('hp1', '2025-05', swap, items), run('hp2', '2025-05', swap, items)]
  assert.deepEqual([seen(before), seen(after)], [[86000, 0, undefined], [60000, 0, undefined]])
  assert.match(reason(before), /^Für N schlägt Mietfuchs .+ Die Heizungsanlage wurde getauscht\. Diese Heizkostenabrechnung enthält nur die Kosten der Anlage, die vom 01\.05\.2025 bis 31\.12\.2025 heizte\./)
  assert.match(reason(after), /getauscht\. .+ vom 01\.01\.2026 bis 30\.04\.2026 heizte\./)
  // Dann kündigt auch das Anschreiben keine neue Vorauszahlung an, und es gibt nichts in die Staffel zu übernehmen; die nächste Heizperiode wieder.
  const letterCents = (s: ComputedSettlement) => lettersOf(s, {
    settings: { landlordName: 'V', iban: '', paymentDeadlineDays: 30 }, property: { id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null },
    tenancies: [{ id: 'N', end: null, prepayments: [], correspondenceAddress: '' }], installation: {}, propertyTexts: {}, own: {}, asOf: '2027-01-15',
  }).N?.adjustment.newCents
  assert.deepEqual([letterCents(before), letterCents(after), letterCents(run('hp2', '2026-05', swap, items))], [null, null, 12200])
  // Auch für einen Mieter, der erst nach dem Tausch oder kurz davor einzog.
  assert.deepEqual([statement(run('hp2', '2025-05', swap, items, '2026-02-01')).suggestedMonthlyCents, statement(run('hp1', '2025-05', swap, items, '2025-11-01')).suggestedMonthlyCents], [0, 0])
  // Die nächste Heizperiode heizt die neue ganz: 1.460 € / 12 = 121,67 → 122 €. Ebenso ohne Tausch und beim Tausch genau am Ende der Heizperiode.
  assert.deepEqual([seen(run('hp2', '2026-05', swap, items)), reason(run('hp2', '2026-05', swap, items))], [[146000, 12200, 'none'], ''])
  assert.equal(statement(run('hp1', '2025-05', [plant(own)], [heating('alt', '2025-05', 146000)])).suggestedMonthlyCents, 12200)
  assert.equal(statement(run('hp1', '2025-05', [plant({ ...own, endsOn: '2026-04-30' }), swap[1]], [heating('alt', '2025-05', 146000)])).suggestedMonthlyCents, 12200)
  // Ende ohne Nachfolger: auch nur ein Teil des Jahres.
  const ended = run('hp1', '2025-05', [plant({ ...own, endsOn: '2025-12-31' })], items.slice(0, 1))
  assert.equal(statement(ended).suggestedMonthlyCents, 0)
  assert.match(reason(ended), /Die Heizungsanlage ist seit dem 31\.12\.2025 außer Betrieb\./)
  // Auch, wenn sie selbst vor Jahren eine andere ersetzt hat: Dann war es kein Tausch in dieser Heizperiode.
  const later = [plant({ ...own, endsOn: '2020-06-30' }), plant({ ...own, id: 'hp2', replacesPlantId: 'hp1', endsOn: '2025-12-31' })]
  assert.match(reason(run('hp2', '2025-05', later, items.slice(1, 2))), /seit dem 31\.12\.2025 außer Betrieb\./)
  // Was der Vermieter beheben kann, geht vor.
  assert.match(reason(run('hp1', '2025-05', swap, [items[0], heating('mess', '2025-05', 5000, { key: 'amounts', tenancyAmounts: {} })])), /(?:Heizkosten sind noch nicht verteilt|fehlt der Betrag des Messdienstes).+ Auch wenn das behoben ist, gibt es für diese Heizperiode keinen Vorschlag, denn die Anlage heizte darin nicht durchgehend\. [^;]+$/)
  // Die Schlussrechnung einer Anlage, die schon vor der Heizperiode endete.
  const final = run('hp1', '2025-05', [plant({ ...own, endsOn: '2025-04-30' }), swap[1]], items.slice(0, 1))
  assert.equal(statement(final).suggestedMonthlyCents, 0)
  assert.match(reason(final), /getauscht\. Sie heizte in dieser Heizperiode nicht\. Daraus lässt sich nicht auf ein ganzes Jahr schließen\. Den Vorschlag/)
})

test('#1499: Im Rumpf geht der Abzug einer Etagenheizung mit dem Brennstoff aufs Jahr, nicht mit der Wartung', () => {
  const rules = { startMonth: 1, changes: ['2025-07'] }
  const key = periodKey('2025-01')
  const src = (extra: unknown[], co2: number) => ({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }],
    units: ['u1', 'u2'].map((id) => ({ id, propertyId: 'objekt-1', name: id, areaM2: 60, participates: true })),
    tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [plant({ supply: 'perUnit' })], landlordVatStatus: [],
    costItems: [heating('g1', '2025-01', 170000, { key: 'direct', directUnitId: 'u1', fuelDeliveryId: 'd9', serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }), heating('g2', '2025-01', 170000, { key: 'direct', directUnitId: 'u2', fuelDeliveryId: 'd1', serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }), ...extra],
    fuelDeliveries: ['d1', 'd9'].map((id) => ({ id, plantId: 'hp1', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-01-01', invoiceTo: '2025-06-30', unitId: id === 'd1' ? 'u2' : 'u1', amountCents: 170000, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: 6000, co2CostCents: co2, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null })),
  }) as unknown as Source
  const period = periodOfKey(rules, key) ?? assert.fail()
  assert.equal(period.short, true)
  // Januar bis Juni sind 583,04 ‰: 1.700 € werden 2.915,75 €, der Abzug von 373,06 € wird 639,85 €. Die Wartung über 1.700 € gilt ein ganzes Jahr.
  const year = heating('wartung', '2025-01', 170000, { key: 'direct', directUnitId: 'u2', heatingPart: 'operating', heatingTarget: 'both', serviceFrom: '2025-01-01', serviceTo: '2025-12-31' })
  const suggested = (extra: unknown[], co2: number) => statement(computeSettlement(snapshotFor(src(extra, co2), 'objekt-1', period))).suggestedMonthlyCents
  assert.deepEqual([suggested([], 0), suggested([], 39270), suggested([year], 0), suggested([year], 39270)], [24300, 19000, 38500, 33100])
})

test('#1630: Teilt Mietfuchs die CO₂-Kosten nach einem Messdienst auf, geht der Abzug im Rumpf mit dem gekennzeichneten Brennstoff aufs Jahr', () => {
  // Zwei gleiche Wohnungen, Januar bis Juni 2025 (583,04 ‰ der Gradtage), je Mieter 78 € Abzug: 80 % von 195 € CO₂-Kosten, 3.000 kg auf 120 m². Grundsteuer 365 € im Jahr.
  const rules = { startMonth: 1, changes: ['2025-07'] }
  const [short, year] = [{ serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }, { serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }]
  const none = { areaM2: null, serviceEmissionsKg: null, serviceAreaM2: null, serviceKgPerM2: null, serviceLandlordPermille: null, serviceTotalCents: null, serviceLandlordCents: null, serviceUsersTotalCents: null, serviceUsersTotalApprox: false,
    serviceUnitsCount: null, serviceCostItemId: null, serviceSelfLandlordCents: null, serviceFuelGrossCents: null, serviceFuelNetCents: null, reliefs: [] }
  const run = (amounts: boolean, items: readonly [string, number, Record<string, unknown>][]) => {
    const source = {
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: ['u1', 'u2'].map((id) => ({ id, propertyId: 'objekt-1', name: id, areaM2: 60, participates: true })),
      tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], meters: [], readings: [], payments: [], closedSettlements: [], landlordVatStatus: [],
      heatingPlants: [plant({ method: 'service' })], co2Statements: [{ ...none, heatingPeriodId: 'h', plantId: 'hp1', period: periodKey('2025-01'), method: 'selfAfterService' }],
      costItems: [...items.map(([id, cents, over]) => heating(id, '2025-01', cents, { heatingTarget: 'both', key: 'area', ...(amounts ? { key: 'amounts', tenancyAmounts: { M: cents / 2, N: cents / 2 } } : {}), ...over })), TAX],
      fuelDeliveries: [half.delivery({ id: 'd1', plantId: 'hp1', invoiceFrom: '2025-01-01', invoiceTo: '2025-06-30', emissionsKg: 3000, co2CostCents: 19500 })],
    } as unknown as Source
    const st = statement(computeSettlement(snapshotFor(source, 'objekt-1', periodOfKey(rules, periodKey('2025-01')) ?? assert.fail())))
    assert.equal(st.rows.find((r) => r.kind === 'co2Relief')?.shareCents, -7800)
    return st.suggestedMonthlyCents
  }
  const [fuel, operating] = [{ heatingPart: 'fuel' }, { heatingPart: 'operating' }]
  for (const amounts of [false, true]) {
    // (750 - 78) / 0,58304 = 1.152,58 €, mit 182,50 € Grundsteuer durch 12: 111,26 €. Die 700 € Betriebskosten haben keinen Leistungszeitraum und zählen mit 0.
    assert.equal(run(amounts, [['gas', 150000, { ...fuel, ...short }], ['betrieb', 70000, operating]]), 11100, `ohne Zeitraum, ${amounts}`)
    // (1.000 - 78) / 0,58304 + 500 + 182,50 = 2.263,87 €, durch 12: 188,66 €.
    assert.equal(run(amounts, [['gas', 200000, { ...fuel, ...short }], ['betrieb', 100000, { ...operating, ...year }]]), 18900, `ganzes Jahr, ${amounts}`)
    // Ohne gekennzeichneten Brennstoff gibt es wie bisher keinen Vorschlag (#1504).
    assert.equal(run(amounts, [['gas', 200000, { heatingPart: undefined, ...short }], ['betrieb', 100000, { ...operating, ...year }]]), 0, `ohne Kennzeichen, ${amounts}`)
  }
  // Ist nur eine Gutschrift gekennzeichnet, misst sie nichts: wie bisher der Faktor aller Beträge. Betrieb nach Tagen 1.650 × 365/181 = 3.327,35 €, Gutschrift -25 €,
  // Abzug 78 × 3.302,35 / 1.625 = 158,51 €; (3.302,35 - 158,51 + 182,50) / 12 = 277,20 €.
  assert.equal(run(false, [['messdienst', 330000, { ...operating, ...short }], ['gut', -5000, { ...fuel, ...year }]]), 27700)
})

test('#1499: Etagenheizungen nach § 5a: Auch dieser Abzug geht mit den Positionen der eigenen Wohnung aufs Jahr', () => {
  // Je Wohnung Gas 3.000 € und Netzentgelte 1.000 €; § 5a gilt für 530 ‰, davon die Hälfte: 265 €. CO₂-Kosten 1 Cent, damit nur § 5a zählt. Nur die Rechnung von A ist gekennzeichnet.
  const flats = [['a', 'ta'], ['b', 'tb'], ['c', 'tc']] as const
  const run = (start: string) => half.settle('2027-05', {
    heatingPlants: [half.plant({ supply: 'perUnit', changeSplit: 'degreeDays' })], tenancies: flats.map(([unit, id]) => ({ ...half.tenant(id, unit), ...(id === 'tb' ? { start } : {}) })),
    costItems: flats.map(([unit], i) => half.item({ id: `g${unit}`, amountCents: 300000, key: 'direct', directUnitId: unit, heatingTarget: 'heating', ...(i === 0 ? { fuelDeliveryId: 'da' } : { fuelDeliveryId: null, heatingPart: undefined }) })),
    fuelDeliveries: flats.map(([unit]) => half.delivery({ id: `d${unit}`, unitId: unit, gridFeeCents: 100000, bioCostCents: 0, emissionsKg: 8000, co2CostCents: 1 })),
  })
  assert.equal(half.reliefOf(run('2020-01-01'), 'tb', 'gmodgRelief'), -26500)
  // (3.000 - 265) / 12 = 227,92 €
  for (const start of ['2020-01-01', '2027-11-01']) assert.equal(run(start).statements.find((x) => x.tenancyId === 'tb')?.suggestedMonthlyCents, 22800, start)
})

test('#1504: Im Rumpf gibt es keinen Vorschlag, wenn an den Heizkosten des Mieters kein Brennstoff gekennzeichnet ist, auch wenn es die Rechnung der anderen ist', () => {
  const rules = { startMonth: 1, changes: ['2025-07'] }
  const span = { serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  const free = { fuelDeliveryId: null, heatingPart: undefined }
  type Over = { own?: Record<string, unknown>, extra?: unknown[], supply?: string, base?: unknown[], plants?: unknown[], full?: boolean }
  const run = ({ own = {}, extra = [], supply = 'perUnit', base, plants, full = false }: Over) => {
    const periodRules = { ...rules, changes: full ? [] : rules.changes }
    return computeSettlement(snapshotFor({
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules }],
      units: ['u1', 'u2'].map((id) => ({ id, propertyId: 'objekt-1', name: id, areaM2: 60, participates: true })),
      tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: plants ?? [plant({ supply })], landlordVatStatus: [],
      costItems: [...(base ?? [heating('g1', '2025-01', 170000, { key: 'direct', directUnitId: 'u1', fuelDeliveryId: 'd9', ...span }), heating('g2', '2025-01', 170000, { key: 'direct', directUnitId: 'u2', fuelDeliveryId: 'd1', ...span, ...own })]), ...extra],
      fuelDeliveries: plants ? [] : ['d1', 'd9'].map((id) => ({ id, plantId: 'hp1', label: 'Gas', invoiceDate: null, deliveredAt: null, invoiceFrom: '2025-01-01', invoiceTo: '2025-06-30', unitId: id === 'd1' ? 'u2' : 'u1', amountCents: 170000, quantity: null, quantityUnit: null, energyKwh: null, gasBasis: null, heatingValue: null, fuelGrade: null, emissionsKg: 6000, co2CostCents: 39270, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: true, parts: [], creditNoteKind: null })),
    } as unknown as Source, 'objekt-1', periodOfKey(periodRules, periodKey('2025-01')) ?? assert.fail()))
  }
  const both = (s: ComputedSettlement) => ['M', 'N'].map((id) => s.statements.find((x) => x.tenancyId === id)?.suggestedMonthlyCents)
  // Alles gekennzeichnet: 190 € für beide. Fehlt es nur bei N, ging sein Gas nach Tagen aufs Jahr (223 €); M behält seinen Betrag.
  assert.deepEqual([both(run({})), reason(run({}))], [[19000, 19000], ''])
  const open = run({ own: free })
  assert.deepEqual(both(open), [19000, 0])
  assert.match(reason(open), /^Für N schlägt Mietfuchs .+„g2“.+keine Rechnung als Brennstoff gekennzeichnet.+Kennzeichnen Sie .+ „Brennstoff\/Energie“/)
  // Eine gekennzeichnete Gutschrift ist kein Verbrauch, weder bei der Wohnung noch bei einer zentralen Heizung.
  const credit = heating('gut', '2025-01', -5000, { key: 'direct', directUnitId: 'u2', ...span })
  assert.deepEqual(both(run({ own: free, extra: [credit] })), [19000, 0])
  const central = [heating('z', '2025-01', 340000, { ...free, ...span }), heating('gut', '2025-01', -5000, span)]
  assert.deepEqual(both(run({ supply: 'central', base: central })), [0, 0])
  // Zwei zentrale Anlagen, nur eine gekennzeichnet: Auch das Gas der anderen ging nach Tagen aufs Jahr.
  const two = [plant({ units: [{ unitId: 'u1', heatedAreaM2: null }] }), plant({ id: 'hp2', units: [{ unitId: 'u2', heatedAreaM2: null }] })]
  const twoItems = (part: Record<string, unknown>) => [heating('z1', '2025-01', 170000, { ...span, participantUnitIds: ['u1'] }), heating('z2', '2025-01', 170000, { ...span, heatingPlantId: 'hp2', participantUnitIds: ['u2'], ...part })]
  assert.deepEqual(both(run({ plants: two, base: twoItems({}) })), [24300, 24300])
  assert.deepEqual(both(run({ plants: two, base: twoItems(free) })), [24300, 0])
  // Neben dem gekennzeichneten Gas darf eine Position ohne Angabe stehen, und eine Heizposition ohne Anlage braucht keine.
  const service = { ...free, serviceFrom: '2025-01-01', serviceTo: '2025-12-31' }
  assert.ok((both(run({ extra: [heating('w', '2025-01', 12000, { key: 'direct', directUnitId: 'u2', ...service })] }))[1] ?? 0) > 19000)
  assert.ok((both(run({ extra: [heating('kamin', '2025-01', 12000, { heatingPlantId: null, ...service })] }))[1] ?? 0) > 19000)
  // Trägt er nur eine Wartung ohne Angabe, ist „Brennstoff/Energie“ falsch: Der Hinweis nennt auch „Betrieb“, und damit steht der Vorschlag wieder da.
  const upkeep = (part: Record<string, unknown>) => run({ base: [heating('g1', '2025-01', 170000, { key: 'direct', directUnitId: 'u1', fuelDeliveryId: 'd9', ...span }), position('steuer', '2025-01', 36500, span),
    heating('wartung', '2025-01', 12000, { key: 'direct', directUnitId: 'u2', ...service, ...part })] })
  assert.equal(both(upkeep({}))[1], 0)
  assert.match(reason(upkeep({})), /Bei einer Wartung .+ „Betrieb, Wartung, Strom der Heizung“/)
  assert.ok((both(upkeep({ heatingPart: 'operating' }))[1] ?? 0) > 0)
  // Ein volles Jahr rechnet nichts hoch: unverändert.
  assert.ok((both(run({ own: free, full: true }))[1] ?? 0) > 0)
})

// #1551: Januar bis Juni, zwei Wohnungen zu je 60 m², eine zentrale Heizung. 3.300 € Gas ohne Angabe, 100 € als Brennstoff gekennzeichnet.
// Von Hand, je Mieter die Hälfte: Januar bis Juni sind 170 + 150 + 130 + 80 + 40 + 40 × 30/92 = 583,04 ‰ der Gradtage.
// - Wie gerechnet wird (Position ohne Angabe nach Tagen, wie eine Wartung): 1.650 € × 365/181 + 50 € / 0,58304 = 3.327,35 + 85,76
//   = 3.413,11 € im Jahr, also 284 € im Monat.
// - Wäre alles Brennstoff: 1.700 € / 0,58304 = 2.915,75 € im Jahr, also 243 € im Monat.
// Ob „gas“ Brennstoff ist, weiß Mietfuchs nicht (#1504: Es kann auch eine Wartung sein). Der Betrag bleibt deshalb, und ein Hinweis nennt
// die Position und den Weg; mit der Angabe stimmt der Vorschlag.
test('#1551: Im Rumpf steht neben gekennzeichnetem Brennstoff eine Heizposition ohne Angabe: Der Vorschlag bleibt, ein Hinweis nennt sie und den Weg', () => {
  const rules = { startMonth: 1, changes: ['2025-07'] }
  const span = { serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  const free = { heatingPart: undefined }
  type Over = { items: unknown[], full?: boolean, tenancies?: unknown[], plants?: unknown[] }
  const run = ({ items, full = false, tenancies, plants }: Over) => {
    const periodRules = { ...rules, changes: full ? [] : rules.changes }
    return computeSettlement(snapshotFor({
      properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules }],
      units: ['u1', 'u2'].map((id) => ({ id, propertyId: 'objekt-1', name: id, areaM2: 60, participates: true })),
      tenancies: tenancies ?? [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M' }, tenant('2020-01-01', { unitId: 'u2' })], meters: [], readings: [], payments: [], closedSettlements: [],
      heatingPlants: plants ?? [plant()], landlordVatStatus: [], costItems: items, fuelDeliveries: [],
    } as unknown as Source, 'objekt-1', periodOfKey(periodRules, periodKey('2025-01')) ?? assert.fail()))
  }
  const both = (s: ComputedSettlement) => ['M', 'N'].map((id) => s.statements.find((x) => x.tenancyId === id)?.suggestedMonthlyCents)
  const assumed = (s: ComputedSettlement) => s.notices.filter((n) => n.code === 'prepayment.heating-part-assumed')
  const gas = (over: Record<string, unknown> = {}) => heating('gas', '2025-01', 330000, { ...span, ...over })
  const marked = heating('abschlag', '2025-01', 10000, span)

  const partly = run({ items: [gas(free), marked] })
  assert.deepEqual(both(partly), [28400, 28400])
  assert.equal(reason(partly), '')
  const [hint, ...more] = assumed(partly)
  assert.equal(more.length, 0)
  assert.equal(hint?.level, 'hint')
  assert.deepEqual(hint?.subject, { kind: 'costItem', id: 'gas' })
  assert.match(hint?.text ?? '', /^„gas“ \(3\.300,00 €\) .+keine Angabe, ob es Brennstoff ist.+M und N.+nach Tagen.+„Weitere Angaben“.+„Teil der Heizkosten“.+„Brennstoff\/Energie“.+„Betrieb, Wartung, Strom der Heizung“/)
  // Mit der Angabe: 243 € als Brennstoff, und der Hinweis ist weg. Als Betrieb gekennzeichnet bleibt der Betrag, ohne Hinweis.
  const fuel = run({ items: [gas(), marked] })
  assert.deepEqual([both(fuel), assumed(fuel).length, reason(fuel)], [[24300, 24300], 0, ''])
  const upkeep = run({ items: [gas({ heatingPart: 'operating' }), marked] })
  assert.deepEqual([both(upkeep), assumed(upkeep).length], [[28400, 28400], 0])

  // Umkehrfälle: Nichts gekennzeichnet bleibt „kein Vorschlag“ (#1504), ohne zweiten Hinweis.
  const none = run({ items: [gas(free), heating('abschlag', '2025-01', 10000, { ...span, ...free })] })
  assert.deepEqual([both(none), assumed(none).length], [[0, 0], 0])
  assert.notEqual(reason(none), '')
  // Ein volles Jahr rechnet nichts hoch: kein Hinweis.
  const year = run({ items: [gas(free), marked], full: true })
  assert.equal(assumed(year).length, 0)
  assert.ok((both(year)[0] ?? 0) > 0)
  // Eine Gutschrift oder eine Position über 0 € ohne Angabe ändert nichts Unsicheres am Vorschlag.
  assert.equal(assumed(run({ items: [gas(), marked, heating('gutschrift', '2025-01', -5000, { ...span, ...free })] })).length, 0)
  // Eine Heizposition ohne Anlage hat die Angabe nicht.
  assert.equal(assumed(run({ items: [gas(), heating('kamin', '2025-01', 12000, { heatingPlantId: null, ...span, ...free })] })).length, 0)
  // Wer ausgezogen ist, bekommt keinen Vorschlag: Der Hinweis nennt nur den, der einen bekommt.
  const left = run({ items: [gas(free), marked], tenancies: [{ ...tenant('2020-01-01'), id: 'M', tenantName: 'M', end: '2025-06-30' }, tenant('2020-01-01', { unitId: 'u2' })] })
  assert.equal(both(left)[1], 28400)
  assert.match(assumed(left)[0]?.text ?? '', /Vorauszahlung von N rechnet/)
  // Fehlt auch der Leistungszeitraum, rechnet nichts den Betrag nach Tagen hoch: Er zählt mit 0 €. Von Hand: 3.300 € Gas je zur Hälfte,
  // 1.650 € / 0,58304 = 2.830,00 € im Jahr, 236 € im Monat, mit und ohne die Position über 3.000 €.
  const undated = { serviceFrom: undefined, serviceTo: undefined }
  assert.deepEqual(both(run({ items: [gas()] })), [23600, 23600])
  const neither = run({ items: [gas(), heating('rest', '2025-01', 300000, { ...undated, ...free })] })
  assert.deepEqual([both(neither), assumed(neither).length], [[23600, 23600], 1])
  assert.match(assumed(neither)[0]?.text ?? '', /^An „rest“ \(3\.000,00 €\) fehlen die Angabe, ob es Brennstoff ist, und der Leistungszeitraum\..+M und N.+nicht enthalten.+zu niedrig.+„Teil der Heizkosten“.+Leistungszeitraum/)
  assert.doesNotMatch(assumed(neither)[0]?.text ?? '', /nach Tagen/)
  // Ebenso eine gekennzeichnete Wartung ohne Leistungszeitraum, samt einer datierten derselben Art; mit beiden Zeiträumen zählen sie.
  const upkeepItems = (over: Record<string, unknown>) => [gas(), heating('wartung', '2025-01', 300000, { heatingPart: 'operating', ...over }), heating('strom', '2025-01', 10000, { heatingPart: 'operating', ...span })]
  const marked2 = run({ items: upkeepItems(undated) })
  assert.deepEqual([both(marked2), assumed(marked2).map((n) => n.subject)], [[23600, 23600], [{ kind: 'costItem', id: 'wartung' }]])
  assert.match(assumed(marked2)[0]?.text ?? '', /^An „wartung“ \(3\.000,00 €\) fehlt der Leistungszeitraum\..+nicht enthalten.+„strom“/)
  assert.doesNotMatch(assumed(marked2)[0]?.text ?? '', /ob es Brennstoff ist/)
  const dated = run({ items: upkeepItems(span) })
  assert.equal(assumed(dated).length, 0)
  assert.ok((both(dated)[0] ?? 0) > 23600)
  // Zwei Positionen ohne Angabe: je Position ein Hinweis.
  assert.deepEqual(assumed(run({ items: [gas(free), marked, heating('wartung', '2025-01', 12000, { ...span, ...free })] })).map((n) => n.subject), [{ kind: 'costItem', id: 'gas' }, { kind: 'costItem', id: 'wartung' }])
})

// Rumpf Januar bis Juni 2025 (583,04 ‰ der Gradtage, 181 Tage) und das volle Jahr, zwei Wohnungen mit 60 und 40 m².
const twoFlats = (short: boolean, plants: unknown[], costItems: unknown[], over: Record<string, unknown> = {}): ComputedSettlement => {
  const periodRules = { startMonth: 1, changes: short ? ['2025-07'] : [] }
  return computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules }], units: [['u1', 60], ['u2', 40]].map(([id, areaM2]) => ({ id, propertyId: 'objekt-1', name: id, areaM2, participates: true })),
    tenancies: [tenant('2020-01-01'), { ...tenant('2020-01-01', { unitId: 'u2' }), id: 'M', tenantName: 'M' }], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: plants, landlordVatStatus: [], costItems, fuelDeliveries: [], ...over,
  } as unknown as Source, 'objekt-1', periodOfKey(periodRules, periodKey('2025-01')) ?? assert.fail()))
}
const euros = (s: ComputedSettlement): number[] => ['N', 'M'].map((id) => (s.statements.find((x) => x.tenancyId === id)?.suggestedMonthlyCents ?? assert.fail(id)) / 100)
const partHints = (s: ComputedSettlement): unknown[] => s.notices.filter((n) => n.code === 'prepayment.heating-part-assumed').map((n) => n.subject?.kind === 'costItem' && n.subject.id)

test('#1571: Nach einem Kesseltausch im Rumpf gilt für Positionen ohne Leistungszeitraum das Vorjahr, sonst zählen sie nicht, wie ohne Tausch', () => {
  const swap = [plant({ energy: 'oil', endsOn: '2025-03-15' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })]
  const gas = heating('gas', '2025-01', 30000, { heatingPlantId: 'hp2', serviceFrom: '2025-03-16', serviceTo: '2025-06-30' })
  const [oil, before] = [heating('oel', '2025-01', 300000), heating('oel24', '2024-01', 240000)]
  // 2.400 € im Vorjahr: 1.440 und 960 €. Hochgerechnet aus der Lieferung wären es 283 und 189 €.
  assert.deepEqual(euros(twoFlats(true, swap, [before, oil, gas])), [120, 80])
  assert.deepEqual(euros(twoFlats(true, [plant({ energy: 'oil' })], [before, oil])), [120, 80])
  // Ohne Vorjahr folgt aus der Lieferung nichts.
  const none = twoFlats(true, swap, [oil, gas])
  assert.deepEqual(euros(none), [0, 0])
  assert.match(reason(none), /„oel“ ist eine Lieferung ohne Leistungszeitraum/)
  // Mit Zeitraum: (1.000 + 300) / 0,58304 = 2.229,69 € → 111 und 74 €. Wartung, Messdienst und eine Position ohne Angabe zählen dann mit 0 € und Hinweis.
  const dated = heating('oel', '2025-01', 100000, { serviceFrom: '2025-01-01', serviceTo: '2025-03-15' })
  assert.deepEqual(euros(twoFlats(true, swap, [dated, gas])), [111, 74])
  for (const heatingPart of ['operating', 'metering', undefined]) for (const plants of [swap, [plant()]]) {
    const on = plants.length > 1 ? {} : { heatingPlantId: 'hp1' }
    const run = (...more: unknown[]) => twoFlats(true, plants, [dated, { ...gas, ...on }, heating('rest', '2025-01', 60000, { heatingPart }), ...more])
    assert.deepEqual([euros(run()), partHints(run())], [[111, 74], ['rest']], `${heatingPart}, ${plants.length} Anlagen`)
    // Im Vorjahr 240 €: 12 und 8 € im Monat dazu. Mit der Angabe ist dann nichts mehr zu tun.
    const known = run(heating('rest', '2024-01', 24000, { heatingPart }))
    assert.deepEqual([euros(known), partHints(known)], [[123, 82], heatingPart ? [] : ['rest']], `${heatingPart}, ${plants.length} Anlagen, mit Vorjahr`)
  }
  // Mit Zeitraum, aber ohne Angabe geht eine Position nach Tagen aufs Jahr, und der Hinweis nennt sie: 181 € sind 365 €.
  const open = twoFlats(true, swap, [dated, gas, heating('rest', '2025-01', 18100, { heatingPart: undefined, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' })])
  assert.deepEqual([euros(open), partHints(open)], [[130, 86], ['rest']])
})

test('#1571: Eigene Heizperiode, Tausch im Rumpf: Es gilt das Vorjahr der alten Anlage, und nur ein ganzes', () => {
  // Heizperiode Januar bis Juni 2025, danach Juli bis Juni: Lieferung ohne Zeitraum, im Vorjahr 1.460 €. (1.460 + 365) / 12 → 152 €.
  const rhythm = { periodStartMonth: 1, periodChanges: ['2025-07'], energy: 'oil' }
  const run = (endsOn: string, costItems: readonly unknown[]) => settle({ heatingPlants: [plant({ ...rhythm, endsOn }), plant({ id: 'hp2', ...rhythm, replacesPlantId: 'hp1' })], tenancies: [tenant('2020-01-01')], costItems: [...costItems, TAX] })
  const last = heating('alt24', '2024-01', 146000)
  const [old, next] = [heating('alt', '2025-01', 100000), heating('neu', '2025-01', 300000, { heatingPlantId: 'hp2' })]
  for (const [endsOn, items] of [['2025-03-15', [old, next]], ['2024-12-31', [next]]] as const) {
    assert.equal(statement(run(endsOn, [last, ...items])).suggestedMonthlyCents, 15200, endsOn)
    assert.equal(statement(run(endsOn, items)).suggestedMonthlyCents, 0, `${endsOn}, ohne Vorjahr`)
  }
  // Heizte im Vorjahr schon die neue, und nur ihre Kosten stehen darin, ist es kein Jahr; mit denen der alten schon.
  const half = heating('neu24', '2024-01', 60000, { heatingPlantId: 'hp2' })
  assert.equal(statement(run('2024-06-30', [half, next])).suggestedMonthlyCents, 0)
  assert.match(reason(run('2024-06-30', [half, next])), /„neu“ ist eine Lieferung ohne Leistungszeitraum/)
  assert.equal(statement(run('2024-06-30', [half, { ...last, amountCents: 86000 }, next])).suggestedMonthlyCents, 15200)
  // Beide Anlagen rechnen im Kalenderjahr ab: ebenso.
  const calendar = (items: unknown[]) => twoFlats(true, [plant({ energy: 'oil', endsOn: '2024-06-30' }), plant({ id: 'hp2', energy: 'oil', replacesPlantId: 'hp1' })], items)
  assert.deepEqual([euros(calendar([half, next])), euros(calendar([half, { ...last, amountCents: 86000 }, next]))], [[0, 0], [73, 49]])
})

test('#1571: Zwei Tausche im Vorjahr: Der Vorschlag steht mit eigener Heizperiode wie im Kalenderjahr da', () => {
  const FUEL = { heatingPart: 'fuel', heatingTarget: 'heating' }
  const run = (own: Record<string, unknown>, now: string, spring = 40000) => twoFlats(true, [plant({ ...own, endsOn: '2024-06-30' }), plant({ ...own, id: 'hp2', endsOn: '2024-12-31', replacesPlantId: 'hp1' }), plant({ ...own, id: 'hp3', replacesPlantId: 'hp2' })],
    [heating('alt', '2024-01', spring, FUEL), heating('mitte', '2024-01', 50000, { ...FUEL, heatingPlantId: 'hp2' }), heating('neu', '2025-01', 100000, { ...FUEL, heatingPlantId: now })])
  for (const own of [{}, { periodStartMonth: 1, periodChanges: ['2025-07'] }]) {
    const s = run(own, 'hp3')
    assert.deepEqual([euros(s), reason(s)], [[45, 30], ''], JSON.stringify(own))
  }
  // Fehlen im Zeitraum die Kosten der letzten Anlage, gibt es weiter keinen.
  const s = run({ periodStartMonth: 1, periodChanges: ['2025-07'] }, 'hp2')
  assert.deepEqual(euros(s), [0, 0])
})

test('#1551: Zwei Heizungen im Rumpf, eine mit eigener Heizperiode: Die Wartung ohne Leistungszeitraum an der anderen bleibt genannt', () => {
  const span = { serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  const fuel = { heatingPart: 'fuel', heatingTarget: 'heating', ...span }
  const run = (upkeep: Record<string, unknown>) => twoFlats(true, [plant(), plant({ id: 'hp2', periodStartMonth: 1, periodChanges: ['2025-07'] })],
    [heating('oel', '2025-01', 80000, fuel), heating('wartung', '2025-01', 12000, { heatingPart: 'operating', ...upkeep }), heating('gas', '2025-01', 60000, { ...fuel, heatingPlantId: 'hp2' })])
  assert.deepEqual([partHints(run({})), partHints(run(span))], [['wartung'], []])
  // Ohne die Wartung im Vorschlag: 1.400 € für 583,04 ‰ sind 2.401 € im Jahr.
  assert.deepEqual(euros(run({})), [120, 80])
})

test('#1572: Zwei Heizanlagen im Rumpf: Das Vorjahr ersetzt nur den Brennstoff der Anlage, der der Leistungszeitraum fehlt', () => {
  const plants = [plant({ energy: 'oil' }), plant({ id: 'hp2', energy: 'pellets' })]
  const pellets = { heatingPlantId: 'hp2' }
  const span = { serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }
  const before = [heating('oel24', '2024-01', 200000), heating('pellets24', '2024-01', 120000, pellets)]
  const row = (plantId: string, openingQuantity: number, openingCostCents: number, closingQuantity: number) => ({ plantId, period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: plantId === 'hp1' ? 'l' : 'kg', openingQuantity, openingCostCents, openingEmissionsKg: 0, openingCo2Cents: 0,
    openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity, closingMeasuredOn: '2025-06-30' })
  // Verbraucht sind Pellets für 1 + 1.000 - 300 = 701 €, im Jahr 1.202,32 €; Öl 1.166,60 €, im Jahr 2.000,89 € oder die 2.000 € des Vorjahrs.
  const tank = { heatingPeriodRows: [row('hp2', 2000, 100000, 600)] }
  const run = (oil: Record<string, unknown>, pellet: unknown, over: Record<string, unknown> = {}, prior = before) => euros(twoFlats(true, plants, [...prior, heating('oel25', '2025-01', 116660, oil), pellet], over))
  assert.deepEqual(run({}, heating('pellets25', '2025-01', 100, pellets), tank), [160, 107], 'Öl ohne Zeitraum, Pellets gemessen')
  assert.deepEqual(run(span, heating('pellets25', '2025-01', 100, pellets), tank), [160, 107], 'Öl mit Zeitraum, Pellets gemessen')
  assert.deepEqual(run({}, heating('pellets25', '2025-01', 70100, { ...pellets, ...span })), [160, 107], 'Öl ohne Zeitraum, Pellets mit')
  assert.deepEqual(run({}, heating('pellets25', '2025-01', 70100, pellets)), [160, 107], 'beide ohne Zeitraum')
  // Beide gemessen: Öl 1.000 + 1.166,60 = 2.166,60 €, zusammen 2.867,60 € / 0,58304 = 4.918,36 €, davon 60 % → 246 €.
  assert.deepEqual(run({}, heating('pellets25', '2025-01', 100, pellets), { heatingPeriodRows: [...tank.heatingPeriodRows, row('hp1', 1000, 100000, 0)] }, before)[0], 246)
  // Hat das Öl kein Vorjahr, steht das der Pellets nicht dafür ein.
  assert.deepEqual(run({}, heating('pellets25', '2025-01', 70100, { ...pellets, ...span }), {}, before.slice(1)), [0, 0], 'nur Pellets im Vorjahr')
})

test('Zwei Anlagen, von denen eine im Rumpf ohne eingetragenen Nachfolger endet: Das Vorjahr und die Hochrechnung zählen nie beide (#1572)', () => {
  // 2.400 € Öl im Vorjahr; das Gas ab 16.03. ist dieselbe Heizung, auch wenn der Verweis auf die alte Anlage fehlt.
  const plants = [plant({ energy: 'oil', endsOn: '2025-03-15' }), plant({ id: 'hp2' })]
  const s = twoFlats(true, plants, [heating('oel24', '2024-01', 240000), heating('oel', '2025-01', 300000), heating('gas', '2025-01', 30000, { heatingPlantId: 'hp2', serviceFrom: '2025-03-16', serviceTo: '2025-06-30' })])
  assert.deepEqual(euros(s), [120, 80])
  // Brennt die andere nur aus dem Tank, steckt ihr Verbrauch schon in der Hochrechnung: kein Vorschlag statt beidem.
  const tank = twoFlats(true, plants.map((p) => (p.id === 'hp2' ? { ...p, energy: 'pellets' } : p)), [heating('oel24', '2024-01', 240000), heating('pellets24', '2024-01', 1000, { heatingPlantId: 'hp2' }), heating('oel', '2025-01', 300000)], { heatingPeriodRows: [{
    plantId: 'hp2', period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'kg', openingQuantity: 2000, openingCostCents: 100000, openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false, openingAlreadySettled: false, closingQuantity: 600, closingMeasuredOn: '2025-06-30' }] })
  assert.deepEqual(euros(tank), [0, 0])
  assert.notEqual(reason(tank), '')
})

test('Vorjahr ohne Heizanlage: Bei einer Heizung gehört es zu ihr, bei zweien ohne Leistungszeitraum steht seine Summe für beide (#1571, #1572)', () => {
  const none = { heatingPlantId: undefined }
  const [now, last] = [heating('a', '2025-01', 100000), heating('v', '2024-01', 90000, none)]
  assert.deepEqual(euros(twoFlats(true, [plant()], [now, last])), [45, 30])
  assert.deepEqual(euros(twoFlats(true, [plant()], [{ ...now, ...none }, { ...last, heatingPlantId: 'hp1' }])), [45, 30])
  const swap = [plant({ endsOn: '2025-03-15' }), plant({ id: 'hp2', replacesPlantId: 'hp1' })]
  assert.deepEqual(euros(twoFlats(true, swap, [now, last])), [0, 0], 'nach dem Tausch fehlen Kosten (#1485)')
  assert.deepEqual(euros(twoFlats(true, swap, [now, heating('b', '2025-01', 50000, { heatingPlantId: 'hp2' }), last])), [45, 30])
  const two = [plant(), plant({ id: 'hp2' })]
  const second = heating('b', '2025-01', 50000, { heatingPlantId: 'hp2' })
  assert.deepEqual(euros(twoFlats(true, two, [{ ...now, amountCents: 50000 }, second, last])), [45, 30])
  // Eine mit Zeitraum: Die Summe des Vorjahrs enthält auch sie.
  assert.deepEqual(euros(twoFlats(true, two, [now, { ...second, serviceFrom: '2025-01-01', serviceTo: '2025-06-30' }, last])), [45, 30])
  // Eine Lieferung ohne Anlage, und im Vorjahr steht nur die eine Heizung: Die Kosten der anderen fehlten.
  assert.deepEqual(euros(twoFlats(true, two, [{ ...now, ...none }, second, { ...last, heatingPlantId: 'hp1' }])), [0, 0])
})

test('Halbes Vorjahr nach dem Tausch: Eine Wartung der alten Anlage macht es nicht ganz, wenige fehlende Tage schon (#1571)', () => {
  const run = (endsOn: string, items: unknown[]) => twoFlats(true, [plant({ endsOn }), plant({ id: 'hp2', replacesPlantId: 'hp1' })], [heating('neu', '2025-01', 100000, { heatingPlantId: 'hp2' }), ...items])
  const half = heating('neu24', '2024-01', 60000, { heatingPlantId: 'hp2' })
  const s = run('2024-06-30', [half, heating('wartung24', '2024-01', 10000, { heatingPart: 'operating' })])
  assert.deepEqual(euros(s), [0, 0])
  assert.match(reason(s), /„neu“ ist eine Lieferung ohne Leistungszeitraum, und die Brennstoffkosten der vorigen Abrechnung gelten nach dem Heizungstausch nur für einen Teil des Jahres\./)
  // Alte und neue mit Brennstoff: 300 + 600 € im Jahr.
  assert.deepEqual(euros(run('2024-06-30', [half, heating('alt24', '2024-01', 30000)])), [45, 30])
  assert.deepEqual(euros(run('2024-12-30', [heating('alt24', '2024-01', 90000)])), [45, 30], 'ein Tag fehlt')
  assert.deepEqual(euros(run('2024-12-24', [heating('alt24', '2024-01', 90000)])), [45, 30], 'sieben Tage fehlen')
  assert.deepEqual(euros(run('2024-12-23', [heating('alt24', '2024-01', 90000)])), [0, 0], 'acht Tage fehlen')
  // Ist der Nachfolger nicht eingetragen, zählen die Vorjahre beider zusammen.
  const loose = twoFlats(true, [plant({ endsOn: '2024-06-30' }), plant({ id: 'hp2' })], [heating('neu', '2025-01', 100000, { heatingPlantId: 'hp2' }), half, heating('alt24', '2024-01', 30000)])
  assert.deepEqual(euros(loose), [45, 30])
})

test('#1575: Getrennte Heizkostenabrechnung der neuen Anlage: Ein halbes Vorjahr ist kein Jahr, ein ganzes schon', () => {
  const rules = { startMonth: 1, changes: ['2025-07'] }
  const own = { periodStartMonth: 1, periodChanges: ['2025-07'], separateSpans: [{ from: '2024-01', to: null }], separateSettlement: true }
  const run = (endsOn: string) => computeSettlement(heatingSnapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: rules }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant('2020-01-01', { heatingPrepayments: [{ from: '2020-01', monthlyCents: 5000 }] })], meters: [], readings: [], payments: [], closedSettlements: [], landlordVatStatus: [], fuelDeliveries: [],
    heatingPlants: [plant({ ...own, endsOn }), plant({ ...own, id: 'hp2', replacesPlantId: 'hp1' })],
    costItems: [heating('neu24', '2024-01', 60000, { heatingPlantId: 'hp2' }), heating('neu', '2025-01', 100000, { heatingPlantId: 'hp2' })],
  } as unknown as Source, 'objekt-1', 'hp2', periodOfKey(rules, periodKey('2025-01')) ?? assert.fail()) ?? assert.fail('keine Anlage'))
  const half = run('2024-06-30')
  assert.equal(statement(half).suggestedMonthlyCents, 0)
  assert.match(reason(half), /nur für einen Teil des Jahres/)
  assert.equal(statement(run('2023-12-31')).suggestedMonthlyCents, 5000)
})

test('#1576: Eine verknüpfte Lieferung ist im Vorschlag Brennstoff, auch ohne „Teil der Heizkosten“', () => {
  const delivery = { id: 'd1', plantId: 'hp1', label: 'Pellets', invoiceDate: '2025-02-01', deliveredAt: '2025-02-01', invoiceFrom: null, invoiceTo: null, unitId: null, amountCents: null, quantity: 1600, quantityUnit: 'kg', energyKwh: null, gasBasis: null, heatingValue: null,
    fuelGrade: null, emissionsKg: 0, co2CostCents: 0, emissionFactor: null, gridFeeCents: null, bioCostCents: null, sharePermille: null, fixedCents: null, estimated: false, usedByService: null, parts: [], creditNoteKind: null }
  const row = { plantId: 'hp1', period: periodKey('2025-01'), dhwMethod: null, dhwUnmeasurable: null, stockUnit: 'kg', openingQuantity: 2000, openingCostCents: 100000, openingEmissionsKg: 0, openingCo2Cents: 0, openingInvoicedBefore2023: false, openingAlreadySettled: false,
    closingQuantity: 1200, closingMeasuredOn: '2025-06-30' }
  // 1.000 + 800 - 600 = 1.200 € / 0,58304 = 2.058,17 € → 103 und 69 €.
  for (const heatingPart of ['fuel', undefined]) {
    const s = twoFlats(true, [plant({ energy: 'pellets' })], [heating('p', '2025-01', 80000, { heatingPart, fuelDeliveryId: 'd1' })], { heatingPeriodRows: [row], fuelDeliveries: [delivery] })
    assert.deepEqual([euros(s), partHints(s), reason(s)], [[103, 69], [], ''], String(heatingPart))
    // Ohne Bestand gilt das Vorjahr, auch wenn dort nur die Verknüpfung steht.
    const last = twoFlats(true, [plant()], [heating('p', '2025-01', 80000, { heatingPart, fuelDeliveryId: 'd1' }), heating('v', '2024-01', 90000, { heatingPart, fuelDeliveryId: 'd0' })], { fuelDeliveries: [{ ...delivery, quantityUnit: 'kWh', label: 'Gas' }, { ...delivery, id: 'd0', label: 'Gas', deliveredAt: '2024-02-01', invoiceDate: '2024-02-01' }] })
    assert.deepEqual([euros(last), partHints(last), reason(last)], [[45, 30], [], ''], `${heatingPart}, Vorjahr`)
  }
})

test('#1577: Eigene Heizperiode, Tausch ohne eingetragenen Nachfolger: Der Brennstoff beider Anlagen ist zusammen ein Jahr', () => {
  const own = { periodStartMonth: 1, periodChanges: ['2025-07'] }
  const items = [heating('alt', '2025-01', 80000, { serviceFrom: '2025-01-01', serviceTo: '2025-03-15' }), heating('neu', '2025-01', 60000, { heatingPlantId: 'hp2', serviceFrom: '2025-03-16', serviceTo: '2025-06-30' })]
  for (const rhythm of [own, {}]) for (const link of [{ replacesPlantId: 'hp1' }, {}]) {
    const s = twoFlats(true, [plant({ ...rhythm, endsOn: '2025-03-15' }), plant({ id: 'hp2', ...rhythm, ...link })], items)
    assert.deepEqual(euros(s), [120, 80], JSON.stringify([rhythm, link]))
  }
  // Eine in eigener Heizperiode, die andere im Kalenderjahr.
  for (const link of [{ replacesPlantId: 'hp1' }, {}]) for (const [a, b] of [[own, {}], [{}, own]]) {
    const s = twoFlats(true, [plant({ ...a, endsOn: '2025-03-15' }), plant({ id: 'hp2', ...b, ...link })], items)
    assert.deepEqual(euros(s), [120, 80], JSON.stringify([a, b, link]))
  }
})

test('Invariante: Mit vollständigen Leistungszeiträumen schlägt der Rumpf dasselbe vor wie das ganze Jahr, mit einer und zwei Anlagen, mit und ohne Tausch', () => {
  const r = rng(1571)
  const day = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
  const seen: Record<string, number> = {}
  for (let i = 0; i < 300; i += 1) {
    const [two, swapped, own] = [r() < 0.5, r() < 0.5, r() < 0.3]
    const rhythm = own ? { periodStartMonth: 1, periodChanges: ['2025-07'] } : {}
    const end = day(20 + Math.floor(r() * 140))
    const lines = [{ ids: swapped ? ['hp1', 'hp1b'] : ['hp1'], cents: 100000 + Math.floor(r() * 400000) }, ...(two ? [{ ids: ['hp2'], cents: 100000 + Math.floor(r() * 400000) }] : [])]
    const upkeep = 10000 + Math.floor(r() * 50000)
    const cold = 30000 + Math.floor(r() * 100000)
    const plants = lines.flatMap(({ ids }) => ids.map((id, n) => plant({ id, ...rhythm, ...(ids.length > 1 && n === 0 ? { endsOn: end } : {}), ...(n > 0 ? { replacesPlantId: ids[0] } : {}) })))
    const make = (last: string) => [
      position('steuer', '2025-01', Math.round((cold * eachDay('2025-01-01', last).length) / 365), { serviceFrom: '2025-01-01', serviceTo: last }),
      ...lines.flatMap(({ ids, cents }) => ids.map((id, n) => {
        const [from, to] = ids.length === 1 ? ['2025-01-01', last] : n === 0 ? ['2025-01-01', end] : [day(eachDay('2025-01-01', end).length), last]
        return heating(`g-${id}`, '2025-01', Math.round((cents * permille(from, to)) / 1000), { heatingPlantId: id, serviceFrom: from, serviceTo: to })
      })),
      heating('wartung', '2025-01', Math.round((upkeep * eachDay('2025-01-01', last).length) / 365), { heatingPart: 'operating', serviceFrom: '2025-01-01', serviceTo: last }),
    ]
    const [short, full] = [euros(twoFlats(true, plants, make('2025-06-30'))), euros(twoFlats(false, plants.map((p) => ({ ...p, periodChanges: [], periodStartMonth: null })), make('2025-12-31')))]
    const where = `Lauf ${i}: ${plants.length} Anlagen, Tausch ${swapped ? end : 'nein'}, eigene Heizperiode ${own}: ${short} statt ${full}`
    short.forEach((x, n) => assert.ok(x > 0 && Math.abs(x - (full[n] ?? 0)) <= 1, where))
    const kind = `${two ? 'zwei' : 'eine'}${swapped ? ', Tausch' : ''}${own ? ', eigene' : ''}`
    seen[kind] = (seen[kind] ?? 0) + 1
  }
  assert.ok(Object.keys(seen).length === 8 && Object.values(seen).every((x) => x > 5), JSON.stringify(seen))
})

test('#1506: Rechnet nach dem Kesseltausch nur die neue Anlage getrennt ab, enthält der Vorschlag „ohne Heizung“ auch die alte nicht; umgekehrt heißt er nicht so', () => {
  const own = { periodStartMonth: 5, periodChanges: [] }
  const separate = (from: string) => ({ separateSettlement: true, separateSpans: [{ from, until: null }] })
  const run = (year: string, first: Record<string, unknown>, second: Record<string, unknown>, costItems: unknown[], start = '2020-01-01', more: unknown[] = []) => computeSettlement(snapshotFor({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }], units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
    tenancies: [tenant(start)], costItems, meters: [], readings: [], payments: [], closedSettlements: [],
    heatingPlants: [plant({ ...own, endsOn: '2025-12-31', ...first }), plant({ ...own, id: 'hp2', replacesPlantId: 'hp1', ...second }), ...more],
  } as unknown as Source, 'objekt-1', periodOfKey(CALENDAR_RULES, periodKey(`${year}-01`)) ?? assert.fail()))
  const seen = (s: ComputedSettlement) => [statement(s).suggestedMonthlyCents, s.suggestionWithoutHeating, s.suggestionIncludesHeating]
  const old = heating('alt', '2025-05', 86000, { taxYear: 2026 })
  const tax = position('steuer', '2026-01', 36500)
  // Ohne Heizung bleiben 365 € Grundsteuer, 30 € im Monat; ohne sie 0 €. Vorher 152 und 72 €.
  assert.deepEqual(seen(run('2026', {}, separate('2025-05'), [old])), [0, true, undefined])
  assert.deepEqual(seen(run('2026', {}, separate('2026-05'), [old])), [0, true, undefined])
  assert.deepEqual(seen(run('2026', {}, separate('2025-05'), [old, tax])), [3000, true, undefined])
  // Nur die alte getrennt: Die Kosten der neuen stehen hier und im Vorschlag, also heißt er nicht „ohne Heizung“.
  const next = heating('neu', '2025-05', 60000, { heatingPlantId: 'hp2', taxYear: 2026 })
  const reverse = run('2026', separate('2025-05'), {}, [old, next])
  assert.deepEqual([reverse.separateHeating?.length, ...seen(reverse)], [1, 9400, false, true]) // 600 € für 530 ‰: 1.132 € im Jahr
  assert.equal(reason(reverse), '')
  // Zog er erst nach dem Tausch ein, trug er nur einen Teil der Zeit: kein Betrag, der als ganze Vorauszahlung gälte.
  const moved = run('2026', separate('2025-05'), {}, [old, next, tax], '2026-02-01')
  assert.deepEqual([statement(moved).suggestedMonthlyCents, /Die Heizungsanlage wurde getauscht/.test(reason(moved))], [0, true])
  // Ohne Kosten der neuen fehlt die Heizung wirklich.
  assert.deepEqual(seen(run('2026', separate('2025-05'), {}, [old, tax])).slice(1), [true, undefined])
  // Im Jahr des Tauschs endet hier noch keine Heizperiode: 30 € nur für die Grundsteuer, und so heißen sie weiter.
  const before = run('2025', separate('2025-05'), {}, [old, next, position('steuer', '2025-01', 36500)])
  assert.deepEqual([...seen(before), before.separateHeating ?? []], [3000, true, undefined, []])
  // Eine Wartung oder eine Rechnung, die ihre Gutschrift aufhebt, sind keine Heizkosten der neuen: Der Vorschlag gälte sonst ohne Brennstoff als ganze Vorauszahlung.
  const upkeep = { ...next, id: 'wartung', amountCents: 12000, heatingPart: 'operating' }
  assert.deepEqual(seen(run('2026', separate('2025-05'), {}, [old, upkeep, tax])), [4000, true, undefined])
  assert.deepEqual(seen(run('2026', separate('2025-05'), {}, [old, next, { ...next, id: 'gut', amountCents: -60000 }, tax])), [3000, true, undefined])
  // Tausch erst kurz nach dem Zeitraum (15.01.2027): Die neue rechnet dann schon getrennt ab, also ohne die 1.460 € der alten.
  const whole = { ...old, amountCents: 146000 }
  for (const endsOn of ['2026-12-31', '2027-01-14', '2027-03-31']) assert.deepEqual(seen(run('2026', { endsOn }, separate('2026-05'), [whole, tax])), [3000, true, undefined], endsOn)
  // Beginnt die getrennte Abrechnung erst mit einem späteren Tausch, läuft die Heizung bis dahin über diese Vorauszahlung.
  assert.deepEqual(seen(run('2026', { endsOn: '2027-09-30' }, separate('2027-10'), [whole, tax])).slice(1), [false, undefined])
  // Umgekehrt heizt die getrennte alte bis dahin weiter: ohne Heizung.
  assert.deepEqual(seen(run('2026', { ...separate('2026-05'), endsOn: '2027-01-14' }, {}, [whole, tax])).slice(1), [true, undefined])
  // Drei Anlagen: Es zählt die letzte.
  const third = plant({ ...own, id: 'hp3', replacesPlantId: 'hp2', ...separate('2026-05') })
  assert.deepEqual(seen(run('2026', {}, { endsOn: '2026-06-30' }, [old, next, tax], '2020-01-01', [third])), [3000, true, undefined])
  // Ein Jahr später heizt nur noch die neue. Ist nichts erfasst, sagt der Hinweis, dass die Heizung fehlt, wie ohne die alte Angabe.
  for (const first of [separate('2025-05'), {}]) {
    const later = run('2027', first, {}, [position('steuer', '2027-01', 36500)])
    assert.deepEqual([...seen(later), later.notices.some((n) => n.code === 'prepayment.without-heating')], [3000, false, 'separateSpans' in first ? true : undefined, true])
  }
  // Ohne Nachfolger zählt eine beendete Anlage weiter mit ihrer getrennten Abrechnung.
  assert.deepEqual(seen(run('2027', separate('2025-05'), { replacesPlantId: null }, [position('steuer', '2027-01', 36500)])), [3000, true, undefined])
  // Im Anschreiben und in der Übernahme in die Staffel.
  const frozen = (s: ComputedSettlement) => frozenWithoutHeating(JSON.parse(JSON.stringify(s)))
  assert.deepEqual([frozen(reverse), frozen(run('2026', {}, separate('2025-05'), [old, tax]))], [false, true])
  // Ein vorher abgeschlossener Stand ohne die neue Angabe gilt weiter als „ohne Heizung“ (#435).
  assert.equal(frozenWithoutHeating({ ...JSON.parse(JSON.stringify(reverse)), suggestionIncludesHeating: undefined }), true)
})
