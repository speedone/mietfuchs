// @vitest-environment jsdom
// Reiter „Wohnungen“ als Tabelle (#1051): Mieter, Kaltmiete heute und je m², Sortierung über die Köpfe, Suche und Chips
// erst bei großen Beständen, „Alle Objekte“ ab zwei Objekten (#1041).
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Property, Tenancy, Unit } from '../types'
import type { NavTarget } from '../nav'
import type { JumpTarget } from '../focus'
import { PeriodProvider } from '../period'
import { PropertyProvider, useProperty } from '../property'
import { UIProvider } from '../components/feedback'
import Stammdaten from './Stammdaten'

vi.setConfig({ testTimeout: 20000 })
const SLOW = { timeout: 5000 }

const unit = (id: string, patch: Partial<Unit> = {}): Unit => ({ id, propertyId: 'objekt-1', name: id, areaM2: 50, participates: true, ...patch })
const tenancy = (id: string, unitId: string, rent: number, patch: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId, tenantName: `Mieter ${id}`, persons: 1, personHistory: [{ from: '2020-01-01', persons: 1 }], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2020-01', monthlyCents: rent }], ...patch,
})
const property = (id: string, name: string): Property => ({ id, name, kind: 'mfh', address: '', landlordName: null, iban: null, paymentDeadlineDays: null } as unknown as Property)

let properties: Property[] = []
let other: { units: Unit[]; tenancies: Tenancy[] } = { units: [], tenancies: [] }
let fetched: string[] = []
let failOther = false
let puts: Record<string, unknown>[] = []
let created: Unit | null = null
let features: { name: string; units: number }[] = []
let featureAnswer: () => unknown = () => ({})

beforeEach(() => {
  properties = [property('objekt-1', 'Haus A')]
  other = { units: [], tenancies: [] }
  fetched = []
  failOther = false
  puts = []
  created = null
  features = []
  featureAnswer = () => ({})
  sessionStorage.setItem('mietfuchs.stammdaten.reiter', 'wohnungen')
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    fetched.push(url)
    const path = url.split('?')[0] ?? url
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    if (path === '/api/properties') return json(properties)
    if (path === '/api/unit-features') return json(features)
    if (path.startsWith('/api/unit-features/')) return json(featureAnswer())
    if (path.startsWith('/api/units/') && init?.method === 'PUT') { puts.push(JSON.parse(String(init.body)) as Record<string, unknown>); return json({}) }
    if (path === '/api/units' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Partial<Unit>
      created = unit('W-neu', { ...body, propertyId: 'objekt-1' })
      return new Response(JSON.stringify(created), { status: 201, headers: { 'content-type': 'application/json' } })
    }
    if (failOther && url.includes('property=objekt-2')) return new Response(JSON.stringify({ error: 'Datenbank belegt' }), { status: 500, headers: { 'content-type': 'application/json' } })
    if (path === '/api/units' && url.includes('property=objekt-2')) return json(other.units)
    if (path === '/api/tenancies' && url.includes('property=objekt-2')) return json(other.tenancies)
    return json([])
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const page = (units: Unit[], tenancies: Tenancy[], onNavigate?: (tab: NavTarget, focus?: JumpTarget) => void, focus?: JumpTarget) => render(
  <PeriodProvider>
    <PropertyProvider>
      <UIProvider>
        <Stammdaten units={units} tenancies={tenancies} settings={null} reload={async () => {}} onNavigate={onNavigate} focus={focus ?? null} onFocusDone={() => {}} />
      </UIProvider>
    </PropertyProvider>
  </PeriodProvider>,
)
const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent ?? '')

test('kleiner Bestand: Mieter, Kaltmiete und je m² in der Zeile, keine Suche, Sortieren über den Kopf', async () => {
  page([unit('EG', { areaM2: 80 }), unit('OG', { areaM2: 50 }), unit('DG', { areaM2: 40 })], [tenancy('t1', 'EG', 80000), tenancy('t2', 'OG', 60000)])
  await screen.findByText('EG', undefined, SLOW)
  const eg = within(screen.getByText('EG').closest('tr') as HTMLElement)
  expect(eg.getByText('Mieter t1')).toBeTruthy()
  expect(eg.getByText(/^800,00\s€$/)).toBeTruthy()
  expect(eg.getByText(/^10,00\s€$/)).toBeTruthy()
  expect(eg.getByText('vermietet seit 01.01.2020')).toBeTruthy()
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.queryByRole('search')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Kaltmiete je m²' }))
  fireEvent.click(screen.getByRole('button', { name: 'Kaltmiete je m²' }))
  expect(screen.getByRole('button', { name: 'Kaltmiete je m²' }).closest('th')?.getAttribute('aria-sort')).toBe('descending')
  // OG 12,00 €, EG 10,00 €, DG ohne Miete unten
  expect(names()).toEqual(['OG', 'EG', 'DG'])
})

test('großer Bestand: Chip Größe und je m² absteigend (#1041), Leerstand als Chip', async () => {
  const units = Array.from({ length: 12 }, (_, i) => unit(`W${i + 1}`, { areaM2: 40 + i * 5 }))
  const tenancies = units.slice(0, 10).map((u, i) => tenancy(`t${i + 1}`, u.id, 50000 + ((i * 7919) % 30000)))
  page(units, tenancies)
  await screen.findByText('W1', undefined, SLOW)
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  fireEvent.click(screen.getByRole('button', { name: /^60 bis unter 80 m² \(/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Kaltmiete je m²' }))
  fireEvent.click(screen.getByRole('button', { name: 'Kaltmiete je m²' }))
  const visible = screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent)
  // 60 bis unter 80 m²: W5 (60), W6 (65), W7 (70), W8 (75)
  expect([...visible].sort()).toEqual(['W5', 'W6', 'W7', 'W8'])
  const perM2 = screen.getAllByRole('row').slice(1).map((r) => {
    const t = within(r).getAllByRole("cell")[4]?.textContent ?? ''
    return Number(t.replace(/[^\d,]/g, '').replace(',', '.'))
  })
  expect(perM2).toEqual([...perM2].sort((a, b) => b - a))
  fireEvent.click(screen.getByRole('button', { name: /^60 bis unter 80 m² \(/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Frei \(/ }))
  expect([...screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.textContent)].sort()).toEqual(['W11', 'W12'])
})

test('ab zwei Objekten: „Alle Objekte“ lädt das andere Objekt, dessen Zeile wechselt beim Bearbeiten', async () => {
  properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')]
  other = { units: [unit('B1', { propertyId: 'objekt-2', areaM2: 70 })], tenancies: [tenancy('tb', 'B1', 70000)] }
  const navigate = vi.fn()
  page([unit('A1')], [], navigate)
  await screen.findByText('A1', undefined, SLOW)
  const scope = await screen.findByRole('combobox', { name: 'Objekte' }, SLOW) as HTMLSelectElement
  expect(scope.value).toBe('property')
  expect(screen.queryByText('B1')).toBeNull()
  fireEvent.change(scope, { target: { value: 'all' } })
  // Durchsicht M1: Mitten im Laden stünden nur die eigenen Wohnungen auf dem Blatt und in der Datei
  const panel = within(scope.closest('.card') as HTMLElement)
  const buttons = ['Liste drucken', 'Als CSV exportieren'].map((name) => panel.getByRole('button', { name }) as HTMLButtonElement)
  expect(buttons.map((b) => b.disabled)).toEqual([true, true])
  expect(panel.getByText('Drucken und CSV gibt es, sobald alle Objekte geladen sind.')).toBeTruthy()
  await screen.findByText('B1', undefined, SLOW)
  await waitFor(() => expect(buttons.map((b) => b.disabled)).toEqual([false, false]))
  expect(screen.getByRole('heading', { name: 'Wohnungen aller Objekte' })).toBeTruthy()
  expect(fetched.some((u) => u.startsWith('/api/units') && u.includes('property=objekt-2'))).toBe(true)
  const b1 = within(screen.getByText('B1').closest('tr') as HTMLElement)
  expect(b1.getByText('Haus B')).toBeTruthy()
  expect(b1.getByText('Mieter tb')).toBeTruthy()
  // Die Spalte Objekt nennt das Ziel; in der Zeile nur kurz, dass gewechselt wird (Breite bei 1280 px)
  expect(b1.getByText('wechselt das Objekt')).toBeTruthy()
  fireEvent.click(b1.getByRole('button', { name: /bearbeiten: B1, wechselt zu „Haus B“/ }))
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('stammdaten', { kind: 'unit', id: 'B1' }), SLOW)
  // Gemerkt: „Alle Objekte“ bleibt beim nächsten Öffnen
  expect(JSON.parse(localStorage.getItem('mietfuchs.tabelle.wohnungen') ?? '{}').scope).toBe('all')
})

test('mit einem Objekt kein Feld „Objekte“ und keine Spalte Objekt', async () => {
  page([unit('A1')], [])
  await screen.findByText('A1', undefined, SLOW)
  expect(screen.queryByRole('combobox', { name: 'Objekte' })).toBeNull()
  expect(screen.queryByRole('columnheader', { name: 'Objekt' })).toBeNull()
})

test('ein Geschoss steht als Spalte Lage, nicht doppelt in der Unterzeile', async () => {
  page([unit('A1', { floor: '1. OG', notes: 'links' }), unit('A2')], [])
  await screen.findByText('A1', undefined, SLOW)
  expect(screen.getByRole('columnheader', { name: 'Lage' })).toBeTruthy()
  const a1 = within(screen.getByText('A1').closest('tr') as HTMLElement)
  expect(a1.getAllByText(/1\. OG/)).toHaveLength(1)
  expect(a1.getByText('links')).toBeTruthy()
})

// Durchsicht M1: Ein Sprung („Hier beheben →“) auf eine Wohnung, die ein gemerkter Chip ausblendet, nimmt Suche und
// Filter zurück; die Zeile und ihr ✎ sind zu sehen.
test('Sprung auf eine ausgefilterte Wohnung nimmt den gemerkten Filter zurück', async () => {
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, sort: null, filters: ['free'] }))
  const many = Array.from({ length: 12 }, (_, i) => unit(`W${i + 1}`, { areaM2: 50 }))
  page(many, many.slice(0, 10).map((u, i) => tenancy(`t${i}`, u.id, 50000)), undefined, { kind: 'unit', id: 'W3' })
  const edit = await screen.findByRole('button', { name: 'Wohnung bearbeiten: W3', hidden: true }, SLOW)
  await waitFor(() => expect(edit.closest('[hidden]')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Frei: Filter entfernen' })).toBeNull()
})

// Durchsicht S1: Die gemerkte Sortierung nach „Objekt“ übersteht das Neuladen, obwohl die Spalte erst erscheint, wenn
// die Objekte geladen sind.
test('gemerkte Sortierung nach Objekt unter „Alle Objekte“ bleibt nach dem Neuladen', async () => {
  properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')]
  other = { units: [unit('B1', { propertyId: 'objekt-2' })], tenancies: [] }
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, sort: { column: 'property', dir: 'desc' }, filters: [], scope: 'all' }))
  page([unit('A1')], [])
  await screen.findByText('B1', undefined, SLOW)
  const head = screen.getByRole('button', { name: 'Objekt' }).closest('th')
  expect(head?.getAttribute('aria-sort')).toBe('descending')
  expect(names()).toEqual(['Haus B', 'Haus A'])
  expect(JSON.parse(localStorage.getItem('mietfuchs.tabelle.wohnungen') ?? '{}').sort).toEqual({ column: 'property', dir: 'desc' })
})

// Durchsicht S2: Ein neues, leeres Objekt zeigt seinen Leerzustand auch, wenn „Alle Objekte“ gemerkt ist.
test('leeres Objekt unter „Alle Objekte“: der Leerzustand mit dem Weg zum Anlegen steht da', async () => {
  properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')]
  other = { units: [unit('B1', { propertyId: 'objekt-2' })], tenancies: [] }
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, sort: null, filters: [], scope: 'all' }))
  page([], [])
  await screen.findByText('B1', undefined, SLOW)
  expect(screen.getByText(/\+ Wohnung anlegen“/, { selector: '.empty' })).toBeTruthy()
})

// Durchsicht S3: Laden wie überall (useLoad): Ein Objekt, das sich nicht laden lässt, steht mit „Erneut versuchen“ da.
test('anderes Objekt scheitert: Satz mit „Erneut versuchen“, danach steht seine Wohnung da', async () => {
  properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')]
  other = { units: [unit('B1', { propertyId: 'objekt-2' })], tenancies: [] }
  failOther = true
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, sort: null, filters: [], scope: 'all' }))
  page([unit('A1')], [])
  const retry = await screen.findByRole('button', { name: 'Erneut versuchen' }, SLOW)
  expect(screen.getByText('A1')).toBeTruthy()
  failOther = false
  fireEvent.click(retry)
  await screen.findByText('B1', undefined, SLOW)
  expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).toBeNull()
})

// Integrationsdurchsicht S1: Nach dem Sprung auf eine ausgefilterte Wohnung hat ihr ✎ den Fokus, und beim Schließen des
// Fensters kehrt er dorthin zurück (nicht auf body).
test('Sprung auf eine ausgefilterte Wohnung: Fokus auf ihrem ✎, nach dem Schließen wieder dort', async () => {
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, sort: null, filters: ['free'] }))
  const many = Array.from({ length: 12 }, (_, i) => unit(`W${i + 1}`, { areaM2: 50 }))
  page(many, many.slice(0, 10).map((u, i) => tenancy(`t${i}`, u.id, 50000)), undefined, { kind: 'unit', id: 'W3' })
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  const edit = screen.getByRole('button', { name: 'Wohnung bearbeiten: W3', hidden: true })
  expect(edit.closest('[hidden]')).toBeNull()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), SLOW)
  await waitFor(() => expect(document.activeElement).toBe(edit), SLOW)
})

// Integrationsdurchsicht S3: Eine neue Wohnung, die die Suche gerade ausblendete, bleibt zu sehen; sonst sähe es aus, als
// fehle sie, und lüde zur zweiten Eingabe ein.
test('neue Wohnung unter aktiver Suche bleibt zu sehen', async () => {
  const many = Array.from({ length: 12 }, (_, i) => unit(`W${i + 1}`, { areaM2: 50 }))
  function Harness() {
    const [units, setUnits] = useState(many)
    return (
      <PeriodProvider>
        <PropertyProvider>
          <UIProvider>
            <Stammdaten units={units} tenancies={[]} settings={null} reload={async () => { if (created) setUnits([...many, created]) }} focus={null} onFocusDone={() => {}} />
          </UIProvider>
        </PropertyProvider>
      </PeriodProvider>
    )
  }
  render(<Harness />)
  fireEvent.change(await screen.findByRole('searchbox', undefined, SLOW), { target: { value: 'W1' } })
  fireEvent.click(screen.getByRole('button', { name: /Wohnung anlegen/ }))
  const box = screen.getByRole('dialog')
  fireEvent.change(within(box).getByLabelText(/^Name/), { target: { value: 'Dachgeschoss' } })
  fireEvent.change(within(box).getByLabelText(/^Wohnfläche/), { target: { value: '70' } })
  fireEvent.click(within(box).getByRole('button', { name: /^Anlegen$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), SLOW)
  const row = await screen.findByText('Dachgeschoss', undefined, SLOW)
  await waitFor(() => expect(row.closest('[hidden]')).toBeNull(), SLOW)
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/^5 von 13/), SLOW)
})

// Durchsicht der Integrationsbefunde: Ein erledigter Sprung gilt einmal. Wechselt danach das Objekt, nimmt er die Suche
// nicht noch einmal zurück.
test('nach einem Sprung: Objektwechsel lässt die eigene Suche stehen', async () => {
  properties = [property('objekt-1', 'Haus A'), property('objekt-2', 'Haus B')]
  const many = Array.from({ length: 12 }, (_, i) => unit(`W${i + 1}`, { areaM2: 50 }))
  function Switch() {
    const { setPropertyId } = useProperty()
    return <button type="button" onClick={() => setPropertyId('objekt-2')}>Wechseln</button>
  }
  render(
    <PeriodProvider>
      <PropertyProvider>
        <UIProvider>
          <Switch />
          <Stammdaten units={many} tenancies={[]} settings={null} reload={async () => {}} focus={{ kind: 'unit', id: 'W3' }} onFocusDone={() => {}} />
        </UIProvider>
      </PropertyProvider>
    </PeriodProvider>,
  )
  const dialog = await screen.findByRole('dialog', undefined, SLOW)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), SLOW)
  const search = screen.getByRole('searchbox') as HTMLInputElement
  fireEvent.change(search, { target: { value: 'W1' } })
  fireEvent.click(screen.getByRole('button', { name: 'Wechseln' }))
  await new Promise((r) => setTimeout(r, 300))
  expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('W1')
})

test('Merkmale (#1156): ohne eines kein „Merkmale verwalten“ und kein Filter, im Fenster nur ein leeres, freiwilliges Feld', async () => {
  page([unit('EG'), unit('OG')], [])
  await screen.findByText('EG', undefined, SLOW)
  await waitFor(() => expect(fetched.some((u) => u.startsWith('/api/unit-features'))).toBe(true))
  expect(screen.queryByRole('button', { name: /Merkmale verwalten/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Wohnung bearbeiten: EG' }))
  const field = await screen.findByRole<HTMLInputElement>('combobox', { name: 'Merkmale' })
  expect(field.value).toBe('')
  expect(field.required).toBe(false)
  expect(screen.getByText(/Freiwillig, zum Suchen und Filtern/)).toBeTruthy()
  expect(screen.queryByRole('list', { name: 'Gewählte Merkmale' })).toBeNull()
})

test('Merkmale (#1156): stehen unter dem Namen, der Filter verlangt alle gewählten und gilt zusammen mit „Frei“', async () => {
  features = [{ name: 'Balkon', units: 10 }, { name: 'Dusche', units: 6 }]
  const units = Array.from({ length: 12 }, (_, i) => unit(`W${i}`, { features: [...(i < 10 ? ['Balkon'] : []), ...(i % 2 === 0 ? ['Dusche'] : [])] }))
  page(units, units.filter((_, i) => i !== 4 && i !== 5).map((u) => tenancy(`t-${u.id}`, u.id, 50000)))
  await screen.findByText('W0', undefined, SLOW)
  expect(within(screen.getByText('W0').closest('tr') as HTMLElement).getByText('Balkon, Dusche')).toBeTruthy()
  expect(await screen.findByRole('button', { name: 'Merkmale verwalten …' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  expect(screen.getByText('Mehrere gewählte müssen alle zutreffen.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Balkon/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Dusche/ }))
  const shown = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]?.firstChild?.textContent)
  await waitFor(() => expect(shown()).toEqual(['W0', 'W2', 'W4', 'W6', 'W8']))
  fireEvent.click(screen.getByRole('button', { name: /^Frei/ }))
  await waitFor(() => expect(shown()).toEqual(['W4']))
})

test('Merkmale (#1156): ab zwei Einheiten Suche und Filter, sobald eine ein Merkmal hat', async () => {
  features = [{ name: 'Balkon', units: 1 }]
  page([unit('EG', { features: ['Balkon'] }), unit('OG')], [])
  await screen.findByText('EG', undefined, SLOW)
  expect(screen.getByRole('searchbox')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^Filter/ }))
  fireEvent.click(screen.getByRole('button', { name: /^Balkon/ }))
  await waitFor(() => expect(names().some((n) => n.startsWith('OG'))).toBe(false))
})

test('Merkmale (#1156): eine einzige Einheit mit Merkmal braucht keine Suche', async () => {
  page([unit('EG', { features: ['Balkon'] })], [])
  await screen.findByText('EG', undefined, SLOW)
  expect(screen.queryByRole('searchbox')).toBeNull()
})

test('Merkmale (#1156): beim Speichern noch getippt und neu: Die Meldung nennt es', async () => {
  features = [{ name: 'Keller', units: 1 }]
  page([unit('EG'), unit('OG', { features: ['Keller'] })], [])
  await screen.findByText('EG', undefined, SLOW)
  fireEvent.click(screen.getByRole('button', { name: 'Wohnung bearbeiten: EG' }))
  fireEvent.change(await screen.findByRole('combobox', { name: 'Merkmale' }), { target: { value: 'Kel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Speichern' }))
  expect(await screen.findByText(/„EG“ gespeichert\. Merkmal „Kel“ neu angelegt\./, undefined, SLOW)).toBeTruthy()
})

// Der Bestand, wie App.tsx ihn nach dem Neuladen hereinreicht
function Stock({ first, next }: { first: Unit[]; next: () => Unit[] }) {
  const [units, setUnits] = useState(first)
  return <PeriodProvider><PropertyProvider><UIProvider><Stammdaten units={units} tenancies={[]} settings={null} reload={async () => setUnits(next())} focus={null} onFocusDone={() => {}} /></UIProvider></PropertyProvider></PeriodProvider>
}
const manage = async () => {
  await screen.findByText('EG', undefined, SLOW)
  const trigger = await screen.findByRole('button', { name: 'Merkmale verwalten …' })
  trigger.focus()
  fireEvent.click(trigger)
  return within(await screen.findByRole('dialog', { name: 'Merkmale verwalten' }))
}

test('Merkmale (#1156): Der gewählte Filter geht beim Umbenennen mit', async () => {
  features = [{ name: 'Aufzug', units: 1 }]
  localStorage.setItem('mietfuchs.tabelle.wohnungen', JSON.stringify({ v: 1, filters: ['feature-aufzug'] }))
  featureAnswer = () => { features = [{ name: 'Lift', units: 1 }]; return { name: 'Lift', units: 1, merged: false, groupId: 9 } }
  render(<Stock first={[unit('EG', { features: ['Aufzug'] }), unit('OG')]} next={() => [unit('EG', { features: ['Lift'] }), unit('OG')]} />)
  const drawer = await manage()
  fireEvent.click(drawer.getByRole('button', { name: 'Umbenennen: Aufzug' }))
  fireEvent.change(drawer.getByRole('textbox'), { target: { value: 'Lift' } })
  fireEvent.click(drawer.getByRole('button', { name: 'Speichern' }))
  await drawer.findByText(/heißt jetzt „Lift“/)
  await waitFor(() => expect(JSON.parse(localStorage.getItem('mietfuchs.tabelle.wohnungen') ?? '{}')).toMatchObject({ filters: ['feature-lift'] }))
  expect(names().some((n) => n.startsWith('OG'))).toBe(false)
})

test('Merkmale (#1156): Ist das letzte gelöscht, steht der Fokus nach dem Schließen auf der Überschrift der Karte', async () => {
  features = [{ name: 'Aufzug', units: 1 }]
  featureAnswer = () => { features = []; return { name: 'Aufzug', units: 1, merged: false, groupId: 9 } }
  render(<Stock first={[unit('EG', { features: ['Aufzug'] }), unit('OG')]} next={() => [unit('EG'), unit('OG')]} />)
  const drawer = await manage()
  fireEvent.click(drawer.getByRole('button', { name: 'Löschen: Aufzug' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Löschen' }))
  await drawer.findByText(/Keine Wohnung hat ein Merkmal/)
  // ✕, die Meldung und der Fuß heißen alle „Schließen“
  fireEvent.click(drawer.getAllByRole('button', { name: 'Schließen' }).at(-1) ?? expect.fail('Schließen'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Wohnungen' }))
})

test('Leerstandsmiete (#1199): zugeklappt ohne Eintrag, Zeile dazu, Fehler am Feld, gespeichert als Staffel; bei Selbstnutzung nicht gefragt', async () => {
  page([unit('EG'), unit('OG', { vacancyRents: [{ from: '2025-01', monthlyCents: 65000 }] }), unit('DG', { participates: false, selfUsed: true })], [])
  await screen.findByText('EG', undefined, SLOW)
  const open = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: `Wohnung bearbeiten: ${name}` }))
    return within(await screen.findByRole('dialog', { name: 'Wohnung bearbeiten' }))
  }
  const details = (d: Awaited<ReturnType<typeof open>>) => d.queryByText(/^Leerstandsmiete - für die Schätzung/)?.closest('details') ?? null
  const close = async (d: Awaited<ReturnType<typeof open>>) => { fireEvent.click(d.getAllByRole('button', { name: 'Schließen' })[0] as HTMLElement); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()) }
  const own = await open('DG')
  expect(details(own)).toBeNull()
  await close(own)
  const stored = await open('OG')
  expect(details(stored)?.open).toBe(true)
  expect(stored.getByLabelText<HTMLInputElement>(/^Kaltmiete €\/Monat/).value).toBe('650,00')
  // Die letzte Zeile weg: Der Bereich bleibt offen, der Fokus an seiner Überschrift
  fireEvent.click(within(details(stored) ?? expect.fail('Bereich')).getByRole('button', { name: 'Zeile entfernen' }))
  expect(stored.queryByLabelText(/^Kaltmiete €\/Monat/)).toBeNull()
  expect(details(stored)?.open).toBe(true)
  expect(document.activeElement?.tagName).toBe('SUMMARY')
  fireEvent.click(stored.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1))
  expect(puts.pop()?.vacancyRents).toBeNull()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const eg = await open('EG')
  expect(details(eg)?.open).toBe(false)
  fireEvent.click(eg.getByText('+ Leerstandsmiete ab Monat …'))
  fireEvent.change(eg.getByLabelText(/^Kaltmiete €\/Monat/), { target: { value: '700' } })
  fireEvent.click(eg.getByRole('button', { name: 'Speichern' }))
  expect((await eg.findAllByText(/Leerstandsmiete, Zeile 1: Geben Sie den Monat ein/)).length).toBeGreaterThan(0)
  expect(puts).toEqual([])
  fireEvent.change(eg.getByRole('textbox', { name: /^Leerstandsmiete gültig ab/ }), { target: { value: '3.2024' } })
  fireEvent.click(eg.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1))
  expect(puts[0]?.vacancyRents).toEqual([{ from: '2024-03', monthlyCents: 70000 }])
})

test('Schlüssel (#1198): in der Zeile unter dem Namen, im Fenster ergänzt, entfernt und gespeichert', async () => {
  page([unit('EG', { lockKeys: [{ kind: 'Wohnungstür', count: 3 }, { kind: 'Keller', count: 1 }] })], [])
  expect(await screen.findByText(/3 × Wohnungstür, 1 × Keller/, undefined, SLOW)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Wohnung bearbeiten: EG' }))
  const d = within(await screen.findByRole('dialog', { name: 'Wohnung bearbeiten' }))
  expect(d.getAllByLabelText<HTMLInputElement>(/^Art des Schlüssels/).map((x) => x.value)).toEqual(['Wohnungstür', 'Keller'])
  fireEvent.click(d.getByRole('button', { name: 'Schlüssel 2 entfernen' }))
  fireEvent.click(d.getByRole('button', { name: '+ Schlüssel …' }))
  fireEvent.change(d.getAllByLabelText(/^Art des Schlüssels/)[1] as HTMLElement, { target: { value: 'Briefkasten' } })
  fireEvent.change(d.getAllByLabelText(/^Anzahl/)[1] as HTMLElement, { target: { value: '2' } })
  fireEvent.click(d.getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(puts).toHaveLength(1))
  expect(puts[0]?.lockKeys).toEqual([{ kind: 'Wohnungstür', count: 3 }, { kind: 'Briefkasten', count: 2 }])
})
