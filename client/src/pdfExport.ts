// Abrechnungen und Schreiben als PDF speichern im Programmfenster (#967, #1017). Die Brücke stellt das Fenster
// bereit (desktop/src/preload.cjs, desktop/src/pdfExport.js); im Browser fehlt sie, dann bleibt es beim Druckdialog und die
// Knöpfe erscheinen nicht. Hier steht, was ohne React entschieden wird: Dateinamen, Ablauf je Mieter, Texte. Die Seite Abrechnung setzt nur die
// Auswahl des Drucks und wartet, bis sie gezeichnet ist; die Schreiben gehen über `startPrint` (printJob.ts, `pdf`).
//
// Die Seite nennt dem Fenster nur Dateinamen, nie Pfade; Ordner bzw. Datei wählt der Nutzer im Dialog des Fensters, das
// die Namen noch einmal prüft und gleiche nummeriert.
import type { DesktopBridge } from './desktopNetwork'
import { remoteErrorText } from './desktopRemote'

export type PdfMode = 'folder' | 'file'
export type PdfBegin = { run: string; files: { name: string; skip: boolean }[] } | { cancelled: true }
export type PdfBridge = {
  begin: (request: { mode: PdfMode; names: string[] }) => Promise<PdfBegin>
  write: (run: string, index: number) => Promise<unknown>
  end: (run: string) => Promise<unknown>
}

export function pdfBridge(
  w: { mietfuchsDesktop?: DesktopBridge } | undefined = typeof window === 'undefined' ? undefined : window,
): PdfBridge | null {
  const pdf = w?.mietfuchsDesktop?.pdf
  return pdf && typeof pdf.begin === 'function' && typeof pdf.write === 'function' && typeof pdf.end === 'function' ? pdf : null
}

// ---------- Dateinamen ----------
//
//   <Jahr bzw. Zeitraum>_Betriebskosten_<Einheit>_<Mietername>.pdf
//   2025_Betriebskosten_WE01_Anna Müller.pdf
// (#1081: vorher „Nebenkosten“; der Name wird bei jedem Export neu vorgeschlagen, nichts davon ist eingefroren.)
//
// Unter Windows, macOS und Linux unzulässige Zeichen (dazu `:` für den Finder und Steuerzeichen) werden „-“, „..“ wird
// „.“, Leerraum zusammengezogen, Punkt und Leerraum an den Enden fallen weg; der ganze Name höchstens 120 Zeichen und,
// samt einer Nummer „ (12)“, die das Fenster bei gleichen Namen anhängt, höchstens 250 Byte in UTF-8 (die Grenze des
// Fensters, desktop/src/pdfExport.js; Linux und macOS erlauben 255 Byte je Name). Gekürzt wird nie mitten in einem
// Zeichen aus zwei UTF-16-Einheiten (Emoji).
const NAME_MAX = 120
const UNIT_MAX = 30
const MIDDLE = 'Betriebskosten'
const MIDDLE_HEATING = 'Heizkosten'
export const PDF_NAME_MAX_BYTES = 250
const NUMBER_ROOM = ' (12)'.length

const utf8 = (s: string) => new TextEncoder().encode(s).length

// Schneidet nach höchstens `max` UTF-16-Einheiten und `maxBytes` Byte ab, an einer Zeichengrenze
function cutWhole(value: string, max: number, maxBytes: number): string {
  let out = ''
  let bytes = 0
  for (const ch of value) {
    const size = utf8(ch)
    if (out.length + ch.length > max || bytes + size > maxBytes) break
    out += ch
    bytes += size
  }
  return out
}

export function safeFilePart(value: string, max = 60, maxBytes = Infinity): string {
  const clean = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '')
  const cleaned = clean(value.normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}/g, '.'))
  const cut = clean(cutWhole(cleaned, max, maxBytes))
  return cut === '' ? '_' : cut
}

// Das Kalenderjahr als Jahr, ein abweichender Zeitraum über zwei Jahre als „2024-2025“, ein kürzerer mit beiden Tagen
export function pdfPeriodPart(period: { from: string; to: string; label: string }): string {
  if (/^\d{4}$/.test(period.label)) return period.label
  if (/^\d{4}\/\d{4}$/.test(period.label)) return period.label.replace('/', '-')
  return `${period.from}_bis_${period.to}`
}

// `heating`: eine Heizkostenabrechnung (Weg d) heißt weiter Heizkosten (#1081).
export function pdfFileName(period: { from: string; to: string; label: string }, unitName: string, tenantName: string, heating = false): string {
  return letterPdfName({ when: pdfPeriodPart(period), what: heating ? MIDDLE_HEATING : MIDDLE, unit: unitName || '_', tenant: tenantName })
}

// Dasselbe Muster für die Schreiben (#1017): `2027-02_Mieterhöhung_WE01_Anna Müller.pdf` (Monat der neuen Miete),
// `2026-12-22_Kaution_WE01_Anna Müller.pdf` (Tag des Schreibens). Ohne Einheit entfällt ihr Teil.
export function letterPdfName({ when, what, unit, tenant }: { when: string; what: string; unit: string | undefined; tenant: string }): string {
  const head = `${when}_${what}_${unit?.trim() ? `${safeFilePart(unit, UNIT_MAX)}_` : ''}`
  const room = Math.max(1, NAME_MAX - head.length - '.pdf'.length)
  const roomBytes = Math.max(1, PDF_NAME_MAX_BYTES - utf8(head) - '.pdf'.length - NUMBER_ROOM)
  return `${head}${safeFilePart(tenant, room, roomBytes)}.pdf`
}

// Listen und Berichte (#1150): `2026-12-23_Kosten je Wohnung 2025_Lindenweg 12.pdf`, der Tag ist der des Drucks.
// Stehen auf dem Blatt nur Zahlen („alle 6“, „6 von 8“, `propertiesFact` in reportFilter.ts), sagt der Name „Objekte“ dazu.
export function listPdfName({ when, title, place }: { when: string; title: string; place: string }): string {
  const head = `${when}_${safeFilePart(title, 60)}`
  const where = place.trim().replace(/^alle \d+$/, 'Alle Objekte').replace(/^(\d+) von \d+$/, '$1 Objekte')
  if (!where) return `${head}.pdf`
  return `${head}_${safeFilePart(where, NAME_MAX - head.length - '_.pdf'.length, PDF_NAME_MAX_BYTES - utf8(head) - '_.pdf'.length - NUMBER_ROOM)}.pdf`
}

// ---------- Schutz des Blatts ----------

// Das Fenster druckt mit `printToPDF` immer die Seite, wie sie gerade ist. Verschwindet das Blatt, während geschrieben wird
// (Fenster geschlossen, Browser-Zurück), stünde sonst die Seite dahinter in der Datei, mit Namen und Beträgen der anderen
// Mieter (Durchsicht #1017, M1). Solange `write` läuft, gilt deshalb diese Regel: Gedruckt wird nur das markierte Blatt, und
// ohne eines gar nichts. Steht das Blatt mitten in der Seite (#1195: Steuerübersicht, Jahresplan, CO₂-Blatt), bleibt um es
// herum nur stehen, was es enthält. Die Regel hängt am Dokument, nicht am Fenster der App, und bleibt bis zum Ende von `write`.
const SHEET_MARK = 'data-pdf-sheet'
const GUARD_CSS = `@media print {
  html:not(:has([${SHEET_MARK}])) body > * { display: none !important; }
  body:has(> [${SHEET_MARK}]) > :not([${SHEET_MARK}]) { display: none !important; }
  body:not(:has(> [${SHEET_MARK}])) :not(:has([${SHEET_MARK}])):not([${SHEET_MARK}]):not([${SHEET_MARK}] *) { display: none !important; }
  body > [${SHEET_MARK}] { display: block !important; }
}`

async function writeGuarded(sheet: Element, write: () => Promise<unknown>): Promise<void> {
  const doc = typeof document === 'undefined' ? null : document
  const guard = doc?.createElement('style')
  if (doc && guard) {
    guard.dataset.pdfGuard = ''
    guard.textContent = GUARD_CSS
    doc.head.append(guard)
  }
  sheet.setAttribute(SHEET_MARK, '')
  try {
    await write()
  } finally {
    sheet.removeAttribute(SHEET_MARK)
    guard?.remove()
  }
}

// ---------- Ablauf ----------

export type PdfResult = { saved: number; skipped: number; total: number; cancelled: boolean }

// Wie die Meldungen nennen, was gespeichert wird
export type PdfNoun = { one: string; many: string; none: string }
export const SETTLEMENT_PDF: PdfNoun = { one: 'Abrechnung', many: 'Abrechnungen', none: 'keine Abrechnung' }
export const LETTER_PDF: PdfNoun = { one: 'Schreiben', many: 'Schreiben', none: 'kein Schreiben' }
export const LIST_PDF: PdfNoun = { one: 'Liste', many: 'Listen', none: 'keine Liste' }
export const REPORT_PDF: PdfNoun = { one: 'Bericht', many: 'Berichte', none: 'kein Bericht' }
// Steuerübersicht, Jahresplan und Formulare (#1195)
export const SHEET_PDF: PdfNoun = { one: 'Blatt', many: 'Blätter', none: 'kein Blatt' }

export type PdfProgressState = { done: number; total: number }
export const pdfProgressText = (done: number, total: number): string => `${done} von ${total}`

const counted = (n: number, noun: PdfNoun) => `${n} ${n === 1 ? noun.one : noun.many}`
const vorhandene = (n: number) => (n === 1 ? '1 vorhandene Datei' : `${n} vorhandene Dateien`)

/** Ein Fehler mitten im Lauf: der Satz des Fensters und was bis dahin gespeichert war */
export class PdfRunError extends Error {
  result: PdfResult
  constructor(message: string, result: PdfResult) {
    super(message)
    this.name = 'PdfRunError'
    this.result = result
  }
}

/** Der Satz zu einem Fehler; nach einem Fehler mitten im Lauf mit dem Teilergebnis */
export function pdfFailedText(e: unknown, noun: PdfNoun = SETTLEMENT_PDF): string {
  const text = e instanceof Error ? e.message : String(e)
  if (!(e instanceof PdfRunError)) return text
  const { saved, total } = e.result
  return saved === 0 ? `${text} Bis dahin ${noun.none} gespeichert.` : `${text} Bis dahin gespeichert: ${saved} von ${counted(total, noun)}.`
}

export function pdfDoneText(r: PdfResult, noun: PdfNoun = SETTLEMENT_PDF): string {
  if (r.cancelled) return r.saved === 0 ? `Abgebrochen: ${noun.none} als PDF gespeichert.` : `Abgebrochen: ${r.saved} von ${counted(r.total, noun)} als PDF gespeichert.`
  if (r.skipped > 0 && r.saved === 0) return `${noun.none.charAt(0).toUpperCase()}${noun.none.slice(1)} neu gespeichert, ${vorhandene(r.skipped)} übersprungen.`
  if (r.skipped > 0) return `${counted(r.saved, noun)} als PDF gespeichert, ${vorhandene(r.skipped)} übersprungen.`
  return r.saved === 1 && r.total === 1 ? `${noun.one} als PDF gespeichert.` : `${counted(r.saved, noun)} als PDF gespeichert.`
}

/**
 * Der Lauf: Dialog im Fenster, dann je Mieter `show` (Auswahl des Drucks setzen und warten, bis gezeichnet ist) und
 * `write`. `null`, wenn der Dialog abgebrochen wurde. Ein Fehler beim Schreiben beendet den Lauf und wird als
 * `PdfRunError` mit dem Satz des Fensters und dem Teilergebnis geworfen, ebenso, wenn das Blatt beim Schreiben verschwand
 * (`writeGuarded`): Die Datei zählt dann nicht als gespeichert. Aufgeräumt (`show(null)`, `end`) wird immer.
 */
export async function runPdfExport(options: {
  bridge: PdfBridge
  mode: PdfMode
  items: { id: string; name: string }[]
  show: (id: string | null) => Promise<void>
  // Das Blatt, das gerade gedruckt würde; `null`, wenn keines steht
  sheet: () => Element | null
  onProgress: (done: number, total: number) => void
  cancelled: () => boolean
}): Promise<PdfResult | null> {
  const { bridge, mode, items, show, sheet, onProgress, cancelled } = options
  let begun: PdfBegin
  try {
    begun = await bridge.begin({ mode, names: items.map((i) => i.name) })
  } catch (e) {
    throw new Error(remoteErrorText(e))
  }
  if ('cancelled' in begun) return null
  const total = items.length
  const result: PdfResult = { saved: 0, skipped: 0, total, cancelled: false }
  try {
    onProgress(0, total)
    for (const [index, item] of items.entries()) {
      if (cancelled()) {
        result.cancelled = true
        break
      }
      if (begun.files[index]?.skip) {
        result.skipped++
      } else {
        await show(item.id)
        // Inzwischen abgebrochen oder das Fenster geschlossen: Das Blatt kann schon weg sein, geschrieben würde die Seite.
        if (cancelled()) {
          result.cancelled = true
          break
        }
        const name = begun.files[index]?.name ?? item.name
        const run = begun.run
        const page = sheet()
        if (!page) throw new PdfRunError(`Die Datei „${name}“ wurde nicht gespeichert: Das Blatt ist nicht mehr geöffnet.`, { ...result })
        try {
          await writeGuarded(page, () => bridge.write(run, index))
        } catch (e) {
          throw new PdfRunError(remoteErrorText(e), { ...result })
        }
        if (!page.isConnected) throw new PdfRunError(`Die Datei „${name}“ ist unvollständig: Das Blatt wurde beim Speichern geschlossen. Löschen Sie die Datei und speichern Sie noch einmal.`, { ...result })
        result.saved++
      }
      onProgress(index + 1, total)
    }
  } finally {
    await show(null)
    await bridge.end(begun.run).catch(() => {})
  }
  return result
}

/**
 * Bis gezeichnet ist, was gedruckt würde: zwei Bilder des Browsers nach dem Setzen der Auswahl, dann die Schriften und
 * jedes Bild darin (Logo, Briefpapier, Belegkopien, QR-Code); ein Bild, das nicht lädt, hält nicht auf. Ist das Fenster
 * abgelegt oder verdeckt, zeichnet der Browser keine Bilder und `requestAnimationFrame` bleibt aus; dann geht es nach
 * `FRAME_FALLBACK_MS` weiter (Durchsicht #967; das Fenster schaltet das Drosseln während des Laufs ab, desktop/src/main.js).
 */
export const FRAME_FALLBACK_MS = 250

export async function waitForPrintRender(root: ParentNode, win: Window = window): Promise<void> {
  const frame = () => new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const id = win.requestAnimationFrame(() => {
      if (timer !== undefined) win.clearTimeout(timer)
      resolve()
    })
    timer = win.setTimeout(() => {
      win.cancelAnimationFrame(id)
      resolve()
    }, FRAME_FALLBACK_MS)
  })
  await frame()
  await frame()
  const fonts = (win.document as Document & { fonts?: { ready: Promise<unknown> } }).fonts
  if (fonts) await fonts.ready
  const images = Array.from(root.querySelectorAll('img'))
  await Promise.all(images.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => {}))))
}
