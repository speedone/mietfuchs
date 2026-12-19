// Sortierung, Suche, Filter und gemerkte Ansicht der Tabellen (#1051, Entwurf
// docs/superpowers/specs/2026-12-19-tabellen-design.md) als reine Regel. Die Seiten rendern ihre Zeilen selbst; von hier
// kommen nur die Reihenfolge und welche Zeilen zu sehen sind. Eigene Umsetzung statt einer Bibliothek: Gebraucht wird
// eine Sortierspalte, eine Textsuche und Filter als Chips, nichts davon rechtfertigt eine Abhängigkeit (Begründung im
// Entwurf).
import { searchQuery, searchText } from './searchText'

export type SortDir = 'asc' | 'desc'
export type TableSort = { column: string; dir: SortDir }
// `value`: Wert zum Sortieren; `null` und leerer Text stehen immer unten.
// `then`: zweiter Schlüssel bei Gleichstand, in derselben Richtung, leere unten in ihrer Gruppe (Zähler: Sparte, dann
// Verbrauch; Stand, dann Name).
export type TableColumn<R> = { id: string; label: string; value: (r: R) => string | number | null; then?: (r: R) => string | number | null }
// Chips derselben Gruppe gelten mit „oder“, Gruppen untereinander mit „und“.
export type TableFilter<R> = { id: string; label: string; group: string; test: (r: R) => boolean }
export type TableSpec<R> = {
  key: (r: R) => string
  // Der durchsuchte Text einer Zeile
  text: (r: R) => string
  columns: readonly TableColumn<R>[]
  filters?: readonly TableFilter<R>[]
  // Eine Zeile, die zu einer anderen gehört (Zimmer unter ihrer Wohnung): Passt sie, bleibt die andere als Kopf stehen.
  parent?: (r: R) => string | null
}
// `scope`: ein Umfang, den die Seite anbietet (Wohnungen: dieses Objekt oder alle); gemerkt wie die Filter.
export type TableState = { sort: TableSort | null; query: string; filters: string[]; scope?: string }
export const EMPTY_TABLE_STATE: TableState = { sort: null, query: '', filters: [] }

// Ab so vielen Zeilen stehen Suche und Chips über der Tabelle; darunter bleibt sie, wie sie war (Maßstab „ein Haus“).
export const TOOLS_FROM = 10

// Deutsche Ordnung wie `compareName`, dazu Zahlen in natürlicher Folge („Wohnung 2“ vor „Wohnung 10“).
const LABEL_COLLATOR = new Intl.Collator('de-DE', { numeric: true })
export function compareLabel(a: string, b: string): number {
  return LABEL_COLLATOR.compare(a, b)
}

// Die Schreibweise, in der gesucht wird: wie in der Hilfe (`searchText`), dazu ohne Akzente, ß als ss und ae, oe, ue wie
// a, o, u, damit „muller“ und „mueller“ „Müller“ finden und „strasse“ „Straße“. Beide Seiten gehen hier durch, deshalb
// stört es nicht, dass dabei auch „Steuer“ zu „steur“ wird.
export function foldSearch(text: string): string {
  // Das Eurozeichen trennt nur (Durchsicht K4: „800 €“)
  return searchText(text).replace(/€/g, ' ').normalize('NFD').replace(/\p{M}/gu, '').replace(/ß/g, 'ss').replace(/([aou])e/g, '$1')
}

// Ein Betrag im Suchtext in deutscher und technischer Schreibweise, damit „1234“, „1.234,56“ und „1234.56“ ihn finden.
export function centsSearchText(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const frac = String(abs % 100).padStart(2, '0')
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}${grouped},${frac} ${sign}${whole},${frac} ${sign}${whole}.${frac}`
}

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
  values: Map<string, (string | number | null)[]>
  thens: Map<string, (string | number | null)[]>
}

export function prepareTable<R>(rows: readonly R[], spec: TableSpec<R>): PreparedTable<R> {
  return {
    rows,
    spec,
    keys: rows.map(spec.key),
    texts: rows.map((r) => foldSearch(spec.text(r))),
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
  const { rows, spec, keys, texts, values, thens } = prepared
  const words = foldSearch(searchQuery(state.query)).split(/\s+/).filter((w) => w !== '')
  const chosen = (spec.filters ?? []).filter((f) => state.filters.includes(f.id))
  const groups = new Map<string, TableFilter<R>[]>()
  for (const f of chosen) groups.set(f.group, [...(groups.get(f.group) ?? []), f])
  const shown = new Set<string>()
  rows.forEach((r, i) => {
    const text = texts[i] ?? ''
    if (!words.every((w) => text.includes(w))) return
    for (const list of groups.values()) if (!list.some((f) => f.test(r))) return
    shown.add(keys[i] ?? '')
  })
  const matching = shown.size
  const matched = new Set(shown)
  const known = new Set(keys)
  if (spec.parent) rows.forEach((r, i) => { const p = spec.parent?.(r); if (p != null && shown.has(keys[i] ?? '') && known.has(p)) shown.add(p) })
  let visible = matching
  for (const k of pinned) {
    if (!known.has(k)) continue
    if (!matched.has(k)) visible++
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
    total: rows.length,
    matching,
    visible,
    narrowed: words.length > 0 || groups.size > 0,
  }
}

export function applyTable<R>(rows: readonly R[], spec: TableSpec<R>, state: TableState): TableResult<R> {
  return applyPrepared(prepareTable(rows, spec), state)
}

// Die Chips über einer Tabelle je Gruppe mit ihrer Zahl über alle Zeilen. Ein Chip ohne Zeilen entfällt, eine Gruppe mit
// nur einem Chip auch (sie ließe alles stehen oder nichts); was gewählt ist, bleibt stehen, damit man es abwählen kann.
export type FilterGroup = { group: string; chips: { id: string; label: string; count: number; pressed: boolean }[] }
export function visibleFilters<R>(rows: readonly R[], filters: readonly TableFilter<R>[], chosen: readonly string[]): FilterGroup[] {
  const groups: FilterGroup[] = []
  for (const f of filters) {
    const count = rows.filter(f.test).length
    const pressed = chosen.includes(f.id)
    let g = groups.find((x) => x.group === f.group)
    if (!g) { g = { group: f.group, chips: [] }; groups.push(g) }
    if (count > 0 || pressed) g.chips.push({ id: f.id, label: f.label, count, pressed })
  }
  return groups.filter((g) => g.chips.length > 1 || g.chips.some((c) => c.pressed))
}

// Das Feld „Sortieren nach“ am Handy (die Köpfe sind dort versteckt): jeder mögliche Zustand ist eine Option, auch der
// gemerkte, damit das Feld zeigt, was gilt.
export function sortOptions<R>(columns: readonly TableColumn<R>[]): { value: string; label: string }[] {
  return [
    { value: '', label: 'Ursprüngliche Reihenfolge' },
    ...columns.flatMap((c) => [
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
export function showsTools(rowCount: number, state: TableState, hasScope: boolean): boolean {
  return hasScope || rowCount >= TOOLS_FROM || state.filters.length > 0 || state.query.trim() !== ''
}

// Gemerkt wird je Seite in localStorage, ohne die Suche: Wer morgen wiederkommt, soll keine halb leere Liste sehen.
export function serializeTable(state: TableState): string {
  return JSON.stringify({ v: 1, sort: state.sort, filters: state.filters, ...(state.scope !== undefined ? { scope: state.scope } : {}) })
}

// Der gemerkte Zustand, nur nach seiner Form geprüft: Spalten und Umfang, die die Seite gerade (noch) nicht anbietet,
// bleiben erhalten (Durchsicht S1: „Objekt“ gibt es erst, wenn die übrigen Objekte geladen sind). Was gilt, sagt
// `effectiveTable`.
export function readStoredTable(raw: string | null): TableState {
  if (raw === null) return EMPTY_TABLE_STATE
  let data: unknown
  try { data = JSON.parse(raw) } catch { return EMPTY_TABLE_STATE }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== 1) return EMPTY_TABLE_STATE
  const d = data as { sort?: unknown; filters?: unknown; scope?: unknown }
  const s = d.sort as { column?: unknown; dir?: unknown } | null | undefined
  const sort: TableSort | null = s && typeof s.column === 'string' && (s.dir === 'asc' || s.dir === 'desc') ? { column: s.column, dir: s.dir } : null
  const filters = Array.isArray(d.filters) ? d.filters.filter((f): f is string => typeof f === 'string') : []
  return { sort, query: '', filters, ...(typeof d.scope === 'string' ? { scope: d.scope } : {}) }
}
// Was davon für die Seite gilt: unbekannte Spalte ohne Sortierung, unbekannte Filter weg, ein Umfang nur, wenn angeboten.
export function effectiveTable<R>(state: TableState, spec: TableSpec<R>, scopes: readonly string[], defaultScope?: string): TableState {
  const sort = state.sort && spec.columns.some((c) => c.id === state.sort?.column) ? state.sort : null
  const known = new Set((spec.filters ?? []).map((f) => f.id))
  const filters = state.filters.every((f) => known.has(f)) ? state.filters : state.filters.filter((f) => known.has(f))
  const scope = state.scope !== undefined && scopes.includes(state.scope) ? state.scope : defaultScope
  if (sort === state.sort && filters === state.filters && scope === state.scope) return state
  const { scope: _drop, ...rest } = state
  return { ...rest, sort, filters, ...(scope !== undefined ? { scope } : {}) }
}
export function parseStoredTable<R>(raw: string | null, spec: TableSpec<R>, scopes: readonly string[]): TableState {
  return effectiveTable(readStoredTable(raw), spec, scopes)
}
