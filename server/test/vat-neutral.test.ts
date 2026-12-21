// Wächter: Ein Bestand ohne Umsatzsteuer rechnet wie `main` (Umsatzsteuer Stufe 1, Plan Task S1-1.1, Entscheidung E11).
// Die Fixture stammt vom Abzweig (server/scripts/vat-neutral-fixture.mjs); verglichen wird jeder Bestand nach Entfernen der
// Pfade, die mit der Umsatzsteuer nur hinzukommen (server/testing/vatNeutral.ts). Die Fixture wird nie auf dem Sammelzweig
// neu erzeugt, nur bei jedem Umstellen auf `main` in einem Worktree von `main`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Statement, StatementCharge } from '../../shared/types.ts'
import { chargeOf } from '../../shared/vat.ts'
import { neutralProjection, neutralStocks, OVERVIEW_VAT_COLUMNS, readNeutralFixture, stripVatPaths, withoutVatColumns } from '../testing/vatNeutral.ts'

const stocks = neutralStocks()

// #1081: Die Anschreiben sagen seit dem Abzweig der Fixture „Betriebskosten“ statt „Nebenkosten“ (bewusst, CHANGELOG). Nur
// unter `letters` und nur diese drei Begriffe werden in der Fixture umbenannt; jede andere Abweichung bleibt ein Befund.
const RENAMED: [RegExp, string][] = [[/Nebenkostenabrechnung/g, 'Betriebskostenabrechnung'], [/Nebenkostenvorauszahlung/g, 'Betriebskostenvorauszahlung'], [/übrigen Nebenkosten/g, 'übrigen Betriebskosten']]
function renameInLetters(value: unknown, inLetters = false): unknown {
  if (typeof value === 'string') return inLetters ? RENAMED.reduce((text, [from, to]) => text.replace(from, to), value) : value
  if (Array.isArray(value)) return value.map((v) => renameInLetters(v, inLetters))
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renameInLetters(v, inLetters || k === 'letters')]))
  return value
}
// #1097: Auch Rechenweg der Steuer und Grund ohne Abrechnung sagen „Betriebskosten“. Nur diese Wendungen werden überall
// umbenannt; „alle Nebenkosten“ (fester Wert der CSV) und der Titel der Regel zum Kabelfernsehen bleiben.
const RENAMED_1097: [RegExp, string][] = [
  [/laut Nebenkostenabrechnung/g, 'laut Betriebskostenabrechnung'], [/Die Nebenkostenabrechnung (verteilt|hat diese Position)/g, 'Die Betriebskostenabrechnung $1'],
  [/Nebenkosten (als Pauschale|in der Miete enthalten|abgerechnet)/g, 'Betriebskosten $1'],
]
function rename1097(value: unknown): unknown {
  if (typeof value === 'string') return RENAMED_1097.reduce((text, [from, to]) => text.replace(from, to), value)
  if (Array.isArray(value)) return value.map(rename1097)
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rename1097(v)]))
  return value
}
const fixtureOf = (stock: string): ReturnType<typeof readNeutralFixture> => rename1097(renameInLetters(readNeutralFixture(stock))) as ReturnType<typeof readNeutralFixture>

assert.ok(stocks.length > 10, 'zu wenige Bestände - der Wächter wäre wirkungslos')

for (const stock of stocks) {
  test(`vat-neutral: jeder Golden-Bestand rechnet wie main (${stock})`, () => {
    const fixture = fixtureOf(stock)
    assert.deepStrictEqual(stripVatPaths(neutralProjection(stock), fixture), fixture)
  })
}

// Ab S1-6a (`Statement.charge`): costsCents === totalShareCents, balance.grossCents === balanceCents, alle Steuerfelder 0,
// prepayment.invoiced === false. Ohne Steuerstaffel fehlt `charge`, gelesen wird über `chargeOf`.
test('vat-neutral: charge entspricht den alten Feldern', () => {
  let n = 0
  for (const stock of stocks) {
    const settlement = neutralProjection(stock).settlement as { statements: (Statement & { charge?: StatementCharge })[] } | undefined
    for (const st of settlement?.statements ?? []) {
      assert.equal(st.charge, undefined, `${stock}: ohne Umsatzsteuer kein charge`)
      const c = chargeOf(st)
      assert.equal(c.costsCents, st.totalShareCents, stock)
      assert.equal(c.balance.grossCents, st.balanceCents, stock)
      assert.deepEqual([c.netCents, c.outputVatCents, c.assignedInputVatCents, c.prepayment.vatCents, c.balance.vatCents, c.byRate.length], [0, 0, 0, 0, 0, 0], stock)
      assert.equal(c.prepayment.invoiced, false, stock)
      n++
    }
  }
  assert.ok(n > 10, 'zu wenige Mieter geprüft')
})

test('vat-neutral: der Vergleich bemerkt eine geänderte Zahl', () => {
  const stock = stocks[0] ?? assert.fail('kein Bestand')
  const fixture = fixtureOf(stock)
  const changed = structuredClone(neutralProjection(stock))
  const settlement = changed.settlement as { totalCostsCents: number }
  settlement.totalCostsCents += 1
  assert.notDeepStrictEqual(stripVatPaths(changed, fixture), fixture)
})

test('vat-neutral: neue Pfade der Umsatzsteuer und die Fassung stören nicht', () => {
  const stock = stocks[0] ?? assert.fail('kein Bestand')
  const fixture = fixtureOf(stock)
  const r = structuredClone(neutralProjection(stock))
  const settlement = r.settlement as { statements: Record<string, unknown>[] }
  for (const st of settlement.statements) st.charge = { costsCents: 1 }
  const exportJson = r.exportJson as { version: number }
  exportJson.version = 2
  const stand = r.stand as { mietfuchsFormat: number }
  stand.mietfuchsFormat = 2
  assert.deepStrictEqual(stripVatPaths(r, fixture), fixture)
})

// #945: Der Block `backPaymentDebit` kam nach der Fixture hinzu. Er wird übergangen, solange die Fixture ihn nicht kennt,
// und verglichen, sobald sie ihn enthält.
test('vat-neutral: später hinzugekommener Block wird erst verglichen, wenn die Fixture ihn kennt', () => {
  const stock = stocks[0] ?? assert.fail('kein Bestand')
  const now = neutralProjection(stock)
  const fixture = structuredClone(fixtureOf(stock))
  const letters = fixture.letters as Record<string, { texts: Record<string, string> }>
  const texts = Object.values(letters)[0]?.texts ?? assert.fail('kein Anschreiben in der Fixture')
  assert.ok(!('backPaymentDebit' in texts), 'die Fixture kennt den Block schon - Test anpassen')
  assert.deepStrictEqual(stripVatPaths(now, fixture), fixture)
  texts.backPaymentDebit = 'anderer Text'
  assert.notDeepStrictEqual(stripVatPaths(now, fixture), fixture)
})

// Durchsicht M3: Die Übersichts-CSV weicht von `main` nur um die neun leeren Spalten am Ende ab (Kopf mit ihren Namen).
test('vat-neutral: Übersichts-CSV wie main bis auf genau neun leere Spalten der Umsatzsteuer am Ende', () => {
  let lines = 0
  for (const stock of stocks) {
    const fixture = fixtureOf(stock)
    const pairs: [unknown, unknown][] = []
    const walk = (now: unknown, old: unknown, key = ''): void => {
      if (key === 'overviewCsv') { pairs.push([now, old]); return }
      if (now === null || typeof now !== 'object' || old === null || typeof old !== 'object') return
      for (const [k, v] of Object.entries(now)) walk(v, Reflect.get(old, k), k)
    }
    walk(neutralProjection(stock), fixture)
    assert.ok(pairs.length > 0, `${stock}: keine Übersicht`)
    for (const [now, old] of pairs) {
      for (const which of ['open', 'closed']) {
        const a = String(Reflect.get(now as object, which)).split('\r\n')
        const b = String(Reflect.get(old as object, which)).split('\r\n')
        assert.equal(a.length, b.length, stock)
        a.forEach((line, i) => {
          if (line === '') return
          const cells = line.split(';')
          assert.equal(cells.length, (b[i] ?? '').split(';').length + OVERVIEW_VAT_COLUMNS.length, `${stock} ${which} Zeile ${i}`)
          assert.equal(cells.slice(0, -OVERVIEW_VAT_COLUMNS.length).join(';'), b[i], `${stock} ${which} Zeile ${i}`)
          assert.deepEqual(cells.slice(-OVERVIEW_VAT_COLUMNS.length), i === 0 ? OVERVIEW_VAT_COLUMNS : OVERVIEW_VAT_COLUMNS.map(() => ''), `${stock} ${which} Zeile ${i}`)
          lines++
        })
      }
    }
  }
  assert.ok(lines > 50, 'zu wenige Zeilen geprüft')
})

test('vat-neutral: ein Wert in den Spalten der Umsatzsteuer fällt auf', () => {
  const head = ['A', ...OVERVIEW_VAT_COLUMNS].join(';')
  assert.equal(withoutVatColumns(`${head}\r\nx;;;;;;;;;\r\n`), 'A\r\nx\r\n')
  const filled = `${head}\r\nx;;;;;;;;;R-1\r\n`
  assert.equal(withoutVatColumns(filled), filled)
})

// #1097: Nur die genannten Wendungen, der feste Wert „alle Nebenkosten“ bleibt.
test('vat-neutral: #1097 benennt nur Rechenweg und Grund um', () => {
  assert.deepStrictEqual(rename1097({ a: ['verhältnismäßig laut Nebenkostenabrechnung 2025', 'Nebenkosten als Pauschale'], b: 'alle Nebenkosten;Kabelfernsehen über die Nebenkosten' }),
    { a: ['verhältnismäßig laut Betriebskostenabrechnung 2025', 'Betriebskosten als Pauschale'], b: 'alle Nebenkosten;Kabelfernsehen über die Nebenkosten' })
})

// #1081: Die Umbenennung gilt nur unter `letters` und nur den drei Begriffen.
test('vat-neutral: #1081 benennt nur in den Anschreiben um', () => {
  assert.deepStrictEqual(renameInLetters({ letters: { t: { subject: 'Nebenkostenabrechnung 2025', x: ['monatliche Nebenkostenvorauszahlung', 'die übrigen Nebenkosten'] } }, note: 'Nebenkostenabrechnung' }),
    { letters: { t: { subject: 'Betriebskostenabrechnung 2025', x: ['monatliche Betriebskostenvorauszahlung', 'die übrigen Betriebskosten'] } }, note: 'Nebenkostenabrechnung' })
})
