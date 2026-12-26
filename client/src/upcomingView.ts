// „Demnächst fällig“ im Cockpit (#190): aus den Einträgen des Servers (GET /api/upcoming, server/src/upcomingDeadlines.ts)
// Texte, Stufe und Sprungziel, ohne DOM prüfbar (upcomingView.test.ts). Welche Fristen in der Liste stehen und warum,
// entscheidet der Server; hier steht nur, wie sie heißen.
//
// Recht, wie es die Sätze sagen: § 556 Abs. 3 Satz 2, 3, 5 und 6 BGB (Wortlaut am 20.11.2026 gelesen); § 37 Abs. 1 MessEG
// und § 35 MessEV wie im Lexikon „Eichfrist“. Zur Kaution: § 551 BGB nennt keine Frist; dass dem Vermieter eine
// angemessene, nicht allgemein bestimmbare Frist zusteht, sagt der Bundesgerichtshof (VIII ZR 71/05, Rn. 9 f.), hier
// gelesen über die Zitate in späteren Urteilen des Senats (VIII ZR 141/17, VIII ZR 184/23). Eine Zahl von Monaten nennt
// Mietfuchs bewusst nicht.
//
// Mieterhöhung (#191, PR 4): §§ 557 Abs. 3, 557a, 557b, 558, 558b BGB wie im Entwurf
// docs/superpowers/specs/2026-11-20-mieterhoehung-design.md; Zahlen der Fristen nennt der Server als Datum, hier stehen
// nur die Regeln in Worten. Schweigen ist keine Zustimmung (S8), und ob eine Klage sinnvoll ist, bewertet Mietfuchs nicht.
import { fmtDate, fmtEuro } from './api'
import type { JumpTarget } from './focus'
import type { NavTarget } from './nav'
import type { PeriodKey, UpcomingDeadline, UpcomingDeadlines } from './types'
import { DISPATCH_TARGET, OBJECTIONS_TARGET, SENT_AT_TARGET, SUPPLEMENT_TARGET } from './jumpTargets'
import { quotedCategories } from '../../shared/supplement.ts'
import { andList } from '../../shared/wording.ts'
import { UNCOUNTED_TEXT } from './tenantClaimsView'
import { DEPOSIT_TERMINATION_TEXT } from './depositForm'
import { CAPPED_TEXT } from './installmentForm'
import { INVOICE_DUE_SENTENCE } from '../../shared/invoiceNumber.ts'
import { dutyLevelAt } from './dutyView'
import { dutyDoneByWork } from '../../shared/works.ts'
import { dutyBundleCount, dutyBundleKey, type DutyItem } from '../../shared/dutyBundle.ts'

// `overdue`: die Frist ist abgelaufen; `open`: zu erledigen; `info`: nur zur Kenntnis (Einwendungsfrist der Mieter,
// Staffelstufe, mögliche Mieterhöhung, Klagefrist nach eingetragener Antwort, verstrichene Klagefrist).

// Kaution nach einem Mietende am oder nach dem Übergang an einen Erwerber (#802): beide Wege, auch in der Übersicht der
// Kautionen (#886, depositOverview.ts).
export const DEPOSIT_ACQUIRER_ACTION = 'abrechnen oder dem Erwerber übergeben'
export const DEPOSIT_ACQUIRER_TEXT = 'Ist der Mieter tatsächlich ausgezogen, bevor der Erwerber im Grundbuch eingetragen wurde, rechnen Sie die Kaution selbst ab. Wohnt er weiter, übergeben Sie sie dem Erwerber und belegen Sie die Übergabe; erhält der Mieter sie von ihm nicht, haften Sie weiter (§ 566a BGB; BGH, Urteil vom 04.04.2007, VIII ZR 219/06, Leitsatz a).'

// #1071: Eine Zahlungserinnerung oder ein Schreiben hemmt die Verjährung nicht; das tun nur die Schritte nach § 204 BGB
// (Klage, Mahnbescheid …). Auch im Schreiben an den Mieter und im Lexikon.
export const CLAIM_REMINDER_NO_SUSPENSION = 'Eine Zahlungserinnerung hemmt die Verjährung nicht (§ 204 BGB).'

export type UpcomingLevel = 'overdue' | 'open' | 'info'
const LEVEL_TEXT: Record<UpcomingLevel, string> = { overdue: 'abgelaufen', open: 'offen', info: 'zur Information' }

// Eine Rate läuft nicht ab (Bedienprüfung #1036, K1); dasselbe Wort wie im Fenster.
const RATE_LATE = 'überfällig'

// `period`: erst in diesen Zeitraum wechseln, dann springen (die Abrechnung gehört zu ihrem Zeitraum).
export type UpcomingAction = { label: string; tab: NavTarget; focus?: JumpTarget; period?: PeriodKey }
// `done`: „Erledigt eintragen“ einer Prüfung (Praxisrunde A), öffnet die Arbeit vorbelegt.
export type UpcomingRow = { id: string; level: UpcomingLevel; levelText: string; title: string; when: string; detail: string; action: UpcomingAction; done?: UpcomingAction }

const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / 86400000
}

// Wie weit ein Tag von heute entfernt ist, in Worten.
export function dueText(date: string, today: string): string {
  const days = Math.round(dayNumber(date) - dayNumber(today))
  if (days === 0) return 'heute'
  if (days === 1) return 'morgen'
  if (days > 1) return `in ${days} Tagen`
  return days === -1 ? 'seit 1 Tag' : `seit ${-days} Tagen`
}

export const COMMERCIAL_SETTLEMENT_RULE = 'Abrechnung in angemessener Frist, in der Regel bis zwölf Monate nach Ende des Zeitraums, sofern Ihr Vertrag nichts anderes sagt; danach kann der Mieter die Vorauszahlungen einbehalten, Nachforderungen bleiben möglich (BGH XII ZR 22/07).'

function rowOf(item: UpcomingDeadline, today: string): UpcomingRow {
  const date = fmtDate(item.date)
  const overdue = item.date < today
  const row = (level: UpcomingLevel, rest: Omit<UpcomingRow, 'id' | 'level' | 'levelText'> & Partial<Pick<UpcomingRow, 'levelText'>>): UpcomingRow =>
    ({ id: item.id, level, levelText: LEVEL_TEXT[level], ...rest })
  switch (item.kind) {
    case 'settlement': {
      // #1233: Die getrennte Heizkostenabrechnung steht auf derselben Seite unter ihrem eigenen Reiter.
      const heating = item.heating
      const noun = heating ? 'Heizkostenabrechnung' : 'Abrechnung'
      const at = (section: 'sentAt' | 'dispatch'): JumpTarget => heating ? { kind: 'heatingDispatch', id: heating, section } : section === 'sentAt' ? SENT_AT_TARGET : DISPATCH_TARGET
      // #699: Einige haben sie schon; die Frist läuft für die übrigen weiter, und die Zeile nennt sie.
      const missing = item.missing && item.missing.length > 0 ? andList(item.missing) : null
      const state = missing
        ? `Noch nicht versendet an ${missing}. Ist sie dort zugestellt, tragen Sie den Tag bei diesem Mieter ein.`
        : item.closed
        ? 'Abgeschlossen, aber nicht als versendet markiert. Ist sie verschickt, tragen Sie das Versanddatum ein.'
        : 'Noch nicht abgeschlossen.'
      const action: UpcomingAction = missing
        ? { label: 'Versand eintragen', tab: 'abrechnung', focus: at('dispatch'), period: item.period }
        : item.closed
        ? { label: 'Als versendet markieren', tab: 'abrechnung', focus: at('sentAt'), period: item.period }
        : { label: 'Zur Abrechnung', tab: 'abrechnung', period: item.period, ...(heating ? { focus: { kind: 'heatingSettlement', id: heating } } : {}) }
      // E19 (#316): Nur Gewerbe, Stellplatz oder Lager: § 556 Abs. 3 BGB gilt nicht. Das Datum ist ein Anhalt, keine
      // Ausschlussfrist; deshalb nie „abgelaufen“ (BGH, Urteil vom 27.01.2010, XII ZR 22/07).
      if (item.nonResidential) {
        return row(overdue ? 'info' : 'open', {
          title: missing ? `${noun} ${item.label} an ${missing} versenden` : `${noun} ${item.label} versenden`,
          when: `Anhalt: ${date} (${dueText(item.date, today)})`,
          detail: `${state} ${COMMERCIAL_SETTLEMENT_RULE}`,
          action,
        })
      }
      const rule = overdue
        ? 'Nach Ablauf der Frist können Sie eine Nachzahlung nur verlangen, wenn Sie die Verspätung nicht zu vertreten haben (§ 556 Abs. 3 Satz 3 BGB); ein Guthaben der Mieter bleibt fällig.'
        : `Die Abrechnung muss ${missing ? 'auch dort' : 'den Mietern'} bis zum ${date} zugehen (§ 556 Abs. 3 Satz 2 BGB); es zählt der Zugang, nicht das Absenden.`
      return row(overdue ? 'overdue' : 'open', {
        title: missing ? `${noun} ${item.label} an ${missing} versenden` : `${noun} ${item.label} versenden`,
        when: overdue ? `Frist am ${date} abgelaufen` : `Frist bis ${date} (${dueText(item.date, today)})`,
        detail: `${state} ${rule}`,
        action,
      })
    }
    case 'reservation': {
      // #1021: Nachberechnung zu einer Abrechnung unter Vorbehalt; nie „versäumt“, denn nach der Frist zählt der Eingang der Rechnung.
      const action: UpcomingAction = { label: 'Zur Nachberechnung', tab: 'abrechnung', period: item.period, focus: SUPPLEMENT_TARGET }
      const what = quotedCategories(item.categories)
      const when = overdue ? `Frist am ${date} abgelaufen` : `Frist bis ${date} (${dueText(item.date, today)})`
      if (item.unsent) return row(overdue ? 'overdue' : 'open', {
        title: `Nachberechnung zur Abrechnung ${item.label} versenden`, when,
        detail: `Die Nachberechnung für ${what} ist angelegt, aber noch ohne Versanddatum. Es zählt der Zugang beim Mieter, nicht das Absenden.`,
        action,
      })
      return row('open', {
        title: `Nachberechnung zur Abrechnung ${item.label} offen`, when,
        detail: `Vorbehalten ist noch ${what}. ${overdue
          ? 'Eine Nachzahlung können Sie nur noch verlangen, wenn Sie die Verspätung nicht zu vertreten haben (§ 556 Abs. 3 Satz 3 BGB), im Regelfall innerhalb von drei Monaten, nachdem Rechnung oder Bescheid vorliegen.'
          : `Bis dahin muss die Nachberechnung den Mietern zugehen; kommt die Rechnung ohne Ihr Verschulden später, im Regelfall innerhalb von drei Monaten danach.`}`,
        action,
      })
    }
    case 'objection': {
      // #1234: Auch die getrennte Heizkostenabrechnung hat ihre Einwendungsfrist; der Klick führt in sie.
      const noun = item.supplement ? 'Nachberechnung' : item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'
      const action: UpcomingAction = { label: 'Zur Abrechnung', tab: 'abrechnung', period: item.period, ...(item.supplement ? { focus: SUPPLEMENT_TARGET } : item.heating ? { focus: { kind: 'heatingSettlement', id: item.heating } } : {}) }
      // #316 (Durchsicht S2): Nur Gewerbe, Stellplatz oder Lager: § 556 Abs. 3 BGB gilt nicht.
      if (item.nonResidential) return row('info', {
        title: `Einwendungen der Mieter, ${noun} ${item.label}`,
        when: `Anhalt: ${date} (${dueText(item.date, today)})`,
        detail: `Versendet am ${fmtDate(item.sentAt)}${item.tenants ? ` an ${andList(item.tenants)}` : ''}. Die Einwendungsfrist für Wohnraum gilt hier nicht; § 578 BGB verweist für Gewerbe nicht auf sie. Was Ihr Vertrag zu Einwendungen sagt, geht vor; halten Sie die Belege bereit.`,
        action,
      })
      return row('info', {
        title: `Einwendungsfrist ${item.tenants ? `von ${andList(item.tenants)}` : 'der Mieter'}, ${noun} ${item.label}`,
        when: `bis etwa ${date} (${dueText(item.date, today)})`,
        detail: `Versendet am ${fmtDate(item.sentAt)}${item.tenants ? ` an ${andList(item.tenants)}` : ''}. Einwendungen gegen die Abrechnung müssen die Mieter bis zum Ablauf des zwölften Monats nach Zugang mitteilen; danach sind sie ausgeschlossen, wenn die Mieter die Verspätung zu vertreten haben (§ 556 Abs. 3 Satz 5 und 6 BGB). ` +
          'Den Zugang kennt Mietfuchs nicht: Gerechnet ist ab dem Versanddatum bis zum Monatsende. Geht die Abrechnung später zu oder fällt das Ende auf einen Sonnabend, Sonntag oder Feiertag, endet die Frist später.',
        action,
      })
    }
    case 'deposit':
      // Mietende am oder nach dem Übergang an einen Erwerber (#802): ob der Mieter vor der Eintragung auszog, kennt
      // Mietfuchs nicht (§ 566a BGB; BGH VIII ZR 219/06, Leitsatz a)
      if (item.acquirer) {
        return row('open', {
          title: `Kaution ${DEPOSIT_ACQUIRER_ACTION}`,
          when: `Mietende am ${date}`,
          detail: `Bei Ihnen liegen noch ${fmtEuro(item.balanceCents)} von ${item.tenantName}. ${DEPOSIT_ACQUIRER_TEXT}`,
          action: { label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: item.tenancyId } },
        })
      }
      return row('open', {
        title: 'Kaution abrechnen',
        when: `ausgezogen am ${date}`,
        detail: `Bei Ihnen liegen noch ${fmtEuro(item.balanceCents)} von ${item.tenantName}. Eine feste Frist nennt das Gesetz nicht; nach dem Bundesgerichtshof haben Sie nach dem Ende des Mietverhältnisses eine angemessene Frist, um abzurechnen, und wie lang sie ist, hängt vom Einzelfall ab (Urteil vom 18.01.2006, VIII ZR 71/05).`,
        action: { label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: item.tenancyId } },
      })
    case 'invoiceDue':
      // #316 (S1-7.1): § 14 Abs. 2 Satz 2, § 26a Abs. 2 Nr. 1 UStG; ab 30 Tagen vor dem Ende offen (Server, `warning`).
      // R4: die Rechnung H der getrennten Heizkostenabrechnung je Anlage und Heizperiode; der Sprung geht auf die Seite
      // Abrechnung, die Heizperiode wählt der Nutzer dort (`period` ist die Heizperiode, kein Abrechnungszeitraum).
      if (item.plantName !== undefined) return row(overdue ? 'overdue' : item.warning ? 'open' : 'info', {
        title: `Rechnung Heizkosten ${item.label} ausstellen (${item.plantName})`,
        when: overdue ? `am ${date} abgelaufen` : `bis ${date} (${dueText(item.date, today)})`,
        detail: `Für ${item.tenantName} steht noch keine Rechnung über die getrennte Heizkostenabrechnung im Archiv. ${INVOICE_DUE_SENTENCE}`,
        action: { label: 'Zur Abrechnung', tab: 'abrechnung' },
      })
      return row(overdue ? 'overdue' : item.warning ? 'open' : 'info', {
        title: `Rechnung ${item.label} ausstellen`,
        when: overdue ? `am ${date} abgelaufen` : `bis ${date} (${dueText(item.date, today)})`,
        detail: `Für ${item.tenantName} steht noch keine Rechnung im Archiv. ${INVOICE_DUE_SENTENCE}`,
        action: { label: 'Zur Abrechnung', tab: 'abrechnung', period: item.period },
      })
    case 'calibration':
      return row(overdue ? 'overdue' : 'open', {
        title: `Eichfrist ${item.meterName}`,
        when: overdue ? `am ${date} abgelaufen` : `endet am ${date} (${dueText(item.date, today)})`,
        detail: 'Danach darf der Zähler nicht ungeeicht verwendet werden (§ 37 Abs. 1 MessEG). Lassen Sie ihn rechtzeitig tauschen oder eichen. Hat der Messdienst die Frist im Stichprobenverfahren verlängern lassen (§ 35 MessEV), tragen Sie das verlängerte Jahr am Zähler ein.',
        action: { label: 'Zähler öffnen', tab: 'zaehler', focus: { kind: 'meter', id: item.meterId } },
      })
    case 'loanFixedRate':
      // Zur Information, keine Frist: In „Stand je Objekt“ stünde sie sonst bei jedem beteiligten Objekt (#1148).
      return row('info', {
        title: `Zinsbindung endet, ${item.label}`,
        when: `am ${date} (${dueText(item.date, today)})`,
        detail: 'Klären Sie rechtzeitig mit der Bank, wie es danach weitergeht. Tragen Sie die neue Zinsbindung beim Darlehen ein, dann erinnert Mietfuchs an deren Ende.',
        action: { label: 'Darlehen öffnen', tab: 'stammdaten:objekt', focus: { kind: 'loan', id: item.loanId } },
      })
    case 'rentStep': {
      const last = item.last ? ' Es ist die letzte eingetragene Stufe.' : ''
      const after = item.comparisonFrom
        ? ` Danach ist eine Erhöhung bis zur ortsüblichen Vergleichsmiete möglich (§ 557a Abs. 2 Satz 2, § 558 BGB); ein Verlangen kann frühestens am ${fmtDate(item.comparisonFrom)} zugehen.`
        : ''
      return row('info', {
        title: `Neue Stufe der Staffelmiete, ${item.unitName}`,
        when: `ab ${date} (${dueText(item.date, today)})`,
        detail: `${item.tenantName} zahlt ab dann ${fmtEuro(item.cents)} Kaltmiete statt ${fmtEuro(item.fromCents)}. Die Stufe ist vereinbart und gilt ohne Erklärung (§ 557a BGB).${last}${after}`,
        action: rentIncreaseAction('Mieterhöhung öffnen', item.tenancyId),
      })
    }
    case 'rentIncrease': {
      const reached = item.date <= today
      const when = reached ? 'schon jetzt' : `frühestens am ${date}`
      const effective = fmtDate(`${item.effectiveFrom}-01`)
      const text = item.increaseKind === 'index'
        ? `Eine Erklärung an ${item.tenantName}, die Miete an den Verbraucherpreisindex anzupassen (§ 557b BGB), kann ${when} zugehen; die geänderte Miete wäre dann ab dem ${effective} zu zahlen. Den neuen Indexwert geben Sie im Fenster „Mieterhöhung“ ein.`
        : `Ein Verlangen an ${item.tenantName}, der Erhöhung bis zur ortsüblichen Vergleichsmiete zuzustimmen (§ 558 BGB), kann ${when} zugehen; die erhöhte Miete wäre dann ab dem ${effective} geschuldet. Wie viel möglich ist, rechnet das Fenster „Mieterhöhung“ aus Vergleichsmiete und Kappungsgrenze.`
      const exclusion = item.exclusionOpen ? ' Vorher ist am Mietverhältnis noch anzugeben, ob der Vertrag Mieterhöhungen ausschließt (§ 557 Abs. 3 BGB).' : ''
      const staggered = item.staggered ? ' Bei einer Staffelmiete ist das erst nach der letzten vereinbarten Stufe möglich (§ 557a Abs. 2 BGB); Mietfuchs rechnet mit den eingetragenen Stufen, deshalb müssen alle vereinbarten Stufen eingetragen sein.' : ''
      return row('info', {
        title: `${item.increaseKind === 'index' ? 'Indexanpassung' : 'Mieterhöhung'} möglich, ${item.unitName}`,
        when: reached ? `Zugang möglich seit ${date}` : `Zugang ab ${date} (${dueText(item.date, today)})`,
        detail: `${text}${exclusion}${staggered}`,
        action: rentIncreaseAction('Mieterhöhung öffnen', item.tenancyId),
      })
    }
    case 'rentConsent': {
      const received = fmtDate(item.receivedOn)
      const suitEnd = fmtDate(item.suitEnd)
      if (item.answer) {
        // #1178: Der Mieter hat geantwortet, es fehlt also keine Eingabe: zur Information, nie „abgelaufen“. Zurückziehen
        // schließt den Eintrag nach einer Ablehnung vorzeitig; nach einer Teilzustimmung nähme es auch deren Stufe heraus.
        const { status, agreedCents, toCents, suitFrom } = item.answer
        const partial = status === 'partial'
        const state = partial
          ? `${item.tenantName} hat ${agreedCents === null ? 'nur teilweise' : `nur bis ${fmtEuro(agreedCents)}`} zugestimmt, verlangt waren ${fmtEuro(toCents)} (Zugang am ${received}).`
          : `${item.tenantName} hat das Verlangen über ${fmtEuro(toCents)} (Zugang am ${received}) abgelehnt.`
        // Ob nach einer endgültigen Ablehnung schon früher geklagt werden darf, ist offen; Quelle und Stand im Lexikon
        // (`consentPeriod`), hier nur der sichere Weg.
        const law = item.stage === 'running'
          ? `Die Zustimmungsfrist läuft noch bis ${fmtDate(item.consentEndOnWorkday)}. Sicher ist, erst danach zu klagen, bis zum ${suitEnd} (§ 558b Abs. 2 BGB).`
          : `Soweit die Zustimmung fehlt, kann auf Zustimmung geklagt werden, bis zum ${suitEnd} (§ 558b Abs. 2 BGB).`
        const close = partial
          ? 'Ziehen Sie das Verlangen dafür nicht zurück: Mietfuchs nähme dann auch die zugestimmte Miete aus der Staffel.'
          : 'Er verschwindet früher, wenn Sie das Verlangen zurückziehen.'
        return row('info', {
          title: `Klagefrist zur Mieterhöhung, ${item.unitName}`,
          when: item.stage === 'running' ? `Klage ab ${fmtDate(suitFrom)} bis ${suitEnd}` : `bis ${suitEnd} (${dueText(item.suitEnd, today)})`,
          detail: `${state} ${law} Ob eine Klage sinnvoll ist, prüft Mietfuchs nicht. Wollen Sie nicht klagen, ist nichts zu tun; nach dem ${suitEnd} verschwindet der Eintrag von selbst. ${close}`,
          action: rentIncreaseAction('Mieterhöhung öffnen', item.tenancyId, item.increaseId),
        })
      }
      const action = rentIncreaseAction('Antwort eintragen', item.tenancyId, item.increaseId)
      if (item.stage === 'running') {
        // Bis zum nach § 193 BGB verschobenen Werktag (Durchsicht S4), wie die Stufe auf dem Server.
        const shifted = item.consentEndOnWorkday !== item.consentEnd
          ? ` Das Monatsende, der ${fmtDate(item.consentEnd)}, fällt auf einen Sonnabend, Sonntag oder Feiertag; ob sich die Frist deshalb nach § 193 BGB bis zum ${fmtDate(item.consentEndOnWorkday)} verlängert, ist nicht geklärt. Mietfuchs zählt sie bis dahin als laufend und rechnet eine Klage erst danach.`
          : ''
        return row('open', {
          title: `Zustimmungsfrist zur Mieterhöhung, ${item.unitName}`,
          when: `bis ${fmtDate(item.consentEndOnWorkday)} (${dueText(item.consentEndOnWorkday, today)})`,
          detail: `Das Verlangen ist ${item.tenantName} am ${received} zugegangen. Zustimmen kann der Mieter bis zum Ablauf des zweiten Kalendermonats nach dem Zugang (§ 558b Abs. 1 BGB).${shifted} Tragen Sie die Antwort ein, sobald sie vorliegt; mit der Zustimmung trägt Mietfuchs die neue Miete in die Kaltmiete-Staffel ein.`,
          action,
        })
      }
      if (item.stage === 'suit') {
        return row('overdue', {
          title: `Zustimmung zur Mieterhöhung fehlt, ${item.unitName}`,
          when: `Zustimmungsfrist am ${fmtDate(item.consentEnd)} abgelaufen, Klagefrist bis ${suitEnd}`,
          detail: `Zum Verlangen, das ${item.tenantName} am ${received} zugegangen ist, ist keine Antwort eingetragen. Schweigen ist keine Zustimmung. Stimmt der Mieter nicht zu, kann auf Zustimmung geklagt werden, bis zum ${suitEnd} (§ 558b Abs. 2 BGB). Ob eine Klage sinnvoll ist, prüft Mietfuchs nicht. Liegt eine Antwort vor, tragen Sie sie ein.`,
          action,
        })
      }
      return row('info', {
        title: `Klagefrist zur Mieterhöhung verstrichen, ${item.unitName}`,
        when: `am ${suitEnd} abgelaufen`,
        detail: `Zum Verlangen, das ${item.tenantName} am ${received} zugegangen ist, ist keine Antwort eingetragen, und die Frist für eine Klage auf Zustimmung (§ 558b Abs. 2 BGB) ist verstrichen. Schweigen ist keine Zustimmung; ohne sie gilt die erhöhte Miete nicht. Tragen Sie die Antwort ein oder nehmen Sie das Verlangen zurück, dann verschwindet der Eintrag.`,
        action,
      })
    }
    case 'duty': {
      const where = item.unitName ? ` (${item.unitName})` : ''
      // Eine Empfehlung ist Information, bis ihr spätester Tag verstrichen ist (Entwurf 5.3); keine gelbe Zeile ohne Grund.
      // Eine Pflicht ohne festen Abstand (§ 60 Abs. 1 GModG) hat einen empfohlenen Termin, nie rot (Durchsicht M3).
      // Pflicht der Gemeinschaft: erst drei Monate nach dem Termin, zur Information (Durchsicht S5). Sonst dieselbe Regel
      // wie im Reiter (`dutyLevelAt`, Durchsicht S6); „neutral“ gibt es hier nicht.
      const shared = dutyLevelAt({ rank: item.rank, nextDue: item.date, latestDue: item.latest }, today)
      const level: UpcomingLevel = item.byCommunity || shared === 'neutral' ? 'info' : shared
      const norm = item.norm ? ` (${item.norm})` : ''
      const basis = item.rank === 'recommended'
        ? `Empfohlen${norm}, keine gesetzliche Pflicht.${item.latest ? ` Spätestens bis ${fmtDate(item.latest)}.` : ''}`
        : item.rank === 'dutyNoInterval'
          ? `Wartung gesetzlich verlangt${norm}, ohne festen Abstand; der Termin folgt einer Empfehlung, keine gesetzliche Frist.`
          : `Gesetzlich vorgeschrieben${norm}.`
      const word = item.rank === 'dutyNoInterval' ? 'empfohlen' : 'fällig'
      const done = item.byCommunity
        ? ' Die Prüfung beauftragt die Gemeinschaft der Eigentümer; fordern Sie den Nachweis bei der Verwaltung an. Mietfuchs erinnert drei Monate nach dem Termin an den Nachweis der Gemeinschaft.'
        : !dutyDoneByWork(item.dutyId)
          ? ' Sind die Geräte ersetzt, wählen Sie unter „Ausstattung & Wartung“ an der Zeile „Erneuern“.'
          : ' Ist sie erledigt, tragen Sie es mit „Erledigt eintragen“ ein; der nächste Termin rechnet sich daraus.'
      return row(level, {
        title: `${item.title}, ${item.equipmentLabel}${where}`,
        when: item.byCommunity
          ? `Nachweis seit ${date} offen`
          : overdue ? `seit ${date} ${word}` : `${word} am ${date} (${dueText(item.date, today)})`,
        detail: `${basis}${done}`,
        action: { label: 'Prüfung öffnen', tab: 'wartung', focus: { kind: 'duty', id: item.dutyId } },
        ...(item.byCommunity || !dutyDoneByWork(item.dutyId) ? {} : { done: doneAction([item.dutyId]) }),
      })
    }
    case 'dutiesMissingDate': {
      // Durchsicht S1: kein Termin und keine Frist, nur die Bitte um das Datum; die Zeile verschwindet mit dem letzten.
      const n = item.count === 1 ? '1 gesetzliche Prüfung' : `${item.count} gesetzliche Prüfungen`
      return row('info', {
        title: `${n} ohne Datum der letzten Prüfung`,
        when: 'Datum fehlt',
        detail: 'Mietfuchs kennt den Tag der letzten Prüfung nicht und nennt deshalb keinen Termin. Tragen Sie ihn im Reiter „Anstehend“ mit „Erledigt eintragen“ ein, dann rechnet Mietfuchs den nächsten Termin und erinnert daran.',
        action: { label: 'Prüfungen öffnen', tab: 'wartung', focus: { kind: 'duties', group: 'missingDate' } },
      })
    }
    case 'requestsOpen': {
      // #893 (E9): Das Gesetz nennt keine Frist zur Beseitigung; die Zeile erinnert nur, dass Mieter warten.
      const n = item.count === 1 ? '1 offene Meldung' : `${item.count} offene Meldungen`
      return row('info', {
        title: `${n} von Mietern`,
        when: item.count === 1 ? `gemeldet am ${fmtDate(item.oldest)}` : `älteste vom ${fmtDate(item.oldest)}`,
        detail: 'Noch nicht erledigt. Ist es ein Mangel, ist die Miete gemindert, solange er besteht; kommen Sie mit der Beseitigung in Verzug, darf der Mieter ihn selbst beheben lassen und die Kosten verlangen. Erledigt tragen Sie die Meldung mit einer Arbeit oder direkt an der Meldung ein.',
        action: { label: 'Meldungen öffnen', tab: 'wartung', focus: { kind: 'requests' } },
      })
    }
    case 'openObjection':
      // #1016: kein Termin, das Gesetz nennt für die Antwort keinen; die verspätete mit Satz 6, ohne Rat, was zu tun ist.
      return row('open', {
        title: `Einwendung von ${item.tenantName}`,
        when: `eingegangen am ${date}`,
        detail: `Gegen die ${item.heating ? 'Heizkostenabrechnung' : 'Abrechnung'} ${item.label}, noch offen.${item.late ? ' Vermutlich ist sie verspätet: Sie kam nach dem Ende der Einwendungsfrist, gerechnet ab dem Versand und, wenn es auf ein Wochenende oder einen Feiertag fiel, bis zum nächsten Werktag (§ 193 BGB). Eine verspätete ist ausgeschlossen, außer der Mieter hat die Verspätung nicht zu vertreten (§ 556 Abs. 3 Satz 6 BGB).' : ''} Ist sie geklärt, setzen Sie sie auf „Erledigt“.`,
        action: { label: 'Einwendung öffnen', tab: 'abrechnung', period: item.period, focus: item.heating ? { kind: 'heatingObjections', id: item.heating } : OBJECTIONS_TARGET },
      })
    case 'claimLimitation': {
      // #1071: Ende der Verjährung nach § 548 Abs. 1 BGB; der Mieter nur im Text, kein Rat, wie zu handeln ist.
      const rule = item.rule === 'return'
        ? 'Ersatzansprüche wegen Veränderung oder Verschlechterung der Wohnung verjähren sechs Monate nach der Rückgabe (§ 548 Abs. 1 BGB).'
        : 'Betrifft die Forderung den Zustand der Wohnung, verjährt sie sechs Monate nach der Rückgabe (§ 548 Abs. 1 BGB), sonst später (§§ 195, 199 BGB).'
      const basis = item.returnBasis === 'end'
        ? 'Gerechnet ab dem Mietende; wurde die Wohnung an einem anderen Tag zurückgegeben, tragen Sie ihn am Mietverhältnis ein.'
        : 'Gerechnet ab dem eingetragenen Tag der Rückgabe.'
      return row(overdue ? 'overdue' : 'open', {
        title: `Forderung verjährt, ${item.unitName}`,
        when: overdue ? `am ${date} abgelaufen` : `Ende am ${date} (${dueText(item.date, today)})`,
        detail: `${item.label} gegen ${item.tenantName}, offen ${fmtEuro(item.openCents)}. ${rule} ${basis} ${CLAIM_REMINDER_NO_SUSPENSION}`,
        action: { label: 'Forderung öffnen', tab: 'mietkonto', focus: { kind: 'section', section: 'tenantClaims' } },
      })
    }
    case 'installment': {
      // #1036: Rate einer Ratenvereinbarung. Vereinbart ist ein Kalendertag; Verzug ohne Mahnung nur, wenn der Mieter die
      // Verspätung zu vertreten hat (§ 286 Abs. 2 Nr. 1, Abs. 4 BGB, Entwurf 2026-12-18-ratenzahlung-design.md).
      // Mit ausgelöster Verfallklausel (`lapsedOn`, Durchsicht S1) ist auch eine spätere Rate nicht mehr gestundet; Mietfuchs
      // rechnet weiter mit den einzelnen Raten (Entwurf, Punkt 4) und nennt nur, was die Klausel erlaubt, wie lapsedText.
      const late = today > (item.lastDay ?? item.date)
      const passed = overdue && !late
      const rule = late
        ? 'Vereinbart ist ein Kalendertag: Mit seinem Ablauf ist der Mieter ohne Mahnung in Verzug, sofern er die Verspätung zu vertreten hat (§ 286 Abs. 2 Nr. 1, Abs. 4 BGB).'
        : item.lapsedOn
          ? `Die Rate vom ${fmtDate(item.lapsedOn)} ist überfällig: Nach der Verfallklausel kann der ganze offene Rest verlangt werden, den das Fenster nennt.`
          : passed && item.lastDay ? `Der Tag ist kein Werktag: Zahlt der Mieter bis ${fmtDate(item.lastDay)}, ist das pünktlich (§ 193 BGB).`
          : 'Bis zu ihrem Tag ist die Rate gestundet und nicht anzumahnen.'
      const check = item.capped ? ` ${CAPPED_TEXT}` : ''
      return row(late ? 'overdue' : 'open', {
        ...(late ? { levelText: RATE_LATE } : {}),
        title: `Rate ${item.rate + 1} von ${item.count}, ${item.unitName}`,
        when: late ? `seit ${date} überfällig` : passed ? `war fällig am ${date}` : `fällig am ${date} (${dueText(item.date, today)})`,
        detail: `${item.label}, ${item.tenantName}: offen ${fmtEuro(item.openCents)}. ${rule}${check}`,
        action: { label: 'Ratenvereinbarung öffnen', tab: 'stammdaten', focus: { kind: 'installments', tenancyId: item.tenancyId } },
      })
    }
    case 'depositRate': {
      // Überfällig erst nach dem erwarteten Eingang, wie bei der Miete (shared/depositRates.ts); bis dahin „fällig“.
      const late = today > item.expectedBy
      const passed = overdue && !late
      const rule = late
        ? 'Laut den Kautionsbuchungen ist das nicht eingegangen; buchen Sie den Eingang im Fenster, wenn das Geld da ist.'
        : passed ? `Eine Überweisung vom Fälligkeitstag kann bis ${fmtDate(item.expectedBy)} dauern.`
        : 'Der Mieter darf die Kaution in drei Raten zahlen (§ 551 Abs. 2 BGB).'
      return row(late ? 'overdue' : 'open', {
        ...(late ? { levelText: RATE_LATE } : {}),
        title: `Kaution, Rate ${item.rate + 1} von ${item.count}, ${item.unitName}`,
        when: late ? `seit ${date} überfällig` : passed ? `war fällig am ${date}` : `fällig am ${date} (${dueText(item.date, today)})`,
        detail: `${item.tenantName}: offen ${fmtEuro(item.openCents)}. ${rule}${late && item.termination ? ` ${DEPOSIT_TERMINATION_TEXT}` : ''}`,
        action: { label: 'Kaution öffnen', tab: 'stammdaten', focus: { kind: 'deposit', tenancyId: item.tenancyId } },
      })
    }
    case 'custom': {
      const repeat = item.repeatMonths ? `, wiederholt sich ${item.repeatMonths === 1 ? 'jeden Monat' : `alle ${item.repeatMonths} Monate`}` : ''
      const scope = item.allProperties ? ' für alle Objekte' : ''
      return row(overdue ? 'overdue' : 'open', {
        title: `${item.title}${item.unitName ? ` (${item.unitName})` : ''}`,
        when: overdue ? `seit ${date}` : `am ${date} (${dueText(item.date, today)})`,
        detail: `Eigener Termin${scope}${repeat}.${item.note ? ` ${item.note}` : ''}`,
        action: { label: 'Termin öffnen', tab: 'wartung', focus: { kind: 'reminder', id: item.reminderId } },
      })
    }
    case 'unreadableDay': {
      // #1395: kein Termin, sondern die Bitte, den Tag zu berichtigen; nie „abgelaufen“.
      const when = `gespeichert ist „${item.stored}“, diesen Tag gibt es nicht`
      if (item.about === 'custom') return row('open', {
        title: `${item.title}${item.unitName ? ` (${item.unitName})` : ''}: Datum nicht lesbar`, when,
        detail: `Eigener Termin${item.allProperties ? ' für alle Objekte' : ''}. Ohne gültiges Datum erinnert Mietfuchs nicht an ihn, und er steht nicht im Kalender. Tragen Sie es im Termin bei „Am“ neu ein.`,
        action: { label: 'Termin öffnen', tab: 'wartung', focus: { kind: 'reminder', id: item.reminderId } },
      })
      if (item.about === 'loan') return row('open', {
        title: `Zinsbindung, ${item.label}: Datum nicht lesbar`, when,
        detail: 'Ohne gültiges Datum erinnert Mietfuchs nicht an das Ende der Zinsbindung, und es steht nicht im Kalender. Tragen Sie es beim Darlehen unter „Zinsbindung bis“ neu ein.',
        action: { label: 'Darlehen öffnen', tab: 'stammdaten:objekt', focus: { kind: 'loan', id: item.loanId } },
      })
      if (item.about === 'installment') return row('open', {
        title: `Rate ${item.rate + 1} von ${item.count}, ${item.unitName}: Datum nicht lesbar`, when,
        detail: `${item.label}, ${item.tenantName}: offen ${fmtEuro(item.openCents)}. Ohne gültiges Datum gilt die Rate nie als überfällig und steht nicht im Kalender. Tragen Sie es in der Vereinbarung über „✎ Bearbeiten“ neu ein.`,
        action: { label: 'Ratenvereinbarung öffnen', tab: 'stammdaten', focus: { kind: 'installments', tenancyId: item.tenancyId } },
      })
      return row('open', {
        title: `Forderung, ${item.unitName}: Datum nicht lesbar`, when,
        detail: `${item.label}, ${item.tenantName}: ${item.uncounted ? `${fmtEuro(item.openCents)}. ${UNCOUNTED_TEXT}` : `offen ${fmtEuro(item.openCents)}. Mietfuchs kann nicht sagen, wann sie verjährt.`} Tragen Sie das Datum im Mietkonto über „✎ Bearbeiten“ neu ein.`,
        action: { label: 'Forderung öffnen', tab: 'mietkonto', focus: { kind: 'section', section: 'tenantClaims' } },
      })
    }
  }
}

// Das Seitenfenster „Mieterhöhung“ des Mietverhältnisses in den Stammdaten.
const rentIncreaseAction = (label: string, tenancyId: string, increaseId?: string): UpcomingAction => ({ label, tab: 'stammdaten', focus: { kind: 'rentIncrease', tenancyId, ...(increaseId !== undefined ? { increaseId } : {}) } })

const doneAction = (ids: string[]): UpcomingAction => ({ label: 'Erledigt eintragen', tab: 'wartung', focus: { kind: 'dutyDone', ids } })

// Die Zeilen in der Reihenfolge des Servers (nach Tag). Prüfungen gleicher Pflicht und Art mit gleichem Tag und gleicher
// Stufe stehen in einer Zeile (Praxisrunde A: sechsmal dieselbe Prüfung bei sechs Wohnungen), an der Stelle der ersten.
export function upcomingRows(list: UpcomingDeadlines): UpcomingRow[] {
  return upcomingEntries(list).map((e) => e.row)
}

type DepositRateItem = Extract<UpcomingDeadline, { kind: 'depositRate' }>
// Jede Zeile mit dem Eintrag, für den sie steht (bei einer Zusammenfassung der erste). Die Übersicht über alle Objekte
// ordnet nach Tag und Art des Eintrags; nach Stelle gepaart verrutschte das, sobald Prüfungen zusammengefasst waren.
export function upcomingEntries(list: UpcomingDeadlines): { row: UpcomingRow; item: UpcomingDeadline }[] {
  const bundles = new Map<string, DutyItem[]>()
  const keyOf = dutyBundleKey
  for (const item of list.items) if (item.kind === 'duty') bundles.set(keyOf(item), [...(bundles.get(keyOf(item)) ?? []), item])
  const rows: { row: UpcomingRow; item: UpcomingDeadline }[] = []
  // Raten der Kaution (Bedienprüfung #1036, S2, S3): je Mieter eine Zeile für alles Überfällige mit seiner Summe und eine für
  // die nächste Rate. Die übrigen stehen im Fenster und im Kalender.
  const seenRates = new Set<string>()
  for (const item of list.items) {
    if (item.kind === 'depositRate') {
      const isLate = (d: DepositRateItem): boolean => list.today > d.expectedBy
      const key = `${item.tenancyId}:${isLate(item)}`
      if (seenRates.has(key)) continue
      seenRates.add(key)
      const late = isLate(item) ? list.items.filter((d): d is DepositRateItem => d.kind === 'depositRate' && d.tenancyId === item.tenancyId && isLate(d)) : [item]
      const first = rowOf({ ...item, openCents: late.reduce((a, d) => a + d.openCents, 0) }, list.today)
      rows.push({ item, row: late.length > 1 ? { ...first, title: `Kaution, ${late.length} Raten, ${item.unitName}` } : first })
      continue
    }
    if (item.kind !== 'duty') { rows.push({ row: rowOf(item, list.today), item }); continue }
    const group = bundles.get(keyOf(item)) ?? [item]
    if (group.length === 1) { rows.push({ row: rowOf(item, list.today), item }); continue }
    if (group[0] !== item) continue
    const first = rowOf({ ...item, unitName: null }, list.today)
    const count = dutyBundleCount(group)
    rows.push({ item, row: {
      ...first,
      id: `bundle:${item.id}`,
      title: `${item.title}, ${item.equipmentLabel}: ${count}`,
      action: { label: 'Prüfungen öffnen', tab: 'wartung', focus: { kind: 'duties' } },
      ...(item.byCommunity || !dutyDoneByWork(item.dutyId) ? {} : { done: doneAction(group.map((d) => d.dutyId)) }),
    } })
  }
  return rows
}

// Der erste Satz der Karte „Demnächst fällig“: Prüfungen und eigene Termine nennt er nur, wenn welche dastehen
// (Durchsicht K3); wer keine Ausstattung erfasst hat, liest den Satz von vorher.
export function upcomingIntro(rows: readonly Pick<UpcomingRow, 'id'>[], until: string): string {
  const maintenance = rows.some((r) => r.id.startsWith('duty:') || r.id.startsWith('bundle:') || r.id.startsWith('custom:') || r.id === 'dutiesMissingDate')
  const requests = rows.some((r) => r.id === 'requestsOpen')
  const loans = rows.some((r) => r.id.startsWith('loanFixedRate:'))
  const lost = rows.some((r) => r.id.startsWith('unreadableDay:'))
  const extra = andList([maintenance ? 'Prüfungen und eigene Termine' : null, requests ? 'offene Meldungen' : null, lost ? 'Einträge, deren Datum nicht lesbar ist' : null].filter((x) => x !== null))
  return `Abgelaufenes und was bis zum ${fmtDate(until)} endet, Eichfristen${loans ? ' und Zinsbindungen' : ''} ein Jahr vorher${extra ? `, dazu ${extra}` : ''}.`
}
