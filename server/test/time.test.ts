// Die gemeinsame Zeitlogik (shared/time, #1342): Beispiele für die Ränder des Kalenders und Eigenschaften über
// Zufallswerte mit festem Startwert. Die Mengenrechnung (Vereinigung, Rest, Lücken, Zeitleiste) wird gegen ein Modell
// geprüft, das jeden Tag einzeln zählt.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { looseDayNumber, dayAt, weekday, addDays, dayAfter, dayBefore, dayNumber, dayOf, isDay, yearAfter, type Day } from '../../shared/time/day.ts'
import { addMonths, daysInMonth, firstDay, lastDay, monthOf, monthsOf, shiftMonths, daysInYear, monthAt, monthNumber } from '../../shared/time/month.ts'
import { clip, cut, days, daysIn, gaps, minus, timeline, union, where, type OpenSpan, type Span, type Spans } from '../../shared/time/span.ts'
import { daysInMonthOf, measure, monthPart, share, TIME_RULES } from '../../shared/time/measure.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { onlyVersion } from '../../shared/law/register.ts'
import { makeRng } from '../../shared/testing/random.ts'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const table = onlyVersion(hkvDegreeDays).value
const RUNS = 2000
const close = (actual: number, expected: number, what: string): void =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} statt ${expected}`)

// Zufallswerte in einem Fenster von gut vier Jahren mit Schalttag (2024) und Jahreswechseln; kurze Spannen, damit
// sich Zeiträume oft berühren, decken und verfehlen.
const BASE = dayNumber('2023-11-01')
const WINDOW = 1600
function randoms(seed: number) {
  const rnd = makeRng(seed)
  const int = (max: number): number => Math.floor(rnd() * (max + 1))
  const day = (): Day => dayOf(BASE + int(WINDOW))
  const span = (maxDays = 500): Span => {
    const from = BASE + int(WINDOW)
    return { from: dayOf(from), to: dayOf(from + int(rnd() < 0.3 ? 3 : maxDays)) }
  }
  const open = (): OpenSpan => {
    const s = span()
    return rnd() < 0.3 ? { from: s.from, to: null } : s
  }
  const list = (max: number, maxDays = 120): Span[] => Array.from({ length: int(max) }, () => span(maxDays))
  return { rnd, int, day, span, open, list }
}
// Das Modell: die Nummern aller Tage einer Liste von Spannen.
const daySet = (list: readonly Span[]): Set<number> => {
  const set = new Set<number>()
  for (const s of list) for (let n = dayNumber(s.from); n <= dayNumber(s.to); n++) set.add(n)
  return set
}
const sameDays = (actual: Set<number>, expected: Set<number>, what: string): void =>
  assert.deepEqual([...actual].sort((a, b) => a - b), [...expected].sort((a, b) => a - b), what)
// Aufsteigend, ohne Überschneidung, jede Spanne mit mindestens einem Tag
const assertSpans = (spans: readonly Span[], what: string): void => {
  spans.forEach((s, i) => {
    assert.ok(s.from <= s.to, `${what}: Ende vor Beginn in ${JSON.stringify(s)}`)
    const before = spans[i - 1]
    if (before) assert.ok(before.to < s.from, `${what}: ${JSON.stringify(before)} und ${JSON.stringify(s)} überschneiden sich oder stehen falsch herum`)
  })
}

test('Tag: Nummer und Text an den Rändern des Kalenders', () => {
  assert.equal(dayNumber('1970-01-01'), 0)
  assert.equal(dayNumber('2000-03-01') - dayNumber('2000-02-28'), 2, '2000 ist ein Schaltjahr')
  assert.equal(dayNumber('1900-03-01') - dayNumber('1900-02-28'), 1, '1900 ist keines')
  assert.equal(dayNumber('2100-03-01') - dayNumber('2100-02-28'), 1, '2100 ist keines')
  assert.equal(dayAfter('2024-02-28'), '2024-02-29')
  assert.equal(dayAfter('2024-02-29'), '2024-03-01')
  assert.equal(dayAfter('2025-02-28'), '2025-03-01')
  assert.equal(dayBefore('2024-03-01'), '2024-02-29')
  assert.equal(dayBefore('2025-01-01'), '2024-12-31')
  assert.equal(dayAfter('2025-12-31'), '2026-01-01')
  assert.equal(dayAfter('2025-01-31'), '2025-02-01')
  assert.equal(dayBefore('2025-05-01'), '2025-04-30')
  assert.equal(addDays('2024-01-01', 366), '2025-01-01')
  // Derselbe Tag im Jahr darauf; der 29. Februar läuft auf den 1. März über (anders als `shiftMonths`).
  assert.equal(yearAfter('2025-05-01'), '2026-05-01')
  assert.equal(yearAfter('2024-02-29'), '2025-03-01')
  assert.equal(yearAfter('2023-02-28'), '2024-02-28')
  assert.equal(shiftMonths('2024-02-29', 12), '2025-02-28')
  for (const d of ['2024-02-29', '2025-05-01', '2027-12-31', '2023-03-01']) assert.equal(dayNumber(yearAfter(d)) * 86400000, Date.UTC(Number(d.slice(0, 4)) + 1, Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))), d)
  assert.equal(addDays('2025-03-31', -31), '2025-02-28')
  assert.equal(dayOf(dayNumber('0000-01-01')), '0000-01-01')
  assert.equal(dayOf(dayNumber('0999-12-31')), '0999-12-31')
  assert.equal(dayOf(dayNumber('9999-12-31')), '9999-12-31')
})

test('Tag: jeder Tag von 1899 bis 2101 folgt auf den vorigen, hin und zurück derselbe Text', () => {
  let n = dayNumber('1899-01-01')
  let months = 0
  for (let year = 1899; year <= 2101; year++) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    for (let month = 1; month <= 12; month++) {
      const length = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0
      const name = `${year}-${String(month).padStart(2, '0')}`
      assert.equal(daysInMonth(name), length, name)
      for (let d = 1; d <= length; d++) {
        const text = `${name}-${String(d).padStart(2, '0')}`
        assert.equal(dayNumber(text), n, text)
        assert.equal(dayOf(n), text)
        n++
      }
      months++
    }
  }
  assert.equal(months, 203 * 12)
})

test('Tag: `isDay` prüft an der Grenze und wirft nie', () => {
  for (const bad of ['', '2025', '2025-01', '2025-1-5', '2025-01-5', '25-01-05', '2025-01-05T00:00:00Z', '2025/01/05', '2025-01-0x', '-025-01-05', '2025-01--5', 'abcd-ef-gh', ' 2025-01-05', 'unbekannt']) assert.equal(isDay(bad), false, bad)
  for (const wrong of ['2025-02-30', '2025-02-29', '2025-13-01', '2025-00-10', '2025-03-00', '2025-04-31', '2100-02-29']) assert.equal(isDay(wrong), false, wrong)
  // Auch an den Rändern der Jahre 0000 und 9999, wo der Tag, auf den der Text überläuft, sich nicht schreiben lässt.
  for (const edge of ['0000-00-00', '0000-01-00', '9999-12-32', '9999-13-01', '9999-99-99', '0000-00-99']) assert.equal(isDay(edge), false, edge)
  for (const right of ['2024-02-29', '2025-12-31', '2025-01-01', '0000-02-29', '0000-01-01', '9999-12-31', '2000-02-29']) assert.equal(isDay(right), true, right)
  for (const other of [null, undefined, 20250101, new Date(0), {}, ['2025-01-01']]) assert.equal(isDay(other), false)
})

// Regel 1 (day.ts): Was nicht die Form JJJJ-MM-TT hat, ergibt in keiner Funktion still 0, den vollen Zeitraum oder NaN.
test('Kein Datum: jede Funktion wirft, keine rechnet still weiter', () => {
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  const none = null as unknown as string
  for (const bad of ['unbekannt', '', '2025-1-5', '2025-03-01T10:00:00Z', '01.03.2025', none]) {
    const what = `„${String(bad)}“`
    const fails = (f: () => unknown, name: string): void => { assert.throws(f, RangeError, `${name} mit ${what}`) }
    fails(() => dayNumber(bad), 'dayNumber')
    fails(() => dayBefore(bad), 'dayBefore')
    fails(() => dayAfter(bad), 'dayAfter')
    fails(() => yearAfter(bad), 'yearAfter')
    fails(() => addDays(bad, 0), 'addDays')
    fails(() => monthOf(bad), 'monthOf')
    fails(() => shiftMonths(bad, 1), 'shiftMonths')
    // `to: null` ist bei einem gespeicherten Zeitraum das offene Ende und kein Fehler; bei einer Spanne schon.
    if (bad === none) for (const f of [days, (x: Span) => cut(x, year), (x: Span) => union([x]), (x: Span) => measure('days', x)]) fails(() => f({ from: '2025-06-01', to: none }), 'Spanne ohne Ende')
    for (const broken of bad === none ? [{ from: bad, to: '2025-06-30' }] : [{ from: bad, to: '2025-06-30' }, { from: '2025-06-01', to: bad }]) {
      fails(() => days(broken), 'days')
      fails(() => daysIn(broken, year), 'daysIn')
      fails(() => daysIn(year, broken), 'daysIn, Rahmen')
      fails(() => cut(broken, year), 'cut')
      fails(() => cut(year, broken), 'cut, zweite Spanne')
      fails(() => clip(broken, year), 'clip')
      fails(() => clip(year, broken), 'clip, Rahmen')
      fails(() => union([year, broken]), 'union')
      fails(() => minus(year, broken), 'minus')
      fails(() => minus(broken, year), 'minus, erste Spanne')
      fails(() => gaps(union([year]), broken), 'gaps')
      fails(() => timeline(broken, 1, []), 'timeline')
      fails(() => monthsOf(broken), 'monthsOf')
      fails(() => measure('days', broken), 'measure days')
      fails(() => measure('monthShares', broken), 'measure monthShares')
      fails(() => measure('degreeDays', broken, table), 'measure degreeDays')
      fails(() => share('days', broken, year), 'share')
      fails(() => share('monthShares', year, broken), 'share, Ganzes')
      fails(() => daysInMonthOf(broken, '2025-06'), 'daysInMonthOf')
    }
    fails(() => daysIn({ from: bad, to: null }, year), 'daysIn, offenes Ende')
    fails(() => timeline(year, 1, [{ from: bad, value: 2 }]), 'timeline, Wechsel')
  }
  // Ebenso jeder Text, der kein Monat ist.
  for (const bad of ['2025-13', '2025-00', '2025-1', '2025', '2025-01-31', 'unbekannt', '', none]) {
    const fails = (f: () => unknown, name: string): void => { assert.throws(f, RangeError, `${name} mit „${String(bad)}“`) }
    fails(() => firstDay(bad), 'firstDay')
    fails(() => lastDay(bad), 'lastDay')
    fails(() => daysInMonth(bad), 'daysInMonth')
    fails(() => addMonths(bad, 1), 'addMonths')
    fails(() => daysInMonthOf(year, bad), 'daysInMonthOf')
    fails(() => monthPart(year.from, null, bad), 'monthPart')
  }
  // Aus keiner Nummer wird ein Text, und kein Monat liegt außerhalb der Jahre 0000 bis 9999.
  for (const n of [NaN, Infinity, 0.5, dayNumber('0000-01-01') - 1, dayNumber('9999-12-31') + 1]) assert.throws(() => dayOf(n), RangeError)
  assert.throws(() => addMonths('9999-12', 1), RangeError)
  assert.throws(() => addMonths('0000-01', -1), RangeError)
  assert.throws(() => dayAfter('9999-12-31'), RangeError)
})

// Regel 2 (day.ts): Die Form stimmt, den Tag gibt es nicht. Er zählt überall als der Tag, auf den er überläuft.
test('Ein Tag, den es nicht gibt: überall derselbe Tag, verglichen über die Nummer', () => {
  assert.equal(dayOf(dayNumber('2025-02-30')), '2025-03-02')
  assert.equal(dayOf(dayNumber('2025-04-31')), '2025-05-01')
  // Überlauf nur, wo Tag (1 bis 31) und Monat (1 bis 12) für sich möglich sind, wie beim Lesen an der Grenze (#1374,
  // readableDays.ts): Ein Monat 13 oder ein Tag 0 ist kein verrutschter Tag, sondern keiner.
  for (const none of ['2025-13-01', '2025-00-10', '2025-03-00', '2025-03-32', '2025-99-99', '0000-00-00']) assert.throws(() => dayNumber(none), RangeError, none)
  assert.equal(dayBefore('2025-02-30'), '2025-03-01')
  assert.equal(monthOf('2025-02-30'), '2025-03')
  assert.equal(shiftMonths('2025-02-30', 1), '2025-04-02')
  assert.deepEqual(monthsOf({ from: '2025-01-15', to: '2025-02-30' }), ['2025-01', '2025-02', '2025-03'])
  // 01.01. bis 01.03.2025 sind 60 Tage, auch wenn das Mietverhältnis am „30.02.“ endet.
  const toMarch: Span = { from: '2025-01-01', to: '2025-03-01' }
  assert.equal(daysIn({ from: '2025-01-01', to: '2025-02-30' }, toMarch), 60)
  assert.equal(daysIn({ from: '2025-01-01', to: '2025-02-30' }, { from: '2025-01-01', to: '2025-12-31' }), 61)
  assert.equal(days({ from: '2025-01-01', to: '2025-02-30' }), 61)
  assert.deepEqual(clip({ from: '2025-01-01', to: '2025-02-30' }, toMarch), toMarch)
  assert.deepEqual(clip({ from: '2025-01-01', to: '2025-02-30' }, { from: '2025-01-01', to: '2025-12-31' }), { from: '2025-01-01', to: '2025-03-02' }, 'das Ergebnis nennt den Tag des Kalenders')
  assert.deepEqual(cut({ from: '2025-02-30', to: '2025-02-31' }, { from: '2025-03-01', to: '2025-03-31' }), { from: '2025-03-02', to: '2025-03-03' })
  assert.equal(cut({ from: '2025-02-30', to: '2025-03-10' }, { from: '2025-02-01', to: '2025-03-01' }), null, 'als Text läge der 30.02. vor dem 01.03.')
  assert.deepEqual(union([{ from: '2025-03-03', to: '2025-03-10' }, { from: '2025-02-01', to: '2025-02-30' }]), [{ from: '2025-02-01', to: '2025-03-10' }])
  assert.deepEqual(minus({ from: '2025-02-01', to: '2025-03-31' }, { from: '2025-02-30', to: '2025-02-31' }), [{ from: '2025-02-01', to: '2025-03-01' }, { from: '2025-03-04', to: '2025-03-31' }])
  const t = timeline({ from: '2025-01-01', to: '2025-03-31' }, 'a', [{ from: '2025-02-30', value: 'b' }, { from: '2025-03-02', value: 'c' }])
  assert.deepEqual(t, [{ from: '2025-01-01', to: '2025-03-01', value: 'a' }, { from: '2025-03-02', to: '2025-03-31', value: 'c' }], 'zwei Wechsel am selben Tag, keine Überlappung')
  assert.equal(daysInMonthOf({ from: '2025-01-01', to: '2025-02-30' }, '2025-02'), 28)
  assert.equal(daysInMonthOf({ from: '2025-01-01', to: '2025-02-30' }, '2025-03'), 2)
  assert.equal(measure('monthShares', { from: '2025-02-30', to: '2025-03-31' }), 30 / 31)

  // Über Zufallswerte: Mit dem überlaufenden Text für denselben Tag ergibt jede Funktion dasselbe.
  const r = randoms(13)
  // '2025-03-02' als '2025-02-30': Tage 1 bis 3 eines Monats, geschrieben als Tage nach dem Ende des Vormonats.
  const odd = (d: Day): Day => {
    const day = Number(d.slice(8, 10))
    const before = addMonths(monthOf(d), -1)
    // Höchstens der 31.: Ein Tag 32 läuft nicht über, ihn gibt es nicht (#1374).
    return day <= 3 && daysInMonth(before) + day <= 31 ? `${before}-${String(daysInMonth(before) + day).padStart(2, '0')}` : d
  }
  let tried = 0
  for (let i = 0; i < RUNS; i++) {
    const a = r.span()
    const b = r.span()
    const [oa, ob]: [Span, Span] = [{ from: odd(a.from), to: odd(a.to) }, { from: odd(b.from), to: odd(b.to) }]
    if (oa.from !== a.from || oa.to !== a.to || ob.from !== b.from || ob.to !== b.to) tried++
    assert.equal(dayNumber(oa.from), dayNumber(a.from))
    assert.equal(isDay(oa.from), oa.from === a.from)
    assert.equal(days(oa), days(a))
    assert.deepEqual(cut(oa, ob), cut(a, b))
    assert.deepEqual(clip({ from: oa.from, to: null }, ob), clip({ from: a.from, to: null }, b))
    assert.equal(daysIn(oa, ob), daysIn(a, b))
    assert.deepEqual(union([oa, ob]), union([a, b]))
    assert.deepEqual(minus(oa, ob), minus(a, b))
    assert.deepEqual(timeline(oa, 0, [{ from: ob.from, value: 1 }, { from: ob.to, value: 2 }]), timeline(a, 0, [{ from: b.from, value: 1 }, { from: b.to, value: 2 }]))
    assert.deepEqual(monthsOf(oa), monthsOf(a))
    assert.equal(shiftMonths(oa.from, 5), shiftMonths(a.from, 5))
    assert.equal(measure('monthShares', oa), measure('monthShares', a))
    assert.equal(measure('degreeDays', oa, table), measure('degreeDays', a, table))
    assert.equal(daysInMonthOf(oa, monthOf(b.from)), daysInMonthOf(a, monthOf(b.from)))
  }
  // Nur nach Februar, April, Juni, September, November und nur bis zum 31. kann ein Tag überlaufen.
  assert.ok(tried > RUNS / 25, `${tried} Paare mit einem überlaufenden Text`)
})

// Eine Spanne mit Ende vor dem Beginn hat keinen Tag, in jeder Funktion.
test('Ende vor Beginn: kein Tag, nie eine negative Zahl', () => {
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  const turned: Span = { from: '2025-06-10', to: '2025-06-01' }
  assert.equal(days(turned), 0, 'wie bisher `rangeOverlapDays(a, b, a, b)`')
  assert.equal(days({ from: '2025-06-10', to: '2025-06-09' }), 0)
  assert.equal(daysIn(turned, year), 0)
  assert.equal(daysIn(year, turned), 0)
  assert.equal(cut(turned, year), null)
  assert.equal(cut(year, turned), null)
  assert.equal(clip(turned, year), null)
  assert.equal(clip(year, turned), null)
  assert.deepEqual(union([turned]), [])
  assert.deepEqual(minus(year, turned), [year])
  assert.deepEqual(minus(turned, year), [])
  assert.deepEqual(gaps(null, turned), [])
  assert.deepEqual(timeline(turned, 1, [{ from: '2025-06-05', value: 2 }]), [])
  assert.deepEqual(monthsOf(turned), [])
  assert.equal(daysInMonthOf(turned, '2025-06'), 0)
  for (const m of ['days', 'monthShares'] as const) {
    assert.equal(measure(m, turned), 0)
    assert.equal(share(m, turned, year), 0)
    assert.equal(share(m, year, turned), 0)
  }
  assert.equal(measure('degreeDays', turned, table), 0)
  const r = randoms(14)
  for (let i = 0; i < RUNS; i++) {
    const s = r.span()
    const back: Span = { from: dayAfter(s.to), to: s.from }
    assert.equal(days(back), 0)
    assert.equal(measure('monthShares', back), 0)
    assert.equal(daysIn(back, r.span()), 0)
  }
})

// Die Markierung von `Spans`: Eine Liste, die sich überschneiden könnte, nimmt die Typprüfung nicht an. Nie
// aufgerufen; geprüft wird das von `npm run typecheck` über die Zeilen mit @ts-expect-error.
export function typeGuards(year: Span, march: Span): void {
  // @ts-expect-error Ein Array von Hand ist keine geordnete Liste: Jahr und März zusammen wären 396 Tage.
  measure('days', [year, march])
  // @ts-expect-error ebenso beim Abziehen: ungeordnet ergäbe überlappende Reste
  minus(year, [march, year])
  // @ts-expect-error und beim Anteil
  share('days', [march], [year, march])
  const list: Spans = union([year, march])
  measure('days', list)
  measure('days', timeline(year, 0, []))
  minus(list, march)
}

test('Tag: der Tag davor und der Tag danach heben sich auf, über Zufallswerte', () => {
  const r = randoms(11)
  for (let i = 0; i < RUNS; i++) {
    const d = r.day()
    const n = r.int(4000) - 2000
    assert.equal(dayBefore(dayAfter(d)), d)
    assert.equal(dayAfter(dayBefore(d)), d)
    assert.equal(addDays(addDays(d, n), -n), d)
    assert.equal(dayNumber(addDays(d, n)) - dayNumber(d), n)
    assert.ok(dayBefore(d) < d && d < dayAfter(d), 'der Text sortiert wie der Kalender')
    assert.ok(isDay(d))
  }
})

test('Monat: Länge, Ränder und der Monat danach', () => {
  assert.equal(monthOf('2025-07-19'), '2025-07')
  assert.equal(firstDay('2025-07'), '2025-07-01')
  assert.equal(lastDay('2025-02'), '2025-02-28')
  assert.equal(lastDay('2024-02'), '2024-02-29')
  assert.equal(lastDay('2025-04'), '2025-04-30')
  assert.equal(lastDay('2025-12'), '2025-12-31')
  assert.equal(addMonths('2025-12', 1), '2026-01')
  assert.equal(addMonths('2025-01', -1), '2024-12')
  assert.equal(addMonths('2025-05', 0), '2025-05')
  assert.equal(addMonths('2025-05', 20), '2027-01')
  assert.equal(addMonths('2025-05', -17), '2023-12')
  assert.equal(addMonths('0999-12', 1), '1000-01')
  // Derselbe Tag Monate später, am Monatsende abgeschnitten.
  assert.equal(shiftMonths('2025-01-31', 1), '2025-02-28')
  assert.equal(shiftMonths('2024-01-31', 1), '2024-02-29')
  assert.equal(shiftMonths('2024-02-29', 12), '2025-02-28')
  assert.equal(shiftMonths('2025-03-31', -1), '2025-02-28')
  assert.equal(shiftMonths('2025-11-15', 3), '2026-02-15')
  assert.equal(shiftMonths('2025-01-15', -13), '2023-12-15')
  assert.equal(shiftMonths('2025-05-31', 0), '2025-05-31')
  // Die Monate einer Spanne.
  assert.deepEqual(monthsOf({ from: '2025-11-30', to: '2026-02-01' }), ['2025-11', '2025-12', '2026-01', '2026-02'])
  assert.deepEqual(monthsOf({ from: '2025-07-01', to: '2025-07-31' }), ['2025-07'])
  assert.deepEqual(monthsOf({ from: '2025-07-19', to: '2025-07-19' }), ['2025-07'])
  const r = randoms(12)
  for (let i = 0; i < RUNS; i++) {
    const m = monthOf(r.day())
    const n = r.int(60) - 30
    assert.equal(addMonths(addMonths(m, n), -n), m)
    assert.equal(addMonths(m, 12), `${Number(m.slice(0, 4)) + 1}${m.slice(4)}`)
    assert.equal(dayAfter(lastDay(m)), firstDay(addMonths(m, 1)), 'auf den letzten Tag folgt der Erste des nächsten Monats')
    assert.equal(days({ from: firstDay(m), to: lastDay(m) }), daysInMonth(m))
    const d = r.day()
    const span = r.span()
    assert.equal(monthOf(shiftMonths(d, n)), addMonths(monthOf(d), n), 'der Monat stimmt immer')
    assert.ok(shiftMonths(d, n).slice(8) <= d.slice(8), 'der Tag wird höchstens abgeschnitten')
    if (Number(d.slice(8)) <= 28) assert.equal(shiftMonths(shiftMonths(d, n), -n), d, 'bis zum 28. hin und zurück derselbe Tag')
    const months = monthsOf(span)
    assert.equal(months[0], monthOf(span.from))
    assert.equal(months[months.length - 1], monthOf(span.to))
    months.forEach((x, k) => assert.equal(x, addMonths(monthOf(span.from), k), 'lückenlos aufsteigend'))
    assert.equal(months.reduce((a, x) => a + daysInMonthOf(span, x), 0), days(span), 'die Tage der Monate ergeben die Spanne')
  }
})

test('Spanne: beide Grenzen zählen, ein Tag ist ein Tag', () => {
  assert.equal(days({ from: '2025-03-15', to: '2025-03-15' }), 1, 'Einzug und Auszug am selben Tag')
  assert.equal(days({ from: '2025-01-01', to: '2025-12-31' }), 365)
  assert.equal(days({ from: '2024-01-01', to: '2024-12-31' }), 366)
  assert.equal(days({ from: '2023-07-01', to: '2026-06-30' }), 1096, 'drei Jahre mit einem Schalttag')
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  assert.deepEqual(cut({ from: '2024-10-01', to: '2025-03-31' }, year), { from: '2025-01-01', to: '2025-03-31' })
  assert.deepEqual(cut({ from: '2024-10-01', to: '2025-01-01' }, year), { from: '2025-01-01', to: '2025-01-01' }, 'ein gemeinsamer Tag')
  assert.equal(cut({ from: '2024-10-01', to: '2024-12-31' }, year), null, 'lückenlos anschließend ist kein gemeinsamer Tag')
  assert.deepEqual(clip({ from: '2025-11-15', to: null }, year), { from: '2025-11-15', to: '2025-12-31' }, 'offen reicht bis zum Ende des Rahmens')
  assert.equal(clip({ from: '2026-01-01', to: null }, year), null)
  assert.equal(clip({ from: '2025-06-10', to: '2025-06-09' }, year), null, 'Ende vor Beginn hat keinen Tag')
  assert.equal(daysIn({ from: '2025-06-10', to: '2025-06-09' }, year), 0)
  assert.equal(daysIn({ from: '2020-01-01', to: null }, year), 365)
  assert.equal(daysIn({ from: '2025-12-31', to: null }, year), 1)
})

test('Spanne: Schnitt über Zufallswerte', () => {
  const r = randoms(21)
  for (let i = 0; i < RUNS; i++) {
    const a = r.span()
    const b = r.span()
    const c = cut(a, b)
    assert.deepEqual(c, cut(b, a), 'die Reihenfolge ist gleichgültig')
    assert.deepEqual(cut(a, a), a)
    const inB = daySet([b])
    const model = [...daySet([a])].filter((n) => inB.has(n))
    assert.equal(c === null ? 0 : days(c), model.length)
    if (c) {
      assert.equal(dayNumber(c.from), Math.min(...model))
      assert.deepEqual(cut(c, a), c, 'der Schnitt liegt in beiden')
      assert.deepEqual(cut(c, b), c)
    }
    // Die Teile ergeben das Ganze: gemeinsame Tage und der Rest sind zusammen `a`.
    assert.equal((c === null ? 0 : days(c)) + measure('days', minus(a, b)), days(a))
    const o = r.open()
    const clipped = clip(o, a)
    assert.deepEqual(clipped, cut({ from: o.from, to: o.to ?? '9999-12-31' }, a), 'offen ist wie ein Ende am letzten Tag')
    assert.equal(daysIn(o, a), clipped === null ? 0 : days(clipped))
  }
})

test('Spannen: Vereinigung, Rest und Lücken gegen das Modell Tag für Tag', () => {
  const r = randoms(31)
  for (let i = 0; i < RUNS; i++) {
    const listA = r.list(6)
    const listB = r.list(6)
    const a = union(listA)
    const b = union(listB)
    assertSpans(a, 'Vereinigung')
    sameDays(daySet(a), daySet(listA), 'die Vereinigung deckt genau die Tage der Liste')
    a.forEach((s, k) => {
      const next = a[k + 1]
      if (next) assert.ok(dayNumber(next.from) - dayNumber(s.to) > 1, 'Anschließendes ist zusammengefasst')
    })
    assert.deepEqual(union(a), a, 'zweimal vereinigt ändert nichts')
    assert.deepEqual(union([...listA].reverse()), a, 'die Reihenfolge der Eingabe ist gleichgültig')

    const rest = minus(a, b)
    assertSpans(rest, 'Rest')
    const inB = daySet(b)
    sameDays(daySet(rest), new Set([...daySet(a)].filter((n) => !inB.has(n))), 'der Rest sind die Tage von a ohne die von b')
    assert.deepEqual(minus(a, null), a)
    assert.deepEqual(minus(a, a), [])

    // Lücken und Gedecktes ergeben zusammen den Rahmen, lückenlos und ohne Überschneidung.
    const frame = r.span()
    const free = gaps(a, frame)
    const covered = minus(frame, free)
    assertSpans(free, 'Lücken')
    assert.equal(measure('days', free) + measure('days', covered), days(frame), 'Summe der Teile gleich Ganzes')
    assert.deepEqual(union([...free, ...covered]), [frame], 'zusammen genau der Rahmen')
    const inFrame = daySet([frame])
    sameDays(daySet(covered), new Set([...daySet(a)].filter((n) => inFrame.has(n))), 'gedeckt ist, was von a im Rahmen liegt')
    for (const f of free) for (const c of covered) assert.equal(cut(f, c), null, 'Lücke und Gedecktes teilen keinen Tag')
  }
})

test('Vereinigung: Beispiele', () => {
  assert.deepEqual(union([]), [])
  assert.deepEqual(union([{ from: '2025-03-01', to: '2025-03-31' }, { from: '2025-01-01', to: '2025-02-28' }]), [{ from: '2025-01-01', to: '2025-03-31' }], 'lückenlos anschließend wird eine Spanne')
  assert.deepEqual(union([{ from: '2025-01-01', to: '2025-02-27' }, { from: '2025-03-01', to: '2025-03-31' }]), [{ from: '2025-01-01', to: '2025-02-27' }, { from: '2025-03-01', to: '2025-03-31' }], 'ein freier Tag trennt')
  assert.deepEqual(union([{ from: '2025-01-01', to: '2025-12-31' }, { from: '2025-03-01', to: '2025-03-31' }]), [{ from: '2025-01-01', to: '2025-12-31' }], 'eine enthaltene Spanne ändert nichts')
  assert.deepEqual(union([{ from: '2025-05-02', to: '2025-05-01' }]), [], 'Ende vor Beginn fällt weg')
  const input = [{ from: '2025-03-01', to: '2025-03-31' }, { from: '2025-01-01', to: '2025-03-10' }]
  union(input)
  assert.deepEqual(input, [{ from: '2025-03-01', to: '2025-03-31' }, { from: '2025-01-01', to: '2025-03-10' }], 'die Eingabe bleibt, wie sie war')
})

test('Zeitleiste: deckt den Rahmen lückenlos, jeder Tag hat den Wert des letzten Wechsels', () => {
  const r = randoms(41)
  const values = ['vermietet', 'eigen', 'ausgenommen']
  for (let i = 0; i < RUNS; i++) {
    const frame = r.span()
    const base = values[r.int(2)] ?? 'vermietet'
    // Auch vor und nach dem Rahmen, am ersten Tag und mehrere am selben Tag.
    const changes = Array.from({ length: r.int(6) }, () => ({ from: r.rnd() < 0.2 ? frame.from : r.rnd() < 0.5 ? addDays(frame.from, r.int(40) - 10) : r.day(), value: values[r.int(2)] ?? 'eigen' }))
    const t = timeline(frame, base, changes)
    assertSpans(t, 'Zeitleiste')
    assert.equal(t[0]?.from, frame.from)
    assert.equal(t[t.length - 1]?.to, frame.to)
    assert.deepEqual(union(t), [frame], 'lückenlos über den Rahmen')
    assert.equal(measure('days', t), days(frame), 'Summe der Abschnitte gleich Rahmen')
    t.forEach((s, k) => {
      const next = t[k + 1]
      if (next) {
        assert.equal(dayAfter(s.to), next.from, 'der nächste Abschnitt beginnt am Tag danach')
        assert.notEqual(s.value, next.value, 'gleiche Werte nebeneinander sind ein Abschnitt')
      }
    })
    // Das Modell: Am Tag gilt der letzte Wechsel bis dahin, bei gleichem Tag der in der Liste spätere.
    const valueOn = (day: Day): string => {
      let best: { from: Day; value: string } | null = null
      for (const c of changes) if (c.from <= day && (best === null || c.from >= best.from)) best = c
      return best === null ? base : best.value
    }
    for (const s of t) {
      for (const day of [s.from, s.to, dayOf(Math.floor((dayNumber(s.from) + dayNumber(s.to)) / 2))]) assert.equal(s.value, valueOn(day), `Wert am ${day}`)
    }
    // Ja und Nein teilen den Rahmen.
    const yes = where(t, (v) => v !== 'ausgenommen')
    const no = where(t, (v) => v === 'ausgenommen')
    assertSpans(yes, 'Auswahl')
    assert.deepEqual(union(yes), yes, 'aneinandergrenzende Abschnitte sind zusammengefasst')
    assert.deepEqual(gaps(yes, frame), no)
    assert.equal(measure('days', yes) + measure('days', no), days(frame))
    assert.deepEqual(changes, changes.slice(), 'die Wechsel bleiben, wie sie waren')
  }
})

test('Zeitleiste: Beispiele', () => {
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  assert.deepEqual(timeline(year, 2, []), [{ ...year, value: 2 }])
  assert.deepEqual(timeline(year, 2, [{ from: '2025-07-01', value: 3 }]), [{ from: '2025-01-01', to: '2025-06-30', value: 2 }, { from: '2025-07-01', to: '2025-12-31', value: 3 }])
  assert.deepEqual(timeline(year, 2, [{ from: '2025-01-01', value: 3 }]), [{ ...year, value: 3 }], 'ein Wechsel am ersten Tag gilt für den ganzen Rahmen')
  assert.deepEqual(timeline(year, 2, [{ from: '2024-05-01', value: 3 }, { from: '2026-01-01', value: 4 }]), [{ ...year, value: 3 }], 'davor gilt, danach nicht')
  assert.deepEqual(timeline(year, 2, [{ from: '2025-12-31', value: 3 }]), [{ from: '2025-01-01', to: '2025-12-30', value: 2 }, { from: '2025-12-31', to: '2025-12-31', value: 3 }], 'ein Wechsel am letzten Tag ist ein Abschnitt von einem Tag')
  assert.deepEqual(timeline(year, 2, [{ from: '2025-07-01', value: 3 }, { from: '2025-07-01', value: 2 }]), [{ ...year, value: 2 }], 'zwei am selben Tag: der spätere gilt, hier ohne Wechsel')
  assert.deepEqual(timeline(year, 2, [{ from: '2025-09-01', value: 2 }, { from: '2025-03-01', value: 3 }]).map((s) => s.from), ['2025-01-01', '2025-03-01', '2025-09-01'], 'ungeordnet erfasst')
})

test('Zeitmaß: Tage, Monate, Gradtage an Beispielen', () => {
  const year: Span = { from: '2025-01-01', to: '2025-12-31' }
  assert.equal(measure('days', year), 365)
  assert.equal(measure('days', null), 0)
  assert.equal(measure('days', union([])), 0)
  assert.equal(measure('monthShares', year), 12)
  assert.equal(measure('monthShares', { from: '2024-02-01', to: '2024-02-29' }), 1, 'ein voller Kalendermonat ist genau 1')
  assert.equal(measure('monthShares', { from: '2025-04-01', to: '2025-04-15' }), 0.5)
  assert.equal(daysInMonthOf({ from: '2025-04-16', to: null }, '2025-04'), 15, 'Einzug am 16.: 15 von 30 Tagen')
  assert.equal(daysInMonthOf({ from: '2025-04-16', to: null }, '2025-03'), 0)
  assert.equal(daysInMonthOf({ from: '2020-01-01', to: '2024-02-29' }, '2024-02'), 29)
  assert.equal(daysInMonthOf({ from: '2024-02-29', to: '2024-02-29' }, '2024-02'), 1)
  assert.equal(measure('monthShares', { from: '2025-01-17', to: '2025-03-10' }), 15 / 31 + 1 + 10 / 31)
  assert.equal(measure('monthShares', { from: '2023-07-01', to: '2026-06-30' }), 36, 'über mehrere Jahre')
  close(measure('degreeDays', year, table), 1000, 'ein Jahr hat 1.000 Promille')
  close(measure('degreeDays', { from: '2024-03-01', to: '2025-02-28' }, table), 1000, 'über den Jahreswechsel')
  close(measure('degreeDays', { from: '2025-01-01', to: '2025-04-30' }, table), 530, 'Januar bis April')
  close(measure('degreeDays', { from: '2025-06-01', to: '2025-08-31' }, table), 40, 'der Sommer zusammen')
  assert.throws(() => measure('degreeDays' as 'days', year), /Gradtagstabelle/)
  assert.throws(() => measure('degreeDays', year, { months: {}, summer: 40, summerMonths: ['06', '07', '08'] }), /keinen Wert für den Monat 01/)
  assert.equal(TIME_RULES.cost, 'days')
  assert.equal(TIME_RULES.rent, 'monthShares')
  assert.equal(TIME_RULES.cheapRentQuota, TIME_RULES.rent, 'die Quote misst beide Seiten wie die Miete (#1330)')
})

test('Zeitmaß: additiv über getrennte Spannen, ein voller Monat ist 1, Anteile ergeben zusammen 1', () => {
  const r = randoms(51)
  for (let i = 0; i < RUNS; i++) {
    const whole = r.span()
    // An einem zufälligen Tag geteilt: Die beiden Teile sind zusammen das Ganze.
    const at = dayOf(dayNumber(whole.from) + r.int(days(whole) - 1))
    const parts: Span[] = at === whole.to ? [whole] : [{ from: whole.from, to: at }, { from: dayAfter(at), to: whole.to }]
    // Zwei getrennte Spannen bleiben in der Liste zwei, wenn ein Tag dazwischen fehlt; hier schließen sie an.
    assert.equal(parts.reduce((a, p) => a + measure('days', p), 0), measure('days', whole))
    assert.equal(measure('days', union(parts)), measure('days', whole))
    close(parts.reduce((a, p) => a + measure('degreeDays', p, table), 0), measure('degreeDays', whole, table), 'Gradtage additiv')
    close(parts.reduce((a, p) => a + measure('monthShares', p), 0), measure('monthShares', whole), 'einzeln gemessen dasselbe')

    const m = monthOf(r.day())
    assert.equal(measure('monthShares', { from: firstDay(m), to: lastDay(m) }), 1)
    // Der Anteil an einem Monat: Tage im Monat, über alle berührten Monate das Maß der Spanne.
    const o: OpenSpan = r.open()
    assert.equal(daysInMonthOf(o, m), daysIn(o, { from: firstDay(m), to: lastDay(m) }))
    assert.deepEqual(monthPart(o.from, o.to, m), { days: daysInMonthOf(o, m), of: daysInMonth(m) })
    let sum = 0
    for (let k = monthOf(whole.from); k <= monthOf(whole.to); k = addMonths(k, 1)) sum += daysInMonthOf(whole, k) / daysInMonth(k)
    assert.equal(sum, measure('monthShares', whole))
    const months = r.int(40)
    assert.equal(measure('monthShares', { from: firstDay(m), to: lastDay(addMonths(m, months)) }), months + 1, 'ganze Monate sind eine ganze Zahl')

    // Der Anteil: beide Seiten im selben Maß.
    for (const rule of ['days', 'monthShares'] as const) {
      close(parts.reduce((a, p) => a + share(rule, p, whole), 0), 1, `Anteile nach ${rule}`)
      assert.equal(share(rule, whole, whole), 1)
      assert.equal(share(rule, whole, null), 0, 'ohne Ganzes kein Anteil')
      const s = share(rule, parts[0] ?? whole, whole)
      assert.ok(s > 0 && s <= 1)
    }
    const heat = measure('degreeDays', whole, table)
    if (heat > 0) close(parts.reduce((a, p) => a + share('degreeDays', p, whole, table), 0), 1, 'Anteile nach Gradtagen')
    // Lücken zählen nicht mit.
    const list = union(r.list(5))
    assert.equal(measure('days', list), daySet(list).size)
  }
})

test('Wächter: calendar.ts ist das Innenleben von shared/time, niemand sonst importiert es', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const files = (dir: string): string[] => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
    const at = path.posix.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'dist' ? [] : files(at)
    return /\.(ts|tsx|mjs|js)$/.test(e.name) ? [at] : []
  })
  const found = ['shared', 'server/src', 'server/testing', 'server/test', 'client/src', 'scripts', 'mcp', 'desktop']
    .filter((dir) => fs.existsSync(path.join(root, dir)))
    .flatMap(files)
    .filter((file) => !file.startsWith('shared/time/') && /time\/calendar(\.ts)?['"]/.test(fs.readFileSync(path.join(root, file), 'utf8')))
  assert.deepEqual(found, [])
})

test('Jahr: 365 Tage, im Schaltjahr 366, auch an den Jahrhunderten', () => {
  assert.deepEqual([2023, 2024, 1900, 2000, 2100, 2400].map(daysInYear), [365, 366, 365, 366, 365, 366])
  for (let year = 1; year < 3000; year++) assert.equal(daysInYear(year), days({ from: `${String(year).padStart(4, '0')}-01-01`, to: `${String(year).padStart(4, '0')}-12-31` }))
})

test('Wochentag, Tag aus Zahlen, Monat als Zahl: gegen den Kalender der Laufzeit', () => {
  assert.deepEqual(['1970-01-01', '2025-01-01', '2024-02-29', '2000-01-01', '1899-12-31', '0001-01-01'].map(weekday), [4, 3, 4, 6, 0, 1])
  const r = randoms(31)
  for (let i = 0; i < RUNS; i++) {
    const d = r.span().from
    const at = new Date(`${d}T00:00:00Z`)
    assert.equal(weekday(d), at.getUTCDay(), d)
    const [y, m, day] = [Number(d.slice(0, 4)), Number(d.slice(5, 7)), Number(d.slice(8, 10))]
    assert.equal(dayAt(y, m, day), d)
    // Überlauf des Tages in beide Richtungen wie `Date.UTC`
    for (const off of [-400, -31, -1, 0, 1, 39, 60, 400]) assert.equal(dayAt(y, m, day + off), new Date(Date.UTC(y, m - 1, day + off)).toISOString().slice(0, 10), `${d} ${off}`)
    assert.equal(monthAt(monthNumber(d.slice(0, 7))), d.slice(0, 7))
    assert.equal(monthAt(monthNumber(d.slice(0, 7)) + 14), addMonths(d.slice(0, 7), 14))
  }
  assert.equal(dayAt(2025, 3, 0), '2025-02-28')
  for (const bad of [[2025, 13, 1], [2025, 0, 1], [2025.5, 1, 1], [2025, 1, NaN]] as const) assert.throws(() => dayAt(bad[0], bad[1], bad[2]), RangeError)
  assert.throws(() => monthNumber('2025-13'), RangeError)
  assert.throws(() => monthAt(1.5), RangeError)
})

// Was bisher `Date.parse(`${d}T00:00:00Z`) / 86400000` war (Art einer Einheit, Anteil einer geteilten Rechnung): dieselbe
// Zahl, und `NaN` genau dort, wo es bisher `NaN` war.
test('Nummer oder NaN: für jeden Text dasselbe wie bisher über den Kalender der Laufzeit', () => {
  const old = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86400000
  const r = randoms(77)
  const texts = ['2025-02-30', '2025-04-31', '2025-13-01', '2025-00-10', '2025-01-00', '2025-01-32', '2025-1-5', '', 'Sommer', '31.12.2025', '2025-07-01T00:00:00Z', ' 2025-07-01', '0001-01-01', '9999-12-31']
  for (let i = 0; i < RUNS; i++) texts.push(r.span().from)
  for (const d of texts) assert.equal(looseDayNumber(d), old(d), JSON.stringify(d))
  // Ein Jahr oder ein Monat allein las die Laufzeit als dessen Ersten; ein Tag ist das nicht.
  for (const none of ['2025', '2025-07', null, undefined, 20250101, {}]) assert.equal(looseDayNumber(none), NaN)
})
