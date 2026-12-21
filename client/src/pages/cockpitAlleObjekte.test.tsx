// @vitest-environment jsdom
// Cockpit über alle Objekte (#700), auf der Seite geprüft: Wer ein Objekt hat, merkt nichts (kein Umschalter, kein
// zusätzlicher Abruf); ab dem zweiten Objekt zeigt „Alle Objekte“ je Objekt eine Zeile mit seinem eigenen Zeitraum,
// „Demnächst fällig“ über alle mit dem Namen des Objekts und die Erinnerung ans Backup einmal. Der Sprung aus einer
// Zeile wechselt das Objekt und sagt es.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Settings, Settlement, Statement, UpcomingDeadline } from '../types'
import { PeriodProvider, usePeriodChoice, useSetCalendarYear } from '../period'
import { periodView } from '../periodForm'
import { rulesOf, settlementDeadline, settlementPeriod } from '../../../shared/period.ts'
import { PropertyProvider, useProperty } from '../property'
import { UIProvider } from '../components/feedback'
import { useCockpitView } from '../cockpitView'
import Cockpit from './Cockpit'
import type { JumpTarget } from '../focus'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const today = (() => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
})()
const property = (id: string, name: string, patch: Partial<Property> = {}): Property => ({ id, name, kind: 'mfh', address: `${name}, 12345 Musterstadt`, landlordName: null, iban: null, paymentDeadlineDays: null, ...patch })
const HAUS = property('haus', 'Lindenweg 12')
// Abrechnungszeitraum Mai bis April
const HOF = property('hof', 'Birkenhof 3', { periodRules: { startMonth: 5, changes: [] } })
const viewOf = (p: Property) => periodView(rulesOf(p), { anchor: null, calendarYear: null }, today)

function settlementOf(p: Property): Settlement {
  const view = viewOf(p)
  const statement: Statement = {
    tenancyId: `${p.id}-t1`, unitId: `${p.id}-u1`, tenantName: 'Mieter', unitName: 'EG', persons: 1, days: 365, personDays: 365,
    periodStart: view.period.from, periodEnd: view.period.to, rows: [], totalShareCents: 0, total35aCents: 0, prepaymentCents: 0,
    prepaymentOverridden: false, suggestedMonthlyCents: 0, balanceCents: 0,
  }
  return {
    year: view.year, daysInYear: 365, period: settlementPeriod(view.period), deadline: settlementDeadline(view.period), landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents: 0, totalCostsCents: 10000, warnings: [], notices: [], closed: null, statements: [statement],
  }
}

// Jeder Abruf mit Pfad und Objekt, damit ein Test sagen kann, was geladen wurde.
let calls: { path: string; property: string | null; search: string }[] = []
function serve(properties: Property[], upcoming: Record<string, UpcomingDeadline[]> = {}, extra: (path: string, property: string | null) => unknown = () => undefined) {
  calls = []
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const parsed = new URL(url, 'http://localhost')
    const path = parsed.pathname
    const id = parsed.searchParams.get('property')
    calls.push({ path, property: id, search: parsed.search })
    const p = properties.find((x) => x.id === id) ?? properties[0] ?? HAUS
    const own = extra(path, id)
    if (own instanceof Response) return own
    if (own !== undefined) return json(own)
    if (path === '/api/properties') return json(properties)
    if (path.startsWith('/api/settlement/')) return json(settlementOf(p))
    if (path === '/api/costItems') return json([{ id: `${p.id}-k1`, propertyId: p.id, period: viewOf(p).key, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'area' }])
    if (path === '/api/units') return json([{ id: `${p.id}-u1`, propertyId: p.id, name: 'EG', areaM2: 80, participates: true }])
    if (path === '/api/upcoming') return json({ today, until: today, items: upcoming[p.id] ?? [] })
    if (path === '/api/bank/open-count') return json({ count: 0 })
    if (path === '/api/backup/status') return json({ lastDownloadAt: null, reminder: 'never' })
    return json([])
  })
}

// Wie App.tsx: Die Wahl der Ansicht liegt über der Seite.
function Harness({ navigate, focus = null, onFocusDone }: { navigate: (tab: string, focus?: unknown) => void; focus?: JumpTarget | null; onFocusDone?: () => void }) {
  const { property: current } = useProperty()
  const overview = useCockpitView(current?.id)
  const setCalendarYear = useSetCalendarYear()
  const { calendarYear } = usePeriodChoice()
  return (
    <div key={current?.id}>
      {/* Probe für das Kalenderjahr von Mietkonto und Steuer (Integrationsdurchsicht, M1) */}
      <output data-testid="calendar-year">{calendarYear}</output>
      <button type="button" hidden onClick={() => setCalendarYear(2024)}>Kalenderjahr 2024 vorwählen</button>
      <Cockpit units={[]} tenancies={[]} settings={{ landlordName: 'Erika', iban: '', paymentDeadlineDays: 30 } as Settings} updateStatus={null} reload={async () => {}} onNavigate={navigate} overview={overview} focus={focus} onFocusDone={onFocusDone} />
    </div>
  )
}
function page(focus: JumpTarget | null = null, onFocusDone?: () => void): ReturnType<typeof vi.fn> {
  const navigate = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Harness navigate={navigate} focus={focus} onFocusDone={onFocusDone} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  return navigate
}
// Ab dem zweiten Objekt zwei Reiter (#991, Schritt 6): das gewählte Objekt mit Zeitraum zuerst, dann „Alle Objekte“
const viewTabs = () => screen.queryByRole('tablist', { name: 'Ansicht des Cockpits' })
const selectedView = () => viewTabs()?.querySelector('[aria-selected="true"]')?.textContent ?? null
const rowOf = async (name: string) => (await screen.findByText(name, { selector: 'td' }, SLOW)).closest('tr') ?? expect.fail(`Zeile ${name} fehlt`)

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('ein Objekt: kein Umschalter und kein Abruf mehr als bisher, auch mit gemerkter Wahl „Alle Objekte“', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS])
  page()
  await screen.findByText('Fertigstellung', {}, SLOW)
  await screen.findByText('Noch kein Backup heruntergeladen', {}, SLOW)
  expect(viewTabs()).toBeNull()
  expect(screen.queryByText(/Alle Objekte/)).toBeNull()
  expect([...new Set(calls.map((c) => c.path))].sort()).toEqual([
    '/api/backup/status', '/api/bank/open-count', '/api/consumption/' + viewOf(HAUS).param, '/api/costItems', '/api/heating-plants', '/api/heating-settlements',
    '/api/meters', '/api/properties', '/api/settlement-claims', '/api/settlement/' + viewOf(HAUS).param, '/api/upcoming', '/api/uploads',
  ])
})

test('zwei Objekte: zuerst das Cockpit des gewählten Objekts mit Umschalter, die Übersicht lädt erst auf Wunsch', async () => {
  serve([HAUS, HOF])
  page()
  await screen.findByText('Fertigstellung', {}, SLOW)
  expect(within(viewTabs() ?? expect.fail('Reiter fehlen')).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Alle Objekte', `Lindenweg 12 · ${viewOf(HAUS).label}`])
  expect(selectedView()).toBe(`Lindenweg 12 · ${viewOf(HAUS).label}`)
  expect(calls.some((c) => c.property === 'hof')).toBe(false)
})

test('„Alle Objekte“: je Objekt eine Zeile mit eigenem Zeitraum, Stand, offenen Punkten und Frist; Backup einmal; die Wahl ist gemerkt', async () => {
  serve([HAUS, HOF], {
    hof: [{ kind: 'calibration', id: 'calibration:m1', date: '2020-12-31', meterId: 'm1', meterName: 'Wasser EG' }],
  })
  page()
  fireEvent.click(await screen.findByRole('tab', { name: 'Alle Objekte' }, SLOW))
  expect(await screen.findByRole('heading', { level: 1, name: 'Cockpit' }, SLOW)).toBeTruthy()
  expect(selectedView()).toBe('Alle Objekte')
  expect(localStorage.getItem('mietfuchs.cockpit.view')).toBe('all')

  const haus = within(await rowOf('Lindenweg 12'))
  expect(haus.getByText(viewOf(HAUS).label)).toBeTruthy()
  expect(haus.getByText('Abrechnungsjahr')).toBeTruthy()
  expect(haus.getByText('Entwurf')).toBeTruthy()
  expect(haus.getByText('2 offen')).toBeTruthy()
  expect(haus.getByText('Belege vollständig und Abgeschlossen & versendet')).toBeTruthy()
  expect(haus.getByText(`Abrechnung ${viewOf(HAUS).label} versenden`)).toBeTruthy()
  expect(haus.getByText('gewähltes Objekt')).toBeTruthy()

  const hof = within(await rowOf('Birkenhof 3'))
  // Der eigene Zeitraum des Objekts (Mai bis April), kein Kalenderjahr
  expect(viewOf(HOF).label).toMatch(/^\d{4}\/\d{4}$/)
  expect(hof.getByText(viewOf(HOF).label)).toBeTruthy()
  expect(hof.getByText('Abrechnungszeitraum')).toBeTruthy()
  expect(hof.getByText('Eichfrist Wasser EG')).toBeTruthy()
  expect(hof.getByText('abgelaufen')).toBeTruthy()
  // Nach Dringlichkeit (#991, Schritt 6): die abgelaufene Frist zuerst, auch vor dem gewählten Objekt
  const order = [...document.querySelectorAll('table[aria-label="Stand je Objekt"] tbody tr')].map((tr) => tr.getAttribute('data-row'))
  expect(order).toEqual(['hof', 'haus'])
  // Geladen wurde der Zeitraum des Objekts
  expect(calls.some((c) => c.path === `/api/settlement/${viewOf(HOF).param}` && c.property === 'hof')).toBe(true)

  // „Demnächst fällig“ über alle Objekte, mit dem Namen des Objekts und dem Hinweis auf den Wechsel
  const upcoming = within((await screen.findByRole('heading', { name: 'Demnächst fällig' }, SLOW)).closest('.card') as HTMLElement)
  expect(upcoming.getByText(/Für alle Objekte:/)).toBeTruthy()
  expect(upcoming.getByText(/Birkenhof 3:/)).toBeTruthy()
  expect(upcoming.getByRole('button', { name: /Zähler öffnen.*wechselt zu „Birkenhof 3“/ })).toBeTruthy()

  expect(await screen.findAllByText('Noch kein Backup heruntergeladen', {}, SLOW)).toHaveLength(1)
})

test('„Cockpit öffnen“ wechselt in das Objekt, zeigt dessen Cockpit und sagt den Wechsel', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS, HOF])
  page()
  fireEvent.click(within(await rowOf('Birkenhof 3')).getByRole('button', { name: /^Cockpit öffnen/ }))
  expect(await screen.findByRole('heading', { level: 1, name: `Cockpit · Abrechnung ${viewOf(HOF).label}` }, SLOW)).toBeTruthy()
  expect(localStorage.getItem('mietfuchs.property')).toBe('hof')
  expect(await screen.findAllByText('Objekt gewechselt: „Birkenhof 3“', {}, SLOW)).not.toHaveLength(0)
  // Die gemerkte Wahl bleibt: Gewählt wurde ein Objekt, nicht eine andere Ansicht.
  expect(localStorage.getItem('mietfuchs.cockpit.view')).toBe('all')
  expect(selectedView()).toBe(`Birkenhof 3 · ${viewOf(HOF).label}`)
})

test('der Knopf eines Eintrags aus einem anderen Objekt wechselt dorthin und springt an die Stelle', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS, HOF], {
    hof: [{ kind: 'calibration', id: 'calibration:m1', date: '2020-12-31', meterId: 'm1', meterName: 'Wasser EG' }],
  })
  const navigate = page()
  fireEvent.click(await screen.findByRole('button', { name: /Zähler öffnen/ }, SLOW))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('zaehler', { kind: 'meter', id: 'm1' }), SLOW)
  expect(localStorage.getItem('mietfuchs.property')).toBe('hof')
})

// #991, Schritt 6: Mietrückstände und Belege über alle Objekte, je mit Sprung in das Objekt
test('„Alle Objekte“: Mietrückstände und Belege im Eingang je Objekt, der Knopf wechselt in das Objekt', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  const ledgerRow = { tenancyId: 't9', tenantName: 'Kaya', unitName: 'DG', months: [], sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0,
    balanceCents: 0, dueSollCents: 0, arrearsCents: 120000, notDemandableCents: 0, notDemandable: [], openMonths: 2, openingBalanceCents: 0, closingBalanceCents: 0 }
  serve([HAUS, HOF], {}, (path, property) => {
    if (path.startsWith('/api/rentledger/')) return { year: 2026, rows: property === 'hof' ? [ledgerRow] : [], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
    if (path === '/api/uploads') return [{
      file: '9_lose.pdf', size: 2048, mtime: '2026-01-02T10:00:00.000Z', originalName: 'lose.pdf', mimeType: 'application/pdf', uploadedAt: '2026-01-02T10:00:00.000Z',
      sha256: 'x', propertyId: 'hof', year: viewOf(HOF).year, invoiceDate: null, kind: 'receipt', folderId: null, serial: null,
    }]
    return undefined
  })
  const navigate = page()
  const arrears = await screen.findByRole('table', { name: 'Mietrückstände' }, SLOW)
  const kaya = within(within(arrears).getByText('Kaya').closest('tr') ?? expect.fail('Zeile Kaya fehlt'))
  expect(kaya.getByText('Birkenhof 3')).toBeTruthy()
  expect(kaya.getByText('1.200,00 €')).toBeTruthy()
  expect(screen.getByText(/^1 Mietverhältnis mit Rückstand, zusammen 1.200,00 €\./)).toBeTruthy()

  const receipts = await screen.findByRole('list', { name: 'Belege im Eingang je Objekt' }, SLOW)
  await waitFor(() => expect(within(receipts).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Birkenhof 3: 1 Eintrag im Eingang offenZum Eingang Birkenhof 3']), SLOW)

  // #1079: Die Übersicht lädt nie die ganze Liste der Belege (bei 50 Objekten 12,7 MB), nur die knappe Fassung
  const uploadCalls = calls.filter((c) => c.path === '/api/uploads').map((c) => c.search)
  expect(uploadCalls).toContain('?fields=coverage')
  expect(uploadCalls).not.toContain('')

  fireEvent.click(kaya.getByRole('button', { name: /^Zum Mietkonto/ }))
  await waitFor(() => expect(navigate.mock.calls.map((c) => c[0])).toContain('mietkonto'), SLOW)
  expect(localStorage.getItem('mietfuchs.property')).toBe('hof')
})

const ledgerOf = (rows: unknown[]) => ({ year: 2026, rows, settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } })
const kayaRow = { tenancyId: 't9', tenantName: 'Kaya', unitName: 'DG', months: [], sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0,
  balanceCents: 0, dueSollCents: 0, arrearsCents: 120000, notDemandableCents: 0, notDemandable: [], openMonths: 2, openingBalanceCents: 0, closingBalanceCents: 0 }

// Durchsicht Schritt 6, S1: Der Rückstand zählt bis heute; das Mietkonto, in das der Knopf führt, steht deshalb im
// laufenden Kalenderjahr, nicht im Jahr des gewählten Zeitraums.
test('„Zum Mietkonto“ führt in das laufende Jahr, in dem der Rückstand gezählt ist', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS, HOF], {}, (path, property) => (path.startsWith('/api/rentledger/') ? ledgerOf(property === 'hof' ? [kayaRow] : []) : undefined))
  page()
  const arrears = await screen.findByRole('table', { name: 'Mietrückstände' }, SLOW)
  const y = Number(today.slice(0, 4))
  // Bedienprüfung: Der Knopf nennt das Jahr und den Wechsel in das andere Objekt
  const button = within(arrears).getByRole('button', { name: /^Zum Mietkonto/ })
  expect(button.textContent).toBe(`Zum Mietkonto ${y} · wechselt zu „Birkenhof 3“ Kaya, Birkenhof 3`)
  fireEvent.click(button)
  // Birkenhof 3 rechnet Mai bis April ab: Das Mietkonto zeigt das Kalenderjahr, der Zeitraum bleibt der des Objekts
  // (Integrationsdurchsicht, S3: kein Sprung in einen Zeitraum, der noch nicht begonnen hat).
  expect(await screen.findByRole('heading', { level: 1, name: `Cockpit · Abrechnung ${viewOf(HOF).label}` }, SLOW)).toBeTruthy()
  expect(screen.getByTestId('calendar-year').textContent).toBe(String(y))
})

// Integrationsdurchsicht, M1: Ein früher in Mietkonto oder Steuer gewähltes Kalenderjahr gilt für die ganze App. Der
// Sprung nennt das Jahr am Knopf und muss es setzen, auch bei einem Objekt mit abweichendem Zeitraum (sonst stünde das
// Mietkonto 2024 mit einem anderen Rückstand da); den Zeitraum lässt er dort, wie er ist.
test('„Zum Mietkonto 2026“ setzt das Kalenderjahr, auch wenn vorher ein anderes gewählt war', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS, HOF], {}, (path, property) => (path.startsWith('/api/rentledger/') ? ledgerOf(property === 'hof' ? [kayaRow] : []) : undefined))
  const navigate = page()
  fireEvent.click(await screen.findByText('Kalenderjahr 2024 vorwählen', {}, SLOW))
  expect(screen.getByTestId('calendar-year').textContent).toBe('2024')
  const arrears = await screen.findByRole('table', { name: 'Mietrückstände' }, SLOW)
  fireEvent.click(within(arrears).getByRole('button', { name: /^Zum Mietkonto/ }))
  await waitFor(() => expect(navigate.mock.calls.map((c) => c[0])).toContain('mietkonto'), SLOW)
  expect(screen.getByTestId('calendar-year').textContent).toBe(today.slice(0, 4))
})

// Durchsicht Schritt 6, S2: Der Wechsel des Reiters hängt die andere Ansicht ein; der Fokus bleibt auf dem gewählten Reiter.
test('mit der Pfeiltaste in „Alle Objekte“ und zurück: der Fokus bleibt auf dem Reiter', async () => {
  serve([HAUS, HOF])
  page()
  const own = await screen.findByRole('tab', { name: `Lindenweg 12 · ${viewOf(HAUS).label}` }, SLOW)
  own.focus()
  // „Alle Objekte“ steht vorn (Rückmeldung nach Schritt 7): Pfeil links von Objekt dorthin, rechts zurück
  fireEvent.keyDown(own, { key: 'ArrowLeft' })
  const all = await screen.findByRole('tab', { name: 'Alle Objekte', selected: true }, SLOW)
  await waitFor(() => expect(document.activeElement).toBe(all), SLOW)
  fireEvent.keyDown(all, { key: 'ArrowRight' })
  await waitFor(() => expect(document.activeElement?.getAttribute('id')).toBe('cockpit-tab-own'), SLOW)
})

// Durchsicht Schritt 6, S3: Lässt sich das Mietkonto eines Objekts nicht laden, bleiben die übrigen stehen.
test('Mietrückstände: ein Objekt nicht lesbar, die anderen bleiben mit Satz', async () => {
  localStorage.setItem('mietfuchs.cockpit.view', 'all')
  serve([HAUS, HOF], {}, (path, property) => {
    if (!path.startsWith('/api/rentledger/')) return undefined
    if (property === 'haus') return new Response(JSON.stringify({ error: 'Kaputt.' }), { status: 500, headers: { 'content-type': 'application/json' } })
    return ledgerOf([kayaRow])
  })
  page()
  const arrears = await screen.findByRole('table', { name: 'Mietrückstände' }, SLOW)
  expect(within(arrears).getByText('Kaya')).toBeTruthy()
  expect(screen.getByText(/Das Mietkonto von „Lindenweg 12“ ließ sich nicht laden/)).toBeTruthy()
})

// #1099: „Mietrückstände“ auf der Seite „Auswertungen“ springt in die Übersicht aller Objekte zur Karte, ohne die gemerkte
// Wahl zu ändern; mit einem Objekt gibt es die Kachel nicht, ein Sprung bleibt dann folgenlos und gilt als erledigt.
test('Sprung zu den Mietrückständen: „Alle Objekte“ mit hervorgehobener Karte, die gemerkte Wahl bleibt', async () => {
  serve([HAUS, HOF], {}, (path) => (path.startsWith('/api/rentledger/') ? ledgerOf([kayaRow]) : undefined))
  const done = vi.fn()
  page({ kind: 'section', section: 'rentArrears' }, done)
  await screen.findByRole('table', { name: 'Mietrückstände' }, SLOW)
  expect(selectedView()).toBe('Alle Objekte')
  await waitFor(() => expect(done).toHaveBeenCalled(), SLOW)
  const card = screen.getByRole('table', { name: 'Mietrückstände' }).closest('section')
  await waitFor(() => expect(card?.classList.contains('focus-target')).toBe(true), SLOW)
  expect(localStorage.getItem('mietfuchs.cockpit.view')).toBeNull()
  cleanup()

  serve([HAUS])
  const alone = vi.fn()
  page({ kind: 'section', section: 'rentArrears' }, alone)
  await screen.findByText('Fertigstellung', {}, SLOW)
  await waitFor(() => expect(alone).toHaveBeenCalled(), SLOW)
})
