// @vitest-environment jsdom
// #802, Entwurf 15: „Archivieren …“ in der Karte „Objekt“ öffnet das Fenster mit Übergang, Grund und Kaufvertrag (nur beim
// Verkauf), nennt was offen bleibt und den Hinweis zu § 23 EStG; archiviert steht ein Banner mit „Wiederherstellen“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property } from '../types'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import PropertyCard from './PropertyCard'

const base: Property = { id: 'objekt-1', name: 'Lindenstraße 7', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null, purchaseContractOn: '2018-03-01' }
let current: Property
let sent: { url: string; method: string; body?: unknown }[]
beforeEach(() => {
  sent = []
  current = base
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined
      sent.push({ url, method, ...(body ? { body } : {}) })
      if (url.endsWith('/archive')) current = body?.archivedOn ? { ...current, archivedOn: String(body.archivedOn), archiveReason: 'verkauft' } : base
      return json(current)
    }
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([current])
    if (path === '/api/settings') return json({ landlordName: 'Erika Muster' })
    if (path === '/api/properties/objekt-1/archive-check') return json({ items: [{ kind: 'deposit', text: 'Kaution Schulz: 1.500,00 €. Übergeben Sie sie dem Erwerber.', norm: '§ 566a BGB' }] })
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const show = () => render(<PropertyProvider><UIProvider><PropertyCard /></UIProvider></PropertyProvider>)

test('Archivieren: Pflichtangaben, Kaufvertrag nur beim Verkauf, Hinweise, dann Banner und Wiederherstellen', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Archivieren …' }))
  const drawer = await screen.findByRole('dialog', { name: /archivieren/ })
  expect(await within(drawer).findByText(/Kaution Schulz/)).toBeTruthy()
  // ohne Angaben nichts gesendet
  fireEvent.click(within(drawer).getByRole('button', { name: 'Archivieren' }))
  expect(sent).toEqual([])
  expect(within(drawer).queryByLabelText('Kaufvertrag vom')).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/Übergang von Nutzen und Lasten am/), { target: { value: '2028-01-31' } })
  const reason = within(drawer).getByLabelText(/Grund/) as HTMLSelectElement
  fireEvent.change(reason, { target: { value: 'verkauft' } })
  expect(reason.selectedOptions[0]?.textContent).toBe('verkauft')
  fireEvent.change(within(drawer).getByLabelText(/Kaufvertrag vom/), { target: { value: '2028-01-15' } })
  expect(drawer.textContent).toMatch(/§ 23 EStG/)
  expect(drawer.textContent).toMatch(/Grundbuch/)
  expect(drawer.textContent).not.toMatch(/neuer Vermieter ab/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Archivieren' }))
  await vi.waitFor(() => expect(sent).toEqual([{ url: '/api/properties/objekt-1/archive', method: 'PUT', body: { archivedOn: '2028-01-31', reason: 'verkauft', saleContractOn: '2028-01-15' } }]))
  expect(await screen.findByText('Archiviert seit 31.01.2028 (verkauft)')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Archivieren …' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
  const ask = await screen.findByRole('alertdialog', { name: /wiederherstellen/ })
  fireEvent.click(within(ask).getByRole('button', { name: 'Wiederherstellen' }))
  await vi.waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/properties/objekt-1/archive', method: 'PUT', body: { archivedOn: null } }))
  expect(await screen.findByRole('button', { name: 'Archivieren …' })).toBeTruthy()
})
