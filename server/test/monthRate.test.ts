// Soll je Bestandteil mit Steuer (#316, Spezifikation 5.4, Plan S1-3.1): `monthSollWithVat` rechnet zuerst die Rate nach
// der Monatsregel (`rateInMonth`, im angebrochenen Monat nach Tagen) und dann die Steuer darauf, je Bestandteil. Bei
// `onTop: 'yes'` kommt die Steuer hinzu (round(Rate × Satz / 100)), sonst steckt sie in der Rate (round(Rate × Satz /
// (100 + Satz)), UStAE 10.1 Abs. 3 Satz 4, Plan E21). Ohne Behandlung bleibt `monthSoll` wie bisher.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthSoll, monthSollWithVat, vatOfRate, type MonthlySchedule } from '../../shared/monthRate.ts'
import type { MonthVat, VatOnTop } from '../../shared/types.ts'

const taxed = (month: string, onTop: VatOnTop = 'yes', rate = 19): MonthVat => ({ month, taxable: true, rate, share: 1, onTop, fallback: null, wouldBeRate: rate })
const exempt = (month: string): MonthVat => ({ month, taxable: false, rate: 0, share: 1, onTop: 'no', fallback: null, wouldBeRate: 0 })
const from = (monthlyCents: number, at = '2026-01'): MonthlySchedule[] => [{ from: at, monthlyCents }]

test('Soll Fall B: 50,00 zuzüglich Steuer', () => {
  const t = { start: '2026-01-01', end: null, parking: 'separate' as const, parkingRents: from(5000) }
  const r = monthSollWithVat(t, '2026-03', taxed('2026-03'))
  assert.equal(r.gross.parkingRent, 5950)
  assert.equal(r.vat.parkingRent, 950)
  const miete = monthSollWithVat({ start: '2026-01-01', end: null, baseRents: from(5000) }, '2026-03', taxed('2026-03'))
  assert.equal(miete.gross.baseRent, 5950)
  assert.equal(miete.vat.baseRent, 950)
})

test('Soll B2: 50,00 enthalten, Steuer herausgerechnet', () => {
  for (const onTop of ['no', 'unknown'] as const) {
    const r = monthSollWithVat({ start: '2026-01-01', end: null, parking: 'separate', parkingRents: from(5000) }, '2026-03', taxed('2026-03', onTop))
    assert.equal(r.gross.parkingRent, 5000, onTop)
    assert.equal(r.vat.parkingRent, 798, onTop)
  }
})

test('Soll Laden C: Kaltmiete und Vorauszahlung je mit Steuer, Summe 2.023,00', () => {
  const r = monthSollWithVat({ start: '2026-01-01', end: null, baseRents: from(150000), prepayments: from(20000) }, '2026-05', taxed('2026-05'))
  assert.deepEqual(r.gross, { prepayment: 23800, heatingPrepayment: 0, baseRent: 178500, flatRate: 0, parkingRent: 0 })
  assert.deepEqual(r.vat, { prepayment: 3800, heatingPrepayment: 0, baseRent: 28500, flatRate: 0, parkingRent: 0 })
  assert.equal(Object.values(r.gross).reduce((a, b) => a + b, 0), 202300)
})

test('Soll: alle fünf Bestandteile tragen Steuer', () => {
  const t = {
    start: '2026-01-01', end: null, baseRents: from(10000), prepayments: from(2000), flatRates: from(3000), heatingPrepayments: from(4000),
    parking: 'separate' as const, parkingRents: from(5000),
  }
  const r = monthSollWithVat(t, '2026-02', taxed('2026-02'))
  assert.deepEqual(r.vat, { prepayment: 380, heatingPrepayment: 760, baseRent: 1900, flatRate: 570, parkingRent: 950 })
})

test('Soll im angebrochenen Monat: erst die Rate nach Tagen, dann die Steuer', () => {
  // Einzug am 27.03.: 5 von 31 Tagen. Rate round(5000 × 5/31) = 806, Steuer round(806 × 0,19) = 153, brutto 959.
  // Andersherum (erst brutto 5950, dann nach Tagen) wären es 960.
  const r = monthSollWithVat({ start: '2026-03-27', end: null, baseRents: from(5000) }, '2026-03', taxed('2026-03'))
  assert.equal(r.gross.baseRent, 959)
  assert.equal(r.vat.baseRent, 153)
})

test('Soll steuerfrei: keine Steuer, Brutto wie bisher', () => {
  const t = { start: '2026-01-01', end: null, baseRents: from(150000), prepayments: from(20000) }
  const r = monthSollWithVat(t, '2026-05', exempt('2026-05'))
  assert.deepEqual(r.gross, monthSoll(t, '2026-05'))
  assert.ok(Object.values(r.vat).every((v) => v === 0))
})

test('vatOfRate: zuzüglich, enthalten, steuerfrei, Gutschrift symmetrisch', () => {
  assert.deepEqual(vatOfRate(5000, taxed('2026-03')), { grossCents: 5950, vatCents: 950 })
  assert.deepEqual(vatOfRate(5000, taxed('2026-03', 'no')), { grossCents: 5000, vatCents: 798 })
  assert.deepEqual(vatOfRate(5000, exempt('2026-03')), { grossCents: 5000, vatCents: 0 })
  assert.deepEqual(vatOfRate(-5000, taxed('2026-03')), { grossCents: -5950, vatCents: -950 })
  assert.deepEqual(vatOfRate(0, taxed('2026-03')), { grossCents: 0, vatCents: 0 })
  // 16 % im zweiten Halbjahr 2020 (G3): der Satz kommt aus der Behandlung, nicht aus einer Zahl hier.
  assert.deepEqual(vatOfRate(115000, taxed('2020-08', 'yes', 16)), { grossCents: 133400, vatCents: 18400 })
})

// Ohne Behandlung ist `monthSoll` dieselbe Funktion wie vorher: Zufallsbestand mit festem Startwert.
function mulberry(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Soll ohne Behandlung unverändert (Zufallsbestand)', () => {
  const rnd = mulberry(316)
  const int = (n: number) => Math.floor(rnd() * n)
  const pad = (n: number) => String(n).padStart(2, '0')
  const schedule = (): MonthlySchedule[] => Array.from({ length: 1 + int(3) }, () => ({ from: `2026-${pad(1 + int(12))}`, monthlyCents: int(200000) - 5000 }))
  for (let i = 0; i < 300; i++) {
    const start = `2026-${pad(1 + int(12))}-${pad(1 + int(28))}`
    const end = rnd() < 0.5 ? null : `2027-${pad(1 + int(12))}-${pad(1 + int(28))}`
    const t = {
      start, end, baseRents: schedule(), prepayments: schedule(), flatRates: rnd() < 0.3 ? schedule() : undefined,
      heatingPrepayments: rnd() < 0.5 ? schedule() : undefined, parking: rnd() < 0.5 ? 'separate' as const : 'included' as const, parkingRents: schedule(),
    }
    const month = `${2026 + int(2)}-${pad(1 + int(12))}`
    const before = monthSoll(t, month)
    assert.deepEqual(monthSoll(t, month, null), before)
    assert.deepEqual(monthSollWithVat(t, month, null).gross, before)
    assert.deepEqual(monthSollWithVat(t, month, exempt(month)).gross, before)
    assert.deepEqual(monthSoll(t, month, taxed(month)), monthSollWithVat(t, month, taxed(month)).gross)
  }
})
