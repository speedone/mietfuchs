// @vitest-environment jsdom
// W3, O3 (#1168): Aus „Wo“ in „Ausstattung & Wartung“ und aus „Weitere Objekte“ öffnet ein Klick die Akte des Orts
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { dutyGroups } from '../dutyView'
import WartungErledigt from '../pages/WartungErledigt'
import { DutyGroupCard } from '../pages/WartungPruefungen'
import { TenancyFileHost, type FileTarget } from '../tenancyFileContext'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import type { Damage, Property, WorkEntry } from '../../../shared/types.ts'
import OpenRequestsCard from './OpenRequestsCard'
import { OtherPropertiesView } from './OtherPropertiesCard'
import { UIProvider } from './feedback'

afterEach(cleanup)
const opened: (FileTarget | null)[] = []
const show = (children: ReactNode) => { opened.length = 0; render(<UIProvider><TenancyFileHost target={null} onTarget={(t) => opened.push(t)} onJump={() => {}}>{children}</TenancyFileHost></UIProvider>) }
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name: `${name}, Akte öffnen` }))
const none = () => {}
const units = [{ id: 'eg', name: 'EG' }]
const damage = (id: string, over: Partial<Damage>): Damage =>
  ({ id, propertyId: 'p', unitId: 'eg', tenancyId: null, equipmentId: null, kind: 'request', title: id, description: null, status: 'open', cause: 'unknown', reportedBy: null, noticedOn: '2026-06-01', doneOn: null, ...over } as unknown as Damage)

test('Offene Meldungen und „Erledigt & Schäden“: die Einheit, am Haus das Objekt', () => {
  show(<OpenRequestsCard damages={[damage('Fenster', {}), damage('Tür', { unitId: null })]} units={units} equipment={[]} tenancies={[]} onEdit={none} onAction={none} />)
  click('Wohnung EG'); click('Ganzes Haus')
  expect(opened).toEqual([{ unitId: 'eg', propertyId: 'p', name: 'Wohnung EG' }, { propertyId: 'p', name: 'Ganzes Haus' }])
  cleanup()
  const work = { id: 'w', propertyId: 'p', unitId: 'eg', equipmentId: null, damageId: null, dutyKey: null, dutyEquipmentIds: [], kind: 'repair', description: 'Hahn', contractor: null, note: null, doneOn: '2026-05-01', costItemIds: [], byCommunity: false } as unknown as WorkEntry
  show(<WartungErledigt works={[work]} damages={[damage('Dach', { unitId: null })]} units={units} equipment={[]} costItems={[]} onNewWork={none} onNewDamage={none} onEditWork={none} onWorkDocument={none} onEditDamage={none} onDamageWork={none} onDamageReminder={none} onDamageDone={none} onDamageDocument={none} />)
  click('Wohnung EG'); click('Ganzes Haus')
  expect(opened).toHaveLength(2)
})

test('Prüfungen: „Wo“ öffnet die Akte der Einheit', () => {
  const item = { id: 'd', dutyKey: 'smoke', title: 'Prüfung', equipmentId: 'g', equipmentLabel: 'Therme', kindLabel: 'Therme', unitId: 'eg', unitName: 'EG', meterId: null, norm: null, setting: null,
    rank: 'due', applies: 'yes', responsible: 'landlord', nextDue: '2026-10-01', latestDue: null, lastDoneOn: '2025-10-01', lastDoneMissing: false, intervalMonths: 12, calendarYears: false, note: null } as unknown as DutyListItem
  const [group] = dutyGroups([item], '2026-12-23')
  if (!group) throw new Error('keine Gruppe')
  show(<DutyGroupCard group={group} propertyId="p" onSet={none} />)
  click('Therme, EG')
  expect(opened).toEqual([{ unitId: 'eg', propertyId: 'p', name: 'Therme, EG' }])
})

test('„Weitere Objekte“: Der Name öffnet die Akte, ohne das Objekt zu wechseln', () => {
  const switched: string[] = []
  show(<OtherPropertiesView current="Birke" others={[{ id: 'p2', name: 'Eiche', address: '', kind: 'mfh' } as unknown as Property]} onCreate={none} onSwitch={(p) => switched.push(p.id)} />)
  click('Eiche')
  expect(opened).toEqual([{ propertyId: 'p2', name: 'Eiche' }])
  expect(switched).toEqual([])
})
