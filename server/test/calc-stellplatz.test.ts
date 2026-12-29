// Stellplatz am Mietverhältnis (#829): mit der Wohnung (in der Miete enthalten) oder als eigener Posten mit eigener
// Staffel. Der eigene Posten steht im Soll des Mietkontos, wird wie die Kaltmiete getilgt und zählt in der Steuer zu den
// Mieteinnahmen ohne Umlagen; die Abrechnung der Nebenkosten liest ihn nie (Umlage nur, wo vereinbart). Ohne Angabe
// rechnet alles wie bisher.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, taxReport } from '../src/calc.ts'
import { calendarPeriod } from '../../shared/period.ts'
import { monthSoll } from '../../shared/monthRate.ts'
import { allocateRentPayments } from '../src/rentAllocation.ts'
import { snapshotOf, type SnapshotCostItem, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import type { RentLedgerRow } from '../../shared/types.ts'
import { monthsBetween, randomRentStock } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

// 600 € Kaltmiete, 200 € Vorauszahlung ab 01.01.2025; der Stellplatz kostet 50 €, ab Juli 55 €.
const PARKING = [{ from: '2025-01', monthlyCents: 5000 }, { from: '2025-07', monthlyCents: 5500 }]
const tenancy = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => ({
  id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [{ from: '2025-01-01', persons: 1 }], start: '2025-01-01', end: null,
  prepayments: [{ from: '2025-01', monthlyCents: 20000 }], prepaymentOverrides: {},
  baseRents: [{ from: '2025-01', monthlyCents: 60000 }], ...over,
})
const withParking = (over: Partial<SnapshotTenancy> = {}): SnapshotTenancy => tenancy({ parking: 'separate', parkingRents: PARKING, ...over })
let seq = 0
const pay = (date: string, amountCents: number, over: Partial<SnapshotPayment> = {}): SnapshotPayment => ({ id: `p${String(++seq).padStart(4, '0')}`, tenancyId: 't', date, amountCents, kind: 'rent', ...over })
const item = (over: Partial<SnapshotCostItem> = {}): SnapshotCostItem => ({
  id: 'k', period: calendarPeriod(2025), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 120000, key: 'area', ...over,
})
const source = (s: Partial<SnapshotSource>): SnapshotSource => ({
  units: [{ id: 'a', name: 'EG', areaM2: 60, participates: true }, { id: 'b', name: 'OG', areaM2: 40, participates: true }],
  tenancies: [tenancy()], costItems: [item()], meters: [], readings: [], payments: [], closedSettlements: [], ...s,
})
const rowOf = (rows: readonly RentLedgerRow[], id = 't'): RentLedgerRow => rows.find((r) => r.tenancyId === id) ?? assert.fail(`keine Zeile ${id}`)

test('#829: Der eigene Posten steht im Monats-Soll als eigener Bestandteil, nach der Monatsregel', () => {
  const t = withParking({ start: '2025-03-16' })
  assert.equal(monthSoll(t, '2025-04').parkingRent, 5000)
  assert.equal(monthSoll(t, '2025-07').parkingRent, 5500)
  // März ab dem 16.: 16 von 31 Tagen, wie Kaltmiete und Vorauszahlung.
  assert.equal(monthSoll(t, '2025-03').parkingRent, Math.round(5000 * 16 / 31))
  assert.equal(monthSoll(tenancy(), '2025-04').parkingRent, 0, 'ohne Stellplatz 0')
})

test('#829: Mietkonto führt den Stellplatz im Soll, mit eigener Spalte nur, wenn es ihn gibt', () => {
  const rows = rentLedger(snapshotOf(source({ tenancies: [withParking()] }), 2025)).rows
  const r = rowOf(rows)
  assert.equal(r.months[0]?.parkingRentCents, 5000)
  assert.equal(r.months[0]?.sollCents, 60000 + 20000 + 5000)
  assert.equal(r.months[6]?.sollCents, 60000 + 20000 + 5500)
  assert.equal(r.parkingRentYearCents, 6 * 5000 + 6 * 5500)
  assert.equal(r.sollYearCents, 12 * 80000 + 6 * 5000 + 6 * 5500)
  assert.equal(r.baseRentYearCents, 12 * 60000, 'die Kaltmiete bleibt die der Wohnung')
  const ohne = rowOf(rentLedger(snapshotOf(source({}), 2025)).rows)
  assert.equal('parkingRentYearCents' in ohne, false, 'ohne Stellplatz ändert sich die Zeile nicht')
  assert.equal(ohne.months.some((m) => 'parkingRentCents' in m), false)
})

test('#829: Mit der Wohnung vermietet (in der Miete enthalten) ändert keine Zahl, auch eine verirrte Staffel nicht', () => {
  const ohne = rentLedger(snapshotOf(source({}), 2025))
  const enthalten = rentLedger(snapshotOf(source({ tenancies: [tenancy({ parking: 'included' })] }), 2025))
  assert.deepEqual(enthalten, ohne)
  // Eine Staffel ohne „eigener Posten“ (Backup, Teilrumpf) zählt nicht: Die Miete enthält den Stellplatz dann schon.
  const verirrt = rentLedger(snapshotOf(source({ tenancies: [tenancy({ parking: 'included', parkingRents: PARKING })] }), 2025))
  assert.deepEqual(verirrt, ohne)
  assert.equal(monthSoll(tenancy({ parkingRents: PARKING }), '2025-04').parkingRent, 0)
})

test('#829: Tilgung: der Stellplatz ist wie die Kaltmiete fester Teil der Miete (Klasse B), Vorauszahlung zuerst', () => {
  const t = withParking()
  // 220 € im Januar: zuerst 200 € Vorauszahlung, die übrigen 20 € verhältnismäßig auf Kaltmiete (600) und Stellplatz (50).
  const slices = allocateRentPayments(t, [{ id: 'x', date: '2025-01-05', amountCents: 22000, kind: 'rent' }])
  const of = (c: string): number => slices.filter((s) => s.component === c).reduce((a, s) => a + s.cents, 0)
  assert.equal(of('prepayment'), 20000)
  assert.equal(of('baseRent') + of('parkingRent'), 2000)
  assert.ok(of('parkingRent') > 0 && of('parkingRent') < of('baseRent'))
  // Genau die Bruttomiete deckt den Monat.
  const exact = allocateRentPayments(t, [{ id: 'y', date: '2025-01-03', amountCents: 85000, kind: 'rent' }])
  assert.equal(exact.find((s) => s.component === 'parkingRent')?.cents, 5000)
})

test('#829: Wer genau zahlt, steht ausgeglichen da; ein fehlender Stellplatzbetrag ist Rückstand', () => {
  const genau = monthsBetween('2025-01', '2025-12').map((m) => pay(`${m}-03`, m < '2025-07' ? 85000 : 85500))
  const r = rowOf(rentLedger(snapshotOf(source({ tenancies: [withParking()], payments: genau }), 2025), { asOf: '2026-02-01' }).rows)
  assert.equal(r.closingBalanceCents, 0)
  assert.equal(r.arrearsCents, 0)
  const ohneStellplatz = monthsBetween('2025-01', '2025-12').map((m) => pay(`${m}-03`, 80000))
  const k = rowOf(rentLedger(snapshotOf(source({ tenancies: [withParking()], payments: ohneStellplatz }), 2025), { asOf: '2026-02-01' }).rows)
  assert.equal(k.arrearsCents, 6 * 5000 + 6 * 5500)
  assert.equal(k.months.reduce((a, m) => a + m.openRentCents, 0), k.arrearsCents, 'offen ist der Stellplatz als Teil der festen Miete')
  assert.equal(k.months.reduce((a, m) => a + m.openPrepaymentCents, 0), 0, 'die Vorauszahlungen sind getilgt')
})

test('#829: Die Abrechnung der Nebenkosten liest den Stellplatz nie (Umlage nur, wo vereinbart)', () => {
  const ohne = computeSettlement(snapshotOf(source({}), 2025))
  for (const t of [withParking(), tenancy({ parking: 'included' })]) {
    assert.deepEqual(computeSettlement(snapshotOf(source({ tenancies: [t] }), 2025)), ohne)
  }
})

test('#829: Steuer: der Stellplatz zählt in Zeile 15/18 und steht als „davon“ daneben, Soll wie Ist', () => {
  const genau = monthsBetween('2025-01', '2025-12').map((m) => pay(`${m}-03`, m < '2025-07' ? 85000 : 85500))
  const rep = taxReport(snapshotOf(source({ tenancies: [withParking()], payments: genau }), 2025))
  const parking = 6 * 5000 + 6 * 5500
  assert.equal(rep.income.baseRentSollCents, 12 * 60000 + parking, 'Soll der Zeile: Kaltmiete samt Stellplatz')
  assert.equal(rep.income.parkingRentSollCents, parking)
  const r = rep.income.received ?? assert.fail('kein Zufluss')
  assert.equal(r.rentCents, 12 * 60000 + parking)
  assert.equal(r.parkingCents, parking)
  assert.equal(r.byTenancy[0]?.parkingCents, parking)
  assert.equal(r.allocationsCents, 12 * 20000)
  const ohne = taxReport(snapshotOf(source({ payments: monthsBetween('2025-01', '2025-12').map((m) => pay(`${m}-03`, 80000)) }), 2025))
  assert.equal('parkingRentSollCents' in ohne.income, false, 'ohne Stellplatz bleibt der Bericht, wie er war')
  assert.equal('parkingCents' in (ohne.income.received ?? {}), false)
  assert.equal(ohne.income.received?.byTenancy.some((t) => 'parkingCents' in t), false)
})

test('#829: Verbilligte Vermietung (§ 21 Abs. 2 EStG): der eigene Posten zählt zum Entgelt wie eine Kaltmiete mit Stellplatz', () => {
  const units: SnapshotSource['units'] = [
    { id: 'a', name: 'EG', areaM2: 60, participates: true, localRents: [{ from: '2025-01', monthlyCents: 150000, source: 'Mietspiegel', sourceDate: '2024-04-01' }] },
    { id: 'b', name: 'OG', areaM2: 40, participates: true },
  ]
  const entgeltOf = (t: SnapshotTenancy): number => taxReport(snapshotOf(source({ units, tenancies: [t] }), 2025)).cheapRent?.units[0]?.tenancies[0]?.entgeltCents ?? assert.fail('keine Prüfung')
  assert.equal(entgeltOf(withParking()) - entgeltOf(tenancy()), 6 * 5000 + 6 * 5500)
  // Die Aufstellung nennt den Stellplatz, damit ihre Teile das Entgelt ergeben; ohne Stellplatz fehlt das Feld.
  const rowOf = (t: SnapshotTenancy) => taxReport(snapshotOf(source({ units, tenancies: [t] }), 2025)).cheapRent?.units[0]?.tenancies[0] ?? assert.fail('keine Prüfung')
  const mit = rowOf(withParking())
  assert.equal(mit.parkingRentCents, 6 * 5000 + 6 * 5500)
  assert.equal(mit.baseRentCents + (mit.parkingRentCents ?? 0) + mit.chargesCents + mit.directChargesCents, mit.entgeltCents)
  assert.equal('parkingRentCents' in rowOf(tenancy()), false)
})

test('#829 Invariante: zufällige Bestände, Stellplatz als eigener Posten', () => {
  const rnd = makeRng(829)
  for (let n = 0; n < 150; n++) {
    // Der Vergleich braucht einen Bestand ohne Stellplatz; randomRentStock legt seit der Integrationsdurchsicht 0.22 selbst
    // manchmal einen an (eigener Zufallsstrom, `rnd` bleibt gleich).
    const { tenancy: { parking: _p, parkingRents: _r, ...t }, payments } = randomRentStock(rnd)
    const start = t.start.slice(0, 7)
    const steps = [{ from: start, monthlyCents: 1000 + Math.floor(rnd() * 9000) }]
    if (rnd() < 0.5) steps.push({ from: monthsBetween(start, '2030-12')[1 + Math.floor(rnd() * 30)] ?? start, monthlyCents: Math.floor(rnd() * 12000) })
    const mit: SnapshotTenancy = { ...t, parking: 'separate', parkingRents: steps }
    const own = payments.map((p): SnapshotPayment => ({ ...p, tenancyId: t.id }))
    const slicesOhne = allocateRentPayments(t, own)
    const slicesMit = allocateRentPayments(mit, own)
    // Jede Zahlung wird ganz verteilt, mit und ohne Stellplatz.
    const sumBy = (xs: typeof slicesOhne): Map<string, number> => {
      const m = new Map<string, number>()
      for (const s of xs) m.set(s.paymentId, (m.get(s.paymentId) ?? 0) + s.cents)
      return m
    }
    assert.deepEqual(sumBy(slicesMit), sumBy(slicesOhne), `Lauf ${n}: jede Zahlung ganz verteilt`)
    assert.ok(slicesMit.every((s) => s.component !== 'parkingRent' || s.month !== null), `Lauf ${n}: Stellplatz nur mit Monat`)
    const year = Number(t.start.slice(0, 4))
    const src = (x: SnapshotTenancy): SnapshotSource => source({ units: [{ id: t.unitId, name: 'W', areaM2: 50, participates: true }], tenancies: [x], payments: own })
    const ledOhne = rentLedger(snapshotOf(src(t), year), { asOf: '2031-01-01' })
    const ledMit = rentLedger(snapshotOf(src(mit), year), { asOf: '2031-01-01' })
    const rOhne = ledOhne.rows[0]
    const rMit = ledMit.rows[0]
    if (!rOhne || !rMit) continue
    // Das Soll wächst genau um den Stellplatz; Kaltmiete, Vorauszahlung und Pauschale bleiben.
    assert.equal(rMit.sollYearCents, rOhne.sollYearCents + (rMit.parkingRentYearCents ?? 0), `Lauf ${n}: Soll`)
    assert.equal(rMit.baseRentYearCents, rOhne.baseRentYearCents)
    assert.equal(rMit.prepaymentYearCents, rOhne.prepaymentYearCents)
    // Ein Stellplatz macht das Konto nie besser.
    assert.ok(rMit.closingBalanceCents <= rOhne.closingBalanceCents, `Lauf ${n}: Saldo`)
    // Die Abrechnung bleibt dieselbe.
    assert.deepEqual(computeSettlement(snapshotOf(src(mit), year)).statements, computeSettlement(snapshotOf(src(t), year)).statements, `Lauf ${n}: Abrechnung`)
    // Steuer: Zufluss gesamt bleibt, der Stellplatz zählt zur Miete ohne Umlagen.
    const taxOhne = taxReport(snapshotOf(src(t), year)).income.received
    const taxMit = taxReport(snapshotOf(src(mit), year)).income.received
    // Nach Datum gezahlt bleibt gleich; welche Teile die Zehn-Tage-Regel verschiebt, hängt an der Tilgung.
    const byDate = (r: typeof taxMit): number => (r?.totalCents ?? 0) + (r?.turnOfYear.forwardCents ?? 0) - (r?.turnOfYear.fromPreviousCents ?? 0)
    assert.equal(byDate(taxMit), byDate(taxOhne), `Lauf ${n}: Zeile 32 nach Datum`)
    assert.ok((taxMit?.parkingCents ?? 0) === 0 || taxMit?.byTenancy.some((x) => x.parkingCents !== undefined), `Lauf ${n}: davon je Mietverhältnis`)
  }
})
