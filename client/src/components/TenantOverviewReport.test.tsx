// @vitest-environment jsdom
// „Ergebnis je Mieter“ (#773, #1144): die Zahlen des Servers für ein Objekt oder mehrere, Filter und Gruppen, Blatt und Datei.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { renderReport } from '../testing/reportPage'
import type { ReportFilter } from '../reportFilter'
import TenantResultsReport from './TenantOverviewReport'
import { otherPeriods } from '../periodForm'
import { TenancyFileHost, type FileTarget } from '../tenancyFileContext'
import { announced, overview, part, settledRow } from '../testing/tenantOverview'
import type { OverviewPart } from '../../../shared/tenantOverview.ts'
import type { Property, Settings, Tenancy, Unit } from '../types'

const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const SETTINGS: Settings = { houseName: '', address: '', landlordName: 'Max Vermieter', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const YEAR = new Date().getFullYear() - 1
const plain = (t: string | null | undefined) => (t ?? '').replace(/\u00a0/g, ' ')
const rowsOf = () => [
  announced({ tenantName: 'Erika Mustermann' }),
  settledRow({ tenancyId: 't2', tenantName: 'Hans Beispiel', balanceCents: 8000, adjustment: 'noLetter' }),
  settledRow({ tenancyId: 't1', kind: 'heating', plantName: 'Gas', periodLabel: '2024/2025', balanceCents: 4500, prepaymentScope: 'heating' }),
  { settled: false as const, tenancyId: 'p', tenantName: 'Pauschal Paula', unitName: 'DG', reasonCode: 'Pauschale' as const, reason: 'Nebenkosten als Pauschale' },
]
const tenancy = (id: string, unitId: string, extra: Partial<Tenancy> = {}): Tenancy => ({ id, unitId, tenantName: id, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra })

let properties: Property[]
let parts: OverviewPart[]
let asked: string[]
let saved: { name: string; text: string }[]
beforeEach(() => {
  properties = [property('p1', 'Haus Eins')]
  parts = [part('Haus Eins', rowsOf(), { propertyId: 'p1' })]
  asked = []
  saved = []
  sessionStorage.clear()
  let blob: Blob | null = null
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { blob = b; return 'blob:x' }, revokeObjectURL: () => {} }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const entry = { name: this.download, text: '' }
    saved.push(entry)
    void blob?.arrayBuffer().then((b) => { entry.text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(b) })
  })
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const [path = '', query = ''] = String(url).split('?')
    const id = new URLSearchParams(query).get('property')
    if (path === '/api/properties') return json(properties)
    if (path === '/api/units') return json(id === 'p1' ? [{ id: 'eg', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }, { id: 'gw', propertyId: 'p1', name: 'Laden', areaM2: 90, participates: true, kind: 'gewerbe' }] satisfies Unit[] : [])
    if (path === '/api/tenancies') return json(id === 'p1' ? [tenancy('t1', 'eg', { tenantNumber: 'N-1' }), tenancy('t2', 'gw'), tenancy('p', 'eg')] : [])
    if (path === '/api/settlement-overview') {
      asked.push(String(url))
      const all = query.includes('scope=all')
      return json(overview(all ? 'all' : 'property', all ? parts : parts.slice(0, 1)))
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
const open = async (filter?: Partial<ReportFilter>) => {
  renderReport(TenantResultsReport, { settings: SETTINGS, onClose: close, ...(filter ? { filter } : {}) })
  return screen.findByRole('region', { name: 'Ergebnis je Mieter' })
}
const two = () => {
  properties = [property('p1', 'Haus Eins'), property('p2', '')]
  parts = [...parts, part('', [], { propertyId: 'p2', period: null })]
}

test('dieses Objekt: Ergebnis in Worten, bisherige und neue Vorauszahlung, Summen getrennt und zusammen, wie vor #1144', async () => {
  const report = await open()
  const table = await within(report).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  const rows = within(table).getAllByRole('row').map((r) => plain(r.textContent))
  for (const t of ['Erika Mustermann', 'Nachzahlung 120,00 €', 'Erhöhung um 25,00 €', 'neu 65,00 € ab Mai 2026']) expect(rows[1]).toContain(t)
  for (const t of ['Guthaben 80,00 €', 'kein Anschreiben']) expect(rows[2]).toContain(t)
  for (const t of ['Heizkostenabrechnung Gas', 'Heizperiode 2024/2025', 'Guthaben 45,00 €']) expect(rows[3]).toContain(t)
  expect(rows[4]).toContain('ohne Abrechnung: Nebenkosten als Pauschale')
  expect(rows[5]).toContain('Summe (3 Abrechnungen)')
  expect(rows[5]).toContain('Guthaben 5,00 €')
  const text = plain(report.textContent)
  expect(text).toContain('Betriebskosten: Saldo (Guthaben abzüglich Nachzahlungen)Nachzahlung 40,00 €')
  expect(text).toContain('Heizkosten: Saldo (Guthaben abzüglich Nachzahlungen)Guthaben 45,00 €')
  expect(text).toContain('Zusammen: Saldo (Guthaben abzüglich Nachzahlungen)Guthaben 5,00 €')
  expect(asked).toEqual([`/api/settlement-overview?scope=property&period=${YEAR}&property=p1`])
  // Ein Haus mit wenigen Mietern: Jahr, Drucken und CSV, dazu „Filter“, weil es Guthaben und Nachzahlungen gibt (#947); keine Gruppen
  fireEvent.click(within(report).getByRole('button', { name: /^Filter/ }))
  fireEvent.click(within(report).getByRole('button', { name: /^Nachzahlung/ }))
  expect(within(report).getAllByText(/^Nicht enthalten/)).toHaveLength(1)
  expect(within(report).queryByRole('combobox', { name: 'Gruppieren nach' })).toBeNull()
  expect(within(report).queryByRole('combobox', { name: 'Objekte' })).toBeNull()
  expect(within(report).getByText(/Zählt nach Abrechnungszeitraum/)).toBeTruthy()
})

test('eine Zeile ohne Ergebnis zeigt den Grund statt eines Guthabens und fehlt in der Summe', async () => {
  parts = [part('Haus Eins', [settledRow({ balanceCents: -12000 }), settledRow({ tenancyId: 'x', tenantName: 'Offene Olga', balanceCents: 192000, caveat: 'running' })], { propertyId: 'p1' })]
  const text = plain((await within(await open()).findByRole('table')).textContent)
  expect(text).toContain('Zeitraum läuft noch')
  expect(text).not.toContain('1.920,00')
  expect(text).toContain('Summe (1 Abrechnung)')
})

test('alle Objekte: ein Abruf, Summe je Objekt und gesamt, das Objekt ohne Zeitraum steht mit Namen da und nie mit 0', async () => {
  two()
  const report = await open({ properties: { kind: 'all' } })
  const sums = await within(report).findByRole('table', { name: 'Summe je Objekt' })
  expect(within(sums).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => plain(c.textContent)))).toEqual([
    ['Haus Eins', '3', '1.800,00 €', '1.440,00 €', '125,00 €', '120,00 €', 'Guthaben 5,00 €'],
    ['Ohne Namen', '-', '-', '-', '-', '-', '-'],
    ['Summe über 2 Objekte', '3', '1.800,00 €', '1.440,00 €', '125,00 €', '120,00 €', 'Guthaben 5,00 €'],
  ])
  expect(within(report).getByText(new RegExp(`Im Jahr ${YEAR} beginnt kein Abrechnungszeitraum, deshalb keine Abrechnung: Ohne Namen`))).toBeTruthy()
  expect(asked).toEqual([`/api/settlement-overview?scope=all&year=${YEAR}`])
})

test('ein Fehler an einem Objekt: ein Satz in seinem Teil, die übrigen stehen da', async () => {
  properties = [property('p1', 'Haus Eins'), property('p2', 'Haus Zwei')]
  parts = [...parts, part('Haus Zwei', [], { propertyId: 'p2', problems: ['Abrechnung „Haus Zwei“ (2025): kaputt'] })]
  const report = await open({ properties: { kind: 'all' } })
  expect(await within(report).findByText('Nicht lesbar: Abrechnung „Haus Zwei“ (2025): kaputt')).toBeTruthy()
  expect(within(report).getByText('Nicht vollständig lesbar, in den Summen fehlt etwas: Haus Zwei.')).toBeTruthy()
  expect(within(report).getByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })).toBeTruthy()
})

test('Filter „Nachzahlung“: Tabelle, Summe, Blatt und Datei zeigen dasselbe; was fehlt, steht mit Betrag da', async () => {
  const report = await open({ filters: ['result:backPayment'] })
  const table = await within(report).findByRole('table', { name: 'Ergebnis je Mieter, Haus Eins' })
  expect(within(table).getAllByRole('row')).toHaveLength(3)
  const missing = 'Nicht enthalten: 2 Abrechnungen (Guthaben 125,00 €, Nachzahlungen 0,00 €) und 1 Mietverhältnis ohne Ergebnis.'
  expect(plain(report.textContent)).toContain(missing)
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  await waitFor(() => expect(saved[0]?.text).toContain('Mieternummer'))
  expect(saved[0]?.name).toBe('ergebnis-je-mieter-Haus-Eins-2025-gefiltert.csv')
  expect(saved[0]?.text.trimEnd().split('\r\n')).toHaveLength(2)
  fireEvent.click(within(report).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(window.print).toHaveBeenCalled())
  const sheet = document.body.querySelector('.list-print') ?? expect.fail('Blatt fehlt')
  const head = plain(sheet.querySelector('.overview-head')?.textContent)
  expect(head).toMatch(new RegExp(`ObjektHaus EinsAbrechnungsjahr${YEAR}VermieterMax VermieterFilterNachzahlungGedruckt am`))
  expect(plain(sheet.textContent)).toContain(missing)
  expect(plain(sheet.textContent)).not.toContain('Hans Beispiel')
  window.dispatchEvent(new Event('afterprint'))
  expect(document.body.classList.contains('print-list')).toBe(false)
})

test('Nutzungsart nach der Einheit von heute; nach Stand gruppiert nennt die Zeile ihren Stand', async () => {
  const report = await open({ filters: ['usage:gewerbe'], groups: { tenantResults: 'status' } })
  const table = await within(report).findByRole('table', { name: 'Ergebnis je Mieter, Entwurf' })
  const [, row] = within(table).getAllByRole('row')
  expect(row?.textContent).toContain('Hans Beispiel')
  expect(row?.textContent).toContain('Entwurf')
  expect(within(table).getAllByRole('row')).toHaveLength(3)
})

test('ein anderes Jahr: alle Zeiträume, die darin beginnen; der Zeitraum der Seitenleiste gilt nur ohne Wahl', async () => {
  const report = await open()
  await within(report).findByRole('table')
  fireEvent.change(within(report).getByRole('combobox', { name: 'Abrechnungsjahr' }), { target: { value: String(YEAR - 1) } })
  await waitFor(() => expect(asked.at(-1)).toBe(`/api/settlement-overview?scope=all&year=${YEAR - 1}`))
})

test('nach einer Umstellung beginnen zwei Zeiträume im Jahr; der nicht gezeigte wird genannt', () => {
  expect(otherPeriods(property('p1', 'x'), 2025, '2025-01')).toEqual([])
  expect(otherPeriods(property('p1', 'x'), 2025, '2024-01')).toEqual(['01.01.2025 bis 31.12.2025'])
})

test('#947, S1: Zeile mit zurückgehaltenem Vorschlag nennt den Grund', async () => {
  parts = [part('Haus Eins', [settledRow({ withheld: 'raiseBelow' })], { propertyId: 'p1' })]
  const table = await within(await open()).findByRole('table')
  expect(within(table).getAllByRole('row')[1]?.textContent).toContain('Brief kündigt keine Anpassung an: unter der Schwelle der Vorlage')
})

test('„← Alle Berichte“ schließt den Bericht', async () => {
  close.mockClear()
  await open()
  fireEvent.click(screen.getByRole('button', { name: '← Alle Berichte' }))
  expect(close).toHaveBeenCalled()
})

test('S1: nur Guthaben in einem kleinen Haus: kein „Filter“', async () => {
  parts = [part('Haus Eins', [settledRow({ balanceCents: 100 })], { propertyId: 'p1' })]
  const report = await open()
  await within(report).findByRole('table')
  expect(within(report).queryByRole('button', { name: /^Filter/ })).toBeNull()
})

test('S2: die Meldung zur Datei nennt Objekte ohne Abrechnung', async () => {
  two()
  const report = await open({ properties: { kind: 'all' } })
  await within(report).findByRole('table', { name: 'Summe je Objekt' })
  fireEvent.click(within(report).getByRole('button', { name: 'Als CSV exportieren' }))
  expect(await screen.findByText(/Ohne Abrechnung und deshalb nicht in der Datei: Ohne Namen\./)).toBeTruthy()
})

// Wie in den übrigen Berichten mit Akte (#1168): auch in der Zeile ohne Abrechnung, mit dem Objekt der Zeile
test('der Name des Mieters öffnet seine Akte', async () => {
  const opened: (FileTarget | null)[] = []
  const WithFiles = (props: Parameters<typeof TenantResultsReport>[0]) => <TenancyFileHost target={null} onTarget={(t) => opened.push(t)} onJump={() => {}}><TenantResultsReport {...props} /></TenancyFileHost>
  renderReport(WithFiles, { settings: SETTINGS, onClose: close })
  fireEvent.click(await screen.findByRole('button', { name: 'Hans Beispiel, Akte öffnen' }))
  fireEvent.click(screen.getByRole('button', { name: 'Pauschal Paula, Akte öffnen' }))
  expect(opened).toEqual([{ tenancyId: 't2', propertyId: 'p1', name: 'Hans Beispiel' }, { tenancyId: 'p', propertyId: 'p1', name: 'Pauschal Paula' }])
})
