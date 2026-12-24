// Der gemeinsame Filter der Berichte (#1144, Entwurf docs/superpowers/specs/2026-12-22-berichte-filter-design.md): lesen,
// schreiben, welche Objekte und welches Jahr gelten, und die Marken samt der grauen, die ein Bericht nicht kennt.
import { describe, expect, test } from 'vitest'
import {
  appliedFilter, defaultYearOf, inRange, isReportFilterSet, movedRange, rangeOf, reportReach, settlementTest, yearsOf,
  chosenProperties, effectiveText, EMPTY_REPORT_FILTER, filterGroups, fromFilterValue, groupingOf, listedProperties, offersEarly, placeText, readReportFilter,
  reportMarks, toFilterValue, costTest, unitTest, yearOf, type ReportFilter,
} from './reportFilter'
import { withoutMark } from './filterView'
import { REPORT_SOURCES } from './reportSources'

const COSTS = REPORT_SOURCES.costsByUnit ?? expect.fail('costsByUnit fehlt')
const OCCUPANCY = REPORT_SOURCES.occupancy ?? expect.fail('occupancy fehlt')
const PROPERTIES = [{ id: 'a', name: 'Lindenweg 12' }, { id: 'b', name: 'Hafenstraße 3' }, { id: 'alt', name: 'Altbau', archivedOn: '2025-01-01' }]
const A = PROPERTIES[0] ?? expect.fail('Objekt fehlt')
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const read = (raw: unknown) => readReportFilter(JSON.stringify(raw), PROPERTIES.map((p) => p.id))
const marks = (f: ReportFilter, scope: typeof COSTS | null) => reportMarks(f, scope, PROPERTIES, 2026).map((m) => (m.note ? `${m.label} (${m.note})` : m.label))

describe('lesen', () => {
  test('nichts, Unlesbares und eine andere Fassung ergeben den leeren Filter', () => {
    for (const raw of [null, 'x', '[]', '{"v":2}', 'null']) expect(readReportFilter(raw, ['a'])).toEqual(EMPTY_REPORT_FILTER)
  })
  test('ein gültiger Filter kommt unverändert zurück', () => {
    const f = filter({ properties: { kind: 'some', ids: ['a', 'b'] }, time: { kind: 'years', from: 2021, to: 2025 }, filters: ['usage:wohnung', 'cost:Grundsteuer', 'alloc:no', 'free:yes'], ranges: { area: { from: '50', to: '' } }, groups: { costsByUnit: 'category' } })
    expect(read(f)).toEqual(f)
  })
  test('Unbekanntes und gelöschte Objekte fallen weg; bleibt keins, gilt das gewählte', () => {
    expect(read({ v: 1, properties: { kind: 'some', ids: ['a', 'weg'] }, time: { kind: 'year', year: 'x' }, filters: ['usage:schloss', 'quatsch', 7, 'usage:lager'], ranges: { hoehe: { from: '1', to: '' }, area: { from: 3 } }, groups: { costsByUnit: 'mond', gibtsnicht: 'property' } }))
      .toEqual(filter({ properties: { kind: 'some', ids: ['a'] }, filters: ['usage:lager'] }))
    expect(read({ v: 1, properties: { kind: 'some', ids: ['weg'] } })).toEqual(EMPTY_REPORT_FILTER)
  })
})

describe('Objekte und Jahr', () => {
  test('Rückblick zählt archivierte mit (zuletzt), der Stand heute nicht', () => {
    expect(listedProperties(PROPERTIES, COSTS).map((p) => p.id)).toEqual(['a', 'b', 'alt'])
    expect(listedProperties(PROPERTIES, OCCUPANCY).map((p) => p.id)).toEqual(['a', 'b'])
    // „Miete im Verlauf“ zählt Stichtage, zeigt aber auch frühere Jahre
    expect(listedProperties(PROPERTIES, REPORT_SOURCES.rentHistory).map((p) => p.id)).toEqual(['a', 'b', 'alt'])
    const all = filter({ properties: { kind: 'all' } })
    expect(chosenProperties(all, PROPERTIES, A, COSTS).map((p) => p.id)).toEqual(['a', 'b', 'alt'])
    expect(chosenProperties(all, PROPERTIES, A, OCCUPANCY).map((p) => p.id)).toEqual(['a', 'b'])
    expect(chosenProperties(filter({ properties: { kind: 'some', ids: ['alt', 'b'] } }), PROPERTIES, A, OCCUPANCY).map((p) => p.id)).toEqual(['b'])
    expect(chosenProperties(EMPTY_REPORT_FILTER, PROPERTIES, A, COSTS).map((p) => p.id)).toEqual(['a'])
    expect(chosenProperties(EMPTY_REPORT_FILTER, PROPERTIES, null, COSTS)).toEqual([])
  })
  test('mit nur einem nicht archivierten Objekt gilt immer das gewählte: Die Auswahl ist dann nicht zu sehen', () => {
    const two = PROPERTIES.filter((p) => p.id !== 'b')
    expect(chosenProperties(filter({ properties: { kind: 'all' } }), two, A, COSTS).map((p) => p.id)).toEqual(['a'])
    expect(reportMarks(filter({ properties: { kind: 'all' } }), COSTS, two, 2026)).toEqual([])
  })
  test('das Jahr: Vorgabe, gewähltes, vom Zeitraum das letzte', () => {
    expect(yearOf(EMPTY_REPORT_FILTER, 2025, 2026)).toBe(2025)
    expect(yearOf(filter({ time: { kind: 'year', year: 2022 } }), 2025, 2026)).toBe(2022)
    expect(yearOf(filter({ time: { kind: 'years', from: 2020, to: 2023 } }), 2025, 2026)).toBe(2023)
    expect(yearOf(filter({ time: { kind: 'last', years: 5 } }), 2025, 2026)).toBe(2026)
  })
  test('mehrere Jahre: alle, die letzten fünf samt dem laufenden, eins, von bis; die andere Grenze zieht mit', () => {
    const range = (time: ReportFilter['time']) => rangeOf(filter({ time }), 2026)
    expect([range({ kind: 'default' }), range({ kind: 'last', years: 5 }), range({ kind: 'year', year: 2024 }), range({ kind: 'years', from: 2020, to: 2022 })]).toEqual([null, { from: 2022, to: 2026 }, { from: 2024, to: 2024 }, { from: 2020, to: 2022 }])
    expect([inRange(2019, null), inRange(2022, { from: 2022, to: 2026 }), inRange(2021, { from: 2022, to: 2026 })]).toEqual([true, true, false])
    expect([movedRange({ from: 2020, to: 2022 }, 'from', 2024), movedRange({ from: 2020, to: 2022 }, 'to', 2018), movedRange({ from: 2020, to: 2022 }, 'to', 2021)]).toEqual([{ from: 2024, to: 2024 }, { from: 2018, to: 2018 }, { from: 2020, to: 2021 }])
  })
  test('der Umfang in Worten', () => {
    expect(placeText(EMPTY_REPORT_FILTER, [A])).toBe('Lindenweg 12')
    expect(placeText(filter({ properties: { kind: 'all' } }), PROPERTIES)).toBe('Alle Objekte')
    expect(placeText(filter({ properties: { kind: 'some', ids: ['a', 'b'] } }), PROPERTIES.slice(0, 2))).toBe('2 Objekte')
    expect(placeText(filter({ properties: { kind: 'some', ids: [] } }), [])).toBe('Kein Objekt gewählt')
  })
})

describe('Marken', () => {
  const f = filter({ properties: { kind: 'all' }, time: { kind: 'years', from: 2021, to: 2025 }, filters: ['cost:Grundsteuer', 'free:yes', 'usage:lager'], ranges: { area: { from: '50', to: '' } } })
  test('was der Bericht nicht kennt, steht grau mit Grund da', () => {
    expect(marks(f, COSTS)).toEqual([
      '2021 bis 2025, hier nur 2025', 'Kostenart: Grundsteuer', 'Nur freie Einheiten (gilt hier nicht: ohne Belegung)', 'Lager oder Keller', 'Wohnfläche ab 50 m²',
    ])
    expect(marks(f, OCCUPANCY)).toEqual([
      '2021 bis 2025 (gilt hier nicht: Stand heute)', 'Kostenart: Grundsteuer (gilt hier nicht: ohne Kostenarten)', 'Nur freie Einheiten', 'Lager oder Keller', 'Wohnfläche ab 50 m²',
    ])
  })
  test('ohne Bericht (Kacheln) ist keine grau', () => {
    expect(marks(f, null)).toEqual(['Alle Objekte', '2021 bis 2025', 'Kostenart: Grundsteuer', 'Nur freie Einheiten', 'Lager oder Keller', 'Wohnfläche ab 50 m²'])
  })
  test('was das Feld darüber schon zeigt, ist im Bericht keine Marke; auf den Kacheln und grau bleibt es', () => {
    const y = filter({ properties: { kind: 'all' }, time: { kind: 'year', year: 2024 } })
    expect(marks(y, COSTS)).toEqual([])
    expect(marks(y, OCCUPANCY)).toEqual(['Jahr 2024 (gilt hier nicht: Stand heute)'])
    expect(marks(y, null)).toEqual(['Alle Objekte', 'Jahr 2024'])
    expect(isReportFilterSet(y)).toBe(true)
    expect(isReportFilterSet(EMPTY_REPORT_FILTER)).toBe(false)
    // Das Jahr der Vorgabe grenzt nichts ein
    expect(reportMarks(y, null, PROPERTIES, 2026, 2024).map((m) => m.label)).toEqual(['Alle Objekte'])
  })
  test('im Bericht über mehrere Jahre zeigt das Feld die Jahre, eine Marke wäre doppelt; im Bericht über ein Jahr sagt die Marke, welches gilt', () => {
    const f = filter({ time: { kind: 'years', from: 2021, to: 2024 } })
    const labels = (view: 'surplus' | 'costsByUnit') => reportMarks(f, REPORT_SOURCES[view] ?? null, PROPERTIES, 2026).map((m) => m.label)
    expect([labels('surplus'), labels('costsByUnit')]).toEqual([[], ['2021 bis 2024, hier nur 2024']])
  })
  test('was ein Bericht nicht kennt, grenzt ihn auch nicht ein: Die graue Marke lässt nichts weg', () => {
    const set = filter({ filters: ['alloc:yes', 'usage:lager'], ranges: { area: { from: '50', to: '' } } })
    expect(appliedFilter(set, REPORT_SOURCES.maintenance)).toEqual({ ...set, filters: ['usage:lager'] })
    expect(costTest(appliedFilter(set, REPORT_SOURCES.maintenance))).toBeNull()
    expect(unitTest(appliedFilter(set, REPORT_SOURCES.costPerM2))).toBeNull()
  })
  test('auf den Kacheln: in welchen Berichten die gesetzten Filter wirken, und ob jeder in jedem', () => {
    const reach = (patch: Partial<ReportFilter>) => reportReach(filter(patch), PROPERTIES, 2026)
    expect(reach({ filters: ['cost:Grundsteuer'] })).toEqual({ views: ['costsByUnit', 'maintenance', 'costPerM2', 'costsOverview'], every: true })
    expect(reach({ filters: ['meter:waerme'] })).toEqual({ views: ['consumption', 'meters'], every: true })
    expect(reach({ filters: ['free:yes'] })).toEqual({ views: ['occupancy'], every: true })
    expect(reach({ filters: ['usage:lager'] })).toEqual({ views: ['costsByUnit', 'tenantResults', 'vacancy', 'maintenance', 'resultHistory', 'settlementClaims', 'openItems', 'rentIncome', 'consumption', 'meters', 'deposits', 'occupancy'], every: true })
    expect(reach({ filters: ['cost:Grundsteuer', 'free:yes'] })).toEqual({ views: ['costsByUnit', 'maintenance', 'costPerM2', 'costsOverview', 'occupancy'], every: false })
    expect(reach({ time: { kind: 'year', year: 2024 } })).toEqual({ views: ['costsByUnit', 'tenantResults', 'vacancy', 'wasteReport', 'surplus', 'maintenance', 'costPerM2', 'resultHistory', 'rentHistory', 'costsOverview', 'settlementClaims', 'rentIncome', 'consumption', 'comparison', 'propertyReturn'], every: true })
    // Das Jahr der Vorgabe grenzt einen Bericht über ein Jahr nicht ein, einen über alle Jahre schon
    expect(reportReach(filter({ time: { kind: 'year', year: 2026 } }), PROPERTIES, 2026, { year: 2026, calendarYear: 2026 }).views).toContain('surplus')
  })
  test('Druckkopf und Meldung nennen nur, was wirkt', () => {
    expect(effectiveText(f, COSTS)).toBe('Kostenart: Grundsteuer, Lager oder Keller, Wohnfläche ab 50 m²')
    expect(effectiveText(f, OCCUPANCY)).toBe('Nur freie Einheiten, Lager oder Keller, Wohnfläche ab 50 m²')
    expect(effectiveText(EMPTY_REPORT_FILTER, COSTS)).toBe('')
  })
  test('einzelne Objekte bis fünf je Marke, ein archiviertes im Stand heute grau, mehr als fünf in einer', () => {
    expect(marks(filter({ properties: { kind: 'some', ids: ['a', 'alt'] } }), OCCUPANCY)).toEqual(['Lindenweg 12', 'Altbau (gilt hier nicht: archiviert)'])
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `Haus ${i}` }))
    expect(reportMarks(filter({ properties: { kind: 'some', ids: many.slice(0, 6).map((p) => p.id) } }), COSTS, many, 2026).map((m) => m.label)).toEqual(['6 von 8 Objekten'])
  })
  test('jede Marke lässt sich einzeln abwählen, auch eine graue; der Rest bleibt', () => {
    const drop = (from: ReportFilter, label: string): ReportFilter => {
      const m = reportMarks(from, null, PROPERTIES, 2026).find((x) => x.label.startsWith(label)) ?? expect.fail(`${label} fehlt`)
      return fromFilterValue(from, withoutMark(toFilterValue(from), m))
    }
    expect(drop(f, 'Alle Objekte')).toEqual({ ...f, properties: { kind: 'current' } })
    expect(drop(f, '2021')).toEqual({ ...f, time: { kind: 'default' } })
    expect(drop(f, 'Kostenart').filters).toEqual(['free:yes', 'usage:lager'])
    expect(drop(f, 'Wohnfläche').ranges).toBeUndefined()
    const some = filter({ properties: { kind: 'some', ids: ['a', 'b'] } })
    expect(drop(some, 'Lindenweg').properties).toEqual({ kind: 'some', ids: ['b'] })
  })
  test('ohne Änderung ist der Weg über FilterValue verlustfrei', () => {
    for (const x of [f, EMPTY_REPORT_FILTER, filter({ properties: { kind: 'some', ids: ['a', 'b'] }, groups: { occupancy: 'status' } })]) expect(fromFilterValue(x, toFilterValue(x))).toEqual(x)
  })
})

describe('Filter anwenden', () => {
  test('ohne wirksamen Filter null, damit der Bericht seine Antwort unverändert nimmt', () => {
    expect(unitTest(EMPTY_REPORT_FILTER)).toBeNull()
    expect(costTest(EMPTY_REPORT_FILTER)).toBeNull()
    expect(unitTest(filter({ filters: ['cost:Grundsteuer'], ranges: { area: { from: 'x', to: '' } } }))).toBeNull()
  })
  test('gleiches Merkmal mit „oder“, verschiedene mit „und“; ohne Fläche passt keine Grenze', () => {
    const t = unitTest(filter({ filters: ['usage:wohnung', 'usage:lager'], ranges: { area: { from: '50', to: '80' } } })) ?? expect.fail('kein Filter')
    expect(t({ kind: 'wohnung', areaM2: 50 })).toBe(true)
    expect(t({ kind: 'lager', areaM2: 80 })).toBe(true)
    expect(t({ kind: 'gewerbe', areaM2: 60 })).toBe(false)
    expect(t({ kind: 'wohnung', areaM2: 81 })).toBe(false)
    expect(t({ kind: 'wohnung', areaM2: null })).toBe(false)
    const c = costTest(filter({ filters: ['cost:Grundsteuer', 'cost:Nicht umlagefähig', 'alloc:yes'] })) ?? expect.fail('kein Filter')
    expect(c({ category: 'Grundsteuer', maintenance: false })).toBe(true)
    expect(c({ category: 'Nicht umlagefähig', maintenance: true })).toBe(false)
    expect(c({ category: 'Wasserversorgung', maintenance: false })).toBe(false)
  })
})

test('Chips: Werte mit Anzahl, ein einziger Wert entfällt, Gewähltes bleibt mit 0 stehen, Fremdes erscheint nicht', () => {
  const groups = filterGroups(COSTS, { usage: ['wohnung', 'wohnung'], cost: ['Wasserversorgung', 'Grundsteuer', 'Grundsteuer'], alloc: ['yes'] }, filter({ filters: ['alloc:no', 'free:yes'] }))
  expect(groups.map((g) => [g.group, g.chips.map((c) => `${c.label}:${c.count}:${c.pressed}`)])).toEqual([
    ['Kostenart', ['Grundsteuer:2:false', 'Wasserversorgung:1:false']],
    ['Kosten', ['Betriebskosten:1:false', 'Erhaltung und Reparatur:0:true']],
  ])
})

test('Gruppen: Vorgabe „Objekt“ bei mehreren Objekten, sonst keine; je Bericht gemerkt; Unpassendes gilt nicht', () => {
  expect(groupingOf(EMPTY_REPORT_FILTER, 'costsByUnit', COSTS, true)).toBe('property')
  expect(groupingOf(EMPTY_REPORT_FILTER, 'costsByUnit', COSTS, false)).toBe('none')
  // Der Überschuss beginnt mit der Summe, wie vor der Leiste
  expect(groupingOf(EMPTY_REPORT_FILTER, 'surplus', { ...COSTS, ungrouped: true }, true)).toBe('none')
  const f = filter({ groups: { costsByUnit: 'category', occupancy: 'none' } })
  expect(groupingOf(f, 'costsByUnit', COSTS, false)).toBe('category')
  expect(groupingOf(f, 'occupancy', OCCUPANCY, true)).toBe('none')
  expect(groupingOf(filter({ groups: { costsByUnit: 'property' } }), 'costsByUnit', COSTS, false)).toBe('none')
  expect(groupingOf(filter({ groups: { occupancy: 'category' } }), 'occupancy', OCCUPANCY, true)).toBe('property')
})

// ---------- Berichte mit eigenem Vorgabejahr und eigenen Gründen (#1144, Teil 2) ----------

test('Vorgabejahr je Bericht: Beginn des Abrechnungszeitraums, Kalenderjahr, Vorjahr; der Leerstand nie in der Zukunft', () => {
  const { tenantResults, vacancy, wasteReport } = REPORT_SOURCES
  if (!tenantResults || !vacancy || !wasteReport) return expect.fail('nicht angeschlossen')
  // Zeitraum Mai 2024 bis April 2025, Mietkonto und Steuer im Jahr 2025
  const period = { year: 2024, calendarYear: 2025 }
  expect(defaultYearOf(tenantResults, period, 2026)).toBe(2024)
  expect(defaultYearOf(vacancy, period, 2026)).toBe(2025)
  expect(defaultYearOf(vacancy, { year: 2027, calendarYear: 2027 }, 2026)).toBe(2025)
  expect(defaultYearOf(vacancy, null, 2026)).toBe(2025)
  expect(defaultYearOf(wasteReport, period, 2026)).toBe(2025)
  expect(yearsOf(vacancy, [], 2026, [2025]).slice(0, 2)).toEqual([2026, 2025])
  expect(yearsOf(vacancy, [], 2026, [1998]).at(-1)).toBe(1998)
  expect(yearsOf(wasteReport, [], 2026, [])[0]).toBe(2027)
  expect(yearsOf(tenantResults, [2025, 2024], 2026, [2024])).toEqual([2025, 2024])
})

test('Ergebnis und Stand der Abrechnung; ohne Ergebnis passt eine Zeile zu keinem von beiden', () => {
  expect(settlementTest(filter({ filters: ['usage:wohnung'] }))).toBeNull()
  const both = settlementTest(filter({ filters: ['result:credit', 'stage:sent'] })) ?? expect.fail('kein Filter')
  expect([both({ result: 'credit', stage: 'sent' }), both({ result: 'credit', stage: 'draft' }), both({ result: 'backPayment', stage: 'sent' }), both({ result: null, stage: 'sent' })]).toEqual([true, false, false, false])
  expect(marks(filter({ filters: ['stage:draft', 'result:backPayment'] }), REPORT_SOURCES.tenantResults ?? null)).toEqual(['Abrechnung: Entwurf', 'Nachzahlung'])
})

test('in der Müllmeldung wirkt kein Filter auf Einheiten, mit einem Grund, der stimmt', () => {
  expect(marks(filter({ filters: ['usage:lager'] }), REPORT_SOURCES.wasteReport ?? null)).toEqual(['Lager oder Keller (gilt hier nicht: gemeldet werden alle Wohnungen)'])
})

test('„Filter“ auch bei wenigen Kautionen: zwei Bestände oder zwei Kautionsarten, „ohne Angabe“ zählt nicht (#1252)', () => {
  const scope = REPORT_SOURCES.deposits ?? expect.fail('deposits fehlt')
  const early = (depositHeld: string[], depositForm: string[]) => offersEarly(scope, filterGroups(scope, { depositHeld, depositForm, usage: ['wohnung', 'gewerbe'] }, EMPTY_REPORT_FILTER))
  expect(early(['yes', 'no'], ['account', 'account'])).toBe(true)
  expect(early(['yes', 'yes'], ['account', 'guarantee'])).toBe(true)
  expect(early(['yes', 'yes'], ['account', 'none'])).toBe(false)
  expect(early(['yes', 'yes'], ['account', 'account'])).toBe(false)
})
