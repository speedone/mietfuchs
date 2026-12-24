// Abrechnungen und Schreiben als PDF speichern (#967, #1017), ohne Electron geprüft (desktop/test/pdfExport.test.js). main.js setzt es
// zusammen: Dialog, printToPDF und Schreiben.
//
// **Die Seite liefert nur Dateinamen, nie Pfade.** Geschrieben wird ausschließlich in den Ordner bzw. die Datei, die der
// Nutzer im Dialog des Hauptprozesses gewählt hat; ein Name, der ein Pfad sein könnte (Trenner, `..`, Laufwerk, absolut)
// oder unter Windows, macOS oder Linux kein gültiger Dateiname ist, wird abgelehnt, nicht umgeschrieben. Das Ersetzen
// unzulässiger Zeichen ist Sache der Seite (client/src/pdfExport.ts); hier wird nur geprüft. Gerechnet wird mit
// `path.win32` bzw. `path.posix` nach der hineingereichten Plattform.
import path from 'node:path'

// Wie in der Selbstprüfung (main.js): dasselbe Layout wie der Druck, mit Briefpapier (Hintergründe) und dem Papierformat
// samt Rändern aus `@page` der Seite
export const PDF_OPTIONS = Object.freeze({ pageSize: /** @type {const} */ ('A4'), printBackground: true, preferCSSPageSize: true })

// Höchstens so viele Dateien in einem Lauf und so lang ein Name (Zeichen bzw. Byte in UTF-8; Linux und macOS erlauben
// 255 Byte, Windows zusammen mit dem Ordner rund 260 Zeichen)
const MAX_FILES = 1000
const MAX_CHARS = 150
const MAX_BYTES = 250
const MAX_RUN_ID = 64

// Unter Windows verboten, und `:` auch unter macOS (Finder); dazu Steuerzeichen
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/
// Gerätenamen, auch mit einer Endung; Windows nimmt Leerzeichen am Ende des Stamms weg und kennt COM¹ bis COM³
const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[0-9¹²³]|LPT[0-9¹²³])$/i

/** @param {NodeJS.Platform} platform */
const pathFor = (platform) => (platform === 'win32' ? path.win32 : path.posix)

/**
 * Warum `name` kein zulässiger Name für ein PDF ist, oder null
 * @param {unknown} name
 * @param {NodeJS.Platform} platform
 * @returns {string | null}
 */
export function nameProblem(name, platform) {
  if (typeof name !== 'string' || name === '') return 'Ohne Dateinamen.'
  const p = pathFor(platform)
  if (name.includes('/') || name.includes('\\') || p.isAbsolute(name) || path.win32.isAbsolute(name) || path.posix.isAbsolute(name)) return 'Ein Dateiname ist kein Pfad.'
  if (name.includes('..')) return 'Der Dateiname enthält „..“.'
  if (FORBIDDEN.test(name)) return 'Der Dateiname enthält ein unzulässiges Zeichen.'
  if (!/\.pdf$/i.test(name) || name.length <= 4) return 'Der Dateiname endet nicht auf „.pdf“.'
  if (/^[\s.]|[\s.]$/.test(name)) return 'Der Dateiname beginnt oder endet mit Leerzeichen oder Punkt.'
  if (RESERVED.test((name.split('.')[0] ?? '').trimEnd())) return 'Der Dateiname ist unter Windows reserviert.'
  if (name.length > MAX_CHARS || Buffer.byteLength(name, 'utf8') > MAX_BYTES) return 'Der Dateiname ist zu lang.'
  if (p.basename(name) !== name) return 'Ein Dateiname ist kein Pfad.'
  return null
}

/**
 * Der Pfad von `name` im gewählten Ordner; wirft bei einem unzulässigen Namen oder einem Ordner, der kein absoluter Pfad
 * ist. Das Ergebnis liegt unmittelbar in `dir`.
 * @param {string} dir
 * @param {string} name
 * @param {NodeJS.Platform} platform
 */
export function targetIn(dir, name, platform) {
  const problem = nameProblem(name, platform)
  if (problem) throw new Error(problem)
  const p = pathFor(platform)
  if (typeof dir !== 'string' || !p.isAbsolute(dir)) throw new Error('Ohne gewählten Ordner.')
  const target = p.join(dir, name)
  if (p.relative(dir, target) !== name) throw new Error('Ein Dateiname ist kein Pfad.')
  return target
}

/**
 * Gleiche Namen bekommen eine Nummer („a (2).pdf“), unter Windows und macOS ohne Unterschied der Groß- und
 * Kleinschreibung (wie deren Dateisysteme in der Voreinstellung)
 * @param {string[]} names
 * @param {NodeJS.Platform} platform
 */
export function uniqueNames(names, platform) {
  const fold = platform === 'win32' || platform === 'darwin' ? (/** @type {string} */ s) => s.toLowerCase() : (/** @type {string} */ s) => s
  const taken = new Set(names.map(fold))
  const used = new Set()
  return names.map((name) => {
    if (!used.has(fold(name))) {
      used.add(fold(name))
      return name
    }
    const stem = name.replace(/\.pdf$/i, '')
    const ext = name.slice(stem.length)
    for (let n = 2; ; n++) {
      const candidate = `${stem} (${n})${ext}`
      if (!taken.has(fold(candidate)) && !used.has(fold(candidate))) {
        used.add(fold(candidate))
        return candidate
      }
    }
  })
}

/**
 * @typedef {{ name: string, path: string, exists: boolean }} PlannedFile
 * @typedef {PlannedFile & { skip: boolean, replace: boolean }} RunFile
 */

/**
 * Je Name das Ziel im Ordner und ob es dort schon eine Datei gibt
 * @param {string} dir
 * @param {string[]} names schon eindeutig (uniqueNames)
 * @param {NodeJS.Platform} platform
 * @param {(file: string) => boolean} exists
 * @returns {PlannedFile[]}
 */
export function planFiles(dir, names, platform, exists) {
  return names.map((name) => {
    const target = targetIn(dir, name, platform)
    return { name, path: target, exists: exists(target) }
  })
}

/**
 * Die eine Frage für den ganzen Lauf, wenn es Dateien schon gibt (sonst null): Optionen für `dialog.showMessageBox`
 * @param {PlannedFile[]} files
 */
export function conflictQuestion(files) {
  const existing = files.filter((f) => f.exists)
  if (existing.length === 0) return null
  const shown = existing.slice(0, 10).map((f) => `• ${f.name}`)
  if (existing.length > 10) shown.push(`und ${existing.length - 10} weitere`)
  return {
    type: /** @type {const} */ ('question'),
    title: 'Als PDF speichern',
    message: existing.length === 1 && files.length === 1
      ? `Die Datei „${existing[0]?.name}“ gibt es im Ordner schon.`
      : existing.length === 1
        ? `Die Datei „${existing[0]?.name}“ gibt es im Ordner schon. Was soll mit ihr geschehen?`
        : `${existing.length} der ${files.length} Dateien gibt es im Ordner schon. Was soll mit ihnen geschehen?`,
    detail: `${shown.join('\n')}\n\n„Ersetzen“ überschreibt sie, „Überspringen“ lässt sie unverändert und speichert nur die übrigen.`,
    buttons: ['Ersetzen', 'Überspringen', 'Abbrechen'],
    defaultId: 1,
    cancelId: 2,
    noLink: true,
  }
}

/**
 * Die Dateien des Laufs nach der Antwort auf conflictQuestion, oder null für „Abbrechen“
 * @param {number} response 0 ersetzen, 1 überspringen, 2 abbrechen
 * @param {PlannedFile[]} files
 * @returns {RunFile[] | null}
 */
export function conflictChoice(response, files) {
  if (response !== 0 && response !== 1) return null
  return files.map((f) => ({ ...f, skip: response === 1 && f.exists, replace: response === 0 && f.exists }))
}

/**
 * Das Ergebnis des Speichern-Dialogs: die gewählte Datei, ohne Endung mit „.pdf“, oder null
 * @param {{ canceled: boolean, filePath?: string }} result
 */
export function pdfPathOf(result) {
  if (result.canceled || typeof result.filePath !== 'string' || result.filePath === '') return null
  return /\.pdf$/i.test(result.filePath) ? result.filePath : `${result.filePath}.pdf`
}

/**
 * @typedef {{ step: 'begin', mode: 'folder' | 'file', names: string[] }
 *   | { step: 'write', run: string, index: number }
 *   | { step: 'end', run: string }} PdfRequest
 */

/**
 * Eine Anfrage der Seite über die Brücke, geprüft auf ihre Form (die Namen prüft `nameProblem` beim Planen). Wirft bei
 * allem anderen.
 * @param {unknown} value
 * @returns {PdfRequest}
 */
export function pdfRequest(value) {
  const v = /** @type {{ step?: unknown, mode?: unknown, names?: unknown, run?: unknown, index?: unknown }} */ (value && typeof value === 'object' ? value : {})
  const runId = (/** @type {unknown} */ r) => typeof r === 'string' && r.length > 0 && r.length <= MAX_RUN_ID
  if (v.step === 'begin') {
    const { mode, names } = v
    if ((mode === 'folder' || mode === 'file') && Array.isArray(names) && names.length > 0 && names.length <= MAX_FILES
      && names.every((n) => typeof n === 'string') && (mode === 'folder' || names.length === 1)) {
      return { step: 'begin', mode, names: /** @type {string[]} */ ([...names]) }
    }
  }
  if (v.step === 'write' && runId(v.run) && Number.isInteger(v.index) && /** @type {number} */ (v.index) >= 0) {
    return { step: 'write', run: /** @type {string} */ (v.run), index: /** @type {number} */ (v.index) }
  }
  if (v.step === 'end' && runId(v.run)) return { step: 'end', run: /** @type {string} */ (v.run) }
  throw new Error('Unbekannte Anfrage zum Speichern als PDF.')
}

/**
 * Warum eine vorhandene Datei nicht ersetzt wird, oder null. Ersetzt wird nur eine gewöhnliche Datei; durch einen Verweis
 * (Symlink) schriebe das Fenster an einen Ort, den der Nutzer nicht gewählt hat.
 * @param {{ isFile: () => boolean, isSymbolicLink: () => boolean } | null} stat aus `lstat`, null wenn nicht vorhanden
 * @param {string} name
 */
export function replaceProblem(stat, name) {
  if (!stat) return null
  if (stat.isSymbolicLink()) return `„${name}“ ist eine Verknüpfung und wird nicht ersetzt. Bitte einen anderen Ordner oder Namen wählen.`
  if (!stat.isFile()) return `„${name}“ ist keine gewöhnliche Datei und wird nicht ersetzt. Bitte einen anderen Ordner oder Namen wählen.`
  return null
}

/**
 * Wie die Datei geöffnet wird: neu nur, wenn sie nicht da ist (`wx`, folgt auch keinem Verweis); ersetzt ohne einem
 * Verweis zu folgen, wo das System `O_NOFOLLOW` kennt (nicht unter Windows, dort bleibt die Prüfung mit `lstat`)
 * @param {boolean} replace
 * @param {{ O_WRONLY: number, O_CREAT: number, O_TRUNC: number, O_NOFOLLOW?: number }} constants `fs.constants`
 * @returns {string | number}
 */
export function pdfWriteFlag(replace, constants) {
  if (!replace) return 'wx'
  if (typeof constants.O_NOFOLLOW !== 'number') return 'w'
  return constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW
}

/**
 * Die Läufe aller Fenster. Ein Lauf gehört dem Fenster, das ihn begonnen hat (`sender`, die Kennung seiner webContents);
 * jede Datei wird einmal geschrieben. Solange ein Fenster einen Lauf hat, ist sein Drosseln im Hintergrund aus
 * (`throttle(sender, false)`): abgelegt oder verdeckt zeichnet Chromium sonst nicht, und die Seite wartet vergeblich auf
 * das nächste Bild. Mit dem letzten Lauf des Fensters (Ende, Fehler, neu geladen, abgestürzt, geschlossen) wieder an.
 * @param {(sender: number, allowed: boolean) => void} throttle
 * @param {() => string} newId
 */
export function pdfRunRegistry(throttle, newId) {
  /** @type {Map<string, { sender: number, files: RunFile[], written: Set<number> }>} */
  const runs = new Map()
  const release = (/** @type {string} */ id) => {
    const run = runs.get(id)
    if (!run) return
    runs.delete(id)
    if (![...runs.values()].some((r) => r.sender === run.sender)) throttle(run.sender, true)
  }
  /** @param {string} id @param {number} sender */
  const own = (id, sender) => {
    const run = runs.get(id)
    if (!run || run.sender !== sender) throw new Error('Dieser Lauf ist beendet. Bitte erneut speichern.')
    return run
  }
  const dropSender = (/** @type {number} */ sender) => {
    for (const [id, run] of [...runs]) if (run.sender === sender) release(id)
  }
  return {
    /** @param {number} sender @param {RunFile[]} files */
    begin(sender, files) {
      // Ein neuer Lauf desselben Fensters ersetzt einen liegengebliebenen
      dropSender(sender)
      const id = newId()
      runs.set(id, { sender, files, written: new Set() })
      throttle(sender, false)
      return id
    },
    /** Die Datei Nummer `index`, einmal je Lauf @param {string} id @param {number} sender @param {number} index */
    file(id, sender, index) {
      const run = own(id, sender)
      const file = run.files[index]
      if (!file) throw new Error('Diese Datei gehört nicht zum Lauf.')
      if (run.written.has(index)) throw new Error(`Die Datei „${file.name}“ ist in diesem Lauf schon gespeichert.`)
      run.written.add(index)
      return file
    },
    /** Läuft er noch? @param {string} id @param {number} sender */
    active(id, sender) {
      return runs.get(id)?.sender === sender
    },
    /** @param {string} id @param {number} sender */
    end(id, sender) {
      own(id, sender)
      release(id)
    },
    /** @param {string} id */
    fail(id) {
      release(id)
    },
    dropSender,
    get size() {
      return runs.size
    },
  }
}

/**
 * Drucken und schreiben. Gedruckt wird, was das Fenster gerade zeigt: Lädt es in dieser Zeit neu, ist der Lauf beendet, und
 * die Bytes sind die der neuen Seite (#1235). Dann wird nichts geschrieben, und `lost` meldet es im Fenster, denn die Seite,
 * die auf eine Antwort wartet, gibt es nicht mehr.
 * @template T
 * @param {{
 *   runs: Pick<ReturnType<typeof pdfRunRegistry>, 'active'>, run: string, sender: number, name: string,
 *   print: () => Promise<T>, write: (pdf: T) => Promise<void>, lost: (message: string) => void,
 * }} step
 */
export async function savePrinted({ runs, run, sender, name, print, write, lost }) {
  /** @type {{ pdf: T } | { error: unknown }} */
  const printed = await print().then((pdf) => ({ pdf }), (error) => ({ error }))
  if (!runs.active(run, sender)) {
    const message = `Die Datei „${name}“ wurde nicht gespeichert: Die Seite wurde inzwischen neu geladen oder geschlossen. Bitte noch einmal speichern.`
    lost(message)
    throw new Error(message)
  }
  if ('error' in printed) throw printed.error
  await write(printed.pdf)
}
