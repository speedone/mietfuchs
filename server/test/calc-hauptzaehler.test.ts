// Hauptzähler und Zwischenzähler (#116). Hat eine Wohnung der Verteilung keinen eigenen Zähler,
// ist ihr Verbrauch der Rest des Hauptzählers (Vorwegabzug). Vorher verteilte der
// Verbrauchsschlüssel nur über die Wohnungszähler, und bei einer Einliegerwohnung mit
// Zwischenzähler zahlte der Mieter das Wasser des Vermieters mit.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, type ComputedSettlement } from '../src/calc.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const meter = (id: string, unitId: string | null): SnapshotMeter => ({ id, unitId, type: 'kaltwasser' })
// Ein Jahr Verbrauch: Stand 0 am 31.12.2024, `amount` am 31.12.2025.
const used = (meterId: string, amount: number): SnapshotReading[] => [
  { meterId, date: '2024-12-31', value: 0 }, { meterId, date: '2025-12-31', value: amount },
]
const water: SnapshotCostItem = { id: 'w', period: calendarPeriod(2025), category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' }
const settle = (s: Partial<SnapshotSource>): ComputedSettlement => computeSettlement(snapshotOf({
  units: [], tenancies: [], costItems: [water], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
}, 2025))
const share = (s: ComputedSettlement, id: string) => s.statements.find((st) => st.tenancyId === id)?.totalShareCents
const codes = (s: ComputedSettlement) => s.notices.map((n) => n.code)

const hauptwohnung = unit('haupt', { participates: false, selfUsed: true, selfPersons: 3 })

test('Einliegerwohnung: der Rest des Hauptzählers ist der Verbrauch der eigenen Wohnung', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 20000, '40 von 200 m³')
  assert.equal(s.landlord.totalCents, 80000)
  assert.equal(s.selfUsedShareCents, 80000, 'der Rest ist Eigenanteil und nicht abziehbar')
  assert.deepEqual(codes(s), [])
  assert.match(s.statements[0]?.rows[0]?.basisText ?? '', /40 von 200/)
})

test('Haben alle Wohnungen Zähler, bleibt es bei der Verteilung nach Wohnungszählern', () => {
  // Die Messdifferenz zum Hauptzähler (hier 10 m³) trägt dann niemand gesondert; das ist die
  // bisherige Rechnung und bleibt es. #761: Ein Hinweis sagt es, keine Zahl ändert sich.
  const s = settle({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')],
    readings: [...used('hz', 110), ...used('za', 60), ...used('zb', 40)],
  })
  assert.equal(share(s, 't-a'), 60000)
  assert.equal(share(s, 't-b'), 40000)
  assert.deepEqual(codes(s), ['meter.main-rest-shared'])
})

test('Ohne Hauptzähler: die eigene Wohnung ohne Zähler bekommt eine Warnung, gerechnet wird wie bisher', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('zz', 'el')],
    readings: used('zz', 40),
  })
  assert.equal(share(s, 't'), 100000)
  assert.deepEqual(codes(s), ['meter.unit-without-meter'])
  assert.deepEqual(s.notices[0]?.subject, { kind: 'unit', id: 'haupt' })
  assert.match(s.warnings[0] ?? '', /Hauptzähler/)
})

test('Eine vermietete Wohnung ohne Zähler: der Rest geht an den Vermieter, nicht an die anderen Mieter', () => {
  // Wie viel davon auf die Wohnung ohne Zähler entfällt, weiß Mietfuchs nicht; zuschreiben ließe
  // es sich nur mit einer erfundenen Regel. Also warnt es, und der Rest bleibt beim Vermieter.
  const s = settle({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    meters: [meter('hz', null), meter('za', 'a')],
    readings: [...used('hz', 100), ...used('za', 30)],
  })
  assert.equal(share(s, 't-a'), 30000)
  assert.equal(share(s, 't-b'), 0)
  assert.equal(s.landlord.totalCents, 70000)
  assert.equal(s.selfUsedShareCents, 0)
  assert.deepEqual(codes(s), ['meter.unit-without-meter'])
  assert.deepEqual(s.notices[0]?.subject, { kind: 'unit', id: 'b' })
  // Die Meldung nennt den Ausweg (#117), statt nur zu sagen, dass sie dann nicht zutrifft.
  assert.match(s.warnings[0] ?? "", /„Weitere Angaben - Anschlüsse“/)
})

test('Zwischenzähler über dem Hauptzähler: Warnung, und es bleibt bei den Wohnungszählern', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 30), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 100000)
  assert.deepEqual(codes(s), ['meter.sub-exceeds-main', 'meter.unit-without-meter'])
})

// Praxistest vor 0.22: Alle Wohnungen haben Zähler, und sie zeigen zusammen mehr als der Hauptzähler (Kaltwasser samt
// Warmwasser 635 m³, Hauptzähler 500 m³). Die Warnung gab es nur, wenn einer Wohnung ein Zähler fehlte; darunter blieb es
// still, obwohl das Gegenstück (Hauptzähler zeigt mehr) einen Hinweis hat. Verteilt wird weiter nach den Wohnungszählern.
test('Alle Wohnungen gemessen, zusammen mehr als der Hauptzähler: Warnung, die Zahl bleibt; Warmwasser zählt beim Kaltwasser mit', () => {
  const s = settle({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b'), { id: 'wa', unitId: 'a', type: 'warmwasser' }],
    readings: [...used('hz', 50), ...used('za', 30), ...used('zb', 20), ...used('wa', 10)],
  })
  assert.equal(share(s, 't-a'), 66667, '40 von 60 m³: Kalt- und Warmwasser der Wohnung a')
  assert.equal(share(s, 't-b'), 33333)
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['meter.sub-exceeds-main', 'warning']])
  assert.match(s.notices[0]?.text ?? '', /die Kalt- und Warmwasserzähler der Wohnungen zeigen zusammen 60, mehr als der Hauptzähler \(50\)/)
  // Eine Messdifferenz nach oben bleibt still nur im Gleitkommarest: gleich viel ergibt keinen Hinweis.
  const equal = settle({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')],
    readings: [...used('hz', 50), ...used('za', 30), ...used('zb', 20)],
  })
  assert.deepEqual(codes(equal), [])
  // Durchsicht K3: Ablesungen sind auf 0,001 gerundet; ein Überschuss in dieser Größe je Zähler ist keine Warnung wert,
  // ein Hundertstel schon.
  const tiny = (extra: number) => settle({
    units: [unit('a'), unit('b')],
    tenancies: [tenancy('t-a', 'a'), tenancy('t-b', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')],
    readings: [...used('hz', 50), ...used('za', 30 + extra), ...used('zb', 20 + extra)],
  })
  assert.deepEqual(codes(tiny(0.0009)).filter((c) => c === 'meter.sub-exceeds-main'), [])
  assert.deepEqual(codes(tiny(0.01)).filter((c) => c === 'meter.sub-exceeds-main'), ['meter.sub-exceeds-main'])
})

test('Mit Teilnehmern zählt der Hauptzähler nicht, denn er misst das ganze Haus', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
    costItems: [{ ...water, participantUnitIds: ['el'] }],
  })
  assert.equal(share(s, 't'), 100000)
  assert.deepEqual(codes(s), [])
})

test('Invariante (#116): mit zufälligen Haupt- und Zwischenzählern gehen die Summen auf', () => {
  let seed = 116
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = 0; i < 300; i++) {
    const units = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, k) =>
      unit(`u${k}`, rnd() < 0.3 ? { participates: false, selfUsed: true } : {}))
    const tenancies = units.filter((u) => u.participates).map((u) => tenancy(`t-${u.id}`, u.id))
    const meters: SnapshotMeter[] = []
    const readings: SnapshotReading[] = []
    for (const u of units) {
      if (rnd() < 0.6) {
        meters.push(meter(`z-${u.id}`, u.id))
        readings.push(...used(`z-${u.id}`, Math.round(rnd() * 100)))
      }
    }
    if (rnd() < 0.7) {
      meters.push(meter('hz', null))
      readings.push(...used('hz', Math.round(rnd() * 300)))
    }
    const s = settle({ units, tenancies, meters, readings })
    const mieter = s.statements.reduce((a, st) => a + st.totalShareCents, 0)
    assert.equal(mieter + s.landlord.totalCents, s.totalCostsCents, `Fall ${i}`)
    for (const st of s.statements) assert.ok(st.totalShareCents >= 0, `Fall ${i}: negativer Anteil`)
    assert.ok(s.selfUsedShareCents <= s.landlord.totalCents, `Fall ${i}: Eigenanteil über Vermieteranteil`)
  }
})

test('§ 2 HeizkostenV: ist die eigene Wohnung nicht angelegt, sagt die Warnung, wie Mietfuchs die Ausnahme erkennt', () => {
  const heating: SnapshotCostItem = { id: 'h', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizöl', amountCents: 50000, key: 'area' }
  const nurEinlieger = settle({
    units: [unit('el')],
    tenancies: [{ ...tenancy('t', 'el'), heatingModel: 'inclusive' }],
    costItems: [heating],
  })
  assert.deepEqual(codes(nurEinlieger), ['heating.flat-rate'])
  assert.match(nurEinlieger.warnings[0] ?? '', /Wohnen Sie selbst im Haus/)
  // Mit drei Wohnungen hilft die eigene Wohnung nicht, der Satz entfällt.
  const dreiWohnungen = settle({
    units: [unit('a'), unit('b'), unit('c')],
    tenancies: [{ ...tenancy('t', 'a'), heatingModel: 'inclusive' }],
    costItems: [heating],
  })
  assert.doesNotMatch(dreiWohnungen.warnings[0] ?? '', /Wohnen Sie selbst im Haus/)
})

// ---------- Befunde der Durchsicht ----------

test('Ein Zähler ohne Ablesung zählt nicht als Zähler', () => {
  // Die eigene Wohnung hat einen angelegten, aber nie abgelesenen Zähler. Gälte er als Zähler,
  // zahlte der Mieter wieder die ganze Rechnung.
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el'), meter('zh', 'haupt')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 80000)
})

test('Ein Hauptzähler, der nicht das ganze Jahr abdeckt, wird nicht zur Basis, und das sagt eine Warnung', () => {
  // Der Versorger liest am 15.10. ab. Der Hauptzähler deckt 2025 dann nur bis dahin ab, und mit
  // ihm als Basis zahlte der Mieter 25 statt 20 Prozent.
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [
      { meterId: 'hz', date: '2024-10-15', value: 0 }, { meterId: 'hz', date: '2025-10-15', value: 200 },
      ...used('zz', 40),
    ],
  })
  assert.ok(codes(s).includes('meter.main-partial'), codes(s).join(', '))
  assert.match(s.warnings.join(' '), /31\.12\.2025|Jahresende/)
})

test('Eine leere Garage ohne Zähler nimmt der eigenen Wohnung nicht den Rest und warnt nicht', () => {
  const s = settle({
    units: [hauptwohnung, unit('el'), unit('garage', { areaM2: 0 })],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 80000)
  assert.deepEqual(codes(s), [])
})

test('Eine bewohnte Einheit außerhalb der Abrechnung ohne Zähler: der Rest ist nicht allein der Eigenanteil', () => {
  // Der Hauptzähler misst auch das Büro. Sein Verbrauch gehört nicht in den Eigenanteil, denn
  // der ist in der Steuer privat und nicht abziehbar.
  const s = settle({
    units: [hauptwohnung, unit('el'), unit('buero', { participates: false })],
    tenancies: [tenancy('t', 'el'), tenancy('t-buero', 'buero')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 0)
  assert.ok(codes(s).includes('meter.unit-without-meter'))
  assert.match(s.warnings.join(' '), /Eigenanteil/)
})

test('Hauptzähler vorhanden, aber unter den Wohnungszählern: der Hinweis empfiehlt keinen Hauptzähler', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 30), ...used('zz', 40)],
  })
  assert.doesNotMatch(s.warnings.join(' '), /Mit einem Hauptzähler/)
})

test('Auf der Abrechnung steht, dass die Basis der Hauptzähler ist', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.match(s.statements[0]?.rows[0]?.basisText ?? '', /40 von 200 \(Hauptzähler\)/)
})

test('Alle Wohnungen haben Zähler, erfassen aber weit weniger als der Hauptzähler: ein Hinweis, keine andere Zahl', () => {
  // Typisch, wenn die eigene Wohnung gar nicht angelegt ist. Die Zahl bleibt, denn eine
  // gewöhnliche Messdifferenz lässt sich davon nicht unterscheiden.
  const s = settle({
    units: [unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 100000)
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['meter.main-gap', 'hint']])
})

test('Deckt der Zwischenzähler nur einen Teil der Mietzeit ab, ist der Rest nicht allein der Eigenanteil', () => {
  // Befund der Integrationsdurchsicht: Der Zähler der Einliegerwohnung wurde erst im Juli
  // abgelesen, der Mieter wohnt aber das ganze Jahr. Sein Verbrauch bis Juli steckt dann im Rest
  // des Hauptzählers, und als Eigenanteil gebucht wäre er in der Steuer privat.
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), { meterId: 'zz', date: '2025-06-30', value: 0 }, { meterId: 'zz', date: '2025-12-31', value: 20 }],
  })
  assert.equal(s.selfUsedShareCents, 0)
  assert.deepEqual(codes(s), ['meter.unit-partial'])
  assert.deepEqual(s.notices[0]?.subject, { kind: 'unit', id: 'el' })
})

test('Eine vermietete Garage ohne Wasseranschluss gilt nicht als Wohnung ohne Zähler (#117)', () => {
  const garage = unit('garage', { areaM2: 0, noConnection: ['kaltwasser'] })
  const s = settle({
    units: [hauptwohnung, unit('el'), garage],
    tenancies: [tenancy('t', 'el'), tenancy('t-g', 'garage')],
    meters: [meter('hz', null), meter('zz', 'el')],
    readings: [...used('hz', 200), ...used('zz', 40)],
  })
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 80000, 'der Rest ist wieder Eigenanteil')
  assert.deepEqual(codes(s), [])
})

test('Zwei Zähler nacheinander (Tausch als neuer Zähler) gelten zusammen als lückenlos (zweite Integrationsdurchsicht)', () => {
  // Der alte Zähler lief bis Ende Juni, der neue ab dann. Mit dem kürzeren der beiden als Maßstab
  // galt die Wohnung als lückenhaft, und der Rest des Hauptzählers war kein Eigenanteil mehr.
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('alt', 'el'), meter('neu', 'el')],
    readings: [
      ...used('hz', 200),
      { meterId: 'alt', date: '2024-12-31', value: 0 }, { meterId: 'alt', date: '2025-06-30', value: 20 },
      { meterId: 'neu', date: '2025-06-30', value: 0 }, { meterId: 'neu', date: '2025-12-31', value: 20 },
    ],
  })
  assert.deepEqual(codes(s), [])
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 80000)
})

test('Durchsicht: ein zweiter Zähler ohne Ablesung neben einem ganzjährigen ist eine Lücke, kein Ersatz', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('kueche', 'el'), meter('bad', 'el')],
    readings: [...used('hz', 200), ...used('kueche', 40), { meterId: 'bad', date: '2024-12-31', value: 0 }],
  })
  assert.equal(s.selfUsedShareCents, 0, 'das Bad des Mieters wäre sonst Eigenanteil des Vermieters')
  assert.deepEqual(codes(s), ['meter.unit-partial'])
})

test('Durchsicht: Küche ganzjährig, Bad im Jahr getauscht, dazu ein Zähler aus früheren Jahren: lückenlos', () => {
  const s = settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('kueche', 'el'), meter('badAlt', 'el'), meter('badNeu', 'el'), meter('uralt', 'el')],
    readings: [
      ...used('hz', 200), ...used('kueche', 20),
      { meterId: 'badAlt', date: '2024-12-31', value: 0 }, { meterId: 'badAlt', date: '2025-06-30', value: 10 },
      { meterId: 'badNeu', date: '2025-06-30', value: 0 }, { meterId: 'badNeu', date: '2025-12-31', value: 10 },
      { meterId: 'uralt', date: '2019-12-31', value: 0 }, { meterId: 'uralt', date: '2021-12-31', value: 50 },
    ],
  })
  assert.deepEqual(codes(s), [])
  assert.equal(s.selfUsedShareCents, 80000)
})

test('§ 2 HeizkostenV: bei einer Eigentumswohnung kein Rat, die eigene Wohnung anzulegen (#121, Snapshot.property)', () => {
  const heating: SnapshotCostItem = { id: 'h', period: calendarPeriod(2025), category: 'Heizung und Warmwasser', description: 'Heizöl', amountCents: 50000, key: 'area' }
  const base = snapshotOf({ units: [unit('el')], tenancies: [{ ...tenancy('t', 'el'), heatingModel: 'inclusive' }], costItems: [heating], meters: [], readings: [], payments: [], closedSettlements: [] }, 2025)
  const etw = computeSettlement({ ...base, property: { kind: 'etw', cableBuiltBeforeDec2021: null } })
  assert.doesNotMatch(etw.warnings.join(' '), /Wohnen Sie selbst im Haus/)
  const efh = computeSettlement({ ...base, property: { kind: 'efh', cableBuiltBeforeDec2021: null } })
  assert.match(efh.warnings.join(' '), /Wohnen Sie selbst im Haus/)
})

// #1408: Wie viele Tage ein Zähler decken muss, zählt je Wohnung jeden Tag einmal, auch wenn sich zwei Mietverhältnisse
// überschneiden (Mieter bis 31.07., Nachmieter schon ab 01.07.).
test('Überschneiden sich zwei Mietverhältnisse, gilt der Zähler der Wohnung nicht als lückenhaft: Der Rest bleibt Eigenanteil (#1408)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  const run = (firstEnds: string, zw: SnapshotReading[] = [{ meterId: 'zw', date: '2024-12-31', value: 0 }, { meterId: 'zw', date: '2025-10-31', value: 100 }]) => settle({
    units: [hauptwohnung, unit('el')],
    tenancies: [{ ...tenancy('t1', 'el'), end: firstEnds }, { ...tenancy('t2', 'el'), start: '2025-07-01', end: '2025-10-31' }],
    meters: [meter('hz', null), meter('zw', 'el')],
    readings: [...used('hz', 300), ...zw],
  })
  // Wasser 1.000 €, Hauptzähler 300 m³. Der Zähler der Wohnung zeigt 100 m³ vom 01.01. bis 31.10., das sind alle 304 Tage, an
  // denen dort jemand wohnte. Ohne Überschneidung (Mieter bis 30.06.): 181 und 123 Tage, 198,46 € und 134,87 €; der Rest von
  // 200 m³ gehört der selbstgenutzten Wohnung ohne Zähler, 666,67 € Eigenanteil.
  const apart = run('2025-06-30')
  assert.deepEqual([share(apart, 't1'), share(apart, 't2'), parts(apart), apart.selfUsedShareCents, codes(apart)], [19846, 13487, { selfUse: 66667 }, 66667, []])
  // Mit Überschneidung im Juli (Mieter bis 31.07., 212 Tage) gibt es weiter keine Lücke: Der Zähler deckt jeden bewohnten Tag, der
  // Rest bleibt mit 666,67 € Eigenanteil. Den Juli tragen beide Mieter (das meldet der Hinweis zur Überschneidung): ungerundet
  // 232,456 € und 134,868 €, zusammen mit dem Eigenanteil 33,991 € mehr als die Rechnung; so viel steht beim Vermieter als negativer
  // Rest. Gerundet auf die Summe 1.000,00 €: 232,45 €, 134,87 €, 666,67 € und −33,99 € (die drei Rest-Cent gehen an die größten
  // Nachkommateile, der kleinste gehört dem ersten Mieter).
  const over = run('2025-07-31')
  assert.deepEqual([share(over, 't1'), share(over, 't2'), parts(over), over.selfUsedShareCents, codes(over)], [23245, 13487, { selfUse: 66667, vacancy: -3399 }, 66667, ['tenancy.overlap']])
  // Gegenprobe: Endet die Ablesung schon am 30.09., fehlen 31 der 304 Tage, mit und ohne Überschneidung.
  const short = run('2025-07-31', [{ meterId: 'zw', date: '2024-12-31', value: 0 }, { meterId: 'zw', date: '2025-09-30', value: 100 }])
  assert.equal(short.selfUsedShareCents, 0)
  assert.match(short.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /273 von 304 Tagen/)
})

// #1408, zweite Lage: Wie viele Tage der Zähler decken muss, hängt daran, wie lange in der Wohnung gewohnt wurde, nicht daran,
// für welche Tage ihr Mietverhältnis Kosten trägt. Der Hauptzähler misst auch die Wohnung außerhalb der Abrechnungseinheit.
test('Wohnung außerhalb der Abrechnungseinheit mit Mietverhältnis: Der Zähler muss die bewohnten Tage decken, gleich ab wann sie außerhalb ist (#1408)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 1.000 €, Hauptzähler 300 m³, Einliegerwohnung 60 m³ (200 €). In der Wohnung x wohnt bis 31.07. ein Mieter (212 Tage);
  // ihr Zähler zeigt 40 m³ und ist nur bis `readUntil` abgelesen. Der Rest von 200 m³ (666,67 €) gehört der selbstgenutzten
  // Wohnung ohne Zähler nur, wenn kein Zähler eine Lücke hat; sonst steckt deren Verbrauch im Rest, und er bleibt beim Vermieter.
  const run = (x: SnapshotUnit, readUntil: string) => settle({
    units: [hauptwohnung, unit('el'), x],
    tenancies: [tenancy('t', 'el'), { ...tenancy('tx', 'x'), end: '2025-07-31' }],
    meters: [meter('hz', null), meter('zz', 'el'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...used('zz', 60), { meterId: 'zx', date: '2024-12-31', value: 0 }, { meterId: 'zx', date: readUntil, value: 40 }],
  })
  const outside = unit('x', { participates: false })
  // Nur am 01.01. vermietet, ab 02.01. außerhalb: Der Mieter trägt einen Tag (40 m³ × 1/100 Tage bzw. 1/212 Tage).
  const later = unit('x', { usageChanges: [{ from: '2025-01-02', usage: 'ausgenommen' }] })
  // Abgelesen bis 10.04. (100 Tage): 112 bewohnte Tage fehlen, in beiden Lagen.
  const [a, b] = [run(outside, '2025-04-10'), run(later, '2025-04-10')]
  assert.deepEqual([parts(a), a.selfUsedShareCents], [{ outsideUnit: 13333, mainMeterRest: 66667 }, 0])
  assert.deepEqual([share(b, 'tx'), parts(b), b.selfUsedShareCents], [133, { outsideUnit: 13200, mainMeterRest: 66667 }, 0])
  for (const s of [a, b]) assert.match(s.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /100 von 212 Tagen/)
  // Abgelesen bis zum Auszug (212 Tage): keine Lücke, der Rest ist Eigenanteil, in beiden Lagen.
  const [c, d] = [run(outside, '2025-07-31'), run(later, '2025-07-31')]
  assert.deepEqual([parts(c), c.selfUsedShareCents], [{ selfUse: 66667, outsideUnit: 13333 }, 66667])
  assert.deepEqual([share(d, 'tx'), parts(d), d.selfUsedShareCents], [63, { selfUse: 66667, outsideUnit: 13270 }, 66667])
  for (const s of [c, d]) assert.equal(s.notices.some((n) => n.code === 'meter.unit-partial'), false)
})

// #1408, dieselbe Regel in der anderen Richtung: Jeder Nutzungswechsel einer Wohnung mit Mietverhältnis zählt die bewohnten Tage,
// nicht nur die Tage, für die das Mietverhältnis Kosten trägt.
test('Nutzungswechsel mit Mietverhältnis: Wohnt der Mieter länger dort, als die Wohnung mitrechnet, muss der Zähler auch diese Zeit decken (#1408)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 1.000 €, Hauptzähler 300 m³. Wohnung x: Mieter das ganze Jahr, ihr Zähler zeigt 60 m³ und ist nur für einen Teil des
  // Jahres abgelesen. Daneben die selbstgenutzte Wohnung ohne Zähler. Der Rest von 240 m³ (800,00 €) enthält dann auch, was in x in
  // der nicht abgelesenen Zeit verbraucht wurde: Er ist nicht der Verbrauch der eigenen Wohnung und bleibt beim Vermieter.
  const run = (x: SnapshotUnit, zx: [string, string]) => settle({
    units: [hauptwohnung, x],
    tenancies: [tenancy('tx', 'x')],
    meters: [meter('hz', null), meter('zx', 'x')],
    readings: [...used('hz', 300), { meterId: 'zx', date: zx[0], value: 0 }, { meterId: 'zx', date: zx[1], value: 60 }],
  })
  // Bis 31.03. außerhalb der Abrechnungseinheit, ab 01.04. darin; abgelesen erst ab 31.03. (275 von 365 bewohnten Tagen). Der
  // Mieter trägt die 60 m³ seiner Kostentage: 200,00 €.
  const joins = unit('x', { participates: false, usageChanges: [{ from: '2025-04-01', usage: 'vermietet' }] })
  const a = run(joins, ['2025-03-31', '2025-12-31'])
  assert.deepEqual([share(a, 'tx'), parts(a), a.selfUsedShareCents], [20000, { mainMeterRest: 80000 }, 0])
  assert.match(a.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /275 von 365 Tagen/)
  // Gegenprobe: das ganze Jahr abgelesen. 60 m³ über 365 Tage, davon 275 in der Abrechnung: 200 € × 275/365 = 150,68 € beim
  // Mieter, 49,32 € außerhalb, der Rest ist Eigenanteil.
  const b = run(joins, ['2024-12-31', '2025-12-31'])
  assert.deepEqual([share(b, 'tx'), parts(b), b.selfUsedShareCents, codes(b).includes('meter.unit-partial')], [15068, { selfUse: 80000, outsideUnit: 4932 }, 80000, false])
  // Im März als selbstgenutzt eingetragen, das Mietverhältnis läuft durch; abgelesen bis 30.06. (181 von 365 Tagen). 60 m³ über
  // 181 Tage: Januar und Februar (59 Tage) 65,19 € beim Mieter, März (31 Tage) 34,25 € Eigenanteil, April bis Juni (91 Tage)
  // 100,55 €, die der Mieter nicht trägt, weil seine Kostentage mit dem ersten vermieteten Abschnitt enden (Leerstand).
  // Ungerundet 65,193 €, 34,254 € und 100,552 €: Der fehlende Cent geht an den größten Nachkommateil, den Eigenanteil (34,26 €).
  const between = unit('x', { usageChanges: [{ from: '2025-03-01', usage: 'eigen' }, { from: '2025-04-01', usage: 'vermietet' }] })
  const c = run(between, ['2024-12-31', '2025-06-30'])
  assert.deepEqual([share(c, 'tx'), parts(c), c.selfUsedShareCents], [6519, { selfUse: 3426, mainMeterRest: 80000, vacancy: 10055 }, 3426])
  assert.match(c.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /181 von 365 Tagen/)
})

test('Selbstgenutzte Wohnung mit eigenem Zähler: Er muss das ganze Jahr decken, sonst bleibt der Rest des Hauptzählers beim Vermieter', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 1.000 €, Hauptzähler 300 m³, Einliegerwohnung 60 m³ (200,00 €). Zwei selbstgenutzte Wohnungen: eine ohne Zähler, eine
  // mit Zähler, der 40 m³ zeigt (133,33 €, Eigenanteil). Rest 200 m³ (666,67 €).
  const run = (readUntil: string) => settle({
    units: [hauptwohnung, unit('zweite', { participates: false, selfUsed: true, selfPersons: 1 }), unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el'), meter('ze', 'zweite')],
    readings: [...used('hz', 300), ...used('zz', 60), { meterId: 'ze', date: '2024-12-31', value: 0 }, { meterId: 'ze', date: readUntil, value: 40 }],
  })
  // Das ganze Jahr abgelesen: Der Rest gehört der Wohnung ohne Zähler, alles Eigenanteil (800,00 €).
  const whole = run('2025-12-31')
  assert.deepEqual([share(whole, 't'), parts(whole), whole.selfUsedShareCents, codes(whole)], [20000, { selfUse: 80000 }, 80000, []])
  // Nur bis 30.06. abgelesen (181 von 365 Tagen): Im Rest steckt auch der Verbrauch der zweiten Wohnung im zweiten Halbjahr. Eine
  // selbstgenutzte Wohnung ist das ganze Jahr bewohnt, ihr Zähler muss alle 365 Tage decken.
  const half = run('2025-06-30')
  assert.deepEqual([share(half, 't'), parts(half), half.selfUsedShareCents], [20000, { selfUse: 13333, mainMeterRest: 66667 }, 13333])
  assert.match(half.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /181 von 365 Tagen/)
})
