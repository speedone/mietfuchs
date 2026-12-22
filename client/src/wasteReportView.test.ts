// Müllmeldung (#964): Adresse, Zähltag und Texte der Zellen.
import { expect, test } from 'vitest'
import { cellText, emptyMonthsText, wasteDayOptions, wasteFacts, wasteIssues, wastePrint, wasteReportPath } from './wasteReportView'
import type { WasteReport } from '../../shared/wasteReport.ts'

test('Zähltag: 1 bis 31, der Erste als Vorgabe benannt', () => {
  const o = wasteDayOptions()
  expect(o).toHaveLength(31)
  expect(o[0]).toEqual({ value: 1, label: '1. (Monatserster, Vorgabe)' })
  expect(o[14]?.label).toBe('15.')
  expect(o[30]?.label).toContain('letzte Tag')
})

test('Adresse: Vorgaben fallen weg, Abweichungen stehen darin', () => {
  expect(wasteReportPath('p1', { year: 2025, day: 1, includeSelf: true })).toBe('/api/waste-report?year=2025&property=p1')
  expect(wasteReportPath('p1', { year: 2025, day: 15, includeSelf: false })).toBe('/api/waste-report?year=2025&day=15&self=0&property=p1')
})

test('Zellen: Zahl, bei 0 der Grund; leere Monate eines Eingangs', () => {
  expect(cellText({ persons: 3, status: 'occupied' })).toBe('3')
  expect(cellText({ persons: 0, status: 'vacant' })).toBe('0 frei')
  expect(cellText({ persons: 2, status: 'self' })).toBe('2 selbst')
  expect(cellText({ persons: 0, status: 'selfExcluded' })).toBe('0 selbst, nicht gezählt')
  expect(cellText({ persons: 0, status: 'notDwelling' })).toBe('keine Wohnung')
  expect(emptyMonthsText(Array(12).fill(false))).toBeNull()
  expect(emptyMonthsText([false, true, true, ...Array(9).fill(false)])).toBe('Keine Bewohner: Feb, Mär')
  expect(emptyMonthsText(Array(12).fill(true))).toBe('Keine Bewohner im ganzen Jahr')
  // Durchsicht S1, S2
  expect(cellText({ persons: 0, status: 'personsMissing' })).toBe('Personenzahl fehlt')
  expect(cellText({ persons: 5, status: 'occupied', overlap: true })).toBe('5 (überschneidend)')
})

test('Angaben des Berichts im Kopf des Blatts', () => {
  expect(wasteFacts({ day: 15, includeSelf: false })).toEqual([{ label: 'Gezählt am', value: '15. jedes Monats' }, { label: 'Selbst genutzte Wohnungen', value: 'nicht gezählt' }])
  expect(wasteFacts({ day: 1, includeSelf: true })).toEqual([{ label: 'Gezählt am', value: 'Monatsersten' }, { label: 'Selbst genutzte Wohnungen', value: 'mitgezählt' }])
})

// #1144: mehrere Objekte auf einem Blatt, je Objekt ein Teil mit eigener Summe
test('Blatt: je Objekt ein Teil, je Eingang eine Gruppe mit Summe, zuletzt die Summe gesamt; keine Summe über alle', () => {
  const months = (n: number) => Array<number>(12).fill(n)
  const report = (persons: number): WasteReport => ({
    propertyId: 'p', propertyName: 'x', year: 2025, countDay: 1, includeSelf: true, days: [], sums: months(persons), personMonths: 12 * persons,
    groups: [{ address: 'Weg 1', rows: [{ unitId: 'u', unitName: 'EG', cells: months(persons).map((n) => ({ persons: n, status: 'occupied' as const })), personMonths: 12 * persons }], sums: months(persons), empty: Array<boolean>(12).fill(false), personMonths: 12 * persons }],
  })
  const parts = [{ id: 'a', name: 'Haus A', report: report(2) }, { id: 'b', name: 'Haus B', report: report(3) }]
  const sheet = wastePrint(parts, true, 2025, [])
  expect(sheet.sections?.map((x) => x.title)).toEqual(['Haus A', 'Haus B'])
  expect(sheet.sections?.[1]?.groups.map((g) => [g.head, g.rows.length, g.foot?.[0], g.foot?.at(-1)])).toEqual([['Eingang Weg 1', 1, 'Summe Eingang', '36'], [null, 0, 'Summe gesamt', '36']])
  expect(sheet.columns).toHaveLength(14)
  expect(sheet.notes?.[0]).toMatch(/^Jedes Objekt ist eine eigene Meldung/)
  expect(JSON.stringify(sheet)).not.toContain('"60"')
  expect(wastePrint(parts.slice(0, 1), false, 2025, []).sections?.[0]?.title).toBeNull()
})

test('Durchsicht S1, S2, K4: Hinweise im Fenster nennen Einheit und Monate', () => {
  const cell = (persons: number, status: 'occupied' | 'personsMissing' | 'vacant', overlap = false) => ({ persons, status, ...(overlap ? { overlap: true as const } : {}) })
  const r: WasteReport = {
    propertyId: 'p1', propertyName: 'Lindenweg', year: 2025, countDay: 1, includeSelf: true, days: [], sums: [], personMonths: 0,
    groups: [{
      address: 'Hof 1', sums: [], empty: [], personMonths: 0,
      rows: [
        { unitId: 'a', unitName: 'EG', personMonths: 0, cells: Array.from({ length: 12 }, (_, i) => (i === 8 ? cell(5, 'occupied', true) : cell(2, 'occupied'))) },
        { unitId: 'b', unitName: 'OG', personMonths: 0, cells: Array.from({ length: 12 }, (_, i) => (i < 2 ? cell(0, 'personsMissing') : cell(0, 'vacant'))), missingStart: true },
      ],
    }],
  }
  expect(wasteIssues(r)).toEqual([
    'EG: Zwei Mietverhältnisse überschneiden sich (Sep); gezählt sind beide. Prüfen Sie Auszug und Einzug in den Stammdaten.',
    'OG: Beim Mietverhältnis fehlt die Personenzahl (Jan, Feb); gezählt ist 0. Tragen Sie sie im Mietverhältnis ein.',
    'OG: Ein Mietverhältnis hat kein Einzugsdatum; es zählt in jedem Monat bis zum Auszug.',
  ])
  expect(wasteIssues({ ...r, groups: [] })).toEqual([])
})
