// Zwei Karten des Cockpits „Alle Objekte“ (#991, Schritt 6, Konzept Abschnitt 3): Mietrückstände und Belege, die im
// Eingang etwas brauchen, je Objekt. **Keine zweite Regel**: Der Rückstand ist der mahnfähige des Mietkontos
// (`arrearsCents` bzw. bei Ausgezogenen `openCents` aus `carriedOnly`, beide vom Server), die Zahl der Belege die des
// Eingangs (`inboxOpen`).
import type { RentLedger } from './types'
import { fmtEuro } from './api'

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

export function arrearsOf(propertyId: string, propertyName: string, ledger: RentLedger): ArrearsRow[] {
  const base = { propertyId, propertyName }
  const live = ledger.rows.filter((r) => r.arrearsCents > 0).map((r) => ({
    ...base, key: `${propertyId}:${r.tenancyId}`, tenancyId: r.tenancyId, tenantName: r.tenantName, unitName: r.unitName, cents: r.arrearsCents, movedOut: null,
  }))
  const carried = ledger.carriedOnly.filter((c) => c.openCents > 0).map((c) => ({
    ...base, key: `${propertyId}:${c.tenancyId}`, tenancyId: c.tenancyId, tenantName: c.tenantName, unitName: c.unitName, cents: c.openCents, movedOut: c.end,
  }))
  return [...live, ...carried].sort((a, b) => b.cents - a.cents)
}

export function arrearsTotalText(rows: readonly ArrearsRow[]): string {
  if (rows.length === 0) return 'Kein Mieter ist mit der Miete im Rückstand.'
  const sum = rows.reduce((s, r) => s + r.cents, 0)
  return `${rows.length === 1 ? '1 Mietverhältnis' : `${rows.length} Mietverhältnisse`} mit Rückstand, zusammen ${fmtEuro(sum)}.`
}

export const inboxLine = (total: number): string | null =>
  total <= 0 ? null : total === 1 ? '1 Eintrag im Eingang offen' : `${total} Einträge im Eingang offen`
