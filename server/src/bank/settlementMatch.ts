// Nachzahlung und Guthaben aus der abgeschlossenen Abrechnung am Betrag erkennen (#308). Rein.
//
// Fachliche Regeln (Issue #308 mit dem Kommentar dazu; 1 und 2 stehen in settlementClaims.ts):
// 1. und 2. (nur der aktuelle Abschluss; offen ist das Ergebnis abzüglich der Zahlungen der Art „Abrechnung“, die
//    älteste zuerst) stehen in settlementClaims.ts, der einen Stelle dafür (#763).
// 3. Vorgeschlagen wird nur bei genauem Betrag und nur, wenn genau eine Abrechnung passt; sonst kein Vorschlag (lieber
//    keiner als ein falscher). Der Vorschlag ist immer gelb: Der Vermieter prüft vor dem Buchen.
// 4. Ein Eingang ist eine Nachzahlung nur, wenn das Mietkonto sonst ausgeglichen ist (kein Rückstand nach der
//    Mietkonto-Logik mit Übertrag, #281); sonst könnte er ebenso gut Miete sein. Ein Ausgang an den Mieter in Höhe des
//    offenen Guthabens braucht das nicht: Miete zahlt der Vermieter nicht aus.

import { compareText } from '../apportion.ts'
import type { OpenSettlement } from '../settlementClaims.ts'

// Was offen ist, bestimmt allein settlementClaims.ts (#763); hier nur, ob ein Umsatz dazu passt.
export { balancesIn, closedBalancesOf, openSettlementsOf, type ClosedBalance, type OpenSettlement } from '../settlementClaims.ts'

// Das Mietkonto, soweit der Vorschlag es braucht, aus `rentLedger` (index.ts). `arrearsCents`: mahnfähiger Rückstand
// heute über alle Jahre. `uncertain`: Eine erteilte Abrechnung rechnet mehr Vorauszahlungen an, als gezahlt sind
// (`creditedAsPaid`); der Mieter schuldet dann außerhalb der Abrechnung, und ein Eingang könnte das sein. `month`: der
// Buchungsmonat (`overdue` = Status „offen“, also Rückstand), `null` ohne Zeile.
export type RentAccount = {
  arrearsCents: number
  uncertain: boolean
  month: { sollCents: number; paidCents: number; overdue: boolean } | null
}

export type SettlementMatch =
  | { type: 'settlement'; settlement: OpenSettlement }
  | { type: 'split'; rentCents: number; settlement: OpenSettlement }

// Kann der Umsatz vom Buchungstag zu dieser Abrechnung gehören? Erst nach dem Zeitraum und ab dem Versand, ohne
// Versanddatum ab dem Abschluss (Durchsicht PR #654, 1): Vorher kennt der Mieter den Betrag nicht. Ein Versand auf Papier
// vor dem Abschluss in Mietfuchs geht vor.
const eligible = (o: OpenSettlement, bookingDate: string): boolean =>
  compareText(o.periodTo, bookingDate) < 0 && compareText(o.sentAt ?? o.closedOn, bookingDate) <= 0

// Regel 3 und 4. `sollCents`: Monats-Soll des Buchungsmonats laut Mietkonto. Ein Betrag gleich dem Soll bleibt Miete, wie
// bisher (dann ist die Miete der wahrscheinlichere Grund, und die grüne Zuordnung ändert sich nicht).
export function matchSettlement(
  tx: { amountCents: number; bookingDate: string },
  open: readonly OpenSettlement[],
  account: RentAccount | null,
  sollCents: number | null,
): SettlementMatch | null {
  const candidates = open.filter((o) => o.openCents !== 0 && eligible(o, tx.bookingDate))
  if (tx.amountCents < 0) {
    const hits = candidates.filter((o) => o.openCents === tx.amountCents)
    return hits.length === 1 && hits[0] ? { type: 'settlement', settlement: hits[0] } : null
  }
  if (tx.amountCents <= 0 || account === null || account.uncertain || sollCents === tx.amountCents) return null
  const owed = candidates.filter((o) => o.openCents > 0)
  const exact = owed.filter((o) => o.openCents === tx.amountCents)
  const month = account.month
  // Miete + Nachzahlung: Die Miete des Buchungsmonats ist noch ganz offen, und außer ihr ist nichts im Rückstand.
  const splitPossible = month !== null && sollCents !== null && sollCents > 0 && month.sollCents === sollCents && month.paidCents === 0
  const split = splitPossible ? owed.filter((o) => o.openCents + sollCents === tx.amountCents) : []
  if (exact.length + split.length !== 1) return null
  if (exact[0]) return account.arrearsCents === 0 ? { type: 'settlement', settlement: exact[0] } : null
  const s = split[0]
  if (!s || month === null || sollCents === null) return null
  return account.arrearsCents === (month.overdue ? sollCents : 0) ? { type: 'split', rentCents: sollCents, settlement: s } : null
}
