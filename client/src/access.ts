// Die Anmeldung aus Sicht der Oberfläche (#528, Schritt 1): der Zustand aus `GET /api/auth`, das Ereignis, mit dem jeder
// Abruf eine verlangte Anmeldung meldet, und `appFetch`, über den alle Abrufe der Oberfläche gehen. Die Regeln stehen im
// Server (server/src/access.ts, accessServer.ts); hier wird nur gelesen und weitergereicht. Was daraus für die Seite
// folgt, entscheidet accessView.ts.
import { createContext, useContext } from 'react'

// Was der Server meldet; `transition` ist der Übergang der Stufe A, `none` heißt: nichts nötig und nichts entschieden.
export type AccessMode = 'setup' | 'password' | 'off' | 'transition' | 'none'
export type AccessInfo = {
  mode: AccessMode
  // Gilt die Anmeldung für diese Anfrage?
  required: boolean
  signedIn: boolean
  // Das Programmfenster mit seinem Fensterschlüssel: angemeldet und „am Rechner selbst“
  window: boolean
  // Ein gekoppeltes Fenster mit seinem Geräteschlüssel (#528, Schritt 2): angemeldet, solange es gekoppelt ist
  device: boolean
  reachable: 'local' | 'network'
  // NKA_AUTH ist gesetzt; dann entscheidet die Umgebung, nicht die Oberfläche
  envFixed: boolean
  minLength: number
  runtime: string
  // Wo der Einrichtungscode steht: der volle Pfad nur am Rechner selbst, von außen der Name der Datei
  codeFile?: string
  codeFileName?: string
  // Programmfenster koppeln (#528, Schritt 2): ob der Server das kann (Passwort und HTTPS) und wie viele gekoppelt sind
  pairing?: { available: boolean; devices: number }
  // #774: Automatisch abmelden nach (Minuten, nur mit Passwort) und, mit Sitzung im Browser, wann sie ohne Nutzung endet.
  // Das Fenster und gekoppelte Fenster haben keine `session`: Sie werden nie automatisch abgemeldet.
  idleMinutes?: number
  session?: { endsInMs: number; idleMs: number }
}

const MODES: readonly AccessMode[] = ['setup', 'password', 'off', 'transition', 'none']
const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
export const sessionOf = (raw: unknown): { endsInMs: number; idleMs: number } | null =>
  isObject(raw) && positive(raw.endsInMs) && positive(raw.idleMs) ? { endsInMs: raw.endsInMs, idleMs: raw.idleMs } : null

// Eine Antwort, die nicht so aussieht, ist keine: Dann bleibt es bei der App wie bisher (der Server prüft ohnehin).
export function accessInfoOf(raw: unknown): AccessInfo | null {
  if (!isObject(raw)) return null
  const mode = raw.mode
  if (typeof mode !== 'string' || !MODES.includes(mode as AccessMode)) return null
  return {
    mode: mode as AccessMode,
    required: raw.required === true,
    signedIn: raw.signedIn === true,
    window: raw.window === true,
    device: raw.device === true,
    reachable: raw.reachable === 'network' ? 'network' : 'local',
    envFixed: raw.envFixed === true,
    minLength: typeof raw.minLength === 'number' && raw.minLength > 0 ? raw.minLength : 15,
    runtime: typeof raw.runtime === 'string' ? raw.runtime : '',
    ...(typeof raw.codeFile === 'string' && raw.codeFile ? { codeFile: raw.codeFile } : {}),
    ...(typeof raw.codeFileName === 'string' && raw.codeFileName ? { codeFileName: raw.codeFileName } : {}),
    ...(isObject(raw.pairing) ? { pairing: { available: raw.pairing.available === true, devices: typeof raw.pairing.devices === 'number' ? raw.pairing.devices : 0 } } : {}),
    ...(typeof raw.idleMinutes === 'number' ? { idleMinutes: raw.idleMinutes } : {}),
    ...(sessionOf(raw.session) ? { session: sessionOf(raw.session) as { endsInMs: number; idleMs: number } } : {}),
  }
}

// ---------- Ereignis bei verlangter Anmeldung ----------

export const ACCESS_EVENT = 'mietfuchs:anmeldung'
// `login`: Sitzung fehlt oder ist abgelaufen; `setup`: noch kein Passwort festgelegt
export type AccessDemand = 'login' | 'setup'

// Nur die Vorschaltung des Servers antwortet mit `login` bzw. `setup` im Rumpf; ein falsches Passwort (401 ohne beides)
// ist keine verlangte Anmeldung.
export function demandOf(status: number, body: unknown): AccessDemand | null {
  if (status !== 401 || !isObject(body)) return null
  if (body.setup === true) return 'setup'
  if (body.login === true) return 'login'
  return null
}

export function announceDemand(demand: AccessDemand): void {
  window.dispatchEvent(new CustomEvent<AccessDemand>(ACCESS_EVENT, { detail: demand }))
}

export function onAccessDemand(listener: (demand: AccessDemand) => void): () => void {
  const handle = (e: Event) => {
    const demand = (e as CustomEvent<unknown>).detail
    if (demand === 'login' || demand === 'setup') listener(demand)
  }
  window.addEventListener(ACCESS_EVENT, handle)
  return () => window.removeEventListener(ACCESS_EVENT, handle)
}

// Jeder Abruf der Oberfläche geht hierüber (Wächter in access.test.ts): Verlangt der Server eine Anmeldung, meldet es
// das Ereignis, und die App zeigt die Anmeldung. Die Antwort geht unverändert weiter, der Aufrufer behandelt den Fehler
// wie jeden anderen. Gelesen wird eine Kopie, damit der Aufrufer den Rumpf noch lesen kann.
// Nicht hierüber gehen, was der Browser selbst lädt: pdf.js, `<img>`, `<iframe>`, Downloads über Links und `sendBeacon`.
// Das ist hingenommen: Sie bekommen mit abgelaufener Sitzung nur ein leeres Bild oder eine Fehlerseite, und der nächste
// Abruf über api() öffnet den Dialog.
export async function appFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  let res: Response
  try {
    res = await fetch(input, init)
  } catch (e) {
    // Ein eigener Abbruch bleibt einer; alles andere ist die Verbindung, und der Browser nennt sie nur englisch (#774)
    if (init?.signal?.aborted === true || isAbort(e)) throw e
    setOffline(true)
    window.dispatchEvent(new Event(OFFLINE_EVENT))
    throw new OfflineError(e)
  }
  // Eine Antwort, welche auch immer, heißt: Mietfuchs ist wieder da (#758)
  setOffline(false)
  if (res.status === 401 && typeof res.clone === 'function') {
    const body: unknown = await res.clone().json().catch(() => null)
    const demand = demandOf(res.status, body)
    if (demand) announceDemand(demand)
  }
  return res
}

// ---------- Netz weg (#774) ----------

// Mietfuchs antwortet nicht (Rechner im Ruhezustand, Container startet neu, Server beendet). `fetch` wirft dann einen
// TypeError mit dem Text des Browsers: „Failed to fetch“ (Chromium), „NetworkError when attempting to fetch resource.“
// (Firefox), „Load failed“ (Safari). Er stand roh in der Oberfläche. Übersetzt wird hier, an der einen Stelle, über die
// jeder Abruf geht; jede Seite zeigt ihn über `errorText` (api.ts). Eingaben bleiben stehen, denn nichts davon leert ein
// Formular.
// Ein Abruf scheiterte am Netz: AccessGate fragt dann, bis Mietfuchs wieder antwortet, und lädt nach (App.tsx)
export const OFFLINE_EVENT = 'mietfuchs:netz-weg'
// Ob der letzte Abruf am Netz scheiterte (#758). Der Satz zum Netzfehler steht an einer Stelle und verschwindet von selbst,
// sobald ein Abruf wieder eine Antwort bekommt: Formulare nehmen ihn dann zurück (ErrorSummary.tsx), und eine Mitteilung
// mit demselben Satz kommt nicht zusätzlich, solange ein Formular ihn zeigt (feedback.tsx, `formsShowingOffline`).
let offline = false
const offlineListeners = new Set<() => void>()
export const isOffline = (): boolean => offline
export function setOffline(value: boolean): void {
  if (offline === value) return
  offline = value
  for (const l of [...offlineListeners]) l()
}
export function subscribeOffline(listener: () => void): () => void {
  offlineListeners.add(listener)
  return () => { offlineListeners.delete(listener) }
}
let shownInForms = 0
const formListeners = new Set<() => void>()
export const formsShowingOffline = (): number => shownInForms
export function noteFormShowsOffline(delta: 1 | -1): void {
  shownInForms += delta
  for (const l of [...formListeners]) l()
}
export function subscribeFormsShowingOffline(listener: () => void): () => void {
  formListeners.add(listener)
  return () => { formListeners.delete(listener) }
}
export function onOffline(listener: () => void): () => void {
  window.addEventListener(OFFLINE_EVENT, listener)
  return () => window.removeEventListener(OFFLINE_EVENT, listener)
}
export const OFFLINE_TEXT = 'Mietfuchs ist gerade nicht erreichbar. Prüfen Sie, ob Mietfuchs noch läuft, und versuchen Sie es dann noch einmal.'
export class OfflineError extends Error {
  constructor(cause: unknown) {
    super(OFFLINE_TEXT, { cause })
    this.name = 'OfflineError'
  }
}
const isAbort = (e: unknown): boolean => e !== null && typeof e === 'object' && (e as { name?: unknown }).name === 'AbortError'
// Der Text eines Netzfehlers des Browsers, falls einer doch an appFetch vorbei kam (errorText fängt ihn ab)
export const isRawNetworkError = (e: unknown): boolean =>
  e instanceof TypeError && /failed to fetch|networkerror|load failed|fetch failed|network request failed/i.test(e.message)

// Der Zustand für diese Anfrage; ohne lesbare Antwort `null` (ältere Fassung, Netz weg): Dann zeigt die App sich wie
// bisher, und eine verlangte Anmeldung meldet sich über das Ereignis.
export async function loadAccess(signal?: AbortSignal): Promise<AccessInfo | null> {
  try {
    const res = await appFetch('/api/auth', { headers: { Accept: 'application/json' }, ...(signal ? { signal } : {}) })
    if (!res.ok) return null
    return accessInfoOf(await res.json())
  } catch {
    return null
  }
}

// ---------- Mehrere Tabs (#774) ----------

// An- und Abmeldung wirken sofort in allen Tabs desselben Browsers (das Cookie gilt für alle). Über den Kanal geht nur,
// was geschah, nie eine Kennung oder ein Passwort; wer es hört, fragt den Server selbst.
export type AccessBroadcast = 'signedIn' | 'signedOut'
const CHANNEL = 'mietfuchs-anmeldung'
const channel = (): BroadcastChannel | null => (typeof BroadcastChannel === 'function' ? new BroadcastChannel(CHANNEL) : null)
export function broadcastAccess(what: AccessBroadcast): void {
  const c = channel()
  if (!c) return
  c.postMessage(what)
  c.close()
}
export function onAccessBroadcast(listener: (what: AccessBroadcast) => void): () => void {
  const c = channel()
  if (!c) return () => {}
  c.onmessage = (e: MessageEvent<unknown>) => { if (e.data === 'signedIn' || e.data === 'signedOut') listener(e.data) }
  return () => c.close()
}

// Nach der Anmeldung im Dialog: Seiten, die beim Laden ein 401 bekamen, laden neu (App.tsx, Shell)
export const SIGNED_IN_EVENT = 'mietfuchs:angemeldet'
export function announceSignedIn(): void {
  window.dispatchEvent(new Event(SIGNED_IN_EVENT))
}
export function onSignedInAgain(listener: () => void): () => void {
  window.addEventListener(SIGNED_IN_EVENT, listener)
  return () => window.removeEventListener(SIGNED_IN_EVENT, listener)
}

// ---------- Zustand für die Schale ----------

export type AccessState = {
  info: AccessInfo | null
  // Fragt den Server neu, etwa nach dem Festlegen eines Passworts
  reload: () => Promise<void>
  // Der Einrichtungscode aus der Adresse (`#einrichtung=…`), schon aus ihr entfernt
  setupCode: string
  // Nach jeder Einrichtung (mit oder ohne Passwort) gilt er nicht mehr: Der Server gibt danach einen neuen aus
  clearSetupCode: () => void
}
export const AccessContext = createContext<AccessState | null>(null)
export const useAccess = (): AccessState | null => useContext(AccessContext)
