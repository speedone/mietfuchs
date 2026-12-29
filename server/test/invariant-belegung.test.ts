// Invariante zur Belegung (#1345, kernel/occupancy.ts) über zufällige Bestände, **gegen ein unabhängiges Orakel, das Tag für
// Tag zählt**: Für jeden Tag des Zeitraums liest es die Nutzung der Einheit aus ihren Kennzeichen und Wechseln, fragt jedes
// Mietverhältnis, ob es an dem Tag besteht, und bestimmt daraus Kostentage (der erste zusammenhängende vermietete Abschnitt
// in der Zeit des Mietverhältnisses), Leerstand, bewohnte Tage und Überschneidungen. Es bindet weder die Belegung noch den
// Kontext noch die Besitzzeit ein und kennt keine Spannen, nur Tage.
//
// Daran gemessen werden `occupancyOf`, der Kontext der Abrechnung (Mietverhältnisse, Kostentage samt Einzug und Auszug,
// Konflikte, Leerstand beim Personenschlüssel, nötige Tage der Zähler, Überschneidungen) und die Besitzzeit (`costDays`,
// `vacantRanges`, auch für einen Teil des Jahres). Der Kontext und die Besitzzeit lesen die Belegung; dass alle drei
// dasselbe sagen, bewiese für sich nichts. **Wo eine Stelle anders fragt, steht der Unterschied unten als eigener Fall.**
// Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLawLog } from '../../shared/law/register.ts'
import { addDays, dayNumber, dayOf } from '../../shared/time/day.ts'
import { days as spanDays, union, type Span } from '../../shared/time/span.ts'
import { tenancyOverlaps } from '../../shared/tenancyOverlap.ts'
import type { UnitUsage } from '../../shared/types.ts'
import { boundsIn, buildContext } from '../src/kernel/context.ts'
import { conflictOf, daysOf, holdersOf, livedSpans, occupancyOf, type UnitOccupancy } from '../src/kernel/occupancy.ts'
import { costDays, vacantRanges } from '../src/ownedWindow.ts'
import { snapshotOf, type Snapshot, type SnapshotSource, type SnapshotTenancy, type SnapshotUnit } from '../src/snapshot.ts'
import { distributionStock, roomStock } from '../testing/distributionStocks.ts'
import { makeRng } from '../../shared/testing/random.ts'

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

// ---------- Das Orakel: Tag für Tag ----------

type DayUnit = Pick<SnapshotUnit, 'id' | 'participates' | 'selfUsed' | 'usageChanges'>
type DayTenancy = Pick<SnapshotTenancy, 'id' | 'unitId' | 'start' | 'end'>
// Die Nutzung an einem Tag: die Angabe an der Einheit (vermietet vor selbstgenutzt, sonst ausgenommen), dann jeder Wechsel
// bis zu diesem Tag in der Reihenfolge der Tage.
function usageOn(u: DayUnit, day: string): UnitUsage {
  let usage: UnitUsage = u.participates ? 'vermietet' : u.selfUsed ? 'eigen' : 'ausgenommen'
  for (const c of [...(u.usageChanges ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))) if (c.from <= day) usage = c.usage
  return usage
}
const livesOn = (t: DayTenancy, day: string): boolean => t.start <= day && (t.end === null || t.end === '' || day <= t.end)
// Aus einer Liste von Tagen die zusammenhängenden Stücke, als Text „von..bis“.
function runs(days: readonly string[]): string {
  const out: string[] = []
  let from: string | null = null
  let last: string | null = null
  for (const d of days) {
    if (last !== null && dayNumber(d) === dayNumber(last) + 1) { last = d; continue }
    if (from !== null && last !== null) out.push(`${from}..${last}`)
    from = d
    last = d
  }
  if (from !== null && last !== null) out.push(`${from}..${last}`)
  return out.join(' ')
}
type DayStay = { id: string, own: string[], cost: string[], rented: number }
type DayOccupancy = { usage: Record<UnitUsage, string[]>, stays: DayStay[], vacant: string[], lived: string[], held: number }
function oracle(u: DayUnit, tenancies: readonly DayTenancy[], period: Span): DayOccupancy {
  const days = Array.from({ length: dayNumber(period.to) - dayNumber(period.from) + 1 }, (_, k) => dayOf(dayNumber(period.from) + k))
  const usageOf = new Map(days.map((d) => [d, usageOn(u, d)]))
  const stays = tenancies.filter((t) => t.unitId === u.id).flatMap((t): DayStay[] => {
    const own = days.filter((d) => livesOn(t, d))
    if (own.length === 0) return []
    // Kostentage: vom ersten vermieteten Tag des Mietverhältnisses an, solange die Einheit ohne Unterbrechung vermietet ist.
    const cost: string[] = []
    for (const d of own) {
      if (usageOf.get(d) === 'vermietet') cost.push(d)
      else if (cost.length > 0) break
    }
    return [{ id: t.id, own, cost, rented: own.filter((d) => usageOf.get(d) === 'vermietet').length }]
  })
  const held = new Set(stays.flatMap((s) => s.cost))
  const of = (k: UnitUsage): string[] => days.filter((d) => usageOf.get(d) === k)
  return {
    usage: { vermietet: of('vermietet'), eigen: of('eigen'), ausgenommen: of('ausgenommen') }, stays, held: held.size,
    vacant: of('vermietet').filter((d) => !held.has(d)),
    lived: days.filter((d) => usageOf.get(d) === 'eigen' || stays.some((s) => s.own.includes(d))),
  }
}
// Die Tage, an denen zwei Mietverhältnisse derselben Einheit beide bestehen, je Paar; das früher eingezogene zuerst.
function overlapDays(tenancies: readonly DayTenancy[], period: Span): Map<string, number> {
  const days = Array.from({ length: dayNumber(period.to) - dayNumber(period.from) + 1 }, (_, k) => dayOf(dayNumber(period.from) + k))
  const out = new Map<string, number>()
  for (const a of tenancies) for (const b of tenancies) {
    if (a === b || a.unitId !== b.unitId || !(a.start < b.start || (a.start === b.start && a.id < b.id))) continue
    const both = days.filter((d) => livesOn(a, d) && livesOn(b, d)).length
    if (both > 0) out.set(`${a.id}+${b.id}`, both)
  }
  return out
}

test('Belegung und Kontext der Abrechnung gegen das Orakel: Nutzung, Aufenthalte, Kostentage, Leerstand, Konflikte, Zähler, Überschneidungen', () => {
  const seen = { units: 0, phased: 0, stays: 0, cut: 0, noCost: 0, conflicts: 0, vacancies: 0, overlaps: 0, outsideWithTenancy: 0 }
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const [k, snapshot] of snapshots(seed).entries()) {
      const where = `Startwert ${seed}, Bestand ${k}`
      const ctx = buildContext(snapshot, createLawLog())
      const occupancy = occupancyIn(snapshot)
      const period: Span = { from: snapshot.period.from, to: snapshot.period.to }
      const emptyEnd = (unitId: string): boolean => snapshot.tenancies.some((t) => t.unitId === unitId && t.end === '')
      assert.deepEqual([...occupancy.keys()], snapshot.units.map((u) => u.id), where)
      const expected = new Map(snapshot.units.map((u) => [u.id, oracle(u, snapshot.tenancies, period)]))
      const allStays = [...expected.values()].flatMap((x) => x.stays)
      seen.units += occupancy.size

      // Der Kontext: Mietverhältnisse im Zeitraum mit ihren Tagen, in der Reihenfolge des Bestands
      assert.deepEqual(ctx.tenancies.inPeriod.map((t) => [t.id, t.days]), snapshot.tenancies.flatMap((t) => { const s = expected.get(t.unitId)?.stays.find((x) => x.id === t.id); return s ? [[t.id, s.own.length]] : [] }), `${where}: Mietverhältnisse im Zeitraum`)
      // Kostentage im Kontext: wer Kosten trägt, an welchen Tagen; Einzug und Auszug bleiben, wo nichts beschnitten wird
      assert.deepEqual(new Map(ctx.tenancies.cost.map((t) => [t.id, [text([boundsIn(t, period)]), t.days]])), new Map(allStays.flatMap((s) => (s.cost.length > 0 ? [[s.id, [runs(s.cost), s.cost.length]] as const] : []))), `${where}: Kostentage im Kontext`)
      for (const t of ctx.tenancies.cost) {
        const raw = snapshot.tenancies.find((x) => x.id === t.id) ?? assert.fail(where)
        const s = allStays.find((x) => x.id === t.id) ?? assert.fail(where)
        assert.equal(t.start, s.cost[0] === s.own[0] ? raw.start : s.cost[0], `${where}: Einzug von ${t.id}`)
        assert.equal(t.end, s.cost.at(-1) === s.own.at(-1) ? raw.end : s.cost.at(-1), `${where}: Auszug von ${t.id}`)
      }
      assert.deepEqual(ctx.tenancies.part.map((t) => t.id).sort(), allStays.filter((s) => s.cost.length > 0).map((s) => s.id).sort(), `${where}: Mietverhältnisse mit Abrechnung`)
      // Überschneidungen im Kontext: dieselben Paare mit denselben Tagen im Zeitraum (ein leeres Ende: Fall unten)
      if (!snapshot.tenancies.some((t) => t.end === '')) {
        assert.deepEqual(new Map(ctx.tenancies.overlaps.map((x) => [`${x.first.id}+${x.second.id}`, spanDays(x.inYear)])), overlapDays(snapshot.tenancies.filter((t) => expected.has(t.unitId)), period), `${where}: Überschneidungen`)
      }
      seen.overlaps += ctx.tenancies.overlaps.length

      for (const o of occupancy.values()) {
        const u = ctx.units.byId.get(o.unitId) ?? assert.fail(`${where}: Einheit ${o.unitId} fehlt im Kontext`)
        const e = expected.get(o.unitId) ?? assert.fail(where)
        const usage = ctx.units.usageIn(u)
        const at = `${where}, Einheit ${o.unitId}`
        if (usage.phased) seen.phased++
        seen.stays += e.stays.length
        seen.cut += e.stays.filter((s) => s.cost.length > 0 && s.cost.length < s.own.length).length
        seen.noCost += e.stays.filter((s) => s.cost.length === 0).length

        // Nutzung
        assert.deepEqual(o.usage.map((x) => `${x.usage} ${x.from}..${x.to}`).join(' | '), (['vermietet', 'eigen', 'ausgenommen'] as const).flatMap((kind) => runs(e.usage[kind]).split(' ').filter((r) => r !== '').map((r) => ({ kind, r }))).sort((a, b) => (a.r < b.r ? -1 : 1)).map((x) => `${x.kind} ${x.r}`).join(' | '), `${at}: Nutzung`)
        assert.deepEqual([usage.rented, usage.self, usage.outside], [e.usage.vermietet.length, e.usage.eigen.length, e.usage.ausgenommen.length], `${at}: Tage je Nutzung im Kontext`)
        assert.deepEqual([text(o.self), text(o.outside)], [runs(e.usage.eigen), runs(e.usage.ausgenommen)], `${at}: Eigennutzung und außerhalb`)
        // Aufenthalte: Tage, Kostentage, Tage in vermieteter Zeit
        assert.deepEqual(o.stays.map((s) => [s.tenancy.id, text([s.own]), s.cost ? text([s.cost]) : '', s.rentedDays]), e.stays.map((s) => [s.id, runs(s.own), runs(s.cost), s.rented]), `${at}: Aufenthalte`)
        // Leerstand
        assert.equal(text(o.vacant), runs(e.vacant), `${at}: Leerstand`)

        // Konflikte mit der Nutzung: Der Kontext meldet sie nur bei einem Wechsel im Zeitraum (ohne Wechsel: Fall unten).
        const conflictsNow = ctx.tenancies.conflicts.filter((c) => c.t.unitId === o.unitId).map((c) => [c.t.id, c.days, c.later])
        const conflictsThen = e.stays.flatMap((s) => (s.own.length > s.cost.length ? [[s.id, s.own.length - s.rented, s.rented - s.cost.length]] : []))
        if (usage.phased) assert.deepEqual(conflictsNow, conflictsThen, `${at}: Konflikte`)
        else assert.deepEqual(conflictsNow, [], `${at}: Konflikt ohne Wechsel`)
        assert.deepEqual(o.stays.map((s) => conflictOf(s)), e.stays.map((s) => ({ notRented: s.own.length - s.rented, later: s.rented - s.cost.length })), `${at}: Konflikte der Belegung`)
        seen.conflicts += conflictsNow.length

        // „Bewohnt“ für die Zähler und die nötigen Tage: wer wohnt, auch ohne Kostenanteil und außerhalb (#1408)
        assert.equal(ctx.meters().occupied.has(o.unitId), e.usage.eigen.length > 0 || e.stays.length > 0, `${at}: bewohnt`)
        // Gefragt mit der Einheit des Kontexts (Kennzeichen des Zeitraums); mit der des Bestands: Fall unten.
        assert.equal(ctx.meters().neededDays(u), e.lived.length, `${at}: nötige Tage`)
        assert.equal(daysOf(livedSpans(o)), e.lived.length, `${at}: bewohnte Tage der Belegung`)
        if (usage.outside > 0 && e.stays.length > 0) seen.outsideWithTenancy++

        // Halter: Sie decken den Zeitraum, und ohne Überschneidung hält an jedem Tag genau einer.
        const held = holdersOf(o)
        const all = held.reduce((a, h) => a + daysOf(h.spans), 0)
        assert.equal(daysOf(union(held.flatMap((h) => [...h.spans]))), ctx.days, `${at}: Die Halter decken den Zeitraum`)
        assert.equal(all, ctx.days + e.stays.reduce((a, s) => a + s.cost.length, 0) - e.held, `${at}: Tage aller Halter (Überschneidungen zählen bei jedem Mietverhältnis)`)
        // Überschneidungen der Einheit: genau dann keine, wenn keine zwei Mietverhältnisse einen Tag gemeinsam haben (ein leeres Ende: Fall unten)
        if (!emptyEnd(o.unitId)) assert.equal(o.overlaps.length === 0, e.stays.every((s, n) => e.stays.every((x, m) => n === m || !s.own.some((d) => x.own.includes(d)))), `${at}: Überschneidungen der Einheit`)
      }

      // Leerstand beim Personenschlüssel: jede vermietete Wohnung der Basis mit leeren Tagen, und nur sie
      const vacanciesNow = ctx.persons().vacancies.map((v) => [v.unit.id, v.days])
      const vacanciesThen = ctx.units.basis.flatMap((u) => {
        const days = (expected.get(u.id) ?? assert.fail(where)).vacant.length
        return u.participates && ctx.isDwelling(u) && days > 0 ? [[u.id, days]] : []
      })
      assert.deepEqual(vacanciesNow, vacanciesThen, `${where}: Leerstand beim Personenschlüssel`)
      seen.vacancies += vacanciesNow.length
    }
  }
  // Die Invariante prüft nur, was die Bestände auch enthalten.
  if (process.env.INV_SHOW) console.log(JSON.stringify(seen))
  for (const [what, count] of Object.entries(seen)) assert.ok(count >= 20, `Zu wenige Fälle „${what}“: ${count} (${JSON.stringify(seen)})`)
})

test('Besitzzeit gegen das Orakel: Kostentage und leere Tage des Jahres, auch für die erste und die zweite Hälfte gefragt', () => {
  let compared = 0
  let partly = 0
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const [k, snapshot] of snapshots(seed).entries()) {
      const year: Span = { from: snapshot.period.from, to: snapshot.period.to }
      // Zwei Teile des Jahres, wie die Besitzzeit bei Kauf oder Verkauf fragt
      const middle = addDays(year.from, Math.floor((dayNumber(year.to) - dayNumber(year.from)) / 2))
      const parts: Span[] = [{ from: year.from, to: middle }, { from: addDays(middle, 1), to: year.to }]
      for (const u of snapshot.units) {
        const e = oracle(u, snapshot.tenancies, year)
        const at = `Startwert ${seed}, Bestand ${k}, Einheit ${u.id}`
        for (const t of snapshot.tenancies.filter((x) => x.unitId === u.id)) {
          const days = costDays(t, u, year)
          assert.equal(days ? text([days]) : '', runs(e.stays.find((s) => s.id === t.id)?.cost ?? []), `${at}: Kostentage von ${t.id}`)
        }
        assert.equal(text(union(vacantRanges(u, snapshot.tenancies, year, year))), runs(e.vacant), `${at}: leere Tage`)
        // Ein Teil des Jahres: die leeren Tage des Jahres, soweit sie in den Teil fallen. Nicht die leeren Tage einer Belegung
        // nur dieses Teils: Dort begänne ein Mietverhältnis, dessen Kostentage im ersten Teil endeten, im zweiten neu zu halten.
        for (const part of parts) {
          const inPart = e.vacant.filter((d) => part.from <= d && d <= part.to)
          assert.equal(text(union(vacantRanges(u, snapshot.tenancies, year, part))), runs(inPart), `${at}: leere Tage in ${part.from}..${part.to}`)
          if (runs(inPart) !== runs(oracle(u, snapshot.tenancies, part).vacant)) partly++
        }
        compared++
      }
    }
  }
  assert.ok(compared > 500, `${compared} Einheiten`)
  assert.ok(partly >= 20, `Zu wenige Einheiten, bei denen der Teil des Jahres anders belegt wäre als das Jahr: ${partly}`)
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
  assert.deepEqual([daysOf(livedSpans(o)), daysOf(union(o.stays.flatMap((s) => s.cost ?? []))), o.stays.reduce((a, s) => a + (s.cost ? spanDays(s.cost) : 0), 0)], [304, 304, 335])
  assert.equal(twice.ctx.meters().neededDays(twice.ctx.units.byId.get('a') ?? assert.fail('a')), 304)
  // In einer ausgenommenen Einheit hält der Mieter nichts, wohnt aber: 212 Tage.
  const outside = both({ units: [unit('x', { participates: false })], tenancies: [tenancy('X', 'x', { end: '2025-07-31' })] })
  assert.deepEqual([daysOf(livedSpans(of(outside.occupancy, 'x'))), holdersOf(of(outside.occupancy, 'x')).map((h) => h.holder.kind)], [212, ['outside']])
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
