// Prüfpflichten der Ausstattung (#801, Entwurf 2026-12-04-wartung-design.md, 5.1 und 14.1): `dutiesOf` als
// reine Funktion. Je Pflicht die Grenzfälle, dazu die Invarianten: „fällig“ nur mit einer Quelle vom Rang
// Gesetz, jede Kennung stabil, gleich welche Antworten fehlen.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Equipment, EquipmentAnswers, EquipmentKind } from '../../shared/types.ts'
import { dutiesOf, type Duty, type DutyContext } from '../../shared/maintenance/duties.ts'
import { DUTY_SPECS, EQUIPMENT_KINDS, kindSpec } from '../../shared/maintenance/catalog.ts'
import { deviceDative } from '../../shared/deviceKey.ts'
import { LAW_PARAMS } from '../../shared/law/params.ts'

const equipment = (kind: EquipmentKind, extra: Partial<Equipment> = {}): Equipment => ({
  id: 'e1', propertyId: 'p1', unitId: null, kind, label: 'Gerät', quantity: 1, ...extra,
})
const context = (extra: Partial<DutyContext> = {}): DutyContext => ({
  property: { kind: 'mfh', state: null }, unitCount: 8, done: {}, settings: {}, ...extra,
})
function duty(list: readonly Duty[], key: string): Duty {
  const found = list.find((d) => d.dutyKey === key)
  if (!found) assert.fail(`Pflicht ${key} fehlt; vorhanden: ${list.map((d) => d.dutyKey).join(', ')}`)
  return found
}
const of = (kind: EquipmentKind, answers: EquipmentAnswers, extra: Partial<Equipment> = {}, ctx: Partial<DutyContext> = {}) =>
  dutiesOf(equipment(kind, { answers, ...extra }), context(ctx))

// ---------- § 60b GModG: Heizungsprüfung ----------

test('§ 60b: Einbau am 30.09.2009 gilt als vorher, Frist 30.09.2027', () => {
  const d = duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2009-09-30' }), 'heating.check')
  assert.equal(d.rank, 'due')
  assert.equal(d.applies, 'yes')
  assert.equal(d.nextDue, '2027-09-30')
  assert.equal(d.lawParam, 'gmodg.heating-check')
})

test('§ 60b: Einbau am 01.10.2009, binnen eines Jahres nach 15 Jahren', () => {
  const d = duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2009-10-01' }), 'heating.check')
  assert.equal(d.nextDue, '2025-10-01')
})

// Durchsicht S3, S4
test('§ 60b: Eigentumswohnung fragt nach dem Gebäude; nur das Jahr 2009 bekannt ergibt die frühere Frist mit Satz', () => {
  assert.equal(duty(of('heating', { fuel: 'gas' }, { installedOn: '2005' }, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'heating.check').applies, 'unknown')
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2005' }, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'heating.check').applies, 'yes')
  assert.equal(duty(of('heatPump', { airToAir: false }, { installedOn: '2025' }, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'heatPump.check').applies, 'unknown')
  const d = duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2009' }), 'heating.check')
  assert.equal(d.nextDue, '2025-10-01')
  assert.match(d.note ?? '', /Einbaudatum/)
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2009-09' }), 'heating.check').nextDue, '2027-09-30')
})

test('Ungenaues Datum: ein Monat 13 oder der 30.02. gilt als unbekannt', () => {
  assert.equal(duty(of('smokeAlarm', {}, { installedOn: '2024-13' }), 'smokeAlarm.replacement').nextDue, null)
  assert.equal(duty(of('smokeAlarm', {}, { installedOn: '2024-02-30' }), 'smokeAlarm.replacement').nextDue, null)
})

test('Fällige Pflicht in Kalenderjahren: ein kürzerer eigener Abstand gilt (Entwurf 5.2)', () => {
  const d = duty(of('heating', { fuel: 'gas', condensingOverpressureOrSealed: true }, {}, { done: { 'heating.chimney': { on: '2026-03-15' } }, settings: { 'heating.chimney': { intervalMonths: 12 } } }), 'heating.chimney')
  assert.equal(d.nextDue, '2027-03-15')
  assert.equal(d.intervalMonths, 12)
})

test('§ 60b: einmalig; nach der Prüfung trifft sie nicht mehr zu', () => {
  const d = duty(of('heating', { fuel: 'oil', buildingUnits6Plus: true }, { installedOn: '2005' }, { done: { 'heating.check': { on: '2026-03-02' } } }), 'heating.check')
  assert.equal(d.applies, 'no')
  assert.equal(d.nextDue, null)
  assert.ok(d.note)
})

test('§ 60b: sechs Wohnungen aus dem Objekt, fünf nicht; die Antwort geht vor; ohne Einbau unbekannt', () => {
  assert.equal(duty(of('heating', { fuel: 'gas' }, { installedOn: '2005' }, { unitCount: 6 }), 'heating.check').applies, 'yes')
  assert.equal(duty(of('heating', { fuel: 'gas' }, { installedOn: '2005' }, { unitCount: 5 }), 'heating.check').applies, 'no')
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2005' }, { unitCount: 5 }), 'heating.check').applies, 'yes')
  assert.equal(duty(of('heating', { fuel: 'gas' }, { installedOn: '2005' }, { unitCount: null }), 'heating.check').applies, 'unknown')
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }), 'heating.check').applies, 'unknown')
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true, gmodgExempt: true }, { installedOn: '2005' }), 'heating.check').applies, 'no')
})

// ---------- § 60a GModG: Wärmepumpe ----------

test('§ 60a: Einbau am 31.12.2023 nicht, am 01.01.2024 spätestens zwei Jahre nach Inbetriebnahme', () => {
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false }, { installedOn: '2023-12-31' }), 'heatPump.check').applies, 'no')
  const d = duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false }, { installedOn: '2024-01-01' }), 'heatPump.check')
  assert.equal(d.applies, 'yes')
  assert.equal(d.rank, 'due')
  assert.equal(d.nextDue, '2026-01-01')
})

test('§ 60a: ohne Fernkontrolle alle fünf Jahre wieder, mit Fernkontrolle nicht; Luft-Luft nie', () => {
  const done = { 'heatPump.check': { on: '2025-10-15' } }
  const d = duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false, remoteMonitored: false }, { installedOn: '2024-03-01' }, { done }), 'heatPump.check')
  assert.equal(d.nextDue, '2030-10-15')
  assert.equal(d.applies, 'yes')
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false, remoteMonitored: true }, { installedOn: '2024-03-01' }, { done }), 'heatPump.check').applies, 'no')
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false }, { installedOn: '2024-03-01' }, { done }), 'heatPump.check').applies, 'unknown')
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: true }, { installedOn: '2024-03-01' }), 'heatPump.check').applies, 'no')
})

// Durchsicht S6: Ob Luft-Luft, ist eine Frage; ohne Antwort nie „fällig“ (Entwurf 3.1, 4.3).
test('§ 60c: Luft-Luft-Wärmepumpe ohne hydraulischen Abgleich (kein Wasser als Wärmeträger)', () => {
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: true }), 'heatPump.hydraulicBalance').applies, 'no')
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true }), 'heatPump.hydraulicBalance').applies, 'unknown')
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true, airToAir: false }), 'heatPump.hydraulicBalance').applies, 'yes')
})

test('§ 60a: ohne Antwort zu Luft-Luft trifft die Prüfung nur vielleicht zu', () => {
  assert.equal(duty(of('heatPump', { buildingUnits6Plus: true }, { installedOn: '2024-03-01' }), 'heatPump.check').applies, 'unknown')
})

test('§ 60a/§ 60b Abs. 5: Optimierung binnen eines Jahres, nur wenn die Prüfung Bedarf festgestellt hat', () => {
  const needed = { 'heating.check': { on: '2026-05-01', optimizationNeeded: true } }
  const d = duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2005' }, { done: needed }), 'heating.optimization')
  assert.equal(d.applies, 'yes')
  assert.equal(d.nextDue, '2027-05-01')
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2005' }, { done: { 'heating.check': { on: '2026-05-01' } } }), 'heating.optimization').applies, 'no')
  const later = { ...needed, 'heating.optimization': { on: '2026-09-01' } }
  assert.equal(duty(of('heating', { fuel: 'gas', buildingUnits6Plus: true }, { installedOn: '2005' }, { done: later }), 'heating.optimization').applies, 'no')
})

// ---------- 1. BImSchV und KÜO: Kalenderjahre ----------

test('§ 15 Abs. 3 1. BImSchV: jedes dritte Kalenderjahr, bei mehr als zwölf Jahren jedes zweite, selbstkalibrierend jedes fünfte', () => {
  const done = { 'heating.measurement': { on: '2025-12-30' } }
  const young = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: false }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement')
  assert.equal(young.applies, 'yes')
  assert.equal(young.nextDue, '2028-12-31')
  assert.equal(young.calendarYears, true)
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: false }, { installedOn: '2010-05-01' }, { done }), 'heating.measurement').nextDue, '2027-12-31')
  assert.equal(duty(of('heating', { fuel: 'oil', nominalKw4Plus: true, selfCalibrating: true }, { installedOn: '2010-05-01' }, { done }), 'heating.measurement').nextDue, '2030-12-31')
  // Wird die Anlage im Abstand von drei Jahren älter als zwölf, gilt schon jedes zweite Kalenderjahr.
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: false }, { installedOn: '2014-06-01' }, { done }), 'heating.measurement').nextDue, '2027-12-31')
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: false }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement').applies, 'no')
  assert.equal(duty(of('heating', { fuel: 'gas' }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement').applies, 'unknown')
})

// Durchsicht M1: § 15 Abs. 4 Nr. 1 mit § 14 Abs. 3 Nr. 4 1. BImSchV: Brennwertgeräte nicht hinsichtlich § 10; bei Gas
// ist § 10 (über § 9 Abs. 2) die einzige Anforderung. Öl-Brennwert bleibt messpflichtig (§§ 7, 8).
test('1. BImSchV: Gas-Brennwert ohne wiederkehrende Messung, ohne Antwort unbekannt; Öl-Brennwert misst weiter', () => {
  const done = { 'heating.measurement': { on: '2025-12-30' } }
  const gas = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: true }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement')
  assert.equal(gas.applies, 'no')
  assert.match(gas.note ?? '', /§ 14 Abs. 3 Nr. 4/)
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement').applies, 'unknown')
  assert.equal(duty(of('gasHeater', { nominalKw4Plus: true, condensing: true }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement').applies, 'no')
  const oil = duty(of('heating', { fuel: 'oil', nominalKw4Plus: true, condensing: true }, { installedOn: '2020-05-01' }, { done }), 'heating.measurement')
  assert.equal(oil.applies, 'yes')
  assert.equal(oil.nextDue, '2028-12-31')
})

// Nachprüfung A: § 14 Abs. 2 nennt auch § 6 Abs. 1 (NOx-Bescheinigung, ohne Untergrenze der Leistung); § 14 Abs. 3
// Nr. 4 nimmt Brennwertgeräte nur hinsichtlich § 10 aus. Die Erstfeststellung bleibt also, auch unter 4 kW.
test('1. BImSchV: Erstfeststellung auch beim Gas-Brennwertgerät und unter 4 kW', () => {
  const d = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: true }, { installedOn: '2026-11-20' }), 'heating.firstMeasurement')
  assert.equal(d.applies, 'yes')
  assert.equal(d.nextDue, '2026-12-18')
  assert.equal(duty(of('gasHeater', { nominalKw4Plus: false }, { installedOn: '2026-11-20' }), 'heating.firstMeasurement').applies, 'yes')
  assert.equal(duty(of('heating', { fuel: 'oil', nominalKw4Plus: false }, { installedOn: '2026-11-20' }), 'heating.firstMeasurement').applies, 'yes')
  assert.equal(duty(of('heating', {}, { installedOn: '2026-11-20' }), 'heating.firstMeasurement').applies, 'unknown')
})

test('Fernwärme und Strom: keine Messung, kein Kehren, keine Feuerstättenschau', () => {
  for (const fuel of ['district', 'electric'] as const) {
    const list = of('heating', { fuel, nominalKw4Plus: true }, { installedOn: '2020-05-01' })
    for (const key of ['heating.measurement', 'heating.firstMeasurement', 'heating.chimney', 'heating.inspection']) assert.equal(duty(list, key).applies, 'no', `${fuel} ${key}`)
  }
})

test('§ 15 Abs. 1 1. BImSchV: Festbrennstoff jedes zweite Kalenderjahr', () => {
  const d = duty(of('heating', { fuel: 'solid', nominalKw4Plus: true }, { installedOn: '2018' }, { done: { 'heating.measurement': { on: '2026-01-05' } } }), 'heating.measurement')
  assert.equal(d.nextDue, '2028-12-31')
  assert.equal(d.lawParam, 'bimschv.measurement-solid')
})

test('§ 14 Abs. 2 1. BImSchV: Erstmessung binnen vier Wochen nach Inbetriebnahme, einmalig', () => {
  const d = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true, condensing: false }, { installedOn: '2026-11-20' }), 'heating.firstMeasurement')
  assert.equal(d.nextDue, '2026-12-18')
  assert.equal(d.applies, 'yes')
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2010-03-21' }), 'heating.firstMeasurement').applies, 'no')
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2026-11-20' }, { done: { 'heating.firstMeasurement': { on: '2026-12-01' } } }), 'heating.firstMeasurement').applies, 'no')
})

test('KÜO: Kalenderjahr über den Jahreswechsel; raumluftunabhängig jedes zweite, selbstkalibrierend jedes dritte', () => {
  const done = { 'heating.chimney': { on: '2026-12-31' } }
  assert.equal(duty(of('heating', { fuel: 'gas' }, {}, { done }), 'heating.chimney').nextDue, '2027-12-31')
  assert.equal(duty(of('heating', { fuel: 'gas', condensingOverpressureOrSealed: true }, {}, { done }), 'heating.chimney').nextDue, '2028-12-31')
  assert.equal(duty(of('heating', { fuel: 'gas', condensingOverpressureOrSealed: true, selfCalibrating: true }, {}, { done }), 'heating.chimney').nextDue, '2029-12-31')
  assert.equal(duty(of('heating', { fuel: 'oil' }, {}, { done }), 'heating.chimney').nextDue, '2027-12-31')
  assert.equal(duty(of('heating', { fuel: 'oil', condensingOverpressureOrSealed: true }, {}, { done }), 'heating.chimney').nextDue, '2028-12-31')
})

test('KÜO: das Fristende aus dem Feuerstättenbescheid geht dem Vorschlag vor', () => {
  const settings = { 'heating.chimney': { dueOverride: '2027-03-31' } }
  const d = duty(of('heating', { fuel: 'gas' }, {}, { done: { 'heating.chimney': { on: '2026-12-31' } }, settings }), 'heating.chimney')
  assert.equal(d.nextDue, '2027-03-31')
  assert.equal(d.latestDue, '2027-03-31')
  // Ohne Vorschlag (Festbrennstoff) nur aus dem Bescheid
  assert.equal(duty(of('stove', {}, {}, { done: { 'stove.chimney': { on: '2026-01-01' } } }), 'stove.chimney').nextDue, null)
  assert.equal(duty(of('stove', {}, {}, { settings: { 'stove.chimney': { dueOverride: '2027-06-30' } } }), 'stove.chimney').nextDue, '2027-06-30')
})

test('Feuerstättenschau: Information, frühestens drei, spätestens fünf Jahre nach der letzten', () => {
  const d = duty(of('heating', { fuel: 'gas' }, {}, { done: { 'heating.inspection': { on: '2024-06-12' } } }), 'heating.inspection')
  assert.equal(d.rank, 'info')
  assert.equal(d.nextDue, '2027-06-12')
  assert.equal(d.latestDue, '2029-06-12')
})

test('§ 60 GModG: Pflicht ohne Abstand mit empfohlenem jährlichen Abstand, nie nur Empfehlung', () => {
  const d = duty(of('heating', { fuel: 'gas' }, {}, { done: { 'heating.maintenance': { on: '2026-02-10' } } }), 'heating.maintenance')
  assert.equal(d.rank, 'dutyNoInterval')
  assert.equal(d.lawParam, 'gmodg.maintenance')
  assert.equal(d.intervalMonths, 12)
  assert.equal(d.nextDue, '2027-02-10')
  // Eigener Abstand aus der Einstellung
  assert.equal(duty(of('heating', { fuel: 'gas' }, {}, { done: { 'heating.maintenance': { on: '2026-02-10' } }, settings: { 'heating.maintenance': { intervalMonths: 24 } } }), 'heating.maintenance').nextDue, '2028-02-10')
})

// ---------- Rauchwarnmelder ----------

test('Rauchwarnmelder: Empfehlung nach zwölf Monaten, spätestens nach 15 (12 + 3)', () => {
  const d = duty(of('smokeAlarm', {}, { installedOn: '2020' }, { done: { 'smokeAlarm.inspection': { on: '2026-02-28' } } }), 'smokeAlarm.inspection')
  assert.equal(d.rank, 'recommended')
  assert.equal(d.nextDue, '2027-02-28')
  assert.equal(d.latestDue, '2027-05-28')
})

test('Rauchwarnmelder: Verfahren B jährlich aus der Ferne, vor Ort getrennt nach 30 Monaten; Verfahren C ohne Prüfung vor Ort', () => {
  const done = { 'smokeAlarm.inspection': { on: '2026-01-15' }, 'smokeAlarm.onSite': { on: '2025-06-01' } }
  const b = duty(of('smokeAlarm', { inspectionMode: 'B' }, {}, { done }), 'smokeAlarm.inspection')
  assert.equal(b.nextDue, '2027-01-15')
  assert.equal(b.latestDue, '2027-04-15')
  // Durchsicht S5: Die Ferninspektion verschiebt den Termin vor Ort nicht.
  const onSite = duty(of('smokeAlarm', { inspectionMode: 'B' }, {}, { done }), 'smokeAlarm.onSite')
  assert.equal(onSite.applies, 'yes')
  assert.equal(onSite.nextDue, '2027-12-01')
  assert.equal(duty(of('smokeAlarm', {}, {}, { done }), 'smokeAlarm.onSite').applies, 'no')
  const c = duty(of('smokeAlarm', { inspectionMode: 'C' }, {}, { done }), 'smokeAlarm.inspection')
  assert.equal(c.applies, 'no')
  assert.equal(c.nextDue, null)
  assert.ok(c.note)
  assert.equal(duty(of('smokeAlarm', { inspectionMode: 'C' }, {}, { done }), 'smokeAlarm.onSite').applies, 'no')
})

test('Rauchwarnmelder: Austausch nach zehn Jahren ab Einbau, spätestens zehn Jahre und sechs Monate', () => {
  const d = duty(of('smokeAlarm', {}, { installedOn: '2016-03' }), 'smokeAlarm.replacement')
  assert.equal(d.nextDue, '2026-03-01')
  assert.equal(d.latestDue, '2026-09-01')
  assert.equal(d.costCategory, 'Nicht umlagefähig')
  assert.equal(duty(of('smokeAlarm', {}), 'smokeAlarm.replacement').nextDue, null)
})

test('Rauchwarnmelder: ohne Land der bundesweit gleiche Satz, mit Land die Bauordnung', () => {
  const none = duty(of('smokeAlarm', {}), 'smokeAlarm.law')
  assert.equal(none.rank, 'info')
  assert.equal(none.lawParam, null)
  assert.match(none.note ?? '', /Berlin und Brandenburg/)
  const berlin = duty(of('smokeAlarm', {}, {}, { property: { kind: 'mfh', state: 'BE' } }), 'smokeAlarm.law')
  assert.equal(berlin.lawParam, 'lbo.smoke-alarm.BE')
  assert.match(berlin.note ?? '', /ausgenommen Küchen/)
})

test('Ausgebaut: keine Pflicht mehr', () => {
  assert.deepEqual(of('smokeAlarm', {}, { installedOn: '2016', removedOn: '2026-05-01' }), [])
})

test('Gemeinschaft: bei vermieteter Eigentumswohnung am Objekt, in der Wohnung der Vermieter, Angabe geht vor', () => {
  const etw = { property: { kind: 'etw' as const, state: null } }
  assert.equal(duty(of('elevator', {}, {}, etw), 'elevator.main').responsible, 'community')
  assert.equal(duty(of('smokeAlarm', {}, { unitId: 'w1' }, etw), 'smokeAlarm.inspection').responsible, 'landlord')
  assert.equal(duty(of('smokeAlarm', {}, { unitId: 'w1', responsible: 'tenant' }, etw), 'smokeAlarm.inspection').responsible, 'tenant')
  assert.equal(duty(of('elevator', {}), 'elevator.main').responsible, 'landlord')
})

// ---------- TrinkwV, BetrSichV, AwSV ----------

test('§ 31 TrinkwV: erste Untersuchung binnen zwölf Monaten nach Inbetriebnahme, dann alle drei Jahre', () => {
  const answers = { storageOver400l: true, showers: true }
  assert.equal(duty(of('drinkingWater', answers, { installedOn: '2026-01-15' }, { unitCount: 3 }), 'drinkingWater.legionella').nextDue, '2027-01-15')
  const d = duty(of('drinkingWater', answers, { installedOn: '2026-01-15' }, { unitCount: 3, done: { 'drinkingWater.legionella': { on: '2026-06-01' } } }), 'drinkingWater.legionella')
  assert.equal(d.nextDue, '2029-06-01')
  assert.equal(d.rank, 'due')
  assert.equal(duty(of('drinkingWater', answers, {}, { property: { kind: 'zfh', state: null }, unitCount: 2 }), 'drinkingWater.legionella').applies, 'no')
  assert.equal(duty(of('drinkingWater', answers, {}, { unitCount: 2 }), 'drinkingWater.legionella').applies, 'no')
  assert.equal(duty(of('drinkingWater', { storageOver400l: true }, {}, { unitCount: 3 }), 'drinkingWater.legionella').applies, 'unknown')
  // Durchsicht S3: Bei der vermieteten Eigentumswohnung sagt die Zahl der Wohnungen im Objekt nichts über das Gebäude.
  assert.equal(duty(of('drinkingWater', answers, {}, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'drinkingWater.legionella').applies, 'unknown')
  // Nachprüfung, Kann: die Frage nach dem Gebäude (§ 31 Abs. 1 Nr. 3 TrinkwV: kein Ein- oder Zweifamilienhaus).
  assert.equal(duty(of('drinkingWater', { ...answers, buildingUnits3Plus: true }, {}, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'drinkingWater.legionella').applies, 'yes')
  assert.equal(duty(of('drinkingWater', { ...answers, buildingUnits3Plus: false }, {}, { property: { kind: 'etw', state: null }, unitCount: 1 }), 'drinkingWater.legionella').applies, 'no')
  assert.ok(kindSpec('drinkingWater').questions.includes('buildingUnits3Plus'))
  assert.equal(duty(of('drinkingWater', { storageOver400l: false, pipeOver3l: false, showers: true }, {}, { unitCount: 3 }), 'drinkingWater.legionella').applies, 'no')
})

// Durchsicht M2: § 14 Abs. 5 BetrSichV (über Anh. 2 Abschn. 2 Nr. 4.1 mit § 16 Abs. 3 und Nr. 4.3 Satz 2): Fälligkeit
// nach Monat und Jahr; die nächste Frist beginnt mit dem Fälligkeitstermin der letzten, eine frühere Prüfung mit
// ihrem Monat; bis zwei Monate danach gilt sie als fristgerecht.
test('BetrSichV: Hauptprüfung höchstens zwei Jahre ab dem Fälligkeitsmonat, Zwischenprüfung in der Mitte', () => {
  const late = { 'elevator.main': { on: '2026-05-10', dueMonth: '2026-03' } }
  const main = duty(of('elevator', {}, {}, { done: late }), 'elevator.main')
  assert.equal(main.nextDue, '2028-03-31')
  assert.equal(main.latestDue, '2028-05-31')
  const interim = duty(of('elevator', {}, {}, { done: late }), 'elevator.interim')
  assert.equal(interim.nextDue, '2027-03-31')
  assert.equal(interim.latestDue, '2027-05-31')
  // Früher geprüft: die Frist beginnt mit dem Monat der Prüfung.
  assert.equal(duty(of('elevator', {}, {}, { done: { 'elevator.main': { on: '2026-01-20', dueMonth: '2026-03' } } }), 'elevator.main').nextDue, '2028-01-31')
  // Nachprüfung C: Ohne Fälligkeitsmonat wird er aus dem Einbau fortgeschrieben (03/2024 + 24 = 03/2026).
  const chained = duty(of('elevator', {}, { installedOn: '2024-03-15' }, { done: { 'elevator.main': { on: '2026-05-10' } } }), 'elevator.main')
  assert.equal(chained.nextDue, '2028-03-31')
  assert.doesNotMatch(chained.note ?? '', /Prüfbuch/)
  // Früh im fortgeschriebenen Takt: ab dem Monat der Prüfung.
  assert.equal(duty(of('elevator', {}, { installedOn: '2024-03-15' }, { done: { 'elevator.main': { on: '2025-11-10' } } }), 'elevator.main').nextDue, '2027-11-30')
  // Mehr als zwei Monate nach dem fortgeschriebenen Termin: vorsichtig ab diesem, mit Satz.
  const vague = duty(of('elevator', {}, { installedOn: '2024-03-15' }, { done: { 'elevator.main': { on: '2026-08-10' } } }), 'elevator.main')
  assert.equal(vague.nextDue, '2028-03-31')
  assert.match(vague.note ?? '', /Fälligkeitsmonat aus dem Prüfbuch/)
  // Ohne Einbau und Fälligkeitsmonat: zwei Monate früher gerechnet, mit Satz.
  const unknown = duty(of('elevator', {}, {}, { done: { 'elevator.main': { on: '2026-04-10' } } }), 'elevator.main')
  assert.equal(unknown.nextDue, '2028-02-29')
  assert.match(unknown.note ?? '', /Fälligkeitsmonat aus dem Prüfbuch/)
  assert.equal(duty(of('elevator', { mainIntervalMonths: 12 }, {}, { done: late }), 'elevator.main').nextDue, '2027-03-31')
  assert.equal(duty(of('elevator', { mainIntervalMonths: 12 }, {}, { done: late }), 'elevator.interim').nextDue, '2026-09-30')
  // Ungerade Frist: die Mitte abgerundet, also eher früher.
  assert.equal(duty(of('elevator', { mainIntervalMonths: 23 }, {}, { done: late }), 'elevator.interim').nextDue, '2027-02-28')
  // Mehr als das Gesetz erlaubt gilt nicht
  assert.equal(duty(of('elevator', { mainIntervalMonths: 36 }, {}, { done: late }), 'elevator.main').nextDue, '2028-03-31')
  // Nach der Zwischenprüfung kommt die nächste Hauptprüfung
  assert.equal(duty(of('elevator', {}, {}, { done: { ...late, 'elevator.interim': { on: '2027-04-01' } } }), 'elevator.interim').nextDue, null)
  // Nachprüfung B: Zwischenprüfung erledigt, noch keine Hauptprüfung: nicht erneut fällig.
  const first = duty(of('elevator', {}, { installedOn: '2025-01-15' }, { done: { 'elevator.interim': { on: '2026-01-10' } } }), 'elevator.interim')
  assert.equal(first.nextDue, null)
  // § 14 Abs. 5 Satz 5 als Hinweis
  assert.match(main.note ?? '', /außer Betrieb/)
})

test('AwSV: Stufe aus Volumen und WGK 2, Prüfung bis zum Ende des Fälligkeitsmonats', () => {
  const done = { 'oilTank.inspection': { on: '2026-03-10' } }
  // 1.500 l: Stufe B, oberirdisch außerhalb eines Schutzgebiets keine wiederkehrende Prüfung
  assert.equal(duty(of('oilTank', { litres: 1500, underground: false, protectedArea: false }, {}, { done }), 'oilTank.inspection').applies, 'no')
  assert.equal(duty(of('oilTank', { litres: 1500, underground: false, protectedArea: true }, {}, { done }), 'oilTank.inspection').nextDue, '2031-03-31')
  assert.equal(duty(of('oilTank', { litres: 12000, underground: false, protectedArea: false }, {}, { done }), 'oilTank.inspection').nextDue, '2031-03-31')
  assert.equal(duty(of('oilTank', { litres: 1500, underground: true, protectedArea: false }, {}, { done }), 'oilTank.inspection').nextDue, '2031-03-31')
  assert.equal(duty(of('oilTank', { litres: 1500, underground: true, protectedArea: true }, {}, { done }), 'oilTank.inspection').nextDue, '2028-09-30')
  // 1.000 l genau: Stufe A
  assert.equal(duty(of('oilTank', { litres: 1000, underground: false, protectedArea: true }, {}, { done }), 'oilTank.inspection').applies, 'no')
  assert.equal(duty(of('oilTank', { litres: 1500 }, {}, { done }), 'oilTank.inspection').applies, 'unknown')
})

test('Empfehlungen aus Praxis und Norm: Rückstau, Spielplatz, Feuerlöscher, Gasleitung', () => {
  const at = (kind: EquipmentKind, key: string) => duty(dutiesOf(equipment(kind), context({ done: { [key]: { on: '2026-01-31' } } })), key)
  assert.equal(at('backflow', 'backflow.service').nextDue, '2026-07-31')
  assert.equal(at('playground', 'playground.inspection').nextDue, '2027-01-31')
  assert.equal(at('extinguisher', 'extinguisher.service').nextDue, '2028-01-31')
  assert.equal(at('gasPipe', 'gasPipe.visual').nextDue, '2027-01-31')
  assert.equal(at('gasPipe', 'gasPipe.usability').nextDue, '2038-01-31')
  for (const key of ['backflow.service', 'playground.inspection', 'extinguisher.service', 'gasPipe.visual']) {
    const kind = key.split('.')[0] as EquipmentKind
    assert.equal(at(kind, key).rank, 'recommended', key)
  }
})

test('Ohne Bezugstag kein Termin; der Disabled-Grund schaltet die Pflicht ab', () => {
  assert.equal(duty(of('playground', {}), 'playground.inspection').nextDue, null)
  const d = duty(of('playground', {}, {}, { settings: { 'playground.inspection': { disabled: 'macht die Gemeinde' } } }), 'playground.inspection')
  assert.equal(d.applies, 'no')
  assert.equal(d.note, 'macht die Gemeinde')
})

// ---------- Invarianten ----------

const ANSWER_VARIANTS: readonly EquipmentAnswers[] = [
  {},
  { fuel: 'gas', nominalKw4Plus: true, buildingUnits6Plus: true, selfCalibrating: false, condensingOverpressureOrSealed: true, remoteMonitored: false, storageOver400l: true, showers: true, litres: 20000, underground: true, protectedArea: true, inspectionMode: 'B', mainIntervalMonths: 18 },
  { fuel: 'oil', nominalKw4Plus: false, buildingUnits6Plus: false, gmodgExempt: true, airToAir: true, storageOver400l: false, pipeOver3l: false, inspectionMode: 'C', litres: 500 },
  { fuel: 'solid', nominalKw4Plus: true, selfCalibrating: true },
]
const DONE: DutyContext['done'] = Object.fromEntries(Object.keys(DUTY_SPECS).map((k) => [k, { on: '2025-07-01', optimizationNeeded: true }]))

test('Invariante: „fällig“ und „Pflicht ohne Abstand“ nur mit Quelle vom Rang Gesetz, Empfehlung nie mit Gesetz', () => {
  const rankOf = (id: string) => LAW_PARAMS.find((p) => p.id === id)?.versions.at(-1)?.source.rank
  for (const spec of EQUIPMENT_KINDS) {
    for (const answers of ANSWER_VARIANTS) {
      for (const ctx of [context(), context({ done: DONE, property: { kind: 'etw', state: 'HB' }, unitCount: null })]) {
        for (const d of dutiesOf(equipment(spec.kind, { answers, installedOn: '2015-05' }), ctx)) {
          if (d.lawParam === null) { assert.equal(d.rank, 'info', d.id); continue }
          const rank = rankOf(d.lawParam)
          assert.ok(rank, `${d.id}: ${d.lawParam} fehlt im Register`)
          if (d.rank === 'due' || d.rank === 'dutyNoInterval') assert.equal(rank, 'law', d.id)
          if (d.rank === 'recommended') assert.notEqual(rank, 'law', d.id)
          if (d.nextDue !== null) assert.match(d.nextDue, /^\d{4}-\d{2}-\d{2}$/, d.id)
          if (d.nextDue !== null && d.latestDue !== null) assert.ok(d.nextDue <= d.latestDue, d.id)
        }
      }
    }
  }
})

test('Invariante: jede Kennung ist `Gerät:Pflicht`, und die Pflichten einer Art hängen nicht an den Antworten', () => {
  for (const spec of EQUIPMENT_KINDS) {
    const ids = (answers: EquipmentAnswers, ctx: DutyContext) => dutiesOf(equipment(spec.kind, { answers }), ctx).map((d) => d.id)
    const first = ids({}, context())
    assert.deepEqual(first, spec.duties.map((k) => `e1:${k}`), spec.kind)
    for (const answers of ANSWER_VARIANTS) assert.deepEqual(ids(answers, context({ done: DONE })), first, spec.kind)
    for (const d of dutiesOf(equipment(spec.kind), context())) assert.equal(d.equipmentId, 'e1')
  }
})

// ---------- Katalog ----------

test('Katalog: jede Art einmal, unbekannte Art als Sonstiges, jede Pflicht mit Register-Parameter und Kostenart aus der Liste', async () => {
  const { CATEGORIES } = await import('../../shared/categories.ts')
  const kinds: readonly EquipmentKind[] = ['smokeAlarm', 'heating', 'gasHeater', 'heatPump', 'stove', 'hotWater', 'drinkingWater', 'elevator', 'oilTank', 'backflow', 'liftingStation', 'playground', 'extinguisher', 'lightning', 'electrical', 'gasPipe', 'garageVentilation', 'gutter', 'tree', 'bathroom', 'windows', 'doors', 'kitchen', 'flooring', 'roof', 'facade', 'energyCertificate', 'other']
  assert.deepEqual([...EQUIPMENT_KINDS.map((k) => k.kind)].sort(), [...kinds].sort())
  assert.equal(EQUIPMENT_KINDS[0]?.kind, 'smokeAlarm')
  assert.equal(kindSpec('zeppelin').kind, 'other')
  const ids = new Set(LAW_PARAMS.map((p) => p.id))
  for (const [key, spec] of Object.entries(DUTY_SPECS)) {
    if (spec.lawParam !== null) assert.ok(ids.has(spec.lawParam), `${key}: ${spec.lawParam}`)
    if (spec.costCategory !== null) assert.ok(CATEGORIES.includes(spec.costCategory), `${key}: ${spec.costCategory}`)
    assert.ok(spec.title.trim(), key)
  }
  for (const k of EQUIPMENT_KINDS) for (const key of k.duties) assert.ok(Object.hasOwn(DUTY_SPECS, key), `${k.kind}: ${key}`)
  // Arten ohne Prüfung (Entwurf 4.2)
  for (const kind of ['bathroom', 'windows', 'doors', 'kitchen', 'flooring', 'roof', 'facade', 'energyCertificate'] as const) assert.deepEqual(kindSpec(kind).duties, [], kind)
})

// ---------- Praxisrunde A: keine rote Wand nach dem Anlegen ----------

test('Erstmessung: Einbau vor mehr als einem Jahr ohne Eintrag gilt als vermutlich erledigt (Auslegung); ohne Tag wie bisher', () => {
  const today = '2026-12-05'
  const old = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2012' }, { today }), 'heating.firstMeasurement')
  assert.equal(old.applies, 'no')
  assert.match(old.note ?? '', /vermutlich/)
  assert.match(old.note ?? '', /Auslegung/)
  assert.equal(old.nextDue, null)
  // Ohne Tag (Prüfung des eigenen Abstands, ältere Aufrufer) bleibt die Rechnung, wie sie war.
  assert.equal(duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2012' }), 'heating.firstMeasurement').applies, 'yes')
  // Binnen eines Jahres zählt die Frist weiter.
  const fresh = duty(of('heating', { fuel: 'gas', nominalKw4Plus: true }, { installedOn: '2026-01-10' }, { today }), 'heating.firstMeasurement')
  assert.equal(fresh.applies, 'yes')
  assert.equal(fresh.nextDue, '2026-02-07')
})

test('wiederkehrende Prüfung ohne eingetragenes letztes Datum: `lastDoneMissing`, mit Datum nicht', () => {
  const missing = duty(of('smokeAlarm', {}, { installedOn: '2017' }), 'smokeAlarm.inspection')
  assert.equal(missing.lastDoneMissing, true)
  const known = duty(of('smokeAlarm', {}, { installedOn: '2017' }, { done: { 'smokeAlarm.inspection': { on: '2026-03-01' } } }), 'smokeAlarm.inspection')
  assert.equal(known.lastDoneMissing, false)
  // Einmalige und rein informative Pflichten kennen kein „letztes Datum“.
  assert.equal(duty(of('smokeAlarm', {}, { installedOn: '2017' }), 'smokeAlarm.replacement').lastDoneMissing, false)
  assert.equal(duty(of('smokeAlarm', {}, { installedOn: '2017' }), 'smokeAlarm.law').lastDoneMissing, false)
  // Ein Termin laut Bescheid ist ein Datum, kein fehlendes.
  assert.equal(duty(of('smokeAlarm', {}, { installedOn: '2017' }, { settings: { 'smokeAlarm.inspection': { dueOverride: '2027-01-31' } } }), 'smokeAlarm.inspection').lastDoneMissing, false)
})

// Praxisrunde A: „Bad/Sanitär“, „Küche“ und „Feuerstätte/Ofen“ als Arten; keine neuen Pflichten, die Feuerstätte nur mit
// Kehren und Feuerstättenschau aus dem Register.
test('Arten Bad/Sanitär, Küche, Feuerstätte/Ofen ohne neue Pflichten', () => {
  assert.equal(kindSpec('bathroom').label, 'Bad/Sanitär')
  assert.equal(kindSpec('kitchen').label, 'Küche')
  assert.equal(kindSpec('stove').label, 'Feuerstätte/Ofen')
  assert.deepEqual(kindSpec('bathroom').duties, [])
  assert.deepEqual(kindSpec('kitchen').duties, [])
  assert.deepEqual(kindSpec('stove').duties, ['stove.chimney', 'stove.inspection'])
  for (const k of ['bathroom', 'kitchen', 'stove'] as const) assert.ok(kindSpec(k).label.length <= 30)
})

test('Dativ der neuen Beschriftungen bleibt richtig', () => {
  assert.equal(deviceDative('stove'), 'Feuerstätten/Öfen')
  assert.equal(deviceDative('bathroom'), 'Bädern')
})

// Durchsicht M2: Ein Termin, der aus einer anderen eingetragenen Prüfung folgt, ist nicht „ohne Datum“. Die Zwischenprüfung
// des Aufzugs rechnet von der Hauptprüfung; ist sie überfällig, steht sie nicht ruhig unter „Datum fehlt“.
test('Aufzug: Zwischenprüfung aus der eingetragenen Hauptprüfung ist nicht lastDoneMissing', () => {
  const d = duty(of('elevator', {}, { installedOn: '2010' }, { done: { 'elevator.main': { on: '2025-06-15' } }, today: '2026-12-05' }), 'elevator.interim')
  assert.equal(d.lastDoneMissing, false)
  assert.ok(d.nextDue !== null && d.nextDue < '2026-12-05', `Termin ${d.nextDue} sollte vorbei sein`)
  // Ohne jede eingetragene Prüfung bleibt es „Datum fehlt“.
  assert.equal(duty(of('elevator', {}, { installedOn: '2010' }, { today: '2026-12-05' }), 'elevator.interim').lastDoneMissing, true)
})
