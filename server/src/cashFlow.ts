// Geldfluss je Objekt und Kalenderjahr (#1148, Schritte 2 und 4), vor Finanzierung und mit den Raten der Darlehen (loanFlow.ts). **Keine zweite Rechnung**: Je Jahr wird der Bericht der
// Steuer (`taxReportFor`, derselbe wie auf der Seite Steuer) in Zeilen zerlegt. Einnahmen sind dessen Zahlungen nach Datum, nicht
// Zeile 32 (Zehn-Tage-Regel), Kosten dessen Bruttosumme vor allen Kürzungen, nicht die abziehbaren Werbungskosten.
//
// **Jede Position steht in genau einer Zeile**, in dieser Reihenfolge: aus der Rücklage bezahlt (das Geld der Gemeinschaft, die
// Zuführung war der Abfluss), vom Vermieter der Finanzierung zugeordnet (auch vor dem Übergang: Sein Darlehen zahlt er selbst), vor dem Übergang beim Kauf bezahlt, vermutlich Finanzierung (nach dem Text, solange nichts zugeordnet ist), sonst
// Kosten; von denen geht der private Teil laut Steuer ab, ebenso von anderen Finanzierungskosten (`financingCosts`). **Zugeordnete Zinsen fallen nur weg,
// wenn der Jahreswert des Darlehens an ihre Stelle tritt**: Entfällt in dem Jahr nichts davon auf das Objekt, zählen sie als andere Finanzierungskosten. **Wer vor dem Übergang gezahlt hat, weiß Mietfuchs nicht**: Verkäufer oder
// Käufer, der vor dem Einzug renoviert. Deshalb zählt es nicht und steht mit jeder Position da, auch aus den Jahren davor.
import type { ItemFinancing, Loan, TaxExpenseItem, TaxReport } from '../../shared/types.ts'
import type { OwnCosts } from '../../shared/propertyReturn.ts'
import { hasAmounts, noLines, type CashFlowYear, type CashItem, type CashLine, type DecidedItem } from '../../shared/cashFlow.ts'
import { roundShare } from '../../shared/numbers.ts'
import { isNotAllocable, looksLikeFinancing, RESERVE_CONTRIBUTION_CATEGORY, RESERVE_WITHDRAWAL_CATEGORY } from '../../shared/categories.ts'
import { allowsPaidOn } from '../../shared/paidOn.ts'
import { vatMonthOf } from '../../shared/monthRate.ts'
import { calendarYearPeriod } from '../../shared/period.ts'
import { rentedWithin, usageAt, usageChangesOf } from '../../shared/unitUsage.ts'
import { compareText } from './apportion.ts'
import { caretakerOffsetsAsOf, caretakerOffsetsForTax } from './caretaker.ts'
import { loanEstimatesOf, loanFlowsOf, openPayoffsOf, loanYearsWithAmounts } from './loanFlow.ts'
import { snapshotFor, type Snapshot, type SnapshotTenancy } from './snapshot.ts'
import { firstYearOf } from './surplusYears.ts'

type Source = Parameters<typeof snapshotFor>[0]
export type CashFlowInput = { source: Source; propertyId: string; today: string; reportOf: (year: number) => TaxReport; loans: readonly Loan[]; decisions: readonly ItemFinancing[] }
// `ownCosts`: je Jahr mit einer Zahlung oder Kostenposition die nicht umgelegten Kosten, für die Mietrendite nach Kosten; `null`, wenn
// die Steuer des Jahres nicht rechnet. Ein Jahr, das fehlt, hat keine Erfassung.
export type CashFlow = { years: CashFlowYear[]; ownCosts: Map<number, OwnCosts | null> }

// Der steuerpflichtig vermietete Anteil eines Jahres, je Einheit und für das ganze Gebäude nach Fläche (§ 15 Abs. 4 UStG): Nur in
// diesem Umfang ist die Vorsteuer abziehbar. Je Einheit zählen die vermieteten Monate. Steht sie das ganze Jahr leer, gilt die letzte
// Vermietung weiter: Maßgeblich ist die Verwendungsabsicht, und die frühere Nutzung spricht im Regelfall für die weitere (BFH V R 46/13
// vom 15.04.2015, Rn. 13 f.). Bei dauerhaftem Leerstand kann die ernsthafte Absicht fehlen (BFH V R 23/16 vom 26.04.2018, Rn. 12); das
// weiß Mietfuchs nicht, deshalb meldet `vacant` die Annahme.
function taxableShare(snapshot: Pick<Snapshot, 'units' | 'tenancies'>, year: number): (unitIds: readonly string[] | null) => { share: number; vacant: boolean } {
  const [from, to] = [`${year}-01-01`, `${year}-12-31`]
  const shareAt = (t: SnapshotTenancy, month: string): number => { const vat = vatMonthOf(t, month); return vat?.taxable ? vat.share : 0 }
  const shares = new Map(snapshot.units.map((u) => {
    const own = snapshot.tenancies.filter((t) => t.unitId === u.id)
    const months = own.flatMap((t) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
      .filter((m) => compareText(t.start.slice(0, 7), m) <= 0 && (t.end === null || compareText(t.end.slice(0, 7), m) >= 0)).map((m) => shareAt(t, m)))
    if (months.length > 0) return [u.id, { area: u.areaM2, share: months.reduce((a, s) => a + s, 0) / months.length, vacant: false }]
    const last = rentedWithin(u, from, to) ? own.filter((t) => t.end !== null && t.end < from).sort((a, b) => compareText(a.end ?? '', b.end ?? '')).at(-1) : undefined
    const share = last?.end ? shareAt(last, last.end.slice(0, 7)) : 0
    return [u.id, { area: u.areaM2, share, vacant: share > 0 }]
  }))
  return (unitIds) => {
    const list = [...shares].filter(([id]) => unitIds === null || unitIds.includes(id)).map(([, s]) => s)
    const area = list.reduce((a, s) => a + s.area, 0)
    const share = area > 0 ? list.reduce((a, s) => a + s.area * s.share, 0) / area : list.length > 0 ? list.reduce((a, s) => a + s.share, 0) / list.length : 0
    return { share, vacant: list.some((s) => s.vacant) }
  }
}

export function cashFlowOf({ source, propertyId, today, reportOf, loans, decisions }: CashFlowInput): CashFlow {
  const thisYear = Number(today.slice(0, 4))
  const homeUnits = source.units.filter((u) => u.propertyId === propertyId)
  const units = new Set(homeUnits.map((u) => u.id))
  const tenancies = new Set(source.tenancies.filter((t) => units.has(t.unitId)).map((t) => t.id))
  const costItems = source.costItems.filter((c) => c.propertyId === propertyId)
  const byId = new Map(costItems.map((c) => [c.id, c]))
  const decisionOf = new Map(decisions.map((d) => [d.costItemId, d]))
  const loanLabels = new Map(loans.map((l) => [l.id, l.label]))
  const claimPayments = (source.claimPayments ?? []).filter((p) => tenancies.has(p.tenancyId))
  const recordedFrom = firstYearOf({ costItems, payments: source.payments.filter((p) => tenancies.has(p.tenancyId)), claimPayments })
  // Zinsen vor der ersten Miete: Das Jahr zeigt sonst niemand
  const first = [...(recordedFrom === null ? [] : [recordedFrom]), ...loanYearsWithAmounts(loans, propertyId, thisYear)].sort((a, b) => a - b)[0]
  const { ownership } = snapshotFor(source, propertyId, calendarYearPeriod(thisYear))
  const sold = ownership?.transferMonth
  // Ein Kauf nach dem Verkauf ist ein Erfassungsfehler und schneidet nichts ab
  const bought = ownership?.from !== undefined && (sold === undefined || ownership.from.slice(0, 7) < sold) ? ownership.from : undefined
  const fromDeposit = new Set(source.depositPaymentIds ?? [])

  const estimates = loanEstimatesOf(loans, first ?? thisYear, today)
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
    const flows = loanFlowsOf(loans, propertyId, year, estimates)
    const openPayoffs = openPayoffsOf(loans, propertyId, year)
    // Im Jahr ganz selbst bewohnt: Die Raten sind privat, der Bericht nennt es (Rundung der Fläche auf zwei Stellen)
    const ownHome = report.totalAreaM2 > 0 && report.selfUsedAreaM2 >= report.totalAreaM2 - 0.005
    const ownPart = !ownHome && flows.some((f) => hasAmounts(f) || (f.estimate !== undefined && !('reason' in f.estimate))) && ownHomeWithin(homeUnits, year)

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
    const decided: DecidedItem[] = []
    let financingCosts: { cents: number; privateCents: number } | null = null
    const undated: CashItem[] = []
    const early: CashItem[] = []
    const taxable = taxableShare(snapshot, year)
    let afterSaleCents = 0
    const own: OwnCosts = { costsCents: 0, financing: [] }
    let inputVatCents = 0
    let vatUnknown = 0
    // Geld vor dem Übergang beim Kauf zählt nicht und sagt nichts darüber, ob das Jahr danach erfasst ist
    let recorded = [...ledger, ...offsets, ...claims].some((p) => !beforePurchase(p.date)) || report.reserveContributionCents !== 0
    lines.taxCosts = report.expenses.totalCents
    lines.reserve = report.reserveContributionCents
    for (const item of report.expenses.items) {
      const stored = byId.get(item.costItemId)
      const decision = decisionOf.get(item.costItemId)
      const line = lineOf(item, beforePurchase(stored?.paidOn), decision)
      const uncovered = line === 'loanInterest' && !flows.some((f) => f.loanId === decision?.loanId)
      if (line !== null) lines[line] -= item.amountCents
      if (line === 'loanOther' || uncovered) {
        financingCosts ??= { cents: 0, privateCents: 0 }
        financingCosts.cents += item.amountCents - item.privateCents
        financingCosts.privateCents += item.privateCents
      }
      if (line === null) {
        lines.private -= item.privateCents
        if (isNotAllocable(item.category)) {
          own.costsCents += item.amountCents - item.privateCents
          const { share, vacant } = taxable(item.taxUnits?.map((u) => u.unitId) ?? null)
          if (share > 0 && stored && stored.amountCents !== 0) {
            if (stored.inputVatCents == null) vatUnknown++
            else {
              inputVatCents += roundShare((stored.inputVatCents * item.amountCents * share) / stored.amountCents)
              if (vacant && stored.inputVatCents !== 0) own.vatVacant = true
            }
          }
        }
        if (sold !== undefined && stored?.paidOn != null && compareText(stored.paidOn.slice(0, 7), sold) >= 0) afterSaleCents += item.amountCents - item.privateCents
      }
      if (stored !== undefined && line !== 'costsBeforePurchase') recorded = true
      // Abgeleitete Zeilen (Raten nach § 82b EStDV, Ausgleich beim Betriebsstrom) sind keine Position
      if (stored === undefined) continue
      const entry: CashItem = { costItemId: stored.id, description: stored.description || stored.category, period: stored.period, cents: item.amountCents }
      if (line === 'financing') financing.push(entry)
      if (decision && decision.decision !== 'none' && (line === 'loanInterest' || line === 'loanOther')) decided.push({ ...entry, decision: decision.decision, loanId: decision.loanId, loanLabel: decision.loanId === null ? null : loanLabels.get(decision.loanId) ?? null, ...(uncovered ? { uncovered: true as const } : {}) })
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
    if (recorded) ownCosts.set(year, own)
    const depositCents = cents([...ledger, ...claims].filter((p) => 'id' in p && fromDeposit.has(p.id)))
    const caretakerCents = cents(ledger.filter((p) => p.caretakerOffset === true))
    years.push({
      year, ok: true, lines, financing, undated, ...(decided.length > 0 ? { decided } : {}), ...(financingCosts !== null ? { financingCosts } : {}), ...(flows.length === 0 ? {} : ownHome ? { ownHome: true as const } : { loans: flows }), ...(ownPart ? { ownPart: true as const } : {}), ...(openPayoffs.length > 0 && !ownHome ? { openPayoffs } : {}), ...(early.length > 0 ? { beforePurchase: early } : {}),
      ...(year === thisYear ? { running: true as const } : {}),
      ...(before ? {} : nothing && report.income.sollCents > 0 ? { gap: 'noPayments' as const } : report.income.tenanciesWithoutPayment > 0 ? { withoutPayment: report.income.tenanciesWithoutPayment } : {}),
      ...(depositCents !== 0 ? { fromDepositCents: depositCents } : {}), ...(caretakerCents !== 0 ? { caretakerCents } : {}), ...(afterSaleCents !== 0 ? { afterSaleCents } : {}),
      ...(report.rentElsewhere ? { rentElsewhere: true as const } : {}), ...(report.vatNotYet ? { vat: true as const } : {}),
    })
  }
  return { years: shownYears(years, source.properties?.find((p) => p.id === propertyId)?.archivedOn ?? null, bought), ownCosts }
}

// Ob an einem Tag des Jahres jede Wohnung selbst bewohnt war; anders wird es nur am Jahresbeginn oder mit einem Wechsel. Wie bei
// `ownHome` zählen nur Einheiten mit Fläche.
function ownHomeWithin(units: CashFlowInput['source']['units'], year: number): boolean {
  const homes = units.filter((u) => u.areaM2 > 0)
  const days = [`${year}-01-01`, ...homes.flatMap((u) => usageChangesOf(u).map((c) => c.from)).filter((d) => d.startsWith(`${year}-`))]
  return homes.length > 0 && days.some((day) => homes.every((u) => usageAt(u, day) === 'eigen'))
}

function lineOf(item: TaxExpenseItem, before: boolean, decision: ItemFinancing | undefined): 'withdrawal' | 'costsBeforePurchase' | 'financing' | 'loanInterest' | 'loanOther' | null {
  if (item.category === RESERVE_WITHDRAWAL_CATEGORY) return 'withdrawal'
  if (decision?.decision === 'interest') return 'loanInterest'
  if (decision?.decision === 'other') return 'loanOther'
  if (before) return 'costsBeforePurchase'
  return decision === undefined && looksLikeFinancing(item.description) ? 'financing' : null
}

// Ohne führende Jahre ohne Betrag, vor dem Kauf und nach dem Archivieren nur Jahre mit einem. Ein Objekt, in dem nie etwas eingeht oder für die
// Vermietung abgeht (ganz selbst bewohnt), hat keinen Geldfluss.
function shownYears(years: readonly CashFlowYear[], archivedOn: string | null, bought: string | undefined): CashFlowYear[] {
  const rates = (y: CashFlowYear): boolean => y.ok && (y.loans ?? []).some(hasAmounts)
  const amounts = (y: CashFlowYear): boolean => !y.ok || rates(y) || Object.values(y.lines).some((c) => c !== 0)
  const rental = (y: CashFlowYear): boolean => !y.ok || rates(y) || Object.entries(y.lines).some(([k, c]) => c !== 0 && !['taxCosts', 'reserve', 'private'].includes(k)) || y.lines.taxCosts + y.lines.reserve + y.lines.private !== 0
  if (!years.some(rental)) return []
  const from = years.findIndex(amounts)
  const gone = archivedOn === null ? null : Number(archivedOn.slice(0, 4))
  const boughtYear = bought === undefined ? 0 : Number(bought.slice(0, 4))
  return years.slice(from).filter((y) => y.year >= boughtYear || amounts(y)).filter((y) => gone === null || y.year <= gone || amounts(y))
}
