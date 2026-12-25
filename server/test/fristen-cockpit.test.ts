// „Demnächst fällig“ im Cockpit (#190): Einwendungsfrist im Register und die reine Liste `upcomingDeadlines`.
// Jedes „heute“ ist hineingereicht; kein Test hängt am Tag, an dem er läuft.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { objectionDeadline, settlementDeadline, CALENDAR_RULES, parsePeriodKey, periodOfKey } from '../../shared/period.ts'
import { valueAt } from '../../shared/law/register.ts'
import { shiftMonths } from '../../shared/time/month.ts'
import { bgbObjectionMonths } from '../../shared/law/bgb-betrkv.ts'
import { practiceObjectionEndOfMonth } from '../../shared/law/practice.ts'
import { GLOSSARY } from '../../shared/glossary.ts'
import { GUIDES } from '../../shared/guides.ts'
import { calendarUid, upcomingDeadlines, UPCOMING_HORIZON_DAYS, type UpcomingInput, type UpcomingMeter, type UpcomingTenancy } from '../src/upcomingDeadlines.ts'
import type { DepositEntry, PeriodKey, PeriodRules, UpcomingDeadline } from '../../shared/types.ts'
import { explained } from '../testing/glossaryText.ts'

const tenancy = (over: Partial<UpcomingTenancy> = {}): UpcomingTenancy => ({
  id: 't1', unitId: 'u1', tenantName: 'Erika Mustermann', start: '2020-01-01', end: null, baseRents: [], prepayments: [], prepaymentOverrides: {}, ...over,
})
const meter = (over: Partial<UpcomingMeter> = {}): UpcomingMeter => ({
  id: 'm1', name: 'Kaltwasser EG', type: 'kaltwasser', calibratedUntil: null, ...over,
})
const input = (over: Partial<UpcomingInput> = {}): UpcomingInput => ({
  rules: CALENDAR_RULES, tenancies: [tenancy()], costPeriods: new Set<PeriodKey>(), costItems: [], booksFuel: () => false, closed: [], meters: [], readings: [], deposits: [], units: [], state: null, rentIncreases: [], ...over,
})
const kinds = (items: readonly UpcomingDeadline[], kind: UpcomingDeadline['kind']) => items.filter((i) => i.kind === kind)
const key = (text: string): PeriodKey => parsePeriodKey(text) ?? assert.fail(`kein Zeitraum: ${text}`)

// ---------- Register und Einwendungsfrist ----------

test('Register: Einwendungsfrist 12 Monate (§ 556 Abs. 3 Satz 5 BGB) und Ende am Monatsletzten als Auslegung', () => {
  assert.equal(valueAt(bgbObjectionMonths, '2026-03-15'), 12)
  assert.equal(bgbObjectionMonths.norm, '§ 556 Abs. 3 Satz 5 BGB')
  assert.equal(bgbObjectionMonths.versions[0]?.source.checked, 'checked')
  assert.equal(valueAt(practiceObjectionEndOfMonth, '2026-03-15'), true)
  assert.equal(practiceObjectionEndOfMonth.versions[0]?.source.rank, 'interpretation')
})

test('Einwendungsfrist: Monatsletzter des zwölften Monats nach dem Versand, auch am 31.01. und 29.02.', () => {
  assert.equal(objectionDeadline('2025-03-15'), '2026-03-31')
  assert.equal(objectionDeadline('2025-01-31'), '2026-01-31')
  assert.equal(objectionDeadline('2024-02-29'), '2025-02-28')
  assert.equal(objectionDeadline('2025-11-30'), '2026-11-30')
  assert.equal(objectionDeadline('2025-12-01'), '2026-12-31')
})

test('Einwendungsfrist: nie vor dem Tag gleicher Zahl nach § 188 BGB, stets im selben Monat (Invariante über zwei Jahre)', () => {
  for (let d = Date.UTC(2023, 0, 1); d <= Date.UTC(2024, 11, 31); d += 86400000) {
    const sent = new Date(d).toISOString().slice(0, 10)
    const sameDay = shiftMonths(sent, 12)
    const end = objectionDeadline(sent)
    assert.ok(end >= sameDay, `${sent}: ${end} vor ${sameDay}`)
    assert.equal(end.slice(0, 7), sameDay.slice(0, 7), sent)
  }
})

// ---------- Abrechnungsfrist ----------

test('Abrechnungsfrist: offener Zeitraum 2025 mit der Frist des Servers, im Fenster von 90 Tagen', () => {
  const p = periodOfKey(CALENDAR_RULES, key('2025-01'))
  if (!p) return assert.fail('Zeitraum fehlt')
  const list = upcomingDeadlines(input(), '2026-11-20')
  assert.deepEqual(kinds(list.items, 'settlement'), [
    { kind: 'settlement', id: 'settlement:2025-01', date: settlementDeadline(p), period: '2025-01', label: '2025', closed: false },
  ])
  assert.equal(list.today, '2026-11-20')
  assert.equal(list.until, '2027-02-18')
  assert.equal(UPCOMING_HORIZON_DAYS, 90)
})

test('Abrechnungsfrist: außerhalb des Fensters keine Zeile, am letzten Tag des Fensters eine', () => {
  assert.equal(kinds(upcomingDeadlines(input(), '2026-10-01').items, 'settlement').length, 0)
  // 31.12.2026 ist genau der 90. Tag nach dem 02.10.2026.
  assert.equal(kinds(upcomingDeadlines(input(), '2026-10-02').items, 'settlement').length, 1)
})

test('Abrechnungsfrist: abgeschlossen ohne Versanddatum bleibt, versendet entfällt', () => {
  const closed = upcomingDeadlines(input({ closed: [{ period: key('2025-01'), sentAt: null }] }), '2026-11-20')
  assert.deepEqual(kinds(closed.items, 'settlement').map((i) => i.kind === 'settlement' && i.closed), [true])
  const sent = upcomingDeadlines(input({ closed: [{ period: key('2025-01'), sentAt: '2026-05-04' }] }), '2026-11-20')
  assert.equal(kinds(sent.items, 'settlement').length, 0)
})

test('Abrechnungsfrist abgelaufen: nur mit erfassten Kosten oder Abschluss und höchstens drei Jahre zurück', () => {
  const today = '2027-02-10'
  // Ohne Daten: Zeiträume aus der Zeit vor Mietfuchs wären Lärm.
  assert.deepEqual(kinds(upcomingDeadlines(input(), today).items, 'settlement').map((i) => i.date), [])
  // 2023 endete am 31.12.2023, mehr als drei Jahre vor dem 10.02.2027.
  const withCosts = upcomingDeadlines(input({ costPeriods: new Set([key('2025-01'), key('2023-01'), key('2024-01')]) }), today)
  assert.deepEqual(kinds(withCosts.items, 'settlement').map((i) => i.id), ['settlement:2024-01', 'settlement:2025-01'])
  const closed = upcomingDeadlines(input({ closed: [{ period: key('2024-01'), sentAt: null }] }), today)
  assert.deepEqual(kinds(closed.items, 'settlement').map((i) => i.id), ['settlement:2024-01'])
})

test('Abrechnungsfrist: nur Pauschale oder Inklusivmiete braucht keine Abrechnung, vor dem ersten Mietverhältnis keine', () => {
  const flat = input({ tenancies: [tenancy({ costModel: 'flatRate', heatingModel: 'inclusive' })] })
  assert.equal(kinds(upcomingDeadlines(flat, '2026-11-20').items, 'settlement').length, 0)
  const heatingOnly = input({ tenancies: [tenancy({ costModel: 'flatRate' })] })
  assert.equal(kinds(upcomingDeadlines(heatingOnly, '2026-11-20').items, 'settlement').length, 1)
  const later = input({ tenancies: [tenancy({ start: '2026-02-01' })] })
  assert.equal(kinds(upcomingDeadlines(later, '2026-11-20').items, 'settlement').length, 0)
  assert.equal(kinds(upcomingDeadlines(input({ tenancies: [] }), '2026-11-20').items, 'settlement').length, 0)
})

test('Abrechnungsfrist: Pauschale oder Inklusivmiete mit „Mieter heizt selbst“ braucht einen Anlass im Zeitraum (#756)', () => {
  const settlements = (i: UpcomingInput) => kinds(upcomingDeadlines(i, '2026-11-20').items, 'settlement').length
  const heating = { period: key('2025-01'), category: 'Heizung und Warmwasser' }
  for (const costModel of ['flatRate', 'inclusive'] as const) {
    const self = { costModel, heatingModel: 'selfSupply' as const }
    // (a) nichts im Zeitraum: keine Frist
    assert.equal(settlements(input({ tenancies: [tenancy(self)] })), 0, `${costModel} ohne Anlass`)
    // (b) eine Heizposition im Zeitraum: die Frist
    assert.equal(settlements(input({ tenancies: [tenancy(self)], costItems: [heating] })), 1, `${costModel} mit Heizposition`)
    // (c) nur Heizvorauszahlung oder Vorauszahlung: die Frist
    assert.equal(settlements(input({ tenancies: [tenancy({ ...self, heatingPrepayments: [{ from: '2020-01', monthlyCents: 4000 }] })] })), 1, `${costModel} mit Heizvorauszahlung`)
    assert.equal(settlements(input({ tenancies: [tenancy({ ...self, prepayments: [{ from: '2020-01', monthlyCents: 4000 }] })] })), 1, `${costModel} mit Vorauszahlung`)
    // eine Jahreskorrektur der Vorauszahlung über 0 gilt vor der Staffel und ist ein Anlass (die Berechnung rechnet sie an)
    assert.equal(settlements(input({ tenancies: [tenancy({ ...self, prepaymentOverrides: { '2025-01': 30000 } })] })), 1, `${costModel} mit Jahreskorrektur`)
    assert.equal(settlements(input({ tenancies: [tenancy({ ...self, prepaymentOverrides: { '2025-01': 0 } })] })), 0, `${costModel} mit Jahreskorrektur 0`)
    // eine Staffel auf 0 gilt nicht als Anlass
    assert.equal(settlements(input({ tenancies: [tenancy({ ...self, prepayments: [{ from: '2020-01', monthlyCents: 4000 }, { from: '2024-01', monthlyCents: 0 }] })] })), 0, `${costModel} Vorauszahlung auf 0`)
  }
  // Heizung abgerechnet oder ohne Angabe: wie bisher immer die Frist
  assert.equal(settlements(input({ tenancies: [tenancy({ costModel: 'flatRate', heatingModel: 'settlement' })] })), 1)
})

test('Abrechnungsfrist: abweichender Zeitraum Mai bis April rechnet mit settlementDeadline', () => {
  const rules: PeriodRules = { startMonth: 5, changes: [] }
  const list = upcomingDeadlines(input({ rules }), '2027-03-01')
  const rows = kinds(list.items, 'settlement')
  assert.deepEqual(rows.map((r) => [r.date, r.kind === 'settlement' && r.label]), [['2027-04-30', '2025/2026']])
})

// ---------- Einwendungsfrist ----------

test('Einwendungsfrist: nach dem Versand, solange sie läuft und im Fenster endet', () => {
  const sent = input({ closed: [{ period: key('2025-01'), sentAt: '2026-01-20' }] })
  assert.deepEqual(kinds(upcomingDeadlines(sent, '2026-11-20').items, 'objection'), [
    { kind: 'objection', id: 'objection:2025-01', date: '2027-01-31', period: '2025-01', label: '2025', sentAt: '2026-01-20' },
  ])
  // Zu früh (Ende mehr als 90 Tage entfernt) und abgelaufen: keine Zeile.
  assert.equal(kinds(upcomingDeadlines(sent, '2026-06-01').items, 'objection').length, 0)
  assert.equal(kinds(upcomingDeadlines(sent, '2027-01-31').items, 'objection').length, 1)
  assert.equal(kinds(upcomingDeadlines(sent, '2027-02-01').items, 'objection').length, 0)
})

test('Einwendungsfrist: ein Versanddatum nach heute zählt nicht', () => {
  const future = input({ closed: [{ period: key('2025-01'), sentAt: '2026-12-01' }] })
  assert.equal(kinds(upcomingDeadlines(future, '2026-11-20').items, 'objection').length, 0)
})

// #1234: Liste und Kalender lesen dieselben Einträge; der Kalender blickt nur weiter voraus.
test('Einwendungsfrist, Invariante: Kalender und Liste sagen dasselbe, je Versanddatum des Objekts und der Heizkostenabrechnung einmal', () => {
  let seed = 1234
  const r = (n: number) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n) }
  const day = (from: string, n: number) => new Date(Date.parse(from) + n * 86400000).toISOString().slice(0, 10)
  const plant = (id: string, name: string): NonNullable<UpcomingInput['heatingPlants']>[number] =>
    ({ id, name, periodStartMonth: 5, periodChanges: [], separateSpans: [{ from: '2020-05', until: null }], units: null })
  const people = [tenancy({ id: 'a', unitId: 'ua', tenantName: 'Adler' }), tenancy({ id: 'b', unitId: 'ub', tenantName: 'Berger' }), tenancy({ id: 'c', unitId: 'uc', tenantName: 'Conrad' })]
  const settlement = { statements: people.map((t) => ({ tenancyId: t.id, tenantName: t.tenantName })) }
  let shown = 0
  let commercial = 0
  for (let n = 0; n < 400; n++) {
    const today = day('2027-01-01', r(500))
    const some = () => {
      const dispatches = people.flatMap((t) => r(3) === 0 ? [{ tenancyId: t.id, ownDate: true, sentAt: r(4) === 0 ? null : day('2026-01-01', r(500)), delivery: null }] : [])
      return { sentAt: r(4) === 0 ? null : day('2026-01-01', r(500)), settlement, ...(dispatches.length > 0 ? { dispatches } : {}) }
    }
    const closed = r(3) === 0 ? [] : [{ period: key('2025-01'), ...some() }]
    // `fremd` gehört zu einem anderen Objekt
    const closedHeating = ['h1', 'h2', 'fremd'].flatMap((plantId) => r(4) === 0 ? [] : [{ plantId, period: key('2024-05'), ...some() }])
    // Gewerbe oder Wohnung; ein gelöschtes Mietverhältnis steht nur noch im Stand und gilt als Wohnraum
    const units = people.map((t) => ({ id: t.unitId, name: t.unitId, areaM2: 50, kind: r(3) > 0 ? 'gewerbe' as const : 'wohnung' as const }))
    const left = people.filter(() => r(6) > 0)
    const shop = (id: string) => left.some((t) => t.id === id && units.some((u) => u.id === t.unitId && u.kind === 'gewerbe'))
    const stock = input({ tenancies: left, units, closed, closedHeating, heatingPlants: [plant('h1', 'Nord'), plant('h2', 'Süd')] })
    const wanted = [...closed.map((c) => ({ c, heating: '' })), ...closedHeating.filter((c) => c.plantId !== 'fremd').map((c) => ({ c, heating: `${c.plantId}|2024-05` }))]
      .flatMap(({ c, heating }) => {
        const dated = people.map((t) => { const own = c.dispatches?.find((d) => d.tenancyId === t.id); return { t, day: own ? own.sentAt : c.sentAt } })
        const days = [...new Set(dated.map((x) => x.day))]
        return days.flatMap((d) => {
          const got = dated.filter((x) => x.day === d).map((x) => x.t)
          return d === null || d > today || objectionDeadline(d) < today ? [] : [`${heating}/${d}/${objectionDeadline(d)}/${got.every((t) => shop(t.id))}/${days.length > 1 ? got.map((t) => t.tenantName).join() : ''}`]
        })
      }).sort()
    const of = (horizon: number) => upcomingDeadlines(stock, today, horizon).items.flatMap((i) => i.kind === 'objection' ? [i] : [])
    const text = (list: ReturnType<typeof of>) => list.map((i) => `${i.heating ?? ''}/${i.sentAt}/${i.date}/${i.nonResidential === true}/${(i.tenants ?? []).join()}`).sort()
    const calendar = of(400)
    assert.deepEqual(text(calendar), wanted, `Fall ${n}, Kalender`)
    const until = upcomingDeadlines(stock, today).until
    assert.deepEqual(of(UPCOMING_HORIZON_DAYS), calendar.filter((i) => i.date <= until), `Fall ${n}, Liste`)
    assert.equal(new Set(calendar.map((i) => calendarUid(i, 'p1'))).size, calendar.length, `Fall ${n}: eigene Kennung je Eintrag`)
    shown += calendar.filter((i) => i.heating !== undefined).length
    commercial += calendar.filter((i) => i.nonResidential).length
  }
  assert.ok(shown > 100 && commercial > 50, `${shown} ${commercial}`)
})

// ---------- Kaution nach Auszug ----------

test('Kaution nach Auszug: aus den Buchungen, ohne Frist, mit dem Mietende als Tag', () => {
  const entries: DepositEntry[] = [{ id: 'd1', tenancyId: 't1', date: '2020-01-05', kind: 'received', amountCents: 150000 }]
  const list = upcomingDeadlines(input({ tenancies: [tenancy({ end: '2026-08-31' })], deposits: entries }), '2026-11-20')
  assert.deepEqual(kinds(list.items, 'deposit'), [
    { kind: 'deposit', id: 'deposit:t1', date: '2026-08-31', tenancyId: 't1', tenantName: 'Erika Mustermann', balanceCents: 150000 },
  ])
  const refunded: DepositEntry[] = [...entries, { id: 'd2', tenancyId: 't1', date: '2026-09-15', kind: 'refunded', amountCents: 150000 }]
  assert.equal(kinds(upcomingDeadlines(input({ tenancies: [tenancy({ end: '2026-08-31' })], deposits: refunded }), '2026-11-20').items, 'deposit').length, 0)
})

// ---------- Eichfrist ----------

test('Eichfrist: Ende am 31.12. des Jahres, in der Liste zwölf Monate vorher', () => {
  const m = meter({ calibratedUntil: 2026 })
  assert.deepEqual(kinds(upcomingDeadlines(input({ meters: [m] }), '2026-11-20').items, 'calibration'), [
    { kind: 'calibration', id: 'calibration:m1', date: '2026-12-31', meterId: 'm1', meterName: 'Kaltwasser EG' },
  ])
  assert.equal(kinds(upcomingDeadlines(input({ meters: [meter({ calibratedUntil: 2027 })] }), '2026-11-20').items, 'calibration').length, 0)
  assert.equal(kinds(upcomingDeadlines(input({ meters: [meter({ calibratedUntil: 2027 })] }), '2026-12-31').items, 'calibration').length, 1)
  assert.equal(kinds(upcomingDeadlines(input({ meters: [meter()] }), '2026-11-20').items, 'calibration').length, 0)
})

test('Eichfrist abgelaufen: im ersten Jahr danach oder solange der Zähler weiter abgelesen wird', () => {
  const m = meter({ calibratedUntil: 2024 })
  assert.equal(kinds(upcomingDeadlines(input({ meters: [m] }), '2025-06-01').items, 'calibration').length, 1)
  assert.equal(kinds(upcomingDeadlines(input({ meters: [m] }), '2026-11-20').items, 'calibration').length, 0)
  const read = input({ meters: [m], readings: [{ meterId: 'm1', date: '2025-12-31' }] })
  assert.equal(kinds(upcomingDeadlines(read, '2026-11-20').items, 'calibration').length, 1)
  // Eine Ablesung am letzten Tag der Frist zeigt nicht, dass er danach noch misst.
  const atEnd = input({ meters: [m], readings: [{ meterId: 'm1', date: '2024-12-31' }] })
  assert.equal(kinds(upcomingDeadlines(atEnd, '2026-11-20').items, 'calibration').length, 0)
})

// ---------- Ordnung ----------

test('Ordnung: nach Tag, dann Art, dann Kennung; Kennungen eindeutig und stabil', () => {
  const all = input({
    tenancies: [tenancy({ end: '2026-08-31' })],
    deposits: [{ id: 'd1', tenancyId: 't1', date: '2020-01-05', kind: 'received', amountCents: 1000 }],
    closed: [{ period: key('2024-01'), sentAt: '2025-01-20' }],
    meters: [meter({ id: 'm2', name: 'B', calibratedUntil: 2026 }), meter({ id: 'm1', name: 'A', calibratedUntil: 2026 })],
  })
  const first = upcomingDeadlines(all, '2026-11-20')
  assert.deepEqual(first.items.map((i) => i.id), ['deposit:t1', 'calibration:m1', 'calibration:m2', 'settlement:2025-01'])
  assert.deepEqual(upcomingDeadlines(all, '2026-11-20'), first)
  assert.equal(new Set(first.items.map((i) => i.id)).size, first.items.length)
})

// ---------- Lexikon ----------

test('Lexikon „Einwendungsfrist“: Zahl aus dem Register, Beispiel mit objectionDeadline nachgerechnet', () => {
  const term = GLOSSARY.objectionDeadline
  assert.match(explained(term), /bis zum Ablauf des 12\. Monats nach Zugang/)
  assert.equal(term.norm, '§ 556 Abs. 3 Satz 5 und 6 BGB')
  assert.equal(objectionDeadline('2026-01-20'), '2027-01-31')
  assert.match(term.example, /am 20\.01\.2026 versendet\. Mietfuchs zeigt die Einwendungsfrist bis etwa 31\.01\.2027/)
  // Ein Zugang am 02.02.2026 endet nach jeder Lesart später (02.02.2027 bzw. 28.02.2027).
  assert.ok(objectionDeadline('2026-02-02') > '2027-01-31' && shiftMonths('2026-02-02', 12) > '2027-01-31')
})

// Durchsicht B1: Die Karte „Kaution nach Auszug“ gibt es nicht mehr; die Anleitung nennt die neue Stelle.
test('Durchsicht B1: Anleitung zur Kaution nennt „Demnächst fällig“ und „Kaution abrechnen“, nicht die alte Karte', () => {
  const text = JSON.stringify(GUIDES)
  assert.doesNotMatch(text, /Kaution nach Auszug/)
  assert.match(text, /„Demnächst fällig“/)
  assert.match(text, /„Kaution abrechnen“/)
})

// ---------- Art der Einheit (#316, E19 und E26) ----------

test('Abrechnungsfrist Gewerbe: Zeitraum nur mit Gewerbe trägt `nonResidential`, gemischt und ohne Wahl wie heute', () => {
  const p = periodOfKey(CALENDAR_RULES, key('2025-01'))
  if (!p) return assert.fail('Zeitraum fehlt')
  const shop = { id: 'u1', name: 'Laden', areaM2: 100, kind: 'gewerbe' as const }
  const only = kinds(upcomingDeadlines(input({ units: [shop] }), '2026-11-20').items, 'settlement')
  assert.deepEqual(only, [{ kind: 'settlement', id: 'settlement:2025-01', date: settlementDeadline(p), period: '2025-01', label: '2025', closed: false, nonResidential: true }])
  const mixed = input({ units: [shop, { id: 'u2', name: 'W1', areaM2: 80 }], tenancies: [tenancy(), tenancy({ id: 't2', unitId: 'u2' })] })
  assert.equal(kinds(upcomingDeadlines(mixed, '2026-11-20').items, 'settlement').some((i) => 'nonResidential' in i), false)
  const notChosen = input({ units: [{ id: 'u1', name: 'EG', areaM2: 100 }] })
  assert.equal(kinds(upcomingDeadlines(notChosen, '2026-11-20').items, 'settlement').some((i) => 'nonResidential' in i), false)
})

test('Mieterhöhung Gewerbe: kein Eintrag zum Verlangen nach § 558 BGB, ohne Wahl wie heute', () => {
  const t = tenancy({ rentKind: 'free', rentIncreaseExcluded: false, baseRents: [{ from: '2020-01', monthlyCents: 50000, reason: 'agreement' }] })
  const shop = input({ tenancies: [t], units: [{ id: 'u1', name: 'Laden', areaM2: 100, kind: 'gewerbe' }] })
  assert.equal(kinds(upcomingDeadlines(shop, '2026-11-20').items, 'rentIncrease').length, 0)
  const flat = input({ tenancies: [t], units: [{ id: 'u1', name: 'EG', areaM2: 100 }] })
  assert.equal(kinds(upcomingDeadlines(flat, '2026-11-20').items, 'rentIncrease').length, 1)
})

test('Abrechnungsfrist Gewerbe (Durchsicht M2): Art am letzten eigenen Tag des Mietverhältnisses im Zeitraum', () => {
  const units = [{ id: 'u1', name: 'EG', areaM2: 100, kind: 'gewerbe' as const, kindChanges: [{ from: '2025-07-01', kind: 'wohnung' as const }] }]
  const settlementOf = (end: string | null) => kinds(upcomingDeadlines(input({ units, tenancies: [tenancy({ end })] }), '2026-11-20').items, 'settlement')
  // Ausgezogen vor dem Umbau: Gewerbe bis zuletzt, also Anhalt.
  assert.equal(settlementOf('2025-06-30').some((i) => 'nonResidential' in i), true)
  // Über den Umbau hinaus: am Ende Wohnung, also die Frist nach § 556 Abs. 3 BGB.
  assert.equal(settlementOf(null).some((i) => 'nonResidential' in i), false)
  // Umgekehrt: Wohnung bis 30.06., danach Gewerbe; ein Mieter, der zum 30.06. auszieht, behält die Frist.
  const reverse = [{ ...units[0], kind: 'wohnung' as const, kindChanges: [{ from: '2025-07-01', kind: 'gewerbe' as const }] }]
  assert.equal(kinds(upcomingDeadlines(input({ units: reverse, tenancies: [tenancy({ end: '2025-06-30' })] }), '2026-11-20').items, 'settlement').some((i) => 'nonResidential' in i), false)
})

test('Einwendungsfrist Gewerbe (Durchsicht S2): Zeitraum nur mit Gewerbe trägt nonResidential', () => {
  const closed = [{ period: key('2025-01'), sentAt: '2026-01-15' }]
  const shop = input({ closed, units: [{ id: 'u1', name: 'Laden', areaM2: 100, kind: 'gewerbe' }] })
  assert.deepEqual(kinds(upcomingDeadlines(shop, '2026-11-20').items, 'objection').map((i) => 'nonResidential' in i), [true])
  const flat = input({ closed, units: [{ id: 'u1', name: 'EG', areaM2: 100 }] })
  assert.deepEqual(kinds(upcomingDeadlines(flat, '2026-11-20').items, 'objection').map((i) => 'nonResidential' in i), [false])
})

// ---------- Rechnung mit Umsatzsteuer (#316, S1-7.1) ----------

test('Frist der Rechnung: Rechnung 2026 bis 30.06.2027 (§ 14 Abs. 2 Satz 2 UStG), ab 31.05.2027 als Warnung', () => {
  const vat: UpcomingTenancy['vat'] = [{ from: '2026-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
  const shop = tenancy({ id: 'laden', tenantName: 'Bäckerei Korn', start: '2026-01-01', vat })
  const at = (today: string, over: Partial<UpcomingInput> = {}) => kinds(upcomingDeadlines(input({ tenancies: [shop, tenancy({ start: '2026-01-01' })], ...over }), today).items, 'invoiceDue')
  const [item, ...more] = at('2027-04-15')
  assert.equal(more.length, 0, 'nur der Laden, die Wohnung bekommt keine Rechnung')
  assert.ok(item?.kind === 'invoiceDue')
  assert.deepEqual([item.date, item.period, item.tenancyId, item.tenantName, item.warning], ['2027-06-30', '2026-01', 'laden', 'Bäckerei Korn', false])
  assert.equal(item.id, 'vat.invoice-due:2026-01:laden')
  const warningAt = (today: string): boolean | null => { const i = at(today)[0]; return i?.kind === 'invoiceDue' ? i.warning : null }
  assert.equal(warningAt('2027-05-30'), false)
  assert.equal(warningAt('2027-05-31'), true)
  assert.equal(warningAt('2027-07-15'), true, 'versäumt bleibt sie stehen')
  assert.deepEqual(at('2027-04-15', { issuedInvoices: [{ tenancyId: 'laden', period: key('2026-01') }] }), [], 'ausgestellt: kein Eintrag')
  assert.deepEqual(at('2027-01-15'), [], 'außerhalb des Fensters von 90 Tagen')
})

// Durchsicht Recht S1-7, R4: Die getrennte Heizkostenabrechnung (Weg d) ist eine eigene Rechnung H mit eigener Frist,
// je Anlage und Heizperiode (§ 14 Abs. 2 Satz 2 UStG); der Kalender trägt sie mit fester UID.
test('Frist der Rechnung H: je Anlage und Heizperiode, nur versorgte Mieter mit Umsatzsteuer, fort mit H im Archiv', () => {
  const vat: UpcomingTenancy['vat'] = [{ from: '2025-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }]
  const shop = tenancy({ id: 'laden', unitId: 'u1', tenantName: 'Bäckerei Korn', start: '2025-01-01', vat })
  const other = tenancy({ id: 'buero', unitId: 'u2', tenantName: 'Büro Hell', start: '2025-01-01', vat })
  const plant = { id: 'p1', name: 'Gaskessel', periodStartMonth: 7, periodChanges: [], separateSpans: [{ from: '2025-07', until: null }], units: [{ unitId: 'u1', heatedAreaM2: null }] }
  const units = [{ id: 'u1', name: 'Laden', areaM2: 100 }, { id: 'u2', name: 'Büro', areaM2: 50 }]
  const at = (today: string, over: Partial<UpcomingInput> = {}) =>
    kinds(upcomingDeadlines(input({ tenancies: [shop, other], units, heatingPlants: [plant], ...over }), today).items, 'invoiceDue').filter((i) => i.kind === 'invoiceDue' && i.plantId !== undefined)
  // Heizperiode 07/2025 bis 06/2026: Rechnung H bis 31.12.2026.
  const [item, ...more] = at('2026-11-20')
  assert.equal(more.length, 0, 'nur der versorgte Laden')
  assert.ok(item?.kind === 'invoiceDue')
  assert.deepEqual([item.date, item.period, item.label, item.tenancyId, item.plantId, item.plantName, item.warning], ['2026-12-31', '2025-07', '2025/2026', 'laden', 'p1', 'Gaskessel', false])
  assert.equal(item.id, 'vat.invoice-due:heating:p1:2025-07:laden')
  assert.equal(calendarUid(item, 'obj'), 'obj:vat.invoice-due:heating:p1:2025-07:laden:2026-12-31@mietfuchs')
  assert.deepEqual(at('2026-11-20', { issuedInvoices: [{ tenancyId: 'laden', period: key('2025-07'), plantId: 'p1' }] }), [], 'H im Archiv: kein Eintrag')
  assert.equal(at('2026-11-20', { issuedInvoices: [{ tenancyId: 'laden', period: key('2025-07') }] }).length, 1, 'B zählt nicht für H')
  assert.deepEqual(at('2026-11-20', { heatingPlants: [{ ...plant, separateSpans: [] }] }), [], 'ohne Weg d keine Rechnung H')
})
