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
  title: 'Wasserfleck an der Decke', description: null, cause: 'unknown', insurance: null, status: 'open', doneOn: null, kind: null, contractor: null,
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
    { label: 'Eichfrist: Wasserzähler Bad', due: '2026-12-31', note: null },
    { label: 'Rauchwarnmelder prüfen: Rauchwarnmelder', due: '2027-03-01', note: null },
    { label: 'Ohne Datum: Rauchwarnmelder', due: null, note: 'Datum fehlt' },
  ])
  expect(profile.recent).toEqual([
    { label: 'Reparatur (im Schaden enthalten)', date: '2026-10-05', cents: null },
    { label: 'Schaden: Wasserfleck an der Decke', date: '2026-10-02', cents: null },
    { label: 'Reparatur: Silikonfuge erneuert', date: '2026-09-14', cents: 22000 },
  ])
  expect(profile.documentsNodeId).toBe('unit:u1')
  expect(profile.documentsPath).toEqual(['property:p1', 'unit:u1'])
})

// #893 (E8): eine Meldung heißt im Steckbrief „Meldung: …“, die Arbeit dazu „(in der Meldung enthalten)“.
test('Steckbrief: Meldung mit eigenem Wort, die Arbeit dazu in der Meldung enthalten', () => {
  const profile = unitProfile('u1', {
    property, units, equipment: [], duties: [],
    works: [work({ id: 'w2', doneOn: '2026-10-05', damageId: 'd1', costItemIds: [] })],
    damages: [{ ...damage, kind: 'request', title: 'Abfluss verstopft' }],
    costItems: [], today: '2026-12-05',
  })
  expect(profile.recent.map((r) => r.label)).toEqual(['Reparatur (in der Meldung enthalten)', 'Meldung: Abfluss verstopft'])
})

// Durchsicht S6, S8, K12: Sammelarbeit über `dutyEquipmentIds`, offene Fragen und Zuständigkeit wie im Plan.
test('Sammelarbeit an den Rauchwarnmeldern zählt bei der Wohnung, ihr Betrag nur mit Zahl der Geräte; offene Frage und Mieter ohne Datum', () => {
  const profile = unitProfile('u1', {
    property, units,
    equipment: [equipment({ id: 'rm1' }), equipment({ id: 'rm2', unitId: 'u2' })],
    duties: [
      duty({ id: 'q:x', applies: 'unknown', title: 'Offene Frage', nextDue: '2026-12-20' }),
      duty({ id: 't:x', responsible: 'tenant', title: 'Gastherme warten', equipmentLabel: 'Gastherme', nextDue: '2026-12-15' }),
      duty({ id: 'c:x', responsible: 'community', title: 'Gemeinschaft', nextDue: '2026-12-16' }),
      duty({ id: 'i:x', rank: 'info', title: 'Hinweis', nextDue: '2026-12-17' }),
    ],
    works: [work({ id: 'w9', unitId: null, kind: 'maintenance', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['rm1', 'rm2'], doneOn: '2026-11-03', costItemIds: ['c9'] })],
    damages: [], costItems: [cost('c9', 9000)], today: '2026-12-05',
  })
  expect(profile.recent).toEqual([{ label: 'Wartung (für 2 Geräte)', date: '2026-11-03', cents: null }])
  expect(profile.next).toEqual([
    { label: 'Gastherme warten: Gastherme', due: '2026-12-15', note: 'Durch den Mieter' },
    { label: 'Gemeinschaft: Rauchwarnmelder', due: '2026-12-16', note: 'Durch die Gemeinschaft' },
    { label: 'Offene Frage: Rauchwarnmelder', due: null, note: 'Angabe fehlt' },
  ])
})

// Durchsicht S9: Der Pfad kommt aus dem Baum, bei einem archivierten Objekt unter „Archivierte Objekte“.
test('archiviertes Objekt: Pfad zum Ordner der Wohnung über „Archivierte Objekte“', () => {
  const profile = unitProfile('u1', {
    property: { ...property, archivedOn: '2026-06-30' }, units, equipment: [], duties: [], works: [], damages: [], costItems: [], today: '2026-12-05',
  })
  expect(profile.documentsPath).toEqual(['archived', 'property:p1', 'unit:u1'])
})

test('vermietete Eigentumswohnung: der Ordner der Wohnung ist der des Objekts', () => {
  const profile = unitProfile('u1', {
    property: { ...property, kind: 'etw' }, units: [unit('u1', 'Wohnung')], equipment: [], duties: [], works: [], damages: [], costItems: [], today: '2026-12-05',
  })
  expect(profile).toEqual({ equipment: [], next: [], recent: [], documentsNodeId: 'property:p1', documentsPath: ['property:p1'] })
})
