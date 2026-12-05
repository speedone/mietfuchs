// Formulare „Prüfung einstellen“ und „Eigener Termin“ (#801, PR 4): dieselben Grenzen wie der Server, Felder nur, wo
// die Pflicht sie kennt, und die Auswahlfelder enthalten den gespeicherten Wert.
import { expect, test } from 'vitest'
import {
  dutySettingsBody, dutySettingsFormOf, intervalHint, intervalRule, reminderBody, reminderFormOf, reminderPlaceOptions, repeatOptions,
} from './dutyForm'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder, Equipment, Unit } from '../../shared/types.ts'

const today = '2026-12-05'
const item = (over: Partial<DutyListItem> = {}): DutyListItem => ({
  id: 'e1:elevator.main', equipmentId: 'e1', dutyKey: 'elevator.main', title: 'Hauptprüfung des Aufzugs', rank: 'due', lawParam: 'x',
  applies: 'yes', intervalMonths: 24, calendarYears: false, lastDoneOn: null, nextDue: null, latestDue: null, responsible: 'landlord',
  costCategory: null, note: null, lastDoneMissing: false, equipmentLabel: 'Aufzug', kindLabel: 'Aufzug', unitId: null, unitName: null, meterId: null,
  norm: '§ 16 BetrSichV', setting: null, ...over,
})

test('eigener Abstand: frei bei einer Empfehlung, nur kürzer bei einer Frist, sonst kein Feld', () => {
  expect(intervalRule(item({ rank: 'recommended' }))).toBe('free')
  expect(intervalRule(item())).toBe('shorter')
  expect(intervalRule(item({ rank: 'info', intervalMonths: null }))).toBeNull()
})

// Durchsicht S2: Bei einer Pflicht ohne festen Abstand ist der Abstand eine Herstellerangabe; die Angabe am Gerät geht vor,
// wo sie kürzer ist (practice.heating-service-months). Der Server nimmt ihn frei an, das Fenster bietet das Feld an.
test('eigener Abstand: frei bei einer Pflicht ohne festen Abstand, mit Satz zur Angabe am Gerät', () => {
  const service = item({ dutyKey: 'heating.maintenance', rank: 'dutyNoInterval', intervalMonths: 12 })
  expect(intervalRule(service)).toBe('free')
  expect(intervalHint(service)).toBe('Leer lassen für den üblichen Abstand. Nennt der Hersteller für dieses Gerät einen kürzeren, tragen Sie ihn hier ein.')
  expect(intervalHint(item({ rank: 'recommended' }))).toBe('Leer lassen für den empfohlenen Abstand.')
})

test('Einstellung: die gespeicherte Zeile füllt das Formular, ganz geschickt, Fälligkeitsmonat nur beim Aufzug', () => {
  const stored = item({ setting: { equipmentId: 'e1', dutyKey: 'elevator.main', intervalMonths: 12, lastDoneOn: '2026-03-01', lastDueMonth: '2026-03' } })
  const form = dutySettingsFormOf(stored)
  expect(form).toEqual({ lastDoneOn: '2026-03-01', intervalMonths: '12', dueOverride: '', disabled: false, disabledReason: '', lastDueMonth: '2026-03', optimizationNeeded: '' })
  expect(dutySettingsBody(form, stored, today)).toEqual({ body: { lastDoneOn: '2026-03-01', intervalMonths: 12, dueOverride: null, disabledReason: null, lastDueMonth: '2026-03', optimizationNeeded: null } })
  const smoke = item({ dutyKey: 'smokeAlarm.inspection', rank: 'recommended' })
  expect(dutySettingsBody({ ...form, lastDueMonth: '2026-03' }, smoke, today)).toMatchObject({ body: { lastDueMonth: null } })
})

test('Einstellung: Fehler am Feld, alle auf einmal', () => {
  const result = dutySettingsBody({ lastDoneOn: '2027-01-01', intervalMonths: '0', dueOverride: '', disabled: true, disabledReason: ' ', lastDueMonth: '', optimizationNeeded: '' }, item(), today)
  expect('problems' in result && result.problems.map((p) => p.field)).toEqual(['lastDoneOn', 'intervalMonths', 'disabledReason'])
  const heating = item({ dutyKey: 'heating.check' })
  const noDay = dutySettingsBody({ ...dutySettingsFormOf(heating), optimizationNeeded: 'yes' }, heating, today)
  expect('problems' in noDay && noDay.problems[0]?.text).toMatch(/Optimierungsbedarf gehört zu einer Prüfung/)
  expect(dutySettingsBody({ ...dutySettingsFormOf(heating), lastDoneOn: '2026-10-01', optimizationNeeded: 'no' }, heating, today)).toMatchObject({ body: { optimizationNeeded: false } })
})

const units = [{ id: 'u1', name: 'EG' }, { id: 'u2', name: 'OG' }] as Unit[]
const equipment = [
  { id: 'e1', propertyId: 'p1', unitId: 'u1', kind: 'kitchen', label: 'Küche', quantity: 1 },
  { id: 'e2', propertyId: 'p1', unitId: null, kind: 'elevator', label: 'Aufzug', quantity: 1, removedOn: '2025-01-01' },
] as Equipment[]

test('Termin: Ort zur Wahl samt gespeichertem, Wiederholung samt gespeichertem Abstand', () => {
  expect(reminderPlaceOptions(units, equipment, '').map((o) => o.label)).toEqual(['Ganzes Objekt', 'Wohnung EG', 'Wohnung OG', 'Küche (EG)'])
  expect(reminderPlaceOptions(units, equipment, 'equipment:e2').map((o) => o.value)).toContain('equipment:e2')
  expect(reminderPlaceOptions(units, equipment, 'unit:gone').at(-1)).toEqual({ value: 'unit:gone', label: 'Nicht mehr vorhanden' })
  expect(repeatOptions('12').some((o) => o.value === '12')).toBe(true)
  expect(repeatOptions('18').at(-1)).toEqual({ value: '18', label: 'Alle 18 Monate' })
})

test('Termin: Rumpf mit Ort, für alle Objekte nur beim Anlegen und dann ohne Ort', () => {
  const form = { ...reminderFormOf(null), title: ' Dachrinne ', dueOn: '2027-03-31', repeatMonths: '12', place: 'equipment:e1' }
  expect(reminderBody(form, true)).toEqual({ body: { title: 'Dachrinne', dueOn: '2027-03-31', repeatMonths: 12, note: null, unitId: null, equipmentId: 'e1', allProperties: false } })
  expect(reminderBody({ ...form, allProperties: true }, true)).toMatchObject({ body: { equipmentId: null, unitId: null, allProperties: true } })
  const stored: CustomReminder = { id: 'r', propertyId: 'p1', unitId: 'u1', equipmentId: null, title: 'X', dueOn: '2027-01-01', anchorDay: 1, repeatMonths: null, note: 'n', doneOn: null }
  const edit = reminderBody(reminderFormOf(stored), false)
  expect(edit).toEqual({ body: { title: 'X', dueOn: '2027-01-01', repeatMonths: null, note: 'n', unitId: 'u1', equipmentId: null } })
  const bad = reminderBody({ ...reminderFormOf(null), repeatMonths: '200' }, true)
  expect('problems' in bad && bad.problems.map((p) => p.field)).toEqual(['title', 'dueOn', 'repeatMonths'])
})

// Durchsicht S3: Die Zwischenprüfung des Aufzugs liegt in der Mitte der Frist der Hauptprüfung; ein eigener Abstand dort
// wirkte nicht. Kein Feld; der eigene Abstand gehört zur Hauptprüfung.
test('eigener Abstand: kein Feld bei der Zwischenprüfung des Aufzugs', () => {
  expect(intervalRule(item({ id: 'e1:elevator.interim', dutyKey: 'elevator.interim', intervalMonths: 12 }))).toBeNull()
  expect(intervalHint(item({ id: 'e1:elevator.interim', dutyKey: 'elevator.interim', intervalMonths: 12 }))).toBeNull()
})

// Durchsicht K4: Den Termin des Kehrens legt der Feuerstättenbescheid fest (kuo.intervals, § 14a SchfHwG): kein Feld, der
// Server lehnt ab. Die Abgasmessung ist eine gesetzliche Frist in Kalenderjahren (§ 15 1. BImSchV): kürzer geht.
test('eigener Abstand: kein Feld beim Kehren, nur kürzer bei der Abgasmessung in Kalenderjahren', () => {
  const calendarYears = { rank: 'due' as const, intervalMonths: null, calendarYears: true }
  expect(intervalRule(item({ ...calendarYears, dutyKey: 'heating.chimney' }))).toBeNull()
  expect(intervalRule(item({ ...calendarYears, dutyKey: 'stove.chimney' }))).toBeNull()
  expect(intervalRule(item({ ...calendarYears, dutyKey: 'heating.measurement' }))).toBe('shorter')
})
