// Verbilligte Vermietung bei Kauf oder Verkauf im Jahr (#1161, #1167, server/src/ownedWindow.ts): Quote und gekürzter Anteil
// hängen bei gleichbleibenden Mietern weder am Tag des Kaufs noch am Tag des Verkaufs, bei jedem Umlageschlüssel. Geprüft
// über Zufallsbestände, dazu feste Fälle. Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, type TaxSource } from '../testing/taxStock.ts'
import type { TaxReport } from '../../shared/types.ts'

const H = 'h'
const YEAR = 2026
type Tenancy = TaxSource['tenancies'][number]
type Item = TaxSource['costItems'][number]
type Owned = { bought?: string; sold?: string }
const tenancy = (id: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: `u${id}`, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null, prepayments: [], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 20000 }], ...over,
})
const item = (id: string, over: Partial<Item>): Item => ({ id, propertyId: H, period: calendarPeriod(YEAR), category: 'Gartenpflege', description: id, amountCents: 1000000, key: 'area', ...over })
const withOwned = (s: TaxSource, id: string, o: Owned): TaxSource => ({
  ...s, properties: (s.properties ?? []).map((p) => (p.id === id ? { ...p, ...(o.bought ? { ownershipTransferOn: o.bought } : {}), ...(o.sold ? { archivedOn: o.sold, archiveReason: 'verkauft' as const } : {}) } : p)),
})
const RENT = { from: '2020-01', monthlyCents: 110000, source: 'Mietspiegel', sourceDate: '2024-01-01' }
// Eine hohe ortsübliche Miete hält die Quote unter der Grenze, auch mit vielen Umlagen.
const HIGH = 1000000
const stock = (tenancies: Tenancy[], costItems: Item[], monthlyCents = RENT.monthlyCents): TaxSource => ({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null }],
  units: tenancies.map((t, i) => ({ id: t.unitId, propertyId: H, name: t.unitId, areaM2: 60 - 10 * i, participates: true, localRents: i === 0 ? [{ ...RENT, monthlyCents }] : [] })),
  tenancies, costItems, meters: [], readings: [], payments: [], closedSettlements: [],
})
const report = (s: TaxSource, o: Owned = {}, year = YEAR): TaxReport => taxReportFor(withOwned(s, H, o), H, year)
const first = (r: TaxReport) => r.cheapRent?.units[0]?.tenancies[0] ?? assert.fail('keine Quote')
const cutOf = (r: TaxReport, id: string): number => r.expenses.items.find((i) => i.costItemId === id)?.gratuitousCents ?? 0
const near = (a: number, b: number, slack: number, where: string): void => assert.ok(Math.abs(a - b) <= slack, `${where}: ${a} statt ${b} (± ${slack})`)

// Alle Schlüssel, auf 2 bis 4 Mieter; die erste Wohnung ist die verbilligte.
function allKeys(seed: number): TaxSource {
  const r = makeRng(seed + 9000)
  const int = (n: number): number => Math.floor(r() * n)
  const list = Array.from({ length: 2 + int(3) }, (_, i) => tenancy(`T${i}`, { persons: 1 + int(4), baseRents: [{ from: '2024-01', monthlyCents: 2000 + int(15000) }], prepayments: [{ from: '2024-01', monthlyCents: 5000 }] }))
  const ids = list.map((t) => t.id)
  const base = stock(list, [], HIGH)
  const units = base.units.map((u) => ({ ...u, areaM2: 30 + int(70), mea: 50 + int(200) }))
  const spread = (total: number): number[] => {
    const raw = ids.map(() => 1 + int(9))
    const sum = raw.reduce((a, x) => a + x, 0)
    const out = raw.map((x) => Math.floor((total * x) / sum))
    out[0] = (out[0] ?? 0) + total - out.reduce((a, x) => a + x, 0)
    return out
  }
  const shares = (total: number, keys: string[]): Record<string, number> => Object.fromEntries(spread(total).map((v, i) => [keys[i] ?? '', v]))
  const unitIds = units.map((u) => u.id)
  if (r() < 0.5) units.push({ id: 'eigen', propertyId: H, name: 'eigen', areaM2: 70, mea: 100, participates: false, selfUsed: true, selfPersons: 2, localRents: [] })
  if (r() < 0.5) units.push({ id: 'leer', propertyId: H, name: 'leer', areaM2: 45, mea: 80, participates: true, localRents: [] })
  const amount = (): number => 20000 + int(200000)
  const [a80, a100] = [amount(), amount()]
  return {
    ...base, units,
    equipment: unitIds.map((unitId, i) => ({ id: `e${i}`, propertyId: H, unitId, kind: 'smokeAlarm' as const, label: 'RWM', quantity: 1 + int(4), installedOn: '2020-01-01', removedOn: null, ownership: 'landlord' as const, responsible: 'landlord' as const, tenantReimbursed: false })) as unknown as NonNullable<TaxSource['equipment']>,
    meters: unitIds.map((unitId, i) => ({ id: `m${i}`, propertyId: H, name: `m${i}`, unitId, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
    readings: unitIds.flatMap((_, i) => [{ id: `r${i}a`, meterId: `m${i}`, date: '2025-12-31', value: 0 }, { id: `r${i}b`, meterId: `m${i}`, date: '2026-12-31', value: 10 + int(90) }]),
    costItems: [
      item('area', { amountCents: amount() }), item('units', { key: 'units', amountCents: amount() }), item('persons', { key: 'persons', amountCents: amount() }),
      item('devices', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents: amount() }),
      item('custom80', { key: 'custom', customShares: shares(80, unitIds), amountCents: amount() }), item('custom100', { key: 'custom', customShares: shares(100, unitIds), amountCents: amount() }),
      item('direct', { key: 'direct', directUnitId: 'uT0', amountCents: amount() }), item('meter', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: amount() }),
      item('amounts80', { key: 'amounts', tenancyAmounts: shares(Math.floor(a80 * 0.8), ids), amountCents: a80 }), item('amounts100', { key: 'amounts', tenancyAmounts: shares(a100, ids), amountCents: a100 }),
      item('mea', { key: 'external', externalBasis: { measure: 'mea', total: 1000, totalCents: amount() * 5 }, amountCents: amount() }),
      item('repair', { category: 'Nicht umlagefähig', amountCents: amount() }), item('some', { participantUnitIds: ['uT0', 'uT1'], amountCents: amount() }), item('credit', { amountCents: -amount() }),
    ],
  }
}

const SEEDS = Array.from({ length: Number(process.env.INV_TO ?? 25) }, (_, k) => k + 1)
const DAYS = (from: string, to: string): number => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1

test('Invariante: Quote und gekürzter Anteil hängen bei gleichbleibenden Mietern weder am Tag des Kaufs noch des Verkaufs', () => {
  const windows: (Owned & { from: string; to: string })[] = [
    { sold: '2026-01-31', from: '2026-01-01', to: '2026-01-31' }, { sold: '2026-06-30', from: '2026-01-01', to: '2026-06-30' }, { sold: '2026-11-30', from: '2026-01-01', to: '2026-11-30' },
    { bought: '2026-02-01', from: '2026-02-01', to: '2026-12-31' }, { bought: '2026-07-01', from: '2026-07-01', to: '2026-12-31' }, { bought: '2026-07-15', from: '2026-07-15', to: '2026-12-31' }, { bought: '2026-12-01', from: '2026-12-01', to: '2026-12-31' },
    { bought: '2026-03-01', sold: '2026-08-31', from: '2026-03-01', to: '2026-08-31' },
  ]
  const seen = new Map<string, number>()
  for (const seed of SEEDS) {
    const s = allKeys(seed)
    const plain = report(s)
    const p = first(plain)
    assert.equal(p.verdict, 'split', `Startwert ${seed}`)
    const unpaid = 1 - p.entgeltCents / p.comparisonCents
    for (const w of windows) {
      const where = `Startwert ${seed}, ${w.bought ?? ''}-${w.sold ?? ''}`
      const r = report(s, w)
      const t = first(r)
      // Miete zählt nach Monaten, Umlagen nach Tagen: Die Quote weicht genau um dieses Verhältnis bei den Umlagen ab, dazu
      // höchstens je ein halber Cent für die Umlagen und die Miete des angebrochenen Monats.
      const months = t.comparisonCents / p.comparisonCents
      const drift = Math.abs(DAYS(w.from, w.to) / 365 / months - 1) * p.chargesCents / p.comparisonCents
      near(t.entgeltCents / t.comparisonCents, p.entgeltCents / p.comparisonCents, drift + 2 / t.comparisonCents, `${where}: Quote`)
      const now = 1 - t.entgeltCents / t.comparisonCents
      for (const i of r.expenses.items) {
        // Der Anteil ist Kürzung durch (1 − Quote); gerundet ist nur die Kürzung, je auf einen halben Cent.
        near(cutOf(r, i.costItemId) / now, cutOf(plain, i.costItemId) / unpaid, 0.51 / now + 0.51 / unpaid, `${where}, ${i.costItemId}`)
        if (cutOf(r, i.costItemId) !== 0) seen.set(i.costItemId, (seen.get(i.costItemId) ?? 0) + 1)
      }
      // Beginn am Kauftag statt davor: derselbe Anteil. Die Abrechnung verteilt dann anders (Leerstand davor), gerundet auf
      // ganze Cent, und das Hochrechnen auf die Besitzzeit vergrößert den Rest-Cent.
      if (w.bought === undefined) continue
      const late = report({ ...s, tenancies: s.tenancies.map((x) => ({ ...x, start: w.from })) }, w)
      const l = first(late)
      assert.deepEqual([l.days, l.baseRentCents, l.comparisonCents], [t.days, t.baseRentCents, t.comparisonCents], `${where}: Beginn am Kauftag`)
      const then = 1 - l.entgeltCents / l.comparisonCents
      const cents = s.units.length * 365 / DAYS(w.from, '2026-12-31')
      for (const i of late.expenses.items) near(cutOf(late, i.costItemId) / then, cutOf(r, i.costItemId) / now, cents + 1 / then + 1 / now, `${where}, ${i.costItemId}: Beginn am Kauftag`)
    }
  }
  assert.deepEqual([...seen.keys()].sort(), allKeys(1).costItems.map((c) => c.id).sort(), 'jeder Schlüssel ist gekürzt vorgekommen')
})

test('Invariante: Die Anteile laut Abrechnung sind zusammen nie mehr als die Position, die Kürzung nie mehr als das Abziehbare', () => {
  let shares = 0
  for (const seed of SEEDS.filter((n) => n % 3 === 1)) {
    const { source } = randomTaxStock(makeRng(seed + 300))
    const s: TaxSource = { ...source, units: source.units.map((u) => ({ ...u, localRents: [{ ...RENT, monthlyCents: 5000000 }] })) }
    for (const year of TAX_STOCK_YEARS) {
      const mm = (n: number): string => `${year}-${String(1 + (n % 12)).padStart(2, '0')}-${['01', '15', '28'][n % 3]}`
      const plain = taxReportFor(s, TAX_STOCK_PROPERTY, year)
      const before = new Map(plain.expenses.items.map((i) => [i.costItemId, i.deductibleCents + (i.gratuitousCents ?? 0)]))
      for (const o of [{ sold: mm(seed) }, { bought: mm(seed * 5) }, { bought: `${year}-0${1 + (seed % 4)}-01`, sold: mm(6 + (seed % 6)) }, { sold: `${year}-01-01` }]) {
        const r = taxReportFor(withOwned(s, TAX_STOCK_PROPERTY, o), TAX_STOCK_PROPERTY, year)
        for (const i of r.expenses.items) {
          const where = `Startwert ${seed}, ${year}, ${JSON.stringify(o)}, ${i.costItemId}`
          const g = i.gratuitousCents ?? 0
          assert.equal(i.deductibleCents + g, before.get(i.costItemId), `${where}: abziehbar vor der Kürzung`)
          assert.ok(Math.abs(g) <= Math.abs(before.get(i.costItemId) ?? 0) && g * i.deductibleCents >= 0, `${where}: Kürzung ${g}`)
          const parts = i.steps.flatMap((x) => [...x.value.matchAll(/^(-?[\d.]+,\d\d) € Anteil .* laut Abrechnung/g)].map((m) => Math.round(Number((m[1] ?? '').replace(/\./g, '').replace(',', '.')) * 100)))
          const sum = parts.reduce((a, x) => a + x, 0)
          assert.ok(Math.abs(sum) <= Math.abs(i.amountCents) + parts.length, `${where}: Anteile ${sum} von ${i.amountCents}`)
          shares += parts.length
        }
      }
    }
  }
  assert.ok(shares > SEEDS.length)
})

test('Leer verkauftes oder leer gekauftes Haus: Leerstand zählt nur in der Besitzzeit', () => {
  const repair = [item('r', { category: 'Nicht umlagefähig' }), item('g', { category: 'Grundsteuer' })]
  const share = (over: Partial<Tenancy>, o: Owned): number[] => {
    const r = report(stock([tenancy('A', over)], repair, HIGH), o)
    const t = first(r)
    return ['r', 'g'].map((id) => cutOf(r, id) / (1 - t.entgeltCents / t.comparisonCents) / 1000000)
  }
  // Auszug 28.02., Verkauf 30.06.: 59 von 181 Tagen. Leer bis März nach Kauf im Januar bzw. ab Kauf im Juli bis September.
  for (const x of share({ end: '2026-02-28' }, { sold: '2026-06-30' })) near(x, 59 / 181, 1e-5, 'Auszug davor')
  for (const x of share({ start: '2026-10-01' }, { bought: '2026-07-01' })) near(x, 92 / 184, 1e-5, 'Einzug danach')
  for (const x of share({ start: '2026-04-01' }, { sold: '2026-06-30' })) near(x, 91 / 181, 1e-5, 'Einzug davor')
})

test('Leistungszeitraum: Einzelbeträge und Kosten nur nach dem Kauf zählen ganz zur Besitzzeit', () => {
  const amounts = (over: Partial<Item>) => {
    const r = report(stock([tenancy('A')], [item('m', { key: 'amounts', category: 'Heizung und Warmwasser', amountCents: 180000, tenancyAmounts: { A: 180000 }, ...over })]), { bought: '2026-07-01' })
    return { charges: first(r).chargesCents, text: JSON.stringify(r.expenses.items) }
  }
  assert.equal(amounts({}).charges, Math.round(180000 * 184 / 365), 'ohne Angabe: das ganze Jahr')
  assert.equal(amounts({ serviceFrom: '2026-07-01', serviceTo: '2026-12-31' }).charges, 180000)
  assert.match(amounts({}).text, /Zeit vom 01\.07\.2026 bis 31\.12\.2026.*Einzelbeträge gelten dabei/)
})

// Die Abrechnung verteilt Fläche, Einheiten, Personen und Direktes über das ganze Jahr, auch wenn die Rechnung nur für die Zeit
// nach dem Kauf gilt. Der Leerstand davor steht also mit in der Position und gehört nicht zum Anteil (Durchsicht).
test('Leistungszeitraum in der Besitzzeit: derselbe Anteil wie ohne Angabe, bei jedem Schlüssel und gleich, ab wann der Mieter erfasst ist', () => {
  const cases: { over: Partial<Tenancy>; o: Owned; from: string; to: string }[] = [
    { over: { start: '2026-07-01' }, o: { bought: '2026-07-01' }, from: '2026-07-01', to: '2026-12-31' },
    { over: { start: '2026-10-01' }, o: { bought: '2026-07-01' }, from: '2026-07-01', to: '2026-12-31' },
    { over: {}, o: { bought: '2026-07-01' }, from: '2026-07-01', to: '2026-12-31' },
    { over: { end: '2026-06-30' }, o: { sold: '2026-06-30' }, from: '2026-01-01', to: '2026-06-30' },
    { over: { end: '2026-02-28' }, o: { sold: '2026-06-30' }, from: '2026-01-01', to: '2026-06-30' },
  ]
  for (const c of cases) for (const key of [{}, { key: 'units' }, { key: 'persons' }, { key: 'direct', directUnitId: 'uA' }] as Partial<Item>[]) {
    const shareOf = (service: Partial<Item>): number => {
      const r = report(stock([tenancy('A', c.over)], [item('v', { ...key, amountCents: 120000, ...service })], HIGH), c.o)
      const t = first(r)
      return cutOf(r, 'v') / (1 - t.entgeltCents / t.comparisonCents)
    }
    near(shareOf({ serviceFrom: c.from, serviceTo: c.to }), shareOf({}), 2, `${JSON.stringify(c)}, ${key.key ?? 'area'}`)
  }
})

test('Kosten nach dem Verkauf: die Quote des letzten Jahres im Besitz, ohne sie sagt es der Bericht', () => {
  const s = stock([tenancy('A')], [item('r', { category: 'Nicht umlagefähig' })])
  for (const sold of ['2026-01-01', '2025-12-31', '2025-06-30']) {
    const r = report(s, { sold })
    assert.equal(r.cheapRent?.quoteYear, 2025, sold)
    // 200 € kalt von 1.100 € ortsüblich
    assert.equal(cutOf(r, 'r'), Math.round(1000000 * (1 - 200 / 1100)), sold)
    assert.match(JSON.stringify(r.expenses.items), /mit der Quote aus 2025/)
  }
  // Kauf nach dem Verkauf ist ein Erfassungsfehler: keine Quote, aber eine Aussage
  assert.equal(report(s, { sold: '2025-06-30', bought: '2025-09-01' }).cheapRent?.quoteYear, null)
  assert.equal(report(s).cheapRent?.quoteYear, undefined)
  assert.equal(report(s, { bought: '2025-03-01' }).cheapRent?.owned, undefined, 'Kauf in einem früheren Jahr ändert nichts')
})
