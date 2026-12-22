// Eigentumsübergang in den Berichten über mehrere Jahre (#1144): Was davor liegt, war Sache des vorigen Eigentümers. Der Satz nennt es,
// herausgerechnet wird nichts. `spans`: was gezeigt ist, ein Stichtag mit gleichem Anfang und Ende.
import { fmtDate } from './api'
import { namesText } from './tenantResultsView'

export type ShownSpan = { label: string; from: string; to: string }
export function ownershipNotes(what: 'Mieten' | 'Kosten' | 'Ergebnisse', ownedFrom: string | null, spans: readonly ShownSpan[]): string[] {
  if (ownedFrom === null || !spans.some((s) => s.from < ownedFrom)) return []
  const both = spans.filter((s) => s.from < ownedFrom && s.to >= ownedFrom).map((s) => s.label)
  return [`Vor dem Eigentumsübergang am ${fmtDate(ownedFrom)} sind es die ${what} des vorigen Eigentümers.${both.length > 0 ? ` Der Übergang fällt in den Zeitraum ${namesText(both)}.` : ''}`]
}

// Ab zwei Objekten ein Satz für alle; in welchen Zeitraum der Übergang fällt, steht im Abschnitt des Objekts. Ohne Abschnitte
// (`grouped` falsch) gibt es für die übrigen keinen anderen Ort, dann stehen alle Namen da.
export function ownershipSummary(what: Parameters<typeof ownershipNotes>[0], parts: readonly { name: string; ownedFrom: string | null; spans: readonly ShownSpan[] }[], grouped: boolean): string[] {
  const names = parts.flatMap(({ name, ownedFrom, spans }) => (ownedFrom !== null && ownershipNotes(what, ownedFrom, spans).length > 0 ? [`${name} (${fmtDate(ownedFrom)})`] : []))
  return names.length === 0 ? [] : [`Vor dem Eigentumsübergang sind es die ${what} des vorigen Eigentümers: ${grouped ? namesText(names) : names.join(', ')}.`]
}
