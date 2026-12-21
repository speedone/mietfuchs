// Zwei Karten des Cockpits „Alle Objekte“ (#991, Schritt 6, Konzept Abschnitt 3): Mietrückstände und Belege, die im
// Eingang etwas brauchen, je Objekt. **Keine zweite Regel**: Der Rückstand ist der mahnfähige des Mietkontos
// (`arrearsCents` bzw. bei Ausgezogenen `openCents` aus `carriedOnly`, beide vom Server), die Zahl der Belege die des
// Eingangs (`inboxOpen`).
import type { RentLedger } from './types'
import { fmtEuro } from './api'
import { ledgerArrears } from '../../shared/rentArrears.ts'

export type ArrearsRow = {
  key: string
  propertyId: string
  propertyName: string
  tenancyId: string
  tenantName: string
  unitName: string
  cents: number
  // Tag des Auszugs bei einem Mietverhältnis, das im Jahr keinen Tag mehr hat, sonst null
  movedOut: string | null
}

// Die Regel steht in shared/rentArrears.ts; der Leerstand (#1108) nimmt sie für den Rückstand laut Mietkonto des Jahres.
export function arrearsOf(propertyId: string, propertyName: string, ledger: RentLedger): ArrearsRow[] {
  return ledgerArrears(ledger).map((a) => ({ key: `${propertyId}:${a.tenancyId}`, propertyId, propertyName, ...a }))
}

export function arrearsTotalText(rows: readonly ArrearsRow[]): string {
  if (rows.length === 0) return 'Kein Mieter ist mit der Miete im Rückstand.'
  const sum = rows.reduce((s, r) => s + r.cents, 0)
  return `${rows.length === 1 ? '1 Mietverhältnis' : `${rows.length} Mietverhältnisse`} mit Rückstand, zusammen ${fmtEuro(sum)}.`
}

export const inboxLine = (total: number): string | null =>
  total <= 0 ? null : total === 1 ? '1 Eintrag im Eingang offen' : `${total} Einträge im Eingang offen`
