// Zählerstände aus einer Ableseliste per KI (#896): eine Liste als PDF oder Foto (vom Messdienst, ein Ausdruck, eine
// abfotografierte Tabelle) wird zu den Zeilen einer CSV-Datei, wie sie „Zählerstände einlesen“ annimmt. Die KI liest
// nur; was eingelesen wird, entscheidet danach derselbe Plan wie bei einer Tabelle (tableImport/readingImport.ts):
// Zähler nie geraten, mehrdeutige Schreibweise erfragt, Rückfragen, Erfasstes übersprungen, Vorschau vor dem
// Speichern, Rücknahme im Verlauf. Deshalb liefert das Modell jede Angabe als Text, wie gedruckt, und rechnet nichts.
//
// Wie die Belegauswertung (ai/CLAUDE.md): Den Anbieter, die Bestätigung externer Dienste und die Seitenbilder regelt
// ai/index.ts bzw. der Browser (client/src/readingListIntake.ts liest das PDF mit pdf.js, je Seite Text oder ein Bild).
// Lange Listen gehen Seite für Seite an das Modell: Eine Antwort bleibt so kurz genug für jede Antwortlänge, und der
// Fortschritt nennt die Seite.
//
// Die Grenze zum Modell ist `readingListFromAnswer`: Was nicht eine Zeile mit Texten ist, fällt weg. Gegengeprüft
// wird, ob Stand und Zählernummer in der Zeile stehen, die das Modell als gelesen nennt; sonst ist die Zeile erfunden
// oder verlesen und wird mit Grund verworfen. Den Text zeigt die Vorschau neben dem gelesenen Wert, denn ein falsch
// gelesener Stand verschiebt die Abrechnung.
import type { AiSettings, ReadingListDropped } from '../../shared/types.ts'
import type { ProviderImage } from './ai/index.ts'
import { ask, type AskOptions, type AskProgressEvent } from './extract.ts'
import { csvTemplate } from './tableImport/csv.ts'
import { READING_COLUMNS } from './tableImport/readingImport.ts'

export const READING_SOURCE_COLUMN = 'Text aus der Datei'
// Eine Liste mit mehr Seiten teilt der Vermieter auf; jede Seite ist eine Anfrage an das Modell.
export const READING_LIST_MAX_PAGES = 30
// Was eine Seite als Text mitbringt (dieselbe Grenze wie bei einem Beleg, server/src/extract.ts).
const PAGE_TEXT_MAX = 20000
const FIELD_MAX = 100
const TEXT_MAX = 300
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

export type ReadingListRow = { page: number; meterNumber: string; meterName: string; unit: string; date: string; value: string; text: string }
export type ReadingListPage = { page: number; text: string } | { page: number; image: ProviderImage }

const field = (description: string) => ({ type: 'string', description })
export const READING_LIST_SCHEMA = {
  type: 'object',
  properties: {
    readings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          meterNumber: field('Zählernummer oder Gerätenummer genau wie gedruckt, sonst leer'),
          meterName: field('Bezeichnung des Zählers (etwa Kaltwasser, Warmwasser, Strom), sonst leer'),
          unit: field('Wohnung oder Nutzeinheit (etwa EG links, Whg. 3), sonst leer'),
          date: field('Ablesedatum genau wie gedruckt'),
          value: field('Zählerstand genau wie gedruckt, mit denselben Punkten und Kommas, ohne Einheit'),
          text: field('Die ganze Zeile der Liste, wie sie dasteht'),
        },
        required: ['meterNumber', 'meterName', 'unit', 'date', 'value', 'text'],
      },
    },
  },
  required: ['readings'],
}

export const READING_LIST_PROMPT = `Du siehst eine Liste mit Zählerständen (Ableseliste eines Messdienstes, Ausdruck oder Tabelle) für die Nebenkostenabrechnung eines privaten Vermieters in Deutschland.
Gib jede Zeile der Liste, die einen Zählerstand nennt, als einen Eintrag in "readings" zurück:
- "meterNumber": die Zählernummer oder Gerätenummer, wie gedruckt; sonst "".
- "meterName": die Bezeichnung des Zählers (etwa Kaltwasser, Warmwasser, Strom, Wärme), sonst "".
- "unit": die Wohnung oder Nutzeinheit, wie gedruckt, sonst "".
- "date": das Ablesedatum, wie gedruckt (etwa 31.12.2025). Steht das Datum nur einmal über der Liste, gilt es für jede Zeile.
- "value": den Zählerstand, wie gedruckt, mit denselben Punkten und Kommas, ohne Einheit. Rechne nicht um und runde nicht.
- "text": die ganze Zeile, wie sie in der Liste steht.
Erfinde nichts. Eine Zeile, die du nicht sicher lesen kannst, lässt du weg. Überschriften, Kopfzeilen, Summen und Verbräuche sind keine Zählerstände.`

// ---------- Die Antwort des Modells ----------

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
// Steuer- und Formatzeichen fallen weg, Leerraum wird ein Leerzeichen; Zeichen, mit denen ein Tabellenprogramm eine
// Formel beginnt, fallen am Anfang weg (die Datei lässt sich herunterladen und dort öffnen).
const clean = (s: string, max: number): string =>
  s.replace(/[\p{Cc}\p{Cf}]/gu, (c) => (/\s/.test(c) ? ' ' : '')).replace(/\s+/g, ' ').trim().replace(/^[=+@\s]+/, '').slice(0, max).trim()
// Ein Text aus der Antwort: eine Zeichenkette, eine Zahl als Text (Nummer und Stand schickt manches Modell als Zahl),
// leer, wenn nichts dasteht. Alles andere ist keine Angabe (`null`), und die Zeile ist nicht lesbar.
function textOf(value: unknown, max: number): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return clean(value, max)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}
// Der Stand ohne Einheit und ohne Leerzeichen oder Apostroph als Tausendertrenner („12 345 m³“ ist 12345); bleibt
// etwas anderes als Ziffern, Punkt und Komma, ist es keine Zahl.
const UNIT_AFTER = /\s*(m³|m3|cbm|kwh|mwh|l|liter|einh\.?|einheiten|stk\.?)$/i
function valueOf(raw: string): string | null {
  const text = raw.replace(UNIT_AFTER, '').replace(/(?<=\d)[\s'’](?=\d)/g, '').trim()
  return /^\d[\d.,]*$/.test(text) ? text : null
}
const digits = (s: string): string => s.replace(/\D/g, '')
const compact = (s: string): string => s.toLowerCase().replace(/\s+/g, '')

const NOT_A_LIST = 'Die KI hat keine Liste von Zählerständen geliefert. Bitte versuchen Sie es noch einmal oder mit einem anderen Modell.'

export function readingListFromAnswer(answer: Record<string, unknown>, page: number): { rows: ReadingListRow[]; dropped: ReadingListDropped[] } {
  const list: unknown = answer.readings
  if (!Array.isArray(list)) throw new Error(NOT_A_LIST)
  const rows: ReadingListRow[] = []
  const dropped: ReadingListDropped[] = []
  for (const item of list as unknown[]) {
    if (!isObject(item)) continue
    const fields = {
      meterNumber: textOf(item.meterNumber, FIELD_MAX), meterName: textOf(item.meterName, FIELD_MAX), unit: textOf(item.unit, FIELD_MAX),
      date: textOf(item.date, FIELD_MAX), value: textOf(item.value, FIELD_MAX), text: textOf(item.text, TEXT_MAX),
    }
    const text = fields.text ?? ''
    const drop = (reason: string) => dropped.push({ page, text, reason })
    const { meterNumber, meterName, unit, date, value } = fields
    if (meterNumber === null || meterName === null || unit === null || date === null || value === null || fields.text === null) { drop('Die Zeile ist nicht lesbar.'); continue }
    // Eine leere Zeile ist keine Ablesung, auch keine verworfene.
    if ([meterNumber, meterName, unit, date, value].every((f) => f === '')) continue
    const stand = valueOf(value)
    if (stand === null) { drop(`Der gelesene Stand „${value}“ ist keine Zahl.`); continue }
    if (text !== '' && !digits(text).includes(digits(stand))) { drop(`Der gelesene Stand ${stand} steht nicht in der gelesenen Zeile.`); continue }
    if (text !== '' && meterNumber !== '' && !compact(text).includes(compact(meterNumber))) { drop(`Die gelesene Zählernummer ${meterNumber} steht nicht in der gelesenen Zeile.`); continue }
    rows.push({ page, meterNumber, meterName, unit, date, value: stand, text })
  }
  return { rows, dropped }
}

// ---------- Die Tabelle ----------

// Die Zeilen als CSV-Datei mit den Spalten der Vorlage und dem Text aus der Datei; bei mehreren Seiten nennt der Text
// die Seite. Diese Datei geht danach an `/api/import/readings/plan` wie eine eigene Tabelle.
export function readingListCsv(rows: readonly ReadingListRow[], { pages }: { pages: number }): string {
  return csvTemplate([
    [...READING_COLUMNS, READING_SOURCE_COLUMN],
    ...rows.map((r) => [r.meterNumber, r.meterName, r.unit, r.date, r.value, pages > 1 && r.text !== '' ? `Seite ${r.page}: ${r.text}` : r.text]),
  ])
}

// ---------- Die Seiten aus dem Browser ----------

const LAYOUT_UNREADABLE = 'Die Seiten der Liste sind nicht lesbar. Bitte laden Sie die Seite neu und wählen Sie die Datei noch einmal.'
const NO_PAGE = 'Die Datei enthält keine Seite mit Text oder Bild. Bitte wählen Sie ein PDF oder ein Foto der Liste.'

// `layout` (JSON im Feld `layout`): je Seite ihr Text oder `null` für ein Bild aus `images`, in derselben
// Reihenfolge. Ohne Angabe ist jedes Bild eine Seite (ein Foto). Eine Seite ohne Text und ohne Bild fällt weg.
export function listPagesOf(layout: unknown, images: readonly { mimetype: string; buffer: Buffer }[]): { pages: ReadingListPage[] } | { problem: string } {
  for (const i of images) if (!IMAGE_TYPES.has(i.mimetype)) return { problem: 'Ein Bild der Liste ist kein JPEG-, PNG- oder WebP-Bild.' }
  let entries: unknown[]
  if (layout === undefined || layout === '') entries = images.map(() => null)
  else {
    try {
      const parsed: unknown = typeof layout === 'string' ? JSON.parse(layout) : layout
      if (!Array.isArray(parsed)) return { problem: LAYOUT_UNREADABLE }
      entries = parsed
    } catch {
      return { problem: LAYOUT_UNREADABLE }
    }
  }
  if (entries.length > READING_LIST_MAX_PAGES) return { problem: `Die Liste hat mehr als ${READING_LIST_MAX_PAGES} Seiten; höchstens ${READING_LIST_MAX_PAGES} Seiten liest Mietfuchs auf einmal. Bitte teilen Sie die Datei auf.` }
  if (entries.filter((e) => e === null).length !== images.length) return { problem: LAYOUT_UNREADABLE }
  const pages: ReadingListPage[] = []
  let next = 0
  for (const [i, entry] of entries.entries()) {
    if (entry === null) {
      const img = images[next++]
      if (img) pages.push({ page: i + 1, image: { mimeType: img.mimetype, data: img.buffer.toString('base64') } })
    } else if (typeof entry === 'string') {
      const text = entry.trim().slice(0, PAGE_TEXT_MAX)
      if (text !== '') pages.push({ page: i + 1, text })
    } else return { problem: LAYOUT_UNREADABLE }
  }
  if (pages.length === 0) return { problem: NO_PAGE }
  return { pages }
}

// ---------- Ablauf ----------

export type ReadingListProgress = AskProgressEvent & { page: number; pages: number }
type ListOptions = Omit<AskOptions, 'onProgress'> & { onProgress?: (event: ReadingListProgress) => void }
export type ReadingListExtraction = { csv: string; rows: number; pages: number; dropped: ReadingListDropped[] }

// Seite für Seite: Text als Text, ein Bild an den Anbieter für Fotos und Scans (ai/index.ts wählt ihn). Scheitert
// eine Seite, scheitert das Lesen; eine halbe Liste ergäbe still fehlende Stände.
export async function extractReadingList(pages: readonly ReadingListPage[], settings: { ai: AiSettings }, { signal, stats, onProgress }: ListOptions = {}): Promise<ReadingListExtraction> {
  const total = pages.at(-1)?.page ?? 0
  const rows: ReadingListRow[] = []
  const dropped: ReadingListDropped[] = []
  for (const p of pages) {
    const where = total > 1 ? ` Dies ist Seite ${p.page} von ${total}.` : ''
    const request = 'text' in p
      ? { prompt: `${READING_LIST_PROMPT}${where}\n\n--- TEXT DER LISTE ---\n${p.text}`, schema: READING_LIST_SCHEMA }
      : { prompt: `${READING_LIST_PROMPT}${where}\n\nDie Liste ist als Bild angehängt.`, images: [p.image], schema: READING_LIST_SCHEMA }
    const answer = await ask(settings, 'readingList', request, { signal, stats, onProgress: onProgress && ((e) => onProgress({ ...e, page: p.page, pages: total })) })
    const read = readingListFromAnswer(answer, p.page)
    rows.push(...read.rows)
    dropped.push(...read.dropped)
  }
  return { csv: readingListCsv(rows, { pages: total }), rows: rows.length, pages: total, dropped }
}
