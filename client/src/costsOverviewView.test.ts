// „Kosten im Überblick und zum Vorjahr“ (#1145): Vergleich wie die Seite Kosten, Summen über mehrere Objekte, Filter, Lücken, Blatt und Datei.
import { describe, expect, test } from 'vitest'
import { calendarYearPeriod, CALENDAR_RULES, periodStartingIn, settlementPeriod } from '../../shared/period.ts'
import { changeText, compareCosts } from './costComparison'
import { costsOverviewCsv, costsOverviewPrint, costsOverviewView, type CostsPart } from './costsOverviewView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import type { PeriodRules, Settlement } from './types'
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
const view = (parts: CostsPart[], filter: Partial<ReportFilter> = {}, grouping: 'none' | 'property' = 'property') => plain(costsOverviewView(parts, { ...EMPTY_REPORT_FILTER, ...filter }, grouping, parts.length > 1, 2025, TODAY))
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
  expect(v.labels).toEqual({ previous: 'Vorjahr', current: 'Beginn 2025' })
  expect(rows(v.shares)?.[1]?.[3]).toBe('50,00 €')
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
