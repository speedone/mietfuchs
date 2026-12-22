// Was Blatt, Datei und Meldung eines Berichts über die Auswahl sagen (#1144), einmal für alle Berichte. Genannt wird nur, was
// wirkt, und immer, welches Objekt fehlt.
import { listFilename } from './listExport'
import type { PrintList } from './printList'
import { effectiveText, GROUPING_LABELS, placeText, propertiesFact } from './reportFilter'
import type { ReportSelection } from './reportFilterState'
import { namesText } from './tenantResultsView'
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

// Dateinamen wie bei den Listen (`listFilename`): Titel, Objekte, Jahr oder Tag, also „Belegung-Alle-Objekte-2026-12-22.csv“. In
// der Datei steht kein Filter (Zeile 1 ist die Kopfzeile, so ist es zugesagt): Der Name sagt, dass gefiltert ist oder etwas fehlt.
// `only`: der bisherige Name, wo es nur ein Objekt gibt und seine Nennung nichts sagt.
export function reportFilename(title: string, tag: string, sel: Pick<ReportSelection, 'filter' | 'scope' | 'chosen' | 'properties'>, failed: readonly FailedPart[], only?: string): string {
  const base = only !== undefined && sel.properties.length <= 1 ? only : listFilename(title, placeText(sel.filter, sel.chosen), tag).replace(/\.csv$/, '')
  return `${[base, ...(effectiveText(sel.filter, sel.scope) !== '' ? ['gefiltert'] : []), ...(failed.length > 0 ? ['unvollständig'] : [])].join('-')}.csv`
}
// Die Meldung nach „Als CSV“: gefiltert wonach und was in der Datei fehlt, bei vielen Objekten gekürzt, sonst ragt sie aus dem Bild
export function exportedText(title: string, sel: ReportSelection, failed: readonly FailedPart[]): string {
  const narrowed = effectiveText(sel.filter, sel.scope)
  return `${title} als CSV exportiert.${narrowed !== '' ? ` Gefiltert: ${narrowed}.` : ''}${failed.length > 0 ? ` Nicht dabei: ${namesText(failed.map((f) => f.name))} (nicht geladen).` : ''}`
}
