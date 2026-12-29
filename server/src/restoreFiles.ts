// Die Dateiarbeit beim Wiederherstellen eines Backups, getrennt von der Route in index.ts, damit
// sich ihre Fehlerwege ohne echten Virenscanner und ohne volle Platte prüfen lassen.

import fs from 'node:fs'
import path from 'node:path'

type MoveOps = {
  rename?: (from: string, to: string) => void
  remove?: (file: string) => void
  // Pause zwischen zwei Versuchen; die Tests setzen 0.
  pauseMs?: number
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// Einen ausgepackten Beleg an seinen Platz. Liegt die Zwischenablage auf demselben Datenträger
// (der Regelfall, sie steht im Datenordner), ist das ein `rename`, bei einem kurz gesperrten Ziel
// mit Wiederholungen wie `replaceFile` beim Umstieg (unter Windows hält ein Virenscanner eine eben
// geschriebene Datei gern einen Augenblick fest). Zeigt der Belegordner auf einen anderen
// Datenträger (EXDEV) oder bleibt es gesperrt, wird kopiert, samt der Zeit aus dem Archiv.
//
// **Scheitert danach nur das Entfernen der Quelle, ist das kein Fehlschlag.** Der Beleg liegt
// dann schon an seinem Platz, und die Zwischenablage räumt die Route ohnehin weg. Würfe es hier,
// bräche der Austausch mittendrin ab: ein Teil der Belege verschoben, die Datenbank nicht erneuert.
export async function moveIntoPlace(from: string, to: string, ops: MoveOps = {}): Promise<void> {
  const rename = ops.rename ?? fs.renameSync
  const remove = ops.remove ?? ((file: string) => fs.rmSync(file, { force: true }))
  const pauseMs = ops.pauseMs ?? 100
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      rename(from, to)
      return
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'EXDEV') break
      if (attempt < 5) await pause(pauseMs)
    }
  }
  const { atime, mtime } = fs.statSync(from)
  fs.copyFileSync(from, to)
  try {
    fs.utimesSync(to, atime, mtime)
  } catch { /* Datum bleibt das von heute */ }
  try {
    remove(from)
  } catch { /* bleibt in der Zwischenablage liegen, die die Route wegräumt */ }
}

// Der Name, den die Route einem hochgeladenen Archiv gibt (`newId`: 16 Hexziffern).
const RESTORE_UPLOAD_NAME = /^restore-upload-[0-9a-f]{16}\.zip$/

// Der Pfad des hochgeladenen Archivs, gebaut aus dem Datenordner und dem Namen, den der
// multer-Speicher vergeben hat; `null`, wenn der Name nicht dieser Gestalt ist. Die Route
// übernimmt `req.file.path` nicht ungeprüft, denn die Datei wird danach in jedem Fall gelöscht.
export function restoreUploadPath(dataDir: string, name: string | undefined): string | null {
  if (!name || !RESTORE_UPLOAD_NAME.test(name)) return null
  return path.join(dataDir, name)
}

// Was ein abgebrochenes Wiederherstellen im Datenordner hinterlässt: das hochgeladene Archiv
// (`restore-upload-<id>.zip`) und die Zwischenablage (`restore-<id>/`). Zusammen bis zur doppelten
// Größe eines Backups, und ohne Aufräumen blieben sie für immer liegen. Beim Start läuft keine
// Wiederherstellung, beides lässt sich dort gefahrlos entfernen. Ebenso der Schnappschuss eines abgebrochenen Backups
// (`mietfuchs.sqlite.<id>.backup` samt `-journal`, `-wal`, `-shm`, GET /api/backup; Integrationsdurchsicht 0.13.0): Beim Start läuft auch kein Backup.
// Und die Kopie der Vorschau einer Sicherung (`mietfuchs.sqlite.vorschau-<id>`, #318).
//
// Und die Kopie, an der ein Wiederherstellen oder eine Übernahme prüft, bevor umgeschaltet wird
// (`mietfuchs.sqlite.kopie-<id>` samt `-journal`, das SQLite beim Migrieren der Kopie anlegt; Durchsicht Daten K2): Ein
// Abbruch in dieser Zeit (Fenster beendet) ließ sie bisher als `restore-<id>` liegen, bis zur doppelten Größe der
// Datenbank je Abbruch. Erst unmittelbar vor dem Austausch bekommt sie den Namen `restore-<id>` (`exchangeName`).
//
// **Nicht** dazu gehört `mietfuchs.sqlite.restore-<id>`: Scheitert der Austausch der Datenbank,
// kann sie die einzige Kopie der wiederhergestellten Daten sein (siehe runRestore).
const STAGED_COPY = /^mietfuchs\.sqlite\.kopie-[0-9a-f]{16}(?:-journal|-wal|-shm)?$/

// Der Name der geprüften Kopie, bis umgeschaltet wird; `id` aus `newId` (16 Hexziffern).
export const stagedCopyName = (databaseFile: string, id: string): string => `${databaseFile}.kopie-${id}`

// Unmittelbar vor dem Austausch: Ab jetzt kann die Kopie die einzige der neuen Daten sein und heißt deshalb
// `restore-<id>`, wie es die Meldung nach einem gescheiterten Austausch nennt (restoreFailedNote in index.ts). Ein
// Name anderer Gestalt bleibt, wie er ist.
//
// **Mit Wiederholungen und zur Not als Kopie** (Durchsicht vor dem PR, Daten M2): Unter Windows hält ein Virenscanner die
// eben migrierte Kopie gern einen Augenblick fest. Wirft es hier, ist noch nichts getauscht, aber Belege und db.json
// lägen schon an ihrem Platz. Gelesen werden kann die Kopie auch dann.
export async function exchangeName(staged: string, ops: MoveOps = {}): Promise<string> {
  const target = staged.replace(/\.kopie-([0-9a-f]{16})$/, '.restore-$1')
  if (target === staged) return staged
  const rename = ops.rename ?? fs.renameSync
  const pauseMs = ops.pauseMs ?? 100
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      rename(staged, target)
      return target
    } catch {
      if (attempt < 5) await pause(pauseMs)
    }
  }
  fs.copyFileSync(staged, target)
  try {
    (ops.remove ?? ((file: string) => fs.rmSync(file, { force: true })))(staged)
  } catch { /* die Kopie unter altem Namen räumt der nächste Start weg */ }
  return target
}

// Reste sagen nichts darüber, ob eingespielt wurde (#1562): Sie bleiben auch nach einem fertigen Einspielen liegen, wenn ein
// anderes Programm sie festhält. Dafür gibt es den Vermerk über die Vorbereitung (restoreExchange.ts).
export function cleanRestoreLeftovers(dataDir: string): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dataDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    // Nur genau die Namen, die die Route vergibt (`newId`: 16 Hexziffern). Ein Ordner, den der
    // Nutzer „restore-alt“ genannt hat, ist seiner und bleibt.
    const upload = e.isFile() && RESTORE_UPLOAD_NAME.test(e.name)
    const staging = e.isDirectory() && /^restore-[0-9a-f]{16}$/.test(e.name)
    // Samt Beidateien, falls SQLite beim Schreiben welche anlegt (Durchsicht von PR #426, K-4).
    const snapshot = e.isFile() && /^mietfuchs\.sqlite\.[0-9a-f]{16}\.backup(?:-journal|-wal|-shm)?$/.test(e.name)
    // Die Kopie, an der die Vorschau zum Einspielen einer Sicherung prüft (#318, db/snapshotPreview.ts).
    const preview = e.isFile() && /^mietfuchs\.sqlite\.vorschau-[0-9a-f]{16}(?:-journal|-wal|-shm)?$/.test(e.name)
    // Dazu die Zwischendatei der Lauf-Datei nach einem Absturz zwischen Schreiben und Umbenennen (instanceGuard.ts)
    const copy = e.isFile() && (STAGED_COPY.test(e.name) || /^mietfuchs\.laeuft\.json\.\d+\.tmp$/.test(e.name))
    if (!upload && !staging && !snapshot && !preview && !copy) continue
    try {
      fs.rmSync(path.join(dataDir, e.name), { recursive: true, force: true })
    } catch { /* dann beim nächsten Start */ }
  }
}

// Der Ausweichordner des Backups bei nicht beschreibbarem Datenordner (`GET /api/backup` in index.ts): `mkdtemp` mit
// diesem Anfang im Ordner für Zwischendateien, darin der Schnappschuss, also der ganze Bestand. Die Route räumt ihn
// selbst weg; stirbt der Prozess mittendrin, bliebe er liegen. Der Start räumt deshalb auf, **nur nach Muster und
// Alter**: genau die Gestalt von `mkdtemp` (sechs Zeichen), ein Ordner, älter als eine Stunde (ein jüngerer kann das
// laufende Backup eines zweiten Mietfuchs sein), und unter Unix nur der des eigenen Benutzerkontos. Wirft nie.
//
// Der Name trägt die Prozessnummer (`mietfuchs-backup-p<Nummer>-…`, #1303): Läuft der Prozess noch, bleibt der Ordner,
// auch wenn er alt wirkt (langer Download, verstellte Uhr). Eine inzwischen neu vergebene Nummer lässt ihn höchstens bis
// zu einem späteren Start liegen. Die eigene Nummer zählt nicht: Beim Start läuft hier noch kein Backup, und im Container
// ist sie bei jedem Start dieselbe. Ordner älterer Fassungen tragen keine, für sie gilt nur das Alter.
const BACKUP_TEMP_PREFIX = 'mietfuchs-backup-'
export const backupTempPrefix = (pid: number = process.pid): string => `${BACKUP_TEMP_PREFIX}p${pid}-`
const BACKUP_TEMP_NAME = /^mietfuchs-backup-(?:p([1-9]\d{0,9})-)?[A-Za-z0-9]{6}$/
const BACKUP_TEMP_MAX_AGE_MS = 60 * 60 * 1000
// Nur ESRCH heißt sicher „gibt es nicht“; ohne Zugriff (EPERM) oder bei unklarer Antwort gilt der Prozess als laufend.
// Signal 0 prüft nur, auch unter Windows.
function processRuns(pid: number, probe: (pid: number) => void): boolean {
  try {
    probe(pid)
    return true
  } catch (err) {
    return !(err instanceof Error && 'code' in err && err.code === 'ESRCH')
  }
}
export function cleanBackupTempDirs(tmpDir: string, now: number = Date.now(), probe: (pid: number) => void = (pid) => { process.kill(pid, 0) }): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(tmpDir, { withFileTypes: true })
  } catch {
    return
  }
  const uid = process.getuid?.()
  for (const e of entries) {
    const match = e.isDirectory() ? BACKUP_TEMP_NAME.exec(e.name) : null
    if (match === null) continue
    const pid = match[1] === undefined ? null : Number(match[1])
    const dir = path.join(tmpDir, e.name)
    try {
      const stat = fs.statSync(dir)
      if (now - stat.mtimeMs < BACKUP_TEMP_MAX_AGE_MS) continue
      if (uid !== undefined && stat.uid !== uid) continue
      if (pid !== null && pid !== process.pid && processRuns(pid, probe)) continue
      fs.rmSync(dir, { recursive: true, force: true })
    } catch { /* dann beim nächsten Start */ }
  }
}

// Platz, den ein Wiederherstellen braucht, in Bytes. Nicht nur die Belege und die Datenbank aus
// dem Archiv: Danach entstehen noch die db.json und `db.json.vor-restore`, und je nach Archiv die
// Sicherung vor ausstehenden Migrationen (`mietfuchs.sqlite.vor-<Schritt>`) oder bei einem Archiv
// ohne Datenbank die neu aufgebaute (`mietfuchs.sqlite.umstieg`, etwa so groß wie die db.json).
// Grob also die doppelte Datenbank (die größere von mitgebrachter, bisheriger und aufzubauender)
// und die doppelte db.json, dazu 64 MB Reserve. Ging die Rechnung nur für die Belege auf, kam
// „ok“, und danach ließ sich die Datenbank nicht öffnen.
export function restoreSpaceNeeded(sizes: { files: number, database: number, currentDatabase: number, dbJson: number }): number {
  const database = Math.max(sizes.database, sizes.currentDatabase, sizes.dbJson)
  return sizes.files + sizes.database + 2 * database + 2 * sizes.dbJson + 64 * 1024 * 1024
}

// Eine Meldung für eine volle Platte (oder eine Grenze des Dateisystems), oder `null`, wenn der
// Fehler etwas anderes ist. Die Meldung von Node („ENOSPC: no space left on device, write“) sagt
// einem Vermieter nichts.
export function diskFullMessage(err: unknown): string | null {
  const code = err && typeof err === 'object' && 'code' in err ? err.code : null
  if (code === 'ENOSPC' || code === 'EDQUOT') {
    return 'Auf dem Datenträger des Datenordners ist nicht genug Platz. Bitte schaffen Sie Platz ' +
      '(zum Beispiel alte Sicherungen im Datenordner löschen oder auslagern) und versuchen Sie es ' +
      'dann erneut. Ihre bisherigen Daten sind unverändert.'
  }
  if (code === 'EFBIG') {
    return 'Die Datei ist zu groß für das Dateisystem des Datenordners, dort ist nicht genug Platz ' +
      'für eine so große Datei (manche Dateisysteme, etwa FAT32 auf USB-Sticks, erlauben höchstens ' +
      '4 GB je Datei). Bitte legen Sie den Datenordner auf einen anderen Datenträger. Ihre bisherigen ' +
      'Daten sind unverändert.'
  }
  return null
}

// Freier Platz auf dem Datenträger von `dir`, oder `null`, wenn das System es nicht sagt.
// NKA_TEST_FREE_BYTES gibt ihn für Tests vor; ein Nutzer setzt die Variable nie.
export function freeBytes(dir: string): number | null {
  const forTest = Number(process.env.NKA_TEST_FREE_BYTES)
  if (forTest > 0) return forTest
  try {
    const s = fs.statfsSync(dir)
    // Manche eingehängten Ordner (Netzlaufwerke, FUSE) melden 0 Blöcke insgesamt; das heißt unbekannt und nicht voll
    return s.blocks === 0 ? null : s.bavail * s.bsize
  } catch {
    return null
  }
}
