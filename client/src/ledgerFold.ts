// Mietkonto je Mieter einklappbar (#765, Punkt 9). Bei fünf Mietern war die Seite rund 5.900 px lang. Offen steht von
// selbst nur die Karte, an der etwas zu tun ist (`needsAttention`): Rückstand, keine Kaltmiete hinterlegt, Übertrag
// eines Rückstands aus dem Vorjahr, ein Monat, dessen Fälligkeit verstrichen ist, ein Hinweis mit Aufforderung (Monat
// laut Verwendungszweck außerhalb, Vorauszahlung, die die Abrechnung als gezahlt anrechnet). Die übrigen zeigen
// zugeklappt eine Zeile mit Soll, gezahlt und Stand (`foldSummary`) und das Abzeichen im Kopf wie bisher.
//
// Die Wahl des Nutzers gilt je Sitzung, je Objekt und Jahr (sessionStorage, kein Feld am Server) und geht der
// Voreinstellung vor; „Alle öffnen“/„Alle schließen“ setzt jede Karte. Ein Sprung auf ein Mietverhältnis (Abrechnung,
// Cockpit) öffnet es. Gedruckt wird alles (die Seite blendet nur am Bildschirm aus).
import { fmtEuro } from './api'
import { RENT_UNKNOWN_STATUS, closingLines, dueLine, noRentOf, notDemandableNotes, fullyElsewhere, ownSollCents, rentElsewhereText, rentTransferText, withoutRentAfterTransfer } from './ledgerView'
import type { RentLedgerRow } from './types'

export type FoldChoice = 'open' | 'closed'
export type FoldState = Record<string, FoldChoice>

export function needsAttention(row: RentLedgerRow, asOf: string | undefined, possiblyMore = false): boolean {
  if (possiblyMore) return true
  if (noRentOf(row) === 'missing') return true
  if (row.arrearsCents > 0) return true
  if (row.openingBalanceCents < 0 || row.rentUnknown) return true
  if ((row.designatedOutside?.length ?? 0) > 0) return true
  if ((row.offsetMissed?.length ?? 0) > 0) return true
  if (notDemandableNotes(row.notDemandable ?? []).some((n) => n.level === 'warning')) return true
  return dueLine(row, asOf)?.tone === 'red'
}

export function foldSummary(row: RentLedgerRow, year: number): string {
  const stand = closingLines(row, year)[0]
  const elsewhere = rentElsewhereText(row, year)
  if (elsewhere !== null && fullyElsewhere(row)) return elsewhere
  const transfer = rentTransferText(row)
  if (transfer !== null && withoutRentAfterTransfer(row) && row.paidYearCents === 0 && row.closingBalanceCents === 0) return transfer
  return `Soll ${fmtEuro(ownSollCents(row))} · gezahlt ${fmtEuro(row.paidYearCents)} · ${row.rentUnknown ? RENT_UNKNOWN_STATUS : `Stand 31.12.${year}: ${fmtEuro(stand?.cents ?? row.closingBalanceCents)}`}${elsewhere === null ? '' : `. ${elsewhere}`}`
}

export const isFolded = (state: FoldState, tenancyId: string, attention: boolean): boolean =>
  state[tenancyId] === undefined ? !attention : state[tenancyId] === 'closed'

export const toggleAll = (ids: readonly string[], choice: FoldChoice): FoldState => Object.fromEntries(ids.map((id) => [id, choice]))

export const foldKey = (propertyId: string | undefined, year: number): string => `mietfuchs.mietkonto-karten.${propertyId ?? '-'}.${year}`

export function readFold(key: string): FoldState {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return {}
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, FoldChoice] => e[1] === 'open' || e[1] === 'closed'))
  } catch {
    return {}
  }
}

export function writeFold(key: string, state: FoldState): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(state))
  } catch { /* ohne Speicher gilt die Wahl nur bis zum Neuladen */ }
}

// Wer im Rückstand ist (Nacharbeit #765): Die Karten bleiben in der Reihenfolge des Servers, denn so steht das Mietkonto
// auch im Druck und so kennt man es; eine Zeile darüber nennt die Mietverhältnisse mit Rückstand, mit Sprung.
export function arrearsList(rows: readonly RentLedgerRow[]): { tenancyId: string; label: string }[] {
  return rows.filter((r) => r.arrearsCents > 0).map((r) => ({ tenancyId: r.tenancyId, label: `${r.tenantName} (${r.unitName}): ${fmtEuro(r.arrearsCents)}` }))
}
