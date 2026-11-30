// Ein Menü für seltene Aktionen (#765, Punkt 6), zuerst je Mietverhältnis in den Stammdaten. Gebaut auf dem Popover des
// Repos (popover.tsx): im Top-Layer, Esc und Klick daneben schließen, der Fokus geht an den Knopf zurück, am Handy als
// Blatt unten. Dazu das Muster „Menü“ der ARIA-Praxis: Knopf mit `aria-haspopup="menu"`, das Popover mit `role="menu"`,
// Einträge als `menuitem`, Pfeiltasten, Pos1 und Ende; der Fokus beginnt auf dem ersten Eintrag. Ein gesperrter Eintrag
// bleibt erreichbar (`aria-disabled`, nicht `disabled`) und trägt seinen Grund sichtbar und im Namen.
import { Fragment, useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { usePopover } from './popover'

export type MenuItem<Id extends string = string> = {
  id: Id
  label: string
  // Warum der Eintrag gerade nicht geht; null: wählbar
  reason: string | null
  danger?: boolean
}

type Props<Id extends string> = {
  // Wofür das Menü gilt, für Vorleser hinter „Mehr“ (etwa der Name des Mieters)
  context: string
  items: MenuItem<Id>[]
  onSelect: (id: Id) => void
}

// Gestaltung in tw.css (`menu-item`, `menu-danger`): gesperrt sichtbar gedämpft, Gefahr immer in Rot, nicht nur beim
// Überfahren. Ein Eintrag mit Gefahr trägt im Text selbst „…“, denn eine Rückfrage folgt (tenancyActions.ts).
const itemClass = (item: MenuItem) => `btn ghost small menu-item${item.danger ? ' menu-danger' : ''}`

const entries = (menu: HTMLElement | null) => [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]

export function ActionMenu<Id extends string>({ context, items, onSelect }: Props<Id>) {
  const pop = usePopover({ onOpen: (el) => entries(el)[0]?.focus() })
  const reasonId = useId()
  // Gewählt wird erst, wenn das Menü zu ist und den Fokus an den Knopf zurückgegeben hat: Ein Seitenfenster oder eine
  // Rückfrage, die die Wahl öffnet, setzt den Fokus danach selbst, und er geht beim Schließen an „Mehr“ zurück.
  const chosen = useRef<Id | null>(null)
  useEffect(() => {
    if (pop.open || chosen.current === null) return
    const id = chosen.current
    chosen.current = null
    onSelect(id)
  }, [pop.open])

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    // Menümuster: Die Einträge sind kein Halt der Tabulatortaste; Tab verlässt das Menü, der Fokus geht an „Mehr“.
    if (e.key === 'Tab') {
      e.preventDefault()
      pop.hide()
      return
    }
    const list = entries(e.currentTarget.closest('[role="menu"]'))
    if (list.length === 0) return
    const at = list.indexOf(document.activeElement as HTMLElement)
    const next = e.key === 'ArrowDown' ? (at + 1) % list.length
      : e.key === 'ArrowUp' ? (at - 1 + list.length) % list.length
        : e.key === 'Home' ? 0
          : e.key === 'End' ? list.length - 1
            : null
    if (next === null) return
    e.preventDefault()
    list[next]?.focus()
  }

  return (
    <>
      <button type="button" className="btn small secondary" aria-haspopup="menu" {...pop.trigger}>
        Mehr{' '}<span className="sr-only">zu {context}</span>
      </button>
      {pop.render({
        // Keine Anzeige-Utility am Popover selbst: `flex` schlüge das `display: none` des geschlossenen Popovers.
        className: 'action-menu',
        role: 'menu',
        label: `Aktionen zu ${context}`,
        children: <div role="none" className="flex flex-col gap-1">
          {/* Am Handy steht das Menü als Blatt unten, fern der Zeile: dort sagt der Name, wofür es gilt. Vorleser hören ihn
              im Namen des Menüs. */}
          <p data-menu-title="" aria-hidden="true" className="sm:hidden m-0 font-strong">{context}</p>
          {items.map((item, i) => (<Fragment key={item.id}>
          {item.danger && i > 0 && <div role="separator" className="menu-separator" />}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={itemClass(item)}
            aria-disabled={item.reason !== null ? true : undefined}
            aria-describedby={item.reason !== null ? `${reasonId}-${i}` : undefined}
            onKeyDown={onKeyDown}
            onClick={() => {
              if (item.reason !== null) return
              chosen.current = item.id
              pop.hide()
            }}
          >
            {item.label}
            {item.reason !== null && <span id={`${reasonId}-${i}`} className="block muted text-s font-normal">{item.reason}</span>}
          </button>
          </Fragment>))}
        </div>,
      })}
    </>
  )
}
