// „Verbrauch je Wohnung“ (#1147): Tabellen, Summen, Striche mit Grund, Blatt und Datei. Die Werte kommen aus der echten Rechnung des
// Servers, damit hier keine erfundene Antwort geprüft wird.
import { beforeAll, expect, test, vi } from 'vitest'
import { CONSUMPTION_CSV_HEADER, consumptionCsv, consumptionPrint, consumptionView, HCA_NOTE, type ConsumptionPart, type ConsumptionUnit, type ConsumptionView } from './consumptionView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import type { UnitConsumptionReport } from './types'

type Raw = Record<string, unknown>
type Compute = (snapshot: unknown, options: { asOf: string }) => UnitConsumptionReport
let compute: Compute
let snapshotOf: (source: Raw, year: number) => unknown
beforeAll(async () => {
  compute = (await vi.importActual<{ unitConsumption: Compute }>('../../server/src/unitConsumption.ts')).unitConsumption
  snapshotOf = (await vi.importActual<{ snapshotOf: typeof snapshotOf }>('../../server/src/snapshot.ts')).snapshotOf
})

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const flat = (id: string, name: string, over: Partial<ConsumptionUnit> = {}): ConsumptionUnit => ({ id, name, parentUnitId: null, kind: 'wohnung', areaM2: 50, ...over })
const UNITS = [flat('a', 'EG'), flat('b', 'OG', { areaM2: 80 })]
const tenancy = (id: string, unitId: string, over: Raw = {}): Raw => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...over })
const meter = (id: string, unitId: string | null, over: Raw = {}): Raw => ({ id, unitId, type: 'kaltwasser', name: `Zähler ${id}`, unit: 'm³', ...over })
const read = (meterId: string, ...values: [string, number, Raw?][]): Raw[] => values.map(([date, value, over]) => ({ meterId, date, value, ...over }))
const full = (id: string, before: number, now: number): Raw[] => read(id, ['2023-12-31', 0], ['2024-12-31', before], ['2025-12-31', before + now])
function part(meters: Raw[], readings: Raw[], over: { units?: ConsumptionUnit[]; tenancies?: Raw[]; id?: string; name?: string } = {}): ConsumptionPart {
  const units = over.units ?? UNITS
  const source = { units: units.map((u) => ({ id: u.id, name: u.name, areaM2: u.areaM2 ?? 0, participates: true })), tenancies: over.tenancies ?? units.map((u) => tenancy(`Mieter ${u.name}`, u.id)), costItems: [], meters, readings, payments: [], closedSettlements: [] }
  return { id: over.id ?? 'p1', name: over.name ?? 'Lindenweg', units, archivedOn: null, report: compute(snapshotOf(source, 2025), { asOf: '2026-03-01' }) }
}
const view = (parts: ConsumptionPart[], filter: Partial<ReportFilter> = {}, grouping: 'none' | 'property' = 'none'): ConsumptionView =>
  plain(consumptionView(parts, { ...EMPTY_REPORT_FILTER, ...filter }, grouping, new Set(parts.map((p) => p.id)).size > 1, '2026-03-01'))
const table = (v: ConsumptionView, title: string, block = 0) => v.blocks[block]?.tables.find((t) => t.title === title) ?? expect.fail(`Tabelle ${title} fehlt`)
const cells = (v: ConsumptionView, title: string, block = 0) => table(v, title, block).table.rows.map((r) => r.cells)

test('zwei ganze Jahre: Werte, Veränderung und Summe je Zählerart, ohne Spalte „Hinweise“', () => {
  const v = view([part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 100, 80), ...full('zb', 40, 50)])])
  const t = table(v, 'Kaltwasser')
  expect(t.table.columns.map((c) => c.label)).toEqual(['Wohnung', '2024', '2025', 'Veränderung'])
  expect(cells(v, 'Kaltwasser')).toEqual([[['EG'], ['100 m³'], ['80 m³'], ['-20 %', '-20 m³']], [['OG'], ['40 m³'], ['50 m³'], ['+25 %', '+10 m³']]])
  expect(t.table.foot).toEqual([['Zusammen'], ['140 m³'], ['130 m³'], ['-7 %', '-10 m³']])
  expect(t.notes).toEqual([])
})

test('ohne ganzen Vergleich ein Strich mit Grund, keine Summe und nichts hochgerechnet', () => {
  const v = view([part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 100, 80), ...read('zb', ['2025-06-30', 0], ['2025-12-31', 30])])])
  const og = cells(v, 'Kaltwasser')[1]
  expect(og?.slice(0, 4)).toEqual([['OG'], ['-'], ['30 m³', 'unvollständig'], ['-']])
  expect(og?.[4]).toEqual(['2025: ohne Ablesung vom 01.01.2025 bis 30.06.2025.', '2024: für diesen Zeitraum nicht abgelesen.'])
  expect(table(v, 'Kaltwasser').table.foot).toBeNull()
  expect(table(v, 'Kaltwasser').notes).toEqual(['Keine Summe für 2025, weil nicht der ganze Zeitraum gemessen ist: OG.'])
})

test('nur ein Stand, nie abgelesen, lange nicht abgelesen, Rücklauf: jeder Grund im Wortlaut', () => {
  const hints = (readings: Raw[]) => view([part([meter('za', 'a')], readings)]).lines[0]?.hints
  expect(hints(read('za', ['2024-12-31', 5]))?.[0]).toBe('2025: nur ein Stand (31.12.2024), kein Verbrauch.')
  expect(hints([])?.[0]).toBe('2025: noch nie abgelesen.')
  expect(hints(read('za', ['2022-12-31', 0], ['2023-12-31', 5]))?.[0]).toBe('2025: seit 31.12.2023 nicht abgelesen.')
  expect(hints(read('za', ['2023-12-31', 0], ['2024-12-31', 90], ['2025-12-31', 60]))).toEqual(['2025: Stand niedriger als der davor.'])
})

test('Mieterwechsel: der Teil jedes Mieters bei der Wohnung, ohne Zwischenablesung mit Hinweis', () => {
  const tenancies = [tenancy('Erika', 'a', { end: '2025-06-30' }), tenancy('Olaf', 'a', { start: '2025-08-01' })]
  const own = { units: [flat('a', 'EG')], tenancies }
  const v = view([part([meter('za', 'a')], read('za', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 160], ['2025-07-31', 165], ['2025-12-31', 180]), own)])
  expect(cells(v, 'Kaltwasser')[0]?.[0]).toEqual(['EG', 'Erika, 01.01.2025 bis 30.06.2025: 60 m³', 'Olaf, 01.08.2025 bis 31.12.2025: 15 m³', 'Ohne Mietverhältnis: 5 m³'])
  expect(v.lines[0]?.hints).toEqual([])
  expect(view([part([meter('za', 'a')], full('za', 100, 80), own)]).lines[0]?.hints).toEqual(['Beim Mieterwechsel fehlt eine Zwischenablesung, der Verbrauch ist dort nach Tagen geteilt.'])
})

test('Wärme je m², Wasser nicht; ohne Wohnfläche ein Strich', () => {
  const heat = { type: 'waerme', unit: 'kWh' }
  const v = view([part([meter('wa', 'a', heat), meter('wb', 'b', heat), meter('za', 'a')], [...full('wa', 5000, 6000), ...full('wb', 5000, 6000), ...full('za', 1, 1)], { units: [flat('a', 'EG'), flat('b', 'OG', { areaM2: null })] })])
  expect(cells(v, 'Wärme').map((r) => r[4])).toEqual([['120 kWh/m²'], ['-']])
  expect(table(v, 'Kaltwasser').table.columns.map((c) => c.label)).not.toContain('Je m²')
  expect(table(v, 'Kaltwasser').notes).toEqual(['Ohne Zähler dieser Art: OG.'])
})

test('Heizkostenverteiler nie addiert, mit Satz; Hauszähler in eigener Tabelle und in keiner Summe', () => {
  const hkv = { type: 'hkv', unit: 'Einheiten', hcaScale: 'product' }
  const v = view([part([meter('ha', 'a', hkv), meter('hb', 'b', hkv), meter('haus', null), meter('za', 'a'), meter('zb', 'b')], ['ha', 'hb', 'haus', 'za', 'zb'].flatMap((id) => full(id, 10, 20)))])
  expect(table(v, 'Heizkostenverteiler').table.foot).toBeNull()
  expect(v.notes).toContain(HCA_NOTE)
  expect(cells(v, 'Zähler des Hauses')).toEqual([[['Zähler haus', 'Haus (Hauptzähler)'], ['Kaltwasser'], ['10 m³'], ['20 m³'], ['+100 %', '+10 m³']]])
  expect(table(v, 'Kaltwasser').table.foot?.[2]).toEqual(['40 m³'])
})

test('Filter nach Zählerart und Wohnfläche; mit Fläche ohne Hauszähler', () => {
  const p = part([meter('za', 'a'), meter('zb', 'b'), meter('haus', null), meter('wa', 'a', { type: 'warmwasser' })], ['za', 'zb', 'haus', 'wa'].flatMap((id) => full(id, 10, 20)))
  expect(view([p], { filters: ['meter:warmwasser'] }).lines.map((l) => l.row.type)).toEqual(['warmwasser'])
  const large = view([p], { ranges: { area: { from: '70', to: '' } } })
  expect(large.lines.map((l) => l.place)).toEqual(['OG'])
  expect(large.notes[0]).toMatch(/ohne die Zähler des Hauses/)
})

test('mehrere Objekte: je Objekt ein Abschnitt mit Summe, ohne Gruppen eine Tabelle mit Objekt und ohne Summe', () => {
  const parts = [part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 10, 20), ...full('zb', 10, 20)]), part([meter('zc', 'c')], full('zc', 5, 5), { id: 'p2', name: 'Hafen', units: [flat('c', 'DG')] }), part([], [], { id: 'p3', name: 'Leerhaus' })]
  const grouped = view(parts, {}, 'property')
  expect(grouped.blocks.map((b) => b.name)).toEqual(['Lindenweg', 'Hafen'])
  expect(table(grouped, 'Kaltwasser').table.foot?.[2]).toEqual(['40 m³'])
  expect(grouped.notes).toContain('Ohne abgelesenen Zähler und deshalb nicht gezeigt: Leerhaus.')
  const flatView = view(parts)
  expect(cells(flatView, 'Kaltwasser').map((r) => r[0])).toEqual([['Lindenweg'], ['Lindenweg'], ['Hafen']])
  expect(table(flatView, 'Kaltwasser').table.foot).toBeNull()
})

test('verschieden lange Zeiträume: keine Veränderung, mit Satz', () => {
  const p = part([meter('za', 'a')], full('za', 10, 20))
  const short = { ...p, report: { ...p.report, previous: { key: '2024-09' as typeof p.report.previous.key, from: '2024-09-01', to: '2024-12-31', short: true } } }
  const v = view([short])
  expect(v.lines[0]?.change).toBeNull()
  expect(v.blocks[0]?.notes[0]).toMatch(/verschieden lang sind: .* mit 4 Monaten, 2025 mit 12 Monaten/)
})

test('gleich lang, aber anderer Beginnmonat: Winter und Sommer werden nicht verglichen, mit eigenem Satz', () => {
  const p = part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 700, 300), ...full('zb', 70, 30)])
  const halves = { ...p, report: { ...p.report,
    previous: { key: '2025-01' as typeof p.report.previous.key, from: '2025-01-01', to: '2025-06-30', short: true },
    period: { key: '2025-07' as typeof p.report.period.key, from: '2025-07-01', to: '2025-12-31', short: true } } }
  const v = view([halves])
  expect(cells(v, 'Kaltwasser').map((r) => r[3])).toEqual([['-'], ['-']])
  expect(table(v, 'Kaltwasser').table.foot?.[3]).toEqual(['-'])
  expect(v.blocks[0]?.notes[0]).toBe('Keine Veränderung, weil die Zeiträume nicht im selben Monat beginnen: 01.01.–30.06.2025 und 01.07.–31.12.2025.')
})

test('nur die Summe davor fehlt: auch dafür der Grund', () => {
  const v = view([part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 100, 80), ...read('zb', ['2024-12-31', 0], ['2025-12-31', 30])])])
  expect(table(v, 'Kaltwasser').table.foot).toEqual([['Zusammen'], ['-'], ['110 m³'], ['-'], ['']])
  expect(table(v, 'Kaltwasser').notes).toEqual(['Keine Summe für 2024, weil nicht der ganze Zeitraum gemessen ist: OG.'])
})

test('Rücklauf ohne fehlenden Tag: „bitte prüfen“ statt „unvollständig“, auch bei der Summe', () => {
  const v = view([part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 100, 80), ...read('zb', ['2023-12-31', 0], ['2024-12-31', 90], ['2025-12-29', 60])])])
  expect(cells(v, 'Kaltwasser')[1]?.[2]).toEqual(['-30 m³', 'bitte prüfen'])
  expect(v.lines[1]?.hints).toEqual(['2025: Stand niedriger als der davor; vom 30.12.2025 bis 31.12.2025 nicht gemessen.'])
  expect(table(v, 'Kaltwasser').notes).toEqual(['Keine Summe für 2025, weil ein Stand zu prüfen ist: OG.'])
  const both = view([part([meter('za', 'a'), meter('zb', 'b')], [...read('za', ['2025-06-30', 0], ['2025-12-31', 30]), ...read('zb', ['2023-12-31', 0], ['2024-12-31', 90], ['2025-12-31', 60])])])
  expect(table(both, 'Kaltwasser').notes).toEqual(['Keine Summe für 2025, weil nicht der ganze Zeitraum gemessen ist: EG. Zu prüfen ist ein Stand bei: OG.'])
})

test('Tausch als eigener Zähler mit eigener Zeile: bis und ab dem Tausch statt nur einer Zahl von Tagen', () => {
  const gas = { type: 'sonstig' }
  const v = view([part([meter('alt', 'a', gas), meter('neu', 'a', gas)], [...read('alt', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 140]), ...read('neu', ['2025-06-30', 0], ['2025-12-31', 50])])])
  expect(v.lines.map((l) => l.hints)).toEqual([
    ['2025: gemessen an 181 von 365 Tagen, bis zum Tausch am 30.06.2025.'],
    ['2025: gemessen an 184 von 365 Tagen, ab dem Tausch am 30.06.2025.', '2024: erst ab dem Tausch am 30.06.2025.'],
  ])
})

test('Tausch mit kurzer Lücke: auch das Jahr danach und das davor nennen den Grund', () => {
  const gas = { type: 'sonstig' }
  const hints = (old: [string, number][], next: [string, number][]) => view([part([meter('alt', 'a', gas), meter('neu', 'a', gas)], [...read('alt', ...old), ...read('neu', ...next)])]).lines.map((l) => l.hints)
  expect(hints([['2023-12-31', 0], ['2024-06-30', 40]], [['2024-07-05', 0], ['2024-12-31', 20], ['2025-12-31', 60]])).toEqual([
    ['2025: bis zur letzten Ablesung am 30.06.2024, danach ein neuer Zähler.', '2024: gemessen an 182 von 366 Tagen, bis zur letzten Ablesung am 30.06.2024, danach ein neuer Zähler; vom 01.07.2024 bis 05.07.2024 nicht gemessen.'],
    ['2024: gemessen an 179 von 366 Tagen, ab der ersten Ablesung am 05.07.2024, davor ein anderer Zähler.'],
  ])
  expect(hints([['2023-12-31', 0], ['2024-12-31', 80], ['2025-06-30', 120]], [['2025-07-05', 0], ['2025-12-31', 20]])[1]?.[1]).toBe('2024: erst ab der ersten Ablesung am 05.07.2025, davor ein anderer Zähler.')
})

test('Datei: der Rest ohne Mietverhältnis hat eine eigene Zeile, die Teile ergeben die Wohnung', () => {
  const tenancies = [tenancy('Erika', 'a', { end: '2025-06-30' }), tenancy('Olaf', 'a', { start: '2025-08-01' })]
  const v = view([part([meter('za', 'a')], read('za', ['2023-12-31', 0], ['2024-12-31', 100], ['2025-06-30', 160], ['2025-07-31', 165], ['2025-12-31', 180]), { units: [flat('a', 'EG')], tenancies })])
  const rows = consumptionCsv(v).split('\r\n').slice(1, -1).map((r) => r.split(';'))
  expect(rows.map((r) => [r[3], r[5], r[6], r[7], r[12]])).toEqual([
    ['Wohnung', '', '01.01.2025', '31.12.2025', '80'], ['Teil des Mieters', 'Erika', '01.01.2025', '30.06.2025', '60'],
    ['Teil des Mieters', 'Olaf', '01.08.2025', '31.12.2025', '15'], ['Ohne Mietverhältnis', '', '', '', '5'],
  ])
})

test('Blatt und Datei nennen dieselben Zahlen wie der Bildschirm', () => {
  const v = view([part([meter('za', 'a'), meter('zb', 'b')], [...full('za', 100.5, 80.25), ...read('zb', ['2025-06-30', 0], ['2025-12-31', 30])])])
  const sheet = consumptionPrint(v, [])
  expect(sheet.sections?.[0]?.groups[0]?.rows.map((r) => r.slice(1, 3))).toEqual([['100,5 m³', '80,25 m³'], ['-', '30 m³\nunvollständig']])
  const [header, eg, og] = consumptionCsv(v).replace('\ufeff', '').split('\r\n')
  expect(header).toBe(CONSUMPTION_CSV_HEADER)
  expect(eg).toBe('Lindenweg;2025;2024;Wohnung;EG;;01.01.2025;31.12.2025;Kaltwasser;Zähler za;m³;100,5;80,25;-20,25;ja;')
  expect(og?.split(';').slice(11, 15)).toEqual(['', '30', '', 'nein'])
})
