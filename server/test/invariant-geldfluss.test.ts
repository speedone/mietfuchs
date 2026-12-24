// Invarianten zum Geldfluss vor Finanzierung (#1148, Schritt 2) über zufällige Bestände mit festem Startwert (testing/taxStock.ts):
// Kalenderjahr und eigener Rhythmus, Heizanlagen, Eigennutzung, Gutschriften, Rücklage, Verteilung nach § 82b EStDV, Zahlungen
// jeder schiefen Art, dazu hier Zinsen und Raten, Entnahmen, Zahlungsdaten, Kauf und Verkauf.
//
// G1 Einnahmen minus Kosten ist der Geldfluss, und die Zeilen ergeben beides.
// G2 Zahlungen laut Mietkonto + vorher Verrechnetes = `paidCents` der Steuerübersicht = die Zahlungen des Jahres nach Datum.
// G3 „Kosten laut Steuerübersicht“ = `expenses.totalCents`, die Zuführung = `reserveContributionCents`.
// G4 Keine Position doppelt oder verloren: Über alle Jahre zählt jede erfasste Position mit ihrem Betrag genau einmal; die Kosten eines
//    Jahres sind die Summe der einzeln eingeordneten Positionen, hier unabhängig nachgerechnet.
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 60.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cashFlowOf } from '../src/cashFlow.ts'
import { caretakerOffsetsAsOf } from '../src/caretaker.ts'
import { snapshotFor } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { taxReportFor } from '../src/calc.ts'
import { cashRows, COST_LINES, costsOf, flowOf, INCOME_LINES, incomeOf } from '../../shared/cashFlow.ts'
import { makeRng, randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety, type TaxSource } from '../testing/taxStock.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 60)
const TODAY = '2032-12-31'
const FINANCE = ['Darlehenszinsen Bank', 'Kreditrate', 'Tilgung Darlehen']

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
  const seen = { financing: 0, withdrawal: 0, private: 0, reserve: 0, beforePurchase: 0, costsBeforePurchase: 0, acquirer: 0, offsetBefore: 0, refunds: 0, yearBefore: 0 }
  for (let seed = FROM; seed <= TO; seed++) {
    const source = stock(seed)
    const bought = (source.properties?.[0] as { ownershipTransferOn?: string } | undefined)?.ownershipTransferOn
    const { years } = cashFlowOf({ source, propertyId: TAX_STOCK_PROPERTY, today: TODAY, reportOf: (y) => taxReportFor(source, TAX_STOCK_PROPERTY, y, undefined, { asOf: TODAY }) })
    let counted = 0
    for (const y of years) {
      const at = `Startwert ${seed}, ${y.year}`
      if (!y.ok) assert.fail(`${at}: ${y.error}`)
      const l = y.lines
      for (const k of Object.keys(seen) as (keyof typeof seen)[]) if (k !== 'yearBefore' && l[k] !== 0) seen[k]++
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
        const out = i.category === 'Entnahme Erhaltungsrücklage' || beforeYear || (c?.paidOn != null && bought !== undefined && c.paidOn < bought) || FINANCE.some((f) => i.description.startsWith(f))
        return a + (out ? 0 : i.amountCents - i.privateCents)
      }, 0)
      const reservePrivate = beforeYear ? l.reserve : r.totalAreaM2 > 0 ? Math.round((l.reserve * r.selfUsedAreaM2) / r.totalAreaM2) : 0
      assert.equal(costsOf(l), byItem + l.reserve - reservePrivate, `${at}: Kosten je Position`)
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
