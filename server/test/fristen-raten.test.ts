// Raten einer Ratenvereinbarung in „Demnächst fällig“ und im Kalender (#1036): je Rate mit offenem Betrag, überfällig oder
// im Fenster; bezahlte Raten nicht. Im Kalender ohne Betrag und ohne Mieter im Titel, UID mit Vereinbarung, Rate und Tag.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CALENDAR_RULES } from '../../shared/period.ts'
import { calendarText } from '../src/calendar.ts'
import { calendarUid, upcomingDeadlines, type UpcomingInput } from '../src/upcomingDeadlines.ts'
import type { InstallmentPlanView, InstallmentRateView, PeriodKey, UpcomingDeadline } from '../../shared/types.ts'

const input = (installments: InstallmentPlanView[]): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [], costPeriods: new Set<PeriodKey>(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [], state: null, rentIncreases: [], installments,
})
const rate = (dueOn: string, cents: number, paidCents: number, state: InstallmentRateView['state']): InstallmentRateView => ({ dueOn, cents, paidCents, state })
const plan = (rates: InstallmentRateView[], over: Partial<InstallmentPlanView> = {}): InstallmentPlanView => {
  const totalCents = rates.reduce((a, r) => a + r.cents, 0)
  const paidCents = rates.reduce((a, r) => a + r.paidCents, 0)
  return {
    id: 'plan1', tenancyId: 't1', subject: 'settlement', designation: '2025', agreedOn: '2026-01-10', createdOn: '2026-01-10', totalCents, rates,
    acceleration: false, tenantName: 'Erika Mustermann', unitName: 'EG links', label: 'Nachzahlung aus der Abrechnung 2025',
    paidCents, openCents: totalCents - paidCents, overdueCents: rates.filter((r) => r.state === 'overdue').reduce((a, r) => a + r.cents - r.paidCents, 0), ...over,
  }
}
const rates = (items: readonly UpcomingDeadline[]) => items.filter((i) => i.kind === 'installment')

test('Cockpit: jede Rate mit offenem Betrag, überfällig oder im Fenster; bezahlte nicht', () => {
  const p = plan([
    rate('2026-02-15', 30000, 30000, 'paid'),
    rate('2026-03-15', 30000, 10000, 'overdue'),
    rate('2026-04-15', 30000, 0, 'open'),
    rate('2026-09-15', 30000, 0, 'open'),
  ])
  const items = rates(upcomingDeadlines(input([p]), '2026-03-20').items)
  assert.deepEqual(items.map((i) => i.date), ['2026-03-15', '2026-04-15'])
  const [overdue, next] = items
  assert.ok(overdue && overdue.kind === 'installment' && next && next.kind === 'installment', 'Einträge fehlen')
  assert.equal(overdue.openCents, 20000)
  assert.equal(overdue.rate, 1)
  assert.equal(overdue.count, 4)
  assert.equal(overdue.planId, 'plan1')
  assert.equal(overdue.label, 'Nachzahlung aus der Abrechnung 2025')
  assert.equal(next.openCents, 30000)
  assert.equal(next.unitName, 'EG links')
  // Ohne Vereinbarung nichts
  assert.equal(rates(upcomingDeadlines(input([]), '2026-03-20').items).length, 0)
})

test('Überfällige Rate bleibt stehen, bis sie bezahlt ist; auch nach dem Übergang eines archivierten Objekts', () => {
  const p = plan([rate('2025-06-15', 30000, 0, 'overdue')])
  assert.equal(rates(upcomingDeadlines(input([p]), '2026-03-20').items).length, 1)
  assert.equal(rates(upcomingDeadlines({ ...input([p]), archivedOn: '2025-01-01' }, '2026-03-20').items).length, 1)
})

test('Kalender: Titel ohne Mieter und Betrag, Mieter und Vereinbarung nur mit Namen; UID je Vereinbarung, Rate und Tag', () => {
  const p = plan([rate('2026-04-15', 30000, 0, 'open'), rate('2027-06-15', 45000, 0, 'open')])
  const items = rates(upcomingDeadlines(input([p]), '2026-03-20', 730).items)
  assert.equal(items.length, 2, 'im Fenster der Kalenderdatei auch die spätere Rate')
  const item = items[0] ?? assert.fail('Eintrag fehlt')
  assert.equal(calendarUid(item, 'p1'), 'p1:installment:plan1:0:2026-04-15@mietfuchs')
  const plain = calendarText(items.map((i) => ({ propertyId: 'p1', propertyName: 'Haus A', item: i })), { names: false, stamp: new Date('2026-03-20T10:00:00Z') })
  assert.match(plain, /SUMMARY:Haus A: Rate 1 von 2 fällig\\, EG links/)
  assert.doesNotMatch(plain, /Mustermann|300|450|Nachzahlung/)
  const named = calendarText([{ propertyId: 'p1', propertyName: 'Haus A', item }], { names: true, stamp: new Date('2026-03-20T10:00:00Z') }).replace(/\r\n /g, '')
  assert.match(named, /Mieter: Erika Mustermann/)
  assert.match(named, /Vereinbarung: Nachzahlung aus der Abrechnung 2025/)
})

test('Durchsicht S1/S3: Verfallklausel (lapsedOn) und zu prüfende Vereinbarung (capped) gehen mit an jede Rate', () => {
  const lapsed = plan([rate('2026-02-15', 30000, 0, 'overdue'), rate('2026-04-15', 30000, 0, 'open')], { acceleration: true, lapsedOn: '2026-02-15' })
  const items = rates(upcomingDeadlines(input([lapsed]), '2026-03-20').items)
  assert.deepEqual(items.map((i) => (i.kind === 'installment' ? i.lapsedOn : null)), ['2026-02-15', '2026-02-15'])
  const plain = rates(upcomingDeadlines(input([plan([rate('2026-04-15', 30000, 0, 'open')])]), '2026-03-20').items)
  assert.equal(plain[0]?.kind === 'installment' ? plain[0].lapsedOn : 'x', undefined)
  assert.equal(plain[0]?.kind === 'installment' ? plain[0].capped : 'x', undefined)
  const capped = rates(upcomingDeadlines(input([plan([rate('2026-04-15', 30000, 0, 'open')], { capped: true })]), '2026-03-20').items)
  assert.equal(capped[0]?.kind === 'installment' ? capped[0].capped : undefined, true)
})
