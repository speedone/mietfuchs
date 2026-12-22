// Was Blatt, Datei und Meldung eines Berichts über die Auswahl sagen (#1144), einmal für alle Berichte. Genannt wird nur, was
// wirkt, und immer, welches Objekt fehlt.
import { fileNamePart } from '../../shared/exportNames.ts'
import type { PrintList } from './printList'
import { propertyName } from './propertyView'
import { effectiveText, GROUPING_LABELS, propertiesFact } from './reportFilter'
import type { ReportSelection } from './reportFilterState'
import type { FailedPart } from './useReportParts'

// Kopf des Blatts: Objekte, was der Bericht dazu sagt (Jahr, Zählweise), Filter, Gruppe und was fehlt
export function reportFacts(sel: ReportSelection, failed: readonly FailedPart[], own: PrintList['facts']): PrintList['facts'] {
  const narrowed = effectiveText(sel.filter, sel.scope)
  return [
    propertiesFact(sel.chosen, sel.listed.length),
    ...own,
    ...(narrowed !== '' ? [{ label: 'Filter', value: narrowed }] : []),
    ...(sel.grouping !== 'none' ? [{ label: 'Gruppiert nach', value: GROUPING_LABELS[sel.grouping] }] : []),
    ...(failed.length > 0 ? [{ label: 'Nicht geladen', value: failed.map((f) => f.name).join(', ') }] : []),
  ]
}

// Der Umfang im Dateinamen; `null`, wenn es das Objekt der Seitenleiste ist
export function placeTag(sel: Pick<ReportSelection, 'filter' | 'chosen' | 'current'>): string | null {
  const [first] = sel.chosen
  if (sel.chosen.length > 1) return sel.filter.properties.kind === 'all' ? 'Alle Objekte' : `${sel.chosen.length} Objekte`
  return first === undefined || first.id === sel.current?.id ? null : propertyName(first)
}
// In der Datei steht kein Filter (Zeile 1 ist die Kopfzeile, so ist es zugesagt): Der Name sagt, dass gefiltert ist oder etwas fehlt.
export function reportFilename(base: string, parts: readonly (string | null)[], sel: ReportSelection, failed: readonly FailedPart[]): string {
  const tags = [...parts, effectiveText(sel.filter, sel.scope) !== '' ? 'gefiltert' : null, failed.length > 0 ? 'unvollständig' : null]
  return `${[base, ...tags.filter((t): t is string => t !== null).map((t) => fileNamePart(t, 'Bericht'))].join('-')}.csv`
}
export function exportedText(title: string, sel: ReportSelection, failed: readonly FailedPart[]): string {
  const narrowed = effectiveText(sel.filter, sel.scope)
  return `${title} als CSV exportiert.${narrowed !== '' ? ` Gefiltert: ${narrowed}.` : ''}${failed.length > 0 ? ` Nicht dabei: ${failed.map((f) => f.name).join(', ')} (nicht geladen).` : ''}`
}
