// Fehler der Abrechnung vor Druck und Abschluss (UI-Durchsicht H6, #341). Vorher ging der Druck ohne Hinweis:
// Nach dem Umstellen auf die eigene Heizkostenabrechnung fehlten die Heizkosten in jeder Mieterabrechnung,
// die Seite zeigte den Fehler, der Ausdruck nicht. Es gilt dieselbe Auswahl wie beim Abschließen (#319,
// `blockingErrors` in shared/notices.ts): Stufe `error`, ohne die Auskünfte aus INFORMATIONAL. Verweigert
// wird nichts, Vorgabe ist aber, es zu lassen; der Druck ist Browser-Druck, deshalb fragt die Oberfläche.
//
// - Drucken fragt nur bei einer offenen Abrechnung: Bei einer abgeschlossenen wurde beim Abschluss trotz
//   der Fehler bestätigt, und eine Änderung der Angaben änderte den eingefrorenen Ausdruck ohnehin nicht
//   (Durchsicht S6). Das Versanddatum gibt es nur an einer abgeschlossenen und fragt deshalb nie.
// - Der Vermerk „Entwurf, nicht versenden“ steht im Druck einer offenen Abrechnung, solange Fehler da sind;
//   er deckt auch Strg+P und das Browsermenü ab, die die Seite nicht abfängt (Durchsicht S2). Eine
//   abgeschlossene trägt ihn nie, sonst ließe sie sich nach „Trotzdem abschließen“ (#319) nie ohne ihn
//   drucken (Nachprüfung N1).
// - Die erste Rückfrage zum Abschließen nennt die Fehler; bestätigt der Vermieter dort, wird die Rückfrage des
//   Servers zu denselben Fehlern ohne zweiten Dialog beantwortet (`sameErrors`).
import { readableOr } from '../../shared/time/day.ts'
import { blockingErrors, closeBlocks } from '../../shared/notices.ts'
import type { Notice, PropertyKind, PrepaymentArrear } from './types'
import { UNDISTRIBUTED_DEADLINE_CODE, undistributedDeadlineSentence, undistributedSentence, type Undistributed } from './undistributed'
import { andList } from '../../shared/wording.ts'
import { rentTransferMonth } from '../../shared/archive.ts'
import { monthSpanText } from '../../shared/heatingPeriod.ts'

// `blocked` (#316, S1-6a.3): Der Abschluss ist gesperrt; „Bestätigen“ führt zur ersten Angabe, abgeschlossen wird nicht.
export type ErrorsQuestion = { title: string; message: string; cancelLabel: string; confirmLabel: string; errors: Notice[]; blocked?: true }

const countText = (n: number) => (n === 1 ? 'einen Fehler' : `${n} Fehler`)
const titleOf = (n: number) => `Die Abrechnung enthält ${countText(n)}`
// Bewusst allgemein (Durchsicht K2): Nicht jeder Fehler verteilt Geld falsch, Überschneidungen rechnet
// Mietfuchs etwa wie erfasst.
const INTRO = 'Mindestens eine Angabe widerspricht sich (siehe unten).'

export const DRAFT_MARK = 'Entwurf, nicht versenden: Diese Abrechnung enthält Angaben, die sich widersprechen.'

export function showsDraftMark(notices: readonly Notice[], closed: boolean): boolean {
  return !closed && blockingErrors(notices).length > 0
}

// Rechtliche Ergänzung (#762): das Fristende und was danach gilt, an beide Rückfragen angehängt.
const deadlineOf = (u: Undistributed): string => {
  const sentence = undistributedDeadlineSentence(u)
  return sentence ? ` ${sentence}` : ''
}

// #760: `undistributed` sind die Kosten, die diese Fehler aus der Verteilung nehmen (undistributed.ts); die Rückfrage nennt
// den Betrag und dass der Brief dann keinen Saldo nennt (letterView.ts, `letterParagraphs`).
export function printQuestion(notices: readonly Notice[], closed: boolean, undistributed: Undistributed | null = null): ErrorsQuestion | null {
  const errors = blockingErrors(notices)
  if (closed || errors.length === 0) return null
  const lost = undistributed ? ` ${undistributedSentence(undistributed)} Das Anschreiben nennt deshalb kein Guthaben und keine Nachzahlung, sondern einen vorläufigen Stand.${deadlineOf(undistributed)}` : ''
  return {
    title: titleOf(errors.length),
    message: `${INTRO}${lost} Der Ausdruck trägt dann den Vermerk „Entwurf, nicht versenden“. Beheben Sie die Angaben besser, bevor Sie die Abrechnung verschicken.`,
    cancelLabel: 'Nicht drucken',
    confirmLabel: 'Trotzdem drucken',
    errors,
  }
}

// Der Export als Daten (#415 Teil 3) fragt wie der Druck: Die Datei trägt dann `draft: true` und die Fehler.
export function exportQuestion(notices: readonly Notice[], closed: boolean): ErrorsQuestion | null {
  const errors = blockingErrors(notices)
  if (closed || errors.length === 0) return null
  return {
    title: titleOf(errors.length),
    message: `${INTRO} Die Datei kennzeichnet die Abrechnung dann als Entwurf (draft) und nennt die Fehler. Beheben Sie die Angaben besser, bevor Sie mit den Daten weiterarbeiten.`,
    cancelLabel: 'Nicht exportieren',
    confirmLabel: 'Trotzdem exportieren',
    errors,
  }
}

// Die Frage der ersten Rückfrage zum Abschließen (#409): Ob alle Rechnungen des Zeitraums vorliegen, weiß nur
// der Vermieter; „Abschließen“ ist die Antwort darauf, ohne einen eigenen Schritt. `label` ist der Zeitraum,
// `heating` die getrennte Heizkostenabrechnung. Hausgeld gibt es nur bei einer Eigentumswohnung.
export function completenessQuestion(label: string, kind: PropertyKind | undefined, heating = false): string {
  const later = heating
    ? 'Brennstoff, Wartung, Messdienst'
    : kind === 'etw' ? 'Hausgeld-, Heizkosten- und Versorgerabrechnungen' : 'Heizkosten- und Versorgerabrechnungen'
  return `Liegen alle Rechnungen für ${label} vor, auch die, die erst später kommen (${later})? Mietfuchs kennt nur, was erfasst ist.`
}

// Verkauftes oder übertragenes Objekt (#1161): Reicht der Zeitraum über den Übergang (Hinweis `prepayment.transfer`), steht
// vor den übrigen Fragen, wer abrechnet. Nur ein Satz, kein Halt; leer ohne den Hinweis.
export function transferLead(notices: readonly Notice[], property: Parameters<typeof rentTransferMonth>[0] | null | undefined, label: string): string {
  const from = property && notices.some((n) => n.code === 'prepayment.transfer') ? readableOr(() => rentTransferMonth(property), null) : null
  return from === null ? '' : `Das Objekt ist verkauft oder übertragen; die Mieten ab ${monthSpanText([from])} gehen in der Regel an den Erwerber. Klären Sie zuerst, wer den Zeitraum ${label} abrechnet. `
}

// Abschluss und Versand sind zwei Schritte (#337): Der Dialog sagt, wie der Versand danach festgehalten wird.
export const SENT_AFTER_CLOSE = 'Den Versand an die Mieter halten Sie danach mit „Als versendet markieren“ fest.'

// #762, Punkt 2: Wer abschließt, hat die offenen Warnungen derselben Seite gesehen (Notices der Berechnung und die der Seite,
// etwa „Absender fehlt“). Ein Satz mit Zahl und Titeln, jeder Titel einmal; keine Checkliste je Hinweis. `null` ohne Warnung.
// `groups` (Durchsicht K4): die Zahl, wie „Zu prüfen“ sie zeigt (gleiche Hinweise mehrerer Mieter in einem Kasten,
// `groupNotices`); ohne Angabe jede Warnung einzeln.
export function closeWarnings(notices: readonly Notice[], groups?: number): string | null {
  const warnings = notices.filter((n) => n.level === 'warning')
  if (warnings.length === 0) return null
  const titles = andList([...new Set(warnings.map((n) => `„${n.title || n.text}“`))])
  const count = groups ?? warnings.length
  return count === 1
    ? `Offen ist außerdem eine Warnung: ${titles}. Sie steht auf dieser Seite unter „Zu prüfen“; abgeschlossen wird der Stand mit ihr.`
    : `Offen sind außerdem ${count} Warnungen: ${titles}. Sie stehen auf dieser Seite unter „Zu prüfen“; abgeschlossen wird der Stand mit ihnen.`
}

export function closeMessage(label: string, kind: PropertyKind | undefined, heating = false, notices: readonly Notice[] = [], groups?: number): string {
  const warnings = closeWarnings(notices, groups)
  return `${completenessQuestion(label, kind, heating)}${warnings ? ` ${warnings}` : ''} Der aktuelle Berechnungsstand wird eingefroren - spätere Änderungen an Kosten `
    + `oder Stammdaten ändern diese Abrechnung nicht mehr. Sie lässt sich jederzeit wieder öffnen. ${SENT_AFTER_CLOSE}`
}

// Die erste Rückfrage zum Abschließen, wenn die Seite schon Fehler zeigt; `title` ist der Titel der
// gewöhnlichen Rückfrage (mit Objekt, #157), `question` die nach allen Rechnungen (`completenessQuestion`).
// #760: Mit nicht verteilten Kosten sagt sie, dass das Anschreiben nach dem Abschluss das Ergebnis ohne sie nennt (der
// vorläufige Stand gilt nur offen, undistributed.ts).
export function closeErrorsQuestion(title: string, notices: readonly Notice[], question: string, undistributed: Undistributed | null = null, groups?: number): ErrorsQuestion | null {
  // #316 (S1-6a.3, Spezifikation 6.3 Nr. 1): Was die Zahlen eines Mieters mit Umsatzsteuer falsch einfröre, sperrt den
  // Abschluss; der Server lehnt auch „Trotzdem abschließen“ ab (`CLOSE_BLOCKS`). Die Rückfrage nennt nur diese Angaben und
  // führt zur ersten, statt einen Knopf anzubieten, der nichts bewirkt.
  const blocks = closeBlocks(notices)
  if (blocks.length > 0) {
    return {
      title,
      message: `Die Abrechnung lässt sich noch nicht abschließen: Für einen Mieter mit Umsatzsteuer ${blocks.length === 1 ? 'fehlt eine Angabe' : 'fehlen Angaben'} (siehe unten). Ohne sie wäre die Umsatzsteuer im abgeschlossenen Stand falsch, und das lässt sich später nicht mehr berichtigen. Tragen Sie die Angaben ein und schließen Sie dann ab.`,
      cancelLabel: 'Schließen',
      confirmLabel: 'Zur ersten Angabe',
      errors: blocks,
      blocked: true,
    }
  }
  const errors = blockingErrors(notices)
  if (errors.length === 0) return null
  // #791: Steht der Fristsatz schon im Text, zählt die Warnung mit demselben Satz nicht noch einmal (sie ist eine Gruppe).
  const saysDeadline = undistributed !== null && deadlineOf(undistributed) !== ''
  const listed = saysDeadline ? notices.filter((n) => n.code !== UNDISTRIBUTED_DEADLINE_CODE) : notices
  const dropped = listed.length < notices.length
  const warnings = closeWarnings(listed, groups === undefined || !dropped ? groups : groups - 1)
  const lost = undistributed ? ` ${undistributedSentence(undistributed)} Nach dem Abschluss nennt das Anschreiben das Ergebnis ohne diese Kosten als Guthaben oder Nachzahlung, und auch ein Vorschlag für die neue Vorauszahlung rechnet ohne sie.${deadlineOf(undistributed)}` : ''
  return {
    title,
    message: `${question} Die Abrechnung enthält außerdem ${countText(errors.length)}. ${INTRO}${lost}${warnings ? ` ${warnings}` : ''} Abgeschlossen wird dieser Stand so eingefroren, wie er ist; spätere Änderungen an Kosten oder Stammdaten ändern ihn nicht mehr. Sie lässt sich wieder öffnen. Beheben Sie die Angaben besser vorher. ${SENT_AFTER_CLOSE}`,
    cancelLabel: 'Nicht abschließen',
    confirmLabel: 'Trotzdem abschließen',
    errors,
  }
}

// Sind die Fehler der Rückfrage des Servers genau die, die der Vermieter eben bestätigt hat?
const keyOf = (n: Pick<Notice, 'code' | 'text'>) => `${n.code}\u0000${n.text}`
export function sameErrors(confirmed: readonly Notice[], asked: readonly Notice[]): boolean {
  if (asked.length === 0) return false
  const known = new Set(confirmed.map(keyOf))
  return asked.every((n) => known.has(keyOf(n)))
}

// #763: Ein Guthaben im Brief, obwohl Vorauszahlungen des Zeitraums laut Mietkonto nicht gezahlt sind. Die Abrechnung
// rechnet dann die Vorauszahlung laut Vertrag an (Hinweis `prepayment.arrears` der Berechnung), und der Satz im
// Anschreiben sagt, das Guthaben werde erstattet oder mit der nächsten Mietzahlung verrechnet. Die Seite fragt deshalb je
// Mieter mit Guthaben und diesem Hinweis **vor dem Druck** nach, offen wie abgeschlossen, solange kein Versanddatum gesetzt
// ist (`sent`). Die Rückfrage nennt nur, was in Mietfuchs steht, und führt zum Hinweis bzw. ins Mietkonto.
// #790: Beim Abschließen fragt sie nicht mehr; dort verlangt der Server je Mieter die Wahl zwischen gezahlten und
// vereinbarten Vorauszahlungen (prepaymentChoice.ts), bei Guthaben und Nachzahlung. Wer dort gewählt hat (`decided`, aus
// dem eingefrorenen Stand, `decidedArrears`), wird vor dem Druck nicht ein zweites Mal gefragt.
export function creditArrearsQuestion(
  notices: readonly Notice[],
  statements: readonly { tenancyId: string; tenantName: string; balanceCents: number }[],
  sent: boolean,
  scope: 'all' | string,
  decided: readonly string[] = [],
): ErrorsQuestion | null {
  if (sent) return null
  const chosen = statements.filter((st) => (scope === 'all' || st.tenancyId === scope) && st.balanceCents > 0 && !decided.includes(st.tenancyId))
  const hits = notices.filter((n) => n.code === 'prepayment.arrears' && n.subject?.kind === 'rentLedger' && chosen.some((st) => st.tenancyId === n.subject?.id))
  if (hits.length === 0) return null
  const names = chosen.filter((st) => hits.some((n) => n.subject?.id === st.tenancyId)).map((st) => st.tenantName)
  const who = names.length === 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')} und ${names.at(-1) ?? ''}`
  return {
    title: names.length === 1 ? 'Guthaben trotz offener Vorauszahlungen' : `${names.length} Guthaben trotz offener Vorauszahlungen`,
    message: `Bei ${who} ergibt die Abrechnung ein Guthaben, obwohl Vorauszahlungen dieses Zeitraums laut Mietkonto nicht gezahlt sind (siehe unten). ` +
      'Das Anschreiben sagt dann, das Guthaben werde erstattet oder mit der nächsten Mietzahlung verrechnet. ' +
      'Prüfen Sie vor dem Versand die angerechneten Vorauszahlungen und den Satz zum Guthaben im Anschreiben dieses Mieters.',
    cancelLabel: 'Nicht drucken',
    confirmLabel: 'Trotzdem drucken',
    errors: hits,
  }
}

// #790: die Mieter, für die beim Abschließen zwischen gezahlten und vereinbarten Vorauszahlungen gewählt wurde (der
// eingefrorene Stand trägt die Liste; ein vor #790 abgeschlossener nicht, dann ist nichts entschieden).
export function decidedArrears(settlement: { prepaymentArrears?: readonly PrepaymentArrear[] }): string[] {
  return (settlement.prepaymentArrears ?? []).map((a) => a.tenancyId)
}
