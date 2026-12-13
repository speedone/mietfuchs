// Abrechnungen als PDF speichern im Programmfenster (#967). Die Brücke stellt das Fenster bereit (desktop/src/preload.cjs,
// desktop/src/pdfExport.js); im Browser fehlt sie, dann bleibt es beim Druckdialog und die Knöpfe erscheinen nicht. Hier
// steht, was ohne React entschieden wird: Dateinamen, Ablauf je Mieter, Texte. Die Seite (pages/Abrechnung.tsx) setzt nur
// die Auswahl des Drucks und wartet, bis sie gezeichnet ist.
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
//   <Jahr bzw. Zeitraum>_Nebenkosten_<Einheit>_<Mietername>.pdf
//   2025_Nebenkosten_WE01_Anna Müller.pdf
//
// Unter Windows, macOS und Linux unzulässige Zeichen (dazu `:` für den Finder und Steuerzeichen) werden „-“, „..“ wird
// „.“, Leerraum zusammengezogen, Punkt und Leerraum an den Enden fallen weg; der ganze Name höchstens 120 Zeichen.
const NAME_MAX = 120
const UNIT_MAX = 30
const MIDDLE = 'Nebenkosten'

export function safeFilePart(value: string, max = 60): string {
  const clean = (s: string) => s.replace(/^[\s.]+|[\s.]+$/g, '')
  const cleaned = clean(value.normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}/g, '.'))
  const cut = clean(cleaned.slice(0, max))
  return cut === '' ? '_' : cut
}

// Das Kalenderjahr als Jahr, ein abweichender Zeitraum über zwei Jahre als „2024-2025“, ein kürzerer mit beiden Tagen
export function pdfPeriodPart(period: { from: string; to: string; label: string }): string {
  if (/^\d{4}$/.test(period.label)) return period.label
  if (/^\d{4}\/\d{4}$/.test(period.label)) return period.label.replace('/', '-')
  return `${period.from}_bis_${period.to}`
}

export function pdfFileName(period: { from: string; to: string; label: string }, unitName: string, tenantName: string): string {
  const head = `${pdfPeriodPart(period)}_${MIDDLE}_${safeFilePart(unitName, UNIT_MAX)}_`
  const room = Math.max(1, NAME_MAX - head.length - '.pdf'.length)
  return `${head}${safeFilePart(tenantName, room)}.pdf`
}

// ---------- Ablauf ----------

export type PdfResult = { saved: number; skipped: number; total: number; cancelled: boolean }

export const pdfProgressText = (done: number, total: number): string => `${done} von ${total}`

const abrechnungen = (n: number) => (n === 1 ? '1 Abrechnung' : `${n} Abrechnungen`)

export function pdfDoneText(r: PdfResult): string {
  if (r.cancelled) return r.saved === 0 ? 'Abgebrochen: keine Abrechnung als PDF gespeichert.' : `Abgebrochen: ${r.saved} von ${abrechnungen(r.total)} als PDF gespeichert.`
  if (r.skipped > 0) return `${abrechnungen(r.saved)} als PDF gespeichert, ${r.skipped === 1 ? '1 vorhandene Datei' : `${r.skipped} vorhandene Dateien`} übersprungen.`
  return r.saved === 1 && r.total === 1 ? 'Abrechnung als PDF gespeichert.' : `${abrechnungen(r.saved)} als PDF gespeichert.`
}

/**
 * Der Lauf: Dialog im Fenster, dann je Mieter `show` (Auswahl des Drucks setzen und warten, bis gezeichnet ist) und
 * `write`. `null`, wenn der Dialog abgebrochen wurde. Ein Fehler beim Schreiben beendet den Lauf und wird mit dem Satz
 * des Fensters geworfen; aufgeräumt (`show(null)`, `end`) wird immer.
 */
export async function runPdfExport(options: {
  bridge: PdfBridge
  mode: PdfMode
  items: { id: string; name: string }[]
  show: (id: string | null) => Promise<void>
  onProgress: (done: number, total: number) => void
  cancelled: () => boolean
}): Promise<PdfResult | null> {
  const { bridge, mode, items, show, onProgress, cancelled } = options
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
        try {
          await bridge.write(begun.run, index)
        } catch (e) {
          throw new Error(remoteErrorText(e))
        }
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
 * jedes Bild darin (Logo, Briefpapier, Belegkopien, QR-Code); ein Bild, das nicht lädt, hält nicht auf.
 */
export async function waitForPrintRender(root: ParentNode, win: Window = window): Promise<void> {
  const frame = () => new Promise<void>((resolve) => { win.requestAnimationFrame(() => resolve()) })
  await frame()
  await frame()
  const fonts = (win.document as Document & { fonts?: { ready: Promise<unknown> } }).fonts
  if (fonts) await fonts.ready
  const images = Array.from(root.querySelectorAll('img'))
  await Promise.all(images.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => {}))))
}
