// Eine Zeile oder Karte, die per Klick bedient wird und kein <button> ist (`role="button"`), muss sich wie ein Knopf
// bedienen lassen: Enter und Leertaste lösen aus (#758). Die Leertaste ohne `preventDefault` rollte die Seite.
// Nur, was die Zeile selbst trifft: Ein Tastendruck in einem Knopf darin gehört dem Knopf.
import type { KeyboardEvent } from 'react'

export const onActivateKey = (activate: () => void) => (e: KeyboardEvent<HTMLElement>): void => {
  if (e.target !== e.currentTarget) return
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  activate()
}
