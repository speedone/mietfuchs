// Eigene Heizkostenabrechnung: wer im Plan welcher Nutzer ist und wohin sein Teil in der Positionsschleife geht
// (#1340, #1348; server/src/heating.ts `usersOf`, der Zweig `heatingSystem` in `computeSettlement`). Gebaute Fälle zu
// Stellen, an denen ein kleiner eingebauter Fehler von keinem Test bemerkt wurde. Nur öffentliche Einstiege, jeder Sollwert von Hand.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { periodKey } from '../../shared/period.ts'
import type { InterimGapStatus, Tenancy, Unit } from '../../shared/types.ts'
import type { Snapshot } from '../src/snapshot.ts'
import { selfMeter, selfMeters, selfReading, selfReadings, selfSnapshot, selfTenancy, selfUnit, type SelfSnapshotOptions } from '../testing/selfHeating.ts'

// Zwei Wohnungen zu je 70 m², 4.000 € nur Heizung, 30 % nach Fläche (je Wohnung 600 €), 70 % nach Verbrauch (2.800 €).
// Wärmezähler A 9.000, B 10.000 kWh, nur zum Jahresende abgelesen: Wohnung A trägt 600 + 2.800 × 9.000/19.000 = 1.926,32 €,
// B 2.073,68 €. Ohne Zwischenablesung teilen sich die Nutzer einer Wohnung beides nach Gradtagen (§ 9b Abs. 2 und 3 HeizkostenV).
// `between`: Zwischenablesungen von Wohnung A.
const snapshotOf = (unitA: Partial<Unit>, tenanciesA: Tenancy[], between: [string, number][] = []): Snapshot => selfSnapshot({
  plant: { changeSplit: 'degreeDays', hotWater: 'none' },
  units: [selfUnit('a', 70, unitA), selfUnit('b', 70)], tenancies: [...tenanciesA, selfTenancy('B', 'b', '2020-01-01', null)],
  meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme')],
  readings: [selfReading('wz-a', '2024-12-31', 0), ...between.map(([date, value]) => selfReading('wz-a', date, value)), selfReading('wz-a', '2025-12-31', 9000), selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 10000)],
  deliveries: [],
  costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
  row: { waterConsumptionPct: null, dhwMethod: null },
})
const settle = (...args: Parameters<typeof snapshotOf>): ComputedSettlement => computeSettlement(snapshotOf(...args))
const shareOf = (s: ComputedSettlement, id: string): number | undefined => s.statements.find((x) => x.tenancyId === id)?.rows.find((r) => r.costItemId === 'k')?.shareCents
const parts = (s: ComputedSettlement): Record<string, number> => Object.fromEntries((s.landlord.rows.find((r) => r.costItemId === 'k')?.landlordParts ?? []).map((p) => [p.reason, p.cents]))
const own = { participates: false, selfUsed: true }
// Gradtage: Januar 170, Februar 150, März 130, April 80, Mai 40, Juni bis August zusammen 40 nach Tagen, September 30,
// Oktober 80, November 120, Dezember 160 Promille; ein Tag im März 130/31 = 4,1935, im April 80/30 = 2,6667.

test('Ein Mietverhältnis ganz in einer Zeit ohne Vermietung: Seine Tage gehören zu Eigennutzung und „außerhalb“, auch am Rand eines Nutzungswechsels', () => {
  // Wohnung A: bis 31.03. selbstgenutzt, 01.04. bis 30.09. außerhalb der Abrechnung, ab 01.10. vermietet. Ein Mietverhältnis
  // läuft am 31.03. und 01.04. (zwei Tage, keiner davon vermietet): keine Abrechnung, und es ändert nichts (#1425).
  // Eigennutzung 450 ‰ von 1.926,32 € = 866,84 €, außerhalb 190 ‰ = 366,00 €, Leerstand ab 01.10. 360 ‰ = 693,47 €.
  const changing: Partial<Unit> = { ...own, usageChanges: [{ from: '2025-04-01', usage: 'ausgenommen' }, { from: '2025-10-01', usage: 'vermietet' }] }
  const s = settle(changing, [selfTenancy('A', 'a', '2025-03-31', '2025-04-01')])
  assert.equal(shareOf(s, 'A'), undefined)
  assert.deepEqual(parts(s), { selfUse: 86684, outsideUnit: 36600, vacancy: 69347 })
  assert.equal(s.selfUsedShareCents, 86684)
  assert.deepEqual(parts(settle(changing, [])), parts(s))
})

test('Ein Mietverhältnis von einem Tag in der Eigennutzung zählt zur Eigennutzung', () => {
  // Wohnung A bis 30.06. selbstgenutzt, danach vermietet und leer; ein Mietverhältnis nur am 15.02. Eigenanteil Januar bis
  // Juni: 570 + 40 × 30/92 = 583,0435 ‰ von 1.926,32 € = 1.123,13 €; Leerstand 416,9565 ‰ = 803,19 €.
  const s = settle({ ...own, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }, [selfTenancy('A', 'a', '2025-02-15', '2025-02-15')])
  assert.deepEqual(parts(s), { selfUse: 112313, vacancy: 80319 })
})

test('Ein Mietverhältnis in einer Wohnung außerhalb der Abrechnung: sein Teil steht unter „außerhalb“', () => {
  const s = settle({ participates: false }, [selfTenancy('A', 'a', '2020-01-01', null)])
  assert.equal(shareOf(s, 'A'), undefined)
  assert.equal(shareOf(s, 'B'), 207368)
  assert.deepEqual(parts(s), { outsideUnit: 192632 })
})

test('Nutzer am Rand der Heizperiode: ein Mietverhältnis nur am letzten oder nur am ersten Tag, ein Tag Leerstand am Ende', () => {
  // Einzug am 31.12.: 160/31 = 5,1613 ‰ von 1.926,32 € = 9,94 €; der Vormieter 994,8387 ‰ = 1.916,37 €.
  const last = settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-12-30'), selfTenancy('A2', 'a', '2025-12-31', null)])
  assert.deepEqual([shareOf(last, 'A1'), shareOf(last, 'A2')], [191637, 994])
  assert.deepEqual(parts(last), {})
  // Auszug am 01.01.: 170/31 = 5,4839 ‰ = 10,56 €; der Nachmieter 994,5161 ‰ = 1.915,75 €.
  const first = settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-01-01'), selfTenancy('A2', 'a', '2025-01-02', null)])
  assert.deepEqual([shareOf(first, 'A1'), shareOf(first, 'A2')], [1056, 191575])
  // Auszug am 30.12. ohne Nachmieter: der 31.12. ist ein Tag Leerstand, 9,94 €.
  const gap = settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-12-30')])
  assert.equal(shareOf(gap, 'A1'), 191637)
  assert.deepEqual(parts(gap), { vacancy: 994 })
})

// ---------- Ein Mietverhältnis neben der Nutzung der Wohnung (#1425) ----------

test('#1425: Ein Mietverhältnis ist Nutzer nur in der vermieteten Zeit, in beide Richtungen, bei Eigennutzung und „außerhalb“', () => {
  // Bis 30.06. gemessen 5.000 kWh: 2.800 × 5.000/19.000 = 736,84 €, dazu 600 € × 583,0435 ‰ = 349,83 €, zusammen 1.086,67 €.
  // Ab 01.07. 4.000 kWh = 589,47 € und 600 € × 416,9565 ‰ = 250,17 €, zusammen 839,65 €. Vorher trug der Mieter beides.
  const first = [['2025-06-30', 5000]] as [string, number][]
  const running = [selfTenancy('A', 'a', '2020-01-01', null)]
  for (const [usage, reason] of [['eigen', 'selfUse'], ['ausgenommen', 'outsideUnit']] as const) {
    const s = settle({ usageChanges: [{ from: '2025-07-01', usage }] }, running, first)
    assert.deepEqual([shareOf(s, 'A'), shareOf(s, 'B'), parts(s)], [108667, 207368, { [reason]: 83965 }], usage)
    // Dasselbe wie mit eingetragenem Auszug.
    const ended = settle({ usageChanges: [{ from: '2025-07-01', usage }] }, [selfTenancy('A', 'a', '2020-01-01', '2025-06-30')], first)
    assert.deepEqual([shareOf(ended, 'A'), shareOf(ended, 'B'), parts(ended)], [108667, 207368, { [reason]: 83965 }], usage)
    const back = settle({ ...(usage === 'eigen' ? own : { participates: false }), usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }, running, first)
    assert.deepEqual([shareOf(back, 'A'), shareOf(back, 'B'), parts(back)], [83965, 207368, { [reason]: 108667 }], usage)
  }
})

test('#1425: Nach einer Unterbrechung trägt das Mietverhältnis nichts mehr, wie bei den übrigen Kosten; die spätere vermietete Zeit ist Leerstand', () => {
  // Eigennutzung nur im April (80 ‰), ohne Ablesung: A bis 31.03. 450 ‰ von 1.926,32 € = 866,84 €, Eigenanteil 154,11 €, ab Mai 470 ‰ = 905,37 €.
  const s = settle({ usageChanges: [{ from: '2025-04-01', usage: 'eigen' }, { from: '2025-05-01', usage: 'vermietet' }] }, [selfTenancy('A', 'a', '2020-01-01', null)])
  assert.deepEqual([shareOf(s, 'A'), parts(s)], [86684, { selfUse: 15411, vacancy: 90537 }])
})

test('#1425: Ein Mietverhältnis in der ganz selbstgenutzten Wohnung ändert den Eigenanteil nicht (Anlage V)', () => {
  const s = settle(own, [selfTenancy('A', 'a', '2020-01-01', null)])
  assert.deepEqual([shareOf(s, 'A'), shareOf(s, 'B'), parts(s), s.selfUsedShareCents], [undefined, 207368, { selfUse: 192632 }, 192632])
})

// ---------- Überschneidung und Auszug vor dem Einzug (#1426) ----------

test('#1426: Auszug und Einzug am selben Tag ohne Ablesung: der Verbrauch der Wohnung zählt einmal, die Nachbarn zahlen ihn nicht', () => {
  // A1 bis 31.03. (450 ‰): 270,00 + 1.326,3158 × 0,45 = 866,8421 €. A2 ab 31.03. (4,1935 + 550 ‰): 332,5161 + 735,0357 = 1.067,5518 €.
  // B 2.073,6842 €. Zusammen 4.008,0781 €, der doppelte Tag steht mit -8,0781 € beim Vermieter. Auf ganze Cent abgerundet sind
  // es 2.073,68 + 866,84 + 1.067,55 - 8,08 = 3.999,99 €; der fehlende Cent geht nach dem Restverfahren an den größten
  // Bruchteil, und der ist der von B (0,42 Cent gegen 0,21, 0,18 und 0,19). Vorher: B 3.400,00 €, A1 270,00 €, A2 332,52 €. Die Reihenfolge der Kennungen ändert nichts.
  for (const [one, two] of [['A1', 'A2'], ['Z', 'Y']] as const) {
    const s = settle({}, [selfTenancy(one, 'a', '2020-01-01', '2025-03-31'), selfTenancy(two, 'a', '2025-03-31', null)])
    assert.deepEqual([shareOf(s, 'B'), shareOf(s, one), shareOf(s, two), parts(s)], [207369, 86684, 106755, { vacancy: -808 }])
  }
})

test('#1426: Ein Monat Überschneidung, mit und ohne Zwischenablesung: B zahlt jedes Mal dasselbe', () => {
  const both = [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null)]
  // Ohne: A2 680 ‰ von 1.926,3158 € = 1.309,8947 €; doppelt ist der März, 130 ‰ = 250,4211 €.
  const without = settle({}, both)
  assert.deepEqual([shareOf(without, 'B'), shareOf(without, 'A1'), shareOf(without, 'A2'), parts(without)], [207368, 86684, 130990, { vacancy: -25042 }])
  // Mit Ständen am 28.02. (3.000) und 31.03. (4.500): A1 4.500 kWh = 663,16 + 270,00 €, A2 6.000 kWh = 884,21 + 408,00 €, doppelt
  // 1.500 kWh = 221,05 + 78,00 €. Vorher zählten die 1.500 kWh auch in der Summe doppelt, und B zahlte nur 1.965,85 €.
  const read = settle({}, both, [['2025-02-28', 3000], ['2025-03-31', 4500]])
  assert.deepEqual([shareOf(read, 'B'), shareOf(read, 'A1'), shareOf(read, 'A2'), parts(read)], [207368, 93316, 129221, { vacancy: -29905 }])
  // Nur zum Einzug abgelesen: Januar und Februar trägt A1 allein (3.000 kWh), die übrigen 6.000 kWh teilt § 9b Abs. 3 nach
  // Gradtagen; der März sind 130 von 680 ‰ = 1.147,0588 kWh. A1 4.147,0588 kWh = 611,1455 + 270 €, A2 6.000 kWh = 884,2105 + 408 €.
  const half = settle({}, both, [['2025-02-28', 3000]])
  assert.deepEqual([shareOf(half, 'B'), shareOf(half, 'A1'), shareOf(half, 'A2'), parts(half)], [207368, 88115, 129221, { vacancy: -24704 }])
})

test('#1426: Ein Mietverhältnis mit Auszug vor dem Einzug ist kein Nutzer: Leerstand, mit Hinweis; die Nachbarn und ein zweites Mietverhältnis bleiben unberührt', () => {
  const inverted = selfTenancy('A', 'a', '2025-06-01', '2025-03-01')
  const s = settle({}, [inverted])
  assert.deepEqual([shareOf(s, 'A'), shareOf(s, 'B'), parts(s)], [undefined, 207368, { vacancy: 192632 }])
  const n = s.notices.filter((x) => x.code === 'tenancy.end-before-start')
  assert.equal(n.length, 1)
  assert.deepEqual([n[0]?.level, n[0]?.subject], ['error', { kind: 'tenancy', id: 'A' }])
  assert.match(n[0]?.text ?? '', /^Mieter A \(A\): Der Auszug \(01\.03\.2025\) liegt vor dem Einzug \(01\.06\.2025\)\./)
  const beside = settle({}, [inverted, selfTenancy('A2', 'a', '2020-01-01', null)])
  assert.deepEqual([shareOf(beside, 'A2'), shareOf(beside, 'B'), parts(beside)], [192632, 207368, {}])
  // Vor dem eingetragenen Auszug sagt die Abrechnung nichts.
  assert.ok(!settle({}, [selfTenancy('A', 'a', '2026-06-01', '2026-03-01')]).notices.some((x) => x.code === 'tenancy.end-before-start'))
})

test('#1435: Der Hinweis zur Überschneidung nennt den Überhang der Abrechnung, nach Verbrauch und Gradtagen, nicht nach Tagen', () => {
  // Ein Tag: 8,0781 € (oben), nach Tagen gerechnet wären es 9,63 €. Ein Monat ohne Ablesung 250,42 €, mit Ständen am 28.02. und
  // 31.03. 1.500 kWh und 130 ‰ = 299,05 €, nur zum Einzug abgelesen 169,04 + 78,00 = 247,04 €.
  const textOf = (from: string, between: [string, number][] = [], over: Partial<Tenancy> = {}): string =>
    settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), { ...selfTenancy('A2', 'a', from, null), ...over }], between).notices.find((n) => n.code === 'tenancy.overlap')?.text ?? assert.fail('kein Hinweis')
  assert.match(textOf('2025-03-31'), /beiden der volle Anteil berechnet: Die Mieter dieser Wohnung tragen 2025 bei den betroffenen Positionen zusammen 8,08 € mehr/)
  assert.match(textOf('2025-03-01'), /zusammen 250,42 € mehr/)
  assert.match(textOf('2025-03-01', [['2025-02-28', 3000], ['2025-03-31', 4500]]), /zusammen 299,05 € mehr/)
  assert.match(textOf('2025-03-01', [['2025-02-28', 3000]]), /zusammen 247,04 € mehr/)
  // Mit Pauschale trägt A2 keine Heizkosten: Zu viel ist es nur, wenn das Datum von A1 falsch ist.
  assert.match(textOf('2025-03-01', [], { heatingModel: 'flatRate' }), /Ist bei Mieter A1 ein Datum falsch, tragen die Mieter dieser Wohnung 2025 .* 250,42 € mehr.*; ist es bei Mieter A2 falsch, tragen die Mieter dieser Wohnung dadurch 2025 nicht zu viel/)
})

// „davon geschätzt“ und „ohne Gerät als Durchschnitt“ stehen neben dem Verbrauch der Anlage und sind ein Teil davon. Wohnung a
// überschneidet sich im März; ihr Verbrauch zählt trotzdem einmal. b ist mit 5.000 kWh abgelesen.
test('#1426: Bei einer Überschneidung zählt der geschätzte und der ersetzte Verbrauch der Wohnung einmal, wie ihr Verbrauch', () => {
  const potOf = (options: Partial<SelfSnapshotOptions>) => computeSettlement(selfSnapshot({
    plant: { changeSplit: 'degreeDays', hotWater: 'none' }, row: { waterConsumptionPct: null, dhwMethod: null }, deliveries: [],
    units: [selfUnit('a', 70), selfUnit('b', 50)],
    tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    meters: [selfMeter('wz-b', 'b', 'Wärme B', 'waerme')], readings: [selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 5000)],
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
    ...options,
  })).heating?.[0]?.self?.pots.find((p) => p.pot === 'heating') ?? assert.fail('kein Topf Heizung')
  // Ohne Gerät: der Durchschnitt je m² von b, 5.000 / 50 × 70 = 7.000.
  const without = potOf({})
  assert.deepEqual([without.consumption, without.substitutedConsumption], [12000, 7000])
  const estimated = potOf({
    estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part: 'heat', value: 10000, method: 'buildingAverage', reason: 'Gerät defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }],
  })
  assert.deepEqual([estimated.consumption, estimated.estimatedConsumption], [15000, 10000])
})

// ---------- Rückfragen am Wechsel neben einer Überschneidung (§ 9b Abs. 3 HeizkostenV) ----------

// `settle` mit Antworten des Vermieters zu den Zwischenablesungen von Wohnung A.
type Gap = [date: string, status: InterimGapStatus]
const settleWith = (gaps: Gap[], tenanciesA: Tenancy[], between: [string, number][] = [], unitA: Partial<Unit> = {}): ComputedSettlement => {
  const snapshot = snapshotOf(unitA, tenanciesA, between)
  return computeSettlement({ ...snapshot, interimGaps: gaps.map(([date, status]) => ({ unitId: 'a', date, status, reason: '' })) })
}
const noticeCodes = (s: ComputedSettlement): string[] => s.notices.map((n) => n.code).filter((c) => c.startsWith('heating.') && /interim|self-incomplete/.test(c))
const changesOf = (s: ComputedSettlement) => s.heating?.[0]?.self?.units.find((u) => u.unitId === 'a')?.boundaries.filter((b) => b.kind === 'change').map((b) => [b.date, b.status, b.far])

test('#1426: Ein kurzes Mietverhältnis innerhalb eines anderen schaltet die Rückfrage am sauberen Wechsel danach nicht ab', () => {
  // A1 bis 30.09., A2 ab 01.10., X nur 10. bis 20.06. Wohnung A wurde zum Wechsel erst am 10.11. abgelesen (7.000 kWh), 41 Tage
  // daneben und über einen Wintermonat: Mietfuchs fragt, statt still 384 + 2.800 × 7.000/19.000 = 1.415,58 € anzusetzen.
  const list = [selfTenancy('A1', 'a', '2020-01-01', '2025-09-30'), selfTenancy('X', 'a', '2025-06-10', '2025-06-20'), selfTenancy('A2', 'a', '2025-10-01', null)]
  const open = settleWith([], list, [['2025-11-10', 7000]])
  assert.equal(open.heating?.[0]?.self?.ok, false)
  assert.deepEqual(changesOf(open), [['2025-09-30', 'off', true]])
  assert.equal(shareOf(open, 'A1') ?? 0, 0)
  // „Nach § 9b Abs. 3“: 640 ‰ von 1.926,3158 € = 1.232,84 €; „Ablesung verwenden“: 1.415,58 €.
  assert.equal(shareOf(settleWith([['2025-09-30', 'imprecise']], list, [['2025-11-10', 7000]]), 'A1'), 123284)
  assert.equal(shareOf(settleWith([['2025-09-30', 'useReading']], list, [['2025-11-10', 7000]]), 'A1'), 141558)
  // Ohne jede Ablesung fehlt die Zwischenablesung am Wechsel, wie ohne X.
  for (const tenancies of [list, list.filter((t) => t.id !== 'X')]) {
    const none = settleWith([], tenancies)
    assert.deepEqual(noticeCodes(none), ['heating.no-interim-reading-missed'])
    assert.equal(shareOf(none, 'A1'), 123284)
  }
})

test('#1444: Eine ferne Ablesung am Rand einer Überschneidung wird nicht still verwendet, eine nahe schon', () => {
  // A1 bis 30.09., A2 ab 15.09.: Die Überschneidung endet am 30.09., abgelesen am 10.11.
  const list = [selfTenancy('A1', 'a', '2020-01-01', '2025-09-30'), selfTenancy('A2', 'a', '2025-09-15', null)]
  const open = settleWith([], list, [['2025-11-10', 7000]])
  assert.equal(open.heating?.[0]?.self?.ok, false)
  assert.deepEqual(changesOf(open), [['2025-09-30', 'off', true]])
  const text = open.notices.find((n) => n.text.includes('10.11.2025'))?.text ?? assert.fail('Hinweis fehlt')
  assert.match(text, /überschneiden sich.*Auszug und Einzug.*„Ablesung verwenden“ oder „Nach § 9b Abs\. 3“/)
  // Nach der Antwort wird verteilt; B zahlt in beiden Fällen dasselbe wie ohne die Ablesung.
  assert.equal(shareOf(settleWith([['2025-09-30', 'imprecise']], list, [['2025-11-10', 7000]]), 'A1'), 123284)
  assert.equal(shareOf(settleWith([['2025-09-30', 'useReading']], list, [['2025-11-10', 7000]]), 'A1'), 141558)
  for (const status of ['imprecise', 'useReading'] as const) assert.equal(shareOf(settleWith([['2025-09-30', status]], list, [['2025-11-10', 7000]]), 'B'), 207368)
  // Nahe abgelesen oder gar nicht: keine Frage. Welches Datum falsch ist, sagt der Fehler zur Überschneidung.
  for (const between of [[], [['2025-10-05', 7000]]] satisfies [string, number][][]) {
    const s = settleWith([], list, between)
    assert.deepEqual([s.heating?.[0]?.self?.ok, changesOf(s), noticeCodes(s)], [true, [], []])
  }
})

test('#1445: Die Karte zeigt die Eigennutzung ungekürzt und den doppelt berechneten Teil einer Überschneidung getrennt', () => {
  // Wohnung B nutzt der Vermieter selbst: 4.000 € − 1.926,3158 € = 2.073,68 €. In Wohnung A sind im März (130 ‰) zwei Mieter
  // eingetragen: 130 ‰ von 1.926,3158 € = 250,42 € sind doppelt berechnet. Die Vermieterzeile bleibt 1.823,26 €.
  const snapshot = snapshotOf({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null)])
  const selfUsed: Snapshot = { ...snapshot, tenancies: snapshot.tenancies.filter((t) => t.id !== 'B'), units: snapshot.units.map((u) => (u.id === 'b' ? { ...u, ...own } : u)) }
  for (const sign of [1, -1]) {
    const s = computeSettlement({ ...selfUsed, costItems: selfUsed.costItems.map((c) => ({ ...c, amountCents: sign * c.amountCents })) })
    const self = s.heating?.[0]?.self ?? assert.fail('kein Block')
    const users = self.units.flatMap((u) => u.users)
    assert.equal(shareOf(s, 'A1'), sign * 86684)
    assert.equal(shareOf(s, 'A2'), sign * 130990)
    assert.equal(users.find((u) => u.role === 'self')?.heatingCents, sign * 207368)
    assert.equal(self.overlapCents, sign * -25042)
    assert.equal(users.reduce((a, u) => a + u.heatingCents + u.waterCents, self.overlapCents ?? 0), sign * 400000)
    assert.equal(s.landlord.rows.find((r) => r.costItemId === 'k')?.shareCents, sign * 182326)
  }
  // Ohne Überschneidung fehlt die Angabe.
  const clean = computeSettlement({ ...selfUsed, tenancies: selfUsed.tenancies.map((t) => (t.id === 'A2' ? { ...t, start: '2025-04-01' } : t)), interimGaps: [{ unitId: 'a', date: '2025-03-31', status: 'missed', reason: '' }] })
  assert.equal(clean.heating?.[0]?.self?.overlapCents, undefined)
})

test('#1445: Jeder Topf kürzt um seinen eigenen Überhang: Heizung nach Gradtagen, Warmwasser nach Tagen', () => {
  // Wie oben, dazu 1.000 € Warmwasser: A 300 × ½ + 700 × 30/70 = 450 €, B (Eigennutzung) 550 €. Überhang im März: Heizung
  // 130 ‰ von 1.926,3158 € = 250,42 €, Warmwasser 31/365 von 450 € = 38,22 €, zusammen 288,64 €.
  const costItem = (id: string, amountCents: number, heatingTarget: 'heating' | 'water') => ({
    id, propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: id, amountCents, key: 'heatingSystem' as const, heatingPlantId: 'hp', heatingPart: 'metering' as const, heatingTarget,
  })
  const s = computeSettlement(selfSnapshot({
    plant: { changeSplit: 'degreeDays', hotWater: 'separate' }, row: { dhwMethod: null }, deliveries: [],
    units: [selfUnit('a', 70), selfUnit('b', 70, own)], tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null)],
    meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme'), selfMeter('xw-a', 'a', 'Wasser A', 'warmwasser'), selfMeter('xw-b', 'b', 'Wasser B', 'warmwasser')],
    readings: ([['wz-a', 9000], ['wz-b', 10000], ['xw-a', 30], ['xw-b', 40]] as const).flatMap(([id, value]) => [selfReading(id, '2024-12-31', 0), selfReading(id, '2025-12-31', value)]),
    costItems: [costItem('k', 400000, 'heating'), costItem('w', 100000, 'water')],
  }))
  const self = s.heating?.[0]?.self ?? assert.fail('kein Block')
  const landlord = self.units.flatMap((u) => u.users).find((u) => u.role === 'self') ?? assert.fail()
  assert.deepEqual([landlord.heatingCents, landlord.waterCents, self.overlapCents], [207368, 55000, -28864])
})

// ---------- Stellen, an denen ein eingebauter Fehler bisher von keinem Test bemerkt wurde ----------

test('#1435: Drei Mietverhältnisse an einem Tag: drei Hinweise zu je 8,08 €, und jeder sagt, dass man sie nicht zusammenzählt', () => {
  // Am 31.03. sind A1, X und A2 eingetragen; jeder trägt den Tag (4,1935 ‰ von 1.926,3158 € = 8,0781 €) voll. Richtig ist er einmal,
  // zu viel zweimal: 16,1562 €, nicht 3 × 8,08 €.
  const s = settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('X', 'a', '2025-03-31', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-31', null)])
  assert.deepEqual([shareOf(s, 'A1'), shareOf(s, 'X'), shareOf(s, 'A2'), shareOf(s, 'B'), parts(s)], [86684, 808, 106755, 207369, { vacancy: -1616 }])
  const texts = s.notices.filter((n) => n.code === 'tenancy.overlap').map((n) => n.text)
  assert.equal(texts.length, 3)
  for (const text of texts) {
    assert.match(text, /überschneiden sich am 31\.03\.2025 \(1 Tag\)\./)
    assert.match(text, /zusammen 8,08 € mehr, als auf die Wohnung entfällt\. An diesen Tagen ist noch ein weiteres Mietverhältnis.*zählen Sie die Beträge nicht zusammen\./)
  }
})

test('#1435: Zwei Überschneidungen an verschiedenen Tagen: jeder Hinweis nennt nur seine Tage, zusammen ergeben sie den Überhang', () => {
  // März 130 ‰ = 250,42 €, Juni 40 × 30/92 = 13,0435 ‰ = 25,13 €.
  const s = settle({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', '2025-06-30'), selfTenancy('A3', 'a', '2025-06-01', null)])
  const texts = s.notices.filter((n) => n.code === 'tenancy.overlap').map((n) => n.text)
  assert.deepEqual(texts.map((t) => /zusammen ([\d.,]+) € mehr/.exec(t)?.[1]), ['250,42', '25,13'])
  assert.ok(texts.every((t) => !t.includes('nicht zusammen')))
  assert.deepEqual(parts(s), { vacancy: -27555 })
})

test('#1426: Auszug vor dem Einzug: gemeldet, sobald der Auszug im Zeitraum liegt, auch am letzten Tag, und nur, wo jemand fehlt', () => {
  const found = (s: ComputedSettlement) => s.notices.filter((x) => x.code === 'tenancy.end-before-start')
  // Auszug am 31.12.2025, Einzug erst 2026: 2025 betroffen.
  const last = found(settle({}, [selfTenancy('A', 'a', '2026-02-01', '2025-12-31')]))
  assert.equal(last.length, 1)
  // Der Satz gilt bei Leerstand und bei Eigennutzung.
  assert.match(last[0]?.text ?? '', /trägt keine Kosten\. Ist für diese Zeit kein anderes eingetragen, tragen Sie den Anteil der Wohnung\./)
  assert.doesNotMatch(found(settle(own, [selfTenancy('A', 'a', '2025-06-01', '2025-03-01')]))[0]?.text ?? 'leer', /leer/)
  // Neben einem anderen Mietverhältnis: gemeldet, solange einer der Tage im Zeitraum liegt.
  assert.equal(found(settle({}, [selfTenancy('A', 'a', '2025-06-01', '2025-03-01'), selfTenancy('A1', 'a', '2020-01-01', null)])).length, 1)
  // In späteren Jahren nur, wenn dort Tage unbelegt sind; ein Tag genügt.
  const old = selfTenancy('A', 'a', '2019-06-01', '2019-03-01')
  assert.equal(found(settle({}, [old, selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-04-01', null)])).length, 0)
  assert.equal(found(settle({}, [old, selfTenancy('A1', 'a', '2020-01-01', '2025-03-30'), selfTenancy('A2', 'a', '2025-04-01', null)])).length, 1)
})

const usersIn = (s: ComputedSettlement) => s.heating?.[0]?.self?.units.find((u) => u.unitId === 'a')?.users ?? assert.fail('Wohnung a fehlt')

test('Karte „Verteilung“: Nutzer mit demselben ersten Tag stehen nach ihrem Einzug, dann nach der Kennung', () => {
  const keys = (list: Tenancy[]) => usersIn(settle({}, list)).map((u) => u.key)
  assert.deepEqual(keys([selfTenancy('A1', 'a', '2021-01-01', null), selfTenancy('A2', 'a', '2020-01-01', null)]), ['A2', 'A1'])
  assert.deepEqual(keys([selfTenancy('A1', 'a', '2020-01-01', null), selfTenancy('A2', 'a', '2021-01-01', null)]), ['A1', 'A2'])
  assert.deepEqual(keys([selfTenancy('A2', 'a', '2020-01-01', null), selfTenancy('A1', 'a', '2020-01-01', null)]), ['A1', 'A2'])
})

test('#1426: Wer die ganze Zeit zwischen zwei Ablesungen da ist, trägt den Verbrauch ungeteilt; nur der andere ist nach § 9b Abs. 3 geteilt', () => {
  // A das ganze Jahr, X nur vom 10. bis 20.06.; abgelesen nur zum Jahresende.
  assert.deepEqual(usersIn(settle({}, [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('X', 'a', '2025-06-10', '2025-06-20')])).map((u) => [u.key, u.heatingGroup, Math.round(u.heatingConsumption ?? 0)]),
    [['A', false, 9000], ['X', true, 43]])
})

test('#1435: Wohnung ohne Gerät: der Hinweis nennt den Überhang samt dem Teil nach Verbrauch', () => {
  // a 70 m² ohne Gerät (Durchschnitt 100 kWh je m²), b 230 m² mit 23.000 kWh: a trägt 4.000 € × 70/300 = 933,33 €, der März (130 ‰)
  // davon 121,33 €. Nur nach Fläche wären es 36,40 €.
  const s = computeSettlement({
    ...snapshotOf({}, []), units: [selfUnit('a', 70), selfUnit('b', 230)],
    tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null), selfTenancy('B', 'b', '2020-01-01', null)],
    meters: [selfMeter('wz-b', 'b', 'Wärme B', 'waerme')], readings: [selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 23000)],
  })
  assert.match(s.notices.find((n) => n.code === 'tenancy.overlap')?.text ?? '', /zusammen 121,33 € mehr/)
  // b 3.066,6667 €, A2 634,6667 € und der Überhang -121,3333 € haben denselben Bruchteil; zwei von drei bekommen den Rest-Cent.
  assert.deepEqual([shareOf(s, 'B'), shareOf(s, 'A1'), shareOf(s, 'A2'), parts(s)], [306666, 42000, 63467, { vacancy: -12133 }])
})

test('#1435: Verbundene Warmwasserbereitung: der Hinweis nennt den Überhang der Abrechnung über beide Töpfe', () => {
  // Beispiel A, Wohnung c im Oktober doppelt. Der Betrag steht Position für Position mit Minus beim Vermieter.
  const s = computeSettlement(selfSnapshot({ tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C1', 'c', '2020-01-01', '2025-10-31'), selfTenancy('C2', 'c', '2025-10-01', null)] }))
  const cents = -s.landlord.rows.flatMap((r) => r.landlordParts ?? []).filter((p) => p.reason === 'vacancy').reduce((a, p) => a + p.cents, 0)
  assert.match(s.notices.find((n) => n.code === 'tenancy.overlap')?.text ?? '', /zusammen 177,81 € mehr/)
  assert.ok(Math.abs(cents - 17781) <= 3, String(cents))
})

test('§ 9a: Dass die Schätzung auch abgelesene Zeiten ersetzt, sagt der Hinweis auch, wenn der erste Stand vom Tag vor dem Einzug ist', () => {
  // Zwei Zähler in Wohnung a, beide am 31.03. zum Wechsel abgelesen; der zweite fiel danach aus. A1 behält den Messwert, für A2 gilt die
  // Schätzung. Der erste Zähler hat A2 vom 31.03. bis 31.12. gemessen, und die Schätzung ersetzt auch das.
  const textOf = (first: [string, number][]): string => {
    const snapshot = snapshotOf({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-04-01', null)])
    return computeSettlement({
      ...snapshot, meters: [...snapshot.meters, selfMeter('wz-a2', 'a', 'Wärme A Bad', 'waerme')],
      readings: [...snapshot.readings.filter((r) => r.meterId === 'wz-b'), ...first.map(([date, value]) => selfReading('wz-a', date, value)), selfReading('wz-a2', '2024-12-31', 0), selfReading('wz-a2', '2025-03-31', 1000)],
      heatingEstimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part: 'heat', value: 9000, method: 'buildingAverage', reason: 'Gerät defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }],
    }).notices.filter((n) => n.code.startsWith('heating.estimate')).map((n) => n.text).join(' ')
  }
  const sentence = /Die Schätzung ersetzt den Verbrauch der ganzen Heizperiode, auch für Zeiten, die abgelesen sind/
  assert.match(textOf([['2024-12-31', 0], ['2025-03-31', 4000], ['2025-12-31', 8000]]), sentence)
  // Ohne den Stand zum Jahresende ist von A2 nichts gemessen.
  assert.doesNotMatch(textOf([['2024-12-31', 0], ['2025-03-31', 4000]]), sentence)
})

test('#1426: „davon geschätzt“ zählt nur die geschätzte Wohnung, nicht die ohne Gerät daneben', () => {
  // a (70 m²) im März doppelt belegt und auf 10.000 kWh geschätzt; c (50 m²) auch doppelt, ohne Gerät: Durchschnitt von b
  // (5.000 kWh auf 50 m²) = 5.000 kWh.
  const s = computeSettlement(selfSnapshot({
    plant: { changeSplit: 'degreeDays', hotWater: 'none' }, row: { waterConsumptionPct: null, dhwMethod: null }, deliveries: [],
    units: [selfUnit('a', 70), selfUnit('b', 50), selfUnit('c', 50)],
    tenancies: [selfTenancy('A1', 'a', '2020-01-01', '2025-03-31'), selfTenancy('A2', 'a', '2025-03-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C1', 'c', '2020-01-01', '2025-03-31'), selfTenancy('C2', 'c', '2025-03-01', null)],
    meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme')], readings: [selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 5000)],
    estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part: 'heat', value: 10000, method: 'buildingAverage', reason: 'Gerät defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }],
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
  }))
  const pot = s.heating?.[0]?.self?.pots.find((p) => p.pot === 'heating') ?? assert.fail('kein Topf Heizung')
  assert.deepEqual([pot.consumption, pot.estimatedConsumption, pot.substitutedConsumption], [20000, 10000, 5000])
})

test('#1426: Heizkostenabrechnung einer Anlage: Auszug vor dem Einzug nur in den Wohnungen, die sie versorgt', () => {
  const found = (unitId: string) => computeSettlement(selfSnapshot({
    startMonth: 7, plant: { units: ['a', 'b'].map((unitId) => ({ unitId, heatedAreaM2: null })) }, tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('X', unitId, '2025-12-01', '2025-09-01')],
  })).notices.filter((n) => n.code === 'tenancy.end-before-start').length
  assert.deepEqual([found('b'), found('c')], [1, 0])
})

// ---------- Rückfrage zu einer fernen Ablesung in einer geschätzten Wohnung (#1444) ----------

// Wohnungen A und B je 70 m², D 200 m², 4.000 € nur Heizung, A geschätzt mit 9.000 kWh, abgelesen am 10.11. (7.000) und je nach
// Fall am 31.12. (9.000).
const estimatedCase = (tenancies: Tenancy[], endRead: boolean, status: InterimGapStatus | null): ComputedSettlement => computeSettlement({
  ...selfSnapshot({
    plant: { hotWater: 'none' }, row: { waterConsumptionPct: null, dhwMethod: null }, deliveries: [],
    units: [selfUnit('a', 70), selfUnit('b', 70), selfUnit('d', 200)], tenancies: [selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('D', 'd', '2020-01-01', null), ...tenancies],
    meters: [selfMeter('wz-a', 'a', 'Wärme A', 'waerme'), selfMeter('wz-b', 'b', 'Wärme B', 'waerme'), selfMeter('wz-d', 'd', 'Wärme D', 'waerme')],
    readings: [selfReading('wz-a', '2024-12-31', 0), selfReading('wz-a', '2025-11-10', 7000), ...(endRead ? [selfReading('wz-a', '2025-12-31', 9000)] : []),
      selfReading('wz-b', '2024-12-31', 0), selfReading('wz-b', '2025-12-31', 10000), selfReading('wz-d', '2024-12-31', 0), selfReading('wz-d', '2025-12-31', 20000)],
    estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part: 'heat', value: 9000, method: 'buildingAverage', reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }] as unknown as NonNullable<SelfSnapshotOptions['estimates']>,
    costItems: [{ id: 'k', propertyId: 'objekt-1', period: periodKey('2025-01'), category: HEATING_CATEGORY, description: 'Heizkosten', amountCents: 400000, key: 'heatingSystem', heatingPlantId: 'hp', heatingPart: 'operating', heatingTarget: 'heating' }],
  }),
  interimGaps: status === null ? [] : [{ unitId: 'a', date: '2025-09-30', status, reason: '' }],
})
const before = selfTenancy('A1', 'a', '2020-01-01', '2025-09-30')
const edgeCase: Tenancy[] = [before, selfTenancy('A2', 'a', '2025-09-15', null)]
const cleanCase: Tenancy[] = [before, selfTenancy('A2', 'a', '2025-10-01', null)]
const CASES: [string, Tenancy[]][] = [
  ['Rand einer Überschneidung', edgeCase],
  ['sauberer Wechsel', cleanCase],
  ['drei nacheinander', [selfTenancy('A0', 'a', '2020-01-01', '2025-05-31'), selfTenancy('A1', 'a', '2025-06-01', '2025-09-30'), selfTenancy('A2', 'a', '2025-10-01', null)]],
]

test('#1444: Geschätzte Wohnung, alles abgelesen: Die Schätzung ersetzt jede Ablesung, also gibt es keine Rückfrage und keine Sperre', () => {
  // Beide Antworten ergeben dieselben Beträge: A trägt 30 % × 4.000 × 70/340 = 247,06 € und 2.800 × 9.000/39.000 = 646,15 €, zusammen 893,21 €.
  for (const [name, tenancies] of CASES) {
    const open = estimatedCase(tenancies, true, null)
    assert.equal(open.heating?.[0]?.self?.ok, true, name)
    for (const answer of ['useReading', 'imprecise'] as const) for (const t of tenancies) assert.equal(shareOf(open, t.id), shareOf(estimatedCase(tenancies, true, answer), t.id), `${name}, ${answer}`)
    assert.equal((changesOf(open) ?? []).some(([, , far]) => far), false, name)
  }
  const clean = estimatedCase(cleanCase, true, null)
  assert.equal((shareOf(clean, 'A1') ?? 0) + (shareOf(clean, 'A2') ?? 0), 89321)
})

test('#1444: Geschätzte Wohnung ohne Stand am Ende: Die ferne Ablesung wird nie still verwendet, und die Karte hat den Knopf', () => {
  // A1 behält mit der Ablesung 7.000 kWh; nach § 9b Abs. 3 geteilt trägt er 640 ‰ von 893,21 € = 571,65 €. Bei drei Mietern
  // nacheinander und am Rand der Überschneidung galt die Ablesung vorher ohne Rückfrage (645,20 €).
  for (const [name, tenancies] of CASES) {
    const open = estimatedCase(tenancies, false, null)
    assert.equal(open.heating?.[0]?.self?.ok, false, name)
    assert.deepEqual((changesOf(open) ?? []).filter(([date]) => date === '2025-09-30'), [['2025-09-30', 'off', true]], name)
  }
  assert.deepEqual(['A1', 'B'].map((id) => shareOf(estimatedCase(edgeCase, false, 'imprecise'), id)), [57165, 96501])
  assert.deepEqual(['A1', 'B'].map((id) => shareOf(estimatedCase(edgeCase, false, 'useReading'), id)), [64520, 94288])
})

test('#1444: Am Rand einer Überschneidung sprechen Fehler und Hinweise von ihr, nicht von Vor- und Nachmieter', () => {
  // A1 bis 30.09., A2 ab 15.09.: Der letzte Tag vor der Überschneidung ist der 14.09., sie endet am 30.09. Abgelesen am 10.11.
  // (57 bzw. 41 Tage daneben); der Verbrauch dazwischen zählt zu den Tagen, in denen beide dort wohnen.
  const textOf = (s: ComputedSettlement, code: string): string => s.notices.find((n) => n.code === code)?.text ?? assert.fail(code)
  const list = (start: string) => [selfTenancy('A1', 'a', '2020-01-01', '2025-09-30'), selfTenancy('A2', 'a', start, null)]
  const end = list('2025-09-15')
  assert.match(textOf(settleWith([], end, [['2025-11-10', 7000]]), 'heating.self-incomplete'), /Die Überschneidung endet am 30\.09\.2025, abgelesen wurde aber erst am 10\.11\.2025, 41 Tage daneben/)
  assert.match(textOf(settleWith([['2025-09-30', 'useReading']], end, [['2025-11-10', 7000]]), 'heating.interim-reading-far'),
    /Zum Ende der Überschneidung in A \(30\.09\.2025\) wurde am 10\.11\.2025 abgelesen .* zählt zur Zeit der Überschneidung; zurückgerechnet wird nicht\./)
  assert.match(textOf(settleWith([['2025-09-30', 'imprecise']], end, [['2025-11-10', 7000]]), 'heating.no-interim-reading'), /Die Zwischenablesung zum Ende der Überschneidung in A \(30\.09\.2025\) lässt/)
  // Beginn: A2 ab 01.05., abgelesen schon am 20.03., 41 Tage vor dem 30.04.
  const start = list('2025-05-01')
  assert.match(textOf(settleWith([], start, [['2025-03-20', 3000]]), 'heating.self-incomplete'), /Der letzte Tag davor ist der 30\.04\.2025, abgelesen wurde aber schon am 20\.03\.2025, 41 Tage daneben/)
  assert.match(textOf(settleWith([['2025-04-30', 'useReading']], start, [['2025-03-20', 3000]]), 'heating.interim-reading-far'),
    /Zum letzten Tag vor der Überschneidung in A \(30\.04\.2025\) wurde am 20\.03\.2025 abgelesen .* zählt zur Zeit der Überschneidung;/)
  // Am sauberen Wechsel bleibt es bei Vor- und Nachmieter.
  assert.match(textOf(settleWith([['2025-09-30', 'useReading']], cleanCase, [['2025-11-10', 7000]]), 'heating.interim-reading-far'), /Beim Wechsel in A zum 30\.09\.2025 .* zählt zum Vormieter;/)
})

test('#1444: Geschätzte Wohnung, „Nach § 9b Abs. 3“ gewählt: Der Hinweis nennt diese Antwort', () => {
  const texts = estimatedCase(cleanCase, false, 'imprecise').notices.map((n) => n.text)
  assert.equal(texts.some((t) => t.includes('Sie haben gewählt, diese Ablesung zu verwenden')), false)
  assert.equal(texts.some((t) => /Die Zwischenablesung zum Wechsel in A zum 30\.09\.2025 lässt nach Ihrer Angabe/.test(t)), true)
})

// ---------- Ferne Ablesung, und am selben Wechsel fehlt der Stand des anderen Topfs (#1479) ----------

// Wohnung C mit Wechsel zum 30.09.: Wärme 12.000 kWh im Jahr, davon 7.200 am `heat` abgelesen; der Warmwasserstand fehlt.
const oneMissing = (heat: string, status: InterimGapStatus | null): ComputedSettlement => computeSettlement({
  ...selfSnapshot({
    readings: selfReadings(2025).filter((r) => !(r.meterId === 'xw-c' && r.date === '2025-09-30')).map((r) => (r.meterId === 'wz-c' && r.date === '2025-09-30' ? { ...r, date: heat } : r)),
  }),
  interimGaps: status === null ? [] : [{ unitId: 'c', date: '2025-09-30', status, reason: '' }],
})
const heatOf = (s: ComputedSettlement): number[] => (s.heating?.[0]?.self?.units.find((u) => u.unitId === 'c')?.users ?? []).map((u) => Math.round(u.heatingConsumption ?? -1))

test('#1479: Ferne Heizungsablesung, nur der Warmwasserstand fehlt: Es wird gefragt, nicht still mit der Ablesung gerechnet', () => {
  const open = oneMissing('2025-11-10', null)
  assert.equal(open.heating?.[0]?.self?.ok, false)
  const text = open.notices.find((n) => n.code === 'heating.self-incomplete')?.text ?? assert.fail('Hinweis fehlt')
  assert.match(text, /fehlt ein Stand für das Warmwasser, und die Heizung wurde erst am 10\.11\.2025 abgelesen, 41 Tage daneben/)
  // Januar bis September 640 von 1.000 Promille: 7.680 kWh. Ebenso, wenn es nach der Angabe keine Zwischenablesung gab.
  for (const status of ['imprecise', 'missed', 'impossible'] as const) {
    const s = oneMissing('2025-11-10', status)
    assert.deepEqual([s.heating?.[0]?.self?.ok, heatOf(s)], [true, [7680, 4320]], status)
  }
  const used = oneMissing('2025-11-10', 'useReading')
  assert.deepEqual([used.heating?.[0]?.self?.ok, heatOf(used)], [true, [7200, 4800]])
  // Dass der Stand des Warmwassers fehlt, sagt der Hinweis weiter, ohne noch einmal zu fragen.
  const missed = used.notices.find((n) => n.code === 'heating.no-interim-reading-missed')?.text ?? assert.fail('Hinweis fehlt')
  assert.match(missed, /keine Zwischenablesung für das Warmwasser\. .*insoweit nach § 9b Abs\. 3/)
})

test('#1479: Nahe Heizungsablesung, der Warmwasserstand fehlt: keine Frage, die Ablesung gilt mit jeder Antwort', () => {
  for (const status of [null, 'missed', 'impossible'] as const) {
    const s = oneMissing('2025-10-05', status)
    assert.deepEqual([s.heating?.[0]?.self?.ok, heatOf(s)], [true, [7200, 4800]], String(status))
  }
})

test('#1444: Verteilung nach Wohnfläche vereinbart: Eine ferne Ablesung zählt nicht, also zeigt die Karte keine Frage', () => {
  // Zweifamilienhaus, B wohnt der Vermieter selbst: nur dort geht eine Vereinbarung nach § 2 HeizkostenV. Nur ohne sie sperrt die Ablesung und fragt die Karte.
  const both = snapshotOf({}, [selfTenancy('A1', 'a', '2020-01-01', '2025-09-30'), selfTenancy('A2', 'a', '2025-10-01', null)], [['2025-11-10', 7000]])
  const base: Snapshot = { ...both, tenancies: both.tenancies.filter((t) => t.id !== 'B'), units: both.units.map((u) => (u.id === 'b' ? { ...u, ...own, selfPersons: 1 } : u)) }
  const far = (s: ComputedSettlement) => (s.heating?.[0]?.self?.units ?? []).flatMap((u) => u.boundaries.filter((b) => b.far).map((b) => b.date))
  assert.deepEqual(far(computeSettlement(base)), ['2025-09-30'])
  const agreed = computeSettlement({ ...base, heatingPeriodRows: (base.heatingPeriodRows ?? []).map((r) => ({ ...r, agreedOtherwise: 'area' as const })) })
  assert.deepEqual([agreed.heating?.[0]?.self?.ok, agreed.heating?.[0]?.self?.agreedArea, far(agreed)], [true, true, []])
  assert.equal(noticeCodes(agreed).includes('heating.interim-reading-far'), false)
})

test('#1479: Umgekehrt ebenso: Ferne Warmwasserablesung, nur der Wärmestand fehlt', () => {
  // Warmwasser 50 m³ im Jahr, 38 davon am 10.11. abgelesen; nach § 9b Abs. 3 sind es bis 30.09. 50 × 273/365 = 37,40 m³.
  const run = (status: InterimGapStatus | null): ComputedSettlement => computeSettlement({
    ...selfSnapshot({ readings: selfReadings(2025).filter((r) => !(r.meterId === 'wz-c' && r.date === '2025-09-30')).map((r) => (r.meterId === 'xw-c' && r.date === '2025-09-30' ? { ...r, date: '2025-11-10' } : r)) }),
    interimGaps: status === null ? [] : [{ unitId: 'c', date: '2025-09-30', status, reason: '' }],
  })
  const waterOf = (s: ComputedSettlement): string[] => (s.heating?.[0]?.self?.units.find((u) => u.unitId === 'c')?.users ?? []).map((u) => (u.waterConsumption ?? -1).toFixed(2))
  const open = run(null)
  assert.equal(open.heating?.[0]?.self?.ok, false)
  assert.match(open.notices.find((n) => n.code === 'heating.self-incomplete')?.text ?? '', /fehlt ein Stand für die Heizung, und das Warmwasser wurde erst am 10\.11\.2025 abgelesen, 41 Tage daneben/)
  for (const status of ['imprecise', 'missed', 'impossible'] as const) assert.deepEqual([run(status).heating?.[0]?.self?.ok, waterOf(run(status))], [true, ['37.40', '12.60']], status)
  assert.deepEqual([run('useReading').heating?.[0]?.self?.ok, waterOf(run('useReading'))], [true, ['38.00', '12.00']])
})

test('#1479: Am Rand einer Überschneidung wird genauso gefragt, wenn nur der Stand des anderen Zählers fehlt', () => {
  // C1 bis 30.09., C2 ab 15.09.: Die Überschneidung endet am 30.09., abgelesen ist am 10.11. nur ein Zähler.
  for (const [lost, far] of [['xw-c', 'wz-c'], ['wz-c', 'xw-c']] as const) {
    const run = (status: InterimGapStatus | null): ComputedSettlement => computeSettlement({
      ...selfSnapshot({
        tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), selfTenancy('C1', 'c', '2020-01-01', '2025-09-30'), selfTenancy('C2', 'c', '2025-09-15', null)],
        readings: selfReadings(2025).filter((r) => !(r.meterId === lost && r.date === '2025-09-30')).map((r) => (r.meterId === far && r.date === '2025-09-30' ? { ...r, date: '2025-11-10' } : r)),
      }),
      interimGaps: status === null ? [] : [{ unitId: 'c', date: '2025-09-30', status, reason: '' }],
    })
    assert.equal(run(null).heating?.[0]?.self?.ok, false, far)
    assert.match(run(null).notices.find((n) => n.code === 'heating.self-incomplete')?.text ?? '', /Überschneidung endet am 30\.09\.2025.*10\.11\.2025/)
    for (const status of ['imprecise', 'useReading'] as const) assert.equal(run(status).heating?.[0]?.self?.ok, true, `${far} ${status}`)
    // Mitten in einem Mietverhältnis war keine Ablesung Pflicht, also fehlt auch keine.
    assert.equal(noticeCodes(run('useReading')).includes('heating.no-interim-reading-missed'), false, far)
  }
})

test('#1479: Eine alte Antwort „nicht durchgeführt“ gilt nicht für eine später nachgetragene ferne Ablesung', () => {
  // Ohne Ablesung geantwortet, danach die vom 10.11. eingetragen: Es fehlt kein Stand mehr, also wird nach ihr gefragt.
  const list = [selfTenancy('A1', 'a', '2020-01-01', '2025-09-30'), selfTenancy('A2', 'a', '2025-10-01', null)]
  for (const status of ['missed', 'impossible'] as const) {
    assert.equal(settleWith([['2025-09-30', status]], list).heating?.[0]?.self?.ok, true)
    const s = settleWith([['2025-09-30', status]], list, [['2025-11-10', 7000]])
    assert.deepEqual([s.heating?.[0]?.self?.ok, changesOf(s)], [false, [['2025-09-30', 'off', true]]], status)
  }
})

test('#1479: Geschätzte Wohnung nur mit zwei fernen Ablesungen: Gilt die erste nicht, begrenzt die zweite keinen Messwert und wird nicht erfragt', () => {
  // Wohnung C, Heizung geschätzt, ohne Stand am Anfang und am Ende. Abgelesen am 01.03. zum Wechsel am 31.01. und am 10.11. zum Wechsel am 30.09.
  const run = (first: { tenancies: Tenancy[], unit?: Partial<Unit>, status?: InterimGapStatus }): (boolean | string | undefined)[] => {
    const s = computeSettlement({
      ...selfSnapshot({
        units: [selfUnit('a', 70), selfUnit('b', 90), selfUnit('c', 40, first.unit)], tenancies: [selfTenancy('A', 'a', '2020-01-01', null), selfTenancy('B', 'b', '2020-01-01', null), ...first.tenancies],
        readings: [...selfReadings(2025).filter((r) => r.meterId !== 'wz-c'), selfReading('wz-c', '2025-03-01', 4000), selfReading('wz-c', '2025-11-10', 7000)],
        estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'c', part: 'heat', value: 9000, method: 'buildingAverage', reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }] as unknown as NonNullable<SelfSnapshotOptions['estimates']>,
      }),
      interimGaps: first.status === undefined ? [] : [{ unitId: 'c', date: '2025-01-31', status: first.status, reason: '' }],
    })
    return [s.heating?.[0]?.self?.ok, s.notices.find((n) => n.code === 'heating.self-incomplete')?.text]
  }
  const last = [selfTenancy('C1', 'c', '2025-02-01', '2025-09-30'), selfTenancy('C2', 'c', '2025-10-01', null)]
  // Der erste Wechsel zum 31.01., abgelesen am 01.03., der Warmwasserstand fehlt: „nicht durchgeführt“, also gilt die Ablesung nicht.
  const first = [selfTenancy('C0', 'c', '2020-01-01', '2025-01-31'), ...last]
  assert.deepEqual(run({ tenancies: first, status: 'missed' }), [true, undefined])
  assert.match(String(run({ tenancies: first })[1]), /Beim Wechsel in C zum 31\.01\.2025 .* erst am 01\.03\.2025 abgelesen/)
  // Eine Grenze nur zwischen Rollen des Vermieters: Eigennutzung bis 31.01., danach leer.
  assert.deepEqual(run({ tenancies: [selfTenancy('C1', 'c', '2025-06-01', '2025-09-30'), selfTenancy('C2', 'c', '2025-10-01', null)], unit: { participates: false, selfUsed: true, usageChanges: [{ from: '2025-02-01', usage: 'vermietet' }] } }), [true, undefined])
})

// ---------- Nur nach Fläche verteilt (§ 9a Abs. 2): Eine ferne Ablesung zählt nicht (#1484) ----------

// A 200 m², B 80 m², C 60 m² mit Wechsel zum 30.09. A hat `lost` nicht: 200 von 340 m² sind mehr als 25 %, dieser Topf geht nur nach
// Fläche. `far`: der Zähler von C, der erst am 10.11. abgelesen ist.
const overThreshold = (lost: string[], far: string[], status: InterimGapStatus | null = null, readOn = '2025-11-10'): ComputedSettlement => computeSettlement({
  ...selfSnapshot({
    units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters().filter((m) => !lost.includes(m.id)),
    readings: selfReadings(2025).filter((r) => !lost.includes(r.meterId)).map((r) => (far.includes(r.meterId) && r.date === '2025-09-30' ? { ...r, date: readOn } : r)),
  }),
  interimGaps: status === null ? [] : [{ unitId: 'c', date: '2025-09-30', status, reason: '' }],
})
const centsOf = (s: ComputedSettlement): [string, number][] => s.statements.map((x) => [x.tenancyId, x.totalShareCents])
const askedAt = (s: ComputedSettlement) => (s.heating?.[0]?.self?.units ?? []).flatMap((u) => u.boundaries.filter((b) => b.far).map((b) => `${u.unitId} ${b.date}`))

test('#1484: Geht die Verteilung nach § 9a Abs. 2 nur nach Fläche, fragt Mietfuchs nicht nach einer fernen Ablesung und verteilt', () => {
  const both = ['wz-a', 'xw-a']
  for (const far of [['wz-c'], ['xw-c'], ['wz-c', 'xw-c']]) {
    const s = overThreshold(both, far)
    assert.deepEqual([s.heating?.[0]?.self?.ok, askedAt(s), noticeCodes(s)], [true, [], []], far.join())
    // Dieselben Beträge wie mit jeder Antwort und wie mit einer Ablesung am Wechsel.
    for (const other of [overThreshold(both, far, 'useReading'), overThreshold(both, far, 'imprecise'), overThreshold(both, [])]) assert.deepEqual(centsOf(s), centsOf(other), far.join())
    // Eine nahe Ablesung nennt der Hinweis wie bisher, auch bei einer vereinbarten Verteilung nach Wohnfläche.
    const near = overThreshold(both, far, null, '2025-10-05')
    assert.deepEqual([near.heating?.[0]?.self?.ok, noticeCodes(near)], [true, ['heating.interim-reading-off']], far.join())
    // Eine alte Antwort „Ablesung verwenden“ behauptet nichts mehr.
    assert.deepEqual(noticeCodes(overThreshold(both, far, 'useReading')), [])
  }
})

test('#1484: Geht nur einer der beiden Töpfe nach Fläche, wird genau nach der fernen Ablesung des anderen gefragt', () => {
  for (const [lost, quiet, counting] of [['wz-a', 'wz-c', 'xw-c'], ['xw-a', 'xw-c', 'wz-c']] as const) {
    const s = overThreshold([lost], [quiet])
    assert.deepEqual([s.heating?.[0]?.self?.ok, askedAt(s), centsOf(s)], [true, [], centsOf(overThreshold([lost], []))], `${lost}: ${quiet}`)
    for (const far of [[counting], [quiet, counting]]) {
      const open = overThreshold([lost], far)
      assert.deepEqual([open.heating?.[0]?.self?.ok, askedAt(open)], [false, ['c 2025-09-30']], `${lost}: ${far.join()}`)
      assert.notDeepEqual(centsOf(overThreshold([lost], far, 'useReading')), centsOf(overThreshold([lost], far, 'imprecise')), `${lost}: ${far.join()}`)
    }
    // Der Stand des Topfs, der zählt, fehlt, und die ferne Ablesung gehört dem anderen: keine Frage, sondern § 9b Abs. 3.
    const missing = selfReadings(2025).filter((r) => r.meterId !== lost && !(r.meterId === counting && r.date === '2025-09-30')).map((r) => (r.meterId === quiet && r.date === '2025-09-30' ? { ...r, date: '2025-11-10' } : r))
    const lacking = computeSettlement(selfSnapshot({ units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters().filter((m) => m.id !== lost), readings: missing }))
    assert.deepEqual([lacking.heating?.[0]?.self?.ok, askedAt(lacking)], [true, []], lost)
  }
  // Unter der Grenze (B mit 80 von 340 m², 23,5 %) zählt der Verbrauch, also bleibt die Frage.
  assert.deepEqual(askedAt(overThreshold(['wz-b'], ['wz-c'])), ['c 2025-09-30'])
})

test('#1492: Geht ein Topf nach § 9a Abs. 2 nur nach Fläche, sperrt dort kein fehlender Stand; zählt der Stand, bleibt die Sperre', () => {
  const at = (lost: string[], missing: readonly (readonly [string, string])[]): ComputedSettlement => computeSettlement(selfSnapshot({
    units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters().filter((m) => !lost.includes(m.id)),
    readings: selfReadings(2025).filter((r) => !lost.includes(r.meterId) && !missing.some(([id, date]) => id === r.meterId && date === r.date)),
  }))
  const ok = (s: ComputedSettlement) => s.heating?.[0]?.self?.ok
  for (const date of ['2024-12-31', '2025-12-31']) {
    for (const missing of [[['wz-b', date]], [['xw-b', date]], [['wz-c', date], ['xw-c', date]]] as const) {
      const s = at(['wz-a', 'xw-a'], missing)
      assert.deepEqual([ok(s), centsOf(s), noticeCodes(s)], [true, centsOf(at(['wz-a', 'xw-a'], [])), []], `${date} ${missing.join(' ')}`)
    }
    // Nur ein Topf geht nach Fläche: Dort fehlt der Stand folgenlos, im anderen sperrt er.
    for (const [lost, quiet, counting] of [['wz-a', 'wz-b', 'xw-b'], ['xw-a', 'xw-b', 'wz-b']] as const) {
      assert.deepEqual([ok(at([lost], [[quiet, date]])), centsOf(at([lost], [[quiet, date]]))], [true, centsOf(at([lost], []))], `${date} ${quiet}`)
      assert.equal(ok(at([lost], [[counting, date]])), false, `${date} ${counting}`)
      assert.equal(ok(at([lost], [[quiet, date], [counting, date]])), false, `${date} beide`)
    }
    // Unter der Grenze (B mit 80 von 340 m²) zählt der Verbrauch.
    assert.equal(ok(at(['wz-b'], [['wz-c', date]])), false, date)
  }
  // Ohne erfassten Verbrauch ist die Wohnung kein Maß für eine Schätzung.
  const compared = (missing: readonly (readonly [string, string])[]) => at(['wz-a', 'xw-a'], missing).heating?.[0]?.self?.estimateOptions?.find((x) => x.unitId === 'c' && x.part === 'heat')?.comparable.map((x) => x.unitId)
  assert.deepEqual([compared([]), compared([['wz-b', '2025-12-31']])], [['b'], []])
  // Auch nicht, wenn an einem Tag zwei verschiedene Stände stehen.
  const twice = computeSettlement(selfSnapshot({ units: [selfUnit('a', 80), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters(), readings: [...selfReadings(2025), { id: 'zweiter', meterId: 'wz-b', date: '2025-12-31', value: 1 }] }))
  assert.deepEqual(twice.heating?.[0]?.self?.estimateOptions?.find((x) => x.unitId === 'c' && x.part === 'heat')?.comparable.map((x) => x.unitId), ['a'])
})

test('§ 9a Abs. 2: Eine geschätzte Wohnung, deren Zähler gelöscht ist, zählt für die Grenze einmal', () => {
  // A mit 80 von 340 m² sind 23,5 %; doppelt gezählt wären es 47 % und alles ginge nach Fläche.
  const s = computeSettlement(selfSnapshot({
    units: [selfUnit('a', 80), selfUnit('b', 200), selfUnit('c', 60)], meters: selfMeters().filter((m) => m.id !== 'wz-a'), readings: selfReadings(2025).filter((r) => r.meterId !== 'wz-a'),
    estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId: 'a', part: 'heat', value: 9000, method: 'buildingAverage', reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }],
  }))
  const self = s.heating?.[0]?.self
  assert.deepEqual([self?.ok, self?.pots.find((p) => p.pot === 'heating')?.overThreshold], [true, false])
})

test('#1484: Auch eine Schätzung über der Grenze (A mit 200 von 340 m² defekt) nimmt der fernen Ablesung in C die Frage, bei B mit 80 m² bleibt sie', () => {
  const estimatedIn = (unitId: string): ComputedSettlement => computeSettlement(selfSnapshot({
    units: [selfUnit('a', 200), selfUnit('b', 80), selfUnit('c', 60)], meters: selfMeters(),
    readings: selfReadings(2025).filter((r) => r.meterId !== `wz-${unitId}`).map((r) => (r.meterId === 'wz-c' && r.date === '2025-09-30' ? { ...r, date: '2025-11-10' } : r)),
    estimates: [{ plantId: 'hp', period: periodKey('2025-01'), unitId, part: 'heat', value: 9000, method: 'buildingAverage', reason: 'defekt', confirmed: true, cause: 'deviceFailure', capture: 'heatMeter', valueUnit: 'kWh' }],
  }))
  assert.deepEqual([estimatedIn('a').heating?.[0]?.self?.ok, askedAt(estimatedIn('a'))], [true, []])
  assert.deepEqual([estimatedIn('b').heating?.[0]?.self?.ok, askedAt(estimatedIn('b'))], [false, ['c 2025-09-30']])
})
