// Miete im Verlauf (#1107): Zeilen, Abstand und Diagramm aus der Antwort des Servers, ohne DOM.
import { expect, test } from 'vitest'
import { averageTable, columnHead, columnLabel, cutYears, lastChangeText, narrowUnits, printedNote, printedReport, rentHistoryChart, rentHistoryPath, rentHistoryPrint, rentHistoryView, spreadLines, sumAt, unitLines, type RentPart } from './rentHistoryView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'
import { REPORT_SOURCES } from './reportSources'
import { spreadsOf, type RentHistoryCell, type RentHistoryReport } from '../../shared/rentHistory.ts'
import { rentHistoriesCsv } from '../../shared/rentHistoryCsv.ts'
import frozenRaw from './testing/periodCsv.json?raw'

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
  expect(REPORT.columns.map(columnLabel)).toEqual(['01.01.2025', '01.01.2026', 'heute'])
  expect(lastChangeText(REPORT.units[0]?.lastChange ?? null)).toBe('Staffel ab 01.07.2025')
  expect(lastChangeText({ on: '2024-03-15', kind: 'newTenancy' })).toBe('Neuvermietung am 15.03.2024')
  expect(lastChangeText(null)).toBe('-')
})

test('Zeilen: Lücke ist ein Strich, Inklusivmiete und fehlende Stufe benannt', () => {
  const [eg, room] = unitLines(REPORT)
  expect(eg?.name).toBe('EG')
  expect(plain(eg?.area ?? '')).toBe('62,5 m²')
  expect(eg?.cells.map((c) => plain(`${c.rent}|${c.perM2}`))).toEqual(['550,00 €|8,80 €/m²', '-|', '600,00 €|9,60 €/m²'])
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

test('Abstand je m²: niedrigste bis höchste und der Unterschied, sonst ein Strich', () => {
  expect(spreadLines(REPORT).map((l) => ({ label: l.label, cells: l.cells.map((c) => plain(`${c.spread}|${c.range}`)) }))).toEqual([
    { label: 'Abstand je m² (Wohnungen)', cells: ['-|', '-|', '1,42 €/m²|9,60 bis 11,02 €/m²'] },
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
  const report = printedReport(long)
  expect(report.columns.map((c) => c.day.slice(0, 4))).toEqual(['2022', '2023', '2024', '2025', '2026', '2026'])
  expect(report.units[0]?.cells[0]?.rentCents).toBe(50007)
  expect(report.spreads[0]?.cells).toHaveLength(6)
  expect(printedNote(long.columns)).toBe('Im Druck die letzten fünf Jahre; die übrigen stehen in der Ansicht und in der CSV-Datei.')
  expect([printedReport(REPORT), printedNote(REPORT.columns)]).toEqual([REPORT, ''])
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
  const notes = (report: RentHistoryReport) => rentHistoryView([{ id: 'p', name: 'p', report, ownedFrom: null }], EMPTY_REPORT_FILTER, null, false).notes
  expect(notes(archived)).toContain('Das Objekt ist archiviert: Die letzte Spalte zeigt den Stand am Tag des Übergangs, 30.06.2026.')
  expect(notes(REPORT).join(' ')).toMatch(/in einem Monat mit Ein- oder Auszug rechnet das Mietkonto sie anteilig nach Tagen/)
})

// ---------- Leiste (#1144) ----------

const area = (from: string): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ranges: { area: { from, to: '' } } })
const cell = (rentCents: number, areaM2: number, more: Partial<RentHistoryCell> = {}): RentHistoryCell => ({ tenancyId: 't', tenantName: 'Mieter', rentCents, perM2Cents: Math.floor((rentCents * 100) / (areaM2 * 100)), inclusive: false, withParking: false, garageLike: false, inSpread: true, ...more })
const COLUMNS = [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-12-21', today: true }]
const part = (name: string, flats: [string, number, number][], more: Partial<RentHistoryReport> = {}, ownedFrom: string | null = null): RentPart => {
  const columns = more.columns ?? COLUMNS
  const units = flats.map(([unitName, areaM2, rent]) => ({ unitId: unitName, unitName, room: false, areaM2, cells: columns.map(() => cell(rent, areaM2)), lastChange: { on: '2025-07-01', kind: 'staggered' as const } }))
  return { id: name, name, ownedFrom, report: { propertyId: name, propertyName: name, today: '2026-12-21', archivedOn: null, notResidential: 0, columns, units, spreads: spreadsOf(units, columns.length), ...more } }
}
const SMALL = part('Klein', [['EG', 20, 40000]])
const BIG = part('Groß', [['EG', 100, 80000], ['OG', 80, 80000]])

test('Durchschnitt über Objekte: Summe der Kaltmieten durch Summe der Flächen, nie das Mittel der Werte je m²', () => {
  const v = rentHistoryView([SMALL, BIG], EMPTY_REPORT_FILTER, null, true)
  expect(v.averages?.lines.map((l) => [l.name, ...(l.cells[2] ?? []).map(plain)])).toEqual([['Klein', '20,00 €/m²', '1 Wohnung'], ['Groß', '8,88 €/m²', '2 Wohnungen']])
  // 2.000 € auf 200 m²; das Mittel aus 20,00 und 8,88 wäre 14,44
  expect(v.averages?.foot.map((l) => [l.name, ...(l.cells[2] ?? []).map(plain)])).toEqual([['Zusammen', '10,00 €/m²', '3 Wohnungen']])
  expect(v.chart?.series.map((s) => [s.label, s.values[2]])).toEqual([['Klein', 2000], ['Groß', 888]])
  expect(v.blocks.map((b) => plain(b.latest))).toEqual(['Durchschnitt heute: 20,00 €/m²', 'Durchschnitt heute: 8,88 €/m²'])
})

test('Zimmer und Wohnungen getrennt; Inklusivmieten zählen nicht im Durchschnitt', () => {
  const mixed = part('Hof', [['EG', 50, 50000], ['OG', 50, 90000]])
  const units = mixed.report.units.map((u, i) => (i === 0 ? u : { ...u, cells: u.cells.map((c) => c && { ...c, inclusive: true, inSpread: false }) }))
  const room = { ...units[0] ?? expect.fail('leer'), unitId: 'z', unitName: 'Zimmer', room: true, areaM2: 10, cells: COLUMNS.map(() => cell(30000, 10)) }
  const t = averageTable([{ ...mixed, report: { ...mixed.report, units: [...units, room] } }])
  expect(t.lines.map((l) => [l.name, ...(l.cells[0] ?? []).map(plain)])).toEqual([['Hof (Wohnungen)', '10,00 €/m²', '1 Wohnung'], ['Hof (Zimmer)', '30,00 €/m²', '1 Zimmer']])
  const onlyRooms = { ...mixed, report: { ...mixed.report, units: [room] } }
  expect(rentHistoryView([onlyRooms, BIG], EMPTY_REPORT_FILTER, null, true).blocks.map((b) => plain(b.latest))).toEqual(['Durchschnitt der Zimmer heute: 30,00 €/m²', 'Durchschnitt heute: 8,88 €/m²'])
})

test('Wohnfläche: Der Abstand entsteht aus den gezeigten Wohnungen, der Rest ist gezählt', () => {
  const v = rentHistoryView([BIG], area('90'), null, false)
  expect(v.table.lines.map((l) => l.name)).toEqual(['EG'])
  expect(v.table.spreads[0]?.cells.map((c) => c.spread)).toEqual(['-', '-', '-'])
  expect(v.gaps).toEqual(['Nicht enthalten: 1 Wohnung oder Zimmer, die der Filter weglässt.'])
  expect(rentHistoryView([BIG], area('200'), null, false).empty).toBe(true)
  expect(rentHistoryView([SMALL, BIG], area('90'), null, false).gaps[1]).toBe('Ohne passende Wohnung: Klein.')
})

test('Jahre: heute gehört zu seinem Jahr; ohne heute keine letzte Änderung', () => {
  const v = (from: number, to: number) => rentHistoryView([BIG], EMPTY_REPORT_FILTER, { from, to }, false)
  expect([v(2026, 2026).table.columns.map((c) => c.head), v(2026, 2026).table.change]).toEqual([['2026', 'heute'], true])
  expect([v(2025, 2025).table.columns.map((c) => c.head), v(2025, 2025).table.change]).toEqual([['2025'], false])
})

test('archiviert neben anderen: kein Stand heute und genannt; der Tag des Übergangs bleibt im Block', () => {
  const gone = part('Alt', [['EG', 50, 50000]], { archivedOn: '2026-06-30', columns: [{ day: '2025-01-01', today: false }, { day: '2026-01-01', today: false }, { day: '2026-06-30', today: true, archived: true }] })
  const v = rentHistoryView([gone, BIG], EMPTY_REPORT_FILTER, null, true)
  expect(v.averages?.columns.map((c) => c.head)).toEqual(['2025', '2026', 'heute'])
  expect(v.averages?.lines[0]?.cells[2]).toEqual(['-'])
  expect(plain(v.averages?.foot[0]?.cells[2]?.[1] ?? '')).toBe('2 Wohnungen')
  expect(v.remarks).toContain('Archiviert und deshalb ohne Stand heute: Alt (30.06.2026).')
  expect(rentHistoryPrint(rentHistoryView([{ ...gone, report: cutYears(gone.report, { from: 2025, to: 2025 }) }, BIG], EMPTY_REPORT_FILTER, null, true), 'Alle', []).sections?.[1]?.title).toBe('Alt · Kaltmiete je Wohnung · 2025')
  expect(v.blocks[0]?.table.columns.map((c) => c.head)).toEqual(['2025', '2026', '30.06.2026'])
  const flat = rentHistoryView([gone, BIG], EMPTY_REPORT_FILTER, null, false)
  expect([flat.table.lines[0]?.name, flat.table.lines[0]?.cells[2]?.rent, flat.table.lines[0]?.lastChange]).toEqual(['Alt · EG', '-', '-'])
})

test('Eigentumsübergang: Mieten davor bleiben und sind als die des vorigen Eigentümers benannt', () => {
  const bought = { ...SMALL, ownedFrom: '2025-07-01' }
  const text = 'Vor dem Eigentumsübergang am 01.07.2025 sind es die Mieten des vorigen Eigentümers.'
  // In `remarks`: Bildschirm und Blatt; die Meldung zur Datei nennt nur, was in ihr fehlt
  expect(rentHistoryView([bought], EMPTY_REPORT_FILTER, null, false)).toMatchObject({ gaps: [], remarks: [text] })
  expect(rentHistoryView([bought], EMPTY_REPORT_FILTER, { from: 2026, to: 2026 }, false).remarks).toEqual([])
  // Auch gruppiert oben, denn ab fünf Objekten sind die Abschnitte zu; ihre Zeile zählt ihn
  const grouped = rentHistoryView([bought, BIG], EMPTY_REPORT_FILTER, null, true)
  const all = 'Vor dem Eigentumsübergang sind es die Mieten des vorigen Eigentümers: Klein (01.07.2025).'
  expect(grouped.remarks).toContain(all)
  expect(grouped.blocks.map((b) => [b.notes, b.hints])).toEqual([[[text], 1], [[], 0]])
  expect(rentHistoryView([bought, BIG], EMPTY_REPORT_FILTER, null, false).remarks).toContain(all)
})

test('Durchschnitt über Objekte: zählt am Stichtag eine andere Menge als davor, ist es genannt', () => {
  const moved = { ...BIG, report: { ...BIG.report, units: BIG.report.units.map((u, i) => (i === 0 ? { ...u, cells: [u.cells[0] ?? null, null, u.cells[2] ?? null] } : u)) } }
  const text = 'Nicht dieselben Wohnungen wie am Stichtag davor: 2026, heute. Der Durchschnitt ändert sich dort auch ohne geänderte Miete.'
  const v = rentHistoryView([SMALL, moved], EMPTY_REPORT_FILTER, null, true)
  // Unter der Tabelle, nicht im Text darüber
  expect(v.remarks).toContain(text)
  expect(rentHistoryPrint(v, 'Alle', []).sections?.[0]?.notes).toContain(text)
  expect(rentHistoryView([SMALL, BIG], EMPTY_REPORT_FILTER, null, true).remarks.join(' ')).not.toContain('Nicht dieselben')
  // Ohne Durchschnitt kein Satz
  expect(rentHistoryView([moved], EMPTY_REPORT_FILTER, null, true).remarks.join(' ')).not.toContain('Nicht dieselben')
})

test('je m²: mit der heutigen Fläche, so gesagt', () => {
  expect(rentHistoryView([BIG], EMPTY_REPORT_FILTER, null, false).notes.join(' ')).toContain('Je m² mit der heutigen Fläche der Wohnung.')
})

test('nur ein vergangenes Jahr: kein Satz zu heute', () => {
  const past = { from: 2025, to: 2025 }
  const gone = part('Alt', [['EG', 50, 50000]], { archivedOn: '2025-06-30', columns: [{ day: '2025-01-01', today: false }, { day: '2025-06-30', today: true, archived: true }] })
  const v = rentHistoryView([gone, BIG], EMPTY_REPORT_FILTER, past, true)
  expect([v.now, v.remarks]).toEqual([false, []])
  expect(rentHistoryView([gone, BIG], EMPTY_REPORT_FILTER, past, false).remarks[0]).toBe('Archiviert: Alt (30.06.2025). Der Stand an diesem Tag steht nach Objekt gruppiert und in der CSV-Datei.')
  expect(rentHistoryView([gone, BIG], EMPTY_REPORT_FILTER, null, true).now).toBe(true)
  const counts = (range: { from: number; to: number } | null) => REPORT_SOURCES.rentHistory.countsText?.(range)
  expect([counts(null), counts({ from: 2000, to: 2001 })]).toEqual(['Zählt je Jahr den Stand am 1. Januar, dazu heute.', 'Zählt je Jahr den Stand am 1. Januar.'])
})

test('Blatt: jede Tabelle nennt Objekt, Inhalt und Jahre; Datei mit Spalte Objekt', () => {
  const v = rentHistoryView([SMALL, BIG], EMPTY_REPORT_FILTER, null, true)
  expect(rentHistoryPrint(v, 'Alle Objekte', []).sections?.map((s) => [s.title, s.headed, s.ownPage])).toEqual([
    ['Alle Objekte · Durchschnittliche Kaltmiete je m² · 2025 bis 2026', true, undefined], ['Klein · Kaltmiete je Wohnung · 2025 bis 2026', true, true], ['Groß · Kaltmiete je Wohnung · 2025 bis 2026', true, true],
  ])
  const lines = rentHistoriesCsv(v.parts.map((p) => ({ property: p.name, report: p.report })), true).trim().split('\r\n')
  expect(new Set(lines.map((l) => l.split(';').at(-1)))).toEqual(new Set(['Objekt', 'Klein', 'Groß']))
})

test('Invariante: ohne Filter unverändert; Flächen zerlegen die Wohnungen, Objekte ergeben zusammen die Summe', () => {
  const frozen = (JSON.parse(frozenRaw) as { rent: { report: RentHistoryReport }[] }).rent.map(({ report }, i): RentPart => ({ id: `o${i}`, name: `o${i}`, report, ownedFrom: null }))
  let counted = 0
  for (const p of frozen) {
    expect(narrowUnits(p.report, null)).toBe(p.report)
    expect(cutYears(p.report, null)).toBe(p.report)
    expect(narrowUnits(p.report, () => true)).toEqual(p.report)
  }
  for (const key of ['2024', '2025', '2026', 'today']) for (const room of [false, true]) {
    const all = sumAt(frozen, key, room)
    counted += all.count
    const by = (list: RentPart[][]) => list.map((l) => sumAt(l, key, room)).reduce((a, s) => ({ rentCents: a.rentCents + s.rentCents, hundredthsM2: a.hundredthsM2 + s.hundredthsM2, count: a.count + s.count }))
    expect(by(frozen.map((p) => [p]))).toEqual(all)
    expect(by([true, false].map((big) => frozen.map((p) => ({ ...p, report: narrowUnits(p.report, (u) => u.areaM2 >= 60 === big) }))))).toEqual(all)
  }
  expect(counted).toBeGreaterThan(0)
})
