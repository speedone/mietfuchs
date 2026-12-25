// @vitest-environment jsdom
// Seite „Ausstattung & Wartung“ (#801, Entwurf 10.2): Karten je Bereich, Ausgebaute erst auf Wunsch, Zähler zur Ansicht,
// das Fenster zeigt die gespeicherten Werte in seinen Auswahlfeldern, Rauchwarnmelder für alle Wohnungen.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { UIProvider } from '../components/feedback'
import type { Equipment, Meter } from '../../../shared/types.ts'
import type { Tenancy, Unit } from '../types'
import Wartung from './Wartung'

const units = [
  { id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true },
  { id: 'u2', propertyId: 'p1', name: 'OG', areaM2: 55, participates: true },
] as Unit[]
const tenancies = [{ id: 't1', unitId: 'u1', tenantName: 'Neu', start: '2021-01-01', end: null }] as Tenancy[]
const eq = (patch: Partial<Equipment> & Pick<Equipment, 'id'>): Equipment => ({ propertyId: 'p1', unitId: 'u1', kind: 'kitchen', label: 'Küche', quantity: 1, ...patch })

let sent: { url: string; method: string; body: unknown }[]
let listed: Equipment[]
let meters: Meter[]
// Antwort auf POST …/renew: 409, wenn inzwischen jemand anders erneuert hat (Durchsicht K3).
let renewStatus: number
beforeEach(() => {
  renewStatus = 201
  sent = []
  listed = [
    eq({ id: 'old', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, installedOn: '2016', removedOn: '2025-02-28' }),
    eq({ id: 'new', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, installedOn: '2025-03-01', replacesId: 'old' }),
    eq({ id: 'kitchen', label: 'Einbauküche', installedOn: '2019', ownership: 'tenant', tenantTenancyId: 't1', tenantReimbursed: false, condition: 'fair' }),
    eq({ id: 'lift', unitId: null, kind: 'elevator', label: 'Aufzug' }),
  ]
  meters = [{ id: 'm1', propertyId: 'p1', unitId: 'u1', name: 'Kaltwasser Küche', type: 'kaltwasser', unit: 'm³', meterNumber: '123' } as Meter]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    if (url.includes('/renew') && renewStatus === 409) {
      return new Response(JSON.stringify({ error: 'Diese Ausstattung ist schon ausgebaut oder erneuert.' }), { status: 409, headers: { 'content-type': 'application/json' } })
    }
    if (url.startsWith('/api/duties')) return new Response(JSON.stringify({ today: '2026-12-05', items: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/custom-reminders')) return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/works') || url.startsWith('/api/costItems') || url.startsWith('/api/damages')) return new Response(JSON.stringify([]), { status: 200, headers: { 'content-type': 'application/json' } })
    const answer = url.startsWith('/api/meters') ? meters : method === 'GET' ? listed : url.includes('smoke-alarms') ? [] : listed[0]
    return new Response(JSON.stringify(answer), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } })
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

// Die Ausstattung steht im Reiter „Geräte“; die Seite beginnt mit „Anstehend“ (Entwurf 2026-12-05 9.1).
const geraete = async (ui: ReactElement) => {
  render(ui)
  fireEvent.click(await screen.findByRole('tab', { name: 'Geräte' }))
}

test('je Bereich eine Karte, Ausgebaute erst auf Wunsch, der Verlauf erneuerter Geräte und die Zähler der Wohnung', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const eg = await screen.findByRole('table', { name: 'Ausstattung: EG (60 m²)' })
  expect(screen.getByRole('table', { name: 'Ausstattung: Ganzes Haus' })).toBeTruthy()
  expect(within(eg).getAllByText('Rauchwarnmelder')).toHaveLength(2)
  expect(within(eg).getByText('seit 2016, erneuert 01.03.2025')).toBeTruthy()
  expect(within(eg).getByText('Vom Mieter eingebaut')).toBeTruthy()
  expect(within(eg).queryByText('ausgebaut 28.02.2025')).toBeNull()
  fireEvent.click(screen.getByLabelText('Ausgebaute zeigen (1)'))
  expect(within(eg).getByText('ausgebaut 28.02.2025')).toBeTruthy()
  expect(screen.getByText(/Kaltwasser Küche \(Kaltwasser, Nr\. 123\)/)).toBeTruthy()
  expect(screen.getByText('Noch nichts eingetragen; oben rechts mit „+ Gerät anlegen“.')).toBeTruthy()
})

test('#1074: ein Energieausweis nur für einzelne Wohnungen, die Karte nennt sie und die übrigen', async () => {
  listed = [eq({ id: 'cert', unitId: null, kind: 'energyCertificate', label: 'Energieausweis', forUnitIds: ['u1'] })]
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  expect(await screen.findByText('gilt für EG')).toBeTruthy()
  expect(screen.getByText(/^Ohne Energieausweis: OG\./)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Energieausweis' }))
  const drawer = await screen.findByRole('dialog', { name: 'Energieausweis bearbeiten' })
  expect((within(drawer).getByLabelText('Gilt für') as HTMLSelectElement).value).toBe('units')
  fireEvent.click(within(drawer).getByRole('checkbox', { name: 'EG' }))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  expect(await within(drawer).findByText(/Wählen Sie mindestens eine Wohnung/)).toBeTruthy()
  expect(sent.some((r) => r.method === 'PUT')).toBe(false)
  fireEvent.click(within(drawer).getByRole('checkbox', { name: 'OG' }))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.find((r) => r.method === 'PUT')?.body).toMatchObject({ forUnitIds: ['u2'] }))
})

test('das Fenster zeigt in jedem Auswahlfeld den gespeicherten Wert und schickt den gesehenen Stand mit', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Einbauküche' }))
  const drawer = await screen.findByRole('dialog', { name: 'Einbauküche bearbeiten' })
  const select = (name: RegExp) => within(drawer).getByLabelText(name) as HTMLSelectElement
  expect(select(/^Wo/).value).toBe('u1')
  expect(select(/^Art/).value).toBe('kitchen')
  expect(select(/^Zustand/).value).toBe('fair')
  expect(select(/^Eigentum/).value).toBe('tenant')
  expect(select(/^Eingebaut von/).value).toBe('t1')
  expect(select(/erstattet/).value).toBe('no')
  // Durchsicht K6: Frage im Sie, der Hinweis nennt die Ausnahme der Erstattung.
  expect(within(drawer).getByLabelText(/^Haben Sie es dem Mieter erstattet\?/)).toBeTruthy()
  expect(within(drawer).getByText(/zählt bei einer Mieterhöhung auf die Vergleichsmiete nicht mit, außer Sie haben ihm die Kosten erstattet/)).toBeTruthy()
  for (const s of within(drawer).getAllByRole('combobox') as HTMLSelectElement[]) {
    expect(s.selectedOptions[0]?.value).toBe(s.value)
  }
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true))
  const put = sent.find((s) => s.method === 'PUT')
  expect(put?.url).toBe('/api/equipment/kitchen')
  expect(put?.body).toMatchObject({ kind: 'kitchen', label: 'Einbauküche', installedOn: '2019', unitId: 'u1', ifUnchanged: { id: 'kitchen' } })
})

test('Rauchwarnmelder für alle Wohnungen: eine Anzahl je Wohnung, leer heißt keine', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Ausstattung: Ganzes Haus' })
  fireEvent.click(screen.getByRole('button', { name: '+ Rauchwarnmelder für alle Wohnungen anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Rauchwarnmelder für alle Wohnungen anlegen' })
  fireEvent.change(within(drawer).getByLabelText('OG'), { target: { value: '2' } })
  fireEvent.change(within(drawer).getByLabelText(/^Eingebaut seit/), { target: { value: '2017' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await vi.waitFor(() => expect(sent.some((s) => s.url.startsWith('/api/equipment/smoke-alarms'))).toBe(true))
  expect(sent.find((s) => s.url.startsWith('/api/equipment/smoke-alarms'))?.body).toEqual({ installedOn: '2017', ownership: null, lastDone: {}, units: [{ unitId: 'u2', quantity: 2 }] })
})

// Durchsicht S3: Felder, die einen Punkt brauchen (Datum 03.2018, Zahl 5.000), bekommen keine Zifferntastatur ohne Punkt.
test('Datums- und Mengenfelder mit Punkt öffnen keine reine Zifferntastatur', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  fireEvent.click(await screen.findByRole('button', { name: '✎ Bearbeiten: Einbauküche' }))
  const drawer = await screen.findByRole('dialog', { name: 'Einbauküche bearbeiten' })
  for (const name of [/^Eingebaut seit/, /^Ausgebaut am/]) {
    expect((within(drawer).getByLabelText(name) as HTMLInputElement).inputMode).not.toBe('numeric')
  }
  fireEvent.click(within(drawer).getByRole('button', { name: 'Abbrechen' }))
  fireEvent.click(screen.getByRole('button', { name: '+ Rauchwarnmelder für alle Wohnungen anlegen' }))
  const smoke = await screen.findByRole('dialog', { name: 'Rauchwarnmelder für alle Wohnungen anlegen' })
  expect((within(smoke).getByLabelText(/^Eingebaut seit/) as HTMLInputElement).inputMode).not.toBe('numeric')
})

// Durchsicht K7 und K3: Erneuern belegt das Eigentum mit „gekauft“ vor und sagt warum; eine 409 lädt die Liste neu.
test('Erneuern: Eigentum vorbelegt mit gekauft, bei 409 neu geladen', async () => {
  renewStatus = 409
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  const row = (await screen.findByText('Einbauküche')).closest('tr')
  if (!row) throw new Error('keine Zeile')
  fireEvent.click(within(row).getByRole('button', { name: /Mehr/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: /Erneuern/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Einbauküche erneuern' })
  const ownership = within(drawer).getByLabelText(/^Eigentum/) as HTMLSelectElement
  expect(ownership.value).toBe('owned')
  expect(ownership.selectedOptions[0]?.value).toBe('owned')
  expect(within(drawer).getByText(/denn ein neues Gerät bauen meist Sie ein/)).toBeTruthy()
  const before = sent.filter((x) => x.method === 'GET' && x.url.startsWith('/api/equipment')).length
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((x) => x.url.includes('/renew'))).toBe(true))
  expect(sent.find((x) => x.url.includes('/renew'))?.body).toMatchObject({ ownership: 'owned' })
  await vi.waitFor(() => expect(sent.filter((x) => x.method === 'GET' && x.url.startsWith('/api/equipment')).length).toBeGreaterThan(before))
})

// Durchsicht K5: Das Fenster für alle Wohnungen bietet keine Zimmer und keine Garage an.
test('Rauchwarnmelder für alle Wohnungen: ohne Zimmer und Garage', async () => {
  const more = [...units, { id: 'z', propertyId: 'p1', name: 'Zimmer 1', areaM2: 12, participates: true, parentUnitId: 'u1' }, { id: 'g', propertyId: 'p1', name: 'Garage', areaM2: 0, participates: true }] as Unit[]
  await geraete(<UIProvider><Wartung units={more} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Ausstattung: Ganzes Haus' })
  fireEvent.click(screen.getByRole('button', { name: '+ Rauchwarnmelder für alle Wohnungen anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Rauchwarnmelder für alle Wohnungen anlegen' })
  expect(within(drawer).getByLabelText('OG')).toBeTruthy()
  expect(within(drawer).queryByLabelText('Zimmer 1')).toBeNull()
  expect(within(drawer).queryByLabelText('Garage')).toBeNull()
})

// Durchsicht K4: Beim Öffnen holt das Fenster den Datensatz frisch (client/CLAUDE.md, staleRecord.ts); hat ein anderes
// Fenster inzwischen gespeichert, zeigt es den Stand von jetzt und schickt ihn als gesehen mit.
test('Bearbeiten holt den Datensatz beim Öffnen frisch', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('button', { name: '✎ Bearbeiten: Einbauküche' })
  listed = listed.map((e) => (e.id === 'kitchen' ? { ...e, label: 'Küche aus dem anderen Fenster' } : e))
  fireEvent.click(screen.getByRole('button', { name: '✎ Bearbeiten: Einbauküche' }))
  const drawer = await screen.findByRole('dialog', { name: 'Einbauküche bearbeiten' })
  await vi.waitFor(() => expect((within(drawer).getByLabelText(/^Bezeichnung/) as HTMLInputElement).value).toBe('Küche aus dem anderen Fenster'))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await vi.waitFor(() => expect(sent.some((x) => x.method === 'PUT')).toBe(true))
  expect(sent.find((x) => x.method === 'PUT')?.body).toMatchObject({ ifUnchanged: { label: 'Küche aus dem anderen Fenster' } })
})

// Praxisrunde A: Die Fragen, die über Pflichten entscheiden, stehen offen da; die Zahl der Wohnungen beantwortet
// Mietfuchs selbst (überschreibbar); beim Anlegen fragt das Fenster nach der letzten Prüfung.
test('Gerät anlegen: Fragen offen, Zahl der Wohnungen vorbelegt, letzte Prüfung gefragt', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Ausstattung: Ganzes Haus' })
  fireEvent.click(screen.getByRole('button', { name: '+ Gerät anlegen' }))
  const drawer = await screen.findByRole('dialog')
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'heating' } })
  const units6 = within(drawer).getByLabelText(/mindestens \d+ Wohnungen/) as HTMLSelectElement
  expect(units6.closest('details')).toBeNull()
  expect(units6.selectedOptions[0]?.textContent).toBe('Nein, laut 2 Wohnungen')
  expect(within(drawer).getByLabelText(/^Wann zuletzt geprüft bzw\. gewartet\?/)).toBeTruthy()
  const responsible = within(drawer).getByLabelText(/^Zuständig/) as HTMLSelectElement
  expect([...responsible.options].filter((o) => o.textContent?.startsWith('Vermieter')).length).toBe(1)
})

// Praxisrunde A: Ohne Wohnungen sagt die Seite, was zuerst kommt, und führt dorthin.
test('ohne Wohnungen: „Legen Sie zuerst Wohnungen an“ mit Knopf in die Stammdaten', async () => {
  listed = []
  meters = []
  const navigate = vi.fn()
  await geraete(<UIProvider><Wartung units={[]} tenancies={[]} onNavigate={navigate} /></UIProvider>)
  expect(await screen.findByText(/Legen Sie zuerst Wohnungen an/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Wohnung anlegen' }))
  expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'new', what: 'unit' })
})

// #991: Der Baustein Tabs liest die gemerkte Wahl; eine frühere Kennung leitet weiter, Unbekanntes öffnet „Anstehend“.
test('Wartung: eine gemerkte frühere Kennung oder Müll öffnet einen gültigen Reiter', async () => {
  for (const [stored, expected] of [['ausstattung', 'Geräte'], ['kosten', 'Anstehend'], ['xyz', 'Anstehend']] as const) {
    sessionStorage.setItem('mietfuchs.wartung.reiter', stored)
    render(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
    expect((await screen.findByRole('tab', { name: expected })).getAttribute('aria-selected')).toBe('true')
    cleanup()
  }
})

// Rückmeldung zu den Knöpfen (#991): „+ Gerät anlegen“ steht einmal, oben rechts; den Ort wählt das Feld „Wo“ im Fenster.
test('„+ Gerät anlegen“ steht nur im Seitenkopf, nicht noch einmal an jedem Bereich', async () => {
  await geraete(<UIProvider><Wartung units={units} tenancies={tenancies} /></UIProvider>)
  await screen.findByRole('table', { name: 'Ausstattung: Ganzes Haus' })
  expect(screen.getAllByRole('button', { name: /^\+ Gerät anlegen/ })).toHaveLength(1)
})
