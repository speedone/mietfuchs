// Der Hinweis auf die Sicherung vor einem Update (#154), über einen Neustart hinweg (#180).
//
// Vor dem Nachholen von Schritten legt open.ts eine Sicherung daneben, und /healthz nennt sie,
// damit die Oberfläche den Rückweg zeigen kann. Bekannt war sie aber nur dem Prozess, der
// migriert hat: Startete Mietfuchs neu, bevor jemand die Oberfläche geöffnet hatte (Docker mit
// Neustart-Richtlinie, npm nach einem Absturz, ein Rechner, der über Nacht neu startet), war der
// Hinweis verloren, und mit ihm das Wissen, dass es den Rückweg gibt.
//
// Deshalb eine kleine Merkdatei im Datenordner und keine Spalte in der Datenbank: Der Hinweis
// gehört zum Update und nicht zum Bestand, er soll weder ins Backup noch eine eigene Migration
// brauchen. Sie steht, bis die Oberfläche den Hinweis wegklickt (`acknowledge`), bis ein Backup
// eingespielt wird (`clear`, die Sicherung gehört dann nicht mehr zum Stand) oder bis die
// genannte Sicherung nicht mehr da ist: Eine Meldung über eine Datei, die es nicht gibt, wäre
// falsch. Eine unlesbare Merkdatei ist kein Grund für einen Fehler, dann gibt es eben keinen
// Hinweis.

import fs from 'node:fs'
import path from 'node:path'
import type { DatabaseState } from '../../../shared/types.ts'

export type MigrationNotice = NonNullable<DatabaseState['migrated']>

export const NOTICE_NAME = 'sicherung-vor-update.json'

const noticeFile = (dataDir: string): string => path.join(dataDir, NOTICE_NAME)

// Woran die Oberfläche das Wegklicken erkennt (client/src/database.ts, `dismissKey`).
export const noticeKey = (notice: MigrationNotice): string => `${notice.backup}@${notice.at}`

export function recordNotice(dataDir: string, notice: MigrationNotice): void {
  fs.writeFileSync(noticeFile(dataDir), JSON.stringify(notice, null, 2), 'utf8')
}

export function readNotice(dataDir: string): MigrationNotice | null {
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(noticeFile(dataDir), 'utf8'))
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const { steps, backup, at, version } = raw as Record<string, unknown>
  if (typeof steps !== 'number' || typeof backup !== 'string' || typeof at !== 'string') return null
  // Nur ein Dateiname im Datenordner, nie ein Pfad: Die Datei kommt von außen.
  if (backup !== path.basename(backup) || !backup.startsWith('mietfuchs.sqlite.vor-')) return null
  if (!fs.existsSync(path.join(dataDir, backup))) return null
  // Die Version ist nur eine Auskunft (#318); eine, die nicht wie eine aussieht, fällt weg.
  return typeof version === 'string' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(version) ? { steps, backup, at, version } : { steps, backup, at }
}

// Weggeklickt. Nur wenn der Schlüssel zu dem passt, was dasteht: Ein Tab von vor einem weiteren
// Update soll den Hinweis auf die neuere Sicherung nicht wegräumen.
// Scheitert das Entfernen (Datenordner schreibgeschützt), ist das kein Fehler der Anfrage: Der
// Hinweis kommt dann beim nächsten Start wieder, und `failed` sagt das dem Aufrufer, statt zu werfen.
// `remove` ist für den Test hineingereicht.
export function acknowledgeNotice(dataDir: string, key: string, remove: (dataDir: string) => void = clearNotice): 'cleared' | 'unchanged' | 'failed' {
  const notice = readNotice(dataDir)
  if (!notice || noticeKey(notice) !== key) return 'unchanged'
  try {
    remove(dataDir)
  } catch {
    return 'failed'
  }
  return 'cleared'
}

export function clearNotice(dataDir: string): void {
  fs.rmSync(noticeFile(dataDir), { force: true })
}

// ---------- Ein angefangenes Update (#1523) ----------
//
// Jeder Schritt am Aufbau wird einzeln festgeschrieben. Scheitert ein späterer oder endet Mietfuchs mittendrin, steht die
// Datenbank zwischen zwei Versionen, und zurück zur vorigen führt nur die Sicherung von vor dem **ersten** Schritt. Welche
// das ist, weiß ein weiterer Start nicht von selbst; er hielte den halb umgestellten Stand für den bisherigen. Deshalb
// steht es ab dem ersten Schritt in dieser Merkdatei, bis die Datenbank wieder offen ist (open.ts).
//
// `steps`: die Schritte beim Beginn. `group`: die jüngste Gruppe im Änderungsjournal beim Beginn (0 ohne).
//
// **Ein Vermerk ohne brauchbare Sicherung bleibt ein angefangenes Update**: `backup` ist null, wenn die genannte Datei
// fehlt oder leer ist, und bei einem unlesbaren Vermerk auch `steps`. Fiele er weg, hielte der nächste Start den halb
// umgestellten Stand für den bisherigen und nennte dessen Sicherung als Weg zur vorigen Version.
export type UpdateStart = { backup: string | null, steps: number | null, group: number }

export const UPDATE_START_NAME = 'update-angefangen.json'

const startFile = (dataDir: string): string => path.join(dataDir, UPDATE_START_NAME)

// Über eine Zwischendatei, auf den Datenträger geschrieben und umbenannt: Er zählt gerade nach einem harten Ende.
export function recordUpdateStart(dataDir: string, start: { backup: string, steps: number, group: number }): void {
  const temp = `${startFile(dataDir)}.tmp`
  try {
    const fd = fs.openSync(temp, 'w')
    try {
      fs.writeFileSync(fd, JSON.stringify(start, null, 2), 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(temp, startFile(dataDir))
  } catch (err) {
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Der erste Fehler zählt.
    }
    throw err
  }
}

const usable = (file: string): boolean => {
  try {
    const stat = fs.statSync(file)
    return stat.isFile() && stat.size > 0
  } catch {
    return false
  }
}

export function readUpdateStart(dataDir: string): UpdateStart | null {
  if (!fs.existsSync(startFile(dataDir))) return null
  const unreadable: UpdateStart = { backup: null, steps: null, group: 0 }
  let raw: unknown
  try {
    raw = JSON.parse(fs.readFileSync(startFile(dataDir), 'utf8'))
  } catch {
    return unreadable
  }
  if (typeof raw !== 'object' || raw === null) return unreadable
  const { backup, steps, group } = raw as Record<string, unknown>
  if (typeof backup !== 'string' || typeof steps !== 'number' || typeof group !== 'number') return unreadable
  if (backup !== path.basename(backup) || !backup.startsWith('mietfuchs.sqlite.vor-')) return { backup: null, steps, group }
  return { backup: usable(path.join(dataDir, backup)) ? backup : null, steps, group }
}

export function clearUpdateStart(dataDir: string): void {
  fs.rmSync(startFile(dataDir), { force: true })
}
