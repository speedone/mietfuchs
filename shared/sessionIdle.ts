// Automatisch abmelden (#774): die Stufen, unter denen der Vermieter wählt, für Server (Prüfung, zugang.json) und
// Oberfläche (Auswahlfeld, Hilfetext). Fest, nicht frei eintippbar, ohne „nie“. Die Voreinstellung ergibt das Verhalten
// vor #774. Eine Sitzung endet unabhängig davon spätestens nach `SESSION_MAX_HOURS` (server/src/access.ts, `MAX_MS`);
// keine Stufe liegt darüber.
export const IDLE_STEPS_MINUTES = [15, 30, 60, 120, 240, 480] as const
export type IdleMinutes = (typeof IDLE_STEPS_MINUTES)[number]
export const DEFAULT_IDLE_MINUTES: IdleMinutes = 30
export const SESSION_MAX_HOURS = 8

export const isIdleMinutes = (value: unknown): value is IdleMinutes =>
  typeof value === 'number' && (IDLE_STEPS_MINUTES as readonly number[]).includes(value)

// Ein gespeicherter Wert außerhalb der Stufen gilt nicht; dann gilt die Voreinstellung, und genau sie zeigt die Oberfläche
export const idleMinutesOf = (value: unknown): IdleMinutes => (isIdleMinutes(value) ? value : DEFAULT_IDLE_MINUTES)

// „15 Minuten“, „1 Stunde“, „8 Stunden“
export const idleLabel = (minutes: IdleMinutes): string =>
  minutes < 60 ? `${minutes} Minuten` : minutes === 60 ? '1 Stunde' : `${minutes / 60} Stunden`
