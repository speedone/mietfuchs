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
//   Bis 31 Tage nach dem eingetragenen Ende ersetzt eine Ablösung die Schlusszahlung, denn das neue Darlehen wird oft erst
//   kurz danach ausgezahlt; für diese Tage rechnet die Schätzung keine Zinsen. Kommt sie später, sind die Zinsen dazwischen
//   unbekannt: Vom Jahr des Endes bis zu dem der Ablösung steht dann ein Grund statt einer Schlusszahlung, die es nicht gab.
// - Nennt die Bank später noch eine Restschuld, war das Darlehen mit einem Ende, einer Ablösung oder einer Null nicht zu Ende.
//   Bis zu diesem Bankwert steht dann ein Grund und keine Schlusszahlung.
// - Ausdrücklich 0 % wird gerechnet (Familiendarlehen), ein fehlender Zins nicht.
// Nicht abgebildet: vierteljährliche oder jährliche Raten, Auszahlung in Teilen, Bereitstellungszinsen, veränderlicher Zins, Gebühren, Disagio.
import { compareText } from './apportion.ts'
import { dayAfter, germanDate } from './law/register.ts'
import { openBalance, owedFrom, paidOffLate, PAYOFF_GRACE_DAYS } from './loans.ts'
import { loanYearShares, sharesOnDay, type LoanDayShares, type LoanShareKey, type LoanYearShares } from './loanShares.ts'
import type { Loan, LoanRepayment, LoanRepaymentKind, LoanTerm, LoanYear } from './types.ts'

// `payoff`: Ablösung durch ein neues Darlehen, mindert die Schuld ohne Geldabfluss
export type LoanEstimateInput = Pick<Loan, 'amountCents' | 'paidOutOn' | 'endsOn' | 'terms' | 'years'> & {
  // Tag der ersten vollen Rate; sein Tag im Monat gilt für alle Raten
  firstPaymentOn?: string | null
  repayments: readonly (Pick<LoanRepayment, 'id' | 'date' | 'amountCents'> & { kind: LoanRepaymentKind | 'payoff' })[]
}

export type LoanEstimateReason =
  | 'beforePayout'
  // Eine Sondertilgung oder ein Bankwert liegt vor der Auszahlung: Eine der Angaben stimmt nicht
  | 'entryBeforePayout'
  | 'missingAmount'
  | 'missingPaidOutOn'
  | 'missingRate'
  | 'missingPayment'
  | 'missingKind'
  // Die Rate deckt die Zinsen nicht, oder nur die Zinsen und ein Ende fehlt: Die Schuld sinkt nie.
  | 'paymentBelowInterest'
  | 'neverRepaid'
  | 'fixedRateEnded'
  // Tilgung laut Bank höher als die Schuld; Restschuld laut Bank nach dem Ende des Darlehens
  | 'bankMismatch'
  | 'balanceAfterEnd'
  // Die Bank nennt später noch eine Restschuld, obwohl das Darlehen getilgt oder abgelöst wäre
  | 'balanceAfterZero'
  // Abgelöst erst mehr als 31 Tage nach dem Ende, und auch dann nur zum Teil
  | 'latePayoffShort'
  // Abgelöst erst mehr als 31 Tage nach dem eingetragenen Ende
  | 'paidOffLate'

// Der Tag zum Grund: `termsUntil` bei `fixedRateEnded` der letzte Tag mit Konditionen, `termsFrom` bei `missingRate` der erste,
// wenn nur spätere eingetragen sind, `paidOffOn` bei `paidOffLate` die Ablösung
type GapDay = { termsUntil?: string; termsFrom?: string; paidOffOn?: string }
export type LoanEstimateGap = { reason: LoanEstimateReason } & GapDay

// `settled`: abgelöst, höchstens 2 % neben der Schätzung. `partial`: mehr darunter, das Darlehen läuft weiter. `excess`: mehr
// darüber, die Schuld ist null, aber Betrag oder Konditionen passen nicht zusammen
export type LoanPayoffResult = 'settled' | 'partial' | 'excess'

export type LoanEstimateYear =
  | ({ year: number; source: 'none' } & LoanEstimateGap)
  // Werte der Bank, wie eingetragen: `null` heißt weiter „fehlt“. Sondertilgung, Zuschuss und Ablösung nennt die Bank darin
  // nicht mit; sie kommen auch hier aus den eingetragenen Vorgängen, damit ein Bericht jedes Jahr gleich zusammenzählt.
  | (LoanYear & { source: 'bank'; extraCents: number; grantCents: number; payoffCents: number })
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

// Die Ablösung, nach der nichts mehr offen war. `measured: false`: Es war nichts bekannt, woran sie sich messen ließ
export type LoanSettled = { date: string; measured: boolean }
export type LoanEstimate = { years: LoanEstimateYear[]; monthEndAssumed: boolean; settled: LoanSettled | null }

// Ein Zinstag ist eine ganze Zahl: 360 je Jahr, 30 je Monat. Aufgelaufene Zinsen stehen ungerundet als
// Cent * Tausendstel Prozent * Tage in einem BigInt, denn das Produkt überschreitet die sicheren ganzen Zahlen.
const DAY_MS = 86_400_000
const PER_CENT = 36_000_000n
const roundDiv = (n: bigint, d: bigint): number => Number((2n * n + d) / (2n * d))
const lastDayOf = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate()
const dayBefore = (iso: string): string => new Date(Date.parse(`${iso}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10)
const pad = (n: number): string => String(n).padStart(2, '0')
const yearOfIso = (iso: string): number => Number(iso.slice(0, 4))

const payoffResult = (balance: number, paid: number): LoanPayoffResult =>
  Math.abs(paid - balance) * 50 <= balance ? 'settled' : paid < balance ? 'partial' : 'excess'

type Debt = { balance: number; accrued: bigint; at: number; basisYear: number | null }
type State = { debt: Debt } | LoanEstimateGap
class Stop extends Error {
  readonly gap: LoanEstimateGap
  constructor(reason: LoanEstimateReason, day: GapDay = {}) {
    super(reason)
    this.gap = { reason, ...day }
  }
}
// Ob eine Ablösung ohne Schätzung deckt, was offen war: gemessen am Stand zu Beginn ihres Jahres (`before`), sonst an der letzten
// Restschuld laut Bank davor, abzüglich dessen, was seither getilgt wurde. Nennt die Bank keine Jahrestilgung, sind je angefangenem Jahr 10 % der Schuld zusätzlich zugestanden.
// Ist kein Stand bekannt, spricht eine spätere Sondertilgung oder Tilgung laut Bank gegen das Ende. `null`: Es ist nichts bekannt.
function coversBankDebt(loan: LoanEstimateInput, date: string, paid: number, start: number | null = null): boolean | null {
  const before = [...loan.years].filter((y) => y.year < yearOfIso(date)).sort((a, b) => b.year - a.year)
  const last = start === null ? before.find((y) => y.balanceCents !== null && (loan.paidOutOn === null || y.year >= yearOfIso(loan.paidOutOn))) : { year: yearOfIso(date) - 1, balanceCents: start }
  if (!last || last.balanceCents === null) return loan.repayments.some((r) => r.kind !== 'payoff' && r.date > date) || loan.years.some((y) => y.year > yearOfIso(date) && (y.principalCents ?? 0) > 0) ? false : null
  const base = { year: last.year, balanceCents: last.balanceCents }
  const years = yearOfIso(date) - base.year
  const principal = before.find((y) => y.principalCents !== null)?.principalCents ?? null
  const since = loan.repayments.reduce((a, r) => (yearOfIso(r.date) > base.year && (r.date < date || (r.date === date && r.kind !== 'payoff')) ? a + r.amountCents : a), 0)
  const least = base.balanceCents - since - (principal ?? base.balanceCents / 10) * years
  return paid * 50 >= least * 49
}
// Bricht die Rechnung mit einem Grund ab, bleibt er bis zum nächsten Bankwert stehen.
function guarded(run: () => State): State {
  try {
    return run()
  } catch (e) {
    if (e instanceof Stop) return e.gap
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
  const firstFull = loan.firstPaymentOn ? dayIndex(loan.firstPaymentOn) : payout === null ? null : payout + 29
  // Beginn einer Stufe ist der Zinstag nach dem Kalendertag davor. So schließt sie immer an eine Bindung bis zum Vortag an,
  // auch über den Februar und den 31. hinweg, die als Zinstage keine eigene Nummer haben.
  const terms = loan.terms
    .map((t) => ({ t, from: t.validFrom === null ? -Infinity : dayIndex(dayBefore(t.validFrom)) + 1, until: t.fixedUntil === null ? Infinity : dayIndex(t.fixedUntil) }))
    .sort((a, b) => compareText(a.t.validFrom ?? '', b.t.validFrom ?? ''))
  // Mehrere Ablösungen eines Tages sind eine; am selben Tag kommt sie nach Sondertilgung und Zuschuss.
  const payoffs = new Map<string, number>()
  for (const r of loan.repayments) if (r.kind === 'payoff') payoffs.set(r.date, (payoffs.get(r.date) ?? 0) + r.amountCents)
  const repayments = [
    ...loan.repayments.flatMap(({ kind, date, amountCents }) => (kind === 'payoff' ? [] : [{ kind, date, amountCents }])),
    ...[...payoffs].map(([date, amountCents]) => ({ kind: 'payoff' as const, date, amountCents })),
  ]
    .filter((r) => loan.paidOutOn === null || r.date >= loan.paidOutOn)
    .map((r) => ({ ...r, index: dayIndex(r.date), year: yearOfIso(r.date) }))
    .sort((a, b) => a.index - b.index || Number(a.kind === 'payoff') - Number(b.kind === 'payoff'))

  const end = loan.endsOn === null ? null : { index: dayIndex(loan.endsOn), date: loan.endsOn, year: yearOfIso(loan.endsOn) }
  // Die letzte Ablösung vom Tag des Endes an, die noch als Schlusszahlung zählt; mit ihr ist das Darlehen zu Ende (`close`).
  const afterEnd = end === null ? [] : repayments.filter((r) => r.kind === 'payoff' && r.date >= end.date)
  const closing = end === null ? null : afterEnd.filter((r) => !paidOffLate(end.date, r.date)).at(-1) ?? null
  // Erst später abgelöst: Bis dahin bestand die Schuld weiter, mit Zinsen, die niemand eingetragen hat
  const late = closing === null ? afterEnd.at(-1) ?? null : null
  const close = closing ?? late ?? end
  const noStage = (): Stop => { const from = terms[0]?.t.validFrom; return new Stop('missingRate', from ? { termsFrom: from } : {}) }

  // Zu spät abgelöst: was am Ende offen war, soweit bekannt, und ob die Zahlungen danach es decken
  let lateOwed: { cents: number; date: string } | null = null
  const lateCovers = (): boolean | null => {
    if (late === null) return null
    const open = lateOwed
    if (open === null) return coversBankDebt(loan, late.date, late.amountCents)
    return repayments.reduce((a, r) => (r.date > open.date && r.date <= late.date ? a + r.amountCents : a), 0) * 50 >= open.cents * 49
  }
  const lateGap = (date: string): LoanEstimateGap =>
    owedFrom(loan, yearOfIso(date)) ? { reason: 'balanceAfterEnd' } : lateCovers() === false ? { reason: 'latePayoffShort' } : { reason: 'paidOffLate', paidOffOn: date }

  // Mehrere Ablösungen: Die erste, nach der nichts mehr offen war, zählt
  let settled: LoanSettled | null = null
  const settle = (date: string, measured = true): void => { if (settled === null && !owedFrom(loan, yearOfIso(date))) settled = { date, measured } }
  // Wäre nach diesem Jahr nichts mehr offen, die Bank nennt später aber eine Restschuld
  const reopened = (year: number): LoanEstimateGap => ({ reason: close !== null && close.year <= year ? 'balanceAfterEnd' : 'balanceAfterZero' })

  // Zinsen vom Tag nach `debt.at` bis einschließlich `to`, über Stufen hinweg, nach dem Ende keine mehr.
  const accrue = (debt: Debt, to: number): void => {
    const limit = Math.min(to, end?.index ?? Infinity)
    while (debt.at < limit && debt.balance > 0) {
      const day = debt.at + 1
      const stage = terms.filter((s) => s.from <= day).at(-1)
      if (!stage) throw noStage()
      if (stage.t.rateMilli === null) throw new Stop('missingRate')
      if (stage.until <= debt.at) throw new Stop('fixedRateEnded', stage.t.fixedUntil === null ? {} : { termsUntil: stage.t.fixedUntil })
      const upTo = Math.min(limit, (terms.find((s) => s.from > day)?.from ?? Infinity) - 1, stage.until)
      debt.accrued += BigInt(debt.balance) * BigInt(stage.t.rateMilli) * BigInt(upTo - debt.at)
      debt.at = upTo
    }
    debt.at = Math.max(debt.at, to)
  }
  const takeInterest = (debt: Debt): number => {
    const cents = roundDiv(debt.accrued, PER_CENT)
    debt.accrued = 0n
    return cents
  }
  // Welche Rate gilt, sagt der Kalendertag, nicht der Zinstag: Am 30. gilt eine Stufe ab dem 31. noch nicht.
  const principalOf = (date: string, balance: number, interest: number): number => {
    const t: LoanTerm | undefined = terms.filter((s) => s.t.validFrom === null || s.t.validFrom <= date).at(-1)?.t
    if (!t) throw noStage()
    if (t.repaymentKind === null) throw new Stop('missingKind')
    if (t.repaymentKind === 'bullet') return 0
    if (!t.paymentCents) throw new Stop('missingPayment')
    // Bei fester Tilgung ist `paymentCents` die Tilgung ohne Zinsen
    if (t.repaymentKind === 'linear') return Math.min(balance, t.paymentCents)
    // Geprüft am vollen Monat zum neuen Zins: Nach einem Wechsel mitten im Monat kann der alte, höhere Zins die neue Rate
    // einmal übersteigen. Dann sind diesen Monat nur die Zinsen fällig, und die Rate reicht trotzdem.
    const month = roundDiv(BigInt(balance) * BigInt(t.rateMilli ?? 0) * 30n, PER_CENT)
    if (t.paymentCents < month) throw new Stop('paymentBelowInterest')
    // Nur die Zinsen: mit eingetragenem Ende wie endfällig
    if (t.paymentCents === month && end === null) throw new Stop('neverRepaid')
    return Math.min(balance, Math.max(0, t.paymentCents - interest))
  }

  // Rechnet ein Jahr bis `until` und führt `debt` weiter. Am selben Tag kommt die Rate vor der Sondertilgung.
  const runYear = (debt: Debt, year: number, until: string) => {
    const sum = { interestCents: 0, principalCents: 0, finalCents: 0, extraCents: 0, grantCents: 0, payoffCents: 0, payoffDifferenceCents: 0 }
    let payoff: LoanPayoffResult | null = null
    const events: { index: number; order: number; run: () => void }[] = []
    // Was am Ende noch offen ist, wird in einer Summe fällig
    const finish = () => {
      sum.interestCents += takeInterest(debt)
      sum.principalCents += debt.balance
      sum.finalCents += debt.balance
      debt.balance = 0
    }
    for (let month = 1; month <= 12; month++) {
      const index = payIndex(year, month)
      const date = payDate(year, month)
      if (date > until || (payout !== null && index <= payout) || (end !== null && index > end.index)) continue
      events.push({ index, order: 0, run: () => {
        accrue(debt, index)
        const interest = takeInterest(debt)
        const principal = debt.balance === 0 || (firstFull !== null && index < firstFull) ? 0 : principalOf(date, debt.balance, interest)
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
          if (payoff === 'partial') {
            debt.balance -= r.amountCents
            if (r === closing) finish()
          } else {
            sum.payoffDifferenceCents += r.amountCents - debt.balance
            sum.interestCents += takeInterest(debt)
            debt.balance = 0
          }
          if (debt.balance === 0) settle(r.date)
          return
        }
        const cents = Math.min(debt.balance, r.amountCents)
        sum[`${r.kind}Cents`] += cents
        debt.balance -= cents
      } })
    }
    if (end !== null && end.year === year && end.date <= until) {
      events.push({ index: end.index, order: 2, run: () => {
        accrue(debt, end.index)
        if (late !== null && debt.balance > 0) {
          lateOwed = { cents: debt.balance, date: end.date }
          const { reason, ...at } = lateGap(late.date)
          throw new Stop(reason, at)
        }
        // Folgt noch eine Ablösung, bleibt die Schuld bis dahin stehen; die Zinsen sind trotzdem jetzt fällig
        if (closing === null && owedFrom(loan, end.year)) throw new Stop('balanceAfterEnd')
        if (closing === null) finish()
        else sum.interestCents += takeInterest(debt)
      } })
    }
    for (const e of events.sort((a, b) => a.index - b.index || a.order - b.order)) e.run()
    return { ...sum, payoffResult: payoff }
  }

  // Stand am 31.12. mit der Restschuld der Bank. Die Zinsen seit der letzten Rate laufen noch auf, dazwischen gezahlte
  // Sondertilgungen eingerechnet; sonst ergäbe die Fortsetzung bei Raten mitten im Monat andere Zinsen als am Stück.
  const fromBank = (year: number, balance: number): State => {
    if (balance === 0 && owedFrom(loan, year + 1)) return reopened(year)
    const debt: Debt = { balance, accrued: 0n, at: Math.max(payIndex(year, 12), payout ?? -Infinity), basisYear: year }
    if (balance === 0) return { debt }
    if (close !== null && close.year <= year) return { reason: 'balanceAfterEnd' }
    if (late !== null && end !== null && end.year <= year) {
      lateOwed = { cents: balance, date: `${year}-12-31` }
      return lateGap(late.date)
    }
    // Am Ende des Darlehens sind die Zinsen schon gezahlt, es wartet nur noch auf die Ablösung
    if (end !== null && end.year <= year) debt.at = Math.max(debt.at, end.index)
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

  const bank = new Map(loan.years.filter((y) => y.interestCents !== null || y.principalCents !== null || y.balanceCents !== null).map((y) => [y.year, y]))
  const entryBeforePayout = loan.paidOutOn !== null && payoutYear !== null
    && (loan.repayments.some((r) => r.date < (loan.paidOutOn ?? '')) || [...bank.keys()].some((y) => y < payoutYear))
  const start = (): State =>
    loan.amountCents === null ? { reason: 'missingAmount' }
      : payout === null ? { reason: 'missingPaidOutOn' }
      : entryBeforePayout ? { reason: 'entryBeforePayout' }
      : { debt: { balance: loan.amountCents, accrued: 0n, at: payout, basisYear: null } }

  // Schreibt das Darlehen Jahr für Jahr fort. `fromYear` wählt nur aus, welche Jahre in `years` stehen; `state` ist der Stand
  // am Ende, mit den Bankwerten des letzten Jahres.
  return (fromYear: number, until: string): { years: LoanEstimateYear[]; state: State; settled: LoanSettled | null } => {
    const lastYear = yearOfIso(until)
    const years: LoanEstimateYear[] = []
    let state = start()
    settled = null
    lateOwed = null
    for (let year = Math.min(fromYear, payoutYear ?? fromYear, close?.year ?? fromYear, ...bank.keys()); year <= lastYear; year++) {
      const yearEnd = `${year}-12-31`
      const stop = year === lastYear ? until : yearEnd
      const given = bank.get(year)
      const inYear = repayments.filter((r) => r.year === year)
      let entry: LoanEstimateYear = { year, source: 'none', reason: 'beforePayout' }
      if (loan.paidOutOn === null || loan.paidOutOn <= stop) {
        const before = 'debt' in state ? state.debt.balance : null
        const done: LoanEstimateYear[] = []
        state = guarded(() => {
          if (!('debt' in state)) return state
          // `debt` wird fortgeschrieben, `state` bleibt bei einem Abbruch nicht halb gerechnet stehen
          const debt = { ...state.debt }
          const sum = runYear(debt, year, stop)
          if (debt.balance === 0 && owedFrom(loan, year + 1)) return reopened(year)
          done.push({ year, source: 'estimate', until: stop === yearEnd ? null : stop, basisYear: debt.basisYear, ...sum, balanceCents: debt.balance })
          return { debt }
        })
        // Nach dem Ende erklärt die späte Ablösung den Strich besser als eine Angabe, die schon vorher fehlte
        if (late !== null && end !== null && end.date <= stop && year <= late.year && 'reason' in state) state = lateGap(late.date)
        else if (close !== null && end !== null && end.date <= stop && close.year <= year && 'reason' in state && owedFrom(loan, year)) state = { reason: 'balanceAfterEnd' }
        entry = done[0] ?? { year, source: 'none', ...('reason' in state ? state : { reason: 'missingRate' }) }
        // Nach dem Ende des Darlehens fließt nichts mehr, auch wenn sich die Jahre davor nicht rechnen ließen
        if (close !== null && close.year === year && close.date <= stop && 'reason' in state && !owedFrom(loan, year)) {
          // Nach einer Ablösung binnen 31 Tagen ist es in jedem Fall zu Ende; `covers` sagt dort nur, ob etwas bekannt war
          const covers = close === late ? lateCovers() : close === end ? null : coversBankDebt(loan, close.date, 0)
          if (close !== late || covers !== false) {
            if (close !== end) settle(close.date, covers !== null)
            state = { debt: { balance: 0, accrued: 0n, at: close.index, basisYear: null } }
          }
        }
        // Ohne Schätzung sagt die Restschuld laut Bank, ob eine Ablösung das Darlehen beendet hat; ist nichts bekannt, die letzte.
        // Nennt die Bank die Tilgung des Jahres, rechnet erst der nächste Schritt.
        const byPrincipal = given !== undefined && given.balanceCents === null && given.principalCents !== null && before !== null && (close === null || close.year > year)
        if ('reason' in state && !byPrincipal && !owedFrom(loan, year)) {
          for (const r of inYear.filter((x) => x.kind === 'payoff' && x.date <= stop && (end === null || x.date < end.date))) {
            const covers = coversBankDebt(loan, r.date, r.amountCents, before)
            if (settled !== null || !(covers ?? !repayments.some((x) => x.kind === 'payoff' && x.date > r.date))) continue
            settle(r.date, covers !== null || given?.balanceCents === 0)
            state = { debt: { balance: 0, accrued: 0n, at: r.index, basisYear: null } }
          }
        }
        if (given && given.balanceCents !== null) state = fromBank(year, openBalance(loan, given))
        else if (given && given.principalCents !== null && before !== null && (close === null || close.year > year)) {
          const owed = inYear.reduce((a, r) => (r.kind === 'payoff' ? a : a - r.amountCents), before - given.principalCents)
          const paid = inYear.reduce((a, r) => (r.kind === 'payoff' ? a + r.amountCents : a), 0)
          // Ob das Darlehen abgelöst ist, sagt der Tag der Ablösung; `owed` enthält auch die Raten nach einer Teilablösung.
          const result = (entry.source === 'estimate' ? entry.payoffResult : null) ?? payoffResult(owed, paid)
          const rest = paid > 0 && owed >= 0 && (result !== 'partial' || paid >= owed) ? 0 : owed - paid
          state = rest < 0 ? { reason: 'bankMismatch' } : fromBank(year, rest)
        }
        // Null am Jahresende laut Bank: Dann hat die Ablösung dieses Jahres alles gedeckt
        const paidOff = inYear.filter((r) => r.kind === 'payoff' && r.date <= stop).at(-1)
        if (paidOff && 'debt' in state && state.debt.balance === 0) settle(paidOff.date)
      }
      if (given) {
        const sumOf = (kind: 'extra' | 'grant' | 'payoff') => loan.repayments.reduce((a, r) => (r.kind === kind && yearOfIso(r.date) === year && r.date <= stop ? a + r.amountCents : a), 0)
        entry = {
          year, source: 'bank', interestCents: given.interestCents, principalCents: given.principalCents,
          extraCents: sumOf('extra'), grantCents: sumOf('grant'), payoffCents: sumOf('payoff'), balanceCents: given.balanceCents,
        }
      }
      if (year >= fromYear) years.push(entry)
    }
    return { years, state, settled }
  }
}

// Je Kalenderjahr von `fromYear` bis zu dem von `until` genau ein Eintrag; `until` ist im laufenden Jahr der heutige Tag.
// `monthEndAssumed`: Der Ratentag ist angenommen, weil er fehlt oder der letzte Februartag ist (der 28. oder das Monatsende?).
export function estimateLoanYears(loan: LoanEstimateInput, fromYear: number, until: string): LoanEstimate {
  const first = loan.firstPaymentOn
  const { years, settled } = estimator(loan)(fromYear, until)
  return { years, settled, monthEndAssumed: !first || first === `${first.slice(0, 4)}-02-${lastDayOf(yearOfIso(first), 2)}` }
}

// Restschuld am Abend eines Tages, etwa am Ende der Zinsbindung, auch in der Zukunft: aus derselben Fortschreibung wie die
// Jahre. Bankwerte gelten am 31.12. und zählen deshalb für einen früheren Tag desselben Jahres nicht.
export function estimateLoanBalance(loan: LoanEstimateInput, date: string): { balanceCents: number } | LoanEstimateGap {
  const year = yearOfIso(date)
  const yearEnd = date.endsWith('-12-31')
  const given = yearEnd ? loan.years.find((y) => y.year === year)?.balanceCents ?? null : null
  if (given !== null) return { balanceCents: given }
  if (loan.paidOutOn !== null && date < loan.paidOutOn) return { reason: 'beforePayout' }
  const { state } = estimator({ ...loan, years: loan.years.filter((y) => y.year < year || (yearEnd && y.year === year)) })(year, date)
  return 'debt' in state ? { balanceCents: state.debt.balance } : state
}

// Monatsrate aus Sollzins und anfänglicher Tilgung (beide im Jahr, Tausendstel Prozent): Darlehen * Summe / 12.
export function paymentFromInitialRepayment(amountCents: number, rateMilli: number, repaymentMilli: number): number {
  return roundDiv(BigInt(amountCents) * BigInt(rateMilli + repaymentMilli), 1_200_000n)
}

// Steht an jeder geschätzten Zahl und an jeder Summe, die eine enthält
export const ESTIMATE_WORD = 'Schätzung'

// Die Gründe in Worten, für die Jahrestabelle am Darlehen und den Bericht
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
  balanceAfterZero: 'Laut Bank besteht später noch eine Restschuld, obwohl das Darlehen getilgt oder abgelöst wäre. Prüfen Sie Ablösung, Konditionen und Jahreswerte.',
  latePayoffShort: 'Die Ablösung nach dem „Ende des Darlehens“ deckt nur einen Teil der Restschuld. Prüfen Sie beide Angaben, oder tragen Sie die Restschuld laut Bank ein.',
  paidOffLate: 'Die Restschuld ist erst nach dem „Ende des Darlehens“ abgelöst.',
}
export function estimateReasonText({ reason, termsUntil, termsFrom, paidOffOn }: LoanEstimateGap): string {
  if (termsUntil !== undefined) return `Die eingetragenen Konditionen reichen bis zum ${germanDate(termsUntil)}. Ab dem ${germanDate(dayAfter(termsUntil))} fehlen die neuen Konditionen.`
  if (termsFrom !== undefined) return `Die eingetragenen Konditionen gelten erst ab dem ${germanDate(termsFrom)}. Für die Zeit davor fehlen Sollzins und Rate.`
  if (paidOffOn !== undefined) return `Die Restschuld ist erst am ${germanDate(paidOffOn)} abgelöst, mehr als ${PAYOFF_GRACE_DAYS} Tage nach dem „Ende des Darlehens“. Die Zinsen dazwischen sind nicht bekannt. Tragen Sie den Wert der Bank ein, oder korrigieren Sie das Ende.`
  return REASONS[reason]
}

// Die geschätzten Werte eines Jahres je Teil, auf demselben Weg wie die der Bank. Im laufenden Jahr zählen nur die Tage bis
// `until`: Eine Aufteilung, die erst später gilt, teilt keine Zahlung von vorher, und die Restschuld folgt dem Tag `until`.
// Die Schlusszahlung fällt an einem Tag an und folgt der Aufteilung dieses Tages, nicht den Tagen des Jahres.
type EstimatedValues = Pick<Extract<LoanEstimateYear, { source: 'estimate' }>, 'year' | 'until' | 'interestCents' | 'principalCents' | 'finalCents' | 'balanceCents'>
export function finalPaymentShares(loan: Loan, y: Pick<EstimatedValues, 'year' | 'finalCents'>): LoanDayShares {
  if (y.finalCents === 0) return []
  const inYear = (date: string | null): date is string => date !== null && yearOfIso(date) === y.year
  // Deckt die Ablösung im Januar nicht alles, ist der Rest erst an ihrem Tag fällig, im Jahr nach dem Ende
  const date = inYear(loan.endsOn) ? loan.endsOn : loan.repayments.filter((r) => r.kind === 'payoff' && inYear(r.date)).map((r) => r.date).sort().at(-1)
  return sharesOnDay(loan, date ?? `${y.year}-12-31`, y.finalCents)
}
export function estimatedYearShares(loan: Loan, y: EstimatedValues): LoanYearShares {
  const endsOn = y.until !== null && (loan.endsOn === null || y.until < loan.endsOn) ? y.until : loan.endsOn
  const values = { year: y.year, interestCents: y.interestCents, principalCents: y.principalCents - y.finalCents, balanceCents: y.balanceCents }
  const shares = loanYearShares({ ...loan, endsOn, years: [values] }, y.year)
  if (shares === null) throw new Error('Jahreswerte fehlen')
  const of = (list: LoanDayShares, p: LoanShareKey): number => list.find((d) => d.propertyId === p.propertyId && d.unitId === p.unitId)?.cents ?? 0
  const final = finalPaymentShares(loan, y)
  const day = y.until === null ? null : sharesOnDay(loan, y.until, y.balanceCents)
  return { ...shares, parts: shares.parts.map((p) => ({ ...p, principalCents: (p.principalCents ?? 0) + of(final, p), balanceCents: day === null ? p.balanceCents : of(day, p) })) }
}
