// Der Austausch der Datenbank beim Einspielen, so geführt, dass ihn ein hartes Ende (Stromausfall, Absturz) an jeder Stelle
// treffen darf (#1533).
//
// Zwischen „die bisherige Datenbank liegt beiseite“ und „die neue liegt an ihrem Platz“ gibt es keine `mietfuchs.sqlite`.
// Endete Mietfuchs dort, legte der nächste Start eine leere an, ohne ein Wort über die beiden Stände daneben. Deshalb steht
// vor dem ersten Handgriff ein Vermerk im Datenordner, und der nächste Start führt zu Ende, was er nennt (`resumeRestore`).
// Er trägt auch, was nach dem Austausch angeglichen wird (Zustimmungen, Belegnummern, geholte Dokumente): Ohne das käme mit
// dem Beenden ein Widerruf zurück. Gesperrte Dokumente haben ihre eigene Datei (retention.ts).
//
// **Nur was der Vermerk nennt, wird eingesetzt**, und nur unversehrt. Ein `restore-<id>` ohne Vermerk kann alt sein.
import fs from 'node:fs'
import path from 'node:path'
import { DB_BEFORE_RESTORE } from './db/backup.ts'
import { connect } from './db/client.ts'
import { moveDatabase, setAsideCompanions } from './db/databaseFiles.ts'
import type { FetchedDocument } from './db/fetchedDocuments.ts'
import { clearNotice, clearUpdateStart } from './db/migrationNotice.ts'
import { databaseFile, integrityProblem, messageOf, setAsideName } from './db/open.ts'
import { replaceFile } from './db/changeover.ts'

export const RESTORE_NOTE_NAME = 'einspielen-angefangen.json'

const EXCHANGE_NAME = /^mietfuchs\.sqlite\.restore-[0-9a-f]{16}$/

type Stamp = { size: number, mtimeMs: number }
export type RestoreNote = {
  // `moved`: Die bisherige Datenbank liegt beiseite. Was jetzt als mietfuchs.sqlite daliegt, ist der neue Stand.
  // Ein erledigter Vermerk, der sich nicht löschen ließ, trägt `done` und gilt als keiner.
  phase: 'begun' | 'moved'
  // Die geprüfte neue Datenbank und ihre Größe; null, wenn sie aus der db.json entsteht (Archiv von vor der Datenbank).
  staged: { name: string, size: number } | null
  // Die bisherige Datenbank beim Beginn. Hat sie sich seither geändert, wurde mit ihr gearbeitet; dann bleibt sie.
  previous: Stamp | null
  at: string
  barrier: 'restore' | 'priorVersion'
  barrierText: string | null
  // Zeilen je Tabelle (`ConsentSnapshot` als Listen); null: Es gelten die mitgebrachten
  consent: [string, [string, unknown[]][]][] | null
  serials: number
  fetched: FetchedDocument[]
}

const noteFile = (dataDir: string): string => path.join(dataDir, RESTORE_NOTE_NAME)

const stampOf = (file: string): Stamp | null => {
  const stat = fs.statSync(file, { throwIfNoEntry: false })
  return stat ? { size: stat.size, mtimeMs: stat.mtimeMs } : null
}

// Auf den Datenträger geschrieben und umbenannt: Er zählt gerade nach einem harten Ende.
function writeNote(dataDir: string, note: RestoreNote): void {
  const temp = `${noteFile(dataDir)}.tmp`
  const fd = fs.openSync(temp, 'w')
  try {
    fs.writeFileSync(fd, JSON.stringify(note), 'utf8')
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(temp, noteFile(dataDir))
}

// Ein unlesbarer Vermerk gilt als keiner: Er nennt nichts, was sich gefahrlos einsetzen ließe.
export function readRestoreNote(dataDir: string): RestoreNote | null {
  try {
    const note = JSON.parse(fs.readFileSync(noteFile(dataDir), 'utf8')) as RestoreNote
    if ((note.phase !== 'begun' && note.phase !== 'moved') || (note.barrier !== 'restore' && note.barrier !== 'priorVersion')) return null
    if (note.staged !== null && (!EXCHANGE_NAME.test(note.staged.name) || typeof note.staged.size !== 'number')) return null
    if (Number.isNaN(Date.parse(note.at)) || typeof note.serials !== 'number' || !Array.isArray(note.fetched)) return null
    if (note.consent !== null && !Array.isArray(note.consent)) return null
    return note
  } catch {
    return null
  }
}

// Entfernen mit Wiederholungen wie `replaceFile` (Virenscanner unter Windows)
async function removeFile(file: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.rmSync(file, { force: true })
      return
    } catch (err) {
      if (attempt >= 5) throw err
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
}

// **Bleibt er liegen, muss er wirkungslos sein**: Sonst setzte jeder Start die Zustimmungen auf den Stand von damals zurück.
// Dafür wird er überschrieben; `finishRestore` in index.ts erkennt einen erledigten außerdem an seiner Schranke im Verlauf.
export async function clearRestoreNote(dataDir: string): Promise<void> {
  try {
    await removeFile(`${noteFile(dataDir)}.tmp`)
    await removeFile(noteFile(dataDir))
  } catch (err) {
    console.error(`Der Vermerk über das Einspielen ließ sich nicht entfernen: ${messageOf(err)}`)
    try {
      if (fs.existsSync(noteFile(dataDir))) fs.writeFileSync(noteFile(dataDir), '{"phase":"done"}')
    } catch { /* siehe oben: Dann zählt die Schranke */ }
  }
}

// ---------- Die Vorbereitung: auspacken und prüfen, vor dem Austausch (#1562) ----------
//
// Endet Mietfuchs dabei, sagt der nächste Start, dass nichts eingespielt wurde. **Der Satz kommt nur, wenn das feststeht**: Der
// Vermerk steht vom Beginn bis unmittelbar bevor sich am Bestand etwas ändert, und er geht auch mit jedem regulären Ende, denn
// das hat sein Ergebnis schon gezeigt. Liegen gebliebene Zwischendateien allein beweisen nichts.
export const PREPARATION_NAME = 'einspielen-vorbereitung.json'

// Wirft nie: Ohne Vermerk fehlt nach einem harten Ende nur der Satz.
export function markPreparation(dataDir: string): void {
  try {
    const fd = fs.openSync(path.join(dataDir, PREPARATION_NAME), 'w')
    try {
      fs.writeFileSync(fd, JSON.stringify({ at: new Date().toISOString() }), 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
  } catch (err) {
    console.error(`Der Beginn des Einspielens ließ sich nicht vermerken: ${fileErrorCode(err) ?? messageOf(err)}`)
  }
}

// Wirft nie. Lässt er sich nicht löschen, wird er geleert und gilt damit als keiner.
export async function clearPreparation(dataDir: string): Promise<void> {
  const file = path.join(dataDir, PREPARATION_NAME)
  try {
    await removeFile(file)
  } catch {
    try {
      if (fs.existsSync(file)) fs.writeFileSync(file, '')
    } catch { /* dann zählt die Zeit der Sicherung, siehe takeUnfinishedPreparation */ }
  }
}

// Beim Start: Endete ein Einspielen sicher vor dem Austausch? Der Vermerk ist danach weg. Blieb er liegen, weil ihn ein anderes
// Programm festhielt, verrät die beim Austausch angelegte Sicherung (sie trägt dessen Zeitpunkt), dass doch getauscht wurde.
export async function takeUnfinishedPreparation(dataDir: string): Promise<boolean> {
  let begun = NaN
  try {
    begun = Date.parse((JSON.parse(fs.readFileSync(path.join(dataDir, PREPARATION_NAME), 'utf8')) as { at: string }).at)
  } catch { /* keiner, oder nicht lesbar: im Zweifel kein Satz */ }
  await clearPreparation(dataDir)
  const exchanged = stampOf(path.join(dataDir, DB_BEFORE_RESTORE))
  return !Number.isNaN(begun) && (exchanged === null || Math.round(exchanged.mtimeMs) < begun)
}

// Eine db.json neben dem bisherigen Stand (ihr Umstieg war gescheitert oder unterblieben) gehört nicht zum eingespielten: Der
// Umstieg hielte sie für einen zu übernehmenden Bestand. **Sie geht erst, wenn die neue Datenbank liegt**, denn bis dahin kann
// sie der einzige Bestand an seinem Platz sein. Und nur, wenn es dieselbe ist, die applyBackup als db.json.vor-restore
// gesichert hat; eine andere hat seither jemand hingelegt.
async function dropLegacyJson(dataDir: string, note: RestoreNote): Promise<void> {
  if (note.staged === null || note.barrier !== 'restore') return
  const [current, kept] = [path.join(dataDir, 'db.json'), path.join(dataDir, 'db.json.vor-restore')]
  if (fs.existsSync(current) && fs.existsSync(kept) && fs.readFileSync(current).equals(fs.readFileSync(kept))) await removeFile(current)
}

// Der Vermerk vor dem ersten Handgriff; die bisherige Datenbank ist geschlossen. Lässt er sich nicht schreiben (Platte voll),
// wird trotzdem eingespielt: Ungeschützt ist dann nur ein hartes Ende in diesem Augenblick.
export function beginExchange(dataDir: string, staged: string | null, rest: Omit<RestoreNote, 'phase' | 'staged' | 'previous'>): RestoreNote {
  const note: RestoreNote = {
    phase: 'begun',
    staged: staged === null ? null : { name: path.basename(staged), size: fs.statSync(staged).size },
    previous: stampOf(databaseFile(dataDir)),
    ...rest,
  }
  try {
    if (staged !== null) flush(staged)
    writeNote(dataDir, note)
  } catch (err) {
    console.error(`Der Vermerk über das Einspielen ließ sich nicht schreiben: ${messageOf(err)}`)
  }
  return note
}

// Nach einem Stromausfall zählt nur, was auf dem Datenträger steht.
function flush(file: string): void {
  const fd = fs.openSync(file, 'r+')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

// Der Austausch. **Jeder Handgriff darf der letzte gewesen sein**: Ein zweiter Aufruf mit demselben Vermerk macht dort weiter.
export async function exchangeDatabase(dataDir: string, note: RestoreNote): Promise<void> {
  const target = databaseFile(dataDir)
  const before = path.join(dataDir, DB_BEFORE_RESTORE)
  const at = new Date(note.at)
  if (note.phase === 'begun' && fs.existsSync(target)) {
    // **Eine vorhandene Sicherung wird beiseitegelegt, nicht überschrieben** (Durchsicht zu #318, M1):
    // Wer zweimal einspielt, verlöre sonst den Stand vor dem ersten Mal, und genau der kann der sein,
    // den er sucht. Dasselbe Muster wie bei der Sicherung vor einem Update (`….vom-JJJJ-MM-TT-HHMM`).
    if (fs.existsSync(before)) await moveDatabase(before, setAsideName(before))
    // Samt liegengebliebenem Journal (#1530): Ohne es wäre die bisherige Datei unlesbar, und SQLite spielte es in die neue ein.
    await moveDatabase(target, before)
  }
  if (note.phase === 'begun') {
    // **Der Zeitpunkt der Sicherung ist der des Einspielens** (Durchsicht von PR #442, M1): `rename` behält die Dateizeit
    // der Arbeitsdatei, also die letzte Änderung des Stands. Daraus lesen Zeitachse, Aufräumen und `setAsideName` den
    // Zeitpunkt der Sicherung; mit der alten Zeit hielte das Aufräumen eine eben angelegte Sicherung für über zwölf Monate
    // alt. Dieselbe Zeit trägt die Schranke im Verlauf.
    if (note.previous !== null) {
      try {
        fs.utimesSync(before, at, at)
      } catch (err) {
        console.error(`Die Zeit der Sicherung ${DB_BEFORE_RESTORE} ließ sich nicht setzen: ${messageOf(err)}`)
      }
    }
    // Die Sicherung vor einem früheren Update gehört nicht zum eingespielten Stand; der Rückweg ist jetzt
    // mietfuchs.sqlite.vor-restore (#154, #180). Ebenso der Vermerk über ein angefangenes Update (#1523). **Vor dem
    // Einsetzen**, denn der neue Stand kann beim Öffnen ein eigenes beginnen.
    try {
      clearNotice(dataDir)
      clearUpdateStart(dataDir)
    } catch {
      // Kein Grund, das Einspielen abzubrechen: Schlimmstenfalls nennt der nächste Start noch einmal eine Sicherung, die es
      // wirklich gibt.
    }
  }
  if (!fs.existsSync(target)) await setAsideCompanions(target)
  if (note.phase === 'begun') {
    note.phase = 'moved'
    try {
      writeNote(dataDir, note)
    } catch (err) {
      console.error(`Der Vermerk über das Einspielen ließ sich nicht fortschreiben: ${messageOf(err)}`)
    }
  }
  if (note.staged !== null && !fs.existsSync(target)) await replaceFile(path.join(dataDir, note.staged.name), target)
  await dropLegacyJson(dataDir, note)
}

// Ein Fehler des Dateisystems, etwa eine festgehaltene Datei. Er sagt nichts über ihren Inhalt und vergeht meist von selbst.
// Genannt wird davon nur der Code, denn der Text trägt den ganzen Pfad.
const fileErrorCode = (err: unknown): string | null =>
  err instanceof Error && 'syscall' in err && 'code' in err && typeof err.code === 'string' ? err.code : null

// Wirft, wenn sich die Datei gerade nicht lesen lässt
async function stagedProblem(file: string, size: number): Promise<string | null> {
  const stamp = stampOf(file)
  if (!stamp) return 'Die Datei fehlt.'
  if (stamp.size !== size) return 'Die Datei ist unvollständig.'
  fs.closeSync(fs.openSync(file, 'r'))
  try {
    const connection = await connect(file, { readOnly: true })
    try {
      return integrityProblem(connection.rows('PRAGMA integrity_check'))
    } finally {
      connection.close()
    }
  } catch (err) {
    return messageOf(err)
  }
}

const INTERRUPTED = 'Das Einspielen eines Backups, einer Sicherung oder Ihrer bisherigen Daten wurde unterbrochen, bevor die neue ' +
  'Datenbank an ihrem Platz lag. Mietfuchs hat deshalb keine leere angelegt und nichts gelöscht. '

// Wo die beiden Stände liegen; nur was wirklich da ist
function whereText(dataDir: string, staged: string[], unusable: boolean): string {
  const before = fs.existsSync(path.join(dataDir, DB_BEFORE_RESTORE))
  const quoted = staged.map((name) => `„${name}“`).join(', ')
  return (before ? `Im Datenordner liegt der Stand von vor dem Einspielen als „${DB_BEFORE_RESTORE}“. ` : '') +
    (staged.length > 0 ? `${before ? 'Der' : 'Im Datenordner liegt der'} Stand, der eingespielt werden sollte, ${before ? 'heißt' : 'als'} ${quoted}${unusable ? '; er ist nicht brauchbar' : ''}. ` : '')
}

const heldText = (dataDir: string, staged: RestoreNote['staged'], err: unknown): string =>
  `${INTERRUPTED}${whereText(dataDir, staged ? [staged.name] : [], false)}Eine der Dateien ließ sich gerade nicht lesen oder bewegen, meist weil ein ` +
  'anderes Programm sie festhält, etwa ein Virenscanner. Starten Sie Mietfuchs noch einmal, dann schließt es das Einspielen ab. ' +
  `Gelingt das auch später nicht, starten Sie den Rechner neu. Klicken Sie unten auf „Backup einspielen …“, wenn Sie Ihr Backup lieber noch einmal einspielen. Technischer Befund: ${fileErrorCode(err) ?? messageOf(err)}`

// Weder ein Pfad noch eine Behauptung, was in den Dateien steht: Der Satz geht auch an Zugriffe über die Schnittstelle.
function blockedText(dataDir: string, staged: string[], reason: string | null): string {
  // Alles, woran ein Start mehr als einen leeren Ordner erkennt; nur was wirklich da ist, damit sich der Rat ausführen lässt
  const inTheWay = namesIn(dataDir).filter((n) => EXCHANGE_NAME.test(n) || n === RESTORE_NOTE_NAME || n === 'db.json').sort().map((n) => `„${n}“`)
  return INTERRUPTED +
    whereText(dataDir, staged, reason !== null) +
    'So geht es weiter: Klicken Sie unten auf „Backup einspielen …“ und wählen Sie Ihr Backup noch einmal. Oder beenden ' +
    'Sie Mietfuchs, kopieren Sie im Datenordner die Datei mit dem gewünschten Stand, geben Sie der Kopie den Namen ' +
    'mietfuchs.sqlite und starten Sie Mietfuchs wieder. Wollen Sie ganz neu anfangen, beenden Sie Mietfuchs und verschieben Sie ' +
    `${inTheWay.length > 1 ? `${inTheWay.slice(0, -1).join(', ')} und ${inTheWay.at(-1)}` : inTheWay.join()} in einen anderen Ordner.` +
    (reason === null ? '' : ` Technischer Befund: ${reason}`)
}

export type ResumedRestore = {
  // Der Austausch ist fertig; nach dem Öffnen ist noch anzugleichen, was der Vermerk trägt
  finish: RestoreNote | null
  // Es gibt keine Datenbank, und welcher Stand gelten soll, ist unklar: nicht öffnen, sonst entstünde eine leere
  blocked: string | null
}

// Beim Start, bevor irgendetwas nach der Datenbank fragt. Wirft nie.
export async function resumeRestore(dataDir: string): Promise<ResumedRestore> {
  try {
    return await resume(dataDir)
  } catch (err) {
    // Der Ordner lässt sich nicht lesen; daran scheitert auch das Öffnen, und dessen Meldung sagt mehr
    console.error(`Ob ein Einspielen unterbrochen wurde, ließ sich nicht prüfen: ${messageOf(err)}`)
    return { finish: null, blocked: null }
  }
}

async function resume(dataDir: string): Promise<ResumedRestore> {
  const target = databaseFile(dataDir)
  const note = readRestoreNote(dataDir)
  if (!note) {
    await clearRestoreNote(dataDir)
    // Von einer früheren Fassung oder ohne lesbaren Vermerk. Mit db.json baut der Umstieg den Bestand auf.
    if (fs.existsSync(target) || fs.existsSync(path.join(dataDir, 'db.json'))) return { finish: null, blocked: null }
    const staged = namesIn(dataDir).filter((n) => EXCHANGE_NAME.test(n)).sort()
    return { finish: null, blocked: staged.length > 0 ? blockedText(dataDir, staged, null) : null }
  }

  const { staged } = note
  const waiting = staged !== null && fs.existsSync(path.join(dataDir, staged.name))
  const present = stampOf(target)
  if (present) {
    const untouched = note.phase === 'begun' && note.previous?.size === present.size && note.previous.mtimeMs === present.mtimeMs
    // Der neue Stand liegt schon da
    if (staged === null ? note.phase === 'moved' : !waiting && !untouched) {
      try {
        await dropLegacyJson(dataDir, note)
      } catch (err) {
        console.error(`Die frühere db.json ließ sich nicht entfernen: ${messageOf(err)}`)
      }
      return { finish: note, blocked: null }
    }
    let usable = false
    try {
      usable = staged === null ? fs.existsSync(path.join(dataDir, 'db.json')) : await stagedProblem(path.join(dataDir, staged.name), staged.size) === null
    } catch (err) {
      if (untouched) return postponed(err)
    }
    if (!untouched || !usable) {
      console.error('Ein unterbrochenes Einspielen wird nicht fortgesetzt: Mit der vorhandenen Datenbank wurde seither gearbeitet, oder die neue ist nicht brauchbar. ' +
        'Es gilt der vorhandene Stand; bitte spielen Sie das Backup bei Bedarf noch einmal ein.')
      await clearRestoreNote(dataDir)
      return { finish: null, blocked: null }
    }
  } else {
    let problem: string | null
    try {
      problem = staged === null
        ? fs.existsSync(path.join(dataDir, 'db.json')) ? null : 'Die db.json aus dem Backup fehlt.'
        : await stagedProblem(path.join(dataDir, staged.name), staged.size)
    } catch (err) {
      return { finish: null, blocked: heldText(dataDir, staged, err) }
    }
    if (problem !== null) return { finish: null, blocked: blockedText(dataDir, waiting && staged ? [staged.name] : [], problem) }
  }
  try {
    await exchangeDatabase(dataDir, note)
    console.log('Das Einspielen wurde beim letzten Mal unterbrochen; es ist jetzt abgeschlossen.')
    return { finish: note, blocked: null }
  } catch (err) {
    if (!fs.existsSync(target)) return { finish: null, blocked: heldText(dataDir, staged, err) }
    // Die neue liegt schon da, nur die frühere db.json ließ sich nicht entfernen
    if (note.phase === 'moved') {
      console.error(`Das Einspielen ist abgeschlossen, die frühere db.json ließ sich aber nicht entfernen: ${messageOf(err)}`)
      return { finish: note, blocked: null }
    }
    return postponed(err)
  }
}

// Die bisherige Datenbank liegt noch an ihrem Platz. Der nächste Start versucht es erneut, solange niemand mit ihr arbeitet.
function postponed(err: unknown): ResumedRestore {
  console.error(`Das unterbrochene Einspielen ließ sich nicht fortsetzen, vorerst gilt der bisherige Stand: ${messageOf(err)}`)
  return { finish: null, blocked: null }
}

function namesIn(dataDir: string): string[] {
  try {
    return fs.readdirSync(dataDir)
  } catch {
    return []
  }
}
