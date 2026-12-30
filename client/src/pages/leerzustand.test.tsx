// @vitest-environment jsdom
// Leerzustände (#346, Schritt 10; UI-Durchsicht M14, N12, #341): Im leeren Bestand benennen Cockpit,
// Abrechnung und Stammdaten die fehlende Voraussetzung und führen mit einem Knopf dorthin. Kein „Entwurf“,
// keine „Frist in … Tagen“ ohne Daten, und kein gesperrter Knopf ohne sichtbaren Grund.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Settlement, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Cockpit from './Cockpit'
import Abrechnung from './Abrechnung'
import Stammdaten from './Stammdaten'
import Mietkonto from './Mietkonto'
import Steuer from './Steuer'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const YEAR = new Date().getFullYear() - 1
const EMPTY: Settlement = {
  year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 0 },
  selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null, statements: [],
}
const UNIT: Unit = { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === `/api/settlement/${YEAR}`) return json(EMPTY)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const wrap = (node: ReactNode) => render(<PeriodProvider><PropertyProvider><UIProvider>{node}</UIProvider></PropertyProvider></PeriodProvider>)

for (const [lage, units, tenancies, button, what] of [
  ['ohne Wohnung', [], [], 'Wohnung anlegen', 'unit'],
  ['mit Wohnung, ohne Mietverhältnis', [UNIT], [], 'Mietverhältnis anlegen', 'tenancy'],
] as const) {
  test(`Cockpit ${lage}: der erste Schritt mit Knopf, kein Entwurf und keine Frist`, async () => {
    const navigate = vi.fn()
    wrap(<Cockpit units={[...units]} tenancies={[...tenancies] as Tenancy[]} settings={null} updateStatus={null} reload={async () => {}} onNavigate={navigate} />)
    fireEvent.click(await screen.findByRole('button', { name: button }, SLOW))
    // Der Knopf öffnet in den Stammdaten das Formular (#554), nicht nur die Seite.
    expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'new', what })
    expect(document.querySelector('[data-empty-state]')).toBeTruthy()
    expect(screen.queryByText('Entwurf')).toBeNull()
    expect(screen.queryByText(/Frist (?:in (?:1 Tag|\d+ Tagen)|endet heute)/)).toBeNull()
    // Kein Knopf zum Erfassen der Belege, solange die Voraussetzung fehlt (N12).
    expect(screen.queryByRole('button', { name: /Belege erfassen/ })).toBeNull()
  })

  test(`Abrechnung ${lage}: der erste Schritt mit Knopf statt „bitte Stammdaten prüfen“`, async () => {
    const navigate = vi.fn()
    wrap(<Abrechnung settings={null} units={[...units]} tenancies={[...tenancies] as Tenancy[]} reload={async () => {}} onNavigate={navigate} />)
    fireEvent.click(await screen.findByRole('button', { name: button }, SLOW))
    expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'new', what })
    expect(screen.queryByText(/bitte Stammdaten prüfen/)).toBeNull()
    expect(screen.queryByText('Entwurf')).toBeNull()
    expect(screen.queryByRole('button', { name: /abschließen/ })).toBeNull()
  })
}

// Durchsicht S2: Abgeschlossen, aber nicht versendet, läuft die Frist weiter; Plakette und Zeile nennen sie.
test('Cockpit abgeschlossen ohne Versand: Frist als Plakette und in der Unterzeile, keine doppelte Zeile', async () => {
  const closed: Settlement = {
    ...EMPTY, totalCostsCents: 50000, closed: { closedAt: `${YEAR + 1}-02-01T10:00:00Z`, sentAt: null },
    statements: [{
      tenancyId: 't1', unitId: 'u1', tenantName: 'A', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`,
      rows: [], totalShareCents: 0, prepaymentCents: 0, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0, total35aCents: 0,
    }],
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === `/api/settlement/${YEAR}`) return json(closed)
    return json([])
  })
  wrap(<Cockpit units={[UNIT]} tenancies={[]} settings={null} updateStatus={null} reload={async () => {}} onNavigate={() => {}} />)
  expect(await screen.findByText(/^Abgeschlossen, Versanddatum fehlt \(Frist am 31\.12\./, {}, SLOW)).toBeTruthy()
  expect(screen.getByText(/Frist (?:in (?:1 Tag|\d+ Tagen)|endet heute)|Frist abgelaufen/)).toBeTruthy()
  expect(screen.queryByText(/noch offen: .*Abgeschlossen & versendet/)).toBeNull()
  expect(screen.getByText(/Abgeschlossen, aber Versanddatum fehlt .*Frist am 31\.12\./)).toBeTruthy()
})

test('Stammdaten ohne Wohnung: kein gesperrter Kopfknopf, der Leerzustand führt zu den Wohnungen; die Heizung wartet', async () => {
  // #991 Schritt 3: ohne Wohnung beginnt die Seite im Reiter „Objekt“; Mietverhältnisse und Heizung haben je einen Reiter.
  // Zweite Durchsicht der Einheitlichkeit: Fehlt die Voraussetzung ganz, steht wie im Mietkonto kein gesperrter Knopf oben
  // rechts, der Leerzustand führt mit Knopf hin.
  wrap(<Stammdaten units={[]} tenancies={[]} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('tab', { name: /^Mietverhältnisse/ }, SLOW))
  const go = await screen.findByRole('button', { name: 'Zu den Wohnungen' }, SLOW)
  expect(screen.queryByRole('button', { name: '+ Mietverhältnis anlegen' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Mietverhältnisse einlesen' })).toBeNull()
  fireEvent.click(go)
  expect(await screen.findByRole('tab', { name: /^Wohnungen/, selected: true })).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: /^Mietverhältnisse/ }))
  fireEvent.click(screen.getByRole('tab', { name: /^Heizung/ }))
  expect(screen.queryByRole('button', { name: 'Heizung einrichten' })).toBeNull()
  expect(await screen.findByText(/sobald Sie die Wohnungen angelegt haben/)).toBeTruthy()
})

// Systemprüfung, Leerzustände ohne Weg: Mietkonto und Steuer nannten die fehlende Voraussetzung ohne Knopf.
test('Mietkonto ohne Mietverhältnis: der Knopf führt in die Stammdaten zum Formular', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/units') return json([UNIT])
    if (path.startsWith('/api/rentledger/')) return json({ year: YEAR, rows: [], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } })
    return json([])
  })
  const navigate = vi.fn()
  wrap(<Mietkonto onNavigate={navigate} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Mietverhältnis anlegen' }, SLOW))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'new', what: 'tenancy' })
  expect(document.querySelector('[data-empty-state]')?.textContent).toMatch(new RegExp(`Für ${YEAR} gibt es keine Mietverhältnisse`))
  // Bedienprüfung (#991): kein gesperrter „+ Zahlung anlegen“ ohne Grund neben dem Weg des Leerzustands
  expect(screen.queryByRole('button', { name: '+ Zahlung anlegen' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Monate als bezahlt erfassen/ })).toBeNull()
})

test('Steuer ohne Kosten: „Belege erfassen“ führt in den Eingang und wird nicht gedruckt', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path.startsWith('/api/taxreport/')) return json({
      year: YEAR,
      income: { baseRentSollCents: 0, inclusiveRentSollCents: 0, prepaymentSollCents: 0, flatRateSollCents: 0, prepaymentSettlementCents: 0, prepaymentOverridden: false, sollCents: 0, paidCents: 0, settlementBackPaymentsCents: 0, settlementRefundsCents: 0, tenanciesWithSoll: 0, tenanciesWithoutPayment: 0 },
      expenses: { groups: [], totalCents: 0, privateCents: 0, deductibleCents: 0, labor35aCents: 0, items: [], unstatedCount: 0 },
      movedOut: [], selfUseChangedInYear: false, closedSelfUseDiffers: false, closedItemsChanged: 0, reserveContributionCents: 0, reserveSuspects: [], totalAreaM2: 80, selfUsedAreaM2: 0,
      selfOccupiedExists: false, excludedExists: false, selfUsedShareCents: 0, surplusSollCents: 0, surplusPaidCents: 0, costModels: { tenancies: 0, inclusive: 0, partlyInclusive: 0, flatRate: 0 }, settlementPeriods: [],
    })
    return json([])
  })
  const navigate = vi.fn()
  wrap(<Steuer settings={null} units={[UNIT]} onNavigate={navigate} />)
  const button = await screen.findByRole('button', { name: 'Belege erfassen' }, SLOW)
  expect(button.closest('.no-print')).toBeTruthy()
  fireEvent.click(button)
  expect(navigate).toHaveBeenCalledWith('eingang', undefined)
})
