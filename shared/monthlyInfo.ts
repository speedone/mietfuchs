// Monate für die monatliche Verbrauchsinformation (Heizung PR 22): Namen, Grenzen, Spannen. Gemeinsam für
// Server (Hinweistexte) und Oberfläche (Karte, Blatt). Gerechnet wird aus der Zeichenkette ('JJJJ-MM') und
// in UTC, wie überall in Mietfuchs, damit keine Zeitzone einen Tag verschiebt.

import { addMonths, firstDay, lastDay } from './time/month.ts'
import type { MonthlyInfoGap } from './types.ts'

// Warum die Information eines Monats unvollständig ist, für den Hinweis der Abrechnung und die Karte. Keine
// Semikolons: Der Hinweis trennt mehrere Gründe damit.
export const MONTHLY_INFO_GAP_TEXT: Readonly<Record<MonthlyInfoGap, string>> = {
  noReading: 'Zählerstand genau am Monatsende fehlt, auch bei einem ausgefallenen Gerät',
  negative: 'negativer Verbrauch, bitte die Zählerstände prüfen',
  hca: 'Heizkostenverteiler zeigen keine Kilowattstunden, lassen Sie die Information vom Ablesedienst erstellen',
  dhwTemp: 'mittlere Warmwassertemperatur für die Umrechnung in kWh fehlt, eine geschätzte genügt',
  reference: 'Vergleich mit einem Durchschnittsnutzer fehlt',
}

const MONTH_NAMES =['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']

const parts = (month: string): [number, number] => [Number(month.slice(0, 4)), Number(month.slice(5, 7))]

// „November 2025“.
export function monthName(month: string): string {
  const [y, m] = parts(month)
  return `${MONTH_NAMES[m - 1] ?? month} ${y}`
}

// Der Monat `n` Monate danach, aus shared/time; wirft bei einem Text, der kein Monat ist.
export { addMonths }

// Erster und letzter Tag eines Monats.
export function monthBounds(month: string): { from: string; to: string } {
  return { from: firstDay(month), to: lastDay(month) }
}

// Alle Monate, die die Tage von `from` bis `to` (einschließlich) berühren.
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addMonths(m, 1)) out.push(m)
  return out
}

// „Januar bis März 2025, Mai 2025“: aufeinanderfolgende Monate zu einer Spanne, jeder Monat einmal.
export function monthRanges(months: readonly string[]): string {
  const sorted = [...new Set(months)].sort()
  const runs: [string, string][] = []
  for (const m of sorted) {
    const last = runs.at(-1)
    if (last && addMonths(last[1], 1) === m) last[1] = m
    else runs.push([m, m])
  }
  return runs.map(([a, b]) => {
    if (a === b) return monthName(a)
    const [ya, ma] = parts(a)
    return ya === parts(b)[0] ? `${MONTH_NAMES[ma - 1]} bis ${monthName(b)}` : `${monthName(a)} bis ${monthName(b)}`
  }).join(', ')
}
