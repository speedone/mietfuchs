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
// Was der Server beim nächsten Speichern dazutut (ein Beleg, den das Formular anhängte)
let nextSaved: Partial<CostItem> = {}
const item = (id: string, patch: Partial<CostItem>): CostItem => ({ id, propertyId: 'objekt-1', period: PERIOD, category: 'Gartenpflege', description: id, amountCents: 10000, key: 'area', ...patch } as CostItem)

let nextId = 0

beforeEach(() => {
  nextId = 0
  nextSaved = {}
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const method = init?.method ?? 'GET'
    // Anlegen und Speichern wie der Server: die Position mit Kennung zurück, beim nächsten Laden in der Liste
    if (path === '/api/costItems' && method === 'POST') {
      const created = { ...(JSON.parse(String(init?.body)) as Partial<CostItem>), id: `neu${++nextId}`, propertyId: 'objekt-1' } as CostItem
      costItems = [...costItems, created]
      return new Response(JSON.stringify(created), { status: 201, headers: { 'content-type': 'application/json' } })
    }
    if (path.startsWith('/api/costItems/') && method === 'PUT') {
      const id = path.slice('/api/costItems/'.length)
      costItems = costItems.map((c) => (c.id === id ? { ...c, ...(JSON.parse(String(init?.body)) as Partial<CostItem>), ...nextSaved } : c))
      return new Response(JSON.stringify(costItems.find((c) => c.id === id)), { status: 200, headers: { 'content-type': 'application/json' } })
    }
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
  fireEvent.click(within(section).getByRole('button', { name: /^Filter/ }))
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

const editButton = (section: HTMLElement, id: string) => section.querySelector(`tr[data-item="${id}"]`)?.querySelector<HTMLElement>('[aria-label^="Kostenposition bearbeiten"]') ?? null

// Integrationsdurchsicht S1: Nach dem Sprung hat das ✎ der wieder gezeigten Position den Fokus, und das Fenster gibt
// ihn beim Schließen dorthin zurück (nicht an body).
test('Sprung auf eine ausgefilterte Position: Fokus auf ihrem ✎, nach dem Schließen wieder dort', async () => {
  costItems = [...Array.from({ length: 10 }, (_, i) => item(`b${i}`, { invoiceFile: `b${i}.pdf` })), item('o1', {})]
  localStorage.setItem('mietfuchs.tabelle.kosten', JSON.stringify({ v: 1, sort: null, filters: ['without-receipt'] }))
  render(<PeriodProvider><PropertyProvider><UIProvider><Kosten units={UNITS} settings={null} focus={{ kind: 'costItem', id: 'b3' }} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  const section = await card()
  const dialog = await screen.findByRole('dialog', undefined, { timeout: 5000 })
  const edit = editButton(section, 'b3')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(edit))
  expect(edit).not.toBeNull()
})

// Integrationsdurchsicht S2: Eine Position, die nach dem Speichern nicht mehr passt, bleibt zu sehen und zählt in der
// Summe der gezeigten und in „n von m“ mit.
test('gespeichert und nicht mehr passend: bleibt zu sehen und zählt in Summe und „n von m“', async () => {
  costItems = [
    ...Array.from({ length: 9 }, (_, i) => item(`b${i}`, { amountCents: 1000, invoiceFile: `b${i}.pdf` })),
    item('o1', { amountCents: 30000 }), item('o2', { amountCents: 12000 }),
  ]
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
  fireEvent.click(within(section).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(section).getByRole('button', { name: /^ohne Beleg/ }))
  await waitFor(() => expect(shownItems(section)).toEqual(['o1', 'o2']))
  fireEvent.click(editButton(section, 'o1') as HTMLElement)
  const dialog = await screen.findByRole('dialog')
  nextSaved = { invoiceFile: 'o1.pdf' }
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(costItems.find((c) => c.id === 'o1')?.invoiceFile).toBe('o1.pdf'))
  await waitFor(() => expect(shownItems(section)).toEqual(['o1', 'o2']))
  const foot = section.querySelector('tfoot') as HTMLElement
  await waitFor(() => expect(within(foot).getByText('Summe der gezeigten (2)')).toBeTruthy())
  expect([...foot.querySelectorAll('tr')][0]?.textContent).toContain(fmtEuro(42000))
  // Seit #1012 stehen in der Karte auch die Statusregionen von „Alle auswählen“
  await waitFor(() => expect(within(section).getAllByRole('status').map((st) => st.textContent)).toContain('2 von 11 Positionen'))
})

// Integrationsdurchsicht S3: Eine neue Position bleibt zu sehen, auch wenn die Suche sie ausblendete; sonst lüde die
// Liste zur zweiten Eingabe ein.
test('neue Position unter aktiver Suche bleibt zu sehen', async () => {
  costItems = Array.from({ length: 11 }, (_, i) => item(`b${i}`, { amountCents: 1000 }))
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
  fireEvent.change(within(section).getByRole('searchbox'), { target: { value: 'b10' } })
  await waitFor(() => expect(shownItems(section)).toEqual(['b10']))
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/ }))
  const box = screen.getByRole('dialog')
  fireEvent.change(within(box).getByLabelText(/^Beschreibung/), { target: { value: 'Grundsteuer' } })
  fireEvent.change(within(box).getByLabelText(/^Betrag/), { target: { value: '100' } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(shownItems(section)).toEqual(['b10', 'neu1']))
})

// Integrationsdurchsicht S3: ebenso, was aus dem Vorjahr übernommen wird
test('aus dem Vorjahr übernommen unter aktiver Suche bleibt zu sehen', async () => {
  const previous = calendarPeriod(new Date().getFullYear() - 2)
  costItems = [...Array.from({ length: 11 }, (_, i) => item(`b${i}`, { amountCents: 1000 })), item('alt', { period: previous, category: 'Grundsteuer', description: 'Grundsteuer' })]
  page()
  const section = await card()
  await waitFor(() => expect(shownItems(section)).toHaveLength(11))
  fireEvent.change(within(section).getByRole('searchbox'), { target: { value: 'b10' } })
  await waitFor(() => expect(shownItems(section)).toEqual(['b10']))
  fireEvent.click(screen.getByRole('button', { name: /^Aus \d{4} übernehmen/ }))
  fireEvent.change(await screen.findByLabelText(/^Betrag \d{4} für Grundsteuer/), { target: { value: '200,00' } })
  fireEvent.click(screen.getByRole('button', { name: /für \d{4} anlegen/ }))
  await waitFor(() => expect(costItems.some((c) => c.id === 'neu1')).toBe(true))
  await waitFor(() => expect(shownItems(section)).toEqual(['b10', 'neu1']))
})
