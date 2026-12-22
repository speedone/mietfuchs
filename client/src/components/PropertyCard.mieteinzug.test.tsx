// @vitest-environment jsdom
// Mieteinzug in einem anderen Programm (#1119): ein Häkchen, zugeklappt; der Server fragt nach, bestätigt wird mit
// `confirmRentElsewhere`. Ohne Änderung steht nichts dazu im Rumpf.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property, Settings } from '../types'
import { PropertyProvider } from '../property'
import { RENT_ELSEWHERE_LABEL } from '../propertyForm'
import { UIProvider } from './feedback'
import PropertyCard from './PropertyCard'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 8000 }
const PLAIN: Property = { id: 'objekt-1', name: 'Lindenstraße 7', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const LANDLORD: Pick<Settings, 'landlordName' | 'iban' | 'landlordAddress' | 'landlordContact'> = { landlordName: 'Erika Muster', iban: '', landlordAddress: '', landlordContact: '' }
let stored: Property
let settings: Record<string, unknown>
let sent: { method: string; body: Record<string, unknown> }[]

beforeEach(() => {
  sent = []
  stored = PLAIN
  settings = { ...LANDLORD }
  localStorage.setItem('mietfuchs.property', 'objekt-1')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      sent.push({ method, body })
      if ('rentElsewhere' in body && body.confirmRentElsewhere !== true) return json({ error: 'Satz des Servers zum Monat.', question: 'rentElsewhere' }, 409)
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

const save = (drawer: HTMLElement) => fireEvent.click(within(drawer).getByRole('button', { name: /^Speichern$/ }))

test('Häkchen setzen: Rückfrage des Servers, danach mit Bestätigung gespeichert; Abbrechen speichert nicht', async () => {
  const drawer = await openDrawer()
  const box = await within(drawer).findByLabelText(RENT_ELSEWHERE_LABEL, undefined, SLOW) as HTMLInputElement
  expect(box.checked).toBe(false)
  expect(box.closest('details')?.open).toBe(false)
  fireEvent.click(box)
  save(drawer)
  let question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(question.textContent).toMatch(/Satz des Servers zum Monat/)
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull(), SLOW)
  expect(sent).toHaveLength(1)
  await vi.waitFor(() => expect((within(drawer).getByRole('button', { name: /^Speichern$/ }) as HTMLButtonElement).disabled).toBe(false), SLOW)
  save(drawer)
  question = await screen.findByRole('alertdialog', undefined, SLOW)
  fireEvent.click(within(question).getByRole('button', { name: 'So speichern' }))
  await vi.waitFor(() => expect(sent.at(-1)?.body).toMatchObject({ rentElsewhere: true, confirmRentElsewhere: true }), SLOW)
})

test('gespeichert: aufgeklappt mit dem Monat; ohne Änderung kein Schlüssel im Rumpf', async () => {
  stored = { ...PLAIN, rentElsewhereFrom: '2026-07' }
  const drawer = await openDrawer()
  const box = await within(drawer).findByLabelText(RENT_ELSEWHERE_LABEL, undefined, SLOW) as HTMLInputElement
  expect(box.checked).toBe(true)
  expect(box.closest('details')?.open).toBe(true)
  expect(within(drawer).getByText(/Gilt ab Juli 2026/)).toBeTruthy()
  save(drawer)
  await vi.waitFor(() => expect(sent).toHaveLength(1), SLOW)
  expect(sent[0]?.body).not.toHaveProperty('rentElsewhere')
})
