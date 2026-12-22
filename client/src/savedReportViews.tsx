// Die gespeicherten Ansichten auf der Seite „Berichte“ (#1147): Liste vom Server und welche gerade offen ist. Die Seite hält beides,
// denn Kacheln und Leiste des Berichts (SavedReportViews.tsx) brauchen es. Welche offen ist, gilt je Sitzung wie der offene Bericht.
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { api } from './api'
import type { SavedReportView } from '../../shared/types.ts'
import { useLoad, type LoadState } from './useLoad'

const OPEN_KEY = 'mietfuchs.berichte.ansicht'
export type SavedViews = {
  views: readonly SavedReportView[]
  state: LoadState
  retry: () => void
  reload: () => Promise<void>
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
  const [openId, setOpen] = useState<string | null>(() => { try { return sessionStorage.getItem(OPEN_KEY) } catch { return null } })
  const setOpenId = (id: string | null) => {
    try {
      if (id === null) sessionStorage.removeItem(OPEN_KEY)
      else sessionStorage.setItem(OPEN_KEY, id)
    } catch { /* ohne Speicher gilt es bis zum Verlassen der Seite */ }
    setOpen(id)
  }
  return { views, state, retry, reload, openId, setOpenId }
}

const Ctx = createContext<SavedViews | null>(null)
export function SavedViewsProvider({ value, children }: { value: SavedViews; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
// Ohne Seite (Musterseite) gibt es nichts zu speichern
export const useSavedViews = (): SavedViews | null => useContext(Ctx)
