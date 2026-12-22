// Der gemeinsame Filter der Berichte in der Seite (#1144): Die Seite „Berichte“ hält ihn (ihre Kontextzeile und die Marken auf den
// Kacheln brauchen ihn), ein Bericht liest ihn mit `useReportSelection`. Gemerkt je Sitzung, nicht dauerhaft wie bei den Listen:
// Ein Filter von letzter Woche veränderte Summen, die jemand abschreibt. Die Seitenleiste ändert er nie.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useOptionalPeriod } from './period'
import { localToday } from './periodForm'
import { useProperty } from './property'
import type { Property } from './types'
import type { ReportViewId } from './reports'
import { canChooseProperties, chosenProperties, EMPTY_REPORT_FILTER, groupingOf, listedProperties, readReportFilter, yearOf, type ReportFilter } from './reportFilter'
import { REPORT_SOURCES, type GroupingId, type ReportScope } from './reportSources'

export const REPORT_FILTER_KEY = 'mietfuchs.berichte.filter'
export type ReportFilterState = { filter: ReportFilter; setFilter: (filter: ReportFilter) => void }

// `reset`: Die Seite öffnet mit einem Sprung („Belegung ansehen“); wer von einer Wohnung kommt, fragt nach diesem Objekt.
export function useStoredReportFilter(reset = false): ReportFilterState {
  const { properties } = useProperty()
  const [filter, setState] = useState<ReportFilter>(() => {
    if (reset) return EMPTY_REPORT_FILTER
    try { return readReportFilter(sessionStorage.getItem(REPORT_FILTER_KEY), properties.map((p) => p.id)) } catch { return EMPTY_REPORT_FILTER }
  })
  const setFilter = useCallback((next: ReportFilter) => {
    try { sessionStorage.setItem(REPORT_FILTER_KEY, JSON.stringify(next)) } catch { /* ohne Speicher gilt er bis zum Verlassen der Seite */ }
    setState(next)
  }, [])
  return useMemo(() => ({ filter, setFilter }), [filter, setFilter])
}

const Ctx = createContext<ReportFilterState | null>(null)
export function ReportFilterProvider({ value, children }: { value: ReportFilterState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export type ReportSelection = ReportFilterState & {
  view: ReportViewId
  scope: ReportScope
  properties: readonly Property[]
  current: Property | null
  // Ab zwei nicht archivierten Objekten gibt es „Objekte“ zu wählen
  canChoose: boolean
  listed: Property[]
  chosen: Property[]
  // Mehrere gewählt, auch wenn sich eines nicht laden lässt
  several: boolean
  year: number
  // Das Jahr ohne eigene Wahl und woher es kommt
  defaultYear: number
  defaultYearFrom: string
  years: number[]
  thisYear: number
  grouping: GroupingId
}

export function selectionOf(view: ReportViewId, scope: ReportScope, state: ReportFilterState, properties: readonly Property[], current: Property | null, period: ReturnType<typeof useOptionalPeriod>): ReportSelection {
  const { filter } = state
  const thisYear = Number(localToday().slice(0, 4))
  const chosen = chosenProperties(filter, properties, current, scope)
  const several = chosen.length > 1
  const defaultYear = period?.calendarYear ?? thisYear
  const year = yearOf(filter, defaultYear, thisYear)
  return {
    ...state, view, scope, properties, current, chosen, several, year, defaultYear, thisYear,
    canChoose: canChooseProperties(properties),
    listed: listedProperties(properties, scope),
    // Bei abweichendem Zeitraum zeigt die Seitenleiste kein Kalenderjahr; gewählt ist es dann in Mietkonto oder Steuer
    defaultYearFrom: period === null || period.calendar ? 'Seitenleiste' : 'Steuer',
    years: [...new Set([...(period?.calendarYearOptions ?? [thisYear]), year])].sort((a, b) => b - a),
    grouping: groupingOf(filter, view, scope, several),
  }
}

export function useReportSelection(view: ReportViewId): ReportSelection {
  const state = useContext(Ctx)
  const scope = REPORT_SOURCES[view]
  const { properties, property } = useProperty()
  const period = useOptionalPeriod()
  if (!state || !scope) throw new Error(`Bericht ${view}: ohne ReportFilterProvider oder ohne Eintrag in REPORT_SOURCES`)
  return useMemo(() => selectionOf(view, scope, state, properties, property, period), [view, scope, state, properties, property, period])
}
