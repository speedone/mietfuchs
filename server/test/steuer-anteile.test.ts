// Verbilligte Vermietung: Der Anteil jeder Wohnung an einer Position, von Hand gerechnet (#1442, #1451 bis #1454, #1458, #1467, #1418).
//
// Die Quote ist hier praktisch 0 (testing/taxShares.ts): Der unentgeltliche Teil einer Wohnung ist ihr ganzer Anteil.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { snapshotOf } from '../src/snapshot.ts'
import type { Snapshot, SnapshotCostItem, SnapshotMeter, SnapshotSource, SnapshotTenancy, SnapshotUnit } from '../src/snapshot.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { taxReport } from '../src/calc.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { paysNothing, taxSharesOf } from '../testing/taxShares.ts'

const YEAR = 2025
type Changes = NonNullable<SnapshotUnit['usageChanges']>
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2010-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2010-01', monthlyCents: 0 }], directCharges: paysNothing(YEAR), ...over,
})
const cost = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({ id: 'p', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'p', amountCents: 120000, key: 'area', ...over })
const water = (id: string, unitId: string | null, ...values: [string, number][]): { meter: SnapshotMeter; readings: SnapshotSource['readings'] } => ({
  meter: { id, unitId, type: 'kaltwasser', name: id }, readings: values.map(([date, value]) => ({ id: id + date, meterId: id, date, value })),
})
const year = (id: string, unitId: string | null, value: number): ReturnType<typeof water> => water(id, unitId, ['2024-12-31', 0], ['2025-12-31', value])
const rest = (key: 'area' | 'persons' | 'landlord'): Partial<SnapshotCostItem> => ({ category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', meterRest: { referenceMeterId: null, behindMeterIds: null, key, unitIds: null, subMeters: [] } })
const house = (units: SnapshotUnit[], tenancies: SnapshotTenancy[], item: SnapshotCostItem, meters: ReturnType<typeof water>[] = []): SnapshotSource => ({
  units, tenancies, costItems: [item], meters: meters.map((m) => m.meter), readings: meters.flatMap((m) => m.readings), payments: [], closedSettlements: [],
})
const cuts = (s: SnapshotSource, ownership?: Snapshot['ownership']): Record<string, number> => Object.fromEntries(taxSharesOf(s, YEAR, 'p', ownership ? { ownership } : {}).cuts)
const OUT_FROM_JULY: Changes = [{ from: '2025-07-01', usage: 'ausgenommen' }]
const BOUGHT = { from: '2025-07-01' }

test('Rest des Hauptzählers neben Wohnungen außerhalb: Er wird nur einmal vergeben (#1454)', () => {
  // Wasser 1.200 €, Hauptzähler 200 m³, A 10, D 30, B 60, Rest 100 nach Fläche, also 6 € je m³. A und D ab 01.07. außerhalb.
  // Vom Rest, 600 €, gehört jeder ein Drittel, auch in ihrer Zeit außerhalb (#163): A 60 + 200 €, D 180 + 200 €, B 360 + 200 €.
  const s = (outside: Changes): SnapshotSource => house([unit('A', { usageChanges: outside }), unit('D', { usageChanges: outside }), unit('B')], [tenancy('a', 'A'), tenancy('d', 'D'), tenancy('b', 'B')], cost(rest('area')),
    [year('H', null, 200), year('mA', 'A', 10), year('mD', 'D', 30), year('mB', 'B', 60)])
  // Kauf am 01.07.: In der Besitzzeit sind beide außerhalb, die Anteile bleiben. Gerechnet wird mit den vollen Cent der Abrechnung, bis auf einen.
  for (const owned of [undefined, BOUGHT]) {
    const got = cuts(s(OUT_FROM_JULY), owned)
    for (const [id, cents] of [['a', 26000], ['d', 38000], ['b', 56000]] as const) assert.ok(Math.abs((got[id] ?? 0) - cents) <= 1, `${id}: ${got[id]} statt ${cents}`)
  }
})

test('Gleich große Wohnungen, Kosten nach Fläche: Jede hat die Hälfte, bei jeder Vereinbarung und jeder Lage der Zeit außerhalb (#1442, #1458)', () => {
  const models: [string, Partial<SnapshotTenancy>, Partial<SnapshotCostItem>][] = [
    ['Abrechnung', {}, {}], ['Pauschale', { costModel: 'flatRate' }, {}], ['Inklusivmiete', { costModel: 'inclusive' }, {}], ['nicht vereinbart', {}, { notAgreedTenancyIds: ['a'] }],
    ['ganz selbst erledigt', { caretakerTasks: [{ task: 'Gartenpflege', from: '2010-01' }] }, { category: 'Gartenpflege', doneByCaretaker: true }],
    ['ab Juli selbst erledigt', { caretakerTasks: [{ task: 'Gartenpflege', from: '2025-07' }] }, { category: 'Gartenpflege', doneByCaretaker: true }],
    ['bis März selbst erledigt', { caretakerTasks: [{ task: 'Gartenpflege', from: '2010-01', until: '2025-03' }] }, { category: 'Gartenpflege', doneByCaretaker: true }],
  ]
  const away: [string, Changes][] = [
    ['nie', []], ['ein Tag', [{ from: '2025-01-15', usage: 'ausgenommen' }, { from: '2025-01-16', usage: 'vermietet' }]],
    ['April bis Juni', [{ from: '2025-04-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }]], ['ab Juli', OUT_FROM_JULY],
    ['bis März', [{ from: '2020-01-01', usage: 'ausgenommen' }, { from: '2025-04-01', usage: 'vermietet' }]],
  ]
  const wrong: string[] = []
  for (const [model, over, item] of models) for (const [place, usageChanges] of away) for (const [owned, ownership] of [['ganz', undefined], ['Kauf', BOUGHT], ['Verkauf', { transferMonth: '2025-07' }]] as const) {
    const got = cuts(house([unit('A', { usageChanges }), unit('B')], [tenancy('a', 'A', over), tenancy('b', 'B')], cost(item)), ownership)
    // 1.200 € × 1/2. Die Abrechnung bucht volle Cent, im halben Jahr zählt ihr Rest-Cent doppelt.
    if (Math.abs((got.a ?? 0) - 60000) > 2 || Math.abs((got.b ?? 0) - 60000) > 2) wrong.push(`${model}, außerhalb ${place}, ${owned}: ${got.a} / ${got.b}`)
  }
  assert.deepEqual(wrong, [])
})

test('Privater Teil: Ein einziger Tag außerhalb ändert nur diesen Tag (#1467)', () => {
  // Müll 1.200 € nach Personen, A 3, eigene Wohnung 1, C 2, je 50 m²: privat 200 €. C am 31.12. außerhalb: Die Abrechnung zählt
  // An 364 Tagen ist es ein Sechstel (1.200 € × 364/365 / 6 = 199,45 €), an einem Tag gehört C ein Drittel nach Fläche, vom Rest
  // (1.200 € / 365 × 2/3 = 2,19 €) der eigenen Wohnung ein Viertel, 0,55 €.
  const s = (usageChanges: Changes): SnapshotSource => house([unit('A'), unit('S', { participates: false, selfUsed: true, selfPersons: 1 }), unit('C', { usageChanges })],
    [tenancy('a', 'A', { persons: 3 }), tenancy('c', 'C', { persons: 2 })], cost({ category: 'Müllbeseitigung', key: 'persons' }))
  assert.equal(taxSharesOf(s([]), YEAR, 'p').privateCents, 20000)
  assert.equal(taxSharesOf(s([{ from: '2025-12-31', usage: 'ausgenommen' }]), YEAR, 'p').privateCents, 20000)
})

test('Vorwegabzug und Rest nach Personen im Kaufjahr: Die Besitzzeit rechnet wie die Abrechnung (#1418)', () => {
  // Müll 365 €, 1 € je Tag, 40 % vorweg für den Laden. Laden leer bis 30.06.; A eine Person, eigene Wohnung ohne Personenzahl. Kauf 01.10.:
  // A trägt die übrigen 60 % allein: 365 € × 60 % = 219 €.
  const units = [unit('A'), unit('S', { participates: false, selfUsed: true }), unit('L', { kind: 'gewerbe' })]
  const tenancies = [tenancy('a', 'A'), tenancy('l', 'L', { start: '2025-07-01' })]
  const bought = { from: '2025-10-01' }
  assert.equal(cuts(house(units, tenancies, cost({ category: 'Müllbeseitigung', key: 'persons', amountCents: 36500, commercialShare: { mode: 'percent', basisPoints: 4000 } })), bought).a, 21900)
  // Wasser 365 €, Hauptzähler 365, A 100, eigene Wohnung 50, B 65 und leer bis 30.06., Rest 150 nach Personen (A und B je 1, die eigene
  // Wohnung ohne Angabe): ab Oktober A 100 + 75 von 365 m³ = 175 €.
  const w = house([unit('A'), unit('S', { participates: false, selfUsed: true }), unit('B')], [tenancy('a', 'A'), tenancy('b', 'B', { start: '2025-07-01' })], cost({ ...rest('persons'), amountCents: 36500 }),
    [year('H', null, 365), year('mA', 'A', 100), year('mS', 'S', 50), year('mB', 'B', 65)])
  assert.equal(cuts(w, bought).a, 17500)
})

test('Vorwegabzug und Rest des Hauptzählers: die beiden Beispiele aus #1418', () => {
  // G Gewerbe, A Gewerbe ab 01.07., B Wohnung: 1.000 €, 30 % vorweg. In der Besitzzeit ist B an jedem Tag die einzige Wohnung: 700 € (#1519).
  const mixed = house([unit('G', { kind: 'gewerbe' }), unit('A', { kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' }] }), unit('B')],
    [tenancy('g', 'G'), tenancy('a', 'A'), tenancy('b', 'B')], cost({ amountCents: 100000, commercialShare: { mode: 'percent', basisPoints: 3000 } }))
  assert.equal(cuts(mixed, BOUGHT).b, 70000)
  // Stände 31.12., 30.06., 31.12.: A 0, 0, 400; B 0, 400, 500; Hauptzähler 0, 450, 1.000. In der Besitzzeit Rest 50, je zur Hälfte:
  // B 1.000 € × 125/550 = 227,27 €.
  const half = (id: string, u: string | null, a: number, b: number): ReturnType<typeof water> => water(id, u, ['2024-12-31', 0], ['2025-06-30', a], ['2025-12-31', b])
  const s = house([unit('A'), unit('B')], [tenancy('a', 'A'), tenancy('b', 'B')], cost({ ...rest('area'), amountCents: 100000 }), [half('H', null, 450, 1000), half('mA', 'A', 0, 400), half('mB', 'B', 400, 500)])
  assert.equal(cuts(s, BOUGHT).b, 22727)
})

test('Vereinbarte Anteile, die nicht 100 % ergeben: Der Anteil der Wohnung bleibt der vereinbarte Teil (#1458)', () => {
  // 1.200 €, A an einem Teil des Jahres außerhalb. Je 30 %: Die übrigen 40 % (480 €) gehören beiden je zur Hälfte (#1509). Je 80 %: im Verhältnis, also je die Hälfte.
  const of = (share: number): number => cuts(house([unit('A', { usageChanges: OUT_FROM_JULY }), unit('B')], [tenancy('a', 'A'), tenancy('b', 'B')], cost({ key: 'custom', customShares: { A: share, B: share } }))).a ?? 0
  assert.deepEqual([of(50), of(30), of(80)], [60000, 60000, 60000])
})

test('Wohnung außerhalb bei Kosten nach Personen: Ihr Teil geht nach Fläche, die übrigen teilen den Rest des Abziehbaren (#1442)', () => {
  // 1.200 €, A eine, C drei Personen, C ab 01.07. außerhalb. Jeder Tag wiegt gleich viel. Bis 30.06. sind es 1.200 € × 181/365 = 595,07 € im
  // Verhältnis 1 : 3: 148,77 € und 446,30 €. Danach 604,93 €: C nach Fläche die Hälfte, A der Rest, je 302,47 €.
  const s = (more: SnapshotUnit[]): SnapshotSource => house([unit('A'), unit('C', { usageChanges: OUT_FROM_JULY }), ...more], [tenancy('a', 'A'), tenancy('c', 'C', { persons: 3 })], cost({ category: 'Müllbeseitigung', key: 'persons' }))
  assert.deepEqual(cuts(s([])), { a: 45123, c: 74877 })
  // Dazu eine eigene Wohnung mit einer Person: Bis 30.06. teilen sich 595,07 € im Verhältnis 1 : 3 : 1 (119,01 €, 357,04 €, 119,01 €), danach
  // 604,93 € zu je einem Drittel (201,64 €): privat 320,66 €, A ebenso, C 558,68 €.
  const own = taxSharesOf(s([unit('S', { participates: false, selfUsed: true, selfPersons: 1 })]), YEAR, 'p')
  assert.deepEqual([own.privateCents, own.cuts.get('a'), own.cuts.get('c')], [32066, 32066, 55868])
})

test('Wohnung ohne Zähler, der Rest des Hauptzählers bleibt beim Vermieter: Der Rest ist ihr Verbrauch (#1451)', () => {
  // Wasser 1.200 €, Hauptzähler 200, A 60, C 40, B ohne Zähler, 6 € je m³. A 360 €, C 240 €, Rest 600 €. Nur B hat keinen
  // Zähler, also ist der Rest ihr Verbrauch; A und C bleiben unverändert.
  const got = cuts(house([unit('A'), unit('B'), unit('C')], [tenancy('a', 'A'), tenancy('b', 'B'), tenancy('c', 'C')], cost(rest('landlord')), [year('H', null, 200), year('mA', 'A', 60), year('mC', 'C', 40)]))
  assert.deepEqual(got, { a: 36000, b: 60000, c: 24000 })
})

test('Eigennutzung endet im Jahr, daneben eine Wohnung außerhalb: Ihr privater Teil zählt nur bis dahin (#1442)', () => {
  // Kosten nach Einheiten, drei gleiche Wohnungen: S selbst genutzt bis 31.03., danach leer; C ab 01.07. außerhalb. Jede Wohnung ein Drittel:
  // A 400 €, C 400 €, privat 400 € × 90/365 = 98,63 €.
  const got = taxSharesOf(house([unit('A'), unit('S', { selfPersons: 1, usageChanges: [{ from: '2010-01-01', usage: 'eigen' }, { from: '2025-04-01', usage: 'vermietet' }] }), unit('C', { usageChanges: OUT_FROM_JULY })],
    [tenancy('a', 'A'), tenancy('c', 'C')], cost({ key: 'units' })), YEAR, 'p')
  assert.deepEqual([got.privateCents, got.cuts.get('a'), got.cuts.get('c')], [9863, 40000, 40000])
})

test('Vorauszahlungen in der Zeit außerhalb: Auch die für Heizkosten zählen zum Entgelt (#1423)', () => {
  // Miete 200 €, Vorauszahlung 50 € und für Heizkosten 60 €, ab 01.07. außerhalb: 6 × 110 € = 660 €.
  const s = house([unit('A', { usageChanges: OUT_FROM_JULY, localRents: [{ from: '2010-01', monthlyCents: 100000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }), unit('B')],
    [tenancy('a', 'A', { baseRents: [{ from: '2010-01', monthlyCents: 20000 }], prepayments: [{ from: '2010-01', monthlyCents: 5000 }], heatingPrepayments: [{ from: '2010-01', monthlyCents: 6000 }], directCharges: [] }), tenancy('b', 'B')], cost())
  const t = taxReport(snapshotOf(s, YEAR)).cheapRent?.units[0]?.tenancies[0]
  // Umlagen: 600 € × 181/365 = 297,53 € laut Abrechnung und 660 €.
  assert.deepEqual([t?.prepaidOutsideCents, t?.chargesCents, t?.entgeltCents], [66000, 95753, 240000 + 95753])
})

test('Mieter heizt selbst und Wohnung zeitweise außerhalb: Ein Eintrag nur für diese Zeit hebt die Untergrenze nicht auf (#1423)', () => {
  const of = (directCharges: SnapshotTenancy['directCharges']) => {
    const s = house([unit('A', { usageChanges: OUT_FROM_JULY, localRents: [{ from: '2010-01', monthlyCents: 100000, source: 'Mietspiegel', sourceDate: '2024-01-01' }] }), unit('B')],
      [tenancy('a', 'A', { baseRents: [{ from: '2010-01', monthlyCents: 20000 }], heatingModel: 'selfSupply', directCharges }), tenancy('b', 'B')], cost())
    const r = taxReport(snapshotOf(s, YEAR))
    return [r.cheapRent?.units[0]?.tenancies[0]?.verdict, r.cheapRent?.units[0]?.tenancies[0]?.heatingFrom, r.expenses.gratuitousCents]
  }
  // Für Januar bis Juni fehlt noch, was der Mieter für seine Heizung zahlt.
  assert.deepEqual(of([{ from: '2025-07', monthlyCents: 0 }]).slice(0, 1), ['lowerBound'])
  assert.equal(of([{ from: '2025-07', monthlyCents: 0 }])[2], undefined)
  // Für beide Zeiten beantwortet: 2.400 € + 297,53 € von 12.000 €, 22,47 %. Anteil 600 € × (1 − 0,224794…) = 465,12 €.
  assert.deepEqual(of([{ from: '2025-01', monthlyCents: 0 }, { from: '2025-07', monthlyCents: 0 }]), ['split', undefined, 46512])
})

const report = (s: SnapshotSource, ownership?: Snapshot['ownership']): ReturnType<typeof taxReport> => taxReport({ ...snapshotOf(s, YEAR), ...(ownership ? { ownership } : {}) })
const local = (monthlyCents: number): Partial<SnapshotUnit> => ({ localRents: [{ from: '2010-01', monthlyCents, source: 'Mietspiegel', sourceDate: '2024-01-01' }] })
const pays = (monthlyCents: number, over: Partial<SnapshotTenancy>): Partial<SnapshotTenancy> => ({ baseRents: [{ from: '2010-01', monthlyCents }], ...over })

test('Einzelbeträge im Kaufjahr: Wer keinen hat, trägt nichts, und eine Zeit außerhalb ändert an den Beträgen nichts (#1413, #1458, #1501)', () => {
  // A und B je 600 € laut Rechnung. In A wohnte bis zum Kauf am 01.07. jemand ohne Einzelbetrag: In der Besitzzeit bleibt je die Hälfte.
  const amounts = cost({ category: 'Müllbeseitigung', key: 'amounts', tenancyAmounts: { a: 60000, b: 60000 } })
  const s = house([unit('A'), unit('B')], [tenancy('x', 'A', { end: '2025-06-30', costModel: 'flatRate' }), tenancy('a', 'A', { start: '2025-07-01', costModel: 'flatRate' }), tenancy('b', 'B', { costModel: 'flatRate' })], amounts)
  const got = cuts(s, BOUGHT)
  // Der Betrag von B gilt für das ganze Jahr, der von A für 184 Tage, die alle in die Besitzzeit fallen: 600 € zu 600 € × 184/365 = 302,47 €.
  assert.deepEqual([got.a, got.b], [79781, 40219])
  // A von April bis Juni außerhalb, der Mieter wohnt weiter dort: Beide Beträge gelten für 365 Tage, 184 davon in der Besitzzeit, also je die Hälfte.
  // Mit Pauschale steht derselbe Anteil beim Vermieter.
  for (const model of [{}, { costModel: 'flatRate' as const }]) {
    const back = house([unit('A', { usageChanges: [{ from: '2025-04-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }] }), unit('B')], [tenancy('a', 'A', model), tenancy('b', 'B', model)], amounts)
    assert.deepEqual(cuts(back, BOUGHT), { a: 60000, b: 60000 })
  }
})

test('Hauswart im Kaufjahr: Wer die Arbeit nur vor dem Kauf selbst erledigt hat, nimmt den übrigen nichts (#1442)', () => {
  // A erledigt die Gartenpflege bis März selbst und zieht am 30.06. aus, danach steht A leer. Kauf am 01.07.: B trägt die Hälfte.
  const s = house([unit('A'), unit('B')], [tenancy('a', 'A', { end: '2025-06-30', caretakerTasks: [{ task: 'Gartenpflege', from: '2010-01', until: '2025-03' }] }), tenancy('b', 'B')], cost({ category: 'Gartenpflege', doneByCaretaker: true }))
  assert.ok(Math.abs((cuts(s, BOUGHT).b ?? 0) - 60000) <= 1, `${cuts(s, BOUGHT).b}`)
})

test('Kauf am Tag der Rückkehr: Ein Eintrag „direkt gezahlt 0 €“ aus der Zeit außerhalb beantwortet die Frage auch für die Besitzzeit (#1423)', () => {
  const s = house([unit('A', { ...local(100000), usageChanges: [{ from: '2025-03-01', usage: 'ausgenommen' }, { from: '2025-07-01', usage: 'vermietet' }] }), unit('B')],
    [tenancy('a', 'A', pays(20000, { directCharges: [{ from: '2025-03', monthlyCents: 0 }] })), tenancy('b', 'B')], cost())
  const t = report(s, BOUGHT).cheapRent?.units[0]?.tenancies[0]
  assert.deepEqual([t?.verdict, t?.unbilled], ['split', undefined])
})

test('Eintrag „direkt gezahlt“ läuft nach der Rückkehr weiter: Die Karte nennt den Betrag, der neben den Umlagen zählt (#1423)', () => {
  // Miete 500 € von 1.000 €. Juli bis Dezember 2024 außerhalb, dafür 250 € im Monat eingetragen; ab 2025 zählt wieder die Abrechnung mit 600 €.
  const of = (more: { from: string; monthlyCents: number }[]) => {
    const s = house([unit('A', { ...local(100000), usageChanges: [{ from: '2024-07-01', usage: 'ausgenommen' }, { from: '2025-01-01', usage: 'vermietet' }] }), unit('B')],
      [tenancy('a', 'A', pays(50000, { directCharges: [{ from: '2024-07', monthlyCents: 25000 }, ...more] })), tenancy('b', 'B')], cost())
    const t = report(s).cheapRent?.units[0]?.tenancies[0]
    return [t?.quotePercent, t?.directAfterReturn]
  }
  assert.deepEqual(of([]), [80, { from: '2025-01', cents: 300000 }])
  assert.deepEqual(of([{ from: '2025-01', monthlyCents: 0 }]), [55, undefined])
})

test('Höchste denkbare Umlagen einer offenen Zeit: Was direkt gezahlt ist, zählt nicht noch einmal (#1423)', () => {
  // Ortsüblich 1.000 €, Miete 80 €, seit jeher 200 € direkt. Oktober bis Dezember außerhalb: Entgelt 12 × 280 € + 600 € × 273/365 = 3.808,77 €.
  // Höchstens kommen 3 × (1.000 − 80 − 200) € = 2.160 € dazu, zusammen 5.968,77 €, unter 50 % von 12.000 €: gekürzt wird.
  const s = house([unit('A', { ...local(100000), usageChanges: [{ from: '2025-10-01', usage: 'ausgenommen' }] }), unit('B')], [tenancy('a', 'A', pays(8000, { directCharges: [{ from: '2010-01', monthlyCents: 20000 }] })), tenancy('b', 'B')], cost())
  const t = report(s).cheapRent?.units[0]?.tenancies[0]
  assert.deepEqual([t?.verdict, t?.entgeltCents, t?.unbilled?.length], ['split', 380877, 1])
})

test('Eine Einheit, die an der Position nicht teilnimmt, ändert keinen Anteil, auch wenn sie zeitweise außerhalb ist (#1442)', () => {
  // A eine Person, D bis September drei, danach eine; C ab 01.06. außerhalb. X nimmt nicht teil und ist ab 01.10. außerhalb.
  const s = (usageChanges: Changes): SnapshotSource => house([unit('A'), unit('D'), unit('C', { usageChanges: [{ from: '2025-06-01', usage: 'ausgenommen' }] }), unit('X', { usageChanges })],
    [tenancy('a', 'A'), tenancy('c', 'C'), tenancy('d', 'D', { persons: 3, personHistory: [{ from: '2010-01-01', persons: 3 }, { from: '2025-10-01', persons: 1 }] })],
    cost({ category: 'Müllbeseitigung', key: 'persons', participantUnitIds: ['A', 'C', 'D'] }))
  assert.deepEqual(cuts(s([{ from: '2025-10-01', usage: 'ausgenommen' }])), cuts(s([])))
  // Ohne Zähler fehlt ihr an dieser Position nichts, also fordert auch kein Hinweis eine Ablesung.
  const w = house([unit('A', local(100000)), unit('X', local(100000))], [tenancy('a', 'A', pays(20000, {})), tenancy('x', 'X', pays(20000, {}))],
    cost({ category: 'Wasser/Abwasser', key: 'meter', meterType: 'kaltwasser', participantUnitIds: ['A'] }), [year('mA', 'A', 100)])
  assert.deepEqual(report(w).cheapRent?.units.map((u) => [u.unitId, u.gratuitousCents > 0, u.notes?.length ?? 0]), [['A', true, 0], ['X', false, 0]])
})

test('Abzug für Betriebsstrom: Er folgt der Vereinbarung seiner Stromrechnung (#1458)', () => {
  // Allgemeinstrom 1.200 €, mit A nicht vereinbart, 200 € davon Betriebsstrom, den der Messdienst abrechnet: Für A und B je die Hälfte des Abzugs.
  const power = { category: 'Beleuchtung/Allgemeinstrom' }
  const s = house([unit('A'), unit('B')], [tenancy('a', 'A'), tenancy('b', 'B')], cost({ ...power, amountCents: -20000, operatingPower: 'deduction', operatingPowerGeneralId: 'strom', operatingPowerReported: true }))
  s.costItems.unshift(cost({ ...power, id: 'strom', notAgreedTenancyIds: ['a'] }))
  const heatingPlants: Snapshot['heatingPlants'] = [{ id: 'h', energy: 'gas', method: 'service', source: 'building', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: [{ unitId: 'A', heatedAreaM2: null }, { unitId: 'B', heatedAreaM2: null }] }]
  assert.deepEqual(Object.fromEntries(taxSharesOf(s, YEAR, 'p', { heatingPlants }).cuts), { a: -10000, b: -10000 })
})

test('Nach Personen, dem verbilligten Mieter fehlt die Personenzahl: Sein Teil geht nach Fläche und Tagen, wie bei anderen fehlenden Angaben (#1617)', () => {
  // 1.200 €, A und B je 50 m², A mit 0 Personen. In der Abrechnung trägt B alles; für die Kürzung gehört A nach Fläche die Hälfte, B der Rest.
  const byPersons = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => cost({ category: 'Müllbeseitigung', key: 'persons', ...over })
  const s = (more: Partial<SnapshotTenancy>, a: Partial<SnapshotUnit> = {}, item = byPersons()): SnapshotSource => house([unit('A', a), unit('B')], [tenancy('a', 'A', { persons: 0, ...more }), tenancy('b', 'B')], item)
  const models: Partial<SnapshotTenancy>[] = [{}, { costModel: 'flatRate' }, { costModel: 'inclusive' }]
  for (const model of models) for (const owned of [undefined, BOUGHT, { transferMonth: '2025-07' }]) {
    assert.deepEqual(cuts(s(model), owned), { a: 60000, b: 60000 }, `${model.costModel}, ${JSON.stringify(owned)}`)
    // Mit eingetragener Personenzahl ist es dieselbe Hälfte, jetzt laut Abrechnung.
    assert.deepEqual(cuts(s({ ...model, persons: 1 }), owned), { a: 60000, b: 60000 }, `${model.costModel}, eine Person, ${JSON.stringify(owned)}`)
  }
  // Nur ab 01.07.: 1.200 € × 1/2 × 184/365 = 302,47 €. Die übrigen 897,53 € teilen B (365 Personentage) und der Leerstand davor (181): B 600 €.
  assert.deepEqual(cuts(s({ start: '2025-07-01', costModel: 'flatRate' })), { a: 30247, b: 60000 })
  // Mieterwechsel in A am 01.07., nur beim ersten fehlt die Zahl: 1.200 € × 1/2 × 181/365 = 297,53 €. Die übrigen 902,47 € teilen a2 (184) und B (365).
  const change = house([unit('A'), unit('B')], [tenancy('a', 'A', { persons: 0, end: '2025-06-30' }), tenancy('a2', 'A', { start: '2025-07-01' }), tenancy('b', 'B')], byPersons())
  assert.deepEqual(cuts(change), { a: 29753, a2: 30247, b: 60000 })
  // Keine fehlende, sondern eine wirkliche 0: Stellplatz, Lager und Gewerbe, auch mit Fläche, und eine Garage ohne Fläche.
  for (const a of [{ kind: 'stellplatz' as const }, { kind: 'lager' as const }, { kind: 'gewerbe' as const }, { areaM2: 0 }]) assert.deepEqual({ a: 0, ...cuts(s({}, a)) }, { a: 0, b: 120000 }, JSON.stringify(a))
  // Der Rechenweg nennt die Personenzahl, auch ohne Abrechnung an den Mieter.
  const steps = (x: SnapshotSource): string => JSON.stringify(taxReport(snapshotOf({ ...x, units: x.units.map((u) => ({ ...u, localRents: [{ from: '2010-01', monthlyCents: 1e12, source: 'Mietspiegel', sourceDate: '2024-01-01' }] })) }, YEAR)).expenses.items[0]?.steps)
  for (const model of models) assert.match(steps(s(model)), /Für A fehlt eine Angabe, etwa der Zählerstand, die Personenzahl/)
  assert.doesNotMatch(steps(s({ persons: 1 })), /fehlt eine Angabe/)
})

test('Vorwegabzug und verteilter Rest nach Personen, dem verbilligten Mieter fehlt die Personenzahl (#1617)', () => {
  // 1.200 €, 40 % vorweg für den Laden G (100 m²), 720 € nach Personen auf A (0 Personen) und B, je 50 m²: A nach Fläche seiner Seite 360 €, B ebenso.
  const shop = house([unit('A'), unit('B'), unit('G', { kind: 'gewerbe', areaM2: 100 })], [tenancy('a', 'A', { persons: 0 }), tenancy('b', 'B'), tenancy('g', 'G')],
    cost({ category: 'Müllbeseitigung', key: 'persons', commercialShare: { mode: 'percent', basisPoints: 4000 } }))
  for (const owned of [undefined, BOUGHT]) assert.deepEqual(cuts(shop, owned), { a: 36000, b: 36000, g: 48000 }, JSON.stringify(owned))
  // Hauptzähler 100 m³ (12 € je m³), A 30, B 50, der Rest von 20 m³ nach Personen: A 360 + 120 €, B 600 + 120 €.
  const metered = house([unit('A'), unit('B')], [tenancy('a', 'A', { persons: 0 }), tenancy('b', 'B')], cost(rest('persons')), [year('H', null, 100), year('mA', 'A', 30), year('mB', 'B', 50)])
  assert.deepEqual(cuts(metered), { a: 48000, b: 72000 })
})

test('Invariante: Wem die Personenzahl fehlt, der zählt mit seiner Fläche, den Rest teilen die übrigen nach Personen (#1617)', () => {
  let missing = 0
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = makeRng(seed * 7919 + 1617)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    // Alle wohnen das ganze Jahr dort, jeder Tag ist wie der andere.
    const homes = Array.from({ length: int(2, 5) }, (_, i) => ({ id: `W${i}`, areaM2: int(20, 120), persons: rnd() < 0.35 ? 0 : int(1, 5), kind: rnd() < 0.15 ? 'lager' as const : undefined }))
    const own = rnd() < 0.3 ? int(1, 4) : 0
    if (!homes.some((x) => x.persons > 0)) continue
    const item = cost({ category: 'Müllbeseitigung', key: 'persons', amountCents: int(10000, 900000) })
    const s = house([...homes.map((x) => unit(x.id, { areaM2: x.areaM2, ...(x.kind ? { kind: x.kind } : {}) })), ...(own > 0 ? [unit('S', { participates: false, selfUsed: true, selfPersons: own, areaM2: 70 })] : [])],
      homes.map((x) => tenancy(`t${x.id}`, x.id, { persons: x.persons })), item)
    const area = homes.reduce((a, x) => a + x.areaM2, own > 0 ? 70 : 0)
    const persons = homes.reduce((a, x) => a + x.persons, own)
    const lacking = homes.filter((x) => x.persons === 0 && x.kind === undefined)
    const free = 1 - own / persons
    // Der Eigenanteil der Abrechnung steht fest; vom Übrigen erst die ohne Zahl nach Fläche, höchstens alles, dann die anderen.
    const wanted = lacking.reduce((a, x) => a + x.areaM2 / area, 0)
    const placed = Math.min(wanted, free)
    const got = taxSharesOf(s, YEAR, 'p')
    for (const x of homes) {
      const want = lacking.includes(x) ? (x.areaM2 / area / wanted) * placed : x.persons === 0 ? 0 : ((free - placed) * x.persons) / (persons - own)
      assert.ok(Math.abs((got.cuts.get(`t${x.id}`) ?? 0) - want * item.amountCents) <= 3, `Startwert ${seed}, ${x.id}: ${got.cuts.get(`t${x.id}`)} statt ${want * item.amountCents}, ${JSON.stringify(homes)}, eigene ${own}`)
    }
    assert.ok(Math.abs(got.privateCents - (own / persons) * item.amountCents) <= 1, `Startwert ${seed}: privat ${got.privateCents}`)
    if (lacking.length > 0) missing++
  }
  assert.ok(missing > 100, `nur ${missing} Bestände ohne Personenzahl`)
})
