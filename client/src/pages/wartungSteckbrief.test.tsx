// @vitest-environment jsdom
// Steckbrief je Wohnung im Reiter „Geräte“ (#801, Entwurf 2026-12-05 9.4): aufgeklappt in der Karte der Wohnung,
// Ausstattung, als Nächstes, zuletzt mit Kosten, und „Zum Ordner der Wohnung“ springt in die Unterlagen auf ihren Ordner.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { UIProvider } from '../components/feedback'
import { PropertyProvider } from '../property'
import { readUnterlagenState } from '../unterlagenView'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { CostItem, Damage, Equipment, Property, WorkEntry } from '../../../shared/types.ts'
import type { Unit } from '../types'
import Wartung from './Wartung'
import UnitProfile from '../components/UnitProfile'

const property: Property = { id: 'p1', name: 'Lindenweg 12', kind: 'mfh', address: 'Lindenweg 12', landlordName: null, iban: null, paymentDeadlineDays: null }
const units: Unit[] = [{ id: 'u1', propertyId: 'p1', name: 'EG', areaM2: 60, participates: true }]
const equipment: Equipment[] = [{ id: 'rm1', propertyId: 'p1', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3 }]
const items: DutyListItem[] = [{
  id: 'm1:calibration', equipmentId: null, meterId: 'm1', dutyKey: 'smokeAlarm.inspection', title: 'Eichfrist', rank: 'due', lawParam: 'x', applies: 'yes',
  intervalMonths: 72, calendarYears: true, lastDoneOn: null, nextDue: '2026-12-31', latestDue: null, responsible: 'landlord', costCategory: null,
  note: null, lastDoneMissing: false, equipmentLabel: 'Wasserzähler Bad', kindLabel: 'Wasserzähler', unitId: 'u1', unitName: 'EG', norm: 'MessEG', setting: null,
}]
const works: WorkEntry[] = [{
  id: 'w1', propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', contractor: null, byCommunity: false,
  description: 'Silikonfuge erneuert', note: null, damageId: null, costItemIds: ['c1'], dutyEquipmentIds: [], doneOn: '2026-09-14',
}]
const damages: Damage[] = [{
  id: 'd1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-10-02', reportedBy: null,
  title: 'Wasserfleck an der Decke', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: null, contractor: null,
}]
const costItems: Pick<CostItem, 'id' | 'propertyId' | 'amountCents' | 'vendor'>[] = [{ id: 'c1', propertyId: 'p1', amountCents: 18000, vendor: 'Fliesen Ost' }]

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('/api/properties')) return json([property])
    if (url.startsWith('/api/duties')) return json({ today: '2026-12-05', items })
    if (url.startsWith('/api/custom-reminders') || url.startsWith('/api/meters')) return json([])
    if (url.startsWith('/api/works')) return json(works)
    if (url.startsWith('/api/costItems')) return json(costItems)
    if (url.startsWith('/api/damages')) return json(damages)
    return json(equipment)
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('Steckbrief der Wohnung: Ausstattung, Eichfrist, Arbeit mit Kosten und Schaden; Sprung in ihren Ordner', async () => {
  const navigate = vi.fn()
  render(<UIProvider><PropertyProvider><Wartung units={units} tenancies={[]} onNavigate={navigate} /></PropertyProvider></UIProvider>)
  fireEvent.click(await screen.findByRole('tab', { name: 'Geräte' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Steckbrief: EG' }))
  const profile = await screen.findByText('Ausstattung', { selector: 'h3' })
  const box = profile.closest('[data-unit-profile]') as HTMLElement
  expect(within(box).getByText('Rauchwarnmelder (3)')).toBeTruthy()
  expect(await within(box).findByText('31.12.2026 Eichfrist: Wasserzähler Bad')).toBeTruthy()
  expect(within(box).getByText('14.09.2026 Reparatur: Silikonfuge erneuert, 180,00 €')).toBeTruthy()
  expect(within(box).getByText('02.10.2026 Schaden: Wasserfleck an der Decke')).toBeTruthy()
  fireEvent.click(within(box).getByRole('button', { name: 'Zum Ordner der Wohnung: EG' }))
  expect(navigate).toHaveBeenCalledWith('unterlagen')
  const state = readUnterlagenState()
  expect(state.selected).toBe('unit:u1')
  expect(state.expanded).toContain('property:p1')
  expect(state.view).toBe('tree')
  fireEvent.click(screen.getByRole('button', { name: 'Steckbrief schließen' }))
  expect(screen.queryByText('Rauchwarnmelder (3)')).toBeNull()
})

// Durchsicht S7: Der Steckbrief lädt die Pflichten neu, wenn sich die Ausstattung geändert hat (`stamp`).
test('Steckbrief lädt nach einer Änderung der Ausstattung neu', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify({ today: '2026-12-05', items }), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  const input = { property, units, equipment, works: [], damages: [], costItems: [], today: '2026-12-05' }
  const view = render(<UnitProfile unitId="u1" unitName="EG" input={input} stamp={0} />)
  await screen.findByText('31.12.2026 Eichfrist: Wasserzähler Bad')
  expect(calls.filter((u) => u.startsWith('/api/duties'))).toHaveLength(1)
  view.rerender(<UnitProfile unitId="u1" unitName="EG" input={input} stamp={1} />)
  await waitFor(() => expect(calls.filter((u) => u.startsWith('/api/duties'))).toHaveLength(2))
})
