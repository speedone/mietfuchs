// @vitest-environment jsdom
// Die Listen der Seite „Ausstattung & Wartung“ mit vielen Zeilen (#1139, #1140): Filter, Gruppen und Druck in der gemeinsamen
// Werkzeugzeile. Mit wenigen Zeilen bleiben nur Drucken und CSV; das prüfen die Tests der einzelnen Reiter.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import type { Damage, Equipment, WorkEntry } from '../../../shared/types.ts'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { Unit } from '../types'
import Wartung from './Wartung'

const nr = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const units = nr(6).map((i) => ({ id: `u${i}`, propertyId: 'p1', name: `Wohnung ${i}`, areaM2: 60, participates: true })) as Unit[]
const equipment: Equipment[] = [
  ...nr(6).map((i): Equipment => ({ id: `r${i}`, propertyId: 'p1', unitId: `u${i}`, kind: 'smokeAlarm', label: `Melder ${i}`, quantity: 1 })),
  ...nr(5).map((i): Equipment => ({ id: `g${i}`, propertyId: 'p1', unitId: `u${i}`, kind: 'gasHeater', label: `Therme ${i}`, quantity: 1 })),
]
const damages = nr(6).map((i): Damage => ({
  id: `s${i}`, propertyId: 'p1', unitId: `u${i}`, equipmentId: null, tenancyId: null, noticedOn: `2026-03-0${i}`, reportedBy: null, title: `Vorfall ${i}`, description: null,
  cause: 'unknown', insurance: null, status: i === 1 ? 'done' : 'open', doneOn: i === 1 ? '2026-03-20' : null, kind: i > 4 ? 'request' : null,
}))
const works = nr(6).map((i): WorkEntry => ({
  id: `w${i}`, propertyId: 'p1', unitId: `u${i}`, equipmentId: null, dutyKey: null, kind: 'repair', doneOn: `2026-02-0${i}`, contractor: null, byCommunity: false,
  description: `Einsatz ${i}`, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [],
}))
const duty = (i: number, patch: Partial<DutyListItem> = {}): DutyListItem => ({
  id: `d${i}`, equipmentId: `g${i}`, dutyKey: 'gas.check', title: `Pflicht ${i}`, rank: 'due', applies: 'yes', responsible: 'landlord', intervalMonths: 12, calendarYears: false,
  nextDue: '2030-01-01', latestDue: null, lastDoneOn: '2025-01-01', note: null, equipmentLabel: `Therme ${i}`, kindLabel: 'Gastherme', unitId: `u${i}`, unitName: `Wohnung ${i}`, meterId: null, norm: null, setting: null, ...patch,
}) as unknown as DutyListItem
const duties = [duty(1, { nextDue: '2026-04-25' }), ...nr(10).slice(1).map((i) => duty(i, { nextDue: `2030-01-${String(i).padStart(2, '0')}` }))]

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/duties')) return json({ today: '2026-04-20', items: duties })
    if (url.startsWith('/api/damages')) return json(damages)
    if (url.startsWith('/api/works')) return json(works)
    if (url.startsWith('/api/equipment')) return json(equipment)
    return json([])
  })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const openTab = async (name: string) => {
  render(<UIProvider><Wartung units={units} tenancies={[]} /></UIProvider>)
  const tab = await screen.findByRole('tab', { name })
  fireEvent.click(tab)
  return within(await screen.findByRole('tabpanel', { name }))
}
const shownRows = (table: HTMLElement) => [...table.querySelectorAll<HTMLElement>('tbody tr')].filter((r) => !r.hidden && !r.classList.contains('group-head'))
const chip = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

test('Erledigt & Schäden: offene Schäden und Meldungen filtern, das Blatt nennt den Filter', async () => {
  const panel = await openTab('Erledigt & Schäden')
  const table = await panel.findByRole('table', { name: 'Erledigt & Schäden' })
  expect(shownRows(table)).toHaveLength(12)
  fireEvent.click(panel.getByRole('button', { name: /^Filter/ }))
  chip(/^Schaden/)
  chip(/^Meldung/)
  chip(/^offen/)
  await waitFor(() => expect(shownRows(table)).toHaveLength(5))
  fireEvent.click(panel.getByRole('button', { name: 'Liste drucken' }))
  const sheet = await waitFor(() => document.querySelector<HTMLElement>('.list-print') ?? expect.fail('Blatt fehlt'))
  expect(sheet.textContent).toContain('Filter: Schaden, Meldung, offen')
  expect(sheet.textContent).not.toContain('Einsatz')
})

test('Geräte: die Suche lässt nur Karten mit Treffern stehen, nach Art gruppiert steht alles in einer Liste mit „Wo“', async () => {
  const panel = await openTab('Geräte')
  await panel.findByRole('table', { name: /^Ausstattung: Wohnung 1/ })
  expect(panel.getByRole('heading', { name: /Ganzes Haus/ })).toBeTruthy()
  fireEvent.change(panel.getByRole('searchbox'), { target: { value: 'Therme 2' } })
  await waitFor(() => expect(panel.getAllByRole('table')).toHaveLength(1))
  expect(panel.queryByRole('heading', { name: /Ganzes Haus/ })).toBeNull()
  fireEvent.change(panel.getByRole('searchbox'), { target: { value: '' } })
  fireEvent.change(panel.getByLabelText('Gruppieren nach'), { target: { value: 'kind' } })
  const table = await panel.findByRole('table', { name: 'Ausstattung in Haus und Wohnungen' })
  expect([...table.querySelectorAll('.group-head')].map((r) => r.textContent)).toEqual(['Gastherme (5)', 'Rauchwarnmelder (6)'])
  expect(within(table).getAllByText(/^Wohnung 2/).length).toBe(2)
})

test('Prüfungen: ein Treffer unter „Später“ steht offen da, ohne Suche bleibt der Reiter gegliedert', async () => {
  const panel = await openTab('Anstehend')
  await panel.findByRole('table', { name: /^Prüfungen: Jetzt/ })
  expect(document.querySelector('[data-duty-fold="later"]')).toBeTruthy()
  fireEvent.change(panel.getByRole('searchbox', { name: /Suchen/ }), { target: { value: 'Pflicht 7' } })
  await waitFor(() => expect(document.querySelector('[data-duty-fold]')).toBeNull())
  expect(panel.getAllByRole('table').map((t) => t.getAttribute('aria-label'))).toEqual(['Offene Meldungen', 'Prüfungen: Später'])
  expect(shownRows(panel.getByRole('table', { name: 'Prüfungen: Später' }))).toHaveLength(1)
})
