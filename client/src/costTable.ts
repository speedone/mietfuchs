// Sortierung, Suche und Filter der Kostenpositionen (#1051, Entwurf Abschnitt 3). Ohne Sortierung und Eingrenzung bleibt
// die Liste je Beleg gruppiert; sortiert oder eingegrenzt steht sie flach (Kosten.tsx).
import type { CostItem, Unit } from '../../shared/types.ts'
import { LABOR_35A_LABELS } from '../../shared/labor35a.ts'
import { isNotAllocable } from './types'
import { keyListText } from './costForm'
import { RUNNING_PERIOD_NOTE } from './heatingSettlementView'
import { centsSearchText, type TableSpec } from './tableView'

// `running`: Positionen der laufenden Heizperiode, die in keiner Summe zählen (wie im Fuß der Liste)
export function costTableSpec(units: readonly Pick<Unit, 'id' | 'name'>[], running: (i: CostItem) => boolean = () => false): TableSpec<CostItem> {
  const list = [...units]
  return {
    key: (i) => i.id,
    text: (i) => [i.category, i.description, i.vendor ?? '', i.note ?? '', keyListText(i, list), centsSearchText(i.amountCents)].join(' '),
    columns: [
      { id: 'category', label: 'Kostenart', value: (i) => i.category, then: (i) => i.description },
      { id: 'description', label: 'Beschreibung', value: (i) => i.description },
      { id: 'vendor', label: 'Rechnungssteller', value: (i) => i.vendor ?? null, in: ['print', 'csv'] },
      { id: 'key', label: 'Umlageschlüssel', value: (i) => keyListText(i, list) || null },
      { id: 'amount', label: 'Betrag', value: (i) => i.amountCents, format: 'cents' },
      { id: 'labor', label: 'davon Lohnanteil § 35a', value: (i) => i.labor35aCents || null, format: 'cents', in: ['csv'] },
      { id: 'paidOn', label: 'bezahlt am', value: (i) => i.paidOn ?? null, format: 'date', in: ['print', 'csv'] },
      { id: 'allocable', label: 'umlagefähig', value: (i) => (isNotAllocable(i.category) ? 'nein' : 'ja'), in: ['csv'] },
      { id: 'receipt', label: 'Beleg', value: (i) => (i.invoiceFile ? 'ja' : 'nein'), in: ['print', 'csv'] },
      { id: 'hint', label: 'Hinweis', value: (i) => (running(i) ? RUNNING_PERIOD_NOTE : null), in: ['print', 'csv'] },
      { id: 'note', label: 'Notiz', value: (i) => i.note ?? null, in: ['print', 'csv'] },
      // Neue Spalten nur am Ende, damit keine bestehende ihre Stelle wechselt.
      { id: 'laborKind', label: 'Art der Arbeitskosten', value: (i) => (i.labor35aCents ? LABOR_35A_LABELS[i.labor35aKind ?? 'ohneAngabe'] : null), in: ['csv'] },
    ],
    groupings: [
      { id: 'category', label: 'Kostenart', of: (i) => ({ key: i.category, label: i.category }) },
      { id: 'key', label: 'Umlageschlüssel', none: 'Ohne Umlageschlüssel', of: (i) => { const text = keyListText(i, list); return text ? { key: text, label: text } : null } },
      { id: 'allocable', label: 'Umlage', of: (i) => (isNotAllocable(i.category) ? { key: 'nein', label: 'nicht umlagefähig', order: 1 } : { key: 'ja', label: 'umlagefähig', order: 0 }) },
      { id: 'vendor', label: 'Rechnungssteller', none: 'Ohne Rechnungssteller', of: (i) => { const v = i.vendor?.trim(); return v ? { key: v, label: v } : null } },
    ],
    sums: [{
      label: 'Summe', format: 'cents', of: (items) => items.reduce((a, i) => a + (running(i) ? 0 : i.amountCents), 0),
      note: (items) => (items.some(running) ? 'ohne laufende Heizperiode' : null),
    }],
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
