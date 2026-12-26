// Gespeicherte Ansichten der Berichte (#1147) als reine Regel: was gespeichert wird (nur, was im Bericht wirkt), was beim Öffnen
// gilt, und der Satz zu allem, was fehlt. Nie still mit einer anderen Auswahl.
import { describe, expect, test } from 'vitest'
import type { ReportViewSettings } from '../../shared/types.ts'
import { chosenProperties, EMPTY_REPORT_FILTER, readReportFilter, type ReportFilter } from './reportFilter'
import { REPORT_SOURCES } from './reportSources'
import { emptyCosts, hasGone, isChanged, nextSettings, openSettings, settingsOf, settingsWords, summaryText, timeChoice, viewStanding } from './reportViewState'

const A = { id: 'a', name: 'Lindenweg 12' }
const B = { id: 'b', name: 'Hafenstraße 3' }
const OLD = { id: 'alt', name: 'Altbau', archivedOn: '2025-01-01' }
const PROPERTIES = [A, B, OLD]
const filter = (patch: Partial<ReportFilter>): ReportFilter => ({ ...EMPTY_REPORT_FILTER, ...patch })
const settings = (patch: Partial<ReportViewSettings> = {}): ReportViewSettings => ({ v: 1, properties: { kind: 'all' }, time: { kind: 'default' }, filters: [], ...patch })

describe('speichern', () => {
  test('nur, was in diesem Bericht wirkt: keine grauen Marken, kein Jahr beim Stand heute, nur seine Gruppen', () => {
    const f = filter({ properties: { kind: 'some', ids: ['b', 'weg'] }, time: { kind: 'year', year: 2023 }, filters: ['item:rent', 'cost:Grundsteuer'], ranges: { area: { from: '', to: '' } }, groups: { openItems: 'kind', rentIncome: 'unit' } })
    expect(settingsOf('openItems', f, PROPERTIES, { items: true })).toEqual({ v: 1, properties: { kind: 'some', items: [B] }, time: { kind: 'default' }, filters: ['item:rent'], group: 'kind', choices: { items: true } })
    // Ohne eigenen Haken bleibt die Entscheidung beim Bericht
    expect(settingsOf('openItems', f, PROPERTIES, {})).not.toHaveProperty('choices')
    expect(settingsOf('costsByUnit', f, PROPERTIES, { items: true })).toEqual({ v: 1, properties: { kind: 'some', items: [B] }, time: { kind: 'year', year: 2023 }, filters: ['cost:Grundsteuer'] })
  })
  test('ein Bericht über ein Jahr nimmt vom Zeitraum das letzte, einer über mehrere den ganzen', () => {
    const f = filter({ time: { kind: 'years', from: 2020, to: 2023 } })
    expect(settingsOf('costsByUnit', f, PROPERTIES, {}).time).toEqual({ kind: 'year', year: 2023 })
    expect(settingsOf('maintenance', f, PROPERTIES, {}).time).toEqual({ kind: 'years', from: 2020, to: 2023 })
  })
  test('mit einem Haus gibt es keine Wahl der Objekte, auch keine gemerkte; der Vergleich meint ohne Wahl alle', () => {
    expect(settingsOf('openItems', filter({ properties: { kind: 'all' } }), [A], {}).properties).toEqual({ kind: 'current' })
    expect(settingsOf('openItems', filter({ properties: { kind: 'some', ids: ['a'] } }), [A], {}).properties).toEqual({ kind: 'some', items: [A] })
    expect(settingsOf('comparison', EMPTY_REPORT_FILTER, PROPERTIES, {}).properties).toEqual({ kind: 'all' })
  })
})

describe('öffnen', () => {
  const open = (view: 'openItems' | 'costsByUnit' | 'occupancy', s: unknown, properties: Parameters<typeof openSettings>[2] = PROPERTIES) => openSettings(view, s as ReportViewSettings, properties)
  test('was gespeichert ist, kommt zurück, ohne einen Satz', () => {
    const f = filter({ properties: { kind: 'some', ids: ['a'] }, filters: ['item:rent', 'usage:wohnung'], ranges: { area: { from: '50', to: '' } }, groups: { openItems: 'kind' } })
    expect(open('openItems', settingsOf('openItems', f, PROPERTIES, { items: false }))).toEqual({ filter: f, choices: { items: false }, missing: [] })
  })
  test('„Alle Objekte“ schließt später angelegte ein', () => {
    expect(open('openItems', settings(), [...PROPERTIES, { id: 'neu', name: 'Neubau' }])).toEqual({ filter: filter({ properties: { kind: 'all' } }), choices: {}, missing: [] })
  })
  test('gelöschtes Objekt: der Rest gilt, mit Satz; ist keins übrig, gilt keins statt des gewählten', () => {
    const s = settings({ properties: { kind: 'some', items: [A, { id: 'x', name: 'Verkauft 1' }] } })
    expect(open('openItems', s)).toEqual({ filter: filter({ properties: { kind: 'some', ids: ['a'] } }), choices: {}, missing: ['„Verkauft 1“ gibt es nicht mehr.'] })
    const none = open('openItems', settings({ properties: { kind: 'some', items: [{ id: 'x', name: 'Verkauft 1' }] } }))
    expect(none.filter.properties).toEqual({ kind: 'some', ids: [] })
    expect(none.missing).toEqual(['„Verkauft 1“ gibt es nicht mehr.', 'Kein gewähltes Objekt ist übrig; wählen Sie oben neu.'])
    // Auch nach dem neuen Einhängen (Wechsel in der Seitenleiste) springt nicht das gewählte Objekt ein
    expect(readReportFilter(JSON.stringify(none.filter), ['a', 'b']).properties).toEqual({ kind: 'some', ids: [] })
  })
  test('nur noch ein Haus da, gespeichert war ein anderes: keines statt des gezeigten', () => {
    const gone = open('openItems', settings({ properties: { kind: 'some', items: [B] } }), [A])
    expect(gone.filter.properties).toEqual({ kind: 'some', ids: [] })
    expect(chosenProperties(gone.filter, [A], A, REPORT_SOURCES.openItems)).toEqual([])
    expect(gone.missing).toEqual(['„Hafenstraße 3“ gibt es nicht mehr.', 'Kein gewähltes Objekt ist übrig; wählen Sie oben neu.'])
    expect(open('openItems', settings({ properties: { kind: 'some', items: [A] } }), [A])).toMatchObject({ filter: { properties: { kind: 'some', ids: ['a'] } }, missing: [] })
  })
  // Zwei Häuser, eines archiviert: Die Ansicht dafür zeigt nie das andere
  test('das gemerkte Haus ist archiviert und nur eines ist übrig: gezeigt wird das gemerkte, oder nichts mit Satz', () => {
    const two = [A, { ...B, archivedOn: '2026-01-01' }]
    const s = settings({ properties: { kind: 'some', items: [B] } })
    const shown = (view: 'costsByUnit' | 'occupancy') => { const o = open(view, s, two); return [chosenProperties(o.filter, two, A, REPORT_SOURCES[view]).map((p) => p.id), o.missing] }
    expect(shown('costsByUnit')).toEqual([['b'], []])
    expect(shown('occupancy')).toEqual([[], ['„Hafenstraße 3“ ist archiviert und fehlt in diesem Bericht.', 'Kein gewähltes Objekt ist übrig; wählen Sie oben neu.']])
    // „Änderungen speichern“ überschreibt es nicht mit dem anderen
    const { filter: f } = open('costsByUnit', s, two)
    expect(nextSettings('costsByUnit', s, { ...f, time: { kind: 'year', year: 2024 } }, two, {})).toEqual({ ...s, time: { kind: 'year', year: 2024 } })
    expect(summaryText('costsByUnit', s, two)).toBe('Kosten je Wohnung · Hafenstraße 3 · Jahr der Seitenleiste')
    expect(summaryText('costsByUnit', s, [A])).toContain('Hafenstraße 3')
  })
  test('„Alle Objekte“ nennt ein inzwischen archiviertes, wo der Bericht es weglässt; mit nur noch einem bleibt „alle“ gemeint', () => {
    const before = settingsOf('occupancy', filter({ properties: { kind: 'all' } }), [A, B], {})
    expect(before.properties).toEqual({ kind: 'all', known: ['a', 'b'] })
    const two = [A, { ...B, archivedOn: '2026-01-01' }]
    const o = open('occupancy', before, two)
    expect(o.missing).toEqual(['„Hafenstraße 3“ ist archiviert und fehlt in diesem Bericht.'])
    expect(chosenProperties(o.filter, two, A, REPORT_SOURCES.occupancy).map((p) => p.id)).toEqual(['a'])
    // Beim Speichern schon archiviert: Es fehlte nie jemandem
    expect(open('occupancy', settingsOf('occupancy', filter({ properties: { kind: 'all' } }), PROPERTIES, {})).missing).toEqual([])
    expect(hasGone('occupancy', before, two)).toBe(true)
    expect(nextSettings('occupancy', before, o.filter, two, {})).toEqual({ ...before, properties: { kind: 'all', known: ['a'] } })
    // Der Rückblick zeigt auch das archivierte
    const back = open('costsByUnit', settings(), two)
    expect(chosenProperties(back.filter, two, A, REPORT_SOURCES.costsByUnit).map((p) => p.id)).toEqual(['a', 'b'])
    expect(back.missing).toEqual([])
  })
  test('archiviertes Objekt: genannt, wo der Bericht es nicht zeigt, sonst nicht', () => {
    const s = settings({ properties: { kind: 'some', items: [A, OLD] } })
    expect(open('occupancy', s)).toMatchObject({ filter: { properties: { ids: ['a', 'alt'] } }, missing: ['„Altbau“ ist archiviert und fehlt in diesem Bericht.'] })
    expect(open('costsByUnit', s).missing).toEqual([])
  })
  test('Unbekanntes aus einer anderen Fassung: der Rest gilt, der Satz sagt es', () => {
    const s = { ...settings({ filters: ['item:rent', 'farbe:rot'], group: 'mond', choices: { items: true, sterne: true } }), time: { kind: 'quartal' } }
    expect(open('openItems', s)).toEqual({ filter: filter({ properties: { kind: 'all' }, filters: ['item:rent'] }), choices: { items: true }, missing: ['Nicht alles aus dieser Ansicht kennt diese Fassung von Mietfuchs: Zeitraum, Filter, Gruppen und eigene Angaben gelten hier nur zum Teil.'] })
    expect(open('openItems', settings({ filters: ['farbe:rot'] })).missing).toEqual(['Nicht alles aus dieser Ansicht kennt diese Fassung von Mietfuchs: Filter gelten hier nur zum Teil.'])
    // Ein Merkmal, das nur dieser Bericht nicht (mehr) kennt, wirkte nicht und fehlte sonst still
    expect(open('openItems', settings({ filters: ['cost:Grundsteuer'] })).missing).toHaveLength(1)
  })
  test('eine Kostenart ohne Kosten in der Auswahl wird genannt', () => {
    const chip = (id: string, label: string, count: number, pressed = true) => ({ id, label, count, pressed })
    const groups = [{ group: 'Kostenart', chips: [chip('cost:Alt', 'Alt', 0), chip('cost:Müllabfuhr', 'Müllabfuhr', 3), chip('cost:Aufzug', 'Aufzug', 0, false)] }]
    expect(emptyCosts(groups)).toBe('Kosten der Art „Alt“ gibt es in dieser Auswahl nicht.')
    expect(emptyCosts([{ group: 'Kostenart', chips: [chip('cost:Müllabfuhr', 'Müllabfuhr', 3)] }])).toBeNull()
  })
})

test('geändert: erst mit einer Wahl, die in diesem Bericht wirkt; ein gelöschtes Objekt ist keine, lässt sich aber wegspeichern', () => {
  const saved = settings({ filters: ['item:rent'] })
  const { filter: f } = openSettings('openItems', saved, PROPERTIES)
  expect(isChanged('openItems', saved, f, PROPERTIES, {}, {})).toBe(false)
  expect(isChanged('openItems', saved, { ...f, time: { kind: 'year', year: 2020 }, filters: [...f.filters, 'cost:Aufzug'], groups: { rentIncome: 'unit' } }, PROPERTIES, {}, {})).toBe(false)
  expect(isChanged('openItems', saved, { ...f, filters: [] }, PROPERTIES, {}, {})).toBe(true)
  expect(isChanged('openItems', saved, f, PROPERTIES, { items: true }, { items: true })).toBe(true)
  // Dieselben Filter in anderer Reihenfolge sind keine Änderung
  const two = settings({ filters: ['item:rent', 'age:older'] })
  expect(isChanged('openItems', two, filter({ properties: { kind: 'all' }, filters: ['age:older', 'item:rent'] }), PROPERTIES, {}, {})).toBe(false)
  const gone = settings({ properties: { kind: 'some', items: [A, { id: 'x', name: 'Weg' }] } })
  expect(isChanged('openItems', gone, openSettings('openItems', gone, PROPERTIES).filter, PROPERTIES, {}, {})).toBe(false)
  expect(hasGone('openItems', gone, PROPERTIES)).toBe(true)
  expect(hasGone('openItems', saved, PROPERTIES)).toBe(false)
})

test('„Änderungen speichern“ mit nur einem Haus lässt „Alle Objekte“ stehen', () => {
  const saved = settings()
  const { filter: f } = openSettings('openItems', saved, [A])
  expect(nextSettings('openItems', saved, { ...f, filters: ['item:rent'] }, [A], {})).toEqual({ ...saved, filters: ['item:rent'] })
})

test('das Jahr: ohne eigene Wahl das der Seitenleiste, eine eigene Wahl bleibt fest; wo es nichts zu wählen gibt, ein Satz', () => {
  const at = (view: keyof typeof REPORT_SOURCES, time: ReportFilter['time'], year = 2026, own = 2026) => timeChoice(REPORT_SOURCES[view], time, year, own)
  expect(at('costsByUnit', { kind: 'default' })).toEqual({ preset: 'moving', moving: 'Jeweils das Jahr der Seitenleiste (gerade 2026)', fixed: { label: 'Immer 2026', time: { kind: 'year', year: 2026 } }, movingHint: 'Die Ansicht geht mit: Sie zeigt das Jahr, das beim Öffnen in der Seitenleiste gewählt ist, also das, an dem Sie gerade arbeiten.', fixedHint: 'Die Ansicht zeigt auch später 2026.' })
  expect(at('costsByUnit', { kind: 'year', year: 2023 }, 2023)).toMatchObject({ preset: 'fixed', fixed: { label: 'Immer 2023' }, moving: 'Jeweils das Jahr der Seitenleiste (gerade 2026)' })
  // 2027 aus der Müllmeldung gilt im Leerstand nicht, gezeigt wird 2025: Dann steht und gilt auch 2025
  expect(at('vacancy', { kind: 'year', year: 2027 }, 2025, 2025)).toMatchObject({ preset: 'moving', fixed: { label: 'Immer 2025', time: { kind: 'year', year: 2025 } } })
  expect(at('wasteReport', { kind: 'default' }, 2025, 2025)).toMatchObject({ preset: 'moving', moving: 'Jeweils das Vorjahr (gerade 2025)', movingHint: 'Die Ansicht geht mit: Sie zeigt das Jahr vor dem, in dem Sie sie öffnen.' })
  expect(at('maintenance', { kind: 'years', from: 2020, to: 2023 })).toMatchObject({ preset: 'fixed', moving: 'Alle Jahre, auch spätere', fixed: { label: 'Immer 2020 bis 2023' } })
  expect(at('maintenance', { kind: 'default' })).toBe('Die Ansicht zeigt alle Jahre, auch spätere.')
  expect(at('maintenance', { kind: 'last', years: 5 })).toBe('Die Ansicht zeigt immer die letzten 5 Jahre samt dem laufenden.')
  expect(at('openItems', { kind: 'default' })).toBe('Die Ansicht zeigt immer den Stand von heute.')
})

test('die Zeile an der Ansicht: Bericht, Objekte, Zeitraum und Filter in Worten', () => {
  const line = (view: string, s: ReportViewSettings, properties = PROPERTIES) => summaryText(view, s, properties)
  expect(line('openItems', settings({ filters: ['item:rent', 'age:older'] }))).toBe('Offene Posten · Alle Objekte · Art: Miete, über 90 Tage fällig')
  expect(line('costsByUnit', settings({ properties: { kind: 'some', items: [B] }, time: { kind: 'year', year: 2024 } }))).toBe('Kosten je Wohnung · Hafenstraße 3 · immer 2024')
  expect(line('costsByUnit', settings({ properties: { kind: 'current' } }))).toBe('Kosten je Wohnung · Objekt der Seitenleiste · Jahr der Seitenleiste')
  expect(line('costsByUnit', settings({ properties: { kind: 'current' } }), [A])).toBe('Kosten je Wohnung · Jahr der Seitenleiste')
  expect(line('maintenance', settings({ time: { kind: 'last', years: 5 } }))).toBe('Instandhaltung je Objekt · Alle Objekte · letzte 5 Jahre')
})

test('ob sie sich öffnen lässt: unbekannter Bericht, andere Fassung und fehlender Bestand nennen den Grund', () => {
  const stock = { units: 1, tenancies: 1, meters: 1, properties: 2 }
  const view = (report: string, s: unknown = settings()) => ({ id: 'v', name: 'X', report, settings: s as ReportViewSettings })
  expect(viewStanding(view('openItems'), stock)).toEqual({ report: 'openItems', reason: null })
  expect(viewStanding(view('marsbericht'), stock)).toEqual({ report: null, reason: 'Diesen Bericht kennt diese Fassung von Mietfuchs nicht. Die Ansicht stammt vermutlich aus einer neueren.' })
  expect(viewStanding(view('openItems', { ...settings(), v: 2 }), stock).reason).toMatch(/neueren/)
  expect(viewStanding(view('openItems'), { ...stock, tenancies: 0 }).reason).toBe('Erst mit einem Mietverhältnis.')
  expect(viewStanding(view('comparison'), { ...stock, properties: 1 }).reason).toBe('Diesen Bericht gibt es erst ab zwei Objekten.')
})

test('eigene Angaben: gespeichert wie gezeigt, der Zähltag nur, wenn er von der Vorgabe abweicht; die Kachel nennt Abweichungen', () => {
  const s = settingsOf('wasteReport', EMPTY_REPORT_FILTER, [A], { day: 15, self: false })
  expect(s.choices).toEqual({ day: 15, self: false })
  expect(openSettings('wasteReport', s, [A]).choices).toEqual({ day: 15, self: false })
  expect(summaryText('wasteReport', s, [A])).toBe('Müllmeldung · jeweils Vorjahr · gezählt am 15. des Monats · ohne selbst genutzte Wohnungen')
  expect(isChanged('wasteReport', s, EMPTY_REPORT_FILTER, [A], { self: false }, { self: false })).toBe(true)
  // Was die Ansicht nicht nennt, ist erst mit einer eigenen Wahl geändert
  const plain = settings({ properties: { kind: 'current' } })
  expect(isChanged('wasteReport', plain, EMPTY_REPORT_FILTER, [A], { self: true }, {})).toBe(false)
  expect(isChanged('wasteReport', plain, EMPTY_REPORT_FILTER, [A], { self: true, day: 3 }, { day: 3 })).toBe(true)
  expect(openSettings('wasteReport', { ...plain, choices: { day: 77, self: 5 } }, [A])).toMatchObject({ choices: {}, missing: [expect.stringContaining('eigene Angaben')] })
  expect(settingsWords(JSON.stringify(s))).toContain('gezählt am 15. des Monats')
})

// #1251, #1252: Neue Angaben und Filter lassen eine Ansicht von vorher, wie sie war
test('Ansicht von vor der Kurzfassung und den Filtern der Kautionen: öffnet vollständig, nichts fehlt, nichts gilt als geändert', () => {
  const waste = { v: 1 as const, properties: { kind: 'current' as const }, time: { kind: 'default' as const }, filters: [], choices: { self: true } }
  expect(openSettings('wasteReport', waste, [A])).toMatchObject({ choices: { self: true }, missing: [] })
  expect(isChanged('wasteReport', waste, EMPTY_REPORT_FILTER, [A], { self: true }, { self: true })).toBe(false)
  expect(isChanged('wasteReport', waste, EMPTY_REPORT_FILTER, [A], { self: true, short: true }, { self: true, short: true })).toBe(true)
  const short = settingsOf('wasteReport', EMPTY_REPORT_FILTER, [A], { self: true, short: true })
  expect(summaryText('wasteReport', short, [A])).toBe('Müllmeldung · jeweils Vorjahr · nur Monate mit Änderung')
  expect(summaryText('wasteReport', settingsOf('wasteReport', EMPTY_REPORT_FILTER, [A], { self: true, sums: true }), [A])).toBe('Müllmeldung · jeweils Vorjahr · nur Summen, ohne einzelne Wohnungen')
  // Aus dem Haken genommen, fehlt die Angabe: Die Ansicht hat sich geändert
  expect(isChanged('wasteReport', short, EMPTY_REPORT_FILTER, [A], { self: true }, { self: true })).toBe(true)
  const deposits = { v: 1 as const, properties: { kind: 'current' as const }, time: { kind: 'default' as const }, filters: ['deposit:todo'] }
  const opened = openSettings('deposits', deposits, [A])
  expect(opened).toMatchObject({ missing: [], filter: { filters: ['deposit:todo'] } })
  expect(isChanged('deposits', deposits, opened.filter, [A], {}, {})).toBe(false)
  const held = { ...EMPTY_REPORT_FILTER, filters: ['depositHeld:yes', 'depositForm:guarantee'] }
  expect(openSettings('deposits', settingsOf('deposits', held, [A], {}), [A]).filter.filters).toEqual(held.filters)
})
