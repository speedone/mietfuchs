// Die gemeinsame Zeitlogik (shared/time, #1342) gegen die heutigen Fassungen, über Zufallswerte mit festem
// Startwert: Für jeden Tag, den es gibt, rechnet die neue Schnittstelle wie die Stelle, die sie ersetzen soll. Das ist
// der Beleg für den nächsten Schritt des Umbaus, der den Kern darauf umstellt. **Dieser Test verschwindet mit den
// alten Fassungen**; was bleibt, steht in time.test.ts. Wo zwei alte Fassungen verschieden rechnen (kein Tag der Form
// JJJJ-MM-TT, ein Tag, den es nicht gibt), hält der letzte Test fest, welcher die neue folgt.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, dayAfter, dayBefore, dayNumber, dayOf, isDay, type Day } from '../../shared/time/day.ts'
import { addMonths, daysInMonth, firstDay, lastDay, monthOf, monthsOf, shiftMonths } from '../../shared/time/month.ts'
import { clip, cut, days, daysIn, minus, timeline, union, where, type OpenSpan, type Span } from '../../shared/time/span.ts'
import { daysInMonthOf, measure, share } from '../../shared/time/measure.ts'
import { daysInYear, occupiedDays, toUTC } from '../src/calc.ts'
import { intersect } from '../src/halfSplit.ts'
import { monthFactor } from '../src/ownedWindow.ts'
import { degreeDayPermille, unionDays, unionOf } from '../../shared/degreeDays.ts'
import { dayBefore as equipmentDayBefore } from '../../shared/equipment.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { dayAfter as registerDayAfter, dayBefore as registerDayBefore, daysIn as registerDaysIn, monthEnd, onlyVersion, shiftMonths as registerShiftMonths } from '../../shared/law/register.ts'
import { monthShare, overlapDays, overlapDaysAfter } from '../../shared/monthRate.ts'
import { monthAfter as installmentMonthAfter } from '../../shared/installments.ts'
import { monthAfter } from '../../shared/occupancy.ts'
import { periodDays, periodMonths } from '../../shared/period.ts'
import { commonPeriod } from '../../shared/tenancyOverlap.ts'
import type { UnitUsage, UsageChange } from '../../shared/types.ts'
import { UNIT_USAGES, usageAt, usageDays, usageSpans } from '../../shared/unitUsage.ts'
import { monthWeights } from '../../shared/vat.ts'
import { makeRng } from '../testing/taxStock.ts'

const table = onlyVersion(hkvDegreeDays).value
const RUNS = 3000
const MS_DAY = 86400000

// Wie in time.test.ts: Fenster von gut vier Jahren, kurze und lange Spannen, offene Enden. Dazu Fenster um jede Art
// von Jahrhundertwechsel: 1900 und 2100 ohne Schalttag, 2000 und 2400 mit, und eines ganz ohne Schaltjahr.
const WINDOW = 1600
const WINDOWS = ['2023-11-01', '1897-06-01', '1998-03-01', '2097-01-01', '2398-09-01', '2101-02-01'].map(dayNumber)
function randoms(seed: number) {
  const rnd = makeRng(seed)
  const int = (max: number): number => Math.floor(rnd() * (max + 1))
  // Das erste Fenster in der Hälfte der Fälle, die übrigen teilen sich den Rest; je Lauf wechselt es mit `next`.
  let base = WINDOWS[0] as number
  const next = (): void => { base = rnd() < 0.5 ? WINDOWS[0] as number : WINDOWS[1 + int(WINDOWS.length - 2)] as number }
  const day = (): Day => dayOf(base + int(WINDOW))
  const span = (maxDays = 500): Span => {
    const from = base + int(WINDOW)
    return { from: dayOf(from), to: dayOf(from + int(rnd() < 0.3 ? 3 : maxDays)) }
  }
  // Auch mit Ende vor dem Beginn, wie ein falsch erfasstes Mietverhältnis.
  const open = (): OpenSpan => {
    const s = span()
    const x = rnd()
    return x < 0.3 ? { from: s.from, to: null } : x < 0.4 ? { from: s.to, to: dayBefore(s.from) } : s
  }
  return { rnd, int, day, span, open, next }
}

test('Vergleich: Nummer des Tages wie `toUTC`, Tag davor und danach wie die neun heutigen Fassungen', () => {
  // Abschriften der Fassungen, die ihre Datei nicht herausgibt (parking.ts, loanEstimate.ts, discard.ts,
  // resultHistory.ts, periodChange.ts, client/src/occupancy.ts und settlementClaimsView.ts, calc.ts).
  const beforeByParse = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) - MS_DAY).toISOString().slice(0, 10)
  const afterByParse = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) + MS_DAY).toISOString().slice(0, 10)
  const afterBySetDate = (iso: string): string => {
    const d = new Date(`${iso}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + 1)
    return d.toISOString().slice(0, 10)
  }
  const shiftIsoDay = (iso: string, by: number): string => {
    const [y, m, d] = iso.split('-').map(Number)
    return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + by)).toISOString().slice(0, 10)
  }
  const r = randoms(101)
  const check = (d: Day): void => {
    assert.equal(dayNumber(d) * MS_DAY, toUTC(d), d)
    assert.equal(dayNumber(d), Math.round(Date.parse(`${d}T00:00:00Z`) / MS_DAY), d)
    assert.equal(dayOf(dayNumber(d)), new Date(toUTC(d)).toISOString().slice(0, 10))
    for (const old of [registerDayBefore, equipmentDayBefore, beforeByParse]) assert.equal(dayBefore(d), old(d), d)
    for (const old of [registerDayAfter, afterByParse, afterBySetDate]) assert.equal(dayAfter(d), old(d), d)
    const by = r.int(800) - 400
    assert.equal(addDays(d, by), shiftIsoDay(d, by))
  }
  for (let i = 0; i < RUNS; i++) {
    r.next()
    check(r.day())
  }
  // Dazu jeder Tag von drei Jahren um einen Schalttag und weit entfernte Jahre.
  for (let n = dayNumber('2023-12-25'); n <= dayNumber('2026-01-05'); n++) check(dayOf(n))
  for (const n of [-2, -1, 0, 1]) for (const y of [1900, 2000, 2100, 2400]) for (const md of ['02-28', '03-01', '12-31', '01-01']) check(addDays(`${y}-${md}`, n))
  for (const d of ['1000-01-01', '1582-10-15', '1899-12-31', '1900-02-28', '1900-03-01', '1969-12-31', '1970-01-01', '2000-02-29', '2100-02-28', '2400-02-29', '9999-12-30']) check(d)
})

test('Vergleich: Tage der Überschneidung wie `overlapDays` und seine Verwandten', () => {
  // Abschriften: periodChange.ts 108, heatingPeriodChange.ts 57, assessment.ts 202; client/src/statementView.ts 9.
  const overlapByText = (a: Span, b: Span): number => {
    const from = a.from > b.from ? a.from : b.from
    const to = a.to < b.to ? a.to : b.to
    return from > to ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY) + 1
  }
  const overlapClient = (from: string, to: string | null, pFrom: string, pTo: string): number => {
    const utc = (iso: string): number => Date.parse(`${iso}T00:00:00Z`)
    const a = Math.max(utc(from), utc(pFrom))
    const b = Math.min(to ? utc(to) : Infinity, utc(pTo))
    return b < a ? 0 : Math.round((b - a) / MS_DAY) + 1
  }
  const r = randoms(102)
  for (let i = 0; i < RUNS; i++) {
    r.next()
    const o = r.open()
    const within = r.span()
    assert.equal(daysIn(o, within), overlapDays(o.from, o.to, within.from, within.to), JSON.stringify({ o, within }))
    assert.equal(daysIn(o, within), overlapClient(o.from, o.to, within.from, within.to))
    const c = clip(o, within)
    assert.equal(c === null ? 0 : days(c), overlapDays(o.from, o.to, within.from, within.to))
    // Das Idiom des Kerns für die Tage einer Spanne, auch mit Ende vor dem Beginn (dann 0).
    if (o.to !== null) assert.equal(days({ from: o.from, to: o.to }), overlapDays(o.from, o.to, o.from, o.to))

    const a = r.span()
    assert.equal(days(a), registerDaysIn(a))
    assert.equal(days(a), periodDays(a))
    assert.equal(days(a), overlapDays(a.from, a.to, a.from, a.to), 'wie `days` in `segmented` (calc.ts)')
    assert.deepEqual(cut(a, within), intersect(a, within), 'wie `intersect` in halfSplit.ts und fuel.ts, `cut` in calc.ts')
    assert.equal(daysIn(a, within), overlapByText(a, within))
    // Der gemeinsame Zeitraum zweier Mietverhältnisse, sobald eines ein Ende hat.
    const common = commonPeriod({ start: o.from, end: o.to }, { start: within.from, end: within.to })
    assert.deepEqual(c, common === null ? null : { from: common.from, to: common.to })

    // Die Ablesung gilt zum Tagesende: Ein Segment beginnt am Tag nach der früheren Ablesung.
    const reading = r.span()
    assert.equal(daysIn({ from: dayAfter(reading.from), to: reading.to }, within), overlapDaysAfter(reading.from, reading.to, within.from, within.to))
    assert.equal(dayNumber(reading.to) - dayNumber(reading.from), Math.round((toUTC(reading.to) - toUTC(reading.from)) / MS_DAY), 'Tage eines Segments (calc.ts 938)')

    const year = [1900, 2000, 2100, 2400, 2023 + r.int(5)][r.int(4)] ?? 2024
    assert.equal(days({ from: `${year}-01-01`, to: `${year}-12-31` }), daysInYear(year))
  }
})

test('Vergleich: Monate wie `monthShare`, `monthWeights` und die acht Fassungen von „nächster Monat“', () => {
  // Abschriften: calc.ts 1672; caretaker.ts 24 (ebenso vat.ts 157 und 217, vatConvert.ts 94); rentElsewhere.ts 26 und 30;
  // bank/match.ts 137; shared/rentDue.ts 78. `monthAfter` aus shared/occupancy.ts ist eingeführt.
  const nextCalc = (month: string): string => {
    const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
    return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`
  }
  const nextCaretaker = (month: string): string => {
    const y = Number(month.slice(0, 4))
    const m = Number(month.slice(5, 7))
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  }
  const nextElsewhere = (month: string): string => {
    const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7))
    return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
  }
  const previousElsewhere = (month: string): string => {
    const k = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 2
    return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
  }
  const previousMatch = (d: string): string => {
    const [y, m] = d.slice(0, 7).split('-').map(Number) as [number, number]
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  }
  const nextDue = (month: string): string => {
    const y = Number(month.slice(0, 4))
    const m = Number(month.slice(5, 7))
    return m === 12 ? `${String(y + 1).padStart(4, '0')}-01` : `${month.slice(0, 4)}-${String(m + 1).padStart(2, '0')}`
  }
  // Abschriften: Tage eines Monats in wasteReport.ts 39 (ebenso fuel.ts, degreeDays.ts), vacancy.ts 31; rentDue.ts 77.
  const lengthByNumbers = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()
  const lengthByText = (month: string): number => {
    const [y, m] = month.split('-').map(Number) as [number, number]
    return new Date(Date.UTC(y, m, 0)).getUTCDate()
  }
  // Abschrift: `monthsIn` in ownedWindow.ts 55.
  const monthsIn = (t: { start: string; end: string | null }, w: Span): number => {
    const from = t.start > w.from ? t.start : w.from
    const end = t.end ?? w.to
    const to = end < w.to ? end : w.to
    if (to < from) return 0
    const year = from.slice(0, 4)
    return Array.from({ length: 12 }, (_, i) => monthShare({ start: from, end: to }, `${year}-${String(i + 1).padStart(2, '0')}`)).reduce((a, m) => a + m.days / m.of, 0)
  }
  const r = randoms(103)
  for (let i = 0; i < RUNS; i++) {
    r.next()
    const day = r.day()
    const m = monthOf(day)
    for (const old of [nextCalc, nextCaretaker, nextElsewhere, nextDue, monthAfter]) assert.equal(addMonths(m, 1), old(m), m)
    for (const old of [previousElsewhere, previousMatch]) assert.equal(addMonths(m, -1), old(m), m)
    assert.equal(lastDay(m), monthEnd(day))
    assert.equal(daysInMonth(m), lengthByNumbers(Number(m.slice(0, 4)), Number(m.slice(5, 7))))
    assert.equal(daysInMonth(m), lengthByText(m))

    const o = r.open()
    const share1 = monthShare({ start: o.from, end: o.to }, m)
    assert.deepEqual({ days: daysIn(o, { from: firstDay(m), to: lastDay(m) }), of: daysInMonth(m) }, share1, JSON.stringify({ o, m }))
    assert.deepEqual({ days: daysInMonthOf(o, m), of: daysInMonth(m) }, share1)

    const within = r.span()
    const c = clip(o, within)
    // Die Gewichte je Monat (Umsatzsteuer): der Reihe nach addiert dieselbe Zahl, auf das Bit.
    const weights = monthWeights({ start: o.from, end: o.to }, within.from, within.to)
    assert.equal(measure('monthShares', c), weights.reduce((a, w) => a + w.weight, 0))
    assert.deepEqual(monthsOf(within), periodMonths(within))
    const by = r.int(40) - 20
    assert.equal(shiftMonths(day, by), registerShiftMonths(day, by), 'wie `shiftMonths` im Register und `addMonths` in heating.ts')
    assert.equal(shiftMonths(day, by), installmentMonthAfter(day, by))

    // Der Faktor der verbilligten Vermietung nach Monaten (#1330), in einem Kalenderjahr wie dort.
    const y = Number(r.day().slice(0, 4))
    const year: Span = { from: `${y}-01-01`, to: `${y}-12-31` }
    const owned: Span = r.rnd() < 0.5 ? { from: year.from, to: addDays(year.from, r.int(364)) } : { from: addDays(year.from, r.int(364)), to: year.to }
    const inYear = clip(o, year)
    assert.equal(measure('monthShares', inYear), monthsIn({ start: o.from, end: o.to }, year))
    const inOwned = clip(o, owned)
    assert.equal(share('monthShares', inOwned, inYear), monthFactor({ start: o.from, end: o.to }, {}, year, owned), JSON.stringify({ o, owned }))
  }
})

test('Vergleich: Vereinigung, Rest, Gradtage und belegte Tage', () => {
  // Abschrift: `subtractRanges` in fuel.ts 59, dort gegen die Vereinigung gerechnet.
  const subtractRanges = (range: Span, unionOfRanges: readonly Span[]): Span[] => {
    const out: Span[] = []
    let cursor = range.from
    for (const u of unionOfRanges) {
      if (u.to < cursor || u.from > range.to) continue
      if (u.from > cursor) out.push({ from: cursor, to: registerDayBefore(u.from) })
      if (u.to >= cursor) cursor = registerDayAfter(u.to)
    }
    if (cursor <= range.to) out.push({ from: cursor, to: range.to })
    return out
  }
  const r = randoms(104)
  // Weniger Läufe: Die alte Gradtagsrechnung baut je Tag ein `Date`.
  for (let i = 0; i < RUNS / 3; i++) {
    r.next()
    // Auch Einträge mit Ende vor dem Beginn: Beide Fassungen lassen sie fallen.
    const list = Array.from({ length: r.int(6) }, () => {
      const s = r.span(150)
      return r.rnd() < 0.1 ? { from: s.to, to: dayBefore(s.from) } : s
    })
    const merged = union(list)
    assert.deepEqual(merged, unionOf(list), JSON.stringify(list))
    assert.equal(measure('days', merged), unionDays(list))
    // Gradtage: dieselbe Zahl auf das letzte Bit, weil Tag für Tag in derselben Reihenfolge addiert wird.
    assert.equal(measure('degreeDays', merged, table), degreeDayPermille(list, table), JSON.stringify(list))
    const one = r.span()
    assert.equal(measure('degreeDays', one, table), degreeDayPermille([one], table))

    const frame = r.span()
    assert.deepEqual(minus(frame, merged), subtractRanges(frame, merged))

    // Belegte Tage einer Wohnung: jeder Tag einmal, auch wenn sich Mietverhältnisse überschneiden (calc.ts 217).
    const tenancies = Array.from({ length: r.int(4) }, () => r.open())
    const held = union(tenancies.flatMap((t) => clip(t, frame) ?? []))
    assert.equal(measure('days', held), occupiedDays(tenancies.map((t) => ({ start: t.from, end: t.to })), frame.from, frame.to))
  }
})

test('Vergleich: Abschnitte gleicher Nutzung wie `usageSpans`', () => {
  const r = randoms(105)
  const usage = (): UnitUsage => UNIT_USAGES[r.int(2)] ?? 'vermietet'
  for (let i = 0; i < RUNS; i++) {
    r.next()
    const frame = r.span()
    const changes: UsageChange[] = Array.from({ length: r.int(6) }, () => ({ from: r.rnd() < 0.15 ? frame.from : r.rnd() < 0.5 ? addDays(frame.from, r.int(60) - 15) : r.day(), usage: usage() }))
    const first = usage()
    const unit = { participates: first === 'vermietet', selfUsed: first === 'eigen', usageChanges: changes }
    // `usageChangesOf` lässt ungültige Tage fallen; das bleibt Sache des Aufrufers (`isDay`).
    const t = timeline(frame, first, changes.filter((c) => isDay(c.from)).map((c) => ({ from: c.from, value: c.usage })))
    assert.deepEqual(t.map((s) => ({ from: s.from, to: s.to, usage: s.value, days: days(s) })), usageSpans(unit, frame.from, frame.to), JSON.stringify({ frame, first, changes }))
    assert.equal(t[0]?.value, usageAt(unit, frame.from))
    const perUsage = usageDays(unit, frame.from, frame.to)
    for (const u of UNIT_USAGES) assert.equal(measure('days', where(t, (v) => v === u)), perUsage[u])
  }
})

test('Vergleich: wo die heutigen Fassungen sich unterscheiden, und was die neue daraus macht', () => {
  const byParse = (iso: string): number => Date.parse(`${iso}T00:00:00Z`)
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  // Kein Text der Form JJJJ-MM-TT. Heute je Fassung verschieden: `toUTC` in calc.ts liest '2025-1-5', das in
  // monthRate.ts einen Zeitstempel, die übrigen ergeben `NaN`, und jeder „Tag davor“ wirft. Neu wirft alles (Regel 1).
  assert.equal(toUTC('2025-1-5'), toUTC('2025-01-05'))
  assert.ok(Number.isNaN(byParse('2025-1-5')))
  assert.ok(Number.isNaN(overlapDays('2025-1-5', null, year.from, year.to)))
  assert.equal(overlapDays('2025-03-01T10:00:00Z', '2025-03-10', year.from, year.to), 10)
  assert.ok(Number.isNaN(toUTC('2025-03-01T10:00:00Z')))
  assert.ok(Number.isNaN(toUTC('unbekannt')))
  assert.ok(Number.isNaN(overlapDays('unbekannt', null, year.from, year.to)))
  assert.throws(() => registerDayBefore('unbekannt'), RangeError)
  assert.throws(() => equipmentDayBefore('unbekannt'), RangeError)
  for (const bad of ['2025-1-5', '2025-03-01T10:00:00Z', 'unbekannt']) {
    assert.throws(() => dayNumber(bad), RangeError)
    assert.throws(() => daysIn({ from: bad, to: null }, year), RangeError)
    assert.throws(() => daysIn({ from: '2025-06-01', to: bad }, year), RangeError)
    assert.throws(() => dayBefore(bad), RangeError)
  }
  // Ein leeres Ende gilt in monthRate.ts als offen (`aEnd ? … : Infinity`); neu ist offen nur `null`, '' wirft.
  assert.equal(overlapDays('2025-06-01', '', year.from, year.to), 214)
  assert.throws(() => daysIn({ from: '2025-06-01', to: '' }, year), RangeError)
  // Zwei offene Enden ergeben in monthRate.ts unendlich viele Tage; die neue Fassung verlangt einen Rahmen mit Ende.
  assert.equal(overlapDays('2025-06-01', null, '2025-01-01', null), Infinity)

  // Die Form stimmt, den Tag gibt es nicht: Die Nummer läuft über wie in calc.ts und monthRate.ts, und die Tage sind
  // dieselben wie dort (Regel 2). `Date.parse` nimmt den 30. Februar noch, den 32. Tag und den 13. Monat nicht.
  for (const d of ['2025-02-30', '2025-04-31', '2025-01-32', '2025-13-01', '2025-00-10', '2025-03-00', '2025-99-99']) {
    assert.equal(dayNumber(d) * MS_DAY, toUTC(d), d)
    assert.equal(daysIn({ from: '2024-06-01', to: d }, { from: '2024-01-01', to: '2033-12-31' }), overlapDays('2024-06-01', d, '2024-01-01', '2033-12-31'), d)
    assert.equal(daysIn({ from: d, to: null }, { from: '2024-01-01', to: '2033-12-31' }), overlapDays(d, null, '2024-01-01', '2033-12-31'), d)
    for (const m of ['2025-01', '2025-02', '2025-03', '2025-05', '2026-01']) assert.deepEqual({ days: daysInMonthOf({ from: '2024-06-01', to: d }, m), of: daysInMonth(m) }, monthShare({ start: '2024-06-01', end: d }, m), `${d} in ${m}`)
  }
  assert.equal(byParse('2025-02-30'), toUTC('2025-02-30'))
  assert.ok(Number.isNaN(byParse('2025-01-32')))
  assert.ok(Number.isNaN(byParse('2025-13-01')))
  // Die Fassungen, die Texte vergleichen (periodChange.ts, assessment.ts, fuel.ts, halfSplit.ts), sehen den 30.02. vor
  // dem 01.03.; die neue vergleicht die Nummer, wie `overlapDays`.
  assert.deepEqual(intersect({ from: '2025-02-30', to: '2025-03-10' }, { from: '2025-02-01', to: '2025-03-01' }), { from: '2025-02-30', to: '2025-03-01' })
  assert.equal(cut({ from: '2025-02-30', to: '2025-03-10' }, { from: '2025-02-01', to: '2025-03-01' }), null)
  assert.equal(overlapDays('2025-02-30', '2025-03-10', '2025-02-01', '2025-03-01'), 0)
  // Ende vor Beginn: 0 Tage wie `overlapDays(a, b, a, b)` im Kern; `daysIn` im Register und `periodDays` zählen negativ.
  assert.equal(overlapDays('2025-06-10', '2025-06-01', '2025-06-10', '2025-06-01'), 0)
  assert.equal(days({ from: '2025-06-10', to: '2025-06-01' }), 0)
  assert.equal(registerDaysIn({ from: '2025-06-10', to: '2025-06-01' }), -8)
  assert.equal(periodDays({ from: '2025-06-10', to: '2025-06-01' }), -8)
  // Derselbe Tag Monate später: Das Register rechnet mit dem Tag aus dem Text, die neue Fassung mit dem des Kalenders.
  assert.equal(registerShiftMonths('2025-02-30', 1), '2025-03-30')
  assert.equal(shiftMonths('2025-02-30', 1), '2025-04-02')
})
