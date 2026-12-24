// Verjährung von Forderungen gegen den Mieter in „Demnächst fällig“ und im Kalender (#1071): das Ende nach § 548 Abs. 1
// BGB je offener Forderung, die es betreffen kann (Schaden, Schlüssel, Kleinreparatur, Sonstiges), im Fenster oder vor
// höchstens 90 Tagen abgelaufen; der Mietrückstand aus einem anderen Programm hat kein Datum. Ohne Forderung nichts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CALENDAR_RULES } from '../../shared/period.ts'
import { claimLimitation } from '../../shared/claimLimitation.ts'
import { calendarText } from '../src/calendar.ts'
import { calendarUid, upcomingDeadlines, type UpcomingInput } from '../src/upcomingDeadlines.ts'
import type { PeriodKey, TenantClaimKind, TenantClaimView, UpcomingDeadline } from '../../shared/types.ts'

const input = (claims: TenantClaimView[]): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [], costPeriods: new Set<PeriodKey>(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [], state: null, rentIncreases: [], claims,
})
const claim = (kind: TenantClaimKind, end: string | null, over: Partial<TenantClaimView> = {}): TenantClaimView => {
  const base: TenantClaimView = {
    designation: `forderung:${kind}`, tenancyId: 't1', tenantName: 'Erika Mustermann', unitName: 'EG links', kind, label: `${kind}: Brandfleck vom 01.03.2026`,
    date: '2026-03-01', amountCents: 25000, paidCents: 0, openCents: 25000, payments: [],
  }
  const c = { ...base, ...over }
  return c.openCents > 0 && !c.superseded ? { ...c, limitation: claimLimitation(kind, c.date, { end }) } : c
}
const limits = (items: readonly UpcomingDeadline[]) => items.filter((i) => i.kind === 'claimLimitation')

test('Cockpit: Ende nach § 548 BGB im Fenster von 90 Tagen, abgelaufen bis 90 Tage zurück', () => {
  const soon = upcomingDeadlines(input([claim('damage', '2026-03-31')]), '2026-08-01')
  const [item] = limits(soon.items)
  assert.ok(item && item.kind === 'claimLimitation', 'Eintrag fehlt')
  assert.equal(item.date, '2026-09-30')
  assert.equal(item.unitName, 'EG links')
  assert.equal(item.openCents, 25000)
  assert.equal(item.returnBasis, 'end')
  assert.equal(limits(upcomingDeadlines(input([claim('damage', '2026-03-31')]), '2026-06-01').items).length, 0, 'noch nicht im Fenster')
  assert.equal(limits(upcomingDeadlines(input([claim('damage', '2026-03-31')]), '2026-12-28').items).length, 1, 'abgelaufen, aber erst seit 89 Tagen')
  assert.equal(limits(upcomingDeadlines(input([claim('damage', '2026-03-31')]), '2027-01-15').items).length, 0, 'länger abgelaufen: kein Lärm')
})

test('Nur offene Forderungen mit Ende nach § 548 BGB; Kleinreparatur und Sonstiges ja, Mietrückstand nein', () => {
  const today = '2026-08-01'
  assert.equal(limits(upcomingDeadlines(input([claim('damage', '2026-03-31', { openCents: 0, paidCents: 25000 })]), today).items).length, 0, 'beglichen')
  assert.equal(limits(upcomingDeadlines(input([claim('damage', null)]), today).items).length, 0, 'Mietverhältnis läuft, Wohnung nicht zurück')
  assert.equal(limits(upcomingDeadlines(input([claim('arrears', '2026-03-31')]), today).items).length, 0)
  const either = limits(upcomingDeadlines(input([claim('other', '2026-03-31'), claim('smallRepair', '2026-03-31')]), today).items)
  assert.equal(either.length, 2)
  assert.ok(either.every((i) => i.kind === 'claimLimitation' && i.rule === 'either'))
})

test('Kalender: Titel ohne Mieter und Betrag, Mieter nur mit Namen; UID je Forderung und Tag', () => {
  const item = limits(upcomingDeadlines(input([claim('damage', '2026-03-31')]), '2026-08-01', 730).items)[0] ?? assert.fail('Eintrag fehlt')
  assert.equal(calendarUid(item, 'p1'), `p1:${item.id}:2026-09-30@mietfuchs`)
  const plain = calendarText([{ propertyId: 'p1', propertyName: 'Haus A', item }], { names: false, stamp: new Date('2026-08-01T10:00:00Z') })
  assert.match(plain, /SUMMARY:Haus A: Forderung verjährt\\, EG links/)
  assert.doesNotMatch(plain, /Mustermann|250/)
  assert.match(plain.replace(/\r\n /g, ''), /§ 548 Abs\. 1 BGB/)
  const named = calendarText([{ propertyId: 'p1', propertyName: 'Haus A', item }], { names: true, stamp: new Date('2026-08-01T10:00:00Z') })
  assert.match(named.replace(/\r\n /g, ''), /Mieter: Erika Mustermann/)
})
