// @vitest-environment jsdom
// Arbeiten der Seite „Ausstattung & Wartung“ (#801, PR 5): „Arbeit anlegen“ und „Dokument anlegen“ an Gerät und
// Prüfung (E27), die Liste „Erledigt & Schäden“ mit dem Fenster zum Bearbeiten (gesehener Stand mit). Die Auswahlfelder
// zeigen den gespeicherten Wert. „Kosten je Wohnung“ ist ein Bericht (CostsByUnitReport.test.tsx).
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CostItem, CostsByUnit, Equipment, WorkEntry } from '../../../shared/types.ts'
import type { Unit } from '../types'
import { chooseAction } from '../testing/actionMenu'
import Wartung from './Wartung'

const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const equipment: Equipment[] = [{ id: 'th', propertyId: 'p1', unitId: 'u1', kind: 'heating', label: 'Gastherme', quantity: 1 }]
const duty: DutyListItem = {
  id: 'th:heating.maintenance', equipmentId: 'th', dutyKey: 'heating.maintenance', title: 'Wartung der Heizung', rank: 'recommended', lawParam: 'x',
  applies: 'yes', intervalMonths: 12, calendarYears: false, lastDoneOn: null, nextDue: '2026-12-20', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Gastherme', kindLabel: 'Heizung', unitId: 'u1', unitName: 'EG', meterId: null, norm: 'Herstellerangabe', setting: null,
}
const work: WorkEntry = {
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: 'th', dutyKey: 'heating.maintenance', kind: 'maintenance', doneOn: '2026-03-04',
  contractor: 'Heizung Huber', byCommunity: false, description: 'Brenner gereinigt', note: null, damageId: null, costItemIds: ['c1'], dutyEquipmentIds: [],
}
const costItems = [{ id: 'c1', propertyId: 'p1', period: '2026-01', category: 'Heizung und Warmwasser', description: 'Wartung Therme', amountCents: 18900, key: 'area', vendor: 'Heizung Huber' }] as CostItem[]
const report: CostsByUnit = { year: 2026, totalCents: 48900, rows: [
  { unitId: 'u1', name: 'EG', runningCents: 18900, maintenanceCents: 0, fromWorksCents: 18900, totalCents: 18900, items: [
    { costItemId: 'c1', category: 'Heizung und Warmwasser', description: 'Wartung Therme', vendor: 'Heizung Huber', invoiceFile: '7_Wartung Therme.pdf', amountCents: 18900, maintenance: false,
      works: [{ id: 'w1', doneOn: '2026-03-04', kind: 'maintenance', contractor: 'Heizung Huber' }] },
  ] },
  { unitId: null, name: 'Ganzes Haus', runningCents: 0, maintenanceCents: 30000, fromWorksCents: 0, totalCents: 30000, items: [
    { costItemId: 'c2', category: 'Nicht umlagefähig', description: 'Dachreparatur', vendor: null, invoiceFile: null, amountCents: 30000, maintenance: true, works: [] },
  ] },
] }

let sent: { url: string; method: string; body: unknown }[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items: [duty] })
    if (url.startsWith('/api/custom-reminders')) return json([])
    if (url.startsWith('/api/meters')) return json([])
    if (url.startsWith('/api/costs-by-unit')) return json(report)
    if (url.startsWith('/api/costItems')) return json(costItems)
    if (url.startsWith('/api/damages')) return json([])
    if (url.startsWith('/api/documents')) return json([])
    if (url.startsWith('/api/works') && method === 'GET') return json([work])
    if (url.startsWith('/api/works')) return json(work, method === 'POST' ? 201 : 200)
    return json(equipment)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const selectsShowStored = (drawer: HTMLElement) => {
  for (const s of within(drawer).getAllByRole('combobox') as HTMLSelectElement[]) expect(s.selectedOptions[0]?.value).toBe(s.value)
}

test('„Arbeit anlegen“ an der Gerätezeile: Ort vorbelegt, gespeichert wird über /api/works', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Geräte' }))
  await chooseAction(await screen.findByRole('button', { name: 'Mehr zu Gastherme' }), 'Arbeit anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(drawer).getByLabelText(/^Gerät/) as HTMLSelectElement).value).toBe('equipment:th')
  expect((within(drawer).getByLabelText(/^Wo/) as HTMLSelectElement).value).toBe('unit:u1')
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'repair' } })
  fireEvent.change(within(drawer).getByLabelText(/^Am/), { target: { value: '2026-11-30' } })
  selectsShowStored(drawer)
  expect(within(drawer).getByText(/hier verknüpfen Sie ihn nur/)).toBeTruthy()
  fireEvent.click(within(drawer).getByLabelText(/Wartung Therme/))
  fireEvent.click(within(drawer).getByRole('button', { name: 'Anlegen' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'POST' && s.url.startsWith('/api/works'))).toBe(true))
  const post = sent.find((s) => s.method === 'POST' && s.url.startsWith('/api/works'))
  expect(post?.body).toMatchObject({ kind: 'repair', doneOn: '2026-11-30', equipmentId: 'th', dutyKey: null, costItemIds: ['c1'] })
})

test('„Arbeit anlegen“ an einer Prüfung: Gerät, Art und Pflicht vorbelegt und sichtbar', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  await chooseAction(await screen.findByRole('button', { name: 'Mehr zu Wartung der Heizung, Gastherme, EG' }), 'Arbeit anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect((within(drawer).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('inspection')
  expect((within(drawer).getByLabelText(/^Erledigt die Prüfung/) as HTMLSelectElement).value).toBe('heating.maintenance')
  selectsShowStored(drawer)
})

test('Wechselt die Art auf Reparatur, verschwindet die Pflicht aus Fenster und Rumpf', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  await chooseAction(await screen.findByRole('button', { name: 'Mehr zu Wartung der Heizung, Gastherme, EG' }), 'Arbeit anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'repair' } })
  expect(within(drawer).queryByLabelText(/^Erledigt die Prüfung/)).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'inspection' } })
  expect((within(drawer).getByLabelText(/^Erledigt die Prüfung/) as HTMLSelectElement).value).toBe('')
  selectsShowStored(drawer)
})

test('Erneuerung an einem Gerät weist auf „Erneuern“ in der Ausstattung hin, an der Wohnung nicht', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Anstehend' }))
  await chooseAction(await screen.findByRole('button', { name: 'Mehr zu Wartung der Heizung, Gastherme, EG' }), 'Arbeit anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  expect(within(drawer).queryByText(/„Erneuern“/)).toBeNull()
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'renewal' } })
  expect(within(drawer).getByText(/„Erneuern“/)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Gerät/), { target: { value: '' } })
  expect(within(drawer).queryByText(/„Erneuern“/)).toBeNull()
})

test('Eine gespeicherte Verknüpfung bleibt in der Liste, auch abgewählt und nach anderem Datum', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  const table = await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Wartung am 04\.03\.2026/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  fireEvent.click(within(drawer).getByLabelText(/Wartung Therme/))
  fireEvent.change(within(drawer).getByLabelText(/^Am/), { target: { value: '2020-01-01' } })
  expect((within(drawer).getByLabelText(/Wartung Therme/) as HTMLInputElement).checked).toBe(false)
})

test('„Dokument anlegen“ an einer Arbeit: Bezug ist die Arbeit', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  await chooseAction(screen.getByRole('button', { name: 'Mehr zu Wartung am 04.03.2026' }), 'Dokument anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  const subject = within(drawer).getByLabelText(/^Bezug/) as HTMLSelectElement
  expect(subject.value).toBe('w:w1')
  expect(subject.selectedOptions[0]?.textContent).toBe('Wartung vom 04.03.2026, Gastherme')
  // Praxisrunde B: Das Datum ist der Tag der Arbeit, nicht heute.
  expect((within(drawer).getByLabelText(/^Datum/) as HTMLInputElement).value).toBe('2026-03-04')
})

test('Das Fenster der Arbeit nennt ihre Dokumente und legt dort ab, mit Bezug und Tag der Arbeit (Praxisrunde B)', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  const table = await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Wartung am 04\.03\.2026/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  expect(await within(drawer).findByRole('heading', { name: 'Dokumente (0)' })).toBeTruthy()
  await waitFor(() => expect(sent.some((s) => s.method === 'GET' && s.url.startsWith('/api/documents?work=w1'))).toBe(true))
  fireEvent.click(within(drawer).getByRole('button', { name: '+ Dokument anlegen' }))
  const inner = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  expect((within(inner).getByLabelText(/^Bezug/) as HTMLSelectElement).value).toBe('w:w1')
  expect((within(inner).getByLabelText(/^Datum/) as HTMLInputElement).value).toBe('2026-03-04')
  expect((within(inner).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('pruefnachweis')
})

test('„Dokument anlegen“ an der Gerätezeile: Bezug ist das Gerät', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Geräte' }))
  await chooseAction(await screen.findByRole('button', { name: 'Mehr zu Gastherme' }), 'Dokument anlegen')
  const drawer = await screen.findByRole('dialog', { name: 'Dokument anlegen' })
  const subject = within(drawer).getByLabelText(/^Bezug/) as HTMLSelectElement
  expect(subject.value).toBe('e:th')
  expect(subject.selectedOptions[0]?.textContent).toBe('Gastherme (Wohnung EG)')
})

test('Reiter „Erledigt & Schäden“: Arbeit mit Kosten; Bearbeiten zeigt den gespeicherten Stand und schickt ihn mit', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  const table = await screen.findByRole('table', { name: 'Erledigt & Schäden' })
  expect(within(table).getByText('Gastherme, Wohnung EG')).toBeTruthy()
  expect(within(table).getByText('189,00 €')).toBeTruthy()
  fireEvent.click(within(table).getByRole('button', { name: /Bearbeiten: Wartung am 04\.03\.2026/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit bearbeiten' })
  selectsShowStored(drawer)
  expect((within(drawer).getByLabelText(/Wartung Therme/) as HTMLInputElement).checked).toBe(true)
  fireEvent.change(within(drawer).getByLabelText(/^Notiz/), { target: { value: 'Nächstes Mal Abgasmessung mit' } })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Speichern' }))
  await waitFor(() => expect(sent.some((s) => s.method === 'PUT' && s.url.startsWith('/api/works/w1'))).toBe(true))
  const put = sent.find((s) => s.method === 'PUT')
  expect(put?.body).toMatchObject({ note: 'Nächstes Mal Abgasmessung mit', ifUnchanged: { id: 'w1' } })
})

// Siebte Durchsicht der Einheitlichkeit (#991): Im Menü „Mehr“ nennt „… löschen …“ das Ding, und „Ausbauen“ öffnet ein
// Fenster, das so heißt.
// Gelöscht wird im Fenster „… bearbeiten“, nicht im Menü (Rückmeldung zu #991); „Gastherme ausbauen“ löscht nicht.
test('Gerätezeile: „Löschen …“ im Fenster „Gastherme bearbeiten“, nicht im Menü; „Ausbauen“ öffnet „Gastherme ausbauen“', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Geräte' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Mehr zu Gastherme' }))
  expect(screen.queryByRole('menuitem', { name: /löschen/ })).toBeNull()
  fireEvent.click(screen.getByRole('menuitem', { name: 'Ausbauen' }))
  const removal = await screen.findByRole('dialog', { name: 'Gastherme ausbauen' })
  expect(within(removal).queryByRole('button', { name: 'Löschen …' })).toBeNull()
  // Vorbelegt geöffnet gilt es als geändert: Schließen fragt „Änderungen verwerfen?“
  fireEvent.click(within(removal).getByRole('button', { name: 'Abbrechen' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Änderungen verwerfen?' })).getByRole('button', { name: 'Verwerfen' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: /^✎ Bearbeiten: Gastherme/ }))
  const drawer = await screen.findByRole('dialog', { name: 'Gastherme bearbeiten' })
  fireEvent.click(within(drawer).getByRole('button', { name: 'Löschen …' }))
  fireEvent.click(within(await screen.findByRole('alertdialog', { name: '„Gastherme“ löschen?' })).getByRole('button', { name: 'Löschen' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Gastherme bearbeiten' })).toBeNull())
})

test('Prüfung ohne Vorbelegung: „Wo“ nennt den Weg, Wohnung und Gerät führen zu „Erledigt die Prüfung“ (#1222)', async () => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Erledigt & Schäden' }))
  fireEvent.click(await screen.findByRole('button', { name: '+ Arbeit anlegen' }))
  const drawer = await screen.findByRole('dialog', { name: 'Arbeit anlegen' })
  fireEvent.change(within(drawer).getByLabelText(/^Art/), { target: { value: 'maintenance' } })
  expect(within(drawer).getByText(/Wählen Sie die Wohnung, dann das Gerät/)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Wo/), { target: { value: 'unit:u1' } })
  expect(within(drawer).getByText(/Wählen Sie das Gerät, erscheint/)).toBeTruthy()
  fireEvent.change(within(drawer).getByLabelText(/^Gerät/), { target: { value: 'equipment:th' } })
  expect(within(drawer).getByLabelText(/^Erledigt die Prüfung/)).toBeTruthy()
  selectsShowStored(drawer)
})
