// Wächter: Ein Bestand ohne Umsatzsteuer rechnet wie `main` (Umsatzsteuer Stufe 1, Plan Task S1-1.1, Entscheidung E11).
// Die Fixture stammt vom Abzweig (server/scripts/vat-neutral-fixture.mjs); verglichen wird jeder Bestand nach Entfernen der
// Pfade, die mit der Umsatzsteuer nur hinzukommen (server/testing/vatNeutral.ts). Die Fixture wird nie auf dem Sammelzweig
// neu erzeugt, nur bei jedem Umstellen auf `main` in einem Worktree von `main`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Statement, StatementCharge } from '../../shared/types.ts'
import { SUGGESTION_BASIS_MIXED } from '../../shared/letter.ts'
import { chargeOf } from '../../shared/vat.ts'
import { HEATING_CATEGORY } from '../../shared/heating.ts'
import { neutralProjection, neutralStocks, OVERVIEW_VAT_COLUMNS, readNeutralFixture, stripVatPaths, withoutVatColumns, taxStockOfSeed } from '../testing/vatNeutral.ts'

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
// #1456: Der Vorschlag nach § 560 rechnet Heizkosten aus einer eigenen Heizperiode nach den Tagen darin hoch. Das trifft hier
// genau einen Mieter: tax/seed-4, t-u0 im Jahr 2024, Einzug 15.01.2024, Heizperiode 01.10.2023 bis 30.09.2024. 1.677,41 € kalte Kosten
// für 352 von 366 Tagen und 933,78 € Gas für 260 von 366 Tagen: (1.744,13 + 1.314,47) / 12 = 254,88 → 255 € statt 226 €.
// Ersetzt wird nur, was dieser Vorschlag ist, und nur, wo der alte Wert steht.
const RIGHT_1456: [string, unknown, unknown][] = [
  ...['settlement', 'exportJson', 'stand'].map((x): [string, unknown, unknown] => [`${x}/statements/0/suggestedMonthlyCents`, 22600, 25500]),
  ...['settlement', 'stand'].map((x): [string, unknown, unknown] => [`${x}/statements/0/suggestionScaling`, 'days', 'mixed']),
  ['letters/t-u0/adjustment/newCents', 22600, 25500],
  ['letters/t-u0/values/VorauszahlungNeu', '226,00\u00a0€', '255,00\u00a0€'],
  ['letters/t-u0/values/Grundlage', 'Ihr Anteil für 352 Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet', SUGGESTION_BASIS_MIXED],
]
function correct1456(stock: string, fixture: unknown): unknown {
  if (stock !== 'tax/seed-4') return fixture
  const root: unknown = Reflect.get(Reflect.get(fixture as object, 'periods') as object, '2024-01')
  for (const [path, was, is] of RIGHT_1456) {
    const steps = path.split('/')
    const last = steps.pop() ?? ''
    const holder = steps.reduce<unknown>((o, k) => Reflect.get(o as object, k), root) as object
    assert.equal(Reflect.get(holder, last), was, path)
    Reflect.set(holder, last, is)
  }
  const texts = Reflect.get(Reflect.get(Reflect.get(root as object, 'letters') as object, 't-u0') as object, 'texts') as Record<string, string>
  for (const k of ['adjustCustom', 'adjustSuggestion']) {
    const [before, after, ...rest] = (texts[k] ?? '').split('auf 226,00\u00a0€ angepasst')
    assert.ok(before !== undefined && after !== undefined && rest.length === 0, k)
    texts[k] = `${before}auf 255,00\u00a0€ angepasst${after.replace('Ihr Anteil für 352 Tage, auf ein volles Jahr hochgerechnet, davon ein Zwölftel, gerundet', SUGGESTION_BASIS_MIXED)}`
  }
  const csv = Reflect.get(root as object, 'overviewCsv') as { open: string }
  assert.equal(csv.open.split(';230,10;226,00;-4,10;').length, 2)
  csv.open = csv.open.replace(';230,10;226,00;-4,10;', ';230,10;255,00;24,90;')
  return fixture
}
// #1529: Liegt eine Einheit außerhalb der Abrechnung, geht in der Anlage V nur noch ihr Teil nach Fläche, den Rest teilen die übrigen wie in
// der Abrechnung. Hier nutzt niemand selbst: Privat bleiben 0,00 €, kein Betrag ändert sich, nur der Rechenweg sagt es anders. Ersetzt werden
// in genau diesen Positionen der Hinweis, die Zuordnung und die zwei Zeilen zur Fläche, und nur, wo der alte Wortlaut steht.
const STEPS_1529: Record<string, [string, number[]][]> = {
  'settlement/F10-gemischte-schluessel': [['tax', [1, 2]]],
  'tax/seed-3': [['tax/2024', [1, 2, 3, 5]], ['tax/2025', [2, 3, 5]], ['tax/2026', [1, 2, 3, 6, 7]], ['tax/2027', [1, 2]], ['tax/2028', [0, 5, 6]], ['tax/2029', [2]]],
}
type Step = { label: string; value: string; term?: string }
function correct1529(stock: string, fixture: unknown): unknown {
  for (const [path, positions] of STEPS_1529[stock] ?? []) for (const i of positions) {
    const item = `${path}/expenses/items/${i}`.split('/').reduce<unknown>((o, k) => Reflect.get(o as object, k), fixture) as { privateCents: number; steps: Step[] }
    const [amount, note, way, area, own, priv, left, ...rest] = item.steps
    assert.ok(amount && note && way && area && own && priv && left && rest.length === 0, `${path} ${i}: sieben Schritte`)
    const [before, after, ...more] = note.value.split('für die Steuer zählt das Verhältnis der Flächen des ganzen Gebäudes.')
    assert.ok(before !== undefined && after === '' && more.length === 0, `${path} ${i}: ${note.value}`)
    assert.deepEqual([item.privateCents, way.value, area.label, own.label, own.value, priv.value], [0, 'verhältnismäßig nach Wohn- und Nutzfläche', 'Betroffene Fläche', 'davon selbstgenutzt', '0 m²', '0,00 €'], `${path} ${i}`)
    item.steps = [amount, { ...note, value: `${before}für die Steuer geht zuerst deren Teil ab. Den Rest teilen die übrigen im Verhältnis der Abrechnung. Das ist eine Auslegung.` },
      { ...way, value: 'Einheiten außerhalb nach Wohn- und Nutzfläche, der Rest im Verhältnis der Betriebskostenabrechnung' }, { label: 'Eigenanteil im Verhältnis der Abrechnung', value: '0,00 €', term: 'ownShare' }, priv, left]
  }
  return fixture
}
// #1603: Bei Heizkosten mit eigener Heizperiode in der Abrechnung des Objekts nennt die Zuordnung auch diese („…2024, Heizperiode 2023/2024, …“).
// Ergänzt wird nur der Zusatz, nur bei Positionen einer solchen Heizperiode; jeder Betrag und jeder andere Wortlaut wird weiter verglichen.
let named1603 = 0
type TaxYear = { expenses: { items: { costItemId: string; steps: Step[] }[] } }
function correct1603(stock: string, fixture: unknown): unknown {
  const seed = /^tax\/seed-(\d+)$/.exec(stock)?.[1]
  const drawn = seed === undefined ? null : taxStockOfSeed(Number(seed))
  // `own`: eigene Heizperiode, abgerechnet mit dem Objekt
  if (drawn?.plantMode !== 'own') return fixture
  const periodOf = new Map(drawn.source.costItems.flatMap((c) => (c.category === HEATING_CATEGORY ? [[c.id, String(c.period)] as const] : [])))
  for (const { expenses } of Object.values((fixture as { tax: Record<string, TaxYear> }).tax)) for (const item of expenses.items) {
    const start = Number(periodOf.get(item.costItemId)?.slice(0, 4))
    if (!start) continue
    for (const x of item.steps) if (x.label === 'Zuordnung') x.value = x.value.replace(/laut Betriebskostenabrechnung \S+, /, (was) => { named1603++; return `${was}Heizperiode ${start}/${start + 1}, ` })
  }
  return fixture
}
const fixtureOf = (stock: string): ReturnType<typeof readNeutralFixture> => correct1603(stock, correct1529(stock, correct1456(stock, rename1097(renameInLetters(readNeutralFixture(stock)))))) as ReturnType<typeof readNeutralFixture>

assert.ok(stocks.length > 10, 'zu wenige Bestände - der Wächter wäre wirkungslos')

for (const stock of stocks) {
  test(`vat-neutral: jeder Golden-Bestand rechnet wie main (${stock})`, () => {
    const fixture = fixtureOf(stock)
    assert.deepStrictEqual(stripVatPaths(neutralProjection(stock), fixture), fixture)
  })
}
test('vat-neutral: Bestände mit eigener Heizperiode in der Abrechnung des Objekts kommen vor (#1603)', () => assert.ok(named1603 > 10, `nur ${named1603} Positionen`))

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

test('vat-neutral: #1529 gleicht nur den Rechenweg an, ein Cent mehr privat fällt weiter auf', () => {
  for (const [stock, places] of Object.entries(STEPS_1529)) for (const [path, positions] of places) for (const i of positions) for (const field of ['privateCents', 'deductibleCents']) {
    const changed = structuredClone(neutralProjection(stock))
    const item = `${path}/expenses/items/${i}`.split('/').reduce<unknown>((o, k) => Reflect.get(o as object, k), changed) as Record<string, number>
    item[field] = (item[field] ?? assert.fail(field)) + 1
    const fixture = fixtureOf(stock)
    assert.notDeepStrictEqual(stripVatPaths(changed, fixture), fixture, `${stock} ${path} ${i} ${field}`)
  }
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
