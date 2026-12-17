// @vitest-environment jsdom
// Erste Schritte (#447): Ein Prüfer ohne Vorwissen bog im Cockpit an drei Stellen falsch ab. Die Angaben des Vermieters
// gehörten zu keinem Schritt, der erste „Nächste Schritt“ nannte nur das Hochladen, und eine Anleitung für den Anfang
// war vom leeren Cockpit aus nicht zu finden.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Settings, Settlement, Statement, Tenancy, Unit, UpdateStatus } from '../types'
import { PeriodProvider } from '../period'
import { calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { GUIDES } from '../../../shared/guides.ts'
import Cockpit from './Cockpit'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const STATEMENT: Statement = {
  tenancyId: 't1', unitId: 'u1', tenantName: 'Müller', unitName: 'EG', persons: 1, days: 365, personDays: 365,
  periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
  prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0,
}
const TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
}
const settings = (patch: Partial<Settings> = {}) => ({ landlordName: '', iban: '', paymentDeadlineDays: 30, ...patch }) as Settings

let settlement: Settlement
let propertyLandlord: string | null
let propertyName: string
let propertyAddress: string

beforeEach(() => {
  propertyLandlord = null
  propertyName = 'Lindenweg 12'
  propertyAddress = 'Lindenweg 12, 12345 Musterstadt'
  settlement = {
    year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null, statements: [STATEMENT],
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: propertyName, kind: 'mfh', address: propertyAddress, landlordName: propertyLandlord, iban: null, paymentDeadlineDays: null }])
    if (path === `/api/settlement/${YEAR}`) return json(settlement)
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (o: { settings: Settings | null; units?: Unit[]; tenancies?: Tenancy[]; onNavigate?: (tab: string, focus?: unknown) => void; onOpenGuide?: (id: string) => void }) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider>
        <Cockpit units={o.units ?? UNITS} tenancies={o.tenancies ?? [TENANCY]} settings={o.settings} updateStatus={null} reload={async () => {}} onNavigate={o.onNavigate ?? (() => {})} onOpenGuide={o.onOpenGuide} />
      </UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)
const row = (title: string) => screen.getByText(title, { selector: '.check-title' }).closest('.check-row') as HTMLElement

test('ohne Namen des Vermieters: die Checkliste nennt „Vermieter und Bankverbindung“ gelb und springt in die Einstellungen', async () => {
  const navigate = vi.fn()
  page({ settings: settings(), onNavigate: navigate })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  const r = row('Vermieter und Bankverbindung')
  expect(r.className).toContain('gelb')
  expect(r.textContent).toContain('Name des Vermieters fehlt')
  fireEvent.click(r)
  expect(navigate).toHaveBeenCalledWith('einstellungen', { kind: 'section', section: 'landlord' })
})

test('führt das Objekt einen eigenen Vermieter, springt die Zeile zu dessen Angaben am Objekt', async () => {
  propertyLandlord = ''
  const navigate = vi.fn()
  page({ settings: settings({ landlordName: 'Erika Muster' }), onNavigate: navigate })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  fireEvent.click(await screen.findByText('Vermieter eintragen →', undefined, SLOW))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'property', part: 'landlord' })
})

const progress = () => screen.getByText(/von \d+ erledigt/).textContent

test('die Zeile zählt in keinem Zustand zum Fortschritt: Der Nenner springt nicht, ohne Anschrift bleibt sie grün und ruhig', async () => {
  const states: [Settings, string][] = [
    [settings(), 'gelb'],
    [settings({ landlordName: 'Erika Muster' }), 'gruen'],
    [settings({ landlordName: 'Erika Muster', landlordAddress: 'Weg 1, 12345 Ort' }), 'gruen'],
  ]
  const seen: (string | null)[] = []
  for (const [s, level] of states) {
    const { unmount } = page({ settings: s })
    await screen.findByText('Fertigstellung', undefined, SLOW)
    expect(row('Vermieter und Bankverbindung').className).toContain(level)
    seen.push(progress())
    unmount()
  }
  expect(new Set(seen).size).toBe(1)
  // Ohne Einstellungen fehlt die Zeile; der Fortschritt ist derselbe
  page({ settings: null })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  expect(progress()).toBe(seen[0])
})

test('ohne Namen ist die Zeile kein „Nächster Schritt“ und kein offener Punkt; mit eigener Unterschrift im Anschreiben ist sie grün', async () => {
  const { unmount } = page({ settings: settings() })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  expect(screen.queryByRole('button', { name: /Nächster Schritt: Vermieter eintragen/ })).toBeNull()
  unmount()
  const letter = { texts: { signature: 'Erika Muster, Hausverwaltung in eigener Sache' } }
  settlement = { ...settlement, letters: { t1: letter } as unknown as Settlement['letters'] }
  page({ settings: settings() })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  const r = row('Vermieter und Bankverbindung')
  expect(r.className).toContain('gruen')
  expect(r.textContent).toContain('eigene Unterschrift')
})

test('ohne geladene Einstellungen und nach dem Abschluss keine Zeile: abgeschlossen ist der Absender eingefroren', async () => {
  const { unmount } = page({ settings: null })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  expect(screen.queryByText('Vermieter und Bankverbindung')).toBeNull()
  unmount()
  settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-02-01T10:00:00.000Z`, sentAt: null } as Settlement['closed'] }
  page({ settings: settings() })
  // #762: nach dem Abschluss heißt die Karte „Nach dem Abschluss“
  await screen.findByText('Nach dem Abschluss', undefined, SLOW)
  expect(screen.queryByText('Vermieter und Bankverbindung')).toBeNull()
})

test('ohne Kosten nennt die Zeile „Kosten erfasst“ beide Wege, Hochladen und von Hand', async () => {
  page({ settings: settings() })
  await screen.findByText('Fertigstellung', undefined, SLOW)
  expect(row('Kosten erfasst').textContent).toContain('erfassen Sie die Kosten von Hand auf der Seite Kosten mit „+ Kostenposition anlegen“')
})

test('leeres Cockpit: Verweis auf die Anleitung zur ersten Abrechnung, und neben „Belege erfassen“ der Weg von Hand', async () => {
  settlement = { ...settlement, statements: [] }
  const openGuide = vi.fn()
  const navigate = vi.fn()
  const { unmount } = page({ settings: settings(), units: [], tenancies: [], onOpenGuide: openGuide, onNavigate: navigate })
  fireEvent.click(await screen.findByRole('button', { name: `Anleitung: ${GUIDES.firstSettlement.title}` }, SLOW))
  expect(openGuide).toHaveBeenCalledWith('firstSettlement')
  expect(screen.queryByRole('button', { name: 'Kosten von Hand erfassen' })).toBeNull()
  unmount()
  // Mietverhältnis vorhanden, aber nicht im Zeitraum: der dritte Schritt des Leerzustands
  page({ settings: settings(), tenancies: [{ ...TENANCY, end: '2020-12-31' }], onNavigate: navigate })
  fireEvent.click(await screen.findByRole('button', { name: 'Kosten von Hand erfassen' }, SLOW))
  expect(navigate).toHaveBeenCalledWith('kosten', { kind: 'new', what: 'costItem' })
  // Ohne Weg in die Hilfe (Seitentest ohne App) kein toter Knopf
  expect(screen.queryByRole('button', { name: /^Anleitung:/ })).toBeNull()
})

// #1001, Bedienwege (#991): Der frische Bestand hat ein Objekt ohne Bezeichnung und Adresse; der erste Schritt fragt danach.
test('erster Start: „Objekt benennen“ vor „Wohnung anlegen“, der Knopf öffnet das Objekt in den Stammdaten', async () => {
  settlement = { ...settlement, statements: [] }
  propertyName = ''
  propertyAddress = ''
  const navigate = vi.fn()
  page({ settings: settings(), units: [], tenancies: [], onNavigate: navigate })
  fireEvent.click(await screen.findByRole('button', { name: 'Objekt benennen' }, SLOW))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'property', part: 'name' })
  expect(screen.queryByRole('button', { name: 'Wohnung anlegen' })).toBeNull()
})

// #765 Punkt 3: Im leeren Cockpit steht der erste Schritt über der Frage zu neuen Versionen; wer Mietfuchs zum ersten Mal
// öffnet, sieht zuerst, womit er anfängt.
test('leeres Cockpit: „Wohnung anlegen“ und die Anleitung stehen über „Bei neuen Versionen Bescheid geben?“', async () => {
  settlement = { ...settlement, statements: [] }
  const status: UpdateStatus = { enabled: false, current: '0.19.0', mode: 'binary', desktopOffer: null, latest: null, available: false, releaseUrl: null, downloadUrl: null, checkedAt: null, error: null }
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Cockpit units={[]} tenancies={[]} settings={settings()} updateStatus={status} reload={async () => {}} onNavigate={() => {}} onOpenGuide={() => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  const first = await screen.findByRole('button', { name: 'Wohnung anlegen' }, SLOW)
  const guide = screen.getByRole('button', { name: `Anleitung: ${GUIDES.firstSettlement.title}` })
  const consent = screen.getByRole('button', { name: 'Ja, Bescheid geben' })
  const before = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
  expect(before(first, consent)).toBe(true)
  expect(before(guide, consent)).toBe(true)
})
