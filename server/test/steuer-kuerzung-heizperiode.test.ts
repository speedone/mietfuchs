// Anlage V, verbilligte oder unentgeltliche Vermietung: Die Kürzung der Heizkosten hängt nicht daran, wo die Heizperiode abgerechnet wird (#1608). Es zählen
// die Tage der Heizperiode, wie beim privaten Teil (steuer-heizperiode-gleich.test.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import type { TaxExpenseItem } from '../../shared/types.ts'
import { example, gas, P, stockOf, unit, WAYS, type Item, type Way } from '../testing/heatingWays.ts'
import { compareCases, randomCompareStock, type CompareStock } from '../testing/kernelStocks.ts'

const ALL = Object.keys(WAYS) as Way[]
const reportOf = (stock: CompareStock, year: number) => taxReportFor(stock, P, year, undefined, { asOf: '2031-03-15' })
const rowsOf = (stock: CompareStock, year: number): Map<string, TaxExpenseItem> => new Map(reportOf(stock, year).expenses.items.map((i) => [i.costItemId, i]))
// Welche Quoten feststehen. Fehlen einer Wohnung zeitweise die Umlagen, sagt es nur die Abrechnung über das Kalenderjahr; dann kürzt ein Weg, der andere nicht.
const verdictsOf = (stock: CompareStock, year: number): string => (reportOf(stock, year).cheapRent?.units ?? []).flatMap((u) => u.tenancies.map((t) => `${t.tenancyId} ${t.verdict}`)).sort().join()
// Ortsüblich 100 Mrd. € im Monat: Umlagen und kleine Mieten ändern die Quote nicht im Cent. So bleibt nur die Verteilung; woher die Umlagen der Quote kommen,
// hängt weiter daran, ob es eine Abrechnung über genau das Kalenderjahr gibt.
const HIGH = 10_000_000_000_000
const localRents = [{ from: '2000-01', monthlyCents: HIGH, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
const tenancy = (id: string, unitId: string, start: string, end: string | null, share = 0) =>
  ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start, end, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: start.slice(0, 7), monthlyCents: HIGH * share }] })

for (const way of ALL) {
  test(`Mieterwechsel in der Heizperiode, ${way}: Beide Mietverhältnisse der verbilligten Wohnung zählen (#1608)`, () => {
    // 1.200 € nach Personen auf M und N, je eine Person: M 600 €. Bis 31.12.2026 Alt (92 von 365 Tagen, 151,23 €), danach Neu (448,77 €), beide unentgeltlich: 600 €.
    const s = { ...example({}), units: [unit('M', { localRents }), unit('N')], tenancies: [tenancy('alt', 'M', '2020-01-01', '2026-12-31'), tenancy('neu', 'M', '2027-01-01', null), tenancy('n', 'N', '2020-01-01', null)] } as unknown as CompareStock
    const item = rowsOf(stockOf(s, [gas('persons')], 2027, way), 2027).get('gas') ?? assert.fail('Gas fehlt')
    assert.ok(Math.abs((item.gratuitousCents ?? 0) - 60000) <= 1, String(item.gratuitousCents))
    assert.match(item.steps.map((x) => x.value).join('\n'), /geht vom 01\.10\.2026 bis 30\.09\.2027/)
  })

  test(`Neben einer Einheit außerhalb, ${way}: dieselbe Kürzung, auch bei Auszug, Kauf und Verkauf in der Heizperiode (#1608)`, () => {
    // Gas 1.200 €, M, E (selbst genutzt) und N je 50 m², A 100 m² außerhalb: A 480 €, die übrigen je 240 €. M zahlt 25 % der ortsüblichen Miete: 240 × 75 % = 180 €.
    const base = (end: string | null, property: Record<string, unknown> = {}) => stockOf({ ...example({ participates: false, selfUsed: true }, [unit('N'), unit('A', { areaM2: 100, participates: false })], property),
      units: [unit('M', { localRents }), unit('E', { participates: false, selfUsed: true }), unit('N'), unit('A', { areaM2: 100, participates: false })],
      tenancies: [tenancy('m', 'M', '2020-01-01', end, 0.25), tenancy('n', 'N', '2020-01-01', null)] } as unknown as CompareStock, [gas('area')], 2027, way)
    const cut = (stock: CompareStock) => rowsOf(stock, 2027).get('gas')?.gratuitousCents ?? 0
    assert.equal(cut(base(null)), 18000)
    // Auszug am 31.03.2027: 182 von 365 Tagen der Heizperiode, 180 × 182/365 = 89,75 €.
    assert.ok(Math.abs(cut(base('2027-03-31')) - 8975) <= 1)
    // Kauf am 01.04.2027: 183 Tage im Besitz, M bis 30.06. sind 91 davon: 180 × 91/183 = 89,51 €.
    assert.ok(Math.abs(cut(base('2027-06-30', { ownershipTransferOn: '2027-04-01' })) - 8951) <= 1)
    // Verkauf, der Mai gehört dem Erwerber: im Besitz 01.10.2026 bis 30.04.2027, 212 Tage, M bis 31.03. sind 182 davon: 180 × 182/212 = 154,53 €.
    assert.ok(Math.abs(cut(base('2027-03-31', { archivedOn: '2027-04-20', archiveReason: 'verkauft' })) - 15453) <= 1)
  })
}

test('Fehlt die Personenzahl, zählen die Tage der Heizperiode (Startwert 6133, #1608, #1617)', () => {
  // Gas 3.731,04 € für Oktober 2023 bis September 2024, W2 mit 96 von 256 m² ab 01.09.2024 ohne Personenzahl: 30 von 366 Tagen, 114,68 €. Quote 2.748,10 € von
  // 200.000 €: gekürzt 98,626 % = 113,11 €. Mit dem Kalenderjahr waren es 122 von 366 Tagen, 459,97 €.
  const item = rowsOf(randomCompareStock(6133), 2024).get('gas2023-10') ?? assert.fail('Gas fehlt')
  assert.deepEqual([item.privateCents, item.gratuitousCents], [227593, 11311])
})

test('Invariante: Getrennt, im Haus oder mit dem Haus abgerechnet ist bei gleichen Quoten dieselbe Kürzung, und alle Teile ergeben die Position (#1608)', () => {
  // Ausgenommen sind Bestände, deren Quoten je Weg verschieden feststehen: Ob einer Wohnung zeitweise Umlagen fehlen, erkennt nur die Abrechnung über
  // genau das Kalenderjahr. Ohne sie zählt das Soll der Vorauszahlungen, und es wird gekürzt, wo der andere Weg auf die Angabe wartet.
  // Jede Wohnung hat eine ortsübliche Miete von 100 Mrd. €, die Mieten sind 0, 20 oder 40 % davon. Auswahl der Positionen wie beim privaten Teil. Mehr mit INV_TO.
  const findings: string[] = []
  const seen = new Set<string>()
  let [compared, own, changing, traded, beside, apart, stocksSeen] = [0, 0, 0, 0, 0, 0, 0]
  for (let seed = 1; seed <= Number(process.env.INV_TO ?? 30); seed++) for (const { label, stock } of compareCases(seed)) {
    const first = stock.costItems.find((c) => /-01$/.test(String(c.period)))
    const property = stock.properties?.[0]
    if (!first || property?.id !== P) continue
    const year = Number(String(first.period).slice(0, 4)) + 1
    const items: Item[] = stock.costItems.filter((c) => c.period === first.period && !['heatingSystem', 'external'].includes(c.key) && !c.operatingPower && !c.doneByCaretaker && !c.heatingPlantId)
      .flatMap((c) => [c, { ...c, id: `${c.id}-heizung`, heatingTarget: 'heating' as const }])
    if (items.length === 0) continue
    // Jede dritte Position ein Kauf, jede dritte ein Verkauf in der Heizperiode, nach und vor dem Jahreswechsel
    const trade = seed % 3 === 1 ? { ownershipTransferOn: seed % 2 === 0 ? `${year}-02-10` : `${year - 1}-11-20`, archivedOn: null } : seed % 3 === 2 ? { ownershipTransferOn: null, archivedOn: `${year}-0${1 + (seed % 7)}-20`, archiveReason: 'verkauft' } : {}
    const cheap = { ...stock, properties: [{ ...property, ...trade }], units: stock.units.map((u) => ({ ...u, localRents })),
      tenancies: stock.tenancies.map((t, i) => ({ ...t, baseRents: [{ from: '2000-01', monthlyCents: HIGH * [0, 0.2, 0.4][i % 3]! }], heatingModel: undefined, directCharges: [], parkingRents: [] })) } as unknown as CompareStock
    const stocks = ALL.map((way) => stockOf(cheap, items, year, way))
    const rows = stocks.map((x) => rowsOf(x, year))
    const sameQuotes = new Set(stocks.map((x) => `${verdictsOf(x, year)}|${verdictsOf(x, year - 1)}`)).size === 1
    stocksSeen++
    if (!sameQuotes) apart++
    for (const item of items) {
      const found = rows.map((x) => x.get(item.id) ?? assert.fail(`${item.id} fehlt`))
      for (const x of found) if (x.privateCents + (x.gratuitousCents ?? 0) + x.deductibleCents !== x.amountCents) findings.push(`${label}, Startwert ${seed}, ${item.id}: Teile ergeben nicht die Position`)
      if (!sameQuotes) continue
      const cents = found.map((x) => x.gratuitousCents ?? 0)
      compared++
      if (cents.some((x) => x !== 0)) {
        own++
        seen.add(`${item.key}${item.commercialShare ? '+vorweg' : ''}`)
        if (stock.tenancies.some((t) => t.end !== null && t.end >= `${year - 1}-10-01` && t.end < `${year}-01-01`)) changing++
        if (seed % 3 !== 0) traded++
        if (found.some((x) => x.privateCents !== 0)) beside++
      }
      // Drei Cent: Abrechnungen und Mietverhältnisse runden für sich.
      if (!(Math.max(...cents) - Math.min(...cents) <= 3)) findings.push(`${label}, Startwert ${seed}, ${item.id} (${item.key}): ${cents.join(' / ')}`)
    }
  }
  assert.deepEqual(findings.slice(0, 12), [], `${findings.length} Treffer bei ${compared} Positionen`)
  // Gemessen 7 bis 8 % der Bestände (30 und 60 Startwerte); die Grenze wächst mit.
  assert.ok(apart <= 0.1 * stocksSeen, `${apart} von ${stocksSeen} Beständen ohne dieselben Quoten`)
  if (process.env.INV_SHOW) console.log({ stocksSeen, apart, compared })
  assert.ok(own > 700 && changing > 60 && traded > 400 && beside > 200, `zu wenige Positionen: gekürzt ${own}, Auszug vor dem Jahreswechsel ${changing}, Kauf oder Verkauf ${traded}, neben Eigennutzung ${beside}`)
  for (const key of ['area', 'units', 'persons', 'meter', 'devices', 'custom', 'amounts', 'direct', 'area+vorweg', 'persons+vorweg', 'units+vorweg']) assert.ok(seen.has(key), `${key} kommt gekürzt nicht vor`)
})
