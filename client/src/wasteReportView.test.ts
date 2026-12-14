// Müllmeldung (#964): Adresse, Zähltag und Texte der Zellen.
import { expect, test } from 'vitest'
import { cellText, emptyMonthsText, wasteDayOptions, wasteHead, wasteReportPath } from './wasteReportView'
import type { WasteReport } from '../../shared/wasteReport.ts'

test('Zähltag: 1 bis 31, der Erste als Vorgabe benannt', () => {
  const o = wasteDayOptions()
  expect(o).toHaveLength(31)
  expect(o[0]).toEqual({ value: 1, label: '1. (Monatserster, Vorgabe)' })
  expect(o[14]?.label).toBe('15.')
  expect(o[30]?.label).toContain('letzte Tag')
})

test('Adresse: Vorgaben fallen weg, Abweichungen und CSV stehen darin', () => {
  expect(wasteReportPath('p1', { year: 2025, day: 1, includeSelf: true })).toBe('/api/waste-report?year=2025&property=p1')
  expect(wasteReportPath('p1', { year: 2025, day: 15, includeSelf: false }, 'csv')).toBe('/api/waste-report?year=2025&day=15&self=0&format=csv&property=p1')
})

test('Zellen: Zahl, bei 0 der Grund; leere Monate eines Eingangs', () => {
  expect(cellText({ persons: 3, status: 'occupied' })).toBe('3')
  expect(cellText({ persons: 0, status: 'vacant' })).toBe('0 frei')
  expect(cellText({ persons: 2, status: 'self' })).toBe('2 selbst')
  expect(cellText({ persons: 0, status: 'selfExcluded' })).toBe('0 selbst, nicht gezählt')
  expect(cellText({ persons: 0, status: 'notDwelling' })).toBe('keine Wohnung')
  expect(emptyMonthsText(Array(12).fill(false))).toBeNull()
  expect(emptyMonthsText([false, true, true, ...Array(9).fill(false)])).toBe('Ganz leer: Feb, Mär')
  expect(emptyMonthsText(Array(12).fill(true))).toBe('Ganz leer im ganzen Jahr')
})

test('Kopf des Blatts', () => {
  const r: WasteReport = { propertyId: 'p1', propertyName: 'Lindenweg', year: 2025, countDay: 15, includeSelf: false, days: [], groups: [], sums: [], personMonths: 0 }
  expect(wasteHead(r, '2026-01-05')).toEqual([
    { label: 'Objekt', value: 'Lindenweg' },
    { label: 'Jahr', value: '2025' },
    { label: 'Gezählt am', value: '15. jedes Monats' },
    { label: 'Selbst genutzte Wohnungen', value: 'nicht gezählt' },
    { label: 'Erstellt am', value: '05.01.2026' },
  ])
})
