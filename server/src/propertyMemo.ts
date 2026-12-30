// Gemerktes je Objekt (#651): Nach einem Schreiben bleibt, was nur andere Objekte betrifft.
//
// `onStock` (stockMemo.ts) merkt am Bestand, und jedes Schreiben an einer Tabelle des Bestands ergibt einen neuen. Eine
// geänderte Ablesung in Haus A verwarf so auch Abrechnung und Steuer von Haus B. Abrechnung, Verbrauch, Steuer und
// Mietkonto eines Objekts rechnen deshalb aus seinem **Ausschnitt** (`propertySliceOf`): die sieben Sammlungen, die `narrowToProperty`
// eingrenzt, auf das Objekt eingegrenzt, alles andere ganz. Gleicht der Ausschnitt eines neuen Bestands dem vorigen
// desselben Objekts Feld für Feld, ist es **derselbe Gegenstand**, und was an ihm gemerkt ist, gilt weiter.
//
// **Warum das Ergebnis gleich bleibt**: `snapshotFor` liest die sieben Sammlungen nur über `narrowToProperty`, und das
// Eingrenzen eines schon eingegrenzten Bestands ändert nichts. Was außerhalb des Schnappschusses liest, steht hier
// ausdrücklich: `taxReportFor` liest die Zahlungen auf Forderungen (`claimIncome`, #1035, #900) nur der eigenen
// Mietverhältnisse, dazu die Forderungen, auf die sie zielen, und ob sie aus der Kaution stammen; der Ausschnitt grenzt
// diese drei ebenso ein, damit eine Zahlung in Haus A das Gemerkte von Haus B stehen lässt. Das Mietkonto liest dazu die
// Abschlüsse (`ledgerStatementsOfYear`): die des Objekts stehen eingegrenzt im Ausschnitt, die Heizkostenabrechnungen
// ganz. **Wer eine weitere
// Berechnung hierher holt, prüft das für sie** und nimmt sie in stock-memo-objekt.test.ts auf, das jedes Gemerkte über
// zufällige Schreibvorgänge mit dem frisch Gerechneten vergleicht.
//
// Gleich heißt: dieselben Felder in derselben Reihenfolge und überall dieselben Werte (`sameValue`); ein Gegenstand, der
// kein einfaches Objekt oder Feld ist (Map, Datum), gilt nur als gleich, wenn er derselbe ist. Ein offener Bestand wird
// nie gemerkt, wie bei `onStock`.

import type { BillingPeriod, Property, RentLedger, Tenancy, TaxReport, Unit, UnitConsumptionReport } from '../../shared/types.ts'
import { settledSeparately } from '../../shared/heatingPeriod.ts'
import { calendarYearPeriod, periodContaining, rulesOf } from '../../shared/period.ts'
import { booksFuel, computeSettlement, consumptionOverview, rentLedger, rentStatement, taxReportFor, type ComputedSettlement, type LedgerOptions } from './calc.ts'
import { ledgerStatementsFor, ledgerStatementsOfYear, type LedgerClosedSource } from './ledgerStatements.ts'
import { laterPrepayments } from './laterPrepayments.ts'
import { claimTargetOf } from '../../shared/claims.ts'
import { heatingSnapshotFor, narrowToProperty, snapshotFor, wayOf, type Snapshot } from './snapshot.ts'
import { onStock } from './stockMemo.ts'
import { unitConsumption } from './unitConsumption.ts'
import { UNOPENED } from './db/standText.ts'
import { openBaseRentReader } from './letterOffset.ts'
import { rentIncreaseOverviewRows } from './rentIncreaseOverview.ts'

// Was `snapshotFor` annimmt; `Stock` aus db/read.ts erfüllt es.
export type SliceSource = Parameters<typeof snapshotFor>[0]

// Je Bestand die Ausschnitte seiner Objekte; je Objekt der zuletzt gebaute, mit dem ein neuer verglichen wird. Über
// Datenbanken hinweg geteilt ist das richtig, denn übernommen wird nur ein gleicher Ausschnitt.
const slicesOf = new WeakMap<object, Map<string, object>>()
const lastSlice = new Map<string, object>()

// Der Ausschnitt eines eingefrorenen Bestands für ein Objekt; ein offener Bestand bleibt, wie er ist.
export function propertySliceOf<S extends SliceSource>(stock: S, propertyId: string): S {
  if (!Object.isFrozen(stock)) return stock
  forgetMissing(stock)
  let slices = slicesOf.get(stock)
  if (!slices) slicesOf.set(stock, (slices = new Map()))
  const known = slices.get(propertyId)
  if (known) return known as S
  const built = buildSlice(stock, propertyId)
  const previous = lastSlice.get(propertyId)
  const slice = previous !== undefined && sameValue(previous, built) ? (previous as S) : built
  lastSlice.set(propertyId, slice)
  slices.set(propertyId, slice)
  return slice
}

// Durchsicht: Ein Objekt, das der Bestand nicht mehr kennt (gelöscht, eine andere Datenbank), behält keinen Ausschnitt;
// sonst hielte jeder alte Ausschnitt seinen Bestand und bis zu `MAX_PER_STOCK` gemerkte Ergebnisse fest.
const checkedStocks = new WeakSet<object>()
function forgetMissing(stock: SliceSource): void {
  if (checkedStocks.has(stock)) return
  checkedStocks.add(stock)
  const known = new Set((stock.properties ?? []).map((p) => p.id))
  for (const id of lastSlice.keys()) if (!known.has(id)) lastSlice.delete(id)
}

// Für den Test: die Objekte, deren Ausschnitt behalten wird.
export const keptSliceIds = (): string[] => [...lastSlice.keys()]

function buildSlice<S extends SliceSource>(stock: S, propertyId: string): S {
  const narrowed = narrowToProperty(stock, propertyId)
  // Eingefroren wie der Bestand: Der Ausschnitt lebt über Schreibvorgänge hinweg.
  return Object.freeze({
    ...stock,
    units: Object.freeze(narrowed.units), tenancies: Object.freeze(narrowed.tenancies), costItems: Object.freeze(narrowed.costItems), meters: Object.freeze(narrowed.meters),
    readings: Object.freeze(narrowed.readings), payments: Object.freeze(narrowed.payments), closedSettlements: Object.freeze(narrowed.closedSettlements),
    ...claimsOf(stock, new Set(narrowed.tenancies.map((t) => t.id))),
  })
}

// Was `claimIncome` liest, auf die eigenen Mietverhältnisse eingegrenzt: ihre Zahlungen auf Forderungen, die Forderungen,
// auf die diese zielen, übernommene Mietrückstände (#1119, Hinweis der Abrechnung) und welche der Zahlungen aus der Kaution stammen. Nur Felder, die der Bestand trägt.
function claimsOf(stock: SliceSource, own: ReadonlySet<string>): Pick<SliceSource, 'claimPayments' | 'tenantClaims' | 'depositPaymentIds'> {
  if (stock.claimPayments === undefined) return {}
  const claimPayments = stock.claimPayments.filter((p) => own.has(p.tenancyId))
  const ids = new Set(claimPayments.map((p) => p.id))
  const targeted = new Set(claimPayments.flatMap((p) => {
    const target = p.designatedClaim ? claimTargetOf(p.designatedClaim) : null
    return target?.kind === 'stored' ? [target.claimId] : []
  }))
  return {
    claimPayments: Object.freeze(claimPayments),
    ...(stock.tenantClaims === undefined ? {} : { tenantClaims: Object.freeze(stock.tenantClaims.filter((c) => targeted.has(c.id) || (c.kind === 'arrears' && c.tenancyId !== undefined && own.has(c.tenancyId)))) }),
    ...(stock.depositPaymentIds === undefined ? {} : { depositPaymentIds: Object.freeze(stock.depositPaymentIds.filter((id) => ids.has(id))) }),
  }
}

// Gleich nach Inhalt (siehe oben). Eingefrorene Teile, die übernommen wurden, sind derselbe Gegenstand und kosten nichts.
export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false
    return true
  }
  if (Array.isArray(b) || !isPlain(a) || !isPlain(b)) return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  if (keysA.length !== keysB.length) return false
  if (bothUnopened(a, b)) return sameUnopened(a, b, keysA, keysB)
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]
    if (key === undefined || key !== keysB[i] || !sameValue(Reflect.get(a, key), Reflect.get(b, key))) return false
  }
  return true
}
// Zwei Abschlüsse, deren Stand noch Text ist (db/read.ts, `withFrozenStand`): Was die Getter liefern (Stand und Übertrag),
// folgt allein aus dem Text, also genügen der Text und die übrigen Felder. Über die Getter verglichen öffnete jedes neue
// Lesen der Abschlüsse (Schließen, Wiederöffnen) alle Stände (Integrationsdurchsicht #1084). Ungleicher Text heißt
// ungleich, auch bei gleichem Inhalt; das kostet nur einen neu gebauten Ausschnitt.
const bothUnopened = (a: object, b: object): boolean => UNOPENED.has(a) && UNOPENED.has(b)
function sameUnopened(a: object, b: object, keysA: string[], keysB: string[]): boolean {
  if (UNOPENED.get(a)?.text !== UNOPENED.get(b)?.text) return false
  for (let i = 0; i < keysA.length; i++) {
    const key = keysA[i]
    if (key === undefined || key !== keysB[i]) return false
    const own = Object.getOwnPropertyDescriptor(a, key)
    const other = Object.getOwnPropertyDescriptor(b, key)
    if (own === undefined || other === undefined || ('get' in own) !== ('get' in other)) return false
    if ('value' in own && !sameValue(own.value, other.value)) return false
  }
  return true
}
const isPlain = (value: object): boolean => {
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

// Gemerkt am Ausschnitt des Objekts; `compute` bekommt den Ausschnitt und liest nichts sonst.
// Nicht ausgeführt (Durchsicht): Der Ausschnitt ist kein ganzer Bestand; nur die Berechnungen hier bekommen ihn.
function onProperty<S extends SliceSource, T>(stock: S, propertyId: string, key: string, compute: (slice: S) => T): T {
  const slice = propertySliceOf(stock, propertyId)
  return onStock(slice, key, () => compute(slice))
}

// ---------- Die gemerkten Berechnungen ----------
// Der Schlüssel nennt alles außer dem Ausschnitt, woran das Ergebnis hängt: Zeitraum mit Beginn und Ende oder Jahr, den
// Tag und, bei der Steuer, die Steuer aus Abrechnungen der eigenen Mietverhältnisse.

export function settlementOfStock(stock: SliceSource, propertyId: string, period: BillingPeriod, day: string): ComputedSettlement {
  return onProperty(stock, propertyId, `settlement:${period.from}:${period.to}:${day}`, (slice) => computeSettlement(snapshotFor(slice, propertyId, period), { asOf: day }))
}

export function consumptionOfStock(stock: SliceSource, propertyId: string, period: BillingPeriod, day: string): ReturnType<typeof consumptionOverview> {
  return onProperty(stock, propertyId, `consumption:${period.from}:${period.to}:${day}`, (slice) => consumptionOverview(snapshotFor(slice, propertyId, period), { asOf: day }))
}

// #1255: Bucht die Abrechnung, in die die Heizperiode H der Anlage gehört, Brennstoff ohne eigene Position (`booksFuel`)?
export function booksFuelOfStock(stock: SliceSource, propertyId: string, plantId: string, h: BillingPeriod): boolean {
  return onProperty(stock, propertyId, `books-fuel:${plantId}:${h.from}:${h.to}`, (slice) => {
    const plant = (slice.heatingPlants ?? []).find((p) => p.id === plantId && p.propertyId === propertyId)
    if (!plant) return false
    const rules = rulesOf(slice.properties?.find((p) => p.id === propertyId))
    const snapshot = settledSeparately(wayOf(plant), rules, h) ? heatingSnapshotFor(slice, propertyId, plantId, h) : snapshotFor(slice, propertyId, periodContaining(rules, h.to))
    return snapshot !== null && booksFuel(snapshot, plantId, h)
  })
}

// #1147: Verbrauch je Wohnung im Zeitraum und im Zeitraum davor
export function unitConsumptionOfStock(stock: SliceSource, propertyId: string, period: BillingPeriod, day: string): UnitConsumptionReport {
  return onProperty(stock, propertyId, `unit-consumption:${period.from}:${period.to}:${day}`, (slice) => unitConsumption(snapshotFor(slice, propertyId, period), { asOf: day }))
}

// `settlementVat` (#316): die Steuer der Zahlungen aus Abrechnungen je Mietverhältnis, installationsweit gerechnet. Die
// Steuerübersicht liest sie nur für die Mietverhältnisse des Objekts (`withVatLines`, `vatNotYetOf`); nur diese gehen in
// den Schlüssel und in die Rechnung, damit eine Änderung an einem anderen Objekt das Gemerkte stehen lässt.
export function taxReportOfStock(stock: SliceSource, propertyId: string, year: number, day: string, settlementVat?: ReadonlyMap<string, number>): TaxReport {
  const slice = propertySliceOf(stock, propertyId)
  const own = settlementVat === undefined ? undefined : ownVat(slice, propertyId, settlementVat)
  const vatKey = own === undefined ? '-' : [...own].map(([id, cents]) => `${id}=${cents}`).sort().join(',')
  return onStock(slice, `tax:${year}:${day}:${vatKey}`, () => taxReportFor(slice, propertyId, year, undefined, { asOf: day, ...(own === undefined ? {} : { settlementVat: own }) }))
}

function ownVat(slice: SliceSource, propertyId: string, all: ReadonlyMap<string, number>): Map<string, number> {
  const out = new Map<string, number>()
  for (const t of narrowToProperty(slice, propertyId).tenancies) {
    const cents = all.get(t.id)
    if (cents !== undefined) out.set(t.id, cents)
  }
  return out
}

// #1599: Was eine Ratenvereinbarung aus Monaten vor dem Jahr stundet, steht nicht in den Monaten der Zeile; ohne diese Angabe
// hieß es im Folgejahr „bisher bezahlt“. Der Kontoauszug kennt den gestundeten Betrag über alle Jahre, ab geht der Teil des
// Jahres. Nur Auskunft neben dem Rechenkern, kein Saldo ändert sich.
export function withEarlierDeferral(ledger: RentLedger, snapshot: Snapshot, options: LedgerOptions): RentLedger {
  const deferring = new Set(snapshot.tenancies.filter((t) => (t.deferredRent?.length ?? 0) > 0).map((t) => t.id))
  if (deferring.size === 0) return ledger
  return { ...ledger, rows: ledger.rows.map((row) => {
    if (!deferring.has(row.tenancyId)) return row
    const all = rentStatement(snapshot, row.tenancyId, options)?.account?.deferredCents ?? 0
    const cents = all - row.months.reduce((a, mo) => a + (mo.deferredCents ?? 0), 0)
    return cents > 0 ? { ...row, deferredEarlierCents: cents } : row
  }) }
}

// Das Mietkonto eines Kalenderjahrs (#208), wie `ledgerInputOf` in index.ts es rechnet: Schnappschuss des Jahres, die
// Abschlüsse des Objekts (`ledgerStatementsOfYear`) und der Tag. Die Abschlüsse liest es aus dem Ausschnitt: dort stehen
// die des Objekts (eingegrenzt wie im ganzen Bestand) und alle Heizkostenabrechnungen, von denen nur die seiner Anlagen
// zählen.
export function rentLedgerOfStock<S extends SliceSource & LedgerClosedSource>(stock: S, propertyId: string, year: number, day: string): RentLedger {
  return onProperty(stock, propertyId, `ledger:${year}:${day}`, (slice) => {
    const span = calendarYearPeriod(year)
    const snapshot = snapshotFor(slice, propertyId, span)
    const options = { asOf: day, statements: ledgerStatementsOfYear(slice, snapshot, propertyId, span) }
    return withEarlierDeferral(rentLedger(snapshot, options), snapshot, options)
  })
}

// Gezahlte Vorauszahlungen, die eine abgeschlossene Abrechnung des Objekts nicht anrechnet (#790, laterPrepayments.ts),
// zum Tag `asOf`, mit den Abrechnungen bis zum Ende des Folgejahrs: der Teil je Objekt von `computeLedgerFacts` in
// index.ts. Vorher je Bestand gerechnet, über alle Objekte; nach jedem Schreiben bei 50 Objekten rund elf Sekunden für
// die offenen Posten (#651). Liest wie das Mietkonto nur Schnappschuss und Abschlüsse.
export function laterPrepaymentsOfProperty<S extends SliceSource & LedgerClosedSource>(stock: S, propertyId: string, asOf: string): ReadonlyMap<string, number> {
  return onProperty(stock, propertyId, `later:${asOf}`, (slice) => {
    const year = Number(asOf.slice(0, 4))
    const snapshot = snapshotFor(slice, propertyId, calendarYearPeriod(year))
    const plantIds = new Set((snapshot.heatingPlants ?? []).map((p) => p.id))
    const source: LedgerClosedSource = slice
    const closed = source.closedSettlements.filter((c) => c.propertyId === propertyId)
    const closedHeating = (source.closedHeatingSettlements ?? []).filter((c) => plantIds.has(c.plantId))
    return laterPrepayments(snapshot, ledgerStatementsFor(snapshot, closed, closedHeating, `${year + 1}-12-31`, propertyId), asOf)
  })
}

// Die offene Grundmiete je Mieter mit Guthaben, für die Aufrechnung in der Seite „Abrechnung“ (#1013): ein Schnappschuss
// für alle Mieter (`openBaseRentReader`), die Abrechnung vom selben Tag. Die gebundenen Buchungen einer früheren
// Aufrechnung (`without`) stehen nicht im Bestand und deshalb im Schlüssel.
export function offsetOpenOfStock(stock: SliceSource, propertyId: string, period: BillingPeriod, day: string, without: ReadonlySet<string>): Record<string, number> {
  return onProperty(stock, propertyId, `offsetOpen:${period.from}:${period.to}:${day}:${[...without].sort().join(',')}`, (slice) => {
    const openOf = openBaseRentReader(slice, propertyId, day, without)
    return Object.fromEntries(settlementOfStock(slice, propertyId, period, day).statements.flatMap((st) => {
      if (st.balanceCents <= 0) return []
      const cents = openOf(st.tenancyId).reduce((a, o) => a + Math.max(0, o.cents), 0)
      return cents > 0 ? [[st.tenancyId, cents]] : []
    }))
  })
}

// Übersicht der Mieterhöhungen (#1067): liest nur Objekt, Wohnungen und Mietverhältnisse des Objekts aus dem Ausschnitt
// (rentIncreaseOverview.ts grenzt die Mietverhältnisse auf Einheiten des Objekts ein, denn der Ausschnitt führt auch
// fremde, die eine Kleinreparatur nennt). Gemerkt nur ohne Vergleichsmiete der Übersicht: Jeder eingegebene Wert wäre
// ein eigener Schlüssel und schöbe Abrechnung und Steuer aus dem Gemerkten (`MAX_PER_STOCK`); mit ihr wird frisch
// gerechnet.
type OverviewStock = SliceSource & { units: readonly Unit[]; tenancies: readonly Tenancy[]; properties: readonly Property[] }
export function rentIncreaseOverviewOfStock<S extends OverviewStock>(stock: S, propertyId: string, day: string, comparisonCentsPerM2: number | null): ReturnType<typeof rentIncreaseOverviewRows> {
  const compute = (slice: S) => {
    // Die Listen mit vollem Typ (der Ausschnitt schneidet sie mit denen des Schnappschusses)
    const properties: readonly Property[] = slice.properties
    const units: readonly Unit[] = slice.units
    const tenancies: readonly Tenancy[] = slice.tenancies
    const property = properties.find((p) => p.id === propertyId)
    if (!property) return { rows: [], notResidential: 0 }
    return rentIncreaseOverviewRows({ today: day, property, units, tenancies, comparisonCentsPerM2 })
  }
  if (comparisonCentsPerM2 !== null) return compute(stock)
  return onProperty(stock, propertyId, `rentOverview:${day}`, compute)
}
