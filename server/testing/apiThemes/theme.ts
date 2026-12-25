// Was ein Thema der Schnittstelle zu den gemeinsamen Prüfungen beiträgt (#1244)
import type { besideServer } from '../api.ts'
import type { Answer } from '../apiV1.ts'

// `path` und `template` ohne /api/v1, die Vorlage wie in der Beschreibung der Aktion
export type Get = (path: string, template: string) => Promise<Answer>
export type ThemeCheck = {
  // Jede Aktion des Themas für dieses Objekt, mit allen Verweisen; jede Antwort muss 200 sein
  crawl: (get: Get, propertyId: string, years: readonly number[]) => Promise<Answer[]>
  // Zeilen, die den Beständen der Textprüfung fehlen; läuft, bevor jede Textspalte ihr Merkwort bekommt
  seed?: (c: Awaited<ReturnType<typeof besideServer>>, dataDir: string) => void
  // Spalten (`tabelle.spalte`), die in der Textprüfung ein Merkwort tragen müssen
  marked?: readonly string[]
  // Spalten, deren Text herauskommen muss und darf
  texts?: readonly string[]
}
