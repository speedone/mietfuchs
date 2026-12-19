// @vitest-environment jsdom
// Kosten in Reitern (#991, Schritt 4): Positionen und Überblick & Vorjahr (vorher die Seite „Kostenvergleich“), seit
// #1010 dazu „Kosten je Wohnung“ als eigener Reiter. Der Knopf zum Anlegen steht im Kopf der Seite, solange die
// Positionen offen sind; ein Sprung auf „Kosten je Wohnung“ öffnet deren Reiter.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Unit } from '../types'
import type { JumpTarget } from '../focus'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import KostenReiter from './KostenReiter'
import { calendarPeriod, calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import type { CostItem, Settlement } from '../types'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const KEY = 'mietfuchs.kosten.reiter'
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]

let fetched: string[] = []
beforeEach(() => {
  fetched = []
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    const path = url.split('?')[0] ?? url
    // Die Abrechnung lässt sich hier nicht laden; der Vergleich steht dann mit seinem Ladefehler da
    if (path.startsWith('/api/settlement')) return new Response(JSON.stringify({ error: 'nicht hier' }), { status: 500, headers: { 'content-type': 'application/json' } })
    const body = path === '/api/properties' ? [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]
      : path === '/api/costs-by-unit' ? { year: 2025, totalCents: 0, rows: [] } : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (focus: JumpTarget | null = null) => render(
  <PeriodProvider><PropertyProvider><UIProvider>
    <KostenReiter units={UNITS} settings={null} focus={focus} onFocusDone={() => {}} onNavigate={() => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>,
)
const selected = () => screen.getAllByRole('tab').find((t) => t.getAttribute('aria-selected') === 'true')?.textContent
const headActions = () => document.querySelector('.page-head-actions') as HTMLElement

test('drei Reiter, Positionen zuerst, „+ Kostenposition anlegen“ im Seitenkopf, nur solange die Positionen offen sind', async () => {
  page()
  const tabs = await screen.findAllByRole('tab', {}, SLOW)
  expect(tabs.map((t) => t.textContent)).toEqual(['Positionen', 'Überblick & Vorjahr', 'Kosten je Wohnung'])
  expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Kosten'])
  await waitFor(() => expect(headActions().textContent).toBe('+ Kostenposition anlegen'), SLOW)
  // Der Vergleich hängt erst ein, wenn jemand ihn öffnet
  expect(screen.queryByText(/Kosten und Abrechnungsstand/)).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'Überblick & Vorjahr' }))
  expect(await screen.findByText(/Kosten und Abrechnungsstand/, undefined, SLOW)).toBeTruthy()
  await waitFor(() => expect(headActions().textContent).toBe(''), SLOW)
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  // Zurück: der Knopf steht wieder da
  fireEvent.click(screen.getByRole('tab', { name: 'Positionen' }))
  await waitFor(() => expect(headActions().textContent).toBe('+ Kostenposition anlegen'), SLOW)
})

test('„+ Kostenposition anlegen“ aus dem Kopf öffnet das Formular der Positionen', async () => {
  page()
  const add = await screen.findByRole('button', { name: '+ Kostenposition anlegen' }, SLOW)
  fireEvent.click(add)
  expect(await screen.findByRole('dialog', { name: /Kostenposition/ }, SLOW)).toBeTruthy()
})

// #1010: „Kosten je Wohnung“ hat einen eigenen Reiter; der Sprung aus „Erledigt & Schäden“ öffnet ihn und hebt die Karte
// hervor, der Überblick zeigt die Karte nicht mehr.
test('ein Sprung auf „Kosten je Wohnung“ öffnet deren Reiter und hebt die Karte hervor', async () => {
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider>
    <KostenReiter units={UNITS} settings={null} focus={{ kind: 'section', section: 'costsByUnit' }} onFocusDone={done} onNavigate={() => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>)
  await waitFor(() => expect(selected()).toBe('Kosten je Wohnung'), SLOW)
  await waitFor(() => expect(document.querySelector('[data-jump="costsByUnit"]')?.textContent).toContain('Kosten je Wohnung'), SLOW)
  await waitFor(() => expect(document.querySelector('[data-jump="costsByUnit"]')?.classList.contains('focus-target')).toBe(true), SLOW)
  await waitFor(() => expect(done).toHaveBeenCalled(), SLOW)
  expect(document.querySelectorAll('[data-jump="costsByUnit"]')).toHaveLength(1)
})

test('der Überblick zeigt „Kosten je Wohnung“ nicht mehr', async () => {
  sessionStorage.setItem(KEY, 'vergleich')
  page()
  await waitFor(() => expect(selected()).toBe('Überblick & Vorjahr'), SLOW)
  await screen.findByText(/Kosten und Abrechnungsstand/, undefined, SLOW)
  expect(fetched.some((u) => u.startsWith('/api/costs-by-unit'))).toBe(false)
})

test('ein Sprung auf eine neue Position öffnet die Positionen, auch aus dem Vergleich', async () => {
  sessionStorage.setItem(KEY, 'vergleich')
  page({ kind: 'new', what: 'costItem' })
  await waitFor(() => expect(selected()).toBe('Positionen'), SLOW)
  expect(await screen.findByRole('dialog', { name: /Kostenposition/ }, SLOW)).toBeTruthy()
})

// Durchsicht Schritt 4, M1: Nach einer Änderung unter „Positionen“ zeigt der Vergleich die neuen Zahlen.
test('zurück im Vergleich lädt er neu', async () => {
  page()
  const count = () => fetched.filter((u) => u.startsWith('/api/settlement')).length
  fireEvent.click(await screen.findByRole('tab', { name: 'Überblick & Vorjahr' }, SLOW))
  await waitFor(() => expect(count()).toBeGreaterThan(0), SLOW)
  const before = count()
  fireEvent.click(screen.getByRole('tab', { name: 'Positionen' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Überblick & Vorjahr' }))
  await waitFor(() => expect(count()).toBeGreaterThan(before), SLOW)
})

// Durchsicht #1010, M1: Nach einer Änderung unter „Positionen“ zeigt „Kosten je Wohnung“ die neuen Zahlen.
test('zurück in „Kosten je Wohnung“ lädt sie neu', async () => {
  page()
  const count = () => fetched.filter((u) => u.startsWith('/api/costs-by-unit')).length
  fireEvent.click(await screen.findByRole('tab', { name: 'Kosten je Wohnung' }, SLOW))
  await waitFor(() => expect(count()).toBeGreaterThan(0), SLOW)
  const before = count()
  fireEvent.click(screen.getByRole('tab', { name: 'Positionen' }))
  fireEvent.click(screen.getByRole('tab', { name: 'Kosten je Wohnung' }))
  await waitFor(() => expect(count()).toBeGreaterThan(before), SLOW)
})

// Durchsicht Schritt 4, S2: Kommt der Sprung, während der Vergleich offen und die Positionen schon eingehängt sind,
// bekommen die Positionen ihn erst, wenn ihr Reiter offen ist; sonst merkte sich das Formular keinen Knopf für den Fokus
// danach (der Knopf stand noch nicht im Kopf).
test('Sprung aus dem Vergleich in eine neue Position: nach dem Schließen steht der Fokus auf dem Knopf', async () => {
  const props = (focus: JumpTarget | null) => <PeriodProvider><PropertyProvider><UIProvider>
    <KostenReiter units={UNITS} settings={null} focus={focus} onFocusDone={() => {}} onNavigate={() => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>
  const { rerender } = render(props(null))
  await screen.findByRole('button', { name: '+ Kostenposition anlegen' }, SLOW)
  fireEvent.click(screen.getByRole('tab', { name: 'Überblick & Vorjahr' }))
  await waitFor(() => expect(headActions().textContent).toBe(''), SLOW)
  rerender(props({ kind: 'new', what: 'costItem' }))
  const dialog = await screen.findByRole('dialog', { name: /Kostenposition/ }, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(document.activeElement?.textContent).toBe('+ Kostenposition anlegen'), SLOW)
})

test('ein Sprung „carryOver“ öffnet die Positionen', async () => {
  sessionStorage.setItem(KEY, 'vergleich')
  page({ kind: 'carryOver', category: 'Müllabfuhr' })
  await waitFor(() => expect(selected()).toBe('Positionen'), SLOW)
})

test('„Aus … übernehmen …“ im Vergleich wechselt in die Positionen und setzt den Fokus auf den Betrag der Kostenart', async () => {
  const year = new Date().getFullYear() - 1
  const items: CostItem[] = [{ id: 's1', propertyId: 'objekt-1', period: calendarPeriod(year - 1), category: 'Schornsteinfeger', description: 'Kamin', amountCents: 9000, key: 'area' },
    { id: 'g2', propertyId: 'objekt-1', period: calendarPeriod(year), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 60000, key: 'area' }]
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const settlement: Settlement = { year, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(year)), deadline: `${year + 1}-12-31`, statements: [], landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0, totalCostsCents: 0, warnings: [], notices: [], closed: null }
    const body = path === '/api/properties' ? [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }]
      : path === '/api/costItems' ? items : path.startsWith('/api/settlement') ? settlement
      : path === '/api/costs-by-unit' ? { year, totalCents: 0, rows: [] } : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  sessionStorage.setItem(KEY, 'vergleich')
  page()
  fireEvent.click(await screen.findByRole('button', { name: `Aus ${year - 1} übernehmen …: Schornsteinfeger` }, SLOW))
  await waitFor(() => expect(selected()).toBe('Positionen'), SLOW)
  const amount = await screen.findByLabelText(`Betrag ${year} für Kamin`, undefined, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(amount), SLOW)
})
