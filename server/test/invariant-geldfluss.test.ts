// Invarianten zum Geldfluss vor Finanzierung (#1148, Schritt 2) über zufällige Bestände mit festem Startwert (testing/taxStock.ts):
// Kalenderjahr und eigener Rhythmus, Heizanlagen, Eigennutzung, Gutschriften, Rücklage, Verteilung nach § 82b EStDV, Zahlungen
// jeder schiefen Art, dazu hier Zinsen und Raten, Entnahmen, Zahlungsdaten, Kauf und Verkauf.
//
// G1 Einnahmen minus Kosten ist der Geldfluss, und die Zeilen ergeben beides.
// G2 Zahlungen laut Mietkonto + vorher Verrechnetes = `paidCents` der Steuerübersicht = die Zahlungen des Jahres nach Datum.
// G3 „Kosten laut Steuerübersicht“ = `expenses.totalCents`, die Zuführung = `reserveContributionCents`.
// G4 Keine Position doppelt oder verloren: Über alle Jahre zählt jede erfasste Position mit ihrem Betrag genau einmal; die Kosten eines
//    Jahres sind die Summe der einzeln eingeordneten Positionen, hier unabhängig nachgerechnet.
// G5 Zuordnungen zur Finanzierung verschieben eine Position, verlieren sie aber nie; nach Raten bleibt der Geldfluss minus Raten,
//    Sondertilgung und andere Finanzierungskosten. Teile aller Objekte und der private Teil ergeben auf den Cent das Darlehen,
//    auch wo es geschätzt ist; dann zählt die Schätzung nur auf Wunsch und nie neben einem Wert der Bank.
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 60.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashFlowOf } from '../src/cashFlow.ts'
import { caretakerOffsetsAsOf } from '../src/caretaker.ts'
import type { ItemFinancing, Loan } from '../../shared/types.ts'
import { loanEstimatesOf, loanFlowsOf } from '../src/loanFlow.ts'
import { estimateLoanYears } from '../../shared/loanEstimate.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { taxReportFor } from '../src/calc.ts'
import { cashRows, COST_LINES, costsOf, flowOf, INCOME_LINES, incomeOf } from '../../shared/cashFlow.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)
const TODAY = '2032-12-31'
const FINANCE = ['Darlehenszinsen Bank', 'Kreditrate', 'Tilgung Darlehen']

// Zuordnungen zu einem Teil der Positionen und ein Darlehen, geteilt auf das Objekt, ein zweites und den privaten Rest
function financing(seed: number, source: TaxSource): { loans: Loan[]; decisions: ItemFinancing[] } {
  const rnd = makeRng(seed * 3_571 + 11)
  const cents = (max: number): number => Math.floor(rnd() * max)
  const parts = (): Loan['splits'][number]['parts'] => [{ propertyId: TAX_STOCK_PROPERTY, unitId: null, amountCents: 1 + cents(5_000_000) }, { propertyId: 'anderes', unitId: null, amountCents: 1 + cents(5_000_000) }]
  const loan: Loan = {
    id: 'l', label: 'Kauf', lender: null, iban: null, amountCents: 10_000_000 + cents(2) * 77, paidOutOn: '2020-01-01', firstPaymentOn: null, endsOn: null, note: null, files: [],
    terms: [{ validFrom: null, rateMilli: cents(6_000), paymentCents: 60_000 + cents(100_000), repaymentKind: rnd() < 0.7 ? 'annuity' : 'linear', fixedUntil: null }],
    splits: [{ validFrom: null, parts: parts() }, ...(rnd() < 0.5 ? [{ validFrom: `2026-0${1 + cents(9)}-15`, parts: parts() }] : [])],
    years: Array.from({ length: 14 }, (_, i) => ({ year: 2020 + i, interestCents: cents(999_999), principalCents: cents(999_999), balanceCents: null })).filter(() => seed % 2 === 0 || rnd() < 0.5),
    repayments: [{ id: 'e', kind: 'extra', date: '2026-08-01', amountCents: 1 + cents(99_999), newLoanId: null }, { id: 'g', kind: 'grant', date: '2025-08-01', amountCents: 5, newLoanId: null }],
  }
  const decisions = source.costItems.filter((c) => c.category === 'Nicht umlagefähig' && rnd() < 0.5).map((c): ItemFinancing => {
    const decision = (['interest', 'other', 'none'] as const)[cents(3)] ?? 'none'
    return { costItemId: c.id, decision, loanId: decision === 'interest' ? 'l' : null }
  })
  return { loans: [loan], decisions }
}

function stock(seed: number): TaxSource {
  const rnd = makeRng(seed * 6_151 + 7)
  const base = withPaymentVariety(randomTaxStock(makeRng(seed * 7919)).source, seed, { extras: seed % 2 === 0 })
  const bought = rnd() < 0.45 ? `${2023 + Math.floor(rnd() * 3)}-0${1 + Math.floor(rnd() * 9)}-15` : null
  const sold = rnd() < 0.35 ? `${2027 + Math.floor(rnd() * 2)}-0${1 + Math.floor(rnd() * 9)}-01` : null
  const costItems = base.costItems.map((c, i) => {
    const paidOn = (): string => `${c.period.slice(0, 4)}-0${1 + Math.floor(rnd() * 9)}-10`
    if (c.category === 'Grundsteuer' || c.category === 'Sach- und Haftpflichtversicherung') return rnd() < 0.3 ? { ...c, taxYear: undefined, paidOn: paidOn() } : c
    if (c.category !== 'Nicht umlagefähig') return c
    const r = rnd()
    if (r < 0.35) return { ...c, description: `${FINANCE[i % 3]} ${c.period}` }
    if (r < 0.55) return { ...c, category: 'Entnahme Erhaltungsrücklage' }
    if (r < 0.8) return { ...c, taxYear: undefined, paidOn: paidOn() }
    return r < 0.93 ? { ...c, spreadYears: 3 as const } : c
  })
  return { ...base, costItems, properties: (base.properties ?? []).map((p) => ({ ...p, ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' } : {}) })) } as TaxSource
}

test('Geldfluss: Zeilen, Mietkonto, Steuerübersicht und jede Position stimmen überein', () => {
  const seen = { financing: 0, withdrawal: 0, private: 0, reserve: 0, beforePurchase: 0, costsBeforePurchase: 0, estimates: 0, acquirer: 0, loanInterest: 0, loanOther: 0, offsetBefore: 0, refunds: 0, yearBefore: 0 }
  for (let seed = FROM; seed <= TO; seed++) {
    const source = stock(seed)
    const bought = (source.properties?.[0] as { ownershipTransferOn?: string } | undefined)?.ownershipTransferOn
    const { loans, decisions } = seed % 3 === 0 ? { loans: [], decisions: [] } : financing(seed, source)
    const decisionOf = new Map(decisions.map((d) => [d.costItemId, d.decision]))
    const { years } = cashFlowOf({ source, propertyId: TAX_STOCK_PROPERTY, today: TODAY, loans, decisions, reportOf: (y) => taxReportFor(source, TAX_STOCK_PROPERTY, y, undefined, { asOf: TODAY }) })
    const guesses = loanEstimatesOf(loans, 2020, TODAY)
    let counted = 0
    for (const y of years) {
      const at = `Startwert ${seed}, ${y.year}`
      if (!y.ok) assert.fail(`${at}: ${y.error}`)
      const l = y.lines
      for (const k of Object.keys(seen) as (keyof typeof seen)[]) if (k !== 'yearBefore' && k !== 'estimates' && l[k] !== 0) seen[k]++
      assert.equal(incomeOf(l), INCOME_LINES.reduce((a, k) => a + l[k], 0), at)
      assert.equal(costsOf(l), COST_LINES.reduce((a, k) => a + l[k], 0), at)
      assert.equal(flowOf(l), incomeOf(l) - costsOf(l), at)
      const r = taxReportFor(source, TAX_STOCK_PROPERTY, y.year, undefined, { asOf: TODAY })
      assert.equal(l.rent + l.backPayments + l.refunds + l.offsetBefore, r.income.paidCents, `${at}: Mietkonto`)
      const ledger = caretakerOffsetsAsOf(snapshotFor(source, TAX_STOCK_PROPERTY, calendarYearPeriod(y.year)).payments, TODAY).filter((p) => p.date.startsWith(`${y.year}-`))
      assert.equal(l.rent + l.backPayments + l.refunds, ledger.reduce((a, p) => a + p.amountCents, 0), `${at}: Zahlungen des Mietkontos samt Verrechnungen`)
      const caretaker = source.tenancies.some((t) => (t.caretakerFees ?? []).length > 0)
      if (!caretaker) assert.equal(l.rent + l.backPayments + l.refunds, source.payments.filter((p) => p.date.startsWith(`${y.year}-`)).reduce((a, p) => a + p.amountCents, 0), `${at}: Zahlungen nach Datum`)
      assert.equal(l.taxCosts, r.expenses.totalCents, `${at}: Kosten der Steuer`)
      assert.equal(l.reserve, r.reserveContributionCents, `${at}: Zuführung`)
      const beforeYear = bought !== undefined && y.year < Number(bought.slice(0, 4))
      if (beforeYear) { seen.yearBefore++; assert.equal(flowOf(l), 0, `${at}: vor dem Kauf zählt nichts`) }
      // Abgeleitete Zeilen (Ausgleich beim Betriebsstrom) sind keine Position und lassen sich nicht öffnen
      const derived = beforeYear ? r.expenses.items.filter((i) => !source.costItems.some((c) => c.id === i.costItemId)).reduce((a, i) => a + i.amountCents, 0) : 0
      assert.equal((y.beforePurchase ?? []).reduce((a, i) => a + i.cents, 0) + derived + l.costsBeforePurchase, 0, `${at}: jede Position vor dem Übergang genannt`)
      const byItem = r.expenses.items.reduce((a, i) => {
        const c = source.costItems.find((x) => x.id === i.costItemId)
        const decision = decisionOf.get(i.costItemId)
        const out = i.category === 'Entnahme Erhaltungsrücklage' || decision === 'interest' || decision === 'other' || beforeYear || (c?.paidOn != null && bought !== undefined && c.paidOn < bought) || (decision === undefined && FINANCE.some((f) => i.description.startsWith(f)))
        return a + (out ? 0 : i.amountCents - i.privateCents)
      }, 0)
      const reservePrivate = beforeYear ? l.reserve : r.totalAreaM2 > 0 ? Math.round((l.reserve * r.selfUsedAreaM2) / r.totalAreaM2) : 0
      assert.equal(costsOf(l), byItem + l.reserve - reservePrivate, `${at}: Kosten je Position`)
      assert.equal((y.decided ?? []).reduce((a, d) => a + d.cents, 0) + l.loanInterest + l.loanOther, 0, `${at}: jede zugeordnete Position genannt`)
      const row = cashRows([{ name: 'A', years: [y] }])[0]
      const rate = loans[0]?.years.find((x) => x.year === y.year)
      const paid = loans[0]?.repayments.filter((x) => x.kind === 'extra' && x.date.startsWith(`${y.year}-`)).reduce((a, x) => a + x.amountCents, 0) ?? 0
      const here = y.loans?.[0]
      const there = loanFlowsOf(loans, 'anderes', y.year)[0]
      if (rate) {
        assert.equal([here, there].reduce((a, f) => a + (f?.interestCents ?? 0) + (f?.principalCents ?? 0) + (f?.extraCents ?? 0), 0) + (here?.restCents ?? 0), (rate.interestCents ?? 0) + (rate.principalCents ?? 0) + paid, `${at}: Teile und Rest ergeben die Rate`)
        assert.equal(here?.restCents, there?.restCents, at)
      }
      const guess = loans[0] ? estimateLoanYears(loans[0], 2020, TODAY).years.find((x) => x.year === y.year) : undefined
      const counting = cashRows([{ name: 'A', years: [y] }], false, true)[0]
      if (rate) {
        assert.equal(here?.estimate, undefined, `${at}: neben der Bank keine Schätzung`)
        assert.deepEqual(counting, row, at)
      } else if (guess?.source === 'estimate') {
        const [mine, other] = [here?.estimate, loanFlowsOf(loans, 'anderes', y.year, guesses)[0]?.estimate]
        if (!mine || !other || 'reason' in mine || 'reason' in other) assert.fail(`${at}: Schätzung fehlt`)
        assert.equal(mine.interestCents + mine.principalCents + other.interestCents + other.principalCents + mine.restCents + (here?.extraCents ?? 0) + (there?.extraCents ?? 0), guess.interestCents + guess.principalCents + paid, `${at}: Teile und Rest ergeben die geschätzte Rate`)
        assert.equal(mine.restCents, other.restCents, at)
        assert.deepEqual([row?.after?.leftCents, row?.after?.origin], [null, null], `${at}: ohne Wunsch keine Schätzung`)
        assert.equal(counting?.after?.origin, 'estimate', at)
        if (y.gap === undefined) assert.equal(counting?.after?.leftCents, flowOf(l) - mine.interestCents - mine.principalCents - (here?.extraCents ?? 0) - (y.financingCosts?.cents ?? 0), `${at}: nach geschätzten Raten`)
        seen.estimates++
      }
      if (y.gap === undefined && (rate || !here)) assert.equal(row?.after?.leftCents, flowOf(l) - (here?.interestCents ?? 0) - (here?.principalCents ?? 0) - (here?.extraCents ?? 0) - (y.financingCosts?.cents ?? 0), `${at}: nach Raten`)
      // Was weder durch einen Jahreswert ersetzt noch privat ist, geht nach den Raten ab
      const later = (y.decided ?? []).filter((d) => d.decision === 'other' || !here).reduce((a, d) => a + d.cents, 0)
      assert.equal((y.financingCosts?.cents ?? 0) + (y.financingCosts?.privateCents ?? 0), later, `${at}: andere Finanzierungskosten`)
      counted += l.taxCosts + l.reserve - (r.operatingPowerBalanceCents ?? 0)
    }
    // Die Ausgleichszeile beim Betriebsstrom ist keine erfasste Position
    assert.equal(counted, source.costItems.reduce((a, c) => a + c.amountCents, 0), `Startwert ${seed}: jede Position genau einmal`)
    for (const row of cashRows([{ name: 'A', years }, { name: 'B', years }])) {
      const one = years.find((y) => y.year === row.year)
      if (one?.ok && one.gap === undefined) assert.equal(row.flowCents, 2 * flowOf(one.lines), `Startwert ${seed}, ${row.year}: Summe zweier Objekte`)
    }
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(TO - FROM < 59 || n >= 2, `zu selten geprüft: ${k} (${n})`)
})
