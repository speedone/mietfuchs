// Jahresauszüge der Bank (#1148, Schritt 6), ohne React: welche Jahreswerte fehlen, wann die Karte im Cockpit danach fragt
// und die eine Gegenprobe der Restschuld. **Beides fragt nur**: Kein Wert wird gerechnet, ergänzt oder geändert.
import { fmtDate, fmtEuro } from './api'
import type { Problem } from './formProblems'
import { yearBody, yearToForm, isCleared, savedYear, type LoanYearForm } from './loanForm'
import type { JumpTarget } from './focus'
import type { NavTarget } from './nav'
import { estimateReasonText } from '../../shared/loanEstimate.ts'
import { endConflict, loanExistedIn, openPayoff, openPayoffText } from '../../shared/loanLife.ts'
import { andList } from '../../shared/wording.ts'
import type { Loan, LoanYear } from '../../shared/types.ts'

// ---------- Fehlende Jahreswerte ----------

const VALUES = [['interestCents', 'Zinsen'], ['principalCents', 'Tilgung'], ['balanceCents', 'Restschuld']] as const
// Was für ein Jahr noch fehlt, in Worten; leer, wenn alles eingetragen ist oder es das Darlehen in dem Jahr nicht gab.
export function missingYearValues(loan: Loan, year: number): string[] {
  if (!loanExistedIn(loan, year)) return []
  const y = savedYear(loan, year)
  return VALUES.flatMap(([key, label]) => (y[key] === null ? [label] : []))
}
// Warum nach dem eingetragenen Ende oder einer Ablösung noch gefragt wird; ohne diesen Satz käme die Frage jedes Jahr ohne Ausweg wieder
export function askedAfterEnd(loan: Loan, year: number): string | null {
  const open = openPayoff(loan, year)
  if (open !== null) return openPayoffText(open)
  const gap = endConflict(loan, year)
  return gap === null ? null : estimateReasonText(gap)
}
// Die Sprungadresse zur Eingabe: das Fenster des Darlehens, mit `year` gleich im Formular dieses Jahres
export const loanJump = (loanId: string, year?: number): { tab: NavTarget; focus: JumpTarget } =>
  ({ tab: 'stammdaten:objekt', focus: { kind: 'loan', id: loanId, ...(year === undefined ? {} : { year }) } })

// ---------- Karte im Cockpit ----------

// Von Januar bis März fragt die Karte nach dem Vorjahr, sonst nie. `later`: ab diesem Tag fragt sie wieder.
export function statementYear(today: string, later: string | undefined): number | null {
  if (Number(today.slice(5, 7)) > 3 || (later !== undefined && today < later)) return null
  return Number(today.slice(0, 4)) - 1
}
// „Prüfe ich später“ gilt bis zum nächsten Monatsersten; im März ist es der 1. April, und die Karte kommt erst im
// nächsten Januar wieder.
export function askAgainOn(today: string): { day: string; text: string } {
  const month = Number(today.slice(5, 7))
  const day = `${today.slice(0, 4)}-${String(month + 1).padStart(2, '0')}-01`
  return { day, text: month >= 3 ? 'Mietfuchs fragt erst im nächsten Januar wieder.' : `Mietfuchs fragt ab dem ${fmtDate(day)} wieder.` }
}
export const loansToAsk = (loans: readonly Loan[], year: number): Loan[] => loans.filter((l) => missingYearValues(l, year).length > 0)

// Fehlt die Tilgung, weil es keine gibt? Eine 0 beantwortet die Frage, ein leeres Feld nicht. Bei einer Rate mit Tilgung
// (Art laut Konditionen) steht der Satz nicht da.
export const mayPayInterestOnly = (loans: readonly Loan[], year: number): boolean =>
  loans.some((l) => missingYearValues(l, year).includes('Tilgung') && (l.terms.at(-1)?.repaymentKind ?? 'bullet') === 'bullet')

// ---------- Alle Darlehen in einem Fenster ----------

export type StatementField = `${'interest' | 'principal' | 'balance' | 'file'}:${string}`
export type StatementEntry = { loan: Loan; form: LoanYearForm; hasFile: boolean }
export type StatementSave = { loan: Loan; values: Omit<LoanYear, 'year'> | null }
export const statementForm = (loan: Loan, year: number): LoanYearForm => yearToForm(savedYear(loan, year))
const untouched = (e: StatementEntry, year: number): boolean => {
  const saved = statementForm(e.loan, year)
  return !e.hasFile && (['interest', 'principal', 'balance'] as const).every((k) => e.form[k].trim() === saved[k])
}
export const nothingNew = (entries: readonly StatementEntry[], year: number): boolean => entries.every((e) => untouched(e, year))
// Was zu speichern ist: nur Darlehen, bei denen etwas eingetragen wurde. `values: null` heißt, nur der Auszug ist neu.
export function statementsBody(entries: readonly StatementEntry[], year: number, today: string): { problems: Problem<StatementField>[] } | { body: StatementSave[] } {
  const problems: Problem<StatementField>[] = []
  const body: StatementSave[] = []
  for (const e of entries) {
    if (untouched(e, year)) continue
    const saved = savedYear(e.loan, year)
    const checked = yearBody(e.form, today, { hasFile: e.hasFile, isNew: false, loan: { years: isCleared(saved) ? [] : [saved] } })
    if ('problems' in checked) {
      problems.push(...checked.problems.map((p): Problem<StatementField> => ({ ...p, field: `${p.field === 'principal' || p.field === 'balance' ? p.field : 'interest'}:${e.loan.id}`, text: `${e.loan.label}: ${p.text}` })))
      continue
    }
    const { values } = checked.body
    if (values && isCleared(values)) problems.push({ field: `interest:${e.loan.id}`, text: `${e.loan.label}: Alle Werte sind leer. Entfernen lassen sie sich beim Darlehen unter „Jahreswerte und Dokumente“.`, short: 'Wert fehlt' })
    else body.push({ loan: e.loan, values })
  }
  if (problems.length > 0) return { problems }
  return body.length > 0 ? { body } : { problems: [{ text: 'Tragen Sie bei mindestens einem Darlehen etwas ein. Was Ihnen noch fehlt, lassen Sie leer.' }] }
}

// ---------- Gegenprobe mit der Restschuld des Vorjahrs ----------

// Restschuld des Vorjahrs, weniger Tilgung, Sondertilgungen, Zuschüsse und Ablösungen des Jahres, soll die Restschuld
// ergeben. Fehlt dafür ein Wert, bleibt nur, dass eine Restschuld nicht steigen sollte. **Eine Regel, höchstens ein Befund
// je Jahr**, das jüngste zuerst; sie fragt und ändert nichts. Unter einem Euro nennt sie nichts, viele runden ihre Werte.
export type BalanceFinding = { year: number; title: string; text: string; ask: string }
const TOLERANCE_CENTS = 100

export function balanceFindings(loan: Pick<Loan, 'years' | 'repayments' | 'paidOutOn'>): BalanceFinding[] {
  const known = loan.years.filter((y): y is LoanYear & { balanceCents: number } => y.balanceCents !== null).sort((a, b) => a.year - b.year)
  return known.flatMap((y, i): BalanceFinding[] => {
    const before = known[i - 1]
    // Wird das Darlehen erst dazwischen ausgezahlt, steigt die Restschuld zu Recht von null.
    if (!before || (loan.paidOutOn !== null && loan.paidOutOn > `${before.year}-12-31`)) return []
    const paid = loan.repayments.filter((r) => r.date.startsWith(`${y.year}-`)).reduce((a, r) => a + r.amountCents, 0)
    if (y.principalCents !== null && before.year === y.year - 1) {
      const expected = before.balanceCents - y.principalCents - paid
      const diff = y.balanceCents - expected
      if (Math.abs(diff) < TOLERANCE_CENTS) return []
      const minus = [`${fmtEuro(y.principalCents)} Tilgung`, ...(paid > 0 ? [`${fmtEuro(paid)} Sondertilgung, Zuschuss oder Ablösung`] : [])]
      return [{
        year: y.year, title: `Restschuld ${y.year} passt nicht zum Vorjahr`,
        text: `${fmtEuro(before.balanceCents)} Ende ${before.year}, abzüglich ${andList(minus)}, ergeben ${fmtEuro(expected)}. Eingetragen sind ${fmtEuro(y.balanceCents)}, also ${fmtEuro(Math.abs(diff))} ${diff > 0 ? 'mehr' : 'weniger'}.`,
        ask: diff < 0 ? MISSING_PAYMENT : paid > 0 && Math.abs(diff - paid) < TOLERANCE_CENTS ? COUNTED_TWICE : HIGHER,
      }]
    }
    return y.balanceCents > before.balanceCents
      ? [{ year: y.year, title: `Restschuld ${y.year} ist gestiegen`, text: `Sie steigt von ${fmtEuro(before.balanceCents)} (${before.year}) auf ${fmtEuro(y.balanceCents)} (${y.year}).`, ask: HIGHER }]
      : []
  }).reverse()
}
const MISSING_PAYMENT = 'Gab es eine Sondertilgung, einen Tilgungszuschuss oder eine Ablösung? Tragen Sie sie in „Jahreswerte und Dokumente“ unter „Sondertilgung, Zuschuss, Ablösung“ ein. Prüfen Sie sonst die Werte.'
const COUNTED_TWICE = 'Steckt die Sondertilgung oder der Zuschuss schon in der Tilgung? Ziehen Sie den Betrag dann dort ab.'
const HIGHER = 'Das kommt vor, etwa bei Auszahlung in Teilen oder gestundeten Zinsen. Eine Aufstockung legen Sie als eigenes Darlehen an. Prüfen Sie sonst die Werte.'
