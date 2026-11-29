// Die Übersicht „Ergebnis je Mieter“ (#773): je Mietverhältnis das Ergebnis der Abrechnung und die Vorauszahlung, die der
// Brief ankündigt, für ein Objekt oder alle Objekte. **Sie rechnet nichts**: Kosten, Vorauszahlungen und Ergebnis stehen
// schon in der Abrechnung (bei einer abgeschlossenen im eingefrorenen Stand), die neue Vorauszahlung im Anschreiben. Hier
// wird nur zusammengestellt und summiert, damit Seite, Druck und Datei dieselben Zahlen zeigen. Reine Funktionen ohne
// Uhr und ohne Datenzugriff; der Server liefert das Ergebnis, die Oberfläche formuliert (`resultText` der Seite
// Abrechnung, nie das Vorzeichen), und die Datei baut server/src/tenantOverview.ts.
import type { NotSettled, Statement, StatementLetter } from './types.ts'
import { chooseLetterBlocks } from './letter.ts'
import { notSettledReason } from './notSettledReason.ts'
import { secondPrepaymentLabel } from './heatingModel.ts'

// Entwurf, abgeschlossen oder versendet: der Stand der Abrechnung eines Objekts.
export type OverviewState = { kind: 'draft' } | { kind: 'closed'; closedAt: string } | { kind: 'sent'; closedAt: string; sentAt: string }

// `announced`: der Brief kündigt eine neue Vorauszahlung an; `none`: es gibt ein Anschreiben, es kündigt nichts an (keine
// Anpassung gewählt oder der Betrag gilt schon); `noLetter`: kein Anschreiben (vor #415 abgeschlossen).
export type OverviewAdjustment = 'announced' | 'none' | 'noLetter'

export type OverviewSettledRow = {
  settled: true
  tenancyId: string
  tenantName: string
  unitName: string
  // Der Zeitraum der Abrechnung dieses Mieters (bei Ein- oder Auszug kürzer als der des Objekts).
  periodFrom: string
  periodTo: string
  costsCents: number
  prepaymentCents: number
  // Wie in der Abrechnung: positiv ist ein Guthaben, negativ eine Nachzahlung.
  balanceCents: number
  adjustment: OverviewAdjustment
  // Die monatliche Vorauszahlung bisher (aus dem „bisher“ des Briefs, `null`, wo er sie nicht nennt) und neu laut Brief.
  beforeMonthlyCents: number | null
  newMonthlyCents: number | null
  // `new - before`, nur wenn beides bekannt ist.
  changeMonthlyCents: number | null
  // Der Monat (`JJJJ-MM`), ab dem die neue Vorauszahlung gilt.
  fromMonth: string | null
  // Bei zwei Staffeln (Heizung und übrige Nebenkosten): der neue Teil der Heizung, so benannt, wie die Abrechnung ihn nennt
  // (`secondPrepaymentLabel`), und der Satz des Briefs mit beiden Teilen.
  heatingNewCents: number | null
  heatingLabel: string | null
  splitText: string | null
}
export type OverviewUnsettledRow = { settled: false; tenancyId: string; tenantName: string; unitName: string; reason: string }
export type OverviewRow = OverviewSettledRow | OverviewUnsettledRow

export type OverviewSums = { count: number; costsCents: number; prepaymentCents: number; creditCents: number; backPaymentCents: number; balanceCents: number }

export type OverviewPart = {
  propertyId: string
  propertyName: string
  // `null`: Im Jahr beginnt für dieses Objekt kein Abrechnungszeitraum.
  period: { key: string; from: string; to: string; label: string } | null
  state: OverviewState
  rows: OverviewRow[]
  sums: OverviewSums
}

export type SettlementOverview = {
  scope: 'property' | 'all'
  // Das Abrechnungsjahr: das Jahr, in dem der Zeitraum beginnt.
  year: number
  parts: OverviewPart[]
  sums: OverviewSums
}

// „1.234,56 €“ (so schreibt `euro` den Betrag ins Anschreiben, mit geschütztem Leerzeichen) zurück in Cent; `null`, was kein
// Betrag ist. Das Anschreiben friert nur den Text ein, und das „bisher“ steht nur dort.
export function centsOfEuroText(text: string): number | null {
  const m = /^(-)?(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})\s*€$/.exec(text.replace(/[\s  ]+/g, ' ').trim())
  if (!m) return null
  const cents = Number((m[2] ?? '').replace(/\./g, '')) * 100 + Number(m[3])
  return m[1] ? -cents : cents
}

type StatementFields = Pick<Statement, 'tenancyId' | 'tenantName' | 'unitName' | 'periodStart' | 'periodEnd' | 'totalShareCents' | 'prepaymentCents' | 'balanceCents'>
type LetterFields = Pick<StatementLetter, 'adjustment' | 'texts' | 'values'> & Partial<Pick<StatementLetter, 'ended'>>

// Kündigt der Brief eine neue Vorauszahlung an? Wie die Seite Abrechnung (`announcedAdjustment`): nur, wenn der Baustein
// gedruckt wird.
const announces = (letter: LetterFields, balanceCents: number): boolean =>
  letter.adjustment.newCents !== null && chooseLetterBlocks({ ...letter, ended: letter.ended }, balanceCents, 0).some((b) => b === 'adjustSuggestion' || b === 'adjustCustom')

export function settledRow(st: StatementFields, letter: LetterFields | undefined): OverviewSettledRow {
  const base = { settled: true as const, tenancyId: st.tenancyId, tenantName: st.tenantName, unitName: st.unitName, periodFrom: st.periodStart, periodTo: st.periodEnd, costsCents: st.totalShareCents, prepaymentCents: st.prepaymentCents, balanceCents: st.balanceCents }
  const none = { beforeMonthlyCents: null, newMonthlyCents: null, changeMonthlyCents: null, fromMonth: null, heatingNewCents: null, heatingLabel: null, splitText: null }
  if (!letter) return { ...base, adjustment: 'noLetter', ...none }
  const beforeText = letter.values.VorauszahlungBisher ?? ''
  const before = beforeText === '' ? null : centsOfEuroText(beforeText)
  if (!announces(letter, st.balanceCents)) return { ...base, adjustment: 'none', ...none, beforeMonthlyCents: before }
  const cents = letter.adjustment.newCents ?? 0
  const heating = letter.adjustment.heatingCents ?? null
  const split = (letter.values.Aufteilung ?? '').trim()
  return {
    ...base, adjustment: 'announced', beforeMonthlyCents: before, newMonthlyCents: cents, changeMonthlyCents: before === null ? null : cents - before,
    fromMonth: letter.adjustment.from ?? null,
    heatingNewCents: heating, heatingLabel: heating === null ? null : secondPrepaymentLabel(letter.adjustment.coversWater, 'short'), splitText: heating === null || split === '' ? null : split,
  }
}

export const emptySums = (): OverviewSums => ({ count: 0, costsCents: 0, prepaymentCents: 0, creditCents: 0, backPaymentCents: 0, balanceCents: 0 })

export function sumsOf(rows: readonly OverviewRow[]): OverviewSums {
  const sums = emptySums()
  for (const r of rows) {
    if (!r.settled) continue
    sums.count += 1
    sums.costsCents += r.costsCents
    sums.prepaymentCents += r.prepaymentCents
    sums.creditCents += Math.max(r.balanceCents, 0)
    sums.backPaymentCents += Math.max(-r.balanceCents, 0)
    sums.balanceCents += r.balanceCents
  }
  return sums
}

export function addSums(a: OverviewSums, b: OverviewSums): OverviewSums {
  return {
    count: a.count + b.count, costsCents: a.costsCents + b.costsCents, prepaymentCents: a.prepaymentCents + b.prepaymentCents,
    creditCents: a.creditCents + b.creditCents, backPaymentCents: a.backPaymentCents + b.backPaymentCents, balanceCents: a.balanceCents + b.balanceCents,
  }
}

// Die Zeilen eines Objekts in der Reihenfolge der Seite Abrechnung: erst die Abrechnungen, dann die Mietverhältnisse ohne.
export function overviewRows(settlement: { statements: readonly StatementFields[]; letters?: Record<string, LetterFields> | undefined; notSettled?: readonly Pick<NotSettled, 'tenancyId' | 'tenantName' | 'unitName' | 'costModel' | 'heatingModel' | 'usageConflict'>[] | undefined }): OverviewRow[] {
  return [
    ...settlement.statements.map((st) => settledRow(st, settlement.letters?.[st.tenancyId])),
    ...(settlement.notSettled ?? []).map((n): OverviewRow => ({ settled: false, tenancyId: n.tenancyId, tenantName: n.tenantName, unitName: n.unitName, reason: notSettledReason(n) })),
  ]
}

export function overviewPart(
  property: { id: string; name: string }, period: OverviewPart['period'], state: OverviewState, rows: OverviewRow[],
): OverviewPart {
  return { propertyId: property.id, propertyName: property.name, period, state, rows, sums: sumsOf(rows) }
}

export function overviewOf(scope: SettlementOverview['scope'], year: number, parts: OverviewPart[]): SettlementOverview {
  return { scope, year, parts, sums: parts.reduce((sum, p) => addSums(sum, p.sums), emptySums()) }
}
