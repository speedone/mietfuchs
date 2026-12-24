// @vitest-environment jsdom
// Pflichtfelder (#346, Schritt 3): Ein Feld trägt das Sternchen und `required` genau dann, wenn die Prüfung es
// verlangt. Je umgestelltes Formular: alle Pflichtfelder leeren und absenden; die Felder mit einer Meldung „… fehlt“
// sind genau die Felder mit `required`. Dazu: Kein Pflichtfeld ist beim Öffnen als ungültig markiert, und das
// Absenden zeigt unsere Sammelmeldung (es gibt kein `<form>`, dessen Prüfung des Browsers vorgreifen könnte).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { chooseAction } from '../testing/actionMenu'
import type { ReactNode } from 'react'
import type { HeatingPeriodView, HeatingPlant, Meter, Tenancy, Unit } from '../types'
import FuelCard from '../components/FuelCard'
import { noInfoView } from '../testing/heatingView'
import { periodKey } from '../../../shared/period.ts'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import HeatingSelfSetup from '../components/HeatingSelfSetup'
import { INSULATION_QUESTION } from '../heatingSelfView'
import Kosten from './Kosten'
import Zaehler from './Zaehler'
import Mietkonto from './Mietkonto'
import Stammdaten from './Stammdaten'
import { fixedToday } from '../testing/fixedToday'

// Die Testdaten nennen feste Jahre (#1257).
fixedToday('2026-12-05')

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
let sent: string[]

beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method !== 'GET') {
      sent.push(`${method} ${url}`)
      return new Response(JSON.stringify({ error: 'nein' }), { status: 400, headers: { 'content-type': 'application/json' } })
    }
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [{ id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }],
      '/api/meters': METERS,
      '/api/readings': [],
      '/api/tenancies': TENANCIES,
      '/api/payments': [],
      '/api/units': UNITS,
    }
    const body = path.startsWith('/api/rentledger/') ? LEDGER : responses[path] ?? []
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const shell = (page: ReactNode) => render(<PeriodProvider><PropertyProvider><UIProvider>{page}</UIProvider></PropertyProvider></PeriodProvider>)
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
const describedTexts = (el: Element) => (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? '')
const nameOf = (el: Element) => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent ?? el.id

/** Leert die Pflichtfelder in `scope`, sendet ab und vergleicht „fehlt“ mit `required`. */
async function requiredMatchesMissing(scope: HTMLElement, submit: () => void, expected: string[]) {
  const required = [...scope.querySelectorAll<Control>('input[required], select[required], textarea[required]')]
  expect(required.map(nameOf).sort()).toEqual([...expected].sort())
  // Beim Öffnen ist kein Pflichtfeld als ungültig markiert, auch leer nicht.
  expect(scope.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0)
  for (const el of required) fireEvent.change(el, { target: { value: '' } })
  submit()
  await screen.findByRole('alert')
  const missing = [...scope.querySelectorAll<Control>('[aria-invalid="true"]')].filter((el) => describedTexts(el).some((t) => /fehlt$/.test(t)))
  expect(missing.map(nameOf).sort()).toEqual([...expected].sort())
  expect(sent).toEqual([])
}

const dialog = () => screen.getByRole('dialog')

test('Mietverhältnis: Mieter, Wohnung, Einzug', async () => {
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/i }))
  expect(within(dialog()).getByText(/Pflichtangabe/)).toBeTruthy()
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Mieter', 'Wohnung', 'Einzug', 'Personen'])
})

test('Wohnung: Name und Wohnfläche', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: /Wohnung anlegen/i }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Name', 'Wohnfläche (m²)'])
})

test('Objekt (Seitenfenster „Objekt bearbeiten“): Bezeichnung', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'objekt')
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(within(dialog()).getByRole('button', { name: /^Speichern$/ })), ['Bezeichnung'])
})

test('Zahlung: Mietverhältnis, Datum, Betrag', async () => {
  shell(<Mietkonto />)
  const add = await screen.findByRole('button', { name: '+ Zahlung anlegen' })
  await waitFor(() => expect((add as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(add)
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Mietverhältnis', 'Datum', 'Betrag €'])
})

test('Kostenposition: Beschreibung und Betrag', async () => {
  shell(<Kosten units={UNITS} settings={null} />)
  fireEvent.click(await screen.findByRole('button', { name: /Kostenposition anlegen/i }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Beschreibung', 'Betrag €'])
})

// #490 PR 3: aus einem Beleg, dessen Name keine Kostenart nennt, ist auch die Kostenart Pflicht
test('Kostenposition aus dem Beleg ohne Kostenart im Namen: Kostenart, Beschreibung und Betrag', async () => {
  shell(<Kosten units={UNITS} settings={null} renderThumb={() => Promise.resolve('')} readReceiptText={async () => ''}
    receiptStart={{ file: '1_scan.pdf', originalName: 'scan.pdf', mimeType: 'application/pdf', propertyId: null, year: null, invoiceDate: null }} />)
  await screen.findByRole('dialog', { name: 'Kostenposition anlegen' })
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Kostenart', 'Beschreibung', 'Betrag €'])
})

test('Zähler: Name und Einheit (Kaltwasser)', async () => {
  shell(<Zaehler units={UNITS} />)
  fireEvent.click(await screen.findByRole('button', { name: /Zähler anlegen/i }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Name', 'Einheit'])
})

// #723: Beim Heizkostenverteiler sind auch Wohnung und Skala Pflicht.
test('Zähler: Name, Zuordnung und Skala (Heizkostenverteiler)', async () => {
  shell(<Zaehler units={UNITS} />)
  fireEvent.click(await screen.findByRole('button', { name: /Zähler anlegen/i }))
  fireEvent.change(screen.getByLabelText(/^Sparte/), { target: { value: 'hkv' } })
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: /^Anlegen$/ })), ['Name', 'Zuordnung (Haupt- oder Zwischenzähler)', 'Skala des Heizkostenverteilers'])
  // Die Erkennungshilfe nennt, wo die Skala steht, ohne einen Messdienst vorauszusetzen.
  expect(dialog().textContent).toContain('Montage- oder Bedienungsanleitung des Herstellers')
})

test('Ablesung: Datum und Zählerstand, mit Legende', async () => {
  shell(<Zaehler units={UNITS} />)
  fireEvent.click(await screen.findByRole('button', { name: /Ablesungen \(0\)/i }))
  fireEvent.click(screen.getByRole('button', { name: '+ Ablesung anlegen' }))
  expect(dialog().textContent).toContain('* Pflichtangabe')
  await requiredMatchesMissing(dialog(), () => fireEvent.click(within(dialog()).getByRole('button', { name: /^Anlegen$/ })), ['Datum', 'Zählerstand (m³)'])
})

test('eigene Heizkostenabrechnung: Warmwasser, Wärmeschutz, beide Anteile', async () => {
  const plant = { id: 'hp', energy: 'gas', hotWater: 'combined', capture: null, areaBasisHeat: 'area' } as HeatingPlant
  render(<UIProvider><HeatingSelfSetup plant={plant} period="2025-01" onDone={() => {}} onCancel={() => {}} /></UIProvider>)
  await requiredMatchesMissing(dialog(), () => fireEvent.click(screen.getByRole('button', { name: 'Speichern' })),
    ['Bereitet diese Heizung auch das Warmwasser?', `${INSULATION_QUESTION} (Pflichtanteil)`, 'Heizung in %', 'Warmwasser in %'])
})

// #346 Schritt 7: die Formulare, die aus Karten und Zeilen ins Seitenfenster gewandert sind.
test('Mieterwechsel: Auszugsdatum, Mieter, Einzug und Personen', async () => {
  shell(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} />)
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }), 'Mieterwechsel')
  await screen.findByRole('dialog', { name: /^Mieterwechsel/ })
  expect(dialog().textContent).toContain('* Pflichtangabe')
  await requiredMatchesMissing(dialog(), () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Speichern' })), ['Auszugsdatum (letzter Miettag)', 'Mieter', 'Einzug', 'Personen'])
})

const fuelView: HeatingPeriodView = {
  plantId: 'hp', period: periodKey('2025-05'), label: '2025/2026', from: '2025-05-01', to: '2026-04-30', short: false, closed: false,
  ...noInfoView(), hotWater: { dhwMethod: null, dhwUnmeasurable: null, dhwHeatKwh: null, totalHeatKwh: null, dhwVolumeM3: null, dhwTempC: null }, hotWaterBasis: { volumeFromMetersM3: null, volumeMissing: null, running: null, suppliedAreaM2: 0 }, co2: null, stock: null,
  items: [],
}

test('Lieferung (Rechnung): Beginn und Ende des Rechnungszeitraums', async () => {
  render(<UIProvider><FuelCard plant={{ id: 'hp', method: 'manual', energy: 'gas' }} view={fuelView} deliveries={[]} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: '+ Lieferung anlegen' }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Anlegen' })), ['Rechnungszeitraum von', 'bis'])
})

test('Lieferung (Vorrat): Lieferdatum, Menge und Einheit', async () => {
  render(<UIProvider><FuelCard plant={{ id: 'hp', method: 'manual', energy: 'oil' }} view={fuelView} deliveries={[]} onSaved={() => {}} /></UIProvider>)
  fireEvent.click(screen.getByRole('button', { name: '+ Lieferung anlegen' }))
  await requiredMatchesMissing(dialog(), () => fireEvent.click(within(dialog()).getByRole('button', { name: 'Anlegen' })), ['Lieferdatum', 'Menge', 'Einheit der Menge'])
})
