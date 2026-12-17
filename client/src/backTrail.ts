// Rückweg nach einem Sprung (#1004): Wer aus dem Inhalt einer Seite auf eine andere springt („Hier beheben →“,
// „Mietverhältnisse prüfen“ …), sieht dort oben „← Zurück zu „{Seite}““. Die App (App.tsx) merkt sich die Seite, die
// Höhe, auf der sie stand, und den Knopf, von dem der Sprung ausging; zurück steht der Fokus wieder auf ihm.
//
// Gemerkt wird nur ein Schritt (der letzte Sprung), und nur, was nach dem neuen Aufbau der Seite wiederzufinden ist:
// Die Seite wird beim Wechsel ausgehängt, offene Fenster und Entwürfe sind dann weg (ein offenes Formular fragt vorher
// ohnehin), die Reiter merken sich die Seiten selbst je Sitzung. Den Knopf erkennt der Rückweg an seinem Text und an
// der Stelle unter den gleich beschrifteten Bedienelementen in `main`: eine Kennung tragen die Knöpfe nicht, und eine
// Referenz auf das Element überlebte das Aushängen nicht. Findet er ihn nicht mehr, steht der Fokus auf dem Titel.
export type FocusKey = { text: string; index: number }

const FOCUSABLE = 'button, a[href], [role="button"], [tabindex]:not([tabindex="-1"])'

const labelOf = (el: Element): string => (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim()

export function focusKeyOf(el: Element | null, root: Element | null): FocusKey | null {
  if (!el || !root || el === root || !root.contains(el) || !el.matches(FOCUSABLE)) return null
  const text = labelOf(el)
  if (!text) return null
  const same = [...root.querySelectorAll(FOCUSABLE)].filter((e) => labelOf(e) === text)
  const index = same.indexOf(el)
  return index < 0 ? null : { text, index }
}

export function findByFocusKey(root: Element | null, key: FocusKey | null): HTMLElement | null {
  if (!root || !key) return null
  const same = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => labelOf(e) === key.text)
  return same[key.index] ?? null
}

// Der Knopf unter dem Zeiger beim Drücken (Durchsicht S2): Safari und Firefox auf dem Mac setzen beim Klick keinen Fokus
// auf einen Knopf, `document.activeElement` ist dann `<body>`. App.tsx merkt sich deshalb, was zuletzt gedrückt wurde.
export const pressedControl = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest(FOCUSABLE) : null
