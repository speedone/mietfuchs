// Belegbuchung im Abrechnungszeitraum des Objekts (#208).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { bookingPeriod, bookingTaxYear, chosenOtherPeriod, invoiceDayOfAssessment, otherPeriodReason, periodForYear } from '../../shared/assessment.ts'
import { CALENDAR_RULES, periodKey, periodOfService, periodsBetween, periodStartingIn, startYearOf } from '../../shared/period.ts'
import type { BillingPeriod, CostItem, LineDecision, PeriodKey, PeriodRules, StoredAssessment } from '../../shared/types.ts'
import { rngOf } from '../testing/revertFlows.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, orphanPeriodKeys } from '../src/db/repository.ts'
import { closedSettlements, heatingPlants, periodChanges as periodChangesTable, properties } from '../src/db/schema.ts'
import { createHeatingPlant } from '../src/db/heating.ts'
import { readStock } from '../src/db/read.ts'
import { followInvoiceDate, placeAssessment, saveAssessment, uploadLinks } from '../src/db/assessments.ts'
import { bookAssessment, previewBooking, viewAssessment } from '../src/db/booking.ts'

const MAI: PeriodRules = { startMonth: 5, changes: [] }

test('Zielzeitraum: Kalenderobjekt wie bisher, Mai bis April nach dem gewählten oder der größten Überschneidung', () => {
  assert.equal(bookingPeriod(CALENDAR_RULES, { year: 2025, requestedPeriod: periodKey('2024-01') }).key, '2025-01', 'gewählt war 2024, gebucht wird ins Jahr des Belegs')
  assert.equal(bookingPeriod(CALENDAR_RULES, { year: 2025, requestedPeriod: null }).key, '2025-01')
  assert.equal(periodForYear(MAI, 2025).key, '2025-05', 'Mai bis Dezember 2025 sind 245 Tage, Januar bis April 120')
  assert.equal(bookingPeriod(MAI, { year: 2025, requestedPeriod: periodKey('2024-05') }).key, '2024-05', 'der gewählte berührt 2025')
  assert.equal(bookingPeriod(MAI, { year: 2025, requestedPeriod: periodKey('2023-05') }).key, '2025-05', 'der gewählte berührt 2025 nicht')
  assert.equal(periodForYear({ startMonth: 9, changes: [] }, 2025).key, '2024-09', 'September bis August: Januar bis August 2025 überwiegt')
})

// #983: Der Leistungszeitraum des Belegs entscheidet, wenn er ganz in einem Zeitraum liegt; die Auswahl der Seitenleiste
// und die größte Überschneidung des Jahres nur, wenn er fehlt, über mehrere reicht oder das Jahr von Hand geändert wurde.
const RUMPF: PeriodRules = { startMonth: 8, changes: ['2027-01'] }

test('Zielzeitraum (#983): nach dem Leistungszeitraum, auch gegen die Auswahl und die größte Überschneidung', () => {
  const november = { year: 2026, serviceFrom: '2026-11-01', serviceTo: '2026-11-30' }
  assert.equal(bookingPeriod(RUMPF, { ...november, requestedPeriod: periodKey('2025-08') }).key, '2026-08', 'gewählt war 2025/2026, die Leistung liegt im Rumpf')
  assert.equal(bookingPeriod(RUMPF, { ...november, requestedPeriod: null }).key, '2026-08', 'ohne Wahl: nicht die größte Überschneidung des Jahres')
  assert.equal(bookingPeriod(MAI, { year: 2025, serviceFrom: '2025-02-01', serviceTo: '2025-02-28', requestedPeriod: periodKey('2025-05') }).key, '2024-05')
  // Ohne Leistungszeitraum, über zwei Zeiträume oder mit von Hand geändertem Jahr gilt die Regel von vorher.
  assert.equal(bookingPeriod(RUMPF, { year: 2026, serviceFrom: null, serviceTo: null, requestedPeriod: periodKey('2025-08') }).key, '2025-08')
  assert.equal(bookingPeriod(RUMPF, { year: 2026, serviceFrom: '2026-07-01', serviceTo: '2026-08-31', requestedPeriod: periodKey('2025-08') }).key, '2025-08', 'über zwei Zeiträume')
  assert.equal(bookingPeriod(RUMPF, { year: 2025, serviceFrom: '2026-11-01', serviceTo: '2026-11-30', requestedPeriod: null }).key, periodForYear(RUMPF, 2025).key, 'Jahr von Hand auf 2025 gesetzt')
  // Das Kalenderobjekt bucht wie bisher ins Jahr des Belegs.
  assert.equal(bookingPeriod(CALENDAR_RULES, { year: 2026, serviceFrom: '2026-03-01', serviceTo: '2026-05-31', requestedPeriod: periodKey('2025-01') }).key, '2026-01')
})

// #985: Ohne Leistungszeitraum steht an der Auswertung das Rechnungsdatum. Vorher wurde es nur als Jahr gelesen: Berührte
// der gewählte Zeitraum das Jahr, wurde grün dorthin gebucht, auch wenn die Rechnung nach seinem Ende datiert; berührte er
// es nicht, kam die größte Überschneidung des Jahres, nicht der Zeitraum mit dem Rechnungsdatum.
const JULI: PeriodRules = { startMonth: 7, changes: [] }
const OKTOBER: PeriodRules = { startMonth: 10, changes: [] }
type Draft = Pick<StoredAssessment, 'year' | 'requestedYear' | 'requestedPeriod' | 'invoiceDate' | 'serviceFrom' | 'serviceTo'>
const draft = (d: Partial<Draft> & Pick<Draft, 'year'>): Draft =>
  ({ requestedYear: null, requestedPeriod: null, invoiceDate: null, serviceFrom: null, serviceTo: null, ...d })

test('Zielzeitraum (#985): ohne Leistungszeitraum nach dem Rechnungsdatum, nicht nach dem Jahr', () => {
  const maerz = draft({ year: 2026, invoiceDate: '2026-03-15' })
  assert.equal(invoiceDayOfAssessment(maerz), '2026-03-15')
  assert.equal(bookingPeriod(JULI, draft({ ...maerz, requestedPeriod: periodKey('2023-07') })).key, '2025-07', 'gewählter berührt 2026 nicht: der Zeitraum mit dem Datum, nicht die größte Überschneidung')
  assert.equal(bookingPeriod(JULI, maerz).key, '2025-07', 'ohne Wahl ebenso')
  assert.equal(bookingPeriod(JULI, draft({ ...maerz, requestedYear: 2026, requestedPeriod: periodKey('2026-07') })).key, '2025-07', 'gewählter berührt 2026, das Datum liegt davor')
  assert.equal(bookingPeriod(JULI, draft({ ...maerz, requestedYear: 2025, requestedPeriod: periodKey('2025-07') })).key, '2025-07', 'gewählter enthält das Datum')
  const november = draft({ year: 2026, invoiceDate: '2026-11-15', requestedYear: 2025, requestedPeriod: periodKey('2025-10') })
  assert.equal(bookingPeriod(OKTOBER, november).key, '2026-10', 'die Rechnung datiert nach dem Ende des gewählten Zeitraums')
  // Ein von Hand geändertes Jahr gewinnt: Dann zählt das Datum nicht.
  assert.equal(invoiceDayOfAssessment(draft({ ...november, year: 2025 })), null)
  assert.equal(bookingPeriod(OKTOBER, draft({ ...november, year: 2025 })).key, '2025-10')
  // Mit Leistungszeitraum entscheidet er (#983), über zwei Zeiträume gilt die Regel von vorher (siehe Durchsicht, Nicht behoben 1).
  assert.equal(invoiceDayOfAssessment(draft({ ...november, serviceFrom: '2026-01-01', serviceTo: '2026-12-31' })), null)
  // Das Kalenderobjekt bucht wie bisher ins Jahr des Belegs.
  assert.equal(bookingPeriod(CALENDAR_RULES, draft({ ...maerz, requestedYear: 2025, requestedPeriod: periodKey('2025-01') })).key, '2026-01')
  assert.equal(bookingPeriod(CALENDAR_RULES, draft({ ...maerz, requestedYear: 2026, requestedPeriod: periodKey('2026-01') })).key, '2026-01')
})

test('Ampel (#985): Rechnungsdatum außerhalb des gewählten Zeitraums ist gelb und sagt, wohin gebucht wird', () => {
  const november = draft({ year: 2026, invoiceDate: '2026-11-15', requestedYear: 2025, requestedPeriod: periodKey('2025-10') })
  const target = bookingPeriod(OKTOBER, november)
  assert.equal(otherPeriodReason(OKTOBER, november, target),
    'Rechnungsdatum 15.11.2026 liegt in 2026/2027, gewählt war 2025/2026 - gebucht wird in 2026/2027; sonst das Jahr der Buchung auf 2025 ändern; mit einer Position in 2025/2026 verknüpft, wird der ganze Beleg dort gebucht')
  const maerz = draft({ year: 2026, invoiceDate: '2026-03-15', requestedYear: 2026, requestedPeriod: periodKey('2026-07') })
  assert.equal(otherPeriodReason(JULI, maerz, bookingPeriod(JULI, maerz)),
    'Rechnungsdatum 15.03.2026 liegt in 2025/2026, gewählt war 2026/2027 - gebucht wird in 2025/2026; sonst verwerfen und unter Kosten in 2026/2027 erfassen; mit einer Position in 2026/2027 verknüpft, wird der ganze Beleg dort gebucht')
  const passt = draft({ year: 2026, invoiceDate: '2026-11-15', requestedYear: 2026, requestedPeriod: periodKey('2026-10') })
  assert.equal(otherPeriodReason(OKTOBER, passt, bookingPeriod(OKTOBER, passt)), null)
  // Kalenderobjekt: der Satz wie bisher.
  const kalender = draft({ year: 2026, invoiceDate: '2026-03-15', requestedYear: 2025, requestedPeriod: periodKey('2025-01') })
  assert.equal(otherPeriodReason(CALENDAR_RULES, kalender, bookingPeriod(CALENDAR_RULES, kalender)),
    'Beleg aus 2026, gewählt war 2025 - gebucht wird in 2026; sonst das Jahr der Buchung ändern')
})

// #1028: Liest die Auswertung nur einen Leistungsbeginn, wird er mitgeführt (`serviceStart`). Die Leistung beginnt an
// diesem Tag; wie weit sie reicht, ist unbekannt. Stimmen die Zeiträume von Beginn und Rechnungsdatum überein (oder fehlt
// das Datum), entscheidet der Beginn wie sonst das Rechnungsdatum. Weichen sie ab (Durchsicht S1, S2), bucht Mietfuchs in
// den gewählten Zeitraum, wenn einer der beiden Tage darin liegt, sonst in den des Beginns, und die Ampel ist gelb.
const startPeriodOf = (rules: PeriodRules, day: string) => periodsBetween(rules, day, day)[0]?.key ?? assert.fail(`kein Zeitraum für ${day}`)
test('Zielzeitraum (#1028): ein Leistungsbeginn ohne Ende, allein oder neben dem Rechnungsdatum', () => {
  const juni = { ...draft({ year: 2026, invoiceDate: null, requestedYear: 2026, requestedPeriod: periodKey('2026-07') }), serviceStart: '2026-06-01' }
  assert.equal(bookingPeriod(JULI, juni).key, '2025-07', 'ohne Rechnungsdatum der Zeitraum des Beginns')
  assert.equal(otherPeriodReason(JULI, juni, bookingPeriod(JULI, juni)),
    'Leistungsbeginn 01.06.2026 liegt in 2025/2026, gewählt war 2026/2027 - gebucht wird in 2025/2026; sonst verwerfen und unter Kosten in 2026/2027 erfassen; mit einer Position in 2026/2027 verknüpft, wird der ganze Beleg dort gebucht')
  const imGewaehlten = { ...juni, requestedYear: 2025, requestedPeriod: periodKey('2025-07') }
  assert.equal(bookingPeriod(JULI, imGewaehlten).key, '2025-07')
  assert.equal(otherPeriodReason(JULI, imGewaehlten, bookingPeriod(JULI, imGewaehlten)), null)
  // Beginn und Rechnungsdatum im selben Zeitraum: wie bisher grün
  const gleich = { ...imGewaehlten, invoiceDate: '2026-06-20' }
  assert.equal(otherPeriodReason(JULI, gleich, bookingPeriod(JULI, gleich)), null)
  // S1: Beginn im gewählten, Rechnung im nächsten: der gewählte, aber gelb
  const s1 = { ...imGewaehlten, invoiceDate: '2026-08-10' }
  assert.equal(bookingPeriod(JULI, s1).key, '2025-07')
  assert.equal(otherPeriodReason(JULI, s1, bookingPeriod(JULI, s1)),
    'Leistungsbeginn 01.06.2026 liegt in 2025/2026, Rechnungsdatum 10.08.2026 in 2026/2027 - gebucht wird in 2025/2026; sonst verwerfen und unter Kosten im Zeitraum der Leistung erfassen')
  // S2: Jahresrechnung März bis Februar, Ende nicht gelesen, Rhythmus Mai bis April: die Rechnung liegt im gewählten
  const s2 = { ...draft({ year: 2025, invoiceDate: '2026-03-15', requestedYear: 2025, requestedPeriod: periodKey('2025-05') }), serviceStart: '2025-03-01' }
  assert.equal(bookingPeriod(MAI, s2).key, '2025-05', 'nicht in 2024/2025, wohin nur zwei Monate gehören')
  assert.match(otherPeriodReason(MAI, s2, bookingPeriod(MAI, s2)) ?? '', /^Leistungsbeginn 01\.03\.2025 liegt in 2024\/2025, Rechnungsdatum 15\.03\.2026 in 2025\/2026/)
  // Keiner der beiden Tage im gewählten: der Zeitraum des Beginns, gelb
  const keiner = { ...s2, requestedPeriod: periodKey('2023-05') }
  assert.equal(bookingPeriod(MAI, keiner).key, '2024-05')
  assert.notEqual(otherPeriodReason(MAI, keiner, bookingPeriod(MAI, keiner)), null)
  // Ein von Hand geändertes Jahr gewinnt: Der Beginn zählt dann nicht, wie das Rechnungsdatum.
  assert.equal(bookingPeriod(JULI, { ...juni, year: 2027, requestedPeriod: periodKey('2027-07') }).key, '2027-07')
  // Ein ganzer Leistungszeitraum geht vor (beide Angaben kommen nie zusammen, die Regel sagt es trotzdem).
  assert.equal(bookingPeriod(JULI, { ...juni, serviceFrom: '2026-08-01', serviceTo: '2026-08-31' }).key, '2026-07')
  // Ohne Beginn wie bisher nach dem Rechnungsdatum
  assert.equal(bookingPeriod(JULI, { ...s1, serviceStart: null }).key, '2026-07')
  // Kalenderobjekt: das Jahr des Beginns, wie bisher das Jahr des Belegs, ohne neuen gelben Satz
  const kalender = { ...s2, requestedPeriod: periodKey('2025-01') }
  assert.equal(bookingPeriod(CALENDAR_RULES, kalender).key, '2025-01')
  assert.equal(otherPeriodReason(CALENDAR_RULES, kalender, bookingPeriod(CALENDAR_RULES, kalender)), null)
})

// Durchsicht S3: zufällige Rhythmen mit Rumpf, fester Startwert. Erwartung aus der Liste der Zeiträume, nicht aus den
// geprüften Funktionen: Ziel nach der Regel oben, gelb genau dann, wenn der gewählte übergangen wird oder Beginn und
// Rechnungsdatum in verschiedenen Zeiträumen liegen (nicht beim Kalenderobjekt).
test('Invariante (#1028): Leistungsbeginn und Rechnungsdatum über zufällige Rhythmen', () => {
  const rng = rngOf(1028)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)] ?? assert.fail('leere Auswahl')
  const pad = (n: number): string => String(n).padStart(2, '0')
  for (let run = 0; run < 400; run++) {
    const rules: PeriodRules = pick([CALENDAR_RULES, MAI, JULI, OKTOBER, RUMPF, { startMonth: 4, changes: ['2026-10'] }])
    const year = pick([2025, 2026])
    const start = `${year}-${pad(1 + Math.floor(rng() * 12))}-${pad(1 + Math.floor(rng() * 28))}`
    const invoiceDate = rng() < 0.25 ? null : `${pick([year, year + 1])}-${pad(1 + Math.floor(rng() * 12))}-${pad(1 + Math.floor(rng() * 28))}`
    const requestedPeriod = pick(periodsBetween(rules, `${year - 1}-01-01`, `${year + 1}-12-31`)).key
    const a = { ...draft({ year, invoiceDate, requestedYear: year, requestedPeriod }), serviceStart: start }
    const sp = startPeriodOf(rules, start)
    const ip = invoiceDate === null ? null : startPeriodOf(rules, invoiceDate)
    const req = periodsBetween(rules, `${year - 1}-01-01`, `${year + 1}-12-31`).find((p) => p.key === requestedPeriod) ?? assert.fail('gewählt')
    const inReq = (d: string | null) => d !== null && req.from <= d && d <= req.to
    const differ = ip !== null && ip !== sp
    const expected = inReq(start) || (differ && inReq(invoiceDate)) ? requestedPeriod : sp
    const target = bookingPeriod(rules, a)
    const calendar = rules === CALENDAR_RULES
    if (!calendar) {
      assert.equal(target.key, expected, `Lauf ${run}: ${JSON.stringify({ rules, start, invoiceDate, requestedPeriod })}`)
      assert.equal(otherPeriodReason(rules, a, target) !== null, target.key !== requestedPeriod || differ, `Ampel, Lauf ${run}`)
    } else {
      assert.equal(target.key, sp, `Kalenderobjekt: das Jahr des Beginns, Lauf ${run}`)
    }
  }
})

test('Zeitraum zu einer Jahreszahl der Oberfläche (#985): der erste, der im Jahr beginnt', () => {
  assert.equal(periodStartingIn(CALENDAR_RULES, 2026).key, '2026-01')
  assert.equal(periodStartingIn(OKTOBER, 2026).key, '2026-10', 'nicht 2025/2026, obwohl der mehr Tage in 2026 hat')
  assert.equal(periodStartingIn(RUMPF, 2026).key, '2026-08', 'der Rumpf')
  assert.equal(periodStartingIn({ startMonth: 1, changes: ['2026-08'] }, 2026).key, '2026-01', 'zwei beginnen in 2026: der erste')
})

// Zufällige Rhythmen mit Rumpf, fester Startwert: Für jede gezogene Auswertung verlangt der Test das fachlich richtige
// Ziel (Leistungszeitraum ganz in einem Zeitraum: dieser; sonst Rechnungsdatum im gewählten: der gewählte; sonst der
// Zeitraum mit dem Rechnungsdatum), die richtige Ampel (gelb genau dann, wenn ein gewählter Zeitraum übergangen wird und
// kein Leistungszeitraum entschieden hat) und zu jeder Jahreszahl den Zeitraum, der in ihr beginnt. Die Erwartung kommt
// aus der Liste der Zeiträume, nicht aus den geprüften Funktionen.
test('Invariante (#985): zufällige Rhythmen mit Rumpf, Ziel und Ampel nach dem Tag des Belegs', () => {
  const rng = rngOf(985)
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)] ?? assert.fail('leere Auswahl')
  const pad = (n: number): string => String(n).padStart(2, '0')
  const day = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(Math.min(d, 28))}`
  for (let run = 0; run < 400; run++) {
    const year = 2021 + Math.floor(rng() * 10)
    const changes = [...new Set(Array.from({ length: Math.floor(rng() * 3) }, () => `${2022 + Math.floor(rng() * 8)}-${pad(1 + Math.floor(rng() * 12))}`))]
    // Zwei Zeiträume, die im selben Jahr beginnen (Durchsicht M1): ein Wechsel mitten im Jahr der Rechnung oder davor.
    if (rng() < 0.25) changes.push(`${year - Math.floor(rng() * 2)}-${pad(2 + Math.floor(rng() * 11))}`)
    const startMonth = 1 + Math.floor(rng() * 12)
    const rules: PeriodRules = rng() < 0.15 ? CALENDAR_RULES : { startMonth, changes: [...new Set(changes)].sort() }
    const all = periodsBetween(rules, '2019-01-01', '2033-12-31')
    const home = (d: string): BillingPeriod => all.find((p) => p.from <= d && d <= p.to) ?? assert.fail(`kein Zeitraum zu ${d}`)
    const startingIn = (y: number): BillingPeriod => all.find((p) => p.from.startsWith(`${y}-`)) ?? assert.fail(`keiner beginnt in ${y}`)
    assert.equal(periodStartingIn(rules, year).key, startingIn(year).key, `Lauf ${run}: ${JSON.stringify(rules)} ${year}`)
    // Ohne Rechnungsdatum (K2) oder mit einem von Hand geänderten Jahr: Dann zählt das Datum nicht.
    const withDate = rng() >= 0.15
    const invoiceDate = withDate ? day(year, 1 + Math.floor(rng() * 12), 1 + Math.floor(rng() * 28)) : null
    const handYear = rng() < 0.15 ? year + (rng() < 0.5 ? -1 : 1) : null
    const chosen = pick(all.filter((p) => Math.abs(Number(p.from.slice(0, 4)) - year) <= 1))
    const withService = rng() < 0.3
    const serviceFrom = withService ? day(Number(chosen.from.slice(0, 4)) + (rng() < 0.5 ? 0 : 1), 1 + Math.floor(rng() * 12), 1) : null
    const serviceTo = serviceFrom ? day(Number(serviceFrom.slice(0, 4)), Number(serviceFrom.slice(5, 7)), 28) : null
    const a = draft({ year: serviceFrom ? Number(serviceFrom.slice(0, 4)) : handYear ?? year, invoiceDate, serviceFrom, serviceTo, requestedYear: Number(chosen.from.slice(0, 4)), requestedPeriod: chosen.key })
    const where = `Lauf ${run}: ${JSON.stringify(rules)}, gewählt ${chosen.key}, Rechnung ${invoiceDate ?? '-'}, Jahr ${a.year}, Leistung ${serviceFrom ?? '-'}`
    const target = bookingPeriod(rules, a)
    // Eine schon gebuchte Zeile bindet das Ziel (Durchsicht S3), gleich was Datum und Wahl sagen.
    const booked = pick(all)
    assert.equal(bookingPeriod(rules, { ...a, bookedPeriod: booked.key }).key, booked.key, where)
    if (serviceFrom && serviceTo) {
      // Ein Monat liegt immer ganz in einem Zeitraum.
      assert.equal(target.key, home(serviceFrom).key, where)
      continue
    }
    const jahr = { from: `${a.year}-01-01`, to: `${a.year}-12-31` }
    const touches = chosen.from <= jahr.to && chosen.to >= jahr.from
    const dated = invoiceDate !== null && handYear === null
    const goesToChosen = dated ? chosen.from <= invoiceDate && invoiceDate <= chosen.to : touches
    if (dated) assert.equal(target.key, goesToChosen ? chosen.key : home(invoiceDate).key, where)
    else if (touches) assert.equal(target.key, chosen.key, where)
    else assert.equal(target.key, periodForYear(rules, a.year).key, where)
    const reason = otherPeriodReason(rules, a, target)
    assert.equal(reason !== null, target.key !== chosen.key, where)
    // Durchsicht S1: Der gewählte Zeitraum steht als zweites Ziel zur Wahl genau dann, wenn nur das Rechnungsdatum
    // woandershin bucht; nie beim Kalenderobjekt, nie nach einer gebuchten Zeile.
    const calendar = all.every((p) => p.from.endsWith('-01-01') && p.to.endsWith('-12-31'))
    const second = dated && !goesToChosen && !calendar
    assert.equal(chosenOtherPeriod(rules, a, target)?.key ?? null, second ? chosen.key : null, where)
    assert.equal(chosenOtherPeriod(rules, { ...a, bookedPeriod: booked.key }, bookingPeriod(rules, { ...a, bookedPeriod: booked.key })), null, where)
    // Der Weg aus dem Satz führt in den gewählten Zeitraum (Durchsicht M1): `placeAssessment` setzt das Jahr und behält
    // den gewählten Zeitraum, weil er in diesem Jahr beginnt; das Datum zählt dann nicht mehr.
    const back = /auf (\d{4}) ändern/.exec(reason ?? '')?.[1]
    if (back !== undefined) {
      assert.equal(startYearOf(chosen.key), Number(back), where)
      assert.equal(bookingPeriod(rules, { ...a, year: Number(back) }).key, chosen.key, `${where}: ${reason}`)
    }
  }
})

test('Zeitraum eines Leistungszeitraums (#983): nur ein ganz enthaltener, sonst keiner', () => {
  assert.equal(periodOfService(RUMPF, '2026-08-01', '2026-12-31')?.key, '2026-08')
  assert.equal(periodOfService(RUMPF, '2026-07-31', '2026-08-01'), null, 'über die Grenze')
  assert.equal(periodOfService(RUMPF, '2026-12-01', '2026-11-01'), null, 'Ende vor Beginn')
  assert.equal(periodOfService(RUMPF, '2026-11-31', '2026-12-31'), null, 'kein gültiges Datum')
  assert.equal(periodOfService(CALENDAR_RULES, '2025-01-01', '2025-12-31')?.key, '2025-01')
})

test('Jahr der Zahlung einer Buchung: aus dem Rechnungsdatum, auch außerhalb des Zeitraums (#1033)', () => {
  const p = periodForYear(MAI, 2025)
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: '2026-02-10' }), 2026)
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: null }), 2025)
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: '2031-01-01' }), 2031, 'eine späte Nachberechnung fließt ab, wenn sie bezahlt wird')
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: '2092-01-01' }), 2027, 'vertippt: geklemmt')
  const calendar = periodForYear(CALENDAR_RULES, 2025)
  assert.equal(bookingTaxYear(calendar, { year: 2025, invoiceDate: '2026-02-10' }), 2026)
  assert.equal(bookingTaxYear(calendar, { year: 2025, invoiceDate: '2025-02-10' }), null, 'im selben Jahr keine Angabe nötig')
  assert.equal(bookingTaxYear(calendar, { year: 2025, invoiceDate: null }), null, 'ohne Datum das Abrechnungsjahr')
})

async function withWorld(work: (opened: OpenedDatabase, uploadDir: string) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-buchung-zeitraum-'))
  const uploadDir = path.join(dataDir, 'uploads')
  fs.mkdirSync(uploadDir, { recursive: true })
  const opened = await openFreshDatabase(dataDir)
  try {
    await opened.write((db) => createEntity(db, 'units', 'u1', { propertyId: 'objekt-1', name: 'EG', areaM2: 80, participates: true }))
    await work(opened, uploadDir)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

test('Mai bis April: Die Buchung legt die Position im gewählten Zeitraum an, mit Jahr der Zahlung aus dem Rechnungsdatum', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 5 }).where(eq(properties.id, 'objekt-1')) })
    fs.writeFileSync(path.join(uploadDir, 'wasser.pdf'), '%PDF wasser')
    const r = await opened.write((db) => saveAssessment(db, {
      file: 'wasser.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-05'), vendor: 'Stadtwerke', invoiceDate: '2026-02-10',
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
      lines: [{ description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 70000, labor35aCents: null }],
    }, { id: 'a-wasser', now: '2026-10-02T00:00:00Z' }))
    const v = await opened.read((db) => viewAssessment(db, r.assessment.id, uploadDir))
    assert.deepEqual([v.targetPeriod, v.targetLabel], ['2025-05', '2025/2026'])
    const decisions: LineDecision[] = [{ idx: 0, action: 'create', fields: { description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 70000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }]
    const preview = await opened.read((db) => previewBooking(db, r.assessment.id, decisions, uploadDir))
    assert.deepEqual(preview.errors, [])
    const outcome = await opened.write((db) => bookAssessment(db, r.assessment.id, decisions, preview.token, { uploadDir, newId: () => 'neu-1' }))
    assert.equal(outcome.kind, 'done')
    const item = (await opened.read(readStock)).costItems.find((c: CostItem) => c.id === 'neu-1') ?? assert.fail('keine Position')
    assert.deepEqual([item.period, item.taxYear], ['2025-05', 2026])
  })
})

test('Das Jahr der Buchung von Hand setzen: beim Kalenderobjekt sein Kalenderzeitraum, bei Mai bis April der Zeitraum, der im Jahr beginnt', async () => {
  await withWorld(async (opened, uploadDir) => {
    fs.writeFileSync(path.join(uploadDir, 'b.pdf'), '%PDF b')
    await opened.write((db) => saveAssessment(db, {
      file: 'b.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, vendor: null, invoiceDate: null,
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, lines: [],
    }, { id: 'a-b', now: '2026-10-02T00:00:00Z' }))
    await opened.write((db) => placeAssessment(db, 'a-b', { year: 2024 }))
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-b', uploadDir))).requestedPeriod, '2024-01')
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 5 }).where(eq(properties.id, 'objekt-1')) })
    await opened.write((db) => placeAssessment(db, 'a-b', { year: 2026 }))
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-b', uploadDir))).requestedPeriod, '2026-05')
  })
})

// Nachprüfung von #222: Der gewählte Zeitraum entsteht aus dem gewählten Jahr nach den Regeln des
// Objekts. Ein fester 'JJJJ-01' wäre bei Mai bis April ein verwaister Schlüssel, und jedes spätere
// Backup lehnte das Wiederherstellen ab (`orphanPeriodKeys`).
test('Mai bis April: Eine Auswertung mit gewähltem Jahr bekommt einen Zeitraum des Objekts, kein verwaister Schlüssel', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 5 }).where(eq(properties.id, 'objekt-1')) })
    fs.writeFileSync(path.join(uploadDir, 'c.pdf'), '%PDF c')
    await opened.write((db) => saveAssessment(db, {
      file: 'c.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: null, requestedYear: 2025, vendor: null, invoiceDate: null,
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, lines: [],
    }, { id: 'a-c', now: '2026-10-02T00:00:00Z' }))
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-c', uploadDir))).requestedPeriod, '2025-05')
    // Ein mitgeschickter Zeitraum, den es für das Objekt nicht gibt, gilt nicht.
    fs.writeFileSync(path.join(uploadDir, 'd.pdf'), '%PDF d')
    await opened.write((db) => saveAssessment(db, {
      file: 'd.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: null, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), vendor: null, invoiceDate: null,
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, lines: [],
    }, { id: 'a-d', now: '2026-10-02T00:00:00Z' }))
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-d', uploadDir))).requestedPeriod, '2025-05')
    assert.deepEqual(await opened.read(orphanPeriodKeys), [])
  })
})

// #985: Das gewählte Jahr ist das Jahr, in dem der Zeitraum der Seite beginnt (`startYearOf`), nicht ein Kalenderjahr,
// dessen Zeitraum mit den meisten Tagen gewählt wäre. Bei Oktober bis September hat 2025/2026 mehr Tage in 2026 als
// 2026/2027; gewählt war aber die Seite 2026/2027. Ein mitgeschickter Zeitraum gilt, wenn er im gewählten Jahr beginnt.
test('Gewählter Zeitraum (#985): der, der im gewählten Jahr beginnt, oder der mitgeschickte dieses Jahres', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 10 }).where(eq(properties.id, 'objekt-1')) })
    const save = async (file: string, requestedYear: number, requestedPeriod?: PeriodKey) => {
      fs.writeFileSync(path.join(uploadDir, file), `%PDF ${file}`)
      await opened.write((db) => saveAssessment(db, {
        file, propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear, ...(requestedPeriod ? { requestedPeriod } : {}), vendor: null, invoiceDate: '2026-11-15',
        totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false, lines: [],
      }, { id: `a-${file}`, now: '2026-12-18T00:00:00Z' }))
      return opened.read((db) => viewAssessment(db, `a-${file}`, uploadDir))
    }
    const ohne = await save('ohne.pdf', 2026)
    assert.deepEqual([ohne.requestedPeriod, ohne.targetPeriod], ['2026-10', '2026-10'])
    const anderes = await save('anderes.pdf', 2026, periodKey('2025-10'))
    assert.equal(anderes.requestedPeriod, '2026-10', 'ein mitgeschickter Zeitraum eines anderen Jahres gilt nicht')
    await opened.write((db) => placeAssessment(db, `a-ohne.pdf`, { year: 2025 }))
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-ohne.pdf', uploadDir))).requestedPeriod, '2025-10')
    // Zwei Zeiträume beginnen in 2026 (Kalenderjahr, ab August ein neuer Rhythmus): Der mitgeschickte zweite bleibt.
    await opened.write(async (db) => {
      await db.update(properties).set({ periodStartMonth: 1 }).where(eq(properties.id, 'objekt-1'))
      await db.insert(periodChangesTable).values([{ propertyId: 'objekt-1', fromMonth: '2026-08' }])
    })
    const zweiter = await save('zweiter.pdf', 2026, periodKey('2026-08'))
    assert.deepEqual([zweiter.requestedPeriod, zweiter.targetPeriod], ['2026-08', '2026-08'])
  })
})

// Durchsicht M1 (#985): Der Satz der gelben Ampel nennt einen Weg zurück; folgt man ihm, landet die Buchung im gewählten
// Zeitraum, auch wenn zwei Zeiträume im selben Jahr beginnen. Vorher wählte das gesetzte Jahr den ersten davon (den Rumpf),
// und gebucht wurde grün dorthin.
test('Weg aus dem gelben Satz (#985, Durchsicht M1): das Jahr der Buchung ändern führt in den gewählten Zeitraum', async () => {
  const faelle: { changes: string[], chosen: string, invoiceDate: string, year: number }[] = [
    { changes: ['2025-07'], chosen: '2025-07', invoiceDate: '2026-08-10', year: 2026 },
    { changes: ['2026-08'], chosen: '2026-08', invoiceDate: '2027-09-03', year: 2027 },
  ]
  for (const [i, f] of faelle.entries()) {
    await withWorld(async (opened, uploadDir) => {
      await opened.write(async (db) => { await db.insert(periodChangesTable).values(f.changes.map((fromMonth) => ({ propertyId: 'objekt-1', fromMonth }))) })
      fs.writeFileSync(path.join(uploadDir, `w${i}.pdf`), `%PDF w${i}`)
      const chosen = periodKey(f.chosen)
      await opened.write((db) => saveAssessment(db, {
        file: `w${i}.pdf`, propertyId: 'objekt-1', year: f.year, detectedYear: f.year, requestedYear: Number(f.chosen.slice(0, 4)), requestedPeriod: chosen, vendor: 'Muster', invoiceDate: f.invoiceDate,
        totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
        lines: [{ description: 'Reinigung', category: 'Gebäudereinigung', categoryGuessed: false, amountCents: 18000, labor35aCents: null }],
      }, { id: `a-w${i}`, now: '2026-12-18T00:00:00Z' }))
      const vorher = await opened.read((db) => viewAssessment(db, `a-w${i}`, uploadDir))
      assert.equal(vorher.requestedPeriod, f.chosen)
      assert.notEqual(vorher.targetPeriod, f.chosen, 'das Datum liegt nach dem gewählten Zeitraum')
      const satz = vorher.lines[0]?.suggestion?.reasons.find((r) => r.startsWith('Rechnungsdatum')) ?? assert.fail('kein Satz')
      const back = Number(/auf (\d{4}) ändern/.exec(satz)?.[1] ?? assert.fail(satz))
      assert.equal(await opened.write((db) => placeAssessment(db, `a-w${i}`, { year: back })), 'ok')
      const nachher = await opened.read((db) => viewAssessment(db, `a-w${i}`, uploadDir))
      assert.deepEqual([nachher.requestedPeriod, nachher.targetPeriod], [f.chosen, f.chosen], satz)
      // Dasselbe Objekt noch einmal gesetzt (Ordner, Eingang) ändert den gewählten Zeitraum nicht.
      assert.equal(await opened.write((db) => placeAssessment(db, `a-w${i}`, { propertyId: 'objekt-1' })), 'ok')
      assert.equal((await opened.read((db) => viewAssessment(db, `a-w${i}`, uploadDir))).requestedPeriod, f.chosen)
    })
  }
})

// Durchsicht S3 (#985): Ist eine Zeile gebucht, bleibt das Ziel der übrigen beim gebuchten Zeitraum, auch wenn das
// Rechnungsdatum danach geändert wird (am Beleg oder durch eine erneute Auswertung). Sonst stünde ein Beleg in zwei
// Zeiträumen, wie es `placeAssessment` beim Jahr verhindert.
test('Gebundenes Ziel (#985, Durchsicht S3): nach einer gebuchten Zeile verschiebt ein neues Rechnungsdatum die übrigen nicht', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 10 }).where(eq(properties.id, 'objekt-1')) })
    fs.writeFileSync(path.join(uploadDir, 'zwei.pdf'), '%PDF zwei')
    const input = {
      file: 'zwei.pdf', propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear: 2025, requestedPeriod: periodKey('2025-10'), vendor: 'Stadtwerke', invoiceDate: '2026-03-10',
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
      lines: [
        { description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 70000, labor35aCents: null },
        { description: 'Straßenreinigung', category: 'Straßenreinigung', categoryGuessed: false, amountCents: 9000, labor35aCents: null },
      ],
    }
    await opened.write((db) => saveAssessment(db, input, { id: 'a-zwei', now: '2026-12-18T00:00:00Z' }))
    const decisions: LineDecision[] = [{ idx: 0, action: 'create', fields: { description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 70000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }]
    const preview = await opened.read((db) => previewBooking(db, 'a-zwei', decisions, uploadDir))
    assert.equal((await opened.write((db) => bookAssessment(db, 'a-zwei', decisions, preview.token, { uploadDir, newId: () => 'wasser' }))).kind, 'done')
    await opened.write((db) => followInvoiceDate(db, 'a-zwei', '2026-11-10'))
    const nachDatum = await opened.read((db) => viewAssessment(db, 'a-zwei', uploadDir))
    assert.equal(nachDatum.targetPeriod, '2025-10', 'das Datum am Beleg verschiebt die offene Zeile nicht')
    assert.equal(nachDatum.invoiceDate, '2026-11-10', 'das Datum selbst gilt')
    await opened.write((db) => saveAssessment(db, { ...input, invoiceDate: '2026-12-01' }, { id: 'a-zwei', now: '2026-12-19T00:00:00Z' }))
    const neu = await opened.read((db) => viewAssessment(db, 'a-zwei', uploadDir))
    assert.equal(neu.targetPeriod, '2025-10', 'eine erneute Auswertung ebenso')
    const offen = neu.lines.find((l) => l.state === 'open') ?? assert.fail('keine offene Zeile')
    const rest: LineDecision[] = [{ idx: offen.idx, action: 'create', despiteCandidates: true, fields: { description: 'Straßenreinigung', category: 'Straßenreinigung', amountCents: 9000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }]
    const p2 = await opened.read((db) => previewBooking(db, 'a-zwei', rest, uploadDir))
    assert.equal((await opened.write((db) => bookAssessment(db, 'a-zwei', rest, p2.token, { uploadDir, newId: () => 'strasse' }))).kind, 'done')
    const perioden = (await opened.read(readStock)).costItems.filter((c: CostItem) => c.invoiceFile === 'zwei.pdf').map((c: CostItem) => c.period)
    assert.deepEqual([...new Set(perioden)], ['2025-10'], 'beide Zeilen im selben Zeitraum')
  })
})

// Durchsicht S1 (#985): Ein Nachtrag zu einem Rumpf. Gewählt ist der Rumpf 01.01.–30.06.2025, die Rechnung datiert vom
// 10.08.2025 und gehört nach dem Datum in 2025/2026 (gelb). Verknüpft der Nutzer eine Zeile mit der Position im Rumpf, ist
// das seine ausdrückliche Wahl: Der Rumpf wird das Ziel des ganzen Plans, und die Bindung an gebuchte Zeilen (S3) hält
// danach auch die übrigen dort. Ohne Verknüpfen bleibt es beim Zeitraum des Datums.
async function nachtragZumRumpf(opened: OpenedDatabase, uploadDir: string) {
  await opened.write(async (db) => {
    await db.insert(periodChangesTable).values([{ propertyId: 'objekt-1', fromMonth: '2025-07' }])
    await createEntity(db, 'costItems', 'rumpf-wasser', { propertyId: 'objekt-1', period: '2025-01', category: 'Wasser/Abwasser', description: 'Frischwasser', amountCents: 30000, key: 'area', vendor: 'Stadtwerke' })
  })
  fs.writeFileSync(path.join(uploadDir, 'nachtrag.pdf'), '%PDF nachtrag')
  await opened.write((db) => saveAssessment(db, {
    file: 'nachtrag.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-01'), vendor: 'Stadtwerke', invoiceDate: '2025-08-10',
    totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
    lines: [
      { description: 'Frischwasser', category: 'Wasser/Abwasser', categoryGuessed: false, amountCents: 32000, labor35aCents: null },
      { description: 'Straßenreinigung', category: 'Straßenreinigung', categoryGuessed: false, amountCents: 9000, labor35aCents: null },
    ],
  }, { id: 'a-nachtrag', now: '2026-12-18T00:00:00Z' }))
  return opened.read((db) => viewAssessment(db, 'a-nachtrag', uploadDir))
}
const STRASSE: LineDecision = { idx: 1, action: 'create', fields: { description: 'Straßenreinigung', category: 'Straßenreinigung', amountCents: 9000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }

test('Nachtrag zum Rumpf (#985, Durchsicht S1): Verknüpfen mit der Position im gewählten Rumpf bucht alle Zeilen dorthin', async () => {
  await withWorld(async (opened, uploadDir) => {
    const v = await nachtragZumRumpf(opened, uploadDir)
    assert.deepEqual([v.requestedPeriod, v.targetPeriod], ['2025-01', '2025-07'])
    const wasser = v.lines[0]?.suggestion ?? assert.fail('kein Vorschlag')
    assert.equal(wasser.level, 'gelb')
    assert.ok(wasser.reasons.some((r) => r.startsWith('Rechnungsdatum 10.08.2025')), wasser.reasons.join(' | '))
    assert.deepEqual(wasser.candidates.map((c) => c.id), ['rumpf-wasser'], 'die Position im gewählten Rumpf steht zur Wahl')
    assert.equal(wasser.preselected, false)
    const decisions: LineDecision[] = [{ idx: 0, action: 'link', costItemId: 'rumpf-wasser' }, STRASSE]
    const preview = await opened.read((db) => previewBooking(db, 'a-nachtrag', decisions, uploadDir))
    assert.deepEqual([preview.errors, preview.confirm], [[], []])
    assert.equal((await opened.write((db) => bookAssessment(db, 'a-nachtrag', decisions, preview.token, { uploadDir, newId: () => 'strasse' }))).kind, 'done')
    const items = (await opened.read(readStock)).costItems.filter((c: CostItem) => c.invoiceFile === 'nachtrag.pdf' || c.id === 'rumpf-wasser')
    assert.deepEqual(items.map((c: CostItem) => [c.id, c.period]).sort(), [['rumpf-wasser', '2025-01'], ['strasse', '2025-01']], 'kein Beleg in zwei Zeiträumen')
    assert.equal((await opened.read((db) => viewAssessment(db, 'a-nachtrag', uploadDir))).targetPeriod, '2025-01')
  })
})

test('Nachtrag zum Rumpf (#985, Durchsicht S1): ohne Verknüpfen bleibt es beim Zeitraum des Rechnungsdatums', async () => {
  await withWorld(async (opened, uploadDir) => {
    await nachtragZumRumpf(opened, uploadDir)
    const decisions: LineDecision[] = [{ idx: 0, action: 'create', despiteCandidates: true, fields: { description: 'Frischwasser', category: 'Wasser/Abwasser', amountCents: 32000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }, STRASSE]
    const preview = await opened.read((db) => previewBooking(db, 'a-nachtrag', decisions, uploadDir))
    assert.deepEqual(preview.errors, [])
    let n = 0
    assert.equal((await opened.write((db) => bookAssessment(db, 'a-nachtrag', decisions, preview.token, { uploadDir, newId: () => `neu-${n++}` }))).kind, 'done')
    const perioden = (await opened.read(readStock)).costItems.filter((c: CostItem) => c.invoiceFile === 'nachtrag.pdf').map((c: CostItem) => c.period)
    assert.deepEqual(perioden, ['2025-07', '2025-07'])
  })
})

// Gegenprüfung von PR #1025 (S1, Soll 1 und 2): Ist der Rumpf abgeschlossen, sagt die Vorschau es für jede Zeile, die nach
// den Entscheidungen dorthin geht, auch für die neu angelegte. Die Vorschau nennt den Zeitraum nach den Entscheidungen
// (Ziel des Plans, je Position der Zeitraum), und der gelbe Satz nennt den Weg über das Verknüpfen.
test('Nachtrag zum Rumpf (#985, Gegenprüfung): abgeschlossener Rumpf, Vorschau und Satz nennen den Zeitraum nach den Entscheidungen', async () => {
  await withWorld(async (opened, uploadDir) => {
    const v = await nachtragZumRumpf(opened, uploadDir)
    const satz = v.lines[0]?.suggestion?.reasons.find((r) => r.startsWith('Rechnungsdatum')) ?? assert.fail('kein Satz')
    assert.match(satz, /mit einer Position in 01\.01\.–30\.06\.2025 verknüpft, wird der ganze Beleg dort gebucht/, satz)
    await opened.write(async (db) => { await db.insert(closedSettlements).values({ propertyId: 'objekt-1', id: 'abschluss-rumpf', period: periodKey('2025-01'), closedAt: '2025-09-01', settlement: {} }) })
    const decisions: LineDecision[] = [{ idx: 0, action: 'link', costItemId: 'rumpf-wasser' }, STRASSE]
    const preview = await opened.read((db) => previewBooking(db, 'a-nachtrag', decisions, uploadDir))
    assert.deepEqual([preview.targetPeriod, preview.targetLabel], ['2025-01', '01.01.–30.06.2025'])
    assert.ok(preview.notices.some((n) => n.startsWith('„Frischwasser“:') && /abgeschlossen/.test(n)), preview.notices.join(' | '))
    assert.ok(preview.notices.some((n) => n.startsWith('„Straßenreinigung“:') && /abgeschlossen/.test(n)), preview.notices.join(' | '))
    assert.ok(preview.notices.some((n) => /mit der verknüpften Position in 01\.01\.–30\.06\.2025 gebucht/.test(n)), preview.notices.join(' | '))
    assert.deepEqual(preview.items.map((i) => i.periodLabel), ['01.01.–30.06.2025', '01.01.–30.06.2025'])
    // Ohne Verknüpfen: Ziel nach dem Datum, kein Wechsel, kein Hinweis auf den Rumpf.
    const ohne = await opened.read((db) => previewBooking(db, 'a-nachtrag', [STRASSE], uploadDir))
    assert.equal(ohne.targetPeriod, undefined)
    assert.ok(!ohne.notices.some((n) => /abgeschlossen|verknüpften Position/.test(n)), ohne.notices.join(' | '))
    assert.deepEqual(ohne.items.map((i) => i.periodLabel), ['2025/2026'])
  })
})

test('Heizposition mit eigener Heizperiode: das Jahr der Zahlung kommt aus dem Rechnungsdatum, ein vertipptes geklemmt in die Heizperiode (Entwurf 3.10)', async () => {
  // Kalenderobjekt, Anlage Mai bis April: Die Buchung unter 2026 kommt in die Heizperiode 2025/2026
  // (bei einem vertippten Datum 2025 bis 2027).
  const faelle: [string | null, number][] = [['2025-11-20', 2025], ['2029-01-15', 2029], ['2092-01-15', 2027], [null, 2026]]
  for (const [i, [invoiceDate, erwartet]] of faelle.entries()) {
    await withWorld(async (opened, uploadDir) => {
      await opened.write(async (db) => {
        await createHeatingPlant(db, 'hp1', 'objekt-1', { energy: 'gas', method: 'service' })
        await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, 'hp1'))
      })
      fs.writeFileSync(path.join(uploadDir, 'messdienst.pdf'), '%PDF messdienst')
      const r = await opened.write((db) => saveAssessment(db, {
        file: 'messdienst.pdf', propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: periodKey('2026-01'), vendor: 'Messdienst', invoiceDate,
        totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
        lines: [{ description: 'Heizkosten 2025/2026', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 100000, labor35aCents: null }],
      }, { id: `a-${i}`, now: '2026-10-02T00:00:00Z' }))
      const decisions: LineDecision[] = [{ idx: 0, action: 'create', fields: { description: 'Heizkosten 2025/2026', category: 'Heizung und Warmwasser', amountCents: 100000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }]
      const preview = await opened.read((db) => previewBooking(db, r.assessment.id, decisions, uploadDir))
      // Die Vorschau nennt Heizperiode und Jahr der Zahlung, und ob geklemmt wurde.
      const satz = preview.notices.join(' ')
      assert.match(satz, new RegExp(erwartet > 2026 ? `„Heizkosten 2025/2026“: .*Jahr der Zahlung ${erwartet}` : `Heizperiode 2025/2026, Jahr der Zahlung ${erwartet}`), satz)
      assert.equal(/liegt außerhalb/.test(satz), invoiceDate === '2092-01-15', satz)
      const outcome = await opened.write((db) => bookAssessment(db, r.assessment.id, decisions, preview.token, { uploadDir, newId: () => `neu-${i}` }))
      assert.equal(outcome.kind, 'done')
      const item = (await opened.read(readStock)).costItems.find((c: CostItem) => c.id === `neu-${i}`) ?? assert.fail('keine Position')
      assert.deepEqual([item.period, item.heatingPlantId, item.taxYear], ['2025-05', 'hp1', erwartet], `Rechnungsdatum ${invoiceDate}`)
    })
  }
})

test('Objekt Juli bis Juni, Heizperiode Mai bis April, ohne Rechnungsdatum: Vorschau und Buchung nennen dasselbe Jahr der Zahlung (Durchsicht von #231)', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => {
      await db.update(properties).set({ periodStartMonth: 7 }).where(eq(properties.id, 'objekt-1'))
      await createHeatingPlant(db, 'hp1', 'objekt-1', { energy: 'gas', method: 'service' })
      await db.update(heatingPlants).set({ periodStartMonth: 5 }).where(eq(heatingPlants.id, 'hp1'))
    })
    fs.writeFileSync(path.join(uploadDir, 'messdienst.pdf'), '%PDF messdienst')
    const r = await opened.write((db) => saveAssessment(db, {
      file: 'messdienst.pdf', propertyId: 'objekt-1', year: 2025, detectedYear: 2025, requestedYear: 2025, requestedPeriod: periodKey('2025-07'), vendor: 'Messdienst', invoiceDate: null,
      totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
      lines: [{ description: 'Heizkosten 2025/2026', category: 'Heizung und Warmwasser', categoryGuessed: false, amountCents: 100000, labor35aCents: null }],
    }, { id: 'a-jj', now: '2026-10-02T00:00:00Z' }))
    const decisions: LineDecision[] = [{ idx: 0, action: 'create', fields: { description: 'Heizkosten 2025/2026', category: 'Heizung und Warmwasser', amountCents: 100000, labor35aCents: null, key: 'area', allocation: null, externalTotalCents: null } }]
    const preview = await opened.read((db) => previewBooking(db, r.assessment.id, decisions, uploadDir))
    const satz = preview.notices.join(' ')
    const vorschau = /Heizperiode 2025\/2026, Jahr der Zahlung (\d{4})/.exec(satz)?.[1] ?? assert.fail(satz)
    const outcome = await opened.write((db) => bookAssessment(db, r.assessment.id, decisions, preview.token, { uploadDir, newId: () => 'neu-jj' }))
    assert.equal(outcome.kind, 'done')
    const item = (await opened.read(readStock)).costItems.find((c: CostItem) => c.id === 'neu-jj') ?? assert.fail('keine Position')
    assert.deepEqual([item.period, item.taxYear], ['2025-05', Number(vorschau)])
    assert.equal(vorschau, '2026', 'ohne Rechnungsdatum das Jahr des Endes der Heizperiode')
  })
})

// #1028: Der Leistungsbeginn ohne Ende wird an der Auswertung gespeichert, bestimmt ihr Ziel und Ampel, zieht beim erneuten
// Auswerten mit, solange nichts gebucht ist, und steht in `placement` für die Oberfläche.
test('Leistungsbeginn ohne Ende (#1028): gespeichert, bestimmt das Ziel, zieht beim erneuten Auswerten mit', async () => {
  await withWorld(async (opened, uploadDir) => {
    await opened.write(async (db) => { await db.update(properties).set({ periodStartMonth: 7 }).where(eq(properties.id, 'objekt-1')) })
    fs.writeFileSync(path.join(uploadDir, 'beginn.pdf'), '%PDF beginn')
    const save = (serviceStart: string | null, id = 'a-beginn') => opened.write((db) => saveAssessment(db, {
      file: 'beginn.pdf', propertyId: 'objekt-1', year: 2026, detectedYear: 2026, requestedYear: 2026, requestedPeriod: periodKey('2026-07'), vendor: 'Gärtner', invoiceDate: null,
      serviceStart, totalGrossCents: null, amountsAdjusted: null, laborFromTotal: false,
      lines: [{ description: 'Gartenpflege', category: 'Gartenpflege', categoryGuessed: false, amountCents: 30000, labor35aCents: null }],
    }, { id, now: '2026-12-18T00:00:00Z' }))
    const r = await save('2026-06-01')
    assert.equal(r.assessment.serviceStart, '2026-06-01')
    const v = await opened.read((db) => viewAssessment(db, r.assessment.id, uploadDir))
    assert.equal(v.targetPeriod, '2025-07', 'die Leistung beginnt in 2025/2026')
    // Durchsicht S4: Die Oberfläche rechnet den Umzug mit `placement`; ohne den Beginn sagte sie einen anderen Zeitraum voraus.
    const link = (await opened.read(uploadLinks)).get('beginn.pdf')?.assessment ?? assert.fail('keine Auswertung am Beleg')
    assert.equal(link.placement?.serviceStart, '2026-06-01')
    assert.equal(link.period, '2025-07')
    // Erneut ausgewertet ohne Beginn: Er fällt weg, es entscheidet wieder das Rechnungsdatum.
    await save(null)
    const again = await opened.read((db) => viewAssessment(db, r.assessment.id, uploadDir))
    assert.equal(again.targetPeriod, '2026-07')
  })
})
