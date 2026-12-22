// Der gemeinsame Filter der Berichte in der Seite (#1144): Die Seite „Berichte“ hält ihn (ihre Kontextzeile und die Marken auf den
// Kacheln brauchen ihn), ein Bericht liest ihn mit `useReportSelection`. Gemerkt je Sitzung, nicht dauerhaft wie bei den Listen:
// Ein Filter von letzter Woche veränderte Summen, die jemand abschreibt. Die Seitenleiste ändert er nie.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useOptionalPeriod } from './period'
import { localToday } from './periodForm'
import { useProperty } from './property'
import type { Property } from './types'
import type { ReportViewId } from './reports'
import { appliedFilter, canChooseProperties, chosenProperties, defaultYearOf, EMPTY_REPORT_FILTER, groupingOf, listedProperties, rangeOf, readReportFilter, yearOf, yearsOf, type ReportFilter, type YearRange } from './reportFilter'
import { REPORT_SOURCES, type GroupingId, type ReportScope } from './reportSources'

export const REPORT_FILTER_KEY = 'mietfuchs.berichte.filter'
export type ReportFilterState = { filter: ReportFilter; setFilter: (filter: ReportFilter) => void }

// `reset`: Die Seite öffnet mit einem Sprung („Belegung ansehen“); wer von einer Wohnung kommt, fragt nach diesem Objekt.
export function useStoredReportFilter(reset: ReportFilter | null = null): ReportFilterState {
  const { properties } = useProperty()
  const [filter, setState] = useState<ReportFilter>(() => {
    if (reset) return reset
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
  // Der Filter ohne das, was dieser Bericht nicht kennt: damit rechnet er
  applied: ReportFilter
  properties: readonly Property[]
  current: Property | null
  // Ab zwei nicht archivierten Objekten gibt es „Objekte“ zu wählen
  canChoose: boolean
  listed: Property[]
  chosen: Property[]
  // Mehrere gewählt, auch wenn sich eines nicht laden lässt
  several: boolean
  year: number
  // Das Jahr ohne eigene Wahl (`defaultYearOf`)
  defaultYear: number
  years: number[]
  // Die gewählten Jahre eines Berichts über mehrere (`time: 'years'`); `null` alle, mit `oneYear` nie `null`
  range: YearRange | null
  thisYear: number
  grouping: GroupingId
}

export function selectionOf(view: ReportViewId, scope: ReportScope, state: ReportFilterState, properties: readonly Property[], current: Property | null, period: ReturnType<typeof useOptionalPeriod>): ReportSelection {
  const { filter } = state
  const thisYear = Number(localToday().slice(0, 4))
  const chosen = chosenProperties(filter, properties, current, scope)
  const several = chosen.length > 1
  const defaultYear = defaultYearOf(scope, period, thisYear)
  const wanted = yearOf(filter, defaultYear, thisYear)
  // Ein künftiges Jahr aus einem anderen Bericht hat hier keine Zahlen
  const year = (scope.start === 'past' || scope.span?.ahead === 0) && wanted > thisYear ? defaultYear : wanted
  return {
    ...state, view, scope, applied: appliedFilter(filter, scope), properties, current, chosen, several, year, defaultYear, thisYear,
    canChoose: canChooseProperties(properties),
    listed: listedProperties(properties, scope),
    range: scope.time !== 'years' ? null : rangeOf(filter, thisYear) ?? (scope.oneYear ? { from: defaultYear, to: defaultYear } : null),
    years: yearsOf(scope, period?.calendarYearOptions ?? [thisYear], thisYear, [defaultYear, year]),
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
