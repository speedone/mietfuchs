// Die Grundlagen der Abrechnung (#1344, kernel/context.ts): was `buildContext` zusagt, sobald andere als computeSettlement
// daraus lesen. Die Beträge selbst prüfen die Tests der Abrechnung und der Vergleich mit dem Stand vor dem Umbau; hier
// stehen die Fragen, die erst mit dem Kontext von außen gestellt werden können.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLawLog } from '../../shared/law/register.ts'
import { computeSettlement } from '../src/calc.ts'
import { buildContext } from '../src/kernel/context.ts'
import { snapshotOf, type SnapshotReading, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'

const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s })
const contextOf = (s: Partial<SnapshotSource>, lawLog = createLawLog()) => buildContext(snapshotOf(source(s), 2025), lawLog)

const SELF = { participates: false, selfUsed: true, selfPersons: 1 }
const OUTSIDE = { participates: false, selfUsed: false }

test('Anteile einer Einheit am Zeitraum: ohne Wechsel genau 1 oder 0, mit Wechsel nach Tagen; auch für Einheiten außerhalb der Verteilbasis', () => {
  const ctx = contextOf({
    units: [
      unit('vermietet'), unit('eigen', SELF), unit('draussen', OUTSIDE),
      // bis 30.06. vermietet (181 Tage), danach außerhalb (184 Tage)
      unit('geht', { usageChanges: [{ from: '2025-07-01', usage: 'ausgenommen' }] }),
      // bis 31.01. selbstgenutzt (31 Tage), danach vermietet
      unit('kommt', { ...SELF, usageChanges: [{ from: '2025-02-01', usage: 'vermietet' }] }),
    ],
  })
  const shares = (id: string): number[] => [ctx.units.share.in({ id }), ctx.units.share.self({ id }), ctx.units.share.outside({ id })]
  assert.equal(ctx.days, 365)
  assert.deepEqual(shares('vermietet'), [1, 0, 0])
  assert.deepEqual(shares('eigen'), [1, 1, 0])
  // An keinem Tag in der Abrechnungseinheit: 0. Die Abrechnung selbst fragt das nie (sie fragt nur Einheiten der Basis).
  assert.deepEqual(shares('draussen'), [0, 0, 1])
  assert.deepEqual(shares('geht'), [181 / 365, 0, 184 / 365])
  assert.deepEqual(shares('kommt'), [1, 31 / 365, 0])
  // Eine Kennung, die der Schnappschuss nicht führt, gehört nirgends dazu.
  assert.deepEqual(shares('unbekannt'), [0, 0, 0])
  assert.deepEqual(ctx.units.basis.map((u) => u.id), ['vermietet', 'eigen', 'geht', 'kommt'])
  assert.deepEqual(ctx.units.self.map((u) => u.id), ['eigen', 'kommt'])
  // Fläche nach Tagen gewichtet: 50 + 50 + 50 × 181/365 + 50, selbstgenutzt 50 + 50 × 31/365.
  assert.equal(ctx.units.basisArea, 50 + 50 + 50 * (181 / 365) + 50)
  assert.equal(ctx.units.selfArea, 50 + 50 * (31 / 365))
})

test('Ohne Nutzungswechsel ist die Einheit des Kontexts dasselbe Objekt wie im Schnappschuss', () => {
  const snapshot = snapshotOf(source({ units: [unit('a'), unit('b', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })] }), 2025)
  const ctx = buildContext(snapshot, createLawLog())
  assert.equal(ctx.units.all[0], snapshot.units[0])
  assert.notEqual(ctx.units.all[1], snapshot.units[1])
  assert.deepEqual([ctx.units.all[1]?.participates, ctx.units.all[1]?.selfUsed, ctx.units.all[1]?.usageChanges], [true, true, []])
})

test('Personentage: Das Rechtsregister wird erst mit persons() gefragt, und nur bei Leerstand', () => {
  // Wohnung b steht das ganze Jahr leer: 365 Tage mit einer Person. a: zwei Personen.
  const log = createLawLog()
  const ctx = contextOf({ units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a')] }, log)
  assert.equal(log.values.length, 0)
  const days = ctx.persons()
  assert.deepEqual([days.self, days.occupant, days.vacancy, days.basis], [0, 730, 365, 1095])
  assert.deepEqual(days.vacancies.map((v) => [v.unit.id, v.days, v.persons]), [['b', 365, 1]])
  assert.deepEqual(log.values.map((v) => v.id), ['practice.vacancy-persons'])
  // Ein zweiter Aufruf rechnet nicht noch einmal und trägt nichts ein.
  assert.equal(ctx.persons(), days)
  assert.equal(log.values.length, 1)

  // Ohne Leerstand bleibt das Protokoll leer.
  const full = createLawLog()
  assert.equal(contextOf({ units: [unit('a')], tenancies: [tenancy('A', 'a')] }, full).persons().basis, 730)
  assert.equal(full.values.length, 0)
})

test('Mietverhältnisse: nur mit einem Tag im Zeitraum und vorhandener Einheit; Kosten nur in der vermieteten Zeit', () => {
  const ctx = contextOf({
    units: [unit('a'), unit('s', SELF), unit('w', { usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })],
    tenancies: [tenancy('A', 'a'), tenancy('frueher', 'a', { start: '2020-01-01', end: '2023-12-31' }), tenancy('ohneEinheit', 'weg'), tenancy('S', 's'), tenancy('W', 'w')],
  })
  assert.deepEqual(ctx.tenancies.inPeriod.map((t) => [t.id, t.days]), [['A', 365], ['S', 365], ['W', 365]])
  // S wohnt in einer selbstgenutzten Wohnung und trägt nichts; W nur bis zum Wechsel am 30.06.
  assert.deepEqual(ctx.tenancies.cost.map((t) => [t.id, t.days, t.end]), [['A', 365, null], ['W', 181, '2025-06-30']])
  assert.deepEqual(ctx.tenancies.part.map((t) => [t.id, t.days, t.end]), [['A', 365, null], ['W', 365, null]])
  assert.deepEqual(ctx.tenancies.conflicts.map((c) => [c.t.id, c.days, c.later]), [['W', 184, 0]])
})

test('Zähler: Ablesungen je Zähler eingefroren und bei jeder Frage dieselbe Liste; Hauptzähler nach Sparte', () => {
  const readings: SnapshotReading[] = [{ meterId: 'za', date: '2024-12-31', value: 0 }, { meterId: 'hz', date: '2024-12-31', value: 0 }, { meterId: 'za', date: '2025-12-31', value: 40 }, { meterId: 'hz', date: '2025-12-31', value: 100 }]
  const ctx = contextOf({
    units: [unit('a'), unit('leer')], tenancies: [tenancy('A', 'a')], readings,
    meters: [{ id: 'hz', unitId: null, type: 'kaltwasser' }, { id: 'za', unitId: 'a', type: 'kaltwasser' }, { id: 'allgemein', unitId: null, type: 'strom', scope: 'common' }],
  })
  const meters = ctx.meters()
  assert.equal(ctx.meters(), meters)
  assert.deepEqual(meters.readingsOf('za').map((r) => r.value), [0, 40])
  assert.ok(Object.isFrozen(meters.readingsOf('za')))
  assert.equal(meters.readingsOf('za'), meters.readingsOf('za'))
  assert.deepEqual(meters.readingsOf('ohne'), [])
  assert.deepEqual(meters.main('kaltwasser'), ['hz'])
  // Ein Zähler für einen Teil des Hauses ist nie Hauptzähler.
  assert.deepEqual(meters.main('strom'), [])
  assert.deepEqual(meters.house.map((m) => m.id), ['hz'])
  // Bewohnt ist nur a; die leere Wohnung fehlt deshalb nicht als Zähler, und es bleibt beim Verhältnis der Wohnungszähler.
  // Der Hauptzähler zeigt 100, die Wohnungszähler 40: weniger als vier Fünftel, das meldet `mainGap`.
  assert.deepEqual([...meters.occupied], ['a'])
  assert.equal(meters.anyEstimated, false)
  const water = meters.byType.kaltwasser ?? assert.fail('kein Eintrag für Kaltwasser')
  assert.deepEqual([water.basis, water.main, water.unmetered.length, water.mainGap], [40, null, 0, { main: 100, units: 40 }])
})

test('Zähler: gebaut wird erst mit meters(); ein Bestand mit unbrauchbaren Ablesungen stört weder den Kontext noch die Personentage', () => {
  // Ablesungen, die keine Liste sind (so wandelt der Lauf der abgewandelten Aufrufe einen Bestand ab). Bis jemand nach
  // den Zählern fragt, fasst sie niemand an: Der Kontext steht, die Personentage rechnen, und erst meters() stürzt ab.
  const snapshot = { ...snapshotOf(source({ units: [unit('a'), unit('b')], tenancies: [tenancy('A', 'a')] }), 2025), readings: null as unknown as SnapshotReading[] }
  const log = createLawLog()
  const ctx = buildContext(snapshot, log)
  assert.equal(ctx.persons().basis, 1095)
  assert.equal(log.values.length, 1)
  assert.throws(() => ctx.meters(), TypeError)
  // Nichts gemerkt: Die nächste Frage baut wieder und stürzt wieder ab.
  assert.throws(() => ctx.meters(), TypeError)
})

test('Kostentage bei Nutzungswechsel: Einzug und Auszug bleiben, wie sie erfasst sind, wo die Kostentage sie nicht beschneiden', () => {
  const ctx = contextOf({
    units: [
      // bis 31.03. selbstgenutzt, vom 01.04. bis 30.09. vermietet (183 Tage), danach außerhalb
      unit('mitte', { ...SELF, usageChanges: [{ from: '2025-04-01', usage: 'vermietet' }, { from: '2025-10-01', usage: 'ausgenommen' }] }),
      // bis 30.11. vermietet (334 Tage), danach selbstgenutzt
      unit('anfang', { usageChanges: [{ from: '2025-12-01', usage: 'eigen' }] }),
      // erst ab 01.02. vermietet (334 Tage)
      unit('ende', { ...SELF, usageChanges: [{ from: '2025-02-01', usage: 'vermietet' }] }),
    ],
    tenancies: [
      tenancy('lang', 'mitte', { start: '2024-01-01', end: '2026-03-31' }),
      tenancy('innen', 'mitte', { start: '2025-05-01', end: '2025-08-31' }),
      tenancy('genau', 'mitte', { start: '2025-04-01', end: '2025-09-30' }),
      tenancy('alt', 'anfang', { start: '2020-01-01', end: null }),
      tenancy('offen', 'ende', { start: '2020-01-01', end: '2026-06-30' }),
      // Ein Einzug an einem Tag, den es nicht gibt (alter Bestand): Die Zeitlogik liest den 30.02. als 02.03.
      tenancy('unmoeglich', 'anfang', { start: '2025-02-30', end: '2025-06-30' }),
    ],
  })
  assert.deepEqual(ctx.tenancies.cost.map((t) => [t.id, t.start, t.end, t.days]), [
    // vorn und hinten beschnitten
    ['lang', '2025-04-01', '2025-09-30', 183],
    // ganz in der vermieteten Zeit, und genau so lang wie sie: nichts ändert sich
    ['innen', '2025-05-01', '2025-08-31', 123],
    ['genau', '2025-04-01', '2025-09-30', 183],
    // Die Kostentage beginnen mit dem Zeitraum: Der Einzug von 2020 bleibt stehen. Hinten beschnitten.
    ['alt', '2020-01-01', '2025-11-30', 334],
    // Die Kostentage reichen bis zum Ende des Zeitraums: Der Auszug im Folgejahr bleibt stehen. Vorn beschnitten.
    ['offen', '2025-02-01', '2026-06-30', 334],
    // Erfasst ist der 30.02., gerechnet wird ab dem 02.03. (121 Tage bis 30.06.): Als Einzug gilt dann der gelesene Tag.
    ['unmoeglich', '2025-03-02', '2025-06-30', 121],
  ])
})

test('Bewohnt und Garage in einer Einheit außerhalb der Abrechnungseinheit: ohne Wechsel zählt jedes Mietverhältnis dort, auch ohne Kostentage', () => {
  const ctx = contextOf({
    units: [unit('bewohnt', { ...OUTSIDE, areaM2: 0 }), unit('garage', { ...OUTSIDE, areaM2: 0 }), unit('leer', { ...OUTSIDE, areaM2: 0 })],
    tenancies: [tenancy('B', 'bewohnt'), tenancy('G', 'garage', { persons: 0 })],
  })
  const [dwelling, garage, empty] = ctx.units.all
  assert.ok(dwelling && garage && empty)
  assert.deepEqual(ctx.tenancies.cost, [])
  assert.deepEqual([ctx.isDwelling(dwelling), ctx.presumedGarage(dwelling)], [true, false])
  assert.deepEqual([ctx.isDwelling(garage), ctx.presumedGarage(garage)], [false, true])
  // Ohne Mietverhältnis weder Wohnung noch Garage.
  assert.deepEqual([ctx.isDwelling(empty), ctx.presumedGarage(empty)], [false, false])
})

test('Nötige Tage eines Zählers: Ohne Wechsel zählt das Kennzeichen der gefragten Einheit, auch wenn eine zweite dieselbe Kennung trägt', () => {
  // Ein krummer Bestand (so wandelt der lange Lauf der abgewandelten Aufrufe ab): zwei Einheiten „z“, die erste außerhalb,
  // die zweite selbstgenutzt. Nach Kennung nachgeschlagen gilt die spätere; gefragt wird hier aber die Einheit selbst.
  const base = snapshotOf(source({ units: [unit('z', OUTSIDE), unit('y', SELF)] }), 2025)
  const [outside, self] = base.units
  assert.ok(outside && self)
  const snapshot = { ...base, units: [outside, { ...self, id: 'z' }] }
  const ctx = buildContext(snapshot, createLawLog())
  assert.deepEqual(snapshot.units.map((u) => ctx.meters().neededDays(u)), [0, 365])
})

test('Garage-artig nach der gewählten Art: Es gilt die Art am Ende des Zeitraums', () => {
  // Ohne Fläche, bis 30.06. Wohnung, ab 01.07. Stellplatz; vermietet mit zwei Personen (die Vermutung allein sagte: keine Garage).
  const settle = (kindChanges: SnapshotUnit['kindChanges']) => computeSettlement(snapshotOf(source({
    units: [unit('a'), unit('p', { areaM2: 0, kind: 'wohnung', kindChanges })], tenancies: [tenancy('A', 'a'), tenancy('P', 'p')],
  }), 2025))
  assert.deepEqual(settle([{ from: '2025-07-01', kind: 'stellplatz' }]).garageLikeUnitIds, ['p'])
  assert.deepEqual(settle([]).garageLikeUnitIds, [])
})
