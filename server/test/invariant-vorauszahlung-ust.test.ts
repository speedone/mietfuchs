// I6b (#316, Umbau nach S1-6e, Gemeinsame Stelle B): Die Steuer der Vorauszahlung in der Abrechnung ist die Steuer im
// Gezahlten des Mietkontos, über die Monate und Bestandteile, die die Abrechnung anrechnet: `charge.prepayment.vatCents`
// = Σ `paidVatCents` des Mietkontos (ohne Kaltmiete, damit die Monate des Mietkontos nur die Vorauszahlung tragen) und
// = Σ Steuer je Teil der Tilgung nach `vatInPaid` über das Soll als Forderung (ein negatives Soll ist keine), unabhängig
// von calc.ts nachgerechnet. Ausgenommen: „angenommen gezahlt“ (kein Mietkonto geführt) und eine Jahreskorrektur.
// Zufallsbestände mit festem Startwert: Staffel der Vorauszahlung mit Stufen, auch unter 0, Kaltmiete oder keine,
// „zuzüglich“ oder „enthalten“, Zahlungen ganz, teilweise, mit Monat, Rücknahmen. Mehr Startwerte mit INV_FROM/INV_TO.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger } from '../src/calc.ts'
import { allocateRentPayments, ledgerTenancy } from '../src/rentAllocation.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { monthSollWithVat, vatMonthOf, type MonthSollVat, type SollComponent } from '../../shared/monthRate.ts'
import { vatInPaid } from '../../shared/vat.ts'
import { calendarPeriod } from '../../shared/period.ts'
import type { TenancyVatStep } from '../../shared/types.ts'
import { makeRng } from '../testing/rentStock.ts'
import { vatMonthsFor } from '../testing/vatCases.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 120)
const YEAR = 2025
const pad = (n: number): string => String(n).padStart(2, '0')
const COMPONENTS: readonly SollComponent[] = ['prepayment', 'heatingPrepayment', 'baseRent', 'flatRate', 'parkingRent']

// Das Soll mit Steuer als Forderung: ein negatives Soll eines Bestandteils zählt als 0, mit seiner Steuer.
const claimWithVat = (t: SnapshotTenancy, month: string): MonthSollVat => {
  const sv = monthSollWithVat(t, month, vatMonthOf(t, month))
  const gross = { ...sv.gross }
  const vat = { ...sv.vat }
  for (const c of COMPONENTS) if (gross[c] <= 0) { gross[c] = 0; vat[c] = 0 }
  return { gross, vat }
}

const seen = { negative: 0, negativePaid: 0, reversal: 0, withRent: 0, ledgerCompared: 0, nonzero: 0 }

for (let seed = FROM; seed <= TO; seed++) {
  test(`I6b: Steuer der Vorauszahlung = Steuer im Gezahlten des Mietkontos (Startwert ${seed})`, () => {
    const rnd = makeRng(seed * 7919 + 13)
    const int = (lo: number, hi: number): number => lo + Math.floor(rnd() * (hi - lo + 1))
    // Stufen der Vorauszahlung, manche unter 0 (eine Gutschrift in der Staffel, keine Forderung).
    const prepayments = [{ from: '2024-01', monthlyCents: int(50, 400) * 100 + int(0, 99) }]
    for (let m = 1; m <= 12; m++) {
      if (rnd() < 0.2) prepayments.push({ from: `${YEAR}-${pad(m)}`, monthlyCents: rnd() < 0.35 ? -int(1, 300) * 100 - int(0, 99) : int(10, 400) * 100 + int(0, 99) })
    }
    const negative = prepayments.some((p) => p.monthlyCents < 0)
    const withRent = rnd() < 0.5
    const onTop = rnd() < 0.5
    const vat: TenancyVatStep[] = [{ from: '2024-01', treatment: 'opted', onTop: onTop ? 'yes' : 'no', amountsBasis: onTop ? 'net' : 'gross', optedAreaM2: null, endReason: null, consentOn: null }]
    const tenancy: SnapshotTenancy = {
      id: 't', unitId: 'laden', tenantName: 'Laden', persons: 0, personHistory: [], start: '2024-01-01', end: null,
      prepayments, prepaymentOverrides: {}, baseRents: withRent ? [{ from: '2024-01', monthlyCents: int(500, 2000) * 100 }] : [],
      vat, vatMonths: vatMonthsFor(vat, '2024-01', '2026-12'),
    }
    let seq = 0
    const payments: SnapshotPayment[] = []
    const pay = (date: string, amountCents: number, designatedMonth?: string): void => {
      payments.push({ id: `p${pad(++seq)}`, tenancyId: 't', date, amountCents, kind: 'rent', ...(designatedMonth ? { designatedMonth } : {}) })
    }
    const monthly = (withRent ? 150000 : 0) + 30000
    for (let m = 1; m <= 12; m++) {
      const r = rnd()
      const day = `${YEAR}-${pad(m)}-${pad(int(1, 28))}`
      if (r < 0.5) pay(day, monthly)
      else if (r < 0.75) pay(day, int(1, monthly), rnd() < 0.4 ? `${YEAR}-${pad(int(1, 12))}` : undefined)
      else if (r < 0.85 && payments.length > 0) { pay(day, -int(1, 20000)); seen.reversal++ }
    }
    const source: SnapshotSource = {
      units: [{ id: 'laden', name: 'Laden', areaM2: 100, participates: true, kind: 'gewerbe' }],
      tenancies: [tenancy],
      costItems: [{ id: 'g', period: calendarPeriod(YEAR), category: 'Hausreinigung', description: 'Reinigung', amountCents: 119000, key: 'area', inputVatCents: 19000 }],
      meters: [], readings: [], payments, closedSettlements: [],
    }
    const snap = { ...snapshotOf(source, YEAR), property: { kind: 'mfh' as const, cableBuiltBeforeDec2021: false, state: 'NW' as const } }
    const st = computeSettlement(snap).statements.find((x) => x.tenancyId === 't') ?? assert.fail('keine Abrechnung')
    const c = st.charge ?? assert.fail('charge fehlt')

    // Unabhängig nachgerechnet: die Teile der Tilgung im Zeitraum, Bestandteil Vorauszahlung, Steuer kumulativ je Monat und
    // Bestandteil über das Soll als Forderung.
    const tracked = ledgerTenancy(tenancy, payments, YEAR)
    const keyed = allocateRentPayments(tracked, payments).filter((x): x is typeof x & { month: string } => x.month !== null && x.component !== 'unallocated')
    const soll = new Map<string, MonthSollVat>()
    for (const x of keyed) if (!soll.has(x.month)) soll.set(x.month, claimWithVat(tenancy, x.month))
    const expected = vatInPaid(keyed, soll)
      .filter((x) => x.month !== null && x.month.startsWith(`${YEAR}-`) && (x.component === 'prepayment' || x.component === 'heatingPrepayment'))
      .reduce((a, x) => a + x.vatCents, 0)
    const at = JSON.stringify({ seed, prepayments, withRent, onTop })
    assert.equal(c.prepayment.vatCents, expected, `Oracle ${at}`)
    if (!withRent) {
      const row = rentLedger(snap).rows.find((r) => r.tenancyId === 't') ?? assert.fail('Zeile des Mietkontos fehlt')
      const months = row.months.reduce((a, m) => a + (m.paidVatCents ?? 0), 0)
      assert.equal(c.prepayment.vatCents, months, `Mietkonto ${at}`)
      seen.ledgerCompared++
    }
    if (negative) seen.negative++
    if (negative && keyed.some((x) => x.month.startsWith(`${YEAR}-`) && claimWithVat(tenancy, x.month).gross.prepayment === 0)) seen.negativePaid++
    if (withRent) seen.withRent++
    if (c.prepayment.vatCents !== 0) seen.nonzero++
  })
}

test('I6b: Abdeckung des Generators', () => {
  if (TO - FROM < 100) return
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `keine Lage ${k}`)
})
