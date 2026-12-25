// Zuordnung einer Kostenposition zur Finanzierung (#1148, Schritt 4), ohne React: Formular des Fensters FinancingDrawer und die
// Frage nach schon erfassten Zinsen im LoanYearsDrawer. Nur der Bericht „Rendite und Geldfluss“ liest die Zuordnung.
// **Nichts ist vorgewählt**: Was der Text nahelegt, steht als Hinweis da.
import { fmtEuro } from './api'
import type { Checked, Problem } from './formProblems'
import { isNotAllocable, isReserveCategory, looksLikeFinancing, looksLikeLoanFee } from '../../shared/categories.ts'
import { FINANCING_LABELS } from '../../shared/loans.ts'
import { statedOutflowYear } from '../../shared/paidOn.ts'
import { startYearOf } from '../../shared/period.ts'
import type { CostItem, FinancingDecision, ItemFinancing, Loan, LoanFile } from '../../shared/types.ts'

export const DECISION_TEXTS: Record<FinancingDecision, string> = {
  interest: 'Im Bericht zählt der Jahreswert des Darlehens, die Position zählt dort nicht noch einmal. Steckt auch Tilgung darin, ist das in Ordnung: Auch sie steht im Jahreswert.',
  other: 'Etwa eine Vorfälligkeitsentschädigung, eine Bearbeitungsgebühr oder Zinsen eines Darlehens, das Sie nicht eintragen. Die Position geht im Bericht einmal ab, nach Zinsen und Tilgung.',
  none: 'Die Position zählt im Bericht zu den gewöhnlichen Kosten, auch wenn ihre Beschreibung nach einem Darlehen klingt.',
}
export const TAX_STAYS = 'Die Zuordnung gilt nur für den Bericht „Rendite und Geldfluss“. Steuerübersicht, Abrechnung und Mietkonto ändern sich nicht.'

// Das Jahr, in dem die Position für die Steuer zählt
export const itemYear = (c: Pick<CostItem, 'period' | 'paidOn' | 'taxYear'>): number => statedOutflowYear(c) ?? startYearOf(c.period)

// Ob eine Kostenposition die Zuordnung überhaupt zeigt: Wer kein Darlehen hat, merkt nichts davon.
export const showsFinancing = (item: Pick<CostItem, 'category' | 'description'>, saved: ItemFinancing | null, hasLoans: boolean): boolean =>
  !isReserveCategory(item.category) && (saved !== null || looksLikeFinancing(item.description) || (hasLoans && isNotAllocable(item.category)))
export function financingText(saved: ItemFinancing | null, item: Pick<CostItem, 'description'>, loans: readonly Pick<Loan, 'id' | 'label'>[]): string {
  if (saved === null) return looksLikeFinancing(item.description) ? 'Noch nicht zugeordnet. Der Beschreibung nach gehört die Position vermutlich zur Finanzierung.' : 'Nicht zugeordnet, zählt zu den gewöhnlichen Kosten.'
  const loan = loans.find((l) => l.id === saved.loanId)
  return `${FINANCING_LABELS[saved.decision]}${loan ? ` („${loan.label}“)` : ''}.`
}
// Nach „Aus dem Vorjahr übernehmen“, wenn die Zuordnung nicht mitgehen konnte (Server, `carryItemFinancing`)
export const carriedText = (item: Pick<CostItem, 'period' | 'paidOn' | 'taxYear'>): string =>
  `Im Vorjahr war diese Position einem Darlehen zugeordnet. ${itemYear(item)} läuft es nicht mehr, oder es gehört nicht mehr zu diesem Objekt. Ordnen Sie die Position bitte neu zu.`
// Neu angelegte Positionen, deren Vorlage zugeordnet war und die selbst keine Zuordnung haben
export const lostFinancing = (created: readonly { from: string; id: string }[], saved: readonly Pick<ItemFinancing, 'costItemId'>[]): string[] => {
  const known = new Set(saved.map((s) => s.costItemId))
  return created.filter((c) => known.has(c.from) && !known.has(c.id)).map((c) => c.id)
}
export const suggestionText = (item: Pick<CostItem, 'description'>): string | null =>
  (looksLikeLoanFee(item.description) ? `Vorschlag nach der Beschreibung: „${FINANCING_LABELS.other}“.` : null)

export type FinancingForm = { decision: FinancingDecision | ''; loanId: string; statement: string; receipt: boolean }
export type FinancingField = 'decision' | 'loanId'
export const financingToForm = (saved: ItemFinancing | null): FinancingForm => ({ decision: saved?.decision ?? '', loanId: saved?.loanId ?? '', statement: '', receipt: false })

// Der Beleg in beide Richtungen: Auszüge des Darlehens für dieses Jahr, wenn an der Position noch nichts hängt; sonst ihr Beleg
// als Auszug, wenn er dort noch nicht liegt. Ein vorhandener Beleg wird nie ersetzt.
export type ReceiptOffer = { statements: LoanFile[]; upwards: boolean }
export function receiptOffer(form: Pick<FinancingForm, 'decision' | 'loanId'>, item: Pick<CostItem, 'period' | 'paidOn' | 'taxYear' | 'invoiceFile'>, loans: readonly Loan[]): ReceiptOffer {
  const loan = form.decision === 'interest' ? loans.find((l) => l.id === form.loanId) : undefined
  if (!loan) return { statements: [], upwards: false }
  if (!item.invoiceFile) return { statements: loan.files.filter((f) => f.year === itemYear(item)), upwards: false }
  return { statements: [], upwards: !loan.files.some((f) => f.file === item.invoiceFile) }
}

export type FinancingBody = { decision: FinancingDecision; loanId: string | null; statementFile?: string; receiptYear?: number }
export function financingBody(form: FinancingForm, item: Pick<CostItem, 'period' | 'paidOn' | 'taxYear' | 'invoiceFile'>, loans: readonly Loan[]): Checked<FinancingBody, FinancingField> {
  const problems: Problem<FinancingField>[] = []
  if (form.decision === '') problems.push({ field: 'decision', text: 'Wählen Sie, was diese Position ist.', short: 'Bitte wählen' })
  if (form.decision === 'interest' && form.loanId === '') problems.push({ field: 'loanId', text: 'Wählen Sie das Darlehen, dessen Zinsen die Position enthält.', short: 'Bitte wählen' })
  if (problems.length > 0 || form.decision === '') return { problems }
  const offer = receiptOffer(form, item, loans)
  return {
    body: {
      decision: form.decision, loanId: form.decision === 'none' ? null : form.loanId || null,
      ...(offer.statements.some((f) => f.file === form.statement) ? { statementFile: form.statement } : {}), ...(offer.upwards && form.receipt ? { receiptYear: itemYear(item) } : {}),
    },
  }
}

// ---------- Frage nach dem Jahreswert ----------

// Positionen, die dieselben Zinsen enthalten könnten: im selben Jahr, noch nicht zugeordnet, nach der Beschreibung oder mit genau
// diesem Betrag. Wer nichts davon erfasst hat, wird nicht gefragt.
export function interestCandidates(items: readonly CostItem[], saved: readonly ItemFinancing[], year: number, interestCents: number): CostItem[] {
  const decided = new Set(saved.map((s) => s.costItemId))
  return items.filter((c) => !decided.has(c.id) && !isReserveCategory(c.category) && itemYear(c) === year && !looksLikeLoanFee(c.description) &&
    (looksLikeFinancing(c.description) || (isNotAllocable(c.category) && c.amountCents === interestCents)))
}
// Gefragt wird, sobald Zinsen zum ersten Mal dastehen; wer einen Wert nur berichtigt, hat die Frage schon gesehen.
export const asksForInterest = (before: { interestCents: number | null } | null, after: { interestCents: number | null } | null): boolean =>
  (before?.interestCents ?? null) === null && (after?.interestCents ?? 0) > 0
// Zinsen, die am bisherigen Objekt eines Darlehens stehen bleiben, wenn es umzieht (#1312): ihm zugeordnet oder nach der
// Beschreibung noch offen. Verschoben wird nichts, die Positionen zählen in der Steuerübersicht.
export function interestLeftBehind(items: readonly CostItem[], saved: readonly ItemFinancing[], loanId: string): CostItem[] {
  const decided = new Map(saved.map((s) => [s.costItemId, s]))
  return items.filter((c) => {
    const own = decided.get(c.id)
    return own ? own.decision === 'interest' && own.loanId === loanId : !isReserveCategory(c.category) && looksLikeFinancing(c.description) && !looksLikeLoanFee(c.description)
  })
}
export const candidateText = (c: Pick<CostItem, 'description' | 'category' | 'amountCents'>): string => `${c.description || c.category}, ${fmtEuro(c.amountCents)}`
