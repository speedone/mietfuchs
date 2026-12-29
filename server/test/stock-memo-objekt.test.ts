// Gemerktes je Objekt (#651): Nach einem Schreiben bleibt, was ein anderes Objekt betrifft. Abrechnung, Verbrauch und
// Steuer eines Objekts rechnen aus dessen Ausschnitt des Bestands (`propertySliceOf`); gleicht der Ausschnitt dem vorigen
// Feld für Feld, ist es derselbe Gegenstand und das daran Gemerkte gilt weiter.
//
// Geprüft wird vor allem das Wichtigste: **Jedes gemerkte Ergebnis gleicht dem frisch gerechneten**, über zufällige
// Schreibvorgänge an zufälligen Objekten mit festem Startwert, einmal am nachgebauten Bestand (Sammlung neu gelesen =
// neue Gegenstände) und einmal an einer echten Datenbank mit `readStock`.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { computeSettlement, consumptionOverview, rentLedger, taxReportFor } from '../src/calc.ts'
import { ledgerStatementsFor, type ClosedForLedger } from '../src/ledgerStatements.ts'
import { narrowToProperty, snapshotFor } from '../src/snapshot.ts'
import { booksFuelOfStock, consumptionOfStock, keptSliceIds, laterPrepaymentsOfProperty, offsetOpenOfStock, propertySliceOf, rentIncreaseOverviewOfStock, rentLedgerOfStock, settlementOfStock, taxReportOfStock, unitConsumptionOfStock } from '../src/propertyMemo.ts'
import { unitConsumption } from '../src/unitConsumption.ts'
import { openBaseRentOf } from '../src/letterOffset.ts'
import { laterPrepayments } from '../src/laterPrepayments.ts'
import { rateInMonth } from '../../shared/monthRate.ts'
import { deepFreeze } from '../src/db/stockCache.ts'
import { readStock } from '../src/db/read.ts'
import { createEntity, createProperty } from '../src/db/repository.ts'
import type { Database } from '../src/db/client.ts'
import type { OpenedDatabase } from '../src/db/open.ts'
import { calendarYearPeriod, periodsBetween, rulesOf } from '../../shared/period.ts'
import { openFreshDatabase } from '../testing/freshDatabase.ts'
import { randomTaxStock, TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, withExtraProperty, withPaymentVariety, withSecondProperty, type TaxSource } from '../testing/taxStock.ts'
import { makeRng } from '../../shared/testing/random.ts'

const DAY = '2027-03-15'
const P3 = 'objekt-3'

// Ein Bestand mit drei Objekten aus dem Generator der Steuer, eingefroren wie aus `readStock`.
function threeProperties(seed: number): TaxSource {
  const two = withSecondProperty(randomTaxStock(makeRng(seed)), makeRng(seed * 31 + 3))
  const three = withExtraProperty(two, makeRng(seed * 37 + 5), P3, 'c-')
  return deepFreeze(withClaims(withPaymentVariety(three.source, seed), makeRng(seed * 41 + 7)))
}

// Zahlungen auf Forderungen (#1035, #900), die `taxReportFor` außerhalb des Schnappschusses liest: je Mietverhältnis
// einige auf eine Kleinreparatur oder eine gespeicherte Forderung (steuerbar oder nicht), ein Teil aus der Kaution.
function withClaims(stock: TaxSource, rnd: () => number): TaxSource {
  const claimPayments: NonNullable<TaxSource['claimPayments']>[number][] = []
  const tenantClaims: NonNullable<TaxSource['tenantClaims']>[number][] = []
  const depositPaymentIds: string[] = []
  for (const [i, t] of stock.tenancies.entries()) {
    const claimId = `fo-${i}`
    tenantClaims.push({ id: claimId, taxable: rnd() < 0.5 })
    for (let n = 0; n < 3; n++) {
      const id = `fz-${i}-${n}`
      const designatedClaim = rnd() < 0.3 ? `kleinreparatur:k-${i}` : `forderung:${claimId}`
      claimPayments.push({ id, tenancyId: t.id, date: `${pick([2025, 2026, 2027], rnd)}-0${1 + n}-15`, amountCents: 1 + Math.floor(rnd() * 9_000), designatedClaim })
      if (rnd() < 0.3) depositPaymentIds.push(id)
    }
  }
  // Eine Forderung, auf die nichts gezahlt ist, und eine Zahlung ohne Mietverhältnis des Bestands.
  tenantClaims.push({ id: 'fo-leer', taxable: false })
  return { ...stock, claimPayments, tenantClaims, depositPaymentIds }
}

// Eine Sammlung „neu gelesen“: alle Einträge neue Gegenstände, wie nach einem Schreiben an ihrer Tabelle.
function reread<K extends keyof TaxSource>(stock: TaxSource, key: K, change: (list: NonNullable<TaxSource[K]>) => NonNullable<TaxSource[K]>): TaxSource {
  const copy = structuredClone(stock[key]) ?? assert.fail(`${String(key)} fehlt im Bestand`)
  return deepFreeze({ ...stock, [key]: change(copy) })
}

const outcome = (run: () => unknown): string => {
  try {
    return JSON.stringify(run())
  } catch (e) {
    return `Fehler: ${e instanceof Error ? e.message : String(e)}`
  }
}

test('Ausschnitt je Objekt: die Sammlungen des Objekts wie `narrowToProperty`, alles andere ganz', () => {
  const stock = threeProperties(3)
  const slice = propertySliceOf(stock, TAX_STOCK_SECOND)
  const narrowed = narrowToProperty(stock, TAX_STOCK_SECOND)
  assert.deepEqual(slice.units, narrowed.units)
  assert.deepEqual(slice.costItems, narrowed.costItems)
  assert.deepEqual(slice.payments, narrowed.payments)
  assert.deepEqual(slice.tenancies, narrowed.tenancies)
  assert.equal(slice.properties, stock.properties, 'die Objekte ganz')
  assert.equal(slice.heatingPlants, stock.heatingPlants, 'die Anlagen ganz')
  assert.deepEqual(Object.keys(slice), Object.keys(stock), 'dieselben Felder in derselben Reihenfolge')
  assert.ok(Object.isFrozen(slice))
})

test('Ausschnitt je Objekt: ein Schreiben an einem anderen Objekt lässt den Ausschnitt und das Gemerkte stehen', () => {
  const before = threeProperties(4)
  const period = calendarYearPeriod(2026)
  const settlement = settlementOfStock(before, TAX_STOCK_PROPERTY, period, DAY)
  const tax = taxReportOfStock(before, TAX_STOCK_PROPERTY, 2026, DAY)
  // Eine Position des dritten Objekts geändert; die Positionen sind danach alle neue Gegenstände.
  const after = reread(before, 'costItems', (items) => items.map((c) => (c.propertyId === P3 ? { ...c, amountCents: c.amountCents + 100 } : c)))
  assert.notEqual(after.costItems, before.costItems)
  assert.equal(propertySliceOf(after, TAX_STOCK_PROPERTY), propertySliceOf(before, TAX_STOCK_PROPERTY), 'derselbe Ausschnitt')
  assert.equal(settlementOfStock(after, TAX_STOCK_PROPERTY, period, DAY), settlement, 'nicht neu gerechnet')
  assert.equal(taxReportOfStock(after, TAX_STOCK_PROPERTY, 2026, DAY), tax, 'nicht neu gerechnet')
  assert.notEqual(propertySliceOf(after, P3), propertySliceOf(before, P3), 'das geänderte Objekt bekommt einen neuen Ausschnitt')
})

test('Ausschnitt je Objekt: ein Schreiben am Objekt selbst rechnet neu', () => {
  const before = threeProperties(5)
  const period = calendarYearPeriod(2026)
  const settlement = settlementOfStock(before, TAX_STOCK_PROPERTY, period, DAY)
  const after = reread(before, 'costItems', (items) => items.map((c, i) => (c.propertyId === TAX_STOCK_PROPERTY && i === 0 ? { ...c, amountCents: c.amountCents + 12_345 } : c)))
  const again = settlementOfStock(after, TAX_STOCK_PROPERTY, period, DAY)
  assert.notEqual(again, settlement)
  assert.equal(JSON.stringify(again), JSON.stringify(computeSettlement(snapshotFor(after, TAX_STOCK_PROPERTY, period), { asOf: DAY })))
})

test('Ausschnitt je Objekt: ein offener Bestand wird nicht gemerkt', () => {
  const open = structuredClone(threeProperties(6))
  const period = calendarYearPeriod(2026)
  assert.notEqual(settlementOfStock(open, TAX_STOCK_PROPERTY, period, DAY), settlementOfStock(open, TAX_STOCK_PROPERTY, period, DAY))
})

// Die Zahlungen auf Forderungen grenzt der Ausschnitt auf die eigenen Mietverhältnisse ein (Integrationsdurchsicht): Eine
// Zahlung in einem anderen Objekt lässt das Gemerkte stehen, eine eigene nicht, und die Steuer bleibt die des Bestands.
test('Ausschnitt je Objekt: Zahlungen auf Forderungen eines anderen Objekts lassen das Gemerkte stehen', () => {
  const stock = threeProperties(7)
  const own = new Set(narrowToProperty(stock, TAX_STOCK_PROPERTY).tenancies.map((t) => t.id))
  const slice = propertySliceOf(stock, TAX_STOCK_PROPERTY)
  assert.ok((slice.claimPayments ?? []).length > 0 && (slice.claimPayments ?? []).every((p) => own.has(p.tenancyId)))
  assert.ok((slice.tenantClaims ?? []).every((c) => c.id !== 'fo-leer'), 'nur Forderungen, auf die eine eigene Zahlung zielt')
  const memo = taxReportOfStock(stock, TAX_STOCK_PROPERTY, 2026, DAY)
  assert.equal(JSON.stringify(memo), JSON.stringify(taxReportFor(stock, TAX_STOCK_PROPERTY, 2026, undefined, { asOf: DAY })))
  const foreign = (stock.claimPayments ?? []).find((p) => !own.has(p.tenancyId)) ?? assert.fail('eine Zahlung in einem anderen Objekt')
  const other = reread(stock, 'claimPayments', (xs) => xs.map((p) => (p.id === foreign.id ? { ...p, amountCents: p.amountCents + 1 } : p)))
  assert.equal(propertySliceOf(other, TAX_STOCK_PROPERTY), slice)
  assert.equal(taxReportOfStock(other, TAX_STOCK_PROPERTY, 2026, DAY), memo)
  const mine = (stock.claimPayments ?? []).find((p) => own.has(p.tenancyId) && p.date.startsWith('2026')) ?? assert.fail('eine eigene Zahlung 2026')
  const changed = reread(stock, 'depositPaymentIds', (ids) => (ids.includes(mine.id) ? ids.filter((id) => id !== mine.id) : [...ids, mine.id]))
  assert.notEqual(propertySliceOf(changed, TAX_STOCK_PROPERTY), slice)
  assert.equal(JSON.stringify(taxReportOfStock(changed, TAX_STOCK_PROPERTY, 2026, DAY)), JSON.stringify(taxReportFor(changed, TAX_STOCK_PROPERTY, 2026, undefined, { asOf: DAY })))
})

test('Ausschnitt je Objekt: die Steuer aus der Abrechnung zählt nur für die Mietverhältnisse des Objekts, gleich wie im ganzen Bestand', () => {
  const stock = threeProperties(8)
  const vat = new Map(stock.tenancies.map((t, i) => [t.id, 1_000 + i]))
  const memo = taxReportOfStock(stock, TAX_STOCK_PROPERTY, 2026, DAY, vat)
  assert.equal(JSON.stringify(memo), JSON.stringify(taxReportFor(stock, TAX_STOCK_PROPERTY, 2026, undefined, { asOf: DAY, settlementVat: vat })))
  // Eine andere Steuer an einem Mietverhältnis eines anderen Objekts lässt das Gemerkte stehen, eine am eigenen nicht.
  const ownIds = new Set(narrowToProperty(stock, TAX_STOCK_PROPERTY).tenancies.map((t) => t.id))
  const otherChanged = new Map([...vat].map(([k, v]) => [k, ownIds.has(k) ? v : v + 1]))
  assert.equal(taxReportOfStock(stock, TAX_STOCK_PROPERTY, 2026, DAY, otherChanged), memo)
  const ownChanged = new Map([...vat].map(([k, v]) => [k, ownIds.has(k) ? v + 1 : v]))
  assert.notEqual(taxReportOfStock(stock, TAX_STOCK_PROPERTY, 2026, DAY, ownChanged), memo)
})

// Durchsicht: die eingegrenzten Listen sind eingefroren wie der Bestand, denn der Ausschnitt lebt über Schreibvorgänge.
test('Ausschnitt je Objekt: die eingegrenzten Listen sind eingefroren', () => {
  const slice = propertySliceOf(threeProperties(9), TAX_STOCK_PROPERTY)
  for (const key of ['units', 'tenancies', 'costItems', 'meters', 'readings', 'payments', 'closedSettlements', 'claimPayments', 'tenantClaims', 'depositPaymentIds'] as const) assert.ok(Object.isFrozen(slice[key]), key)
})

// Durchsicht: Ein Objekt, das es im Bestand nicht mehr gibt, hält keinen Ausschnitt mehr fest.
test('Ausschnitt je Objekt: der Ausschnitt eines verschwundenen Objekts wird nicht behalten', () => {
  const stock = threeProperties(10)
  propertySliceOf(stock, 'objekt-weg')
  assert.ok(keptSliceIds().includes('objekt-weg'))
  propertySliceOf(reread(stock, 'costItems', (xs) => xs), TAX_STOCK_PROPERTY)
  assert.ok(!keptSliceIds().includes('objekt-weg'), 'nach dem nächsten Bestand vergessen')
})

// Durchsicht: die offene Grundmiete für die Aufrechnung, gemerkt am Ausschnitt, gleich der je Mieter gerechneten.
test('Ausschnitt je Objekt: offene Grundmiete der Aufrechnung gleich der je Mieter gerechneten', () => {
  for (let seed = 11; seed <= 13; seed++) {
    const stock = threeProperties(seed)
    for (const P of [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3]) {
      const period = calendarYearPeriod(2026)
      const without = new Set(stock.payments.slice(0, 3).map((p) => p.id))
      const statements = settlementOfStock(stock, P, period, DAY).statements
      const expected = Object.fromEntries(statements.flatMap((st) => {
        if (st.balanceCents <= 0) return []
        const cents = openBaseRentOf(stock, P, st.tenancyId, DAY, without).reduce((a, o) => a + Math.max(0, o.cents), 0)
        return cents > 0 ? [[st.tenancyId, cents]] : []
      }))
      assert.deepEqual(offsetOpenOfStock(stock, P, period, DAY, without), expected, `Startwert ${seed}, ${P}`)
    }
  }
})

// Durchsicht: Bei einem krummen Datum ergibt die Staffelrate nie still 0. Seit die Monatsregel über shared/time rechnet (#1343),
// wirft sie dort mit dem Text (vorher NaN); der Bestand kommt bereinigt an (readableDays.ts).
test('Staffelrate: ein krummes Datum ergibt keine Zahl, sondern einen Fehler mit dem Text, auch ohne Staffel', () => {
  assert.throws(() => rateInMonth([], { start: '2025-xx-01', end: null }, '2025-03'), /2025-xx-01/)
  assert.equal(rateInMonth([], { start: '2025-01-01', end: null }, '2025-03'), 0)
})

// ---------- Zufällige Schreibvorgänge am nachgebauten Bestand ----------

type Mutation = (stock: TaxSource, rnd: () => number) => TaxSource
const pick = <T>(xs: readonly T[], rnd: () => number): T => xs[Math.min(xs.length - 1, Math.floor(rnd() * xs.length))] ?? assert.fail('leere Liste')
const indexIn = (n: number, rnd: () => number): number => Math.min(n - 1, Math.floor(rnd() * n))

const MUTATIONS: readonly [string, Mutation][] = [
  ['Betrag einer Position', (s, rnd) => reread(s, 'costItems', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((c, k) => (k === i ? { ...c, amountCents: c.amountCents + 1 + Math.floor(rnd() * 50_000) } : c)) })],
  ['Position gelöscht', (s, rnd) => reread(s, 'costItems', (xs) => { const i = indexIn(xs.length, rnd); return xs.filter((_, k) => k !== i) })],
  ['Position doppelt', (s, rnd) => reread(s, 'costItems', (xs) => { const c = pick(xs, rnd); return [...xs, { ...c, id: `${c.id}-n${Math.floor(rnd() * 1e9)}` }] })],
  ['Position in ein anderes Objekt', (s, rnd) => reread(s, 'costItems', (xs) => {
    const i = indexIn(xs.length, rnd)
    const target = pick([TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3], rnd)
    // Nur eine einfache Position, ohne Verweise auf Anlage oder Wohnungen des alten Objekts.
    return xs.map((c, k) => (k === i && !c.heatingPlantId && !c.participantUnitIds && !c.operatingPowerItemId && !c.operatingPowerGeneralId ? { ...c, propertyId: target } : c))
  })],
  ['Kleinreparatur über Objekte hinweg', (s, rnd) => {
    const tenancy = pick(s.tenancies, rnd)
    return reread(s, 'costItems', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((c, k) => (k === i ? { ...c, smallRepair: { tenancyId: tenancy.id, repairedOn: '2026-02-01', paidOn: '2026-05-01', paidCents: 1 + Math.floor(rnd() * 9_000) } } : c)) })
  }],
  ['Zahlung auf eine Forderung', (s, rnd) => reread(s, 'claimPayments', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((p, k) => (k === i ? { ...p, amountCents: p.amountCents + 1 + Math.floor(rnd() * 5_000) } : p)) })],
  ['Zahlung auf eine Forderung neu', (s, rnd) => { const t = pick(s.tenancies, rnd); return reread(s, 'claimPayments', (xs) => [...xs, { id: `fz-n${Math.floor(rnd() * 1e9)}`, tenancyId: t.id, date: '2026-06-01', amountCents: 1 + Math.floor(rnd() * 5_000), designatedClaim: `forderung:${pick(s.tenantClaims ?? [], rnd).id}` }]) }],
  ['Forderung steuerbar umgestellt', (s, rnd) => reread(s, 'tenantClaims', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((c, k) => (k === i ? { ...c, taxable: !c.taxable } : c)) })],
  ['Verrechnung mit der Kaution', (s, rnd) => { const p = pick(s.claimPayments ?? [], rnd); return reread(s, 'depositPaymentIds', (ids) => (ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])) }],
  ['Betrag einer Zahlung', (s, rnd) => reread(s, 'payments', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((p, k) => (k === i ? { ...p, amountCents: p.amountCents + 1 + Math.floor(rnd() * 20_000) } : p)) })],
  ['Zahlung gelöscht', (s, rnd) => reread(s, 'payments', (xs) => { const i = indexIn(xs.length, rnd); return xs.filter((_, k) => k !== i) })],
  ['Personen eines Mietverhältnisses', (s, rnd) => reread(s, 'tenancies', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((t, k) => (k === i ? { ...t, persons: 1 + Math.floor(rnd() * 4) } : t)) })],
  ['Mietverhältnis gelöscht', (s, rnd) => reread(s, 'tenancies', (xs) => { const i = indexIn(xs.length, rnd); return xs.filter((_, k) => k !== i) })],
  ['Fläche einer Wohnung', (s, rnd) => reread(s, 'units', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((u, k) => (k === i ? { ...u, areaM2: 20 + Math.floor(rnd() * 100) } : u)) })],
  ['Ende der Verteilung an einem Objekt', (s, rnd) => reread(s, 'properties', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((p, k) => (k === i ? { ...p, spreadRestYear: 2025 + Math.floor(rnd() * 4) } : p)) })],
  ['Wohnung in ein anderes Objekt', (s, rnd) => reread(s, 'units', (xs) => { const i = indexIn(xs.length, rnd); const target = pick([TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3], rnd); return xs.map((u, k) => (k === i ? { ...u, propertyId: target } : u)) })],
  ['Mietverhältnis in eine andere Wohnung', (s, rnd) => { const unit = pick(s.units, rnd); return reread(s, 'tenancies', (xs) => { const i = indexIn(xs.length, rnd); return xs.map((t, k) => (k === i ? { ...t, unitId: unit.id } : t)) }) }],
  ['nichts geändert, aber neu gelesen', (s, rnd) => reread(s, pick(['costItems', 'payments', 'tenancies', 'units', 'claimPayments', 'tenantClaims', 'depositPaymentIds'] as const, rnd), (xs) => xs)],
]

test('Gemerktes je Objekt gleicht nach zufälligen Schreibvorgängen immer dem frisch gerechneten (nachgebauter Bestand)', () => {
  const properties = [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3]
  let reused = 0
  for (let seed = 1; seed <= 3; seed++) {
    const rnd = makeRng(seed * 7_777 + 1)
    let stock = threeProperties(seed)
    let last = new Map<string, unknown>()
    for (let step = 0; step < 14; step++) {
      const [name, mutate] = pick(MUTATIONS, rnd)
      stock = mutate(stock, rnd)
      const year = pick([2025, 2026, 2027], rnd)
      const period = calendarYearPeriod(year)
      const now = new Map<string, unknown>()
      for (const P of properties) {
        const at = `Startwert ${seed}, Schritt ${step} (${name}), ${P}, ${year}`
        const settlement = (): unknown => settlementOfStock(stock, P, period, DAY)
        assert.equal(outcome(settlement), outcome(() => computeSettlement(snapshotFor(stock, P, period), { asOf: DAY })), `Abrechnung: ${at}`)
        assert.equal(outcome(() => consumptionOfStock(stock, P, period, DAY)), outcome(() => consumptionOverview(snapshotFor(stock, P, period), { asOf: DAY })), `Verbrauch: ${at}`)
        assert.equal(outcome(() => unitConsumptionOfStock(stock, P, period, DAY)), outcome(() => unitConsumption(snapshotFor(stock, P, period), { asOf: DAY })), `Verbrauch je Wohnung: ${at}`)
        for (const plant of (stock.heatingPlants ?? []).filter((x) => x.propertyId === P)) {
          assert.equal(outcome(() => booksFuelOfStock(stock, P, plant.id, period)), outcome(() => booksFuelOfStock(structuredClone(stock), P, plant.id, period)), `Brennstoff: ${at}`)
        }
        assert.equal(outcome(() => taxReportOfStock(stock, P, year, DAY)), outcome(() => taxReportFor(stock, P, year, undefined, { asOf: DAY })), `Steuer: ${at}`)
        try {
          const value = settlement()
          if (last.get(`${P}:${year}`) === value) reused++
          now.set(`${P}:${year}`, value)
        } catch {
          // ein Objekt, das sich nicht rechnen lässt, hat nichts Gemerktes
        }
      }
      last = now
    }
  }
  assert.ok(reused > 0, 'das Gemerkte eines nicht berührten Objekts wird übernommen')
})

// ---------- Mietkonto (#651): gemerkt am Ausschnitt des Objekts ----------

// Ein Bestand mit abgeschlossenen Abrechnungen samt Versanddatum und eingefrorenem Stand, wie das Mietkonto sie liest.
type ClosedArchive = NonNullable<TaxSource['closedSettlements']>[number] & ClosedForLedger & { id: string }
type ClosedHeatingArchive = NonNullable<TaxSource['closedHeatingSettlements']>[number] & ClosedForLedger
type LedgerSource = Omit<TaxSource, 'closedSettlements' | 'closedHeatingSettlements'> & { closedSettlements: ClosedArchive[]; closedHeatingSettlements: ClosedHeatingArchive[] }

// Das Mietkonto frisch gerechnet, wie die Route es vor #651 tat: Schnappschuss aus dem ganzen Bestand, die Abschlüsse
// des Objekts und die Heizkostenabrechnungen seiner Anlagen.
function freshLedger(stock: LedgerSource | Awaited<ReturnType<typeof readStock>>, propertyId: string, year: number): unknown {
  const span = calendarYearPeriod(year)
  const snapshot = snapshotFor(stock, propertyId, span)
  const plantIds = new Set((snapshot.heatingPlants ?? []).map((p) => p.id))
  const closed: readonly (ClosedForLedger & { propertyId: string })[] = stock.closedSettlements
  const heating: readonly (ClosedForLedger & { plantId: string })[] = stock.closedHeatingSettlements
  return rentLedger(snapshot, { asOf: DAY, statements: ledgerStatementsFor(snapshot, closed.filter((c) => c.propertyId === propertyId), heating.filter((c) => plantIds.has(c.plantId)), span.to) })
}

// Die nachgezahlten Vorauszahlungen eines Objekts frisch gerechnet, wie `computeLedgerFacts` in index.ts vor #651.
function freshLater(stock: LedgerSource | Awaited<ReturnType<typeof readStock>>, propertyId: string, asOf: string): string {
  const year = Number(asOf.slice(0, 4))
  const snapshot = snapshotFor(stock, propertyId, calendarYearPeriod(year))
  const plantIds = new Set((snapshot.heatingPlants ?? []).map((p) => p.id))
  const closed: readonly (ClosedForLedger & { propertyId: string })[] = stock.closedSettlements
  const heating: readonly (ClosedForLedger & { plantId: string })[] = stock.closedHeatingSettlements
  const statements = ledgerStatementsFor(snapshot, closed.filter((c) => c.propertyId === propertyId), heating.filter((c) => plantIds.has(c.plantId)), `${year + 1}-12-31`, propertyId)
  return JSON.stringify([...laterPrepayments(snapshot, statements, asOf)])
}

// Je Objekt die Zeiträume mit Beginn 2024 und 2025 abgeschlossen (eingefrorener Stand aus `computeSettlement`), einige
// davon versandt. Ein Teil der Zahlungen fehlt, damit es Rückstände gibt, über die die Abrechnungen entscheiden
// (Abrechnungsreife, angerechnete Vorauszahlungen).
function withClosed(source: TaxSource, rnd: () => number): LedgerSource {
  const stock = { ...source, payments: source.payments.filter(() => rnd() >= 0.2) }
  const closedSettlements: ClosedArchive[] = []
  const periods = [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3].flatMap((P) => periodsBetween(rulesOf(stock.properties?.find((p) => p.id === P)), '2024-01-01', '2025-12-31')
    .filter((x) => x.from >= '2024-01-01').map((period) => ({ P, period })))
  for (const { P, period } of periods) {
    let settlement: ReturnType<typeof computeSettlement>
    try {
      settlement = computeSettlement(snapshotFor(stock, P, period), { asOf: DAY })
    } catch {
      continue
    }
    closedSettlements.push({
      id: `abschluss-${P}-${period.key}`, propertyId: P, period: period.key, closedAt: `${period.to}T10:00:00.000Z`, sentAt: rnd() < 0.5 ? period.to : null,
      selfUsedShareCents: 0, prepaymentCents: settlement.statements.reduce((a, st) => a + st.prepaymentCents, 0), prepaymentOverridden: false, settlement,
    })
  }
  // Heizkostenabrechnungen schließt der Generator keine ab; leer, aber im Typ des Mietkontos.
  const closedHeatingSettlements: ClosedHeatingArchive[] = []
  return deepFreeze({ ...stock, closedSettlements, closedHeatingSettlements })
}

const LEDGER_MUTATIONS: readonly [string, (stock: LedgerSource, rnd: () => number) => LedgerSource][] = [
  ...MUTATIONS.map(([name, mutate]): [string, (stock: LedgerSource, rnd: () => number) => LedgerSource] => [name, (s, rnd) => deepFreeze({ ...mutate(s, rnd), closedSettlements: s.closedSettlements, closedHeatingSettlements: s.closedHeatingSettlements })]),
  ['Versanddatum einer Abrechnung', (s, rnd) => {
    const i = indexIn(s.closedSettlements.length, rnd)
    return deepFreeze({ ...s, closedSettlements: structuredClone(s.closedSettlements).map((c, k) => (k === i ? { ...c, sentAt: c.sentAt === null ? '2026-04-01' : null } : c)) })
  }],
  ['Abschluss aufgehoben', (s, rnd) => {
    const i = indexIn(s.closedSettlements.length, rnd)
    return deepFreeze({ ...s, closedSettlements: structuredClone(s.closedSettlements).filter((_, k) => k !== i) })
  }],
]

test('Mietkonto je Objekt: ein Schreiben an einem anderen Objekt lässt das Gemerkte stehen, eines am Objekt rechnet neu', () => {
  const before = withClosed(threeProperties(21), makeRng(21))
  assert.ok(before.closedSettlements.length > 0, 'abgeschlossene Abrechnungen im Bestand')
  const ledger = rentLedgerOfStock(before, TAX_STOCK_PROPERTY, 2026, DAY)
  assert.equal(JSON.stringify(ledger), JSON.stringify(freshLedger(before, TAX_STOCK_PROPERTY, 2026)))
  const other = deepFreeze({ ...before, payments: structuredClone(before.payments).map((p) => (narrowToProperty(before, P3).payments.some((x) => x.id === p.id) ? { ...p, amountCents: p.amountCents + 1 } : p)) })
  assert.equal(rentLedgerOfStock(other, TAX_STOCK_PROPERTY, 2026, DAY), ledger, 'nicht neu gerechnet')
  const own = narrowToProperty(before, TAX_STOCK_PROPERTY).payments[0] ?? assert.fail('eine Zahlung im ersten Objekt')
  const same = deepFreeze({ ...other, payments: structuredClone(other.payments).map((p) => (p.id === own.id ? { ...p, amountCents: p.amountCents + 5_000 } : p)) })
  const again = rentLedgerOfStock(same, TAX_STOCK_PROPERTY, 2026, DAY)
  assert.notEqual(again, ledger)
  assert.equal(JSON.stringify(again), JSON.stringify(freshLedger(same, TAX_STOCK_PROPERTY, 2026)))
})

// Durchsicht: Ein Abschluss, dessen Versanddatum oder Wegfall das Mietkonto ändert, rechnet das Gemerkte neu. Gesucht
// wird ein Fall, in dem es das frisch gerechnete Mietkonto wirklich ändert; sonst prüfte der Test nichts.
test('Mietkonto je Objekt: „Mieten in einem anderen Programm“ rechnet das Gemerkte neu (#1119)', () => {
  const before = withClosed(threeProperties(5), makeRng(5))
  const plain = rentLedgerOfStock(before, TAX_STOCK_PROPERTY, 2026, DAY)
  const after = deepFreeze({ ...before, properties: structuredClone(before.properties ?? []).map((p) => (p.id === TAX_STOCK_PROPERTY ? { ...p, rentElsewhereFrom: '2024-01' } : p)) })
  const again = rentLedgerOfStock(after, TAX_STOCK_PROPERTY, 2026, DAY)
  assert.equal(JSON.stringify(again), JSON.stringify(freshLedger(after, TAX_STOCK_PROPERTY, 2026)))
  assert.notEqual(JSON.stringify(again), JSON.stringify(plain))
})

test('Mietkonto je Objekt: Versanddatum und Aufheben eines Abschlusses rechnen das Gemerkte neu', () => {
  let found = 0
  for (let seed = 40; seed < 60 && found < 2; seed++) {
    const stock = withClosed(threeProperties(seed), makeRng(seed))
    for (const [i, closed] of stock.closedSettlements.entries()) {
      for (const year of [2024, 2025, 2026]) {
        const P = closed.propertyId
        const toggled = deepFreeze({ ...stock, closedSettlements: structuredClone(stock.closedSettlements).map((c, k) => (k === i ? { ...c, sentAt: c.sentAt === null ? c.period.slice(0, 4) + '-12-31' : null } : c)) })
        const removed = deepFreeze({ ...stock, closedSettlements: structuredClone(stock.closedSettlements).filter((_, k) => k !== i) })
        for (const after of [toggled, removed]) {
          const before = outcome(() => freshLedger(stock, P, year))
          const fresh = outcome(() => freshLedger(after, P, year))
          if (before === fresh || before.startsWith('Fehler')) continue
          assert.equal(outcome(() => rentLedgerOfStock(stock, P, year, DAY)), before, `vorher: Startwert ${seed}, ${P}, ${year}`)
          assert.equal(outcome(() => rentLedgerOfStock(after, P, year, DAY)), fresh, `nachher: Startwert ${seed}, ${P}, ${year}`)
          assert.equal(outcome(() => JSON.stringify([...laterPrepaymentsOfProperty(after, P, DAY)])), outcome(() => freshLater(after, P, DAY)), `Nachgezahltes: Startwert ${seed}, ${P}`)
          found++
        }
      }
    }
  }
  assert.ok(found > 0, 'ein Abschluss, der das Mietkonto ändert')
})

test('Mietkonto je Objekt gleicht nach zufälligen Schreibvorgängen immer dem frisch gerechneten (nachgebauter Bestand)', () => {
  const properties = [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3]
  let reused = 0
  for (let seed = 1; seed <= 3; seed++) {
    const rnd = makeRng(seed * 4_441 + 7)
    let stock = withClosed(threeProperties(seed + 30), rnd)
    let last = new Map<string, unknown>()
    for (let step = 0; step < 16; step++) {
      const [name, mutate] = pick(LEDGER_MUTATIONS, rnd)
      stock = mutate(stock, rnd)
      const year = pick([2025, 2026, 2027], rnd)
      const now = new Map<string, unknown>()
      for (const P of properties) {
        const at = `Startwert ${seed}, Schritt ${step} (${name}), ${P}, ${year}`
        assert.equal(outcome(() => rentLedgerOfStock(stock, P, year, DAY)), outcome(() => freshLedger(stock, P, year)), `Mietkonto: ${at}`)
        const asOf = `${year}-${DAY.slice(5)}`
        assert.equal(outcome(() => JSON.stringify([...laterPrepaymentsOfProperty(stock, P, asOf)])), outcome(() => freshLater(stock, P, asOf)), `Nachgezahltes: ${at}`)
        try {
          const value = rentLedgerOfStock(stock, P, year, DAY)
          if (last.get(`${P}:${year}`) === value) reused++
          now.set(`${P}:${year}`, value)
        } catch {
          // ein Objekt, das sich nicht rechnen lässt, hat nichts Gemerktes
        }
      }
      last = now
    }
  }
  assert.ok(reused > 0, 'das Gemerkte eines nicht berührten Objekts wird übernommen')
})

// ---------- Zufällige Schreibvorgänge an einer echten Datenbank ----------

async function withDatabase(work: (opened: OpenedDatabase) => Promise<void>): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mietfuchs-gemerkt-je-objekt-'))
  const opened = await openFreshDatabase(dataDir)
  try {
    await work(opened)
  } finally {
    opened.close()
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
}

// Frisch gelesen, am Zwischenspeicher vorbei: In einer Transaktion gibt es keine Marke.
const freshStock = (opened: OpenedDatabase) => opened.read((db) => db.transaction((tx) => readStock(tx)))

test('Gemerktes je Objekt gleicht nach zufälligen Schreibvorgängen immer dem frisch gerechneten (Datenbank)', async () => {
  await withDatabase(async (opened) => {
    const properties = ['objekt-1', 'objekt-2']
    await opened.write(async (db) => {
      await createProperty(db, 'objekt-2', { name: 'Haus Süd' })
      for (const P of properties) {
        for (let u = 0; u < 3; u++) {
          const unit = `${P}-u${u}`
          await createEntity(db, 'units', unit, { propertyId: P, name: `W${u}`, areaM2: 50 + 10 * u, participates: true })
          await createEntity(db, 'tenancies', `${unit}-t`, { unitId: unit, tenantName: `Mieter ${u}`, start: '2024-01-01', end: null, persons: 1 + u, prepaymentMonthlyCents: 15_000 + 1_000 * u, baseRent: [{ from: '2024-01', monthlyCents: 50_000 }] })
          await createEntity(db, 'meters', `${unit}-m`, { propertyId: P, unitId: unit, type: 'kaltwasser', label: `KW ${u}` })
          await createEntity(db, 'readings', `${unit}-r0`, { meterId: `${unit}-m`, date: '2025-01-01', value: 100 })
          await createEntity(db, 'readings', `${unit}-r1`, { meterId: `${unit}-m`, date: '2025-12-31', value: 140 + 5 * u })
        }
        await createEntity(db, 'costItems', `${P}-k0`, { propertyId: P, period: '2025-01', category: 'Grundsteuer', description: 'Grundsteuer', amountCents: 90_000, key: 'area' })
        await createEntity(db, 'costItems', `${P}-k1`, { propertyId: P, period: '2025-01', category: 'Wasserversorgung', description: 'Wasser', amountCents: 60_000, key: 'persons' })
      }
    })
    const rnd = makeRng(651)
    let n = 0
    const writes: readonly [string, (db: Database) => Promise<unknown>][] = [
      ['Position', (db) => { const P = pick(properties, rnd); return createEntity(db, 'costItems', `x${++n}`, { propertyId: P, period: '2025-01', category: 'Müllabfuhr', description: `Müll ${n}`, amountCents: 1_000 + Math.floor(rnd() * 90_000), key: pick(['area', 'persons', 'units'], rnd) }) }],
      ['Betrag', (db) => db.run(sql`UPDATE cost_items SET amount_cents = amount_cents + ${1 + Math.floor(rnd() * 5_000)} WHERE id = ${`${pick(properties, rnd)}-k${Math.floor(rnd() * 2)}`}`)],
      ['Ablesung', (db) => { const unit = `${pick(properties, rnd)}-u${Math.floor(rnd() * 3)}`; return createEntity(db, 'readings', `r${++n}`, { meterId: `${unit}-m`, date: `2025-${String(2 + Math.floor(rnd() * 10)).padStart(2, '0')}-15`, value: 100 + Math.floor(rnd() * 40) }) }],
      ['Zahlung', (db) => { const unit = `${pick(properties, rnd)}-u${Math.floor(rnd() * 3)}`; return createEntity(db, 'payments', `p${++n}`, { tenancyId: `${unit}-t`, date: `2025-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-03`, amountCents: 65_000 }) }],
      ['Personen', (db) => db.run(sql`UPDATE tenancies SET persons = ${1 + Math.floor(rnd() * 4)} WHERE id = ${`${pick(properties, rnd)}-u${Math.floor(rnd() * 3)}-t`}`)],
      ['Kaltmiete', (db) => db.run(sql`UPDATE tenancies SET rent_kind = ${pick(['free', 'staggered'], rnd)} WHERE id = ${`${pick(properties, rnd)}-u${Math.floor(rnd() * 3)}-t`}`)],
      ['Objekt umbenannt', (db) => db.run(sql`UPDATE properties SET name = ${`Haus ${++n}`} WHERE id = ${pick(properties, rnd)}`)],
    ]
    const period = calendarYearPeriod(2025)
    for (let step = 0; step < 24; step++) {
      // Vor dem Schreiben gelesen und gerechnet, damit es etwas Gemerktes gibt, das bleiben könnte.
      const before = await opened.read((db) => readStock(db))
      for (const P of properties) {
        settlementOfStock(before, P, period, DAY)
        rentLedgerOfStock(before, P, 2025, DAY)
      }
      const [name, write] = pick(writes, rnd)
      await opened.write(write)
      const stock = await opened.read((db) => readStock(db))
      const fresh = await freshStock(opened)
      for (const P of properties) {
        const at = `Schritt ${step} (${name}), ${P}`
        assert.equal(outcome(() => settlementOfStock(stock, P, period, DAY)), outcome(() => computeSettlement(snapshotFor(fresh, P, period), { asOf: DAY })), `Abrechnung: ${at}`)
        assert.equal(outcome(() => consumptionOfStock(stock, P, period, DAY)), outcome(() => consumptionOverview(snapshotFor(fresh, P, period), { asOf: DAY })), `Verbrauch: ${at}`)
        assert.equal(outcome(() => taxReportOfStock(stock, P, 2025, DAY)), outcome(() => taxReportFor(fresh, P, 2025, undefined, { asOf: DAY })), `Steuer: ${at}`)
        assert.equal(outcome(() => rentLedgerOfStock(stock, P, 2025, DAY)), outcome(() => freshLedger(fresh, P, 2025)), `Mietkonto: ${at}`)
        assert.equal(outcome(() => JSON.stringify([...laterPrepaymentsOfProperty(stock, P, DAY)])), outcome(() => freshLater(fresh, P, DAY)), `Nachgezahltes: ${at}`)
        // #1067: Übersicht der Mieterhöhungen, gemerkt nur ohne Vergleichsmiete
        assert.equal(outcome(() => rentIncreaseOverviewOfStock(stock, P, DAY, null)), outcome(() => rentIncreaseOverviewOfStock(structuredClone(fresh), P, DAY, null)), `Mieterhöhungen: ${at}`)
      }
    }
  })
})

// #1079: Ein eingefrorener Bestand wird einmal nach Objekten geteilt; das Ergebnis gleicht dem Filtern eines offenen
// Bestands in Inhalt und Reihenfolge, für jedes Objekt und ein unbekanntes, und gehört dem Aufrufer.
test('Eingrenzen eines eingefrorenen Bestands: gleich dem Filtern des offenen, in derselben Reihenfolge', () => {
  for (const seed of [3, 11, 29]) {
    const frozen = threeProperties(seed)
    const open = structuredClone(frozen)
    assert.ok(!Object.isFrozen(open))
    for (const id of [TAX_STOCK_PROPERTY, TAX_STOCK_SECOND, P3, 'unbekannt']) {
      const fast = narrowToProperty(frozen, id)
      assert.deepEqual(fast, narrowToProperty(open, id), `${id}, Startwert ${seed}`)
      // Eigene Listen: Wer sie verändert, ändert nichts am Bestand und nichts am nächsten Aufruf.
      assert.ok(!Object.isFrozen(fast.readings))
      fast.readings.length = 0
      assert.deepEqual(narrowToProperty(frozen, id).readings, narrowToProperty(open, id).readings)
    }
  }
})
