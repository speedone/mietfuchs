// Jahrestabelle am Darlehen mit Schätzung (#1148, Schritt 5), ohne React: Werte der Bank, wo sie eingetragen sind, sonst die
// Schätzung aus den Konditionen (shared/loanEstimate.ts) oder in Worten, warum es keine gibt. Ohne Konditionen bleibt es bei
// den Zeilen aus Schritt 3. Eine geschätzte Zahl steht nirgends ohne das Wort „Schätzung“, und nichts hier speichert.
import { fmtDate, fmtEuro } from './api'
import { hasTerms } from './loanTermsForm'
import { isShared, ownOfYear, yearRows, type LoanYearRow } from './loanForm'
import { estimateLoanBalance, estimateLoanYears, type LoanEstimateGap, type LoanEstimateReason } from '../../shared/loanEstimate.ts'
import { dayAfter } from '../../shared/law/register.ts'
import { propertyCents, sharesOnDay } from '../../shared/loanShares.ts'
import type { Loan, LoanFile } from '../../shared/types.ts'

export const ESTIMATE_WORD = 'Schätzung'
export const ESTIMATE_TEXT = 'Jahre ohne Wert der Bank rechnet Mietfuchs aus den Konditionen; jede dieser Zahlen trägt das Wort „Schätzung“. Tragen Sie den Wert der Bank ein, gilt nur noch er. Für die Steuererklärung taugt die Schätzung nicht.'

const REASONS: Record<LoanEstimateReason, string> = {
  beforePayout: 'Das Darlehen war noch nicht ausgezahlt.',
  entryBeforePayout: 'Eine Zahlung oder ein Jahreswert liegt vor dem Tag der Auszahlung. Prüfen Sie „Ausgezahlt am“ und die Einträge.',
  missingAmount: 'Dafür fehlt der Darlehensbetrag oder eine frühere Restschuld laut Bank.',
  missingPaidOutOn: 'Dafür fehlt der Tag unter „Ausgezahlt am“ oder eine frühere Restschuld laut Bank.',
  missingRate: 'Dafür fehlt der Sollzins.',
  missingPayment: 'Dafür fehlt die Monatsrate oder die Tilgung im Monat.',
  missingKind: 'Dafür fehlt die Art der Rückzahlung.',
  paymentBelowInterest: 'Die Rate ist niedriger als die Zinsen, das Darlehen würde nie kleiner. Prüfen Sie Sollzins und Rate.',
  neverRepaid: 'Die Rate deckt nur die Zinsen, das Darlehen würde nie kleiner. Prüfen Sie die Rate, oder wählen Sie „nur Zinsen“.',
  fixedRateEnded: 'Die Zinsbindung ist zu Ende, und es sind keine neuen Konditionen eingetragen.',
  bankMismatch: 'Die Tilgung laut Bank ist höher als die Restschuld davor. Prüfen Sie die Jahreswerte.',
  balanceAfterEnd: 'Laut Bank besteht nach dem „Ende des Darlehens“ noch eine Restschuld. Prüfen Sie beide Angaben.',
}
export const estimateReasonText = ({ reason, termsUntil }: LoanEstimateGap): string =>
  termsUntil === undefined ? REASONS[reason]
    : `Die eingetragenen Konditionen reichen bis zum ${fmtDate(termsUntil)}. Ab dem ${fmtDate(dayAfter(termsUntil))} fehlen die neuen Konditionen.`

type YearCents = { year: number; interestCents: number; principalCents: number; balanceCents: number }
export type LoanTableRow =
  | { kind: 'bank'; row: LoanYearRow }
  // `until`: im laufenden Jahr der letzte gerechnete Tag
  | { kind: 'estimate'; row: LoanYearRow & { values: YearCents }; until: string | null; finalCents: number }
  // Aufeinanderfolgende Jahre mit demselben Grund stehen in einer Zeile; `year` nur, wenn es ein einzelnes ist
  | { kind: 'none'; from: number; to: number; year: number | null; reason: string; files: LoanFile[] }
export type LoanTable = { rows: LoanTableRow[]; estimated: boolean; assumption: string | null; payoffNotes: string[] }

const yearOf = (iso: string): number => Number(iso.slice(0, 4))

export function loanTable(loan: Loan, propertyId: string, today: string): LoanTable {
  const known = yearRows(loan, propertyId)
  const plain: LoanTable = { rows: known.map((row) => ({ kind: 'bank', row })), estimated: false, assumption: null, payoffNotes: [] }
  const thisYear = yearOf(today)
  if (!hasTerms(loan.terms)) return plain
  const first = Math.min(thisYear, ...known.map((r) => r.year), ...(loan.paidOutOn === null ? [] : [yearOf(loan.paidOutOn)]))
  const { years, monthEndAssumed } = estimateLoanYears(loan, first, today)
  const shared = isShared(loan, propertyId)
  const rows: LoanTableRow[] = []
  const payoffNotes: string[] = []
  for (const y of [...years].reverse()) {
    const there = known.find((r) => r.year === y.year)
    const files = there?.files ?? []
    if (y.source === 'bank') {
      if (there) rows.push({ kind: 'bank', row: there })
      continue
    }
    if (y.source === 'none') {
      if (y.reason === 'beforePayout' && files.length === 0) continue
      const reason = estimateReasonText(y)
      const above = rows.at(-1)
      if (above?.kind === 'none' && above.reason === reason && above.files.length === 0 && files.length === 0) rows[rows.length - 1] = { ...above, from: y.year, year: null }
      else rows.push({ kind: 'none', from: y.year, to: y.year, year: y.year, reason, files })
      continue
    }
    // Nach dem Ende stehen keine Zeilen voller Nullen
    const idle = y.balanceCents === 0 && y.interestCents + y.principalCents + y.extraCents + y.grantCents + y.payoffCents === 0
    if (idle && files.length === 0) continue
    const values: YearCents = { year: y.year, interestCents: y.interestCents, principalCents: y.principalCents, balanceCents: y.balanceCents }
    const { own, approximate } = ownOfYear(loan, propertyId, values)
    // Die Restschuld im laufenden Jahr gilt heute und folgt der Aufteilung dieses Tages
    if (own && y.until !== null) own.balanceCents = propertyCents(sharesOnDay(loan, y.until, y.balanceCents), propertyId)
    rows.push({ kind: 'estimate', row: { year: y.year, values, files, own: shared ? own : null, approximate }, until: y.until, finalCents: y.finalCents })
    if (y.payoffResult === 'settled' && y.payoffDifferenceCents !== 0) payoffNotes.push(`Ablösung ${y.year}: Der eingetragene Betrag liegt ${fmtEuro(Math.abs(y.payoffDifferenceCents))} ${y.payoffDifferenceCents > 0 ? 'über' : 'unter'} der geschätzten Restschuld. Das ist bei einer Schätzung üblich, das Darlehen gilt als abgelöst.`)
    if (y.payoffResult === 'excess') payoffNotes.push(`Ablösung ${y.year}: Der eingetragene Betrag liegt ${fmtEuro(y.payoffDifferenceCents)} über der geschätzten Restschuld. Prüfen Sie Betrag, Konditionen und „Ende des Darlehens“.`)
    if (y.payoffResult === 'partial') payoffNotes.push(`Ablösung ${y.year}: Der eingetragene Betrag deckt nur einen Teil der geschätzten Restschuld. Ist das Darlehen ganz abgelöst, prüfen Sie Betrag und Konditionen.`)
  }
  // Jahre in der Zukunft gibt es nicht, ein Eintrag dafür bliebe sonst unsichtbar
  rows.unshift(...known.filter((r) => r.year > thisYear).map((row): LoanTableRow => ({ kind: 'bank', row })))
  const estimated = rows.some((r) => r.kind === 'estimate')
  return {
    rows, estimated, payoffNotes,
    assumption: !estimated || !monthEndAssumed ? null
      : loan.firstPaymentOn === null ? 'Angenommen sind Raten am Monatsende. Kennen Sie den Tag, tragen Sie ihn unter „Erste Rate am, falls bekannt“ ein.'
        : 'Die erste Rate war am letzten Tag im Februar. Angenommen sind deshalb Raten am Monatsende.',
  }
}

// Die geschätzte Restschuld am nächsten Ende einer Zinsbindung, sonst der Grund; `null`, wenn keines bevorsteht oder das
// Darlehen dann getilgt ist.
export type FixedEnd = { date: string } & ({ cents: number; ownCents: number | null } | { reason: string })
export function fixedEnd(loan: Loan, propertyId: string, today: string): FixedEnd | null {
  if (!hasTerms(loan.terms)) return null
  const date = loan.terms.flatMap((t) => (t.fixedUntil !== null && t.fixedUntil >= today ? [t.fixedUntil] : [])).sort()[0]
  if (date === undefined || (loan.endsOn !== null && loan.endsOn <= date)) return null
  const at = estimateLoanBalance(loan, date)
  if ('reason' in at) return { date, reason: estimateReasonText(at) }
  return at.balanceCents === 0 ? null : { date, cents: at.balanceCents, ownCents: isShared(loan, propertyId) ? propertyCents(sharesOnDay(loan, date, at.balanceCents), propertyId) : null }
}
export const fixedEndText = (f: FixedEnd): string =>
  'reason' in f ? `Die Restschuld am Ende der Zinsbindung (${fmtDate(f.date)}) lässt sich nicht schätzen. ${f.reason}`
    : `Restschuld am Ende der Zinsbindung (${fmtDate(f.date)}): ${fmtEuro(f.cents)}${f.ownCents === null ? '' : `, davon hier ${fmtEuro(f.ownCents)}`} (${ESTIMATE_WORD})`

// Ohne „Ende des Darlehens“ weiß niemand, dass eine Ablösung das Darlehen beendet hat, weder Bericht noch Erinnerung.
export const missingEnd = (loan: Pick<Loan, 'endsOn' | 'repayments'>): boolean => loan.endsOn === null && loan.repayments.some((r) => r.kind === 'payoff')
