// Auswertung „Instandhaltung je Objekt“ (#1110): Texte, Zeilen und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import type { MaintenanceHistory } from '../../shared/maintenanceHistory.ts'
import { averageText, breakdownLines, maintenanceChart, maintenancePath, printedUnitNote, unitTable, yearLines } from './maintenanceHistoryView'

const nb = (s: string) => s.replace(/\u00a0/g, ' ')
const TAX = { amountCents: 0, privateCents: 0, gratuitousCents: 0, deferredOutCents: 0, carriedInCents: 0, deductibleCents: 0 }
const HISTORY: MaintenanceHistory = {
  propertyId: 'p1', propertyName: 'Lindenweg', toYear: 2026, cappedFrom: null, areaM2: 140,
  rows: [{ unitId: 'u1', name: 'EG', areaM2: 80 }, { unitId: 'u2', name: 'OG', areaM2: 60 }, { unitId: null, name: 'Ganzes Haus', areaM2: 140 }],
  years: [
    {
      year: 2024, ok: true, cells: [80000, 0, 60000], totalCents: 140000, fromWorksCents: 80000,
      groups: [
        { unitId: 'u1', works: [{ id: 'w1', doneOn: '2024-05-10', kind: 'repair', contractor: 'Sanitär Muster', description: null }, { id: 'w2', doneOn: '2024-06-01', kind: 'renewal', contractor: null, description: null }],
          items: [{ costItemId: 'c1', description: 'Bad EG', category: 'Nicht umlagefähig', vendor: 'Sanitär Muster', amountCents: 80000 }], amountCents: 80000 },
        { unitId: null, works: [], items: [{ costItemId: 'c2', description: 'Dachrinne', category: 'Nicht umlagefähig', vendor: null, amountCents: 60000 }], amountCents: 60000 },
      ],
      unpriced: [],
      tax: { ...TAX, amountCents: 140000, privateCents: 20000, deductibleCents: 120000 },
    },
    { year: 2025, ok: false, error: 'Zahlungsdatum fehlt', unpriced: [{ unitId: null, work: { id: 'w3', doneOn: '2025-03-02', kind: 'maintenance', contractor: 'Aufzugsdienst', description: null }, reason: 'running' }] },
    { year: 2026, ok: true, cells: [0, 0, 0], totalCents: 0, fromWorksCents: 0, groups: [], unpriced: [{ unitId: 'u2', work: { id: 'w4', doneOn: '2026-02-01', kind: 'repair', contractor: null, description: null }, reason: 'noCostItem' }], tax: TAX },
  ],
  average: { fromYear: 2024, toYear: 2025, years: 1, skipped: [2025], endedIn: null, cells: [{ avgCents: 80000, perM2Cents: 1000 }, { avgCents: 0, perM2Cents: 0 }, { avgCents: 60000, perM2Cents: 429 }], total: { avgCents: 140000, perM2Cents: 1000 } },
}

test('Pfad je Objekt, CSV mit format', () => {
  expect(maintenancePath('p1')).toBe('/api/maintenance-history?property=p1')
  expect(maintenancePath('p1', 'csv')).toBe('/api/maintenance-history?format=csv&property=p1')
})

test('Diagramm: gerechnete Jahre, Wohnungen und ganzes Haus gestapelt', () => {
  expect(maintenanceChart(HISTORY)).toEqual({
    categories: ['2024', '2026'],
    series: [{ key: 'units', label: 'Einer Wohnung zugeordnet', values: [80000, 0] }, { key: 'house', label: 'Ganzes Haus', values: [60000, 0] }],
  })
})

test('Zeilen je Jahr: Summe, je m², aus Arbeiten, Werbungskosten mit Grund; ein Jahr mit Fehler mit Satz', () => {
  const lines = yearLines(HISTORY)
  expect(lines.map((l) => l.year)).toEqual([2024, 2025, 2026])
  const [y2024, y2025] = lines
  expect(nb(y2024?.total ?? '')).toBe('1.400,00 €')
  expect(nb(y2024?.perM2 ?? '')).toBe('10,00 €/m²')
  expect(nb(y2024?.tax ?? '')).toBe('1.200,00 €')
  expect(nb(y2024?.note ?? '')).toBe('Werbungskosten 1.200,00 €: 200,00 € selbst genutzt.')
  expect(y2025?.total).toBe('')
  expect(y2025?.note).toBe('Nicht berechnet: Zahlungsdatum fehlt')
})

test('Tabelle je Einheit: die gezeigten Jahre, Mittel und je m²', () => {
  const t = unitTable(HISTORY)
  expect(t.years).toEqual([2024, 2025, 2026])
  expect(t.lines.map((l) => l.name)).toEqual(['EG', 'OG', 'Ganzes Haus', 'Summe'])
  expect(t.lines[0]?.cells.map(nb)).toEqual(['800,00 €', '', '0,00 €'])
  expect(nb(t.lines[0]?.avg ?? '')).toBe('800,00 €')
  expect(nb(t.lines[0]?.perM2 ?? '')).toBe('10,00 €/m²')
  expect(nb(t.lines[3]?.cells[0] ?? '')).toBe('1.400,00 €')
})

test('Aufschlüsselung: je Jahr die Arbeiten mit Positionen, ohne Arbeit, und Arbeiten ohne Betrag', () => {
  const b = breakdownLines(HISTORY)
  expect(b.map((y) => y.year)).toEqual([2026, 2025, 2024])
  const y2024 = b[2]?.lines ?? []
  expect(y2024.map((l) => [l.unit, l.works, l.items, nb(l.amount)])).toEqual([
    ['EG', 'Reparatur am 10.05.2024 Sanitär Muster, Erneuerung am 01.06.2024', 'Bad EG (Sanitär Muster)', '800,00 €'],
    ['Ganzes Haus', 'ohne eingetragene Arbeit', 'Dachrinne', '600,00 €'],
  ])
  expect(b[0]?.lines.map((l) => [l.unit, l.works, l.amount])).toEqual([['OG', 'Reparatur am 01.02.2026', 'ohne Betrag: ohne Kostenposition']])
  expect(b[1]?.lines.map((l) => l.amount)).toEqual(['ohne Betrag: Kosten unter Betriebskosten'])
})

test('Mittel als Satz: Obergrenze ohne Empfehlung, übersprungene Jahre und Archivierung genannt, heutige Fläche; ohne volles Jahr der Grund', () => {
  expect(nb(averageText(HISTORY))).toBe('Mittel 2024 bis 2025 (1 Jahr; 2025 ließ sich nicht rechnen und zählt nicht): 1.400,00 € je Jahr, 10,00 € je m² und Jahr bei 140 m² Fläche (heutige Fläche). Eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage.')
  const sold = { ...HISTORY, average: { fromYear: 2021, toYear: 2023, years: 3, skipped: [], endedIn: 2023, cells: [], total: { avgCents: 6667, perM2Cents: null } } }
  expect(nb(averageText(sold))).toBe('Mittel 2021 bis 2023 (3 Jahre; bis zur Archivierung 2023): 66,67 € je Jahr. Eine Obergrenze, keine Empfehlung für die Höhe einer Rücklage.')
  expect(averageText({ ...HISTORY, average: null })).toBe('Ein Mittel gibt es erst mit einem vollen Kalenderjahr.')
})

test('im Druck die Tabelle je Einheit nur mit den letzten Jahren, mit Satz', () => {
  const t = unitTable(HISTORY, 2)
  expect(t.years).toEqual([2025, 2026])
  expect(t.lines[0]?.cells).toHaveLength(2)
  expect(printedUnitNote(HISTORY, 2)).toBe('Je Einheit im Druck die Jahre ab 2025; alle Jahre stehen in der Tabelle je Jahr und in der CSV.')
  expect(printedUnitNote(HISTORY, 8)).toBe('')
})
