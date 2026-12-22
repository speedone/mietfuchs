// Die Fälligkeit eines Monats wird gemerkt (#1084, `monthDue` in shared/rentDue.ts): Auf dem Messbestand `xl` fragten
// Mietkonto, Steuer und offene Posten sie für jedes Mietverhältnis und jeden Monat neu, Tag für Tag über Werktage und
// Feiertage, und das war ein gutes Viertel der ersten Anfrage nach dem Start. Gemerkt wird je Land, Monat und dem, was
// am Mietverhältnis darüber entscheidet. Geprüft wird über zufällige Mietverhältnisse mit festem Startwert gegen die
// Rechnung ohne Merken (mit `holidaysChecked`): dasselbe Ergebnis und dasselbe Protokoll der Rechtswerte, auch wenn
// mehrere Monate in ein Protokoll schreiben.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { holidaysCheckedOn, monthDue, type RentDueTerms } from '../../shared/rentDue.ts'
import { STATE_CODES } from '../../shared/holidays.ts'
import { createLawLog } from '../../shared/law/register.ts'
import { monthShare } from '../../shared/monthRate.ts'
import type { FederalState } from '../../shared/types.ts'

function random(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let x = s
    x = Math.imul(x ^ (x >>> 15), x | 1)
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
const pick = <T>(r: () => number, xs: readonly T[]): T => {
  const x = xs[Math.floor(r() * xs.length)]
  if (x === undefined) throw new Error('leere Auswahl')
  return x
}
const day = (r: () => number, from: number, to: number): string => {
  const ms = Date.UTC(from, 0, 1) + Math.floor(r() * (Date.UTC(to, 11, 31) - Date.UTC(from, 0, 1)) / 86400000) * 86400000
  return new Date(ms).toISOString().slice(0, 10)
}
const monthsOf = (t: RentDueTerms): string[] => {
  const out: string[] = []
  const last = (t.end ?? '2031-12-31').slice(0, 7)
  for (let m = t.start.slice(0, 7); m <= last; m = m.slice(5) === '12' ? `${Number(m.slice(0, 4)) + 1}-01` : `${m.slice(0, 4)}-${String(Number(m.slice(5)) + 1).padStart(2, '0')}`) out.push(m)
  return out
}

test('Fälligkeit gemerkt: dasselbe Ergebnis und Protokoll wie ohne Merken, über zufällige Mietverhältnisse', () => {
  const r = random(1084)
  const states: readonly (FederalState | null)[] = [...STATE_CODES, null]
  for (let n = 0; n < 120; n++) {
    const start = day(r, 1993, 2027)
    const end = r() < 0.4 ? day(r, Number(start.slice(0, 4)), 2031) : null
    const t: RentDueTerms = {
      start,
      end: end !== null && end < start ? start : end,
      contractDate: r() < 0.3 ? day(r, 1990, Number(start.slice(0, 4))) : null,
      rentDue: r() < 0.3 ? null : pick(r, ['startWorkday', 'dayOfMonth', 'inArrears'] as const),
      rentDueDay: Math.ceil(r() * 31),
      firstRentAtStart: r() < 0.3,
    }
    const state = pick(r, states)
    const remembered = createLawLog()
    const plain = createLawLog()
    const months = monthsOf(t).filter((m) => monthShare(t, m).days > 0)
    for (const month of months) {
      const asOf = day(r, Number(month.slice(0, 4)), Number(month.slice(0, 4)) + 1)
      const a = monthDue(t, month, state, asOf, { log: remembered })
      const b = monthDue(t, month, state, asOf, { log: plain, holidaysChecked: holidaysCheckedOn })
      assert.deepStrictEqual(a, b, `${JSON.stringify(t)} ${state} ${month} ${asOf}`)
    }
    assert.deepStrictEqual(remembered.values, plain.values, `Protokoll ${JSON.stringify(t)} ${state}`)
  }
})
