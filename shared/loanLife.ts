// Wie lange ein Darlehen besteht (#1148): **eine Regel** für Bericht, Jahrestabelle, Karte „Jahresauszüge der Bank“ und die
// Erinnerung an das Ende der Zinsbindung. Ein Darlehen besteht, solange noch etwas geschuldet ist:
//
// - Eine Restschuld laut Bank geht jedem Ende vor. Steht für das Jahr des eingetragenen Endes, einer Ablösung oder danach noch
//   eine, war es damit nicht zu Ende (Ausnahme: die letzte Rate, `openBalance` in loans.ts).
// - Passt eine Ablösung zum eingetragenen Ende (bis 31 Tage davor oder danach), ist es damit zu Ende, auch gegen die Schätzung.
// - Sonst beendet eine Ablösung es nur, wenn sie deckt, was laut Schätzung offen war. Deckt sie nur einen Teil, läuft es weiter,
//   und Bericht und Karte nennen das in jedem Jahr danach. Ohne Schätzung gilt sie als vollständig; liegt sie weit unter der
//   letzten bekannten Schuld oder ist danach noch eine Zahlung eingetragen, fragt der Bericht jedes Jahr nach, bis ein Ende oder eine Restschuld eingetragen ist (`openPayoff`).
//   Liegt das Ende mehr als 31 Tage nach einer solchen Ablösung, ist das die Antwort: Es läuft bis dahin weiter.
// - Kam die Ablösung mehr als 31 Tage nach dem eingetragenen Ende, besteht es bis zu ihr.
// - Eine Schätzung allein beendet nichts: Sagt sie „getilgt“, wird weiter nach dem Wert der Bank gefragt.
//
// Eine Auszahlung oder ein Ende mit einem Tag, den es nicht gibt (#1398), zählt wie nicht angegeben (`known`); die Karte nennt ihn.
// Alle Fälle stehen als Wahrheitstabelle in client/src/loanLife.test.ts.
import { estimateLoanBalance, estimateLoanYears, paidAfter, payoffBeforeEndText, payoffDoubt, payoffDoubtText, payoffLaterText, payoffShortText, payoffTooHighText, type LoanEstimate, type LoanEstimateGap, type LoanSettled } from './loanEstimate.ts'
import { matchesEnd, openBalance, owedFrom, paidOffLate } from './loans.ts'
import { readDay } from './readDay.ts'
import type { Loan } from './types.ts'

export type LoanSpan = Pick<Loan, 'amountCents' | 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'years' | 'repayments' | 'terms'>
const yearOf = (iso: string): number => Number(iso.slice(0, 4))

function known<L extends LoanSpan>(loan: L): L {
  const [paidOutOn, endsOn] = [readDay(loan.paidOutOn), readDay(loan.endsOn)]
  return paidOutOn === loan.paidOutOn && endsOn === loan.endsOn ? loan : { ...loan, paidOutOn, endsOn }
}
const lastPayoff = (loan: LoanSpan): string | null => loan.repayments.flatMap((r) => (r.kind === 'payoff' && readDay(r.date) !== null ? [r.date] : [])).sort().at(-1) ?? null

function payoffOf(stored: LoanSpan): Pick<LoanEstimate, 'settled' | 'short'> {
  const loan = known(stored)
  const last = lastPayoff(loan)?.slice(0, 4)
  return last === undefined ? { settled: null, short: null } : estimateLoanYears(loan, Number(last), `${last}-12-31`)
}
// Die Ablösung, mit der das Darlehen ganz abgelöst war, `null` ohne eine solche
export const settledBy = (loan: LoanSpan): LoanSettled | null => payoffOf(loan).settled

// Der Tag, an dem das Darlehen endet oder geendet hat, `null` ohne Anhalt: das eingetragene Ende, eine Ablösung oder eine
// Restschuld von null am 31.12., was zuerst kommt. Eine Null vor der Auszahlung (Bereitstellungszinsen) ist kein Ende.
export function loanEnd(stored: LoanSpan): string | null {
  const loan = known(stored)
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
export function loanExistedIn(stored: LoanSpan, year: number): boolean {
  const loan = known(stored)
  const end = loanEnd(loan)
  return (loan.paidOutOn === null || loan.paidOutOn < `${year}-12-31`) && (end === null || end >= `${year}-01-01`)
}

// Warum nach dem eingetragenen Ende noch Jahreswerte fehlen, sonst `null`
export function endConflict(stored: LoanSpan, year: number): LoanEstimateGap | null {
  const loan = known(stored)
  if (loan.endsOn === null || year < yearOf(loan.endsOn) || !loanExistedIn(loan, year)) return null
  const payoff = settledBy(loan)?.date ?? null
  if (payoff !== null && paidOffLate(loan.endsOn, payoff)) return { reason: 'paidOffLate', paidOffOn: payoff }
  const last = lastPayoff(loan)
  if (payoff === null && last !== null && paidOffLate(loan.endsOn, last) && !owedFrom(loan, yearOf(last))) return { reason: 'payoffShort', paidOffOn: last }
  const end = loanEnd(loan)
  return end !== null && end <= loan.endsOn ? null : { reason: 'balanceAfterEnd' }
}

// Was zu einer Ablösung in diesem Jahr noch offen ist, sonst `null`. `short`: Laut Schätzung deckt sie nur einen Teil, das Darlehen
// läuft weiter. `doubt`: Es gilt als abgelöst, der Betrag liegt aber unter drei Vierteln der letzten bekannten Schuld.
// `beforeEnd`: Es läuft weiter, weil das eingetragene Ende erst nach der Ablösung liegt; genannt wird der Grund, geraten nichts mehr.
// `tooHigh`: ebenso `later`, aber mit einem späteren Ende, und Bankwerte oder Schätzung sagen schon abgelöst: Dann passt der Betrag nicht.
// `later`: Es gilt als abgelöst, danach ist aber noch eine Tilgung oder Zahlung eingetragen, gleich wie hoch die Ablösung war. Ein
// passendes Ende oder eine Restschuld laut Bank vom Jahr der Ablösung an beantwortet alles; eine Null gilt erst ab ihrem Jahr.
export type OpenPayoff = { kind: 'short' | 'doubt' | 'later'; date: string } | { kind: 'tooHigh'; date: string; withTerms: boolean } | { kind: 'beforeEnd'; date: string; endsOn: string }
export function openPayoff(stored: LoanSpan, year: number): OpenPayoff | null {
  const loan = known(stored)
  const { settled, short } = payoffOf(loan)
  const date = short ?? settled?.date ?? null
  // Nach dem Ende ohne Ablösung erst spät und nur zum Teil bezahlt: Dann fehlen die Werte schon seit dem Ende
  const from = short !== null && loan.endsOn !== null && loan.endsOn < short ? loan.endsOn : date
  if (date === null || from === null || year < yearOf(from) || loan.years.some((y) => y.year >= yearOf(date) && y.balanceCents !== null && (y.year <= year || openBalance(loan, y) > 0))) return null
  if (short !== null) {
    if (!loanExistedIn(loan, year)) return null
    if (loan.endsOn === null || loan.endsOn < date) return { kind: 'short', date }
    // Im selben Jahr zu Ende: Was fehlt oder als Schlusszahlung geschätzt ist, steht schon da
    return yearOf(loan.endsOn) === yearOf(date) ? null : { kind: 'beforeEnd', date, endsOn: loan.endsOn }
  }
  // Mit einem späteren Ende sagt der Vermieter selbst, von wann an nichts mehr offen ist
  if (loan.endsOn !== null && loan.endsOn >= date && year > yearOf(loan.endsOn)) return null
  if (loan.endsOn !== null && matchesEnd(loan.endsOn, date)) return null
  if (settled?.measured !== false) {
    if (!paidAfter(loan, date)) return null
    return loan.endsOn !== null && loan.endsOn > date ? { kind: 'tooHigh', date, withTerms: loan.terms.some((t) => t.rateMilli !== null) } : { kind: 'later', date }
  }
  const kind = payoffDoubt(loan, date)
  return kind === null ? null : { kind, date }
}
export function openPayoffText(p: OpenPayoff): string {
  if (p.kind === 'beforeEnd') return payoffBeforeEndText(p.date, p.endsOn)
  if (p.kind === 'tooHigh') return payoffTooHighText(p.date, p.withTerms)
  return { short: payoffShortText, doubt: payoffDoubtText, later: payoffLaterText }[p.kind](p.date)
}

const lastFixed = (loan: LoanSpan): number => loan.terms.reduce((last, t, i) => (t.fixedUntil === null ? last : i), -1)
// Das Ende der Zinsbindung, nach dem noch etwas zu regeln ist: das der jüngsten Stufe mit einer Angabe. `null`, wenn das
// Darlehen bis dahin endet oder schon eine Stufe danach eingetragen ist (die Anschlussfinanzierung steht dann fest).
export function openFixedRateEnd(loan: LoanSpan): string | null {
  const at = lastFixed(loan)
  const fixedUntil = readDay(loan.terms[at]?.fixedUntil ?? null)
  if (fixedUntil === null) return null
  const end = loanEnd(loan)
  if (end !== null && end <= fixedUntil) return null
  return loan.terms.slice(at + 1).some((t) => { const from = readDay(t.validFrom); return from !== null && from >= fixedUntil }) ? null : fixedUntil
}
// Dasselbe Ende, wenn sein gespeicherter Tag keiner ist (#1398), wörtlich: Eine Erinnerung kann es dann nicht geben. `null` auch,
// wenn eine spätere Stufe eingetragen ist oder das Darlehen schon zu Ende ist.
export function unreadableFixedRateEnd(loan: LoanSpan, today: string): string | null {
  const at = lastFixed(loan)
  const stored = loan.terms[at]?.fixedUntil ?? null
  if (stored === null || readDay(stored) !== null || at < loan.terms.length - 1) return null
  const end = loanEnd(loan)
  return end !== null && end < today ? null : stored
}

// Das nächste Ende einer Zinsbindung mit der Restschuld an diesem Tag; `null`, wenn keines bevorsteht oder das Darlehen dann
// zu Ende oder getilgt ist
export type LoanFixedEnd = { date: string } & ({ balanceCents: number } | LoanEstimateGap)
export function nextFixedEnd(loan: LoanSpan, today: string): LoanFixedEnd | null {
  const date = loan.terms.flatMap((t) => { const d = readDay(t.fixedUntil); return d !== null && d >= today ? [d] : [] }).sort()[0]
  const end = loanEnd(loan)
  if (date === undefined || (end !== null && end <= date)) return null
  const at = estimateLoanBalance(loan, date)
  return 'balanceCents' in at && at.balanceCents === 0 ? null : { date, ...at }
}
