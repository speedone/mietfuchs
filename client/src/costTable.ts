// Sortierung, Suche und Filter der Kostenpositionen (#1051, Entwurf Abschnitt 3). Ohne Sortierung und Eingrenzung bleibt
// die Liste je Beleg gruppiert; sortiert oder eingegrenzt steht sie flach (Kosten.tsx).
import type { CostItem, Unit } from '../../shared/types.ts'
import { isNotAllocable } from './types'
import { keyListText } from './costForm'
import { centsSearchText, type TableSpec } from './tableView'

export function costTableSpec(units: readonly Pick<Unit, 'id' | 'name'>[]): TableSpec<CostItem> {
  const list = [...units]
  return {
    key: (i) => i.id,
    text: (i) => [i.category, i.description, i.vendor ?? '', i.note ?? '', keyListText(i, list), centsSearchText(i.amountCents)].join(' '),
    columns: [
      { id: 'category', label: 'Kostenart', value: (i) => i.category, then: (i) => i.description },
      { id: 'description', label: 'Beschreibung', value: (i) => i.description },
      { id: 'key', label: 'Umlageschlüssel', value: (i) => keyListText(i, list) || null },
      { id: 'amount', label: 'Betrag', value: (i) => i.amountCents },
    ],
    filters: [
      { id: 'allocable', label: 'umlagefähig', group: 'Umlage', test: (i) => !isNotAllocable(i.category) },
      { id: 'not-allocable', label: 'nicht umlagefähig', group: 'Umlage', test: (i) => isNotAllocable(i.category) },
      { id: 'with-receipt', label: 'mit Beleg', group: 'Beleg', test: (i) => !!i.invoiceFile },
      { id: 'without-receipt', label: 'ohne Beleg', group: 'Beleg', test: (i) => !i.invoiceFile },
    ],
  }
}

// Die Summe der gezeigten Positionen mit derselben Ausnahme wie die Summe der Liste: Eine Position der laufenden
// Heizperiode zählt nicht (`running`), die Beschriftung sagt es dann.
export function shownSum(items: readonly CostItem[], shown: ReadonlySet<string>, running: (i: CostItem) => boolean): { count: number; cents: number; running: boolean } {
  const list = items.filter((i) => shown.has(i.id))
  return {
    count: list.length,
    cents: list.reduce((a, i) => a + (running(i) ? 0 : i.amountCents), 0),
    running: list.some(running),
  }
}
