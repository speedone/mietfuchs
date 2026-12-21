// @vitest-environment jsdom
// „Ergebnis je Mieter“ (#773) unter „Mehr“: die Knöpfe je nach Zahl der Objekte, das Seitenfenster mit den Zahlen des
// Servers, der Druck als Blatt mit Kopf, die Datei über die Route.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import TenantOverviewEntry, { TenantOverviewJump, TenantOverviewLauncher } from './TenantOverviewEntry'
import type { JumpTarget } from '../focus'
import { announced, DRAFT, overview, part, settledRow } from '../testing/tenantOverview'
import type { Property, Settings } from '../types'

const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const SETTINGS: Settings = { houseName: '', address: '', landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const rowsOf = () => [
  announced({ tenantName: 'Erika Mustermann' }),
  settledRow({ tenancyId: 't2', tenantName: 'Hans Beispiel', balanceCents: 8000, adjustment: 'noLetter' }),
  settledRow({ tenancyId: 't1', kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', balanceCents: 4500, prepaymentScope: 'heating' }),
  { settled: false as const, tenancyId: 'p', tenantName: 'Pauschal Paula', unitName: 'DG', reasonCode: 'Pauschale' as const, reason: 'Nebenkosten als Pauschale' },
]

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
      const parts = [part('Haus Eins', rowsOf(), { state: DRAFT }), ...(all ? [part('Haus Zwei', [], { period: null })] : [])]
      return json(overview(all ? 'all' : 'property', parts))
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
  <UIProvider><PeriodProvider><PropertyProvider>
    <TenantOverviewLauncher settings={SETTINGS} scope="property" label="Ergebnis je Mieter ansehen" />
    <TenantOverviewEntry settings={SETTINGS} />
  </PropertyProvider></PeriodProvider></UIProvider>,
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
  expect(rows[3]).toContain('Heizkostenabrechnung Gas')
  expect(rows[3]).toContain('Heizperiode 2024/2025')
  expect(rows[3]).toContain('Guthaben 45,00 €')
  expect(rows[4]).toContain('ohne Abrechnung: Nebenkosten als Pauschale')
  expect(rows[5]).toContain('Summe (3 Abrechnungen)')
  expect(rows[5]).toContain('Guthaben 5,00 €')
  const text = (drawer.textContent ?? '').replace(/ /g, ' ')
  // Betriebskosten und Heizkosten getrennt und zusammen
  expect(text).toContain('Betriebskosten: Saldo (Guthaben abzüglich Nachzahlungen)Nachzahlung 40,00 €')
  expect(text).toContain('Heizkosten: Saldo (Guthaben abzüglich Nachzahlungen)Guthaben 45,00 €')
  expect(text).toContain('Zusammen: Saldo (Guthaben abzüglich Nachzahlungen)Guthaben 5,00 €')
  expect(asked[0]).toMatch(/scope=property&period=2025&property=p1$/)
})

test('eine Zeile ohne Ergebnis zeigt den Grund statt eines Guthabens und fehlt in der Summe', async () => {
  const rows = [settledRow({ tenantName: 'Erika Mustermann', balanceCents: -12000 }), settledRow({ tenancyId: 'x', tenantName: 'Offene Olga', balanceCents: 192000, caveat: 'running' })]
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (String(url).includes('/api/settlement-overview')
    ? new Response(JSON.stringify(overview('property', [part('Haus Eins', rows)])), { status: 200, headers: { 'content-type': 'application/json' } })
    : before(url, init)))
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  const table = await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  const text = (table.textContent ?? '').replace(/\u00a0/g, ' ')
  expect(text).toContain('Zeitraum läuft noch')
  expect(text).not.toContain('1.920,00')
  expect(text).toContain('Summe (1 Abrechnung)')
  expect(text).toContain('Nachzahlung 120,00 €')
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
  expect(within(drawer).getByText('Zusammen, alle Objekte: Saldo (Guthaben abzüglich Nachzahlungen)')).toBeTruthy()
  // Die Zwischensumme des Objekts mit ihren Beträgen
  const zwischen = (within(drawer).getByText(/^Zwischensumme Haus Eins/).closest('tr')?.textContent ?? '').replace(/ /g, ' ')
  expect(zwischen).toContain('Zwischensumme Haus Eins (3 Abrechnungen)')
  expect(zwischen).toContain('1.800,00 €')
  expect(zwischen).toContain('Guthaben 5,00 €')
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
  expect(head).toMatch(/Erstellt am\d{2}\.\d{2}\.\d{4}/)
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

test('Knöpfe: der Knopf an der Karte „Abrechnungen je Mieter“ öffnet dasselbe Fenster', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  render(
    <UIProvider><PeriodProvider><PropertyProvider>
      <TenantOverviewLauncher settings={SETTINGS} scope="all" label="Ergebnis aller Objekte ansehen" />
    </PropertyProvider></PeriodProvider></UIProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis aller Objekte ansehen' }))
  expect(await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })).toBeTruthy()
})

test('mit einem Objekt gibt es keinen Knopf „alle Objekte“', async () => {
  render(
    <UIProvider><PeriodProvider><PropertyProvider>
      <TenantOverviewLauncher settings={SETTINGS} scope="all" label="Ergebnis aller Objekte ansehen" />
      <TenantOverviewLauncher settings={SETTINGS} scope="property" label="Ergebnis je Mieter ansehen" />
    </PropertyProvider></PeriodProvider></UIProvider>,
  )
  await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' })
  expect(screen.queryByRole('button', { name: 'Ergebnis aller Objekte ansehen' })).toBeNull()
})

test('Fehler an einem Objekt: ein Satz in seinem Teil, die übrigen Objekte stehen da', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (String(url).includes('/api/settlement-overview')
    ? new Response(JSON.stringify(overview('all', [part('Haus Eins', rowsOf()), part('Haus Zwei', [], { problems: ['Abrechnung „Haus Zwei“ (2025): kaputt'] })])), { status: 200, headers: { 'content-type': 'application/json' } })
    : before(url, init)))
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis aller Objekte ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  expect(await within(drawer).findByText(/Abrechnung „Haus Zwei“ \(2025\): kaputt/)).toBeTruthy()
  expect(within(drawer).getByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })).toBeTruthy()
})

// #947 Punkt 3: Guthaben und Nachzahlung getrennt. Die Auswahl zeigt, was gefragt ist, und fragt den Server danach; Druck
// und Datei folgen ihr.
test('#947: „Zeigen“ filtert auf Guthaben oder Nachzahlungen; angezeigter Wert, Route, Titel und Datei folgen der Wahl', async () => {
  const created = vi.fn(() => 'blob:x')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() }))
  const fetchBefore = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const u = String(url)
    if (u.includes('format=csv')) return (asked.push(u), new Response('﻿Objekt;Mieter\r\n', { status: 200 }))
    if (u.includes('result=credit')) {
      asked.push(u)
      const o = overview('property', [part('Haus Eins', [], { state: DRAFT })])
      return new Response(JSON.stringify({ ...o, result: 'credit' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return fetchBefore(url, init)
  })
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  const select = within(drawer).getByRole<HTMLSelectElement>('combobox', { name: 'Zeigen' })
  expect(select.value).toBe('all')
  expect(select.selectedOptions[0]?.textContent).toBe('Alle Mieter')
  fireEvent.change(select, { target: { value: 'credit' } })
  await within(drawer).findByText(/hat im Zeitraum 2025 kein Mieter ein Guthaben/)
  expect(select.value).toBe('credit')
  expect(select.selectedOptions[0]?.textContent).toBe('Nur Guthaben')
  expect(asked.at(-1)).toMatch(/scope=property&period=2025&result=credit&property=p1$/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(created).toHaveBeenCalled())
  expect(asked.at(-1)).toMatch(/scope=property&period=2025&format=csv&result=credit&property=p1$/)
})

// #947, Durchsicht S1: Die Zeile nennt den Grund, wenn die Vorgabe der Vorlage den Vorschlag zurückhält.
test('#947, S1: Zeile mit zurückgehaltenem Vorschlag nennt den Grund', async () => {
  const fetchBefore = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (String(url).startsWith('/api/settlement-overview')
    ? new Response(JSON.stringify(overview('property', [part('Haus Eins', [settledRow({ tenantName: 'Erika Mustermann', withheld: 'raiseBelow' })], { state: DRAFT })])), { status: 200, headers: { 'content-type': 'application/json' } })
    : fetchBefore(url, init)))
  renderEntry()
  fireEvent.click(await screen.findByRole('button', { name: 'Ergebnis je Mieter ansehen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  const table = await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  expect(within(table).getAllByRole('row')[1]?.textContent).toContain('Brief kündigt keine Anpassung an: unter der Schwelle der Vorlage')
})

// #1099: Die Seite „Auswertungen“ springt in die Abrechnung und öffnet das Fenster, auch wenn die Seite den Knopf gerade
// nicht zeigt (keine Abrechnung im Zeitraum, „Mehr“ zugeklappt). Für alle Objekte mit dem Umfang „all“.
test('Sprung: das Fenster öffnet sich ohne Knopf, für dieses Objekt bzw. alle Objekte, und meldet den Sprung als erledigt', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  const jump = (focus: JumpTarget) => {
    const done = vi.fn()
    render(<UIProvider><PeriodProvider><PropertyProvider><TenantOverviewJump settings={SETTINGS} focus={focus} onFocusDone={done} /></PropertyProvider></PeriodProvider></UIProvider>)
    return done
  }
  const one = jump({ kind: 'drawer', drawer: 'tenantOverview' })
  const drawer = await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await within(drawer).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  expect(one).toHaveBeenCalled()
  expect(asked.every((u) => !u.includes('scope=all'))).toBe(true)
  fireEvent.click(within(drawer).getAllByRole('button', { name: 'Schließen' })[0] ?? drawer)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  cleanup()

  jump({ kind: 'drawer', drawer: 'tenantOverviewAll' })
  await screen.findByRole('dialog', { name: 'Ergebnis je Mieter' })
  await waitFor(() => expect(asked.some((u) => u.includes('scope=all'))).toBe(true))
  cleanup()

  // Ein anderes Ziel lässt die Seite unberührt
  const other = jump({ kind: 'drawer', drawer: 'occupancy' })
  await new Promise((r) => setTimeout(r, 50))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(other).not.toHaveBeenCalled()
})
