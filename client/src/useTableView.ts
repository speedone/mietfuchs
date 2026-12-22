// Zustand einer Tabelle mit Sortierung, Suche und Filter (#1051): die Regel aus tableView.ts, gemerkt je Seite in
// localStorage (`mietfuchs.tabelle.<id>`, ohne die Suche). Die Seiten rendern ihre Zeilen selbst über `rows` und
// `rowProps`; ausgeblendet wird, nicht ausgehängt, damit Entwürfe und Aufgeklapptes je Zeile erhalten bleiben.
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  applyPrepared, effectiveTable, groupTable, nextSort, prepareTable, readStoredTable, serializeTable, showsTools,
  type RangeText, type TableGroup, type TableResult, type TableSort, type TableSpec, type TableState,
} from './tableView'
import type { FilterValue } from './filterView'

export const tableStorageKey = (id: string): string => `mietfuchs.tabelle.${id}`

function readStored(id: string): TableState {
  try {
    return readStoredTable(localStorage.getItem(tableStorageKey(id)))
  } catch {
    return readStoredTable(null)
  }
}

export type TableView<R> = {
  spec: TableSpec<R>
  // Die Zeilen, wie die Seite sie gibt (Zahlen der Chips)
  source: readonly R[]
  state: TableState
  result: TableResult<R>
  // Alle Zeilen in der gewählten Reihenfolge; ausgeblendet sind die, die nicht passen (`rowProps`).
  rows: R[]
  // Ohne Zeile, die passt (Suche oder Filter wirken): Die Seite blendet ihre Tabelle aus, TableTools sagt es.
  noMatch: boolean
  tools: boolean
  setQuery: (query: string) => void
  toggleFilter: (id: string) => void
  // Chips und Grenzen auf einmal, wie FilterTools.tsx sie herausreicht
  setFilter: (value: FilterValue) => void
  // Ein Filter heißt jetzt anders (umbenanntes Merkmal): Ist er gewählt, gilt der neue an seiner Stelle
  renameFilter: (from: string, to: string) => void
  setSort: (sort: TableSort | null) => void
  clickSort: (column: string) => void
  setScope: (scope: string) => void
  setGroup: (group: string | null) => void
  setRange: (id: string, range: RangeText) => void
  // Die Zeilen je Gruppe, `null` ohne „Gruppieren nach“; `rows`: ein Teil der Liste, den die Seite für sich zeigt
  groups: (rows?: readonly R[]) => TableGroup<R>[] | null
  // Suche und Filter zurück, die Sortierung bleibt (Knopf und Sprung auf eine ausgefilterte Zeile)
  reveal: () => void
  // Eine Zeile bleibt zu sehen, bis Suche oder Filter sich ändern (nach dem Speichern aus ihrem Fenster)
  pin: (key: string) => void
  // Ein Sprung auf eine Zeile: Suche und Filter zurück, die Zeile bleibt zu sehen; überall gleich
  show: (key: string) => void
  isShown: (key: string) => boolean
  rowProps: (key: string, className?: string) => { hidden?: true; className?: string }
}

export function useTableView<R>({ id, rows, spec, scopes = [], defaultScope, keep, toolsFrom }: {
  id: string
  // Zeilen, die die Seite selbst sichtbar hält, solange sie es sagt (Zahlungen: ein offener Entwurf in der Zeile); anders
  // als `pin` bleiben sie auch über neue Suche und Filter hinweg stehen.
  keep?: ReadonlySet<string>
  rows: readonly R[]
  spec: TableSpec<R>
  // Ein Umfang, den die Seite anbietet (Wohnungen: dieses Objekt oder alle); gemerkt wie die Filter.
  scopes?: readonly string[]
  defaultScope?: string
  // Suche und Filter schon ab so vielen Zeilen statt ab `TOOLS_FROM` (Wohnungen mit Merkmalen, #1156)
  toolsFrom?: number
}): TableView<R> {
  // `raw`: wie gemerkt und gewählt; `state`: was davon gilt (Spalten, Filter, Umfang der Seite gerade). Gemerkt wird
  // `raw`, damit eine Spalte, die erst nach dem Laden erscheint, ihre Sortierung behält (Durchsicht S1).
  const [raw, setState] = useState<TableState>(() => readStored(id))
  const scopeKey = scopes.join('|')
  // Die Umfänge als Schlüssel, damit ein neues Feld je Render nichts neu rechnet
  const state = useMemo(() => effectiveTable(raw, spec, scopeKey === '' ? [] : scopeKey.split('|'), defaultScope), [raw, spec, scopeKey, defaultScope])
  // Gemerkt wird, was die Ansicht ausmacht; die Suche bleibt bei der offenen Seite.
  const stored = serializeTable(raw)
  useEffect(() => {
    try { localStorage.setItem(tableStorageKey(id), stored) } catch { /* ohne Speicher bleibt die Wahl bis zum Neuladen */ }
  }, [id, stored])
  // Die Eingabe bleibt flüssig, gesucht wird mit dem nachlaufenden Wert (500 Wohnungen, #1051).
  const query = useDeferredValue(state.query)
  const prepared = useMemo(() => prepareTable(rows, spec), [rows, spec])
  // Eben gespeicherte Zeilen bleiben zu sehen, bis Suche oder Filter sich ändern (Gegenprüfung M8): Sonst gäbe das
  // Seitenfenster den Fokus an ein ✎ in einer ausgeblendeten Zeile zurück.
  const [pinned, setPinned] = useState<ReadonlySet<string>>(new Set())
  // Nur Sortierung, Filter und nachlaufende Suche zählen: Jeder Tastendruck ändert `state`, das Ergebnis (und damit
  // `rowProps`) bleibt bis zur Pause dasselbe Objekt, und gemerkte Zeilenbäume der Seiten bleiben gültig (Durchsicht S5).
  const { sort, filters, scope, group } = state
  const ranges = useDeferredValue(state.ranges)
  const held = useMemo(() => (keep === undefined || keep.size === 0 ? pinned : new Set([...pinned, ...keep])), [pinned, keep])
  const result = useMemo(() => applyPrepared(prepared, { sort, filters, scope, query, group, ranges }, held), [prepared, sort, filters, scope, query, group, ranges, held])
  const unpin = () => setPinned((p) => (p.size === 0 ? p : new Set()))
  const setQuery = useCallback((q: string) => { unpin(); setState((s) => ({ ...s, query: q })) }, [])
  const toggleFilter = useCallback((f: string) => { unpin(); setState((s) => ({ ...s, filters: s.filters.includes(f) ? s.filters.filter((x) => x !== f) : [...s.filters, f] })) }, [])
  // Dieselben Chips bleiben dasselbe Feld: Sonst rechnete jeder Tastendruck in einer Grenze sofort statt nachlaufend.
  const setFilter = useCallback((v: FilterValue) => { unpin(); setState(({ ranges: _drop, ...s }) => ({ ...s, filters: v.filters === s.filters ? s.filters : [...v.filters], ...(v.ranges ? { ranges: v.ranges } : {}) })) }, [])
  const renameFilter = useCallback((from: string, to: string) => setState((s) => (from === to || !s.filters.includes(from) ? s : { ...s, filters: [...new Set(s.filters.map((f) => (f === from ? to : f)))] })), [])
  const pin = useCallback((key: string) => setPinned((p) => (p.has(key) ? p : new Set([...p, key]))), [])
  const setSort = useCallback((sort: TableSort | null) => setState((s) => ({ ...s, sort })), [])
  const clickSort = useCallback((column: string) => setState((s) => ({ ...s, sort: nextSort(s.sort, column) })), [])
  const setScope = useCallback((scope: string) => setState((s) => ({ ...s, scope })), [])
  const setGroup = useCallback((next: string | null) => setState(({ group: _drop, ...s }) => (next === null ? s : { ...s, group: next })), [])
  const setRange = useCallback((id: string, range: RangeText) => { unpin(); setState((s) => ({ ...s, ranges: { ...s.ranges, [id]: range } })) }, [])
  const groups = useCallback((list?: readonly R[]) => groupTable(spec, { group }, result, list), [spec, group, result])
  // Suche, Chips und Grenzen; Sortierung und Gruppen blenden nichts aus und bleiben
  const reveal = useCallback(() => setState((s) => {
    if (s.query === '' && s.filters.length === 0 && s.ranges === undefined) return s
    const { ranges: _drop, ...rest } = s
    return { ...rest, query: '', filters: [] }
  }), [])
  const show = useCallback((key: string) => { reveal(); pin(key) }, [reveal, pin])
  const isShown = useCallback((key: string) => result.shown.has(key), [result])
  const rowProps = useCallback((key: string, className?: string) => (
    result.shown.has(key) ? (className ? { className } : {}) : { hidden: true as const, className: className ? `${className} hidden` : 'hidden' }
  ), [result])
  return {
    spec,
    source: rows,
    state,
    result,
    rows: result.rows,
    // Festgehaltene Zeilen zählen als sichtbar, nicht als Treffer (Durchsicht M1)
    noMatch: result.narrowed && result.shown.size === 0 && result.total > 0,
    tools: showsTools(rows.length, state, scopes.length > 1, toolsFrom),
    setQuery, toggleFilter, setFilter, renameFilter, setSort, clickSort, setScope, setGroup, setRange, groups, reveal, pin, show, isShown, rowProps,
  }
}

// Eben Gespeichertes bleibt zu sehen, auch wenn Suche oder Filter es ausblendeten; sonst sähe es aus, als fehle es, und lüde zur
// zweiten Eingabe ein. `keys`: je Speichern ein neues Feld, von der Seite, die das Fenster hält.
export function usePinned(view: Pick<TableView<never>, 'pin'>, keys: readonly string[]): void {
  const { pin } = view
  useEffect(() => { keys.forEach(pin) }, [keys, pin])
}
