// @vitest-environment jsdom
// #889 „Konfuse MwSt-Angaben“: Wer mit Option zur Umsatzsteuer vermietet, soll am Betrag lesen, dass er brutto gemeint ist,
// in der Liste die enthaltene Steuer sehen und am Feld den Weg zum Nachtragen finden. Wer ohne Option vermietet, merkt
// nichts davon.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { CostItem, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { calendarPeriod } from '../../../shared/period.ts'
import { PropertyProvider } from '../property'
import Kosten from './Kosten'

vi.setConfig({ testTimeout: 30000 })

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'Laden', areaM2: 120, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'Büro', areaM2: 80, participates: true },
]
const tenancy = (vat: boolean): Tenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Laden GmbH', persons: 0, personHistory: [], start: '2015-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [],
  ...(vat ? { vat: [{ from: '2015-01', treatment: 'opted', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null }] } : {}),
})
// Die Seite öffnet im Vorjahr (`previousPeriod`).
const PERIOD = calendarPeriod(new Date().getFullYear() - 1)
const item = (id: string, over: Partial<CostItem> = {}): CostItem => ({
  id, propertyId: 'objekt-1', period: PERIOD, category: 'Hauswart', description: `Position ${id}`, amountCents: 238000, key: 'area', ...over,
})

let costItems: CostItem[] = []
beforeEach(() => {
  costItems = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET') !== 'GET') return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } })
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Geschäftshaus', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/costItems': costItems,
    }
    return new Response(JSON.stringify(responses[url.split('?')[0] ?? url] ?? []), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const open = async (vat: boolean) => {
  render(<PeriodProvider><PropertyProvider><Kosten units={UNITS} settings={null} tenancies={[tenancy(vat)]} /></PropertyProvider></PeriodProvider>)
  await waitFor(() => expect(screen.getByRole('button', { name: /Kostenposition anlegen/i })).toBeTruthy())
}
const openForm = async (vat: boolean) => {
  await open(vat)
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/i }))
  return screen.getByRole('textbox', { name: 'Betrag €' })
}
const hintOf = (input: HTMLElement): string => {
  const ids = (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
  return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ')
}
const vatLines = () => [...document.querySelectorAll('td[data-label="Betrag"] .muted')].map((e) => e.textContent ?? '').filter((t) => t.includes('Umsatzsteuer'))

test('#889: ohne Mietverhältnis mit Umsatzsteuer bleibt der Hinweis am Betrag wörtlich wie bisher', async () => {
  const betrag = await openForm(false)
  expect(hintOf(betrag)).toBe('Eine Gutschrift mit Minus eintragen, z. B. -54,00.')
  expect(screen.queryByText(/Darin enthaltene Umsatzsteuer/)).toBeNull()
})

test('#889: mit dem Feld „Umsatzsteuer“ sagt der Hinweis am Betrag, dass er brutto ist, und behält die Gutschrift', async () => {
  const betrag = await openForm(true)
  expect(screen.getAllByText(/Darin enthaltene Umsatzsteuer/).length).toBeGreaterThan(0)
  const hint = hintOf(betrag)
  expect(hint).toMatch(/brutto/i)
  expect(hint).toMatch(/rechnet Mietfuchs .*heraus/)
  // Durchsicht M1: Ein Beleg ohne Umsatzsteuer (Kleinunternehmer, Grundsteuer) bekommt keine aufgeschlagen.
  expect(hint).toMatch(/Weist er keine aus.*wie er dasteht/)
  expect(hint).not.toMatch(/also mit Umsatzsteuer\./)
  // Durchsicht S1: Ein Teil einer aufgeteilten Rechnung ist nicht der Betrag auf dem Beleg.
  expect(hint).not.toMatch(/wie auf dem Beleg/)
  expect(hint).toMatch(/Eine Gutschrift mit Minus eintragen, z\. B\. -54,00\./)
})

test('#889: die Liste nennt unter dem Betrag die enthaltene Umsatzsteuer, nicht bei „keine“ oder ohne Angabe', async () => {
  costItems = [item('a', { inputVatCents: 38000 }), item('b', { inputVatCents: 0 }), item('c'), item('d', { inputVatCents: null })]
  await open(true)
  await waitFor(() => expect(screen.getByText('Position a')).toBeTruthy())
  expect(vatLines()).toHaveLength(1)
  expect(vatLines()[0]?.replace(/\s/g, ' ')).toBe('darin Umsatzsteuer: 380,00 €')
})

test('#889: ohne Umsatzsteuer im Objekt keine Zeile zur Steuer in der Liste', async () => {
  costItems = [item('a')]
  await open(false)
  await waitFor(() => expect(screen.getByText('Position a')).toBeTruthy())
  expect(vatLines()).toHaveLength(0)
})

test('#889: am Feld „Umsatzsteuer“ steht der Weg zum Nachtragen, solange Positionen ohne Angabe da sind', async () => {
  costItems = [item('a')]
  await open(true)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Umsatzsteuer nachtragen …' })).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/i }))
  expect(screen.getByText(/Positionen ohne Angabe ergänzen Sie gesammelt über „Umsatzsteuer nachtragen …“/)).toBeTruthy()
})

test('#889: tragen alle Positionen eine Angabe, fehlt der Satz zum Nachtragen', async () => {
  costItems = [item('a', { inputVatCents: 0 })]
  await open(true)
  await waitFor(() => expect(screen.getByText('Position a')).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: /Kostenposition anlegen/i }))
  expect(screen.getAllByText(/Darin enthaltene Umsatzsteuer/).length).toBeGreaterThan(0)
  expect(screen.queryByText(/ergänzen Sie gesammelt/)).toBeNull()
})
