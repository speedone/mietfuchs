// Das Ende der Sitzung im Blick (#774). Der Server nennt, wann die Sitzung ohne Nutzung endet (`session.endsInMs` an
// `GET /api/auth` und an der Aktivitätsmeldung); Lesen verlängert sie dort nicht, nur Änderungen und die
// Aktivitätsmeldung (server/src/accessServer.ts, `touches`). Hier entscheidet die Oberfläche:
// - Tastatur- und Zeigereingaben bei sichtbarem Fenster melden sich sparsam (`POST /api/auth/activity`, höchstens alle
//   `gapOf(idleMs)`, deutlich kürzer als die kleinste Stufe): 30 Minuten Tippen ohne Speichern meldet nicht ab.
// - Kurz vor dem Ende (`leadOf(idleMs)`) fragt sie den Server (ein anderer Tab kann verlängert haben) und warnt nur,
//   wenn seit der letzten Meldung niemand gearbeitet hat und das Fenster sichtbar ist; sonst meldet sie die Arbeit.
// - Am Ende und wenn das Fenster wieder sichtbar wird oder den Fokus bekommt, fragt sie den Server; fehlt die Sitzung,
//   erscheint die Anmeldung (`onExpired`).
// Nur mit Sitzung im Browser: Das Programmfenster und gekoppelte Fenster werden nie automatisch abgemeldet, ohne
// Anmeldung läuft nichts von alldem (App.tsx startet es nur mit `session`).
import { appFetch, loadAccess, sessionOf, type AccessInfo } from './access'

const MINUTE = 60_000
// Abstand der Aktivitätsmeldung und Vorlauf der Vorwarnung: zwei Minuten, bei kurzen Zeiten (Prüfungen) ein Sechstel
export const gapOf = (idleMs: number): number => Math.min(2 * MINUTE, Math.floor(idleMs / 6))
export const leadOf = (idleMs: number): number => Math.min(2 * MINUTE, Math.floor(idleMs / 6))
// Fokus und Sichtbarkeit fragen höchstens so oft
const FOCUS_GAP_MS = 5_000

export type SessionWatchHandlers = {
  onExpired: (info: AccessInfo | null) => void
  onWarn: (remainingMs: number) => void
  onUnwarn: () => void
}

export type SessionWatch = { stop: () => void, stayIn: () => Promise<void> }

export function watchSession(start: { endsInMs: number, idleMs: number }, handlers: SessionWatchHandlers): SessionWatch {
  let idleMs = start.idleMs
  let deadline = Date.now() + start.endsInMs
  let lastPing = Date.now()
  let lastInput = 0
  let warned = false
  let stopped = false
  let lastCheck = -Infinity
  let warnTimer: ReturnType<typeof setTimeout> | undefined
  let endTimer: ReturnType<typeof setTimeout> | undefined
  // Solange die Vorwarnung den Server fragt (#791): Dessen Antwort plant den Zeitgeber neu, darf aber `beforeEnd` nicht
  // gleich wieder auslösen, sonst fragte die Seite bis zum Ende in einer Schleife.
  let warning = false
  const visible = (): boolean => document.visibilityState !== 'hidden'

  const unwarn = (): void => {
    if (!warned) return
    warned = false
    handlers.onUnwarn()
  }
  const schedule = (): void => {
    clearTimeout(warnTimer)
    clearTimeout(endTimer)
    if (stopped) return
    const left = deadline - Date.now()
    const until = left - leadOf(idleMs)
    // Liegt der Zeitpunkt der Vorwarnung schon hinter uns, nur dann gleich, wenn sie noch nicht kam und nicht gerade fragt
    if (until > 0 || (!warned && !warning)) warnTimer = setTimeout(() => void beforeEnd(), Math.max(0, until))
    endTimer = setTimeout(() => void check(), Math.max(0, left) + 250)
  }
  const update = (session: { endsInMs: number, idleMs: number }): void => {
    idleMs = session.idleMs
    deadline = Date.now() + session.endsInMs
    if (session.endsInMs > leadOf(idleMs)) unwarn()
    schedule()
  }
  // Fragt den Server; ohne Sitzung die Anmeldung, sonst das neue Ende. Netz weg: nichts, die nächste Frage kommt
  async function check(): Promise<void> {
    if (stopped) return
    lastCheck = Date.now()
    const info = await loadAccess()
    if (stopped || info === null) return
    const session = info.session ?? null
    if (info.required && !info.signedIn) {
      unwarn()
      handlers.onExpired(info)
      return
    }
    if (session) update(session)
  }
  async function ping(): Promise<void> {
    lastPing = Date.now()
    try {
      const res = await appFetch('/api/auth/activity', { method: 'POST' })
      if (stopped) return
      if (res.status === 401) return void check()
      const body: unknown = await res.json().catch(() => null)
      const endsInMs = body !== null && typeof body === 'object' ? (body as { endsInMs?: unknown }).endsInMs : undefined
      const session = sessionOf({ endsInMs, idleMs })
      if (session) update(session)
    } catch {
      // Netz weg: Die Seite meldet es bei der nächsten eigenen Anfrage
    }
  }
  async function beforeEnd(): Promise<void> {
    if (stopped) return
    // Wer seit der letzten Meldung gearbeitet hat, bekommt keine Warnung; die Arbeit verlängert
    if (lastInput > lastPing) return void ping()
    warning = true
    try {
      await check()
    } finally {
      warning = false
    }
    if (stopped || warned || deadline - Date.now() > leadOf(idleMs) || !visible()) return
    warned = true
    handlers.onWarn(Math.max(0, deadline - Date.now()))
  }
  const onInput = (e: Event): void => {
    // „Schließen“ und Esc in der Vorwarnung sind keine Arbeit (#791): Sonst wirkte „Schließen“ wie „Angemeldet bleiben“,
    // und die Anmeldung kam eine ganze Stufe später. „Angemeldet bleiben“ meldet sich selbst (`stayIn`).
    if (!visible() || (e.target instanceof Element && e.target.closest('[data-session-warning]') !== null)) return
    lastInput = Date.now()
    if (lastInput - lastPing >= gapOf(idleMs)) void ping()
  }
  const onReturn = (): void => {
    if (!visible() || Date.now() - lastCheck < FOCUS_GAP_MS) return
    void check()
  }
  // Mausrad und Wischen zählen auch (#774 Durchsicht: Lesen mit dem Mausrad ist Nutzung); alle passiv
  const inputs = ['keydown', 'pointerdown', 'wheel', 'touchmove'] as const
  for (const type of inputs) window.addEventListener(type, onInput, { capture: true, passive: true })
  window.addEventListener('focus', onReturn)
  document.addEventListener('visibilitychange', onReturn)
  schedule()
  return {
    stop() {
      stopped = true
      clearTimeout(warnTimer)
      clearTimeout(endTimer)
      for (const type of inputs) window.removeEventListener(type, onInput, { capture: true })
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    },
    // „Angemeldet bleiben“ in der Vorwarnung
    stayIn: () => ping(),
  }
}
