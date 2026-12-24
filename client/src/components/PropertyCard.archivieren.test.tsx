// @vitest-environment jsdom
// #802, Entwurf 15: „Archivieren …“ in der Karte „Objekt“ öffnet das Fenster mit Übergang, Grund und Kaufvertrag (nur beim
// Verkauf), nennt was offen bleibt und den Hinweis zu § 23 EStG; archiviert steht ein Banner mit „Wiederherstellen“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { Property } from '../types'
import { PropertyProvider } from '../property'
import { UIProvider } from './feedback'
import { chooseAction, menuEntry } from '../testing/actionMenu'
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
    if (path === '/api/properties/objekt-1/archive-check' && url.includes('reason=verkauft')) {
      return json({ items: [{ kind: 'tenancy', tenancyId: 't1', text: 'Mietverhältnis Schulz (EG) beginnt am 01.02.2026, nach dem Übergang am 31.12.2025.', norm: '§ 446 Satz 2, § 566 Abs. 1 BGB' }] })
    }
    if (path === '/api/properties/objekt-1/archive-check') return json({ items: [{ kind: 'deposit', text: 'Kaution Schulz: 1.500,00 €. Übergeben Sie sie dem Erwerber.', norm: '§ 566a BGB' }, ...['Schulz: 650,00 €', 'Weber: 500,00 €'].map((text, i) => ({ kind: 'rent', tenancyId: `t${i}`, text, norm: null, lead: { text: 'Mietrückstände bis heute.', norm: null } }))] })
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
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')
  const drawer = await screen.findByRole('dialog', { name: /archivieren/ })
  expect(await within(drawer).findByText(/Kaution Schulz/)).toBeTruthy()
  // Rückstände: der Rechtssatz einmal, darunter die Mieter
  expect(drawer.textContent?.split('Mietrückstände bis heute.').length).toBe(2)
  expect(within(drawer).getByText('Weber: 500,00 €')).toBeTruthy()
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
  // #1161: Das Fenster sagt, mit welchem Monat das Mietkonto endet
  expect(drawer.textContent).toMatch(/letzte Miete im Mietkonto ist die für Januar 2028\. Ab Februar 2028 steht nichts mehr offen/)
  expect(drawer.textContent).not.toMatch(/Keine Zahl/)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Archivieren' }))
  await vi.waitFor(() => expect(sent).toEqual([{ url: '/api/properties/objekt-1/archive', method: 'PUT', body: { archivedOn: '2028-01-31', reason: 'verkauft', saleContractOn: '2028-01-15' } }]))
  expect(await screen.findByText('Archiviert seit 31.01.2028 (verkauft)')).toBeTruthy()
  // Archiviert und einziges Objekt: kein Eintrag, also kein Menü „Mehr“ (#991)
  expect(screen.queryByRole('button', { name: /^Mehr/ })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Wiederherstellen' }))
  const ask = await screen.findByRole('alertdialog', { name: /wiederherstellen/ })
  expect(ask.textContent).toMatch(/Mieten nach dem Übergang wieder offen/)
  fireEvent.click(within(ask).getByRole('button', { name: 'Wiederherstellen' }))
  await vi.waitFor(() => expect(sent.at(-1)).toEqual({ url: '/api/properties/objekt-1/archive', method: 'PUT', body: { archivedOn: null } }))
  expect(await menuEntry(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')).toBeTruthy()
})

// Integrationsdurchsicht 0.22 (Geld): Beim Verkauf nennt das Fenster Mietverhältnisse, die erst nach dem Übergang
// beginnen, und öffnet sie zum Prüfen oder Löschen.
test('Archivieren: späteres Mietverhältnis beim Verkauf genannt, „Mietverhältnis öffnen“ führt zum Formular', async () => {
  const opened: string[] = []
  render(<PropertyProvider><UIProvider><PropertyCard onEditTenancy={(id) => opened.push(id)} /></UIProvider></PropertyProvider>)
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')
  const drawer = await screen.findByRole('dialog', { name: /archivieren/ })
  expect(within(drawer).queryByText(/Mietverhältnis Schulz/)).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/Übergang von Nutzen und Lasten am/), { target: { value: '2025-12-31' } })
  fireEvent.change(within(drawer).getByLabelText(/Grund/), { target: { value: 'verkauft' } })
  expect(await within(drawer).findByText(/Mietverhältnis Schulz \(EG\) beginnt am/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: /Mietverhältnis öffnen/ }))
  await vi.waitFor(() => expect(opened).toEqual(['t1']))
})

// Durchsicht #802, Befund 9: „Mietverhältnis öffnen“ schließt das Fenster; Übergang und Grund bleiben für das erneute
// Archivieren stehen, und das Fenster sagt vorher, dass es schließt.
test('Archivieren: nach „Mietverhältnis öffnen“ stehen die Eingaben beim erneuten Öffnen wieder da', async () => {
  const opened: string[] = []
  render(<PropertyProvider><UIProvider><PropertyCard onEditTenancy={(id) => opened.push(id)} /></UIProvider></PropertyProvider>)
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')
  const drawer = await screen.findByRole('dialog', { name: /archivieren/ })
  fireEvent.change(within(drawer).getByLabelText(/Übergang von Nutzen und Lasten am/), { target: { value: '2025-12-31' } })
  fireEvent.change(within(drawer).getByLabelText(/Grund/), { target: { value: 'verkauft' } })
  await within(drawer).findByText(/Mietverhältnis Schulz \(EG\) beginnt am/)
  expect(within(drawer).getByText(/Ihre Eingaben bleiben/)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: /Mietverhältnis öffnen/ }))
  await vi.waitFor(() => expect(opened).toEqual(['t1']))
  await vi.waitFor(() => expect(screen.queryByRole('dialog', { name: /archivieren/ })).toBeNull())
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')
  const again = await screen.findByRole('dialog', { name: /archivieren/ })
  expect((within(again).getByLabelText(/Übergang von Nutzen und Lasten am/) as HTMLInputElement).value).toBe('2025-12-31')
  expect((within(again).getByLabelText(/Grund/) as HTMLSelectElement).value).toBe('verkauft')
  expect(await within(again).findByText(/Mietverhältnis Schulz \(EG\) beginnt am/)).toBeTruthy()
})

test('Archivieren: Scheitert die Prüfung, steht ein Fehler da und nie „Nichts Offenes gefunden.“; „Erneut prüfen“ holt sie nach', async () => {
  const answer = globalThis.fetch
  let broken = true
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (broken && url.includes('/archive-check')
    ? new Response(JSON.stringify({ error: 'Der Bestand ist gerade nicht lesbar.' }), { status: 500, headers: { 'content-type': 'application/json' } }) : answer(url, init)))
  show()
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Archivieren …')
  const drawer = await screen.findByRole('dialog', { name: /archivieren/ })
  expect(await within(drawer).findByText('Was offen bleibt, konnte nicht geprüft werden.')).toBeTruthy()
  expect(within(drawer).queryByText('Nichts Offenes gefunden.')).toBeNull()
  broken = false
  fireEvent.click(within(drawer).getByRole('button', { name: 'Erneut prüfen' }))
  expect(await within(drawer).findByText(/Kaution Schulz/)).toBeTruthy()
  expect(within(drawer).queryByText('Was offen bleibt, konnte nicht geprüft werden.')).toBeNull()
})
