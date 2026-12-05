// @vitest-environment jsdom
// #758: Jede Seite, die Daten lädt, hat vier Zustände, und in jedem steht etwas Eindeutiges da: lädt, Daten, Daten leer,
// Fehler beim Laden. Vor dem Laden nie ein Leerzustand („Noch keine …“), nach einem Fehler nie ein leerer Bereich; ein
// Ladefehler nennt, was nicht geladen wurde, sagt den Satz des Servers und bietet „Erneut versuchen“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import type { Settlement, Unit } from '../types'
import { calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import Cockpit from './Cockpit'
import Zaehler from './Zaehler'
import Kosten from './Kosten'
import Mietkonto from './Mietkonto'
import Kontoauszug from './Kontoauszug'
import Heizkosten from './Heizkosten'
import Abrechnung from './Abrechnung'
import Uebersicht from './Uebersicht'
import Steuer from './Steuer'
import Verlauf from './Verlauf'
import Belege from './Belege'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const SERVER_SENTENCE = 'Die Datenbank ist gerade gesperrt. Bitte versuchen Sie es gleich noch einmal.'

const YEAR = new Date().getFullYear() - 1
const EMPTY_SETTLEMENT: Settlement = {
  year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 0 },
  selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null, statements: [],
}

type Mode = 'pending' | 'failing' | 'empty'
let mode: Mode = 'pending'
let asked = 0
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

beforeEach(() => {
  mode = 'pending'
  asked = 0
  vi.stubGlobal('fetch', (url: string) => {
    asked += 1
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return Promise.resolve(json(200, [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]))
    if (mode === 'pending') return new Promise<Response>(() => {})
    if (mode === 'failing') return Promise.resolve(json(503, { error: SERVER_SENTENCE }))
    // Leerer, aber vorhandener Bestand: Listen leer, Objekte mit ihren leeren Formen
    if (/^\/api\/settlement\/[^/]+$/.test(path)) return Promise.resolve(json(200, EMPTY_SETTLEMENT))
    if (path === '/api/costs-by-unit') return Promise.resolve(json(200, { year: YEAR, totalCents: 0, rows: [] }))
    if (path.startsWith('/api/rentledger/')) return Promise.resolve(json(200, { rows: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0 } }))
    return Promise.resolve(json(200, []))
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = (node: ReactNode) => render(<PeriodProvider><PropertyProvider><UIProvider>{node}</UIProvider></PropertyProvider></PeriodProvider>)

// Was ein Leerzustand sagen würde: davon darf vor dem Laden und nach einem Fehler nichts da sein
const EMPTY_TEXT = /Noch keine|noch keine Kosten|Noch kein |Legen Sie zuerst|Alles erledigt|Noch nichts für|Keine Änderung|Für diese Auswahl sind keine Kosten/

// [Seite, was geladen wird, Seite, Bereich im DOM (Belege hält beide Ansichten), ob ein leerer Bestand sich darstellen lässt]
const PAGES: [string, string, () => ReactNode, string?, boolean?][] = [
  ['Cockpit', 'den Abrechnungsstand', () => <Cockpit units={UNITS} tenancies={[]} settings={null} updateStatus={null} reload={async () => {}} onNavigate={() => {}} />],
  ['Zähler & Stände', 'Zähler und Ablesungen', () => <Zaehler units={UNITS} />],
  ['Kosten', 'Kostenpositionen', () => <Kosten units={UNITS} settings={null} />],
  ['Mietkonto', 'Mietkonto und Zahlungen', () => <Mietkonto />],
  ['Kontoauszug', 'Konten und Umsätze', () => <Kontoauszug />],
  ['Heizkosten', 'Heizanlage und Heizkosten', () => <Heizkosten units={UNITS} tenancies={[]} />],
  ['Abrechnung', 'die Abrechnung', () => <Abrechnung settings={null} units={UNITS} tenancies={[]} reload={async () => {}} onNavigate={() => {}} />],
  ['Kostenvergleich', 'Kosten und Abrechnungsstand', () => <Uebersicht onNavigate={() => {}} />],
  ['Steuer', 'die Steuerübersicht', () => <Steuer settings={null} />, undefined, false],
  ['Verlauf', 'den Verlauf', () => <Verlauf />],
  ['Belege (Eingang)', 'den Eingang und Ihre Belege', () => <Belege view="eingang" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />, '[data-view="eingang"]'],
  ['Belege (Ordner)', 'Ihre Belege und Kostenpositionen', () => <Belege view="ordner" units={UNITS} settings={null} onNavigate={() => {}} renderThumb={() => Promise.resolve('')} />, '[data-view="ordner"]'],
]

for (const [name, what, page, scope = 'body', recovers = true] of PAGES) {
  const area = () => document.querySelector<HTMLElement>(scope) as HTMLElement
  test(`${name}: solange geladen wird, steht „Lade …“ da und kein Leerzustand`, async () => {
    shell(page())
    const loading = await screen.findAllByRole('status', {}, SLOW)
    expect(loading.some((el) => el.textContent?.includes(`Lade ${what}`))).toBe(true)
    expect(area().textContent).not.toMatch(EMPTY_TEXT)
    expect(area().querySelector('[data-load-state="failed"]')).toBeNull()
  })

  test(`${name}: scheitert das Laden, nennt die Seite, was fehlt, mit dem Satz des Servers und „Erneut versuchen“`, async () => {
    mode = 'failing'
    shell(page())
    const failed = await waitFor(() => {
      const el = area().querySelector<HTMLElement>('[data-load-state="failed"]')
      expect(el).toBeTruthy()
      return el as HTMLElement
    }, SLOW)
    expect(failed.textContent).toContain(`Nicht geladen: ${what}`)
    expect(failed.textContent).toContain(SERVER_SENTENCE)
    expect(within(failed).getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
    expect(area().textContent).not.toMatch(EMPTY_TEXT)
    expect(document.body.textContent).not.toMatch(/nicht erreichbar/)
  })

  test(`${name}: „Erneut versuchen“ fragt den Server noch einmal`, async () => {
    mode = 'failing'
    shell(page())
    const retry = await screen.findByRole('button', { name: 'Erneut versuchen' }, SLOW)
    const before = asked
    fireEvent.click(retry)
    await waitFor(() => expect(asked).toBeGreaterThan(before), SLOW)
    // und zeigt den Fehler wieder, solange er besteht
    await waitFor(() => expect(area().querySelector('[data-load-state="failed"]')).toBeTruthy(), SLOW)
  })

  if (recovers) {
    test(`${name}: nach „Erneut versuchen“ steht der Inhalt da, wenn Mietfuchs wieder antwortet`, async () => {
      mode = 'failing'
      shell(page())
      const retry = await screen.findByRole('button', { name: 'Erneut versuchen' }, SLOW)
      mode = 'empty'
      fireEvent.click(retry)
      await waitFor(() => {
        expect(area().querySelector('[data-load-state]')).toBeNull()
        expect(within(area()).queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
      }, SLOW)
    })
  }
}
