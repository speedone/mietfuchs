// Verkauftes oder übertragenes Objekt im Mietkonto (#1161): Ab dem Monat, dessen Miete dem Erwerber gebührt
// (`rentTransferMonth` in shared/archive.ts), steht im Mietkonto des bisherigen Vermieters nichts mehr offen. Rückstände
// davor bleiben offen und bezahlbar, jede Zahlung bleibt sichtbar, die Abrechnung ändert sich nicht. Feste Fälle je Leser
// und eine Invariante über zufällige Bestände.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseRentArrears, computeSettlement, rentLedger, rentOpenByMonth, rentSlicesOf, rentStatement, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { laterPrepayments } from '../src/laterPrepayments.ts'
import { planMarkPaid } from '../src/markPaid.ts'
import { eachDay, usageOn } from '../testing/dayByDay.ts'
import { taxByDay } from '../testing/taxByDay.ts'
import { taxOverview } from '../src/taxOverview.ts'
import { rentTransferMonth } from '../../shared/archive.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import type { ArchiveReason, RentLedgerRow } from '../../shared/types.ts'

type Tenancy = TaxSource['tenancies'][number]
type Payment = TaxSource['payments'][number]
type Archive = { archivedOn: string; archiveReason: ArchiveReason | null } | null
const H = 'h'
const tenancy = (id: string, over: Partial<Tenancy> = {}): Tenancy => ({
  id, unitId: `u${id}`, tenantName: id, persons: 1, personHistory: [], start: '2024-01-01', end: null,
  prepayments: [{ from: '2024-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2024-01', monthlyCents: 80000 }], ...over,
})
const pay = (tenancyId: string, date: string, amountCents = 100000, over: Partial<Payment> = {}): Payment => ({ id: `${tenancyId}${date}`, tenancyId, date, amountCents, kind: 'rent', ...over })
const months = (id: string, list: number[], year = 2026): Payment[] => list.map((m) => pay(id, `${year}-${String(m).padStart(2, '0')}-02`))
const sold = (archivedOn: string, archiveReason: ArchiveReason | null = 'verkauft'): Archive => ({ archivedOn, archiveReason })
const withArchive = (s: TaxSource, id: string, archive: Archive, over: object = {}): TaxSource =>
  ({ ...s, properties: (s.properties ?? []).map((p) => (p.id === id ? { ...p, ...(archive ?? {}), ...over } : p)) })
const stock = (archive: Archive, payments: Payment[], tenancies = [tenancy('A'), tenancy('B')], over: object = {}): TaxSource => withArchive({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null }],
  units: tenancies.map((t) => ({ id: t.unitId, propertyId: H, name: t.unitId, areaM2: 50, participates: true })), tenancies,
  costItems: [{ id: 'g', propertyId: H, period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 500000, key: 'area' }],
  meters: [], readings: [], payments, closedSettlements: [],
}, H, archive, over)
const at = (s: TaxSource, year = 2026) => snapshotFor(s, H, calendarYearPeriod(year))
const TODAY = { asOf: '2026-12-22' }
const rowOf = (s: TaxSource, id: string, year = 2026, options = TODAY): RentLedgerRow => rentLedger(at(s, year), options).rows.find((r) => r.tenancyId === id) ?? assert.fail('Zeile fehlt')
// A zahlt bis Juni alles, B im März nur 500 €: Offen ist nach § 366 BGB der Rest vom Juni
const half = [...months('A', [1, 2, 3, 4, 5, 6]), ...months('B', [1, 2, 4, 5, 6]), pay('B', '2026-03-02', 50000)]

test('rentTransferMonth: der Monat des Übergangs bleibt beim bisherigen Vermieter, wenn seine Miete am Tag des Übergangs schon fällig war', () => {
  const of = (archivedOn: string, archiveReason: ArchiveReason | null = 'verkauft') => rentTransferMonth({ archivedOn, archiveReason, state: null })
  assert.equal(of('2026-06-30'), '2026-07')
  assert.equal(of('2026-07-01'), '2026-07', '30.06. und 01.07. ergeben dasselbe')
  assert.equal(of('2026-07-02'), '2026-07', 'dritter Werktag ist Freitag, der 03.07.')
  assert.equal(of('2026-07-03'), '2026-08')
  assert.equal(of('2026-12-31'), '2027-01')
  assert.equal(of('2026-06-30', 'uebertragen'), '2026-07')
  for (const reason of ['selbstgenutzt', 'sonstiges', null] as const) assert.equal(of('2026-06-30', reason), null, String(reason))
  assert.equal(rentTransferMonth({ archivedOn: null, archiveReason: 'verkauft' }), null)
  assert.equal(rentTransferMonth({}), null)
  assert.equal(of('1990-06-01'), '1990-06', 'vor den bekannten Feiertagen')
  assert.equal(of('1990-06-15'), '1990-07')
})

test('Verkauft zum 30.06.: Rückstand davor bleibt, ab Juli steht nichts offen, auch im Folgejahr', () => {
  assert.equal(rentLedger(at(stock(null, half)), TODAY).totals.openCents, 1250000, 'ohne Archivieren')
  for (const reason of ['verkauft', 'uebertragen'] as const) {
    const s = stock(sold('2026-06-30', reason), half)
    assert.equal(rentLedger(at(s), TODAY).totals.openCents, 50000)
    const a = rowOf(s, 'A')
    assert.deepEqual(a.rentTransfer, { from: '2026-07' })
    assert.equal(a.sollYearCents, 600000)
    assert.equal(a.closingBalanceCents, 0)
    assert.ok(a.months.slice(6).every((m) => m.sollCents === 0 && m.paidCents === 0 && m.openRentCents === 0 && m.openPrepaymentCents === 0))
    assert.deepEqual(a.months.slice(0, 6), rowOf(stock(null, half), 'A').months.slice(0, 6))
    assert.deepEqual(rentStatement(at(s), 'B', TODAY)?.open.map((o) => [o.month, o.openCents]), [['2026-06', 50000]])
    assert.deepEqual([...rentOpenByMonth(at(s), 'B', TODAY)].filter(([, c]) => c !== 0), [['2026-06', 50000]])
    assert.deepEqual(baseRentArrears(at(s), 'B', TODAY), [{ month: '2026-06', cents: 50000 }])
    assert.equal(rentLedger(at(s, 2027), { asOf: '2027-06-01' }).totals.openCents, 50000)
  }
})

test('Selbst genutzt, sonstiges oder ohne Grund: das Mietkonto bleibt, wie es ist', () => {
  const plain = rentLedger(at(stock(null, half)), TODAY)
  for (const reason of ['selbstgenutzt', 'sonstiges', null] as const) assert.deepEqual(rentLedger(at(stock(sold('2026-06-30', reason), half)), TODAY), plain, String(reason))
})

test('Übergang im Monat: die schon fällige Miete dieses Monats bleibt offen', () => {
  assert.equal(rentLedger(at(stock(sold('2026-07-15'), half)), TODAY).totals.openCents, 50000 + 200000)
  assert.equal(rentLedger(at(stock(sold('2026-07-01'), half)), TODAY).totals.openCents, 50000)
})

test('Zahlung nach dem Übergang: zuerst der Rückstand, dann der Monat des Datums; was bleibt, ist kein Guthaben und steht da', () => {
  const late = stock(sold('2026-06-30'), [...half, pay('B', '2026-09-10', 50000)])
  assert.equal(rentLedger(at(late), TODAY).totals.openCents, 0)
  assert.equal(rowOf(late, 'B').closingBalanceCents, 0)
  const more = rowOf(stock(sold('2026-06-30'), [...half, pay('B', '2026-09-10', 200000)]), 'B')
  assert.equal(more.months[8]?.paidCents, 100000, 'noch eingegangene Miete für September')
  assert.equal(more.months[8]?.sollCents, 100000)
  assert.equal(more.months[8]?.status, 'paid')
  assert.deepEqual(more.rentTransfer, { from: '2026-07', unclaimedCents: 50000, olderCents: 50000 })
  assert.equal(more.closingBalanceCents, 0, 'kein Guthaben')
  assert.equal(more.paidYearCents, 750000, 'jede Zahlung zählt')
  const named = rowOf(stock(sold('2026-06-30'), [...half, pay('B', '2026-08-02', 100000, { designatedMonth: '2026-08' })]), 'B')
  assert.deepEqual([named.months[7]?.paidCents, named.arrearsCents], [100000, 50000], 'mit genanntem Monat bleibt der Rückstand')
})

test('Im Voraus gezahlt: die Miete bleibt in ihrem Monat', () => {
  const r = rowOf(stock(sold('2026-06-30'), [...half, pay('A', '2026-06-28', 100000)]), 'A')
  assert.deepEqual([r.months[6]?.paidCents, r.months[6]?.status, r.arrearsCents, r.closingBalanceCents], [100000, 'paid', 0, 0])
})

test('Vorher ausgezogen: dieselbe Zeile; erst danach begonnen: nie offen', () => {
  const list = [tenancy('A', { end: '2026-05-31' }), tenancy('B')]
  assert.deepEqual(rowOf(stock(sold('2026-06-30'), half, list), 'A'), rowOf(stock(null, half, list), 'A'))
  const next = rowOf(stock(sold('2026-06-30'), half, [tenancy('A'), tenancy('B'), tenancy('C', { start: '2026-09-01' })]), 'C')
  assert.deepEqual([next.arrearsCents, next.sollYearCents, next.closingBalanceCents], [0, 0, 0])
})

test('Ohne erfasste Zahlung: offen nur bis zum Übergang, danach kein Jahr mehr', () => {
  const s = stock(sold('2026-06-30'), [])
  assert.equal(rentLedger(at(s), TODAY).totals.openCents, 1200000)
  assert.equal(rentLedger(at(s, 2027), { asOf: '2027-06-01' }).totals.openCents, 0)
})

test('Übergang neben einem anderen Programm: der frühere Monat beendet das Konto; im Programm geführte Monate enden mit dem Übergang', () => {
  const elsewhereFirst = rowOf(stock(sold('2026-09-30'), half, undefined, { rentElsewhereFrom: '2026-07' }), 'B')
  assert.deepEqual([elsewhereFirst.arrearsCents, elsewhereFirst.rentElsewhere?.sollCents, elsewhereFirst.rentTransfer?.from], [50000, 300000, '2026-10'])
  const transferFirst = rowOf(stock(sold('2026-04-30'), half, undefined, { rentElsewhereFrom: '2026-07' }), 'B')
  assert.equal(transferFirst.arrearsCents, 0, 'die Zahlung vom Mai tilgt den Rest vom März, der Mai gehört dem Erwerber')
  assert.equal(transferFirst.rentElsewhere, undefined)
})

test('Monate als bezahlt erfassen bucht keinen Monat nach dem Übergang', () => {
  const plan = planMarkPaid(at(stock(sold('2026-06-30'), half)), TODAY, { tenancyIds: ['A', 'B'], through: '2026-12' })
  assert.deepEqual(plan.payments.map((p) => [p.tenancyId, p.month, p.amountCents]), [['B', '2026-06', 50000]])
})

test('Steuer: zugeflossen bleibt, das Soll endet mit dem Übergang; Jahre danach ohne Mietverhältnis', () => {
  const [plain, marked] = [stock(null, half), stock(sold('2026-06-30'), half)]
  const [a, b] = [taxReportFor(plain, H, 2026), taxReportFor(marked, H, 2026)]
  assert.deepEqual(b.income.received, a.income.received)
  assert.deepEqual([a.income.sollCents, b.income.sollCents], [2400000, 1200000])
  const none = taxReportFor(stock(sold('2026-06-30'), []), H, 2026)
  assert.equal(none.income.sollCents, 1200000, 'ohne Mietkonto nur das Soll bis zum Übergang')
  assert.equal(taxReportFor(marked, H, 2027).costModels.tenancies, 0)
  const overview = taxOverview(marked, [{ id: H, name: 'Haus', kind: 'mfh', archivedOn: '2026-06-30' }], 2027, taxReportFor)
  const row = overview.rows[0]
  assert.ok(row?.ok && !row.hasRental)
})

// Der Saldo je Mieter; der Hinweis auf nicht gezahlte Vorauszahlungen folgt der Tilgung im Mietkonto.
const balances = (x: ReturnType<typeof snapshotFor>, options = TODAY) => computeSettlement(x, options).statements.map((s) => [s.tenancyId, s.totalShareCents, s.prepaymentCents, s.balanceCents])
test('Hauswart: keine Verrechnung nach dem Übergang, auch nicht in der Steuer; die Abrechnung bleibt', () => {
  const list = [tenancy('A', { caretakerFees: [{ from: '2024-01', monthlyCents: 10000 }] }), tenancy('B')]
  const payments = [...months('A', [1, 2, 3, 4, 5, 6]).map((p) => ({ ...p, amountCents: 90000 })), ...months('B', [1, 2, 3, 4, 5, 6])]
  const [plain, marked] = [stock(null, payments, list), stock(sold('2026-06-30'), payments, list)]
  const r = rowOf(marked, 'A')
  assert.deepEqual([r.caretakerOffsetCents, r.arrearsCents, r.closingBalanceCents], [60000, 0, 0])
  assert.equal(taxReportFor(marked, H, 2026).income.paidCents, 1140000 + 60000)
  assert.equal(taxReportFor(marked, H, 2027).income.paidCents, 0)
  assert.deepEqual(balances(at(marked)), balances(at(plain)))
})

// Miete, ortsübliche Miete und Tage wie bei einem Auszug am Übergang. Die Umlagen nicht: Sie kommen aus der unveränderten
// Abrechnung, und die verteilt bei einem Auszug anders (Prüfung in invariant-besitzzeit.test.ts).
type CheapUnit = NonNullable<ReturnType<typeof taxReportFor>['cheapRent']>['units'][number]
const quoteParts = (u: CheapUnit) => [u.unitId, u.tenancies.map((t) => [t.tenancyId, t.days, t.baseRentCents, t.directChargesCents, t.comparisonCents, t.missingMonths])]
const SEEDS = Array.from({ length: Number(process.env.INV_TO ?? 25) }, (_, k) => k + 1)
test('Invariante: jede Zahlung bleibt, ab dem Übergang ist nichts offen, davor alles wie ohne Archivieren; Abrechnung gleich, Salden schließen an', () => {
  let cases = 0
  let reduced = 0
  const privateChecked = { sale: 0, later: 0 }
  for (const seed of SEEDS) {
    const drawn = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: seed % 2 === 0 })
    // Ortsübliche Miete an einem Teil der Wohnungen: Die Quote kürzt die Werbungskosten.
    const plain: TaxSource = { ...drawn, units: drawn.units.map((u, i) => ((seed + i) % 3 === 0 ? u : { ...u, localRents: [{ from: '2020-01', monthlyCents: 40000 + ((seed * 7919 + i * 104729) % 120000), source: 'Mietspiegel', sourceDate: '2024-01-01' }] })) }
    const day = `${2024 + (seed % 4)}-0${1 + (seed % 9)}-${['01', '15', '28'][seed % 3]}`
    const archive = sold(day, seed % 4 === 0 ? 'uebertragen' : 'verkauft')
    const from = rentTransferMonth({ ...archive, state: plain.properties?.find((p) => p.id === TAX_STOCK_PROPERTY)?.state ?? null }) ?? assert.fail('kein Monat')
    // Je zwei Bestände mit allen Zahlungen, dann zwei nur mit denen vor dem Übergang: Ohne spätere ist davor alles gleich.
    const early = Math.floor(seed / 2) % 2 === 0
    const base: TaxSource = early ? { ...plain, payments: plain.payments.filter((p) => p.date < `${from}-01`) } : plain
    const on = withArchive(base, TAX_STOCK_PROPERTY, archive)
    // Der Maßstab für Steuer und offene Vorauszahlungen: derselbe Bestand mit Auszug am Ende des letzten eigenen Monats.
    const last = new Date(Date.parse(`${from}-01T00:00:00Z`) - 86400000).toISOString().slice(0, 10)
    const here = new Set(base.units.filter((u) => u.propertyId === TAX_STOCK_PROPERTY).map((u) => u.id))
    const moved: TaxSource = { ...base, tenancies: base.tenancies.flatMap((t) => (!here.has(t.unitId) || (t.end !== null && t.end <= last) ? [t] : t.start > last ? [] : [{ ...t, end: last }])) }
    const closing = new Map<string, number>()
    for (const year of TAX_STOCK_YEARS) {
      const where = `Startwert ${seed}, ${year}, ab ${from}${early ? ', nur frühere Zahlungen' : ''}`
      const options = { asOf: `${year}-12-31` }
      const [x, y] = [base, on].map((s) => snapshotFor(s, TAX_STOCK_PROPERTY, calendarYearPeriod(year)))
      if (!x || !y) return assert.fail(where)
      assert.deepEqual(balances(y, options), balances(x, options), `${where}: Abrechnung`)
      // Offene Vorauszahlungen gibt es nur bis zum Übergang, so viel wie bei einem Auszug an diesem Tag.
      if (early) {
        const openOf = (s: typeof x) => (computeSettlement(s, options).prepaymentArrears ?? []).map((a) => [a.tenancyId, a.openCents])
        const [own, out] = [openOf(y), openOf(snapshotFor(moved, TAX_STOCK_PROPERTY, calendarYearPeriod(year)))]
        assert.deepEqual(own, out, `${where}: offene Vorauszahlungen`)
      }
      const [before, after] = [rentLedger(x, options), rentLedger(y, options)]
      assert.deepEqual(after.rows.map((r) => r.tenancyId), before.rows.map((r) => r.tenancyId), where)
      for (const r of after.rows) {
        const b = before.rows.find((q) => q.tenancyId === r.tenancyId) ?? assert.fail(where)
        const id = `${where}: ${r.tenancyId}`
        const own = y.payments.filter((p) => p.tenancyId === r.tenancyId && (p.kind ?? 'rent') === 'rent')
        assert.equal(rentSlicesOf(y, r.tenancyId).reduce((a, s) => a + s.cents, 0), own.reduce((a, p) => a + p.amountCents, 0), `${id}: Summe der Zahlungen`)
        assert.equal(r.paidYearCents - (r.caretakerOffsetCents ?? 0), b.paidYearCents - (b.caretakerOffsetCents ?? 0), `${id}: gezahlt im Jahr`)
        for (const [i, m] of r.months.entries()) {
          const key = `${year}-${String(m.month).padStart(2, '0')}`
          if (key < from) {
            if (early) assert.deepEqual(m, b.months[i], `${id} ${key}`)
            else assert.equal(m.sollCents, b.months[i]?.sollCents, `${id} ${key}: Soll`)
          } else if (r.rentTransfer) {
            assert.deepEqual([m.openPrepaymentCents, m.openRentCents], [0, 0], `${id} ${key}: offen`)
            assert.ok(m.status === 'paid' && m.sollCents === m.paidCents, `${id} ${key} ${m.status}`)
          }
        }
        const open = (s: typeof x) => rentStatement(s, r.tenancyId, options)?.open ?? []
        if (r.rentTransfer) assert.ok(open(y).every((o) => o.month < from), `${id}: offene Monate`)
        if (early) assert.deepEqual(open(y), open(x).filter((o) => o.month < from || !r.rentTransfer), `${id}: Rückstand davor`)
        else assert.ok(open(y).filter((o) => o.month < from).reduce((a, o) => a + o.openCents, 0) <= open(x).filter((o) => o.month < from).reduce((a, o) => a + o.openCents, 0), `${id}: kein neuer Rückstand`)
        if (closing.has(r.tenancyId)) assert.equal(r.openingBalanceCents, closing.get(r.tenancyId), `${id}: Anfangssaldo`)
        closing.set(r.tenancyId, r.closingBalanceCents)
        cases++
      }
      const [tx, ty] = [taxReportFor(base, TAX_STOCK_PROPERTY, year), taxReportFor(on, TAX_STOCK_PROPERTY, year)]
      // Mit Vergütung für Hauswarttätigkeiten entfällt nur die gedachte Verrechnung nach dem Übergang. Die Zehn-Tage-Regel
      // folgt dem getilgten Monat; ohne spätere Zahlung ist jede Zeile gleich.
      if (seed % 2 !== 0) assert.equal(ty.income.paidCents, tx.income.paidCents, `${where}: zugeflossen`)
      if (seed % 2 !== 0 && early) assert.deepEqual({ ...ty.income.received, relatives: null }, { ...tx.income.received, relatives: null }, `${where}: Zeilen der Einnahmen`)
      assert.ok(ty.income.sollCents <= tx.income.sollCents, `${where}: Soll`)
      const tm = taxReportFor(moved, TAX_STOCK_PROPERTY, year)
      if (ty.cheapRent?.quoteYear === undefined) assert.deepEqual(ty.cheapRent?.units.map(quoteParts), tm.cheapRent?.units.map(quoteParts), `${where}: Quote`)
      // Der entgeltliche Anteil teilt durch die Tage des Besitzes, nicht des Jahres
      const ownDays = Math.min(12, Math.max(0, (Number(from.slice(0, 4)) - year) * 12 + Number(from.slice(5, 7)) - 1))
      const owned = (Date.UTC(year, ownDays, 1) - Date.UTC(year, 0, 1)) / 86400000
      if (ty.cheapRent?.quoteYear === undefined) for (const u of ty.cheapRent?.units ?? []) {
        const unpaid = u.tenancies.filter((t) => t.verdict === 'split').reduce((a, t) => a + (1 - Math.max(0, t.entgeltCents / t.comparisonCents)) * t.days / owned, 0)
        // Im Verkaufsjahr kürzt Mietfuchs mit der ungerundeten Quote (#1438), das Blatt nennt ganze Cent: höchstens 1,5 Cent je Mietverhältnis daneben
        const slack = ownDays < 12 ? u.tenancies.filter((t) => t.verdict === 'split').reduce((a, t) => a + (1.5 / t.comparisonCents) * t.days / owned, 0) : 0
        assert.ok(Math.abs(u.paidFactor - (1 - Math.min(1, unpaid))) < 1e-9 + slack, `${where} ${u.unitId}: entgeltlicher Anteil ${u.paidFactor} statt ${1 - Math.min(1, unpaid)}`)
      }
      const e = ty.expenses
      assert.deepEqual([e.totalCents, e.deferredCents], [tx.expenses.totalCents, tx.expenses.deferredCents], `${where}: Werbungskosten wie ohne Archivieren`)
      // Der private Teil bleibt vor dem Verkauf gleich. Danach zählt nur die Eigennutzung in der Besitzzeit (#1434): im Jahr des Verkaufs nach der
      // Tagesrechnung, in späteren nach Fläche und Tagen des letzten Jahres im Besitz.
      // Positionen eines anderen Abrechnungszeitraums, die in diesem Jahr nur bezahlt sind, bleiben hier außen vor.
      for (const [k, row] of e.items.entries()) {
        const item = y.costItems.find((c) => c.id === row.costItemId)
        if (item && `${year}-12` < from) assert.equal(row.privateCents, tx.expenses.items[k]?.privateCents, `${where}: privat vor dem Verkauf`)
        if (`${year}-12` < from) continue
        if (!item || item.key === 'amounts' || item.key === 'direct') continue
        const lastYear = last.slice(0, 4)
        const window = { from: `${lastYear}-01-01`, to: last }
        let want: number | null = null
        if (Number(lastYear) === year) want = item.serviceFrom ? null : taxByDay(y, item, new Set(), window)?.privateShare ?? null
        else {
          const days = eachDay(window.from, window.to)
          const units = y.units.filter((u) => !item.participantUnitIds || item.participantUnitIds.includes(u.id))
          const area = units.reduce((a, u) => a + u.areaM2, 0)
          want = units.reduce((a, u) => a + (u.areaM2 * days.filter((d) => usageOn(u, d) === 'eigen').length) / days.length, 0) / area
        }
        if (want === null) continue
        privateChecked[Number(lastYear) === year ? 'sale' : 'later']++
        assert.ok(Math.abs(row.privateCents - want * row.amountCents) <= 2, `${where}: privat ${item.id} (${item.key}) ${row.privateCents} statt ${(want * row.amountCents).toFixed(1)}`)
      }
      // Gekürzt nur mit einer Quote unter der Grenze; in den Jahren vor dem Verkauf genau wie ohne Archivieren. Ein Auszug ist
      // hier kein Maßstab: Er verteilt die Kosten neu und verschiebt so die Quote.
      if ((e.gratuitousCents ?? 0) !== 0) assert.ok(ty.cheapRent?.units.some((u) => u.tenancies.some((t) => t.verdict === 'split')), `${where}: gekürzt ohne Quote unter der Grenze`)
      if (`${year}-12` < from) assert.deepEqual(ty.cheapRent, tx.cheapRent, `${where}: vor dem Verkauf`)
      assert.equal(e.deductibleCents, e.totalCents - e.privateCents - (e.gratuitousCents ?? 0) - (e.deferredCents ?? 0), `${where}: abziehbar`)
      if (ty.cheapRent?.units.some((u) => u.gratuitousCents > 0)) reduced++
    }
  }
  assert.ok(cases > SEEDS.length)
  assert.ok(privateChecked.sale > 0 && privateChecked.later > 0, JSON.stringify(privateChecked))
  assert.ok(reduced > 0, 'mindestens eine Kürzung bei verbilligter Vermietung')
})

test('Abgeschlossene Abrechnung mit gezahlten Vorauszahlungen: Nachgezahltes und nicht Einforderbares wie ohne Archivieren', () => {
  // Abrechnung 2025: angerechnet sind 11 Vorauszahlungen, der Dezember steckt im Saldo und wird im Februar nachgezahlt.
  const payments = [...months('A', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 2025), ...months('A', [1, 2, 3, 4, 5, 6]), pay('A', '2026-06-20', 20000, { designatedMonth: '2025-12' })]
  const later = (archive: Archive) => {
    const s = at(stock(archive, payments, [tenancy('A')]))
    const statement = { label: '2025', months: Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`), covers: () => true, closed: true, sentAt: '2026-05-02', closedAt: '2026-05-02T10:00:00Z', deadline: '2026-12-31', credited: new Map([['A', 220000]]), owner: '2025-01' }
    const row = rentLedger(s, { ...TODAY, statements: [statement] }).rows[0]
    return { nachgezahlt: [...laterPrepayments(s, [statement], TODAY.asOf)], notDemandable: row?.notDemandable, vorher: row?.openingBalanceCents }
  }
  const plain = later(null)
  assert.deepEqual(plain.nachgezahlt, [['2025-01|A', 20000]])
  assert.deepEqual(later(sold('2026-06-30')), plain)
  assert.deepEqual(later(sold('2025-06-30')).nachgezahlt, plain.nachgezahlt, 'Übergang vor dem Ende des Zeitraums: nichts gilt als gezahlt')
})

// ---------- Durchsicht ----------
const RENTS = [{ from: '2024-01', monthlyCents: 110000, source: 'Mietspiegel', sourceDate: '2024-01-01' }]
const cheapStock = (archive: Archive, end: string | null, payments: Payment[], baseCents = 80000): TaxSource => {
  const s = stock(archive, payments, [tenancy('A', { end, baseRents: [{ from: '2024-01', monthlyCents: baseCents }] })])
  return {
    ...s, units: s.units.map((u) => ({ ...u, localRents: RENTS })),
    costItems: [...s.costItems, { id: 'r', propertyId: H, period: calendarPeriod(2026), category: 'Nicht umlagefähig', description: 'Reparatur', amountCents: 1000000, key: 'area' }],
  }
}
// M1: Entgelt und ortsübliche Miete über denselben Zeitraum. Maßstab der Quote ist derselbe Bestand mit Auszug am Übergang,
// nicht der Kürzung: Nach dem Übergang gibt es keinen Leerstand des bisherigen Vermieters.
test('Verbilligte Vermietung: die Quote zählt auf beiden Seiten nur die Monate vor dem Übergang', () => {
  const own = months('A', [1, 2, 3, 4, 5, 6])
  for (const base of [80000, 10000]) {
    const moved = taxReportFor(cheapStock(null, '2026-06-30', own, base), H, 2026)
    for (const payments of [own, [...own, pay('A', '2026-08-02'), pay('A', '2026-09-02', 150000)]]) {
      const r = taxReportFor(cheapStock(sold('2026-06-30'), null, payments, base), H, 2026)
      assert.deepEqual(r.cheapRent?.units.map(quoteParts), moved.cheapRent?.units.map(quoteParts), `${base}: Quote`)
    }
    assert.equal(moved.cheapRent?.units[0]?.tenancies[0]?.verdict, base === 80000 ? 'paid' : 'split')
  }
})

// S1: In der Abrechnung gelten nur Monate vor dem Übergang als offen; die danach stehen laut Vertrag an, auch was der
// Mieter an den Erwerber gezahlt hat.
test('Abrechnung des laufenden Zeitraums: nur Vorauszahlungen vor dem Übergang können offen sein', () => {
  const full = computeSettlement(at(stock(sold('2026-06-30'), half.filter((p) => p.tenancyId === 'A'), [tenancy('A')])), TODAY)
  assert.deepEqual(full.prepaymentArrears ?? [], [])
  assert.ok(!full.notices.some((n) => n.code === 'prepayment.arrears'))
  const hint = full.notices.find((n) => n.code === 'prepayment.transfer') ?? assert.fail('Hinweis fehlt')
  assert.equal(hint.level, 'hint')
  assert.match(hint.text, /ab Juli 2026.*Erwerber.*Kaufvertrag/)
  assert.ok(!computeSettlement(at(stock(null, half)), TODAY).notices.some((n) => n.code === 'prepayment.transfer'))
  assert.ok(!computeSettlement(at(stock(sold('2026-06-30', 'selbstgenutzt'), half)), TODAY).notices.some((n) => n.code === 'prepayment.transfer'))
  // Der Juni fehlt ganz: 200 € offen, die Hälfte des Jahres danach ist angenommen
  const june = computeSettlement(at(stock(sold('2026-06-30'), months('A', [1, 2, 3, 4, 5]), [tenancy('A')])), TODAY)
  assert.deepEqual(june.prepaymentArrears, [{
    tenancyId: 'A', tenantName: 'A', unitName: 'uA', agreedCents: 240000, paidCents: 220000, openCents: 20000,
    recordedCents: 100000, assumedCents: 120000, assumedFrom: '2026-07', assumedBy: 'acquirer',
  }])
  const text = june.notices.find((n) => n.code === 'prepayment.arrears')?.text ?? ''
  assert.match(text, /ab Juli 2026 gehen die Vorauszahlungen in der Regel an den Erwerber/)
  assert.doesNotMatch(text, /anderes Programm/)
})

test('Mit „Gezahlte ansetzen“ abgeschlossen: der fehlende Juni steckt im Saldo, nachgezahlt mindert er den Posten', () => {
  const statement = (credited: number) => ({ label: '2026', months: Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`), covers: () => true, closed: true, sentAt: '2027-02-01', closedAt: '2027-02-01T10:00:00Z', deadline: '2027-12-31', credited: new Map([['A', credited]]), owner: '2026-01' })
  const asOf = { asOf: '2027-06-01' }
  const view = (payments: Payment[], credited: number) => {
    const s = at(stock(sold('2026-06-30'), payments, [tenancy('A')]), 2027)
    return { later: [...laterPrepayments(s, [statement(credited)], asOf.asOf)], notDemandable: rentLedger(s, { ...asOf, statements: [statement(credited)] }).rows[0]?.notDemandable.map((n) => [n.reason, n.cents]) }
  }
  const five = months('A', [1, 2, 3, 4, 5])
  assert.deepEqual(view(five, 220000), { later: [], notDemandable: [['inStatement', 20000]] })
  assert.deepEqual(view(five, 240000), { later: [], notDemandable: [['creditedAsPaid', 20000]] })
  assert.deepEqual(view([...five, pay('A', '2027-03-01', 20000, { designatedMonth: '2026-06' })], 220000).later, [['2026-01|A', 20000]])
  // #1231: am Tag des Abschlusses gezahlt ist nicht nachgezahlt, auch wenn er kurz nach Mitternacht (in UTC am Vortag) geschah
  const zone = process.env.TZ
  process.env.TZ = 'Europe/Berlin'
  try {
    const paidThen = (closedAt: string) => [...laterPrepayments(at(stock(sold('2026-06-30'), [...five, pay('A', '2027-03-01', 20000, { designatedMonth: '2026-06' })], [tenancy('A')]), 2027), [{ ...statement(220000), closedAt }], asOf.asOf)]
    assert.deepEqual(paidThen('2027-03-01T09:00:00Z'), [])
    assert.deepEqual(paidThen('2027-02-28T23:30:00Z'), [])
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone
  }
})

test('Zahlung nach dem Übergang tilgt einen Rückstand davor: Die Zeile sagt es, „Für Monat“ lässt ihn offen', () => {
  const late = (over: Partial<Payment> = {}) => rowOf(stock(sold('2026-06-30'), [...half, pay('B', '2026-08-02', 100000, over)]), 'B')
  assert.deepEqual([late().rentTransfer?.olderCents, late().arrearsCents], [50000, 0])
  const named = late({ designatedMonth: '2026-08' })
  assert.deepEqual([named.rentTransfer?.olderCents, named.arrearsCents], [undefined, 50000])
  assert.equal(rowOf(stock(sold('2026-06-30'), half), 'B').rentTransfer?.olderCents, undefined)
})

// § 11 Abs. 1 Satz 2 EStG: Ende Dezember gezahlt für den Januar zählt im Januar. Nach dem Übergang nimmt das Mietkonto ohne
// genannten Monat den Monat des Datums, nie einen künftigen; genannt gilt die Regel wie sonst.
test('Zahlung Ende Dezember nach dem Übergang: im Jahr des Eingangs, mit „Für Monat“ Januar im Folgejahr', () => {
  const income = (year: number, over: Partial<Payment>) => {
    const i = taxReportFor(stock(sold('2026-06-30'), [...half, pay('A', '2026-12-29', 100000, over)]), H, year).income
    return i.received?.totalCents ?? 0
  }
  assert.equal(income(2026, {}) - income(2026, { designatedMonth: '2027-01' }), 100000)
  assert.equal(income(2027, { designatedMonth: '2027-01' }), 100000)
  assert.equal(income(2027, {}), 0)
})

test('Steuer: Übergang und danach eingegangene Miete stehen am Bericht, die Jahre davor nennen ihn nicht', () => {
  const s = stock(sold('2026-06-30'), [...half, pay('A', '2026-08-02', 80000)])
  assert.deepEqual(taxReportFor(s, H, 2026).income.rentTransfer, { from: '2026-07', lateCents: 80000 })
  assert.equal(taxReportFor(s, H, 2025).income.rentTransfer, undefined)
  // B tilgt mit 500 € seinen Rückstand vom Juni, das ist Miete des bisherigen Vermieters
  const b = stock(sold('2026-06-30'), [...half, pay('B', '2026-08-02', 80000)])
  assert.equal(taxReportFor(b, H, 2026).income.rentTransfer?.lateCents, 30000)
})

// Gegenprüfung: Die Kürzung gilt für den ganzen Besitz im Jahr. Die Zeit nach dem Übergang ist kein Leerstand.
test('Verbilligte Vermietung, Verkauf im Jahr: gekürzt wird mit der Quote über die ganze Besitzzeit', () => {
  const cut = (archive: Archive, over: Partial<Tenancy> = {}) => {
    const s = cheapStock(archive, null, [pay('A', '2026-01-02')], 10000)
    const r = taxReportFor({ ...s, tenancies: s.tenancies.map((t) => ({ ...t, ...over })) }, H, 2026)
    const [u] = r.cheapRent?.units ?? []
    const [t] = u?.tenancies ?? []
    if (!u || !t) return assert.fail('keine Quote')
    // Bei einem Verkauf kürzt Mietfuchs mit der ungerundeten Quote (#1438), das Blatt nennt ganze Cent: Entgelt (Umlagen und Direktes je
    // höchstens einen halben Cent daneben) und ortsübliche Miete lassen so viel Spielraum, bezogen auf 15.000 €.
    return { u, t, unpaid: 1 - t.entgeltCents / t.comparisonCents, slack: 4 + (archive ? 1500000 * 1.5 / t.comparisonCents : 0), items: r.expenses.items }
  }
  // Reparatur 10.000 € und Grundsteuer 5.000 €, eine Wohnung: ganz vermietet, also Betrag × (1 − Quote)
  for (const archive of [null, sold('2026-01-31'), sold('2026-06-30'), sold('2026-11-30')]) {
    const { u, unpaid, slack, items } = cut(archive)
    assert.ok(Math.abs(u.gratuitousCents - 1500000 * unpaid) <= slack, `${archive?.archivedOn}: ${u.gratuitousCents} statt ${1500000 * unpaid} (± ${slack})`)
    assert.ok(!JSON.stringify(items).includes('auch Leerstand'), String(archive?.archivedOn))
  }
  // Verkauf Ende Januar von Hand: 100 € Miete und 5.000 € ÷ 12 Umlagen auf 1.100 € ortsübliche Miete, 15.000 € × (1 − 516,6667 ÷ 1.100)
  assert.equal(cut(sold('2026-01-31')).u.gratuitousCents, 795455)
  // Leerstand bis März zählt weiter als entgeltlich: 91 von 181 Tagen
  const vacant = cut(sold('2026-06-30'), { start: '2026-04-01' })
  assert.ok(Math.abs(vacant.u.gratuitousCents - 1500000 * vacant.unpaid * 91 / 181) <= vacant.slack, String(vacant.u.gratuitousCents))
  assert.ok(JSON.stringify(vacant.items).includes('auch Leerstand'))
})
