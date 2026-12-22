// Gesamtsicht über alle Objekte (#96 PR 3, Entwurf docs/superpowers/specs/2026-10-30-steuer-objekt-ruecklage-design.md,
// Teil C). Sie rechnet nichts Neues: je Objekt **ein** Bericht aus `taxReportFor`, derselbe wie auf der Steuerseite des
// Objekts (/api/taxreport), und daraus dieselben Felder (Durchsicht S1, eine Quelle für die maßgebliche Summe):
// Einnahmen = Zeile 32 (`income.received.totalCents`, Zehn-Tage-Regel angewandt) mit den Zeilen aus
// shared/taxIncomeLines.ts, Werbungskosten nach Raten (`expenses.deductibleCents`, § 82b EStDV), Überschuss
// `surplusReceivedCents`. `paidCents` und `surplusPaidCents` (nach Datum) liest sie nicht. Die Rückgriffe der Verteilung auf
// das Jahr des Abflusses rechnet `taxReportFor` selbst mit `received: false` (Durchsicht X10).
//
// `hasRental` (Durchsicht R-C): ein Mietverhältnis im Jahr, Einnahmen nach Zeile 32 oder abziehbare Werbungskosten; auch
// bei Leerstand mit Vermietungsabsicht sind Werbungskosten abziehbar. Eine Zahlung, die nach der Zehn-Tage-Regel in ein
// anderes Jahr gehört, zählt nicht (§ 11 Abs. 1 Satz 2 EStG; Durchsicht S2). Nur solche Objekte bekommen eine laufende
// Nummer der Anlage V, in der Reihenfolge der Objekte, und nur sie zählen in die Summe (Durchsicht S1: die Summe der
// sichtbaren Beträge; ein selbst bewohntes Objekt brächte sonst seinen privaten Teil hinein). Ein Objekt ohne steht
// neutral in der Liste, ohne Aussage über die Pflicht zur Anlage V (ob eine Vermietungsabsicht besteht, weiß Mietfuchs
// nicht).
//
// Scheitert der Bericht eines Objekts (etwa die Meldung aus `paidWhollyIn`), steht die Meldung in seiner Zeile, und es
// zählt nicht in die Summe; die übrigen Objekte rechnen weiter. Ab diesem Objekt bekommt keines mehr eine Nummer
// (Durchsicht S3), denn ob das Objekt mit Fehler eine trägt, steht erst nach der Behebung fest.
import type { Property, TaxOverview, TaxOverviewRow, TaxOverviewSums, TaxReport } from '../../shared/types.ts'
import { incomeLines, type IncomeLineAmounts } from '../../shared/taxIncomeLines.ts'
import { taxReportFor } from './calc.ts'

const zeroLines = (): IncomeLineAmounts => ({
  homes: 0, inclusive: 0, unallocated: 0, relatives: 0, allocations: 0, flatRate: 0, settlement: 0,
  relativesAllocations: 0, relativesSettlement: 0, formerYears: 0, formerYearsAllocations: 0, totalCents: 0,
})

const zeroSums = (): TaxOverviewSums => ({
  incomeCents: 0, incomeLines: zeroLines(), sollCents: 0, expensesTotalCents: 0, privateCents: 0, gratuitousCents: 0,
  deferredCents: 0, deductibleCents: 0, reserveContributionCents: 0, surplusCents: 0, surplusSollCents: 0,
})

function sumsOf(report: TaxReport): TaxOverviewSums {
  const received = report.income.received
  const lines = incomeLines(report)
  // Die Route rechnet immer mit `received`; ohne wäre die Zeile 32 nicht bekannt, und eine Summe nach Datum wäre eine
  // andere Zahl als auf der Seite.
  if (received === undefined || lines === null || report.surplusReceivedCents === undefined) {
    throw new Error('Die Steuerübersicht dieses Objekts ist ohne die Einnahmen nach Zeilen gerechnet.')
  }
  return {
    incomeCents: received.totalCents,
    incomeLines: lines,
    sollCents: report.income.sollCents,
    expensesTotalCents: report.expenses.totalCents,
    privateCents: report.expenses.privateCents,
    gratuitousCents: report.expenses.gratuitousCents ?? 0,
    deferredCents: report.expenses.deferredCents ?? 0,
    deductibleCents: report.expenses.deductibleCents,
    reserveContributionCents: report.reserveContributionCents,
    surplusCents: report.surplusReceivedCents,
    surplusSollCents: report.surplusSollCents,
    ...(report.rentElsewhere ? { rentElsewhereCents: report.rentElsewhere.sollCents } : {}),
    ...(received.arrearsClaimVatCents ? { arrearsClaimVatCents: received.arrearsClaimVatCents } : {}),
    ...(received.claimsNotTaxedCents ? { claimsNotTaxedCents: received.claimsNotTaxedCents } : {}),
  }
}

function hasRental(report: TaxReport, sums: TaxOverviewSums): boolean {
  return report.costModels.tenancies > 0 || sums.incomeCents !== 0 || sums.deductibleCents !== 0
}

function add(a: TaxOverviewSums, b: TaxOverviewSums): TaxOverviewSums {
  const lines = { ...a.incomeLines }
  for (const k of Object.keys(lines) as (keyof IncomeLineAmounts)[]) if (k !== 'vat' && k !== 'smallRepair' && k !== 'claims' && k !== 'arrearsClaims') lines[k] += b.incomeLines[k]
  // #982: Erstattungen für Kleinreparaturen ebenso nur, wo es sie gibt.
  const smallRepair = (a.incomeLines.smallRepair ?? 0) + (b.incomeLines.smallRepair ?? 0)
  if (smallRepair !== 0) lines.smallRepair = smallRepair
  // #900: Zahlungen auf sonstige Forderungen ebenso.
  const claims = (a.incomeLines.claims ?? 0) + (b.incomeLines.claims ?? 0)
  if (claims !== 0) lines.claims = claims
  const arrearsClaims = (a.incomeLines.arrearsClaims ?? 0) + (b.incomeLines.arrearsClaims ?? 0)
  if (arrearsClaims !== 0) lines.arrearsClaims = arrearsClaims
  // #884: Die vereinnahmte Umsatzsteuer nur, wo ein Objekt sie hat; ohne bleibt die Gesamtsicht, wie sie war.
  const vat = (a.incomeLines.vat ?? 0) + (b.incomeLines.vat ?? 0)
  if (a.incomeLines.vat !== undefined || b.incomeLines.vat !== undefined) lines.vat = vat
  return {
    incomeCents: a.incomeCents + b.incomeCents,
    incomeLines: lines,
    sollCents: a.sollCents + b.sollCents,
    expensesTotalCents: a.expensesTotalCents + b.expensesTotalCents,
    privateCents: a.privateCents + b.privateCents,
    gratuitousCents: a.gratuitousCents + b.gratuitousCents,
    deferredCents: a.deferredCents + b.deferredCents,
    deductibleCents: a.deductibleCents + b.deductibleCents,
    reserveContributionCents: a.reserveContributionCents + b.reserveContributionCents,
    surplusCents: a.surplusCents + b.surplusCents,
    surplusSollCents: a.surplusSollCents + b.surplusSollCents,
    ...(a.rentElsewhereCents || b.rentElsewhereCents ? { rentElsewhereCents: (a.rentElsewhereCents ?? 0) + (b.rentElsewhereCents ?? 0) } : {}),
    ...(a.arrearsClaimVatCents || b.arrearsClaimVatCents ? { arrearsClaimVatCents: (a.arrearsClaimVatCents ?? 0) + (b.arrearsClaimVatCents ?? 0) } : {}),
    ...((a.claimsNotTaxedCents ?? 0) + (b.claimsNotTaxedCents ?? 0) !== 0 ? { claimsNotTaxedCents: (a.claimsNotTaxedCents ?? 0) + (b.claimsNotTaxedCents ?? 0) } : {}),
  }
}

// `properties` in der Reihenfolge der Objekte (`listProperties`). `reportOf` ist die Naht für den Test eines Objekts mit
// Fehler; sonst immer `taxReportFor`.
export function taxOverview<S extends Parameters<typeof taxReportFor>[0]>(
  source: S, properties: readonly Pick<Property, 'id' | 'name' | 'kind' | 'archivedOn'>[], year: number,
  reportOf: (source: S, propertyId: string, year: number) => TaxReport = taxReportFor,
): TaxOverview {
  let number = 0
  let failed = false
  let totals = zeroSums()
  const rows: TaxOverviewRow[] = properties.map((p) => {
    // Archiviert (#802, Entwurf 15): nur gekennzeichnet; die Zahlen richten sich nach den Daten, nie nach dem Schalter.
    const head = { propertyId: p.id, name: p.name, kind: p.kind, ...(p.archivedOn ? { archivedOn: p.archivedOn } : {}) }
    let report: TaxReport
    let sums: TaxOverviewSums
    try {
      report = reportOf(source, p.id, year)
      sums = sumsOf(report)
    } catch (err) {
      failed = true
      return { ...head, ok: false as const, error: err instanceof Error ? err.message : String(err) }
    }
    const rental = hasRental(report, sums)
    if (rental) totals = add(totals, sums)
    return { ...head, ok: true as const, hasRental: rental, number: rental && !failed ? ++number : null, sums }
  })
  return { year, rows, totals }
}
