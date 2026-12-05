// Steckbrief je Wohnung im Reiter „Geräte“ (#801, Entwurf 2026-12-05 9.4): Ausstattung, als Nächstes, zuletzt, Unterlagen.
import { expect, test } from 'vitest'
import { unitProfile } from './unitProfile'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CostItem, Damage, Equipment, Property, Unit, WorkEntry } from '../../shared/types.ts'

const property: Property = { id: 'p1', name: 'Lindenweg 12', kind: 'mfh', address: 'Lindenweg 12', landlordName: null, iban: null, paymentDeadlineDays: null }
const unit = (id: string, name: string): Unit => ({ id, propertyId: 'p1', name, areaM2: 60, participates: true })
const units = [unit('u1', 'EG'), unit('u2', 'OG')]
const equipment = (patch: Partial<Equipment> & Pick<Equipment, 'id'>): Equipment => ({
  propertyId: 'p1', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 1, ...patch,
})
const duty = (patch: Partial<DutyListItem> & Pick<DutyListItem, 'id'>): DutyListItem => ({
  equipmentId: 'rm1', dutyKey: 'smokeAlarm.inspection', title: 'Rauchwarnmelder prüfen', rank: 'due', lawParam: 'x', applies: 'yes',
  intervalMonths: 12, calendarYears: false, lastDoneOn: '2026-03-01', nextDue: '2027-03-01', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Rauchwarnmelder', kindLabel: 'Rauchwarnmelder', unitId: 'u1',
  unitName: 'EG', meterId: null, norm: 'BauO', setting: null, ...patch,
})
const work = (patch: Partial<WorkEntry> & Pick<WorkEntry, 'id' | 'doneOn'>): WorkEntry => ({
  propertyId: 'p1', unitId: 'u1', equipmentId: null, dutyKey: null, kind: 'repair', contractor: null, byCommunity: false,
  description: null, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...patch,
})
const damage: Damage = {
  id: 'd1', propertyId: 'p1', unitId: 'u1', equipmentId: null, tenancyId: null, noticedOn: '2026-10-02', reportedBy: null,
  title: 'Wasserfleck an der Decke', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null,
}
const cost = (id: string, amountCents: number): Pick<CostItem, 'id' | 'amountCents'> => ({ id, amountCents })

test('Steckbrief: drei Rauchwarnmelder, Eichfrist des Wasserzählers, Reparatur und Schaden; Sprung in den Ordner der Wohnung', () => {
  const profile = unitProfile('u1', {
    property, units,
    equipment: [
      equipment({ id: 'rm1' }), equipment({ id: 'rm2', quantity: 2 }),
      equipment({ id: 'old', label: 'Gastherme', kind: 'gasHeater', removedOn: '2025-01-01' }),
      equipment({ id: 'og', unitId: 'u2' }),
    ],
    duties: [
      duty({ id: 'rm1:smokeAlarm.inspection' }),
      duty({ id: 'm1:calibration', equipmentId: null, meterId: 'm1', dutyKey: 'meter.calibration', title: 'Eichfrist', equipmentLabel: 'Wasserzähler Bad', kindLabel: 'Wasserzähler', nextDue: '2026-12-31' }),
      duty({ id: 'x:off', applies: 'no', nextDue: '2026-12-10', title: 'Ausgeschaltet' }),
      duty({ id: 'og:smokeAlarm.inspection', unitId: 'u2', unitName: 'OG', nextDue: '2026-12-08' }),
      duty({ id: 'f:missing', lastDoneMissing: true, nextDue: '2018-01-01', title: 'Ohne Datum' }),
    ],
    works: [
      work({ id: 'w1', doneOn: '2026-09-14', description: 'Silikonfuge erneuert', costItemIds: ['c1', 'c2'] }),
      work({ id: 'w2', doneOn: '2026-10-05', damageId: 'd1', costItemIds: [] }),
      work({ id: 'w3', doneOn: '2026-11-01', unitId: 'u2' }),
    ],
    damages: [damage],
    costItems: [cost('c1', 18000), cost('c2', 4000)],
    today: '2026-12-05',
  })
  expect(profile.equipment).toEqual(['Rauchwarnmelder (3)'])
  expect(profile.next).toEqual([
    { label: 'Eichfrist: Wasserzähler Bad', due: '2026-12-31' },
    { label: 'Rauchwarnmelder prüfen: Rauchwarnmelder', due: '2027-03-01' },
  ])
  expect(profile.recent).toEqual([
    { label: 'Reparatur', date: '2026-10-05', cents: null },
    { label: 'Schaden: Wasserfleck an der Decke', date: '2026-10-02', cents: null },
    { label: 'Reparatur: Silikonfuge erneuert', date: '2026-09-14', cents: 22000 },
  ])
  expect(profile.documentsNodeId).toBe('unit:u1')
})

test('vermietete Eigentumswohnung: der Ordner der Wohnung ist der des Objekts', () => {
  const profile = unitProfile('u1', {
    property: { ...property, kind: 'etw' }, units: [unit('u1', 'Wohnung')], equipment: [], duties: [], works: [], damages: [], costItems: [], today: '2026-12-05',
  })
  expect(profile).toEqual({ equipment: [], next: [], recent: [], documentsNodeId: 'property:p1' })
})
