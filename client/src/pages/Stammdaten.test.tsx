// @vitest-environment jsdom
// Stammdaten aus der Browser-Abnahme (#142): Was die Listen zeigen und was die Löschfrage sagt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { deleteInDrawer } from '../testing/deleteInDrawer'
import { chooseAction, menuEntry } from '../testing/actionMenu'
import type { CostItem, DepositEntry, Meter, PropertyKind, Tenancy, Unit, UnitDependents } from '../types'
import { PeriodProvider } from '../period'
import { PropertyProvider } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'
import { press } from '../testing/keys'
import { tenancyStamp } from '../../../shared/tenancyStamp.ts'
import { periodKey } from '../../../shared/period.ts'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true, mea: 124 },
  { id: 'u2', propertyId: 'objekt-1', name: 'OG', areaM2: 60, participates: true },
]
const tenancy = (id: string, tenantName: string, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: 'u1', tenantName, persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...patch,
})
const DEPS: UnitDependents = { tenancies: 2, meters: 1, readings: 4, payments: 12, costItemLinks: 0, directCostItems: 0, fuelDeliveries: 0, rooms: 0, documents: 0, documentsKeptAnyway: 0, equipment: 0, reminders: 0, works: 0, damages: 0, loans: 0, certificates: [] }

let kind: PropertyKind = 'mfh'
let propertyIban: string | null = null
let meters: Meter[] = []
let sent: { url: string; method: string; body: Record<string, unknown> }[] = []
let plants: unknown[] = []
// Antworten auf POST/PUT je Pfad (Laienprobe B1); sonst `{ ok: true }`.
let answers: Record<string, unknown> = {}
// #262 PR 4: die Kosten des Objekts (für das Feld zum Ende der Verteilung) und das gespeicherte Jahr.
let costItems: CostItem[] = []
let spreadRestYear: number | null = null
// Antworten auf PUT der Reihe nach (Durchsicht S4, 409 des Servers), danach die gewöhnliche; und ob die Kosten scheitern (K5).
let putReplies: { status: number; body: unknown }[] = []
let costItemsFail = false
// Was an der Wohnung u1 hängt; ein Test setzt Dokumente (#802).
let deps: UnitDependents = DEPS
// Kautionsbuchungen des Objekts (#228).
let depositEntries: DepositEntry[] = []

beforeEach(() => {
  depositEntries = []
  kind = 'mfh'
  propertyIban = null
  meters = []
  sent = []
  plants = []
  answers = {}
  costItems = []
  spreadRestYear = null
  putReplies = []
  costItemsFail = false
  deps = DEPS
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if ((init?.method ?? 'GET') !== 'GET') {
      sent.push({ url, method: init?.method ?? '', body: JSON.parse(String(init?.body ?? '{}')) })
      const reply = init?.method === 'PUT' ? putReplies.shift() : undefined
      if (reply) return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { 'content-type': 'application/json' } })
      return json(path in answers ? answers[path] : { ok: true })
    }
    if (path === '/api/meters') return json(meters)
    if (path === '/api/heating-plants') return json(plants)
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind, address: '', landlordName: null, iban: propertyIban, paymentDeadlineDays: null, spreadRestYear }])
    if (path === '/api/costItems') return costItemsFail ? new Response(JSON.stringify({ error: 'kaputt' }), { status: 500, headers: { 'content-type': 'application/json' } }) : json(costItems)
    if (path === '/api/units/u1/dependents') return json(deps)
    if (path === '/api/deposit-entries') return json(depositEntries)
    return json([])
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = (tenancies: Tenancy[] = []) =>
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={UNITS} tenancies={tenancies} settings={null} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )

// #991 Schritt 3: Die Stammdaten stehen in Reitern; ein Test wählt vorher den, in dem sein Gegenstand steht.
const showTab = (id: 'objekt' | 'wohnungen' | 'mietverhaeltnisse' | 'heizung') => sessionStorage.setItem('mietfuchs.stammdaten.reiter', id)

const rowOf = (text: string) => {
  const row = screen.getByText(text).closest('tr')
  if (!row) throw new Error(`keine Zeile für ${text}`)
  return within(row)
}

test('Mietverhältnisse: Pauschale und Inklusivmiete stehen in der Liste, die Abrechnung nicht', async () => {
  page([
    tenancy('t1', 'Abgerechnet'),
    tenancy('t2', 'Pauschal', { costModel: 'flatRate', heatingModel: 'flatRate' }),
    tenancy('t3', 'Inklusiv', { costModel: 'inclusive', heatingModel: 'inclusive' }),
    tenancy('t4', 'Gemischt', { costModel: 'flatRate' }),
  ])
  await screen.findByText('Pauschal', undefined, SLOW)
  expect(rowOf('Pauschal').getByText('Pauschale')).toBeTruthy()
  expect(rowOf('Inklusiv').getByText('inklusiv')).toBeTruthy()
  expect(rowOf('Gemischt').getByText('kalt pauschal · Heizung abgerechnet')).toBeTruthy()
  expect(rowOf('Abgerechnet').queryByText(/pauschal|inklusiv/i)).toBeNull()
})

// Leistungsprüfung mit großem Bestand: 82 Mietverhältnisse seit 2010 standen gemischt. Laufende und künftige oben,
// beendete eingeklappt darunter, neueste zuerst (tenancyList.ts).
test('Mietverhältnisse: frühere stehen eingeklappt unter den laufenden, neueste zuerst', async () => {
  const { container } = page([
    tenancy('t1', 'Erster Mieter', { start: '2010-01-01', end: '2014-12-31' }),
    tenancy('t2', 'Heute', { start: '2020-01-01' }),
    tenancy('t3', 'Zweiter Mieter', { start: '2015-01-01', end: '2019-12-31' }),
    tenancy('t4', 'Bald', { start: '2999-01-01' }),
  ])
  await screen.findByText('Heute', undefined, SLOW)
  const tables = container.querySelectorAll('table.tenancy-table')
  expect(tables).toHaveLength(2)
  const names = (t: Element | undefined) => [...(t?.querySelectorAll('tbody tr') ?? [])].map((r) => r.querySelector('td')?.textContent)
  expect(names(tables[0])).toEqual(['Heute', 'Bald'])
  const details = container.querySelector('details:has(table.tenancy-table)') as HTMLDetailsElement | null
  expect(details?.open).toBe(false)
  expect(details?.querySelector('summary')?.textContent).toBe('Frühere Mietverhältnisse (2)')
  expect(names(tables[1])).toEqual(['Zweiter Mieter', 'Erster Mieter'])
})

test('Mietverhältnisse: ohne frühere kein Abschnitt, ohne laufende ein Satz dazu', async () => {
  const { container, unmount } = page([tenancy('t1', 'Heute')])
  await screen.findByText('Heute', undefined, SLOW)
  expect(container.querySelector('details:has(table.tenancy-table)')).toBeNull()
  unmount()
  page([tenancy('t1', 'Weg', { end: '2020-12-31' })])
  await screen.findByText('Kein laufendes Mietverhältnis.', undefined, SLOW)
  expect(screen.getByText('Frühere Mietverhältnisse (1)')).toBeTruthy()
})

test('Wohnungen: die Miteigentumsanteile stehen in der Liste, sobald eine Wohnung welche hat', async () => {
  showTab('wohnungen')
  page()
  await screen.findByText('EG', undefined, SLOW)
  expect(screen.getByRole('columnheader', { name: /MEA/ })).toBeTruthy()
  expect(rowOf('EG').getByText('124')).toBeTruthy()
  expect(rowOf('OG').getByText('-')).toBeTruthy()
})

test('Wohnungen: ohne Miteigentumsanteile und außerhalb einer Eigentumswohnung keine Spalte dafür', async () => {
  showTab('wohnungen')
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={UNITS.map(({ mea: _mea, ...u }) => u)} tenancies={[]} settings={null} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  await screen.findByText('EG', undefined, SLOW)
  expect(screen.queryByRole('columnheader', { name: /MEA/ })).toBeNull()
})

test('Wohnung löschen: die Frage nennt, was mitgelöscht wird, mit Anzahl', async () => {
  showTab('wohnungen')
  page([tenancy('t1', 'Müller')])
  const [first] = await screen.findAllByRole('button', { name: /^Wohnung bearbeiten: EG/ }, SLOW)
  if (!first) throw new Error('kein Knopf')
  await deleteInDrawer(first, 'Wohnung bearbeiten')
  const dialog = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(dialog).getByText(/2 Mietverhältnisse, 1 Zähler, 4 Ablesungen und 12 Zahlungen/)).toBeTruthy()
})

// #802 (Entwurf 5.1a): Dokumente bleiben als Voreinstellung; „Dokumente mitlöschen …“ fragt eigens und schickt `documents=delete`.
test('Wohnung löschen mit Dokumenten: behalten ist die Voreinstellung, mitlöschen fragt eigens', async () => {
  showTab('wohnungen')
  deps = { ...DEPS, documents: 3, documentsKeptAnyway: 1 }
  page([tenancy('t1', 'Müller')])
  const [first] = await screen.findAllByRole('button', { name: /^Wohnung bearbeiten: EG/ }, SLOW)
  if (!first) throw new Error('kein Knopf')
  await deleteInDrawer(first, 'Wohnung bearbeiten')
  const dialog = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(dialog).getByRole('button', { name: 'Löschen, Dokumente behalten' })).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Dokumente mitlöschen …' }))
  const again = await screen.findByRole('alertdialog', { name: 'Dokumente mitlöschen?' }, SLOW)
  expect(within(again).getByText(/2 ihrer Dokumente.*1 Dokument bleibt, weil es aufzubewahren oder gesperrt ist/)).toBeTruthy()
  fireEvent.click(within(again).getByRole('button', { name: 'Mit Dokumenten löschen' }))
  await waitFor(() => expect(sent.some((r) => r.method === 'DELETE' && r.url.startsWith('/api/units/u1?documents=delete'))).toBe(true), SLOW)
})

// #142 (B12): „Kein Anschluss für“ mit Kästchen las sich verkehrt herum. Jetzt positiv: angehakt
// heißt angeschlossen; gespeichert wird weiter nur die Ausnahme.
const meter = (type: Meter['type'], unitId: string | null = 'u2'): Meter => ({ id: `m-${type}`, propertyId: 'objekt-1', name: type, unitId, type, unit: 'm³' })

const openUnit = async (units: Unit[] = UNITS) => {
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={units} tenancies={[]} settings={null} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  // #881: Der Knopf nennt die Einheit nach ihrer Art.
  const [first] = await screen.findAllByRole('button', { name: /^(Wohnung|Gewerbeeinheit|Stellplatz|Lager) bearbeiten: / }, SLOW)
  if (!first) throw new Error('kein Bearbeiten-Knopf')
  fireEvent.click(first)
  return screen.findByRole('dialog', undefined, SLOW)
}

test('Anschlüsse: ohne Zähler im Objekt und ohne Ausnahme gibt es den Block nicht', async () => {
  showTab('wohnungen')
  const dialog = await openUnit()
  expect(within(dialog).queryByText(/Anschlüsse dieser Einheit/)).toBeNull()
})

test('Anschlüsse: mit einem Kaltwasserzähler nur Kaltwasser, angehakt; Häkchen entfernen speichert die Ausnahme', async () => {
  showTab('wohnungen')
  meters = [meter('kaltwasser')]
  const dialog = await openUnit()
  const box = await within(dialog).findByRole('checkbox', { name: 'Kaltwasser' }, SLOW) as HTMLInputElement
  expect(within(dialog).queryByRole('checkbox', { name: 'Wärme' })).toBeNull()
  expect(within(dialog).queryByRole('checkbox', { name: 'Sonstiges' })).toBeNull()
  expect(box.checked).toBe(true)
  expect(within(dialog).getByText(/Hat eine Einheit keinen Anschluss/)).toBeTruthy()
  fireEvent.click(box)
  expect(box.checked).toBe(false)
  // Die Zusammenfassung des zugeklappten Bereichs macht die Ausnahme sichtbar.
  expect(within(dialog).getByText(/ohne Wasseranschluss/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ noConnection: ['kaltwasser'] })
})

test('Anschlüsse: eine gesetzte Ausnahme ohne Zähler dieser Art bleibt sichtbar und lässt sich zurücknehmen', async () => {
  showTab('wohnungen')
  const dialog = await openUnit([{ ...UNITS[0]!, noConnection: ['waerme'] }, UNITS[1]!])
  const box = within(dialog).getByRole('checkbox', { name: 'Wärme' }) as HTMLInputElement
  expect(box.checked).toBe(false)
  expect(within(dialog).getByText(/ohne Wärmeanschluss/)).toBeTruthy()
  fireEvent.click(box)
  expect(box.checked).toBe(true)
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ noConnection: [] })
})

test('Wohnungsliste: eine Ausnahme steht als Kennzeichen an der Wohnung', async () => {
  showTab('wohnungen')
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={[UNITS[0]!, { ...UNITS[1]!, noConnection: ['kaltwasser'] }]} tenancies={[]} settings={null} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  await screen.findByText('OG', undefined, SLOW)
  expect(rowOf('OG').getByText('ohne Wasseranschluss')).toBeTruthy()
  expect(rowOf('EG').queryByText(/ohne/)).toBeNull()
})

test('Nutzung „Eigennutzung“: der Hilfetext verweist auf den Begriff Einliegerwohnung (#142)', async () => {
  showTab('wohnungen')
  const dialog = await openUnit([{ ...UNITS[0]!, participates: false, selfUsed: true }, UNITS[1]!])
  expect(within(dialog).getByRole('button', { name: 'Einliegerwohnung' })).toBeTruthy()
})

// Breite der Tabelle (#180): Bei 1.280 px war sie 1.234 px breit in einer Karte von 953 px, und
// Mieterwechsel, ✎ und 🗑 lagen nur durch Scrollen im Bild. Die Breite selbst misst jsdom nicht
// (nachgemessen im Browser: 909 von 909 px bei 1.280, 954 von 954 bei 1.440 und 1.920 px). Hier
// steht, was sie ermöglicht: Nichts in der Tabelle verbietet den Umbruch pauschal; zusammen bleibt
// nur, was zusammengehört (die beiden Symbole, ein Betrag, eine Telefonnummer).
test('Mietverhältnisse: die Tabelle darf umbrechen, die Symbole bleiben beisammen', async () => {
  const { container } = page([
    tenancy('t1', 'Staffel', {
      email: 'sehr.lange.adresse@example.org', phone: '0171 1234567', costModel: 'flatRate',
      prepayments: [{ from: '2025-01', monthlyCents: 18000 }, { from: '2025-07', monthlyCents: 21000 }],
    }),
  ])
  await screen.findByText('Staffel', undefined, SLOW)
  const table = container.querySelector('table.tenancy-table')
  if (!table) throw new Error('keine Tabelle der Mietverhältnisse')
  const forced = [...table.querySelectorAll<HTMLElement>('[style]')].filter((e) => e.style.whiteSpace === 'nowrap')
  expect(forced.map((e) => e.outerHTML.slice(0, 80))).toEqual([])
  const icons = rowOf('Staffel').getByLabelText(/^Mietverhältnis bearbeiten/).parentElement
  expect(icons?.classList.contains('nowrap')).toBe(true)
  // #765, Punkt 6: neben ✎ nur noch das Menü „Mehr“ mit den seltenen Aktionen
  expect(icons?.contains(rowOf('Staffel').getByRole('button', { name: /^Mehr zu Staffel/ }))).toBe(true)
  expect(rowOf('Staffel').getByText('0171 1234567').classList.contains('nowrap')).toBe(true)
})

test('Mietverhältnis an einer Anlage mit getrennter Heizkostenabrechnung: die Heizvorauszahlung wird abgefragt (Durchsicht von #231)', async () => {
  plants = [{
    id: 'hp1', propertyId: 'objekt-1', name: '', energy: 'gas', supply: 'central', method: 'service', separateSettlement: true,
    devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
    warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2025-05', until: null }], units: null, newDevicesInstall: null,
  }]
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(await within(dialog).findByText(/Heizvorauszahlung je Monat \(neben der übrigen Vorauszahlung\)/, undefined, SLOW)).toBeTruthy()
})

// Laienprobe B1: Ein Formular, das einen älteren Stand kennt, schrieb ihn beim Speichern zurück und
// löschte die eben aufgeteilte Heizvorauszahlung. Zwei Sicherungen: Das Formular schickt die Marke
// des Stands, aus dem es gefüllt wurde (der Server lehnt mit 409 ab, wenn sie nicht mehr stimmt),
// und nach jeder Änderung an der Heizung lädt die Seite Mietverhältnisse und Anlagen neu.
const PLANT_MAI = {
  id: 'hp1', propertyId: 'objekt-1', name: '', energy: 'gas', supply: 'central', method: 'service', separateSettlement: null,
  devicesRemote: 'unknown', devicesInstalledAfter2021: 'unknown', source: 'building', captureInstalledOn: null, capturedOnOct2024: null,
  warmRentAverageCents: null, changeSplit: 'degreeDays', periodStartMonth: 5, periodChanges: [], separateSpans: [], units: null, newDevicesInstall: null,
}

// #704: Unter der NK-Vorauszahlung steht, wo sich eine eigene Vorauszahlung für Heizung und Warmwasser führen lässt. Die
// Nachprüfung fand, dass der Einbau den Knopf „+ Erhöhung ab Monat …“ verdrängt hatte; beides steht hier zusammen.
test('#704: Mietverhältnis ohne Aufteilung: der Satz nennt den Weg, und die Staffel behält ihren Knopf', async () => {
  plants = [{ ...PLANT_MAI, periodStartMonth: null }]
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(await within(dialog).findByText(/teilen Sie sie in der Karte „Heizung“ mit „Vorauszahlung aufteilen“ auf/, undefined, SLOW)).toBeTruthy()
  expect(within(dialog).queryByText(/Heizvorauszahlung je Monat \(neben der übrigen Vorauszahlung\)/)).toBeNull()
  const before = within(dialog).getAllByLabelText(/Betrag €\/Monat/).length
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Erhöhung ab Monat …' }))
  expect(within(dialog).getAllByLabelText(/Betrag €\/Monat/).length).toBe(before + 1)
})

test('#704: aufgeteilt bei gleichem Zeitraum: die Heizstaffel erscheint mit dem Grund, und der Satz zur Summe schweigt', async () => {
  plants = [{ ...PLANT_MAI, name: 'Gaskessel', periodStartMonth: null, separateSettlement: true }]
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(await within(dialog).findByText(/weil für die Heizung „Gaskessel“ die Vorauszahlung aufgeteilt ist; die Abrechnung weist beide Vorauszahlungen getrennt aus/, undefined, SLOW)).toBeTruthy()
  expect(within(dialog).queryByText(/Tragen Sie hier die Summe ein/)).toBeNull()
  expect(within(dialog).getByRole('button', { name: '+ Erhöhung ab Monat …' })).toBeTruthy()
})

test('Laienprobe B1: Speichern schickt die Marke des geladenen Stands mit', async () => {
  const t = tenancy('t1', 'Beispiel', { prepayments: [{ from: '2025-01', monthlyCents: 25000 }] })
  page([t])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ ifUnchanged: tenancyStamp(t) })
})

test('#1206: ohne Personen-Staffel zeigt die Liste die Personenzahl, und das Formular beginnt mit einer Stufe ab Einzug', async () => {
  const t = tenancy('t1', 'Beispiel', { persons: 3, personHistory: [] })
  page([t])
  await screen.findByText('Beispiel', undefined, SLOW)
  expect(document.querySelector('table.tenancy-table td[data-label="Personen"]')?.textContent).toBe('3')
  fireEvent.click(screen.getByRole('button', { name: /^Mietverhältnis bearbeiten/ }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(within(dialog).getByRole<HTMLInputElement>('textbox', { name: /^Personen/ }).value).toBe('3')
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ persons: 3, personHistory: [{ from: '2025-01-01', persons: 3 }], ifUnchanged: tenancyStamp(t) })
})

test('Laienprobe B1: nach einer Änderung am Zeitraum der Heizung lädt die Seite die Mietverhältnisse neu', async () => {
  showTab('heizung')
  plants = [PLANT_MAI]
  answers = {
    '/api/heating-plants/hp1/period/preview': { rules: null, periods: [], newShort: [], blocked: [], groups: [], overrides: [], endsSeparate: [], effects: [], token: 'w1', moves: [] },
    '/api/heating-plants/hp1/period': PLANT_MAI,
  }
  const reload = vi.fn(async () => {})
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={UNITS} tenancies={[]} settings={null} reload={reload} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  const knopf = await screen.findByRole('button', { name: 'Zeitraum der Heizung ändern' }, SLOW)
  const heizung = within(knopf.closest('.heating-period') as HTMLElement)
  fireEvent.click(knopf)
  fireEvent.change(heizung.getByRole('combobox', { name: 'Für welchen Zeitraum rechnet die Heizung ab?' }), { target: { value: 'object' } })
  fireEvent.click(heizung.getByRole('button', { name: 'Vorschau' }))
  fireEvent.click(await heizung.findByRole('button', { name: 'Speichern' }, SLOW))
  await vi.waitFor(() => expect(reload).toHaveBeenCalled(), SLOW)
})

// Rückmeldung zur Laienprobe: Die Heizvorauszahlung steht in einer eigenen Feldgruppe und nennt den
// Grund samt Anlage; ohne getrennte Abrechnung und ohne eingetragene Heizvorauszahlung fehlt sie.
test('Heizvorauszahlung: eigene Gruppe mit Grund und Anlagenname, sonst gar nicht', async () => {
  plants = [{ ...PLANT_MAI, name: 'Gaskessel Keller', separateSettlement: true, separateSpans: [{ from: '2025-05', until: null }] }]
  page([tenancy('t1', 'Beispiel', { prepayments: [{ from: '2025-01', monthlyCents: 25000 }] })])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const label = await within(dialog).findByText(/Heizvorauszahlung je Monat/, undefined, SLOW)
  const gruppe = label.closest('.field-group') as HTMLElement
  expect(gruppe).toBeTruthy()
  expect(gruppe.textContent).not.toMatch(/NK-Vorauszahlung je Monat/)
  expect(within(gruppe).getByText(/Erscheint, weil die Heizung „Gaskessel Keller“ die Heizkosten getrennt abrechnet/)).toBeTruthy()
  expect(within(gruppe).getByRole('button', { name: 'getrennte Heizkostenabrechnung' })).toBeTruthy()
  expect(within(gruppe).getByText(/Ändern unter Stammdaten → Heizung/)).toBeTruthy()
})

test('Heizvorauszahlung: ohne getrennte Abrechnung und ohne Eintrag keine Gruppe', async () => {
  plants = [PLANT_MAI]
  page([tenancy('t1', 'Beispiel', { prepayments: [{ from: '2025-01', monthlyCents: 25000 }] })])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  await within(dialog).findByText(/NK-/, undefined, SLOW)
  expect(within(dialog).queryByText(/Heizvorauszahlung je Monat/)).toBeNull()
})

// Heizung PR 19 (Prüfung M1): „Mieter heizt selbst“ gibt es nur bei der Heizung. Die Auswahl zeigt den
// gespeicherten Wert, darunter steht die Hinweispflicht, und Speichern schickt den Wert zurück.
test('Mieter heizt selbst: Auswahl zeigt den gespeicherten Wert, Hinweis nach § 6 Abs. 2 Satz 6, Speichern schickt selfSupply', async () => {
  page([tenancy('t1', 'Selbst', { heatingModel: 'selfSupply', selfSupplyKind: 'central' })])
  expect((await screen.findByText('Heizung selbst', undefined, SLOW))).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const heat = within(dialog).getByRole('combobox', { name: /Heizung und Warmwasser/ })
  if (!(heat instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(heat.value).toBe('selfSupply')
  expect(heat.selectedOptions[0]?.textContent).toBe('Mieter heizt selbst (eigener Vertrag für Brennstoff, Wärme oder Strom)')
  const cold = within(dialog).getByRole('combobox', { name: /Betriebskosten/ })
  if (!(cold instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect([...cold.options].map((o) => o.value)).not.toContain('selfSupply')
  expect(within(dialog).getByText(/§ 6 Abs\. 2 Satz 6 CO2KostAufG/)).toBeTruthy()
  // Durchsicht S-2: welche Heizung, angezeigt wie gespeichert.
  const kind = within(dialog).getByRole('combobox', { name: /Welche Heizung betreibt der Mieter selbst/ })
  if (!(kind instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(kind.value).toBe('central')
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ heatingModel: 'selfSupply', selfSupplyKind: 'central', costModel: null })
})

// ---------- IBAN des Mieters (#279) ----------

const ibanField = () => screen.getByLabelText<HTMLInputElement>(/Mieter-IBAN/)
const openTenancy = async (name: string) => {
  await screen.findByText(name, undefined, SLOW)
  fireEvent.click(rowOf(name).getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
}

test('IBAN: eine neue ungültige steht nach dem Verlassen am Feld und wird nicht gespeichert', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  fireEvent.change(ibanField(), { target: { value: 'DE00 3704 0044 0532 0130 00' } })
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.blur(ibanField())
  expect(screen.getByRole('alert').textContent).toMatch(/Prüfziffer stimmt nicht/)
  expect(ibanField().getAttribute('aria-invalid')).toBe('true')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/^Die IBAN des Mieters ist nicht gültig\./)).toBeTruthy()
  expect(sent.filter((s) => s.method === 'PUT')).toEqual([])
})

test('IBAN: eine gültige wird in Vierergruppen angezeigt und normiert gespeichert', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  fireEvent.change(ibanField(), { target: { value: 'de89370400440532013000' } })
  fireEvent.blur(ibanField())
  expect(ibanField().value).toBe('DE89 3704 0044 0532 0130 00')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body.iban).toBe('DE89370400440532013000'))
})

test('IBAN: eine gespeicherte ungültige steht als Hinweis da und blockiert das Speichern nicht', async () => {
  page([tenancy('t1', 'Müller', { iban: 'de00 1111' })])
  await openTenancy('Müller')
  expect(ibanField().value).toBe('de00 1111')
  expect(screen.getByText(/^Die gespeicherte IBAN ist vermutlich falsch eingetragen\./)).toBeTruthy()
  fireEvent.blur(ibanField())
  expect(screen.queryByRole('alert')).toBeNull()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body.iban).toBe('de00 1111'))
})

// Durchsicht K3 (#96 PR 2): Kennzahl 62 fragt nach Wohnzwecken; eine Garage an die Tochter zählt nicht.
test('Angehörige: das Kästchen sagt „zu Wohnzwecken“ und speichert relative', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  const box = screen.getByLabelText<HTMLInputElement>(/An Angehörige zu Wohnzwecken vermietet/)
  fireEvent.click(box)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body.relative).toBe(true))
})

// ---------- Vorzeitiges Ende der Verteilung am Objekt (§ 82b Abs. 2 EStDV, #262 PR 4) ----------

const SPREAD_REST = 'Verkauft, verschenkt, vererbt oder Vermietung beendet im Jahr'
const DACH: CostItem = { id: 'dach', propertyId: 'objekt-1', period: periodKey('2026-01'), category: 'Nicht umlagefähig', description: 'Dachsanierung', amountCents: 1_000_000, key: 'area', spreadYears: 5 }

test('Ende der Verteilung: ohne verteilte Position kein Feld', async () => {
  showTab('objekt')
  costItems = [{ ...DACH, spreadYears: undefined }]
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const dialog = screen.getByRole('dialog', { name: 'Objekt bearbeiten' })
  await vi.waitFor(() => expect(within(dialog).getByLabelText('Adresse')).toBeTruthy())
  // Die Kosten sind geladen (sonst wäre das Fehlen nichts wert): das Fenster fragt sie beim Öffnen ab.
  expect(within(dialog).queryByLabelText(SPREAD_REST)).toBeNull()
})

test('Ende der Verteilung: mit verteilter Position das Feld, angezeigt wie gespeichert, Rückfrage und bestätigt gesendet', async () => {
  showTab('objekt')
  costItems = [DACH]
  spreadRestYear = 2035
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const dialog = screen.getByRole('dialog', { name: 'Objekt bearbeiten' })
  const select = await within(dialog).findByLabelText(SPREAD_REST, undefined, SLOW) as HTMLSelectElement
  // Der angezeigte Wert ist der gespeicherte, auch außerhalb der Jahre der Verteilung.
  expect(select.value).toBe('2035')
  expect(select.selectedOptions[0]?.textContent).toBe('2035')
  expect([...select.options].map((o) => o.value)).toEqual(['', '2026', '2027', '2028', '2029', '2030', '2035'])
  // Durchsicht S1: Schenkung als Auslegung, die Richtlinie überholt, kein Rat, das Feld leer zu lassen.
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Mehr dazu' }).at(-1)!)
  expect(dialog.textContent).toMatch(/R 21\.1 Abs\. 6 Sätze 2 und 3 EStR 2012/)
  expect(dialog.textContent).not.toMatch(/Feld leer/)
  fireEvent.change(select, { target: { value: '2027' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  const ask = await screen.findByRole('alertdialog', { name: 'Verteilung für die Steuer ändert sich' }, SLOW)
  expect(ask.textContent).toMatch(/„Dachsanierung“: Abzug 2026 bis 2027 \(Rest 2027\) statt 2026 bis 2030\./)
  expect(sent.filter((x) => x.method === 'PUT')).toEqual([])
  fireEvent.click(within(ask).getByRole('button', { name: 'So speichern' }))
  await vi.waitFor(() => expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ spreadRestYear: 2027, confirmSpread: true }))
})

test('Ende der Verteilung: abgebrochene Rückfrage sendet nichts; ohne Änderung des Jahres geht es nicht mit', async () => {
  showTab('objekt')
  costItems = [DACH]
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const dialog = screen.getByRole('dialog', { name: 'Objekt bearbeiten' })
  const select = await within(dialog).findByLabelText(SPREAD_REST, undefined, SLOW) as HTMLSelectElement
  expect(select.value).toBe('')
  fireEvent.change(select, { target: { value: '2028' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', undefined, SLOW)).getByRole('button', { name: 'Abbrechen' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await vi.waitFor(() => expect((within(dialog).getByRole('button', { name: 'Speichern' }) as HTMLButtonElement).disabled).toBe(false))
  expect(sent.filter((x) => x.method === 'PUT')).toEqual([])
  fireEvent.change(select, { target: { value: '' } })
  fireEvent.change(within(dialog).getByLabelText('Adresse'), { target: { value: 'Weg 9' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((x) => x.method === 'PUT')?.body.address).toBe('Weg 9'))
  expect('spreadRestYear' in (sent.find((x) => x.method === 'PUT')?.body ?? {})).toBe(false)
})

test('Ende der Verteilung: ein gespeichertes Jahr außerhalb bleibt wählbar, auch nach einer anderen Wahl (K1)', async () => {
  showTab('objekt')
  costItems = [DACH]
  spreadRestYear = 2035
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const select = await within(screen.getByRole('dialog', { name: 'Objekt bearbeiten' })).findByLabelText(SPREAD_REST, undefined, SLOW) as HTMLSelectElement
  fireEvent.change(select, { target: { value: '2027' } })
  expect([...select.options].map((o) => o.value)).toContain('2035')
  fireEvent.change(select, { target: { value: '2035' } })
  expect(select.value).toBe('2035')
})

// Durchsicht S4: Sind die Kosten beim Öffnen nicht (oder leer) geladen, fragt der Server; seine Rückfrage wird die der Seite.
const serverAsks = { status: 409, body: { error: 'Satz des Servers zur Verteilung.', question: 'spread' } }
const clearRestYear = async () => {
  costItems = []
  spreadRestYear = 2027
  putReplies = [serverAsks]
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const dialog = screen.getByRole('dialog', { name: 'Objekt bearbeiten' })
  fireEvent.change(await within(dialog).findByLabelText(SPREAD_REST, undefined, SLOW), { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  const ask = await screen.findByRole('alertdialog', { name: 'Verteilung für die Steuer ändert sich' }, SLOW)
  expect(ask.textContent).toMatch(/Satz des Servers zur Verteilung\./)
  return ask
}

test('Ende der Verteilung: Rückfrage des Servers (409), „So speichern“ sendet ein zweites PUT mit confirmSpread', async () => {
  showTab('objekt')
  const ask = await clearRestYear()
  expect(sent.filter((x) => x.method === 'PUT')).toHaveLength(1)
  expect(sent[0]?.body).toMatchObject({ spreadRestYear: null })
  expect('confirmSpread' in (sent[0]?.body ?? {})).toBe(false)
  fireEvent.click(within(ask).getByRole('button', { name: 'So speichern' }))
  await vi.waitFor(() => expect(sent.filter((x) => x.method === 'PUT')).toHaveLength(2))
  expect(sent[1]?.body).toMatchObject({ spreadRestYear: null, confirmSpread: true })
})

test('Ende der Verteilung: Rückfrage des Servers abgebrochen, kein zweites PUT', async () => {
  showTab('objekt')
  const ask = await clearRestYear()
  fireEvent.click(within(ask).getByRole('button', { name: 'Abbrechen' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  await new Promise((r) => setTimeout(r, 50))
  expect(sent.filter((x) => x.method === 'PUT')).toHaveLength(1)
})

test('Ende der Verteilung: scheitert das Laden der Kosten, steht eine Meldung da (K5)', async () => {
  showTab('objekt')
  costItemsFail = true
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  expect(await within(screen.getByRole('dialog', { name: 'Objekt bearbeiten' })).findByText(/Die Kosten des Objekts ließen sich nicht laden/, undefined, SLOW)).toBeTruthy()
})

// ---------- Abweichende IBAN des Objekts (#279) ----------

test('Objekt: eine gespeicherte ungültige IBAN steht als Hinweis da und blockiert das Speichern nicht', async () => {
  showTab('objekt')
  propertyIban = 'DE00 3333'
  page()
  // Schon die Karte sagt es, ohne das Fenster zu öffnen.
  expect(await screen.findByText(/DE00 3333 \(vermutlich falsch eingetragen, bitte prüfen\)/, undefined, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten (Objekt)' }))
  const dialog = screen.getByRole('dialog', { name: 'Objekt bearbeiten' })
  expect(within(dialog).getByText(/^Die gespeicherte IBAN ist vermutlich falsch eingetragen\./)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText('Adresse'), { target: { value: 'Weg 9' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ iban: 'DE00 3333', address: 'Weg 9' }))
})

test('Objekt: eine neue ungültige IBAN wird nicht gespeichert, eine gültige normiert', async () => {
  showTab('objekt')
  propertyIban = 'DE89370400440532013000'
  page()
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten (Objekt)' }, SLOW))
  const feld = await screen.findByDisplayValue('DE89 3704 0044 0532 0130 00', undefined, SLOW)
  fireEvent.change(feld, { target: { value: 'DE89 3704 0044 0532 0130 01' } })
  fireEvent.blur(feld)
  expect(screen.getByRole('alert').textContent).toMatch(/Prüfziffer/)
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/^Die abweichende IBAN des Objekts ist nicht gültig\./)).toBeTruthy()
  expect(sent).toEqual([])
  fireEvent.change(feld, { target: { value: 'gb82 west 1234 5698 7654 32' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body.iban).toBe('GB82WEST12345698765432'))
})

test('IBAN: wechselt der Dialog zu einem anderen Mietverhältnis, beginnt das Feld von vorn', async () => {
  page([tenancy('t1', 'Müller'), tenancy('t2', 'Schmidt', { unitId: 'u2' })])
  await openTenancy('Müller')
  fireEvent.change(ibanField(), { target: { value: 'DE00 1' } })
  fireEvent.blur(ibanField())
  expect(screen.getByRole('alert')).toBeTruthy()
  // Ohne den Dialog zu schließen ein anderes Mietverhältnis öffnen, wie es „Hier beheben →“ tut
  fireEvent.click(rowOf('Schmidt').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByDisplayValue('Schmidt', undefined, SLOW)
  fireEvent.change(ibanField(), { target: { value: 'DE00 2' } })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('IBAN: ist die gespeicherte ungültig, sind die „Weiteren Angaben“ aufgeklappt, sonst nicht', async () => {
  page([tenancy('t1', 'Müller', { iban: 'de00 1111' }), tenancy('t2', 'Schmidt', { unitId: 'u2', iban: 'DE89370400440532013000' })])
  const details = () => {
    const el = screen.getByText(/^Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung/).closest('details')
    if (!el) throw new Error('kein details')
    return el
  }
  await openTenancy('Müller')
  expect(details().open).toBe(true)
  fireEvent.click(screen.getByText('Abbrechen'))
  await openTenancy('Schmidt')
  expect(details().open).toBe(false)
})

// Safari auf dem Mac und Firefox kennen <input type="month"> nicht; in die Staffeln ließ sich dort nichts
// Brauchbares eingeben (#287). Seit #346 Schritt 5 ist es das Monatsfeld: ein Textfeld mit Raster.
const monthFields = (root: HTMLElement, label: string) => within(root).getAllByRole('textbox', { name: label }) as HTMLInputElement[]

test('Staffeln: das Monatsfeld zeigt den gespeicherten Monat, getippt wird gespeichert, was dasteht', async () => {
  page([tenancy('t1', 'Müller', { baseRents: [{ from: '2025-01', monthlyCents: 80000 }], prepayments: [{ from: '2025-01', monthlyCents: 15000 }] })])
  const [edit] = await screen.findAllByRole('button', { name: /^Mietverhältnis bearbeiten/i }, SLOW)
  if (!edit) throw new Error('kein Bearbeiten-Knopf')
  fireEvent.click(edit)
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const [rent] = monthFields(dialog, 'Kaltmiete gültig ab')
  const [pre] = monthFields(dialog, 'Vorauszahlung gültig ab')
  if (!rent || !pre) throw new Error('Monatsfelder fehlen')
  expect([rent.value, pre.value]).toEqual(['Januar 2025', 'Januar 2025'])
  fireEvent.change(rent, { target: { value: '3.2025' } })
  fireEvent.change(pre, { target: { value: 'Apr 25' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(true))
  const body = sent.find((s) => s.url.startsWith('/api/tenancies'))?.body
  expect(body?.baseRents).toEqual([{ from: '2025-03', monthlyCents: 80000 }])
  expect(body?.prepayments).toEqual([{ from: '2025-04', monthlyCents: 15000 }])
})

test('Staffeln: leer gilt ab Einzug, ein Monat ohne Jahr wird am Feld und in der Sammelmeldung gemeldet', async () => {
  page([tenancy('t1', 'Müller', { start: '2025-02-01', baseRents: [{ from: '2025-02', monthlyCents: 80000 }] })])
  const [edit] = await screen.findAllByRole('button', { name: /^Mietverhältnis bearbeiten/i }, SLOW)
  if (!edit) throw new Error('kein Bearbeiten-Knopf')
  fireEvent.click(edit)
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const [month] = monthFields(dialog, 'Kaltmiete gültig ab')
  if (!month) throw new Error('Monatsfeld fehlt')

  fireEvent.change(month, { target: { value: 'März' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  // am Feld die kurze Fassung, in der Sammelmeldung mit Ort, der Text bleibt stehen
  expect(await within(dialog).findByText('Kaltmiete, Zeile 1: Geben Sie zum Monat auch das Jahr ein, etwa „3.2025“.', undefined, SLOW)).toBeTruthy()
  expect(month.getAttribute('aria-invalid')).toBe('true')
  expect(within(dialog).getByText('Jahr fehlt')).toBeTruthy()
  expect(month.value).toBe('März')
  expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(false)

  fireEvent.change(month, { target: { value: '' } })
  expect(month.getAttribute('aria-invalid')).toBeNull()
  expect(month.placeholder).toBe('ab Einzug')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(true))
  expect(sent.find((s) => s.url.startsWith('/api/tenancies'))?.body.baseRents).toEqual([{ from: '2025-02', monthlyCents: 80000 }])
})

test('Staffeln: bei Einzug am 15. steht unter der Kaltmiete der Anteil im Einzugsmonat, beim 1. nicht', async () => {
  page([tenancy('t1', 'Müller', { start: '2026-10-15', baseRents: [{ from: '2026-10', monthlyCents: 80000 }] })])
  const [edit] = await screen.findAllByRole('button', { name: /^Mietverhältnis bearbeiten/i }, SLOW)
  if (!edit) throw new Error('kein Bearbeiten-Knopf')
  fireEvent.click(edit)
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(within(dialog).getByText(/Einzug am 15\.10\.2026: Im Oktober 2026 zählen 17 von 31 Tagen, also 438,71\s€ statt 800,00\s€\./)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText(/^Einzug/), { target: { value: '2026-10-01' } })
  expect(within(dialog).queryByText(/zählen \d+ von \d+ Tagen/)).toBeNull()
})

// Durchsicht von #287: Eine Mieterhöhung ohne Monat galt „ab Einzug“; gesendet wurden zwei Einträge
// zum Einzugsmonat, und nach „es gilt der letzte“ galten 900 € rückwirkend ab Einzug.
test('Staffeln: eine Mieterhöhung ohne Monat wird nicht gespeichert, „ab Einzug“ gibt es nur in der ersten Zeile', async () => {
  page([tenancy('t1', 'Müller', { start: '2025-02-01', baseRents: [{ from: '2025-02', monthlyCents: 80000 }] })])
  const [edit] = await screen.findAllByRole('button', { name: /^Mietverhältnis bearbeiten/i }, SLOW)
  if (!edit) throw new Error('kein Bearbeiten-Knopf')
  fireEvent.click(edit)
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const add = within(dialog).getByRole('button', { name: '+ Mieterhöhung ab Monat …' })
  fireEvent.click(add)
  const group = add.parentElement
  if (!group) throw new Error('keine Feldgruppe der Kaltmiete')
  const [first, second] = monthFields(group, 'Kaltmiete gültig ab')
  const amounts = within(group).getAllByRole('textbox', { name: 'Betrag €/Monat' }) as HTMLInputElement[]
  const amount = amounts[1]
  if (!first || !second || !amount) throw new Error('zweite Zeile fehlt')
  // nur die erste Zeile darf leer „ab Einzug“ heißen
  expect(first.value).toBe('Februar 2025')
  expect(second.placeholder).not.toBe('ab Einzug')
  fireEvent.change(amount, { target: { value: '900,00' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  expect(await within(dialog).findByText('Kaltmiete, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.', undefined, SLOW)).toBeTruthy()
  expect(second.getAttribute('aria-invalid')).toBe('true')
  expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(false)
})

// #287: Auch die Staffel der Heizvorauszahlung war ein `type="month"`. Das Feld zeigt den gespeicherten
// Monat, und gespeichert wird, was es zeigt; das Raster wählt ebenso.
// Durchsicht K3: Die Meldungen hängen am Index der Zeile. Wird danach eine Zeile entfernt, rückte die Meldung an
// die nachgerückte Zeile; das Entfernen nimmt die Meldungen deshalb weg (das Speichern prüft neu).
test('Staffeln: nach dem Entfernen einer Zeile steht keine Meldung an der nachgerückten', async () => {
  page([tenancy('t1', 'Müller', { start: '2025-02-01', baseRents: [{ from: '2025-02', monthlyCents: 80000 }] })])
  await openTenancy('Müller')
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const add = within(dialog).getByRole('button', { name: '+ Mieterhöhung ab Monat …' })
  fireEvent.click(add)
  const group = add.parentElement
  if (!group) throw new Error('keine Feldgruppe der Kaltmiete')
  const amounts = within(group).getAllByRole('textbox', { name: 'Betrag €/Monat' }) as HTMLInputElement[]
  const amount = amounts[1]
  if (!amount) throw new Error('zweite Zeile fehlt')
  fireEvent.change(amount, { target: { value: '900,00' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  expect(await within(dialog).findByText('Kaltmiete, Zeile 2: Geben Sie den Monat ein, ab dem der Betrag gilt.', undefined, SLOW)).toBeTruthy()
  fireEvent.click(within(group).getAllByRole('button', { name: 'Zeile entfernen' })[0] as HTMLElement)
  const [left] = monthFields(group, 'Kaltmiete gültig ab')
  expect(left?.getAttribute('aria-invalid')).toBeNull()
  expect(within(dialog).queryByText(/Kaltmiete, Zeile 2/)).toBeNull()
})

test('Heizvorauszahlung: Monatsfeld und Raster, gespeichert wie gezeigt', async () => {
  page([tenancy('t1', 'Müller', { prepayments: [{ from: '2025-01', monthlyCents: 16500 }], heatingPrepayments: [{ from: '2025-05', monthlyCents: 11500 }] })])
  await openTenancy('Müller')
  const monat = screen.getByRole('textbox', { name: 'Heizvorauszahlung gültig ab' }) as HTMLInputElement
  expect(monat.value).toBe('Mai 2025')
  const raster = monat.parentElement?.querySelector('button')
  if (!raster) throw new Error('kein Knopf für das Raster')
  fireEvent.click(raster)
  fireEvent.click(screen.getByRole('gridcell', { name: 'Jun (Juni 2025)' }))
  expect(monat.value).toBe('Juni 2025')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(true))
  expect(sent.find((s) => s.url.startsWith('/api/tenancies'))?.body.heatingPrepayments).toEqual([{ from: '2025-06', monthlyCents: 11500 }])
})

test('Personen-Staffel: die Beschriftung nennt die Staffel', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  expect((screen.getByLabelText('Personenzahl gültig ab') as HTMLInputElement).value).toBe('2025-01-01')
})

// Durchsicht von fix/monatsauswahl, Kann 3: Ein gespeicherter Wert mit Tag zeigte „ab Einzug“. Das Monatsfeld
// zeigt ihn, wie er gespeichert ist, und das Speichern meldet ihn, statt ihn als Februar zu deuten.
test('Staffeln: ein gespeicherter Wert, der kein Monat ist, steht im Feld und wird nicht still gespeichert', async () => {
  page([tenancy('t1', 'Müller', { baseRents: [{ from: '2024-02-15', monthlyCents: 80000 }] })])
  await openTenancy('Müller')
  const monat = screen.getByRole('textbox', { name: 'Kaltmiete gültig ab' }) as HTMLInputElement
  expect(monat.value).toBe('2024-02-15')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/Kaltmiete, Zeile 1: Hier zählt nur der Monat ab dem Ersten/, undefined, SLOW)).toBeTruthy()
  expect(sent.some((s) => s.url.startsWith('/api/tenancies'))).toBe(false)
})

// Durchsicht K5 (#346, Schritt 2): Das IBAN-Feld schreibt die IBAN beim Verlassen um (getrimmt, in
// Vierergruppen). Das ist keine Änderung des Mietverhältnisses; Esc schließt danach ohne Rückfrage.
test('Seitenfenster Mietverhältnis: Umschreiben der IBAN beim Verlassen ist keine Änderung', async () => {
  page([tenancy('t1', 'Beispiel', { iban: ' de12 3 ' })])
  fireEvent.click(await screen.findByRole('button', { name: /^Mietverhältnis bearbeiten/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const iban = within(dialog).getByLabelText(/Mieter-IBAN/) as HTMLInputElement
  fireEvent.click(iban)
  iban.focus()
  fireEvent.blur(iban)
  await vi.waitFor(() => expect(iban.value).toBe('de12 3'))
  within(dialog).getByLabelText(/Mieter-IBAN/).focus()
  press('Escape')
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

// ---------- Nutzungswechsel (#259) ----------

test('Nutzungswechsel: eine Zeile ohne Tag meldet sich, mit Tag geht die Staffel im Rumpf mit', async () => {
  showTab('wohnungen')
  const dialog = await openUnit()
  fireEvent.click(within(dialog).getByRole('button', { name: /Wechsel ab Datum/ }))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  expect((await within(dialog).findAllByText(/Datum fehlt/, undefined, SLOW)).length).toBeGreaterThan(0)
  expect(sent).toEqual([])
  fireEvent.change(within(dialog).getByLabelText(/Neue Nutzung ab/), { target: { value: '2025-07-01' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ participates: true, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] })
})

test('Nutzungswechsel: die Liste nennt den Tag und die neue Nutzung', async () => {
  showTab('wohnungen')
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={[{ ...UNITS[0]!, usageChanges: [{ from: '2025-07-01', usage: 'eigen' }] }, UNITS[1]!]} tenancies={[]} settings={null} reload={async () => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  expect(await screen.findByText('vermietet bis 30.06.2025 · ab 01.07.2025 Eigennutzung', undefined, SLOW)).toBeTruthy()
})

// ---------- Art der Einheit (#316, #697) ----------

test('Art der Einheit: die Auswahl zeigt das Gespeicherte, ohne Wahl „nicht gewählt“', async () => {
  showTab('wohnungen')
  const dialog = await openUnit([{ ...UNITS[0]!, kind: 'gewerbe' }, UNITS[1]!])
  const select = within(dialog).getByLabelText<HTMLSelectElement>(/Was ist diese Einheit/)
  expect(select.value).toBe('gewerbe')
  expect(select.selectedOptions[0]?.textContent).toBe('Gewerbe (Laden, Praxis, Büro)')
  cleanup()
  const blank = await openUnit()
  const none = within(blank).getByLabelText<HTMLSelectElement>(/Was ist diese Einheit/)
  expect(none.value).toBe('')
  expect(none.selectedOptions[0]?.textContent).toBe('nicht gewählt')
})

test('Art der Einheit: bei Gewerbe heißt die Fläche Nutzfläche, Personen entfallen', async () => {
  showTab('wohnungen')
  const dialog = await openUnit([{ ...UNITS[0]!, participates: false, selfUsed: true, selfPersons: 2 }, UNITS[1]!])
  expect(within(dialog).getByLabelText(/Wohnfläche/)).toBeTruthy()
  expect(within(dialog).getByLabelText(/Personen im eigenen Haushalt/)).toBeTruthy()
  fireEvent.change(within(dialog).getByLabelText(/Was ist diese Einheit/), { target: { value: 'gewerbe' } })
  expect(within(dialog).getByLabelText(/Nutzfläche/)).toBeTruthy()
  expect(within(dialog).queryByLabelText(/Personen im eigenen Haushalt/)).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ kind: 'gewerbe', selfPersons: null })
})

test('Art der Einheit: neue Einheit ohne Wahl schickt null', async () => {
  showTab('wohnungen')
  page()
  fireEvent.click(await screen.findByRole('button', { name: /Wohnung anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(within(dialog).getByLabelText<HTMLSelectElement>(/Was ist diese Einheit/).value).toBe('')
  fireEvent.change(within(dialog).getByLabelText(/^Name/), { target: { value: 'Garage 1' } })
  fireEvent.change(within(dialog).getByLabelText(/Wohnfläche/), { target: { value: '0' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Anlegen$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ kind: null, kindChanges: [] })
})

// ---------- Anrede im Brief (#415, Teil 2) ----------

test('Anrede im Brief: Vorschlag aus dem Namen, gespeichert mit dem Mietverhältnis, leer als null', async () => {
  page([tenancy('t1', 'Müller', { letterSalutation: 'Sehr geehrte Frau Müller' })])
  await openTenancy('Müller')
  const field = screen.getByLabelText<HTMLInputElement>(/Anrede im Brief/)
  expect(field.value).toBe('Sehr geehrte Frau Müller')
  expect(field.placeholder).toBe('Guten Tag Müller,')
  fireEvent.change(field, { target: { value: '' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ letterSalutation: null }))
})

// Durchsicht K3: Wandert eine gespeicherte Zeile unter „Frühere“ (Auszug in der Vergangenheit), wird sie neu eingehängt.
// Der Abschnitt klappt auf, und der Fokus steht auf ihrem ✎, nicht auf body.
test('Mietverhältnisse: wandert die gespeicherte Zeile unter „Frühere“, klappt der Abschnitt auf und der Fokus folgt ihr', async () => {
  const before = [tenancy('t1', 'Zieht aus', { prepayments: [{ from: '2025-01', monthlyCents: 25000 }] }), tenancy('t2', 'Bleibt', { unitId: 'u2' })]
  const after = [{ ...before[0] as Tenancy, end: '2025-06-30' }, before[1] as Tenancy]
  function Host() {
    const [list, setList] = useState<Tenancy[]>(before)
    return <Stammdaten units={UNITS} tenancies={list} settings={null} reload={async () => { setList(after) }} />
  }
  const { container } = render(<PeriodProvider><PropertyProvider><UIProvider><Host /></UIProvider></PropertyProvider></PeriodProvider>)
  await screen.findByText('Zieht aus', undefined, SLOW)
  fireEvent.click(rowOf('Zieht aus').getByRole('button', { name: /^Mietverhältnis bearbeiten/ }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(screen.getByText('Frühere Mietverhältnisse (1)')).toBeTruthy())
  const details = container.querySelector('details:has(table.tenancy-table)') as HTMLDetailsElement | null
  await vi.waitFor(() => expect(details?.open).toBe(true))
  await vi.waitFor(() => expect(document.activeElement).toBe(rowOf('Zieht aus').getByRole('button', { name: /^Mietverhältnis bearbeiten/ })))
})

// ---------- Fälligkeit der Miete (#334) ----------

const rentDueSelect = (dialog: HTMLElement): HTMLSelectElement => {
  const select = within(dialog).getByRole('combobox', { name: /Fälligkeit der Miete/ })
  if (!(select instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  return select
}

test('Fälligkeit: die Auswahl zeigt den gespeicherten Wert, auch „Wie im Gesetz“ beim Altvertrag mit seiner Regel', async () => {
  page([
    tenancy('t1', 'Fest', { rentDue: 'dayOfMonth', rentDueDay: 15, firstRentAtStart: true }),
    tenancy('t2', 'Alt', { unitId: 'u2', start: '1998-04-01', contractDate: '1998-03-15', personHistory: [{ from: '1998-04-01', persons: 1 }] }),
  ])
  await openTenancy('Fest')
  let dialog = screen.getByRole('dialog')
  let select = rentDueSelect(dialog)
  expect(select.value).toBe('dayOfMonth')
  expect(select.selectedOptions[0]?.textContent).toBe('An einem festen Tag des Monats')
  expect(within(dialog).getByLabelText<HTMLInputElement>(/Tag des Monats/).value).toBe('15')
  expect(within(dialog).getByLabelText<HTMLInputElement>('Erste Miete schon bei Mietbeginn fällig').checked).toBe(true)
  expect(within(dialog).getByText(/nicht höchstrichterlich geklärt/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
  cleanup()

  page([tenancy('t2', 'Alt', { start: '1998-04-01', contractDate: '1998-03-15', personHistory: [{ from: '1998-04-01', persons: 1 }] })])
  await openTenancy('Alt')
  dialog = screen.getByRole('dialog')
  select = rentDueSelect(dialog)
  expect(select.value).toBe('')
  expect(select.selectedOptions[0]?.textContent).toBe('Wie im Gesetz')
  expect(within(dialog).getByText(/im Voraus zu zahlen ist, wählen Sie „Zu Beginn, spätestens am 3. Werktag“/)).toBeTruthy()
  expect([...select.options].map((o) => o.value)).toEqual(['', 'startWorkday', 'dayOfMonth', 'inArrears'])
  // Den Tag gibt es nur beim festen Tag.
  expect(within(dialog).queryByLabelText(/Tag des Monats/)).toBeNull()
})

test('Fälligkeit: Speichern schickt nur, was sich geändert hat; ein fester Tag ohne Tag wird am Feld gemeldet', async () => {
  page([tenancy('t1', 'Becker', { rentDue: 'dayOfMonth', rentDueDay: 15 })])
  await openTenancy('Becker')
  let dialog = screen.getByRole('dialog')
  // Nichts geändert: keine Felder der Fälligkeit im Rumpf.
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(Object.keys(sent[0]?.body ?? {}).filter((k) => k.startsWith('rentDue') || k === 'firstRentAtStart')).toEqual([])
  sent = []
  await openTenancy('Becker')
  dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByLabelText<HTMLInputElement>(/Tag des Monats/), { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  expect(await within(dialog).findAllByText(/Geben Sie den Tag des Monats ein/)).not.toHaveLength(0)
  expect(sent).toHaveLength(0)
  fireEvent.change(within(dialog).getByLabelText<HTMLInputElement>(/Tag des Monats/), { target: { value: '3' } })
  fireEvent.click(within(dialog).getByLabelText('Erste Miete schon bei Mietbeginn fällig'))
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ rentDueDay: 3, firstRentAtStart: true })
  expect('rentDue' in (sent[0]?.body ?? {})).toBe(false)
  // Zurück auf „Wie im Gesetz“: null.
  sent = []
  await openTenancy('Becker')
  dialog = screen.getByRole('dialog')
  fireEvent.change(rentDueSelect(dialog), { target: { value: '' } })
  expect(rentDueSelect(dialog).value).toBe('')
  fireEvent.click(within(dialog).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(sent).toHaveLength(1))
  expect(sent[0]?.body).toMatchObject({ rentDue: null })
})

// ---------- Kaution (#228, Teil 1) ----------

const selectOf = (label: string): HTMLSelectElement => {
  const el = within(screen.getByRole('dialog')).getByLabelText(label)
  if (!(el instanceof HTMLSelectElement)) throw new Error(`${label} ist keine Auswahl`)
  return el
}
const tenancyBody = () => sent.filter((s) => s.url.startsWith('/api/tenancies')).at(-1)?.body

test('Kaution: ohne Kautionsbuchung bleibt alles wie bisher', async () => {
  page([tenancy('t1', 'Erika', { depositCents: 240000, depositStatus: 'erhalten', baseRents: [{ from: '2025-01', monthlyCents: 80000 }] })])
  await screen.findByText('Erika', undefined, SLOW)
  expect(rowOf('Erika').getByText('erhalten')).toBeTruthy()
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  const status = selectOf('Kautionsstatus')
  expect(status.disabled).toBe(false)
  expect(status.value).toBe('erhalten')
  fireEvent.change(status, { target: { value: 'teilweise' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ depositCents: 240000, depositStatus: 'teilweise', depositForm: null })
})

// Durchsicht #1169, S1: Das gesperrte Feld sagt dasselbe wie die Marke in der Liste
test.each([['handedOver', 'an den Erwerber übergeben'], ['applied', 'abgerechnet'], ['refunded', 'zurückgezahlt']] as const)('Kaution: nach %s zeigt das gesperrte Feld „%s“', async (kind, label) => {
  depositEntries = [{ id: 'd1', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 80000 }, { id: 'd2', tenancyId: 't1', date: '2025-06-05', kind, amountCents: 80000, ...(kind === 'applied' ? { purpose: 'damage' as const } : {}) }]
  page([tenancy('t1', 'Erika', { depositCents: 80000, baseRents: [{ from: '2025-01', monthlyCents: 80000 }] })])
  await screen.findByText('Erika', undefined, SLOW)
  expect(await rowOf('Erika').findByText(label, undefined, SLOW)).toBeTruthy()
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  expect(selectOf('Kautionsstatus').selectedOptions[0]?.textContent).toBe(label)
})

test('Kaution: mit Buchungen ergibt sich der Stand, das Auswahlfeld ist gesperrt und wird nicht gesendet', async () => {
  depositEntries = [{ id: 'd1', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 80000 }]
  page([tenancy('t1', 'Erika', { depositCents: 240000, depositStatus: 'offen', baseRents: [{ from: '2025-01', monthlyCents: 80000 }] })])
  await screen.findByText('Erika', undefined, SLOW)
  // Die Marke kommt aus den Buchungen, nicht aus dem gespeicherten „offen“.
  expect(await rowOf('Erika').findByText('teilweise erhalten', undefined, SLOW)).toBeTruthy()
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  expect(selectOf('Kautionsstatus').disabled).toBe(true)
  // Das gesperrte Feld zeigt den Stand aus den Buchungen, wie die Zeile der Liste, nicht den gespeicherten (Durchsicht W1).
  expect(selectOf('Kautionsstatus').value).toBe('teilweise')
  expect(within(screen.getByRole('dialog')).getByText(/ergibt sich aus den Kautionsbuchungen/)).toBeTruthy()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ depositCents: 240000 })
  expect(Object.hasOwn(tenancyBody() ?? {}, 'depositStatus')).toBe(false)
})

test('Kaution: der Knopf „Kaution führen“ öffnet das Seitenfenster', async () => {
  page([tenancy('t1', 'Erika', { depositCents: 240000 })])
  await screen.findByText('Erika', undefined, SLOW)
  await chooseAction(rowOf('Erika').getByRole('button', { name: /^Mehr/ }), 'Kaution führen')
  expect(await screen.findByRole('dialog', { name: 'Kaution führen: Erika' }, SLOW)).toBeTruthy()
})

test('Kaution: auch ohne vereinbarte Höhe lässt sich die Kaution führen', async () => {
  page([tenancy('t1', 'Erika')])
  await screen.findByText('Erika', undefined, SLOW)
  // Ohne Höhe und ohne Buchung keine Marke, aber der Knopf: Sonst ließe sich die erste Buchung nicht anlegen (Durchsicht G4).
  expect(rowOf('Erika').queryByText('offen')).toBeNull()
  await chooseAction(rowOf('Erika').getByRole('button', { name: /^Mehr/ }), 'Kaution führen')
  expect(await screen.findByRole('dialog', { name: 'Kaution führen: Erika' }, SLOW)).toBeTruthy()
})

test('Kaution: die Rückfrage beim Löschen nennt die Kautionsbuchungen', async () => {
  depositEntries = [{ id: 'd1', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 80000 }]
  page([tenancy('t1', 'Erika', { depositCents: 240000 })])
  await screen.findByText('Erika', undefined, SLOW)
  // Erst wenn die Buchungen geladen sind (die Zeile zeigt dann ihren Stand), kann die Frage sie zählen.
  await rowOf('Erika').findByText('teilweise erhalten', undefined, SLOW)
  await deleteInDrawer(rowOf('Erika').getByRole('button', { name: 'Mietverhältnis bearbeiten: Erika' }), 'Mietverhältnis bearbeiten')
  const dialog = await screen.findByRole('alertdialog', undefined, SLOW)
  // Zahl der Buchungen, der Ausweg „Auszug eintragen“ und der Verlauf (Wortlaut in tenancyModel.test.ts).
  expect(within(dialog).getByText(/werden gelöscht: 1 Kautionsbuchung\. .*Tragen Sie beim Mietverhältnis den Auszug ein.*Reiter „Verlauf“/)).toBeTruthy()
})

test('Kaution: wer die Höhe leert, leert auch den gespeicherten Stand, auch mit Buchungen', async () => {
  depositEntries = [{ id: 'd1', tenancyId: 't1', date: '2025-01-05', kind: 'received', amountCents: 80000 }]
  page([tenancy('t1', 'Erika', { depositCents: 240000, depositStatus: 'offen' })])
  await screen.findByText('Erika', undefined, SLOW)
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Kaution €'), { target: { value: '' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ depositCents: null, depositStatus: null })
})

test('Kaution: Form der Sicherheit zeigt den gespeicherten Wert, „keine Angabe“ leert', async () => {
  page([tenancy('t1', 'Erika', { depositCents: 240000, depositForm: 'pledged' })])
  await screen.findByText('Erika', undefined, SLOW)
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  const form = selectOf('Form der Sicherheit')
  expect(form.value).toBe('pledged')
  expect([...form.options].map((o) => o.value)).toEqual(['', 'account', 'pledged', 'guarantee', 'other'])
  expect(form.options[0]?.textContent).toBe('keine Angabe')
  fireEvent.change(form, { target: { value: '' } })
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ depositForm: null })
})

test('Kaution: Hinweis über drei Monatsmieten am Feld, bis zur Grenze keiner', async () => {
  page([tenancy('t1', 'Erika', { depositCents: 250000, baseRents: [{ from: '2025-01', monthlyCents: 80000 }] })])
  await screen.findByText('Erika', undefined, SLOW)
  fireEvent.click(rowOf('Erika').getByLabelText(/^Mietverhältnis bearbeiten/))
  await screen.findByText('Mietverhältnis bearbeiten', undefined, SLOW)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText(/Mehr als drei Monatsmieten ohne Betriebskosten \(2\.400,00\s€\)\. § 551 Abs\. 1 BGB erlaubt höchstens das Dreifache\./)).toBeTruthy()
  fireEvent.change(dialog.getByLabelText('Kaution €'), { target: { value: '2.400,00' } })
  expect(dialog.queryByText(/Mehr als drei Monatsmieten/)).toBeNull()
})

test('Kaution: der Sprung aus dem Cockpit öffnet das Seitenfenster des Mietverhältnisses', async () => {
  const done = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={UNITS} tenancies={[tenancy('t1', 'Erika', { end: '2020-06-30' })]} settings={null} reload={async () => {}}
            focus={{ kind: 'deposit', tenancyId: 't1' }} onFocusDone={done} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  expect(await screen.findByRole('dialog', { name: 'Kaution führen: Erika' }, SLOW)).toBeTruthy()
  expect(done).toHaveBeenCalled()
})

test('Mieterhöhung: der Sprung aus dem Cockpit öffnet das Seitenfenster des Mietverhältnisses (#191, PR 4)', async () => {
  const done = vi.fn()
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Stammdaten units={UNITS} tenancies={[tenancy('t1', 'Erika', { rentKind: 'free', rentIncreaseExcluded: false })]} settings={null} reload={async () => {}}
            focus={{ kind: 'rentIncrease', tenancyId: 't1' }} onFocusDone={done} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  expect(await screen.findByRole('dialog', { name: 'Mieterhöhung: Erika' }, SLOW)).toBeTruthy()
  expect(done).toHaveBeenCalled()
})

// ---------- Art der Miete und Art je Stufe (#191) ----------

test('Mieterhöhung: wählbar auch bei künftigem Mietende, bei vergangenem gesperrt mit Grund (Durchsicht K5, #765)', async () => {
  page([
    tenancy('t1', 'Laufend'),
    tenancy('t2', 'Gekündigt', { end: '2099-12-31' }),
    tenancy('t3', 'Ausgezogen', { start: '2015-01-01', end: '2020-12-31' }),
  ])
  await screen.findByText('Laufend', undefined, SLOW)
  const entry = async (row: string) => {
    const item = await menuEntry(rowOf(row).getByRole('button', { name: /^Mehr/ }), /^Mieterhöhung/)
    const state = { disabled: item.getAttribute('aria-disabled') === 'true', text: item.textContent }
    fireEvent.keyDown(item, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    return state
  }
  expect(await entry('Laufend')).toEqual({ disabled: false, text: 'Mieterhöhung' })
  expect(await entry('Gekündigt')).toEqual({ disabled: false, text: 'Mieterhöhung' })
  expect(await entry('Ausgezogen')).toEqual({ disabled: true, text: 'MieterhöhungNach dem Auszug ist keine Mieterhöhung mehr möglich.' })
})

test('Mieterhöhung: Art der Miete, Ausschluss und Art je Stufe zeigen den gespeicherten Wert', async () => {
  page([tenancy('t1', 'Index', {
    rentKind: 'index', rentIncreaseExcluded: false,
    baseRents: [
      { from: '2025-01', monthlyCents: 68500, reason: 'agreement', index: { month: '2024-10', value: 94.2, base: 2020 } },
      { from: '2026-03', monthlyCents: 77153, reason: 'index', index: { month: '2025-12', value: 106.1, base: 2020 } },
      { from: '2026-09', monthlyCents: 79153 },
    ],
  })])
  await openTenancy('Index')
  const kindSelect = selectOf('Art der Miete')
  expect(kindSelect.value).toBe('index')
  expect(kindSelect.selectedOptions[0]?.textContent).toBe('Indexmiete')
  expect([...kindSelect.options].map((o) => o.value)).toEqual(['', 'free', 'staggered', 'index'])
  const excluded = selectOf('Schließt der Vertrag Mieterhöhungen aus?')
  expect(excluded.value).toBe('no')
  expect(excluded.selectedOptions[0]?.textContent).toBe('Nein')
  const dialog = within(screen.getByRole('dialog'))
  const reasons = dialog.getAllByRole('combobox', { name: 'Art der Stufe' }) as HTMLSelectElement[]
  expect(reasons.map((s) => s.value)).toEqual(['agreement', 'index', ''])
  expect(reasons.map((s) => s.selectedOptions[0]?.textContent)).toEqual(['Vertragsbeginn oder Vereinbarung', 'Anpassung der Indexmiete', 'Nicht angegeben (wie Vereinbarung)'])
  expect((dialog.getAllByRole('textbox', { name: 'Indexwert' }) as HTMLInputElement[]).map((i) => i.value)).toEqual(['94,2', '106,1', ''])
  expect((dialog.getAllByRole('textbox', { name: 'Indexmonat' }) as HTMLInputElement[]).map((i) => i.value)).toEqual(['Oktober 2024', 'Dezember 2025', ''])
  expect((dialog.getAllByRole('textbox', { name: 'Basisjahr' }) as HTMLInputElement[]).map((i) => i.value)).toEqual(['2020', '2020', ''])
  // Unverändert gespeichert: Art und Indexwert gehen mit, die Stufe ohne Art bleibt ohne.
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({
    rentKind: 'index', rentIncreaseExcluded: false,
    baseRents: [
      { from: '2025-01', monthlyCents: 68500, reason: 'agreement', index: { month: '2024-10', value: 94.2, base: 2020 } },
      { from: '2026-03', monthlyCents: 77153, reason: 'index', index: { month: '2025-12', value: 106.1, base: 2020 } },
      { from: '2026-09', monthlyCents: 79153 },
    ],
  })
})

test('Mieterhöhung: ohne Angaben „nicht angegeben“, ohne Indexfelder, gesendet als null', async () => {
  page([tenancy('t1', 'Frei', { baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })])
  await openTenancy('Frei')
  expect(selectOf('Art der Miete').value).toBe('')
  expect(selectOf('Art der Miete').selectedOptions[0]?.textContent).toBe('Nicht angegeben')
  expect(selectOf('Schließt der Vertrag Mieterhöhungen aus?').value).toBe('')
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByRole('textbox', { name: 'Indexwert' })).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ rentKind: null, rentIncreaseExcluded: null, baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })
})

test('Mieterhöhung: eine neue Stufe bekommt die Art passend zur Mietart; Staffelabstand unter einem Jahr gibt einen Hinweis', async () => {
  page([tenancy('t1', 'Staffel', { rentKind: 'staggered', baseRents: [{ from: '2025-01', monthlyCents: 70000, reason: 'agreement' }] })])
  await openTenancy('Staffel')
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.click(dialog.getByRole('button', { name: /Mieterhöhung ab Monat/ }))
  const reasons = dialog.getAllByRole('combobox', { name: 'Art der Stufe' }) as HTMLSelectElement[]
  expect(reasons[1]?.value).toBe('staggered')
  expect(reasons[1]?.selectedOptions[0]?.textContent).toBe('Stufe der Staffelmiete')
  const months = monthFields(screen.getByRole('dialog'), 'Kaltmiete gültig ab')
  fireEvent.change(months[1] ?? document.body, { target: { value: '10.2025' } })
  fireEvent.change(dialog.getAllByRole('textbox', { name: 'Betrag €/Monat' })[1] ?? document.body, { target: { value: '720,00' } })
  expect(await dialog.findByText(/mindestens 12 Monate gelten/)).toBeTruthy()
  // Ein Hinweis, kein Fehler: gespeichert wird wie vereinbart.
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ baseRents: [{ from: '2025-01', monthlyCents: 70000, reason: 'agreement' }, { from: '2025-10', monthlyCents: 72000, reason: 'staggered' }] })
})

test('Mieterhöhung: eine Indexstufe bei „nach Vertrag“ wird am Feld gemeldet und nicht gesendet', async () => {
  page([tenancy('t1', 'Wechsel', { rentKind: 'index', baseRents: [{ from: '2025-01', monthlyCents: 70000, reason: 'agreement' }, { from: '2026-01', monthlyCents: 72000, reason: 'index' }] })])
  await openTenancy('Wechsel')
  fireEvent.change(selectOf('Art der Miete'), { target: { value: 'free' } })
  // Der gespeicherte Wert der Stufe bleibt sichtbar, auch wenn er zur neuen Mietart nicht passt.
  const dialog = within(screen.getByRole('dialog'))
  expect((dialog.getAllByRole('combobox', { name: 'Art der Stufe' }) as HTMLSelectElement[])[1]?.value).toBe('index')
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  expect(await dialog.findAllByText(/gibt es nur bei einer Indexmiete/)).not.toHaveLength(0)
  expect(sent).toHaveLength(0)
})

// ---------- #765 Punkt 1: die Frage nach den Betriebskosten vor den Beträgen ----------

const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const extraDetails = () => {
  const el = within(screen.getByRole('dialog')).getByText(/^Weitere Angaben/).closest('details')
  if (!el) throw new Error('kein details')
  return el
}

test('#765: „Wie zahlt der Mieter die Betriebskosten?“ steht offen vor der Kaltmiete und zeigt das gespeicherte Modell', async () => {
  page([tenancy('t1', 'Pauschal', { costModel: 'flatRate', heatingModel: 'inclusive', flatRates: [{ from: '2025-01', monthlyCents: 9000 }], baseRents: [{ from: '2025-01', monthlyCents: 70000 }] })])
  await openTenancy('Pauschal')
  const dialog = within(screen.getByRole('dialog'))
  const question = dialog.getByRole('group', { name: 'Wie zahlt der Mieter die Betriebskosten?' })
  expect(question.closest('details')).toBeNull()
  const cold = within(question).getByRole('combobox', { name: /^Betriebskosten/ }) as HTMLSelectElement
  expect(cold.value).toBe('flatRate')
  expect(cold.selectedOptions[0]?.textContent).toBe('Pauschale (keine Abrechnung)')
  const heat = within(question).getByRole('combobox', { name: /Heizung und Warmwasser/ }) as HTMLSelectElement
  expect(heat.value).toBe('inclusive')
  const rent = dialog.getAllByRole('textbox', { name: 'Kaltmiete gültig ab' })[0] ?? document.body
  expect(follows(question, rent)).toBe(true)
  // Darunter die Pauschale, offen; keine leere Vorauszahlung, denn nichts wird abgerechnet.
  const flat = dialog.getAllByRole('textbox', { name: 'Pauschale gültig ab' })[0] ?? document.body
  expect(flat.closest('details')).toBeNull()
  expect(dialog.queryByRole('textbox', { name: 'Vorauszahlung gültig ab' })).toBeNull()
  // „Weitere Angaben“ nennt das Modell nicht mehr.
  // Nacharbeit B3: Der Titel nennt die Mieterhöhung, denn Art der Miete und Ausschluss stehen darin.
  expect(extraDetails().querySelector('summary')?.textContent).toBe('Weitere Angaben - Kontakt, Kaution, Vertrag, Mieterhöhung (optional)')
  // Die Feldnamen schlicht, die Begriffe im Hilfetext darunter.
  expect(cold.getAttribute('aria-labelledby') && document.getElementById(cold.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Betriebskosten')
  expect(heat.getAttribute('aria-labelledby') && document.getElementById(heat.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Heizung und Warmwasser')
})

test('#765: in der Miete enthalten heißt kein Betragsfeld für die Betriebskosten; Abrechnung zeigt die Vorauszahlung', async () => {
  page([tenancy('t1', 'Inklusiv', { costModel: 'inclusive', heatingModel: 'inclusive' }), tenancy('t2', 'Normal', { unitId: 'u2' })])
  await openTenancy('Inklusiv')
  let dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByRole('textbox', { name: 'Vorauszahlung gültig ab' })).toBeNull()
  expect(dialog.queryByRole('textbox', { name: 'Pauschale gültig ab' })).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: 'Abbrechen' }))
  await openTenancy('Normal')
  dialog = within(screen.getByRole('dialog'))
  expect(dialog.getAllByRole('textbox', { name: 'Vorauszahlung gültig ab' })).toHaveLength(1)
  expect(dialog.queryByRole('textbox', { name: 'Pauschale gültig ab' })).toBeNull()
})

test('#765: Art der Miete und Ausschluss stehen unter „Weitere Angaben“, nicht mehr vor der Kaltmiete', async () => {
  page([tenancy('t1', 'Erika', { rentKind: 'free', baseRents: [{ from: '2025-01', monthlyCents: 70000, reason: 'agreement' }] })])
  await openTenancy('Erika')
  const details = extraDetails()
  expect(details.open).toBe(false)
  expect(details.contains(selectOf('Art der Miete'))).toBe(true)
  expect(details.contains(selectOf('Schließt der Vertrag Mieterhöhungen aus?'))).toBe(true)
  expect(selectOf('Art der Miete').value).toBe('free')
  // Bei einer Stufe ohne eigene Art fehlt „Art der Stufe“; mit einer zweiten Stufe steht sie an jeder Zeile.
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByRole('combobox', { name: 'Art der Stufe' })).toBeNull()
  fireEvent.click(dialog.getByRole('button', { name: /Mieterhöhung ab Monat/ }))
  expect(dialog.getAllByRole('combobox', { name: 'Art der Stufe' })).toHaveLength(2)
})

test('#765: Wechsel auf Pauschale bei eingetragener Vorauszahlung bietet die Übernahme an, gesendet wird die Pauschale', async () => {
  page([tenancy('t1', 'Wechsel', { prepayments: [{ from: '2025-01', monthlyCents: 15000 }] })])
  await openTenancy('Wechsel')
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.queryByRole('button', { name: 'Vorauszahlung als Pauschale übernehmen' })).toBeNull()
  fireEvent.change(dialog.getByRole('combobox', { name: /^Betriebskosten/ }), { target: { value: 'flatRate' } })
  fireEvent.change(dialog.getByRole('combobox', { name: /Heizung und Warmwasser/ }), { target: { value: 'flatRate' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Vorauszahlung als Pauschale übernehmen' }))
  expect(dialog.queryByRole('button', { name: 'Vorauszahlung als Pauschale übernehmen' })).toBeNull()
  expect(dialog.queryByRole('textbox', { name: 'Vorauszahlung gültig ab' })).toBeNull()
  expect(dialog.getByDisplayValue('150,00')).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(tenancyBody()).toBeTruthy())
  expect(tenancyBody()).toMatchObject({ costModel: 'flatRate', heatingModel: 'flatRate', prepayments: [], flatRates: [{ from: '2025-01', monthlyCents: 15000 }] })
})

// ---------- #765 Punkt 3: Angaben nur für Mieterhöhung und § 43 GModG zugeklappt ----------

test('#765: Karte „Objekt“ zeigt angespannten Wohnungsmarkt und Kappungsgrenze erst unter „Weitere Angaben“, auch im Formular', async () => {
  showTab('objekt')
  page([])
  const card = (await screen.findByRole('heading', { name: 'Objekt' }, SLOW)).closest('section') as HTMLElement
  const term = await within(card).findByText('Kappungsgrenzen-Verordnung', undefined, SLOW)
  const shown = term.closest('details')
  if (!shown) throw new Error('nicht zugeklappt')
  expect(shown.open).toBe(false)
  expect(shown.querySelector('summary')?.textContent).toMatch(/^Weitere Angaben/)
  expect(shown.textContent).toMatch(/Mieterhöhung/)
  expect(within(card).getByText('Angespannter Wohnungsmarkt').closest('details')).toBe(shown)
  // Im Formular ebenso: zu, solange nichts beantwortet ist.
  fireEvent.click(within(card).getByRole('button', { name: /^✎ Bearbeiten/ }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const tight = within(dialog).getByLabelText('Angespannter Wohnungsmarkt')
  const form = tight.closest('details')
  if (!form) throw new Error('im Formular nicht zugeklappt')
  expect(form.open).toBe(false)
  expect(form.contains(within(dialog).getByText('Kappungsgrenzen-Verordnung'))).toBe(true)
})

// ---------- #765 Nacharbeit A1: ein Wechsel des Modells löscht nie still einen Betrag ----------

const STAGES = [{ from: '2019-04', monthlyCents: 24000 }, { from: '2025-01', monthlyCents: 28000 }]
const putBody = () => sent.filter((s) => s.method === 'PUT' && s.url.startsWith('/api/tenancies/t1')).at(-1)?.body
const models = (dialog: ReturnType<typeof within>, cold: string, heat: string) => {
  fireEvent.change(dialog.getByRole('combobox', { name: /^Betriebskosten/ }), { target: { value: cold } })
  fireEvent.change(dialog.getByRole('combobox', { name: /^Heizung und Warmwasser/ }), { target: { value: heat } })
}

test('#765 A1: Übernahme als Pauschale, zurück auf Abrechnung, Speichern: Rückfrage statt stillem Verlust, Rückweg mit allen Stufen', async () => {
  page([tenancy('t1', 'Erika', { start: '2019-04-01', prepayments: STAGES })])
  await openTenancy('Erika')
  const dialog = within(screen.getByRole('dialog'))
  models(dialog, 'flatRate', 'flatRate')
  fireEvent.click(dialog.getByRole('button', { name: 'Vorauszahlung als Pauschale übernehmen' }))
  models(dialog, 'settlement', 'settlement')
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  const ask = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(ask.textContent?.replace(/\u00a0/g, ' ')).toContain('240,00 € ab April 2019 und 280,00 € ab Januar 2025')
  fireEvent.click(within(ask).getByRole('button', { name: 'Zurück zum Formular' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(putBody()).toBeUndefined()
  fireEvent.click(dialog.getByRole('button', { name: 'Pauschale als Vorauszahlung übernehmen' }))
  const btn = dialog.getByRole('button', { name: /^Speichern$/ }) as HTMLButtonElement
  // Das abgebrochene Speichern gibt den Knopf erst nach der Rückfrage wieder frei.
  await vi.waitFor(() => expect(btn.disabled).toBe(false))
  fireEvent.click(btn)
  await vi.waitFor(() => expect(putBody()).toBeTruthy())
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(putBody()).toMatchObject({ costModel: null, heatingModel: null, prepayments: STAGES, flatRates: [] })
})

test('#765 A1: gespeicherte Pauschale, zurück auf Abrechnung, Speichern: erst nach Zustimmung verworfen', async () => {
  page([tenancy('t1', 'Erika', { start: '2019-04-01', costModel: 'flatRate', heatingModel: 'flatRate', flatRates: STAGES })])
  await openTenancy('Erika')
  const dialog = within(screen.getByRole('dialog'))
  models(dialog, 'settlement', 'settlement')
  expect(dialog.getByRole('button', { name: 'Pauschale als Vorauszahlung übernehmen' })).toBeTruthy()
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  const ask = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(ask).getByRole('heading', { name: 'Pauschale wird nicht gespeichert' })).toBeTruthy()
  fireEvent.click(within(ask).getByRole('button', { name: 'Pauschale verwerfen und speichern' }))
  await vi.waitFor(() => expect(putBody()).toBeTruthy())
  expect(putBody()).toMatchObject({ costModel: null, heatingModel: null, flatRates: [] })
})

test('#765 A1: Wechsel auf „in der Miete enthalten“ mit Vorauszahlung fragt vor dem Speichern', async () => {
  page([tenancy('t1', 'Erika', { start: '2019-04-01', prepayments: STAGES })])
  await openTenancy('Erika')
  const dialog = within(screen.getByRole('dialog'))
  models(dialog, 'inclusive', 'inclusive')
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  const ask = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(ask).getByRole('heading', { name: 'Vorauszahlung ohne Abrechnung' })).toBeTruthy()
  fireEvent.click(within(ask).getByRole('button', { name: 'Zurück zum Formular' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(putBody()).toBeUndefined()
})

// #765 Nacharbeit A7: Mit gespeicherter Antwort ist „Weitere Angaben“ am Objekt im Formular offen.
test('#765 A7: Objekt mit gespeicherter Antwort zum angespannten Wohnungsmarkt öffnet „Weitere Angaben“ im Formular', async () => {
  showTab('objekt')
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json([{ id: 'objekt-1', name: 'A', kind, address: '', landlordName: null, iban: null, paymentDeadlineDays: null, tightMarket: false }])
    return json([])
  })
  page([])
  const card = (await screen.findByRole('heading', { name: 'Objekt' }, SLOW)).closest('section') as HTMLElement
  await within(card).findByText('Kappungsgrenzen-Verordnung', undefined, SLOW)
  fireEvent.click(within(card).getByRole('button', { name: /^✎ Bearbeiten/ }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  expect(within(dialog).getByLabelText('Angespannter Wohnungsmarkt').closest('details')?.open).toBe(true)
})

test('#765: Heizung auf „in der Miete enthalten“ mit eigener Heizvorauszahlung fragt vor dem Speichern', async () => {
  page([tenancy('t1', 'Erika', { start: '2019-04-01', prepayments: STAGES, heatingPrepayments: [{ from: '2019-04', monthlyCents: 12000 }] })])
  await openTenancy('Erika')
  const dialog = within(screen.getByRole('dialog'))
  models(dialog, 'settlement', 'inclusive')
  fireEvent.click(dialog.getByRole('button', { name: /^Speichern$/ }))
  const ask = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(ask).getByRole('heading', { name: 'Heizvorauszahlung ohne Abrechnung' })).toBeTruthy()
  expect(ask.textContent?.replace(/\u00a0/g, ' ')).toContain('120,00 € ab April 2019')
  fireEvent.click(within(ask).getByRole('button', { name: 'Zurück zum Formular' }))
  await vi.waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(putBody()).toBeUndefined()
})

// #758 K6: Scheitern die Kautionsbuchungen oder die Heizanlagen beim Laden, speichert die Seite nichts, das von ihnen abhängt:
// ein Satz mit „Erneut versuchen“ statt der Löschfrage mit „0 Buchungen“ und statt eines Mieterwechsels ohne Heizvorauszahlung.
test('Kautionsbuchungen nicht geladen: Wohnung löschen fragt nicht mit 0 Buchungen, sondern bietet „Erneut versuchen“', async () => {
  showTab('wohnungen')
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/deposit-entries') && !url.includes('statements')) return new Response(JSON.stringify({ error: 'gesperrt' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return inner(url, init)
  })
  page([tenancy('t1', 'Erika')])
  const [first] = await screen.findAllByRole('button', { name: /^Wohnung bearbeiten: EG/ }, SLOW)
  await deleteInDrawer(first as HTMLElement, 'Wohnung bearbeiten')
  const question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(question.textContent).toContain('Die Kautionsbuchungen nicht geladen')
  expect(within(question).getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
  fireEvent.click(within(question).getByRole('button', { name: 'Abbrechen' }))
  expect(sent.filter((s) => s.method === 'DELETE')).toEqual([])
})

test('Heizanlagen nicht geladen: der Mieterwechsel öffnet nicht, sondern bietet „Erneut versuchen“', async () => {
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/heating-plants')) return new Response(JSON.stringify({ error: 'gesperrt' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return inner(url, init)
  })
  page([tenancy('t1', 'Erika')])
  await chooseAction(await screen.findByRole('button', { name: /^Mehr/ }, SLOW), 'Mieterwechsel')
  const question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(question.textContent).toContain('Die Heizanlagen nicht geladen')
  expect(within(question).getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy()
  expect(screen.queryByRole('dialog', { name: /Mieterwechsel/i })).toBeNull()
})

// Nacharbeit #765: Der Satz über der Tabelle nennt den Weg zum Mieterwechsel, damit niemand mit ✎ den Namen überschreibt.
// Nachprüfung #763: Die Sperre beim Speichern eines Mietverhältnisses hängt nur dann an den Kautionsbuchungen, wenn eine Kaution
// angegeben ist (nur dann sendet das Formular einen Stand der Kaution, der von ihnen abhängt). Ohne Kaution speichert es.
test('Kautionsbuchungen nicht geladen: ein Mietverhältnis ohne Kaution speichert trotzdem', async () => {
  const inner = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/deposit-entries') && !url.includes('statements')) return new Response(JSON.stringify({ error: 'gesperrt' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return inner(url, init)
  })
  page([tenancy('t1', 'Erika')])
  await openTenancy('Erika')
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Speichern$/ }))
  await vi.waitFor(() => expect(putBody()).toBeDefined(), SLOW)
  expect(screen.queryByText('Die Kautionsbuchungen nicht geladen')).toBeNull()
})

// ---------- Stellplatz am Mietverhältnis (#829) ----------

test('#829 Stellplatz: die Auswahl zeigt den gespeicherten Wert, die Staffel steht da, Speichern schickt sie', async () => {
  page([tenancy('t1', 'Müller', { parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] }), tenancy('t2', 'Schmidt', { unitId: 'u2', parking: 'included' })])
  await openTenancy('Müller')
  const dialog = screen.getByRole('dialog')
  const select = within(dialog).getByRole('combobox', { name: /Stellplatz oder Garage/ })
  if (!(select instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(select.value).toBe('separate')
  expect(select.selectedOptions[0]?.textContent).toBe('Eigener Posten mit eigener Miete')
  expect(within(dialog).getByLabelText<HTMLInputElement>(/Bezeichnung des Stellplatzes/).value).toBe('Garage 3')
  expect(within(dialog).getByLabelText<HTMLInputElement>(/Stellplatzmiete €\/Monat/).value).toBe('50,00')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ parking: 'separate', parkingLabel: 'Garage 3', parkingRents: [{ from: '2025-01', monthlyCents: 5000 }] }))
})

test('#829 Stellplatz: mit der Wohnung vermietet zeigt die Auswahl so an, ohne Staffel', async () => {
  page([tenancy('t1', 'Müller'), tenancy('t2', 'Schmidt', { unitId: 'u2', parking: 'included' })])
  await openTenancy('Schmidt')
  const dialog = screen.getByRole('dialog')
  const select = within(dialog).getByRole('combobox', { name: /Stellplatz oder Garage/ })
  if (!(select instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(select.value).toBe('included')
  expect(within(dialog).queryByLabelText(/Stellplatzmiete €\/Monat/)).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ parking: 'included', parkingRents: null }))
})

test('#829 Stellplatz: ohne Angabe zeigt die Auswahl „Kein Stellplatz“', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  const select = within(screen.getByRole('dialog')).getByRole('combobox', { name: /Stellplatz oder Garage/ })
  if (!(select instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(select.value).toBe('')
  expect(select.selectedOptions[0]?.textContent).toBe('Kein Stellplatz')
})

test('#829 Stellplatz: eigener Posten ohne Betrag wird gemeldet und nicht gespeichert', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  const dialog = screen.getByRole('dialog')
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Stellplatz oder Garage/ }), { target: { value: 'separate' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  expect((await within(dialog).findAllByText(/Miete des Stellplatzes je Monat/, undefined, SLOW)).length).toBeGreaterThan(0)
  expect(sent.filter((s) => s.method === 'PUT')).toHaveLength(0)
})

test('#1313 Stellplatz: gleiche Bezeichnung wird vorgeschlagen, erst der Knopf ordnet zu; Speichern schickt die Einheit', async () => {
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={[...UNITS, { id: 'g1', propertyId: 'objekt-1', name: 'Garage 3', areaM2: 0, participates: true, kind: 'stellplatz' }]} tenancies={[tenancy('t1', 'Müller', { parking: 'included', parkingLabel: 'Garage 3' })]} settings={null} reload={async () => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  await openTenancy('Müller')
  const dialog = screen.getByRole('dialog')
  const select = within(dialog).getByRole<HTMLSelectElement>('combobox', { name: /Angelegter Stellplatz/ })
  expect(select.value).toBe('')
  expect([...select.options].map((o) => o.textContent)).toEqual(['Nicht zugeordnet, nur eingetragen', 'Garage 3'])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Zuordnen' }))
  expect(select.value).toBe('g1')
  expect(within(dialog).getByText(/An der Abrechnung ändert die Auswahl nichts/)).toBeTruthy()
  expect(within(dialog).queryByRole('button', { name: 'Zuordnen' })).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((s) => s.method === 'PUT')?.body).toMatchObject({ parking: 'included', parkingLabel: 'Garage 3', parkingUnitId: 'g1' }))
})

test('#1313 Stellplatz: ohne angelegten Stellplatz gibt es die Auswahl nicht', async () => {
  page([tenancy('t1', 'Müller', { parking: 'included' })])
  await openTenancy('Müller')
  expect(within(screen.getByRole('dialog')).queryByRole('combobox', { name: /Angelegter Stellplatz/ })).toBeNull()
})

// ---------- Mieter mit Hauswarttätigkeiten (#830) ----------

test('Hauswarttätigkeiten: Art, ab und bis zeigen den gespeicherten Stand, Speichern schickt Tätigkeiten mit Zeitraum und Vergütung', async () => {
  page([tenancy('t1', 'Müller', { caretakerTasks: [{ task: 'Gartenpflege', from: '2025-03', until: '2025-10' }], caretakerFees: [{ from: '2025-03', monthlyCents: 5000 }] })])
  await openTenancy('Müller')
  const dialog = within(screen.getByRole('dialog'))
  const art = dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Tätigkeit' })
  // Der angezeigte Wert entspricht dem gespeicherten (client/CLAUDE.md, Auswahlfelder).
  expect(art.value).toBe('Gartenpflege')
  expect(art.selectedOptions[0]?.textContent).toBe('Gartenpflege')
  expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'ab' }).value).toBe('März 2025')
  expect(dialog.getByRole<HTMLInputElement>('textbox', { name: 'bis (optional)' }).value).toBe('Oktober 2025')
  expect((dialog.getByRole('textbox', { name: 'Vergütung Hauswart gültig ab' }) as HTMLInputElement).value).toBe('März 2025')
  // Eine zweite Tätigkeit ohne Angabe zum Zeitraum gilt ab Einzug, ohne Ende.
  fireEvent.click(dialog.getByRole('button', { name: '+ weitere Tätigkeit' }))
  const zweite = dialog.getAllByRole<HTMLSelectElement>('combobox', { name: 'Tätigkeit' })[1] ?? expect.fail('keine zweite Zeile')
  expect(zweite.value).toBe('Gebäudereinigung')
  expect(zweite.selectedOptions[0]?.textContent).toBe('Treppenhaus und Flure reinigen')
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
  const body = sent.find((s) => s.method === 'PUT')?.body
  expect(body?.caretakerTasks).toEqual([{ task: 'Gartenpflege', from: '2025-03', until: '2025-10' }, { task: 'Gebäudereinigung', from: '2025-01' }])
  expect(body?.caretakerFees).toEqual([{ from: '2025-03', monthlyCents: 5000 }])
})

test('Hauswarttätigkeiten: „bis“ vor „ab“ speichert nicht', async () => {
  page([tenancy('t1', 'Müller', { caretakerTasks: [{ task: 'Gartenpflege', from: '2025-03' }] })])
  await openTenancy('Müller')
  const dialog = within(screen.getByRole('dialog'))
  const bis = dialog.getByRole<HTMLInputElement>('textbox', { name: 'bis (optional)' })
  fireEvent.change(bis, { target: { value: '02.2025' } })
  fireEvent.blur(bis)
  fireEvent.click(dialog.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/Der Monat „bis“ liegt vor dem Monat „ab“/, undefined, SLOW)).toBeTruthy()
  expect(sent.some((s) => s.method === 'PUT')).toBe(false)
})

test('Hauswarttätigkeiten: ohne Angabe keine Zeile, gespeichert wird null und eine leere Staffel', async () => {
  page([tenancy('t1', 'Müller')])
  await openTenancy('Müller')
  expect(within(screen.getByRole('dialog')).queryByRole('combobox', { name: 'Tätigkeit' })).toBeNull()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
  const body = sent.find((s) => s.method === 'PUT')?.body
  expect(body?.caretakerTasks).toBeNull()
  expect(body?.caretakerFees).toEqual([])
})

// #880: Die Einheit fragt bei Gewerbe keine Personen, das Mietverhältnis verlangte sie trotzdem. Ohne Wohnzweck ist das
// Feld keine Pflicht (kein Sternchen, keine Meldung); leer gelassen geht 0 an den Server, wie vorher die Eingabe 0.
test('#880: Mietverhältnis einer Gewerbeeinheit: Personen keine Pflicht, leer wird 0 gesendet', async () => {
  const units: Unit[] = [{ id: 'b1', propertyId: 'objekt-1', name: 'Büro', areaM2: 50, participates: true, kind: 'gewerbe' }]
  render(<PeriodProvider><PropertyProvider><UIProvider><Stammdaten units={units} tenancies={[]} settings={null} reload={async () => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const persons = within(dialog).getByRole('textbox', { name: /^Personen/ })
  expect(persons.hasAttribute('required')).toBe(false)
  expect(within(dialog).getByText(/Ohne Wohnzweck keine Pflichtangabe/)).toBeTruthy()
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Mieter\W*$/ }), { target: { value: 'Kanzlei Beispiel' } })
  fireEvent.change(within(dialog).getByLabelText(/^Einzug/), { target: { value: '2025-03-01' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Anlegen$/ }))
  await vi.waitFor(() => expect(sent.filter((s) => s.method === 'POST')).toHaveLength(1))
  expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({ unitId: 'b1', persons: 0, personHistory: [{ from: '2025-03-01', persons: 0 }] })
})

// #880, Durchsicht: Bei einer Einheit ohne Wohnzweck steht nur der Hinweis am Feld, nicht zusätzlich der feste Satz zu
// Garage und Stellplatz; wechselt die Wahl im offenen Formular auf eine Wohnung, gilt die Pflicht wieder.
test('#880: ein Hinweis bei Gewerbe; Wechsel auf eine Wohnung setzt die Pflicht wieder', async () => {
  const units: Unit[] = [
    { id: 'b1', propertyId: 'objekt-1', name: 'Büro', areaM2: 50, participates: true, kind: 'gewerbe' },
    { id: 'w1', propertyId: 'objekt-1', name: 'Wohnung 1', areaM2: 70, participates: true, kind: 'wohnung' },
  ]
  render(<PeriodProvider><PropertyProvider><UIProvider><Stammdaten units={units} tenancies={[]} settings={null} reload={async () => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.change(within(dialog).getByRole('combobox', { name: /^(Wohnung|Gewerbeeinheit|Einheit)\b/ }), { target: { value: 'b1' } })
  const persons = () => within(dialog).getByRole('textbox', { name: /^Personen/ })
  expect(persons().hasAttribute('required')).toBe(false)
  expect(within(dialog).getByText(/Ohne Wohnzweck keine Pflichtangabe/)).toBeTruthy()
  expect(within(dialog).queryByText(/0 Personen für Garage, Stellplatz oder Lager/)).toBeNull()
  fireEvent.change(within(dialog).getByRole('combobox', { name: /^Gewerbeeinheit\b/ }), { target: { value: 'w1' } })
  expect(persons().hasAttribute('required')).toBe(true)
  expect(within(dialog).queryByText(/Ohne Wohnzweck keine Pflichtangabe/)).toBeNull()
  expect(within(dialog).getByText(/0 Personen für Garage, Stellplatz oder Lager/)).toBeTruthy()
})

// #881: Das Feld nennt die Einheit nach ihrer Art, die Meldung am Feld ebenso; ohne Wahl in einem Objekt mit Einheiten
// anderer Art „Einheit“. #882: Die Heizung des Mieters heißt nach der Art der Einheit.
test('#881: Mietverhältnis einer Gewerbeeinheit: das Feld heißt „Gewerbeeinheit“, ohne Wahl „Einheit“', async () => {
  const units: Unit[] = [
    { id: 'b1', propertyId: 'objekt-1', name: 'Büro', areaM2: 50, participates: true, kind: 'gewerbe' },
    { id: 'w1', propertyId: 'objekt-1', name: 'Wohnung 1', areaM2: 70, participates: true, kind: 'wohnung' },
  ]
  render(<PeriodProvider><PropertyProvider><UIProvider><Stammdaten units={units} tenancies={[]} settings={null} reload={async () => {}} /></UIProvider></PropertyProvider></PeriodProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.change(within(dialog).getByRole('combobox', { name: /^(Wohnung|Gewerbeeinheit|Einheit)\b/ }), { target: { value: 'b1' } })
  const field = within(dialog).getByRole('combobox', { name: /^Gewerbeeinheit\b/ })
  if (!(field instanceof HTMLSelectElement)) throw new Error('keine Auswahl')
  expect(field.value).toBe('b1')
  expect(within(dialog).queryByRole('combobox', { name: /^Wohnung\b/ })).toBeNull()
  fireEvent.change(within(dialog).getByRole('combobox', { name: /Heizung und Warmwasser/ }), { target: { value: 'selfSupply' } })
  const heating = within(dialog).getByRole('combobox', { name: /Welche Heizung betreibt der Mieter selbst/ })
  expect([...(heating as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Eine Heizung in der Gewerbeeinheit, etwa eine Gastherme oder eine Wärmepumpe')
  fireEvent.change(field, { target: { value: '' } })
  fireEvent.click(within(dialog).getByRole('button', { name: /^Anlegen$/ }))
  expect(await within(dialog).findAllByText(/Einheit: Wählen Sie die Einheit, die vermietet ist\./, undefined, SLOW)).not.toHaveLength(0)
  expect(within(dialog).getByRole('combobox', { name: /^Einheit\b/ })).toBeTruthy()
})

// #881, Rest: Wo eine bestimmte Einheit gemeint ist, nennt die Seite sie nach ihrer Art; ohne Art bleibt „Wohnung“.
const KIND_UNITS: Unit[] = [
  { id: 'u1', propertyId: 'objekt-1', name: 'Büro', areaM2: 50, participates: true, kind: 'gewerbe' },
  { id: 'p1', propertyId: 'objekt-1', name: 'P1', areaM2: 0, participates: true, kind: 'stellplatz' },
  { id: 'w1', propertyId: 'objekt-1', name: 'OG', areaM2: 70, participates: true },
]
const kindPage = (tenancies: Tenancy[] = []) =>
  render(<PeriodProvider><PropertyProvider><UIProvider><Stammdaten units={KIND_UNITS} tenancies={tenancies} settings={null} reload={async () => {}} /></UIProvider></PropertyProvider></PeriodProvider>)

test('#881: Karte der Einheiten: Knöpfe, Formular und Mitteilung nach Art', async () => {
  showTab('wohnungen')
  kindPage()
  expect(await screen.findByRole('button', { name: /^Gewerbeeinheit bearbeiten: / }, SLOW)).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Stellplatz bearbeiten: P1/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /^Wohnung bearbeiten: / })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Gewerbeeinheit bearbeiten: / }))
  const dialog = await screen.findByRole('dialog', { name: 'Gewerbeeinheit bearbeiten' }, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }))
  expect(await screen.findAllByText('Gewerbeeinheit „Büro“ gespeichert.', undefined, SLOW)).not.toHaveLength(0)
})

test('#881: Löschfrage einer Gewerbeeinheit nennt sie nach Art', async () => {
  showTab('wohnungen')
  deps = { ...DEPS, tenancies: 1, meters: 0, readings: 0, payments: 0 }
  kindPage()
  await deleteInDrawer(await screen.findByRole('button', { name: /^Gewerbeeinheit bearbeiten: Büro/ }, SLOW), 'Gewerbeeinheit bearbeiten')
  const question = await screen.findByRole('alertdialog', undefined, SLOW)
  expect(within(question).getByText('Gewerbeeinheit „Büro“ löschen?')).toBeTruthy()
  expect(within(question).getByText(/^Mit der Gewerbeeinheit werden gelöscht: 1 Mietverhältnis\./)).toBeTruthy()
})

test('#890: Mietverhältnis an einem Stellplatz ohne Fläche fragt nicht nach der Heizung, der Stellplatz am Vertrag passt', async () => {
  kindPage()
  fireEvent.click(await screen.findByRole('button', { name: /Mietverhältnis anlegen/ }, SLOW))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.change(within(dialog).getByRole('combobox', { name: /^(Wohnung|Gewerbeeinheit|Einheit)\b/ }), { target: { value: 'p1' } })
  expect(within(dialog).queryByRole('combobox', { name: /Heizung und Warmwasser/ })).toBeNull()
  expect(within(dialog).getByText('Heizung und Warmwasser: Ein Stellplatz ohne Fläche trägt keine Heizkosten; hier ist nichts zu wählen.')).toBeTruthy()
  const parking = within(dialog).getByRole('combobox', { name: /^Stellplatz oder Garage/ })
  expect([...(parking as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Mit dem Stellplatz vermietet, in der Kaltmiete enthalten')
  expect(within(dialog).getByText(/^Nur für einen weiteren Stellplatz, den derselbe Mieter zusammen mit diesem Stellplatz mietet\./)).toBeTruthy()
  // Gewerbe: die Frage bleibt, die Auswahl nennt die Gewerbeeinheit.
  fireEvent.change(within(dialog).getByRole('combobox', { name: /^Stellplatz\W*$/ }), { target: { value: 'u1' } })
  expect(within(dialog).getByRole('combobox', { name: /Heizung und Warmwasser/ })).toBeTruthy()
  expect([...(parking as HTMLSelectElement).options].map((o) => o.textContent)).toContain('Mit der Gewerbeeinheit vermietet, in der Kaltmiete enthalten')
})

test('#890: am Stellplatz bleibt eine gespeicherte Warmmiete sichtbar und änderbar', async () => {
  kindPage([tenancy('t1', 'Parker', { unitId: 'p1', persons: 0, personHistory: [{ from: '2025-01-01', persons: 0 }], heatingModel: 'inclusive' })])
  await screen.findByText('Parker', undefined, SLOW)
  fireEvent.click(rowOf('Parker').getByRole('button', { name: /bearbeiten/i }))
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const heating = within(dialog).getByRole('combobox', { name: /Heizung und Warmwasser/ })
  expect((heating as HTMLSelectElement).value).toBe('inclusive')
})

test('#881: Mieterwechsel an einer Gewerbeeinheit nennt sie nach Art', async () => {
  kindPage([tenancy('t1', 'Kanzlei', { heatingModel: 'selfSupply', selfSupplyKind: 'perUnit' })])
  await screen.findByText('Kanzlei', undefined, SLOW)
  await chooseAction(rowOf('Kanzlei').getByRole('button', { name: /^Mehr/ }), 'Mieterwechsel')
  const dialog = await screen.findByRole('dialog', { name: /Mieterwechsel/i }, SLOW)
  expect(await within(dialog).findByText('An dieser Gewerbeeinheit ist kein Zähler erfasst.', undefined, SLOW)).toBeTruthy()
  expect(within(dialog).getByText(/Eine Heizung in der Gewerbeeinheit, etwa eine Gastherme/)).toBeTruthy()
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Gewerbeeinheit bleibt vorerst leer (Leerstand)' }))
  expect(within(dialog).getByText(/die Gewerbeeinheit bleibt ohne Mieter/)).toBeTruthy()
})

// Gegenprüfung #1142: Ohne geladene Buchungen stünden alle Raten als überfällig da und lüden zur zweiten Buchung ein.
test('Sprung zur Kaution bei fehlgeschlagenem Laden: Rückfrage statt Fenster', async () => {
  const before = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/deposit-entries') && !url.includes('statements')) return new Response(JSON.stringify({ error: 'gesperrt' }), { status: 503, headers: { 'content-type': 'application/json' } })
    return before(url, init)
  })
  render(
    <PeriodProvider><PropertyProvider><UIProvider>
      <Stammdaten units={UNITS} tenancies={[tenancy('t1', 'Erika')]} settings={null} reload={async () => {}} focus={{ kind: 'deposit', tenancyId: 't1' }} onFocusDone={() => {}} />
    </UIProvider></PropertyProvider></PeriodProvider>,
  )
  expect(await screen.findByText('Die Kautionsbuchungen nicht geladen')).toBeTruthy()
  expect(screen.queryByRole('dialog', { name: /^Kaution führen/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }))
  await waitFor(() => expect(screen.queryByText('Die Kautionsbuchungen nicht geladen')).toBeNull())
})
