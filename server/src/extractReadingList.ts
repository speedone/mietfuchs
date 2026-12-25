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
// wird, ob Stand und Zählernummer in der Zeile stehen, die das Modell als gelesen nennt: der Stand als eine ganze Zahl
// der Zeile, wie gedruckt, nicht als Teil von Nummer oder Datum, die Nummer als ganze Nummer („KW-10“ ist nicht
// „KW-100“). Ziffern mit Leerzeichen dazwischen („12 345“, „Whg 1 234,5“) sind ein Tausender oder zwei Angaben; das
// lässt sich nicht entscheiden, und ein Stand daraus fällt weg. Bei einer Seite mit Text gilt dasselbe gegen den Text
// der Seite, das Datum muss dort als derselbe Tag stehen (31.12.25, 2025-12-31 und „31. Dezember 2025“ sind der
// 31.12.2025), und hat die Seite Zeilen, stehen Nummer und Stand in derselben; bei einem Bild gibt es nur die Zeile,
// die das Modell selbst gelesen hat. Der Stand gehört zu seinem Datum (`bindStand`): Nennt die Zeile mehrere Daten,
// steht er beim gelesenen, sonst fällt er weg; mehrere mögliche Stände beim selben Datum sind eine Rückfrage. Eine
// Zeile ohne Text lässt sich nicht gegenprüfen und fällt weg. Was durchfällt,
// ist erfunden oder verlesen und wird mit Grund verworfen. Den Text zeigt die Vorschau neben dem gelesenen Wert, denn
// ein falsch gelesener Stand verschiebt die Abrechnung.
import type { AiSettings, ReadingListDropped } from '../../shared/types.ts'
import type { ProviderImage } from './ai/index.ts'
import { providerError } from './ai/errors.ts'
import { ask, type AskOptions, type AskProgressEvent } from './extract.ts'
import { csvTemplate } from './tableImport/csv.ts'
import { READING_COLUMNS, READING_LOW_COLUMN } from './tableImport/readingImport.ts'

export const READING_SOURCE_COLUMN = 'Text aus der Datei'
// Eine Zeile von einem Bild: Text der Datei gibt es nicht, nur was die KI gelesen hat (tableImport/readingImport.ts).
export const READING_READ_COLUMN = 'Von der KI gelesene Zeile'
// Eine Rückfrage der Gegenprüfung (mehrere Zahlen in der Zeile, die der Stand sein können): Der Plan macht die Zeile zur
// Rückfrage, eingelesen wird sie nur mit „Trotzdem einlesen“ (tableImport/readingImport.ts).
export const READING_CHECK_COLUMN = 'Hinweis der Prüfung'
// Eine Liste mit mehr Seiten teilt der Vermieter auf; jede Seite ist eine Anfrage an das Modell.
export const READING_LIST_MAX_PAGES = 30
// Was eine Seite als Text mitbringt (dieselbe Grenze wie bei einem Beleg, server/src/extract.ts).
const PAGE_TEXT_MAX = 20000
const FIELD_MAX = 100
const TEXT_MAX = 300
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

// `fromImage`: Die Zeile kommt von einem Bild, ihren Text hat die KI gelesen (ohne Angabe: Text der Seite). `check`:
// die Rückfrage der Gegenprüfung, als Satz. `lowValue` (#1023): der Stand NT, `value` ist dann der Stand HT.
export type ReadingListRow = { page: number; meterNumber: string; meterName: string; unit: string; date: string; value: string; lowValue?: string; text: string; fromImage?: true; check?: string }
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
- "value": den Zählerstand zum Ablesedatum ("date"), wie gedruckt, mit denselben Punkten und Kommas, ohne Einheit. Rechne nicht um und runde nicht.
- "text": die ganze Zeile, wie sie in der Liste steht.
Nennt eine Zeile mehrere Zahlen (etwa Vorjahresstand, alter Stand, Anfangsstand, Verbrauch, Differenz, Faktor), ist "value" nur der Stand zum Ablesedatum. Ein Vorjahresstand oder alter Stand, ein Verbrauch und eine Differenz sind nie "value"; steht der Vorjahresstand mit eigenem Datum da, gibst du ihn nicht als Stand zum Ablesedatum zurück.
Erfinde nichts. Eine Zeile, die du nicht sicher lesen kannst, lässt du weg. Überschriften, Kopfzeilen, Summen und Verbräuche sind keine Zählerstände.`

// Nur für ein Objekt mit einem Zähler mit zwei Tarifen (#1023): Alle anderen bekommen Prompt und Schema wie bisher, denn jede
// weitere Angabe kann die Antwort eines kleinen Modells ändern.
const TWO_TARIFFS_PROMPT = `
- "lowValue": Nennt die Zeile eines Stromzählers zwei Stände zum Ablesedatum, HT (Hochtarif, Tag) und NT (Niedertarif, Nacht), ist "value" der Stand HT und "lowValue" der Stand NT, wie gedruckt. Sonst ist "lowValue" "". Eine Summe aus HT und NT gibst du nicht als Stand zurück.`
export function readingListRequest(twoTariffs: boolean) {
  if (!twoTariffs) return { prompt: READING_LIST_PROMPT, schema: READING_LIST_SCHEMA }
  const { readings } = READING_LIST_SCHEMA.properties
  const { items } = readings
  return {
    prompt: `${READING_LIST_PROMPT}${TWO_TARIFFS_PROMPT}`,
    schema: {
      ...READING_LIST_SCHEMA,
      properties: {
        readings: {
          ...readings,
          items: { ...items, properties: { ...items.properties, lowValue: field('Stand NT genau wie gedruckt, wenn die Zeile zwei Stände (HT und NT) nennt, sonst leer') }, required: [...items.required, 'lowValue'] },
        },
      },
    },
  }
}

// ---------- Die Antwort des Modells ----------

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
// Steuer- und Formatzeichen fallen weg, Leerraum (auch Tabulator und Wagenrücklauf) wird ein Leerzeichen; Zeichen,
// mit denen ein Tabellenprogramm eine Formel beginnt (= + - @), fallen am Anfang weg, denn die Datei lässt sich
// herunterladen und dort öffnen. Nicht beim Stand: „-5“ bliebe sonst als 5 stehen; er ist danach nur Ziffern.
const clean = (s: string, max: number, guard: boolean): string => {
  const plain = s.replace(/[\p{Cc}\p{Cf}]/gu, (c) => (/\s/.test(c) ? ' ' : '')).replace(/\s+/g, ' ').trim()
  return (guard ? plain.replace(/^[=+\-@\s]+/, '') : plain).slice(0, max).trim()
}
// Ein Text aus der Antwort: eine Zeichenkette, eine Zahl als Text (Nummer und Stand schickt manches Modell als Zahl),
// leer, wenn nichts dasteht. Alles andere ist keine Angabe (`null`), und die Zeile ist nicht lesbar.
function textOf(value: unknown, max: number, guard = true): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return clean(value, max, guard)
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

// ---------- Gegenprüfung an der Zeile ----------

type Span = { start: number; end: number }
const overlaps = (a: Span, b: Span): boolean => a.start < b.end && b.start < a.end
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Wo ein Text als Ganzes steht: davor und dahinter kein Buchstabe und keine Ziffer, auch kein Bindestrich oder
// Schrägstrich, der an einem Buchstaben oder einer Ziffer hängt, und kein Punkt oder Komma an einer Ziffer („KW-10“
// steht nicht in „KW-100“, „100“ nicht in „KW-100“, „4711“ nicht in „4711,5“). Leerraum im Text trifft jeden Leerraum
// oder keinen; Groß und Klein zählen nicht.
function spansOf(line: string, text: string): Span[] {
  const words = text.trim().split(/\s+/).filter((w) => w !== '')
  if (words.length === 0) return []
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}][-/]|\\p{N}[.,])${words.map(escape).join('\\s*')}(?![\\p{L}\\p{N}]|[-/.,]\\p{N})`, 'giu')
  return [...line.matchAll(pattern)].map((m) => ({ start: m.index, end: m.index + m[0].length }))
}
// Die Zahlen der Zeile, wie gedruckt: eine Folge aus Ziffern, Punkten und Kommas, die nicht an einem Buchstaben, einer
// Ziffer oder einem Bindestrich beginnt (die „100“ in „KW-100“ ist keine Zahl der Zeile); eine Einheit darf
// anschließen. Was zu Zählernummer oder Datum gehört (`taken`), zählt nicht. Folgen auf eine Zahl aus ein bis drei
// Ziffern Gruppen aus drei, getrennt durch ein Zeichen, ist das eine Zahl, und ihre Gruppen zählen nicht einzeln:
// mit Apostroph ein Tausender („12'345“ ist 12345, ohne Trenner wie `valueOf` den Stand schreibt), mit Leerzeichen
// `unsure` („12 345“ kann 12345 sein oder 12 und 345, „Whg 1 234,5“ die Wohnung 1 und 234,5).
type NumberToken = Span & { text: string; unsure?: { shown: string; parts: string[] } }
const THOUSANDS_GAP = /^[ \u00a0\u202f'’]$/
function numbersOf(line: string, taken: readonly Span[] = []): NumberToken[] {
  const plain = [...line.matchAll(/(?<![\p{L}\p{N}_\-/.,])\d(?:[\d.,]*\d)?/gu)]
    .map((m) => ({ start: m.index, end: m.index + m[0].length, text: m[0] }))
    .filter((n) => !taken.some((t) => overlaps(n, t)))
  const tokens: NumberToken[] = []
  for (let i = 0; i < plain.length; i++) {
    const first = plain[i]
    if (!first) break
    const parts = [first]
    while (/^\d{1,3}$/.test(first.text) && parts.every((p) => /^\d{1,3}$/.test(p.text))) {
      const last = parts[parts.length - 1]
      const next = plain[i + parts.length]
      if (!last || !next || !THOUSANDS_GAP.test(line.slice(last.end, next.start)) || !/^\d{3}(?:[.,]\d+)?$/.test(next.text)) break
      parts.push(next)
    }
    const last = parts[parts.length - 1] ?? first
    const gaps = parts.slice(1).map((p, k) => line.slice((parts[k] ?? p).end, p.start))
    const text = parts.map((p) => p.text).join('')
    tokens.push(gaps.every((g) => /['’]/.test(g))
      ? { start: first.start, end: last.end, text }
      : { start: first.start, end: last.end, text, unsure: { shown: line.slice(first.start, last.end), parts: parts.map((p) => p.text) } })
    i += parts.length - 1
  }
  return tokens
}
// Was im Text nicht der Stand sein kann: Zählernummer, Wohnung („Whg 3 123,5“ ist die Wohnung 3 und 123,5), das gelesene
// Datum, jedes Datum des Textes, eine Uhrzeit („10:30“), ein Monat („12/2025“) und eine laufende Nummer am Anfang der
// Zeile („1 KW-100 …“, „3. …“, „| 7 | …“): eine ganze Zahl bis 999, hinter der die Zählernummer steht. Ohne Zählernummer
// dahinter bleibt die Zahl am Anfang, sie kann der Stand sein.
const SPAN_PATTERNS = [/(?<![\p{N}:])\d{1,2}:\d{2}(?::\d{2})?(?![\p{N}:])/gu, /(?<![\p{N}./])(?:0?[1-9]|1[0-2])\/(?:\d{4}|\d{2})(?![\p{N}/])/gu]
function leadingIndex(text: string, meterNumber: string): Span[] {
  const m = /^[\s|]*(\d{1,3})\.?[\s|]/u.exec(text)
  if (!m || meterNumber === '') return []
  const start = m[0].indexOf(m[1] ?? '')
  const end = start + (m[1] ?? '').length
  return spansOf(text, meterNumber).some((s) => s.start >= end) ? [{ start, end }] : []
}
const takenIn = (text: string, meterNumber: string, unit: string, date: string): Span[] => [
  ...spansOf(text, meterNumber), ...spansOf(text, unit), ...spansOf(text, date), ...datesIn(text), ...leadingIndex(text, meterNumber),
  ...SPAN_PATTERNS.flatMap((p) => [...text.matchAll(p)].map((m) => ({ start: m.index, end: m.index + m[0].length }))),
]
// Steht der Stand als eine ganze Zahl im Text, die weder zur Zählernummer, zur Wohnung noch zu einem Datum gehört?
// `unsure` mit der Stelle, wenn er nur aus Ziffern mit Leerzeichen dazwischen kommen kann.
type StandFound = { found: true } | { found: false; unsure?: string }
function standIn(text: string, stand: string, meterNumber: string, unit: string, date: string): StandFound {
  const tokens = numbersOf(text, takenIn(text, meterNumber, unit, date))
  if (tokens.some((n) => !n.unsure && n.text === stand)) return { found: true }
  const unsure = tokens.find((n) => n.unsure && n.unsure.parts.some((_, a, parts) => parts.some((__, b) => b >= a && parts.slice(a, b + 1).join('') === stand)))
  return unsure?.unsure ? { found: false, unsure: unsure.unsure.shown } : { found: false }
}
const meterIn = (text: string, meterNumber: string): boolean => meterNumber === '' || spansOf(text, meterNumber).length > 0

// Ein Datum als Tag (JJJJ-MM-TT): 31.12.2025, 31.12.25 (Jahr 2000 bis 2099), 2025-12-31 und „31. Dezember 2025“. Was
// es nicht gibt, ist kein Tag. So wird das gelesene Datum mit jedem Datum im Text der Seite verglichen.
const MONTHS = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
const DATE_PATTERN = new RegExp(
  `(?<![\\p{N}.])(?:(\\d{1,2})\\.\\s?(\\d{1,2})\\.\\s?(\\d{4}|\\d{2})|(\\d{4})-(\\d{1,2})-(\\d{1,2})|(\\d{1,2})\\.\\s*(${MONTHS.join('|')}|jänner|maerz)\\s+(\\d{4}))(?![\\p{N}]|[.,]\\p{N})`,
  'giu')
function dayOf(year: string, month: number, day: number): string | null {
  const full = year.length === 2 ? `20${year}` : year
  const iso = `${full}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null
}
// Jedes Datum im Text mit seiner Stelle; `day` ist `null`, wenn es den Tag nicht gibt (die Stelle zählt trotzdem nicht
// als Stand).
type DateAt = Span & { day: string | null }
function datesIn(text: string): DateAt[] {
  return [...text.matchAll(DATE_PATTERN)].map((m) => {
    const name = (m[8] ?? '').toLowerCase()
    const month = name === '' ? 0 : name === 'jänner' ? 1 : name === 'maerz' ? 3 : MONTHS.indexOf(name) + 1
    const day = m[1] !== undefined ? dayOf(m[3] ?? '', Number(m[2]), Number(m[1]))
      : m[4] !== undefined ? dayOf(m[4], Number(m[5]), Number(m[6]))
      : dayOf(m[9] ?? '', month, Number(m[7]))
    return { start: m.index, end: m.index + m[0].length, day }
  })
}
const daysIn = (text: string): string[] => datesIn(text).flatMap((d) => (d.day === null ? [] : [d.day]))
// Der Tag des gelesenen Datums, wenn es als Ganzes ein Datum ist.
const dayOfDate = (date: string): string | null => {
  const days = daysIn(date)
  return days.length === 1 && date.trim().replace(DATE_PATTERN, '').trim() === '' ? (days[0] ?? null) : null
}
const dateIn = (text: string, date: string): boolean => {
  if (date === '' || spansOf(text, date).length > 0) return true
  const day = dayOfDate(date)
  return day !== null && daysIn(text).includes(day)
}
const germanDay = (iso: string): string => iso.split('-').reverse().join('.')

// Hat die Seite Zeilen, stehen Nummer und Stand in derselben. Eine Zeile mit der Nummer und einer weiteren Zahl ist
// eine Zeile der Liste, und der Stand muss darin stehen (sonst stammt er von einem anderen Zähler); steht die Nummer
// in keiner Zeile mit einer Zahl daneben, liefert die Seite jede Zelle als eigene Zeile, und die Seite gilt als Ganzes.
function sameLine(pageText: string, stand: string, meterNumber: string, unit: string, date: string): boolean {
  if (meterNumber === '') return true
  const lines = pageText.split('\n').filter((l) => meterIn(l, meterNumber))
  const rowLines = lines.filter((l) => numbersOf(l, takenIn(l, meterNumber, unit, date)).length > 0)
  return rowLines.length === 0 || rowLines.some((l) => standIn(l, stand, meterNumber, unit, date).found)
}

// Gehört der Stand zum gelesenen Datum (Integrationsdurchsicht S1)? Eine Zeile wie „Vorjahr 31.12.2024 1.189,3 Ablesung
// 31.12.2025 1.234,5“ trägt zwei Stände; der Vorjahresstand zum 31.12.2025 ergäbe still keinen Verbrauch, und die Kosten
// wanderten zu den anderen Mietern. Jede Zahl der Zeile, die der Stand sein kann (nicht Nummer, Wohnung oder Datum),
// gehört zum nächstgelegenen Datum der Zeile (gleich weit von zwei Tagen: zu keinem).
// - Nennt die Zeile mehrere Tage, muss der Stand beim gelesenen Datum stehen, sonst fällt er weg (`drop`).
// - Bleiben danach mehrere Zahlen beim selben Datum (oder ohne eigenes Datum: in der Zeile), lässt sich nicht sagen,
//   welche der Stand ist (Vorjahresstand, Verbrauch, Faktor in einer Spalte daneben). Das ist eine Rückfrage (`ask`), die
//   der Plan als Zeile mit „Trotzdem einlesen“ zeigt, kein Wegfall: Listen mit Vorjahres- und Ablesespalte unter einem
//   Datum im Kopf sind beim Messdienst üblich, und von Hand prüft der Vermieter sie neben dem Text der Datei schneller.
type Binding = { ok: true } | { ok: false; drop: string } | { ok: false; ask: string }
const BY_HAND = 'Bitte prüfen Sie die Liste und tragen Sie den Stand von Hand ein.'
const listed = (items: readonly string[]): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} und ${items[items.length - 1]}`)
// `other`: der Stand des anderen Tarifs aus derselben Zeile (#1023); er ist keine zweite Möglichkeit für diesen.
function bindStand(text: string, stand: string, meterNumber: string, unit: string, date: string, other?: string): Binding {
  const all = numbersOf(text, takenIn(text, meterNumber, unit, date))
  const target = all.find((n) => !n.unsure && n.text === stand)
  const second = other === undefined ? undefined : all.find((n) => n !== target && !n.unsure && n.text === other)
  const tokens = all.filter((n) => n !== second)
  // Steht der Stand nicht da, entscheidet `standIn`.
  if (!target) return { ok: true }
  const dates = datesIn(text).filter((d): d is Span & { day: string } => d.day !== null)
  const gap = (n: Span, d: Span): number => (n.start >= d.end ? n.start - d.end : d.start - n.end)
  const nearest = (n: Span): string | null => {
    let best = Infinity
    let days = new Set<string>()
    for (const d of dates) {
      const g = gap(n, d)
      if (g < best) { best = g; days = new Set([d.day]) } else if (g === best) days.add(d.day)
    }
    return days.size === 1 ? ([...days][0] ?? null) : null
  }
  const day = dayOfDate(date)
  let group = tokens
  if (new Set(dates.map((d) => d.day)).size >= 2) {
    if (day === null || !dates.some((d) => d.day === day)) return { ok: false, drop: `Die Zeile nennt mehrere Daten; das gelesene Datum ${date} ist keines davon. ${BY_HAND}` }
    const at = nearest(target)
    if (at === null) return { ok: false, drop: `Die Zeile nennt mehrere Daten; der gelesene Stand ${stand} steht zwischen zweien und lässt sich keinem sicher zuordnen. ${BY_HAND}` }
    if (at !== day) return { ok: false, drop: `Die Zeile nennt mehrere Daten; der gelesene Stand ${stand} steht beim ${germanDay(at)}, nicht beim gelesenen Datum ${date}. ${BY_HAND}` }
    group = tokens.filter((n) => nearest(n) === day)
  } else if (dates.length > 0 && date !== '' && (day === null || !dates.some((d) => d.day === day))) {
    // Ein Datum in der Zeile, und es ist nicht das gelesene (Durchsicht M1): etwa die Zeile des Vorjahres mit dem Datum
    // der Ablesung. Eine Rückfrage, kein Wegfall: Auch ein Eich- oder Einbaudatum kann das einzige der Zeile sein.
    const other = dates[0]?.day ?? ''
    return { ok: false, ask: `Der gelesene Stand ${stand} steht beim ${germanDay(other)}, nicht beim gelesenen Datum ${date}. Bitte prüfen Sie an der Liste, ob das der Stand zum ${date} ist und nicht ein Vorjahresstand.` }
  }
  if (group.length < 2) return { ok: true }
  const when = day !== null ? germanDay(day) : date !== '' ? date : 'Ablesedatum'
  return {
    ok: false,
    ask: `In der Zeile stehen mehrere Zahlen, die der Stand sein können (${listed(group.map((n) => n.unsure?.shown ?? text.slice(n.start, n.end)))}); gelesen wurde ${stand}. Bitte prüfen Sie an der Liste, ob das der Stand zum ${when} ist und nicht ein Vorjahresstand oder Verbrauch.`,
  }
}

// Die Gegenprüfung eines Stands an der gelesenen Zeile und, bei einer Seite mit Text, an ihr: der Grund, warum die Zeile
// wegfällt, oder die Rückfrage, falls ein Zweifel bleibt. `other`: der andere Stand derselben Zeile bei zwei Tarifen.
type ListLine = { text: string; pageText: string | undefined; meterNumber: string; unit: string; date: string }
function checkStand({ text, pageText, meterNumber, unit, date }: ListLine, stand: string, asNumber: boolean, other?: string): { drop: string } | { check?: string } {
  // Ziffern mit Leerzeichen dazwischen: ein Tausender oder zwei Angaben; ein Stand daraus ist nie sicher.
  const unsure = (where: string, shown: string) => `In ${where} steht „${shown}“: Ob das Leerzeichen Tausender trennt oder zwei Angaben, lässt sich nicht sicher sagen. Bitte tragen Sie den Stand von Hand ein.`
  const inLine = standIn(text, stand, meterNumber, unit, date)
  if (!inLine.found) {
    return { drop: inLine.unsure ? unsure('der gelesenen Zeile', inLine.unsure)
      : asNumber ? `Die KI hat den Stand als Zahl ${stand} geliefert, nicht wie gedruckt; so steht er nicht in der gelesenen Zeile.`
      : `Der gelesene Stand ${stand} steht nicht in der gelesenen Zeile.` }
  }
  if (!meterIn(text, meterNumber)) return { drop: `Die gelesene Zählernummer ${meterNumber} steht nicht in der gelesenen Zeile.` }
  if (other === stand && numbersOf(text, takenIn(text, meterNumber, unit, date)).filter((n) => !n.unsure && n.text === stand).length < 2) {
    return { drop: `Die KI hat ${stand} als HT und als NT gelesen; in der gelesenen Zeile steht die Zahl nur einmal.` }
  }
  if (pageText !== undefined) {
    const onPage = standIn(pageText, stand, meterNumber, unit, date)
    if (!onPage.found) return { drop: onPage.unsure ? unsure('dem Text der Seite', onPage.unsure) : `Der gelesene Stand ${stand} steht nicht im Text der Seite.` }
    if (!meterIn(pageText, meterNumber)) return { drop: `Die gelesene Zählernummer ${meterNumber} steht nicht im Text der Seite.` }
    if (!dateIn(pageText, date)) return { drop: `Das gelesene Datum ${date} steht nicht im Text der Seite.` }
    if (!sameLine(pageText, stand, meterNumber, unit, date)) return { drop: `Zählernummer ${meterNumber} und Stand ${stand} stehen im Text der Seite nicht in derselben Zeile.` }
  }
  // Der Stand gehört zum gelesenen Datum: in der gelesenen Zeile und, bei einer Seite mit Text, in ihren Zeilen mit
  // Nummer und Stand (die KI kann die Zeile gekürzt wiedergeben). Fällt er in jeder dieser Zeilen der Seite weg, fällt
  // er weg; bleibt in einer ein Zweifel, ist es eine Rückfrage.
  const bound = bindStand(text, stand, meterNumber, unit, date, other)
  if ('drop' in bound) return { drop: bound.drop }
  const onPage = pageText === undefined || meterNumber === '' ? []
    : pageText.split('\n').filter((l) => meterIn(l, meterNumber) && standIn(l, stand, meterNumber, unit, date).found).map((l) => bindStand(l, stand, meterNumber, unit, date, other))
  const firstDrop = onPage.find((b) => 'drop' in b)
  if (firstDrop && 'drop' in firstDrop && onPage.every((b) => 'drop' in b)) return { drop: firstDrop.drop }
  const asked = [bound, ...onPage].find((b) => 'ask' in b)
  const check = asked && 'ask' in asked ? asked.ask : firstDrop && 'drop' in firstDrop ? firstDrop.drop : undefined
  return check === undefined ? {} : { check }
}

const NOT_A_LIST = 'Die KI hat keine Liste von Zählerständen geliefert. Bitte versuchen Sie es noch einmal oder mit einem anderen Modell.'

// `pageText`: der Text einer Seite mit Text, gegen den zusätzlich geprüft wird; ohne ihn war die Seite ein Bild.
// `twoTariffs`: Gefragt war auch nach dem Stand NT (`readingListRequest`); sonst zählt die Angabe nicht.
export function readingListFromAnswer(answer: Record<string, unknown>, page: number, pageText?: string, twoTariffs = false): { rows: ReadingListRow[]; dropped: ReadingListDropped[] } {
  const list: unknown = answer.readings
  if (!Array.isArray(list)) throw new Error(NOT_A_LIST)
  const rows: ReadingListRow[] = []
  const dropped: ReadingListDropped[] = []
  for (const item of list as unknown[]) {
    if (!isObject(item)) continue
    const fields = {
      meterNumber: textOf(item.meterNumber, FIELD_MAX), meterName: textOf(item.meterName, FIELD_MAX), unit: textOf(item.unit, FIELD_MAX),
      date: textOf(item.date, FIELD_MAX), value: textOf(item.value, FIELD_MAX, false), text: textOf(item.text, TEXT_MAX),
    }
    const text = fields.text ?? ''
    const drop = (reason: string) => dropped.push({ page, text, reason })
    const { meterNumber, meterName, unit, date, value } = fields
    if (meterNumber === null || meterName === null || unit === null || date === null || value === null || fields.text === null) { drop('Die Zeile ist nicht lesbar.'); continue }
    // Eine leere Zeile ist keine Ablesung, auch keine verworfene.
    if ([meterNumber, meterName, unit, date, value].every((f) => f === '')) continue
    const stand = valueOf(value)
    if (stand === null) { drop(`Der gelesene Stand „${value}“ ist keine Zahl.`); continue }
    const lowText = twoTariffs ? textOf(item.lowValue, FIELD_MAX, false) : ''
    const low = lowText === '' ? undefined : lowText === null ? null : valueOf(lowText)
    if (low === null) { drop(lowText === null ? 'Die Zeile ist nicht lesbar.' : `Der gelesene Stand NT „${lowText}“ ist keine Zahl.`); continue }
    if (text === '') { drop(`Die KI hat die Zeile zum Stand ${stand} nicht mitgeliefert; ohne sie lässt sich der Stand nicht gegenprüfen.`); continue }
    const line = { text, pageText, meterNumber, unit, date }
    const high = checkStand(line, stand, typeof item.value === 'number', low)
    if ('drop' in high) { drop(high.drop); continue }
    const second = low === undefined ? {} : checkStand(line, low, typeof item.lowValue === 'number', stand)
    if ('drop' in second) { drop(second.drop); continue }
    const check = high.check ?? second.check
    // Ein bestätigtes Datum in einer Schreibweise, die das Einlesen nicht kennt („31.12.25“, „31. Dezember 2025“),
    // geht als 31.12.2025 weiter; es ist derselbe Tag wie auf der Seite.
    const day = pageText === undefined ? null : dayOfDate(date)
    const shownDate = day !== null && !/^(\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d{2}-\d{2})$/.test(date) ? germanDay(day) : date
    rows.push({
      page, meterNumber, meterName, unit, date: shownDate, value: stand, ...(low !== undefined ? { lowValue: low } : {}), text,
      ...(pageText === undefined ? { fromImage: true as const } : {}), ...(check !== undefined ? { check } : {}),
    })
  }
  return { rows, dropped }
}

// ---------- Die Tabelle ----------

// Die Zeilen als CSV-Datei mit den Spalten der Vorlage und dem Text: aus der Datei bei einer Seite mit Text, als von
// der KI gelesene Zeile bei einem Bild (eigene Spalte, damit die Vorschau es ehrlich benennt); bei mehreren Seiten
// nennt der Text die Seite. Hat eine Zeile eine Rückfrage der Gegenprüfung, steht sie in einer Spalte dahinter. Diese Datei geht danach an `/api/import/readings/plan` wie eine eigene Tabelle.
export function readingListCsv(rows: readonly ReadingListRow[], { pages }: { pages: number }): string {
  const images = rows.some((r) => r.fromImage)
  const texts = rows.some((r) => !r.fromImage) || !images
  const checks = rows.some((r) => r.check !== undefined)
  const lows = rows.some((r) => r.lowValue !== undefined)
  const shown = (r: ReadingListRow) => (pages > 1 ? `Seite ${r.page}: ${r.text}` : r.text)
  return csvTemplate([
    [...READING_COLUMNS, ...(lows ? [READING_LOW_COLUMN] : []), ...(texts ? [READING_SOURCE_COLUMN] : []), ...(images ? [READING_READ_COLUMN] : []), ...(checks ? [READING_CHECK_COLUMN] : [])],
    ...rows.map((r) => [
      r.meterNumber, r.meterName, r.unit, r.date, r.value,
      ...(lows ? [r.lowValue ?? ''] : []),
      ...(texts ? [r.fromImage ? '' : shown(r)] : []),
      ...(images ? [r.fromImage ? shown(r) : ''] : []),
      ...(checks ? [r.check ?? ''] : []),
    ]),
  ])
}

// ---------- Die Seiten aus dem Browser ----------

const LAYOUT_UNREADABLE = 'Die Seiten der Liste sind nicht lesbar. Bitte laden Sie die Seite neu und wählen Sie die Datei noch einmal.'
const NO_PAGE = 'Die Datei enthält keine Seite mit Text oder Bild. Bitte wählen Sie ein PDF oder ein Foto der Liste.'

// `layout` (JSON im Feld `layout`): je Seite ihr Text oder `null` für ein Bild aus `images`, in derselben
// Reihenfolge. Ohne Angabe ist jedes Bild eine Seite (ein Foto). Eine Seite ohne Text und ohne Bild fällt weg.
// `total`: die Zahl der Seiten der Liste, auch leerer (für „Seite 2 von 3“ und die Antwort). `shortened`: die Seiten,
// deren Text gekürzt ist, hier oder schon im Browser (JSON im Feld `shortened`); dort können Zeilen fehlen.
export type ReadingListPages = { pages: ReadingListPage[]; total: number; shortened: number[] }
export function listPagesOf(layout: unknown, images: readonly { mimetype: string; buffer: Buffer }[], shortenedInBrowser?: unknown): ReadingListPages | { problem: string } {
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
  const shortened = new Set(pageNumbersOf(shortenedInBrowser).filter((n) => n <= entries.length && typeof entries[n - 1] === 'string'))
  let next = 0
  for (const [i, entry] of entries.entries()) {
    if (entry === null) {
      const img = images[next++]
      if (img) pages.push({ page: i + 1, image: { mimeType: img.mimetype, data: img.buffer.toString('base64') } })
    } else if (typeof entry === 'string') {
      const whole = entry.trim()
      if (whole.length > PAGE_TEXT_MAX) shortened.add(i + 1)
      const text = whole.slice(0, PAGE_TEXT_MAX)
      if (text !== '') pages.push({ page: i + 1, text })
    } else return { problem: LAYOUT_UNREADABLE }
  }
  if (pages.length === 0) return { problem: NO_PAGE }
  return { pages, total: entries.length, shortened: [...shortened].sort((a, b) => a - b) }
}

// Seitenzahlen aus dem Browser: nur ganze Zahlen ab 1, Unlesbares zählt nicht (es ist nur ein Hinweis).
function pageNumbersOf(raw: unknown): number[] {
  if (typeof raw !== 'string' || raw === '') return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((n): n is number => Number.isInteger(n) && n >= 1) : []
  } catch {
    return []
  }
}

// ---------- Ablauf ----------

export type ReadingListProgress = AskProgressEvent & { page: number; pages: number }
// `totalMs`: Zeitlimit für die ganze Liste (Voreinstellung `listTimeLimitMs`).
type ListOptions = Omit<AskOptions, 'onProgress'> & { onProgress?: (event: ReadingListProgress) => void; totalMs?: number; twoTariffs?: boolean }
export type ReadingListExtraction = { csv: string; rows: number; pages: number; dropped: ReadingListDropped[]; shortened: number[] }

// Eine Seite darf so lange dauern wie ein Beleg (TIMEOUT_SECONDS in extract.ts), die ganze Liste eine Stunde, mit
// einem längeren Zeitlimit unter „Erweitert“ so lange wie eine Seite. Sonst wären es bei 30 Seiten zehn Stunden.
const LIST_TIME_LIMIT_SECONDS = 3600
const listTimeLimitMs = (ai: AiSettings): number => Math.max(LIST_TIME_LIMIT_SECONDS, ai.timeoutSeconds ?? 0) * 1000
const duration = (ms: number): string => (ms >= 60_000 ? `${Math.round(ms / 60_000)} Minuten` : `${Math.max(1, Math.round(ms / 1000))} Sekunden`)

// Seite für Seite: Text als Text, ein Bild an den Anbieter für Fotos und Scans (ai/index.ts wählt ihn). Scheitert
// eine Seite, scheitert das Lesen; eine halbe Liste ergäbe still fehlende Stände. Ebenso nach dem Zeitlimit der Liste.
export async function extractReadingList({ pages, total, shortened }: ReadingListPages, settings: { ai: AiSettings }, { signal, stats, onProgress, totalMs = listTimeLimitMs(settings.ai), twoTariffs = false }: ListOptions = {}): Promise<ReadingListExtraction> {
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), totalMs)
  const combined = signal ? AbortSignal.any([signal, limit.signal]) : limit.signal
  const late = () => providerError(`Das Lesen der Liste hat länger als ${duration(totalMs)} gedauert und wurde abgebrochen. Bitte teilen Sie die Liste auf oder wählen Sie ein schnelleres Modell.`, { reason: 'timeout' })
  const rows: ReadingListRow[] = []
  const dropped: ReadingListDropped[] = []
  const { prompt, schema } = readingListRequest(twoTariffs)
  try {
    for (const p of pages) {
      if (limit.signal.aborted) throw late()
      const where = total > 1 ? ` Dies ist Seite ${p.page} von ${total}.` : ''
      const request = 'text' in p
        ? { prompt: `${prompt}${where}\n\n--- TEXT DER LISTE ---\n${p.text}`, schema }
        : { prompt: `${prompt}${where}\n\nDie Liste ist als Bild angehängt.`, images: [p.image], schema }
      let answer: Record<string, unknown>
      try {
        answer = await ask(settings, 'readingList', request, { signal: combined, stats, onProgress: onProgress && ((e) => onProgress({ ...e, page: p.page, pages: total })) })
      } catch (err) {
        if (limit.signal.aborted && !signal?.aborted) throw late()
        throw err
      }
      const read = readingListFromAnswer(answer, p.page, 'text' in p ? p.text : undefined, twoTariffs)
      rows.push(...read.rows)
      dropped.push(...read.dropped)
    }
  } finally {
    clearTimeout(timer)
  }
  return { csv: readingListCsv(rows, { pages: total }), rows: rows.length, pages: total, dropped, shortened }
}
