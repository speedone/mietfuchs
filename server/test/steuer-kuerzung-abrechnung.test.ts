// Anlage V, verbilligte oder unentgeltliche Vermietung neben einer getrennten Heizkostenabrechnung (#1604): Jede Position folgt der Abrechnung, die sie
// verteilt, beim privaten Teil und bei der Kürzung. Vorher ging die Kürzung aller Kosten nach Fläche, sobald die Heizung getrennt abgerechnet war.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import type { TaxExpenseItem, Tenancy } from '../../shared/types.ts'
import { example, formerTenant, formerTenantNowOwn, P, rents, stockOf, tenancy, two, type Item } from '../testing/heatingWays.ts'
import { randomCompareStock, type CompareStock } from '../testing/kernelStocks.ts'

const report = (stock: CompareStock, year: number) => taxReportFor(stock, P, year, undefined, { asOf: '2031-03-15' })
const itemOf = (stock: CompareStock, year: number, id: string): TaxExpenseItem => report(stock, year).expenses.items.find((i) => i.costItemId === id) ?? assert.fail(`${id} fehlt`)
const cutOf = (stock: CompareStock, year: number, id: string): number => itemOf(stock, year, id).gratuitousCents ?? 0
const unitOf = (stock: CompareStock, year: number, id: string) => report(stock, year).cheapRent?.units.find((u) => u.unitId === id) ?? assert.fail(`Karte ${id} fehlt`)

// Eine Position des Hauses im Kalenderjahr 2027
const house = (id: string, amountCents: number, key: string): Item => ({ id, propertyId: P, description: id, period: '2027-01', category: 'Sach- und Haftpflichtversicherung', key, amountCents } as unknown as Item)
const gas = { id: 'gas', description: 'Gas', amountCents: 120000, key: 'persons' } as unknown as Item
// Das Haus ab Januar, daneben die Heizung mit eigener Abrechnung Oktober 2026 bis September 2027
const beside = (stock: CompareStock, items: Item[], way: 'getrennt' | 'im Haus ab Januar' = 'getrennt'): CompareStock => {
  const s = stockOf(stock, [gas], 2027, way)
  return { ...s, costItems: [...s.costItems, ...items] }
}

test('Neben einer getrennten Heizung: Die Versicherung folgt der Abrechnung des Hauses, das Gas der Heizkostenabrechnung (#1604)', () => {
  // Beide 1.200 € nach Personen: A 3/4 = 900 €, B 1/4 = 300 €. Gekürzt 900 × 60 % + 300 × 80 % = 540 + 240 = 780 €. Nach Fläche wären es 360 + 480 = 840 €.
  const stock = beside(two, [house('vs', 120000, 'persons')])
  for (const id of ['vs', 'gas']) {
    assert.equal(cutOf(stock, 2027, id), 78000, id)
    assert.equal(itemOf(stock, 2027, id).deductibleCents, 42000, id)
    assert.match(itemOf(stock, 2027, id).steps.map((x) => x.value).join('\n'), /900,00 € Anteil a laut Abrechnung × 60 % = 540,00 €/, id)
  }
  // Der Rechenweg nennt den Zeitraum, wo er nicht das Steuerjahr ist
  assert.match(itemOf(stock, 2027, 'gas').steps.map((x) => x.value).join('\n'), /geht vom 01\.10\.2026 bis 30\.09\.2027/)
  assert.doesNotMatch(itemOf(stock, 2027, 'vs').steps.map((x) => x.value).join('\n'), /geht vom/)
  // Die Quote bleibt die vereinbarte: Zur Umlage gehören auch die Heizkosten, und die stehen in einer anderen Abrechnung mit anderem Zeitraum.
  assert.deepEqual(unitOf(stock, 2027, 'A').tenancies.map((t) => [t.chargesSource, t.quotePercent]), [['soll', 40]])
})

test('Neben einer getrennten Heizung: Der Teil einer leeren Wohnung bleibt abziehbar (#1604)', () => {
  // E selbst genutzt mit 2 Personen, M fast unentgeltlich vom 01.01. bis 30.06.2027 (181 Tage), danach leer (184 Tage, eine Person). Personentage 730 + 181 + 184 = 1.095.
  // Von 1.095 €: privat 730 €, unentgeltlich 181 €, leer 184 €. Nach Fläche waren es 1.095 × 50/100 × 181/365 = 271,50 €.
  const s = { ...example({ participates: false, selfUsed: true, selfPersons: 2 }), tenancies: [tenancy('m', 'M', { end: '2027-06-30' })] } as unknown as CompareStock
  s.units = s.units.map((u) => (u.id === 'M' ? { ...u, localRents: rents(200000) } : u))
  const item = itemOf(beside(s, [house('strom', 109500, 'persons')]), 2027, 'strom')
  assert.deepEqual([item.privateCents, item.gratuitousCents, item.deductibleCents], [73000, 18100, 18400])
})

test('Ein Mietverhältnis, das im Steuerjahr nicht mehr bestand, zählt mit der Quote seines letzten Jahres (#1604)', () => {
  // Gas 1.200 € für Oktober 2026 bis September 2027, bezahlt 2027, nach Fläche: A und N je 600 €. In A bis 31.12.2026 Alt (92 Tage, Quote 2026 25 %), danach Neu
  // (273 Tage, Quote 2027 40 %). Alt 600 × 92/365 = 151,23 € × 75 % = 113,42 €, Neu 448,77 € × 60 % = 269,26 €, zusammen 382,68 €.
  assert.ok(Math.abs(cutOf(formerTenant(rents(200000)), 2027, 'gas') - 38268) <= 1)
  assert.match(String(unitOf(formerTenant(rents(200000)), 2027, 'A').notes), /liegt nicht ganz im Steuerjahr.*nächstgelegenen Jahres/)
  // Fehlt die ortsübliche Miete für 2026, bleibt sein Teil ungekürzt, und die Karte sagt es.
  assert.ok(Math.abs(cutOf(formerTenant(rents(200000, '2027-01')), 2027, 'gas') - 26926) <= 1)
  assert.match(String(unitOf(formerTenant(rents(200000, '2027-01')), 2027, 'A').notes), /Für Alt steht in der Anlage V 2026 keine Quote fest/)
})

test('Auch eine Wohnung, die im Steuerjahr selbst genutzt ist, kürzt für die Zeit davor (#1604)', () => {
  // A bis 31.12.2026 an Alt (Quote 25 %), ab 2027 selbst genutzt: 1.200 € × 1/2 × 92/365 × 75 % = 113,42 €; privat 448,77 €.
  const s = formerTenantNowOwn()
  const item = itemOf(s, 2027, 'gas')
  assert.deepEqual([item.privateCents, item.gratuitousCents], [44877, 11342])
  assert.equal(unitOf(s, 2027, 'A').gratuitousCents, 11342)
})

test('Funde des Vergleichs mit 0.29.0: Wasser und Hausstrom neben einer getrennten Heizung, Versicherung im Rumpf (#1604)', () => {
  // Startwert 9811, Wasser 523,53 €: 68 von 288 m² liegen außerhalb und stehen leer, 123,61 €. Den Rest trägt nach Personen allein die Eigennutzung, 399,92 €.
  const water = itemOf(randomCompareStock(9811), 2027, 'ww2027-01')
  assert.deepEqual([water.privateCents, water.gratuitousCents ?? 0, water.deductibleCents], [39992, 0, 12361])
  // Startwert 10665, Hausstrom 1.915,62 €, 59 Tage im Besitz. Personentage: eigen 4 × 59 = 236, u1 3 × 45 = 135, danach leer 14; zusammen 385, privat 1.174,23 €.
  // u0 hat keine Personenzahl (#1617): nach Fläche 1.915,62 × 64/303 = 404,62 €. Es bleiben 336,77 € für u1 und die leere Zeit, u1 davon 135/149 = 305,13 €.
  // Gekürzt 404,62 × 98,1712 % (Miete 1.828,80 von 100.000 €) + 305,13 × 97,9307 % (1.551,96 von 75.000 €) = 397,22 + 298,81 = 696,03 €.
  const power = itemOf(randomCompareStock(10665), 2027, 'hs2027-01')
  assert.deepEqual([power.privateCents, power.gratuitousCents, power.deductibleCents], [117423, 69603, 4536])
  // Startwert 578, Versicherung 881,91 € im Rumpf bis zum 30.04.2026, verkauft zum 01.04.: 3 von 5 Personen selbst genutzt, 2 bei u0 = 352,76 € × 98,7604 % (Miete
  // 1.859,34 von 150.000 €) = 348,39 €;
  // ein Cent Spiel, weil die Anteile der Abrechnung über den ganzen Rumpf schon gerundet sind.
  assert.ok(Math.abs(cutOf(randomCompareStock(578), 2026, 'vs2026-01') - 34839) <= 1)
})
