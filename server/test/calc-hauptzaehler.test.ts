// Hauptzähler und Zwischenzähler (#116). Hat eine Wohnung der Verteilung keinen eigenen Zähler,
// ist ihr Verbrauch der Rest des Hauptzählers (Vorwegabzug). Vorher verteilte der
// Verbrauchsschlüssel nur über die Wohnungszähler, und bei einer Einliegerwohnung mit
// Zwischenzähler zahlte der Mieter das Wasser des Vermieters mit.

import { calendarPeriod } from '../../shared/period.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, consumptionOverview, type ComputedSettlement } from '../src/calc.ts'
import { lateSwaps, meterPlaces } from '../src/kernel/readings.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotMeter, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { makeRng } from '../../shared/testing/random.ts'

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
  const rnd = makeRng(116)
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
  // Beide haben 50 m² und an 365 Tagen keinen Messwert: Der Rest (800,00 €) wird hälftig geschätzt (#1469).
  assert.equal(share(s, 't'), 20000)
  assert.equal(s.selfUsedShareCents, 40000)
  assert.match(s.notices.find((n) => n.code === 'meter.unit-without-meter')?.text ?? '', /nach Fläche und Tagen ohne Messwert auf haupt und buero: rund 400,00 € sind Ihr Eigenanteil, rund 400,00 € bleiben beim Vermieter und sind kein Eigenanteil/)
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
  // Rest 180 von 200 m³ = 900,00 €. Ohne Messwert: die eigene Wohnung an 365 Tagen, el an 181. 900 × 365/546 = 601,65 € (#1469).
  assert.equal(s.selfUsedShareCents, 60165)
  assert.deepEqual(codes(s), ['meter.unit-partial'])
  assert.match(s.notices[0]?.text ?? '', /der Zähler von el \(184 von 365 Tagen\).*rund 601,65 € sind Ihr Eigenanteil.*rund 298,35 € bleiben beim Vermieter.*ein Messwert fehlt bei el für 01\.01\.–30\.06\.2025 \(Zähler „[^“]*“\)\./)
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
  // Zwei Wohnungen gleicher Fläche mit je 365 Tagen ohne vollen Messwert: die Hälfte von 800,00 € (#1469).
  assert.equal(s.selfUsedShareCents, 40000, 'das Bad des Mieters wäre sonst ganz Eigenanteil des Vermieters')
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
  // Der uralte Zähler ist abgelöst: Vor dem Zeitraum begann ein neuer, gleich mit welchem Abstand. Weil der neu ist, fragt ein Hinweis (#1496).
  assert.deepEqual(codes(s), ['meter.replaced-late'])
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
  // 666,67 € × 365/(365 + 31) = 614,48 € Eigenanteil (#1469).
  assert.equal(short.selfUsedShareCents, 61448)
  assert.match(short.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /273 von 304 Tagen/)
})

// #1408, zweite Lage: Wie viele Tage der Zähler decken muss, hängt daran, wie lange in der Wohnung gewohnt wurde, nicht daran,
// für welche Tage ihr Mietverhältnis Kosten trägt. Der Hauptzähler misst auch die Wohnung außerhalb der Abrechnungseinheit.
test('Wohnung außerhalb der Abrechnungseinheit mit Mietverhältnis: Der Zähler muss die bewohnten Tage decken, gleich ab wann sie außerhalb ist (#1408)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 1.000 €, Hauptzähler 300 m³, Einliegerwohnung 60 m³ (200 €). In der Wohnung x wohnt bis 31.07. ein Mieter (212 Tage);
  // ihr Zähler zeigt 40 m³ und ist nur bis `readUntil` abgelesen. Der Rest von 200 m³ (666,67 €) gehört der selbstgenutzten
  // Wohnung ohne Zähler nur, wenn kein Zähler eine Lücke hat; sonst steckt deren Verbrauch im Rest, und er wird geteilt.
  const run = (x: SnapshotUnit, readUntil: string) => settle({
    units: [hauptwohnung, unit('el'), x],
    tenancies: [tenancy('t', 'el'), { ...tenancy('tx', 'x'), end: '2025-07-31' }],
    meters: [meter('hz', null), meter('zz', 'el'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...used('zz', 60), { meterId: 'zx', date: '2024-12-31', value: 0 }, { meterId: 'zx', date: readUntil, value: 40 }],
  })
  const outside = unit('x', { participates: false })
  // Nur am 01.01. vermietet, ab 02.01. außerhalb: Der Mieter trägt einen Tag (40 m³ × 1/100 Tage bzw. 1/212 Tage).
  const later = unit('x', { usageChanges: [{ from: '2025-01-02', usage: 'ausgenommen' }] })
  // Abgelesen bis 10.04. (100 Tage): 112 bewohnte Tage fehlen, in beiden Lagen. Eigenanteil 666,67 € × 365/477 = 510,13 € (#1469).
  const [a, b] = [run(outside, '2025-04-10'), run(later, '2025-04-10')]
  assert.deepEqual([parts(a), a.selfUsedShareCents], [{ selfUse: 51013, outsideUnit: 13333, mainMeterRest: 15654 }, 51013])
  assert.deepEqual([share(b, 'tx'), parts(b), b.selfUsedShareCents], [133, { selfUse: 51013, outsideUnit: 13200, mainMeterRest: 15654 }, 51013])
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
  // der nicht abgelesenen Zeit verbraucht wurde: Er ist nicht nur der Verbrauch der eigenen Wohnung und wird geteilt (#1469).
  const run = (x: SnapshotUnit, zx: [string, string]) => settle({
    units: [hauptwohnung, x],
    tenancies: [tenancy('tx', 'x')],
    meters: [meter('hz', null), meter('zx', 'x')],
    readings: [...used('hz', 300), { meterId: 'zx', date: zx[0], value: 0 }, { meterId: 'zx', date: zx[1], value: 60 }],
  })
  // Bis 31.03. außerhalb der Abrechnungseinheit, ab 01.04. darin; abgelesen erst ab 31.03. (275 von 365 bewohnten Tagen). Der
  // Mieter trägt die 60 m³ seiner Kostentage: 200,00 €. Eigenanteil am Rest: 800 × 365/(365 + 90) = 641,76 €.
  const joins = unit('x', { participates: false, usageChanges: [{ from: '2025-04-01', usage: 'vermietet' }] })
  const a = run(joins, ['2025-03-31', '2025-12-31'])
  assert.deepEqual([share(a, 'tx'), parts(a), a.selfUsedShareCents], [20000, { selfUse: 64176, mainMeterRest: 15824 }, 64176])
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
  // Vom Rest sind 800 × 365/(365 + 184) = 531,88 € Eigenanteil (#1469), mit dem März ungerundet 566,130 €; der Restcent geht jetzt an den Rest (268,124 €).
  assert.deepEqual([share(c, 'tx'), parts(c), c.selfUsedShareCents], [6519, { selfUse: 56613, mainMeterRest: 26813, vacancy: 10055 }, 56613])
  assert.match(c.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /181 von 365 Tagen/)
})

test('Selbstgenutzte Wohnung mit lückenhaftem Zähler neben einer ohne Zähler: Im Rest steckt nur eigener Verbrauch, er ist Eigenanteil (#1448)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 1.000 €, Hauptzähler 300 m³, Einliegerwohnung 60 m³ (200,00 €). Zwei selbstgenutzte Wohnungen: eine ohne Zähler, eine
  // mit Zähler, der 40 m³ zeigt (133,33 €, Eigenanteil). Rest 200 m³ (666,67 €).
  const run = (readUntil: string, tenantFrom = '2024-12-31', over: Partial<SnapshotCostItem> = {}) => settle({
    costItems: [{ ...water, ...over }],
    units: [hauptwohnung, unit('zweite', { participates: false, selfUsed: true, selfPersons: 1 }), unit('el')],
    tenancies: [tenancy('t', 'el')],
    meters: [meter('hz', null), meter('zz', 'el'), meter('ze', 'zweite')],
    readings: [...used('hz', 300), { meterId: 'zz', date: tenantFrom, value: 0 }, { meterId: 'zz', date: '2025-12-31', value: 60 }, { meterId: 'ze', date: '2024-12-31', value: 0 }, { meterId: 'ze', date: readUntil, value: 40 }],
  })
  // Das ganze Jahr abgelesen: Der Rest gehört der Wohnung ohne Zähler, alles Eigenanteil (800,00 €).
  const whole = run('2025-12-31')
  assert.deepEqual([share(whole, 't'), parts(whole), whole.selfUsedShareCents, codes(whole)], [20000, { selfUse: 80000 }, 80000, []])
  // Nur bis 30.06. abgelesen: Im Rest steckt auch der Verbrauch der zweiten Wohnung im zweiten Halbjahr. Der ist genauso privat, also
  // dieselben Beträge, und es fehlt keine Angabe, an der einer hängt. Bisher 666,67 € abziehbar. Ebenso mit gewähltem Eigenanteil.
  const chosen = { referenceMeterId: null, behindMeterIds: null, key: 'selfUse' as const, unitIds: null, subMeters: [] }
  for (const over of [{}, { meterRest: chosen }] satisfies Partial<SnapshotCostItem>[]) {
    const half = run('2025-06-30', '2024-12-31', over)
    assert.deepEqual([share(half, 't'), parts(half), half.selfUsedShareCents, codes(half)], [20000, { selfUse: 80000 }, 80000, []])
  }
  // Fehlt auch dem Mieter eine Ablesung (ab 31.03.), steckt sein Verbrauch mit im Rest: eigene Tage ohne Messwert 365 und 184, der
  // Mieter 90. 666,67 € × 549/639 = 572,77 € sind Eigenanteil (#1469), mit den gemessenen 133,33 € 706,10 €. Der Hinweis nennt beide.
  const both = run('2025-06-30', '2025-03-31')
  assert.deepEqual([share(both, 't'), parts(both)], [20000, { selfUse: 70610, mainMeterRest: 9390 }])
  assert.match(both.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /zweite \(181 von 365 Tagen\).*el \(275 von 365 Tagen\)/)
})

test('Nutzung in einem früheren Jahr gewechselt: Der Zähler muss die Tage der heutigen Nutzung decken (#1429)', () => {
  const parts = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
  // Wasser 2.000 €, Hauptzähler 200 m³ (10 € je m³). A 100 m³ = 1.000 €; Wohnung x, abgelesen vom 30.06. bis 31.12., 30 m³ = 300 €;
  // Rest 70 m³ = 700 €.
  const run = (x: SnapshotUnit, beside: SnapshotUnit, tenancies: SnapshotTenancy[]) => settle({
    costItems: [{ ...water, amountCents: 200000 }], units: [unit('a'), x, beside], tenancies: [tenancy('A', 'a'), ...tenancies],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')],
    readings: [...used('hz', 200), ...used('za', 100), { meterId: 'zx', date: '2025-06-30', value: 0 }, { meterId: 'zx', date: '2025-12-31', value: 30 }],
  })
  const since2023 = (usage: 'vermietet' | 'eigen'): Partial<SnapshotUnit> => ({ usageChanges: [{ from: '2023-01-01', usage }] })
  const self: Partial<SnapshotUnit> = { participates: false, selfUsed: true }
  // x ist vermietet, T zieht am 01.07. ein: Der Zähler deckt seine 184 Tage. Der Rest gehört der selbstgenutzten Wohnung y ohne
  // Zähler, also Eigenanteil. Gleich, ob x so angelegt oder 2023 von „selbstgenutzt“ umgestellt wurde, und ebenso bei y.
  const T = { ...tenancy('T', 'x'), start: '2025-07-01' }
  for (const x of [unit('x'), unit('x', { ...self, ...since2023('vermietet') })]) for (const y of [unit('y', self), unit('y', since2023('eigen'))]) {
    const s = run(x, y, [T])
    assert.deepEqual([share(s, 'A'), share(s, 'T'), parts(s), s.selfUsedShareCents, codes(s)], [100000, 30000, { selfUse: 70000 }, 70000, []])
  }
  // Gegenrichtung: x selbstgenutzt, daneben B vermietet ohne Zähler. Die 30 m³ sind Eigenanteil. Der Rest gehört
  // auch B: x fehlen 181 Tage, B 365. 700 € × 181/546 = 232,05 € sind Eigenanteil (#1469), zusammen 532,05 €.
  // Neben der selbstgenutzten Wohnung y ohne Zähler steckt im Rest nur eigener Verbrauch: Eigenanteil, wie im Test darüber (#1448).
  for (const x of [unit('x', self), unit('x', since2023('eigen'))]) {
    const s = run(x, unit('b'), [tenancy('B', 'b')])
    assert.deepEqual([share(s, 'A'), share(s, 'B'), parts(s), codes(s)], [100000, 0, { selfUse: 53205, mainMeterRest: 46795 }, ['meter.unit-partial', 'meter.unit-without-meter']])
    assert.match(s.notices[0]?.text ?? '', /184 von 365 Tagen/)
    const y = run(x, unit('y', self), [])
    assert.deepEqual([share(y, 'A'), parts(y), codes(y)], [100000, { selfUse: 100000 }, []])
  }
})

// Eigene einfache Rechnung über Zufallsbestände: Hauptzähler, eine selbstgenutzte Wohnung ohne Zähler, dazu Wohnungen mit Zähler, jede
// mit oder ohne Lücke. Jeder trägt seine gemessenen m³; der Rest wird nach Tagen ohne Messwert geteilt (gleiche Flächen, #1469).
test('Rest des Hauptzählers neben einer eigenen Wohnung ohne Zähler: ganz Eigenanteil genau dann, wenn kein Zähler eines Mieters eine Lücke hat (#1448, #1469)', () => {
  const rnd = makeRng(1448)
  const seen = { own: 0, tenant: 0 }
  for (let i = 0; i < 400; i++) {
    const homes = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, k) => ({ id: `w${k}`, own: rnd() < 0.5, gap: rnd() < 0.4, use: 1 + Math.floor(rnd() * 90) }))
    const main = homes.reduce((a, h) => a + h.use, 0) + 1 + Math.floor(rnd() * 200)
    const s = settle({
      units: [hauptwohnung, ...homes.map((h) => unit(h.id, h.own ? { participates: false, selfUsed: true } : {}))],
      tenancies: homes.filter((h) => !h.own).map((h) => tenancy(`t-${h.id}`, h.id)),
      meters: [meter('hz', null), ...homes.map((h) => meter(`z-${h.id}`, h.id))],
      readings: [...used('hz', main), ...homes.flatMap((h) => (h.gap ? [{ meterId: `z-${h.id}`, date: '2025-04-30', value: 0 }, { meterId: `z-${h.id}`, date: '2025-12-31', value: h.use }] : used(`z-${h.id}`, h.use)))],
    })
    const tenantGap = homes.some((h) => !h.own && h.gap)
    const ownUse = homes.filter((h) => h.own).reduce((a, h) => a + h.use, 0)
    const rest = main - homes.reduce((a, h) => a + h.use, 0)
    // 120 Tage bis 30.04. je Lücke, 365 für die eigene Wohnung ohne Zähler
    const [own, other] = [365 + 120 * homes.filter((h) => h.own && h.gap).length, 120 * homes.filter((h) => !h.own && h.gap).length]
    const want = (100000 * (ownUse + (rest * own) / (own + other))) / main
    assert.ok(Math.abs(s.selfUsedShareCents - want) <= 1, `Fall ${i}: Eigenanteil ${s.selfUsedShareCents}, von Hand ${want}`)
    for (const h of homes.filter((x) => !x.own)) assert.ok(Math.abs((share(s, `t-${h.id}`) ?? 0) - (100000 * h.use) / main) <= 1, `Fall ${i}: ${h.id}`)
    assert.equal(codes(s).includes('meter.unit-partial'), tenantGap, `Fall ${i}: Hinweis`)
    if (tenantGap) seen.tenant++
    else if (homes.some((h) => h.gap)) seen.own++
  }
  assert.ok(seen.own > 60 && seen.tenant > 60, JSON.stringify(seen))
})

// ---------- Welche Tage fehlen, und wem (#1469, #1470, #1471) ----------

const reasonsOf = (s: ComputedSettlement) => Object.fromEntries(s.landlord.rows.flatMap((r) => r.landlordParts ?? []).map((p) => [p.reason, p.cents]))
const textOf = (s: ComputedSettlement, code: string): string => s.notices.filter((n) => n.code === code).map((n) => n.text).join(' | ')
const own: Partial<SnapshotUnit> = { participates: false, selfUsed: true, selfPersons: 1 }
const read = (meterId: string, from: string, to: string, amount: number): SnapshotReading[] => [{ meterId, date: from, value: 0 }, { meterId, date: to, value: amount }]

test('Beim Mieter fehlt ein einziger Tag: Der Rest kippt nicht in den Abzug, geteilt wird nach Tagen ohne Messwert (#1469)', () => {
  // 1.000 €, Hauptzähler 300 m³, A 60 m³ (200,00 €), y eigen ohne Zähler: Rest 800,00 €.
  const run = (from: string) => settle({
    units: [unit('a'), unit('y', own)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a')],
    readings: [...used('hz', 300), ...read('za', from, '2025-12-31', 60)],
  })
  assert.deepEqual([share(run('2024-12-31'), 'A'), reasonsOf(run('2024-12-31'))], [20000, { selfUse: 80000 }])
  // Der 1. Januar fehlt: 800 × 365/366 = 797,81 € privat, 2,19 € abziehbar. Bisher 800,00 € abziehbar.
  const s = run('2025-01-01')
  assert.deepEqual([share(s, 'A'), reasonsOf(s), codes(s)], [20000, { selfUse: 79781, mainMeterRest: 219 }, ['meter.unit-partial']])
  assert.match(textOf(s, 'meter.unit-partial'), /a \(364 von 365 Tagen\).*rund 797,81 € sind Ihr Eigenanteil, rund 2,19 € bleiben beim Vermieter und sind kein Eigenanteil\. An den Beträgen der Mieter ändert die Schätzung nichts\..*ein Messwert fehlt bei a für 01\.01\.2025 \(Zähler „[^“]*“\)\./)
})

test('Lücke nur in eigener Zeit einer Wohnung mit Nutzungswechsel: Der Rest ist Eigenanteil (#1469)', () => {
  // x ist bis 30.06. selbst genutzt, dann wohnt T dort; abgelesen vom 31.03. bis 31.12. (275 Tage, 40 m³). T: 40 × 184/275 = 26,764 m³
  // = 89,21 €; x selbst 91/275 = 44,12 €; dazu der Rest von 200 m³ = 666,67 €: zusammen 710,79 €. Bisher 666,67 € abziehbar.
  const s = settle({
    units: [unit('a'), unit('y', own), unit('x', { ...own, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] })],
    tenancies: [tenancy('A', 'a'), { ...tenancy('T', 'x'), start: '2025-07-01' }],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', 300), ...used('za', 60), ...read('zx', '2025-03-31', '2025-12-31', 40)],
  })
  assert.deepEqual([share(s, 'A'), share(s, 'T'), reasonsOf(s), codes(s)], [20000, 8921, { selfUse: 71079 }, ['usage.changed']])
})

test('Lücke im Zähler der eigenen Wohnung neben einer Wohnung mit Mieterzeit ohne Zähler: Der Hinweis nennt sie, und nachtragen hilft (#1469)', () => {
  // x bis 30.06. selbst genutzt, dann vermietet, kein Zähler; e2 selbst genutzt, 40 m³ bis 30.06. abgelesen. Rest 200 m³ = 666,67 €.
  // Ohne Messwert: x 181 eigene und 184 Tage des Mieters, e2 184 eigene: 666,67 × 365/549 = 443,23 €, dazu e2 133,33 € = 576,56 €.
  const run = (until: string, amount: number) => settle({
    units: [unit('a'), unit('x', { ...own, usageChanges: [{ from: '2025-07-01', usage: 'vermietet' }] }), unit('e2', own)],
    tenancies: [tenancy('A', 'a'), { ...tenancy('T', 'x'), start: '2025-07-01' }],
    meters: [meter('hz', null), meter('za', 'a'), meter('ze', 'e2')], readings: [...used('hz', 300), ...used('za', 60), ...read('ze', '2024-12-31', until, amount)],
  })
  const s = run('2025-06-30', 40)
  assert.deepEqual([share(s, 'A'), s.selfUsedShareCents], [20000, 57656])
  assert.match(textOf(s, 'meter.unit-partial'), /ein Messwert fehlt bei e2 für 01\.07\.–31\.12\.2025 \(Zähler „[^“]*“\)\./)
  // Nachgetragen (200 m³ im Jahr): Der Rest von 40 m³ gehört x allein, 133,33 × 181/365 = 66,12 €; der Hinweis zu e2 entfällt.
  const filled = run('2025-12-31', 200)
  assert.deepEqual([share(filled, 'A'), filled.selfUsedShareCents, codes(filled).includes('meter.unit-partial')], [20000, 66667 + 6612, false])
})

test('Eine eigene und eine vermietete Wohnung ohne Zähler: Der Hinweis nennt beide Teile in der Anlage V und den Zwischenzähler (#1469)', () => {
  // Rest 800,00 €, gleiche Fläche, beide das ganze Jahr ohne Messwert: je 400,00 €.
  const s = settle({ units: [unit('a'), unit('y', own), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')], meters: [meter('hz', null), meter('za', 'a')], readings: [...used('hz', 300), ...used('za', 60)] })
  assert.deepEqual([share(s, 'A'), reasonsOf(s)], [20000, { selfUse: 40000, mainMeterRest: 40000 }])
  assert.match(textOf(s, 'meter.unit-without-meter'), /400,00 € sind Ihr Eigenanteil.*400,00 € .*sind kein Eigenanteil.*Zwischenzähler/s)
})

test('Lücke in der Zeit des Mieters, verdeckt durch Ablesungen im Leerstand: gemeldet, und ihr Verbrauch ist kein Eigenanteil (#1470)', () => {
  // x bis 30.06. vermietet (181 Tage), abgelesen vom 31.03. bis 31.12. (275 Tage, 40 m³). Es fehlen 90 Tage, gedeckt sind 91.
  const run = (readFrom: string) => settle({
    units: [unit('a'), unit('y', own), unit('x')], tenancies: [tenancy('A', 'a'), { ...tenancy('T', 'x'), end: '2025-06-30' }],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', 300), ...used('za', 60), ...read('zx', readFrom, '2025-12-31', 40)],
  })
  // T 40 × 91/275 = 44,12 €, Leerstand 40 × 184/275 = 89,21 €. Rest 666,67 € × 365/455 = 534,80 € privat, 131,87 € abziehbar.
  const s = run('2025-03-31')
  assert.deepEqual([share(s, 'A'), share(s, 'T'), reasonsOf(s)], [20000, 4412, { selfUse: 53480, vacancy: 8921, mainMeterRest: 13187 }])
  assert.match(textOf(s, 'meter.unit-partial'), /der Zähler von x \(91 von 181 Tagen\).*ein Messwert fehlt bei x für 01\.01\.–31\.03\.2025 \(Zähler „[^“]*“\)\./)
  // Ganz abgelesen: keine Lücke, der Rest ist Eigenanteil.
  assert.deepEqual([reasonsOf(run('2024-12-31')).selfUse, codes(run('2024-12-31'))], [66667, []])
})

test('Alle Wohnungen haben Zähler, der eigene eine Lücke: Die Mieter zahlen nur, was ihre Zähler messen (#1471)', () => {
  // 1.000 €, Hauptzähler 300 m³, A 60 m³, eigen 40 m³.
  const run = (until: string, over: Partial<SnapshotUnit> = own, main = 300, more: SnapshotTenancy[] = [], rest?: 'standard') => settle({
    costItems: [{ ...water, ...(rest ? { meterRest: { referenceMeterId: null, behindMeterIds: null, key: rest, unitIds: null, subMeters: [] } } : {}) }],
    units: [unit('a'), unit('x', over)], tenancies: [tenancy('A', 'a'), ...more],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', main), ...used('za', 60), ...read('zx', '2024-12-31', until, 40)],
  })
  // Ganz abgelesen: 60 von 100 m³, die Differenz tragen die Zähler im Verhältnis, wie bisher.
  const whole = run('2025-12-31')
  assert.deepEqual([share(whole, 'A'), reasonsOf(whole)], [60000, { selfUse: 40000 }])
  // Bis 30.06.: Der Verbrauch der eigenen Wohnung im zweiten Halbjahr steckt in der Differenz. A 60 von 300 m³ = 200,00 €, eigen 800,00 €.
  // Bisher zahlte A 600,00 €. „Wie bisher“ bei der Position ausdrücklich gewählt, ergibt dasselbe.
  for (const rest of [undefined, 'standard'] as const) {
    const s = run('2025-06-30', own, 300, [], rest)
    assert.deepEqual([share(s, 'A'), reasonsOf(s), s.selfUsedShareCents, codes(s)], [20000, { selfUse: 80000 }, 80000, ['meter.unit-partial']], rest)
    assert.match(textOf(s, 'meter.unit-partial'), /der Zähler von x \(181 von 365 Tagen\).*als Ihr Eigenanteil gilt \(666,67 €\); die Mieter zahlen nur, was ihre Zähler messen\..*ein Messwert fehlt bei x für 01\.07\.–31\.12\.2025 \(Zähler „[^“]*“\)\./)
  }
  // Eine vermietete Wohnung außerhalb der Abrechnungseinheit: ihr Verbrauch geht A genauso wenig an. x 40 m³ = 133,33 €, Rest 666,67 €
  // abziehbar beim Vermieter.
  const outside = run('2025-06-30', { participates: false }, 300, [tenancy('X', 'x')])
  assert.deepEqual([share(outside, 'A'), reasonsOf(outside)], [20000, { outsideUnit: 13333, mainMeterRest: 66667 }])
  // Zeigt der Hauptzähler nicht mehr als die Wohnungszähler, fehlt nichts: 60 von 100 m³.
  assert.deepEqual([share(run('2025-06-30', own, 100), 'A'), reasonsOf(run('2025-06-30', own, 100))], [60000, { selfUse: 40000 }])
  // Fehlt der Messwert einem Mieter, gilt für die übrigen dasselbe (#1539): A 60 von 300 m³, X 40 = 133,33 €, Rest 666,67 € abziehbar.
  const tenants = run('2025-06-30', {}, 300, [tenancy('X', 'x')])
  assert.deepEqual([share(tenants, 'A'), share(tenants, 'X'), reasonsOf(tenants)], [20000, 13333, { mainMeterRest: 66667 }])
})

// ---------- Warmwasserzähler beim Kaltwasser: Boiler dahinter und fehlende Tage (#1473, #1474) ----------

const hot = (id: string, unitId: string): SnapshotMeter => ({ id, unitId, type: 'warmwasser' })
// Jeder Weg: ohne Angabe zum Rest, „wie bisher“ ausdrücklich.
const STANDARD = { referenceMeterId: null, behindMeterIds: null, key: 'standard' as const, unitIds: null, subMeters: [] }
const ways: SnapshotCostItem[] = [water, { ...water, meterRest: STANDARD }]

test('Boiler in der Wohnung: Der Warmwasserzähler hinter dem Kaltwasserzähler zählt nicht doppelt (#1473)', () => {
  // 1.000 €, a und b je 100 m³ kalt, a dazu 30 m³ hinter dem Boiler. Mit Anschluss an die zentrale Anlage 130 zu 100.
  const run = (over: Partial<SnapshotUnit>, more: Partial<SnapshotSource> = {}, meters = [meter('za', 'a'), hot('wa', 'a'), meter('zb', 'b')]) => settle({
    units: [unit('a', over), unit('b')], tenancies: [tenancy('ta', 'a'), tenancy('tb', 'b')], meters,
    readings: [...used('za', 100), ...used('wa', 30), ...used('zb', 100)], ...more,
  })
  const both = (s: ComputedSettlement) => [share(s, 'ta'), share(s, 'tb')]
  assert.deepEqual(both(run({})), [56522, 43478])
  assert.deepEqual(both(run({ noConnection: ['warmwasser'] })), [50000, 50000])
  // Ohne Kaltwasserzähler misst nur er das Wasser und zählt weiter.
  assert.deepEqual(both(run({ noConnection: ['warmwasser'] }, {}, [hot('wa', 'a'), meter('zb', 'b')])), [23077, 76923])
  // Mit Hauptzähler (200 m³) passt es ebenso, statt mehr zu messen als er.
  for (const w of ways) {
    const s = run({ noConnection: ['warmwasser'] }, { costItems: [w], readings: [...used('hz', 200), ...used('za', 100), ...used('wa', 30), ...used('zb', 100)] }, [meter('hz', null), meter('za', 'a'), hot('wa', 'a'), meter('zb', 'b')])
    assert.deepEqual([both(s), codes(s)], [[50000, 50000], []])
  }
  // Ausgewählte Zähler hinter dem Hauptzähler: ebenso, solange auch der Kaltwasserzähler gewählt ist.
  const listed = run({ noConnection: ['warmwasser'] }, { costItems: [{ ...water, meterRest: { ...STANDARD, behindMeterIds: ['za', 'wa', 'zb'], key: 'landlord' as const } }], readings: [...used('hz', 200), ...used('za', 100), ...used('wa', 30), ...used('zb', 100)] }, [meter('hz', null), meter('za', 'a'), hot('wa', 'a'), meter('zb', 'b')])
  assert.deepEqual(both(listed), [50000, 50000])
  // Nach Warmwasser verteilt, zählt er wie immer.
  assert.deepEqual(both(run({ noConnection: ['warmwasser'] }, { costItems: [{ ...water, meterType: 'warmwasser' }] })), [100000, 0])
})

test('Fehlt dem Warmwasserzähler der eigenen Wohnung eine Ablesung, tragen die Mieter sie nicht mit (#1474)', () => {
  // 1.000 €, Hauptzähler 300 m³, Mieter 60, eigen 40 kalt (ganzes Jahr) und 20 warm (nur bis 30.06.): 60 von 300 sind 200 €. Bisher 60 von 120.
  const run = (w: SnapshotCostItem, until: string | null) => settle({
    units: [unit('m'), unit('e', { participates: false, selfUsed: true, selfPersons: 1 })], tenancies: [tenancy('t', 'm')], costItems: [w],
    meters: [meter('hz', null), meter('zm', 'm'), meter('ze', 'e'), hot('we', 'e')],
    readings: [...used('hz', 300), ...used('zm', 60), ...used('ze', 40), ...(until === null ? [] : [{ meterId: 'we', date: '2024-12-31', value: 0 }, { meterId: 'we', date: until, value: 20 }])],
  })
  for (const w of ways) {
    const s = run(w, '2025-06-30')
    assert.deepEqual([share(s, 't'), s.selfUsedShareCents], [20000, 80000])
    assert.match(s.notices.find((n) => n.code === 'meter.unit-partial')?.text ?? '', /e .*01\.07\.–31\.12\.2025/)
    // Vollständig abgelesen gilt das Verhältnis der Zähler; nie abgelesen ist er kein Zähler: 60 von 100.
    assert.deepEqual([share(run(w, '2025-12-31'), 't'), share(run(w, null), 't')], [50000, 60000])
  }
})

const span = (id: string, from: string, to: string, amount: number) => [{ meterId: id, date: from, value: 0 }, { meterId: id, date: to, value: amount }]
const self = { participates: false, selfUsed: true, selfPersons: 1 }

test('Boiler hinter einem Kaltwasserzähler, der nicht abgelesen ist: Der Warmwasserzähler zählt an diesen Tagen (#1473)', () => {
  // 2.000 €, kein Hauptzähler, A 100 m³, die andere Wohnung 30 m³ hinter dem Boiler.
  const run = (cold: { meterId: string, date: string, value: number }[], over: Partial<SnapshotUnit> = self, more: SnapshotTenancy[] = [], rest?: SnapshotCostItem['meterRest']) => settle({
    costItems: [{ ...water, amountCents: 200000, ...(rest ? { meterRest: rest } : {}) }],
    units: [unit('a'), unit('x', { ...over, noConnection: ['warmwasser'] })], tenancies: [tenancy('A', 'a'), ...more],
    meters: [meter('za', 'a'), meter('zx', 'x'), hot('wx', 'x')], readings: [...used('za', 100), ...used('wx', 30), ...cold],
  })
  // Nie oder nur im Vorjahr abgelesen: 100 von 130 m³ = 1.538,46 €. Bisher 2.000,00 €.
  for (const cold of [[], span('zx', '2022-12-31', '2023-12-31', 50)]) {
    const s = run(cold)
    assert.deepEqual([share(s, 'A'), s.selfUsedShareCents], [153846, 46154])
    // Mit einem Mieter dort zahlt er 461,54 €, bisher nichts.
    const let_ = run(cold, {}, [tenancy('X', 'x')])
    assert.deepEqual([share(let_, 'A'), share(let_, 'X')], [153846, 46154])
  }
  // Nur bis 31.01. (8 m³): 8 + 30 × 334/365 = 35,452 m³, A 2.000 × 100/135,452 = 1.476,54 €. Bisher 1.851,85 € und kein Hinweis.
  const short = run(span('zx', '2024-12-31', '2025-01-31', 8))
  assert.deepEqual([share(short, 'A'), codes(short)], [147654, ['meter.unit-partial']])
  assert.match(textOf(short, 'meter.unit-partial'), /x \(31 von 365 Tagen\).*weil es keinen Hauptzähler gibt.*01\.02\.–31\.12\.2025.*\(Zähler „/)
  // Ganz abgelesen zählt er nicht (100 von 140); fehlt nur der letzte Tag, zählt er nur dort: 40 + 30/365, A 1.427,73 €.
  assert.equal(share(run(used('zx', 40)), 'A'), 142857)
  assert.equal(share(run(span('zx', '2024-12-31', '2025-12-30', 40)), 'A'), 142773)
})

test('Der Stand vom 31. Dezember ist der Anfangsstand: Fehlt der Jahresstand danach, trägt der Vermieter die Lücke (#1474)', () => {
  // 1.000 €, Hauptzähler 300 m³, Mieter 60, eigen 40 m³ kalt und warm zuletzt am 31.12.2024 abgelesen: 60 von 300 = 200,00 €. Bisher
  // 600,00 €, mit einem Stand vom 01.01.2025 schon 200,00 €.
  const run = (hotReadings: { meterId: string, date: string, value: number }[], w = water, meters = [meter('ze', 'e'), hot('we', 'e')], cold = used('ze', 40)) => settle({
    units: [unit('m'), unit('e', self)], tenancies: [tenancy('t', 'm')], costItems: [w],
    meters: [meter('hz', null), meter('zm', 'm'), ...meters], readings: [...used('hz', 300), ...used('zm', 60), ...cold, ...hotReadings],
  })
  for (const w of ways) for (const last of ['2024-12-31', '2025-01-01']) {
    const s = run(span('we', '2023-12-31', last, 20), w)
    assert.deepEqual([share(s, 't'), s.selfUsedShareCents, codes(s)], [20000, 80000, ['meter.unit-partial']], last)
  }
  // Auch im Jahr davor zuletzt abgelesen ist vergessen; noch früher gilt er als ausgebaut: 60 von 100.
  assert.deepEqual(['2024-12-30', '2024-01-02', '2024-01-01'].map((last) => share(run(span('we', '2022-12-31', last, 20)), 't')), [20000, 60000, 60000])
  // Dasselbe mit einem zweiten Kaltwasserzähler (Bad) statt des Warmwasserzählers; der erste läuft schon länger, der zweite ist also nicht sein Vorgänger.
  const bath = (last: string) => run(span('zb', '2023-12-31', last, 20), water, [meter('ze', 'e'), meter('zb', 'e')], [{ meterId: 'ze', date: '2023-12-31', value: 0 }, { meterId: 'ze', date: '2024-12-31', value: 30 }, { meterId: 'ze', date: '2025-12-31', value: 70 }])
  assert.deepEqual([share(bath('2024-12-31'), 't'), share(bath('2025-01-01'), 't'), share(bath('2024-12-30'), 't')], [20000, 20000, 20000])
  // Zählertausch am 31.12.: Der neue schließt an, es fehlt nichts.
  const swapped = run([], water, [meter('alt', 'e'), meter('neu', 'e')], [...span('alt', '2023-12-31', '2024-12-31', 20), ...used('neu', 40)])
  assert.deepEqual([share(swapped, 't'), codes(swapped).includes('meter.unit-partial')], [60000, false])
})

test('Lücke der eigenen Wohnung, dem Hauptzähler fehlt ein Tag: hochgerechnet, und ein Hinweis (#1483)', () => {
  // 1.000 €, A 60 m³, eigen 40 m³ bis 30.06., Hauptzähler 300 m³ bis 30.12. (364 Tage). An diesen Tagen A 60 × 364/365 = 59,836, Rest
  // 200,164 m³ für 183 der 184 Tage ohne Messwert, also 1,094 für den fehlenden Tag; der Hauptzähler zeigt aber nur 300/364 = 0,824 am Tag
  // und A davon 0,164, bleiben 0,660. A 60 von 300,824 = 199,45 €. Bisher 600,00 €.
  const run = (from: string, to: string, w: SnapshotCostItem = water) => settle({
    costItems: [w], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...span('hz', from, to, 300), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)],
  })
  for (const w of ways) {
    const s = run('2024-12-31', '2025-12-30', w)
    assert.deepEqual([share(s, 'A'), s.selfUsedShareCents, codes(s).sort()], [19945, 80055, ['meter.main-partial', 'meter.unit-partial']])
    assert.match(textOf(s, 'meter.main-partial'), /364 von 365 Tagen.*hochgerechnet.*nachtragen/)
  }
  assert.match(run('2024-12-31', '2025-12-30').statements[0]?.rows[0]?.basisText ?? '', /60 von 300,82 \(Hauptzähler, fehlende Tage hochgerechnet\)/)
  // Eine gewählte Verteilung des Rests: Ohne Rest steckt die Lücke auch nicht in ihm, das sagte der Hinweis bisher.
  const chosen = run('2024-12-31', '2025-12-16', { ...water, meterRest: { ...STANDARD, key: 'area' as const } })
  assert.match(textOf(chosen, 'meter.unit-partial'), /lässt sich nicht bestimmen, solange der Hauptzähler dafür nicht verwendbar ist\..*die Mieter tragen den fehlenden Verbrauch also mit/)
  // Fehlen ihm 15 Tage, lässt sich nichts belegen: Es bleibt bei den Zählern, und der Hinweis nennt Wohnung, Zähler und Grund.
  const far = run('2024-12-31', '2025-12-16')
  assert.deepEqual([share(far, 'A'), codes(far).sort()], [60000, ['meter.main-partial', 'meter.unit-partial']])
  assert.match(textOf(far, 'meter.unit-partial'), /x \(181 von 365 Tagen\).*weil auch der Hauptzähler zu wenig.*die Mieter tragen den fehlenden Verbrauch also mit.*01\.07\.–31\.12\.2025/)
})

test('Lücke der eigenen Wohnung bei ausgewählten Teilnehmern: Der Hauptzähler gilt nach Abzug der übrigen, wenn die ganz gemessen sind (#1483)', () => {
  const run = (more: { units: SnapshotUnit[], readings: { meterId: string, date: string, value: number }[], main: number }) => settle({
    costItems: [{ ...water, participantUnitIds: ['a', 'x'] }], units: [unit('a'), unit('x', self), ...more.units],
    tenancies: [tenancy('A', 'a'), ...more.units.map((u) => tenancy(`T${u.id}`, u.id))],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), ...more.units.map((u) => meter(`z${u.id}`, u.id))],
    readings: [...used('hz', more.main), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40), ...more.readings],
  })
  // Alle sind Teilnehmer: A 60 von 300 = 200,00 €, bisher 600,00 €.
  const all = run({ units: [], readings: [], main: 300 })
  assert.deepEqual([share(all, 'A'), all.selfUsedShareCents, codes(all)], [20000, 80000, ['meter.unit-partial']])
  // b nimmt nicht teil und ist mit 100 m³ gemessen: Der Hauptzähler zeigt 400, für die Teilnehmer bleiben 300.
  const beside = run({ units: [unit('b')], readings: used('zb', 100), main: 400 })
  assert.deepEqual([share(beside, 'A'), beside.selfUsedShareCents], [20000, 80000])
  // b ohne Ablesung: Im Rest steckt auch sein Verbrauch, also nach den Zählern mit Hinweis.
  const unknown = run({ units: [unit('b')], readings: [], main: 400 })
  assert.equal(share(unknown, 'A'), 60000)
  assert.match(textOf(unknown, 'meter.unit-partial'), /weil der Hauptzähler auch Wohnungen misst, die an der Position nicht beteiligt/)
})

test('Lücke der eigenen Wohnung ohne Hauptzähler: ein Hinweis mit Wohnung, Zähler und Tagen, kein geratener Betrag (#1483)', () => {
  const run = (from: string, until: string, other = '2024-12-31') => settle({
    units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('za', 'a'), { ...meter('zx', 'x'), name: 'Küche' }],
    readings: [...span('za', other, '2025-12-31', 60), ...span('zx', from, until, 40)],
  })
  const s = run('2024-12-31', '2025-06-30')
  assert.deepEqual([share(s, 'A'), codes(s)], [60000, ['meter.unit-partial']])
  assert.match(textOf(s, 'meter.unit-partial'), /x \(181 von 365 Tagen\).*weil es keinen Hauptzähler gibt.*01\.07\.–31\.12\.2025.*\(Zähler „Küche“\).*geschätzt/)
  assert.deepEqual(codes(run('2024-12-31', '2025-12-31')), [])
  // Alle Zähler erst am 1. Januar abgelesen: Das Verhältnis stimmt, kein Hinweis.
  assert.deepEqual(codes(run('2025-01-01', '2025-12-31', '2025-01-01')), [])
})

test('Ein zweiter Zähler ohne Verbrauch im Zeitraum macht aus einer ganz abgelesenen Wohnung keine Lücke (#1471)', () => {
  // 1.000 €, Hauptzähler 300, A 60, eigen 40 m³, alles vom 31.12. bis 31.12. abgelesen: 600,00 € und 400,00 €. Der weitere Zähler änderte
  // das auf 200,00 € und 800,00 €, mit einem Hinweis auf eine Lücke, die niemand schließen kann.
  const [start, later] = [[{ meterId: 'neu', date: '2026-01-05', value: 0 }], span('neu', '2026-03-01', '2026-12-31', 9)]
  const run = (at: string, more: SnapshotReading[], w = water, unread = false, over: Partial<SnapshotUnit> = self) => settle({
    units: [unit('a'), unit('x', over)], tenancies: [tenancy('A', 'a'), ...(over === self ? [] : [tenancy('X', 'x')])], costItems: [w],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), ...(more.length > 0 || unread ? [meter('neu', at)] : [])], readings: [...used('hz', 300), ...used('za', 60), ...used('zx', 40), ...more],
  })
  const swapped = (day: string): SnapshotReading[] => [...(day > '2025-12-31' ? [{ meterId: 'zx', date: day, value: 47 }] : []), { meterId: 'neu', date: day, value: 0 }]
  for (const w of ways) for (const at of ['x', 'a']) for (const over of [self, { participates: false }]) {
    const plain = run(at, [], w, false, over)
    assert.equal(share(plain, 'A'), 60000)
    // `on`: Der erste Zähler läuft daneben weiter, der neue löst ihn also nicht ab.
    const on = [{ meterId: at === 'x' ? 'zx' : 'za', date: '2026-12-31', value: 100 }]
    for (const more of [start, later, [...start, ...on], [...later, ...on], [{ meterId: 'neu', date: '2025-12-31', value: 0 }, ...on], swapped('2026-03-01'), swapped('2025-12-31')]) {
      const s = run(at, more, w, false, over)
      assert.deepEqual([share(s, 'A'), s.selfUsedShareCents, codes(s)], [60000, plain.selfUsedShareCents, codes(plain)], JSON.stringify([at, more]))
    }
    // Noch gar keine Ablesung: derselbe Betrag, und ein Hinweis nennt den Zähler.
    const s = run(at, [], w, true, over)
    assert.deepEqual([share(s, 'A'), s.selfUsedShareCents, codes(s).includes('meter.unit-partial')], [60000, plain.selfUsedShareCents, false])
    assert.match(textOf(s, 'meter.unit-not-read'), /Zähler „.*hat noch keine Ablesung.*Verteilt wird nach den übrigen Zählern/)
  }
  // Neben einer eigenen Wohnung ohne Zähler zahlt A richtig 200,00 €; der Rest ist ganz Eigenanteil, nicht zur Hälfte abziehbar.
  for (const w of ways) for (const [more, unread] of [[start, false], [later, false], [[], true]] as const) {
    const s = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], costItems: [w],
      meters: [meter('hz', null), meter('za', 'a'), ...(more.length > 0 || unread ? [meter('neu', 'a')] : [])], readings: [...used('hz', 300), ...used('za', 60), ...more] })
    assert.deepEqual([share(s, 'A'), s.selfUsedShareCents], [20000, 80000])
  }
  // Ist er der einzige Zähler der Wohnung, gilt sie wie bisher als ohne Zähler.
  const only = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('neu', 'x')], readings: [...used('hz', 300), ...used('za', 60)] })
  assert.deepEqual([share(only, 'A'), only.selfUsedShareCents], [20000, 80000])
  // Dort fehlt der Hinweis „übrige Zähler“: Es gibt keine. Gefragt wird nach dem Stand (#1510).
  for (const w of ways) assert.match(textOf(settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], costItems: [w], meters: [meter('hz', null), meter('za', 'a'), { ...meter('neu', 'x'), name: 'neu' }], readings: [...used('hz', 300), ...used('za', 60)] }), 'meter.unit-not-read'), /„neu“ \(x\) hat keine Ablesungen, die den Abrechnungszeitraum decken\. Der Verbrauch dort steckt im (Rest des Hauptzählers|Allgemeinverbrauch), den die Mieter nicht zahlen/)
})

test('Ein vor dem Zeitraum abgelöster Zähler ist keine Lücke, ein vergessener schon (#1471, #1474)', () => {
  // Wie oben; der alte Zähler der eigenen Wohnung hat seine letzte Ablesung am 31.12.2024.
  const run = (oldFrom: string, oldTo: string, newFrom: string) => settle({
    units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('alt', 'x'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...used('za', 60), ...(oldFrom === oldTo ? [{ meterId: 'alt', date: oldTo, value: 0 }] : span('alt', oldFrom, oldTo, 20)),
      ...(newFrom < '2024-12-31' ? [{ meterId: 'zx', date: newFrom, value: 0 }, { meterId: 'zx', date: '2024-12-31', value: 5 }, { meterId: 'zx', date: '2025-12-31', value: 45 }] : used('zx', 40))],
  })
  // Der neue beginnt am Tag des Ausbaus oder bis zu 14 Tage davor: abgelöst.
  for (const from of ['2024-12-31', '2024-12-17']) assert.equal(share(run('2020-12-31', '2024-12-31', from), 'A'), 60000, from)
  // Beide liefen länger nebeneinander, oder der zweite hat nur einen Anfangsstand: Der Jahresstand ist vergessen.
  assert.equal(share(run('2020-12-31', '2024-12-31', '2024-12-16'), 'A'), 20000)
  assert.equal(share(run('2024-12-31', '2024-12-31', '2024-12-31'), 'A'), 20000)
  assert.equal(share(run('2024-12-25', '2024-12-31', '2024-12-20'), 'A'), 20000, 'der ältere der beiden misst weiter')
  assert.equal(share(run('2024-12-20', '2024-12-31', '2024-12-20'), 'A'), 20000, 'beide am selben Tag begonnen')
  // Dasselbe mit einer letzten Ablesung im Zeitraum: 14 Tage nebeneinander sind ein Tausch, 15 sind zwei.
  assert.equal(codes(run('2020-12-31', '2025-01-14', '2024-12-31')).includes('meter.unit-partial'), false)
  assert.equal(codes(run('2020-12-31', '2025-01-14', '2024-12-31')).includes('meter.replaced-assumed'), true)
  assert.equal(share(run('2020-12-31', '2025-01-15', '2024-12-31'), 'A'), 20000, 'letzte Ablesung im Zeitraum')
})

// ---------- Bedingungen, die vorher kein Test hielt ----------

const restOf = (key: string, over: Partial<NonNullable<SnapshotCostItem['meterRest']>> = {}): Partial<SnapshotCostItem> => ({ meterRest: { ...STANDARD, key, ...over } as NonNullable<SnapshotCostItem['meterRest']> })
const partsOf = (s: ComputedSettlement) => Object.fromEntries((s.landlord.rows[0]?.landlordParts ?? []).map((p) => [p.reason, p.cents]))
const flatWith = (z1: Partial<SnapshotUnit>, z2: Partial<SnapshotUnit>, over: Partial<SnapshotUnit> = {}) => [unit('w', { participates: false, ...over }), unit('z1', { parentUnitId: 'w', areaM2: 20, ...z1 }), unit('z2', { parentUnitId: 'w', areaM2: 20, ...z2 })]

test('Boiler in der Wohnung: Er gilt auch für den Warmwasserzähler eines ihrer Zimmer (#1473)', () => {
  // Kein Hauptzähler, a 10 m³, die Wohnung 10 m³, davon 4 m³ hinter dem Boiler im Zimmer z1: 500,00 € und je Zimmer 250,00 €.
  const s = settle({ units: [unit('a'), ...flatWith({}, {}, { noConnection: ['warmwasser'] })], tenancies: [tenancy('A', 'a'), tenancy('Y', 'z1'), tenancy('Z', 'z2')],
    meters: [meter('za', 'a'), meter('zw', 'w'), hot('hy', 'z1')], readings: [...used('za', 10), ...used('zw', 10), ...used('hy', 4)] })
  assert.deepEqual(['A', 'Y', 'Z'].map((id) => share(s, id)), [50000, 25000, 25000])
})

test('Fehlt dem Warmwasserzähler einer Wohnung mit eigenen Zimmern eine Ablesung, tragen die Mieter sie nicht mit (#1474)', () => {
  for (const w of ways) {
    const s = settle({ costItems: [w], units: [unit('a'), ...flatWith(self, self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zw', 'w'), hot('hw', 'w')],
      readings: [...used('hz', 300), ...used('za', 60), ...used('zw', 40), ...span('hw', '2024-12-31', '2025-06-30', 20)] })
    assert.deepEqual([share(s, 'A'), s.selfUsedShareCents], [20000, 80000])
  }
})

test('Der Rest geht nur an gewählte Empfänger: Eine Wohnung ohne Personen daneben nimmt nichts davon auf (#1475, #1450)', () => {
  // Hauptzähler 12, a 8, Wohnung 2 m³; die 2 m³ Rest gehen nur an a: 10 von 12 = 833,33 €.
  const run = (z1: Partial<SnapshotUnit>, tenancies: SnapshotTenancy[]) => settle({ costItems: [{ ...water, roomSplit: 'persons', ...restOf('meter', { unitIds: ['a'] }) }], units: [unit('a'), ...flatWith(z1, {})], tenancies: [tenancy('A', 'a'), ...tenancies],
    meters: [meter('hz', null), meter('za', 'a'), meter('zw', 'w')], readings: [...used('hz', 12), ...used('za', 8), ...used('zw', 2)] })
  const nobody = run({}, [{ ...tenancy('Y', 'z1'), persons: 0 }, { ...tenancy('Z', 'z2'), persons: 0 }])
  assert.deepEqual([share(nobody, 'A'), partsOf(nobody)], [83333, { outsideUnit: 16667 }])
  const own = run({ participates: false, selfUsed: true }, [])
  assert.deepEqual([share(own, 'A'), partsOf(own)], [83333, { selfUse: 16667 }])
  assert.match(textOf(own, 'basis.self-no-persons'), /sind 166,67 € der Kosten/)
  // Neben einer Einheit x außerhalb mit 1 m³ (Hauptzähler 13): 2/13 sind Eigenanteil, 1/13 bleibt außerhalb.
  // Ob z2 leer steht (Leerstand) oder ebenfalls eigen ist (die Wohnung ganz ohne Personen).
  for (const z2 of [{}, { participates: false, selfUsed: true }]) {
    const beside = settle({ costItems: [{ ...water, roomSplit: 'persons', ...restOf('meter', { unitIds: ['a'] }) }], units: [unit('a'), ...flatWith({ participates: false, selfUsed: true }, z2), unit('x', { participates: false })], tenancies: [tenancy('A', 'a')],
      meters: [meter('hz', null), meter('za', 'a'), meter('zw', 'w'), meter('zx', 'x')], readings: [...used('hz', 13), ...used('za', 8), ...used('zw', 2), ...used('zx', 1)] })
    assert.deepEqual(partsOf(beside), { selfUse: 15385, outsideUnit: 7692 })
  }
  // z1 erst ab 01.07. eigen, davor ein Mieter, z2 leer: 184 von 546 Personentagen der 166,67 € sind Eigenanteil, 181 Leerstand.
  const later = run({ usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }, [{ ...tenancy('Y', 'z1'), end: '2025-06-30' }])
  assert.deepEqual([share(later, 'Y'), partsOf(later)], [5525, { selfUse: 5617, vacancy: 5525 }])
})

test('Nur der Warmwasserzähler hinter dem Boiler gewählt: Er zählt, der Kaltwasserzähler davor steht nicht in der Liste (#1473)', () => {
  // Hauptzähler 300: a 30 m³ warm = 100,00 €, b 40 m³ = 133,33 €, den Rest trägt der Vermieter.
  const s = settle({ costItems: [{ ...water, ...restOf('landlord', { behindMeterIds: ['wa', 'zb'] }) }], units: [unit('a', { noConnection: ['warmwasser'] }), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), hot('wa', 'a'), meter('zb', 'b')], readings: [...used('hz', 300), ...used('za', 60), ...used('wa', 30), ...used('zb', 40)] })
  assert.deepEqual([share(s, 'A'), share(s, 'B')], [10000, 13333])
})

test('Zeigt der Hauptzähler nur so viel mehr, wie das Runden der Stände ergibt, bleibt es trotz Lücke beim Verhältnis der Zähler (#1471)', () => {
  // Drei Zähler zu drei Nachkommastellen: bis 0,003 m³. A 60 von 100 bzw. 60 von 100,004 = 599,98 €.
  for (const w of ways) for (const [main, expected] of [[100.002, 60000], [100.004, 59998]] as const) {
    const s = settle({ costItems: [w], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')],
      readings: [...used('hz', main), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
    assert.equal(share(s, 'A'), expected, String(main))
  }
})

test('Allgemeinverbrauch als Eigenanteil: ein Zähler neben dem Bezug, eine Lücke, eine reine Messdifferenz (#98, #1469)', () => {
  const run = (over: Partial<SnapshotUnit>, tenancies: SnapshotTenancy[], to: string, behind: string[] | null) => settle({ costItems: [{ ...water, ...restOf('selfUse', { behindMeterIds: behind }) }], units: [unit('a'), unit('x', over)], tenancies: [tenancy('A', 'a'), ...tenancies],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', 300), ...used('za', 60), ...span('zx', '2024-12-31', to, 40)] })
  // Nur einen Teil des Jahres selbst genutzt: Der Zähler neben dem Bezug sagt nicht, dass der Rest nichts Eigenes enthält. 800 × 184/365.
  const phased = run({ usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }, [{ ...tenancy('X', 'x'), end: '2025-06-30' }], '2025-12-31', ['za'])
  assert.deepEqual(partsOf(phased), { selfUse: 40329, mainMeterRest: 39671 })
  assert.match(textOf(phased, 'meter.unit-without-meter'), /der Allgemeinverbrauch wird geschätzt geteilt\. Mietfuchs schätzt, wie viel vom Allgemeinverbrauch Ihr eigener/)
  // Mit einer Lücke in eigener Zeit ist der Rest keine Messdifferenz, und der Satz dazu entfällt.
  const gap = run(self, [], '2025-06-30', null)
  assert.deepEqual([partsOf(gap), codes(gap).includes('meter.rest-not-self')], [{ selfUse: 80000 }, false])
  const whole = run(self, [], '2025-12-31', null)
  assert.deepEqual([partsOf(whole), codes(whole)], [{ selfUse: 13333, mainMeterRest: 66667 }, ['meter.rest-not-self']])
})

test('Lücke einer Wohnung außerhalb der Abrechnung: Der Hinweis nennt Zeit, Betrag und Folge, bei einer Gutschrift ohne Minus (#1471)', () => {
  for (const w of ways) for (const sign of [1, -1]) {
    const s = settle({ costItems: [{ ...w, amountCents: sign * 100000 }], units: [unit('a'), unit('x', { participates: false })], tenancies: [tenancy('A', 'a'), tenancy('X', 'x')],
      meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', 300), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
    assert.equal(share(s, 'A'), sign * 20000)
    assert.match(textOf(s, 'meter.unit-partial'), sign > 0 ? /beim Vermieter bleibt und nicht als Eigenanteil gilt \(666,67 €\); die Mieter zahlen nur, was ihre Zähler messen\. .*bei x für 01\.07\.–31\.12\.2025/ : /\(Gutschrift von 666,67 €\)/)
  }
})

test('Geschätzter Rest: Die Hinweise nennen Maßstab und Beträge, und einer verweist auf den anderen (#1469)', () => {
  const base = { meters: [meter('hz', null), meter('za', 'a')], readings: [...used('hz', 300), ...used('za', 60)] }
  for (const w of ways) {
    // b ohne eingetragene Fläche zählt mit der von x; Gutschrift 1.000 €, davon 800 € Rest.
    const credit = settle({ ...base, costItems: [{ ...w, amountCents: -100000 }], units: [unit('a'), unit('x', self), unit('b', { areaM2: 0 })], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')] })
    assert.match(textOf(credit, 'meter.unit-without-meter'), /wie viel vom (Rest des Hauptzählers|Allgemeinverbrauch) Ihr eigener Verbrauch ist, und teilt ihn .*\(eine Einheit ohne eingetragene Fläche zählt mit der durchschnittlichen der übrigen\) auf x und b: von der Gutschrift gehören rund 400,00 € zu Ihrem Eigenanteil, rund 400,00 € bleiben beim Vermieter und zählen nicht zum Eigenanteil/)
    // x mit Lücke, b ohne Zähler: Die Schätzung steht einmal, im Hinweis zu b.
    const both = settle({ costItems: [w], units: [unit('a'), unit('x', self), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')], meters: [...base.meters, meter('zx', 'x')], readings: [...base.readings, ...span('zx', '2024-12-31', '2025-06-30', 40)] })
    assert.match(textOf(both, 'meter.unit-partial'), /schätzt \(siehe den Hinweis zu den Einheiten ohne Zähler\)/)
    assert.match(textOf(both, 'meter.unit-without-meter'), /nach Fläche und Tagen ohne Messwert auf b und x: rund 223,44 €/)
    // Eine einzige Einheit ohne Zähler, die das ganze Jahr bewohnt ist, teilt genau nach Tagen; steht sie zeitweise leer, wird geschätzt.
    const phased = (end: string) => textOf(settle({ ...base, costItems: [w], units: [unit('a'), unit('x', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })], tenancies: [tenancy('A', 'a'), { ...tenancy('X', 'x'), end }] }), 'meter.unit-without-meter')
    assert.match(phased('2025-06-30'), /gilt für die Tage als Eigenanteil/)
    assert.match(phased('2025-03-31'), /nach Tagen ohne Messwert auf x: rund 537,23 €/)
  }
})

test('Wird der Hauptzähler wegen einer Lücke des Vermieters zur Basis, zählt auch seine Ablesung in der Zukunft (#1471)', () => {
  const run = (to: string) => computeSettlement(snapshotOf({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], costItems: [water], payments: [], closedSettlements: [], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')],
    readings: [{ meterId: 'hz', date: '2024-12-31', value: 0 }, { meterId: 'hz', date: '2026-12-31', value: 600 }, ...used('za', 60), ...span('zx', '2024-12-31', to, 40)] }, 2025), { asOf: '2026-02-01' })
  assert.equal(codes(run('2025-06-30')).includes('meter.reading-future'), true)
  assert.equal(codes(run('2025-12-31')).includes('meter.reading-future'), false)
})

// ---------- Zähler, die nicht mehr abgelesen sind (#1471) ----------

// 1.000 €, Hauptzähler 300, A 60; die Küche der eigenen Wohnung x ist seit 2020 ganz abgelesen und zeigt 40. Fehlt dort ein Messwert, zahlt A
// 60 von 300 = 200,00 €, sonst 60 von 100 = 600,00 €.
const kitchen: SnapshotReading[] = [{ meterId: 'zx', date: '2020-01-01', value: 0 }, { meterId: 'zx', date: '2024-12-31', value: 100 }, { meterId: 'zx', date: '2025-12-31', value: 140 }]
const readAt = (meterId: string, ...dates: string[]): SnapshotReading[] => dates.map((date, i) => ({ meterId, date, value: i * 50 }))
const listed = (w: SnapshotCostItem): SnapshotCostItem => ({ ...w, participantUnitIds: ['a', 'x'] })
const withBath = (more: SnapshotReading[], o: { way?: SnapshotCostItem, over?: Partial<SnapshotUnit>, type?: 'kaltwasser' | 'warmwasser', main?: boolean, old?: SnapshotReading[] } = {}) => settle({
  units: [unit('a'), unit('x', o.over ?? self)], tenancies: [tenancy('A', 'a'), ...(o.over && !o.over.selfUsed ? [tenancy('X', 'x')] : [])], costItems: [o.way ?? water],
  meters: [...(o.main === false ? [] : [meter('hz', null)]), meter('za', 'a'), meter('zx', 'x'), ...[...new Set(more.map((r) => r.meterId))].map((id) => ({ ...(o.type === 'warmwasser' ? hot(id, 'x') : meter(id, 'x')), name: id }))],
  readings: [...(o.main === false ? [] : used('hz', 300)), ...used('za', 60), ...(o.old ?? kitchen), ...more],
})

test('Vergessen ist ein Zähler, dessen letzter Stand im Zeitraum davor liegt, auch vor dem letzten Tag und mit nur einem Stand (#1471)', () => {
  const lists = [['2020-01-01', '2024-06-30'], ['2023-12-15', '2024-12-15'], ['2020-01-01', '2024-12-30'], ['2020-01-01', '2024-12-31'], ['2024-12-15'], ['2024-12-30'], ['2024-12-31']]
  for (const dates of lists) for (const way of [...ways, listed(water)]) for (const over of [self, { participates: false }]) for (const type of ['kaltwasser', 'warmwasser'] as const) {
    if (way.participantUnitIds && over !== self) continue
    const s = withBath(readAt('bad', ...dates), { way, over, type })
    assert.equal(share(s, 'A'), 20000, JSON.stringify([dates, type]))
    assert.match(textOf(s, 'meter.unit-partial'), /ein Messwert fehlt bei x für 01\.01\.–31\.12\.2025 \(Zähler „bad“\).*ausgebaut/)
  }
  // Beide Zähler am 15.12. abgelesen, im Jahr darauf nur die Küche.
  const both = withBath(readAt('bad', '2023-12-15', '2024-12-15'), { old: readAt('zx', '2023-12-15', '2024-12-15', '2025-12-31') })
  assert.equal(share(both, 'A'), 20000)
  // Ohne Hauptzähler weiß niemand, wie viel fehlt: 60 von 100, und der Hinweis nennt den Zähler, auch mit Teilnehmerliste.
  for (const way of [water, listed(water)]) {
    const s = withBath(readAt('bad', '2023-12-15', '2024-12-15'), { way, main: false })
    assert.equal(share(s, 'A'), 60000)
    assert.match(textOf(s, 'meter.unit-partial'), /die Mieter tragen den fehlenden Verbrauch also mit.*bei x für 01\.01\.–31\.12\.2025 \(Zähler „bad“\)/)
  }
})

test('Ein Zähler, der schon einen ganzen Zeitraum ohne Stand ist, zählt nicht mehr, und ein Hinweis nennt ihn (#1471)', () => {
  for (const dates of [['2020-01-01', '2023-12-31'], ['2021-05-01']]) for (const way of [...ways, listed(water)]) for (const type of ['kaltwasser', 'warmwasser'] as const) {
    const s = withBath(readAt('bad', ...dates), { way, type })
    assert.equal(share(s, 'A'), 60000)
    assert.match(textOf(s, 'meter.former'), /Zähler „bad“ \(x\) wurde zuletzt am (31\.12\.2023|01\.05\.2021) abgelesen und zählt nicht mehr mit\..*ausgebaut/)
    assert.equal(codes(s).includes('meter.unit-partial'), false)
  }
})

test('Abgelöst ist ein Zähler, neben dem der neue höchstens 14 Tage herlief, gleich wann das war (#1471)', () => {
  const run = (last: string, first: string, o: Parameters<typeof withBath>[1] = {}) => withBath(readAt('alt', '2020-01-01', last), { old: [{ meterId: 'zx', date: first, value: 0 }, { meterId: 'zx', date: '2025-12-31', value: 40 }], ...o })
  for (const [last, near, far] of [['2024-12-31', '2024-12-17', '2024-12-16'], ['2024-12-15', '2024-12-29', '2024-11-30'], ['2024-06-30', '2024-07-14', '2024-06-01'], ['2024-06-30', '2024-06-16', '2024-06-15']] as const) {
    for (const way of ways) {
      const s = run(last, near, { way })
      const spent = Math.trunc((share(s, 'A') ?? 0) / 1000)
      assert.equal(codes(s).includes('meter.unit-partial'), false, `${last} ${near}`)
      assert.ok(spent >= 60, `${last} ${near}: ${spent}`)
      // Es könnte auch ein zweites Bad sein, dann zahlte A 200,00 €: Der Hinweis sagt es.
      assert.match(textOf(s, 'meter.replaced-assumed'), /„alt“ \(x\), zuletzt abgelesen am .*durch „ohne Namen“ abgelöst.*nichts zu tun/)
      const gap = run(last, far, { way })
      assert.equal(share(gap, 'A'), 20000, `${last} ${far}`)
      assert.equal(codes(gap).includes('meter.replaced-assumed'), false)
    }
  }
  // Warmwasser für sich: Der Kaltwasserzähler löst keinen Warmwasserzähler ab.
  assert.equal(share(run('2024-12-31', '2024-12-31', { type: 'warmwasser' }), 'A'), 20000)
  // Auch einer mit nur einem Stand wird abgelöst.
  const once = withBath(readAt('alt', '2024-12-20'), { old: readAt('zx', '2024-12-31', '2025-12-31') })
  assert.deepEqual([codes(once).includes('meter.unit-partial'), codes(once).includes('meter.replaced-assumed')], [false, true])
  // Tausch am 30.06.; ein dritter hat von diesem Tag nur den Anfangsstand: Der gemessene schließt an, dem dritten fehlt der Jahresstand.
  const swap = withBath([...readAt('alt', '2020-01-01', '2025-06-30'), ...readAt('dritter', '2025-06-30')], { old: readAt('zx', '2025-06-30', '2025-12-31') })
  assert.match(textOf(swap, 'meter.unit-partial'), /Zähler „dritter“\)/)
  // Zwei enden, einer beginnt: Er löst den ab, neben dessen letzter Ablesung er beginnt, und der Hinweis nennt den anderen.
  const near = withBath([...readAt('b1', '2020-01-01', '2025-06-10'), ...readAt('b2', '2020-01-02', '2025-06-15')], { old: readAt('zx', '2025-06-15', '2025-12-31') })
  assert.match(textOf(near, 'meter.unit-partial'), /11\.06\.–31\.12\.2025 \(Zähler „b1“\)/)
  // Hört der neue vor dem alten auf, gilt der spätere Stand: 05.01.2024 liegt im Zeitraum davor, der Stand für 2025 fehlt.
  const crooked = withBath([...readAt('b1', '2020-01-01', '2024-01-05'), ...readAt('b2', '2023-12-25', '2023-12-31')])
  assert.deepEqual([share(crooked, 'A'), codes(crooked).includes('meter.former')], [20000, false])
  // Ein neuer löst nur einen ab.
  const two = withBath([...readAt('alt', '2020-01-01', '2024-12-31'), ...readAt('alt2', '2020-01-01', '2024-12-31')], { old: readAt('zx', '2024-12-31', '2025-12-31') })
  assert.equal(share(two, 'A'), 20000)
})

test('Der Hinweis „gilt als abgelöst“ steht nur, wo es Geld bewegt (#1471)', () => {
  const has = (s: ComputedSettlement): boolean => codes(s).includes('meter.replaced-assumed')
  const old = readAt('zx', '2024-12-31', '2025-12-31')
  const alt = readAt('alt', '2020-01-01', '2024-12-31')
  for (const way of [...ways, listed(water)]) assert.equal(has(withBath(alt, { old, way })), true)
  // Ohne Hauptzähler, in der Wohnung eines Mieters und bei einem Tausch im Zeitraum bleibt jeder Betrag gleich oder der Tausch ist eindeutig.
  assert.equal(has(withBath(alt, { old, main: false })), false)
  assert.equal(has(withBath(alt, { old, over: { participates: true } })), false)
  assert.equal(has(withBath(readAt('alt', '2020-01-01', '2025-03-01'), { old: readAt('zx', '2025-03-01', '2025-12-31') })), false)
  // Der alte ist schon einen ganzen Zeitraum weg.
  assert.equal(has(withBath(readAt('alt', '2020-01-01', '2023-12-20'), { old: readAt('zx', '2023-12-20', '2024-12-31', '2025-12-31') })), false)
  assert.equal(codes(withBath(readAt('alt', '2020-01-01', '2023-12-20'), { old: readAt('zx', '2023-12-20', '2024-12-31', '2025-12-31') })).includes('meter.former'), false)
  // Ein anderer Zähler hat ohnehin eine Lücke, oder eine zweite eigene Wohnung keinen: Der Hauptzähler gilt schon.
  assert.equal(has(withBath([...alt, ...readAt('bad', '2024-01-01', '2024-12-31')], { old })), false)
  for (const w of ways) {
    const run = (more: SnapshotUnit[], main: SnapshotReading[], way = w) => settle({ costItems: [way], units: [unit('a'), unit('x', self), ...more], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('alt', 'x'), meter('zx', 'x')],
      readings: [...main, ...used('za', 60), ...alt, ...used('zx', 40)] })
    assert.equal(has(run([unit('y', self)], used('hz', 300))), false)
    // Dem Hauptzähler fehlt ein Tag: Auch dann hinge Geld daran; fehlen ihm 20, belegte er nichts.
    assert.deepEqual([has(run([], span('hz', '2024-12-31', '2025-12-30', 300))), has(run([], span('hz', '2024-12-31', '2025-12-11', 300)))], [true, false])
    // Mit gewähltem Empfänger bekommt der den Rest so oder so.
    assert.equal(has(run([], used('hz', 300), { ...water, ...restOf('landlord') })), false)
  }
  // Fehlt der Stand erst im Zeitraum, fragt der Hinweis nicht nach einem Ausbau.
  assert.doesNotMatch(textOf(withBath([], { old: span('zx', '2024-12-31', '2025-06-30', 40) }), 'meter.unit-partial'), /ausgebaut/)
})

test('Tausch vor dem Zeitraum: Beginnt der neue erst nach der letzten Ablesung des alten, ist der Abstand gleich (#1471)', () => {
  // Alter Zähler zuletzt am 15.11.2024, neuer ab 10.12.2024 und 2025 ganz abgelesen (40): keine Lücke, A 60 von 100 = 600,00 €.
  const fresh = (start: string) => [{ meterId: 'zx', date: start, value: 0 }, { meterId: 'zx', date: '2024-12-31', value: 0 }, { meterId: 'zx', date: '2025-12-31', value: 40 }]
  for (const way of ways) for (const [last, start] of [['2024-11-15', '2024-12-10'], ['2024-02-01', '2024-12-30']] as const) {
    const s = withBath(readAt('alt', '2020-01-01', last), { way, old: fresh(start) })
    assert.deepEqual([share(s, 'A'), codes(s).includes('meter.unit-partial')], [60000, false], `${last} ${start}`)
  }
  // Lief der andere schon daneben, ist es das vergessene Bad: 200,00 €. Ebenso, wenn der neue erst im Zeitraum beginnt.
  assert.equal(share(withBath(readAt('alt', '2020-01-01', '2024-11-15'), { old: fresh('2024-10-30') }), 'A'), 20000)
  assert.equal(share(withBath(readAt('alt', '2020-01-01', '2024-11-15'), { old: span('zx', '2025-01-01', '2025-12-31', 40) }), 'A'), 20000)
  // Beginnt der neue erst im Zeitraum (28.02.), fehlen nur die Tage bis dahin. A ist bis 30.06. abgelesen: 200,00 €. Vom Rest, 666,67 €, tragen die
  // 59 Tage der eigenen Wohnung neben den 184 von A 59/243 = 161,87 €; mit den eigenen 40 m³ (133,33 €) sind 295,20 € privat.
  const late = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('alt', 'x'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...span('za', '2024-12-31', '2025-06-30', 60), ...readAt('alt', '2020-01-01', '2024-11-15'), ...span('zx', '2025-02-28', '2025-12-31', 40)] })
  assert.deepEqual([share(late, 'A'), late.selfUsedShareCents], [20000, 29520])
  // Am selben Tag begonnen und nach wenigen Tagen ohne Stand: nicht von einem vergessenen Endstand zu unterscheiden, also eine Lücke mit Hinweis.
  const early = withBath(span('bad', '2024-12-31', '2025-01-08', 1))
  assert.equal(share(early, 'A'), 20000)
  assert.match(textOf(early, 'meter.unit-partial'), /09\.01\.–31\.12\.2025 \(Zähler „bad“\)/)
  // Ein seit Jahren nicht abgelesener bleibt ein früherer Zähler, auch wenn im Zeitraum einer dazukommt: Der Hinweis nennt ihn.
  assert.equal(codes(withBath([...readAt('uralt', '2020-01-01', '2022-12-31'), ...span('neu', '2025-02-28', '2025-12-31', 5)])).includes('meter.former'), true)
  // Ein neuer löst nur einen ab: Dem zweiten alten fehlt der Stand das ganze Jahr, 133,33 € + 666,67 € × 365/549 = 576,56 €.
  const both = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('alt', 'x'), meter('alt2', 'x'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...span('za', '2024-12-31', '2025-06-30', 60), ...readAt('alt', '2020-01-01', '2024-11-15'), ...readAt('alt2', '2020-01-01', '2024-10-15'), ...span('zx', '2025-02-28', '2025-12-31', 40)] })
  assert.equal(both.selfUsedShareCents, 57656)
  // Dem neuen fehlt der Jahresstand: Nur seine Tage fehlen, nicht das ganze Jahr.
  const open = withBath(readAt('alt', '2020-01-01', '2024-11-15'), { old: span('zx', '2024-12-10', '2025-06-30', 40) })
  assert.equal(share(open, 'A'), 20000)
  assert.match(textOf(open, 'meter.unit-partial'), /01\.07\.–31\.12\.2025/)
  // Auch beim Hauptzähler.
  const main = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), meter('zx', 'x')],
    readings: [...readAt('hz', '2020-01-01', '2024-11-15'), ...span('hn', '2024-12-31', '2025-12-31', 300), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
  assert.deepEqual([share(main, 'A'), codes(main).includes('meter.main-partial')], [20000, false])
})

test('Ob ein weiterer Zähler schon Messstelle ist, richtet sich nach dem Ende des Zeitraums, nicht nach dem des Mietverhältnisses (#1471)', () => {
  // x außerhalb, bewohnt bis 30.06.; der zweite Zähler beginnt am 01.09.: Für die bewohnte Zeit fehlt sein Messwert, A 60 von 300 = 200,00 €.
  const run = (start: string, last: string) => settle({ units: [unit('a'), unit('x', { participates: false })], tenancies: [tenancy('A', 'a'), { ...tenancy('X', 'x'), end: '2025-06-30' }],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), meter('zy', 'x')], readings: [...used('hz', 300), ...used('za', 60), ...used('zx', 40), ...span('zy', start, last, 5)] })
  assert.equal(share(run('2025-09-01', '2026-01-31'), 'A'), 20000)
  assert.equal(share(run('2025-12-31', '2026-01-31'), 'A'), 60000)
})

test('Der Warmwasserzähler der Wohnung löst den eines ihrer Zimmer nicht ab (#1471, #1474)', () => {
  // Der im eigenen Zimmer z2 ist zuletzt am 31.12.2024 abgelesen, der der Wohnung beginnt an diesem Tag: zwei Messstellen, A 60 von 300.
  const s = settle({ units: [unit('a'), ...flatWith({}, self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zw', 'w'), hot('wz', 'z2'), hot('ww', 'w')],
    readings: [...used('hz', 300), ...used('za', 60), ...used('zw', 20), ...span('wz', '2020-01-01', '2024-12-31', 9), ...used('ww', 20)] })
  assert.equal(share(s, 'A'), 20000)
})

test('Teilnehmerliste mit einer Einheit außerhalb, der ein Messwert fehlt: Der Hauptzähler gilt (#1483)', () => {
  // Hauptzähler 300, a 60, x außerhalb 40 bis 30.06.; beide stehen in der Liste: A 60 von 300 = 200,00 €, nicht 600,00 €.
  for (const meters of [[meter('zx', 'x')], []]) {
    const s = settle({ units: [unit('a'), unit('x', { participates: false })], tenancies: [tenancy('A', 'a'), tenancy('X', 'x')], costItems: [listed(water)], meters: [meter('hz', null), meter('za', 'a'), ...meters],
      readings: [...used('hz', 300), ...used('za', 60), ...(meters.length > 0 ? span('zx', '2024-12-31', '2025-06-30', 40) : [])] })
    assert.equal(share(s, 'A'), 20000)
    assert.doesNotMatch(s.notices.map((n) => n.text).join(' '), /nicht beteiligt und/)
  }
})

test('Hauptzähler mit fehlenden Tagen: gleichmäßiger Verbrauch wird genau getroffen, am Rand nichts überzeichnet (#1483)', () => {
  // A 60, eigen 240, Hauptzähler 300 im Jahr, jeden Tag gleich viel: immer 200,00 €, wo die Hochrechnung gilt.
  const dayOf = (date: string): number => (Date.parse(date) - Date.parse('2024-12-31')) / 86400000
  const even = (meterId: string, perYear: number, ...dates: string[]): SnapshotReading[] => dates.map((date) => ({ meterId, date, value: (perYear * dayOf(date)) / 365 }))
  const run = (main: SnapshotReading[], own: SnapshotReading[], w = water) => settle({ costItems: [w], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...main, ...used('za', 60), ...own] })
  for (const w of ways) for (const [from, to] of [['2024-12-31', '2025-12-30'], ['2025-01-07', '2025-12-24'], ['2025-01-14', '2025-12-31'], ['2024-12-31', '2025-12-17']] as const) {
    assert.equal(share(run(even('hz', 300, from, to), even('zx', 240, '2024-12-31', '2025-06-30'), w), 'A'), 20000, `${from} ${to}`)
  }
  // Hauptzähler bis 24.12. 300 m³, eigen bis 01.12. nur 40: Der Unterschied von 201 m³ stammt nicht aus den 23 gemessenen Tagen der Lücke.
  // Der Hauptzähler zeigte in 7 Tagen 5,866 m³ mehr: 60 von 305,866 = 196,16 €, nicht 165,58 €.
  assert.equal(share(run(span('hz', '2024-12-31', '2025-12-24', 300), span('zx', '2024-12-31', '2025-12-01', 40)), 'A'), 19616)
})

test('Hauptzähler getauscht, künftig oder längst ausgebaut: Zwei Zähler decken den Zeitraum gemeinsam ab (#1471, #1483)', () => {
  const own = span('zx', '2024-12-31', '2025-06-30', 40)
  for (const mains of [[...span('hz', '2024-12-31', '2025-04-10', 100), ...span('hn', '2025-04-10', '2025-12-31', 200)], [...used('hz', 300), { meterId: 'hn', date: '2026-01-05', value: 0 }], [...used('hz', 300), ...span('hn', '2022-12-31', '2023-12-31', 9)]]) for (const w of ways) {
    const s = settle({ costItems: [w], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), meter('zx', 'x')], readings: [...mains, ...used('za', 60), ...own] })
    // Der ausgebaute endete ein Jahr, bevor der neue begann: Er könnte vergessen sein (#1496).
    const late = mains.some((r) => r.date === '2023-12-31') ? ['meter.replaced-late'] : []
    assert.deepEqual([share(s, 'A'), codes(s)], [20000, [...late, 'meter.unit-partial']])
  }
  // Nur ein längst ausgebauter: Er misst keinen Tag, verteilt wird nach den Wohnungszählern.
  const gone = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hn', null), meter('za', 'a'), meter('zx', 'x')], readings: [...span('hn', '2022-12-31', '2023-12-31', 9), ...used('za', 60), ...own] })
  assert.equal(share(gone, 'A'), 60000)
  assert.match(textOf(gone, 'meter.main-partial'), /nur 0 von 365 Tagen/)
  // Dem neuen fehlen Tage: Der Hinweis nennt ihn und die Tage beider.
  const s = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), meter('zx', 'x')],
    readings: [...span('hz', '2024-12-31', '2025-04-10', 100), ...span('hn', '2025-04-10', '2025-11-30', 200), ...used('za', 60), ...own] })
  assert.match(textOf(s, 'meter.main-partial'), /334 von 365 Tagen/)
  assert.deepEqual(s.notices.find((n) => n.code === 'meter.main-partial')?.subject, { kind: 'meter', id: 'hn' })
})

test('Zählertausch mit Tagen, an denen beide liefen, auch im Zeitraum: abgelöst (#1471)', () => {
  const run = (last: string, first: string) => withBath(readAt('alt', '2023-12-31', last), { old: [{ meterId: 'zx', date: first, value: 0 }, { meterId: 'zx', date: '2025-12-31', value: 40 }] })
  for (const [last, near, far] of [['2025-01-10', '2024-12-27', '2024-12-26'], ['2025-06-10', '2025-05-27', '2025-05-26']] as const) {
    assert.deepEqual([codes(run(last, near)).includes('meter.unit-partial'), codes(run(last, near)).includes('meter.replaced-assumed')], [false, true])
    assert.equal(codes(run(last, far)).includes('meter.unit-partial'), true)
  }
})

test('Ein zweiter Zähler kam im Jahr dazu: Der Hinweis sagt, was dann gilt, und danach fehlt nichts mehr (#1471)', () => {
  const later: SnapshotReading[] = [{ meterId: 'bad', date: '2025-06-15', value: 7 }, { meterId: 'bad', date: '2025-12-31', value: 7 }]
  for (const way of ways) {
    const s = withBath(later, { way })
    assert.equal(share(s, 'A'), 20000)
    assert.match(textOf(s, 'meter.unit-partial'), /Ist „bad“ erst seit dem 15\.06\.2025 eingebaut und wurde dort vorher nichts verbraucht, tragen Sie seinen ersten Stand auch zum 31\.12\.2024 ein/)
    const done = withBath([{ meterId: 'bad', date: '2024-12-31', value: 7 }, ...later], { way })
    assert.deepEqual([share(done, 'A'), codes(done).includes('meter.unit-partial')], [60000, false])
  }
  // Der einzige Zähler einer Wohnung: Davor lief kein anderer, es fehlen Ablesungen.
  assert.doesNotMatch(textOf(withBath([], { old: span('zx', '2025-06-15', '2025-12-31', 40) }), 'meter.unit-partial'), /eingebaut/)
})

test('Gewählter Empfänger des Rests, dem Hauptzähler fehlt ein Tag: Der Rest gilt trotzdem (#1483)', () => {
  const run = (key: string, own: SnapshotReading[], unitIds: string[] | null = null) => settle({ costItems: [{ ...water, ...restOf(key, { unitIds }) }], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...span('hz', '2024-12-31', '2025-12-30', 300), ...used('za', 60), ...own] })
  const gap = span('zx', '2024-12-31', '2025-06-30', 40)
  // Wie ohne Angabe 60 von 300,824 = 199,45 €; nach Fläche nur auf A dazu den Rest: 260,824 von 300,824 = 867,03 €.
  assert.deepEqual([share(run('selfUse', gap), 'A'), share(run('landlord', gap), 'A'), share(run('area', gap, ['a']), 'A')], [19945, 19945, 86703])
  // Ohne Lücke gehört der Rest zu jedem Tag: dieselben Beträge. Im Verhältnis der Zähler bleibt es bei 60 von 100.
  assert.equal(share(run('landlord', used('zx', 40)), 'A'), 19945)
  assert.deepEqual([share(run('meter', gap), 'A'), share(run('meter', used('zx', 40)), 'A')], [60000, 60000])
  assert.match(textOf(run('landlord', gap), 'meter.main-partial'), /hochgerechnet/)
})

test('Lücke der eigenen Wohnung: Nebenbedingungen mit Geldwirkung (#1471, #1483)', () => {
  const gap = span('zx', '2024-12-31', '2025-06-30', 40)
  const run = (o: { b?: SnapshotUnit, meters?: ReturnType<typeof meter>[], readings?: SnapshotReading[], main?: SnapshotReading[], own?: SnapshotReading[], w?: SnapshotCostItem }) => settle({ costItems: [o.w ?? water], units: [unit('a'), unit('x', self), ...(o.b ? [o.b] : [])],
    tenancies: [tenancy('A', 'a'), ...(o.b ? [tenancy('B', o.b.id)] : [])], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), ...(o.meters ?? [])].map((m) => ({ unit: 'm³', ...m })), readings: [...(o.main ?? used('hz', 300)), ...used('za', 60), ...(o.own ?? gap), ...(o.readings ?? [])] })
  // Ein Warmwasserzähler, der erst nach dem Zeitraum beginnt, fehlt nicht: 60 von 100.
  assert.equal(share(run({ own: used('zx', 40), meters: [hot('wx', 'x')], readings: span('wx', '2026-01-05', '2026-06-30', 5) }), 'A'), 60000)
  // Die nicht beteiligte Wohnung b ohne Kaltwasseranschluss braucht keinen Zähler: 60 von 300.
  const ours = listed(water)
  assert.equal(share(run({ w: ours, b: unit('b', { noConnection: ['kaltwasser'] }) }), 'A'), 20000)
  // Ihr Zähler zählt in einer unbekannten Einheit oder in kWh: Der Hauptzähler lässt sich damit nicht vergleichen, also 60 von 100.
  for (const other of ['Stück', 'kWh']) assert.equal(share(run({ w: ours, b: unit('b'), meters: [{ ...meter('zb', 'b'), unit: other }], readings: used('zb', 50) }), 'A'), 60000, other)
  // Dem Hauptzähler fehlen 11 Tage, x einer ab 01.12.: Eine Wohnung ohne Anschluss hat keinen Verbrauch, dessen Tage zählten. Von 30 Tagen
  // ohne Messwert sah der Hauptzähler 19, weniger als drei Viertel.
  assert.equal(share(run({ w: { ...water, ...restOf('standard') }, b: unit('b', { noConnection: ['kaltwasser'] }), main: span('hz', '2024-12-31', '2025-12-20', 300), own: span('zx', '2024-12-31', '2025-12-01', 40) }), 'A'), 60000)
  // Ebenso b mit einem lückenlosen Zähler, der nicht hinter dem Hauptzähler hängt: Der Rest lässt sich nicht belegen, und weil b hinter dem
  // Bezug keinen Zähler hat, wird nicht verteilt.
  const apart = run({ w: { ...water, ...restOf('landlord', { behindMeterIds: ['za', 'zx'] }) }, b: unit('b'), meters: [meter('zb', 'b')], readings: used('zb', 5), main: span('hz', '2024-12-31', '2025-12-20', 300), own: span('zx', '2024-12-31', '2025-12-01', 40) })
  assert.deepEqual([share(apart, 'A'), codes(apart)], [0, ['meter.rest-unavailable']])
  // Die Zähler der Beteiligten in MWh, der Hauptzähler in kWh: Mit Teilnehmerliste lässt sich das nicht vergleichen, es bleibt bei 60 von 100.
  const power = (id: string, unitId: string | null, of: string): SnapshotMeter => ({ id, unitId, type: 'strom', unit: of })
  const mixed = settle({ costItems: [{ ...ours, meterType: 'strom' }], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [power('hz', null, 'kWh'), power('za', 'a', 'MWh'), power('zx', 'x', 'MWh')],
    readings: [...used('hz', 300000), ...used('za', 60), ...gap] })
  assert.equal(share(mixed, 'A'), 60000)
})

test('Zwischenzähler und Tage, die dem Hauptzähler fehlen: gleichmäßiger Verbrauch bleibt genau (#1483)', () => {
  // A 60, Allgemeinzähler 100, eigen 140, zusammen 300 im Jahr, jeden Tag gleich viel. Dem Hauptzähler fehlen vorn und hinten je 7 Tage.
  const per = (meterId: string, year: number, from: number, to: number): SnapshotReading[] => [from, to].map((d) => ({ meterId, date: new Date(Date.UTC(2024, 11, 31 + d)).toISOString().slice(0, 10), value: (year * d) / 365 }))
  const s = settle({ costItems: [{ ...water, meterRest: { ...STANDARD, subMeters: [{ meterId: 'gz', target: 'landlord' }] } }], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [meter('hz', null), { ...meter('gz', null), scope: 'common' }, meter('za', 'a'), meter('zx', 'x')], readings: [...per('hz', 300, 7, 358), ...per('gz', 100, 0, 365), ...per('za', 60, 0, 365), ...per('zx', 140, 0, 181)] })
  assert.equal(share(s, 'A'), 20000)
})

test('Der Hinweis zur Lücke ohne Hauptzähler steht nur, wo ihre Größe unbekannt ist (#1483, #1510)', () => {
  // Beim Mieter A fehlt das halbe Jahr, es gibt keinen Hauptzähler: Den fehlenden Verbrauch trägt hier der Vermieter in seiner Wohnung mit.
  const tenants = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('za', 'a'), meter('zx', 'x')], readings: [...span('za', '2024-12-31', '2025-06-30', 60), ...used('zx', 40)] })
  assert.equal(codes(tenants).includes('meter.unit-partial'), true)
  // Der Hauptzähler zeigt genau die Summe: Es fehlt nichts.
  const exact = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', 100), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
  assert.deepEqual([share(exact, 'A'), codes(exact)], [60000, []])
})

test('Ein zweiter Hauptzähler ohne jede Ablesung ändert nichts, und ein Hinweis nennt ihn (#1471)', () => {
  for (const way of ways) {
    const s = settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), { ...meter('hn', null), name: 'neu' }, meter('za', 'a'), meter('zx', 'x')],
      readings: [...used('hz', 300), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
    assert.equal(share(s, 'A'), 20000)
    assert.match(textOf(s, 'meter.unit-not-read'), /„neu“ \(Hauptzähler\) hat noch keine Ablesung/)
  }
  // Ist keiner abgelesen, sagt das schon der Hinweis zum Hauptzähler.
  const none = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('za', 60), ...used('zx', 40)] })
  assert.equal(codes(none).includes('meter.unit-not-read'), false)
})

test('Als ausgetauscht nennt der Hinweis nur den Zähler der eigenen Wohnung, nicht den eines Mieters daneben (#1471)', () => {
  const s = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), { ...meter('altA', 'a'), name: 'altA' }, meter('za', 'a'), { ...meter('altX', 'x'), name: 'altX' }, meter('zx', 'x')],
    readings: [...used('hz', 300), ...readAt('altA', '2020-01-01', '2024-12-31'), ...used('za', 60), ...readAt('altX', '2020-01-01', '2024-12-31'), ...used('zx', 40)] })
  assert.deepEqual([share(s, 'A'), s.notices.filter((n) => n.code === 'meter.replaced-assumed').map((n) => n.subject)], [60000, [{ kind: 'meter', id: 'altX' }]])
})

test('Wer bis zum Ende des Zeitraums abgelesen ist, gilt darin nicht als abgelöst; Ablesungen danach ändern nichts (#1471)', () => {
  // Küche ganz abgelesen (40), im Bad kommt am 17. bis 30.12. ein Zähler dazu: Davor fehlt sein Messwert, A 60 von 300 = 200,00 €.
  const later = [{ meterId: 'zx', date: '2026-12-31', value: 80 }, { meterId: 'bad', date: '2026-12-31', value: 90 }]
  for (const way of ways) for (const day of ['01', '16', '17', '28', '30']) for (const more of [[], later]) {
    const s = withBath([...span('bad', `2025-12-${day}`, '2025-12-31', 1), ...more], { way })
    assert.deepEqual([share(s, 'A'), codes(s).includes('meter.unit-partial')], [20000, true], `${day}.12., ${more.length}`)
  }
  // Ein zweiter Hauptzähler neben dem vollen nimmt ihm keinen Tag, auch wenn beide danach weiter abgelesen sind. Beide zählen zusammen (#1545): 60 von
  // 301 m³. Beide zeigen an diesen Tagen Verbrauch, also fragt die Abrechnung nach.
  const main = (more: SnapshotReading[]) => settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), meter('zx', 'x')],
    readings: [...used('hz', 300), ...span('hn', '2025-12-28', '2025-12-31', 1), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40), ...more] })
  const both = [{ meterId: 'hz', date: '2026-12-31', value: 600 }, { meterId: 'hn', date: '2026-12-31', value: 90 }]
  assert.deepEqual([main([]), main(both)].map((s) => [share(s, 'A'), codes(s).includes('meter.replaced-assumed')]), [[19934, true], [19934, true]])
})

test('Hängt der Betrag nur am Beginn des neuen Zählers, steht der Hinweis „gilt als abgelöst“ auch da (#1471)', () => {
  // Eigen bis 10.12., danach leer: Der alte misst die ganze eigene Zeit, der neue erst ab 05.12. Als zweites Bad fehlte ihm die Zeit davor.
  const s = settle({ units: [unit('a'), unit('x', { ...self, usageChanges: [{ from: '2025-12-11', usage: 'vermietet' }] })], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), meter('zy', 'x')],
    readings: [...used('hz', 300), ...used('za', 60), ...span('zx', '2020-01-01', '2025-12-10', 40), ...span('zy', '2025-12-05', '2025-12-31', 1)] })
  assert.deepEqual(['meter.unit-partial', 'meter.replaced-assumed'].map((c) => codes(s).includes(c)), [false, true])
})

test('Rest im Verhältnis der Zähler: Überschneiden sich Mietverhältnisse in einem Zimmer, das zeitweise außerhalb liegt, zahlt der Nachbar dasselbe (#1495)', () => {
  // Hauptzähler 200, A 50, Wohnung 100, davon z1 (20 von 25 m²) 80. z1 liegt ab 01.03. außerhalb: 80 × 306/365 = 67,07 nehmen vom Rest (50) nichts
  // auf. A: 50 + 50 × 50/82,93 = 80,15 von 200 = 400,73 €, gleich wie viele Mietverhältnisse dort eingetragen sind.
  const twice = [tenancy('t1', 'z1'), tenancy('t2', 'z1')]
  for (const roomTenancies of [[tenancy('t1', 'z1')], twice, [{ ...tenancy('t1', 'z1'), end: '2025-02-15' }, { ...tenancy('t2', 'z1'), start: '2025-02-01' }]]) {
    const s = settle({ costItems: [{ ...water, ...restOf('meter') }], units: [unit('a'), ...flatWith({ usageChanges: [{ from: '2025-03-01', usage: 'ausgenommen' }] }, { areaM2: 5 })],
      tenancies: [tenancy('A', 'a'), tenancy('B', 'z2'), ...roomTenancies], meters: [meter('hz', null), meter('za', 'a'), meter('zw', 'w')], readings: [...used('hz', 200), ...used('za', 50), ...used('zw', 100)] })
    assert.equal(share(s, 'A'), 40073)
  }
})

test('Zwei Jahre vorher ausgebaut ist ausgebaut, auch im Schaltjahr (#1471)', () => {
  // Bad der eigenen Wohnung am 31.12. des vorletzten Jahres zuletzt abgelesen, Küche durchgehend 40: 60 von 100 = 600,00 €.
  for (const y of [2023, 2024, 2025, 2026, 2027, 2028]) {
    const full = (id: string, amount: number) => span(id, `${y - 1}-12-31`, `${y}-12-31`, amount)
    const run = (last: string) => computeSettlement(snapshotOf({ units: [unit('a'), unit('x', self)], tenancies: [{ ...tenancy('A', 'a'), start: '2020-01-01' }], costItems: [{ ...water, period: calendarPeriod(y) }], payments: [], closedSettlements: [],
      meters: [meter('hz', null), meter('za', 'a'), meter('kueche', 'x'), meter('bad', 'x')],
      readings: [...full('hz', 300), ...full('za', 60), { meterId: 'kueche', date: `${y - 5}-12-31`, value: 0 }, { meterId: 'kueche', date: `${y - 1}-12-31`, value: 100 }, { meterId: 'kueche', date: `${y}-12-31`, value: 140 }, ...span('bad', `${y - 5}-12-31`, last, 20)] }, y))
    assert.deepEqual([share(run(`${y - 2}-12-31`), 'A'), share(run(`${y - 1}-06-30`), 'A')], [60000, 20000], String(y))
  }
})

test('Früherer oder abgelöster Hauptzähler, an dem der Rest hängt: Die Abrechnung nennt ihn (#1471)', () => {
  // Zwei Hauptzähler je 150, die eigene Wohnung ohne Zähler: 60 von 150 = 400,00 €; mit beiden Ständen wären es 200,00 €.
  const run = (old: SnapshotReading[], next: SnapshotReading[], way: typeof water, x: Partial<SnapshotUnit> = self, own: SnapshotReading[] = []) => settle({ costItems: [way], units: [unit('a'), unit('x', x)], tenancies: [tenancy('A', 'a')],
    meters: [{ ...meter('hz', null), name: 'hz' }, { ...meter('hn', null), name: 'hn' }, meter('za', 'a'), ...(own.length ? [meter('zx', 'x')] : [])], readings: [...old, ...next, ...used('za', 60), ...own] })
  const long = [{ meterId: 'hn', date: '2020-12-31', value: 0 }, { meterId: 'hn', date: '2024-12-31', value: 2 }, { meterId: 'hn', date: '2025-12-31', value: 152 }]
  for (const way of ways) {
    const former = run(span('hz', '2020-12-31', '2023-12-31', 150), long, way)
    assert.equal(share(former, 'A'), 40000)
    assert.match(textOf(former, 'meter.former'), /„hz“ \(Hauptzähler\) wurde zuletzt am 31\.12\.2023 abgelesen/)
    const swapped = run(span('hz', '2020-12-31', '2024-12-31', 150), span('hn', '2024-12-20', '2025-12-31', 150), way)
    assert.match(textOf(swapped, 'meter.replaced-assumed'), /„hz“ \(Hauptzähler\), zuletzt abgelesen am 31\.12\.2024.*„hn“ abgelöst.*zum 31\.12\.2025 nach.*zu hohen Anteil/)
    // Haben alle Wohnungen ihre Stände, hängt am Hauptzähler nichts, und beide sind still.
    const measured = [run(span('hz', '2020-12-31', '2023-12-31', 150), long, way, self, used('zx', 40)), run(span('hz', '2020-12-31', '2024-12-31', 150), span('hn', '2024-12-20', '2025-12-31', 150), way, self, used('zx', 40))]
    for (const s of measured) assert.deepEqual(codes(s).filter((c) => c === 'meter.former' || c === 'meter.replaced-assumed'), [])
    // Mit einer Lücke im eigenen Zähler schon.
    assert.ok(codes(run(span('hz', '2020-12-31', '2023-12-31', 150), long, way, self, span('zx', '2024-12-31', '2025-06-30', 40))).includes('meter.former'))
  }
})

test('Neuer Zähler lange nach dem letzten Stand des alten: Die Abrechnung fragt, ob der alte vergessen ist (#1496)', () => {
  // Eigene Wohnung: Küche zuletzt am 31.12.2022, Bad ab 01.06.2024 mit 20 im Zeitraum. A 60 von 80 = 750,00 €.
  const run = (way: SnapshotCostItem, main: boolean, bath = '2024-06-01', kitchenLast = '2022-12-31', alone = false) => settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [...(main ? [meter('hz', null)] : []), ...(alone ? [] : [meter('za', 'a')]), { ...meter('kueche', 'x'), name: 'Küche' }, { ...meter('bad', 'x'), name: 'Bad' }],
    readings: [...(main ? used('hz', 80) : []), ...(alone ? [] : used('za', 60)), ...span('kueche', '2020-12-31', kitchenLast, 100), { meterId: 'bad', date: bath, value: 0 }, { meterId: 'bad', date: '2024-12-31', value: 10 }, { meterId: 'bad', date: '2025-12-31', value: 30 }] })
  for (const [way, main] of [[water, false], [water, true], [{ ...water, meterRest: STANDARD }, true]] as const) {
    const s = run(way, main)
    assert.equal(share(s, 'A'), 75000)
    assert.match(textOf(s, 'meter.replaced-late'), /„Küche“.*zuletzt abgelesen am 31\.12\.2022, gilt als durch „Bad“ abgelöst.*Hängt er noch, fehlt sein Verbrauch in der Verteilung\. .*Ist er ausgebaut, tragen Sie seinen Endstand zum Tag des Einbaus \(01\.06\.2024\) ein; dann ist die Frage erledigt\. Misst er noch, tragen Sie seinen Stand zum 31\.12\.2025 nach\./)
    // Tausch binnen 14 Tagen: nichts, ebenso mit dem Endstand am Tag des Einbaus, den der Hinweis nennt. Vor dem ganzen vorigen Zeitraum: ein ruhiger Hinweis.
    const asked = (x: ComputedSettlement) => codes(x).filter((c) => c.startsWith('meter.replaced'))
    assert.deepEqual([run(way, main, '2023-01-10'), run(way, main, '2024-06-01', '2024-06-01'), run(way, main, '2023-06-01')].map(asked), [[], [], ['meter.replaced-assumed']])
  }
  // Misst nur eine Wohnung und kein Hauptzähler, hängt am alten kein Anteil. Mit Hauptzähler schon.
  for (const way of ways) assert.deepEqual([run(way, false, '2024-06-01', '2022-12-31', true), run(way, true, '2024-06-01', '2022-12-31', true)].map((s) => codes(s).includes('meter.replaced-late')), [false, true])
  // Steht schon da, dass er als abgelöst gilt, kommt die zweite Frage nicht dazu: eigene Küche bis 15.11.2024, Bad ab 10.12.2024, Hauptzähler 300.
  for (const way of ways) {
    const s = settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('kueche', 'x'), meter('bad', 'x')],
      readings: [...used('hz', 300), ...used('za', 60), ...span('kueche', '2020-12-31', '2024-11-15', 100), ...span('bad', '2024-12-10', '2025-12-31', 20)] })
    assert.deepEqual(codes(s).filter((c) => c.startsWith('meter.replaced')), ['meter.replaced-assumed'])
  }
  // Zwei Hauptzähler: gefragt wird, wo der Rest am Hauptzähler hängt.
  for (const way of ways) {
    const mains = (ownMeter: boolean) => settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), ...(ownMeter ? [meter('zx', 'x')] : [])],
      readings: [...span('hz', '2020-12-31', '2022-12-31', 150), ...span('hn', '2024-06-01', '2024-12-31', 50), { meterId: 'hn', date: '2025-12-31', value: 200 }, ...used('za', 60), ...(ownMeter ? used('zx', 90) : [])] })
    assert.deepEqual([mains(false), mains(true)].map((s) => codes(s).includes('meter.replaced-late')), [true, false])
  }
})

test('Abgelöster Hauptzähler mit Stand am Ende des Zeitraums: Gefragt wird nur nach den gemeinsamen Tagen, nicht nach einem Stand (#1471, #1545)', () => {
  // hz ab 10.01. bis zum 31.12.2025 abgelesen, hn beginnt am 20.12.: Dem alten fehlen Tage am Anfang, aber kein Stand am Ende.
  const s = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a')],
    readings: [...span('hz', '2025-01-10', '2025-12-31', 150), ...span('hn', '2025-12-20', '2026-12-31', 100), ...used('za', 60)] })
  assert.match(textOf(s, 'meter.replaced-assumed'), /zeigen an denselben Tagen Verbrauch\. Mietfuchs zählt beide zusammen\./)
  assert.doesNotMatch(textOf(s, 'meter.replaced-assumed'), /zum 31\.12\.2025/)
  // Der alte endete zwei Jahre vorher, dem neuen fehlt das zweite Halbjahr: Der Tausch ist geklärt, gefragt wird nach dem neuen.
  const late = settle({ units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a')],
    readings: [...span('hz', '2020-12-31', '2023-12-31', 150), ...span('hn', '2024-01-05', '2025-06-30', 100), ...used('za', 60)] })
  assert.ok(!codes(late).includes('meter.replaced-assumed'), codes(late).join())
})

test('Lücke im eigenen Zähler ohne Gewicht: Ein früherer Hauptzähler wird trotzdem genannt, mit ihm hätte sie Gewicht (#1471)', () => {
  // hn zeigt 100 = A 60 und eigen 40, der eigene ist nur bis Juni abgelesen: Rest 0, A 600,00 €. Hinge hz (früher 150) noch, trüge der Vermieter den Rest.
  for (const way of ways) {
    const s = settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('hn', null), meter('za', 'a'), meter('zx', 'x')],
      readings: [...span('hz', '2020-12-31', '2023-12-31', 150), { meterId: 'hn', date: '2020-12-31', value: 0 }, { meterId: 'hn', date: '2024-12-31', value: 2 }, { meterId: 'hn', date: '2025-12-31', value: 102 }, ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', 40)] })
    assert.deepEqual([share(s, 'A'), codes(s).includes('meter.former')], [60000, true])
  }
})

test('Tausch mit Abstand: Grenzen von `lateSwaps` (#1496)', () => {
  const at = (id: string, ...dates: string[]) => readAt(id, ...dates)
  const swaps = (last: string, first: string) => lateSwaps([at('alt', '2020-12-31', last), at('neu', first, '2025-12-31')], { from: '2025-01-01', to: '2025-12-31' }, { from: '2024-01-01' }, null).map((x) => x.recent)
  // Beginnt der neue am ersten Tag des vorigen Zeitraums, fehlt ihm dieser Tag noch; am Tag davor misst er ihn ganz.
  assert.deepEqual([swaps('2022-12-31', '2024-01-01'), swaps('2022-12-31', '2023-12-31')], [[true], [false]])
  // Endet der alte im Zeitraum, ist die Zeit dazwischen eine Lücke und keine Frage.
  assert.deepEqual([swaps('2024-12-31', '2025-03-01'), swaps('2025-01-01', '2025-03-01')], [[true], []])
})

test('Lücke im Zähler eines Mieters ohne Hauptzähler: Die Abrechnung nennt Wohnung, Zeit und Weg (#1510)', () => {
  const two = (b: SnapshotReading[], o: { meters?: SnapshotMeter[], a?: SnapshotReading[], units?: SnapshotUnit[], stays?: SnapshotTenancy[] } = {}) => settle({ costItems: [{ ...water, amountCents: 60000 }], units: o.units ?? [unit('a'), unit('b')], tenancies: o.stays ?? [tenancy('A', 'a'), tenancy('B', 'b')],
    meters: [meter('za', 'a'), { ...meter('zb', 'b'), name: 'zb' }, ...(o.meters ?? [])], readings: [...(o.a ?? used('za', 100)), ...b] })
  const said = (s: ComputedSettlement) => codes(s).includes('meter.unit-partial')
  // Beide verbrauchen 100, B ist nur bis 30.06. abgelesen (50): 400,00 und 200,00 statt je 300,00 €.
  const half = two(span('zb', '2024-12-31', '2025-06-30', 50))
  assert.deepEqual([share(half, 'A'), share(half, 'B')], [40000, 20000])
  assert.match(textOf(half, 'meter.unit-partial'), /der Zähler von b \(181 von 365 Tagen\).*die übrigen tragen den fehlenden Verbrauch also mit.*ein Messwert fehlt bei b für 01\.07\.–31\.12\.2025 \(Zähler „zb“\).*tragen Sie einen geschätzten ein/)
  // Zählertausch mit 20 Tagen Abstand: 90 von 190.
  const swap = two([...span('zb', '2024-12-31', '2025-06-30', 50), ...span('zn', '2025-07-20', '2025-12-31', 40)], { meters: [{ ...meter('zn', 'b'), name: 'zn' }] })
  assert.equal(share(swap, 'A'), 31579)
  assert.match(textOf(swap, 'meter.unit-partial'), /für 01\.07\.–20\.07\.2025 \(einer der Zähler „zb“ und „zn“\)/)
  // Boiler: Das Warmwasser hinter dem Kaltwasserzähler füllt die Lücke nur zum Teil, 100 von 165,12.
  const boiler = two([...span('zb', '2024-12-31', '2025-06-30', 50), ...used('wb', 30)], { meters: [hot('wb', 'b')], units: [unit('a'), unit('b', { noConnection: ['warmwasser'] })] })
  assert.deepEqual([share(boiler, 'A'), said(boiler)], [36336, true])
  // Kein Hinweis: wenige Tage am Rand, Einzug, Auszug, Leerstand, dieselbe Lücke bei allen, und wo der Nachbar nichts verbraucht hat.
  const moved = (over: Partial<SnapshotTenancy>) => [tenancy('A', 'a'), { ...tenancy('B', 'b'), ...over }]
  const quiet = {
    rand: two(span('zb', '2025-01-07', '2025-12-24', 90)),
    tausch: two([...span('zb', '2024-12-31', '2025-06-30', 50), ...span('zn', '2025-07-14', '2025-12-31', 40)], { meters: [meter('zn', 'b')] }),
    einzug: two(span('zb', '2025-07-01', '2025-12-31', 50), { stays: moved({ start: '2025-07-01' }) }),
    auszug: two(span('zb', '2024-12-31', '2025-06-30', 50), { stays: moved({ end: '2025-06-30' }) }),
    leer: two(span('zb', '2024-12-31', '2025-06-30', 50), { stays: [tenancy('A', 'a')] }),
    alle: two(span('zb', '2024-12-31', '2025-06-30', 50), { a: span('za', '2024-12-31', '2025-07-05', 50) }),
    ohneVerbrauch: two(span('zb', '2024-12-31', '2025-06-30', 50), { a: used('za', 0), stays: [tenancy('B', 'b')] }),
  }
  assert.deepEqual(Object.entries(quiet).filter(([, s]) => said(s)).map(([name]) => name), [])
  // 14 Tage bleiben still, der 15. nicht mehr.
  assert.deepEqual(['2025-12-17', '2025-12-16'].map((last) => said(two(span('zb', '2024-12-31', last, 90)))), [false, true])
  // Fehlt auch der eigenen Wohnung etwas, steht sie vorn: Dort zählt jeder Tag.
  const both = settle({ units: [unit('a'), unit('c'), unit('x', self)], tenancies: [tenancy('A', 'a'), tenancy('C', 'c')], meters: [meter('za', 'a'), meter('zc', 'c'), meter('zx', 'x')],
    readings: [...used('zc', 60), ...span('za', '2024-12-31', '2025-06-30', 30), ...span('zx', '2024-12-31', '2025-12-28', 40)] })
  assert.deepEqual(both.notices.find((n) => n.code === 'meter.unit-partial')?.subject, { kind: 'unit', id: 'x' })
})

test('Zähler der eigenen Wohnung ohne brauchbare Ablesung neben einem vollen Hauptzähler: Der Betrag stimmt, ein Hinweis nennt ihn (#1510)', () => {
  // A 60 von 300: 200,00 €, der Rest ist Eigenanteil.
  for (const way of ways) {
    const run = (more: SnapshotReading[]) => settle({ costItems: [way], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), { ...meter('zx', 'x'), name: 'zx' }], readings: [...used('hz', 300), ...used('za', 60), ...more] })
    const cases = [run([]), run(readAt('zx', '2020-12-31', '2023-06-30')), run(readAt('zx', '2020-12-31', '2024-12-31')), run(readAt('zx', '2026-02-01', '2026-12-31'))]
    assert.deepEqual(cases.map((s) => [share(s, 'A'), ...codes(s).filter((c) => c === 'meter.former' || c === 'meter.unit-not-read')]), [[20000, 'meter.unit-not-read'], [20000, 'meter.former'], [20000, 'meter.unit-not-read'], [20000]])
  }
})

test('Vergessener Jahresstand neben einem neuen Zähler: Überschneiden sich die Ablesungen im Zeitraum, fragt die Abrechnung nach (#1510)', () => {
  // B: Bad seit Jahren, zuletzt am 30.06.2025 (35 im Jahr), Küche ab 20.06. mit 15; A 100. 600 € auf 150: A 400,00 €.
  const run = (first: string, last = '2025-06-30') => settle({ costItems: [{ ...water, amountCents: 60000 }], units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')],
    meters: [meter('za', 'a'), { ...meter('bad', 'b'), name: 'Bad' }, { ...meter('kueche', 'b'), name: 'Küche' }],
    readings: [...used('za', 100), { meterId: 'bad', date: '2023-12-31', value: 0 }, { meterId: 'bad', date: '2024-12-31', value: 70 }, { meterId: 'bad', date: last, value: 105 }, ...span('kueche', first, '2025-12-31', 15)] })
  const overlap = run('2025-06-20')
  assert.equal(share(overlap, 'A'), 40000)
  assert.match(textOf(overlap, 'meter.replaced-assumed'), /„Bad“ \(b\), zuletzt abgelesen am 30\.06\.2025, gilt als durch „Küche“ abgelöst, dessen Ablesungen schon am 20\.06\.2025 beginnen.*berichtigen Sie den Tag, der nicht stimmt.*tragen Sie seinen Stand zum 31\.12\.2025 nach/)
  // Tausch am selben Tag oder wenige Tage danach, und ein bis zum Ende abgelesener: keine Frage.
  for (const s of [run('2025-06-30'), run('2025-07-05'), run('2025-12-20', '2025-12-31')]) assert.ok(!codes(s).some((c) => c.startsWith('meter.replaced')), codes(s).join())
})

test('Allgemeinverbrauch nach gewähltem Schlüssel: Der Hinweis zur Lücke der eigenen Wohnung sagt, dass Mieter sie mittragen (#1510)', () => {
  // A 100 (50 m²), B 50 (100 m²), eigen 25 bis 30.06. (50 m²), Hauptzähler 300, 600 €: Rest 125 nach Fläche, A 262,50, B 225,00 €.
  const run = (key: string, own: SnapshotReading[], over: Partial<SnapshotUnit> = self) => settle({ costItems: [{ ...water, amountCents: 60000, ...restOf(key) }], units: [unit('a'), unit('b', { areaM2: 100 }), unit('x', { participates: true, ...over })],
    tenancies: [tenancy('A', 'a'), tenancy('B', 'b')], meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b'), meter('zx', 'x')], readings: [...used('hz', 300), ...used('za', 100), ...used('zb', 50), ...own] })
  const half = span('zx', '2024-12-31', '2025-06-30', 25)
  const area = run('area', half)
  assert.deepEqual([share(area, 'A'), share(area, 'B')], [26250, 22500])
  for (const key of ['area', 'meter', 'units']) assert.match(textOf(run(key, half), 'meter.unit-partial'), /Den fehlenden Verbrauch von x trügen sonst ganz oder zum Teil Sie; die Mieter unter den Empfängern tragen davon einen Teil mit\..*tragen Sie einen geschätzten ein/)
  // Trägt der Vermieter den Rest, zahlt kein Mieter mit.
  for (const key of ['landlord', 'selfUse']) assert.doesNotMatch(textOf(run(key, half), 'meter.unit-partial'), /tragen davon einen Teil mit/)
  // Nach Personen, eigene Wohnung ohne Personenzahl: Die Mieter tragen den ganzen Rest, der Hinweis nennt sie.
  const persons = (selfPersons?: number) => codes(run('persons', used('zx', 50), { ...self, selfPersons })).filter((c) => c === 'basis.self-no-persons').length
  assert.deepEqual([persons(), persons(2)], [1, 0])
  assert.match(textOf(run('persons', used('zx', 50), { ...self, selfPersons: undefined }), 'basis.self-no-persons'), /„Wasser“: Für x \(selbst genutzt\) ist keine Personenzahl hinterlegt\. Der Allgemeinverbrauch wird nach Personen verteilt/)
  assert.equal(codes(run('area', used('zx', 50), { ...self, selfPersons: undefined })).includes('basis.self-no-persons'), false)
})

test('Wechsel nach außerhalb: Der Hinweis sagt, dass Personentage ohne Abschnitte zählen (#1510)', () => {
  const run = (item: Partial<SnapshotCostItem>, usage: 'ausgenommen' | 'eigen') => textOf(settle({ costItems: [{ ...water, meterType: undefined, ...item }], units: [unit('a', { usageChanges: [{ from: '2025-07-01', usage }], selfPersons: 1 }), unit('b')], tenancies: [{ ...tenancy('A', 'a'), end: '2025-06-30' }, tenancy('B', 'b')] }), 'usage.changed')
  assert.match(run({ key: 'persons' }, 'ausgenommen'), /nach seinen Tagen, nur beim Schlüssel nach Personen nicht: Dort zählen die Personentage des ganzen Zeitraums zusammen/)
  for (const text of [run({ key: 'area' }, 'ausgenommen'), run({ key: 'persons' }, 'eigen'), run({ key: 'persons', participantUnitIds: ['b'] }, 'ausgenommen')]) assert.match(text, /nach seinen Tagen; dass die Kosten/)
})

test('Ein Stand fällt mitten im Jahr, der Verbrauch bleibt positiv: Die Abrechnung nennt Zähler und beide Stände (#1510)', () => {
  // Zähler 0, 50, 20: gezählt werden 20. A 100 daneben: ohne Hauptzähler 500,00 von 600 €.
  const dent = (id: string, ...values: number[]): SnapshotReading[] => values.map((value, i) => ({ meterId: id, date: ['2024-12-31', '2025-05-31', '2025-08-31', '2025-12-31'][i] ?? '', value }))
  const run = (over: Partial<SnapshotUnit>, main: boolean, readings: SnapshotReading[], way: SnapshotCostItem = water) => settle({ costItems: [{ ...way, amountCents: 60000 }], units: [unit('a'), unit('x', over)], tenancies: [tenancy('A', 'a'), ...(over === self ? [] : [tenancy('X', 'x')])],
    meters: [...(main ? [meter('hz', null)] : []), meter('za', 'a'), { ...meter('zx', 'x'), name: 'zx' }], readings: [...(main ? used('hz', 300) : []), ...used('za', 100), ...readings] })
  const said = /Am Zähler „zx“ \(x\) fällt der Stand von 50 am 31\.05\.2025 auf 20 am 31\.08\.2025\..*Prüfen Sie beide Stände\..*erfassen Sie den Tausch/
  for (const way of ways) for (const s of [run(self, true, dent('zx', 0, 50, 20, 20), way), run({}, false, dent('zx', 0, 50, 20, 20), water)]) {
    assert.equal(share(s, 'A'), 50000)
    assert.match(textOf(s, 'meter.negative'), said)
  }
  // Auch, wenn es sich später aufhebt: 0, 50, 20, 100, je 300,00 €.
  const evens = run({}, false, dent('zx', 0, 50, 20, 100))
  assert.deepEqual([share(evens, 'A'), said.test(textOf(evens, 'meter.negative'))], [30000, true])
  // Still: ein erfasster Tausch, ein Rückgang vor dem Zeitraum. Ist der Verbrauch des Jahres negativ, sagt es der andere Hinweis allein.
  const swapped = run({}, false, [...dent('zx', 0, 50), { meterId: 'zx', date: '2025-08-31', value: 0, replacement: true, oldEndValue: 60 }, { meterId: 'zx', date: '2025-12-31', value: 40 }])
  const before = run({}, false, [{ meterId: 'zx', date: '2023-12-31', value: 90 }, ...dent('zx', 0, 50, 70, 100)])
  const negative = run({}, false, dent('zx', 60, 50, 20, 20))
  assert.deepEqual([swapped, before, negative].map((s) => codes(s).filter((c) => c.startsWith('meter.negative'))), [[], [], ['meter.negative-in-key']])
})

test('Lücke eines Mieters neben einem vollen Hauptzähler: Den fehlenden Verbrauch trägt zunächst der Vermieter, nicht die übrigen (#1539)', () => {
  // A 100, C 100, B nur bis 30.06. abgelesen (50), Hauptzähler 300, 1.000 €. Mit den Teilnehmern A und B bleiben am Hauptzähler 200:
  // A 100/200 = 500,00, B 50/200 = 250,00, Vermieter 250,00 €. Ohne Liste A und C je 100/300 = 333,33, B 166,67, Vermieter 166,67 €.
  const run = (over: Partial<SnapshotCostItem>, main = 300, b = span('zb', '2024-12-31', '2025-06-30', 50)) => settle({ costItems: [{ ...water, ...over }], units: [unit('a'), unit('b'), unit('c')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b'), tenancy('C', 'c')],
    meters: [meter('hz', null), meter('za', 'a'), { ...meter('zb', 'b'), name: 'zb' }, meter('zc', 'c')], readings: [...used('hz', main), ...used('za', 100), ...b, ...used('zc', 100)] })
  const [list, all] = [run({ participantUnitIds: ['a', 'b'] }), run({})]
  assert.equal(share(run(restOf('standard')), 'A'), 33333)
  const landlord = (s: ComputedSettlement) => [s.landlord.totalCents, s.selfUsedShareCents]
  assert.deepEqual([share(list, 'A'), share(list, 'B'), ...landlord(list)], [50000, 25000, 25000, 0])
  assert.deepEqual([share(all, 'A'), share(all, 'C'), share(all, 'B')], [33333, 33333, 16667])
  assert.deepEqual(landlord(all), [16667, 0])
  for (const s of [list, all]) assert.match(textOf(s, 'meter.unit-partial'), /der Zähler von b \(181 von 365 Tagen\).*beim Vermieter bleibt.*die Mieter zahlen nur, was ihre Zähler messen\..*ein Messwert fehlt bei b für 01\.07\.–31\.12\.2025.*tragen Sie einen geschätzten ein/)
  assert.equal(codes(all).includes('meter.main-rest-shared'), false)
  // Nachgetragen ändert sich für die übrigen nichts, B zahlt seinen ganzen Verbrauch.
  assert.deepEqual([{ participantUnitIds: ['a', 'b'] }, {}, restOf('standard')].map((w) => { const s = run(w, 300, used('zb', 100)); return [share(s, 'A'), share(s, 'B')] }), [[50000, 50000], [33334, 33333], [33334, 33333]])
  // Zeigt der Hauptzähler nicht mehr als die übrigen, fehlt nichts; ebenso ohne Lücke und bei wenigen Tagen am Rand.
  for (const over of [{}, { participantUnitIds: ['a', 'b'] }]) for (const s of [run(over, 250), run(over, 300, used('zb', 50)), run(over, 300, span('zb', '2024-12-31', '2025-12-24', 90))]) assert.equal(codes(s).includes('meter.unit-partial'), false)
})

test('Teilnehmerliste und Lücke eines Mieters: Wenige fehlende Tage einer nicht beteiligten Wohnung ändern die Regel nicht (#1539)', () => {
  // A 100, B bis 30.06. 50, C (nicht beteiligt) 100 im Jahr, letzter Stand k Tage vor dem Ende: Am Hauptzähler (300) bleiben für A und B
  // 300 − 100 × (365 − k)/365, also bei k = 1 200,274 und A 499,32 €, bei k = 14 203,836 und A 490,59 €. Ab 15 Tagen weiß niemand, wem der
  // Rest gehört: A 100/150 = 666,67 €.
  const day = (k: number) => new Date(Date.UTC(2025, 11, 31 - k)).toISOString().slice(0, 10)
  const until = (id: string, k: number, year = 100) => span(id, '2024-12-31', day(k), (year * (365 - k)) / 365)
  const run = (readings: SnapshotReading[]) => settle({ costItems: [{ ...water, participantUnitIds: ['a', 'b'] }], units: [unit('a'), unit('b'), unit('c')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b'), tenancy('C', 'c')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b'), meter('zc', 'c')], readings })
  const b = span('zb', '2024-12-31', '2025-06-30', 50)
  assert.deepEqual([1, 14, 15].map((k) => share(run([...used('hz', 300), ...used('za', 100), ...b, ...until('zc', k)]), 'A')), [49932, 49059, 66667])
  // Alle samt Hauptzähler bis 30.12.: 299,178 − 99,726 × 2 − 50 = 49,726 maß niemand, an 183 der 185 Tage, die A (1) und B (184) fehlen,
  // auf alle hochgerechnet 50,270. A 99,726/(149,726 + 50,270) = 498,64 €.
  assert.equal(share(run([...until('hz', 1, 300), ...until('za', 1), ...b, ...until('zc', 1)]), 'A'), 49864)
  // Ist B ganz ohne Zähler, gilt dasselbe: A 499,32 € (0.29.0: alles, 1.000,00 €).
  assert.equal(share(run([...used('hz', 300), ...used('za', 100), ...until('zc', 1)]), 'A'), 49932)
  // Fehlt keinem Beteiligten etwas, bleibt es beim Verhältnis ihrer Zähler.
  assert.equal(share(run([...used('hz', 300), ...used('za', 100), ...used('zb', 100), ...until('zc', 1)]), 'A'), 50000)
})

test('Lücke eines Mieters: Der Hinweis nennt, wer den fehlenden Verbrauch trägt, den Allgemeinverbrauch darin und den Weg (#1539)', () => {
  const text = (way: Partial<SnapshotCostItem>, main = 360) => textOf(settle({ costItems: [{ ...water, ...way }], units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')], readings: [...used('hz', main), ...used('za', 100), ...span('zb', '2024-12-31', '2025-06-30', 50)] }), 'meter.unit-partial')
  for (const key of ['area', 'meter'] as const) assert.match(text(restOf(key)), /steckt im Allgemeinverbrauch und geht mit ihm an dessen Empfänger\. Den fehlenden Verbrauch von b tragen die übrigen Mieter unter den Empfängern mit\..*nachtragen.*einen geschätzten ein/)
  // Bekommt nur B den Rest, trägt ihn niemand sonst.
  assert.doesNotMatch(text(restOf('units', { unitIds: ['b'] })), /übrigen Mieter|, und geht/)
  for (const way of [{}, restOf('standard')]) assert.match(text(way), /was ihre Zähler messen\. Was davon Allgemeinverbrauch ist, verteilt sich nach dem Nachtragen wieder auf die Mieter\./)
})

test('Lücke der eigenen Wohnung, kurzer Hauptzähler und Zwischenzähler beim Vermieter zusammen (#1483)', () => {
  // Der Hauptzähler (300 im Jahr) ist vom 07.01. bis 24.12. abgelesen, der Zwischenzähler hat 100, A 60, die eigene Wohnung bis 30.06. 69,42.
  // A 60/300 = 200,00 €, Zwischenzähler 333,33 €, der Rest von 140/300 = 466,67 € ist Eigenanteil. 0.29.0: A 261,53 €.
  const s = settle({ costItems: [{ ...water, ...restOf('standard', { subMeters: [{ meterId: 'gz', target: 'landlord' }] }) }], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [meter('hz', null), { ...meter('gz', null), scope: 'common' } as SnapshotMeter, meter('za', 'a'), meter('zx', 'x')],
    readings: [{ meterId: 'hz', date: '2025-01-07', value: (300 * 7) / 365 }, { meterId: 'hz', date: '2025-12-24', value: (300 * 358) / 365 }, ...used('gz', 100), ...used('za', 60), ...span('zx', '2024-12-31', '2025-06-30', (140 * 181) / 365)] })
  assert.deepEqual([share(s, 'A'), partsOf(s)], [20000, { selfUse: 46667, mainMeterRest: 33333 }])
})

test('Lücke eines Mieters am Hauptzähler: Allgemeinverbrauch zählt einmal, wenige Tage und eine Lücke ohne Nachbarn ändern nichts (#1539)', () => {
  const run = (o: { way?: Partial<SnapshotCostItem>, main?: number, b?: SnapshotReading[], a?: SnapshotReading[], more?: Partial<SnapshotSource> } = {}) => settle({ costItems: [{ ...water, ...o.way }], units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')], readings: [...used('hz', o.main ?? 250), ...(o.a ?? used('za', 100)), ...(o.b ?? span('zb', '2024-12-31', '2025-06-30', 50))], ...o.more })
  const cents = (s: ComputedSettlement) => [share(s, 'A'), share(s, 'B'), s.landlord.totalCents]
  // Hauptzähler 250: A 100, B 50 gemessen und 50 nicht, 50 Allgemeinverbrauch. A 100/250 = 400,00, B 200,00, Vermieter 400,00 €. Nachgetragen
  // teilen A und B die übrigen 50 wie bisher nach ihren Zählern: je 500,00 €. A zahlt mit der Lücke also nie mehr als ohne sie.
  assert.deepEqual([cents(run()), cents(run({ b: used('zb', 100) }))], [[40000, 20000, 40000], [50000, 50000, 0]])
  // Zwischenzähler des Allgemeinverbrauchs (50) beim Vermieter: Er und der Rest (50) sind zusammen 400,00 €, nichts doppelt.
  const sub = { ...meter('gz', null), scope: 'common' } as SnapshotMeter
  const withSub = run({ way: restOf('standard', { subMeters: [{ meterId: 'gz', target: 'landlord' }] }), more: { meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b'), sub], readings: [...used('hz', 250), ...used('za', 100), ...span('zb', '2024-12-31', '2025-06-30', 50), ...used('gz', 50)] } })
  assert.deepEqual(cents(withSub), [40000, 20000, 40000])
  // Dem Hauptzähler fehlt der letzte Tag, bis dahin 249: An seinen Tagen misst niemand 249 − 99,726 − 50 = 99,274, dazu für den letzten
  // Tag höchstens 249/364 − 100/365 = 0,410. A 100 von 249,684 = 400,51 €.
  assert.equal(share(run({ more: { readings: [...span('hz', '2024-12-31', '2025-12-30', 249), ...used('za', 100), ...span('zb', '2024-12-31', '2025-06-30', 50)] } }), 'A'), 40051)
  // 14 Tage am Rand bleiben beim Verhältnis der Zähler, der 15. nicht mehr: 100/190 und 100/250.
  assert.deepEqual(['2025-12-17', '2025-12-16'].map((last) => share(run({ b: span('zb', '2024-12-31', last, 90) }), 'A')), [52632, 40000])
  // Allen Zählern fehlt dieselbe Zeit, oder nebenan wurde nichts verbraucht: 100/150 und alles bei B.
  assert.equal(share(run({ a: span('za', '2024-12-31', '2025-06-30', 100) }), 'A'), 66667)
  assert.deepEqual(cents(run({ a: used('za', 0) })), [0, 100000, 0])
  // Ein gewählter Schlüssel bleibt, wie er gewählt ist: 50 von 250 je zur Hälfte nach Fläche plus der eigene Verbrauch.
  assert.deepEqual(cents(run({ way: restOf('area') })), [60000, 40000, 0])
})

test('Lücke bei einem Mieter hinter einem Hauptzähler, zufällig: Kein anderer Mieter zahlt mehr, als er mit allen Ablesungen zahlte (#1539)', () => {
  const rng = makeRng(1539)
  const int = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1))
  let [moved, equal] = [0, 0]
  let outside = 0
  for (let n = 0; n < 400; n++) {
    const ids = ['a', 'b', 'c', 'd'].slice(0, int(2, 4))
    const amounts = ids.map(() => int(10, 200))
    const common = rng() < 0.5 ? 0 : int(1, 80)
    const last = new Date(Date.UTC(2025, 0, int(1, 364))).toISOString().slice(0, 10)
    const [gapAt, way] = [int(0, ids.length - 1), rng() < 0.5 ? {} : restOf('standard')]
    const listed = way.meterRest || rng() < 0.5 ? {} : { participantUnitIds: ids.slice(0, Math.max(2, gapAt + 1)) }
    // Gleichmäßiger Verbrauch: Bis zum letzten Stand ist sein Anteil der Tage gemessen.
    const part = (amounts[gapAt] ?? 0) * (Math.round((Date.parse(last) - Date.parse('2024-12-31')) / 864e5) / 365)
    // Einer nicht beteiligten Wohnung dürfen wenige Tage fehlen.
    const few = 'participantUnitIds' in listed && ids.length > (listed.participantUnitIds ?? []).length && rng() < 0.6 ? int(1, 14) : 0
    if (few > 0) outside += 1
    const short = (id: string, year: number) => span(`z${id}`, '2024-12-31', new Date(Date.UTC(2025, 11, 31 - few)).toISOString().slice(0, 10), (year * (365 - few)) / 365)
    const run = (gap: boolean) => settle({ costItems: [{ ...water, ...way, ...listed }], units: ids.map((id) => unit(id)), tenancies: ids.map((id) => tenancy(id.toUpperCase(), id)), meters: [meter('hz', null), ...ids.map((id) => meter(`z${id}`, id))],
      readings: [...used('hz', amounts.reduce((a, x) => a + x, common)), ...ids.flatMap((id, i) => (gap && i === gapAt ? span(`z${id}`, '2024-12-31', last, part) : gap && few > 0 && !(listed.participantUnitIds ?? []).includes(id) ? short(id, amounts[i] ?? 0) : used(`z${id}`, amounts[i] ?? 0)))] })
    const [open, full] = [run(true), run(false)]
    const small = Date.parse('2025-12-31') - Date.parse(last) <= 14 * 864e5
    for (const id of ids) if (id !== ids[gapAt]) {
      const [now, whole] = [share(open, id.toUpperCase()) ?? 0, share(full, id.toUpperCase()) ?? 0]
      if (small) continue
      assert.ok(now <= whole + 1, `${n} ${id}: ${now} statt höchstens ${whole}`)
      // Ohne Allgemeinverbrauch ändert das Nachtragen für die übrigen nichts.
      if (common === 0 && few === 0) { assert.ok(Math.abs(now - whole) <= 1, `${n} ${id}: ${now} und ${whole}`); equal += 1 } else if (now < whole - 1) moved += 1
    }
    assert.equal(open.statements.reduce((a, s) => a + s.totalShareCents, open.landlord.totalCents), 100000)
  }
  assert.ok(moved > 100 && equal > 100 && outside > 10, `${moved} ${equal} ${outside}`)
})

test('Zähler der eigenen Wohnung ohne Ablesung: Nur mit gewähltem Eigenanteil bleiben die Beträge nach dem Nachtragen gleich (#1510)', () => {
  // A 100, Hauptzähler 300, 1.000 €: 333,33. Mit 100 der eigenen Wohnung bleiben es bei Eigenanteil 333,33, sonst gehen die übrigen 100 nach den Zählern: 500,00.
  const run = (way: Partial<SnapshotCostItem>, more: SnapshotReading[] = [], extra: SnapshotTenancy[] = []) => settle({ costItems: [{ ...water, ...way }], units: [unit('a'), unit('x', self), ...(extra.length > 0 ? [unit('b')] : [])], tenancies: [tenancy('A', 'a'), ...extra],
    meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x'), ...(extra.length > 0 ? [meter('zb', 'b')] : [])], readings: [...used('hz', 300), ...used('za', 100), ...more] })
  const [own, asBefore] = [restOf('selfUse'), restOf('standard')]
  assert.deepEqual([own, asBefore, {}].map((w) => [share(run(w), 'A'), share(run(w, used('zx', 100)), 'A')]), [[33333, 33333], [33333, 50000], [33333, 50000]])
  assert.match(textOf(run(own), 'meter.unit-not-read'), /an ihren Beträgen ändert sich dadurch nichts/)
  for (const w of [asBefore, {}]) {
    assert.match(textOf(run(w), 'meter.unit-not-read'), /Bis die Stände da sind, zahlen die Mieter nur, was ihre Zähler messen; danach kann sich ihr Anteil ändern\./)
    assert.doesNotMatch(textOf(run(w), 'meter.unit-not-read'), /ändert sich dadurch nichts/)
  }
  // Ist auch der Zähler eines Mieters nicht abgelesen, sagt es der andere Hinweis allein.
  for (const w of [own, {}]) assert.doesNotMatch(textOf(run(w, [], [tenancy('B', 'b')]), 'meter.unit-not-read') ?? '', /den die Mieter nicht zahlen/)
})

test('Fallender Stand: still nach dem Zeitraum und bei zwei Ständen am selben Tag (#1510)', () => {
  const run = (rows: [string, number][]) => settle({ costItems: [water], units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b')], meters: [meter('za', 'a'), meter('zb', 'b')], readings: [...used('za', 100), ...rows.map(([date, value]) => ({ meterId: 'zb', date, value }))] })
  const said = (s: ComputedSettlement) => codes(s).includes('meter.negative')
  assert.deepEqual([
    run([['2024-12-31', 0], ['2025-12-31', 100], ['2026-03-31', 20]]),
    run([['2024-12-31', 0], ['2025-08-31', 50], ['2025-08-31', 20], ['2025-12-31', 60]]),
    run([['2024-12-31', 0], ['2025-08-30', 50], ['2025-08-31', 20], ['2025-12-31', 60]]),
  ].map(said), [false, false, true])
  assert.match(textOf(run([['2024-12-31', 0], ['2025-06-30', 50], ['2025-12-31', 20]]), 'meter.negative'), /War ein Stand geschätzt, berichtigen Sie die Schätzung\./)
})

test('Allgemeinverbrauch: Wer nach Personen fehlt und wer mitträgt, steht nur da, wo es zutrifft (#1510)', () => {
  const run = (rest: Record<string, unknown>, main: number, own: SnapshotReading[], x: Partial<SnapshotUnit> = self, items = 1) => settle({
    costItems: Array.from({ length: items }, (_, i) => ({ ...water, id: `w${i}`, ...restOf(String(rest.key)), meterRest: { ...restOf(String(rest.key)).meterRest, ...rest } }) as SnapshotCostItem),
    units: [unit('a'), unit('x', { participates: true, ...x })], tenancies: [tenancy('A', 'a')], meters: [meter('hz', null), meter('za', 'a'), meter('zx', 'x')], readings: [...used('hz', main), ...used('za', 100), ...own] })
  const noPersons = { ...self, selfPersons: undefined }
  const asked = (s: ComputedSettlement) => codes(s).filter((c) => c === 'basis.self-no-persons').length
  // Ein Hinweis je Wohnung, auch bei zwei Positionen; keiner ohne Rest.
  assert.deepEqual([run({ key: 'persons' }, 300, used('zx', 50), noPersons, 2), run({ key: 'persons' }, 150, used('zx', 50), noPersons)].map(asked), [1, 0])
  // Mitgetragen wird nur, wenn ein Mieter unter den Empfängern ist und der Hauptzähler mehr zeigt als die übrigen.
  const half = span('zx', '2024-12-31', '2025-06-30', 50)
  const shared = (s: ComputedSettlement) => /tragen davon einen Teil mit/.test(textOf(s, 'meter.unit-partial') ?? '')
  assert.deepEqual([run({ key: 'area' }, 300, half), run({ key: 'area', unitIds: ['x'] }, 300, half), run({ key: 'area' }, 150, half)].map(shared), [true, false, false])
})

test('Wechsel nach außerhalb am Allgemeinverbrauch nach Personen: Der Satz steht nur bei den Empfängern des Rests (#1510)', () => {
  const run = (key: string, unitIds: string[] | null) => { const w = restOf(key); return textOf(settle({ costItems: [{ ...water, ...w, meterRest: { ...w.meterRest, unitIds } } as SnapshotCostItem], units: [unit('a', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }], selfPersons: 1 }), unit('b')], tenancies: [{ ...tenancy('A', 'a'), end: '2025-06-30' }, tenancy('B', 'b')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b')], readings: [...used('hz', 300), ...used('za', 100), ...used('zb', 100)] }), 'usage.changed') }
  assert.deepEqual([run('persons', null), run('persons', ['b']), run('area', null)].map((t) => /nur beim Schlüssel nach Personen nicht/.test(t ?? '')), [true, false, false])
})

test('Lücke am Warmwasserzähler eines Zimmers: Der Zähler seiner Wohnung ist kein Nachbar, der sie mitträgt (#1510)', () => {
  // Kaltwasser: Die Wohnung ist ganz gemessen, der Warmwasserzähler von Zimmer 1 nur bis 30.06. Einen Anteil verschiebt das erst neben einer anderen Wohnung.
  const run = (beside: boolean) => settle({ costItems: [water], units: [unit('w', { participates: false }), unit('z1', { parentUnitId: 'w' }), ...(beside ? [unit('a')] : [])], tenancies: [tenancy('T1', 'z1'), ...(beside ? [tenancy('A', 'a')] : [])],
    meters: [hot('zz', 'z1'), meter('zw', 'w'), ...(beside ? [meter('za', 'a')] : [])], readings: [...span('zz', '2024-12-31', '2025-06-30', 20), ...used('zw', 100), ...(beside ? used('za', 100) : [])] })
  assert.deepEqual([false, true].map((b) => codes(run(b)).filter((c) => c.startsWith('meter.'))), [[], ['meter.unit-partial']])
})

// ---------- Tausch des Hauptzählers mit gemeinsamen Tagen (#1545) ----------

// Das Haus verbraucht 300 im Jahr, getauscht wird `days` Tage vor dem 31.12.2025. Jeder Zähler zeigt nur, was durch ihn floss: der alte
// 300 × (365 − days)/365, der neue den Rest. `late`: Der Endstand des alten ist erst zum 31.12. eingetragen.
const at = (id: string, date: string, value: number): SnapshotReading => ({ meterId: id, date, value })
const daysBeforeEnd = (days: number) => new Date(Date.UTC(2025, 11, 31 - days)).toISOString().slice(0, 10)
const swapped = (days: number, late: boolean): SnapshotReading[] => { const end = (300 * (365 - days)) / 365; return [...span('alt', '2024-12-31', late ? '2025-12-31' : daysBeforeEnd(days), end), ...span('neu', daysBeforeEnd(days), '2025-12-31', 300 - end)] }
const withMains = (mains: SnapshotReading[], o: { way?: Partial<SnapshotCostItem>, own?: SnapshotReading[] } = {}) => settle({ costItems: [{ ...water, ...o.way }], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
  meters: [{ ...meter('alt', null), name: 'alt' }, { ...meter('neu', null), name: 'neu' }, meter('za', 'a'), ...(o.own ? [meter('zx', 'x')] : [])], readings: [...mains, ...used('za', 60), ...(o.own ?? [])] })
const asksMain = (s: ComputedSettlement) => codes(s).filter((c) => c.startsWith('meter.replaced'))

test('Hauptzähler getauscht, der Endstand des alten erst zum Jahresende eingetragen: Beide zählen zusammen (#1545)', () => {
  // Zusammen 300, wie viele Tage beide auch zugleich abgelesen sind: A 60 von 300 = 200,00 €.
  // Bis 14 gemeinsame Tage ein ruhiger Hinweis, danach eine Warnung.
  for (const way of [{}, restOf('standard'), restOf('selfUse'), restOf('landlord')]) for (const days of [1, 3, 14, 15, 40, 91, 92, 184, 300]) {
    const s = withMains(swapped(days, true), { way })
    assert.deepEqual([share(s, 'A'), asksMain(s), codes(s).includes('meter.main-partial')], [20000, [days <= 14 ? 'meter.replaced-assumed' : 'meter.replaced-late'], false], `${days} ${way.meterRest?.key}`)
  }
  assert.match(textOf(withMains(swapped(14, true)), 'meter.replaced-assumed'), /„alt“ \(Hauptzähler\), abgelesen bis 31\.12\.2025, und „neu“, abgelesen ab 17\.12\.2025, zeigen an denselben Tagen Verbrauch\. Mietfuchs zählt beide zusammen\. War es ein Tausch, tragen Sie den Endstand von „alt“ und den Anfangsstand von „neu“ zum Tag des Tauschs ein\. Messen beide weiter nebeneinander, etwa an zwei Hausanschlüssen, tragen Sie den Stand von „neu“ zum 31\.12\.2024 \(war er da noch nicht eingebaut, seinen ersten Stand\) nach; bis dahin können die Mieter einen zu hohen Anteil tragen\./)
  // Als Warnung steht der fehlende Stand zuerst.
  assert.match(textOf(withMains(swapped(40, true)), 'meter.replaced-late'), /Mietfuchs zählt beide zusammen\. Messen beide weiter .*zum 31\.12\.2024 .* nach; bis dahin können die Mieter einen zu hohen Anteil tragen\. War es ein Tausch, tragen Sie .*zum Tag des Tauschs ein\. Danach ist die Frage erledigt\./)
  // Richtig datiert ist nichts zu fragen, und der Betrag bleibt.
  assert.deepEqual([1, 40, 184].map((days) => share(withMains(swapped(days, false)), 'A')), [20000, 20000, 20000])
  // Gewählter Schlüssel für den Rest, alles gemessen (eigen 200): Rest 40 nach Fläche je 20. A 80 von 300 = 266,67 €; im Verhältnis der Zähler 60/260.
  for (const days of [3, 14, 40, 184]) assert.deepEqual([restOf('area'), restOf('meter')].map((way) => share(withMains(swapped(days, true), { way, own: used('zx', 200) }), 'A')), [26667, 23077], String(days))
  // Alles nur an A: 60 und der ganze Rest 40 von 300 = 333,33 €.
  assert.equal(share(withMains(swapped(14, true), { way: restOf('area', { unitIds: ['a'] }), own: used('zx', 200) }), 'A'), 33333)
})

test('Endstand des ausgebauten Hauptzählers später noch einmal eingetragen: Er steht still, es bleibt beim Betrag und ohne Frage (#1545)', () => {
  for (const days of [1, 11, 14, 15, 46, 91, 184]) for (const way of [{}, restOf('standard')]) {
    const s = withMains([...swapped(days, false), at('alt', '2025-12-31', (300 * (365 - days)) / 365)], { way })
    assert.deepEqual([share(s, 'A'), asksMain(s)], [20000, []], String(days))
    // Umgekehrt zeigt der neue noch nichts.
    const idle = withMains([...used('alt', 300), at('neu', daysBeforeEnd(days), 5), at('neu', '2025-12-31', 5)], { way })
    assert.deepEqual([share(idle, 'A'), asksMain(idle)], [20000, []], String(days))
  }
  // Im Folgejahr steht der Endstand noch am 10.01.: 60 von 300.
  assert.equal(share(withMains([at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 300), at('alt', '2025-01-10', 300), ...used('neu', 300)]), 'A'), 20000)
})

test('Anfangsstand des neuen Hauptzählers zu früh eingetragen: Ein kleiner Teil des Folgejahres zählt mit (#1545)', () => {
  // Getauscht am 31.12.2025, der neue zeigt bis 31.12.2026 300, sein erster Stand trägt einen Tag davor: Auf die k Tage entfallen 300 × k/(365 + k).
  // k = 3: 2,446, A 60 von 302,446 = 198,38 €; k = 14: 11,082, A 60 von 311,082 = 192,88 €.
  for (const [k, cents] of [[3, 19838], [14, 19288]] as const) {
    const s = withMains([...used('alt', 300), at('neu', daysBeforeEnd(k), 0), at('neu', '2026-12-31', 300)])
    assert.deepEqual([share(s, 'A'), asksMain(s)], [cents, ['meter.replaced-assumed']])
  }
})

test('Hauptzähler nicht verwendbar, weil einer nicht beteiligten Wohnung Stände fehlen: Der Hinweis nennt sie, die Zeit und den Weg (#1539)', () => {
  // C (nicht beteiligt) ist bis 16.12. abgelesen, 15 Tage fehlen. Ob B eine Lücke hat oder gar keinen Zähler, gerechnet wird ohne Hauptzähler.
  const run = (b: SnapshotReading[], c = span('zc', '2024-12-31', '2025-12-16', 96)) => settle({ costItems: [{ ...water, participantUnitIds: ['a', 'b'] }], units: [unit('a'), unit('b'), unit('c')], tenancies: [tenancy('A', 'a'), tenancy('B', 'b'), tenancy('C', 'c')],
    meters: [meter('hz', null), meter('za', 'a'), meter('zb', 'b'), { ...meter('zc', 'c'), name: 'zc' }], readings: [...used('hz', 300), ...used('za', 100), ...b, ...c] })
  const way = /nicht beteiligt und nicht vollständig gemessen sind: c \(für 17\.12\.–31\.12\.2025 fehlt ein Messwert, Zähler „zc“\)\..*Tragen Sie auch die Stände von c nach oder schätzen Sie sie/
  assert.match(textOf(run(span('zb', '2024-12-31', '2025-06-30', 50)), 'meter.unit-partial'), way)
  assert.match(textOf(run([]), 'meter.unit-not-read'), way)
  // Ganz ohne Stand: Dann fehlt das ganze Jahr.
  assert.match(textOf(run([], []), 'meter.unit-not-read'), /gemessen sind: c \(für (01\.01\.–31\.12\.)?2025 fehlt ein Messwert\)\. Dieser Verbrauch wird von/)
  // Fehlen ihr nur wenige Tage, gilt der Hauptzähler, und niemand muss sie nachtragen.
  assert.doesNotMatch(textOf(run(span('zb', '2024-12-31', '2025-06-30', 50), span('zc', '2024-12-31', '2025-12-17', 96)), 'meter.unit-partial'), /nicht beteiligt/)
})

test('Zweiter Hauptzähler an einem weiteren Hausanschluss: Beide zählen zusammen, auch wenn er erst im Lauf des Jahres dazukommt (#1545)', () => {
  // Beide das ganze Jahr: 60 von 300 + 200 = 120,00 €, ohne Frage.
  const whole = withMains([...used('alt', 300), ...used('neu', 200)])
  assert.deepEqual([share(whole, 'A'), asksMain(whole)], [12000, []])
  // Ab 30.06. oder 30.09. mit 100 dazu: 60 von 400 = 150,00 €. Steht sein erster Stand auch zum 31.12.2024, ist die Frage erledigt.
  for (const day of ['2025-06-30', '2025-09-30']) for (const known of [false, true]) {
    const s = withMains([...used('alt', 300), ...(known ? [at('neu', '2024-12-31', 7)] : []), at('neu', day, 7), at('neu', '2025-12-31', 107)])
    assert.deepEqual([share(s, 'A'), asksMain(s), codes(s).includes('meter.main-partial')], [15000, known ? [] : ['meter.replaced-late'], false], day)
  }
  // Eine Zwischenablesung an beiden ändert nichts daran: Der zweite kam erst im Zeitraum dazu.
  assert.equal(share(withMains([...used('alt', 300), at('alt', '2025-09-30', 220), at('neu', '2025-06-30', 7), at('neu', '2025-09-30', 60), at('neu', '2025-12-31', 107)]), 'A'), 15000)
  // Fehlt beiden zusammen ein Teil des Jahres, gilt der Hauptzähler weiter nicht.
  assert.ok(codes(withMains([...span('alt', '2024-12-31', '2025-06-30', 150), ...span('neu', '2025-03-31', '2025-10-31', 100)])).includes('meter.main-partial'))
})

test('Zwei Hauszähler, die schon vor dem Zeitraum nebeneinander maßen, sind zwei Messstellen: Fehlt einem ein Stand, sagt es die Abrechnung (#1545)', () => {
  // Zwei Anschlüsse mit 200 und 100 im Jahr, A 60 von 300 = 200,00 €.
  const long = (id: string, year: number, start: string, more: SnapshotReading[] = []) => [at(id, start, 0), at(id, '2023-12-31', 4 * year), at(id, '2024-12-31', 5 * year), ...more]
  const asks = (s: ComputedSettlement) => codes(s).filter((c) => /^meter\.(main|replaced)/.test(c))
  const large = long('alt', 200, '2020-01-01', [at('alt', '2025-12-31', 1200)])
  assert.equal(share(withMains([...large, ...long('neu', 100, '2020-02-01', [at('neu', '2025-12-31', 600)])]), 'A'), 20000)
  // Ohne Stand für 2025 an einem von beiden gilt der Hauptzähler nicht, und die Abrechnung nennt es. Ebenso, wenn der erste ihn nicht hat, wenn die
  // Stände erst 2024 beginnen, wenn der zweite nur einen einzigen Stand hat und wenn es vor 2025 nur die Stände zum Einbau und zum Jahresende gibt.
  const short = [at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 200), at('alt', '2025-12-31', 400)]
  for (const [n, mains] of [
    [...large, ...long('neu', 100, '2020-02-01')], [...long('alt', 200, '2020-01-01'), ...long('neu', 100, '2020-02-01', [at('neu', '2025-12-31', 600)])],
    [...short, at('neu', '2024-06-30', 0), at('neu', '2024-12-31', 50)], [...short, at('neu', '2024-06-30', 0)], [...short, at('neu', '2025-06-30', 0)],
    [at('alt', '2020-01-01', 0), at('alt', '2024-12-31', 1000), at('neu', '2020-02-01', 0), at('neu', '2024-12-31', 500), at('neu', '2025-12-31', 600)],
    // Der zweite seit 2023, vor 2025 nur mit den Ständen zum Einbau und zum Jahresende, oder erst im Dezember 2024 eingebaut.
    [...large, at('neu', '2023-06-30', 0), at('neu', '2024-12-31', 150)], [...large, at('neu', '2024-12-01', 0), at('neu', '2024-12-31', 8)],
    // Der erste (300) zeigt bis 30.06. 150: auch das deckt das Jahr nicht.
    [at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 300), at('alt', '2025-06-30', 450), at('neu', '2024-06-30', 0), at('neu', '2024-12-31', 100), at('neu', '2025-12-31', 300)],
  ].entries()) { const s = withMains(mains); assert.deepEqual([share(s, 'A'), asks(s)], [100000, ['meter.main-partial']], String(n)) }
  // Bis 14 Tage zu früh abgelesen, wird hochgerechnet wie bei einem einzigen Hauptzähler: bei gleichmäßigem Verbrauch 200,00 €.
  for (const days of [1, 5, 10, 14]) {
    const s = withMains([...large, ...long('neu', 100, '2020-02-01', [at('neu', daysBeforeEnd(days), 500 + (100 * (365 - days)) / 365)])])
    assert.deepEqual([share(s, 'A'), asks(s)], [20000, ['meter.main-partial']], String(days))
  }
})

test('Lässt sich ein Tausch im Vorjahr nicht von einem vergessenen Hauszähler unterscheiden, fragt die Abrechnung (#1545)', () => {
  // Der erste hat nur zwei Stände und keinen für 2025: Gerechnet wird wie beim Tausch, und der Hinweis nennt den Stand, der sonst fehlt.
  const s = withMains([at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 200), at('neu', '2024-06-30', 0), at('neu', '2024-12-31', 100), at('neu', '2025-12-31', 400)])
  assert.deepEqual([share(s, 'A'), asksMain(s)], [20000, ['meter.replaced-late']])
  assert.match(textOf(s, 'meter.replaced-late'), /zeigen schon vor dem 01\.01\.2025 an denselben Tagen Verbrauch\. Gerechnet ist wie nach einem Tausch\. Messen beide weiter nebeneinander, etwa an zwei Hausanschlüssen, tragen Sie den Stand von „alt“ zum 31\.12\.2025 nach; bis dahin können die Mieter einen zu hohen Anteil tragen\. War es ein Tausch, .* zum Tag des Tauschs ein\.$/)
  // Bis 14 gemeinsame Tage im Vorjahr bleibt es beim ruhigen Hinweis oder ohne Frage.
  const few = withMains([at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 290), at('neu', '2024-12-17', 0), at('neu', '2024-12-31', 10), at('neu', '2025-12-31', 310)])
  assert.deepEqual([share(few, 'A'), asksMain(few).includes('meter.replaced-late')], [20000, false])
})

test('Dem jüngeren Hauszähler fehlt der Stand zum Jahresende, der ältere ist bis dahin abgelesen: Die Abrechnung warnt (#1545)', () => {
  // Gartenanschluss ab 31.12.2024, am 30.04. noch 0, danach kein Stand: Gezählt werden die 200 des ersten, A 60 von 200 = 300,00 €.
  const run = (last: string) => withMains([at('alt', '2023-12-31', 0), at('alt', '2024-12-31', 200), at('alt', '2025-12-31', 400), at('neu', '2024-12-31', 0), at('neu', last, 0)])
  assert.deepEqual([share(run('2025-04-30'), 'A'), asksMain(run('2025-04-30'))], [30000, ['meter.replaced-late']])
  assert.match(textOf(run('2025-04-30'), 'meter.replaced-late'), /sind an denselben Tagen abgelesen\. Mietfuchs zählt beide zusammen\. Tragen Sie den Stand von „neu“ zum 31\.12\.2025 nach; bis dahin können die Mieter/)
  // Fehlen nur wenige Tage, ist es ein ruhiger Hinweis; steht der Jahresstand da, fragt niemand.
  assert.deepEqual(['2025-12-20', '2025-12-31'].map((x) => asksMain(run(x))), [['meter.replaced-assumed'], []])
})

test('Hauptzähler im Vorjahr getauscht, der Endstand des alten erst zum Jahresende eingetragen: Das Folgejahr rechnet mit dem neuen (#1545)', () => {
  // Der alte zeigt bis zum Tausch, was durch ihn floss; der neue seinen Rest bis 31.12.2024 und 300 im Jahr 2025. A 60 von 300 = 200,00 €.
  for (const day of ['2024-02-01', '2024-06-30', '2024-11-20', '2024-12-28']) for (const between of [false, true]) {
    const s = withMains([at('alt', '2020-01-01', 0), at('alt', '2023-12-31', 1200), at('alt', '2024-12-31', 1300), at('neu', day, 0), ...(between ? [at('neu', '2024-12-31', 20)] : []), at('neu', '2025-12-31', 320)])
    // Ohne Stand zum 31.12.2024 verteilt sich der Verbrauch des neuen nach Tagen über beide Jahre.
    const days = (Date.UTC(2025, 11, 31) - Date.parse(day)) / 86400000
    assert.deepEqual([share(s, 'A'), codes(s).includes('meter.main-partial')], [between ? 20000 : Math.round(6000000 / ((320 * 365) / days)), false], `${day} ${between}`)
  }
})

test('Zwei Hauptzähler können beide der alte sein: Die Reihenfolge der Datensätze ändert weder Betrag noch Hinweis (#1545)', () => {
  // „r“ und „s“ sind beide das ganze Jahr abgelesen, „neu“ kam am 30.06. dazu. Einer steht seitdem still: Er ist der ausgebaute, gleich wie er heißt.
  const three = (idle: string, order: string[], back: boolean) => {
    const rows = ['r', 's'].flatMap((id) => [at(id, '2024-12-31', 0), at(id, '2025-06-30', 50), at(id, '2025-12-31', id === idle ? 50 : 100)]).concat(at('neu', '2025-06-30', 0), at('neu', '2025-12-31', 50))
    const s = settle({ costItems: [water], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [...order.map((id) => ({ ...meter(id, null), name: id })), meter('za', 'a')], readings: [...(back ? rows.reverse() : rows), ...used('za', 60)] })
    return [share(s, 'A'), s.notices.filter((n) => n.code.startsWith('meter.replaced')).map((n) => n.subject)]
  }
  const orders = [['r', 's', 'neu'], ['s', 'r', 'neu'], ['neu', 's', 'r'], ['neu', 'r', 's']]
  for (const order of orders) for (const back of [false, true]) {
    // Zusammen 50 + 100 + 50 = 200: A 60 von 200 = 300,00 €, ohne Frage.
    for (const idle of ['r', 's']) assert.deepEqual(three(idle, order, back), [30000, []], `${order} ${idle}`)
    // Messen beide weiter (250, 240,00 €), entscheidet die Kennung.
    assert.deepEqual(three('', order, back), [24000, [{ kind: 'meter', id: 'r' }]], String(order))
  }
})

// ---------- Zwei Anschlüsse, an einem ein Tausch mit gemeinsamen Tagen (#1580) ----------

// „A“ misst allein, die eigene Wohnung hat keinen Zähler; Wasser 1.000,00 €. Die Reihenfolge der Datensätze darf nichts ändern.
const connections = (rows: SnapshotReading[], backwards = false) => {
  const ids = [...new Set(rows.map((r) => r.meterId))]
  return settle({ costItems: [water], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')],
    meters: [...(backwards ? ids.reverse() : ids).map((id) => ({ ...meter(id, null), name: id })), meter('za', 'a')], readings: [...(backwards ? [...rows].reverse() : rows), ...used('za', 60)] })
}
const askedFor = (s: ComputedSettlement) => s.notices.filter((n) => n.code.startsWith('meter.replaced')).map((n) => [n.code, n.subject?.id])

test('Zwei Hausanschlüsse, an einem getauscht: Der neue Hauptzähler gehört zu dem, dem am Ende Tage fehlen (#1580)', () => {
  // Anschluss 1 das ganze Jahr 100; an Anschluss 2 zeigt der alte bis 15.11. 250, der neue ab 01.10. 50. A 60 von 400 = 150,00 €.
  const second = [at('alt', '2010-01-01', 0), at('alt', '2024-12-31', 1000), at('alt', '2025-11-15', 1250), at('neu', '2025-10-01', 0), at('neu', '2025-12-31', 50)]
  for (const start of ['2005-01-01', '2010-01-01', '2018-01-01', '2024-12-31']) for (const idle of [false, true]) for (const backwards of [false, true]) {
    const s = connections([at('eins', start, 0), ...(start === '2024-12-31' ? [] : [at('eins', '2024-12-31', 500)]), at('eins', '2025-12-31', (start === '2024-12-31' ? 0 : 500) + (idle ? 0 : 100)), ...second], backwards)
    // Steht Anschluss 1 still, sind es 60 von 300 = 200,00 €. Kam er selbst erst zum 31.12.2024 dazu, fragt die Abrechnung auch nach ihm.
    assert.deepEqual([share(s, 'A'), codes(s).includes('meter.main-partial')], [idle ? 20000 : 15000, false], `${start} ${idle} ${backwards}`)
    if (start < '2024') assert.deepEqual(askedFor(s), [['meter.replaced-late', 'alt']], `${start} ${idle} ${backwards}`)
    else assert.ok(askedFor(s).length > 0, `${start} ${idle} ${backwards}`)
  }
})

test('Zwei Hausanschlüsse, getauscht kurz vor Jahresende: Auch dort bleibt der durchgehende ohne Nachfolger (#1580)', () => {
  // Der alte endet am 06.12., der neue beginnt am 20.12., Anschluss 1 reicht bis zum 31.12.: 100 + 280 + 20 = 400, A 150,00 €. Dazwischen fehlen 14 Tage,
  // sie werden hochgerechnet; der Betrag darf nicht auf 1.000,00 € kippen.
  for (const start of ['2005-01-01', '2018-01-01']) {
    const s = connections([at('eins', start, 0), at('eins', '2024-12-31', 500), at('eins', '2025-12-31', 600), at('alt', '2010-01-01', 0), at('alt', '2024-12-31', 1000), at('alt', '2025-12-06', 1280), at('neu', '2025-12-20', 0), at('neu', '2025-12-31', 20)])
    assert.ok((share(s, 'A') ?? 0) > 14000 && (share(s, 'A') ?? 0) <= 15000, `${start} ${share(s, 'A')}`)
  }
})

test('Beide Hausanschlüsse getauscht, jeder mit gemeinsamen Tagen: Alle vier zählen zusammen (#1580)', () => {
  // 1: bis 31.05. 50, ab 01.05. 60. 2: bis 15.11. 250, ab 01.10. 40. A 60 von 400 = 150,00 €, gleich welcher Anschluss älter ist.
  for (const [one, two] of [['2005-01-01', '2010-01-01'], ['2010-01-01', '2005-01-01'], ['2010-01-01', '2010-01-01']] as const) for (const backwards of [false, true]) {
    const s = connections([at('eins', one, 0), at('eins', '2024-12-31', 500), at('eins', '2025-05-31', 550), at('eins neu', '2025-05-01', 0), at('eins neu', '2025-12-31', 60),
      at('zwei', two, 0), at('zwei', '2024-12-31', 1000), at('zwei', '2025-11-15', 1250), at('zwei neu', '2025-10-01', 0), at('zwei neu', '2025-12-31', 40)], backwards)
    assert.deepEqual([share(s, 'A'), askedFor(s).map((x) => x[1]).sort(), codes(s).includes('meter.main-partial')], [15000, ['eins', 'zwei'], false], `${one} ${two} ${backwards}`)
  }
})

test('Beiden Anschlüssen fehlen am Ende Tage, und es gibt nur einen neuen Zähler: Mietfuchs rät nicht, der Hauptzähler gilt nicht (#1580)', () => {
  // „alt“ bis 15.11., „eins“ bis `last`. Fehlen dort viele Tage, bleibt es bei der Warnung wie bisher; fehlen nur 11, gehört der neue zu „alt“, und „eins“ wird hochgerechnet.
  const run = (last: string, value: number, backwards: boolean) => connections([at('eins', '2018-01-01', 0), at('eins', '2024-12-31', 500), at('eins', last, value), at('alt', '2010-01-01', 0), at('alt', '2024-12-31', 1000), at('alt', '2025-11-15', 1250), at('neu', '2025-10-01', 0), at('neu', '2025-12-31', 50)], backwards)
  for (const backwards of [false, true]) {
    const open = run('2025-11-20', 590, backwards)
    assert.deepEqual([share(open, 'A'), codes(open).includes('meter.main-partial')], [100000, true])
    const few = run('2025-12-20', 500 + (100 * 354) / 365, backwards)
    assert.ok(Math.abs((share(few, 'A') ?? 0) - 15000) < 300, String(share(few, 'A')))
  }
})

test('Ein Anschluss wenige Tage zu früh abgelesen, am anderen vor dem Zeitraum getauscht: Der neue gehört zum beendeten (#1580)', () => {
  // „eins“ zeigt bis `last` 100, der neue 100 im Jahr; „alt“ endete vor 2025. „A“ misst 50. Fehlen „eins“ am Ende 1 oder 14 Tage, wird hochgerechnet; ohne
  // den Tausch gälte kein Hauptzähler, und A zahlte 1.000,00 €.
  const run = (last: string, oldEnd: string, start: string, backwards: boolean) => {
    const rows = [at('eins', '2018-01-01', 0), at('eins', '2024-12-31', 700), at('eins', last, 800), at('alt', '2010-01-01', 0), at('alt', oldEnd, 1000), at('neu', start, 0), at('neu', '2025-12-31', 100)]
    const ids = ['eins', 'alt', 'neu']
    return settle({ costItems: [water], units: [unit('a'), unit('x', self)], tenancies: [tenancy('A', 'a')], meters: [...(backwards ? ids.reverse() : ids).map((id) => ({ ...meter(id, null), name: id })), meter('za', 'a')], readings: [...(backwards ? rows.reverse() : rows), ...used('za', 50)] })
  }
  for (const backwards of [false, true]) {
    // 50 von 200,27: 249,66 €; 14 Tage fehlen: 245,11 €.
    assert.equal(share(run('2025-12-30', '2024-12-15', '2024-12-31', backwards), 'A'), 24966)
    assert.equal(share(run('2025-12-17', '2024-12-15', '2024-12-31', backwards), 'A'), 24511)
    // Der neue begann erst im Januar: Auch das sind wenige Tage.
    for (const [oldEnd, start] of [['2024-12-15', '2025-01-10'], ['2024-09-30', '2025-01-02']] as const) {
      const cents = share(run('2025-12-30', oldEnd, start, backwards), 'A') ?? 0
      assert.ok(cents > 23500 && cents <= 25000, `${oldEnd} ${start}: ${cents}`)
    }
  }
})

test('Welcher Hauptzähler der abgelöste ist (#1580): fehlende Tage, Stillstand, zuletzt begonnen', () => {
  const year = { from: '2025-01-01', to: '2025-12-31' }
  // „eins“ (Stelle 0) und „alt“ (1), danach „neu“ (2) ab `start`; die Antwort nennt die Stelle des abgelösten.
  const replaced = (one: SnapshotReading[], old: SnapshotReading[], start = '2025-10-01') => {
    const found = meterPlaces([one, old, [at('neu', start, 0), at('neu', '2025-12-31', 50)]], year, 'main').replaced.filter((r) => r.by === 2).map((r) => r.old)
    return found.length === 1 ? found[0] : found
  }
  const through = (id: string, start: string, value = 100) => [at(id, start, 0), at(id, '2024-12-31', 500), at(id, '2025-12-31', 500 + value)]
  const until = (id: string, start: string, end: string) => [at(id, start, 0), at(id, '2024-12-31', 1000), at(id, end, 1250)]
  // „eins“ steht still, „alt“ hört 15 Tage vor dem Ende auf: „alt“. Bei 14 Tagen wird er hochgerechnet, und der stillstehende gilt als ausgebaut.
  assert.deepEqual(['2025-12-16', '2025-12-17'].map((end) => replaced(through('eins', '2018-01-01', 0), until('alt', '2010-01-01', end))), [1, 0])
  // Misst „eins“ weiter, ist es auch bei einem einzigen fehlenden Tag „alt“, gleich wer zuerst begann.
  for (const [one, old] of [['2018-01-01', '2010-01-01'], ['2010-01-01', '2018-01-01']] as const) assert.equal(replaced(through('eins', one), until('alt', old, '2025-12-30')), 1)
  // Messen beide bis zum Ende, ist es der zuletzt begonnene.
  assert.deepEqual([replaced(through('eins', '2018-01-01'), through('alt', '2010-01-01')), replaced(through('eins', '2010-01-01'), through('alt', '2018-01-01'))], [0, 1])
  // Kurz vor dem Ende eingebaut: „alt“ hörte 19 Tage davor auf, „eins“ misst weiter.
  assert.equal(replaced(through('eins', '2018-01-01'), until('alt', '2010-01-01', '2025-12-01'), '2025-12-20'), 1)
})

test('Invariante: Zwei Hausanschlüsse mit einem Tausch, Verbrauch ist die Summe aller Zähler, in welcher Reihenfolge sie auch begannen (#1580)', () => {
  let later = 0
  for (let seed = 1; seed <= 400; seed++) {
    const rng = makeRng(seed * 17 + 1580)
    const int = (a: number, b: number): number => a + Math.floor(rng() * (b - a + 1))
    // Der neue beginnt `overlap` Tage vor dem letzten Stand des alten, beide im Jahr 2025.
    const end = int(1, 200), overlap = int(0, Math.min(150, 363 - end))
    const [one, old, fresh] = [int(1, 400), int(1, 400), int(1, 200)]
    const [startOne, startOld] = [`${int(2005, 2023)}-01-01`, `${int(2005, 2023)}-01-01`]
    if (startOne > startOld) later++
    const rows = [at('eins', startOne, 0), at('eins', '2024-12-31', 500), at('eins', '2025-12-31', 500 + one),
      at('alt', startOld, 0), at('alt', '2024-12-31', 1000), at('alt', daysBeforeEnd(end), 1000 + old), at('neu', daysBeforeEnd(end + overlap), 0), at('neu', '2025-12-31', fresh)]
    const total = one + old + fresh
    if (total < 60) continue
    for (const backwards of [false, true]) {
      const s = connections(rows, backwards)
      const label = `Startwert ${seed}: Ende ${end}, gemeinsam ${overlap}`
      assert.ok(Math.abs((share(s, 'A') ?? 0) - (60 * 100000) / total) <= 0.5, `${label}: ${share(s, 'A')}`)
      assert.equal(codes(s).includes('meter.main-partial'), false, label)
    }
  }
  assert.ok(later > 100, String(later))
})

test('Zwischenzähler nebeneinander sind verschiedene Zähler: Die Übersicht hält keinen für abgelöst (#1545)', () => {
  const common = (id: string) => ({ ...meter(id, null), name: id, scope: 'common' as const })
  const s = snapshotOf({ units: [], tenancies: [], costItems: [], payments: [], closedSettlements: [], meters: [common('g'), common('k')], readings: [at('g', '2024-12-31', 0), at('g', '2025-12-31', 50), at('k', '2025-06-30', 0), at('k', '2025-12-31', 20)] }, 2025)
  assert.deepEqual(consumptionOverview(s).flatMap((r) => r.notices.map((n) => n.code)).filter((c) => c.startsWith('meter.replaced')), [])
})
