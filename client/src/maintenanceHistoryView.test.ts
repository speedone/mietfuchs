// Bericht „Instandhaltung je Objekt“ (#1110): Texte, Zeilen und Diagramm aus der Antwort des Servers, ohne DOM; seit
// #1144 Filter, Jahre und mehrere Objekte: Jede Zahl ist eine Summe von Cent aus den Antworten.
import { expect, test } from 'vitest'
import { averageOf, type MaintenanceHistory, type MaintenanceYear } from '../../shared/maintenanceHistory.ts'
import { maintenanceHistoriesCsv, maintenanceHistoryCsv } from '../../shared/maintenanceHistoryCsv.ts'
import {
  averageText, breakdownLines, cappedText, cutYears, maintenanceChart, maintenancePath, maintenancePrint, maintenanceView, narrowHistory, printedUnitNote, sumYears, summaryCells, totalOf, unitTable, viewAverageText, yearCells,
  type MaintenancePart,
} from './maintenanceHistoryView'
import { EMPTY_REPORT_FILTER, type ReportFilter } from './reportFilter'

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

const ONE = [{ id: 'p1', name: 'Lindenweg', history: HISTORY }]
const part = (id: string, name: string, history: MaintenanceHistory = HISTORY): MaintenancePart => ({ id, name, history, units: [{ id: 'u1', kind: 'wohnung', areaM2: 80 }, { id: 'u2', kind: 'gewerbe', areaM2: 60 }] })
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })

test('Pfad je Objekt', () => {
  expect(maintenancePath('p1')).toBe('/api/maintenance-history?property=p1')
})

test('Diagramm: gerechnete Jahre, Wohnungen und ganzes Haus gestapelt', () => {
  expect(maintenanceChart(sumYears(ONE))).toEqual({
    categories: ['2024', '2026'],
    series: [{ key: 'units', label: 'Einer Wohnung zugeordnet', values: [80000, 0] }, { key: 'house', label: 'Ganzes Haus', values: [60000, 0] }],
  })
})

test('Zeilen je Jahr: Summe, je m², aus Arbeiten, Werbungskosten mit Grund; ein Jahr mit Fehler mit Strichen und Satz', () => {
  const years = sumYears(ONE)
  expect(years.map((y) => [y.year, ...yearCells(y).map(nb), nb(y.note)])).toEqual([
    [2024, '1.400,00 €', '10,00 €/m²', '800,00 €', '1.200,00 €', 'Werbungskosten 1.200,00 €: 200,00 € selbst genutzt.'],
    [2025, '-', '-', '-', '-', 'Nicht berechnet: Zahlungsdatum fehlt'],
    [2026, '0,00 €', '0,00 €/m²', '0,00 €', '0,00 €', ''],
  ])
})

test('Tabelle je Einheit: die gezeigten Jahre, Mittel und je m²', () => {
  const t = unitTable(ONE)
  expect(t.years).toEqual([2024, 2025, 2026])
  expect([...t.lines, t.sum].map((l) => l.name)).toEqual(['EG', 'OG', 'Ganzes Haus', 'Summe'])
  expect(t.lines[0]?.cells.map(nb)).toEqual(['800,00 €', '-', '0,00 €'])
  expect(nb(t.lines[0]?.avg ?? '')).toBe('800,00 €')
  expect(nb(t.lines[0]?.perM2 ?? '')).toBe('10,00 €/m²')
  expect(nb(t.sum.cells[0] ?? '')).toBe('1.400,00 €')
})

test('Aufschlüsselung: je Jahr die Arbeiten mit Positionen, ohne Arbeit, und Arbeiten ohne Betrag', () => {
  const b = breakdownLines(ONE)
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
  const t = unitTable(ONE, 2)
  expect(t.years).toEqual([2025, 2026])
  expect(t.lines[0]?.cells).toHaveLength(2)
  expect(printedUnitNote(ONE, 2)).toBe('Je Einheit im Druck die Jahre ab 2025; alle Jahre stehen in der Tabelle je Jahr und in der CSV.')
  expect(printedUnitNote(ONE, 8)).toBe('')
})

test('Mittel ab dem Eigentumsübergang, und nach Jahren gewählt aus den vollen Jahren darin', () => {
  expect(nb(averageText({ areaM2: 0, average: { fromYear: 2024, toYear: 2025, years: 2, skipped: [], endedIn: null, startedIn: 2024, cells: [], total: { avgCents: 100, perM2Cents: null } } }))).toContain('(2 Jahre; ab dem Eigentumsübergang 2024): 1,00 €')
  expect(cutYears(HISTORY, null)).toBe(HISTORY)
  expect(cutYears(HISTORY, { from: 2025, to: 2026 })).toMatchObject({ average: null, years: [{ year: 2025 }, { year: 2026 }] })
  expect(cutYears(HISTORY, { from: 2024, to: 2024 }).average).toMatchObject({ fromYear: 2024, toYear: 2024, years: 1, skipped: [], total: { avgCents: 140000 } })
})

test('Filter auf Einheiten: Das ganze Haus fällt heraus und ist beziffert, die Fläche ist die der gezeigten, Werbungskosten ein Strich', () => {
  const v = maintenanceView([part('p1', 'Lindenweg')], filter({ filters: ['usage:wohnung'] }), null, false)
  expect(v.parts[0]?.history.rows.map((r) => r.name)).toEqual(['EG'])
  expect(v.years.map((y) => yearCells(y).map(nb))).toEqual([['800,00 €', '10,00 €/m²', '800,00 €', '-'], ['-', '-', '-', '-'], ['0,00 €', '0,00 €/m²', '0,00 €', '-']])
  expect(v.average?.total).toEqual({ avgCents: 80000, perM2Cents: 1000 })
  expect(v.gaps.map(nb)).toEqual([
    'Nicht enthalten: 600,00 €, die der Filter weglässt, davon 600,00 € für das ganze Haus.',
    'Die Werbungskosten gibt es nur für das ganze Objekt, mit diesem Filter stehen sie deshalb nicht da.',
    'Nicht enthalten: 2 Arbeiten ohne Betrag an anderen Einheiten oder am ganzen Haus.',
  ])
  // Die Arbeit an der anderen Wohnung fällt mit weg
  expect(breakdownLines(v.parts).find((b) => b.year === 2026)?.lines).toEqual([])
})

test('Filter auf eine Kostenart, die es hier nicht gibt: keine Zahlen, der weggelassene Betrag und die Arbeiten ohne Betrag genannt', () => {
  const v = maintenanceView([part('p1', 'Lindenweg')], filter({ filters: ['cost:Grundsteuer'] }), null, false)
  expect(v.empty).toBe(true)
  expect(v.gaps.map(nb)).toEqual([
    'Nicht enthalten: 1.400,00 €, die der Filter weglässt, davon 600,00 € für das ganze Haus.',
    'Die Werbungskosten gibt es nur für das ganze Objekt, mit diesem Filter stehen sie deshalb nicht da.',
    'Arbeiten ohne Betrag gehören zu keiner Kostenart und fehlen mit diesem Filter.',
  ])
})

test('mehrere Objekte: ein Jahr ohne Zahlen in einem Objekt hat kein je m², ein Mittel nur bei gleichen Jahren, ein leeres Objekt ist genannt', () => {
  const later: MaintenanceHistory = { ...HISTORY, years: HISTORY.years.slice(2), average: null }
  const none: MaintenanceHistory = { ...HISTORY, years: [], average: null }
  const v = maintenanceView([part('p1', 'Lindenweg'), part('p2', 'Hafen', later), part('p3', 'Garagen', none)], EMPTY_REPORT_FILTER, null, true)
  expect(v.years.map((y) => [y.year, ...yearCells(y).slice(0, 2).map(nb), nb(y.note)])).toEqual([
    [2024, '1.400,00 €', '-', 'Werbungskosten 1.200,00 €: 200,00 € selbst genutzt.'],
    [2025, '-', '-', 'Nicht berechnet: Lindenweg: Zahlungsdatum fehlt'],
    [2026, '0,00 €', '0,00 €/m²', ''],
  ])
  expect(viewAverageText(v)).toMatch(/^Ein Mittel über alle Objekte gibt es nur, wenn überall dieselben Jahre zählen/)
  expect(v.gaps).toEqual(['Ohne Erhaltung und Arbeiten: Garagen.', 'Je m² steht nur in Jahren, in denen jedes Objekt Zahlen und eine Fläche hat.'])
  expect(v.perProperty.map((p) => [p.name, ...summaryCells(p).map(nb), p.note])).toEqual([
    ['Lindenweg', '140 m²', '1.400,00 €', '1.400,00 €', '10,00 €/m²', 'Ohne 2025: nicht berechnet. Mittel 2024 bis 2025.'],
    ['Hafen', '140 m²', '0,00 €', '-', '-', 'Ein Mittel gibt es erst mit einem vollen Kalenderjahr.'],
  ])
  expect([totalOf(v).name, ...summaryCells(totalOf(v)).map(nb)]).toEqual(['Summe über 2 Objekte', '280 m²', '1.400,00 €', '-', '-'])
  // Gleiche Jahre: das Mittel aus den addierten Jahren
  const same = maintenanceView([part('p1', 'Lindenweg'), part('p2', 'Hafen')], EMPTY_REPORT_FILTER, null, false)
  expect(same.average?.total).toEqual({ avgCents: 280000, perM2Cents: 1000 })
  // Ohne Gruppen steht das Objekt vor der Einheit
  expect(unitTable(same.parts).lines[0]?.name).toBe('Lindenweg · EG')
})

test('Blatt: jede Tabelle nennt im wiederholten Kopf Objekt und Inhalt; je Objekt eine neue Seite; was fehlt, steht unter der ersten Summe', () => {
  const parts = [part('p1', 'Lindenweg'), part('p2', 'Hafen')]
  const grouped = maintenancePrint(maintenanceView(parts, EMPTY_REPORT_FILTER, null, true), 'Alle Objekte', [], '')
  expect(grouped.sections?.every((s) => s.headed === true && s.title !== null)).toBe(true)
  expect(grouped.sections?.filter((s) => s.ownPage).map((s) => s.title)).toEqual(['Lindenweg · Instandhaltung je Kalenderjahr · 2024 bis 2026', 'Hafen · Instandhaltung je Kalenderjahr · 2024 bis 2026'])
  expect(grouped.sections?.map((s) => s.title).slice(0, 2)).toEqual(['Alle Objekte · Instandhaltung je Kalenderjahr · 2024 bis 2026', 'Summe je Objekt · 2024 bis 2026'])
  const one = maintenancePrint(maintenanceView([part('p1', 'Lindenweg')], filter({ filters: ['usage:wohnung'] }), null, false), 'Lindenweg', [], '')
  expect(one.sections?.map((s) => s.title)).toEqual(['Lindenweg · Instandhaltung je Kalenderjahr · 2024 bis 2026', 'Lindenweg · Instandhaltung je Einheit', 'Lindenweg · Arbeiten und Positionen 2024'])
  expect(nb(one.sections?.[0]?.notes?.[0] ?? '')).toMatch(/^Nicht enthalten: 600,00 €/)
})

test('Datei über mehrere Objekte: `Objekt` als letzte Spalte; gefiltert sagt es der Hinweis jeder Summe, Werbungskosten leer', () => {
  const [head, ...one] = maintenanceHistoryCsv(HISTORY).trimEnd().split('\r\n')
  const all = maintenanceHistoriesCsv([{ property: 'A', history: HISTORY }, { property: '=B', history: HISTORY }], true).trimEnd().split('\r\n')
  expect(all).toEqual([`${head};Objekt`, ...one.map((l) => `${l};A`), ...one.map((l) => `${l};'=B`)])
  const v = maintenanceView([part('p1', 'Lindenweg')], filter({ filters: ['usage:wohnung'] }), null, false)
  const sums = maintenanceHistoriesCsv(v.parts.map((p) => ({ property: p.name, history: p.history })), false, 'Nur gefiltert: Wohnung').split('\r\n').filter((l) => l.split(';')[1] === 'Summe')
  expect(sums).toHaveLength(4)
  for (const l of sums) { expect(l).toContain('Nur gefiltert: Wohnung'); expect(l.split(';')[6]).toBe('') }
})

test('ältere Jahre fehlen: nur gesagt, wenn die gewählten sie berühren', () => {
  const capped = [{ history: { ...HISTORY, cappedFrom: 1997 } }]
  expect(cappedText(capped, null)).toBe('Gezeigt ab 1997; ältere Jahre fehlen hier.')
  expect([cappedText(capped, { from: 2020, to: 2022 }), cappedText(ONE, null)]).toEqual(['', ''])
})

const YEAR = (year: number, totalCents: number): MaintenanceYear => ({ year, ok: true, cells: [0, 0, totalCents], totalCents, fromWorksCents: 0, groups: [], unpriced: [], tax: null })
const lived = (id: string, years: MaintenanceYear[], more: Partial<MaintenanceHistory> = {}): MaintenancePart => {
  const h = { ...HISTORY, areaM2: 75, years, ...more }
  return part(id, id, { ...h, average: averageOf(h) })
}

test('Mittel über Objekte: Es zählt, welche Jahre zählen, nicht warum andere fehlen (Dauerhaus und Verkauftes, 2021 bis 2022)', () => {
  const house = lived('Dauerhaus', [2021, 2022, 2023, 2024, 2025].map((y) => YEAR(y, 300_000)))
  const sold = lived('Verkauft', [2021, 2022, 2023].map((y) => YEAR(y, 310_000)), { endedOn: '2023-06-30' })
  const v = maintenanceView([house, sold], EMPTY_REPORT_FILTER, { from: 2021, to: 2022 }, true)
  expect(v.average).toMatchObject({ fromYear: 2021, toYear: 2022, years: 2, endedIn: null, total: { avgCents: 610_000, perM2Cents: 4067 } })
  // Auch wenn die Archivierung das Fenster des einen verkürzt, die gezählten Jahre aber dieselben sind
  const short = lived('Kurz', [2021, 2022].map((y) => YEAR(y, 300_000)), { toYear: 2023 })
  expect(maintenanceView([short, sold], EMPTY_REPORT_FILTER, null, true).average).toMatchObject({ years: 2, total: { avgCents: 610_000 } })
  expect(v.perProperty.map((p) => p.note)).toEqual(['Mittel 2021 bis 2022.', 'Mittel 2021 bis 2022.'])
})

test('ohne Mittel steht der Grund: danach archiviert, davor nicht Eigentümer, nur angebrochene Jahre, nichts gerechnet', () => {
  const sold = { ...HISTORY, years: [YEAR(2021, 1), YEAR(2023, 1), YEAR(2025, 1)], endedOn: '2023-06-30' }
  const why = (h: MaintenanceHistory, range: { from: number; to: number } | null) => averageText(maintenanceView([part('p', 'P', h)], EMPTY_REPORT_FILTER, range, false).average ? { ...HISTORY } : { average: null, areaM2: 1 }, maintenanceView([part('p', 'P', h)], EMPTY_REPORT_FILTER, range, false).parts[0]?.noAverage)
  expect(why(sold, { from: 2024, to: 2025 })).toBe('Kein Mittel: 2024 bis 2025 liegen nach der Archivierung 2023.')
  expect(why(sold, { from: 2023, to: 2023 })).toBe('Kein Mittel: das Jahr der Archivierung 2023 ist angebrochen, ein volles Kalenderjahr bleibt nicht.')
  const bought = { ...HISTORY, years: [YEAR(2021, 1), YEAR(2022, 1), YEAR(2023, 1), YEAR(2024, 1)], ownedFrom: '2023-12-01' }
  expect(why(bought, { from: 2021, to: 2022 })).toBe('Kein Mittel: 2021 bis 2022 liegen vor dem Eigentumsübergang 2023.')
  expect(why(bought, { from: 2022, to: 2023 })).toBe('Kein Mittel: das Jahr des Eigentumsübergangs 2023 ist angebrochen, ein volles Kalenderjahr bleibt nicht.')
  expect(why(HISTORY, { from: 2025, to: 2026 })).toBe('Kein Mittel: Kein volles Kalenderjahr ließ sich rechnen.')
  expect(why(HISTORY, { from: 2026, to: 2026 })).toBe('Ein Mittel gibt es erst mit einem vollen Kalenderjahr.')
  // Der Satz zum Mittel nennt das angebrochene Jahr
  expect(viewAverageText(maintenanceView([part('p', 'P', bought)], EMPTY_REPORT_FILTER, { from: 2023, to: 2024 }, false))).toContain('Mittel 2024 (1 Jahr; ohne das angebrochene Jahr des Eigentumsübergangs 2023)')
})

test('Lücke nach der Archivierung und weggelassene Arbeiten ohne Betrag sind genannt', () => {
  const sold = { ...HISTORY, years: [YEAR(2021, 1), YEAR(2023, 1), YEAR(2025, 1)], endedOn: '2023-06-30' }
  const gap = 'Archiviert 2023; danach ohne Erhaltung und Arbeiten und deshalb nicht gezeigt: 2024.'
  const alone = maintenanceView([part('p', 'P', sold)], EMPTY_REPORT_FILTER, null, false)
  expect(alone.gaps).toEqual([gap])
  const two = maintenanceView([part('p', 'P', sold), part('q', 'Q')], EMPTY_REPORT_FILTER, null, true)
  expect(two.perProperty[0]?.note).toContain(gap)
  expect(maintenancePrint(two, 'Alle', [], '').sections?.find((s) => s.ownPage)?.notes).toContain(gap)
  const works = HISTORY.years.reduce((a, y) => a + y.unpriced.length, 0)
  expect(works).toBeGreaterThan(0)
  const v = maintenanceView([part('p1', 'Lindenweg')], filter({ filters: ['usage:wohnung'] }), null, false)
  expect(v.gaps.some((g) => /^Nicht enthalten: \d+ Arbeit(en)? ohne Betrag an anderen Einheiten oder am ganzen Haus\.$/.test(g))).toBe(true)
})

// Zufällige Bestände: Zahlen, Jahre und Fehler von einer festen Folge, damit ein Fehler wiederkommt
function randomPart(seed: number, id: string): MaintenancePart {
  let state = seed * 7919 + 17
  const next = (n: number): number => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor((state / 2147483648) * n) }
  const units = Array.from({ length: 1 + next(4) }, (_, i) => ({ id: `${id}u${i}`, kind: (['wohnung', 'gewerbe', 'stellplatz'] as const)[next(3)] ?? 'wohnung', areaM2: next(5) === 0 ? null : 20 + next(80) }))
  const rows = [...units.map((u) => ({ unitId: u.id as string | null, name: u.id, areaM2: u.areaM2 ?? 0 })), { unitId: null, name: 'Ganzes Haus', areaM2: units.reduce((a, u) => a + (u.areaM2 ?? 0), 0) }]
  const from = 2016 + next(8)
  const years = Array.from({ length: 2026 - from + 1 }, (_, k): MaintenanceYear => {
    const year = from + k
    if (next(9) === 0) return { year, ok: false, error: 'x', unpriced: [] }
    const groups = Array.from({ length: next(6) }, (_g, g) => {
      const items = Array.from({ length: 1 + next(3) }, (_i, i) => ({ costItemId: `${year}${g}${i}`, description: 'd', category: next(3) === 0 ? 'Entnahme Erhaltungsrücklage' : 'Nicht umlagefähig', vendor: null, amountCents: next(90000) - 5000 }))
      return { unitId: rows[next(rows.length)]?.unitId ?? null, works: next(2) === 0 ? [] : [{ id: `w${g}`, doneOn: `${year}-02-01`, kind: 'repair' as const, contractor: null, description: null }], items, amountCents: items.reduce((a, i) => a + i.amountCents, 0) }
    })
    const sum = (list: typeof groups) => list.reduce((a, g) => a + g.amountCents, 0)
    return { year, ok: true, cells: rows.map((r) => sum(groups.filter((g) => g.unitId === r.unitId))), totalCents: sum(groups), fromWorksCents: sum(groups.filter((g) => g.works.length > 0)), groups, unpriced: [], tax: { ...TAX, amountCents: sum(groups), deductibleCents: sum(groups) } }
  })
  const h = { propertyId: id, propertyName: id, toYear: 2026, cappedFrom: null, areaM2: rows.at(-1)?.areaM2 ?? 0, rows, years }
  return { id, name: id, units, history: { ...h, average: averageOf(h) } }
}
const sumOf = (list: readonly { totalCents: number | null }[]): number => list.reduce((a, y) => a + (y.totalCents ?? 0), 0)

test('Invariante: Summe der Objekte = Gesamt, Gezeigtes und Weggelassenes = alles, ohne Filter die Antwort selbst', () => {
  const filters = [{}, { filters: ['usage:wohnung'] }, { filters: ['cost:Nicht umlagefähig'] }, { filters: ['usage:gewerbe', 'cost:Entnahme Erhaltungsrücklage'] }, { ranges: { area: { from: '50', to: '' } } }]
  for (let seed = 1; seed <= 25; seed++) {
    const parts = ['a', 'b', 'c'].map((id, i) => randomPart(seed * 3 + i, id))
    for (const p of parts) expect(narrowHistory(p.history, { unit: null, cost: null })).toBe(p.history)
    for (const range of [null, { from: 2019, to: 2024 }]) {
      const all = maintenanceView(parts, EMPTY_REPORT_FILTER, range, true)
      for (const patch of filters) {
        const v = maintenanceView(parts, filter(patch), range, true)
        expect(sumOf(v.perProperty), `${seed}`).toBe(sumOf(v.years))
        for (const p of v.parts) for (const y of p.history.years) if (y.ok) expect(y.cells.reduce((a, c) => a + c, 0)).toBe(y.totalCents)
        const named = /^Nicht enthalten: (-?)([\d.]+),(\d\d)/.exec(nb(v.gaps[0] ?? ''))
        const left = named ? Number(`${named[1]}${(named[2] ?? '').replace(/\./g, '')}${named[3]}`) : 0
        expect(sumOf(v.years) + left, `${seed} ${JSON.stringify(patch)}`).toBe(sumOf(all.years))
        // Ein Filter verschiebt die Jahre des Mittels nicht
        for (const p of v.parts) expect(p.history.average?.years).toBe(all.parts.find((x) => x.id === p.id)?.history.average?.years)
      }
    }
  }
})
