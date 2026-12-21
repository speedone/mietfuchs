// Miete im Verlauf (#1107): Zeilen, Abstand und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import { columnHead, columnLabel, lastChangeText, printedNote, printedReport, rentHistoryChart, rentHistoryNotes, rentHistoryPath, spreadLines, unitLines } from './rentHistoryView'
import type { RentHistoryReport } from '../../shared/rentHistory.ts'

const REPORT: RentHistoryReport = {
  propertyId: 'p1', propertyName: 'Lindenweg', today: '2026-12-21', archivedOn: null, notResidential: 1,
  columns: [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-12-21', today: true }],
  units: [
    {
      unitId: 'u1', unitName: 'EG', room: false, areaM2: 62.5, lastChange: { on: '2025-07-01', kind: 'staggered' },
      cells: [{ tenancyId: 't1', tenantName: 'Becker', rentCents: 55000, perM2Cents: 880, inclusive: false, withParking: false, garageLike: false, inSpread: true }, null, { tenancyId: 't2', tenantName: 'Aksoy', rentCents: 60000, perM2Cents: 960, inclusive: false, withParking: false, garageLike: false, inSpread: true }],
    },
    {
      unitId: 'u2', unitName: 'Zimmer 1', room: true, areaM2: 14, lastChange: null,
      cells: [{ tenancyId: 't3', tenantName: 'Ich', rentCents: null, perM2Cents: null, inclusive: true, withParking: false, garageLike: false, inSpread: false }, null, null],
    },
  ],
  spreads: [{ group: 'flats', cells: [null, null, { minCents: 960, maxCents: 1102, spreadCents: 142, count: 3 }] }],
}

const plain = (s: string) => s.replace(/\u00a0/g, ' ')

test('Pfad, Spaltenköpfe und letzte Änderung', () => {
  expect(rentHistoryPath('p1')).toBe('/api/rent-history?property=p1')
  expect(rentHistoryPath('p1', 'csv')).toBe('/api/rent-history?format=csv&property=p1')
  expect(REPORT.columns.map(columnLabel)).toEqual(['01.01.2025', '01.01.2026', 'heute'])
  expect(lastChangeText(REPORT.units[0]?.lastChange ?? null)).toBe('Staffel ab 01.07.2025')
  expect(lastChangeText({ on: '2024-03-15', kind: 'newTenancy' })).toBe('Neuvermietung am 15.03.2024')
  expect(lastChangeText(null)).toBe('')
})

test('Zeilen: Lücke bleibt leer, Inklusivmiete und fehlende Stufe benannt', () => {
  const [eg, room] = unitLines(REPORT)
  expect(eg?.name).toBe('EG')
  expect(plain(eg?.area ?? '')).toBe('62,5 m²')
  expect(eg?.cells.map((c) => plain(`${c.rent}|${c.perM2}`))).toEqual(['550,00 €|8,80 €/m²', '|', '600,00 €|9,60 €/m²'])
  expect(eg?.cells[0]?.tenant).toBe('Becker')
  expect(room?.name).toBe('Zimmer 1 (Zimmer)')
  expect(room?.cells[0]?.note).toBe('keine Kaltmiete eingetragen, Inklusivmiete')
})

test('Vermerk: Stellplatz in der Miete, ohne Bewohner, 0 € nicht im Abstand', () => {
  const cell = { tenancyId: 't', tenantName: 'X', rentCents: 9000, perM2Cents: 500, inclusive: false, withParking: true, garageLike: true, inSpread: false }
  const zero = { ...cell, rentCents: 0, perM2Cents: 0, withParking: false, garageLike: false }
  const lines = unitLines({ ...REPORT, units: [{ ...(REPORT.units[0] ?? expect.fail('keine Einheit')), cells: [cell, zero, null] }] })
  expect(lines[0]?.cells.map((c) => c.note)).toEqual(['mit Stellplatz, ohne Bewohner, nicht im Abstand', 'nicht im Abstand', ''])
})

test('Abstand je m²: niedrigste bis höchste und der Unterschied, sonst leer', () => {
  expect(spreadLines(REPORT).map((l) => ({ label: l.label, cells: l.cells.map((c) => plain(`${c.spread}|${c.range}`)) }))).toEqual([
    { label: 'Abstand je m² (Wohnungen)', cells: ['|', '|', '1,42 €/m²|9,60 bis 11,02 €/m²'] },
  ])
})

test('Diagramm: je Wohnung eine Linie je m², Lücken bleiben Lücken, Wohnungen ohne Wert fehlen', () => {
  const chart = rentHistoryChart(REPORT) ?? expect.fail('kein Diagramm')
  expect(chart.categories).toEqual(['2025', '2026', 'heute'])
  expect(chart.series).toEqual([{ key: 'u1', label: 'EG', values: [880, null, 960] }])
})

test('Druck: höchstens die letzten Jahre und heute, gekürzt mit Satz', () => {
  const columns = Array.from({ length: 12 }, (_, i) => ({ day: `${2015 + i}-01-01`, today: false })).concat([{ day: '2026-12-21', today: true }])
  const cells = columns.map((_, i) => ({ tenancyId: 't', tenantName: 'A', rentCents: 50000 + i, perM2Cents: 1000 + i, inclusive: false, withParking: false, garageLike: false, inSpread: true }))
  const long: RentHistoryReport = { ...REPORT, columns, units: [{ ...(REPORT.units[0] ?? expect.fail('keine Einheit')), cells }], spreads: [{ group: 'flats', cells: columns.map(() => null) }] }
  const { report, omitted } = printedReport(long)
  expect(omitted).toBe(7)
  expect(report.columns.map((c) => c.day.slice(0, 4))).toEqual(['2022', '2023', '2024', '2025', '2026', '2026'])
  expect(report.units[0]?.cells[0]?.rentCents).toBe(50007)
  expect(report.spreads[0]?.cells).toHaveLength(6)
  expect(printedNote(omitted)).toBe('Im Druck die letzten fünf Jahre; die übrigen stehen in der Ansicht und in der CSV.')
  expect(printedReport(REPORT)).toEqual({ report: REPORT, omitted: 0 })
})

test('Spaltenkopf je Jahr, Beschriftung der Zelle mit Tag', () => {
  expect(REPORT.columns.map(columnHead)).toEqual(['2025', '2026', 'heute'])
})

test('erste erfasste Miete', () => {
  expect(lastChangeText({ on: '2024-01-01', kind: 'firstRecorded' })).toBe('erste erfasste Miete ab 01.01.2024')
})

test('Integrationsdurchsicht 0.28 (C5): archiviert heißt die letzte Spalte nach dem Tag des Übergangs, nicht „heute“', () => {
  const archived: RentHistoryReport = { ...REPORT, archivedOn: '2026-06-30', columns: [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-06-30', today: true, archived: true }] }
  expect(archived.columns.map(columnLabel)).toEqual(['01.01.2025', '01.01.2026', '30.06.2026'])
  expect(archived.columns.map(columnHead)).toEqual(['2025', '2026', '30.06.2026'])
  expect(rentHistoryChart(archived)?.categories).toEqual(['2025', '2026', '30.06.2026'])
  expect(rentHistoryNotes(archived)).toContain('Das Objekt ist archiviert: Die letzte Spalte zeigt den Stand am Tag des Übergangs, 30.06.2026.')
  expect(rentHistoryNotes(REPORT).join(' ')).toMatch(/in einem Monat mit Ein- oder Auszug rechnet das Mietkonto sie anteilig nach Tagen/)
})
