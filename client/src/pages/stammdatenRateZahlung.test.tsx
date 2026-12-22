// @vitest-environment jsdom
// #1094: „Zahlung erfassen“ im Fenster „Ratenvereinbarung“ der Stammdaten schließt das Fenster und springt ins Mietkonto
// mit der vorbelegten Zahlung (Ziel `newPayment`); gebucht wird hier nichts.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { InstallmentPlanView, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })

const UNITS: Unit[] = [{ id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const TENANCY: Tenancy = {
  id: 'a', unitId: 'eg', tenantName: 'Mieter a', persons: 1, personHistory: [{ from: '2018-01-01', persons: 1 }], start: '2018-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
}
const PLAN: InstallmentPlanView = {
  id: 'p', tenancyId: 'a', subject: 'arrears', months: [{ month: '2019-10', cents: 30000 }], agreedOn: '2019-11-15', createdOn: '2019-11-15',
  totalCents: 30000, acceleration: false,
  rates: [{ dueOn: '2020-01-01', cents: 15000, paidCents: 0, state: 'overdue' }, { dueOn: '2020-02-01', cents: 15000, paidCents: 0, state: 'overdue' }],
  tenantName: 'Mieter a', unitName: 'EG', label: 'Mietrückstand Oktober 2019', paidCents: 0, openCents: 30000, overdueCents: 30000,
  openMonths: [{ month: '2019-10', cents: 30000 }],
}

let sent: string[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') sent.push(url)
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/installment-plans/options') return json({ settlements: [], months: [], claims: [] })
    if (path === '/api/installment-plans') return json([PLAN])
    if (/^\/api\/installment-plans\/p\/rates\/\d\/proposal$/.test(path)) return json({ rate: 0, payments: [{ designatedMonth: '2019-10', cents: 15000 }] })
    if (path === '/api/letter-design') return json({})
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('„Zahlung erfassen“ springt mit der vorbelegten Zahlung ins Mietkonto und schließt das Fenster', async () => {
  const onNavigate = vi.fn()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[TENANCY]} settings={null} reload={async () => {}} onNavigate={onNavigate} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Mehr/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Ratenvereinbarung/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Ratenvereinbarung: Mieter a' })
  const pay = await within(drawer).findAllByRole('button', { name: /^Zahlung erfassen/ })
  fireEvent.click(pay[0] ?? expect.fail('kein Knopf'))
  await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('mietkonto', {
    kind: 'newPayment',
    form: expect.objectContaining({ tenancyId: 'a', kind: 'rent', amount: '150,00', designatedMonth: '2019-10' }),
    rate: { planId: 'p', index: 0 },
  }))
  expect(screen.queryByRole('dialog', { name: 'Ratenvereinbarung: Mieter a' })).toBeNull()
  expect(sent).toEqual([])
})

// #1036: Eine Rate in „Demnächst fällig“ springt mit `{ kind: 'installments' }` und öffnet das Fenster des Mietverhältnisses.
test('Sprung aus „Demnächst fällig“ öffnet das Fenster „Ratenvereinbarung“', async () => {
  const onFocusDone = vi.fn()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[TENANCY]} settings={null} reload={async () => {}} focus={{ kind: 'installments', tenancyId: 'a' }} onFocusDone={onFocusDone} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await screen.findByRole('dialog', { name: 'Ratenvereinbarung: Mieter a' })
  expect(onFocusDone).toHaveBeenCalled()
})
