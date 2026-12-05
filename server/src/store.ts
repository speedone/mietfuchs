import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CostItem, CostKey, LegalBasis, Meter, MeterType, Payment, Reading, Settings, Tenancy, Unit } from '../../shared/types.ts'
import type { ComputedSettlement } from './calc.ts'
import { migrateLegacy } from './legacy/migrate.ts'
import { storeLocation, systemLocation, writable } from './paths.ts'
import { PARENT_PORT } from './version.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PACKAGED = !!globalThis.Bun

// Heimatordner, erst wenn er gebraucht wird: `os.homedir()` wirft, wenn HOME fehlt und der
// laufende Benutzer keinen Eintrag in der Benutzerdatenbank hat (Container mit `--user`).
// Das darf den Start nicht verhindern, solange die Daten ohnehin woanders liegen.
function homeDir(): string {
  try {
    return os.homedir() || ''
  } catch {
    return '' // kein Eintrag für diesen Benutzer
  }
}

// Ordner, in dem das System Daten von Programmen erwartet, die nicht dem Benutzer gehören.
// Die Variablen des Systems gelten nur mit absolutem Pfad, so schreibt es die XDG-Spezifikation
// vor; ein relativer Wert hinge am Arbeitsverzeichnis, und das steht beim Start aus dem
// Startmenü nicht fest.
function userDataHome(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, home: () => string = homeDir): string {
  // Wie in paths.ts nach der genannten Plattform rechnen, nicht nach der des laufenden
  // Rechners: Sonst hinge das Ergebnis daran, wo geprüft wird.
  const p = platform === 'win32' ? path.win32 : path.posix
  const fromEnv = (name: string): string | null => {
    const value = env[name]
    return value && p.isAbsolute(value) ? value : null
  }
  const inHome = (...parts: string[]): string => {
    const dir = home()
    if (!dir) {
      throw new Error(
        'Der Heimatordner lässt sich nicht bestimmen (HOME ist nicht gesetzt). ' +
          'Bitte NKA_DATA_DIR auf einen Ordner setzen, in dem Mietfuchs schreiben darf.',
      )
    }
    return p.join(dir, ...parts)
  }
  if (platform === 'win32') return p.join(fromEnv('LOCALAPPDATA') || inHome('AppData', 'Local'), 'Mietfuchs')
  if (platform === 'darwin') return inHome('Library', 'Application Support', 'Mietfuchs')
  return p.join(fromEnv('XDG_DATA_HOME') || inHome('.local', 'share'), 'mietfuchs')
}

// Aus dem Microsoft Store (#500) nicht unter AppData: Windows lenkt Schreibzugriffe einer
// Store-App dorthin in einen Ordner des Pakets um und löscht ihn beim Deinstallieren, eine
// Neuinstallation stünde vor leerem Bestand. Abschalten ließe sich das nur mit einer
// eingeschränkten Berechtigung, die Microsoft für Spiele vorsieht. Außerhalb von AppData lenkt
// Windows nichts um. Bewusst nicht „Dokumente“: Den Ordner gleicht OneDrive oft ab, und eine
// SQLite-Datei verträgt keinen Abgleich während des Schreibens.
function storeDataHome(env: NodeJS.ProcessEnv, home: () => string = homeDir): string {
  const profile = env.USERPROFILE && path.win32.isAbsolute(env.USERPROFILE) ? env.USERPROFILE : home()
  if (!profile) {
    throw new Error(
      'Der Benutzerordner lässt sich nicht bestimmen (USERPROFILE ist nicht gesetzt). ' +
        'Bitte NKA_DATA_DIR auf einen Ordner setzen, in dem Mietfuchs schreiben darf.',
    )
  }
  return path.win32.join(profile, 'Mietfuchs')
}

type ChooseDataDirOptions = {
  env?: NodeJS.ProcessEnv
  execPath?: string
  packaged?: boolean
  moduleDir?: string
  home?: () => string
  platform?: NodeJS.Platform
  canWrite?: (dir: string) => boolean
  window?: boolean
}

// Wo die Daten liegen. Im Dev-/npm-Betrieb server/data. In der gepackten Programmdatei liegt
// der Code in einem virtuellen, schreibgeschützten Dateisystem, die Daten also daneben, in den
// echten Ordner neben der Datei - so bleiben Daten und Programm zusammen, und ein Backup ist
// ein kopierter Ordner. Aus einem Installationspaket (#25) liegt die Programmdatei dagegen in
// /usr/bin, wo niemand schreiben darf; dann gehören die Daten in den Benutzerordner.
// `NKA_DATA_DIR` verlegt den Ordner (absoluter Pfad). Gedacht für Tests gegen einen
// Wegwerf-Ordner und für Betriebsfälle, in denen die Daten woanders liegen sollen.
export function chooseDataDir({
  env = process.env,
  execPath = process.execPath,
  packaged = PACKAGED,
  moduleDir = __dirname,
  home = homeDir,
  platform = process.platform,
  canWrite = writable,
  // Das echte Fenster, nicht der Testgriff NKA_RUNTIME=desktop (siehe inWindow in version.ts)
  window = PARENT_PORT !== null && env.NKA_DESKTOP === '1',
}: ChooseDataDirOptions = {}): string {
  if (env.NKA_DATA_DIR) return path.resolve(env.NKA_DATA_DIR)
  // Im Programmfenster (#517) nie neben dem Server: Der liegt im Installationsordner des Fensters, den ein Update
  // ersetzt und das Deinstallieren löscht. Unter Windows derselbe Ordner wie aus dem Store, sonst der übliche des
  // Systems. Vor `packaged`, denn im Fenster läuft der Server aus dem Quellcode unter Electrons Node, nicht als
  // Programmdatei. Beim Entwickeln setzt das Fenster NKA_DATA_DIR auf server/data (serverEnv in desktop/src/server.js).
  if (window) return platform === 'win32' ? storeDataHome(env, home) : userDataHome(env, platform, home)
  if (!packaged) return path.join(moduleDir, '..', 'data')
  if (storeLocation(execPath, platform)) return storeDataHome(env, home)
  if (systemLocation(execPath, platform)) return userDataHome(env, platform, home)
  const beside = path.join(path.dirname(execPath), 'data')
  return canWrite(beside) ? beside : userDataHome(env, platform, home)
}

export const DATA_DIR = chooseDataDir()
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads')
const DB_FILE = path.join(DATA_DIR, 'db.json')

// Was POST /api/settlement/:year/close tatsächlich ablegt: das Ergebnis von computeSettlement,
// aber `selfUsedShareCents` optional, weil Schnappschüsse von vor v0.3.0 es noch nicht kennen.
// Zwei Stellen sichern das ab, und das muss so bleiben: GET /api/settlement/:year in index.ts
// mit einem vorangestellten `selfUsedShareCents: 0`, und `snapshotFromDb` in snapshot.ts mit
// `?? 0`, bevor die Steuerübersicht den Wert bekommt. `closed` gehört ohnehin nicht dazu, das
// ergänzt erst das Lesen in index.ts.
// `notSettled` (#93), `notices` und `legalBasis` (#112) ebenso optional: Eine vorher
// abgeschlossene Abrechnung kennt sie nicht. Aus demselben Grund ist `legalBasis` hier die Form aus
// shared/types.ts mit optionalen `values` und nicht die frisch gerechnete (Heizung PR 1).
export type StoredSettlement = Omit<ComputedSettlement, 'selfUsedShareCents' | 'notSettled' | 'notices' | 'legalBasis' | 'garageLikeUnitIds' | 'period' | 'deadline'> & {
  selfUsedShareCents?: number
  // vor #208 abgeschlossene Abrechnungen kennen Zeitraum und Frist nicht
  period?: ComputedSettlement['period']
  deadline?: ComputedSettlement['deadline']
  // vor #135 abgeschlossene Abrechnungen kennen die Einstufung nicht
  garageLikeUnitIds?: ComputedSettlement['garageLikeUnitIds']
  notSettled?: ComputedSettlement['notSettled']
  notices?: ComputedSettlement['notices']
  legalBasis?: LegalBasis
}

// Die Gestalt der db.json: Fachdaten je Collection plus abgeschlossene Abrechnungen.
export type ClosedSettlement = {
  id: string
  year: number
  closedAt: string
  sentAt: string | null
  settlement: StoredSettlement
}

// Die db.json kennt keine Objekte (#92): Sie beschreibt immer genau ein Haus, und erst der
// Migrationsschritt 0001 hängt es an „Objekt 1“. Ihre Wohnungen, Zähler und Kostenpositionen
// tragen deshalb kein `propertyId`.
//
// Ebenso kennt sie nichts aus #94: keine Miteigentumsanteile, keine Teilnehmer, keine Angaben
// einer Gemeinschaft, keine Einzelbeträge und die beiden neuen Umlageschlüssel nicht. Der
// Validator weist sie mit der eingefrorenen Liste aus legacy/schema.ts ab.
export type LegacyCostKey = Exclude<CostKey, 'external' | 'amounts' | 'heatingSystem' | 'devices'>
export type LegacyUnit = Omit<Unit, 'propertyId' | 'mea'>
// Ebenso kennt sie keine Heizanlage (Heizung PR 4): keine Zähler für Warmwasser und
// Heizkostenverteiler, keine Anlagenzähler, keine Angaben zu Einbau und Fernablesbarkeit. Der
// eingefrorene Eingang schreibt die Zählertypen von Migration 0000.
export type LegacyMeterType = Exclude<MeterType, 'warmwasser' | 'hkv'>
export type LegacyMeter = Omit<Meter, 'propertyId' | 'type' | 'heatingPlantId' | 'heatingRole' | 'remoteReadable' | 'installedOn'> & { type: LegacyMeterType }
// Die db.json kennt Jahre, keine Zeiträume (#208): Ihre Kostenpositionen tragen `year`, und erst der
// Eingang macht daraus den Kalenderzeitraum.
// Ebenso kennt sie keine Art der Zahlung (#280): Jede Zahlung war Miete, und die Migration gibt ihr
// diese Art als Vorgabe der Spalte.
export type LegacyPayment = Omit<Payment, 'kind'>
export type LegacyCostItem = Omit<CostItem, 'period' | 'propertyId' | 'key' | 'meterType' | 'participantUnitIds' | 'externalBasis' | 'tenancyAmounts' | 'selfAmounts' | 'heatingPlantId'> & {
  key: LegacyCostKey
  meterType?: LegacyMeterType | null
  year: number
}

export type Db = {
  settings: Settings
  units: LegacyUnit[]
  tenancies: Tenancy[]
  costItems: LegacyCostItem[]
  meters: LegacyMeter[]
  readings: Reading[]
  // Gebuchte Mietzahlungen (Geldeingänge) fürs Mietkonto
  payments: LegacyPayment[]
  // Abgeschlossene Abrechnungen: eingefrorener Berechnungsstand je Jahr
  closedSettlements: ClosedSettlement[]
}

let db: Db | null = null

function load(): Db {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  // Was in der Datei steht, weiß vorher niemand; der Typ ist hier eine Annahme und keine
  // Prüfung, wie bisher. Geprüft wird dort, wo ein fremder Bestand hereinkommt: beim
  // Wiederherstellen eines Backups, mit dem Validator in legacy/validate.ts.
  const stored: Partial<Db> | null = fs.existsSync(DB_FILE) ? JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) : null
  // Die Vorgabewerte und die Umwandlung der alten Formate stehen in legacy/migrate.ts, weil der Umstieg
  // in die Datenbank dieselben Regeln braucht.
  const next = migrateLegacy(stored)
  db = next
  return next
}

export function getDb(): Db {
  return db ?? load()
}

export function save(): void {
  // Atomar schreiben: erst Temp-Datei, dann ersetzen - schützt vor halben Dateien bei Absturz
  const tmp = DB_FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(getDb(), null, 2), 'utf8')
  fs.renameSync(tmp, DB_FILE)
}

// Kennungen neuer Datensätze, samt Testgriff NKA_TEST_IDS (ids.ts)
export { newId } from './ids.ts'

// Nach dem Wiederherstellen eines Backups die db.json neu von der Platte lesen
export function reloadDb(): Db {
  db = null
  return load()
}
