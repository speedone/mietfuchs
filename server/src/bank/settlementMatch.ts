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

// `asLetter` (#790, vierte Durchsicht S1): Der Betrag ist die Nachzahlung laut Brief (`dueCents`), nicht der um nachgezahlte
// Vorauszahlungen geminderte Rest; der Mieter zahlt meist, was im Brief steht.
export type SettlementMatch =
  | { type: 'settlement'; settlement: OpenSettlement; asLetter?: true }
  | { type: 'split'; rentCents: number; settlement: OpenSettlement; asLetter?: true }
  // K1 der Durchsicht (#763): weniger als offen, Mietkonto des Monats ausgeglichen. `settlement` nur, wenn die Abrechnung
  // eindeutig ist (eine offene oder der Zweck nennt genau eine); sonst `null`, und die Zahlung folgt § 366 Abs. 2 BGB.
  | { type: 'partial'; settlement: OpenSettlement | null }

// Kann der Umsatz vom Buchungstag zu dieser Abrechnung gehören? Erst nach dem Zeitraum und ab dem Versand, ohne
// Versanddatum ab dem Abschluss (Durchsicht PR #654, 1): Vorher kennt der Mieter den Betrag nicht. Ein Versand auf Papier
// vor dem Abschluss in Mietfuchs geht vor.
const eligible = (o: OpenSettlement, bookingDate: string): boolean =>
  compareText(o.periodTo, bookingDate) < 0 && compareText(o.sentAt ?? o.closedOn, bookingDate) <= 0

// #790, vierte Durchsicht S1: Mit nachgezahlten Vorauszahlungen und noch ohne Zahlung zum Posten (der Rest ist genau das
// Ergebnis minus Nachgezahltes) ist auch die Nachzahlung laut Brief ein genauer Betrag. Gebucht tilgt sie die Nachzahlung
// ganz, und der Posten zeigt danach das Nachgezahlte als Betrag zugunsten des Mieters (settlementClaims.ts).
const byLetter = (o: OpenSettlement): boolean => {
  const later = o.laterPrepaymentCents ?? 0
  return later > 0 && o.dueCents > 0 && o.openCents === o.dueCents - later
}

// Regel 3 und 4. `sollCents`: Monats-Soll des Buchungsmonats laut Mietkonto. Ein Betrag gleich dem Soll bleibt Miete, wie
// bisher (dann ist die Miete der wahrscheinlichere Grund, und die grüne Zuordnung ändert sich nicht).
export function matchSettlement(
  tx: { amountCents: number; bookingDate: string; purpose?: string | null },
  open: readonly OpenSettlement[],
  account: RentAccount | null,
  sollCents: number | null,
): SettlementMatch | null {
  const candidates = open.filter((o) => (o.openCents !== 0 || byLetter(o)) && eligible(o, tx.bookingDate))
  if (tx.amountCents < 0) {
    // Auszuzahlen ist nur, was sich nicht mit dem Rückstand im Mietkonto ausgleicht (#790, `rentArrearsOffsetCents`).
    const hits = candidates.filter((o) => o.openCents < 0 && o.openCents + (o.rentArrearsOffsetCents ?? 0) === tx.amountCents)
    return hits.length === 1 && hits[0] ? { type: 'settlement', settlement: hits[0] } : null
  }
  if (tx.amountCents <= 0 || account === null || account.uncertain || sollCents === tx.amountCents) return null
  const owed = candidates.filter((o) => o.openCents > 0)
  // Je Posten die Beträge, die als ganze Nachzahlung gelten: der offene Rest, dazu die laut Brief (S1).
  const amounts = (o: OpenSettlement): { cents: number; asLetter: boolean }[] =>
    [...(o.openCents > 0 ? [{ cents: o.openCents, asLetter: false }] : []), ...(byLetter(o) ? [{ cents: o.dueCents, asLetter: true }] : [])]
  const hits = (extra: number) => candidates.flatMap((o) => amounts(o).filter((a) => a.cents + extra === tx.amountCents).map((a) => ({ o, asLetter: a.asLetter })))
  const exact = hits(0)
  const month = account.month
  // Miete + Nachzahlung: Die Miete des Buchungsmonats ist noch ganz offen, und außer ihr ist nichts im Rückstand.
  const splitPossible = month !== null && sollCents !== null && sollCents > 0 && month.sollCents === sollCents && month.paidCents === 0
  const split = splitPossible ? hits(sollCents) : []
  if (exact.length === 0 && split.length === 0) return partialMatch(tx, owed, account, sollCents)
  if (exact.length + split.length !== 1) return null
  const letter = (h: { asLetter: boolean }) => (h.asLetter ? { asLetter: true as const } : {})
  if (exact[0]) return account.arrearsCents === 0 ? { type: 'settlement', settlement: exact[0].o, ...letter(exact[0]) } : null
  const s = split[0]
  if (!s || month === null || sollCents === null) return null
  return account.arrearsCents === (month.overdue ? sollCents : 0) ? { type: 'split', rentCents: sollCents, settlement: s.o, ...letter(s) } : null
}

// K1 der Durchsicht (#763): Eine Teilzahlung auf eine offene Nachzahlung. Nur, wenn die Miete des Buchungsmonats ganz
// bezahlt ist, nichts im Rückstand steht, nicht mehr angerechnet als gezahlt ist (`uncertain`, oben ausgeschlossen) und
// der Betrag kleiner als offen ist; sonst kann er ebenso gut Miete sein. Immer gelb (am Aufrufer).
function partialMatch(tx: { amountCents: number; purpose?: string | null }, owed: readonly OpenSettlement[], account: RentAccount, sollCents: number | null): SettlementMatch | null {
  const month = account.month
  if (month === null || sollCents === null || month.paidCents < month.sollCents || account.arrearsCents !== 0) return null
  const fits = owed.filter((o) => o.openCents > tx.amountCents)
  if (fits.length === 0) return null
  if (fits.length === 1) return { type: 'partial', settlement: fits[0] ?? null }
  // Nennt der Zweck den Zeitraum genau einer offenen Abrechnung („Nebenkosten 2025“), ist es diese.
  const purpose = tx.purpose ?? ''
  const named = fits.filter((o) => {
    const period = o.label.replace(/^(Nachberechnung zur )?Abrechnung (Heizkosten )?/, '').replace(/ \(\d+\.\)$/, '')
    return new RegExp(`(^|[^0-9/])${period.replace('/', '\\/')}($|[^0-9/])`).test(purpose)
  })
  return { type: 'partial', settlement: named.length === 1 ? named[0] ?? null : null }
}
