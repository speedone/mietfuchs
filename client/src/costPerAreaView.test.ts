// Bericht „Betriebskosten je m²“ (#1101): Zeilen, Texte und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import { PRINT_CATEGORY_PERIODS, categoryTable, costPerAreaChart, costPerAreaPath, costPerAreaPrint, costPerAreaView, narrowCosts, overviewLines, printColumnsNote, sumYears, type AreaPart } from './costPerAreaView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import { costsPerAreaCsv } from '../../shared/costPerAreaCsv.ts'
import type { CostPerAreaPeriod, CostPerAreaReport } from '../../shared/costPerArea.ts'
import frozenRaw from './testing/periodCsv.json?raw'

const period = (key: string, over: Partial<CostPerAreaPeriod>): CostPerAreaPeriod => ({
  key, label: key.slice(0, 4), from: `${key.slice(0, 4)}-01-01`, to: `${key.slice(0, 4)}-12-31`, months: 12, closed: false, running: false, areaM2: 150, areaMissing: null,
  unitsWithoutArea: [], categories: [], operatingCents: 0, heatingCents: 0, notAllocableCents: 0, balanceCents: 0, totalCents: 0, separateHeating: false, ...over,
})

// fmtEuro setzt ein geschütztes Leerzeichen vor das €; verglichen wird mit normalen.
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0/g, ' ')) as T

const REPORT: CostPerAreaReport = {
  propertyName: 'Lindenweg',
  periods: [
    // abgeschlossen vor #1101: ohne Fläche
    period('2022-01', { closed: true, areaM2: null, areaMissing: 'notFrozen', categories: [{ category: 'Grundsteuer', group: 'operating', cents: 50000 }], operatingCents: 50000, totalCents: 50000 }),
    // 2023 ohne Kosten fehlt: 2024 ohne Vergleich
    period('2024-01', {
      closed: true,
      categories: [{ category: 'Grundsteuer', group: 'operating', cents: 60000 }, { category: 'Müllabfuhr', group: 'operating', cents: 30000 }, { category: 'Heizung und Warmwasser', group: 'heating', cents: 90000 }],
      operatingCents: 90000, heatingCents: 90000, totalCents: 180000,
    }),
    period('2025-01', {
      areaM2: 160,
      categories: [{ category: 'Grundsteuer', group: 'operating', cents: 66000 }, { category: 'Gartenpflege', group: 'operating', cents: 30000 }, { category: 'Heizung und Warmwasser', group: 'heating', cents: 99000 }, { category: 'Nicht umlagefähig', group: 'notAllocable', cents: 5000 }],
      operatingCents: 96000, heatingCents: 99000, notAllocableCents: 5000, totalCents: 200000, separateHeating: true,
    }),
  ],
}

test('Übersicht: je Zeitraum Fläche, je m², Veränderung nur zum unmittelbar vorigen, Gründe als Satz', () => {
  const lines = overviewLines(REPORT.periods)
  expect(plain(lines.map((l) => [l.label, l.state, l.area, l.operating, l.perM2, l.perM2Change, l.heating, l.heatingChange, l.notAllocable, l.total, l.totalChange]))).toEqual([
    ['2022', 'abgeschlossen', '-', '500,00 €', '-', '', '-', '', '-', '500,00 €', ''],
    ['2024', 'abgeschlossen', '150 m²', '900,00 €', '6,00 €/m²', '', '900,00 €', '', '-', '1.800,00 €', ''],
    ['2025', 'offen', '160 m²', '960,00 €', '6,00 €/m²', '0,0 %', '990,00 €', '+10,0 %', '50,00 €', '2.000,00 €', '+11,1 %'],
  ])
  expect(lines[0]?.notes.join(' ')).toMatch(/Fläche im Abschluss nicht gespeichert/)
  expect(lines[1]?.notes).toEqual(['Der Zeitraum davor hatte keine Kosten.'])
  expect(lines[2]?.notes.join(' ')).toMatch(/getrennten Heizkostenabrechnung/)
})

test('Kostenarten: nur Betriebskosten, in der Reihenfolge des ersten Vorkommens, ein Strich wo die Kostenart fehlt', () => {
  const lines = categoryTable(REPORT.periods).lines
  expect(lines.map((l) => l.category)).toEqual(['Grundsteuer', 'Müllabfuhr', 'Gartenpflege'])
  expect(plain(lines[0]?.cells)).toEqual([
    { amount: '500,00 €', perM2: '', change: '' },
    { amount: '600,00 €', perM2: '4,00 €/m²', change: '' },
    { amount: '660,00 €', perM2: '4,13 €/m²', change: '+10,0 %' },
  ])
  expect(lines[1]?.cells[2]).toEqual({ amount: '-', perM2: '', change: '' })
})

test('Diagramm: Betriebskosten je m² in Cent, Zeiträume ohne Fläche fehlen; ohne jede Fläche keins', () => {
  expect(costPerAreaChart(REPORT.periods)).toEqual({
    categories: ['2024', '2025'], series: [{ key: 'operatingPerM2', label: 'Betriebskosten je m²', values: [600, 600] }],
    notes: ['Ab 2025 rechnet die Heizung getrennt ab; die Heizkosten stehen dann nicht in diesen Zeiträumen.'],
  })
  const first = REPORT.periods[0]
  expect(costPerAreaChart(first ? [first] : [])).toBeNull()
})

test('Pfad mit Objekt', () => {
  expect(costPerAreaPath('p1')).toBe('/api/cost-per-area?property=p1')
})

// Durchsicht #1101
const MORE: CostPerAreaReport = {
  propertyName: 'Lindenweg',
  periods: [
    period('2024-01', { categories: [{ category: 'Grundsteuer', group: 'operating', cents: 60000 }], operatingCents: 60000, totalCents: 60000 }),
    // (1) Ausgleich zur Abrechnung: eigener Teil, nicht „Nicht umlagefähig“, mit Satz; (5) Einheit ohne Fläche
    period('2025-01', {
      to: '2025-06-30', months: 6, label: '2025 (Januar bis Juni)', unitsWithoutArea: ['DG'],
      categories: [{ category: 'Grundsteuer', group: 'operating', cents: 30000 }, { category: 'Ausgleich zur Abrechnung', group: 'balance', cents: 1000 }],
      operatingCents: 30000, balanceCents: 1000, totalCents: 31000,
    }),
    // (2) laufender Zeitraum
    period('2025-07', { from: '2025-07-01', to: '2026-06-30', label: '2025/26', running: true, categories: [{ category: 'Grundsteuer', group: 'operating', cents: 20000 }], operatingCents: 20000, totalCents: 20000 }),
  ],
}

test('Durchsicht: Ausgleich sichtbar mit Satz, Einheit ohne Fläche, laufender Zeitraum ohne Veränderung', () => {
  const lines = plain(overviewLines(MORE.periods))
  expect(lines[1]?.notAllocable).toBe('-')
  expect(lines[1]?.notes.join(' ')).toMatch(/Die Kostenarten ergeben 10,00 € weniger als die Gesamtkosten/)
  expect(lines[1]?.notes.join(' ')).toMatch(/Ohne Wohnfläche: DG/)
  expect([lines[2]?.state, lines[2]?.perM2Change, lines[2]?.totalChange]).toEqual(['läuft noch', '', ''])
  expect(lines[2]?.notes.join(' ')).toMatch(/läuft noch/)
  expect(categoryTable(MORE.periods).lines.map((l) => l.category)).toEqual(['Grundsteuer'])
})

test('Diagramm (Durchsicht 4): Rumpf und laufender Zeitraum in der Beschriftung, Satz dazu', () => {
  const chart = costPerAreaChart(MORE.periods)
  expect(chart?.categories).toEqual(['2024', '2025 (Januar bis Juni) (Rumpf)', '2025/26 (läuft noch)'])
  expect(chart?.notes.join(' ')).toMatch(/Rumpf: kürzer als zwölf Monate/)
})

test('Druck (Durchsicht 6): die Tabelle der Kostenarten zeigt höchstens die letzten Zeiträume, mit Satz', () => {
  const many: CostPerAreaReport = { propertyName: 'X', periods: Array.from({ length: 12 }, (_, i) => period(`${2014 + i}-01`, { categories: [{ category: 'Grundsteuer', group: 'operating', cents: 1000 + i }], operatingCents: 1000 + i, totalCents: 1000 + i })) }
  const lines = categoryTable(many.periods, PRINT_CATEGORY_PERIODS).lines
  expect(lines[0]?.cells).toHaveLength(PRINT_CATEGORY_PERIODS)
  expect(plain(lines[0]?.cells.at(-1)?.amount)).toBe('10,11 €')
  expect(printColumnsNote(12)).toBe(`Im Druck die letzten ${PRINT_CATEGORY_PERIODS} von 12 Zeiträumen; alle enthält die CSV-Datei.`)
  expect(printColumnsNote(3)).toBe('')
})

test('Integrationsdurchsicht 0.28 (S3): ein Zeitraum ohne Rechnung steht ohne Beträge mit seinem Grund, kein Vergleich über ihn hinweg', () => {
  const report: CostPerAreaReport = {
    propertyName: 'Lindenweg',
    periods: [
      period('2024-01', { categories: [{ category: 'Grundsteuer', group: 'operating', cents: 60000 }], operatingCents: 60000, totalCents: 60000 }),
      period('2025-01', { areaM2: null, problem: 'Beim Mietverhältnis „Berger“ fehlt der Einzug.' }),
      period('2026-01', { categories: [{ category: 'Grundsteuer', group: 'operating', cents: 66000 }], operatingCents: 66000, totalCents: 66000 }),
    ],
  }
  const lines = overviewLines(report.periods)
  const [, broken, after] = lines
  expect(broken && [broken.area, broken.operating, broken.perM2, broken.total, broken.totalChange]).toEqual(['-', '-', '-', '-', ''])
  expect(broken?.notes).toEqual(['Nicht berechnet: Beim Mietverhältnis „Berger“ fehlt der Einzug.'])
  expect(after?.totalChange).toBe('')
  expect(after?.notes.join(' ')).toMatch(/davor ist nicht berechnet/)
  expect(categoryTable(report.periods).lines[0]?.cells[1]).toEqual({ amount: '-', perM2: '', change: '' })
  expect(costPerAreaChart(report.periods)?.categories).toEqual(['2024', '2026'])
})

// ---------- Leiste (#1144) ----------

const filter = (filters: string[]): ReportFilter => ({ ...EMPTY_REPORT_FILTER, filters })
const year = (y: number, operating: number, over: Partial<CostPerAreaPeriod> = {}): CostPerAreaPeriod =>
  period(`${y}-01`, { categories: [{ category: 'Grundsteuer', group: 'operating', cents: operating }], operatingCents: operating, totalCents: operating, ...over })
const areaPart = (id: string, periods: CostPerAreaPeriod[], ownedFrom: string | null = null): AreaPart => ({ id, name: id, ownedFrom, report: { propertyName: id, periods } })
const SMALL = areaPart('Klein', [year(2024, 50_000, { areaM2: 50 }), year(2025, 60_000, { areaM2: 50 })])
const BIG = areaPart('Groß', [year(2024, 100_000, { areaM2: 450 }), year(2025, 140_000, { areaM2: 450 })])
const view = (parts: AreaPart[], filters: string[] = [], range: { from: number; to: number } | null = null, grouped = true) => costPerAreaView(parts, filter(filters), range, grouped)

test('über Objekte: je m² ist Summe der Kosten durch Summe der Flächen, nie das Mittel der Werte je Objekt', () => {
  const [y2024, y2025] = plain(view([SMALL, BIG]).all.lines)
  // Mittel der Quotienten wäre (10,00 + 2,22) / 2 = 6,11
  expect([y2024?.area, y2024?.operating, y2024?.perM2]).toEqual(['500 m²', '1.500,00 €', '3,00 €/m²'])
  expect([y2025?.perM2, y2025?.perM2Change, y2025?.totalChange]).toEqual(['4,00 €/m²', '+33,3 %', '+33,3 %'])
  const table = plain(view([SMALL, BIG]).perProperty)
  expect(table?.rows.map((r) => [r.name, ...r.cells.map((c) => c.join(' | '))])).toEqual([['Klein', '10,00 €/m² | 500,00 €', '12,00 €/m² | 600,00 €'], ['Groß', '2,22 €/m² | 1.000,00 €', '3,11 €/m² | 1.400,00 €']])
  expect(table?.foot.map((c) => c[0])).toEqual(['3,00 €/m²', '4,00 €/m²'])
})

test('über Objekte: fehlt eine Fläche, läuft ein Zeitraum noch, ist er kürzer oder nicht gerechnet, steht ein Strich mit Grund und Objekt', () => {
  const line = (p: CostPerAreaPeriod) => plain(view([SMALL, areaPart('Hof', [year(2024, 10_000), p])]).all.lines).find((l) => l.label === '2025')
  const noArea = line(year(2025, 10_000, { areaM2: null, areaMissing: 'noArea' }))
  expect([noArea?.perM2, noArea?.operating, noArea?.perM2Change, noArea?.totalChange]).toEqual(['-', '700,00 €', '', '+16,7 %'])
  expect(noArea?.notes).toEqual(['Ohne Fläche: Hof.', 'Deshalb kein Betrag je m².'])
  const running = line(year(2025, 10_000, { running: true }))
  expect([running?.perM2, running?.totalChange, running?.state]).toEqual(['-', '', '1 offen, 1 läuft noch'])
  expect(running?.notes).toEqual(['Läuft noch, es fehlen Kosten: Hof.', 'Deshalb kein Betrag je m² und keine Veränderung in Prozent.'])
  const short = line(year(2025, 10_000, { months: 6, to: '2025-06-30' }))
  expect(short?.notes[0]).toBe('Verschieden lange Zeiträume: Klein 12 Monate, Hof 6 Monate.')
  expect([short?.perM2, short?.totalChange]).toEqual(['-', ''])
  // Nicht gerechnet: die Summe steht ohne das Objekt da und nennt es
  const failed = line(period('2025-01', { problem: 'Der Einzug fehlt.' }))
  expect([failed?.operating, failed?.perM2, failed?.totalChange]).toEqual(['600,00 €', '12,00 €/m²', ''])
  expect(failed?.notes).toEqual(['Ohne Hof, dort nicht berechnet: Der Einzug fehlt.', 'Nicht dieselben Objekte wie im Jahr davor, deshalb keine Veränderung in Prozent.'])
  // In keinem gerechnet: nie 0,00
  const none = plain(view([areaPart('A', [period('2025-01', { problem: 'x.' })]), areaPart('B', [period('2025-01', { problem: 'y.' })])]).all.lines)[0]
  expect([none?.operating, none?.total, none?.notes]).toEqual(['-', '-', ['Nicht berechnet: A: x. B: y.']])
})

test('zwei Zeiträume eines Objekts in einem Jahr und ein Jahr ohne ein Objekt sind genannt', () => {
  const twice = areaPart('Hof', [year(2024, 1_000), year(2025, 1_000, { to: '2025-06-30', months: 6, label: '2025 (1)' }), year(2025, 1_000, { key: '2025-07', from: '2025-07-01', months: 6, label: '2025 (2)' })])
  expect(view([SMALL, twice]).all.lines[1]?.notes[0]).toBe('Mehrere Zeiträume in diesem Jahr: Hof (2025 (1)), Hof (2025 (2)).')
  const later = view([SMALL, areaPart('Neu', [year(2025, 1_000)])]).all.lines
  expect(later[0]?.notes).toEqual(['Ohne Abrechnungszeitraum mit Kosten: Neu.'])
  expect(later[1]?.notes).toEqual(['Nicht dieselben Objekte wie im Jahr davor, deshalb keine Veränderung in Prozent.'])
})

test('Filter auf eine Kostenart: Summe der Auswahl, Ausgleich genannt, ein Zeitraum ohne sie hat Striche und bleibt für den Vergleich', () => {
  const v = view([{ id: 'p', name: 'Lindenweg', ownedFrom: null, report: MORE }], ['cost:Grundsteuer'])
  expect(plain(v.gaps)).toEqual(['Nicht enthalten: 10,00 €, die der Filter weglässt.', 'Der Ausgleich zur Abrechnung gehört zu keiner Kostenart und fehlt mit diesem Filter.'])
  const garden = view([{ id: 'p', name: 'Lindenweg', ownedFrom: null, report: REPORT }], ['cost:Gartenpflege'])
  expect(plain(garden.all.lines.map((l) => [l.operating, l.perM2, l.total]))).toEqual([['-', '-', '-'], ['-', '-', '-'], ['300,00 €', '1,88 €/m²', '300,00 €']])
  expect(garden.all.lines[0]?.notes).toEqual(['Keine Kosten zu dieser Auswahl.'])
  // Nur nicht Umlagefähiges: kein Betrag je m²
  const own = view([{ id: 'p', name: 'Lindenweg', ownedFrom: null, report: REPORT }], ['alloc:no'])
  expect(plain(own.all.lines.at(-1))).toMatchObject({ operating: '-', perM2: '-', notAllocable: '50,00 €', total: '50,00 €' })
  expect(view([SMALL, BIG], ['cost:Aufzug'])).toMatchObject({ empty: true })
})

test('gewählte Jahre: Das erste gezeigte behält seine Veränderung; ein Zeitraum gehört zu dem Jahr, in dem er beginnt', () => {
  const v = view([SMALL], [], { from: 2025, to: 2025 })
  expect(v.all.lines.map((l) => [l.label, l.perM2Change])).toEqual([['2025', '+20,0 %']])
  expect(v.span).toBe('2025')
  expect(view([{ id: 'p', name: 'P', ownedFrom: null, report: MORE }], [], { from: 2026, to: 2026 }).empty).toBe(true)
  // Dieselbe Veränderung in der Datei
  expect(costsPerAreaCsv(v.parts.map((p) => ({ property: p.name, report: p.report, shown: v.shows })), false)).toContain('20,0')
})

test('Eigentumsübergang: oben genannt, wenn ein gezeigter Zeitraum davor beginnt, auch auf dem Blatt des Objekts; nichts herausgerechnet', () => {
  const periods = [year(2024, 50_000), year(2025, 60_000)]
  const bought = areaPart('Hof', periods, '2025-07-01')
  const text = 'Vor dem Eigentumsübergang am 01.07.2025 sind es die Kosten des vorigen Eigentümers. Der Übergang fällt in den Zeitraum 2025.'
  expect(view([bought])).toMatchObject({ gaps: [], remarks: [text] })
  expect(plain(view([bought]).all.lines)).toEqual(plain(view([areaPart('Hof', periods)]).all.lines))
  const v = view([bought, BIG])
  const all = 'Vor dem Eigentumsübergang sind es die Kosten des vorigen Eigentümers: Hof (01.07.2025).'
  // Nicht in `gaps`: Die Meldung zur Datei nennt nur, was in ihr fehlt
  expect(v).toMatchObject({ gaps: [], remarks: [all] })
  expect(v.blocks.map((b) => [b.notes, b.hints])).toEqual([[[text], 1], [[], 0]])
  const sheet = costPerAreaPrint(v, 'Alle', []).sections ?? []
  expect([sheet[0]?.notes?.includes(all), sheet.find((s) => s.title?.startsWith('Hof · Kosten'))?.notes?.includes(text)]).toEqual([true, true])
  expect(view([areaPart('Hof', periods, '2024-01-01')]).remarks).toEqual([])
  expect(view([areaPart('Hof', periods, '2025-01-01')], [], { from: 2025, to: 2025 }).remarks).toEqual([])
})

test('Diagramm ab fünf Objekten: ein Jahr ohne Betrag je m² ist genannt', () => {
  const five = ['A', 'B', 'C', 'D', 'E'].map((id) => areaPart(id, [year(2024, 1_000), year(2025, 1_000, id === 'E' ? { areaM2: null, areaMissing: 'noArea' } : {})]))
  const chart = view(five).chart
  expect(chart?.categories).toEqual(['2024'])
  expect(chart?.notes).toEqual(['Nicht im Diagramm: 2025, ohne Betrag je m² (Grund in der Tabelle).'])
})

test('Blatt: jede Tabelle nennt Objekt und Inhalt, je Objekt eine neue Seite; Gründe stehen einmal mit ihren Zeiträumen', () => {
  const sheet = costPerAreaPrint(view([SMALL, BIG]), 'Alle Objekte', [])
  expect(sheet.sections?.map((s) => [s.title, s.headed, s.ownPage])).toEqual([
    ['Alle Objekte · Kosten je Abrechnungsjahr · 2024 bis 2025', true, undefined], ['Betriebskosten je m² je Objekt · 2024 bis 2025', true, undefined],
    ['Klein · Kosten je Zeitraum · 2024 bis 2025', true, true], ['Klein · Betriebskosten je Kostenart', true, undefined],
    ['Groß · Kosten je Zeitraum · 2024 bis 2025', true, true], ['Groß · Betriebskosten je Kostenart', true, undefined],
  ])
  const old = (y: number) => year(y, 1_000, { areaM2: null, areaMissing: 'notFrozen' })
  const notes = costPerAreaPrint(view([areaPart('Alt', [old(2023), old(2024)])]), 'Alt', []).sections?.[0]?.notes ?? []
  expect(notes.filter((n) => n.includes('Fläche im Abschluss nicht gespeichert'))).toEqual([expect.stringMatching(/^2023, 2024: /)])
})

// Die drei Bestände der CSV-Vorlage: Rumpf, Ausgleich, Fehler, fehlende Fläche
const FROZEN = (JSON.parse(frozenRaw) as { cost: { report: CostPerAreaReport }[] }).cost.map(({ report }, i): AreaPart => ({ id: `o${i}`, name: `o${i}`, ownedFrom: null, report }))
const totalCents = (periods: readonly { problem?: string; totalCents: number }[]): number => periods.reduce((a, p) => a + (p.problem === undefined ? p.totalCents : 0), 0)

test('Invariante: Summe der Objekte = Gesamt, die Teile eines Filters ergeben alles, ohne Filter die Antwort selbst', () => {
  const all = FROZEN.flatMap((p) => p.report.periods)
  expect(totalCents(sumYears(FROZEN))).toBe(totalCents(all))
  for (const p of FROZEN) expect(narrowCosts(p.report, null)).toBe(p.report)
  const balance = all.reduce((a, p) => a + (p.problem === undefined ? p.balanceCents : 0), 0)
  const names = [...new Set(all.flatMap((p) => p.categories.filter((c) => c.group !== 'balance').map((c) => c.category)))]
  expect(names.length).toBeGreaterThan(3)
  const parts = names.map((name) => FROZEN.map((p) => ({ ...p, report: narrowCosts(p.report, (c) => c.category === name) })))
  expect(parts.reduce((a, list) => a + totalCents(sumYears(list)), 0) + balance).toBe(totalCents(all))
  for (const p of parts.flat()) for (const x of p.report.periods) if (x.problem === undefined) expect(x.operatingCents + x.heatingCents + x.notAllocableCents).toBe(x.totalCents)
})

// #1174: Heizperiode der Anlage umgestellt, der Zeitraum des Hauses nicht
test('umgestellte Heizperiode: Heizkosten und Gesamtkosten ohne Veränderung, mit Grund; mit Filter ohne Heizung wie bisher', () => {
  const periods = REPORT.periods.map((p) => (p.key === '2025-01' ? { ...p, heatingMismatch: { kind: 'length' as const, before: 'Januar bis Dezember 2024', now: 'Januar bis April 2025' } } : p))
  const last = overviewLines(periods).at(-1)
  expect(last).toMatchObject({ perM2Change: '0,0 %', heatingChange: '', totalChange: '' })
  expect(last?.notes.join(' ')).toContain('weil die Heizperioden verschieden lang sind')
  const narrowed = overviewLines(narrowCosts({ ...REPORT, periods }, (c) => c.group === 'operating').periods, true).at(-1)
  expect(narrowed?.totalChange).toBe('+6,7 %')
  expect(narrowed?.notes.join(' ')).not.toContain('Heizperioden')
  const years = overviewLines(sumYears([{ id: 'a', name: 'Lindenweg', report: { ...REPORT, periods } } as AreaPart])).at(-1)
  expect(years).toMatchObject({ heatingChange: '', totalChange: '' })
  expect(years?.notes.at(-1)).toContain('weil die Heizperioden nicht zusammenpassen: Lindenweg.')
  // K4: Ohne Jahr davor gibt es nichts zu begründen, und „Deshalb kein Betrag je m²“ folgt unmittelbar auf seinen Grund
  const alone = overviewLines(sumYears([{ id: 'a', name: 'Lindenweg', report: { ...REPORT, periods: periods.slice(-1) } } as AreaPart])).at(-1)
  expect(alone?.notes.join(' ')).not.toContain('Heizperioden')
  const running = overviewLines(sumYears([{ id: 'a', name: 'Lindenweg', report: { ...REPORT, periods: periods.map((p) => ({ ...p, running: p.key === '2025-01' })) } } as AreaPart])).at(-1)
  expect(running?.notes.join(' ')).not.toContain('Heizperioden')
})
