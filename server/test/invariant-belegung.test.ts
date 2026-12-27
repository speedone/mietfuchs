// Invariante zur Belegung (#1345, kernel/occupancy.ts): Über zufällige Bestände ergibt `occupancyOf` dasselbe wie jede Stelle,
// die heute für sich entscheidet, wer eine Einheit an einem Tag nutzt: Mietverhältnisse und Kostentage des Kontexts,
// Konflikte mit der Nutzung, Leerstand beim Personenschlüssel, „bewohnt“ und die nötigen Tage der Zähler, Kostentage und
// leere Tage der Besitzzeit, Überschneidungen. **Wo eine Stelle heute anders fragt, steht der Unterschied unten als
// eigener Fall**, mit dem, was jede Seite ergibt; angeglichen ist nichts.
// Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLawLog } from '../../shared/law/register.ts'
import { addDays, dayNumber } from '../../shared/time/day.ts'
import { days as spanDays, union, type Span } from '../../shared/time/span.ts'
import { tenancyOverlaps, commonPeriod } from '../../shared/tenancyOverlap.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { boundsIn, buildContext } from '../src/kernel/context.ts'
import { conflictOf, daysOf, heldDays, holdersOf, livedSpans, occupancyOf, type UnitOccupancy } from '../src/kernel/occupancy.ts'
import { costDays, vacantRanges } from '../src/ownedWindow.ts'
import { snapshotOf, type Snapshot, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { distributionStock, roomStock } from '../testing/distributionStocks.ts'
import { makeRng } from '../testing/taxStock.ts'

const SEEDS = Number(process.env.INV_TO ?? 150)
const USAGES: readonly UnitUsage[] = ['vermietet', 'eigen', 'ausgenommen']

// Ein Bestand der Verteilung, dazu mit festem Startwert verschoben: Nutzungswechsel im und um den Zeitraum, Mietverhältnisse
// in Einheiten jeder Nutzung, Nachmieter mit und ohne Überschneidung, Lücken.
function shaken(base: Snapshot, seed: number): Snapshot {
  const rnd = makeRng(seed * 31 + 1345)
  const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
  const chance = (p: number): boolean => rnd() < p
  const { from, to } = base.period
  const dayIn = (): string => addDays(from, int(-40, dayNumber(to) - dayNumber(from) + 40))
  const units: SnapshotUnit[] = base.units.map((u) => {
    if (!chance(0.5)) return u
    const changes = [...new Set(Array.from({ length: int(1, 3) }, dayIn))].sort().map((day) => ({ from: day, usage: USAGES[int(0, 2)] ?? 'vermietet' }))
    return { ...u, usageChanges: changes }
  })
  const tenancies: SnapshotTenancy[] = base.tenancies.flatMap((t, i) => {
    if (!chance(0.6)) return [t]
    const start = chance(0.5) ? t.start : dayIn()
    const end = chance(0.4) ? (chance(0.2) ? '' : null) : addDays(start, int(0, 500))
    const moved = { ...t, start, end }
    if (end === null || end === '' || !chance(0.6)) return [moved]
    // Nachmieter: vor dem Auszug (Überschneidung), am Tag danach oder mit Lücke.
    return [moved, { ...t, id: `${t.id}-nach-${i}`, tenantName: `${t.tenantName} danach`, start: addDays(end, int(-30, 30)), end: chance(0.5) ? null : addDays(end, int(31, 300)) }]
  })
  return { ...base, units, tenancies }
}
const snapshots = (seed: number): Snapshot[] => {
  const bases = [distributionStock(seed).snapshot, roomStock(seed).snapshot]
  return [...bases, ...bases.map((s, i) => shaken(s, seed * 2 + i))]
}
const occupancyIn = (s: Snapshot): ReadonlyMap<string, UnitOccupancy> => occupancyOf({ period: s.period, units: s.units, tenancies: s.tenancies }).byUnit
const text = (spans: readonly Span[]): string => spans.map((x) => `${x.from}..${x.to}`).join(' ')

test('Belegung gleich dem Kontext der Abrechnung: Mietverhältnisse, Kostentage, Konflikte, Leerstand, Zähler', () => {
  const seen = { units: 0, phased: 0, stays: 0, cut: 0, noCost: 0, conflicts: 0, vacancies: 0, overlaps: 0, outsideWithTenancy: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const [k, snapshot] of snapshots(seed).entries()) {
      const where = `Startwert ${seed}, Bestand ${k}`
      const ctx = buildContext(snapshot, createLawLog())
      const occupancy = occupancyIn(snapshot)
      const period: Span = { from: snapshot.period.from, to: snapshot.period.to }
      assert.deepEqual([...occupancy.keys()], snapshot.units.map((u) => u.id), where)
      const stays = [...occupancy.values()].flatMap((o) => o.stays.map((stay) => ({ o, stay })))
      seen.units += occupancy.size
      seen.stays += stays.length

      // Mietverhältnisse im Zeitraum, mit ihren Tagen
      assert.deepEqual(new Map(stays.map(({ stay }) => [stay.tenancy.id, spanDays(stay.own)])), new Map(ctx.tenancies.inPeriod.map((t) => [t.id, t.days])), `${where}: Mietverhältnisse im Zeitraum`)
      // Kostentage: welche Mietverhältnisse Kosten tragen, an welchen Tagen
      const costNow = new Map(ctx.tenancies.cost.map((t) => [t.id, { span: boundsIn(t, period), days: t.days }]))
      const costThen = new Map(stays.flatMap(({ stay }) => (stay.cost ? [[stay.tenancy.id, { span: stay.cost, days: spanDays(stay.cost) }] as const] : [])))
      assert.deepEqual(costThen, costNow, `${where}: Kostentage`)
      assert.deepEqual(ctx.tenancies.part.map((t) => t.id).sort(), [...costThen.keys()].sort(), `${where}: Mietverhältnisse mit Abrechnung`)
      seen.cut += stays.filter(({ stay }) => stay.cost !== null && spanDays(stay.cost) < spanDays(stay.own)).length
      seen.noCost += stays.filter(({ stay }) => stay.cost === null).length

      for (const o of occupancy.values()) {
        const u = ctx.units.byId.get(o.unitId) ?? assert.fail(`${where}: Einheit ${o.unitId} fehlt im Kontext`)
        const usage = ctx.units.usageIn(u)
        const at = `${where}, Einheit ${o.unitId}`
        if (usage.phased) seen.phased++
        // Nutzung: dieselben Abschnitte, dieselben Tage
        assert.deepEqual(o.usage, usage.spans, `${at}: Nutzung`)
        assert.deepEqual([daysOf(o.self), daysOf(o.outside)], [usage.self, usage.outside], `${at}: Tage der Eigennutzung und außerhalb`)

        // Konflikte mit der Nutzung meldet der Kontext nur bei einem Wechsel im Zeitraum (ohne Wechsel: Fall unten).
        const conflictsNow = ctx.tenancies.conflicts.filter((c) => c.t.unitId === o.unitId).map((c) => [c.t.id, c.days, c.later])
        const conflictsThen = o.stays.flatMap((s) => { const c = conflictOf(s); return c.notRented + c.later > 0 ? [[s.tenancy.id, c.notRented, c.later]] : [] })
        if (usage.phased) assert.deepEqual(conflictsThen, conflictsNow, `${at}: Konflikte`)
        else assert.deepEqual(conflictsNow, [], `${at}: Konflikt ohne Wechsel`)
        seen.conflicts += conflictsNow.length

        // „Bewohnt“ für die Zähler: selbstgenutzt oder irgendein Mietverhältnis im Zeitraum, auch eines, das nur daneben steht
        assert.equal(daysOf(o.self) > 0 || o.stays.length > 0, ctx.meters().occupied.has(o.unitId), `${at}: bewohnt`)
        // Nötige Tage eines Zählers: die Tage, an denen jemand wohnt (#1408), auch ohne Kostenanteil und außerhalb
        assert.equal(daysOf(livedSpans(o)), ctx.meters().neededDays(u), `${at}: nötige Tage`)
        if (usage.outside > 0 && o.stays.length > 0) seen.outsideWithTenancy++

        // Überschneidungen: dieselbe Regel wie beim Speichern, am Zeitraum geschnitten
        const overlapsNow = tenancyOverlaps(ctx.tenancies.inPeriod.filter((t) => t.unitId === o.unitId)).flatMap((x) => {
          const inside = commonPeriod({ start: x.from, end: x.to }, { start: period.from, end: period.to })
          return inside ? [{ first: x.first.id, second: x.second.id, span: { from: inside.from, to: inside.to ?? period.to } }] : []
        })
        assert.deepEqual(o.overlaps.map((x) => ({ first: x.first.id, second: x.second.id, span: x.span })), overlapsNow, `${at}: Überschneidungen`)
        seen.overlaps += o.overlaps.length

        // Halter: ohne Überschneidung jeder Tag des Zeitraums genau einmal
        const held = holdersOf(o)
        const all = held.reduce((a, h) => a + daysOf(h.spans), 0)
        assert.equal(daysOf(union(held.flatMap((h) => [...h.spans]))), ctx.days, `${at}: Die Halter decken den Zeitraum (${text(held.flatMap((h) => [...h.spans]))})`)
        // Ein leeres Ende liest die Regel der Überschneidung nicht als offen (Fall unten); dort sagt `overlaps` nichts.
        const emptyEnd = snapshot.tenancies.some((t) => t.unitId === o.unitId && t.end === '')
        if (o.overlaps.length === 0 && !emptyEnd) assert.equal(all, ctx.days, `${at}: ohne Überschneidung hält an jedem Tag genau einer`)
        else assert.ok(all >= ctx.days, at)
        assert.equal(heldDays(o) + daysOf(o.vacant), usage.rented, `${at}: Halter und Leerstand ergeben die vermieteten Tage`)
      }

      // Die Überschneidungen des Kontexts: dieselben Paare in der Reihenfolge der Meldung (über alle Einheiten nach Einzug)
      assert.deepEqual(ctx.tenancies.overlaps.map((x) => [x.first.id, x.second.id, x.from, x.to, x.inYear]),
        tenancyOverlaps(ctx.tenancies.inPeriod).flatMap((x) => {
          const inside = commonPeriod({ start: x.from, end: x.to }, { start: period.from, end: period.to })
          return inside ? [[x.first.id, x.second.id, x.from, x.to, { from: inside.from, to: inside.to ?? period.to }]] : []
        }), `${where}: Überschneidungen im Kontext`)

      // Leerstand beim Personenschlüssel: jede vermietete Wohnung der Basis mit leeren Tagen, und nur sie
      const vacanciesNow = ctx.persons().vacancies.map((v) => [v.unit.id, v.days])
      const vacanciesThen = ctx.units.basis.flatMap((u) => {
        const days = daysOf((occupancy.get(u.id) ?? assert.fail(where)).vacant)
        return u.participates && ctx.isDwelling(u) && days > 0 ? [[u.id, days]] : []
      })
      assert.deepEqual(vacanciesThen, vacanciesNow, `${where}: Leerstand`)
      seen.vacancies += vacanciesNow.length
    }
  }
  // Die Invariante prüft nur, was die Bestände auch enthalten.
  if (process.env.INV_SHOW) console.log(JSON.stringify(seen))
  for (const [what, count] of Object.entries(seen)) assert.ok(count >= (what === 'outsideWithTenancy' ? 1 : 20), `Zu wenige Fälle „${what}“: ${count} (${JSON.stringify(seen)})`)
})

test('Belegung gleich der Besitzzeit: Kostentage und leere Tage, im Zeitraum als Jahr gelesen', () => {
  let compared = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const [k, snapshot] of snapshots(seed).entries()) {
      const year: Span = { from: snapshot.period.from, to: snapshot.period.to }
      const occupancy = occupancyIn(snapshot)
      for (const u of snapshot.units) {
        const o = occupancy.get(u.id) ?? assert.fail('keine Belegung')
        const at = `Startwert ${seed}, Bestand ${k}, Einheit ${u.id}`
        const own = snapshot.tenancies.filter((t) => t.unitId === u.id)
        assert.deepEqual(new Map(o.stays.map((s) => [s.tenancy.id, s.cost])), new Map(own.flatMap((t) => (o.stays.some((s) => s.tenancy.id === t.id) ? [[t.id, costDays(t, u, year)] as const] : []))), `${at}: Kostentage`)
        // Ohne Tag im Jahr kennt auch die Besitzzeit keinen Kostentag.
        for (const t of own) if (!o.stays.some((s) => s.tenancy.id === t.id)) assert.equal(costDays(t, u, year), null, `${at}: ${t.id}`)
        assert.equal(text(union(vacantRanges(u, snapshot.tenancies, year, year))), text(o.vacant), `${at}: leere Tage`)
        compared++
      }
    }
  }
  assert.ok(compared > 500, `${compared} Einheiten`)
})

// ---------- Wo heute anders gefragt wird: je Unterschied ein Fall ----------

const YEAR: Span = { from: '2025-01-01', to: '2025-12-31' }
const tenancy = (id: string, unitId: string, over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id, unitId, tenantName: id, persons: 2, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over,
})
const unit = (id: string, over: Partial<SnapshotUnit> = {}): SnapshotUnit => ({ id, name: id, areaM2: 50, participates: true, ...over })
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({ units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s })
const both = (s: Partial<SnapshotSource>) => {
  const snapshot = snapshotOf(source(s), 2025)
  return { snapshot, ctx: buildContext(snapshot, createLawLog()), occupancy: occupancyIn(snapshot) }
}
const of = (occupancy: ReadonlyMap<string, UnitOccupancy>, id: string): UnitOccupancy => occupancy.get(id) ?? assert.fail(`keine Belegung für ${id}`)

test('Unterschied: Ein Mietverhältnis in einer ganz selbstgenutzten oder ausgenommenen Einheit ist für den Kontext kein Konflikt', () => {
  // Die Belegung nennt die Tage ohne Vermietung bei jedem Mietverhältnis. Der Kontext führt in `conflicts` nur Einheiten mit
  // Wechsel im Zeitraum; ohne Wechsel meldet die Abrechnung den Fall auf einem anderen Weg (`unrented`, #1287).
  const { ctx, occupancy } = both({ units: [unit('s', { participates: false, selfUsed: true, selfPersons: 1 })], tenancies: [tenancy('S', 's')] })
  assert.deepEqual(of(occupancy, 's').stays.map((s) => [s.cost, conflictOf(s)]), [[null, { notRented: 365, later: 0 }]])
  assert.deepEqual(ctx.tenancies.conflicts, [])
  assert.deepEqual(ctx.tenancies.cost, [])
})

test('Nötige Tage eines Zählers: wer wohnt, nicht wer hält; eine Überschneidung zählt einmal (#1408)', () => {
  // A bis 31.07., B ab 01.07. bis 31.10.: 304 Tage bewohnt, 31 davon von beiden; die Kostentage zusammen sind 335.
  const twice = both({ units: [unit('a')], tenancies: [tenancy('A', 'a', { end: '2025-07-31' }), tenancy('B', 'a', { start: '2025-07-01', end: '2025-10-31' })] })
  const o = of(twice.occupancy, 'a')
  assert.deepEqual([daysOf(livedSpans(o)), heldDays(o), o.stays.reduce((a, s) => a + (s.cost ? spanDays(s.cost) : 0), 0)], [304, 304, 335])
  assert.equal(twice.ctx.meters().neededDays(twice.ctx.units.byId.get('a') ?? assert.fail('a')), 304)
  // In einer ausgenommenen Einheit hält der Mieter nichts, wohnt aber: 212 Tage.
  const outside = both({ units: [unit('x', { participates: false })], tenancies: [tenancy('X', 'x', { end: '2025-07-31' })] })
  assert.deepEqual([daysOf(livedSpans(of(outside.occupancy, 'x'))), heldDays(of(outside.occupancy, 'x'))], [212, 0])
  assert.equal(outside.ctx.meters().neededDays(outside.ctx.units.byId.get('x') ?? assert.fail('x')), 212)
})

test('Ein leeres Ende (alter Bestand) heißt überall offen: Abrechnung, Besitzzeit, Belegung', () => {
  const u = unit('a')
  const t = tenancy('A', 'a', { start: '2025-03-01', end: '' })
  const o = of(occupancyOf({ period: YEAR, units: [u], tenancies: [t] }).byUnit, 'a')
  assert.deepEqual(o.stays.map((s) => s.cost), [{ from: '2025-03-01', to: '2025-12-31' }])
  assert.equal(buildContext(snapshotOf(source({ units: [u], tenancies: [t] }), 2025), createLawLog()).tenancies.cost[0]?.days, 306)
  assert.deepEqual(costDays(t, u, YEAR), { from: '2025-03-01', to: '2025-12-31' })
  assert.equal(text(vacantRanges(u, [t], YEAR, YEAR)), text(o.vacant))
})

test('Unterschied: Ein Mietverhältnis mit leerem Ende hält seine Tage, überschneidet sich für die Meldung aber mit keinem', () => {
  // A ohne Ende ('' aus einem alten Bestand), B ab 01.07.: Beide halten ab Juli, 184 Tage doppelt. `tenancyOverlaps`
  // (shared/tenancyOverlap.ts, auch die Rückfrage beim Speichern) kennt als offen nur `null` und findet kein Paar; die
  // Abrechnung meldet deshalb `tenancy.overlap` nicht. Hier nur festgehalten.
  const o = of(occupancyOf({ period: YEAR, units: [unit('a')], tenancies: [tenancy('A', 'a', { end: '' }), tenancy('B', 'a', { start: '2025-07-01' })] }).byUnit, 'a')
  assert.deepEqual(o.stays.map((s) => (s.cost ? spanDays(s.cost) : 0)), [365, 184])
  assert.deepEqual(o.overlaps, [])
  assert.deepEqual(tenancyOverlaps([tenancy('A', 'a', { end: null }), tenancy('B', 'a', { start: '2025-07-01' })]).length, 1)
})

test('Unterschied: Ohne die Einheit (gelöscht) trägt ein Mietverhältnis in der Besitzzeit seine ganze Zeit, in der Belegung steht es nirgends', () => {
  const t = tenancy('A', 'weg', { end: '2025-06-30' })
  assert.deepEqual(costDays(t, undefined, YEAR), { from: '2025-01-01', to: '2025-06-30' })
  assert.equal(occupancyOf({ period: YEAR, units: [], tenancies: [t] }).byUnit.size, 0)
  assert.deepEqual(buildContext(snapshotOf(source({ tenancies: [t] }), 2025), createLawLog()).tenancies.inPeriod, [])
})
