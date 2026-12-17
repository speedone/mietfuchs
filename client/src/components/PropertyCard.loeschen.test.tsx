// @vitest-environment jsdom
// #761: „Objekt löschen …“ fragte, ob gelöscht werden soll, und lehnte danach ab, ohne Mietverhältnisse und Zahlungen zu
// nennen. Jetzt fragt die Karte vorher, was sperrt: gesperrt steht der Satz in der Karte und keine Rückfrage, sonst nennt
// die Rückfrage die Belege, die ohne Objekt bleiben.
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property } from '../types'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import { deleteInDrawer } from '../testing/deleteInDrawer'
import PropertyCard from './PropertyCard'

const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null })
const BLOCKED = 'Dieses Objekt enthält noch 1 Wohnung, 1 Mietverhältnis und 2 Zahlungen. Gelöscht wird nur ein leeres Objekt, damit keine Abrechnung und keine bezahlte Rechnung verloren geht.'
let removal: { blocked: string | null; note: string }
let sent: { url: string; method: string; body?: unknown }[]
let other = false
beforeEach(() => {
  sent = []
  other = false
  localStorage.setItem('mietfuchs.property', 'objekt-2')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') {
      sent.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
      return json({ ok: true })
    }
    const path = url.split('?')[0] ?? url
    if (path === '/api/properties') return json([property('objekt-1', 'Lindenstraße 7'), { ...property('objekt-2', 'Gartenweg 3'), ...(other ? { landlordName: 'Erika und Max Muster' } : {}) }])
    if (path === '/api/settings') return json({ landlordName: 'Erika Muster', iban: 'DE02 1203 0000 0000 2020 51', landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1', paymentDeadlineDays: 30 })
    if (path === '/api/properties/objekt-2/removal') return json(removal)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const show = () => render(<PropertyProvider><UIProvider><PropertyCard /></UIProvider></PropertyProvider>)

// Gelöscht wird im Fenster „Objekt bearbeiten“, nicht im Menü (Rückmeldung zu #991)
const openDelete = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /^Mehr/ }))
  expect(screen.queryByRole('menuitem', { name: /löschen/ })).toBeNull()
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  return deleteInDrawer(screen.getByRole('button', { name: '✎ Bearbeiten (Objekt)' }), 'Objekt bearbeiten')
}

test('#761: gesperrt: der Satz steht im Fenster, keine Rückfrage, nichts gelöscht', async () => {
  removal = { blocked: BLOCKED, note: '' }
  show()
  const drawer = await openDelete()
  expect(await within(drawer).findByText(BLOCKED)).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(sent).toEqual([])
})

test('#761: leer: die Rückfrage nennt die Belege, die bleiben', async () => {
  removal = { blocked: null, note: 'Ein Beleg dieses Objekts bleibt erhalten, danach ohne Objekt.' }
  show()
  await openDelete()
  const ask = await screen.findByRole('alertdialog', { name: 'Objekt „Gartenweg 3“ löschen?' })
  expect(ask.textContent).toMatch(/Das Objekt ist leer\. Ein Beleg dieses Objekts bleibt erhalten, danach ohne Objekt\./)
  fireEvent.click(within(ask).getByRole('button', { name: 'Löschen' }))
  await vi.waitFor(() => expect(sent).toEqual([{ url: '/api/properties/objekt-2', method: 'DELETE' }]))
})

// #761 (Durchsicht): Bestand mit anderem Vermieter, Anschrift, Kontakt und IBAN leer. Die Karte nennt die geerbten Werte, und
// Speichern fragt, ob sie für diesen Vermieter gelten; „Übernehmen“ schickt sie mit, „Eigene eintragen“ schickt nichts.
test('#761: anderer Vermieter: Karte nennt die geerbten Werte, Speichern fragt, Übernehmen trägt sie ein', async () => {
  other = true
  show()
  expect(await screen.findByText('aus den Einstellungen: Hauptstr. 1, 12345 Ort')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten (Objekt)' }))
  const drawer = await screen.findByRole('dialog')
  // Gefragt wird, wenn sich der Name in diesem Speichern ändert (Durchsicht).
  fireEvent.change(within(drawer).getByLabelText(/^Vermieter$/), { target: { value: 'Erika und Max Muster-Eltern' } })
  fireEvent.click(within(drawer).getByRole('button', { name: /^Speichern$/ }))
  const askOf = async () => (await screen.findByText('Angaben aus den Einstellungen übernehmen?')).closest<HTMLElement>('[role="alertdialog"], dialog') ?? assert.fail('keine Rückfrage')
  let ask = await askOf()
  expect(ask.textContent).toMatch(/Anschrift „Hauptstr\. 1, 12345 Ort“, Kontakt „Tel\. 1“, IBAN „DE02 1203 0000 0000 2020 51“/)
  fireEvent.click(within(ask).getByRole('button', { name: 'Eigene eintragen' }))
  await vi.waitFor(() => expect(screen.queryByText('Angaben aus den Einstellungen übernehmen?')).toBeNull())
  expect(sent).toEqual([])
  const save = within(drawer).getByRole('button', { name: /^Speichern$/ }) as HTMLButtonElement
  await vi.waitFor(() => expect(save.disabled || save.getAttribute('aria-busy') === 'true').toBe(false))
  await new Promise((r) => setTimeout(r, 50))
  fireEvent.click(save)
  ask = await askOf()
  fireEvent.click(within(ask).getByRole('button', { name: 'Übernehmen' }))
  await vi.waitFor(() => expect(sent.length).toBe(1))
  expect(sent[0]?.body).toMatchObject({ landlordName: 'Erika und Max Muster-Eltern', landlordAddress: 'Hauptstr. 1, 12345 Ort', landlordContact: 'Tel. 1', iban: 'DE02120300000000202051' })
})

// #761 Durchsicht: Ein Bestand, der schon so steht, fragt nicht bei jedem Speichern; dafür steht der Hinweis im Cockpit.
test('#761: Bestand unverändert gespeichert: keine Rückfrage, die Angaben bleiben geerbt', async () => {
  other = true
  show()
  await screen.findByText('aus den Einstellungen: Hauptstr. 1, 12345 Ort')
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten (Objekt)' }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.click(within(drawer).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent.length).toBe(1))
  expect(screen.queryByText('Angaben aus den Einstellungen übernehmen?')).toBeNull()
  expect(sent[0]?.body).toMatchObject({ landlordName: 'Erika und Max Muster', landlordAddress: null, landlordContact: null, iban: null })
})
