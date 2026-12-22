// Der Zustand der Filter und die Marken der gesetzten, als reine Regel (#1139). Hängt nicht an einer Tabelle: Listen
// reichen ihn aus useTableView herein, Berichte (#1144) aus einem gemeinsamen Zustand. Gezeichnet in components/FilterTools.tsx.
import { boundsText, setBounds, type FilterGroup, type RangeText, type TableRange } from './tableView'

export type FilterRange = Omit<TableRange<never>, 'value'>
export type FilterValue = { filters: readonly string[]; ranges?: Record<string, RangeText> }
// `note`: warum der Filter hier nicht gilt (Berichte, #1144); die Marke steht dann grau da, abwählbar bleibt sie
export type FilterMark = { kind: 'filter' | 'range'; id: string; label: string; note?: string }

export function filterMarks(groups: readonly FilterGroup[], ranges: readonly FilterRange[], value: FilterValue): FilterMark[] {
  return [
    ...groups.flatMap((g) => g.chips.filter((c) => c.pressed).map((c): FilterMark => ({ kind: 'filter', id: c.id, label: c.label }))),
    ...ranges.flatMap((r): FilterMark[] => {
      const b = setBounds(r, value.ranges?.[r.id])
      return b ? [{ kind: 'range', id: r.id, label: boundsText(r, b) }] : []
    }),
  ]
}
export function toggleFilter(value: FilterValue, id: string): FilterValue {
  return { ...value, filters: value.filters.includes(id) ? value.filters.filter((x) => x !== id) : [...value.filters, id] }
}
export function withRange(value: FilterValue, id: string, text: RangeText): FilterValue {
  return { ...value, ranges: { ...value.ranges, [id]: text } }
}
export function withoutMark(value: FilterValue, mark: FilterMark): FilterValue {
  if (mark.kind === 'filter') return { ...value, filters: value.filters.filter((x) => x !== mark.id) }
  const { [mark.id]: _drop, ...rest } = value.ranges ?? {}
  const { ranges: _all, ...bare } = value
  return Object.keys(rest).length > 0 ? { ...bare, ranges: rest } : bare
}
