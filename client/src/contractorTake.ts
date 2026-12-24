// „Mehrere übernehmen …“ (#1277), ohne DOM: die Zeilen des Fensters, die vorgeschlagenen Anschriften und was gespeichert wird.
// Ein möglicher Doppeleintrag (anderer Name, der dieselbe Firma sein kann) wird gezeigt und nie mit „Alle auswählen“
// angekreuzt. Was ähnlich ist, sagt allein `contractorSimilarKey` (shared/contractors.ts).
import { contractorKey, contractorProblem, contractorSimilarKey, type ContractorBatch } from '../../shared/contractors.ts'
import { issuerText, suggestedAddress, suggestionText, type AddressSuggestion, type ContractorInvoices, type FoundAddress } from '../../shared/contractorAddress.ts'
import type { Contractor, ContractorList } from '../../shared/types.ts'
import type { SelectionState } from './inboxSelection'
import { andList } from '../../shared/wording.ts'

// `directory`: schon im Verzeichnis, nur die Anschrift fehlt
export type TakeSource = 'work' | 'invoice' | 'directory'
export type TakeRow = { key: string; name: string; source: TakeSource; contractorId: string | null; similarTo: Contractor[]; similarNames: string[] }
export const SOURCE_TEXT: Record<TakeSource, string> = { work: 'Arbeit oder Schaden', invoice: 'Rechnung', directory: 'Verzeichnis, ohne Anschrift' }

export function takeRows(list: ContractorList): TakeRow[] {
  const near = new Map<string, Contractor[]>()
  for (const c of list.contractors) near.set(contractorSimilarKey(c.name), [...near.get(contractorSimilarKey(c.name)) ?? [], c])
  const names = [...list.suggestions.map((name) => ({ name, source: 'work' as const })), ...list.vendors.map((name) => ({ name, source: 'invoice' as const }))]
  const groups = new Map<string, string[]>()
  for (const { name } of names) groups.set(contractorSimilarKey(name), [...groups.get(contractorSimilarKey(name)) ?? [], name])
  return names.map(({ name, source }) => ({
    key: contractorKey(name), name, source, contractorId: null,
    similarTo: near.get(contractorSimilarKey(name)) ?? [],
    similarNames: (groups.get(contractorSimilarKey(name)) ?? []).filter((n) => n !== name),
  }))
}
// „Anschriften ergänzen …“: wer im Verzeichnis keine hat, zu wem es aber eine Rechnung gibt
export function addressRows(list: ContractorList, invoices: readonly ContractorInvoices[]): TakeRow[] {
  const missing = new Set(list.contractors.filter((c) => c.address === null).map((c) => c.id))
  return invoices.filter((i) => i.contractorId !== null && missing.has(i.contractorId))
    .map((i) => ({ key: i.key, name: i.name, source: 'directory', contractorId: i.contractorId, similarTo: [], similarNames: [] }))
}

// ---------- Anschriften ----------

export type RowAddress = AddressSuggestion & { ai?: { issuer: string | null; image: boolean } }
// Woher der Vorschlag kommt. Bei der KI auch, wen sie als Aussteller gelesen hat, wenn der Name ein anderer ist
export function sourceText(name: string, a: RowAddress): string {
  if (!a.ai) return suggestionText(name, a)
  return `Von der KI gelesen, bitte mit der Rechnung vergleichen.${issuerText(name, a.ai.issuer)}${a.ai.image ? ' Gelesen aus einem Bild, deshalb konnte Mietfuchs die Angabe nicht am Text prüfen.' : ''}`
}
// Je Zeile der Vorschlag: aus den XML-Dateien des Servers und den PDFs, die der Browser inzwischen gelesen hat
export function addressesOf(invoices: readonly ContractorInvoices[], fromPdf: Readonly<Record<string, FoundAddress | null>>, fromAi: Readonly<Record<string, RowAddress>> = {}): Map<string, RowAddress> {
  // Was eine E-Rechnung nennt, geht vor
  const out = new Map<string, RowAddress>(Object.entries(fromAi))
  for (const i of invoices) {
    const s = suggestedAddress([...i.addresses, ...i.pdfs.flatMap((p) => { const f = fromPdf[p.file]; return f ? [f] : [] })])
    if (s) out.set(i.key, s)
  }
  return out
}
// Was im Feld steht: das Getippte, sonst der Vorschlag
export const addressIn = (key: string, typed: Readonly<Record<string, string>>, found: ReadonlyMap<string, RowAddress>): string => typed[key] ?? found.get(key)?.address ?? ''

// ---------- Auswahl ----------

export const isDoubtful = (r: TakeRow): boolean => r.similarTo.length + r.similarNames.length > 0
const quoted = (names: readonly string[]) => andList(names.map((n) => `„${n}“`))
// `filled`: bei wem nur die Anschrift ergänzt wird, wenn so gewählt
export function doubtText(r: TakeRow, filled: Contractor | null = null): string {
  return [
    ...(r.similarTo.length > 0 ? [`Im Verzeichnis steht schon ${quoted(r.similarTo.map((c) => c.name))}. ${filled ? `Ergänzt wird nur ${r.similarTo.length > 1 ? `bei „${filled.name}“` : 'dort'} die Anschrift.` : `Ankreuzen legt „${r.name}“ zusätzlich an.`}`] : []),
    ...(r.similarNames.length > 0 ? [`Ähnlich in dieser Liste: ${quoted(r.similarNames)}. Kreuzen Sie nur an, was eine eigene Firma ist.`] : []),
  ].join(' ')
}
// Bei wem die Anschrift statt eines zweiten Eintrags ergänzt werden kann: im Verzeichnis und dort noch leer
export const fillTargets = (r: TakeRow): Contractor[] => r.similarTo.filter((c) => c.address === null)

// „Alle auswählen“ meint nur Zeilen ohne Zweifel, und im Verzeichnis nur die mit Anschrift: Ohne sie gäbe es nichts zu ergänzen
export const plainKeys = (rows: readonly TakeRow[], address: (key: string) => string): string[] =>
  rows.filter((r) => !isDoubtful(r) && (r.contractorId === null || address(r.key).trim() !== '')).map((r) => r.key)
export function takeState(plain: readonly string[], chosen: ReadonlySet<string>): SelectionState {
  const n = plain.filter((k) => chosen.has(k)).length
  return n > 0 && n === plain.length ? 'all' : chosen.size > 0 ? 'some' : 'none'
}
export function toggleAll(plain: readonly string[], chosen: ReadonlySet<string>): Set<string> {
  const next = new Set(chosen)
  const all = takeState(plain, chosen) === 'all'
  for (const k of plain) if (all) next.delete(k); else next.add(k)
  return next
}

// `targets`: je Zeile der Dienstleister, bei dem die Anschrift ergänzt wird statt anzulegen (`''`: zusätzlich anlegen)
export function takeBody(rows: readonly TakeRow[], chosen: ReadonlySet<string>, address: (key: string) => string, targets: Readonly<Record<string, string>>): { body: ContractorBatch } | { problems: string[] } {
  const problems: string[] = []
  const body: ContractorBatch = { create: [], fill: [] }
  const filled = new Set<string>()
  if (chosen.size === 0) return { problems: ['Bitte kreuzen Sie mindestens einen Namen an.'] }
  for (const r of rows) {
    if (!chosen.has(r.key)) continue
    const text = address(r.key).trim()
    const wrong = contractorProblem('address', text)
    if (wrong) { problems.push(`„${r.name}“, Anschrift: ${wrong}`); continue }
    const target = r.contractorId ?? (fillTargets(r).some((c) => c.id === targets[r.key]) ? targets[r.key] ?? null : null)
    if (target === null) {
      body.create.push({ name: r.name, ...(text === '' ? {} : { address: text }), ...(isDoubtful(r) ? { despiteSimilar: true as const } : {}) })
      continue
    }
    if (text === '') problems.push(`„${r.name}“: Bitte tragen Sie die Anschrift ein, die ergänzt werden soll, oder entfernen Sie das Häkchen.`)
    else if (filled.has(target)) problems.push(`„${r.name}“: Die Anschrift desselben Dienstleisters ergänzt schon eine andere Zeile.`)
    else { filled.add(target); body.fill.push({ id: target, values: { address: text } }) }
  }
  return problems.length > 0 ? { problems } : { body }
}
export const chosenText = (n: number): string => (n === 1 ? 'Ein Name ausgewählt' : `${n.toLocaleString('de-DE')} Namen ausgewählt`)
export function doubtNote(rows: readonly TakeRow[]): string {
  const n = rows.filter(isDoubtful).length
  return n === 0 ? '' : n === 1 ? 'Einen möglichen Doppeleintrag wählen Sie einzeln.' : `${n.toLocaleString('de-DE')} mögliche Doppeleinträge wählen Sie einzeln.`
}
export const UNDO_TEXT = 'Im Verlauf (Einstellungen, Reiter „Verlauf“) nehmen Sie das mit „Rückgängig …“ in einem Schritt zurück.'
