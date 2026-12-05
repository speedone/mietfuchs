// Behandlung eines Monats für die Umsatzsteuer (#316, Spezifikation 5.3): `vatTreatmentAt` ist die
// einzige Stelle, die aus Art der Einheit, Steuerstaffel des Mietverhältnisses und Status des
// Vermieters die Behandlung macht. Noch ohne Aufrufer; jede Zeile der Tabelle 5.3 hat hier ihren Test.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { vatStepAt, vatTreatmentAt } from '../../shared/vat.ts'
import type { MonthVat, TenancyVatStep, VatConfirmation } from '../../shared/types.ts'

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
