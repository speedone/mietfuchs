// Personentage mit gebrochenen Personenzahlen (#1343, Durchsicht): Seit die Personenstaffel über die Zeitleiste gezählt
// wird, fasst sie aufeinanderfolgende Stufen mit derselben Zahl zusammen. Mit ganzen Zahlen ist das dieselbe Summe. Mit
// gebrochenen (1,5 Personen) kann die letzte Stelle der Gleitkommazahl anders sein: 1,5 × 30 + 1,5 × 43 ist dasselbe,
// 0,3 × 2 + 0,3 × 363 aber 109,49999999999999 statt 0,3 × 365 = 109,5. Gezeigt wird hier, dass daran kein Cent hängt:
// Der Kern von 0.29.0 summiert je Stufe, der von heute je Abschnitt, und über zufällige Bestände mit gebrochenen
// Zahlen und doppelten Stufen stimmt jeder Anteil auf den Cent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement } from '../src/calc.ts'
import { personDaysInPeriod } from '../src/kernel/context.ts'
import { snapshotFor, type SnapshotTenancy } from '../src/snapshot.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { loadKernelBundle } from '../testing/kernelBundles.ts'
import { makeRng } from '../../shared/testing/random.ts'

type Source = Parameters<typeof snapshotFor>[0]
const H = 'h'

test('Gebrochene Personenzahl: die letzte Stelle der Personentage kann abweichen', () => {
  const t = { id: 't', unitId: 'u', tenantName: 'T', persons: 0.3, start: '2025-01-01', end: null, prepayments: [], prepaymentOverrides: {}, personHistory: [{ from: '2025-01-01', persons: 0.3 }, { from: '2025-01-03', persons: 0.3 }] } as unknown as SnapshotTenancy
  // Zusammengefasst: 0,3 × 365 = 109,5. Je Stufe wären es 0,3 × 2 + 0,3 × 363 = 109,49999999999999.
  assert.equal(personDaysInPeriod(t, '2025-01-01', '2025-12-31'), 0.3 * 365)
  assert.notEqual(0.3 * 2 + 0.3 * 363, 0.3 * 365)
  assert.ok(Math.abs(0.3 * 2 + 0.3 * 363 - 0.3 * 365) < 1e-9)
})

test('Gebrochene Personenzahlen: kein Anteil ändert sich um einen Cent gegenüber der Summe je Stufe (Kern von 0.29.0)', async () => {
  const old = (await loadKernelBundle('kern029')).modules as { calc: { computeSettlement: typeof computeSettlement }, snapshot: { snapshotFor: typeof snapshotFor } }
  let lastDigit = 0
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = makeRng(seed * 131 + 1343)
    const int = (n: number): number => Math.floor(rnd() * n)
    const day = (n: number): string => new Date(Date.UTC(2025, 0, 1 + n)).toISOString().slice(0, 10)
    const fractions = [0.1, 0.3, 0.5, 0.7, 1.1, 1.5, 2.3, 2.5, 3.7]
    const tenancies = Array.from({ length: 2 + int(3) }, (_, i) => {
      const persons = fractions[int(fractions.length)] ?? 1.5
      // Dieselbe Zahl in mehreren Stufen hintereinander (eine Änderung, die keine war), dazu eine echte Änderung.
      const steps = [10 + int(100), 130 + int(100), 250 + int(100)].map((n, k) => ({ from: day(n), persons: k === 2 && int(2) === 0 ? fractions[int(fractions.length)] ?? 1 : persons }))
      return { id: `t${i}`, unitId: `u${i}`, tenantName: `T${i}`, persons, personHistory: [{ from: '2024-01-01', persons }, ...steps], start: '2024-01-01', end: int(4) === 0 ? day(200 + int(160)) : null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }
    })
    const source = {
      properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null }],
      units: tenancies.map((t) => ({ id: t.unitId, propertyId: H, name: t.unitId, areaM2: 50, participates: true })),
      tenancies, meters: [], readings: [], payments: [], closedSettlements: [],
      costItems: [{ id: 'p', propertyId: H, period: calendarPeriod(2025), category: 'Müllabfuhr', description: 'Müll', amountCents: 100003 + int(900000), key: 'persons' }],
    } as unknown as Source
    const period = calendarYearPeriod(2025)
    const cents = (r: ReturnType<typeof computeSettlement>): [string, number][] => r.statements.map((s): [string, number] => [s.tenancyId, s.rows[0]?.shareCents ?? 0])
    const [now, then] = [computeSettlement(snapshotFor(source, H, period)), old.calc.computeSettlement(old.snapshot.snapshotFor(source, H, period))]
    assert.deepEqual(cents(now), cents(then), `Startwert ${seed}`)
    assert.deepEqual(now.statements.map((s) => s.totalShareCents), then.statements.map((s) => s.totalShareCents))
    if (now.statements.some((s, i) => s.personDays !== then.statements[i]?.personDays)) lastDigit++
  }
  // Der Fall kommt in den Beständen wirklich vor, sonst zeigte der Test nichts.
  assert.ok(lastDigit > 10, `${lastDigit} Bestände mit Personentagen, die sich in der letzten Stelle unterscheiden`)
})
