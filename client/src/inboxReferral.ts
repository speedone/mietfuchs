// Ein Eingang für die Belege (#765, Punkt 5). Abgelegt und ausgewertet wird nur noch im Eingang der Seite Belege; er
// kann alles, was die frühere Ablage der Seite Kosten konnte (Rechnungen, Zählerfotos, Kontoauszug erkennen, „Nur
// ablegen, ohne Auswertung“, ohne erreichbare KI nur speichern, offene Auswertungen vom Server, „Ohne Position“). Die
// Seite Kosten verweist mit einem Satz und „Zum Eingang“ dorthin und nennt, was dort für ihr Objekt und ihren Zeitraum
// ansteht. Eine Datei, die man auf die Seite Kosten zieht, geht in den Eingang (App.tsx, `dropToInbox`).
import { belongsTo, assessmentOf, type QueueEntry } from './evaluationQueue'
import type { AssessmentView } from './types'
import { inboxOf, type FolderFilter, type ReceiptCard } from './receipts'
import { withoutPosition } from './belegeView'

// `busy`: Belege dieses Objekts und Zeitraums, die warten oder ausgewertet werden. `total`: alles Offene des Eingangs, **dieselbe
// Zahl wie am Reiter „Eingang“** (BelegeEingang.tsx zählt mit dieser Funktion): was läuft, die offenen Auswertungen des
// Objekts (vom Server und aus der Schlange, je Auswertung einmal), die Einträge, die als eigene Karte stehen (Zählerstände,
// Fehler, Abgebrochenes, ein gespeicherter Beleg ohne Karte unter „Ohne Position“), und die Belege ohne Position.
export type InboxCounts = { busy: number; total: number }

export function inboxOpen(a: {
  queue: readonly QueueEntry[]
  open: readonly AssessmentView[]
  cards: readonly ReceiptCard[]
  filter: FolderFilter
  propertyId: string | undefined
  period: string | undefined
}): InboxCounts {
  const here = a.queue.filter((x) => belongsTo(x, a.propertyId, a.period))
  const isInvoice = (x: QueueEntry) => x.result?.kind === 'rechnung'
  const openIds = new Set(a.open.filter((v) => v.open && (v.propertyId ?? a.propertyId) === a.propertyId).map((v) => v.id))
  for (const x of here) {
    const v = assessmentOf(x)
    if (isInvoice(x) && x.status === 'fertig' && v?.open) openIds.add(v.id)
  }
  const free = withoutPosition(inboxOf([...a.cards], a.filter).here, a.queue, openIds).cards
  const freeFiles = new Set(free.map((c) => c.upload.file))
  const busy = here.filter((x) => x.status === 'wartend' || x.status === 'läuft').length
  const entries = here.filter((x) => {
    if (x.status === 'wartend' || x.status === 'läuft' || x.status === 'abgelegt' || x.status === 'übernommen') return false
    if (isInvoice(x) && x.status === 'fertig') return false
    if (x.status === 'gespeichert' && x.failure && !x.failure.meterPhoto && freeFiles.has(x.failure.file)) return false
    return true
  }).length
  return { busy, total: busy + entries + openIds.size + free.length }
}

// Der Satz der Seite Kosten und, wenn etwas ansteht, die Zeile dazu. `canDrag`: nur mit Zeigegerät (nicht am Handy) nennt
// der Satz das Ziehen.
export function inboxReferral(c: InboxCounts, canDrag: boolean): { text: string; status: string | null } {
  const text = 'Rechnungen als PDF oder Foto legen Sie im Eingang der Seite Belege ab. Dort wertet Mietfuchs sie aus, und Sie übernehmen sie als Kostenposition.' +
    (canDrag ? ' Ziehen Sie eine Datei auf diese Seite, legt Mietfuchs sie dort ab.' : '')
  if (c.total === 0) return { text, status: null }
  const head = c.total === 1 ? 'Im Eingang ist 1 Eintrag offen' : `Im Eingang sind ${c.total} Einträge offen`
  return { text, status: `${head}${c.busy > 0 ? `, davon ${c.busy} in der Auswertung` : ''}.` }
}

// Steht beim Ziehen auf die Seite Kosten oder bei „Beleg auswählen …“ ein Formular offen und wird der Wechsel abgelehnt,
// bleiben die Dateien liegen. Der Satz gilt für beide Wege, deshalb „ablegen“ und nicht „ziehen“.
export const INBOX_DROP_REFUSED = 'Die Belege sind nicht abgelegt. Speichern oder schließen Sie zuerst das offene Formular und legen Sie sie dann erneut ab.'

// Nur ein Ziehen mit Dateien führt in den Eingang; gezogener Text oder ein Link nicht.
export const dragCarriesFiles = (dt: { types: readonly string[] | DOMStringList } | null | undefined): boolean =>
  !!dt && Array.from(dt.types as ArrayLike<string>).includes('Files')
