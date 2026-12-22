// Filter einer Liste oder eines Berichts (#1139), einmal für alle: der Knopf „Filter (2)“, der Bereich, den er aufklappt, und
// die Marken der gesetzten Filter. Zustand hinein (`value`), Änderung heraus (`onChange`), nichts hängt an einer Tabelle.
//
//   const panel = useFilterPanel()
//   <div onKeyDown={panel.onKeyDown}>
//     <FilterButton panel={panel} count={marks.length} />
//     <FilterPanel panel={panel} groups={…} ranges={…} value={value} onChange={setValue} />
//     <FilterMarks panel={panel} marks={marks} value={value} onChange={setValue} onReset={…} />
//   </div>
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { foldSearch } from '../../../shared/search.ts'
import { toggleFilter, withoutMark, withRange, type FilterMark, type FilterRange, type FilterValue } from '../filterView'
import { rangeProblem, type FilterGroup, type RangeText } from '../tableView'
import { useSettled } from '../useSettled'
import DisclosureButton from './DisclosureButton'
import { FieldMessage } from './Field'

export type FilterPanelState = {
  id: string
  open: boolean
  toggle: () => void
  button: RefObject<HTMLButtonElement | null>
  // An das Element um Knopf und Bereich: Esc schließt den offenen Bereich und nur ihn, nicht das Seitenfenster darum herum.
  onKeyDown: (e: KeyboardEvent) => void
}
export function useFilterPanel(): FilterPanelState {
  const id = useId()
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return {
    id,
    open,
    toggle: () => setOpen(!open),
    button,
    onKeyDown: (e) => {
      if (!open || e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing || !(e.target instanceof Element)) return
      if (e.target !== button.current && e.target.closest('[data-filter-panel]') === null) return
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    },
  }
}

export function FilterButton({ panel, count, label = 'Filter', className = '' }: { panel: FilterPanelState; count: number; label?: string; className?: string }) {
  const text = count > 0 ? `${label} (${count})` : label
  return <DisclosureButton ref={panel.button} open={panel.open} onToggle={panel.toggle} closedLabel={text} openLabel={text} controls={panel.id} className={`btn secondary ${className}`.trim()} />
}

// Bis zu so vielen Werten als Chips, darüber als Liste mit Suche: 50 Objekte wären sonst eine Wand.
const MAX_CHIPS = 9

// Sonst gilt in einer Gruppe eines von mehreren; wo alle zutreffen müssen, steht es da.
const AllNote = ({ group: g }: { group: FilterGroup }) => (g.all && g.chips.length > 1 ? <small className="muted">Mehrere gewählte müssen alle zutreffen.</small> : null)

function Chips({ group: g, onToggle }: { group: FilterGroup; onToggle: (id: string) => void }) {
  return (
    <div role="group" aria-label={g.group} className="filter-group">
      <span className="filter-title">{g.group}</span>
      <AllNote group={g} />
      <div className="table-chips">
        {g.chips.map((c) => (
          <button key={c.id} type="button" aria-pressed={c.pressed} onClick={() => onToggle(c.id)}
            className="btn secondary small rounded-full aria-pressed:bg-accent-soft aria-pressed:text-accent-strong aria-pressed:border-accent">
            {c.label}{c.count !== undefined && <>{' '}<span className="muted">({c.count})</span></>}
          </button>
        ))}
      </div>
    </div>
  )
}

function ManyValues({ group: g, onToggle }: { group: FilterGroup; onToggle: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const wanted = foldSearch(query.trim())
  const listed = g.chips.filter((c) => foldSearch(c.label).includes(wanted))
  return (
    <div role="group" aria-label={g.group} className="filter-group">
      <span className="filter-title">{g.group}</span>
      <AllNote group={g} />
      <input type="search" value={query} aria-label={`${g.group} suchen`} placeholder="Suchen" onChange={(e) => setQuery(e.target.value)} />
      <div className="filter-options">
        {listed.map((c) => (
          <label key={c.id} className="checkline">
            <input type="checkbox" checked={c.pressed} onChange={() => onToggle(c.id)} />
            <span>{c.label}{c.count !== undefined && <>{' '}<span className="muted">({c.count})</span></>}</span>
          </label>
        ))}
        {listed.length === 0 && <p className="muted m-0">Kein Eintrag passt.</p>}
      </div>
    </div>
  )
}

function RangeFields({ range, text, onChange }: { range: FilterRange; text: RangeText; onChange: (text: RangeText) => void }) {
  const id = useId()
  // Ein Fehler erst nach einer Pause oder beim Verlassen des Felds: „8“ auf dem Weg zu „80“ ist keiner.
  const typed = `${text.from}|${text.to}`
  const settled = useSettled(typed)
  const [left, setLeft] = useState<string | null>(null)
  const problem = settled === typed || left === typed ? rangeProblem(range, text) : null
  const described = [range.hint ? `${id}-hinweis` : null, problem !== null ? `${id}-fehler` : null].filter(Boolean).join(' ') || undefined
  const field = (side: 'from' | 'to', word: string) => (
    <label className="table-range-side">
      <span className="muted text-s">{word}</span>
      <input inputMode="decimal" value={text[side]} aria-label={`${range.label} ${word}, in ${range.unit}`} aria-invalid={problem !== null || undefined} aria-describedby={described}
        onChange={(e) => onChange({ ...text, [side]: e.target.value })} onBlur={() => setLeft(typed)} />
    </label>
  )
  return (
    <div role="group" aria-label={`${range.label} von bis`} className="filter-group">
      <span className="filter-title">{`${range.label}${range.unit === range.label ? '' : ` (${range.unit})`}`}</span>
      <div className="table-range">{field('from', 'von')}{field('to', 'bis')}</div>
      {range.hint && <small id={`${id}-hinweis`} className="muted">{range.hint}</small>}
      {problem !== null && <FieldMessage id={`${id}-fehler`} error={problem} announce />}
    </div>
  )
}

// `children`: was sonst hineingehört, vor den Filtern (Listen am Handy: „Sortieren nach“)
export function FilterPanel({ panel, groups, ranges, value, onChange, children, className = '' }: {
  panel: FilterPanelState
  groups: readonly FilterGroup[]
  ranges: readonly FilterRange[]
  value: FilterValue
  onChange: (value: FilterValue) => void
  children?: ReactNode
  className?: string
}) {
  if (!panel.open) return null
  const toggle = (id: string) => onChange(toggleFilter(value, id))
  const rank = (g: FilterGroup): number => (g.first ? 0 : g.chips.length <= MAX_CHIPS ? 1 : 2)
  return (
    <div id={panel.id} role="group" aria-label="Filter" data-filter-panel className={`filter-panel no-print ${className}`.trim()}>
      {children}
      {/* Die langen Listen nach den Chips: Fünfzig Objekte schöben „Frei“ sonst am Handy aus dem Bild */}
      {[...groups].sort((a, b) => rank(a) - rank(b)).map((g) => (g.chips.length > MAX_CHIPS ? <ManyValues key={g.group} group={g} onToggle={toggle} /> : <Chips key={g.group} group={g} onToggle={toggle} />))}
      {ranges.map((r) => <RangeFields key={r.id} range={r} text={value.ranges?.[r.id] ?? { from: '', to: '' }} onChange={(t) => onChange(withRange(value, r.id, t))} />)}
    </div>
  )
}

// Die gesetzten Filter, immer zu sehen und einzeln abzuwählen. Ohne gesetzte steht nichts da. Verschwindet die Marke unter
// dem Fokus, geht er an die nächste, sonst an den Knopf „Filter“. `resettable`: Es ist etwas gesetzt, das schon ein Feld darüber
// zeigt (Jahr eines Berichts); dann steht auch ohne Marke „Alle zurücksetzen“ da.
export function FilterMarks({ panel, marks, value, onChange, onReset, resettable = false }: {
  panel: FilterPanelState
  marks: readonly FilterMark[]
  value: FilterValue
  onChange: (value: FilterValue) => void
  onReset: () => void
  resettable?: boolean
}) {
  const box = useRef<HTMLDivElement>(null)
  const removed = useRef<{ at: number; kind: FilterMark['kind']; id: string } | null>(null)
  useEffect(() => {
    const gone = removed.current
    // Beim Klick kann der Effekt des vorigen Renderns noch ausstehen; er sieht die Marke noch und holte den Fokus auf sie zurück.
    if (gone === null || marks.some((m) => m.kind === gone.kind && m.id === gone.id)) return
    removed.current = null
    const list = [...(box.current?.querySelectorAll<HTMLButtonElement>('[data-filter-mark]') ?? [])]
    const next = list[Math.min(gone.at, list.length - 1)] ?? panel.button.current
    next?.focus()
  }, [marks, panel.button])
  if (marks.length === 0 && !resettable) return null
  return (
    <div ref={box} role="group" aria-label="Gesetzte Filter" className="table-chips no-print">
      {marks.map((m, i) => (
        <button key={`${m.kind}:${m.id}`} type="button" data-filter-mark aria-label={`${m.note ? `${m.label} (${m.note})` : m.label}: Filter entfernen`}
          className={`btn secondary small rounded-full ${m.note ? 'text-muted' : 'bg-accent-soft text-accent-strong border-accent'}`}
          onClick={() => { removed.current = { at: i, kind: m.kind, id: m.id }; onChange(withoutMark(value, m)) }}>
          {m.note ? `${m.label} (${m.note})` : m.label} <span aria-hidden="true">✕</span>
        </button>
      ))}
      <button type="button" className="btn small ghost" onClick={() => { onReset(); panel.button.current?.focus() }}>Alle zurücksetzen</button>
    </div>
  )
}
