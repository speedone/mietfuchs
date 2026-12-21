// Auswertung „Betriebskosten je m²“ (#1101): Zeilen, Texte und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import { PRINT_CATEGORY_PERIODS, categoryLines, costPerAreaChart, costPerAreaPath, overviewLines, printCategoryNote } from './costPerAreaView'
import type { CostPerAreaPeriod, CostPerAreaReport } from '../../shared/costPerArea.ts'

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
  const lines = overviewLines(REPORT)
  expect(plain(lines.map((l) => [l.label, l.state, l.area, l.operating, l.perM2, l.perM2Change, l.heating, l.heatingChange, l.notAllocable, l.total, l.totalChange]))).toEqual([
    ['2022', 'abgeschlossen', '', '500,00 €', '', '', '', '', '', '500,00 €', ''],
    ['2024', 'abgeschlossen', '150 m²', '900,00 €', '6,00 €/m²', '', '900,00 €', '', '', '1.800,00 €', ''],
    ['2025', 'offen', '160 m²', '960,00 €', '6,00 €/m²', '0,0 %', '990,00 €', '+10,0 %', '50,00 €', '2.000,00 €', '+11,1 %'],
  ])
  expect(lines[0]?.notes.join(' ')).toMatch(/Fläche im Abschluss nicht gespeichert/)
  expect(lines[1]?.notes).toEqual(['Der Zeitraum davor hatte keine Kosten.'])
  expect(lines[2]?.notes.join(' ')).toMatch(/getrennten Heizkostenabrechnung/)
})

test('Kostenarten: nur Betriebskosten, in der Reihenfolge des ersten Vorkommens, leere Zelle wo die Kostenart fehlt', () => {
  const lines = categoryLines(REPORT)
  expect(lines.map((l) => l.category)).toEqual(['Grundsteuer', 'Müllabfuhr', 'Gartenpflege'])
  expect(plain(lines[0]?.cells)).toEqual([
    { amount: '500,00 €', perM2: '', change: '' },
    { amount: '600,00 €', perM2: '4,00 €/m²', change: '' },
    { amount: '660,00 €', perM2: '4,13 €/m²', change: '+10,0 %' },
  ])
  expect(lines[1]?.cells[2]).toEqual({ amount: '', perM2: '', change: '' })
})

test('Diagramm: Betriebskosten je m² in Cent, Zeiträume ohne Fläche fehlen; ohne jede Fläche keins', () => {
  expect(costPerAreaChart(REPORT)).toEqual({
    categories: ['2024', '2025'], series: [{ key: 'operatingPerM2', label: 'Betriebskosten je m²', values: [600, 600] }],
    notes: ['Ab 2025 rechnet die Heizung getrennt ab; die Heizkosten stehen dann nicht in diesen Zeiträumen.'],
  })
  const first = REPORT.periods[0]
  expect(costPerAreaChart({ ...REPORT, periods: first ? [first] : [] })).toBeNull()
})

test('Pfad mit Objekt und auf Wunsch als CSV', () => {
  expect(costPerAreaPath('p1')).toBe('/api/cost-per-area?property=p1')
  expect(costPerAreaPath('p1', 'csv')).toBe('/api/cost-per-area?format=csv&property=p1')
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
  const lines = plain(overviewLines(MORE))
  expect(lines[1]?.notAllocable).toBe('')
  expect(lines[1]?.notes.join(' ')).toMatch(/Die Kostenarten ergeben 10,00 € weniger als die Gesamtkosten/)
  expect(lines[1]?.notes.join(' ')).toMatch(/Ohne Wohnfläche: DG/)
  expect([lines[2]?.state, lines[2]?.perM2Change, lines[2]?.totalChange]).toEqual(['läuft noch', '', ''])
  expect(lines[2]?.notes.join(' ')).toMatch(/läuft noch/)
  expect(categoryLines(MORE).map((l) => l.category)).toEqual(['Grundsteuer'])
})

test('Diagramm (Durchsicht 4): Rumpf und laufender Zeitraum in der Beschriftung, Satz dazu', () => {
  const chart = costPerAreaChart(MORE)
  expect(chart?.categories).toEqual(['2024', '2025 (Januar bis Juni) (Rumpf)', '2025/26 (läuft noch)'])
  expect(chart?.notes.join(' ')).toMatch(/Rumpf: kürzer als zwölf Monate/)
})

test('Druck (Durchsicht 6): die Tabelle der Kostenarten zeigt höchstens die letzten Zeiträume, mit Satz', () => {
  const many: CostPerAreaReport = { propertyName: 'X', periods: Array.from({ length: 12 }, (_, i) => period(`${2014 + i}-01`, { categories: [{ category: 'Grundsteuer', group: 'operating', cents: 1000 + i }], operatingCents: 1000 + i, totalCents: 1000 + i })) }
  const lines = categoryLines(many, PRINT_CATEGORY_PERIODS)
  expect(lines[0]?.cells).toHaveLength(PRINT_CATEGORY_PERIODS)
  expect(plain(lines[0]?.cells.at(-1)?.amount)).toBe('10,11 €')
  expect(printCategoryNote(many)).toMatch(new RegExp(`letzten ${PRINT_CATEGORY_PERIODS} Zeiträume`))
  expect(printCategoryNote(MORE)).toBe('')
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
  const lines = overviewLines(report)
  const [, broken, after] = lines
  expect(broken && [broken.area, broken.operating, broken.perM2, broken.total, broken.totalChange]).toEqual(['', '', '', '', ''])
  expect(broken?.notes).toEqual(['Nicht berechnet: Beim Mietverhältnis „Berger“ fehlt der Einzug.'])
  expect(after?.totalChange).toBe('')
  expect(after?.notes.join(' ')).toMatch(/davor ist nicht berechnet/)
  expect(categoryLines(report)[0]?.cells[1]).toEqual({ amount: '', perM2: '', change: '' })
  expect(costPerAreaChart(report)?.categories).toEqual(['2024', '2026'])
})
