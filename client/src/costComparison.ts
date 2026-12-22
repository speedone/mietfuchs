// Der Vergleich der Kosten je Kostenart mit dem Vorjahr (#1145): eine Rechnung für „Überblick & Vorjahr“ der Kosten und den Bericht
// „Kosten im Überblick und zum Vorjahr“.

import { periodLabel, periodMismatch, periodMonths, type PeriodMismatch } from '../../shared/period.ts'
import { heatingMismatchText, type HeatingMismatch } from '../../shared/heatingPeriod.ts'
import type { BillingPeriod } from './types'

// Ab dieser Abweichung zum Vorjahr gilt eine Kostenart als auffällig.
// Mieter dürfen Belege einsehen - größere Sprünge sollte man erklären können.
export const NOTABLE_CHANGE_PCT = 25

// `mismatch`: Nur diese Kostenart lässt sich nicht vergleichen, weil ihre Heizperioden nicht zusammenpassen (#1174)
export type ComparedCategory = { category: string; currentCents: number; previousCents: number; change: string; notable: boolean; mismatch?: HeatingMismatch }
export type CostComparison = {
  // Ohne Kosten im Jahr gibt es nichts zu vergleichen (#142): Jede Kostenart des Vorjahres stünde sonst mit „−100 %“ da, und das
  // hieße nur, dass noch nichts erfasst ist. `lines` ist dann leer.
  hasCosts: boolean
  hasPrevious: boolean
  lines: ComparedCategory[]
  currentCents: number
  previousCents: number
}

export function changeText(previousCents: number, currentCents: number): string {
  if (previousCents === 0) return currentCents > 0 ? 'neu' : ''
  const pct = ((currentCents - previousCents) / previousCents) * 100
  return `${pct > 0 ? '+' : ''}${pct.toLocaleString('de-DE', { maximumFractionDigits: 0 })} %`
}
// Warum es zwischen zwei Zeiträumen keine Veränderung gibt, als Nebensatz hinter „weil“; `null`: vergleichbar. Ein Satz für alle Berichte.
const monthsText = (p: BillingPeriod): string => { const n = periodMonths(p).length; return `${periodLabel(p)} mit ${n === 1 ? 'einem Monat' : `${n} Monaten`}` }
export function mismatchText(previous: BillingPeriod, current: BillingPeriod): string | null {
  const kind = periodMismatch(previous, current)
  return kind === null ? null : kind === 'length' ? `die Zeiträume verschieden lang sind: ${monthsText(previous)}, ${monthsText(current)}`
    : `die Zeiträume nicht im selben Monat beginnen: ${periodLabel(previous)} und ${periodLabel(current)}`
}
// Dieselbe Aussage, wo die Zeiträume schon danebenstehen (Seite Kosten, Cockpit)
export const mismatchReason = (kind: PeriodMismatch): string => (kind === 'length' ? 'verschieden lang sind' : 'nicht im selben Monat beginnen')
// Beträge ohne Veränderung und ohne Auffälligkeit: für Zeiträume, die sich nicht vergleichen lassen
export const withoutChange = (c: CostComparison): CostComparison => ({ ...c, lines: c.lines.map((l) => ({ ...l, change: '', notable: false })) })
// Nur einzelne Kostenarten ohne Veränderung (`heatingMismatches`, #1174); die Summe hat dann auch keine (`sumChange`)
export const withoutHeatingChange = (c: CostComparison, mismatches: ReadonlyMap<string, HeatingMismatch>): CostComparison => ({
  ...c, lines: c.lines.map((l) => { const mismatch = mismatches.get(l.category); return mismatch === undefined ? l : { ...l, change: '', notable: false, mismatch } }),
})
export const sumChange = (c: CostComparison): string => (c.lines.some((l) => l.mismatch !== undefined) ? '' : changeText(c.previousCents, c.currentCents))
// `sum`: ob daneben eine Summe mit Veränderung stünde (im Bericht, nicht auf der Seite Kosten)
export const heatingMismatchNotes = (c: CostComparison, sum: boolean): string[] =>
  c.lines.flatMap((l) => (l.mismatch === undefined ? [] : [`Keine Veränderung in Prozent bei „${l.category}“${sum ? ' und in der Summe' : ''}, weil ${heatingMismatchText(l.mismatch)}.`]))
// `keep`: der Filter des Berichts. Ob es im Jahr überhaupt Kosten gibt, entscheidet der ganze Bestand.
export function compareCosts(current: ReadonlyMap<string, number>, previous: ReadonlyMap<string, number>, keep: (category: string) => boolean = () => true): CostComparison {
  const hasCosts = current.size > 0
  const names = hasCosts ? [...new Set([...current.keys(), ...previous.keys()])].filter(keep).sort((a, b) => (current.get(b) ?? 0) - (current.get(a) ?? 0)) : []
  const sum = (m: ReadonlyMap<string, number>): number => [...m].reduce((a, [c, cents]) => a + (keep(c) ? cents : 0), 0)
  return {
    hasCosts, hasPrevious: previous.size > 0, currentCents: sum(current), previousCents: sum(previous),
    lines: names.map((category) => {
      const p = previous.get(category) ?? 0
      const k = current.get(category) ?? 0
      return { category, currentCents: k, previousCents: p, change: changeText(p, k), notable: p !== 0 && k !== 0 && Math.abs(k - p) / p * 100 >= NOTABLE_CHANGE_PCT }
    }),
  }
}
