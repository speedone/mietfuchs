// @vitest-environment jsdom
// Seite „Berichte“ (#1099, bis #1128 „Auswertungen“): Kacheln nach Fragen, je Kachel Titel, ein Satz, der Ort und ein Knopf, der in die
// vorhandene Ansicht springt. Was nicht zum Bestand passt, fehlt oder nennt den Grund statt des Knopfs.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostsByUnit, Property, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Berichte from './Berichte'
import type { VacancyReport } from '../../../shared/vacancy.ts'
import { ViewJumpProvider, type ViewJump } from '../viewJump'

const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = [{
  id: 't1', unitId: 'u1', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
}]

let properties: Property[] = []
let calls: string[] = []
beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  calls = []
  sessionStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url))
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (String(url).split('?')[0] === '/api/properties') return json(properties)
    // Berichte, die in der Seite öffnen, bekommen eine leere, aber gültige Antwort (#1128)
    if (String(url).split('?')[0] === '/api/waste-report') {
      const q = new URLSearchParams(String(url).split('?')[1] ?? '')
      return json({ propertyId: 'p1', propertyName: 'Lindenweg', year: Number(q.get('year')), countDay: Number(q.get('countDay') ?? 1), includeSelf: q.get('includeSelf') !== '0', days: [], groups: [], sums: Array(12).fill(0), personMonths: 0 })
    }
    if (String(url).split('?')[0] === '/api/costs-by-unit') {
      const q = new URLSearchParams(String(url).split('?')[1] ?? '')
      const empty: CostsByUnit = { year: Number(q.get('year')), rows: [], totalCents: 0 }
      return json(empty)
    }
    if (String(url).startsWith('/api/vacancy/')) {
      const year = Number(String(url).slice(13, 17))
      return json({ propertyId: 'p1', propertyName: 'Haus Eins', year, window: { from: `${year}-01-01`, to: `${year}-12-31` }, daysInYear: 365, units: [], arrears: [], arrearsAsOf: `${year}-12-31`, arrearsError: null, totals: { lostRentCents: 0, arrearsCents: 0 } } satisfies VacancyReport)
    }
    // Das Ergebnis je Mieter prüft TenantOverviewReport.test.tsx; hier genügt, dass der Bericht ohne Daten steht
    // Ebenso die übrigen Berichte über mehrere Jahre: Eine leere Liste wäre keine gültige Antwort und ließe sie abstürzen
    if (/^\/api\/(settlement-overview|rent-history|tax\/overview\/years|cost-per-area|result-history|maintenance-history)/.test(String(url))) return new Response(JSON.stringify({ error: 'Nicht in diesem Test.' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (units: Unit[] = UNITS, tenancies: Tenancy[] = TENANCIES, jump: ViewJump | null = null, onJumpDone = () => {}) => {
  const navigate = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><ViewJumpProvider value={jump} onDone={onJumpDone}>
    <main><Berichte units={units} tenancies={tenancies} onNavigate={navigate} /></main>
  </ViewJumpProvider></UIProvider></PropertyProvider></PeriodProvider>)
  return navigate
}
const linkList = () => (screen.getByRole('heading', { name: 'Zahlen in den Arbeitsseiten', level: 2 }).closest('section')?.querySelector('ul') ?? expect.fail('Liste fehlt')) as HTMLElement
const tile = (title: string) => (screen.getByRole('heading', { name: title, level: 3 }).closest('li') ?? expect.fail(`Kachel ${title} fehlt`)) as HTMLElement

test('Berichte als Kacheln nach Fragen, darunter die Zahlen in den Arbeitsseiten als Liste; die Seite lädt nichts außer den Objekten', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
    'Was kostet mein Haus?', 'Was ergibt die Abrechnung?', 'Wo ist Luft bei der Miete?', 'Wie ist belegt?', 'Steuer', 'Zahlen in den Arbeitsseiten',
  ])
  // #1128, Schritt 3: Kacheln nur für Berichte, die in der Seite stehen; jede mit „Ansehen“
  expect(within(tile('Kosten je Wohnung')).getByRole('button', { name: 'Ansehen (Kosten je Wohnung)' })).toBeTruthy()
  expect(within(tile('Ergebnis je Mieter')).getByRole('button', { name: 'Ansehen (Ergebnis je Mieter)' })).toBeTruthy()
  expect(within(tile('Belegung')).getByRole('button', { name: 'Ansehen (Belegung)' })).toBeTruthy()
  expect(within(tile('Müllmeldung')).getByRole('button', { name: 'Ansehen (Müllmeldung)' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Kosten im Überblick und zum Vorjahr' })).toBeNull()
  // Die Sprünge stehen kompakt in einer Liste, je Zeile Titel, Satz und Knopf
  const links = within(linkList())
  expect(links.getAllByRole('listitem').map((li) => li.querySelector('strong')?.textContent)).toEqual([
    'Kosten im Überblick und zum Vorjahr', 'Zahlungen je Monat', 'Nachzahlungen und Guthaben aus Abrechnungen', 'Kautionen', 'Mieterhöhungen im Überblick', 'Anlage V',
  ])
  expect(links.getByText(/^Die Kosten des Zeitraums nach Kostenart/)).toBeTruthy()
  expect(links.getByRole('button', { name: 'Zu Kosten · Überblick & Vorjahr → (Kosten im Überblick und zum Vorjahr)' })).toBeTruthy()
  // Ein Objekt: ohne „Ergebnis aller Objekte“ und ohne die Rückstände über alle Objekte
  expect(screen.queryByRole('heading', { name: 'Ergebnis aller Objekte' })).toBeNull()
  expect(screen.queryByText('Mietrückstände')).toBeNull()
  expect(calls.map((u) => u.split('?')[0])).toEqual(['/api/properties'])
})

test('die Knöpfe der Liste springen in Seite und Reiter', async () => {
  const navigate = page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  const links = within(linkList())
  fireEvent.click(links.getByRole('button', { name: /\(Nachzahlungen und Guthaben aus Abrechnungen\)$/ }))
  expect(navigate).toHaveBeenLastCalledWith('mietkonto:zahlungen', { kind: 'section', section: 'settlementClaims' })
  fireEvent.click(links.getByRole('button', { name: /\(Anlage V\)$/ }))
  expect(navigate).toHaveBeenLastCalledWith('steuer', undefined)
})

test('zwei aktive Objekte: die Mietrückstände im Cockpit; ein archiviertes zählt nicht', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const navigate = page()
  await screen.findByRole('heading', { name: 'Ergebnis je Mieter' })
  // #1144: ein Bericht statt zweier Kacheln
  expect(screen.queryByRole('heading', { name: 'Ergebnis aller Objekte' })).toBeNull()
  fireEvent.click(within(linkList()).getByRole('button', { name: /^Zu Cockpit · Alle Objekte →/ }))
  expect(navigate).toHaveBeenLastCalledWith('cockpit', { kind: 'section', section: 'rentArrears' })
  cleanup()

  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei', { archivedOn: '2026-01-01' })]
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  expect(within(linkList()).queryByRole('button', { name: /^Zu Cockpit · Alle Objekte →/ })).toBeNull()
})

test('ohne Wohnung und Mietverhältnis: der Grund statt des Knopfs, keine gesperrten Knöpfe', async () => {
  page([], [])
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  const byUnit = within(tile('Kosten je Wohnung'))
  expect(byUnit.getByText('Erst mit einer Wohnung in den Stammdaten.')).toBeTruthy()
  expect(byUnit.queryByRole('button')).toBeNull()
  const increases = within(linkList()).getByText('Mieterhöhungen im Überblick').closest('li') as HTMLElement
  expect(within(increases).getByText('Erst mit einem Mietverhältnis.')).toBeTruthy()
  expect(within(increases).queryByRole('button')).toBeNull()
  expect(screen.getAllByRole('button').every((b) => !(b as HTMLButtonElement).disabled)).toBe(true)
})

// #1128, Schritt 2: Ein Bericht öffnet sich in der Seite statt in einem Seitenfenster, über die ganze Breite; „← Alle
// Berichte“ führt zu den Kacheln zurück, der Fokus auf den Knopf der Kachel.
test('„Ansehen“ zeigt den Bericht in der Seite, „Alle Berichte“ führt zurück zur Kachel', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  fireEvent.click(within(tile('Leerstand und Mietausfall')).getByRole('button', { name: 'Ansehen (Leerstand und Mietausfall)' }))
  const report = await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(within(report).getByRole('heading', { name: 'Leerstand und Mietausfall', level: 2 }))
  // Die Kacheln stehen nicht daneben
  expect(screen.queryByRole('heading', { name: 'Was kostet mein Haus?' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(screen.queryByRole('region', { name: 'Leerstand und Mietausfall' })).toBeNull()
  expect(document.activeElement).toBe(within(tile('Leerstand und Mietausfall')).getByRole('button'))
})

test('ein Sprung „berichte:vacancy“ öffnet den Bericht und gilt dann als erledigt', async () => {
  const done = vi.fn()
  page(UNITS, TENANCIES, { tab: 'berichte', view: 'vacancy', seq: 1 }, done)
  expect(await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })).toBeTruthy()
  expect(done).toHaveBeenCalled()
})

// Durchsicht zu #1128 M1: Ein Wechsel von Objekt oder Zeitraum hängt die Seite neu ein; der offene Bericht bleibt (je
// Sitzung gemerkt wie die Reiter), „← Alle Berichte“ vergisst ihn.
test('der offene Bericht übersteht das neue Einhängen der Seite, „Alle Berichte“ vergisst ihn', async () => {
  page()
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  fireEvent.click(within(tile('Leerstand und Mietausfall')).getByRole('button'))
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  cleanup()
  page()
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  cleanup()
  page()
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
})

// Durchsicht #1128 Schritt 3: Ein gemerkter Bericht, der zum Bestand nicht mehr passt (anderes Objekt ohne Wohnung),
// öffnet nicht von selbst; die Kacheln nennen den Grund.
test('ein gemerkter Bericht, dessen Kachel einen Grund zeigt, öffnet nicht von selbst', async () => {
  sessionStorage.setItem('mietfuchs.berichte.bericht', 'occupancy')
  page([], [])
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  expect(screen.queryByRole('button', { name: '← Alle Berichte' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Wie ist belegt?', level: 2 })).toBeTruthy()
})

// Passt der Bestand nicht mehr zum offenen Bericht (etwa die letzte Wohnung gelöscht), steht nach „Alle Berichte“ statt
// des Knopfs der Grund; der Fokus geht dann auf den Seitentitel, nicht ins Nichts.
test('ohne Knopf an der Kachel geht der Fokus nach „Alle Berichte“ auf den Seitentitel', async () => {
  const tree = (units: Unit[]) => (
    <PeriodProvider><PropertyProvider><UIProvider>
      <main><Berichte units={units} tenancies={[]} onNavigate={vi.fn()} /></main>
    </UIProvider></PropertyProvider></PeriodProvider>
  )
  const { rerender } = render(tree(UNITS))
  await screen.findByRole('heading', { name: 'Berichte', level: 1 })
  fireEvent.click(within(tile('Leerstand und Mietausfall')).getByRole('button'))
  await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  rerender(tree([]))
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Berichte', level: 1 }))
})

// Integrationsdurchsicht #1128: Ein Bericht, den ein Sprung geöffnet hat (Knopf am alten Ort, Suche), wird nicht gemerkt;
// ein späterer Klick auf „Berichte“ in der Seitenleiste zeigt die Kacheln. Gemerkt wird nur, was die Kachel geöffnet hat.
test('ein Bericht aus einem Sprung wird nicht gemerkt', async () => {
  page(UNITS, TENANCIES, { tab: 'berichte', view: 'occupancy', seq: 1 })
  await screen.findByRole('region', { name: 'Belegung' })
  cleanup()
  page()
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(screen.queryByRole('button', { name: '← Alle Berichte' })).toBeNull()
})

// Integrationsdurchsicht #1128: Ein Sprung in einen Bericht, der zum Bestand nicht passt, zeigt die Kacheln (mit dem
// Grund) statt eines leeren Berichts und gilt trotzdem als erledigt.
test.each([
  ['tenantResultsAll', 'Ergebnis aller Objekte', UNITS],
  ['occupancy', 'Belegung', []],
  ['wasteReport', 'Müllmeldung', []],
] as const)('ein Sprung „berichte:%s“, der nicht passt, zeigt die Kacheln', async (view, title, units) => {
  const done = vi.fn()
  page([...units], [], { tab: 'berichte', view, seq: 1 }, done)
  await screen.findByRole('heading', { name: 'Wie ist belegt?', level: 2 })
  await waitFor(() => expect(done).toHaveBeenCalled())
  expect(screen.queryByRole('region', { name: title })).toBeNull()
  expect(screen.queryByRole('button', { name: '← Alle Berichte' })).toBeNull()
  if (units.length === 0) expect(within(tile(title)).getByText('Erst mit einer Wohnung in den Stammdaten.')).toBeTruthy()
})

// #1144: Der Knopf „Ergebnis aller Objekte ansehen“ der Abrechnung öffnet „Ergebnis je Mieter“ mit allen Objekten.
test('der Sprung „berichte:tenantResultsAll“ öffnet „Ergebnis je Mieter“ mit „Alle Objekte“, die Kontextzeile sagt es', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  page(UNITS, TENANCIES, { tab: 'berichte', view: 'tenantResultsAll', seq: 1 })
  const report = within(await screen.findByRole('region', { name: 'Ergebnis je Mieter' }))
  await waitFor(() => expect((report.getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement).value).toBe('all'))
  expect(screen.getByTestId('page-context').textContent).toMatch(/^Alle Objekte · Abrechnungsjahr \d{4}$/)
  await waitFor(() => expect(calls.some((c) => c.includes('scope=all'))).toBe(true))
  expect(calls.some((c) => c.includes('scope=property'))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  await waitFor(() => expect(screen.getByTestId('page-context').textContent).toMatch(/^Haus Eins · /))
})
test('ein gemerktes „Ergebnis aller Objekte“ aus einer früheren Version öffnet nichts', async () => {
  sessionStorage.setItem('mietfuchs.berichte.bericht', 'tenantResultsAll')
  page()
  await screen.findByRole('heading', { name: 'Was kostet mein Haus?' })
  expect(screen.queryByRole('button', { name: '← Alle Berichte' })).toBeNull()
})

// Durchsicht zu #1128 N4: Ein Sprung auf den schon offenen Bericht setzt den Fokus wieder auf seinen Titel.
test('ein Sprung auf den offenen Bericht setzt den Fokus auf seinen Titel', async () => {
  const tree = (jump: ViewJump) => (
    <PeriodProvider><PropertyProvider><UIProvider><ViewJumpProvider value={jump} onDone={() => {}}>
      <Berichte units={UNITS} tenancies={TENANCIES} onNavigate={vi.fn()} />
    </ViewJumpProvider></UIProvider></PropertyProvider></PeriodProvider>
  )
  const { rerender } = render(tree({ tab: 'berichte', view: 'vacancy', seq: 1 }))
  const report = await screen.findByRole('region', { name: 'Leerstand und Mietausfall' })
  const title = within(report).getByRole('heading', { level: 2, name: 'Leerstand und Mietausfall' })
  screen.getByRole('button', { name: '← Alle Berichte' }).focus()
  rerender(tree({ tab: 'berichte', view: 'vacancy', seq: 2 }))
  await waitFor(() => expect(document.activeElement).toBe(title))
})

// #1128, Schritt 3: Die Berichte, die vorher ein Reiter oder ein Fenster anderer Seiten waren, stehen hier; ihr früherer
// Ort führt mit `berichte:<Kennung>` hinein.
test.each([
  ['costsByUnit', 'Kosten je Wohnung'], ['tenantResults', 'Ergebnis je Mieter'], ['tenantResultsAll', 'Ergebnis je Mieter'],
  ['occupancy', 'Belegung'], ['vacancy', 'Leerstand und Mietausfall'], ['wasteReport', 'Müllmeldung'],
])('ein Sprung „berichte:%s“ öffnet den Bericht „%s“ in der Seite', async (view, title) => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  page(UNITS, TENANCIES, { tab: 'berichte', view, seq: 1 })
  const report = await screen.findByRole('region', { name: title })
  expect(within(report).getByRole('heading', { level: 2, name: title })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  // Erst geladen endet der Test, sonst fällt die Antwort in den nächsten (Kosten je Wohnung zeichnete sie in der CI)
  if (view === 'costsByUnit') await within(report).findByText(/keine Kosten bezahlt worden/)
})

// ---------- Der gemeinsame Filter (#1144) ----------

const setFilter = (patch: object) => sessionStorage.setItem('mietfuchs.berichte.filter', JSON.stringify({ v: 1, properties: { kind: 'current' }, time: { kind: 'default' }, filters: [], ...patch }))
const stored = () => JSON.parse(sessionStorage.getItem('mietfuchs.berichte.filter') ?? 'null') as { properties: { kind: string }; filters: string[] }

test('gesetzte Filter stehen schon auf den Kacheln, mit den Berichten, in denen sie gelten, und lassen sich dort abwählen', async () => {
  setFilter({ filters: ['usage:lager'] })
  page()
  expect(await screen.findByText('Gesetzte Filter, sie gelten in „Kosten je Wohnung“, „Instandhaltung je Objekt“, „Ergebnis je Mieter“, „Ergebnisse der Abrechnungen über die Jahre“, „Belegung“ und „Leerstand und Mietausfall“:')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Lager oder Keller: Filter entfernen' }))
  expect(screen.queryByText(/^Gesetzte Filter/)).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Berichte', level: 1 }))
  expect(stored().filters).toEqual([])
})

test('über mehrere Jahre nennt die Kontextzeile sie nach der Zählweise des Berichts', async () => {
  const context = async (view: 'surplus' | 'costPerM2' | 'resultHistory' | 'rentHistory', time: object) => {
    setFilter({ time })
    page(UNITS, TENANCIES, { tab: 'berichte', view, seq: 1 })
    await screen.findByRole('group', { name: 'Auswahl für den Bericht' })
    const text = screen.getByTestId('page-context').textContent
    cleanup()
    return text?.split(' · ').at(-1)
  }
  // Der Sprung setzt den Filter zurück: alle Jahre
  expect([await context('surplus', {}), await context('costPerM2', {}), await context('resultHistory', {}), await context('rentHistory', {})]).toEqual(['Alle Kalenderjahre', 'Alle Abrechnungsjahre', 'Alle Abrechnungsjahre', 'Alle Jahre'])
})

test('ein Sprung setzt den Filter zurück; die Kontextzeile folgt der Wahl im Bericht, die Seitenleiste nicht', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  setFilter({ properties: { kind: 'all' }, filters: ['free:yes'] })
  page(UNITS, TENANCIES, { tab: 'berichte', view: 'occupancy', seq: 1 })
  const report = within(await screen.findByRole('region', { name: 'Belegung' }))
  await waitFor(() => expect(stored()).toMatchObject({ properties: { kind: 'current' }, filters: [] }))
  expect((report.getByRole('combobox', { name: 'Objekte' }) as HTMLSelectElement).value).toBe('current')
  expect(screen.getByTestId('page-context').textContent).toBe('Haus Eins')
  const before = localStorage.getItem('mietfuchs.property')
  fireEvent.change(report.getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  expect(screen.getByTestId('page-context').textContent).toBe('Alle Objekte')
  expect(localStorage.getItem('mietfuchs.property')).toBe(before)
})
