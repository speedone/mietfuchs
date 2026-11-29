// #760 Punkt 1: Kosten, die ein Fehler der Berechnung aus der Verteilung nimmt. Nimmt eine Position wegen eines Fehlers
// keinen Mieter auf (fehlender Bewertungsfaktor, Zwischenzähler ohne Ablesung …), steht ihr Betrag beim Vermieter mit dem
// Grund `noBasis` (calc.ts), und aus den Vorauszahlungen entsteht ein scheinbares Guthaben. Erkannt wird das an dem, was
// die Berechnung liefert, nicht an einer eigenen Regel: Fehler sind die, die auch das Abschließen absichern
// (`blockingErrors`, #319), der Betrag ist die Summe der Teile `noBasis` in den Zeilen des Vermieters, samt Übertrag aus
// dem Vorrat (die Kosten des Zeitraums, wie sie verteilt würden). Nur bei einer offenen Abrechnung: Abgeschlossen hat der
// Vermieter trotz der Fehler bestätigt (#319), und was zugestellt wurde, druckt weiter wie zugestellt.
import { blockingErrors } from '../../shared/notices.ts'
import { fmtEuro } from './api'
import { noticesOf } from './notices'
import type { Notice, Settlement } from './types'

export type Undistributed = { cents: number; items: string[]; errors: Notice[] }

export function undistributedOf(data: Pick<Settlement, 'landlord' | 'notices' | 'warnings' | 'closed'>): Undistributed | null {
  if (data.closed) return null
  const errors = blockingErrors(noticesOf(data))
  if (errors.length === 0) return null
  let cents = 0
  const items: string[] = []
  for (const r of data.landlord.rows) {
    const part = (r.landlordParts ?? []).filter((p) => p.reason === 'noBasis').reduce((a, p) => a + p.cents, 0)
    if (part === 0) continue
    cents += part
    // Zeilen ohne Position (Übertrag aus dem Vorrat, Abgrenzung) tragen eine Kennung mit „:“; genannt werden die Positionen.
    if (!r.costItemId.includes(':') && !items.includes(r.description)) items.push(r.description)
  }
  return cents === 0 ? null : { cents, items, errors }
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
    'Sie stehen beim Vermieter, und das Ergebnis der Mieter ist um diesen Teil zu günstig.'
}
