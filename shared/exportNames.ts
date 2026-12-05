// Namen im Export (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 7.2):
//
//   JJJJ-MM-TT Art - Bezug - Titel[ - Betrag] [Nummer].endung
//   2025-01-14 Rechnung - Haus - Stadtwerke Wasser 2025 - 412,30 € [0142].pdf
//
// Windows-sichere Zeichen, der ganze Pfad unter 200 Zeichen (gekürzt wird der Titel, nie Datum, Nummer oder Endung);
// die Nummer macht jeden Namen eindeutig. Die Datei selbst bleibt unverändert, in der App heißt sie weiter nach Titel.
import { DOCUMENT_KIND_LABELS, formatSerial } from './documents.ts'
import type { ArchiveEntry } from './archiveTree.ts'

export const EXPORT_PATH_MAX = 199

// Verbotene Zeichen unter Windows und Steuerzeichen werden Leerzeichen; Punkt und Leerraum am Ende fallen weg.
export function safeSegment(value: string): string {
  const cleaned = value.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  return cleaned === '' ? '_' : cleaned
}

// Euro ohne Locale der Laufzeit: Tausenderpunkt, Komma, „€“.
export function euroText(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const euros = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${sign}${euros},${String(abs % 100).padStart(2, '0')} €`
}

const kindLabel = (entry: Pick<ArchiveEntry, 'kind'>): string => DOCUMENT_KIND_LABELS[entry.kind]

function extensionOf(entry: Pick<ArchiveEntry, 'file' | 'originalName'>): string {
  const name = entry.file ?? entry.originalName
  if (name === null) return '.txt' // Notiz
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name)
  return m ? `.${(m[1] as string).toLowerCase()}` : ''
}

// Der Name ohne Pfad. `subject`: „Haus“ bzw. „Gemeinschaft“, die Wohnung, beim Mietverhältnis Wohnung und Nachname.
export function exportFileName(entry: ArchiveEntry, ctx: { subject: string }): string {
  const parts = [`${entry.date} ${kindLabel(entry)}`, ctx.subject]
  const title = entry.title.trim()
  if (title !== '' && title !== kindLabel(entry)) parts.push(title)
  if (entry.kind === 'rechnung' && entry.amountCents !== null) parts.push(euroText(entry.amountCents))
  const serial = entry.serial !== null ? ` [${formatSerial(entry.serial)}]` : ''
  return `${safeSegment(parts.join(' - '))}${serial}${extensionOf(entry)}`
}

// Pfad im ZIP: Ordner und Name, zusammen unter 200 Zeichen. Zu lange Ordner werden auf 60 Zeichen gekürzt, danach der
// Name vor Nummer und Endung.
export function exportPath(segments: string[], fileName: string): string {
  const dirs = segments.map((s) => {
    const safe = safeSegment(s)
    return safe.length > 60 ? safeSegment(safe.slice(0, 60)) : safe
  })
  const prefix = dirs.length > 0 ? `${dirs.join('/')}/` : ''
  const tail = /( \[\d+\])?(\.[A-Za-z0-9]{1,8})?$/.exec(fileName)?.[0] ?? ''
  let stem = fileName.slice(0, fileName.length - tail.length)
  const room = EXPORT_PATH_MAX - prefix.length - tail.length
  if (stem.length > room) stem = safeSegment([...stem].slice(0, Math.max(room, 10)).join(''))
  return `${prefix}${stem}${tail}`
}

export const INVENTORY_HEADER = ['Nummer', 'Datum', 'Art', 'Bezug', 'Titel', 'Betrag', 'Kostenart', 'Umlagefähig', 'Dauerunterlage', 'Originalname', 'Platz im Baum'] as const

// Zeilen des Inhaltsverzeichnisses (Kopfzeile zuerst); maskiert wird beim Schreiben der CSV.
export function inventoryRows(items: { entry: ArchiveEntry, subject: string, place: string }[]): string[][] {
  return [
    [...INVENTORY_HEADER],
    ...items.map(({ entry, subject, place }) => [
      entry.serial !== null ? formatSerial(entry.serial) : '',
      entry.date,
      kindLabel(entry),
      subject,
      entry.title,
      entry.amountCents !== null ? euroText(entry.amountCents) : '',
      entry.category ?? '',
      entry.allocable === null ? '' : entry.allocable ? 'ja' : 'nein',
      entry.permanent ? 'ja' : 'nein',
      entry.originalName ?? '',
      place,
    ]),
  ]
}
