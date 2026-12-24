// „Offene Posten“ (#1146): die Miete ergibt den Betrag von Mietkonto und Cockpit, jeder Posten steht genau einmal da, auch mit
// Ratenvereinbarung, und ein Guthaben mindert nichts.
import { expect, test, vi } from 'vitest'
import { ageOf, openItemsCsv, openItemsPrint, openItemsView, type OpenItemsPart } from './openItemsView'
import { arrearsOf } from './overviewExtras'
import { EMPTY_REPORT_FILTER, type GroupingId } from './reportFilter'
import type { InstallmentPlan, InstallmentPlanView, RentLedger, RentLedgerRow, RentMonth, RentStatement, SettlementClaim, TenantClaimView } from './types'

// Stand der Raten und Mietkonto rechnet hier der Server selbst. Über `importActual`, weil seine Module die Typen von Node brauchen, die
// der Client nicht hat; deshalb stehen die Formen dabei
type Status = Pick<InstallmentPlanView, 'rates' | 'paidCents' | 'openCents' | 'overdueCents'>
type Snap = { payments: readonly { date: string }[] }
type Options = { asOf: string; holidaysChecked: () => boolean }
const { planStatus, planViews, withInstallments, deferredRentOf } = await vi.importActual<{
  planStatus: (plan: Pick<InstallmentPlan, 'rates' | 'totalCents' | 'acceleration'>, paidCents: number, today: string) => Status
  planViews: (plans: readonly InstallmentPlan[], ctx: object) => InstallmentPlanView[]
  withInstallments: <C>(claims: readonly C[], plans: readonly InstallmentPlan[], today: string) => C[]
  deferredRentOf: (plans: readonly InstallmentPlan[], tenancyId: string) => object[]
}>('../../server/src/installments.ts')
const { rentLedger, rentStatement } = await vi.importActual<{ rentLedger: (s: Snap, o: Options) => RentLedger; rentStatement: (s: Snap, tenancyId: string, o: Options) => RentStatement | null }>('../../server/src/calc.ts')
const { snapshotOf } = await vi.importActual<{ snapshotOf: (stock: object, year: number) => Snap }>('../../server/src/snapshot.ts')

const TODAY = '2026-12-22'
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v).replace(/\u00a0|\u202f/g, ' ')) as T
const months = (patch: (m: number) => Partial<RentMonth> = () => ({})): RentMonth[] => Array.from({ length: 12 }, (_, i) => ({
  month: i + 1, sollCents: 100000, baseRentCents: 100000, prepaymentCents: 0, flatRateCents: 0, paidCents: 100000, status: 'paid', openPrepaymentCents: 0, openRentCents: 0, ...patch(i + 1),
}))
const row = (id: string, patch: Partial<RentLedgerRow> = {}): RentLedgerRow => ({
  tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, months: months(), sollYearCents: 1200000, baseRentYearCents: 1200000, prepaymentYearCents: 0, flatRateYearCents: 0,
  paidYearCents: 1200000, settlementYearCents: 0, balanceCents: 0, dueSollCents: 1200000, arrearsCents: 0, openMonths: 0, notDemandableCents: 0, notDemandable: [], openingBalanceCents: 0, closingBalanceCents: 0, ...patch,
})
const ledger = (rows: RentLedgerRow[], carriedOnly: RentLedger['carriedOnly'] = []): RentLedger => ({
  year: 2026, asOf: TODAY, rows, settlementOnly: [], carriedOnly, totals: { sollYearCents: 0, paidYearCents: 0, settlementYearCents: 0, openCents: 0, notDemandableCents: 0 },
})
const claim = (id: string, patch: Partial<TenantClaimView> = {}): TenantClaimView => ({
  designation: `forderung:${id}`, tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, kind: 'damage', label: 'Schaden Tür', date: '2026-12-01', amountCents: 20000, paidCents: 0, openCents: 20000, payments: [], ...patch,
} as TenantClaimView)
const settlement = (id: string, patch: Partial<SettlementClaim> = {}): SettlementClaim => ({
  key: `s-${id}`, tenancyId: id, tenantName: `Mieter ${id}`, unitName: `W ${id}`, label: 'Abrechnung 2025', tenancyEnd: null, periodTo: '2025-12-31', closedOn: '2026-09-30', sentAt: '2026-10-01',
  dueCents: 50000, openCents: 50000, payments: [], ...patch,
} as unknown as SettlementClaim)
const plan = (id: string, patch: Partial<InstallmentPlanView> = {}): InstallmentPlanView => ({
  id: `p-${id}`, tenancyId: id, subject: 'arrears', agreedOn: '2026-10-01', createdOn: '2026-10-01', totalCents: 60000, months: [], tenantName: '', unitName: '', label: 'Mietrückstand in Raten', paidCents: 0, openCents: 60000, overdueCents: 20000,
  rates: [{ dueOn: '2026-12-01', cents: 20000, paidCents: 0, state: 'overdue' }, { dueOn: '2027-01-01', cents: 20000, paidCents: 0, state: 'due' }, { dueOn: '2027-02-01', cents: 20000, paidCents: 0, state: 'due' }], ...patch,
} as unknown as InstallmentPlanView)
const part = (id: string, l: RentLedger, patch: Partial<OpenItemsPart> = {}): OpenItemsPart => ({
  id, name: `Haus ${id}`, ledger: l, openMonths: new Map(), claims: { claims: [], stale: [] }, settlements: [], plans: [], rentRecorded: true, rentMissing: false, deadlineDays: null, archivedOn: null, ownedFrom: null, rentElsewhere: false,
  tenancies: l.rows.map((r) => ({ id: r.tenancyId, start: '2020-01-01', end: null })), units: new Map(l.rows.map((r) => [r.tenancyId, { kind: 'wohnung' as const, areaM2: 50 }])), ...patch,
})
const view = (parts: OpenItemsPart[], filters: string[] = [], grouping: GroupingId = parts.length > 1 ? 'property' : 'none', today = TODAY, withItems = true) => plain(openItemsView(parts, { ...EMPTY_REPORT_FILTER, filters }, grouping, parts.length > 1, today, withItems))
const cells = (t: { rows: readonly { cells: readonly (readonly string[])[] }[] } | null | undefined) => t?.rows.map((r) => r.cells.map((c) => c[0]))

const LATE = row('a', { arrearsCents: 250000 })
const OPEN = new Map([
  ['a', [{ month: '2025-12', dueOn: '2025-12-03', openCents: 50000 }, { month: '2026-11', dueOn: '2026-11-04', openCents: 100000 }, { month: '2026-12', dueOn: '2026-12-03', openCents: 100000 }]],
  ['weg', [{ month: '2025-05', dueOn: '2025-05-05', openCents: 10000 }, { month: '2025-06', dueOn: '2025-06-04', openCents: 20000 }]],
])
const HOUSE = part('A', ledger([LATE, row('b')], [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-06-30', openCents: 30000, notDemandableCents: 0, notDemandable: [] }]), { openMonths: OPEN })

test('Alter: am Tag selbst fällig, 30 und 90 Tage gehören zur jüngeren Stufe, danach und ohne Tag', () => {
  expect(['2026-12-23', TODAY, '2026-11-22', '2026-11-21', '2026-09-23', '2026-09-22', null].map((d) => ageOf(d, TODAY))).toEqual(['notDue', 'd30', 'd30', 'd90', 'd90', 'older', 'notDue'])
})

test('die Miete ergibt je Mieter den Rückstand der Karte im Cockpit; Monate einer Stufe stehen zusammen, eine Lücke trennt', () => {
  const v = view([HOUSE])
  for (const c of arrearsOf('A', 'Haus A', HOUSE.ledger)) expect(v.items.filter((i) => i.tenancyId === c.tenancyId).reduce((a, i) => a + i.openCents, 0)).toBe(c.cents)
  expect(cells(v.blocks[0]?.items)).toEqual([
    ['Mieter a', 'Miete Dezember 2025', '03.12.2025', '384 Tage', '500,00 €'], ['Mieter a', 'Miete November 2026', '04.11.2026', '48 Tage', '1.000,00 €'], ['Mieter a', 'Miete Dezember 2026', '03.12.2026', '19 Tage', '1.000,00 €'],
    ['Weg', 'Miete Mai bis Juni 2025', 'ab 05.05.2025', 'bis zu 596 Tage', '300,00 €'],
  ])
  expect(v.total).toBe('Fällig und offen: 2.800,00 € bei 2 Mietern.')
  expect(v.items.at(-1)?.movedOut).toBe('2025-06-30')
})

test('fehlen die Monate, verschwindet der Rückstand nicht', () => {
  const v = view([part('A', ledger([LATE]))])
  expect(cells(v.blocks[0]?.items)).toEqual([['Mieter a', 'Mietrückstand, Monate nicht bekannt', '-', 'nicht bekannt', '2.500,00 €']])
})

test('Raten sind kein eigener Posten: überfälliger Teil und Rest ergeben Miete, Nachzahlung und Forderung genau einmal', () => {
  const v = view([part('A', ledger([row('a', { arrearsCents: 20000 }), row('b'), row('c')]), {
    openMonths: new Map([['a', [{ month: '2026-08', dueOn: '2026-08-05', openCents: 20000 }]]]),
    plans: [plan('a', { months: [{ month: '2026-08', cents: 60000 }] } as unknown as Partial<InstallmentPlanView>), plan('b', { subject: 'settlement' } as Partial<InstallmentPlanView>), plan('c', { subject: 'claim', overdueCents: 0, rates: [{ dueOn: '2027-01-01', cents: 40000, paidCents: 0, state: 'open' }, { dueOn: '2027-02-01', cents: 20000, paidCents: 0, state: 'open' }] } as Partial<InstallmentPlanView>)],
    settlements: [settlement('b', { openCents: 60000, dueCents: 60000, installmentPlanId: 'p-b', installmentOverdueCents: 20000 })],
    claims: { claims: [claim('c', { openCents: 60000, amountCents: 60000, installmentPlanId: 'p-c', installmentOverdueCents: 0 })], stale: [] },
  })])
  const of = (id: string) => v.items.filter((i) => i.tenancyId === id).map((i) => [i.kind, i.dueOn, i.age, i.openCents])
  const ahead = (kind: string) => [[kind, '2027-01-01', 'notDue', 20000], [kind, '2027-02-01', 'notDue', 20000]]
  expect(of('a')).toEqual([['rent', '2026-12-01', 'd30', 20000], ...ahead('rent')])
  expect(of('b')).toEqual([['settlement', '2026-12-01', 'd30', 20000], ...ahead('settlement')])
  expect(of('c')).toEqual([['claim', '2027-01-01', 'notDue', 40000], ['claim', '2027-02-01', 'notDue', 20000]])
  expect(v.items.reduce((a, i) => a + i.openCents, 0)).toBe(180000)
  expect(v.total).toBe('Fällig und offen: 400,00 € bei 2 Mietern.')
  expect(v.beside).toBe('Noch nicht fällig: 1.400,00 €.')
})

// Durchsicht #1146, M1: Jede Rate hat ihren eigenen Tag, gleich ob sie auf Miete, eine Nachzahlung oder eine Forderung geht
const SUBJECTS = ['arrears', 'settlement', 'claim'] as const
type Rate = { dueOn: string; cents: number; paidCents: number }
// `outside`: was über die Vereinbarung hinaus offen ist
const inRates = (subject: (typeof SUBJECTS)[number], rates: readonly Rate[], today: string, outside = 0): OpenItemsPart => {
  const totalCents = rates.reduce((a, r) => a + r.cents, 0)
  // Den Stand je Rate rechnet der Server
  const { rates: views, openCents: rest, overdueCents: overdue } = planStatus({ rates: rates.map(({ dueOn, cents }) => ({ dueOn, cents })), totalCents, acceleration: false }, rates.reduce((a, r) => a + r.paidCents, 0), today)
  const p = plan('a', { subject, rates: views, totalCents, openCents: rest, overdueCents: overdue, months: [{ month: '2026-05', cents: rest }], openMonths: [{ month: '2026-05', cents: rest }] } as Partial<InstallmentPlanView>)
  const linked = { openCents: rest + outside, installmentPlanId: 'p-a', installmentOverdueCents: overdue + outside }
  const due = overdue + outside
  return part('A', ledger([row('a', subject === 'arrears' ? { arrearsCents: due } : {})]), {
    plans: [p], openMonths: new Map(subject === 'arrears' && due > 0 ? [['a', [{ month: '2026-05', dueOn: '2026-05-06', openCents: due }]]] : []),
    settlements: subject === 'settlement' ? [settlement('a', linked)] : [], claims: { claims: subject === 'claim' ? [claim('a', linked)] : [], stale: [] },
  })
}
const days = (v: ReturnType<typeof view>) => v.items.map((i) => [i.dueOn, i.age, i.openCents])

test('zwei überfällige Raten: jede mit ihrem Tag und Alter, eine Teilzahlung mindert nur ihre Rate', () => {
  const rates = [{ dueOn: '2026-11-01', cents: 60000, paidCents: 40000 }, { dueOn: '2026-12-01', cents: 60000, paidCents: 0 }, { dueOn: '2027-01-01', cents: 60000, paidCents: 0 }]
  for (const subject of SUBJECTS) {
    const v = view([inRates(subject, rates, TODAY)])
    expect(days(v), subject).toEqual([['2026-11-01', 'd90', 20000], ['2026-12-01', 'd30', 60000], ['2027-01-01', 'notDue', 60000]])
    expect(v.items.map((i) => i.lines[0]), subject).toEqual(['Rate 1 von 3, zum Teil gezahlt', 'Rate 2 von 3, nicht gezahlt', 'Rate 3 von 3'])
  }
})

// § 193 BGB: Bis zum nächsten Werktag ist die Rate pünktlich, erst danach zählt das Mietkonto sie als Rückstand
const NOT_DUE = 'noch nicht fällig'
const DUE_DAYS: [string, string, [string, string][]][] = [
  ['Werktag', '2026-12-01', [['2026-11-30', NOT_DUE], ['2026-12-01', 'heute fällig'], ['2026-12-02', '1 Tag']]],
  ['Samstag', '2026-12-05', [['2026-12-04', NOT_DUE], ['2026-12-05', 'pünktlich bis 07.12.2026'], ['2026-12-06', 'pünktlich bis 07.12.2026'], ['2026-12-07', 'heute fällig'], ['2026-12-08', '3 Tage']]],
  ['Sonntag', '2026-12-06', [['2026-12-05', NOT_DUE], ['2026-12-06', 'pünktlich bis 07.12.2026'], ['2026-12-07', 'heute fällig'], ['2026-12-08', '2 Tage']]],
  ['Feiertag nur in einem Teil der Länder', '2027-01-06', [['2027-01-05', NOT_DUE], ['2027-01-06', 'pünktlich bis 07.01.2027'], ['2027-01-07', 'heute fällig'], ['2027-01-08', '2 Tage']]],
]
test.each(DUE_DAYS)('Rate am %s: fällig erst, wenn das Mietkonto sie als überfällig zählt', (_name, dueOn, expected) => {
  const rates = [{ dueOn, cents: 60000, paidCents: 0 }, { dueOn: '2027-03-01', cents: 60000, paidCents: 0 }]
  for (const subject of SUBJECTS) for (const [today, text] of expected) {
    const p = inRates(subject, rates, today)
    const v = view([p], [], 'none', today)
    const late = p.plans[0]?.overdueCents ?? 0
    expect(cells(v.blocks[0]?.items)?.map((r) => r[3]), `${subject} ${today}`).toEqual([text, NOT_DUE])
    expect(v.people.reduce((a, x) => a + (x.due ?? 0), 0), `${subject} ${today}`).toBe(late)
    expect(late > 0, today).toBe(text.endsWith('Tag') || text.endsWith('Tage'))
  }
})

test('um den Tag jeder Rate: „Fällig“ ist die Summe des Mietkontos, auch mit Teilzahlung', () => {
  // 800 € im Monat seit Oktober 2025; November und Dezember 2025 offen, vereinbart in drei Raten (Samstag, Karfreitag, Werktag)
  const deal: InstallmentPlan = {
    id: 'p', tenancyId: 't', subject: 'arrears', agreedOn: '2025-12-30', createdOn: '2025-12-30', totalCents: 160000, acceleration: false,
    months: [{ month: '2025-11', cents: 80000 }, { month: '2025-12', cents: 80000 }],
    rates: [{ dueOn: '2026-01-31', cents: 50000 }, { dueOn: '2026-04-03', cents: 50000 }, { dueOn: '2026-05-12', cents: 60000 }],
  }
  const pay = (id: string, date: string, amountCents: number, designatedMonth: string) => ({ id, tenancyId: 't', date, amountCents, kind: 'rent' as const, designatedMonth })
  const rents = ['2025-10', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05'].map((m) => pay(m, `${m}-02`, 80000, m))
  const seen = new Set<number>()
  for (const extra of [[], [pay('teil', '2026-02-10', 30000, '2025-11')]]) {
    const snap = snapshotOf({
      units: [{ id: 'a', name: 'EG', areaM2: 50, participates: true }], costItems: [], meters: [], readings: [], payments: [...rents, ...extra], closedSettlements: [],
      tenancies: [{ id: 't', unitId: 'a', tenantName: 'Mieter', persons: 1, personHistory: [], start: '2025-10-01', end: null, prepayments: [], prepaymentOverrides: {}, baseRents: [{ from: '2025-10', monthlyCents: 80000 }], deferredRent: deferredRentOf([deal], 't') }],
    }, 2026)
    for (const today of ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02', '2026-02-03', '2026-02-11', '2026-04-02', '2026-04-03', '2026-04-05', '2026-04-06', '2026-04-07', '2026-04-08', '2026-05-11', '2026-05-12', '2026-05-13', '2026-05-14', '2026-05-15', '2026-05-16']) {
      const paid = { ...snap, payments: snap.payments.filter((x) => x.date <= today) }
      const options = { asOf: today, holidaysChecked: () => true }
      const account = rentLedger(paid, options)
      const statement = rentStatement(paid, 't', options)
      const left = 160000 - extra.filter((x) => x.date <= today).reduce((a, x) => a + x.amountCents, 0)
      const plans = planViews([deal], { claims: [], today, slicesOf: () => [], openOf: () => new Map([['2025-11', left - 80000], ['2025-12', 80000]]), names: () => ({ tenantName: 'Mieter', unitName: 'EG' }) })
      const v = view([part('A', account, { plans, openMonths: new Map([['t', statement?.open ?? []]]) })], [], 'none', today)
      const arrears = arrearsOf('A', 'Haus A', account).reduce((a, r) => a + r.cents, 0)
      const sum = (late: boolean): number => v.items.filter((i) => (i.age !== 'notDue') === late).reduce((a, i) => a + i.openCents, 0)
      expect(sum(true), today).toBe(arrears)
      expect(sum(true) + sum(false), today).toBe(left)
      seen.add(arrears)
    }
  }
  expect([...seen].sort((a, b) => a - b)).toEqual([0, 20000, 50000, 70000, 100000, 130000, 160000])
})

test('gilt von einer überfälligen Rate nur ein Teil als Rückstand, zählt nur dieser Teil', () => {
  const p = inRates('arrears', [{ dueOn: '2026-12-01', cents: 60000, paidCents: 0 }, { dueOn: '2027-01-04', cents: 60000, paidCents: 0 }], TODAY)
  const less = { ...p, ledger: ledger([row('a', { arrearsCents: 45000 })]), openMonths: new Map([['a', [{ month: '2026-05', dueOn: '2026-05-06', openCents: 45000 }]]]) }
  expect(days(view([less]))).toEqual([['2026-12-01', 'd30', 45000], ['2027-01-04', 'notDue', 60000]])
})

test('wächst der Posten nach der Vereinbarung, zählt der Teil außerhalb der Raten wie an der Forderung und der Nachzahlung', () => {
  const deal = { id: 'p-a', tenancyId: 'a', subject: 'settlement', designation: 'x', agreedOn: '2026-10-01', createdOn: '2026-10-01', totalCents: 60000, acceleration: false, rates: [{ dueOn: '2027-01-04', cents: 60000 }] } as InstallmentPlan
  for (const sentAt of [null, '2026-12-20', '2026-10-01']) {
    const [c] = withInstallments([{ ...settlement('a', { openCents: 65000, sentAt }), designation: 'x' }], [deal], TODAY)
    const v = view([part('A', ledger([row('a')]), { plans: [{ ...plan('a'), ...deal, ...planStatus(deal, 0, TODAY) }], settlements: c ? [c] : [] })])
    expect(v.people[0]?.due, String(sentAt)).toBe(c?.installmentOverdueCents)
    expect(v.items.map((i) => i.openCents)).toEqual([5000, 60000])
    expect(v.items[0]?.lines.join(' ')).not.toContain('noch nicht fällig')
  }
})

test('Nachzahlung ohne Raten: am letzten Tag der Zahlungsfrist noch pünktlich, am Wochenende bis zum nächsten Werktag', () => {
  // Versandt am 01.10., 30 Tage: Samstag, 31.10.; der Montag darauf ist pünktlich
  const at = (today: string) => { const v = view([part('A', ledger([row('a')]), { settlements: [settlement('a')] })], [], 'none', today); return [cells(v.blocks[0]?.items)?.[0]?.[3], v.people[0]?.due] }
  expect(['2026-10-30', '2026-10-31', '2026-11-02', '2026-11-03'].map(at)).toEqual([[NOT_DUE, 0], ['pünktlich bis 02.11.2026', 0], ['heute fällig', 0], ['3 Tage', 50000]])
})

test('Forderung ohne Raten: ab ihrem Tag, wie im Mietkonto, wo sie sofort angemahnt werden kann', () => {
  const at = (today: string) => view([part('A', ledger([row('a')]), { claims: { claims: [claim('a', { date: '2026-12-05' })], stale: [] } })], [], 'none', today).people[0]?.due
  expect(['2026-12-05', '2026-12-06'].map(at)).toEqual([20000, 20000])
})

test('was in keiner Rate steht, behält seinen eigenen Tag', () => {
  const rates = [{ dueOn: '2027-01-01', cents: 60000, paidCents: 0 }]
  const own = { arrears: '2026-05-06', settlement: '2026-10-31', claim: '2026-12-01' }
  for (const subject of SUBJECTS) expect(view([inRates(subject, rates, TODAY, 5000)]).items.map((i) => [i.dueOn, i.openCents]), subject).toEqual([[own[subject], 5000], ['2027-01-01', 60000]])
})

test('Zufallsraten: die Zeilen ergeben den offenen Betrag, „Fällig“ den überfälligen Betrag des Servers', () => {
  let seed = 7
  const pick = (n: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
  for (let run = 0; run < 300; run++) {
    const first = pick(9)
    let paid = pick(5) * 7001
    const rates = Array.from({ length: 1 + pick(6) }, (_, i): Rate => {
      const at = first + i
      const cents = 10000 + pick(9) * 1111
      const got = Math.min(cents, paid)
      paid -= got
      return { dueOn: `${2026 + Math.floor((7 + at) / 12)}-${String(((7 + at) % 12) + 1).padStart(2, '0')}-22`, cents, paidCents: got }
    })
    const outside = pick(3) * 500
    for (const subject of SUBJECTS) {
      const p = inRates(subject, rates, TODAY, outside)
      const v = view([p])
      const sum = (list: { openCents: number }[]): number => list.reduce((a, i) => a + i.openCents, 0)
      expect(sum(v.items)).toBe(rates.reduce((a, r) => a + r.cents - r.paidCents, outside))
      expect(sum(v.items.filter((i) => i.age !== 'notDue'))).toBe((p.plans[0]?.overdueCents ?? 0) + outside)
    }
  }
})

test('Nachzahlung: fällig nach der Zahlungsfrist des Objekts, ohne Versand noch nicht; eine ersetzte Forderung zählt nicht', () => {
  const parts = (days: number | null) => [part('A', ledger([row('a'), row('b')]), { deadlineDays: days, settlements: [settlement('a'), settlement('b', { sentAt: null })], claims: { claims: [claim('b', { superseded: true })], stale: [] } })]
  expect(view(parts(null)).items.map((i) => [i.tenancyId, i.dueOn, i.age])).toEqual([['a', '2026-10-31', 'd90'], ['b', null, 'notDue']])
  expect(view(parts(14)).items[0]?.dueOn).toBe('2026-10-15')
  expect(view(parts(null)).notes.join(' ')).toContain('Bei einer Nachzahlung ist die Abrechnung nicht als versandt eingetragen')
})

test('Guthaben stehen getrennt und mindern nichts, auch beim selben Mieter', () => {
  const v = view([part('A', ledger([row('a', { closingBalanceCents: 7000 }), row('z', { closingBalanceCents: 9000 })]), {
    tenancies: [{ id: 'a', start: '2020-01-01', end: null }, { id: 'z', start: '2020-01-01', end: '2026-06-30' }],
    settlements: [settlement('a', { openCents: -8000, dueCents: -8000 })], claims: { claims: [claim('a'), claim('a', { designation: 'x', openCents: -500, paidCents: 20500 })], stale: [] },
  })])
  expect(v.total).toBe('Fällig und offen: 200,00 € bei einem Mieter.')
  // Die vorausbezahlte Miete des laufenden Vertrags (a) ist keins
  expect(v.credits.map((c) => [c.tenancyId, c.kind, c.cents]).sort()).toEqual([['a', 'claim', 500], ['a', 'settlement', 8000], ['z', 'rent', 9000]])
  expect(v.beside).toBe('Guthaben der Mieter, nicht verrechnet: 175,00 €.')
  expect(v.blocks[0]?.credits?.rows).toHaveLength(3)
})

test('„nur Miete“ ist ein Filter; was fehlt, steht mit Betrag da; nach Alter gefiltert fallen Guthaben weg und sind genannt', () => {
  const p = part('A', ledger([LATE, row('b')]), { openMonths: OPEN, claims: { claims: [claim('b')], stale: [] }, settlements: [settlement('b', { openCents: -3000, dueCents: -3000 })] })
  const rent = view([p], ['item:rent'])
  expect(rent.items.every((i) => i.kind === 'rent')).toBe(true)
  expect(rent.hidden).toBe('Nicht enthalten: 2 Posten (fällig 200,00 €, Guthaben 30,00 €).')
  const old = view([p], ['age:older'])
  expect(old.items.map((i) => i.from)).toEqual(['2025-12-01'])
  expect(old.credits).toEqual([])
  expect(old.hidden).toContain('Guthaben 30,00 €')
})

test('Summen: nach Art und Alter, je Objekt und je Mieter ergeben dasselbe; Gruppen nach Art', () => {
  const p = part('A', HOUSE.ledger, { openMonths: OPEN, claims: { claims: [claim('b'), claim('a', { designation: 'x', kind: 'arrears', label: 'Mietrückstand Mai 2024', date: '2024-05-01', openCents: 70000 })], stale: [] } })
  const v = view([p, part('B', ledger([row('n')]))])
  expect(v.perKind?.foot?.map((c) => c[0])).toEqual(['Zusammen', '1.200,00 €', '1.000,00 €', '1.500,00 €', '3.700,00 €', '-'])
  expect(cells(v.perKind)?.map((r) => [r[0], r[4]])).toEqual([['Miete', '2.800,00 €'], ['Sonstige Forderung', '200,00 €'], ['Mietrückstand aus einem anderen Programm', '700,00 €']])
  expect(cells(v.perProperty)?.map((r) => r[4])).toEqual(['3.700,00 €', '0,00 €'])
  expect(cells(v.blocks[0]?.tenants)?.map((r) => [r[0], r[4]])).toEqual([['Mieter a', '3.200,00 €'], ['Weg', '300,00 €'], ['Mieter b', '200,00 €']])
  expect(view([p], [], 'kind').blocks.map((b) => b.title)).toEqual(['Miete', 'Sonstige Forderung', 'Mietrückstand aus einem anderen Programm'])
})

test('Fälliges, dessen Eingang noch erwartet wird, und nur über die Abrechnung Einforderbares sind genannt und nicht gezählt', () => {
  const v = view([part('A', ledger([row('a', { notDemandableCents: 5000, months: months((m) => (m === 12 ? { paidCents: 40000, status: 'notDue', openRentCents: 60000, dueOn: '2026-12-20' } : {})) })]))])
  expect(v).toMatchObject({ items: [], total: 'Kein Mieter hat etwas offen, das fällig ist.' })
  expect(v.notes.join(' ')).toContain('deren Eingang aber noch erwartet wird, steht nicht in der Liste: 600,00 € bei 1 Mieter.')
  expect(v.beside).toBe('Nicht enthalten, weil nur noch über die Abrechnung einforderbar: 50,00 € Vorauszahlungen (Mieter a).')
})

test('nichts erfasst oder in einem anderen Programm: kein „nichts offen“, je Objekt ein Strich', () => {
  const away = part('A', ledger([row('a', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } })]), { rentElsewhere: true, rentRecorded: false })
  expect(view([away]).total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  expect(view([away]).notes.join(' ')).toContain('Ohne die Mieten, die Sie in einem anderen Programm einziehen.')
  const never = part('B', ledger([row('n', { arrearsCents: 1100000, paidYearCents: 0 })]), { rentRecorded: false })
  const v = view([away, never])
  expect(cells(v.perProperty)?.map((r) => r[4])).toEqual(['-', '11.000,00 €'])
  expect(v.notes.join(' ')).toContain('Noch keine Miete erfasst: Haus B.')
})

test('nur frühere Jahre erfasst: der Hinweis nennt das Jahr, solange im Bericht Miete offen steht (#1293)', () => {
  const quiet = part('A', HOUSE.ledger, { openMonths: OPEN, rentMissing: true })
  expect(view([quiet]).notes.join(' ')).toMatch(/Im Jahr 2026 ist noch keine Mietzahlung erfasst\. Als Rückstand stehen dort auch alle fälligen Mieten dieses Jahres\./)
  expect(view([quiet, part('B', ledger([row('n')]))]).notes.join(' ')).toContain('noch keine Mietzahlung erfasst: Haus A.')
  expect(view([part('A', HOUSE.ledger, { openMonths: OPEN })]).notes.join(' ')).not.toContain('keine Mietzahlung erfasst')
  // Nie eine Miete erfasst: nur der eine Satz
  const never = view([{ ...quiet, rentRecorded: false }]).notes.join(' ')
  expect(never).toContain('Noch keine Miete erfasst.')
  expect(never).not.toContain('keine Mietzahlung erfasst')
})

test('archiviert, gekauft, verkauft, verjährt: genannt, wo es zutrifft', () => {
  const v = view([{ ...HOUSE, archivedOn: '2026-05-01', ownedFrom: '2025-07-01' }, part('B', ledger([row('b')]), { archivedOn: '2025-01-01' })])
  expect(v.notes.join(' ')).toContain('Archiviert: Haus A (01.05.2026). Was noch offen ist, steht weiter hier.')
  expect(v.notes.join(' ')).toContain('Archiviert und nichts mehr offen, deshalb nicht gezeigt: Haus B (01.01.2025).')
  expect(v.notes.join(' ')).toContain('Haus A (01.07.2025)')
  expect(v.notes.join(' ')).not.toContain('verjähren')
  const old = part('C', ledger([row('a', { arrearsCents: 1000, rentTransfer: { from: '2026-12' } })]), { openMonths: new Map([['a', [{ month: '2022-05', dueOn: '2022-05-04', openCents: 1000 }]]]) })
  expect(view([old]).notes.join(' ')).toMatch(/Verkauft oder übertragen\..*verjähren drei Jahre/)
  expect(view([old]).items.flatMap((i) => i.lines).join(' ')).not.toContain('Erwerber')
})

test('archiviert und unbekannt: kein „nichts mehr offen“, wo Mietfuchs die Mieten nicht kennt', () => {
  const gone = { archivedOn: '2026-05-01', rentRecorded: false }
  const silent = ledger([row('a', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } })])
  const v = view([HOUSE, part('B', silent, { ...gone, rentElsewhere: true }), part('C', ledger([row('c')]), { ...gone, rentRecorded: true })])
  const said = v.notes.find((n) => n.startsWith('Archiviert und nichts mehr offen')) ?? ''
  expect(said).toContain('Haus C')
  expect(said).not.toContain('Haus B')
  expect(cells(v.perProperty)?.map((r) => [r[0], r[4]])).toEqual([['Haus A', '2.800,00 €'], ['Haus B', '-']])
})

// Durchsicht #1145 Teil 2, M1, und #1146, M3: „nichts offen“ und 0,00 € nur, wo Mieten erfasst sind
test('archiviert ohne erfasste Miete oder mit einem anderen Programm: genannt, auch einzeln und auf dem Blatt', () => {
  const never = part('N', ledger([row('n', { paidYearCents: 0, rentTransfer: { from: '2026-01', whole: true } })]), { archivedOn: '2025-12-31', rentRecorded: false })
  const away = part('W', ledger([row('w', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } })]), { archivedOn: '2026-06-30', rentElsewhere: true })
  const done = part('F', ledger([row('f', { rentTransfer: { from: '2025-01', whole: true } })]), { archivedOn: '2025-01-01' })
  const v = view([HOUSE, never, away, done])
  const notes = v.notes.join(' ')
  expect(notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht: Haus N.')
  expect(notes).toContain('Ohne die Mieten von Haus W, die')
  expect(notes).toContain('Archiviert und nichts mehr offen, deshalb nicht gezeigt: Haus F (01.01.2025).')
  // „Was noch offen ist, steht weiter hier“ sagt es nur, wo Mietfuchs es weiß
  expect(notes).not.toContain('steht weiter hier')
  expect(notes).toContain('Verkauft oder übertragen: Haus N, Haus F.')
  expect(cells(v.perProperty)?.map((r) => [r[0], r[4]])).toEqual([['Haus A', '2.800,00 €'], ['Haus N', '-'], ['Haus W', '-']])
  expect(view([HOUSE, never], ['usage:lager']).notes.join(' ')).not.toContain('nichts mehr offen')
  const single = view([never])
  expect(single.total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  expect(single.notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht.')
  expect(single.notes).toContain('Archiviert seit 31.12.2025.')
  expect(plain(openItemsPrint(single, [])).notes).toContain('Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht.')
})

test('nie eine Miete erfasst und kein Rückstand: weder „nichts offen“ noch 0,00 €, auch neben bekannten Objekten und unter einem Guthaben', () => {
  const never = part('O', ledger([row('o', { months: months(() => ({ status: 'notDue', paidCents: 0 })), paidYearCents: 0 })]), { rentRecorded: false, settlements: [settlement('o', { openCents: -8000, dueCents: -8000 })] })
  const v = view([never, part('B', ledger([row('b')]))])
  expect(cells(v.perProperty)).toEqual([['Haus O', '-', '-', '-', '-', '-', '80,00 €'], ['Haus B', '-', '-', '-', '0,00 €', '-', '-']])
  expect(v.perProperty?.rows[0]?.cells[0]).toContain('Mieten hier nicht bekannt')
  expect(v.perProperty?.foot?.[0]).toContain('ohne die Mieten von 1 Objekt')
  expect(v.total).toBe('Soweit Mietfuchs es weiß, hat kein Mieter etwas offen, das fällig ist.')
  expect(v.blocks[0]?.sum).toBe('Miete nicht bekannt, Guthaben 80,00 €')
  expect(JSON.stringify(openItemsPrint(v, []))).not.toContain('Fällig 0,00')
  expect(view([never]).total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  // Nach Alter gefiltert weiß es Mietfuchs ebenso wenig
  expect(view([never], ['age:older']).total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
})

test('ohne Mietverhältnis: das steht da, nicht „weiß Mietfuchs nicht“; ebenso, wenn der Filter keinen Mieter zeigt', () => {
  const empty = part('Z', ledger([]), { rentRecorded: false })
  expect(view([empty]).total).toBe('Dieses Objekt hat kein Mietverhältnis.')
  expect(view([empty]).notes).toEqual([])
  const v = view([HOUSE, empty])
  expect(v.perProperty?.rows[1]?.cells.slice(0, 5)).toEqual([['Haus Z', 'kein Mietverhältnis'], ['-'], ['-'], ['-'], ['-']])
  expect(v.perProperty?.foot?.[0]?.join(' ')).not.toContain('ohne die Mieten')
  expect(view([part('Z', ledger([]), { tenancies: [{ id: 'x', start: '2027-02-01', end: null }] })]).total).toBe('In diesem Objekt hat noch kein Mietverhältnis begonnen.')
  expect(view([HOUSE, part('B', ledger([row('b')]))], ['usage:lager']).perProperty?.rows[1]?.cells[0]).toEqual(['Haus B', 'kein Mieter in dieser Auswahl'])
  // Wer vor Jahren auszog und nichts schuldet, schuldet nichts
  expect(view([part('E', ledger([]), { tenancies: [{ id: 'x', start: '2015-01-01', end: '2019-12-31' }] })]).total).toBe('Kein Mieter hat etwas offen, das fällig ist.')
})

test('ohne einzelne Posten: je Mieter eine Zeile mit Guthaben, dieselben Summen, auch auf Blatt und in der Datei', () => {
  const p = { ...HOUSE, settlements: [settlement('b', { openCents: -3000, dueCents: -3000 })] }
  const v = view([p], [], 'none', TODAY, false)
  expect(v.total).toBe(view([p]).total)
  expect(v.blocks[0]).toMatchObject({ items: null, credits: null })
  expect(cells(v.blocks[0]?.tenants)?.map((r) => [r[0], r[4], r[6]])).toEqual([['Mieter a', '2.500,00 €', '-'], ['Weg', '300,00 €', '-'], ['Mieter b', '0,00 €', '30,00 €']])
  const sheet = plain(openItemsPrint(v, []))
  expect(sheet.sections?.map((s) => s.title)).toEqual(['Nach Art und Alter', 'Je Mieter'])
  expect(sheet.facts).toEqual([{ label: 'Umfang', value: 'nur Summen je Mieter, ohne einzelne Posten' }])
  const lines = plain(openItemsCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Mieter;Wohnung;Ausgezogen am;Bis 30 Tage (EUR);31 bis 90 Tage (EUR);Über 90 Tage (EUR);Fällig zusammen (EUR);Noch nicht fällig (EUR);Guthaben des Mieters (EUR)')
  expect(lines).toHaveLength(4)
  expect(lines[1]).toBe('Mieter a;W a;;1000,00;1000,00;500,00;2500,00;;')
})

test('Kleinigkeiten: Tausenderpunkt bei den Tagen, Ende der Zahlungsfrist, Alter ab dem Stand, Art „Abrechnung“, Hinweise ohne „., “', () => {
  const v = view([part('A', ledger([row('a')]), { settlements: [settlement('a')], claims: { claims: [claim('a', { kind: 'arrears', label: 'Mietrückstand', date: '2023-11-06' })], stale: [] } })])
  const rows = v.blocks[0]?.items?.rows.map((r) => r.cells) ?? []
  expect(rows[0]?.[3]?.[0]).toBe('1.142 Tage')
  expect(rows[0]?.[3]?.[1]).toBe('ab dem Tag des Stands, die Mieten können älter sein')
  expect(rows[1]?.[2]).toEqual(['31.10.2026', 'Ende der Zahlungsfrist'])
  expect(cells(v.perKind)?.map((r) => r[0])).toContain('Abrechnung')
  expect(openItemsCsv(v)).not.toContain('., ')
})

test('viele Objekte: die Sätze bleiben kurz', () => {
  const v = view(Array.from({ length: 25 }, (_, i) => ({ ...HOUSE, id: String(i), name: `Haus ${i}`, archivedOn: '2026-05-01', ownedFrom: '2026-12-01', rentElsewhere: true, rentRecorded: false })))
  for (const n of v.notes) expect(n.length, n).toBeLessThan(480)
})

test('Datei: je Posten eine Zeile, Guthaben in eigener Spalte; das Blatt hat dieselben Zellen', () => {
  const v = view([{ ...HOUSE, settlements: [settlement('b', { openCents: -3000, dueCents: -3000 })] }])
  const lines = plain(openItemsCsv(v)).replace('\ufeff', '').trimEnd().split('\r\n')
  expect(lines[0]).toBe('Mieter;Wohnung;Ausgezogen am;Art;Wofür;Fällig am;Alter;Offen (EUR);Guthaben des Mieters (EUR);Hinweis')
  expect(lines[1]).toMatch(/^Mieter a;W a;;Miete;Miete Dezember 2025;[^;]+;über 90 Tage fällig;500,00;;/)
  expect(lines.at(-1)).toMatch(/^Mieter b;W b;;Abrechnung;Abrechnung 2025;;;;30,00;/)
  expect(lines).toHaveLength(6)
  const sheet = plain(openItemsPrint(v, []))
  expect(sheet.sections?.find((s) => s.title === 'Offene Posten')?.groups[0]?.rows).toEqual(v.blocks[0]?.items?.rows.map((r) => r.cells.map((c) => c.join('\n'))))
  expect(sheet.total).toContain('Fällig und offen: 2.800,00 € bei 2 Mietern.')
})

// #1184: vor dem Jahr ausgezogen, der ganze Rückstand in Raten, noch keine überfällig: Das Mietkonto nennt ihn nicht mehr
// (`carriedOnly` führt nur Fälliges), die Vereinbarung schon.
test('Raten eines Ausgezogenen ohne Zeile im Mietkonto stehen als „noch nicht fällig“ da, auch bei archiviertem Objekt', () => {
  const later = plan('weg', {
    tenantName: 'Weg', unitName: 'OG', agreedOn: '2026-12-10', openCents: 40000, overdueCents: 0, totalCents: 40000,
    rates: [{ dueOn: '2027-01-15', cents: 20000, paidCents: 0, state: 'open' }, { dueOn: '2027-02-15', cents: 20000, paidCents: 0, state: 'open' }],
  })
  const house = (patch: Partial<OpenItemsPart> = {}) => part('A', ledger([]), { plans: [later], tenancies: [{ id: 'weg', start: '2020-01-01', end: '2025-11-30' }], ...patch })
  const v = view([house()])
  expect(v.empty).toBe(false)
  expect(v.items.map((i) => [i.tenantName, i.unitName, i.movedOut, i.dueOn, i.openCents, i.age])).toEqual([
    ['Weg', 'OG', '2025-11-30', '2027-01-15', 20000, 'notDue'], ['Weg', 'OG', '2025-11-30', '2027-02-15', 20000, 'notDue'],
  ])
  const several = view([house({ archivedOn: '2026-06-30' }), part('B', ledger([row('b')]))])
  expect(several.items).toHaveLength(2)
  expect(several.notes.join(' ')).not.toContain('nichts mehr offen')
  // Beglichen: nichts mehr da
  expect(view([house({ plans: [{ ...later, openCents: 0, paidCents: 40000 }] })]).items).toEqual([])
})

// #1185: Der Teil einer Rate auf Monaten, die das Mietkonto nicht mehr führt, ist kein offener Posten.
test('Raten über nicht mehr geführte Monate: nur der offene Teil steht da, an seiner Rate', () => {
  const sold = plan('weg', {
    tenantName: 'Weg', unitName: 'OG', agreedOn: '2026-12-10', openCents: 50000, overdueCents: 0, totalCents: 100000, untracked: [{ reason: 'acquirer', from: '2026-11', cents: 50000 }],
    rates: [{ dueOn: '2027-01-15', cents: 30000, paidCents: 0, state: 'open' }, { dueOn: '2027-02-15', cents: 35000, paidCents: 0, untrackedCents: 15000, state: 'open' }, { dueOn: '2027-03-15', cents: 35000, paidCents: 0, untrackedCents: 35000, state: 'untracked' }],
  })
  const v = view([part('A', ledger([]), { plans: [sold], tenancies: [{ id: 'weg', start: '2020-01-01', end: '2025-11-30' }] })])
  expect(v.items.map((i) => [i.dueOn, i.openCents])).toEqual([['2027-01-15', 30000], ['2027-02-15', 20000]])
})

// #1288: Wer in einem früheren Jahr auszog, hat im Mietkonto von heute keine Zeile
test('zu viel gezahlte Miete aus einem früheren Jahr: Guthaben mit Herkunftsjahr, auf dem Blatt und in der Datei, nichts verrechnet', () => {
  const l: RentLedger = { ...ledger([row('b')]), creditOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-04-30', creditCents: 59000, years: [2025] }] }
  const v = view([part('A', l, { tenancies: [{ id: 'b', start: '2020-01-01', end: null }, { id: 'weg', start: '2025-01-01', end: '2025-04-30' }] })])
  expect(v.credits).toMatchObject([{ tenancyId: 'weg', kind: 'rent', cents: 59000, movedOut: '2025-04-30', label: 'Mehr Miete gezahlt als bis zum Mietende vereinbart', lines: ['aus dem Jahr 2025'] }])
  expect([v.items, v.total, v.beside]).toEqual([[], 'Kein Mieter hat etwas offen, das fällig ist.', 'Guthaben der Mieter, nicht verrechnet: 590,00 €.'])
  expect(openItemsCsv(v)).toContain('aus dem Jahr 2025')
  expect(JSON.stringify(openItemsPrint(v, []))).toContain('aus dem Jahr 2025')
})

test('Guthaben eines früheren Mieters sagt nichts über die Mieten in einem anderen Programm (Durchsicht zu #1288)', () => {
  const away = row('b', { months: months(() => ({ status: 'notRecorded', paidCents: 0 })), paidYearCents: 0, rentElsewhere: { from: null, sollCents: 1200000 } })
  const l: RentLedger = { ...ledger([away]), creditOnly: [{ tenancyId: 'weg', tenantName: 'Weg', unitName: 'OG', end: '2025-04-30', creditCents: 59000, years: [2025] }] }
  const p = part('A', l, { rentElsewhere: true, tenancies: [{ id: 'b', start: '2020-01-01', end: null }, { id: 'weg', start: '2025-01-01', end: '2025-04-30' }] })
  expect(view([p]).total).toBe('Ob Miete offen ist, weiß Mietfuchs hier nicht.')
  expect(view([p]).credits).toHaveLength(1)
})
test('im Jahr ausgezogen, ohne eingetragene Kaltmiete: kein Guthaben (Durchsicht zu #1288)', () => {
  const p = (more: object) => part('A', ledger([row('a', { closingBalanceCents: 1200000, ...more })]), { tenancies: [{ id: 'a', start: '2020-01-01', end: '2026-06-30' }] })
  expect(view([p({})]).credits).toHaveLength(1)
  expect(view([p({ rentUnknown: true })]).credits).toEqual([])
})

// #1289
test('eine Rate, die sich ohne Zahlung zum Teil erledigt hat, heißt nicht „zum Teil gezahlt“', () => {
  const p = plan('a', { paidCents: 5000, explainedCents: 0, openCents: 55000, overdueCents: 15000, rates: [{ dueOn: '2026-12-01', cents: 20000, paidCents: 5000, state: 'overdue' }, { dueOn: '2027-01-01', cents: 40000, paidCents: 0, state: 'open' }] })
  const lines = (x: InstallmentPlanView) => view([part('A', ledger([row('a', { arrearsCents: 15000 })]), { plans: [x] })]).items.map((i) => i.lines[0])
  expect(lines(p)[0]).toBe('Rate 1 von 2, zum Teil erledigt')
  expect(lines({ ...p, explainedCents: 5000 })[0]).toBe('Rate 1 von 2, zum Teil gezahlt')
})

test('#1297: Möglicher Mehrbetrag als Hinweis auf Schirm, Blatt und in der Datei, in keiner Summe', () => {
  const gap = { from: '2024-01', to: '2024-12', possiblyMoreCents: 720000 }
  const text = 'Es können etwa 7.200,00 € mehr offen sein, weil für 2024 keine Kaltmiete eingetragen ist.'
  const gaps: RentLedger['rentGaps'] = [{ ...gap, tenancyId: 'a', tenantName: 'Mieter a', unitName: 'W a', end: null }, { ...gap, tenancyId: 'b', tenantName: 'Mieter b', unitName: 'W b', end: null }]
  const house = { ...HOUSE, ledger: { ...HOUSE.ledger, rentGaps: gaps } }
  const [without, v] = [view([HOUSE]), view([house])]
  expect([v.total, v.people, v.items.length]).toEqual([without.total, without.people, without.items.length])
  // Mieter a trägt ihn am Posten, Mieter b ohne Posten als Satz
  expect(v.items.filter((i) => i.lines.some((x) => x.includes(text))).map((i) => i.tenancyId)).toContain('a')
  expect(v.warnings.map((x) => [x.who, x.text.startsWith(text)])).toEqual([['Mieter b, W b', true]])
  expect(v.notes.join(' ')).not.toContain('Kaltmiete')
  const csv = plain(openItemsCsv(v))
  expect(csv.split('\r\n').filter((x) => x.includes(text)).map((x) => /Mieter [ab]/.exec(x)?.[0])).toEqual(expect.arrayContaining(['Mieter a', 'Mieter b']))
  // Nur ein möglicher Rückstand: Die Liste ist nicht „leer“ und sagt nicht, alles sei gezahlt
  const only = view([part('A', { ...ledger([row('b')]), rentGaps: gaps.slice(1) })])
  expect([only.empty, only.items]).toEqual([false, []])
  expect(JSON.stringify(only)).toContain('es kann aber mehr offen sein')
  // Kurzfassung: beide als Satz; nur Forderungen gewählt: keiner
  expect(view([house], [], 'none', TODAY, false).warnings).toHaveLength(2)
  expect(view([house], ['item:claim']).warnings).toEqual([])
})
