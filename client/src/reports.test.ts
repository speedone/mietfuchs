// Die Seite „Berichte“ (#1099): Kacheln nach Fragen, jede springt in eine vorhandene Ansicht. Geprüft wird die
// Liste ohne DOM: Gruppen, Ziele, Sätze und was zum Bestand passt.
import { expect, test } from 'vitest'
import { REPORT_GROUPS, REPORTS, reportSections, whereOf, type ReportStock, type ReportView } from './reports'
import { PAGE_VIEWS, splitTarget } from './nav'
import { GLOSSARY } from '../../shared/glossary.ts'

const ONE: ReportStock = { activeProperties: 1, units: 3, tenancies: 2 }
const MANY: ReportStock = { activeProperties: 3, units: 3, tenancies: 2 }
const EMPTY: ReportStock = { activeProperties: 1, units: 0, tenancies: 0 }

const ids = (stock: ReportStock) => reportSections(stock).map((s) => [s.id, s.tiles.map((t) => t.entry.id)])

test('Gruppen in der Reihenfolge der Fragen, „Neue Berichte“ zuletzt und ohne Eintrag nicht zu sehen', () => {
  expect(REPORT_GROUPS.map((g) => g.title)).toEqual([
    'Was kostet mein Haus?', 'Was ergibt die Abrechnung?', 'Zahlen die Mieter?', 'Wo ist Luft bei der Miete?', 'Wie ist belegt?', 'Steuer', 'Neue Berichte',
  ])
  expect(ids(MANY)).toEqual([
    ['kosten', ['costsOverview', 'costsByUnit', 'maintenance', 'costPerM2']],
    ['abrechnung', ['tenantResults', 'tenantResultsAll', 'resultHistory']],
    ['zahlungen', ['rentArrears', 'payments', 'settlementClaims', 'deposits']],
    ['miete', ['rentIncreases', 'rentHistory']],
    ['belegung', ['occupancy', 'wasteReport', 'vacancy']],
    ['steuer', ['anlageV', 'surplus']],
  ])
})

test('ein Objekt: ohne „Ergebnis aller Objekte“ und ohne die Rückstände aller Objekte; das Mietkonto zeigt sie', () => {
  const tiles = reportSections(ONE).flatMap((s) => s.tiles.map((t) => t.entry.id))
  expect(tiles).not.toContain('tenantResultsAll')
  expect(tiles).not.toContain('rentArrears')
  const payments = REPORTS.find((r) => r.id === 'payments')
  expect(payments?.text).toMatch(/Rückst/)
})

test('archivierte Objekte zählen nicht: zwei Objekte, eines archiviert, ist wie eines', () => {
  expect(ids({ ...MANY, activeProperties: 1 })).toEqual(ids(ONE))
})

test('ohne Wohnung oder Mietverhältnis nennt die Kachel den Grund statt eines Knopfs', () => {
  const reasons = Object.fromEntries(reportSections(EMPTY).flatMap((s) => s.tiles.map((t) => [t.entry.id, t.reason])))
  expect(reasons).toEqual({
    costsOverview: null,
    costsByUnit: 'Erst mit einer Wohnung in den Stammdaten.',
    maintenance: 'Erst mit einer Wohnung in den Stammdaten.',
    tenantResults: 'Erst mit einem Mietverhältnis.',
    payments: 'Erst mit einem Mietverhältnis.',
    settlementClaims: 'Erst mit einem Mietverhältnis.',
    deposits: 'Erst mit einem Mietverhältnis.',
    rentIncreases: 'Erst mit einem Mietverhältnis.',
    occupancy: 'Erst mit einer Wohnung in den Stammdaten.',
    wasteReport: 'Erst mit einer Wohnung in den Stammdaten.',
    vacancy: 'Erst mit einer Wohnung in den Stammdaten.',
    anlageV: null,
    surplus: null,
    costPerM2: 'Erst mit einer Wohnung in den Stammdaten.',
    rentHistory: 'Erst mit einem Mietverhältnis.',
    resultHistory: 'Erst mit einem Mietverhältnis.',
  })
  expect(reportSections(ONE).flatMap((s) => s.tiles).every((t) => t.reason === null)).toBe(true)
})

test('jedes Ziel ist gültig, und der Ort steht als „Seite · Reiter“', () => {
  for (const r of REPORTS) if (r.kind === 'link') expect(() => splitTarget(r.target), r.id).not.toThrow()
  const link = (id: string) => {
    const r = REPORTS.find((x) => x.id === id)
    if (r?.kind !== 'link') return expect.fail(`${id} fehlt oder ist kein Sprung`)
    return r
  }
  expect(whereOf(link('costsOverview'))).toBe('Kosten · Überblick & Vorjahr')
  expect(whereOf(link('rentArrears'))).toBe('Cockpit · Alle Objekte')
  expect(whereOf(link('deposits'))).toBe('Mietkonto · Kautionen')
  expect(whereOf(link('anlageV'))).toBe('Steuer (Anlage V)')
  expect(link('rentIncreases')).toMatchObject({ target: 'stammdaten:mietverhaeltnisse', focus: { kind: 'drawer', drawer: 'rentIncreaseOverview' } })
  expect(link('settlementClaims').focus).toEqual({ kind: 'section', section: 'settlementClaims' })
  expect(link('rentArrears')).toMatchObject({ target: 'cockpit', focus: { kind: 'section', section: 'rentArrears' } })
})

// #1128, Schritt 3: Was nur gelesen, gedruckt oder ausgeführt wird, steht als Bericht in der Seite; die früheren Orte
// (Reiter der Kosten, Fenster in Abrechnung und Stammdaten) führen hierher.
test('Kosten je Wohnung, Ergebnis je Mieter und aller Objekte, Belegung und Müllmeldung sind Berichte der Seite', () => {
  const kinds = Object.fromEntries(REPORTS.map((r) => [r.id, r.kind === 'report' ? r.view : r.kind]))
  expect(kinds).toMatchObject({
    costsByUnit: 'costsByUnit', tenantResults: 'tenantResults', tenantResultsAll: 'tenantResultsAll', occupancy: 'occupancy', wasteReport: 'wasteReport',
  })
  // Der frühere Reiter „Kosten je Wohnung“ führt in den Bericht
  expect(splitTarget('kosten:wohnungen')).toEqual({ tab: 'berichte', view: 'costsByUnit' })
  expect(Object.keys(PAGE_VIEWS.kosten)).toEqual(['positionen', 'vergleich'])
})

test('S37: ein Satz je Kachel, höchstens 140 Zeichen, ohne Geviertstrich; Kennungen eindeutig', () => {
  for (const r of REPORTS) {
    expect(r.text.length, r.id).toBeLessThanOrEqual(140)
    expect(r.text, r.id).toMatch(/\.$/)
    expect(`${r.title} ${r.text}`, r.id).not.toMatch(/—/)
  }
  expect(new Set(REPORTS.map((r) => r.id)).size).toBe(REPORTS.length)
})

test('ein neuer Bericht (Art „report“) erscheint unter „Neue Berichte“, eine Gruppe ohne Eintrag fehlt', () => {
  const extra: ReportView<'probe'> = { kind: 'report', id: 'probe', group: 'neu', title: 'Probe', text: 'Ein Bericht zum Ausprobieren.', view: 'probe' }
  const sections = reportSections(ONE, [...REPORTS, extra])
  expect(sections.at(-1)).toMatchObject({ id: 'neu', title: 'Neue Berichte', tiles: [{ entry: { id: 'probe' }, reason: null }] })
})

// #1128, Schritt 2: Jeder Bericht mit eigenem Baustein ist eine Ansicht der Seite („berichte:vacancy“), damit Suche,
// Sprung und Rückweg ihn finden. nav.ts lädt nichts aus dem Client, deshalb stehen die Titel dort noch einmal.
test('jeder Bericht ist eine Ansicht der Seite „Berichte“ mit seinem Titel', () => {
  const views = REPORTS.flatMap((e) => (e.kind === 'report' ? [[e.view, e.title]] : []))
  expect(Object.entries(PAGE_VIEWS.berichte).sort()).toEqual(views.sort())
})

// Integrationsdurchsicht #1128: Die Fragen, die das Lexikon als Beispiel nennt, stehen auf der Seite als Überschrift über
// Kacheln. Eine Gruppe nur aus Einträgen `link` steht ohne Überschrift in der Liste „Zahlen in den Arbeitsseiten“.
test('das Lexikon nennt als Beispiel nur Fragen, die als Überschrift über Kacheln stehen', () => {
  const headed = new Set(reportSections(MANY, REPORTS.filter((e): e is ReportView => e.kind === 'report')).map((s) => s.title))
  const named = REPORT_GROUPS.map((g) => g.title).filter((t) => GLOSSARY.reports.short.includes(`„${t}“`))
  expect(named.length).toBeGreaterThan(0)
  expect(named.filter((t) => !headed.has(t))).toEqual([])
})
