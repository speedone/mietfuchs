// @vitest-environment jsdom
// Übersicht der Mieterhöhungen (#1067) in den Stammdaten: Knopf im Reiter „Mietverhältnisse“, das Seitenfenster mit den
// Zeilen des Servers, Mindestbetrag (gemerkt), Vergleichsmiete der Übersicht, Sprung in das Fenster „Mieterhöhung“ und
// zurück in die Übersicht.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { RentIncreaseOverview, RentIncreaseOverviewRow, RentIncreasePlan, Tenancy, Unit } from '../types'
import { fmtEuro } from '../api'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { MINIMUM_STORAGE_KEY } from '../rentIncreaseOverview'
import Stammdaten from './Stammdaten'
import type { JumpTarget } from '../focus'

vi.setConfig({ testTimeout: 30000 })
const SLOW = { timeout: 8000 }

const UNITS: Unit[] = [{ id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 60, participates: true }]
const TENANCY: Tenancy = {
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: 50000 }], rentKind: 'free', rentIncreaseExcluded: false,
}
const ROW: RentIncreaseOverviewRow = {
  tenancyId: 't1', propertyId: 'objekt-1', propertyName: 'A', unitId: 'u1', unitName: 'EG', areaM2: 60, unitKind: null, room: false,
  tenantName: 'Erika Mustermann', rentKind: 'free', inclusive: false, rentTodayCents: 50000, currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', earliestReceivedOn: '2021-01-02', effectiveFrom: '2027-02',
  cap: { capDate: '2024-02-01', baseDay: '2024-02-01', baseCents: 50000, baseSource: 'schedule', percent: 15, reduced: true, modernizationCents: 0, limitCents: 57500 },
  comparisonLimitCents: null, maxCents: null, increaseCents: 7500, rentCapUnknown: false, staggeredLastFrom: null, status: 'now', needs: [], reason: null, openIncrease: null, comparableIn: 0,
}
const PLAN: RentIncreasePlan = {
  kind: 'comparison', state: 'incomplete', reasons: [], warnings: [], needs: ['comparisonRent'], currentCents: 50000, currentSince: '2020-01-01',
  receivedOn: '2026-11-20', today: '2026-11-20', capBaseDay: null, earliestReceivedOn: '2026-11-20', effectiveFrom: '2027-02', earliestEffectiveFrom: '2027-02',
  consent: null, cap: null, comparison: null, index: null, maxCents: null, newCents: null, steps: [], staggered: null, legalValues: [], refusals: [],
}

const PROPERTY = { id: 'objekt-1', name: 'A', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }
let properties: unknown[] = []
let rows: RentIncreaseOverviewRow[] = []
let asked: string[] = []
beforeEach(() => {
  asked = []
  properties = [PROPERTY]
  rows = [ROW]
  localStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/rent-increase-overview') {
      asked.push(url)
      const comparison = new URLSearchParams(url.split('?')[1] ?? '').get('comparison')
      return json({ today: '2026-11-20', comparisonCentsPerM2: comparison ? Number(comparison) : null, rows, notResidential: 1 } satisfies RentIncreaseOverview)
    }
    if (path.endsWith('/rent-increase/plan')) return json({ ...PLAN, token: 'marke' })
    if (path === '/api/properties') return json(properties)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const renderPage = (tenancies: Tenancy[], focus?: JumpTarget) => render(
  <PeriodProvider><PropertyProvider><UIProvider>
    <Stammdaten units={UNITS} tenancies={tenancies} settings={null} reload={async () => {}} focus={focus} onFocusDone={() => {}} />
  </UIProvider></PropertyProvider></PeriodProvider>,
)

test('#1067 Übersicht: Zeile mit Kappungsgrenze und Spielraum, Mindestbetrag gemerkt, Sprung ins Fenster „Mieterhöhung“ und zurück', async () => {
  renderPage([TENANCY])
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const drawer = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  const row = (await within(drawer).findByText('Erika Mustermann', undefined, SLOW)).closest('tr') ?? drawer
  expect(row.textContent).toContain(fmtEuro(57500))
  expect(within(row).getByText('Jetzt möglich')).toBeTruthy()
  expect(within(row).getByText('wirksam ab Februar 2027')).toBeTruthy()
  expect(within(drawer).getByText(/Ein Mietverhältnis über Gewerbe, Stellplatz oder Lager/)).toBeTruthy()

  fireEvent.change(within(drawer).getByLabelText(/^Nur ab … € Mehrbetrag im Monat/), { target: { value: '100' } })
  await vi.waitFor(() => expect(row.textContent).toContain(`Unter ${fmtEuro(10000)} Mehrbetrag`))
  await vi.waitFor(() => expect(localStorage.getItem(MINIMUM_STORAGE_KEY)).toBe('100'))

  fireEvent.change(within(drawer).getByLabelText(/^Vergleichsmiete je m² für die Übersicht/), { target: { value: '9,80' } })
  await vi.waitFor(() => expect(asked.some((u) => u.includes('comparison=980'))).toBe(true), SLOW)

  fireEvent.click(within(row).getByRole('button', { name: 'Mieterhöhung für Erika Mustermann, EG' }))
  const window = await screen.findByRole('dialog', { name: /^Mieterhöhung/ }, SLOW)
  expect(screen.queryByRole('dialog', { name: /Mieterhöhungen im Überblick/ })).toBeNull()
  fireEvent.click(within(window).getAllByRole('button', { name: 'Schließen' })[0] ?? window)
  // Zurück in die Übersicht, mit derselben Vergleichsmiete und dem gemerkten Mindestbetrag
  const back = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  expect((within(back).getByLabelText(/^Vergleichsmiete je m² für die Übersicht/) as HTMLInputElement).value).toBe('9,80')
  expect((within(back).getByLabelText(/^Nur ab … € Mehrbetrag im Monat/) as HTMLInputElement).value).toBe('100')
})

test('#1067 Übersicht: ohne Mietverhältnis kein Knopf; wer sie nicht öffnet, lädt nichts', async () => {
  renderPage([])
  await screen.findByText(/Noch keine Mietverhältnisse angelegt/, undefined, SLOW)
  expect(screen.queryByRole('button', { name: 'Mieterhöhungen im Überblick' })).toBeNull()
  cleanup()
  renderPage([TENANCY])
  await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW)
  expect(asked).toEqual([])
})

// Durchsicht S4: Eine Zeile eines anderen Objekts wechselt das Objekt, und die Seite hängt neu ein (App.tsx schlüsselt sie
// nach dem Objekt). Der Rückweg reist deshalb mit dem Sprung: Beim Schließen des Fensters steht die Übersicht wieder da.
test('#1067 Durchsicht S4: nach dem Sprung in ein anderes Objekt führt das Schließen des Fensters zurück in die Übersicht', async () => {
  renderPage([TENANCY], { kind: 'rentIncrease', tenancyId: 't1', back: { comparison: '9,80' } })
  const window = await screen.findByRole('dialog', { name: /^Mieterhöhung/ }, SLOW)
  fireEvent.click(within(window).getAllByRole('button', { name: 'Schließen' })[0] ?? window)
  const back = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  expect((within(back).getByLabelText(/^Vergleichsmiete je m² für die Übersicht/) as HTMLInputElement).value).toBe('9,80')
})

test('#1067 Durchsicht S5: „Objekte“ steht über dem Ladezustand und bleibt, auch wenn im Objekt nichts läuft', async () => {
  properties = [PROPERTY, { ...PROPERTY, id: 'objekt-2', name: 'B' }]
  rows = []
  renderPage([TENANCY])
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const drawer = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  await within(drawer).findByText('In diesem Objekt läuft kein Mietverhältnis über Wohnraum.', undefined, SLOW)
  expect(within(drawer).getByLabelText('Objekte')).toBeTruthy()
})

test('#1067 Durchsicht: Die Kappungsgrenze nennt ihren Satz; der Spielraum steht nur mit Vergleichsmiete', async () => {
  rows = [{ ...ROW, rentCapUnknown: true }]
  renderPage([TENANCY])
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const drawer = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  const row = (await within(drawer).findByText('Erika Mustermann', undefined, SLOW)).closest('tr') ?? drawer
  expect(row.textContent).toContain('mit 15 %, Verordnung am Objekt nicht angegeben')
  expect(row.textContent).not.toContain('Spielraum')
  expect(row.textContent).toContain('Vergleichsmiete nicht geprüft')
  expect(within(drawer).getByRole('button', { name: 'Unverändert seit' })).toBeTruthy()
})

test('#1098 Lesbar: „Stand“ direkt nach dem Mieter, ohne Ergebnis eine breite Zelle mit dem Grund, kein doppelter Satz', async () => {
  const missing: RentIncreaseOverviewRow = {
    ...ROW, tenancyId: 't2', unitId: 'u2', unitName: 'OG', tenantName: 'Ben Kurz', status: 'missing', needs: ['rentKind', 'exclusion'],
    cap: null, increaseCents: null, effectiveFrom: null,
  }
  const garage: RentIncreaseOverviewRow = {
    ...ROW, tenancyId: 't3', unitId: 'u3', unitName: 'Garage 1', areaM2: 0, tenantName: 'Carl Wagen', status: 'excluded',
    reason: 'Die Einheit ist ein Stellplatz.', cap: null, increaseCents: null, effectiveFrom: null,
  }
  rows = [ROW, missing, garage]
  renderPage([TENANCY, { ...TENANCY, id: 't2', unitId: 'u1', tenantName: 'Ben Kurz' }])
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const drawer = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  await within(drawer).findByText('Ben Kurz', undefined, SLOW)
  const heads = within(drawer).getAllByRole('columnheader').map((h) => h.textContent?.replace(/[↕↑↓]/g, '').trim())
  expect(heads.indexOf('Stand')).toBe(heads.indexOf('Mieter') + 1)
  expect(heads).not.toContain('Fläche')
  const line = (name: string) => within(drawer).getByText(name).closest('tr') as HTMLTableRowElement
  // Mit Ergebnis: Zugang, Kappungsgrenze und Mehrbetrag in eigenen Zellen; die Fläche steht unter der Wohnung
  expect(line('Erika Mustermann').querySelector('td[colspan]')).toBeNull()
  expect(line('Erika Mustermann').textContent).toContain('60 m²')
  // Ohne Ergebnis: eine Zelle über die drei Spalten mit dem, was fehlt, und dem Weg
  const why = line('Ben Kurz').querySelector('td[colspan="3"]')
  expect(why?.textContent).toContain('Es fehlen: Art der Miete, Ausschluss von Erhöhungen.')
  expect(line('Ben Kurz').textContent?.match(/Art der Miete/g)?.length).toBe(1)
  expect(line('Garage 1').querySelector('td[colspan="3"]')?.textContent).toContain('Die Einheit ist ein Stellplatz.')
  expect(line('Garage 1').textContent?.match(/Stellplatz/g)?.length).toBe(1)
  expect(line('Garage 1').textContent).not.toContain('Nicht für eine Gruppe')
})

test('#1098 Durchsicht M1, S1: Fehlt nur eine Bestätigung, bleiben Kappungsgrenze und Mehrbetrag; der Grund der Staffel für die Gruppe bleibt', async () => {
  const confirm: RentIncreaseOverviewRow = { ...ROW, status: 'missing', needs: ['residential'] }
  const staggered: RentIncreaseOverviewRow = {
    ...ROW, tenancyId: 't2', unitId: 'u2', unitName: 'OG', tenantName: 'Ben Kurz', rentKind: 'staggered', staggeredLastFrom: '2028-01',
    status: 'missing', needs: ['allStepsEntered'],
  }
  const other: RentIncreaseOverviewRow = { ...ROW, tenancyId: 't3', unitId: 'u3', unitName: 'DG', tenantName: 'Carl Drei' }
  const fourth: RentIncreaseOverviewRow = { ...ROW, tenancyId: 't4', unitId: 'u4', unitName: 'Souterrain', tenantName: 'Dora Vier' }
  rows = [confirm, staggered, other, fourth]
  renderPage([TENANCY])
  fireEvent.click(await screen.findByRole('button', { name: 'Mieterhöhungen im Überblick' }, SLOW))
  const drawer = await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  await within(drawer).findByText('Ben Kurz', undefined, SLOW)
  const line = (name: string) => within(drawer).getByText(name).closest('tr') as HTMLTableRowElement
  expect(line('Erika Mustermann').querySelector('td[colspan]')).toBeNull()
  expect(line('Erika Mustermann').textContent).toContain(`+ ${fmtEuro(7500)}`)
  expect(line('Erika Mustermann').textContent).toContain('Bestätigung Wohnraum')
  expect(line('Ben Kurz').textContent).toContain('Nicht für eine Gruppe: Staffelmiete: Während der Laufzeit')
})
