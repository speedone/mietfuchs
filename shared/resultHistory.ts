// Auswertung „Ergebnisse der Abrechnungen über die Jahre“ (#1109, Seite „Auswertungen“): je Objekt, Mietverhältnis und
// Abrechnungszeitraum das Ergebnis, Betriebs- und Heizkosten getrennt, je Zeitraum die Summen und welcher Anteil der Kosten
// durch Vorauszahlungen gedeckt war. Gerechnet wird nichts Neues: Jede Zahl stammt aus der Übersicht „Ergebnis je Mieter“
// desselben Zeitraums (server/src/resultHistory.ts). Hier stehen die Form der Antwort und was Route, Seitenfenster und CSV
// gleich nennen müssen.
import type { OverviewKind, OverviewReasonCode, OverviewSettledRow, OverviewSplitSums, OverviewState } from './tenantOverview.ts'

// Eine Zeile der Übersicht „Ergebnis je Mieter“ für dieses Mietverhältnis: die Betriebskostenabrechnung oder eine getrennte
// Heizkostenabrechnung. Die Beträge sind die der Zeile, unverändert (positiv Guthaben, negativ Nachzahlung).
export type ResultHistoryEntry = {
  kind: OverviewKind
  plantName: string | null
  periodLabel: string
  state: OverviewState
  caveat: OverviewSettledRow['caveat']
  costsCents: number
  prepaymentCents: number
  balanceCents: number
}

// Ein Mietverhältnis in einem Zeitraum. `null` statt einer Zelle: In diesem Zeitraum steht es nicht in der Übersicht.
// Die Summen zählen nur Zeilen mit Ergebnis (wie die Summen der Übersicht): ohne eine `null`.
export type ResultHistoryCell = {
  entries: ResultHistoryEntry[]
  // Ohne Abrechnung (Pauschale, Inklusivmiete, Nutzungswechsel), wie die Übersicht es nennt; sonst `null`.
  unsettled: { reasonCode: OverviewReasonCode; reason: string } | null
  operatingCents: number | null
  heatingCents: number | null
  balanceCents: number | null
  costsCents: number | null
  prepaymentCents: number | null
  // Die monatliche Vorauszahlung (Betriebs- und Heizkosten zusammen) laut Staffel im letzten Monat dieses Zeitraums des
  // Mieters; `null` ohne Staffel oder ohne Mietverhältnis in den Stammdaten.
  monthlyPrepaymentCents: number | null
  // Die Nachzahlung ist größer als eine monatliche Vorauszahlung.
  aboveMonthly: boolean
}

// Mehrere Zeiträume in Folge mit einer Nachzahlung über einer monatlichen Vorauszahlung (die jüngste solche Folge).
export type ResultHistoryNotice = { fromKey: string; toKey: string; labels: string[] }

export type ResultHistoryTenant = {
  tenancyId: string
  tenantName: string
  unitName: string
  // Je Zeitraum in `periods` eine Zelle
  cells: (ResultHistoryCell | null)[]
  notice: ResultHistoryNotice | null
}

// `provisional`: nicht abgeschlossen, das Ergebnis kann sich noch ändern („vorläufig“); `running`: der Zeitraum läuft noch.
export type ResultHistoryPeriod = {
  key: string
  label: string
  from: string
  to: string
  state: OverviewState
  provisional: boolean
  running: boolean
  // Die Summen der Übersicht dieses Zeitraums, unverändert
  sums: OverviewSplitSums
  // Anteil der Kosten, den die Vorauszahlungen deckten, in Zehntelprozent (über 1000: mehr gezahlt als gekostet); `null`
  // ohne Kosten mit Ergebnis.
  coverageTenths: number | null
  // Was sich nicht lesen oder rechnen ließ, je ein Satz (wie in der Übersicht)
  problems: string[]
}

export type ResultHistoryReport = {
  propertyId: string
  propertyName: string
  today: string
  periods: ResultHistoryPeriod[]
  tenants: ResultHistoryTenant[]
}

// Der Stand eines Zeitraums in einem Wort, in Ansicht und CSV gleich (die Wörter der Übersicht für versendet und abgeschlossen)
export function periodStand(p: Pick<ResultHistoryPeriod, 'state' | 'provisional' | 'running'>): string {
  if (p.running) return 'läuft noch'
  if (p.provisional) return 'vorläufig'
  return p.state.kind === 'sent' ? 'versendet' : 'abgeschlossen'
}

export const coverageOf = (prepaymentCents: number, costsCents: number): number | null =>
  costsCents > 0 ? Math.round((prepaymentCents * 1000) / costsCents) : null

export const coverageText = (tenths: number | null): string =>
  tenths === null ? '' : `${(tenths / 10).toFixed(1).replace('.', ',')} %`

export const RESULT_HISTORY_TITLE = 'Ergebnisse der Abrechnungen über die Jahre'

// Der Hinweis zu mehreren Nachzahlungen in Folge: Tatsache und Norm, kein Rat.
export const ADJUST_NORM_TEXT =
  'Nach einer Abrechnung kann jede Vertragspartei die Vorauszahlung durch Erklärung in Textform auf eine angemessene Höhe anpassen (§ 560 Abs. 4 BGB).'
export const noticeText = (n: ResultHistoryNotice): string =>
  `Nachzahlung über einer monatlichen Vorauszahlung in ${n.labels.length} Abrechnungen in Folge (${n.labels.join(', ')}). ${ADJUST_NORM_TEXT}`

export const RESULT_HISTORY_CSV_HEADER =
  'Zeitraum;Zeitraum von;Zeitraum bis;Stand;Mietverhältnis-Kennung;Mieter;Wohnung;Kosten (EUR);Vorauszahlungen (EUR);Ergebnis Betriebskosten (EUR);Ergebnis Heizkosten (EUR);Ergebnis (EUR);Vorauszahlung je Monat (EUR);Deckung durch Vorauszahlungen (%);Hinweis'

export function resultHistoryFilename(propertyName: string): string {
  const part = propertyName.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '')
  return `ergebnisse-ueber-die-jahre-${part || 'objekt'}.csv`
}
