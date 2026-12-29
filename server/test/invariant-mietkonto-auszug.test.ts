// Auszug des Mietkontos und Zahlungserinnerung (#696): Die Zahlen des Schreibens sind die des Mietkontos, über zufällige
// Mietverhältnisse mit festem Startwert (server/testing/rentStock.ts). Mehr Startwerte mit INV_FROM/INV_TO.
//
// - Die Zeile im Auszug ist die Zeile des Mietkontos, unverändert.
// - Summe der offenen Monate der Erinnerung = `arrearsCents` der Zeile bzw. `openCents` eines Ausgezogenen
//   (`carriedOnly`), mit und ohne Abrechnungsreife; jeder genannte Betrag ist größer 0, die Monate stehen aufsteigend.
// - Je Monat des Auszugs: Summe der Zahlungen mit Datum = getilgt laut Mietkonto, offen = Soll − getilgt.
// - Ohne Mietverhältnis keine Auskunft; ein Mietverhältnis ohne geführtes Konto hat keine offenen Monate.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rentLedger, rentStatement, type LedgerStatement } from '../src/calc.ts'
import { snapshotOf, type SnapshotPayment, type SnapshotSource, type SnapshotTenancy } from '../src/snapshot.ts'
import { addMonths, monthsBetween, randomRentStock, rentPayment, rentTenancy, type RentStock } from '../testing/rentStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)
const seeds = (): number[] => Array.from({ length: TO - FROM + 1 }, (_, k) => FROM + k)

const sourceOf = (tenancy: SnapshotTenancy, payments: SnapshotPayment[]): SnapshotSource => ({
  units: [{ id: tenancy.unitId, name: 'EG', areaM2: 50, participates: true }],
  tenancies: [tenancy], costItems: [], meters: [], readings: [], payments, closedSettlements: [],
})
const snapshotPayments = ({ tenancy, payments }: RentStock): SnapshotPayment[] => payments.map((p) => ({ ...p, tenancyId: tenancy.id }))
const yearsBetween = (from: string, to: string): number[] => {
  const a = Number(from.slice(0, 4))
  return Array.from({ length: Number(to.slice(0, 4)) - a + 1 }, (_, k) => a + k)
}
const lastPaidMonth = (stock: RentStock): string => stock.payments.map((p) => p.date.slice(0, 7)).reduce((a, b) => (a > b ? a : b), stock.tenancy.start.slice(0, 7))

test('Zufallsbestände: Zeile, offene Monate und Zahlungen je Monat des Auszugs sind die des Mietkontos', () => {
  let withArrears = 0
  let carried = 0
  for (const seed of seeds()) {
    const stock = randomRentStock(makeRng(seed))
    const payments = snapshotPayments(stock)
    const { tenancy } = stock
    const rnd = makeRng(seed * 17 + 3)
    const statements: LedgerStatement[] = yearsBetween(tenancy.start, '2031-01').map((y) => {
      const closed = rnd() < 0.5
      return {
        label: String(y), months: monthsBetween(`${y}-01`, `${y}-12`), deadline: `${y + 1}-12-31`, closed,
        sentAt: closed && rnd() < 0.7 ? `${y + 1}-0${1 + Math.floor(rnd() * 9)}-10` : null,
        credited: closed ? new Map([[tenancy.id, Math.floor(rnd() * 300000)]]) : null,
        covers: () => true,
      }
    })
    for (const year of yearsBetween(tenancy.start, addMonths(lastPaidMonth(stock), 30))) {
      const asOf = `${year}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-20`
      for (const options of [{ asOf }, { asOf, statements }, {}]) {
        const at = `Startwert ${seed}, ${year}, ${JSON.stringify(Object.keys(options))}`
        const snapshot = snapshotOf(sourceOf(tenancy, payments), year)
        const ledger = rentLedger(snapshot, options)
        const statement = rentStatement(snapshot, tenancy.id, options) ?? assert.fail(`${at}: keine Auskunft`)
        const row = ledger.rows.find((r) => r.tenancyId === tenancy.id) ?? null
        const gone = ledger.carriedOnly.find((r) => r.tenancyId === tenancy.id)
        assert.deepEqual(statement.row, row, `${at}: Zeile`)
        const expected = row?.arrearsCents ?? gone?.openCents ?? 0
        assert.equal(statement.openTotalCents, expected, `${at}: Summe`)
        assert.equal(statement.open.reduce((a, o) => a + o.openCents, 0), expected, `${at}: Summe der Monate`)
        assert.ok(statement.open.every((o) => o.openCents > 0), `${at}: nur offene Monate`)
        assert.deepEqual(statement.open.map((o) => o.month), statement.open.map((o) => o.month).sort(), `${at}: Reihenfolge`)
        // #1140: das Konto neben dem Rückstand, auch für einen Ausgezogenen ohne Zeile
        assert.equal(statement.account?.notDemandableCents ?? 0, row?.notDemandableCents ?? gone?.notDemandableCents ?? 0, `${at}: nicht mehr einzeln einforderbar`)
        if (row) assert.equal(statement.account?.closingBalanceCents, row.closingBalanceCents, `${at}: Endsaldo`)
        // Was für Monate nach dem Stichtag gezahlt ist, steckt im Gezahlten
        assert.ok(statement.recording.prepaid.every((p) => p.cents > 0 && p.month > (('asOf' in options ? options.asOf : undefined) ?? `${year}-12`).slice(0, 7)), `${at}: im Voraus`)
        assert.ok(statement.recording.prepaid.reduce((a, p) => a + p.cents, 0) <= payments.filter((p) => p.amountCents > 0).reduce((a, p) => a + p.amountCents, 0), `${at}: im Voraus höchstens das Gezahlte`)
        if (expected > 0) withArrears++
        if (gone) carried++
        if (row === null) {
          assert.deepEqual(statement.months, [], `${at}: ohne Zeile keine Monate`)
          continue
        }
        assert.equal(statement.months.length, row.months.length, `${at}: Monate`)
        for (const [k, mo] of row.months.entries()) {
          const shown = statement.months[k] ?? assert.fail(`${at}: Monat ${mo.month} fehlt`)
          assert.equal(shown.month, `${year}-${String(mo.month).padStart(2, '0')}`, at)
          assert.equal(shown.sollCents, mo.sollCents, `${at}: Soll ${shown.month}`)
          assert.equal(shown.paidCents, mo.paidCents, `${at}: getilgt ${shown.month}`)
          assert.equal(shown.status, mo.status, `${at}: Status ${shown.month}`)
          assert.equal(shown.payments.reduce((a, p) => a + p.cents, 0), mo.paidCents, `${at}: Zahlungen ${shown.month}`)
          assert.equal(shown.openCents, mo.status === 'notRecorded' ? 0 : Math.max(0, mo.sollCents - mo.paidCents), `${at}: offen ${shown.month}`)
          assert.ok(shown.payments.every((p) => p.cents !== 0 && p.date <= `${year}-12-31`), `${at}: Zahlungen bis zum Jahresende`)
        }
      }
    }
  }
  // Die Startwerte treffen beide Fälle; sonst prüfte der Test nichts.
  assert.ok(withArrears > 30, `nur ${withArrears} Fälle mit Rückstand`)
  assert.ok(carried > 3, `nur ${carried} Ausgezogene mit Rückstand`)
})

test('Beispiel: zwei offene Monate über den Jahreswechsel mit Fälligkeit, eine Teilzahlung mit Datum', () => {
  const tenancy = rentTenancy({ start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 50000 }], prepayments: [{ from: '2025-01', monthlyCents: 10000 }] })
  const months = monthsBetween('2025-01', '2025-11')
  const payments: SnapshotPayment[] = [
    ...months.map((m, k) => ({ ...rentPayment(`p${k}`, `${m}-03`, 60000), tenancyId: 't' })),
    { ...rentPayment('teil', '2026-01-05', 20000, { designatedMonth: '2026-01' }), tenancyId: 't' },
  ]
  const statement = rentStatement(snapshotOf(sourceOf(tenancy, payments), 2026), 't', { asOf: '2026-03-20' }) ?? assert.fail('keine Auskunft')
  // Dezember 2025 ganz offen, Januar teilweise (Monat laut Verwendungszweck), Februar und März offen; der März ist am
  // 20.03. Rückstand (fällig am dritten Werktag).
  assert.deepEqual(statement.open.map((o) => [o.month, o.openCents]), [['2025-12', 60000], ['2026-01', 40000], ['2026-02', 60000], ['2026-03', 60000]])
  assert.equal(statement.openTotalCents, 220000)
  assert.equal(statement.open[0]?.dueOn, '2025-12-03')
  const january = statement.months[0] ?? assert.fail('Januar fehlt')
  assert.deepEqual(january.payments, [{ date: '2026-01-05', cents: 20000, paymentId: 'teil' }])
  assert.deepEqual(january.laterPayments, [])
  assert.equal(january.openCents, 40000)
  assert.equal(statement.tenantName, 'Mieter')
  assert.equal(statement.unitName, 'EG')
})

// #1140, Durchsicht zu „Stand des Mietverhältnisses“: was das Blatt über die Erfassung sagt.
test('Erfassung: ohne Mietzahlung, späterer Beginn, bestimmte Vorauszahlung bei offenem Vormonat, Zahlung vor dem Mietbeginn', () => {
  const rents = { baseRents: [{ from: '2025-01', monthlyCents: 50000 }], prepayments: [{ from: '2025-01', monthlyCents: 10000 }] }
  const of = (start: string, end: string | null, payments: SnapshotPayment[], year = 2026) =>
    (rentStatement(snapshotOf(sourceOf(rentTenancy({ start, end, ...rents }), payments), year), 't', { asOf: '2026-12-22' }) ?? assert.fail('keine Auskunft'))
  const paid = (id: string, date: string, more: Partial<SnapshotPayment> = {}): SnapshotPayment => ({ ...rentPayment(id, date, 60000), tenancyId: 't', ...more })
  assert.deepEqual(of('2025-01-01', null, []).recording, { rentRecorded: false, from: null, rentReceivedCents: 0, afterAsOf: false, prepaid: [] })
  assert.equal(of('2025-01-01', null, [paid('a', '2026-03-03')]).recording.from, '2026-03')
  // Vor dem Jahr ausgezogen, ohne Zeile: der Beginn steht trotzdem da
  const gone = of('2025-01-01', '2025-10-31', [paid('a', '2025-03-03')])
  assert.equal(gone.row, null)
  assert.equal(gone.recording.from, '2025-03')
  // November offen, Januar laut Verwendungszweck gezahlt: der Endsaldo gleicht beides aus, die Vorauszahlung steht daneben
  const months = [...monthsBetween('2025-01', '2026-10'), '2026-12'].map((m, k) => paid(`p${k}`, `${m}-03`, { designatedMonth: m }))
  const ahead = of('2025-01-01', null, [...months, paid('jan', '2026-12-20', { designatedMonth: '2027-01' }), paid('spaet', '2026-12-28', { designatedMonth: '2027-02' })])
  assert.deepEqual(ahead.open.map((o) => o.month), ['2026-11'])
  assert.deepEqual(ahead.recording.prepaid, [{ month: '2027-01', cents: 60000 }, { month: '2027-02', cents: 60000 }])
  assert.equal(ahead.recording.afterAsOf, true)
  const future = of('2027-02-01', null, [paid('a', '2026-12-18')])
  assert.equal(future.account, null)
  assert.equal(future.recording.rentReceivedCents, 60000)
})

// Durchsicht S1: Im Auszug eines vergangenen Jahres steht eine Teilzahlung nach dem 31.12. auf einen Monat des Jahres
// gesondert mit ihrem Tag, aus derselben Tilgung; der Stand zum 31.12. bleibt, wie das Mietkonto ihn zeigt.
test('Beispiel: Dezember 2025 offen, 300 € am 10.01.2026; der Auszug 2025 nennt die Teilzahlung nach dem 31.12.', () => {
  const tenancy = rentTenancy({ start: '2025-01-01', baseRents: [{ from: '2025-01', monthlyCents: 50000 }], prepayments: [{ from: '2025-01', monthlyCents: 10000 }] })
  const payments: SnapshotPayment[] = [
    ...monthsBetween('2025-01', '2025-11').map((m, k) => ({ ...rentPayment(`p${k}`, `${m}-03`, 60000), tenancyId: 't' })),
    { ...rentPayment('spaet', '2026-01-10', 30000, { designatedMonth: '2025-12' }), tenancyId: 't' },
  ]
  const statement = rentStatement(snapshotOf(sourceOf(tenancy, payments), 2025), 't', { asOf: '2026-11-21' }) ?? assert.fail('keine Auskunft')
  const december = statement.months[11] ?? assert.fail('Dezember fehlt')
  assert.equal(december.openCents, 60000)
  assert.deepEqual(december.payments, [])
  assert.deepEqual(december.laterPayments, [{ date: '2026-01-10', cents: 30000, paymentId: 'spaet' }])
  assert.equal(statement.row?.months[11]?.paidLaterOn, undefined, 'nur teilweise gedeckt, also kein Tag der Deckung')
})

// Durchsicht S2 (#334): Fälligkeit und Rückstand der Erinnerung hängen an Land und Prüfstand der Feiertage wie das
// Mietkonto. Über jeden Tag im Frühjahr 2026 (Karfreitag, Ostermontag in NRW), geprüft und ungeprüft: Summe und Monate der
// Erinnerung sind die der Zeile, jeder Fälligkeitstag der des Monats im Mietkonto; und der Prüfstand ändert an
// mindestens einem Tag den Rückstand (sonst prüfte der Fall nichts).
test('Feiertage: Fälligkeit und Rückstand der Erinnerung folgen Land und Prüfstand wie das Mietkonto', () => {
  const tenancy = rentTenancy({ start: '2026-01-01', baseRents: [{ from: '2026-01', monthlyCents: 50000 }], prepayments: [{ from: '2026-01', monthlyCents: 10000 }] })
  const payments: SnapshotPayment[] = [{ ...rentPayment('jan', '2026-01-05', 60000), tenancyId: 't' }]
  const snapshot = { ...snapshotOf(sourceOf(tenancy, payments), 2026), property: { kind: 'mfh' as const, cableBuiltBeforeDec2021: null, state: 'NW' as const } }
  let differs = 0
  for (let day = 1; day <= 30; day++) {
    const asOf = `2026-04-${String(day).padStart(2, '0')}`
    const totals: number[] = []
    for (const checked of [true, false]) {
      const options = { asOf, holidaysChecked: () => checked }
      const at = `${asOf}, Feiertage ${checked ? 'geprüft' : 'ungeprüft'}`
      const row = rentLedger(snapshot, options).rows.find((r) => r.tenancyId === 't') ?? assert.fail(`${at}: keine Zeile`)
      const statement = rentStatement(snapshot, 't', options) ?? assert.fail(`${at}: keine Auskunft`)
      assert.equal(statement.openTotalCents, row.arrearsCents, `${at}: Summe`)
      for (const o of statement.open) {
        const mo = row.months.find((m) => m.month === Number(o.month.slice(5, 7))) ?? assert.fail(`${at}: Monat ${o.month} fehlt`)
        assert.equal(o.dueOn, mo.dueOn, `${at}: Fälligkeit ${o.month}`)
        assert.notEqual(mo.status, 'notDue', `${at}: ${o.month} ist noch kein Rückstand`)
      }
      totals.push(statement.openTotalCents)
    }
    if (totals[0] !== totals[1]) differs++
  }
  assert.ok(differs > 0, 'der Prüfstand der Feiertage ändert an keinem Tag den Rückstand')
})

test('Unbekanntes Mietverhältnis: keine Auskunft', () => {
  const tenancy = rentTenancy({ baseRents: [{ from: '2025-01', monthlyCents: 50000 }] })
  assert.equal(rentStatement(snapshotOf(sourceOf(tenancy, []), 2025), 'fremd', { asOf: '2025-06-01' }), null)
})
