// Ein Eingang für die Belege (#765, Punkt 5). Abgelegt und ausgewertet wird nur noch im Eingang der Seite Belege; er
// kann alles, was die frühere Ablage der Seite Kosten konnte (Rechnungen, Zählerfotos, Kontoauszug erkennen, „Nur
// ablegen, ohne Auswertung“, ohne erreichbare KI nur speichern, offene Auswertungen vom Server, „Ohne Position“). Die
// Seite Kosten verweist mit einem Satz und „Zum Eingang“ dorthin und nennt, was dort für ihr Objekt und ihren Zeitraum
// ansteht. Eine Datei, die man auf die Seite Kosten zieht, geht in den Eingang (App.tsx, `dropToInbox`).
import { countOf } from '../../shared/wording.ts'
import { belongsTo, assessmentOf, type QueueEntry } from './evaluationQueue'
import type { AssessmentView } from './types'

export type InboxCounts = { busy: number; review: number }

// `busy`: Belege dieses Objekts und Zeitraums, die warten oder gerade ausgewertet werden. `review`: was im Eingang zu
// prüfen ist, also die offenen Auswertungen des Objekts (der Eingang zeigt sie alle, auch anderer Jahre), erkannte
// Zählerstände und gespeicherte Belege, deren Auswertung gescheitert ist. Eine Auswertung, die der Server schon als
// offen nennt und die zugleich als Eintrag der Warteschlange steht, zählt einmal.
export function inboxCounts(queue: readonly QueueEntry[], open: readonly AssessmentView[], propertyId: string | undefined, period: string | undefined): InboxCounts {
  const here = queue.filter((x) => belongsTo(x, propertyId, period))
  const openIds = new Set(open.filter((v) => v.open && (v.propertyId ?? propertyId) === propertyId).map((v) => v.id))
  let review = openIds.size
  for (const x of here) {
    if (x.status === 'gespeichert') { review++; continue }
    if (x.status !== 'fertig') continue
    if (x.result?.kind === 'zaehler') { review++; continue }
    const v = assessmentOf(x)
    if (v && v.open && !openIds.has(v.id)) { openIds.add(v.id); review++ }
  }
  const busy = here.filter((x) => x.status === 'wartend' || x.status === 'läuft').length
  return { busy, review }
}

const BELEG = (n: number) => countOf(n, 'Beleg', 'Belege')

// Der Satz der Seite Kosten und, wenn etwas ansteht, die Zeile dazu.
export function inboxReferral(c: InboxCounts): { text: string; status: string | null } {
  const text = 'Rechnungen als PDF oder Foto legen Sie im Eingang der Seite Belege ab. Dort wertet Mietfuchs sie aus, und Sie übernehmen sie als Kostenposition. Ziehen Sie eine Datei auf diese Seite, legt Mietfuchs sie dort ab.'
  const parts: string[] = []
  if (c.busy > 0) parts.push(`${BELEG(c.busy)} ${c.busy === 1 ? 'wird' : 'werden'} ausgewertet`)
  if (c.review > 0) parts.push(`${BELEG(c.review)} ${c.review === 1 ? 'ist' : 'sind'} zu prüfen`)
  return { text, status: parts.length > 0 ? `Im Eingang: ${parts.join(', ')}.` : null }
}

// Steht beim Ziehen auf die Seite Kosten ein Formular offen und wird der Wechsel abgelehnt, bleiben die Dateien liegen.
export const INBOX_DROP_REFUSED = 'Die Belege sind nicht abgelegt. Speichern oder schließen Sie zuerst das offene Formular und ziehen Sie sie dann erneut auf die Seite.'

// Nur ein Ziehen mit Dateien führt in den Eingang; gezogener Text oder ein Link nicht.
export const dragCarriesFiles = (dt: { types: readonly string[] | DOMStringList } | null | undefined): boolean =>
  !!dt && Array.from(dt.types as ArrayLike<string>).includes('Files')
