// „Objektvergleich“ (#1146): Jede Zelle ist die Zahl des Berichts hinter ihrer Spalte. Verglichen wird deshalb mit dessen Tabelle und
// nicht mit einer eigenen Rechnung. Ohne Wert ein Strich mit Grund.
import { expect, test } from 'vitest'
import type { CostPerAreaPeriod, CostPerAreaReport } from '../../shared/costPerArea.ts'
import type { MaintenanceHistory } from '../../shared/maintenanceHistory.ts'
import type { RentHistoryReport } from '../../shared/rentHistory.ts'
import type { SurplusProperty } from '../../shared/surplusYears.ts'
import type { VacancyReport, VacancyUnit } from '../../shared/vacancy.ts'
import { COMPARISON_COLUMNS, COMPARISON_NOTE, comparisonCsv, comparisonPrint, comparisonView, type ComparisonProperty, type ComparisonSources, type Source } from './comparisonView'
import { propertyTable, sumYears as sumCosts } from './costPerAreaView'
import { sumYears as sumMaintenance } from './maintenanceHistoryView'
import { averageTable } from './rentHistoryView'
import { REPORT_SOURCES } from './reportSources'

const TODAY = '2026-12-22'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const period = (key: string, over: Partial<CostPerAreaPeriod> = {}): CostPerAreaPeriod => ({
  key, label: key.slice(0, 4), from: `${key.slice(0, 4)}-01-01`, to: `${key.slice(0, 4)}-12-31`, months: 12, closed: true, running: false, areaM2: 100, areaMissing: null, unitsWithoutArea: [],
  categories: [{ category: 'Grundsteuer', group: 'operating', cents: 240000 }], operatingCents: 240000, heatingCents: 0, notAllocableCents: 0, balanceCents: 0, totalCents: 240000, separateHeating: false, ...over,
})
const costs = (...periods: CostPerAreaPeriod[]): CostPerAreaReport => ({ propertyName: '', periods })
const rentCell = (cents: number, areaM2: number) => ({ tenancyId: 't', tenantName: 'M', rentCents: cents, perM2Cents: Math.round(cents / areaM2), inclusive: false, withParking: false, garageLike: false, inSpread: true })
const rents = (cents: number, areaM2: number, room = false): RentHistoryReport => ({
  propertyId: '', propertyName: '', today: TODAY, archivedOn: null, notResidential: 0, spreads: [], columns: [{ day: '2025-01-01', today: false }, { day: TODAY, today: true }],
  units: [{ unitId: 'u', unitName: 'EG', room, areaM2, lastChange: null, cells: [rentCell(cents, areaM2), rentCell(cents * 2, areaM2)] }],
})
const unit = (id: string, over: Partial<VacancyUnit> = {}): VacancyUnit => ({ unitId: id, name: id, room: false, parentId: null, rentedDays: 365, selfDays: 0, vacantDays: 0, vacantMonthsTenths: 0, spans: [], lostRentCents: 0, bases: [], withoutBasisDays: 0, coveredByFlatDays: 0, ...over })
const vacancy = (units: VacancyUnit[], over: Partial<VacancyReport> = {}): VacancyReport => ({
  propertyId: '', propertyName: '', year: 2025, window: { from: '2025-01-01', to: '2025-12-31' }, daysInYear: 365, units, arrears: [], arrearsAsOf: '2025-12-31', arrearsError: null, totals: { lostRentCents: 0, arrearsCents: 0 }, ...over,
})
const history = (year: number, totalCents: number | null, areaM2 = 100): MaintenanceHistory => ({
  propertyId: '', propertyName: '', toYear: 2026, cappedFrom: null, areaM2, rows: [{ unitId: null, name: 'Ganzes Haus', areaM2 }],
  years: [totalCents === null ? { year, ok: false, error: 'Zahlungsdatum fehlt', unpriced: [] } : { year, ok: true, cells: [totalCents], totalCents, fromWorksCents: 0, groups: [], unpriced: [], tax: { amountCents: totalCents, privateCents: 0, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: totalCents } }],
  average: null,
} as unknown as MaintenanceHistory)
const surplus = (id: string, cents: number): SurplusProperty => ({ propertyId: id, name: id, cells: [{ year: 2025, ok: true, sums: { incomeCents: cents, deductibleCents: 0, surplusCents: cents } }] })

const prop = (id: string, over: Partial<ComparisonProperty> = {}): ComparisonProperty => ({ id, name: `Haus ${id}`, archivedOn: null, ownedFrom: null, ...over })
const PROPS = [prop('a'), prop('b')]
const src = <T,>(data: Record<string, T>, over: Partial<Source<T>> = {}): Source<T> => ({ ready: true, data: new Map(Object.entries(data)), failed: new Set(), ...over })
const FULL: ComparisonSources = {
  rent: src({ a: rents(80000, 100), b: rents(30000, 30) }),
  costs: src({ a: costs(period('2025-01')), b: costs(period('2025-01', { areaM2: 30, operatingCents: 60000, totalCents: 60000, categories: [{ category: 'Grundsteuer', group: 'operating', cents: 60000 }] })) }),
  vacancy: src({ a: vacancy([unit('w', { vacantDays: 90, lostRentCents: 360000 }), unit('z', { room: true, parentId: 'w', vacantDays: 90, coveredByFlatDays: 90 }), unit('x')]), b: vacancy([unit('y')]) }),
  maintenance: src({ a: history(2025, 120000), b: history(2025, 9000, 30) }),
  surplus: src({ a: surplus('a', 500000), b: surplus('b', -20000) }),
}
const view = (sources: Partial<ComparisonSources> = {}, year = 2025, props = PROPS) => plain(comparisonView(props, { ...FULL, ...sources }, year, TODAY))
const column = (v: ReturnType<typeof view>, i: number) => [...v.table.rows.map((r) => r.cells[i]), v.table.foot?.[i]]

test('jede Zelle und die Summe sind die des Berichts dahinter', () => {
  const v = view()
  const list = PROPS.map((p) => ({ id: p.id, name: p.name }))
  const rentParts = list.map((p) => ({ ...p, report: FULL.rent.data.get(p.id) as RentHistoryReport }))
  const avg = plain(averageTable(rentParts))
  const at = avg.columns.findIndex((c) => c.key === '2025')
  expect(column(v, 1)).toEqual([...avg.lines, ...avg.foot].map((l) => l.cells[at]))
  const areaParts = list.map((p) => ({ ...p, report: FULL.costs.data.get(p.id) as CostPerAreaReport, ownedFrom: null }))
  const table = plain(propertyTable(areaParts, sumCosts(areaParts), false))
  expect(column(v, 2)).toEqual([...table.rows.map((r) => r.cells[0]), table.foot[0]])
  const sum = sumMaintenance(list.map((p) => ({ ...p, history: FULL.maintenance.data.get(p.id) as MaintenanceHistory }))).find((y) => y.year === 2025)
  expect(column(v, 4)).toEqual([['1.200,00 €', '12,00 €/m²'], ['90,00 €', '3,00 €/m²'], ['1.290,00 €', plain(`${((sum?.perM2Cents ?? 0) / 100).toFixed(2).replace('.', ',')} €/m²`)]])
  expect(column(v, 5)).toEqual([['5.000,00 €'], ['-200,00 €'], ['4.800,00 €']])
})

test('Leerstand: ein Zimmer zählt nicht noch einmal, solange die ganze Wohnung frei war', () => {
  expect(column(view(), 3)).toEqual([['2 von 3 Einheiten', 'zusammen 90 Tage', 'entgangene Kaltmiete (Schätzung) 3.600,00 €'], ['kein Leerstand'], ['2 von 4 Einheiten', 'zusammen 90 Tage', 'entgangene Kaltmiete (Schätzung) 3.600,00 €']])
})

test('jede Spalte nennt, wie sie zählt; im laufenden Jahr gilt die Miete von heute', () => {
  expect(view().table.columns.map((c) => c.label)).toEqual(['Objekt', 'Kaltmiete je m² und Monat, 01.01.2025', 'Betriebskosten je m², ohne Heizkosten, Abrechnungsjahr 2025', 'Leerstand, Kalenderjahr 2025', 'Instandhaltung, Kalenderjahr 2025', 'Überschuss, Kalenderjahr 2025'])
  const now = view({}, 2026)
  expect(now.table.columns[1]?.label).toBe('Kaltmiete je m² und Monat, heute')
  expect(now.table.columns[3]?.label).toBe('Leerstand, Kalenderjahr 2026 bis heute')
  expect(now.table.rows[0]?.cells[1]?.[0]).toBe('16,00 €/m²')
})

test('ohne Wert ein Strich mit Grund, und die Summe sagt, wer fehlt', () => {
  const v = view({
    rent: src({ a: rents(80000, 100), b: { ...rents(1, 1), units: [] } }), costs: src({ a: costs(period('2025-01')), b: costs(period('2024-01')) }), vacancy: src({ a: vacancy([unit('w')]), b: vacancy([], { window: null }) }),
    maintenance: src({ a: history(2025, 100), b: history(2025, null) }), surplus: src({ a: surplus('a', 100) }),
  })
  expect(v.table.rows[1]?.cells.slice(1)).toEqual([
    ['-', 'keine vermietete Wohnung mit Miete und Fläche an diesem Tag'], ['-', 'kein Abrechnungszeitraum mit Kosten'], ['-', 'Im Jahr 2025 zählt kein Tag (vor dem Eigentumsübergang oder nach dem Archivieren).'],
    ['-', 'nicht berechnet: Zahlungsdatum fehlt'], ['-', 'keine Angaben'],
  ])
  for (const f of v.table.foot?.slice(1) ?? []) expect(f.at(-1)).toBe('ohne 1 Objekt')
  expect(JSON.stringify(v.table.rows[1])).not.toContain('0,00 €')
})

test('abweichender, laufender und doppelter Zeitraum sind benannt', () => {
  const cell = (...p: CostPerAreaPeriod[]) => view({ costs: src({ a: costs(...p), b: costs(period('2025-01')) }) }).table.rows[0]?.cells[2]
  expect(cell(period('2025-05', { label: '01.05.2025 bis 30.04.2026', from: '2025-05-01', running: true }))).toEqual(['24,00 €/m²', '2.400,00 €', expect.stringContaining('läuft'), 'Zeitraum 01.05.2025 bis 30.04.2026'])
  expect(cell(period('2025-01', { label: 'A', months: 5 }), period('2025-06', { label: 'B', from: '2025-06-01', months: 7 }))?.filter((l) => l.endsWith(':'))).toEqual(['A:', 'B:'])
  expect(cell(period('2025-01', { problem: 'Einzug fehlt.' }))).toEqual(['-', 'nicht berechnet'])
})

test('was noch lädt, sagt es; was scheiterte, ist ein Strich und kein „keine Angaben“', () => {
  const v = view({ costs: { ready: false, data: new Map(), failed: new Set() }, vacancy: src({ a: vacancy([unit('w')]) }, { failed: new Set(['b']) }) })
  expect(v.pending).toEqual(['Betriebskosten je m², ohne Heizkosten'])
  expect(column(v, 2)).toEqual([['wird geladen'], ['wird geladen'], ['wird geladen']])
  expect(v.table.rows[1]?.cells[3]).toEqual(['-', 'nicht geladen'])
  expect(view().pending).toEqual([])
})

test('Datei mit eigenen Spalten je Zahl, leer statt 0, Grund im Hinweis; das Blatt hat die Zellen der Ansicht', () => {
  const v = comparisonView(PROPS, { ...FULL, maintenance: src({ a: history(2025, 120000), b: history(2025, null) }) }, 2025, TODAY)
  const lines = plain(comparisonCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Objekt;Jahr;Kaltmiete am;Kaltmiete je m² und Monat (EUR);Betriebskosten je m² (EUR);Betriebskosten (EUR);Einheiten mit Leerstand;Freie Tage;Entgangene Kaltmiete (Schätzung) (EUR);Instandhaltung (EUR);Instandhaltung je m² (EUR);Überschuss (EUR);Hinweis')
  expect(lines[1]).toMatch(/^Haus a;2025;[^;]+;8,00;24,00;2400,00;2;90;3600,00;1200,00;12,00;5000,00;$/)
  expect(lines[2]).toMatch(/;10,00;20,00;600,00;0;0;0,00;;;-200,00;Instandhaltung: nicht berechnet: Zahlungsdatum fehlt$/)
  expect(comparisonPrint(v, []).sections?.[0]?.groups[0]?.rows).toEqual(v.table.rows.map((r) => r.cells.map((c) => c.join('\n'))))
})

test('jede Spalte führt zu einem Bericht, den es gibt und der ein Jahr annimmt', () => {
  for (const c of COMPARISON_COLUMNS) expect(REPORT_SOURCES[c.view].time, c.view).not.toBe('none')
})

test('eine fehlende Wohnfläche ist an der Zahl, an der Summe und im Hinweis genannt', () => {
  const v = view({ costs: src({ a: costs(period('2025-01', { unitsWithoutArea: ['EG'] })), b: costs(period('2025-01')) }) })
  expect(v.table.rows[0]?.cells[2]).toEqual(['24,00 €/m²', '2.400,00 €', 'ohne Fläche: EG'])
  expect(v.table.foot?.[2]).toContain('bei 1 Einheit fehlt die Fläche')
  expect(v.notes.join(' ')).toContain('Ohne Wohnfläche: Haus a · EG. Sie fehlt in der Fläche der Verteilbasis, der Betrag je m² ist deshalb zu hoch.')
  expect(plain(comparisonCsv(comparisonView(PROPS, { ...FULL, costs: src({ a: costs(period('2025-01', { unitsWithoutArea: ['EG'] })) }) }, 2025, TODAY)))).toContain('ohne Fläche: EG')
  expect(view().notes).toEqual([])
})

test('viele freie Tage mit Tausenderpunkt', () => {
  expect(view({ vacancy: src({ a: vacancy([unit('w', { vacantDays: 1825 })]) }) }).table.rows[0]?.cells[3]).toContain('zusammen 1.825 Tage')
})

test('ein Strich in der Summe nennt seinen Grund, auch neben einem Betrag', () => {
  const foot = (a: CostPerAreaReport, b: CostPerAreaReport) => view({ costs: src({ a, b }) }).table.foot?.[2]
  expect(foot(costs(period('2025-01')), costs(period('2025-01', { months: 6 })))).toEqual(['-', '4.800,00 €', 'Zeiträume verschieden lang'])
  expect(foot(costs(period('2025-01', { running: true })), costs(period('2024-01')))).toEqual(['-', '2.400,00 €', 'ein Zeitraum läuft noch', 'ohne 1 Objekt'])
  expect(foot(costs(period('2024-01')), costs(period('2024-01')))).toEqual(['-', 'für kein Objekt eine Zahl'])
  const none = view({ maintenance: src({ a: history(2025, null), b: history(2025, null) }), surplus: src({}) })
  expect(none.table.foot?.[4]).toEqual(['-', 'für kein Objekt eine Zahl'])
  expect(none.table.foot?.[5]).toEqual(['-', 'für kein Objekt eine Zahl'])
})

test('Mieten und Kosten des vorigen Eigentümers zählen mit und sind genannt', () => {
  const v = view({}, 2025, [prop('a'), prop('b', { ownedFrom: '2026-04-01' })])
  expect(v.notes).toEqual(['Vor dem Eigentumsübergang sind es die Mieten des vorigen Eigentümers: Haus b (01.04.2026).', 'Vor dem Eigentumsübergang sind es die Kosten des vorigen Eigentümers: Haus b (01.04.2026).'])
  expect(view({}, 2025, [prop('a'), prop('b', { ownedFrom: '2025-01-01' })]).notes).toEqual([])
})

test('Betriebskosten ohne Heizkosten steht dabei, der Hinweis nennt die Heizung nicht als Grund; auf dem Blatt steht er vor der Tabelle', () => {
  expect(view().table.columns[2]?.label).toBe('Betriebskosten je m², ohne Heizkosten, Abrechnungsjahr 2025')
  expect(COMPARISON_NOTE).not.toContain('Heizung')
  expect(COMPARISON_NOTE).toContain('ohne Heizkosten')
  const sheet = comparisonPrint(comparisonView(PROPS, FULL, 2025, TODAY), [])
  expect(sheet.intro).toEqual([COMPARISON_NOTE])
  expect(sheet.notes).toEqual([])
})

test('ohne eine Zahl in der Steuer: nichts erfasst, nicht „keine Einnahmen“', () => {
  expect(view({ surplus: src({ a: { propertyId: 'a', name: 'a', cells: [] }, b: surplus('b', 100) }) }).table.rows[0]?.cells[5]).toEqual(['-', 'keine Einnahmen oder Werbungskosten erfasst'])
})
