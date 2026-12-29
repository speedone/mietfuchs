// Aufrechnung im Anschreiben (#1013, Durchsicht G-S6) über zufällige Mietverhältnisse mit festem Startwert
// (server/testing/rentStock.ts). Mehr Startwerte mit INV_FROM/INV_TO. Die Buchungen entstehen wie beim Versand
// (`planOffsets`, `offsetBookings`), manchmal liegt davor schon eine Zahlung, die nur Grundmiete tilgt.
//
// - Die Buchungen einer Aufrechnung ergeben zusammen 0: Es fließt kein Geld.
// - Die offene Grundmiete sinkt um genau den gebuchten Betrag, je Monat und insgesamt, ebenso der Rückstand der Zeile.
// - Kein Monat wird doppelt bezahlt: Gebucht wird je Monat höchstens, was offen war, nie unter 0.
// - Die Gegenbuchung ist höchstens das Guthaben und genau die Summe der Mieten.
// - Eine spätere Rücklastschrift einer gewöhnlichen Zahlung nimmt nur deren Tilgung zurück, genau wie ohne Aufrechnung;
//   die Tilgung der Aufrechnung bleibt auf ihrem Monat (Gegenprüfung, Soll-Befund).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseRentArrears, rentLedger } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { offsetBookings, planOffsets } from '../src/letterOffset.ts'
import { allocateRentPayments, recordingStart } from '../src/rentAllocation.ts'
import { randomRentStock } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 120)

const sourceOf = (tenancy: SnapshotTenancy, payments: SnapshotPayment[]): SnapshotSource => ({
  units: [{ id: tenancy.unitId, name: 'EG', areaM2: 50, participates: true }],
  tenancies: [tenancy], costItems: [], meters: [], readings: [], payments, closedSettlements: [],
})
const sum = (xs: readonly { cents: number }[]): number => xs.reduce((a, x) => a + x.cents, 0)

test('Zufallsbestände: Aufrechnung ergibt 0, senkt Rückstand und Guthaben um genau den Betrag, nie doppelt', () => {
  let booked = 0
  let reversed = 0
  for (let seed = FROM; seed <= TO; seed++) {
    const stock = randomRentStock(makeRng(seed))
    const { tenancy } = stock
    const rnd = makeRng(seed * 31 + 7)
    const all: SnapshotPayment[] = stock.payments.map((p) => ({ ...p, tenancyId: tenancy.id }))
    const lastMonth = all.map((p) => p.date.slice(0, 7)).reduce((a, b) => (a > b ? a : b), tenancy.start.slice(0, 7))
    const year = Number(lastMonth.slice(0, 4))
    const asOf = `${year}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`
    // Gemessen wird wie beim Versand am Versanddatum (`stockAsOf`): Eine spätere Rücklastschrift nähme sonst zuerst die
    // jüngste Tilgung zurück, also die der Aufrechnung.
    const payments = all.filter((p) => p.date <= asOf)
    // Manchmal schon eine Zahlung, die nur die Grundmiete eines Monats tilgt (eine frühere Aufrechnung).
    if (rnd() < 0.4) payments.push({ id: 'vorher', tenancyId: tenancy.id, date: asOf, amountCents: 1000 + Math.floor(rnd() * 80000), kind: 'rent', designatedMonth: `${year}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}`, designatedComponent: 'baseRent' })
    const before = snapshotOf(sourceOf(tenancy, payments), year)
    // Ohne erfasste Mietzahlung im Jahr führt Mietfuchs kein Mietkonto, und nichts gilt als offen (`openBaseRentOf`).
    if (!recordingStart(before.payments, year).fromPayment) continue
    const open = baseRentArrears(before, tenancy.id, { asOf })
    if (open.length === 0) continue
    const credit = 1 + Math.floor(rnd() * 200000)
    // Der Brief rechnet auf, was am Tag des Briefs offen ist, älteste zuerst, höchstens das Guthaben; beim Versand ist
    // manchmal weniger offen als im Brief (dann bucht die Aufrechnung nur das Offene).
    let room = credit
    const months = open.flatMap((o) => { const c = Math.min(o.cents + (rnd() < 0.2 ? 5000 : 0), room); room -= c; return c > 0 ? [{ month: o.month, cents: c }] : [] })
    const cents = sum(months)
    const plans = planOffsets({ [tenancy.id]: { offset: { months, cents, creditCents: credit, openAfterCents: 0 } } }, new Map([[tenancy.id, 'M']]), () => open, () => credit)
    const rows: SnapshotPayment[] = offsetBookings(plans, { designation: 'objekt:o|x', sentAt: asOf }, (() => { let k = 0; return () => `a${k++}` })())
      .map(({ component, note: _note, ...p }) => ({ ...p, ...(component ? { designatedComponent: component } : {}) }))
    const at = `Startwert ${seed}, ${asOf}`
    assert.equal(rows.reduce((a, p) => a + p.amountCents, 0), 0, `${at}: Summe 0`)
    const rent = rows.filter((p) => p.kind === 'rent')
    const total = rent.reduce((a, p) => a + p.amountCents, 0)
    const counter = rows.filter((p) => p.kind === 'settlement')
    assert.ok(total <= credit, `${at}: höchstens das Guthaben`)
    assert.deepEqual(counter.map((p) => p.amountCents), total > 0 ? [-total] : [], `${at}: Gegenbuchung`)
    for (const p of rent) {
      const was = open.find((o) => o.month === p.designatedMonth)?.cents ?? 0
      assert.ok(p.amountCents > 0 && p.amountCents <= was, `${at}: ${p.designatedMonth} höchstens offen`)
    }
    const after = snapshotOf(sourceOf(tenancy, [...payments, ...rows]), year)
    const openAfter = baseRentArrears(after, tenancy.id, { asOf })
    assert.equal(sum(open) - sum(openAfter), total, `${at}: offene Grundmiete sinkt um genau den Betrag`)
    for (const o of open) {
      const paid = rent.filter((p) => p.designatedMonth === o.month).reduce((a, p) => a + p.amountCents, 0)
      assert.equal(openAfter.find((x) => x.month === o.month)?.cents ?? 0, o.cents - paid, `${at}: ${o.month}`)
    }
    assert.ok(openAfter.every((o) => o.cents > 0), `${at}: kein Monat unter 0`)
    const rowOf = (s: typeof before) => rentLedger(s, { asOf }).rows.find((r) => r.tenancyId === tenancy.id)
    // Ein Ausgezogener steht nur mit seinem Übertrag da (`carriedOnly`).
    const arrearsOf = (s: typeof before): number => {
      const ledger = rentLedger(s, { asOf })
      return ledger.rows.find((r) => r.tenancyId === tenancy.id)?.arrearsCents ?? ledger.carriedOnly.find((r) => r.tenancyId === tenancy.id)?.openCents ?? 0
    }
    const arrearsBefore = arrearsOf(before)
    const arrearsAfter = arrearsOf(after)
    assert.equal(arrearsBefore - arrearsAfter, total, `${at}: Rückstand der Zeile sinkt um genau den Betrag`)
    assert.deepEqual(rowOf(after)?.offsetMissed, rowOf(before)?.offsetMissed, `${at}: keine Aufrechnung geht ins Leere`)
    booked += total > 0 ? 1 : 0

    // Rücklastschrift einer gewöhnlichen Zahlung nach dem Versanddatum, noch im selben Jahr.
    const ordinary = payments.filter((p) => p.amountCents > 0 && p.designatedComponent === undefined)
    const returned = ordinary[Math.floor(rnd() * ordinary.length)]
    if (returned !== undefined && asOf < `${year}-12-31` && total > 0) {
      const back: SnapshotPayment = { id: 'rl', tenancyId: tenancy.id, date: `${year}-12-31`, amountCents: -returned.amountCents, kind: 'rent' }
      const without = allocateRentPayments(tenancy, [...payments, back])
      const withOffset = allocateRentPayments(tenancy, [...payments, ...rows, back])
      const offsetIds = new Set(rows.map((p) => p.id))
      const plain = allocateRentPayments(tenancy, [...payments, ...rows])
      assert.deepEqual(withOffset.filter((x) => offsetIds.has(x.paymentId)), plain.filter((x) => offsetIds.has(x.paymentId)), `${at}: die Aufrechnung bleibt auf ihrem Monat`)
      assert.deepEqual(withOffset.filter((x) => x.paymentId === 'rl'), without.filter((x) => x.paymentId === 'rl'), `${at}: die Rücklastschrift nimmt zurück wie ohne Aufrechnung`)
      reversed++
    }
  }
  assert.ok(reversed >= 10, `nur ${reversed} Rücklastschriften geprüft`)
  assert.ok(booked >= 20, `nur ${booked} Aufrechnungen gebucht`)
})
