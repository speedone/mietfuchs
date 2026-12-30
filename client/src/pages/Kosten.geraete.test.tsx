// @vitest-environment jsdom
// Der Schlüssel nach Anzahl der Geräte im Kostenformular (#801, Entwurf 7): angeboten nur mit Geräten im Objekt, die Art
// der Geräte angezeigt wie gespeichert (auch wenn ihre Geräte inzwischen gelöscht sind), die Frage nach der Vereinbarung
// im Mietvertrag und was davon gesendet wird.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CostItem, Equipment, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { calendarPeriod } from '../../../shared/period.ts'
import Kosten from './Kosten'

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 50, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 50, participates: true },
]
const tenancy = (id: string, unitId: string, tenantName: string): Tenancy => ({
  id, unitId, tenantName, persons: 1, personHistory: [], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [],
})
const TENANCIES = [tenancy('t1', 'u1', 'Anna Becker'), tenancy('t2', 'u2', 'Jonas Hartmann')]
const YEAR = new Date().getFullYear() - 1
const alarm = (id: string, unitId: string, quantity: number): Equipment => ({ id, propertyId: 'objekt-1', unitId, kind: 'smokeAlarm', label: '', quantity })

let equipment: Equipment[] = []
let costItems: CostItem[] = []
let sent: { url: string; method: string; body: Record<string, unknown> }[] = []

beforeEach(() => {
  equipment = []
  costItems = []
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Haus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/costItems': costItems,
      '/api/equipment': equipment,
    }
    return new Response(JSON.stringify(responses[url.split('?')[0] ?? url] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} tenancies={TENANCIES} /></PropertyProvider></PeriodProvider>)
const select = (label: RegExp) => screen.getByLabelText(label) as HTMLSelectElement
const keyOptions = () => [...select(/Umlageschlüssel/i).options].map((o) => o.value)

test('Ohne Geräte im Objekt gibt es den Schlüssel nicht; mit Geräten Art, Vereinbarung und Rumpf wie gewählt', async () => {
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  expect(keyOptions()).not.toContain('devices')
  cleanup()

  equipment = [alarm('e1', 'u1', 1), alarm('e2', 'u2', 3)]
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  await waitFor(() => expect(keyOptions()).toContain('devices'))
  fireEvent.change(select(/Kostenart/i), { target: { value: 'Sonstige Betriebskosten' } })
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: 'Wartung Rauchwarnmelder' } })
  fireEvent.change(screen.getByLabelText(/Betrag/i), { target: { value: '40,00' } })
  fireEvent.change(select(/Umlageschlüssel/i), { target: { value: 'devices' } })
  // Noch keine Art gewählt: Die Auswahl zeigt „Bitte wählen“, gespeichert wird nicht.
  expect(select(/Art der Geräte/).value).toBe('')
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ }))
  await screen.findByText(/Art der Geräte wählen/)
  expect(sent).toEqual([])
  fireEvent.change(select(/Art der Geräte/), { target: { value: 'smokeAlarm' } })
  expect(select(/Art der Geräte/).value).toBe('smokeAlarm')
  // Ohne Antwort gilt „Nein oder weiß nicht“, mit dem Satz zur Wohnfläche.
  expect((screen.getByLabelText('Nein oder weiß nicht') as HTMLInputElement).checked).toBe(true)
  expect(screen.getByText(/Ohne Vereinbarung gilt die Wohnfläche/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Bei einzelnen'))
  fireEvent.click(screen.getByLabelText('Jonas Hartmann (OG)'))
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: ['t2'] })
})

test('Gespeicherte Art ohne Geräte: angezeigt wie gespeichert, mit Zusatz; gesendet wird dieselbe', async () => {
  costItems = [{
    id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Sonstige Betriebskosten', description: 'Wartung', amountCents: 4000,
    key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: ['t1', 't2'],
  }]
  equipment = [{ ...alarm('e1', 'u1', 2), kind: 'windows' }]
  page()
  fireEvent.click(await screen.findByRole('button', { name: /^Kostenposition bearbeiten/ }))
  await waitFor(() => expect(select(/Umlageschlüssel/i).value).toBe('devices'))
  const kind = select(/Art der Geräte/)
  expect(kind.value).toBe('smokeAlarm')
  expect(kind.options[kind.selectedIndex]?.text).toBe('Rauchwarnmelder (keine Geräte)')
  expect([...kind.options].map((o) => o.value)).toEqual(['windows', 'smokeAlarm'])
  expect((screen.getByLabelText('Ja, bei allen') as HTMLInputElement).checked).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /^Speichern$/ }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ key: 'devices', deviceKind: 'smokeAlarm', keyAgreedTenancyIds: ['t1', 't2'] })
})

test('Die Liste nennt „nur …“ nicht, wenn die Teilnehmer noch vom früheren Schlüssel stehen (#1440)', async () => {
  const base: CostItem = { id: 'g', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Müllabfuhr', description: 'Müll', amountCents: 10000, key: 'area', participantUnitIds: ['u1'] }
  costItems = [base, { ...base, id: 'c', description: 'Garten', category: 'Gartenpflege', key: 'custom', customShares: { u1: 1, u2: 1 } }]
  page()
  await screen.findAllByText(/Garten/)
  expect(screen.getAllByText(/^nur EG/)).toHaveLength(1)
})
