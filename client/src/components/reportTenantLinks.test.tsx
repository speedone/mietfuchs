// @vitest-environment jsdom
// In jedem Bericht öffnet der Name eines Mieters seine Akte (#1168), mit dem Objekt der Reihe, auch über mehrere Objekte und nach
// Wohnung gruppiert. „Offene Posten“, „Belegung“ und „Ergebnis je Mieter“ prüfen das in ihren eigenen Tests. Welcher
// Bericht Namen zeigt, hält reportTenantGuard.test.ts fest.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { ComponentType } from 'react'
import { periodKey } from '../../../shared/period.ts'
import type { ReportFilter } from '../reportFilter'
import type { ReportViewProps } from '../reportViews'
import { TenancyFileHost, TenantText, type FileTarget } from '../tenancyFileContext'
import { fixedToday } from '../testing/fixedToday'
import { renderReport } from '../testing/reportPage'
import ConsumptionReport from './ConsumptionReport'
import DepositsReport from './DepositsReport'
import RentHistoryReport from './RentHistoryReport'
import RentIncomeReport from './RentIncomeReport'
import RentIncreaseReport from './RentIncreaseReport'
import ResultHistoryReport from './ResultHistoryReport'
import SettlementClaimsReport from './SettlementClaimsReport'
import VacancyReport from './VacancyReport'

fixedToday('2026-12-05')
type Person = { tenancyId: string; tenantName: string }
// Lindenweg: in einer Wohnung nacheinander Olaf und Erika; Hafenstraße: Paul
const ERIKA = { tenancyId: 't1', tenantName: 'Erika' }
const OLAF = { tenancyId: 't0', tenantName: 'Olaf' }
const PAUL = { tenancyId: 't9', tenantName: 'Paul' }
const peopleOf = (id: string): Person[] => (id === 'p1' ? [OLAF, ERIKA] : [PAUL])
const lastOf = (id: string): Person => (id === 'p1' ? ERIKA : PAUL)
const at = (id: string, p: Person) => ({ tenancyId: p.tenancyId, propertyId: id, name: p.tenantName })

const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, sollCents: 50000, baseRentCents: 50000, prepaymentCents: 0, flatRateCents: 0, paidCents: 50000, status: 'paid', openCents: 0 }))
// Dazu in der Wohnung, je Test
let more: Person[] = []
const ledgerRow = (p: Person) => ({
  ...p, unitName: 'EG', months: months.filter((m) => p !== OLAF || m.month < 4).filter((m) => p !== ERIKA || m.month > 2), sollYearCents: 600000, baseRentYearCents: 600000, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: 600000,
  settlementYearCents: 0, balanceCents: 0, dueSollCents: 600000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0,
})
const claim = (id: string, p: Person) => ({
  key: `k-${id}`, designation: `k-${id}`, ...p, unitName: 'EG', tenancyEnd: null, label: 'Abrechnung', source: { kind: 'property', propertyId: id, period: periodKey('2025-01') }, periodTo: '2025-12-31', sentAt: null, closedOn: '2026-01-02',
  dueCents: 30000, openCents: 30000, payments: [],
})
const increase = (id: string, p: Person) => ({
  ...p, propertyId: id, propertyName: id, unitId: `u-${id}`, unitName: 'EG', areaM2: 80, unitKind: null, room: false, rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-12-22', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-03', cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 15, reduced: true, modernizationCents: 0, limitCents: 57500 },
  comparisonLimitCents: null, maxCents: null, increaseCents: 7500, rentCapUnknown: true, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0,
})
const rentCell = (p: Person) => ({ ...p, rentCents: 50000, perM2Cents: 625, inclusive: false, withParking: false, garageLike: false, inSpread: true })
const sums = { count: 1, costsCents: 200000, prepaymentCents: 176000, creditCents: 0, backPaymentCents: 24000, balanceCents: -24000 }
const resultCell = { entries: [], unsettled: null, operatingCents: -24000, heatingCents: null, balanceCents: -24000, costsCents: 100000, prepaymentCents: 76000, monthlyPrepaymentCents: 10000, monthlySource: 'letter', aboveMonthly: true }
const value = (v: number) => ({ value: v, coveredDays: 365, periodDays: 365, full: true, gaps: [], unread: [], slack: [], interpolated: [], estimated: [], problems: [] })
const period = (y: number) => ({ key: `${y}-01`, from: `${y}-01-01`, to: `${y}-12-31`, short: false })

function answer(path: string, id: string): unknown {
  const year = Number(/\/(\d{4})/.exec(path)?.[1])
  const houseName = id === 'p1' ? 'Lindenweg' : 'Hafenstraße'
  if (path === '/api/properties') return ['p1', 'p2'].map((p) => ({ id: p, name: p === 'p1' ? 'Lindenweg' : 'Hafenstraße', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }))
  if (path === '/api/units') return [{ id: `u-${id}`, propertyId: id, name: 'EG', areaM2: 80, participates: true }]
  if (path === '/api/tenancies') return [...more, ...peopleOf(id)].map((p) => ({ id: p.tenancyId, unitId: `u-${id}`, tenantName: p.tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: p === OLAF ? '2026-03-31' : null, prepayments: [], prepaymentOverrides: {}, baseRents: [], depositCents: 90000 }))
  if (path.startsWith('/api/rentledger/')) return { year, asOf: `${year}-12-31`, rows: [...more, ...peopleOf(id)].map(ledgerRow), settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
  if (path === '/api/settlement-claims') return { claims: [claim(id, lastOf(id))], unassigned: [], staleDesignations: [] }
  if (path === '/api/rent-increase-overview') return { today: '2026-12-05', comparisonCentsPerM2: null, rows: [increase(id, lastOf(id))], notResidential: 0 }
  if (path === '/api/rent-history') {
    return {
      propertyId: id, propertyName: houseName, today: '2026-12-05', archivedOn: null, notResidential: 0, columns: [{ day: '2026-01-01', today: false }, { day: '2026-12-05', today: true }], spreads: [],
      units: [{ unitId: `u-${id}`, unitName: 'EG', room: false, areaM2: 80, lastChange: null, cells: [rentCell(peopleOf(id)[0] ?? PAUL), rentCell(lastOf(id))] }],
    }
  }
  if (path === '/api/result-history') {
    return {
      propertyId: id, propertyName: houseName, today: '2026-12-05',
      periods: [2024, 2025].map((y) => ({ key: `${y}-01`, label: String(y), from: `${y}-01-01`, to: `${y}-12-31`, state: { kind: 'sent', closedAt: `${y + 1}-02-01T09:00:00.000Z`, sentAt: `${y + 1}-02-03` }, provisional: false, running: false, sums: { operating: sums, heating: { ...sums, count: 0 }, total: sums }, coverageTenths: 880, problems: [], deviation: null })),
      tenants: [{ ...lastOf(id), unitName: 'EG', notice: id === 'p1' ? { fromKey: '2024-01', toKey: '2025-01', labels: ['2024', '2025'], basis: 'law', todaysSchedule: false } : null, cells: [resultCell, resultCell] }],
    }
  }
  if (path.startsWith('/api/vacancy/')) {
    const [before] = peopleOf(id)
    return {
      propertyId: id, propertyName: houseName, year, window: { from: `${year}-01-01`, to: `${year}-12-31` }, daysInYear: 365,
      units: [{ unitId: `u-${id}`, name: 'EG', room: false, parentId: null, rentedDays: 181, selfDays: 0, vacantDays: 184, vacantMonthsTenths: 60, spans: [], lostRentCents: 240000, bases: [{ cents: 40000, inclusive: false, ...before }], withoutBasisDays: 0, coveredByFlatDays: 0 }],
      arrears: [{ ...lastOf(id), unitName: 'EG', cents: 100000, movedOut: null }], arrearsAsOf: `${year}-12-31`, arrearsError: null, totals: { lostRentCents: 240000, arrearsCents: 100000 },
    }
  }
  if (path === '/api/meters') return [{ id: 'm' }]
  if (path.startsWith('/api/unit-consumption/')) {
    const tenants = id === 'p1' ? [{ ...OLAF, from: `${year}-01-01`, to: `${year}-03-31`, value: 10, measured: true }, { ...ERIKA, from: `${year}-04-01`, to: `${year}-12-31`, value: 30, measured: true }] : []
    return { period: period(year), previous: period(year - 1), rows: [{ key: `unit|${id}`, place: 'unit', unitId: `u-${id}`, type: 'kaltwasser', meters: [{ id: 'm', name: 'Uhr' }], unit: 'm³', rated: false, replacedOn: null, replacesSince: null, current: value(40), previous: value(38), tenants }] }
  }
  return []
}

let opened: (FileTarget | null)[] = []
beforeEach(() => {
  opened = []
  more = []
  vi.stubGlobal('fetch', async (url: string) => {
    const u = new URL(String(url), 'http://x')
    return new Response(JSON.stringify(answer(u.pathname, u.searchParams.get('property') ?? 'p1')), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear() })

const LINK = /, Akte öffnen$/
// Alle Namen des Berichts nacheinander angeklickt, jedes Ziel einmal
async function targets(Report: ComponentType<ReportViewProps>, title: string, filter: Partial<ReportFilter>): Promise<FileTarget[]> {
  const WithFiles = (props: ReportViewProps) => <TenancyFileHost target={null} onTarget={(t) => opened.push(t)} onJump={() => {}}><Report {...props} /></TenancyFileHost>
  renderReport(WithFiles, { filter })
  const region = await screen.findByRole('region', { name: title })
  await within(region).findAllByRole('button', { name: LINK })
  for (const d of region.querySelectorAll('details')) { d.open = true; fireEvent(d, new Event('toggle')) }
  for (const b of within(region).getAllByRole('button', { name: LINK })) fireEvent.click(b)
  return [...new Map(opened.flatMap((t) => (t ? [[JSON.stringify(t), t]] : []))).values()]
}
const ALL = { properties: { kind: 'all' } } as const
const everyone = [at('p1', OLAF), at('p1', ERIKA), at('p2', PAUL)]
const last = [at('p1', ERIKA), at('p2', PAUL)]
const byId = (list: readonly FileTarget[]) => list.map((t) => JSON.stringify(t)).sort()

const REPORTS: [title: string, id: keyof NonNullable<ReportFilter['groups']>, Report: ComponentType<ReportViewProps>, own: FileTarget[], every: FileTarget[]][] = [
  ['Mieteinnahmen', 'rentIncome', RentIncomeReport, everyone.slice(0, 2), everyone],
  ['Nachzahlungen und Guthaben je Jahr', 'settlementClaims', SettlementClaimsReport, last.slice(0, 1), last],
  ['Ergebnisse der Abrechnungen über die Jahre', 'resultHistory', ResultHistoryReport, last.slice(0, 1), last],
  ['Miete im Verlauf', 'rentHistory', RentHistoryReport, everyone.slice(0, 2), everyone],
  ['Leerstand und Mietausfall', 'vacancy', VacancyReport, everyone.slice(0, 2), everyone],
  ['Mieterhöhungen im Überblick', 'rentIncreases', RentIncreaseReport, last.slice(0, 1), last],
  ['Kautionen', 'deposits', DepositsReport, everyone.slice(0, 2), everyone],
  ['Verbrauch je Wohnung', 'consumption', ConsumptionReport, everyone.slice(0, 2), everyone.slice(0, 2)],
]
test.each(REPORTS)('%s: der Name öffnet die Akte, für ein Haus und über alle, mit dem Objekt der Reihe', async (title, id, Report, own, every) => {
  expect(byId(await targets(Report, title, {}))).toEqual(byId(own))
  // Ohne Gruppen zeigen die Mieteinnahmen über alle nur Summen, keine Mieter
  for (const grouping of [id === 'rentIncome' ? 'tenant' : 'none', 'property'] as const) {
    cleanup()
    sessionStorage.clear()
    opened = []
    expect(byId(await targets(Report, title, { ...ALL, groups: { [id]: grouping } }))).toEqual(byId(every))
  }
})

test('Mieteinnahmen nach Wohnung: jeder Mieter der Wohnung öffnet seine eigene Akte, auch im Monat des Wechsels', async () => {
  expect(byId(await targets(RentIncomeReport, 'Mieteinnahmen', { groups: { rentIncome: 'unit' } }))).toEqual(byId(everyone.slice(0, 2)))
  const march = screen.getAllByRole('row').filter((r) => r.textContent?.startsWith('März')).at(-1) ?? expect.fail('kein März')
  expect(within(march).getAllByRole('button', { name: LINK }).map((b) => b.textContent)).toEqual(['Olaf, Akte öffnen', 'Erika, Akte öffnen'])
})

test('Mieteinnahmen nach Wohnung: zwei Verträge „Erika Berg“ bleiben Text, ihr Anfang öffnet nicht die Akte von „Erika“', async () => {
  more = [{ tenancyId: 'a1', tenantName: 'Erika Berg' }, { tenancyId: 'a2', tenantName: 'Erika Berg' }, { tenancyId: 'a3', tenantName: 'Erika' }]
  await targets(RentIncomeReport, 'Mieteinnahmen', { properties: { kind: 'some', ids: ['p2'] }, groups: { rentIncome: 'unit' } })
  const names = within(screen.getByRole('table', { name: 'Je Wohnung' })).getAllByRole('rowheader')[0] ?? expect.fail('keine Wohnung')
  expect(names.textContent).toBe('EGErika Berg, Erika, Akte öffnen, Paul, Akte öffnen')
  expect(within(names).getAllByRole('button').map((b) => b.textContent)).toEqual(['Erika, Akte öffnen', 'Paul, Akte öffnen'])
})

test('TenantText: ein Name ohne Akte bleibt Text und wird übersprungen', async () => {
  const text = 'Erika Berg, Erika'
  renderReport(() => <TenancyFileHost target={null} onTarget={() => {}} onJump={() => {}}><p data-testid="x"><TenantText text={text} tenants={[{ tenancyId: null, propertyId: 'p1', name: 'Erika Berg' }, at('p1', ERIKA)]} /></p></TenancyFileHost>)
  expect((await screen.findByTestId('x')).textContent).toBe('Erika Berg, Erika, Akte öffnen')
})

test('TenantText: Klammer und Satzzeichen bleiben in einer Zeile mit dem Namen', async () => {
  renderReport(() => <TenancyFileHost target={null} onTarget={() => {}} onJump={() => {}}><p data-testid="x"><TenantText text="520,00 € (Erika), 1 Monat" tenants={[at('p1', ERIKA)]} /></p></TenancyFileHost>)
  const p = await screen.findByTestId('x')
  expect(p.textContent).toBe('520,00 € (Erika, Akte öffnen), 1 Monat')
  expect(screen.getByRole('button').parentElement?.textContent).toBe('(Erika, Akte öffnen),')
})

test('TenantText: nur wer im Text steht, in seiner Reihenfolge, der übrige Text bleibt', async () => {
  const ref = (name: string) => ({ tenancyId: `t-${name}`, propertyId: 'p1', name })
  renderReport(() => <TenancyFileHost target={null} onTarget={(t) => opened.push(t)} onJump={() => {}}><p data-testid="x"><TenantText text="Erika, Erika Berg und 2 weitere" tenants={[ref('Erika'), ref('Erika Berg'), ref('Paul')]} /></p></TenancyFileHost>)
  expect((await screen.findByTestId('x')).textContent).toBe('Erika, Akte öffnen, Erika Berg, Akte öffnen und 2 weitere')
  for (const b of screen.getAllByRole('button')) fireEvent.click(b)
  expect(opened.map((t) => t?.name)).toEqual(['Erika', 'Erika Berg'])
})
