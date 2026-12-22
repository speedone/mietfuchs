// Das Suchfenster der globalen Suche (#1060, Entwurf docs/superpowers/specs/2026-12-19-globale-suche-design.md): ein
// modaler `<dialog>` oben in der Mitte, das Feld als Combobox über einer Liste in Gruppen (wie die Suche der Hilfe:
// `aria-activedescendant` erst nach einer Pfeiltaste, eine Gruppe je Art). Die Regeln stehen in globalSearch.ts.
//
// Enter fängt hier niemand ab (Wächter S13): Das Feld steht in einem Formular, und Enter schickt es ab. Kommt Enter, ehe
// die Antwort zur aktuellen Anfrage da ist, wartet es auf sie (Durchsicht des Entwurfs, S8), statt einen Treffer einer
// überholten Anfrage zu öffnen. Esc schließt sofort (der Browser schließt den Dialog); das Feld ist deshalb `type="text"`, denn ein Suchfeld des
// Browsers leerte sich beim ersten Esc nur.
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { api, errorText, fmtEuro } from '../api'
import { SEARCH_MIN_LENGTH, type SearchResponse } from '../../../shared/search.ts'
import {
  BADGES, contextText, hitCount, hitCountText, listEntries, localSearch, searchSections, targetText,
  type ListEntry, type SearchItem,
} from '../globalSearch'

const DEBOUNCE_MS = 150
export const EMPTY_TEXT = 'Nichts gefunden. Gesucht wird in Namen, Wohnungen, Rechnungen, Beträgen, Daten, Dokumenten, Anleitungen und im Lexikon.'

type Props = {
  open: boolean
  // Das gewählte Objekt: steht in derselben Stufe zuerst und ist der Bereich „Nur …“
  property: { id: string; name: string } | null
  // Ab zwei Objekten nennt jede Zeile ihr Objekt
  multiProperty: boolean
  hasHeatingPlant: boolean
  periodLabelOf: (propertyId: string | null, key: string) => string
  onClose: () => void
  // Nach dem Schließen: App.tsx springt (globalSearch.ts `jumpOf`)
  onOpen: (item: SearchItem) => void
}

const SearchIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round"
    aria-hidden="true" focusable="false" className="shrink-0 text-muted">
    <circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" />
  </svg>
)

export default function SearchDialog({ open, property, multiProperty, hasHeatingPlant, periodLabelOf, onClose, onOpen }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const uid = useId()
  const [query, setQuery] = useState('')
  const [only, setOnly] = useState(false)
  const [result, setResult] = useState<{ key: string; response: SearchResponse } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(0)
  const [inList, setInList] = useState(false)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [pendingEnter, setPendingEnter] = useState(false)

  const q = query.trim()
  // Nur die Kennung zählt: App.tsx zeichnet `property` bei jedem Neuzeichnen neu (Durchsicht des Zweigs)
  const propertyId = property?.id ?? null
  const scopeId = only && propertyId ? propertyId : null
  const key = `${scopeId ?? ''}|${q}`
  const serverWanted = q.length >= SEARCH_MIN_LENGTH
  const ready = !serverWanted || result?.key === key

  // Öffnen und Schließen folgen `open`; der Fokus ins Feld in derselben Runde (am Handy öffnet nur das die Tastatur).
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      input.current?.focus()
      input.current?.select()
    } else if (!open && d.open) d.close()
  }, [open])

  // Abfrage mit kurzer Pause; eine neue Eingabe bricht die alte ab.
  useEffect(() => {
    if (!open || !serverWanted) return
    const ctl = new AbortController()
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q })
      if (scopeId) params.set('only', scopeId)
      else if (propertyId) params.set('prefer', propertyId)
      api<SearchResponse>(`/api/search?${params.toString()}`, { signal: ctl.signal })
        .then((response) => { if (!ctl.signal.aborted) { setResult({ key, response }); setError(null) } })
        .catch((e: unknown) => { if (!ctl.signal.aborted) setError(errorText(e)) })
    }, DEBOUNCE_MS)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [open, serverWanted, q, scopeId, propertyId, key])

  const local = useMemo(() => (scopeId ? [] : localSearch(q, { hasHeatingPlant, multiProperty })), [q, scopeId, hasHeatingPlant, multiProperty])
  const sections = useMemo(() => searchSections(result?.key === key ? result.response : null, local), [result, key, local])
  const groups = useMemo(() => listEntries(sections, expanded), [sections, expanded])
  const flat: ListEntry[] = groups.flat()
  const total = hitCount(sections)
  const current = flat[Math.min(active, flat.length - 1)]
  const optionId = (i: number) => `${uid}-option-${i}`

  // Klick daneben schließt nur, wenn er daneben begann: Wer im Feld markiert und außerhalb loslässt, bleibt (wie Drawer.tsx)
  const downOutside = useRef(false)
  // Schließen auf jedem Weg außer Esc (das schließt der Browser und meldet `close`); `onClose` darf doppelt kommen.
  const shut = () => {
    if (ref.current?.open) ref.current.close()
    onClose()
  }
  const choose = (entry: ListEntry | undefined) => {
    if (!entry) return
    if (entry.type === 'more') {
      // Aufklappen; aktiv wird der erste Eintrag, der dazukommt (Durchsicht des Entwurfs, K3)
      const at = flat.indexOf(entry)
      setExpanded((s) => new Set([...s, entry.section]))
      setActive(at)
      setInList(true)
      return
    }
    shut()
    onOpen(entry.item)
  }

  // Enter vor der Antwort: sobald sie da ist, den ersten Treffer
  useEffect(() => {
    if (!pendingEnter || !ready) return
    setPendingEnter(false)
    choose(flat[active])
  })

  const type = (value: string) => {
    setQuery(value)
    setActive(0)
    setInList(false)
    setExpanded(new Set())
    setPendingEnter(false)
    setError(null)
  }
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && flat.length > 0) {
      e.preventDefault()
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((a) => (a + step + flat.length) % flat.length)
      setInList(true)
    }
  }
  useEffect(() => {
    if (inList) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' })
  })

  const scope = (value: boolean) => {
    setOnly(value)
    setActive(0)
    setInList(false)
    setExpanded(new Set())
    input.current?.focus()
  }
  const status = !serverWanted ? '' : error ? error : !ready ? 'Sucht …' : total === 0 ? EMPTY_TEXT : hitCountText(total)
  const showList = flat.length > 0
  let index = -1

  return (
    <dialog ref={ref} className="search-dialog" aria-label="Suchen" onClose={onClose}
      onMouseDown={(e) => { downOutside.current = e.target === ref.current }}
      onClick={(e) => { if (e.target === ref.current && downOutside.current) shut(); downOutside.current = false }}>
      <div className="search-panel">
        <form role="search" noValidate className="flex items-center gap-3 border-b border-line px-4 py-3"
          onSubmit={(e) => { e.preventDefault(); if (ready) choose(current); else setPendingEnter(true) }}>
          <SearchIcon />
          <input ref={input} type="text" enterKeyHint="search" role="combobox" aria-label="Suchen" autoComplete="off" spellCheck={false}
            aria-autocomplete="list" aria-expanded={showList} aria-controls={showList ? `${uid}-list` : undefined}
            aria-activedescendant={inList && showList ? optionId(Math.min(active, flat.length - 1)) : undefined}
            placeholder="Mieter, Wohnung, Rechnung, Betrag …" value={query}
            onChange={(e) => type(e.target.value)} onKeyDown={onKey}
            className="min-w-0 flex-1 border-0 bg-transparent px-1 text-l" />
          <button type="button" className="btn secondary small" onClick={shut}>
            Esc<span className="sr-only"> (Suche schließen)</span>
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 text-s text-muted">
          <span>Suche in:</span>
          <button type="button" aria-pressed={!only} onClick={() => scope(false)}
            className="btn secondary small rounded-full aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent">Allen Objekten</button>
          {property && (
            <button type="button" aria-pressed={only} onClick={() => scope(true)}
              className="btn secondary small rounded-full aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent">Nur {property.name}</button>
          )}
          <span className="ml-auto tabular-nums" aria-hidden="true">{serverWanted && ready && total > 0 ? hitCountText(total) : ''}</span>
        </div>
        {/* Die Zahl bzw. der Leerzustand für Vorleser; die Liste selbst sagen sie, sobald man mit den Pfeiltasten hineingeht. */}
        <p role="status" className={serverWanted && ready && total === 0 ? 'm-0 px-4 py-6 text-m text-muted' : 'sr-only'}>{status}</p>
        {showList && (
          <div role="listbox" id={`${uid}-list`} aria-label="Treffer" className="search-results">
            {sections.map((s, si) => (
              <div key={s.key} role="group" aria-label={s.label}>
                <div aria-hidden="true" className="px-4 pt-3 pb-1 text-xs font-bold uppercase tracking-wide text-muted">{s.label}</div>
                {(groups[si] ?? []).map((entry) => {
                  index += 1
                  const i = index
                  const isActive = current === entry
                  if (entry.type === 'more') {
                    return (
                      <div key={`more-${s.key}`} id={optionId(i)} role="option" aria-selected={isActive}
                        className="search-option text-s text-accent-text" onMouseMove={() => setActive(i)} onClick={() => choose(entry)}>
                        <span className="flex-1">{entry.label}</span>
                        {isActive && <kbd aria-hidden="true" className="search-enter">Enter ↵</kbd>}
                      </div>
                    )
                  }
                  const item = entry.item
                  const amount = 'amountCents' in item && typeof item.amountCents === 'number' ? fmtEuro(item.amountCents) : null
                  return (
                    <Fragment key={`${item.kind}:${item.id}`}>
                      <div id={optionId(i)} role="option" aria-selected={isActive} className="search-option"
                        onMouseMove={() => setActive(i)} onClick={() => choose(entry)}>
                        <span aria-hidden="true" className="search-badge">{BADGES[item.kind]}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-text">{item.title}</span>
                          <span className="block truncate text-s text-muted">{contextText(item, multiProperty)}</span>
                        </span>
                        {amount && <span className="shrink-0 tabular-nums text-text">{amount}</span>}
                        {isActive && <kbd aria-hidden="true" className="search-enter">Enter ↵</kbd>}
                      </div>
                    </Fragment>
                  )
                })}
              </div>
            ))}
          </div>
        )}
        {/* Über 50 Treffern einer aufgeklappten Gruppe; außerhalb der listbox, in der nur Gruppen und Optionen stehen */}
        {sections.filter((s) => s.note && expanded.has(s.key)).map((s) => (
          <p key={`note-${s.key}`} className="m-0 border-t border-line px-4 py-1 text-xs text-muted">{s.label}: {s.note}</p>
        ))}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-xs text-muted">
          <span className="max-sm:hidden" aria-hidden="true">↑ ↓ wählen · Enter öffnen · Esc schließen</span>
          {current?.type === 'item' && <span className="ml-auto truncate">Öffnet: {targetText(current.item, periodLabelOf)}</span>}
        </div>
      </div>
    </dialog>
  )
}
