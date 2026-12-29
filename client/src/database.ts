// Was die Oberfläche über den Umstieg der Daten in die Datenbank sagt (#55).
//
// Den Umstieg macht der Server beim Start (server/src/db/changeover.ts) und legt das Ergebnis in
// den Zustandsbericht (`database` in /healthz). Die Oberfläche liest ihn genau dafür: Beim Start
// aus einem Linux-Paket gibt es kein Konsolenfenster, und ohne diesen Weg erführe der Nutzer
// nie, was mit seinen Daten geschehen ist.
//
// Die Entscheidungslogik steht hier ohne DOM, damit sie prüfbar bleibt (database.test.ts).

import type { DatabaseState } from './types'

// Nur der eine Eintrag, den die Oberfläche daraus braucht. Der Rest des Berichts ist für den
// Betrieb gedacht (Container-Orchestratoren) und geht sie nichts an.
// `moved` (#517): Der Datenordner ist ins Programmfenster umgezogen und nur noch zum Ansehen (Vermerk umgezogen.json).
export type HealthReport = { version?: string, database?: DatabaseState, moved?: { movedTo: string, at: string, message: string } }

// Der Datenordner, in dem die Datenbankdatei liegt (aus `database.file` in /healthz). Der Pfad kommt vom Server und
// kann Windows- oder POSIX-Schreibweise tragen; ohne Ordnerteil gibt es nichts zu nennen.
export function dataFolder(file: string | null | undefined): string | null {
  if (!file) return null
  const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'))
  return cut > 0 ? file.slice(0, cut) : null
}

export type DatabaseHint = {
  // 'done' ist eine gute Nachricht in einem Satz, 'failed' eine Erklärung, 'stale' eine
  // Feststellung mit einer Handlungsanweisung (#89), die nicht nach einem Fehler aussehen darf.
  // 'closed': Die Datenbank ließ sich nicht öffnen; der Grund vom Server, ohne „Verstanden“, denn solange geht nichts.
  kind: 'done' | 'failed' | 'stale' | 'closed'
  message: string
  notes: string[]
  // Nur nach einem angefangenen Update (#1523): der Weg zurück zur vorigen Version
  guideUrl?: string
}

// Unter diesem Schlüssel merkt sich der Browser, welche Meldung schon weggeklickt wurde.
// Gespeichert wird die Meldung selbst und nicht bloß ein „gelesen“: Scheitert der Umstieg beim
// nächsten Start aus einem **anderen** Grund, soll der neue Satz wieder erscheinen.
export const DISMISS_KEY = 'nka-umstieg-gelesen'

// Gesagt wird es einmal. Gab es nichts zu übernehmen, gibt es auch nichts zu erzählen: Das ist
// der Normalfall bei jedem Start nach dem ersten.
export function databaseHint(database: DatabaseState | null | undefined, dismissed: string | null): DatabaseHint | null {
  if (!database) return null
  // Ohne Konsole (Store, Startmenü, Programmfenster) die einzige Stelle, an der der Grund zu lesen ist
  if (!database.open) {
    if (!database.updateUnfinished && !database.restoreUnfinished) return { kind: 'closed', message: database.detail, notes: [] }
    // Der Satz nennt die Sicherung nur beim Namen; wo der Datenordner liegt, wissen viele nicht
    const folder = dataFolder(database.file)
    return { kind: 'closed', message: database.detail, notes: folder ? [`Ihr Datenordner: ${folder}`] : [], ...(database.updateUnfinished ? { guideUrl: MIGRATION_GUIDE_URL } : {}) }
  }
  const { state, message, notes } = database.changeover
  if (state === 'none' || !message) return null
  if (dismissed === message) return null
  return { kind: state, message, notes }
}

// ---------- Nach einem Update: die Sicherung (#154) ----------
//
// Vor dem Nachholen von Schritten am Aufbau legt der Server eine Sicherung der Datenbank daneben
// (`mietfuchs.sqlite.vor-<Schritt>`, open.ts). Wer Mietfuchs aus dem Startmenü startet, sieht den
// Datenordner nie; ohne diesen Satz wüsste er nicht, dass es den Rückweg gibt.
//
// Kommt nur nach einem Update, das wirklich nachgeholt hat. Der Server nennt die Sicherung dann
// auch nach einem Neustart weiter (#180, server/src/db/migrationNotice.ts), bis „Verstanden“ sie
// ihm meldet oder ein Backup eingespielt wird; danach liefert er `migrated: null`.

export type UpdateHint = { dismissKey: string, message: string, guideUrl: string }

// Der Abschnitt „Zurück zu einer älteren Version“ in MIGRATION.md, verankert so, wie GitHub die
// Überschrift umsetzt (klein, Leerzeichen zu Bindestrichen, Umlaute bleiben).
export const MIGRATION_GUIDE_URL = 'https://github.com/speedone/mietfuchs/blob/main/MIGRATION.md#zurück-zu-einer-älteren-version'

// Gemerkt wird der Name der Sicherung samt ihrem Zeitpunkt. Der Name trägt den ersten
// nachgeholten Schritt und ist damit je Update ein anderer; der Zeitpunkt unterscheidet eine
// neue Sicherung von einer früheren gleichen Namens, die der Server beiseitegelegt hat (ein
// gescheitertes Update, das später noch einmal versucht wird).
export const UPDATE_DISMISS_KEY = 'nka-sicherung-gelesen'

export function updateHint(database: DatabaseState | null | undefined, version: string | undefined, dismissed: string | null): UpdateHint | null {
  const migrated = database?.migrated
  if (!migrated) return null
  const dismissKey = `${migrated.backup}@${migrated.at}`
  if (dismissed === dismissKey) return null
  const updated = version ? `Mietfuchs wurde auf Version ${version} aktualisiert.` : 'Mietfuchs wurde aktualisiert.'
  return {
    dismissKey,
    message:
      // Ohne Dateinamen (Praxistest N-01): Die Sicherung steht im Verlauf als „Vor dem Update auf Version …“
      `${updated} Vorher wurde eine Sicherung Ihrer Daten angelegt; Sie finden sie im Verlauf (Einstellungen, Reiter „Verlauf“). ` +
      'Wie Sie zur vorigen Version zurückkommen, steht in der Anleitung.',
    guideUrl: MIGRATION_GUIDE_URL,
  }
}
