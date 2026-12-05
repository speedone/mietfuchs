// Jahresplan im Reiter „Anstehend“ (#801, Entwurf 2026-12-05 9.3): dieselben Zeilen wie die Liste, Monate als Spalten.
import { expect, test } from 'vitest'
import { dutyGroups } from './dutyView'
import { YEAR_PLAN_VIEW_KEY, readYearPlanView, yearPlan } from './yearPlan'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { WorkEntry } from '../../shared/types.ts'

const TODAY = '2026-12-05'
const duty = (patch: Partial<DutyListItem> & Pick<DutyListItem, 'id'>): DutyListItem => ({
  equipmentId: 'rm1', dutyKey: 'smokeAlarm.inspection', title: 'Rauchwarnmelder prüfen', rank: 'due', lawParam: 'x', applies: 'yes',
  intervalMonths: 12, calendarYears: false, lastDoneOn: '2026-03-01', nextDue: '2027-03-01', latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Rauchwarnmelder', kindLabel: 'Rauchwarnmelder', unitId: 'u1',
  unitName: 'EG', meterId: null, norm: 'BauO', setting: null, ...patch,
})
const work = (patch: Partial<WorkEntry> & Pick<WorkEntry, 'id' | 'doneOn'>): WorkEntry => ({
  propertyId: 'p1', unitId: null, equipmentId: null, dutyKey: null, kind: 'maintenance', contractor: null, byCommunity: false,
  description: null, note: null, damageId: null, costItemIds: [], dutyEquipmentIds: [], ...patch,
})

const groups = dutyGroups([
  duty({ id: 'rm1:smokeAlarm.inspection' }),
  duty({ id: 'rm2:smokeAlarm.inspection', equipmentId: 'rm2', unitId: 'u2', unitName: 'OG' }),
  duty({ id: 'h:heating.maintenance', equipmentId: 'h', dutyKey: 'heating.maintenance', title: 'Heizungswartung', rank: 'recommended', nextDue: '2027-09-15', kindLabel: 'Heizung', equipmentLabel: 'Gastherme' }),
  duty({ id: 'g:gas.flue', equipmentId: 'g', dutyKey: 'gas.flue', title: 'Abgasmessung', nextDue: '2026-11-12', intervalMonths: 24, kindLabel: 'Gastherme', equipmentLabel: 'Gastherme' }),
  duty({ id: 'f:extinguisher', equipmentId: 'f', dutyKey: 'extinguisher', title: 'Feuerlöscher', lastDoneOn: null, lastDoneMissing: true, nextDue: '2018-01-01', kindLabel: 'Feuerlöscher', equipmentLabel: 'Feuerlöscher' }),
  duty({ id: 'x:off', equipmentId: 'x', dutyKey: 'x.off', title: 'Ausgeschaltet', applies: 'no' }),
], TODAY)
const works = [
  work({ id: 'w1', doneOn: '2027-09-12', equipmentId: 'h', dutyKey: 'heating.maintenance' }),
  work({ id: 'w2', doneOn: '2026-03-01', dutyKey: 'smokeAlarm.inspection', dutyEquipmentIds: ['rm1', 'rm2'] }),
  work({ id: 'w3', doneOn: '2027-05-01', kind: 'repair', equipmentId: 'h' }),
]

test('fällig am 01.03.2027 steht im März, eine erledigte Arbeit im September mit Verweis auf die Arbeit', () => {
  const plan = yearPlan(groups, works, 2027, TODAY)
  const smoke = plan.find((r) => r.label === 'Rauchwarnmelder prüfen')
  expect(smoke?.where).toBe('Rauchwarnmelder: 2 Wohnungen')
  expect(smoke?.months).toEqual([{ month: 3, state: 'due', ref: { kind: 'duty', id: 'bundle:rm1:smokeAlarm.inspection' } }])
  const heating = plan.find((r) => r.label === 'Heizungswartung')
  // Die Reparatur ohne Pflicht zählt nicht; erledigt geht vor fällig im selben Monat.
  expect(heating?.months).toEqual([{ month: 9, state: 'done', ref: { kind: 'work', id: 'w1' } }])
  // Ausgeschaltetes steht nicht im Plan, das Datum der letzten Prüfung fehlt: Zeile ohne Monat, nie rot.
  expect(plan.some((r) => r.label === 'Ausgeschaltet')).toBe(false)
  const ext = plan.find((r) => r.label === 'Feuerlöscher')
  expect(ext?.months).toEqual([])
  expect(ext?.missing).toBe('Datum fehlt')
})

test('Jahr umschalten: überfällig im laufenden Jahr, der Abstand rechnet weiter, ein Vorjahr zeigt die Arbeit', () => {
  const now = yearPlan(groups, works, 2026, TODAY)
  expect(now.find((r) => r.label === 'Abgasmessung')?.months).toEqual([{ month: 11, state: 'overdue', ref: { kind: 'duty', id: 'g:gas.flue' } }])
  expect(now.find((r) => r.label === 'Rauchwarnmelder prüfen')?.months).toEqual([{ month: 3, state: 'done', ref: { kind: 'work', id: 'w2' } }])
  const later = yearPlan(groups, works, 2028, TODAY)
  expect(later.find((r) => r.label === 'Rauchwarnmelder prüfen')?.months).toEqual([{ month: 3, state: 'due', ref: { kind: 'duty', id: 'bundle:rm1:smokeAlarm.inspection' } }])
  expect(later.find((r) => r.label === 'Abgasmessung')?.months).toEqual([{ month: 11, state: 'due', ref: { kind: 'duty', id: 'g:gas.flue' } }])
  expect(yearPlan(groups, works, 2027, TODAY).find((r) => r.label === 'Abgasmessung')?.months).toEqual([])
})

test('gemerkte Ansicht: Voreinstellung Liste, ein unbekannter Wert ebenso', () => {
  expect(readYearPlanView({ getItem: () => null })).toBe('list')
  expect(readYearPlanView({ getItem: (k) => (k === YEAR_PLAN_VIEW_KEY ? 'plan' : null) })).toBe('plan')
  expect(readYearPlanView({ getItem: () => 'quatsch' })).toBe('list')
})
