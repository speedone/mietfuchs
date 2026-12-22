// Sätze, die mehrere Berichte über den Stand heute gleich sagen (#1145): archivierte Objekte stehen da, solange dort noch etwas offen
// ist, die übrigen sind genannt. Wo nie eine Miete erfasst ist, weiß Mietfuchs das nicht und sagt es.
import { fmtDate } from './api'
import { namesText } from './tenantResultsView'

// `unknown`: Ob dort etwas offen ist, weiß Mietfuchs nicht; das sagt ein eigener Satz
type Stock = { name: string; archivedOn: string | null; unknown?: boolean }
const named = (list: readonly Stock[]): string => namesText(list.map((p) => `${p.name} (${fmtDate(p.archivedOn ?? '')})`))
// Archivierte, die nicht gezeigt sind; `why` der Grund
export const archivedLeftNote = (why: string, left: readonly Stock[]): string[] => (left.length > 0 ? [`Archiviert${why}: ${named(left)}.`] : [])
// Ohne eine erfasste Miete steht das ganze laufende Jahr offen; `names` leer bei einem Objekt, `when` in einem früheren Jahr dieses
export const neverRecordedNote = (names: readonly string[], when = 'des laufenden Jahres'): string =>
  `Noch keine Miete erfasst${names.length > 0 ? `: ${namesText(names)}` : ''}. Als Rückstand stehen dort alle fälligen Mieten ${when}. Ziehen Sie die Mieten in einem anderen Programm ein, geben Sie das am Objekt unter „Mieteinzug“ an.`
// Dasselbe, wo nichts offen steht: Ob das stimmt, weiß Mietfuchs dort nicht
export const unknownArrearsNote = (names: readonly string[]): string => `Keine Miete erfasst, ob etwas offen ist, weiß Mietfuchs nicht${names.length > 0 ? `: ${namesText(names)}` : ''}.`
export function archivedNotes(shown: readonly Stock[], left: readonly Stock[], several: boolean): string[] {
  const archived = shown.filter((p) => p.archivedOn !== null && p.unknown !== true)
  const [only] = shown
  if (!several && only && only.archivedOn !== null && only.unknown === true) return [`Archiviert seit ${fmtDate(only.archivedOn)}.`]
  return [
    ...(archived.length > 0 ? [`Archiviert${several ? `: ${named(archived)}` : ` seit ${fmtDate(archived[0]?.archivedOn ?? '')}`}. Was noch offen ist, steht weiter hier.`] : []),
    ...archivedLeftNote(' und nichts mehr offen, deshalb nicht gezeigt', left),
  ]
}
