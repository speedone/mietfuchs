// @vitest-environment jsdom
// #1093: Die Kachel eines Monats unter dem Soll nennt sichtbar gezahlt, offen und gestundet. Ein gestundeter Monat mit
// Teilzahlung ist farblich und im Text von einem ganz offenen gestundeten Monat zu unterscheiden; ohne Teilzahlung und
// ohne Stundung bleibt die Kachel, wie sie war.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { InstallmentPlanView, RentLedger, RentLedgerRow, RentMonth, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const TENANCY: Tenancy = { id: 't1', unitId: 'u1', tenantName: 'Becker', persons: 1, personHistory: [], start: `${YEAR - 2}-01-01`, end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: `${YEAR - 2}-01`, monthlyCents: 60000 }] }
const paid = (m: number): RentMonth => ({ month: m, baseRentCents: 60000, prepaymentCents: 0, flatRateCents: 0, sollCents: 60000, paidCents: 60000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0 })
const months: RentMonth[] = Array.from({ length: 12 }, (_, i) => paid(i + 1))
// März teilweise bezahlt, April gestundet mit Teilzahlung, Mai ganz gestundet, Juni offen ohne Zahlung.
months[2] = { ...paid(3), paidCents: 20000, status: 'partial', openRentCents: 40000 }
months[3] = { ...paid(4), paidCents: 25000, status: 'notDue', openRentCents: 35000, deferredCents: 35000 }
months[4] = { ...paid(5), paidCents: 0, status: 'notDue', openRentCents: 60000, deferredCents: 60000 }
months[5] = { ...paid(6), paidCents: 0, status: 'open', openRentCents: 60000 }
const ROW: RentLedgerRow = {
  tenancyId: 't1', tenantName: 'Becker', unitName: 'EG', months,
  sollYearCents: 720000, baseRentYearCents: 720000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 525000, settlementYearCents: 0, balanceCents: -195000, dueSollCents: 720000, arrearsCents: 100000, openMonths: 2,
  notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: -195000,
}
const LEDGER: RentLedger = {
  year: YEAR, rows: [ROW], carriedOnly: [], settlementOnly: [],
  totals: { sollYearCents: 720000, paidYearCents: 525000, settlementYearCents: 0, openCents: 195000, notDemandableCents: 0 },
}

// Durchsicht S1: eine Ratenvereinbarung über den Rückstand; eine über eine Nachzahlung steht schon an ihrer Abrechnung.
const PLAN: InstallmentPlanView = {
  id: 'ip', tenancyId: 't1', subject: 'arrears', months: [{ month: `${YEAR}-04`, cents: 35000 }, { month: `${YEAR}-05`, cents: 60000 }],
  agreedOn: `${YEAR}-06-10`, createdOn: `${YEAR}-06-10`, totalCents: 95000, acceleration: false,
  rates: [{ dueOn: `${YEAR}-07-01`, cents: 50000, paidCents: 20000, state: 'overdue' }, { dueOn: `${YEAR + 5}-08-01`, cents: 45000, paidCents: 0, state: 'open' }],
  tenantName: 'Becker', unitName: 'EG', label: 'Mietrückstand April und Mai', paidCents: 20000, openCents: 75000, overdueCents: 30000,
}
const SETTLEMENT_PLAN: InstallmentPlanView = { ...PLAN, id: 'sp', subject: 'settlement', months: undefined, designation: 'x', label: 'Nachzahlung aus der Abrechnung' }

let shown: RentLedgerRow = ROW
beforeEach(() => {
  shown = ROW
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': [TENANCY],
      '/api/payments': [],
      '/api/units': UNITS,
      '/api/installment-plans': [PLAN, SETTLEMENT_PLAN],
    }
    return new Response(JSON.stringify(path.startsWith('/api/rentledger/') ? { ...LEDGER, rows: [shown] } : responses[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const plain = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')
const tile = async (short: string) => {
  const label = await screen.findByText(short, { selector: '.rent-month > .m' }, { timeout: 5000 })
  return label.closest('.rent-month') as HTMLElement ?? expect.fail(`keine Kachel ${short}`)
}
const visible = (el: HTMLElement) => plain([...el.querySelectorAll(':scope > span:not(.sr-only)')].map((s) => s.textContent).join(' | '))

test('teilweise bezahlt: die Kachel nennt gezahlt und offen sichtbar, Titel und Name sagen dasselbe', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const march = await tile('Mär')
  expect(march.className).toContain('partial')
  expect(visible(march)).toContain('gezahlt 200,00 €')
  expect(visible(march)).toContain('offen 400,00 €')
  expect(plain(march.getAttribute('title'))).toContain('gezahlt 200,00 €')
  // Der Name des Knopfs nennt gezahlt nur einmal (sichtbar), der Zusatz für Vorleser wiederholt es nicht.
  expect(plain(march.textContent).match(/gezahlt/g)?.length).toBe(1)
  expect(plain(march.textContent)).toMatch(/Zahlung anlegen$/)
})

test('gestundet mit Teilzahlung: gezahlt und gestundet sichtbar, gelb gestrichelt; ganz gestundet nur gestundet, grau', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const april = await tile('Apr')
  expect(april.className).toContain('notDue')
  expect(april.className).toContain('border-amber')
  expect(april.className).toContain('text-amber')
  expect(visible(april)).toContain('gezahlt 250,00 €')
  expect(visible(april)).toContain('gestundet 350,00 €')
  expect(visible(april)).not.toContain('offen')
  // In Worten, dass die Stundung aus der Ratenvereinbarung kommt (für Vorleser und im Titel)
  expect(plain(april.textContent)).toContain('Ratenvereinbarung')
  expect(plain(april.getAttribute('title'))).toContain('gestundet (Ratenvereinbarung) 350,00 €')

  const may = await tile('Mai')
  expect(may.className).toContain('notDue')
  expect(may.className).not.toContain('amber')
  expect(visible(may)).toContain('gestundet 600,00 €')
  expect(visible(may)).not.toContain('gezahlt')
})

test('ohne Teilzahlung und ohne Stundung bleibt die Kachel wie bisher', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const june = await tile('Jun')
  expect(june.className).toContain('open')
  expect(visible(june)).toBe('Jun | 600,00 €')
  const jan = await tile('Jan')
  expect(visible(jan)).toBe('Jan | 600,00 €')
  // Die Legende erklärt „gestundet“ in Worten
  expect(within(document.body).getByText(/„gestundet“/)).toBeTruthy()
})

test('Durchsicht S1: die Karte des Mieters nennt die Ratenvereinbarung über den Rückstand mit Gesamtbetrag, gezahlt und Rest', async () => {
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const line = await screen.findByText(/^Ratenvereinbarung: Mietrückstand April und Mai/, {}, { timeout: 5000 })
  expect(plain(line.textContent)).toBe('Ratenvereinbarung: Mietrückstand April und Mai, gesamt 950,00 €, gezahlt 200,00 €, Rest 750,00 €, davon überfällig 300,00 € (Stand heute)')
  // Die Vereinbarung über eine Nachzahlung steht an ihrer Abrechnung, nicht noch einmal hier
  expect(screen.queryByText(/Nachzahlung aus der Abrechnung/)).toBeNull()
})

// #1161: Ab Juli gebührt die Miete dem Erwerber.
test('verkauftes Objekt: Monate nach dem Übergang heißen so, der Rückstand davor bleibt', async () => {
  const none = (m: number): RentMonth => ({ ...paid(m), baseRentCents: 0, sollCents: 0, paidCents: 0 })
  shown = { ...ROW, months: months.map((mo) => (mo.month < 7 ? mo : none(mo.month))), sollYearCents: 360000, baseRentYearCents: 360000, rentTransfer: { from: `${YEAR}-07`, unclaimedCents: 20000 } }
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  expect(plain((await tile('Aug')).textContent + ((await tile('Aug')).getAttribute('title') ?? ''))).toMatch(/nach dem Übergang/)
  expect((await tile('Jun')).className).toContain('open')
  expect(screen.getByText(new RegExp(`^Ab Juli ${YEAR} gebührt die Miete dem Erwerber`))).toBeTruthy()
  expect(screen.getByText(/200,00.€ aus Zahlungen dieses Jahres sind keinem Monat zugeordnet/)).toBeTruthy()
  expect(screen.queryByText(/keine Kaltmiete/i)).toBeNull()
})
