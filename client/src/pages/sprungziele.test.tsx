// @vitest-environment jsdom
// Sprungziele (#554): Ein Knopf in Leerzustand, Checkliste oder Hinweis führt an die Stelle, nicht nur auf die Seite.
// „Anlegen“ öffnet auf der Zielseite dasselbe Formular wie ihr eigener Knopf, mit dem Fokus im ersten Feld; „Prüfen“
// und „Beheben“ holen die betroffene Karte ins Bild, heben sie hervor (`.focus-target`) und setzen den Fokus auf ihre
// Überschrift oder das Feld. Danach meldet die Seite das Ziel als erledigt, damit ein späterer Besuch nichts aufklappt.
import { calendarPeriod, calendarYearPeriod, settlementPeriod } from '../../../shared/period.ts'
import { afterEach, assert, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import type { CostItem, Meter, Property, Settings, Settlement, Tenancy, Unit, UpdateStatus } from '../types'
import type { JumpTarget } from '../focus'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Abrechnung from './Abrechnung'
import Cockpit from './Cockpit'
import Einstellungen from './Einstellungen'
import Kosten from './Kosten'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const YEAR = new Date().getFullYear() - 1
const PROPERTY: Property = { id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true },
]
const TENANCIES: Tenancy[] = [
  { id: 't1', unitId: 'u1', tenantName: 'Meier', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [] },
]
const COSTS: CostItem[] = [
  { id: 'k1', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Grundsteuer', description: 'Grundsteuer A', amountCents: 50000, key: 'area' },
  { id: 'k2', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Müllabfuhr', description: 'Müll B', amountCents: 30000, key: 'units' },
]
const METERS: Meter[] = []
const SETTLEMENT: Settlement = {
  year: YEAR, daysInYear: 365, period: settlementPeriod(calendarYearPeriod(YEAR)), deadline: `${YEAR + 1}-12-31`, statements: [], landlord: { rows: [], totalCents: 0 }, selfUsedShareCents: 0, totalCostsCents: 50000,
  warnings: ['Grundsteuer A: Schlüssel prüfen'], notices: [{ code: 'x', level: 'warning', title: 'Schlüssel prüfen', text: 'Grundsteuer A: Schlüssel prüfen', subject: { kind: 'costItem', id: 'k1' } }],
  closed: null,
}
const SETTINGS: Settings = { houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30, ollamaUrl: '', ollamaModel: '' }
const STATUS: UpdateStatus = { enabled: false, current: '0.15.0', mode: 'npm', desktopOffer: null, latest: null, available: false, releaseUrl: null, downloadUrl: null, checkedAt: null, error: null }

let settlement: Settlement = SETTLEMENT
beforeEach(() => {
  settlement = SETTLEMENT
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const path = url.split('?')[0] ?? url
    const responses: Record<string, unknown> = {
      '/api/properties': [PROPERTY],
      '/api/costItems': COSTS,
      '/api/meters': METERS,
      '/api/tenancies': TENANCIES,
      [`/api/settlement/${YEAR}`]: settlement,
    }
    return json(responses[path] ?? [])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const wrap = (node: ReactNode) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider>{node}</UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)

const stammdaten = (focus: JumpTarget, done: () => void = () => {}) =>
  wrap(<Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} focus={focus} onFocusDone={done} />)

// Die Karte mit dieser Überschrift; sie ist hervorgehoben, und ihre Überschrift hat den Fokus.
async function expectSectionFocused(heading: string) {
  const h = await screen.findByRole('heading', { name: heading }, SLOW)
  const card = h.closest('.card')
  await waitFor(() => expect(card?.classList.contains('focus-target')).toBe(true))
  await waitFor(() => expect(document.activeElement).toBe(h))
}

// Das Seitenfenster mit diesem Titel ist offen, und der Fokus steht in seinem ersten Feld.
async function expectFormFocused(title: string) {
  const dialog = (await screen.findByText(title, {}, SLOW)).closest('dialog') ?? assert.fail(`Fenster „${title}“ fehlt`)
  const first = dialog.querySelector('input, select, textarea') ?? assert.fail('Feld fehlt')
  await waitFor(() => expect(document.activeElement).toBe(first))
}

// ---------- Stammdaten ----------

test('Stammdaten: „Wohnung anlegen“ öffnet das Formular „Wohnung anlegen“ mit dem Fokus im ersten Feld', async () => {
  const done = vi.fn()
  stammdaten({ kind: 'new', what: 'unit' }, done)
  await expectFormFocused('Wohnung anlegen')
  expect(done).toHaveBeenCalled()
})

test('Stammdaten: „Mietverhältnis anlegen“ öffnet das Formular „Mietverhältnis anlegen“ mit dem Fokus im ersten Feld', async () => {
  const done = vi.fn()
  stammdaten({ kind: 'new', what: 'tenancy' }, done)
  await expectFormFocused('Mietverhältnis anlegen')
  expect(done).toHaveBeenCalled()
})

test('Stammdaten: der Sprung zur Karte „Wohnungen“ hebt sie hervor und setzt den Fokus auf ihre Überschrift', async () => {
  const done = vi.fn()
  stammdaten({ kind: 'section', section: 'units' }, done)
  await expectSectionFocused('Wohnungen')
  expect(done).toHaveBeenCalled()
  // Nur die eine Karte
  expect(document.querySelectorAll('.focus-target').length).toBe(1)
})

test('Stammdaten: der Sprung zur Karte „Mietverhältnisse“ hebt sie hervor und setzt den Fokus auf ihre Überschrift', async () => {
  stammdaten({ kind: 'section', section: 'tenancies' })
  await expectSectionFocused('Mietverhältnisse')
})

test('Stammdaten: „Hier eintragen“ der Steuer öffnet das Objekt mit „Für die Steuer“ und dem Fokus im Aktenzeichen', async () => {
  const done = vi.fn()
  stammdaten({ kind: 'property', part: 'tax' }, done)
  const dialog = (await screen.findByText('Objekt bearbeiten', {}, SLOW)).closest('dialog') ?? assert.fail('Fenster fehlt')
  const details = [...dialog.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent === 'Für die Steuer (Anlage V)')
  expect(details?.open).toBe(true)
  const field = within(dialog).getByLabelText(/Aktenzeichen/)
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(done).toHaveBeenCalled()
})

// #1521: Das Feld erscheint erst mit den geladenen Kosten und bekommt dann den Fokus.
test('Stammdaten: „Hier eintragen“ der Warnung zur Verteilung setzt den Fokus auf das Jahr des Endes', async () => {
  const answer = globalThis.fetch
  const dach: CostItem = { id: 'dach', propertyId: 'objekt-1', period: calendarPeriod(YEAR), category: 'Nicht umlagefähig', description: 'Dach', amountCents: 120_000, key: 'area', spreadYears: 3 }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.split('?')[0] !== '/api/costItems') return answer(url, init)
    await new Promise((r) => setTimeout(r, 150)) // nach dem zweiten Fokus des Fensters (60 ms)
    return new Response(JSON.stringify([dach]), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  stammdaten({ kind: 'property', part: 'spreadRest' })
  const dialog = (await screen.findByText('Objekt bearbeiten', {}, SLOW)).closest('dialog') ?? assert.fail('Fenster fehlt')
  const field = await within(dialog).findByLabelText(/Verkauft, verschenkt, vererbt/, undefined, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(field.closest('details')?.open).toBe(true)
})

test('Stammdaten: „Hier beheben“ am Vermieter öffnet das Objekt mit „Abweichender Vermieter“ und dem Fokus darin', async () => {
  stammdaten({ kind: 'property', part: 'landlord' })
  const dialog = (await screen.findByText('Objekt bearbeiten', {}, SLOW)).closest('dialog') ?? assert.fail('Fenster fehlt')
  const details = [...dialog.querySelectorAll('details')].find((d) => d.querySelector('summary')?.textContent === 'Abweichender Vermieter oder Bankverbindung')
  expect(details?.open).toBe(true)
  // Ohne eigenen Vermieter steht der Fokus auf dem Haken, der die Felder zeigt
  await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('checkbox', { name: 'Für dieses Objekt abweichend' })))
})

// ---------- Einstellungen ----------

for (const [section, heading] of [['landlord', 'Vermieter & Zahlung'], ['ai', 'KI-Belegauswertung'], ['about', 'Über Mietfuchs']] as const) {
  test(`Einstellungen: der Sprung zu „${heading}“ hebt die Karte hervor und setzt den Fokus auf ihre Überschrift`, async () => {
    const done = vi.fn()
    render(
      <PropertyProvider>
        <UIProvider><Einstellungen settings={SETTINGS} reload={async () => {}} update={{ status: STATUS, checking: false, checkNow: async () => {} }} focus={{ kind: 'section', section }} onFocusDone={done} /></UIProvider>
      </PropertyProvider>,
    )
    await expectSectionFocused(heading)
    expect(done).toHaveBeenCalled()
  })
}

// Praxistest 0.22: „Steuernummer eintragen“ am Hinweis der Rechnung führt zur Karte „Umsatzsteuer“ mit dem Fokus im Feld.
test('Einstellungen: der Sprung zur Umsatzsteuer setzt den Fokus auf die Steuernummer', async () => {
  const done = vi.fn()
  const settings: Settings = { ...SETTINGS, vatStatus: [{ from: '2025-01-01', status: 'regular' }] }
  render(
    <PropertyProvider>
      <UIProvider><Einstellungen settings={settings} reload={async () => {}} update={{ status: STATUS, checking: false, checkNow: async () => {} }} focus={{ kind: 'section', section: 'vat' }} onFocusDone={done} /></UIProvider>
    </PropertyProvider>,
  )
  const card = (await screen.findByRole('heading', { name: 'Umsatzsteuer' }, SLOW)).closest('.card')
  await waitFor(() => expect(card?.classList.contains('focus-target')).toBe(true))
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Steuernummer')))
  expect(done).toHaveBeenCalled()
})

// ---------- Abrechnung ----------

test('Abrechnung: der Sprung zu „Zu prüfen“ hebt die Karte hervor und setzt den Fokus auf ihre Überschrift', async () => {
  const done = vi.fn()
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'section', section: 'checks' }} onFocusDone={done} />)
  await expectSectionFocused('Zu prüfen')
  expect(done).toHaveBeenCalled()
})

// #337: Ohne Versanddatum ist der Schritt „Als versendet markieren“ das Ziel, mit einem gespeicherten das Feld.
test('Abrechnung: „Als versendet markieren“ setzt den Fokus auf „Als versendet markieren“', async () => {
  settlement = { ...SETTLEMENT, closed: { closedAt: `${YEAR + 1}-01-15T10:00:00Z`, sentAt: null } }
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'section', section: 'sentAt' }} onFocusDone={() => {}} />)
  const button = await screen.findByRole('button', { name: 'Als versendet markieren' }, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(button))
  expect(button.closest('[data-jump]')?.classList.contains('focus-target')).toBe(true)
})

test('Abrechnung: „Versanddatum prüfen“ setzt den Fokus in das Feld „versendet am“', async () => {
  settlement = { ...SETTLEMENT, closed: { closedAt: `${YEAR + 1}-01-15T10:00:00Z`, sentAt: `${YEAR}-12-01` } }
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'section', section: 'sentAt' }} onFocusDone={() => {}} />)
  const field = await screen.findByLabelText(/versendet am/, {}, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(field))
  expect(field.closest('[data-jump]')?.classList.contains('focus-target')).toBe(true)
})

test('Abrechnung: „Mietverhältnis anlegen“ bei Kosten ohne Mietverhältnis öffnet in den Stammdaten das Formular', async () => {
  settlement = { ...SETTLEMENT, notices: [], warnings: [] }
  const navigate = vi.fn()
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={[]} reload={async () => {}} onNavigate={navigate} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Mietverhältnis anlegen' }, SLOW))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'new', what: 'tenancy' })
})

// ---------- Kosten ----------

test('Kosten: „Kostenposition anlegen“ aus dem Cockpit öffnet das Formular „Kostenposition anlegen“ mit dem Fokus im ersten Feld', async () => {
  const done = vi.fn()
  wrap(<Kosten units={UNITS} settings={null} tenancies={TENANCIES} focus={{ kind: 'new', what: 'costItem' }} onFocusDone={done} />)
  await expectFormFocused('Kostenposition anlegen')
  expect(done).toHaveBeenCalled()
})

// ---------- Cockpit ----------

test('Cockpit: „Hinweise der Berechnung“ führt zu „Zu prüfen“ in der Abrechnung', async () => {
  const navigate = vi.fn()
  wrap(<Cockpit units={UNITS} tenancies={TENANCIES} settings={null} updateStatus={null} reload={async () => {}} onNavigate={navigate} />)
  const row = (await screen.findByText('Hinweise der Berechnung', {}, SLOW)).closest('.check-row') ?? assert.fail('Zeile fehlt')
  fireEvent.click(row)
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'checks' })
})

// #765 B1: Meldet die Berechnung nur Hinweise, stehen sie auf der Seite Abrechnung in „Hinweise“, dorthin geht der Sprung.
test('Cockpit: „Hinweise der Berechnung“ nur mit Hinweisen führt zur Karte „Hinweise“', async () => {
  settlement = { ...SETTLEMENT, notices: [{ code: 'x', level: 'hint', title: 'Schlüssel prüfen', text: 'Grundsteuer A: Schlüssel prüfen', subject: { kind: 'costItem', id: 'k1' } }] }
  const navigate = vi.fn()
  wrap(<Cockpit units={UNITS} tenancies={TENANCIES} settings={null} updateStatus={null} reload={async () => {}} onNavigate={navigate} />)
  const row = (await screen.findByText('Hinweise der Berechnung', {}, SLOW)).closest('.check-row') ?? assert.fail('Zeile fehlt')
  fireEvent.click(row)
  expect(navigate).toHaveBeenCalledWith('abrechnung', { kind: 'section', section: 'hints' })
})

// ---------- Durchsicht: Fokus nach dem Schließen, nur einmal, ohne Ziel nichts ----------

// Die Seite mit einem Ziel, das `onFocusDone` wirklich löscht, wie App.tsx (`clearFocus`)
// „neu zeichnen“ zeichnet die Seite noch einmal, wie es jedes Laden oder Speichern tut.
function Once({ target, page }: { target: JumpTarget; page: (focus: JumpTarget | null, done: () => void) => ReactNode }) {
  const [focus, setFocus] = useState<JumpTarget | null>(target)
  const [, setTick] = useState(0)
  return <><button type="button" onClick={() => setTick((n) => n + 1)}>neu zeichnen</button>{page(focus, () => setFocus(null))}</>
}

// Esc im offenen Fenster: Es schließt (nichts geändert) und geht nicht wieder auf; der Fokus steht auf `opener`.
async function closeAndExpectFocus(title: string, opener: () => HTMLElement) {
  const dialog = (await screen.findByText(title, {}, SLOW)).closest('dialog') ?? assert.fail(`Fenster „${title}“ fehlt`)
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
  fireEvent.keyDown(dialog, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByText(title)).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(opener()))
  // Das Ziel ist erledigt: Nichts öffnet das Fenster ein zweites Mal
  await new Promise((r) => setTimeout(r, 100))
  expect(screen.queryByText(title)).toBeNull()
}

const stammdatenOnce = (target: JumpTarget) => wrap(<Once target={target} page={(focus, done) => (
  <Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} focus={focus} onFocusDone={done} />
)} />)

test('Stammdaten: nach „Wohnung anlegen“ und Esc steht der Fokus auf „+ Wohnung anlegen“, das Fenster bleibt zu', async () => {
  stammdatenOnce({ kind: 'new', what: 'unit' })
  await closeAndExpectFocus('Wohnung anlegen', () => screen.getByRole('button', { name: '+ Wohnung anlegen' }))
})

test('Stammdaten: nach „Mietverhältnis anlegen“ und Esc steht der Fokus auf „+ Mietverhältnis anlegen“', async () => {
  stammdatenOnce({ kind: 'new', what: 'tenancy' })
  await closeAndExpectFocus('Mietverhältnis anlegen', () => screen.getByRole('button', { name: '+ Mietverhältnis anlegen' }))
})

test('Stammdaten: nach dem Sprung zu einer Wohnung und Esc steht der Fokus auf ihrem ✎', async () => {
  stammdatenOnce({ kind: 'unit', id: 'u2' })
  await closeAndExpectFocus('Wohnung bearbeiten', () => {
    const row = screen.getByText('OG').closest('tr') ?? assert.fail('Zeile OG fehlt')
    return within(row).getByRole('button', { name: /^Wohnung bearbeiten: / })
  })
})

for (const part of ['tax', 'landlord', 'vat'] as const) {
  test(`Stammdaten: nach dem Sprung ins Objekt (${part}) und Esc steht der Fokus auf „Bearbeiten“ des Objekts`, async () => {
    stammdatenOnce({ kind: 'property', part })
    await closeAndExpectFocus('Objekt bearbeiten', () => screen.getByRole('button', { name: /^✎ Bearbeiten/ }))
  })
}

test('Kosten: nach „Kostenposition anlegen“ aus dem Cockpit und Esc steht der Fokus auf „+ Kostenposition anlegen“', async () => {
  wrap(<Once target={{ kind: 'new', what: 'costItem' }} page={(focus, done) => (
    <Kosten units={UNITS} settings={null} tenancies={TENANCIES} focus={focus} onFocusDone={done} />
  )} />)
  await closeAndExpectFocus('Kostenposition anlegen', () => screen.getByRole('button', { name: '+ Kostenposition anlegen' }))
})

test('Kosten: nach dem Sprung zu einer Position und Esc steht der Fokus auf ihrem ✎', async () => {
  wrap(<Once target={{ kind: 'costItem', id: 'k2' }} page={(focus, done) => (
    <Kosten units={UNITS} settings={null} tenancies={TENANCIES} focus={focus} onFocusDone={done} />
  )} />)
  await closeAndExpectFocus('Kostenposition bearbeiten', () => {
    const row = document.querySelector<HTMLElement>('tr[data-item="k2"]') ?? assert.fail('Zeile k2 fehlt')
    return within(row).getByRole('button', { name: /^Kostenposition bearbeiten/ })
  })
})

test('Stammdaten: der Sprung zur Karte geschieht nur einmal, ein neues Zeichnen holt den Fokus nicht zurück', async () => {
  wrap(<Once target={{ kind: 'section', section: 'units' }} page={(focus, done) => (
    <Stammdaten units={UNITS} tenancies={TENANCIES} settings={null} reload={async () => {}} focus={focus} onFocusDone={done} />
  )} />)
  await expectSectionFocused('Wohnungen')
  const redraw = screen.getByRole('button', { name: 'neu zeichnen' })
  redraw.focus()
  fireEvent.click(redraw)
  await new Promise((r) => setTimeout(r, 100))
  expect(document.activeElement).toBe(redraw)
  expect(screen.queryByText('Wohnung anlegen')).toBeNull()
})

test('ohne Ziel: Stammdaten, Einstellungen und Abrechnung heben nichts hervor und nehmen keinen Fokus', async () => {
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  stammdaten(null as unknown as JumpTarget)
  await screen.findByRole('heading', { name: 'Wohnungen' }, SLOW)
  await new Promise((r) => setTimeout(r, 100))
  expect(document.querySelector('.focus-target')).toBeNull()
  expect(document.activeElement).toBe(document.body)
  cleanup()
  render(
    <PropertyProvider>
      <UIProvider><Einstellungen settings={SETTINGS} reload={async () => {}} update={{ status: STATUS, checking: false, checkNow: async () => {} }} /></UIProvider>
    </PropertyProvider>,
  )
  await screen.findByRole('heading', { name: 'Vermieter & Zahlung' }, SLOW)
  await new Promise((r) => setTimeout(r, 100))
  expect(document.querySelector('.focus-target')).toBeNull()
  expect(document.activeElement).toBe(document.body)
  cleanup()
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} />)
  await screen.findByRole('heading', { name: 'Zu prüfen' }, SLOW)
  await new Promise((r) => setTimeout(r, 100))
  expect(document.querySelector('.focus-target')).toBeNull()
  expect(document.activeElement).toBe(document.body)
})

// Browserblick bei 1280 px: Das Aktenzeichen stand ganz unten über der Fußleiste des Fensters. Der Teil, zu dem der
// Sprung führt, rollt ins Bild (jsdom kennt scrollIntoView nicht, deshalb hier nachgebaut).
test('Stammdaten: der Sprung zu den Steuerangaben holt das Feld im Fenster ins Bild', async () => {
  const scrolled: { el: Element; opts: unknown }[] = []
  const had = Object.prototype.hasOwnProperty.call(HTMLElement.prototype, 'scrollIntoView')
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, opts?: boolean | ScrollIntoViewOptions) { scrolled.push({ el: this, opts }) }
  try {
    stammdaten({ kind: 'property', part: 'tax' })
    const dialog = (await screen.findByText('Objekt bearbeiten', {}, SLOW)).closest('dialog') ?? assert.fail('Fenster fehlt')
    const field = within(dialog).getByLabelText(/Aktenzeichen/)
    await waitFor(() => expect(scrolled.some((s) => s.el === field && (s.opts as ScrollIntoViewOptions | undefined)?.block === 'center')).toBe(true))
  } finally {
    if (!had) delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
  }
})

// #765 Punkt 2: Stehen nur Hinweise da, gibt es „Zu prüfen“ oben nicht; der Sprung landet dann bei den Hinweisen unter
// der Übersicht (Cockpit „Abrechnung ansehen“).
test('Abrechnung: nur Hinweise, der Sprung zu „Zu prüfen“ landet bei „Hinweise“', async () => {
  settlement = { ...SETTLEMENT, warnings: [], notices: [{ code: 'h', level: 'hint', title: 'Leerstand', text: 'Die Wohnung stand leer.' }] }
  const done = vi.fn()
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'section', section: 'checks' }} onFocusDone={done} />)
  await expectSectionFocused('Hinweise')
  expect(screen.queryByRole('heading', { name: 'Zu prüfen' })).toBeNull()
})

// #765 B1: Ein Sprung, der einen Hinweis meint (Heizkosten, Cockpit), landet bei „Hinweise“, auch wenn oben Warnungen stehen.
test('Abrechnung: der Sprung zu „Hinweise“ hebt die Karte unter der Übersicht hervor', async () => {
  settlement = { ...SETTLEMENT, notices: [...(SETTLEMENT.notices ?? []), { code: 'h', level: 'hint', title: 'Leerstand', text: 'Die Wohnung stand leer.' }] }
  const done = vi.fn()
  wrap(<Abrechnung settings={null} units={UNITS} tenancies={TENANCIES} reload={async () => {}} focus={{ kind: 'section', section: 'hints' }} onFocusDone={done} />)
  await expectSectionFocused('Hinweise')
  expect(screen.getByRole('heading', { name: 'Zu prüfen' })).toBeTruthy()
})
