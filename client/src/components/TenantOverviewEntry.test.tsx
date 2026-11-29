// @vitest-environment jsdom
// „Ergebnis je Mieter“ (#773) unter „Mehr“: die Knöpfe je nach Zahl der Objekte, das Seitenfenster mit den Zahlen des
// Servers, der Druck als Blatt mit Kopf, die Datei über die Route.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import TenantOverviewEntry from './TenantOverviewEntry'
import { overviewOf, overviewPart, settledRow } from '../../../shared/tenantOverview.ts'
import { euro } from '../../../shared/costItem.ts'
import { DEFAULT_LETTER_TEXTS, SAMPLE_LETTER_VALUES } from '../../../shared/letter.ts'
import type { Property, Settings, StatementLetter } from '../types'

const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '' }) as Property
const SETTINGS = { landlordName: 'Max Vermieter' } as Settings
const letter: StatementLetter = { texts: DEFAULT_LETTER_TEXTS, adjustment: { mode: 'custom', newCents: 6500, from: '2026-05' }, values: { ...SAMPLE_LETTER_VALUES, Datum: '', AnzahlBelege: '', VorauszahlungBisher: euro(4000) } }
const st = (balanceCents: number, tenantName: string) => ({ tenancyId: tenantName, tenantName, unitName: 'EG', periodStart: '2025-01-01', periodEnd: '2025-12-31', totalShareCents: 60000, prepaymentCents: 60000 + balanceCents, balanceCents })
const period = { key: '2025-01', from: '2025-01-01', to: '2025-12-31', label: '2025' }
const rowsOf = () => [settledRow(st(-12000, 'Erika Mustermann'), letter), settledRow(st(8000, 'Hans Beispiel'), undefined), { settled: false as const, tenancyId: 'p', tenantName: 'Pauschal Paula', unitName: 'DG', reason: 'Nebenkosten als Pauschale' }]

let properties: Property[]
let asked: string[]
beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  asked = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = String(url).split('?')[0]
    if (path === '/api/properties') return json(properties)
    if (path === '/api/settlement-overview') {
      asked.push(String(url))
      const all = String(url).includes('scope=all')
      const parts = [overviewPart({ id: 'p1', name: 'Haus Eins' }, period, { kind: 'draft' }, rowsOf()), ...(all ? [overviewPart({ id: 'p2', name: 'Haus Zwei' }, null, { kind: 'draft' }, [])] : [])]
      return json(overviewOf(all ? 'all' : 'property', 2025, parts))
    }
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-tenant-overview')
})

const renderEntry = () => render(
  <UIProvider><PeriodProvider><PropertyProvider><TenantOverviewEntry settings={SETTINGS} /></PropertyProvider></PeriodProvider></UIProvider>,
)

test('ein Objekt: nur „ansehen“ für dieses Objekt, das Fenster zeigt Ergebnis in Worten, bisherige und neue Vorauszahlung', async () => {
  renderEntry()
  expect(screen.queryByRole('button', { name: /aller Objekte/ })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  const table = await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  const rows = within(table).getAllByRole('row').map((r) => (r.textContent ?? '').replace(/ /g, ' '))
  expect(rows[1]).toContain('Erika Mustermann')
  expect(rows[1]).toContain('Nachzahlung 120,00 €')
  expect(rows[1]).toContain('Erhöhung um 25,00 €')
  expect(rows[1]).toContain('Mai 2026')
  expect(rows[2]).toContain('Guthaben 80,00 €')
  expect(rows[2]).toContain('kein Anschreiben')
  expect(rows[3]).toContain('ohne Abrechnung: Nebenkosten als Pauschale')
  expect(rows[4]).toContain('Summe (2 Abrechnungen)')
  expect((drawer.textContent ?? '').replace(/ /g, ' ')).toContain('Saldo (Guthaben abzüglich Nachzahlungen)Nachzahlung 40,00 €')
  expect(asked[0]).toMatch(/scope=property&period=2025&property=p1$/)
})

test('mehrere Objekte: auch „alle Objekte“, gruppiert mit Zwischensumme und dem Satz für das Objekt ohne Zeitraum', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis aller Objekte ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  expect(within(drawer).getByRole('heading', { name: 'Haus Zwei' })).toBeTruthy()
  expect(within(drawer).getByText(/Für „Haus Zwei“ beginnt im Jahr 2025 kein Abrechnungszeitraum/)).toBeTruthy()
  expect(within(drawer).getByText(/^Zwischensumme Haus Eins/)).toBeTruthy()
  expect(within(drawer).getByText('Gesamtsumme, alle Objekte (Guthaben abzüglich Nachzahlungen)')).toBeTruthy()
  expect(asked[0]).toMatch(/scope=all&year=2025$/)
})

test('Drucken: das Blatt trägt Kopf mit Vermieter, Objekt, Abrechnungsjahr und Stand, die Oberfläche weicht dem Blatt, window.print wird gerufen', async () => {
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.body.classList.contains('print-tenant-overview')).toBe(true))
  await waitFor(() => expect(window.print).toHaveBeenCalled())
  const sheet = document.body.querySelector('.tenant-overview-print')
  expect(sheet).toBeTruthy()
  const head = (sheet?.querySelector('.overview-head')?.textContent ?? '').replace(/ /g, ' ')
  expect(head).toMatch(/VermieterMax Vermieter/)
  expect(head).toMatch(/ObjektHaus Eins/)
  expect(head).toMatch(/Abrechnungsjahr2025/)
  expect(head).toMatch(/Stand\d{2}\.\d{2}\.\d{4}/)
  // nach dem Druckdialog ist die Oberfläche wieder da
  window.dispatchEvent(new Event('afterprint'))
  expect(document.body.classList.contains('print-tenant-overview')).toBe(false)
})

test('„Als CSV exportieren“ holt die Datei über die Route mit format=csv', async () => {
  const created = vi.fn(() => 'blob:x')
  const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }))
  const fetchBefore = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (String(url).includes('format=csv')
    ? (asked.push(String(url)), new Response('﻿Objekt;Mieter\r\n', { status: 200, headers: { 'content-disposition': 'attachment; filename="ergebnis-je-mieter-Haus-Eins-2025.csv"' } }))
    : fetchBefore(url, init)))
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(created).toHaveBeenCalled())
  expect(clicked).toHaveBeenCalled()
  expect(asked.at(-1)).toMatch(/scope=property&period=2025&format=csv&property=p1$/)
})
