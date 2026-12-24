// Mehrere Belege im Eingang auf einmal (#974, aus Diskussion #971): Unter „Ohne Position“ wählt man Belege aus und wendet
// „Per KI auswerten“, „Ist keine Rechnung“ oder Löschen auf alle an. Hier stehen die Regeln ohne Seite: was ausgewählt
// ist, wofür die Auswahl taugt, die Rückfrage zum Löschen und der Ablauf der Auswertung (Fortschritt, gesammelte Fehler,
// wann der Rest anhält). Die Seite (pages/BelegeEingang.tsx) zeigt nur.
import { failureSentence } from './aiFailure'
import { stopsBatch, type QueueEntry } from './evaluationQueue'
import type { ReceiptCard, ReceiptUpload } from './receipts'

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

// ---------- Auswahl ----------

export type SelectionState = 'none' | 'some' | 'all'

// Der Zustand von „Alle auswählen“: keiner, einige (Teilzustand) oder alle der gezeigten Belege
export function selectionState(selected: ReadonlySet<string>, files: readonly string[]): SelectionState {
  const n = files.filter((f) => selected.has(f)).length
  if (n === 0) return 'none'
  return n === files.length ? 'all' : 'some'
}

export function toggleFile(selected: ReadonlySet<string>, file: string): Set<string> {
  const next = new Set(selected)
  if (next.has(file)) next.delete(file)
  else next.add(file)
  return next
}

// Sind alle ausgewählt, hebt ein Klick die Auswahl auf; sonst (auch im Teilzustand) wählt er alle.
export function toggleAll(selected: ReadonlySet<string>, files: readonly string[]): Set<string> {
  return selectionState(selected, files) === 'all' ? new Set() : new Set(files)
}

// Was nicht mehr unter „Ohne Position“ steht (gelöscht, zugeordnet, wird ausgewertet, anderes Objekt oder Jahr), fällt
// aus der Auswahl. Unverändert bleibt es dieselbe Menge, damit kein neuer Zustand entsteht.
export function keepPresent(selected: ReadonlySet<string>, files: readonly string[]): ReadonlySet<string> {
  const present = new Set(files)
  if ([...selected].every((f) => present.has(f))) return selected
  return new Set([...selected].filter((f) => present.has(f)))
}

export const selectedCountText = (n: number): string => `${n} ${plural(n, 'Beleg', 'Belege')} ausgewählt`
export const selectAllLabel = (n: number): string => `Alle auswählen (${n})`

// ---------- Wofür die Auswahl taugt ----------

// Ausgewertet wird, was noch keine offene Auswertung hat (die steht mit „Weiter prüfen“ da); auch ein gespeicherter
// Beleg, dessen Auswertung gescheitert ist (ein neuer Versuch). „Ist keine Rechnung“ wie am einzelnen Beleg: keine offene
// Auswertung und kein Zählerfoto.
// `unsaved`: Belege, deren Objekt oder Jahr an der Karte geändert und nicht gespeichert ist. Ausgewertet würden sie mit dem
// Objekt und Jahr der Seite, nicht mit dem, was an der Karte steht; der Knopf am Beleg ist dann gesperrt
// (`PLACEMENT_FIRST`), die Auswahl übergeht sie und sagt es (`unsavedText`).
export function bulkPlan(cards: readonly ReceiptCard[], selected: ReadonlySet<string>, unsaved: ReadonlySet<string> = new Set()): {
  chosen: ReceiptUpload[]; evaluate: ReceiptUpload[]; unsaved: ReceiptUpload[]; document: ReceiptUpload[]
} {
  const chosen = cards.filter((c) => selected.has(c.upload.file)).map((c) => c.upload)
  const unevaluated = chosen.filter((u) => !u.assessment?.open)
  return {
    chosen,
    evaluate: unevaluated.filter((u) => !unsaved.has(u.file)),
    unsaved: unevaluated.filter((u) => unsaved.has(u.file)),
    document: unevaluated.filter((u) => u.kind !== 'meterPhoto'),
  }
}

export const unsavedText = (n: number): string => (n === 0 ? '' : n === 1
  ? '1 Beleg hat ungespeicherte Angaben zu Objekt oder Jahr und wurde nicht ausgewertet. Speichern oder verwerfen Sie sie zuerst.'
  : `${n} Belege haben ungespeicherte Angaben zu Objekt oder Jahr und wurden nicht ausgewertet. Speichern oder verwerfen Sie sie zuerst.`)

// Ein schon ausgewerteter Beleg bleibt bei beiden Aktionen außen vor (ein Zählerfoto steht nie unter „Ohne Position“).
export const skipText = (n: number): string => (n === 0 ? '' : n === 1
  ? '1 Beleg ist schon ausgewertet und wird mit „Weiter prüfen“ geprüft; er bleibt außen vor.'
  : `${n} Belege sind schon ausgewertet und werden mit „Weiter prüfen“ geprüft; sie bleiben außen vor.`)

// Eine Rückfrage für alle. Gelöscht wird in einem Schritt (POST /api/uploads/delete), also steht es als ein Eintrag im
// Verlauf, und ein „Rückgängig“ holt alle zurück.
export function deleteQuestion(n: number): { title: string; message: string } {
  return n === 1
    ? { title: 'Beleg löschen?', message: 'Der ausgewählte Beleg wird aus den Belegen entfernt und in den Papierkorb gelegt. Zurückholen können Sie ihn im Verlauf.' }
    : { title: `${n} Belege löschen?`, message: `Die ${n} ausgewählten Belege werden aus den Belegen entfernt und in den Papierkorb gelegt. Zurückholen können Sie sie im Verlauf mit einem Schritt.` }
}

export type DeleteResult = { deleted: string[]; inUse: string[]; missing: string[] }

export function deleteResultText(r: DeleteResult, nameOf: (file: string) => string): string {
  const parts: string[] = []
  const n = r.deleted.length
  parts.push(n === 0 ? 'Nichts gelöscht.' : n === 1
    ? 'Beleg gelöscht. Der Verlauf holt ihn aus dem Papierkorb zurück.'
    : `${n} Belege gelöscht. Der Verlauf holt sie aus dem Papierkorb zurück.`)
  if (r.inUse.length > 0) {
    parts.push(`Nicht gelöscht, weil ${plural(r.inUse.length, 'er an einer Kostenposition oder einem Darlehen hängt', 'sie an einer Kostenposition oder einem Darlehen hängen')}: ${r.inUse.map(nameOf).join(', ')}.`)
  }
  if (r.missing.length > 0) parts.push(`Nicht mehr vorhanden: ${r.missing.map(nameOf).join(', ')}.`)
  return parts.join(' ')
}

// ---------- „Per KI auswerten“ für die Auswahl ----------

// Die Belege gehen alle als eine Gruppe in die eine Warteschlange der App, die sie nacheinander auswertet
// (evaluationQueue.ts); der Eingang führt nur die Kennungen der Einträge dieser Auswahl und liest ihren Stand. Scheitert
// ein Beleg an sich (zu lange, unlesbar), läuft der Rest weiter und der Fehler wird gesammelt. Scheitert es an der KI
// selbst (`stopsBatch`), hält die Schlange den Rest der Gruppe an, auch wenn der Eingang nicht mehr offen ist.

export type BatchStatus = {
  total: number
  // nicht mehr wartend oder laufend (auch: aus der Liste genommen, zählt dann als abgebrochen)
  done: number
  ok: number
  cancelled: number
  failures: { fileName: string; text: string }[]
  // Der Satz, warum der Rest anhält, oder null
  stop: string | null
  // Kennungen, die noch warten (beim Anhalten und Abbrechen)
  waiting: number[]
  running: number[]
}

export function batchStatus(ids: readonly number[], entries: readonly QueueEntry[]): BatchStatus {
  const byId = new Map(entries.map((x) => [x.id, x]))
  const s: BatchStatus = { total: ids.length, done: 0, ok: 0, cancelled: 0, failures: [], stop: null, waiting: [], running: [] }
  for (const id of ids) {
    const x = byId.get(id)
    if (x?.status === 'wartend') { s.waiting.push(id); continue }
    if (x?.status === 'läuft') { s.running.push(id); continue }
    s.done++
    if (x?.status === 'abgelegt') continue
    // Nicht mehr in der Schlange (angehalten oder entfernt) heißt: nicht ausgewertet, der Beleg steht unter „Ohne Position“
    if (!x || x.status === 'abgebrochen') s.cancelled++
    else if (x.status === 'gespeichert' && x.failure) {
      s.failures.push({ fileName: x.fileName, text: failureSentence(x.failure) })
      if (s.stop === null && stopsBatch(x.failure.reason)) s.stop = failureSentence(x.failure)
    } else if (x.status === 'fehler') s.failures.push({ fileName: x.fileName, text: x.error ?? 'Die KI konnte den Beleg nicht auswerten.' })
    else s.ok++
  }
  return s
}

export const batchDone = (s: BatchStatus): boolean => s.done === s.total

export function batchProgressText(s: BatchStatus): string {
  if (!batchDone(s)) return `Per KI auswerten: ${s.done} von ${s.total} erledigt`
  const head = s.stop ? `Per KI auswerten angehalten: ${s.stop}` : 'Per KI auswerten:'
  if (s.ok === s.total) {
    return `${head} ${s.ok} ${plural(s.ok, 'Beleg ausgewertet. Er steht', 'Belege ausgewertet. Sie stehen')} unter „Zu prüfen“.`
  }
  const failed = s.failures.length
  const rest = [failed > 0 ? `${failed} nicht ausgewertet` : '', s.cancelled > 0 ? `${s.cancelled} abgebrochen` : ''].filter(Boolean)
  return `${head} ${s.ok} von ${s.total} ${plural(s.total, 'Beleg', 'Belegen')} ausgewertet${rest.length ? `, ${rest.join(', ')}` : ''}. Nicht ausgewertete und abgebrochene Belege stehen weiter unter „Ohne Position“.`
}
