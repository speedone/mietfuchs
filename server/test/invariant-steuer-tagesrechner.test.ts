// Gegenprobe zur Anlage V über Zufallsbestände: Privater Teil und Kürzung jeder Position gegen den unabhängigen Rechner, der die Regeln Tag
// für Tag anwendet (testing/taxByDay.ts). Die Quote selbst steht im Blatt; ihre Definition prüft calc-steuer-verbilligt.test.ts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { caretakerOutsideStock, cheapNotAgreedStock, cheapOutsideStock, ownershipDistributionStock } from '../testing/branchStocks.ts'
import { eachDay } from '../testing/dayByDay.ts'
import { taxByDay } from '../testing/taxByDay.ts'

test('Privater Teil und Kürzung jeder Position stimmen mit der Tagesrechnung überein', () => {
  const failures: string[] = []
  const seen = new Map<string, number>()
  for (let seed = 1; seed <= 260; seed++) for (const [name, stock] of [['außerhalb', cheapOutsideStock], ['nicht vereinbart', cheapNotAgreedStock], ['selbst erledigt', caretakerOutsideStock], ['Kauf und Verkauf', ownershipDistributionStock]] as const) {
    const { source, year } = stock(seed)
    const propertyId = source.properties?.[0]?.id ?? assert.fail('kein Objekt')
    const period = calendarYearPeriod(year)
    const report = taxReportFor(source, propertyId, year)
    if (report.cheapRent?.quoteYear !== undefined) continue
    const snapshot = snapshotFor(source, propertyId, period)
    const owned = report.cheapRent?.owned
    const splits = (report.cheapRent?.units ?? []).flatMap((u) => u.tenancies).filter((t) => t.verdict === 'split')
    const rates = new Map(splits.map((t) => [t.tenancyId, Math.min(1, 1 - t.entgeltCents / t.comparisonCents)]))
    for (const row of report.expenses.items) {
      const item = snapshot.costItems.find((x) => x.id === row.costItemId)
      const expected = item && taxByDay(snapshot, item, new Set(rates.keys()), owned ?? period)
      if (!item || !expected) continue
      seen.set(item.key, (seen.get(item.key) ?? 0) + 1)
      if (row.gratuitousCents) seen.set(name, (seen.get(name) ?? 0) + 1)
      const deductible = row.amountCents - row.privateCents
      const raw = [...expected.shares].reduce((a, [id, x]) => a + x * item.amountCents * (rates.get(id) ?? 0), 0)
      const cut = deductible >= 0 ? Math.min(Math.max(raw, 0), deductible) : Math.max(Math.min(raw, 0), deductible)
      // Die Abrechnung bucht volle Cent; hochgerechnet auf die Besitzzeit wiegen sie mehr. Dazu die Quote aus gerundeten Beträgen.
      const limit = 2 + splits.length * (1 + (owned ? 365 / eachDay(owned.from, owned.to).length : 0)) + splits.reduce((a, t) => a + (3 * Math.abs(item.amountCents)) / t.comparisonCents, 0)
      for (const [what, got, want] of [['privat', row.privateCents, expected.privateShare * item.amountCents], ['gekürzt', row.gratuitousCents ?? 0, cut]] as const) {
        if (Math.abs(got - want) > limit) failures.push(`${name}, Startwert ${seed}, ${item.id} (${item.key}), ${what}: ${got} statt ${want.toFixed(1)} von ${item.amountCents}`)
      }
    }
  }
  assert.deepEqual(failures.slice(0, 8), [], `${failures.length} Abweichungen`)
  for (const key of ['area', 'units', 'persons', 'custom', 'direct', 'meter', 'außerhalb', 'nicht vereinbart', 'Kauf und Verkauf']) assert.ok((seen.get(key) ?? 0) >= 60, `${key}: ${seen.get(key)}`)
  assert.ok((seen.get('devices') ?? 0) >= 20, `devices: ${seen.get('devices')}`)
})
