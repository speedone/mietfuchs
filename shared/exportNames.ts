// Namen im Export (#802, Entwurf docs/superpowers/specs/2026-12-05-archiv-und-wartung-ui-design.md, 7.2):
//
//   JJJJ-MM-TT Art - Bezug - Titel[ - Betrag] [Nummer].endung
//   2025-01-14 Rechnung - Haus - Stadtwerke Wasser 2025 - 412,30 € [0142].pdf
//
// Windows-sichere Zeichen, der ganze Pfad unter 200 Zeichen (gekürzt wird der Titel, nie Datum, Nummer oder Endung);
// die Nummer macht jeden Namen eindeutig. Die Datei selbst bleibt unverändert, in der App heißt sie weiter nach Titel.
import { DOCUMENT_KIND_LABELS, formatSerial } from './documents.ts'
import type { ArchiveEntry } from './archiveTree.ts'
import type { DocumentKind, StoredDocument } from './types.ts'

export const EXPORT_PATH_MAX = 199

// Verbotene Zeichen unter Windows und Steuerzeichen werden Leerzeichen; Punkt und Leerraum am Ende fallen weg.
export function safeSegment(value: string): string {
  const cleaned = value.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  return cleaned === '' ? '_' : cleaned
}

// Ein Teil im Namen einer CSV-Datei der Auswertungen (`ueberschuss-je-jahr-<Objekt>.csv`): ohne Schrägstriche, Satz- und
// Leerzeichen wie `exportFilename` im Server und `wasteReportFilename`, Umlaute bleiben; leer gilt `fallback`.
export function fileNamePart(value: string, fallback: string): string {
  return value.normalize('NFC').replace(/[^\w\-äöüÄÖÜß]+/g, '-').replace(/^-+|-+$/g, '') || fallback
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
// `copy` ab 2 hängt „ (n)“ vor die Endung (gleicher Name im selben Ordner) und zählt mit (Durchsicht Daten D3). Reicht
// der Platz nicht, werden erst die Ordnerteile gleichmäßig gekürzt (die längsten zuerst), dann der Name.
const STEM_MIN = 10
export function exportPath(segments: string[], fileName: string, copy = 1): string {
  const tail = /( \[\d+\])?(\.[A-Za-z0-9]{1,8})?$/.exec(fileName)?.[0] ?? ''
  const dot = tail.lastIndexOf('.')
  const ending = `${dot >= 0 ? tail.slice(0, dot) : tail}${copy >= 2 ? ` (${copy})` : ''}${dot >= 0 ? tail.slice(dot) : ''}`
  const safe = segments.map(safeSegment)
  const budget = EXPORT_PATH_MAX - ending.length - STEM_MIN
  let cap = 60
  const prefixAt = (c: number) => safe.reduce((n, d) => n + Math.min(d.length, c) + 1, 0)
  while (cap > 1 && prefixAt(cap) > budget) cap--
  const dirs = safe.map((d) => (d.length > cap ? safeSegment(d.slice(0, cap)) : d))
  const prefix = dirs.length > 0 ? `${dirs.join('/')}/` : ''
  let stem = fileName.slice(0, fileName.length - tail.length)
  const room = EXPORT_PATH_MAX - prefix.length - ending.length
  if (stem.length > room) stem = safeSegment([...stem].slice(0, Math.max(room, STEM_MIN)).join(''))
  return `${prefix}${stem}${ending}`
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
      // Als Zahl wie in Übersicht.csv (`euro` in taxReceipts.ts), damit eine Tabellenkalkulation summieren kann.
      entry.amountCents !== null ? (entry.amountCents / 100).toFixed(2).replace('.', ',') : '',
      entry.category ?? '',
      entry.allocable === null ? '' : entry.allocable ? 'ja' : 'nein',
      entry.permanent ? 'ja' : 'nein',
      entry.originalName ?? '',
      place,
    ]),
  ]
}

// Gliederung nach Art (Steuer-ZIP und Sichten, 7.2): Dauerunterlagen zuerst, dann nach Art.
export const PERMANENT_FOLDER = '00 Dauerunterlagen'
export const NO_PROPERTY_FOLDER = 'Ohne Objekt'
const CONTRACT_LIKE: readonly string[] = ['mietvertrag', 'nachtrag', 'kuendigung', 'stellplatzvertrag', 'kaufvertrag', 'grundbuch', 'teilungserklaerung', 'darlehen', 'versicherung', 'energieausweis']
const PROOF_LIKE: readonly string[] = ['foto', 'pruefnachweis', 'zustellnachweis', 'kautionsnachweis', 'uebergabeprotokoll']
export function kindFolder(kind: DocumentKind, permanent: boolean): string {
  if (permanent) return PERMANENT_FOLDER
  if (kind === 'bescheid') return 'Bescheide'
  if (kind === 'rechnung' || kind === 'e-rechnung' || kind === 'dauerrechnung') return 'Rechnungen'
  if (kind === 'abrechnung') return 'Abrechnungen'
  if (CONTRACT_LIKE.includes(kind)) return 'Verträge'
  if (PROOF_LIKE.includes(kind)) return 'Fotos und Nachweise'
  return 'Weitere Dokumente'
}

export type SubjectContext = {
  tenancies: readonly { id: string, unitId: string, tenantName: string }[]
  units: readonly { id: string, name: string }[]
  // Eigentumswohnung: „Gemeinschaft“ statt „Haus“
  community?: boolean
}
const surname = (name: string): string => name.trim().split(/\s+/).at(-1) ?? ''

// Bezug im Namen (7.2): „Haus“ bzw. „Gemeinschaft“, die Wohnung, beim Mietverhältnis Wohnung und Nachname; ohne Objekt
// „Ohne Objekt“. Mieternamen stehen nur hier und im Inhaltsverzeichnis, nie in `subjectLabel`.
export function documentSubject(d: Pick<StoredDocument, 'propertyId' | 'unitId' | 'tenancyId'>, ctx: SubjectContext): string {
  if (d.propertyId === null) return NO_PROPERTY_FOLDER
  const house = ctx.community ? 'Gemeinschaft' : 'Haus'
  const tenancy = d.tenancyId === null ? undefined : ctx.tenancies.find((t) => t.id === d.tenancyId)
  const unitId = tenancy?.unitId ?? d.unitId
  const unit = unitId === null ? undefined : ctx.units.find((u) => u.id === unitId)
  if (!unit) return house
  const name = tenancy ? surname(tenancy.tenantName) : ''
  return name ? `${unit.name} ${name}` : unit.name
}
