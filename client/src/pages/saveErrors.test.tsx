// @vitest-environment jsdom
// Fehler beim Speichern gehören in die Oberfläche (#146). Lehnt der Server ab, etwa mit 400
// wegen eines Verweises in ein anderes Objekt oder mit 503 bei gesperrter Datenbank, stand der
// Satz des Servers bisher nur in der Konsole: Der Dialog blieb offen, und nichts geschah.
// Jeder Test hier lässt den Server ablehnen und verlangt, dass seine Meldung zu sehen ist und
// der Dialog offen bleibt, damit die Eingaben nicht verloren sind.
import { calendarPeriod } from '../../../shared/period.ts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { Meter, Tenancy, Unit } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Kosten from './Kosten'
import Zaehler from './Zaehler'
import Mietkonto from './Mietkonto'
import { deleteInDrawer } from '../testing/deleteInDrawer'
import { chooseAction } from '../testing/actionMenu'
import Stammdaten from './Stammdaten'
import { fixedToday } from '../testing/fixedToday'

// Die Testdaten nennen feste Jahre (#1257).
fixedToday('2026-12-05')

const MSG = 'Die Kostenposition gehört zu Objekt A. Bitte wählen Sie eine Wohnung desselben Objekts.'

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }]
const METERS: Meter[] = [{ id: 'm1', propertyId: 'objekt-1', name: 'Wasser EG', unitId: 'u1', type: 'kaltwasser', unit: 'm³' }]
const TENANCIES: Tenancy[] = [
  { id: 't1', unitId: 'u1', tenantName: 'Müller', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
]
const LEDGER = {
  year: 2025,
  rows: [{ tenancyId: 't1', tenantName: 'Müller', unitName: 'EG', months: [], sollYearCents: 0, paidYearCents: 0, balanceCents: 0 }],
  totals: { sollCents: 0, paidCents: 0, openCents: 0 },
}

let sent: { url: string; method: string }[]

beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push({ url, method })
      return new Response(JSON.stringify({ error: MSG }), { status: 400, headers: { 'content-type': 'application/json' } })
    }
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/meters': METERS,
      '/api/readings': [],
      '/api/tenancies': TENANCIES,
      '/api/payments': [],
    }
    const body = path.startsWith('/api/rentledger/') ? LEDGER : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = (page: ReactNode) =>
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>{page}</UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )

const expectShownInDialog = async () => {
  await waitFor(() => expect(screen.getByText(MSG)).toBeTruthy())
  expect(screen.getByText(MSG).closest('dialog')).not.toBeNull()
}

test('Kosten: die Ablehnung des Servers steht im Dialog', async () => {
  shell(<Kosten units={UNITS} settings={null} />)
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: 'Wasser' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '100,00' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await expectShownInDialog()
})

test('Zähler: die Ablehnung des Servers steht im Dialog', async () => {
  shell(<Zaehler units={UNITS} />)
  fireEvent.click(await screen.findByRole('button', { name: /Zähler anlegen/i }))
  fireEvent.change(screen.getByLabelText(/^Name/i), { target: { value: 'Hauptwasser' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await expectShownInDialog()
})

test('Zähler: die Ablehnung einer Ablesung ist zu sehen', async () => {
  shell(<Zaehler units={UNITS} />)
  fireEvent.click(await screen.findByRole('button', { name: /Ablesungen \(0\)/i }))
  fireEvent.click(screen.getByRole('button', { name: '+ Ablesung anlegen' }))
  fireEvent.change(screen.getByLabelText(/^Datum/i), { target: { value: '2025-12-31' } })
  fireEvent.change(screen.getByLabelText(/^Zählerstand/i), { target: { value: '123' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  // Die Ablehnung steht im Seitenfenster, das offen bleibt (#146).
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: /Ablesung anlegen/ })).getByText(MSG)).toBeTruthy())
})

test('Mietkonto: die Ablehnung einer Zahlung steht im Dialog', async () => {
  shell(<Mietkonto />)
  const add = await screen.findByRole('button', { name: '+ Zahlung anlegen' })
  await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(add)
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '11,11' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await expectShownInDialog()
})

test('Stammdaten: die Ablehnung einer Wohnung steht im Dialog', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Wohnung anlegen/i }))
  fireEvent.change(screen.getByLabelText(/^Name/i), { target: { value: 'DG' } })
  fireEvent.change(screen.getByLabelText(/^Wohnfläche/i), { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await expectShownInDialog()
})

test('Stammdaten: die Ablehnung eines Mietverhältnisses steht im Dialog', async () => {
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/i }))
  fireEvent.change(screen.getByLabelText('Mieter'), { target: { value: 'Schmidt' } })
  fireEvent.change(screen.getByLabelText(/^Einzug/i), { target: { value: '2025-01-01' } })
  // #761: Personen ohne Vorbelegung
  fireEvent.change(screen.getByLabelText(/^Personen(?!zahl)/), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  // Müller wohnt seit 2020 in derselben Wohnung (#204): erst die Rückfrage, dann geht es zum Server.
  fireEvent.click(await screen.findByRole('button', { name: /^Trotzdem speichern$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  await expectShownInDialog()
})

test('Stammdaten: überschneidet sich das neue Mietverhältnis, fragt die Seite nach; „Abbrechen“ speichert nichts (#204)', async () => {
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/i }))
  fireEvent.change(screen.getByLabelText('Mieter'), { target: { value: 'Schmidt' } })
  fireEvent.change(screen.getByLabelText(/^Einzug/i), { target: { value: '2025-01-01' } })
  // #761: Personen ohne Vorbelegung
  fireEvent.change(screen.getByLabelText(/^Personen(?!zahl)/), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  expect(await screen.findByText(/überschneidet sich in derselben Wohnung mit „Müller“ ab dem 01\.01\.2025/)).toBeTruthy()
  const frage = screen.getByRole('heading', { name: 'Mietverhältnisse überschneiden sich' }).closest('.dialog')
  if (!(frage instanceof HTMLElement)) return expect.fail('keine Rückfrage')
  fireEvent.click(within(frage).getByRole('button', { name: /^Abbrechen$/i }))
  await waitFor(() => expect(screen.queryByText(/überschneidet sich/)).toBeNull())
  expect(sent).toHaveLength(0)
})

test('Kosten: die Ablehnung beim Löschen ist zu sehen', async () => {
  const item = { id: 'c1', propertyId: 'objekt-1', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'units' }
  const base = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    (init?.method ?? 'GET') === 'GET' && url.startsWith('/api/costItems')
      ? new Response(JSON.stringify([item]), { status: 200, headers: { 'content-type': 'application/json' } })
      : base(url, init))
  shell(<Kosten units={UNITS} settings={null} />)
  fireEvent.click(await screen.findByRole('button', { name: /^Kostenposition bearbeiten/i }))
  const drawer = await screen.findByRole('dialog', { name: 'Kostenposition bearbeiten' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Löschen$/i }))
  await waitFor(() => expect(sent).toHaveLength(1))
  // Im Fenster gelöscht: die Ablehnung steht in seiner Sammelmeldung, das Fenster bleibt offen
  await waitFor(() => expect(within(drawer).getByText(MSG)).toBeTruthy())
})

// Alte Meldungen (#146): Eine Meldung gehört zu dem Vorgang, der sie ausgelöst hat. Wer danach ein
// Formular öffnet oder schließt, soll sie nicht mehr an der falschen Stelle lesen.
// Gelöscht wird im Fenster „Wohnung bearbeiten“ (Rückmeldung zu #991): die Ablehnung steht dort; einmal geschlossen, steht
// sie im neu geöffneten Fenster nicht mehr.
test('Stammdaten: ein Löschfehler steht im Fenster und nach dem Schließen nicht mehr im neu geöffneten', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  const edit = (await screen.findAllByRole('button', { name: /^Wohnung bearbeiten/ }))[0] as HTMLElement
  const drawer = await deleteInDrawer(edit, 'Wohnung bearbeiten')
  fireEvent.click(await screen.findByRole('button', { name: /^Löschen$/i }))
  expect(await within(drawer).findByText(MSG)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(edit)
  await within(await screen.findByRole('dialog')).findByRole('button', { name: /^Speichern$/i })
  expect(within(screen.getByRole('dialog')).queryByText(MSG)).toBeNull()
})

test('Stammdaten: ein Fehler im Formular steht nach „Abbrechen“ nicht oben auf der Seite', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Wohnung anlegen/i }))
  fireEvent.change(screen.getByLabelText(/^Name/i), { target: { value: 'DG' } })
  fireEvent.change(screen.getByLabelText(/^Wohnfläche/i), { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await expectShownInDialog()
  fireEvent.click(screen.getByRole('button', { name: /^Abbrechen$/i }))
  // Mit Eingaben fragt das Seitenfenster (#346, Schritt 2)
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByText(MSG)).toBeNull()
})

// Gelöscht wird im Fenster „Zähler bearbeiten“ (Rückmeldung zu #991): die Ablehnung steht dort, nach dem Schließen nicht mehr
test('Zähler: ein Löschfehler steht im Fenster und nach dem Schließen nicht mehr im neu geöffneten', async () => {
  shell(<Zaehler units={UNITS} />)
  const edit = await screen.findByRole('button', { name: /^Zähler bearbeiten/i })
  const drawer = await deleteInDrawer(edit, 'Zähler bearbeiten')
  fireEvent.click(await screen.findByRole('button', { name: /^Löschen$/i }))
  expect(await within(drawer).findByText(MSG)).toBeTruthy()
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(edit)
  await within(await screen.findByRole('dialog')).findByRole('button', { name: /^Speichern$/i })
  expect(within(screen.getByRole('dialog')).queryByText(MSG)).toBeNull()
})

test('Mietkonto: ein Fehler im Formular steht nach „Abbrechen“ nicht oben auf der Seite', async () => {
  shell(<Mietkonto />)
  const add = await screen.findByRole('button', { name: '+ Zahlung anlegen' })
  await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(add)
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '11,11' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await expectShownInDialog()
  fireEvent.click(screen.getByRole('button', { name: /^Abbrechen$/i }))
  // Mit Eingaben fragt das Seitenfenster (#346, Schritt 2)
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByText(MSG)).toBeNull()
})

// #346, Schritt 3 (UI-Durchsicht M5): Statt „Bitte Mieter, Wohnung und Einzugsdatum prüfen.“ steht jede fehlende
// Angabe an ihrem Feld und als Zeile der Sammelmeldung im Fuß des Fensters; ihr Link führt zum Feld.
test('Stammdaten: ein leeres Mietverhältnis nennt Mieter und Einzug je am Feld und in der Sammelmeldung', async () => {
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/i }))
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  const alert = await screen.findByRole('alert')
  expect(alert.closest('footer')).not.toBeNull()
  expect(alert.textContent).toMatch(/Bitte prüfen Sie 3 Angaben/)
  // #761: Personen sind Pflicht und ohne Vorbelegung
  expect(within(alert).getAllByRole('link').map((l) => l.textContent?.split(':')[0])).toEqual(['Mieter', 'Einzug', 'Personen'])
  expect(screen.getByLabelText('Mieter').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByLabelText('Einzug').getAttribute('aria-invalid')).toBe('true')
  fireEvent.click(within(alert).getByRole('link', { name: /^Einzug/ }))
  expect(document.activeElement).toBe(screen.getByLabelText('Einzug'))
  expect(sent).toEqual([])
})

test('Mietkonto: eine leere Zahlung nennt jedes fehlende Feld, nicht einen Sammelsatz', async () => {
  shell(<Mietkonto />)
  const add = await screen.findByRole('button', { name: '+ Zahlung anlegen' })
  await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(add)
  fireEvent.change(screen.getByLabelText('Datum'), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toMatch(/Bitte prüfen Sie 2 Angaben/)
  expect(screen.getByLabelText('Datum').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByLabelText(/^Betrag/i).getAttribute('aria-invalid')).toBe('true')
  expect(screen.queryByText('Bitte Mietverhältnis, Datum und einen Betrag angeben.')).toBeNull()
  expect(sent).toEqual([])
})

// H3: Eine Aktion ohne Formular meldet ihren Fehler als Mitteilung, nicht oben auf der Seite.
// Gelöscht wird im Fenster „Zahlung bearbeiten“ (Rückmeldung zu #991): die Ablehnung steht in seiner Sammelmeldung, nicht oben
test('Mietkonto: ein abgelehntes Löschen steht im Fenster, kein Kasten oben auf der Seite', async () => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') return new Response(JSON.stringify({ error: MSG }), { status: 400, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    const body = path.startsWith('/api/rentledger/') ? LEDGER
      : path === '/api/tenancies' ? TENANCIES
        : path === '/api/payments' ? [{ id: 'p1', tenancyId: 't1', date: `${2025}-03-01`, amountCents: 50000, kind: 'rent' }]
          : path === '/api/properties' ? [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }] : []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  shell(<Mietkonto />)
  fireEvent.click(await screen.findByRole('button', { name: /^Zahlung vom .+ bearbeiten$/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Zahlung bearbeiten' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(await screen.findByRole('button', { name: /^Löschen$/i }))
  expect(await within(drawer).findByText(MSG)).toBeTruthy()
  expect(document.querySelector('main .error')).toBeNull()
})

// Durchsicht zu #346 Schritt 3, S1: Ein Betrag, der keine Zahl ist, stand ohne Feld in der Sammelmeldung.
test('Kosten: ein ungültiger Betrag steht am Feld, mit Link aus der Sammelmeldung', async () => {
  shell(<Kosten units={UNITS} settings={null} />)
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: 'Wasser' } })
  const amount = screen.getByLabelText(/^Betrag/i)
  fireEvent.change(amount, { target: { value: 'abc' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  const alert = await screen.findByRole('alert')
  expect(amount.getAttribute('aria-invalid')).toBe('true')
  fireEvent.click(within(alert).getByRole('link', { name: /^Betrag/ }))
  expect(document.activeElement).toBe(amount)
  expect(sent).toEqual([])
})

test('Kosten: ein Fehler im Formular steht nach „Abbrechen“ nicht oben auf der Seite', async () => {
  shell(<Kosten units={UNITS} settings={null} />)
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  fireEvent.change(screen.getByLabelText(/Beschreibung/i), { target: { value: 'Wasser' } })
  fireEvent.change(screen.getByLabelText(/^Betrag/i), { target: { value: '100,00' } })
  fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/i }))
  await expectShownInDialog()
  fireEvent.click(screen.getByRole('button', { name: /^Abbrechen$/i }))
  // Mit Eingaben fragt das Seitenfenster (#346, Schritt 2)
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByText(MSG)).toBeNull()
})
