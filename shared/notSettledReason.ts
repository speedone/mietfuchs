import type { CostModel, NotSettled } from './types.ts'
import { euro } from './costItem.ts'

// Warum ein Mietverhältnis keine Abrechnung hat (Pauschale, Inklusivmiete, Nutzungswechsel). Beide Seiten nennen den
// Grund wortgleich: die Tabelle je Mieter der Seite Abrechnung und die Übersicht „Ergebnis je Mieter“ samt Datei.
const WORDS: Record<CostModel, string> = { settlement: 'abgerechnet', flatRate: 'als Pauschale', inclusive: 'in der Miete enthalten' }

export function notSettledReason(n: Pick<NotSettled, 'costModel' | 'heatingModel' | 'usageConflict'>): string {
  // Nutzungswechsel (Integrationsdurchsicht 0.13.0, S1): ganz in einer Zeit ohne Vermietung, keine Abrechnung.
  if (n.usageConflict) {
    const pre = n.usageConflict.prepaymentCents
    return 'ganz in einer Zeit, in der die Einheit nicht vermietet ist; keine Abrechnung' +
      (pre !== 0 ? `, Vorauszahlungen von ${euro(pre)} werden nicht angerechnet` : '')
  }
  const teile = [`Betriebskosten ${WORDS[n.costModel]}`]
  if (n.heatingModel !== 'settlement') teile.push(`Heizung ${WORDS[n.heatingModel]}`)
  return teile.join(', ')
}
