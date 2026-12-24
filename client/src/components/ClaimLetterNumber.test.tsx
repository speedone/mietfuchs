// @vitest-environment jsdom
// Nummer der Forderung im Druckfenster (#1250): Vorschlag, Speichern beim Drucken, doppelte Nummer, Fehler hält den Druck an.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { TenantClaimView } from '../types'
import ClaimLetterDrawer from './ClaimLetterDrawer'
import { UIProvider } from './feedback'

vi.setConfig({ testTimeout: 20000 })
const claim = (id: string, over: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: `forderung:${id}`, claimId: id, tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'other', label: `Sonstiges: Reinigung ${id} vom 02.11.2026`,
  date: '2026-11-02', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [], ...over,
})
const LANDLORD = { landlordName: 'Petra Vermieterin', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' }
const TAKEN = [{ tenancyId: 't2', designation: 'forderung:x', number: 'RE 12', tenantName: 'Becker', unitName: 'OG', propertyName: 'Haus Birke', label: 'Schaden: Tür vom 01.03.2026' }]
let refuse: boolean
let puts: { url: string; body: unknown }[]
const saved = vi.fn()
beforeEach(() => {
  refuse = false
  puts = []
  saved.mockClear()
  vi.stubGlobal('print', vi.fn())
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method === 'PUT') { puts.push({ url, body: JSON.parse(String(init.body)) }); return refuse ? reply({ error: 'inzwischen geändert' }, 409) : reply({ ok: true }) }
    if (url === '/api/claim-numbers') return reply(TAKEN)
    if (url.startsWith('/api/demand-letter-texts/')) return reply({ defaults: {}, installation: {}, property: {} })
    return reply(url.startsWith('/api/letter-design') ? { global: { logo: null, paper: null }, own: null } : {})
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.className = '' })

const open = async (claims: TenantClaimView[]) => {
  render(<UIProvider><ClaimLetterDrawer tenancy={{ id: 't1', tenantName: 'Erika Mustermann', end: null }} first="forderung:a" claims={claims} property={{ id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }} landlord={LANDLORD} qrDefault={false} onSaved={saved} onClose={() => {}} /></UIProvider>)
  const dialog = await screen.findByRole('dialog')
  await within(dialog).findByText('Texte des Schreibens ändern')
  return dialog
}
const preview = (dialog: HTMLElement) => within(dialog).getByRole('region', { name: 'Vorschau' }).textContent ?? ''
const print = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: /^Drucken/ }))
const printed = () => document.querySelector('.rent-letter-print')

test('ohne Nummer druckt es wie bisher, ohne etwas zu speichern', async () => {
  const dialog = await open([claim('a')])
  expect(preview(dialog)).not.toMatch(/Nummer|Nr\./)
  print(dialog)
  await waitFor(() => expect(printed()).not.toBeNull())
  expect(puts).toEqual([])
})

test('„Nächste Nummer“ schlägt vor, der Druck speichert sie an der Forderung, ein zweiter Druck nichts mehr', async () => {
  const dialog = await open([claim('a')])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nächste Nummer' }))
  const number = (within(dialog).getByRole('textbox', { name: 'Nummer' }) as HTMLInputElement).value
  expect(number).toMatch(/^F-\d{8}-\d{6}$/)
  expect(preview(dialog)).toContain(`Nummer: ${number}`)
  expect(preview(dialog)).toContain(`„Nr. ${number}, Sonstiges: Reinigung a vom 02.11.2026, EG links“`)
  print(dialog)
  await waitFor(() => expect(printed()).not.toBeNull())
  const once = [{ url: '/api/claim-numbers?property=h', body: { tenancyId: 't1', numbers: [{ designation: 'forderung:a', number, previous: null }] } }]
  expect(puts).toEqual(once)
  expect(saved).toHaveBeenCalledTimes(1)
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Was drucken?' }), { target: { value: 'reminder' } })
  await waitFor(() => expect(preview(dialog)).toContain(`Nummer: ${number}`))
  expect(puts).toEqual(once)
})

test('eine doppelte Nummer nennt die andere Forderung und sperrt nicht; ein Fehler beim Speichern hält den Druck an', async () => {
  refuse = true
  const dialog = await open([claim('a', { number: 'ALT' })])
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nummer' }), { target: { value: 're 12' } })
  expect(await within(dialog).findByText(/hat schon die Forderung „Schaden: Tür vom 01\.03\.2026“ \(Becker, OG, Haus Birke\)/)).toBeTruthy()
  print(dialog)
  expect(await within(dialog).findByText(/Nicht gedruckt.*inzwischen geändert/)).toBeTruthy()
  expect(printed()).toBeNull()
  refuse = false
  print(dialog)
  await waitFor(() => expect(printed()).not.toBeNull())
  expect(puts.at(-1)?.body).toEqual({ tenancyId: 't1', numbers: [{ designation: 'forderung:a', number: 're 12', previous: 'ALT' }] })
})

test('mehrere Forderungen: ein Feld je Forderung, jede Nummer in ihrer Zeile; eine zu lange wird vor dem Druck gemeldet', async () => {
  const dialog = await open([claim('a', { number: '1' }), claim('b')])
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /Reinigung b/ }))
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nummer: Sonstiges: Reinigung b vom 02.11.2026' }), { target: { value: '2' } })
  const cells = within(dialog).getAllByRole('row').map((r) => r.textContent ?? '')
  expect(cells.some((c) => c.includes('Reinigung a') && c.includes('Nummer: 1'))).toBe(true)
  expect(cells.some((c) => c.includes('Reinigung b') && c.includes('Nummer: 2'))).toBe(true)
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nummer: Sonstiges: Reinigung b vom 02.11.2026' }), { target: { value: 'x'.repeat(41) } })
  print(dialog)
  expect((await within(dialog).findAllByText(/höchstens 40 Zeichen/)).length).toBeGreaterThan(0)
  expect(puts).toEqual([])
})

test('„Nächste Nummer“ ersetzt eine gespeicherte erst nach Rückfrage, eine nur getippte sofort', async () => {
  const dialog = await open([claim('a', { number: 'RE 7' })])
  const field = () => within(dialog).getByRole('textbox', { name: 'Nummer' }) as HTMLInputElement
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nächste Nummer' }))
  expect(await screen.findByText(/„RE 7“ ist schon gespeichert/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByText(/ist schon gespeichert/)).toBeNull())
  expect(field().value).toBe('RE 7')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nächste Nummer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Nummer ersetzen' }))
  await waitFor(() => expect(field().value).toMatch(/^F-/))
  fireEvent.change(field(), { target: { value: 'getippt' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Nächste Nummer' }))
  expect(field().value).toMatch(/^F-/)
})
