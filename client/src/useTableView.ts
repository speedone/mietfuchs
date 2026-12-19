// Zustand einer Tabelle mit Sortierung, Suche und Filter (#1051): die Regel aus tableView.ts, gemerkt je Seite in
// localStorage (`mietfuchs.tabelle.<id>`, ohne die Suche). Die Seiten rendern ihre Zeilen selbst über `rows` und
// `rowProps`; ausgeblendet wird, nicht ausgehängt, damit Entwürfe und Aufgeklapptes je Zeile erhalten bleiben.
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react'
import {
  applyPrepared, effectiveTable, nextSort, prepareTable, readStoredTable, serializeTable, showsTools,
  type TableResult, type TableSort, type TableSpec, type TableState,
} from './tableView'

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
  setSort: (sort: TableSort | null) => void
  clickSort: (column: string) => void
  setScope: (scope: string) => void
  // Suche und Filter zurück, die Sortierung bleibt (Knopf und Sprung auf eine ausgefilterte Zeile)
  reveal: () => void
  // Eine Zeile bleibt zu sehen, bis Suche oder Filter sich ändern (nach dem Speichern aus ihrem Fenster)
  pin: (key: string) => void
  isShown: (key: string) => boolean
  rowProps: (key: string, className?: string) => { hidden?: true; className?: string }
}

export function useTableView<R>({ id, rows, spec, scopes = [], defaultScope, keep }: {
  id: string
  // Zeilen, die die Seite selbst sichtbar hält, solange sie es sagt (Zahlungen: ein offener Entwurf in der Zeile); anders
  // als `pin` bleiben sie auch über neue Suche und Filter hinweg stehen.
  keep?: ReadonlySet<string>
  rows: readonly R[]
  spec: TableSpec<R>
  // Ein Umfang, den die Seite anbietet (Wohnungen: dieses Objekt oder alle); gemerkt wie die Filter.
  scopes?: readonly string[]
  defaultScope?: string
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
  const { sort, filters, scope } = state
  const held = useMemo(() => (keep === undefined || keep.size === 0 ? pinned : new Set([...pinned, ...keep])), [pinned, keep])
  const result = useMemo(() => applyPrepared(prepared, { sort, filters, scope, query }, held), [prepared, sort, filters, scope, query, held])
  const unpin = () => setPinned((p) => (p.size === 0 ? p : new Set()))
  const setQuery = useCallback((q: string) => { unpin(); setState((s) => ({ ...s, query: q })) }, [])
  const toggleFilter = useCallback((f: string) => { unpin(); setState((s) => ({ ...s, filters: s.filters.includes(f) ? s.filters.filter((x) => x !== f) : [...s.filters, f] })) }, [])
  const pin = useCallback((key: string) => setPinned((p) => (p.has(key) ? p : new Set([...p, key]))), [])
  const setSort = useCallback((sort: TableSort | null) => setState((s) => ({ ...s, sort })), [])
  const clickSort = useCallback((column: string) => setState((s) => ({ ...s, sort: nextSort(s.sort, column) })), [])
  const setScope = useCallback((scope: string) => setState((s) => ({ ...s, scope })), [])
  const reveal = useCallback(() => setState((s) => (s.query === '' && s.filters.length === 0 ? s : { ...s, query: '', filters: [] })), [])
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
    tools: showsTools(rows.length, state, scopes.length > 1),
    setQuery, toggleFilter, setSort, clickSort, setScope, reveal, pin, isShown, rowProps,
  }
}
