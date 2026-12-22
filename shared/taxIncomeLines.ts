// Die Beträge der Einnahmenzeilen der Anlage V aus `income.received` (#312 PR 3, Durchsicht S1): **eine Rechnung** für die
// Steuerseite (client/src/taxIncome.ts, mit Beschriftungen und Zeilennummern), `Einnahmen.csv` (server/src/taxReceipts.ts)
// und die Gesamtsicht (#96 PR 3, server/src/taxOverview.ts). Ohne Beschriftungen, ohne Zeilennummern (die stehen je Jahr in
// client/src/anlageV.ts) und ohne eigene Auslegung: Die Zuordnung der Teile zu den Zeilen hat der Server schon getroffen
// (calc.ts, `receivedIncome`); hier wird nur nach Angehörigen getrennt und summiert.
//
// Die Summe ist Zeile 32 und gleich `received.totalCents` (Invariante in invariant-steuer-zufluss.test.ts).
import type { TaxReceived, TaxReceivedTenancy, TaxReport } from './types.ts'

// Je Mietverhältnis (eine Zeile von `Einnahmen.csv`).
export type TenancyIncome = {
  rentCents: number // Miete ohne Umlagen (Zeile 15/18 bzw. 19), samt Inklusivmiete und Zahlungen ohne vereinbarte Miete
  inclusiveRentCents: number // davon Inklusivmiete
  unallocatedCents: number // davon ohne vereinbarte Miete
  allocationsCents: number // Umlagen laufend (Zeile 20 bzw. 22)
  flatRateCents: number // davon Pauschale
  settlementCents: number // Nachzahlung minus Erstattung aus der Abrechnung (Zeile 21 bzw. 23)
  formerYearsCents: number // Mieten für frühere Jahre (Zeile 25)
  totalCents: number // was in diesem Jahr zählt (Beitrag zu Zeile 32)
  fromPreviousCents: number // darin aus dem Vorjahr nach der Zehn-Tage-Regel
  forwardCents: number // nicht darin: zählt nach der Zehn-Tage-Regel im Folgejahr
  paidInYearCents: number // nach Datum im Jahr gezahlt (Kontoauszug) = total − fromPrevious + forward
  // Vereinnahmte Umsatzsteuer (#884, Zeile 27 im Vordruck 2025), nur mit Steuerstaffel. Dann stehen Miete, Umlagen,
  // Abrechnung und frühere Jahre oben ohne sie, und `totalCents` ist die Summe einschließlich der Steuer.
  vatCents?: number
}

export function tenancyIncome(t: Omit<TaxReceivedTenancy, 'tenancyId' | 'unitId' | 'tenantName' | 'unitName' | 'start' | 'end' | 'relative'>): TenancyIncome {
  const totalCents = t.rentCents + t.allocationsCents + t.settlementCents + t.formerYearsCents
  // #884: die Steuer aus ihren Zeilen (und den „davon“-Teilen) in die eigene.
  const v = t.vat
  return {
    rentCents: t.rentCents - (v?.rentCents ?? 0), inclusiveRentCents: t.inclusiveRentCents - (v?.inclusiveRentCents ?? 0), unallocatedCents: t.unallocatedCents,
    allocationsCents: t.allocationsCents - (v?.allocationsCents ?? 0), flatRateCents: t.flatRateCents - (v?.flatRateCents ?? 0),
    settlementCents: t.settlementCents - (v?.settlementCents ?? 0), formerYearsCents: t.formerYearsCents - (v?.formerYearsCents ?? 0),
    totalCents, fromPreviousCents: t.fromPreviousCents, forwardCents: t.forwardCents, paidInYearCents: totalCents - t.fromPreviousCents + t.forwardCents,
    ...(v ? { vatCents: v.rentCents + v.allocationsCents + v.settlementCents + v.formerYearsCents } : {}),
  }
}

// Was in keiner Zeile von `byTenancy` steht: Mietzahlungen an ein Mietverhältnis, das der Schnappschuss nicht führt
// (`unassignedCents`), und Zahlungen aus der Abrechnung ohne Mietverhältnis der Liste. Nach `snapshotFor` gibt es beides
// nicht; `null`, wenn nichts übrig ist.
export function unassignedIncome(report: Pick<TaxReport, 'income'>): TenancyIncome | null {
  const r = report.income.received
  if (!r) return null
  const balance = report.income.settlementBackPaymentsCents - report.income.settlementRefundsCents
  const settlementCents = balance - r.byTenancy.reduce((a, t) => a + t.settlementCents, 0)
  if (r.unassignedCents === 0 && settlementCents === 0) return null
  return tenancyIncome({
    rentCents: r.unassignedCents, inclusiveRentCents: 0, unallocatedCents: r.unassignedCents, allocationsCents: 0, flatRateCents: 0,
    settlementCents, formerYearsCents: 0, forwardCents: 0, fromPreviousCents: 0,
  })
}

// Die Zeilen des Vordrucks: ohne Angehörige 15/18, 20, 21, 25; die Angehörigen in 19, 22, 23 (Zeile 25 trennt der
// Vordruck nicht). `null` ohne `received` (Option `received: false`).
export type IncomeLineAmounts = {
  homes: number; inclusive: number; unallocated: number
  relatives: number
  allocations: number; flatRate: number
  settlement: number
  relativesAllocations: number; relativesSettlement: number
  formerYears: number; formerYearsAllocations: number
  // Vereinnahmte Umsatzsteuer (#884), nur mit Steuerstaffel; die Zeilen oben dann ohne sie.
  vat?: number
  // Erstattungen für Kleinreparaturen (#982), sonstige Einnahmen; nur ≠ 0.
  smallRepair?: number
  // Zahlungen auf sonstige Forderungen (#900, Schaden, Schlüssel, Sonstiges), soweit sie Einnahmen sind; nur ≠ 0.
  claims?: number
  // Mietrückstände aus einem anderen Programm, als Forderung gezahlt (#1119); nur ≠ 0.
  arrearsClaims?: number
  totalCents: number
}

export function incomeLines(report: Pick<TaxReport, 'income'>): IncomeLineAmounts | null {
  const r: TaxReceived | undefined = report.income.received
  if (!r) return null
  const out: IncomeLineAmounts = {
    homes: 0, inclusive: 0, unallocated: 0, relatives: 0, allocations: 0, flatRate: 0, settlement: 0,
    relativesAllocations: 0, relativesSettlement: 0, formerYears: 0, formerYearsAllocations: r.formerYearsAllocationsCents - r.byTenancy.reduce((a, t) => a + (t.vat?.formerYearsAllocationsCents ?? 0), 0), totalCents: 0,
  }
  const rows: { relative: boolean; x: TenancyIncome }[] = r.byTenancy.map((t) => ({ relative: t.relative, x: tenancyIncome(t) }))
  const rest = unassignedIncome(report)
  if (rest) rows.push({ relative: false, x: rest })
  for (const { relative, x } of rows) {
    if (relative) {
      out.relatives += x.rentCents
      out.relativesAllocations += x.allocationsCents
      out.relativesSettlement += x.settlementCents
    } else {
      out.homes += x.rentCents
      out.inclusive += x.inclusiveRentCents
      out.unallocated += x.unallocatedCents
      out.allocations += x.allocationsCents
      out.flatRate += x.flatRateCents
      out.settlement += x.settlementCents
    }
    out.formerYears += x.formerYearsCents
    if (x.vatCents !== undefined) out.vat = (out.vat ?? 0) + x.vatCents
    out.totalCents += x.totalCents
  }
  if (r.smallRepairCents) {
    out.smallRepair = r.smallRepairCents
    out.totalCents += r.smallRepairCents
  }
  if (r.claimCents) {
    out.claims = r.claimCents
    out.totalCents += r.claimCents
  }
  if (r.arrearsClaimCents) {
    out.arrearsClaims = r.arrearsClaimCents
    out.totalCents += r.arrearsClaimCents
  }
  return out
}

// Der Stellplatz als eigener Posten (#829), als „davon“ zur Miete ohne Umlagen der übrigen (Zeile 15/18); der der
// Angehörigen steckt in ihrer Zeile 19. Eine eigene Funktion statt eines Felds von `IncomeLineAmounts`, damit die
// Gesamtsicht über alle Objekte (taxOverview.ts) unverändert bleibt. 0 ohne `received` oder ohne Stellplatz.
export function parkingIncome(report: Pick<TaxReport, 'income'>): number {
  return (report.income.received?.byTenancy ?? []).filter((t) => !t.relative).reduce((a, t) => a + (t.parkingCents ?? 0) - (t.vat?.parkingCents ?? 0), 0)
}
