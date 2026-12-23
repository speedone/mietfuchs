// Müllmeldung (#964): Adresse, Zähltag und Texte der Zellen.
import { expect, test } from 'vitest'
import { cellText, emptyMonthsText, wasteDayOptions, wasteFacts, wasteIssues, wasteMissing, wasteOmitted, wasteOmittedElsewhere, wastePrint, wasteReportPath } from './wasteReportView'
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
  expect(sheet.sections?.map((x) => x.title)).toEqual(['Haus A · Müllmeldung 2025 · Zähltag 1.', 'Haus B · Müllmeldung 2025 · Zähltag 1.'])
  expect(sheet.sections?.[1]?.groups.map((g) => [g.head, g.rows.length, g.foot?.[0], g.foot?.at(-1)])).toEqual([['Eingang Weg 1', 1, 'Summe Eingang', '36'], [null, 0, 'Summe gesamt', '36']])
  expect(sheet.columns).toHaveLength(14)
  expect(sheet.notes?.[0]).toMatch(/^Jedes Objekt ist eine eigene Meldung/)
  expect(JSON.stringify(sheet)).not.toContain('"60"')
  // Auch ein einzelnes Objekt nennt sich, Jahr und Zähltag auf jeder Seite (Gegenprüfung #1144)
  expect(wastePrint(parts.slice(0, 1), false, 2025, []).sections?.[0]).toMatchObject({ title: 'Haus A · Müllmeldung 2025 · Zähltag 1.', ownPage: true })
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

// Durchsicht #1144 M1 und S5
test('Blatt über mehrere Objekte: je Objekt eine neue Seite mit seinem Namen im Tabellenkopf; was fehlt, steht mit Grund da', () => {
  const months = <T,>(v: T): T[] => Array.from({ length: 12 }, () => v)
  const base = { propertyId: 'p', propertyName: 'x', year: 2025, countDay: 1, includeSelf: true, days: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}-01`) }
  const cells = [...Array.from({ length: 6 }, () => ({ persons: 2, status: 'occupied' as const })), ...Array.from({ length: 6 }, () => ({ persons: 0, status: 'outside' as const }))]
  const half = { ...base, counted: { from: '2025-01-01', to: '2025-06-30' }, sums: cells.map((c) => c.persons), personMonths: 12, groups: [{ address: 'Weg 1', rows: [{ unitId: 'u', unitName: 'EG', cells, personMonths: 12 }], sums: cells.map((c) => c.persons), empty: months(false), personMonths: 12 }] } satisfies WasteReport
  const none = { ...base, groups: [], sums: months(0), personMonths: 0 }
  const parts = [{ id: 'a', name: 'Haus A', report: half }, { id: 'b', name: 'Haus B', report: { ...half, counted: undefined } }, { id: 'c', name: 'Verkauft', report: { ...none, counted: null } }, { id: 'd', name: 'Garagen', report: none }]
  expect(wasteMissing(parts, 2025, true)).toEqual(['Im Jahr 2025 nicht gezählt (vor dem Eigentumsübergang oder nach dem Archivieren): Verkauft.', 'Ohne Wohnung und deshalb nicht dabei: Garagen.'])
  expect(wasteMissing(parts.slice(2, 3), 2025, false)).toEqual(['Im Jahr 2025 zählt in diesem Objekt kein Monat (vor dem Eigentumsübergang oder nach dem Archivieren).'])
  const sheet = wastePrint(parts, true, 2025, [{ label: 'Objekte', value: 'alle 4' }, { label: 'Kalenderjahr', value: '2025' }])
  expect(sheet.facts).toEqual([{ label: 'Objekte', value: '2 von 4' }, { label: 'Kalenderjahr', value: '2025' }])
  expect(sheet.sections?.map((x) => [x.title, x.ownPage])).toEqual([['Haus A · Müllmeldung 2025 · Zähltag 1.', true], ['Haus B · Müllmeldung 2025 · Zähltag 1.', true]])
  expect(sheet.notes).toEqual(expect.arrayContaining(['Ohne Wohnung und deshalb nicht dabei: Garagen.']))
  expect(sheet.sections?.[0]?.groups[0]?.rows[0]?.slice(6, 9)).toEqual(['2', '-', '-'])
  expect(sheet.sections?.[0]?.groups[0]?.foot?.slice(6, 9)).toEqual(['2', '-', '-'])
  expect(sheet.sections?.[0]?.notes?.[0]).toBe('Gezählt ist nur vom 01.01.2025 bis 30.06.2025 (Eigentumsübergang oder Archivierung).')
})

// #1204: Was nur vermutet keine Wohnung ist (Art nicht gewählt), fehlt nicht still
test('Weggelassene Einheiten: ein Satz unter der Tabelle, auf dem Blatt am Objekt oder, ohne Wohnung, unter allem', () => {
  const one = 'Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: Garage 1. Ist das eine Wohnung, tragen Sie Fläche und Personenzahl ein.'
  expect(wasteOmitted({ omitted: ['Garage 1'] })).toBe(one)
  expect(wasteOmitted({ omitted: ['Garage 1', 'Garage 2'] })).toBe('Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: Garage 1, Garage 2. Ist eine davon eine Wohnung, tragen Sie dort Fläche und Personenzahl ein.')
  expect(wasteOmitted({})).toBeNull()
  const months = Array<number>(12).fill(2)
  const base = { propertyId: 'p', propertyName: 'x', year: 2025, countDay: 1, includeSelf: true, days: [], sums: months, personMonths: 24, omitted: ['Garage 1'] }
  const flat: WasteReport = { ...base, groups: [{ address: 'Weg 1', rows: [{ unitId: 'u', unitName: 'EG', cells: months.map((persons) => ({ persons, status: 'occupied' as const })), personMonths: 24 }], sums: months, empty: Array<boolean>(12).fill(false), personMonths: 24 }] }
  const parts = [{ id: 'a', name: 'Haus A', report: flat }, { id: 'b', name: 'Hof', report: { ...base, groups: [] } }]
  expect(wasteIssues(flat)).toEqual([])
  const sheet = wastePrint(parts, true, 2025, [])
  expect(sheet.sections?.[0]?.notes).toEqual([one])
  expect(sheet.notes?.slice(0, 2)).toEqual(['Ohne Wohnung und deshalb nicht dabei: Hof.', `Hof: ${one}`])
  expect(wasteOmittedElsewhere(parts.slice(1), false)).toEqual([one])
})
