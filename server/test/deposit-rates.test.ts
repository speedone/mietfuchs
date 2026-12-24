// Kaution in drei Raten (#1036, § 551 Abs. 2 BGB): Fälligkeiten aus dem Mietverhältnis, Stand aus den Kautionsbuchungen,
// Hinweis nach § 569 Abs. 2a BGB. Dazu die Einträge in „Demnächst fällig“ und im Kalender.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { depositRates, type DepositRatesTenancy } from '../../shared/depositRates.ts'
import { CALENDAR_RULES } from '../../shared/period.ts'
import type { DepositEntry, PeriodKey } from '../../shared/types.ts'
import { calendarText } from '../src/calendar.ts'
import { calendarUid, upcomingDeadlines, type UpcomingInput } from '../src/upcomingDeadlines.ts'

const tenancy = (over: Partial<DepositRatesTenancy> = {}): DepositRatesTenancy => ({
  start: '2026-03-01', end: null, depositCents: 240000, baseRents: [{ from: '2026-03', monthlyCents: 80000 }], ...over,
})
let n = 0
const received = (date: string, amountCents: number): DepositEntry => ({ id: `d${++n}`, tenancyId: 't1', date, kind: 'received', amountCents })
const at = (today: string, entries: DepositEntry[] = [], over: Partial<DepositRatesTenancy> = {}) => depositRates(tenancy(over), entries, null, 'NW', today)
const due = (over: Partial<DepositRatesTenancy>) => at('2026-01-02', [], over)?.rates.map((r) => r.dueOn)

test('Fälligkeit: Mietbeginn auf den nächsten Werktag, dann mit den Mieten der beiden Folgemonate', () => {
  // 01.03.2026 ist ein Sonntag; der dritte Werktag ohne Samstag im April ist der 07.04. (Karfreitag 03.04., Ostermontag 06.04.).
  assert.deepEqual(due({}), ['2026-03-02', '2026-04-07', '2026-05-06'])
  // Fester Tag im Vertrag
  assert.deepEqual(due({ rentDue: 'dayOfMonth', rentDueDay: 15 }), ['2026-03-02', '2026-04-15', '2026-05-15'])
  // Miete nach Ablauf: die erste Miete nach dem Beginn ist die des ersten Monats, fällig am Ersten des Folgemonats
  assert.deepEqual(due({ rentDue: 'inArrears' }), ['2026-03-02', '2026-04-01', '2026-05-04'])
  // Einzug am Monatsletzten: nie zwei Raten am selben Tag
  assert.deepEqual(due({ start: '2026-03-31' }), ['2026-03-31', '2026-04-07', '2026-05-06'])
  // § 193 BGB schiebt die erste Rate auf den Tag der nächsten Miete: Die übrigen folgen einen Monat später
  assert.deepEqual(due({ start: '2026-05-30', rentDue: 'dayOfMonth', rentDueDay: 1 }), ['2026-06-01', '2026-07-01', '2026-08-03'])
  assert.deepEqual(due({ start: '2026-01-31', rentDue: 'inArrears' }), ['2026-02-02', '2026-03-02', '2026-04-01'])
  // Ein kurzes Mietverhältnis hat im Folgemonat keinen Tag; die Raten bleiben
  assert.equal(due({ end: '2026-03-20' })?.length, 3)
})

test('Drei gleiche Raten, der Rest-Cent auf der letzten; Gezahltes der Reihe nach', () => {
  const r = at('2026-03-05', [received('2026-03-02', 100000)], { depositCents: 240001 }) ?? assert.fail('keine Raten')
  assert.deepEqual(r.rates.map((x) => x.cents), [80000, 80000, 80001])
  assert.deepEqual(r.rates.map((x) => [x.paidCents, x.state]), [[80000, 'paid'], [20000, 'partial'], [0, 'open']])
  assert.equal(r.openCents, 140001)
  assert.equal(r.overdueCents, 0)
})

test('Überfällig erst nach dem erwarteten Eingang; ab zwei Monatsmieten der Hinweis zur Kündigung', () => {
  // Fällig am 02.03., erwartet bis zum vierten Bankgeschäftstag danach: 06.03.
  assert.equal(at('2026-03-06')?.overdueCents, 0)
  assert.equal(at('2026-03-07')?.overdueCents, 80000)
  assert.equal(at('2026-03-07')?.termination, false)
  assert.equal(at('2026-04-30')?.overdueCents, 160000)
  assert.equal(at('2026-04-30')?.termination, true)
  assert.equal(at('2026-04-30', [received('2026-03-02', 1)])?.termination, false)
  // Vertrag vor dem 01.05.2013 (Art. 229 § 29 Abs. 2 EGBGB) und ohne bekannte Miete: kein Hinweis
  assert.equal(at('2026-04-30', [], { contractDate: '2013-04-30' })?.termination, false)
  assert.equal(at('2026-04-30', [], { contractDate: '2013-05-01' })?.termination, true)
  assert.equal(at('2026-04-30', [], { baseRents: [] })?.termination, false)
})

test('Keine Raten: alles da, ausgezogen, Sparbuch oder Bürgschaft, kein Wohnraum, Stand laut Stammdaten, altes Mietverhältnis ohne Buchung', () => {
  assert.equal(at('2026-04-01', [received('2026-03-02', 240000)]), null)
  assert.equal(at('2026-04-01', [], { end: '2026-03-31' }), null)
  assert.equal(at('2026-04-01', [], { depositForm: 'pledged' }), null)
  assert.equal(at('2026-04-01', [], { depositForm: 'guarantee' }), null)
  assert.equal(depositRates(tenancy(), [], 'gewerbe', 'NW', '2026-04-01'), null)
  assert.equal(at('2026-04-01', [], { depositStatus: 'erhalten' }), null)
  assert.equal(at('2026-04-01', [], { depositStatus: 'teilweise' }), null)
  assert.equal(at('2026-04-01', [], { depositCents: undefined }), null)
  assert.notEqual(at('2026-09-01'), null)
  assert.equal(at('2026-09-02'), null)
  // Mit einer Buchung führt er die Kaution hier: Dann bleibt die offene Rate stehen
  assert.equal(at('2027-06-01', [received('2026-03-02', 160000)])?.overdueCents, 80000)
  // Nur Zinsen gebucht: kein Eingang, der Stand aus den Stammdaten zählt
  const interest: DepositEntry = { id: 'z', tenancyId: 't1', date: '2026-04-01', kind: 'interest', amountCents: 500 }
  assert.equal(at('2026-05-01', [interest], { depositStatus: 'erhalten' }), null)
  assert.equal(at('2027-05-01', [interest]), null)
  // Eine Verrechnung öffnet keine bezahlte Rate
  const applied: DepositEntry = { id: 'a', tenancyId: 't1', date: '2026-05-01', kind: 'applied', purpose: 'damage', amountCents: 50000 }
  assert.equal(at('2026-06-01', [received('2026-03-02', 240000), applied]), null)
})

test('Invariante: Raten ergeben die Kaution, Gezahltes und Offenes gehen auf, Fälligkeiten steigen streng', () => {
  let seed = 7
  const rnd = (k: number): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k }
  const pad = (v: number): string => String(v).padStart(2, '0')
  for (let i = 0; i < 400; i++) {
    const start = `${2001 + rnd(28)}-${pad(1 + rnd(12))}-${pad(1 + rnd(28) + (i % 4 === 0 ? 3 : 0))}`
    if (new Date(`${start}T00:00:00Z`).toISOString().slice(0, 10) !== start) continue
    const depositCents = 3 + rnd(500000)
    const paid = rnd(depositCents)
    const t = tenancy({ start, depositCents, rentDue: (['startWorkday', 'dayOfMonth', 'inArrears'] as const)[rnd(3)], rentDueDay: 1 + rnd(31), baseRents: [{ from: start.slice(0, 7), monthlyCents: 1 + rnd(150000) }] })
    const today = `${Number(start.slice(0, 4)) + rnd(2)}-${pad(1 + rnd(12))}-15`
    const r = depositRates(t, paid > 0 ? [received(start, paid)] : [], null, rnd(2) ? 'BY' : null, today)
    if (r === null) { assert.equal(paid, 0, start); continue }
    assert.equal(r.rates.reduce((a, x) => a + x.cents, 0), depositCents)
    assert.equal(r.rates.reduce((a, x) => a + x.paidCents, 0), paid)
    assert.equal(r.openCents, depositCents - paid)
    assert.ok(r.overdueCents <= r.openCents)
    assert.ok(r.rates.every((x, k) => k === 0 || x.dueOn > (r.rates[k - 1]?.dueOn ?? '')), JSON.stringify([t, r.rates]))
  }
})

// ---------- „Demnächst fällig“ und Kalender ----------
const input = (over: Partial<UpcomingInput> = {}): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [{ ...tenancy(), id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', baseRents: [{ from: '2026-03', monthlyCents: 80000 }], prepayments: [], prepaymentOverrides: {} }],
  costPeriods: new Set<PeriodKey>(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [{ id: 'u1', name: 'EG links', areaM2: 60 }], state: 'NW', rentIncreases: [], ...over,
})
const rateItems = (over: Partial<UpcomingInput>, today: string) => upcomingDeadlines(input(over), today).items.flatMap((i) => (i.kind === 'depositRate' ? [i] : []))

test('Cockpit: offene Raten der Kaution mit Rest, überfällige zuerst; bezahlte, Gewerbe und nach dem Verkauf fällige nicht', () => {
  const items = rateItems({ deposits: [received('2026-03-02', 100000)] }, '2026-04-20')
  assert.deepEqual(items.map((i) => [i.date, i.rate, i.count, i.openCents, i.termination]), [['2026-04-07', 1, 3, 60000, undefined], ['2026-05-06', 2, 3, 80000, undefined]])
  assert.equal(items[0]?.expectedBy, '2026-04-13')
  assert.ok(rateItems({}, '2026-04-20').every((i) => i.termination === true))
  assert.deepEqual(rateItems({ units: [{ id: 'u1', name: 'Laden', areaM2: 60, kind: 'gewerbe' }] }, '2026-04-20'), [])
  assert.deepEqual(rateItems({ archivedOn: '2026-04-30' }, '2026-04-20').map((i) => i.rate), [0, 1])
  assert.deepEqual(rateItems({ archivedOn: '2026-04-30' }, '2026-05-02'), [], 'nach dem Übergang steht der Anspruch dem Erwerber zu')
})

test('Kalender: Rate der Kaution ohne Betrag und ohne Mieter im Titel', () => {
  const items = rateItems({}, '2026-02-20')
  const text = calendarText(items.map((item) => ({ propertyId: 'p1', propertyName: 'Haus A', item })), { names: false, stamp: new Date('2026-02-20T10:00:00Z') })
  assert.match(text, /SUMMARY:Haus A: Kaution: Rate 1 von 3 fällig\\, EG links/)
  assert.doesNotMatch(text, /Mustermann|800,00/)
  assert.equal(new Set(items.map((i) => calendarUid(i, 'p1'))).size, 3)
})
