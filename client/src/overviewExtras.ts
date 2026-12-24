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
  // #1297: Es kann mehr offen sein, weil Kaltmiete fehlt; den Betrag nennt das Mietkonto. Allein damit steht der Mieter mit 0 da.
  more?: true
}

// Die Regel steht in shared/rentArrears.ts; der Leerstand (#1108) nimmt sie für den Rückstand laut Mietkonto des Jahres.
export function arrearsOf(propertyId: string, propertyName: string, ledger: RentLedger): ArrearsRow[] {
  const gaps = ledger.rentGaps ?? []
  const late = ledgerArrears(ledger)
  const only = gaps.filter((g) => !late.some((a) => a.tenancyId === g.tenancyId))
  return [...late, ...only.map((g) => ({ tenancyId: g.tenancyId, tenantName: g.tenantName, unitName: g.unitName, cents: 0, movedOut: g.end }))]
    .map((a) => ({ key: `${propertyId}:${a.tenancyId}`, propertyId, propertyName, ...a, ...(gaps.some((g) => g.tenancyId === a.tenancyId) ? { more: true as const } : {}) }))
}

export function arrearsTotalText(all: readonly ArrearsRow[]): string {
  const rows = all.filter((r) => r.cents > 0)
  if (rows.length === 0) return all.length > 0 ? 'Nach dem Mietkonto ist kein Mieter im Rückstand, es kann aber etwas offen sein.' : 'Kein Mieter ist mit der Miete im Rückstand.'
  const sum = rows.reduce((s, r) => s + r.cents, 0)
  const more = all.length - rows.length
  return `${rows.length === 1 ? '1 Mietverhältnis' : `${rows.length} Mietverhältnisse`} mit Rückstand, zusammen ${fmtEuro(sum)}${more === 0 ? '' : `; bei ${more === 1 ? 'einem weiteren' : `${more} weiteren`} möglich`}.`
}

export const inboxLine = (total: number): string | null =>
  total <= 0 ? null : total === 1 ? '1 Eintrag im Eingang offen' : `${total} Einträge im Eingang offen`
