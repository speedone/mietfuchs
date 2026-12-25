// Durchlaufprobe P4 (#1341), die Gesamtprobe: je Objekt und Jahr eine Zeile, und in ihr meinen vier Zahlen dieselben Kosten.
//   Belege     was die Rechnungen nennen (eine aufgeteilte Rechnung mit allen ihren Teilen)
//   Positionen was als Kostenposition dasteht, im Jahr ihrer Zahlung
//   Einträge   was die Abrechnungen daraus an Mieter und Vermieter verteilen oder als nicht verteilt ausweisen
//   Steuer     was die Steuerübersicht des Jahres zeigt, samt der Zuführung zur Rücklage, die sie eigens führt
// Über Zufallsbestände mit festem Startwert (Steuer, Vergleich der Rechenkerne mit allen Zweigen): Kalenderjahr und eigener
// Rhythmus, Heizanlagen mit eigener Heizperiode und getrennter Abrechnung, Eigennutzung, Gutschriften, Betriebsstrom, Kauf
// und Verkauf, Umsatzsteuer. Startwerte über INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { compareCases } from '../testing/kernelStocks.ts'
import { totalsProbe, totalsRows, type TotalsRow } from '../testing/durchlauf/passThrough.ts'
import { itemsOf, totalsInput } from '../testing/durchlauf/stockFacts.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 10)
const TODAY = '2032-12-31'

function* stocks(): Generator<{ label: string; source: TaxSource }> {
  for (let seed = FROM; seed <= TO; seed++) {
    yield { label: `Steuer, Startwert ${seed}`, source: withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed) }
    if (seed % 2 === 1) for (const c of compareCases(seed)) yield { label: `${c.label}, Startwert ${seed}`, source: c.stock }
  }
}

test('P4: je Objekt und Jahr Belege = Positionen = Einträge = Steuer', () => {
  let rows = 0
  let cents = 0
  const kinds = new Set<string>()
  for (const { label, source } of stocks()) {
    for (const propertyId of new Set([TAX_STOCK_PROPERTY, ...(source.properties ?? []).map((p) => p.id)])) {
      if (itemsOf(source, propertyId).length === 0) continue
      const lines = totalsRows(totalsInput(source, propertyId, TODAY))
      assert.deepEqual(totalsProbe(lines), [], `${label}, ${propertyId}`)
      rows += lines.filter((r) => r.positionsCents !== 0).length
      cents += lines.reduce((a, r) => a + Math.abs(r.positionsCents), 0)
      kinds.add(label.split(',')[0] ?? '')
    }
  }
  assert.ok(rows >= 5 * (TO - FROM + 1) && cents > 0 && kinds.size >= Math.min(3, TO - FROM + 1), `${rows} Zeilen mit Kosten, ${kinds.size} Arten von Beständen`)
})

// Eingebaute Fehler der Art, wie sie hier schon durchgingen, weil jede einzelne Summe aufging: eine Position, die nach einem
// Zahlungsdatum in keiner Steuerübersicht mehr stand (Durchsicht zu #255, K1), eine, die in zwei Jahren zählte, und ein
// Anteil, den keine Abrechnung jemandem zuweist. Die Zeile nennt Jahr und alle vier Zahlen.
test('P4 schlägt an: Position fehlt in der Steuer, steht doppelt darin, oder ein Anteil geht bei der Verteilung verloren', () => {
  const source = randomTaxStock(makeRng(3)).source
  const input = totalsInput(source, TAX_STOCK_PROPERTY, TODAY)
  assert.deepEqual(totalsProbe(totalsRows(input)), [])
  const victim = input.positions.find((p) => p.amountCents > 1000 && input.tax.some((t) => t.costItemId === p.id)) ?? assert.fail('keine Position')
  const row = (r: readonly TotalsRow[], year: number): TotalsRow => r.find((x) => x.year === year) ?? assert.fail(`kein Jahr ${year}`)

  const lost = totalsRows({ ...input, tax: input.tax.filter((t) => t.costItemId !== victim.id) })
  assert.equal(row(lost, victim.year).taxCents, row(lost, victim.year).positionsCents - victim.amountCents)
  assert.match(totalsProbe(lost).join('\n'), new RegExp(`^objekt-1 ${victim.year}: Belege .*, Positionen .*, Einträge .*, Steuer `))

  const twice = totalsRows({ ...input, tax: [...input.tax, { year: victim.year + 1, costItemId: victim.id, amountCents: victim.amountCents }] })
  // Im Folgejahr zeigt die Steuer mehr, als an Positionen dasteht
  assert.equal(totalsProbe(twice).length, 1)
  assert.equal(row(twice, victim.year + 1).taxCents - row(twice, victim.year + 1).positionsCents, victim.amountCents)

  const short = totalsRows({ ...input, entries: new Map([...input.entries].map(([id, c]) => [id, id === victim.id ? c - 1 : c])) })
  assert.deepEqual(totalsProbe(short).map((v) => v.slice(0, 13)), [`objekt-1 ${victim.year}`])
  assert.equal(row(short, victim.year).positionsCents - row(short, victim.year).entriesCents, 1)

  // Ein Teil einer aufgeteilten Rechnung fehlt unter den Positionen: Der Beleg nennt mehr
  const part = totalsRows({ ...input, receipts: new Map([...input.receipts, ['rechnung.pdf', [{ year: victim.year, cents: 12_345 }]]]) })
  assert.equal(row(part, victim.year).receiptsCents - row(part, victim.year).positionsCents, 12_345)
  assert.equal(totalsProbe(part).length, 1)
})
