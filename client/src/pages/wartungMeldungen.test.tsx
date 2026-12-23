// @vitest-environment jsdom
// Meldungen auf der Seite „Ausstattung & Wartung“ (#893, Entwurf 2026-12-19-meldungen-design.md, E4, E5, E7): Karte
// „Offene Meldungen“ im Reiter „Anstehend“, „+ Meldung anlegen“ ohne Ursache und Versicherung, „Erledigt“ direkt an der
// Meldung, „Erledigte Arbeit eintragen“ mit „Meldung damit erledigt“ vorbelegt, und die Meldung in „Erledigt & Schäden“.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { Damage } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import { chooseAction } from '../testing/actionMenu'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Erika Muster', start: '2024-01-01', end: null }] as Tenancy[]
const request: Damage = {
  id: 'm1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: 't1', noticedOn: '2026-11-02', reportedBy: 'Erika Muster',
  title: 'Abfluss verstopft', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request',
}

let stored: Damage = request
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  stored = request
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null
    sent.push({ url, method, body })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/custom-reminders') || url.startsWith('/api/meters') || url.startsWith('/api/costItems') || url.startsWith('/api/documents')) return json([])
    if (url.startsWith('/api/damages') && method === 'GET') return json([stored])
    if (url.startsWith('/api/damages')) return json(request, method === 'POST' ? 201 : 200)
    if (url.startsWith('/api/works') && method === 'GET') return json([])
    if (url.startsWith('/api/equipment')) return json([{ id: 'th', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Gastherme', quantity: 1 }])
    if (url.startsWith('/api/works')) return json({ id: 'w1', ...(body as object), costItemIds: [], dutyEquipmentIds: [] }, 201)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Anstehend: Karte „Offene Meldungen“, „+ Meldung anlegen“ ohne Ursache, Rumpf mit Art und vorgewähltem Mieter', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const card = await screen.findByRole('table', { name: 'Offene Meldungen' })
  expect(within(card).getByText('Abfluss verstopft')).toBeTruthy()
  expect(within(card).getByText('Erika Muster')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '+ Meldung anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Meldung anlegen' })
  expect(within(drawer).queryByLabelText(/^Ursache/)).toBeNull()
  expect(within(drawer).queryByLabelText(/^Versicherung/)).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/^Was wurde gemeldet/), { target: { value: 'Nachschlüssel' } })
  fireEvent.change(within(drawer).getByLabelText(/^Wo/), { target: { value: 'unit:u1' } })
  expect((within(drawer).getByLabelText(/^Mietverhältnis/) as HTMLSelectElement).value).toBe('t1')
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && s.url.startsWith('/api/damages'))).toBe(true))
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ kind: 'request', title: 'Nachschlüssel', unitId: 'u1', tenancyId: 't1', cause: 'unknown', insurance: null })
})

test('„Erledigt“ an der Meldung: Stand erledigt mit heute, mit dem gesehenen Stand', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-05T10:00:00') })
  try {
    render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
    await screen.findByRole('table', { name: 'Offene Meldungen' })
    await chooseAction(screen.getByRole('button', { name: /Mehr.*Abfluss verstopft/ }), 'Heute erledigt')
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT' && s.url.startsWith('/api/damages/m1'))).toBe(true))
    expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ status: 'done', doneOn: '2026-12-05', ifUnchanged: { id: 'm1' } })
  } finally {
    vi.useRealTimers()
  }
})

test('„Erledigte Arbeit eintragen“ an der Meldung: Meldung, Ort und „Meldung damit erledigt“ vorbelegt', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Offene Meldungen' })
  await chooseAction(screen.getByRole('button', { name: /Mehr.*Abfluss verstopft/ }), 'Erledigte Arbeit eintragen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  const linked = within(drawer).getByLabelText(/^Zur Meldung oder zum Schaden/) as HTMLSelectElement
  expect(linked.value).toBe('m1')
  expect(linked.selectedOptions[0]?.textContent).toMatch(/^Meldung: /)
  expect((within(drawer).getByLabelText('Meldung damit erledigt') as HTMLInputElement).checked).toBe(true)
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && s.url.startsWith('/api/works'))).toBe(true))
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ damageId: 'm1', unitId: 'u1', kind: 'repair', damageDone: true })
})

test('„Erledigt & Schäden“: die Meldung mit Art „Meldung“ und ohne Ursache', async () => {
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  const table = await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  const row = table.querySelector<HTMLElement>('tr[data-damage="m1"]')
  if (!row) throw new Error('Zeile der Meldung fehlt')
  expect(within(row).getByText('Meldung')).toBeTruthy()
  expect(within(row).queryByText(/Ursache/)).toBeNull()
  expect(screen.getByRole('button', { name: '+ Meldung anlegen' })).toBeTruthy()
})

// Durchsicht Soll 1: Ein Fehler beim Speichern erscheint als Fehler, nie als „erledigt“.
test('„Heute erledigt“ scheitert (409): Fehlermeldung, keine Erfolgsmeldung', async () => {
  const stub = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'PUT') return new Response(JSON.stringify({ error: 'Die Meldung wurde inzwischen geändert.', stale: true }), { status: 409, headers: { 'content-type': 'application/json' } })
    return stub(url, init)
  })
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Offene Meldungen' })
  await chooseAction(screen.getByRole('button', { name: /Mehr.*Abfluss verstopft/ }), 'Heute erledigt')
  expect((await screen.findByText(/inzwischen geändert/)).closest('.toast')?.classList.contains('error')).toBe(true)
  expect(screen.queryByText(/„Abfluss verstopft“ erledigt\./)).toBeNull()
})

// Nachgang #893: Der Sprung aus dem Cockpit führt zur Karte „Offene Meldungen“, mit Fokus auf ihrer Überschrift.
test('Sprung aus dem Cockpit: Fokus und Scroll auf die Karte „Offene Meldungen“', async () => {
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  try {
    const done = vi.fn()
    render(<UIProvider><Wartung units={units} tenancies={tenancies} focus={{ kind: 'requests' }} onFocusDone={done} /></UIProvider>)
    const heading = await screen.findByRole('heading', { name: 'Offene Meldungen (1)' })
    await waitFor(() => expect(document.activeElement).toBe(heading))
    expect(scrolled).toHaveBeenCalled()
    expect(done).toHaveBeenCalled()
  } finally {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
  }
})

test('Eine Meldung mit Gerät zeigt Wohnung und Gerät getrennt und behält beim Speichern ihr Gerät (#1222)', async () => {
  stored = { ...request, equipmentId: 'th' }
  render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Abfluss verstopft' }))
  const drawer = await screen.findByRole('dialog', { name: 'Meldung bearbeiten' })
  const where = within(drawer).getByLabelText(/^Wo/) as HTMLSelectElement
  expect([...where.options].map((o) => o.value)).toEqual(['', 'unit:u1'])
  expect(where.value).toBe('unit:u1')
  expect((within(drawer).getByLabelText(/^Gerät/) as HTMLSelectElement).value).toBe('equipment:th')
  fireEvent.change(within(drawer).getByLabelText(/^Beschreibung/), { target: { value: 'Tropft' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
  expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ equipmentId: 'th', tenancyId: 't1', description: 'Tropft' })
})
