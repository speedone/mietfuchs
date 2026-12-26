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
// - Ein Tag, den es nicht gibt („2025-13-01“, alter Bestand), ist keine Angabe, mit der sich rechnen lässt (#1394): Jedes Jahr, das
//   geschätzt würde, nennt ihn (`unreadableDay`). Ohne die Kondition weiterzurechnen ergäbe still andere Zinsen.
// - Ausdrücklich 0 % wird gerechnet (Familiendarlehen), ein fehlender Zins nicht.
// Nicht abgebildet: vierteljährliche oder jährliche Raten, Auszahlung in Teilen, Bereitstellungszinsen, veränderlicher Zins, Gebühren, Disagio.
import { compareText } from './apportion.ts'
import { germanDate } from './law/register.ts'
import { dayAfter, dayBefore, rollsToDay } from './time/day.ts'
import { daysInMonth } from './time/month.ts'
import { matchesEnd, openBalance, owedFrom, paidOffLate, PAYOFF_GRACE_DAYS } from './loans.ts'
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
  // Ein Tag des Darlehens, den es im Kalender nicht gibt; `unreadable` nennt ihn, wie er gespeichert ist
  | 'unreadableDay'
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
  | 'payoffShort'
  // Abgelöst erst mehr als 31 Tage nach dem eingetragenen Ende
  | 'paidOffLate'

// Der Tag zum Grund: `termsUntil` bei `fixedRateEnded` der letzte Tag mit Konditionen, `termsFrom` bei `missingRate` der erste,
// wenn nur spätere eingetragen sind, `paidOffOn` bei `paidOffLate` und `payoffShort` die Ablösung
type GapDay = { termsUntil?: string; termsFrom?: string; paidOffOn?: string; unreadable?: UnreadableLoanDay }
export type UnreadableLoanDay = { field: 'paidOutOn' | 'firstPaymentOn' | 'endsOn' | 'validFrom' | 'fixedUntil' | 'repayment' | 'split'; value: string }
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

// Die Ablösung, nach der nichts mehr offen war. `measured: false`: Keine Schätzung sagt, ob sie alles deckte
export type LoanSettled = { date: string; measured: boolean }
// `short`: der Tag der letzten Ablösung, wenn sie laut Schätzung oder wegen eines späteren Endes nicht alles deckt
export type LoanEstimate = { years: LoanEstimateYear[]; monthEndAssumed: boolean; settled: LoanSettled | null; short: string | null }

// Ein Zinstag ist eine ganze Zahl: 360 je Jahr, 30 je Monat. Aufgelaufene Zinsen stehen ungerundet als
// Cent * Tausendstel Prozent * Tage in einem BigInt, denn das Produkt überschreitet die sicheren ganzen Zahlen.
const PER_CENT = 36_000_000n
const roundDiv = (n: bigint, d: bigint): number => Number((2n * n + d) / (2n * d))
const pad = (n: number): string => String(n).padStart(2, '0')
const lastDayOf = (year: number, month: number): number => daysInMonth(`${String(year).padStart(4, '0')}-${pad(month)}`)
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
// Die letzte bekannte Schuld vor einer Ablösung: die jüngste Restschuld laut Bank, sonst der Darlehensbetrag, abzüglich der seither
// eingetragenen Tilgungen und Zahlungen
function knownDebt(loan: LoanEstimateInput, date: string): number | null {
  const bank = loan.years.filter((y) => y.balanceCents !== null && y.year < yearOfIso(date) && (loan.paidOutOn === null || y.year >= yearOfIso(loan.paidOutOn))).sort((a, b) => b.year - a.year)[0]
  const debt = bank?.balanceCents ?? loan.amountCents
  if (debt === null) return null
  const since = bank?.year ?? 0
  return debt - loan.years.reduce((a, y) => (y.year > since && y.year < yearOfIso(date) ? a + (y.principalCents ?? 0) : a), 0)
    - loan.repayments.reduce((a, r) => (yearOfIso(r.date) > since && (r.date < date || (r.date === date && r.kind !== 'payoff')) ? a + r.amountCents : a), 0)
}

// Ob eine Ablösung, die keine Schätzung misst, wohl nicht alles war: `later`, wenn danach noch eine Tilgung oder Zahlung eingetragen
// ist, `doubt`, wenn sie unter drei Vierteln der letzten bekannten Schuld liegt
export function payoffDoubt(loan: LoanEstimateInput, date: string): 'later' | 'doubt' | null {
  if (paidAfter(loan, date)) return 'later'
  const debt = knownDebt(loan, date)
  const paid = loan.repayments.reduce((a, r) => (r.kind === 'payoff' && r.date === date ? a + r.amountCents : a), 0)
  return debt !== null && paid * 4 < debt * 3 ? 'doubt' : null
}
export const paidAfter = (loan: Pick<LoanEstimateInput, 'repayments' | 'years'>, date: string): boolean =>
  loan.repayments.some((r) => r.date > date) || loan.years.some((y) => y.year > yearOfIso(date) && (y.principalCents ?? 0) > 0)

// Der erste Tag des Darlehens, mit dem die Schätzung nicht rechnen kann; die Konditionen zuerst
function unreadableDayOf(loan: LoanEstimateInput): UnreadableLoanDay | null {
  const days: [UnreadableLoanDay['field'], string | null | undefined][] = [
    ...loan.terms.flatMap((t): [UnreadableLoanDay['field'], string | null][] => [['validFrom', t.validFrom], ['fixedUntil', t.fixedUntil]]),
    ['paidOutOn', loan.paidOutOn], ['firstPaymentOn', loan.firstPaymentOn], ['endsOn', loan.endsOn],
    ...loan.repayments.map((r): [UnreadableLoanDay['field'], string] => ['repayment', r.date]),
  ]
  for (const [field, value] of days) if (value != null && !rollsToDay(value)) return { field, value }
  return null
}

// Dasselbe für die Karte des Darlehens (#1398), auch für den Tag einer Aufteilung, den die Schätzung nicht braucht
export const unreadableLoanDay = (loan: LoanEstimateInput & Pick<Loan, 'splits'>): UnreadableLoanDay | null =>
  unreadableDayOf(loan) ?? loan.splits.flatMap((s) => (s.validFrom !== null && !rollsToDay(s.validFrom) ? [{ field: 'split' as const, value: s.validFrom }] : []))[0] ?? null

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
  const unreadable = unreadableDayOf(loan)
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
  const terms = (unreadable === null ? loan.terms : [])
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
  // Die Ablösung, die zum eingetragenen Ende passt: Mit ihr ist das Darlehen zu Ende (`close`), auch wenn die Schätzung mehr
  // offen sieht. Nennt die Bank nach einer Ablösung vor dem Ende noch eine Restschuld, war sie es nicht.
  const payoffsOf = repayments.filter((r) => r.kind === 'payoff')
  const closing = end === null ? null : payoffsOf.filter((r) => matchesEnd(end.date, r.date) && (r.date >= end.date || !owedFrom(loan, r.year))).at(-1) ?? null
  // Erst später abgelöst: Bis dahin bestand die Schuld weiter, mit Zinsen, die niemand eingetragen hat
  const late = closing === null && end !== null ? payoffsOf.filter((r) => r.date > end.date).at(-1) ?? null : null
  const close = closing ?? late ?? end
  const noStage = (): Stop => { if (unreadable !== null) return new Stop('unreadableDay', { unreadable }); const from = terms[0]?.t.validFrom; return new Stop('missingRate', from ? { termsFrom: from } : {}) }

  // Zu spät abgelöst: was laut Schätzung am Ende offen war, und ob die Zahlungen danach es decken
  let lateOwed: { cents: number; date: string } | null = null
  const lateShort = (): boolean => {
    const open = lateOwed
    if (late === null || open === null) return false
    // Stand laut Bank vorher schon nichts mehr offen, fehlt auch nichts
    if (loan.years.some((y) => y.balanceCents !== null && openBalance(loan, y) === 0 && `${y.year}-12-31` >= open.date && y.year < late.year)) return false
    return repayments.reduce((a, r) => (r.date > open.date && r.date <= late.date ? a + r.amountCents : a), 0) * 50 < open.cents * 49
  }
  const lateGap = (date: string): LoanEstimateGap =>
    owedFrom(loan, yearOfIso(date)) ? { reason: 'balanceAfterEnd' } : lateShort() ? { reason: 'payoffShort', paidOffOn: date } : { reason: 'paidOffLate', paidOffOn: date }

  // Mehrere Ablösungen: Die erste, nach der nichts mehr offen war, zählt
  let settled: LoanSettled | null = null
  let short: string | null = null
  const settle = (date: string, measured = true): void => {
    if (settled !== null || owedFrom(loan, yearOfIso(date))) return
    settled = { date, measured }
    short = null
  }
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
    if (unreadable !== null && debt.balance > 0) throw noStage()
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
          const result = payoffResult(debt.balance, r.amountCents)
          payoff = r === closing && result === 'partial' ? 'settled' : result
          sum.payoffCents += r.amountCents
          if (payoff === 'partial') {
            debt.balance -= r.amountCents
            short = r.date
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
      // Genauer als die Schätzung, wo es eine gibt
      if (lateOwed !== null) lateOwed = { cents: balance, date: `${year}-12-31` }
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
  return (fromYear: number, until: string): { years: LoanEstimateYear[]; state: State; settled: LoanSettled | null; short: string | null } => {
    const lastYear = yearOfIso(until)
    const years: LoanEstimateYear[] = []
    let state = start()
    settled = null
    short = null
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
          if (close === late && lateShort()) short = close.date
          else {
            if (close !== end) settle(close.date, close === closing || lateOwed !== null)
            state = { debt: { balance: 0, accrued: 0n, at: close.index, basisYear: null } }
          }
        }
        // Ohne Schätzung gilt die letzte Ablösung als vollständig, solange die Bank danach nichts Offenes nennt; ob der Betrag
        // dazu passt, fragt `openPayoff` in loanLife.ts
        const last = payoffsOf.at(-1)
        if ('reason' in state && last !== undefined && last.year === year && last.date <= stop && short !== last.date && (end === null || last.date < end.date) && !owedFrom(loan, year)) {
          // Ist das zweifelhaft und ein späteres Ende eingetragen, sagt der Vermieter selbst, dass es noch nicht alles war
          if (end !== null && payoffDoubt(loan, last.date) !== null) short = last.date
          else {
            settle(last.date, false)
            state = { debt: { balance: 0, accrued: 0n, at: last.index, basisYear: null } }
          }
        }
        if (given && given.balanceCents !== null) state = fromBank(year, openBalance(loan, given))
        else if (given && given.principalCents !== null && before !== null && (close === null || close.year > year) && (settled as LoanSettled | null)?.measured !== false) {
          const owed = inYear.reduce((a, r) => (r.kind === 'payoff' ? a : a - r.amountCents), before - given.principalCents)
          const paid = inYear.reduce((a, r) => (r.kind === 'payoff' ? a + r.amountCents : a), 0)
          // Ob das Darlehen abgelöst ist, sagt der Tag der Ablösung; `owed` enthält auch die Raten nach einer Teilablösung.
          const result = (entry.source === 'estimate' ? entry.payoffResult : null) ?? payoffResult(owed, paid)
          const rest = paid > 0 && owed >= 0 && (result !== 'partial' || paid >= owed) ? 0 : owed - paid
          state = rest < 0 ? { reason: 'bankMismatch' } : fromBank(year, rest)
        }
        // Null am Jahresende laut Bank: Dann hat die Ablösung dieses Jahres alles gedeckt
        const paidOff = inYear.filter((r) => r.kind === 'payoff' && r.date <= stop).at(-1)
        if (paidOff && given && (given.balanceCents !== null || given.principalCents !== null) && 'debt' in state && state.debt.balance === 0) settle(paidOff.date)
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
    return { years, state, settled, short: short === payoffsOf.at(-1)?.date ? short : null }
  }
}

// Je Kalenderjahr von `fromYear` bis zu dem von `until` genau ein Eintrag; `until` ist im laufenden Jahr der heutige Tag.
// `monthEndAssumed`: Der Ratentag ist angenommen, weil er fehlt oder der letzte Februartag ist (der 28. oder das Monatsende?).
export function estimateLoanYears(loan: LoanEstimateInput, fromYear: number, until: string): LoanEstimate {
  const first = loan.firstPaymentOn
  const { years, settled, short } = estimator(loan)(fromYear, until)
  return { years, settled, short, monthEndAssumed: !first || first === `${first.slice(0, 4)}-02-${lastDayOf(yearOfIso(first), 2)}` }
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
  unreadableDay: 'Ein Tag dieses Darlehens steht so nicht im Kalender. Prüfen Sie die Tage des Darlehens.',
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
  payoffShort: 'Die Ablösung deckt nur einen Teil der Restschuld.',
  paidOffLate: 'Die Restschuld ist erst nach dem „Ende des Darlehens“ abgelöst.',
}
const PAYOFF_ANSWER = 'War das Darlehen damit ganz abgelöst, tragen Sie diesen Tag als „Ende des Darlehens“ ein, sonst die Restschuld laut Bank.'
export const payoffShortText = (date: string): string => `Die Ablösung vom ${germanDate(date)} deckt nur einen Teil der Restschuld. ${PAYOFF_ANSWER}`
export const payoffBeforeEndText = (date: string, endsOn: string): string => `Das eingetragene „Ende des Darlehens“ (${germanDate(endsOn)}) liegt nach der Ablösung vom ${germanDate(date)}, deshalb zählt das Darlehen nach ihr weiter.`
export const payoffLaterText = (date: string): string => `Nach der Ablösung vom ${germanDate(date)} ist noch eine Tilgung oder Zahlung eingetragen, das Darlehen gilt seitdem trotzdem als abgelöst. ${PAYOFF_ANSWER}`
export const payoffTooHighText = (date: string, withTerms: boolean): string => `Nach der Ablösung vom ${germanDate(date)} ist noch eine Tilgung oder Zahlung eingetragen, nach den eingetragenen Werten war das Darlehen da schon abgelöst. Prüfen Sie den Betrag der Ablösung${withTerms ? ' und die Konditionen' : ''}.`
export const payoffDoubtText = (date: string): string => `Die Ablösung vom ${germanDate(date)} liegt weit unter der letzten bekannten Schuld, das Darlehen gilt seitdem trotzdem als abgelöst. ${PAYOFF_ANSWER}`
// Wo der Tag im Fenster steht, und über welchen Knopf am Darlehen man dorthin kommt
const LOAN_DAY_PLACES: Record<UnreadableLoanDay['field'], [where: string, button: string]> = {
  validFrom: ['unter „Gilt ab“ (Konditionen)', '✎ Bearbeiten'], fixedUntil: ['unter „Zinsbindung bis“', '✎ Bearbeiten'], paidOutOn: ['unter „Ausgezahlt am“', '✎ Bearbeiten'],
  firstPaymentOn: ['unter „Erste Rate am, falls bekannt“', '✎ Bearbeiten'], endsOn: ['unter „Ende des Darlehens“', '✎ Bearbeiten'],
  repayment: ['bei einer Sondertilgung, einem Zuschuss oder einer Ablösung', 'Jahreswerte und Dokumente'], split: ['unter „Gilt ab“ (Aufteilung)', '✎ Bearbeiten'],
}
export function unreadableLoanDayText({ field, value }: UnreadableLoanDay, effect: string): string {
  const [where, button] = LOAN_DAY_PLACES[field]
  return `Beim Darlehen steht ${where} „${value}“, und diesen Tag gibt es nicht. ${effect} Tragen Sie den Tag über „${button}“ neu ein.`
}
export function estimateReasonText({ reason, termsUntil, termsFrom, paidOffOn, unreadable }: LoanEstimateGap): string {
  if (unreadable !== undefined) return unreadableLoanDayText(unreadable, 'Deshalb schätzt Mietfuchs nichts.')
  if (termsUntil !== undefined) return `Die eingetragenen Konditionen reichen bis zum ${germanDate(termsUntil)}. Ab dem ${germanDate(dayAfter(termsUntil))} fehlen die neuen Konditionen.`
  if (termsFrom !== undefined) return `Die eingetragenen Konditionen gelten erst ab dem ${germanDate(termsFrom)}. Für die Zeit davor fehlen Sollzins und Rate.`
  if (reason === 'payoffShort' && paidOffOn !== undefined) return payoffShortText(paidOffOn)
  if (paidOffOn !== undefined) return `Die Restschuld ist erst am ${germanDate(paidOffOn)} abgelöst, mehr als ${PAYOFF_GRACE_DAYS} Tage nach dem „Ende des Darlehens“. Die Zinsen dazwischen sind nicht bekannt. Tragen Sie den Wert der Bank ein, oder korrigieren Sie das Ende.`
  return REASONS[reason]
}

// Die geschätzten Werte eines Jahres je Teil, auf demselben Weg wie die der Bank. Im laufenden Jahr zählen nur die Tage bis
// `until`: Eine Aufteilung, die erst später gilt, teilt keine Zahlung von vorher, und die Restschuld folgt dem Tag `until`.
// Die Schlusszahlung fällt an einem Tag an und folgt der Aufteilung dieses Tages, nicht den Tagen des Jahres.
type EstimatedValues = Pick<Extract<LoanEstimateYear, { source: 'estimate' }>, 'year' | 'until' | 'interestCents' | 'principalCents' | 'finalCents' | 'balanceCents'>
export function finalPaymentShares(loan: Loan, y: Pick<EstimatedValues, 'year' | 'finalCents'>): LoanDayShares {
  if (y.finalCents === 0) return []
  return sharesOnDay(loan, loan.endsOn ?? `${y.year}-12-31`, y.finalCents)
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
