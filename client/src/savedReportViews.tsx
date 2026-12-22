// Die gespeicherten Ansichten auf der Seite „Berichte“ (#1147): Liste vom Server und welche gerade offen ist. Die Seite hält beides,
// denn Kacheln und Leiste des Berichts (SavedReportViews.tsx) brauchen es. Welche offen ist, gilt je Sitzung wie der offene Bericht.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { api } from './api'
import { compareViewName } from '../../shared/reportViews.ts'
import type { SavedReportView } from '../../shared/types.ts'
import { readReportFilter, type ReportFilter } from './reportFilter'
import { REPORT_CHOICES } from './storedChoice'
import { useLoad, type LoadState } from './useLoad'

const OPEN_KEY = 'mietfuchs.berichte.ansicht'
export type SavedViews = {
  views: readonly SavedReportView[]
  state: LoadState
  retry: () => void
  // Die Antwort des Servers übernehmen (`null`: gelöscht) und im Hintergrund neu laden. Scheitert nur das, ist trotzdem gespeichert.
  put: (id: string, view: SavedReportView | null) => void
  // Neu laden, ohne einen Fehler zu melden: Der alte Stand bleibt stehen
  refresh: () => Promise<void>
  openId: string | null
  setOpenId: (id: string | null) => void
}
export const loadReportViews = (signal?: AbortSignal): Promise<SavedReportView[]> => api<SavedReportView[]>('/api/report-views', signal ? { signal } : {})

export function useSavedReportViews(): SavedViews {
  const [views, setViews] = useState<SavedReportView[]>([])
  const load = useCallback(async (signal: AbortSignal) => {
    const next = await loadReportViews(signal)
    if (!signal.aborted) setViews(next)
  }, [])
  const { state, retry, reload } = useLoad(load)
  const refresh = () => reload().catch(() => { /* steht beim nächsten Laden da */ })
  const put = (id: string, view: SavedReportView | null) => {
    setViews((list) => [...list.filter((v) => v.id !== id), ...(view ? [view] : [])].sort((a, b) => compareViewName(a.name, b.name)))
    void refresh()
  }
  const [openId, setOpen] = useState<string | null>(() => { try { return sessionStorage.getItem(OPEN_KEY) } catch { return null } })
  const setOpenId = (id: string | null) => {
    try {
      if (id === null) sessionStorage.removeItem(OPEN_KEY)
      else sessionStorage.setItem(OPEN_KEY, id)
    } catch { /* ohne Speicher gilt es bis zum Verlassen der Seite */ }
    setOpen(id)
  }
  return { views, state, retry, put, refresh, openId, setOpenId }
}

// ---------- Die eigene Auswahl neben einer Ansicht ----------

// Eine Ansicht ist ein Abruf: Solange sie (oder ein Bericht, in den sie führte) offen ist, liegt die eigene Auswahl hier, und beim
// Verlassen gilt sie wieder. Je Sitzung wie sie selbst, damit ein Wechsel der Seite sie nicht verliert.
const OWN_KEY = 'mietfuchs.berichte.eigene'
const choiceKeys = Object.values(REPORT_CHOICES).flat().map((c) => c.key)
export function keepOwnSelection(filter: ReportFilter): void {
  try {
    if (sessionStorage.getItem(OWN_KEY) !== null) return
    sessionStorage.setItem(OWN_KEY, JSON.stringify({ filter, choices: choiceKeys.map((key) => [key, sessionStorage.getItem(key)]) }))
  } catch { /* ohne Speicher gilt die Auswahl der Ansicht weiter */ }
}
// Die Angaben der Berichte gelten sofort wieder, den Filter setzt die Seite; `null`: Es war keine Ansicht offen
export function takeOwnSelection(propertyIds: readonly string[]): ReportFilter | null {
  try {
    const raw = sessionStorage.getItem(OWN_KEY)
    if (raw === null) return null
    sessionStorage.removeItem(OWN_KEY)
    const own = JSON.parse(raw) as { filter: unknown; choices: [string, string | null][] }
    for (const [key, value] of own.choices) {
      if (value === null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, value)
    }
    return readReportFilter(JSON.stringify(own.filter), propertyIds)
  } catch { return null }
}

const Ctx = createContext<SavedViews | null>(null)
export function SavedViewsProvider({ value, children }: { value: SavedViews; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
// Ohne Seite (Musterseite) gibt es nichts zu speichern
export const useSavedViews = (): SavedViews | null => useContext(Ctx)
