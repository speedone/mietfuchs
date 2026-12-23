// Die Übersicht „Ergebnis je Mieter“ (#773): die Gestalt, die die Route liefert und die Seite zeigt. **Nur Typen**: Zeilen,
// Summen und Datei baut server/src/tenantOverview.ts (Regel in CLAUDE.md: nach shared/ gehört, was beide Seiten brauchen).
// Die Übersicht rechnet nichts: Kosten, Vorauszahlungen und Ergebnis stehen in der Abrechnung (bei einer abgeschlossenen im
// eingefrorenen Stand), die neue Vorauszahlung im Anschreiben.

import type { AdjustWithheld } from './types.ts'

// Entwurf, abgeschlossen oder versendet: der Stand einer Abrechnung. Versand je Mieter (#699): `notSentTo` nennt die Mieter,
// an die sie noch nicht ging, während andere sie haben; `various`: an verschiedenen Tagen, `sentAt` ist der letzte.
export type OverviewState = { kind: 'draft' } | { kind: 'closed'; closedAt: string; notSentTo?: string[] } | { kind: 'sent'; closedAt: string; sentAt: string; various?: true }

// `announced`: der Brief kündigt eine neue Vorauszahlung an; `none`: es gibt ein Anschreiben, es kündigt nichts an (keine
// Anpassung gewählt oder der Betrag gilt schon); `noLetter`: kein Anschreiben (vor dem Anschreiben abgeschlossen).
export type OverviewAdjustment = 'announced' | 'none' | 'noLetter'

// Betriebskostenabrechnung des Objekts oder getrennte Heizkostenabrechnung einer Heizanlage (Weg d).
export type OverviewKind = 'operating' | 'heating'
// Was die Vorauszahlung der Zeile umfasst: alle Nebenkosten, nur die ohne Heizung (die Heizung rechnet getrennt ab) oder
// nur die Heizung (Zeile der Heizkostenabrechnung).
export type OverviewPrepaymentScope = 'all' | 'withoutHeating' | 'heating'

export type OverviewSettledRow = {
  settled: true
  kind: OverviewKind
  tenancyId: string
  tenantName: string
  unitName: string
  // Die Anlage bei einer Heizkostenabrechnung, sonst `null`.
  plantName: string | null
  // Die Beschriftung des Abrechnungszeitraums dieser Abrechnung („2025“, „2025/2026“) und der Zeitraum dieses Mieters
  // (bei Ein- oder Auszug kürzer).
  periodLabel: string
  periodFrom: string
  periodTo: string
  state: OverviewState
  // #1011: Mieternummer des eingefrorenen Anschreibens, nur bei einer abgeschlossenen Abrechnung mit Nummer im Stand.
  tenantNumber?: string
  // Eine OFFENE Abrechnung ohne Ergebnisreife hat kein Ergebnis und zählt nicht in die Summen: `running`, ihr Zeitraum bzw. die
  // Heizperiode läuft noch; `noCosts`, es sind noch keine Kosten erfasst (Kosten 0, Vorauszahlungen über 0). `errors`: eine
  // offene Heizkostenabrechnung mit Fehlern, das Ergebnis ist vorläufig. `undistributed` (#760): Ein Fehler nimmt Kosten aus
  // der Verteilung, die dieses Mietverhältnis getragen hätte; kein Ergebnis, keine Anpassung, nicht in den Summen.
  // Abgeschlossene Abrechnungen tragen nie eine Angabe.
  caveat: 'running' | 'noCosts' | 'errors' | 'undistributed' | null
  costsCents: number
  prepaymentCents: number
  // Wie in der Abrechnung: positiv ist ein Guthaben, negativ eine Nachzahlung.
  balanceCents: number
  prepaymentScope: OverviewPrepaymentScope
  adjustment: OverviewAdjustment
  // Das Mietverhältnis ist beendet (der Brief nennt es so).
  ended: boolean
  // Die monatliche Vorauszahlung vor der neuen: die Rate im Monat vor dem Beginn der neuen (was der Mieter zuletzt zahlt).
  // `null`, wo es sie nicht gibt; `beforeMissing`: Der Brief kündigt an, der Abschluss hat die bisherige Rate nicht festgehalten.
  beforeMonthlyCents: number | null
  beforeMissing: boolean
  newMonthlyCents: number | null
  // `new - before`, nur wenn beides bekannt ist.
  changeMonthlyCents: number | null
  // Der Monat (`JJJJ-MM`), ab dem die neue Vorauszahlung gilt.
  fromMonth: string | null
  // Bei zwei Staffeln (Heizung und übrige Nebenkosten): der Teil der Heizung vorher und neu, so benannt, wie die Abrechnung
  // ihn nennt (`secondPrepaymentLabel`).
  heatingBeforeCents: number | null
  heatingNewCents: number | null
  heatingLabel: string | null
  // #763, nur bei einer abgeschlossenen Abrechnung: was davon heute noch offen ist, aus der einen Stelle
  // (server/src/settlementClaims.ts), mit dem Vorzeichen von `balanceCents` (positiv: Guthaben noch zu erstatten, negativ:
  // Nachzahlung noch offen, 0: beglichen). Fehlt bei einer offenen Abrechnung und bei einem Ergebnis von 0. Nicht in der Datei.
  openBalanceCents?: number
  // #790 (abschließende Durchsicht K1): was davon sich mit dem Rückstand im Mietkonto ausgleicht, wie
  // `SettlementClaim.rentArrearsOffsetCents`. Fehlt ohne Ausgleich. Nicht in der Datei.
  openOffsetCents?: number
  // #762, Nachtrag Punkt 4: Der Brief kündigt keine Anpassung an, und das Mietverhältnis endet (`end`). `before`: der Monat,
  // vor dessen Beginn es endet, und deshalb lässt eine OFFENE Abrechnung die gewählte Anpassung weg (`endsBefore`, dieselbe
  // Regel wie das Anschreiben). `null` bei einer abgeschlossenen: Das Ende steht nur als Tatsache da, denn es kann nach dem
  // Abschluss eingetragen worden sein; über den zugestellten Brief sagt es dann nichts. Fehlt, wo es nichts zu sagen gibt.
  endNote?: { end: string; before: string | null }
  // #947, Durchsicht S1: Die Vorgabe der Vorlage hält den Vorschlag zurück (`adjustment` ist dann 'none'); der Grund aus dem
  // Brief (`StatementLetter.adjustment.withheld`). Fehlt sonst.
  withheld?: AdjustWithheld
  // Umsatzsteuer (#316, S1-6c, Spezifikation 5.8 Nr. 4): nur bei einem Mieter mit Umsatzsteuer (`Statement.charge`); dann ist
  // `costsCents` = netto + steuerfrei + Umsatzsteuer (`charge.costsCents`). Vorauszahlungen und Ergebnis netto und Steuer
  // über die ganze Vorauszahlung (vereinnahmt und offen), so dass netto + Steuer = `prepaymentCents` bzw. `balanceCents`.
  // `eInvoice`: ob zur Rechnung eine E-Rechnung gehört, `null` ohne Rechnung (vor S1-7 immer).
  vat?: {
    netCents: number; exemptCents: number; outputVatCents: number; prepaymentNetCents: number; prepaymentVatCents: number
    balanceNetCents: number; balanceVatCents: number; invoiceNumber: string | null; eInvoice: boolean | null
  }
}

// Warum ein Mietverhältnis keine Abrechnung hat, als festes Wort für die Datei.
export type OverviewReasonCode = 'Pauschale' | 'Inklusivmiete' | 'Nutzungswechsel'
export const OVERVIEW_REASON_CODES: readonly OverviewReasonCode[] = ['Pauschale', 'Inklusivmiete', 'Nutzungswechsel']
export type OverviewUnsettledRow = { settled: false; tenancyId: string; tenantName: string; unitName: string; reasonCode: OverviewReasonCode; reason: string }
export type OverviewRow = OverviewSettledRow | OverviewUnsettledRow

export type OverviewSums = { count: number; costsCents: number; prepaymentCents: number; creditCents: number; backPaymentCents: number; balanceCents: number }
// Betriebskosten und Heizkosten getrennt, dazu zusammen.
export type OverviewSplitSums = { operating: OverviewSums; heating: OverviewSums; total: OverviewSums }

export type OverviewPart = {
  propertyId: string
  propertyName: string
  // `null`: Im Jahr beginnt für dieses Objekt kein Abrechnungszeitraum.
  period: { key: string; from: string; to: string; label: string } | null
  // Der Stand der Betriebskostenabrechnung des Objekts; Heizkostenabrechnungen tragen ihren eigenen an der Zeile.
  state: OverviewState
  rows: OverviewRow[]
  sums: OverviewSplitSums
  // Was an diesem Objekt nicht zu lesen war, je ein Satz; die übrigen Objekte erscheinen trotzdem.
  problems: string[]
  // Weicht die heutige Rechnung vom Abschluss ab, ein Satz; sonst `null`.
  deviation: string | null
}

// #947: nur Mieter mit Guthaben bzw. mit Nachzahlung; Zeilen ohne Ergebnis (laufend, ausgeglichen, ohne Abrechnung) fallen weg.
export type OverviewResultFilter = 'credit' | 'backPayment'
export const OVERVIEW_RESULT_FILTERS: readonly OverviewResultFilter[] = ['credit', 'backPayment']

export type SettlementOverview = {
  scope: 'property' | 'all'
  // #947: gefiltert nach Guthaben bzw. Nachzahlung; fehlt ohne Filter
  result?: OverviewResultFilter
  // Das Abrechnungsjahr: das Jahr, in dem der Zeitraum beginnt.
  year: number
  parts: OverviewPart[]
  sums: OverviewSplitSums
}

// #760: der Satz zu nicht verteilten Kosten, in der Übersicht wie auf der Seite Abrechnung („unvollständig“).
export const UNDISTRIBUTED_NOTE = 'unvollständig: Kosten noch nicht verteilt'
