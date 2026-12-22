// Sätze, die mehrere Berichte über den Stand heute gleich sagen (#1145): archivierte Objekte stehen da, solange dort noch etwas offen
// ist, die übrigen sind genannt.
import { fmtDate } from './api'
import { namesText } from './tenantResultsView'

type Stock = { name: string; archivedOn: string | null }
export function archivedNotes(shown: readonly Stock[], left: readonly Stock[], several: boolean): string[] {
  const archived = shown.filter((p) => p.archivedOn !== null)
  const named = (list: readonly Stock[]): string => namesText(list.map((p) => `${p.name} (${fmtDate(p.archivedOn ?? '')})`))
  return [
    ...(archived.length > 0 ? [`Archiviert${several ? `: ${named(archived)}` : ` seit ${fmtDate(archived[0]?.archivedOn ?? '')}`}. Was noch offen ist, steht weiter hier.`] : []),
    ...(left.length > 0 ? [`Archiviert und nichts mehr offen, deshalb nicht gezeigt: ${named(left)}.`] : []),
  ]
}
