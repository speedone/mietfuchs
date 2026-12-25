// Ein erkannter Zählerstand aus der KI-Auswertung (Schuhkarton, #149), wie ihn der Eingang und Kosten zur
// Prüfung zeigen (#490). Der Vorschlag entsteht aus der Antwort des Modells, dem Aufnahmedatum des Fotos und den
// Zählern des Objekts; erst eine Eingabe des Nutzers macht daraus einen eigenen Stand am Eintrag der Warteschlange.
import type { Meter, MeterReadingExtraction, Reading } from './types'
import { autoMatchMeter, scoreReading } from './triage'
import { parseQuantity } from './costForm'
import { singleStandHint, standKind } from '../../shared/tariffs.ts'
import { localDay } from '../../shared/today.ts'
import { isStandProblem, parseTariffs, type Stand } from './tariffInput'

export type ReadingCandidate = {
  meterNumber: string
  value: string
  date: string // YYYY-MM-DD
  hasDate: boolean
  matchedMeterId: string
  replacement: boolean
  oldEndValue: string
  // Der Stand NT bei zwei Tarifen (#1023); `value` und `oldEndValue` sind dann der Stand HT. Ein Foto liefert ihn nie
  lowValue?: string
  oldEndLowValue?: string
  checked: boolean
}

// Zählerstände lesen wie jede Menge (#149): „1.234“ ist 1234 und nicht 1,234. Ein leeres Feld ist
// kein Wert.
export const parseNum = (s: string): number | null => parseQuantity(s)
// Und so ins Feld schreiben, dass dasselbe wieder herauskommt: Als „1.234“ stünde 1,234 m³ da und
// würde als 1234 gelesen.
export const quantityInput = (n: number): string => n.toLocaleString('de-DE', { useGrouping: false, maximumFractionDigits: 6 })

const todayISO = () => localDay(new Date())

// Der Vorschlag aus der Antwort des Modells: Zähler nach der gelesenen Nummer, Datum vom Bild, sonst aus dem Foto,
// sonst heute; angehakt, solange die Ampel nicht rot ist.
// Das Datum aus der Auswertung als Kalendertag 'JJJJ-MM-TT' oder `null`: Der Server nimmt als Ablesedatum nur einen
// Tag, den es gibt. Deutsch geschrieben (12.03.2025) wird umgewandelt, alles andere gilt als nicht erkannt.
function imageDay(text: string | null | undefined): string | null {
  const t = (text ?? '').trim()
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t)
  const iso = german ? `${german[3]}-${(german[2] ?? '').padStart(2, '0')}-${(german[1] ?? '').padStart(2, '0')}` : t
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null
}

export function initialCandidate(r: MeterReadingExtraction, exifDate: string | null, meters: Meter[], readings: Reading[]): ReadingCandidate {
  const matchedMeterId = autoMatchMeter(r.meterNumber ?? null, meters) ?? ''
  const value = r.value ?? null
  const onImage = imageDay(r.dateOnImage)
  const matched = { matchedMeterId, date: onImage || exifDate || todayISO() }
  // Zwei Tarife: Welchen der beiden Stände das Foto zeigt, ist offen; verglichen und geraten wird deshalb nichts
  if (candidateTariffs(matched, meters, readings).both) {
    return {
      meterNumber: r.meterNumber ?? '', value: value != null ? quantityInput(value) : '', ...matched,
      hasDate: !!(onImage || exifDate), replacement: false, oldEndValue: '', checked: false,
    }
  }
  const sc = scoreReading({
    meterNumber: r.meterNumber ?? null,
    value,
    hasDate: !!(onImage || exifDate),
    matchedMeterId: matchedMeterId || null,
    readings,
  })
  return {
    meterNumber: r.meterNumber ?? '',
    value: value != null ? quantityInput(value) : '',
    date: onImage || exifDate || todayISO(),
    hasDate: !!(onImage || exifDate),
    matchedMeterId,
    replacement: sc.replacementGuess,
    oldEndValue: sc.suggestedOldEndValue != null ? quantityInput(sc.suggestedOldEndValue) : '',
    checked: sc.level !== 'rot',
  }
}

// Welche Felder zwei Stände brauchen: `both` die Ablesung, `oldEnd` beim Zählerwechsel der Endstand des alten Zählers.
// `hint`: Vor der Umstellung oder dem Wechsel gibt es nur einen Wert, der Satz sagt welchen.
export type CandidateTariffs = { both: boolean; oldEnd: boolean; hint?: string }
const ONE_TARIFF: CandidateTariffs = { both: false, oldEnd: false }
export function candidateTariffs(r: Pick<ReadingCandidate, 'matchedMeterId' | 'date'>, meters: readonly Meter[], readings: readonly Reading[]): CandidateTariffs {
  const meter = meters.find((m) => m.id === r.matchedMeterId)
  if (!meter?.twoTariffs) return ONE_TARIFF
  const own = readings.filter((x) => x.meterId === meter.id)
  const kind = standKind(meter, r.date, own)
  const hint = singleStandHint(kind)
  return { both: kind.kind === 'both', oldEnd: kind.kind === 'both', ...(hint !== null ? { hint } : {}) }
}

// Ein Stand aus einem oder zwei Feldern; `null`, wenn etwas fehlt oder keine Zahl ist.
function standOf(value: string, low: string | undefined, both: boolean): Stand | null {
  if (!both) {
    const n = parseNum(value)
    return n === null ? null : { value: n }
  }
  const stand = parseTariffs(value, low ?? '')
  return stand === null || isStandProblem(stand) ? null : stand
}

export function scoreCandidate(r: ReadingCandidate, readings: Reading[], tariffs: CandidateTariffs = ONE_TARIFF): ReturnType<typeof scoreReading> {
  const stand = standOf(r.value, r.lowValue, tariffs.both)
  if (tariffs.both && stand === null) return { level: 'rot', reasons: ['Zähler mit zwei Tarifen: Stand HT und Stand NT eintragen'], replacementGuess: false, suggestedOldEndValue: null }
  return scoreReading({ meterNumber: r.meterNumber || null, value: stand?.value ?? null, hasDate: r.hasDate, matchedMeterId: r.matchedMeterId || null, readings })
}

// Was an POST /api/readings geht, oder `null`, wenn etwas fehlt (Zähler, Stand, beim Wechsel der Endstand des alten).
type ReadingBody = Stand & { meterId: string; date: string; replacement?: true; oldEndValue?: number; oldEndLowValue?: number }
export function readingBody(r: ReadingCandidate, tariffs: CandidateTariffs = ONE_TARIFF): ReadingBody | null {
  const stand = standOf(r.value, r.lowValue, tariffs.both)
  if (!r.matchedMeterId || stand === null) return null
  const body = { meterId: r.matchedMeterId, date: r.date, ...stand }
  if (!r.replacement) return body
  const oldEnd = standOf(r.oldEndValue, r.oldEndLowValue, tariffs.oldEnd)
  if (oldEnd === null) return null
  return { ...body, replacement: true, oldEndValue: oldEnd.value, ...(oldEnd.lowValue !== undefined ? { oldEndLowValue: oldEnd.lowValue } : {}) }
}

// ---------- EXIF-Datum (best effort) ----------
// Liest das Aufnahmedatum (DateTimeOriginal) aus dem JPEG, damit der Nutzer das Ablesedatum nicht
// tippen muss. Schlägt es fehl, greift im Aufrufer der Fallback „heute“. Bewusst minimal gehalten.
export async function readExifDate(file: File): Promise<string | null> {
  if (!/jpe?g/i.test(file.type)) return null
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer()
    const view = new DataView(buf)
    if (view.getUint16(0) !== 0xffd8) return null
    let offset = 2
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset)
      if ((marker & 0xff00) !== 0xff00) break
      const size = view.getUint16(offset + 2)
      if (marker === 0xffe1 && view.getUint32(offset + 4) === 0x45786966 /* 'Exif' */) {
        return parseExifDate(view, offset + 10)
      }
      offset += 2 + size
    }
  } catch {
    /* best effort, das Datum ist optional */
  }
  return null
}

function parseExifDate(view: DataView, tiffStart: number): string | null {
  const little = view.getUint16(tiffStart) === 0x4949
  const u16 = (o: number) => view.getUint16(o, little)
  const u32 = (o: number) => view.getUint32(o, little)
  const findTag = (ifd: number, tag: number): number | null => {
    const count = u16(ifd)
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12
      if (u16(entry) === tag) return entry
    }
    return null
  }
  const readAscii = (entry: number): string => {
    const len = u32(entry + 4)
    const at = len > 4 ? tiffStart + u32(entry + 8) : entry + 8
    let s = ''
    for (let i = 0; i < len - 1; i++) s += String.fromCharCode(view.getUint8(at + i))
    return s
  }
  const ifd0 = tiffStart + u32(tiffStart + 4)
  const candidates: number[] = []
  const exifPtr = findTag(ifd0, 0x8769) // ExifIFD-Zeiger
  if (exifPtr) {
    const dto = findTag(tiffStart + u32(exifPtr + 8), 0x9003) // DateTimeOriginal
    if (dto) candidates.push(dto)
  }
  const dt = findTag(ifd0, 0x0132) // DateTime
  if (dt) candidates.push(dt)
  for (const c of candidates) {
    const m = readAscii(c).match(/^(\d{4}):(\d{2}):(\d{2})/) // "YYYY:MM:DD HH:MM:SS"
    if (m) return `${m[1]}-${m[2]}-${m[3]}`
  }
  return null
}
