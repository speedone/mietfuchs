// @vitest-environment jsdom
// Ergebnis der abgeschlossenen Abrechnung als offener Posten im Mietkonto (#763): die Karte mit Stand, auch für den
// ausgezogenen Mieter, „Zahlung anlegen“ mit dem offenen Rest und die Zahlungserinnerung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { periodKey } from '../../../shared/period.ts'
import type { RentLedger, SettlementClaims, Tenancy, Unit } from '../types'
import { PeriodProvider, useSwitchCalendarYear } from '../period'
import { holdingFetch, type Held } from '../testing/heldFetch'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Mietkonto from './Mietkonto'

const YEAR = new Date().getFullYear() - 1
const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG rechts', areaM2: 80, participates: true }]
const TENANCIES: Tenancy[] = [{
  id: 't0', unitId: 'u1', tenantName: 'Jonas Hartmann', persons: 1, personHistory: [], start: '2015-01-01', end: `${YEAR - 1}-06-30`,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2015-01', monthlyCents: 50000 }],
}]
const LEDGER: RentLedger = { year: YEAR, rows: [], carriedOnly: [], settlementOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
const CLAIMS: SettlementClaims = {
  claims: [{
    key: 'k1', designation: `objekt:objekt-1|${YEAR - 1}-01`, tenancyId: 't0', tenantName: 'Jonas Hartmann', unitName: 'EG rechts', tenancyEnd: `${YEAR - 1}-06-30`, label: `Abrechnung ${YEAR - 1}`,
    source: { kind: 'property', propertyId: 'objekt-1', period: periodKey(`${YEAR - 1}-01`) }, periodTo: `${YEAR - 1}-12-31`,
    sentAt: `${YEAR}-02-20`, closedOn: `${YEAR}-02-18`, dueCents: 30000, openCents: 20000, payments: [{ paymentId: 'p1', date: `${YEAR}-03-10`, cents: 10000 }],
  }],
  unassigned: [],
  staleDesignations: [],
}

let claims: unknown
let settingsBody: unknown
let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  claims = CLAIMS
  settingsBody = { landlordName: 'Klaus Wegener', iban: 'DE02120300000000202051', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' }
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method, body: JSON.parse(String(init?.body ?? 'null')) })
      return new Response(JSON.stringify({ id: 'neu' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: 'Lindenweg 12, 12345 Musterstadt', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/tenancies': TENANCIES,
      '/api/payments': [],
      '/api/units': UNITS,
      '/api/settlement-claims': claims,
      '/api/settings': settingsBody,
      '/api/letter-design': { installation: null, property: null },
    }
    const body = path.startsWith('/api/rentledger/') ? LEDGER : path.startsWith('/api/demand-letter-texts/') ? { defaults: {}, installation: {}, property: {} } : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = () => render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
const plain = (s: string | null | undefined) => (s ?? '').replace(/ | /g, ' ')

test('#763: der ausgezogene Mieter steht mit seiner Nachzahlung im Folgejahr, mit Stand und vorbelegter Zahlung', async () => {
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  const text = plain(table.textContent)
  expect(text).toContain('Jonas Hartmann')
  expect(text).toContain('Nachzahlung 300,00 €')
  expect(text).toContain('200,00 € offen')
  expect(text).toContain(`ausgezogen am 30.06.${YEAR - 1}`)
  fireEvent.click(within(table).getByRole('button', { name: /Zahlung anlegen/ }))
  const amount = await screen.findByLabelText(/Betrag/)
  expect((amount as HTMLInputElement).value).toBe('200,00')
  const art = screen.getByLabelText(/^Art$/) as HTMLSelectElement
  expect(art.options[art.selectedIndex]?.textContent).toBe('Nachzahlung oder Guthaben aus der Abrechnung')
  const who = screen.getByLabelText(/Mietverhältnis/) as HTMLSelectElement
  expect(who.options[who.selectedIndex]?.textContent).toContain('Jonas Hartmann')
})

// Bedienwege (#991): Cockpit und Abrechnung springen zur Karte der Posten; sie bekommt Hervorhebung und Fokus.
test('ein Sprung auf „settlementClaims“ hebt die Karte der Posten hervor und setzt den Fokus auf ihre Überschrift', async () => {
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'section', section: 'settlementClaims' }} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>)
  await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Nachzahlungen und Guthaben aus Abrechnungen'))
  expect(document.querySelector('[data-jump="settlementClaims"]')?.classList.contains('focus-target')).toBe(true)
  expect(done).toHaveBeenCalled()
})

// #1099 S1: Die Kachel der Berichte springt auch ohne Posten im Jahr; die Karte steht dann mit einem Satz da.
test('#1099: ein Sprung auf „settlementClaims“ ohne Posten im Jahr zeigt die Karte mit Satz und hebt sie hervor', async () => {
  claims = { claims: [], unassigned: [], staleDesignations: [] }
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'section', section: 'settlementClaims' }} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>)
  expect(await screen.findByText(`Im Jahr ${YEAR} keine offenen Posten aus abgeschlossenen Abrechnungen.`)).toBeTruthy()
  await waitFor(() => expect(document.querySelector('[data-jump="settlementClaims"]')?.classList.contains('focus-target')).toBe(true))
  expect(done).toHaveBeenCalled()
})

// #1099 C1: Lassen sich die Posten nicht laden, bleibt der Sprung nicht hängen; die Karte nennt den Grund.
test('#1099: scheitert das Laden der Posten, wird der Sprung verbraucht und die Karte sagt es', async () => {
  const base = globalThis.fetch as (url: string, init?: RequestInit) => Promise<Response>
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((url.split('?')[0] ?? url) === '/api/settlement-claims') return new Response(JSON.stringify({ error: 'kaputt' }), { status: 500, headers: { 'content-type': 'application/json' } })
    return base(url, init)
  })
  const done = vi.fn()
  render(<PeriodProvider><PropertyProvider><UIProvider><Mietkonto focus={{ kind: 'section', section: 'settlementClaims' }} onFocusDone={done} /></UIProvider></PropertyProvider></PeriodProvider>)
  expect(await screen.findByText(/Posten aus abgeschlossenen Abrechnungen ließen sich nicht laden/)).toBeTruthy()
  await waitFor(() => expect(done).toHaveBeenCalled())
})

test('#763: Zahlungserinnerung im Seitenfenster mit Vorschau; der Tag muss nach heute liegen', async () => {
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  fireEvent.click(within(table).getByRole('button', { name: /Zahlungserinnerung/ }))
  const preview = await screen.findByRole('region', { name: 'Vorschau' })
  await waitFor(() => expect(plain(preview.textContent)).toContain('Offen sind damit noch 200,00 €.'))
  expect(plain(preview.textContent)).toContain('DE02 1203 0000 0000 2020 51')
  const day = screen.getByLabelText(/Bitte zahlen bis/) as HTMLInputElement
  fireEvent.change(day, { target: { value: '2000-01-01' } })
  fireEvent.click(screen.getByRole('button', { name: 'Drucken' }))
  expect(await screen.findAllByText(/Der Tag muss nach heute liegen/)).not.toHaveLength(0)
  expect(sent).toEqual([])
})

test('#763: ohne Posten keine Karte', async () => {
  claims = { claims: [], unassigned: [], staleDesignations: [] }
  shell()
  await screen.findByRole('heading', { name: /Zahlungseingänge/ })
  expect(screen.queryByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })).toBeNull()
})

test('#763 M1: „Zahlung anlegen“ in der Zeile bestimmt die Abrechnung; die Auswahl zeigt sie, gesendet wird sie', async () => {
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  fireEvent.click(within(table).getByRole('button', { name: /Zahlung anlegen/ }))
  const select = await screen.findByLabelText(/Für Abrechnung/) as HTMLSelectElement
  expect(select.value).toBe(`objekt:objekt-1|${YEAR - 1}-01`)
  expect(plain(select.options[select.selectedIndex]?.textContent)).toBe(`Abrechnung ${YEAR - 1} (offen 200,00 €)`)
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((x) => x.method === 'POST')).toBe(true))
  expect(sent.find((x) => x.method === 'POST')?.body).toMatchObject({ kind: 'settlement', amountCents: 20000, designatedSettlement: `objekt:objekt-1|${YEAR - 1}-01` })
})

test('#763 K3: ohne IBAN warnt das Fenster der Erinnerung und nennt den Weg; der Brief nennt kein Konto', async () => {
  settingsBody = { landlordName: 'Klaus Wegener', iban: '', paymentDeadlineDays: 30, landlordAddress: '', landlordContact: '' }
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  fireEvent.click(within(table).getByRole('button', { name: /Zahlungserinnerung/ }))
  const preview = await screen.findByRole('region', { name: 'Vorschau' })
  await waitFor(() => expect(plain(preview.textContent)).toContain('Offen sind damit noch 200,00 €.'))
  expect(plain(preview.textContent)).not.toContain('auf das Konto')
  expect(screen.getByText(/IBAN für Nachzahlungen/)).toBeTruthy()
})

// #758 mit #763: Wechselt das Kalenderjahr, während das neue Mietkonto lädt, zeigt die Karte weiter die Posten des GELADENEN
// Jahres und ist nicht bedienbar; „Zahlung anlegen“, „Zahlung vom … bearbeiten …“ und „Zahlungserinnerung drucken …“ sind gesperrt.
test('#763/#758: solange das gewählte Jahr lädt, ist die Karte der Abrechnungen nicht bedienbar', async () => {
  const base = globalThis.fetch as (url: string, init?: RequestInit) => Promise<Response>
  const held: Held[] = []
  const pay = { id: 'p1', tenancyId: 't0', date: `${YEAR}-03-10`, amountCents: 10000, kind: 'settlement', designatedSettlement: `objekt:objekt-1|${YEAR - 1}-01` }
  vi.stubGlobal('fetch', holdingFetch(async (url, init) => {
    if ((url.split('?')[0] ?? url) === '/api/payments' && (init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify([pay]), { status: 200, headers: { 'content-type': 'application/json' } })
    return base(url, init)
  }, (path) => path === `/api/rentledger/${YEAR - 2}`, held))
  function Back() {
    const switchYear = useSwitchCalendarYear()
    return <button type="button" onClick={() => void switchYear(YEAR - 2)}>Jahr zurück</button>
  }
  render(<PeriodProvider><PropertyProvider><UIProvider><Back /><Mietkonto /></UIProvider></PropertyProvider></PeriodProvider>)
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  const buttons = () => [/Zahlung anlegen/, /Zahlung vom .* bearbeiten/, /Zahlungserinnerung/].map((name) => within(table).getByRole('button', { name }) as HTMLButtonElement)
  await waitFor(() => expect(buttons().every((b) => !b.disabled)).toBe(true))
  fireEvent.click(screen.getByRole('button', { name: 'Jahr zurück' }))
  await waitFor(() => expect(held).toHaveLength(1))
  // Die Karte bleibt mit den Posten des gezeigten Jahres stehen, aber gesperrt
  expect(table.closest('[inert]')).toBeTruthy()
  expect(buttons().every((b) => b.disabled)).toBe(true)
  fireEvent.click(buttons()[0] as HTMLButtonElement)
  expect(screen.queryByRole('dialog')).toBeNull()
  // Im Jahr davor gibt es den Posten noch nicht: Nach der Antwort ist die Karte weg
  await act(async () => { held[0]?.release({ ...LEDGER, year: YEAR - 2 }) })
  await waitFor(() => expect(screen.queryByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })).toBeNull())
})

test('#790 achte Durchsicht: Ausgleich ist Anzeige, kein Knopf zum Verrechnen und keine Auszahlung', async () => {
  const base = CLAIMS.claims[0] ?? expect.fail('Posten fehlt')
  claims = { ...CLAIMS, claims: [{ ...base, dueCents: 20000, openCents: -10000, laterPrepaymentCents: 10000, rentArrearsOffsetCents: 10000 }] }
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  expect(within(table).queryByRole('button', { name: /verrechnen/i })).toBeNull()
  expect(within(table).queryByRole('button', { name: /Zahlung anlegen/ })).toBeNull()
  expect(plain(table.textContent)).toContain('gleicht Rückstand aus')
})

// Durchsicht des Zweigs, B2: Eine zugeordnete Zahlung zählt ganz. Eine Auszahlung, der Abrechnung mit offener Nachzahlung
// zugeordnet, fragt vorher; abgebrochen wird nichts gesendet, bestätigt wird gespeichert.
test('B2: Auszahlung gegen die offene Nachzahlung fragt vor dem Speichern', async () => {
  shell()
  const table = await screen.findByRole('table', { name: 'Nachzahlungen und Guthaben aus Abrechnungen' })
  fireEvent.click(within(table).getByRole('button', { name: /Zahlung anlegen/ }))
  const amount = await screen.findByLabelText(/Betrag/)
  fireEvent.change(amount, { target: { value: '-50,00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  const dialog = (await screen.findByText(/schuldet Jonas Hartmann Ihnen noch 200,00/)).closest('.dialog')
  if (!(dialog instanceof HTMLElement)) return expect.fail('keine Rückfrage')
  expect(plain(dialog.textContent)).toContain('Zahlung dieser Abrechnung zuordnen?')
  fireEvent.click(within(dialog).getByRole('button', { name: /^Abbrechen$/i }))
  await waitFor(() => expect(screen.queryByText(/schuldet Jonas Hartmann Ihnen noch 200,00/)).toBeNull())
  expect(sent).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Anlegen' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem zuordnen' }))
  await waitFor(() => expect(sent.find((x) => x.method === 'POST')?.body).toMatchObject({ amountCents: -5000, designatedSettlement: `objekt:objekt-1|${YEAR - 1}-01` }))
})

// Zweite Durchsicht, 5 und 8: Ändert sich nur der Betrag einer schon zugeordneten Zahlung, fragt das Mietkonto ebenso;
// 400 € statt 100 € bei einer Nachzahlung von 300 € (davon 200 € offen) gehen über das Offene hinaus.
test('Zweite Durchsicht 5: neuer Betrag einer zugeordneten Zahlung über dem Offenen fragt vor dem Speichern', async () => {
  const designation = `objekt:objekt-1|${YEAR - 1}-01`
  const base = globalThis.fetch as (url: string, init?: RequestInit) => Promise<Response>
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if ((url.split('?')[0] ?? url) === '/api/payments' && (init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify([{ id: 'p1', tenancyId: 't0', date: `${YEAR}-03-10`, amountCents: 10000, kind: 'settlement', designatedSettlement: designation }]), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return base(url, init)
  })
  shell()
  fireEvent.click(await screen.findByRole('button', { name: `Zahlung vom 10.03.${YEAR} bearbeiten` }))
  const amount = await screen.findByLabelText(/Betrag/)
  fireEvent.change(amount, { target: { value: '400,00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(plain((await screen.findByText(/schuldet Jonas Hartmann Ihnen noch 300,00/)).textContent)).toContain('danach schulden Sie Jonas Hartmann 100,00 €')
  fireEvent.click(await screen.findByRole('button', { name: 'Trotzdem zuordnen' }))
  await waitFor(() => expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ amountCents: 40000 }))
})
