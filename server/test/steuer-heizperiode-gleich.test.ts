// Anlage V: Der private Teil der Heizkosten hängt nicht daran, wo die Heizperiode abgerechnet wird (#1603).
//
// Dieselbe Heizperiode Oktober bis September dreimal: als eigene Heizkostenabrechnung, in der Abrechnung eines Hauses, das ab Januar abrechnet,
// und in der eines Hauses, das selbst ab Oktober abrechnet. Verteilt wird jedes Mal gleich, also ist auch derselbe Teil privat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, taxReportFor } from '../src/calc.ts'
import { frozenSettlementOf, heatingSnapshotFor, snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod, periodsBetween } from '../../shared/period.ts'
import type { Unit } from '../../shared/types.ts'
import { compareCases, type CompareStock } from '../testing/kernelStocks.ts'

const P = 'objekt-1'
const WAYS = { getrennt: [true, 1], 'im Haus ab Januar': [false, 1], 'Haus ab Oktober': [false, 10] } as const
type Way = keyof typeof WAYS
type Item = CompareStock['costItems'][number]

// Der Bestand mit einer Anlage, deren Heizperiode im Oktober `year` − 1 beginnt; `items` sind ihre Positionen.
function stockOf(stock: CompareStock, items: readonly Item[], year: number, way: Way): CompareStock {
  const [separate, startMonth] = WAYS[way]
  return {
    ...stock, closedSettlements: [], payments: [], heatingPeriodRows: [],
    properties: (stock.properties ?? []).map((p) => ({ ...p, periodRules: { startMonth, changes: [] } })),
    costItems: items.map((c) => ({ ...c, propertyId: P, category: 'Heizung und Warmwasser', heatingPlantId: 'h', period: `${year - 1}-10`, taxYear: year })),
    heatingPlants: [{
      id: 'h', propertyId: P, name: 'Kessel', method: 'manual', source: 'building', supply: 'central', energy: 'gas', devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', newDevicesInstall: null, units: null,
      periodStartMonth: 10, periodChanges: [], separateSettlement: separate, separateSpans: separate ? [{ from: '2015-10', until: null }] : [], endsOn: null, replacesPlantId: null,
    }],
  } as unknown as CompareStock
}
const heatingPeriodFrom = (year: number) => periodsBetween({ startMonth: 10, changes: [] }, `${year}-10-01`, `${year}-10-31`)[0] ?? assert.fail('Heizperiode fehlt')
const privateOf = (stock: CompareStock, year: number): Map<string, number> =>
  new Map(taxReportFor(stock, P, year, undefined, { asOf: '2031-03-15' }).expenses.items.map((i) => [i.costItemId, i.privateCents]))

// 1.200 € Gas, M 50 m² vermietet, E 50 m² selbst genutzt, jeweils eine Person
const unit = (id: string, over: Partial<Unit> = {}) => ({ id, propertyId: P, name: id, areaM2: 50, participates: true, kind: 'wohnung', ...over })
const example = (e: Partial<Unit>, more: ReturnType<typeof unit>[] = [], property: Record<string, unknown> = {}): CompareStock => ({
  properties: [{ id: P, kind: 'mfh', ...property }], units: [unit('M'), unit('E', { selfPersons: 1, ...e }), ...more], meters: [], readings: [], payments: [], closedSettlements: [], costItems: [],
  tenancies: [{ id: 'm', unitId: 'M', tenantName: 'M', persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }],
} as unknown as CompareStock)
const gas = (key: string): Item => ({ id: 'gas', description: 'Gas', amountCents: 120000, key } as unknown as Item)

for (const way of Object.keys(WAYS) as Way[]) {
  test(`Eigene Heizperiode, eine Einheit außerhalb, ${way}: Nach deren Teil teilen Mieter und eigene Wohnung den Rest (#1603)`, () => {
    // A 100 von 200 m² außerhalb: 600 €. Die übrigen 600 € je zur Hälfte an M und E.
    const s = example({ participates: false, selfUsed: true }, [unit('A', { areaM2: 100, participates: false })])
    for (const key of ['persons', 'units', 'area']) assert.equal(privateOf(stockOf(s, [gas(key)], 2027, way), 2027).get('gas'), 30000, key)
  })

  test(`Eigene Heizperiode, Kauf im Jahr, ${way}: Eigennutzung zählt nur in der Besitzzeit der Heizperiode (#1603)`, () => {
    // Kauf am 01.04.2027: Besitzzeit in der Heizperiode bis 30.09. sind 183 Tage, E davon bis 30.06. selbst genutzt, 91 Tage: 600 € × 91/183 = 298,36 €.
    const s = example({ usageChanges: [{ from: '2000-01-01', usage: 'eigen' }, { from: '2027-07-01', usage: 'vermietet' }] }, [], { ownershipTransferOn: '2027-04-01' })
    for (const key of ['units', 'area']) assert.ok(Math.abs((privateOf(stockOf(s, [gas(key)], 2027, way), 2027).get('gas') ?? 0) - 29836) <= 1, key)
  })
}

const service = { co2Statements: [{ plantId: 'h', period: '2026-10', method: 'serviceEnclosed' }] } as unknown as Partial<CompareStock>
const amounts = { id: 'gas', description: 'Gas', amountCents: 120000, key: 'amounts', tenancyAmounts: { m: 30000, n: 30000 }, selfAmounts: { E: 40000 } } as unknown as Item

test('Eigene Heizperiode, „Messdienstabrechnung liegt bei“: Der Rest gehört den anderen, wo die Heizperiode auch abgerechnet wird (#1603)', () => {
  // M und N je 300 €, E (selbst genutzt) 400 €. Die offenen 200 € sind CO₂-Kosten der übrigen Wohnungen: privat bleiben genau 400 €.
  const base = example({ participates: false, selfUsed: true }, [unit('N')])
  const s = { ...base, ...service, tenancies: [...base.tenancies, { ...base.tenancies[0], id: 'n', unitId: 'N', tenantName: 'N' }] } as CompareStock
  for (const way of Object.keys(WAYS) as Way[]) assert.equal(privateOf(stockOf(s, [amounts], 2027, way), 2027).get('gas'), 40000, way)
})

test('Eigene Heizperiode in der Abrechnung des Hauses: Der Rechenweg nennt die Abrechnung und die Heizperiode darin (#1603)', () => {
  const texts = (way: Way): string => taxReportFor(stockOf(example({ participates: false, selfUsed: true }), [gas('persons')], 2027, way), P, 2027, undefined, { asOf: '2031-03-15' }).expenses.items.flatMap((i) => i.steps.map((x) => x.value)).join('\n')
  assert.match(texts('im Haus ab Januar'), /laut Betriebskostenabrechnung 2027, Heizperiode 2026\/2027, verteilt nach/)
  for (const way of ['getrennt', 'Haus ab Oktober'] as const) assert.match(texts(way), /laut Betriebskostenabrechnung 2026\/2027, verteilt nach/, way)
})

test('Eigene Heizperiode, abgeschlossene Abrechnung: derselbe private Teil wie offen (#1603)', () => {
  // Neben A (100 m², außerhalb) 300 € wie oben; ohne A teilen M und E die 1.200 € je zur Hälfte, und der Rechenweg nennt den abgeschlossenen Stand.
  const beside = (areaM2: number) => example({ participates: false, selfUsed: true }, areaM2 === 0 ? [] : [unit('A', { areaM2, participates: false })])
  const heat = heatingPeriodFrom(2026)
  for (const way of Object.keys(WAYS) as Way[]) for (const key of ['persons', 'units']) for (const [area, cents] of [[100, 30000], [0, 60000]] as const) {
    const open = stockOf(beside(area), [gas(key)], 2027, way)
    const period = way === 'im Haus ab Januar' ? calendarYearPeriod(2027) : heat
    const snap = way === 'getrennt' ? heatingSnapshotFor(open, P, 'h', heat) : snapshotFor(open, P, period)
    assert.ok(snap, way)
    const stand: unknown = JSON.parse(JSON.stringify(computeSettlement(snap)))
    const row = { period: period.key, closedAt: `${period.to}T12:00:00.000Z`, sentAt: null, ...frozenSettlementOf(stand), settlement: stand }
    const closed = { ...open, ...(way === 'getrennt' ? { closedHeatingSettlements: [{ ...row, plantId: 'h' }] } : { closedSettlements: [{ ...row, propertyId: P }] }) } as unknown as CompareStock
    const item = taxReportFor(closed, P, 2027, undefined, { asOf: '2031-03-15' }).expenses.items.find((i) => i.costItemId === 'gas') ?? assert.fail('Position fehlt')
    const what = `${way}, ${key}, A ${area} m²`
    assert.equal(item.privateCents, cents, what)
    if (area === 0) assert.ok(item.steps.some((x) => x.value.includes('(abgeschlossene Abrechnung)')), what)
  }
})

test('Invariante: Getrennt, im Haus oder mit dem Haus abgerechnet ist derselbe Teil der Heizkosten privat (#1603)', () => {
  // Auch nach Verbrauch, nach Geräten, nach Gradtagen („nur Heizung“), bei Kauf und Verkauf, mit Zimmern und Vorwegabzug. Ausgenommen: Beträge des
  // Messdienstes (`external`, eigene Regeln je Weg), Betriebsstrom (hängt an einer Stromrechnung mit eigenem Zeitraum), Hausmeistertätigkeit (kommt bei Heizkosten nicht vor) und
  // Positionen, die schon an einer Anlage hängen. Jeder zweite Startwert mit „Messdienstabrechnung liegt bei“ zu dieser Heizperiode. Mehr mit INV_TO.
  const findings: string[] = []
  const seen = new Set<string>()
  let [compared, own, outside] = [0, 0, 0]
  for (let seed = 1; seed <= Number(process.env.INV_TO ?? 60); seed++) for (const { label, stock } of compareCases(seed)) {
    const first = stock.costItems.find((c) => /-01$/.test(String(c.period)))
    if (!first || stock.properties?.[0]?.id !== P) continue
    const year = Number(String(first.period).slice(0, 4)) + 1
    const items = stock.costItems.filter((c) => c.period === first.period && !['heatingSystem', 'external'].includes(c.key) && !c.operatingPower && !c.doneByCaretaker && !c.heatingPlantId)
      .flatMap((c) => [c, { ...c, id: `${c.id}-heizung`, heatingTarget: 'heating' as const }])
    if (items.length === 0) continue
    // Einzelbeträge für jeden, dazu 200 €, die offen bleiben: Nur daran zeigt sich „Messdienstabrechnung liegt bei“.
    if (seed % 2 === 0) items.push({ id: 'einzel-offen', description: 'Einzelbeträge', key: 'amounts', amountCents: 20000 + 10000 * (stock.tenancies.length + stock.units.length),
      tenancyAmounts: Object.fromEntries(stock.tenancies.map((t) => [t.id, 10000])), selfAmounts: Object.fromEntries(stock.units.map((u) => [u.id, 10000])) } as unknown as Item)
    const enclosed = { co2Statements: seed % 2 === 0 ? [{ plantId: 'h', period: `${year - 1}-10`, method: 'serviceEnclosed' }] : [] } as unknown as Partial<CompareStock>
    const [a, b, c] = (Object.keys(WAYS) as Way[]).map((way) => privateOf(stockOf({ ...stock, ...enclosed }, items, year, way), year))
    for (const item of items) {
      const cents = [a, b, c].map((x) => x?.get(item.id) ?? NaN)
      compared++
      if ((cents[0] ?? 0) !== 0) { own++; if (item.id === 'einzel-offen') seen.add('liegt bei'); seen.add(`${item.key}${item.commercialShare ? '+vorweg' : ''}`) }
      if ((cents[0] ?? 0) !== 0 && stock.units.some((u) => (!u.participates && !u.selfUsed) || (u.usageChanges ?? []).some((x) => x.usage === 'ausgenommen'))) outside++
      // Zwei Cent: Die Abrechnungen runden für sich.
      if (!(Math.max(...cents) - Math.min(...cents) <= 2)) findings.push(`${label}, Startwert ${seed}, ${item.id} (${item.key}): ${cents.join(' / ')}`)
    }
  }
  assert.deepEqual(findings.slice(0, 8), [], `${findings.length} Treffer bei ${compared} Positionen`)
  assert.ok(own > 300 && outside > 100, `zu wenige Positionen mit privatem Teil: ${own}, neben einer Einheit außerhalb ${outside}`)
  for (const key of ['area', 'units', 'persons', 'meter', 'devices', 'area+vorweg', 'persons+vorweg', 'units+vorweg', 'liegt bei']) assert.ok(seen.has(key), `${key} kommt mit privatem Teil nicht vor`)
})
