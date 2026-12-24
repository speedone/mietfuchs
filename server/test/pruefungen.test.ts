// Prüfungen und Termine (#801, PR 4, Entwurf 2026-12-04-wartung-design.md, 5, 9.1, 9.2): die Liste der Pflichten eines
// Objekts (`propertyDuties`), „Demnächst fällig“ mit Prüfungen und eigenen Terminen, und das Weiterrücken eines
// wiederkehrenden Termins. Jedes „heute“ ist hineingereicht.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq as sqlEq } from 'drizzle-orm'
import { insertReminder, reminderViolations } from '../src/db/customReminders.ts'
import { insertDamage } from '../src/db/damages.ts'
import { createEntity, createProperty, crossPropertyViolations } from '../src/db/repository.ts'
import { customReminders, units } from '../src/db/schema.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { propertyDuties, type DutyListInput } from '../src/duties.ts'
import { calendarUid, upcomingDeadlines, type UpcomingInput } from '../src/upcomingDeadlines.ts'
import { nextReminderDue } from '../../shared/reminders.ts'
import { CALENDAR_RULES } from '../../shared/period.ts'
import type { DutyListItem } from '../../shared/maintenance/duties.ts'
import type { CustomReminder, Equipment, EquipmentDutySetting, UpcomingDeadline } from '../../shared/types.ts'

const eq = (over: Partial<Equipment> = {}): Equipment => ({ id: 'e1', propertyId: 'p1', unitId: 'u1', kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 3, installedOn: '2020-03-01', ...over })
const listInput = (over: Partial<DutyListInput> = {}): DutyListInput => ({
  property: { kind: 'mfh', state: null },
  units: [{ id: 'u1', name: 'EG links', parentUnitId: null }, { id: 'u2', name: 'OG', parentUnitId: null }],
  equipment: [], settings: [], meters: [], ...over,
})
const find = (list: readonly DutyListItem[], id: string): DutyListItem => list.find((d) => d.id === id) ?? assert.fail(`${id} fehlt: ${list.map((d) => d.id).join(', ')}`)
const reminder = (over: Partial<CustomReminder> = {}): CustomReminder => ({
  id: 'r1', propertyId: 'p1', unitId: null, equipmentId: null, title: 'Dachrinne reinigen', dueOn: '2026-12-20', anchorDay: 20, repeatMonths: null, note: null, doneOn: null, damageId: null, ...over,
})
const upcoming = (over: Partial<UpcomingInput> = {}): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [], costPeriods: new Set(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [], state: null, rentIncreases: [], ...over,
})
const only = (items: readonly UpcomingDeadline[], kind: UpcomingDeadline['kind']) => items.filter((i) => i.kind === kind)

// ---------- Liste der Pflichten ----------

test('Liste: je Gerät seine Pflichten mit Wohnung, Bezeichnung und Fundstelle; Zähler mit Eichjahr als Eichfrist', () => {
  const list = propertyDuties(listInput({
    equipment: [eq()],
    meters: [{ id: 'm1', name: 'Kaltwasser EG', type: 'kaltwasser', unitId: 'u1', calibratedUntil: 2027 }, { id: 'm2', name: 'Strom', type: 'strom', unitId: null, calibratedUntil: null }],
  }))
  const inspection = find(list, 'e1:smokeAlarm.inspection')
  assert.equal(inspection.unitName, 'EG links')
  assert.equal(inspection.equipmentLabel, 'Rauchwarnmelder')
  assert.equal(inspection.rank, 'recommended')
  assert.match(inspection.norm ?? '', /DIN 14676-1/)
  assert.equal(inspection.nextDue, '2021-03-01')
  const meter = find(list, 'meter:m1:calibration')
  assert.equal(meter.rank, 'due')
  assert.equal(meter.nextDue, '2027-12-31')
  assert.equal(meter.meterId, 'm1')
  assert.equal(meter.equipmentId, null)
  assert.match(meter.norm ?? '', /MessEV/)
  // Ein Zähler ohne Eichjahr steht nicht da (keine Zeile ohne Anlass).
  assert.equal(list.some((d) => d.meterId === 'm2'), false)
})

test('Liste: ohne Ausstattung und ohne Eichjahr leer', () => {
  assert.deepEqual(propertyDuties(listInput()), [])
})

test('Liste: die Einstellung trägt letzte Prüfung, Abstand und „trifft nicht zu“ in die Rechnung', () => {
  const settings: EquipmentDutySetting[] = [
    { equipmentId: 'e1', dutyKey: 'smokeAlarm.inspection', lastDoneOn: '2026-02-10', intervalMonths: 6 },
    { equipmentId: 'e1', dutyKey: 'smokeAlarm.replacement', disabledReason: 'Macht der Messdienst' },
  ]
  const list = propertyDuties(listInput({ equipment: [eq()], settings }))
  const inspection = find(list, 'e1:smokeAlarm.inspection')
  assert.equal(inspection.lastDoneOn, '2026-02-10')
  assert.equal(inspection.nextDue, '2026-08-10')
  assert.deepEqual(inspection.setting, settings[0])
  const replacement = find(list, 'e1:smokeAlarm.replacement')
  assert.equal(replacement.applies, 'no')
  assert.equal(replacement.note, 'Macht der Messdienst')
})

test('Liste: Optimierungsbedarf aus der Heizungsprüfung legt die Folgepflicht an (Entwurf E18), ohne Bedarf keine', () => {
  const heating = eq({ id: 'h1', kind: 'heating', unitId: null, label: 'Heizung', quantity: 1, installedOn: '2005', answers: { fuel: 'gas', buildingUnits6Plus: true } })
  const without = propertyDuties(listInput({ equipment: [heating], settings: [{ equipmentId: 'h1', dutyKey: 'heating.check', lastDoneOn: '2026-05-04' }] }))
  assert.equal(find(without, 'h1:heating.optimization').applies, 'no')
  const withNeed = propertyDuties(listInput({ equipment: [heating], settings: [{ equipmentId: 'h1', dutyKey: 'heating.check', lastDoneOn: '2026-05-04', optimizationNeeded: true }] }))
  const follow = find(withNeed, 'h1:heating.optimization')
  assert.equal(follow.applies, 'yes')
  assert.equal(follow.nextDue, '2027-05-04')
})

test('Liste: Zahl der Wohnungen ohne Zimmer (Entwurf 4.3)', () => {
  const water = eq({ id: 'w1', kind: 'drinkingWater', unitId: null, label: 'Trinkwasser', answers: { storageOver400l: true, showers: true } })
  const units = [{ id: 'u1', name: 'A', parentUnitId: null }, { id: 'u2', name: 'B', parentUnitId: null }, { id: 'z1', name: 'Zimmer', parentUnitId: 'u1' }]
  assert.equal(find(propertyDuties(listInput({ equipment: [water], units })), 'w1:drinkingWater.legionella').applies, 'no')
  const three = [...units, { id: 'u3', name: 'C', parentUnitId: null }]
  assert.equal(find(propertyDuties(listInput({ equipment: [water], units: three })), 'w1:drinkingWater.legionella').applies, 'yes')
})

// ---------- „Demnächst fällig“ ----------

const smoke = (over: Partial<Equipment> = {}) => propertyDuties(listInput({ equipment: [eq(over)] }))

test('Demnächst fällig: ohne Ausstattung und Termine nichts Neues', () => {
  const list = upcomingDeadlines(upcoming(), '2026-12-05')
  assert.deepEqual(list.items, [])
})

test('Demnächst fällig: fällige Prüfung im Fenster und überfällig; „Trifft das zu?“, Information und Mieter nie', () => {
  const tank = eq({ id: 't1', kind: 'oilTank', unitId: null, label: 'Tank', installedOn: '2021-12-20', answers: { litres: 5000, underground: true, protectedArea: false } })
  const unknownTank = eq({ id: 't2', kind: 'oilTank', unitId: null, label: 'Tank 2', installedOn: '2021-12-20' })
  const byTenant = eq({ id: 's2', ownership: 'tenant', installedOn: '2016-01-01' })
  const duties = propertyDuties(listInput({ equipment: [tank, unknownTank, byTenant] }))
  const items = only(upcomingDeadlines(upcoming({ duties }), '2026-12-05').items, 'duty')
  const ids = items.map((i) => (i.kind === 'duty' ? i.dutyId : ''))
  assert.ok(ids.includes('t1:oilTank.inspection'), ids.join(', '))
  assert.equal(ids.some((id) => id.startsWith('t2:')), false)
  assert.equal(ids.some((id) => id.startsWith('s2:')), false)
  assert.equal(ids.some((id) => id.endsWith('smokeAlarm.law')), false)
  const t = items.find((i) => i.kind === 'duty' && i.dutyId === 't1:oilTank.inspection')
  if (t?.kind !== 'duty') return assert.fail('Tank fehlt')
  assert.equal(t.date, '2026-12-31')
  assert.equal(t.rank, 'due')
  assert.equal(t.id, 'duty:t1:oilTank.inspection')
  assert.match(t.norm ?? '', /AwSV/)
})

test('Demnächst fällig: Prüfung außerhalb des Fensters nicht, mit `horizonDays` schon (eine Funktion für Cockpit und Kalender)', () => {
  const duties = smoke({ installedOn: '2026-06-01' })
  assert.equal(only(upcomingDeadlines(upcoming({ duties }), '2026-12-05').items, 'duty').length, 0)
  const far = upcomingDeadlines(upcoming({ duties }), '2026-12-05', 730)
  assert.ok(only(far.items, 'duty').some((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection' && i.date === '2027-06-01' && i.latest === '2027-09-01'))
  assert.equal(far.until, '2028-12-04')
})

// Praxisrunde A: Nach dem Anlegen stand jede Prüfung ohne eingetragenes Datum als „überfällig seit …“ im Cockpit.
test('Demnächst fällig: ohne Datum der letzten Prüfung kein überfälliger Eintrag; mit Datum wie bisher', () => {
  const unknown = smoke({ installedOn: '2017' })
  assert.equal(only(upcomingDeadlines(upcoming({ duties: unknown }), '2026-12-05').items, 'duty').some((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection'), false)
  const known = propertyDuties(listInput({ equipment: [eq({ installedOn: '2017' })], settings: [{ equipmentId: 'e1', dutyKey: 'smokeAlarm.inspection', lastDoneOn: '2025-11-01' }] }))
  assert.ok(only(upcomingDeadlines(upcoming({ duties: known }), '2026-12-05').items, 'duty').some((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection' && i.date === '2026-11-01'))
})

test('Demnächst fällig: Eichfrist bleibt Art `calibration`, nicht doppelt als Prüfung (E14)', () => {
  const duties = propertyDuties(listInput({ meters: [{ id: 'm1', name: 'Kaltwasser', type: 'kaltwasser', unitId: null, calibratedUntil: 2026 }] }))
  const list = upcomingDeadlines(upcoming({ duties, meters: [{ id: 'm1', name: 'Kaltwasser', type: 'kaltwasser', calibratedUntil: 2026 }] }), '2026-12-05')
  assert.equal(only(list.items, 'calibration').length, 1)
  assert.equal(only(list.items, 'duty').length, 0)
})

// Durchsicht S5: Vorher stand die Pflicht der Gemeinschaft schon 90 Tage vor „Termin + 3 Monate“ da. Jetzt erst danach.
test('Demnächst fällig: Gemeinschaft erinnert erst drei Monate nach dem Termin an den Nachweis (Entwurf 5.4)', () => {
  // Mit eingetragener Prüfung; ohne Datum fragt die Liste danach, und das Cockpit mahnt nicht (Praxisrunde A).
  const duties = propertyDuties(listInput({
    property: { kind: 'etw', state: null }, equipment: [eq({ unitId: null, installedOn: '2025-10-01' })],
    settings: [{ equipmentId: 'e1', dutyKey: 'smokeAlarm.inspection', lastDoneOn: '2025-10-01' }],
  }))
  const community = (today: string) => only(upcomingDeadlines(upcoming({ duties }), today).items, 'duty').filter((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection')
  assert.equal(community('2026-10-01').length, 0, 'am Termin nichts')
  assert.equal(community('2026-12-05').length, 0, 'in den drei Monaten nichts')
  assert.equal(community('2027-01-01').length, 0, 'am Ende der drei Monate nichts')
  const [d] = community('2027-01-02')
  if (d?.kind !== 'duty') return assert.fail('Pflicht der Gemeinschaft fehlt')
  assert.equal(d.byCommunity, true)
  assert.equal(d.date, '2027-01-01')
})

// Durchsicht S1: Im Kalender (Fenster von zwei Jahren) gilt das Fenster auch für Gemeinschaft und Eichfrist; das Cockpit
// bleibt, wie es war.
test('Kalender: Gemeinschaft schon vor „Termin + 3 Monate“, Eichfrist im ganzen Fenster; Cockpit unverändert', () => {
  // Mit eingetragener letzter Prüfung. Ohne sie zählt bei der Gemeinschaft der Tag des Nachweises (Termin + 3 Monate):
  // Er liegt hier noch vorn, also steht er im Kalender wie mit Prüfung (Durchsicht, gleiche Regel wie im Cockpit).
  const input = listInput({ property: { kind: 'etw', state: null }, equipment: [eq({ unitId: null, installedOn: '2025-10-01' })] })
  const duties = propertyDuties({ ...input, settings: [{ equipmentId: 'e1', dutyKey: 'smokeAlarm.inspection', lastDoneOn: '2025-10-01' }] })
  const meters = [{ id: 'm1', name: 'WZ 2027', type: 'kaltwasser' as const, calibratedUntil: 2027 }, { id: 'm2', name: 'WZ 2028', type: 'kaltwasser' as const, calibratedUntil: 2028 }]
  const calendar = upcomingDeadlines(upcoming({ duties, meters }), '2026-12-05', 730)
  const d = only(calendar.items, 'duty').find((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection')
  assert.equal(d?.date, '2027-01-01')
  assert.deepEqual(only(upcomingDeadlines(upcoming({ duties: propertyDuties(input), meters }), '2026-12-05', 730).items, 'duty').map((i) => i.date), ['2027-01-01'])
  assert.deepEqual(only(calendar.items, 'calibration').map((i) => i.date), ['2027-12-31'])
  const cockpit = upcomingDeadlines(upcoming({ duties, meters }), '2026-12-05')
  assert.equal(only(cockpit.items, 'duty').length, 0)
  assert.deepEqual(only(cockpit.items, 'calibration').map((i) => i.date), [], 'zwölf Monate Vorlauf: Ende 2027 noch nicht')
  // Ende 2028 liegt hinter dem Fenster bis 2028-12-04
  const later = upcomingDeadlines(upcoming({ duties, meters }), '2027-01-10', 730)
  assert.deepEqual(only(later.items, 'calibration').map((i) => i.date), ['2027-12-31', '2028-12-31'])
})

test('Demnächst fällig: ausgeschaltete Pflicht und Termin aus dem Bescheid', () => {
  const heating = eq({ id: 'h1', kind: 'heating', unitId: null, label: 'Heizung', installedOn: '2015-05-01', answers: { fuel: 'oil' } })
  const off = propertyDuties(listInput({ equipment: [heating], settings: [{ equipmentId: 'h1', dutyKey: 'heating.chimney', disabledReason: 'Macht der Mieter' }] }))
  assert.equal(only(upcomingDeadlines(upcoming({ duties: off }), '2026-12-05').items, 'duty').some((i) => i.kind === 'duty' && i.dutyId === 'h1:heating.chimney'), false)
  const notice = propertyDuties(listInput({ equipment: [heating], settings: [{ equipmentId: 'h1', dutyKey: 'heating.chimney', dueOverride: '2027-01-31' }] }))
  const d = only(upcomingDeadlines(upcoming({ duties: notice }), '2026-12-05').items, 'duty').find((i) => i.kind === 'duty' && i.dutyId === 'h1:heating.chimney')
  assert.equal(d?.date, '2027-01-31')
})

test('Demnächst fällig: eigener Termin im Fenster, überfällig, erledigt nicht, für alle Objekte gekennzeichnet', () => {
  const reminders = [
    reminder(),
    reminder({ id: 'r2', dueOn: '2026-10-01', anchorDay: 1, title: 'Hecke' }),
    reminder({ id: 'r3', dueOn: '2027-06-01', anchorDay: 1 }),
    reminder({ id: 'r4', doneOn: '2026-11-30' }),
    reminder({ id: 'r5', propertyId: null, repeatMonths: 12 }),
  ]
  const items = only(upcomingDeadlines(upcoming({ reminders, units: [{ id: 'u1', name: 'EG', areaM2: 50 }] }), '2026-12-05').items, 'custom')
  assert.deepEqual(items.map((i) => i.id).sort(), ['custom:r1', 'custom:r2', 'custom:r5'])
  const all = items.find((i) => i.id === 'custom:r5')
  assert.ok(all?.kind === 'custom' && all.allProperties && all.repeatMonths === 12)
})

// ---------- Wiederkehrende Termine ----------

test('Weiterrücken: um die Wiederholung, am Monatsende gekürzt, danach zurück zum Tag (§ 188 Abs. 3 BGB)', () => {
  assert.equal(nextReminderDue('2026-01-31', 31, 1), '2026-02-28')
  assert.equal(nextReminderDue('2026-02-28', 31, 1), '2026-03-31')
  assert.equal(nextReminderDue('2024-02-29', 29, 12), '2025-02-28')
  assert.equal(nextReminderDue('2025-02-28', 29, 12), '2026-02-28')
  assert.equal(nextReminderDue('2026-12-15', 15, 6), '2027-06-15')
})

test('Kalender: UID aus Art, Bezug und Tag (Entwurf E13); ein weitergerückter Termin ist ein neues Ereignis', () => {
  const a: UpcomingDeadline = { kind: 'custom', id: 'custom:r1', date: '2027-01-31', reminderId: 'r1', title: 'Dachrinne', unitName: null, repeatMonths: 12, allProperties: false, note: null }
  assert.equal(calendarUid(a, 'p1'), 'p1:custom:r1:2027-01-31@mietfuchs')
  assert.notEqual(calendarUid({ ...a, date: '2028-01-31' }, 'p1'), calendarUid(a, 'p1'))
  // Derselbe Termin bleibt dieselbe UID, gleich wie oft gerechnet
  assert.equal(calendarUid({ ...a }, 'p1'), calendarUid(a, 'p1'))
})

// Durchsicht K1: Das Sicherheitsnetz beim Wiederherstellen findet einen eigenen Termin, dessen Wohnung in einem anderen
// Objekt steht (eine von außen bearbeitete Datei), und schweigt, solange alles passt.
test('Eigene Termine: Verweis auf eine Wohnung eines anderen Objekts meldet crossPropertyViolations', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-termine-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write(async (db) => {
      await createEntity(db, 'units', 'w1', { propertyId: 'objekt-1', name: 'W1', areaM2: 50, participates: true })
      await createProperty(db, 'objekt-2', { name: 'Zweites Haus', kind: 'mfh', address: '' })
      await insertReminder(db, 'r1', 'objekt-1', { title: 'Dachrinne reinigen', dueOn: '2027-01-31', unitId: 'w1' })
      await insertReminder(db, 'r2', null, { title: 'Steuer', dueOn: '2027-05-31', allProperties: true })
    })
    assert.deepEqual(await opened.read(reminderViolations), [])
    assert.equal((await opened.read(crossPropertyViolations)).some((b) => /Termin/.test(b)), false)
    // An repository.ts vorbei, so wie es eine Datei von außen täte.
    await opened.write(async (db) => { await db.update(units).set({ propertyId: 'objekt-2' }).where(sqlEq(units.id, 'w1')) })
    assert.deepEqual(await opened.read(reminderViolations), ['Der Termin „Dachrinne reinigen“ verweist auf eine Wohnung oder Ausstattung eines anderen Objekts.'])
    const befunde = await opened.read(crossPropertyViolations)
    assert.ok(befunde.some((b) => /Termin „Dachrinne reinigen“/.test(b)), befunde.join('\n'))
    // Ebenso ein Termin zu einer Meldung des anderen Objekts (#1224)
    await opened.write(async (db) => {
      await insertDamage(db, 'd1', 'objekt-2', { title: 'Zaun', noticedOn: '2026-12-01' }, '2026-12-05')
      await db.update(customReminders).set({ damageId: 'd1', unitId: null }).where(sqlEq(customReminders.id, 'r1'))
    })
    assert.deepEqual(await opened.read(reminderViolations), ['Der Termin „Dachrinne reinigen“ verweist auf eine Meldung oder einen Schaden eines anderen Objekts.'])
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
})

// Durchsicht S1: Gesetzliche Pflichten ohne Datum der letzten Prüfung fielen ganz aus „Demnächst fällig“. Statt einer
// Mahnung je Gerät eine Sammelzeile je Objekt mit der Zahl; Empfehlungen ohne Datum bleiben weg.
test('Demnächst fällig: gesetzliche Prüfungen ohne Datum als eine Sammelzeile, Empfehlungen nicht', () => {
  const lift = eq({ id: 'l1', kind: 'elevator', unitId: null, label: 'Aufzug', installedOn: '2010' })
  const alarms = eq({ id: 's1', installedOn: '2017' })
  const byTenant = eq({ id: 'l2', kind: 'elevator', unitId: null, label: 'Aufzug 2', installedOn: '2010', responsible: 'tenant' })
  const duties = propertyDuties(listInput({ equipment: [lift, alarms, byTenant] }))
  const items = upcomingDeadlines(upcoming({ duties }), '2026-12-05').items
  const summary = only(items, 'dutiesMissingDate')
  assert.equal(summary.length, 1)
  const [s] = summary
  if (s?.kind !== 'dutiesMissingDate') return assert.fail('Sammelzeile fehlt')
  assert.equal(s.count, 2, 'Haupt- und Zwischenprüfung des Aufzugs; Rauchwarnmelder (Empfehlung) und Mieter nicht')
  assert.equal(s.date, '2026-12-05')
  assert.equal(only(items, 'duty').some((i) => i.kind === 'duty' && i.dutyId.startsWith('l1:')), false, 'keine Mahnung je Gerät')
  // Ist das Datum eingetragen, entfällt die Sammelzeile.
  const known = propertyDuties(listInput({ equipment: [lift], settings: [
    { equipmentId: 'l1', dutyKey: 'elevator.main', lastDoneOn: '2025-06-15' }, { equipmentId: 'l1', dutyKey: 'elevator.interim', lastDoneOn: '2026-06-15' },
  ] }))
  assert.equal(only(upcomingDeadlines(upcoming({ duties: known }), '2026-12-05').items, 'dutiesMissingDate').length, 0)
})

test('Gemeinschaft ohne letzte Prüfung: Kalender und Cockpit nach demselben Tag (Termin + 3 Monate)', () => {
  // Eingebaut am 01.02.2026, ohne eingetragene Prüfung: Termin 01.02.2027, Nachweis der Gemeinschaft ab 01.05.2027.
  const duties = propertyDuties(listInput({ property: { kind: 'etw', state: null }, equipment: [eq({ unitId: null, installedOn: '2026-02-01' })] }))
  const smoke = (items: readonly UpcomingDeadline[]) => only(items, 'duty').filter((i) => i.kind === 'duty' && i.dutyId === 'e1:smokeAlarm.inspection')
  const at = (today: string) => ({
    calendar: smoke(upcomingDeadlines(upcoming({ duties }), today, 730).items).map((i) => i.date),
    cockpit: smoke(upcomingDeadlines(upcoming({ duties }), today).items).map((i) => i.date),
  })
  // Vor dem Termin: im Kalender am Tag des Nachweises, im Cockpit noch nicht.
  assert.deepEqual(at('2026-12-05'), { calendar: ['2027-05-01'], cockpit: [] })
  // Nach dem Termin, vor dem Tag des Nachweises: Der Kalender behält das Ereignis (sein Tag liegt noch vorn).
  assert.deepEqual(at('2027-03-01'), { calendar: ['2027-05-01'], cockpit: [] })
  // Nach dem Tag des Nachweises: ohne Datum der letzten Prüfung keine Mahnung, in beiden nicht.
  assert.deepEqual(at('2027-05-02'), { calendar: [], cockpit: [] })
})
