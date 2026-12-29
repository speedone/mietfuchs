// Ränder in den Grundlagen der Abrechnung (#1340, #1344): Nutzung je Einheit, Garage und Wohnung, Zimmer, Art der
// Einheit, Zähler und Hauptzähler, Ablesungen und die Übersicht der Zähler. Je ein gebauter Fall zu einer Stelle, an der
// ein kleiner Fehler (eine Grenze daneben, vertauschte Bedingung, falsches Feld) von keinem Test und keinem
// Vergleichslauf bemerkt wurde. Gefunden mit scripts/kern-fangquote.mjs vor dem Umbau der Grundlagen in einen Kontext.
//
// **Nur über öffentliche Einstiege** (`computeSettlement`, `consumptionOverview`, `meterSegments`, `coveredDays`,
// `consumptionInPeriod`, `unitCoveredDays`): Die Fälle laufen vor und nach dem Umbau unverändert. Jeder Sollwert ist von
// Hand hergeleitet, der Rechenweg steht am Fall.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview, type ComputedSettlement, type ConsumptionOverviewRow } from '../src/calc.ts'
import { consumptionInPeriod, coveredDays, meterSegments, unitCoveredDays } from '../src/kernel/readings.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'

const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: `W${id}`, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, start = '2020-01-01', end: string | null = null, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [{ from: start, persons: 1 }], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const noPersons = (id: string, unitId: string, start = '2020-01-01', end: string | null = null): SnapshotTenancy => tenancy(id, unitId, start, end, { persons: 0, personHistory: [{ from: start, persons: 0 }] })
const item = (id: string, key: SnapshotCostItem['key'], over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({ id, period: calendarPeriod(2025), category: 'Gartenpflege', description: id, amountCents: 100000, key, ...over })
// 1.000 € je Schlüssel: Fläche, Personen, Einheiten und Wasser nach Verbrauch.
const WATER = item('wa', 'meter', { category: 'Wasser/Abwasser', meterType: 'kaltwasser' })
const KEYS = [item('fl', 'area'), item('pe', 'persons'), item('ei', 'units'), WATER]
const meter = (id: string, unitId: string | null, over: Partial<SnapshotMeter> = {}): SnapshotMeter => ({ id, unitId, type: 'kaltwasser', name: `Z${id}`, ...over })
const reading = (meterId: string, date: string, value: number, over: Partial<SnapshotReading> = {}): SnapshotReading => ({ meterId, date, value, ...over })
const year = (meterId: string, from: number, to: number): SnapshotReading[] => [reading(meterId, '2024-12-31', from), reading(meterId, '2025-12-31', to)]
const source = (over: Partial<SnapshotSource>): SnapshotSource => ({ units: [], tenancies: [], costItems: KEYS, meters: [], readings: [], payments: [], closedSettlements: [], ...over })
const settle = (over: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf(source(over), 2025), { asOf: '2026-03-01' })
const overview = (over: Partial<SnapshotSource>): ConsumptionOverviewRow[] => consumptionOverview(snapshotOf(source(over), 2025), { asOf: '2026-03-01' })
const rowOf = (rows: ConsumptionOverviewRow[], id: string): ConsumptionOverviewRow => rows.find((r) => r.meterId === id) ?? assert.fail(`Zähler ${id} fehlt in der Übersicht`)
const line = (s: ComputedSettlement, tenancyId: string, costItemId: string) =>
  s.statements.find((st) => st.tenancyId === tenancyId)?.rows.find((r) => r.costItemId === costItemId) ?? assert.fail(`keine Zeile ${costItemId} für ${tenancyId}`)
const codes = (s: ComputedSettlement): string[] => s.notices.map((n) => n.code)
const textOf = (s: ComputedSettlement, code: string): string => s.notices.find((n) => n.code === code)?.text ?? assert.fail(`kein Hinweis ${code}, sondern ${codes(s).join(', ')}`)
const landlordPart = (s: ComputedSettlement, costItemId: string, reason: string): number | undefined =>
  s.landlord.rows.find((r) => r.costItemId === costItemId)?.landlordParts?.find((p) => p.reason === reason)?.cents
const A = unit('a')
const TA = tenancy('ta', 'a')

// ---------- Ablesungen: Segmente, Abdeckung, gemerkte Listen ----------

test('Mehrere Ablesungen am selben Tag: Die Meldung nennt den Unterschied der Stände; heben sich die Sprünge auf, gibt es keine', () => {
  const day = (...values: number[]): SnapshotReading[] => [reading('m', '2025-01-01', 100), ...values.map((v) => reading('m', '2025-06-30', v)), reading('m', '2025-12-31', 200)]
  // 150 und 160 am 30.06.: 10 fehlen in der Verteilung.
  assert.match(meterSegments(day(150, 160)).notices.map((n) => n.text).join(), /Mehrere Ablesungen am 30\.06\.2025: Die Stände unterscheiden sich um 10,/)
  // 150 und 151: genau 1.
  assert.match(meterSegments(day(150, 151)).notices.map((n) => n.text).join(), /unterscheiden sich um 1,/)
  // 150, 160, 150: +10 und -10, es fehlt nichts.
  assert.deepEqual(meterSegments(day(150, 160, 150)).notices, [])
})

test('Eine offene Liste von Ablesungen wird jedes Mal neu gerechnet, eine eingefrorene gemerkt', () => {
  // Ablesungen am 01.01. und 30.06.2025: gedeckt sind der 02.01. bis 30.06., 180 Tage, Verbrauch 5. Kommt die Ablesung vom
  // 31.12. dazu, sind es 364 Tage und 9.
  const open = [reading('m', '2025-01-01', 0), reading('m', '2025-06-30', 5)]
  assert.equal(coveredDays(open, '2025-01-01', '2025-12-31'), 180)
  assert.equal(consumptionInPeriod(open, '2025-01-01', '2025-12-31'), 5)
  open.push(reading('m', '2025-12-31', 9))
  assert.equal(coveredDays(open, '2025-01-01', '2025-12-31'), 364)
  assert.equal(consumptionInPeriod(open, '2025-01-01', '2025-12-31'), 9)
  // Eingefroren: dieselbe Frage zweimal, eine andere Spanne dazwischen (01.01. bis 31.03.: 02.01. bis 31.03., 89 Tage).
  const frozen = Object.freeze([reading('m', '2025-01-01', 0), reading('m', '2025-06-30', 5)]) as SnapshotReading[]
  assert.deepEqual([coveredDays(frozen, '2025-01-01', '2025-12-31'), coveredDays(frozen, '2025-01-01', '2025-03-31'), coveredDays(frozen, '2025-01-01', '2025-12-31')], [180, 89, 180])
  assert.equal(consumptionInPeriod(frozen, '2025-01-01', '2025-12-31'), 5)
})

test('Abdeckung einer Wohnung: Es zählt die kürzeste Messstelle, und ein Zähler, der vor dem Zeitraum endete, ist Geschichte', () => {
  const full = year('z1', 0, 40)
  const half = [reading('z2', '2025-06-30', 0), reading('z2', '2025-12-31', 10)]
  // Zwei Messstellen nebeneinander (Küche und Bad): 365 und 184 Tage (01.07. bis 31.12.). Die Wohnung ist nur 184 Tage gedeckt.
  assert.equal(unitCoveredDays([full, half], '2025-01-01', '2025-12-31'), 184)
  // Ein alter Zähler, abgelesen 2022 und 2023, neben einem, der seit Mitte 2023 läuft: Der alte endete vor dem Zeitraum und
  // zählt nicht, die Wohnung ist ganz gedeckt.
  const old = [reading('alt', '2022-12-31', 0), reading('alt', '2023-12-31', 40)]
  const current = [reading('neu', '2023-06-30', 0), reading('neu', '2024-12-31', 10), reading('neu', '2025-12-31', 20)]
  assert.equal(unitCoveredDays([old, current], '2025-01-01', '2025-12-31'), 365)
})

// ---------- Übersicht der Zähler: Nachfolger und Beginn der Spanne ----------

test('Übersicht: Der Nachfolger wird auch erkannt, wenn die Ablesungen nicht nach Datum im Bestand stehen', () => {
  const rows = overview({
    units: [A], tenancies: [TA], meters: [meter('alt', 'a'), meter('neu', 'a')],
    readings: [reading('alt', '2025-06-30', 950), reading('alt', '2024-12-31', 900), reading('neu', '2025-12-31', 30), reading('neu', '2025-06-30', 0)],
  })
  // Der alte endet mit seiner letzten Ablesung am 30.06., der neue schließt am selben Tag an.
  assert.equal(rowOf(rows, 'alt').periodCovered, true)
  assert.equal(rowOf(rows, 'neu').periodCovered, true)
})

test('Übersicht: Vor dem ersten Mietverhältnis im Zeitraum fehlt kein Zähler; ein früheres zählt nur, wenn es den Zeitraum berührt', () => {
  const za = (tenancies: SnapshotTenancy[], over: Partial<SnapshotMeter> = {}, first = '2025-04-30'): ConsumptionOverviewRow =>
    rowOf(overview({ units: [A], tenancies, meters: [meter('za', 'a', over)], readings: [reading('za', first, 0), reading('za', '2025-12-31', 20)] }), 'za')
  // Einzug am 01.05.2025, Anfangsstand am 30.04.; der Vormieter zog schon am 30.06.2024 aus: Von Januar bis April wohnte
  // niemand dort, es fehlt nichts.
  assert.equal(za([tenancy('t0', 'a', '2020-01-01', '2024-06-30'), tenancy('t1', 'a', '2025-05-01')]).periodCovered, true)
  // Zog der Vormieter am 01.01.2025 aus, war die Wohnung am ersten Tag des Zeitraums bewohnt: Der ganze Zeitraum zählt.
  const touched = za([tenancy('t0', 'a', '2020-01-01', '2025-01-01'), tenancy('t1', 'a', '2025-05-01')])
  assert.equal(touched.periodCovered, false)
  assert.deepEqual(touched.periodGap, { from: '2025-01-01', to: '2025-04-30' })
  // Einzug am 01.05., der Zähler laut Einbaudatum erst am 30.06. eingebaut, abgelesen ab dann: Die Spanne beginnt mit dem
  // späteren der beiden Tage (01.07.), nicht mit dem Einzug.
  assert.equal(za([tenancy('t1', 'a', '2025-05-01')], { installedOn: '2025-06-30' }, '2025-06-30').periodCovered, true)
})

test('Übersicht: Der Hauptzähler braucht den ganzen Zeitraum, auch wenn alle Mieter erst im Mai einziehen', () => {
  // `parentUnitId: null` wie aus der Datenbank: Die Wohnungen sind keine Zimmer.
  const rows = overview({
    units: [unit('a', { parentUnitId: null }), unit('b', { parentUnitId: null })], tenancies: [tenancy('ta', 'a', '2025-05-01'), tenancy('tb', 'b', '2025-05-01')],
    meters: [meter('h', null)], readings: [reading('h', '2025-04-30', 0), reading('h', '2025-12-31', 20)],
  })
  assert.deepEqual(rowOf(rows, 'h').periodGap, { from: '2025-01-01', to: '2025-04-30' })
})

test('Übersicht: Die Spanne eines Nachfolgers beginnt am Tag nach seiner ersten Ablesung, und was danach fehlt, fehlt', () => {
  const rows = (neu: SnapshotReading[], over: Partial<SnapshotMeter> = {}, altLast = '2025-06-30') => overview({
    units: [A], tenancies: [TA], meters: [meter('alt', 'a'), meter('neu', 'a', over)],
    readings: [reading('alt', '2023-12-31', 900), reading('alt', altLast, 950), ...neu],
  })
  // Der alte zuletzt am 20.12.2024 abgelesen, der neue zuerst am 01.01.2025 (12 Tage danach, er schließt an). Sein Stand
  // vom 01.01. gilt zum Tagesende, seine Spanne beginnt am 02.01.: Am Anfang fehlt kein Tag, auch nicht im Spielraum.
  const first = rowOf(rows([reading('neu', '2025-01-01', 0), reading('neu', '2025-12-31', 30)], {}, '2024-12-20'), 'neu')
  assert.equal(first.periodCovered, true)
  assert.deepEqual(first.periodSlack, [])
  // Der neue wird am 30.09. selbst getauscht, ohne Endstand: Vom 01.07. bis 30.09. ist nichts gemessen.
  const swapped = rowOf(rows([reading('neu', '2025-06-30', 0), reading('neu', '2025-09-30', 0, { replacement: true }), reading('neu', '2025-12-31', 30)]), 'neu')
  assert.equal(swapped.periodCovered, false)
  assert.deepEqual(swapped.periodGap, { from: '2025-07-01', to: '2025-09-30' })
  // Laut Einbaudatum am 14.07. eingebaut, aber schon am 01.07. abgelesen und am 10.07. ohne Endstand getauscht: Es gilt der
  // spätere Beginn, der 15.07.; die Lücke bis zum 10.07. liegt davor.
  const late = rowOf(rows([reading('neu', '2025-07-01', 0), reading('neu', '2025-07-10', 0, { replacement: true }), reading('neu', '2025-12-31', 30)], { installedOn: '2025-07-14' }), 'neu')
  assert.equal(late.periodCovered, true)
  assert.deepEqual(late.periodSlack, [])
})

// ---------- Nutzung je Einheit mit Wechsel im Zeitraum ----------

test('Nutzungswechsel: Eine Einheit ohne Fläche, die an keinem Tag vermietet ist, ist keine vermietete Einheit ohne Fläche', () => {
  // Bis 30.06. selbstgenutzt, danach außerhalb, 0 m². Gemeldet wird die fehlende Fläche der selbstgenutzten Einheit, nicht
  // die einer vermieteten.
  const s = settle({ units: [A, unit('b'), unit('x', { areaM2: 0, participates: false, selfUsed: true, selfPersons: 2, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })], tenancies: [TA, tenancy('tb', 'b')] })
  assert.ok(codes(s).includes('basis.self-no-area'))
  assert.ok(!codes(s).includes('basis.unit-no-area'), codes(s).join(', '))
})

test('Nutzungswechsel: Bewohnt ist eine Einheit ohne Zähler nur, wenn sie an einem Tag selbstgenutzt ist oder ein Mietverhältnis hat', () => {
  const water = (x: SnapshotUnit) => line(settle({ units: [A, x], tenancies: [TA], meters: [meter('za', 'a'), meter('h', null)], readings: [...year('za', 0, 100), ...year('h', 0, 300)] }), 'ta', 'wa')
  // Bis 30.06. vermietet und leer, danach außerhalb: Niemand wohnt dort, es fehlt kein Zähler, A trägt nach den
  // Wohnungszählern alles (100 von 100).
  const empty = water(unit('x', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }))
  assert.equal(empty.shareCents, 100000)
  assert.match(empty.basisText ?? '', /^100 von 100 \(gemessen\)/)
  // Am 31.12. selbstgenutzt (ein Tag): Die Einheit ist bewohnt und hat keinen Zähler, die Basis ist der Hauptzähler:
  // 1.000 € × 100/300 = 333,33 €.
  const oneDay = water(unit('x', { selfPersons: 2, usageChanges: [{ from: '2025-12-31', usage: 'eigen' }] }))
  assert.equal(oneDay.shareCents, 33333)
  assert.match(oneDay.basisText ?? '', /^100 von 300 \(Hauptzähler\)/)
})

// ---------- Garage oder Wohnung: Einheit ohne Fläche (#135, #177, #259) ----------

// Die Einheit g hat 0 m². Für den Personenschlüssel zählt sie nur als Wohnung, wenn sie bewohnt ist; dann trägt ihr Leerstand
// eine Person je Tag. A wohnt das ganze Jahr mit einer Person (365 Personentage).
const g = (over: Partial<SnapshotUnit>): SnapshotUnit => unit('g', { areaM2: 0, ...over })
const toSelf = (selfPersons: number, from = '2025-07-01'): Partial<SnapshotUnit> => ({ selfPersons, usageChanges: [{ from, usage: 'eigen' }] })
const garage = (gUnit: SnapshotUnit, ...more: SnapshotTenancy[]): { garageLike: readonly string[], persons: string } => {
  const s = settle({ units: [A, gUnit], tenancies: [TA, ...more] })
  return { garageLike: s.garageLikeUnitIds ?? [], persons: line(s, 'ta', 'pe').basisText ?? '' }
}

test('Einheit ohne Fläche mit Nutzungswechsel: garagenartig nur mit ausdrücklich 0 eigenen Personen und ohne Personentag der Mieter', () => {
  // Bis 30.06. vermietet, danach selbstgenutzt.
  assert.deepEqual(garage(g(toSelf(0)), noPersons('tg', 'g')).garageLike, ['g'])
  assert.deepEqual(garage(g(toSelf(0))).garageLike, ['g'], 'ohne Mietverhältnis, eigene Personen 0')
  assert.deepEqual(garage(g(toSelf(2)), noPersons('tg', 'g')).garageLike, [], 'eigene Personen 2')
  assert.deepEqual(garage(g(toSelf(0)), tenancy('tg', 'g')).garageLike, [], 'Mieter mit einer Person')
  // Der Mieter hat erst ab Februar eine Person, oder nur am 30.06., dem letzten vermieteten Tag: Ein Personentag genügt.
  const later = (from: string): SnapshotTenancy => tenancy('tg', 'g', '2020-01-01', null, { personHistory: [{ from: '2020-01-01', persons: 0 }, { from, persons: 1 }] })
  assert.deepEqual(garage(g(toSelf(0)), later('2025-02-01')).garageLike, [])
  assert.deepEqual(garage(g(toSelf(0)), later('2025-06-30')).garageLike, [])
  // Bis 2024 eine Person, seit 01.01.2025 keine: Im Zeitraum gibt es keinen Personentag.
  assert.deepEqual(garage(g(toSelf(0)), tenancy('tg', 'g', '2020-01-01', null, { persons: 0, personHistory: [{ from: '2020-01-01', persons: 1 }, { from: '2025-01-01', persons: 0 }] })).garageLike, ['g'])
  // Selbstgenutzt nur am 31.12.: Ein Tag Eigennutzung zählt wie jeder andere.
  assert.deepEqual(garage(g(toSelf(0, '2025-12-31'))).garageLike, ['g'])
  assert.deepEqual(garage(g(toSelf(2, '2025-12-31')), noPersons('tg', 'g', '2020-01-01', '2025-12-30')).garageLike, [])
  // Bis 30.06. vermietet, danach außerhalb, nie selbstgenutzt: Eine stehen gebliebene Zahl eigener Personen sagt nichts.
  const toOutside: Partial<SnapshotUnit> = { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }
  assert.deepEqual(garage(g(toOutside), noPersons('tg', 'g')).garageLike, ['g'])
  assert.deepEqual(garage(g({ ...toOutside, selfPersons: 2 }), noPersons('tg', 'g')).garageLike, ['g'])
  // Erst außerhalb, ab 01.07. vermietet und leer: Ohne Mietverhältnis und ohne Eigennutzung ist nichts ausdrücklich angegeben.
  assert.deepEqual(garage(g({ participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })).garageLike, [])
})

test('Einheit ohne Fläche mit Nutzungswechsel: Wohnung ist sie, wenn in der Eigennutzung oder bei einem Mieter jemand wohnt; dann zählt ihr Leerstand', () => {
  // Bis 30.06. vermietet (181 Tage), danach selbstgenutzt (184 Tage).
  // Niemand wohnt dort: keine Wohnung, kein Leerstand, A hat 365 von 365 Personentagen.
  assert.equal(garage(g(toSelf(0))).persons, '365 von 365 Personentagen')
  assert.equal(garage(g(toSelf(0)), noPersons('tg', 'g', '2020-01-01', '2025-03-31')).persons, '365 von 365 Personentagen')
  // Selbstgenutzt mit einer Person: 184 eigene Personentage, dazu 181 Tage Leerstand mit einer Person: 365 + 184 + 181 = 730.
  assert.equal(garage(g(toSelf(1))).persons, '365 von 730 Personentagen (davon 181 Leerstand)')
  // Mit zwei Personen: 365 + 368 + 181 = 914.
  assert.equal(garage(g(toSelf(2))).persons, '365 von 914 Personentagen (davon 181 Leerstand)')
  // Selbstgenutzt nur am 31.12. mit zwei Personen: 365 + 2 + 364 Tage Leerstand = 731.
  assert.equal(garage(g(toSelf(2, '2025-12-31'))).persons, '365 von 731 Personentagen (davon 364 Leerstand)')
  // Ein Mieter mit einer Person ab 01.02. (bis 30.06. sind das 150 Tage), eigene Personen 0: bewohnt, der Januar (31 Tage)
  // ist Leerstand: 365 + 150 + 31 = 546.
  assert.equal(garage(g(toSelf(0)), tenancy('tg', 'g', '2025-02-01')).persons, '365 von 546 Personentagen (davon 31 Leerstand)')
  // Einzug am 30.06., dem letzten vermieteten Tag: ein Personentag, 180 Tage Leerstand davor.
  assert.equal(garage(g(toSelf(0)), tenancy('tg', 'g', '2025-06-30')).persons, '365 von 546 Personentagen (davon 180 Leerstand)')
  // Nie selbstgenutzt (danach außerhalb), eigene Personen stehen noch auf 2, kein Mieter: nicht bewohnt.
  assert.equal(garage(g({ selfPersons: 2, usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] })).persons, '365 von 365 Personentagen')
  // Erst außerhalb, ab 01.07. vermietet und leer: nicht bewohnt.
  assert.equal(garage(g({ participates: false, selfUsed: false, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })).persons, '365 von 365 Personentagen')
})

test('Einheit ohne Wechsel: Fläche macht die Wohnung, sonst ihre Bewohner; „vermietet“ geht vor „selbstgenutzt“', () => {
  // 1 m² und leer: eine Wohnung, 365 Tage Leerstand mit einer Person.
  assert.equal(garage(unit('g', { areaM2: 1 })).persons, '365 von 730 Personentagen (davon 365 Leerstand)')
  // 0 m², beide Kennzeichen gesetzt, 2 eigene Personen, kein Mieter: vermietet und unbewohnt, kein Leerstand.
  assert.equal(garage(g({ participates: true, selfUsed: true, selfPersons: 2 })).persons, '365 von 365 Personentagen')
  // 0 m², selbstgenutzt mit einer Person, eine vermietete Wohnung daneben, Heizkosten nach Fläche: Das Haus hat zwei
  // Wohnungen, eine bewohnt der Vermieter selbst (§ 2 HeizkostenV): Der Hinweis nennt die Ausnahme.
  const heating = settle({ units: [A, g({ participates: false, selfUsed: true, selfPersons: 1 })], tenancies: [TA], costItems: [...KEYS, item('hz', 'area', { category: 'Heizung und Warmwasser' })] })
  assert.ok(codes(heating).includes('heating.may-agree-otherwise'), codes(heating).join(', '))
  assert.ok(!codes(heating).includes('heating.not-by-consumption'))
})

// ---------- Zimmer einer Wohnung (#573) ----------

test('Zimmer: Im Einheiten-Schlüssel zählt die eingetragene Fläche der Zimmer, auch wenn sie zusammen nur 1 m² haben', () => {
  // Wohnung mit zwei Zimmern zu 0,3 und 0,7 m² neben Wohnung A: 1.000 € nach Einheiten, je 500 €; die Zimmer 30 % und 70 %.
  const s = settle({ units: [A, unit('w', { areaM2: 40 }), unit('z1', { parentUnitId: 'w', areaM2: 0.3 }), unit('z2', { parentUnitId: 'w', areaM2: 0.7 })], tenancies: [TA, tenancy('t1', 'z1'), tenancy('t2', 'z2')] })
  assert.deepEqual([line(s, 't1', 'ei').shareCents, line(s, 't2', 'ei').shareCents], [15000, 35000])
  assert.match(line(s, 't1', 'ei').basisText ?? '', /davon 30 % für dieses Zimmer/)
})

test('Zimmer: Der Rechenweg nennt die wirksame Fläche auch bei einer Wohnung von 1 m²', () => {
  const s = settle({ units: [A, unit('w', { areaM2: 1 }), unit('z1', { parentUnitId: 'w', areaM2: 20 }), unit('z2', { parentUnitId: 'w', areaM2: 20 })], tenancies: [TA, tenancy('t1', 'z1'), tenancy('t2', 'z2')] })
  assert.ok((line(s, 't1', 'fl').steps ?? []).some((x) => x.label === 'Fläche des Zimmers'))
})

// ---------- Art der Einheit (#316) ----------

test('Art der Einheit: Es gilt der letzte Tag des Mietverhältnisses im Zeitraum, nicht ein Umbau im Folgejahr', () => {
  // Beide Wohnungen werden zum 01.03.2026 Gewerbe. In der Abrechnung 2025 sind sie Wohnungen, ob das Mietverhältnis offen
  // ist oder im Juni 2026 endet.
  const later: Partial<SnapshotUnit> = { kind: 'wohnung', kindChanges: [{ from: '2026-03-01', kind: 'gewerbe' }] }
  const s = settle({ units: [A, unit('b', later), unit('c', later)], tenancies: [TA, tenancy('tb', 'b'), tenancy('tc', 'c', '2020-01-01', '2026-06-30')] })
  assert.deepEqual(s.statements.map((st) => [st.tenancyId, st.unitKind]), [['ta', undefined], ['tb', 'wohnung'], ['tc', 'wohnung']])
})

test('Art der Einheit: Ein Zimmer hat die Art seiner Wohnung', () => {
  const s = settle({ units: [A, unit('w', { areaM2: 40, kind: 'gewerbe' }), unit('z1', { parentUnitId: 'w', areaM2: 20 }), unit('z2', { parentUnitId: 'w', areaM2: 20 })], tenancies: [TA, tenancy('t1', 'z1'), tenancy('t2', 'z2')] })
  assert.deepEqual(s.statements.map((st) => [st.tenancyId, st.unitKind]), [['ta', undefined], ['t1', 'gewerbe'], ['t2', 'gewerbe']])
})

test('Stellplatz ohne Fläche in Eigennutzung: Ob das Mietverhältnis eine Angabe zur Heizung hat, entscheidet die Art bei seinem Beginn', () => {
  // Bis 30.06. Stellplatz, danach Wohnung; das Mietverhältnis beginnt am 01.03., als Stellplatz. Der Rat nennt nur das Feld
  // „Betriebskosten“; ein Feld für die Heizung hat ein Stellplatz ohne Fläche nicht.
  const s = settle({
    units: [A, unit('s', { areaM2: 0, participates: false, selfUsed: true, selfPersons: 0, kind: 'stellplatz', kindChanges: [{ from: '2025-07-01', kind: 'wohnung' }] })],
    tenancies: [TA, tenancy('ts', 's', '2025-03-01', '2025-09-30')], costItems: [...KEYS, item('hz', 'area', { category: 'Heizung und Warmwasser' })],
  })
  const text = textOf(s, 'usage.tenancy-self-use')
  assert.match(text, /am Mietverhältnis bei „Betriebskosten“ „Pauschale/)
  assert.doesNotMatch(text, /Heizung und Warmwasser/)
})

// ---------- Zähler: geschätzte Ablesungen im Text (#98) ----------

const AB_UNITS = [A, unit('b')]
const waterText = (s: ComputedSettlement, tenancyId: string): string => line(s, tenancyId, 'wa').basisText ?? ''

test('Geschätzte Ablesungen: Der Text nennt sie, auch wenn jede Ablesung des Bestands geschätzt ist', () => {
  const est = (m: string, to: number): SnapshotReading[] => [reading(m, '2024-12-31', 0, { estimated: true }), reading(m, '2025-12-31', to, { estimated: true })]
  const s = settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('zb', 'b')], readings: [...est('za', 100), ...est('zb', 50)] })
  assert.equal(waterText(s, 'ta'), '100 von 150 (gemessen); geschätzt: „Zza“ Stand vom 31.12.2024, „Zza“ Stand vom 31.12.2025')
})

test('Geschätzte Ablesungen: Genannt wird nur, was in die Zeit des Mietverhältnisses im Zeitraum hineinwirkt', () => {
  const b = (tb: SnapshotTenancy, readings: SnapshotReading[]): string =>
    waterText(settle({ units: AB_UNITS, tenancies: [TA, tb], meters: [meter('za', 'a'), meter('zb', 'b')], readings: [...year('za', 0, 100), ...readings] }), 'tb')
  const short = tenancy('tb', 'b', '2025-04-01', '2025-09-30')
  // Geschätzt am 15.02. (vor dem Einzug am 01.04.) und am 30.11. (nach dem Auszug am 30.09.): beides außerhalb. Verbrauch
  // des Mieters 50 - 20 = 30, Basis 100 + 70.
  assert.equal(b(short, [reading('zb', '2024-12-31', 0), reading('zb', '2025-02-15', 10, { estimated: true }), reading('zb', '2025-03-31', 20), reading('zb', '2025-09-30', 50), reading('zb', '2025-11-30', 60, { estimated: true }), reading('zb', '2025-12-31', 70)]), '30 von 170 (gemessen)')
  // Dasselbe vor dem Einzug bei offenem Mietverhältnis (Verbrauch 70 - 20 = 50).
  assert.equal(b(tenancy('tb', 'b', '2025-04-01'), [reading('zb', '2024-12-31', 0), reading('zb', '2025-02-15', 10, { estimated: true }), reading('zb', '2025-03-31', 20), reading('zb', '2025-12-31', 70)]), '50 von 170 (gemessen)')
  // Geschätzt am Auszugstag: Dieser Stand begrenzt seinen Verbrauch.
  assert.equal(b(short, [reading('zb', '2025-03-31', 20), reading('zb', '2025-06-30', 35), reading('zb', '2025-09-30', 50, { estimated: true })]), '30 von 130 (gemessen); geschätzt: „Zzb“ Stand vom 30.09.2025')
  // Mietverhältnis bis 31.03.2026, geschätzt erst am 31.03.2026: nach dem Zeitraum.
  assert.equal(b(tenancy('tb', 'b', '2025-04-01', '2026-03-31'), [reading('zb', '2025-03-31', 20), reading('zb', '2025-12-31', 50), reading('zb', '2026-03-31', 60, { estimated: true })]), '30 von 130 (gemessen)')
  // Mietverhältnis seit 2020, geschätzt war der Stand vom 30.06.2023: vor dem Zeitraum.
  assert.equal(b(tenancy('tb', 'b'), [reading('zb', '2023-06-30', 0, { estimated: true }), reading('zb', '2023-12-31', 5), reading('zb', '2024-12-31', 20), reading('zb', '2025-12-31', 70)]), '50 von 150 (gemessen)')
})

test('Geschätzte Ablesungen: Hauptzähler ist nur der Zähler des ganzen Hauses, und ein Zimmer nennt nur Zähler seiner Wohnung', () => {
  // A hat einen Zähler, B keinen: Die Basis ist der Hauptzähler (300), sein Endstand ist geschätzt. Geschätzt sind auch der
  // Zähler für einen Teil des Hauses und der Zähler der Heizanlage; beide sind keine Hauptzähler und stehen nicht im Text.
  const est = (m: string, to: number): SnapshotReading[] => [reading(m, '2024-12-31', 0), reading(m, '2025-12-31', to, { estimated: true })]
  const main = settle({
    units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('h', null), meter('g', null, { scope: 'common' }), meter('p', null, { heatingPlantId: 'hp' })],
    readings: [...year('za', 0, 100), ...est('h', 300), ...est('g', 30), ...est('p', 30)],
  })
  assert.equal(waterText(main, 'ta'), '100 von 300 (Hauptzähler); geschätzt: „Zh“ Stand vom 31.12.2025')
  // Zimmer am Zähler ihrer Wohnung; geschätzt ist nur der Zähler der fremden Wohnung A.
  const rooms = settle({
    units: [A, unit('w', { areaM2: 40 }), unit('z1', { parentUnitId: 'w', areaM2: 20 }), unit('z2', { parentUnitId: 'w', areaM2: 20 })], tenancies: [TA, tenancy('t1', 'z1'), tenancy('t2', 'z2')],
    meters: [meter('za', 'a'), meter('zw', 'w')], readings: [...est('za', 100), ...year('zw', 0, 60)],
  })
  assert.match(waterText(rooms, 'ta'), /geschätzt: „Zza“ Stand vom 31\.12\.2025$/)
  assert.doesNotMatch(waterText(rooms, 't1'), /geschätzt/)
})

// ---------- Zähler: gemessen, lückenhaft, Hauptzähler (#116) ----------

test('Ein Zähler, der im Zeitraum einen einzigen Tag deckt, ist ein Zähler: Die Wohnung gilt als gemessen', () => {
  // B: Ablesungen am 31.12.2024 und 01.01.2025 (Verbrauch 1). Ohne Hauptzähler trägt A 1.000 € × 100/101 = 990,10 €. Mit einem (300)
  // steckt der Verbrauch der übrigen 364 Tage in seinem Rest, und den trägt A nicht mit (#1539): 1.000 € × 100/300 = 333,33 €.
  const s = settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('zb', 'b')], readings: [...year('za', 0, 100), reading('zb', '2024-12-31', 0), reading('zb', '2025-01-01', 1)] })
  const main = settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('zb', 'b'), meter('h', null)], readings: [...year('za', 0, 100), reading('zb', '2024-12-31', 0), reading('zb', '2025-01-01', 1), ...year('h', 0, 300)] })
  assert.equal(line(main, 'ta', 'wa').shareCents, 33333)
  assert.ok(!codes(main).includes('meter.unit-without-meter'), codes(main).join())
  assert.equal(line(s, 'ta', 'wa').shareCents, 99010)
  assert.match(waterText(s, 'ta'), /^100 von 101 \(gemessen\)/)
})

// Drei Wohnungen: A gemessen (100), C bewohnt ohne Zähler, also ist der Hauptzähler (300) die Basis; dazu die Wohnung, um
// die es geht.
const withMain = (units: SnapshotUnit[], tenancies: SnapshotTenancy[], meters: SnapshotMeter[], readings: SnapshotReading[]): ComputedSettlement => settle({
  units: [A, unit('c'), ...units], tenancies: [TA, tenancy('tc', 'c'), ...tenancies], meters: [meter('za', 'a'), meter('h', null), ...meters], readings: [...year('za', 0, 100), ...year('h', 0, 300), ...readings],
})

test('Lückenhaft gemessen: Bei einem Nutzungswechsel zählen die Tage der Eigennutzung und die der Mietverhältnisse', () => {
  // B: bis 30.06. selbstgenutzt (181 Tage), danach vermietet, Einzug am 01.10. (92 Tage). Nötig sind 181 + 92 = 273 Tage; der
  // Zähler ist erst ab dem 30.09. abgelesen und deckt 92.
  const b = unit('b', { participates: false, selfUsed: true, selfPersons: 1, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })
  const s = withMain([b], [tenancy('tb', 'b', '2025-10-01')], [meter('zb', 'b')], [reading('zb', '2025-09-30', 0), reading('zb', '2025-12-31', 40)])
  assert.match(textOf(s, 'meter.unit-partial'), /der Zähler von Wb \(92 von 273 Tagen\) deckt nicht die ganze Zeit ab/)
  // Einzug gleich am 01.07.: 181 + 184 = 365 Tage nötig, der Zähler ab dem 30.06. deckt 184.
  const whole = withMain([b], [tenancy('tb', 'b', '2025-07-01')], [meter('zb', 'b')], [reading('zb', '2025-06-30', 0), reading('zb', '2025-12-31', 40)])
  assert.match(textOf(whole, 'meter.unit-partial'), /der Zähler von Wb \(184 von 365 Tagen\)/)
})

test('Lückenhaft gemessen: zwei Messstellen einer Wohnung, eine davon erst ab Jahresmitte', () => {
  const s = withMain([unit('b')], [tenancy('tb', 'b')], [meter('zb', 'b'), meter('zb2', 'b')], [...year('zb', 0, 40), reading('zb2', '2025-06-30', 0), reading('zb2', '2025-12-31', 10)])
  assert.match(textOf(s, 'meter.unit-partial'), /der Zähler von Wb \(184 von 365 Tagen\)/)
})

test('Lückenhaft gemessen: Für ein Zimmer zählen seine eigenen Zähler, ohne eigene die seiner Wohnung, nie die einer fremden', () => {
  const rooms = [unit('w', { areaM2: 40 }), unit('z1', { parentUnitId: 'w', areaM2: 20 }), unit('z2', { parentUnitId: 'w', areaM2: 20 })]
  // Zimmer 1 hat einen eigenen Zähler über das ganze Jahr, die Wohnung keinen: nichts lückenhaft.
  const own = withMain(rooms, [tenancy('t1', 'z1')], [meter('zz', 'z1')], year('zz', 0, 10))
  assert.ok(!codes(own).includes('meter.unit-partial'), codes(own).join(', '))
  // Beide Zimmer hängen am Zähler der Wohnung (ganzes Jahr); lückenhaft ist nur der Zähler von A (ab 30.06.: 184 Tage).
  const s = settle({
    units: [A, unit('c'), ...rooms], tenancies: [TA, tenancy('tc', 'c'), tenancy('t1', 'z1'), tenancy('t2', 'z2')], meters: [meter('za', 'a'), meter('zw', 'w'), meter('h', null)],
    readings: [reading('za', '2025-06-30', 0), reading('za', '2025-12-31', 100), ...year('zw', 0, 30), ...year('h', 0, 300)],
  })
  const text = textOf(s, 'meter.unit-partial')
  assert.match(text, /der Zähler von Wa \(184 von 365 Tagen\) deckt nicht/)
  assert.doesNotMatch(text, /Wz1|Wz2/)
})

test('Nutzungswechsel mit Zähler: In die Eigennutzung zählt, was der Zähler in ihren Tagen misst, auch wenn er erst im Jahr beginnt', () => {
  const x = unit('x', { participates: false, selfUsed: true, selfPersons: 2, usageChanges: [{ from: '2025-10-01', usage: 'ausgenommen' }] })
  const water = (readings: SnapshotReading[], a: number): ComputedSettlement => settle({ units: [A, x], tenancies: [TA], meters: [meter('za', 'a'), meter('zx', 'x')], readings: [...year('za', 0, a), ...readings] })
  // X: bis 30.09. selbstgenutzt, danach außerhalb. Zähler ab 30.06.: 60 in 184 Tagen, davon 01.07. bis 30.09. (92 Tage) 30
  // in der Eigennutzung, 30 außerhalb. A 90. Basis 150: A 600 €, Eigenanteil 200 €, außerhalb 200 €.
  const half = water([reading('zx', '2025-06-30', 0), reading('zx', '2025-12-31', 60)], 90)
  assert.equal(line(half, 'ta', 'wa').shareCents, 60000)
  assert.equal(landlordPart(half, 'wa', 'selfUse'), 20000)
  assert.equal(landlordPart(half, 'wa', 'outsideUnit'), 20000)
  // Zähler nur am 29. und 30.06. abgelesen (ein Tag, Verbrauch 5, in der Eigennutzung): A 100 von 105, Eigenanteil
  // 1.000 € × 5/105 = 47,62 €.
  const day = water([reading('zx', '2025-06-29', 0), reading('zx', '2025-06-30', 5)], 100)
  assert.equal(line(day, 'ta', 'wa').shareCents, 95238)
  assert.equal(landlordPart(day, 'wa', 'selfUse'), 4762)
})

test('Hauptzähler: wenige Tage zu kurz abgelesen wird hochgerechnet, mehr taugt nicht als Basis (#1483)', () => {
  // B ohne Zähler; der Hauptzähler ist erst ab `first` abgelesen.
  const run = (first: string) => settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('h', null)], readings: [...year('za', 0, 100), reading('h', first, 0), reading('h', '2025-12-31', 300)] })
  // 364 von 365 Tagen: an ihnen A 99,726, Rest 200,274, im Jahr 200,824: 100 von 300,82. 14 Tage sind die Grenze: 100 von 311,97.
  assert.match(waterText(run('2025-01-01'), 'ta'), /^100 von 300,82 \(Hauptzähler, fehlende Tage hochgerechnet\)/)
  assert.match(waterText(run('2025-01-14'), 'ta'), /^100 von 311,97 \(Hauptzähler/)
  // Erst am 15.01. (15 Tage fehlen): nach den Zählern.
  const s = run('2025-01-15')
  assert.ok(codes(s).includes('meter.main-partial'), codes(s).join(', '))
  assert.match(waterText(s, 'ta'), /^100 von 100 \(gemessen\)/)
})

test('Hauptzähler: Auch ein Verbrauch unter 1 ist Basis, wenn eine bewohnte Wohnung keinen Zähler hat', () => {
  // A misst 0,2, der Hauptzähler 0,5, B hat keinen Zähler: A trägt 1.000 € × 0,2/0,5 = 400 €.
  const s = settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('h', null)], readings: [...year('za', 0, 0.2), ...year('h', 0, 0.5)] })
  assert.equal(line(s, 'ta', 'wa').shareCents, 40000)
  assert.match(waterText(s, 'ta'), /^0,2 von 0,5 \(Hauptzähler\)/)
})

test('Hauptzähler neben vollständig gemessenen Wohnungen: die Schwellen der drei Hinweise', () => {
  const both = (b: number, main: number): string[] =>
    codes(settle({ units: AB_UNITS, tenancies: [TA, tenancy('tb', 'b')], meters: [meter('za', 'a'), meter('zb', 'b'), meter('h', null)], readings: [...year('za', 0, 100), ...year('zb', 0, b), ...year('h', 0, main)] }))
      .filter((c) => c.startsWith('meter.'))
  // Die Wohnungen zeigen 0,0025 mehr als der Hauptzähler. Drei Zähler sind beteiligt (zwei Wohnungen, ein Hauptzähler), jeder
  // auf 0,001 gerundet: Bis 0,003 ist das Rundung, kein Hinweis.
  assert.deepEqual(both(100.0025, 200), [])
  // 0,0035 mehr: über der Rundung. Ebenso 0,00302: Die Grenze ist 0,003, nicht ein Prozent darüber.
  assert.deepEqual(both(100.0035, 200), ['meter.sub-exceeds-main'])
  assert.deepEqual(both(100.00302, 200), ['meter.sub-exceeds-main'])
  // Gleichstand: nichts.
  assert.deepEqual(both(100, 200), [])
  // Ein Unterschied von 0,00000005 ist Rest der Gleitkommarechnung, keine Messdifferenz (Grenze 0,0000001).
  assert.deepEqual(both(100, 200.00000005), [])
  // Der Hauptzähler zeigt 0,5 mehr: die gewöhnliche Messdifferenz, sie wird gesagt.
  assert.deepEqual(both(100, 200.5), ['meter.main-rest-shared'])
  // Die Wohnungen erfassen genau 80 % des Hauptzählers (200 von 250): noch die gewöhnliche Differenz, erst darunter die Lücke.
  assert.deepEqual(both(100, 250), ['meter.main-rest-shared'])
  assert.deepEqual(both(100, 251), ['meter.main-gap'])
})
