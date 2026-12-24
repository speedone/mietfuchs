// Wie lange ein Darlehen besteht (#1148): **eine Regel** für Bericht, Jahrestabelle, Karte „Jahresauszüge der Bank“ und die
// Erinnerung an das Ende der Zinsbindung. Ein Darlehen besteht, solange noch etwas geschuldet ist:
//
// - Eine Restschuld laut Bank geht jedem Ende vor. Steht für das Jahr des eingetragenen Endes, einer Ablösung oder danach noch
//   eine, war es damit nicht zu Ende (Ausnahme: die letzte Rate, `openBalance` in loans.ts).
// - Eine Ablösung beendet es nur, wenn sie deckt, was offen war. Das entscheidet die Fortschreibung in loanEstimate.ts
//   (`settled`): gemessen an der Schätzung, sonst an der letzten Restschuld laut Bank. Ist gar nichts bekannt, gilt sie als
//   vollständig, denn so ist sie eingetragen; liegt sie weit unter dem Darlehensbetrag, fragt der Bericht (`doubtfulPayoff`).
// - Kam die Ablösung mehr als 31 Tage nach dem eingetragenen Ende, besteht es bis zu ihr.
// - Eine Schätzung allein beendet nichts: Sagt sie „getilgt“, wird weiter nach dem Wert der Bank gefragt.
//
// Alle Fälle stehen als Wahrheitstabelle in client/src/loanLife.test.ts.
import { estimateLoanBalance, estimateLoanYears, type LoanEstimateGap, type LoanSettled } from './loanEstimate.ts'
import { openBalance, owedFrom, paidOffLate } from './loans.ts'
import type { Loan } from './types.ts'

export type LoanSpan = Pick<Loan, 'amountCents' | 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'years' | 'repayments' | 'terms'>
const yearOf = (iso: string): number => Number(iso.slice(0, 4))

const lastPayoff = (loan: LoanSpan): string | null => loan.repayments.flatMap((r) => (r.kind === 'payoff' ? [r.date] : [])).sort().at(-1) ?? null

// Die Ablösung, mit der das Darlehen ganz abgelöst war, `null` ohne eine solche
export function settledBy(loan: LoanSpan): LoanSettled | null {
  const last = lastPayoff(loan)?.slice(0, 4)
  return last === undefined ? null : estimateLoanYears(loan, Number(last), `${last}-12-31`).settled
}

// Der Tag, an dem das Darlehen endet oder geendet hat, `null` ohne Anhalt: das eingetragene Ende, eine Ablösung oder eine
// Restschuld von null am 31.12., was zuerst kommt. Eine Null vor der Auszahlung (Bereitstellungszinsen) ist kein Ende.
export function loanEnd(loan: LoanSpan): string | null {
  const payoff = settledBy(loan)?.date ?? null
  const { endsOn } = loan
  const paid = payoff ?? lastPayoff(loan)
  // Eine Restschuld im Jahr des Endes ist erklärt, wenn die Ablösung sie kurz danach im neuen Jahr beglich
  const holds = endsOn !== null && !(paid !== null && paidOffLate(endsOn, paid)) && !owedFrom(loan, yearOf(endsOn) + (payoff !== null && yearOf(payoff) > yearOf(endsOn) ? 1 : 0))
  const ends = [
    ...(holds ? [endsOn] : []),
    ...(payoff === null ? [] : [payoff]),
    ...loan.years.filter((y) => y.balanceCents !== null && openBalance(loan, y) === 0 && !owedFrom(loan, y.year)).map((y) => `${y.year}-12-31`).filter((d) => loan.paidOutOn === null || loan.paidOutOn <= d),
  ]
  return ends.sort()[0] ?? null
}

// Ob es das Darlehen in diesem Jahr gab, und sei es nur einen Tag. Am 31.12. ausgezahlt zählt erst ab dem nächsten Jahr: An
// diesem einen Tag fällt weder Zins noch Rate an, und niemand braucht dafür einen Auszug.
export function loanExistedIn(loan: LoanSpan, year: number): boolean {
  const end = loanEnd(loan)
  return (loan.paidOutOn === null || loan.paidOutOn < `${year}-12-31`) && (end === null || end >= `${year}-01-01`)
}

// Warum nach dem eingetragenen Ende noch Jahreswerte fehlen, sonst `null`
export function endConflict(loan: LoanSpan, year: number): LoanEstimateGap | null {
  if (loan.endsOn === null || year < yearOf(loan.endsOn) || !loanExistedIn(loan, year)) return null
  const payoff = settledBy(loan)?.date ?? null
  if (payoff !== null && paidOffLate(loan.endsOn, payoff)) return { reason: 'paidOffLate', paidOffOn: payoff }
  const last = lastPayoff(loan)
  if (payoff === null && last !== null && paidOffLate(loan.endsOn, last) && !owedFrom(loan, yearOf(last))) return { reason: 'latePayoffShort' }
  const end = loanEnd(loan)
  return end !== null && end <= loan.endsOn ? null : { reason: 'balanceAfterEnd' }
}

// Eine Ablösung, die mangels anderer Angaben als vollständig gilt, aber weniger als drei Viertel des Darlehensbetrags deckt
export function doubtfulPayoff(loan: LoanSpan): string | null {
  const settled = settledBy(loan)
  if (settled === null || settled.measured || loan.amountCents === null) return null
  const paid = loan.repayments.reduce((a, r) => (r.date <= settled.date ? a + r.amountCents : a), 0)
  return paid * 4 < loan.amountCents * 3 ? settled.date : null
}

// Das Ende der Zinsbindung, nach dem noch etwas zu regeln ist: das der jüngsten Stufe mit einer Angabe. `null`, wenn das
// Darlehen bis dahin endet oder schon eine Stufe danach eingetragen ist (die Anschlussfinanzierung steht dann fest).
export function openFixedRateEnd(loan: LoanSpan): string | null {
  const at = loan.terms.reduce((last, t, i) => (t.fixedUntil === null ? last : i), -1)
  const fixedUntil = loan.terms[at]?.fixedUntil ?? null
  if (fixedUntil === null) return null
  const end = loanEnd(loan)
  if (end !== null && end <= fixedUntil) return null
  return loan.terms.slice(at + 1).some((t) => t.validFrom !== null && t.validFrom >= fixedUntil) ? null : fixedUntil
}

// Das nächste Ende einer Zinsbindung mit der Restschuld an diesem Tag; `null`, wenn keines bevorsteht oder das Darlehen dann
// zu Ende oder getilgt ist
export type LoanFixedEnd = { date: string } & ({ balanceCents: number } | LoanEstimateGap)
export function nextFixedEnd(loan: LoanSpan, today: string): LoanFixedEnd | null {
  const date = loan.terms.flatMap((t) => (t.fixedUntil !== null && t.fixedUntil >= today ? [t.fixedUntil] : [])).sort()[0]
  const end = loanEnd(loan)
  if (date === undefined || (end !== null && end <= date)) return null
  const at = estimateLoanBalance(loan, date)
  return 'balanceCents' in at && at.balanceCents === 0 ? null : { date, ...at }
}
