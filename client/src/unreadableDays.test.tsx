// @vitest-environment jsdom
// Forderung, Rate und eigener Termin mit einem gespeicherten Tag, den es nicht gibt (#1395): Jede Ansicht nennt den Wert wörtlich
// und einen Weg, der geht, keine macht daraus „01.13.2026“, und „Offene Posten“ zählt sie genau einmal.
import { afterEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PlanList } from './components/InstallmentDrawer'
import { damageReminderLines } from './damageForm'
import { reminderBody, reminderFormOf } from './dutyForm'
import { reminderRow } from './dutyView'
import { installmentFormOf, unreadableDaysText } from './installmentForm'
import { payableRate } from './installmentPayment'
import { claimTableSpec } from './ledgerTable'
import { reminderTableSpec } from './maintenanceTable'
import { openItemsView, type OpenItemsPart } from './openItemsView'
import { EMPTY_REPORT_FILTER } from './reportFilter'
import { claimBody, claimFormOf } from './tenantClaimForm'
import { claimPaymentFormOf, claimRowView, claimsLedgerYear, claimTargetText, otherClaimsForYear, unreadableClaimText } from './tenantClaimsView'
import { claimsNotTaxedText } from './taxIncome'
import type { CustomReminder, InstallmentPlanView, RentLedger, RentLedgerRow, TenantClaimView, UpcomingDeadline } from './types'
import { upcomingIntro, upcomingRows } from './upcomingView'

afterEach(cleanup)
const BAD = '2026-13-01'
const GARBLED = /01\.13\.2026/
const TODAY = '2026-02-20'
const claim: TenantClaimView = {
  designation: 'forderung:f1', claimId: 'f1', tenancyId: 'a', tenantName: 'Becker', unitName: 'EG', kind: 'damage', reason: 'Tür ersetzt', label: 'Schaden: Tür ersetzt',
  date: BAD, dateUnreadable: true, amountCents: 18000, paidCents: 5000, openCents: 13000, payments: [{ paymentId: 'z1', date: '2025-12-01', cents: 5000 }], taxable: true,
}
const plan = (over: Partial<InstallmentPlanView> = {}): InstallmentPlanView => ({
  id: 'p1', tenancyId: 'a', subject: 'arrears', agreedOn: '2026-01-15', createdOn: '2026-01-15', totalCents: 60000, months: [], tenantName: 'Becker', unitName: 'EG', label: 'Mietrückstand', acceleration: false,
  paidCents: 0, openCents: 60000, overdueCents: 0,
  rates: [{ dueOn: BAD, dueOnUnreadable: true, cents: 20000, paidCents: 0, state: 'open' }, { dueOn: '2026-04-01', cents: 40000, paidCents: 0, state: 'open' }], ...over,
})
const reminder: CustomReminder = { id: 'r1', propertyId: 'p', unitId: null, equipmentId: null, title: 'Dachrinne', dueOn: BAD, anchorDay: 1, repeatMonths: 12, note: null, doneOn: null, damageId: null }

test('Forderung: in jedem Jahr da, mit Wert und Weg; Zahlungen nennen sie, das Formular fragt nach dem Datum', () => {
  expect(otherClaimsForYear([{ ...claim, openCents: 0 }], 2019)).toHaveLength(1)
  expect(unreadableClaimText(claim)).toMatch(/„2026-13-01“.*„✎ Bearbeiten“/)
  expect(claimTargetText({ claims: [], stale: [], unreadable: [claim] }, { tenancyId: 'a', designatedClaim: 'forderung:f1' })).toBe('für Schaden: Tür ersetzt')
  expect(claimsLedgerYear([claim])).toBe(2025)
  const spec = claimTableSpec(TODAY)
  expect(spec.columns.find((c) => c.id === 'date')?.value(claim)).toBeNull()
  expect(spec.columns.find((c) => c.id === 'hint')?.value(claim)).toMatch(/„2026-13-01“/)
  expect(unreadableClaimText(claim)).toMatch(/nicht sagen, wann die Forderung verjährt/)
  const uncounted: TenantClaimView = { ...claim, kind: 'arrears', openCents: 0, uncounted: true }
  expect(claimRowView(uncounted).badge).toEqual({ text: 'zählt nicht mit', tone: 'neutral' })
  expect(claimPaymentFormOf(uncounted, TODAY)).toBeNull()
  expect(spec.columns.find((c) => c.id === 'open')?.value(uncounted)).toBeNull()
  expect(spec.filters?.filter((x) => x.test(uncounted))).toEqual([])
  const form = claimFormOf(claim)
  expect(form.date).toBe('')
  const checked = claimBody(form)
  expect('problems' in checked && checked.problems.map((p) => p.field)).toEqual(['date'])
})

test('Ratenvereinbarung: Grund, Wert und Weg im Fenster, kein „Zahlung erfassen“ an der Rate, das Formular lässt den Tag leer', () => {
  render(<PlanList plans={[plan()]} canCreate={false} onNew={() => {}} onEdit={() => {}} onPrint={() => {}} today={TODAY} onPay={() => {}} propertyId="p" />)
  expect(document.body.textContent).toMatch(/bei Rate 1 „2026-13-01“.*„✎ Bearbeiten“/)
  expect(document.body.textContent).not.toMatch(GARBLED)
  expect(screen.queryByRole('button', { name: /Zahlung erfassen/ })).toBeNull()
  expect(payableRate(plan(), 0, '2027-01-01')).toBe(false)
  expect(installmentFormOf(plan()).rates.map((r) => r.dueOn)).toEqual(['', '2026-04-01'])
  expect(installmentFormOf(plan({ agreedOn: BAD, agreedOnUnreadable: true })).agreedOn).toBe('')
  expect(unreadableDaysText(plan({ subject: 'claim', agreedOn: BAD, agreedOnUnreadable: true, rates: [] }))).toMatch(/^Gespeichert ist bei „Vereinbart am“ „2026-13-01“/)
  expect(unreadableDaysText(plan({ rates: [] }))).toBeNull()
})

test('eigener Termin: Wert wörtlich in Liste, Tabelle und am Schaden; das Formular fragt nach dem Tag', () => {
  const row = reminderRow(reminder, TODAY, { units: new Map(), equipment: new Map() })
  expect([row.when, row.level]).toEqual(['„2026-13-01“ ist kein Tag im Kalender, bitte neu eintragen', 'open'])
  expect(damageReminderLines([reminder])[0]?.text).toBe('Dachrinne, Tag unlesbar („2026-13-01“)')
  expect(reminderTableSpec.columns.find((c) => c.id === 'due')?.value(row)).toBeNull()
  const checked = reminderBody(reminderFormOf(reminder), false)
  expect('problems' in checked && checked.problems.map((p) => p.field)).toEqual(['dueOn'])
})

test('„Demnächst fällig“: nie abgelaufen, ohne Frist, mit gespeichertem Wert und Sprung zum Eintrag', () => {
  const base = { kind: 'unreadableDay' as const, date: TODAY, stored: BAD }
  const items: UpcomingDeadline[] = [
    { ...base, id: 'unreadableDay:claim:x', about: 'claim', tenancyId: 'a', unitName: 'EG', tenantName: 'Becker', label: 'Schaden: Tür', openCents: 13000 },
    { ...base, id: 'unreadableDay:installment:p1:0', about: 'installment', tenancyId: 'a', unitName: 'EG', tenantName: 'Becker', planId: 'p1', label: 'Mietrückstand', rate: 0, count: 2, openCents: 20000 },
    { ...base, id: 'unreadableDay:custom:r1', about: 'custom', reminderId: 'r1', title: 'Dachrinne', unitName: null, allProperties: false },
  ]
  const rows = upcomingRows({ today: TODAY, until: '2026-05-21', items })
  expect(rows.map((r) => [r.level, r.when])).toEqual(items.map(() => ['open', 'gespeichert ist „2026-13-01“, diesen Tag gibt es nicht']))
  expect(rows.map((r) => r.action.focus)).toEqual([{ kind: 'section', section: 'tenantClaims' }, { kind: 'installments', tenancyId: 'a' }, { kind: 'reminder', id: 'r1' }])
  expect(rows.map((r) => r.title)).toEqual(['Forderung, EG: Datum nicht lesbar', 'Rate 1 von 2, EG: Datum nicht lesbar', 'Dachrinne: Datum nicht lesbar'])
  expect(upcomingIntro(rows, '2026-05-21')).toMatch(/dazu Einträge, deren Datum nicht lesbar ist/)
})

test('„Offene Posten“: die Forderung zählt ohne erfundenen Tag; eine ungestundete Rate der Miete steht nicht doppelt da', () => {
  // Das Mietkonto stundet nur die lesbare Rate: 200 € stehen im Rückstand, 400 € kommen aus der Vereinbarung
  const months = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, status: 'paid', sollCents: 0, paidCents: 0, openRentCents: 0, openPrepaymentCents: 0 }))
  const row = { tenancyId: 'a', tenantName: 'Becker', unitName: 'EG', months, arrearsCents: 20000, openMonths: 1, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0 } as unknown as RentLedgerRow
  const ledger: RentLedger = { year: 2026, asOf: TODAY, rows: [row], settlementOnly: [], carriedOnly: [], totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 } }
  const view = (p: InstallmentPlanView, arrearsCents = 20000, unreadable = [claim]) => {
    const part: OpenItemsPart = {
      id: 'p', name: 'Haus', ledger: { ...ledger, rows: [{ ...row, arrearsCents }] }, openMonths: new Map(), claims: { claims: [], stale: [], unreadable }, settlements: [], plans: [p], tenancies: [{ id: 'a', start: '2020-01-01', end: null }],
      units: new Map(), rentRecorded: true, rentMissing: false, deadlineDays: null, archivedOn: null, ownedFrom: null, rentElsewhere: false,
    }
    return openItemsView([part], EMPTY_REPORT_FILTER, 'none', false, TODAY)
  }
  // Durchsicht M2: ein Mietrückstand aus einem anderen Programm ohne lesbaren Tag zählt nicht mit, der Hinweis sagt es und warum
  const uncounted: TenantClaimView = { ...claim, designation: 'forderung:f2', claimId: 'f2', kind: 'arrears', label: 'Mietrückstand: Stand', openCents: 0, uncounted: true }
  const counted = view(plan(), 20000, [uncounted])
  expect(counted.items.some((i) => i.kind === 'otherRent')).toBe(false)
  expect(counted.warnings.map((w) => w.text)).toEqual([expect.stringMatching(/^Mietrückstand: Stand, 180,00.€\. .*„2026-13-01“.*in keiner Summe.*doppelt/)])
  const items = view(plan()).items
  expect(items.reduce((a, i) => a + i.openCents, 0)).toBe(60000 + 13000)
  expect(items.filter((i) => i.kind === 'claim').map((i) => [i.dueOn, i.openCents])).toEqual([[null, 13000]])
  expect(JSON.stringify(items)).not.toMatch(GARBLED)
  // Ohne lesbares „Vereinbart am“ stundet die Vereinbarung nichts: der ganze Betrag ist Rückstand
  expect(view(plan({ agreedOn: BAD, agreedOnUnreadable: true }), 60000).items.reduce((a, i) => a + i.openCents, 0)).toBe(60000 + 13000)
})

test('Raten über einen Rückstand, der ohne lesbaren Tag nicht zählt: „nicht bestimmbar“ mit Grund und Weg, nirgends „bezahlt“', () => {
  const p = plan({ subject: 'claim', label: 'Mietrückstand: Stand', openCents: 0, undetermined: true, rates: [{ dueOn: '2026-02-01', cents: 60000, paidCents: 0, state: 'undetermined' }] })
  render(<PlanList plans={[p]} canCreate={false} onNew={() => {}} onEdit={() => {}} onPrint={() => {}} today={TODAY} onPay={() => {}} propertyId="p" />)
  expect(document.body.textContent).toMatch(/nicht bestimmbar.*Datum des Rückstands.*„Sonstige Forderungen“/)
  expect(document.body.textContent).not.toMatch(/bezahlt|Vereinbarung prüfen/)
  expect(screen.queryByRole('button', { name: /Zahlung erfassen/ })).toBeNull()
})

// #1400
test('Raten über einen Rückstand, den das Mietkonto abgelöst hat: „abgelöst“ mit Grund und Weg, nirgends „bezahlt“', () => {
  const p = plan({ subject: 'claim', label: 'Mietrückstand: Stand', openCents: 0, superseded: true, rates: [{ dueOn: '2026-02-01', cents: 60000, paidCents: 0, state: 'superseded' }] })
  render(<PlanList plans={[p]} canCreate={false} onNew={() => {}} onEdit={() => {}} onPrint={() => {}} today={TODAY} onPay={() => {}} propertyId="p" />)
  expect(document.body.textContent).toMatch(/Den Rückstand nennt jetzt das Mietkonto.*Löschen Sie die Vereinbarung/)
  expect(screen.getByText('abgelöst')).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/bezahlt|Vereinbarung prüfen/)
  expect(screen.queryByRole('button', { name: /Zahlung erfassen/ })).toBeNull()
})

test('Steuerseite: nennt nicht steuerbare Forderungen, deren Datum nicht lesbar ist, beim Namen', () => {
  expect(claimsNotTaxedText(5000, [{ tenantName: 'Becker', reason: 'Tür ersetzt', stored: BAD }])).toMatch(/„Tür ersetzt“ \(Becker, gespeichert „2026-13-01“\).*Mietkonto/)
  expect(claimsNotTaxedText(5000)).not.toMatch(/lesbar/)
})
