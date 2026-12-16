// @vitest-environment jsdom
// Umsatzsteuer am Objekt (#316, Plan S1-4.2): Ohne Angaben in Einstellungen und Objekt steht im Seitenfenster nichts
// Neues und der Rumpf trägt keinen Schlüssel dazu. Mit eigenen Angaben zeigt jede Auswahl das Gespeicherte; berührt ein
// Wechsel Mietverhältnisse mit Umsatzsteuer, fragt die Karte nach und schickt danach `confirmVatStatus`.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property, Settings } from '../types'
import { PropertyProvider } from '../property'
import { PROPERTY_VAT_LABEL } from '../vatSettingsForm'
import { UIProvider } from './feedback'
import PropertyCard from './PropertyCard'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 8000 }
const PLAIN: Property = { id: 'objekt-1', name: 'Lindenstraße 7', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const OWN: Property = { ...PLAIN, ownVatEntity: true, vatStatus: [{ from: '2026-01-01', status: 'smallBusiness' }], taxNumber: '21/815/08150' }
const LANDLORD: Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'> = { landlordName: 'Erika Muster', iban: '', landlordAddress: '', landlordContact: '' }
let stored: Property
let settings: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]
let touches = false

beforeEach(() => {
  sent = []
  touches = false
  stored = PLAIN
  settings = { ...LANDLORD }
  localStorage.setItem('mietfuchs.property', 'objekt-1')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ method, body })
      if (touches && body.confirmVatStatus !== true) return json({ error: 'Der geänderte Status zur Umsatzsteuer gilt auch für Monate, in denen das Mietverhältnis „Bäckerei“ mit Umsatzsteuer vermietet ist.', vatStatusTouches: [{ tenancyId: 't', tenantName: 'Bäckerei' }] }, 409)
      return json({ ok: true })
    }
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([stored])
    if (path === '/api/settings') return json(settings)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function openDrawer() {
  render(<PropertyProvider><UIProvider><PropertyCard /></UIProvider></PropertyProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten/ }, SLOW))
  return screen.findByRole('dialog', undefined, SLOW)
}

test('ohne Angaben zur Umsatzsteuer: kein Abschnitt und kein Schlüssel im Rumpf', async () => {
  const drawer = await openDrawer()
  await vi.waitFor(() => expect(within(drawer).getByLabelText(/Bezeichnung/)).toBeTruthy())
  expect(within(drawer).queryByLabelText(PROPERTY_VAT_LABEL)).toBeNull()
  fireEvent.click(within(drawer).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent.length).toBe(1), SLOW)
  expect(Object.keys(sent[0]?.body ?? {}).filter((k) => ['ownVatEntity', 'vatStatus', 'taxNumber', 'vatId', 'confirmVatStatus'].includes(k))).toEqual([])
})

test('mit Status in den Einstellungen steht der Abschnitt da, voreingestellt wie in den Einstellungen', async () => {
  settings = { ...LANDLORD, vatStatus: [{ from: '2026-01-01', status: 'regular' }] }
  const drawer = await openDrawer()
  const select = await within(drawer).findByLabelText(PROPERTY_VAT_LABEL, undefined, SLOW) as HTMLSelectElement
  expect(select.value).toBe('settings')
  expect(within(drawer).queryByLabelText('Steuernummer')).toBeNull()
})

test('eigene Angaben: jede Auswahl zeigt das Gespeicherte; Wechsel fragt nach und schickt die Bestätigung', async () => {
  stored = OWN
  touches = true
  const drawer = await openDrawer()
  const own = await within(drawer).findByLabelText(PROPERTY_VAT_LABEL, undefined, SLOW) as HTMLSelectElement
  expect(own.value).toBe('own')
  expect((within(drawer).getByLabelText('Steuernummer') as HTMLInputElement).value).toBe('21/815/08150')
  for (const s of within(drawer).getAllByRole('combobox') as HTMLSelectElement[]) {
    expect([...s.options].some((o) => o.value === s.value), `Auswahl ${s.id}`).toBe(true)
  }
  const status = within(drawer).getByLabelText('Status') as HTMLSelectElement
  expect(status.value).toBe('smallBusiness')
  fireEvent.change(status, { target: { value: 'regular' } })
  fireEvent.click(within(drawer).getByRole('button', { name: /^Speichern$/ }))
  const question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(question.textContent).toMatch(/Bäckerei/)
  fireEvent.click(within(question).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((x) => x.body.confirmVatStatus === true)).toBe(true), SLOW)
  expect(sent[0]?.body.vatStatus).toEqual([{ from: '2026-01-01', status: 'regular' }])
})

// Praxistest 0.22: „Steuernummer eintragen → Stammdaten“ öffnet die Umsatzsteuer des Objekts mit dem Fokus in der
// Steuernummer (Drawer folgt `data-autofocus`).
test('Sprung zur Steuernummer am Objekt: aufgeklappt, die Steuernummer trägt den Fokus des Sprungs', async () => {
  const { default: PropertyVatFields } = await import('./PropertyVatFields')
  const { propertyVatFormOf } = await import('../vatSettingsForm')
  render(<PropertyVatFields form={propertyVatFormOf(OWN)} onChange={() => {}} saved={OWN} landlord={null} field={() => ({})} jumped />)
  const input = screen.getByLabelText('Steuernummer')
  expect(input.getAttribute('data-autofocus')).not.toBeNull()
  expect(input.closest('details')?.open).toBe(true)
})
