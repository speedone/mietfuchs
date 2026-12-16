// Reiter innerhalb einer Seite (#991, Konzept docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md,
// Abschnitt 2). Vorbild ist die Reiterleiste von „Ausstattung & Wartung“: W3C-Muster Tabs mit wanderndem tabIndex,
// Pfeil links/rechts, Pos1 und Ende (Regeln in tabs.ts), die Wahl je Sitzung in sessionStorage.
// Ein Panel wird erst beim ersten Öffnen eingehängt und bleibt danach eingehängt (nur verborgen), damit Entwürfe den
// Wechsel überleben und eine Seite nicht alles auf einmal lädt; `keepMounted` hängt es sofort ein.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Tab } from '../nav'
import { nextTab, readStoredTab } from '../tabs'
import { useViewJump } from '../viewJump'

export type TabDef<T extends string> = {
  id: T
  label: string
  // Zahl hinter der Beschriftung (etwa offene Einträge)
  count?: number
  // Punkt: hier ist etwas offen; für Vorleser „, etwas offen“
  attention?: boolean
}

// Gewählter Reiter, gemerkt je Sitzung unter `storageKey`. Ohne Speicher (gesperrt) gilt die Wahl bis zum Verlassen.
// Mit `page` nimmt der Reiter einen Sprung `seite:reiter` an (viewJump.tsx), auch wenn die Seite schon offen ist.
export function useStoredTab<T extends string>(storageKey: string, ids: readonly T[], fallback: T,
  opts?: { page?: Tab; migrate?: (raw: string) => T | null }): [T, (tab: T) => void] {
  const jump = useViewJump(opts?.page)
  const jumpTo = jump && (ids as readonly string[]).includes(jump.view) ? jump.view as T : null
  const [tab, setTabState] = useState<T>(() => {
    if (jumpTo !== null) return jumpTo
    let raw: string | null = null
    try { raw = sessionStorage.getItem(storageKey) } catch { /* ohne Speicher der erste Reiter */ }
    return readStoredTab(raw, ids, fallback, opts?.migrate)
  })
  const setTab = useCallback((next: T) => {
    setTabState(next)
    try { sessionStorage.setItem(storageKey, next) } catch { /* ohne Speicher bleibt die Wahl bis zum Verlassen */ }
  }, [storageKey])
  const seq = jump?.seq
  const done = jump?.done
  useEffect(() => {
    if (jumpTo === null || !done) return
    setTab(jumpTo)
    done()
  }, [jumpTo, seq, done, setTab])
  return [tab, setTab]
}

export default function Tabs<T extends string>({ label, idPrefix, tabs, value, onChange }: {
  label: string
  idPrefix: string
  tabs: readonly TabDef<T>[]
  value: T
  onChange: (tab: T) => void
}) {
  const refs = useRef(new Map<T, HTMLButtonElement>())
  const ids = tabs.map((t) => t.id)
  const onKey = (e: KeyboardEvent) => {
    const next = nextTab(ids, value, e.key)
    if (next === null) return
    e.preventDefault()
    onChange(next)
    const el = refs.current.get(next)
    el?.focus()
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  return (
    <div role="tablist" aria-label={label} className="flex overflow-x-auto gap-1 border-b border-line mb-4 no-print" onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} ref={(el) => { if (el) refs.current.set(t.id, el); else refs.current.delete(t.id) }} type="button" role="tab"
          id={`${idPrefix}-tab-${t.id}`} aria-controls={`${idPrefix}-${t.id}`} aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)}
          className="shrink-0 whitespace-nowrap min-h-9 px-4 py-2 -mb-px cursor-pointer border-0 border-b-2 border-solid border-transparent bg-transparent text-m text-muted font-medium hover:text-text aria-selected:border-accent aria-selected:text-text aria-selected:font-strong">
          {t.label}
          {t.count !== undefined && <> <span className="text-s text-muted">{t.count}</span></>}
          {t.attention && <><span aria-hidden className="ml-1 text-amber">●</span><span className="sr-only">, etwas offen</span></>}
        </button>
      ))}
    </div>
  )
}

export function TabPanel<T extends string>({ idPrefix, id, value, keepMounted = false, children }: {
  idPrefix: string
  id: T
  value: T
  keepMounted?: boolean
  children: ReactNode
}) {
  const [opened, setOpened] = useState(keepMounted || value === id)
  if (!opened && value === id) setOpened(true)
  return (
    <div role="tabpanel" id={`${idPrefix}-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} hidden={value !== id} tabIndex={0}>
      {(opened || value === id) && children}
    </div>
  )
}
