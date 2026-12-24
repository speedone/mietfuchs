// @vitest-environment jsdom
// Eigene Texte im Druckfenster der Zahlungserinnerung und des Schreibens zur Forderung (#1225): Vorlagen, eigene Texte nur
// für diesen Druck, Vorlage des Objekts, Meldung statt leerem Druck.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { DemandLetterTexts } from '../../../shared/demandLetterTexts.ts'
import type { TenantClaimView } from '../types'
import ClaimLetterDrawer from './ClaimLetterDrawer'
import DemandLetterTemplateCard from './DemandLetterTemplateCard'
import { UIProvider } from './feedback'

vi.setConfig({ testTimeout: 20000 })
const CLAIM: TenantClaimView = {
  designation: 'claim:c1', claimId: 'c1', tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind: 'other', label: 'Sonstiges: Reinigung vom 02.11.2026',
  date: '2026-11-02', amountCents: 9000, paidCents: 0, openCents: 9000, payments: [],
}
const LANDLORD = { landlordName: 'Petra Vermieterin', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, landlordAddress: 'Gartenweg 3, 54321 Beispielstadt', landlordContact: '' }
let property: DemandLetterTexts
let fail: boolean
let puts: { url: string; body: unknown }[]
const print = vi.fn()
beforeEach(() => {
  property = {}
  fail = false
  puts = []
  print.mockClear()
  vi.stubGlobal('print', print)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    if (init?.method === 'PUT') { puts.push({ url, body: JSON.parse(String(init.body)) }); property = { ...property, ...JSON.parse(String(init.body)).texts }; return reply({ ok: true }) }
    if (url.startsWith('/api/demand-letter-texts/')) return fail ? reply({ error: 'kaputt' }, 500) : reply({ defaults: {}, installation: url.includes('claimStatement') ? { greeting: 'Viele Grüße' } : {}, property })
    return reply(url.startsWith('/api/letter-design') ? { global: { logo: null, paper: null }, own: null } : {})
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); document.body.className = '' })

const open = async () => {
  render(<UIProvider><ClaimLetterDrawer tenancy={{ id: 't1', tenantName: 'Erika Mustermann', end: null }} first="claim:c1" claims={[CLAIM]} property={{ id: 'h', name: 'Haus Birke', address: 'Lindenweg 12, 12345 Musterstadt' }} landlord={LANDLORD} qrDefault={false} onClose={() => {}} /></UIProvider>)
  return screen.findByRole('dialog')
}
const preview = (dialog: HTMLElement) => within(dialog).getByRole('region', { name: 'Vorschau' }).textContent ?? ''
const field = (dialog: HTMLElement, name: string) => within(dialog).getByRole('textbox', { name, hidden: true })

test('#1225 die Vorlage gilt, ein eigener Text nur für diesen Druck, je Art des Schreibens getrennt', async () => {
  const dialog = await open()
  await within(dialog).findByText('Texte des Schreibens ändern')
  expect(preview(dialog)).toContain('Viele Grüße')
  expect(dialog.textContent).toContain('eine Mahnung sind oder eine andere Rechtsfolge auslösen, prüft Mietfuchs nicht')
  fireEvent.change(field(dialog, 'Einleitung'), { target: { value: 'wie besprochen, {Mieter}.' } })
  expect(preview(dialog)).toContain('wie besprochen, Erika Mustermann.Aus dem Mietverhältnis')
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Was drucken?' }), { target: { value: 'reminder' } })
  await waitFor(() => expect(preview(dialog)).toContain('Mit freundlichen Grüßen'))
  expect(preview(dialog)).not.toContain('wie besprochen')
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Was drucken?' }), { target: { value: 'statement' } })
  await waitFor(() => expect(preview(dialog)).toContain('wie besprochen'))
  expect(puts).toEqual([])
})

test('#1225 ein unbekannter Platzhalter hält den Druck mit einer Meldung an, ebenso „Kaution“ im Verwendungszweck', async () => {
  const dialog = await open()
  await within(dialog).findByText('Texte des Schreibens ändern')
  fireEvent.change(field(dialog, 'Schluss'), { target: { value: 'Danke, {Name}.' } })
  fireEvent.change(field(dialog, 'Verwendungszweck'), { target: { value: 'Kaution' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Drucken/ }))
  expect((await within(dialog).findAllByText(/Den Platzhalter \{Name\} gibt es nicht/)).length).toBeGreaterThan(0)
  expect(within(dialog).getAllByText(/ohne das Wort „Kaution“/).length).toBeGreaterThan(0)
  expect(dialog.textContent).toContain('gilt die Zahlung dort als gewöhnliche')
  expect(document.querySelector('.rent-letter-print')).toBeNull()
  expect(print).not.toHaveBeenCalled()
})

test('#1225 als Vorlage für dieses Objekt speichern und wieder entfernen', async () => {
  const dialog = await open()
  await within(dialog).findByText('Texte des Schreibens ändern')
  fireEvent.change(field(dialog, 'Gruß'), { target: { value: 'Herzliche Grüße' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Als Vorlage für dieses Objekt speichern', hidden: true }))
  await waitFor(() => expect(dialog.textContent).toContain('Es gilt: Vorlage für dieses Objekt'))
  expect(puts).toEqual([{ url: '/api/properties/h/demand-letter-texts/claimStatement', body: { texts: { greeting: 'Herzliche Grüße' } } }])
  expect(preview(dialog)).toContain('Herzliche Grüße')
  fireEvent.click(await within(dialog).findByRole('button', { name: /Vorlage des Objekts entfernen\s*\(Gruß\)/, hidden: true }))
  await waitFor(() => expect(puts[1]?.body).toEqual({ texts: { greeting: null } }))
})

test('#1225 ohne geladene Vorlagen kein Druck; „Erneut versuchen“ holt sie', async () => {
  fail = true
  const dialog = await open()
  await within(dialog).findByText('Die Vorlagen der Texte ließen sich nicht laden.')
  expect((within(dialog).getByRole('button', { name: /^Drucken/ }) as HTMLButtonElement).disabled).toBe(true)
  fail = false
  fireEvent.click(within(dialog).getByRole('button', { name: 'Erneut versuchen' }))
  await waitFor(() => expect((within(dialog).getByRole('button', { name: /^Drucken/ }) as HTMLButtonElement).disabled).toBe(false))
})

test('#1225 Vorlage in den Einstellungen: Vorschau mit Beispielwerten, nur gültige Platzhalter je Feld', async () => {
  render(<UIProvider><DemandLetterTemplateCard kind="settlementReminder" /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Zahlungserinnerung zur Nachzahlung' }))
  const dialog = await screen.findByRole('dialog')
  const chips = (name: string) => within(within(dialog).getByRole('group', { name: `Platzhalter für ${name}` })).getAllByRole('button').map((b) => b.textContent)
  expect(chips('Einleitung')).toEqual(['{Mieter}', '{Wohnung}', '{Objekt}', '{Forderung}', '{Betrag}', '{ZahlenBis}', '{Datum}', '{Vermieter}'])
  expect(chips('Verwendungszweck')[0]).toBe('{Zweck}')
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Verwendungszweck' }), { target: { value: '{Zweck} {Mieter}' } })
  expect(dialog.textContent).toContain('Vorschau: Abrechnung 2025, EG links Erika Mustermann')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toEqual([{ url: '/api/demand-letter-texts/settlementReminder', body: { texts: { purpose: '{Zweck} {Mieter}' } } }]))
})
