// Die Tagesabdeckung eines Zählers (`coveredDaysOf` in calc.ts) rechnet je Segment die Tage nach seiner ersten Ablesung
// bis zu seiner letzten im Zeitraum, denn eine Ablesung gilt zum Tagesende (`daysAfterIn`). #1084: ohne den Umweg über
// einen Text für den Tag danach. Geprüft über zufällige Tage mit festem Startwert, Monats-, Jahres- und
// Schaltjahresgrenzen eingeschlossen, gegen die Rechnung über den Tag danach.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { daysAfterIn } from '../src/kernel/readings.ts'
import { dayAfter } from '../../shared/time/day.ts'
import { daysIn } from '../../shared/time/span.ts'
import { makeRng } from '../../shared/testing/random.ts'

const MS_DAY = 86400000
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

test('daysAfterIn: wie die Rechnung über den Tag danach, über zufällige Tage', () => {
  const rnd = makeRng(1084)
  const base = Date.UTC(2019, 0, 1)
  const day = () => dayOf(base + Math.floor(rnd() * 3000) * MS_DAY)
  const edges = ['2019-12-31', '2020-01-01', '2020-02-28', '2020-02-29', '2020-03-01', '2021-02-28', '2021-03-01', '2023-12-31', '2024-01-01']
  const pick = () => (rnd() < 0.3 ? edges[Math.floor(rnd() * edges.length)] ?? '2020-01-01' : day())
  for (let i = 0; i < 20000; i++) {
    const [a, b, c, d] = [pick(), pick(), pick(), pick()]
    assert.equal(daysAfterIn(a, b, c, d), daysIn({ from: dayAfter(a), to: b }, { from: c, to: d }), `${a} ${b} ${c} ${d}`)
  }
})

test('daysAfterIn: ein Tag in anderer Form wirft, statt still 0 zu ergeben', () => {
  for (const odd of ['2024-1-05', '2024-01-05T00:00:00Z', '', 'gestern']) {
    assert.throws(() => daysAfterIn(odd, '2024-12-31', '2024-01-01', '2024-12-31'), RangeError, odd)
    assert.throws(() => daysAfterIn('2024-01-01', odd, '2024-01-01', '2024-12-31'), RangeError, odd)
  }
})
