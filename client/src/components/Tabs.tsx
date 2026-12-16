// Reiter innerhalb einer Seite (#991, Konzept docs/superpowers/specs/2026-12-16-navigation-reiter-texte-design.md,
// Abschnitt 2). Vorbild ist die Reiterleiste von „Ausstattung & Wartung“: W3C-Muster Tabs mit wanderndem tabIndex,
// Pfeil links/rechts, Pos1 und Ende (Regeln in tabs.ts), die Wahl je Sitzung in sessionStorage.
// Ein Panel wird erst beim ersten Öffnen eingehängt und bleibt danach eingehängt (nur verborgen), damit Entwürfe den
// Wechsel überleben und eine Seite nicht alles auf einmal lädt; `keepMounted` hängt es sofort ein.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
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
  // Rollt die Leiste (am Handy), zeigt ein auslaufender Rand, wo noch Reiter folgen (Bedienprüfung #991, tw.css `[data-more]`)
  const listRef = useRef<HTMLDivElement>(null)
  // Neu gemessen wird auch, wenn sich nur eine Beschriftung ändert: Die Leiste behält ihre Größe, ihr Inhalt nicht
  // (Integrationsdurchsicht, K4).
  const labels = tabs.map((t) => t.label).join('\u0000')
  const [more, setMore] = useState<'start' | 'end' | 'both' | null>(null)
  const measure = useCallback(() => {
    const el = listRef.current
    if (!el) return
    const before = el.scrollLeft > 1
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setMore(before && after ? 'both' : before ? 'start' : after ? 'end' : null)
  }, [])
  useEffect(() => {
    measure()
    const el = listRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, labels])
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
    <div ref={listRef} role="tablist" aria-label={label} data-more={more ?? undefined} onScroll={measure}
      className="tab-list flex overflow-x-auto overflow-y-hidden gap-1 mb-4 no-print" onKeyDown={onKey}>
      {tabs.map((t) => (
        <button key={t.id} ref={(el) => { if (el) refs.current.set(t.id, el); else refs.current.delete(t.id) }} type="button" role="tab"
          id={`${idPrefix}-tab-${t.id}`} aria-controls={`${idPrefix}-${t.id}`} aria-selected={value === t.id}
          tabIndex={value === t.id ? 0 : -1} onClick={() => onChange(t.id)}
          className="shrink-0 whitespace-nowrap min-h-9 px-4 py-2 cursor-pointer border-0 border-b-2 border-solid border-transparent bg-transparent text-m text-muted font-medium hover:text-text aria-selected:border-accent aria-selected:text-text aria-selected:font-strong">
          {t.label}
          {t.count !== undefined && <> <span className="text-s text-muted">{t.count}</span></>}
          {t.attention && <><span aria-hidden className="ml-1 text-amber">●</span><span className="sr-only">, etwas offen</span></>}
        </button>
      ))}
    </div>
  )
}

const RevisitContext = createContext(0)

// Lädt neu, sobald der Reiter, in dem der Aufrufer steht, wieder geöffnet wird (nicht beim ersten Öffnen, da lädt die
// Seite ohnehin). Außerhalb eines Reiters tut es nichts.
export function useTabRevisit(reload: () => unknown): void {
  const visits = useContext(RevisitContext)
  const latest = useRef(reload)
  useLayoutEffect(() => { latest.current = reload })
  useEffect(() => { if (visits > 0) void latest.current() }, [visits])
}

export function TabPanel<T extends string>({ idPrefix, id, value, keepMounted = false, children }: {
  idPrefix: string
  id: T
  value: T
  keepMounted?: boolean
  children: ReactNode
}) {
  const active = value === id
  const [opened, setOpened] = useState(keepMounted || active)
  // Wie oft der Reiter wieder geöffnet wurde, nachdem er schon eingehängt war (Durchsicht Schritt 4, M1): Ein Reiter
  // bleibt eingehängt, damit Entwürfe den Wechsel überleben, sah aber sonst nicht, was ein anderer Reiter geändert hat
  // (im Kontoauszug gebucht, unter „Zahlungen“ weiter offen). Wer lädt, ruft `useTabRevisit(reload)`.
  const [visits, setVisits] = useState(0)
  const [wasActive, setWasActive] = useState(active)
  if (wasActive !== active) {
    setWasActive(active)
    if (active && opened) setVisits((v) => v + 1)
  }
  if (!opened && active) setOpened(true)
  return (
    <div role="tabpanel" id={`${idPrefix}-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`} hidden={!active} tabIndex={0}>
      <RevisitContext.Provider value={visits}>{(opened || active) && children}</RevisitContext.Provider>
    </div>
  )
}
