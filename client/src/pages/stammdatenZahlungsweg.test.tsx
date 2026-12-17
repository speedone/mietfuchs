// @vitest-environment jsdom
// Zahlungsweg am Mietverhältnis (#945): Auswahlfeld im Formular, das den gespeicherten Wert zeigt (ohne Angabe Überweisung),
// und der Wert, der an den Server geht.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })

const UNITS: Unit[] = [{ id: 'eg', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const tenancy = (id: string, extra: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: 'eg', tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2021-01-01', persons: 1 }], start: '2021-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...extra,
})

let sent: { method: string; body: Record<string, unknown> }[] = []
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') {
      sent.push({ method: init?.method ?? '', body: JSON.parse(String(init?.body ?? '{}')) })
      return json({ ok: true })
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (tenancies: Tenancy[]) => render(
  <PeriodProvider><PropertyProvider><UIProvider>
    <Stammdaten units={UNITS} tenancies={tenancies} settings={null} reload={async () => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>,
)
const open = async (name: string) => {
  const cell = await screen.findByText(name)
  fireEvent.click(within(cell.closest('tr') as HTMLElement).getByLabelText(/^Mietverhältnis bearbeiten/))
  return screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
}

test('Formular: das Auswahlfeld zeigt den gespeicherten Zahlungsweg, ohne Angabe Überweisung', async () => {
  page([tenancy('a', { paymentMethod: 'lastschrift' }), tenancy('b')])
  const a = await open('Mieter a')
  const field = within(a).getByLabelText<HTMLSelectElement>(/^Zahlungsweg/)
  expect(field.value).toBe('lastschrift')
  expect(field.selectedOptions[0]?.textContent).toBe('Lastschrift (SEPA-Mandat)')
  cleanup()
  page([tenancy('b')])
  const b = await open('Mieter b')
  const other = within(b).getByLabelText<HTMLSelectElement>(/^Zahlungsweg/)
  expect(other.value).toBe('ueberweisung')
  expect(other.selectedOptions[0]?.textContent).toBe('Überweisung')
})

test('Formular: Lastschrift gewählt geht an den Server, zurück auf Überweisung ebenso', async () => {
  page([tenancy('a')])
  const form = await open('Mieter a')
  fireEvent.change(within(form).getByLabelText(/^Zahlungsweg/), { target: { value: 'lastschrift' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ paymentMethod: 'lastschrift' }))
  cleanup()
  sent = []
  page([tenancy('a', { paymentMethod: 'lastschrift' })])
  const again = await open('Mieter a')
  fireEvent.change(within(again).getByLabelText(/^Zahlungsweg/), { target: { value: 'ueberweisung' } })
  fireEvent.click(within(again).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ paymentMethod: 'ueberweisung' }))
})

// #945, Durchsicht: Der Feldhinweis nennt den Bezugspunkt des Einzugstags; Lastschrift ohne gültige IBAN am Mietverhältnis ist
// ein leiser Hinweis, kein Hindernis.
test('Formular: Hinweis zum Einzugstag; Lastschrift ohne gültige IBAN wird angesagt', async () => {
  page([tenancy('a', { paymentMethod: 'lastschrift' }), tenancy('b', { paymentMethod: 'lastschrift', iban: 'DE89370400440532013000' })])
  const a = await open('Mieter a')
  expect(a.textContent).toContain('Der Tag des Einzugs rechnet ab dem Datum des Briefs. Verschicken Sie den Brief an diesem Tag, oder tragen Sie das Versanddatum ein.')
  const notice = within(a).getByText(/Beim Mietverhältnis ist keine gültige IBAN hinterlegt/)
  expect(notice.closest('.field-message')?.classList.contains('is-notice')).toBe(true)
  fireEvent.change(within(a).getByLabelText(/^Zahlungsweg/), { target: { value: 'ueberweisung' } })
  expect(within(a).queryByText(/Beim Mietverhältnis ist keine gültige IBAN hinterlegt/)).toBeNull()
  cleanup()
  page([tenancy('b', { paymentMethod: 'lastschrift', iban: 'DE89370400440532013000' })])
  const b = await open('Mieter b')
  expect(within(b).queryByText(/Beim Mietverhältnis ist keine gültige IBAN hinterlegt/)).toBeNull()
})
