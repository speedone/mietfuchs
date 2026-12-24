// @vitest-environment jsdom
// Jahresplan im Reiter „Anstehend“ (#801, Entwurf 2026-12-05 9.3): Umschalter „Liste | Jahresplan“, gemerkt im Browser
// (Voreinstellung Liste), Jahr blättern mit ‹ ›, ein fälliger Punkt öffnet „Erledigt eintragen“ vorbelegt, ein Haken die Arbeit.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CustomReminder, Equipment, WorkEntry } from '../../../shared/types.ts'
import type { Unit } from '../types'
import Wartung from './Wartung'
import YearPlan from '../components/YearPlan'
import { dutyGroups } from '../dutyView'
import { YEAR_PLAN_VIEW_KEY } from '../yearPlan'

const works: WorkEntry[] = [{
  id: 'w1', propertyId: 'p1', unitId: null, equipmentId: 'lift', dutyKey: 'elevator.main', kind: 'inspection', contractor: 'Prüfstelle',
  byCommunity: false, description: null, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], doneOn: '2025-01-15',
}]
const units = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }] as Unit[]
const duty = (over: Partial<DutyListItem>): DutyListItem => ({
  id: 'lift:elevator.main', equipmentId: 'lift', dutyKey: 'elevator.main', title: 'Hauptprüfung des Aufzugs', rank: 'due', lawParam: 'x',
  applies: 'yes', intervalMonths: 24, calendarYears: false, lastDoneOn: '2025-01-15', nextDue: '2026-12-31', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null,
  norm: 'BetrSichV Anhang 2 Abschnitt 2 Nr. 4.1', setting: { equipmentId: 'lift', dutyKey: 'elevator.main', lastDoneOn: '2025-01-15', lastDueMonth: '2025-01' }, ...over,
})

let sent: { url: string; method: string; body: unknown }[]
let reminders: CustomReminder[]
beforeEach(() => {
  localStorage.clear()
  sent = []
  reminders = [{ id: 'r1', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne reinigen', dueOn: '2027-01-31', anchorDay: 31, repeatMonths: 18, note: null, doneOn: null, damageId: null }]
  const items = [
    duty({}),
    duty({ id: 'sm:smokeAlarm.inspection', equipmentId: 'sm', dutyKey: 'smokeAlarm.inspection', title: 'Inspektion und Wartung der Rauchwarnmelder', rank: 'recommended', norm: 'DIN 14676-1', nextDue: '2027-06-01', latestDue: '2027-09-01', equipmentLabel: 'Rauchwarnmelder', unitName: 'EG', setting: null }),
    // Ohne Datum der letzten Prüfung, Termin aus dem Einbau vorbei (Gruppe „Datum der letzten Prüfung fehlt“).
    duty({ id: 'gas:heating.measurement', equipmentId: 'gas', dutyKey: 'heating.measurement', title: 'Abgasmessung', lastDoneOn: null, nextDue: '2020-06-01', lastDoneMissing: true, equipmentLabel: 'Gastherme', kindLabel: 'Gastherme', unitId: 'u1', unitName: 'EG', setting: null }),
  ]
  const equipment: Equipment[] = [{ id: 'lift', propertyId: 'p1', unitId: null, kind: 'elevator', label: 'Aufzug', quantity: 1 }]
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    sent.push({ url, method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items })
    if (url.startsWith('/api/custom-reminders') && method === 'GET') return json(reminders)
    if (url.includes('/done')) return json({ ...reminders[0], dueOn: '2028-07-31' })
    if (url.startsWith('/api/custom-reminders')) return json(reminders[0], method === 'POST' ? 201 : 200)
    if (url.includes('/duties/')) return json({ setting: null })
    if (url.startsWith('/api/meters')) return json([])
    if (url.startsWith('/api/works')) return json(works)
    if (url.startsWith('/api/costItems') || url.startsWith('/api/damages')) return json([])
    return json(equipment)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const page = () => render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)

test('Voreinstellung Liste; Jahresplan mit Monaten als Spalten, Jahr blättern', async () => {
  page()
  const list = await screen.findByRole('button', { name: 'Liste' })
  expect(list.getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('table', { name: /^Jahresplan/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Jahresplan' }))
  const plan = screen.getByRole('table', { name: 'Jahresplan 2026' })
  expect(within(plan).getAllByRole('columnheader').map((c) => c.textContent)).toHaveLength(13)
  // Hauptprüfung fällig am 31.12.2026: Punkt im Dezember
  expect(within(plan).getByRole('button', { name: /Hauptprüfung des Aufzugs, Aufzug: fällig im Dezember 2026, Erledigt eintragen/ })).toBeTruthy()
  // Datum der letzten Prüfung fehlt: Zeile ohne Termin, nie rot
  expect(within(plan).getByText(/Datum fehlt/)).toBeTruthy()
  expect(within(plan).queryByRole('button', { name: /Abgasmessung.*Erledigt eintragen/ })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Vorjahr' }))
  const before = screen.getByRole('table', { name: 'Jahresplan 2025' })
  expect(within(before).getByRole('button', { name: /Hauptprüfung des Aufzugs, Aufzug: erledigt im Januar 2025, Arbeit öffnen/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Folgejahr' }))
  fireEvent.click(screen.getByRole('button', { name: 'Folgejahr' }))
  const next = screen.getByRole('table', { name: 'Jahresplan 2027' })
  expect(within(next).queryByRole('button', { name: /Hauptprüfung/ })).toBeNull()
})

test('Klick auf einen fälligen Punkt öffnet „Erledigt eintragen“ vorbelegt, ein Haken die Arbeit', async () => {
  page()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahresplan' }))
  fireEvent.click(screen.getByRole('button', { name: /fällig im Dezember 2026, Erledigt eintragen/ }))
  const drawer = await screen.findByRole('dialog')
  expect((within(drawer).getByLabelText(/^Art/) as HTMLSelectElement).value).toBe('inspection')
  expect((within(drawer).getByLabelText(/^Erledigt die Prüfung/) as HTMLSelectElement).value).toBe('elevator.main')
})

test('die gewählte Ansicht bleibt nach dem Neuladen', async () => {
  const first = page()
  fireEvent.click(await screen.findByRole('button', { name: 'Jahresplan' }))
  first.unmount()
  page()
  expect((await screen.findByRole('button', { name: 'Jahresplan' })).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('table', { name: 'Jahresplan 2026' })).toBeTruthy()
})

// Durchsicht M3: Ein Sprung zur Gruppe zeigt die Liste, ohne die gemerkte Wahl zu ändern, und fokussiert nach dem Zeichnen.
test('Sprung zur Gruppe bei gemerktem Jahresplan: Liste, Fokus auf der Überschrift, Wahl bleibt', async () => {
  localStorage.setItem(YEAR_PLAN_VIEW_KEY, 'plan')
  render(<UIProvider><Wartung units={units} tenancies={[]} focus={{ kind: 'duties', group: 'missingDate' }} onFocusDone={() => {}} /></UIProvider>)
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Datum der letzten Prüfung fehlt'))
  expect(localStorage.getItem(YEAR_PLAN_VIEW_KEY)).toBe('plan')
  expect(screen.getByRole('button', { name: 'Liste' }).getAttribute('aria-pressed')).toBe('true')
})

// Durchsicht S4/S5: Zellen ohne Knopfrahmen, überfällig mit eigenem Zeichen, im Druck mit dem Objekt.
test('Zellen: eigener Knopf, überfällig mit anderem Zeichen als fällig, Legende mit beiden; Druckzeile nennt das Objekt', () => {
  const today = '2026-12-05'
  const items = [
    { id: 'a:x', equipmentId: 'a', dutyKey: 'elevator.main', title: 'Hauptprüfung', rank: 'due' as const, lawParam: 'x', applies: 'yes' as const,
      intervalMonths: 24, calendarYears: false, lastDoneOn: '2024-10-01', nextDue: '2026-10-01', latestDue: null, responsible: 'landlord' as const,
      costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null, norm: 'x', setting: null },
    { id: 'b:x', equipmentId: 'b', dutyKey: 'elevator.interim', title: 'Zwischenprüfung', rank: 'due' as const, lawParam: 'x', applies: 'yes' as const,
      intervalMonths: 24, calendarYears: false, lastDoneOn: '2025-12-20', nextDue: '2026-12-20', latestDue: null, responsible: 'landlord' as const,
      costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null, norm: 'x', setting: null },
  ] satisfies DutyListItem[]
  render(<YearPlan groups={dutyGroups(items, today)} works={[]} today={today} propertyName="Lindenweg 12" onDone={() => {}} />)
  const overdue = screen.getByRole('button', { name: /Hauptprüfung, Aufzug: überfällig seit Oktober 2026/ })
  const due = screen.getByRole('button', { name: /Zwischenprüfung, Aufzug: fällig im Dezember 2026/ })
  expect(overdue.classList.contains('btn')).toBe(false)
  expect(overdue.classList.contains('plan-cell')).toBe(true)
  expect(overdue.textContent).not.toBe(due.textContent)
  const legend = screen.getByText(/fällig/, { selector: 'p[data-year-plan-legend]' })
  expect(legend.textContent).toContain(`${overdue.textContent} überfällig`)
  expect(legend.textContent).toContain(`${due.textContent} fällig`)
  expect(screen.getByText('Lindenweg 12: Jahresplan 2026', { selector: '.print-only' })).toBeTruthy()
})
