// @vitest-environment jsdom
// Abschnitt „Kauf“ in „Objekt bearbeiten“ (#1148): zugeklappt, aufgeklappt beim Sprung aus dem Bericht, der vermietete Teil nur bei
// Eigennutzung, gesendet nur eine Änderung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property } from '../types'
import type { JumpTarget } from '../focus'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import PropertyCard from './PropertyCard'

vi.setConfig({ testTimeout: 30000 })
const stored: Property = { id: 'objekt-1', name: 'Lindenstraße 7', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
let sent: Record<string, unknown>[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') sent.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
    const path = url.split('?')[0]
    return new Response(JSON.stringify(path === '/api/properties' ? [stored] : path === '/api/settings' ? {} : []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear() })
const show = (props: { selfUse?: boolean; focus?: JumpTarget }) => render(<PropertyProvider><UIProvider><PropertyCard {...props} /></UIProvider></PropertyProvider>)
const section = (drawer: HTMLElement) => within(drawer).getByText('Kauf', { selector: 'summary' }).closest('details') ?? expect.fail('Abschnitt fehlt')

test('zugeklappt, ohne Eigennutzung ohne Frage nach dem vermieteten Teil; der Betrag geht in Cent mit', async () => {
  show({})
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten/ }))
  const drawer = await screen.findByRole('dialog')
  expect(section(drawer).open).toBe(false)
  expect(within(drawer).queryByLabelText(/^Kaufpreis des vermieteten Teils/)).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/^Kaufpreis gesamt/), { target: { value: '400.000' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ purchasePriceCents: 40_000_000 })
  expect(sent[0]).not.toHaveProperty('purchaseCostsCents')
})

test('Sprung aus dem Bericht: aufgeklappt, bei Eigennutzung mit dem vermieteten Teil', async () => {
  show({ selfUse: true, focus: { kind: 'property', part: 'purchase' } })
  const drawer = await screen.findByRole('dialog')
  expect(section(drawer).open).toBe(true)
  expect(within(drawer).getByLabelText(/^Kaufpreis des vermieteten Teils/)).toBeTruthy()
})

test('Sprung zum vermieteten Teil: der Fokus steht in diesem Feld, auch wenn die Wohnungen erst danach laden', async () => {
  show({ selfUse: false, focus: { kind: 'property', part: 'purchaseRented' } })
  const drawer = await screen.findByRole('dialog')
  expect(section(drawer).open).toBe(true)
  await waitFor(() => expect(document.activeElement).toBe(within(drawer).getByLabelText(/^Kaufpreis des vermieteten Teils/)))
})

test('ein auffällig kleiner Betrag wird genannt und lässt sich trotzdem speichern', async () => {
  show({ focus: { kind: 'property', part: 'purchase' } })
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/^Kaufpreis gesamt/), { target: { value: '400' } })
  expect(within(drawer).getByText(/nur 400,00/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent[0]).toMatchObject({ purchasePriceCents: 40_000 }))
})
