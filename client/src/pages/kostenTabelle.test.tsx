// @vitest-environment jsdom
// Kostenpositionen als Tabelle (#1051, Entwurf Abschnitt 3): ohne Sortierung gruppiert je Beleg wie bisher; sortiert oder
// eingegrenzt flach, mit dem Beleg in der Zeile; die Summe bleibt die aller Positionen, darüber die Summe der gezeigten.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { CostItem, Unit } from '../types'
import { PeriodProvider } from '../period'
import { calendarPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { fmtEuro } from '../api'
import Kosten from './Kosten'

vi.setConfig({ testTimeout: 20000 })
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const PERIOD = calendarPeriod(new Date().getFullYear() - 1)
let costItems: CostItem[] = []
const item = (id: string, patch: Partial<CostItem>): CostItem => ({ id, propertyId: 'objekt-1', period: PERIOD, category: 'Gartenpflege', description: id, amountCents: 10000, key: 'area', ...patch } as CostItem)

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '' }],
      '/api/costItems': costItems,
    }
    return new Response(JSON.stringify(responses[path] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<PeriodProvider><PropertyProvider><UIProvider><Kosten units={UNITS} settings={null} /></UIProvider></PropertyProvider></PeriodProvider>)
const card = async () => (await screen.findByRole('heading', { name: /^Kostenpositionen/ }, { timeout: 5000 })).closest('section') as HTMLElement
const shownItems = (section: HTMLElement) => [...section.querySelectorAll<HTMLElement>('tr[data-item]')].filter((r) => !r.hidden).map((r) => r.dataset.item)

test('gruppiert je Beleg; Sortieren nach Betrag macht die Liste flach, der Beleg steht in der Zeile', async () => {
  costItems = [
    item('w1', { category: 'Wasserversorgung', amountCents: 50000, invoiceFile: 'sw.pdf', vendor: 'Stadtwerke' }),
    item('g', { amountCents: 30000 }),
    item('w2', { category: 'Entwässerung', amountCents: 20000, invoiceFile: 'sw.pdf', vendor: 'Stadtwerke' }),
  ]
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toEqual(['w1', 'w2', 'g']))
  expect(within(section).getByText('Summe Beleg - Stadtwerke')).toBeTruthy()
  fireEvent.click(within(section).getByRole('button', { name: 'Betrag' }))
  expect(shownItems(section)).toEqual(['w2', 'g', 'w1'])
  expect(within(section).queryByText('Summe Beleg - Stadtwerke')).toBeNull()
  const w2 = section.querySelector('tr[data-item="w2"]') as HTMLElement
  expect(within(w2).getByRole('link', { name: /Beleg/ })).toBeTruthy()
})

test('ab zehn: Chip „ohne Beleg“, Summe der gezeigten über der Summe aller', async () => {
  costItems = [
    ...Array.from({ length: 9 }, (_, i) => item(`b${i}`, { amountCents: 1000, invoiceFile: `b${i}.pdf` })),
    item('o1', { amountCents: 30000 }), item('o2', { amountCents: 12000 }),
  ]
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
  fireEvent.click(within(section).getByRole('button', { name: /^ohne Beleg/ }))
  await waitFor(() => expect(shownItems(section)).toEqual(['o1', 'o2']))
  const foot = section.querySelector('tfoot') as HTMLElement
  expect(within(foot).getByText('Summe der gezeigten (2)')).toBeTruthy()
  const [mine, all] = [...foot.querySelectorAll('tr')].map((r) => r.textContent ?? '')
  expect(mine).toContain(fmtEuro(42000))
  expect(all).toContain(fmtEuro(51000))
})

test('Sprung auf eine ausgefilterte Position nimmt den gemerkten Filter zurück', async () => {
  costItems = [...Array.from({ length: 10 }, (_, i) => item(`b${i}`, { invoiceFile: `b${i}.pdf` })), item('o1', {})]
  localStorage.setItem('mietfuchs.tabelle.kosten', JSON.stringify({ v: 1, sort: null, filters: ['without-receipt'] }))
  render(<PeriodProvider><PropertyProvider><UIProvider><Kosten units={UNITS} settings={null} focus={{ kind: 'costItem', id: 'b3' }} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
})

// Durchsicht Schritt 2, K3: Passt keine Position, verschwindet die Tabelle; die Summe aller bleibt zu lesen.
test('nichts passt: die Summe aller Positionen steht weiter da', async () => {
  costItems = [...Array.from({ length: 10 }, (_, i) => item(`b${i}`, { amountCents: 1000 })), item('o1', { amountCents: 30000 })]
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
  fireEvent.change(within(section).getByRole('searchbox', { name: 'Suchen' }), { target: { value: 'gibtsnicht' } })
  await waitFor(() => expect(section.querySelector('table')?.closest('[hidden]')).not.toBeNull())
  const total = within(section).getByText(/^Summe aller Positionen:/)
  expect(total.textContent).toContain(fmtEuro(40000))
})
