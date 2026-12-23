// Schlüssel an Wohnung und Objekt (#1198) im Formular: Zeilen aus dem Bestand und zurück, Meldungen je Feld. Die Grenzen stehen
// in shared/lockKeys.ts, der Server prüft dieselben.
import type { LockKey } from '../../shared/types.ts'
import { cleanLockKeyKind, LOCK_KEY_COUNT_MAX, LOCK_KEY_KIND_MAX, lockKeyId } from '../../shared/lockKeys.ts'
import type { Problem } from './formProblems'

// `saved`: aus dem Bestand; leert jemand ihre Art, ist das eine fehlende Angabe und kein stilles Löschen
export type LockKeyRow = { kind: string; count: string; saved?: true }
export type LockKeyField = `lockKey.${number}.${'kind' | 'count'}`
export const lockKeyField = (i: number, part: 'kind' | 'count'): LockKeyField => `lockKey.${i}.${part}`

export const lockKeyRows = (keys: readonly LockKey[] | undefined): LockKeyRow[] => (keys ?? []).map((k) => ({ kind: k.kind, count: String(k.count), saved: true }))

/** Leere neue Zeilen zählen nicht; `null` heißt keine Schlüssel. */
export function lockKeysBody<F extends string>(rows: readonly LockKeyRow[], problems: Problem<F | LockKeyField>[]): LockKey[] | null {
  const keys: LockKey[] = []
  rows.forEach((r, i) => {
    const kind = cleanLockKeyKind(r.kind)
    const text = r.count.trim()
    if (kind === '' && !r.saved && (text === '' || text === '1')) return
    const where = `Schlüssel, Zeile ${i + 1}`
    const count = /^\d{1,3}$/.test(text) ? Number(text) : 0
    if (kind === '') problems.push({ field: lockKeyField(i, 'kind'), short: 'Bezeichnung fehlt', text: `${where}: Geben Sie an, wofür der Schlüssel ist, etwa Haustür.` })
    else if (kind.length > LOCK_KEY_KIND_MAX) problems.push({ field: lockKeyField(i, 'kind'), short: 'Zu lang', text: `${where}: Die Bezeichnung hat höchstens ${LOCK_KEY_KIND_MAX} Zeichen.` })
    else if (keys.some((k) => lockKeyId(k.kind) === lockKeyId(kind))) problems.push({ field: lockKeyField(i, 'kind'), short: 'Steht schon da', text: `${where}: „${kind}“ steht schon in der Liste. Bitte fassen Sie beide Zeilen zusammen.` })
    if (text === '') problems.push({ field: lockKeyField(i, 'count'), short: 'Anzahl fehlt', text: `${where}: Geben Sie die Anzahl ein.` })
    else if (count < 1) problems.push({ field: lockKeyField(i, 'count'), short: 'Keine Anzahl', text: `${where}: Geben Sie eine ganze Zahl von 1 bis ${LOCK_KEY_COUNT_MAX} ein.` })
    keys.push({ kind, count })
  })
  return keys.length > 0 ? keys : null
}
