// Wächter: Ein Bestand ohne Umsatzsteuer rechnet wie `main` (Umsatzsteuer Stufe 1, Plan Task S1-1.1, Entscheidung E11).
// Die Fixture stammt vom Abzweig (server/scripts/vat-neutral-fixture.mjs); verglichen wird jeder Bestand nach Entfernen der
// Pfade, die mit der Umsatzsteuer nur hinzukommen (server/testing/vatNeutral.ts). Die Fixture wird nie auf dem Sammelzweig
// neu erzeugt, nur bei jedem Umstellen auf `main` in einem Worktree von `main`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { neutralProjection, neutralStocks, readNeutralFixture, stripVatPaths } from '../testing/vatNeutral.ts'

const stocks = neutralStocks()
assert.ok(stocks.length > 10, 'zu wenige Bestände - der Wächter wäre wirkungslos')

for (const stock of stocks) {
  test(`vat-neutral: jeder Golden-Bestand rechnet wie main (${stock})`, () => {
    const fixture = readNeutralFixture(stock)
    assert.deepStrictEqual(stripVatPaths(neutralProjection(stock), fixture), fixture)
  })
}

// Ab S1-6a (`Statement.charge`): costsCents === totalShareCents, balance.grossCents === balanceCents, alle Steuerfelder 0,
// prepayment.invoiced === false.
test('vat-neutral: charge entspricht den alten Feldern', { todo: 'ab S1-6a, wenn Statement.charge entsteht' })

test('vat-neutral: der Vergleich bemerkt eine geänderte Zahl', () => {
  const stock = stocks[0] ?? assert.fail('kein Bestand')
  const fixture = readNeutralFixture(stock)
  const changed = structuredClone(neutralProjection(stock))
  const settlement = changed.settlement as { totalCostsCents: number }
  settlement.totalCostsCents += 1
  assert.notDeepStrictEqual(stripVatPaths(changed, fixture), fixture)
})

test('vat-neutral: neue Pfade der Umsatzsteuer und die Fassung stören nicht', () => {
  const stock = stocks[0] ?? assert.fail('kein Bestand')
  const fixture = readNeutralFixture(stock)
  const r = structuredClone(neutralProjection(stock))
  const settlement = r.settlement as { statements: Record<string, unknown>[] }
  for (const st of settlement.statements) st.charge = { costsCents: 1 }
  const exportJson = r.exportJson as { version: number }
  exportJson.version = 2
  const stand = r.stand as { mietfuchsFormat: number }
  stand.mietfuchsFormat = 2
  assert.deepStrictEqual(stripVatPaths(r, fixture), fixture)
})
