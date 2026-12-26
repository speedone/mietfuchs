// Sonstige Forderungen gegen den Mieter (#1035, #900), die eine Stelle: je Forderung Betrag, Zahlungen der Art
// „Forderung“ mit ihrer Bestimmung und der offene Rest. Rein, liest nur den Bestand. Es lesen das Mietkonto, der
// Kontoauszug und die Aufstellung zum Auszug (GET /api/tenant-claims). Entwurf:
// docs/superpowers/specs/2026-12-19-forderungen-design.md.
//
// Die Kleinreparatur (#1035) ist eine abgeleitete Forderung: der Anteil des Mieters an einer ihm zugeordneten Reparatur
// (shared/smallRepair.ts, `tenantCents`). Er kann sich nachträglich verschieben, wenn eine früher erledigte Reparatur
// desselben Jahres dazukommt; der offene Rest folgt. Eine Zahlung auf eine Reparatur, die es so nicht mehr gibt
// (Position gelöscht, Zuordnung entfernt), steht unter `stale` und bleibt gebucht.
import { addMonths } from '../../shared/time/month.ts'
import { compareText } from '../../shared/apportion.ts'
import { germanDate } from '../../shared/law/register.ts'
import { readDay } from '../../shared/readDay.ts'
import { unreadableOf } from './unreadableEntries.ts'
import { compareName } from '../../shared/compareName.ts'
import { claimTargetOf, everyClaim, smallRepairDesignation, storedClaimDesignation } from '../../shared/claims.ts'
import { claimLimitation } from '../../shared/claimLimitation.ts'
import { smallRepairCommercialOn, smallRepairPaid, smallRepairYear, yearOfRepair, type SmallRepairPaid, type SmallRepairYear } from '../../shared/smallRepair.ts'
import type { ClaimNumber, TakenClaimNumber } from '../../shared/claimNumber.ts'
import { ledgerStart } from './rentAllocation.ts'
import type { CostItem, Payment, Property, StoredClaimKind, StoredTenantClaim, Tenancy, TenantClaims, TenantClaimView, Unit } from '../../shared/types.ts'

export type ClaimStock = {
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  costItems: readonly CostItem[]
  claimPayments: readonly Payment[]
  // #900: gespeicherte Forderungen, und die übrigen Zahlungen, um zu wissen, ob das Objekt ein Mietkonto führt.
  tenantClaims?: readonly StoredTenantClaim[]
  claimNumbers?: readonly ClaimNumber[]
  payments?: readonly Pick<Payment, 'id' | 'tenancyId' | 'kind' | 'amountCents' | 'date' | 'designatedMonth'>[]
  // #1119: ab wann ein anderes Programm die Mieten führt.
  properties?: readonly Pick<Property, 'id' | 'rentElsewhereFrom'>[]
  depositPaymentIds?: readonly string[]
}

// Die Art einer gespeicherten Forderung als Wort vor ihrem Grund.
export const STORED_CLAIM_LABELS: Record<StoredClaimKind, string> = { damage: 'Schaden', key: 'Schlüssel', arrears: 'Mietrückstand aus einem anderen Programm', other: 'Sonstiges' }

// Führt das Objekt ein Mietkonto (eine Mietzahlung über 0 eines seiner Mietverhältnisse)? Wie `keepsRentLedger` in
// db/tenantClaims.ts, hier aus dem Bestand. Eine Zahlung aus einer Verrechnung der Kaution zählt nicht (Durchsicht M1).
export function keepsLedgerIn(payments: readonly Pick<Payment, 'id' | 'tenancyId' | 'kind' | 'amountCents'>[], tenancyIds: ReadonlySet<string>, fromDeposit: ReadonlySet<string> = new Set()): boolean {
  return payments.some((p) => p.kind === 'rent' && p.amountCents > 0 && tenancyIds.has(p.tenancyId) && !fromDeposit.has(p.id))
}

type LedgerPayment = Pick<Payment, 'id' | 'tenancyId' | 'kind' | 'amountCents' | 'date'> & Partial<Pick<Payment, 'designatedMonth'>>
type LedgerPerson = Pick<Tenancy, 'id' | 'start' | 'end'> & Partial<Pick<Tenancy, 'contractDate' | 'rentDue' | 'rentDueDay'>>

// Die Monate, die das Mietkonto dieses Mietverhältnisses vor `from` führt (#1119); `null`, wenn keinen. Je Mietverhältnis:
// Wer vor dem Beginn der Erfassung auszog, hat kein Konto, auch wenn das Objekt eines führt (Durchsicht S3).
export function monthsLedBefore(tenancyId: string, from: string, payments: readonly LedgerPayment[], tenancies: readonly LedgerPerson[], fromDeposit: ReadonlySet<string> = new Set()): { start: string; end: string } | null {
  const tenancyIds = new Set(tenancies.map((t) => t.id))
  const own = payments.filter((p) => tenancyIds.has(p.tenancyId) && !fromDeposit.has(p.id))
  const t = tenancies.find((x) => x.id === tenancyId)
  if (!t || !keepsLedgerIn(own, tenancyIds)) return null
  const start = ledgerStart(t, own, Number(from.slice(0, 4)), tenancies)
  if (compareText(start.slice(0, 7), from) >= 0 || (t.end !== null && compareText(start, t.end) > 0)) return null
  const last = monthBefore(from)
  return { start: start.slice(0, 7), end: t.end !== null && compareText(t.end.slice(0, 7), last) < 0 ? t.end.slice(0, 7) : last }
}
const monthBefore = (month: string): string => addMonths(month, -1)

// Ist ein übernommener Mietrückstand (`arrears`) durch das eigene Mietkonto abgelöst? Ohne `from`, sobald das Objekt eines
// führt. Führt ab `from` ein anderes Programm die Mieten (#1119), nur ein Rückstand aus den Monaten, die das Konto dieses
// Mietverhältnisses davor führt: Er steht dort, und beide zusammen zählten doppelt (Gegenprüfung M2). Einer von vorher
// (S3) oder ab `from` kommt nur von dort. Dieselbe Regel entscheidet, was angelegt werden darf (db/tenantClaims.ts), und
// hält Buchungen fest, die eine Änderung sonst ohne Forderung stehen ließe (`keepingArrears`, M1).
export function arrearsSuperseded(claim: { tenancyId: string; date: string }, from: string | undefined, payments: readonly LedgerPayment[], tenancies: readonly LedgerPerson[], fromDeposit: ReadonlySet<string> = new Set()): boolean {
  if (from === undefined) return keepsLedgerIn(payments, new Set(tenancies.map((t) => t.id)), fromDeposit)
  const month = claim.date.slice(0, 7)
  if (compareText(month, from) >= 0) return false
  const led = monthsLedBefore(claim.tenancyId, from, payments, tenancies, fromDeposit)
  return led !== null && compareText(month, led.start) >= 0
}

// Ein Tag, den es nicht gibt, steht wörtlich da (Kleinreparatur aus einem alten Bestand, #1395)
const germanDay = (iso: string): string => { const d = readDay(iso); return d === null ? `„${iso}“` : germanDate(d) }

// Das Jahr der Kleinreparaturen eines Mietverhältnisses, wie die Übersicht GET /api/small-repairs es rechnet: Gewerbe am
// Tag der Reparatur nach dem Vertrag (Durchsicht S1 zu #982), bezahlt aus den Zahlungen im Mietkonto.
export function smallRepairYearIn(
  units: readonly Unit[], t: Tenancy, items: readonly CostItem[], year: number, paid: ReadonlyMap<string, SmallRepairPaid>,
): SmallRepairYear {
  const unit = units.find((u) => u.id === t.unitId)
  const parent = unit?.parentUnitId ? units.find((u) => u.id === unit.parentUnitId) : undefined
  return smallRepairYear(t, items, year, { commercialOn: (day) => unit !== undefined && smallRepairCommercialOn(t, unit, parent, day), paid })
}

export function tenantClaimsView(stock: ClaimStock, propertyId: string): TenantClaims {
  const unitName = new Map(stock.units.filter((u) => u.propertyId === propertyId).map((u) => [u.id, u.name]))
  const tenancies = stock.tenancies.filter((t) => unitName.has(t.unitId))
  const own = new Set(tenancies.map((t) => t.id))
  const items = stock.costItems.filter((c) => c.propertyId === propertyId)
  const payments = stock.claimPayments.filter((p) => own.has(p.tenancyId))
  const paid = smallRepairPaid(items, payments)
  // #1083: Zahlungen aus einer Verrechnung der Kaution, damit Unterlagen und Mietkonto „mit der Kaution verrechnet“ sagen.
  const fromDeposit = new Set(stock.depositPaymentIds ?? [])
  const paymentOf = (p: Payment): TenantClaimView['payments'][number] =>
    ({ paymentId: p.id, date: p.date, cents: p.amountCents, ...(fromDeposit.has(p.id) ? { fromDeposit: true as const } : {}) })
  const claims: TenantClaimView[] = []
  for (const t of tenancies) {
    const years = [...new Set(items.flatMap((c) => (c.smallRepair?.tenancyId === t.id ? [yearOfRepair(c.smallRepair.repairedOn)] : [])))].sort((a, b) => a - b)
    for (const year of years) {
      for (const line of smallRepairYearIn(stock.units, t, items, year, paid).lines) {
        // Ohne Anteil und ohne Zahlung gibt es nichts zu fordern (über der Grenze, Gutschrift, keine Klausel).
        if (line.tenantCents === 0 && line.paidCents === null) continue
        const designation = smallRepairDesignation(line.costItemId)
        const own = payments.filter((p) => p.tenancyId === t.id && p.designatedClaim === designation)
        const paidCents = own.reduce((s, p) => s + p.amountCents, 0)
        claims.push({
          designation, tenancyId: t.id, tenantName: t.tenantName, unitName: unitName.get(t.unitId) ?? '',
          kind: 'smallRepair', label: `Kleinreparatur: ${line.description || 'Reparatur'} vom ${germanDay(line.repairedOn)}`,
          date: line.repairedOn, amountCents: line.tenantCents, paidCents, openCents: line.tenantCents - paidCents,
          payments: own.map(paymentOf),
          costItemId: line.costItemId,
        })
      }
    }
  }
  // #900: die gespeicherten Forderungen. Ein Mietrückstand aus einem anderen Programm zählt nicht mehr, sobald das Objekt ein
  // Mietkonto führt (`superseded`, offen 0); dann kommt der Rückstand von dort.
  const elsewhereFrom = stock.properties?.find((p) => p.id === propertyId)?.rentElsewhereFrom
  const tenancyOf = new Map(tenancies.map((t) => [t.id, t]))
  // #1395: Eine Forderung ohne lesbaren Tag steht für sich (`unreadable`), mit ihrem Stand, aber ohne Tag und Frist. Abgelöst ist
  // sie nur, wo der Tag keine Rolle spielt. Führt ein anderes Programm die Mieten, hängt am Tag, ob das Mietkonto den Rückstand
  // schon enthält: Bis er stimmt, zählt sie nicht (`uncounted`, offen 0) und nimmt nichts an, sonst stünde der Betrag doppelt da.
  const unreadable: TenantClaimView[] = []
  for (const c of [...(stock.tenantClaims ?? []), ...unreadableOf(stock).tenantClaims]) {
    const t = tenancyOf.get(c.tenancyId)
    if (!t) continue
    const readable = readDay(c.date) !== null
    const designation = storedClaimDesignation(c.id)
    const mine = payments.filter((p) => p.tenancyId === t.id && p.designatedClaim === designation)
    const paidCents = mine.reduce((sum, p) => sum + p.amountCents, 0)
    const superseded = c.kind === 'arrears' && (readable || elsewhereFrom === undefined) && arrearsSuperseded(c, elsewhereFrom, stock.payments ?? [], tenancies, fromDeposit)
    const uncounted = c.kind === 'arrears' && !readable && elsewhereFrom !== undefined
    ;(readable ? claims : unreadable).push({
      designation, tenancyId: t.id, tenantName: t.tenantName, unitName: unitName.get(t.unitId) ?? '',
      kind: c.kind, label: `${STORED_CLAIM_LABELS[c.kind]}: ${c.reason}${readable ? ` vom ${germanDay(c.date)}` : ''}`,
      date: c.date, ...(readable ? {} : { dateUnreadable: true as const }), amountCents: c.amountCents, paidCents, openCents: superseded || uncounted ? 0 : c.amountCents - paidCents,
      payments: mine.map(paymentOf),
      claimId: c.id, reason: c.reason, ...(c.damageId !== undefined ? { damageId: c.damageId } : {}), taxable: c.taxable,
      ...(c.note !== undefined ? { note: c.note } : {}), ...(superseded ? { superseded: true as const } : {}), ...(uncounted ? { uncounted: true as const } : {}),
      ...(c.kind === 'arrears' && elsewhereFrom !== undefined && !superseded && !uncounted ? { payable: true as const } : {}),
    })
  }
  const numbers = new Map((stock.claimNumbers ?? []).map((n) => [`${n.tenancyId}|${n.designation}`, n.number]))
  for (const c of [...claims, ...unreadable]) {
    const number = numbers.get(`${c.tenancyId}|${c.designation}`)
    if (number !== undefined) c.number = number
  }
  // #1071: Verjährung je Forderung, die noch etwas fordert (offen über 0, nicht abgelöst).
  for (const c of claims) {
    const t = tenancyOf.get(c.tenancyId)
    if (t && c.openCents > 0 && !c.superseded) c.limitation = claimLimitation(c.kind, c.date, t)
  }
  const known = new Set([...claims, ...unreadable].map((c) => `${c.tenancyId}|${c.designation}`))
  const stale = payments
    .filter((p) => p.designatedClaim === undefined || p.designatedClaim === null || claimTargetOf(p.designatedClaim) === null || !known.has(`${p.tenancyId}|${p.designatedClaim}`))
    .map((p) => ({ paymentId: p.id, tenancyId: p.tenancyId, date: p.date, cents: p.amountCents, designatedClaim: p.designatedClaim ?? '' }))
  const inOrder = (a: TenantClaimView, b: TenantClaimView): number => compareName(a.unitName, b.unitName) || compareName(a.tenantName, b.tenantName) || compareText(a.date, b.date) || compareText(a.designation, b.designation)
  claims.sort(inOrder)
  return { claims, stale, ...(unreadable.length > 0 ? { unreadable: unreadable.sort(inOrder) } : {}) }
}

// Alle vergebenen Nummern (#1250), über alle Objekte: Ein zweites Mal vergeben fällt nur auf, wenn man sie alle kennt.
export function takenClaimNumbers(stock: Omit<ClaimStock, 'properties'> & { properties: readonly Pick<Property, 'id' | 'name' | 'rentElsewhereFrom'>[] }): TakenClaimNumber[] {
  const labels = new Map(stock.properties.flatMap((p) => everyClaim(tenantClaimsView(stock, p.id)).map((c) => [`${c.tenancyId}|${c.designation}`, c.label] as const)))
  return (stock.claimNumbers ?? []).map((n) => {
    const tenancy = stock.tenancies.find((t) => t.id === n.tenancyId)
    const unit = stock.units.find((u) => u.id === tenancy?.unitId)
    return {
      ...n, tenantName: tenancy?.tenantName ?? '', unitName: unit?.name ?? '',
      propertyName: stock.properties.find((p) => p.id === unit?.propertyId)?.name ?? '', label: labels.get(`${n.tenancyId}|${n.designation}`) ?? null,
    }
  })
}
