// Der gezählte Zeitraum eines Objekts im Jahr: ab dem Eigentumsübergang (Anlage V, Z. 7) bis vor den Übergang beim Archivieren
// (`archivedOn`, Nutzen und Lasten gehen an diesem Tag über). Eine Regel für Leerstand (#1108) und Müllmeldung (#1144).
import type { Property } from './types.ts'

export type DaySpan = { from: string; to: string }

const MS_DAY = 86400000
const dayNumber = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / MS_DAY)
const isoOf = (n: number): string => new Date(n * MS_DAY).toISOString().slice(0, 10)
const validDay = (d: string | null | undefined): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayNumber(d)) && isoOf(dayNumber(d)) === d

// `until`: im laufenden Jahr nur bis zu diesem Tag (heute); `null`: das ganze Jahr. `null` als Ergebnis, wenn kein Tag zählt.
export function countWindow(property: Pick<Property, 'ownershipTransferOn' | 'archivedOn'>, year: number, until: string | null): DaySpan | null {
  let from = `${year}-01-01`
  let to = `${year}-12-31`
  if (until !== null && until < to) to = until
  const owned = property.ownershipTransferOn
  if (validDay(owned) && owned > from) from = owned
  const gone = property.archivedOn
  if (validDay(gone) && gone <= to) to = isoOf(dayNumber(gone) - 1)
  return from <= to ? { from, to } : null
}

// Warum ein Tag nicht zählt, überall gleich gesagt
export const NOT_COUNTED_REASON = 'vor dem Eigentumsübergang oder nach dem Archivieren'
