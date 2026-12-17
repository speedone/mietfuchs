// @vitest-environment jsdom
// Sichtprüfung E48: Der Kostenvergleich gruppierte nach dem Schlüssel der Position. Mit eigener
// Heizperiode standen „2023-05“ und „2024-05“ als eigene Jahre da, die Summe wich von der Kennzahl ab,
// und die Heizkosten fehlten im Jahr ihrer Abrechnung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CostItem, CostsByUnit, Settlement } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Uebersicht from './Uebersicht'
import { calendarYearPeriod, periodKey, settlementPeriod } from '../../../shared/period.ts'

const YEAR = new Date().getFullYear() - 1
const SLOW = { timeout: 5000 }
const PLANT = { id: 'hp1', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: `${YEAR}-05`, until: null }] }
const item = (id: string, period: string, category: string, amountCents: number, heatingPlantId?: string): CostItem =>
  ({ id, propertyId: 'objekt-1', period: periodKey(period), category, description: id, amountCents, key: 'area', ...(heatingPlantId ? { heatingPlantId } : {}) })

let items: CostItem[]
const EMPTY_REPORT: CostsByUnit = { year: YEAR, totalCents: 0, rows: [] }
let report: CostsByUnit = EMPTY_REPORT
const FULL_REPORT: CostsByUnit = { year: YEAR, totalCents: 48900, rows: [
  { unitId: 'u1', name: 'EG', runningCents: 18900, maintenanceCents: 0, fromWorksCents: 18900, totalCents: 18900, items: [
    { costItemId: 'c1', category: 'Heizung und Warmwasser', description: 'Wartung Therme', vendor: 'Heizung Huber', invoiceFile: '7_Wartung Therme.pdf', amountCents: 18900, maintenance: false,
      works: [{ id: 'w1', doneOn: `${YEAR}-03-04`, kind: 'maintenance', contractor: 'Heizung Huber' }] },
  ] },
  { unitId: null, name: 'Ganzes Haus', runningCents: 0, maintenanceCents: 30000, fromWorksCents: 0, totalCents: 30000, items: [
    { costItemId: 'c2', category: 'Nicht umlagefähig', description: 'Dachreparatur', vendor: null, invoiceFile: null, amountCents: 30000, maintenance: true, works: [] },
  ] },
] }
let settlement: Settlement

beforeEach(() => {
  report = EMPTY_REPORT
  settlement = {
    year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`,
    statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Becker', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`,
      rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 100000, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 100000 }],
    landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null,
  }
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/costItems') return json(items)
    if (path === '/api/heating-plants') return json([PLANT])
    if (path.startsWith('/api/settlement/')) return json(settlement)
    if (path === '/api/costs-by-unit') return json(report)
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = () => render(<PeriodProvider><PropertyProvider><Uebersicht onNavigate={() => {}} /></PropertyProvider></PeriodProvider>)

test('Heizung im Jahr, in dem ihre Heizperiode endet; Summe gleich Kennzahl; keine Schlüssel als Jahre', async () => {
  items = [
    item('g1', `${YEAR - 1}-01`, 'Grundsteuer', 50000), item('h1', `${YEAR - 2}-05`, 'Heizung und Warmwasser', 400000, 'hp1'),
    item('g2', `${YEAR}-01`, 'Grundsteuer', 60000), item('h2', `${YEAR - 1}-05`, 'Heizung und Warmwasser', 480000, 'hp1'),
  ]
  settlement = { ...settlement, totalCostsCents: 540000 }
  show()
  const verlauf = (await screen.findByText('Gesamtkosten im Verlauf', {}, SLOW)).closest('.card') as HTMLElement
  expect(within(verlauf).queryByText(/-05/)).toBeNull()
  expect(within(verlauf).getByText(String(YEAR - 1))).toBeTruthy()
  expect(screen.getAllByText('5.400,00 €').length).toBeGreaterThanOrEqual(2)
  expect(screen.getByText('Heizung und Warmwasser')).toBeTruthy()
})

test('getrennt abgerechnete Heizkosten: Kennzahl mit ihnen, Satz dazu, keine Salden ohne Betriebskosten', async () => {
  // Gewählt ist YEAR; die Heizperiode ab Mai des Vorjahres endet darin und wird getrennt abgerechnet.
  items = [item('h2', `${YEAR - 1}-05`, 'Heizung und Warmwasser', 300000, 'hp1')]
  PLANT.separateSpans = [{ from: `${YEAR - 1}-05`, until: null }]
  show()
  await screen.findByText(/Darin 3\.000,00 € Heizkosten, die eine eigene Heizkostenabrechnung abrechnet/, {}, SLOW)
  expect(screen.getAllByText('3.000,00 €').length).toBeGreaterThanOrEqual(1)
  expect(screen.queryByText(/Becker: Guthaben/)).toBeNull()
  PLANT.separateSpans = [{ from: `${YEAR}-05`, until: null }]
})

// #801 (Entwurf 2026-12-05 9.1): „Kosten je Wohnung“ zog aus „Ausstattung & Wartung“ in den Kostenvergleich, mit Grafik,
// Tabelle derselben Zahlen, Positionen je Einheit und CSV; ein Sprung aus dem Reiter „Erledigt & Schäden“ hebt sie hervor.
test('Kosten je Wohnung: Grafik mit Tabelle derselben Zahlen, Positionen und CSV; Sprung hebt die Karte hervor', async () => {
  items = []
  report = FULL_REPORT
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><Uebersicht onNavigate={() => {}} focus={{ kind: 'section', section: 'costsByUnit' }} onFocusDone={done} /></PropertyProvider></PeriodProvider>)
  const title = /^Kosten je Wohnung \d{4}$/
  expect(await screen.findByRole('img', { name: /^Kosten je Wohnung \d{4}\./ }, SLOW)).toBeTruthy()
  const table = screen.getByRole('table', { name: title })
  expect(within(table).getByText('Ganzes Haus')).toBeTruthy()
  expect(within(table).getAllByText('300,00 €').length).toBeGreaterThan(0)
  expect(screen.getByText(/davon aus eingetragenen Arbeiten 189,00 €/)).toBeTruthy()
  const positions = screen.getByRole('table', { name: 'Positionen: EG' })
  expect(positions.textContent).toContain(`Wartung am 04.03.${YEAR}`)
  expect(within(positions).getByText('Heizung Huber')).toBeTruthy()
  expect(within(positions).getByRole('link', { name: 'Beleg zu Wartung Therme' }).getAttribute('href')).toBe('/uploads/7_Wartung%20Therme.pdf')
  expect(screen.getByRole('link', { name: 'Als CSV exportieren' }).getAttribute('href')).toMatch(/^\/api\/costs-by-unit\?year=\d{4}&format=csv/)
  expect(document.querySelector('[data-jump="costsByUnit"]')?.textContent).toContain('Kosten je Wohnung')
  await vi.waitFor(() => expect(done).toHaveBeenCalled())
})

// #1004: Eine Kostenart, die nur im Vorjahr steht, hatte im Vergleich keinen Knopf
test('Kostenart nur im Vorjahr: „Aus … übernehmen …“ in ihrer Zeile meldet die Kostenart; offen, nicht abgeschlossen', async () => {
  items = [
    item('g1', `${YEAR - 1}-01`, 'Grundsteuer', 50000), item('g2', `${YEAR}-01`, 'Grundsteuer', 60000),
    item('s1', `${YEAR - 1}-01`, 'Schornsteinfeger', 9000),
  ]
  const carried: string[] = []
  const { unmount } = render(<PeriodProvider><PropertyProvider><Uebersicht onNavigate={() => {}} onCarryOver={(c) => carried.push(c)} /></PropertyProvider></PeriodProvider>)
  const row = (await screen.findByRole('cell', { name: /^Schornsteinfeger/ }, SLOW)).closest('tr') as HTMLElement
  fireEvent.click(within(row).getByRole('button', { name: `Aus ${YEAR - 1} übernehmen …: Schornsteinfeger` }))
  expect(carried).toEqual(['Schornsteinfeger'])
  // In beiden Jahren erfasst: kein Knopf
  const both = screen.getByRole('cell', { name: 'Grundsteuer' }).closest('tr') as HTMLElement
  expect(within(both).queryByRole('button')).toBeNull()
  unmount()
  // Abgeschlossen: kein Knopf (die Abrechnung ändert sich nur nach „Wieder öffnen“)
  settlement = { ...settlement, closed: { closedAt: `${YEAR + 1}-02-01T10:00:00.000Z`, sentAt: null } }
  render(<PeriodProvider><PropertyProvider><Uebersicht onNavigate={() => {}} onCarryOver={(c) => carried.push(c)} /></PropertyProvider></PeriodProvider>)
  const closedRow = (await screen.findByRole('cell', { name: /^Schornsteinfeger/ }, SLOW)).closest('tr') as HTMLElement
  expect(within(closedRow).queryByRole('button')).toBeNull()
})
