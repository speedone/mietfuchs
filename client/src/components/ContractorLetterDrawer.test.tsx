// @vitest-environment jsdom
// Brief an einen Dienstleister (#1228): Kopf mit Kundennummer, Angaben der Arbeit, nichts über den Mieter, Ablage an der Arbeit.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Contractor, WorkEntry } from '../../../shared/types.ts'
import type { Property, Settings, Unit } from '../types'
import ContractorLetterDrawer from './ContractorLetterDrawer'
import { UIProvider } from './feedback'

vi.setConfig({ testTimeout: 20000 })
const SETTINGS = { landlordName: 'Petra Vermieterin', landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '', iban: '', paymentDeadlineDays: 30 } as unknown as Settings
const PROPERTY = { id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' } as unknown as Property
const UNITS = [{ id: 'u1', propertyId: 'h', name: 'EG links' }] as unknown as Unit[]
const C: Contractor = { id: 'c1', name: 'Sanitär Muster', trade: null, contactPerson: 'Frau Rohr', address: 'Werkstraße 7, 12345 Musterstadt', phone: null, emergencyPhone: null, email: null, customerNumber: 'K-1042', note: null }
const WORK: WorkEntry = { id: 'w1', propertyId: 'h', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', doneOn: '2026-12-02', contractor: 'sanitär muster', byCommunity: false, description: 'Siphon getauscht', note: 'Mieter Becker war dabei', damageId: 's1', costItemIds: [], dutyEquipmentIds: [] }
let posts: { url: string; body: { name?: string; address?: string; letters: { tenancyId?: string; workId?: string; propertyId?: string; contractor?: string; content: { head: { recipient: string[]; info: { label: string | null; value: string }[] }; subject: string; body: string } }[] } }[]
const print = vi.fn()
beforeEach(() => {
  posts = []
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (init?.method && init.method !== 'GET') {
      const body = JSON.parse(String(init.body))
      posts.push({ url, body })
      return reply(url.startsWith('/api/contractors') ? { ...C, id: 'c9', name: 'Maler Bunt', ...body } : { documents: [] })
    }
    if (url === '/api/contractors') return reply({ contractors: [C], suggestions: [] })
    if (url.startsWith('/api/works/w1/invoice-numbers')) return reply(['R-118'])
    if (url.startsWith('/api/letters?contractor=')) return reply([{ id: 'd2', title: 'Brief an Sanitär Muster: Alt', date: '2026-01-03' }])
    if (url === '/api/letter-templates') return reply([{ id: 'v1', audience: 'tenant', name: 'Mietervorlage', subject: 'x', salutation: 'x', body: 'x', greeting: 'x' }])
    return reply({ global: { logo: null, paper: null }, own: null })
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.className = '' })
const open = async (work: WorkEntry | null, name = 'Sanitär Muster', property: Property | null = PROPERTY) => {
  render(<UIProvider><ContractorLetterDrawer name={name} work={work} units={UNITS} property={property} settings={SETTINGS} onClose={() => {}} /></UIProvider>)
  await screen.findByRole('textbox', { name: /^Text/ })
  const d = screen.getByRole('dialog')
  await waitFor(() => expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  return d
}

test('#1228 aus einer Arbeit: Kundennummer im Kopf, Ort und Tag im Betreff, Rechnung im Text, nichts über den Mieter', async () => {
  const d = await open(WORK, WORK.contractor ?? '')
  const options = [...d.querySelectorAll('option')].map((o) => o.textContent)
  expect(options).toContain('03.01.2026: Brief an Sanitär Muster: Alt')
  expect(options.join()).not.toContain('Mietervorlage')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'zur Rechnung {Rechnung}: {Beschreibung}, undicht.' } })
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  const [letter] = posts[0]?.body.letters ?? []
  expect(letter).toMatchObject({ workId: 'w1', contractor: 'Sanitär Muster' })
  expect(letter).not.toHaveProperty('tenancyId')
  expect(letter?.content.subject).toBe('Reparatur vom 02.12.2026, EG links, Lindenweg 12, 12345 Musterstadt')
  expect(letter?.content.body).toBe('zur Rechnung R-118: Siphon getauscht, undicht.')
  expect(letter?.content.head.recipient).toEqual(['Sanitär Muster', 'Frau Rohr', 'Werkstraße 7', '12345 Musterstadt'])
  expect(letter?.content.head.info).toContainEqual({ label: 'Kundennummer', value: 'K-1042' })
  expect(JSON.stringify(letter)).not.toContain('Becker')
})

test('#1228 ohne Arbeit hängt der Brief am Objekt; Platzhalter der Arbeit sind als fehlend genannt', async () => {
  const d = await open(null)
  expect(within(d).getAllByRole('button', { name: '{Kundennummer}' }).length).toBeGreaterThan(0)
  expect(within(d).queryAllByRole('button', { name: '{Beschreibung}' })).toEqual([])
  fireEvent.change(within(d).getByRole('textbox', { name: /^Betreff/ }), { target: { value: 'Angebot' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'Zu {Ort}.' } })
  expect(d.textContent).toContain('Für {Ort} ist nichts eingetragen')
  expect(d.textContent).not.toContain('Kündigung des Mietverhältnisses')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'bitte ein Angebot.' } })
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(posts[0]?.body.letters[0]).toMatchObject({ propertyId: 'h' }))
})

test('#1228 ein Name ohne Eintrag: Brief geht, das Fenster nennt die fehlende Anschrift; ohne Objekt keine Ablage', async () => {
  const d = await open(null, 'Maler Bunt', null)
  expect(d.textContent).toContain('Es ist keine Anschrift eingetragen')
  expect(within(d).queryByRole('checkbox', { name: /ablegen/ })).toBeNull()
})

test('#1228 fehlende Anschrift: im Fenster nachtragen, der Text bleibt; beim Drucken gespeichert, ein zweiter Druck legt nicht noch einmal an', async () => {
  const d = await open(null, 'Maler Bunt')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Betreff/ }), { target: { value: 'Angebot' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'bitte ein Angebot.' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Anschrift/ }), { target: { value: 'Farbweg 1, 12345 Musterstadt' } })
  expect(d.textContent).not.toContain('Es ist keine Anschrift eingetragen')
  expect((within(d).getByRole('checkbox', { name: /als Dienstleister anlegen/ }) as HTMLInputElement).checked).toBe(true)
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1))
  expect(posts.map((p) => p.url)).toEqual(['/api/contractors', '/api/letters'])
  expect(posts[0]?.body).toEqual({ name: 'Maler Bunt', address: 'Farbweg 1, 12345 Musterstadt' })
  expect(posts[1]?.body.letters[0]?.content.head.recipient).toEqual(['Maler Bunt', 'Farbweg 1', '12345 Musterstadt'])
  expect((within(d).getByRole('textbox', { name: /^Text/ }) as HTMLTextAreaElement).value).toBe('bitte ein Angebot.')
  window.dispatchEvent(new Event('afterprint'))
  await waitFor(() => expect((within(d).getByRole('button', { name: 'Drucken' }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(posts).toHaveLength(3))
  expect(posts[2]?.url).toBe('/api/letters')
})

test('#1228 ohne Haken gilt die Anschrift nur für diesen Brief', async () => {
  const d = await open(null, 'Maler Bunt')
  fireEvent.change(within(d).getByRole('textbox', { name: /^Betreff/ }), { target: { value: 'Angebot' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Text/ }), { target: { value: 'bitte.' } })
  fireEvent.change(within(d).getByRole('textbox', { name: /^Anschrift/ }), { target: { value: 'Farbweg 1, 12345 Musterstadt' } })
  fireEvent.click(within(d).getByRole('checkbox', { name: /als Dienstleister anlegen/ }))
  fireEvent.click(within(d).getByRole('button', { name: 'Drucken' }))
  await waitFor(() => expect(posts.map((p) => p.url)).toEqual(['/api/letters']))
})
