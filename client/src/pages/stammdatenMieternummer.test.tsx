// @vitest-environment jsdom
// Mieternummer am Mietverhältnis (#902): Feld im Formular, Anzeige in der Liste, geleert als null gespeichert (PUT
// übernimmt nur genannte Schlüssel), Hinweis bei derselben Nummer an einem anderen Mietverhältnis (alle Objekte).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Tenancy, TenantNumberEntry, Unit } from '../types'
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

let numbers: TenantNumberEntry[] = []
let sent: { url: string; method: string; body: Record<string, unknown> }[] = []
beforeEach(() => {
  numbers = []
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') {
      sent.push({ url, method: init?.method ?? '', body: JSON.parse(String(init?.body ?? '{}')) })
      return json({ ok: true })
    }
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    if (path === '/api/tenant-numbers') return json(numbers)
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

test('Liste: die Mieternummer steht unter dem Namen, ohne Nummer nichts', async () => {
  page([tenancy('a', { tenantNumber: 'M-2021/04' }), tenancy('b')])
  expect(await screen.findByText('Mieternummer M-2021/04')).toBeTruthy()
  expect(screen.getAllByText(/^Mieternummer /)).toHaveLength(1)
})

test('Formular: vorbelegt, geleert geht null an den Server', async () => {
  page([tenancy('a', { tenantNumber: 'M-17' })])
  const form = await open('Mieter a')
  const field = within(form).getByLabelText<HTMLInputElement>(/^Mieternummer/)
  expect(field.value).toBe('M-17')
  fireEvent.change(field, { target: { value: '  ' } })
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ tenantNumber: null }))
})

// Integrationsdurchsicht 0.27.0, K5 (#1085): Der Hinweis am Feld nennt den Kontoauszug.
test('Formular: der Hinweis zur Mieternummer nennt den Verwendungszweck beim Kontoauszug', async () => {
  page([tenancy('a')])
  const form = await open('Mieter a')
  // Durchsicht S-c: nur die Rückfrage beim Einlesen (Konto für Mieteingänge), nicht jeder Umsatz.
  expect(within(form).getByText(/Fragt das Einlesen eines Kontoauszugs nach einem Eingang von einem unbekannten Konto, ist die Antwort vorbelegt, wenn der Verwendungszweck die Nummer nennt\./)).toBeTruthy()
})

test('Formular: neue Nummer getrimmt; dieselbe an einem anderen Mietverhältnis ist ein Hinweis, kein Hindernis', async () => {
  numbers = [{ tenancyId: 'x', tenantNumber: 'M-17', tenantName: 'Schulz', propertyId: 'p2', propertyName: 'Haus B', unitName: 'OG' }]
  page([tenancy('a')])
  const form = await open('Mieter a')
  const field = within(form).getByLabelText<HTMLInputElement>(/^Mieternummer/)
  fireEvent.change(field, { target: { value: ' m-17 ' } })
  const notice = await within(form).findByText(/Diese Mieternummer steht schon bei Schulz \(Haus B, OG\)/)
  // Durchsicht K3: als Hinweis hervorgehoben (Meldung am Feld der Art „Hinweis“) und über aria-describedby angesagt.
  const box = notice.closest('.field-message') ?? expect.fail('keine Meldung am Feld')
  expect(box.classList.contains('is-notice')).toBe(true)
  expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(box.id)
  fireEvent.click(within(form).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ tenantNumber: 'm-17' }))
})
