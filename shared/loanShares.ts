// Anteile an einem Darlehen (#1148, Schritt 3): Zinsen, Tilgung, Restschuld und einzelne Sondertilgungen je Teil. Rein,
// für Karte und Bericht. Eine Tilgung mindert alle Teile im gleichen Verhältnis, deshalb gelten die Eurobeträge der
// Aufteilung (bezogen auf den ursprünglichen Darlehensbetrag) als Verhältnis über die ganze Laufzeit.
//
// - **Der Rest ist selbst ein Teil** (`propertyId: null`), damit die Teile auf den Cent das Ganze ergeben. Restcent mit
//   `largestRemainder`, Schlüssel ist Objekt und Wohnung, nie die Reihenfolge der Eingabe.
// - Gilt im Jahr mehr als eine Aufteilung, zählen Zinsen und Tilgung nach Tagen (Tage mal Teilbetrag, zwischen Auszahlung
//   und Ende). Das ist eine Näherung (`approximate`): Die Bank nennt nur die Summe des Jahres.
// - Restschuld und eine einzelne Zahlung gelten an einem Tag und folgen genau der Aufteilung dieses Tages.
// - Fehlend ist nicht null: Ein fehlender Jahreswert bleibt bei jedem Teil `null`.
import { compareText, largestRemainder } from './apportion.ts'
import { partKey } from './loans.ts'
import { readDay } from './readDay.ts'
import { dayNumber } from './time/day.ts'
import type { Loan, LoanSplit } from './types.ts'

// `propertyId: null` ist der Rest „privat oder nicht zugeordnet“.
export type LoanShareKey = { propertyId: string | null; unitId: string | null }
export type LoanDayShares = (LoanShareKey & { cents: number })[]
export type LoanYearShare = LoanShareKey & { interestCents: number | null; principalCents: number | null; balanceCents: number | null }
export type LoanYearShares = { year: number; approximate: boolean; parts: LoanYearShare[] }

type Weighted = LoanShareKey & { key: string; weight: number }
type LoanBase = Pick<Loan, 'amountCents' | 'splits' | 'paidOutOn' | 'endsOn'>

// Kommt vor jeder Kennung: Der Rest bekommt bei gleichem Nachkommateil den Rest-Cent zuerst.
const REST_KEY = ''

// Ein Tag, den es nicht gibt (#1398), zählt überall hier wie nicht angegeben: Eine Aufteilung ab einem solchen Tag gilt nicht,
// eine Auszahlung oder ein Ende begrenzt nichts. Die Karte des Darlehens nennt ihn (`unreadableLoanDay`).
const readable = (splits: readonly LoanSplit[]): LoanSplit[] => splits.flatMap((s) => {
  const validFrom = s.validFrom === null ? null : readDay(s.validFrom)
  return validFrom === s.validFrom ? [s] : validFrom === null ? [] : [{ ...s, validFrom }]
})
const sorted = (splits: readonly LoanSplit[]): LoanSplit[] => readable(splits).sort((a, b) => compareText(a.validFrom ?? '', b.validFrom ?? ''))

// Die Aufteilung, die an einem Tag gilt.
export function splitAt(splits: readonly LoanSplit[], day: string): LoanSplit | null {
  return sorted(splits).filter((s) => s.validFrom === null || s.validFrom <= day).at(-1) ?? null
}

// Die Teile einer Stufe mit ihrem Gewicht, der Rest eingeschlossen. Ein Teil ohne Betrag ist das ganze Darlehen.
function weights(loan: LoanBase, split: LoanSplit | null): Weighted[] {
  const whole = loan.amountCents ?? 1
  const parts = (split?.parts ?? []).map((p): Weighted => ({ propertyId: p.propertyId, unitId: p.unitId, key: partKey(p), weight: p.amountCents ?? whole }))
  const rest = whole - parts.reduce((a, p) => a + p.weight, 0)
  return rest > 0 || parts.length === 0 ? [...parts, { propertyId: null, unitId: null, key: REST_KEY, weight: Math.max(rest, 1) }] : parts
}

function merge(lists: { parts: Weighted[]; factor: number }[]): Weighted[] {
  const out = new Map<string, Weighted>()
  for (const { parts, factor } of lists) {
    for (const p of parts) {
      const there = out.get(p.key)
      if (there) there.weight += p.weight * factor
      else out.set(p.key, { ...p, weight: p.weight * factor })
    }
  }
  return [...out.values()].sort((a, b) => compareText(a.key, b.key))
}

function apportion(cents: number, parts: Weighted[]): number[] {
  const total = parts.reduce((a, p) => a + p.weight, 0)
  return largestRemainder(cents, parts.map((p) => (cents * p.weight) / total), parts.map((p) => p.key))
}

// Ein Betrag, der an einem Tag anfällt (Sondertilgung, Tilgungszuschuss, Restschuld), je Teil.
export function sharesOnDay(loan: LoanBase, day: string, cents: number): LoanDayShares {
  const parts = merge([{ parts: weights(loan, splitAt(loan.splits, day)), factor: 1 }])
  const amounts = apportion(cents, parts)
  return parts.map((p, i) => ({ propertyId: p.propertyId, unitId: p.unitId, cents: amounts[i] as number }))
}

// Die Aufteilungen eines Jahres mit ihren Tagen: von der Auszahlung bis zum Ende des Darlehens. Liegt das Jahr ganz
// außerhalb (Bereitstellungszinsen vor der Auszahlung, letzter Auszug danach), zählt das ganze Jahr.
function stagesOfYear(loan: LoanBase, year: number): { split: LoanSplit | null; days: number }[] {
  const first = `${year}-01-01`
  const last = `${year}-12-31`
  const [paidOutOn, endsOn] = [readDay(loan.paidOutOn), readDay(loan.endsOn)]
  let from = paidOutOn !== null && paidOutOn > first ? paidOutOn : first
  let to = endsOn !== null && endsOn < last ? endsOn : last
  if (from > to) { from = first; to = last }
  const starts = [from, ...sorted(loan.splits).flatMap((s) => (s.validFrom !== null && s.validFrom > from && s.validFrom <= to ? [s.validFrom] : []))]
  return starts.map((start, i) => {
    const next = starts[i + 1]
    return { split: splitAt(loan.splits, start), days: (next === undefined ? dayNumber(to) + 1 : dayNumber(next)) - dayNumber(start) }
  })
}

const sameWeights = (a: Weighted[], b: Weighted[]): boolean => {
  const text = (list: Weighted[]) => JSON.stringify([...list].sort((x, y) => compareText(x.key, y.key)).map((p) => [p.key, p.weight]))
  return text(a) === text(b)
}

// Die Jahreswerte der Bank je Teil. `null`, wenn für das Jahr nichts eingetragen ist.
export function loanYearShares(loan: LoanBase & Pick<Loan, 'years'>, year: number): LoanYearShares | null {
  const values = loan.years.find((y) => y.year === year)
  if (!values) return null
  const stages = stagesOfYear(loan, year).map((s) => ({ parts: weights(loan, s.split), factor: s.days }))
  const approximate = stages.some((s) => !sameWeights(s.parts, (stages[0] as { parts: Weighted[] }).parts))
  const flow = merge(stages)
  const interest = values.interestCents === null ? null : apportion(values.interestCents, flow)
  const principal = values.principalCents === null ? null : apportion(values.principalCents, flow)
  const balance = values.balanceCents === null ? null : new Map(sharesOnDay(loan, `${year}-12-31`, values.balanceCents).map((s) => [keyOf(s), s]))
  const keys = new Map<string, LoanShareKey>(flow.map((p) => [p.key, { propertyId: p.propertyId, unitId: p.unitId }]))
  // Eine Aufteilung, die erst nach dem Ende des Darlehens beginnt, kommt nur in der Restschuld vor.
  for (const [k, s] of balance ?? []) if (!keys.has(k)) keys.set(k, { propertyId: s.propertyId, unitId: s.unitId })
  const index = new Map(flow.map((p, i) => [p.key, i]))
  const parts = [...keys].sort(([a], [b]) => compareText(a, b)).map(([k, p]): LoanYearShare => {
    const i = index.get(k)
    const at = (list: number[] | null): number | null => (list === null ? null : i === undefined ? 0 : (list[i] as number))
    return { ...p, interestCents: at(interest), principalCents: at(principal), balanceCents: balance === null ? null : balance.get(k)?.cents ?? 0 }
  })
  // Als Näherung gilt nur, was nach Tagen geteilt ist; die Restschuld ist es nie.
  return { year, approximate: approximate && (interest !== null || principal !== null), parts }
}
const keyOf = (s: LoanShareKey): string => (s.propertyId === null ? REST_KEY : partKey({ propertyId: s.propertyId, unitId: s.unitId }))

// Der Anteil eines Objekts, seine Wohnungen zusammengezählt; 0, wenn es an diesem Tag nicht beteiligt ist.
export const propertyCents = (shares: readonly (LoanShareKey & { cents: number })[], propertyId: string): number =>
  shares.reduce((a, s) => a + (s.propertyId === propertyId ? s.cents : 0), 0)

// Die letzte Restschuld laut Bank: das jüngste Jahr mit einer Angabe, dazu der Anteil je Teil am 31.12.
export function lastBalance(loan: LoanBase & Pick<Loan, 'years'>): { year: number; cents: number; shares: LoanDayShares } | null {
  const y = [...loan.years].sort((a, b) => b.year - a.year).find((x) => x.balanceCents !== null)
  return y ? { year: y.year, cents: y.balanceCents as number, shares: sharesOnDay(loan, `${y.year}-12-31`, y.balanceCents as number) } : null
}

// Die Objekte, auf die im Jahr ein Teil entfällt.
export const loanPropertiesOfYear = (loan: LoanBase, year: number): Set<string> =>
  new Set(stagesOfYear(loan, year).flatMap((s) => (s.split?.parts ?? []).map((p) => p.propertyId)))
