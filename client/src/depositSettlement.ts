// Die Aufstellung zum Auszug (#228, Teil 2), ohne DOM prüfbar (depositSettlement.test.ts). Sie zeigt, was mit der
// Kaution geschehen ist, den Einbehalt mit Grund und was auszuzahlen bleibt. Darunter als Orientierung die jüngste
// abgeschlossene Abrechnung des Mieters und die Zeiträume, deren Abrechnung noch aussteht. Kein Vorschlag und kein
// Prozentsatz für den Einbehalt: Die Rechtsprechung dazu ist nicht gelesen (Entwurf, Abschnitt Recht).
import { depositState } from '../../shared/deposit.ts'
import { fmtEuro } from './api'
import { demandCents } from './claimLetter'
import { depositKindText, signedCents } from './depositForm'
import type { DepositEntry, DepositStatementInfo, DepositStatementLast, Tenancy, TenantClaimView } from './types'

export type DepositSettlement = {
  rows: { label: string; cents: number; date: string; note?: string; printNote?: string }[]
  balanceCents: number
  // #1169: dem Erwerber übergeben, für den Satz im Brief
  handedOverCents?: number
  hold: { cents: number; note: string } | null
  payoutCents: number
  lastStatement: string | null
  // Die jüngste getrennte Heizkostenabrechnung einer Anlage (Weg d), wenn es eine gibt.
  lastHeatingStatement: string | null
  pending: string[]
  // #900: offene sonstige Forderungen des Mieters (ohne abgelöste), je Zeile mit offenem Betrag. Übersteigen sie, was von
  // der Kaution bleibt, nennt `beyondDeposit` den Rest als Forderung gegen den Mieter (Durchsicht S7), nicht als 0.
  claims: string[]
  beyondDeposit: string | null
  // Zu viel gezahlte Forderungen (Integrationsdurchsicht 0.27): eine Schuld des Vermieters, je Zeile mit Betrag, die Summe
  // und der Satz dazu. Sie mindern den Rest über der Kaution; Geld bewegen sie nicht (die Auszahlung bleibt Stand minus
  // Einbehalt), erstattet wird mit einer Buchung im Mietkonto. Wie der Saldo der letzten Abrechnung nur am Bildschirm.
  credits: string[]
  creditCents: number
  creditText: string | null
}

const ORDER: Record<DepositEntry['kind'], number> = { received: 0, interest: 1, applied: 2, refunded: 3, handedOver: 4 }

// `null`, solange das Mietende fehlt oder nach `today` liegt, und ohne Buchung (dann weiß Mietfuchs nicht, was wo liegt).
export function depositSettlement(
  tenancy: Pick<Tenancy, 'end' | 'depositCents' | 'depositStatus' | 'depositHoldCents' | 'depositHoldNote'>,
  entries: readonly DepositEntry[],
  info: DepositStatementInfo | undefined,
  today: string,
  claims: readonly (Pick<TenantClaimView, 'label' | 'openCents'> & Partial<Pick<TenantClaimView, 'superseded' | 'installmentPlanId' | 'installmentOverdueCents'>>)[] = [],
): DepositSettlement | null {
  if (tenancy.end === null || tenancy.end > today || entries.length === 0) return null
  const state = depositState(tenancy, entries)
  const rows = [...entries]
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    // Der Grund einer Verrechnung gehört auf das Blatt an den Mieter (Praxistest vor 0.18.0); andere Notizen nicht (G4).
    .map((e) => ({ label: depositKindText(e), cents: signedCents(e), date: e.date, ...(e.note ? { note: e.note } : {}), ...(e.note && e.kind === 'applied' ? { printNote: e.note } : {}) }))
  const balanceCents = Math.max(0, state.balanceCents)
  const holdCents = Math.min(tenancy.depositHoldCents ?? 0, balanceCents)
  const hold = holdCents > 0 ? { cents: holdCents, note: tenancy.depositHoldNote ?? '' } : null
  const last = info?.last
  const open = claims.filter((c) => !c.superseded && c.openCents > 0)
  // Nur der fällige Teil: Mit einer gestundeten Rate lässt sich nicht aufrechnen (§ 387 BGB, Durchsicht #1036, S2).
  const openCents = open.reduce((sum, c) => sum + demandCents(c), 0)
  const over = claims.filter((c) => !c.superseded && c.openCents < 0)
  const creditCents = over.reduce((sum, c) => sum - c.openCents, 0)
  const beyondCents = openCents - creditCents - balanceCents
  // Integrationsdurchsicht 0.27.0, S1: Geht die Erstattung mit der Kaution in einer Überweisung, ist sie im Kontoauszug ein
  // eigener Teil des Ausgangs (bankView.ts, CLAIM_REFUND_LABEL). Beides erfasst stünde sie doppelt im Mietkonto.
  const refund = 'die Erstattung erfassen Sie entweder im Mietkonto unter „Sonstige Forderungen“ mit „Erstattung anlegen“ oder beim Kontoauszug mit der Art „Forderung: Erstattung des zu viel Gezahlten“ (in einer Überweisung mit der Kaution als eigenen Teil), nicht beides.'
  // #791: mit dem offenen Rest aus den offenen Posten (#763), nicht nur dem Ergebnis
  // Der Rest kann das Vorzeichen wechseln (#790, Integrationsdurchsicht 0.21 S2): Nach dem Abschluss gezahlte
  // Vorauszahlungen stehen dem Mieter zu; hat er die Nachzahlung bezahlt, schuldet der Vermieter den Rest.
  // Mit nachgezahlten Vorauszahlungen ist der Rest kein Teil des Ergebnisses; „davon offen“ läse sich wie eine Zahlung
  // (Durchsicht S-b). Was sich mit dem Rückstand im Mietkonto ausgleicht, sagt die Zeile wie Mietkonto und Cockpit (K-d).
  const saldo = ({ balanceCents: b, openCents: open, laterCents = 0, offsetCents = 0 }: DepositStatementLast): string => {
    const offset = offsetCents <= 0 || open <= 0 ? ''
      : offsetCents >= open ? '; das gleicht sich mit dem Rückstand im Mietkonto aus' : `; davon gleichen sich ${fmtEuro(offsetCents)} mit dem Rückstand im Mietkonto aus`
    const turned = open === 0 || Math.sign(open) === Math.sign(b) ? null
      : open > 0 ? `jetzt schulden Sie dem Mieter ${fmtEuro(open)}` : `jetzt schuldet der Mieter Ihnen ${fmtEuro(-open)}`
    if (b === 0) return turned === null ? 'ausgeglichen' : `ausgeglichen; ${turned}${offset}`
    const result = b > 0 ? `Guthaben ${fmtEuro(b)}` : `Nachzahlung ${fmtEuro(-b)}`
    if (turned !== null) return `${result}, ${b > 0 ? 'ausgezahlt' : 'bezahlt'}; ${turned}${offset}`
    // Ein größerer Rest ohne nachgezahlte Vorauszahlungen kommt aus einer zugeordneten Zahlung, die ganz zählt (zweite
    // Durchsicht, 3): beim Guthaben eine Zahlung des Mieters, bei der Nachzahlung eine Auszahlung an ihn.
    const why = laterCents > 0 ? 'mit nachgezahlten Vorauszahlungen'
      : b > 0 ? 'mit einer Zahlung des Mieters, die dieser Abrechnung zugeordnet ist' : 'mit einer Auszahlung an den Mieter, die dieser Abrechnung zugeordnet ist'
    if (open !== 0 && (laterCents > 0 || Math.abs(open) > Math.abs(b))) return `${result}, offen ${fmtEuro(Math.abs(open))} (${why})${offset}`
    return `${result}, ${open === 0 ? 'erledigt' : open === b ? 'noch offen' : `davon offen ${fmtEuro(Math.abs(open))}`}${offset}`
  }
  return {
    rows,
    balanceCents,
    ...(state.handedOverCents > 0 ? { handedOverCents: state.handedOverCents } : {}),
    hold,
    payoutCents: balanceCents - holdCents,
    lastStatement: last ? `Betriebskostenabrechnung ${last.label}: ${saldo(last)}` : null,
    lastHeatingStatement: info?.lastHeating ? `Heizkostenabrechnung ${info.lastHeating.label}: ${saldo(info.lastHeating)}` : null,
    pending: (info?.pending ?? []).map((label) => `Abrechnung für ${label} ist noch nicht abgeschlossen`),
    claims: open.map((c) => `${c.label}: offen ${fmtEuro(c.openCents)}${demandCents(c) < c.openCents ? `, davon fällig ${fmtEuro(demandCents(c))} (Rest in Raten gestundet, noch nicht verrechenbar)` : ''}`),
    beyondDeposit: beyondCents > 0
      ? `Die ${open.some((c) => demandCents(c) < c.openCents) ? 'fälligen' : 'offenen'} Forderungen (${fmtEuro(openCents)})${creditCents > 0 ? ` abzüglich der zu viel gezahlten Beträge (${fmtEuro(creditCents)})` : ''} übersteigen, was von der Kaution bleibt (${fmtEuro(balanceCents)}). Verrechnen Sie, dann bleiben ${fmtEuro(beyondCents)} als Forderung gegen den Mieter offen.`
      : null,
    credits: over.map((c) => `${c.label}: zu viel gezahlt, zu erstatten ${fmtEuro(-c.openCents)}`),
    creditCents,
    creditText: creditCents === 0 ? null
      : openCents > 0
        ? `Auf Forderungen hat der Mieter ${fmtEuro(creditCents)} zu viel gezahlt; das schulden Sie ihm. Ziehen Sie es von den offenen Forderungen ab oder erstatten Sie es mit der Auszahlung; ${refund}`
        : `Auf Forderungen hat der Mieter ${fmtEuro(creditCents)} zu viel gezahlt; das schulden Sie ihm zusätzlich zur Kaution. Erstatten Sie es mit der Auszahlung; ${refund}`,
  }
}

// #1288: der Satz im Kautionsfenster zu einem Guthaben aus dem Mietkonto
export const rentCreditText = (cents: number): string =>
  `Der Mieter hat außerdem ${fmtEuro(cents)} mehr Miete gezahlt als bis zum Mietende vereinbart. Das steht ihm zusätzlich zur Kaution zu. Zahlen Sie es aus, tragen Sie es im Mietkonto als „Miete“ mit Minus ein, nicht hier.`

// Die Kautionen nach Auszug stehen seit #190 in shared/deposit.ts, denn der Server rechnet sie für „Demnächst fällig“.
export { depositsAfterMoveOut } from '../../shared/deposit.ts'

// Der Hinweis der Steuer (#228): Was im Jahr mit Schaden oder Sonstigem verrechnet wurde, steht nicht in den Einnahmen.
// Die Verrechnung mit Miete oder Abrechnung zählt dort schon über ihre Zahlung. Die steuerliche Einordnung eines
// einbehaltenen Schadensersatzes ist nicht belegt; deshalb nennt der Satz nur den Betrag.
export function depositAppliedText(entries: readonly DepositEntry[], year: number): string | null {
  const cents = entries
    // Mit einer Forderung verrechnet (#900) zählt die Steuer sie schon über ihre gebundene Zahlung, immer als Einnahme.
    .filter((e) => e.kind === 'applied' && (e.purpose === 'damage' || e.purpose === 'other') && !e.designatedClaim && e.date.startsWith(`${year}-`))
    .reduce((sum, e) => sum + e.amountCents, 0)
  return cents > 0 ? `Aus Kautionen einbehalten: ${fmtEuro(cents)}. Nach dem Bundesfinanzhof ist das eine Einnahme aus Vermietung (Urteil vom 11.07.2000, IX R 48/96); Mietfuchs zählt sie hier nicht mit. Tragen Sie sie selbst ein; was Sie davon reparieren lassen, sind Werbungskosten.` : null
}
