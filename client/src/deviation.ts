// Was die Seite Abrechnung über ein abgeschlossenes Jahr sagt, dessen heutige Berechnung abweicht
// (#56), ohne DOM prüfbar. Der Ton erklärt und drängt nicht: Ob eine korrigierte Abrechnung
// verschickt wird, entscheidet der Vermieter, nicht das Programm. Woher der Unterschied kommt (#1373), sagt
// der Server (`cause`, server/src/deviationCause.ts): geänderte Angaben, die Rechnung einer neueren Version von Mietfuchs oder
// beides. Lässt es sich nicht feststellen, sagt der Text das. Ein Cent aus dem Runden (`rounding`) ist nur ein Hinweis.
//
// Recht: Bis zum Ablauf der Frist darf die Berichtigung auch zulasten des Mieters ausfallen (BGH VIII ZR 115/04, unter II 1),
// danach weder in den Einzelpositionen noch insgesamt mehr fordern (ebenda II 2; VIII ZR 190/06, Rn. 13). Inhaltliche Fehler
// lassen sich auch danach berichtigen; § 556 Abs. 3 Satz 3 BGB schließt nur Nachforderungen aus. Zugunsten des Mieters kann er es
// verlangen, solange er Einwendungen erheben darf (Satz 5 und 6), danach in der Regel nicht mehr (`OBJECTION`).

import { fmtDate, fmtEuro } from './api'
import type { SettlementComparison } from './types'
import { andList } from '../../shared/wording.ts'
import { VALUE_CHANGE_LABEL } from '../../shared/law/register.ts'

const saldo = (cents: number | null): string =>
  cents === null ? 'nicht enthalten' : cents > 0 ? `Guthaben ${fmtEuro(cents)}` : cents < 0 ? `Nachzahlung ${fmtEuro(-cents)}` : 'ausgeglichen'

type ClosedState = { sent?: boolean, supplemented?: boolean }
export type DeviationView = { level: 'warning' | 'hint', title: string, intro: string, lines: { id: string, text: string }[] }

const KEEP = 'Die verschickte Abrechnung bleibt, wie sie ist; ob Sie eine korrigierte verschicken, entscheiden Sie.'
const REOPEN = 'Ist sie noch nicht verschickt, öffnen Sie sie wieder und schließen sie neu ab. Ist sie verschickt, bleibt sie, wie sie ist; wollen Sie sie berichtigen, öffnen Sie sie ebenfalls wieder, schließen neu ab und schicken den Mietern die neue Fassung.'
const SUPPLEMENTED = 'Zu dieser Abrechnung gibt es schon eine Nachberechnung, deshalb lässt sie sich so nicht wieder öffnen. Ist die Nachberechnung noch nicht verschickt, löschen Sie sie in der Karte „Nachberechnung“; danach können Sie die Abrechnung wieder öffnen und neu abschließen. Ist sie verschickt, bleibt beides, wie es ist; wollen Sie den Unterschied ausgleichen, teilen Sie ihn den Mietern gesondert mit den Beträgen unten mit.'
const SENT = 'Die verschickte Abrechnung bleibt, wie sie ist. Wollen Sie sie berichtigen, öffnen Sie sie wieder, schließen neu ab und schicken den Mietern die neue Fassung.'
// Ob der Vermieter zugunsten berichtigen muss, hängt an der Einwendungsfrist; einmal unter allen Mietern. Für Gewerbe gilt sie nicht.
const OBJECTION = 'Zu Unterschieden zugunsten eines Mieters: Bei Wohnraum kann der Mieter Fehler zwölf Monate lang ab Zugang der Abrechnung beanstanden, und bis dahin sollten Sie berichtigen (§ 556 Abs. 3 Satz 5 und 6 BGB). Danach sind Sie dazu in der Regel nicht mehr verpflichtet, es sei denn, er hat rechtzeitig widersprochen oder die Verspätung nicht zu vertreten.'
const reasonOf = (cmp: SettlementComparison, state: ClosedState): { title: string, intro: string } => {
  const v = cmp.versions
  const versions = v?.closed && v.closed !== v.current ? ` Abgeschlossen wurde mit Version ${v.closed}, heute rechnet Version ${v.current}.` : ''
  const usual = 'Die heutige Berechnung weicht vom abgeschlossenen Stand ab'
  switch (cmp.cause) {
    case 'calculation':
      return {
        title: 'Mietfuchs rechnet heute anders als beim Abschluss',
        intro: `Der Unterschied kommt nur aus der Rechnung von Mietfuchs, nicht aus geänderten Angaben: Auch mit Ihren Angaben von damals käme Mietfuchs heute auf die neuen Beträge. Die heutige Rechnung ist die berichtigte.${versions} ` +
          `Eine Nachberechnung brauchen Sie deswegen nicht. ${state.supplemented ? SUPPLEMENTED : state.sent ? SENT : REOPEN}`,
      }
    case 'both':
      return {
        title: usual,
        intro: `Seit dem Abschluss haben sich Angaben geändert, etwa Kosten, Ablesungen oder Mieterdaten, und Mietfuchs rechnet heute auch anders als damals.${versions} ` +
          `Was Sie geändert haben, steht auf der Seite Verlauf. ${KEEP}`,
      }
    case 'inputs':
      return { title: usual, intro: `Seit dem Abschluss haben sich Angaben geändert, etwa Kosten, Ablesungen oder Mieterdaten. Was geändert wurde, steht auf der Seite Verlauf. ${KEEP}` }
    default:
      return {
        title: usual,
        intro: `Entweder haben sich seit dem Abschluss Angaben geändert, oder Mietfuchs rechnet heute anders als damals. Was davon zutrifft, lässt sich hier nicht feststellen, denn ${cmp.unknownReason === 'tooManyChanges' ? 'seit dem Abschluss wurde zu viel geändert, um es nachzurechnen' : 'der Verlauf reicht nicht lückenlos bis zum Abschluss zurück'}.${versions} ` +
          `Vergleichen Sie zuerst die Kosten und Vorauszahlungen mit der Abrechnung. ${KEEP}`,
      }
  }
}
// Woraus sich der Betrag eines Mieters zusammensetzt, nur wenn beides mitspielt
const inFavour = (cents: number): string => `${fmtEuro(Math.abs(cents))} zugunsten des ${cents > 0 ? 'Mieters' : 'Vermieters'}`
function shareText(d: SettlementComparison['deviations'][number]): string {
  if (d.cause !== 'both' || d.calculationCents === undefined || d.calculationCents === 0 || d.calculationCents === d.differenceCents) return ''
  return ` Davon aus der Rechnung von Mietfuchs ${inFavour(d.calculationCents)}, aus geänderten Angaben ${inFavour(d.differenceCents - d.calculationCents)}.`
}
// Bei gemischten Gründen je Mieter, wenn nur einer zutrifft
const ownReason = (cmp: SettlementComparison, d: SettlementComparison['deviations'][number]): string =>
  cmp.cause !== 'both' ? '' : d.cause === 'calculation' ? ' Das kommt nur aus der Rechnung von Mietfuchs.' : d.cause === 'inputs' ? ' Das kommt nur aus geänderten Angaben.' : ''

// `sent`: als versendet vermerkt; ohne Vermerk nennt der Text beide Fälle. `supplemented`: Zu der Abrechnung gibt es eine Nachberechnung; wieder öffnen geht dann nicht (REOPEN_WITH_SUPPLEMENT).
export function deviationView(cmp: SettlementComparison | undefined, state: ClosedState = {}): DeviationView | null {
  if (!cmp) return null
  if (!cmp.comparable) {
    return {
      level: 'warning',
      title: 'Vergleich mit der heutigen Berechnung nicht möglich',
      intro: 'Diese Abrechnung wurde mit einer älteren Version abgeschlossen, oder die heutige Berechnung ist nicht möglich; Mietfuchs kann sie nicht mit der heutigen Berechnung vergleichen.',
      lines: [],
    }
  }
  // Ein geänderter Rechtswert (Heizung PR 1): ein neuer Stand des Rechtsregisters, etwa nach einer
  // Berichtigung. Er steht unter den Salden, und allein bekommt er einen eigenen Titel, denn dann
  // ergibt die heutige Berechnung dieselben Zahlen.
  const valueLines = cmp.valueChanges.map((v) => ({ id: `law:${v.id}`, text: `${v.checkOnly ? VALUE_CHANGE_LABEL.check : VALUE_CHANGE_LABEL.law}: ${v.title} von ${v.frozenText} auf ${v.currentText}.` }))
  if (cmp.deviations.length === 0 && valueLines.length === 0) return null
  // Nur Werte, mit denen geprüft und nichts gerechnet wurde (Heizung PR 17, Durchsicht von #246, G-K6).
  if (cmp.deviations.length === 0 && cmp.valueChanges.every((v) => v.checkOnly)) {
    return {
      level: 'warning',
      title: 'Prüfwerte seit dem Abschluss geändert',
      intro:
        'Seit dem Abschluss hat sich ein Wert geändert, mit dem diese Abrechnung geprüft wurde, etwa der CO₂-Preis für die Plausibilität der Rechnungen. ' +
        'Keine Zahl der Abrechnung hängt daran. Die verschickte Abrechnung bleibt, wie sie ist.',
      lines: valueLines,
    }
  }
  if (cmp.deviations.length === 0) {
    return {
      level: 'warning',
      title: 'Rechtswerte seit dem Abschluss geändert',
      intro:
        'Seit dem Abschluss hat sich ein Rechtswert geändert, mit dem diese Abrechnung gerechnet wurde. Die heutige Berechnung ergibt für die Mieter dieselben Salden. ' +
        'Die verschickte Abrechnung bleibt, wie sie ist.',
      lines: valueLines,
    }
  }
  const rounded = cmp.deviations.filter((d) => d.rounding)
  const real = cmp.deviations.filter((d) => !d.rounding)
  if (real.length === 0) {
    return {
      level: valueLines.length > 0 ? 'warning' : 'hint',
      title: 'Unterschied von einem Cent zum abgeschlossenen Stand',
      intro: `Die heutige Berechnung ergibt bei ${andList(rounded.map((d) => `${d.tenantName} (${d.unitName})`))} einen Cent mehr oder weniger, bei denselben Kosten und Vorauszahlungen. Solche Unterschiede entstehen beim Runden. Sie brauchen nichts zu tun; die abgeschlossene Abrechnung gilt weiter.`,
      lines: valueLines,
    }
  }
  const roundedLine = rounded.length === 0 ? [] : [{ id: 'rounding', text: `${andList(rounded.map((d) => `${d.tenantName} (${d.unitName})`))}: nur ein Cent Unterschied, wie er beim Runden entsteht. Dafür ist nichts zu tun.` }]
  const objectionLine = real.some((d) => d.direction === 'tenant') ? [{ id: 'objection', text: OBJECTION }] : []
  return {
    level: 'warning',
    ...reasonOf(cmp, state),
    lines: [...real.map((d) => {
      const who = `${d.tenantName} (${d.unitName})`
      // Nur auf einer Seite: nichts nachgerechnet, also auch kein Urteil über die Richtung.
      if (d.direction === 'added') return { id: d.tenancyId, text: `${who}: kam nach dem Abschluss hinzu, heute ${saldo(d.currentBalanceCents)}.${ownReason(cmp, d)}` }
      if (d.direction === 'removed') return { id: d.tenancyId, text: `${who}: steht heute nicht mehr in der Abrechnung dieses Objekts; abgeschlossen ${saldo(d.frozenBalanceCents)}.${ownReason(cmp, d)}` }
      const head = `${who}: abgeschlossen ${saldo(d.frozenBalanceCents)}, heute ${saldo(d.currentBalanceCents)}`
      const amount = fmtEuro(Math.abs(d.differenceCents))
      const why = `${shareText(d)}${ownReason(cmp, d)}`
      if (d.direction === 'tenant') {
        return { id: d.tenancyId, text: `${head} - ${amount} zugunsten des Mieters.${why} Eine Korrektur zu seinen Gunsten ist möglich, auch nach Ablauf der Abrechnungsfrist.` }
      }
      return {
        id: d.tenancyId,
        text: cmp.deadlinePassed
          ? `${head} - ${amount} zugunsten des Vermieters.${why} Die Frist ist abgelaufen (${fmtDate(cmp.deadline)}); eine Korrektur zulasten des Mieters (Nachforderung oder geringeres Guthaben) ist in der Regel ausgeschlossen (§ 556 Abs. 3 BGB).`
          : `${head} - ${amount} zugunsten des Vermieters.${why} Eine korrigierte Abrechnung zulasten des Mieters (Nachforderung oder geringeres Guthaben) ist bis zum ${fmtDate(cmp.deadline)} noch möglich, wenn sie ihm bis dahin zugeht.`,
      }
    }), ...objectionLine, ...roundedLine, ...valueLines],
  }
}
