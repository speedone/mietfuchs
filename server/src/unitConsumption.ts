// Verbrauch je Wohnung und Zählerart (#1147), für den Bericht „Verbrauch je Wohnung“. **Keine zweite Rechnung**: Der Verbrauch eines
// Zählers ist der der Zähler-Seite und des Umlageschlüssels „nach Verbrauch“ (`consumptionInPeriod`, tagesanteilig zwischen zwei
// Ablesungen), die gemeinsame Einheit die der Abrechnung (`unitScale`, `relative`), der Faktor eines Heizkostenverteilers der der eigenen
// Heizkostenabrechnung (`meterFactor`), und was als gedeckt gilt, sagt die Übersicht des Cockpits (`consumptionOverview`).
//
// - **Addiert wird nur innerhalb einer Wohnung und Zählerart** (Küche und Bad, alter und neuer Zähler). „Sonstiges“ kann Gas neben
//   Gartenwasser sein: je Zähler eine Zeile. Ebenso, wo sich Einheiten nicht umrechnen lassen oder einem Heizkostenverteiler Skala oder
//   Faktor fehlt.
// - **Nichts wird hochgerechnet.** Fehlen Tage, steht da, was gemessen ist, und `full` ist falsch.
// - Beide Zeiträume haben dieselbe Einheit, sonst verglichen MWh sich mit kWh.
import { dayAfter, dayBefore } from '../../shared/time/day.ts'
import { unitKey, unitLabel, unitScale, type UnitScale } from '../../shared/meterUnits.ts'
import { periodDays } from '../../shared/period.ts'
import type { BillingPeriod, ConsumptionProblem, ConsumptionValue, MeterExchange, MeterType, UnitConsumptionReport, UnitConsumptionRow, UnitConsumptionTenant } from '../../shared/types.ts'
import { compareText } from './apportion.ts'
import { consumptionOverview, READING_EDGE_DAYS, readingSlackDays, type ConsumptionOverviewRow } from './calc.ts'
import { consumptionInPeriod, coveredDays, meterSegments, unitCoveredDays } from './kernel/readings.ts'
import { readingsUsedFor } from './calibration.ts'
import { readingsByMeter } from './kernel/readings.ts'
import { meterFactor, ratingOf } from './hca.ts'
import type { Snapshot, SnapshotMeter, SnapshotReading } from './snapshot.ts'

type Span = Pick<BillingPeriod, 'from' | 'to'>
type Group = { place: UnitConsumptionRow['place']; unitId: string | null; type: MeterType; meters: SnapshotMeter[] }

const TYPE_ORDER: readonly MeterType[] = ['kaltwasser', 'warmwasser', 'waerme', 'hkv', 'strom', 'sonstig']
const PLACE_ORDER: readonly UnitConsumptionRow['place'][] = ['unit', 'house', 'common', 'plant']
const PROBLEMS: Record<string, ConsumptionProblem['kind']> = { 'meter.negative': 'negative', 'meter.replacement-without-end': 'replacement', 'meter.same-day': 'sameDay', 'meter.reading-future': 'future' }
const nameOf = (m: SnapshotMeter): string => m.name || 'ohne Namen'
const placeOf = (m: SnapshotMeter): UnitConsumptionRow['place'] => (m.unitId ? 'unit' : (m.heatingPlantId ?? null) !== null ? 'plant' : m.scope === 'common' ? 'common' : 'house')

export function unitConsumption(snapshot: Snapshot, options: { asOf?: string } = {}): UnitConsumptionReport {
  const { period, previousPeriod: previous } = snapshot
  const byMeter = readingsByMeter(snapshot.readings)
  const readingsOf = (m: SnapshotMeter): SnapshotReading[] => byMeter(m.id)
  const overviewOf = (p: BillingPeriod): Map<string, ConsumptionOverviewRow> => new Map(consumptionOverview({ ...snapshot, period: p }, options).map((r) => [r.meterId, r]))
  const overviews = { current: overviewOf(period), previous: overviewOf(previous) }
  const measures = (m: SnapshotMeter, p: Span): boolean => coveredDays(readingsOf(m), p.from, p.to) > 0
  const contributes = (m: SnapshotMeter): boolean => measures(m, period) || measures(m, previous)

  // Eine Einheit je Zählerart für Wohnungen und Hauptzähler, wie in der Abrechnung nur nach den Zählern, die etwas beitragen
  const scales = new Map<MeterType, UnitScale>()
  for (const type of TYPE_ORDER) scales.set(type, unitScale(snapshot.meters.filter((m) => m.type === type && (placeOf(m) === 'unit' || placeOf(m) === 'house') && contributes(m)), 'relative'))

  const groups = new Map<string, Group>()
  for (const m of snapshot.meters) {
    const place = placeOf(m)
    const alone = m.type === 'sonstig' || place === 'common' || place === 'plant'
    const key = `${place}|${m.unitId ?? ''}|${m.type}${alone ? `|${m.id}` : ''}`
    const group = groups.get(key)
    if (group) group.meters.push(m)
    else groups.set(key, { place, unitId: m.unitId ?? null, type: m.type, meters: [m] })
  }
  const separable = (g: Group): boolean => {
    const ms = g.meters.filter(contributes)
    if (g.type === 'hkv') return ms.some((m) => !ratingOf(m).ok)
    return scales.get(g.type)?.problem != null && new Set(ms.map((m) => unitKey(m.type, m.unit))).size > 1
  }
  const split = [...groups].flatMap(([key, g]): [string, Group][] => (g.meters.length > 1 && separable(g) ? g.meters.map((m) => [`${key}|${m.id}`, { ...g, meters: [m] }]) : [[key, g]]))

  const rows = split.flatMap(([key, g]): UnitConsumptionRow[] => {
    const scale = g.place === 'unit' || g.place === 'house' ? scales.get(g.type) : undefined
    const rated = g.type === 'hkv' && g.meters.every((m) => ratingOf(m).ok)
    const factorOf = (m: SnapshotMeter): number => (g.type === 'hkv' ? meterFactor(m) : scale?.factorOf(m.id) ?? 1)
    const use = (span: Span): number | null => {
      const ms = g.meters.filter((m) => measures(m, span))
      return ms.length === 0 ? null : ms.reduce((a, m) => a + consumptionInPeriod(readingsOf(m), span.from, span.to) * factorOf(m), 0)
    }
    const valueOf = (p: BillingPeriod, overview: ReadonlyMap<string, ConsumptionOverviewRow>): ConsumptionValue => {
      // Vor dem Einbau und nach dem Tausch gehört ein Zähler nicht zum Zeitraum; das weiß die Übersicht (`periodCovered`)
      const own = g.meters.filter((m) => measures(m, p) || overview.get(m.id)?.periodCovered === false)
      const measuring = own.filter((m) => measures(m, p))
      const unread = own.filter((m) => !measures(m, p))
      const days = periodDays(p)
      // Der Bericht zählt jedes angelegte Gerät: Eines, das noch nichts gemessen hat oder erst später misst, ohne ein anderes abzulösen, macht
      // die Messung unvollständig. Die Abrechnung lässt ein solches weg (#1471).
      const datesOf = (m: SnapshotMeter): string[] => readingsOf(m).map((r) => r.date).sort(compareText)
      const waiting = unread.some((m) => {
        const [first, second] = datesOf(m)
        return first === undefined || second === undefined || (compareText(first, p.to) >= 0 && !measuring.some((x) => compareText(datesOf(x).at(-1) ?? first, first) <= 0))
      })
      const covered = measuring.length === 0 || waiting ? 0 : unitCoveredDays(own.map(readingsOf), p.from, p.to, g.place === 'house' ? 'main' : null)
      const problems = measuring.flatMap((m): ConsumptionProblem[] => {
        // Nur aus den Ablesungen dieses Zeitraums: Ein alter Rücksprung sagt über ihn nichts
        const codes = [...meterSegments(readingsUsedFor(readingsOf(m), p)).notices.map((n) => n.code), ...(overview.get(m.id)?.notices ?? []).map((n) => n.code).filter((c) => c === 'meter.reading-future')]
        return [...new Set(codes)].flatMap((c) => { const kind = PROBLEMS[c]; return kind ? [{ kind, meter: nameOf(m) }] : [] })
      })
      const rowOf = (m: SnapshotMeter): ConsumptionOverviewRow | undefined => overview.get(m.id)
      const gaps = measuring.flatMap((m) => { const gap = rowOf(m)?.periodGap; return gap ? [{ meter: nameOf(m), from: gap.from, to: gap.to }] : [] })
      const spans = new Map(measuring.flatMap((m) => rowOf(m)?.periodSlack ?? []).map((s) => [`${s.from}|${s.to}`, { from: s.from, to: s.to }]))
      const edges = new Map(measuring.flatMap((m) => interpolatedAt(readingsOf(m), p)).map((e) => [`${e.day}|${e.before}|${e.after}`, e]))
      return {
        value: use(p), coveredDays: Math.min(covered, days), periodDays: days,
        full: measuring.length > 0 && unread.length === 0 && gaps.length === 0 && covered >= days - readingSlackDays(days) && !problems.some((x) => x.kind !== 'future'),
        gaps, slack: [...spans.values()], interpolated: [...edges.values()], problems,
        unread: unread.map((m) => ({ meter: nameOf(m), last: rowOf(m)?.lastReadingOn ?? null, readings: readingsOf(m).length })),
        estimated: [...new Set(measuring.flatMap((m) => readingsUsedFor(readingsOf(m), p).filter((r) => r.estimated === true).map((r) => r.date)))].sort(compareText),
      }
    }
    const current = valueOf(period, overviews.current)
    const before = valueOf(previous, overviews.previous)
    // In keinem der beiden Zeiträume im Haus: ein Gerät von früher
    if (current.value === null && before.value === null && current.unread.length === 0) return []
    const own = g.meters.filter((m) => measures(m, period))
    const tenants = g.place !== 'unit' ? [] : snapshot.tenancies
      .filter((t) => t.unitId === g.unitId && compareText(t.start, period.to) <= 0 && (t.end === null || compareText(t.end, period.from) >= 0))
      .sort((a, b) => compareText(a.start, b.start) || compareText(a.id, b.id))
      .map((t): UnitConsumptionTenant => {
        const from = compareText(t.start, period.from) > 0 ? t.start : period.from
        const to = t.end !== null && compareText(t.end, period.to) < 0 ? t.end : period.to
        const readOn = (day: string): boolean => own.every((m) => readingsOf(m).some((r) => r.date === day) || !measures(m, { from: day, to: day }) || !measures(m, { from: dayAfter(day), to: dayAfter(day) }))
        return { tenancyId: t.id, tenantName: t.tenantName, from, to, value: use({ from, to }), measured: (from === period.from || readOn(dayBefore(from))) && (to === period.to || readOn(to)) }
      })
    // Ein Gerät mit eigener Zeile, dessen Nachfolger als neuer Zähler angelegt ist und am selben Tag anschließt („bis
    // zum Tausch am …“) oder mit dem Abstand, den auch die Übersicht lässt (`gap`: „bis zur letzten Ablesung am …“).
    const [device] = g.meters.length === 1 ? g.meters : []
    const exchanged = (old: SnapshotMeter, next: SnapshotMeter, side: 'end' | 'start'): MeterExchange | null => {
      if (old.id === next.id || old.type !== next.type || placeOf(old) !== placeOf(next) || (old.unitId ?? null) !== (next.unitId ?? null) || (old.heatingPlantId ?? null) !== (next.heatingPlantId ?? null) || (old.heatingRole ?? null) !== (next.heatingRole ?? null) || unitKey(old.type, old.unit) !== unitKey(next.type, next.unit)) return null
      const end = readingsOf(old).map((r) => r.date).sort(compareText).at(-1)
      const dates = readingsOf(next).map((r) => r.date).sort(compareText)
      const first = dates[0]
      if (end === undefined || first === undefined || compareText(first, end) < 0) return null
      if (first === end) return dates.at(-1) !== end ? { day: end, gap: false } : null
      return periodDays({ from: dayAfter(end), to: first }) <= READING_EDGE_DAYS ? { day: side === 'end' ? end : first, gap: true } : null
    }
    const swap = (f: (m: SnapshotMeter, other: SnapshotMeter) => MeterExchange | null): MeterExchange | null => {
      const found = device ? snapshot.meters.flatMap((o) => f(device, o) ?? []) : []
      return found.find((x) => !x.gap) ?? found[0] ?? null
    }
    const labelled = g.meters.find((m) => (m.unit ?? '').trim() !== '')
    const unit = g.type === 'hkv' ? 'Einheiten' : scale && scale.problem === null ? scale.unit : labelled ? unitLabel(labelled.type, labelled.unit) : ''
    return [{
      key, place: g.place, unitId: g.unitId, type: g.type, meters: g.meters.map((m) => ({ id: m.id, name: nameOf(m) })), unit, rated,
      replacedOn: swap((m, o) => exchanged(m, o, 'end')), replacesSince: swap((m, o) => exchanged(o, m, 'start')), current, previous: before, tenants,
    }]
  })
  const unitAt = new Map(snapshot.units.map((u, i) => [u.id, i]))
  const rank = (r: UnitConsumptionRow): number[] => [PLACE_ORDER.indexOf(r.place), r.unitId === null ? 0 : unitAt.get(r.unitId) ?? unitAt.size, TYPE_ORDER.indexOf(r.type)]
  return { period, previous, rows: rows.map((r) => ({ r, at: rank(r) })).sort((a, b) => a.at.reduce((d, x, i) => d || x - (b.at[i] ?? 0), 0)).map((x) => x.r) }
}

// Liegt an einer Grenze des Zeitraums keine Ablesung, aber je eine davor und danach, ist der Stand dort gerechnet
function interpolatedAt(readings: SnapshotReading[], p: Span): ConsumptionValue['interpolated'] {
  const dates = readings.map((r) => r.date).sort(compareText)
  return [dayBefore(p.from), p.to].flatMap((day) => {
    const before = dates.filter((d) => compareText(d, day) <= 0).at(-1)
    const after = dates.find((d) => compareText(d, day) > 0)
    const next = dayAfter(day)
    return before === undefined || after === undefined || before === day || coveredDays(readings, day, day) === 0 || coveredDays(readings, next, next) === 0 ? [] : [{ day, before, after }]
  })
}
