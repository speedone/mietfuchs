import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  compareName,
  compareText,
  distributeCents,
  distributeLaborCents,
  distributeWithinShares,
  cleanRaw,
  computeSettlement,
  computePrepaymentCents,
  consumptionOverview,
  daysInYear,
  isNotAllocable,
  largestRemainder,
  ledgerRows,
  monthShare,
  rentLedger,
  RESERVE_CATEGORY,
  taxReport,
  validLabor35aCents,
} from '../src/calc.ts'
import { consumptionInPeriod, meterSegments } from '../src/kernel/readings.ts'
import { personDaysInPeriod } from '../src/kernel/context.ts'
import type { AllocationTrace, ComputedSettlement, Recipient } from '../src/calc.ts'
import { addDays } from '../../shared/time/day.ts'
import { snapshotFor, snapshotFromDb, snapshotOf, type PropertyScopedSource, type SnapshotEquipment, type SnapshotSource } from '../src/snapshot.ts'
import type { ClosedSettlement, Db } from '../src/store.ts'
import { caretakerDays } from '../../shared/caretaker.ts'
import { days as spanDays, daysIn } from '../../shared/time/span.ts'
import { tenancySpan } from '../../shared/monthRate.ts'
import type { CaretakerTaskSpan, CostKey, CostModel, MeterRest, MeterRestTarget, MeterType, Payment, Reading, Settings, TaxExpenseGroup, TaxReport, Tenancy, UnitUsage } from '../../shared/types.ts'
// Die Tests bauen eine db.json; deren Wohnungen, Zähler und Kosten tragen kein Objekt (#92).
import type { LegacyCostItem as CostItem, LegacyCostKey, LegacyMeter as Meter, LegacyMeterType, LegacyUnit as Unit } from '../src/store.ts'
import { assertControlSums, assertLandlordParts } from '../testing/landlordParts.ts'
import { compareWithFrozen } from '../src/settlementDiff.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { makeRng } from '../../shared/testing/random.ts'

// ---------- Bausteine für die Testdaten ----------
//
// Die Engine sieht in den ganzen Bestand hinein, jeden Test interessiert aber nur ein
// Ausschnitt davon. Diese Helfer füllen die übrigen Pflichtfelder mit dem, was store.ts beim
// ersten Start anlegt, damit unten nur das Fachliche steht.

const emptySettings = (): Settings => ({
  houseName: '', address: '', landlordName: '', iban: '', paymentDeadlineDays: 30,
  ollamaUrl: 'http://localhost:11434', ollamaModel: '',
})

const emptyDb = (): Db => ({
  settings: emptySettings(),
  units: [], tenancies: [], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [],
})

// Ein Mietverhältnis, wie es in der Datei steht: `prepaymentMonthlyCents` ist das Altformat der
// Vorauszahlung (ein fester Monatsbetrag), das die Engine weiterhin liest - siehe
// computePrepaymentCents in calc.ts, das dieselbe Erweiterung benutzt.
type StoredTenancy = Tenancy & { prepaymentMonthlyCents?: number }

const tenancy = (t: Partial<StoredTenancy> & Pick<Tenancy, 'id' | 'unitId'>): StoredTenancy => ({
  tenantName: '', persons: 0, personHistory: [], start: '2020-01-01', end: null,
  prepayments: [], prepaymentOverrides: {}, baseRents: [], ...t,
})

// Eine Wohnung, bei der `areaM2` gar nicht in der Datei steht. Das Datenmodell verlangt das
// Feld, weil das Formular es erzwingt; in einer db.json aus früheren Versionen oder von Hand
// bearbeitet fehlt es. Die Engine rechnet ausdrücklich damit (`u.areaM2 || 0` in calc.ts) und
// meldet es als Mangel - genau das prüfen die Tests weiter unten. Der weitere Parametertyp
// erlaubt das Entfernen, ohne dem Übersetzer etwas vorzumachen.
type UnitWithoutArea = Omit<Unit, 'areaM2'> & { areaM2?: number }
const dropArea = (unit: UnitWithoutArea): void => { delete unit.areaM2 }

// Ablesungen eines Zählers. Kennung und Zähler gehören zu jeder Ablesung in der Datei; für die
// Verbrauchsrechnung selbst zählen nur Datum, Stand und ein etwaiger Zählerwechsel.
const readingsOf = (meterId: string, entries: Omit<Reading, 'id' | 'meterId'>[]): Reading[] =>
  entries.map((e, i) => ({ id: `${meterId}-r${i}`, meterId, ...e }))

// Die Abrechnung eines Mietverhältnisses. Fehlt sie, ist das der Befund des Tests, und er soll
// ihn benennen statt an undefined zu scheitern.
const statementOf = (s: ComputedSettlement, tenancyId: string) => {
  const statement = s.statements.find((x) => x.tenancyId === tenancyId)
  if (!statement) assert.fail(`keine Abrechnung für ${tenancyId}`)
  return statement
}

// Eine Werbungskosten-Gruppe der Steuerübersicht, ebenso benannt statt stillschweigend fehlend.
const groupOf = (report: TaxReport, group: string): TaxExpenseGroup => {
  const found = report.expenses.groups.find((g) => g.group === group)
  if (!found) assert.fail(`keine Gruppe „${group}“ in der Steuerübersicht`)
  return found
}

// Beispielhaus für die Tests: 3 Wohnungen, davon eine selbstgenutzt und zwei vermietet.
// Die selbstgenutzte Wohnung ist hier ohne Eigennutzungs-Kennzeichen angelegt (Altbestand) -
// die Tests unten decken beide Varianten ab.
function makeDb(): Db {
  return {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG (Eigennutzung)', areaM2: 80, participates: false },
      { id: 'u2', name: 'OG links', areaM2: 90, participates: true },
      { id: 'u3', name: 'OG rechts', areaM2: 60, participates: true },
    ],
    tenancies: [
      tenancy({ id: 't2', unitId: 'u2', tenantName: 'Familie A', persons: 4, prepaymentMonthlyCents: 15000 }),
      tenancy({ id: 't3', unitId: 'u3', tenantName: 'Familie B', persons: 3, prepaymentMonthlyCents: 10000 }),
    ],
  }
}

test('Tage eines Mietverhältnisses im Jahr: volles Jahr, Teiljahr, kein Überlapp', () => {
  const year = { from: '2025-01-01', to: '2025-12-31' }
  assert.equal(daysIn(tenancySpan({ start: '2020-01-01', end: null }), year), 365)
  assert.equal(daysIn(tenancySpan({ start: '2025-07-01', end: null }), year), 184)
  assert.equal(daysIn(tenancySpan({ start: '2020-01-01', end: '2025-03-31' }), year), 90)
  assert.equal(daysIn(tenancySpan({ start: '2026-01-01', end: null }), year), 0)
  // Ein leeres Ende heißt offen, wie in einem alten Bestand.
  assert.equal(daysIn(tenancySpan({ start: '2025-07-01', end: '' }), year), 184)
})

// ---------- Die Schnappschuss-Grenze ----------
//
// Die Berechnung bekommt nicht mehr den Datenbestand, sondern den Schnappschuss eines Jahres.
// Welche Sammlung dabei nach Jahr eingegrenzt werden darf, entscheidet über die Richtigkeit der
// Abrechnung: Wer zu viel wegschneidet, bekommt kein Fehlerbild, sondern eine stille
// Falschrechnung. Diese Tests halten die Regel fest, damit sie nicht wieder verhandelt wird.

// Die Sammlungen des Schnappschusses sind Mengen: In welcher Reihenfolge die Datensätze in der
// Datei stehen, hat keine fachliche Bedeutung, und der Schnappschuss sagt dazu nichts zu. Die
// Tests unten vergleichen deshalb sortiert; sonst schriebe der erste Umbau der Ablage über
// einen roten Test hinweg, der nie etwas Fachliches gemeint hat.
const sorted = (values: string[]): string[] => values.slice().sort()

// Eine abgeschlossene (eingefrorene) Abrechnung, wie sie in der Datei steht. Für diese Tests
// zählt daran nur das Jahr und der Eigenanteil; der Rest sind die Pflichtfelder des Modells.
const closedSettlement = (year: number, selfUsedShareCents: number): ClosedSettlement => ({
  id: `cs${year}`,
  year,
  closedAt: `${year + 1}-06-30T10:00:00.000Z`,
  sentAt: null,
  settlement: {
    year,
    daysInYear: daysInYear(year),
    statements: [],
    landlord: { rows: [], totalCents: 0 },
    selfUsedShareCents,
    totalCostsCents: 0,
    warnings: [],
  },
})

test('Schnappschuss: Ablesungen bleiben vollständig, auch die vor dem Abrechnungsjahr', () => {
  const db = makeDb()
  db.meters.push({ id: 'm2', unitId: 'u2', type: 'kaltwasser', name: 'WZ OG links', unit: 'm³' })
  db.readings.push(...readingsOf('m2', [
    { date: '2024-12-31', value: 1000 },
    { date: '2025-12-31', value: 1100 },
    { date: '2026-12-31', value: 1250 },
  ]))
  const snap = snapshotFromDb(db, 2025)
  // Der Anfangsstand des Jahres ist die Ablesung vom 31. Dezember des Vorjahres. Ohne sie gibt
  // es kein Verbrauchssegment, und der Jahresverbrauch wäre still 0 statt 100.
  assert.deepEqual(sorted(snap.readings.map((r) => r.date)), ['2024-12-31', '2025-12-31', '2026-12-31'])
  assert.equal(consumptionInPeriod(snap.readings, '2025-01-01', '2025-12-31'), 100)
})

test('Schnappschuss: Staffeln von vor dem Abrechnungsjahr bleiben erhalten', () => {
  const db = makeDb()
  const t = db.tenancies[0]
  t.start = '2019-03-01'
  t.personHistory = [{ from: '2019-03-01', persons: 2 }]
  t.prepayments = [{ from: '2019-03', monthlyCents: 12000 }]
  t.baseRents = [{ from: '2019-03', monthlyCents: 65000 }]
  const snap = snapshotFromDb(db, 2025)
  const stored = snap.tenancies.find((x) => x.id === t.id)
  if (!stored) assert.fail('das Mietverhältnis fehlt im Schnappschuss')
  // „Ab diesem Datum gilt dieser Wert“: der maßgebliche Eintrag kann Jahre alt sein. Eine
  // Staffel auf das Abrechnungsjahr zu kürzen, setzte Personenzahl, Vorauszahlung und
  // Kaltmiete stillschweigend auf 0.
  assert.deepEqual(stored.personHistory, [{ from: '2019-03-01', persons: 2 }])
  assert.deepEqual(stored.prepayments, [{ from: '2019-03', monthlyCents: 12000 }])
  assert.deepEqual(stored.baseRents, [{ from: '2019-03', monthlyCents: 65000 }])
})

test('Schnappschuss: Wohnungen, Zähler, Mietverhältnisse und Zahlungen bleiben vollständig', () => {
  const db = makeDb()
  db.meters.push({ id: 'mh', unitId: null, type: 'kaltwasser', name: 'Hauptzähler', unit: 'm³' })
  db.tenancies.push(tenancy({ id: 't0', unitId: 'u2', tenantName: 'Vormieter', start: '2018-01-01', end: '2023-06-30' }))
  db.payments.push(
    { id: 'p1', tenancyId: 't2', date: '2024-12-05', amountCents: 15000 },
    { id: 'p2', tenancyId: 't2', date: '2025-03-05', amountCents: 15000 },
  )
  const snap = snapshotFromDb(db, 2025)
  // Wohnungen und Zähler tragen kein Jahr: sie gehören zum Haus, nicht zur Abrechnung.
  assert.deepEqual(sorted(snap.units.map((u) => u.id)), ['u1', 'u2', 'u3'])
  assert.deepEqual(sorted(snap.meters.map((m) => m.id)), ['mh'])
  // Ob ein Mietverhältnis ins Jahr fällt, entscheiden die Tage im Zeitraum (`daysIn`) in der Berechnung, und ob
  // eine Zahlung dazuzählt, entscheidet das Mietkonto. Beides bleibt dort, wo es geprüft ist.
  assert.deepEqual(sorted(snap.tenancies.map((t) => t.id)), ['t0', 't2', 't3'])
  assert.deepEqual(sorted(snap.payments.map((p) => p.date)), ['2024-12-05', '2025-03-05'])
})

test('Schnappschuss: Kostenpositionen und abgeschlossene Abrechnung gehören zum Jahr', () => {
  const db = makeDb()
  db.costItems.push(
    { id: 'c24', year: 2024, category: 'Grundsteuer', description: 'Vorjahr', amountCents: 10000, key: 'area' },
    { id: 'c25', year: 2025, category: 'Grundsteuer', description: 'Abrechnungsjahr', amountCents: 20000, key: 'area' },
  )
  db.closedSettlements.push(closedSettlement(2024, 11100), closedSettlement(2025, 22200))
  const snap = snapshotFromDb(db, 2025)
  // Beide tragen ihr Jahr als Feld. Eingrenzen heißt hier lesen, was dasteht, nicht herleiten.
  assert.deepEqual(sorted(snap.costItems.map((c) => c.id)), ['c25'])
  // Der eingefrorene Stand bringt mit, was die Steuerübersicht daraus liest: den Eigenanteil und
  // die Vorauszahlungen der zugestellten Abrechnung (#70). Die Prüfung steht bewusst als ganzes
  // Objekt da: Ein neues Feld, das niemand füllt, fiele sonst nicht auf.
  // Die Eigenanteile je Position (#163) fehlen: Das Archivstück hier hat keine Zeilen des
  // Vermieteranteils, die die Summe von 222 € tragen, und dann gilt nur die Summe.
  assert.deepEqual(snap.closedSettlement, {
    selfUsedShareCents: 22200,
    prepaymentCents: 0,
    prepaymentOverridden: false,
    selfUseByItem: null,
    // Welche Positionen auf dem Papier standen (Durchsicht zu #163): hier keine.
    itemTotals: {},
  })
  assert.strictEqual(snapshotFromDb(db, 2023).closedSettlement, null)
})

// Ein Datenbestand so, wie er aus der Datei kommt: ungeprüft. Genau so betritt er den Prozess,
// denn store.ts legt den Dateiinhalt über die Vorgabewerte, und ein `null` in der Datei gewinnt
// dabei (#59). JSON.parse ist hier der ehrliche Weg; eine Zusicherung würde behaupten, der
// Inhalt entspreche dem Modell, und genau das tut er im folgenden Test nicht.
const fromFile = (content: unknown): Db => JSON.parse(JSON.stringify(content))

test('Schnappschuss: eine Sammlung als null bricht ab, statt stillschweigend alles zu erstatten', () => {
  // Steht in der db.json `"costItems": null`, warf die Berechnung bisher, und der Nutzer sah
  // einen Fehler. Fängt der Schnappschuss das mit einem `?? []` ab, kommt stattdessen eine
  // leere Abrechnung heraus: keine Kosten, keine Zeilen, und jeder Mieter bekommt seine
  // Vorauszahlung in voller Höhe erstattet. Das sieht stimmig aus und ist falsch, und das ist
  // der schlimmere der beiden Ausgänge. Der Test bleibt gültig, wenn die Prüfung aus #59 die
  // Ursache beseitigt: Er baut den kaputten Bestand selbst und fragt nicht, wie er entstand.
  for (const collection of ['units', 'tenancies', 'costItems']) {
    const db = fromFile({ ...makeDb(), [collection]: null })
    assert.throws(
      () => computeSettlement(snapshotFromDb(db, 2025)),
      TypeError,
      `„${collection}“: null blieb unbemerkt, die Abrechnung wäre leer statt fehlerhaft`,
    )
  }
})

test('Schnappschuss: das Altformat der Vorauszahlung überlebt die Grenze', () => {
  // makeDb legt die Vorauszahlung im Altformat an (ein fester Monatsbetrag statt einer
  // Staffel), und computePrepaymentCents liest es weiterhin. Der Schnappschuss darf die
  // Datensätze deshalb nur durchreichen; baute er sie Feld für Feld neu, verschwände der
  // Betrag stillschweigend und der Mieter bekäme eine Nachforderung über das ganze Jahr.
  const snap = snapshotFromDb(makeDb(), 2025)
  const stored = snap.tenancies.find((x) => x.id === 't2')
  if (!stored) assert.fail('das Mietverhältnis fehlt im Schnappschuss')
  assert.equal(computePrepaymentCents(stored, calendarYearPeriod(2025)).cents, 180000) // 12 × 150 €
})

test('Flächenschlüssel: Eigennutzung bleibt außen vor, Verteilung 90:60', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  const b = statementOf(s, 't3')
  assert.equal(a.totalShareCents, 54000) // 90/150 von 900 €
  assert.equal(b.totalShareCents, 36000) // 60/150 von 900 €
  assert.equal(s.landlord.totalCents, 0)
})

test('Personenschlüssel: 4 vs 3 Personen, centgenau ohne Rest', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100001, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  const b = statementOf(s, 't3')
  assert.equal(a.totalShareCents + b.totalShareCents, 100001) // exakte Summe trotz krummer Teilung
  assert.equal(s.landlord.totalCents, 0)
  // 4/7 von 1000,01 € ≈ 571,43 €
  assert.ok(Math.abs(a.totalShareCents - 57143) <= 1)
})

test('Restcent bei gleichen Anteilen: entscheidet die Kennung des Mietverhältnisses, nicht die Reihenfolge', () => {
  // 100,00 € auf drei gleich große Wohnungen: 33,33 € je Wohnung, ein Cent bleibt übrig.
  // Wer ihn trägt, ist fachlich beliebig - aber dieselben Daten müssen immer dieselbe
  // Abrechnung ergeben, egal in welcher Reihenfolge sie in der Datei stehen.
  const make = (order: number[]): Db => ({
    ...emptyDb(),
    units: order.map((n) => ({ id: `u${n}`, name: `Wohnung ${n}`, areaM2: 70, participates: true })),
    tenancies: order.map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `Mieter ${n}`, persons: 2 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 10000, key: 'area' }],
  })
  for (const order of [[1, 2, 3], [3, 2, 1], [2, 3, 1]]) {
    const s = computeSettlement(snapshotFromDb(make(order), 2025))
    const share = (id: string) => statementOf(s, id).totalShareCents
    assert.deepEqual([share('t1'), share('t2'), share('t3')], [3334, 3333, 3333], `Reihenfolge ${order.join(', ')}`)
  }
})

test('Mieterwechsel: zeitanteilige Verteilung, Leerstand trägt der Vermieter', () => {
  const db = makeDb()
  // Familie B zieht Ende März aus, Wohnung steht danach leer
  db.tenancies[1].end = '2025-03-31'
  db.costItems.push({ id: 'c1', year: 2025, category: 'Versicherung', description: 'Gebäudeversicherung', amountCents: 60000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  const b = statementOf(s, 't3')
  assert.equal(a.totalShareCents, 36000) // 90/150 volles Jahr
  assert.equal(b.totalShareCents, Math.round(24000 * (90 / 365))) // 60/150, aber nur 90 Tage
  assert.equal(a.totalShareCents + b.totalShareCents + s.landlord.totalCents, 60000)
  assert.ok(s.landlord.totalCents > 0)
})

test('Direktzuordnung geht vollständig an eine Wohnung', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Zähler OG links', amountCents: 12345, key: 'direct', directUnitId: 'u2' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 12345)
  assert.equal(statementOf(s, 't3').totalShareCents, 0)
})

test('Vorauszahlungen und Saldo', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 300000, key: 'units' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  assert.equal(a.prepaymentCents, 180000) // 150 € × 12
  assert.equal(a.totalShareCents, 150000) // halbe Kosten
  assert.equal(a.balanceCents, 30000) // 300 € Guthaben
})

test('Nicht umlagefähige Kosten trägt vollständig der Vermieter', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Nicht umlagefähig', description: 'Dachreparatur', amountCents: 50000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 0)
  assert.equal(s.landlord.totalCents, 50000)
})

test('Vorauszahlungs-Staffel: Erhöhung zum Juli', () => {
  const t = tenancy({
    id: 't1', unitId: 'u1', start: '2024-01-01',
    prepayments: [
      { from: '2024-01', monthlyCents: 15000 },
      { from: '2025-07', monthlyCents: 18000 },
    ],
  })
  // 6 × 150 € + 6 × 180 € = 1.980 €
  assert.deepEqual(computePrepaymentCents(t, calendarYearPeriod(2025)), { cents: 198000, overridden: false })
  // Vorjahr: ganzjährig 150 €
  assert.deepEqual(computePrepaymentCents(t, calendarYearPeriod(2024)), { cents: 180000, overridden: false })
})

// Bis #311 zählte ein Monat nur, wenn das Mietverhältnis am Monatsersten bestand (900,00 €). Seitdem
// gilt der März anteilig nach Kalendertagen: 9 × 100 € + 17/31 × 100 € = 900 € + 54,84 €.
test('Vorauszahlungen: Einzug Mitte März zählt anteilig ab 15.03.', () => {
  const t = tenancy({ id: 't1', unitId: 'u1', start: '2025-03-15', prepayments: [{ from: '2025-03', monthlyCents: 10000 }] })
  assert.equal(computePrepaymentCents(t, calendarYearPeriod(2025)).cents, 95484)
})

test('Vorauszahlungen: manuelle Jahres-Korrektur hat Vorrang', () => {
  const t = tenancy({
    id: 't1', unitId: 'u1', start: '2024-01-01',
    prepayments: [{ from: '2024-01', monthlyCents: 15000 }],
    prepaymentOverrides: { '2025-01': 165000 }, // ein Monat nicht gezahlt
  })
  assert.deepEqual(computePrepaymentCents(t, calendarYearPeriod(2025)), { cents: 165000, overridden: true })
  assert.equal(computePrepaymentCents(t, calendarYearPeriod(2024)).cents, 180000)
})

test('Vorauszahlungen: Altformat (fester Monatsbetrag) wird weiter unterstützt', () => {
  const t = tenancy({ id: 't1', unitId: 'u1', prepaymentMonthlyCents: 15000 })
  assert.equal(computePrepaymentCents(t, calendarYearPeriod(2025)).cents, 180000)
})

test('Kosten anderer Jahre werden ignoriert', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2024, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.totalCostsCents, 0)
})

test('Personen-Staffel: Geburt im Jahr ändert Personentage', () => {
  const t = tenancy({
    id: 't1', unitId: 'u1', start: '2024-01-01',
    personHistory: [
      { from: '2024-01-01', persons: 2 },
      { from: '2025-07-01', persons: 3 }, // Nachwuchs ab Juli
    ],
  })
  // Jan–Jun: 181 Tage × 2 + Jul–Dez: 184 Tage × 3 = 362 + 552 = 914
  assert.equal(personDaysInPeriod(t, '2025-01-01', '2025-12-31'), 914)
  // Vorjahr: 366 Tage × 2 (Schaltjahr)
  assert.equal(personDaysInPeriod(t, '2024-01-01', '2024-12-31'), 732)
})

test('Personen-Staffel: Tage vor dem Einzug zählen nicht, von mehreren Stufen davor gilt die letzte (#1362)', () => {
  const personHistory = [{ from: '2025-04-19', persons: 3 }, { from: '2025-06-03', persons: 2 }]
  // 24.10. bis 31.12.: 69 Tage × 2 Personen
  assert.equal(personDaysInPeriod(tenancy({ id: 't1', unitId: 'u1', start: '2025-10-24', personHistory }), '2025-01-01', '2025-12-31'), 138)
  // Auszug vor der letzten Stufe: Sie zählt nicht.
  assert.equal(personDaysInPeriod(tenancy({ id: 't1', unitId: 'u1', start: '2025-05-01', end: '2025-05-31', personHistory }), '2025-01-01', '2025-12-31'), 93)
})

test('Personenschlüssel nutzt die Staffel in der Abrechnung', () => {
  const db = makeDb()
  db.tenancies[0].personHistory = [
    { from: '2020-01-01', persons: 4 },
    { from: '2025-07-01', persons: 5 },
  ]
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  const b = statementOf(s, 't3')
  const pdA = 181 * 4 + 184 * 5 // 1644
  const pdB = 365 * 3 // 1095
  assert.equal(a.totalShareCents + b.totalShareCents, 100000)
  assert.ok(Math.abs(a.totalShareCents - Math.round((100000 * pdA) / (pdA + pdB))) <= 1)
  assert.equal(a.persons, 5) // aktuelle Personenzahl am Periodenende
})

test('Verbrauch: lineare Interpolation über Jahresgrenze', () => {
  // Ablesung 31.12.2024: 100, Ablesung 31.12.2025: 200 → Jahr 2025 = volle 100
  const readings = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-12-31', value: 200 },
  ])
  assert.ok(Math.abs(consumptionInPeriod(readings, '2025-01-01', '2025-12-31') - 100) < 1e-9)
  // halbes Jahr ≈ anteilig
  const half = consumptionInPeriod(readings, '2025-01-01', '2025-06-30')
  assert.ok(half > 49 && half < 51)
})

test('Verbrauch: Zwischenablesung beim Mieterwechsel teilt exakt', () => {
  const readings = readingsOf('m1', [
    { date: '2024-12-31', value: 0 },
    { date: '2025-03-31', value: 30 }, // Zwischenablesung beim Auszug
    { date: '2025-12-31', value: 100 },
  ])
  assert.ok(Math.abs(consumptionInPeriod(readings, '2025-01-01', '2025-03-31') - 30) < 1e-9)
  assert.ok(Math.abs(consumptionInPeriod(readings, '2025-04-01', '2025-12-31') - 70) < 1e-9)
})

test('Zählerwechsel: Endstand alt + Startstand neu, kein negativer Verbrauch', () => {
  const readings = readingsOf('m1', [
    { date: '2024-12-31', value: 950 },
    { date: '2025-06-30', value: 3, replacement: true, oldEndValue: 980 }, // neuer Zähler startet bei 3
    { date: '2025-12-31', value: 40 },
  ])
  const total = consumptionInPeriod(readings, '2025-01-01', '2025-12-31')
  assert.ok(Math.abs(total - (30 + 37)) < 1e-9) // 980−950 + 40−3
  assert.equal(meterSegments(readings).warnings.length, 0)
  // ohne Wechsel-Markierung gäbe es eine Warnung
  const broken = readingsOf('m1', [{ date: '2024-12-31', value: 950 }, { date: '2025-06-30', value: 3 }])
  assert.equal(meterSegments(broken).warnings.length, 1)
})

test('Zwei Ablesungen am selben Tag: der Verbrauch dazwischen wird gemeldet (#69)', () => {
  // **Er verschwand bisher ersatzlos und ohne ein Wort.** Verbrauchssegmente entstehen nur, wenn
  // zwischen zwei Ablesungen mindestens ein Tag liegt, denn sonst müsste durch null geteilt
  // werden, um tagesanteilig zu verteilen. Das ist richtig. Die Differenz zwischen den beiden
  // Ständen fiel dabei aber unter den Tisch, statt irgendwo aufzutauchen.
  //
  // **Verteilt wird sie trotzdem nicht, und das ist eine Entscheidung mit Begründung.** Beide
  // erreichbaren Fälle sprechen dagegen. Zwei gewöhnliche Ablesungen am selben Tag sind fast
  // immer eine Korrektur; die Differenz ist dann ein Tippfehler und keine Menge Wasser, und sie
  // dem Nachbarsegment zuzuschlagen machte aus der Korrektur Verbrauch. Beim Zählerwechsel am
  // selben Tag ist die Differenz Verbrauch über null Tage, also selbst schon ein Widerspruch in
  // den Daten. In beiden Fällen weiß nur der Vermieter, welche der beiden Ablesungen stimmt.
  // Verteilen hieße raten. Es bleibt also bei der Meldung, wie bei der für negativen Verbrauch.
  const doppelt = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-06-30', value: 150 },
    { date: '2025-06-30', value: 160 }, // Korrektur am selben Tag: 10 fallen heraus
    { date: '2025-12-31', value: 200 },
  ])
  const { warnings, segments } = meterSegments(doppelt)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /30\.06\.2025/)
  assert.match(warnings[0], /nicht verteilt/)
  assert.match(warnings[0], /um 10,/, warnings[0])
  // Der Verbrauch selbst bleibt, wie er war: 50 bis zum Stichtag, 40 danach. Die 10 sind weg,
  // und genau das sagt die Meldung.
  assert.equal(segments.length, 2)
  assert.ok(Math.abs(consumptionInPeriod(doppelt, '2025-01-01', '2025-12-31') - 90) < 1e-9)

  // Zwei Ablesungen am selben Tag mit demselben Stand sind eine Doppeleingabe und kein Verlust.
  const gleich = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-06-30', value: 150 },
    { date: '2025-06-30', value: 150 },
  ])
  assert.deepEqual(meterSegments(gleich).warnings, [])
})

test('Zwei Ablesungen am selben Tag: der Zählerwechsel ist der ärgerliche Fall (#69)', () => {
  // Dafür gibt es das Kennzeichen, und genau hier wäre der verschwundene Verbrauch am
  // ärgerlichsten: Er fehlt beim Mieter und geht stillschweigend zulasten des Vermieters.
  const wechsel = readingsOf('m1', [
    { date: '2024-12-31', value: 950 },
    { date: '2025-06-30', value: 980 },
    // Wechsel am selben Tag: Der alte Zähler stand bei 995, die 15 dazwischen fallen heraus.
    { date: '2025-06-30', value: 0, replacement: true, oldEndValue: 995 },
    { date: '2025-12-31', value: 40 },
  ])
  const { warnings } = meterSegments(wechsel)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /nicht verteilt/)

  // Wird am Wechseltag gar nichts mehr verbraucht, gibt es auch nichts zu melden.
  const sauber = readingsOf('m1', [
    { date: '2024-12-31', value: 950 },
    { date: '2025-06-30', value: 980 },
    { date: '2025-06-30', value: 0, replacement: true, oldEndValue: 980 },
    { date: '2025-12-31', value: 40 },
  ])
  assert.deepEqual(meterSegments(sauber).warnings, [])
})

test('Zwei Ablesungen am selben Tag: dann gilt diese Meldung und nicht die für negativen Verbrauch (#69)', () => {
  // **Eine Meldung je Fall.** Die Meldung über negativen Verbrauch spricht von einem Zähler, der
  // über die Zeit zurückläuft; über null Tage gibt es diese Zeit nicht, und die Differenz geht
  // ohnehin nicht in die Rechnung ein. Zwei Meldungen nebeneinander sagten dasselbe zweimal und
  // schickten den Vermieter auf die falsche Fährte („Zählerwechsel markieren“), obwohl hier eine
  // der beiden Ablesungen zu korrigieren ist.
  const rueckwaerts = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-06-30', value: 160 },
    { date: '2025-06-30', value: 150 }, // die zweite steht niedriger
  ])
  const { warnings } = meterSegments(rueckwaerts)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /nicht verteilt/)
  assert.doesNotMatch(warnings[0], /Negativer Verbrauch/)
})

test('Zwei Ablesungen am selben Tag: einen Mieter kostet es Geld (#69)', () => {
  // **Nachgemessen, und es widerlegt die Annahme des Issues.** Dort steht, der verschwundene
  // Verbrauch gehe „stillschweigend zulasten des Vermieters“. Beim Verbrauchsschlüssel ist die
  // Verteilbasis aber die Summe des **gemessenen** Verbrauchs: Fehlt bei einem Zähler etwas,
  // schrumpfen Zähler und Nenner gemeinsam, und der Rechnungsbetrag wird trotzdem vollständig
  // verteilt. Der Vermieter trägt also nichts, und **ein anderer Mieter zahlt es**.
  //
  // Das ist der schlimmere der beiden Ausgänge: Ein Verlust beim Vermieter wäre ärgerlich, aber
  // niemandem unrecht. Hier bekommt ein Mieter eine zugestellte Abrechnung mit zu viel darauf,
  // und niemandem fällt es auf.
  const db = (readings: Reading[]): Db => ({
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'OG', areaM2: 100, participates: true },
    ],
    tenancies: [
      tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' }),
      tenancy({ id: 't2', unitId: 'u2', tenantName: 'B', start: '2025-01-01' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 200000, key: 'meter', meterType: 'kaltwasser' }],
    meters: [
      { id: 'm1', unitId: 'u1', name: 'A', type: 'kaltwasser', unit: 'm³' },
      { id: 'm2', unitId: 'u2', name: 'B', type: 'kaltwasser', unit: 'm³' },
    ],
    readings,
  })
  const ablesung = (id: string, meterId: string, date: string, value: number): Reading => ({ id, meterId, date, value })
  const beiB = [ablesung('b1', 'm2', '2024-12-31', 0), ablesung('b2', 'm2', '2025-12-31', 100)]
  const anteile = (readings: Reading[]) =>
    Object.fromEntries(computeSettlement(snapshotFromDb(db(readings), 2025)).statements.map((st) => [st.tenantName, st.totalShareCents]))

  const sauber = anteile([ablesung('a1', 'm1', '2024-12-31', 0), ablesung('a2', 'm1', '2025-12-31', 100), ...beiB])
  assert.deepEqual(sauber, { A: 100000, B: 100000 }, 'die Ausgangsrechnung stimmt nicht mehr')

  // Derselbe Bestand, nur mit einer korrigierten Ablesung am 30.06.: A misst 90 statt 100.
  const mitDoppelung = [
    ablesung('a1', 'm1', '2024-12-31', 0),
    ablesung('a2', 'm1', '2025-06-30', 50),
    ablesung('a3', 'm1', '2025-06-30', 60),
    ablesung('a4', 'm1', '2025-12-31', 100),
    ...beiB,
  ]
  assert.deepEqual(anteile(mitDoppelung), { A: 94737, B: 105263 }, 'die gemessene Verschiebung stimmt nicht mehr')
  // Der Vermieter trägt in beiden Fällen nichts - die Annahme des Issues war falsch.
  assert.equal(computeSettlement(snapshotFromDb(db(mitDoppelung), 2025)).landlord.totalCents, 0)
  // Und genau darüber meldet sich der Zähler.
  assert.equal(consumptionOverview(snapshotFromDb(db(mitDoppelung), 2025)).find((z) => z.meterId === 'm1')?.warnings.length, 1)
})

test('Drei Ablesungen am selben Tag: eine Meldung, nicht zwei (#69)', () => {
  // Je Paar gemeldet stünde hier zweimal wortgleich dasselbe, und das Wort „zwei“ stimmte nicht.
  const drei = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-06-30', value: 150 },
    { date: '2025-06-30', value: 160 },
    { date: '2025-06-30', value: 170 },
    { date: '2025-12-31', value: 200 },
  ])
  const { warnings } = meterSegments(drei)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /um 20,/, warnings[0])

  // Heben sich die Sprünge desselben Tages auf, fehlt nichts, und es gibt zu Recht keine Meldung.
  const hebtSichAuf = readingsOf('m1', [
    { date: '2024-12-31', value: 100 },
    { date: '2025-06-30', value: 150 },
    { date: '2025-06-30', value: 160 },
    { date: '2025-06-30', value: 150 },
    { date: '2025-12-31', value: 200 },
  ])
  assert.deepEqual(meterSegments(hebtSichAuf).warnings, [])
  assert.ok(Math.abs(consumptionInPeriod(hebtSichAuf, '2025-01-01', '2025-12-31') - 100) < 1e-9)
})

test('Zwei Ablesungen am selben Tag: kleine Unterschiede werden nicht zu null gerundet (#69)', () => {
  // Ein Wasserzähler zeigt drei Nachkommastellen. Mit zwei Stellen meldete die Warnung einen
  // „Unterschied von 0“ und widerspräche sich selbst.
  const fein = readingsOf('m1', [
    { date: '2024-12-31', value: 150.001 },
    { date: '2025-06-30', value: 150.004 },
    { date: '2025-06-30', value: 150.008 },
  ])
  const { warnings } = meterSegments(fein)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /0,004/, warnings[0])
  // Das Datum deutsch, wie in der Meldung zum Zählerwechsel (#142).
  assert.match(warnings[0], /am 30\.06\.2025/, warnings[0])
})

test('Zählerwechsel ohne Endstand des alten Geräts: Meldung statt negativem Verbrauch (#83)', () => {
  // **Gemessen minus 910 für ein Jahr, und nichts hielt das auf.** Der Endstand des alten Geräts
  // steht in `oldEndValue`. Fehlt er, las die Berechnung ihn mit `?? 0` als Null, und aus einem
  // Zählerstand von 980 wurde ein Segment von minus 980. Ein negativer Verbrauch ist nicht bloß
  // eine falsche Zahl: Beim Verbrauchsschlüssel geht er in die Verteilbasis ein und verschiebt
  // die Anteile aller Mieter.
  //
  // Die Oberfläche verlangt den Endstand, sobald der Wechsel angehakt ist. Über die
  // Schnittstelle, über eine von Hand bearbeitete Datei und über ein fremdes Backup kommt der
  // Eintrag trotzdem herein, und das Schema lässt die Spalte leer.
  const ohneEndstand = readingsOf('m1', [
    { date: '2024-12-31', value: 950 },
    { date: '2025-06-30', value: 3, replacement: true },
    { date: '2025-12-31', value: 40 },
  ])
  const { warnings, segments } = meterSegments(ohneEndstand)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /Endstand/)
  // Das Datum deutsch wie überall in der Oberfläche, nicht in ISO-Form (#142).
  assert.match(warnings[0], /am 30\.06\.2025/)
  assert.doesNotMatch(warnings[0], /2025-06-30/)

  // Der Verbrauch des alten Geräts bis zum Wechsel ist unbekannt und wird nicht erfunden; das
  // neue Gerät rechnet ganz normal weiter.
  assert.equal(segments.length, 1, JSON.stringify(segments))
  assert.ok(Math.abs(consumptionInPeriod(ohneEndstand, '2025-01-01', '2025-12-31') - 37) < 1e-9)
  // Vor allem: nichts Negatives mehr.
  assert.ok(consumptionInPeriod(ohneEndstand, '2025-01-01', '2025-12-31') >= 0)
})

test('Zählerwechsel ohne Endstand: auch das kostet einen Mieter Geld (#83)', () => {
  // **Dieselbe Mechanik wie bei #69, und sie gehört auch hier hingeschrieben.** Der fehlende
  // Verbrauch geht nicht dem Vermieter verloren: Beim Verbrauchsschlüssel ist die Verteilbasis
  // die Summe des gemessenen Verbrauchs, und der Rechnungsbetrag wird trotzdem vollständig
  // verteilt. Gemessen an zwei Wohnungen mit 2.000 € Wasser: Fehlt der Endstand bei Mieter A,
  // sinkt sein Anteil von 802,40 € auf 540,15 €, und **Mieter B zahlt 1.459,85 € statt
  // 1.197,60 €**, also 262,25 € zu viel. Der Vermieter trägt in beiden Fällen nichts.
  //
  // Die Meldung ist deshalb kein Beiwerk, sondern das Einzige, was den Vermieter darauf stößt:
  // Auf der Abrechnung selbst liest sich der Rechenweg völlig plausibel.
  const db = (readings: Reading[]): Db => ({
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'OG', areaM2: 100, participates: true },
    ],
    tenancies: [
      tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' }),
      tenancy({ id: 't2', unitId: 'u2', tenantName: 'B', start: '2025-01-01' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 200000, key: 'meter', meterType: 'kaltwasser' }],
    meters: [
      { id: 'm1', unitId: 'u1', name: 'A', type: 'kaltwasser', unit: 'm³' },
      { id: 'm2', unitId: 'u2', name: 'B', type: 'kaltwasser', unit: 'm³' },
    ],
    readings,
  })
  const ablesung = (id: string, meterId: string, date: string, value: number, mehr: Partial<Reading> = {}): Reading =>
    ({ id, meterId, date, value, ...mehr })
  const beiB = [ablesung('b1', 'm2', '2024-12-31', 0), ablesung('b2', 'm2', '2025-12-31', 100)]
  const anteile = (readings: Reading[]) =>
    Object.fromEntries(computeSettlement(snapshotFromDb(db(readings), 2025)).statements.map((st) => [st.tenantName, st.totalShareCents]))

  const mitEndstand = [
    ablesung('a1', 'm1', '2024-12-31', 950),
    ablesung('a2', 'm1', '2025-06-30', 3, { replacement: true, oldEndValue: 980 }),
    ablesung('a3', 'm1', '2025-12-31', 40),
    ...beiB,
  ]
  assert.deepEqual(anteile(mitEndstand), { A: 80240, B: 119760 }, 'die Ausgangsrechnung stimmt nicht mehr')

  const ohneEndstand = [
    ablesung('a1', 'm1', '2024-12-31', 950),
    ablesung('a2', 'm1', '2025-06-30', 3, { replacement: true }),
    ablesung('a3', 'm1', '2025-12-31', 40),
    ...beiB,
  ]
  assert.deepEqual(anteile(ohneEndstand), { A: 54015, B: 145985 }, 'die gemessene Verschiebung stimmt nicht mehr')
  assert.equal(computeSettlement(snapshotFromDb(db(ohneEndstand), 2025)).landlord.totalCents, 0)
  // Und genau darüber meldet sich der Zähler.
  assert.equal(consumptionOverview(snapshotFromDb(db(ohneEndstand), 2025)).find((z) => z.meterId === 'm1')?.warnings.length, 1)
})

test('Zählerwechsel ohne Endstand am selben Tag: diese Meldung gilt, nicht die über zwei Ablesungen (#83)', () => {
  // **Die Reihenfolge der beiden Prüfungen ist eine Entscheidung und muss gehalten werden.**
  // Gewänne die Prüfung auf den gleichen Tag (#69), entstünde aus dem fehlenden Feld ein
  // `delta` von minus 950, und der Vermieter läse „Die Stände unterscheiden sich um 950“ - eine
  // Zahl, die aus nichts errechnet ist. Genau davor soll die Behebung schützen, und ohne diesen
  // Test bleibt die Reihenfolge unbewacht: nachgemessen blieben bei umgedrehter Reihenfolge
  // alle Tests grün.
  const selberTag = readingsOf('m1', [
    { date: '2025-06-30', value: 950 },
    { date: '2025-06-30', value: 3, replacement: true },
    { date: '2025-12-31', value: 40 },
  ])
  const { warnings } = meterSegments(selberTag)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /Endstand/)
  assert.doesNotMatch(warnings[0], /Mehrere Ablesungen/)
})

test('Zählerwechsel: ein Endstand von 0 ist etwas anderes als keiner (#83)', () => {
  // **Das `?? 0` warf beide Fälle zusammen, und das war der Kern des Fehlers.** Ein ausdrücklich
  // eingetragener Endstand von 0 ist eine Angabe: Der alte Zähler stand auf null, lief also
  // rückwärts, und dafür gibt es die Meldung über negativen Verbrauch. Ein fehlendes Feld ist
  // keine Angabe. Gefragt wird deshalb nach `null` und nicht nach dem Wert.
  const endstandNull = readingsOf('m1', [
    { date: '2024-12-31', value: 950 },
    { date: '2025-06-30', value: 3, replacement: true, oldEndValue: 0 },
    { date: '2025-12-31', value: 40 },
  ])
  const { warnings } = meterSegments(endstandNull)
  assert.equal(warnings.length, 1, warnings.join(' | '))
  assert.match(warnings[0], /Negativer Verbrauch/)
  assert.doesNotMatch(warnings[0], /Endstand des alten/)
  assert.match(warnings[0], /zwischen dem 31\.12\.2024 und dem 30\.06\.2025/, warnings[0])
})

test('Verbrauchsschlüssel: Verteilung nach Wohnungszählern', () => {
  const db = makeDb()
  db.meters = [
    { id: 'm2', unitId: 'u2', type: 'kaltwasser', name: 'WZ OG links', unit: 'm³' },
    { id: 'm3', unitId: 'u3', type: 'kaltwasser', name: 'WZ OG rechts', unit: 'm³' },
  ]
  db.readings = [
    { id: 'r1', meterId: 'm2', date: '2024-12-31', value: 0 },
    { id: 'r2', meterId: 'm2', date: '2025-12-31', value: 60 },
    { id: 'r3', meterId: 'm3', date: '2024-12-31', value: 0 },
    { id: 'r4', meterId: 'm3', date: '2025-12-31', value: 40 },
  ]
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 60000)
  assert.equal(statementOf(s, 't3').totalShareCents, 40000)
  assert.equal(s.landlord.totalCents, 0)
})

test('Verbrauchsschlüssel ohne Ablesungen: Warnung, Betrag an Vermieter', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 50000, key: 'meter', meterType: 'kaltwasser' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 50000)
  assert.equal(s.warnings.length, 1)
})

test('§35a: Lohnanteil wird anteilig je Mieter ausgewiesen', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Gartenpflege', amountCents: 60000, key: 'units', labor35aCents: 30000 })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  assert.equal(a.totalShareCents, 30000) // halbe Kosten (2 Einheiten)
  assert.equal(a.total35aCents, 15000) // halber Lohnanteil
})

// §35a-Lohnanteil mit Restverfahren. Die Mieter bekommen zusammen den Lohnanteil, der auf ihre
// gebuchten Kostenanteile entfällt - kaufmännisch auf den Cent gerundet, nie mehr als der
// Lohnanteil der Rechnung. Gerechnet wird mit dem **ungerundeten** Kostenanteil (#180): Wer 70/220
// der Rechnung trägt, trägt auch 70/220 des Lohnanteils, so wie man es von Hand nachrechnet. Diese
// Summe wird wie die Kosten nach dem größten Rest verteilt, Gleichstand entscheidet die ID des
// Mietverhältnisses.
//
// Handrechnung zum folgenden Test (Gartenpflege, Flächenschlüssel):
//    1. Rechnungsbetrag                          30.000 ct
//    2. Lohnanteil                               10.000 ct
//    3. Kostenanteil je Mietverhältnis           30.000 × 70/220 = 9.545,45 ct (t1 und t2), Eigenanteil
//                                                30.000 × 80/220 = 10.909,09 ct; abgerundet 29.999,
//                                                der Restcent nach dem Restverfahren über alle drei
//                                                Zeilen (#202): gleicher Rest bei t1 und t2, die
//                                                Kennung entscheidet, t1 = 9.546, t2 = 9.545 ct
//    4. Mieter-Lohn gesamt, exakt                10.000 × 140/220 = 6.363,64 ct
//    5. … kaufmännisch gerundet                  6.364 ct (≤ 10.000 ct Lohnanteil)
//    6. exakter Anteil je Mietverhältnis         10.000 × 70/220 = 3.181,82 ct (t1 und t2)
//    7. ganze Cent vor der Restverteilung        3.181 + 3.181 = 6.362 ct → 2 Rest-Cent
//    8. §35a je Mietverhältnis                   t1 = 3.182 ct, t2 = 3.182 ct, Summe 6.364 ct,
//                                                wie von Hand: 100,00 € × 70/220 = 31,82 €
// Bis #180 ging die Rechnung vom gerundeten Kostenanteil aus (10.000 × 9.545/30.000 = 3.181,67 ct,
// Summe 6.363 ct), und t2 bekam 31,81 € bescheinigt, einen Cent unter der Handrechnung. Davor wurde
// je Zeile gerundet, was mehr bescheinigen konnte, als die Rechnung enthält.
test('§35a: Mieter-Lohnanteil kaufmännisch gerundet, Rest-Cent nach Restverfahren (Handrechnung)', () => {
  const make = (order: number[]): Db => ({
    ...emptyDb(),
    units: [
      { id: 'u0', name: 'EG', areaM2: 80, participates: false, selfUsed: true, selfPersons: 2 },
      { id: 'u1', name: 'OG links', areaM2: 70, participates: true },
      { id: 'u2', name: 'OG rechts', areaM2: 70, participates: true },
    ],
    tenancies: order.map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `Mieter ${n}`, persons: 2 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Gartenpflege', amountCents: 30000, key: 'area', labor35aCents: 10000 }],
  })
  for (const order of [[1, 2], [2, 1]]) {
    const s = computeSettlement(snapshotFromDb(make(order), 2025))
    const st = (id: string) => statementOf(s, id)
    assert.equal(st('t1').totalShareCents, 9546, `Reihenfolge ${order.join(', ')}`)
    assert.equal(st('t2').totalShareCents, 9545, `Reihenfolge ${order.join(', ')}`)
    assert.equal(s.selfUsedShareCents, 10909)
    assert.equal(st('t1').total35aCents, 3182, `Reihenfolge ${order.join(', ')}`)
    assert.equal(st('t2').total35aCents, 3182, `Reihenfolge ${order.join(', ')}`)
  }
})

test('§35a (#180): der Lohnanteil folgt dem ungerundeten Kostenanteil, nicht dem auf Cent gerundeten', () => {
  // 1.000 € Hausmeister mit 300 € Lohnanteil, Einzug am 07.11.2025, also 55 von 365 Tagen.
  // Kostenanteil 1.000 € × 55/365 = 150,684… € → 150,68 €. Lohnanteil von Hand: 300 € × 55/365 =
  // 45,205… € → 45,21 €. Aus dem gerundeten Kostenanteil gerechnet kamen 45,20 € heraus.
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'W1', areaM2: 60, participates: true }],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'M1', persons: 1, start: '2025-11-07' })],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 100000, key: 'area', labor35aCents: 30000 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't1').totalShareCents, 15068, 'der Kostenanteil bleibt')
  assert.equal(statementOf(s, 't1').total35aCents, 4521)
})

test('§35a (Durchsicht von #196): der Lohnanteil eines Mieters liegt nie über seinem Kostenanteil', () => {
  // 500 € Hausmeister, ganz Lohn. OG 70 m² und DG 55 m² vermietet, EG 80 m² selbstgenutzt; im DG
  // wohnt t2 erst ab 10.03.2025. Kostenanteil t2: 500 € × 55/205 × 297/365 = 109,154… € → 109,15 €.
  // Lohnanteil von Hand derselbe Betrag, denn die Rechnung ist ganz Lohn. Die erste Fassung von
  // #180 bescheinigte 109,16 € bei einem Kostenanteil von 109,15 €, einen Cent mehr, als t2 bezahlt.
  // Seit #202 wird über alle Zeilen gemeinsam verteilt (exakt t1 17.073,17, t2 10.915,47, Eigenanteil
  // 19.512,20, Leerstand 2.499,16 ct): Der eine Restcent geht an den größten Rest, t2, dessen
  // Kostenanteil damit 109,16 € ist, und der Lohnanteil ist derselbe Betrag.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'og', name: 'OG', areaM2: 70, participates: true },
      { id: 'dg', name: 'DG', areaM2: 55, participates: true },
      { id: 'eg', name: 'EG', areaM2: 80, participates: false, selfUsed: true, selfPersons: 2 },
    ],
    tenancies: [
      tenancy({ id: 't1', unitId: 'og', tenantName: 'M1', persons: 1, start: '2024-01-01' }),
      tenancy({ id: 't2', unitId: 'dg', tenantName: 'M2', persons: 1, start: '2025-03-10' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 50000, key: 'area', labor35aCents: 50000 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  for (const st of s.statements) {
    for (const r of st.rows) assert.ok((r.labor35aCents ?? 0) <= r.shareCents, `${st.tenancyId}: Lohn ${r.labor35aCents} > Anteil ${r.shareCents}`)
  }
  assert.equal(statementOf(s, 't2').totalShareCents, 10916)
  assert.equal(statementOf(s, 't2').total35aCents, 10916)
  assert.equal(statementOf(s, 't1').total35aCents, statementOf(s, 't1').totalShareCents, 'ganz Lohn: Lohnanteil = Kostenanteil')
})

test('§35a (Abnahme rc.1): beim Mieterwechsel je Mieter wie von Hand gerundet, ohne Restcent aus der Summe', () => {
  // 300 € Hausmeister mit 200 € Lohnanteil, Wohnung 45 m² von 165 m², das EG mit 120 m² ist
  // selbstgenutzt. Anna wohnt bis 31.08.2025 (243 Tage), Ben ab 01.09.2025 (122 Tage). Von Hand:
  // Anna 200 € × 45/165 × 243/365 = 36,3138 € → 36,31 €, Ben 200 € × 45/165 × 122/365 = 18,2316 € →
  // 18,23 €. rc.1 rundete die Summe (54,5454 → 54,55 €) und gab den Restcent Anna: 36,32 €.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'w', name: 'Wohnung', areaM2: 45, participates: true },
      { id: 'eg', name: 'EG', areaM2: 120, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: [
      tenancy({ id: 'anna', unitId: 'w', tenantName: 'Anna', persons: 1, start: '2024-01-01', end: '2025-08-31' }),
      tenancy({ id: 'ben', unitId: 'w', tenantName: 'Ben', persons: 1, start: '2025-09-01' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 30000, key: 'area', labor35aCents: 20000 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 'anna').totalShareCents, 5447, 'der Kostenanteil bleibt')
  assert.equal(statementOf(s, 'anna').total35aCents, 3631)
  assert.equal(statementOf(s, 'ben').total35aCents, 1823)
})

test('§35a (S1 der Durchsicht von #201): bei voller Umlage geht kein Lohn-Cent an der Deckelung verloren', () => {
  // 300,00 € mit 299,99 € Lohn auf 40/51/103 m², voll vermietet. Kostenanteile 61,85 / 78,87 /
  // 159,28 €. Das Restverfahren gab einer abgerundeten Zeile den Lohn-Cent, die Deckelung nahm ihn
  // wieder: bescheinigt waren 299,98 €. Er gehört an eine Zeile mit Luft.
  const db: Db = {
    ...emptyDb(),
    units: [40, 51, 103].map((a, n) => ({ id: `u${n}`, name: `W${n}`, areaM2: a, participates: true })),
    tenancies: [0, 1, 2].map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `M${n}`, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 30000, key: 'area', labor35aCents: 29999 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(['t0', 't1', 't2'].map((t) => statementOf(s, t).totalShareCents), [6185, 7887, 15928])
  assert.equal(s.statements.reduce((a, st) => a + st.total35aCents, 0), 29999)
  for (const st of s.statements) assert.ok(st.total35aCents <= st.totalShareCents, st.tenancyId)
})

test('§35a (M1 der Durchsicht von #201): ganz Lohn ist genau der Kostenanteil, auch wenn die Anteile einzeln gerundet sind', () => {
  // 1,00 € Hauswart, ganz Lohn. 67/67/65 m² vermietet, 1 m² selbstgenutzt: Rohanteile 33,5 / 33,5 /
  // 32,5 ct und 0,5 ct Eigenanteil. Bis #202 einzeln gerundet 34/34/33 ct (zusammen 101 ct); seit
  // #202 gemeinsam nach dem Restverfahren, bei gleichem Rest erst der Vermieter, dann die Kennung:
  // 34/33/32 ct und 1 ct Eigenanteil. Bezahlt hat jeder Mieter seinen Kostenanteil, und der ist ganz
  // Lohn.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 67, participates: true },
      { id: 'b', name: 'B', areaM2: 67, participates: true },
      { id: 'c', name: 'C', areaM2: 65, participates: true },
      { id: 'e', name: 'E', areaM2: 1, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: ['a', 'b', 'c'].map((u) => tenancy({ id: `t${u}`, unitId: u, tenantName: u, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: 100, key: 'area', labor35aCents: 100 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  for (const t of ['ta', 'tb', 'tc']) assert.equal(statementOf(s, t).total35aCents, statementOf(s, t).totalShareCents, t)
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => statementOf(s, t).totalShareCents), [34, 33, 32])
})

test('§35a (rc.1): ist die Rechnung ganz Lohn, ist der Lohnanteil genau der Kostenanteil, auch ohne volle Umlage', () => {
  // 300 € Hausmeister, ganz Lohn, nach Fläche über 243,8 m². Anna 62,5 m², Ben 82,5 m², das EG mit
  // 98,8 m² ist selbstgenutzt. Kostenanteil Anna: 300 € × 62,5/243,8 = 76,9073… € → 76,91 €; Ben:
  // 300 € × 82,5/243,8 = 101,5176… € → 101,52 €. Die Rechnung ist ganz Lohn, also ist der Lohnanteil
  // von Hand derselbe Betrag. 0.10.0-rc.1 rundete die Summe (178,4249… → 178,42 €) und verteilte sie
  // nach dem Restverfahren: Anna bekam 76,90 € bescheinigt, einen Cent unter ihrem Kostenanteil.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'Anna', areaM2: 62.5, participates: true },
      { id: 'b', name: 'Ben', areaM2: 82.5, participates: true },
      { id: 'eg', name: 'EG', areaM2: 98.8, participates: false, selfUsed: true, selfPersons: 2 },
    ],
    tenancies: [
      tenancy({ id: 'ta', unitId: 'a', tenantName: 'Anna', persons: 1 }),
      tenancy({ id: 'tb', unitId: 'b', tenantName: 'Ben', persons: 1 }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 30000, key: 'area', labor35aCents: 30000 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 'ta').totalShareCents, 7691, 'der Kostenanteil bleibt')
  assert.equal(statementOf(s, 'tb').totalShareCents, 10152, 'der Kostenanteil bleibt')
  assert.equal(statementOf(s, 'ta').total35aCents, 7691)
  assert.equal(statementOf(s, 'tb').total35aCents, 10152)
})

test('§35a: tragen die Mieter die Rechnung ganz, ergibt ihr Lohnanteil genau den der Rechnung', () => {
  // 300 € mit 200 € Lohnanteil auf drei gleiche Wohnungen: je 66,67 € einzeln gerundet wären 200,01 €
  const db: Db = {
    ...emptyDb(),
    units: [1, 2, 3].map((n) => ({ id: `u${n}`, name: `W${n}`, areaM2: 60, participates: true })),
    tenancies: [1, 2, 3].map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `M${n}`, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Garten', amountCents: 30000, key: 'area', labor35aCents: 20000 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(s.statements.map((x) => [x.tenancyId, x.total35aCents]), [['t1', 6667], ['t2', 6667], ['t3', 6666]])
})

// ---------- Teilbetrag innerhalb der Anteile (#316) ----------
//
// `distributeWithinShares` verallgemeinert den Lohnanteil: Die Steuer, die eine Position enthält, wird
// innerhalb der schon verteilten Anteile mitverteilt, nach demselben Restcent-Verfahren.

const c3Recipients = (sign: 1 | -1): Recipient[] => [
  { key: 'laden', landlord: false, raw: sign * 13333.2 },
  { key: 'w1', landlord: false, raw: sign * 10666.56 },
  { key: 'w2', landlord: false, raw: sign * 9333.24 },
]
const round4 = (x: number) => Math.round(x * 10000) / 10000

test('Steuer innerhalb der Anteile: Restcent an den Laden (Fall C3)', () => {
  // Allgemeinstrom 333,33 € brutto, darin 53,22 €, nach Fläche 100/80/70 m².
  const r = c3Recipients(1)
  const shares = distributeCents(33333, r)
  assert.deepEqual(shares, [13333, 10667, 9333])
  const d = distributeWithinShares(5322, 33333, r, shares)
  assert.deepEqual(d.cents, [2129, 1703, 1490])
  assert.deepEqual(d.exact.map(round4), [2128.8, 1703.04, 1490.16])
})

test('Steuer innerhalb der Anteile: Gutschrift spiegelbildlich', () => {
  const r = c3Recipients(-1)
  const shares = distributeCents(-33333, r)
  assert.deepEqual(shares, [-13333, -10667, -9333])
  const d = distributeWithinShares(-5322, -33333, r, shares)
  assert.deepEqual(d.cents, [-2129, -1703, -1490])
  assert.deepEqual(d.exact.map(round4), [-2128.8, -1703.04, -1490.16])
})

// Der Rumpf von `distributeLaborCents` vor #316, unverändert als Maßstab: Für positive Beträge muss
// die neue Funktion genau dasselbe ergeben, sonst verschöbe sich ein bescheinigter Lohnanteil.
function laborBefore316(laborCents: number, totalCents: number, recipients: Recipient[], shares: number[]): { cents: number[], exact: number[] } {
  const exact = recipients.map((r) => {
    const e = cleanRaw(r.raw)
    return laborCents === totalCents ? e : cleanRaw((e * laborCents) / totalCents)
  })
  const caps = shares.map((s) => Math.max(0, s))
  const cents = exact.map((l, k) => (l > 0 ? Math.min(Math.floor(l), caps[k]) : 0))
  let rest = laborCents - cents.reduce((a, b) => a + b, 0)
  const frac = (v: number[], k: number) => v[k] - Math.floor(v[k])
  const values = exact.map((l) => Math.max(0, l))
  const order = values.map((_, k) => k).filter((k) => values[k] !== 0).sort((i, j) => {
    const d = frac(values, j) - frac(values, i)
    if (Math.abs(d) > 1e-9) return d
    if (recipients[i].landlord !== recipients[j].landlord) return recipients[i].landlord ? -1 : 1
    return compareText(recipients[i].key, recipients[j].key)
  })
  for (const k of order) {
    if (rest <= 0) break
    if (cents[k] < Math.min(Math.ceil(exact[k]), caps[k])) { cents[k]++; rest-- }
  }
  for (const k of order) {
    if (rest <= 0) break
    const give = Math.min(caps[k] - cents[k], rest)
    if (give > 0) { cents[k] += give; rest -= give }
  }
  return { cents, exact }
}

test('Steuer innerhalb der Anteile: gleich wie der Lohnanteil für positive Beträge', () => {
  const rnd = makeRng(316)
  for (let n = 0; n < 2000; n++) {
    const total = 1 + Math.floor(rnd() * 500000)
    const part = rnd() < 0.1 ? total : Math.floor(rnd() * (total + 1))
    const count = 1 + Math.floor(rnd() * 6)
    const weights = Array.from({ length: count }, () => (rnd() < 0.1 ? 0 : 1 + Math.floor(rnd() * 200)))
    if (!weights.some((w) => w > 0)) weights[0] = 1
    const sum = weights.reduce((a, b) => a + b, 0)
    const recipients: Recipient[] = weights.map((w, k) => ({ key: `r${k}`, landlord: k === count - 1 && rnd() < 0.5, raw: (total * w) / sum }))
    const shares = distributeCents(total, recipients)
    assert.deepEqual(distributeWithinShares(part, total, recipients, shares), laborBefore316(part, total, recipients, shares), `Fall ${n}`)
  }
  assert.equal(distributeLaborCents, distributeWithinShares)
})

test('§35a: ungültiger Lohnanteil (negativ oder über dem Rechnungsbetrag) wird nicht bescheinigt, sondern gemeldet', () => {
  for (const labor of [-3000, 70000]) {
    const db = makeDb()
    db.costItems.push({ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Garten', amountCents: 60000, key: 'units', labor35aCents: labor })
    const s = computeSettlement(snapshotFromDb(db, 2025))
    assert.deepEqual(s.statements.map((x) => x.total35aCents), [0, 0], `Lohnanteil ${labor}`)
    assert.equal(statementOf(s, 't2').totalShareCents, 30000) // Kosten bleiben unberührt
    assert.deepEqual(s.warnings, ['„Garten“: der §35a-Lohnanteil muss zwischen 0 und dem Rechnungsbetrag liegen - es wird kein Lohnanteil bescheinigt.'])
  }
})

test('§35a: eine Position ohne Lohnanteil löst keine §35a-Meldung aus, auch mit negativem Betrag', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Gutschrift', amountCents: -5000, key: 'units' })
  assert.deepEqual(computeSettlement(snapshotFromDb(db, 2025)).warnings, [])
})

test('§35a bei einer Gutschrift (#139): ein Lohnanteil wird nicht bescheinigt, sondern gemeldet', () => {
  // Das Kostenformular lehnt ihn ab; hereinkommen kann er noch über die API. Dann bescheinigt die
  // Berechnung nichts und sagt es, statt den Lohnanteil gegen den negativen Betrag zu verteilen.
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Gutschrift Garten', amountCents: -5400, key: 'units', labor35aCents: 1000 })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(s.statements.map((x) => x.total35aCents), [0, 0])
  assert.deepEqual(s.warnings, ['„Gutschrift Garten“: der §35a-Lohnanteil muss zwischen 0 und dem Rechnungsbetrag liegen - es wird kein Lohnanteil bescheinigt.'])
})

test('Vorschlag neue Vorauszahlung: ein Zwölftel, auf volle Euro gerundet', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 290050, key: 'units' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  // 1450,25 € / 12 = 120,85 € → 121 €
  assert.equal(a.suggestedMonthlyCents, 12100)
})

// #134: Die Kosten fallen künftig für zwölf Monate an. Wer erst im Jahr einzog, hat einen Anteil
// für weniger Tage; ein Zwölftel davon wäre zu wenig und führte im Folgejahr zur Nachzahlung.
const teiljahr = (start: string, end: string | null): Db => ({
  ...emptyDb(),
  units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
  tenancies: [tenancy({ id: 't', unitId: 'a', tenantName: 'M', start, end, personHistory: [{ from: start, persons: 1 }] })],
  // 2025 hat 365 Tage, ab 01.03. sind es 306; ein Anteil von 730,56 € wie im Issue entsteht aus
  // 871,42 € × 306/365 (Flächenschlüssel, einzige Wohnung, also Tagesanteil).
  costItems: [{ id: 'c', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 87142, key: 'area' }],
})

test('Vorschlag neue Vorauszahlung bei Einzug im Jahr: auf das volle Jahr hochgerechnet', () => {
  const st = statementOf(computeSettlement(snapshotFromDb(teiljahr('2025-03-01', null), 2025)), 't')
  assert.equal(st.totalShareCents, 73056)
  // 730,56 € × 365/306 / 12 = 72,62 € → 73 €, nicht 61 €
  assert.equal(st.suggestedMonthlyCents, 7300)
})

test('Vorschlag neue Vorauszahlung: nie negativ, auch wenn Gutschriften überwiegen (Integrationsdurchsicht)', () => {
  const db = teiljahr('2020-01-01', null)
  db.costItems = [{ id: 'g', year: 2025, category: 'Grundsteuer', description: 'Erstattung', amountCents: -60000, key: 'area' }]
  const st = statementOf(computeSettlement(snapshotFromDb(db, 2025)), 't')
  assert.equal(st.totalShareCents, -60000)
  assert.equal(st.suggestedMonthlyCents, 0)
})

test('Vorschlag neue Vorauszahlung bei Auszug im Jahr: keiner', () => {
  const st = statementOf(computeSettlement(snapshotFromDb(teiljahr('2020-01-01', '2025-08-31'), 2025)), 't')
  assert.ok(st.totalShareCents > 0)
  assert.equal(st.suggestedMonthlyCents, 0)
})

test('Vorschlag neue Vorauszahlung bei Auszug zum 31.12.: keiner, es gibt keine künftige Vorauszahlung', () => {
  const st = statementOf(computeSettlement(snapshotFromDb(teiljahr('2020-01-01', '2025-12-31'), 2025)), 't')
  assert.ok(st.totalShareCents > 0)
  assert.equal(st.suggestedMonthlyCents, 0)
})

test('Mietkonto: Soll = Kaltmiete + Vorauszahlung, Zahlungen füllen Monate der Reihe nach', () => {
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG links', areaM2: 90, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'Familie A', start: '2025-01-01',
        personHistory: [{ from: '2025-01-01', persons: 2 }],
        baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
        prepayments: [{ from: '2025-01', monthlyCents: 20000 }],
      }),
    ],
    payments: [
      // 3,5 Monatsmieten = 350.000 ct → Jan–Mär voll, Apr teilweise
      { id: 'p1', tenancyId: 't1', date: '2025-01-05', amountCents: 100000 },
      { id: 'p2', tenancyId: 't1', date: '2025-02-05', amountCents: 100000 },
      { id: 'p3', tenancyId: 't1', date: '2025-03-05', amountCents: 100000 },
      { id: 'p4', tenancyId: 't1', date: '2025-04-05', amountCents: 50000 },
    ],
  }
  const l = rentLedger(snapshotFromDb(db, 2025))
  const r = l.rows[0]
  assert.equal(r.months[0].sollCents, 100000) // 800 + 200 €
  assert.equal(r.sollYearCents, 1200000) // 12 × 1000 €
  assert.equal(r.baseRentYearCents, 960000)
  assert.equal(r.prepaymentYearCents, 240000)
  assert.equal(r.paidYearCents, 350000)
  assert.equal(r.months[0].status, 'paid')
  assert.equal(r.months[2].status, 'paid')
  assert.equal(r.months[3].status, 'partial')
  assert.equal(r.months[3].paidCents, 50000)
  assert.equal(r.months[4].status, 'open')
  assert.equal(r.balanceCents, -850000) // 3.500 − 12.000 €
  assert.equal(l.totals.openCents, 850000)
})

test('Mietkonto: Teiljahr - vor Einzug kein Soll, Monat gilt als gedeckt', () => {
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 90, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'B', start: '2025-07-01',
        personHistory: [{ from: '2025-07-01', persons: 1 }],
        baseRents: [{ from: '2025-07', monthlyCents: 50000 }],
      }),
    ],
  }
  const l = rentLedger(snapshotFromDb(db, 2025))
  const r = l.rows[0]
  assert.equal(r.months[0].sollCents, 0) // Januar vor Einzug
  assert.equal(r.months[0].status, 'paid') // kein Soll → gedeckt
  assert.equal(r.months[6].sollCents, 50000) // Juli
  assert.equal(r.sollYearCents, 300000) // 6 × 500 €
  assert.equal(r.openMonths, 6) // Juli–Dez unbezahlt
})

// ---------- Eigennutzung in der Verteilbasis ----------
// `selfUsed: true` heißt: die Wohnung zählt in die Verteilbasis (Fläche/Einheiten/Personen),
// hat aber kein Mietverhältnis - ihr Anteil landet deshalb im Vermieteranteil (Eigenanteil).

test('Eigennutzung: Flächenschlüssel nimmt die eigene Wohnung in die Basis, der Anteil bleibt beim Vermieter', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  // 2.300 € auf 230 m² (80 + 90 + 60) = 10 €/m²
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 230000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 90000)
  assert.equal(statementOf(s, 't3').totalShareCents, 60000)
  assert.equal(s.landlord.totalCents, 80000) // 80 m² Eigenanteil
})

test('Eigennutzung: Einheitenschlüssel teilt durch drei, ein Drittel trägt der Vermieter', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.costItems.push({ id: 'c1', year: 2025, category: 'Müllabfuhr', description: 'Müll', amountCents: 300000, key: 'units' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 100000)
  assert.equal(statementOf(s, 't3').totalShareCents, 100000)
  assert.equal(s.landlord.totalCents, 100000)
})

test('Eigennutzung: Personenschlüssel zählt die eigenen Personen mit', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.units[0].selfPersons = 3
  // Personentage-Basis: (4 + 3 Mieter + 3 eigene) × 365
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 40000)
  assert.equal(statementOf(s, 't3').totalShareCents, 30000)
  assert.equal(s.landlord.totalCents, 30000)
})

test('Eigennutzung ohne Personenzahl: Warnung beim Personenschlüssel', () => {
  const db = makeDb()
  db.units[0].selfUsed = true // selfPersons fehlt
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0], /Personenzahl/)
  // ohne Personenzahl bleibt die Verteilung wie zuvor (nur Mieter)
  assert.equal(s.landlord.totalCents, 0)
})

test('Eigennutzung und Leerstand werden im Vermieteranteil getrennt ausgewiesen', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.tenancies[1].end = '2025-03-31' // die zweite vermietete Wohnung steht ab April leer
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 230000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.selfUsedShareCents, 80000) // 80 von 230 m², ganzjährig
  assert.ok(s.landlord.totalCents > s.selfUsedShareCents) // zusätzlich der Leerstand
})

test('Ohne Eigennutzungs-Kennzeichen bleibt die Verteilung wie bisher (Bestandsdaten)', () => {
  const db = makeDb() // units[0]: participates false, selfUsed nicht gesetzt
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 230000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  // Basis bleiben die 150 m² der vermieteten Wohnungen
  assert.equal(statementOf(s, 't2').totalShareCents, 138000)
  assert.equal(s.landlord.totalCents, 0)
})

test('Zählerschlüssel: Verbrauch einer nicht beteiligten Wohnung bleibt in der Basis', () => {
  // Ein Zählerstand belegt Verbrauch innerhalb der abgerechneten Menge - er zählt
  // deshalb unabhängig vom Beteiligungs-Kennzeichen in die Basis (Anteil → Vermieter).
  const db = makeDb()
  db.meters = [
    { id: 'm1', unitId: 'u1', type: 'kaltwasser', name: 'WZ EG', unit: 'm³' },
    { id: 'm2', unitId: 'u2', type: 'kaltwasser', name: 'WZ OG links', unit: 'm³' },
  ]
  db.readings = [
    { id: 'r1', meterId: 'm1', date: '2024-12-31', value: 0 },
    { id: 'r2', meterId: 'm1', date: '2025-12-31', value: 40 },
    { id: 'r3', meterId: 'm2', date: '2024-12-31', value: 0 },
    { id: 'r4', meterId: 'm2', date: '2025-12-31', value: 60 },
  ]
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'meter', meterType: 'kaltwasser' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 60000)
  assert.equal(s.landlord.totalCents, 40000)
})

test('Direktzuordnung an eine nicht vermietete Wohnung bleibt vollständig beim Vermieter', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  // Die Wohnung war bis Ende März vermietet und wird danach selbst genutzt
  db.tenancies.push(tenancy({ id: 't1', unitId: 'u1', tenantName: 'Vormieter', persons: 2, end: '2025-03-31' }))
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Direkt', amountCents: 100000, key: 'direct', directUnitId: 'u1' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.statements.reduce((a, x) => a + x.totalShareCents, 0), 0) // die Wohnung ist nicht beteiligt
  assert.equal(s.landlord.totalCents, 100000) // kein Cent darf unterwegs verschwinden
  assert.equal(s.selfUsedShareCents, 100000)
})

test('Direktzuordnung auf eine gelöschte Wohnung: Warnung, Betrag beim Vermieter', () => {
  const db = makeDb()
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Verwaist', amountCents: 40000, key: 'direct', directUnitId: 'weg' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 40000)
  assert.equal(s.warnings.length, 1)
})

test('Eine Wohnung, die vermietet und als Eigennutzung markiert ist, gilt als vermietet', () => {
  const db = makeDb()
  db.units[1].selfUsed = true // widersprüchliche Kennzeichen
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 150000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 90000)
  assert.equal(s.selfUsedShareCents, 0) // kein Eigenanteil an einer vermieteten Wohnung
})

test('Negative Personenzahl der eigenen Wohnung zählt wie „nicht hinterlegt“', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.units[0].selfPersons = -5 // aus einem von Hand bearbeiteten Datenbestand
  db.costItems.push({ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 100000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.statements.reduce((a, x) => a + x.totalShareCents, 0), 100000)
  assert.equal(s.landlord.totalCents, 0) // keine negative Verteilbasis, kein negativer Anteil
  assert.equal(s.warnings.length, 1)
})

test('Eigennutzung ohne Wohnfläche: Warnung beim Flächenschlüssel', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.units[0].areaM2 = 0 // Wohnfläche noch nicht erfasst
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 100000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0], /Wohnfläche/)
})

// ---------- Vereinbarter Prozentschlüssel ----------

test('Prozentschlüssel: vereinbarte Anteile, der Rest trägt der Vermieter', () => {
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Hausmeister',
    amountCents: 100000, key: 'custom', customShares: { u2: 60, u3: 30 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 60000)
  assert.equal(statementOf(s, 't3').totalShareCents, 30000)
  assert.equal(s.landlord.totalCents, 10000) // vereinbarter Eigenanteil
})

test('Prozentschlüssel: 100 % werden centgenau verteilt', () => {
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Krumme Summe',
    amountCents: 100001, key: 'custom', customShares: { u2: 33.33, u3: 66.67 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  const a = statementOf(s, 't2')
  const b = statementOf(s, 't3')
  assert.equal(a.totalShareCents + b.totalShareCents, 100001)
  assert.equal(s.landlord.totalCents, 0)
})

test('Prozentschlüssel: Teiljahr wird tagesanteilig gekürzt', () => {
  const db = makeDb()
  db.tenancies[1].end = '2025-03-31' // Familie B zieht Ende März aus
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Wartung',
    amountCents: 100000, key: 'custom', customShares: { u2: 50, u3: 50 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 50000)
  assert.equal(statementOf(s, 't3').totalShareCents, Math.round(50000 * (90 / 365)))
  assert.equal(
    s.statements.reduce((a, x) => a + x.totalShareCents, 0) + s.landlord.totalCents,
    100000,
  )
})

test('Prozentschlüssel über 100 %: Warnung, keine Verteilung', () => {
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Zu viel',
    amountCents: 100000, key: 'custom', customShares: { u2: 60, u3: 60 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  // Niemals mehr verteilen als die Rechnung hergibt - sonst wären auch die §35a-Anteile zu hoch
  assert.equal(s.statements.reduce((a, x) => a + x.totalShareCents, 0), 0)
  assert.equal(s.landlord.totalCents, 100000)
  assert.match(s.warnings[0], /100/)
})

test('Prozentschlüssel mit gelöschter Wohnung: Warnung, verfallener Anteil beim Vermieter', () => {
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Gartenpflege', description: 'Verwaist',
    amountCents: 100000, key: 'custom', customShares: { u2: 50, weg: 30 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 50000)
  assert.equal(s.landlord.totalCents, 50000)
  assert.equal(s.warnings.length, 1)
  assert.match(s.warnings[0], /gelöschte Wohnung/)
})

test('Prozentschlüssel: Anteil einer nicht beteiligten Wohnung wird beim Namen genannt', () => {
  // Die Wohnung existiert, gehört aber nicht zur Abrechnungseinheit - die Warnung darf sie
  // nicht als gelöscht bezeichnen, sonst sucht man an der falschen Stelle.
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Vereinbart',
    amountCents: 100000, key: 'custom', customShares: { u1: 30, u2: 70 },
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.match(s.warnings[0], /EG \(Eigennutzung\)/)
  assert.doesNotMatch(s.warnings[0], /gelöscht/)
})

test('Prozentschlüssel ohne Anteile: Warnung, Betrag an den Vermieter', () => {
  const db = makeDb()
  db.costItems.push({
    id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Ohne Anteile',
    amountCents: 50000, key: 'custom',
  })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 50000)
  assert.equal(s.warnings.length, 1)
})

// Fehlende Verteilbasis. Fehlt der Basiswert einer Wohnung (Fläche, Personen), verteilt der
// Schlüssel deren Anteil still auf die übrigen Wohnungen - die anderen Mieter zahlen mit.
// Fehlt er überall, geht der Betrag an den Vermieter. Beides soll gemeldet werden, und zwar
// nur dann, wenn sich etwas beheben lässt: Leerstand und Eigennutzung sind reguläre Fälle.
// Das Formular erzwingt Fläche > 0 und mindestens eine Person; fehlende Werte stammen aus
// Altbeständen oder von Hand bearbeiteten Daten.

test('Flächenschlüssel ohne jede Wohnfläche: eine Meldung je Position, Betrag beim Vermieter', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  for (const u of db.units) dropArea(u)
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  // Nicht umlagefähige Kosten landen ohnehin beim Vermieter - dort ist das keine Meldung wert
  db.costItems.push({ id: 'c2', year: 2025, category: 'Nicht umlagefähig', description: 'Dachreparatur', amountCents: 50000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 140000)
  // Keine zusätzliche Meldung zur Eigennutzung („verteilt nur auf die Mieter“) - verteilt wird nichts
  assert.deepEqual(s.warnings, ['„Grundsteuer“: für keine Wohnung ist eine Wohnfläche hinterlegt - Betrag geht an den Vermieter.'])
})

test('Personenschlüssel ohne jede Personenzahl: eine Meldung je Position, Betrag beim Vermieter', () => {
  const db = makeDb()
  db.units[0].selfUsed = true // ohne selfPersons
  for (const t of db.tenancies) t.persons = 0
  db.costItems.push({ id: 'c1', year: 2025, category: 'Müllabfuhr', description: 'Müll', amountCents: 30000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 30000)
  assert.equal(s.warnings[0], '„Müll“: für die vermieteten Wohnungen sind keine Personen hinterlegt - Betrag geht an den Vermieter.')
  // Dazu die fehlende Angabe an der eigenen Wohnung: Bis sie da ist, ist der Betrag in der Anlage V privat (#1424).
  assert.deepEqual(s.notices.map((n) => n.code), ['item.no-basis', 'basis.self-no-persons'])
  assert.match(s.warnings[1] ?? '', /^Für EG \(Eigennutzung\) .* fehlt die Personenzahl Ihres Haushalts\. .* 300,00 €/)
})

test('Einheitenschlüssel ohne Wohnung in der Abrechnungseinheit: Meldung, Betrag beim Vermieter', () => {
  const db = makeDb()
  for (const u of db.units) u.participates = false
  db.costItems.push({ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: 24000, key: 'units' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 24000)
  // #1287: dazu je Mietverhältnis die Auskunft, dass seine Wohnung außen vor bleibt
  assert.deepEqual(s.notices.map((n) => n.code), ['usage.tenancy-outside', 'usage.tenancy-outside', 'item.no-basis'])
  assert.equal(s.warnings.at(-1), '„Hauswart“: keine Wohnung gehört zur Abrechnungseinheit - Betrag geht an den Vermieter.')
})

test('Vermietete Wohnung ohne Wohnfläche: Meldung nennt die Wohnung, einmal im Jahr', () => {
  const db = makeDb()
  db.units[2].areaM2 = 0 // OG rechts
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  db.costItems.push({ id: 'c2', year: 2025, category: 'Versicherung', description: 'Gebäudeversicherung', amountCents: 60000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  // So rechnet es heute: OG links trägt alles - genau das muss auffallen
  assert.equal(statementOf(s, 't2').totalShareCents, 150000)
  assert.deepEqual(s.warnings, ['Für die Einheit OG rechts ist keine Wohnfläche hinterlegt - der Flächenschlüssel verteilt ihren Anteil auf die übrigen Wohnungen.'])
  // Durchsicht zu #135: Wohnt dort jemand, ist 0 m² eine vergessene Fläche und keine Garage.
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.unit-no-area', 'warning']])
})

test('Vermietete Wohnungen ohne Fläche, Eigennutzung mit Fläche: Meldung nennt die vermieteten Wohnungen', () => {
  const db = makeDb()
  db.units[0].selfUsed = true // EG, 80 m²
  db.units[1].areaM2 = 0
  db.units[2].areaM2 = 0
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 90000)
  assert.deepEqual(s.warnings, ['Für die Einheiten OG links und OG rechts ist keine Wohnfläche hinterlegt - der Flächenschlüssel verteilt ihren Anteil auf die übrigen Wohnungen.'])
})

test('Leerstehende Wohnung ohne Fläche: Meldung, sonst tragen die Mieter ihren Anteil mit', () => {
  const db = makeDb()
  const dg: Unit = { id: 'u4', name: 'DG', areaM2: 0, participates: true }
  dropArea(dg) // in der Datei steht areaM2 gar nicht, und es gibt kein Mietverhältnis
  db.units.push(dg)
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 0)
  // Ohne jedes Mietverhältnis ist 0 m² keine Angabe, sonst wanderte der Anteil des Leerstands still
  // zu den Mietern; eine leere Garage warnt dann eben, das ist der billigere Irrtum (#135).
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.unit-no-area', 'warning']])
  assert.deepEqual(s.warnings, ['Für die Einheit DG ist keine Wohnfläche hinterlegt - der Flächenschlüssel verteilt ihren Anteil auf die übrigen Wohnungen.'])
})

test('Fehlt das Feld areaM2 bei einer vermieteten Wohnung ganz: keine Ausnahme, sondern eine Meldung', () => {
  const db = makeDb()
  dropArea(db.units[2])
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90000, key: 'area' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't3').totalShareCents, 0)
  assert.deepEqual(s.warnings, ['Für die Einheit OG rechts ist keine Wohnfläche hinterlegt - der Flächenschlüssel verteilt ihren Anteil auf die übrigen Wohnungen.'])
})

test('Mietverhältnis ohne Personen: Meldung nennt Mieter und Wohnung', () => {
  const db = makeDb()
  db.tenancies[1].persons = 0 // Familie B, OG rechts
  db.costItems.push({ id: 'c1', year: 2025, category: 'Müllabfuhr', description: 'Müll', amountCents: 30000, key: 'persons' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't2').totalShareCents, 30000)
  assert.deepEqual(s.warnings, ['Für Familie B (OG rechts) ist keine Personenzahl hinterlegt - der Personenschlüssel verteilt deren Anteil auf die übrigen Wohnungen.'])
  assert.deepEqual(s.notices.map((n) => [n.code, n.level]), [['basis.tenancy-no-persons', 'warning']])
})

test('Direktzuordnung auf eine ganzjährig leerstehende Wohnung: regulärer Fall, keine Meldung', () => {
  const db = makeDb()
  db.units.push({ id: 'u4', name: 'DG', areaM2: 50, participates: true })
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Rauchmelder DG', amountCents: 8000, key: 'direct', directUnitId: 'u4' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 8000)
  assert.deepEqual(s.warnings, [])
})

test('Direktzuordnung auf eine Wohnung außerhalb der Abrechnungseinheit: Meldung, Betrag beim Vermieter', () => {
  const db = makeDb() // u1 ist weder vermietet noch als Eigennutzung gekennzeichnet
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Rauchmelder EG', amountCents: 8000, key: 'direct', directUnitId: 'u1' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 8000)
  assert.deepEqual(s.warnings, ['„Rauchmelder EG“: die direkt zugeordnete Wohnung EG (Eigennutzung) gehört nicht zur Abrechnungseinheit - Betrag geht an den Vermieter.'])
})

test('Direktzuordnung auf die selbstgenutzte Wohnung: Eigenanteil, keine Meldung', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.costItems.push({ id: 'c1', year: 2025, category: 'Sonstige Betriebskosten', description: 'Rauchmelder EG', amountCents: 8000, key: 'direct', directUnitId: 'u1' })
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 8000)
  assert.equal(s.selfUsedShareCents, 8000)
  assert.deepEqual(s.warnings, [])
})

test('Leerstand im ganzen Haus ist keine fehlende Verteilbasis: keine Meldung', () => {
  const db = makeDb()
  db.tenancies = []
  // Ohne Mietverhältnis gibt es auch keine Personentage - das ist Leerstand, kein Datenmangel
  const keys: LegacyCostKey[] = ['area', 'units', 'persons']
  for (const key of keys) {
    db.costItems.push({ id: key, year: 2025, category: 'Grundsteuer', description: key, amountCents: 90000, key })
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.landlord.totalCents, 270000)
  assert.deepEqual(s.warnings, [])
})

test('Steuer (Anlage V): Einnahmen aus Mietkonto, Werbungskosten nach Gruppen, Überschuss', () => {
  const db: Db = {
    ...emptyDb(),
    units: [
      // Das Kennzeichen stand hier nicht, obwohl der Name es sagt. Solange die Übersicht
      // zweiwertig fragte, fiel das nicht auf - genau der Befund aus #68.
      { id: 'u1', name: 'EG (Eigennutzung)', areaM2: 100, participates: false, selfUsed: true, selfPersons: 2 },
      { id: 'u2', name: 'OG', areaM2: 100, participates: true },
    ],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u2', tenantName: 'A', start: '2025-01-01',
        personHistory: [{ from: '2025-01-01', persons: 2 }],
        baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
        prepayments: [{ from: '2025-01', monthlyCents: 20000 }],
      }),
    ],
    payments: [
      // nur 11 von 12 Monaten gezahlt → Soll 1.200.000, Ist 1.100.000
      { id: 'p1', tenancyId: 't1', date: '2025-01-05', amountCents: 1100000 },
    ],
    costItems: [
      { id: 'c1', year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 50000, key: 'units' },
      { id: 'c2', year: 2025, category: 'Müllabfuhr', description: 'Müll', amountCents: 30000, key: 'persons' },
      { id: 'c3', year: 2025, category: 'Gartenpflege', description: 'Garten', amountCents: 20000, key: 'units', labor35aCents: 12000 },
      { id: 'c4', year: 2024, category: 'Grundsteuer', description: 'Vorjahr', amountCents: 99999, key: 'units' },
    ],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.income.baseRentSollCents, 960000) // 12 × 800 €
  assert.equal(r.income.prepaymentSollCents, 240000) // 12 × 200 €
  assert.equal(r.income.sollCents, 1200000)
  assert.equal(r.income.paidCents, 1100000)
  // Werbungskosten: nur 2025, gruppiert
  assert.equal(r.expenses.totalCents, 100000) // 500 + 300 + 200 €
  assert.equal(r.expenses.labor35aCents, 12000)
  assert.equal(groupOf(r, 'Grundsteuer & öffentliche Abgaben').amountCents, 50000)
  assert.equal(groupOf(r, 'Laufende Betriebskosten').amountCents, 50000) // Müll + Garten
  // Überschuss aus dem abziehbaren Teil (#163): Die eigene Wohnung trägt laut Abrechnung die
  // Hälfte jeder Position (1 von 2 Einheiten, 2 von 4 Personen), privat sind also 500 €.
  assert.equal(r.expenses.privateCents, 50000)
  assert.equal(r.expenses.deductibleCents, 50000)
  assert.equal(r.surplusSollCents, 1150000) // 1.200.000 − 50.000
  assert.equal(r.surplusPaidCents, 1050000) // 1.100.000 − 50.000
  // gemischte Nutzung: die halbe Fläche ist selbstgenutzt und damit privat
  assert.equal(r.selfOccupiedExists, true)
  assert.equal(r.selfUsedAreaM2, 100)
  assert.equal(r.totalAreaM2, 200)
  assert.equal(r.excludedExists, false)
})

test('Steuer (Anlage V): eine ausgenommene Wohnung ist keine Eigennutzung (#68)', () => {
  // **Die Steuerübersicht prüfte noch zweiwertig**, obwohl es drei Zustände gibt: vermietet,
  // selbstgenutzt und außerhalb der Abrechnungseinheit (`UnitUsage` in shared/types.ts). Gefragt
  // wurde `!u.participates`, und damit schlug eine ausdrücklich ausgenommene Wohnung - etwa eine
  // getrennt abgerechnete Gewerbeeinheit - als Eigennutzung durch. Der Vermieter bekam dann die
  // Aufforderung, den selbstgenutzten Anteil herauszurechnen, obwohl er gar nichts selbst nutzt.
  //
  // Gefragt wird jetzt nach derselben Regel, nach der auch die Abrechnung ihre selbstgenutzten
  // Wohnungen erkennt (`selfUnits` in computeSettlement): `selfUsed` und nicht vermietet.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'Laden', areaM2: 100, participates: false, selfUsed: false },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' })],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.selfOccupiedExists, false, 'eine ausgenommene Wohnung gilt als Eigennutzung')
  assert.equal(r.selfUsedAreaM2, 0, 'eine ausgenommene Wohnung zählt als privat')
  assert.equal(r.totalAreaM2, 200, 'die Gesamtfläche umfasst das ganze Gebäude')
  // Sie ist aber nicht nichts: Der Vermieter soll wissen, dass Mietfuchs sie nicht einordnen kann.
  assert.equal(r.excludedExists, true)
})

test('Steuer (Anlage V): der Flächenanteil misst das Private, nicht das Vermietete (#68)', () => {
  // **Die zweite Frage des Issues, und die Antwort ist: Die Grundmengen dürfen auseinanderlaufen.**
  // Die Verteilbasis der Abrechnung beantwortet „welche Wohnungen teilen sich diese Rechnung“,
  // der steuerliche Flächenanteil beantwortet „wie viel meines Gebäudes ist privat“. Eine
  // getrennt abgerechnete Gewerbeeinheit ist bei der ersten Frage draußen und bei der zweiten
  // Teil des Gebäudes.
  //
  // Gemessen wird deshalb das **Private** und nicht das Vermietete. Nur das ist eindeutig: Ob
  // eine ausgenommene Wohnung vermietet ist, weiß Mietfuchs nicht, ob sie selbstgenutzt ist,
  // sehr wohl. Und die steuerliche Frage ist ohnehin die nach dem privaten Anteil, denn er ist
  // der nicht abziehbare.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'OG', areaM2: 50, participates: false, selfUsed: true, selfPersons: 2 },
      { id: 'u3', name: 'Laden', areaM2: 50, participates: false, selfUsed: false },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' })],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.selfOccupiedExists, true)
  assert.equal(r.excludedExists, true)
  // 50 von 200 m² sind selbstgenutzt. Der Laden zählt nicht dazu, obwohl er nicht vermietet ist,
  // steht aber im Nenner: Die Frage lautet, wie viel des **Gebäudes** privat genutzt wird.
  assert.equal(r.selfUsedAreaM2, 50)
  assert.equal(r.totalAreaM2, 200)
})

test('Steuer (Anlage V): ein Bestand von vor der dreiwertigen Unterscheidung (#68)', () => {
  // **Der Fall, der den naheliegenden Fix zur Verschlechterung machte.** server/src/CLAUDE.md sagt
  // ausdrücklich, dass die Migration in legacy/migrate.ts das Kennzeichen bewusst **nicht** setzt, weil ein
  // gesetztes Kennzeichen die Verteilung bereits abgerechneter Jahre veränderte. Wer seine eigene
  // Wohnung damals nur auf „nicht beteiligt“ gestellt hat, trägt also `participates: false` ohne
  // `selfUsed`. Für die Abrechnung ist das „außerhalb der Abrechnungseinheit“.
  //
  // Der Hinweis muss diesen Vermieter weiterhin erreichen, sonst nimmt die Behebung ausgerechnet
  // dem die Hilfe weg, der sie braucht. Er darf nur nicht mehr behaupten, die Wohnung sei
  // selbstgenutzt - er fordert auf, sie einzuordnen.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'OG (eigene Wohnung, alt erfasst)', areaM2: 100, participates: false },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' })],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.selfOccupiedExists, false, 'ohne gesetztes Kennzeichen wird Eigennutzung behauptet')
  assert.equal(r.excludedExists, true, 'der Hinweis erreicht alte Bestände nicht mehr')
  assert.equal(r.selfUsedAreaM2, 0)
})

test('Steuer (Anlage V): ohne erfasste Fläche wird kein Anteil behauptet (#68)', () => {
  // Erreichbar ist das, weil die Datenbank `area_m2 >= 0` zulässt; nur die Oberfläche lehnt die
  // Null ab. Ein Anteil von 0 wäre dort eine Aussage über etwas, das niemand eingetragen hat,
  // und die Oberfläche lässt den Prozentsatz deshalb weg. Damit sie das kann, muss die
  // Gesamtfläche als eigene Zahl herauskommen und nicht als fertiges Verhältnis.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 0, participates: true },
      { id: 'u2', name: 'OG', areaM2: 0, participates: false, selfUsed: true },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' })],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.totalAreaM2, 0)
  assert.equal(r.selfUsedAreaM2, 0)
  assert.equal(r.selfOccupiedExists, true, 'die Eigennutzung hängt an der Nutzungsart, nicht an der Fläche')
})

test('Steuer (Anlage V): abgeschlossene Abrechnung liefert den eingefrorenen Eigenanteil', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.payments = []
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 230000, key: 'area' })
  db.closedSettlements = [
    { id: 'x', year: 2025, closedAt: '2026-01-05', sentAt: null, settlement: computeSettlement(snapshotFromDb(db, 2025)) },
  ]
  // Nachträgliche Änderung an den Kosten: der eingefrorene Stand bleibt maßgeblich,
  // sonst widersprächen Steuerübersicht und versendete Abrechnung einander.
  db.costItems[0].amountCents = 460000
  assert.equal(taxReport(snapshotFromDb(db, 2025)).selfUsedShareCents, 80000)
})

test('Steuer (Anlage V): auf die eigene Wohnung entfallender Anteil wird ausgewiesen', () => {
  const db = makeDb()
  db.units[0].selfUsed = true
  db.payments = []
  db.costItems.push({ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 230000, key: 'area' })
  const r = taxReport(snapshotFromDb(db, 2025))
  // 80 von 230 m² entfallen auf die eigene Wohnung - dieser Teil ist privat, nicht abziehbar
  assert.equal(r.selfUsedShareCents, 80000)
  assert.equal(r.expenses.totalCents, 230000) // die Werbungskosten selbst bleiben unangetastet
})

test('Steuer (Anlage V): die Jahreskorrektur der Vorauszahlungen wird ausgewiesen (#70)', () => {
  // **Der Befund aus #70, an seinem Ursprung gemessen.** Die Abrechnung setzt die Staffel an
  // und die Jahreskorrektur, wenn sie erfasst ist; maßgeblich ist, was der Mieter für den
  // Abrechnungszeitraum tatsächlich geleistet hat (BGH VIII ZR 240/10 vom 18.05.2011, Rn. 16;
  // VIII ZA 2/08), Soll statt Ist ist ein inhaltlicher Fehler, und eine erteilte Abrechnung lässt
  // sich nach Ablauf der Frist des § 556 Abs. 3 BGB grundsätzlich nicht mehr zulasten des Mieters
  // korrigieren (VIII ZR 133/10, Rn. 12 f.). Die Steuerübersicht dagegen
  // hat bisher nur das vereinbarte Soll geführt. Beide Zahlen standen unkommentiert
  // nebeneinander, und wer sie verglich, hielt eine davon für falsch.
  //
  // Geprüft wird deshalb **gegen die Abrechnung** und nicht gegen eine im Test noch einmal
  // hingeschriebene Zahl: Die Zusage lautet, dass die Steuerübersicht dieselbe Vorauszahlung
  // nennt, die auf der Abrechnung desselben Jahres steht. Rechneten beide getrennt, könnten
  // sie wieder auseinanderlaufen, ohne dass ein Test es merkt.
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 100, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01',
        personHistory: [{ from: '2025-01-01', persons: 2 }],
        baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
        prepayments: [{ from: '2025-01', monthlyCents: 20000 }],
        // Tatsächlich geflossen sind 1.800 € statt der vereinbarten 2.400 €.
        prepaymentOverrides: { '2025': 180000 },
      }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 50000, key: 'units' }],
  }
  const snapshot = snapshotFromDb(db, 2025)
  const r = taxReport(snapshot)

  // Das vereinbarte Soll bleibt, wie es war: Es ist der Abgleich, nicht die steuerliche Zahl.
  assert.equal(r.income.prepaymentSollCents, 240000)
  // Und daneben steht jetzt, was die Abrechnung ansetzt.
  assert.equal(r.income.prepaymentOverridden, true)
  const statement = computeSettlement(snapshot).statements[0]
  if (!statement) return assert.fail('die Abrechnung führt kein Mietverhältnis; der Test wäre wirkungslos')
  assert.equal(statement.prepaymentCents, 180000, 'die Abrechnung rechnet nicht mit der Jahreskorrektur')
  assert.equal(r.income.prepaymentSettlementCents, statement.prepaymentCents)
})

test('Steuer (Anlage V): jede Zahlung des Jahres zählt, auch ohne Zeile im Mietkonto (#70)', () => {
  // **Der schwerste Befund der Durchsicht, und er wird erst durch diesen PR gefährlich.**
  // `rentLedger` bildet Zeilen nur für Mietverhältnisse mit Überlappung im Jahr und zählt
  // Zahlungen nur innerhalb dieser Zeilen. Zwei gewöhnliche Fälle fallen dadurch aus **beiden**
  // Jahren heraus:
  //
  //   Ein Mietverhältnis endet am 31.12., die Dezembermiete geht am 5. Januar ein. Im alten Jahr
  //   liegt die Zahlung außerhalb, im neuen gibt es keine Zeile mehr.
  //
  //   Ein Mietverhältnis beginnt am 1. Januar, der Dauerauftrag bucht die Januarmiete am
  //   30. Dezember. Im neuen Jahr liegt die Zahlung außerhalb, im alten gibt es noch keine Zeile.
  //
  // Solange das vereinbarte Soll die Vorgabe der Steuerübersicht war, bestimmte diese Lücke
  // nicht die Kopfzahl. Jetzt ist das tatsächlich Zugeflossene die Vorgabe und damit die Zahl,
  // die in die Anlage V wandert. Zugeflossen ist Geld aber nach § 11 Abs. 1 Satz 1 EStG, wenn es
  // da ist, und nicht, wenn das Mietkonto eine Zeile dafür führt.
  //
  // **Die Steuerübersicht summiert deshalb die Zahlungen selbst**, nach Datum, und nicht über
  // das Mietkonto. Das Mietkonto behält seine Zeilen: Es beantwortet die Frage, bis zu welchem
  // Monat ein laufendes Mietverhältnis gedeckt ist, und dafür ist eine Zahlung ohne Zeile kein
  // Beitrag.
  const beendet: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 100, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'A', start: '2024-01-01', end: '2025-12-31',
        personHistory: [{ from: '2024-01-01', persons: 2 }],
        baseRents: [{ from: '2024-01', monthlyCents: 80000 }],
      }),
    ],
    // Die Dezembermiete 2025, eingegangen am 5. Januar 2026.
    payments: [{ id: 'p1', tenancyId: 't1', date: '2026-01-05', amountCents: 80000 }],
  }
  assert.equal(rentLedger(snapshotFromDb(beendet, 2026)).rows.length, 0, 'das Mietkonto führt 2026 eine Zeile; der Test prüft dann etwas anderes')
  assert.equal(taxReport(snapshotFromDb(beendet, 2026)).income.paidCents, 80000, 'die Zahlung nach dem Ende fällt aus der Steuerübersicht')
  assert.equal(taxReport(snapshotFromDb(beendet, 2025)).income.paidCents, 0, 'die Zahlung zählt doppelt')

  const kuenftig: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 100, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'A', start: '2026-01-01',
        personHistory: [{ from: '2026-01-01', persons: 2 }],
        baseRents: [{ from: '2026-01', monthlyCents: 80000 }],
      }),
    ],
    // Die Januarmiete 2026, per Dauerauftrag am 30. Dezember 2025 gebucht.
    payments: [{ id: 'p1', tenancyId: 't1', date: '2025-12-30', amountCents: 80000 }],
  }
  assert.equal(rentLedger(snapshotFromDb(kuenftig, 2025)).rows.length, 0, 'das Mietkonto führt 2025 eine Zeile; der Test prüft dann etwas anderes')
  assert.equal(taxReport(snapshotFromDb(kuenftig, 2025)).income.paidCents, 80000, 'die Zahlung vor dem Beginn fällt aus der Steuerübersicht')

  // Und der Überschuss folgt derselben Zahl, sonst stünden Einnahme und Ergebnis auseinander.
  assert.equal(taxReport(snapshotFromDb(kuenftig, 2025)).surplusPaidCents, 80000)
})

test('Steuer (Anlage V): bei abgeschlossener Abrechnung gilt ihr eingefrorener Stand (#70)', () => {
  // **Dieselbe Regel wie beim Eigenanteil, und aus demselben Grund.** Der Satz in der Oberfläche
  // nennt die Zahl, die auf der Abrechnung steht. Ist die Abrechnung abgeschlossen, steht dort
  // der eingefrorene Stand, und zwar bei dem Mieter im Briefkasten. Nähme die Übersicht den
  // lebenden, nennte sie eine Zahl, die auf keinem zugestellten Papier steht - genau der
  // Widerspruch, gegen den #70 antritt.
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 100, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01',
        personHistory: [{ from: '2025-01-01', persons: 2 }],
        baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
        prepayments: [{ from: '2025-01', monthlyCents: 20000 }],
      }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'GS', amountCents: 50000, key: 'units' }],
  }
  db.closedSettlements = [
    { id: 'x', year: 2025, closedAt: '2026-01-05', sentAt: null, settlement: computeSettlement(snapshotFromDb(db, 2025)) },
  ]
  // Nachträglich eine Jahreskorrektur erfasst: Der eingefrorene Stand kennt sie nicht.
  const t1 = db.tenancies[0]
  if (!t1) return assert.fail('das Mietverhältnis fehlt')
  t1.prepaymentOverrides = { '2025': 180000 }

  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.income.prepaymentSettlementCents, 240000, 'die Übersicht nennt eine Zahl, die auf der zugestellten Abrechnung nicht steht')
  assert.equal(r.income.prepaymentOverridden, false, 'die zugestellte Abrechnung kennt keine Jahreskorrektur')
})

test('Steuer (Anlage V): Mietverhältnisse ohne jede Zahlung werden gezählt (#70)', () => {
  // **Die Lücke, die der Hinweis „keine Zahlung erfasst“ bisher nicht sah.** Er hing an
  // `paidCents === 0`. Sind für einen Mieter Zahlungen erfasst und für einen zweiten nicht, ist
  // die Summe größer als null, es erscheint kein Hinweis, und eine zu niedrige Einnahme geht
  // ohne Vorbehalt in die Anlage V. Das ist der häufigere Fall, denn wer gar nichts erfasst
  // hat, sieht die 0 wenigstens.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 100, participates: true },
      { id: 'u2', name: 'OG', areaM2: 100, participates: true },
    ],
    tenancies: [
      tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 80000 }] }),
      tenancy({ id: 't2', unitId: 'u2', tenantName: 'B', start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 80000 }] }),
    ],
    payments: [{ id: 'p1', tenancyId: 't1', date: '2025-01-05', amountCents: 960000 }],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.income.tenanciesWithSoll, 2)
  assert.equal(r.income.tenanciesWithoutPayment, 1)
  // Ohne Soll zählt ein Mietverhältnis nicht mit: Dort ist eine fehlende Zahlung kein Versäumnis.
  assert.equal(taxReport(snapshotFromDb(emptyDb(), 2025)).income.tenanciesWithSoll, 0)

  // **Gezählt wird „nichts erfasst“, nicht „Summe null“.** Eine Zahlung und eine Rücklastschrift
  // heben sich auf; erfasst ist dann sehr wohl etwas, und der Satz „für dieses Mietverhältnis ist
  // keine einzige Zahlung erfasst" wäre schlicht falsch. Ohne diesen Fall bliebe der Unterschied
  // zwischen beiden Regeln ungeprüft - nachgemessen, der Test war vorher auch mit der Summe grün.
  const t2 = db.tenancies[1]
  if (!t2) return assert.fail('das zweite Mietverhältnis fehlt')
  db.payments.push(
    { id: 'p2', tenancyId: t2.id, date: '2025-02-01', amountCents: 80000 },
    { id: 'p3', tenancyId: t2.id, date: '2025-02-10', amountCents: -80000, note: 'Rücklastschrift' },
  )
  const nachRuecklastschrift = taxReport(snapshotFromDb(db, 2025))
  assert.equal(nachRuecklastschrift.income.tenanciesWithoutPayment, 0, 'eine Rücklastschrift gilt als „keine Zahlung erfasst“')
  // Und die Einnahme folgt dem Geld: Die beiden heben sich auf.
  assert.equal(nachRuecklastschrift.income.paidCents, 960000)
})

test('Steuer (Anlage V): ohne Jahreskorrektur nennen beide dieselbe Zahl (#70)', () => {
  // Die Gegenprobe. Ohne Korrektur gibt es keinen Unterschied zu erklären, und die Oberfläche
  // soll dann auch nichts erklären. Ohne diesen Fall bliebe offen, ob das Kennzeichen
  // überhaupt etwas unterscheidet oder immer gesetzt ist.
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'u1', name: 'OG', areaM2: 100, participates: true }],
    tenancies: [
      tenancy({
        id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01',
        personHistory: [{ from: '2025-01-01', persons: 2 }],
        baseRents: [{ from: '2025-01', monthlyCents: 80000 }],
        prepayments: [{ from: '2025-01', monthlyCents: 20000 }],
      }),
    ],
  }
  const r = taxReport(snapshotFromDb(db, 2025))
  assert.equal(r.income.prepaymentOverridden, false)
  assert.equal(r.income.prepaymentSettlementCents, r.income.prepaymentSollCents)
})

test('Sortieren: Kennungen zeichenweise, Namen auf Deutsch - beides fest (#70)', () => {
  // **Die Kleinigkeit aus #70, und sie ist eine Haltungsfrage.** `largestRemainder` vergleicht
  // seine Kennungen ausdrücklich Zeichen für Zeichen und begründet es: Sonst hinge das Ergebnis
  // von der Locale der Laufzeit ab, und dieselben Daten ergäben auf zwei Rechnern zwei
  // Reihenfolgen. Das Mietkonto sortierte daneben mit blankem `localeCompare()`, also genau so,
  // wie die Laufzeit gerade eingestellt ist.
  //
  // **Die Antwort ist nicht, überall zeichenweise zu vergleichen.** „Älter“ gehört vor „Zaun“,
  // und zeichenweise landete es dahinter, weil U+00C4 hinter dem Z liegt. Ein Vermieter mit
  // Umlauten im Haus sähe eine Liste in einer Ordnung, die es in keiner Sprache gibt. Die
  // Antwort ist, die Sprache festzunageln, wie es dieselbe Datei beim Formatieren von Zahlen
  // schon tut (`toLocaleString('de-DE')`).
  //
  // Gemessen wird am Umlaut, denn genau dort gehen die beiden Ordnungen auseinander. Ohne einen
  // solchen Fall wäre der Test wirkungslos, weil sie bei reinem ASCII dasselbe ergeben.
  assert.ok(compareName('Älter', 'Zaun') < 0, 'Namen werden nicht auf Deutsch sortiert')
  assert.ok(compareText('Älter', 'Zaun') > 0, 'Kennungen werden nicht zeichenweise verglichen')

  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'Zaun', areaM2: 100, participates: true },
      { id: 'u2', name: 'Älter', areaM2: 100, participates: true },
    ],
    tenancies: [
      tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 1000 }] }),
      tenancy({ id: 't2', unitId: 'u2', tenantName: 'B', start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 1000 }] }),
    ],
  }
  const rows = rentLedger(snapshotFromDb(db, 2025)).rows
  assert.deepEqual(rows.map((r) => r.unitName), ['Älter', 'Zaun'])
})

test('Sortieren: in calc.ts gibt es kein blankes localeCompare (#70)', () => {
  // **Die Zusage, die sich auf einem einzelnen Rechner nicht messen lässt.** `localeCompare()`
  // ohne Sprache liest die Einstellung der Laufzeit. Hier entwickelt jemand auf Deutsch, und
  // deshalb sagt jeder Vergleich dasselbe wie der deutsche Kollator - bis die Datei irgendwo
  // anders läuft. Ein Verhaltenstest dafür bräuchte einen zweiten Prozess mit gesetzter Locale,
  // und den beachtet Windows nicht; das wäre ein Test, der nur auf einem System prüft, und
  // genau davor warnt CLAUDE.md.
  //
  // Geprüft wird deshalb der Quelltext. Wer hier etwas ändert, soll sich zwischen den beiden
  // benannten Funktionen entscheiden müssen und nicht zwischen ihnen hindurchrutschen können.
  // **Beide Schreibweisen, und die zweite ist die wahrscheinlichere.** Der erste Entwurf suchte
  // nur nach `.localeCompare(`. Durch ging damit `new Intl.Collator()` **ohne Sprachargument**,
  // und das ist genau der Fall, den die Regel verhindern soll: Wer später einen zweiten Kollator
  // für eine weitere Liste anlegt, schreibt ihn leicht so, und er liest dann die Einstellung der
  // Laufzeit. Gemessen: Mit beiden Lücken eingebaut blieben die Sortier-Tests grün.
  //
  // Das Leerzeichen in `\s*` ist billig mitgenommen: `a.localeCompare (b)` ist gültiges
  // JavaScript und rutschte sonst ebenfalls durch.
  //
  // **Geprüft wird nicht nur calc.ts.** Die beiden anderen halten dieselben Regeln über Staffeln
  // und Ablesungen: schedule.ts entscheidet, welcher von zwei Einträgen zum selben Stichtag gilt,
  // und legacy/migrate.ts rückt einen alten Bestand gerade. Beide sagen in ihren
  // Kommentaren „wie in calc.ts“, und solange das nur ein Kommentar war, konnte die eine Seite
  // wechseln, ohne die andere mitzunehmen. Genau das ist beim Umstellen passiert, und ohne diesen
  // Test wäre es unbemerkt geblieben: Bei ISO-Stichtagen sagen Kollator und Zeichenvergleich
  // dasselbe, ein Verhaltenstest kann den Unterschied also gar nicht zeigen.
  const verboten = [/\.localeCompare\s*\(/, /new Intl\.Collator\(\s*\)/]
  // ../../shared/monthRate.ts: die Monatsregel mit der Sortierung der Staffeln (rateAtMonth).
  // apportion.ts (seit #316 in shared/) trägt seit #312 compareText und largestRemainder, rentAllocation.ts ordnet Zahlungen gleichen Tages.
  for (const datei of ['calc.ts', 'schedule.ts', 'legacy/migrate.ts', 'legacy/schedule.ts', '../../shared/monthRate.ts', '../../shared/apportion.ts', '../../shared/vat.ts', 'rentAllocation.ts']) {
    const quelle = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', datei), 'utf8')
    const treffer = quelle
      .split('\n')
      .filter((zeile) => !zeile.trimStart().startsWith('//'))
      .filter((zeile) => verboten.some((muster) => muster.test(zeile)))
    assert.deepEqual(treffer, [], `${datei} sortiert nach der Locale der Laufzeit statt mit compareText/compareName`)
  }
})

// ---------- Invarianten über zufällige Datenbestände ----------
// Eine Abrechnung ist ein Rechtsdokument: Mieteranteile plus Vermieteranteil müssen die
// Gesamtkosten centgenau ergeben, und der ausgewiesene Eigenanteil darf nie größer sein als
// der Vermieteranteil, in dem er steckt. Statt einzelne Fälle zu raten, prüft dieser Test
// viele zufällige Konstellationen - mit festem Startwert, damit Fehlschläge reproduzierbar
// bleiben.
type Rng = () => number


// Stellplatz als eigener Posten (#829; Integrationsdurchsicht 0.22, Befund 2) bei rund 30 % der Mietverhältnisse, mit einer
// Stufe in 2025, auch auf 0. Ein eigener Zufallsstrom wie bei #258, damit alle übrigen Zufallsfälle dieselben bleiben.
// Damit misst die Hauswart-Verrechnung (#830) ihre Grenze am Soll mit Stellplatz, darüber und darunter.
function parkingOf(n: number, start: string, persons: number): Pick<Tenancy, 'parking' | 'parkingRents'> | Record<string, never> {
  const side = makeRng(n * 829 + Number(start.replaceAll('-', '')) + persons)
  if (side() >= 0.3) return {}
  const first = { from: start.slice(0, 7), monthlyCents: 2000 + Math.floor(side() * 8000) }
  const step = side() < 0.6 ? [{ from: `2025-${String(2 + Math.floor(side() * 10)).padStart(2, '0')}`, monthlyCents: side() < 0.4 ? 0 : 2000 + Math.floor(side() * 8000) }] : []
  return { parking: 'separate', parkingRents: [first, ...step.filter((x) => x.from > first.from)] }
}

// Der Bestand deckt ab, was Geld bewegt (Integrationsdurchsicht Geld): Gutschriften, Heizung und Erhaltungsrücklage, die Garage mit 0 m² und 0
// Personen, Pauschale und Inklusivmiete, Zahlungen und den Hauptzähler.
function randomDb(rnd: Rng): Db {
  const pick = <T>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)]
  const unitCount = 1 + Math.floor(rnd() * 4)
  const units: Unit[] = []
  const garages = new Set<string>()
  for (let i = 0; i < unitCount; i++) {
    const usage = pick<UnitUsage>(['vermietet', 'vermietet', 'eigen', 'ausgenommen'])
    const garage = usage === 'vermietet' && rnd() < 0.15
    if (garage) garages.add(`u${i}`)
    units.push({
      id: `u${i}`,
      name: `W${i}`,
      areaM2: garage ? 0 : rnd() < 0.15 ? 0 : Math.round(rnd() * 120),
      participates: usage === 'vermietet',
      selfUsed: usage === 'eigen',
      selfPersons: usage === 'eigen' ? Math.floor(rnd() * 4) : undefined,
    })
  }
  const tenancies: Tenancy[] = []
  const models: CostModel[] = ['settlement', 'settlement', 'settlement', 'flatRate', 'inclusive']
  for (const u of units) {
    // auch nicht vermietete Wohnungen können ein beendetes Mietverhältnis haben
    if (rnd() < 0.2) continue
    const start = rnd() < 0.3 ? `2025-${String(1 + Math.floor(rnd() * 9)).padStart(2, '0')}-01` : '2020-01-01'
    const end = rnd() < 0.3 ? `2025-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-28` : null
    const persons = garages.has(u.id) ? 0 : 1 + Math.floor(rnd() * 4)
    const costModel = pick(models)
    const heatingModel = pick(models)
    tenancies.push(tenancy({
      id: `t${tenancies.length}`, unitId: u.id, tenantName: `M${tenancies.length}`,
      start, end, persons,
      personHistory: [{ from: start, persons }],
      prepayments: [{ from: '2020-01', monthlyCents: Math.floor(rnd() * 30000) }],
      ...(costModel !== 'settlement' ? { costModel } : {}),
      ...(heatingModel !== 'settlement' ? { heatingModel } : {}),
      ...(costModel === 'flatRate' || heatingModel === 'flatRate' ? { flatRates: [{ from: '2020-01', monthlyCents: Math.floor(rnd() * 15000) }] } : {}),
      ...parkingOf(tenancies.length, start, persons),
    }))
  }
  const meters: Meter[] = []
  const readings: Reading[] = []
  for (const u of units) {
    if (rnd() < 0.5) continue
    const id = `m${meters.length}`
    meters.push({ id, unitId: u.id, type: pick<LegacyMeterType>(['kaltwasser', 'sonstig', 'waerme']), name: id, unit: 'm³' })
    readings.push({ id: `${id}a`, meterId: id, date: '2024-12-31', value: 0 })
    readings.push({ id: `${id}b`, meterId: id, date: '2025-12-31', value: Math.round(rnd() * 100) })
  }
  // Ein Hauptzähler, manchmal nur für einen Teil des Jahres abgelesen.
  if (rnd() < 0.3) {
    const id = `m${meters.length}`
    meters.push({ id, unitId: null, type: 'kaltwasser', name: id, unit: 'm³' })
    readings.push({ id: `${id}a`, meterId: id, date: rnd() < 0.8 ? '2024-12-31' : '2025-06-30', value: 0 })
    readings.push({ id: `${id}b`, meterId: id, date: '2025-12-31', value: Math.round(rnd() * 400) })
  }
  const payments: Payment[] = []
  for (const t of tenancies) {
    const n = Math.floor(rnd() * 4)
    for (let k = 0; k < n; k++) {
      payments.push({ id: `p${payments.length}`, tenancyId: t.id, date: `2025-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-0${1 + Math.floor(rnd() * 9)}`, amountCents: Math.floor(rnd() * 200000) - 10000, kind: 'rent' })
    }
  }
  const costItems: CostItem[] = []
  const itemCount = 1 + Math.floor(rnd() * 5)
  for (let i = 0; i < itemCount; i++) {
    // Einzelbeträge kennt die db.json nicht (LegacyCostKey); sie prüft randomSource in
    // calc-verteilbasis.test.ts.
    const key = pick<LegacyCostKey>(['area', 'persons', 'units', 'meter', 'direct', 'custom'])
    const amount = 1 + Math.floor(rnd() * 500000)
    const item: CostItem = {
      id: `c${i}`, year: 2025,
      category: pick(['Grundsteuer', 'Wasser/Abwasser', 'Gartenpflege', 'Nicht umlagefähig', 'Heizung und Warmwasser', RESERVE_CATEGORY]),
      description: `P${i}`,
      amountCents: rnd() < 0.15 ? -amount : amount,
      key,
    }
    if (key === 'meter') item.meterType = pick<LegacyMeterType | undefined>(['kaltwasser', 'sonstig', 'waerme', undefined])
    if (key === 'direct') item.directUnitId = pick([...units.map((u) => u.id), 'weg'])
    if (key === 'custom') {
      const shares: Record<string, number> = {}
      for (const u of units) if (rnd() < 0.6) shares[u.id] = Math.round(rnd() * 6000) / 100
      item.customShares = shares
    }
    if (rnd() < 0.3) item.labor35aCents = Math.floor(rnd() * item.amountCents * (rnd() < 0.1 ? 1.5 : 1))
    // #258: Bei 20 % der umlagefähigen Positionen außer Heizung trägt ein Mietverhältnis sie laut Vertrag nicht. Ein
    // eigener Zufallsstrom aus Betrag und Nummer, damit alle übrigen Zufallsfälle dieselben bleiben wie vor #258.
    const side = makeRng(amount * 7 + i)
    if (tenancies.length > 0 && !isNotAllocable(item.category) && item.category !== 'Heizung und Warmwasser' && side() < 0.2) {
      item.notAgreedTenancyIds = [tenancies[Math.floor(side() * tenancies.length)].id]
    }
    // #98: Bei 25 % der Positionen nach Verbrauch (Wasser, „Sonstiges“) ein Bezugszähler mit verteiltem Rest. Ein eigener
    // Zufallsstrom wie bei #258, damit alle übrigen Zufallsfälle dieselben bleiben; seine Zähler kommen nur mit ihm dazu.
    const restRnd = makeRng(amount * 11 + i + 98)
    if (key === 'meter' && (item.meterType === 'kaltwasser' || item.meterType === 'sonstig') && restRnd() < 0.25) {
      item.meterRest = randomMeterRest(restRnd, item.meterType, `r${i}`, units, meters, readings)
    }
    costItems.push(item)
  }
  return { ...emptyDb(), units, tenancies, meters, readings, payments, costItems }
}

// Ein gültiges `meterRest` (#98) nach den Regeln, die der Server beim Speichern prüft (`guardMeterRest`): Bezugs- und
// Zwischenzähler ohne Wohnung mit `scope: 'common'`, Zähler dahinter mit Wohnung und derselben Sparte, Liste dahinter
// genau beim anderen Bezugszähler, Empfänger und Zielgruppen aus den Wohnungen des Objekts (randomDb kennt keine
// Teilnehmer). Bezugs- und Zwischenzähler sind manchmal nur für einen Teil des Jahres abgelesen, und ihr Stand ist
// zufällig, damit Rückfall, negativer Rest und Fehler vorkommen.
function randomMeterRest(r: Rng, type: 'kaltwasser' | 'sonstig', prefix: string, units: Unit[], meters: Meter[], readings: Reading[]): MeterRest {
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(r() * arr.length)]
  const subset = <T>(arr: readonly T[]): T[] => arr.filter(() => r() < 0.6)
  const endValue = (id: string) => readings.find((x) => x.id === `${id}b`)?.value ?? 0
  const meter = (id: string, unitId: string | null, value: number, scope?: 'common'): string => {
    meters.push({ id, unitId, type, name: id, unit: 'm³', ...(scope ? { scope } : {}) })
    readings.push({ id: `${id}a`, meterId: id, date: r() < 0.85 ? '2024-12-31' : '2025-06-30', value: 0 })
    readings.push({ id: `${id}b`, meterId: id, date: '2025-12-31', value })
    return id
  }
  // Die Hälfte der Bestände ganz gemessen, sonst wie gewürfelt (gemischte und ungemessene Gruppen, Fehlerfälle).
  if (r() < 0.5) {
    for (const u of units) if (!meters.some((m) => m.unitId === u.id && m.type === type)) meter(`${prefix}u${u.id}`, u.id, Math.round(r() * 100))
  }
  const unitIds = units.map((u) => u.id)
  const own = meters.filter((m) => m.unitId !== null && m.type === type).map((m) => m.id)
  const subMeters = Array.from({ length: Math.floor(r() * 3) }, (_, k) => {
    const meterId = meter(`${prefix}s${k}`, null, Math.round(r() * 60), 'common')
    const kind = pick(['landlord', 'selfUse', 'excluded', 'area', 'persons', 'units', 'direct'] as const)
    const target: MeterRestTarget = kind === 'landlord' || kind === 'selfUse' || kind === 'excluded' ? kind
      : kind === 'direct' ? { key: 'direct', unitIds: unitIds.length > 0 ? [pick(unitIds)] : [] }
      : { key: kind, unitIds: subset(unitIds) }
    return { meterId, target }
  })
  const other = r() < 0.4
  const behindMeterIds = other ? subset(own) : null
  // Der Stand des Bezugszählers: meist über der Summe dahinter (ein Rest), sonst zufällig (negativ, Rückfall).
  const below = [...(behindMeterIds ?? own), ...subMeters.map((x) => x.meterId)].reduce((a, id) => a + endValue(id), 0)
  const refValue = () => (r() < 0.8 ? below + Math.round(r() * 150) : Math.round(r() * 400))
  const referenceMeterId = other ? meter(`${prefix}ref`, null, refValue(), 'common') : null
  if (!other && !meters.some((m) => m.unitId === null && m.type === type && m.scope !== 'common') && r() < 0.7) meter(`${prefix}main`, null, refValue())
  const key = pick(['area', 'persons', 'units', 'meter', 'landlord', 'selfUse', 'standard'] as const)
  const group = r() < 0.5 ? null : subset(unitIds)
  return { referenceMeterId, behindMeterIds, key, unitIds: group, subMeters }
}

// Was eine Position im Ergebnis ergibt: die Zeilen der Mieter und die des Vermieters.
const rowsOfItem = (s: ComputedSettlement, id: string) => ({
  tenants: s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === id)),
  landlord: s.landlord.rows.filter((r) => r.costItemId === id).reduce((a, r) => a + r.shareCents, 0),
})

// #258 (Entwurf Entscheidung 2): Wer eine Position laut Vertrag nicht trägt, gibt seinen Anteil an den Vermieter ab, nicht
// an die übrigen Mieter. Verglichen wird mit derselben Rechnung ohne den Eintrag: Jeder übrige Mieter zahlt
// dasselbe (#1547), der Anteil des Eingetragenen steht ganz beim Vermieter unter `notAgreed`.
test('Invariante: nicht vereinbart ändert keinen Anteil der übrigen Mieter, der Anteil geht an den Vermieter (#258)', () => {
  const rnd = makeRng(258)
  let seen = 0
  // Mehr Fälle als sonst: Nur ein Teil der Einträge trifft ein Mietverhältnis, das die Position sonst trüge.
  for (let i = 0; i < 2000; i++) {
    const db = randomDb(rnd)
    const marked = db.costItems.filter((c) => (c.notAgreedTenancyIds ?? []).length > 0)
    if (marked.length === 0) continue
    const without: Db = { ...db, costItems: db.costItems.map((c) => ({ ...c, notAgreedTenancyIds: null })) }
    const a = computeSettlement(snapshotFromDb(without, 2025))
    const b = computeSettlement(snapshotFromDb(db, 2025))
    for (const item of marked) {
      const out = new Set(item.notAgreedTenancyIds)
      const sum = (s: ComputedSettlement, keep: (id: string) => boolean) =>
        s.statements.filter((st) => keep(st.tenancyId)).flatMap((st) => st.rows.filter((r) => r.costItemId === item.id)).reduce((x, r) => x + r.shareCents, 0)
      const context = `Fall ${i}, ${item.id}\n${JSON.stringify(db)}`
      // Auf den Cent, je Mietverhältnis (#1547): Auch der Rest-Cent wechselt nicht.
      for (const st of a.statements) if (!out.has(st.tenancyId)) assert.equal(sum(b, (id) => id === st.tenancyId), sum(a, (id) => id === st.tenancyId), `${st.tenancyId}: ${context}`)
      assert.equal(sum(b, (id) => out.has(id)), 0, `nicht vereinbart trägt etwas: ${context}`)
      const moved = sum(a, (id) => out.has(id))
      assert.equal(rowsOfItem(b, item.id).landlord - rowsOfItem(a, item.id).landlord, moved, `Vermieter: ${context}`)
      const parts = b.landlord.rows.find((r) => r.costItemId === item.id)?.landlordParts ?? []
      // Unter `notAgreed` steht mindestens, was der Mieter vorher trug; bei Pauschale oder Inklusivmiete stand sein
      // Anteil vorher schon beim Vermieter und wechselt nur den Grund.
      const reasoned = parts.filter((p) => p.reason === 'notAgreed').reduce((x, p) => x + p.cents, 0)
      assert.ok(Math.abs(reasoned) >= Math.abs(moved) && (reasoned === 0 || Math.sign(reasoned) === Math.sign(item.amountCents)), `Grund notAgreed ${reasoned} gegen ${moved}: ${context}`)
      if (moved !== 0) seen++
    }
    assertLandlordParts(b, db.tenancies.length, `Fall ${i}\n${JSON.stringify(db)}`)
  }
  assert.ok(seen >= 20, `${seen} Positionen mit einem verschobenen Anteil`)
})

// #830: Hauswarttätigkeiten über zufällige Bestände. Wer die Arbeit einer markierten Position die ganze Zeit selbst
// erledigt, trägt sie nicht, für einen Teil der Tage weniger; die übrigen Mieter tragen genau so viel wie ohne ihn; Mieteranteile und Vermieteranteil ergeben weiter die Gesamtkosten.
// Die verrechnete Vergütung tilgt nur: Gezahlt steigt genau um sie, der Rückstand sinkt oder bleibt.
test('Invariante: Hauswarttätigkeit verschiebt nur zum Vermieter, die Verrechnung mindert nie das Gezahlte (#830)', () => {
  const rnd = makeRng(830)
  const side = makeRng(8300)
  const tasks = ['Gartenpflege', 'Gebäudereinigung', 'Straßenreinigung'] as const
  let moved = 0
  let partial = 0
  let offset = 0
  for (let i = 0; i < 600; i++) {
    const without = randomDb(rnd)
    if (without.tenancies.length === 0) continue
    const db: Db = {
      ...without,
      costItems: without.costItems.map((c) => (side() < 0.7 ? { ...c, doneByCaretaker: true as const } : c)),
      tenancies: without.tenancies.map((t) => side() < 0.5 ? t : {
        ...t,
        // Ab einem Monat zwischen 01.2024 und 12.2025, manchmal mit Ende: ganz, teilweise oder gar nicht im Zeitraum.
        caretakerTasks: tasks.filter(() => side() < 0.6).map((task): CaretakerTaskSpan => {
          const from = `${2024 + Math.floor(side() * 2)}-${String(1 + Math.floor(side() * 12)).padStart(2, '0')}`
          const until = side() < 0.3 ? `2025-${String(1 + Math.floor(side() * 12)).padStart(2, '0')}` : undefined
          return { task, from, ...(until !== undefined && until >= from ? { until } : {}) }
        }),
        ...(side() < 0.6 ? { caretakerFees: [{ from: t.start.slice(0, 7), monthlyCents: 1 + Math.floor(side() * 20000) }] } : {}),
      }),
    }
    const context = `Fall ${i}\n${JSON.stringify(db)}`
    const a = computeSettlement(snapshotFromDb(without, 2025))
    const b = computeSettlement(snapshotFromDb(db, 2025))
    const tenantsCents = b.statements.reduce((x, st) => x + st.totalShareCents, 0)
    assert.equal(tenantsCents + b.landlord.totalCents, b.totalCostsCents, `Summe: ${context}`)
    assert.equal(b.totalCostsCents, a.totalCostsCents, `Gesamtkosten: ${context}`)
    for (const item of db.costItems) {
      const { tenants, landlord } = rowsOfItem(b, item.id)
      assert.equal(tenants.reduce((x, r) => x + r.shareCents, 0) + landlord, item.amountCents, `Position ${item.id}: ${context}`)
      // Die Tage der Tätigkeit in der Zeit des Mietverhältnisses im Jahr; ganz oder teilweise.
      const daysOf = (t: Tenancy) => {
        const from = t.start > '2025-01-01' ? t.start : '2025-01-01'
        const to = t.end === null || t.end > '2025-12-31' ? '2025-12-31' : t.end
        return from > to ? { days: 0, of: 0 } : { days: caretakerDays(t.caretakerTasks, item.category, from, to), of: spanDays({ from, to }) }
      }
      const doing = new Set(item.doneByCaretaker !== true ? [] : db.tenancies.filter((t) => daysOf(t).days > 0 && !(item.notAgreedTenancyIds ?? []).includes(t.id)).map((t) => t.id))
      const whole = new Set([...doing].filter((id) => { const t = db.tenancies.find((x) => x.id === id); return t !== undefined && daysOf(t).days >= daysOf(t).of }))
      if (doing.size === 0 || item.category === 'Heizung und Warmwasser' || isNotAllocable(item.category)) continue
      const sum = (s: ComputedSettlement, keep: (id: string) => boolean) =>
        s.statements.filter((st) => keep(st.tenancyId)).flatMap((st) => st.rows.filter((r) => r.costItemId === item.id)).reduce((x, r) => x + r.shareCents, 0)
      // Der Anteil geht an den Vermieter, mit den übrigen Anteilen dorthin, die er schon trägt (etwa „nicht vereinbart“), und
      // für einen Teil der Tage geteilt in zwei mit eigenem Rest. Das Restcent-Verfahren kann deshalb einen Cent anders
      // vergeben, nie mehr.
      const others = sum(b, (id) => !doing.has(id)) - sum(a, (id) => !doing.has(id))
      assert.ok(Math.abs(others) <= 1, `übrige Mieter ${others}, ${item.id}: ${context}`)
      assert.equal(sum(b, (id) => whole.has(id)), 0, `Hauswart trägt etwas, ${item.id}: ${context}`)
      for (const id of doing) {
        assert.ok(Math.abs(sum(b, (x) => x === id)) <= Math.abs(sum(a, (x) => x === id)) + 1, `Hauswart trägt mehr, ${item.id}, ${id}: ${context}`)
      }
      if (sum(a, (id) => doing.has(id)) !== 0) moved++
      if ([...doing].some((id) => !whole.has(id))) partial++
    }
    assertLandlordParts(b, db.tenancies.length, context)
    const la = rentLedger(snapshotFromDb(without, 2025), { asOf: '2026-01-31' })
    const lb = rentLedger(snapshotFromDb(db, 2025), { asOf: '2026-01-31' })
    for (const row of lb.rows) {
      const before = la.rows.find((r) => r.tenancyId === row.tenancyId) ?? assert.fail(`Zeile ${row.tenancyId} fehlt: ${context}`)
      assert.equal(row.paidYearCents, before.paidYearCents + (row.caretakerOffsetCents ?? 0), `gezahlt ${row.tenancyId}: ${context}`)
      assert.ok(row.arrearsCents <= before.arrearsCents, `Rückstand steigt ${row.tenancyId}: ${context}`)
      assert.ok((row.caretakerOffsetCents ?? 0) >= 0, `negative Verrechnung ${row.tenancyId}: ${context}`)
      if ((row.caretakerOffsetCents ?? 0) > 0) offset++
    }
  }
  assert.ok(moved >= 10, `nur ${moved} Positionen mit verschobenem Anteil`)
  assert.ok(partial >= 10, `nur ${partial} Positionen mit einem Teil der Tage`)
  assert.ok(offset >= 20, `nur ${offset} Zeilen mit Verrechnung`)
})

test('Invariante: Mieteranteile + Vermieteranteil ergeben die Gesamtkosten, je Position und insgesamt', () => {
  const rnd = makeRng(20260918)
  for (let i = 0; i < 500; i++) {
    const db = randomDb(rnd)
    const s = computeSettlement(snapshotFromDb(db, 2025))
    const tenantsCents = s.statements.reduce((a, x) => a + x.totalShareCents, 0)
    assert.equal(
      tenantsCents + s.landlord.totalCents,
      s.totalCostsCents,
      `Fall ${i}: ${tenantsCents} + ${s.landlord.totalCents} ≠ ${s.totalCostsCents}\n${JSON.stringify(db)}`,
    )
    for (const item of db.costItems) {
      const { tenants, landlord } = rowsOfItem(s, item.id)
      assert.equal(tenants.reduce((a, r) => a + r.shareCents, 0) + landlord, item.amountCents, `Fall ${i}, ${item.id}\n${JSON.stringify(db)}`)
    }
    // Die Zerlegung des Vermieteranteils in seine Gründe (#142) geht auf.
    assertLandlordParts(s, db.tenancies.length, `Fall ${i}\n${JSON.stringify(db)}`)
    assertControlSums(s, `Fall ${i}`)
  }
})

// #1101: Die Fläche, die die Abrechnung für die Auswertung „Betriebskosten je m²“ nennt (`areaBasisM2`), ist der Nenner des
// Flächenschlüssels: unabhängig nachgerechnet als Summe der Flächen aller Einheiten der Abrechnungseinheit (vermietet oder
// selbst genutzt, mit Leerstand; die Zufallsbestände haben keinen Nutzungswechsel), und jeder Anteil nach Wohnfläche ist
// Betrag × Fläche der Wohnung × Tage / Tage des Zeitraums / diese Fläche, auf einen Cent genau.
test('Invariante (#1101): die Fläche der Verteilbasis ist der Nenner des Flächenschlüssels', () => {
  const rnd = makeRng(1101)
  let checkedRows = 0
  for (let i = 0; i < 1000; i++) {
    const db = randomDb(rnd)
    const s = computeSettlement(snapshotFromDb(db, 2025))
    const oracle = db.units.filter((u) => u.participates || u.selfUsed).reduce((a, u) => a + (u.areaM2 || 0), 0)
    const area = s.areaBasisM2 ?? assert.fail(`Fall ${i}: keine Fläche`)
    assert.ok(Math.abs(area - oracle) < 1e-9, `Fall ${i}: ${area} statt ${oracle}`)
    for (const st of s.statements) {
      const unit = db.units.find((u) => u.id === st.unitId) ?? assert.fail(`Fall ${i}: keine Wohnung ${st.unitId}`)
      for (const r of st.rows.filter((x) => x.key === 'area' && x.shareCents !== 0 && !x.kind)) {
        const item = db.costItems.find((c) => c.id === r.costItemId) ?? assert.fail(`Fall ${i}: keine Position ${r.costItemId}`)
        const expected = (item.amountCents * (unit.areaM2 || 0) * st.days) / s.daysInYear / area
        assert.ok(Math.abs(r.shareCents - expected) < 1, `Fall ${i}, ${item.id}, ${st.tenancyId}: ${r.shareCents} statt ${expected.toFixed(3)}`)
        assert.match(r.basisText ?? '', new RegExp(` von ${fmtNumOf(area)} m²`), `Fall ${i}: der Rechenweg nennt dieselbe Fläche`)
        checkedRows++
      }
    }
  }
  assert.ok(checkedRows > 100, `zu wenige Zeilen nach Wohnfläche geprüft (${checkedRows})`)
})
// Als Teil eines regulären Ausdrucks: jedes Sonderzeichen maskiert, nicht nur der Tausenderpunkt (CodeQL).
const fmtNumOf = (n: number): string => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Unabhängiges Orakel nach Tagen für den Vorwegabzug (#1015, Durchsicht M1), ohne Code aus calc.ts: Eine Einheit gehört an
// ihren Tagen als Gewerbe zur Gewerbegruppe, an den übrigen zum Rest. Kein Mieter trägt einen Teil einer Gruppe, wenn seine
// Einheit an keinem seiner Tage dazugehört. Nach Fläche und Einheiten rechnet das Orakel den Anteil selbst: Vorwegabzug ×
// Gewicht × Tage als Gewerbe / Σ Gewicht × Tage als Gewerbe, Rest × Gewicht × übrige Tage / Σ Gewicht × übrige Tage, je
// Gruppe auf einen Cent genau (jede Gruppe wird für sich gerundet, Durchsicht S1).
function commercialDayOracle(db: Db, s: ComputedSettlement, item: CostItem, deducted: number, at: string): { converted: number, twice: number } {
  let converted = 0
  let twice = 0
  const dayNo = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86400000
  const overlap = (a: [string, string], b: [string, string]) => Math.max(0, Math.min(dayNo(a[1]), dayNo(b[1])) - Math.max(dayNo(a[0]), dayNo(b[0])) + 1)
  const year: [string, string] = ['2025-01-01', '2025-12-31']
  // Art an einem Tag aus allen Wechseln (der letzte, der an oder vor dem Tag beginnt), sonst die erste Stufe; gezählt
  // wird Tag für Tag, ohne Annahme über Zahl oder Richtung der Wechsel.
  const kindOnDay = (u: Unit, day: string) =>
    [...(u.kindChanges ?? [])].filter((c) => c.from <= day).sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0)).at(-1)?.kind ?? u.kind
  const isoOf = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
  const gewerbeDaysOf = (u: Unit, span: [string, string]) => {
    let n = 0
    for (let d = dayNo(span[0]); d <= dayNo(span[1]); d++) if (kindOnDay(u, isoOf(d)) === 'gewerbe') n++
    return n
  }
  const basis = db.units.filter((u) => u.participates || u.selfUsed)
  const rest = item.amountCents - deducted
  const shopArea = basis.reduce((a, u) => a + (gewerbeDaysOf(u, year) > 0 ? u.areaM2 : 0), 0)
  // Gewicht je Tag: Fläche, bei „Einheiten“ (und beim Gewerbe ohne Fläche) eine Einheit; nach Personen rechnet das Orakel nicht.
  const shopWeight = (u: Unit) => (item.key === 'units' || !(shopArea > 0) ? 1 : u.areaM2)
  const restWeight = (u: Unit) => (item.key === 'units' ? 1 : u.areaM2)
  const wShop = basis.reduce((a, u) => a + shopWeight(u) * gewerbeDaysOf(u, year), 0)
  const wRest = basis.reduce((a, u) => a + restWeight(u) * (365 - gewerbeDaysOf(u, year)), 0)
  // Tage, an denen es auf einer Seite nur Einheiten ohne Fläche gibt, bleiben mit ihrem Teil beim Vermieter (#1447),
  // gemessen an den Tagen, an denen es eine Einheit dieser Seite gibt (#1591).
  const carriedPart = (commercial: boolean, weight: (u: Unit) => number): number => {
    let [idle, days] = [0, 0]
    for (let d = dayNo(year[0]); d <= dayNo(year[1]); d++) {
      const here = basis.filter((u) => (kindOnDay(u, isoOf(d)) === 'gewerbe') === commercial)
      if (here.length > 0) days++
      if (here.length > 0 && here.every((u) => weight(u) === 0)) idle++
    }
    return days === 0 ? 1 : 1 - idle / days
  }
  const [shopPart, restPart] = [carriedPart(true, shopWeight), carriedPart(false, restWeight)]
  for (const st of s.statements) {
    const t = db.tenancies.find((x) => x.id === st.tenancyId)
    const u = db.units.find((x) => x.id === t?.unitId)
    if (!t || !u) continue
    const span: [string, string] = [t.start > year[0] ? t.start : year[0], t.end !== null && t.end !== undefined && t.end < year[1] ? t.end : year[1]]
    const days = overlap(span, span)
    const gd = gewerbeDaysOf(u, span)
    for (const r of st.rows.filter((x) => x.costItemId === item.id && x.shareCents !== 0)) {
      const side = r.commercialShare?.side
      if (gd === 0) assert.ok(side === 'rest', `${at}: ${t.id} ist an keinem seiner Tage Gewerbe, trägt aber Vorwegabzug (${side})`)
      if (gd === days) assert.ok(side === 'commercial', `${at}: ${t.id} ist an allen seinen Tagen Gewerbe, steht aber im Rest (${side})`)
      if (!['area', 'units'].includes(item.key) || !u.participates || !(wShop > 0) || (rest !== 0 && !(wRest > 0))) continue
      const expected = (shopPart * deducted * shopWeight(u) * gd) / wShop + (rest === 0 ? 0 : (restPart * rest * restWeight(u) * (days - gd)) / wRest)
      const slack = side === 'both' ? 2 : 1
      assert.ok(Math.abs(r.shareCents - expected) < slack, `${at}: ${t.id} trägt ${r.shareCents}, nach Tagen ${expected.toFixed(3)}`)
      if (u.kindChanges?.length) converted++
      if ((u.kindChanges?.length ?? 0) > 1) twice++
    }
  }
  return { converted, twice }
}

// Vorwegabzug für Gewerbe (#1015): dieselben zufälligen Bestände, dazu Einheiten mit der Art Gewerbe (manchmal mit Umbau
// im Zeitraum) und an vier von fünf Positionen nach Fläche, Personen oder Einheiten ein Vorwegabzug als Betrag oder Prozentsatz, aus einem eigenen Zufallsstrom.
// Summe je Position und insgesamt, Zerlegung des Vermieteranteils mit dem Eigenanteil darin, Vorzeichen jedes Anteils,
// und kein Mieter einer Gruppe trägt mehr als ihr Betrag: die Gewerbezeilen zusammen höchstens den Vorwegabzug, die
// übrigen höchstens den Rest.
test('Invariante (#1015): mit Vorwegabzug für Gewerbe gehen Summe, Vorzeichen und Gruppen auf', () => {
  const rnd = makeRng(1015)
  let applied = 0
  let converted = 0
  let twice = 0
  for (let i = 0; i < 500; i++) {
    const db = randomDb(rnd)
    const side = makeRng(i * 1015 + 7)
    for (const u of db.units) {
      // Umbau an einem Monatsersten im Zeitraum (Durchsicht M1), in beide Richtungen, bis zu zwei Wechsel je Einheit
      // (Gewerbe, Wohnung, wieder Gewerbe und umgekehrt).
      const month = () => 2 + Math.floor(side() * 11)
      const changes = (first: 'gewerbe' | 'wohnung') => {
        const months = [...new Set(Array.from({ length: side() < 0.5 ? 1 : 2 }, month))].sort((a, b) => a - b)
        return months.map((m, k) => ({ from: `2025-${String(m).padStart(2, '0')}-01`, kind: (k % 2 === 0) === (first === 'gewerbe') ? 'wohnung' as const : 'gewerbe' as const }))
      }
      if (side() < 0.35) {
        u.kind = 'gewerbe'
        if (side() < 0.5) u.kindChanges = changes('gewerbe')
      } else if (side() < 0.3) {
        u.kind = 'wohnung'
        if (side() < 0.5) u.kindChanges = changes('wohnung')
      }
    }
    // Damit der Umbau oft genug vorkommt: in jedem zweiten Bestand eine vermietete Einheit mit Umbau.
    const rented = db.units.filter((u) => u.participates)
    const pick = rented[Math.floor(side() * rented.length)]
    if (pick && side() < 0.5) {
      const toShop = side() < 0.5
      pick.kind = toShop ? 'wohnung' : 'gewerbe'
      const first = 2 + Math.floor(side() * 10)
      pick.kindChanges = [{ from: `2025-${String(first).padStart(2, '0')}-01`, kind: toShop ? 'gewerbe' : 'wohnung' }]
      // Jeder zweite davon wechselt ein zweites Mal zurück.
      if (side() < 0.5) pick.kindChanges.push({ from: `2025-${String(first + 1 + Math.floor(side() * (12 - first))).padStart(2, '0')}-01`, kind: toShop ? 'wohnung' : 'gewerbe' })
    }
    for (const c of db.costItems) {
      if (side() >= 0.8 || !['area', 'persons', 'units'].includes(c.key)) continue
      c.commercialShare = side() < 0.5
        ? { mode: 'percent', basisPoints: 1 + Math.floor(side() * 10000) }
        : { mode: 'amount', amountCents: Math.sign(c.amountCents) * (1 + Math.floor(side() * Math.abs(c.amountCents))) }
    }
    const s = computeSettlement(snapshotFromDb(db, 2025))
    const tenantsCents = s.statements.reduce((a, x) => a + x.totalShareCents, 0)
    assert.equal(tenantsCents + s.landlord.totalCents, s.totalCostsCents, `Fall ${i}\n${JSON.stringify(db)}`)
    for (const item of db.costItems) {
      const { tenants, landlord } = rowsOfItem(s, item.id)
      assert.equal(tenants.reduce((a, r) => a + r.shareCents, 0) + landlord, item.amountCents, `Fall ${i}, ${item.id}\n${JSON.stringify(db)}`)
      for (const r of tenants) assert.ok(r.shareCents === 0 || Math.sign(r.shareCents) === Math.sign(item.amountCents), `Fall ${i}, ${item.id}: Vorzeichen`)
      const shop = tenants.filter((r) => r.commercialShare?.side === 'commercial')
      const rest = tenants.filter((r) => r.commercialShare?.side === 'rest')
      const engine = tenants.find((r) => r.commercialShare)?.commercialShare?.deductedCents
      if (engine === undefined || item.commercialShare === undefined) continue
      // Der Vorwegabzug unabhängig von der Engine (Gegenprüfung): Prozent kaufmännisch gerundet, sonst der feste Betrag.
      const c = item.commercialShare
      const raw = c.mode === 'percent' ? (item.amountCents * c.basisPoints) / 10000 : c.amountCents
      const deducted = Math.sign(raw) * Math.round(Math.abs(raw))
      assert.equal(engine, deducted, `Fall ${i}, ${item.id}: Vorwegabzug der Engine ${engine}, selbst gerechnet ${deducted}`)
      applied++
      const sum = (rows: typeof tenants) => Math.abs(rows.reduce((a, r) => a + r.shareCents, 0))
      assert.ok(sum(shop) <= Math.abs(deducted), `Fall ${i}, ${item.id}: Gewerbe ${sum(shop)} über ${deducted}`)
      assert.ok(sum(rest) <= Math.abs(item.amountCents - deducted), `Fall ${i}, ${item.id}: Rest ${sum(rest)} über ${item.amountCents - deducted}`)
      const checked = commercialDayOracle(db, s, item, deducted, `Fall ${i}, ${item.id}\n${JSON.stringify(db)}`)
      converted += checked.converted
      twice += checked.twice
    }
    assertLandlordParts(s, db.tenancies.length, `Fall ${i}\n${JSON.stringify(db)}`)
    assertControlSums(s, `Fall ${i}`)
  }
  assert.ok(applied > 50, `nur ${applied} Positionen mit Vorwegabzug geprüft`)
  assert.ok(converted > 10, `nur ${converted} Zeilen mit Umbau im Zeitraum nach Tagen nachgerechnet`)
  assert.ok(twice > 3, `nur ${twice} Zeilen mit zwei Wechseln der Art nachgerechnet`)
})

// Vorher „kein Mieter trägt einen negativen Anteil“. Seit der Generator Gutschriften erzeugt, ist
// das die falsche Frage: Eine Gutschrift gehört anteilig dem Mieter. Richtig ist, dass ein Anteil
// das Vorzeichen seiner Position hat (oder 0), und dass nicht umlagefähige Kostenarten nie in einer
// Zeile der Mieter stehen.
test('Invariante: ein Anteil hat das Vorzeichen seiner Position, nicht Umlagefähiges trägt kein Mieter', () => {
  const rnd = makeRng(4711)
  for (let i = 0; i < 500; i++) {
    const db = randomDb(rnd)
    const byId = new Map(db.costItems.map((c) => [c.id, c]))
    for (const st of computeSettlement(snapshotFromDb(db, 2025)).statements) {
      for (const row of st.rows) {
        const item = byId.get(row.costItemId)
        if (!item) return assert.fail(`Fall ${i}: Zeile ohne Position ${row.costItemId}`)
        assert.ok(row.shareCents === 0 || Math.sign(row.shareCents) === Math.sign(item.amountCents), `Fall ${i}: Anteil ${row.shareCents} an Position ${item.amountCents}\n${JSON.stringify(db)}`)
        assert.ok(!isNotAllocable(item.category), `Fall ${i}: ${item.category} in einer Mieterzeile`)
        // Die Zeilen der Mieter führen den Lohnanteil immer mit (im Typ ist er optional, weil
        // die Zeilen des Vermieteranteils ihn nicht haben). Das gehört mit zur Invariante.
        assert.ok(
          typeof row.labor35aCents === 'number' && row.labor35aCents >= 0 && row.labor35aCents <= Math.max(0, row.shareCents),
          `Fall ${i}: §35a-Anteil ${row.labor35aCents} außerhalb von 0…${row.shareCents}`,
        )
      }
    }
  }
})

// Der Zufallsbestand für §35a (Durchsicht von #196): randomDb erzeugt Lohnanteile nur als
// beliebigen Bruchteil und Einzüge nur am Monatsersten. Gefährlich sind aber gerade die Fälle, in
// denen der Lohn fast den ganzen Betrag ausmacht (80–100 %) und die Mieter nicht alles tragen
// (Eigennutzung, Leerstand, Einzug mitten im Monat): Dort konnte der Lohnanteil eines Mieters über
// seinem Kostenanteil liegen.
function randomLaborDb(rnd: Rng): Db {
  const db = randomDb(rnd)
  if (rnd() < 0.5) db.units.push({ id: 'eigen', name: 'Eigen', areaM2: 20 + Math.round(rnd() * 100), participates: false, selfUsed: true, selfPersons: 1 + Math.floor(rnd() * 3) })
  if (rnd() < 0.5) db.units.push({ id: 'leer', name: 'Leer', areaM2: 20 + Math.round(rnd() * 100), participates: true })
  // Flächen mit Nachkommastelle (rc.1): Erst mit ihnen haben die Kostenanteile zweier Mieter Reste,
  // die zusammen abgerundet werden, während jeder für sich aufgerundet wird. Bei ganzer Lohnrechnung
  // fehlte dann einem Mieter ein Cent Lohnanteil.
  if (rnd() < 0.5) for (const u of db.units) if (u.areaM2 > 0) u.areaM2 = Math.round(u.areaM2 * 10 + rnd() * 10) / 10
  for (const t of db.tenancies) {
    if (rnd() < 0.5) t.start = `2025-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`
    if (t.end && t.end < t.start) t.end = null
  }
  for (const c of db.costItems) {
    if (c.amountCents <= 0) continue
    const r = rnd()
    if (r < 0.35) c.labor35aCents = c.amountCents
    else if (r < 0.7) c.labor35aCents = Math.round(c.amountCents * (0.8 + rnd() * 0.2))
  }
  return db
}

test('Invariante: §35a-Lohnanteil der Mieter - Summe, Obergrenze, Reihenfolge, Kosten unberührt', () => {
  const rnd = makeRng(3552025)
  for (let i = 0; i < 1000; i++) {
    const db = i % 2 === 0 ? randomDb(rnd) : randomLaborDb(rnd)
    const s = computeSettlement(snapshotFromDb(db, 2025))
    for (const item of db.costItems.filter((c) => c.year === 2025)) {
      // Nur ein gültiger Lohnanteil wird bescheinigt (#148); ein ungültiger ergibt eine Warnung.
      const itemLabor = validLabor35aCents(item) ?? 0
      if (itemLabor <= 0) continue
      const rows = s.statements.flatMap((st) => st.rows.filter((r) => r.costItemId === item.id))
      const costCents = rows.reduce((a, r) => a + r.shareCents, 0)
      const laborCents = rows.reduce((a, r) => a + (r.labor35aCents ?? 0), 0)
      // Je Zeile nie mehr Lohnanteil als Kostenanteil (Durchsicht von #196): Bescheinigt wird, was
      // der Mieter für Arbeit bezahlt hat, und mehr als seinen Anteil hat er nicht bezahlt.
      for (const r of rows) {
        assert.ok((r.labor35aCents ?? 0) <= r.shareCents, `Fall ${i}, ${item.id}: Lohnanteil ${r.labor35aCents} über dem Kostenanteil ${r.shareCents}\n${JSON.stringify(db)}`)
      }
      // Der Lohnanteil folgt dem ungerundeten Kostenanteil (#180), und der steht nicht in der
      // Abrechnung. Gegen die gerundeten Anteile gemessen weicht die Summe höchstens um ihren
      // eigenen Rundungscent ab und um den Lohn auf die Rundung der Kostenanteile, die zusammen
      // unter einem halben Cent je Zeile liegt (mindestens ein halber).
      // Seit der Abnahme von rc.1 wird je Mieter gerundet wie von Hand; die Summe ist deshalb nicht
      // mehr der gerundete Lohn aller Mieter, sondern weicht je Zeile höchstens um die Rundung ab.
      const proportional = (itemLabor * costCents) / item.amountCents
      const tolerance = 0.5 + rows.length * (0.5 + (0.5 * itemLabor) / item.amountCents)
      // Mehr als der Lohnanteil der Rechnung wird nie bescheinigt. Die eine Ausnahme ist die ganze
      // Lohnrechnung: Dort ist der Lohnanteil der Kostenanteil, auch wenn die einzeln gerundeten
      // Kostenanteile zusammen einen Cent über dem Betrag liegen (M1, eigener Befund).
      if (itemLabor === item.amountCents) assert.equal(laborCents, costCents, `Fall ${i}: ganz Lohn`)
      else assert.ok(laborCents <= itemLabor, `Fall ${i}: mehr bescheinigt (${laborCents}) als die Rechnung enthält (${itemLabor})`)
      assert.ok(Math.abs(laborCents - proportional) <= tolerance, `Fall ${i}, ${item.id}: Summe ${laborCents} weit weg vom anteiligen Lohn ${proportional}\n${JSON.stringify(db)}`)
      // Je Zeile nahe am anteiligen Lohn (rc.1): weniger als ein Cent Rundung des Lohnanteils plus
      // die Rundung des Kostenanteils (höchstens ein halber Cent), auf den Lohn umgerechnet.
      for (const r of rows) {
        const near = (itemLabor * r.shareCents) / item.amountCents
        assert.ok(Math.abs((r.labor35aCents ?? 0) - near) < 1 + (0.5 * itemLabor) / item.amountCents, `Fall ${i}, ${item.id}: Lohnanteil ${r.labor35aCents} weit weg vom anteiligen ${near}\n${JSON.stringify(db)}`)
      }
      // Ist die Rechnung ganz Lohn, ist der Lohnanteil jeder Zeile genau ihr Kostenanteil (rc.1):
      // Der Mieter hat für nichts anderes als Arbeit bezahlt, und so steht es in seiner Handrechnung.
      if (itemLabor === item.amountCents) {
        for (const r of rows) assert.equal(r.labor35aCents, r.shareCents, `Fall ${i}, ${item.id}: ganz Lohn, aber Lohnanteil ${r.labor35aCents} ≠ Kostenanteil ${r.shareCents}\n${JSON.stringify(db)}`)
      }
    }
    // Reihenfolge ohne Einfluss
    const rev = structuredClone(db)
    rev.units.reverse()
    rev.tenancies.reverse()
    rev.costItems.reverse()
    const byTenancy = (r: ComputedSettlement) => JSON.stringify(r.statements.map((st) => [st.tenancyId, st.total35aCents, st.totalShareCents]).sort())
    assert.equal(byTenancy(computeSettlement(snapshotFromDb(rev, 2025))), byTenancy(s), `Fall ${i}: Ergebnis hängt von der Reihenfolge ab`)
    // Die Kostenverteilung selbst hängt nicht am Lohnanteil
    const withoutLabor = structuredClone(db)
    for (const c of withoutLabor.costItems) delete c.labor35aCents
    const shares = (r: ComputedSettlement) => JSON.stringify(r.statements.map((st) => [st.tenancyId, st.rows.map((x) => x.shareCents)]))
    assert.equal(shares(computeSettlement(snapshotFromDb(withoutLabor, 2025))), shares(s), `Fall ${i}: Lohnanteil verändert die Kostenverteilung`)
  }
})

// Vorher über die Summe gefasst (0 ≤ Eigenanteil ≤ Vermieteranteil). Mit Gutschriften gilt das
// nur noch je Position: Eine Gutschrift senkt den Eigenanteil (#129) und kann die Summe unter 0
// drücken. Je Position wird gerechnet, indem der Bestand nur diese Position trägt; die Summe der
// Eigenanteile je Position ist dann der Eigenanteil der ganzen Abrechnung.
// #98: Bezugszähler und verteilter Rest über zufällige Bestände. randomDb setzt `meterRest` nur bei wenigen Positionen,
// deshalb hier mehr Fälle und nur die Bestände mit einem. Geprüft je Position mit `meterRest`, der Bestand trägt dabei nur
// diese Position: Mieter + Vermieter = Betrag, jeder Anteil mit dem Vorzeichen der Position (Gutschrift spiegelbildlich),
// Eigenanteil ≤ Vermieteranteil mit gleichem Vorzeichen, Zerlegung des Vermieteranteils. Und: Kein Mieter außerhalb der
// Empfänger bekommt Rest. Das zeigt der Vergleich mit derselben Position, deren Rest der Vermieter trägt: Der exakte Wert
// eines solchen Mieters ist in beiden gleich (nur sein Verbrauch), sein Anteil weicht also höchstens um den Rest-Cent ab.
// Ausgenommen sind Mieter in einer Zielgruppe eines Zwischenzählers und Positionen, die gar nicht verteilt werden.
test('Invariante (#98): Rest des Bezugszählers - Summe, Vorzeichen, Eigenanteil, nur die Empfänger bekommen Rest', () => {
  let items = 0
  let compared = 0
  let restMoved = 0
  // Je Fall ein eigener Startwert, damit sich ein einzelner Fall nachstellen lässt.
  for (let i = 0; i < 40000; i++) {
    const db = randomDb(makeRng(980_000 + i * 7919))
    for (const drawn of db.costItems) {
      const mr = drawn.meterRest
      if (!mr) continue
      items++
      // Umlagefähig und kalt: Heizung rechnet ohne Rest (Heizkostenverordnung), nicht Umlagefähiges trägt kein Mieter.
      const item: CostItem = { ...drawn, category: 'Wasser/Abwasser' }
      const one: Db = { ...db, costItems: [item] }
      const context = `Fall ${i}, ${item.id}\n${JSON.stringify(one)}`
      const s = computeSettlement(snapshotFromDb(one, 2025))
      const { tenants, landlord } = rowsOfItem(s, item.id)
      assert.equal(tenants.reduce((a, r) => a + r.shareCents, 0) + landlord, item.amountCents, `Summe: ${context}`)
      for (const r of tenants) assert.ok(r.shareCents === 0 || Math.sign(r.shareCents) === Math.sign(item.amountCents), `Anteil ${r.shareCents} an ${item.amountCents}: ${context}`)
      const self = s.selfUsedShareCents
      assert.ok(self === 0 || Math.sign(self) === Math.sign(landlord), `Eigenanteil ${self}, Vermieteranteil ${landlord}: ${context}`)
      assert.ok(Math.abs(self) <= Math.abs(landlord), `Eigenanteil ${self} > Vermieteranteil ${landlord}: ${context}`)
      assertLandlordParts(s, one.tenancies.length, context)
      assertControlSums(s, context)
      if (mr.unitIds === null || mr.key === 'landlord' || mr.key === 'selfUse' || mr.key === 'standard') continue
      if (tenants.every((r) => r.shareCents === 0)) continue
      const group = new Set(mr.unitIds)
      const inSubs = new Set(mr.subMeters.flatMap((x) => (typeof x.target === 'string' ? [] : x.target.unitIds)))
      const toLandlord = computeSettlement(snapshotFromDb({ ...one, costItems: [{ ...item, meterRest: { ...mr, key: 'landlord' } }] }, 2025))
      const shareOf = (r: ComputedSettlement, tenancyId: string) => r.statements.find((st) => st.tenancyId === tenancyId)?.rows.find((x) => x.costItemId === item.id)?.shareCents ?? 0
      for (const t of one.tenancies) {
        const a = shareOf(s, t.id)
        const b = shareOf(toLandlord, t.id)
        if (group.has(t.unitId)) { if (a !== b) restMoved++; continue }
        if (inSubs.has(t.unitId)) continue
        compared++
        assert.ok(Math.abs(a - b) <= 1, `Mieter ${t.id} außerhalb der Empfänger: ${a} mit Rest, ${b} ohne: ${context}`)
      }
    }
  }
  assert.ok(items >= 2000, `nur ${items} Positionen mit Bezugszähler`)
  assert.ok(compared >= 60 && restMoved >= 50, `zu wenige Vergleiche: ${compared} außerhalb, ${restMoved} mit Rest`)
})

// Abschlussdurchsicht von #98, I2: „tragen Sie (wie bisher)“ ohne Zwischenzähler ('standard' am Hauptzähler) ist Zahl
// für Zahl dasselbe wie ohne Angabe (#116), über zufällige Bestände: jede Mieterzeile, der Vermieteranteil und der
// Eigenanteil. Nachprüfung der Abschlussdurchsicht: Bei jeder dritten Position sind Teilnehmer gesetzt (randomDb setzt nie welche); dann gibt es kein
// „wie bisher“, und die Position wird mit Fehler nicht verteilt, nie still anders.
test('Invariante (#98): Rest wie bisher (standard) ohne Zwischenzähler rechnet wie ohne Angabe, mit Teilnehmern gar nicht', () => {
  let compared = 0
  let refused = 0
  for (let i = 0; i < 4000; i++) {
    const r = makeRng(110_000 + i * 7919)
    const db = randomDb(r)
    for (const drawn of db.costItems) {
      if (drawn.key !== 'meter' || drawn.meterRest || !(drawn.meterType === 'kaltwasser' || drawn.meterType === 'sonstig')) continue
      const limited = db.units.length > 0 && r() < 1 / 3
      const item: CostItem = { ...drawn, category: 'Wasser/Abwasser', ...(limited ? { participantUnitIds: [db.units[0].id, ...db.units.slice(1).filter(() => r() < 0.5).map((u) => u.id)] } : {}) }
      const settle = (c: CostItem) => computeSettlement(snapshotFromDb({ ...db, costItems: [c] }, 2025))
      const money = (s: ComputedSettlement, c: CostItem) => ({ rows: s.statements.map((st) => [st.tenancyId, st.rows.filter((x) => x.costItemId === c.id).reduce((a, x) => a + x.shareCents, 0)]), landlord: rowsOfItem(s, c.id).landlord, self: s.selfUsedShareCents })
      const withStandard: CostItem = { ...item, meterRest: { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] } }
      const made = settle(withStandard)
      const context = `Fall ${i}, ${item.id}\n${JSON.stringify({ ...db, costItems: [withStandard] })}`
      if (limited) {
        refused++
        assert.ok(made.notices.some((n) => n.code === 'meter.rest-unavailable' && n.level === 'error'), `kein Fehler: ${context}`)
        assert.equal(rowsOfItem(made, item.id).tenants.reduce((a, x) => a + x.shareCents, 0), 0, `verteilt: ${context}`)
        continue
      }
      compared++
      assert.deepEqual(money(made, withStandard), money(settle(item), item), context)
    }
  }
  assert.ok(compared >= 400 && refused >= 150, `zu wenige Fälle: ${compared} verglichen, ${refused} mit Teilnehmern`)
})

test('Invariante: der Eigenanteil steckt je Position im Vermieteranteil, mit gleichem Vorzeichen', () => {
  const rnd = makeRng(1234567)
  for (let i = 0; i < 500; i++) {
    const db = randomDb(rnd)
    const s = computeSettlement(snapshotFromDb(db, 2025))
    let sum = 0
    for (const item of db.costItems) {
      const one = computeSettlement(snapshotFromDb({ ...db, costItems: [item] }, 2025))
      const self = one.selfUsedShareCents
      const landlord = rowsOfItem(one, item.id).landlord
      sum += self
      assert.ok(self === 0 || Math.sign(self) === Math.sign(landlord), `Fall ${i}, ${item.id}: Eigenanteil ${self}, Vermieteranteil ${landlord}\n${JSON.stringify(db)}`)
      assert.ok(Math.abs(self) <= Math.abs(landlord), `Fall ${i}, ${item.id}: Eigenanteil ${self} > Vermieteranteil ${landlord}\n${JSON.stringify(db)}`)
    }
    assert.equal(s.selfUsedShareCents, sum, `Fall ${i}: Eigenanteil der Abrechnung ≠ Summe je Position`)
  }
})

test('Invariante: Steuer - Werbungskosten + Rücklage = Kostensumme, §35a = gültige Lohnanteile ohne Rücklage', () => {
  const rnd = makeRng(1432025)
  for (let i = 0; i < 300; i++) {
    const db = randomDb(rnd)
    const r = taxReport(snapshotFromDb(db, 2025))
    const items = db.costItems.filter((c) => c.year === 2025)
    assert.equal(r.expenses.totalCents + r.reserveContributionCents, items.reduce((a, c) => a + c.amountCents, 0), `Fall ${i}\n${JSON.stringify(db)}`)
    assert.equal(r.reserveContributionCents, items.filter((c) => c.category === RESERVE_CATEGORY).reduce((a, c) => a + c.amountCents, 0), `Fall ${i}`)
    const labor = items.filter((c) => c.category !== RESERVE_CATEGORY).reduce((a, c) => a + (validLabor35aCents(c) ?? 0), 0)
    assert.equal(r.expenses.labor35aCents, labor, `Fall ${i}\n${JSON.stringify(db)}`)
  }
})

// ---------- Teilweise Eigennutzung (#163) ----------

test('Invariante: Steuer - privat + abziehbar = Betrag je Position, Kostenart, Gruppe und gesamt; privat nie über dem Betrag', () => {
  const rnd = makeRng(1632025)
  for (let i = 0; i < 400; i++) {
    const db = randomDb(rnd)
    const r = taxReport(snapshotFromDb(db, 2025))
    const fall = `Fall ${i}\n${JSON.stringify(db)}`
    for (const x of r.expenses.items) {
      assert.equal(x.privateCents + x.deductibleCents, x.amountCents, `${fall}: Position ${x.costItemId}`)
      assert.ok(x.privateCents === 0 || Math.sign(x.privateCents) === Math.sign(x.amountCents), `${fall}: privat ${x.privateCents} gegen das Vorzeichen von ${x.amountCents}`)
      assert.ok(Math.abs(x.privateCents) <= Math.abs(x.amountCents), `${fall}: privat ${x.privateCents} über dem Betrag ${x.amountCents}`)
    }
    for (const g of r.expenses.groups) {
      assert.equal(g.privateCents + g.deductibleCents, g.amountCents, `${fall}: Gruppe ${g.group}`)
      for (const c of g.categories) assert.equal(c.privateCents + c.deductibleCents, c.amountCents, `${fall}: Kostenart ${c.category}`)
      const ofGroup = r.expenses.items.filter((x) => x.group === g.group)
      assert.equal(ofGroup.reduce((a, x) => a + x.privateCents, 0), g.privateCents, `${fall}: Gruppe ${g.group} ≠ Summe der Positionen`)
    }
    assert.equal(r.expenses.privateCents + r.expenses.deductibleCents, r.expenses.totalCents, fall)
    assert.equal(r.expenses.items.reduce((a, x) => a + x.amountCents, 0), r.expenses.totalCents, `${fall}: Positionen ≠ Werbungskosten`)
    assert.equal(r.surplusPaidCents, r.income.paidCents - r.expenses.deductibleCents, fall)
    assert.equal(r.surplusSollCents, r.income.sollCents - r.expenses.deductibleCents, fall)
  }
})

test('Invariante: Steuer - ohne selbstgenutzte Wohnung ist nichts privat, und der Überschuss bleibt der bisherige', () => {
  const rnd = makeRng(163)
  let geprueft = 0
  for (let i = 0; i < 400; i++) {
    const db = randomDb(rnd)
    // Jede selbstgenutzte Wohnung wird vermietet; der Bestand bleibt sonst derselbe.
    for (const u of db.units) if (u.selfUsed) { u.selfUsed = false; u.participates = true }
    // Ein Zwischenzähler mit dem Ziel Eigenanteil (#98, Garten des Vermieters) ist privat, auch ohne selbstgenutzte
    // Wohnung; er trägt dann der Vermieter abziehbar.
    for (const c of db.costItems) {
      if (c.meterRest) c.meterRest = { ...c.meterRest, subMeters: c.meterRest.subMeters.map((s) => (s.target === 'selfUse' ? { ...s, target: 'landlord' } : s)) }
    }
    const r = taxReport(snapshotFromDb(db, 2025))
    const fall = `Fall ${i}\n${JSON.stringify(db)}`
    assert.equal(r.expenses.privateCents, 0, fall)
    for (const x of r.expenses.items) assert.equal(x.privateCents, 0, `${fall}: ${x.costItemId}`)
    assert.equal(r.surplusPaidCents, r.income.paidCents - r.expenses.totalCents, fall)
    assert.equal(r.surplusSollCents, r.income.sollCents - r.expenses.totalCents, fall)
    geprueft += r.expenses.items.length
  }
  assert.ok(geprueft > 400, 'der Generator erzeugt kaum Positionen')
})

// **Der private Teil einer Position nach Verbrauch, aus der Abrechnung hergeleitet, ohne die Verteilung der Anlage V** (#1509): der Eigenanteil der Abrechnung
// ohne seinen Teil am Rest, dazu der Rest nach Fläche und bewohnten Tagen an die Einheiten ohne Messwert (fehlt keiner einer, an alle) und jeder Zwischenzähler
// nach seinem Ziel. Was auf eine Position der Abrechnung entfällt, sagt sie selbst: Sie wird je Teil einmal mit geändertem Ziel gerechnet, die Preise je m³
// bleiben dabei gleich. In `randomDb` hat jede Einheit das ganze Jahr dieselbe Nutzung.
function privateByMeter(db: Db, item: CostItem): number {
  type Rest = MeterRest
  const flat: Rest = { referenceMeterId: null, behindMeterIds: null, key: 'standard', unitIds: null, subMeters: [] }
  // Bei Heizkosten gilt keine Angabe zum Rest; er bestimmt sich dort wie ohne, und gefragt wird die gleiche Position mit Wasser.
  const asWater = item.category === 'Heizung und Warmwasser'
  const rest = (asWater ? null : item.meterRest) ?? flat
  const billOf = (meterRest: Rest | null | undefined): { self: number; keeps: number; open: boolean } => {
    const s = computeSettlement(snapshotFromDb({ ...db, costItems: [{ ...item, meterRest, ...(asWater ? { category: 'Wasser/Abwasser' } : {}) }] }, 2025))
    const parts = s.landlord.rows.flatMap((r) => r.landlordParts ?? [])
    const of = (reason: string): number => parts.reduce((x, p) => x + (p.reason === reason ? p.cents : 0), 0)
    return { self: of('selfUse'), keeps: of('mainMeterRest'), open: of('noBasis') !== 0 }
  }
  const [bill, isOwn, isOut] = [billOf(asWater ? null : item.meterRest), (u: Unit): boolean => u.selfUsed === true && !u.participates, (u: Unit) => !u.selfUsed && !u.participates]
  const area = (list: readonly Unit[], among = list): number => { const sized = among.some((u) => u.areaM2 > 0); return list.reduce((x, u) => x + (sized ? u.areaM2 : 1), 0) }
  // Was zu keiner Wohnung gehört, geht nach Fläche. Eine bewohnte Wohnung ohne Fläche zählt dabei mit der durchschnittlichen aller übrigen (#1609); eine eigene ohne
  // Bewohner neben einer eigenen mit Fläche und eine Einheit, in der nie jemand Personen hat, bleibt bei 0 m². Hat der Teil einen eigenen Schlüssel, gilt dieser.
  const known = db.units.filter((u) => u.areaM2 > 0)
  const lived = (u: Unit): boolean => (isOwn(u) && ((u.selfPersons ?? 0) > 0 || !known.some(isOwn)))
    || db.tenancies.some((t) => t.unitId === u.id && t.start <= '2025-12-31' && (!t.end || t.end >= '2025-01-01') && t.personHistory.some((h) => h.persons > 0))
  const filled = (u: Unit): Unit => (u.areaM2 > 0 || known.length === 0 || !lived(u) ? u : { ...u, areaM2: area(known) / known.length })
  const ownShare = (list: readonly Unit[]): number => (list.length === 0 ? 0 : area(list.filter(isOwn), list) / area(list))
  const named = (ids: readonly string[] | null): Unit[] => db.units.filter((u) => ids === null || ids.includes(u.id))
  // Hinter einem gewählten Bezugszähler zählt am Rest eine Einheit außerhalb nur, wenn sie dort genannt ist: mit einem Zähler dahinter oder als Empfänger.
  const mentioned = new Set([...(rest.unitIds ?? []), ...rest.subMeters.flatMap((x) => (typeof x.target === 'string' ? [] : x.target.unitIds)), ...db.meters.flatMap((m) => (m.unitId !== null && rest.behindMeterIds?.includes(m.id) ? [m.unitId] : []))])
  const behindIt = (u: Unit): boolean => rest.referenceMeterId === null || !isOut(u) || mentioned.has(u.id)
  // Vom Teil mit Schlüssel geht vorab ab, was nach Fläche einer Einheit außerhalb gehört, solange auch andere ihn tragen.
  const inside = (list: readonly Unit[]): number => (list.every(isOut) ? 0 : 1 - area(list.filter(isOut), list) / area(list))
  const withSub = (k: number, target: MeterRestTarget): Rest => ({ ...rest, subMeters: rest.subMeters.map((x, i) => (i === k ? { ...x, target } : x)) })
  let own = bill.self
  let keptSubs = 0
  rest.subMeters.forEach((sub, k) => {
    if (sub.target === 'excluded') return
    const [kept, mine] = [billOf(withSub(k, 'landlord')), billOf(withSub(k, 'selfUse'))]
    const [all, settled, list] = [mine.self - kept.self, bill.self - kept.self, typeof sub.target === 'string' ? [] : named(sub.target.unitIds)]
    const byLandlord = Math.abs(kept.keeps - bill.keeps) <= 2 && Math.abs(settled) <= 2 && all !== 0
    if (byLandlord) keptSubs += all
    if (sub.target === 'selfUse') return
    // Eine leere Liste nimmt das Formular nicht an. Nach Personen führt die Abrechnung den Zähler dann als Leerstand, sonst wie einen des Vermieters.
    if (list.length === 0 && typeof sub.target !== 'string' && !byLandlord) return
    if (sub.target === 'landlord' || list.length === 0) own += all * ownShare(db.units.map(filled))
    else own += byLandlord ? all * ownShare(list) : -settled * (1 - inside(list))
  })
  // Der Rest: beim Vermieter ganz unter `mainMeterRest`, wie viel auch immer davon Eigenanteil ist.
  const byKey = rest.key === 'area' || rest.key === 'persons' || rest.key === 'units'
  const kept = billOf({ ...rest, key: 'landlord' })
  // Ohne Rest (kein Hauptzähler, oder er reicht nicht) geht alles nach den Wohnungszählern.
  if (kept.open) return own
  const restCents = kept.keeps - keptSubs
  const list = named(rest.unitIds).filter(behindIt)
  if (byKey && list.length === 0 && Math.abs(bill.keeps - keptSubs) <= 2) return own
  if (byKey && list.length > 0) return own + (Math.abs(bill.keeps - keptSubs) > 2 ? restCents * ownShare(list) : -(bill.self - kept.self) * (1 - inside(list)))
  // Wie viele Tage einer Einheit der Messwert fehlt. Ganz ohne Zähler die bewohnten; ist er erst ab 30.06. abgelesen, die 181 davor, soweit jemand dort wohnte.
  // Eine eigene Wohnung mit einem Zähler, der nicht hinter dem Bezugszähler hängt, ist gemessen.
  const read = (u: Unit, ids: readonly string[] | null) => db.meters.filter((m) => m.unitId === u.id && m.type === item.meterType && (ids === null || ids.includes(m.id)))
  const dayOf = (d: string): number => Date.parse(d) / 86400000
  const heldDays = (u: Unit, to: string): number => (isOwn(u) ? dayOf(to) - dayOf('2024-12-31') : db.tenancies.filter((t) => t.unitId === u.id)
    .reduce((x, t) => x + Math.max(0, Math.min(dayOf(to), dayOf(t.end || to)) - Math.max(dayOf('2025-01-01'), dayOf(t.start)) + 1), 0))
  const openDays = (u: Unit): number => {
    const [behind] = read(u, rest.behindMeterIds)
    if (behind) return db.readings.some((x) => x.meterId === behind.id && x.date === '2024-12-31') ? 0 : heldDays(u, '2025-06-30')
    return isOwn(u) && read(u, null).length > 0 ? 0 : heldDays(u, '2025-12-31')
  }
  const lacking = db.units.filter(behindIt).map((u) => ({ u, days: openDays(u) })).filter((x) => x.days > 0)
  // Verteilt die Abrechnung den Rest im Verhältnis der Zähler, bleibt nichts beim Vermieter, und es fehlt nicht nur eigenen Wohnungen ein Messwert.
  // Bei einem anderen Bezugszähler als dem Hauptzähler fragt sie dabei nicht nach Einheiten außerhalb.
  const missed = lacking.filter((x) => heldDays(x.u, '2025-12-31') > 0 && (rest.referenceMeterId === null || !isOut(x.u)))
  // Im Verhältnis der Zähler trägt auch eine Einheit außerhalb ihren Teil; die Abrechnung legt ihn auf die übrigen.
  if (rest.key === 'meter') {
    const useOf = (u: Unit): number => read(u, rest.behindMeterIds).reduce((x, m) => { const v = db.readings.filter((y) => y.meterId === m.id).map((y) => y.value); return x + Math.max(...v) - Math.min(...v) }, 0)
    const use = (units: readonly Unit[]): number => units.reduce((x, u) => x + useOf(u), 0)
    return own - (bill.self - kept.self) * (use(list) > 0 ? use(list.filter(isOut)) / use(list) : 0)
  }
  if ((Math.abs(bill.keeps - keptSubs) <= 2 && !(missed.length > 0 && missed.every((x) => isOwn(x.u))))) return own
  // Ohne eingetragene Fläche zählt eine Einheit mit der durchschnittlichen der übrigen, je Tag ohne Messwert (#1605, #1613).
  const sized = lacking.filter((x) => x.u.areaM2 > 0)
  const average = sized.length > 0 ? sized.reduce((x, y) => x + y.u.areaM2 * y.days, 0) / sized.reduce((x, y) => x + y.days, 0) : 1
  const weigh = (list: typeof lacking): number => list.reduce((x, y) => x + (y.u.areaM2 > 0 ? y.u.areaM2 : average) * y.days, 0)
  return own - (bill.self - kept.self) + restCents * (lacking.length > 0 ? weigh(lacking.filter((x) => isOwn(x.u))) / weigh(lacking) : ownShare(db.units.filter(behindIt).map(filled)))
}

test('Invariante: Steuer - bei umlagefähigen Kosten ist der private Teil der Eigenanteil der Abrechnung', () => {
  // Je Position. Nach Verbrauch gilt `privateByMeter`; lassen vereinbarte Anteile etwas offen, kommt der Teil der eigenen Wohnungen nach Fläche hinzu
  // (#1509). Positionen, die die Abrechnung nicht verteilt hat, gehen nach Fläche und tragen dort keinen Eigenanteil. Gibt es Einheiten außerhalb,
  // rechnet die Steuer nach der Gebäudefläche und führt den Eigenanteil der Abrechnung als Vergleich (`settlementPrivateCents`).
  const rnd = makeRng(Number(process.env.INV_SEED ?? 1630))
  let [mitEigenanteil, mitRest] = [0, 0]
  for (let i = 0; i < 800; i++) {
    const db = randomDb(rnd)
    // Die zweite Hälfte hat immer einen Rest zu verteilen; in der ersten kommt er selten vor.
    const [first] = db.costItems
    if (i >= 400 && first) {
      Object.assign(first, { key: 'meter', category: 'Wasser/Abwasser', meterType: 'kaltwasser' })
      // Eine leere Liste nimmt das Formular nicht an.
      const drawn = randomMeterRest(rnd, 'kaltwasser', 'x', db.units, db.meters, db.readings)
      first.meterRest = { ...drawn, unitIds: drawn.unitIds?.length === 0 ? null : drawn.unitIds, subMeters: drawn.subMeters.filter((x) => typeof x.target === 'string' || x.target.unitIds.length > 0) }
    }
    const snapshot = snapshotFromDb(db, 2025)
    const r = taxReport(snapshot)
    const s = computeSettlement(snapshot)
    let zusammen = 0
    for (const x of r.expenses.items) {
      const item = db.costItems.find((c) => c.id === x.costItemId) ?? assert.fail('Position fehlt')
      if (isNotAllocable(x.category)) continue
      const parts = s.landlord.rows.find((row) => row.costItemId === x.costItemId)?.landlordParts ?? []
      const of = (reason: string): number => parts.reduce((a, p) => a + (p.reason === reason ? p.cents : 0), 0)
      const eigen = of('selfUse')
      zusammen += eigen
      if (x.allocation === 'area' || x.allocation === 'unsplittable') { assert.equal(x.settlementPrivateCents ?? 0, eigen, `Fall ${i}: ${x.costItemId}\n${JSON.stringify(db)}`); continue }
      const ohneFlaeche = !db.units.some((u) => u.areaM2 > 0)
      const flaeche = (list: Unit[]) => list.reduce((a, u) => a + (ohneFlaeche ? 1 : u.areaM2), 0)
      const verbrauch = item.key === 'meter' && x.allocation === 'settlement' && of('noBasis') === 0
      // Tage, an denen niemand Personen hat, führt die Abrechnung bei einer eigenen Wohnung mit 0 Personen; sie gehören nach Fläche allen (#1508).
      const eigene = (u: Unit): boolean => u.selfUsed === true && !u.participates
      const leereTage = item.key !== 'persons' || x.allocation !== 'settlement' || !db.units.some(eigene) ? 0 : Array.from({ length: 365 }, (_, k) => addDays('2025-01-01', k)).filter((d) => db.units.every((u) => {
        const t = db.tenancies.find((y) => y.unitId === u.id && y.start <= d && (!y.end || d <= y.end))
        // Eine Garage (ohne Fläche und nie mit Personen genutzt) zählt auch leer niemanden.
        const garage = u.areaM2 === 0 && db.tenancies.every((y) => y.unitId !== u.id || y.persons === 0)
        return (eigene(u) ? u.selfPersons ?? 1 : t ? t.persons : garage ? 0 : 1) === 0
      })).length
      const jeTag = (item.amountCents * leereTage) / 365
      const soll = verbrauch ? privateByMeter(db, item) : eigen - jeTag + (jeTag * flaeche(db.units.filter(eigene))) / flaeche(db.units) + (of('customRest') * flaeche(db.units.filter((u) => u.selfUsed && !u.participates))) / flaeche(db.units)
      assert.ok(Math.abs(x.privateCents - soll) <= (soll === eigen && !verbrauch ? 0 : verbrauch ? 4 : 1), `Fall ${i}: ${x.costItemId} privat ${x.privateCents} statt ${soll}, laut Abrechnung ${JSON.stringify(parts)}\n${JSON.stringify(db)}`)
      if (verbrauch && (Math.abs(soll - eigen) > 4 || of('mainMeterRest') !== 0)) mitRest++
    }
    // Summenprobe: Die Positionen ergeben den Eigenanteil der Abrechnung.
    assert.equal(zusammen, s.selfUsedShareCents, `Fall ${i}\n${JSON.stringify(db)}`)
    if (s.selfUsedShareCents !== 0) mitEigenanteil++
  }
  assert.ok(mitEigenanteil > 50, `nur ${mitEigenanteil} Fälle mit Eigenanteil`)
  assert.ok(mitRest > 60, `nur ${mitRest} Positionen mit einem Rest des Hauptzählers`)
})

// ---------- Mehrere Objekte (#92) ----------
// Ein Bestand mit zwei Objekten muss je Objekt genau das rechnen, was ein Bestand ergäbe, der nur
// aus diesem Objekt besteht. Das ist der Fehler, der sonst still bliebe: Ein Filter fehlt, und
// eine Rechnung wird über zwei Häuser verteilt. Keine Ausnahme, keine Warnung, nur falsche Zahlen.

// Alle Kennungen eines zufälligen Bestands mit einem Präfix, samt der Verweise darauf. So lassen
// sich zwei Bestände zusammenlegen, ohne dass eine Kennung doppelt vorkommt.
function prefixed(db: Db, p: string): Db {
  const id = (x: string) => `${p}-${x}`
  return {
    ...db,
    units: db.units.map((u) => ({ ...u, id: id(u.id) })),
    tenancies: db.tenancies.map((t) => ({ ...t, id: id(t.id), unitId: id(t.unitId) })),
    meters: db.meters.map((m) => ({ ...m, id: id(m.id), unitId: m.unitId === null ? null : id(m.unitId) })),
    readings: db.readings.map((r) => ({ ...r, id: id(r.id), meterId: id(r.meterId) })),
    payments: db.payments.map((x) => ({ ...x, id: id(x.id), tenancyId: id(x.tenancyId) })),
    costItems: db.costItems.map((c) => ({
      ...c,
      id: id(c.id),
      ...(c.directUnitId ? { directUnitId: id(c.directUnitId) } : {}),
      ...(c.customShares ? { customShares: Object.fromEntries(Object.entries(c.customShares).map(([k, v]) => [id(k), v])) } : {}),
    })),
  }
}

// Die Sammlungen eines Bestands, wie der Schnappschuss sie liest, mit einem Objekt an den Wurzeln.
function scopedSource(db: Db, propertyId: string): PropertyScopedSource {
  return {
    units: db.units.map((u) => ({ ...u, propertyId })),
    tenancies: db.tenancies,
    costItems: db.costItems.map((c) => ({ ...c, period: calendarPeriod(c.year), propertyId })),
    meters: db.meters.map((m) => ({ ...m, propertyId })),
    readings: db.readings,
    payments: db.payments,
    closedSettlements: [],
  }
}

const sourceOf = (db: Db): SnapshotSource => ({ ...scopedSource(db, 'x'), closedSettlements: [] })

function merged(a: PropertyScopedSource, b: PropertyScopedSource): PropertyScopedSource {
  return {
    units: [...a.units, ...b.units],
    tenancies: [...a.tenancies, ...b.tenancies],
    costItems: [...a.costItems, ...b.costItems],
    meters: [...a.meters, ...b.meters],
    readings: [...a.readings, ...b.readings],
    payments: [...a.payments, ...b.payments],
    closedSettlements: [...a.closedSettlements, ...b.closedSettlements],
  }
}

test('Invariante: mit zwei Objekten rechnet jedes, als wäre es allein', () => {
  const rnd = makeRng(92)
  for (let i = 0; i < 200; i++) {
    const a = prefixed(randomDb(rnd), 'A')
    const b = prefixed(randomDb(rnd), 'B')
    const beide = merged(scopedSource(a, 'objekt-a'), scopedSource(b, 'objekt-b'))
    for (const [allein, propertyId] of [[a, 'objekt-a'], [b, 'objekt-b']] as const) {
      const imVerbund = snapshotFor(beide, propertyId, calendarYearPeriod(2025))
      const fuerSich = snapshotOf(sourceOf(allein), 2025)
      const fall = `Fall ${i}, ${propertyId}`
      assert.deepEqual(computeSettlement(imVerbund), computeSettlement(fuerSich), `${fall}: Abrechnung`)
      assert.deepEqual(rentLedger(imVerbund), rentLedger(fuerSich), `${fall}: Mietkonto`)
      assert.deepEqual(taxReport(imVerbund), taxReport(fuerSich), `${fall}: Steuer`)
      assert.deepEqual(consumptionOverview(imVerbund), consumptionOverview(fuerSich), `${fall}: Verbrauch`)
    }
  }
})

// ---------- Reihenfolge der Datensätze ----------
// Die Sammlungen sind Mengen (siehe die Schnappschuss-Grenze oben): In welcher Reihenfolge Wohnungen,
// Zähler, Ablesungen oder die Einträge einer Staffel in der Datenbank stehen, darf keine Zahl
// verschieben. Die Invariante zu §35a prüfte das schon, aber nur für drei Sammlungen und nur an den
// Summen je Mieter. Nachgemessen: Ohne das Sortieren der Geräte in unitCoveredDays und ohne das in
// personsAt blieb die ganze Suite grün, ohne das in meterSegments fiel es nur einem Test der
// Warmwasser-Aufteilung auf. Hier wird alles umgedreht, und verglichen werden alle vier Rechnungen
// ganz.
//
// **Eine Ausnahme ist gewollt**: Zwei Ablesungen desselben Zählers am selben Tag ordnet die
// Reihenfolge der Datei (#69, `ORDER BY rowid` in db/read.ts). randomDb erzeugt keine, und der
// Test prüft das, statt es anzunehmen.
function reversedDb(db: Db): Db {
  const back = <T>(list: T[] | undefined): T[] | undefined => list?.slice().reverse()
  return {
    ...db,
    units: db.units.slice().reverse(),
    tenancies: db.tenancies.slice().reverse().map((t) => ({
      ...t,
      personHistory: t.personHistory.slice().reverse(),
      prepayments: t.prepayments.slice().reverse(),
      baseRents: t.baseRents.slice().reverse(),
      ...(t.flatRates ? { flatRates: back(t.flatRates) } : {}),
      ...(t.heatingPrepayments ? { heatingPrepayments: back(t.heatingPrepayments) } : {}),
      prepaymentOverrides: Object.fromEntries(Object.entries(t.prepaymentOverrides).reverse()),
    })),
    meters: db.meters.slice().reverse(),
    readings: db.readings.slice().reverse(),
    payments: db.payments.slice().reverse(),
    costItems: db.costItems.slice().reverse().map((c) => ({
      ...c,
      ...(c.customShares ? { customShares: Object.fromEntries(Object.entries(c.customShares).reverse()) } : {}),
    })),
  }
}

// Verglichen wird als Menge. Manche Listen ordnet die Rechnung selbst (Mieter nach Namen, Monate),
// andere folgen bewusst der Reihenfolge, in der der Vermieter die Kosten angelegt hat; das ist eine
// Frage der Darstellung und keine der Zahlen. Jede Liste wird deshalb sortiert.
// **Die Sätze der Abrechnung bleiben außen vor**, und das ist eine Entscheidung: Ein Hinweis, der
// mehrere Mieter nennt („Für M2 (W2) und M3 (W3) …“), und ein Rechenweg, der Wohnungen aufzählt
// („W0: 94 Tage …; W1: 120 Tage …“, ebenso in der Steuerübersicht), folgen der Reihenfolge der Datei, und das ist dieselbe
// Darstellungsfrage im Satz. Von jedem Hinweis werden Code, Stufe und Art des betroffenen Eintrags
// verglichen, also ob derselbe Befund gemeldet wird; die Zahlen des Rechenwegs stehen ohnehin in
// den Anteilen. Die Meldungen der Verbrauchsübersicht nennen je Zähler einen Befund und werden als
// Menge von Sätzen verglichen, denn an ihnen hängt die Ampel „Zählerstände“.
function asSet(value: unknown, wording: ReadonlySet<string> = new Set()): unknown {
  if (Array.isArray(value)) return value.map((v) => asSet(v, wording)).sort((a, b) => compareText(JSON.stringify(a), JSON.stringify(b)))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([k]) => !wording.has(k))
      .sort(([a], [b]) => compareText(a, b))
      .map(([k, v]) => [k, k === 'subject' && v && typeof v === 'object' && 'kind' in v ? v.kind : asSet(v, wording)]))
  }
  return value
}

const allFour = (db: Db) => {
  const snapshot = snapshotFromDb(db, 2025)
  return {
    settlement: computeSettlement(snapshot),
    ledger: rentLedger(snapshot),
    tax: taxReport(snapshot),
    consumption: consumptionOverview(snapshot),
  }
}

test('Invariante: die Reihenfolge der Datensätze und Staffeleinträge ändert keine Zahl und keinen Befund', () => {
  const rnd = makeRng(27126)
  for (let i = 0; i < 400; i++) {
    const db = randomDb(rnd)
    // Je Staffel zwei Einträge mit verschiedenen Stichtagen, damit es etwas zu ordnen gibt.
    for (const t of db.tenancies) {
      const later = '2025-07'
      t.prepayments.push({ from: later, monthlyCents: Math.floor(rnd() * 30000) })
      t.baseRents.push({ from: '2020-01', monthlyCents: 50000 }, { from: later, monthlyCents: 50000 + Math.floor(rnd() * 20000) })
      if (t.start < '2025-07-01') t.personHistory.push({ from: '2025-07-01', persons: Math.floor(rnd() * 5) })
      if (t.flatRates) t.flatRates.push({ from: later, monthlyCents: Math.floor(rnd() * 15000) })
      if (rnd() < 0.3) t.heatingPrepayments = [{ from: '2020-01', monthlyCents: Math.floor(rnd() * 8000) }, { from: later, monthlyCents: Math.floor(rnd() * 8000) }]
      if (rnd() < 0.3) t.prepaymentOverrides = { '2024-01': Math.floor(rnd() * 200000), '2025-01': Math.floor(rnd() * 200000) }
    }
    // Ein Zähler, der im Jahr gegen ein neues Gerät mit eigener Kennung getauscht wurde, dazu ein
    // Hauptzähler. Ob die Wohnung das ganze Jahr gemessen ist, setzt die Rechnung aus beiden Geräten
    // zusammen, und davon hängt ab, ob der Hauptzähler zur Basis wird (#116). randomDb kennt je
    // Wohnung nur ein Gerät; ohne diesen Zusatz blieb eine Rechnung unbemerkt, die die Geräte in der
    // Reihenfolge der Datei aneinanderhängt.
    if (rnd() < 0.5) {
      db.units.push({ id: 'tausch', name: 'Tausch', areaM2: 50, participates: true })
      db.tenancies.push(tenancy({ id: 'tt', unitId: 'tausch', tenantName: 'MT', persons: 2, personHistory: [{ from: '2020-01-01', persons: 2 }] }))
      db.meters.push(
        { id: 'alt', unitId: 'tausch', type: 'kaltwasser', name: 'alt', unit: 'm³' },
        { id: 'neu', unitId: 'tausch', type: 'kaltwasser', name: 'neu', unit: 'm³' },
        { id: 'haupt', unitId: null, type: 'kaltwasser', name: 'haupt', unit: 'm³' },
      )
      db.readings.push(
        { id: 'alt-a', meterId: 'alt', date: '2024-12-31', value: 0 },
        { id: 'alt-b', meterId: 'alt', date: '2025-06-30', value: 40 },
        { id: 'neu-a', meterId: 'neu', date: '2025-06-30', value: 0 },
        { id: 'neu-b', meterId: 'neu', date: '2025-12-31', value: 30 },
        { id: 'haupt-a', meterId: 'haupt', date: '2024-12-31', value: 0 },
        { id: 'haupt-b', meterId: 'haupt', date: '2025-12-31', value: 500 },
      )
      db.costItems.push({ id: 'wasser', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 120000, key: 'meter', meterType: 'kaltwasser' })
    }
    const sameDay = new Set<string>()
    for (const r of db.readings) {
      const key = `${r.meterId}@${r.date}`
      if (sameDay.has(key)) assert.fail(`Fall ${i}: zwei Ablesungen am selben Tag (${key}); dort entscheidet die Datei`)
      sameDay.add(key)
    }
    const fall = `Fall ${i}\n${JSON.stringify(db)}`
    const vorwaerts = allFour(db)
    const rueckwaerts = allFour(reversedDb(db))
    const sentences = new Set(['text', 'finding', 'todo', 'reason', 'warnings', 'steps'])
    assert.deepEqual(asSet(rueckwaerts.settlement, sentences), asSet(vorwaerts.settlement, sentences), `${fall}: Abrechnung`)
    assert.deepEqual(asSet(rueckwaerts.ledger, sentences), asSet(vorwaerts.ledger, sentences), `${fall}: Mietkonto`)
    assert.deepEqual(asSet(rueckwaerts.tax, sentences), asSet(vorwaerts.tax, sentences), `${fall}: Steuer`)
    assert.deepEqual(asSet(rueckwaerts.consumption), asSet(vorwaerts.consumption), `${fall}: Verbrauch`)
  }
})

// ---------- Ganze Cent ----------
// Geld steht in ganzen Cent, und zwar in jedem Feld, das so heißt, nicht nur in den Anteilen, deren
// Summen die Invarianten oben prüfen: Zwei halbe Cent ergeben zusammen wieder einen ganzen, die
// Summenprobe sieht sie also nicht. Geprüft wird jedes Feld mit der Endung `Cents` in allen vier
// Rechnungen, auch die, die nur zum Vergleich daneben stehen (nachgemessen: ein ungerundeter
// Vergleichswert „nach Fläche“ in der Steuerübersicht blieb sonst in der ganzen Suite unbemerkt).
// Unter einem Feld `…Cents` ist alles Geld, auch eine Liste oder Zuordnung von Beträgen.
function leaves(value: unknown, where: string, out: [string, unknown][]): void {
  if (Array.isArray(value)) value.forEach((v, k) => leaves(v, `${where}[${k}]`, out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) leaves(v, `${where}.${k}`, out)
  else out.push([where, value])
}

function centFields(value: unknown, where: string, out: [string, unknown][] = []): [string, unknown][] {
  if (Array.isArray(value)) value.forEach((v, k) => centFields(v, `${where}[${k}]`, out))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k.endsWith('Cents')) leaves(v, `${where}.${k}`, out)
      else centFields(v, `${where}.${k}`, out)
    }
  }
  return out
}

test('Invariante: jeder Betrag in Cent ist eine ganze Zahl, in allen vier Rechnungen', () => {
  const rnd = makeRng(171717)
  let gezaehlt = 0
  for (let i = 0; i < 400; i++) {
    const db = randomDb(rnd)
    for (const [where, v] of centFields(allFour(db), 'Ergebnis')) {
      // Ein fehlender Vergleichswert ist kein Betrag.
      if (v === null || v === undefined) continue
      gezaehlt++
      assert.ok(Number.isInteger(v), `Fall ${i}: ${where} = ${String(v)} ist kein ganzer Cent\n${JSON.stringify(db)}`)
    }
  }
  assert.ok(gezaehlt > 50000, `nur ${gezaehlt} Beträge geprüft`)
})

// Mietkonto im laufenden Jahr (Refs #133, zweite Browserabnahme): Monate, deren erwarteter Eingang noch nicht
// verstrichen ist, sind noch nicht fällig und kein Rückstand (#334: Oktober 2026 ohne Bundesland fällig Mo 05.10.,
// erwartet bis Fr 09.10.). Dieselbe Regel wie beim Hinweis auf einen Rückstand.
test('Mietkonto mit Stichtag: künftige Monate sind „noch nicht fällig“ und kein Rückstand', () => {
  const db: Db = {
    ...emptyDb(),
    units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
    tenancies: [tenancy({ id: 't', unitId: 'a', tenantName: 'M', start: '2020-01-01', end: null, baseRents: [{ from: '2020-01', monthlyCents: 100000 }], prepayments: [] })],
    // Am 03.01. für neun Monate im Voraus (#281: das Mietkonto beginnt mit der ersten erfassten Zahlung im Objekt).
    payments: [{ id: 'p', tenancyId: 't', date: '2026-01-03', amountCents: 900000 }],
  }
  const snapshot = snapshotFromDb(db, 2026)
  const heute = rentLedger(snapshot, { asOf: '2026-10-09' })
  const row = heute.rows[0]
  if (!row) return assert.fail('keine Zeile')
  assert.deepEqual(row.months.map((m) => m.status), [...Array(9).fill('paid'), 'notDue', 'notDue', 'notDue'])
  assert.equal(row.arrearsCents, 0)
  assert.equal(row.openMonths, 0)
  assert.equal(heute.totals.openCents, 0)
  // Ein fälliger Monat ohne Zahlung ist offen: am Tag nach dem erwarteten Eingang fehlt der Oktober.
  const spaeter = rentLedger(snapshot, { asOf: '2026-10-10' })
  assert.equal(spaeter.rows[0]?.arrearsCents, 100000)
  assert.equal(spaeter.totals.openCents, 100000)
  // Ohne Stichtag ist das ganze Jahr fällig, wie bisher.
  assert.equal(rentLedger(snapshot).totals.openCents, 300000)
  // Das Soll und damit die Steuerübersicht hängen nicht am Stichtag.
  assert.equal(heute.totals.sollYearCents, 1200000)
  assert.equal(taxReport(snapshot).income.sollCents, 1200000)
})

test('Nicht umlagefähig: der gespeicherte Schlüssel ändert keine Zahl (#142)', () => {
  // Das Formular speichert für nicht umlagefähige Positionen jetzt die neutrale Vorgabe „area“
  // ohne Zuordnungen. Bestehende Positionen tragen irgendeinen Schlüssel; beides muss dieselben
  // Zahlen ergeben, in der Abrechnung, im Eigenanteil und in der Steuerübersicht.
  const withKey = (patch: Partial<CostItem>): Db => ({
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'EG', areaM2: 80, participates: true },
      { id: 'u2', name: 'OG', areaM2: 60, participates: false, selfUsed: true, selfPersons: 2 },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'A', start: '2025-01-01' })],
    meters: [{ id: 'm1', unitId: 'u1', name: 'KW', type: 'kaltwasser', unit: 'm³' }],
    costItems: [
      { id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 70000, key: 'area' },
      { id: 'c2', year: 2025, category: 'Nicht umlagefähig', description: 'Verwaltung', amountCents: 36000, key: 'area', ...patch },
      { id: 'c3', year: 2025, category: RESERVE_CATEGORY, description: 'Rücklage', amountCents: 90000, key: 'area', ...patch },
    ],
  })
  const numbers = (db: Db) => {
    const s = computeSettlement(snapshotFromDb(db, 2025))
    const t = taxReport(snapshotFromDb(db, 2025))
    return {
      shares: s.statements.map((st) => [st.tenancyId, st.totalShareCents]),
      landlord: s.landlord.totalCents,
      self: s.selfUsedShareCents,
      total: s.totalCostsCents,
      tax: [t.expenses.totalCents, t.reserveContributionCents, t.selfUsedShareCents, t.surplusSollCents, t.surplusPaidCents],
    }
  }
  const neutral = numbers(withKey({}))
  for (const patch of [
    { key: 'persons' },
    { key: 'meter', meterType: 'kaltwasser' },
    { key: 'custom', customShares: { u1: 50, u2: 50 } },
  ] satisfies Partial<CostItem>[]) {
    assert.deepEqual(numbers(withKey(patch)), neutral, JSON.stringify(patch))
  }
  // **Die Direktzuordnung ist seit #163 eine Angabe für die Steuer**: Sie ordnet die Verwaltung der
  // eigenen Wohnung zu, die dann ganz privat ist (360 € statt 360 € × 60/140 = 154,29 €). Die
  // Abrechnung bleibt dieselbe, die Rücklage ebenso.
  const direkt = numbers(withKey({ key: 'direct', directUnitId: 'u2' }))
  assert.deepEqual({ ...direkt, tax: direkt.tax.slice(0, 3) }, { ...neutral, tax: neutral.tax.slice(0, 3) })
  assert.deepEqual(direkt.tax.slice(3), neutral.tax.slice(3).map((x) => x + (36000 - 15429)), 'weniger abziehbar, also mehr Überschuss')
})

// Die Bausteine der einen Rundungsregel (#202) für sich: `distributeCents` verteilt den Betrag
// über alle Empfänger, `distributeLaborCents` den Lohnanteil innerhalb der Kostenanteile.
const tenant = (key: string, raw: number) => ({ key, landlord: false, raw })
const landlordLine = (key: string, raw: number) => ({ key, landlord: true, raw })

test('Restverfahren (#202): Gleichstand geht zuerst an den Vermieter, dann nach der Kennung, nie an eine Zeile mit 0', () => {
  // 33,5 / 33,5 / 32,5 ct und 0,5 ct Eigenanteil: zwei Restcent, alle Reste 0,5.
  assert.deepEqual(distributeCents(100, [tenant('tb', 33.5), tenant('ta', 33.5), tenant('tc', 32.5), landlordLine('selfUse', 0.5), landlordLine('vacancy', 0)]), [33, 34, 32, 1, 0])
  // Reste, die nur durch Rauschen verschieden sind, gelten als gleich.
  assert.deepEqual(distributeCents(2, [tenant('t1', 0.5000000001), landlordLine('selfUse', 0.4999999999), tenant('t2', 1)]), [0, 1, 1])
  // Ein Rest des Vermieters aus Rauschen ist 0 und bekommt nichts, auch nicht als −1 + 1.
  assert.deepEqual(distributeCents(100, [tenant('t1', 100 / 3), tenant('t2', 100 / 3), tenant('t3', 100 / 3), landlordLine('vacancy', -1e-12)]), [34, 33, 33, 0])
  assert.deepEqual(distributeCents(100, [tenant('t1', 100 / 3), tenant('t2', 100 / 3), tenant('t3', 100 / 3), landlordLine('vacancy', 1e-12)]), [34, 33, 33, 0])
  // Gutschrift: das Spiegelbild.
  assert.deepEqual(distributeCents(-100, [tenant('tb', -33.5), tenant('ta', -33.5), tenant('tc', -32.5), landlordLine('selfUse', -0.5)]), [-33, -34, -32, -1])
})

test('§35a (#202): der Lohn wird innerhalb der Kostenanteile verteilt, zusammen genau L, ganz Lohn = Kostenanteil', () => {
  const lines = [40, 51, 103].map((a, k) => tenant(`t${k}`, (30000 * a) / 194))
  const shares = distributeCents(30000, lines)
  assert.deepEqual(shares, [6185, 7887, 15928])
  // 299,99 € Lohn: Der größte Rest (t0) hat keine Luft, der Cent geht an t1.
  assert.deepEqual(distributeLaborCents(29999, 30000, lines, shares).cents, [6185, 7887, 15927])
  assert.deepEqual(distributeLaborCents(30000, 30000, lines, shares).cents, shares)
  // Mit Zeilen des Vermieters: der Lohn verteilt sich auch dorthin.
  const mixed = [tenant('anna', 5447.073474470734), tenant('ben', 2734.7447073474473), landlordLine('selfUse', 21818.18181818182)]
  const m = distributeCents(30000, mixed)
  assert.deepEqual(m, [5447, 2735, 21818])
  assert.deepEqual(distributeLaborCents(20000, 30000, mixed, m).cents, [3631, 1823, 14546])
})

test('Restverfahren und §35a (#202) an Zufallswerten: Summe, Rundung je Zeile, Lohn in den Kostenanteilen', () => {
  const rnd = makeRng(202)
  for (let i = 0; i < 20000; i++) {
    const n = 1 + Math.floor(rnd() * 6)
    const amount = 1 + Math.floor(rnd() * (rnd() < 0.4 ? 30 : 300000))
    const weights = Array.from({ length: n }, () => (rnd() < 0.2 ? 0 : rnd() < 0.3 ? 1 : rnd()))
    const wsum = weights.reduce((a, b) => a + b, 0)
    if (wsum === 0) continue
    const lines = weights.map((w, k) => ({ key: `r${k}`, landlord: rnd() < 0.4, raw: (amount * w) / wsum }))
    const shares = distributeCents(amount, lines)
    const fall = `Fall ${i}: ${JSON.stringify({ amount, lines, shares })}`
    assert.equal(shares.reduce((a, b) => a + b, 0), amount, fall)
    shares.forEach((c, k) => {
      assert.ok(Math.abs(c - lines[k].raw) < 1, fall)
      if (lines[k].raw === 0) assert.equal(c, 0, fall)
    })
    const pick = rnd()
    const labor = pick < 0.3 ? amount : pick < 0.6 ? Math.max(1, amount - 1 - Math.floor(rnd() * 3)) : Math.max(1, Math.floor(amount * rnd()))
    const l = distributeLaborCents(labor, amount, lines, shares)
    assert.equal(l.cents.reduce((a, b) => a + b, 0), labor, `${fall} Lohn ${labor}: ${l.cents}`)
    l.cents.forEach((c, k) => {
      assert.ok(c >= 0 && c <= shares[k], `${fall} Lohn ${labor}: ${l.cents}`)
      assert.ok(Math.abs(c - l.exact[k]) < 1, `${fall} Lohn ${labor}: ${l.cents}`)
    })
    if (labor === amount) assert.deepEqual(l.cents, shares, fall)
  }
})

// ---------- Eine Rundungsregel für jede Verteilung (#202) ----------
// Jede Position wird genau einmal nach dem Restverfahren über alle Empfänger verteilt: die Zeilen
// der Mieter und je Grund eine Zeile des Vermieters (Eigennutzung, Leerstand, Pauschale …). Damit
// ergibt die Summe immer genau den Betrag, jede Zeile ist ihr exakter Wert auf- oder abgerundet,
// und keine wechselt das Vorzeichen. Der §35a-Lohnanteil wird innerhalb derselben Zeilen verteilt.

test('Eine Rundungsregel (#202): 1,00 € auf 67/67/65 m² vermietet und 1 m² selbstgenutzt, der Vermieter steht nie bei −1 Cent', () => {
  // Exakt: 33,5 / 33,5 / 32,5 ct für die Mieter und 0,5 ct Eigenanteil, zusammen genau 100 ct.
  // Abgerundet 33 + 33 + 32 + 0 = 98 ct, zwei Restcent. Alle vier Reste sind gleich (0,5); dann
  // bekommt zuerst die Zeile des Vermieters einen Cent, danach entscheidet die Kennung (ta vor tb).
  // Ergebnis 34 / 33 / 32 ct und 1 ct Eigenanteil. Vorher: jeder Mieter für sich gerundet,
  // 34 / 34 / 33 ct = 1,01 €, und der Vermieter stand bei −1 Cent.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 67, participates: true },
      { id: 'b', name: 'B', areaM2: 67, participates: true },
      { id: 'c', name: 'C', areaM2: 65, participates: true },
      { id: 'e', name: 'E', areaM2: 1, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: ['a', 'b', 'c'].map((u) => tenancy({ id: `t${u}`, unitId: u, tenantName: u, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: 100, key: 'area', labor35aCents: 100 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => statementOf(s, t).totalShareCents), [34, 33, 32])
  assert.equal(s.landlord.totalCents, 1)
  assert.deepEqual(s.landlord.rows[0]?.landlordParts, [{ reason: 'selfUse', cents: 1 }])
  assert.equal(s.selfUsedShareCents, 1)
  // Ganz Lohn: der Lohnanteil ist der Kostenanteil, zusammen 99 ct und nicht 1,01 €.
  for (const t of ['ta', 'tb', 'tc']) assert.equal(statementOf(s, t).total35aCents, statementOf(s, t).totalShareCents, t)
  // Der Rechenweg nennt bei tc, warum 32,5 ct zu 32 ct werden.
  const step = statementOf(s, 'tc').rows[0]?.steps?.find((x) => x.label === 'Ergebnis, auf Cent gerundet')
  assert.equal(step?.value, '0,32 € (Restcent-Verfahren: rechnerisch 0,325 €; damit die Anteile zusammen genau den Rechnungsbetrag ergeben, weicht dieser Anteil um einen Cent von der gewöhnlichen Rundung ab)')
})

test('Eine Rundungsregel (#202): 300,00 € mit 299,99 € Lohn auf 40/51/103 m², voll vermietet', () => {
  // Kosten exakt 6.185,567 / 7.886,598 / 15.927,835 ct; abgerundet 29.998, zwei Restcent an die
  // größten Reste (t2, t1): 6.185 / 7.887 / 15.928 ct. Lohn exakt × 29.999/30.000: 6.185,361 /
  // 7.886,335 / 15.927,304; abgerundet 29.998, ein Restcent. Der größte Rest (t0) hat keine Luft,
  // sein Kostenanteil ist 6.185; also t1: 6.185 / 7.887 / 15.927 ct, zusammen genau 29.999.
  const db: Db = {
    ...emptyDb(),
    units: [40, 51, 103].map((a, n) => ({ id: `u${n}`, name: `W${n}`, areaM2: a, participates: true })),
    tenancies: [0, 1, 2].map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `M${n}`, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 30000, key: 'area', labor35aCents: 29999 }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(['t0', 't1', 't2'].map((t) => statementOf(s, t).totalShareCents), [6185, 7887, 15928])
  assert.deepEqual(['t0', 't1', 't2'].map((t) => statementOf(s, t).total35aCents), [6185, 7887, 15927])
  assert.equal(s.landlord.rows.length, 0)
  // Der Rechenweg nennt den Restcent des Lohns bei t1 (rechnerisch 78,86 €, bescheinigt 78,87 €).
  const step = statementOf(s, 't1').rows[0]?.steps?.find((x) => x.label === 'davon Lohnanteil nach § 35a EStG')
  assert.equal(step?.value, '78,87 € (rechnerisch 78,8634 €; Restcent: damit die Lohnanteile zusammen genau den Lohnanteil der Rechnung ergeben, ist dieser einen Cent höher als gewöhnlich gerundet)')
})

test('Eine Rundungsregel (#202): Mieterwechsel, 300 € mit 200 € Lohn, Wohnung 45 von 165 m²', () => {
  // Anna bis 31.08. (243 Tage), Ben ab 01.09. (122 Tage), EG 120 m² selbstgenutzt.
  // Kosten exakt: Anna 5.447,073, Ben 2.734,745, Eigenanteil 21.818,182 ct (zusammen 30.000).
  // Abgerundet 29.999, der Restcent an den größten Rest (Ben, 0,745): 5.447 / 2.735 / 21.818.
  // Lohn exakt × 2/3: Anna 3.631,382, Ben 1.823,163, Eigenanteil 14.545,455; abgerundet 19.999,
  // der Restcent an den größten Rest (Eigenanteil, 0,455). Anna 36,31 €, Ben 18,23 € wie von Hand.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'w', name: 'Wohnung', areaM2: 45, participates: true },
      { id: 'eg', name: 'EG', areaM2: 120, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: [
      tenancy({ id: 'anna', unitId: 'w', tenantName: 'Anna', persons: 1, start: '2024-01-01', end: '2025-08-31' }),
      tenancy({ id: 'ben', unitId: 'w', tenantName: 'Ben', persons: 1, start: '2025-09-01' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hausmeister', amountCents: 30000, key: 'area', labor35aCents: 20000 }],
  }
  const traces: AllocationTrace[] = []
  const s = computeSettlement(snapshotFromDb(db, 2025), { onAllocation: (a) => traces.push(a) })
  assert.deepEqual([statementOf(s, 'anna').totalShareCents, statementOf(s, 'ben').totalShareCents, s.selfUsedShareCents], [5447, 2735, 21818])
  assert.deepEqual([statementOf(s, 'anna').total35aCents, statementOf(s, 'ben').total35aCents], [3631, 1823])
  const self = traces[0]?.lines.find((l) => l.recipient === 'selfUse')
  assert.equal(self?.laborCents, 14546, 'der Restcent des Lohns liegt beim Eigenanteil')
})

test('Eine Rundungsregel (#202): volle Umlage mit Resten, die sich zu ganzen Cent ergänzen, ergibt keine Zeile des Vermieters', () => {
  // 100 ct auf drei gleiche Flächen: exakt je 33,333… ct, der Rest des Vermieters ist rechnerisch 0
  // und nur durch Gleitkomma-Rauschen nicht genau 0. Er bekommt keinen Cent: 34 / 33 / 33.
  for (const [n, amount] of [[3, 100], [6, 100], [7, 100], [3, 1000001], [7, 99999], [11, 12345]] as const) {
    const db: Db = {
      ...emptyDb(),
      units: Array.from({ length: n }, (_, k) => ({ id: `u${k}`, name: `W${k}`, areaM2: 33.3, participates: true })),
      tenancies: Array.from({ length: n }, (_, k) => tenancy({ id: `t${k}`, unitId: `u${k}`, tenantName: `M${k}`, persons: 1 })),
      costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: amount, key: 'area' }],
    }
    const traces: AllocationTrace[] = []
    const s = computeSettlement(snapshotFromDb(db, 2025), { onAllocation: (a) => traces.push(a) })
    assert.equal(s.landlord.rows.length, 0, `${n} Wohnungen, ${amount} ct: ${JSON.stringify(s.landlord.rows)}`)
    for (const l of traces[0]?.lines ?? assert.fail('keine Verteilung')) if (l.landlord) assert.equal(l.exact, 0, `${n}, ${amount}: ${l.recipient} ${l.exact}`)
    const shares = s.statements.map((st) => st.totalShareCents)
    assert.equal(shares.reduce((a, b) => a + b, 0), amount)
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1, `${shares}`)
  }
})

test('Eine Rundungsregel (#202): eine selbstgenutzte Wohnung mit exakt 0 Anteil bekommt keinen Cent', () => {
  // Selbstgenutzt mit 0 m²: Ihr exakter Anteil nach Fläche ist 0. 101 ct auf zwei gleiche
  // vermietete Wohnungen: je 50,5 ct, der Restcent an t0. Weder Eigenanteil noch Vermieterzeile.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 50, participates: true },
      { id: 'b', name: 'B', areaM2: 50, participates: true },
      { id: 'e', name: 'E', areaM2: 0, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: [tenancy({ id: 't0', unitId: 'a', tenantName: 'A', persons: 1 }), tenancy({ id: 't1', unitId: 'b', tenantName: 'B', persons: 1 })],
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: 101, key: 'area' }],
  }
  const traces: AllocationTrace[] = []
  const s = computeSettlement(snapshotFromDb(db, 2025), { onAllocation: (a) => traces.push(a) })
  assert.deepEqual(s.statements.map((st) => st.totalShareCents), [51, 50])
  assert.equal(s.selfUsedShareCents, 0)
  assert.equal(s.landlord.rows.length, 0)
  for (const l of traces[0]?.lines.filter((x) => x.landlord) ?? assert.fail('keine Verteilung')) assert.deepEqual([l.exact, l.cents], [0, 0], l.recipient)
})

test('Eine Rundungsregel (#202): Gutschrift und Rechnung sind spiegelbildlich', () => {
  const make = (amountCents: number): Db => ({
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 67, participates: true },
      { id: 'b', name: 'B', areaM2: 67, participates: true },
      { id: 'c', name: 'C', areaM2: 65, participates: true },
      { id: 'e', name: 'E', areaM2: 1, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: ['a', 'b', 'c'].map((u) => tenancy({ id: `t${u}`, unitId: u, tenantName: u, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents, key: 'area' }],
  })
  const plus = computeSettlement(snapshotFromDb(make(100), 2025))
  const minus = computeSettlement(snapshotFromDb(make(-100), 2025))
  assert.deepEqual(minus.statements.map((st) => st.totalShareCents), plus.statements.map((st) => -st.totalShareCents))
  assert.equal(minus.selfUsedShareCents, -plus.selfUsedShareCents)
  assert.deepEqual(minus.landlord.rows[0]?.landlordParts, [{ reason: 'selfUse', cents: -1 }])
})

// Der Zufallsbestand für die Rundungsregel: randomDb und randomLaborDb, als Schnappschuss erweitert
// um das, was die db.json nicht kennt: Teilnehmer, Einzelbeträge (auch für die eigene Wohnung),
// Gemeinschaftsabrechnung mit Miteigentumsanteilen, dazu eine selbstgenutzte Wohnung mit 1 oder 0 m².
// Leerstand, Pauschale, Inklusivmiete, Hauptzähler, Gutschriften und Lohn nahe am Betrag bringen
// randomDb und randomLaborDb mit.
function randomRoundingSnapshot(rnd: Rng, i: number) {
  const db = i % 2 === 0 ? randomDb(rnd) : randomLaborDb(rnd)
  if (rnd() < 0.3) db.units.push({ id: 'klein', name: 'Klein', areaM2: rnd() < 0.5 ? 1 : 0, participates: false, selfUsed: true, selfPersons: 1 })
  const snapshot = snapshotFromDb(db, 2025)
  for (const u of snapshot.units) if (rnd() < 0.8) u.mea = Math.round(rnd() * 300)
  for (const c of snapshot.costItems) {
    if (isNotAllocable(c.category) || rnd() < 0.5) continue
    const r = rnd()
    if (r < 0.25) c.participantUnitIds = snapshot.units.filter(() => rnd() < 0.6).map((u) => u.id)
    else if (r < 0.5 && c.amountCents > 0) {
      c.key = 'amounts'
      const given: Record<string, number> = {}
      for (const t of snapshot.tenancies) if (rnd() < 0.7) given[t.id] = Math.floor((rnd() * c.amountCents) / (snapshot.tenancies.length + 1))
      c.tenancyAmounts = given
      const selfGiven: Record<string, number> = {}
      for (const u of snapshot.units) if (u.selfUsed && rnd() < 0.7) selfGiven[u.id] = Math.floor((rnd() * c.amountCents) / (snapshot.units.length + 2))
      c.selfAmounts = selfGiven
    } else if (r < 0.75) {
      c.key = 'external'
      c.externalBasis = { measure: rnd() < 0.5 ? 'mea' : rnd() < 0.5 ? 'area' : 'units', total: 1 + Math.floor(rnd() * 3000), totalCents: Math.abs(c.amountCents) * 3 }
    }
  }
  // #801: Schlüssel nach Anzahl der Geräte, mit eigenem Zufallsstrom, damit die übrigen Fälle dieselben bleiben. Geräte mit
  // Einbau im Jahr (Abschnitte), Ausbau, gemietet und vom Mieter eingebaut.
  const dev = makeRng(i * 31 + 801)
  const equipment: SnapshotEquipment[] = []
  for (const u of snapshot.units) {
    if (dev() < 0.2) continue
    const day = `2025-${String(1 + Math.floor(dev() * 12)).padStart(2, '0')}-${String(1 + Math.floor(dev() * 28)).padStart(2, '0')}`
    equipment.push({ id: `g${equipment.length}`, unitId: u.id, kind: 'smokeAlarm', label: 'Rauchwarnmelder', quantity: 1 + Math.floor(dev() * 5), installedOn: dev() < 0.3 ? day : '2019', removedOn: dev() < 0.15 ? day : null, ownership: dev() < 0.1 ? 'tenant' : dev() < 0.2 ? 'rented' : null, responsible: null })
  }
  // Zusätzliche Positionen statt umgeschriebener (Durchsicht K4): Die übrigen Schlüssel behalten ihre Fälle.
  const extra = Math.floor(dev() * 3)
  for (let k = 0; k < extra; k++) {
    const cents = (1 + Math.floor(dev() * 200000)) * (dev() < 0.1 ? -1 : 1)
    snapshot.costItems.push({ id: `geraete${k}`, period: snapshot.period.key, category: 'Sonstige Betriebskosten', description: `Wartung Melder ${k}`, amountCents: cents, key: 'devices', deviceKind: 'smokeAlarm' })
  }
  return equipment.length > 0 ? { ...snapshot, equipment } : snapshot
}

test('Invariante (#202): jede Zeile ist ihr exakter Wert gerundet, die Summe ist der Betrag, §35a liegt in den Kostenanteilen', () => {
  const rnd = makeRng(2022026)
  let traced = 0
  let withLabor = 0
  let landlordLines = 0
  for (let i = 0; i < 1500; i++) {
    const snapshot = randomRoundingSnapshot(rnd, i)
    const traces: AllocationTrace[] = []
    const s = computeSettlement(snapshot, { onAllocation: (a) => traces.push(a) })
    const fall = `Fall ${i}\n${JSON.stringify(snapshot)}`
    for (const item of snapshot.costItems) {
      const trace = traces.find((x) => x.costItemId === item.id) ?? assert.fail(`${fall}: Position ${item.id} ohne Verteilung`)
      traced++
      const A = item.amountCents
      assert.equal(trace.lines.reduce((a, l) => a + l.cents, 0), A, `${fall}: ${item.id} Summe`)
      for (const l of trace.lines) {
        const ctx = `${fall}: ${item.id} ${l.recipient} exakt ${l.exact} → ${l.cents}`
        // Jede Zeile ist ihr exakter Wert, ab- oder aufgerundet.
        assert.ok(Math.abs(l.cents - l.exact) < 1 + 1e-6, ctx)
        // Exakt 0 ergibt 0 Cent.
        if (Math.abs(l.exact) < 1e-6) assert.equal(l.cents, 0, ctx)
        // Keine Zeile des Vermieters gegen das Vorzeichen der Position. Das gilt nur für
        // widerspruchsfreie Daten, wie sie der Generator erzeugt; sich überschneidende
        // Mietverhältnisse und rückwärts laufende Zähler durchbrechen es (Durchsicht #203).
        if (l.landlord) {
          assert.ok(l.cents === 0 || Math.sign(l.cents) === Math.sign(A), ctx)
          if (l.cents !== 0) landlordLines++
        }
      }
      // Was die Abrechnung ausweist, sind genau diese Zeilen.
      const { tenants, landlord } = rowsOfItem(s, item.id)
      assert.equal(tenants.reduce((a, r) => a + r.shareCents, 0) + landlord, A, `${fall}: ${item.id}`)
      for (const st of s.statements) {
        const row = st.rows.find((r) => r.costItemId === item.id)
        if (!row) continue
        const line = trace.lines.find((l) => l.recipient === st.tenancyId) ?? assert.fail(`${fall}: ${item.id} ${st.tenancyId} ohne Zeile`)
        assert.equal(row.shareCents, line.cents, `${fall}: ${item.id} ${st.tenancyId}`)
        assert.equal(row.labor35aCents, line.laborCents, `${fall}: ${item.id} ${st.tenancyId} Lohn`)
      }
      // §35a: in jeder Zeile zwischen 0 und dem Kostenanteil, zusammen genau L, ganz Lohn = Kosten.
      const L = validLabor35aCents(item) ?? 0
      if (L > 0) {
        withLabor++
        assert.equal(trace.lines.reduce((a, l) => a + l.laborCents, 0), L, `${fall}: ${item.id} Σ Lohn`)
        for (const l of trace.lines) {
          assert.ok(l.laborCents >= 0 && l.laborCents <= Math.max(0, l.cents), `${fall}: ${item.id} ${l.recipient} Lohn ${l.laborCents} bei Anteil ${l.cents}`)
          if (L === A) assert.equal(l.laborCents, l.cents, `${fall}: ${item.id} ${l.recipient} ganz Lohn`)
          else assert.ok(Math.abs(l.laborCents - l.laborExact) < 1 + 1e-6, `${fall}: ${item.id} ${l.recipient} Lohn ${l.laborCents} exakt ${l.laborExact}`)
        }
      } else {
        for (const l of trace.lines) assert.equal(l.laborCents, 0, `${fall}: ${item.id} ohne Lohn`)
      }
    }
    // Der Eigenanteil ist genau die Zeile der Eigennutzung, ohne eigenes Runden.
    const self = traces.filter((x) => !x.forced).flatMap((x) => x.lines.filter((l) => l.recipient === 'selfUse')).reduce((a, l) => a + l.cents, 0)
    assert.equal(s.selfUsedShareCents, self, `${fall}: Eigenanteil`)
    assertLandlordParts(s, snapshot.tenancies.length, fall)
  }
  assert.ok(traced > 2000 && withLabor > 300 && landlordLines > 1000, `zu wenig geprüft: ${traced} Positionen, ${withLabor} mit Lohn, ${landlordLines} Vermieterzeilen`)
})

test('Eine Rundungsregel (#202): eine vorher abgeschlossene Abrechnung bleibt, die Abweichung wird gezeigt', () => {
  // Eingefroren mit der alten Regel: 34 / 34 / 33 ct. Heute: 34 / 33 / 32 ct. Der eingefrorene
  // Stand bleibt, wie er ist; der Vergleich nennt je Mieter den Cent zu seinen Gunsten.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 67, participates: true },
      { id: 'b', name: 'B', areaM2: 67, participates: true },
      { id: 'c', name: 'C', areaM2: 65, participates: true },
      { id: 'e', name: 'E', areaM2: 1, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: ['a', 'b', 'c'].map((u) => tenancy({ id: `t${u}`, unitId: u, tenantName: u, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Hauswart', amountCents: 100, key: 'area' }],
  }
  const today = computeSettlement(snapshotFromDb(db, 2025))
  const old = new Map([['ta', 34], ['tb', 34], ['tc', 33]])
  const frozen = {
    statements: today.statements.map((st) => {
      const share = old.get(st.tenancyId) ?? assert.fail(`kein alter Anteil für ${st.tenancyId}`)
      return { ...st, totalShareCents: share, balanceCents: st.balanceCents + st.totalShareCents - share }
    }),
  }
  const r = compareWithFrozen(frozen, today, '2026-12-31', '2026-06-01')
  assert.equal(r.comparable, true)
  assert.deepEqual(r.deviations.map((d) => [d.tenancyId, d.differenceCents, d.direction]), [['tb', 1, 'tenant'], ['tc', 1, 'tenant']])
})

// ---------- Durchsicht von #203 ----------

test('Eine Rundungsregel (Durchsicht #203): sich überschneidende Mietverhältnisse fressen den Eigenanteil nicht', () => {
  // 4.949,60 € Grundsteuer nach Einheiten, fünf Einheiten, u0 selbstgenutzt. In u1 stehen zwei
  // ganzjährige Mietverhältnisse, eines mit Pauschale: Die Mieter tragen rechnerisch 5 × 989,92 €,
  // also schon den ganzen Betrag. Der Eigenanteil bleibt trotzdem genau A/5 = 989,92 €; der
  // Überhang erscheint als negativer Leerstand. Vorher stand der Eigenanteil bei 0, und 989,92 €
  // privater Kosten erschienen in der Steuerübersicht als abziehbar.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u0', name: 'Eigen', areaM2: 50, participates: false, selfUsed: true, selfPersons: 1 },
      ...[1, 2, 3, 4].map((n) => ({ id: `u${n}`, name: `W${n}`, areaM2: 50, participates: true })),
    ],
    tenancies: [
      ...[1, 2, 3, 4].map((n) => tenancy({ id: `t${n}`, unitId: `u${n}`, tenantName: `M${n}`, persons: 1 })),
      tenancy({ id: 't1b', unitId: 'u1', tenantName: 'Doppelt', persons: 1, costModel: 'flatRate' }),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 494960, key: 'units' }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(s.selfUsedShareCents, 98992)
  assert.deepEqual(s.landlord.rows[0]?.landlordParts, [
    { reason: 'selfUse', cents: 98992 }, { reason: 'flatRate', cents: 98992 }, { reason: 'vacancy', cents: -98992 },
  ])
  assert.equal(s.statements.reduce((a, st) => a + st.totalShareCents, 0) + s.landlord.totalCents, 494960)
})

test('Eine Rundungsregel (Durchsicht #203): der Rechenweg einer Gutschrift rundet kaufmännisch symmetrisch', () => {
  // −1,00 € auf 67/67/65 m² und 1 m² selbstgenutzt: exakt −33,5 / −33,5 / −32,5 und −0,5 ct.
  // Verteilt −34 / −33 / −32 und −1. Kaufmännisch gerundet wären es −34 / −34 / −33: Der Hinweis
  // auf den Restcent gehört an tb und tc, nicht an ta.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'a', name: 'A', areaM2: 67, participates: true },
      { id: 'b', name: 'B', areaM2: 67, participates: true },
      { id: 'c', name: 'C', areaM2: 65, participates: true },
      { id: 'e', name: 'E', areaM2: 1, participates: false, selfUsed: true, selfPersons: 1 },
    ],
    tenancies: ['a', 'b', 'c'].map((u) => tenancy({ id: `t${u}`, unitId: u, tenantName: u, persons: 1 })),
    costItems: [{ id: 'c1', year: 2025, category: 'Hauswart', description: 'Gutschrift', amountCents: -100, key: 'area' }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.deepEqual(['ta', 'tb', 'tc'].map((t) => statementOf(s, t).totalShareCents), [-34, -33, -32])
  const hinted = (t: string) => statementOf(s, t).rows[0]?.steps?.find((x) => x.label === 'Ergebnis, auf Cent gerundet')?.value.includes('Restcent-Verfahren')
  assert.deepEqual(['ta', 'tb', 'tc'].map(hinted), [false, true, true])
})

test('Eine Rundungsregel (Durchsicht #203): ein rückwärts laufender Zähler außerhalb wird nicht verteilt', () => {
  // Datenfehler: Der Zähler der Wohnung außerhalb läuft von 100 auf 50 zurück. Die Basis wäre
  // 100 − 50 = 50, der Mieter trüge rechnerisch 200 %, „außerhalb“ −100 %. Bis zur Systemprüfung wurde genau so
  // verteilt (20.000 Cent beim Mieter einer Rechnung über 10.000), ohne Hinweis an der Abrechnung. Seitdem ist das ein
  // Fehler (`meter.negative-in-key`), und der Vermieter trägt die Position, bis die Ablesung stimmt.
  const db: Db = {
    ...emptyDb(),
    units: [
      { id: 'u1', name: 'W1', areaM2: 50, participates: true },
      { id: 'u2', name: 'Außen', areaM2: 50, participates: false },
    ],
    tenancies: [tenancy({ id: 't1', unitId: 'u1', tenantName: 'M1', persons: 1 })],
    meters: [
      { id: 'm1', unitId: 'u1', type: 'kaltwasser', name: 'm1', unit: 'm³' },
      { id: 'm2', unitId: 'u2', type: 'kaltwasser', name: 'm2', unit: 'm³' },
    ],
    readings: [
      ...readingsOf('m1', [{ date: '2024-12-31', value: 0 }, { date: '2025-12-31', value: 100 }]),
      ...readingsOf('m2', [{ date: '2024-12-31', value: 100 }, { date: '2025-12-31', value: 50 }]),
    ],
    costItems: [{ id: 'c1', year: 2025, category: 'Wasser/Abwasser', description: 'Wasser', amountCents: 10000, key: 'meter', meterType: 'kaltwasser' }],
  }
  const s = computeSettlement(snapshotFromDb(db, 2025))
  assert.equal(statementOf(s, 't1').totalShareCents, 0)
  assert.equal(s.landlord.totalCents, 10000)
  assert.deepEqual(s.notices.filter((n) => n.level === 'error').map((n) => [n.code, n.subject]), [['meter.negative-in-key', { kind: 'meter', id: 'm2' }]])
})

// #311: Abrechnung und Mietkonto sagen dieselbe Vorauszahlung, je Mietverhältnis. Beide rechnen über
// `rateInMonth`; ohne Jahreskorrektur und ohne Heizstaffel ist die angerechnete Vorauszahlung genau
// die Summe des Mietkontos. Dazu je Monat: anteilig zwischen 0 und der Rate, die Rate im vollen Monat,
// 0 ohne Tag im Mietverhältnis. randomDb setzt Einzüge auf den Monatsersten; Ein- und Auszugstage
// werden hier mit einem eigenen Zufallsstrom verschoben, damit die übrigen Invarianten dieselben
// Bestände behalten.
test('Invariante (#311): Abrechnung = Mietkonto je Mietverhältnis, Monatsanteil zwischen 0 und der Rate', () => {
  const rnd = makeRng(20261017)
  const days = makeRng(311)
  const day = (): string => String(1 + Math.floor(days() * 28)).padStart(2, '0')
  let partialSeen = 0
  for (let i = 0; i < 500; i++) {
    const db = randomDb(rnd)
    for (const t of db.tenancies) {
      if (days() < 0.6) t.start = `${t.start.slice(0, 8)}${day()}`
      if (t.end && days() < 0.6) t.end = `${t.end.slice(0, 8)}${day()}`
      if (t.end && t.end < t.start) t.end = t.start
      if (days() < 0.3) t.prepayments.push({ from: `2025-${String(1 + Math.floor(days() * 12)).padStart(2, '0')}`, monthlyCents: Math.floor(days() * 30000) })
    }
    const snapshot = snapshotFromDb(db, 2025)
    const s = computeSettlement(snapshot)
    const rows = new Map(ledgerRows(snapshot, calendarYearPeriod(2025)).map((r) => [r.tenancyId, r]))
    for (const st of s.statements) {
      if (st.prepaymentOverridden) continue
      const row = rows.get(st.tenancyId) ?? assert.fail(`Fall ${i}: keine Zeile im Mietkonto für ${st.tenancyId}`)
      assert.equal(st.prepaymentCents, row.prepaymentYearCents + (row.heatingPrepaymentYearCents ?? 0), `Fall ${i}, ${st.tenancyId}\n${JSON.stringify(db)}`)
    }
    for (const t of db.tenancies) {
      const row = rows.get(t.id)
      if (!row) continue
      for (const mo of row.months) {
        const month = `2025-${String(mo.month).padStart(2, '0')}`
        const share = monthShare(t, month)
        let rate = 0
        for (const e of [...t.prepayments].sort((a, b) => compareText(a.from, b.from))) if (e.from <= month) rate = e.monthlyCents
        const context = `Fall ${i}, ${t.id}, ${month}: ${mo.prepaymentCents} bei Rate ${rate}, ${share.days}/${share.of}`
        if (share.days === 0) assert.equal(mo.prepaymentCents, 0, context)
        else if (share.days === share.of) assert.equal(mo.prepaymentCents, rate, context)
        else {
          partialSeen++
          assert.ok(mo.prepaymentCents >= 0 && mo.prepaymentCents <= rate, context)
          assert.deepEqual(mo.share, share, context)
        }
      }
    }
  }
  assert.ok(partialSeen > 100, `nur ${partialSeen} angebrochene Monate erzeugt`)
})
