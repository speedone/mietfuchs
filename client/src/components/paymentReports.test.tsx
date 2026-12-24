// @vitest-environment jsdom
// „Offene Posten“, „Mieteinnahmen“ (#1146) und „Kautionen“ (#1145): aus der Kachel geöffnet, nennen sie dieselben Zahlen wie Cockpit und
// Mietkonto, und „Bearbeiten“ führt in den Reiter, zum Objekt der Zeile.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import Berichte from '../pages/Berichte'
import Mietkonto from '../pages/Mietkonto'
import { PeriodProvider } from '../period'
import { PropertyProvider, useProperty } from '../property'
import type { DepositEntry, Property, RentLedger, RentLedgerRow, RentMonth, Tenancy, TenantClaimView, Unit } from '../types'
import DepositOverview from './DepositOverview'
import { UIProvider } from './feedback'
import { ArrearsCard } from './OverviewExtraCards'
import { fixedToday } from '../testing/fixedToday'

// Fester Tag: Versand und Fälligkeiten der Testdaten sollen nicht in der Zukunft liegen (#1257).
fixedToday('2026-12-05')
const YEAR = 2026
const house = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const HOUSES = [house('p1', 'Lindenweg'), house('p2', 'Hafenstraße')]
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 80, participates: true }, { id: 'u2', propertyId: 'p1', name: 'OG', areaM2: 60, participates: true }]
const tenancy = (id: string, unitId: string, tenantName: string, patch: Partial<Tenancy> = {}): Tenancy => ({ id, unitId, tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...patch })
const TENANCIES = [tenancy('t1', 'u1', 'Erika', { depositCents: 150000 }), tenancy('t2', 'u2', 'Olaf', { end: `${YEAR - 1}-06-30`, depositCents: 90000 })]
const DEPOSITS = [{ id: 'd1', tenancyId: 't2', date: '2020-01-05', kind: 'received', amountCents: 90000, note: null }] as unknown as DepositEntry[]
// Erika hat den Januar nicht gezahlt, der Rest des Jahres ist bezahlt
const months: RentMonth[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, sollCents: 80000, baseRentCents: 80000, prepaymentCents: 0, flatRateCents: 0, paidCents: i === 0 ? 0 : 80000, status: i === 0 ? 'open' : 'paid', openPrepaymentCents: 0, openRentCents: i === 0 ? 80000 : 0 }))
const erika: RentLedgerRow = {
  tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', months, sollYearCents: 960000, baseRentYearCents: 960000, prepaymentYearCents: 0, flatRateYearCents: 0, paidYearCents: 880000, settlementYearCents: 0,
  balanceCents: -80000, dueSollCents: 960000, arrearsCents: 80000, openMonths: 1, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: -80000,
}
const ledger = (id: string, year: number): RentLedger => ({
  year, asOf: `${year}-12-31`, rows: id === 'p1' ? [erika] : [], settlementOnly: [],
  carriedOnly: id === 'p1' ? [{ tenancyId: 't2', tenantName: 'Olaf', unitName: 'OG', end: `${YEAR - 1}-06-30`, openCents: 12000, notDemandableCents: 0, notDemandable: [] }] : [],
  totals: { sollYearCents: 960000, paidYearCents: 880000, settlementYearCents: 0, openCents: 92000, notDemandableCents: 0 },
})

let properties: Property[] = []
let broken: string[] = []
let claims: Partial<TenantClaimView>[] = []
let payments: unknown[] = []
let calls: string[] = []
beforeEach(() => {
  properties = [HOUSES[0] as Property]
  broken = []
  claims = []
  payments = [{ id: 'z1', tenancyId: 't1', date: `${YEAR}-02-01`, amountCents: 80000, kind: 'rent' }]
  calls = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    calls.push(u.pathname + u.search)
    if (u.pathname === '/api/properties') return json(properties)
    const id = u.searchParams.get('property') ?? 'p1'
    if (broken.includes(id)) return json({ error: 'Gerade nicht zu lesen.' }, 503)
    if (u.pathname.includes('/statement/')) return json({ statement: { open: u.pathname.endsWith('/t1') ? [{ month: `${YEAR}-01`, dueOn: `${YEAR}-01-03`, openCents: 80000 }] : [{ month: `${YEAR - 1}-06`, dueOn: `${YEAR - 1}-06-04`, openCents: 12000 }] } })
    if (u.pathname.startsWith('/api/rentledger/')) return json(ledger(id, Number(u.pathname.split('/')[3])))
    if (u.pathname === '/api/tenant-claims') return json({ claims, stale: [] })
    if (u.pathname === '/api/settlement-claims') return json({ claims: [], unassigned: [], staleDesignations: [] })
    if (u.pathname === '/api/tax/overview/years') return json({ error: 'Nicht in diesem Test.' }, 503)
    if (u.pathname === '/api/units') return json(id === 'p1' ? UNITS : [])
    if (u.pathname === '/api/tenancies') return json(id === 'p1' ? TENANCIES : [])
    if (u.pathname === '/api/deposit-entries') return json(id === 'p1' ? DEPOSITS : [])
    if (u.pathname === '/api/payments') return json(id === 'p1' ? payments : [])
    return json([])
  })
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

test('Offene Posten: ein Haus, dieselben Mieter und Beträge wie die Karte im Cockpit; „Bearbeiten“ führt ins Mietkonto', async () => {
  const { report, navigate } = await open('Offene Posten')
  const shown = cells(await within(report).findByRole('table', { name: 'Offene Posten' })).map((r) => [r[0], r[4]])
  expect(shown.map((r) => r[1])).toEqual(['800,00 €', '120,00 €'])
  expect(text(await within(report).findByText(/^Fällig und offen/))).toBe('Fällig und offen: 920,00 € bei 2 Mietern.')
  // Stand heute: das laufende Jahr, kein Feld für den Zeitraum
  expect(calls.some((c) => c.startsWith(`/api/rentledger/${YEAR}?`))).toBe(true)
  expect(within(report).queryByRole('combobox', { name: /jahr/i })).toBeNull()
  fireEvent.click(within(report).getByRole('button', { name: 'Bearbeiten in „Mietkonto · Zahlungen“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('mietkonto:zahlungen'))
  cleanup()
  shell(<ArrearsCard properties={HOUSES} currentId="p1" onGo={() => {}} />)
  const card = await screen.findByRole('table', { name: 'Mietrückstände' })
  for (const [i, row] of cells(card).slice(0, 2).entries()) expect(row).toContain(shown[i]?.[1])
  expect(document.body.textContent?.replace(/\u00a0/g, ' ')).toContain('zusammen 920,00 €')
})

// #1293: dieselbe Regel wie „Offene Posten“
test('Karte „Mietrückstände“: sagt, wo für das Jahr keine Mietzahlung erfasst ist', async () => {
  const text = async () => { shell(<ArrearsCard properties={HOUSES} currentId="p1" onGo={() => {}} />); await screen.findByRole('table', { name: 'Mietrückstände' }); const t = document.body.textContent ?? ''; cleanup(); return t }
  expect(await text()).not.toContain('erfasst')
  payments = [{ id: 'z1', tenancyId: 't1', date: `${YEAR - 1}-02-01`, amountCents: 80000, kind: 'rent' }]
  expect(await text()).toContain(`Im Jahr ${YEAR} ist noch keine Mietzahlung erfasst: Lindenweg.`)
  payments = []
  const never = await text()
  expect(never).toContain('Noch keine Miete erfasst: Lindenweg.')
  // Auf der Karte kurz: Am Handy schob der lange Satz die Beträge aus dem Bild; er steht im Mietkonto
  expect(never).not.toContain('Mieteinzug')
})

test('Offene Posten über alle Objekte: Summe je Objekt, ohne Mieter ein Strich, „Bearbeiten“ wechselt das Objekt, Nichtgeladenes ist genannt', async () => {
  properties = HOUSES
  const { report, navigate } = await open('Offene Posten')
  all(report)
  const sums = await within(report).findByRole('table', { name: 'Summe je Objekt' })
  expect(cells(sums).map((r) => r[4])).toEqual(['920,00 €', '-', '920,00 €'])
  fireEvent.click(within(report).getByRole('button', { name: /^Bearbeiten: Hafenstraße/ }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('mietkonto:zahlungen'))
  expect(document.querySelector('output')?.textContent).toBe('p2')
  cleanup()
  sessionStorage.clear()
  broken = ['p2']
  const second = await open('Offene Posten')
  all(second.report)
  expect(await within(second.report).findByText(/Gerechnet ohne Hafenstraße \(nicht geladen\)\./)).toBeTruthy()
})

test('Mieteinnahmen: Beträge wie die Übersicht im Mietkonto, die Monate darunter; ein anderes Jahr lädt dessen Mietkonto', async () => {
  const { report, navigate } = await open('Mieteinnahmen')
  const shown = cells(await within(report).findByRole('table', { name: 'Je Mieter' }))
  const january = cells(within(report).getByRole('table', { name: 'Mieteinnahmen je Monat: Erika, EG' }))[0]
  expect(january).toEqual(['Januar', '800,00 €', '-', '800,00 €', 'offen'])
  fireEvent.change(within(report).getByRole('combobox', { name: 'Kalenderjahr' }), { target: { value: String(YEAR - 1) } })
  await waitFor(() => expect(calls.some((c) => c.startsWith(`/api/rentledger/${YEAR - 1}?`))).toBe(true))
  fireEvent.click(await within(report).findByRole('button', { name: 'Bearbeiten in „Mietkonto · Zahlungen“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('mietkonto:zahlungen'))
  cleanup()
  sessionStorage.clear()
  localStorage.clear()
  shell(<Mietkonto />)
  const card = (await screen.findByRole('heading', { name: /Erika/ })).closest('section')
  for (const c of shown[0]?.slice(1, 4) ?? []) expect(text(card)).toContain(c)
})

test('Kautionen: dieselben Beträge und derselbe Satz wie der Reiter, der Ausgezogene zuerst; „Bearbeiten“ führt in den Reiter', async () => {
  const { report, navigate } = await open('Kautionen')
  const shown = cells(await within(report).findByRole('table', { name: 'Kautionen' }))
  expect(shown[0]?.[0]).toContain('Olaf')
  const total = text(within(report).getByText(/^Laut den Kautionsbuchungen liegen bei Ihnen/))
  fireEvent.click(within(report).getByRole('button', { name: 'Bearbeiten in „Mietkonto · Kautionen“ →' }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('mietkonto:kautionen'))
  cleanup()
  shell(<DepositOverview scope="property" onScopeChange={() => {}} />)
  expect(text(await screen.findByText(/^Laut den Kautionsbuchungen liegen bei Ihnen/))).toBe(total)
  const work = cells(screen.getAllByRole('table')[0] as HTMLElement)
  expect(work[0]?.[0]).toContain('Olaf')
  for (const i of [0, 1]) for (const c of shown[i]?.slice(1, 6) ?? []) if (c !== '-') expect(work[i]?.join('|')).toContain(c)
})

test('Mieteinnahmen: ab fünf Objekten die Kurzfassung, „Monate zeigen“ schaltet sie zu; bei einem kleinen Haus gibt es die Wahl nicht', async () => {
  const single = await open('Mieteinnahmen')
  await within(single.report).findByRole('table', { name: 'Mieteinnahmen je Monat: Erika, EG' })
  expect(within(single.report).queryByRole('checkbox', { name: /^Monate zeigen/ })).toBeNull()
  cleanup()
  sessionStorage.clear()
  properties = [...HOUSES, house('p3', 'C'), house('p4', 'D'), house('p5', 'E')]
  const { report } = await open('Mieteinnahmen')
  all(report)
  await within(report).findByRole('table', { name: 'Summe je Objekt' })
  const box = within(report).getByRole('checkbox', { name: /^Monate zeigen/ }) as HTMLInputElement
  expect(box.checked).toBe(false)
  expect(within(report).queryByText('Monate von Erika, EG')).toBeNull()
  fireEvent.click(box)
  expect(await within(report).findByText('Monate von Erika, EG')).toBeTruthy()
})

test('Mieteinnahmen über zwei Jahre: das zweite lädt nach, das erste nicht noch einmal; der Rückstand wird nicht addiert, nach Wohnung lässt sich gruppieren', async () => {
  const { report } = await open('Mieteinnahmen')
  await within(report).findByRole('table', { name: 'Je Mieter' })
  // Ohne Wahl nur das Jahr der Seitenleiste
  const year = Number(calls.find((c) => c.startsWith('/api/rentledger/'))?.split(/[/?]/)[3])
  expect(calls.filter((c) => c.startsWith('/api/rentledger/'))).toHaveLength(1)
  const field = within(report).getByRole('combobox', { name: 'Kalenderjahr' }) as HTMLSelectElement
  expect([...field.options].map((o) => o.textContent)).not.toContain('Alle Jahre')
  fireEvent.change(field, { target: { value: 'span' } })
  const from = await within(report).findByRole('combobox', { name: 'Von' })
  const other = [...(from as HTMLSelectElement).options].map((o) => Number(o.value)).find((y) => y !== year) ?? expect.fail('nur ein Jahr zur Wahl')
  fireEvent.change(from, { target: { value: String(Math.min(year, other)) } })
  fireEvent.change(within(report).getByRole('combobox', { name: 'Bis' }), { target: { value: String(Math.max(year, other)) } })
  const sums = await within(report).findByRole('table', { name: 'Je Jahr' })
  expect(cells(sums).at(-1)?.slice(0, 4)).toEqual(['Summe', '19.200,00 €', '17.600,00 €', 'nicht addiert'])
  expect(calls.filter((c) => c.startsWith(`/api/rentledger/${year}?`))).toHaveLength(1)
  fireEvent.change(within(report).getByRole('combobox', { name: 'Gruppieren nach' }), { target: { value: 'unit' } })
  expect(await within(report).findByRole('table', { name: 'Je Wohnung' })).toBeTruthy()
})

test('Mieteinnahmen sagen, dass es nicht die Zahlen der Steuer sind, und führen zum Überschuss', async () => {
  const { report } = await open('Mieteinnahmen')
  expect(within(report).getByText(/nicht die der Steuer/)).toBeTruthy()
  fireEvent.click(within(report).getByRole('button', { name: 'Zum Überschuss' }))
  expect(await screen.findByRole('region', { name: 'Überschuss je Objekt über die Jahre' })).toBeTruthy()
})

test('Offene Posten: ab fünf Objekten zuerst je Mieter, „Einzelne Posten zeigen“ holt sie und bleibt nach „← Alle Berichte“', async () => {
  properties = [...HOUSES, house('p3', 'C'), house('p4', 'D'), house('p5', 'E')]
  const { report } = await open('Offene Posten')
  all(report)
  const box = await within(report).findByRole('checkbox', { name: /^Einzelne Posten zeigen/ }) as HTMLInputElement
  expect(box.checked).toBe(false)
  expect(within(report).queryByRole('table', { name: /^Offene Posten/ })).toBeNull()
  fireEvent.click(box)
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Offene Posten)' }))
  expect((await screen.findByRole('checkbox', { name: /^Einzelne Posten zeigen/ }) as HTMLInputElement).checked).toBe(true)
})

test('Offene Posten: die Zahl am Filter „Art“ zählt Offenes, kein Guthaben', async () => {
  claims = [
    { designation: 'forderung:x', tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', kind: 'damage', label: 'Schaden Tür', date: `${YEAR}-01-01`, amountCents: 20000, paidCents: 0, openCents: 20000, payments: [] },
    { designation: 'forderung:y', tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', kind: 'damage', label: 'Schaden Fenster', date: `${YEAR}-01-01`, amountCents: 20000, paidCents: 25000, openCents: -5000, payments: [] },
  ]
  const { report } = await open('Offene Posten')
  await within(report).findByRole('table', { name: 'Offene Posten' })
  fireEvent.click(within(report).getByRole('button', { name: /^Filter/ }))
  expect(within(report).getByRole('button', { name: /^Sonstige Forderung/ }).textContent).toMatch(/\b1$|\(1\)/)
})

test('Offene Posten: „nur Miete“ ist ein Klick im Filter, sobald es mehr als eine Art gibt', async () => {
  claims = [{ designation: 'forderung:x', tenancyId: 't1', tenantName: 'Erika', unitName: 'EG', kind: 'damage', label: 'Schaden Tür', date: `${YEAR}-01-01`, amountCents: 20000, paidCents: 0, openCents: 20000, payments: [] }]
  const { report } = await open('Offene Posten')
  await within(report).findByRole('table', { name: 'Offene Posten' })
  fireEvent.click(within(report).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(report).getByRole('button', { name: /^Miete/ }))
  const table = await within(report).findByRole('table', { name: 'Offene Posten' })
  expect(text(table)).not.toContain('Schaden Tür')
  expect(within(report).getByText(/^Nicht enthalten: 1 Posten/)).toBeTruthy()
})

test('Mieteinnahmen: „Monate zeigen“ bleibt nach „← Alle Berichte“ wie die Filter', async () => {
  properties = [...HOUSES, house('p3', 'C'), house('p4', 'D'), house('p5', 'E')]
  const { report } = await open('Mieteinnahmen')
  all(report)
  fireEvent.click(await within(report).findByRole('checkbox', { name: /^Monate zeigen/ }))
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Ansehen (Mieteinnahmen)' }))
  expect((await screen.findByRole('checkbox', { name: /^Monate zeigen/ }) as HTMLInputElement).checked).toBe(true)
})
