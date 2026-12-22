// Die Datenbank öffnen, mit allem, was beim Start geprüft werden muss (#55).
//
// Der Transport steht in client.ts: Er weiß, wie man eine SQLite-Datei erreicht und wie
// Migrationen angewendet werden. Hier steht, was drumherum passieren muss, bevor irgendjemand
// auf diese Datei schreibt: Ist der Ordner beschreibbar? Gelten die Fremdschlüssel wirklich?
// Ist die Datei unversehrt? Stammt sie aus einer neueren Mietfuchs-Version? Und liegt sie auf
// einem Netzlaufwerk, auf dem SQLite nicht zu Hause ist?
//
// **Alle Meldungen dieser Datei lesen Vermieter ohne technische Vorkenntnisse.** Jede sagt
// deshalb, was los ist und was zu tun ist. Eine Meldung von SQLite wird nie unverändert
// weitergereicht; wo sie beim Nachfragen hilft, steht sie am Ende als „Technischer Befund“.
//
// Noch werden hier keine fachlichen Daten gelesen oder geschrieben. Geöffnet wird trotzdem
// schon beim Start, und das ist Absicht: Erst dadurch landen Drizzle und das eingebaute SQLite
// in der Bun-Programmdatei, und erst dadurch sagen die Prüfläufe etwas über den Weg, den ein
// Vermieter tatsächlich geht. Scheitert das Öffnen, läuft der Server an diesem Stand weiter
// (siehe index.ts); ab dem Umstieg der Bestände kehrt sich das um.

import fs from 'node:fs'
import path from 'node:path'
import { AsyncLocalStorage } from 'node:async_hooks'
import { applyMigrations, connect, loadMigrations, type Connection, type Database, type Migration } from './client.ts'
import { beginGroup, endGroup, ensureJournal, pruneJournal, type JournalMeta, type JournalSchema } from './journal.ts'
import { ensureStockCounts, readChangedRows, readRowLogSeq, readStockCounts, registerStockMark } from './stockCache.ts'
import { numberLinkedUploads } from './serials.ts'
import { reconcileFolders } from './folders.ts'
import { writable } from '../paths.ts'
import { APP_VERSION } from '../version.ts'

// Der Name ist bewusst sprechend: Wer den Datenordner öffnet, soll die Datei erkennen, ohne zu
// raten, und sie beim Sichern nicht übersehen.
export const DB_FILE_NAME = 'mietfuchs.sqlite'

export const databaseFile = (dataDir: string): string => path.join(dataDir, DB_FILE_NAME)

// ---------- Schritt 6: die Reihung der Schreibvorgänge ----------

// Express bedient nebenläufig, und alle Anfragen teilen sich **eine** Verbindung zu SQLite.
// Eine Transaktion mit asynchronem Rumpf gibt zwischen ihren Anweisungen die Kontrolle ab; eine
// zweite Anfrage beginnt dann mitten hinein ihre eigene Transaktion. Zwei Ausgänge hat das, und
// beide treffen den Nutzer bei einer ganz gewöhnlichen Eingabe:
//
//   1. SQLite lehnt das zweite `begin` ab („cannot start a transaction within a transaction“).
//      Die zweite Anfrage scheitert, obwohl an ihr nichts falsch war.
//   2. Schlimmer, und deshalb laufen **alle** Schreibvorgänge hier durch und nicht nur die
//      Transaktionen: Ein gewöhnliches Einfügen, das währenddessen hereinkommt, landet
//      unbemerkt **innerhalb** der fremden Transaktion. Bricht die ab, verschwindet es mit ihr,
//      nachdem seine Anfrage längst mit „gespeichert“ geantwortet hat. Nachgemessen: Der
//      Datensatz war weg, und keine Zeile Ausgabe wies darauf hin.
//
// Beides tritt nur auf, wenn zwei Dinge gleichzeitig geschehen, also selten und beim Nachstellen
// meist gar nicht. Die Abhilfe ist eine Schlange: Ein Schreibvorgang beginnt erst, wenn der
// vorige ganz fertig ist.
//
// ---------- Und warum auch das Lesen hindurchgeht ----------
//
// **Es gibt nur eine Spur, nicht eine fürs Schreiben und eine fürs Lesen.** Auf derselben
// Verbindung gehört jede Anweisung, die während einer offenen Transaktion abgesetzt wird, zu
// dieser Transaktion. Ein Lesevorgang daneben liest also einen Stand, den es nie gegeben hat und
// der gleich zurückgerollt werden kann. Solange die Routen aus der db.json lasen, war das
// folgenlos; sobald sie aus der Datenbank lesen, wäre es eine Abrechnung, die gedruckt und einem
// Mieter zugestellt wird. Ein Test hält beide Hälften fest: dass der halbe Stand daneben wirklich
// sichtbar ist, und dass er es durch die Spur nicht ist.
//
// Die naheliegende Alternative wäre eine zweite Verbindung nur zum Lesen, zusammen mit dem
// WAL-Modus, der Lesern und Schreibern echte Gleichzeitigkeit gibt. Sie scheidet aus zwei
// Gründen aus: WAL bringt Beidateien mit, und der Umstieg wie das Wiederherstellen sind darauf
// gebaut, dass die Datenbank **eine** Datei ist, die sich bewegen lässt. Und eine zweite
// Verbindung verdoppelt die Stelle, an der `PRAGMA foreign_keys` gelten muss. Beides für eine
// Gleichzeitigkeit, die auf dem Rechner eines einzelnen Vermieters niemand braucht.
export type Lane = {
  // Der einzige Weg zu einem Schreibvorgang.
  write: <T>(work: () => Promise<T>) => Promise<T>
  // Lesen reiht sich ein wie Schreiben - **außer innerhalb eines laufenden Vorgangs**, denn dort
  // ist es schon in der richtigen Spur. Es erneut einzureihen hieße, auf sich selbst zu warten,
  // und es abzulehnen nähme dem Repository die Möglichkeit, vor dem Schreiben nachzusehen.
  read: <T>(work: () => Promise<T>) => Promise<T>
}

const NESTED =
  'Ein Schreibvorgang hat innerhalb eines Schreibvorgangs einen weiteren begonnen. Das ist ein ' +
  'Fehler in Mietfuchs und keiner in den Daten: Der innere wartet darauf, dass der äußere fertig ' +
  'wird, und der äußere auf den inneren, sodass die Anfrage für immer hinge. Bitte melden Sie ' +
  'diesen Fehler; Ihre Daten sind unverändert.'

// Ein Schreibvorgang darf dauern, aber nicht unbemerkt ewig. Nach dieser Zeit gibt es eine
// Meldung. Großzügig gewählt: Eine Abrechnung mit allen Kostenpositionen zu schreiben dauert
// Millisekunden, eine halbe Minute erreicht nur, wo wirklich etwas klemmt.
const SLOW_AFTER_MS = 30_000

const slowMessage = (seconds: number, waiting: number): string =>
  `Ein Speichervorgang läuft seit ${seconds} Sekunden und ist noch nicht fertig. ` +
  (waiting > 0
    ? `${waiting === 1 ? 'Eine weitere Eingabe wartet' : `${waiting} weitere Eingaben warten`} darauf. `
    : 'Weitere Eingaben müssten darauf warten. ') +
  'Liegen die Daten auf einem Netzlaufwerk, ist das die häufigste Ursache. Mietfuchs bricht ' +
  'nichts ab und wartet weiter, damit nichts halb gespeichert liegen bleibt.'

export type LaneOptions = {
  slowAfterMs?: number
  onSlow?: (message: string) => void
}

// Der laufende Vorgang. Ein Verweis auf ein veränderliches Objekt und kein bloßes `true`: Siehe
// die Begründung unten, der Speicher des Kontexts überlebt den Vorgang.
type Ticket = { running: boolean }

export function createLane(options: LaneOptions = {}): Lane {
  const slowAfterMs = options.slowAfterMs ?? SLOW_AFTER_MS
  const onSlow = options.onSlow ?? ((message: string) => console.error(message))
  // Woran ein verschachtelter Aufruf erkannt wird. Ein einfaches „läuft gerade“ genügte nicht:
  // Das wäre auch für eine zweite Anfrage wahr, und die soll ja gerade warten dürfen. Der
  // Speicher von AsyncLocalStorage gilt nur unterhalb eines Vorgangs, unterscheidet also die
  // beiden Fälle.
  //
  // **Er gilt aber länger, als der Vorgang dauert.** Jeder Zeitgeber und jede Rückruffunktion,
  // die der Vorgang anlegt, erbt ihn und behält ihn, auch wenn sie erst Minuten später feuert.
  // Stünde dort nur `true`, gälte ein Schreibvorgang aus einem solchen Zeitgeber heraus für
  // immer als verschachtelt, obwohl er längst allein ist. Deshalb liegt im Speicher ein
  // veränderliches Kärtchen, das am Ende des Vorgangs ungültig gestempelt wird: Was danach noch
  // davon erbt, sieht ein abgelaufenes Kärtchen und darf schreiben.
  const inside = new AsyncLocalStorage<Ticket>()
  // Das Ende der Schlange. Es wird nie abgelehnt: Ein gescheiterter Schreibvorgang darf die
  // folgenden nicht mitreißen, sonst brächte ein einzelner Fehler die ganze Sitzung zum Erliegen.
  let tail: Promise<void> = Promise.resolve()
  let waiting = 0
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const ticket: Ticket = { running: true }
    waiting++
    const result = tail.then(async () => {
      waiting--
      // Die Dauer kommt aus der eingestellten Frist und nicht aus einer Messung: Der Zeitgeber
      // feuert genau dann, und eine gemessene Zahl wäre dieselbe, nur mit Nachkommastellen.
      const seconds = Math.max(1, Math.round(slowAfterMs / 1000))
      const warner = setTimeout(() => onSlow(slowMessage(seconds, waiting)), slowAfterMs)
      // Der Zeitgeber darf den Prozess nicht am Leben halten, wenn sonst nichts mehr läuft.
      warner.unref()
      try {
        return await inside.run(ticket, work)
      } finally {
        clearTimeout(warner)
        ticket.running = false
      }
    })
    tail = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }
  return {
    write: (work) => {
      // Geworfen und nicht als abgelehntes Versprechen zurückgegeben. Ein verschachtelter Aufruf
      // steht immer im Rumpf eines anderen Schreibvorgangs, und wer sein Ergebnis wegwirft, wie
      // es ein Aufräum-Schritt täte, hätte niemanden, der die Ablehnung entgegennimmt: Node
      // beendet den Prozess bei einer unbehandelten Ablehnung, und die Meldung stünde nirgends.
      // Geworfen landet sie im Rumpf des äußeren Vorgangs und von dort bei dessen Aufrufer.
      if (inside.getStore()?.running) throw new Error(NESTED)
      return enqueue(work)
    },
    // Innerhalb eines laufenden Vorgangs einfach durchlaufen, siehe die Begründung am Typ.
    read: (work) => (inside.getStore()?.running ? work() : enqueue(work)),
  }
}

// ---------- Schritt 3: ist die Datei unversehrt? ----------

// SQLite antwortet auf `PRAGMA integrity_check` mit genau einer Zeile „ok“ oder mit einer Zeile
// je Befund. Beides wird hier gelesen; ein Ergebnis, das weder das eine noch das andere ist,
// gilt als Befund und nicht als Unbedenklichkeit.
export function integrityProblem(rows: unknown[][]): string | null {
  const befunde = rows.map((row) => String(row[0]))
  if (befunde.length === 1 && befunde[0] === 'ok') return null
  if (befunde.length === 0) return 'Die Prüfung der Datei hat gar nicht geantwortet.'
  const gezeigt = befunde.slice(0, 3).join('; ')
  return befunde.length > 3 ? `${gezeigt} und ${befunde.length - 3} weitere` : gezeigt
}

// Die Meldung für eine Datei, die sich nicht lesen lässt. Bewusst überall dieselbe: Ob SQLite
// beim Öffnen abbricht, ob es eine fremde Datei ist oder ob die Unversehrtheitsprüfung etwas
// findet, ändert für den Vermieter nichts an dem, was zu tun ist.
//
// Angefasst wird die Datei dabei nicht. Sie beiseitezulegen und eine frische anzulegen wäre
// heute harmlos, weil noch nichts darin steht, aber genau das ist nicht zu wissen: Wer eine
// neuere Fassung benutzt hat und dann wieder diese startet, hat darin bereits alles stehen
// (siehe die Prüfung der Schemaversion unten). Eine Regel, die Daten wegräumt, wenn sie sie für
// wertlos hält, ist die eine Regel, die hier nicht stehen darf.
const damaged = (file: string, befund: string): string =>
  `Die Datenbankdatei ${file} ist beschädigt und wird deshalb nicht geöffnet. Mietfuchs verändert ` +
  `nichts daran. Am sichersten ist es, ein Backup dieser Datei an ihre Stelle zu kopieren. Gibt ` +
  `es keines und ist der Verlust hinnehmbar, benennen Sie die Datei um (nicht löschen, falls sich ` +
  `doch noch etwas retten lässt); beim nächsten Start legt Mietfuchs eine neue an. ` +
  `Technischer Befund: ${befund}`

// Eine gesperrte Datei (#603): Ein zweites Mietfuchs auf demselben Ordner hält sie, etwa mitten in seiner Migration.
// SQLite meldet das als „database is locked“ (SQLITE_BUSY) oder „database table is locked“ (SQLITE_LOCKED). Die Datei
// ist in Ordnung; der Rat aus `damaged`, ein Backup an ihre Stelle zu kopieren, überschriebe den aktuellen Stand.
export const isLocked = (text: string): boolean => /database (table )?is locked|SQLITE_BUSY|SQLITE_LOCKED/i.test(text)
const locked = (file: string, befund: string): string =>
  `Die Datenbankdatei ${file} ist gerade gesperrt, weil ein anderes Programm sie benutzt, vermutlich ein zweites ` +
  `Mietfuchs mit denselben Daten. Die Datei ist nicht beschädigt, und Mietfuchs verändert nichts daran. Bitte beenden ` +
  `Sie das andere Mietfuchs und starten Sie dieses danach neu. Technischer Befund: ${befund}`

// Die Meldung für eine Datei, in die sich nicht schreiben lässt. `attempt to write a readonly
// database` sagt einem Vermieter nichts, und der Fall ist alltäglich: eine Datei aus einem
// Backup zurückkopiert, ein Datenträger, der nur gelesen werden darf, ein Ordner, der einem
// anderen Benutzer gehört.
const readonly = (file: string): string =>
  `Die Datenbankdatei ${file} ist schreibgeschützt, Mietfuchs kann darin nichts speichern. Das ` +
  `kommt vor, wenn die Datei aus einem Backup zurückkopiert wurde, wenn sie einem anderen ` +
  `Benutzer gehört oder wenn der Datenträger nur gelesen werden darf. Bitte heben Sie den ` +
  `Schreibschutz auf (unter Windows über die Eigenschaften der Datei, unter Linux und macOS mit ` +
  `„chmod u+w“), oder wählen Sie mit der Umgebungsvariablen NKA_DATA_DIR einen Ordner, in dem ` +
  `Mietfuchs schreiben darf.`

// Lässt sich in die Datei schreiben? Zwei Stufen, und beide sind nötig.
//
// Die Rechteprüfung des Dateisystems ist billig und ändert nichts, aber sie lügt: Auf
// Netzwerk-Dateisystemen und bei fremdem Volume-Eigentümer meldet sie regelmäßig etwas anderes
// als der Schreibvorgang (dieselbe Erfahrung steht in health.ts). Sie darf deshalb allein nichts
// entscheiden, sondern nur den Verdacht wecken.
//
// Bestätigt wird der Verdacht mit einem Schreibvorgang, der nichts ändert: `PRAGMA user_version`
// wird auf den Wert gesetzt, der schon dasteht. Auf einer schreibgeschützten Datei bricht das ab,
// auf einer gewöhnlichen kostet es einen Seitenschreibvorgang. `BEGIN IMMEDIATE` taugt dafür
// nicht, nachgemessen: SQLite holt die Sperre erst beim ersten wirklichen Schreiben und lässt
// die Anweisung auch auf einer schreibgeschützten Datei durch.
function readonlyProblem(file: string, connection: Connection): string | null {
  try {
    fs.accessSync(file, fs.constants.W_OK)
    return null
  } catch {
    // Verdacht. Jetzt nachfragen, statt ihn zu glauben.
  }
  const version = Number(connection.rows('PRAGMA user_version')[0]?.[0])
  // Etwas anderes als eine ganze Zahl gehört dort nicht hin. Dann lieber gar nicht schreiben,
  // als einen Wert zu setzen, der vorher nicht dastand.
  if (!Number.isInteger(version)) return null
  try {
    connection.exec(`PRAGMA user_version = ${version}`)
    return null
  } catch {
    return readonly(file)
  }
}

// ---------- Schritt 4: stammt die Datei aus einer neueren Version? ----------

type AppliedStep = { hash: string, createdAt: number }

// Was in dieser Datei schon an Änderungen am Aufbau gelaufen ist. Die Buchführung fehlt bei
// einer frisch angelegten Datei, und das ist kein Fehler, sondern der Normalfall beim ersten
// Start.
function appliedSteps(connection: Connection): AppliedStep[] {
  const vorhanden = connection.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
  if (vorhanden.length === 0) return []
  return connection.rows('SELECT hash, created_at FROM __drizzle_migrations').map((row) => ({
    hash: String(row[0]),
    createdAt: Number(row[1]),
  }))
}

// Änderungen am Aufbau, die dieses Programm nicht kennt: Dann hat eine neuere Mietfuchs-Version
// auf der Datei gearbeitet.
//
// **Die Frage wird an zwei Stellen gestellt**, beim Öffnen (hier) und beim Wiederherstellen
// eines Backups (db/backup.ts). Über den Umweg Backup käme ein neueres Schema sonst herein,
// ohne dass die Prüfung beim Start je zum Zuge käme, denn die Datei läge dann schon an ihrem
// Platz. Die **Antwort** steht deshalb nur hier; die Empfehlung an den Nutzer formuliert jeder
// Aufrufer selbst, denn dort geht es um ein Archiv und hier um seine Arbeitsdatei.
export type UnknownSteps = { count: number, newestMillis: number }

export function unknownSteps(connection: Connection, known: Migration[]): UnknownSteps | null {
  const bekannt = new Set(known.map((m) => m.hash))
  const fremd = appliedSteps(connection).filter((step) => !bekannt.has(step.hash))
  if (fremd.length === 0) return null
  return { count: fremd.length, newestMillis: Math.max(...fremd.map((step) => step.createdAt)) }
}

// Ein Datum, das auf einer Rechnung stehen könnte, und keine Zeitmarke. Von Hand gesetzt statt
// über die Ländereinstellungen: Die hängen davon ab, was auf dem Rechner installiert ist, und
// eine Meldung soll überall gleich aussehen.
export function germanDate(millis: number): string {
  // Der Wert kommt aus einer Datei, für die wir nichts können. Außerhalb dieses Bereichs kennt
  // JavaScript kein Datum, und `toISOString` würde werfen, und zwar mitten in einer Meldung, die
  // gerade erklären soll, was los ist.
  if (!Number.isFinite(millis) || Math.abs(millis) > 8.64e15) return 'unbekannt'
  const iso = new Date(millis).toISOString().slice(0, 10).split('-')
  return `${iso[2]}.${iso[1]}.${iso[0]}`
}

// Enthält die Datei Änderungen am Aufbau, die dieses Programm nicht kennt, dann hat eine neuere
// Mietfuchs-Version darauf gearbeitet. Dann wird sie weder geöffnet noch migriert: Unsere
// Schritte auf einen neueren Aufbau anzuwenden hieße, gegen einen Stand zu arbeiten, den wir
// nicht kennen, und am Ende stünde ein Bestand, den keine der beiden Versionen mehr lesen kann.
// Aus dem Microsoft Store (`fromStore`, Praxistest O) wählt niemand die Fassung selbst; dort hilft das Update im Store.
function newerVersionProblem(file: string, fremd: UnknownSteps | null, fromStore = false): string | null {
  if (fremd === null) return null
  const advice = fromStore
    ? 'Aktualisieren Sie Mietfuchs im Microsoft Store.'
    : 'Bitte benutzen Sie wieder die neuere Fassung; sie kann diesen Datenbestand lesen. Wollen Sie ' +
      'bewusst bei dieser Version bleiben, spielen Sie ein Backup von vor dem Wechsel zurück.'
  // Für Laien (Praxistest vor 0.15.0, O): Die Meldung steht oben in Mietfuchs, deshalb ohne Pfad und ohne „Aufbau“.
  // Wo die Datei liegt, nennt der Zustandsbericht (`database.file`); `file` bleibt für die Aufrufer im Kopf der Funktion.
  void file
  const stand = germanDate(fremd.newestMillis)
  return (
    `Die Datenbank stammt aus einer neueren Mietfuchs-Version${stand === 'unbekannt' ? '' : ` (Stand vom ${stand})`}. ` +
    `Diese Version (${APP_VERSION}) öffnet sie deshalb nicht und verändert nichts daran, damit nichts verloren geht. ${advice}`
  )
}

// ---------- Schritt 5: liegt die Datei auf einem Netzlaufwerk? ----------

// Dateisysteme über das Netz. SQLite verlässt sich auf Dateisperren, und die täuschen diese
// Systeme regelmäßig nur vor; das Ergebnis reicht von „Datenbank ist gesperrt“ bis zu einer
// beschädigten Datei. Aufgeführt ist, was in `/proc/self/mounts` als Typ auftaucht.
const NETWORK_FILESYSTEMS = new Set([
  'nfs', 'nfs4', 'cifs', 'smbfs', 'smb3', 'afpfs', 'ncpfs', '9p', 'afs', 'ceph', 'glusterfs',
  'lustre', 'beegfs', 'davfs', 'fuse.sshfs', 'fuse.davfs', 'fuse.rclone', 'fuse.glusterfs',
  'fuse.s3fs', 'fuse.gvfsd-fuse',
])

type NetworkOptions = {
  platform?: NodeJS.Platform
  // Der Inhalt von /proc/self/mounts. Hineingereicht, damit der Test die Tabelle stellen kann,
  // ohne dass dafür irgendwo etwas eingehängt sein muss.
  mounts?: () => string | null
  // Wo die Datei wirklich liegt. Ebenfalls hineingereicht, damit sich ein Symlink prüfen lässt,
  // ohne einen anzulegen.
  realpath?: (file: string) => string
}

function readMounts(): string | null {
  try {
    return fs.readFileSync('/proc/self/mounts', 'utf8')
  } catch {
    return null // kein Linux oder kein /proc: dann gibt es hier nichts zu erkennen
  }
}

// Der Ort, an dem die Datei wirklich liegt. Ein Ordner im Heimatverzeichnis, der auf das NAS
// zeigt, ist ein naheliegender Weg, sich die lange Adresse zu sparen, und wäre ohne diese
// Auflösung unsichtbar. Beim ersten Start gibt es die Datei noch nicht; dann zählt ihr Ordner.
// Lässt sich beides nicht auflösen, bleibt der Pfad, wie er dasteht: Ein fehlender Hinweis ist
// besser als ein Abbruch an dieser Stelle.
//
// Gerechnet wird mit dem Pfad-Modul der **genannten** Plattform und nicht mit dem des laufenden
// Rechners. Dieselbe Regel wie in `systemLocation` (paths.ts), und aus demselben Grund: Sonst
// hängt das Ergebnis daran, wo geprüft wird. Nachgemessen an dem Fall, der den Linux-Runner
// umgeworfen hat: `path.posix.dirname('\\\\nas\\daten\\mietfuchs.sqlite')` ist „.“, der
// Schreibtisch des Prüflaufs lässt sich auflösen, und der Pfad bekommt das Arbeitsverzeichnis
// vorangestellt. Danach beginnt er nicht mehr mit zwei Gegenschrägstrichen, und aus einem
// Netzpfad wird eine gewöhnliche Platte.
function realpathOf(file: string, platform: NodeJS.Platform): string {
  const p = platform === 'win32' ? path.win32 : path.posix
  try {
    return fs.realpathSync(file)
  } catch {
    try {
      return p.join(fs.realpathSync(p.dirname(file)), p.basename(file))
    } catch {
      return file
    }
  }
}

// `/proc/self/mounts` schreibt Leerzeichen und einige andere Zeichen im Pfad oktal aus.
const unescapeMount = (value: string): string =>
  value.replace(/\\(\d{3})/g, (_, oktal: string) => String.fromCharCode(Number.parseInt(oktal, 8)))

// Ein UNC-Pfad ist unter Windows der sichere Fall: `\\nas\daten\...`. Ein verbundenes
// Netzlaufwerk (Z:) sieht dagegen aus wie eine Platte und lässt sich ohne fremdes Programm
// nicht davon unterscheiden; dort bleibt der Hinweis aus.
function uncShare(file: string): string | null {
  const p = file.replace(/\//g, '\\')
  // Die lange Schreibweise: \\?\UNC\server\freigabe
  const lang = /^\\\\[?.]\\UNC\\([^\\]+)\\([^\\]+)/i.exec(p)
  if (lang) return `\\\\${lang[1]}\\${lang[2]}`
  // \\?\C:\… ist dieselbe Platte, nur anders geschrieben.
  if (/^\\\\[?.]\\/.test(p)) return null
  const kurz = /^\\\\([^\\]+)\\([^\\]+)/.exec(p)
  return kurz ? `\\\\${kurz[1]}\\${kurz[2]}` : null
}

// Liegt die Datei auf einem Netzlaufwerk? Liefert eine kurze Beschreibung oder null.
//
// Was hier nicht erkannt wird, steht auch im Bericht zu Aufgabe 3, und alle Lücken gehen in
// dieselbe Richtung: Der Hinweis bleibt aus, falsch gewarnt wird niemand.
//
//   - **Ein verbundenes Netzlaufwerk unter Windows** (`Z:\`) sieht aus wie eine Platte.
//     Auseinanderhalten ließe es sich nur über die Windows-Schnittstelle oder durch das Starten
//     von `net use`; beides beim Start nicht.
//   - **macOS** wird gar nicht befragt: kein `/proc`, und `fs.statfsSync` hilft nicht, weil
//     libuv dort `f_type` auf 0 setzt.
//   - **Freigaben einer virtuellen Maschine** (`vboxsf`, `virtiofs`) stehen nicht in der Liste.
//     Sie haben ähnliche Schwierigkeiten mit Dateisperren, aber `virtiofs` trägt unter Docker
//     Desktop jeden Container, und eine Warnung, die fast immer kommt, liest bald niemand mehr.
//   - **Ein Netzlaufwerk, das erst nach dem Start eingehängt wird**, fällt nicht auf.
//   - **Ein Symlink auf ein Netzlaufwerk** wird aufgelöst und zählt mit; ein Symlink, der sich
//     nicht auflösen lässt, weil es weder Datei noch Ordner schon gibt, dagegen nicht.
//
// Die Plattform kommt herein und stammt nicht aus der Laufzeit, wie bei `systemLocation` in
// paths.ts: Nur so prüfen beide Zweige auf jedem System. Dasselbe gilt für die Einhängepunkte
// und das Auflösen des wirklichen Ortes, denn beide fragen die Umgebung des Prüfrechners.
export function networkLocation(file: string, options: NetworkOptions = {}): string | null {
  const platform = options.platform ?? process.platform
  // Erst den wirklichen Ort suchen: Ein Symlink oder eine Abzweigung auf das NAS sieht sonst aus
  // wie ein gewöhnlicher Ordner.
  const gesucht = options.realpath ? options.realpath(file) : realpathOf(file, platform)
  if (platform === 'win32') return uncShare(gesucht)
  if (platform !== 'linux') return null
  const text = (options.mounts ?? readMounts)()
  if (!text) return null
  let treffer: { point: string, type: string, device: string } | null = null
  for (const line of text.split('\n')) {
    const [device, point, type] = line.split(' ')
    if (!device || !point || !type) continue
    const dir = unescapeMount(point)
    // Der Einhängepunkt muss ein Ordner im Pfad sein und nicht bloß sein Anfang: /mnt/nase
    // liegt nicht in /mnt/nas.
    if (dir !== '/' && !gesucht.startsWith(dir.endsWith('/') ? dir : `${dir}/`)) continue
    // Der längste passende Einhängepunkt gewinnt, sonst träfe immer „/“ zu. Bei gleicher Länge
    // gewinnt der spätere, und das ist kein Gleichstand ohne Bedeutung: Gleich lang und beide
    // im Pfad heißt derselbe Einhängepunkt, also ein Dateisystem, das über ein anderes gehängt
    // wurde. Wirksam ist dann das obere, und /proc/self/mounts führt es zuletzt auf. Mit einem
    // strengen Größer würde je nach Reihenfolge übersehen oder falsch gewarnt.
    if (!treffer || dir.length >= treffer.point.length) treffer = { point: dir, type, device: unescapeMount(device) }
  }
  if (!treffer || !NETWORK_FILESYSTEMS.has(treffer.type)) return null
  return `${treffer.type} auf ${treffer.device}`
}

const networkWarning = (beschreibung: string): string =>
  `Der Datenordner liegt auf einem Netzlaufwerk (${beschreibung}). Mietfuchs legt seine Datenbank ` +
  `dort ab, und Netzlaufwerke täuschen die Dateisperren, auf die sich eine Datenbank verlässt, ` +
  `häufig nur vor; im schlechtesten Fall wird die Datei dabei beschädigt. Es kann gutgehen, ` +
  `sicher ist es nicht. Besser liegen die Daten auf der eingebauten Festplatte ` +
  `(Umgebungsvariable NKA_DATA_DIR), und das Netzlaufwerk bekommt regelmäßig ein Backup davon.`

// ---------- Öffnen ----------

// Legt vor dem Anwenden ausstehender Schritte eine Kopie des bisherigen Stands daneben, als
// `mietfuchs.sqlite.vor-<erster ausstehender Schritt>`, und gibt ihren Pfad zurück.
//
// Nur, wenn es etwas zu sichern gibt: Eine Datenbank ohne einen einzigen angewendeten Schritt
// ist frisch angelegt und leer.
//
// **Eine Kopie gleichen Namens wird beiseitegelegt, nicht wiederverwendet** (#154). Sie stammt
// von einem früheren Versuch, der gescheitert ist, und danach kann wochenlang mit der alten
// Version weitergearbeitet worden sein. Sie als Sicherung dieses Updates zu nennen hieße: Wer
// zurückgeht, verliert diese Wochen. Gelöscht wird sie aber auch nicht, denn sie ist der ältere
// Stand und kann der sein, den jemand sucht. Sie bekommt den Zeitpunkt ihres Entstehens in den
// Namen (`….vom-JJJJ-MM-TT-HHMM`, in UTC, damit der Name nicht vom Rechner abhängt); die Datei
// ohne Zusatz ist damit immer die aktuelle.
//
// `VACUUM INTO` und keine Dateikopie, aus demselben Grund wie beim Backup (backup.ts): Es
// liefert einen in sich stimmigen Stand ohne Beidateien.
export function backupBeforeMigrating(connection: Connection, file: string, migrations: Migration[]): string | null {
  const hasBookkeeping =
    connection.rows(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'`).length > 0
  if (!hasBookkeeping) return null
  const done = new Set(connection.rows('SELECT hash FROM __drizzle_migrations').map((row) => String(row[0])))
  if (done.size === 0) return null
  const firstPending = migrations.find((m) => !done.has(m.hash))
  if (!firstPending) return null
  const target = `${file}.vor-${firstPending.tag}`
  if (fs.existsSync(target)) fs.renameSync(target, setAsideName(target))
  connection.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`)
  return target
}

// Der Name, unter dem eine vorgefundene Sicherung beiseitegelegt wird. Gibt es ihn schon (zwei
// Versuche in derselben Minute), wird hochgezählt statt überschrieben. Exportiert, weil das
// Wiederherstellen eine vorhandene `mietfuchs.sqlite.vor-restore` genauso beiseitelegt (#318).
export function setAsideName(target: string): string {
  const iso = fs.statSync(target).mtime.toISOString()
  const base = `${target}.vom-${iso.slice(0, 10)}-${iso.slice(11, 13)}${iso.slice(14, 16)}`
  let name = base
  for (let n = 2; fs.existsSync(name); n++) name = `${base}-${n}`
  return name
}

export type OpenedDatabase = {
  db: Database
  file: string
  // Wie viele Änderungen am Aufbau dieser Start nachgeholt hat. Beim ersten Start sind es alle,
  // danach in aller Regel keine.
  migrations: number
  // Die Sicherung, die dieser Start vor dem Nachholen angelegt hat (oder von einem früheren,
  // gescheiterten Versuch vorgefunden), sonst null. Eine frisch angelegte Datenbank bekommt
  // keine, und deshalb steht hier auch dann null, wenn `migrations` alle Schritte zählt: Die
  // Oberfläche erzählt davon (#154) und darf keine Datei nennen, die es nicht gibt.
  backup: string | null
  // Was zwar zu sagen, aber kein Grund zum Abbruch ist. Der Aufrufer gibt sie aus.
  warnings: string[]
  // Der einzige Weg zu einem Schreibvorgang, siehe die Begründung bei createLane. Mit `journal`
  // bildet der Vorgang eine Gruppe im Änderungsjournal (db/journal.ts), ohne wird nichts erfasst.
  write: <T>(work: (db: Database) => Promise<T>, journal?: JournalMeta) => Promise<T>
  // Die erfassten Tabellen mit Spalten und Fremdschlüsseln, für das Lesen des Verlaufs.
  journalSchema: JournalSchema
  // Die Zahl der angewendeten Migrationsschritte; eine Gruppe mit anderer Zahl ist nur lesbar (#318, Schritt 4).
  schemaSteps: number
  // Und der einzige zu einem Lesevorgang, aus demselben Grund: Auf der geteilten Verbindung
  // sähe ein Lesevorgang daneben den nicht festgeschriebenen Stand einer fremden Transaktion.
  read: <T>(work: (db: Database) => Promise<T>) => Promise<T>
  close: () => void
}

export type OpenOptions = {
  dataDir: string
  // Hineingereicht für den Test: ein wirklich gesperrter Ordner lässt sich unter Windows nicht
  // herstellen.
  canWrite?: (dir: string) => boolean
  // Aus dem Microsoft Store: dann rät die Meldung zu einer Datei aus einer neueren Version zum Update im Store
  fromStore?: boolean
} & NetworkOptions

export async function openDatabase(options: OpenOptions): Promise<OpenedDatabase> {
  const { dataDir, canWrite = writable, fromStore = false } = options
  const file = databaseFile(dataDir)

  // Schritt 5 zuerst, denn die Antwort hängt nur am Pfad, und sie gehört auch an jede Meldung,
  // die gleich folgen könnte: Ein Netzlaufwerk ist die wahrscheinlichste Erklärung dafür, dass
  // eine SQLite-Datei beschädigt ist. Wer nur „beschädigt“ liest, kopiert ein Backup an
  // dieselbe Stelle und steht bald wieder davor.
  const warnings: string[] = []
  // Die echte Plattform gibt der Aufrufer mit; in networkLocation selbst steht sie nur als
  // Voreinstellung, damit die Tests beide Zweige überall prüfen können.
  const network = networkLocation(file, {
    platform: options.platform ?? process.platform,
    mounts: options.mounts,
    realpath: options.realpath,
  })
  if (network) warnings.push(networkWarning(network))

  // Jede Meldung dieser Funktion nimmt die Hinweise mit. Der Typ steht ausdrücklich an der
  // Konstanten und nicht nur am Rumpf: Nur so weiß der Übersetzer, dass es hinter einem Aufruf
  // nicht weitergeht, und hält den folgenden Code für unerreichbar.
  // `explained` merkt sich die eigenen Meldungen, damit der äußere catch nur Fremdes einordnet (#603).
  const explained = new WeakSet<Error>()
  const fail: (text: string, cause?: unknown) => never = (text, cause) => {
    const error = new Error([text, ...warnings].join('\n'), cause === undefined ? undefined : { cause })
    explained.add(error)
    throw error
  }

  // Schritt 1: früh und verständlich scheitern, nicht erst beim ersten Speichern. Dieselbe
  // Frage stellt schon chooseDataDir in store.ts, und sie wird hier mit derselben Funktion
  // beantwortet.
  if (!canWrite(dataDir)) {
    fail(
      `In den Datenordner ${dataDir} lässt sich nicht schreiben. Dort legt Mietfuchs seine Daten ab, ` +
        `und ohne Schreibrecht kann es gar nicht erst anfangen. Bitte geben Sie den Ordner zum ` +
        `Schreiben frei oder wählen Sie mit der Umgebungsvariablen NKA_DATA_DIR einen anderen.`,
    )
  }
  fs.mkdirSync(dataDir, { recursive: true })

  const vorhanden = fs.existsSync(file)
  let connection: Connection
  try {
    connection = await connect(file)
  } catch (err) {
    // Eine Datei, die es gibt, die SQLite aber nicht öffnen kann, ist für den Vermieter
    // dasselbe wie eine beschädigte. Gibt es sie noch nicht, liegt es am Ordner.
    return fail(
      vorhanden
        ? (isLocked(messageOf(err)) ? locked(file, messageOf(err)) : damaged(file, messageOf(err)))
        : `Die Datenbank ${file} ließ sich nicht anlegen. Bitte prüfen Sie, ob der Ordner ` +
          `beschreibbar ist, oder wählen Sie mit NKA_DATA_DIR einen anderen. Technischer Befund: ${messageOf(err)}`,
      err,
    )
  }

  try {
    // Schritt 2: Fremdschlüssel gelten je Verbindung, und SQLite liefert sie abgeschaltet aus.
    // connect() schaltet sie ein; hier wird nachgesehen, dass es wirklich so ist. Eine
    // Voreinstellung einer Laufzeit kann sich ändern, und ohne diese Prüfung wäre die erste
    // Nachricht davon ein verwaister Datensatz in der Abrechnung eines Vermieters.
    const fk = connection.rows('PRAGMA foreign_keys')
    if (Number(fk[0]?.[0]) !== 1) {
      fail(
        'Die Datenbank hat die Prüfung der Verweise zwischen den Tabellen nicht eingeschaltet. ' +
          'Ohne sie könnten Ablesungen ohne Zähler oder Mietverhältnisse ohne Wohnung entstehen, ' +
          'die in keiner Abrechnung mehr auftauchen. Mietfuchs arbeitet deshalb nicht damit.',
      )
    }

    // Schritt 3: eine beschädigte Datei soll auffallen, bevor jemand darauf weiterarbeitet.
    // Bei einer schwer beschädigten Datei antwortet SQLite gar nicht, sondern bricht ab; beide
    // Ausgänge führen hier zur selben Meldung.
    let befund: string | null
    try {
      befund = integrityProblem(connection.rows('PRAGMA integrity_check'))
    } catch (err) {
      befund = messageOf(err)
    }
    if (befund !== null) fail(isLocked(befund) ? locked(file, befund) : damaged(file, befund))

    // Lässt sich in die Datei überhaupt schreiben? Erst danach hat es Sinn, über Migrationen
    // nachzudenken, und die Meldung soll vom Schreibschutz handeln und nicht von einem
    // Migrationsschritt, der daran gescheitert ist.
    const gesperrt = readonlyProblem(file, connection)
    if (gesperrt !== null) fail(gesperrt)

    // Schritt 4: eine Datei aus einer neueren Version wird erklärt, nicht migriert.
    const migrations = await loadMigrations()
    const problem = newerVersionProblem(file, unknownSteps(connection, migrations), fromStore)
    if (problem) fail(problem)

    // Vor einem Update eine Sicherung des bisherigen Stands (#92). Scheitert sie, wird nicht
    // migriert: Nichts anfassen, was man nicht zurückholen kann.
    let backup: string | null
    try {
      backup = backupBeforeMigrating(connection, file, migrations)
    } catch (err) {
      if (isLocked(messageOf(err))) return fail(locked(file, messageOf(err)), err)
      return fail(
        `Vor dem Update der Datenbank ${file} ließ sich keine Sicherung anlegen. Mietfuchs ändert ` +
          `die Datenbank deshalb nicht und arbeitet nicht damit; an Ihren Daten ist nichts ` +
          `verändert. Bitte prüfen Sie den freien Speicherplatz. Technischer Befund: ${messageOf(err)}`,
        err,
      )
    }

    let applied: number
    try {
      applied = applyMigrations(connection, migrations)
    } catch (err) {
      // Auch hier keine Meldung von SQLite unverändert weiterreichen. Ein Schreibschutz, der
      // die Prüfung oben überstanden hat (ein Netzlaufwerk, das die Rechte anders meldet, als
      // es sich verhält), zeigt sich spätestens hier.
      const text = messageOf(err)
      return fail(
        /readonly|read-only/i.test(text)
          ? readonly(file)
          : isLocked(text)
          ? locked(file, text)
          : `Der Aufbau der Datenbank ${file} ließ sich nicht herstellen. Mietfuchs arbeitet ` +
            `deshalb nicht damit; an Ihren Daten ist nichts verändert. Technischer Befund: ${text}`,
        err,
      )
    }
    // Das Änderungsjournal (#318): Trigger nach der Kette, mit den Spalten von heute, und
    // Aufräumen nach der Aufbewahrungsfrist. Beides gehört zum Öffnen, damit auch eine
    // wiederhergestellte oder eingespielte Datei sofort erfasst wird.
    const journalSchema = ensureJournal(connection)
    // Gelöschter Inhalt wird überschrieben, soweit das ohne zusätzliches Schreiben geht (FAST):
    // Das Journal hält gelöschte Personendaten zwölf Monate, danach sollen sie auch aus den Seiten
    // der Datei verschwinden. `ON` überschriebe auch freie Seiten und kostete bei jedem Löschen
    // zusätzliche Schreibvorgänge; FAST kostet nachgemessen nichts Spürbares (Durchsicht von PR #430, S3).
    // Vor dem Aufräumen gesetzt (Integrationsdurchsicht 0.13.0), sonst blieben gerade die Zeilen, die nach
    // der Frist fallen, in den Seiten der Datei lesbar.
    connection.exec('PRAGMA secure_delete = FAST')
    await pruneJournal(connection.db, new Date())
    const schemaSteps = Number(connection.rows('SELECT count(*) FROM __drizzle_migrations')[0]?.[0] ?? 0)
    const lane = createLane()
    // Wann der gelesene Bestand noch gilt (stockCache.ts, #651): Jeder eigene Schreibvorgang zählt
    // hoch, auch ein gescheiterter oder zurückgerollter (lieber einmal zu oft neu lesen), und
    // während er läuft, gilt gar nichts. `data_version` ändert sich, wenn eine andere Verbindung
    // festgeschrieben hat (ein Test mit `besideServer`, ein zweites Programm auf derselben Datei).
    // `total_changes()` zählt jede eigene Änderung dieser Verbindung, auch eine, die an `write`
    // vorbeiginge; das ist die Absicherung für eine Stelle, die sich nicht an die Regel hält.
    // **In einer offenen Transaktion gilt ebenfalls nichts**: Der Probelauf (dryRun.ts) liest darin
    // einen Stand, den er gleich zurückrollt, und `total_changes()` zählt beim Zurückrollen nicht
    // zurück; gemerkt, käme danach der verworfene Stand heraus.
    let writes = 0
    let writing = false
    const counted = async <T>(work: () => Promise<T>): Promise<T> => {
      writing = true
      try {
        return await work()
      } finally {
        writing = false
        writes++
      }
    }
    // Seit #651 zählt die Verbindung dazu je Tabelle die geänderten Zeilen (`ensureStockCounts`), damit nach einem
    // Schreiben nur die Sammlungen des Bestands neu gelesen werden, deren Tabellen sich geändert haben. Das gilt nur,
    // solange keine andere Verbindung geschrieben hat und der Aufbau der Datei derselbe ist wie beim Anlegen der Trigger
    // (`foreign`); sonst wird alles neu gelesen.
    ensureStockCounts(connection)
    const countedSchema = String(connection.rows('PRAGMA main.schema_version')[0]?.[0])
    registerStockMark(connection.db, {
      state: () => {
        if (writing || connection.inTransaction()) return null
        const [version, changes, schemaVersion] = connection.rows('SELECT (SELECT data_version FROM pragma_data_version), total_changes(), (SELECT schema_version FROM pragma_schema_version)')[0] ?? []
        const schema = String(schemaVersion)
        // Ein geänderter Aufbau macht die Zählung unzuverlässig (verlorene Trigger): dann nie mehr Teile übernehmen.
        const foreign = schema === countedSchema ? `${String(version)}:${schema}` : `ungezählt:${writes}:${String(version)}:${String(changes)}`
        return { key: `${writes}:${String(version)}:${String(changes)}:${schema}`, foreign }
      },
      counts: () => readStockCounts(connection),
      changedRows: (table, afterSeq, limit) => readChangedRows(connection, table, afterSeq, limit),
      rowLogSeq: () => readRowLogSeq(connection),
    })
    // Nach jedem gelungenen Schreibvorgang bekommen neu verknüpfte Belege ihre Nummer, und die eigenen Ordner passen zu
    // dem, was sich geändert hat (#802, serials.ts, folders.ts); im Verlauf beim selben Eintrag wie die Änderung.
    const numbered = async <T>(work: (db: Database) => Promise<T>): Promise<T> => {
      const result = await work(connection.db)
      await numberLinkedUploads(connection.db)
      await reconcileFolders(connection.db)
      return result
    }
    const journaled = async <T>(work: (db: Database) => Promise<T>, journal: JournalMeta): Promise<T> => {
      const group = await beginGroup(connection.db, journal, schemaSteps, new Date())
      try {
        return await numbered(work)
      } finally {
        await endGroup(connection.db, group)
      }
    }
    return {
      db: connection.db,
      file,
      migrations: applied,
      // Nur wenn wirklich etwas nachgeholt wurde; ohne ausstehenden Schritt gibt
      // backupBeforeMigrating ohnehin null zurück, das hier hält die Zusage aber an einer Stelle.
      backup: applied > 0 ? backup : null,
      warnings,
      write: (work, journal) => lane.write(() => counted(() => (journal ? journaled(work, journal) : numbered(work)))),
      journalSchema,
      schemaSteps,
      read: (work) => lane.read(() => work(connection.db)),
      close: connection.close,
    }
  } catch (err) {
    // Eine offene Verbindung zu einer Datei, mit der wir nicht arbeiten, hält unter Windows nur
    // deren Sperre, und genau die bräuchte, wer die Datei jetzt austauschen will.
    connection.close()
    // Sperrt ein zweites Mietfuchs die Datei erst nach der Prüfung (Journal, Aufräumen; #603, Durchsicht S1), käme
    // sonst die Meldung von SQLite roh an, bei Drizzle verpackt als „Failed query“ mit dem Grund in `cause`.
    if (err instanceof Error && !explained.has(err)) {
      const reason = causeChain(err).find(isLocked)
      if (reason !== undefined) fail(locked(file, reason), err)
    }
    throw err
  }
}

// Die Meldung eines geworfenen Fehlers. In einem catch ist er `unknown`: Wer wirft, bestimmt,
// was ankommt. Dieselbe Überlegung wie in index.ts, hier noch einmal, weil diese Datei vom
// Server nichts weiß. Ausgeführt auch von changeover.ts, damit im Ordner db/ nicht zwei
// Fassungen derselben drei Zeilen stehen.
// Die Meldungen eines Fehlers und seiner Ursachen, von außen nach innen.
function causeChain(err: unknown): string[] {
  const out: string[] = []
  for (let current: unknown = err; current instanceof Error && out.length < 10; current = current.cause) out.push(current.message)
  return out
}

export function messageOf(err: unknown): string {
  if (err !== null && typeof err === 'object' && 'message' in err && typeof err.message === 'string' && err.message) {
    return err.message
  }
  return String(err)
}
