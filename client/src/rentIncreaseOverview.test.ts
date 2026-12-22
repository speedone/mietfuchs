// Übersicht der Mieterhöhungen (#1067): Texte, Mindestbetrag, Filter und Sortierung aus den Zeilen des Servers.
import { expect, test } from 'vitest'
import { applyTable } from './tableView'
import { fmtEuro } from './api'
import { capNote, comparisonCents, groupSelectable, groupSelectionProblem, increaseText, minimumCents, minimumProblem, overviewSpec, overviewViewRows, readMinimum } from './rentIncreaseOverview'
import type { RentIncreaseOverviewRow } from '../../shared/types.ts'

const cap = (limitCents: number) => ({ capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule' as const, percent: 20, reduced: false, modernizationCents: 0, limitCents })
const overviewRow = (over: Partial<RentIncreaseOverviewRow>): RentIncreaseOverviewRow => ({
  tenancyId: 't', propertyId: 'p1', propertyName: 'Haus A', unitId: 'u', unitName: 'EG', areaM2: 60, unitKind: null, room: false,
  tenantName: 'Becker', rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02', cap: cap(60000), comparisonLimitCents: null,
  maxCents: null, increaseCents: 10000, rentCapUnknown: false, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0,
  ...over,
})

test('#1067 Mindestbetrag: Eine mögliche Erhöhung darunter ist nicht „Jetzt möglich“ und sagt es', () => {
  const rows = overviewViewRows([
    overviewRow({ tenancyId: 'a', increaseCents: 300 }),
    overviewRow({ tenancyId: 'b', increaseCents: 4000 }),
    overviewRow({ tenancyId: 'c', status: 'later', receivedOn: '2027-01-04', increaseCents: 200 }),
  ], 1000, true)
  expect(rows.map((r) => [r.key, r.nowPossible, r.belowMinimum, r.statusLabel])).toEqual([
    ['a', false, true, `Unter ${fmtEuro(1000)} Mehrbetrag`],
    ['b', true, false, 'Jetzt möglich'],
    ['c', false, true, `Unter ${fmtEuro(1000)} Mehrbetrag`],
  ])
  expect(rows[2]?.statusNotes[0]).toBe('Zugang ab 04.01.2027')
  // Ohne Mindestbetrag (Vorgabe) bleibt jede mögliche Erhöhung möglich
  expect(overviewViewRows([overviewRow({ increaseCents: 1 })], null)[0]?.nowPossible).toBe(true)
})

test('#1067 Filter „Jetzt möglich“ und Größe; Sortierung nach Mehrbetrag, leere unten', () => {
  const rows = overviewViewRows([
    overviewRow({ tenancyId: 'klein', increaseCents: 500, areaM2: 35 }),
    overviewRow({ tenancyId: 'gross', increaseCents: 9000, areaM2: 85 }),
    overviewRow({ tenancyId: 'fehlt', status: 'missing', needs: ['rentAtCapDate'], cap: null, increaseCents: null }),
    overviewRow({ tenancyId: 'zimmer', increaseCents: 2000, areaM2: 20, room: true }),
  ], 1000)
  const spec = overviewSpec({ all: false })
  const shown = (filters: string[]) => { const r = applyTable(rows, spec, { sort: null, query: '', filters }); return r.rows.filter((x) => r.shown.has(x.key)).map((x) => x.key) }
  expect(shown(['now'])).toEqual(['gross', 'zimmer'])
  expect(shown(['size-40'])).toEqual(['klein'])
  expect(shown(['missing'])).toEqual(['fehlt'])
  const sorted = applyTable(rows, spec, { sort: { column: 'increase', dir: 'desc' }, query: '', filters: [] }).rows.map((r) => r.key)
  expect(sorted).toEqual(['gross', 'zimmer', 'klein', 'fehlt'])
})

test('#1067 Stand: fehlende Angaben kurz benannt, offenes Verlangen, Vergleichswohnung, Indexmiete', () => {
  const [missing, open, index] = overviewViewRows([
    overviewRow({ status: 'missing', needs: ['rentKind', 'rentAtCapDate'] }),
    overviewRow({ status: 'open', openIncrease: { status: 'sent', effectiveFrom: '2027-02' }, comparableIn: 2 }),
    overviewRow({ status: 'index', rentKind: 'index', cap: null, increaseCents: null, earliestReceivedOn: '2027-01-02' }),
  ], null)
  expect([missing?.statusLabel, missing?.statusNotes]).toEqual(['Angaben fehlen', ['Art der Miete, Miete am Stichtag der Kappungsgrenze']])
  expect(open?.statusLabel).toBe('Verlangen versandt, ab Februar 2027')
  expect(open?.statusNotes).toEqual(['Dient als Vergleichswohnung in 2 offenen Verlangen'])
  expect(index?.statusLabel).toBe('Indexmiete')
  expect(index?.statusNotes[0]).toBe('Anpassung: Zugang frühestens am 02.01.2027')
})

test('#1067 Mehrbetrag: mit Vergleichsmiete „auf“ den Höchstbetrag, ohne „höchstens auf“ die Kappungsgrenze; je m² nicht bei Inklusivmiete', () => {
  const [withCmp] = overviewViewRows([overviewRow({ maxCents: 54000, increaseCents: 4000, comparisonLimitCents: 54000 })], null)
  expect(withCmp && increaseText(withCmp, true)).toEqual({ main: `+ ${fmtEuro(4000)}`, sub: `auf ${fmtEuro(54000)}` })
  const [without] = overviewViewRows([overviewRow({})], null)
  expect(without && increaseText(without, false)).toEqual({ main: `+ ${fmtEuro(10000)}`, sub: `höchstens auf ${fmtEuro(60000)}` })
  expect(without?.headroomCents).toBe(10000)
  expect(overviewViewRows([overviewRow({ inclusive: true })], null)[0]?.perM2Cents).toBeNull()
})

test('#1067 Eingaben: Mindestbetrag und Vergleichsmiete gelesen, Unlesbares nicht gemerkt', () => {
  expect(minimumCents('10')).toBe(1000)
  expect(minimumCents('12,50 €')).toBe(1250)
  expect(minimumCents('')).toBeNull()
  expect(minimumProblem('abc')).toMatch(/Betrag über 0/)
  expect(minimumProblem('')).toBeNull()
  expect(readMinimum('abc')).toBe('')
  expect(readMinimum('15')).toBe('15')
  expect(readMinimum(null)).toBe('')
  expect(comparisonCents('9,80')).toBe(980)
  expect(comparisonCents('')).toBeNull()
  expect(comparisonCents('0')).toBeUndefined()
})

// ---------- Durchsicht ----------

test('#1067 Durchsicht M1: Ausgeschlossen und offenes Verlangen zeigen keinen Mehrbetrag', () => {
  const rows = overviewViewRows([overviewRow({ status: 'excluded', reason: 'Der Vertrag schließt Mieterhöhungen aus (§ 557 Abs. 3 BGB).' }), overviewRow({ status: 'open', openIncrease: { status: 'draft', effectiveFrom: '2027-02' } })], null, true)
  for (const r of rows) expect(increaseText(r, true)).toEqual({ main: '', sub: null })
})

test('#1067 Durchsicht: Ohne Vergleichsmiete sagt „Jetzt möglich“, dass die Vergleichsmiete nicht geprüft ist', () => {
  expect(overviewViewRows([overviewRow({})], null, false)[0]?.statusNotes).toEqual(['Vergleichsmiete nicht geprüft'])
  expect(overviewViewRows([overviewRow({})], null, true)[0]?.statusNotes).toEqual([])
})

test('#1067 Durchsicht S3: Die Kappungsgrenze nennt ihren Satz, ohne Angabe am Objekt mit dem Hinweis', () => {
  expect(capNote(overviewRow({}))).toBe('mit 20 %')
  expect(capNote(overviewRow({ rentCapUnknown: true, cap: { ...cap(57500), percent: 15, reduced: true } }))).toBe('mit 15 %, Verordnung am Objekt nicht angegeben')
})

// ---------- #1044: Auswahl für eine Gruppe ----------

test('#1044 Auswahl: wählbar ist eine Vergleichsmiete, die gehen kann oder der nur eine Angabe der Zeile fehlt; sonst der Grund', () => {
  for (const over of [{ status: 'now' }, { status: 'later' }, { status: 'notAbove', reason: 'x' }, { status: 'missing', needs: ['rentAtCapDate'] }, { status: 'missing', needs: ['operatingCosts', 'comparisonRent'] }] as Partial<RentIncreaseOverviewRow>[]) {
    expect(groupSelectable(overviewRow(over), '2026-11-20'), JSON.stringify(over)).toBeNull()
  }
  expect(groupSelectable(overviewRow({ status: 'index', rentKind: 'index' }), '2026-11-20')).toBe('Indexmiete: Sie passen sie einzeln im Fenster „Mieterhöhung“ an.')
  // Integrationsdurchsicht S2: Staffelmiete nur während der Laufzeit gesperrt, mit dem Satz des Fensters; nach der
  // letzten Stufe wählbar wie im Fenster
  expect(groupSelectable(overviewRow({ status: 'later', rentKind: 'staggered', staggeredLastFrom: '2027-01' }), '2026-11-20')).toBe('Staffelmiete: Während der Laufzeit der Staffelmiete ist eine Erhöhung bis zur Vergleichsmiete ausgeschlossen (§ 557a Abs. 2 Satz 2 BGB). Die letzte Stufe gilt ab Januar 2027.')
  expect(groupSelectable(overviewRow({ status: 'now', rentKind: 'staggered', staggeredLastFrom: '2025-01' }), '2026-11-20')).toBeNull()
  expect(groupSelectable(overviewRow({ status: 'excluded', reason: 'Der Vertrag schließt Mieterhöhungen aus.' }), '2026-11-20')).toBe('Ausgeschlossen: Der Vertrag schließt Mieterhöhungen aus.')
  expect(groupSelectable(overviewRow({ status: 'open', openIncrease: { status: 'draft', effectiveFrom: '2027-02' } }), '2026-11-20')).toBe('Für dieses Mietverhältnis ist schon ein Verlangen offen.')
  expect(groupSelectable(overviewRow({ status: 'missing', rentKind: null, needs: ['rentKind'] }), '2026-11-20')).toBe('Angaben fehlen: Art der Miete. Ergänzen Sie sie am Mietverhältnis.')
})

test('#1044 Gruppe bilden: mindestens zwei, Zimmer und Wohnungen nicht gemischt', () => {
  expect(groupSelectionProblem([overviewRow({ tenancyId: 'a' })])).toBe('Wählen Sie mindestens zwei Mietverhältnisse.')
  expect(groupSelectionProblem([overviewRow({ tenancyId: 'a' }), overviewRow({ tenancyId: 'b' })])).toBeNull()
  expect(groupSelectionProblem([overviewRow({ tenancyId: 'a' }), overviewRow({ tenancyId: 'b', room: true })])).toBe('Zimmer und Wohnungen haben verschiedene Vergleichswohnungen; bilden Sie je eine Gruppe.')
})

test('#1154 Runde: filtern, gruppieren und in Druck und Datei nur, wenn es eine gibt; gruppiert nach der jüngsten', () => {
  const data = [overviewRow({ tenancyId: 'a' }), overviewRow({ tenancyId: 'b' }), overviewRow({ tenancyId: 'c' })]
  const rounds = [
    { id: 'neu', name: 'Mieterhöhung Dezember 2026', createdOn: '2026-12-20', letters: [{ tenancyId: 'a', status: 'draft' as const }] },
    { id: 'alt', name: 'Mieterhöhung März 2023', createdOn: '2023-03-01', letters: [{ tenancyId: 'a', status: 'agreed' as const }, { tenancyId: 'b', status: 'agreed' as const }] },
  ]
  const none = overviewSpec({ all: false })
  expect([none.filters?.some((f) => f.group === 'Runde'), none.groupings?.some((g) => g.id === 'round'), none.columns.some((c) => c.id === 'round')]).toEqual([false, false, false])
  const spec = overviewSpec({ all: false, rounds })
  const rows = overviewViewRows(data, null)
  const shown = (filters: string[]) => { const r = applyTable(rows, spec, { sort: null, query: '', filters }); return r.rows.filter((x) => r.shown.has(x.key)).map((x) => x.key) }
  expect(shown(['round-alt'])).toEqual(['a', 'b'])
  expect(shown(['round-neu'])).toEqual(['a'])
  const grouping = spec.groupings?.find((g) => g.id === 'round')
  expect(rows.map((r) => grouping?.of(r)?.label ?? null)).toEqual(['Mieterhöhung Dezember 2026', 'Mieterhöhung März 2023', null])
  const column = spec.columns.find((c) => c.id === 'round')
  expect(column?.in).toEqual(['print', 'csv'])
  expect(rows.map((r) => column?.value(r))).toEqual(['Mieterhöhung Dezember 2026, Mieterhöhung März 2023', 'Mieterhöhung März 2023', null])
})
