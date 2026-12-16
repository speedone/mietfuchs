// @vitest-environment jsdom
// Notiz am Mietverhältnis zum Lesen (#886): Bisher stand sie nur im Formular „Mietverhältnis bearbeiten“. Die Zeile trägt
// „Notiz lesen“, das Fenster zeigt den Text ohne Formular, „Bearbeiten“ darin öffnet das Formular des Mietverhältnisses.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'
import TenancyFileDrawer from '../components/TenancyFileDrawer'

vi.setConfig({ testTimeout: 20000 })

const UNITS: Unit[] = [{ id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const tenancy = (id: string, notes?: string): Tenancy => ({
  id, unitId: 'eg', tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2021-01-01', persons: 1 }], start: '2021-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...(notes !== undefined ? { notes } : {}),
})

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('„Notiz lesen“ nur mit Notiz; Lesen ohne Formular, „Bearbeiten“ öffnet das Mietverhältnis', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[tenancy('a', 'Schlüssel 2 beim Nachbarn.'), tenancy('b')]} settings={null} reload={async () => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  const buttons = await screen.findAllByRole('button', { name: /^Notiz lesen/ })
  expect(buttons.map((b) => b.textContent)).toEqual(['Notiz lesen von Mieter a'])
  fireEvent.click(buttons[0] as HTMLElement)
  const reader = await screen.findByRole('dialog', { name: 'Notiz zum Mietverhältnis' })
  expect(within(reader).getByText('Schlüssel 2 beim Nachbarn.')).toBeTruthy()
  expect(within(reader).queryByRole('textbox')).toBeNull()
  fireEvent.click(within(reader).getByRole('button', { name: '✎ Bearbeiten' }))
  const form = await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
  const field = within(form).getByDisplayValue('Schlüssel 2 beim Nachbarn.')
  expect(screen.queryByRole('dialog', { name: 'Notiz zum Mietverhältnis' })).toBeNull()
  // Durchsicht S1: Das Feld liegt unter „Weitere Angaben …“; der Sprung klappt auf und setzt den Fokus darauf.
  expect((field.closest('details') as HTMLDetailsElement).open).toBe(true)
  await vi.waitFor(() => expect(document.activeElement).toBe(field))
})

test('Durchsicht S1: „Notiz bearbeiten“ in der Akte klappt im Formular auf und setzt den Fokus aufs Notizfeld; ✎ wie bisher nicht', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[tenancy('a', 'Schlüssel 2 beim Nachbarn.')]} settings={null} reload={async () => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: /Mehr/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Akte (Dokumente)' }))
  const akte = await screen.findByRole('dialog', { name: 'Akte: Mieter a' })
  fireEvent.click(within(akte).getByRole('button', { name: '✎ Bearbeiten: Notiz' }))
  const form = await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
  const field = within(form).getByDisplayValue('Schlüssel 2 beim Nachbarn.')
  expect((field.closest('details') as HTMLDetailsElement).open).toBe(true)
  await vi.waitFor(() => expect(document.activeElement).toBe(field))
  // Schließen und mit ✎ öffnen: kein Sprung mehr
  fireEvent.click(within(form).getByRole('button', { name: 'Abbrechen' }))
  await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: /Mietverhältnis bearbeiten/ })).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: /^Mietverhältnis bearbeiten/ }))
  const again = await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
  expect((within(again).getByDisplayValue('Schlüssel 2 beim Nachbarn.').closest('details') as HTMLDetailsElement).open).toBe(false)
})

test('Akte: die Notiz steht lesbar darin, „Notiz bearbeiten“ ist ein eigener Knopf; ohne Notiz kein Abschnitt', async () => {
  const edits: string[] = []
  const { unmount } = render(<UIProvider>
    <TenancyFileDrawer tenancy={tenancy('a', 'Schlüssel 2\nbeim Nachbarn.')} unit={{ id: 'eg', name: 'EG' }} propertyId="objekt-1" propertyName="A"
      depositLine="Keine Kaution vereinbart." onOpenDeposit={() => {}} onClose={() => {}} onEditNote={() => edits.push('a')} />
  </UIProvider>)
  const akte = await screen.findByRole('dialog', { name: 'Akte: Mieter a' })
  const section = within(akte).getByRole('region', { name: 'Notiz' })
  expect(within(section).getByText(/Schlüssel 2/).textContent).toBe('Schlüssel 2\nbeim Nachbarn.')
  fireEvent.click(within(section).getByRole('button', { name: '✎ Bearbeiten: Notiz' }))
  expect(edits).toEqual(['a'])
  unmount()
  render(<UIProvider>
    <TenancyFileDrawer tenancy={tenancy('b')} unit={{ id: 'eg', name: 'EG' }} propertyId="objekt-1" propertyName="A"
      depositLine="Keine Kaution vereinbart." onOpenDeposit={() => {}} onClose={() => {}} onEditNote={() => {}} />
  </UIProvider>)
  const other = await screen.findByRole('dialog', { name: 'Akte: Mieter b' })
  expect(within(other).queryByRole('region', { name: 'Notiz' })).toBeNull()
})
