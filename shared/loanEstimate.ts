// Freiwillige Schätzung von Zinsen, Tilgung und Restschuld eines Darlehens (#1148, Schritt 5). Rein, ohne Uhr und Locale;
// für den Bericht (Server) und die Vorschau am Darlehen (Client). **Je Jahr ganz Bank oder ganz Schätzung**: Hat ein Jahr
// auch nur einen Bankwert, steht es mit seinen Lücken da, und die Schätzung füllt nichts auf. Danach rechnet sie von der
// Restschuld der Bank weiter, ersatzweise von der Restschuld davor abzüglich der Tilgung der Bank.
//
// Annahmen, maßgeblich ist immer der Vertrag:
// - **Monat zu 30, Jahr zu 360 Tagen** (deutsche kaufmännische Methode): KfW, Allgemeine Bestimmungen für Investitionskredite,
//   Nr. 3, Stand 06/2026; OLG Frankfurt, 17 UKl 1/25, zu Kontoüberziehungen, nicht rechtskräftig. Rechnet eine Bank taggenau
//   durch 360, sind die Zinsen gut 1 % höher; taggenau durch 365 ergibt fast dasselbe. Der letzte Februartag zählt als 30.
// - **Monatlich nachträglich**, die Tilgung mindert die Schuld sofort. Zinsen werden je Rate einmal kaufmännisch auf den Cent
//   gerundet, der Bruchteil verfällt. Eine spätere Verrechnung bildet das nicht ab.
// - Vor der ersten vollen Rate sind monatlich nur die Zinsen fällig. Ohne deren Tag liegen die Raten am Monatsende, die
//   erste volle nach einem ganzen Monat (`monthEndAssumed`).
// - Sondertilgung, Zuschuss und Ablösung mindern die Schuld an ihrem Tag, die Rate bleibt und die Laufzeit wird kürzer (für
//   Teilrückzahlungen ebenso KfW a. a. O., Nr. 5 Abs. 3: Anrechnung auf die zuletzt fälligen Raten).
// - Die Rate zählt im Jahr ihrer Fälligkeit, ohne Verschiebung am Wochenende. Nach dem Ende der Zinsbindung ohne neue Stufe
//   ist der Zins unbekannt, dann gibt es keine Zahl.
// - Eine Ablösung bis 2 % neben der geschätzten Restschuld löst das Darlehen ganz ab: Die Schätzung liegt daneben, nicht die
//   Eingabe. Der eingetragene Betrag bleibt stehen, die Differenz steht eigens dabei.
// - Ausdrücklich 0 % wird gerechnet (Familiendarlehen), ein fehlender Zins nicht.
// Nicht abgebildet: vierteljährliche oder jährliche Raten, Auszahlung in Teilen, Bereitstellungszinsen, veränderlicher Zins, Gebühren, Disagio.
import type { Loan, LoanRepayment, LoanRepaymentKind, LoanTerm, LoanYear } from './types.ts'

// `payoff`: Ablösung durch ein neues Darlehen, mindert die Schuld ohne Geldabfluss
export type LoanEstimateInput = Pick<Loan, 'amountCents' | 'paidOutOn' | 'endsOn' | 'terms' | 'years'> & {
  // Tag der ersten vollen Rate; sein Tag im Monat gilt für alle Raten
  firstPaymentOn?: string | null
  repayments: readonly (Omit<LoanRepayment, 'kind'> & { kind: LoanRepaymentKind | 'payoff' })[]
}

export type LoanEstimateReason =
  | 'beforePayout'
  | 'missingAmount'
  | 'missingPaidOutOn'
  | 'missingRate'
  | 'missingPayment'
  | 'missingKind'
  // Die Rate deckt die Zinsen nicht, oder nur die Zinsen: Die Schuld sinkt nie.
  | 'paymentBelowInterest'
  | 'neverRepaid'
  | 'fixedRateEnded'
  // Tilgung laut Bank höher als die Schuld; Restschuld laut Bank nach dem Ende des Darlehens
  | 'bankMismatch'
  | 'balanceAfterEnd'

// `settled`: abgelöst, höchstens 2 % neben der Schätzung. `partial`: mehr darunter, das Darlehen läuft weiter. `excess`: mehr
// darüber, die Schuld ist null, aber Betrag oder Konditionen passen nicht zusammen
export type LoanPayoffResult = 'settled' | 'partial' | 'excess'

export type LoanEstimateYear =
  | { year: number; source: 'none'; reason: LoanEstimateReason }
  // Werte der Bank, wie eingetragen: `null` heißt weiter „fehlt“
  | (LoanYear & { source: 'bank' })
  | {
      year: number
      source: 'estimate'
      // Nur bis zu diesem Tag gerechnet (laufendes Jahr), sonst `null`; die Restschuld gilt an ihm
      until: string | null
      // Jahr, dessen Bankwert der Rechnung zugrunde liegt; `null`: der Darlehensbetrag
      basisYear: number | null
      interestCents: number
      // Ohne Sondertilgung, Zuschuss und Ablösung, wie der Jahreswert der Bank; `finalCents` ist der Teil davon, der als
      // Schlusszahlung am Ende des Darlehens fällig wird
      principalCents: number
      finalCents: number
      extraCents: number
      grantCents: number
      // Ablösung, wie eingetragen. `payoffDifferenceCents`: was davon über (+) oder unter (-) der geschätzten Schuld liegt,
      // die sie auf null setzt; bei `partial` 0, der Rest steht dann in der Restschuld. Es gilt:
      // Schuld am Anfang = Tilgung + Sondertilgung + Zuschuss + Ablösung - Differenz + Restschuld
      payoffCents: number
      payoffDifferenceCents: number
      payoffResult: LoanPayoffResult | null
      balanceCents: number
    }

export type LoanEstimate = { years: LoanEstimateYear[]; monthEndAssumed: boolean }

// Ein Zinstag ist eine ganze Zahl: 360 je Jahr, 30 je Monat. Aufgelaufene Zinsen stehen ungerundet als
// Cent * Tausendstel Prozent * Tage in einem BigInt, denn das Produkt überschreitet die sicheren ganzen Zahlen.
const PER_CENT = 36_000_000n
const roundDiv = (n: bigint, d: bigint): number => Number((2n * n + d) / (2n * d))
const lastDayOf = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()
const pad = (n: number): string => String(n).padStart(2, '0')
const yearOfIso = (iso: string): number => Number(iso.slice(0, 4))

const payoffResult = (balance: number, paid: number): LoanPayoffResult =>
  Math.abs(paid - balance) * 50 <= balance ? 'settled' : paid < balance ? 'partial' : 'excess'

type Debt = { balance: number; accrued: bigint; at: number; basisYear: number | null }
type State = { debt: Debt } | { reason: LoanEstimateReason }
class Stop extends Error {
  readonly reason: LoanEstimateReason
  constructor(reason: LoanEstimateReason) {
    super(reason)
    this.reason = reason
  }
}
// Bricht die Rechnung mit einem Grund ab, bleibt er bis zum nächsten Bankwert stehen.
function guarded(run: () => State): State {
  try {
    return run()
  } catch (e) {
    if (e instanceof Stop) return { reason: e.reason }
    throw e
  }
}

function estimator(loan: LoanEstimateInput) {
  // 31 heißt Monatsende
  const payDay = ((): number => {
    if (!loan.firstPaymentOn) return 31
    const [y = 0, m = 0, d = 0] = loan.firstPaymentOn.split('-').map(Number)
    return m === 2 && d === lastDayOf(y, m) ? 31 : d
  })()
  const dayIndex = (iso: string): number => {
    const [y = 0, m = 0, d = 0] = iso.split('-').map(Number)
    // Der letzte Februartag ist der 30.; bei Raten am 28. oder 29. ist er deren Tag, sonst hätte der Monat zwei Tage zu viel
    const day = m === 2 && d === lastDayOf(y, m) ? Math.max(d, payDay === 28 || payDay === 29 ? payDay : 30) : Math.min(d, 30)
    return y * 360 + (m - 1) * 30 + day - 1
  }
  const payIndex = (year: number, month: number): number => year * 360 + (month - 1) * 30 + Math.min(payDay, 30) - 1
  const payDate = (year: number, month: number): string => `${year}-${pad(month)}-${pad(Math.min(payDay, lastDayOf(year, month)))}`

  const payout = loan.paidOutOn === null ? null : dayIndex(loan.paidOutOn)
  const payoutYear = loan.paidOutOn === null ? null : yearOfIso(loan.paidOutOn)
  const end = loan.endsOn === null ? null : { index: dayIndex(loan.endsOn), date: loan.endsOn, year: yearOfIso(loan.endsOn) }
  const firstFull = loan.firstPaymentOn ? dayIndex(loan.firstPaymentOn) : payout === null ? null : payout + 29
  const terms = loan.terms
    .map((t) => ({ t, from: t.validFrom === null ? -Infinity : dayIndex(t.validFrom), until: t.fixedUntil === null ? Infinity : dayIndex(t.fixedUntil) }))
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const repayments = loan.repayments
    .filter((r) => loan.paidOutOn === null || r.date >= loan.paidOutOn)
    .map((r) => ({ ...r, index: dayIndex(r.date), year: yearOfIso(r.date) }))
    .sort((a, b) => a.index - b.index || Number(a.kind === 'payoff') - Number(b.kind === 'payoff'))

  const stageAt = (day: number) => {
    const i = terms.findLastIndex((s) => s.from <= day)
    const stage = terms[i]
    if (!stage) throw new Stop('missingRate')
    return { ...stage, next: terms[i + 1]?.from ?? Infinity }
  }
  // Zinsen vom Tag nach `debt.at` bis einschließlich `to`, über Stufen hinweg.
  const accrue = (debt: Debt, to: number): void => {
    while (debt.at < to && debt.balance > 0) {
      const { t, until, next } = stageAt(debt.at + 1)
      if (until <= debt.at) throw new Stop('fixedRateEnded')
      if (t.rateMilli === null) throw new Stop('missingRate')
      const upTo = Math.min(to, next - 1, until)
      debt.accrued += BigInt(debt.balance) * BigInt(t.rateMilli) * BigInt(upTo - debt.at)
      debt.at = upTo
    }
    debt.at = Math.max(debt.at, to)
  }
  const takeInterest = (debt: Debt): number => {
    const cents = roundDiv(debt.accrued, PER_CENT)
    debt.accrued = 0n
    return cents
  }
  const principalOf = (t: LoanTerm, balance: number, interest: number): number => {
    if (t.repaymentKind === null) throw new Stop('missingKind')
    if (t.repaymentKind === 'bullet') return 0
    if (!t.paymentCents) throw new Stop('missingPayment')
    // Bei fester Tilgung ist `paymentCents` die Tilgung ohne Zinsen
    if (t.repaymentKind === 'linear') return Math.min(balance, t.paymentCents)
    // Geprüft am vollen Monat zum neuen Zins: Nach einem Wechsel mitten im Monat kann der alte, höhere Zins die neue Rate
    // einmal übersteigen. Dann sind diesen Monat nur die Zinsen fällig, und die Rate reicht trotzdem.
    const month = roundDiv(BigInt(balance) * BigInt(t.rateMilli ?? 0) * 30n, PER_CENT)
    if (t.paymentCents < month) throw new Stop('paymentBelowInterest')
    if (t.paymentCents === month) throw new Stop('neverRepaid')
    return Math.min(balance, Math.max(0, t.paymentCents - interest))
  }

  // Rechnet ein Jahr bis `until` und führt `debt` weiter. Am selben Tag kommt die Rate vor der Sondertilgung.
  const runYear = (debt: Debt, year: number, until: string) => {
    const sum = { interestCents: 0, principalCents: 0, finalCents: 0, extraCents: 0, grantCents: 0, payoffCents: 0, payoffDifferenceCents: 0 }
    let payoff: LoanPayoffResult | null = null
    const events: { index: number; order: number; run: () => void }[] = []
    const endsNow = end !== null && end.year === year && end.date <= until
    for (let month = 1; month <= 12; month++) {
      const index = payIndex(year, month)
      if (payDate(year, month) > until || (payout !== null && index <= payout) || (endsNow && index > end.index)) continue
      events.push({ index, order: 0, run: () => {
        accrue(debt, index)
        const interest = takeInterest(debt)
        const principal = debt.balance === 0 || (firstFull !== null && index < firstFull) ? 0 : principalOf(stageAt(index).t, debt.balance, interest)
        sum.interestCents += interest
        sum.principalCents += principal
        debt.balance -= principal
      } })
    }
    for (const r of repayments) {
      if (r.year !== year || r.date > until) continue
      events.push({ index: r.index, order: 1, run: () => {
        accrue(debt, r.index)
        if (r.kind === 'payoff') {
          payoff = payoffResult(debt.balance, r.amountCents)
          sum.payoffCents += r.amountCents
          if (payoff === 'partial') debt.balance -= r.amountCents
          else {
            sum.payoffDifferenceCents += r.amountCents - debt.balance
            sum.interestCents += takeInterest(debt)
            debt.balance = 0
          }
          return
        }
        const cents = Math.min(debt.balance, r.amountCents)
        sum[`${r.kind}Cents`] += cents
        debt.balance -= cents
      } })
    }
    if (endsNow) {
      events.push({ index: end.index, order: 2, run: () => {
        accrue(debt, end.index)
        sum.interestCents += takeInterest(debt)
        sum.principalCents += debt.balance
        sum.finalCents += debt.balance
        debt.balance = 0
      } })
    }
    for (const e of events.sort((a, b) => a.index - b.index || a.order - b.order)) e.run()
    return { ...sum, payoffResult: payoff }
  }

  // Stand am 31.12. mit der Restschuld der Bank. Die Zinsen seit der letzten Rate laufen noch auf, dazwischen gezahlte
  // Sondertilgungen eingerechnet; sonst ergäbe die Fortsetzung bei Raten mitten im Monat andere Zinsen als am Stück.
  const fromBank = (year: number, balance: number): State => {
    const debt: Debt = { balance, accrued: 0n, at: Math.max(payIndex(year, 12), payout ?? -Infinity), basisYear: year }
    if (balance === 0) return { debt }
    if (end !== null && end.year <= year) return { reason: 'balanceAfterEnd' }
    return guarded(() => {
      const later = repayments.filter((r) => r.year === year && r.index >= debt.at)
      debt.balance += later.reduce((a, r) => a + r.amountCents, 0)
      for (const r of later) {
        accrue(debt, r.index)
        debt.balance -= r.amountCents
      }
      return { debt }
    })
  }

  const run = (fromYear: number, until: string): LoanEstimateYear[] => {
    const lastYear = yearOfIso(until)
    const bank = new Map(loan.years.filter((y) => y.interestCents !== null || y.principalCents !== null || y.balanceCents !== null).map((y) => [y.year, y]))
    const out: LoanEstimateYear[] = []
    let state: State = loan.amountCents === null ? { reason: 'missingAmount' }
      : payout === null ? { reason: 'missingPaidOutOn' }
      : { debt: { balance: loan.amountCents, accrued: 0n, at: payout, basisYear: null } }
    for (let year = Math.min(fromYear, payoutYear ?? fromYear, ...bank.keys()); year <= lastYear; year++) {
      const yearEnd = `${year}-12-31`
      const stop = year === lastYear ? until : yearEnd
      const given = bank.get(year)
      const started = loan.paidOutOn === null || loan.paidOutOn <= stop
      let entry: LoanEstimateYear = { year, source: 'none', reason: 'beforePayout' }
      if (started) {
        const before = 'debt' in state ? state.debt.balance : null
        const done: LoanEstimateYear[] = []
        state = guarded(() => {
          if (!('debt' in state)) return state
          // `debt` wird fortgeschrieben, `state` bleibt bei einem Abbruch nicht halb gerechnet stehen
          const debt = { ...state.debt }
          const sum = runYear(debt, year, stop)
          done.push({ year, source: 'estimate', until: stop === yearEnd ? null : stop, basisYear: debt.basisYear, ...sum, balanceCents: debt.balance })
          return { debt }
        })
        entry = done[0] ?? { year, source: 'none', reason: 'reason' in state ? state.reason : 'missingRate' }
        // Nach dem Ende des Darlehens fließt nichts mehr, auch wenn sich die Jahre davor nicht rechnen ließen
        if (end !== null && end.year === year && end.date <= stop && 'reason' in state) state = { debt: { balance: 0, accrued: 0n, at: end.index, basisYear: null } }
        if (given && given.balanceCents !== null) state = fromBank(year, given.balanceCents)
        else if (given && given.principalCents !== null && before !== null && (end === null || end.year > year)) {
          const inYear = repayments.filter((r) => r.year === year)
          const owed = inYear.reduce((a, r) => (r.kind === 'payoff' ? a : a - r.amountCents), before - given.principalCents)
          const paid = inYear.reduce((a, r) => (r.kind === 'payoff' ? a + r.amountCents : a), 0)
          // Ob das Darlehen abgelöst ist, sagt der Tag der Ablösung; `owed` enthält auch die Raten nach einer Teilablösung.
          const result = (entry.source === 'estimate' ? entry.payoffResult : null) ?? payoffResult(owed, paid)
          const rest = paid > 0 && owed >= 0 && (result !== 'partial' || paid >= owed) ? 0 : owed - paid
          state = rest < 0 ? { reason: 'bankMismatch' } : fromBank(year, rest)
        }
      }
      if (given) entry = { year, source: 'bank', interestCents: given.interestCents, principalCents: given.principalCents, balanceCents: given.balanceCents }
      if (year >= fromYear) out.push(entry)
    }
    return out
  }
  return run
}

// Je Kalenderjahr von `fromYear` bis zu dem von `until` genau ein Eintrag; `until` ist im laufenden Jahr der heutige Tag.
export function estimateLoanYears(loan: LoanEstimateInput, fromYear: number, until: string): LoanEstimate {
  return { years: estimator(loan)(fromYear, until), monthEndAssumed: !loan.firstPaymentOn }
}

// Restschuld am Abend eines Tages, etwa am Ende der Zinsbindung, auch in der Zukunft. Der Bankwert eines Jahres gilt am
// 31.12. und zählt deshalb für einen früheren Tag desselben Jahres nicht.
export function estimateLoanBalance(loan: LoanEstimateInput, date: string): { balanceCents: number } | { reason: LoanEstimateReason } {
  const year = yearOfIso(date)
  const given = date.endsWith('-12-31') ? loan.years.find((y) => y.year === year)?.balanceCents ?? null : null
  if (given !== null) return { balanceCents: given }
  const entry = estimator({ ...loan, years: loan.years.filter((y) => y.year < year) })(year, date)[0]
  if (entry?.source === 'estimate') return { balanceCents: entry.balanceCents }
  return { reason: entry?.source === 'none' ? entry.reason : 'missingAmount' }
}

// Monatsrate aus Sollzins und anfänglicher Tilgung (beide im Jahr, Tausendstel Prozent): Darlehen * Summe / 12.
export function paymentFromInitialRepayment(amountCents: number, rateMilli: number, repaymentMilli: number): number {
  return roundDiv(BigInt(amountCents) * BigInt(rateMilli + repaymentMilli), 1_200_000n)
}
