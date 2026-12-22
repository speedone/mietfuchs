// Ein Bestandteil des Solls (#1084, `monthSollOf` in shared/monthRate.ts) ist dieselbe Zahl wie der Bestandteil aus
// `monthSoll`: Die Tilgung abgeschlossener Abrechnungen (absorbedPrepayments.ts) fragt je Monat nur Vorauszahlung und
// Heizvorauszahlung und rechnete dafür alle fünf. Geprüft über zufällige Mietverhältnisse mit festem Startwert, mit und ohne
// Umsatzsteuer, Stellplatz und angebrochene Monate.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthSoll, monthSollOf, type SollComponent, type SollTenancy } from '../../shared/monthRate.ts'
import type { MonthVat } from '../../shared/types.ts'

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
const month = (y: number, m: number): string => `${y}-${String(m).padStart(2, '0')}`
const COMPONENTS: readonly SollComponent[] = ['prepayment', 'heatingPrepayment', 'baseRent', 'flatRate', 'parkingRent']

test('monthSollOf: jeder Bestandteil wie aus monthSoll, über zufällige Mietverhältnisse', () => {
  const r = random(1084)
  let compared = 0
  for (let i = 0; i < 300; i++) {
    const start = `${2019 + Math.floor(r() * 4)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
    const end = r() < 0.5 ? null : `${2023 + Math.floor(r() * 3)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
    const schedule = () => (r() < 0.2 ? undefined : Array.from({ length: Math.floor(r() * 3) }, () => ({ from: month(2018 + Math.floor(r() * 8), 1 + Math.floor(r() * 12)), monthlyCents: Math.floor(r() * 90000) - (r() < 0.1 ? 50000 : 0) })))
    const vatMonths: MonthVat[] | undefined = r() < 0.3
      ? Array.from({ length: 24 }, (_, k): MonthVat => ({ month: month(2022 + Math.floor(k / 12), 1 + (k % 12)), taxable: r() < 0.7, rate: r() < 0.5 ? 19 : 7, share: r() < 0.5 ? 1 : 0.6, onTop: r() < 0.5 ? 'yes' : 'no', fallback: null, wouldBeRate: 19 }))
      : undefined
    const parking = r() < 0.3 ? 'separate' : r() < 0.5 ? 'included' : null
    const t: SollTenancy = {
      start, end, parking,
      ...withSchedule('prepayments', schedule()), ...withSchedule('heatingPrepayments', schedule()), ...withSchedule('baseRents', schedule()),
      ...withSchedule('flatRates', schedule()), ...withSchedule('parkingRents', schedule()),
      ...(vatMonths === undefined ? {} : { vatMonths }),
    }
    for (let y = 2018; y <= 2026; y++) {
      for (let m = 1; m <= 12; m++) {
        const whole = monthSoll(t, month(y, m))
        for (const c of COMPONENTS) {
          assert.equal(monthSollOf(t, month(y, m), c), whole[c], `${JSON.stringify(t)} ${month(y, m)} ${c}`)
          compared++
        }
      }
    }
  }
  assert.ok(compared > 100000)
})

function withSchedule<K extends string>(key: K, value: SollTenancy['prepayments']): Partial<Record<K, SollTenancy['prepayments']>> {
  if (value === undefined) return {}
  const out: Partial<Record<K, SollTenancy['prepayments']>> = {}
  out[key] = value
  return out
}
