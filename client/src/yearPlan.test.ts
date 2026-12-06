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
  expect(smoke?.months).toEqual([{ month: 3, state: 'due', level: 'open', ref: { kind: 'duty', id: 'bundle:rm1:smokeAlarm.inspection' } }])
  const heating = plan.find((r) => r.label === 'Heizungswartung')
  // Die Reparatur ohne Pflicht zählt nicht; erledigt geht vor fällig im selben Monat.
  expect(heating?.months).toEqual([{ month: 9, state: 'done', level: 'neutral', ref: { kind: 'work', id: 'w1' } }])
  // Ausgeschaltetes steht nicht im Plan, das Datum der letzten Prüfung fehlt: Zeile ohne Monat, nie rot.
  expect(plan.some((r) => r.label === 'Ausgeschaltet')).toBe(false)
  const ext = plan.find((r) => r.label === 'Feuerlöscher')
  expect(ext?.months).toEqual([])
  expect(ext?.missing).toBe('Datum fehlt')
})

test('Jahr umschalten: überfällig im laufenden Jahr, ein Vorjahr zeigt die Arbeit, nach einem überfälligen Termin keine erfundenen Folgetermine', () => {
  const now = yearPlan(groups, works, 2026, TODAY)
  expect(now.find((r) => r.label === 'Abgasmessung')?.months).toEqual([{ month: 11, state: 'overdue', level: 'overdue', ref: { kind: 'duty', id: 'g:gas.flue' } }])
  expect(now.find((r) => r.label === 'Rauchwarnmelder prüfen')?.months).toEqual([{ month: 3, state: 'done', level: 'neutral', ref: { kind: 'work', id: 'w2' } }])
  const later = yearPlan(groups, works, 2028, TODAY)
  expect(later.find((r) => r.label === 'Rauchwarnmelder prüfen')?.months).toEqual([{ month: 3, state: 'due', level: 'neutral', ref: { kind: 'duty', id: 'bundle:rm1:smokeAlarm.inspection' } }])
  // Überfällig: Erst die Arbeit setzt den nächsten Termin, bis dahin rechnet der Plan nicht weiter.
  expect(later.find((r) => r.label === 'Abgasmessung')?.months).toEqual([])
  expect(yearPlan(groups, works, 2027, TODAY).find((r) => r.label === 'Abgasmessung')?.months).toEqual([])
})

// Durchsicht M2: fällig seit einem Vorjahr. Im laufenden Jahr steht die Marke im Monat von heute, mit „überfällig seit“.
test('überfällig seit einem Vorjahr: kein Folgetermin im März, die Marke im Monat von heute', () => {
  const g = dutyGroups([duty({ id: 'a:x', nextDue: '2025-03-01' })], '2026-01-10')
  const row = yearPlan(g, [], 2026, '2026-01-10')[0]
  expect(row?.months).toEqual([{ month: 1, state: 'overdue', level: 'overdue', ref: { kind: 'duty', id: 'a:x' } }])
  expect(row?.overdueSince).toBe('03/2025')
  expect(yearPlan(g, [], 2025, '2026-01-10')[0]?.months).toEqual([{ month: 3, state: 'overdue', level: 'overdue', ref: { kind: 'duty', id: 'a:x' } }])
  expect(yearPlan(g, [], 2024, '2026-01-10')[0]?.months).toEqual([])
})

// Durchsicht M1: dieselbe Farbregel wie die Liste (`dutyLevelAt`); rot nur eine gesetzliche Frist.
test('Farbe wie die Liste: Empfehlung, Empfehlung mit spätestem Tag, Pflicht ohne Abstand und Sache der Mieter nie überfällig', () => {
  const today = '2026-12-05'
  const g = dutyGroups([
    duty({ id: 'r1:x', rank: 'recommended', nextDue: '2026-06-01', latestDue: null, title: 'Empfehlung' }),
    duty({ id: 'r2:x', rank: 'recommended', nextDue: '2026-06-01', latestDue: '2026-09-01', title: 'Empfehlung spätestens' }),
    duty({ id: 'n:x', rank: 'dutyNoInterval', nextDue: '2026-05-01', intervalMonths: null, title: 'Ohne Abstand' }),
    duty({ id: 't:x', responsible: 'tenant', nextDue: '2026-04-01', title: 'Beim Mieter' }),
  ], today)
  const plan = yearPlan(g, [], 2026, today)
  const cells = plan.flatMap((r) => r.months)
  expect(cells.some((c) => c.state === 'overdue')).toBe(false)
  expect(plan.find((r) => r.label === 'Empfehlung spätestens')?.months[0]?.level).toBe('open')
  expect(plan.find((r) => r.label === 'Empfehlung')?.months[0]?.level).toBe('info')
  // Sache der Mieter: ohne Punkt, mit der Zuständigkeit als Grund
  const tenant = plan.find((r) => r.label === 'Beim Mieter')
  expect(tenant?.months).toEqual([])
  expect(tenant?.missing).toBe('Durch den Mieter')
})

test('gemerkte Ansicht: Voreinstellung Liste, ein unbekannter Wert ebenso', () => {
  expect(readYearPlanView({ getItem: () => null })).toBe('list')
  expect(readYearPlanView({ getItem: (k) => (k === YEAR_PLAN_VIEW_KEY ? 'plan' : null) })).toBe('plan')
  expect(readYearPlanView({ getItem: () => 'quatsch' })).toBe('list')
})
