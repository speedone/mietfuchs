// @vitest-environment jsdom
// Reiter „Dienstleister“ (#901): anlegen, Vorschlag übernehmen, bearbeiten; am Schaden freie Eingabe mit Kontakt, „Arbeit anlegen“
// übernimmt den Beauftragten.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { Contractor, Damage } from '../../../shared/types.ts'
import type { Unit } from '../types'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const C: Contractor = { id: 'c1', name: 'Sanitär Muster', trade: 'Sanitär', contactPerson: 'Frau Rohr', address: null, phone: '01234 5678', emergencyPhone: null, email: null, customerNumber: null, note: null }
const damage: Damage = { id: 's1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-11-02', reportedBy: null, title: 'Abfluss verstopft', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: 'request', contractor: 'Sanitär Muster' }
let list: { contractors: Contractor[]; suggestions: string[] }
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  list = { contractors: [C], suggestions: ['Stadtwerke'] }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (method !== 'GET') { const body = JSON.parse(String(init?.body ?? 'null')); sent.push({ url, method, body }); return json({ ...C, ...body, id: 'neu' }) }
    if (url.startsWith('/api/contractors')) return json(list)
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [] })
    if (url.startsWith('/api/damages')) return json([damage])
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear() })
const open = async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Dienstleister' }))
}

test('#901 Liste mit Telefon zum Antippen; „Übernehmen“ füllt den Namen vor, gespeichert wird nur mit Name', async () => {
  await open()
  const table = await screen.findByRole('table', { name: 'Dienstleister' })
  expect(within(table).getByRole('link', { name: '01234 5678' }).getAttribute('href')).toBe('tel:012345678')
  fireEvent.click(screen.getByRole('button', { name: /Übernehmen/ }))
  const d = await screen.findByRole('dialog', { name: 'Dienstleister anlegen' })
  expect((within(d).getByRole('textbox', { name: /^Name/ }) as HTMLInputElement).value).toBe('Stadtwerke')
  fireEvent.click(within(d).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]).toMatchObject({ url: '/api/contractors', method: 'POST', body: { name: 'Stadtwerke', phone: null } })
})

test('#901 leer: „+ Dienstleister anlegen“ im Seitenkopf', async () => {
  list = { contractors: [], suggestions: [] }
  await open()
  await screen.findByText(/Noch kein Dienstleister/)
  fireEvent.click(screen.getByRole('button', { name: '+ Dienstleister anlegen' }))
  await screen.findByRole('dialog', { name: 'Dienstleister anlegen' })
})

test('#901 ein neuer Name sagt, wo er mitzieht', async () => {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: /Bearbeiten: Sanitär Muster/ }))
  const d = await screen.findByRole('dialog', { name: 'Sanitär Muster bearbeiten' })
  expect(d.textContent).not.toContain('Der neue Name gilt auch')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Sanitär Muster GmbH' } })
  expect(d.textContent).toContain('Der neue Name gilt auch in allen Arbeiten')
})

test('#901 an der Meldung: freie Eingabe mit Kontakt; die Arbeit daraus übernimmt den Beauftragten', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click((await screen.findAllByRole('button', { name: /Bearbeiten: Abfluss verstopft/ }))[0] as HTMLElement)
  const d = await screen.findByRole('dialog', { name: 'Meldung bearbeiten' })
  const input = within(d).getByRole('combobox', { name: 'Beauftragt' }) as HTMLInputElement
  expect(input.value).toBe('Sanitär Muster')
  await within(d).findByRole('link', { name: '01234 5678' })
  expect(d.textContent).toContain('Frau Rohr')
  fireEvent.change(input, { target: { value: 'Nachbar' } })
  expect(within(d).queryByRole('link', { name: '01234 5678' })).toBeNull()
  fireEvent.change(input, { target: { value: 'Sanitär Muster' } })
  fireEvent.click(within(d).getByRole('button', { name: /Arbeit anlegen/ }))
  const w = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(w).getByRole('combobox', { name: 'Ausgeführt von' }) as HTMLInputElement).value).toBe('Sanitär Muster')
})
