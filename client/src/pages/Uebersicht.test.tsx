// @vitest-environment jsdom
// Sichtprüfung E48: Der Kostenvergleich gruppierte nach dem Schlüssel der Position. Mit eigener
// Heizperiode standen „2023-05“ und „2024-05“ als eigene Jahre da, die Summe wich von der Kennzahl ab,
// und die Heizkosten fehlten im Jahr ihrer Abrechnung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CostItem, CostsByUnit, PeriodKey, PeriodRules, Settlement } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import Uebersicht from './Uebersicht'
import { calendarYearPeriod, periodKey, settlementPeriod } from '../../../shared/period.ts'

const YEAR = new Date().getFullYear() - 1
const SLOW = { timeout: 5000 }
const PLANT: { id: string; periodStartMonth: number; periodChanges: PeriodKey[]; separateSpans: { from: string; until: null }[] } = { id: 'hp1', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: `${YEAR}-05`, until: null }] }
const item = (id: string, period: string, category: string, amountCents: number, heatingPlantId?: string): CostItem =>
  ({ id, propertyId: 'objekt-1', period: periodKey(period), category, description: id, amountCents, key: 'area', ...(heatingPlantId ? { heatingPlantId } : {}) })

let items: CostItem[]
let rules: { periodRules?: PeriodRules } = {}
const EMPTY_REPORT: CostsByUnit = { year: YEAR, totalCents: 0, rows: [] }
let report: CostsByUnit = EMPTY_REPORT
let settlement: Settlement

beforeEach(() => {
  rules = {}
  report = EMPTY_REPORT
  settlement = {
    year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`,
    statements: [{ tenancyId: 't1', unitId: 'u1', tenantName: 'Becker', unitName: 'EG', persons: 1, days: 365, personDays: 365, periodStart: `${YEAR}-01-01`, periodEnd: `${YEAR}-12-31`,
      rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 100000, prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 100000 }],
    landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null,
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...rules }])
    if (path === '/api/costItems') return json(items)
    if (path === '/api/heating-plants') return json([PLANT])
    if (path.startsWith('/api/settlement/')) return json(settlement)
    if (path === '/api/costs-by-unit') return json(report)
    return json([])
  }))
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

// #1010: „Kosten je Wohnung“ ist seit #1128 ein Bericht der Seite „Berichte“ (CostsByUnitReport.test.tsx); der Überblick lädt sie nicht.
test('der Überblick zeigt „Kosten je Wohnung“ nicht', async () => {
  items = []
  const fetchSpy = vi.mocked(fetch)
  show()
  await screen.findByText(/Gesamtkosten/, undefined, SLOW)
  expect(document.querySelector('[data-jump="costsByUnit"]')).toBeNull()
  expect(fetchSpy.mock.calls.some(([u]) => String(u).startsWith('/api/costs-by-unit'))).toBe(false)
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

// #1173: 6 neben 12 Monaten sind keine Einsparung; die Beträge bleiben, die Veränderung und die Warnung nicht
test('nach einer Umstellung des Zeitraums keine Veränderung in Prozent und keine Warnung, sondern der Grund', async () => {
  items = [item('g1', `${YEAR - 1}-01`, 'Grundsteuer', 100000), item('g2', `${YEAR}-01`, 'Grundsteuer', 50000), item('g3', `${YEAR}-07`, 'Grundsteuer', 120000)]
  const first = show()
  expect(await screen.findByText(/Auffällige Abweichung zum Vorjahr/, {}, SLOW)).toBeTruthy()
  first.unmount()
  // Gewählt ist je nach Datum des Laufs Januar bis Juni oder der Zeitraum danach; beide haben einen anders langen davor
  rules = { periodRules: { startMonth: 1, changes: [periodKey(`${YEAR}-07`)] } }
  show()
  expect(await screen.findByText(/Keine Veränderung in Prozent, weil .* verschieden lang sind/, {}, SLOW)).toBeTruthy()
  expect(screen.queryByText(/Auffällige Abweichung zum Vorjahr/)).toBeNull()
  expect(screen.queryByText(/^[+-]\d+ %$/)).toBeNull()
  expect(screen.getAllByText('500,00 €').length).toBeGreaterThan(0)
})

// #1174: Haus im Kalenderjahr, Heizanlage seit Mai umgestellt: vier Monate Heizung neben zwölf
test('nach einer Umstellung der Heizperiode steht nur bei der Heizung ein Strich mit Grund', async () => {
  const before = { ...PLANT }
  Object.assign(PLANT, { periodStartMonth: 1, periodChanges: [periodKey(`${YEAR}-05`)] })
  items = [
    item('g1', `${YEAR - 1}-01`, 'Grundsteuer', 50000), item('g2', `${YEAR}-01`, 'Grundsteuer', 60000),
    item('h1', `${YEAR - 1}-01`, 'Heizung und Warmwasser', 300000, 'hp1'), item('h2', `${YEAR}-01`, 'Heizung und Warmwasser', 100000, 'hp1'),
  ]
  show()
  const row = (await screen.findByRole('cell', { name: 'Heizung und Warmwasser' }, SLOW)).closest('tr') as HTMLElement
  expect(within(row).getAllByRole('cell').at(-1)?.textContent).toBe('-')
  expect(within(screen.getByRole('cell', { name: 'Grundsteuer' }).closest('tr') as HTMLElement).getByText('+20 %')).toBeTruthy()
  expect(screen.getByText(/Keine Veränderung in Prozent bei „Heizung und Warmwasser“ .*weil die Heizperioden verschieden lang sind/)).toBeTruthy()
  expect(screen.queryByText(/Auffällige Abweichung zum Vorjahr/)).toBeNull()
  Object.assign(PLANT, before)
})
