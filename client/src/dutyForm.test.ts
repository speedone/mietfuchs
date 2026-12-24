// Formulare „Prüfung einstellen“ und „Eigener Termin“ (#801, PR 4): dieselben Grenzen wie der Server, Felder nur, wo
// die Pflicht sie kennt, und die Auswahlfelder enthalten den gespeicherten Wert.
import { describe, expect, test } from 'vitest'
import {
  dutySettingsBody, dutySettingsFormOf, intervalHint, intervalRule, reminderBody, reminderFormOf, reminderPresetOf, repeatOptions,
} from './dutyForm'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder } from '../../shared/types.ts'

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

test('Termin: Wiederholung samt gespeichertem Abstand', () => {
  expect(repeatOptions('12').some((o) => o.value === '12')).toBe(true)
  expect(repeatOptions('18').at(-1)).toEqual({ value: '18', label: 'Alle 18 Monate' })
})

test('Termin: Rumpf mit Ort, für alle Objekte nur beim Anlegen und dann ohne Ort', () => {
  const form = { ...reminderFormOf(null), title: ' Dachrinne ', dueOn: '2027-03-31', repeatMonths: '12', place: 'equipment:e1' }
  expect(reminderBody(form, true)).toEqual({ body: { title: 'Dachrinne', dueOn: '2027-03-31', repeatMonths: 12, note: null, unitId: null, equipmentId: 'e1', damageId: null, allProperties: false } })
  expect(reminderBody({ ...form, allProperties: true }, true)).toMatchObject({ body: { equipmentId: null, unitId: null, allProperties: true } })
  const stored: CustomReminder = { id: 'r', propertyId: 'p1', unitId: 'u1', equipmentId: null, title: 'X', dueOn: '2027-01-01', anchorDay: 1, repeatMonths: null, note: 'n', doneOn: null, damageId: null }
  const edit = reminderBody(reminderFormOf(stored), false)
  expect(edit).toEqual({ body: { title: 'X', dueOn: '2027-01-01', repeatMonths: null, note: 'n', unitId: 'u1', equipmentId: null, damageId: null } })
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

test('Termin zur Meldung (#1224): Titel und Ort vorbelegt, ein Name des Mieters kommt nie in den Titel', () => {
  const d = { id: 'm1', title: 'Abfluss im Bad verstopft', kind: 'request' as const, noticedOn: '2026-11-02', reportedBy: 'Frau Kaya', unitId: 'u1', equipmentId: 'e1' }
  const tenants = [{ tenantName: 'Erika Müller und Jörg Öztürk' }]
  const preset = reminderPresetOf(d, tenants)
  expect(preset).toEqual({ title: 'Abfluss im Bad verstopft', place: 'equipment:e1', damageId: 'm1', nameHidden: false })
  const form = { ...reminderFormOf(null, preset), dueOn: '2026-11-05' }
  expect(reminderBody(form, true)).toMatchObject({ body: { title: 'Abfluss im Bad verstopft', equipmentId: 'e1', damageId: 'm1' } })
  expect(reminderBody({ ...form, allProperties: true }, true)).toMatchObject({ body: { damageId: null } })
  for (const title of ['Müller: Heizung kalt', 'Müllers Dusche tropft', 'Schlüssel für Öztürk', 'Kaya, Fenster klemmt']) {
    expect(reminderPresetOf({ ...d, title }, tenants).title).toBe('Meldung vom 02.11.2026')
  }
  expect(reminderPresetOf({ ...d, kind: null, title: 'Tür bei Müller', equipmentId: null }, tenants)).toMatchObject({ title: 'Schaden vom 02.11.2026', place: 'unit:u1' })
})

describe('Name im Titel der Meldung (#1224)', () => {
  const preset = (title: string, tenant: string, reportedBy: string | null = null, units: { name: string }[] = []) =>
    reminderPresetOf({ id: 'm', title, kind: 'request', noticedOn: '2026-12-01', reportedBy, unitId: null, equipmentId: null }, [{ tenantName: tenant }], units)
  test.each([
    ['Bei Mueller tropft es', 'Erika Müller'], ['Bei Müller tropft es', 'Erika Mueller'], ['Bei Mu\u0308ller tropft es', 'Erika Müller'],
    ['Bei Muller tropft es', 'Erika Müller'], ['Strauss: Fenster', 'Jens Strauß'], ['Jose: Licht', 'José Kahn'], ['Heizung bei Vu kalt', 'Van Vu'],
    // Trennzeichen, auch das weiche, trennen einen Namen nicht
    ['OBrien: Licht', "Pat O'Brien"], ['Licht bei O’Brien', 'Pat OBrien'], ['Dangelo: Tür', "Rosa D'Angelo"], ["D'Angelo: Tür", 'Rosa Dangelo'],
    ['McDonald: Bad', 'Ann Mc Donald'], ['Mc Donald: Bad', 'Ann McDonald'], ['Kleinschmidt: Bad', 'Eva Klein-Schmidt'], ['Klein-Schmidt: Bad', 'Eva Kleinschmidt'],
    ['Bei Mül\u00adler tropft es', 'Erika Müller'],
    ['Joergensen: Tür', 'Bo Jørgensen'], ['Jorgensen: Tür', 'Bo Jørgensen'], ['Aagaard: Tür', 'Bo Ågaard'],
    // Kurze Namen
    ['Vus Heizung', 'Van Vu'], ['Lis Balkontür', 'Min Li'], ['Ottwohnung: Licht', 'Karl Ott'], ['Vuwohnung: Licht', 'Van Vu'],
    // Allgemeinwörter und Titel, die der Nachname sind
    ['Ing: Tür', 'Thi Ing'], ['Keller: Tür', 'Eva Keller'], ['Herr: Tür', 'Peter Herr'],
    ['Müllersche Wohnung', 'Erika Müller'], ['Müllerwohnung: Licht', 'Erika Müller'], ['Fenster klemmt', 'Paul Fenster'], ['Lukasz ruft an', 'Łukasz Nowak'],
  ])('%s (Mieter %s): ersetzt', (title, tenant) => {
    expect(preset(title, tenant)).toMatchObject({ title: 'Meldung vom 01.12.2026', nameHidden: true })
  })
  test.each([
    ['Wasser läuft aus', 'Mieter aus dem EG'], ['Wohnung 3: Heizung kalt', 'Mieterin Wohnung 3'], ['Licht im Treppenhaus defekt', 'Nachbarin im Treppenhaus'],
    ['Wasser im Keller', 'Hausmeister, Keller'], ['Wasser läuft aus', 'Frau aus dem Keller'], ['Hinterhaus: Klingel defekt', 'Bewohner Hinterhaus'],
  ])('%s (gemeldet von %s): bleibt', (title, by) => {
    expect(preset(title, 'Kaya', by, [{ name: 'Hinterhaus links' }])).toMatchObject({ title, nameHidden: false })
  })
  test.each(['Herr Keller', 'Frau von Keller', 'Herr Dr. Keller', 'Dr. Keller', 'Herr Peter Keller', 'Peter Keller', 'Herr Keller, Nachbar'])('gemeldet von „%s“: „Keller“ ist ein Name', (by) => {
    expect(preset('Keller: Schlüssel fehlt', 'Kaya', by).nameHidden).toBe(true)
  })
  test.each(['Hausmeister Keller', 'Frau aus dem Keller', 'Mieter im Keller', 'Herr Roth, Keller'])('gemeldet von „%s“: „Keller“ ist der Ort', (by) => {
    expect(preset('Keller: Schlüssel fehlt', 'Kaya', by).nameHidden).toBe(false)
  })
  test('Zwei Buchstaben treffen nicht jeden Wortanfang, Anrede und Titel nie', () => {
    expect(preset('Vulkanofen raucht', 'Van Vu').nameHidden).toBe(false)
    expect(preset('Herr der Lage: Tür', 'Herr Dr.-Ing. Kaya und Frau Roth').nameHidden).toBe(false)
  })
})
