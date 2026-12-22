// Sortierung, Suche, Filter und gemerkte Ansicht der Tabellen (#1051, Entwurf
// docs/superpowers/specs/2026-12-19-tabellen-design.md) als reine Regel. Die Seiten rendern ihre Zeilen selbst; von hier
// kommen nur die Reihenfolge und welche Zeilen zu sehen sind. Eigene Umsetzung statt einer Bibliothek: Gebraucht wird
// eine Sortierspalte, eine Textsuche und Filter als Chips, nichts davon rechtfertigt eine Abhängigkeit (Begründung im
// Entwurf).
import { foldSearch, isBareNumber, searchWords, withoutDates } from '../../shared/search.ts'
import { fmtArea, fmtEuro, parseEuro } from './api'
import { parseNumberDe } from './numbers'

export type SortDir = 'asc' | 'desc'
export type TableSort = { column: string; dir: SortDir }
// `value`: Wert zum Sortieren; `null` und leerer Text stehen immer unten.
// `then`: zweiter Schlüssel bei Gleichstand, in derselben Richtung, leere unten in ihrer Gruppe (Zähler: Sparte, dann
// Verbrauch; Stand, dann Name).
// `format` und `show` gelten dem Druck und der CSV-Datei (#1140, listExport.ts): wie ein Wert geschrieben wird, und was dort
// steht, wo `value` nur ein Sortierschlüssel ist (Stand, Sparte). `in`: wo es die Spalte gibt, Vorgabe überall; eine
// Notiz etwa steht nur in Druck und Datei, denn ihr Kopf sortiert nicht.
export type ColumnFormat = 'text' | 'number' | 'area' | 'cents' | 'date'
export type ColumnPlace = 'sort' | 'print' | 'csv'
export type TableColumn<R> = {
  id: string
  label: string
  value: (r: R) => string | number | null
  then?: (r: R) => string | number | null
  format?: ColumnFormat
  show?: (r: R) => string | number | null
  in?: readonly ColumnPlace[]
  // Sätze der Zelle einzeln, nur für den Druck: Was in jeder Zeile eines Teils gleich ist, steht dort einmal darunter.
  parts?: (r: R) => readonly string[]
}
export const columnIn = <R>(c: TableColumn<R>, place: ColumnPlace): boolean => c.in === undefined || c.in.includes(place)
// Chips derselben Gruppe gelten mit „oder“, Gruppen untereinander mit „und“. `match: 'all'` an allen Chips einer Gruppe: Sie
// gelten auch untereinander mit „und“ (Merkmale, #1156: Balkon und Dusche).
export type TableFilter<R> = { id: string; label: string; group: string; match?: 'all'; test: (r: R) => boolean }
// „Gruppieren nach“ (#1139): wohin eine Zeile gehört. `order` ordnet die Gruppen (Vorgabe: die Beschriftung); `null` heißt
// ohne Angabe und steht zuletzt, unter `none`.
export type TableGrouping<R> = { id: string; label: string; of: (r: R) => { key: string; label: string; order?: string | number } | null; none?: string }
// Eine Summe im Kopf jeder Gruppe und am Ende des Drucks, über die gezeigten Zeilen. Geld in Cent. `note`: was in ihr fehlt.
export type TableSum<R> = { label: string; format: 'area' | 'cents'; of: (rows: readonly R[]) => number | null; note?: (rows: readonly R[]) => string | null }
// Ein Filter von … bis über eine Zahl; `cents` vergleicht den gerundeten Betrag, also den, der dasteht. `hint`: ein Satz am
// Feld, etwa was dabei herausfällt.
export type TableRange<R> = { id: string; label: string; unit: string; kind: 'number' | 'cents'; hint?: string; value: (r: R) => number | null }
export type RangeText = { from: string; to: string }
export type TableSpec<R> = {
  key: (r: R) => string
  // Der durchsuchte Text einer Zeile
  text: (r: R) => string
  columns: readonly TableColumn<R>[]
  filters?: readonly TableFilter<R>[]
  // Eine Zeile, die zu einer anderen gehört (Zimmer unter ihrer Wohnung): Passt sie, bleibt die andere als Kopf stehen.
  parent?: (r: R) => string | null
  groupings?: readonly TableGrouping<R>[]
  sums?: readonly TableSum<R>[]
  ranges?: readonly TableRange<R>[]
  // Erläuterungen unter der gedruckten Tabelle, passend zu den gezeigten Zeilen
  footnotes?: (rows: readonly R[]) => readonly string[]
}
// `scope`: ein Umfang, den die Seite anbietet (Wohnungen: dieses Objekt oder alle); gemerkt wie die Filter.
// `ranges`: die Grenzen, wie sie getippt sind (nur gesetzte), `group`: die Kennung von „Gruppieren nach“, ohne Wahl nicht da.
export type TableState = { sort: TableSort | null; query: string; filters: string[]; scope?: string; group?: string; ranges?: Record<string, RangeText> }
export const EMPTY_TABLE_STATE: TableState = { sort: null, query: '', filters: [] }

// Ab so vielen Zeilen stehen Suche und Chips über der Tabelle; darunter bleibt sie, wie sie war (Maßstab „ein Haus“).
export const TOOLS_FROM = 10

// Deutsche Ordnung wie `compareName`, dazu Zahlen in natürlicher Folge („Wohnung 2“ vor „Wohnung 10“).
const LABEL_COLLATOR = new Intl.Collator('de-DE', { numeric: true })
export function compareLabel(a: string, b: string): number {
  return LABEL_COLLATOR.compare(a, b)
}

// Die Schreibweise, in der gesucht wird, und Beträge im Suchtext: seit der globalen Suche (#1060) in shared/search.ts, denn
// der Server sucht mit derselben; hier weitergereicht.
export { centsSearchText, foldSearch } from '../../shared/search.ts'

const isEmpty = (v: string | number | null): boolean => v === null || (typeof v === 'string' && (v.trim() === '' || v.trim() === '-'))

function compareValues(a: string | number, b: string | number): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return compareLabel(String(a), String(b))
}

// Ein Klick auf einen Kopf: aufsteigend, absteigend, ursprüngliche Reihenfolge der Seite.
export function nextSort(sort: TableSort | null, column: string): TableSort | null {
  if (sort?.column !== column) return { column, dir: 'asc' }
  return sort.dir === 'asc' ? { column, dir: 'desc' } : null
}

// Was je Bestand einmal gerechnet wird (Suchtext, Sortierwerte); die Seite merkt es über `useMemo`.
export type PreparedTable<R> = {
  rows: readonly R[]
  spec: TableSpec<R>
  keys: string[]
  texts: string[]
  // Dieselben ohne Daten, für bloße Zahlen (`isBareNumber`)
  dateless: string[]
  values: Map<string, (string | number | null)[]>
  thens: Map<string, (string | number | null)[]>
}

export function prepareTable<R>(rows: readonly R[], spec: TableSpec<R>): PreparedTable<R> {
  const texts = rows.map((r) => foldSearch(spec.text(r)))
  return {
    rows,
    spec,
    keys: rows.map(spec.key),
    texts,
    dateless: texts.map(withoutDates),
    values: new Map(spec.columns.map((c) => [c.id, rows.map(c.value)])),
    thens: new Map(spec.columns.flatMap((c) => (c.then ? [[c.id, rows.map(c.then)] as const] : []))),
  }
}

export type TableResult<R> = {
  // Alle Zeilen in der gewählten Reihenfolge; zu sehen sind nur die in `shown`.
  rows: R[]
  shown: Set<string>
  // Nur die Treffer von Suche und Filter (ohne Kopfzeilen und festgehaltene); dieselben wie `matching`
  matched: ReadonlySet<string>
  // Treffer und festgehaltene Zeilen, also `shown` ohne die Rahmen: so viele wie `visible`
  counted: ReadonlySet<string>
  total: number
  matching: number
  // Zu sehen, festgehaltene Zeilen eingeschlossen, ohne die Wohnung, die nur als Rahmen ihrer Zimmer steht: Das zählen
  // „n von m“, der Druckvermerk und die Summen der Seiten (Integrationsdurchsicht S2).
  visible: number
  // Suche oder Filter wirken
  narrowed: boolean
}

// `pinned`: Zeilen, die zu sehen bleiben, obwohl sie nicht mehr passen (eben gespeichert, damit der Fokus nicht ins Leere
// fällt; Entwurf, Gegenprüfung M8). Sie zählen nicht als Treffer.
export function applyPrepared<R>(prepared: PreparedTable<R>, state: TableState, pinned: ReadonlySet<string> = new Set()): TableResult<R> {
  const { rows, spec, keys, texts, dateless, values, thens } = prepared
  const words = searchWords(state.query).map((w) => ({ w, texts: isBareNumber(w) ? dateless : texts }))
  const chosen = (spec.filters ?? []).filter((f) => state.filters.includes(f.id))
  const groups = new Map<string, TableFilter<R>[]>()
  for (const f of chosen) groups.set(f.group, [...(groups.get(f.group) ?? []), f])
  const bounds = activeRanges(spec, state)
  const shown = new Set<string>()
  rows.forEach((r, i) => {
    if (!words.every((x) => (x.texts[i] ?? '').includes(x.w))) return
    for (const list of groups.values()) if (!(list[0]?.match === 'all' ? list.every((f) => f.test(r)) : list.some((f) => f.test(r)))) return
    for (const b of bounds) if (!inRange(b.range, b, r)) return
    shown.add(keys[i] ?? '')
  })
  const matching = shown.size
  const matched = new Set(shown)
  const known = new Set(keys)
  if (spec.parent) {
    // Gruppiert steht die Wohnung nur als Rahmen da, wenn das Zimmer in ihrer Gruppe steht; sonst wäre sie allein unter
    // einem Kopf, zu dem nichts passt.
    const grouping = groupingOf(spec, state)
    const groupKeys = grouping ? new Map(rows.map((r, i) => [keys[i] ?? '', grouping.of(r)?.key ?? null])) : null
    rows.forEach((r, i) => {
      const p = spec.parent?.(r)
      const k = keys[i] ?? ''
      if (p != null && matched.has(k) && known.has(p) && (groupKeys === null || groupKeys.get(p) === groupKeys.get(k))) shown.add(p)
    })
  }
  const counted = new Set(matched)
  for (const k of pinned) {
    if (!known.has(k)) continue
    counted.add(k)
    shown.add(k)
  }
  const order = rows.map((_, i) => i)
  const column = state.sort ? values.get(state.sort.column) : undefined
  const second = state.sort ? thens.get(state.sort.column) : undefined
  if (state.sort && column) {
    const sign = state.sort.dir === 'asc' ? 1 : -1
    // Leere unten, sonst in der gewählten Richtung; 0 bei Gleichstand
    const by = (list: readonly (string | number | null)[], i: number, j: number): number => {
      const a = list[i] ?? null
      const b = list[j] ?? null
      const ea = isEmpty(a)
      const eb = isEmpty(b)
      if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1
      return sign * compareValues(a as string | number, b as string | number)
    }
    order.sort((i, j) => by(column, i, j) || (second ? by(second, i, j) : 0) || i - j)
  }
  return {
    rows: order.map((i) => rows[i] as R),
    shown,
    matched,
    counted,
    total: rows.length,
    matching,
    visible: counted.size,
    // Eine leere Liste grenzt nichts ein: Ein gemerkter Filter ließe sonst eine Seite leer, die gerade nichts zu filtern hat.
    narrowed: rows.length > 0 && (words.length > 0 || groups.size > 0 || bounds.length > 0),
  }
}

export function applyTable<R>(rows: readonly R[], spec: TableSpec<R>, state: TableState): TableResult<R> {
  return applyPrepared(prepareTable(rows, spec), state)
}

// ---------- von … bis (#1139) ----------

// „8,“ ist „8,5“ auf halbem Weg und gilt solange als 8.
const boundOf = (range: Pick<TableRange<never>, 'kind'>, text: string): number | null => {
  const t = text.trim().replace(/(\d)[,.]$/, '$1')
  return t === '' ? null : range.kind === 'cents' ? parseEuro(t) : parseNumberDe(t)
}
// Die Grenzen als Zahl (Beträge in Cent); leer oder nicht lesbar ist `null` und grenzt nicht ein.
export function parseRange(range: Pick<TableRange<never>, 'kind'>, text: RangeText): { from: number | null; to: number | null } {
  return { from: boundOf(range, text.from), to: boundOf(range, text.to) }
}
// Was an den Grenzen nicht stimmt, als Satz am Feld
export function rangeProblem(range: Pick<TableRange<never>, 'kind'>, text: RangeText): string | null {
  const { from, to } = parseRange(range, text)
  if ((text.from.trim() !== '' && from === null) || (text.to.trim() !== '' && to === null)) return 'Bitte eine Zahl eingeben, etwa „62,5“.'
  if (from !== null && to !== null && from > to) return '„bis“ ist kleiner als „von“.'
  return null
}
export type Bounds = { from: number | null; to: number | null }
// Die Grenzen, die gelten: Vertauschte passten zu nichts und leerten die Liste; sie filtern nicht, der Fehler steht am Feld.
export function setBounds(range: Pick<TableRange<never>, 'kind'>, text: RangeText | undefined): Bounds | null {
  if (!text) return null
  const b = parseRange(range, text)
  if (b.from === null && b.to === null) return null
  return b.from !== null && b.to !== null && b.from > b.to ? null : b
}
// „Wohnfläche ab 50 m²“, „Kaltmiete je m² 8,00 bis 9,50 €“; heißt die Größe wie ihre Einheit, steht sie nur einmal da
export function boundsText(range: Pick<TableRange<never>, 'kind' | 'label' | 'unit'>, { from, to }: Bounds): string {
  const text = (n: number) => (range.kind === 'cents' ? fmtEuro(n).replace(/[\s\u00a0]*€$/, '') : n.toLocaleString('de-DE', { maximumFractionDigits: 3 }))
  const span = from === null ? `bis ${text(to ?? 0)}` : to === null ? `ab ${text(from)}` : `${text(from)} bis ${text(to)}`
  return `${range.label} ${span}${range.unit === range.label ? '' : ` ${range.unit}`}`
}
type ActiveRange<R> = Bounds & { range: TableRange<R> }
export function activeRanges<R>(spec: TableSpec<R>, state: Pick<TableState, 'ranges'>): ActiveRange<R>[] {
  return (spec.ranges ?? []).flatMap((range) => {
    const b = setBounds(range, state.ranges?.[range.id])
    return b ? [{ range, ...b }] : []
  })
}
// Ein Wert, den niemand kennt, passt zu keiner gesetzten Grenze.
function inRange<R>(range: TableRange<R>, b: { from: number | null; to: number | null }, r: R): boolean {
  const raw = range.value(r)
  if (raw === null) return false
  const v = range.kind === 'cents' ? Math.round(raw) : raw
  return (b.from === null || v >= b.from) && (b.to === null || v <= b.to)
}
// Die Filter von … bis, die etwas ausrichten: mindestens zwei verschiedene Werte. Was ausgefüllt ist, bleibt stehen.
export function visibleRanges<R>(rows: readonly R[], spec: TableSpec<R>, state: Pick<TableState, 'ranges'>): TableRange<R>[] {
  return (spec.ranges ?? []).filter((range) => {
    if (hasText(state.ranges?.[range.id])) return true
    let first: number | null = null
    return rows.some((r) => {
      const v = range.value(r)
      if (v === null) return false
      if (first === null) { first = v; return false }
      return v !== first
    })
  })
}
const hasText = (t: RangeText | undefined): boolean => t !== undefined && (t.from.trim() !== '' || t.to.trim() !== '')

// ---------- Gruppen (#1139) ----------

export function groupingOf<R>(spec: TableSpec<R>, state: Pick<TableState, 'group'>): TableGrouping<R> | null {
  return state.group === undefined ? null : spec.groupings?.find((g) => g.id === state.group) ?? null
}
// `rows`: alle Zeilen der Gruppe in der gewählten Reihenfolge, auch ausgeblendete (die Seite hängt nichts aus); `count`
// und `sums` gelten den gezeigten. Mit `count` 0 ist auch der Kopf ausgeblendet.
export type TableGroup<R> = { key: string; label: string; rows: R[]; count: number; sums: string | null }
const NO_GROUP = '\u0000'

export function sumsText<R>(spec: Pick<TableSpec<R>, 'sums'>, rows: readonly R[]): string | null {
  const parts = (spec.sums ?? []).flatMap((s) => {
    const v = s.of(rows)
    if (v === null) return []
    const note = s.note?.(rows) ?? null
    return [`${s.label} ${s.format === 'cents' ? fmtEuro(v) : fmtArea(v)}${note !== null ? ` (${note})` : ''}`]
  })
  return parts.length > 0 ? parts.join(' · ') : null
}

// `rows`: ein Teil der Liste, wenn die Seite sie teilt (laufende und frühere Mietverhältnisse); Vorgabe alle.
export function groupTable<R>(spec: TableSpec<R>, state: Pick<TableState, 'group'>, result: Pick<TableResult<R>, 'rows' | 'counted'>, rows: readonly R[] = result.rows): TableGroup<R>[] | null {
  const grouping = groupingOf(spec, state)
  if (!grouping || result.rows.length === 0) return null
  const groups = new Map<string, { label: string; order: string | number; rows: R[] }>()
  for (const r of rows) {
    const g = grouping.of(r)
    const key = g?.key ?? NO_GROUP
    const list = groups.get(key)
    if (list) list.rows.push(r)
    else groups.set(key, { label: g?.label ?? grouping.none ?? 'Ohne Angabe', order: g?.order ?? g?.label ?? '', rows: [r] })
  }
  return [...groups]
    .sort(([ka, a], [kb, b]) => (ka === NO_GROUP ? 1 : kb === NO_GROUP ? -1 : compareValues(a.order, b.order)))
    .map(([key, g]) => {
      const visible = g.rows.filter((r) => result.counted.has(spec.key(r)))
      return { key, label: g.label, rows: g.rows, count: visible.length, sums: visible.length > 0 ? sumsText(spec, visible) : null }
    })
}
export const groupHead = (g: Pick<TableGroup<unknown>, 'label' | 'count' | 'sums'>): string => `${g.label} (${g.count})${g.sums !== null ? ` · ${g.sums}` : ''}`

// Die Chips über einer Tabelle je Gruppe mit ihrer Zahl über alle Zeilen. Ein Chip ohne Zeilen entfällt, eine Gruppe mit
// nur einem Chip auch (sie ließe alles stehen oder nichts); was gewählt ist, bleibt stehen, damit man es abwählen kann.
// Ohne `count`, wo sich nicht zählen lässt, was noch nicht geladen ist (Objekte eines Berichts, #1144).
// `first`: im Bereich vor allen anderen, auch als lange Liste (Objekte eines Berichts)
// `all`: Mehrere gewählte müssen alle zutreffen; der Bereich sagt es.
export type FilterGroup = { group: string; first?: true; all?: true; chips: { id: string; label: string; count?: number; pressed: boolean }[] }
export function visibleFilters<R>(rows: readonly R[], filters: readonly TableFilter<R>[], chosen: readonly string[]): FilterGroup[] {
  const groups: FilterGroup[] = []
  for (const f of filters) {
    const count = rows.filter(f.test).length
    const pressed = chosen.includes(f.id)
    let g = groups.find((x) => x.group === f.group)
    if (!g) { g = { group: f.group, ...(f.match === 'all' ? { all: true as const } : {}), chips: [] }; groups.push(g) }
    if (count > 0 || pressed) g.chips.push({ id: f.id, label: f.label, count, pressed })
  }
  // Wo alle zutreffen müssen, blendet auch ein einzelner Chip aus, wenn ihn nicht jede Zeile hat.
  return groups.filter((g) => g.chips.length > 1 || g.chips.some((c) => c.pressed || (g.all && (c.count ?? 0) < rows.length)))
}

// Das Feld „Sortieren nach“ am Handy (die Köpfe sind dort versteckt): jeder mögliche Zustand ist eine Option, auch der
// gemerkte, damit das Feld zeigt, was gilt.
export function sortOptions<R>(columns: readonly TableColumn<R>[]): { value: string; label: string }[] {
  return [
    { value: '', label: 'Ursprüngliche Reihenfolge' },
    ...columns.filter((c) => columnIn(c, 'sort')).flatMap((c) => [
      { value: `${c.id}:asc`, label: `${c.label} aufsteigend` },
      { value: `${c.id}:desc`, label: `${c.label} absteigend` },
    ]),
  ]
}
export const sortValue = (sort: TableSort | null): string => (sort ? `${sort.column}:${sort.dir}` : '')
export function parseSortValue(value: string): TableSort | null {
  const [column, dir] = value.split(':')
  return column && (dir === 'asc' || dir === 'desc') ? { column, dir } : null
}

// Suche und Chips stehen ab `TOOLS_FROM` Zeilen, oder solange etwas eingrenzt (ein gemerkter Filter wäre sonst
// unsichtbar), oder wenn die Seite einen Umfang anbietet.
export function showsTools(rowCount: number, state: TableState, hasScope: boolean, from = TOOLS_FROM): boolean {
  return hasScope || rowCount >= from || state.filters.length > 0 || state.query.trim() !== '' || state.group !== undefined || Object.values(state.ranges ?? {}).some(hasText)
}

// Gemerkt wird je Seite in localStorage, ohne die Suche: Wer morgen wiederkommt, soll keine halb leere Liste sehen.
export function serializeTable(state: TableState): string {
  return JSON.stringify({ v: 1, sort: state.sort, filters: state.filters, ...(state.scope !== undefined ? { scope: state.scope } : {}), ...(state.group !== undefined ? { group: state.group } : {}), ...rangesPart(state.ranges) })
}
// Nur Ausgefülltes, sonst gar kein Feld: Ein Stand ohne Gruppe und Grenzen sieht aus wie vor #1139.
function rangesPart(ranges: Record<string, RangeText> | undefined): { ranges?: Record<string, RangeText> } {
  const set = Object.entries(ranges ?? {}).filter(([, t]) => hasText(t))
  return set.length > 0 ? { ranges: Object.fromEntries(set) } : {}
}

// Der gemerkte Zustand, nur nach seiner Form geprüft: Spalten und Umfang, die die Seite gerade (noch) nicht anbietet,
// bleiben erhalten (Durchsicht S1: „Objekt“ gibt es erst, wenn die übrigen Objekte geladen sind). Was gilt, sagt
// `effectiveTable`.
export function readStoredTable(raw: string | null): TableState {
  if (raw === null) return EMPTY_TABLE_STATE
  let data: unknown
  try { data = JSON.parse(raw) } catch { return EMPTY_TABLE_STATE }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== 1) return EMPTY_TABLE_STATE
  const d = data as { sort?: unknown; filters?: unknown; scope?: unknown; group?: unknown; ranges?: unknown }
  const s = d.sort as { column?: unknown; dir?: unknown } | null | undefined
  const sort: TableSort | null = s && typeof s.column === 'string' && (s.dir === 'asc' || s.dir === 'desc') ? { column: s.column, dir: s.dir } : null
  const filters = Array.isArray(d.filters) ? d.filters.filter((f): f is string => typeof f === 'string') : []
  const ranges = typeof d.ranges === 'object' && d.ranges !== null
    ? Object.fromEntries(Object.entries(d.ranges as Record<string, Partial<RangeText> | null>).filter((e): e is [string, RangeText] => typeof e[1]?.from === 'string' && typeof e[1].to === 'string'))
    : undefined
  return { sort, query: '', filters, ...(typeof d.scope === 'string' ? { scope: d.scope } : {}), ...(typeof d.group === 'string' ? { group: d.group } : {}), ...rangesPart(ranges) }
}
// Was davon für die Seite gilt: unbekannte Spalte ohne Sortierung, unbekannte Filter weg, ein Umfang nur, wenn angeboten.
export function effectiveTable<R>(state: TableState, spec: TableSpec<R>, scopes: readonly string[], defaultScope?: string): TableState {
  const sort = state.sort && spec.columns.some((c) => c.id === state.sort?.column && columnIn(c, 'sort')) ? state.sort : null
  const known = new Set((spec.filters ?? []).map((f) => f.id))
  const filters = state.filters.every((f) => known.has(f)) ? state.filters : state.filters.filter((f) => known.has(f))
  const scope = state.scope !== undefined && scopes.includes(state.scope) ? state.scope : defaultScope
  const group = groupingOf(spec, state)?.id
  const rangeIds = Object.keys(state.ranges ?? {})
  const knownRanges = rangeIds.filter((id) => spec.ranges?.some((r) => r.id === id))
  const ranges = knownRanges.length === rangeIds.length ? state.ranges : knownRanges.length === 0 ? undefined : Object.fromEntries(Object.entries(state.ranges ?? {}).filter(([id]) => knownRanges.includes(id)))
  if (sort === state.sort && filters === state.filters && scope === state.scope && group === state.group && ranges === state.ranges) return state
  return { sort, query: state.query, filters, ...(scope !== undefined ? { scope } : {}), ...(group !== undefined ? { group } : {}), ...(ranges !== undefined ? { ranges } : {}) }
}
export function parseStoredTable<R>(raw: string | null, spec: TableSpec<R>, scopes: readonly string[]): TableState {
  return effectiveTable(readStoredTable(raw), spec, scopes)
}
