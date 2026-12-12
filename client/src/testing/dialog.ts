// `<dialog>` für jsdom (Spezifikation Abschnitt 9 b): jsdom kennt das Element und sein Attribut `open`,
// aber weder `showModal()` noch `close()` (jsdom 30). Nachgebildet wird nur, was die Bausteine
// brauchen und ein Browser von selbst tut:
//
// - `showModal()` setzt `open` und fokussiert das erste Element mit `autofocus`, sonst das erste
//   bedienbare im Dialog;
// - `close()` nimmt `open` weg und sendet `close`, wie der Browser als eigene Aufgabe danach (`setTimeout`):
//   Ein Baustein, der auf ein verspätetes `close` eines inzwischen wieder geöffneten Dialogs hereinfällt
//   (StrictMode baut Effekte einmal ab und wieder auf), fällt so auch im Test auf (Durchsicht M1);
// - Popover öffnen und schließen sich (mit `beforetoggle` und `toggle`), `:popover-open` trifft die offenen, und
//   Esc schließt zuerst ein offenes Popover (`auto`) statt des Dialogs;
// - `:modal` trifft die mit `showModal()` geöffneten Dialoge (jsdom kennt die Pseudoklasse nicht);
// - Esc sendet dem obersten modalen Dialog `cancel` (abbrechbar) und schließt ihn danach, aber nur, wenn
//   das `keydown` nicht verhindert wurde. So hält es der Browser auch (eine „close request“ folgt erst auf
//   ein nicht verhindertes `keydown`); deshalb wird erst nach dem Ereignis entschieden, als Mikroaufgabe.
//   Wer prüft, wartet also einen Augenblick (`waitFor`, `await act(async () => {})`).
//
// Jedes Ereignis entsteht mit dem `Event` von jsdom, gemerkt beim Installieren, nie mit dem globalen (#942): vitest
// legt die Fenstereigenschaften auf `globalThis` (dort ist `document.defaultView` dasselbe Objekt) und stellt beim
// Abbau am Ende der Datei die von Node wieder her. Ein Zeitgeber von `close()`, der danach lief, baute so ein `Event`
// von Node; jsdom warf „parameter 1 is not of type 'Event'“, und vitest brach den ganzen Lauf ab. Dazu räumt
// `endDialogEvents` (vitestSetup.ts, `afterAll`) die offenen Zeitgeber, damit nach dem Ende nichts mehr feuert.
//
// Was jsdom nicht rechnet, bleibt aus: kein Top-Layer, kein inerter Hintergrund, kein `::backdrop`.
// Das prüft der Browserlauf. Installiert wird in vitestSetup.ts für jede Datei mit jsdom.
const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

// Die offenen modalen Dialoge, der zuletzt geöffnete zuletzt (das ist der oberste im Top-Layer).
const modals: HTMLDialogElement[] = []
// Die offenen Popover, das zuletzt geöffnete zuletzt.
const popovers: HTMLElement[] = []

let topModal: () => HTMLDialogElement | null = () => null
/** Der oberste mit `showModal()` geöffnete Dialog, sonst `null`. */
export const topModalInTest = (): HTMLDialogElement | null => topModal()

// Das `Event` von jsdom, gemerkt beim Installieren (das globale ist nach dem Abbau wieder das von Node).
let DomEvent: typeof Event = Event
// Die Zeitgeber von `close()`, die noch nicht gefeuert haben.
const pending = new Set<ReturnType<typeof setTimeout>>()

/** Räumt die offenen Zeitgeber von `close()`: Nach dem Ende der Datei sendet kein Dialog mehr `close` (#942). */
export function endDialogEvents(): void {
  for (const timer of pending) clearTimeout(timer)
  pending.clear()
}

export function installDialogPolyfill(): void {
  const proto = window.HTMLDialogElement.prototype
  if (typeof proto.showModal === 'function') return
  DomEvent = window.Event
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    queueMicrotask(() => {
      if (e.defaultPrevented) return
      // Ein offenes Popover schließt zuerst, der Dialog bleibt (wie im Browser)
      const popover = [...popovers].reverse().find((p) => p.isConnected && p.getAttribute('popover') !== 'manual')
      if (popover) { popover.hidePopover(); return }
      const top = [...modals].reverse().find((d) => d.open && d.isConnected)
      if (!top) return
      const cancel = new DomEvent('cancel', { cancelable: true })
      if (top.dispatchEvent(cancel)) top.close()
    })
  }, true)
  proto.showModal = function (this: HTMLDialogElement) {
    if (this.open) return
    this.setAttribute('open', '')
    modals.push(this)
    const target = this.querySelector<HTMLElement>('[autofocus]') ?? this.querySelector<HTMLElement>(FOCUSABLE)
    target?.focus()
  }
  // Die offenen modalen Dialoge, der oberste zuletzt (für Tests, die Tab wie der Browser drücken).
  topModal = () => [...modals].reverse().find((d) => d.open && d.isConnected) ?? null
  proto.show = function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  proto.close = function (this: HTMLDialogElement, returnValue?: string) {
    if (!this.open) return
    if (returnValue !== undefined) this.returnValue = returnValue
    this.removeAttribute('open')
    const at = modals.indexOf(this)
    if (at >= 0) modals.splice(at, 1)
    const timer = setTimeout(() => {
      pending.delete(timer)
      this.dispatchEvent(new DomEvent('close'))
    }, 0)
    pending.add(timer)
  }
  // Popover (`popover="auto"`/`"manual"`): Öffnen, Schließen und `:popover-open`, ohne Top-Layer. Wie der
  // Browser sendet es `beforetoggle` sofort und `toggle` danach (als Mikroaufgabe, damit kein Zeitgeber stehen bleibt), je mit `newState`, und ein
  // neues `auto` schließt die offenen `auto`, in denen es nicht steht (#346, Schritt 5 und 6).
  const html = window.HTMLElement.prototype
  // jsdom blendet jedes Popover über sein Stylesheet aus (`:popover-open` trifft dort nie); ein offenes zeigt
  // diese Regel, damit Abfragen nach Rolle es finden.
  const shown = document.createElement('style')
  shown.textContent = '[popover][data-test-popover-open] { display: block !important; }'
  document.head.append(shown)
  const toggled = (el: HTMLElement, type: 'beforetoggle' | 'toggle', newState: 'open' | 'closed') => {
    const e = new DomEvent(type) as Event & { newState: string; oldState: string }
    e.newState = newState
    e.oldState = newState === 'open' ? 'closed' : 'open'
    el.dispatchEvent(e)
  }
  html.showPopover = function (this: HTMLElement) {
    if (popovers.includes(this)) return
    if (this.getAttribute('popover') !== 'manual') {
      for (const other of [...popovers]) if (other.getAttribute('popover') !== 'manual' && !other.contains(this)) other.hidePopover()
    }
    toggled(this, 'beforetoggle', 'open')
    popovers.push(this)
    this.setAttribute('data-test-popover-open', '')
    queueMicrotask(() => toggled(this, 'toggle', 'open'))
  }
  html.hidePopover = function (this: HTMLElement) {
    const at = popovers.indexOf(this)
    if (at < 0) return
    toggled(this, 'beforetoggle', 'closed')
    popovers.splice(popovers.indexOf(this), 1)
    this.removeAttribute('data-test-popover-open')
    queueMicrotask(() => toggled(this, 'toggle', 'closed'))
  }
  html.togglePopover = function (this: HTMLElement) {
    if (popovers.includes(this)) { this.hidePopover(); return false }
    this.showPopover()
    return true
  }
  const matches = window.Element.prototype.matches
  const patched = function (this: Element, selector: string): boolean {
    if (selector === ':popover-open') return popovers.includes(this as HTMLElement)
    if (selector === ':modal') return this instanceof window.HTMLDialogElement && modals.includes(this)
    return matches.call(this, selector)
  }
  window.Element.prototype.matches = patched as typeof matches
}
