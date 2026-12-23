// @vitest-environment jsdom
// Die Berichte, die vorher nur Links auf Arbeitsseiten waren (#1145): aus der Kachel geöffnet, nennen sie dieselben Zahlen wie die
// Arbeitsseite, und „Bearbeiten“ führt dorthin, zum Objekt der Zeile.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { calendarYearPeriod, periodKey, periodOfKey, rulesOf, settlementPeriod } from '../../../shared/period.ts'
import type { RentIncreaseOverviewRow } from '../../../shared/types.ts'
import Berichte from '../pages/Berichte'
import Uebersicht from '../pages/Uebersicht'
import { PeriodProvider } from '../period'
import { PropertyProvider, useProperty } from '../property'
import type { BillingPeriod, Property, SettlementClaim, Tenancy, Unit } from '../types'
import { UIProvider } from './feedback'
import RentIncreaseOverviewDrawer from './RentIncreaseOverviewDrawer'

const YEAR = new Date().getFullYear() - 1
const house = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const HOUSES = [house('p1', 'Lindenweg'), house('p2', 'Hafenstraße')]
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = [{ id: 't1', unitId: 'u1', tenantName: 'Erika', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] }]
const COSTS: Record<string, [number, string, number][]> = {
  p1: [[YEAR - 1, 'Grundsteuer', 10000], [YEAR, 'Grundsteuer', 13000], [YEAR, 'Gartenpflege', 4000]],
  p2: [[YEAR - 1, 'Grundsteuer', 20000], [YEAR, 'Grundsteuer', 22000]],
}
const claim: SettlementClaim = {
  key: `k|${YEAR}`, designation: `k|${YEAR}`, tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', tenancyEnd: null, label: `Abrechnung ${YEAR}`,
  source: { kind: 'property', propertyId: 'p1', period: periodKey(`${YEAR}-01`) }, periodTo: `${YEAR}-12-31`, sentAt: null, closedOn: `${YEAR + 1}-01-02`, dueCents: 30000, openCents: 30000, payments: [],
}
const increase = (id: string): RentIncreaseOverviewRow => ({
  tenancyId: `t-${id}`, propertyId: id, propertyName: id, unitId: 'u1', unitName: 'EG', areaM2: 80, unitKind: null, room: false, tenantName: 'Erika', rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000,
  currentSince: '2020-01-01', receivedOn: '2026-12-22', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-03',
  cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 15, reduced: true, modernizationCents: 0, limitCents: 57500 },
  comparisonLimitCents: null, maxCents: null, increaseCents: 7500, rentCapUnknown: true, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0,
})

let properties: Property[] = []
let broken: string[] = []
// Betrag je Zeitraum, für beide Berichte aus derselben Quelle
let items: Record<string, [string, number][]> = {}
let saved: { name: string; blob: Blob }[] = []
beforeEach(() => {
  properties = [HOUSES[0] as Property]
  broken = []
  items = {}
  saved = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json(properties)
    const id = u.searchParams.get('property') ?? 'p1'
    if (broken.includes(id)) return json({ error: 'Gerade nicht zu lesen.' }, 503)
    if (u.pathname === '/api/settlement-overview') {
      const parts = properties.flatMap((p) => (items[p.id] ?? []).map(([key, cents]) => {
        const period = settlementPeriod(periodOfKey(rulesOf(p), periodKey(key)) as BillingPeriod)
        const costs = cents - 1000
        const sum = { count: 1, costsCents: costs, prepaymentCents: 0, creditCents: 0, backPaymentCents: costs, balanceCents: -costs }
        const none = { count: 0, costsCents: 0, prepaymentCents: 0, creditCents: 0, backPaymentCents: 0, balanceCents: 0 }
        return { propertyId: p.id, propertyName: p.name, period, state: { kind: 'draft' }, problems: [], deviation: null, sums: { operating: sum, heating: none, total: sum }, rows: [{
          settled: true, kind: 'operating', tenancyId: `t-${p.id}`, tenantName: 'Erika', unitName: 'EG', plantName: null, periodLabel: period.label, periodFrom: period.from, periodTo: period.to, state: { kind: 'draft' }, caveat: null,
          costsCents: costs, prepaymentCents: 0, balanceCents: -costs, prepaymentScope: 'all', adjustment: 'none', ended: false, beforeMonthlyCents: null, beforeMissing: false, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null,
          heatingBeforeCents: null, heatingNewCents: null, heatingLabel: null,
        }] }
      }))
      return json({ scope: 'all', year: YEAR, parts, sums: { operating: parts[0]?.sums.total, heating: parts[0]?.sums.heating, total: parts[0]?.sums.total } })
    }
    const own = items[id]
    if (own && u.pathname === '/api/costItems') return json(own.map(([period, amountCents], i) => ({ id: `${id}-${i}`, period, category: 'Grundsteuer', description: 'Grundsteuer', amountCents, key: 'area' })))
    if (own && u.pathname.startsWith('/api/settlement/')) {
      const key = u.pathname.split('/').at(-1) ?? ''
      return json({ year: YEAR, daysInYear: 365, period: settlementPeriod(periodOfKey(rulesOf(properties.find((p) => p.id === id)), periodKey(key)) as BillingPeriod), deadline: '', landlord: { rows: [], totalCents: 1000 }, selfUsedShareCents: 0, totalCostsCents: own.find(([p]) => p === key)?.[1] ?? 0, warnings: [], notices: [], closed: null, statements: [] })
    }
    if (u.pathname === '/api/costItems') return json((COSTS[id] ?? []).map(([year, category, amountCents], i) => ({ id: `${id}-${i}`, period: `${year}-01`, category, description: category, amountCents, key: 'area' })))
    if (u.pathname.startsWith('/api/settlement/')) {
      const total = (COSTS[id] ?? []).filter((c) => c[0] === YEAR).reduce((a, c) => a + c[2], 0)
      return json({ year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 1000 }, selfUsedShareCents: 0, totalCostsCents: total, warnings: [], notices: [], closed: null, statements: [] })
    }
    if (u.pathname === '/api/settlement-claims') return json({ claims: id === 'p1' ? [claim] : [], unassigned: [], staleDesignations: [] })
    if (u.pathname === '/api/rent-increase-overview') return json({ today: '2026-12-22', comparisonCentsPerM2: null, rows: [increase(id)], notResidential: 0 })
    if (u.pathname === '/api/units') return json(id === 'p1' ? UNITS : [])
    if (u.pathname === '/api/tenancies') return json(id === 'p1' ? TENANCIES : [])
    return json([])
  })
  let blob: Blob | null = null
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { blob = b as Blob; return 'blob:x' })
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { if (blob) saved.push({ name: this.download, blob }) })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear() })

const Current = () => <output>{useProperty().property?.id}</output>
const shell = (node: React.ReactNode) => render(<PeriodProvider><PropertyProvider><UIProvider>{node}<Current /></UIProvider></PropertyProvider></PeriodProvider>)
async function open(title: string) {
  const navigate = vi.fn()
  shell(<Berichte units={UNITS} tenancies={TENANCIES} onNavigate={navigate} />)
  fireEvent.click(await screen.findByRole('button', { name: `Ansehen (${title})` }))
  return { report: await screen.findByRole('region', { name: title }), navigate }
}
const text = (el: Element | undefined | null) => (el?.textContent ?? '').replace(/\u00a0/g, ' ')
const cells = (table: HTMLElement) => within(table).getAllByRole('row').slice(1).map((r) => [...r.querySelectorAll('th,td')].map(text))
const all = (report: HTMLElement) => fireEvent.change(within(report).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })

const COSTS_TITLE = 'Kosten im Überblick und zum Vorjahr'
const CLAIMS = 'Nachzahlungen und Guthaben je Jahr'
const INCREASES = 'Mieterhöhungen im Überblick'

test('Kosten: dieselben Beträge wie „Überblick & Vorjahr“, „Bearbeiten“ führt dorthin', async () => {
  const { report, navigate } = await open(COSTS_TITLE)
  const shown = cells(await within(report).findByRole('table', { name: 'Kosten je Kostenart: Lindenweg' }))
  fireEvent.click(within(report).getByRole('button', { name: 'Bearbeiten in „Kosten · Überblick & Vorjahr“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('kosten:vergleich'))
  cleanup()
  shell(<Uebersicht onNavigate={() => {}} />)
  const page = (await screen.findByRole('columnheader', { name: 'Verlauf' })).closest('table') as HTMLElement
  const work = cells(page).map((r) => [r[0], r[2], r[3], r[4]])
  expect(shown.map((r) => r.map((c) => c.replace('auffällig', ''))).slice(0, -1)).toEqual(work.slice(0, -1))
  expect(shown.at(-1)?.slice(0, 3)).toEqual(work.at(-1)?.slice(0, 3))
})

test('Kosten über alle Objekte: Summe, ein nicht geladenes Objekt ist genannt, Datei mit Zusatz, „Bearbeiten“ wechselt das Objekt', async () => {
  properties = HOUSES
  const { report, navigate } = await open(COSTS_TITLE)
  all(report)
  const sums = await within(report).findByRole('table', { name: 'Summe je Objekt' })
  expect(cells(sums).at(-1)?.slice(0, 4)).toEqual(['Summe über 2 Objekte', '', '300,00 €', '390,00 €'])
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(saved[0]?.name).toBe(`kosten-zum-vorjahr-Alle-Objekte-${YEAR}.csv`)
  expect(await saved[0]?.blob.text()).toContain(`Hafenstraße;${YEAR};${YEAR - 1};Kostenart;Grundsteuer;200,00;220,00;20,00;Entwurf`)
  fireEvent.click(within(report).getByRole('button', { name: /^Bearbeiten: Hafenstraße/ }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('kosten:vergleich'))
  expect(document.querySelector('output')?.textContent).toBe('p2')
  cleanup()
  sessionStorage.clear()
  broken = ['p2']
  const second = await open(COSTS_TITLE)
  all(second.report)
  expect(await within(second.report).findByText('Alle Summen ohne Hafenstraße (nicht geladen).')).toBeTruthy()
})

test('Kosten: beginnen im Jahr zwei Zeiträume, zählen beide, und „Auf Mieter umgelegt“ ist die Summe aus „Ergebnis je Mieter“', async () => {
  properties = [{ ...(HOUSES[0] as Property), periodRules: { startMonth: 1, changes: [periodKey(`${YEAR}-05`)] } }, HOUSES[1] as Property]
  items = { p1: [[`${YEAR}-01`, 70000], [`${YEAR}-05`, 160000]], p2: [[`${YEAR}-01`, 22000]] }
  const first = await open(COSTS_TITLE)
  all(first.report)
  const sums = cells(await within(first.report).findByRole('table', { name: 'Summe je Objekt' }))
  expect(sums.map((r) => r[3])).toEqual(['700,00 €', '1.600,00 €', '220,00 €', '2.520,00 €'])
  fireEvent.click(within(first.report).getByRole('button', { name: `Bearbeiten: Lindenweg, ${YEAR}/${YEAR + 1}, Kosten · Überblick & Vorjahr` }))
  await waitFor(() => expect(first.navigate).toHaveBeenCalledWith('kosten:vergleich'))
  cleanup()
  sessionStorage.clear()
  const second = await open('Ergebnis je Mieter')
  all(second.report)
  await waitFor(() => expect(text(second.report)).toContain(sums.at(-1)?.[5] ?? 'fehlt'))
})

test('Posten: offene Nachzahlung mit Summe, „Bearbeiten“ führt zur Karte im Mietkonto; ein Haus ohne Posten hat einen Strich', async () => {
  properties = HOUSES
  const { report, navigate } = await open(CLAIMS)
  await within(report).findByText(/^Nachzahlungen offen/)
  fireEvent.click(within(report).getByRole('button', { name: 'Bearbeiten in „Mietkonto · Zahlungen“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('mietkonto:zahlungen', { kind: 'section', section: 'settlementClaims' }))
  all(report)
  const sums = await within(report).findByRole('table', { name: 'Summe je Objekt' })
  expect(cells(sums)).toEqual([['LindenwegBearbeiten: Lindenweg, Mietkonto · Zahlungen', '1', '300,00 €', '0,00 €'], ['HafenstraßeBearbeiten: Hafenstraße, Mietkonto · Zahlungen', '0', '-', '-'], ['Summe über 2 Objekte', '1', '300,00 €', '0,00 €']])
})

test('Mieterhöhungen: dieselben Zellen wie das Fenster, ein dort gemerkter Mindestbetrag ändert den Bericht nicht', async () => {
  localStorage.setItem('mietfuchs.mieterhoehungen.mindestbetrag', '100')
  const { report, navigate } = await open(INCREASES)
  expect(text(within(report).getByText(/Mindestbetrag von/))).toBe('Ihr Mindestbetrag von 100,00 € aus dem Fenster gilt hier nicht.')
  const row = cells(await within(report).findByRole('table', { name: INCREASES }))[0] ?? []
  expect(row[1]).toMatch(/^Jetzt möglich/)
  fireEvent.click(within(report).getByRole('button', { name: 'Bearbeiten in „Stammdaten · Mietverhältnisse“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten:mietverhaeltnisse', { kind: 'drawer', drawer: 'rentIncreaseOverview' }))
  cleanup()
  localStorage.clear()
  shell(<RentIncreaseOverviewDrawer comparisonText="" onComparisonText={() => {}} onOpen={() => {}} onGroup={() => {}} onRounds={() => {}} onClose={() => {}} />)
  const drawer = await screen.findByRole('dialog')
  const work = cells(await within(drawer).findByRole('table'))[0] ?? []
  expect(row[0]).toContain('Erika')
  for (const c of [work[3], work[4]]) expect(row[2]).toContain(c)
  expect(row.slice(3)).toEqual(work.slice(5, 9))
})
