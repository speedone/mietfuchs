// Müllmeldung (#964): Adresse, Zähltag und Texte der Zellen.
import { expect, test } from 'vitest'
import { cellText, emptyMonthsText, shownMonths, WASTE_SHORT_NOTE, WASTE_SHORT_SUMS_NOTE, wasteBlocks, wasteDayOptions, wasteFacts, wasteIssues, wasteMissing, wasteOmitted, wasteOmittedElsewhere, wastePrint, wasteReportPath } from './wasteReportView'
import type { WasteReport } from '../../shared/wasteReport.ts'
import { wasteReportsCsv } from '../../shared/wasteReportCsv.ts'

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

// #1251: Kurzfassung. Je Eingang der erste und der letzte gezählte Monat und jeder, in dem sich an einer Einheit etwas ändert
const cellsOf = (persons: readonly number[]) => persons.map((n) => ({ persons: n, status: n > 0 ? 'occupied' as const : 'vacant' as const }))
const waste = (groups: Record<string, readonly (readonly number[])[]>, patch: Partial<WasteReport> = {}): WasteReport => {
  const sumOf = (rows: readonly (readonly number[])[]) => Array.from({ length: 12 }, (_, i) => rows.reduce((a, r) => a + (r[i] ?? 0), 0))
  const total = (sums: readonly number[]) => sums.reduce((a, n) => a + n, 0)
  const all = sumOf(Object.values(groups).flat())
  return {
    propertyId: 'p', propertyName: 'x', year: 2025, countDay: 1, includeSelf: true, days: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}-01`), sums: all, personMonths: total(all),
    groups: Object.entries(groups).map(([address, rows]) => ({ address, sums: sumOf(rows), empty: sumOf(rows).map((n) => n === 0), personMonths: total(sumOf(rows)), rows: rows.map((r, k) => ({ unitId: `${address}${k}`, unitName: `W${k + 1}`, cells: cellsOf(r), personMonths: total(r) })) })),
    ...patch,
  }
}
const year = (...spans: [number, number][]): number[] => spans.flatMap(([n, persons]) => Array<number>(n).fill(persons))
const monthsShown = (r: WasteReport, group = 0) => shownMonths(r, r.groups[group]?.rows ?? []).map((m) => [m.label, m.until])

test('Kurzfassung: Monate mit Änderung je Eingang, dazu der erste und der letzte; dazwischen „unverändert bis …“', () => {
  // W1 bleibt gleich, W2 wechselt im März und Oktober: Die Monate gelten für den ganzen Eingang
  const r = waste({ 'Weg 1': [year([12, 2]), year([2, 1], [7, 0], [3, 4])], 'Weg 3': [year([12, 3])] })
  expect(monthsShown(r)).toEqual([['Jan', 'Feb'], ['Mär', 'Sep'], ['Okt', 'Nov'], ['Dez', null]])
  expect(monthsShown(r, 1)).toEqual([['Jan', 'Nov'], ['Dez', null]])
  // Jeden Monat anders: alle zwölf, nirgends ein Vermerk
  expect(monthsShown(waste({ a: [Array.from({ length: 12 }, (_, i) => i + 1)] })).map((m) => m[1])).toEqual(Array(12).fill(null))
  // Zwei Einheiten tauschen: Die Summe bleibt gleich, die Meldung ist trotzdem eine andere
  expect(monthsShown(waste({ a: [year([6, 1], [6, 2]), year([6, 2], [6, 1])] }))).toEqual([['Jan', 'Jun'], ['Jul', 'Nov'], ['Dez', null]])
})

test('Kurzfassung: Auch der Grund einer 0 und eine Überschneidung sind eine Änderung', () => {
  const r = waste({ a: [year([12, 0])] })
  const row = r.groups[0]?.rows[0]
  if (!row) throw new Error('Zeile fehlt')
  row.cells = row.cells.map((c, i) => (i === 4 ? { persons: 0, status: 'personsMissing' as const } : c))
  expect(monthsShown(r)).toEqual([['Jan', 'Apr'], ['Mai', null], ['Jun', 'Nov'], ['Dez', null]])
  row.cells = cellsOf(year([12, 2])).map((c, i) => (i === 11 ? { ...c, overlap: true as const } : c))
  expect(monthsShown(r)).toEqual([['Jan', 'Nov'], ['Dez', null]])
})

test('Kurzfassung: Nicht gezählte Monate fehlen, der erste und der letzte sind die des gezählten Zeitraums', () => {
  const r = waste({ a: [year([3, 0], [9, 2])] }, { counted: { from: '2025-04-01', to: '2025-10-31' } })
  expect(monthsShown(r)).toEqual([['Apr', 'Sep'], ['Okt', null]])
  expect(monthsShown({ ...r, counted: { from: '2025-04-01', to: '2025-04-30' } })).toEqual([['Apr', null]])
})

test('Tabellen: ganz eine mit zwölf Monaten; kurz je Eingang eine mit ihren Monaten, zuletzt die Summen aller Eingänge', () => {
  const r = waste({ 'Weg 1': [year([5, 2], [7, 3])], 'Weg 3': [year([8, 1], [4, 0])] })
  const full = wasteBlocks(r, false)
  expect(full.map((b) => [b.groups.length, b.months.length, b.months.some((m) => m.until !== null), b.total])).toEqual([[2, 12, false, true]])
  const short = wasteBlocks(r, true)
  expect(short.map((b) => [b.groups.map((g) => g.address), b.entrances.map((g) => g.address), b.months.map((m) => m.label), b.total])).toEqual([
    [['Weg 1'], [], ['Jan', 'Jun', 'Dez'], false], [['Weg 3'], [], ['Jan', 'Sep', 'Dez'], false], [[], ['Weg 1', 'Weg 3'], ['Jan', 'Jun', 'Sep', 'Dez'], true],
  ])
  // Ein Eingang: seine Summe und die gesamte in einer Tabelle, wie in der ganzen Fassung
  expect(wasteBlocks(waste({ a: [year([12, 2])] }), true).map((b) => [b.groups.length, b.entrances.length, b.total])).toEqual([[1, 0, true]])
})

test('Blatt der Kurzfassung: je Eingang eigene Spalten, Personenmonate über alle Monate, Hinweise unverändert', () => {
  const r = waste({ 'Weg 1': [year([5, 2], [7, 3])], 'Weg 3': [year([8, 1], [4, 0])] }, { omitted: ['Garage 1'] })
  const parts = [{ id: 'a', name: 'Haus A', report: r }]
  const full = wastePrint(parts, false, 2025, [])
  const sheet = wastePrint(parts, false, 2025, [], 1, true)
  const title = 'Haus A · Müllmeldung 2025 · Zähltag 1.'
  expect(sheet.sections?.map((s) => [s.title, s.ownPage === true, s.headed === true])).toEqual([[title, true, false], [title, false, true], [title, false, true]])
  expect(sheet.sections?.[0]?.columns?.map((c) => c.label)).toEqual(['Einheit', 'Jan, unverändert bis Mai', 'Jun, unverändert bis Nov', 'Dez', 'Personen\u00admonate'])
  expect(sheet.sections?.[0]?.groups).toEqual([{ head: 'Eingang Weg 1', rows: [['W1', '2', '3', '3', '31']], foot: ['Summe Eingang', '2', '3', '3', '31'] }])
  expect(sheet.sections?.[1]?.groups[0]?.head).toBe('Eingang Weg 3 · Keine Bewohner: Sep, Okt, Nov, Dez')
  expect(sheet.sections?.[2]?.columns?.[0]?.label).toBe('Eingang')
  expect(sheet.sections?.[2]?.groups).toEqual([{ head: 'Alle Eingänge', rows: [['Weg 1', '2', '3', '3', '3', '31'], ['Weg 3', '1', '1', '0', '0', '8']], foot: ['Summe gesamt', '3', '4', '3', '3', '39'] }])
  // Die Hinweise stehen einmal je Objekt, dieselben wie in der ganzen Fassung
  expect(sheet.sections?.map((s) => s.notes?.length ?? 0)).toEqual([0, 0, 1])
  expect(sheet.sections?.[2]?.notes).toEqual(full.sections?.[0]?.notes)
  expect(sheet.notes).toEqual([WASTE_SHORT_NOTE, ...(full.notes ?? [])])
  expect(full.sections?.[0]?.columns).toBeUndefined()
  expect(wasteFacts({ day: 1, includeSelf: true, short: true }).at(-1)).toEqual({ label: 'Umfang', value: 'nur Monate mit Änderung, dazu der erste und der letzte' })
})

// #1392: nur Summen, ohne Zeilen der Einheiten
test('Nur Summen: zwei Eingänge und die Summe gesamt in einer Tabelle, dieselben Zahlen, keine Einheit', () => {
  const r = waste({ 'Weg 1': [year([5, 2], [7, 3]), year([12, 1])], 'Weg 3': [year([8, 1], [4, 0])] }, { omitted: ['Garage 1'] })
  const sheet = wastePrint([{ id: 'a', name: 'Haus A', report: r }], false, 2025, [], 1, false, true)
  expect(sheet.sections).toHaveLength(1)
  expect(sheet.sections?.[0]?.title).toBe('Haus A · Müllmeldung 2025 · Zähltag 1.')
  expect(sheet.sections?.[0]?.columns?.map((c) => c.label)).toEqual(['Eingang', 'Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez', 'Personen\u00admonate'])
  const texts = (...spans: [number, number][]) => year(...spans).map(String)
  expect(sheet.sections?.[0]?.groups).toEqual([{
    head: null, rows: [['Weg 1', ...texts([5, 3], [7, 4]), '43'], ['Weg 3', ...texts([8, 1], [4, 0]), '8']], foot: ['Summe gesamt', ...texts([5, 4], [3, 5], [4, 4]), '51'],
  }])
  // „Keine Bewohner“ wie in der ganzen Ansicht und in der Datei
  expect(sheet.sections?.[0]?.notes).toEqual(['Eingang Weg 3 · Keine Bewohner: Sep, Okt, Nov, Dez'])
})

test('Nur Summen: Ein Eingang ist eine Zeile, die Summe gesamt stünde doppelt da', () => {
  const r = waste({ 'Weg 1': [year([12, 2])] })
  const [block] = wasteBlocks(r, false, true)
  expect([block?.head, block?.groups.length, block?.entrances.length, block?.total]).toEqual(['Eingang Weg 1', 0, 0, true])
  expect(wastePrint([{ id: 'a', name: 'Haus A', report: r }], false, 2025, [], 1, false, true).sections?.[0]?.groups).toEqual([{ head: 'Eingang Weg 1', rows: [], foot: ['Summe gesamt', ...Array(12).fill('2'), '24'] }])
  expect(wastePrint([{ id: 'a', name: 'Haus A', report: r }], false, 2025, [], 1, false, true).sections?.[0]?.columns?.[0]?.label).toBe('Eingang')
  expect(wasteReportsCsv([{ property: 'Haus A', report: r }], false, true).split('\r\n').slice(1)).toEqual(['Weg 1;Summe gesamt;2;2;2;2;2;2;2;2;2;2;2;2;24;', ''])
})

test('Nur Summen als Kurzfassung: Ein Tausch im Eingang ist keine Änderung, einer zwischen zwei Eingängen schon', () => {
  const labels = (r: WasteReport) => wasteBlocks(r, true, true).map((b) => b.months.map((m) => [m.label, m.until]))
  expect(labels(waste({ a: [year([6, 1], [6, 2]), year([6, 2], [6, 1])] }))).toEqual([[['Jan', 'Nov'], ['Dez', null]]])
  // Die Summe gesamt bleibt gleich, die der Eingänge nicht
  const r = waste({ a: [year([6, 1], [6, 2])], b: [year([6, 2], [6, 1])] })
  expect(labels(r)).toEqual([[['Jan', 'Jun'], ['Jul', 'Nov'], ['Dez', null]]])
  expect(labels(waste({ a: [year([3, 0], [9, 2])] }, { counted: { from: '2025-04-01', to: '2025-10-31' } }))).toEqual([[['Apr', 'Sep'], ['Okt', null]]])
  const sheet = wastePrint([{ id: 'a', name: 'Haus A', report: r }], false, 2025, [], 1, true, true)
  expect(sheet.notes?.[0]).toBe(WASTE_SHORT_SUMS_NOTE)
  expect(sheet.notes?.[0]).not.toContain('Einheit')
})

test('Nur Summen: Hinweise stehen ohne Namen auf dem Blatt, weggelassene Einheiten gar nicht', () => {
  const r = waste({ 'Weg 1': [year([12, 2])] }, { counted: { from: '2025-01-01', to: '2025-06-30' }, omitted: ['Garage 1'] })
  const row = r.groups[0]?.rows[0]
  if (!row) throw new Error('Zeile fehlt')
  row.missingStart = true
  const parts = [{ id: 'a', name: 'Haus A', report: r }, { id: 'b', name: 'Hof', report: { ...r, groups: [] } }]
  expect(wasteIssues(r)).toHaveLength(1)
  const sheet = wastePrint(parts, true, 2025, [], 2, false, true)
  expect(sheet.sections?.[0]?.notes).toEqual(['Gezählt ist nur vom 01.01.2025 bis 30.06.2025 (Eigentumsübergang oder Archivierung).', 'Eingang Weg 1: Bei mindestens einem Mietverhältnis fehlt das Einzugsdatum; es zählt in jedem Monat bis zum Auszug.'])
  expect(sheet.notes?.[0]).toBe('Ohne Wohnung und deshalb nicht dabei: Hof.')
  expect(JSON.stringify(sheet)).not.toMatch(/W1|Garage/)
  expect(wasteReportsCsv(parts.slice(0, 1).map((p) => ({ property: p.name, report: p.report })), true, true)).toMatch(/\r\nWeg 1;Summe gesamt;2;2;2;2;2;2;;;;;;;24;"bei mindestens einem Mietverhältnis fehlt das Einzugsdatum; nicht gezählt \([^;]*\): 07\.2025 bis 12\.2025";Haus A\r\n$/)
  expect(wasteFacts({ day: 1, includeSelf: true, sums: true }).at(-1)).toEqual({ label: 'Umfang', value: 'nur Summen, ohne einzelne Wohnungen' })
  expect(wasteFacts({ day: 1, includeSelf: true, short: true, sums: true }).at(-1)).toEqual({ label: 'Umfang', value: 'nur Summen, ohne einzelne Wohnungen; nur Monate mit geänderter Summe, dazu der erste und der letzte' })
})

// Durchsicht #1392 M1: Eine 0 aus fehlender Personenzahl läse sich sonst beim Entsorger als leer
test('Nur Summen: fehlende Personenzahl und Überschneidung stehen je Eingang neutral auf Blatt und Datei, auch bei einer Wohnung je Eingang', () => {
  const r = waste({ 'Weg 1': [year([12, 2])], 'Weg 3': [year([12, 0])] })
  const [a, b] = r.groups.map((g) => g.rows[0])
  if (!a || !b) throw new Error('Zeile fehlt')
  a.cells = a.cells.map((c, i) => (i === 8 ? { ...c, overlap: true as const } : c))
  b.cells = b.cells.map((c, i) => (i < 4 || i === 11 ? { persons: 0, status: 'personsMissing' as const } : c))
  const third = r.groups[1]
  if (third) third.empty = b.cells.map((c) => c.status === 'vacant')
  for (const short of [false, true]) {
    const sheet = wastePrint([{ id: 'a', name: 'Haus A', report: r }], false, 2025, [], 1, short, true)
    expect(sheet.sections?.[0]?.notes).toEqual([
      'Eingang Weg 3 · Keine Bewohner: Mai, Jun, Jul, Aug, Sep, Okt, Nov',
      'Eingang Weg 1: In mindestens einer Wohnung überschneiden sich zwei Mietverhältnisse (Sep); gezählt sind beide.',
      'Eingang Weg 3: Für mindestens eine vermietete Wohnung fehlt die Personenzahl (Jan bis Apr, Dez); sie zählt hier 0.',
    ])
    expect(JSON.stringify(sheet)).not.toContain('W1')
  }
  const lines = wasteReportsCsv([{ property: 'Haus A', report: r }], false, true).trimEnd().split('\r\n').slice(1).map((l) => l.split(';').slice(15).join(';'))
  const missing = 'bei mindestens einer vermieteten Wohnung fehlt die Personenzahl, sie zählt 0: 01.2025 bis 04.2025, 12.2025'
  const overlap = 'bei mindestens einer Wohnung überschneiden sich Mietverhältnisse, gezählt sind beide: 09.2025'
  expect(lines).toEqual([overlap, `"keine Bewohner: 05.2025 bis 11.2025; ${missing}"`, `"${overlap}; ${missing}"`])
})
