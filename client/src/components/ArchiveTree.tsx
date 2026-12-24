// Der Baum der Unterlagen (#802, Entwurf 5.1, 10) nach dem W3C-Muster „treeview“: eine Liste `role="tree"` mit den
// sichtbaren Zeilen als `treeitem` (`aria-level`, `aria-expanded`, `aria-selected`), ein Tab-Halt mit wanderndem
// `tabIndex`, Pfeiltasten, Pos1 und Ende (Regel in unterlagenView.ts `treeKey`). Den Pfeil zeichnet die Regel für
// `.disclosure` (S33). Ein Klick wählt und klappt einen zugeklappten Ordner auf, ein zweiter Klick klappt ihn zu. Dateien lassen sich auf jeden Platz ziehen, der Ablage annimmt (`canHoldFolders`).
//
// Eigenbau statt React Aria (Entwurf 10, Rückfallweg): Das Paket ist in dieser Umgebung nicht installiert; ohne Ziehen
// von Dokumenten zwischen Ordnern, dafür „Verschieben nach …“ (Tastatur, Handy).
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import type { ArchiveNode } from '../../../shared/archiveTree.ts'
import { canHoldFolders, treeKey, treeRows } from '../unterlagenView'

// Einrückung je Ebene; Tailwind erzeugt nur, was wörtlich dasteht.
const INDENT = ['pl-0', 'pl-0', 'pl-4', 'pl-8', 'pl-12', 'pl-16', 'pl-20', 'pl-24', 'pl-28']
const indent = (level: number): string => INDENT[Math.min(level, INDENT.length - 1)] ?? 'pl-28'

const ICONS: Partial<Record<ArchiveNode['kind'], string>> = { property: '🏠', archivedProperties: '🗄️', folder: '📁', devices: '🔧', damages: '💧', works: '🛠️', claims: '💶', loans: '🏦' }

export default function ArchiveTree({ tree, expanded, selected, onToggle, onSelect, onDropFiles, label = 'Unterlagen' }: {
  tree: readonly ArchiveNode[]
  expanded: ReadonlySet<string>
  selected: string | null
  onToggle: (id: string, open: boolean) => void
  onSelect: (id: string) => void
  onDropFiles?: (id: string, files: File[]) => void
  label?: string
}) {
  const rows = treeRows(tree, expanded)
  const [focused, setFocused] = useState<string | null>(selected)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const items = useRef(new Map<string, HTMLLIElement>())
  const moved = useRef(false)
  const current = rows.some((r) => r.id === focused) ? focused : rows.some((r) => r.id === selected) ? selected : rows[0]?.id ?? null
  useEffect(() => {
    if (!moved.current || current === null) return
    moved.current = false
    items.current.get(current)?.focus()
  }, [current])

  const onKey = (e: KeyboardEvent) => {
    if (current === null) return
    const action = treeKey(e.key, current, rows, expanded)
    if (!action) return
    e.preventDefault()
    if ('focus' in action) { moved.current = true; setFocused(action.focus) }
    else if ('expand' in action) onToggle(action.expand, true)
    else if ('collapse' in action) onToggle(action.collapse, false)
    else onSelect(action.select)
  }
  const dropProps = (n: ArchiveNode) => (onDropFiles && canHoldFolders(n) ? {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropOn(n.id) } },
    onDragLeave: () => setDropOn((d) => (d === n.id ? null : d)),
    onDrop: (e: DragEvent) => { e.preventDefault(); setDropOn(null); const files = [...e.dataTransfer.files]; if (files.length > 0) onDropFiles(n.id, files) },
  } : {})

  return (
    <ul role="tree" aria-label={label} className="list-none m-0 p-0" onKeyDown={onKey}>
      {rows.map((r) => {
        const n = r.node
        const open = expanded.has(n.id)
        const isSelected = n.id === selected
        return (
          <li key={n.id} role="treeitem" aria-level={r.level} aria-posinset={r.posInSet} aria-setsize={r.setSize} aria-selected={isSelected} aria-expanded={r.hasChildren ? open : undefined}
            tabIndex={n.id === current ? 0 : -1} ref={(el) => { if (el) items.current.set(n.id, el); else items.current.delete(n.id) }}
            onFocus={(e) => { if (e.target === e.currentTarget) setFocused(n.id) }}
            onClick={() => { setFocused(n.id); if (r.hasChildren && (!open || isSelected)) onToggle(n.id, !open); onSelect(n.id) }}
            data-node={n.id}
            className={`${r.hasChildren ? 'disclosure ' : ''}flex items-center gap-1 min-h-9 pr-2 rounded-m cursor-pointer ${indent(r.level)} ${isSelected ? 'bg-accent-soft font-strong' : 'hover:bg-hover'} ${dropOn === n.id ? 'outline-2 outline-dashed outline-accent' : ''}`}
            {...dropProps(n)}>
            {!r.hasChildren && <span aria-hidden="true" className="inline-block w-4" />}
            <span aria-hidden="true">{ICONS[n.kind] ?? (n.custom ? '📁' : '🗂️')}</span>
            <span className={n.custom ? 'text-accent-strong' : n.archived ? 'text-muted' : undefined}>{n.label}</span>
          </li>
        )
      })}
    </ul>
  )
}
