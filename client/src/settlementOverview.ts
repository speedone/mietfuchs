// Die Ordnung der Seite Abrechnung (drei Zonen): was „Zu prüfen“ zeigt, die Tabelle je Mieter der Übersicht und das
// Blättern in der Vorschau eines Mieters. Reine Funktionen ohne DOM; die Seite rendert nur.
import { chargeOf } from '../../shared/vat.ts'
import { fmtDate, fmtEuro } from './api'
import type { NotSettled, Notice, Settlement, Statement, StatementLetter } from './types'
import { chooseLetterBlocks, endsBefore } from '../../shared/letter.ts'
import { monthName } from '../../shared/monthlyInfo.ts'
import { withheldNote } from '../../shared/adjustRules.ts'
import { secondPrepaymentLabel } from '../../shared/heatingModel.ts'
import { isAction, PROTECTED, sentences } from '../../shared/noticeText.ts'
import { notSettledReason } from '../../shared/notSettledReason.ts'
import { undistributedItems, type Undistributed } from './undistributed'
import type { SettlementTotals } from '../../shared/settlementTotals.ts'

export type CheckList = { errors: Notice[]; warnings: Notice[]; hints: Notice[]; quiet: Notice[] }

// Ein stiller Hinweis: keiner seiner Sätze trägt einen Betrag, eine Prozentzahl, ein Datum, eine Kürzung oder eine
// Aufforderung. Erkannt wie in noticeText.ts (`PROTECTED`, `isAction`), keine zweite Regel.
// #1014: Ein gegliederter Hinweis ist still, wenn er nichts zu tun hat und kein Satz eine Zahl oder Kürzung trägt; ob ein
// Satz auffordert, sagt dann sein Teil und nicht `isAction`.
export function isQuietHint(n: Notice): boolean {
  if (n.level !== 'hint' && n.level !== 'info') return false
  if (n.finding) return !n.todo && sentences(n.text).every((s) => !PROTECTED.test(s))
  return sentences(n.text).every((s) => !PROTECTED.test(s) && !isAction(s))
}

// Fehler, Warnungen und Hinweise mit Betrag, Kürzung oder Aufforderung stehen offen wie im Baustein Notice (eingeklappt
// nur „Mehr dazu“); nur stille Hinweise und Auskünfte werden in einer Zeile zusammengefasst (Durchsicht M1). Die
// Reihenfolge innerhalb einer Stufe bleibt die der Berechnung.
export function checkList(notices: readonly Notice[]): CheckList {
  const hints = notices.filter((n) => n.level === 'hint' || n.level === 'info')
  return {
    errors: notices.filter((n) => n.level === 'error'),
    warnings: notices.filter((n) => n.level === 'warning'),
    hints: hints.filter((n) => !isQuietHint(n)),
    quiet: hints.filter(isQuietHint),
  }
}

// Wo die Prüfungen auf der Seite stehen (#765): Fehler, Warnungen und die Abweichung eines abgeschlossenen Jahres oben in
// „Zu prüfen“, die Hinweise (auch die stillen) unter der Übersicht in „Hinweise“. Ein Sprung „Zu prüfen“ von außen geht
// nach oben, gibt es dort nichts, zu den Hinweisen. `quietDeviation`: ein Cent aus dem Runden (#1373), nur ein Hinweis.
export function checkZones(checks: CheckList, deviation: boolean, quietDeviation = false): { top: boolean; bottom: boolean; jump: 'top' | 'bottom' | null } {
  const top = deviation || checks.errors.length + checks.warnings.length > 0
  const bottom = quietDeviation || checks.hints.length + checks.quiet.length > 0
  return { top, bottom, jump: top ? 'top' : bottom ? 'bottom' : null }
}

const HEADLINE_MAX = 120

// Der Kopf einer Zeile: der Titel, ohne ihn (abgeschlossen vor #112) der erste Satz des Textes, gekürzt.
export function noticeHeadline(n: Notice): string {
  if (n.title) return n.title
  const first = (sentences(n.text)[0] ?? n.text).trim()
  return first.length > HEADLINE_MAX ? `${first.slice(0, HEADLINE_MAX).trimEnd()}…` : first
}

// „3 Hinweise (A, B, C, …)“: die Zahl und die Titel, jeder einmal, höchstens drei.
export function hintSummary(hints: readonly Notice[]): string {
  const titles = [...new Set(hints.map(noticeHeadline))]
  const shown = titles.slice(0, 3).join(', ') + (titles.length > 3 ? ', …' : '')
  return `${hints.length} ${hints.length === 1 ? 'Hinweis' : 'Hinweise'} (${shown})`
}

// Das Ergebnis in Worten, wie die Aufstellung es nennt (negativ heißt Nachzahlung).
export function resultText(balanceCents: number): string {
  if (balanceCents < 0) return `Nachzahlung ${fmtEuro(-balanceCents)}`
  if (balanceCents > 0) return `Guthaben ${fmtEuro(balanceCents)}`
  return 'ausgeglichen'
}

// #760 Punkt 1: Nimmt ein Fehler Kosten aus der Verteilung (undistributed.ts), ist das Ergebnis jedes Mieters
// unvollständig: Wer die Kosten trüge, weiß Mietfuchs erst, wenn sie verteilt sind. Die Zeile sagt es statt eines nackten
// „Guthaben“ und nennt den vorläufigen Saldo darunter.
export function tenantResult(balanceCents: number, u: Undistributed | null): { main: string; note: string | null } {
  if (!u) return { main: resultText(balanceCents), note: null }
  return { main: 'unvollständig', note: `${fmtEuro(u.cents)} nicht verteilt${undistributedItems(u)}; vorläufig ${resultText(balanceCents)}` }
}

export type TenantRow =
  | { settled: true; tenancyId: string; tenantName: string; unitName: string; period: string; days: number; costsCents: number; prepaymentCents: number; balanceCents: number }
  | { settled: false; tenancyId: string; tenantName: string; unitName: string; reason: string }

// Eine Zeile je Mieter: erst die Abrechnungen in ihrer Reihenfolge, dann die Mietverhältnisse ohne Abrechnung
// (Pauschale, Inklusivmiete, Nutzungswechsel) mit ihrem Grund.
export function tenantRows(data: Pick<Settlement, 'statements'> & { notSettled?: NotSettled[] }): TenantRow[] {
  return [
    ...data.statements.map((s): TenantRow => ({
      settled: true,
      tenancyId: s.tenancyId,
      tenantName: s.tenantName,
      unitName: s.unitName,
      period: `${fmtDate(s.periodStart)} – ${fmtDate(s.periodEnd)}`,
      days: s.days,
      // #316 (S1-6b): bei einem Mieter mit Umsatzsteuer samt Steuer (`charge.costsCents`), sonst wie bisher.
      costsCents: chargeOf(s).costsCents,
      prepaymentCents: s.prepaymentCents,
      balanceCents: s.balanceCents,
    })),
    ...(data.notSettled ?? []).map((n): TenantRow => ({ settled: false, tenancyId: n.tenancyId, tenantName: n.tenantName, unitName: n.unitName, reason: notSettledReason(n) })),
  ]
}

// Was der Brief eines Mieters an neuer Vorauszahlung ankündigt (§ 560 Abs. 4 BGB), als Zeile der Übersicht vor dem
// Abschluss (Systemprüfung: Die Vorgabe kündigt den Vorschlag an, und die Seite sagte es erst im Brief selbst). Nur, wenn
// der Baustein gedruckt wird (`chooseLetterBlocks`). Ohne „bisher“: Der Brief nennt es in der Vorgabe nicht; die Übersicht
// „Ergebnis je Mieter“ zeigt es (`adjustment.beforeCents`, dieselbe Zahl wie `{VorauszahlungBisher}`, #762).
// #760 (Durchsicht A3): Ist der Brief vorläufig (`undistributed`), kündigt er keine Anpassung an, und die Zeile schweigt.
export function announcedAdjustment(letter: Pick<StatementLetter, 'adjustment' | 'texts'> | null | undefined, balanceCents: number, undistributed: Undistributed | null = null): string | null {
  const cents = letter?.adjustment.newCents ?? null
  if (!letter || undistributed || cents === null || !chooseLetterBlocks(letter, balanceCents, 0).some((b) => b === 'adjustSuggestion' || b === 'adjustCustom')) return null
  const from = letter.adjustment.from
  // #704: bei zwei Staffeln mit dem Teil für Heizung und Warmwasser
  const heating = letter.adjustment.heatingCents ?? null
  // #316 (S1-6b): netto geführte Staffel, der Brief kündigt „zuzüglich Umsatzsteuer“ an
  const net = letter.adjustment.basis === 'net' ? ' zuzüglich Umsatzsteuer' : ''
  return `Brief kündigt an: Vorauszahlung ${fmtEuro(cents)}${net}${from ? ` ab ${monthName(from)}` : ''}${heating === null ? '' : `, davon ${secondPrepaymentLabel(letter.adjustment.coversWater, 'short')} ${fmtEuro(heating)}`}`
}
// Durchsicht (S1): Der gewählte Betrag (Vorschlag oder eigener, `chosenCents`) gilt schon (`currentPrepaymentAt`), der Brief
// lässt den Satz deshalb weg. Die Übersicht sagt es, statt gar nichts zu zeigen.
export function alreadyAppliesNote(letter: Pick<StatementLetter, 'adjustment'> | null | undefined, chosenCents: number | null, currentCents: number | null, undistributed: Undistributed | null = null): string | null {
  if (!letter || undistributed || letter.adjustment.mode === 'none' || letter.adjustment.newCents !== null) return null
  if (chosenCents === null || currentCents === null || chosenCents !== currentCents) return null
  return `Brief kündigt keine Anpassung an: ${fmtEuro(currentCents)} gelten schon`
}
// #947, Durchsicht S1: Die Vorgabe der Vorlage hält den Vorschlag zurück; der Grund steht am Brief (`adjustment.withheld`),
// entschieden vom Server. Vorläufig (#760) kündigt der Brief ohnehin nichts an.
export function withheldLetterNote(letter: Pick<StatementLetter, 'adjustment'> | null | undefined, undistributed: Undistributed | null = null): string | null {
  const w = letter?.adjustment.withheld
  return !w || undistributed || letter?.adjustment.newCents !== null ? null : withheldNote(w.reason)
}
// #762: Gewählt ist eine Anpassung (`chosenCents`), das Mietverhältnis endet aber vor ihrem Monat (`endsBefore`, dieselbe
// Regel wie `lettersOf`); der Brief lässt den Satz weg, und die Zeile sagt es.
// #760: Ist der Brief vorläufig (`undistributed`), kündigt er ohnehin nichts an; dann kein Grund zum Auszug.
export function endsBeforeNote(letter: Pick<StatementLetter, 'adjustment'> | null | undefined, chosenCents: number | null, end: string | null | undefined, from: string, undistributed: Undistributed | null = null): string | null {
  if (!letter || undistributed || letter.adjustment.mode === 'none' || letter.adjustment.newCents !== null || chosenCents === null) return null
  if (end == null || !endsBefore(end, from)) return null
  return endsBeforeText(end, from)
}
// Der Satz einmal, für die Tabelle der Seite Abrechnung und die Übersicht „Ergebnis je Mieter“ (#762, Punkt 4).
export const endsBeforeText = (end: string, from: string): string => `Brief kündigt keine Anpassung an: Mietverhältnis endet am ${fmtDate(end)}, vor ${monthName(from)}`
// Der Weg, es zu ändern, einmal unter der Tabelle.
export const ADJUSTMENT_NOTE =
  'Die neue Vorauszahlung kündigt der Brief nach § 560 Abs. 4 BGB an. Sie ändern Betrag und Monat je Mieter über „Ansehen“ und dort „Anschreiben bearbeiten“ oder kündigen dort nichts an; ' +
  'die Vorgabe für alle Mieter steht in den Einstellungen unter „Anschreiben zur Abrechnung“.'

// Systemprüfung: Ohne erfasste Zahlungen im Mietkonto steht das Soll als „geleistet“ in der Abrechnung, und der Hinweis
// `prepayment.arrears` kommt erst mit einem geführten Mietkonto. Ein ruhiger Satz der Seite, solange sie offen ist und
// mindestens eine Vorauszahlung nicht von Hand angepasst wurde; kein Hinweis der Berechnung.
export function prepaymentBasisNote(data: { statements: readonly Pick<Statement, 'prepaymentCents' | 'prepaymentOverridden'>[], closed?: Settlement['closed'] | null }): string | null {
  if (data.closed || !data.statements.some((st) => !st.prepaymentOverridden && st.prepaymentCents > 0)) return null
  return 'Als Vorauszahlungen ist angesetzt, was laut Vertrag zu zahlen war. Hat ein Mieter weniger gezahlt, tragen Sie den gezahlten Betrag in seiner Abrechnung ein: über „Ansehen“ und dort „✎ anpassen“.'
}

// Voriger und nächster Mieter der Vorschau.
export function neighbors(ids: readonly string[], id: string): { prev: string | null; next: string | null; index: number; count: number } {
  const index = ids.indexOf(id)
  if (index < 0) return { prev: null, next: null, index, count: ids.length }
  return { prev: ids[index - 1] ?? null, next: ids[index + 1] ?? null, index, count: ids.length }
}

// #760 Punkt 2: Unter der Kachel „Gesamtkosten“, wenn Vorrat oder Abgrenzung die Kosten des Zeitraums von den Rechnungen
// unterscheiden (shared/settlementTotals.ts): woraus die Zahl entsteht, nach der Quelle (Nachprüfung K-c), in Worten, die
// ein Laie einordnen kann; das Wort, das ein Begriff des Lexikons erklärt, ist ein eigenes Stück (`term`). Dieselben
// Stücke nennen der Kostenvergleich und die Kontrolle der Seite Abrechnung (K-d).
export type NotePart = string | { term: 'fuelStock' | 'accrualPrinciple'; text: string }
export function carryParts(k: Pick<SettlementTotals, 'stockCarryCents' | 'otherCarryCents'>): NotePart[] {
  // Je Quelle ein Teil mit Vorzeichen; der erste beginnt mit „dazu“ bzw. „davon“, ein zweiter mit gleichem Vorzeichen mit
  // „und“, mit anderem mit „, abzüglich“ bzw. „, dazu“ (Nachprüfung K a: „und davon“ las sich wie ein Teil des ersten).
  const parts: { sign: 1 | -1; cents: number; tail: NotePart[] }[] = []
  if (k.stockCarryCents > 0) parts.push({ sign: 1, cents: k.stockCarryCents, tail: [' aus dem ', { term: 'fuelStock', text: 'Vorrat' }] })
  if (k.stockCarryCents < 0) parts.push({ sign: -1, cents: -k.stockCarryCents, tail: [' in den ', { term: 'fuelStock', text: 'Vorrat' }] })
  if (k.otherCarryCents > 0) parts.push({ sign: 1, cents: k.otherCarryCents, tail: [' aus ', { term: 'accrualPrinciple', text: 'Rechnungen anderer Zeiträume' }] })
  if (k.otherCarryCents < 0) parts.push({ sign: -1, cents: -k.otherCarryCents, tail: [' für ', { term: 'accrualPrinciple', text: 'andere Zeiträume' }] })
  return parts.flatMap((p, i) => {
    const prev = parts[i - 1]
    const lead = !prev ? (p.sign > 0 ? 'dazu ' : 'davon ') : prev.sign === p.sign ? ' und ' : p.sign > 0 ? ', dazu ' : ', abzüglich '
    return [`${lead}${fmtEuro(p.cents)}`, ...p.tail]
  })
}
export function carryNote(k: SettlementTotals): NotePart[] | null {
  if (k.carryCents === 0) return null
  return [`Rechnungen ${fmtEuro(k.invoicesCents)}, `, ...carryParts(k)]
}
export const notePlain = (parts: readonly NotePart[]): string => parts.map((p) => (typeof p === 'string' ? p : p.text)).join('')
