// @vitest-environment jsdom
// Stammdaten in Reitern (#991, Schritt 3): Objekt · Wohnungen · Mietverhältnisse · Heizung, Sprünge in den Reiter,
// heutiger Wert in der Tabelle, Warnung beim Namen statt Dauersatz, Menü „Mehr“ je Wohnung.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { RentIncreaseOverview, Tenancy, Unit } from '../types'
import type { JumpTarget } from '../focus'
import type { WasteReport } from '../../../shared/wasteReport.ts'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import { fmtEuro } from '../api'
import Stammdaten from './Stammdaten'
import { deleteInDrawer } from '../testing/deleteInDrawer'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }
const KEY = 'mietfuchs.stammdaten.reiter'

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true },
]
const tenancy = (id: string, tenantName: string, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: 'u1', tenantName, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...patch,
})

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'Lindenweg 12', kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null }])
    // #1099: die Müllmeldung aus einem Sprung, ohne Personen
    if (path === '/api/waste-report') return json({ propertyId: 'objekt-1', propertyName: 'Lindenweg 12', year: 2025, countDay: 1, includeSelf: true, days: [], groups: [], sums: [], personMonths: 0 } satisfies WasteReport)
    if (path === '/api/rent-increase-overview') return json({ today: '2026-11-20', comparisonCentsPerM2: null, rows: [], notResidential: 0 } satisfies RentIncreaseOverview)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (units: Unit[], tenancies: Tenancy[] = [], focus: JumpTarget | null = null) =>
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={units} tenancies={tenancies} settings={null} reload={async () => {}} focus={focus} onFocusDone={() => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
// `hidden`: Ein offenes Fenster macht die Seite dahinter für die Rollen unsichtbar.
const selected = () => screen.getAllByRole('tab', { hidden: true }).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent

test('vier Reiter in der Reihenfolge des Konzepts, mit Zahl an Wohnungen und Mietverhältnissen', async () => {
  page(UNITS, [tenancy('t1', 'Müller')])
  const tabs = await screen.findAllByRole('tab', undefined, SLOW)
  expect(tabs.map((t) => t.textContent)).toEqual(['Objekt', 'Wohnungen 2', 'Mietverhältnisse 1', 'Heizung'])
  expect(screen.getByRole('tablist', { name: 'Bereich der Stammdaten' })).toBeTruthy()
})

test('ohne Wohnung beginnt die Seite beim Objekt, sonst bei den Mietverhältnissen', async () => {
  page([])
  await screen.findAllByRole('tab', undefined, SLOW)
  expect(selected()).toBe('Objekt')
  cleanup()
  sessionStorage.clear()
  page(UNITS)
  await screen.findAllByRole('tab', undefined, SLOW)
  expect(selected()).toMatch(/^Mietverhältnisse/)
})

test('ein Sprung zur Karte „Wohnungen“ öffnet ihren Reiter, auch wenn ein anderer gemerkt ist', async () => {
  sessionStorage.setItem(KEY, 'heizung')
  page(UNITS, [], { kind: 'section', section: 'units' })
  await waitFor(() => expect(selected()).toMatch(/^Wohnungen/), SLOW)
  expect(sessionStorage.getItem(KEY)).toBe('wohnungen')
})

test('„Heizung einrichten →“ öffnet den Reiter Heizung und setzt den Fokus auf den Knopf', async () => {
  sessionStorage.setItem(KEY, 'objekt')
  page(UNITS, [], { kind: 'heatingPlant', id: '' })
  await waitFor(() => expect(selected()).toBe('Heizung'), SLOW)
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Heizung einrichten'), SLOW)
})

test('Mietverhältnisse: heutiger Wert, eine kommende Änderung mit Pfeil, kein Dauersatz über der Tabelle', async () => {
  sessionStorage.setItem(KEY, 'mietverhaeltnisse')
  page(UNITS, [tenancy('t1', 'Müller', {
    baseRents: [{ from: '2025-01', monthlyCents: 60000 }, { from: '2099-03', monthlyCents: 68000 }],
    prepayments: [{ from: '2025-01', monthlyCents: 15000 }],
    personHistory: [{ from: '2020-01-01', persons: 1 }, { from: '2025-01-01', persons: 2 }],
  })])
  const tr = (await screen.findByText('Müller', undefined, SLOW)).closest('tr') as HTMLElement
  const cell = (label: string) => tr.querySelector(`td[data-label="${label}"] .nowrap`)?.textContent
  expect(cell('Kaltmiete je Monat')).toBe(`${fmtEuro(60000)} → ${fmtEuro(68000)} ab 03/2099`)
  expect(cell('Vorauszahlung je Monat')).toBe(fmtEuro(15000))
  expect(cell('Personen')).toBe('2')
  expect(tr.textContent).not.toMatch(/ab 01\/2025/)
  expect(screen.queryByText(/überschreiben Sie nicht den Namen/)).toBeNull()
})

test('Name geändert: Warnung beim Tun mit „Mieterwechsel stattdessen“, Speichern bleibt möglich', async () => {
  sessionStorage.setItem(KEY, 'mietverhaeltnisse')
  page(UNITS, [tenancy('t1', 'Müller')])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
  expect(within(dialog).queryByText(/Ist eine andere Person eingezogen\?/)).toBeNull()
  fireEvent.change(within(dialog).getByDisplayValue('Müller'), { target: { value: 'Schmidt' } })
  expect(within(dialog).getByText(/Ist eine andere Person eingezogen\? Dann ist es ein Mieterwechsel/)).toBeTruthy()
  expect((within(dialog).getByRole('button', { name: 'Speichern' }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mieterwechsel stattdessen' }))
  const change = await screen.findByRole('dialog', { name: /^Mieterwechsel: Müller/ }, SLOW)
  expect(screen.queryByRole('dialog', { name: /Mietverhältnis bearbeiten/ })).toBeNull()
  // Durchsicht: Der eingetippte Name ist der neue Mieter
  expect(within(change).getByDisplayValue('Schmidt')).toBeTruthy()
})

// Durchsicht: Wer außer dem Namen noch etwas geändert hat, wird gefragt, bevor das Formular verworfen wird.
test('„Mieterwechsel stattdessen“ mit weiteren Änderungen fragt; „Abbrechen“ lässt das Formular mit den Eingaben stehen', async () => {
  sessionStorage.setItem(KEY, 'mietverhaeltnisse')
  page(UNITS, [tenancy('t1', 'Müller')])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ })
  fireEvent.change(within(dialog).getByLabelText(/^Mieternummer/), { target: { value: 'M-7' } })
  fireEvent.change(within(dialog).getByDisplayValue('Müller'), { target: { value: 'Schmidt' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mieterwechsel stattdessen' }))
  const ask = await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' }, SLOW)
  fireEvent.click(within(ask).getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(screen.getByRole('dialog', { name: /Mietverhältnis bearbeiten/ })).toBeTruthy()
  expect(within(dialog).getByDisplayValue('M-7')).toBeTruthy()
  expect(screen.queryByRole('dialog', { name: /^Mieterwechsel/ })).toBeNull()
  // Mit „Verwerfen“ geht es weiter
  fireEvent.click(within(dialog).getByRole('button', { name: 'Mieterwechsel stattdessen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' }, SLOW)).getByRole('button', { name: 'Verwerfen' }))
  expect(await screen.findByRole('dialog', { name: /^Mieterwechsel: Müller/ }, SLOW)).toBeTruthy()
})

// Durchsicht: Ein Sprung aus einem anderen Reiter öffnet den Reiter und das Ziel, nicht nur bei Wohnungen und Heizung.
test('Sprung aus einem anderen Reiter: Mietverhältnis, Wohnung und Objekt öffnen ihr Formular', async () => {
  sessionStorage.setItem(KEY, 'heizung')
  page(UNITS, [tenancy('t1', 'Müller')], { kind: 'tenancy', id: 't1' })
  expect(await screen.findByRole('dialog', { name: /Mietverhältnis bearbeiten/ }, SLOW)).toBeTruthy()
  expect(selected()).toBe('Mietverhältnisse 1')
  cleanup()
  sessionStorage.setItem(KEY, 'mietverhaeltnisse')
  page(UNITS, [], { kind: 'unit', id: UNITS[0]!.id })
  expect(await screen.findByRole('dialog', { name: /bearbeiten/ }, SLOW)).toBeTruthy()
  expect(selected()).toMatch(/^Wohnungen/)
  cleanup()
  sessionStorage.setItem(KEY, 'wohnungen')
  page(UNITS, [], { kind: 'new', what: 'tenancy' } as JumpTarget)
  expect(await screen.findByRole('dialog', { name: 'Mietverhältnis anlegen' }, SLOW)).toBeTruthy()
  expect(selected()).toMatch(/^Mietverhältnisse/)
})

// Gelöscht wird im Fenster „Bearbeiten“ (Rückmeldung zu #991); die Wohnung hat sonst keine seltene Aktion, also kein Menü
test('Wohnungen: je Zeile nur „✎ Bearbeiten“, „Löschen …“ steht im Fenster', async () => {
  sessionStorage.setItem(KEY, 'wohnungen')
  page(UNITS)
  const row = within((await screen.findByText('EG', undefined, SLOW)).closest('tr') as HTMLElement)
  expect(row.queryByRole('button', { name: /Löschen|^Mehr/ })).toBeNull()
  const drawer = await deleteInDrawer(row.getByRole('button', { name: /^Wohnung bearbeiten: / }), 'Wohnung bearbeiten')
  expect(drawer).toBeTruthy()
  expect(await screen.findByRole('alertdialog', undefined, SLOW)).toBeTruthy()
})

test('Objekt: „Archivieren …“ steht im Menü „Mehr“ der Karte, „Löschen …“ im Fenster erst ab zwei Objekten', async () => {
  sessionStorage.setItem(KEY, 'objekt')
  page(UNITS)
  const card = (await screen.findByRole('heading', { name: 'Objekt' }, SLOW)).closest('section, .card') as HTMLElement
  expect(within(card).queryByRole('button', { name: 'Archivieren …' })).toBeNull()
  fireEvent.click(within(card).getByRole('button', { name: /^Mehr/ }))
  expect(await screen.findByRole('menuitem', { name: /^Archivieren …/ })).toBeTruthy()
  expect(screen.queryByRole('menuitem', { name: /löschen/ })).toBeNull()
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  // Das einzige Objekt lässt sich nicht löschen, wie vorher; gelöscht wird im Fenster „Objekt bearbeiten“ (#991)
  fireEvent.click(within(card).getByRole('button', { name: '✎ Bearbeiten (Objekt)' }))
  const drawer = await screen.findByRole('dialog', { name: 'Objekt bearbeiten' }, SLOW)
  expect(within(drawer).queryByRole('button', { name: 'Löschen …' })).toBeNull()
})

test('Heizung: eine Zeile, „Heizung einrichten“ und die Erklärung hinter ⓘ', async () => {
  sessionStorage.setItem(KEY, 'heizung')
  page(UNITS)
  await screen.findByRole('button', { name: 'Heizung einrichten' }, SLOW)
  expect(screen.queryByText(/Erst damit gibt es die Seite „Heizkosten“/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Was bringt die Angabe zur Heizung?' }))
  expect(await screen.findByText(/Erst damit gibt es die Seite „Heizkosten“/)).toBeTruthy()
})

// #999: Ohne Anlage steht unter der Überschrift das ⓘ; ein „?“ des Begriffs an der Überschrift wäre ein zweites Hilfezeichen.
test('Heizung ohne Anlage: an der Überschrift kein Begriff neben dem ⓘ', async () => {
  sessionStorage.setItem(KEY, 'heizung')
  page(UNITS)
  await screen.findByRole('button', { name: 'Was bringt die Angabe zur Heizung?' }, SLOW)
  const heading = screen.getByRole('heading', { name: /^Heizung/ })
  expect(heading.querySelector('[role="button"]')).toBeNull()
})

// Rückmeldung zu den Knöpfen (#991, Regel „ein Ort je Aktion“): Was ein Reiter anlegt oder einliest, steht oben rechts
// im Seitenkopf, der Primärknopf zuerst; im Kartenkopf steht es nicht noch einmal.
test('die Knöpfe zum Anlegen stehen je Reiter im Seitenkopf, der Primärknopf zuerst', async () => {
  const head = () => document.querySelector('.page-head-actions') as HTMLElement | null
  const names = () => [...(head()?.querySelectorAll('button') ?? [])].map((b) => `${b.className.includes('secondary') ? 'S' : 'P'} ${b.textContent}`)
  sessionStorage.setItem(KEY, 'wohnungen')
  page(UNITS, [tenancy('t1', 'Müller')])
  await screen.findAllByRole('tab', undefined, SLOW)
  // Belegung und Müllmeldung gelten dem ganzen Reiter (siebte Durchsicht): oben rechts, sekundär
  expect(names()).toEqual(['P + Wohnung anlegen', 'S Belegung ansehen', 'S Müllmeldung …'])
  expect(screen.getAllByRole('button', { name: '+ Wohnung anlegen' })).toHaveLength(1)
  fireEvent.click(screen.getByRole('tab', { name: /^Mietverhältnisse/ }))
  // #1067: die Übersicht der Mieterhöhungen gilt dem ganzen Reiter, sekundär nach dem Einlesen
  expect(names()).toEqual(['P + Mietverhältnis anlegen', 'S Mietverhältnisse einlesen', 'S Mieterhöhungen im Überblick'])
  fireEvent.click(screen.getByRole('tab', { name: 'Heizung' }))
  await waitFor(() => expect(names()).toEqual(['P Heizung einrichten']), SLOW)
  fireEvent.click(screen.getByRole('tab', { name: 'Objekt' }))
  expect(names()).toEqual([])
})

// #1099: Die Seite „Auswertungen“ springt in die Fenster zum Ansehen; der Reiter folgt dem Fenster, der Fokus steht vorher
// auf dem Knopf, der es öffnet, damit er beim Schließen dorthin zurückkehrt.
test('Sprung zu „Belegung“ und „Müllmeldung“: Reiter Wohnungen, das Fenster ist offen, Schließen gibt den Fokus dem Knopf', async () => {
  sessionStorage.setItem(KEY, 'objekt')
  page(UNITS, [tenancy('t1', 'Müller')], { kind: 'drawer', drawer: 'occupancy' })
  await screen.findByRole('dialog', { name: /Belegung/ }, SLOW)
  expect(selected()).toBe('Wohnungen 2')
  fireEvent.click(within(screen.getByRole('dialog', { name: /Belegung/ })).getAllByRole('button', { name: 'Schließen' })[0] ?? document.body)
  await waitFor(() => expect(screen.queryByRole('dialog', { name: /Belegung/ })).toBeNull())
  expect(document.activeElement?.textContent).toBe('Belegung ansehen')
  cleanup()

  page(UNITS, [tenancy('t1', 'Müller')], { kind: 'drawer', drawer: 'wasteReport' })
  await screen.findByRole('dialog', { name: /Müllmeldung/ }, SLOW)
  expect(selected()).toBe('Wohnungen 2')
})

test('Sprung zu „Mieterhöhungen im Überblick“: Reiter Mietverhältnisse und das Fenster; ohne Mietverhältnis keins', async () => {
  sessionStorage.setItem(KEY, 'wohnungen')
  page(UNITS, [tenancy('t1', 'Müller')], { kind: 'drawer', drawer: 'rentIncreaseOverview' })
  await screen.findByRole('dialog', { name: /Mieterhöhungen im Überblick/ }, SLOW)
  expect(selected()).toBe('Mietverhältnisse 1')
  cleanup()

  const done = vi.fn()
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[]} settings={null} reload={async () => {}} focus={{ kind: 'drawer', drawer: 'rentIncreaseOverview' }} onFocusDone={done} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await screen.findAllByRole('tab', undefined, SLOW)
  expect(screen.queryByRole('dialog', { name: /Mieterhöhungen im Überblick/ })).toBeNull()
  // #1099 C1: ohne Knopf gibt es kein Fenster; der Sprung wird trotzdem verbraucht und hängt nicht
  await waitFor(() => expect(done).toHaveBeenCalled())
})

// #1099 C1: Ohne Wohnung fehlen „Belegung ansehen“ und „Müllmeldung …“; der Sprung wird verbraucht, kein Fenster öffnet sich.
test('Sprung zu „Belegung“ oder „Müllmeldung“ ohne Wohnung: kein Fenster, der Sprung hängt nicht', async () => {
  for (const drawer of ['occupancy', 'wasteReport'] as const) {
    const done = vi.fn()
    render(
      <PeriodProvider><PropertyProvider><UIProvider>
        <Stammdaten units={[]} tenancies={[]} settings={null} reload={async () => {}} focus={{ kind: 'drawer', drawer }} onFocusDone={done} />
      </UIProvider></PropertyProvider></PeriodProvider>,
    )
    await screen.findAllByRole('tab', undefined, SLOW)
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(screen.queryByRole('dialog')).toBeNull()
    cleanup()
  }
})
