// Darlehen (#1148, Schritt 3): Längen, Beschriftungen und die Prüfung der Aufteilung, für Formular und Server dieselbe.
// Ein Darlehen gehört keinem Objekt. Seine Aufteilung sagt je Stufe „gültig ab“, wie viel Euro des Darlehensbetrags auf
// welches Objekt oder welche Wohnung entfallen; der Rest ist „privat oder nicht zugeordnet“ und wird gerechnet, nie
// gespeichert. Gerechnet wird in loanShares.ts. **Steuerübersicht, Abrechnung und Mietkonto lesen kein Darlehen**
// (Wächter in server/test/darlehen-waechter.test.ts).
import { euroText } from './exportNames.ts'
import type { FinancingDecision, Loan, LoanPart, LoanRepaymentKind, LoanSplit, LoanTermKind } from './types.ts'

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
export const LOAN_TERM_KIND_LABELS: Record<LoanTermKind, string> = { annuity: 'gleichbleibende Rate', linear: 'feste Tilgung', bullet: 'endfällig' }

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

// ---------- Laufzeit und Zinsbindung (Schritt 6) ----------

const owedFrom = (loan: Pick<Loan, 'years'>, year: number): boolean => loan.years.some((y) => y.year >= year && (y.balanceCents ?? 0) > 0)
// Der Tag, an dem das Darlehen ganz abgelöst war, `null` ohne eine solche Ablösung. Bei mehreren zählt die letzte. Steht für
// das Jahr der Ablösung oder danach noch eine Restschuld, wurde nur ein Teil abgelöst.
export const paidOffOn = (loan: Pick<Loan, 'years' | 'repayments'>): string | null =>
  loan.repayments.filter((r) => r.kind === 'payoff' && !owedFrom(loan, Number(r.date.slice(0, 4)))).map((r) => r.date).sort().at(-1) ?? null

// Der Tag, an dem das Darlehen endet oder geendet hat, `null` ohne Anhalt: das eingetragene Ende, eine Ablösung oder eine
// Restschuld von null am 31.12., was zuerst kommt. Steht danach noch eine Restschuld, war es damit nicht zu Ende. Eine Null
// vor der Auszahlung (Bereitstellungszinsen) ist kein Ende.
export function loanEnd(loan: Pick<Loan, 'paidOutOn' | 'endsOn' | 'years' | 'repayments'>): string | null {
  const payoff = paidOffOn(loan)
  const ends = [
    ...(loan.endsOn === null ? [] : [loan.endsOn]),
    ...(payoff === null ? [] : [payoff]),
    ...loan.years.filter((y) => y.balanceCents === 0 && !owedFrom(loan, y.year)).map((y) => `${y.year}-12-31`).filter((d) => loan.paidOutOn === null || loan.paidOutOn <= d),
  ]
  return ends.sort()[0] ?? null
}

// Ob es das Darlehen in diesem Jahr gab, und sei es nur einen Tag.
export function loanExistedIn(loan: Pick<Loan, 'paidOutOn' | 'endsOn' | 'years' | 'repayments'>, year: number): boolean {
  const end = loanEnd(loan)
  return (loan.paidOutOn === null || loan.paidOutOn <= `${year}-12-31`) && (end === null || end >= `${year}-01-01`)
}

// Das Ende der Zinsbindung, nach dem noch etwas zu regeln ist: das der jüngsten Stufe mit einer Angabe. `null`, wenn das
// Darlehen bis dahin endet oder schon eine Stufe danach eingetragen ist (die Anschlussfinanzierung steht dann fest).
export function openFixedRateEnd(loan: Pick<Loan, 'paidOutOn' | 'endsOn' | 'years' | 'repayments' | 'terms'>): string | null {
  const at = loan.terms.reduce((last, t, i) => (t.fixedUntil === null ? last : i), -1)
  const fixedUntil = loan.terms[at]?.fixedUntil ?? null
  if (fixedUntil === null) return null
  const end = loanEnd(loan)
  if (end !== null && end <= fixedUntil) return null
  return loan.terms.slice(at + 1).some((t) => t.validFrom !== null && t.validFrom >= fixedUntil) ? null : fixedUntil
}
