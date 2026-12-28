// Die eigene Heizperiode in der Berechnung (Heizung PR 5, Entwurf 3.1, 6.1, 12.2): Weg b in der
// Gesamtabrechnung, Abrechnung nur mit Heizkosten, und welche Abrechnung welchen Monat der
// Heizstaffel anrechnet.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, type ComputedSettlement } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { CALENDAR_RULES, calendarYearPeriod, periodKey, periodOfKey } from '../../shared/period.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { withoutCo2 } from '../testing/co2.ts'
import type { BillingPeriod, PeriodRules, SeparateSpan } from '../../shared/types.ts'

type Source = Parameters<typeof snapshotFor>[0]
const of = (rules: PeriodRules, key: string): BillingPeriod => periodOfKey(rules, periodKey(key)) ?? assert.fail(`kein Zeitraum ${key}`)

const anlage = (over: { periodStartMonth?: number | null; periodChanges?: string[]; separateSpans?: SeparateSpan[]; separateSettlement?: boolean | null } = {}) => ({
  id: 'hp1', propertyId: 'objekt-1', name: '', method: 'service' as const, source: 'building' as const,
  energy: 'gas' as const, devicesRemote: 'unknown' as const, devicesInstalledAfter2021: 'unknown' as const, newDevicesInstall: null, units: null,
  periodStartMonth: 5, periodChanges: [], separateSpans: [], separateSettlement: false, ...over,
})
const mieter = (id: string, start: string, end: string | null, prepayments: { from: string; monthlyCents: number }[], over: Record<string, unknown> = {}) => ({
  id, unitId: 'u1', tenantName: id, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end,
  prepayments, prepaymentOverrides: {}, baseRents: [], ...over,
})
const position = (id: string, key: string, amountCents: number, over: Record<string, unknown> = {}) => ({
  id, propertyId: 'objekt-1', period: periodKey(key), category: 'Grundsteuer', description: id, amountCents, key: 'area' as const, ...over,
})
const heizung = (id: string, key: string, amountCents: number, over: Record<string, unknown> = {}) =>
  position(id, key, amountCents, { category: HEATING_CATEGORY, heatingPlantId: 'hp1', ...over })
const haus = (over: Partial<Source> = {}): Source => ({
  properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: CALENDAR_RULES }],
  units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }],
  tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], heatingPlants: [anlage()],
  ...over,
} as Source)
const settle = (src: Source, key: string, rules: PeriodRules = CALENDAR_RULES): ComputedSettlement =>
  computeSettlement(snapshotFor(src, 'objekt-1', of(rules, key)))
const st = (s: ComputedSettlement, id: string) => s.statements.find((x) => x.tenancyId === id) ?? assert.fail(`${id} fehlt`)

test('Weg b (Entwurf 3.1): Auszug 31.10.2025, die Abrechnung 2026 enthält 2025/2026, M bekommt nur Heizkosten', () => {
  const src = haus({
    tenancies: [mieter('M', '2024-01-01', '2025-10-31', [{ from: '2024-01', monthlyCents: 20000 }]), mieter('N', '2025-11-01', null, [{ from: '2025-11', monthlyCents: 22000 }])],
    costItems: [
      heizung('messdienst', '2025-05', 100000, { key: 'amounts', tenancyAmounts: { M: 41230, N: 58770 }, taxYear: 2026 }),
      position('grundsteuer', '2026-01', 60000),
    ],
  })
  const s = settle(src, '2026-01')
  assert.equal(s.deadline, '2027-12-31')
  assert.deepEqual(s.heatingPeriods?.map((h) => [h.plantId, h.period.key, h.period.label]), [['hp1', '2025-05', '2025/2026']])
  const n = st(s, 'N')
  assert.deepEqual(n.rows.map((r) => [r.costItemId, r.shareCents]), [['grundsteuer', 60000], ['messdienst', 58770]])
  assert.deepEqual([n.totalShareCents, n.prepaymentCents, n.heatingOnly], [118770, 264000, undefined])
  const m = st(s, 'M')
  assert.deepEqual([m.heatingOnly, m.recommendedDeadline, m.totalShareCents, m.prepaymentCents, m.suggestedMonthlyCents, m.balanceCents], [true, '2026-12-31', 41230, 0, 0, -41230])
  const nur = s.notices?.find((x) => x.code === 'period.heating-only-statement') ?? assert.fail('keine Warnung')
  assert.equal(nur.level, 'warning')
  assert.equal(nur.text,
    'Ob eine Abrechnung nur der Heizkosten für ein Jahr, in dem M nicht mehr gewohnt hat, die Frist bis 31.12.2027 hat, ist nicht entschieden. ' +
      'Stellen Sie sie bis 31.12.2026 zu. Fordern Sie dafür die Abrechnung des Messdienstes für 2025/2026 bis spätestens Oktober 2026 an.')
  assert.ok(s.notices?.some((x) => x.code === 'period.heating-differs' && x.level === 'hint' && x.text.includes('Heizperiode 2025/2026')))
  assert.equal(s.totalCostsCents, 160000)
  assert.equal(s.statements.reduce((a, x) => a + x.totalShareCents, 0) + s.landlord.totalCents, s.totalCostsCents)
})

test('Ohne eigene Heizperiode bleibt jede Zahl und jedes Feld gleich (Entwurf 1.2 Nr. 1, 12.3 Nr. 12)', () => {
  const src = (heatingPlants: Source['heatingPlants']) => haus({
    heatingPlants,
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 25000 }])],
    costItems: [position('gas', '2025-01', 150000, { category: HEATING_CATEGORY, heatingPlantId: 'hp1' }), position('grundsteuer', '2025-01', 50000)],
  })
  // Die CO₂-Aufteilung (Heizung PR 6) kommt mit der Anlage hinzu; sonst ändert sich nichts.
  assert.deepEqual(withoutCo2(settle(src([anlage({ periodStartMonth: null, separateSettlement: false })]), '2025-01')), withoutCo2(settle(src([]), '2025-01')))
})

test('Weg d: P lässt die getrennte Heizperiode weg und rechnet die Heizstaffel nur in ihren übrigen Monaten an (6.1 Nr. 5, D1 Fall 1, B3)', () => {
  const src = haus({
    heatingPlants: [anlage({ separateSettlement: true, separateSpans: [{ from: '2025-05', until: periodKey('2026-05') }] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }], { heatingPrepayments: [{ from: '2025-05', monthlyCents: 12300 }] })],
    costItems: [heizung('messdienst', '2025-05', 150000, { taxYear: 2026 }), heizung('messdienst-2026', '2026-05', 160000, { taxYear: 2027 })],
  })
  const s2026 = settle(src, '2026-01')
  assert.deepEqual(s2026.separateHeating?.map((h) => [h.period.key, h.deadline]), [['2025-05', '2027-04-30']])
  assert.equal(s2026.heatingPeriods, undefined)
  assert.deepEqual(st(s2026, 'A').rows, [], 'die Heizkosten 2025/2026 stehen in ihrer eigenen Abrechnung')
  // Januar bis April 2026 gehören der getrennten Heizperiode, Mai bis Dezember wieder P (ab W).
  assert.deepEqual([st(s2026, 'A').prepaymentCents, st(s2026, 'A').heatingPrepaymentCents], [12 * 17700 + 8 * 12300, 8 * 12300])
  const s2025 = settle(src, '2025-01')
  assert.deepEqual([st(s2025, 'A').prepaymentCents, st(s2025, 'A').heatingPrepaymentCents], [4 * 30000 + 8 * 17700, 0])
  // 2027 endet die Heizperiode 2026/2027 (nach W, also Weg b): sie steht in der Gesamtabrechnung.
  assert.deepEqual(settle(src, '2027-01').heatingPeriods?.map((h) => h.period.key), ['2026-05'])
})

test('H = P mit getrennter Vorauszahlung (A3): eine Gesamtabrechnung, beide Vorauszahlungen; die Jahreskorrektur gilt für beide', () => {
  const tenancy = (over: Record<string, unknown> = {}) => mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 17700 }], { heatingPrepayments: [{ from: '2024-01', monthlyCents: 12300 }], ...over })
  const src = (t: ReturnType<typeof tenancy>) => haus({
    heatingPlants: [anlage({ periodStartMonth: null, separateSettlement: true })],
    tenancies: [t],
    costItems: [heizung('gas', '2025-01', 150000), position('grundsteuer', '2025-01', 50000)],
  })
  const s = settle(src(tenancy()), '2025-01')
  assert.deepEqual([st(s, 'A').prepaymentCents, st(s, 'A').heatingPrepaymentCents, st(s, 'A').prepaymentOverridden], [360000, 147600, false])
  assert.deepEqual(st(s, 'A').rows.map((r) => r.costItemId), ['gas', 'grundsteuer'])
  assert.equal(s.separateHeating, undefined)
  // Die Jahreskorrektur von P ist, was tatsächlich an P gezahlt wurde, übrige und Heizung (3.7); eine
  // Aufteilung kennt sie nicht, deshalb steht dann kein Heizanteil daneben.
  const mitKorrektur = settle(src(tenancy({ prepaymentOverrides: { '2025-01': 352400 } })), '2025-01')
  assert.deepEqual([st(mitKorrektur, 'A').prepaymentCents, st(mitKorrektur, 'A').heatingPrepaymentCents, st(mitKorrektur, 'A').prepaymentOverridden], [352400, undefined, true])
})

test('R13: getrennt abgerechnet, aber die Vorauszahlung nicht aufgeteilt', () => {
  const s = settle(haus({
    heatingPlants: [anlage({ periodStartMonth: null, separateSettlement: true })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
    costItems: [heizung('gas', '2025-01', 150000)],
  }), '2025-01')
  const hint = s.notices?.find((n) => n.code === 'prepayment.heating-share-missing') ?? assert.fail('kein Hinweis')
  assert.deepEqual([hint.level, hint.subject], ['hint', { kind: 'heatingPlant', id: 'hp1' }])
})

// #704, Durchsicht M6, K2, K3: Der Hinweis nennt, was bei gleichem Zeitraum wirklich gilt (eine Abrechnung, zwei
// Vorauszahlungen), und schweigt, wo Aufteilen nichts änderte: mit Jahreskorrektur (sie kennt keine Aufteilung, erneutes
// Aufteilen führte im Kreis) und bei einem Mieter, dessen Heizkosten nicht über Vorauszahlungen abgerechnet werden.
test('#704: nicht aufgeteilt bei gleichem Zeitraum: der Satz sagt, was gilt, und schweigt bei Jahreskorrektur, Pauschale und Inklusivmiete', () => {
  const src = (over: Record<string, unknown>) => haus({
    heatingPlants: [anlage({ periodStartMonth: null, separateSettlement: true })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }], over)],
    costItems: [heizung('gas', '2025-01', 150000)],
  })
  const hints = (over: Record<string, unknown>) => (settle(src(over), '2025-01').notices ?? []).filter((n) => n.code === 'prepayment.heating-share-missing')
  assert.deepEqual(hints({}).map((h) => h.text), [
    'A (EG): Für die Heizung ist eine eigene Vorauszahlung vorgesehen, die Vorauszahlung dieses Mietverhältnisses ist aber nicht aufgeteilt; die Abrechnung weist für die Heizung 0 € aus. ' +
      'Teilen Sie die Vorauszahlung unter Stammdaten → Heizung auf („Vorauszahlung aufteilen“); an der Summe ändert sich nichts.',
  ])
  assert.deepEqual(hints({ prepaymentOverrides: { '2025-01': 350000 } }), [])
  assert.deepEqual(hints({ heatingModel: 'flatRate' }), [])
  assert.deepEqual(hints({ heatingModel: 'inclusive' }), [])
  assert.deepEqual(hints({ heatingModel: 'selfSupply' }), [])
  assert.equal(hints({ heatingModel: 'settlement' }).length, 1)
  // Aufgeteilt mit Jahreskorrektur: Die Korrektur kennt keine Aufteilung, der Hinweis schickt nicht mehr im Kreis.
  assert.deepEqual(hints({ heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }], prepayments: [{ from: '2024-01', monthlyCents: 18000 }], prepaymentOverrides: { '2025-01': 350000 } }), [])
})

// #704 Teil 2: Bei aufgeteilter Vorauszahlung in einer Gesamtabrechnung nennt der Vorschlag nach § 560 Abs. 4 BGB auch
// den Teil für Heizung und Warmwasser, aus denselben Zeilen und derselben Hochrechnung. Die Summe bleibt der bisherige
// Vorschlag; ohne Heizstaffel und in jeder anderen Abgrenzung gibt es das Feld nicht.
test('#704: Vorschlag je Teil bei aufgeteilter Vorauszahlung: Heizanteil aus den Heizzeilen, Summe unverändert', () => {
  const src = (over: Record<string, unknown>, plant: Parameters<typeof anlage>[0] = { periodStartMonth: null, separateSettlement: true }) => haus({
    heatingPlants: [anlage(plant)],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 18000 }], over)],
    costItems: [heizung('gas', '2025-01', 150000), position('grundsteuer', '2025-01', 200000)],
  })
  const split = st(settle(src({ heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }] }), '2025-01'), 'A')
  // 3.500 € im Jahr: 291,67 € je Monat, auf volle Euro 292 €; davon Heizung 1.500 € / 12 = 125 €.
  assert.deepEqual([split.suggestedMonthlyCents, split.suggestedHeatingMonthlyCents], [29200, 12500])
  const plain = st(settle(src({ prepayments: [{ from: '2024-01', monthlyCents: 30000 }] }), '2025-01'), 'A')
  assert.deepEqual([plain.suggestedMonthlyCents, plain.suggestedHeatingMonthlyCents], [29200, undefined])
  // Einzug zur Jahresmitte: beide Teile mit derselben Hochrechnung auf das Jahr.
  const half = st(settle(haus({
    heatingPlants: [anlage({ periodStartMonth: null, separateSettlement: true })],
    tenancies: [mieter('A', '2025-07-01', null, [{ from: '2025-07', monthlyCents: 18000 }], { heatingPrepayments: [{ from: '2025-07', monthlyCents: 12000 }] })],
    costItems: [heizung('gas', '2025-01', 150000), position('grundsteuer', '2025-01', 200000)],
  }), '2025-01'), 'A')
  assert.deepEqual([half.suggestedMonthlyCents, half.suggestedHeatingMonthlyCents], [29200, 12500])
  // Auszug im Zeitraum: kein Vorschlag, also auch kein Teil.
  const gone = st(settle(haus({
    heatingPlants: [anlage({ periodStartMonth: null, separateSettlement: true })],
    tenancies: [mieter('A', '2024-01-01', '2025-06-30', [{ from: '2024-01', monthlyCents: 18000 }], { heatingPrepayments: [{ from: '2024-01', monthlyCents: 12000 }] })],
    costItems: [heizung('gas', '2025-01', 150000), position('grundsteuer', '2025-01', 200000)],
  }), '2025-01'), 'A')
  assert.deepEqual([gone.suggestedMonthlyCents, gone.suggestedHeatingMonthlyCents ?? 0], [0, 0])
})

test('R-h: Die Vorauszahlung steigt, die Heizvorauszahlung nicht (Review Focus 4)', () => {
  const s = settle(haus({
    heatingPlants: [anlage({ separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }, { from: '2026-03', monthlyCents: 19700 }], {
      heatingPrepayments: [{ from: '2025-05', monthlyCents: 12300 }],
    })],
  }), '2026-01')
  const hint = s.notices?.find((n) => n.code === 'prepayment.heating-share-unchanged') ?? assert.fail('kein Hinweis')
  assert.match(hint.text, /ab März 2026 auf 197,00 €, die Heizvorauszahlung nicht/)
  assert.deepEqual(hint.subject, { kind: 'tenancy', id: 'A' })
})

test('Mietkonto (3.11): beide Staffeln im Soll, die Summe je Monat bleibt', () => {
  const src = haus({
    tenancies: [
      mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 17700 }], { heatingPrepayments: [{ from: '2025-05', monthlyCents: 12300 }] }),
      mieter('B', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 20000 }]),
    ],
  })
  const konto = rentLedger(snapshotFor(src, 'objekt-1', calendarYearPeriod(2025)))
  const a = konto.rows.find((r) => r.tenancyId === 'A') ?? assert.fail('A fehlt')
  assert.deepEqual(a.months.map((m) => m.sollCents), Array(12).fill(30000))
  assert.deepEqual([a.months[4]?.heatingPrepaymentCents, a.heatingPrepaymentYearCents, a.prepaymentYearCents], [12300, 8 * 12300, 4 * 30000 + 8 * 17700])
  const b = konto.rows.find((r) => r.tenancyId === 'B') ?? assert.fail('B fehlt')
  assert.equal(Object.hasOwn(b, 'heatingPrepaymentYearCents'), false, 'ohne Heizstaffel bleibt die Zeile, wie sie war')
  assert.equal(Object.hasOwn(b.months[0] ?? {}, 'heatingPrepaymentCents'), false)
})

test('Zwei Heizperioden in einer Abrechnung nach einem Wechsel der Anlage: beide, jede über ihre Tage', () => {
  const src = haus({
    heatingPlants: [anlage({ periodChanges: ['2026-01'] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
    costItems: [heizung('h2024', '2024-05', 120000, { taxYear: 2025 }), heizung('rumpf', '2025-05', 80000)],
  })
  const s = settle(src, '2025-01')
  assert.deepEqual(s.heatingPeriods?.map((h) => h.period.label), ['2024/2025', '01.05.–31.12.2025'])
  assert.deepEqual(st(s, 'A').rows.map((r) => [r.costItemId, r.shareCents]), [['h2024', 120000], ['rumpf', 80000]])
})

test('Durchsicht von #239, N3: zwei Heizperioden in einer Abrechnung, die eigene Abrechnung beginnt mit der zweiten; die erste rechnet wie bisher', () => {
  const src = haus({
    heatingPlants: [{ ...anlage({ periodChanges: ['2026-01'] }), method: 'self', capture: 'heatMeter', hotWater: 'none', selfSpans: [{ from: '2025-05', until: null }] }],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
    costItems: [heizung('h2024', '2024-05', 120000, { taxYear: 2025 }), heizung('rumpf', '2025-05', 80000, { key: 'heatingSystem', heatingPart: 'fuel', heatingTarget: 'heating' })],
  })
  const s = settle(src, '2025-01')
  assert.deepEqual(s.heatingPeriods?.map((h) => h.period.label), ['2024/2025', '01.05.–31.12.2025'])
  assert.equal(st(s, 'A').rows.find((r) => r.costItemId === 'h2024')?.shareCents, 120000)
  // Nur die zweite Heizperiode rechnet nach der Verordnung; für die erste gibt es keinen Befund der eigenen Abrechnung.
  // Seit #690 meldet ein fehlender Anteil nach Verbrauch `heating.share-invalid` statt `heating.self-incomplete`.
  const blocks = (n: { code: string }) => n.code === 'heating.self-incomplete' || n.code === 'heating.share-invalid'
  assert.ok(!s.notices.some((n) => blocks(n) && /2024\/2025/.test(n.text)), s.notices.map((n) => n.text).join('\n'))
  assert.ok(s.notices.some((n) => blocks(n) && /01\.05\.–31\.12\.2025/.test(n.text)))
})

test('Ein Rumpf der Heizperiode in P: ohne Brennstoffkennzeichen kein Vorschlag (R11)', () => {
  const s = settle(haus({
    heatingPlants: [anlage({ periodChanges: ['2026-01'] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
    costItems: [heizung('rumpf', '2025-05', 80000), position('grundsteuer', '2025-01', 50000)],
  }), '2025-01')
  assert.equal(st(s, 'A').suggestedMonthlyCents, 0)
  assert.ok(s.notices?.some((n) => n.code === 'prepayment.no-suggestion' && /Brennstoff/.test(n.text)))
})

test('Kein Ende einer Heizperiode in P: Warnung an der Heizanlage', () => {
  const objekt: PeriodRules = { startMonth: 1, changes: ['2025-04'] }
  const s = settle(haus({
    properties: [{ id: 'objekt-1', kind: 'mfh', cableBuiltBeforeDec2021: null, periodRules: objekt }],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
  }), '2025-01', objekt)
  const w = s.notices?.find((n) => n.code === 'period.no-heating-period') ?? assert.fail('keine Warnung')
  assert.deepEqual([w.level, w.subject], ['warning', { kind: 'heatingPlant', id: 'hp1' }])
})

test('Weg d ohne Heizstaffel: Monate einer getrennten Heizperiode ohne Heizvorauszahlung ergeben den Hinweis (Durchsicht von #231, Important 2)', () => {
  const s = settle(haus({
    heatingPlants: [anlage({ separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] })],
    tenancies: [
      mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }], { heatingPrepayments: [{ from: '2025-05', monthlyCents: 12300 }] }),
      // Ein Nachmieter, dessen Heizvorauszahlung nicht erfasst wurde.
      { ...mieter('N', '2026-03-01', null, [{ from: '2026-03', monthlyCents: 30000 }]), unitId: 'u1' },
    ],
  }), '2026-01')
  const hints = (s.notices ?? []).filter((n) => n.code === 'prepayment.heating-share-missing')
  assert.deepEqual(hints.map((h) => h.subject), [{ kind: 'tenancy', id: 'N' }])
  assert.match(hints[0]?.text ?? '', /N \(EG\): Die Heizkosten März bis Dezember 2026 werden getrennt abgerechnet, für diese Monate ist aber keine Heizvorauszahlung erfasst/)
})

test('Hinweise einer Heizperiode im Rumpf nennen die Heizperiode, nicht P (Durchsicht von #231, Important 4)', () => {
  const s = settle(haus({
    heatingPlants: [anlage({ periodChanges: ['2026-01'] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }])],
    costItems: [heizung('rumpf', '2025-05', 80000), position('grundsteuer', '2025-01', 50000)],
  }), '2025-01')
  const kurz = s.notices?.find((n) => n.code === 'period.short') ?? assert.fail('kein Hinweis zum Rumpf')
  assert.match(kurz.text, /^Die Heizperiode 01\.05\.–31\.12\.2025 ist ein Rumpfzeitraum wegen der Umstellung der Heizung\./)
  const vorschlag = s.notices?.find((n) => n.code === 'prepayment.no-suggestion') ?? assert.fail('kein Hinweis zum Vorschlag')
  assert.doesNotMatch(vorschlag.text, /Rumpfzeitraum 2025/)
  assert.match(vorschlag.text, /^Für die Abrechnung 2025 schlägt Mietfuchs keine neue Vorauszahlung vor: Die Heizperiode 01\.05\.–31\.12\.2025 ist ein Rumpf, und keine Position der Heizkosten ist als Brennstoff gekennzeichnet\./)
})

test('Weg d ohne Heizstaffel: Einzug mitten im Monat zählt den Monat mit, eine Heizkorrektur genügt (Durchsicht von #231, Minor 2)', () => {
  const src = (over: Record<string, unknown>) => haus({
    heatingPlants: [anlage({ separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] })],
    tenancies: [{ ...mieter('N', '2026-03-15', null, [{ from: '2026-03', monthlyCents: 30000 }]), ...over }],
  })
  const hints = (s: ReturnType<typeof settle>) => (s.notices ?? []).filter((n) => n.code === 'prepayment.heating-share-missing')
  assert.match(hints(settle(src({}), '2026-01'))[0]?.text ?? '', /Die Heizkosten März bis Dezember 2026 werden getrennt abgerechnet/)
  const korrigiert = src({ heatingPrepaymentOverrides: [
    { plantId: 'hp1', period: periodKey('2025-05'), cents: 20000, provisional: false, fromMonth: null, toMonth: null },
    { plantId: 'hp1', period: periodKey('2026-05'), cents: 80000, provisional: false, fromMonth: null, toMonth: null },
  ] })
  assert.deepEqual(hints(settle(korrigiert, '2026-01')), [], 'Die Heizkorrekturen nennen, was gezahlt wurde')
})

// Der Vergleich mit dem Vorjahr (#141) nach derselben Regel wie Kostenvergleich und Übernahme
// (shared/heatingPeriod.ts, `settlementKeyOf`): Das Vorjahr einer Heizposition ist der
// Abrechnungszeitraum davor, und dort zählen die Heizpositionen, die darin abgerechnet wurden, auch
// eine ohne Anlage aus einem Jahr, das vor dem Einrichten der eigenen Heizperiode abgeschlossen war.
test('Schlüssel wie im Vorjahr: Heizposition gegen die Heizposition des vorigen Abrechnungszeitraums', () => {
  const geaendert = (s: ComputedSettlement) => (s.notices ?? []).filter((n) => n.code === 'key.changed-from-previous-year')
  // Beide unter der Anlage: 2023/2024 steht in 2024, 2024/2025 in 2025.
  const beide = haus({ costItems: [heizung('h24', '2023-05', 400000), heizung('h25', '2024-05', 480000, { key: 'units' })] })
  assert.equal(geaendert(settle(beide, '2025-01')).length, 1)
  // Das Vorjahr ohne Anlage (abgeschlossen, nie umgeschlüsselt, Entwurf 3.0).
  const alt = haus({ costItems: [position('h24', '2024-01', 400000, { category: HEATING_CATEGORY }), heizung('h25', '2024-05', 480000, { key: 'units' })] })
  const s = settle(alt, '2025-01')
  assert.deepEqual(geaendert(s).map((n) => n.subject?.id), ['h25'])
  // Gleicher Schlüssel: kein Hinweis.
  const gleich = haus({ costItems: [position('h24', '2024-01', 400000, { category: HEATING_CATEGORY }), heizung('h25', '2024-05', 480000)] })
  assert.equal(geaendert(settle(gleich, '2025-01')).length, 0)
})

test('Abdeckung V21: § 560-Vorschlag im Übergangsjahr zu Weg d ohne die Heizkosten, die künftig getrennt abgerechnet werden', () => {
  // Heizperiode Mai–April, getrennte Heizkostenabrechnung ab 2025/2026. Die Betriebskostenabrechnung 2025 enthält noch
  // die Heizperiode 2024/2025 (1.050,00 €) und die Grundsteuer (210,00 €). Der Vorschlag heißt „Vorauszahlung für die
  // übrigen Nebenkosten (ohne Heizung)“; die Heizkosten laufen künftig über die Heizvorauszahlung. Vorher 105,00 €
  // (1.260 / 12), richtig 210 / 12 = 17,50 €, auf volle Euro 18,00 €.
  const src = haus({
    heatingPlants: [anlage({ separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] })],
    tenancies: [mieter('A', '2024-01-01', null, [{ from: '2024-01', monthlyCents: 30000 }, { from: '2025-05', monthlyCents: 12000 }], { heatingPrepayments: [{ from: '2025-05', monthlyCents: 18000 }] })],
    costItems: [heizung('h2024', '2024-05', 105000, { taxYear: 2025 }), position('grundsteuer', '2025-01', 21000)],
  })
  const a = st(settle(src, '2025-01'), 'A')
  assert.deepEqual(a.rows.map((r) => [r.costItemId, r.shareCents]), [['grundsteuer', 21000], ['h2024', 105000]])
  assert.equal(a.suggestedMonthlyCents, 1800)
  // Gegenprobe ohne getrennte Heizkostenabrechnung: die Heizung gehört weiter dazu.
  const ohne = haus({ ...src, heatingPlants: [anlage()] })
  assert.equal(st(settle(ohne, '2025-01'), 'A').suggestedMonthlyCents, 10500)
})

test('#1456: Vorschlag nach § 560 bei Einzug im Jahr: Die Heizzeile zählt nach den Tagen in ihrer Heizperiode', () => {
  // Heizperiode 01.07.2024 bis 30.06.2025 (365 Tage), Heizkosten 1.460 € = 4 € je Tag; Grundsteuer 2025 365 € = 1 € je Tag.
  // Einzug 01.03.2025: 122 Tage der Heizperiode = 488 €, 306 Tage des Jahres = 306 €. Aufs Jahr 1.460 + 365 = 1.825 €,
  // ein Zwölftel 152,08 € → 152 €, davon Heizung 1.460 / 12 = 121,67 → 122 €. Vorher (488 + 306) × 365/306 / 12 = 78,92 → 79 €.
  const plant = { ...anlage({ periodStartMonth: 7 }), changeSplit: 'time' }
  const costItems = [heizung('gas', '2024-07', 146000, { heatingPart: 'fuel', taxYear: 2025 }), position('grundsteuer', '2025-01', 36500)]
  const staffel = [{ from: '2025-03', monthlyCents: 15000 }]
  const src = (tenancies: ReturnType<typeof mieter>[], over: Partial<Source> = {}) => settle(haus({ tenancies, costItems, heatingPlants: [plant], ...over } as Partial<Source>), '2025-01')
  const n = st(src([mieter('N', '2025-03-01', null, staffel, { heatingPrepayments: [{ from: '2025-03', monthlyCents: 5000 }] })]), 'N')
  assert.deepEqual(n.rows.map((r) => [r.costItemId, r.shareCents]), [['grundsteuer', 30600], ['gas', 48800]])
  assert.deepEqual([n.suggestedMonthlyCents, n.suggestedHeatingMonthlyCents, n.suggestionScaling], [15200, 12200, 'mixed'])
  // Einzug 01.01.2025: das ganze Jahr, aber nur 181 Tage der Heizperiode (724 €). Vorher 724 + 365 = 1.089 € → 91 €.
  const j = st(src([mieter('N', '2025-01-01', null, staffel)]), 'N')
  assert.deepEqual([j.totalShareCents, j.suggestedMonthlyCents, j.suggestionScaling], [108900, 15200, 'mixed'])
  // Von Anfang an da: 1.825 € wie bisher; Einzug nach der Heizperiode (01.08.2025): keine Heizzeile, also kein Vorschlag (#1466).
  const a = st(src([mieter('N', '2020-01-01', null, staffel)]), 'N')
  assert.deepEqual([a.totalShareCents, a.suggestedMonthlyCents, a.suggestionScaling], [182500, 15200, 'none'])
  const s = st(src([mieter('N', '2025-08-01', null, staffel)]), 'N')
  assert.deepEqual([s.rows.map((r) => r.costItemId), s.suggestedMonthlyCents, s.suggestionScaling], [['grundsteuer'], 0, undefined])
  // Nutzungswechsel (#259): Der Mieter steht schon seit 2020 da, vermietet ist erst ab 01.03.2025. Es zählen die Tage, an denen
  // er Kosten trägt, wie beim Einzug an diesem Tag.
  const w = st(src([mieter('N', '2020-01-01', null, staffel)], { units: [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: false, selfUsed: true, usageChanges: [{ from: '2025-03-01', usage: 'vermietet' }] }] } as Partial<Source>), 'N')
  assert.deepEqual([w.totalShareCents, w.suggestedMonthlyCents], [79400, 15200])
})

test('#1426: Auszug vor dem Einzug steht einmal da, auch wenn Abrechnung und Heizperiode ihn beide betreffen oder nur die Heizperiode', () => {
  // Heizperiode Juli 2024 bis Juni 2025 in der Abrechnung 2025.
  const count = (moveIn: string, moveOut: string) => settle(haus({
    heatingPlants: [anlage({ periodStartMonth: 7 })],
    tenancies: [mieter('A', '2024-10-01', null, []), mieter('X', moveIn, moveOut, [])],
    costItems: [heizung('gas', '2024-07', 100000), position('grundsteuer', '2025-01', 60000)],
  }), '2025-01').notices.filter((n) => n.code === 'tenancy.end-before-start').length
  assert.equal(count('2025-03-01', '2025-02-01'), 1)
  // Beide Tage liegen 2024: Die Abrechnung 2025 ist belegt, in der Heizperiode fehlt bis zum 30.09.2024 jemand.
  assert.equal(count('2024-12-01', '2024-09-01'), 1)
})
