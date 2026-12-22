// „Liste drucken“ und „Als CSV exportieren“ (#1140, Entwurf 2026-12-19-tabellen-design.md, Schritt 4): genau die gezeigte,
// sortierte und gruppierte Liste, erzeugt aus den Spalten der Liste (tableView.ts). Rein: Das Blatt zeichnet
// components/ListPrint.tsx, gespeichert wird über download.ts. Die Datei folgt der Form aller CSV-Dateien von Mietfuchs
// (docs/daten-backup.md): BOM, Semikolon, CRLF, deutsche Zahlen, Formelschutz.
import { csvField, euro, textField } from '../../shared/csv.ts'
import { fileNamePart } from '../../shared/exportNames.ts'
import { fmtArea, fmtDate, fmtEuro } from './api'
import { activeRanges, boundsText, columnIn, groupHead, groupingOf, groupTable, sumsText, type TableColumn, type TableResult, type TableSpec, type TableState } from './tableView'
import { andList } from '../../shared/wording.ts'
import type { PrintList } from './printList'

export type ListView<R> = { spec: TableSpec<R>; state: TableState; result: TableResult<R> }
// Ein Teil der Liste mit eigener Überschrift (laufende und frühere Mietverhältnisse); `rows` in der gezeigten Reihenfolge
export type ListSection<R> = { title: string | null; rows: readonly R[] }
export type ListPlan = {
  columns: { id: string; label: string; num: boolean }[]
  sections: { title: string | null; groups: { key: string; head: string | null; rows: { key: string; cells: string[] }[] }[]; notes: string[] }[]
  // Erläuterungen zu den gezeigten Zeilen (`TableSpec.footnotes`)
  notes: string[]
  count: number
  // Die Summen über alles, was auf dem Blatt steht
  total: string | null
  groupedBy: string | null
  sortedBy: string | null
}

const numberText = (n: number): string => n.toLocaleString('de-DE', { maximumFractionDigits: 3 })
// Ohne Tausenderpunkt und ohne Rechenreste („0,30000000000000004“)
const numberCell = (n: number): string => String(Number(n.toFixed(3))).replace('.', ',')

const valueOf = <R>(c: TableColumn<R>, r: R): string | number | null => (c.show ?? c.value)(r)

function printText<R>(c: TableColumn<R>, r: R): string {
  const v = valueOf(c, r)
  if (v === null) return ''
  if (typeof v === 'string') return c.format === 'date' && v !== '' ? fmtDate(v) : v
  return c.format === 'cents' ? fmtEuro(Math.round(v)) : c.format === 'area' ? fmtArea(v) : numberText(v)
}
function csvText<R>(c: TableColumn<R>, r: R): string {
  const v = valueOf(c, r)
  if (v === null) return ''
  if (typeof v === 'string') return textField(c.format === 'date' && v !== '' ? fmtDate(v) : v)
  return csvField(c.format === 'cents' ? euro(Math.round(v)) : numberCell(v))
}
const csvLabel = <R>(c: TableColumn<R>): string => `${c.label}${c.format === 'cents' ? ' (EUR)' : c.format === 'area' ? ' (m²)' : ''}`

// Die Teile mit ihren Gruppen, nur Gezeigtes ohne die Wohnung, die nur als Rahmen ihrer Zimmer steht (sie zählt nirgends).
type PartGroup<R> = { key: string; label: string; head: string | null; rows: readonly R[] }
type Part<R> = { title: string | null; rows: readonly R[]; groups: readonly PartGroup<R>[] }
function parts<R>({ spec, state, result }: ListView<R>, sections: readonly ListSection<R>[]): Part<R>[] {
  return sections.map((s) => {
    const rows = s.rows.filter((r) => result.counted.has(spec.key(r)))
    const groups: PartGroup<R>[] = groupTable(spec, state, result, rows)?.map((g) => ({ key: g.key, label: g.label, head: groupHead(g), rows: g.rows }))
      ?? [{ key: '', label: '', head: null, rows }]
    return { title: s.title, rows, groups }
  }).filter((s) => s.rows.length > 0)
}
// Ob eine Spalte in jeder Zeile wörtlich sagt, was im Kopf ihrer Gruppe steht („Objekt“). „vermietet seit …“ unter „Vermietet“
// sagt mehr und bleibt.
const saysGroup = <R>(c: TableColumn<R>, label: string, list: readonly Part<R>[]): boolean =>
  c.label === label && list.every((s) => s.groups.every((g) => g.rows.every((r) => printText(c, r) === g.label)))
// Dasselbe für die Überschrift eines Teils („Süd“ über den Kautionen des Objekts Süd); ohne Überschrift sagt keine etwas.
const saysSection = <R>(c: TableColumn<R>, list: readonly Part<R>[]): boolean =>
  list.every((s) => s.title !== null && s.rows.every((r) => printText(c, r) === s.title))
const whole = <R>(view: ListView<R>): ListSection<R>[] => [{ title: null, rows: view.result.rows }]

// Sätze, die in jeder Zeile eines Teils stehen: Sie kommen einmal darunter statt in jede Zeile.
const sharedParts = <R>(spec: TableSpec<R>, rows: readonly R[]): string[] => {
  const [first, ...rest] = rows
  if (first === undefined || rest.length === 0) return []
  return spec.columns.flatMap((c) => (c.parts?.(first) ?? []).filter((s) => rest.every((r) => c.parts?.(r).includes(s))))
}

// `merge`: siehe `ListInfo.merge`; gezählt und summiert werden die einzelnen Zeilen.
export function listPlan<R>(view: ListView<R>, sections: readonly ListSection<R>[] = whole(view), merge: (rows: readonly R[]) => readonly R[] = (rows) => rows): ListPlan {
  const { spec, state } = view
  const list = parts(view, sections).map((s) => {
    const groups = s.groups.map((g) => ({ ...g, printed: merge(g.rows) }))
    return { ...s, groups, shared: sharedParts(spec, groups.flatMap((g) => g.printed)) }
  })
  const cell = (c: TableColumn<R>, r: R, shared: readonly string[]): string => (c.parts ? c.parts(r).filter((s) => !shared.includes(s)).join(' ') : printText(c, r))
  const all = list.flatMap((s) => s.rows)
  const grouping = groupingOf(spec, state)
  // Auf dem Papier entfällt, was in keiner Zeile steht oder schon im Kopf der Gruppe („Objekt“) oder des Teils; in der Datei bleibt die Spalte, damit ihre Form gleich bleibt.
  const columns = spec.columns.filter((c) => columnIn(c, 'print') && !(grouping !== null && saysGroup(c, grouping.label, list)) && !saysSection(c, list) && list.some((s) => s.groups.some((g) => g.printed.some((r) => cell(c, r, s.shared) !== ''))))
  const sort = state.sort ? spec.columns.find((c) => c.id === state.sort?.column) : undefined
  return {
    columns: columns.map((c) => ({ id: c.id, label: c.label, num: c.format === 'number' || c.format === 'area' || c.format === 'cents' })),
    sections: list.map((s) => ({
      title: s.title,
      groups: s.groups.map((g) => ({ key: g.key, head: g.head, rows: g.printed.map((r) => ({ key: spec.key(r), cells: columns.map((c) => cell(c, r, s.shared)) })) })),
      notes: s.shared.length > 0 ? [`Für alle Zeilen: ${s.shared.join(' ')}`] : [],
    })),
    notes: [...(spec.footnotes?.(all) ?? [])],
    count: all.length,
    total: all.length > 0 ? sumsText(spec, all) : null,
    groupedBy: grouping?.label ?? null,
    sortedBy: sort ? `${sort.label} ${state.sort?.dir === 'asc' ? 'aufsteigend' : 'absteigend'}` : null,
  }
}

// Das Blatt dazu für components/ListPrint.tsx; `facts`: was im Kopf steht. Hat die Liste mehrere Teile, steht das Gesamt im Kopf:
// Unter dem letzten („Frühere“) sähe es aus wie dessen Summe.
export function listPrint(title: string, plan: ListPlan, facts: PrintList['facts']): PrintList {
  const split = plan.sections.length > 1
  return {
    title, rows: [],
    facts: split && plan.total !== null ? [...facts, { label: 'Gesamt', value: plan.total }] : facts,
    total: split ? null : plan.total,
    columns: plan.columns.map((c) => ({ label: c.label, ...(c.num ? { num: true as const } : {}) })),
    sections: plan.sections.map((s) => ({ title: s.title, groups: s.groups.map((g) => ({ head: g.head, rows: g.rows.map((r) => r.cells) })), notes: s.notes })),
    notes: plan.notes,
  }
}

// Die Gruppe steht als erste Spalte in jeder Zeile (keine Kopf- und Summenzeilen, sonst ließe sich die Datei nicht filtern
// und summieren), außer eine Spalte sagt schon dasselbe.
export function listCsv<R>(view: ListView<R>, sections: readonly ListSection<R>[] = whole(view)): string {
  const { spec, state } = view
  const columns = spec.columns.filter((c) => columnIn(c, 'csv'))
  const grouping = groupingOf(spec, state)
  const list = parts(view, sections)
  const groupColumn = grouping !== null && !columns.some((c) => saysGroup(c, grouping.label, list))
  // Zwei Spalten mit demselben Namen ließen sich nicht auseinanderhalten
  const groupLabel = grouping === null ? '' : columns.some((c) => c.label === grouping.label) ? `Gruppe (${grouping.label})` : grouping.label
  const lines = [
    [...(groupColumn ? [csvField(groupLabel)] : []), ...columns.map((c) => csvField(csvLabel(c)))],
    ...list.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => [...(groupColumn ? [textField(g.label)] : []), ...columns.map((c) => csvText(c, r))]))),
  ]
  return `\ufeff${lines.map((l) => l.join(';')).join('\r\n')}\r\n`
}

export function listFilename(title: string, place: string, tag = ''): string {
  return `${[title, place, tag].filter((t) => t.trim() !== '').map((t) => fileNamePart(t, 'Liste')).join('-')}.csv`
}

// Was die Liste eingrenzt, in Worten: „Suche „laden“, Filter: Frei, Wohnfläche ab 40 m²“; leer, wenn nichts.
export function narrowedText<R>(spec: TableSpec<R>, state: TableState): string {
  const query = state.query.trim()
  const chosen = (spec.filters ?? []).filter((f) => state.filters.includes(f.id))
  // Merkmale (#1156) stehen als ein Eintrag mit „und“ da: Sonst läse sich „Balkon, Dusche“ als das eine oder das andere.
  const all = chosen.filter((f) => f.match === 'all').map((f) => f.label)
  const chips = [...chosen.filter((f) => f.match !== 'all').map((f) => f.label), ...(all.length > 0 ? [andList(all)] : [])]
  const ranges = activeRanges(spec, state).map((b) => boundsText(b.range, b))
  const filters = [...chips, ...ranges]
  return [query !== '' ? `Suche „${query}“` : '', filters.length > 0 ? `Filter: ${filters.join(', ')}` : ''].filter(Boolean).join(', ')
}
