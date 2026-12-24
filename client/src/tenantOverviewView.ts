// Die Zeilen der Übersicht „Ergebnis je Mieter“ (#773) für Bildschirm und Blatt: aus der Antwort des Servers die Texte, die
// beide zeigen; was über mehrere Objekte und mit Filter dasteht, sagt tenantResultsView.ts. Reine Funktionen ohne DOM und ohne Uhr (das heutige Datum kommt hinein); gerechnet wird
// nichts, Beträge und Zeilen stammen vom Server (server/src/tenantOverview.ts). Das Ergebnis steht in Worten über
// `resultText` der Seite Abrechnung, nie als Vorzeichen.
import { dayOfStamp } from '../../shared/today.ts'
import { fmtDate, fmtEuro } from './api'
import { andList } from '../../shared/wording.ts'
import { monthName } from '../../shared/monthlyInfo.ts'
import { withheldNote } from '../../shared/adjustRules.ts'
import type { OverviewRow, OverviewSettledRow, OverviewState } from '../../shared/tenantOverview.ts'
import { UNDISTRIBUTED_NOTE } from '../../shared/tenantOverview.ts'
import { endsBeforeText, resultText } from './settlementOverview'
import { offsetText } from './settlementClaimsView'

export const NO_VALUE = '-'

export type RowView =
  | {
    settled: true; key: string; kind: 'operating' | 'heating'; tenant: string; unit: string
    // Zeitraum des Mieters; bei einer Heizkostenabrechnung darunter die Heizperiode mit Stand und beim Mieter die Anlage
    period: string; periodNote: string | null; source: string | null
    costs: string; prepayments: string; prepaymentNote: string | null; result: string
    before: string; next: string; change: string; from: string; notes: string[]
  }
  | { settled: false; key: string; kind: 'none'; tenant: string; unit: string; reason: string }

export function standText(state: OverviewState): string {
  if (state.kind === 'draft') return 'Entwurf, noch nicht abgeschlossen'
  const closed = `abgeschlossen am ${fmtDate(dayOfStamp(state.closedAt))}`
  // #699: verschiedene Tage bzw. noch nicht an alle
  if (state.kind === 'sent') return `${closed}, ${state.various ? 'zuletzt ' : ''}versendet am ${fmtDate(state.sentAt)}`
  return `${closed}, noch nicht versendet${state.notSentTo ? ` an ${andList(state.notSentTo)}` : ''}`
}

// Der Stand in wenigen Worten, für die Zeile einer Heizkostenabrechnung.
export const standShort = (state: OverviewState): string =>
  state.kind === 'draft' ? 'Entwurf' : state.kind === 'sent' ? `${state.various ? 'zuletzt ' : ''}versendet am ${fmtDate(state.sentAt)}` : `abgeschlossen am ${fmtDate(dayOfStamp(state.closedAt))}`

// Die Änderung der Vorauszahlung je Monat in Worten, nie nur mit Vorzeichen.
export function changeText(cents: number | null): string {
  if (cents === null) return NO_VALUE
  if (cents === 0) return 'keine Änderung'
  return cents > 0 ? `Erhöhung um ${fmtEuro(cents)}` : `Senkung um ${fmtEuro(-cents)}`
}

// Was von einem abgeschlossenen Ergebnis heute offen ist (#763), mit dem Vorzeichen der Abrechnung.
// Eine zugeordnete Zahlung zählt ganz (Durchsicht B1): Nach dem Wiederöffnen mit kleinerem oder ohne Ergebnis wechselt der
// Rest das Vorzeichen; dann ist er kein Teil des Ergebnisses („davon“), sondern zurückzufordern bzw. zu erstatten.
export function openNote(balanceCents: number, openBalanceCents: number): string {
  if (openBalanceCents === 0) return balanceCents > 0 ? 'Guthaben erstattet' : balanceCents < 0 ? 'Nachzahlung beglichen' : 'ausgeglichen'
  const same = Math.sign(openBalanceCents) === Math.sign(balanceCents)
  // Größer als das Ergebnis ist der Rest kein „davon“ (zweite Durchsicht, 6): zugunsten des Vermieters nur mit einer
  // zugeordneten Auszahlung, zugunsten des Mieters auch mit nachgezahlten Vorauszahlungen (die Zeile kennt sie nicht).
  const part = same && Math.abs(openBalanceCents) <= Math.abs(balanceCents)
  if (openBalanceCents < 0) {
    return part ? `davon offen: ${fmtEuro(-openBalanceCents)}` : same ? `offen: ${fmtEuro(-openBalanceCents)} (mit einer zugeordneten Auszahlung)` : `zu viel ausgezahlt, zurückzufordern: ${fmtEuro(-openBalanceCents)}`
  }
  return part ? `davon noch zu erstatten: ${fmtEuro(openBalanceCents)}` : `noch zu erstatten: ${fmtEuro(openBalanceCents)}`
}

const SCOPE_NOTE = { all: null, withoutHeating: 'ohne Heizung', heating: 'nur Heizung' } as const

function settledView(r: OverviewSettledRow, key: string): RowView {
  // #760: nicht verteilte Kosten wie eine laufende Abrechnung ohne Ergebnis
  const running = r.caveat === 'running' || r.caveat === 'noCosts' || r.caveat === 'undistributed'
  const notes: string[] = []
  if (running) { /* kein Ergebnis, keine Anpassung */ } else if (r.adjustment === 'noLetter') notes.push('kein Anschreiben, keine Anpassung angekündigt')
  else if (r.adjustment === 'none' && r.withheld) notes.push(withheldNote(r.withheld))
  else if (r.adjustment === 'none' && r.endNote?.before) notes.push(endsBeforeText(r.endNote.end, r.endNote.before))
  else if (r.adjustment === 'none') notes.push(r.ended ? 'Mieter ausgezogen, der Brief kündigt keine Anpassung an' : 'Brief kündigt keine Anpassung an')
  // #762, Punkt 4: abgeschlossen nur als Tatsache; das Ende kann nach dem Abschluss eingetragen worden sein
  if (!running && r.adjustment === 'none' && r.endNote && r.endNote.before === null) notes.push(`Mietverhältnis endet laut Stammdaten am ${fmtDate(r.endNote.end)}`)
  if (r.caveat === 'errors') notes.push('Die Heizkostenabrechnung hat noch Fehler, das Ergebnis ist vorläufig')
  if (r.beforeMissing) notes.push('bisherige Vorauszahlung in diesem älteren Abschluss nicht gespeichert')
  // #763: Stand des Postens aus der einen Stelle des Servers, nur abgeschlossen
  if (r.openBalanceCents !== undefined) notes.push(openNote(r.balanceCents, r.openBalanceCents))
  // #790 (abschließende Durchsicht K1): der Ausgleich mit dem Rückstand im Mietkonto, mit den Worten der offenen Posten
  if (r.openBalanceCents !== undefined && (r.openOffsetCents ?? 0) > 0) {
    const offset = r.openOffsetCents ?? 0
    notes.push(offsetText(offset, Math.max(0, r.openBalanceCents - offset)))
  }
  // Bei zwei Staffeln beide Teile: der Teil der Heizung vorher und neu
  if (r.heatingNewCents !== null && r.heatingLabel !== null) {
    notes.push(`davon ${r.heatingLabel} ${r.heatingBeforeCents === null ? '' : `${fmtEuro(r.heatingBeforeCents)} bisher, `}${fmtEuro(r.heatingNewCents)} neu`)
  }
  return {
    settled: true, key, kind: r.kind, tenant: r.tenantName, unit: r.unitName,
    period: `${fmtDate(r.periodFrom)} – ${fmtDate(r.periodTo)}`,
    periodNote: r.kind === 'heating' ? `Heizperiode ${r.periodLabel}, ${standShort(r.state)}` : null,
    source: r.kind === 'heating' ? `Heizkostenabrechnung${r.plantName ? ` ${r.plantName}` : ''}` : null,
    costs: running ? NO_VALUE : fmtEuro(r.costsCents), prepayments: running ? NO_VALUE : fmtEuro(r.prepaymentCents), prepaymentNote: SCOPE_NOTE[r.prepaymentScope],
    // Eine laufende Heizperiode hat noch kein Ergebnis
    result: r.caveat === 'running' ? `${r.kind === 'heating' ? 'Heizperiode' : 'Zeitraum'} läuft noch` : r.caveat === 'noCosts' ? 'noch keine Kosten erfasst' : r.caveat === 'undistributed' ? UNDISTRIBUTED_NOTE : resultText(r.balanceCents),
    before: running || r.beforeMonthlyCents === null ? NO_VALUE : fmtEuro(r.beforeMonthlyCents), next: running || r.newMonthlyCents === null ? NO_VALUE : fmtEuro(r.newMonthlyCents),
    change: running ? NO_VALUE : changeText(r.changeMonthlyCents), from: running || r.fromMonth === null ? NO_VALUE : monthName(r.fromMonth), notes,
  }
}

export const rowView = (r: OverviewRow, key: string): RowView =>
  r.settled ? settledView(r, key) : { settled: false, key, kind: 'none', tenant: r.tenantName, unit: r.unitName, reason: `ohne Abrechnung: ${r.reason}` }
