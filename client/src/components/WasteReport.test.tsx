// @vitest-environment jsdom
// Müllmeldung (#964), seit #1128 der Bericht `wasteReport` der Seite „Berichte“. Er zeigt die Zahlen des Servers je
// Eingang, der Zähltag zeigt den gewählten Wert und fragt neu, Drucken hängt das Blatt an body.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderReport } from '../testing/reportPage'
import WasteReportView from './WasteReport'
import type { Property } from '../types'
import type { WasteReport } from '../../../shared/wasteReport.ts'

const PROPERTY: Property = { id: 'p1', name: 'Lindenweg', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }
const report = (countDay: number, includeSelf: boolean, year: number): WasteReport => ({
  propertyId: 'p1', propertyName: 'Lindenweg', year, countDay, includeSelf,
  days: Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}-01`),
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
let properties: Property[]
let change: (r: WasteReport) => WasteReport
let saved: { name: string; text: string }[]
beforeEach(() => {
  asked = []
  properties = [PROPERTY]
  change = (r) => r
  saved = []
  sessionStorage.clear()
  let blob: Blob | null = null
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const entry = { name: this.download, text: '' }
    saved.push(entry)
    void blob?.arrayBuffer().then((b) => { entry.text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) })
  })
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: () => {} }))
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const u = new URL(String(url), 'http://x')
    if (u.pathname === '/api/properties') return json(properties)
    if (u.pathname === '/api/waste-report') {
      asked.push(String(url))
      return json(change(report(Number(u.searchParams.get('day') ?? 1), u.searchParams.get('self') !== '0', Number(u.searchParams.get('year')))))
    }
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.classList.remove('print-list')
})

const close = vi.fn()
const openReport = () => {
  renderReport(WasteReportView, { onClose: close })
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
  await waitFor(() => expect(document.body.classList.contains('print-list')).toBe(true))
  const sheet = document.querySelector('.list-print')
  expect(sheet?.textContent).toContain('Gezählt am')
  expect(sheet?.textContent).toContain('15. jedes Monats')
})

test('Vorgabe ist das Vorjahr; das Jahr steht in der Leiste, Zähltag und Selbstnutzung beim Bericht', async () => {
  const report = await openReport()
  await within(report).findByRole('table')
  const year = new Date().getFullYear() - 1
  expect(within(report).getByRole<HTMLSelectElement>('combobox', { name: 'Kalenderjahr' }).value).toBe(String(year))
  expect(asked).toEqual([`/api/waste-report?year=${year}&property=p1`])
  const bar = within(report).getByRole('group', { name: 'Auswahl für den Bericht' })
  expect(within(bar).queryByRole('combobox', { name: /Gezählt am/ })).toBeNull()
  expect(within(bar).queryByRole('button', { name: /^Filter/ })).toBeNull()
})

test('alle Objekte: je Objekt eine Tabelle und keine Summe über alle; die Datei nennt das Objekt in der letzten Spalte', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafenstraße' }]
  const report = await openReport()
  fireEvent.change(await within(report).findByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  await within(report).findByRole('table', { name: /, Hafenstraße$/ })
  expect(within(report).getAllByRole('table')).toHaveLength(2)
  expect(within(report).getByText(/^Jedes Objekt ist eine eigene Meldung/)).toBeTruthy()
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text).toContain(';Objekt\r\n'))
  expect(saved[0]?.name).toBe(`muellmeldung-Alle-Objekte-${new Date().getFullYear() - 1}.csv`)
  expect(saved[0]?.text).toMatch(/Alle Eingänge;Summe gesamt;.*;Hafenstraße\r\n$/)
})

test('„← Alle Berichte“ schließt ohne Rückfrage', async () => {
  close.mockClear()
  await within(await openReport()).findByRole('table')
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(close).toHaveBeenCalled()
  expect(screen.queryByText('Änderungen verwerfen?')).toBeNull()
})

test('weggelassene Garage: graue Zeile unter der Tabelle, keine Warnung; auch, wenn das Objekt sonst leer ist', async () => {
  change = (r) => ({ ...r, omitted: ['Garage 1'] })
  const first = await openReport()
  await within(first).findByRole('table')
  expect(within(first).getByText(/^Nicht aufgeführt, .*: Garage 1\./).className).toContain('muted')
  expect(within(first).queryByText('Vor dem Melden prüfen')).toBeNull()
  cleanup()
  change = (r) => ({ ...r, groups: [], omitted: ['Garage 1'] })
  const second = await openReport()
  await within(second).findByText('In diesem Objekt gibt es keine Wohnung.')
  expect(within(second).getByText(/^Nicht aufgeführt, .*: Garage 1\./).className).toContain('muted')
})

test('CSV: die Meldung nennt weggelassene Einheiten, die Datei nicht', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'p2', name: 'Hafenstraße' }]
  change = (r) => ({ ...r, omitted: ['Garage 1'] })
  const report = await openReport()
  await within(report).findByRole('table')
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(await screen.findByText(/Nicht aufgeführt, weil ohne Fläche und ohne Bewohner: Garage 1\.$/)).toBeTruthy()
  await waitFor(() => expect(saved[0]?.text).toContain('Summe gesamt'))
  expect(saved[0]?.text).not.toContain('Garage')
  fireEvent.change(within(report).getByRole('combobox', { name: 'Objekte' }), { target: { value: 'all' } })
  await within(report).findByRole('table', { name: /, Hafenstraße$/ })
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(await screen.findByText(/ohne Bewohner: Lindenweg · Garage 1(, | und )Hafenstraße · Garage 1\.$/)).toBeTruthy()
})

test('Kurzfassung (#1251): nur Monate mit Änderung, auf Schirm und Blatt; die Datei bleibt vollständig und die Meldung sagt es', async () => {
  const report = await openReport()
  const table = await within(report).findByRole('table')
  const heads = () => within(within(report).getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent).filter((t) => !t?.startsWith('Eingang'))
  expect(within(table).getAllByRole('columnheader').length).toBeGreaterThan(12)
  const box = within(report).getByRole<HTMLInputElement>('checkbox', { name: /^Nur Monate mit Änderung zeigen/ })
  expect(box.checked).toBe(false)
  const before = asked.length
  fireEvent.click(box)
  expect(heads()).toEqual(['Einheit', 'Jan unverändert bis Mär', 'Apr unverändert bis Nov', 'Dez', 'Personen\u00admonate'])
  expect(within(report).getByText(/^Kurzfassung: /)).toBeTruthy()
  // Dieselbe Antwort des Servers, nur anders gezeigt
  expect(asked).toHaveLength(before)
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(await screen.findByText(/Die Datei enthält alle Monate\./)).toBeTruthy()
  await waitFor(() => expect(saved[0]?.text).toMatch(/;01\.\d{4};02\.\d{4};.*;12\.\d{4};/))
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.list-print')?.textContent).toContain('Apr, unverändert bis Nov'))
  expect(document.querySelector('.list-print')?.textContent).toContain('nur Monate mit Änderung')
  // Gilt weiter nach „← Alle Berichte“; ausgeschaltet ist es wieder die Vorgabe und keine eigene Angabe
  cleanup()
  const again = await openReport()
  await within(again).findByRole('table')
  const kept = within(again).getByRole<HTMLInputElement>('checkbox', { name: /^Nur Monate mit Änderung zeigen/ })
  expect(kept.checked).toBe(true)
  fireEvent.click(kept)
  expect(sessionStorage.getItem('mietfuchs.berichte.kurzfassung')).toBeNull()
})

test('Kurzfassung mit zwei Eingängen: die Tabelle ihrer Summen trägt sichtbar die Überschrift „Alle Eingänge“', async () => {
  change = (r) => ({ ...r, groups: r.groups.flatMap((g) => [g, { ...g, address: 'Lindenweg 12b, 12345 Musterstadt' }]) })
  const report = await openReport()
  await within(report).findByRole('table')
  fireEvent.click(within(report).getByRole('checkbox', { name: /^Nur Monate mit Änderung zeigen/ }))
  const tables = within(report).getAllByRole('table')
  expect(tables.map((t) => t.querySelector('.waste-group-head')?.textContent)).toEqual(['Eingang Lindenweg 12a, 12345 Musterstadt', 'Eingang Lindenweg 12b, 12345 Musterstadt', 'Alle Eingänge'])
})

test('Nur Summen (#1392): keine Einheit in Tabelle, Blatt und Datei; Hinweise mit ihrem Namen bleiben am Bildschirm', async () => {
  change = (r) => ({
    ...r, omitted: ['Garage 1'],
    groups: r.groups.flatMap((g) => [{ ...g, rows: g.rows.map((row) => ({ ...row, unitName: 'Einheit Nord', missingStart: true as const })) }, { ...g, rows: [], address: 'Lindenweg 12b, 12345 Musterstadt' }]),
  })
  const report = await openReport()
  await within(report).findByRole('table')
  const box = within(report).getByRole<HTMLInputElement>('checkbox', { name: /^Nur Summen zeigen/ })
  expect(box.checked).toBe(false)
  const before = asked.length
  fireEvent.click(box)
  const table = within(report).getByRole('table')
  expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Lindenweg 12a, 12345 Musterstadt', 'Lindenweg 12b, 12345 Musterstadt', 'Summe gesamt'])
  expect(table.getAttribute('aria-label')).not.toContain('Einheit')
  expect(within(report).getByText(/^Einheit Nord: Ein Mietverhältnis hat kein Einzugsdatum/)).toBeTruthy()
  expect(within(report).getByText(/^Nicht aufgeführt, .*Garage 1/)).toBeTruthy()
  expect(asked).toHaveLength(before)
  // Der Hinweis steht unter den Knöpfen und führt zu den Sätzen mit Namen (Durchsicht)
  fireEvent.click(within(report).getByRole('button', { name: 'Hinweise ansehen' }))
  expect(document.activeElement?.textContent).toContain('Einheit Nord: Ein Mietverhältnis')
  // Mit der Kurzfassung zusammen
  fireEvent.click(within(report).getByRole('checkbox', { name: /^Nur Monate mit Änderung zeigen/ }))
  expect(within(within(report).getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Eingang', 'Jan unverändert bis Mär', 'Apr unverändert bis Nov', 'Dez', 'Personen\u00admonate'])
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(await screen.findByText(/Die Datei enthält nur die Summen, für alle Monate\./)).toBeTruthy()
  await waitFor(() => expect(saved[0]?.text).toContain('Summe gesamt'))
  expect(`${saved[0]?.name} ${saved[0]?.text}`).not.toMatch(/Einheit Nord|Garage/)
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(document.querySelector('.list-print')?.textContent).toContain('ohne einzelne Wohnungen'))
  expect(document.querySelector('.list-print')?.textContent).toContain('Lindenweg 12a, 12345 Musterstadt: Bei mindestens einem Mietverhältnis fehlt das Einzugsdatum')
  expect(`${document.title} ${document.querySelector('.list-print')?.outerHTML}`).not.toMatch(/Einheit Nord|Garage/)
  // Gilt weiter wie die Kurzfassung; ausgeschaltet ist es wieder die Vorgabe
  cleanup()
  const again = await openReport()
  await within(again).findByRole('table')
  const kept = within(again).getByRole<HTMLInputElement>('checkbox', { name: /^Nur Summen zeigen/ })
  expect(kept.checked).toBe(true)
  fireEvent.click(kept)
  expect(sessionStorage.getItem('mietfuchs.berichte.nursummen')).toBeNull()
})

test('Nur Summen mit einem Eingang: „Summe gesamt“ unter seiner Anschrift, einmal; ohne Hinweise kein Satz bei den Knöpfen', async () => {
  const report = await openReport()
  await within(report).findByRole('table')
  expect(within(report).queryByRole('button', { name: 'Hinweise ansehen' })).toBeNull()
  fireEvent.click(within(report).getByRole('checkbox', { name: /^Nur Summen zeigen/ }))
  const table = within(report).getByRole('table')
  expect([...table.querySelectorAll('tbody th, tfoot th')].map((h) => h.textContent)).toEqual(['Eingang Lindenweg 12a, 12345 Musterstadt', 'Summe gesamt'])
  expect(within(report).getByText(/^Eingang Lindenweg 12a, 12345 Musterstadt · Keine Bewohner: Apr/)).toBeTruthy()
})
