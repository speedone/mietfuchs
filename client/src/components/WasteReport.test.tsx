// @vitest-environment jsdom
// Müllmeldung (#964), seit #1128 der Bericht `wasteReport` der Seite „Berichte“. Er zeigt die Zahlen des Servers je
// Eingang, der Zähltag zeigt den gewählten Wert und fragt neu, Drucken hängt das Blatt an body.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import WasteReportView from './WasteReport'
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

const close = vi.fn()
const openReport = () => {
  render(<UIProvider><PeriodProvider><PropertyProvider><WasteReportView onClose={close} onNavigate={() => {}} /></PropertyProvider></PeriodProvider></UIProvider>)
  return screen.findByRole('region', { name: 'Müllmeldung' })
}

test('Bericht: Eingang, Personen je Monat, frei und leer; der Zähltag zeigt den gewählten Wert und fragt neu', async () => {
  const drawer = await openReport()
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

// #1128: Ein Bericht speichert nichts; „← Alle Berichte“ fragt nie nach Änderungen. Das Jahr ist eine Wahl der Ansicht,
// leer lädt es nichts und meldet keinen Pflichtfehler.
test('„← Alle Berichte“ schließt ohne Rückfrage; ein leeres Jahr lädt nichts', async () => {
  close.mockClear()
  const drawer = await openReport()
  await within(drawer).findByRole('table')
  const year = within(drawer).getByRole('textbox', { name: /Jahr/ })
  expect(year.hasAttribute('required')).toBe(false)
  const before = asked.length
  fireEvent.change(year, { target: { value: '' } })
  await new Promise((r) => setTimeout(r, 30))
  expect(asked.length).toBe(before)
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(close).toHaveBeenCalled()
  expect(screen.queryByText('Änderungen verwerfen?')).toBeNull()
})
