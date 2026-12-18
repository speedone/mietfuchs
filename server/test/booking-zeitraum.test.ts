// Belegbuchung im Abrechnungszeitraum des Objekts (#208).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { bookingPeriod, bookingTaxYear, invoiceDayOfAssessment, otherPeriodReason, periodForYear } from '../../shared/assessment.ts'
import { CALENDAR_RULES, periodKey, periodOfService, periodsBetween, periodStartingIn } from '../../shared/period.ts'
import type { BillingPeriod, CostItem, LineDecision, PeriodKey, PeriodRules, StoredAssessment } from '../../shared/types.ts'
import { rngOf } from '../testing/revertFlows.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { createEntity, orphanPeriodKeys } from '../src/db/repository.ts'
import { heatingPlants, periodChanges as periodChangesTable, properties } from '../src/db/schema.ts'
import { createHeatingPlant } from '../src/db/heating.ts'
import { readStock } from '../src/db/read.ts'
import { placeAssessment, saveAssessment } from '../src/db/assessments.ts'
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
    'Rechnungsdatum 15.11.2026 liegt in 2026/2027, gewählt war 2025/2026 - gebucht wird in 2026/2027; sonst das Jahr der Buchung auf 2025 ändern')
  const maerz = draft({ year: 2026, invoiceDate: '2026-03-15', requestedYear: 2026, requestedPeriod: periodKey('2026-07') })
  assert.equal(otherPeriodReason(JULI, maerz, bookingPeriod(JULI, maerz)),
    'Rechnungsdatum 15.03.2026 liegt in 2025/2026, gewählt war 2026/2027 - gebucht wird in 2025/2026; sonst verwerfen und unter Kosten in 2026/2027 erfassen')
  const passt = draft({ year: 2026, invoiceDate: '2026-11-15', requestedYear: 2026, requestedPeriod: periodKey('2026-10') })
  assert.equal(otherPeriodReason(OKTOBER, passt, bookingPeriod(OKTOBER, passt)), null)
  // Kalenderobjekt: der Satz wie bisher.
  const kalender = draft({ year: 2026, invoiceDate: '2026-03-15', requestedYear: 2025, requestedPeriod: periodKey('2025-01') })
  assert.equal(otherPeriodReason(CALENDAR_RULES, kalender, bookingPeriod(CALENDAR_RULES, kalender)),
    'Beleg aus 2026, gewählt war 2025 - gebucht wird in 2026; sonst das Jahr der Buchung ändern')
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
    const changes = [...new Set(Array.from({ length: Math.floor(rng() * 3) }, () => `${2022 + Math.floor(rng() * 8)}-${pad(1 + Math.floor(rng() * 12))}`))].sort()
    const rules: PeriodRules = rng() < 0.15 ? CALENDAR_RULES : { startMonth: 1 + Math.floor(rng() * 12), changes }
    const all = periodsBetween(rules, '2019-01-01', '2033-12-31')
    const home = (d: string): BillingPeriod => all.find((p) => p.from <= d && d <= p.to) ?? assert.fail(`kein Zeitraum zu ${d}`)
    const startingIn = (y: number): BillingPeriod => all.find((p) => p.from.startsWith(`${y}-`)) ?? assert.fail(`keiner beginnt in ${y}`)
    const year = 2021 + Math.floor(rng() * 10)
    assert.equal(periodStartingIn(rules, year).key, startingIn(year).key, `Lauf ${run}: ${JSON.stringify(rules)} ${year}`)
    const invoiceDate = day(year, 1 + Math.floor(rng() * 12), 1 + Math.floor(rng() * 28))
    const chosen = pick(all.filter((p) => Math.abs(Number(p.from.slice(0, 4)) - year) <= 1))
    const withService = rng() < 0.3
    const serviceFrom = withService ? day(Number(chosen.from.slice(0, 4)) + (rng() < 0.5 ? 0 : 1), 1 + Math.floor(rng() * 12), 1) : null
    const serviceTo = serviceFrom ? day(Number(serviceFrom.slice(0, 4)), Number(serviceFrom.slice(5, 7)), 28) : null
    const a = draft({ year: serviceFrom ? Number(serviceFrom.slice(0, 4)) : year, invoiceDate, serviceFrom, serviceTo, requestedYear: Number(chosen.from.slice(0, 4)), requestedPeriod: chosen.key })
    const where = `Lauf ${run}: ${JSON.stringify(rules)}, gewählt ${chosen.key}, Rechnung ${invoiceDate}, Leistung ${serviceFrom ?? '-'}`
    const target = bookingPeriod(rules, a)
    if (serviceFrom && serviceTo) {
      // Ein Monat liegt immer ganz in einem Zeitraum.
      assert.equal(target.key, home(serviceFrom).key, where)
      continue
    }
    const inChosen = chosen.from <= invoiceDate && invoiceDate <= chosen.to
    assert.equal(target.key, inChosen ? chosen.key : home(invoiceDate).key, where)
    assert.equal(otherPeriodReason(rules, a, target) !== null, !inChosen, where)
  }
})

test('Zeitraum eines Leistungszeitraums (#983): nur ein ganz enthaltener, sonst keiner', () => {
  assert.equal(periodOfService(RUMPF, '2026-08-01', '2026-12-31')?.key, '2026-08')
  assert.equal(periodOfService(RUMPF, '2026-07-31', '2026-08-01'), null, 'über die Grenze')
  assert.equal(periodOfService(RUMPF, '2026-12-01', '2026-11-01'), null, 'Ende vor Beginn')
  assert.equal(periodOfService(RUMPF, '2026-11-31', '2026-12-31'), null, 'kein gültiges Datum')
  assert.equal(periodOfService(CALENDAR_RULES, '2025-01-01', '2025-12-31')?.key, '2025-01')
})

test('Jahr der Zahlung einer Buchung: aus dem Rechnungsdatum, nur bei einem Zeitraum über zwei Kalenderjahre', () => {
  const p = periodForYear(MAI, 2025)
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: '2026-02-10' }), 2026)
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: null }), 2025)
  // Seit der Durchsicht von #231 eine Regel mit der Heizposition: außerhalb der Spanne geklemmt.
  assert.equal(bookingTaxYear(p, { year: 2025, invoiceDate: '2031-01-01' }), 2027, 'außerhalb der erlaubten Spanne geklemmt')
  assert.equal(bookingTaxYear(periodForYear(CALENDAR_RULES, 2025), { year: 2025, invoiceDate: '2026-02-10' }), null)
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

test('Heizposition mit eigener Heizperiode: das Jahr der Zahlung kommt aus dem Rechnungsdatum, geklemmt in die Heizperiode (Entwurf 3.10)', async () => {
  // Kalenderobjekt, Anlage Mai bis April: Die Buchung unter 2026 kommt in die Heizperiode 2025/2026
  // (Zahlung 2025 bis 2027 zulässig).
  const faelle: [string | null, number][] = [['2025-11-20', 2025], ['2029-01-15', 2027], [null, 2026]]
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
      assert.match(satz, new RegExp(`Heizperiode 2025/2026, Jahr der Zahlung ${erwartet}`), satz)
      assert.equal(/liegt außerhalb/.test(satz), invoiceDate === '2029-01-15', satz)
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
