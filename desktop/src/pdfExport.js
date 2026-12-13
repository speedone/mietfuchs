// Abrechnungen als PDF speichern (#967), ohne Electron geprüft (desktop/test/pdfExport.test.js). main.js setzt es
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
const RESERVED = /^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)$/i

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
  if (RESERVED.test(name.split('.')[0] ?? '')) return 'Der Dateiname ist unter Windows reserviert.'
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
    title: 'Abrechnungen als PDF speichern',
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
