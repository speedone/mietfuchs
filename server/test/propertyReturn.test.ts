// Rendite je Objekt (#1148, Schritt 1, server/src/propertyReturn.ts und shared/propertyReturn.ts): vereinbarte Kaltmiete des
// Kalenderjahrs durch den Kaufpreis. Kauf und Verkauf im Jahr, Eigennutzung, Umsatzsteuer, mehrere Objekte.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { propertyReturnOf } from '../src/propertyReturn.ts'
import { mergeGaps, returnRows, yieldOf, yieldText, type PropertyReturn } from '../../shared/propertyReturn.ts'
import type { MonthVat, Property, Tenancy, Unit } from '../../shared/types.ts'
import type { SnapshotTenancy } from '../src/snapshot.ts'

const unit = (id: string, extra: Partial<Unit> = {}): Unit => ({ id, propertyId: 'p', name: id, areaM2: 50, participates: true, ...extra })
const tenancy = (id: string, unitId: string, start: string, end: string | null, rents: { from: string; monthlyCents: number }[], extra: Partial<Tenancy & SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: rents, ...extra,
}) as SnapshotTenancy
type Case = { prices?: Partial<Pick<Property, 'purchasePriceCents' | 'purchaseCostsCents' | 'rentedPurchasePriceCents' | 'archivedOn'>>; units?: Unit[]; tenancies: SnapshotTenancy[]; ownership?: { from?: string; transferMonth?: string }; today?: string; recorded?: number[] }
const run = (c: Case): PropertyReturn => ({ cash: [], ...propertyReturnOf({
  property: { id: 'p', name: 'Haus', ...c.prices },
  snapshot: { units: c.units ?? [unit('A')], tenancies: c.tenancies, ...(c.ownership ? { ownership: c.ownership } : {}) }, today: c.today ?? '2026-12-23', ownCosts: new Map((c.recorded ?? []).map((y) => [y, { costsCents: 0, financing: [] }])),
}) })
const yearOf = (r: PropertyReturn, year: number) => r.years.find((y) => y.year === year) ?? assert.fail(`${year} fehlt`)
const FULL = [{ from: '2020-01', monthlyCents: 220000 }]
const PRICE = { purchasePriceCents: 40_000_000 }

test('26.400 € Kaltmiete durch 400.000 € Kaufpreis sind 6,60 %', () => {
  const r = run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2020-01-01', null, FULL)] })
  const y = yearOf(r, 2025)
  assert.deepEqual([y.rentCents, y.priceCents], [2_640_000, 40_000_000])
  assert.equal(yieldOf(y.rentCents, y.priceCents), 660)
  assert.equal(yieldText(660), '6,60 %')
  assert.deepEqual(r.years.map((x) => x.year), [2020, 2021, 2022, 2023, 2024, 2025, 2026])
  assert.equal(yearOf(r, 2026).running, true)
  assert.equal(yearOf(r, 2026).rentCents, 2_640_000, 'laufendes Jahr: die ganze vereinbarte Jahresmiete')
})

test('Rendite: ohne Kaufpreis kein Wert statt 0, gerundet auf zwei Stellen, eine Null bleibt eine Null', () => {
  assert.equal(yieldOf(2_640_000, null), null)
  assert.equal(yieldText(null), '-')
  assert.equal(yieldText(yieldOf(0, 40_000_000)), '0,00 %')
  assert.equal(yieldText(yieldOf(1_000_000, 30_000_000)), '3,33 %')
  assert.equal(yieldText(yieldOf(2_000_000, 30_000_000)), '6,67 %')
  assert.equal(yieldText(yieldOf(12_345_600, 100_000_000)), '12,35 %')
  const y = yearOf(run({ tenancies: [tenancy('t', 'A', '2020-01-01', null, FULL)] }), 2025)
  assert.deepEqual([y.priceCents, y.gap], [null, 'price'])
})

test('Kauf im Jahr: Miete erst ab dem Übergang, der Monat nach Tagen, nicht hochgerechnet; Jahre davor fehlen', () => {
  const r = run({ prices: PRICE, ownership: { from: '2024-10-16' }, tenancies: [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 100000 }])] })
  assert.equal(r.years[0]?.year, 2024)
  const y = yearOf(r, 2024)
  assert.equal(y.rentCents, Math.round((100000 * 16) / 31) + 200000)
  assert.equal(y.from, '2024-10-16')
  assert.equal(yearOf(r, 2025).from, undefined)
})

test('Verkauf: Monate ab dem Übergang an den Erwerber zählen nicht, spätere Jahre fehlen', () => {
  const r = run({ prices: PRICE, ownership: { transferMonth: '2025-07' }, tenancies: [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 100000 }], { rentTransferFrom: '2025-07' })] })
  assert.equal(r.years.at(-1)?.year, 2025)
  const y = yearOf(r, 2025)
  assert.deepEqual([y.rentCents, y.to], [600000, '2025-06-30'])
})

test('ohne Tag des Übergangs nennt das erste Jahr, ab wann Miete erfasst ist', () => {
  const r = run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2015-01-01', null, [{ from: '2023-04', monthlyCents: 100000 }])] })
  assert.deepEqual([r.years[0]?.year, yearOf(r, 2022).gap, yearOf(r, 2022).priceCents], [2015, 'noRent', null])
  assert.equal(yearOf(r, 2023).rentFrom, '2023-04-01')
  assert.equal(yearOf(r, 2024).rentFrom, undefined)
})

test('Eigennutzung: Bezug ist der Kaufpreis des vermieteten Teils, fehlt er, steht der Grund da', () => {
  const units = [unit('A'), unit('B', { participates: false, selfUsed: true })]
  const tenancies = [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 100000 }])]
  assert.deepEqual([yearOf(run({ prices: PRICE, units, tenancies }), 2025).priceCents, yearOf(run({ prices: PRICE, units, tenancies }), 2025).gap], [null, 'rentedPrice'])
  const y = yearOf(run({ prices: { ...PRICE, rentedPurchasePriceCents: 20_000_000 }, units, tenancies }), 2025)
  assert.deepEqual([y.priceCents, y.rentedPart, y.gap], [20_000_000, true, undefined])
  assert.equal(yearOf(run({ prices: { rentedPurchasePriceCents: 20_000_000 }, units, tenancies }), 2025).priceCents, 20_000_000, 'der vermietete Teil genügt')
})

test('Eigennutzung wechselt: im Jahr des Wechsels kein Wert, vorher und nachher der passende Kaufpreis', () => {
  const units = [unit('A'), unit('B', { usageChanges: [{ from: '2024-05-01', usage: 'eigen' }] })]
  const tenancies = [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 100000 }])]
  const r = run({ prices: { ...PRICE, rentedPurchasePriceCents: 20_000_000 }, units, tenancies })
  assert.equal(yearOf(r, 2023).priceCents, 40_000_000)
  assert.deepEqual([yearOf(r, 2024).priceCents, yearOf(r, 2024).gap], [null, 'selfUseChanged'])
  assert.equal(yearOf(r, 2025).priceCents, 20_000_000)
})

test('früher anders selbst genutzt als heute: der eingetragene vermietete Teil passt nicht, also kein Wert', () => {
  const units = [unit('A', { participates: false, selfUsed: true, usageChanges: [{ from: '2024-01-01', usage: 'vermietet' }] }), unit('B', { usageChanges: [{ from: '2024-01-01', usage: 'eigen' }] }), unit('C')]
  const r = run({ prices: { ...PRICE, rentedPurchasePriceCents: 20_000_000 }, units, tenancies: [tenancy('t', 'C', '2022-01-01', null, [{ from: '2022-01', monthlyCents: 100000 }])] })
  assert.deepEqual([yearOf(r, 2023).priceCents, yearOf(r, 2023).gap], [null, 'selfUseChanged'])
  assert.equal(yearOf(r, 2025).priceCents, 20_000_000)
})

test('Kaltmiete netto ohne Umsatzsteuer, mit eigenem Posten für den Stellplatz, ohne Vorauszahlung und Pauschale', () => {
  const vat = (onTop: 'yes' | 'no'): MonthVat[] => [{ month: '2020-01', taxable: true, rate: 19, share: 1, onTop, fallback: null, wouldBeRate: 19 } as MonthVat]
  const base = { prepayments: [{ from: '2020-01', monthlyCents: 9999 }], flatRates: [{ from: '2020-01', monthlyCents: 7777 }], parking: 'separate' as const, parkingRents: [{ from: '2020-01', monthlyCents: 5000 }] }
  const rent = (extra: Partial<SnapshotTenancy>, cents: number) => yearOf(run({ tenancies: [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: cents }], { ...base, ...extra })] }), 2025).rentCents
  assert.equal(rent({}, 100000), 12 * 105000)
  assert.equal(rent({ vatMonths: vat('yes') }, 100000), 12 * 105000)
  assert.equal(rent({ vatMonths: vat('no'), parking: 'included' }, 119000), 12 * 100000)
})

test('Inklusivmiete und fehlende Kaltmiete werden genannt', () => {
  const y = yearOf(run({ prices: PRICE, units: [unit('A'), unit('B')], tenancies: [tenancy('t', 'A', '2020-01-01', null, FULL, { costModel: 'inclusive' }), tenancy('x', 'B', '2021-01-01', null, [])] }), 2025)
  assert.deepEqual([y.inclusive, y.withoutRent], [['Mieter t'], ['Mieter x']])
})

test('nach dem Archivieren ohne Miete fehlen die Jahre, Leerstand davor steht mit 0', () => {
  const r = run({ prices: { ...PRICE, archivedOn: '2024-06-30' }, tenancies: [tenancy('t', 'A', '2020-01-01', '2022-12-31', FULL)] })
  assert.deepEqual(r.years.map((y) => [y.year, y.rentCents > 0]), [[2020, true], [2021, true], [2022, true], [2023, false], [2024, false]])
  assert.deepEqual(run({ prices: PRICE, tenancies: [] }).years, [])
})

const part = (name: string, rentCents: number, priceCents: number | null): PropertyReturn => ({ propertyId: name, propertyName: name, cash: [], years: [{ year: 2025, rentCents, priceCents, ...(priceCents === null ? { gap: 'price' as const } : {}) }] })

test('mehrere Objekte: Zähler und Nenner addiert, nie Prozente; ohne Kaufpreis zählt ein Objekt gar nicht und wird genannt', () => {
  const both = returnRows([part('A', 2_640_000, 40_000_000), part('B', 1_000_000, 10_000_000)])[0] ?? assert.fail()
  assert.deepEqual([both.rentCents, both.priceCents, both.yieldHundredths, both.notes], [3_640_000, 50_000_000, 728, []])
  const mixed = returnRows([part('A', 2_640_000, 40_000_000), part('B', 1_000_000, null)])[0] ?? assert.fail()
  assert.deepEqual([mixed.rentCents, mixed.priceCents, mixed.yieldHundredths], [2_640_000, 40_000_000, 660])
  assert.match(mixed.notes.join(' '), /Ohne B: Kaufpreis fehlt/)
  const none = returnRows([part('A', 2_640_000, null), part('B', 1_000_000, null)])[0] ?? assert.fail()
  assert.deepEqual([none.rentCents, none.priceCents, none.yieldHundredths], [3_640_000, null, null])
})

// Durchsicht zu Schritt 1
const R = [{ from: '2020-01', monthlyCents: 100000 }]
const notes = (r: PropertyReturn, y: number): string => (returnRows([r]).find((x) => x.year === y)?.notes ?? []).join(' ')
test('gekauft 2022, leer bis Juli 2024: Leerstandsjahre seit dem Kauf stehen da', () => {
  const r = run({ prices: PRICE, ownership: { from: '2022-03-01' }, tenancies: [tenancy('t', 'A', '2024-07-01', null, R)] })
  assert.equal(r.years[0]?.year, 2022)
})
test('geplanter Einzug im laufenden Jahr: Rendite springt nicht erst am Stichtag', () => {
  const units = [unit('A', { usageChanges: [{ from: '2026-07-01', usage: 'eigen' }] }), unit('B')]
  const tenancies = [tenancy('a', 'A', '2020-01-01', '2026-06-30', R), tenancy('b', 'B', '2020-01-01', null, R)]
  const before = run({ prices: PRICE, units, tenancies, today: '2026-06-30' }), after = run({ prices: PRICE, units, tenancies, today: '2026-07-01' })
  assert.deepEqual(yearOf(before, 2026).gap, yearOf(after, 2026).gap)
})
test('ganz selbst bezogen: kein „Kaufpreis des vermieteten Teils fehlt“, den es nicht gibt', () => {
  const r = run({ prices: PRICE, units: [unit('A', { usageChanges: [{ from: '2024-01-01', usage: 'eigen' }] })], tenancies: [tenancy('t', 'A', '2020-01-01', '2023-12-31', R)] })
  assert.notEqual(r.years.find((y) => y.year === 2025)?.gap, 'rentedPrice')
})
test('Verkauf im laufenden Jahr: Hinweise widersprechen sich nicht', () => {
  const r = run({ prices: { ...PRICE, archivedOn: '2026-07-01' }, ownership: { transferMonth: '2026-07' }, tenancies: [tenancy('t', 'A', '2020-01-01', null, R, { rentTransferFrom: '2026-07' })] })
  assert.ok(!notes(r, 2026).includes('bis 31.12.'))
})
test('Summe: ein leerstehendes Haus mit Kaufpreis fehlt nicht wortlos', () => {
  const a = run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2020-01-01', null, FULL)] })
  const b = { ...run({ prices: PRICE, ownership: { from: '2022-01-01' }, tenancies: [tenancy('t', 'A', '2024-01-01', null, FULL)], recorded: [2023] }), propertyName: 'Haus B' }
  const row = returnRows([{ ...a, propertyName: 'Haus A' }, b]).find((x) => x.year === 2023)
  assert.match(row?.notes.join(' ') ?? '', /Haus B/)
})

test('vor dem ersten Mietverhältnis: Leerstand mit 0 € nur, wo etwas erfasst ist, sonst ein Strich mit Grund', () => {
  const r = run({ prices: PRICE, ownership: { from: '2022-03-01' }, tenancies: [tenancy('t', 'A', '2024-07-01', null, R)], recorded: [2023] })
  assert.deepEqual(r.years.slice(0, 3).map((y) => [y.year, y.priceCents, y.gap, y.noTenancy === true]), [[2022, null, 'noTenancy', false], [2023, 40_000_000, undefined, true], [2024, 40_000_000, undefined, false]])
  assert.match(notes(r, 2023), /als Leerstand gezählt/)
  assert.equal(returnRows([r])[0]?.rentCents, null)
  const late = run({ prices: PRICE, ownership: { from: '2015-01-01' }, tenancies: [tenancy('t', 'A', '2015-01-01', null, [{ from: '2023-01', monthlyCents: 100000 }])], recorded: [2016] })
  assert.deepEqual([yearOf(late, 2015).gap, yearOf(late, 2016).gap, yearOf(late, 2023).rentCents], ['noRent', 'noRent', 1_200_000], 'die Miete davor ist nicht erfasst, nicht 0')
  assert.deepEqual(run({ prices: PRICE, ownership: { from: '2025-01-01' }, tenancies: [] }).years.map((y) => y.gap), ['noTenancy', 'noTenancy'], 'gekauft und nie vermietet')
  assert.deepEqual(mergeGaps(returnRows([run({ prices: PRICE, ownership: { from: '2025-01-01' }, tenancies: [] })])).map((x) => [x.year, x.yearTo]), [[2025, 2026]], 'auch das laufende Jahr')
  assert.deepEqual(run({ prices: PRICE, ownership: { from: '2025-01-01' }, units: [unit('A', { participates: false, selfUsed: true })], tenancies: [] }).years, [], 'nur selbst bewohnt')
  assert.equal(yearOf(run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2020-01-01', null, [{ from: '2020-01', monthlyCents: 0 }, { from: '2025-01', monthlyCents: 100000 }])] }), 2022).gap, undefined, 'unentgeltlich ist eine Angabe')
})

test('Kauf 2005, erster Mieter 2022: 2005 bis 2021 in einer Zeile, ohne Rendite, danach die Miete ab ihrem Tag', () => {
  const r = run({ prices: PRICE, ownership: { from: '2005-03-01' }, tenancies: [tenancy('t', 'A', '2022-04-01', null, R)], recorded: [2022] })
  const spans = mergeGaps(returnRows([r]))
  assert.deepEqual(spans.slice(0, 2).map((s) => [s.year, s.yearTo, s.rentCents, s.yieldHundredths, s.notes]), [
    [2005, 2021, null, null, ['Keine Mietverhältnisse erfasst.']], [2022, 2022, 900_000, 225, ['Rendite nach Kosten: Kaufnebenkosten fehlen (0 eintragen, wenn es keine gab).', 'Miete erst ab 01.04.2022 erfasst, nicht hochgerechnet.']],
  ])
})

test('Summe: Ein Haus ohne jede Angabe für ein Jahr zählt weder mit Miete noch mit Kaufpreis und ist genannt', () => {
  const a = { ...run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2015-01-01', null, [{ from: '2015-01', monthlyCents: 100000 }])] }), propertyName: 'Haus A' }
  const b = { ...run({ prices: PRICE, ownership: { from: '2005-03-01' }, tenancies: [tenancy('t', 'A', '2022-04-01', null, R)] }), propertyName: 'Haus B' }
  const row = returnRows([a, b]).find((r) => r.year === 2015) ?? assert.fail()
  assert.deepEqual([row.rentCents, row.priceCents, row.yieldHundredths], [1_200_000, 40_000_000, 300])
  assert.ok(row.notes.includes('Ohne Haus B: keine Mietverhältnisse erfasst.'), row.notes.join(' '))
  const bare = returnRows([{ ...a, years: a.years.map((y) => ({ ...y, priceCents: null, gap: 'price' as const })) }, b]).find((r) => r.year === 2015) ?? assert.fail()
  assert.equal(bare.rentCents, 1_200_000)
  assert.match(bare.notes.join(' '), /Ohne Haus B: keine Mietverhältnisse/)
})

test('nur einige Wohnungen mit Mietverhältnis: die übrigen, die noch nie eines hatten, sind gezählt', () => {
  const units = [unit('A'), unit('B'), unit('C'), unit('D', { participates: false, selfUsed: true }), unit('E')]
  const r = run({ prices: { ...PRICE, rentedPurchasePriceCents: 20_000_000 }, units, tenancies: [tenancy('a', 'A', '2020-01-01', null, R), tenancy('b', 'B', '2023-01-01', null, R), tenancy('c', 'C', '2020-01-01', '2020-12-31', R)] })
  assert.match(notes(r, 2022), /Für 2 Wohnungen ist in diesem Jahr kein Mietverhältnis erfasst\./)
  assert.match(notes(r, 2023), /Für 1 Wohnung ist/)
  const rooms = run({ prices: PRICE, units: [unit('W'), unit('Z', { parentUnitId: 'W' })], tenancies: [tenancy('z', 'Z', '2020-01-01', null, R)] })
  assert.doesNotMatch(notes(rooms, 2022), /kein Mietverhältnis/)
})

test('ganz selbst genutzt: eigener Grund, und ein früher vermieteter Teil bleibt gültig', () => {
  const units = [unit('A', { usageChanges: [{ from: '2025-01-01', usage: 'eigen' }] }), unit('B', { participates: false, selfUsed: true })]
  const r = run({ prices: { ...PRICE, rentedPurchasePriceCents: 20_000_000 }, units, tenancies: [tenancy('t', 'A', '2020-01-01', '2024-12-31', R)] })
  assert.deepEqual([yearOf(r, 2024).priceCents, yearOf(r, 2025).gap], [20_000_000, 'allSelfUsed'])
  assert.match(notes(r, 2025), /Ganz selbst genutzt/)
})

test('Summe: ein Objekt ohne Kaufdatum ist in den Jahren vor seiner ersten Miete genannt, eines vor dem Kauf nicht', () => {
  const a = { ...run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2020-01-01', null, FULL)] }), propertyName: 'Haus A' }
  const b = { ...run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2024-01-01', null, FULL)] }), propertyName: 'Haus B' }
  const c = { ...run({ prices: PRICE, ownership: { from: '2024-01-01' }, tenancies: [tenancy('t', 'A', '2024-01-01', null, FULL)] }), propertyName: 'Haus C' }
  const text = returnRows([a, b, c]).find((x) => x.year === 2022)?.notes.join(' ') ?? ''
  assert.match(text, /Ohne Haus B: keine Kaltmiete erfasst\./)
  assert.doesNotMatch(text, /Haus C/)
})

// Nachprüfung zu Schritt 1 und 2
test('ohne Kaufdatum beginnt der Bericht mit dem ersten Mietverhältnis, Kosten davor ziehen kein Leerstandsjahr herein', () => {
  const r = run({ prices: PRICE, tenancies: [tenancy('t', 'A', '2022-01-01', null, R)], recorded: [2020, 2022] })
  assert.equal(r.years[0]?.year, 2022)
})

test('frisch gekauft und leer: der Bericht sagt, ab wann Leerstand zählt; mit späterem Mieter nicht', () => {
  const fresh = run({ prices: PRICE, ownership: { from: '2025-11-01' }, tenancies: [], recorded: [2026] })
  assert.match(notes(fresh, 2025), /Leerstand zählt erst in einem Jahr, in dem nach dem Übergang eine Zahlung oder Kostenposition erfasst ist\./)
  assert.doesNotMatch(notes(fresh, 2026), /zählt erst/)
  const old = run({ prices: PRICE, ownership: { from: '2005-03-01' }, tenancies: [tenancy('t', 'A', '2022-04-01', null, R)] })
  assert.doesNotMatch(notes(old, 2010), /zählt erst/)
})
