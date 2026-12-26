// Grenzfälle der Datumsrechnung im Rechenkern (#1340, #1343): je ein gebauter Fall zu einer Stelle, an der ein kleiner
// Fehler (ein Tag oder Monat daneben, Vergleich mit statt ohne Gleichheit, vertauschte Bedingung) bisher von keinem
// Test und keinem Vergleichslauf bemerkt wurde. Gefunden mit scripts/kern-fangquote.mjs; die Liste der Stellen und was
// gleichwertig ist, steht in den Notizen zum Umbau.
//
// Jeder Fall ist fachlich gemeint: Eingaben, die ein Bestand tragen kann, und der Wert, der danach herauskommen muss.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LandlordVatStep, TenancyVatStep } from '../../shared/types.ts'
import { dayNumber, readableOr } from '../../shared/time/day.ts'
import { tenancyRentedWithin, usageSpans, type UsageUnit } from '../../shared/unitUsage.ts'
import { statusChangeTouches } from '../../shared/vat.ts'

// ---------- Umsatzsteuer: Berührt ein Wechsel des Status ein Mietverhältnis? (shared/vat.ts) ----------

const opted = (from: string): TenancyVatStep => ({ from, treatment: 'opted', onTop: 'yes', optedAreaM2: null, endReason: null, consentOn: null })
const regular = (from: string): LandlordVatStep => ({ from, status: 'regular' })
const small = (from: string): LandlordVatStep => ({ from, status: 'smallBusiness' })

test('Statuswechsel der Umsatzsteuer: geprüft wird bis zum letzten Stichtag, nicht nur der erste Monat der Staffel', () => {
  // Option seit Januar 2024, der Vermieter wird erst zum 01.06.2025 Kleinunternehmer: Das berührt das Mietverhältnis.
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: null }, [regular('2020-01-01')], [regular('2020-01-01'), small('2025-06-01')]), true)
  // Ohne `end` (läuft weiter) dasselbe.
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')] }, [regular('2020-01-01')], [regular('2020-01-01'), small('2025-06-01')]), true)
})

test('Statuswechsel der Umsatzsteuer: Ein Stichtag mitten im Monat gilt am Ersten des Folgemonats', () => {
  // Wechsel zum 15.06.2025: Am 01.06. gilt noch der alte Status, am 01.07. der neue. Der Juli wird mitgeprüft.
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: null }, [regular('2020-01-01')], [regular('2020-01-01'), small('2025-06-15')]), true)
})

test('Statuswechsel der Umsatzsteuer: Der Monat des Auszugs zählt mit, die Zeit danach nicht', () => {
  const before = [regular('2020-01-01')]
  const after = [regular('2020-01-01'), small('2025-06-01')]
  // Auszug zum 30.06.2025: Im Juni gilt schon der neue Status.
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: '2025-06-30' }, before, after), true)
  // Auszug zum 31.05.2025: Der Wechsel liegt nach dem Mietverhältnis.
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: '2025-05-31' }, before, after), false)
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: '2025-03-31' }, before, after), false)
})

test('Statuswechsel der Umsatzsteuer: Jeder Monat wird geprüft, auch ein einzelner abweichender', () => {
  // Nur im Februar 2024 gälte ein anderer Status (Kleinunternehmer zum 01.02., zurück zum 01.03.).
  const after = [regular('2020-01-01'), small('2024-02-01'), regular('2024-03-01')]
  assert.equal(statusChangeTouches({ vat: [opted('2024-01')], end: null }, [regular('2020-01-01')], after), true)
  // Derselbe Monat in einer steuerfreien Zeit der Staffel berührt nichts.
  const exemptInFebruary: TenancyVatStep[] = [opted('2024-01'), { from: '2024-02', treatment: 'exempt', onTop: 'no', optedAreaM2: null, endReason: null, consentOn: null }, opted('2024-03')]
  assert.equal(statusChangeTouches({ vat: exemptInFebruary, end: null }, [regular('2020-01-01')], after), false)
})

// ---------- Zeitlogik: nur der unlesbare Tag ergibt „nichts“ (shared/time/day.ts) ----------

test('readableOr fängt nur den unlesbaren Tag; jeder andere Fehler geht weiter', () => {
  assert.equal(readableOr(() => dayNumber('2025-13-01'), -1), -1)
  // Ein Tag, den es im Monat nicht gibt, rollt in den Folgemonat (#1374) und ist kein unlesbarer Tag.
  assert.equal(readableOr(() => dayNumber('2025-02-30'), -1), dayNumber('2025-03-02'))
  assert.equal(readableOr(() => dayNumber('2025-04-31'), -1), dayNumber('2025-05-01'))
  assert.equal(readableOr(() => dayNumber('2025-03'), -1), -1)
  assert.equal(readableOr(() => dayNumber('2025-03-01') - dayNumber('2025-02-28'), -1), 1)
  // Ein Programmfehler in der Rechnung darf nicht als „nichts“ durchgehen.
  assert.throws(() => readableOr(() => { throw new TypeError('kein Datumsfehler') }, -1), TypeError)
})

// ---------- Nutzung einer Wohnung (shared/unitUsage.ts) ----------

const rented: UsageUnit = { participates: true, selfUsed: false, usageChanges: [] }

test('Zählt ein Mietverhältnis für die Kosten? Mit krummem Einzug oder Auszug nein, ohne zu werfen', () => {
  assert.equal(tenancyRentedWithin(rented, { start: '2025-01-01', end: null }, '2025-01-01', '2025-12-31'), true)
  // Die Oberfläche fragt mit dem gespeicherten Bestand: Ein Monat statt eines Tages, ein Tag, den es nicht gibt.
  assert.equal(tenancyRentedWithin(rented, { start: '2025-03', end: null }, '2025-01-01', '2025-12-31'), false)
  assert.equal(tenancyRentedWithin(rented, { start: '2025-02-30', end: null }, '2025-01-01', '2025-12-31'), false)
  assert.equal(tenancyRentedWithin(rented, { start: '2025-01-01', end: '2025-06-31' }, '2025-01-01', '2025-12-31'), false)
})

test('Nutzungsabschnitte: ein einzelner Tag ist ein Abschnitt mit einem Tag und der Nutzung dieses Tages', () => {
  const changing: UsageUnit = { participates: true, selfUsed: false, usageChanges: [{ from: '2025-06-01', usage: 'eigen' }] }
  assert.deepEqual(usageSpans(changing, '2025-05-31', '2025-05-31'), [{ from: '2025-05-31', to: '2025-05-31', usage: 'vermietet', days: 1 }])
  assert.deepEqual(usageSpans(changing, '2025-06-01', '2025-06-01'), [{ from: '2025-06-01', to: '2025-06-01', usage: 'eigen', days: 1 }])
  // Ende vor Beginn: ein Abschnitt ohne Tag.
  assert.deepEqual(usageSpans(changing, '2025-06-02', '2025-06-01'), [{ from: '2025-06-02', to: '2025-06-01', usage: 'eigen', days: 0 }])
})
