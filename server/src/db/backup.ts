// Backup und Wiederherstellen, soweit sie die Datenbank betreffen (#55, Aufgabe 7a).
//
// **Warum das vor dem Umstellen der Routen kommt.** Heute packt das Backup die db.json und die
// Belege, und das Wiederherstellen ersetzt die db.json. Die Datenbank kommt in beidem nicht vor,
// und ein zweiter Umstieg holt das auch nicht nach, denn er unterbleibt, sobald in der Datenbank
// etwas steht. Sobald die Routen aus ihr lesen, spielt also jemand ein Backup ein, sieht eine
// Bestätigung und arbeitet danach mit den alten Daten weiter. Er glaubt, sein Backup sei zurück,
// und es ist nicht so. Für eine Funktion, die es gerade für den Ernstfall gibt, ist das der
// schlimmste Fehler, den sie haben kann.
//
// ---------- Zwei Zusagen ----------
//
//   1. **Das Archiv enthält einen in sich stimmigen Stand.** Deshalb `VACUUM INTO` und keine
//      Dateikopie, siehe unten.
//   2. **Geprüft wird, bevor irgendetwas ersetzt wird.** Dieselbe Bauart wie bei der db.json
//      (#59) und beim Umstieg: Eine beschädigte oder neuere Datenbank darf nie an ihrem Platz
//      landen, denn dort bemerkt sie erst der nächste Start, und dann liegt die alte Datei
//      nicht mehr da.

import fs from 'node:fs'
import { sql } from 'drizzle-orm'
import { APP_VERSION } from '../version.ts'
import { NAMED_FILES } from '../folderFiles.ts'
import { applyMigrations, connect, loadMigrations } from './client.ts'
import { crossPropertyViolations, orphanPeriodKeys } from './repository.ts'
import { parkingOverlaps, parkingWithoutRent } from './parkingUnits.ts'
import { roomViolations } from './rooms.ts'
import { heatingPlantViolations, straightenHeatingPlants } from './heating.ts'
import { clearJournal } from './journal.ts'
import { SERIAL_STEP, shiftSerials } from './serials.ts'
import { germanDate, integrityProblem, messageOf, unknownSteps, type OpenedDatabase } from './open.ts'

// Die Namen im Archiv. Die Datenbank heißt darin wie im Datenordner, damit jemand, der das ZIP
// öffnet, ohne Erklärung versteht, was er vor sich hat.
export const ARCHIVE_DB_NAME = 'mietfuchs.sqlite'
export const ARCHIVE_INFO_NAME = 'mietfuchs-backup.json'

// Die Sicherheitskopie beim Wiederherstellen, wie `db.json.vor-restore` daneben.
export const DB_BEFORE_RESTORE = 'mietfuchs.sqlite.vor-restore'

// ---------- Der Schnappschuss fürs Archiv ----------

// **`VACUUM INTO` und keine Dateikopie.** Der Server hält die Datei die ganze Laufzeit offen.
// Sie einfach zu kopieren liefert im schlechtesten Fall einen Stand, den es nie gab: eine halb
// geschriebene Seite, oder eine Hauptdatei ohne die Beidatei, in der die jüngsten Änderungen
// stehen. `VACUUM INTO` schreibt stattdessen einen in sich stimmigen Stand in eine neue Datei,
// ohne den Betrieb anzuhalten, und die Datei steht für sich: keine Beidateien, die Buchführung
// über den Aufbau ist mit drin. Beides ist nachgemessen und hat einen Test.
//
// Der Vorgang läuft durch die Schlange (`opened.write`). Er schreibt zwar nur in eine fremde
// Datei, aber VACUUM verträgt sich nicht mit einer offenen Transaktion, und die Schlange ist
// genau die Stelle, an der im Server keine läuft.
export async function writeDatabaseSnapshot(opened: OpenedDatabase, target: string): Promise<void> {
  // Ein Rest eines früheren Versuchs. `VACUUM INTO` verlangt, dass die Datei noch nicht da ist,
  // und bricht sonst ab.
  fs.rmSync(target, { force: true })
  await opened.write((db) => db.run(sql`VACUUM INTO ${target}`))
}

// **Ohne Verlauf, solange der Vermieter ihn nicht ausdrücklich mitsichert** (#318). Ein Backup wird
// weitergegeben (Steuerberater, neuer Rechner, Cloud-Ordner), und das Änderungsjournal trägt bis zu
// zwölf Monate lang auch gelöschte Mietverhältnisse samt Namen, Anschrift und IBAN. Geleert wird im
// Schnappschuss, nie in der laufenden Datei; das abschließende VACUUM gibt den Platz frei, damit die
// Daten auch nicht mehr in freien Seiten der Datei stehen.
export async function stripJournal(file: string): Promise<void> {
  const connection = await connect(file)
  try {
    clearJournal(connection)
    connection.exec('VACUUM')
  } finally {
    connection.close()
  }
}

// ---------- Die Angabe, woher das Archiv stammt ----------

// Ohne sie lässt sich später nicht sagen, ob ein unbekanntes Feld aus einer neueren Fassung
// stammt oder Müll ist; mit ihr wird aus einem stillen Verlust eine klare Meldung. Sie ist eine
// **Auskunft und keine Prüfung**: Ein Archiv ohne sie ist eines aus einer älteren Version, und
// genau die liegen bei den heutigen Nutzern.
// `missing` (#1294): Dateien, die im Archiv fehlen, weil sie im Datenordner fehlten oder nicht zu lesen waren, als Zahl und
// die ersten Namen: Beim Einspielen wird diese Datei nur bis zu einer Größe gelesen, darüber fiele die Meldung ganz aus.
export type ArchiveMissing = { count: number, names: string[] }
export function archiveInfoText(at: Date, labels: readonly string[] = []): string {
  const missing: ArchiveMissing = { count: labels.length, names: labels.slice(0, NAMED_FILES).map((n) => n.slice(0, 255)) }
  return `${JSON.stringify({ app: 'mietfuchs', version: APP_VERSION, createdAt: at.toISOString(), ...(labels.length > 0 ? { missing } : {}) }, null, 2)}\n`
}

export function missingFilesOf(raw: unknown): ArchiveMissing | null {
  const missing: unknown = raw !== null && typeof raw === 'object' ? Reflect.get(raw, 'missing') : null
  if (missing === null || typeof missing !== 'object') return null
  const list: unknown = Reflect.get(missing, 'names')
  const names = Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string' && n !== '').slice(0, NAMED_FILES).map((n) => n.slice(0, 255)) : []
  const count: unknown = Reflect.get(missing, 'count')
  return names.length === 0 ? null : { count: typeof count === 'number' && Number.isSafeInteger(count) ? Math.max(count, names.length) : names.length, names }
}

// Woher das Archiv stammt, in Worten für eine Meldung. Nimmt beliebige Werte entgegen, denn der
// Inhalt kommt aus einer hochgeladenen Datei: Verengt wird mit `typeof`, wie im Validator.
export function originText(raw: unknown): string {
  if (raw === null || typeof raw !== 'object') return 'unbekannter Herkunft'
  const version: unknown = Reflect.get(raw, 'version')
  const created: unknown = Reflect.get(raw, 'createdAt')
  if (typeof version !== 'string' || version === '') return 'unbekannter Herkunft'
  const millis = typeof created === 'string' ? Date.parse(created) : Number.NaN
  const wann = Number.isFinite(millis) ? ` vom ${germanDate(millis)}` : ''
  return `Mietfuchs ${version}${wann}`
}

// ---------- Die Prüfung vor dem Austausch ----------

// Ist die Datenbank aus einem Archiv brauchbar? `null` heißt ja, sonst steht hier die Meldung
// für den Nutzer.
//
// Gefragt wird dasselbe wie beim Start (db/open.ts), nur mit anderer Empfehlung am Ende: Dort
// geht es um die eigene Arbeitsdatei, hier um ein Archiv, das mit der neueren Fassung
// eingespielt gehört. Die Fremdschlüssel bleiben hier außen vor, denn sie hängen an der
// Verbindung und nicht an der Datei; sie schaltet `connect` beim nächsten Öffnen ein.
// Woher die Datei kommt, bestimmt die Worte der Meldung: ein hochgeladenes Backup oder eine
// Sicherung aus dem Datenordner (#318: wöchentlich, vor dem Update, vor dem Einspielen; `priorVersion`). Als Parameter und nicht als Textersetzung beim
// Aufrufer, damit eine neue Meldung nicht still „Archiv“ zu einer Vorversion sagt (Durchsicht S3);
// ein Wächter in prior-versions.test.ts liest dafür den Rumpf unten.
// Beim Umzug ins Programmfenster (#517, `move`) ist es die Kopie des alten Datenordners.
// Die Marken der Schritte, die in der Datei schon gelaufen sind (leer ohne Buchführung, etwa vor der Datenbank).
function appliedSteps(connection: Awaited<ReturnType<typeof connect>>): Set<string> {
  const kept = connection.rows("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'").length > 0
  return new Set(kept ? connection.rows('SELECT hash FROM __drizzle_migrations').map((row) => String(row[0])) : [])
}

export type DatabaseSource = 'archive' | 'priorVersion' | 'move'
const SOURCE_WORDS: Record<DatabaseSource, { inThis: string, another: string, newer: string }> = {
  archive: { inThis: 'in diesem Archiv', another: 'ein anderes Backup', newer: 'Bitte spielen Sie dieses Backup mit der neueren Fassung von Mietfuchs ein.' },
  priorVersion: { inThis: 'in dieser Sicherung', another: 'eine andere Sicherung', newer: 'Bitte spielen Sie diese Sicherung mit der neueren Fassung von Mietfuchs ein.' },
  move: { inThis: 'im alten Datenordner', another: 'ein Backup aus dem alten Mietfuchs', newer: 'Bitte aktualisieren Sie zuerst dieses Mietfuchs und übernehmen Sie die Daten danach.' },
}

// `serialFloor`: die nächste freie Belegnummer der Installation vor dem Einspielen (`serialFloor` in serials.ts). Bringt
// erst diese Prüfung das Archiv über den Schritt 0124 (ein Stand von vor 0.22), rücken seine Nummern danach um
// `serialFloor - 1` (Integrationsdurchsicht 0.22): Sonst vergäbe der Datenschritt Nummern, die die Installation schon
// vergeben hatte. Das gilt für Backup, Vorversion und Umzug (auch mit eigenem Bestand); ohne Angabe (Vorschau) rückt nichts.
export async function archiveDatabaseProblem(file: string, source: DatabaseSource = 'archive', serialFloor = 1): Promise<string | null> {
  const w = SOURCE_WORDS[source]
  const damaged = (befund: string): string =>
    `Die Datenbank ${w.inThis} ist beschädigt, deshalb wurde nichts davon übernommen. Ihre ` +
    `bisherigen Daten sind unverändert. Bitte nehmen Sie ${w.another}. ` +
    `Technischer Befund: ${befund}`
  let connection
  try {
    connection = await connect(file)
  } catch (err) {
    return damaged(messageOf(err))
  }
  try {
    // Eine schwer beschädigte Datei antwortet nicht, sondern bricht ab; beide Ausgänge führen
    // zur selben Meldung.
    let befund: string | null
    try {
      befund = integrityProblem(connection.rows('PRAGMA integrity_check'))
    } catch (err) {
      befund = messageOf(err)
    }
    if (befund !== null) return damaged(befund)

    const fremd = unknownSteps(connection, await loadMigrations())
    if (fremd) {
      return (
        `Die Datenbank ${w.inThis} stammt aus einer neueren Mietfuchs-Version. Sie enthält ` +
        `${fremd.count === 1 ? 'eine Änderung' : `${fremd.count} Änderungen`} am Aufbau, die diese ` +
        `Version (${APP_VERSION}) nicht kennt, die jüngste vom ${germanDate(fremd.newestMillis)}. ` +
        `Deshalb wurde nichts übernommen; Ihre bisherigen Daten sind unverändert. ${w.newer}`
      )
    }

    // Die Datei auf den heutigen Stand heben, bevor sie ersetzt (#92). Sie ist eine Zwischenkopie
    // und wird gleich die Arbeitsdatei; ein Archiv von vor den Objekten bekommt so hier schon
    // sein Objekt 1, und die Prüfung darunter hat einen Aufbau, den sie fragen kann. Scheitert
    // das, ist an den bisherigen Daten nichts geschehen.
    try {
      const migrations = await loadMigrations()
      const serialStep = migrations.find((m) => m.tag === SERIAL_STEP)
      const numbersNow = serialStep !== undefined && !appliedSteps(connection).has(serialStep.hash)
      applyMigrations(connection, migrations)
      if (numbersNow) await shiftSerials(connection.db, serialFloor - 1)
    } catch (err) {
      return (
        `Die Datenbank ${w.inThis} ließ sich nicht auf den Stand dieser Version bringen, ` +
        `deshalb wurde nichts davon übernommen. Ihre bisherigen Daten sind unverändert. ` +
        `Technischer Befund: ${messageOf(err)}`
      )
    }
    // Ein Verweis über die Grenze eines Objekts ginge in keiner Abrechnung auf. Über die
    // Oberfläche entsteht er nicht; in einem Archiv kann er stehen, etwa von Hand bearbeitet.
    // Die Befunde zu Zimmern einer Wohnung (#573) gehören dazu, liegen aber meist in einem Objekt; die Einleitung nennt
    // deshalb, was wirklich vorliegt (Gesamtdurchsicht D1).
    const kreuz = await crossPropertyViolations(connection.db)
    if (kreuz.length > 0) {
      const rooms = new Set(await roomViolations(connection.db))
      const [twice, unpaid] = [await parkingOverlaps(connection.db), await parkingWithoutRent(connection.db)]
      const parking = new Set([...twice, ...unpaid])
      const what = [
        ...(kreuz.some((x) => !rooms.has(x) && !parking.has(x)) ? ['Verweise zwischen verschiedenen Objekten'] : []),
        ...(rooms.size > 0 ? ['Angaben zu Zimmern einer Wohnung'] : []),
      ].join(' und ')
      // Ein doppelt vergebener oder ohne Miete zugeordneter Stellplatz (#1313) stört keine Abrechnung, nur Belegung und Leerstand
      const found = [...(what ? [`${what}, die in keiner Abrechnung aufgingen`] : []), ...(twice.length > 0 ? ['doppelt vergebene Stellplätze'] : []), ...(unpaid.length > 0 ? ['zugeordnete Stellplätze ohne Miete'] : [])].join(', und ')
      return (
        `Die Datenbank ${w.inThis} enthält ${found}, deshalb wurde nichts davon übernommen. Ihre bisherigen Daten ` +
        `sind unverändert. ${kreuz.slice(0, 3).join(' ')}`
      )
    }
    // Ein Zeitraumschlüssel, den es für sein Objekt nicht gibt (#208): Was darunter steht, erschiene
    // in keiner Abrechnung. Über die Oberfläche entsteht das nicht; in einem Archiv kann es stehen.
    const waisen = await orphanPeriodKeys(connection.db)
    if (waisen.length > 0) {
      return (
        `Die Datenbank ${w.inThis} enthält Angaben unter Abrechnungszeiträumen, die es für ihr ` +
        `Objekt nicht gibt, deshalb wurde nichts davon übernommen. Ihre bisherigen Daten sind ` +
        `unverändert. ${waisen.slice(0, 3).join(' ')}`
      )
    }
    // Die Heizanlagen (Heizung PR 4): Verweise über Objektgrenzen, überlappende Anlagen und
    // Heizperioden ohne Zeitraum. Dieselbe Haltung wie bei den Verweisen darüber.
    // Ein Verweis auf eine ersetzte Anlage, die es nicht mehr gibt, wird geradegerückt (Durchsicht von
    // #238, C2); die Nachfolgerin gilt dann als Anlage ohne Vorgängerin.
    const geradegerueckt = await straightenHeatingPlants(connection.db)
    if (geradegerueckt.length > 0) {
      console.warn(`${geradegerueckt.map((n) => `„${n}“`).join(', ')} verwies auf eine Heizanlage, die es ${w.inThis} nicht mehr gibt (Vorgängerin oder Gebäude); der Verweis wurde entfernt.`)
    }
    const heizung = await heatingPlantViolations(connection.db)
    if (heizung.length > 0) {
      return (
        `Die Datenbank ${w.inThis} enthält Angaben zur Heizanlage, die in keiner Abrechnung ` +
        `aufgingen, deshalb wurde nichts davon übernommen. Ihre bisherigen Daten sind unverändert. ` +
        `${heizung.slice(0, 3).join(' ')}`
      )
    }
    return null
  } finally {
    // Eine offene Verbindung zu einer Datei, die gleich bewegt wird, hält unter Windows nur
    // deren Sperre. Dieselbe Überlegung wie beim Öffnen und beim Umstieg.
    connection.close()
  }
}

// ---------- Ende der Prüfung ----------
