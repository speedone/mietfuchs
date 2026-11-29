// Was aus einer abgeschlossenen Abrechnung offen ist (#308, #763): **die eine Stelle**. Rein.
//
// Nachzahlung (positiv) oder Guthaben (negativ) je Mietverhältnis und **aktuellem** Abschluss, davon abgezogen die
// Zahlungen der Art „Abrechnung“, ergibt den offenen Rest. Abgeleitet, nie gespeichert. Es lesen: der Vorschlag im
// Kontoauszug (bank/settlementMatch.ts über `bankLedgerOf` in index.ts), das Mietkonto, das Cockpit und die Übersicht
// „Ergebnis je Mieter“ (alle über `GET /api/settlement-claims` bzw. `claimsOfStock`), die Zahlungserinnerung
// (client/src/settlementReminder.ts, aus derselben Antwort). Die Steuer liest nicht den offenen Rest, sondern die
// Zahlungen (Zufluss, § 11 Abs. 1 EStG).
//
// Fachliche Regeln (Issue #308 mit dem Kommentar dazu, #763):
// 1. Es zählt nur der aktuelle Abschluss, also das, was der Mieter bekommen hat. Eine Live-Berechnung kann sich noch
//    ändern; eine wieder geöffnete Abrechnung steht nicht mehr unter den Abschlüssen, und ein alter Stand aus
//    `closed_settlement_history` wird nie gelesen. Nach erneutem Abschluss rechnen schon gebuchte Zahlungen gegen den
//    neuen Stand. Solange sie offen ist, steht eine schon gebuchte Zahlung als „nicht zugeordnet“ da (`unassigned`).
// 2. Offen ist die Nachzahlung (bzw. das Guthaben) abzüglich der Zahlungen der Art „Abrechnung“. Eine Zahlung trägt
//    keinen Zeitraum; sie gehört deshalb zu den Abrechnungen, deren Zeitraum vor ihrem Datum endete, und tilgt davon die
//    älteste zuerst (wie § 366 Abs. 2 BGB bei gleichartigen Forderungen ohne Bestimmung: zuletzt die ältere). Eine Zahlung
//    mindert nur Beträge ihrer Richtung: Eine Nachzahlung des Mieters kein Guthaben, eine Auszahlung keine Nachzahlung.
//    Was keiner Abrechnung zuzuordnen ist (eine Abrechnung von vor Mietfuchs, eine wieder geöffnete, ein zu viel
//    gezahlter Betrag), bleibt als Rest der Zahlung in `unassigned`; er zählt nirgends ein zweites Mal.

import { plantRules, settledSeparately } from '../../shared/heatingPeriod.ts'
import { periodLabel, periodOfKey, rulesOf } from '../../shared/period.ts'
import type { BillingPeriod, HeatingPlant, Payment, PeriodKey, Property, SettlementClaim, SettlementClaims, SettlementClaimSource, Tenancy, Unit, UnassignedSettlementPayment } from '../../shared/types.ts'
import { compareText } from './apportion.ts'
import { openFrozen } from './frozenStand.ts'

// Nachzahlung (positiv) oder Guthaben (negativ) eines Mietverhältnisses aus einem Abschluss.
export type ClosedBalance = {
  // Fest je Abrechnung und Mietverhältnis.
  key: string
  tenancyId: string
  // „Abrechnung 2025“, „Abrechnung Heizkosten 2024/2025“ (wie „Heizkosten …“ in `depositStatements`)
  label: string
  // Letzter Tag des Zeitraums: Eine Zahlung davor gehört nicht zu dieser Abrechnung.
  periodTo: string
  sentAt: string | null
  // Tag des Abschlusses (Datumsteil von `closedAt`). Ohne Versanddatum der früheste Tag, an dem ein Umsatz zu dieser
  // Abrechnung gehören kann (Durchsicht PR #654, 1); den Abzug gebuchter Zahlungen begrenzt er nicht, sonst nähme ein
  // erneuter Abschluss sie wieder heraus.
  closedOn: string
  // Gegenteil von `balanceCents` der Mieterabrechnung: positiv schuldet der Mieter.
  dueCents: number
}

// Woher der Abschluss stammt: Abrechnung des Objekts oder getrennte Heizkostenabrechnung einer Anlage (Weg d).
export type SourcedBalance = ClosedBalance & { source: SettlementClaimSource }

// Ein Teil einer Zahlung der Art „Abrechnung“, angerechnet auf diese Abrechnung (Betrag mit dem Vorzeichen der Zahlung).
export type ClaimPayment = { paymentId: string; date: string; cents: number }

export type OpenSettlement = ClosedBalance & { openCents: number }

type ClosedArchive = { period: PeriodKey; closedAt: string; sentAt: string | null; settlement: unknown }

// Je Mietverhältnis die Summe der `balanceCents` seiner Mieterabrechnungen im Archivstück. Vorsichtig gelesen: Eine
// frühere Version kann es geschrieben haben (wie `balanceOf` in db/deposits.ts). `heating`: nur die Mieterabrechnungen der
// Heizkostenabrechnung, sonst nur die übrigen (wie `creditedByTenancy` in ledgerStatements.ts).
export function balancesIn(settlement: unknown, heating: boolean): Map<string, number> {
  const out = new Map<string, number>()
  const stand = openFrozen(settlement)
  if (stand === null) return out
  const statements: unknown = Reflect.get(stand, 'statements')
  if (!Array.isArray(statements)) return out
  for (const st of statements) {
    if (st === null || typeof st !== 'object') continue
    const id: unknown = Reflect.get(st, 'tenancyId')
    const cents: unknown = Reflect.get(st, 'balanceCents')
    if ((Reflect.get(st, 'scope') === 'heating') !== heating) continue
    if (typeof id !== 'string' || typeof cents !== 'number' || !Number.isSafeInteger(cents)) continue
    out.set(id, (out.get(id) ?? 0) + cents)
  }
  return out
}

export function closedBalancesOf(input: {
  properties: readonly Pick<Property, 'id' | 'periodRules'>[]
  heatingPlants: readonly Pick<HeatingPlant, 'id' | 'propertyId' | 'periodStartMonth' | 'periodChanges' | 'separateSpans'>[]
  closed: readonly (ClosedArchive & { propertyId: string })[]
  closedHeating: readonly (ClosedArchive & { plantId: string })[]
}): SourcedBalance[] {
  const out: SourcedBalance[] = []
  const rulesOfProperty = (id: string) => rulesOf(input.properties.find((p) => p.id === id))
  const add = (owner: string, c: ClosedArchive, p: BillingPeriod, source: SettlementClaimSource) => {
    const heating = source.kind === 'heating'
    for (const [tenancyId, cents] of balancesIn(c.settlement, heating)) {
      if (cents === 0) continue
      const label = heating ? `Abrechnung Heizkosten ${periodLabel(p)}` : `Abrechnung ${periodLabel(p)}`
      out.push({ key: `${owner}|${c.period}|${tenancyId}`, tenancyId, label, periodTo: p.to, sentAt: c.sentAt, closedOn: c.closedAt.slice(0, 10), dueCents: -cents, source })
    }
  }
  for (const c of input.closed) {
    const p = periodOfKey(rulesOfProperty(c.propertyId), c.period)
    if (p !== null) add(`objekt:${c.propertyId}`, c, p, { kind: 'property', propertyId: c.propertyId, period: c.period })
  }
  // Eine Heizperiode zählt nur, solange sie getrennt abgerechnet wird (wie `depositStatements` in db/deposits.ts).
  for (const c of input.closedHeating) {
    const plant = input.heatingPlants.find((x) => x.id === c.plantId)
    if (!plant) continue
    const objectRules = rulesOfProperty(plant.propertyId)
    const h = periodOfKey(plantRules(plant, objectRules), c.period)
    if (h !== null && settledSeparately(plant, objectRules, h)) add(`anlage:${c.plantId}`, c, h, { kind: 'heating', plantId: c.plantId, propertyId: plant.propertyId, period: c.period })
  }
  return out
}

type SettlementPayment = Pick<Payment, 'id' | 'tenancyId' | 'date' | 'amountCents' | 'kind'>

// Regel 2: der offene Rest je Abrechnung, die angerechneten Teile jeder Zahlung und der Rest, der keiner Abrechnung
// zuzuordnen ist. Jede Zahlung zählt genau einmal: Summe ihrer Teile plus Rest gleich ihrem Betrag.
export function settlementLedgerOf<B extends ClosedBalance>(balances: readonly B[], payments: readonly SettlementPayment[]): {
  open: (B & { openCents: number; payments: ClaimPayment[] })[]
  unassigned: (ClaimPayment & { tenancyId: string })[]
} {
  const open = balances.map((b) => ({ ...b, openCents: b.dueCents, payments: [] as ClaimPayment[] }))
  const oldestFirst = [...open].sort((a, b) => compareText(a.periodTo, b.periodTo) || compareText(a.key, b.key))
  const settlementPayments = payments.filter((p) => p.kind === 'settlement' && p.amountCents !== 0)
    .sort((a, b) => compareText(a.date, b.date) || compareText(a.id, b.id))
  const unassigned: (ClaimPayment & { tenancyId: string })[] = []
  for (const p of settlementPayments) {
    const sign = Math.sign(p.amountCents)
    let rest = Math.abs(p.amountCents)
    for (const o of oldestFirst) {
      if (rest === 0) break
      if (o.tenancyId !== p.tenancyId || compareText(o.periodTo, p.date) >= 0 || Math.sign(o.openCents) !== sign) continue
      const take = Math.min(rest, Math.abs(o.openCents))
      o.openCents -= sign * take
      o.payments.push({ paymentId: p.id, date: p.date, cents: sign * take })
      rest -= take
    }
    if (rest > 0) unassigned.push({ paymentId: p.id, tenancyId: p.tenancyId, date: p.date, cents: sign * rest })
  }
  return { open, unassigned }
}

// Nur der offene Rest, für den Vorschlag im Kontoauszug.
export function openSettlementsOf<B extends ClosedBalance>(balances: readonly B[], payments: readonly SettlementPayment[]): (B & { openCents: number })[] {
  return settlementLedgerOf(balances, payments).open
}

// Aus dem ganzen Bestand (Abschlüsse beider Arten, alle Zahlungen): was `GET /api/settlement-claims`, das Cockpit und der
// Kontoauszug lesen. Ausdrücklich die Abschlüsse der Datenbank, nie die Live-Berechnung.
export function claimsOfStock(stock: {
  properties: readonly Pick<Property, 'id' | 'periodRules'>[]
  heatingPlants: readonly Pick<HeatingPlant, 'id' | 'propertyId' | 'periodStartMonth' | 'periodChanges' | 'separateSpans'>[]
  closedSettlements: readonly (ClosedArchive & { propertyId: string })[]
  closedHeatingSettlements: readonly (ClosedArchive & { plantId: string })[]
  payments: readonly SettlementPayment[]
}) {
  return settlementLedgerOf(closedBalancesOf({
    properties: stock.properties,
    heatingPlants: stock.heatingPlants,
    closed: stock.closedSettlements,
    closedHeating: stock.closedHeatingSettlements,
  }), stock.payments)
}

// Die Antwort von `GET /api/settlement-claims` für ein Objekt: die Posten seiner Abschlüsse (auch der getrennten
// Heizkostenabrechnung seiner Anlagen) mit Namen, dazu die nicht zugeordneten Teile von Zahlungen seiner Mietverhältnisse.
// Sortiert nach Ende des Zeitraums (jüngste zuerst), dann Wohnung und Mieter.
export function settlementClaimsView(stock: Parameters<typeof claimsOfStock>[0] & {
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'end'>[]
  units: readonly Pick<Unit, 'id' | 'name' | 'propertyId'>[]
}, propertyId: string): SettlementClaims {
  const unitOf = new Map(stock.units.map((u) => [u.id, u]))
  const tenancyOf = new Map(stock.tenancies.map((t) => [t.id, t]))
  const names = (tenancyId: string) => {
    const t = tenancyOf.get(tenancyId)
    return { tenantName: t?.tenantName ?? '', unitName: (t && unitOf.get(t.unitId)?.name) ?? '', tenancyEnd: t?.end ?? null, propertyId: t ? unitOf.get(t.unitId)?.propertyId ?? null : null }
  }
  const { open, unassigned } = claimsOfStock(stock)
  const claims: SettlementClaim[] = open.filter((o) => o.source.propertyId === propertyId).map((o) => {
    const n = names(o.tenancyId)
    return {
      key: o.key, tenancyId: o.tenancyId, tenantName: n.tenantName, unitName: n.unitName, tenancyEnd: n.tenancyEnd, label: o.label,
      source: o.source, periodTo: o.periodTo, sentAt: o.sentAt, closedOn: o.closedOn, dueCents: o.dueCents, openCents: o.openCents, payments: o.payments,
    }
  }).sort((a, b) => compareText(b.periodTo, a.periodTo) || compareText(a.unitName, b.unitName) || compareText(a.tenantName, b.tenantName) || compareText(a.key, b.key))
  const rest: UnassignedSettlementPayment[] = unassigned.flatMap((u) => {
    const n = names(u.tenancyId)
    return n.propertyId === propertyId ? [{ paymentId: u.paymentId, tenancyId: u.tenancyId, tenantName: n.tenantName, unitName: n.unitName, date: u.date, cents: u.cents }] : []
  })
  return { claims, unassigned: rest }
}
