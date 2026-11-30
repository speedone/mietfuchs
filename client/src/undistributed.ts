// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt. Nimmt eine Position wegen eines Fehlers
// keinen Mieter auf (fehlender Bewertungsfaktor, Zwischenzähler ohne Ablesung …), steht ihr Betrag beim Vermieter mit dem
// Grund `noBasis`, und aus den Vorauszahlungen entsteht ein scheinbares Guthaben. Welche Position das ist, mit welchem
// Betrag (samt Übertrag aus dem Vorrat) und wen sie beteiligt hätte, sagt die Berechnung (`Settlement.undistributed`,
// calc.ts); die Oberfläche baut keine eigene Regel nach (Durchsicht A6: vorher zählte jeder Teil `noBasis`, sobald
// irgendein Fehler bestand, und jeder Mieter galt als betroffen). Nur bei einer offenen Abrechnung: Abgeschlossen hat der
// Vermieter trotz der Fehler bestätigt (#319), und was zugestellt wurde, druckt weiter wie zugestellt.
import { blockingErrors } from '../../shared/notices.ts'
import { fmtEuro } from './api'
import { noticesOf } from './notices'
import type { Notice, Settlement } from './types'

export type Undistributed = { cents: number; items: string[]; errors: Notice[] }

// `tenancyId`: nur die Positionen, die dieses Mietverhältnis beteiligt hätten; ohne alle.
export function undistributedOf(data: Pick<Settlement, 'undistributed' | 'notices' | 'warnings' | 'closed'>, tenancyId?: string): Undistributed | null {
  if (data.closed) return null
  const list = (data.undistributed ?? []).filter((u) => tenancyId === undefined || u.tenancyIds.includes(tenancyId))
  const cents = list.reduce((a, u) => a + u.cents, 0)
  if (list.length === 0 || cents === 0) return null
  const items: string[] = []
  // Zeilen ohne Position (Übertrag aus dem Vorrat, Abgrenzung) tragen eine Kennung mit „:“; genannt werden die Positionen.
  for (const u of list) if (!u.costItemId.includes(':') && !items.includes(u.description)) items.push(u.description)
  const codes = new Set(list.flatMap((u) => u.codes))
  return { cents, items, errors: blockingErrors(noticesOf(data)).filter((n) => codes.has(n.code)) }
}

// Die Positionen in Klammern, höchstens drei mit Namen.
export function undistributedItems(u: Pick<Undistributed, 'items'>): string {
  if (u.items.length === 0) return ''
  const named = u.items.slice(0, 3).map((d) => `„${d.trim() || 'ohne Beschreibung'}“`).join(', ')
  return ` (${named}${u.items.length > 3 ? ` und ${u.items.length - 3} weitere` : ''})`
}

// Der Satz der Rückfragen vor Druck und Abschluss.
export function undistributedSentence(u: Undistributed): string {
  return `Wegen dieser Fehler sind Kosten von ${fmtEuro(u.cents)} nicht auf die Mieter verteilt${undistributedItems(u)}. ` +
    'Sie stehen beim Vermieter, und das Ergebnis der betroffenen Mieter ist um diesen Teil zu günstig.'
}
