// Geldfluss vor Finanzierung je Objekt und Kalenderjahr (#1148, Schritt 2). **Keine zweite Rechnung**: Je Jahr wird der Bericht der
// Steuer (`taxReportFor`, derselbe wie auf der Seite Steuer) in Zeilen zerlegt. Einnahmen sind dessen Zahlungen nach Datum, nicht
// Zeile 32 (Zehn-Tage-Regel), Kosten dessen Bruttosumme vor allen Kürzungen, nicht die abziehbaren Werbungskosten.
//
// **Jede Position steht in genau einer Zeile**, in dieser Reihenfolge: aus der Rücklage bezahlt (das Geld der Gemeinschaft, die
// Zuführung war der Abfluss), vor dem Übergang beim Kauf bezahlt, vermutlich Finanzierung (nur nach dem Text zu erkennen), sonst
// Kosten; von denen geht der private Teil laut Steuer ab. **Wer vor dem Übergang gezahlt hat, weiß Mietfuchs nicht**: Verkäufer oder
// Käufer, der vor dem Einzug renoviert. Deshalb zählt es nicht und steht mit jeder Position da, auch aus den Jahren davor.
import type { TaxExpenseItem, TaxReport } from '../../shared/types.ts'
import type { OwnCosts } from '../../shared/propertyReturn.ts'
import { noLines, type CashFlowYear, type CashItem, type CashLine } from '../../shared/cashFlow.ts'
import { isNotAllocable, looksLikeFinancing, RESERVE_CONTRIBUTION_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY } from '../../shared/categories.ts'
import { allowsPaidOn } from '../../shared/paidOn.ts'
import { vatMonthOf } from '../../shared/monthRate.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { compareText } from './apportion.ts'
import { caretakerOffsetsAsOf, caretakerOffsetsForTax } from './caretaker.ts'
import { snapshotFor, type Snapshot } from './snapshot.ts'
import { firstYearOf } from './surplusYears.ts'

type Source = Parameters<typeof snapshotFor>[0]
export type CashFlowInput = { source: Source; propertyId: string; today: string; reportOf: (year: number) => TaxReport }
// `ownCosts`: je Jahr mit einer Zahlung oder Kostenposition die nicht umgelegten Kosten, für die Mietrendite nach Kosten; `null`, wenn
// die Steuer des Jahres nicht rechnet. Ein Jahr, das fehlt, hat keine Erfassung.
export type CashFlow = { years: CashFlowYear[]; ownCosts: Map<number, OwnCosts | null> }

// Der steuerpflichtig vermietete Anteil eines Jahres, je Einheit und für das ganze Gebäude nach Fläche (§ 15 Abs. 4 UStG): Nur in
// diesem Umfang ist die Vorsteuer abziehbar. Je Einheit zählen die vermieteten Monate; ohne Mieter gibt es keinen Anteil.
function taxableShare(snapshot: Pick<Snapshot, 'units' | 'tenancies'>, year: number): (unitIds: readonly string[] | null) => number {
  const shares = new Map(snapshot.units.map((u) => {
    let rented = 0
    let taxed = 0
    for (const t of snapshot.tenancies) {
      if (t.unitId !== u.id) continue
      for (let m = 1; m <= 12; m++) {
        const month = `${year}-${String(m).padStart(2, '0')}`
        if (compareText(t.start.slice(0, 7), month) > 0 || (t.end !== null && compareText(t.end.slice(0, 7), month) < 0)) continue
        const vat = vatMonthOf(t, month)
        rented++
        if (vat?.taxable) taxed += vat.share
      }
    }
    return [u.id, { area: u.areaM2, share: rented > 0 ? taxed / rented : 0 }]
  }))
  return (unitIds) => {
    const list = [...shares].filter(([id]) => unitIds === null || unitIds.includes(id)).map(([, s]) => s)
    const area = list.reduce((a, s) => a + s.area, 0)
    if (area > 0) return list.reduce((a, s) => a + s.area * s.share, 0) / area
    return list.length > 0 ? list.reduce((a, s) => a + s.share, 0) / list.length : 0
  }
}

export function cashFlowOf({ source, propertyId, today, reportOf }: CashFlowInput): CashFlow {
  const thisYear = Number(today.slice(0, 4))
  const units = new Set(source.units.filter((u) => u.propertyId === propertyId).map((u) => u.id))
  const tenancies = new Set(source.tenancies.filter((t) => units.has(t.unitId)).map((t) => t.id))
  const costItems = source.costItems.filter((c) => c.propertyId === propertyId)
  const byId = new Map(costItems.map((c) => [c.id, c]))
  const claimPayments = (source.claimPayments ?? []).filter((p) => tenancies.has(p.tenancyId))
  const first = firstYearOf({ costItems, payments: source.payments.filter((p) => tenancies.has(p.tenancyId)), claimPayments })
  const { ownership } = snapshotFor(source, propertyId, calendarYearPeriod(thisYear))
  const sold = ownership?.transferMonth
  // Ein Kauf nach dem Verkauf ist ein Erfassungsfehler und schneidet nichts ab
  const bought = ownership?.from !== undefined && (sold === undefined || ownership.from.slice(0, 7) < sold) ? ownership.from : undefined
  const fromDeposit = new Set(source.depositPaymentIds ?? [])

  const years: CashFlowYear[] = []
  const ownCosts = new Map<number, OwnCosts | null>()
  for (let year = first ?? thisYear + 1; year <= thisYear; year++) {
    // Ganz vor dem Übergang beim Kauf: Nichts davon zählt, auch eine Position ohne Zahlungsdatum nicht
    const before = bought !== undefined && year < Number(bought.slice(0, 4))
    let report: TaxReport
    try {
      report = reportOf(year)
    } catch (err) {
      years.push({ year, ok: false, error: err instanceof Error ? err.message : String(err) })
      ownCosts.set(year, null)
      continue
    }
    const inYear = (p: { date: string }): boolean => p.date.startsWith(`${year}-`)
    const beforePurchase = (day: string | null | undefined): boolean => before || (bought !== undefined && day != null && compareText(day, bought) < 0)
    const lines = noLines()

    // Einnahmen: die Zahlungen des Mietkontos nach Datum, dieselben wie `paidCents`
    const snapshot = snapshotFor(source, propertyId, calendarYearPeriod(year))
    const ledger = caretakerOffsetsAsOf(snapshot.payments, today).filter(inYear)
    const offsets = snapshot.tenancies.flatMap((t) => caretakerOffsetsForTax(t, caretakerOffsetsAsOf(snapshot.payments, today), year, today))
    const claims = claimPayments.filter(inYear)
    const cents = (list: readonly { amountCents: number }[]): number => list.reduce((a, p) => a + p.amountCents, 0)
    lines.backPayments = report.income.settlementBackPaymentsCents
    lines.refunds = -report.income.settlementRefundsCents
    lines.offsetBefore = cents(offsets)
    lines.rent = report.income.paidCents - lines.backPayments - lines.refunds - lines.offsetBefore
    lines.claims = cents(claims)
    lines.beforePurchase = -cents([...ledger, ...offsets, ...claims].filter((p) => beforePurchase(p.date)))
    lines.acquirer = -(report.income.rentTransfer?.lateCents ?? 0)

    // Kosten: jede Zeile der Aufstellung der Steuer in genau einem Topf
    const financing: CashItem[] = []
    const undated: CashItem[] = []
    const early: CashItem[] = []
    const taxable = taxableShare(snapshot, year)
    let afterSaleCents = 0
    const own: OwnCosts = { costsCents: 0, financing: [] }
    let inputVatCents = 0
    let vatUnknown = 0
    lines.taxCosts = report.expenses.totalCents
    lines.reserve = report.reserveContributionCents
    for (const item of report.expenses.items) {
      const stored = byId.get(item.costItemId)
      const line = lineOf(item, beforePurchase(stored?.paidOn))
      if (line !== null) lines[line] -= item.amountCents
      else {
        lines.private -= item.privateCents
        if (isNotAllocable(item.category)) {
          own.costsCents += item.amountCents - item.privateCents
          const share = stored ? taxable(item.taxUnits?.map((u) => u.unitId) ?? null) : 0
          if (share > 0 && stored && stored.amountCents !== 0) {
            if (stored.inputVatCents == null) vatUnknown++
            else inputVatCents += Math.round((stored.inputVatCents * item.amountCents * share) / stored.amountCents)
          }
        }
        if (sold !== undefined && stored?.paidOn != null && compareText(stored.paidOn.slice(0, 7), sold) >= 0) afterSaleCents += item.amountCents - item.privateCents
      }
      // Abgeleitete Zeilen (Raten nach § 82b EStDV, Ausgleich beim Betriebsstrom) sind keine Position
      if (stored === undefined) continue
      const entry: CashItem = { costItemId: stored.id, description: stored.description || stored.category, period: stored.period, cents: item.amountCents }
      if (line === 'financing') financing.push(entry)
      if (line === 'financing' && isNotAllocable(item.category)) own.financing.push({ description: entry.description, cents: entry.cents })
      if (line === 'costsBeforePurchase') early.push(entry)
      if (!before && item.outflow?.source === 'period' && allowsPaidOn(stored)) undated.push(entry)
    }
    // Die Steuer teilt die Zuführung nicht auf; hier wie eine Position des ganzen Gebäudes nach Fläche
    const reservePrivate = !before && report.totalAreaM2 > 0 ? Math.round((lines.reserve * report.selfUsedAreaM2) / report.totalAreaM2) : 0
    lines.private -= reservePrivate
    if (before) {
      lines.costsBeforePurchase -= lines.reserve
      // Die Steuer nennt die Zuführung nur als Summe; sie zählt im Jahr ihres Zeitraums (kein Zahlungsdatum, paidOn.ts)
      for (const c of costItems) if (c.category === RESERVE_CONTRIBUTION_CATEGORY && (c.taxYear ?? Number(c.period.slice(0, 4))) === year) early.push({ costItemId: c.id, description: c.description || c.category, period: c.period, cents: c.amountCents })
    }
    own.costsCents += lines.reserve - reservePrivate - inputVatCents
    if (inputVatCents !== 0) own.inputVatCents = inputVatCents
    if (vatUnknown > 0) own.vatUnknown = vatUnknown
    // `-0` gibt es in JSON nicht
    for (const k of Object.keys(lines) as CashLine[]) if (lines[k] === 0) lines[k] = 0

    const nothing = ledger.length + claims.length + offsets.length === 0
    if (!nothing || report.expenses.items.some((i) => byId.has(i.costItemId)) || lines.reserve !== 0) ownCosts.set(year, own)
    const depositCents = cents([...ledger, ...claims].filter((p) => 'id' in p && fromDeposit.has(p.id)))
    const caretakerCents = cents(ledger.filter((p) => p.caretakerOffset === true))
    years.push({
      year, ok: true, lines, financing, undated, ...(early.length > 0 ? { beforePurchase: early } : {}),
      ...(year === thisYear ? { running: true as const } : {}),
      ...(before ? {} : nothing && report.income.sollCents > 0 ? { gap: 'noPayments' as const } : report.income.tenanciesWithoutPayment > 0 ? { withoutPayment: report.income.tenanciesWithoutPayment } : {}),
      ...(depositCents !== 0 ? { fromDepositCents: depositCents } : {}), ...(caretakerCents !== 0 ? { caretakerCents } : {}), ...(afterSaleCents !== 0 ? { afterSaleCents } : {}),
      ...(report.rentElsewhere ? { rentElsewhere: true as const } : {}), ...(report.vatNotYet ? { vat: true as const } : {}),
    })
  }
  return { years: shownYears(years, source.properties?.find((p) => p.id === propertyId)?.archivedOn ?? null, bought), ownCosts }
}

function lineOf(item: TaxExpenseItem, before: boolean): 'withdrawal' | 'costsBeforePurchase' | 'financing' | null {
  if (item.category === RESERVE_WITHDRAWAL_CATEGORY) return 'withdrawal'
  if (before) return 'costsBeforePurchase'
  return looksLikeFinancing(item.description) ? 'financing' : null
}

// Ohne führende Jahre ohne Betrag, vor dem Kauf und nach dem Archivieren nur Jahre mit einem. Ein Objekt, in dem nie etwas eingeht oder für die
// Vermietung abgeht (ganz selbst bewohnt), hat keinen Geldfluss.
function shownYears(years: readonly CashFlowYear[], archivedOn: string | null, bought: string | undefined): CashFlowYear[] {
  const amounts = (y: CashFlowYear): boolean => !y.ok || Object.values(y.lines).some((c) => c !== 0)
  const rental = (y: CashFlowYear): boolean => !y.ok || Object.entries(y.lines).some(([k, c]) => c !== 0 && !['taxCosts', 'reserve', 'private'].includes(k)) || y.lines.taxCosts + y.lines.reserve + y.lines.private !== 0
  if (!years.some(rental)) return []
  const from = years.findIndex(amounts)
  const gone = archivedOn === null ? null : Number(archivedOn.slice(0, 4))
  const boughtYear = bought === undefined ? 0 : Number(bought.slice(0, 4))
  return years.slice(from).filter((y) => y.year >= boughtYear || amounts(y)).filter((y) => gone === null || y.year <= gone || amounts(y))
}
