// Die Bereiche des Verlaufs (#318, Schritt 4): Der Server leitet sie aus den Tabellen einer Gruppe ab
// (server/src/db/journal.ts, `TABLE_KINDS`) und prüft den Filter, die Oberfläche bietet sie zur Auswahl an.
export const JOURNAL_KINDS = ['units', 'costs', 'meters', 'payments', 'heating', 'receipts', 'documents', 'equipment', 'reminders', 'settlements', 'settings'] as const
export type JournalKind = (typeof JOURNAL_KINDS)[number]
export const isJournalKind = (value: unknown): value is JournalKind => typeof value === 'string' && (JOURNAL_KINDS as readonly string[]).includes(value)

// Wer eine Änderung ausgelöst hat (#1243), wenn nicht der Mensch in Mietfuchs: ein anderes Programm mit einem Schlüssel
// oder die KI, mit dem Namen, unter dem der Verlauf es nennt. Beim Menschen fehlt die Angabe.
export const JOURNAL_ACTOR_KINDS = ['key', 'ai'] as const
export type JournalActorKind = (typeof JOURNAL_ACTOR_KINDS)[number]
export type JournalActor = { kind: JournalActorKind, name: string }
export const isJournalActorKind = (value: unknown): value is JournalActorKind => typeof value === 'string' && (JOURNAL_ACTOR_KINDS as readonly string[]).includes(value)
