// @vitest-environment jsdom
// Zur ausgestellten Rechnung im Cockpit (#316, S1-7.2): Rücknahme ohne Zustimmung und Wegfall beim Mieter stehen dort mit
// dem Weg zur Abrechnung; was nur das Ausstellen aufhält, steht nur auf der Seite Abrechnung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Settings, Settlement, Unit } from '../types'
import { PeriodProvider } from '../period'
import { calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Cockpit from './Cockpit'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'Laden', areaM2: 100, participates: true }]
const subject = { kind: 'tenancy' as const, id: 't1' }
const SETTLEMENT: Settlement = {
  year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null,
  statements: [],
  invoicePending: [{ tenancyId: 't1', tenantName: 'Bäckerei', notices: [
    { code: 'vat.option-withdrawn', level: 'warning', title: 'Option zurückgenommen: Berichtigung erst nach Zustimmung des Finanzamts', text: 'Bäckerei: Die Rechnung Nr. X weist 437,00 € Umsatzsteuer aus.', subject },
    { code: 'vat.option-partial-correction', level: 'warning', title: 'Teilweise Nutzung: Berichtigung von Hand', text: 'Bäckerei: Laut Ihren Angaben nutzt der Mieter die Räume nur teilweise.', subject },
    { code: 'vat.invoice-data-missing', level: 'warning', title: 'Rechnung noch nicht ausgestellt', text: 'Bäckerei: Es fehlt Ihre Steuernummer.', subject },
  ] }],
}

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Hauptstr. 5', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === `/api/settlement/${YEAR}`) return json(SETTLEMENT)
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('vat.option-withdrawn steht im Cockpit mit „Zur Abrechnung“, die Datenlücke nicht', async () => {
  const navigate = vi.fn()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Cockpit units={UNITS} tenancies={[]} settings={{ landlordName: 'Erna', iban: '', paymentDeadlineDays: 30 } as Settings} updateStatus={null} reload={async () => {}} onNavigate={navigate} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  expect(await screen.findByText('Option zurückgenommen: Berichtigung erst nach Zustimmung des Finanzamts', undefined, SLOW)).toBeTruthy()
  expect(screen.queryByText(/Es fehlt Ihre Steuernummer/)).toBeNull()
  fireEvent.click(screen.getAllByRole('button', { name: 'Zur Abrechnung' })[0] ?? expect.fail('kein Knopf'))
  expect(navigate).toHaveBeenCalledWith('abrechnung')
})

// Durchsicht F2: Die Sperre bei teilweiser Nutzung betrifft die ausgestellte Rechnung wie die Rücknahme; sie gehört ins Cockpit.
test('vat.option-partial-correction steht im Cockpit', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Cockpit units={UNITS} tenancies={[]} settings={{ landlordName: 'Erna', iban: '', paymentDeadlineDays: 30 } as Settings} updateStatus={null} reload={async () => {}} onNavigate={vi.fn()} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  expect(await screen.findByText('Teilweise Nutzung: Berichtigung von Hand', undefined, SLOW)).toBeTruthy()
})
