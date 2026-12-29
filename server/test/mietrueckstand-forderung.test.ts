// Mietrückstand aus einem anderen Programm, als Forderung gezahlt (#1119, Teil 2): Steuer, Umsatzsteuer, Dateien, Hinweis der
// Abrechnung. Invarianten über zufällige Bestände: Forderung, Zahlungen und Rest gehen auf, und keine Einnahme zählt doppelt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeSettlement, rentLedger, taxReportFor } from '../src/calc.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { surplusYears, surplusYearsCsv } from '../src/surplusYears.ts'
import { taxOverview } from '../src/taxOverview.ts'
import { incomeCsv } from '../src/taxReceipts.ts'
import { arrearsSuperseded, tenantClaimsView, type ClaimStock } from '../src/tenantClaims.ts'
import { isTracked, isTrackedMonth, ledgerTenancy } from '../src/rentAllocation.ts'
import { calendarPeriod, calendarYearPeriod } from '../../shared/period.ts'
import { incomeLines } from '../../shared/taxIncomeLines.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_YEARS, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'
import type { TenantClaimView } from '../../shared/types.ts'

const H = 'h'
type ClaimPayment = NonNullable<TaxSource['claimPayments']>[number]
const pay = (id: string, date: string, amountCents: number, claim = 'forderung:f', tenancyId = 'A'): ClaimPayment => ({ id, tenancyId, date, amountCents, designatedClaim: claim })
const base = (claimPayments: ClaimPayment[], over: Partial<TaxSource> = {}, tenancyOver: Partial<TaxSource['tenancies'][number]> = {}): TaxSource => ({
  properties: [{ id: H, kind: 'mfh', cableBuiltBeforeDec2021: null, rentElsewhereFrom: '2026-01' }],
  units: [{ id: 'uA', propertyId: H, name: 'EG', areaM2: 50, participates: true }],
  tenancies: [{
    id: 'A', unitId: 'uA', tenantName: 'A', persons: 1, personHistory: [], start: '2026-01-01', end: null,
    prepayments: [{ from: '2026-01', monthlyCents: 20000 }], prepaymentOverrides: {}, baseRents: [{ from: '2026-01', monthlyCents: 80000 }], ...tenancyOver,
  }],
  costItems: [{ id: 'g', propertyId: H, period: calendarPeriod(2026), category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 50000, key: 'area' }],
  meters: [], readings: [], payments: [], closedSettlements: [],
  tenantClaims: [{ id: 'f', kind: 'arrears', tenancyId: 'A', date: '2026-06-30', amountCents: 119000, taxable: true }], claimPayments, ...over,
})

test('Steuer: eigene Zeile in Übersicht, Gesamtsicht, Einnahmen.csv und Überschuss je Jahr, auch bei „nicht steuerbar“ gespeicherter Forderung', () => {
  const s = base([pay('p1', '2026-08-01', 40000), pay('p2', '2027-01-03', 30000)])
  const r = taxReportFor(s, H, 2026)
  assert.equal(r.income.received?.arrearsClaimCents, 40000)
  assert.equal(r.income.received?.totalCents, 40000)
  assert.deepEqual([incomeLines(r)?.arrearsClaims, incomeLines(r)?.claims, incomeLines(r)?.totalCents], [40000, undefined, 40000])
  assert.match(incomeCsv(r), /Mietrückstände, als Forderung gezahlt;.*400,00/)
  assert.equal(taxReportFor(s, H, 2027).income.received?.arrearsClaimCents, 30000, 'keine Zehn-Tage-Regel für eine Forderung')
  const props = [{ id: H, name: 'Haus', kind: 'mfh' as const }]
  assert.equal(taxOverview(s, props, 2026).totals.incomeLines.arrearsClaims, 40000)
  assert.match(surplusYearsCsv(surplusYears(s, props, 2027, taxReportFor), { kind: 'all' }), /2026;Alle Objekte;[^\r]*400,00/)
  const odd = base([pay('p1', '2026-08-01', 40000)], { tenantClaims: [{ id: 'f', kind: 'arrears', tenancyId: 'A', date: '2026-06-30', amountCents: 119000, taxable: false }] })
  assert.deepEqual([taxReportFor(odd, H, 2026).income.received?.arrearsClaimCents, taxReportFor(odd, H, 2026).income.received?.claimsNotTaxedCents], [40000, undefined])
})

test('Umsatzsteuer: höchstens enthaltener Betrag nur bei einem Mietverhältnis mit Umsatzsteuer', () => {
  assert.equal(taxReportFor(base([pay('p', '2026-08-01', 119000)]), H, 2026).income.received?.arrearsClaimVatCents, undefined)
  const shop = base([pay('p', '2026-08-01', 119000)], { units: [{ id: 'uA', propertyId: H, name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }], landlordVatStatus: [{ from: '2025-01-01', status: 'regular' }] },
    { vat: [{ from: '2026-01', treatment: 'opted', onTop: 'yes', amountsBasis: 'net', optedAreaM2: null, endReason: null, consentOn: null }] })
  const snapshot = snapshotFor(shop, H, calendarYearPeriod(2026))
  assert.ok((snapshot.tenancies[0]?.vatMonths ?? []).some((m) => m.taxable), 'der Bestand rechnet mit Umsatzsteuer')
  assert.equal(taxReportFor(shop, H, 2026).income.received?.arrearsClaimVatCents, 19000)
})

test('Umsatzsteuer (Durchsicht K3, K4): irgendein Monat bis zum Stand mit Umsatzsteuer zählt, und die Gesamtsicht nennt sie auch', () => {
  // Optiert bis März, Stand 30.06.: Der Monat des Stands ist ohne, der Rückstand kann aus dem März sein
  const vat = (from: string, treatment: 'opted' | 'exempt') => ({ from, treatment, onTop: treatment === 'opted' ? 'yes' as const : 'unknown' as const, amountsBasis: 'net' as const, optedAreaM2: null, endReason: null, consentOn: null })
  const shop = (steps: ReturnType<typeof vat>[]) => base([pay('p', '2026-08-01', 119000)], { units: [{ id: 'uA', propertyId: H, name: 'Laden', areaM2: 50, participates: true, kind: 'gewerbe' }], landlordVatStatus: [{ from: '2025-01-01', status: 'regular' }] }, { vat: steps })
  const ended = shop([vat('2026-01', 'opted'), vat('2026-04', 'exempt')])
  assert.equal(taxReportFor(ended, H, 2026).income.received?.arrearsClaimVatCents, 19000)
  assert.equal(taxReportFor(shop([vat('2026-01', 'exempt'), vat('2026-08', 'opted')]), H, 2026).income.received?.arrearsClaimVatCents, undefined, 'erst nach dem Stand')
  const props = [{ id: H, name: 'Haus', kind: 'mfh' as const }]
  assert.equal(taxOverview(ended, props, 2026).totals.arrearsClaimVatCents, 19000)
  assert.equal(taxOverview(base([pay('p', '2026-08-01', 119000)]), props, 2026).totals.arrearsClaimVatCents, undefined)
})

test('Abrechnung (Durchsicht S2): Mit angepassten Vorauszahlungen meldet sie, wenn auf den Rückstand gezahlt wurde', () => {
  const notice = (s: TaxSource) => computeSettlement(snapshotFor(s, H, calendarYearPeriod(2026)), { asOf: '2027-02-01' }).notices.find((n) => n.code === 'prepayment.elsewhere-arrears')
  const adjusted = { prepaymentOverrides: { '2026-01': 100000 } }
  assert.equal(notice(base([], {}, adjusted)), undefined, 'ohne Zahlung bleibt die Anpassung, wie sie ist')
  assert.match(notice(base([pay('p', '2026-08-01', 40000)], {}, adjusted))?.text ?? '', /400,00\s€ gezahlt.*Prüfen Sie den angepassten Betrag/)
  assert.match(notice(base([pay('p', '2026-08-01', 119000)], {}, adjusted))?.text ?? '', /1\.190,00\s€ gezahlt/, 'auch ganz gezahlt')
})

test('Abrechnung: Der Hinweis nennt nur den offenen Rest und verschwindet, wenn der Rückstand gezahlt ist', () => {
  const notice = (s: TaxSource) => computeSettlement(snapshotFor(s, H, calendarYearPeriod(2026)), { asOf: '2027-02-01' }).notices.find((n) => n.code === 'prepayment.elsewhere-arrears')
  assert.match(notice(base([]))?.text ?? '', /1\.190,00\s€/)
  assert.match(notice(base([pay('p', '2026-08-01', 40000)]))?.text ?? '', /790,00\s€/)
  assert.equal(notice(base([pay('p', '2026-08-01', 119000)])), undefined)
})

test('Invariante: Forderung = Zahlungen + Verrechnungen + Rest; jede Zahlung zählt in genau einem Jahr und nur in der Zeile der Mietrückstände; das Mietkonto bleibt', () => {
  let cases = 0
  for (let seed = 1; seed <= 40; seed++) {
    const rng = makeRng(seed + 500)
    const plain = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: seed % 2 === 0 })
    const ownUnits = new Set(plain.units.filter((u) => u.propertyId === TAX_STOCK_PROPERTY).map((u) => u.id))
    const tenants = plain.tenancies.filter((t) => ownUnits.has(t.unitId))
    const properties = (plain.properties ?? []).map((p) => (p.id === TAX_STOCK_PROPERTY ? { ...p, rentElsewhereFrom: '2024-01' } : p))
    const tenantClaims = tenants.map((t, i) => ({ id: `f${i}`, kind: 'arrears' as const, tenancyId: t.id, date: '2024-06-30', amountCents: 1 + Math.floor(rng() * 300000), taxable: true, reason: 'Stand' }))
    const claimPayments: ClaimPayment[] = tenantClaims.flatMap((c, i) => Array.from({ length: Math.floor(rng() * 4) }, (_, k) =>
      pay(`c${i}-${k}`, `${TAX_STOCK_YEARS[Math.floor(rng() * TAX_STOCK_YEARS.length)]}-0${1 + Math.floor(rng() * 9)}-15`, 1 + Math.floor(rng() * 60000), `forderung:${c.id}`, c.tenancyId)))
    const depositPaymentIds = claimPayments.filter(() => rng() < 0.5).map((p) => p.id)
    const without: TaxSource = { ...plain, properties, tenantClaims, claimPayments: [], depositPaymentIds: [] }
    const paid: TaxSource = { ...without, claimPayments, depositPaymentIds }
    const views: TenantClaimView[] = tenantClaimsView(paid as unknown as ClaimStock, TAX_STOCK_PROPERTY).claims.filter((c) => c.kind === 'arrears')
    assert.equal(views.length, tenantClaims.length)
    for (const v of views) {
      assert.equal(v.payable, true)
      const offset = v.payments.filter((p) => p.fromDeposit).reduce((a, p) => a + p.cents, 0)
      const direct = v.payments.filter((p) => !p.fromDeposit).reduce((a, p) => a + p.cents, 0)
      assert.equal(v.amountCents, direct + offset + v.openCents, `Startwert ${seed}`)
    }
    let counted = 0
    for (const year of TAX_STOCK_YEARS) {
      const where = `Startwert ${seed}, ${year}`
      const [a, b] = [taxReportFor(without, TAX_STOCK_PROPERTY, year), taxReportFor(paid, TAX_STOCK_PROPERTY, year)]
      const own = claimPayments.filter((p) => p.date.startsWith(String(year))).reduce((x, p) => x + p.amountCents, 0)
      counted += b.income.received?.arrearsClaimCents ?? 0
      assert.equal(b.income.received?.arrearsClaimCents ?? 0, own, where)
      assert.equal((b.income.received?.totalCents ?? 0) - (a.income.received?.totalCents ?? 0), own, `${where}: Summe`)
      assert.equal((b.surplusReceivedCents ?? 0) - (a.surplusReceivedCents ?? 0), own, `${where}: Überschuss`)
      assert.equal(incomeLines(b)?.totalCents, b.income.received?.totalCents, `${where}: Zeilen`)
      const { arrearsClaims: _own, totalCents: _total, ...rest } = incomeLines(b) ?? assert.fail(where)
      const { totalCents: _before, ...before } = incomeLines(a) ?? assert.fail(where)
      assert.deepEqual(rest, before, `${where}: übrige Zeilen`)
      const ledger = (s: TaxSource) => rentLedger(snapshotFor(s, TAX_STOCK_PROPERTY, calendarYearPeriod(year)), { asOf: `${year}-12-31` })
      assert.deepEqual(ledger(paid), ledger(without), `${where}: Mietkonto`)
      cases++
    }
    assert.equal(counted, claimPayments.reduce((x, p) => x + p.amountCents, 0), `Startwert ${seed}: jede Zahlung genau einmal`)
  }
  assert.ok(cases > 40)
})

test('Invariante (Durchsicht S3): abgelöst ist ein Rückstand genau dann, wenn das Mietkonto dieses Mietverhältnisses seinen Monat führt', () => {
  const seen = { superseded: 0, before: 0, noAccount: 0 }
  for (let seed = 1; seed <= 60; seed++) {
    const rng = makeRng(seed + 900)
    const plain = withPaymentVariety(randomTaxStock(makeRng(seed)).source, seed, { extras: false })
    const [first, last] = [TAX_STOCK_YEARS[0] ?? 2024, TAX_STOCK_YEARS[TAX_STOCK_YEARS.length - 1] ?? 2024]
    const day = (): string => `${first + Math.floor(rng() * (last - first + 1))}-${String(1 + Math.floor(rng() * 12)).padStart(2, '0')}`
    const from = day()
    // Nur Zahlungen ab einem zufälligen Monat, damit es Zeiten vor dem Konto gibt
    const begin = day()
    const payments = plain.payments.filter((p) => p.date.slice(0, 7) >= begin)
    const ownUnits = new Set(plain.units.filter((u) => u.propertyId === TAX_STOCK_PROPERTY).map((u) => u.id))
    const tenants = plain.tenancies.filter((t) => ownUnits.has(t.unitId))
    const s: TaxSource = { ...plain, payments, properties: (plain.properties ?? []).map((p) => (p.id === TAX_STOCK_PROPERTY ? { ...p, rentElsewhereFrom: from } : p)) }
    const snapshot = snapshotFor(s, TAX_STOCK_PROPERTY, calendarYearPeriod(Number(from.slice(0, 4))))
    const own = snapshot.payments
    if (!own.some((p) => (p.kind ?? 'rent') === 'rent' && p.amountCents > 0)) continue
    for (const t of tenants) {
      const month = day()
      if (month < t.start.slice(0, 7) || (t.end !== null && month > t.end.slice(0, 7))) continue
      const led = ledgerTenancy({ ...t, rentElsewhereFrom: from }, own, Number(from.slice(0, 4)), tenants)
      const expected = isTracked(led) && isTrackedMonth(led, month)
      const actual = arrearsSuperseded({ tenancyId: t.id, date: `${month}-15` }, from, own.map((p) => ({ ...p, kind: p.kind ?? ('rent' as const) })), tenants)
      assert.equal(actual, expected, `Startwert ${seed}, ${t.id}, ${month}, Konto ${led.start} bis ${led.end}, Wechsel ${from}`)
      if (actual) seen.superseded++
      else if (!isTracked(led)) seen.noAccount++
      else if (month < led.start.slice(0, 7)) seen.before++
    }
  }
  assert.ok(seen.superseded > 5 && seen.before > 0 && seen.noAccount > 0, JSON.stringify(seen))
})
