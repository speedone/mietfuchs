// Behandlung eines Monats für die Umsatzsteuer (#316, Spezifikation 5.3): `vatTreatmentAt` ist die
// einzige Stelle, die aus Art der Einheit, Steuerstaffel des Mietverhältnisses und Status des
// Vermieters die Behandlung macht. Noch ohne Aufrufer; jede Zeile der Tabelle 5.3 hat hier ihren Test.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chargeInvariantProblems, chargeOf, eInvoiceDue, inputVatAssumedNone, invoicePayableCents, monthWeights, splitCharge, vatInPaid, vatStepAt, vatTreatmentAt, type ChargeRow, type PaidSlice } from '../../shared/vat.ts'
import { monthSollWithVat } from '../../shared/monthRate.ts'
import type { MonthVat, StatementCharge, TenancyVatStep, VatConfirmation } from '../../shared/types.ts'

const step = (from: string, treatment: TenancyVatStep['treatment'], onTop: TenancyVatStep['onTop'] = 'yes'): TenancyVatStep => ({
  from, treatment, onTop, optedAreaM2: null, endReason: null, consentOn: null,
})
const confirmation = (year: number, answer: VatConfirmation['answer']): VatConfirmation => ({ year, answer, areaM2: null, confirmedOn: `${year}-01-15` })

const opted = { vat: [step('2026-01', 'opted')] }
const parking = { vat: [step('2026-01', 'parking')] }

const exemptFallback = (fallback: MonthVat['fallback']): MonthVat => ({
  month: '2026-03', taxable: false, rate: 0, share: 1, onTop: 'yes', fallback, wouldBeRate: 19,
})

test('Behandlung: Laden mit Option ist steuerpflichtig zu 19 %', () => {
  assert.deepEqual(vatTreatmentAt(opted, 'gewerbe', 'regular', '2026-03'), {
    month: '2026-03', taxable: true, rate: 19, share: 1, onTop: 'yes', fallback: null, wouldBeRate: 19,
  })
})

test('Behandlung: Stellplatz an Dritte bei Regelbesteuerung ist steuerpflichtig', () => {
  const r = vatTreatmentAt(parking, 'stellplatz', 'regular', '2026-03')
  assert.equal(r.taxable, true)
  assert.equal(r.rate, 19)
  assert.equal(r.fallback, null)
})

test('Behandlung: ohne Steuerstaffel steuerfrei ohne Rückfall, wie bisher', () => {
  for (const kind of ['wohnung', 'gewerbe', 'stellplatz', 'lager', null] as const) {
    assert.deepEqual(vatTreatmentAt({}, kind, 'regular', '2026-03'), {
      month: '2026-03', taxable: false, rate: 0, share: 1, onTop: 'no', fallback: null, wouldBeRate: 0,
    }, String(kind))
  }
})

test('Behandlung: steuerfreie Stufe steuerfrei ohne Rückfall', () => {
  const r = vatTreatmentAt({ vat: [step('2026-01', 'exempt', 'no')] }, 'gewerbe', 'regular', '2026-03')
  assert.deepEqual(r, { month: '2026-03', taxable: false, rate: 0, share: 1, onTop: 'no', fallback: null, wouldBeRate: 0 })
})

test('Behandlung 5.3: Status fehlt, Option oder Stellplatz, steuerfrei mit Rückfall', () => {
  assert.deepEqual(vatTreatmentAt(opted, 'gewerbe', 'none', '2026-03'), exemptFallback('status-missing'))
  assert.deepEqual(vatTreatmentAt(parking, 'stellplatz', 'none', '2026-03'), exemptFallback('status-missing'))
})

test('Behandlung 5.3: Kleinunternehmer mit Stellplatz steuerfrei ohne Rückfall', () => {
  const r = vatTreatmentAt(parking, 'stellplatz', 'smallBusiness', '2026-03')
  assert.equal(r.taxable, false)
  assert.equal(r.fallback, null)
})

test('Behandlung 5.3: Kleinunternehmer mit Option steuerfrei mit Rückfall', () => {
  assert.deepEqual(vatTreatmentAt(opted, 'gewerbe', 'smallBusiness', '2026-03'), exemptFallback('option-small-business'))
})

test('Behandlung 5.3: Option an einer Einheit, die kein Gewerbe ist, steuerfrei mit Rückfall', () => {
  for (const kind of ['wohnung', 'stellplatz', 'lager', null] as const) {
    assert.deepEqual(vatTreatmentAt(opted, kind, 'regular', '2026-03'), exemptFallback('option-on-home'), String(kind))
  }
})

// #890, Durchsicht M1: Ein Stellplatz mit Umsatzsteuer gilt nur an einer Einheit der Art Stellplatz. Wird die Einheit
// umgestellt (Wohnung, Gewerbe, Lager) oder hat sie keine Art, rechnet der Monat steuerfrei mit eigenem Rückfall.
test('Behandlung 5.3: Stellplatz mit Umsatzsteuer an einer Einheit, die kein Stellplatz ist, steuerfrei mit Rückfall', () => {
  for (const kind of ['wohnung', 'gewerbe', 'lager', null] as const) {
    assert.deepEqual(vatTreatmentAt(parking, kind, 'regular', '2026-03'), exemptFallback('parking-not-parking'), String(kind))
  }
  // Der Kleinunternehmer rechnet ohnehin ohne Steuer: kein Rückfall, nichts zu beziffern.
  assert.equal(vatTreatmentAt(parking, 'wohnung', 'smallBusiness', '2026-03').fallback, null)
})

test('Behandlung 5.3: Bestätigung Nein steuerfrei mit Rückfall', () => {
  const t = { ...opted, vatConfirmations: [confirmation(2026, 'no')] }
  assert.deepEqual(vatTreatmentAt(t, 'gewerbe', 'regular', '2026-03'), exemptFallback('option-refused'))
})

test('Behandlung: Option ab Juli', () => {
  const t = { vat: [step('2026-07', 'opted')] }
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2026-06').taxable, false)
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2026-06').fallback, null)
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2026-07').taxable, true)
})

test('Behandlung: Satz 2020 nach § 28 Abs. 1 UStG', () => {
  const t = { vat: [step('2020-01', 'opted')] }
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2020-06').rate, 19)
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2020-07').rate, 16)
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2021-01').rate, 19)
})

test('Behandlung: Bestätigung fehlt, die des Vorjahres gilt', () => {
  const refused = { ...opted, vatConfirmations: [confirmation(2025, 'no')] }
  assert.equal(vatTreatmentAt(refused, 'gewerbe', 'regular', '2026-03').fallback, 'option-refused')
  const confirmed = { ...opted, vatConfirmations: [confirmation(2024, 'no'), confirmation(2025, 'yes')] }
  assert.equal(vatTreatmentAt(confirmed, 'gewerbe', 'regular', '2026-03').taxable, true)
  // Eine spätere Bestätigung gilt nicht zurück.
  const later = { ...opted, vatConfirmations: [confirmation(2027, 'no')] }
  assert.equal(vatTreatmentAt(later, 'gewerbe', 'regular', '2026-03').taxable, true)
})

test('Behandlung: ohne jede Bestätigung steuerpflichtig', () => {
  assert.equal(vatTreatmentAt({ ...opted, vatConfirmations: [] }, 'gewerbe', 'regular', '2026-03').taxable, true)
})

test('Steuerstaffel: die Stufe eines Monats, unabhängig von der Reihenfolge', () => {
  const steps = [step('2027-01', 'exempt', 'no'), step('2026-01', 'opted')]
  assert.equal(vatStepAt(steps, '2025-12'), null)
  assert.equal(vatStepAt(steps, '2026-12')?.treatment, 'opted')
  assert.equal(vatStepAt(steps, '2027-01')?.treatment, 'exempt')
  assert.equal(vatStepAt(undefined, '2026-01'), null)
})

test('Behandlung: vor dem Register (vor 2007) steuerfrei mit Rückfall statt Abbruch', () => {
  // Laden mit Option seit 1998: Für 2006 kennt das Register keinen Satz.
  const t = { vat: [step('1998-01', 'opted')] }
  assert.deepEqual(vatTreatmentAt(t, 'gewerbe', 'regular', '2006-12'), {
    month: '2006-12', taxable: false, rate: 0, share: 1, onTop: 'yes', fallback: 'before-register', wouldBeRate: 0,
  })
  assert.equal(vatTreatmentAt(t, 'gewerbe', 'regular', '2007-01').taxable, true)
  // Steuerfrei bleibt steuerfrei, ohne Rückfall.
  assert.equal(vatTreatmentAt({}, 'gewerbe', 'regular', '2006-12').fallback, null)
})

test('Behandlung: Bestätigung „nur in einem Teil der Räume“ steuerfrei mit Rückfall (Teiloption erst Stufe 2)', () => {
  const t = { ...opted, vatConfirmations: [{ year: 2026, answer: 'partial' as const, areaM2: 30, confirmedOn: '2026-01-15' }] }
  assert.deepEqual(vatTreatmentAt(t, 'gewerbe', 'regular', '2026-03'), exemptFallback('option-partial'))
})

test('Steuerstaffel: zwei Stufen ab demselben Monat, die spätere in der Liste gilt', () => {
  const steps = [step('2026-01', 'opted'), step('2026-01', 'exempt', 'no')]
  assert.equal(vatStepAt(steps, '2026-05')?.treatment, 'exempt')
  assert.equal(vatStepAt([...steps].reverse(), '2026-05')?.treatment, 'opted')
})

// ---------- S1-3.2: Steuer im Gezahlten, Gewichte der Monate, Teilung, alter Stand, E-Rechnung ----------


const sollOf = (month: string, gross: Partial<Record<string, number>>, vat: Partial<Record<string, number>>) => new Map([[month, { gross, vat }]])
const slice = (paidOn: string, month: string | null, component: string, cents: number): PaidSlice => ({ paidOn, month, component, cents })

test('Steuer im Gezahlten #769: 50,00 und 9,50 auf 59,50 tragen 7,98 und 1,52', () => {
  const t = { start: '2026-01-01', end: null, parking: 'separate' as const, parkingRents: [{ from: '2026-01', monthlyCents: 5000 }] }
  const v: MonthVat = { month: '2026-03', taxable: true, rate: 19, share: 1, onTop: 'yes', fallback: null, wouldBeRate: 19 }
  const soll = new Map([['2026-03', monthSollWithVat(t, '2026-03', v)]])
  const r = vatInPaid([slice('2026-03-03', '2026-03', 'parkingRent', 5000), slice('2026-03-20', '2026-03', 'parkingRent', 950)], soll)
  assert.deepEqual(r.map((x) => x.vatCents), [798, 152])
  assert.equal(r[0]?.paidOn, '2026-03-03')
})

test('Steuer im Gezahlten: kumulativ nach dem Zahltag, Ausgabe in der Reihenfolge der Eingabe', () => {
  const soll = sollOf('2026-03', { baseRent: 5950 }, { baseRent: 950 })
  const r = vatInPaid([slice('2026-03-20', '2026-03', 'baseRent', 950), slice('2026-03-03', '2026-03', 'baseRent', 5000)], soll)
  assert.deepEqual(r.map((x) => x.vatCents), [152, 798])
})

test('Rücknahme einer Zahlung nimmt ihre Steuer zurück', () => {
  const soll = sollOf('2026-03', { baseRent: 5950 }, { baseRent: 950 })
  const r = vatInPaid([slice('2026-03-03', '2026-03', 'baseRent', 5950), slice('2026-03-10', '2026-03', 'baseRent', -5950)], soll)
  assert.deepEqual(r.map((x) => x.vatCents), [950, -950])
})

test('Steuer im Gezahlten: ohne Monat oder ohne Soll keine Steuer', () => {
  const soll = sollOf('2026-03', { baseRent: 5950, prepayment: 0 }, { baseRent: 950, prepayment: 0 })
  const r = vatInPaid([slice('2026-03-03', null, 'baseRent', 5000), slice('2026-03-03', '2026-03', 'prepayment', 200), slice('2026-03-03', '2026-04', 'baseRent', 5950)], soll)
  assert.deepEqual(r.map((x) => x.vatCents), [0, 0, 0])
})

// Spezifikation 2.3, Fall C5, Plan E16: Die Steuer der Nachzahlung gehört in den Zeitraum der Zahlung (UStAE 17.1 Abs. 2
// Satz 4), Raten anteilig; kein Wert trägt das Datum der Abrechnung.
test('Nachzahlung C5 in zwei Raten: Steuer je Zahlung', () => {
  const soll = sollOf('settlement:2026', { balance: 107100 }, { balance: 17100 })
  const r = vatInPaid([slice('2027-04-15', 'settlement:2026', 'balance', 50000), slice('2027-05-10', 'settlement:2026', 'balance', 57100)], soll)
  assert.deepEqual(r.map((x) => [x.paidOn, x.vatCents]), [['2027-04-15', 7983], ['2027-05-10', 9117]])
})

test('Guthaben C1: die Auszahlung trägt die Steuer des Guthabens mit negativem Vorzeichen', () => {
  const soll = sollOf('settlement:2026', { balance: -11900 }, { balance: -1900 })
  assert.deepEqual(vatInPaid([slice('2027-03-10', 'settlement:2026', 'balance', -11900)], soll).map((x) => x.vatCents), [-1900])
})

test('Gewichte: Option ab 15. zählt den Monat mit 17/31, der Zeitraum schneidet ebenso', () => {
  const w = monthWeights({ start: '2026-03-15', end: null }, '2026-01-01', '2026-12-31')
  assert.equal(w.length, 10)
  assert.deepEqual(w[0], { month: '2026-03', weight: 17 / 31 })
  assert.deepEqual(w[1], { month: '2026-04', weight: 1 })
  const cut = monthWeights({ start: '2020-01-01', end: '2026-05-31' }, '2025-03-15', '2026-03-14')
  assert.deepEqual(cut[0], { month: '2025-03', weight: 17 / 31 })
  assert.deepEqual(cut.at(-1), { month: '2026-03', weight: 14 / 31 })
  assert.equal(cut.length, 13)
  assert.deepEqual(monthWeights({ start: '2027-01-01', end: null }, '2026-01-01', '2026-12-31'), [])
})

test('chargeOf eines alten Stands: aus den alten Feldern, ohne Steuer', () => {
  const c = chargeOf({ totalShareCents: 250400, prepaymentCents: 240000, balanceCents: -10400 })
  assert.deepEqual(c, {
    costsCents: 250400, netCents: 0, exemptCents: 250400, outputVatCents: 0, assignedInputVatCents: 0, byRate: [],
    prepayment: { grossCents: 240000, netCents: 240000, vatCents: 0, invoiced: false, openGrossCents: 0, openVatCents: 0 },
    balance: { grossCents: -10400, netCents: -10400, vatCents: 0 },
  })
  assert.deepEqual(chargeInvariantProblems({ prepaymentCents: 240000, balanceCents: -10400, charge: c }), [])
  assert.equal(invoicePayableCents(c), 10400)
  const stored: StatementCharge = { ...c, outputVatCents: 1 }
  assert.equal(chargeOf({ totalShareCents: 250400, prepaymentCents: 240000, balanceCents: -10400, charge: stored }), stored)
})

test('E-Rechnung nötig: steuerpflichtig, kein Kleinunternehmer, an ein Unternehmen, über 250,00 € brutto (§ 33 UStDV, E7)', () => {
  const c = (costsCents: number): StatementCharge => ({ ...chargeOf({ totalShareCents: costsCents, prepaymentCents: 0, balanceCents: -costsCents }), costsCents })
  const due = (costs: number, o: { taxable?: boolean; smallBusiness?: boolean; recipientIsBusiness?: boolean } = {}) =>
    eInvoiceDue(c(costs), { taxable: o.taxable ?? true, smallBusiness: o.smallBusiness ?? false, recipientIsBusiness: o.recipientIsBusiness ?? true, issuedOn: '2027-03-15' })
  assert.equal(due(25000), false)
  assert.equal(due(25001), true)
  assert.equal(due(25001, { smallBusiness: true }), false)
  assert.equal(due(25001, { taxable: false }), false)
  // Durchsicht von S1-3 (S2): Fall B, Stellplatz an eine Privatperson, 300,00 €: keine E-Rechnung (§ 14 Abs. 2 Satz 2 Nr. 1
  // UStG verlangt einen Unternehmer als Empfänger).
  assert.equal(due(30000, { recipientIsBusiness: false }), false)
})

// Plan E22, Entscheidung aus der Durchsicht von S1-3: `charge.balance` bleibt der zivilrechtliche Saldo (I4 unverändert,
// Spezifikation 5.5 und 6.1 Nr. 5); abgesetzt nach § 14 Abs. 5 Satz 2 UStG wird nur das Vereinnahmte in
// `charge.prepayment`, der offene Rest steht in `openGrossCents`/`openVatCents`.
test('E22: Vorauszahlungen teils offen, Saldo zivilrechtlich, Rechnung setzt nur Vereinnahmtes ab', () => {
  // C1, Dezember 238,00 (200,00 + 38,00) nicht gezahlt.
  const charge: StatementCharge = {
    costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
    prepayment: { grossCents: 261800, netCents: 220000, vatCents: 41800, invoiced: true, openGrossCents: 23800, openVatCents: 3800 },
    balance: { grossCents: 11900, netCents: 10000, vatCents: 1900 },
  }
  const st = { totalShareCents: 250400, prepaymentCents: 285600, balanceCents: 11900, charge }
  assert.deepEqual(chargeInvariantProblems(st), [])
  assert.equal(invoicePayableCents(charge), 11900, 'die Rechnung fordert 119,00, der Dezember bleibt Forderung')
  assert.deepEqual(chargeInvariantProblems({ ...st, balanceCents: -11900 }), ['I4a'])
  assert.deepEqual(chargeInvariantProblems({ ...st, charge: { ...charge, prepayment: { ...charge.prepayment, openGrossCents: 0 } } }), ['I4b'])
})

test('E21: Umstieg nicht bestätigt (amountsBasis gross) gilt als Zuschlag nicht vereinbart', () => {
  const gross: TenancyVatStep = { ...step('2026-01', 'opted', 'yes'), amountsBasis: 'gross' }
  assert.equal(vatTreatmentAt({ vat: [gross] }, 'gewerbe', 'regular', '2026-03').onTop, 'no')
  assert.equal(vatTreatmentAt({ vat: [{ ...gross, amountsBasis: 'net' }] }, 'gewerbe', 'regular', '2026-03').onTop, 'yes')
  assert.equal(vatTreatmentAt({ vat: [{ ...gross, onTop: 'unknown' }] }, 'gewerbe', 'regular', '2026-03').onTop, 'unknown')
})

// ---------- Teilung nach Spezifikation 6.1 Nr. 3 und 3a (siebte Fassung, Plan E21, E24) ----------

// Fall C, Laden (Abschnitt 3): Grundsteuer, Versicherung, Hauswart, Wasser (7 %), Müll, Fettabscheider.
const C1_ROWS: ChargeRow[] = [
  { shareCents: 50000, inputVatCents: 0 }, { shareCents: 40000, inputVatCents: 0 }, { shareCents: 95200, inputVatCents: 15200 },
  { shareCents: 21400, inputVatCents: 1400 }, { shareCents: 20000, inputVatCents: 0 }, { shareCents: 23800, inputVatCents: 3800 },
]
const yearOf = (year: number, vatOf: (m: number) => MonthVat | null) => Array.from({ length: 12 }, (_, i) => {
  const month = `${year}-${String(i + 1).padStart(2, '0')}`
  return { weight: 1, vat: vatOf(i + 1) ?? { month, taxable: false, rate: 0, share: 1, onTop: 'no' as const, fallback: null, wouldBeRate: 0 } }
})
const taxedMonth = (year: number, m: number, rate = 19, onTop: MonthVat['onTop'] = 'yes'): MonthVat => ({ month: `${year}-${String(m).padStart(2, '0')}`, taxable: true, rate, share: 1, onTop, fallback: null, wouldBeRate: rate })

test('Teilung Fall C1: netto 2.300,00, Steuer 437,00, Kosten 2.737,00', () => {
  assert.deepEqual(splitCharge(C1_ROWS, yearOf(2026, (m) => taxedMonth(2026, m))), {
    costsCents: 273700, netCents: 230000, exemptCents: 0, outputVatCents: 43700, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: false, netCents: 230000, vatCents: 43700 }],
  })
})

test('Teilung Fall C5: mit der Position nur für Gewerbe netto 3.300,00, Steuer 627,00', () => {
  const r = splitCharge([...C1_ROWS, { shareCents: 119000, inputVatCents: 19000 }], yearOf(2026, (m) => taxedMonth(2026, m)))
  assert.equal(r.netCents, 330000)
  assert.equal(r.outputVatCents, 62700)
  assert.equal(r.costsCents, 392700)
})

test('Teilung Fall G1: Option ab Juli, G1 bleibt 1.252,00 / 102,00 / 1.150,00 (E24)', () => {
  const r = splitCharge(C1_ROWS, yearOf(2026, (m) => (m >= 7 ? taxedMonth(2026, m) : null)))
  assert.deepEqual(r, {
    costsCents: 262050, netCents: 115000, exemptCents: 125200, outputVatCents: 21850, assignedInputVatCents: 10200, byRate: [{ rate: 19, included: false, netCents: 115000, vatCents: 21850 }],
  })
  // Invariante I2: Kosten − Σ Anteile − (Steuer − zugeordnete Vorsteuer) = 0
  assert.equal(r.costsCents - 250400 - (r.outputVatCents - r.assignedInputVatCents), 0)
})

test('Teilung Fall G3: Satzwechsel 2020, je Satz ausgewiesen, Steuer 402,50', () => {
  const r = splitCharge(C1_ROWS, yearOf(2020, (m) => taxedMonth(2020, m, m >= 7 ? 16 : 19)))
  assert.deepEqual(r.byRate, [{ rate: 16, included: false, netCents: 115000, vatCents: 18400 }, { rate: 19, included: false, netCents: 115000, vatCents: 21850 }])
  assert.equal(r.outputVatCents, 40250)
  assert.equal(r.netCents, 230000)
})

test('Teilung E24: 101 Cent ohne Steuer, halbes Jahr, keine negative Vorsteuer', () => {
  const r = splitCharge([{ shareCents: 101, inputVatCents: 0 }], yearOf(2026, (m) => (m >= 7 ? taxedMonth(2026, m) : null)))
  assert.equal(r.exemptCents, 50)
  assert.equal(r.assignedInputVatCents, 0)
  assert.equal(r.netCents, 51)
  assert.equal(r.outputVatCents, 10)
  assert.equal(r.costsCents, 111)
})

// Spezifikation 6.1 Nr. 3a, Fall C6 (BGH XII ZR 29/24 Leitsatz 1; UStAE 10.1 Abs. 3 Satz 4).
test('Teilung E21, Fall C6: Zuschlag nicht vereinbart, die Steuer steckt im Betrag', () => {
  for (const onTop of ['no', 'unknown'] as const) {
    assert.deepEqual(splitCharge(C1_ROWS, yearOf(2026, (m) => taxedMonth(2026, m, 19, onTop))), {
      costsCents: 250400, netCents: 210420, exemptCents: 0, outputVatCents: 39980, assignedInputVatCents: 20400, byRate: [{ rate: 19, included: true, netCents: 210420, vatCents: 39980 }],
    }, onTop)
  }
})

test('Teilung ohne steuerpflichtigen Monat: wie bisher, alle Steuerfelder 0', () => {
  assert.deepEqual(splitCharge(C1_ROWS, yearOf(2026, () => null)), {
    costsCents: 250400, netCents: 0, exemptCents: 250400, outputVatCents: 0, assignedInputVatCents: 0, byRate: [],
  })
  assert.deepEqual(splitCharge(C1_ROWS, []), splitCharge(C1_ROWS, yearOf(2026, () => null)))
})

test('Teilung mit angebrochenem Monat: Gewichte nach Tagen (Option ab 15.07.)', () => {
  const months = yearOf(2026, (m) => (m >= 7 ? taxedMonth(2026, m) : null)).map((x, i) => (i === 6 ? { ...x, weight: 17 / 31 } : x))
  const r = splitCharge(C1_ROWS, months)
  const f = (5 + 17 / 31) / (6 + 5 + 17 / 31)
  assert.equal(r.exemptCents, 250400 - Math.round(f * 250400))
  assert.equal(r.costsCents - 250400 - (r.outputVatCents - r.assignedInputVatCents), 0)
})

// Durchsicht von S1-3 (S4): Wechselt ein Jahr bei gleichem Satz von „enthalten“ zu „zuzüglich“, steht jede Art für sich,
// je einmal gerundet.
test('Teilung: Wechsel von enthalten zu zuzüglich im Jahr, je Satz und Art eigens ausgewiesen', () => {
  const r = splitCharge(C1_ROWS, yearOf(2026, (m) => taxedMonth(2026, m, 19, m >= 7 ? 'yes' : 'no')))
  assert.deepEqual(r.byRate, [{ rate: 19, included: false, netCents: 115000, vatCents: 21850 }, { rate: 19, included: true, netCents: 105210, vatCents: 19990 }])
  assert.equal(r.costsCents, 115000 + 21850 + 125200)
  assert.equal(r.outputVatCents, 21850 + 19990)
})

// Durchsicht von S1-3 (S3): Eine Gutschrift teilt spiegelbildlich, auch der Restcent je Satz.
const negate = (x: number): number => (x === 0 ? 0 : -x)
const negated = (r: ReturnType<typeof splitCharge>): ReturnType<typeof splitCharge> => ({
  costsCents: negate(r.costsCents), netCents: negate(r.netCents), exemptCents: negate(r.exemptCents), outputVatCents: negate(r.outputVatCents),
  assignedInputVatCents: negate(r.assignedInputVatCents), byRate: r.byRate.map((b) => ({ ...b, netCents: negate(b.netCents), vatCents: negate(b.vatCents) })),
})
test('Teilung: Gutschrift spiegelbildlich, auch der Restcent je Satz (G3 mit ±3 Cent)', () => {
  const g3 = yearOf(2020, (m) => taxedMonth(2020, m, m >= 7 ? 16 : 19))
  for (const extra of [3, -3]) {
    const rows = [...C1_ROWS, { shareCents: extra, inputVatCents: 0 }]
    const minus = rows.map((x) => ({ shareCents: -x.shareCents, inputVatCents: -x.inputVatCents }))
    assert.deepEqual(splitCharge(minus, g3), negated(splitCharge(rows, g3)), String(extra))
  }
  const half = yearOf(2026, (m) => (m >= 7 ? taxedMonth(2026, m, 19, m >= 10 ? 'yes' : 'no') : null))
  assert.deepEqual(splitCharge([{ shareCents: -101, inputVatCents: 0 }], half), negated(splitCharge([{ shareCents: 101, inputVatCents: 0 }], half)))
})

function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('Teilung, Zufallsbestände: nichts negativ, Summen der Sätze stimmen, I2 bei Zuschlag', () => {
  const rnd = seeded(2416)
  const int = (n: number) => Math.floor(rnd() * n)
  for (let i = 0; i < 500; i++) {
    const rows: ChargeRow[] = Array.from({ length: int(6) }, () => {
      const share = int(300000)
      return { shareCents: share, inputVatCents: rnd() < 0.4 ? 0 : Math.min(share, Math.round(share * [7, 19][int(2)] / 119)) }
    })
    const onTop = rnd() < 0.7 ? 'yes' as const : 'no' as const
    // S4: in jedem fünften Bestand wechselt die Art im Jahr (ab einem zufälligen Monat die andere).
    const switchAt = rnd() < 0.2 ? 2 + int(10) : 13
    const other = onTop === 'yes' ? 'no' as const : 'yes' as const
    const year = rnd() < 0.2 ? 2020 : 2026
    const months = yearOf(year, (m) => (rnd() < 0.6 ? taxedMonth(year, m, year === 2020 && m >= 7 ? 16 : 19, m >= switchAt ? other : onTop) : null))
      .map((x) => (rnd() < 0.1 ? { ...x, weight: (1 + int(30)) / 31 } : x))
    const r = splitCharge(rows, months)
    const sum = rows.reduce((a, x) => a + x.shareCents, 0)
    const tag = `Bestand ${i}`
    for (const k of ['netCents', 'exemptCents', 'outputVatCents', 'assignedInputVatCents'] as const) assert.ok(r[k] >= 0, `${tag}: ${k} ${r[k]}`)
    assert.ok(r.assignedInputVatCents <= sum - r.exemptCents, tag)
    assert.equal(r.byRate.reduce((a, x) => a + x.netCents, 0), r.netCents, tag)
    assert.equal(r.byRate.reduce((a, x) => a + x.vatCents, 0), r.outputVatCents, tag)
    assert.equal(r.costsCents, r.netCents + r.exemptCents + r.outputVatCents, tag)
    const kinds = new Set(r.byRate.map((b) => `${b.rate}|${b.included}`))
    assert.equal(kinds.size, r.byRate.length, `${tag}: je Satz und Art höchstens ein Eintrag`)
    for (const b of r.byRate) {
      // Je Eintrag einmal gerundet: zuzüglich auf das Netto, enthalten aus dem Brutto.
      if (!b.included) assert.equal(b.vatCents, Math.round((b.netCents * b.rate) / 100), tag)
      else assert.equal(b.vatCents, Math.round(((b.netCents + b.vatCents) * b.rate) / (100 + b.rate)), tag)
    }
    if (switchAt === 13 && onTop === 'yes') assert.equal(r.costsCents - sum - (r.outputVatCents - r.assignedInputVatCents), 0, tag)
    if (switchAt === 13 && onTop === 'no') assert.equal(r.costsCents, sum, tag)
    // Gutschrift spiegelbildlich (S3)
    assert.deepEqual(splitCharge(rows.map((x) => ({ shareCents: -x.shareCents, inputVatCents: -x.inputVatCents })), months), negated(r), tag)
  }
})

// Geldprüfung S1-6a, S3 (Plan E13, Spezifikation 6.1): „Laut Gemeinschaftsabrechnung“ gilt ohne Angabe ohne Einschränkung
// als „keine“ (BGH XII ZR 29/24 Leitsatz 3), auch bei einer Gebühr. Nur eine Gebühr mit eigenem Schlüssel fragt nach dem
// Bescheid und sperrt ohne Angabe.
test('E13: Müllabfuhr „laut Gemeinschaftsabrechnung“ gilt ohne Angabe als keine Umsatzsteuer, mit eigenem Schlüssel nicht', () => {
  assert.equal(inputVatAssumedNone({ category: 'Müllabfuhr', key: 'external' }), true)
  assert.equal(inputVatAssumedNone({ category: 'Wasser/Abwasser', key: 'external' }), true)
  assert.equal(inputVatAssumedNone({ category: 'Müllabfuhr', key: 'area' }), false)
  assert.equal(inputVatAssumedNone({ category: 'Grundsteuer', key: 'area' }), true)
  assert.equal(inputVatAssumedNone({ category: 'Hauswart', key: 'area' }), false)
})
