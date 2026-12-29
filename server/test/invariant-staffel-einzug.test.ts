// Eine Stufe, die am Einzug schon von einer späteren abgelöst ist, und eine Stufe nach dem Auszug zählen nie (#1362). Sie
// entstehen, wenn Einzug oder Auszug nachträglich verschoben wird; vor dem Einzug gilt die letzte Stufe.
//
// S1 Abrechnung und Mietkonto sind mit solchen Stufen dieselben wie ohne sie, bei jeder Staffel des Mietverhältnisses.
// S2 Die Personentage sind die Summe Tag für Tag nach `personsAt`, auch bei beliebig liegenden Stufen.
//
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 60.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { personDaysInPeriod, personsAt } from '../src/kernel/context.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)
type Tenancy = TaxSource['tenancies'][number]
const MONTHLY = ['baseRents', 'prepayments', 'flatRates', 'heatingPrepayments', 'parkingRents', 'caretakerFees'] as const

const addDays = (iso: string, n: number): string => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)

// Nur, was in der Mietzeit gilt: die letzte Stufe bis zum Einzug und alle danach bis zum Auszug.
function valid<T extends { from: string }>(steps: readonly T[], start: string, end: string | null): T[] {
  const sorted = [...steps].sort((a, b) => (a.from < b.from ? -1 : 1))
  return sorted.filter((s, i) => {
    const next = sorted[i + 1]
    return (next === undefined || next.from > start) && (end === null || s.from <= end || i === 0)
  })
}

test('S1: Stufen vor dem Einzug und nach dem Auszug ändern weder Abrechnung noch Mietkonto', () => {
  let dropped = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const { source, periods } = randomTaxStock(makeRng(seed * 7919))
    const r = makeRng(seed + 1362)
    const int = (n: number): number => Math.floor(r() * n)
    // Stufen rund um die Mietzeit: bis zu 700 Tage vor dem Einzug, dazu eine im ersten Jahr und eine nach dem Auszug.
    const days = (t: Tenancy): string[] => [...new Set([
      addDays(t.start, -300 - int(400)), addDays(t.start, -40 - int(200)), addDays(t.start, int(300)), ...(t.end === null ? [] : [addDays(t.end, 1 + int(200))]),
    ])]
    // Einzug und Auszug nachträglich in die abgerechneten Jahre verschoben.
    const moved = source.tenancies.map((t): Tenancy => {
      const start = addDays('2024-01-01', int(900))
      return { ...t, start, end: r() < 0.5 ? null : addDays(start, 60 + int(700)) }
    })
    const messy = moved.map((t): Tenancy => ({
      ...t, parking: 'separate',
      personHistory: days(t).map((from) => ({ from, persons: int(6) })),
      ...Object.fromEntries(MONTHLY.map((k) => [k, [...new Set(days(t).map((d) => d.slice(0, 7)))].map((from) => ({ from, monthlyCents: 1000 + int(90000) }))])),
    }))
    const clean = messy.map((t): Tenancy => {
      const next = {
        ...t, personHistory: valid(t.personHistory, t.start, t.end),
        ...Object.fromEntries(MONTHLY.map((k) => [k, valid(t[k] ?? [], t.start.slice(0, 7), t.end?.slice(0, 7) ?? null)])),
      }
      dropped += t.personHistory.length - next.personHistory.length
      return next
    })
    for (const p of periods) {
      const a = snapshotFor({ ...source, tenancies: messy }, TAX_STOCK_PROPERTY, p)
      const b = snapshotFor({ ...source, tenancies: clean }, TAX_STOCK_PROPERTY, p)
      assert.deepEqual(computeSettlement(a), computeSettlement(b), `Startwert ${seed}, ${p.key}`)
      assert.deepEqual(rentLedger(a), rentLedger(b), `Startwert ${seed}, ${p.key}: Mietkonto`)
    }
  }
  assert.ok(dropped > TO - FROM, `zu wenige überholte Stufen (${dropped})`)
})

test('S2: Personentage sind die Summe über jeden Tag der Mietzeit', () => {
  for (let seed = FROM; seed <= TO; seed++) {
    const r = makeRng(seed + 5000)
    const int = (n: number): number => Math.floor(r() * n)
    const start = addDays('2024-01-01', int(900))
    const end = r() < 0.5 ? null : addDays(start, int(500))
    const personHistory = Array.from({ length: 1 + int(5) }, () => ({ from: addDays('2023-06-01', int(1400)), persons: int(6) }))
    const t = { id: 't', unitId: 'u', tenantName: 'T', persons: 1, personHistory, start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
    let sum = 0
    for (let d = '2025-01-01'; d <= '2025-12-31'; d = addDays(d, 1)) if (d >= start && (end === null || d <= end)) sum += personsAt(t, d)
    assert.equal(personDaysInPeriod(t, '2025-01-01', '2025-12-31'), sum, `Startwert ${seed}`)
  }
})
