// Darlehen (#1148, Schritt 3): Längen, Beschriftungen und die Prüfung der Aufteilung, für Formular und Server dieselbe.
// Ein Darlehen gehört keinem Objekt. Seine Aufteilung sagt je Stufe „gültig ab“, wie viel Euro des Darlehensbetrags auf
// welches Objekt oder welche Wohnung entfallen; der Rest ist „privat oder nicht zugeordnet“ und wird gerechnet, nie
// gespeichert. Gerechnet wird in loanShares.ts. **Steuerübersicht, Abrechnung und Mietkonto lesen kein Darlehen**
// (Wächter in server/test/darlehen-waechter.test.ts).
import { euroText } from './exportNames.ts'
import { looseDayNumber } from './time/day.ts'
import type { FinancingDecision, Loan, LoanPart, LoanRepaymentKind, LoanSplit, LoanTermKind, LoanYear } from './types.ts'

export const LOAN_LABEL_MAX = 120
export const LOAN_LENDER_MAX = 120
export const LOAN_NOTE_MAX = 2000
// Betrag eines Darlehens: weit über jedem privaten, aber so, dass Summen in Cent ganze Zahlen bleiben.
export const LOAN_CENTS_MAX = 100_000_000_000
export const LOAN_YEAR_MIN = 1950

export const LOAN_REST_LABEL = 'privat oder nicht zugeordnet'
// Was die drei Arten für den Geldfluss heißen (Schritt 4): Eine Sondertilgung ist eigenes Geld und fließt ab. Ein
// Tilgungszuschuss mindert nur die Schuld. Eine Ablösung zahlt das neue Darlehen, auch sie ist kein Abfluss; wer aus eigenem
// Geld ablöst, trägt eine Sondertilgung ein. Eine Vorfälligkeitsentschädigung ist eine Kostenposition.
export const LOAN_REPAYMENT_LABELS: Record<LoanRepaymentKind, string> = { extra: 'Sondertilgung', grant: 'Tilgungszuschuss', payoff: 'Ablösung' }
// Die Zuordnung einer Kostenposition (`cost_item_financing`), in Auswahl, Bericht und Verlauf
export const FINANCING_LABELS: Record<FinancingDecision, string> = { interest: 'Zinsen eines Darlehens', other: 'Andere Finanzierungskosten', none: 'Keine Finanzierung' }
export const LOAN_TERM_KIND_LABELS: Record<LoanTermKind, string> = { annuity: 'gleichbleibende Rate', linear: 'feste Tilgung', bullet: 'nur Zinsen (endfällig oder tilgungsfrei)' }

// Wortgleich am Darlehen und in der Anleitung
export const LOAN_ESTIMATE_LIMITS =
  'taggenaue Zinsrechnung (sie rechnet jeden Monat mit 30 Tagen), Auszahlung in Teilen, Bereitstellungszinsen, veränderliche Zinsen, Gebühren und Disagio, dazu vierteljährliche oder jährliche Raten'

const day = (iso: string): string => iso.split('-').reverse().join('.')

export const partKey = (p: Pick<LoanPart, 'propertyId' | 'unitId'>): string => `${p.propertyId}/${p.unitId ?? ''}`
// Das Darlehen ganz bei einem Objekt: eine Stufe, ein Teil, ohne Betrag.
export const wholeSplit = (propertyId: string): LoanSplit[] => [{ validFrom: null, parts: [{ propertyId, unitId: null, amountCents: null }] }]
export const isWhole = (s: Pick<LoanSplit, 'parts'>): boolean => s.parts.length === 1 && s.parts[0]?.amountCents === null
export const splitCents = (s: Pick<LoanSplit, 'parts'>): number => s.parts.reduce((a, p) => a + (p.amountCents ?? 0), 0)

// Objekte, die in irgendeiner Stufe beteiligt sind, in der Reihenfolge der Stufen.
export const loanPropertyIds = (loan: Pick<Loan, 'splits'>): string[] => [...new Set(loan.splits.flatMap((s) => s.parts.map((p) => p.propertyId)))]

// Was an einer Aufteilung nicht geht, als Satz, oder `null`. `splits` nach „gültig ab“ sortiert.
export function splitProblem(amountCents: number | null, splits: readonly LoanSplit[]): string | null {
  if (splits.length === 0 || splits.every((s) => s.parts.length === 0)) return 'Zu welchem Objekt gehört das Darlehen? Mindestens ein Objekt muss beteiligt sein.'
  if (splits[0]?.validFrom !== null) return 'Die erste Aufteilung gilt von Anfang an und hat deshalb keinen Tag.'
  const seen = new Set<string>()
  for (const s of splits) {
    const key = s.validFrom ?? ''
    if (seen.has(key)) return s.validFrom === null ? 'Nur die erste Aufteilung gilt von Anfang an. Bitte tragen Sie bei jeder weiteren ein, ab wann sie gilt.' : `Zwei Aufteilungen gelten ab dem ${day(s.validFrom)}. Bitte ändern Sie einen der Tage.`
    seen.add(key)
    const from = s.validFrom === null ? '' : ` (ab ${day(s.validFrom)})`
    if (new Set(s.parts.map(partKey)).size !== s.parts.length) return `Dasselbe Objekt oder dieselbe Wohnung steht zweimal in der Aufteilung${from}. Bitte fassen Sie beide Beträge zusammen.`
    if (s.parts.some((p) => p.amountCents === null)) {
      if (s.parts.length > 1) return `Bei jedem Teil der Aufteilung${from} muss ein Betrag stehen.`
      continue
    }
    if (s.parts.length === 0) continue
    if (amountCents === null) return 'Zum Aufteilen braucht Mietfuchs den Darlehensbetrag. Bitte tragen Sie ihn ein.'
    if (splitCents(s) > amountCents) return `Die Teile ergeben zusammen ${euroText(splitCents(s))}, das Darlehen aber nur ${euroText(amountCents)}${from}. Bitte senken Sie einen Teil um ${euroText(splitCents(s) - amountCents)} oder prüfen Sie den Darlehensbetrag.`
  }
  return null
}

// ---------- Was nach einem Ende noch geschuldet ist; die Laufzeit selbst steht in loanLife.ts ----------

// Die letzte Rate vor dem eingetragenen Ende, aus den Konditionen, 0, wenn unbekannt. Ersatzweise ein Viertel der
// Jahresleistung laut Bank: Ob monatlich oder vierteljährlich gezahlt wird, weiß dann niemand.
function lastRate(loan: Pick<Loan, 'terms'>, endsOn: string, y: LoanYear): number {
  const t = [...loan.terms].sort((a, b) => ((a.validFrom ?? '') < (b.validFrom ?? '') ? -1 : 1)).filter((x) => x.validFrom === null || x.validFrom <= endsOn).at(-1)
  if (t?.repaymentKind === 'bullet') return 0
  if (t?.paymentCents) return t.repaymentKind === 'linear' ? t.paymentCents + Math.round(((y.balanceCents ?? 0) * (t.rateMilli ?? 0)) / 1_200_000) : t.paymentCents
  return y.interestCents === null || y.principalCents === null ? 0 : Math.round((y.interestCents + y.principalCents) / 4)
}
// Was am 31.12. laut Bank wirklich offen blieb. Im Jahr des eingetragenen Endes gilt eine Restschuld bis zu einer Rate als mit
// der letzten Rate beglichen: Sie wird oft erst am ersten Werktag des neuen Jahres gebucht. Unter 1 € ist es ein Rundungsrest.
export function openBalance(loan: Pick<Loan, 'endsOn' | 'terms'>, y: LoanYear): number {
  const cents = y.balanceCents ?? 0
  if (cents < 100) return 0
  return loan.endsOn !== null && loan.endsOn.startsWith(`${y.year}-`) && cents <= lastRate(loan, loan.endsOn, y) ? 0 : cents
}
export const owedFrom = (loan: Pick<Loan, 'endsOn' | 'terms' | 'years'>, year: number): boolean => loan.years.some((y) => y.year >= year && openBalance(loan, y) > 0)

// So lange nach dem eingetragenen Ende gilt eine Ablösung noch als dessen Schlusszahlung, danach bestand die Schuld weiter
export const PAYOFF_GRACE_DAYS = 31
export const paidOffLate = (endsOn: string, payoff: string): boolean =>
  looseDayNumber(payoff) - looseDayNumber(endsOn) > PAYOFF_GRACE_DAYS
// Eine Ablösung bis 31 Tage vor oder nach dem eingetragenen Ende: Beide Einträge sagen dasselbe, das Darlehen war damit zu Ende
export const matchesEnd = (endsOn: string, payoff: string): boolean => !paidOffLate(endsOn, payoff) && !paidOffLate(payoff, endsOn)
