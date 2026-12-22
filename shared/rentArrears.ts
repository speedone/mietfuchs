// Der mahnfähige Rückstand je Mietverhältnis aus dem Mietkonto eines Jahres (#991 Schritt 6, #1108): **eine Regel** für die
// Karte „Mietrückstände“ im Cockpit „Alle Objekte“ (client/src/overviewExtras.ts) und den Rückstand laut Mietkonto des
// Berichts „Leerstand und Mietausfall“ (server/src/vacancy.ts). Laufende Mietverhältnisse mit `arrearsCents`, Ausgezogene
// ohne Tag im Jahr mit `openCents` aus `carriedOnly`; nur Beträge über 0, größter zuerst. Gerechnet wird nichts.
import type { RentLedger } from './types.ts'

export type LedgerArrears = {
  tenancyId: string
  tenantName: string
  unitName: string
  cents: number
  // Tag des Auszugs bei einem Mietverhältnis, das im Jahr keinen Tag mehr hat, sonst null
  movedOut: string | null
}

// #1119: Mieten, die ein anderes Programm führt, kennt das Mietkonto nicht; „kein Rückstand“ wäre sonst geraten.
export const elsewhereArrearsNote = (names: readonly string[] = []): string =>
  `Ohne die Mieten${names.length > 0 ? ` von ${names.join(', ')}` : ''}, die Sie in einem anderen Programm einziehen.`

export function ledgerArrears(ledger: Pick<RentLedger, 'rows' | 'carriedOnly'>): LedgerArrears[] {
  const live = ledger.rows.filter((r) => r.arrearsCents > 0)
    .map((r) => ({ tenancyId: r.tenancyId, tenantName: r.tenantName, unitName: r.unitName, cents: r.arrearsCents, movedOut: null }))
  const carried = ledger.carriedOnly.filter((c) => c.openCents > 0)
    .map((c) => ({ tenancyId: c.tenancyId, tenantName: c.tenantName, unitName: c.unitName, cents: c.openCents, movedOut: c.end }))
  return [...live, ...carried].sort((a, b) => b.cents - a.cents)
}
