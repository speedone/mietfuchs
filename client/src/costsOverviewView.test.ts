// „Kosten im Überblick und zum Vorjahr“ (#1145): Vergleich wie die Seite Kosten, Summen über mehrere Objekte, Filter, Lücken, Blatt und Datei.
import { describe, expect, test } from 'vitest'
import { calendarYearPeriod, CALENDAR_RULES, periodsBetween, periodStartingIn, settlementPeriod } from '../../shared/period.ts'
import { changeText, compareCosts } from './costComparison'
import { costsOverviewCsv, costsOverviewPrint, costsOverviewView, type CostsPart } from './costsOverviewView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import type { BillingPeriod, PeriodRules, Settlement } from './types'
import { periodKey } from '../../shared/period.ts'

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const TODAY = '2026-12-22'
const settlement = (total: number, landlord: number, closed = false): Settlement => ({
  year: 2025, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(2025)), deadline: '2026-12-31', landlord: { rows: [], totalCents: landlord },
  selfUsedShareCents: 0, totalCostsCents: total, warnings: [], notices: [], closed: closed ? { closedAt: '2026-02-01' } : null, statements: [],
} as Settlement)
type Costs = Record<number, Record<string, number>>
const part = (id: string, costs: Costs, patch: Partial<CostsPart> = {}): CostsPart => ({
  id, name: `Haus ${id}`, rules: CALENDAR_RULES, period: calendarYearPeriod(2025), plants: [], archivedOn: null, ownedFrom: null, otherPeriods: [],
  items: Object.entries(costs).flatMap(([year, list]) => Object.entries(list).map(([category, amountCents]) => ({ period: periodKey(`${year}-01`), heatingPlantId: null, category, amountCents }))),
  settlement: settlement(Object.values(costs[2025] ?? {}).reduce((a, b) => a + b, 0), 1000), ...patch,
})
const A = part('A', { 2024: { Grundsteuer: 10000, Gartenpflege: 5000 }, 2025: { Grundsteuer: 13000, 'Nicht umlagefähig': 2000 } })
const B = part('B', { 2024: { Grundsteuer: 20000 }, 2025: { Grundsteuer: 20000 } })
const NEW = part('C', { 2025: { Grundsteuer: 7000 } })
const view = (parts: CostsPart[], filter: Partial<ReportFilter> = {}, grouping: 'none' | 'property' = 'property') => plain(costsOverviewView(parts, { ...EMPTY_REPORT_FILTER, ...filter }, grouping, new Set(parts.map((p) => p.id)).size > 1, 2025, TODAY))
const rows = (t: { rows: readonly { cells: readonly (readonly string[])[] }[] } | null) => t?.rows.map((r) => r.cells.map((c) => c.join(' / ')))

describe('Vergleich', () => {
  test('neu, gleich, auffällig ab 25 %; ohne Kosten im Jahr keine Zeilen', () => {
    const c = compareCosts(new Map([['a', 125], ['b', 50], ['c', 100]]), new Map([['a', 100], ['c', 100], ['d', 10]]))
    expect(c.lines.map((l) => [l.category, l.change, l.notable])).toEqual([['a', '+25 %', true], ['c', '0 %', false], ['b', 'neu', false], ['d', '-100 %', false]])
    expect([c.currentCents, c.previousCents]).toEqual([275, 210])
    expect(compareCosts(new Map(), new Map([['a', 100]])).lines).toEqual([])
    expect(changeText(0, 0)).toBe('')
  })
})

test('ein Haus: Kostenarten mit Vorjahr, Anteile daneben, eine Lücke ist ein Strich', () => {
  const v = view([A])
  expect(rows(v.total)).toEqual([
    ['Grundsteuer', '100,00 €', '130,00 €', '+30 % / auffällig'], ['Nicht umlagefähig', '-', '20,00 €', 'neu'], ['Gartenpflege', '50,00 €', '-', '-100 %'],
  ])
  expect(v.total?.columns.map((c) => c.label)).toEqual(['Kostenart', '2024', '2025', 'Veränderung'])
  expect(v.total?.foot).toEqual([['Summe'], ['150,00 €'], ['150,00 €'], ['0 %']])
  expect(rows(v.shares)).toEqual([['2025', '140,00 €', '10,00 €', 'Entwurf']])
  expect(v.notable).toContain('Grundsteuer (+30 %)')
  expect(v.blocks).toEqual([])
})

test('mehrere Häuser: Summe je Kostenart und je Objekt, die Teile ergeben das Ganze', () => {
  const v = view([A, B])
  expect(rows(v.total)?.[0]).toEqual(['Grundsteuer', '300,00 €', '330,00 €', '+10 %'])
  expect(rows(v.shares)).toEqual([
    ['Haus A', '2025', '150,00 €', '150,00 €', '0 %', '140,00 €', '10,00 €', 'Entwurf'], ['Haus B', '2025', '200,00 €', '200,00 €', '0 %', '190,00 €', '10,00 €', 'Entwurf'],
  ])
  expect(v.shares.foot?.map((c) => c.join(''))).toEqual(['Summe über 2 Objekte', '', '350,00 €', '350,00 €', '0 %', '330,00 €', '20,00 €', ''])
  expect(v.shares.foot).toHaveLength(v.shares.columns.length)
  expect(v.blocks.map((b) => [b.name, b.sum])).toEqual([['Haus A', '2025: 150,00 €'], ['Haus B', '2025: 200,00 €']])
  for (const l of v.lines) expect(l.comparison.lines.reduce((a, c) => a + c.currentCents, 0)).toBe(l.comparison.currentCents)
})

test('fehlt einem Haus das Vorjahr, gibt es über alle keine Veränderung; ein Haus ohne Kosten zählt auch mit dem Vorjahr nicht', () => {
  const lacking = view([A, NEW])
  expect(lacking.total?.foot?.at(-1)).toEqual(['-'])
  expect(rows(lacking.total)?.every((r) => r[3] === '-')).toBe(true)
  expect(lacking.notes.join(' ')).toContain('weil das Vorjahr fehlt: Haus C.')
  expect(lacking.chart?.series.map((s) => s.key)).toEqual(['current'])
  const EMPTY = part('D', { 2024: { Grundsteuer: 99900 } })
  const v = view([A, EMPTY])
  expect(v.total?.foot).toEqual([['Summe'], ['150,00 €'], ['150,00 €'], ['0 %']])
  expect(rows(v.shares)?.[1]).toEqual(['Haus D', '2025', '-', '-', '-', '-', '-', 'Entwurf'])
  expect(v.notes[0]).toBe('Noch keine Kosten erfasst und deshalb in keiner Summe, auch nicht mit dem Vorjahr: Haus D.')
  expect(view([EMPTY])).toMatchObject({ empty: true, total: null })
})

test('Filter: nur die gewählte Kostenart, der Rest ist beziffert, und Anteile gibt es dann nicht', () => {
  const v = view([A], { filters: ['alloc:no'] })
  expect(rows(v.total)).toEqual([['Nicht umlagefähig', '-', '20,00 €', 'neu']])
  expect(v.hidden).toContain('Nicht enthalten: 130,00 € anderer Kostenarten.')
  expect(v.lines[0]).toMatchObject({ tenantsCents: null, landlordCents: null })
  expect(costsOverviewCsv(v)).not.toContain('Anteil')
  const two = view([A, B], { filters: ['alloc:no'] })
  expect(two.shares.columns.map((c) => c.label)).toEqual(['Objekt', 'Zeitraum', 'Vorjahr', 'Kosten', 'Veränderung', 'Abrechnung'])
  expect(two.shares.foot).toHaveLength(6)
})

test('verschiedene Zeiträume: jedes Haus in seinem eigenen, die Spalten heißen dann allgemein', () => {
  const rules: PeriodRules = { startMonth: 5, changes: [] }
  const may = part('M', {}, { rules, period: periodStartingIn(rules, 2025), items: [{ period: periodKey('2025-05'), heatingPlantId: null, category: 'Grundsteuer', amountCents: 5000 }] })
  const v = view([B, may])
  expect(v.labels).toEqual({ previous: 'Zeitraum davor', current: 'Zeitraum mit Beginn 2025' })
  expect(rows(v.shares)?.[1]?.[3]).toBe('50,00 €')
})

describe('Umstellung: zwei Zeiträume beginnen im selben Jahr', () => {
  // Bis April 2025 Kalenderjahr, ab Mai 2025 von Mai bis April
  const rules: PeriodRules = { startMonth: 1, changes: [periodKey('2025-05')] }
  const [short, long] = periodsBetween(rules, '2025-01-01', '2025-12-31') as [BillingPeriod, BillingPeriod]
  const item = (period: string, amountCents: number) => ({ period: periodKey(period), heatingPlantId: null, category: 'Grundsteuer', amountCents })
  const items = [item('2024-01', 180000), item('2025-01', 70000), item('2025-05', 160000)]
  const both = [part('B', {}, { rules, period: short, items, settlement: settlement(70000, 0) }), part('B', {}, { rules, period: long, items, settlement: settlement(160000, 10000) })]

  test('je Zeitraum eine Zeile, die Summe zählt beide, das Objekt nur einmal', () => {
    const v = view([A, ...both])
    expect(rows(v.shares)?.map((r) => [r[0], r[1], r[3]])).toEqual([['Haus A', '2025', '150,00 €'], ['Haus B', '01.01.–30.04.2025', '700,00 €'], ['Haus B', '2025/2026', '1.600,00 €']])
    expect(v.shares.foot?.map((c) => c.join(''))).toEqual(['Summe über 2 Objekte', '', '-', '2.450,00 €', '-', '2.340,00 €', '110,00 €', ''])
    expect(new Set(v.shares.rows.map((r) => r.key)).size).toBe(3)
    expect(v.blocks.map((b) => [b.name, b.sum])).toEqual([['Haus A', '2025: 150,00 €'], ['Haus B, 01.01.–30.04.2025', '700,00 €'], ['Haus B, 2025/2026', '1.600,00 €']])
  })

  test('der kurze Zeitraum ist zugleich „davor“ des nächsten: keine Summe für davor, mit Grund, auch nicht je Kostenart', () => {
    const v = view([A, ...both])
    expect(v.notes).toContain('Eine Summe für den Zeitraum davor steht nicht da, weil er zum Teil schon im gewählten Jahr zählt: Haus B.')
    expect(v.total?.foot?.map((c) => c.join(''))).toEqual(['Summe', '-', '2.450,00 €', '-'])
    expect(v.total?.rows.every((r) => r.cells[1]?.join('') === '-')).toBe(true)
    // Die Zeilen behalten ihr eigenes Vorjahr; ohne den zweiten Zeitraum gibt es die Summe
    expect(rows(v.shares)?.map((r) => r[2])).toEqual(['150,00 €', '1.800,00 €', '700,00 €'])
    const one = view([A, both[0] as CostsPart])
    expect(one.shares.foot?.[2]).toEqual(['1.950,00 €'])
    expect(one.notes.join(' ')).not.toContain('Summe für den Zeitraum davor')
  })

  test('verschieden lang: keine Prozentzahl, der Grund oben und am Zeitraum, nichts davon „auffällig“', () => {
    const v = view(both)
    expect(v).toMatchObject({ multi: true, several: false, totalTitle: 'Kosten je Kostenart über alle Zeiträume', notable: null })
    expect(rows(v.shares)).toEqual([['01.01.–30.04.2025', '1.800,00 €', '700,00 €', '-', '700,00 €', '0,00 €', 'Entwurf'], ['2025/2026', '700,00 €', '1.600,00 €', '-', '1.500,00 €', '100,00 €', 'Entwurf']])
    expect(v.shares.foot).toHaveLength(v.shares.columns.length)
    expect(v.notes.join(' ')).toContain('weil Zeitraum und Zeitraum davor verschieden lang sind: Haus B (01.01.–30.04.2025), Haus B (2025/2026).')
    expect(v.blocks[0]?.notes.join(' ')).toContain('2024 mit 12 Monaten, 01.01.–30.04.2025 mit 4 Monaten')
    expect(v.blocks[0]?.table?.rows[0]?.cells[3]).toEqual(['-'])
    expect(costsOverviewCsv(v)).toContain('Haus B;01.01.–30.04.2025;2024;Kostenart;Grundsteuer;1800,00;700,00;;Entwurf')
  })
})

test('zwei gleich lange Rumpfzeiträume verschiedener Jahreszeit: keine Veränderung, mit eigenem Satz', () => {
  const rules: PeriodRules = { startMonth: 1, changes: [periodKey('2025-07'), periodKey('2026-01')] }
  const second = periodsBetween(rules, '2025-07-01', '2025-12-31')[0] ?? expect.fail('kein Zeitraum')
  const item = (period: string, amountCents: number) => ({ period: periodKey(period), heatingPlantId: null, category: 'Grundsteuer', amountCents })
  const half = part('B', {}, { rules, period: second, items: [item('2025-01', 70000), item('2025-07', 30000)], settlement: settlement(30000, 0) })
  const one = view([half])
  expect(one.total?.rows[0]?.cells[3]).toEqual(['-'])
  expect(one.notable).toBeNull()
  expect(one.notes).toContain('Keine Veränderung in Prozent, weil die Zeiträume nicht im selben Monat beginnen: 01.01.–30.06.2025 und 01.07.–31.12.2025.')
  expect(costsOverviewCsv(one)).toContain('Grundsteuer;700,00;300,00;;Entwurf')
  const two = view([A, half])
  expect(two.shares.foot?.[4]).toEqual(['-'])
  expect(two.notes).toContain('Eine Veränderung über alle Objekte steht nicht da, weil Zeitraum und Zeitraum davor nicht im selben Monat beginnen: Haus B.')
})

test('Getrennte Heizkosten und Nicht-Verteiltes stehen oben mit Betrag, eine Änderung nach dem Abschluss am Objekt und oben', () => {
  const closed = part('G', { 2025: { Grundsteuer: 30000 } }, { settlement: settlement(20000, 0, true) })
  const v = view([A, closed])
  expect(v.notes.join(' ')).toContain('Nach dem Abschluss wurden Kosten geändert, die beiden Anteile gelten für den abgeschlossenen Stand: Haus G.')
  expect(v.blocks[1]?.notes.join(' ')).toContain('Die Abrechnung 2025 enthält Rechnungen über 200,00 €, erfasst sind heute 300,00 €.')
  expect(view([A, part('G', { 2025: { Grundsteuer: 30000 } }, { settlement: settlement(30000, 0, true) })]).notes.join(' ')).not.toContain('Nach dem Abschluss')
  const plant = { id: 'p', name: 'Kessel', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2020-05', until: null }] } as unknown as CostsPart['plants'][number]
  const heated = part('H', { 2025: { Grundsteuer: 30000 } }, { plants: [plant], items: [{ period: periodKey('2025-01'), heatingPlantId: null, category: 'Grundsteuer', amountCents: 30000 }, { period: periodKey('2024-05'), heatingPlantId: 'p', category: 'Heizung', amountCents: 5000 }] })
  expect(view([A, heated]).notes.join(' ')).toContain('Darin 50,00 € Heizkosten mit eigener Heizkostenabrechnung, in keinem der beiden Anteile: Haus H.')
  // Ohne Abschnitte steht der Satz des Objekts da, nicht beides
  expect(view([A, heated], {}, 'none').notes.filter((n) => n.includes('Heizkostenabrechnung'))).toHaveLength(1)
})

test('archiviert und ohne Kosten: kein „noch“ und kein „Entwurf“', () => {
  const v = view([A, part('D', {}, { archivedOn: '2024-06-30' })])
  expect(rows(v.shares)?.[1]).toEqual(['Haus D / archiviert', '2025', '-', '-', '-', '-', '-', '-'])
  expect(v.notes.join(' ')).toContain('Archiviert und ohne Kosten im Zeitraum, deshalb in keiner Summe: Haus D (30.06.2024).')
  expect(v.notes.join(' ')).not.toContain('Noch keine')
  expect(view([part('D', {}, { archivedOn: '2024-06-30' })]).notes[0]).toBe('Für 2025 sind keine Kosten erfasst.')
})

test('laufend, archiviert, gekauft, zweiter Zeitraum im Jahr und eigene Heizkostenabrechnung sind genannt', () => {
  const v = costsOverviewView([part('A', { 2025: { Grundsteuer: 100 }, 2026: { Grundsteuer: 100 } }, { period: calendarYearPeriod(2026), archivedOn: '2026-11-01', ownedFrom: '2026-03-01', otherPeriods: ['01.05.2026 bis 31.12.2026'] })], EMPTY_REPORT_FILTER, 'none', false, 2026, TODAY)
  const text = v.notes.join(' ')
  for (const t of ['läuft noch', 'Archiviert seit 01.11.2026', 'noch ein Abrechnungszeitraum', 'Vor dem Eigentumsübergang am 01.03.2026']) expect(text).toContain(t)
})

test('bei vielen Häusern bleiben die Sätze kurz', () => {
  const many = Array.from({ length: 25 }, (_, i) => part(String(i), { 2025: { Grundsteuer: 100 } }, { period: calendarYearPeriod(2025) }))
  const v = view([...many, A])
  for (const n of v.notes) expect(n.length, n).toBeLessThan(300)
})

test('Blatt und Datei nennen dieselben Zahlen wie der Bildschirm', () => {
  const v = view([A, B])
  const sheet = plain(costsOverviewPrint(v, []))
  expect(sheet.sections?.[0]?.groups[0]?.rows).toEqual(v.total?.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(sheet.sections?.map((s) => s.title)).toEqual(['Je Kostenart über alle Objekte', 'Summe je Objekt', 'Haus A', 'Haus B'])
  const lines = costsOverviewCsv(v).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Objekt;Zeitraum;Zeitraum davor;Art;Bezeichnung;Vorjahr (EUR);Betrag (EUR);Veränderung (EUR);Abrechnung')
  expect(lines[1]).toBe('Haus A;2025;2024;Kostenart;Grundsteuer;100,00;130,00;30,00;Entwurf')
  expect(lines).toContain('Haus B;2025;2024;Anteil;Auf Mieter umgelegt;;190,00;;Entwurf')
  // Ohne Vorjahr leer, nicht 0
  expect(costsOverviewCsv(view([NEW]))).toContain('Haus C;2025;2024;Kostenart;Grundsteuer;;70,00;;Entwurf')
})

// #1174: Das Haus rechnet im Kalenderjahr, die Heizanlage seit Mai 2025 von Mai bis April. 2025 endet nur die kurze Heizperiode
// Januar bis April; neben dem Jahr davor ergäbe sie „-67 %“.
describe('Heizperiode umgestellt', () => {
  const HEATING = 'Heizung und Warmwasser'
  const changed = { id: 'h', periodStartMonth: 1, periodChanges: [periodKey('2025-05')], separateSpans: [], replacesPlantId: null, endsOn: null }
  const heat = (period: string, amountCents: number, heatingPlantId: string | null = 'h') => ({ period: periodKey(period), heatingPlantId, category: HEATING, amountCents })
  const house = (patch: Partial<CostsPart> = {}): CostsPart => ({ ...A, items: [...A.items, heat('2024-01', 300000), heat('2025-01', 100000), heat('2025-05', 280000)], plants: [changed], ...patch })

  test('nur die Heizung und die Summe ohne Veränderung, mit Grund; die übrigen vergleichen wie bisher', () => {
    const v = view([house()])
    expect(rows(v.total)).toEqual([
      [HEATING, '3.000,00 €', '1.000,00 €', '-'], ['Grundsteuer', '100,00 €', '130,00 €', '+30 % / auffällig'],
      ['Nicht umlagefähig', '-', '20,00 €', 'neu'], ['Gartenpflege', '50,00 €', '-', '-100 %'],
    ])
    expect(v.total?.foot).toEqual([['Summe'], ['3.150,00 €'], ['1.150,00 €'], ['-']])
    expect(v.notes.join(' ')).toContain(`Keine Veränderung in Prozent bei „${HEATING}“ und in der Summe, weil die Heizperioden verschieden lang sind: Januar bis Dezember 2024 und Januar bis April 2025.`)
    expect(v.notable).not.toContain(HEATING)
    const csv = costsOverviewCsv(v).split('\r\n')
    expect(csv.find((l) => l.includes(HEATING))).toContain(`;${HEATING};3000,00;1000,00;;`)
    expect(csv.find((l) => l.includes('Grundsteuer'))).toContain(';100,00;130,00;30,00;')
  })

  test('ein Filter ohne Heizung lässt die Summe vergleichen; ohne Umstellung ändert sich nichts', () => {
    expect(view([house()], { filters: ['alloc:no'] }).notes.join(' ')).not.toContain('Heizperioden')
    const same = view([house({ plants: [{ ...changed, periodStartMonth: 5, periodChanges: [] }], items: [heat('2023-05', 300000), heat('2024-05', 100000)] })])
    expect(rows(same.total)).toEqual([[HEATING, '3.000,00 €', '1.000,00 €', '-67 % / auffällig']])
    expect(same.total?.foot?.at(-1)).toEqual(['-67 %'])
  })

  test('mehrere Häuser: über alle keine Veränderung bei der Heizung und der Summe, mit dem Haus im Satz', () => {
    const v = view([house(), B])
    expect(rows(v.total)?.slice(0, 2).map((r) => r[3])).toEqual(['-', '+10 %'])
    expect(v.total?.foot?.at(-1)).toEqual(['-'])
    expect(rows(v.shares)?.map((r) => r[4])).toEqual(['-', '0 %'])
    expect(v.shares.foot?.[4]).toEqual(['-'])
    expect(v.notes.join(' ')).toContain('weil die Heizperioden nicht zusammenpassen: Haus A.')
  })
})
