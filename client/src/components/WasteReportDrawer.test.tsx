// @vitest-environment jsdom
// Müllmeldung (#964): das Seitenfenster unter der Tabelle der Wohnungen. Es zeigt die Zahlen des Servers je Eingang, der
// Zähltag zeigt den gewählten Wert und fragt neu, Drucken hängt das Blatt an body.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import { WasteReportLauncher } from './WasteReportDrawer'
import type { Property } from '../types'
import type { WasteReport } from '../../../shared/wasteReport.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const report = (countDay: number, includeSelf: boolean, year: number): WasteReport => ({
  propertyId: 'p1', propertyName: 'Lindenweg', year, countDay, includeSelf,
  days: [],
  groups: [{
    address: 'Lindenweg 12a, 12345 Musterstadt',
    rows: [
      { unitId: 'eg', unitName: 'EG', cells: Array.from({ length: 12 }, (_, i) => (i < 3 ? { persons: 2, status: 'occupied' as const } : { persons: 0, status: 'vacant' as const })), personMonths: 6 },
    ],
    sums: [2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], empty: [false, false, false, true, true, true, true, true, true, true, true, true], personMonths: 6,
  }],
  sums: [2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0], personMonths: 6,
})

let asked: string[]
beforeEach(() => {
  asked = []
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json([PROPERTY])
    if (u.pathname === '/api/waste-report') {
      asked.push(String(url))
      return json(report(Number(u.searchParams.get('day') ?? 1), u.searchParams.get('self') !== '0', Number(u.searchParams.get('year'))))
    }
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  document.body.classList.remove('print-waste-report')
})

test('Fenster: Eingang, Personen je Monat, frei und leer; der Zähltag zeigt den gewählten Wert und fragt neu', async () => {
  render(<UIProvider><PeriodProvider><PropertyProvider><WasteReportLauncher /></PropertyProvider></PeriodProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Müllmeldung …' }))
  const drawer = await screen.findByRole('dialog', { name: 'Müllmeldung' })
  const table = await within(drawer).findByRole('table')
  expect(table.textContent).toContain('Eingang Lindenweg 12a, 12345 Musterstadt')
  expect(table.textContent).toContain('0 frei')
  // Die Summe zeigt nur die Zahl (Druckbreite, #964); die leeren Monate nennt die Zeile darunter.
  expect(table.textContent).not.toContain('(niemand)')
  expect(within(drawer).getByText(/Keine Bewohner: Apr/)).toBeTruthy()
  expect(asked[0]).toContain('property=p1')
  const select = within(drawer).getByRole('combobox', { name: /Gezählt am/ }) as HTMLSelectElement
  expect(select.value).toBe('1')
  expect(select.selectedOptions[0]?.textContent).toBe('1. (Monatserster, Vorgabe)')
  fireEvent.change(select, { target: { value: '15' } })
  expect(select.value).toBe('15')
  expect(select.selectedOptions[0]?.textContent).toBe('15.')
  await waitFor(() => expect(asked.at(-1)).toContain('day=15'))
  fireEvent.click(within(drawer).getByRole('checkbox', { name: /Selbst genutzte Wohnungen mitzählen/ }))
  await waitFor(() => expect(asked.at(-1)).toContain('self=0'))
  await waitFor(() => expect((within(drawer).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.body.classList.contains('print-waste-report')).toBe(true))
  const sheet = document.querySelector('.waste-report-print')
  expect(sheet?.textContent).toContain('Gezählt am')
  expect(sheet?.textContent).toContain('15. jedes Monats')
})

test('Durchsicht S3: Zähltag und Jahr sind keine Eingabe; Schließen fragt nicht nach Änderungen', async () => {
  render(<UIProvider><PeriodProvider><PropertyProvider><WasteReportLauncher /></PropertyProvider></PeriodProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Müllmeldung …' }))
  const drawer = await screen.findByRole('dialog', { name: 'Müllmeldung' })
  await within(drawer).findByRole('table')
  fireEvent.change(within(drawer).getByRole('combobox', { name: /Gezählt am/ }), { target: { value: '15' } })
  fireEvent.click(within(drawer).getByRole('checkbox', { name: /Selbst genutzte Wohnungen mitzählen/ }))
  await waitFor(() => expect(asked.at(-1)).toContain('self=0'))
  const close = within(drawer).getAllByRole('button', { name: 'Schließen' }).at(-1) ?? expect.unreachable('kein Knopf')
  fireEvent.click(close)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Müllmeldung' })).toBeNull())
  expect(screen.queryByText('Änderungen verwerfen?')).toBeNull()
})
