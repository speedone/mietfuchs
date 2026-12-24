// Mietkonto mit Übertrag und Tilgung nach § 366 BGB (#281, Entwurf
// docs/superpowers/specs/2026-10-30-mietkonto-uebertrag-design.md): Das Konto rechnet ab Beginn des Mietverhältnisses,
// zeigt das Jahr mit Anfangs- und Endsaldo und liest Status und Salden aus rentAllocation.ts. Die Abrechnungsreife (E5)
// klassifiziert offene Vorauszahlungen eines abgerechneten Zeitraums nur in der Anzeige.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, rentStatement, type LedgerStatement } from '../src/calc.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import type { RentLedger, RentLedgerRow, RentMonth } from '../../shared/types.ts'
import { addMonths, monthsBetween } from '../testing/rentStock.ts'

// Ab 01.01.2024, 800 € im Monat: 600 € Kaltmiete und 200 € Vorauszahlung (die Zahlen aus dem Issue).
const tenancy = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2024-01', monthlyCents: 60000 }], ...over,
})
let seq = 0
const pay = (date: string, amountCents: number, over: Partial<SnapshotPayment> = {}): SnapshotPayment => ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId: 't', date, amountCents, kind: 'rent', ...over })
// Je Monat von `from` bis `to` 800 € am dritten des Monats.
const monthly = (from: string, to: string, cents = 80000): SnapshotPayment[] => monthsBetween(from, to).map((m) => pay(`${m}-03`, cents))

const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }],
  tenancies: [tenancy()], costItems: [], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
})
const ledger = (s: Partial<SnapshotSource>, year: number, options: Parameters<typeof rentLedger>[1] = {}): RentLedger => rentLedger(snapshotOf(source(s), year), options)
const rowOf = (l: RentLedger, id = 't'): RentLedgerRow => l.rows.find((r) => r.tenancyId === id) ?? assert.fail(`keine Zeile ${id}`)
const monthOf = (r: RentLedgerRow, month: number): RentMonth => r.months[month - 1] ?? assert.fail(`kein Monat ${month}`)

test('Issue #281: Dauerauftrag bucht die Januarmiete am 28.12., der Januar ist gedeckt und das Vorjahr nennt den Übertrag', () => {
  const payments = [...monthly('2024-01', '2024-12'), pay('2024-12-28', 80000), ...monthly('2025-02', '2025-12')]
  const y2024 = rowOf(ledger({ payments }, 2024, { asOf: '2026-01-15' }))
  assert.equal(y2024.openingBalanceCents, 0)
  assert.equal(y2024.closingBalanceCents, 80000, 'vorausbezahlt 800 € zum 31.12.2024')
  assert.equal(y2024.balanceCents, 80000, 'das Jahr allein: wie bisher')
  assert.equal(y2024.arrearsCents, 0)
  const y2025 = rowOf(ledger({ payments }, 2025, { asOf: '2026-01-15' }))
  assert.equal(y2025.openingBalanceCents, 80000)
  assert.equal(monthOf(y2025, 1).status, 'paid', 'die Dezemberzahlung deckt den Januar')
  assert.equal(monthOf(y2025, 1).paidCents, 80000)
  assert.ok(y2025.months.every((m) => m.status === 'paid'))
  assert.equal(y2025.closingBalanceCents, 0)
  assert.equal(y2025.paidYearCents, 880000, 'Zahlungseingänge des Jahres: nach Datum, für den Kontoauszug')
  assert.equal(y2025.arrearsCents, 0)
  assert.equal(y2025.openMonths, 0)
})

test('Issue #281: Ein Dezember-Rückstand steht im Januar noch da (Übertrag), die Zahlungen tilgen zuerst die Vorauszahlungen', () => {
  const payments = [...monthly('2024-01', '2024-11'), ...monthly('2025-01', '2025-12')]
  const l = ledger({ payments }, 2025, { asOf: '2026-02-01' })
  const r = rowOf(l)
  assert.equal(r.openingBalanceCents, -80000)
  assert.equal(r.closingBalanceCents, -80000)
  assert.equal(r.balanceCents, 0, 'das Jahr allein ist ausgeglichen')
  assert.equal(r.arrearsCents, 80000, 'der Rückstand verschwindet nicht')
  assert.equal(l.totals.openCents, 80000)
  // Jede Zahlung tilgt zuerst die Vorauszahlung des Monats, dann die älteste Kaltmiete (VIII ZR 84/17 Rn. 57):
  // Am Jahresende fehlen 200 € Kaltmiete November und 600 € Kaltmiete Dezember.
  assert.equal(monthOf(r, 11).status, 'partial')
  assert.equal(monthOf(r, 11).openRentCents, 20000)
  assert.equal(monthOf(r, 11).openPrepaymentCents, 0)
  assert.equal(monthOf(r, 12).status, 'partial')
  assert.equal(monthOf(r, 12).openRentCents, 60000)
  assert.equal(monthOf(r, 12).openPrepaymentCents, 0)
  assert.equal(r.openMonths, 2)
  // Das Vorjahr: Der Dezember war zum 31.12. offen und ist mit der Zahlung vom 03.02.2025 gedeckt.
  const y2024 = rowOf(ledger({ payments }, 2024, { asOf: '2026-02-01' }))
  assert.equal(monthOf(y2024, 12).status, 'open')
  assert.equal(monthOf(y2024, 12).paidLaterOn, '2025-02-03')
  assert.equal(monthOf(y2024, 11).paidLaterOn, undefined, 'ein gedeckter Monat trägt keinen Zusatz')
  assert.equal(y2024.closingBalanceCents, -80000)
  assert.equal(y2024.arrearsCents, 80000)
})

test('Teilzahlung von 300 € auf 600 € Kaltmiete und 200 € Vorauszahlung: zuerst die Vorauszahlung', () => {
  const payments = [...monthly('2024-01', '2024-12'), pay('2025-01-03', 30000)]
  const r = rowOf(ledger({ payments }, 2025, { asOf: '2025-02-10' }))
  const jan = monthOf(r, 1)
  assert.equal(jan.status, 'partial')
  assert.equal(jan.paidCents, 30000)
  assert.equal(jan.openPrepaymentCents, 0)
  assert.equal(jan.openRentCents, 50000)
  assert.equal(r.arrearsCents, 50000)
  assert.equal(monthOf(r, 2).status, 'notDue')
})

test('Zwei offene Monate, dann 800 €: erst beide Vorauszahlungen, dann die älteste Kaltmiete (Rn. 57)', () => {
  const payments = [...monthly('2024-01', '2024-12'), pay('2025-02-10', 80000)]
  const r = rowOf(ledger({ payments }, 2025, { asOf: '2025-03-01' }))
  assert.deepEqual([monthOf(r, 1).openPrepaymentCents, monthOf(r, 1).openRentCents], [0, 20000])
  assert.deepEqual([monthOf(r, 2).openPrepaymentCents, monthOf(r, 2).openRentCents], [0, 60000])
  assert.equal(monthOf(r, 1).status, 'partial')
  assert.equal(monthOf(r, 2).status, 'partial')
  assert.equal(r.arrearsCents, 80000)
})

test('Monat laut Verwendungszweck: die Zahlung deckt diesen Monat, der ältere bleibt offen (Rn. 56)', () => {
  const payments = [...monthly('2024-01', '2024-12'), pay('2025-02-10', 80000, { designatedMonth: '2025-02' })]
  const r = rowOf(ledger({ payments }, 2025, { asOf: '2025-03-01' }))
  assert.equal(monthOf(r, 2).status, 'paid')
  assert.equal(monthOf(r, 1).status, 'open')
  assert.equal(r.arrearsCents, 80000)
  assert.equal(r.designatedOutside, undefined)
})

test('Monat laut Verwendungszweck außerhalb des Mietverhältnisses: wie keine Bestimmung, das Mietkonto nennt die Zahlung', () => {
  const p = pay('2025-02-10', 80000, { designatedMonth: '2023-05' })
  const r = rowOf(ledger({ payments: [...monthly('2024-01', '2024-12'), p] }, 2025, { asOf: '2025-03-01' }))
  assert.deepEqual(r.designatedOutside, [p.id])
  assert.equal(monthOf(r, 1).openRentCents, 20000, 'verteilt nach gesetzlicher Reihenfolge')
})

test('Auszug mit Rückstand: im Folgejahr keine Zeile, aber der Rückstand steht in carriedOnly und in der Summe', () => {
  const t = tenancy({ end: '2024-06-30' })
  const l = ledger({ tenancies: [t], payments: monthly('2024-01', '2024-05') }, 2025, { asOf: '2025-03-01' })
  assert.equal(l.rows.length, 0)
  assert.deepEqual(l.carriedOnly, [{ tenancyId: 't', tenantName: 'Mieter', unitName: 'EG', end: '2024-06-30', openCents: 80000, notDemandableCents: 0, notDemandable: [] }])
  assert.equal(l.totals.openCents, 80000)
  // Ausgeglichen: kein Eintrag.
  assert.deepEqual(ledger({ tenancies: [t], payments: monthly('2024-01', '2024-06') }, 2025, { asOf: '2025-03-01' }).carriedOnly, [])
})

// #1288: Das Guthaben stand nur im Auszugsjahr da
test('Auszug mit zu viel gezahlter Miete: in jedem späteren Jahr mit Herkunftsjahr, bis sie zurückgezahlt ist', () => {
  const t = tenancy({ end: '2024-06-30' })
  const over = [...monthly('2024-01', '2024-06'), pay('2024-07-02', 80000)]
  const credit = { tenancyId: 't', tenantName: 'Mieter', unitName: 'EG', end: '2024-06-30', creditCents: 80000, years: [2024] }
  const of = (payments: SnapshotPayment[], year: number) => ledger({ tenancies: [t], payments }, year, { asOf: `${year}-03-01` })
  assert.equal(of(over, 2024).creditOnly, undefined, 'im Auszugsjahr steht es in der Zeile')
  assert.deepEqual([of(over, 2025).creditOnly, of(over, 2027).creditOnly], [[credit], [credit]])
  assert.deepEqual([of(over, 2025).carriedOnly, of(over, 2025).totals.openCents], [[], 0])
  // Eine Zahlung nach dem Auszug in einem anderen Jahr
  assert.deepEqual(of([...over, pay('2025-01-10', 5000)], 2026).creditOnly, [{ ...credit, creditCents: 85000, years: [2024, 2025] }])
  // Zum Teil zurückgezahlt, dann ganz: ab dem Tag der Rückzahlung
  assert.deepEqual(of([...over, pay('2025-02-01', -30000)], 2025).creditOnly, [{ ...credit, creditCents: 50000 }])
  assert.equal(of([...over, pay('2025-02-01', -80000)], 2025).creditOnly, undefined)
})

// Durchsicht zu #1288: Ohne eingetragene Kaltmiete ist jede Zahlung „zu viel“; daraus folgt kein Guthaben
test('Auszug ohne (durchgehend) eingetragene Kaltmiete: kein Guthaben, weder im Auszugsjahr noch danach', () => {
  const payments = monthly('2023-01', '2024-12', 65000)
  const of = (over: Partial<SnapshotTenancy>, year: number, end: string | null = '2024-12-31') =>
    ledger({ tenancies: [tenancy({ start: '2023-01-01', end, prepayments: [{ from: '2023-01', monthlyCents: 15000 }], ...over })], payments }, year, { asOf: `${year}-12-31` })
  const rent = (from: string, monthlyCents = 50000) => ({ baseRents: [{ from, monthlyCents }] })
  const cases: [string, Partial<SnapshotTenancy>, boolean][] = [
    ['nur Vorauszahlung', { baseRents: [] }, true], ['ganz ohne Soll', { baseRents: [], prepayments: [] }, true], ['ausdrücklich 0 € für die ganze Zeit', rent('2023-01', 0), false],
    ['ganze Miete als Pauschale', { baseRents: [], flatRates: [{ from: '2023-01', monthlyCents: 45000 }] }, true],
    ['nur Stellplatzmiete', { baseRents: [], prepayments: [], parking: 'separate', parkingRents: [{ from: '2023-01', monthlyCents: 6000 }] }, true],
    ['Pauschale und ausdrücklich 0 € Kaltmiete', { ...rent('2023-01', 0), flatRates: [{ from: '2023-01', monthlyCents: 45000 }] }, false],
    ['erst ab 2024 eingetragen', rent('2024-01'), true], ['durchgehend', rent('2023-01', 45000), false],
    ['mietfreier Beginn, ausdrücklich 0 €', { baseRents: [{ from: '2023-01', monthlyCents: 0 }, { from: '2023-03', monthlyCents: 50000 }] }, false],
  ]
  for (const [name, over, unknown] of cases) {
    assert.equal(of(over, 2026).creditOnly === undefined, unknown, name)
    assert.equal(rowOf(of(over, 2024)).rentUnknown, unknown ? true : undefined, `${name}: Auszugsjahr`)
  }
  // #1295: laufende Mietverhältnisse und Jahre vor dem Auszug ebenso
  for (const end of [null, '2026-06-30']) for (const year of [2023, 2024]) {
    for (const [name, over, unknown] of cases) assert.equal(rowOf(of(over, year, end)).rentUnknown, unknown ? true : undefined, `${name}: ${year}, Ende ${end}`)
  }
})

// Nachprüfung zu #1288: „NK-Pauschale“ ist nicht die Miete; vergessene Kaltmiete ergab 3.000 € Guthaben mit Knopf zur Rückzahlung
test('NK-Pauschale 120 €, Kaltmiete vergessen, sechs Monate 620 € gezahlt, ausgezogen: kein Guthaben', () => {
  const t = tenancy({ start: '2024-01-01', end: '2024-06-30', baseRents: [], prepayments: [], flatRates: [{ from: '2024-01', monthlyCents: 12000 }] })
  const payments = monthly('2024-01', '2024-06', 62000)
  assert.equal(rowOf(ledger({ tenancies: [t], payments }, 2024, { asOf: '2024-12-31' })).rentUnknown, true)
  assert.equal(ledger({ tenancies: [t], payments }, 2025, { asOf: '2025-12-31' }).creditOnly, undefined)
})

test('#1295: ein Jahr ganz ohne Soll sagt, ob 0 € eingetragen sind (`zeroRent`)', () => {
  const zeroOf = (over: Partial<SnapshotTenancy>) => rowOf(ledger({ tenancies: [tenancy({ prepayments: [], ...over })] }, 2024)).zeroRent
  assert.equal(zeroOf({ baseRents: [{ from: '2024-01', monthlyCents: 0 }] }), true)
  assert.equal(zeroOf({ baseRents: [] }), undefined)
  assert.equal(zeroOf({ baseRents: [{ from: '2025-01', monthlyCents: 60000 }] }), undefined, 'erst danach eingetragen')
  assert.equal(zeroOf({}), undefined, 'mit Soll')
})

test('#1295: Kaltmiete erst ab dem Folgejahr: auch der Übertrag ist kein Guthaben, ein Rückstand bleibt einer', () => {
  const t = tenancy({ start: '2024-01-01', baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
  const row = (payments: SnapshotPayment[]) => rowOf(ledger({ tenancies: [t], payments }, 2025, { asOf: '2025-12-31' }))
  assert.equal(row(monthly('2024-01', '2025-12')).rentUnknown, true, '7.200 € Übertrag aus 2024')
  const none = row(monthly('2024-01', '2024-12'))
  assert.deepEqual([none.rentUnknown, none.arrearsCents > 0], [true, true], 'das falsche Guthaben ist aufgebraucht')
  // Vor dem Beginn der Erfassung fehlt nichts
  assert.equal(row(monthly('2025-01', '2025-12')).rentUnknown, undefined)
  assert.equal(row([...monthly('2025-01', '2025-12'), pay('2025-12-28', 80000)]).rentUnknown, undefined, 'echte Vorauszahlung')
})

test('Endsaldo eines Jahres ist der Anfangssaldo des nächsten', () => {
  const payments = [...monthly('2024-01', '2024-09'), pay('2024-10-20', 50000), pay('2024-12-28', 200000), ...monthly('2025-03', '2025-08'), pay('2025-09-01', -80000)]
  for (const year of [2024, 2025, 2026]) {
    const a = rowOf(ledger({ payments }, year, { asOf: '2027-01-10' }))
    const b = rowOf(ledger({ payments }, year + 1, { asOf: '2027-01-10' }))
    assert.equal(a.closingBalanceCents, b.openingBalanceCents, `${year}`)
    assert.equal(a.closingBalanceCents, a.openingBalanceCents + a.paidYearCents - a.sollYearCents, `${year}: Formel`)
  }
})

test('Ohne Mietverhältnis vor dem Jahr ist der Anfangssaldo 0, außer eine Zahlung ging vor Beginn ein', () => {
  const t = tenancy({ start: '2025-01-01', prepayments: [{ from: '2025-01', monthlyCents: 20000 }], baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
  assert.equal(rowOf(ledger({ tenancies: [t], payments: monthly('2025-01', '2025-12') }, 2025)).openingBalanceCents, 0)
  const r = rowOf(ledger({ tenancies: [t], payments: [pay('2024-12-28', 80000), ...monthly('2025-02', '2025-12')] }, 2025, { asOf: '2026-01-10' }))
  assert.equal(r.openingBalanceCents, 80000)
  assert.equal(monthOf(r, 1).status, 'paid')
})

// ---------- Abrechnungsreife (E5) ----------

// Gezahlt Januar bis November 2024, seitdem nichts: Der Dezember 2024 ist ganz offen, 2025 und Januar/Februar 2026 auch.
const stopped = monthly('2024-01', '2024-11')
const objectStatement = (year: number, over: Partial<LedgerStatement> = {}): LedgerStatement => ({
  label: String(year),
  months: monthsBetween(`${year}-01`, `${year}-12`),
  deadline: `${year + 1}-12-31`,
  closed: false,
  sentAt: null,
  credited: null,
  covers: () => true,
  ...over,
})
const statements2024 = (over: Partial<LedgerStatement> = {}): LedgerStatement[] => [objectStatement(2024, over), objectStatement(2025), objectStatement(2026)]

test('E5: Frist abgelaufen ohne erteilte Abrechnung: die Vorauszahlung Dezember 2024 ist nicht mehr einzeln einforderbar', () => {
  const r = rowOf(ledger({ payments: stopped }, 2026, { asOf: '2026-03-01', statements: statements2024() }))
  assert.equal(r.notDemandableCents, 20000)
  assert.deepEqual(r.notDemandable, [{ reason: 'deadlinePassed', label: '2024', cents: 20000 }])
  // Offen sind Dezember 2024 (800), 2025 (9.600) und Januar/Februar 2026 (1.600); davon 200 € nicht einforderbar.
  assert.equal(r.arrearsCents, 1200000 - 20000)
  // Kaltmiete und die Vorauszahlungen 2025 (Frist läuft bis 31.12.2026) bleiben Rückstand.
})

test('E5: erteilt mit Jahreskorrektur: in der Abrechnung enthalten', () => {
  const credited = new Map([['t', 220000]])
  const r = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: statements2024({ closed: true, sentAt: '2025-03-01', credited }) }))
  assert.deepEqual(r.notDemandable, [{ reason: 'inStatement', label: '2024', cents: 20000 }])
  assert.equal(r.notDemandableCents, 20000)
})

test('E5: erteilt ohne Jahreskorrektur: rechnet die nicht gezahlte Vorauszahlung als gezahlt an (Differenz)', () => {
  const credited = new Map([['t', 240000]])
  const r = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: statements2024({ closed: true, sentAt: '2025-03-01', credited }) }))
  assert.deepEqual(r.notDemandable, [{ reason: 'creditedAsPaid', label: '2024', cents: 20000, differenceCents: 20000 }])
})

test('E5, #699: Es zählt der Versand an diesen Mieter; „noch nicht versendet“ ist nicht erteilt', () => {
  const credited = new Map([['t', 220000]])
  const at = (own: string | null) => rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: statements2024({ closed: true, sentAt: '2025-03-01', sentAtOf: () => own, credited }) }))
  assert.equal(at(null).notDemandableCents, 0)
  assert.equal(at('2025-06-02').notDemandableCents, 0)
  assert.deepEqual(at('2025-05-20').notDemandable, [{ reason: 'inStatement', label: '2024', cents: 20000 }])
})

test('E5: abgeschlossen ohne Versanddatum, vor Fristablauf: einforderbar; versandt nach dem Stichtag ebenso', () => {
  const credited = new Map([['t', 240000]])
  const a = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: statements2024({ closed: true, sentAt: null, credited }) }))
  assert.equal(a.notDemandableCents, 0)
  assert.equal(a.arrearsCents, 80000 + 5 * 80000)
  // Versandt nach dem Stichtag: am 01.03.2025 noch nicht erteilt.
  const b = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-02-15', statements: statements2024({ closed: true, sentAt: '2025-03-01', credited }) }))
  assert.equal(b.notDemandableCents, 0)
  // Vergangene Jahresansicht (Praxistest vor 0.22): Die Reife misst heute (`asOf`), nicht mehr den 31.12.2024; sonst
  // stünde die Vorauszahlung neben dem offenen Posten von heute als Rückstand. Status und Gezahltes bleiben beim 31.12.
  const past = rowOf(ledger({ payments: stopped }, 2024, { asOf: '2026-06-01', statements: statements2024({ closed: true, sentAt: '2025-03-01', credited }) }))
  assert.deepEqual(past.notDemandable, [{ reason: 'creditedAsPaid', label: '2024', cents: 20000, differenceCents: 20000 }])
  assert.equal(past.arrearsCents, 60000)
})

test('E5 (#1215): Fehlt das Mietverhältnis in der erteilten Abrechnung, bleibt die Vorauszahlung bis zum Fristende Rückstand', () => {
  const issued = statements2024({ closed: true, sentAt: '2025-03-01', credited: new Map([['anderer', 220000]]) })
  const before = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: issued }))
  assert.deepEqual(before.notDemandable, [])
  const open = rowOf(ledger({ payments: stopped }, 2025, { asOf: '2025-06-01', statements: [objectStatement(2024), objectStatement(2025)] }))
  assert.equal(before.arrearsCents, open.arrearsCents)
  assert.deepEqual(rowOf(ledger({ payments: stopped }, 2026, { asOf: '2026-03-01', statements: issued })).notDemandable, [{ reason: 'deadlinePassed', label: '2024', cents: 20000 }])
})

test('E5: Heizvorauszahlung nach eigener Heizperiode (Weg d) folgt deren Frist, die kalte Vorauszahlung der des Objekts', () => {
  const t = tenancy({ heatingPrepayments: [{ from: '2024-01', monthlyCents: 10000 }] })
  const statements: LedgerStatement[] = [
    objectStatement(2024, { covers: (_t, _m, c) => c === 'prepayment', deadline: '2025-12-31' }),
    // Heizperiode Mai 2024 bis April 2025, Frist bis 30.04.2026.
    { label: '01.05.2024–30.04.2025', months: monthsBetween('2024-05', '2025-04'), deadline: '2026-04-30', closed: false, sentAt: null, credited: null, covers: (_t, _m, c) => c === 'heatingPrepayment' },
    objectStatement(2025, { covers: (_t, _m, c) => c === 'prepayment' }),
  ]
  const payments = monthly('2024-01', '2024-11', 90000)
  const r = rowOf(ledger({ tenancies: [t], payments }, 2026, { asOf: '2026-03-01', statements }))
  // Kalt 2024 abgelaufen (Dezember 200 €), Heizung Dezember 2024 noch einforderbar (Frist bis 30.04.2026).
  assert.deepEqual(r.notDemandable, [{ reason: 'deadlinePassed', label: '2024', cents: 20000 }])
  const later = rowOf(ledger({ tenancies: [t], payments }, 2026, { asOf: '2026-05-10', statements }))
  assert.deepEqual(later.notDemandable, [
    { reason: 'deadlinePassed', label: '2024', cents: 20000 },
    { reason: 'deadlinePassed', label: '01.05.2024–30.04.2025', cents: 50000 },
  ])
})

test('E5: Kaltmiete bleibt immer Rückstand, ohne statements gibt es keine Klassifikation', () => {
  const r = rowOf(ledger({ payments: stopped }, 2026, { asOf: '2026-03-01', statements: statements2024() }))
  const without = rowOf(ledger({ payments: stopped }, 2026, { asOf: '2026-03-01' }))
  assert.equal(without.notDemandableCents, 0)
  assert.deepEqual(without.notDemandable, [])
  assert.equal(r.arrearsCents + r.notDemandableCents, without.arrearsCents)
  // Die Monatszelle nennt den nicht einforderbaren Teil; der Status bleibt, was die Zahlungen sagen.
  const dec = monthOf(rowOf(ledger({ payments: stopped }, 2024, { asOf: '2026-03-01', statements: statements2024() })), 12)
  assert.equal(dec.status, 'open')
  // Praxistest vor 0.22: auch in der Ansicht 2024 gilt die Reife von heute (Frist bis 31.12.2025 abgelaufen)
  assert.equal(dec.notDemandableCents, 20000, 'Ansicht 2024: Reife am 01.03.2026')
})

test('E5: carriedOnly nennt den nicht einforderbaren Teil getrennt', () => {
  const t = tenancy({ end: '2024-12-31' })
  const l = ledger({ tenancies: [t], payments: stopped }, 2026, { asOf: '2026-03-01', statements: statements2024() })
  assert.deepEqual(l.carriedOnly, [{ tenancyId: 't', tenantName: 'Mieter', unitName: 'EG', end: '2024-12-31', openCents: 60000, notDemandableCents: 20000, notDemandable: [{ reason: 'deadlinePassed', label: '2024', cents: 20000 }] }])
  assert.equal(l.totals.openCents, 60000)
  assert.equal(l.totals.notDemandableCents, 20000)
})

// ---------- Geführt ab der ersten erfassten Mietzahlung des Objekts (#281, Durchsicht) ----------
// Fehlende Erfassung ist keine Nichtzahlung: Das Konto beginnt im Monat der frühesten erfassten Mietzahlung des
// Objekts, frühestens mit dem Mietbeginn. Ein Objekt beginnt die Erfassung einmal, ab dann gilt jeder Monat.

const since2020 = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => tenancy({
  start: '2020-04-01', prepayments: [{ from: '2020-04', monthlyCents: 20000 }], baseRents: [{ from: '2020-04', monthlyCents: 60000 }], ...over,
})

test('Geführt ab: Mietbeginn 2020, Zahlungen erst ab 2025 erfasst: 2025 ohne Übertrag, ab dann fortlaufend', () => {
  const payments = [...monthly('2025-01', '2025-11'), ...monthly('2026-01', '2026-03')]
  const y2025 = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2026-04-10' }))
  assert.equal(y2025.ledgerStart, '2025-01-01')
  assert.equal(y2025.openingBalanceCents, 0, 'die Jahre 2020 bis 2024 sind nicht erfasst, nicht unbezahlt')
  assert.equal(y2025.arrearsCents, 80000, 'nur der Dezember 2025')
  assert.equal(y2025.closingBalanceCents, -80000)
  const y2026 = rowOf(ledger({ tenancies: [since2020()], payments }, 2026, { asOf: '2026-04-10' }))
  assert.equal(y2026.openingBalanceCents, -80000, 'ab dem ersten erfassten Jahr läuft der Übertrag')
  assert.equal(y2026.ledgerStart, '2025-01-01')
})

test('Geführt ab: ohne jede erfasste Mietzahlung zählt das angezeigte Jahr für sich, wie bisher', () => {
  const r = rowOf(ledger({ tenancies: [since2020()], payments: [] }, 2025, { asOf: '2025-03-10' }))
  assert.equal(r.openingBalanceCents, 0)
  assert.equal(r.arrearsCents, 160000, 'Januar und Februar 2025')
  // Ein Ausgezogener ohne erfasste Zahlung bekommt keinen Übertrag ins Folgejahr.
  assert.deepEqual(ledger({ tenancies: [since2020({ end: '2024-06-30' })], payments: [] }, 2025, { asOf: '2025-03-10' }).carriedOnly, [])
})

test('Geführt ab: beginnt das Mietverhältnis im Jahr der ersten Zahlung, gilt der Mietbeginn, und es gibt keinen Zusatz', () => {
  const r = rowOf(ledger({ payments: monthly('2024-01', '2024-12') }, 2024))
  assert.equal(r.ledgerStart, undefined)
  // Eine Zahlung vor Beginn bleibt ein positiver Anfangssaldo (siehe oben).
})

test('Geführt ab: der Hinweis prepayment.arrears zählt frühere, nicht erfasste Jahre nicht mit', () => {
  // Seit 2020, März bis November 2025 gezahlt: offen ist nur die Vorauszahlung Dezember 2025 (wie bis 0.13).
  const s = computeSettlement(snapshotOf(source({
    tenancies: [since2020()],
    costItems: [{ id: 'g', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 73056, key: 'area' }],
    payments: monthly('2025-01', '2025-11'),
  }), 2025))
  const n = s.notices.filter((x) => x.code === 'prepayment.arrears')
  assert.equal(n.length, 1)
  assert.match(n[0]?.text ?? '', /sind 200,00 € nicht gezahlt\./)
})

// Ein zweites Mietverhältnis im Objekt, das ab Januar 2025 jeden Monat zahlt: Das Objekt erfasst ab Januar 2025.
const other = (): SnapshotTenancy => tenancy({ id: 'o', unitId: 'b', tenantName: 'Andere', start: '2024-01-01' })
const otherPays = (to = '2026-12'): SnapshotPayment[] => monthly('2025-01', to).map((p) => ({ ...p, tenancyId: 'o' }))
const twoUnits = (s: Partial<SnapshotSource>): Partial<SnapshotSource> => ({ units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }, { id: 'b', name: 'OG', areaM2: 50, participates: true }], ...s })

test('Durchsicht (A): Mietnomade ohne jede Zahlung, das Objekt erfasst seit Januar 2025: Rückstand 8.000 €, im Folgejahr in carriedOnly', () => {
  const t = tenancy({ start: '2025-03-01', end: '2025-12-31', prepayments: [{ from: '2025-03', monthlyCents: 20000 }], baseRents: [{ from: '2025-03', monthlyCents: 60000 }] })
  const s = twoUnits({ tenancies: [t, other()], payments: otherPays() })
  const y2025 = rowOf(ledger(s, 2025, { asOf: '2026-10-31' }))
  assert.equal(y2025.arrearsCents, 800000)
  assert.equal(y2025.ledgerStart, undefined, 'der Mietbeginn liegt nach dem Beginn der Erfassung')
  const l = ledger(s, 2026, { asOf: '2026-10-31' })
  assert.deepEqual(l.carriedOnly.map((r) => [r.tenancyId, r.openCents]), [['t', 800000]])
})

test('Durchsicht (B): Nachmieter ab Oktober 2025 zahlt erst ab Januar 2026: Oktober bis Dezember in beiden Ansichten gleich getilgt', () => {
  const t = tenancy({ start: '2025-10-01', prepayments: [{ from: '2025-10', monthlyCents: 20000 }], baseRents: [{ from: '2025-10', monthlyCents: 60000 }] })
  const s = twoUnits({ tenancies: [t, other()], payments: [...otherPays(), ...monthly('2026-01', '2026-10')] })
  const y2025 = rowOf(ledger(s, 2025, { asOf: '2026-10-31' }))
  assert.deepEqual([10, 11, 12].map((m) => monthOf(y2025, m).status), ['open', 'open', 'open'])
  assert.equal(y2025.closingBalanceCents, -240000)
  // Die Zahlungen 2026 tilgen die ältesten Forderungen zuerst: Am 03.01. deckt die erste den Oktober 2025.
  assert.equal(monthOf(y2025, 10).paidLaterOn, '2026-02-03')
  const y2026 = rowOf(ledger(s, 2026, { asOf: '2026-10-31' }))
  assert.equal(y2026.openingBalanceCents, -240000, 'Übertrag = Endsaldo 2025')
  // Fällig sind am 31.10.2026 Oktober 2025 bis Oktober 2026 (10.400 €; der Oktober seit dem Tag nach dem erwarteten
  // Eingang, #334 mit Feiertagen), gezahlt 8.000 €, also 2.400 € Rückstand.
  assert.equal(y2026.arrearsCents, 240000)
})

test('Durchsicht (C): Auszug Juni 2025 ohne Zahlung, Teilzahlung 1.000 € im März 2026: der Rest steht 2026 in carriedOnly', () => {
  const t = tenancy({ start: '2025-01-01', end: '2025-06-30', prepayments: [{ from: '2025-01', monthlyCents: 20000 }], baseRents: [{ from: '2025-01', monthlyCents: 60000 }] })
  const s = twoUnits({ tenancies: [t, other()], payments: [...otherPays(), pay('2026-03-01', 100000)] })
  const l = ledger(s, 2026, { asOf: '2026-10-31' })
  assert.deepEqual(l.carriedOnly.map((r) => [r.tenancyId, r.openCents]), [['t', 480000 - 100000]])
})

test('Durchsicht (D): Mietbeginn 2020, Erfassung ab Oktober 2026, jeder Monat genau bezahlt: geführt ab Oktober 2026, kein Rückstand', () => {
  const payments = monthly('2026-10', '2027-12')
  const y2026 = rowOf(ledger({ tenancies: [since2020()], payments }, 2026, { asOf: '2028-01-15' }))
  assert.equal(y2026.ledgerStart, '2026-10-01')
  assert.deepEqual([10, 11, 12].map((m) => monthOf(y2026, m).status), ['paid', 'paid', 'paid'])
  assert.deepEqual([1, 9].map((m) => monthOf(y2026, m).status), ['notRecorded', 'notRecorded'], 'vor der Erfassung: nicht erfasst, nicht offen')
  assert.equal(y2026.arrearsCents, 0)
  assert.equal(y2026.openMonths, 0)
  assert.equal(y2026.openingBalanceCents, 0)
  assert.equal(y2026.closingBalanceCents, 0)
  assert.equal(y2026.sollYearCents, 12 * 80000, 'das Soll des Jahres bleibt (Steuer)')
  const y2027 = rowOf(ledger({ tenancies: [since2020()], payments }, 2027, { asOf: '2028-01-15' }))
  assert.equal(y2027.openingBalanceCents, 0)
  assert.equal(y2027.arrearsCents, 0)
  // Ein Jahr ganz vor der Erfassung: alle Monate nicht erfasst, kein Rückstand.
  const y2025 = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2028-01-15' }))
  assert.equal(y2025.arrearsCents, 0)
  assert.ok(y2025.months.every((m) => m.status === 'notRecorded'))
})

test('Durchsicht Befund 3: ein Zeitraum, der vor die Erfassung reicht, gilt dort als so gezahlt, wie die Abrechnung anrechnet', () => {
  // Zeitraum Juli 2024 bis Juni 2025, Erfassung ab Januar 2025, Juni 2025 nicht gezahlt; versandt mit Jahreskorrektur
  // (12 × 200 € − die offenen 200 €): Die Abrechnung enthält die nicht gezahlte Vorauszahlung.
  const st: LedgerStatement = {
    label: '2024/2025', months: monthsBetween('2024-07', '2025-06'), deadline: '2026-06-30', closed: true, sentAt: '2025-08-01',
    credited: new Map([['t', 220000]]), covers: () => true,
  }
  const r = rowOf(ledger({ tenancies: [since2020()], payments: monthly('2025-01', '2025-05') }, 2025, { asOf: '2025-10-01', statements: [st] }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.deepEqual(r.notDemandable, [{ reason: 'inStatement', label: '2024/2025', cents: 20000 }])
})

test('Durchsicht Nebenbefund: ein Monat laut Verwendungszweck vor dem Beginn der Erfassung wird genannt', () => {
  // Erfassung ab Januar 2025, die Zahlung nennt November 2024: im Mietverhältnis, aber vor dem Mietkonto und mit dem nicht
  // genannten Dezember dazwischen (#911: nur ein unmittelbar angrenzender Monat verlängert das Konto).
  const p = pay('2025-02-03', 80000, { designatedMonth: '2024-11' })
  const r = rowOf(ledger({ tenancies: [since2020()], payments: [...monthly('2025-01', '2025-01'), p] }, 2025, { asOf: '2025-03-01' }))
  assert.deepEqual(r.designatedOutside, [p.id])
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, undefined, 'das Konto beginnt mit der ersten erfassten Zahlung, nicht mit dem genannten Monat')
})

test('#911: ein genannter Monat unmittelbar vor dem Beginn der Erfassung beginnt das Konto des Mietverhältnisses', () => {
  // Die Zahlung nennt Dezember 2024 und zählt für ihn, nicht als Vorauszahlung auf spätere Monate.
  const p = pay('2025-02-03', 80000, { designatedMonth: '2024-12' })
  const r = rowOf(ledger({ tenancies: [since2020()], payments: [...monthly('2025-01', '2025-01'), p] }, 2025, { asOf: '2025-03-01' }))
  assert.equal(r.designatedOutside, undefined)
  assert.equal(r.ledgerStart, '2024-12-01')
  assert.equal(r.ledgerStartNamed, true, 'die Anzeige sagt, dass der Beginn ein genannter Monat ist')
  // Am 01.01. war der Dezember offen, am 03.02. für ihn bezahlt; offen bleibt eine Monatsmiete (die Zahlung vom 03.01. ohne
  // Monat tilgte zuerst die älteren Vorauszahlungen, § 366 Abs. 2 BGB), kein Guthaben.
  assert.equal(r.openingBalanceCents, -80000)
  assert.equal(r.arrearsCents, 80000)
})

// Integrationsdurchsicht 0.14 (M1): Dauerauftrag zum Monatsende für den Folgemonat, erste erfasste Zahlung am 30.12.2023. Das
// Konto wird ab Januar 2024 geführt; die Zahlung deckt den Januar, und nach dem Auszug Ende Januar 2026 ist nichts offen.
test('Geführt ab: erste Zahlung in den letzten zehn Tagen eines Monats, Mietverhältnis läuft schon: geführt ab dem Folgemonat', () => {
  const t = since2020({ end: '2026-01-31', baseRents: [{ from: '2020-01', monthlyCents: 60000 }, { from: '2026-01', monthlyCents: 65000 }] })
  const payments = [pay('2023-12-30', 80000), ...monthsBetween('2024-01', '2025-12').map((m) => pay(`${m}-${m.endsWith('-02') ? 28 : 30}`, m === '2025-12' ? 85000 : 80000))]
  const y2024 = rowOf(ledger({ tenancies: [t], payments }, 2024, { asOf: '2026-03-01' }))
  assert.equal(y2024.ledgerStart, '2024-01-01')
  assert.equal(y2024.openingBalanceCents, 80000, 'die Zahlung vom 30.12.2023 ist für Januar 2024 vorausbezahlt')
  assert.equal(monthOf(y2024, 1).status, 'paid')
  const y2026 = rowOf(ledger({ tenancies: [t], payments }, 2026, { asOf: '2026-03-01' }))
  assert.equal(monthOf(y2026, 1).status, 'paid', 'der Januar 2026 ist mit der Zahlung vom 30.12.2025 gedeckt')
  assert.equal(y2026.arrearsCents, 0)
  assert.equal(y2026.closingBalanceCents, 0)
  const y2023 = rowOf(ledger({ tenancies: [t], payments }, 2023, { asOf: '2026-03-01' }))
  assert.ok(y2023.months.every((m) => m.status === 'notRecorded'), 'der Dezember 2023 ist nicht erfasst, nicht offen')
  assert.equal(y2024.ledgerStartPaidOn, '2023-12-30')
  // Steht an der ersten Zahlung ihr eigener Monat (Verwendungszweck), gilt sie für Dezember: geführt ab Dezember 2023.
  const own = [pay('2023-12-30', 80000, { designatedMonth: '2023-12' }), ...payments.slice(1)]
  const d2024 = rowOf(ledger({ tenancies: [t], payments: own }, 2024, { asOf: '2026-03-01' }))
  assert.equal(d2024.ledgerStart, '2023-12-01')
  assert.equal(d2024.ledgerStartPaidOn, undefined)
  assert.equal(d2024.ledgerStartNamed, undefined, 'der eigene Monat der ersten Zahlung ist kein Beginn aus einem genannten Monat')
})

test('#911: Mietverhältnis seit 2020, erste Zahlung am 10.02.2025 „Januar“: geführt ab Januar, aus dem genannten Monat', () => {
  const payments = [pay('2025-02-10', 80000, { designatedMonth: '2025-01' }), ...monthsBetween('2025-03', '2025-12').map((m) => pay(`${m}-03`, 80000, { designatedMonth: m }))]
  const r = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2026-01-20' }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, true)
  assert.equal(r.ledgerStartPaidOn, undefined)
  assert.equal(monthOf(r, 1).status, 'paid')
  assert.equal(monthOf(r, 2).status, 'open')
})

// Durchsicht des Zweigs (S1 bis S4): Die Verschiebung des Beginns wird je Mietverhältnis entschieden, nach seiner ersten
// eigenen Zahlung, unabhängig von der Reihenfolge der Zahlungen.
const ultimoA = (): SnapshotTenancy => since2020()
const lateEach = (from: string, to: string, tenancyId = 't'): SnapshotPayment[] => monthsBetween(from, to).map((m) => pay(`${m}-25`, 80000, { tenancyId }))
const onThird = (from: string, to: string, tenancyId: string): SnapshotPayment[] => monthsBetween(from, to).map((m) => pay(`${m}-03`, 80000, { tenancyId }))
const bSince2020 = (): SnapshotTenancy => since2020({ id: 'o', unitId: 'b', tenantName: 'Andere' })

test('S1: das Ergebnis hängt nicht von der Reihenfolge der Zahlungen ab', () => {
  // Am selben Tag zahlt A ohne und B mit Monat laut Verwendungszweck (Dezember); vorher entschied die erste Zahlung im
  // Array über das ganze Objekt.
  const payments = [...lateEach('2023-12', '2024-12'), pay('2023-12-25', 80000, { tenancyId: 'o', designatedMonth: '2023-12' }), ...lateEach('2024-01', '2024-12', 'o')]
  const s = (ps: SnapshotPayment[]) => twoUnits({ tenancies: [ultimoA(), bSince2020()], payments: ps })
  const a = ledger(s(payments), 2024, { asOf: '2025-01-15' })
  const b = ledger(s([...payments].reverse()), 2024, { asOf: '2025-01-15' })
  assert.deepEqual(b.rows, a.rows)
  assert.equal(rowOf(a, 't').ledgerStart, '2024-01-01')
  assert.equal(rowOf(a, 'o').ledgerStart, '2023-12-01')
})

test('S2: B zahlt am 3. für den Monat, A am 25. für den Folgemonat: A ist ab dem Folgemonat geführt und ohne Rückstand', () => {
  const payments = [...onThird('2023-12', '2024-12', 'o'), ...lateEach('2023-12', '2024-12')]
  const l = ledger(twoUnits({ tenancies: [ultimoA(), bSince2020()], payments }), 2024, { asOf: '2025-01-15' })
  const a = rowOf(l, 't')
  assert.equal(a.ledgerStart, '2024-01-01')
  assert.equal(a.arrearsCents, 0)
  assert.equal(monthOf(a, 1).status, 'paid')
  const b = rowOf(l, 'o')
  assert.equal(b.ledgerStart, '2023-12-01')
  assert.equal(b.arrearsCents, 0)
})

test('S3: „erste erfasste Mietzahlung vom …“ steht nur an der Zeile des Mietverhältnisses, das sie hat', () => {
  const payments = [...onThird('2023-12', '2024-12', 'o'), ...lateEach('2023-12', '2024-12')]
  const l = ledger(twoUnits({ tenancies: [ultimoA(), bSince2020()], payments }), 2024, { asOf: '2025-01-15' })
  assert.equal(rowOf(l, 't').ledgerStartPaidOn, '2023-12-25')
  assert.equal(rowOf(l, 'o').ledgerStartPaidOn, undefined)
})

test('S4: verspätete erste Zahlung am 25., danach pünktlich am 3.: keine Verschiebung, Endsaldo 0', () => {
  const payments = [pay('2023-12-25', 80000), ...monthly('2024-01', '2024-12')]
  const r = rowOf(ledger({ tenancies: [ultimoA()], payments }, 2024, { asOf: '2025-01-15' }))
  assert.equal(r.closingBalanceCents, 0)
  assert.equal(r.arrearsCents, 0)
})

// #334: Ob die erste Zahlung zum Monatsende schon die Miete des Folgemonats ist, hängt an der Fälligkeit am Mietverhältnis:
// zu Beginn und an einem festen Tag in den ersten zehn Tagen ja, an einem späteren Tag und nach Ablauf des Monats nicht.
test('Geführt ab mit Fälligkeit am Mietverhältnis: fester Tag 3 wie zu Beginn, fester Tag 15 und nach Ablauf nicht', () => {
  const payments = [pay('2023-12-30', 80000), ...monthsBetween('2024-01', '2024-12').map((m) => pay(`${m}-${m.endsWith('-02') ? 28 : 30}`, 80000))]
  const startOf = (over: Partial<SnapshotTenancy>) => rowOf(ledger({ tenancies: [since2020(over)], payments }, 2024, { asOf: '2025-03-01' })).ledgerStart
  assert.equal(startOf({}), '2024-01-01')
  assert.equal(startOf({ rentDue: 'startWorkday' }), '2024-01-01')
  assert.equal(startOf({ rentDue: 'dayOfMonth', rentDueDay: 3 }), '2024-01-01')
  assert.equal(startOf({ rentDue: 'dayOfMonth', rentDueDay: 10 }), '2024-01-01')
  assert.equal(startOf({ rentDue: 'dayOfMonth', rentDueDay: 15 }), '2023-12-01')
  assert.equal(startOf({ rentDue: 'inArrears' }), '2023-12-01')
  // Ein Altvertrag mit Vorauszahlungsklausel (zu Beginn eingestellt) wie ein neuer.
  assert.equal(startOf({ contractDate: '1999-01-01', rentDue: 'startWorkday' }), '2024-01-01')
  assert.equal(startOf({ contractDate: '1999-01-01' }), '2023-12-01')
})

// #913: Spiegelbild von #911. Die erste erfasste Mietzahlung am 28.01. nennt den Februar (Dauerauftrag zum Monatsende für
// den Folgemonat, mit Verwendungszweck). Das Konto beginnt mit dem genannten Monat; der Januar ist nicht erfasst, nicht
// offen. Ohne Monat galt das schon (Regel zum Dauerauftrag); die genauere Angabe darf nicht schlechter stehen.
const ahead = (from: string, to: string, tenancyId = 't'): SnapshotPayment[] =>
  monthsBetween(from, to).map((m) => pay(`${m}-${m.endsWith('-02') ? 27 : 28}`, 80000, { tenancyId, designatedMonth: monthsBetween(m, '2099-12')[1] ?? assert.fail('kein Folgemonat') }))
const ISSUE_913_TODAY = '2025-12-20'

test('#913: erste Zahlung am 28.01. „Februar“: geführt ab Februar, der Januar ist nicht erfasst und kein Rückstand', () => {
  const r = rowOf(ledger({ tenancies: [since2020()], payments: ahead('2025-01', '2025-11') }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(r.ledgerStart, '2025-02-01')
  assert.equal(r.ledgerStartNamed, true, 'der Beginn ist der genannte Monat')
  assert.equal(r.ledgerStartPaidOn, '2025-01-28', 'die Anzeige nennt das Datum der Zahlung')
  assert.equal(monthOf(r, 1).status, 'notRecorded')
  assert.ok(r.months.slice(1).every((m) => m.status === 'paid'))
  assert.equal(r.arrearsCents, 0)
  assert.equal(r.openMonths, 0)
  assert.equal(r.closingBalanceCents, 0)
})

test('#913: Nachbarfall ohne Monat laut Verwendungszweck bleibt bei der Regel zum Dauerauftrag', () => {
  const payments = ahead('2025-01', '2025-11').map(({ designatedMonth: _, ...p }) => p)
  const r = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(r.ledgerStart, '2025-02-01')
  assert.equal(r.ledgerStartPaidOn, '2025-01-28')
  assert.equal(r.ledgerStartNamed, undefined)
  assert.equal(r.arrearsCents, 0)
})

test('#913: Grenze: eine Zahlung im Januar für einen späteren als den Folgemonat beginnt das Konto nicht', () => {
  // Vorauszahlung am 28.01. „für April“: Januar bis März waren zu zahlen und bleiben offen; still „nicht erfasst“ wären sie
  // ein verschwiegener Rückstand.
  const p = pay('2025-01-28', 80000, { designatedMonth: '2025-04' })
  const r = rowOf(ledger({ tenancies: [since2020()], payments: [p] }, 2025, { asOf: '2025-04-20' }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, undefined)
  assert.deepEqual(r.months.slice(0, 4).map((m) => m.status), ['open', 'open', 'open', 'paid'])
  assert.equal(r.arrearsCents, 240000)
})

test('#913: Grenze: nennt eine weitere Zahlung im Januar den Januar oder keinen Monat, bleibt der Januar geführt', () => {
  for (const over of [{ designatedMonth: '2025-01' }, {}]) {
    const r = rowOf(ledger({ tenancies: [since2020()], payments: [pay('2025-01-20', 80000, over), ...ahead('2025-01', '2025-02')] }, 2025, { asOf: '2025-03-20' }))
    assert.equal(r.ledgerStart, '2025-01-01')
    assert.equal(r.ledgerStartNamed, undefined)
    assert.deepEqual(r.months.slice(0, 3).map((m) => m.status), ['paid', 'paid', 'paid'])
  }
})

test('#913: zwei Mietverhältnisse: nur das mit der Zahlung für den Folgemonat beginnt später, das andere bleibt unberührt', () => {
  const other = bSince2020()
  const bPays = onThird('2025-01', '2025-11', 'o')
  const both = ledger(twoUnits({ tenancies: [since2020(), other], payments: [...ahead('2025-01', '2025-11'), ...bPays] }), 2025, { asOf: ISSUE_913_TODAY })
  const alone = ledger(twoUnits({ tenancies: [other], payments: bPays }), 2025, { asOf: ISSUE_913_TODAY })
  assert.deepEqual(rowOf(both, 'o'), rowOf(alone, 'o'))
  assert.equal(monthOf(rowOf(both, 'o'), 1).status, 'paid')
  const a = rowOf(both, 't')
  assert.equal(a.ledgerStart, '2025-02-01')
  assert.equal(a.ledgerStartNamed, true)
  assert.equal(monthOf(a, 1).status, 'notRecorded')
  assert.equal(a.arrearsCents, 0)
})

test('#913: Mieterwechsel: eine Zahlung für einen Monat nach dem Auszug verschiebt nichts, der Nachmieter beginnt mit dem Einzug', () => {
  // Der Vormieter zieht Ende Januar aus und zahlt am 28.01. „Februar“: außerhalb seines Mietverhältnisses, wirkt wie keine
  // Bestimmung; sein Januar ist damit bezahlt.
  const old = since2020({ end: '2025-01-31' })
  const oldPay = pay('2025-01-28', 80000, { designatedMonth: '2025-02' })
  const next = tenancy({ id: 'n', tenantName: 'Nachmieter', start: '2025-02-01', prepayments: [{ from: '2025-02', monthlyCents: 20000 }], baseRents: [{ from: '2025-02', monthlyCents: 60000 }] })
  const nextPays = ahead('2025-01', '2025-02', 'n')
  const l = ledger({ tenancies: [old, next], payments: [oldPay, ...nextPays] }, 2025, { asOf: '2025-03-20' })
  const o = rowOf(l, 't')
  assert.equal(o.ledgerStart, '2025-01-01')
  assert.equal(o.ledgerStartNamed, undefined)
  assert.deepEqual(o.designatedOutside, [oldPay.id])
  assert.equal(monthOf(o, 1).status, 'paid')
  const n = rowOf(l, 'n')
  assert.equal(n.ledgerStart, undefined, 'der Nachmieter beginnt mit dem Einzug')
  assert.deepEqual(n.months.slice(1, 3).map((m) => m.status), ['paid', 'paid'])
})

test('#913 mit #911: nennen die Zahlungen Februar und danach Januar, beginnt das Konto mit Januar', () => {
  // Die erste Zahlung am 28.01. „Februar“, später eine Nachzahlung „Januar“: Der genannte Januar zählt (#911), es gibt
  // keine Lücke und keinen Rückstand.
  const payments = [...ahead('2025-01', '2025-02'), pay('2025-03-10', 80000, { designatedMonth: '2025-01' })]
  const r = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2025-03-20' }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.deepEqual(r.months.slice(0, 3).map((m) => m.status), ['paid', 'paid', 'paid'])
  assert.equal(r.arrearsCents, 0)
})

// #913, Durchsicht: Der genannte Folgemonat trägt nur die Regel zum Dauerauftrag (letzte Tage von M, Fälligkeit zu
// Beginn, keine weitere Zahlung zu Beginn von M + 1). Außerhalb davon bleibt M geführt und offen; still „nicht erfasst“
// verschwiege er einen Rückstand.
test('#913: Zahlung am 02.01. „Februar“, danach 02.03. und 02.04. ohne Monat: der Januar bleibt geführt, 800 € Rückstand', () => {
  const payments = [pay('2025-01-02', 80000, { designatedMonth: '2025-02' }), pay('2025-03-02', 80000), pay('2025-04-02', 80000)]
  const r = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2025-04-20' }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, undefined)
  assert.equal(r.arrearsCents, 80000)
})

test('#913: B zahlt am 03.01. ohne Monat, A erstmals am 05.01. „Februar“: der Januar von A bleibt geführt und offen', () => {
  const payments = [...onThird('2025-01', '2025-01', 'o'), pay('2025-01-05', 80000, { designatedMonth: '2025-02' })]
  const r = rowOf(ledger(twoUnits({ tenancies: [since2020(), bSince2020()], payments }), 2025, { asOf: '2025-01-20' }), 't')
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, undefined)
  assert.equal(monthOf(r, 1).status, 'open')
  assert.equal(r.arrearsCents, 80000)
})

test('#913: Altvertrag mit Fälligkeit nach Ablauf des Monats, 28.01. „Februar“: der Januar bleibt geführt', () => {
  const r = rowOf(ledger({ tenancies: [since2020({ contractDate: '1999-01-01' })], payments: ahead('2025-01', '2025-11') }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.equal(r.ledgerStartNamed, undefined)
  assert.notEqual(monthOf(r, 1).status, 'notRecorded')
})

test('#913: 28.01. „Februar“ und eine weitere Zahlung am 05.02. ohne Monat: der Januar bleibt geführt und ist gedeckt', () => {
  // Entscheidung: Auch mit genanntem Folgemonat zählt die Bedingung „keine Zahlung zu Beginn von M + 1“. Die Zahlung vom
  // 28.01. ist laut Zweck der Februar; eine weitere Zahlung Anfang Februar ist dann am ehesten der Januar, und so wird sie
  // getilgt. Mit „nicht erfasst“ stünde sie als Guthaben da.
  const payments = [...ahead('2025-01', '2025-02'), pay('2025-02-05', 80000)]
  const r = rowOf(ledger({ tenancies: [since2020()], payments }, 2025, { asOf: '2025-03-20' }))
  assert.equal(r.ledgerStart, '2025-01-01')
  assert.deepEqual(r.months.slice(0, 3).map((m) => m.status), ['paid', 'paid', 'paid'])
  assert.equal(r.arrearsCents, 0)
})

// #913, Folgen bei bestehenden Daten (Feststellungen, keine Fehler): Wer den früher als offen angezeigten Januar nach einer
// Zahlungserinnerung nachgezahlt und ohne Monat erfasst hat, sieht jetzt ein Guthaben; mit dem Monat an der Nachzahlung
// ist das Konto ausgeglichen (#911).
test('#913, Folge: Nachzahlung am 15.03. ohne Monat ergibt ein Guthaben, mit „Januar“ ist das Konto ausgeglichen', () => {
  const plain = rowOf(ledger({ tenancies: [since2020()], payments: [...ahead('2025-01', '2025-11'), pay('2025-03-15', 80000)] }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(plain.ledgerStart, '2025-02-01')
  assert.equal(plain.closingBalanceCents, 80000, 'Guthaben einer Monatsmiete')
  assert.equal(plain.arrearsCents, 0)
  const named = rowOf(ledger({ tenancies: [since2020()], payments: [...ahead('2025-01', '2025-11'), pay('2025-03-15', 80000, { designatedMonth: '2025-01' })] }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(named.ledgerStart, '2025-01-01')
  assert.equal(named.closingBalanceCents, 0)
  assert.equal(named.arrearsCents, 0)
  assert.ok(named.months.every((m) => m.status === 'paid'))
})

test('#913, Folge: Nachzahlung „Dezember 2024“ ergibt ein Guthaben; mit einer Nachzahlung „Januar“ dazu ist das Konto ausgeglichen', () => {
  const december = pay('2025-03-15', 80000, { designatedMonth: '2024-12' })
  const alone = rowOf(ledger({ tenancies: [since2020()], payments: [...ahead('2025-01', '2025-11'), december] }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(alone.ledgerStart, '2025-02-01')
  assert.deepEqual(alone.designatedOutside, [december.id], 'über die Lücke im Januar wirkt die Bestimmung wie keine')
  assert.equal(alone.closingBalanceCents, 80000)
  assert.equal(alone.arrearsCents, 0)
  const january = pay('2025-03-15', 80000, { designatedMonth: '2025-01' })
  const both = rowOf(ledger({ tenancies: [since2020()], payments: [...ahead('2025-01', '2025-11'), december, january] }, 2025, { asOf: ISSUE_913_TODAY }))
  assert.equal(both.ledgerStart, '2024-12-01')
  assert.equal(both.closingBalanceCents, 0)
  assert.equal(both.arrearsCents, 0)
  assert.ok(both.months.every((m) => m.status === 'paid'))
})

// #914: Eine Rückzahlung an den Mieter ist keine Mietzahlung und legt nicht fest, ab wann Mieten erfasst sind. Stand sie als
// erste Buchung im Dezember, begann das Konto dort, und Dezember und Januar standen offen.
test('#914: Rückzahlung am 20.12.2024 vor den ab Januar erfassten Mieten: das Konto beginnt im Januar, kein Rückstand', () => {
  const payments = [pay('2024-12-20', -30000), ...monthly('2025-01', '2025-06')]
  const row = rowOf(ledger({ payments }, 2025, { asOf: '2025-06-15' }))
  assert.equal(row.ledgerStart, '2025-01-01')
  assert.equal(row.arrearsCents, 0)
  assert.equal(monthOf(row, 1).status, 'paid')
  const prior = rowOf(ledger({ payments }, 2024, { asOf: '2025-06-15' }))
  assert.equal(monthOf(prior, 12).status, 'notRecorded')
})

test('#914: Rückzahlung eines anderen Mietverhältnisses verlegt den Beginn des Objekts nicht', () => {
  const tenancies = [tenancy(), tenancy({ id: 'b', unitId: 'a', tenantName: 'B', start: '2020-01-01', end: '2024-11-30' })]
  const payments = [pay('2024-12-20', -30000, { tenancyId: 'b' }), ...monthly('2025-01', '2025-06')]
  const row = rowOf(ledger({ tenancies, payments }, 2025, { asOf: '2025-06-15' }))
  assert.equal(row.ledgerStart, '2025-01-01')
  assert.equal(row.arrearsCents, 0)
})

// #925: Die früheste Mietzahlung des Objekts ist die von A am 28.12.2025 und gilt nach der Regel zum Dauerauftrag für Januar.
// Dann ist der Dezember im Objekt nicht erfasst, auch bei B, der für Dezember nichts gebucht hat; vorher stand B mit dem
// Dezember im Rückstand, nur weil A seine Januarmiete früh überwiesen hat.
const ISSUE_925_TODAY = '2026-03-20'
const issue925 = (aPayments: SnapshotPayment[]) =>
  twoUnits({ tenancies: [ultimoA(), bSince2020()], payments: [...aPayments, ...onThird('2026-01', '2026-03', 'o')] })

test('#925: Dauerauftrag von A zum Monatsende öffnet den Dezember bei B nicht', () => {
  for (const [name, aPayments] of [['ohne Monat', lateEach('2025-12', '2026-02')], ['mit Folgemonat', ahead('2025-12', '2026-02')]] as const) {
    const l = ledger(issue925([...aPayments].map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-28') }))), 2025, { asOf: ISSUE_925_TODAY })
    assert.equal(rowOf(l, 't').ledgerStart, '2026-01-01', name)
    const b = l.rows.find((r) => r.tenancyId === 'o')
    assert.equal(b?.arrearsCents ?? 0, 0, `${name}: kein Rückstand bei B für Dezember`)
    // Durchsicht S2: Die Zeile von B nennt die erste Zahlung des Objekts, nicht „erste erfasste Mietzahlung“.
    const b26 = rowOf(ledger(issue925([...aPayments].map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-28') }))), 2026, { asOf: ISSUE_925_TODAY }), 'o')
    assert.equal(b26.ledgerStartObjectPaidOn, '2025-12-28', name)
    assert.equal(b26.ledgerStartPaidOn, undefined, name)
    if (b) assert.equal(monthOf(b, 12).status, 'notRecorded', name)
  }
  const y26 = ledger(issue925(lateEach('2025-12', '2026-02').map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-28') }))), 2026, { asOf: ISSUE_925_TODAY })
  assert.equal(rowOf(y26, 'o').ledgerStart, '2026-01-01')
  assert.equal(rowOf(y26, 'o').openingBalanceCents, 0, 'kein Übertrag aus Dezember')
})

test('#925: Grenze: zahlt B im Dezember selbst, bleibt der Dezember geführt', () => {
  const payments = [...lateEach('2025-12', '2026-02').map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-28') })), ...onThird('2025-12', '2026-03', 'o')]
  const l = ledger(twoUnits({ tenancies: [ultimoA(), bSince2020()], payments }), 2025, { asOf: ISSUE_925_TODAY })
  assert.equal(rowOf(l, 'o').ledgerStart, '2025-12-01')
  assert.equal(rowOf(l, 't').ledgerStart, '2026-01-01')
})

// Durchsicht #925, Muss 1 und Kann 4: Der Monat fällt beim übrigen Mietverhältnis nur aus der Erfassung, wenn seine Miete
// für M vor der ersten Zahlung des Objekts fällig war (zu Beginn des Monats, wie bei der Regel zum Dauerauftrag) und es
// vor M begann. Ein Altvertrag mit Miete nach Ablauf zahlt den Dezember Anfang Januar, also im erfassten Zeitraum; sonst
// stand nach dem Auszug ein Guthaben von einer Monatsmiete.
const lateA = (): SnapshotPayment[] => lateEach('2025-12', '2026-04').map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-28') }))
test('#925 Durchsicht: Altvertrag mit Miete nach Ablauf behält den Dezember, nach dem Auszug kein Guthaben', () => {
  const b = ({ ...bSince2020(), rentDue: 'inArrears', end: '2026-04-30' } as SnapshotTenancy)
  const payments = [...lateA(), ...['2026-01-02', '2026-02-02', '2026-03-02', '2026-04-02', '2026-05-04'].map((d) => pay(d, 80000, { tenancyId: 'o' }))]
  const l = ledger(twoUnits({ tenancies: [ultimoA(), b], payments }), 2026, { asOf: '2026-06-15' })
  assert.equal(rowOf(l, 'o').ledgerStart, '2025-12-01')
  assert.equal(rowOf(l, 'o').closingBalanceCents, 0)
  assert.equal(rowOf(l, 't').ledgerStart, '2026-01-01')
})

test('#925 Durchsicht: fester Tag nach dem zehnten und Einzug im Monat behalten den Dezember', () => {
  for (const b of [({ ...bSince2020(), rentDue: 'dayOfMonth', rentDueDay: 15 } as SnapshotTenancy), ({ ...bSince2020(), start: '2025-12-15' } as SnapshotTenancy)]) {
    const l = ledger(twoUnits({ tenancies: [ultimoA(), b], payments: [...lateA(), ...onThird('2026-01', '2026-03', 'o')] }), 2025, { asOf: '2026-03-20' })
    // Mit Einzug am 15.12. beginnt das Konto mit dem Einzug: kein `ledgerStart` an der Zeile, der halbe Dezember ist offen.
    assert.equal(rowOf(l, 'o').ledgerStart, b.start > '2025-12-01' ? undefined : '2025-12-01', `${b.rentDue ?? b.start}`)
    assert.ok(rowOf(l, 'o').arrearsCents > 0, `${b.rentDue ?? b.start}: Dezember offen`)
  }
})

test('#925 Durchsicht: zahlen alle per Dauerauftrag zum Monatsende, ist der Dezember für alle und den Dritten nicht erfasst', () => {
  const c = since2020({ id: 'c', unitId: 'c', tenantName: 'Dritter' })
  const s = { units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }, { id: 'b', name: 'OG', areaM2: 50, participates: true }, { id: 'c', name: 'DG', areaM2: 50, participates: true }],
    tenancies: [ultimoA(), bSince2020(), c], payments: [...lateA(), ...lateEach('2025-12', '2026-02', 'o').map((p) => ({ ...p, date: p.date.replace(/-\d\d$/, '-29') }))] }
  const l = ledger(s, 2025, { asOf: '2026-03-20' })
  assert.deepEqual(['t', 'o', 'c'].map((id) => l.rows.find((r) => r.tenancyId === id)?.arrearsCents ?? 0), [0, 0, 0])
  const l26 = ledger(s, 2026, { asOf: '2026-03-20' })
  assert.deepEqual(['t', 'o', 'c'].map((id) => rowOf(l26, id).ledgerStart), ['2026-01-01', '2026-01-01', '2026-01-01'])
})

// ---------- #1297: Kaltmiete erst ab einem späteren Monat eingetragen ----------

const base = (from: string, monthlyCents = 60000) => ({ baseRents: [{ from, monthlyCents }] })
const none = { prepayments: [] }
// Stand eines Tages: nur, was bis dahin gezahlt war
const gapsOf = (t: SnapshotTenancy, payments: SnapshotPayment[], asOf: string) => {
  const l = ledger({ tenancies: [t], payments: payments.filter((p) => p.date <= asOf) }, Number(asOf.slice(0, 4)), { asOf })
  return { l, arrears: l.totals.openCents, gaps: (l.rentGaps ?? []).map((g) => [g.from, g.to, g.possiblyMoreCents]) }
}

// Durchsicht zu #1297: Jede dieser Personen hat alles gezahlt. Geld aus der Zeit ohne Eintrag nicht anzurechnen, machte sie zu
// Schuldnern; die Warnung darf bei ihnen ebenso wenig kommen.
test('#1297: Wer immer gezahlt hat, steht nicht im Rückstand und bekommt keine Warnung', () => {
  const ahead = (from: string, to: string, day: number, cents = 80000) => monthsBetween(from, to).map((m) => pay(`${addMonths(m, -1)}-${day}`, cents))
  const cases: [string, SnapshotTenancy, SnapshotPayment[]][] = [
    ...[15, 18, 21, 28].map((day): [string, SnapshotTenancy, SnapshotPayment[]] => [`Dauerauftrag am ${day}. des Vormonats`, tenancy(base('2025-01')), [pay('2024-01-02', 80000), ...ahead('2024-02', '2027-12', day)]]),
    ['Umsteiger, Kaltmiete ab 2027, Zahlung am 20.12.', tenancy({ start: '2020-01-01', ...none, ...base('2027-01', 80000) }), ahead('2027-01', '2027-12', 20)],
    ['Einzug am 20.01., Kaltmiete ab Februar', tenancy({ start: '2025-01-20', ...none, ...base('2025-02', 80000) }), [pay('2025-01-20', 80000), ...monthly('2025-03', '2027-12')]],
    ['Vertrag ab 15.12., Zahlung am 15.12.', tenancy({ start: '2024-12-15', ...none, ...base('2025-01', 80000) }), [pay('2024-12-15', 80000), ...monthly('2025-02', '2027-12')]],
    ['Mieterhöhung als erster Eintrag', tenancy(base('2025-01')), [...monthly('2024-01', '2024-11', 75000), ...ahead('2025-01', '2027-12', 20), pay('2024-12-03', 75000)]],
    ['im Dezember zwei Monate voraus', tenancy(base('2025-01')), [...monthly('2024-01', '2024-12'), pay('2024-12-20', 160000), ...monthly('2025-03', '2027-12')]],
    ['im Dezember ein Quartal voraus', tenancy(base('2025-01')), [...monthly('2024-01', '2024-12'), pay('2024-12-20', 240000), ...monthly('2025-04', '2027-12')]],
    ['immer ein Quartal voraus', tenancy(base('2025-01')), [pay('2024-01-02', 240000), ...monthsBetween('2024-01', '2027-06').filter((m) => ['03', '06', '09', '12'].includes(m.slice(5))).map((m) => pay(`${m}-20`, 240000))]],
  ]
  for (const [name, t, payments] of cases) {
    for (const asOf of ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30', '2026-06-30', '2027-09-15']) {
      const { arrears, gaps } = gapsOf(t, payments, asOf)
      if (name.startsWith('Umsteiger') && asOf < '2027') continue
      assert.deepEqual([arrears, gaps], [0, []], `${name}, ${asOf}`)
    }
  }
})

test('#1297: Kaltmiete 2024 vergessen, ab März 2026 zahlt der Mieter nichts: Der Rückstand bleibt, die Warnung nennt den Betrag', () => {
  for (const over of [{ ...none, ...base('2025-01', 60000) }, { prepayments: [{ from: '2024-01', monthlyCents: 20000 }], ...base('2025-01', 40000) }]) {
    const hidden = over.prepayments.length === 0 ? 720000 : 480000
    const t = tenancy(over)
    const payments = monthly('2024-01', '2026-02', 60000)
    const at = (asOf: string, u = t) => gapsOf(u, payments, asOf)
    assert.deepEqual(at('2026-02-28').gaps, [], 'noch alles gezahlt')
    assert.deepEqual(at('2026-03-31').gaps, [], 'ein Monat allein sagt nichts')
    assert.deepEqual([at('2026-04-30').arrears, at('2026-04-30').gaps], [0, [['2024-01', '2024-12', 120000]]])
    // Zehn Monate offen; danach ist das Geld aufgebraucht, die Warnung bleibt mit dem ganzen Betrag
    const e26 = at('2026-12-31')
    assert.deepEqual([e26.arrears, e26.gaps], [600000 - Math.min(600000, hidden), [['2024-01', '2024-12', Math.min(600000, hidden)]]])
    const e27 = at('2027-12-31')
    assert.deepEqual([e27.arrears, e27.gaps], [600000 + 720000 - hidden, [['2024-01', '2024-12', hidden]]])
    // Früherer Mieter: ohne Zeile und ohne Rückstand trotzdem genannt, mit dem Auszug
    const gone = at('2027-02-28', { ...t, end: '2026-10-31' }).l
    assert.deepEqual([gone.rows, gone.creditOnly, gone.rentGaps?.map((g) => [g.end, g.possiblyMoreCents])], [[], undefined, [['2026-10-31', Math.min(480000, hidden)]]])
    // Nachgetragen: der ganze Rückstand, keine Warnung
    const fixed = at('2026-12-31', { ...t, baseRents: (over.baseRents ?? []).map((r) => ({ ...r, from: '2024-01' })) })
    assert.deepEqual([fixed.arrears, fixed.gaps], [600000, []])
  }
})

test('#1297: Der Betrag ist eine Schätzung, keine Obergrenze: Wer schon in der Lücke nichts zahlte, schuldet mehr', () => {
  const payments = monthly('2024-01', '2024-12')
  const { arrears, gaps } = gapsOf(tenancy(base('2026-01')), payments, '2027-02-15')
  assert.deepEqual([arrears, gaps], [640000, [['2024-01', '2025-12', 480000]]])
  // Mit nachgetragener Kaltmiete: 26 Monate zu 800 €
  assert.deepEqual(gapsOf(tenancy(base('2024-01')), payments, '2027-02-15').arrears, 2080000)
})

test('#1297: Ausdrücklich 0 € zu Beginn ist eingetragen; ganz ohne Kaltmiete gibt es keinen Betrag, nur die Lücke', () => {
  const free = tenancy({ ...none, baseRents: [{ from: '2024-01', monthlyCents: 0 }, { from: '2024-03', monthlyCents: 60000 }] })
  const paid = [pay('2024-01-10', 240000)]
  assert.deepEqual([gapsOf(free, paid, '2024-12-31').gaps, statementGap(free, paid, '2024-12-31')], [[], undefined])
  const without = tenancy({ baseRents: [] })
  assert.deepEqual([gapsOf(without, paid, '2024-12-31').gaps, statementGap(without, paid, '2024-12-31')], [[], { from: '2024-01', to: '2024-12', possiblyMoreCents: 0 }])
})
const statementGap = (t: SnapshotTenancy, payments: SnapshotPayment[], asOf: string) => rentStatement(snapshotOf(source({ tenancies: [t], payments }), Number(asOf.slice(0, 4))), 't', { asOf })?.rentGap
