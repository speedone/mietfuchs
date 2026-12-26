// Ränder der Belegung (#1340, #1345): Nutzung einer Einheit am Tag und im Zeitraum (shared/unitUsage.ts), ob ein
// Mietverhältnis für die Kosten zählt, und der Bericht zum Leerstand ohne gezählten Zeitraum. Je ein gebauter Fall zu
// einer Stelle, an der ein kleiner Fehler von keinem Test und keinem Vergleichslauf bemerkt wurde; gefunden mit
// scripts/kern-fangquote.mjs vor dem Umbau auf eine Regel, wer eine Einheit an welchem Tag nutzt.
//
// Nur öffentliche Einstiege; jeder Sollwert ist von Hand hergeleitet.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flagsWithin, rentedWithin, selfUsedThroughout, selfUsedWithin, tenancyRentedWithin, usageAt, usageChangesOf, usageDays, type UsageUnit } from '../../shared/unitUsage.ts'
import type { Unit, UsageChange } from '../../shared/types.ts'
import { vacancyOfUnits } from '../src/vacancy.ts'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { monthFactor, vacantRanges } from '../src/ownedWindow.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'

const YEAR = ['2025-01-01', '2025-12-31'] as const
// Bis 30.06.2025 vermietet (181 Tage), ab 01.07. selbstgenutzt (184 Tage); und umgekehrt.
const rentedThenSelf: UsageUnit = { participates: true, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }
const selfThenRented: UsageUnit = { participates: false, selfUsed: true, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }
const alwaysSelf: UsageUnit = { participates: false, selfUsed: true, usageChanges: [] }

// ---------- Die Staffel der Nutzung ----------

test('Nutzungswechsel: Ein Eintrag ohne gültigen Tag oder ohne gültige Nutzung fällt weg', () => {
  const broken = [{ from: '2025-07-01', usage: 'quatsch' }, { from: '2025-13-01', usage: 'eigen' }] as unknown as UsageChange[]
  assert.deepEqual(usageChangesOf({ usageChanges: broken }), [])
  assert.equal(usageAt({ participates: true, selfUsed: false, usageChanges: broken }, '2025-12-01'), 'vermietet')
})

test('Nutzungswechsel: Es gilt die Reihenfolge der Tage, nicht die der Einträge', () => {
  // Ab 01.04. ausgenommen, ab 01.07. vermietet, ab 01.10. selbstgenutzt; davor selbstgenutzt.
  const changes: UsageChange[] = [{ from: '2025-04-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }, { from: '2025-10-01', usage: 'eigen' }]
  const [a, b, c] = changes as [UsageChange, UsageChange, UsageChange]
  for (const order of [[a, b, c], [c, b, a], [b, c, a], [c, a, b], [b, a, c], [a, c, b]]) {
    const u: UsageUnit = { participates: false, selfUsed: true, usageChanges: order }
    assert.deepEqual(['2025-03-31', '2025-05-01', '2025-08-01', '2025-12-01'].map((day) => usageAt(u, day)), ['eigen', 'ausgenommen', 'vermietet', 'eigen'], order.map((x) => x.from).join())
  }
})

// ---------- Tage je Nutzung und die Fragen daran ----------

test('Tage je Nutzung: Endet die Spanne vor ihrem Beginn, hat sie keinen Tag', () => {
  assert.deepEqual(usageDays(rentedThenSelf, ...YEAR), { vermietet: 181, eigen: 184, ausgenommen: 0 })
  assert.deepEqual(usageDays(rentedThenSelf, '2025-06-10', '2025-06-01'), { vermietet: 0, eigen: 0, ausgenommen: 0 })
  assert.equal(selfUsedThroughout(alwaysSelf, '2025-06-10', '2025-06-01'), false)
})

test('Vermietet oder selbstgenutzt im Zeitraum: Ein Tag genügt, kein Tag genügt nicht, und gefragt wird der ganze Zeitraum', () => {
  // Ein Tag vermietet (der 30.06.), danach selbstgenutzt.
  assert.equal(rentedWithin(rentedThenSelf, '2025-06-30', '2025-12-31'), true)
  assert.equal(rentedWithin(rentedThenSelf, '2025-07-01', '2025-12-31'), false)
  assert.equal(selfUsedWithin(rentedThenSelf, '2025-01-01', '2025-07-01'), true)
  assert.equal(selfUsedWithin(rentedThenSelf, '2025-01-01', '2025-06-30'), false)
  // Am ersten Tag des Zeitraums noch nicht, später schon.
  assert.equal(rentedWithin(selfThenRented, ...YEAR), true)
  assert.equal(selfUsedWithin(rentedThenSelf, ...YEAR), true)
  // An jedem Tag selbstgenutzt: auch ein einzelner Tag zählt; mit einem vermieteten Tag nicht.
  assert.equal(selfUsedThroughout(alwaysSelf, '2025-06-01', '2025-06-01'), true)
  assert.equal(selfUsedThroughout(selfThenRented, '2025-01-01', '2025-07-01'), false)
  assert.equal(selfUsedThroughout(selfThenRented, '2025-01-01', '2025-06-30'), true)
})

test('Kennzeichen einer Einheit im Zeitraum: vermietet an einem Tag, selbstgenutzt nur an jedem; ohne Wechsel und Abweichung dieselbe Einheit', () => {
  // Wechsel im Zeitraum: an einem Tag vermietet, nicht an jedem selbstgenutzt.
  assert.deepEqual(flagsWithin(rentedThenSelf, ...YEAR), { participates: true, selfUsed: false, usageChanges: [] })
  assert.deepEqual(flagsWithin(selfThenRented, ...YEAR), { participates: true, selfUsed: false, usageChanges: [] })
  // Kein Wechsel im Zeitraum, aber die Nutzung ist nicht mehr die Angabe an der Einheit: eine Kopie mit der Nutzung des Zeitraums.
  assert.deepEqual(flagsWithin(rentedThenSelf, '2025-07-01', '2025-12-31'), { participates: false, selfUsed: true, usageChanges: [] })
  // Kein Wechsel und die Angabe an der Einheit gilt: dieselbe Einheit, kein neues Objekt.
  assert.equal(flagsWithin(rentedThenSelf, '2025-01-01', '2025-03-31'), rentedThenSelf)
  assert.equal(flagsWithin(alwaysSelf, ...YEAR), alwaysSelf)
})

// ---------- Zählt ein Mietverhältnis für die Kosten? ----------

test('Mietverhältnis und Nutzung: Es zählt nur, wenn die Einheit in seiner Zeit im Zeitraum an einem Tag vermietet ist', () => {
  const t = (start: string, end: string | null = null) => ({ start, end })
  // Einheit bis 30.06. vermietet, danach selbstgenutzt.
  assert.equal(tenancyRentedWithin(rentedThenSelf, t('2020-01-01'), ...YEAR), true)
  assert.equal(tenancyRentedWithin(rentedThenSelf, t('2025-08-01'), ...YEAR), false, 'Einzug nach dem Ende der Vermietung')
  assert.equal(tenancyRentedWithin(rentedThenSelf, t('2025-06-30', '2025-06-30'), ...YEAR), true, 'ein einziger Tag, der letzte vermietete')
  assert.equal(tenancyRentedWithin(rentedThenSelf, t('2020-01-01', '2024-12-31'), ...YEAR), false, 'vor dem Zeitraum ausgezogen')
  // Einheit bis 30.06. selbstgenutzt, danach vermietet.
  assert.equal(tenancyRentedWithin(selfThenRented, t('2020-01-01', '2025-03-31'), ...YEAR), false, 'Auszug vor dem Beginn der Vermietung')
  assert.equal(tenancyRentedWithin(selfThenRented, t('2025-02-01', '2025-09-30'), ...YEAR), true)
  // Vermietet war die Einheit nur bis 30.06.2024: Im Zeitraum 2025 zählt das Mietverhältnis nicht, auch wenn es seit 2020 läuft.
  const before: UsageUnit = { participates: true, selfUsed: false, usageChanges: [{ from: '2024-07-01', usage: 'eigen' }] }
  assert.equal(tenancyRentedWithin(before, t('2020-01-01'), ...YEAR), false)
  // Vermietet wird sie erst ab 01.01.2026: Ein Mietverhältnis bis März 2026 zählt 2025 nicht.
  const after: UsageUnit = { participates: false, selfUsed: true, usageChanges: [{ from: '2026-01-01', usage: 'vermietet' }] }
  assert.equal(tenancyRentedWithin(after, t('2025-06-01', '2026-03-31'), ...YEAR), false)
})

// ---------- Bericht Leerstand ----------

test('Leerstand ohne gezählten Zeitraum: Jede Einheit steht mit 0 Tagen da', () => {
  const unit: Unit = { id: 'a', propertyId: 'p', name: 'A', areaM2: 50, participates: true, selfUsed: false }
  const [row] = vacancyOfUnits([unit], [], null, 365)
  assert.deepEqual([row?.rentedDays, row?.selfDays, row?.vacantDays], [0, 0, 0])
})

// ---------- Ein einziger Tag Leerstand beim Personenschlüssel ----------

const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: `W${id}`, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, start = '2020-01-01', end: string | null = null): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const settle = (over: Partial<SnapshotSource>): ComputedSettlement =>
  computeSettlement(snapshotOf({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...over }, 2025), { asOf: '2026-03-01' })
const share = (s: ComputedSettlement, tenancyId: string): number | undefined => s.statements.find((st) => st.tenancyId === tenancyId)?.rows[0]?.shareCents

test('Zähler der Wohnung auf die Zimmer nach Personen: Auch ein einziger leerer Tag eines Zimmers zählt, als Leerstand oder als Tag außerhalb', () => {
  // Wasser 1.000 € nach Verbrauch: Wohnung A 100, die Wohnung mit zwei Zimmern 60, also 375 € für die Zimmer. Zimmer 1 ist
  // das ganze Jahr bewohnt (365 Personentage), Zimmer 2 an 364 Tagen, ein Tag ist leer: 730 Personentage.
  // Zimmer 1: 375 € × 365/730 = 187,50 €; Zimmer 2: 375 € × 364/730 = 186,99 €; der leere Tag: 0,51 €.
  const water: SnapshotCostItem = { id: 'wa', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'wa', amountCents: 100000, key: 'meter', meterType: 'kaltwasser', roomSplit: 'persons' }
  const rooms = (z2: Partial<SnapshotUnit>, t2: SnapshotTenancy): ComputedSettlement => settle({
    units: [unit('a'), unit('w', { areaM2: 40 }), unit('z1', { parentUnitId: 'w', areaM2: 20 }), unit('z2', { parentUnitId: 'w', areaM2: 20, ...z2 })],
    tenancies: [tenancy('ta', 'a'), tenancy('t1', 'z1'), t2], costItems: [water],
    meters: [{ id: 'za', unitId: 'a', type: 'kaltwasser', name: 'Zza' }, { id: 'zw', unitId: 'w', type: 'kaltwasser', name: 'Zzw' }],
    readings: [{ meterId: 'za', date: '2024-12-31', value: 0 }, { meterId: 'za', date: '2025-12-31', value: 100 }, { meterId: 'zw', date: '2024-12-31', value: 0 }, { meterId: 'zw', date: '2025-12-31', value: 60 }],
  })
  // Einzug in Zimmer 2 am 02.01.: Der 01.01. ist Leerstand.
  const vacant = rooms({}, tenancy('t2', 'z2', '2025-01-02'))
  assert.deepEqual([share(vacant, 'ta'), share(vacant, 't1'), share(vacant, 't2')], [62500, 18750, 18699])
  assert.deepEqual(vacant.landlord.rows[0]?.landlordParts, [{ reason: 'vacancy', cents: 51 }])
  // Auszug am 30.12., am 31.12. ist das Zimmer außerhalb der Abrechnungseinheit: derselbe Betrag, aber kein Leerstand.
  const outside = rooms({ usageChanges: [{ from: '2025-12-31', usage: 'ausgenommen' }] }, tenancy('t2', 'z2', '2020-01-01', '2025-12-30'))
  assert.deepEqual([share(outside, 't1'), share(outside, 't2')], [18750, 18699])
  assert.deepEqual(outside.landlord.rows[0]?.landlordParts, [{ reason: 'outsideUnit', cents: 51 }])
})

test('Vorwegabzug Gewerbe mit Umbau im Zeitraum, Rest nach Personen: Ein einziger leerer Tag zählt als Leerstand', () => {
  // Müllabfuhr 1.000 €, 30 % vorweg auf das Gewerbe. G ist bis 30.06. Gewerbe (181 Tage) und trägt die 300 € allein, ab
  // 01.07. Wohnung (184 Tage). Die übrigen 700 € nach Personentagen an den Tagen ohne Gewerbe: A 365, B 364 (Einzug am
  // 02.01., ein Tag Leerstand), G 184, zusammen 914.
  // A: 700 € × 365/914 = 279,54 €; B: 700 € × 364/914 = 278,77 €; G: 300 € + 700 € × 184/914 = 440,92 €; Leerstand 0,77 €.
  const s = settle({
    units: [unit('g', { kind: 'gewerbe', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] }), unit('a'), unit('b')],
    tenancies: [tenancy('tg', 'g'), tenancy('ta', 'a'), tenancy('tb', 'b', '2025-01-02')],
    costItems: [{ id: 'm', period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'm', amountCents: 100000, key: 'persons', commercialShare: { mode: 'percent', basisPoints: 3000 } }],
  })
  assert.deepEqual([share(s, 'tg'), share(s, 'ta'), share(s, 'tb')], [44092, 27954, 27877])
  assert.deepEqual(s.landlord.rows[0]?.landlordParts, [{ reason: 'vacancy', cents: 77 }])
})

// ---------- Besitzzeit: Zeit eines Mietverhältnisses und leere Tage (ownedWindow.ts) ----------

test('Besitzzeit nach Monaten: gemessen wird am Leistungszeitraum nur, wenn das Mietverhältnis darin einen Tag hat', () => {
  const year = { from: '2026-01-01', to: '2026-12-31' }
  // Leistung Januar bis März, Kauf am 01.02., Einzug erst am 01.07.: Im Leistungszeitraum hat das Mietverhältnis keinen
  // Tag, gemessen wird am Jahr. Seine sechs Monate liegen alle in der Besitzzeit: Anteil 1.
  assert.equal(monthFactor({ start: '2026-07-01', end: null }, { serviceFrom: '2026-01-01', serviceTo: '2026-03-31' }, year, { from: '2026-02-01', to: '2026-12-31' }), 1)
  // Einzug am 01.12., Kauf am 01.07.: genau ein Monat, und er liegt in der Besitzzeit.
  assert.equal(monthFactor({ start: '2026-12-01', end: null }, {}, year, { from: '2026-07-01', to: '2026-12-31' }), 1)
  // Schon 2025 ausgezogen: keine Zeit im Jahr, kein Anteil.
  assert.equal(monthFactor({ start: '2020-01-01', end: '2025-12-31' }, {}, year, { from: '2026-07-01', to: '2026-12-31' }), 0)
  // Einzug am 01.11., Verkauf zum 30.11.: einer von zwei Monaten.
  assert.equal(monthFactor({ start: '2026-11-01', end: null }, {}, year, { from: '2026-01-01', to: '2026-11-30' }), 0.5)
})

test('Besitzzeit: Ein Mietverhältnis ohne Tag im Jahr nimmt der Wohnung keinen leeren Tag', () => {
  const year = { from: '2026-01-01', to: '2026-12-31' }
  assert.deepEqual(vacantRanges(unit('a'), [tenancy('t0', 'a', '2020-01-01', '2025-06-30')], year, year), [year])
  // Mit einem Mietverhältnis bis 31.03.: leer ab 01.04.
  assert.deepEqual(vacantRanges(unit('a'), [tenancy('t0', 'a', '2020-01-01', '2026-03-31')], year, year), [{ from: '2026-04-01', to: '2026-12-31' }])
})
