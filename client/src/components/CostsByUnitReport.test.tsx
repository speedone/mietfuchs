// @vitest-environment jsdom
// #801 (Entwurf 2026-12-05 9.1): „Kosten je Wohnung“ mit Grafik, Tabelle derselben Zahlen, Positionen je Einheit und CSV;
// seit #1128 ein Bericht der Seite „Berichte“ (vorher ein Reiter der Kosten, #1010).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CostsByUnit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import CostsByUnitReport from './CostsByUnitReport'

const YEAR = new Date().getFullYear() - 1
const SLOW = { timeout: 5000 }
const REPORT: CostsByUnit = { year: YEAR, totalCents: 48900, rows: [
  { unitId: 'u1', name: 'EG', runningCents: 18900, maintenanceCents: 0, fromWorksCents: 18900, totalCents: 18900, items: [
    { costItemId: 'c1', category: 'Heizung und Warmwasser', description: 'Wartung Therme', vendor: 'Heizung Huber', invoiceFile: '7_Wartung Therme.pdf', amountCents: 18900, maintenance: false,
      works: [{ id: 'w1', doneOn: `${YEAR}-03-04`, kind: 'maintenance', contractor: 'Heizung Huber' }] },
  ] },
  { unitId: null, name: 'Ganzes Haus', runningCents: 0, maintenanceCents: 30000, fromWorksCents: 0, totalCents: 30000, items: [
    { costItemId: 'c2', category: 'Nicht umlagefähig', description: 'Dachreparatur', vendor: null, invoiceFile: null, amountCents: 30000, maintenance: true, works: [] },
  ] },
] }

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/costs-by-unit') return json(REPORT)
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Kosten je Wohnung: Grafik mit Tabelle derselben Zahlen, Positionen und CSV; „Alle Berichte“ schließt', async () => {
  const close = vi.fn()
  render(<PeriodProvider><PropertyProvider><CostsByUnitReport onClose={close} onNavigate={() => {}} /></PropertyProvider></PeriodProvider>)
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
  expect(screen.getByRole('region', { name: 'Kosten je Wohnung' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(close).toHaveBeenCalled()
})
