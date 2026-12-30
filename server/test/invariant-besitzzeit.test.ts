// Verbilligte Vermietung bei Kauf oder Verkauf im Jahr (#1161, #1167, server/src/ownedWindow.ts): Quote und gekürzter Anteil
// hängen bei gleichbleibenden Mietern weder am Tag des Kaufs noch am Tag des Verkaufs, bei jedem Umlageschlüssel. Geprüft
// über Zufallsbestände, dazu feste Fälle. Mehr Startwerte mit INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { taxReportFor } from '../src/calc.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import { degreeDayPermille } from '../../shared/degreeDays.ts'
import { hkvDegreeDays } from '../../shared/law/heizkostenv.ts'
import { valueAt } from '../../shared/law/register.ts'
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
    equipment: unitIds.map((unitId, i) => ({ id: `e${i}`, propertyId: H, unitId, kind: 'smokeAlarm' as const, label: 'RWM', quantity: 1 + int(4), installedOn: '2020-01-01', removedOn: null, ownership: 'owned' as const, responsible: 'landlord' as const, tenantReimbursed: false })),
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

// „Nur Heizung“ mit freiem Schlüssel, beim Wechsel nach Gradtagen geteilt
const degreePlant = { heatingPlants: [{ id: 'p', propertyId: H, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }] as unknown as NonNullable<TaxSource['heatingPlants']> }
const degreeItem = (amountCents: number): Item => item('degree', { category: 'Heizung und Warmwasser', heatingPlantId: 'p', heatingTarget: 'heating', amountCents })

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
    const base = allKeys(seed)
    const s = { ...base, ...degreePlant, costItems: [...base.costItems, degreeItem(20000 + seed * 5000)] }
    const plain = report(s)
    const p = first(plain)
    assert.equal(p.verdict, 'split', `Startwert ${seed}`)
    const unpaid = 1 - p.entgeltCents / p.comparisonCents
    for (const w of windows) {
      const where = `Startwert ${seed}, ${w.bought ?? ''}-${w.sold ?? ''}`
      const r = report(s, w)
      const t = first(r)
      // Miete und Umlagen zählen nach demselben Zeitmaß: Es bleibt je ein halber Cent für die Umlagen, die Miete und die ortsübliche
      // Miete des angebrochenen Monats.
      near(t.entgeltCents / t.comparisonCents, p.entgeltCents / p.comparisonCents, 1.5 / t.comparisonCents, `${where}: Quote`)
      assert.equal(t.quotePercent, p.quotePercent, `${where}: Quote in Prozent`)
      // Zwischenablesungen verschieben den Anteil an der Position (A verbraucht fast alles im Januar), nicht die Quote.
      const read = first(report({ ...s, readings: [...s.readings ?? [], ...s.units.flatMap((_, i) => (s.meters?.some((m) => m.id === `m${i}`) ? [reading(`m${i}`, '2026-01-31', i === 0 ? 9 : 1)] : []))] }, w))
      assert.equal(read.entgeltCents, t.entgeltCents, `${where}: Quote mit Zwischenablesung`)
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
  assert.deepEqual([...seen.keys()].sort(), [...allKeys(1).costItems.map((c) => c.id), 'degree'].sort(), 'jeder Schlüssel ist gekürzt vorgekommen')
})

// Der Nenner der Quote zählt jeden Monat gleich; zählten die Umlagen im Zähler nach Gradtagen, wären es hier 52,48 % und keine Kürzung.
test('Quote bei Gradtagen: Der Verkauf im Sommer hebt sie nicht über die Grenze', () => {
  const s = stock(['A', 'B'].map((id) => tenancy(id, { baseRents: [{ from: '2024-01', monthlyCents: 24000 }] })), [degreeItem(300000)], 73500)
  const r = report({ ...s, ...degreePlant, units: s.units.map((u) => ({ ...u, areaM2: 50 })) }, { sold: '2026-06-30' })
  // 6 × 240 € + 1.500 € × 6/12 = 2.190 € von 6 × 735 € = 4.410 €, also 49,65 %; 3.000 − 1.500 × (1 − 2.190 / 4.410)
  assert.deepEqual([first(r).entgeltCents, first(r).comparisonCents, first(r).verdict], [219000, 441000, 'split'])
  assert.equal(300000 - cutOf(r, 'degree'), 224490)
})

test('Invariante: Die Anteile laut Abrechnung sind zusammen nie mehr als die Position, die Kürzung nie mehr als das Abziehbare', () => {
  let shares = 0
  for (const seed of SEEDS.filter((n) => n % 3 === 1)) {
    const { source } = randomTaxStock(makeRng(seed + 300))
    const s: TaxSource = { ...source, units: source.units.map((u) => ({ ...u, localRents: [{ ...RENT, monthlyCents: 5000000 }] })) }
    for (const year of TAX_STOCK_YEARS) {
      const mm = (n: number): string => `${year}-${String(1 + (n % 12)).padStart(2, '0')}-${['01', '15', '28'][n % 3]}`
      for (const o of [{ sold: mm(seed) }, { bought: mm(seed * 5) }, { bought: `${year}-0${1 + (seed % 4)}-01`, sold: mm(6 + (seed % 6)) }, { sold: `${year}-01-01` }]) {
        const r = taxReportFor(withOwned(s, TAX_STOCK_PROPERTY, o), TAX_STOCK_PROPERTY, year)
        // Derselbe Bestand ohne ortsübliche Miete: Der private Teil zählt selbst nur die Besitzzeit (#1434).
        const plain = taxReportFor(withOwned(source, TAX_STOCK_PROPERTY, o), TAX_STOCK_PROPERTY, year)
        const before = new Map(plain.expenses.items.map((i) => [i.costItemId, i.deductibleCents + (i.gratuitousCents ?? 0)]))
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
  assert.equal(amounts({}).charges, 90000, 'ohne Angabe: das ganze Jahr, davon 6 von 12 Monaten')
  assert.equal(amounts({ serviceFrom: '2026-07-01', serviceTo: '2026-12-31' }).charges, 180000)
  assert.match(amounts({}).text, /Zeit vom 01\.07\.2026 bis 31\.12\.2026.*Ein Einzelbetrag gilt dabei für die Tage, an denen das Mietverhältnis läuft/)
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

// Das Gewicht des Leerstands beim Schlüssel nach Verbrauch: Ein Zählerwechsel im Jahr ändert den Verbrauch nicht (#1317).
test('Nach Verbrauch, zwei Wohnungen zu verschiedenen Zeiten leer: mit Zählerwechsel dieselbe Kürzung wie ohne', () => {
  const swapped = (steps: { date: string; value: number; oldEndValue?: number }[]): TaxReport => {
    const s = stock([tenancy('A'), tenancy('B', { end: '2026-03-31' }), tenancy('C', { start: '2026-10-01' })], [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 300000 })], HIGH)
    const plain = (m: string) => [{ id: `${m}1`, meterId: m, date: '2025-12-31', value: 0 }, { id: `${m}2`, meterId: m, date: '2026-12-31', value: 100 }]
    return report({
      ...s, meters: s.units.map((u) => ({ id: `m${u.id}`, propertyId: H, name: u.id, unitId: u.id, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
      readings: [...plain('muA'), ...plain('muC'), ...steps.map((x, i) => ({ id: `b${i}`, meterId: 'muB', ...x, ...(x.oldEndValue === undefined ? {} : { replacement: true }) }))],
    }, { bought: '2026-07-01' })
  }
  const without = swapped([{ date: '2025-12-31', value: 500 }, { date: '2026-07-02', value: 550 }, { date: '2026-12-31', value: 600 }])
  const cuts = [
    // Das neue Gerät beginnt bei null, bei einem eigenen Stand, und zweimal getauscht
    swapped([{ date: '2025-12-31', value: 500 }, { date: '2026-07-02', value: 0, oldEndValue: 550 }, { date: '2026-12-31', value: 50 }]),
    swapped([{ date: '2025-12-31', value: 500 }, { date: '2026-07-02', value: 700, oldEndValue: 550 }, { date: '2026-12-31', value: 750 }]),
    swapped([{ date: '2025-12-31', value: 500 }, { date: '2026-07-02', value: 0, oldEndValue: 550 }, { date: '2026-07-03', value: 9, oldEndValue: 0 }, { date: '2026-12-31', value: 59 }]),
  ].map((r) => cutOf(r, 'w'))
  assert.ok(cutOf(without, 'w') > 0)
  assert.deepEqual(cuts, cuts.map(() => cutOf(without, 'w')))
})

test('Invariante: Zählerwechsel an beliebigen Tagen ändern keine Kürzung, bei zufälligen Leerständen', () => {
  let moved = 0
  for (const seed of SEEDS) {
    const r = makeRng(seed + 1317)
    const int = (n: number): number => Math.floor(r() * n)
    const day = (month: number): string => `2026-${String(month).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const base = allKeys(seed)
    // Die erste Wohnung ist durchgehend vermietet, die übrigen ziehen ein oder aus.
    const tenancies = base.tenancies.map((t, i) => (i === 0 ? t : int(2) === 0 ? { ...t, end: day(1 + int(6)) } : { ...t, start: day(7 + int(6)) }))
    const devices = base.meters.map((m) => ({ id: m.id, date: day(2 + int(10)), before: int(40), after: int(40), start: int(300), fresh: int(3) === 0 ? int(900) : 0 }))
    const readingsOf = (swap: boolean): TaxSource['readings'] => devices.flatMap((d) => [
      { id: `${d.id}a`, meterId: d.id, date: '2025-12-31', value: d.start },
      swap ? { id: `${d.id}w`, meterId: d.id, date: d.date, value: d.fresh, replacement: true, oldEndValue: d.start + d.before } : { id: `${d.id}w`, meterId: d.id, date: d.date, value: d.start + d.before },
      { id: `${d.id}b`, meterId: d.id, date: '2026-12-31', value: (swap ? d.fresh : d.start + d.before) + d.after + 1 },
    ])
    const s = { ...base, tenancies, costItems: base.costItems.filter((c) => c.key !== 'amounts') }
    for (const o of [{ bought: day(3 + int(8)) }, { sold: day(2 + int(9)) }]) {
      const cuts = [false, true].map((swap) => report({ ...s, readings: readingsOf(swap) }, o).expenses.items.map((i) => [i.costItemId, i.gratuitousCents ?? 0]))
      assert.deepEqual(cuts[1], cuts[0], `Startwert ${seed}, ${JSON.stringify(o)}`)
      if (cuts[0]?.some(([id, cents]) => id === 'meter' && cents !== 0)) moved++
    }
  }
  assert.ok(moved > SEEDS.length)
})

// Das Gewicht des Leerstands kommt auf demselben Weg zustande wie der Verbrauch in der Abrechnung (#1319).
const D0 = '2025-12-31'
const D1 = '2026-12-31'
const reading = (meterId: string, date: string, value: number) => ({ id: `${meterId}-${date}`, meterId, date, value })
// Drei gleich große Wohnungen, B ab April leer, C bis September, Kauf am 01.07., Wasser 1.200 €
function threeFlats(b: [string, number][], over: { unit?: string; type?: 'kaltwasser' | 'warmwasser' } = {}): number {
  const s = stock([tenancy('A'), tenancy('B', { end: '2026-03-31' }), tenancy('C', { start: '2026-10-01' })], [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000 })], 65000)
  const meter = (u: string) => ({ id: `mu${u}`, propertyId: H, name: u, unitId: `u${u}`, type: u === 'B' ? over.type ?? 'kaltwasser' : 'kaltwasser', unit: u === 'B' ? over.unit ?? 'm³' : 'm³' })
  return 120000 - cutOf(report({
    ...s, units: s.units.map((u) => ({ ...u, areaM2: 50 })), meters: ['A', 'B', 'C'].map(meter) as TaxSource['meters'],
    readings: [...['muA', 'muC'].flatMap((m) => [reading(m, D0, 0), reading(m, D1, 40)]), ...b.map(([date, value]) => reading('muB', date, value))],
  }, { bought: '2026-07-01' }), 'w')
}
test('Nach Verbrauch: Ein Zähler in Litern zählt in der Besitzzeit wie einer in m³', () => {
  assert.equal(threeFlats([[D0, 100], [D1, 140]]), 94359)
  assert.equal(threeFlats([[D0, 100000], [D1, 140000]], { unit: 'l' }), 94359)
})
test('Nach Verbrauch: Eine frühe Anfangsablesung zählt anteilig, eine zusätzliche im Dezember des Vorjahres nicht mit', () => {
  // 41 Tage vor dem Jahr mit 0,1 m³ je Tag, danach 40 m³ im Jahr
  const early = threeFlats([['2025-11-20', 95.9], [D0, 100], ['2026-07-02', 120], [D1, 140]])
  assert.equal(threeFlats([['2025-12-05', 90], [D0, 100], [D1, 140]]), 94359)
  assert.equal(early, threeFlats([[D0, 100], ['2026-07-02', 120], [D1, 140]]))
  // Ohne Ablesung zum Jahreswechsel: 224 Tage bis zum 02.07., davon 183 im Jahr
  const from = 120 - (183 * 25) / 224
  near(threeFlats([['2025-11-20', 95], ['2026-07-02', 120], [D1, 140]]), threeFlats([[D0, from], ['2026-07-02', 120], [D1, 140]]), 1, 'früher Anfang')
})
test('Nach Verbrauch: Beim Kaltwasser zählt auch der Warmwasserzähler einer Wohnung, wie in der Abrechnung', () => {
  assert.equal(threeFlats([[D0, 100], [D1, 140]], { type: 'warmwasser' }), 94359)
})

test('Invariante: Einheit des Zählers und Ablesungen vor dem Jahr ändern keine Kürzung, bei zufälligen Leerständen', () => {
  let moved = 0
  for (const seed of SEEDS) {
    const r = makeRng(seed + 1319)
    const int = (n: number): number => Math.floor(r() * n)
    const day = (month: number): string => `2026-${String(month).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const base = allKeys(seed)
    const tenancies = base.tenancies.map((t, i) => (i === 0 ? t : int(2) === 0 ? { ...t, end: day(1 + int(6)) } : { ...t, start: day(7 + int(6)) }))
    const s = { ...base, tenancies, costItems: base.costItems.filter((c) => c.key !== 'amounts') }
    const devices = base.meters.map((m, i) => ({ m, litres: i === 0 || int(2) === 0, use: 1 + int(80), start: 100 + int(300), before: int(60), on: `2025-${['06-30', '11-20', '12-01', '12-05', '12-30'][int(5)] ?? ''}` }))
    // `mode`: in m³ mit den Ständen zum Jahreswechsel; in Litern; mit einer Ablesung davor; mit gleichmäßigem Verbrauch über den Jahreswechsel
    const variant = (mode: 'plain' | 'litres' | 'earlier' | 'across'): TaxSource => ({
      ...s, meters: base.meters.map((m, i) => (mode === 'litres' && devices[i]?.litres ? { ...m, unit: 'l' } : m)),
      readings: devices.flatMap((d) => {
        const f = mode === 'litres' && d.litres ? 1000 : 1
        const days = (Date.parse(D0) - Date.parse(d.on)) / 86400000
        return [
          ...(mode === 'earlier' ? [reading(d.m.id, d.on, d.start - d.before)] : []),
          mode === 'across' ? reading(d.m.id, d.on, d.start - (d.use * days) / 365) : reading(d.m.id, D0, d.start * f),
          reading(d.m.id, D1, (d.start + d.use) * f),
        ]
      }),
    })
    for (const o of [{ bought: day(3 + int(8)) }, { sold: day(2 + int(9)) }]) {
      const cuts = (mode: Parameters<typeof variant>[0]) => report(variant(mode), o).expenses.items.map((i) => [i.costItemId, i.gratuitousCents ?? 0] as const)
      const plain = cuts('plain')
      for (const mode of ['litres', 'earlier', 'across'] as const) {
        cuts(mode).forEach(([id, cents], i) => near(cents, plain[i]?.[1] ?? NaN, mode === 'across' ? 1 : 0, `Startwert ${seed}, ${mode}, ${JSON.stringify(o)}, ${id}`))
      }
      if (plain.some(([id, cents]) => id === 'meter' && cents !== 0)) moved++
    }
  }
  assert.ok(moved > SEEDS.length)
})

// Ein Zähler für die ganze Wohnung mit Zimmern ergibt dieselbe Kürzung wie eigene Zähler der Zimmer mit ihrem Teil: Die Abrechnung
// teilt ihn nach Fläche auf die Zimmer (#1323); deren leere Tage sind Leerstand wie bei eigenen Zählern (#1368).
type RoomFlat = { rooms: Tenancy[]; areas: number[]; others: Tenancy[]; use: number; selfUsed?: boolean; skip?: string }
function withRooms(f: RoomFlat, meters: 'flat' | 'rooms', roomSplit: 'area' | 'persons' = 'area'): TaxSource {
  const total = f.areas.reduce((a, x) => a + x, 0)
  const s = stock([tenancy('A'), ...f.others, ...f.rooms], [], 65000)
  const isRoom = (id: string): number => f.rooms.findIndex((t) => t.unitId === id)
  const units = [
    ...s.units.map((u) => (isRoom(u.id) < 0 ? { ...u, areaM2: 50 } : { ...u, areaM2: f.areas[isRoom(u.id)] ?? 0, parentUnitId: 'wg' })),
    { id: 'wg', propertyId: H, name: 'WG', areaM2: total, participates: true, localRents: [] },
    ...(f.selfUsed ? [{ id: 'uS', propertyId: H, name: 'S', areaM2: total, parentUnitId: 'wg', participates: false, selfUsed: true, selfPersons: 1, localRents: [] }] : []),
  ]
  const all = f.selfUsed ? 2 * total : total
  const uses = new Map<string, number>([['uA', 40], ...f.others.map((t): [string, number] => [t.unitId, 40]),
    ...(meters === 'flat' ? [['wg', f.use] as [string, number]] : units.filter((u) => 'parentUnitId' in u).map((u): [string, number] => [u.id, (f.use * u.areaM2) / all]))])
  const participantUnitIds = f.skip === undefined ? undefined : units.map((u) => u.id).filter((id) => id !== 'wg' && id !== f.skip)
  return {
    ...s, units, meters: [...uses.keys()].map((u) => ({ id: `m${u}`, propertyId: H, name: u, unitId: u, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
    readings: [...uses].flatMap(([u, v]) => [reading(`m${u}`, D0, 0), reading(`m${u}`, D1, v)]),
    costItems: [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000, ...(meters === 'flat' ? { roomSplit } : {}), ...(participantUnitIds ? { participantUnitIds } : {}) })],
  }
}
test('Nach Verbrauch: leere Zimmer unter dem Zähler ihrer Wohnung zählen mit ihren leeren Tagen', () => {
  const f: RoomFlat = { rooms: [tenancy('Z1', { end: '2026-06-30' }), tenancy('Z2', { end: '2026-06-30' }), tenancy('Z3'), tenancy('Z4')], areas: [20, 20, 20, 20], others: [tenancy('C', { start: '2026-07-01' })], use: 80 }
  const deductible = (s: TaxSource, o: Owned): number => 120000 - cutOf(report(s, o), 'w')
  for (const [o, cents] of [[{ bought: '2026-07-01' }, 100385], [{ sold: '2026-06-30' }, 100385]] as const) {
    // 300 € von 1.200 €, Umlagen 150 €: 1.200 − 300 × (1 − 1.350 / 3.900) = 1.003,85 €;
    // ein Cent Spielraum, weil die Abrechnung auf ganze Cent teilt
    near(deductible(withRooms(f, 'rooms'), o), cents, 1, JSON.stringify(o))
    near(deductible(withRooms(f, 'flat'), o), cents, 1, JSON.stringify(o))
    near(deductible(withRooms(f, 'flat', 'persons'), o), cents, 1, JSON.stringify(o))
  }
})
test('Invariante: Zähler der Wohnung oder eigene Zähler der Zimmer ergeben dieselbe Kürzung, bei zufälligen Leerständen', () => {
  let moved = 0
  for (const seed of SEEDS) {
    const r = makeRng(seed + 573)
    const int = (n: number): number => Math.floor(r() * n)
    const day = (month: number): string => `2026-${String(month).padStart(2, '0')}-${String(1 + int(28)).padStart(2, '0')}`
    const some = (id: string): Tenancy => tenancy(id, [{}, { end: day(1 + int(6)) }, { start: day(7 + int(6)) }][int(3)])
    const rooms = Array.from({ length: 2 + int(3) }, (_, i) => some(`Z${i}`))
    const f: RoomFlat = { rooms, areas: rooms.map(() => 8 + int(20)), others: Array.from({ length: int(3) }, (_, i) => some(`C${i}`)), use: 20 + int(100), selfUsed: int(3) === 0, ...(int(4) === 0 ? { skip: 'uZ0' } : {}) }
    for (const o of [{ bought: day(3 + int(8)) }, { sold: day(2 + int(9)) }]) {
      // Ein Zimmer außerhalb der Teilnehmer mit eigenem Zähler zählt gar nicht zur Position, unter dem der Wohnung schon:
      // Verglichen wird dann nur, dass die Kürzung zwischen null und dem Anteil an der ganzen Position bleibt.
      const flat = cutOf(report(withRooms(f, 'flat'), o), 'w')
      if (f.skip !== undefined) { assert.ok(flat > 0 && flat < 120000, `Startwert ${seed}`); continue }
      near(flat, cutOf(report(withRooms(f, 'rooms'), o), 'w'), 1, `Startwert ${seed}, ${JSON.stringify(o)}`)
      if (flat > 0) moved++
    }
  }
  assert.ok(moved > SEEDS.length)
})

// Zwischenablesung beim Auszug: Was der Mieter verbraucht hat, steht nicht im Leerstand (#1326). A 40 m³ gleichmäßig, B 40 m³ bis zum
// Auszug am 31.03. und danach 0,01 m³ am Tag, C 40 m³ gleichmäßig, leer bis Ende September, Wasser 1.200 €.
test('Nach Verbrauch mit Zwischenablesung beim Auszug: Der Leerstand zählt mit dem Verbrauch der leeren Tage', () => {
  const deductible = (o: Owned): number => {
    const s = stock([tenancy('A'), tenancy('B', { end: '2026-03-31' }), tenancy('C', { start: '2026-10-01' })], [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000 })], 65000)
    return 120000 - cutOf(report({
      ...s, meters: ['A', 'B', 'C'].map((u) => ({ id: `mu${u}`, propertyId: H, name: u, unitId: `u${u}`, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
      readings: [reading('muA', D0, 0), reading('muA', D1, 40), reading('muC', D0, 0), reading('muC', D1, 40), reading('muB', D0, 0), reading('muB', '2026-03-31', 40), reading('muB', D1, 42.75)],
    }, o), 'w')
  }
  // Umlagen 40/122,75 × 1.200 € = 391,04 €, davon 6/12: Quote 1.395,52 / 3.900. Kauf: 20,1644 von 42,1688 m³ sind 573,82 €, also
  // 1.200 − 573,82 × (1 − 0,35783) = 831,51 €. Verkauf: 19,8356 von 80,5812 m³ sind 295,39 €, also 1.010,31 €.
  near(deductible({ bought: '2026-07-01' }), 83151, 1, 'Kauf')
  near(deductible({ sold: '2026-06-30' }), 101031, 1, 'Verkauf')
})

// Die Beispiele aus #1327: je 1.200 €, zwei Wohnungen mit 50 m², A für 200 € von 650 € ortsüblich
test('Personen, Gradtage und Nutzungswechsel: Der Anteil folgt dem Schlüssel, die Quote den Monaten', () => {
  const deductible = (b: Partial<Tenancy>, i: Item, o: Owned, over: Partial<TaxSource> = {}): number => {
    const s = stock([tenancy('A'), tenancy('B', b)], [{ ...i, amountCents: 120000 }], 65000)
    return 120000 - cutOf(report({ ...s, units: s.units.map((u) => ({ ...u, areaM2: 50 })), ...over }, o), i.id)
  }
  const more = { personHistory: [{ from: '2024-01-01', persons: 1 }, { from: '2026-07-01', persons: 3 }] }
  assert.equal(deductible(more, item('p', { key: 'persons' }), { bought: '2026-07-01' }), 100765)
  assert.equal(deductible(more, item('p', { key: 'persons' }), { sold: '2026-06-30' }), 81530)
  // Anteil 600 € (B ist leer), Umlagen 600 € × 6/12: 1.200 − 600 × (1 − 1.500 / 3.900)
  assert.equal(deductible({ end: '2026-06-30' }, degreeItem(0), { bought: '2026-07-01' }, degreePlant), 83077)
  // Im Jahr 1.200 € × (181 + 184/2) / 365 = 897,53 €, davon 6/12 in der Quote. Anteil 599,99 €, weil die Abrechnung
  // auf ganze Cent teilt (897,53 und 302,47 €): 1.200 − 599,99 × (1 − 1.648,77 / 3.900)
  const late = stock([tenancy('A')], [], 65000).units.map((u) => ({ ...u, areaM2: 50 }))
  assert.equal(deductible({ start: '2026-07-01' }, item('u', { key: 'units' }), { bought: '2026-07-01' }, {
    units: [...late, { id: 'uB', propertyId: H, name: 'uB', areaM2: 50, participates: false, usageChanges: [{ from: '2026-07-01', usage: 'vermietet' }], localRents: [] }],
  }), 85366)
})

// **Jeder Tag für sich.** Der Maßstab ist hier unabhängig von der Berechnung: Für jeden Tag steht fest, wie viel jede Wohnung an ihm
// zählt und wer sie hat. Der Anteil des verbilligten Mieters an der Position ist die Summe seiner Tage in der Besitzzeit durch die
// Summe aller. `perDay`: Jeder Tag trägt gleich viel vom Betrag (Fläche, Einheiten), sonst zählt die Menge selbst.
const YEAR_DAYS = Array.from({ length: 365 }, (_, i) => new Date(Date.UTC(YEAR, 0, 1 + i)).toISOString().slice(0, 10))
type DayCase = { s: TaxSource; perDay: boolean; first: (day: string, window: string[]) => number; all: (day: string, window: string[]) => number }
const DAY_CASES = ['meter', 'main', 'persons', 'devices', 'area', 'units', 'degree', 'rooms', 'roomPersons', 'rest'] as const
function dayCase(kind: (typeof DAY_CASES)[number], seed: number): DayCase {
  const r = makeRng(seed * 31 + DAY_CASES.indexOf(kind))
  const int = (n: number): number => Math.floor(r() * n)
  const day = (from: number, to: number): string => YEAR_DAYS[from + int(to - from)] ?? D1
  const some = (id: string): Tenancy => {
    const [end, start] = [day(20, 180), day(185, 340)]
    return tenancy(id, { persons: 1 + int(3), ...[{}, { end }, { start }][int(3)] })
  }
  // Der verbilligte Mieter A hat die Wohnung das ganze Jahr oder zieht mitten im Jahr ein oder aus.
  const list = [some('A'), ...Array.from({ length: 1 + int(3) }, (_, i) => some(`T${i}`))]
  if (kind === 'persons' || kind === 'roomPersons') for (const t of list) t.personHistory = [{ from: t.start, persons: t.persons ?? 1 }, { from: day(20, 340), persons: 1 + int(4) }].filter((h, i) => i === 0 || h.from > t.start)
  const here = (t: Tenancy, d: string): boolean => t.start <= d && (t.end === null || d <= t.end)
  const personsOn = (t: Tenancy, d: string): number => (here(t, d) ? (t.personHistory ?? []).reduce((a, h) => (h.from <= d ? h.persons : a), t.persons ?? 1) : 1)
  const a = list[0] ?? tenancy('A')
  const base = stock(list, [], HIGH)
  const amountCents = 5000000
  const area = (unitId: string): number => base.units.find((u) => u.id === unitId)?.areaM2 ?? 0
  const sumOf = (f: (t: Tenancy) => number): number => list.reduce((x, t) => x + f(t), 0)
  if (kind === 'meter' || kind === 'main') {
    // Ablesungen an zufälligen Tagen und an jedem Tag, an dem jemand ein- oder auszieht; dazwischen je Tag gleich viel
    const usage = new Map([...list.map((t) => t.unitId), 'main'].map((id) => {
      const own = list.find((t) => t.unitId === id)
      const cuts = [...new Set([D1, day(5, 120), day(120, 240), day(240, 360), ...(own?.end ? [own.end] : []), ...(own && own.start > D0 ? [YEAR_DAYS[YEAR_DAYS.indexOf(own.start) - 1] ?? D1] : [])])].sort()
      return [id, cuts.map((to) => ({ to, perDay: int(4) === 0 ? 0 : (1 + int(40)) / 100 }))] as const
    }))
    const on = (id: string, d: string): number => usage.get(id)?.find((x) => d <= x.to)?.perDay ?? 0
    const extra = kind === 'main'
    const total = (d: string): number => sumOf((t) => on(t.unitId, d)) + (extra ? on('main', d) : 0)
    const readings = [...list.map((t) => t.unitId), ...(extra ? ['main'] : [])].flatMap((id) => {
      let value = 0
      const ends = new Set(id === 'main' ? YEAR_DAYS : usage.get(id)?.map((x) => x.to))
      return [reading(`m${id}`, D0, 0), ...YEAR_DAYS.flatMap((d) => { value += id === 'main' ? total(d) : on(id, d); return ends.has(d) ? [reading(`m${id}`, d, value)] : [] })]
    })
    // Mit Hauptzähler steht daneben eine bewohnte Wohnung ohne Zähler; ihr Verbrauch ist der Rest.
    const bare = extra ? [tenancy('N')] : []
    return {
      s: { ...base, tenancies: [...list, ...bare], units: [...base.units, ...bare.map((t) => ({ id: t.unitId, propertyId: H, name: 'N', areaM2: 40, participates: true, localRents: [] }))], readings,
        meters: [...list.map((t) => t.unitId), ...(extra ? ['main'] : [])].map((id) => ({ id: `m${id}`, propertyId: H, name: id, unitId: id === 'main' ? null : id, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
        costItems: [item('x', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents })] },
      perDay: false, first: (d) => (here(a, d) ? on(a.unitId, d) : 0), all: total,
    }
  }
  if (kind === 'rest') {
    // Der Rest geht nach den Zählern; W liegt nur einen Teil des Jahres in der Abrechnung und steht dort leer. In der Abrechnung nimmt W außerhalb nichts vom
    // Rest auf (#1367), für die Steuer schon (#163): Jeder m³ zählt mit demselben Aufschlag, die Anteile sind die an den Zählern.
    const from = day(20, 340)
    const after = int(2) === 0
    const perDay = new Map([...list.map((t) => t.unitId), 'uW'].map((id) => [id, (1 + int(40)) / 100]))
    const on = (id: string): number => perDay.get(id) ?? 0
    const extra = 1 + int(20)
    const all = 365 * [...perDay.values()].reduce((x, v) => x + v, 0) + extra
    return {
      s: { ...base, units: [...base.units, { id: 'uW', propertyId: H, name: 'W', areaM2: 40, participates: !after, usageChanges: [{ from, usage: after ? 'vermietet' as const : 'ausgenommen' as const }], localRents: [] }],
        meters: [...perDay.keys(), 'main'].map((id) => ({ id: `m${id}`, propertyId: H, name: id, unitId: id === 'main' ? null : id, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
        readings: [...[...perDay].flatMap(([id, v]) => [reading(`m${id}`, D0, 0), reading(`m${id}`, D1, 365 * v)]), reading('mmain', D0, 0), reading('mmain', D1, all)],
        costItems: [item('x', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'meter', unitIds: null, subMeters: [] } })] },
      perDay: false, first: (d) => (here(a, d) ? on(a.unitId) : 0), all: () => sumOf((t) => on(t.unitId)) + on('uW'),
    }
  }
  if (kind === 'persons') return { s: { ...base, costItems: [item('x', { key: 'persons', amountCents })] }, perDay: false, first: (d) => (here(a, d) ? personsOn(a, d) : 0), all: (d) => sumOf((t) => personsOn(t, d)) }
  if (kind === 'devices') {
    const rows = list.flatMap((t, i) => Array.from({ length: 2 }, (_, k) => ({ unitId: t.unitId, quantity: 1 + int(3), from: k === 0 ? '2020-01-01' : day(10, 350), to: int(3) === 0 ? day(200, 360) : null, id: `e${i}${k}` })))
      .map((x) => (x.to !== null && x.to < x.from ? { ...x, to: null } : x))
    const count = (unitId: string, d: string): number => rows.reduce((x, e) => x + (e.unitId === unitId && e.from <= d && (e.to === null || d <= e.to) ? e.quantity : 0), 0)
    const equipment = rows.map((e) => ({ id: e.id, propertyId: H, unitId: e.unitId, kind: 'smokeAlarm' as const, label: 'RWM', quantity: e.quantity, installedOn: e.from, removedOn: e.to, ownership: 'owned' as const, responsible: 'landlord' as const, tenantReimbursed: false }))
    return { s: { ...base, equipment, costItems: [item('x', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents })] }, perDay: false, first: (d) => (here(a, d) ? count(a.unitId, d) : 0), all: (d) => sumOf((t) => count(t.unitId, d)) }
  }
  if (kind === 'degree') {
    const table = valueAt(hkvDegreeDays, `${YEAR}-01-01`)
    const on = (d: string): number => degreeDayPermille([{ from: d, to: d }], table)
    return { s: { ...base, heatingPlants: [{ id: 'p', propertyId: H, name: 'Heizung', energy: 'gas', method: 'manual', changeSplit: 'degreeDays', units: [] }] as unknown as NonNullable<TaxSource['heatingPlants']>,
      costItems: [item('x', { key: 'area', category: 'Heizung und Warmwasser', heatingPlantId: 'p', heatingTarget: 'heating', amountCents })] },
    perDay: false, first: (d) => (here(a, d) ? area(a.unitId) * on(d) : 0), all: (d) => sumOf((t) => area(t.unitId)) * on(d) }
  }
  if (kind === 'area' || kind === 'units') {
    // Eine weitere Wohnung liegt nur einen Teil des Jahres in der Abrechnungseinheit. Außerhalb zählt sie mit ihrer Fläche am ganzen
    // Gebäude, und die übrigen teilen, was von diesem Tag bleibt (#1442).
    const from = day(20, 340)
    const [before, after] = int(2) === 0 ? [true, false] : [false, true]
    const units = [...base.units, { id: 'uW', propertyId: H, name: 'W', areaM2: 90, participates: before, usageChanges: [{ from, usage: after ? 'vermietet' as const : 'ausgenommen' as const }], localRents: [] }]
    const w = (id: string): number => (kind === 'units' ? 1 : area(id))
    const inside = (d: string): boolean => (d < from ? before : after)
    return { s: { ...base, units, costItems: [item('x', { key: kind, amountCents })] }, perDay: true, first: (d) => (here(a, d) ? w(a.unitId) : 0), all: (d) => (inside(d) ? sumOf((t) => w(t.unitId)) + (kind === 'units' ? 1 : 90) : sumOf((t) => w(t.unitId)) / (1 - 90 / (90 + sumOf((t) => area(t.unitId))))) }
  }
  // Alle Wohnungen außer der letzten sind Zimmer einer Wohnung mit gemeinsamem Zähler; er geht nach Fläche oder Personentagen auf sie.
  const rooms = list.slice(0, -1)
  const last = list.at(-1) ?? a
  const [flat, other] = [40 + int(60), 20 + int(60)]
  const split = (t: Tenancy, d: string): number => (kind === 'rooms' ? area(t.unitId) : personsOn(t, d))
  const total = YEAR_DAYS.reduce((x, d) => x + rooms.reduce((y, t) => y + split(t, d), 0), 0)
  const on = (t: Tenancy, d: string): number => (t === last ? other / 365 : (flat * split(t, d)) / total)
  return {
    s: { ...base, units: [...base.units.map((u) => (rooms.some((t) => t.unitId === u.id) ? { ...u, parentUnitId: 'wg' } : u)), { id: 'wg', propertyId: H, name: 'WG', areaM2: rooms.reduce((x, t) => x + area(t.unitId), 0), participates: true, localRents: [] }],
      meters: ['wg', last.unitId].map((id) => ({ id: `m${id}`, propertyId: H, name: id, unitId: id, type: 'kaltwasser' as const, unit: 'm³' })) as TaxSource['meters'],
      readings: [reading('mwg', D0, 0), reading('mwg', D1, flat), reading(`m${last.unitId}`, D0, 0), reading(`m${last.unitId}`, D1, other)],
      costItems: [item('x', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', roomSplit: kind === 'rooms' ? 'area' : 'persons', amountCents })] },
    perDay: false, first: (d) => (here(a, d) ? on(a, d) : 0), all: (d) => sumOf((t) => on(t, d)),
  }
}
for (const kind of DAY_CASES) {
  test(`Invariante „jeder Tag“ (${kind}): Der Anteil ist die Summe der Tage in der Besitzzeit`, () => {
    let checked = 0
    for (const seed of SEEDS) {
      const c = dayCase(kind, seed)
      for (const [o, from, to] of [[{ bought: '2026-07-01' }, '2026-07-01', D1], [{ sold: '2026-06-30' }, '2026-01-01', '2026-06-30'], [{ bought: '2026-03-15' }, '2026-03-15', D1], [{ bought: '2026-02-01', sold: '2026-10-31' }, '2026-02-01', '2026-10-31']] as const) {
        const days = YEAR_DAYS.filter((d) => from <= d && d <= to)
        const expected = c.perDay ? days.reduce((x, d) => x + c.first(d, days) / c.all(d, days), 0) / days.length : days.reduce((x, d) => x + c.first(d, days), 0) / days.reduce((x, d) => x + c.all(d, days), 0)
        const r = report(c.s, o)
        const t = r.cheapRent?.units[0]?.tenancies[0]
        // Bei hoher Umlage in kurzer Zeit gilt die Miete als entgeltlich, dann gibt es keine Kürzung.
        if (t?.verdict !== 'split' || expected === 0) continue
        const share = cutOf(r, 'x') / (1 - t.entgeltCents / t.comparisonCents)
        // Auf ganze Cent gerundete Anteile der Abrechnung, hochgerechnet auf die Besitzzeit
        near(share, 5000000 * expected, 12, `${kind}, Startwert ${seed}, ${from} bis ${to}`)
        checked++
      }
    }
    assert.ok(checked > SEEDS.length, String(checked))
  })
}

// **Unverändertes Mietverhältnis, beliebiger Tag** (#1330): Zwei Wohnungen zu 50 m², A für 200 € bei ortsüblich 650 €, 3.000 € nach
// Fläche, also genau 50 %: 200 + 1.500/12 = 325 € von 650 € im Monat. Jede Kürzung hier wäre allein der Tag des Verkaufs.
const YEAR_ENDS = Array.from({ length: 11 }, (_, i) => new Date(Date.UTC(YEAR, i + 1, 0)).toISOString().slice(0, 10))
test('Quote genau auf der Grenze: Kein Tag des Kaufs oder Verkaufs macht aus 50 % eine Kürzung', () => {
  const s = stock([tenancy('A'), tenancy('B')], [item('w', { amountCents: 300000 }), item('r', { category: 'Nicht umlagefähig' })], 65000)
  const even = { ...s, units: s.units.map((u) => ({ ...u, areaM2: 50 })) }
  const days: Owned[] = [{}, ...YEAR_ENDS.map((sold) => ({ sold })), ...Array.from({ length: 364 }, (_, i) => ({ bought: new Date(Date.UTC(YEAR, 0, 2 + i)).toISOString().slice(0, 10) }))]
  for (const o of days) {
    const r = report(even, o)
    assert.deepEqual([first(r).quotePercent, first(r).verdict, cutOf(r, 'r'), cutOf(r, 'w')], [50, 'forecast', 0, 0], JSON.stringify(o))
  }
  const sold = first(report(even, { sold: '2026-06-30' }))
  assert.deepEqual([sold.chargesCents, sold.entgeltCents, sold.comparisonCents], [75000, 195000, 390000])
})
test('Invariante: Die Quote hängt nicht am Tag des Kaufs oder Verkaufs, auch bei Einzug oder Auszug mitten im Monat', () => {
  for (const seed of SEEDS) {
    const r = makeRng(seed + 1330)
    const int = (n: number): number => Math.floor(r() * n)
    const on = (from: number, to: number): string => new Date(Date.UTC(YEAR, 0, 1 + from + int(to - from))).toISOString().slice(0, 10)
    const base = allKeys(seed)
    // Monatliche Miete, die auch im angebrochenen Monat nicht gerundet wird (durch 28, 30 und 31 teilbar)
    const over = [{ start: on(1, 170) }, { end: on(190, 360) }, { start: on(1, 170), end: on(190, 360) }, {}][seed % 4]
    const s = { ...base, tenancies: base.tenancies.map((t, i) => (i === 0 ? { ...t, ...over, baseRents: [{ from: '2024-01', monthlyCents: 13020 }], prepayments: [] } : t)), units: base.units.map((u, i) => (i === 0 ? { ...u, localRents: [{ ...RENT, monthlyCents: 1302000 }] } : u)) }
    const plain = first(report(s))
    for (const o of [{ sold: YEAR_ENDS[5 + int(6)] }, { bought: on(1, 185) }, { bought: on(1, 90), sold: YEAR_ENDS[5 + int(6)] }] as Owned[]) {
      const t = first(report(s, o))
      near(t.entgeltCents / t.comparisonCents, plain.entgeltCents / plain.comparisonCents, 1.5 / t.comparisonCents, `Startwert ${seed}, ${JSON.stringify({ ...over, ...o })}`)
    }
  }
})

// Eine selbstgenutzte Wohnung ohne Zähler hinter dem Hauptzähler, daneben Leerstand (#1331): A 30 m³ bis Ende Juni, danach 10 m³,
// B leer mit 20 m³, C selbstgenutzt ohne Zähler, der Hauptzähler je 60 m³ im Halbjahr. Wasser 1.200 €.
function besideSelf(c: Partial<TaxSource['units'][number]>): TaxSource {
  const s = stock([tenancy('A', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })], [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000 })], 65000)
  const meter = (id: string, unitId: string | null) => ({ id, propertyId: H, name: id, unitId, type: 'kaltwasser' as const, unit: 'm³' })
  return {
    ...s, units: [...s.units.map((u) => ({ ...u, areaM2: 50 })), { id: 'uB', propertyId: H, name: 'uB', areaM2: 50, participates: true, localRents: [] },
      { id: 'uC', propertyId: H, name: 'uC', areaM2: 50, participates: false, selfUsed: true, selfPersons: 1, localRents: [], ...c }],
    meters: [meter('a', 'uA'), meter('b', 'uB'), meter('main', null)] as TaxSource['meters'],
    readings: [reading('a', D0, 0), reading('a', '2026-06-30', 30), reading('a', D1, 40), reading('b', D0, 0), reading('b', D1, 20), reading('main', D0, 0), reading('main', '2026-06-30', 60), reading('main', D1, 120)],
  }
}
test('Nach Verbrauch: Der Rest des Hauptzählers zählt neben Leerstand nur einmal', () => {
  const left = (o: Owned, c: Partial<TaxSource['units'][number]> = {}): number => cutOf(report(besideSelf(c), o), 'w')
  // Umlagen 400 € im Jahr, davon 6/12: Quote 1.400 / 3.900. Verkauf 30 von 60 m³ = 600 €, Kauf 10 von 60 m³ = 200 €
  assert.equal(left({ sold: '2026-06-30' }), Math.round(60000 * (1 - 1400 / 3900)))
  assert.equal(left({ bought: '2026-07-01' }), Math.round(20000 * (1 - 1400 / 3900)))
  // C zieht am 01.10. ein Mieter ein: Der Rest teilt sich in Eigenanteil und Rest beim Vermieter, der Anteil von A bleibt derselbe.
  const change = { usageChanges: [{ from: '2026-10-01', usage: 'vermietet' as const }] }
  near(left({ sold: '2026-06-30' }, change), 38462, 1, 'Nutzungswechsel, Verkauf')
  near(left({ bought: '2026-07-01' }, change), 12821, 1, 'Nutzungswechsel, Kauf')
})

// Stromzähler mit zwei Tarifen (#1023): A verbraucht bis Ende Juni HT 100 und NT 200 kWh, danach 200 und 100; B steht leer mit HT 300
// und NT 400, danach je 50. Strom 1.200 €.
test('Nach Verbrauch mit zwei Tarifen: Im Kauf- oder Verkaufsjahr zählt die Summe aus HT und NT', () => {
  const s = stock([tenancy('A', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })], [item('w', { key: 'meter', meterType: 'strom', category: 'Allgemeinstrom', amountCents: 120000 })], 65000)
  const meter = (id: string) => ({ id, propertyId: H, name: id, unitId: `u${id.toUpperCase()}`, type: 'strom' as const, unit: 'kWh', twoTariffs: true })
  const stand = (id: string, date: string, high: number, low: number) => ({ ...reading(id, date, high + low), lowValue: low })
  const MID = '2026-06-30'
  const a = [stand('a', D0, 1000, 500), stand('a', MID, 1100, 700), stand('a', D1, 1300, 800)]
  const two: TaxSource = {
    ...s, units: [...s.units.map((u) => ({ ...u, areaM2: 50 })), { id: 'uB', propertyId: H, name: 'uB', areaM2: 50, participates: true, localRents: [] }],
    meters: [meter('a'), meter('b')], readings: [...a, stand('b', D0, 0, 0), stand('b', MID, 300, 400), stand('b', D1, 350, 450)],
  }
  const cut = (stock: TaxSource, o: Owned): { cents: number; paid: number } => {
    const r = report(stock, o)
    return { cents: cutOf(r, 'w'), paid: first(r).entgeltCents / first(r).comparisonCents }
  }
  // Verkauf: 300 von 1.000 kWh = 360 € (nur HT wären 100 von 400), Kauf: 300 von 400 kWh = 900 € (nur HT 200 von 250)
  for (const [o, share] of [[{ sold: MID }, 36000], [{ bought: '2026-07-01' }, 90000]] as [Owned, number][]) {
    const got = cut(two, o)
    near(got.cents, share * (1 - got.paid), 1, JSON.stringify(o))
    // Wie ein Zähler mit einem Tarif, der die Summe zeigt
    const one = { ...two, meters: two.meters.map(({ twoTariffs: _, ...m }) => m), readings: two.readings.map(({ lowValue: _, ...x }) => x) }
    assert.deepEqual(got, cut(one, o))
  }
  // A erst Ende Juni umgestellt: Bis dahin ist nur HT bekannt, 100 von 800 kWh = 150 €; danach wieder die Summe
  const late = { ...two, readings: [reading('a', D0, 1000), { ...stand('a', MID, 1100, 700), replacement: true, oldEndValue: 1100 }, ...two.readings.slice(2)] }
  for (const [o, share] of [[{ sold: MID }, 15000], [{ bought: '2026-07-01' }, 90000]] as [Owned, number][]) {
    const got = cut(late, o)
    near(got.cents, share * (1 - got.paid), 1, `umgestellt, ${JSON.stringify(o)}`)
  }
})

// Der Anteil des verbilligten Mieters A an einer Position in der Besitzzeit, zurückgerechnet aus der Kürzung und der Quote.
const ownedShareOf = (s: TaxSource, o: Owned, id: string): number => {
  const r = report(s, o)
  return cutOf(r, id) / (1 - first(r).entgeltCents / first(r).comparisonCents)
}

// Direktzuordnung (#1380): 365 € auf die Wohnung von A, die bis 30.11. vermietet und im Dezember ausgenommen ist. Kauf am
// 01.07.: 153 von 184 Tagen = 303,51 € laut Abrechnung; der Dezember kostet dieselbe Wohnung 61,49 €, zusammen 365 € (#1442). Eine andere Wohnung, die das ganze Jahr ausgenommen ist, hat damit nichts zu tun.
test('Direktzuordnung im Kaufjahr: Nur die zugeordnete Einheit zählt, eine andere ausgenommene ändert nichts', () => {
  // Im Dezember zahlt A keine Umlagen (0 € direkt gezahlt, #1423).
  const s = stock([tenancy('A', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }], directCharges: [{ from: '2026-12', monthlyCents: 0 }] })], [item('d', { key: 'direct', directUnitId: 'uA', amountCents: 36500 })], 65000)
  const alone: TaxSource = { ...s, units: s.units.map((u) => ({ ...u, usageChanges: [{ from: '2026-12-01', usage: 'ausgenommen' as const }] })) }
  const beside: TaxSource = { ...alone, units: [...alone.units, { id: 'uZ', propertyId: H, name: 'uZ', areaM2: 50, participates: false, localRents: [] }] }
  near(ownedShareOf(alone, { bought: '2026-07-01' }, 'd'), 36500, 2, 'allein')
  near(ownedShareOf(beside, { bought: '2026-07-01' }, 'd'), 36500, 2, 'neben einer ausgenommenen Wohnung')
  assert.equal(cutOf(report(beside, { bought: '2026-07-01' }), 'd'), cutOf(report(alone, { bought: '2026-07-01' }), 'd'))
})

// Rest des Hauptzählers (#1380): Wasser 1.200 €, Hauptzähler 120 m³, nur zum Jahreswechsel abgelesen; die Wohnung von A 80 m³ bis
// 30.06. und 20 m³ danach, daneben eine vermietete Wohnung ohne Zähler, deren Verbrauch der Rest ist und beim Vermieter bleibt.
// Im Jahr trägt A 100 von 120 m³. Kauf am 01.07.: Der Hauptzähler misst in 184 von 365 Tagen 60,49 m³,
// A davon 20, der Rest ist 40,49 m³ und damit mehr als die 20 m³ des ganzen Jahres: 20 / 60,49 = 396,74 €.
test('Rest des Hauptzählers im Kaufjahr: In der Besitzzeit kann er größer sein als im ganzen Jahr', () => {
  const s = stock([tenancy('A', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }] }), tenancy('B')], [item('w', { key: 'meter', meterType: 'kaltwasser', category: 'Wasser/Abwasser', amountCents: 120000 })], 65000)
  const meter = (id: string, unitId: string | null) => ({ id, propertyId: H, name: id, unitId, type: 'kaltwasser' as const, unit: 'm³' })
  const main: TaxSource = {
    ...s, meters: [meter('a', 'uA'), meter('main', null)] as TaxSource['meters'],
    readings: [reading('a', D0, 0), reading('a', '2026-06-30', 80), reading('a', D1, 100), reading('main', D0, 0), reading('main', D1, 120)],
  }
  near(ownedShareOf(main, { bought: '2026-07-01' }, 'w'), (120000 * 20) / ((120 * 184) / 365), 2, 'Kauf')
  // Verkauf zum 30.06.: Der Hauptzähler misst 59,51 m³, die Wohnung 80; der Rest wäre negativ und zählt als 0, A trägt alles.
  near(ownedShareOf(main, { sold: '2026-06-30' }, 'w'), 120000, 2, 'Verkauf')
})

// Geräte mit zwei Abschnitten, von Hand (Regel in steuer.md: nicht neu verteilen, jeder Abschnitt mit seiner eigenen Basis, jeder
// Empfänger mit seiner Menge in der Besitzzeit). Rauchwarnmelder 365 €. A: 1 Gerät. B leer: 3 Geräte, am 31.01. ausgebaut. C leer:
// 1 Gerät, ab 01.07. ausgenommen. Kauf am 01.02.: Jeder der 334 Tage der Besitzzeit wiegt gleich viel. Februar bis Juni (150 Tage) haben
// A und C je ein Gerät, A trägt also die Hälfte. Ab Juli (184 Tage) ist C außerhalb und zählt mit der Fläche, 50 von 160 m² (#1442); den
// Rest trägt A, die einzige mit Gerät. 365 € × (75 + 184 × 110/160) / 334 = 220,20 €.
test('Nach Geräten mit Nutzungswechsel im Kaufjahr: Ein Gerätetag zählt, was er in der Abrechnung kostet', () => {
  const s = stock([tenancy('A', { prepayments: [{ from: '2024-01', monthlyCents: 5000 }] })], [item('g', { key: 'devices', deviceKind: 'smokeAlarm', category: 'Sonstige Betriebskosten', amountCents: 36500, keyAgreedTenancyIds: ['A'] })], 65000)
  const device = (id: string, unitId: string, quantity: number, removedOn: string | null) => ({ id, propertyId: H, unitId, kind: 'smokeAlarm' as const, label: 'RWM', quantity, installedOn: '2020-01-01', removedOn, ownership: 'owned' as const, responsible: 'landlord' as const, tenantReimbursed: false })
  const two: TaxSource = {
    ...s, units: [...s.units, { id: 'uB', propertyId: H, name: 'uB', areaM2: 50, participates: true, localRents: [] },
      { id: 'uC', propertyId: H, name: 'uC', areaM2: 50, participates: true, localRents: [], usageChanges: [{ from: '2026-07-01', usage: 'ausgenommen' as const }] }],
    equipment: [device('a', 'uA', 1, null), device('b', 'uB', 3, '2026-01-31'), device('c', 'uC', 1, null)],
  }
  near(ownedShareOf(two, { bought: '2026-02-01' }, 'g'), (36500 * (75 + (184 * 110) / 160)) / 334, 2, 'Kauf am 01.02.')
})

// Kostentage (#1390): Ein Mietverhältnis in einer Einheit, die in seiner Zeit nicht vermietet ist, hat keinen Kostenanteil
// (`costTenancies` in der Abrechnung) und zählt deshalb auch in der Besitzzeit bei niemandem mit. Drei Wohnungen je 50 m²,
// Gartenpflege 12.000 € nach Fläche, Kauf am 01.07.: C verbilligt mit Abrechnung, A mit Pauschale, die dritte Wohnung
// selbstgenutzt. Der Anteil von C in der Besitzzeit ist ein Drittel, 4.000 €, gleich ob und wie lange in der
// selbstgenutzten Wohnung ein Mietverhältnis eingetragen ist. Mit einem bis 30.06. waren es 4.496,92 €: Es zählte
// unter „Pauschale“ mit, weil es keinen Anteil hat.
test('Kostentage im Kaufjahr: Ein Mietverhältnis in einer selbstgenutzten Wohnung ändert keinen Anteil', () => {
  const flat = tenancy('A', { costModel: 'flatRate', flatRates: [{ from: '2024-01', monthlyCents: 5000 }] })
  const of = (inSelfUsed: Tenancy[]): number => {
    const s = stock([tenancy('C'), flat, ...inSelfUsed], [item('g', { amountCents: 1200000 })], HIGH)
    const own: TaxSource = { ...s, units: s.units.map((u) => ({ ...u, areaM2: 50, ...(u.id === 'uB' ? { participates: false, selfUsed: true, selfPersons: 1 } : {}) })) }
    const withUnit: TaxSource = inSelfUsed.length > 0 ? own : { ...own, units: [...own.units, { id: 'uB', propertyId: H, name: 'uB', areaM2: 50, participates: false, selfUsed: true, selfPersons: 1, localRents: [] }] }
    return ownedShareOf(withUnit, { bought: '2026-07-01' }, 'g')
  }
  near(of([]), 400000, 2, 'ohne Mietverhältnis in der selbstgenutzten Wohnung')
  near(of([tenancy('B', { end: '2026-06-30' })]), 400000, 2, 'mit einem bis 30.06.')
  near(of([tenancy('B')]), 400000, 2, 'mit einem über das ganze Jahr')
})
