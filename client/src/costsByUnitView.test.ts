// „Kosten je Wohnung“ über mehrere Objekte (#1144): weglassen und neu addieren, nie neu rechnen. Die Invarianten laufen über
// zufällige Antworten mit festem Startwert.
import { describe, expect, test } from 'vitest'
import { costsByUnitCsv } from '../../shared/costsByUnitCsv.ts'
import type { CostsByUnit, CostsByUnitItem, CostsByUnitRow, UnitKind } from '../../shared/types.ts'
import { costsPrint, costsView, houseText, narrowCosts, sumsOf, type CostsPart, type CostSums } from './costsByUnitView'
import { EMPTY_REPORT_FILTER, type GroupingId, type ReportFilter } from './reportFilter'
import frozenRaw from './testing/costsByUnitCsv.json?raw'

const CATEGORIES = [['Grundsteuer', false], ['Wasserversorgung', false], ['Nicht umlagefähig', true], ['Entnahme Erhaltungsrücklage', true]] as const
const KINDS: UnitKind[] = ['wohnung', 'gewerbe', 'stellplatz', 'lager']
function random(seed: number) {
  let s = seed
  return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n) }
}
function row(unitId: string | null, name: string, items: CostsByUnitItem[]): CostsByUnitRow {
  return { unitId, name, ...sumsOf([{ items }]), items }
}
function part(id: string, next: (n: number) => number): CostsPart {
  const items = (key: string): CostsByUnitItem[] => Array.from({ length: next(5) }, (_, i) => {
    const [category, maintenance] = CATEGORIES[next(4)] ?? CATEGORIES[0]
    return { costItemId: `${key}-${i}`, category, description: `Position ${i}`, vendor: null, invoiceFile: null, amountCents: next(200000) - 20000, maintenance, works: next(3) === 0 ? [{ id: 'w', doneOn: '2025-03-04', kind: 'repair', contractor: null }] : [] }
  })
  const units = Array.from({ length: 1 + next(5) }, (_, i) => ({ id: `${id}-u${i}`, kind: KINDS[next(4)] ?? 'wohnung', areaM2: next(4) === 0 ? null : 20 + next(100) }))
  const house = items(`${id}-haus`)
  const rows = [...units.map((u, i) => row(u.id, `Whg ${i}`, items(u.id))), ...(house.length > 0 ? [row(null, 'Ganzes Haus', house)] : [])]
  const report: CostsByUnit = { year: 2025, rows, totalCents: rows.reduce((s, r) => s + r.totalCents, 0) }
  return { id, name: `Haus ${id}`, report, units }
}
const add = (a: CostSums, b: CostSums): CostSums => ({ runningCents: a.runningCents + b.runningCents, maintenanceCents: a.maintenanceCents + b.maintenanceCents, fromWorksCents: a.fromWorksCents + b.fromWorksCents, totalCents: a.totalCents + b.totalCents })
const ZERO: CostSums = { runningCents: 0, maintenanceCents: 0, fromWorksCents: 0, totalCents: 0 }
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const reported = (r: CostsByUnit): CostSums => r.rows.reduce<CostSums>((s, x) => add(s, x), ZERO)

const STOCKS = Array.from({ length: 60 }, (_, i) => { const next = random(i + 1); return Array.from({ length: 1 + next(4) }, (_, k) => part(`p${k}`, next)) })
const GROUPINGS: GroupingId[] = ['none', 'property', 'category']

describe('Invarianten über zufällige Bestände', () => {
  test('ohne Filter dieselbe Antwort, und die Summe über alle Objekte ist die der einzelnen', () => {
    for (const parts of STOCKS) {
      const v = costsView(parts, EMPTY_REPORT_FILTER, 'none')
      v.parts.forEach((p, i) => expect(p.report).toBe(parts[i]?.report))
      expect(v.total).toEqual(parts.reduce((s, p) => add(s, reported(p.report)), ZERO))
      expect(v.total.totalCents).toBe(parts.reduce((s, p) => s + p.report.totalCents, 0))
      expect(v.houseCents).toBeNull()
    }
  })
  test('die Summe der Gruppen ist die Gesamtsumme, je Spalte, mit und ohne Filter', () => {
    for (const parts of STOCKS) for (const g of GROUPINGS) for (const f of [EMPTY_REPORT_FILTER, filter({ filters: ['usage:wohnung', 'cost:Grundsteuer', 'cost:Nicht umlagefähig'] })]) {
      const v = costsView(parts, f, g)
      expect(v.blocks.reduce((s, b) => add(s, b.sums), ZERO)).toEqual(v.total)
    }
  })
  test('passt und passt nicht ergeben zusammen das Ganze; bei Einheiten fehlt genau das ganze Haus, und der Satz nennt es', () => {
    for (const parts of STOCKS) {
      const all = costsView(parts, EMPTY_REPORT_FILTER, 'none').total
      const by = (filters: string[]) => costsView(parts, filter({ filters }), 'none')
      expect(add(by(['alloc:yes']).total, by(['alloc:no']).total)).toEqual(all)
      expect(add(by(['cost:Grundsteuer']).total, by(['cost:Wasserversorgung', 'cost:Nicht umlagefähig', 'cost:Entnahme Erhaltungsrücklage']).total)).toEqual(all)
      const flats = by(['usage:wohnung'])
      const rest = by(['usage:gewerbe', 'usage:stellplatz', 'usage:lager'])
      expect(flats.total.totalCents + rest.total.totalCents + (flats.houseCents ?? 0)).toBe(all.totalCents)
      expect(flats.houseCents).toBe(rest.houseCents)
    }
  })
})

test('ein Filter auf die Kostenart lässt Einheiten ohne Treffer weg, einer auf die Einheit behält sie mit 0', () => {
  const parts: CostsPart[] = [{ id: 'a', name: 'A', units: [{ id: 'u1', kind: 'wohnung', areaM2: 50 }, { id: 'u2', kind: 'wohnung', areaM2: 60 }], report: { year: 2025, totalCents: 500, rows: [
    row('u1', 'EG', [{ costItemId: 'c', category: 'Grundsteuer', description: 'x', vendor: null, invoiceFile: null, amountCents: 500, maintenance: false, works: [] }]), row('u2', 'OG', []),
  ] } }]
  expect(costsView(parts, filter({ filters: ['cost:Grundsteuer'] }), 'none').blocks[0]?.rows.map((r) => r.label)).toEqual(['EG'])
  expect(costsView(parts, filter({ filters: ['usage:wohnung'] }), 'none').blocks[0]?.rows.map((r) => r.label)).toEqual(['EG', 'OG'])
  expect(costsView(parts, filter({ filters: ['usage:lager'] }), 'none').empty).toBe(true)
})

test('narrow ohne Bedingung gibt dieselbe Antwort zurück, nicht nur eine gleiche', () => {
  const r: CostsByUnit = { year: 2025, rows: [], totalCents: 0 }
  expect(narrowCosts(r, { unit: null, cost: null })).toBe(r)
})

test('das Objekt steht vor der Einheit, wo nicht nach Objekt gruppiert ist und mehrere gewählt sind', () => {
  const next = random(5)
  const two = [part('p0', next), part('p1', next)]
  expect(costsView(two, EMPTY_REPORT_FILTER, 'none').blocks[0]?.rows[0]?.label).toBe('Haus p0 · Whg 0')
  expect(costsView(two, EMPTY_REPORT_FILTER, 'property').blocks[0]?.rows[0]?.label).toBe('Whg 0')
  expect(costsView(two.slice(0, 1), EMPTY_REPORT_FILTER, 'none').blocks[0]?.rows[0]?.label).toBe('Whg 0')
  // Eins von zweien ließ sich nicht laden: Die Beschriftung bleibt eindeutig
  expect(costsView(two.slice(0, 1), EMPTY_REPORT_FILTER, 'none', true).blocks[0]?.rows[0]?.label).toBe('Haus p0 · Whg 0')
})

describe('Datei', () => {
  const frozen = JSON.parse(frozenRaw) as { report: CostsByUnit; csv: string }
  test('ein Objekt ohne Filter: Byte für Byte die Datei von vor #1144 (Fixture vor dem Umzug nach shared/)', () => {
    const v = costsView([{ id: 'a', name: 'A', report: frozen.report, units: [] }], EMPTY_REPORT_FILTER, 'none')
    expect(costsByUnitCsv(v.parts.map((p) => ({ property: p.name, report: p.report })))).toBe(frozen.csv)
  })
  test('mehrere Objekte: ein Kopf, „Objekt“ als letzte Spalte, Summe je Objekt, keine Gesamtsumme', () => {
    const lines = costsByUnitCsv([{ property: '=A', report: frozen.report }, { property: 'B', report: frozen.report }]).split('\r\n')
    expect(lines).toHaveLength(12)
    expect(lines[0]).toBe('\ufeffEinheit;Betriebskosten (EUR);Erhaltung und Reparatur (EUR);davon aus Arbeiten (EUR);Summe (EUR);Objekt')
    expect(lines[5]).toBe("Summe 2025;1423,56;3437,57;176,50;4861,13;'=A")
    expect(lines[10]).toBe('Summe 2025;1423,56;3437,57;176,50;4861,13;B')
  })
})

test('Blatt: mehrere Objekte mit Summe je Objekt, je Gruppe eine Summenzeile, Sätze darunter', () => {
  const next = random(9)
  const parts = [part('p0', next), part('p1', next)]
  const v = costsView(parts, filter({ filters: ['usage:wohnung'] }), 'property')
  const sheet = costsPrint(v, [{ label: 'Objekte', value: 'Haus p0, Haus p1' }])
  const [first, ...rest] = sheet.sections ?? []
  expect(first?.title).toBe('Summe je Objekt')
  expect(first?.columns?.[0]?.label).toBe('Objekt')
  expect(first?.groups[0]?.foot?.[0]).toBe('Summe über 2 Objekte')
  expect(rest.every((s) => s.groups[0]?.foot?.[0] === `Summe ${s.title}`)).toBe(true)
  expect(first?.notes).toEqual([houseText(v)])
  expect(first?.notes?.[0]).toMatch(/^Nicht enthalten: .*\s€, die jeweils das ganze Haus betreffen\.$/)
  const one = costsPrint(costsView(parts.slice(0, 1), EMPTY_REPORT_FILTER, 'none'), [])
  expect(one.sections?.map((s) => s.title)).toEqual([null])
  expect(one.sections?.[0]?.groups[0]?.foot?.[0]).toBe('Summe 2025')
})

const pos = (id: string, category: string, amountCents: number, maintenance = false): CostsByUnitItem => ({ costItemId: id, category, description: id, vendor: null, invoiceFile: null, amountCents, maintenance, works: [] })
const reportOf = (rows: CostsByUnitRow[]): CostsByUnit => ({ year: 2025, rows, totalCents: rows.reduce((s, r) => s + r.totalCents, 0) })

test('Filter auf Einheiten, alles beim ganzen Haus: leer, aber der Betrag des Hauses wird genannt', () => {
  const v = costsView([{ id: 'a', name: 'A', units: [{ id: 'u1', kind: 'wohnung', areaM2: 50 }], report: reportOf([row('u1', 'EG', []), row(null, 'Ganzes Haus', [pos('c', 'Grundsteuer', 60000)])]) }], filter({ filters: ['usage:wohnung'] }), 'none')
  expect(v.empty).toBe(true)
  expect(houseText(v)?.replace(/\u00a0/g, ' ')).toBe('Nicht enthalten: 600,00 €, die das ganze Haus betreffen.')
})

test('nach Kostenart: zuerst die Summen je Kostenart mit der Gesamtsumme, bei mehreren danach je Objekt', () => {
  const one: CostsPart = { id: 'a', name: 'A', units: [], report: reportOf([row('u1', 'EG', [pos('r', 'Nicht umlagefähig', 5000, true)]), row(null, 'Ganzes Haus', [pos('c', 'Grundsteuer', 60000)])]) }
  const titles = (parts: CostsPart[]) => costsPrint(costsView(parts, EMPTY_REPORT_FILTER, 'category'), []).sections?.map((s) => [s.title, s.groups[0]?.foot?.[0]])
  expect(titles([one])).toEqual([['Summe je Kostenart', 'Summe 2025'], ['Summe je Einheit', 'Summe 2025'], ['Grundsteuer', 'Summe Grundsteuer'], ['Nicht umlagefähig', 'Summe Nicht umlagefähig']])
  expect(titles([one, { ...one, id: 'b', name: 'B' }])?.slice(0, 2)).toEqual([['Summe je Kostenart', 'Summe über 2 Objekte'], ['Summe je Objekt', 'Summe über 2 Objekte']])
  const first = costsPrint(costsView([one], EMPTY_REPORT_FILTER, 'category'), []).sections?.[0]?.groups[0]
  expect(first?.rows.map((r) => r[0])).toEqual(['Grundsteuer', 'Nicht umlagefähig'])
  expect(first?.foot?.at(-1)?.replace(/\u00a0/g, ' ')).toBe('650,00 €')
})

test('Datei nach Kostenart: letzte Spalte „Kostenart“, eine Zeile je Einheit und Kostenart, dieselbe Summe je Objekt', () => {
  const cents = (s: string | undefined) => Math.round(Number(s?.replace(',', '.')) * 100)
  for (const parts of STOCKS) {
    const files = parts.map((p) => ({ property: p.name, report: p.report }))
    const several = parts.length > 1
    const lines = costsByUnitCsv(files, several, true).trimEnd().split('\r\n')
    expect(lines[0]?.endsWith(several ? ';Summe (EUR);Objekt;Kostenart' : ';Summe (EUR);Kostenart')).toBe(true)
    for (const p of parts) {
      const own = lines.slice(1).map((l) => l.split(';')).filter((c) => !several || c[5] === p.name)
      const data = own.filter((c) => !c[0]?.startsWith('Summe '))
      expect(new Set(data.map((c) => `${c[0]};${c.at(-1)}`)).size).toBe(data.length)
      expect(data.every((c) => c.at(-1) !== '')).toBe(true)
      for (const k of [1, 2, 3, 4]) expect(data.reduce((sum, c) => sum + cents(c[k]), 0)).toBe(cents(own.find((c) => c[0] === 'Summe 2025')?.[k]))
    }
  }
})
