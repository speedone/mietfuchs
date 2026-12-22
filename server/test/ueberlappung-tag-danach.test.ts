// Die Tagesabdeckung eines Zählers (`coveredDaysOf` in calc.ts) rechnet je Segment die Tage nach seiner ersten Ablesung
// bis zu seiner letzten im Zeitraum. #1084: ohne den Umweg über einen Text für den Tag danach (`overlapDaysAfter` in
// shared/monthRate.ts). Geprüft über zufällige Tage mit festem Startwert, Monats-, Jahres- und Schaltjahresgrenzen
// eingeschlossen, gegen die bisherige Rechnung; ein Tag in anderer Form bleibt bei ihr (`null`).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { overlapDays, overlapDaysAfter } from '../../shared/monthRate.ts'
import { makeRng } from '../testing/rentStock.ts'

const MS_DAY = 86400000
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)
const before = (aAfter: string, aEnd: string, bStart: string, bEnd: string): number =>
  overlapDays(dayOf(Date.parse(`${aAfter}T00:00:00Z`) + MS_DAY), aEnd, bStart, bEnd)

test('overlapDaysAfter: wie die Rechnung über den Tag danach, über zufällige Tage', () => {
  const rnd = makeRng(1084)
  const base = Date.UTC(2019, 0, 1)
  const day = () => dayOf(base + Math.floor(rnd() * 3000) * MS_DAY)
  const edges = ['2019-12-31', '2020-01-01', '2020-02-28', '2020-02-29', '2020-03-01', '2021-02-28', '2021-03-01', '2023-12-31', '2024-01-01']
  const pick = () => (rnd() < 0.3 ? edges[Math.floor(rnd() * edges.length)] ?? '2020-01-01' : day())
  for (let i = 0; i < 20000; i++) {
    const [a, b, c, d] = [pick(), pick(), pick(), pick()]
    assert.equal(overlapDaysAfter(a, b, c, d), before(a, b, c, d), `${a} ${b} ${c} ${d}`)
  }
})

test('overlapDaysAfter: ein Tag in anderer Form bleibt bei der bisherigen Rechnung', () => {
  for (const odd of ['2024-1-05', '2024-01-05T00:00:00Z', '', 'gestern']) {
    assert.equal(overlapDaysAfter(odd, '2024-12-31', '2024-01-01', '2024-12-31'), null, odd)
    assert.equal(overlapDaysAfter('2024-01-01', odd, '2024-01-01', '2024-12-31'), null, odd)
  }
})
