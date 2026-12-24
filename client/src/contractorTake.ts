// „Mehrere übernehmen …“ (#1277), ohne DOM: die Zeilen des Fensters und was gespeichert wird. Ein möglicher Doppeleintrag
// (anderer Name, der dieselbe Firma sein kann) wird gezeigt und nie mit „Alle auswählen“ angekreuzt; wer ihn selbst ankreuzt,
// legt ihn zusätzlich an. Was ähnlich ist, sagt allein `contractorSimilarKey` (shared/contractors.ts).
import { contractorKey, contractorSimilarKey, type ContractorBatch } from '../../shared/contractors.ts'
import type { Contractor, ContractorList } from '../../shared/types.ts'
import type { SelectionState } from './inboxSelection'
import { andList } from '../../shared/wording.ts'

export type TakeSource = 'work' | 'invoice'
export type TakeRow = { key: string; name: string; source: TakeSource; similarTo: Contractor[]; similarNames: string[] }
export const SOURCE_TEXT: Record<TakeSource, string> = { work: 'Arbeit oder Schaden', invoice: 'Rechnung' }

export function takeRows(list: ContractorList): TakeRow[] {
  const near = new Map<string, Contractor[]>()
  for (const c of list.contractors) near.set(contractorSimilarKey(c.name), [...near.get(contractorSimilarKey(c.name)) ?? [], c])
  const names = [...list.suggestions.map((name) => ({ name, source: 'work' as const })), ...list.vendors.map((name) => ({ name, source: 'invoice' as const }))]
  const groups = new Map<string, string[]>()
  for (const { name } of names) groups.set(contractorSimilarKey(name), [...groups.get(contractorSimilarKey(name)) ?? [], name])
  return names.map(({ name, source }) => ({
    key: contractorKey(name), name, source,
    similarTo: near.get(contractorSimilarKey(name)) ?? [],
    similarNames: (groups.get(contractorSimilarKey(name)) ?? []).filter((n) => n !== name),
  }))
}
export const isDoubtful = (r: TakeRow): boolean => r.similarTo.length + r.similarNames.length > 0
export function doubtText(r: TakeRow): string {
  const quoted = (names: readonly string[]) => andList(names.map((n) => `„${n}“`))
  return [
    ...(r.similarTo.length > 0 ? [`Im Verzeichnis steht schon ${quoted(r.similarTo.map((c) => c.name))}. Ankreuzen legt „${r.name}“ zusätzlich an.`] : []),
    ...(r.similarNames.length > 0 ? [`Ähnlich in dieser Liste: ${quoted(r.similarNames)}. Kreuzen Sie nur an, was eine eigene Firma ist.`] : []),
  ].join(' ')
}

// „Alle auswählen“ meint nur die Zeilen ohne Zweifel
export const plainKeys = (rows: readonly TakeRow[]): string[] => rows.filter((r) => !isDoubtful(r)).map((r) => r.key)
export function takeState(rows: readonly TakeRow[], chosen: ReadonlySet<string>): SelectionState {
  const plain = plainKeys(rows)
  const n = plain.filter((k) => chosen.has(k)).length
  return n > 0 && n === plain.length ? 'all' : chosen.size > 0 ? 'some' : 'none'
}
export function toggleAll(rows: readonly TakeRow[], chosen: ReadonlySet<string>): Set<string> {
  const plain = plainKeys(rows)
  const next = new Set(chosen)
  const all = takeState(rows, chosen) === 'all'
  for (const k of plain) if (all) next.delete(k); else next.add(k)
  return next
}
export const takeBody = (rows: readonly TakeRow[], chosen: ReadonlySet<string>): ContractorBatch => ({
  create: rows.filter((r) => chosen.has(r.key)).map((r) => ({ name: r.name, ...(isDoubtful(r) ? { despiteSimilar: true as const } : {}) })),
  fill: [],
})
export const chosenText = (n: number): string => (n === 1 ? 'Ein Name ausgewählt' : `${n.toLocaleString('de-DE')} Namen ausgewählt`)
export function doubtNote(rows: readonly TakeRow[]): string {
  const n = rows.filter(isDoubtful).length
  return n === 0 ? '' : n === 1 ? 'Einen möglichen Doppeleintrag wählen Sie einzeln.' : `${n.toLocaleString('de-DE')} mögliche Doppeleinträge wählen Sie einzeln.`
}
export const UNDO_TEXT = 'Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das mit „Rückgängig …“ in einem Schritt zurück.'
