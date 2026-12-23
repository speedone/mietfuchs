// Schlüssel (Haustür, Briefkasten …) je Objekt und Einheit (#1198): Art als freier Text und Anzahl. Reine Merkhilfe, keine Zahl
// der Abrechnung hängt daran. „LockKey“, weil `key` im Code der Umlageschlüssel ist. Beide Seiten prüfen nach denselben Regeln.
import type { LockKey } from './types.ts'

export const LOCK_KEY_KIND_MAX = 60
export const LOCK_KEY_COUNT_MAX = 999
export const LOCK_KEYS_MAX = 50
// Vorschläge im Feld; jeder andere Text geht auch
export const UNIT_LOCK_KEY_KINDS: readonly string[] = ['Wohnungstür', 'Haustür', 'Briefkasten', 'Keller', 'Zimmertür', 'Garage', 'Hoftor', 'Fahrradkeller']
export const PROPERTY_LOCK_KEY_KINDS: readonly string[] = ['Haustür', 'Generalschlüssel', 'Heizungsraum', 'Kellertür', 'Dachboden', 'Hoftor', 'Zählerschrank', 'Müllraum']

// Unsichtbare Zeichen zählen nicht, wie bei den Merkmalen (unitFeatures.ts)
export const cleanLockKeyKind = (text: string): string => text.replace(/\p{Cf}/gu, '').replace(/\s+/gu, ' ').replace(/\p{Cc}/gu, '').normalize('NFC').trim()
// Groß und klein zählt gleich: „Haustür“ und „haustür“ sind eine Art
export const lockKeyId = (kind: string): string => cleanLockKeyKind(kind).toLocaleLowerCase('de')

/** „2 × Haustür, 1 × Briefkasten“; ohne Eintrag leer. */
export const lockKeysText = (keys: readonly LockKey[] | undefined): string => (keys ?? []).map((k) => `${k.count} × ${k.kind}`).join(', ')
