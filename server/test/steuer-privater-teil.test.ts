// Der private Teil in der Anlage V folgt dem Verhältnis der Abrechnung (#1588, #1590, #1592, #1593, #1609). Sollwerte von Hand, Jahr 2025, 1.200 €, wo nichts
// anderes steht. Dazu Zufallsbestände, die ohne Sollwert je Fall auskommen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReport } from '../src/calc.ts'
import { frozenSettlementOf, snapshotOf, type Snapshot, type SnapshotCostItem, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { addDays } from '../../shared/time/day.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { paysNothing } from '../testing/taxShares.ts'

const YEAR = 2025
type Use = 'vermietet' | 'eigen' | 'ausgenommen'
const day = (k: number): string => addDays('2025-01-01', k)
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 100, participates: true, ...over })
// Die Nutzung ab diesen Tagen; die erste gilt von Anfang an.
const used = (id: string, phases: [string, Use][], over: Partial<SnapshotUnit> = {}): SnapshotUnit => unit(id, {
  participates: phases[0]?.[1] === 'vermietet', ...(phases[0]?.[1] === 'eigen' ? { selfUsed: true as const } : {}), usageChanges: phases.map(([from, usage]) => ({ from, usage })), ...over })
const ALWAYS = '2000-01-01'
const own = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => used(id, [[ALWAYS, 'eigen']], over)
const tenancy = (unitId: string, persons: number, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id: `t${unitId}`, unitId, tenantName: `t${unitId}`, persons, personHistory: [], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2010-01', monthlyCents: 50000 }], ...over })
const cost = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({ id: 'p', period: calendarPeriod(YEAR), category: 'Müllbeseitigung', description: 'p', amountCents: 120000, key: 'persons', ...over })
const house = (units: SnapshotUnit[], tenancies: SnapshotTenancy[], item = cost(), more: Partial<SnapshotSource> = {}): SnapshotSource => ({ units, tenancies, costItems: [item], payments: [], closedSettlements: [], meters: [], readings: [], ...more })
// Diese Mietverhältnisse zahlen nichts, ihre Wohnung hat eine ortsübliche Miete: Ihr ganzer Anteil ist unentgeltlich.
const free = (s: SnapshotSource, ids: readonly string[]): SnapshotSource => ({ ...s,
  units: s.units.map((u) => (ids.includes(u.id) ? { ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] } : u)),
  tenancies: s.tenancies.map((t) => (ids.includes(t.unitId) ? { ...t, baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR) } : t)) })
const itemOf = (s: SnapshotSource, more: Partial<Snapshot> = {}) => taxReport({ ...snapshotOf(s, YEAR), ...more }).expenses.items.find((x) => x.costItemId === 'p') ?? assert.fail('Position fehlt')
const split = (s: SnapshotSource, more: Partial<Snapshot> = {}): [number, number, number] => { const x = itemOf(s, more); return [x.privateCents, x.gratuitousCents ?? 0, x.deductibleCents] }
const stepsOf = (s: SnapshotSource, more: Partial<Snapshot> = {}): string => itemOf(s, more).steps.map((x) => `${x.label}: ${x.value}`).join('\n')
const bought = (from: string): Partial<Snapshot> => ({ ownership: { from } })
const SHOPS_40 = { commercialShare: { mode: 'percent' as const, basisPoints: 4000 } }
const REBUILT = { kind: 'gewerbe' as const, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' as const }] }

test('Eigennutzung zwischendurch, dasselbe Mietverhältnis läuft weiter: Nach Personen zählen seine wirklichen Bewohner, mit und ohne Kauf (#1588)', () => {
  const s = (persons: number) => house([own('E', { selfPersons: 1 }), used('C', [[ALWAYS, 'vermietet'], ['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 })], [tenancy('C', persons)])
  // Eigene Personentage 365 + 91 = 456, Mieter 274 je Person. Ab dem 02.01.: 455 und 273.
  for (const [persons, whole, second] of [[0, 120000, 120000], [1, 74959, 75000], [2, 54502, 54546], [3, 42817, 42857]] as const) {
    assert.deepEqual([split(s(persons))[0], split(s(persons), bought('2025-01-02'))[0]], [whole, second], `${persons} Personen`)
  }
  assert.match(stepsOf(s(2)), /Zum Vergleich Eigenanteil laut Abrechnung: 667,32 €\n(.*\n)*Hinweis: Nach einer Unterbrechung im Jahr/)
  assert.doesNotMatch(stepsOf(s(1)), /Nach einer Unterbrechung/)
  // Den Mieterbetrag ändert das nicht: 2 × 90 von 820 Personentagen.
  assert.equal(computeSettlement(snapshotOf(s(2), YEAR)).statements[0]?.rows[0]?.shareCents, 26341)
})

test('Eigennutzung zwischendurch, und danach hat niemand im Haus Personen: Diese Zeit bleibt bei der Wohnung des Mieters (#1588)', () => {
  // Nur C: 91 Tage selbst genutzt, davor und danach ein Mieter ohne Personen. 1.200 € × 91/365 = 299,18 €; ab dem 02.01. 91/364 = 300,00 €.
  const s = house([used('C', [[ALWAYS, 'vermietet'], ['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 })], [tenancy('C', 0)])
  assert.deepEqual([split(s)[0], split(s, bought('2025-01-02'))[0]], [29918, 30000])
})

test('Eigennutzung zwischendurch und Vorwegabzug: Auf der Wohnseite zählen die wirklichen Bewohner, der Laden trägt immer seine 40 % (#1588)', () => {
  const s = (persons: number) => house([own('E', { selfPersons: 1 }), used('C', [[ALWAYS, 'vermietet'], ['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 }), unit('S', { kind: 'gewerbe' })],
    [tenancy('C', persons), tenancy('S', 1)], cost(SHOPS_40))
  // Wohnseite 720 €: eigene Personentage 456, Mieter 274 je Person. Ab dem 02.01.: 455 und 273.
  for (const [persons, whole, second] of [[0, 72000, 72000], [1, 44975, 45000], [2, 32701, 32727]] as const) {
    assert.deepEqual([split(s(persons))[0], split(s(persons), bought('2025-01-02'))[0]], [whole, second], `${persons} Personen`)
    assert.equal(split(free(s(persons), ['S']))[1], 48000, `Laden, ${persons} Personen`)
  }
})

test('Eigennutzung zwischendurch und Vorwegabzug, danach hat auf der Wohnseite niemand Personen: Der Laden ändert daran nichts (#1588)', () => {
  // 720 € × 91/365 = 179,51 €; ab dem 02.01. 91/364 = 180,00 €.
  const s = house([used('C', [[ALWAYS, 'vermietet'], ['2025-04-01', 'eigen'], ['2025-07-01', 'vermietet']], { selfPersons: 1 }), unit('S', { kind: 'gewerbe' })], [tenancy('C', 0), tenancy('S', 1)], cost(SHOPS_40))
  assert.deepEqual([split(s)[0], split(s, bought('2025-01-02'))[0]], [17951, 18000])
})

test('Personenzahl der eigenen Wohnung fehlt, Vorwegabzug, Umbau und Kauf: Ohne Laden in der Besitzzeit ist alles privat (#1590)', () => {
  const s = (persons?: number) => free(house([own('E', persons === undefined ? {} : { selfPersons: persons }), unit('L', REBUILT)], [tenancy('L', 0)], cost(SHOPS_40)), ['L'])
  assert.deepEqual(split(s(), bought('2025-07-01')), [120000, 0, 0])
  // Ohne Kauf trägt der Laden seinen Vorwegabzug, 480 €; ab dem 02.01. an 180 von 181 Tagen: 720 € / (720 + 480 × 180/181) von 1.200 €.
  assert.deepEqual([split(s()), split(s(), bought('2025-01-02'))], [[72000, 48000, 0], [72159, 47841, 0]])
  assert.match(stepsOf(s(), bought('2025-07-01')), /fehlt die Personenzahl\. Beim Vorwegabzug für Gewerbe zählt jede Seite mit ihren Tagen in Ihrer Besitzzeit\./)
  // Mit eingetragener Personenzahl bleibt es, wie es war.
  assert.deepEqual([split(s(0)), split(s(0), bought('2025-07-01')), split(s(1), bought('2025-07-01'))], [[53852, 66148, 0], [60000, 60000, 0], [120000, 0, 0]])
})

test('Personenzahl fehlt, und der eigene Laden wird im Jahr zur eigenen Wohnung: Ab dem Umbau gilt die Wohnseite als privat (#1590)', () => {
  // Der Laden 480 €, dazu die Wohnseite an 184 von 365 Tagen: 720 € × 184/365 = 362,96 €.
  const s = (over: Partial<SnapshotUnit> = {}) => house([own('E', { ...REBUILT, ...over }), unit('B')], [tenancy('B', 0)], cost(SHOPS_40))
  assert.deepEqual(split(s()), [84296, 0, 35704])
  assert.match(stepsOf(s()), /fehlt die Personenzahl/)
  assert.deepEqual(split(s(), bought('2025-07-01')), [120000, 0, 0])
  // Mit eingetragener Personenzahl sagt es die Abrechnung selbst, und es kommt dasselbe heraus.
  assert.deepEqual(split(s({ selfPersons: 1 })), [84296, 0, 35704])
})

test('Personenzahl der eigenen Wohnung fehlt, Vorwegabzug, ohne Kauf: Was privat ist, ist nicht auch unentgeltlich (#1590)', () => {
  // 180 €: Wohnseite 108 €, Laden 72 €. E ab dem 01.07. an 184 von 365 Tagen: 54,44 €, davor zahlen E und B nach Fläche je die Hälfte von 53,56 €.
  const s = (e: SnapshotUnit) => house([e, unit('S', { kind: 'gewerbe' }), unit('B')], [tenancy('S', 1), tenancy('B', 0)], cost({ ...SHOPS_40, amountCents: 18000 }))
  assert.deepEqual([split(free(s(own('E')), ['B'])), split(free(s(own('E')), ['S']))], [[10800, 0, 7200], [10800, 7200, 0]])
  assert.deepEqual(split(free(s(used('E', [[ALWAYS, 'vermietet'], ['2025-07-01', 'eigen']])), ['B'])), [5444, 2678, 9878])
})

test('Der eigene Laden wird Wohnung, und niemand hat Personen: Sein Vorwegabzug bleibt ganz privat, dazu der Teil der Wohnung nach Fläche (#1588)', () => {
  // 480 € + 720 € × 184/365 / 2 = 661,48 €. Ab dem 02.01. trägt der Laden 180 von 181 Tagen: 478,41 € + 721,59 € × 184/364 / 2 = 660,79 €.
  const s = house([own('E', { ...REBUILT, selfPersons: 0 }), unit('B')], [tenancy('B', 0)], cost(SHOPS_40))
  assert.deepEqual([split(s)[0], split(s, bought('2025-01-02'))[0]], [66148, 66079])
  assert.deepEqual(split(free(s, ['B'])), [66148, 53852, 0])
})

test('Die Abrechnung ist abgeschlossen, und ihr alter Stand nennt die fehlende Personenzahl nicht: Die heutige Rechnung sagt es (#1590)', () => {
  const garage = unit('G', { areaM2: 20, participates: false })
  const cases: [string, SnapshotSource, number][] = [
    ['Laden wird Wohnung', house([own('E', REBUILT), unit('B')], [tenancy('B', 0)], cost(SHOPS_40)), 84296],
    // 1.200 € × 100/120 = 1.000 €
    ['ohne Fläche, Garage außerhalb', house([own('E', { areaM2: 0 }), unit('B'), garage], [tenancy('B', 0)]), 100000],
    ['ohne Fläche', house([own('E', { areaM2: 0 }), unit('B')], [tenancy('B', 0)]), 120000]]
  for (const [label, s, cents] of cases) {
    const now = frozenSettlementOf(computeSettlement(snapshotOf(s, YEAR)))
    const { p, ...others } = now.selfUseByItem ?? assert.fail('Stand ohne Eigenanteile')
    const { selfWithoutBasisCents, ...before } = p ?? assert.fail('Position fehlt im Stand')
    assert.ok(selfWithoutBasisCents !== undefined, label)
    // Vor der Aufteilung je Position (#142) kannte der Stand nur die Summe.
    for (const [state, frozen] of [['heute', now], ['ohne das Feld', { ...now, selfUseByItem: { ...others, p: before } }], ['nur Summe', { ...now, selfUseByItem: null }]] as const) {
      const closed: SnapshotSource = { ...s, closedSettlements: [{ period: calendarPeriod(YEAR), closedAt: '2026-01-15T10:00:00.000Z', ...frozen }] }
      assert.equal(split(closed)[0], cents, `${label}, ${state}`)
      assert.match(stepsOf(closed), /fehlt die Personenzahl/, `${label}, ${state}`)
    }
  }
})

test('Eine eigene Wohnung ohne Personenzahl, eine zweite mit 0 Personen: Auch die Tage davor sind zum Teil privat (#1590)', () => {
  const [B, C] = [own('B', { selfPersons: 0 }), unit('C')]
  // Laden E 480 €, ab dem 01.07. die Wohnseite 720 € × 184/365 = 362,96 €, davor die Hälfte von 357,04 € für B: 1.021,48 €. Ab dem 02.01.: 1.021,58 €.
  const shop = house([own('E', REBUILT), B, C], [tenancy('C', 0)], cost(SHOPS_40))
  assert.deepEqual([split(shop)[0], split(shop, bought('2025-01-02'))[0]], [102148, 102158])
  assert.match(stepsOf(shop), /fehlt die Personenzahl.*\n.*teilt den Betrag dieser Tage nach Wohnfläche auf/)
  // Ohne Vorwegabzug: 1.200 € × (184 + 181/3)/365 = 803,29 €, und C trägt 1.200 € × 181/365 / 3 = 198,36 €.
  const plain = house([used('E', [[ALWAYS, 'vermietet'], ['2025-07-01', 'eigen']]), B, C], [tenancy('C', 0), tenancy('E', 0)])
  assert.deepEqual(split(free(plain, ['C'])), [80329, 19836, 19835])
})

test('Umbau und zeitweise ein Stellplatz außerhalb: Die Läden teilen weiter das ganze Jahr zusammen (#1592)', () => {
  // E bis 30.06. Laden, dann Wohnung mit einer Person. Laden 480 € × 100 × 181/(100 × 181 + 50 × 365) = 239,01 €, dazu auf der Wohnseite 200,12 € wie in der Abrechnung.
  const s = house([own('E', { ...REBUILT, selfPersons: 1 }), unit('S', { kind: 'gewerbe', areaM2: 50 }), unit('B'), used('G', [[ALWAYS, 'ausgenommen'], ['2025-09-10', 'vermietet']], { areaM2: 0.01, kind: 'stellplatz' })], [tenancy('S', 1), tenancy('B', 1)], cost(SHOPS_40))
  assert.deepEqual([split(s)[0], computeSettlement(snapshotOf(s, YEAR)).selfUsedShareCents], [43912, 43913])
})

test('Personenzahl und Fläche der eigenen Wohnung fehlen: Privat ist, was nach der Einheit außerhalb übrig bleibt (#1590)', () => {
  const item = cost({ amountCents: 18000 })
  const B = unit('B', { areaM2: 60 })
  const G = unit('G', { areaM2: 40, participates: false })
  assert.deepEqual(split(house([own('E', { areaM2: 0 }), B], [tenancy('B', 0)], item)), [18000, 0, 0])
  // Außerhalb 40 von 100 eingetragenen m²: 72 € gehen ab.
  assert.deepEqual(split(house([own('E', { areaM2: 0 }), B, G], [tenancy('B', 0)], item)), [10800, 0, 7200])
  // Hat ein Mieter Personen, ist die Einheit ohne Angaben vermutlich eine Garage: Nichts ändert sich, auch nicht am Leerstand daneben.
  const beside = house([own('E', { areaM2: 0 }), B, unit('L')], [tenancy('B', 1)], item)
  assert.deepEqual(split(beside), [0, 0, 18000])
  // Als Stellplatz eingetragen hat sie keinen Haushalt.
  assert.equal(split(house([own('E', { areaM2: 0, kind: 'stellplatz' }), B], [tenancy('B', 0)], item))[0], 0)
})

test('Einheit außerhalb, nach Personen: Erst geht ihr Teil ab, dann teilen alle Personentage der Besitzzeit (#1592)', () => {
  const small = { areaM2: 50 }
  const flats = [used('X', [[ALWAYS, 'vermietet'], ['2025-07-01', 'eigen']], { ...small, selfPersons: 1 }), unit('B', small)]
  const tenants = [tenancy('X', 4), tenancy('B', 1)]
  // 184 von 184 + 4 × 181 + 365 = 1.273 Personentagen; die Garage nimmt 0,01 von 100,01 m², 12 Cent, vorweg.
  assert.equal(split(house(flats, tenants))[0], 17345)
  assert.equal(split(house([...flats, unit('G', { areaM2: 0.01, participates: false })], tenants))[0], 17343)
  // C ab 01.07. außerhalb: 1.200 € × 184/365 / 3 = 201,64 € gehen ab; vom Rest 365 von 365 + 4 × 181 + 184 + 181 = 1.454 Personentagen.
  const halves = [{ from: '2010-01-01', persons: 4 }, { from: '2025-07-01', persons: 1 }]
  const part = house([own('E', { ...small, selfPersons: 1 }), unit('A', small), used('C', [[ALWAYS, 'vermietet'], ['2025-07-01', 'ausgenommen']], small)], [tenancy('A', 4, { personHistory: halves }), tenancy('C', 1)])
  assert.deepEqual(split(part), [25062, 0, 94938])
})

// Das Issue nennt 489,89 €. Der Betrag teilt jeden Abschnitt für sich, also gerade nicht im Verhältnis der Abrechnung, und widerspricht dem zweiten Beispiel aus
// #1592. Hier gilt überall dessen Regel.
test('Neben einer Einheit außerhalb nennt der Rechenweg die wirklichen Bewohner nach einer Unterbrechung (#1588, #1592)', () => {
  const s = (persons: number) => house([own('E', { selfPersons: 1 }), used('C', [[ALWAYS, 'vermietet'], ['2025-04-01', 'ausgenommen'], ['2025-07-01', 'vermietet']])], [tenancy('C', persons)])
  assert.match(stepsOf(s(3)), /Nach einer Unterbrechung im Jahr/)
  assert.doesNotMatch(stepsOf(s(1)), /Nach einer Unterbrechung/)
})

test('Tage ohne Personen neben einer zeitweise ausgenommenen Einheit wiegen wie in der Abrechnung (#1593)', () => {
  const s = (garage: number) => free(house([used('E', [[ALWAYS, 'vermietet'], ['2025-03-01', 'eigen']], { selfPersons: 1 }), unit('L', { kind: 'gewerbe', kindChanges: [{ from: '2025-04-09', kind: 'wohnung' }] }), unit('S', { kind: 'gewerbe' }),
    used('G', [[ALWAYS, 'ausgenommen'], ['2025-09-10', 'vermietet']], { areaM2: garage })], [tenancy('E', 0), tenancy('L', 0), tenancy('S', 0)], cost(SHOPS_40)), ['L'])
  // Wohnseite 720 €, je Tag 1,97260 €. G ist an 98 Tagen eine von 101 m², an 154 Tagen eine von 201 m²: 3,43 € gehen ab. Von den übrigen 716,57 € gehören E
  // 306 von 306 + 113 (G, leer) + 59 × 419/306 = 499,79 Personentagen: 438,73 €.
  // Der Laden L trägt wie in der Abrechnung 480 € × 98 von 98 + 365 Tagen: 101,60 €.
  assert.deepEqual(split(s(1)), [43873, 10160, 65967])
  // Fast ohne Fläche außerhalb ist es der Eigenanteil der Abrechnung.
  const billed = computeSettlement(snapshotOf(s(0.0001), YEAR)).selfUsedShareCents
  assert.equal(billed, 44083)
  assert.ok(Math.abs(split(s(0.0001))[0] - billed) <= 1)
})

const reads = (id: string, use: number): SnapshotSource['readings'] => [{ meterId: id, date: '2024-12-31', value: 0 }, { meterId: id, date: '2025-12-31', value: use }]
const water = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => cost({ category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', ...over })
const meters = (list: [string, string | null, number][]): Partial<SnapshotSource> => ({ meters: list.map(([id, unitId]) => ({ id, unitId, type: 'kaltwasser' as const, name: id, ...(id === 's' ? { scope: 'common' as const } : {}) })), readings: list.flatMap(([id, , use]) => reads(id, use)) })

test('Nur der Hauptzähler ist abgelesen: Eine Wohnung ohne Fläche zählt mit der durchschnittlichen der übrigen (#1609)', () => {
  const main = meters([['h', null, 100]])
  const s = (e: number, b: Partial<SnapshotUnit>, persons = 1) => house([own('E', { areaM2: e, selfPersons: 1 }), unit('B', b)], [tenancy('B', persons)], water(), main)
  assert.deepEqual(split(s(50, { areaM2: 0 })), [60000, 0, 60000])
  assert.match(stepsOf(s(50, { areaM2: 0 })), /100 m² \(ganzes Gebäude\)\n(.*\n)*Hinweis: Für B fehlt die Fläche\. .*\(50 m²\)/)
  assert.deepEqual(split(s(50, { areaM2: 50 })), [60000, 0, 60000])
  assert.doesNotMatch(stepsOf(s(50, { areaM2: 50 })), /fehlt die Fläche/)
  assert.deepEqual(split(s(0, { areaM2: 50 })), [60000, 0, 60000], 'der eigenen fehlt sie')
  // Vermutlich eine Garage, oder ausdrücklich ohne Wasser: 0 m² ist eine Angabe.
  for (const [b, persons] of [[{ areaM2: 0 }, 0], [{ areaM2: 0, kind: 'stellplatz' }, 1], [{ areaM2: 0, noConnection: ['kaltwasser'] }, 1]] as [Partial<SnapshotUnit>, number][]) assert.equal(split(s(50, b, persons))[0], 120000)
  // C unentgeltlich mit 50 m²: je ein Drittel, und der Rechenweg der Kürzung nennt dieselbe Fläche.
  const three = free(house([own('E', { areaM2: 50, selfPersons: 1 }), unit('B', { areaM2: 0 }), unit('C', { areaM2: 50 })], [tenancy('B', 1), tenancy('C', 1)], water(), main), ['C'])
  assert.deepEqual(split(three), [40000, 40000, 40000])
  assert.match(stepsOf(three), /× 50\/150 m² \(C\)/)
})

test('Zwischenzähler beim Vermieter: Eine Wohnung ohne Fläche trägt ihren Teil mit (#1609)', () => {
  // Hauptzähler 100, E und B je 35, der Zwischenzähler 30: E 420 € + 360 € × 95/(95 + 9 + 52) = 639,23 €. L mit 9 m² ist leer.
  const rest = { meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'landlord' as const, unitIds: null, subMeters: [{ meterId: 's', target: 'landlord' as const }] } }
  const s = (b: number) => house([own('E', { areaM2: 95, selfPersons: 1 }), unit('L', { areaM2: 9 }), unit('B', { areaM2: b })], [tenancy('B', 1)], water(rest), meters([['h', null, 100], ['s', null, 30], ['e', 'E', 35], ['b', 'B', 35], ['l', 'L', 0]]))
  for (const b of [0, 52]) assert.deepEqual(split(s(b)), [63923, 0, 56077], `${b} m²`)
  assert.match(stepsOf(s(0)), /Für B fehlt die Fläche\. .*\(52 m²\)/)
})

test('Nur der Hauptzähler ist abgelesen: Auch ein Lager, das Wohnung wird, und eine leere Wohnung ohne Fläche zählen mit; ein Stellplatz nicht (#1609)', () => {
  const s = (b: Partial<SnapshotUnit>, tenancies = [tenancy('B', 1)]) => house([own('E', { areaM2: 50, selfPersons: 1 }), unit('B', { areaM2: 0, ...b })], tenancies, water(), meters([['h', null, 100]]))
  const later = [tenancy('B', 1, { start: '2025-02-01' })]
  for (const x of [s({ kind: 'lager', kindChanges: [{ from: '2025-02-01', kind: 'wohnung' }] }, later), s({ kind: 'wohnung' }, [])]) {
    assert.deepEqual(split(x), [60000, 0, 60000])
    assert.match(stepsOf(x), /Für B fehlt die Fläche/)
  }
  for (const x of [s({ kind: 'stellplatz' }), s({}, [])]) assert.deepEqual(split(x), [120000, 0, 0])
})

test('Fehlt jeder Wohnung ohne Messwert die Fläche, nennt der Rechenweg die gleichen Teile (#1609)', () => {
  const s = (e: number) => house([own('E', { areaM2: e, selfPersons: 1 }), unit('B', { areaM2: 0 }), unit('C')], [tenancy('B', 1), tenancy('C', 1)], water(), meters([['h', null, 100], ['c', 'C', 35]]))
  assert.deepEqual(split(s(0)), [39000, 0, 81000])
  assert.match(stepsOf(s(0)), /Für B und E fehlen Messwert und Fläche\. .*zu gleichen Teilen/)
  assert.doesNotMatch(stepsOf(s(50)), /zu gleichen Teilen/)
})

// Zufallsbestände ohne Sollwert je Fall. Eine Einheit wechselt bis zu zweimal die Nutzung, ihr Mietverhältnis läuft durch und ändert seine Personenzahl.
type Drawn = { source: SnapshotSource; label: string; persons: number[]; own: boolean; broken: boolean; away: boolean }
const AMOUNT = 1000000
function draw(seed: number, key: SnapshotCostItem['key'], uses: readonly Use[], zeros: boolean): Drawn {
  const rnd = makeRng(seed * 113 + 1592)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const persons: number[] = []
  const amount = (): number => { const n = int(zeros ? 0 : 1, 4); persons.push(n); return n }
  const flats = Array.from({ length: int(2, 4) }, (_, i) => {
    const cuts = [int(5, 180), int(185, 360)].slice(0, int(0, 2))
    const phases = [ALWAYS, ...cuts.map(day)].map((from): [string, Use] => [from, uses[int(0, uses.length - 1)] ?? 'vermietet'])
    const change = rnd() < 0.5 ? int(5, 360) : null
    const [first, second] = [amount(), amount()]
    return { unit: used(`u${i}`, phases, { areaM2: int(30, 90), selfPersons: amount() }), phases, tenancy: tenancy(`u${i}`, first, change === null ? {} : { personHistory: [{ from: '2010-01-01', persons: first }, { from: day(change), persons: second }] }) }
  })
  const kinds = flats.map((x) => x.phases.map((p) => p[1]))
  return {
    source: free(house(flats.map((x) => x.unit), flats.map((x) => x.tenancy), cost({ amountCents: AMOUNT, key, ...(key === 'custom' ? { customShares: Object.fromEntries(flats.map((x) => [x.unit.id, 100 / flats.length])) } : {}) })), ['u0']),
    label: `Startwert ${seed}, ${key}, ${JSON.stringify(flats.map((x) => [x.phases, x.unit.areaM2, x.unit.selfPersons, x.tenancy.persons, x.tenancy.personHistory]))}`,
    persons, own: kinds.some((k) => k.includes('eigen')), broken: kinds.some((k) => k[0] === 'vermietet' && k[1] !== 'vermietet' && k[2] === 'vermietet'), away: kinds.some((k) => k.includes('ausgenommen')),
  }
}
const KEYS = ['persons', 'persons', 'area', 'units', 'custom'] as const

test('Eine Garage mit 0,01 m² das ganze Jahr außerhalb ändert den privaten Teil und die Kürzung höchstens um Cent, bei jedem Schlüssel (#1592)', () => {
  const failures: string[] = []
  const seen = new Map<string, number>()
  for (let seed = 1; seed <= 1000; seed++) {
    const key = KEYS[seed % KEYS.length] ?? 'persons'
    const c = draw(seed, key, ['vermietet', 'vermietet', 'eigen'], false)
    const item = c.source.costItems[0] ?? assert.fail()
    const garage: SnapshotSource = { ...c.source, units: [...c.source.units, unit('g', { areaM2: 0.01, participates: false })], costItems: [key === 'custom' ? { ...item, customShares: { ...item.customShares, g: 0 } } : item] }
    for (const more of [{}, bought(day(1 + (seed % 300)))]) {
      const [without, tiny] = [split(c.source, more), split(garage, more)]
      if (without.some((x, i) => Math.abs(x - (tiny[i] ?? 0)) > (AMOUNT * 0.01) / 60 + 5)) failures.push(`${c.label}, ${JSON.stringify(more)}: ohne ${without}, mit ${tiny}`)
    }
    for (const t of [key, ...(c.own ? ['eigen'] : []), ...(c.broken ? ['Unterbrechung'] : [])]) seen.set(t, (seen.get(t) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 4), [], `${failures.length} Abweichungen`)
  for (const t of [...new Set(KEYS), 'eigen', 'Unterbrechung']) assert.ok((seen.get(t) ?? 0) >= 40, `${t} kommt zu selten vor: ${seen.get(t)}`)
})

test('Ein Kauf am 02.01. ändert den privaten Teil nach Personen nur um den einen Tag, auch nach Eigennutzung zwischendurch und neben einer Einheit außerhalb (#1588, #1592)', () => {
  const failures: string[] = []
  const seen = new Map<string, number>()
  for (let seed = 1; seed <= 900; seed++) {
    const c = draw(seed, 'persons', ['vermietet', 'vermietet', 'eigen', ...(seed % 2 ? ['ausgenommen' as const] : [])], false)
    const [none, first, second] = [split(c.source), split(c.source, bought('2025-01-01')), split(c.source, bought('2025-01-02'))]
    if (String(none) !== String(first)) failures.push(`${c.label}: ohne Kauf ${none}, Kauf am 01.01. ${first}`)
    // Höchstens 4 Personen in jeder von 4 Wohnungen am 1. Januar, sonst mindestens eine im Haus: So viel mehr als ein 365stel kann der Tag wiegen.
    if (none.some((x, i) => Math.abs(x - (second[i] ?? 0)) > (AMOUNT * 2 * 16) / 365)) failures.push(`${c.label}: ohne Kauf ${none}, Kauf am 02.01. ${second}`)
    for (const t of [...(c.own ? ['eigen'] : []), ...(c.broken ? ['Unterbrechung'] : []), ...(c.away ? ['außerhalb'] : [])]) seen.set(t, (seen.get(t) ?? 0) + 1)
  }
  assert.deepEqual(failures.slice(0, 4), [], `${failures.length} Abweichungen`)
  for (const t of ['eigen', 'Unterbrechung', 'außerhalb']) assert.ok((seen.get(t) ?? 0) >= 40, `${t} kommt zu selten vor: ${seen.get(t)}`)
})

// Die Verteilung nach Personen, unabhängig gerechnet: Tag für Tag die wirklichen Personentage, vorweg der Teil der Einheiten außerhalb nach Fläche.
test('Nach Personen, Tag für Tag nachgerechnet: eigene Personentage durch alle, nach Abzug der Einheiten außerhalb (#1588, #1592)', () => {
  const failures: string[] = []
  let [checked, changed] = [0, 0]
  for (let seed = 1; seed <= 900; seed++) {
    const c = draw(seed, 'persons', ['vermietet', 'vermietet', 'eigen', ...(seed % 2 ? ['ausgenommen' as const] : [])], false)
    const from = seed % 3 === 0 ? 1 + (seed % 200) : 0
    const area = c.source.units.reduce((a, u) => a + u.areaM2, 0)
    let [outside, mine, all, carried] = [0, 0, 0, true]
    for (let k = from; k < 365; k++) {
      let inside = 0
      for (const u of c.source.units) {
        const usage = (u.usageChanges ?? []).filter((x) => x.from <= day(k)).at(-1)?.usage
        const t = c.source.tenancies.find((x) => x.unitId === u.id) ?? assert.fail()
        if (usage === 'ausgenommen') { outside += u.areaM2 / area; continue }
        const n = usage === 'eigen' ? u.selfPersons ?? 0 : t.personHistory.length === 0 ? t.persons ?? 0 : t.personHistory.filter((h) => h.from <= day(k)).at(-1)?.persons ?? 0
        inside += n
        if (usage === 'eigen') mine += n
      }
      all += inside
      carried &&= inside > 0
    }
    // Ein Tag, an dem alle außerhalb sind, hat in der Abrechnung ein eigenes Gewicht; darum geht es hier nicht.
    if (!carried || !c.own) continue
    checked++
    const want = (AMOUNT * (1 - outside / (365 - from)) * mine) / all
    const got = split(c.source, from === 0 ? {} : bought(day(from)))[0]
    if (Math.abs(got - want) > 3) failures.push(`${c.label}, ab ${day(from)}: ${got} statt ${want}`)
    if (c.broken) changed++
  }
  assert.deepEqual(failures.slice(0, 4), [], `${failures.length} von ${checked} Abweichungen`)
  assert.ok(checked >= 300 && changed >= 40, `${checked} Bestände, ${changed} mit Unterbrechung`)
})

test('Privat, unentgeltlich und abziehbar ergeben die Kosten, keiner ist negativ, auch mit 0 oder fehlenden Personen und Flächen', () => {
  const failures: string[] = []
  for (let seed = 1; seed <= 900; seed++) {
    const c = draw(seed, KEYS[seed % KEYS.length] ?? 'persons', ['vermietet', 'eigen', 'ausgenommen'], true)
    const rnd = makeRng(seed * 7 + 1590)
    const s = { ...c.source, units: c.source.units.map((u): SnapshotUnit => ({ ...u, ...(rnd() < 0.5 ? { selfPersons: undefined } : {}), ...(rnd() < 0.3 ? { areaM2: 0 } : {}), ...(rnd() < 0.3 ? REBUILT : {}) })),
      costItems: c.source.costItems.map((x) => (seed % 2 && x.key !== 'custom' ? { ...x, ...SHOPS_40 } : x)) }
    for (const more of [{}, bought(day(1 + (seed % 330)))]) {
      const parts = split(s, more)
      if (parts.reduce((a, x) => a + x, 0) !== AMOUNT || parts.some((x) => x < 0)) failures.push(`${c.label}: ${parts}`)
    }
  }
  assert.deepEqual(failures.slice(0, 4), [], `${failures.length} Abweichungen`)
})
