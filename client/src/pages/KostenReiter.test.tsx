// @vitest-environment jsdom
// Kosten in Reitern (#991, Schritt 4): Positionen und Vergleich zum Vorjahr (vorher die Seite „Kostenvergleich“). Der
// Knopf zum Anlegen steht im Kopf der Seite, solange die Positionen offen sind; ein Sprung auf „Kosten je Wohnung“
// öffnet den Vergleich.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Unit } from '../types'
import type { JumpTarget } from '../focus'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import KostenReiter from './KostenReiter'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const KEY = 'mietfuchs.kosten.reiter'
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    // Die Abrechnung lässt sich hier nicht laden; der Vergleich steht dann mit seinem Ladefehler da
    if (path.startsWith('/api/settlement')) return new Response(JSON.stringify({ error: 'nicht hier' }), { status: 500, headers: { 'content-type': 'application/json' } })
    const body = path === '/api/properties' ? [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }] : []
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

test('zwei Reiter, Positionen zuerst, „+ Kostenposition anlegen“ im Seitenkopf, nur solange die Positionen offen sind', async () => {
  page()
  const tabs = await screen.findAllByRole('tab', {}, SLOW)
  expect(tabs.map((t) => t.textContent)).toEqual(['Positionen', 'Vergleich zum Vorjahr'])
  expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Kosten'])
  await waitFor(() => expect(headActions().textContent).toBe('+ Kostenposition anlegen'), SLOW)
  // Der Vergleich hängt erst ein, wenn jemand ihn öffnet
  expect(screen.queryByText(/Kosten und Abrechnungsstand/)).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: 'Vergleich zum Vorjahr' }))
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

test('ein Sprung auf „Kosten je Wohnung“ öffnet den Vergleich', async () => {
  page({ kind: 'section', section: 'costsByUnit' })
  await waitFor(() => expect(selected()).toBe('Vergleich zum Vorjahr'), SLOW)
})

test('ein Sprung auf eine neue Position öffnet die Positionen, auch aus dem Vergleich', async () => {
  sessionStorage.setItem(KEY, 'vergleich')
  page({ kind: 'new', what: 'costItem' })
  await waitFor(() => expect(selected()).toBe('Positionen'), SLOW)
  expect(await screen.findByRole('dialog', { name: /Kostenposition/ }, SLOW)).toBeTruthy()
})
