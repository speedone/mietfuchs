// Ob eine Kostenposition einen Beleg hat: eine Regel für Oberfläche, Steuerarchiv und Schnittstelle (#170, #455, #1244).
import type { CostItem } from './types.ts'

type ReceiptItem = Pick<CostItem, 'id' | 'invoiceFile' | 'sourceId'>

// Ob eine Position einen Beleg hat: ihren eigenen oder einen, der nur über eine verknüpfte Zeile an ihr hängt
// (Belegbuchung); gezählt wird nur eine vorhandene Datei, ohne Dateiliste (`null`) jeder Verweis. Dieselbe Regel
// für Belegabdeckung, Cockpit und das Abzeichen am Register (Durchsicht von PR #449, K2).
//
// Eine aufgeteilte Rechnung (#455) ist mit einem Beleg belegt: Mit `parts` (aus `partsBySource`) deckt der Beleg
// eines Teils auch die übrigen Teile derselben Quelle, gleich in welchem Zeitraum sie stehen.
export function isItemCovered(c: ReceiptItem, present: ReadonlySet<string> | null, booked: ReadonlyMap<string, readonly string[]>, parts: ReadonlyMap<string, readonly ReceiptItem[]> = new Map()): boolean {
  const own = (x: ReceiptItem) => [x.invoiceFile, ...(booked.get(x.id) ?? [])].some((f) => !!f && (present === null || present.has(f)))
  return own(c) || (!!c.sourceId && (parts.get(c.sourceId) ?? []).some((x) => x.id !== c.id && own(x)))
}

// Die Teile je Quelle (#455), über alle Zeiträume; Positionen ohne Quelle fehlen.
export function partsBySource<C extends Pick<CostItem, 'sourceId'>>(items: readonly C[]): Map<string, C[]> {
  const out = new Map<string, C[]>()
  for (const c of items) if (c.sourceId) out.set(c.sourceId, [...(out.get(c.sourceId) ?? []), c])
  return out
}
