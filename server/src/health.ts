// Betriebszustand für Container-Orchestratoren (GET /healthz).
//
// Mehr als „der Prozess läuft“: Die Anwendung muss ihren Datenbestand lesen und in den
// Datenordner schreiben können. Erkannt werden eine Datenbank, die nicht trägt (siehe unten),
// eine beschädigte db.json aus der Zeit davor und ein schreibgeschützter oder falsch
// berechtigter Datenordner. Ein nicht eingehängtes Volume erkennt die Prüfung nicht - Docker
// legt dann ein anonymes, beschreibbares an.
import fs from 'node:fs'
import path from 'node:path'
import type { DatabaseState } from '../../shared/types.ts'

type Check = { ok: boolean, detail: string }

// Ist eine vorgefundene db.json lesbar? Der Bestand liegt inzwischen in der Datenbank, diese
// Frage gilt also nur noch dem Weg dorthin: Eine unlesbare db.json ist ein Bestand, der beim
// Umstieg nicht übernommen werden kann. Ihr **Fehlen** ist dagegen der Normalfall, und zwar
// gleich zweimal: bei einer frischen Einrichtung, die nie eine hatte, und nach einem gelungenen
// Umstieg, der sie umbenannt hat.
function checkData(dataDir: string): Check {
  const file = path.join(dataDir, 'db.json')
  if (!fs.existsSync(file)) return { ok: true, detail: 'keine db.json (frische Einrichtung oder Umstieg gelaufen)' }
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'))
    return { ok: true, detail: 'db.json lesbar' }
  } catch (err) {
    return { ok: false, detail: `db.json nicht lesbar: ${err instanceof Error ? err.message : String(err)}` }
  }
}

// Ist der Belegordner beschreibbar? Geprüft mit einem echten Schreibversuch statt fs.access:
// Auf Netzwerk-Dateisystemen und bei fremdem Volume-Eigentümer meldet die Rechteprüfung
// regelmäßig etwas anderes als der Schreibvorgang.
function checkUploads(dataDir: string): Check {
  const uploads = path.join(dataDir, 'uploads')
  const probe = path.join(uploads, `.health-${process.pid}`)
  try {
    fs.mkdirSync(uploads, { recursive: true })
    fs.writeFileSync(probe, '')
    fs.unlinkSync(probe)
    return { ok: true, detail: 'uploads beschreibbar' }
  } catch (err) {
    return { ok: false, detail: `uploads nicht beschreibbar: ${err instanceof Error ? err.message : String(err)}` }
  }
}

function checkUploadsReadable(dataDir: string): Check {
  const uploads = path.join(dataDir, 'uploads')
  try {
    if (fs.existsSync(uploads)) fs.readdirSync(uploads)
    return { ok: true, detail: 'uploads lesbar (nur zum Ansehen)' }
  } catch (err) {
    return { ok: false, detail: `uploads nicht lesbar: ${err instanceof Error ? err.message : String(err)}` }
  }
}

// Was beim Start mit der Datenbank geschehen ist (#55). Der Bericht nennt es aus zwei Gründen.
// Erstens sehen es die Prüfläufe von außen: Sie laufen auf jeder Programmdatei und in den
// Containern von 22 Distributionen, und nur dort zeigt sich, ob das eingebaute SQLite überall
// trägt. Zweitens liest die Oberfläche daraus, was beim Umstieg der Daten geschehen ist - beim
// Start aus einem Linux-Paket gibt es keine Konsole, auf der die Meldung sonst stünde.
//
// Der Typ steht in shared/types.ts, weil beide Seiten dasselbe brauchen.
export type { DatabaseState }

// ---------- Trägt die Datenbank den Bestand? ----------
//
// Die Frage hat zwei Leser, und beide müssen dieselbe Antwort bekommen: der Zustandsbericht und
// die Datenrouten in index.ts. Deshalb steht sie hier einmal und liefert gleich den Grund mit,
// denn der Nutzer soll im Browser lesen, was los ist, und nicht nur ein „geht gerade nicht“.

// **Der Grund steht in der Meldung selbst** (`database.detail`, etwa „stammt aus einer neueren Mietfuchs-Version“) und
// nicht nur auf der Konsole: Die sieht niemand, der Mietfuchs aus dem Store, dem Startmenü oder dem Programmfenster
// startet. Zuvor verwies der Satz auf „die Meldung beim Start und das Cockpit“, und beide zeigten ihn dort nicht.
const NO_CONNECTION =
  'Mietfuchs hat keine Verbindung zu seiner Datenbank, deshalb lässt sich gerade nichts lesen ' +
  'oder speichern.'
export const NO_DATABASE = `${NO_CONNECTION} An Ihren Daten ist nichts verändert.`

// Nach einem angefangenen Update (#1523) oder Einspielen (#1533) stimmt „nichts verändert“ nicht; der Grund sagt dann, was gilt.
export const noDatabase = (detail: string, unfinished = false): string =>
  `${unfinished ? NO_CONNECTION : NO_DATABASE} Der Grund: ${detail}`

// **Der gescheiterte Umstieg sperrt, statt eine leere Datenbank auszugeben.** Das ist die
// Umkehrung der Regel, die galt, solange die Routen aus der db.json lasen: Damals war
// Weitermachen besser als Blockieren. Jetzt wäre die Antwort einer leeren Datenbank keine
// Auskunft über einen leeren Bestand, sondern eine falsche über einen vorhandenen. Schlimmer
// noch: Was der Vermieter in das leere Haus hineinschriebe, stünde danach als zweiter Bestand
// da, und seine db.json wäre für immer abgehängt, denn der nächste Umstieg unterbleibt, sobald
// in der Datenbank etwas steht. Von den beiden Zusagen aus changeover.ts gewinnt hier also die
// zweite: nie Daten verlieren, notfalls auf Kosten des Weiterarbeitens.
export const CHANGEOVER_PENDING =
  'Ihre Daten sind noch nicht in die Datenbank übernommen worden, deshalb zeigt Mietfuchs sie ' +
  'gerade nicht an. Woran es lag, steht im Cockpit und in der Datei umstieg-protokoll.txt im ' +
  'Datenordner. An Ihren Daten ist nichts verändert: Sie stehen unverändert in der Datei ' +
  'db.json, und beim nächsten Start wird es erneut versucht.'

// Unterblieben, weil in der Datenbank nur Einstellungen standen (#89): Dann ist die db.json der
// ganze Bestand, und aus demselben Grund wie oben wird gesperrt, bis sie übernommen ist.
export const CHANGEOVER_NOT_TAKEN =
  'Ihre Daten aus der Datei db.json sind noch nicht übernommen, deshalb zeigt Mietfuchs sie gerade ' +
  'nicht an; sonst entstünde neben ihnen ein zweiter, leerer Bestand. So übernehmen Sie sie: Packen ' +
  'Sie die Datei db.json in ein ZIP-Archiv und spielen Sie es unter Einstellungen im Reiter „Daten & Sicherung“ ' +
  'mit „⬆ Backup einspielen …“ ein.'

// Der Grund, oder `null`, wenn die Datenbank den Bestand trägt.
export function databaseUnavailable(database: DatabaseState): string | null {
  if (!database.open) return noDatabase(database.detail, database.updateUnfinished || database.restoreUnfinished)
  if (database.changeover.state === 'failed') return CHANGEOVER_PENDING
  if (database.changeover.state === 'stale' && database.changeover.pending) return CHANGEOVER_NOT_TAKEN
  return null
}

// Dasselbe als Eintrag für den Bericht. **Die Begründung darf nicht das Gegenteil sagen:**
// `detail` lautet bei offener Datei „geöffnet“, und genau dann ist der gescheiterte Umstieg der
// Grund. Stünde dort „geöffnet“, meldete der Bericht eine fehlgeschlagene Prüfung und nennte als
// Begründung, dass alles in Ordnung sei. Ließ sich die Datei gar nicht erst öffnen, trägt
// `detail` den Grund bereits (etwa „ist beschädigt“), und dann bleibt er stehen.
function checkDatabase(database: DatabaseState): Check {
  if (databaseUnavailable(database) === null) return { ok: true, detail: database.detail }
  if (!database.open) return { ok: false, detail: database.detail }
  if (database.changeover.pending) return { ok: false, detail: `${database.detail}, aber die Daten aus der db.json sind noch nicht übernommen` }
  return { ok: false, detail: `${database.detail}, aber der Umstieg der Daten ist nicht gelungen` }
}

// `readOnly`: ein umgezogener Ordner (#517), der nur noch gelesen wird. Dort keine Schreibprobe, nur ob sich die Belege
// lesen lassen (Durchsicht Daten K7).
export function healthReport({ dataDir, version, database, readOnly = false }: { dataDir: string, version: string, database?: DatabaseState, readOnly?: boolean }) {
  // **Die Datenbank zählt jetzt mit**, und das ist die angekündigte Umkehrung. Solange die
  // fachlichen Daten in der db.json lagen, arbeitete Mietfuchs ohne die Datenbank weiter, und
  // ein Fehler dort durfte keinen Container in eine Neustart-Schleife schicken. Seit die Routen
  // aus ihr lesen, ist ein Start ohne sie ein Start ohne Daten: Wer den Bericht abfragt, soll
  // genau das erfahren und nicht ein „ok“, hinter dem nichts steht.
  //
  // Gefragt wird nach demselben Grund, den auch die Routen nennen. Ein Bericht, der „ok“ sagt,
  // während jede Datenroute mit 503 antwortet, wäre die unbrauchbarste Auskunft von beiden.
  //
  // Ein Bericht **ohne** Angabe zur Datenbank bleibt in Ordnung: Den liefert nur, wer
  // `healthReport` ohne sie aufruft, und das tun die Tests von health.ts selbst.
  // **Die db.json zählt nur mit, solange die Datenbank den Bestand nicht trägt.** Sie ist seit
  // dem Umstieg der Weg dorthin und nicht mehr die Ablage: Ist er gelaufen, kann eine
  // danebenliegende Datei von Hand hereinkopiert worden sein, und ihr Inhalt geht Mietfuchs
  // nichts mehr an. Bestimmte sie weiterhin den Status, schickte eine fremde kaputte Datei einen
  // Container in die Neustart-Schleife, obwohl jede Route einwandfrei arbeitet. Umgekehrt zählt
  // sie sehr wohl, solange der Bestand noch in ihr steht: Dann ist eine unlesbare Datei genau
  // das Problem, das den Umstieg verhindert.
  const traegtDenBestand = database !== undefined && databaseUnavailable(database) === null
  const checks = {
    data: traegtDenBestand
      ? { ok: true, detail: 'die Datenbank trägt den Bestand' }
      : checkData(dataDir),
    uploads: readOnly ? checkUploadsReadable(dataDir) : checkUploads(dataDir),
    ...(database ? { database: checkDatabase(database) } : {}),
  }
  const status = Object.values(checks).every((c) => c.ok) ? 'ok' : 'error'
  // `app` ist die Erkennungsmarke: Beim Start auf einem belegten Port fragt Mietfuchs hier
  // nach, ob dort schon Mietfuchs antwortet, und öffnet dann nur die Oberfläche (#45).
  //
  // `database` steht zusätzlich weiterhin neben `checks`, denn dort hängt mehr daran als ein
  // Ja oder Nein: die Zahl der nachgeholten Migrationen und die Meldung über den Umstieg, die
  // die Oberfläche anzeigt.
  return { app: 'mietfuchs', status, version, checks, database }
}
