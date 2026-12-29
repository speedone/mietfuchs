// Invarianten zur Mietrendite vor Kosten (#1148, Schritt 1) über zufällige Bestände mit festem Startwert (testing/taxStock.ts):
// Mieterwechsel, Stellplatz, Hauswartvergütung, Inklusivmieten, dazu hier Kauf, Verkauf, Umsatzsteuer und Kaufpreise mit Lücken.
//
// R1 Die Kaltmiete eines Jahres ist die des Mietkontos (`rentLedger`, Kaltmiete und Stellplatz) ohne Umsatzsteuer, nur ab dem Kauf.
// R2 Die Zeile über alle Objekte ist die Summe der Objekte mit Kaufpreis, hat keines einen, die Summe aller Mieten.
// R2a Ein Objekt ohne bekannte Miete (kein Mietverhältnis oder keine Kaltmiete erfasst) zählt in der Zeile nirgends.
// R3 Jedes Objekt, das dem Vermieter im Jahr gehört, zählt in der Summe oder wird genannt.
// Startwerte über INV_FROM/INV_TO, Vorgabe 1 bis 40.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rentLedger } from '../src/calc.ts'
import { propertyReturnOf } from '../src/propertyReturn.ts'
import { snapshotFor, type Snapshot } from '../src/snapshot.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { returnRows, type PropertyReturn } from '../../shared/propertyReturn.ts'
import type { MonthVat } from '../../shared/types.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, withPaymentVariety } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const FROM = Number(process.env.INV_FROM ?? 1)
const TO = Number(process.env.INV_TO ?? 40)
const TODAY = '2029-06-30'
const VAT: MonthVat[] = [{ month: '2020-01', taxable: true, rate: 19, share: 1, onTop: 'yes', fallback: null, wouldBeRate: 19 } as MonthVat]
type Case = { data: PropertyReturn; bought?: string; sold?: string; ledger: (year: number) => number }

function property(seed: number, name: string): Case {
  const rnd = makeRng(seed * 9_973 + 5)
  const base = withPaymentVariety(randomTaxStock(makeRng(seed * 7919)).source, seed, { extras: true })
  const month = (): string => String(1 + Math.floor(rnd() * 9)).padStart(2, '0')
  const bought = rnd() < 0.4 ? `${2022 + Math.floor(rnd() * 4)}-${month()}-${rnd() < 0.5 ? '01' : '16'}` : undefined
  const sold = rnd() < 0.4 ? `${2027 + Math.floor(rnd() * 3)}-${month()}-01` : undefined
  const taxable = new Set(base.tenancies.filter(() => rnd() < 0.3).map((t) => t.id))
  const start = 2020 + Math.floor(rnd() * 5)
  const source = {
    ...base,
    // Mit Umsatzsteuer nur Kaltmiete und Stellplatz, dann ist die Steuer des Mietkontos genau die auf sie
    tenancies: base.tenancies.map((t) => ({
      ...t, start: t.start < `${start}` ? `${start}-01-01` : t.start,
      ...(taxable.has(t.id) ? { costModel: undefined, heatingModel: undefined, prepayments: [], heatingPrepayments: [], flatRates: [] } : {}),
    })).map((t) => (t.end !== null && t.end < t.start ? { ...t, end: null } : t)),
    properties: (base.properties ?? []).map((p) => ({ ...p, ...(bought ? { ownershipTransferOn: bought } : {}), ...(sold ? { archivedOn: sold, archiveReason: 'verkauft' as const } : {}) })),
  } as typeof base
  const withVat = (s: Snapshot): Snapshot => ({ ...s, tenancies: s.tenancies.map((t) => (taxable.has(t.id) ? { ...t, vatMonths: VAT } : t)) })
  const data = { cash: [], ...propertyReturnOf({
    property: { id: TAX_STOCK_PROPERTY, name, ...(rnd() < 0.7 ? { purchasePriceCents: 30_000_000 + seed } : {}), ...(rnd() < 0.7 ? { rentedPurchasePriceCents: 20_000_000 + seed } : {}), archivedOn: sold ?? null },
    snapshot: withVat(snapshotFor(source, TAX_STOCK_PROPERTY, calendarYearPeriod(2029))), today: TODAY, ownCosts: new Map(Array.from({ length: 10 }, (_, i) => 2020 + i).filter(() => rnd() < 0.6).map((y) => [y, { costsCents: 0, financing: [] }])),
  }) }
  // Das Mietkonto kennt den Kauf nicht: Der Mietbeginn steht dafür auf dem Tag des Übergangs. Ohne Zahlungen, denn nach dem Verkauf ist
  // sein Soll, was trotzdem noch einging (#1161)
  const cut = bought === undefined ? { ...source, payments: [] } : { ...source, payments: [], tenancies: source.tenancies.filter((t) => t.end === null || t.end >= bought).map((t) => (t.start < bought ? { ...t, start: bought } : t)) } as typeof source
  const ledger = (year: number): number => rentLedger(withVat(snapshotFor(cut, TAX_STOCK_PROPERTY, calendarYearPeriod(year)))).rows
    .reduce((a, r) => a + r.baseRentYearCents + (r.parkingRentYearCents ?? 0) - (r.sollVatCents ?? 0), 0)
  return { data, ledger, ...(bought ? { bought } : {}), ...(sold ? { sold } : {}) }
}

test('Mietrendite vor Kosten: Miete gleich Mietkonto, Summe gleich Objekte, kein Objekt fehlt wortlos', () => {
  const seen = { bought: 0, sold: 0, named: 0, vacant: 0, unknown: 0 }
  for (let seed = FROM; seed <= TO; seed++) {
    const cases = [property(seed * 3, 'Haus A'), property(seed * 3 + 1, 'Haus B'), property(seed * 3 + 2, 'Haus C')]
    for (const [i, c] of cases.entries()) {
      if (c.bought) seen.bought++
      if (c.sold) seen.sold++
      for (const y of c.data.years) {
        if (y.noTenancy) seen.vacant++
        if (y.gap === 'noTenancy' || y.gap === 'noRent') { seen.unknown++; assert.deepEqual([y.priceCents, y.rentCents], [null, 0]) }
        assert.equal(y.rentCents, c.ledger(y.year), `Startwert ${seed}, Objekt ${i}, ${y.year}`)
      }
    }
    const rows = returnRows(cases.map((c) => c.data))
    for (let year = 2020; year <= 2029; year++) {
      const cells = cases.flatMap((c) => c.data.years.filter((y) => y.year === year))
      const row = rows.find((r) => r.year === year)
      if (!row) { assert.equal(cells.length, 0); continue }
      const priced = cells.filter((y) => y.priceCents !== null)
      const known = priced.length > 0 ? priced : cells.filter((y) => y.gap !== 'noTenancy' && y.gap !== 'noRent')
      assert.equal(row.rentCents, known.length > 0 ? known.reduce((a, y) => a + y.rentCents, 0) : null, `Startwert ${seed}, ${year}: Mieten`)
      assert.equal(row.priceCents, priced.length > 0 ? priced.reduce((a, y) => a + (y.priceCents ?? 0), 0) : null, `Startwert ${seed}, ${year}: Kaufpreise`)
      for (const c of cases) {
        // Im Jahr nicht (mehr) im Besitz: vor dem Kauf, nach dem Monat des Übergangs an den Erwerber
        if ((c.bought && Number(c.bought.slice(0, 4)) > year) || (c.sold && Number(c.sold.slice(0, 4)) <= year)) continue
        const own = c.data.years.find((y) => y.year === year)
        if (own && own.priceCents !== null) continue
        seen.named++
        assert.ok(row.notes.join(' ').includes(c.data.propertyName), `Startwert ${seed}, ${year}: ${c.data.propertyName} fehlt wortlos`)
      }
    }
  }
  if (TO - FROM >= 39) for (const k of ['bought', 'sold', 'named', 'vacant', 'unknown'] as const) assert.ok(seen[k] > 3, `zu selten geprüft: ${k} (${seen[k]})`)
})
