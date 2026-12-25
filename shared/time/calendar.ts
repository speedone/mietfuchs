// Das Innenleben der gemeinsamen Zeitlogik (#1342): Ziffern lesen, Nummer eines Tages, Länge eines Monats.
// **Nur für die Dateien in shared/time.** Alle anderen nehmen day.ts, month.ts, span.ts und measure.ts; ein Wächter
// in server/test/time.test.ts hält das fest.
//
// Ohne `Date`: Die Nummer eines Tages (Tage seit dem 01.01.1970 im gregorianischen Kalender) entsteht aus seinen
// Ziffern. Nichts hängt an einer Uhr, einer Zeitzone oder einer Locale.

// Der Fehler der Zeitlogik bei einem Text, der kein Tag oder Monat ist, und bei einem Tag außerhalb der Jahre 0000 bis
// 9999. Ein `RangeError`, damit er sich liest wie bisher; mit eigenem Namen, damit die Oberfläche genau ihn auffangen kann
// (`readableOr` in day.ts) und keinen anderen.
export class UnreadableDate extends RangeError {
  constructor(message: string) {
    super(message)
    this.name = 'UnreadableDate'
  }
}

const DIGITS: readonly string[] = Array.from({ length: 100 }, (_, i) => String(i).padStart(2, '0'))
const two = (n: number): string => DIGITS[n] ?? String(n)

const LENGTHS: readonly number[] = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
// Tage eines Monats (1 bis 12): 28 bis 31, im Februar eines Schaltjahres 29.
export function monthLength(year: number, month: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28
  return LENGTHS[month - 1] ?? NaN
}

// Tage eines Zyklus von 400 Jahren, und die vom 01.03. des Jahres −400 bis zum 01.01.1970. Gezählt wird ab dem Jahr
// −400, damit keine Zwischengröße negativ wird und ganzzahlig geteilt werden kann (`| 0`).
const DAYS_400_YEARS = 146097
const EPOCH_SHIFT = 719468 + DAYS_400_YEARS

// Die Nummer des Tages aus Jahr, Monat (1 bis 12) und Tag als Zahlen. Gerechnet in Jahren, die am 1. März beginnen:
// Der Schalttag liegt dann am Ende, und die Tage vor einem Monat sind eine Formel. Der Tag darf überlaufen.
export function dayNumberOf(year: number, month: number, day: number): number {
  const y = (month <= 2 ? year - 1 : year) + 400
  const era = (y / 400) | 0
  const yearOfEra = y - era * 400
  const dayOfYear = (((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) | 0) + day - 1
  return era * DAYS_400_YEARS + yearOfEra * 365 + (yearOfEra >> 2) - ((yearOfEra / 100) | 0) + dayOfYear - EPOCH_SHIFT
}

// Jahr, Monat und Tag eines Textes 'JJJJ-MM-TT' als eine Zahl (JJJJMMTT); −1 für jeden anderen Text.
function fields(d: unknown): number {
  if (typeof d !== 'string' || d.length !== 10 || d.charCodeAt(4) !== 45 || d.charCodeAt(7) !== 45) return -1
  const c0 = d.charCodeAt(0) - 48, c1 = d.charCodeAt(1) - 48, c2 = d.charCodeAt(2) - 48, c3 = d.charCodeAt(3) - 48
  const c5 = d.charCodeAt(5) - 48, c6 = d.charCodeAt(6) - 48, c8 = d.charCodeAt(8) - 48, c9 = d.charCodeAt(9) - 48
  // Jede Stelle muss eine Ziffer sein; `>>> 0` macht aus einer negativen Zahl eine große.
  if ((c0 >>> 0) > 9 || (c1 >>> 0) > 9 || (c2 >>> 0) > 9 || (c3 >>> 0) > 9 || (c5 >>> 0) > 9 || (c6 >>> 0) > 9 || (c8 >>> 0) > 9 || (c9 >>> 0) > 9) return -1
  return (c0 * 1000 + c1 * 100 + c2 * 10 + c3) * 10000 + (c5 * 10 + c6) * 100 + c8 * 10 + c9
}
const isReal = (year: number, month: number, day: number): boolean => month >= 1 && month <= 12 && day >= 1 && day <= monthLength(year, month)

// Ein Text 'JJJJ-MM-TT', den es im Kalender gibt.
export function isRealDay(value: unknown): value is string {
  const f = fields(value)
  return f >= 0 && isReal((f / 10000) | 0, ((f / 100) | 0) % 100, f % 100)
}

// Ein Text 'JJJJ-MM-TT' mit Monat 01 bis 12 und Tag 01 bis 31: genau die Texte, die `dayNumber` zählt.
export function isCountable(value: unknown): value is string {
  const f = fields(value)
  const month = ((f / 100) | 0) % 100
  return f >= 0 && month >= 1 && month <= 12 && f % 100 >= 1 && f % 100 <= 31
}

// Gemerkt wie bisher `toUTC` in calc.ts und monthRate.ts (#651): Der Kern fragt dieselben Texte (Einzug, Auszug,
// Grenzen des Zeitraums) zehntausendfach, und das Nachsehen kostet gemessen die Hälfte des Lesens der zehn Zeichen. Der
// Wert hängt nur am Text. Begrenzt, damit ein lange laufender Server nicht wächst; beim Überlauf wird geleert, das
// Ergebnis bleibt dasselbe.
const NUMBERS = new Map<string, number>()
const NUMBERS_MAX = 20000
// Die Texte der richtigen Form, deren Tag es nicht gibt ('2025-02-30'): Sie rechnen mit, ihr Text darf aber in kein
// Ergebnis (`canonical`). Fast immer leer. Nie geleert, damit ein gemerkter Text sicher erkannt bleibt; läuft die
// Liste voll, wird stattdessen jeder Text neu geschrieben.
const ODD = new Set<string>()
const ODD_MAX = 1000
let oddFull = false

// Die Nummer eines Tages. Wirft bei jedem Text, der nicht die Form 'JJJJ-MM-TT' hat, und bei einem Monat außerhalb von
// 01 bis 12 oder einem Tag außerhalb von 01 bis 31; einen Tag in diesen Grenzen, den es nicht gibt, zählt sie weiter
// wie der bisherige Kern (der 30. Februar ist der 2. März).
export function dayNumber(d: string): number {
  const hit = NUMBERS.get(d)
  if (hit !== undefined) return hit
  const f = fields(d)
  if (f < 0) throw new UnreadableDate(`Kein Datum der Form JJJJ-MM-TT: „${String(d)}“.`)
  const year = (f / 10000) | 0
  const month = ((f / 100) | 0) % 100
  const day = f % 100
  // Überlauf nur, wo Tag und Monat für sich möglich sind (30.02., 31.04.), nach derselben Regel wie das Lesen an der
  // Grenze (#1374, readableDays.ts): Ein Monat 13 oder ein Tag 0 ist kein verrutschter Tag, sondern keiner.
  if (!isCountable(d)) throw new UnreadableDate(`Kein Datum: „${d}“ hat einen Monat oder Tag, den es nicht gibt.`)
  const value = dayNumberOf(year, month, day)
  if (!isReal(year, month, day)) {
    if (ODD.size >= ODD_MAX) oddFull = true
    else ODD.add(d)
  }
  if (NUMBERS.size >= NUMBERS_MAX) NUMBERS.clear()
  NUMBERS.set(d, value)
  return value
}

const FIRST = dayNumberOf(0, 1, 1)
const LAST = dayNumberOf(9999, 12, 31)
// Der Tag zu einer Nummer, die Umkehrung von `dayNumber`. Wirft bei allem, was kein Tag der Jahre 0000 bis 9999 ist.
export function dayOf(n: number): string {
  if (!Number.isInteger(n) || n < FIRST || n > LAST) throw new UnreadableDate(`Kein Tag: ${n} lässt sich nicht als Datum schreiben.`)
  const z = n + EPOCH_SHIFT
  const era = (z / DAYS_400_YEARS) | 0
  const dayOfEra = z - era * DAYS_400_YEARS
  const yearOfEra = ((dayOfEra - ((dayOfEra / 1460) | 0) + ((dayOfEra / 36524) | 0) - ((dayOfEra / 146096) | 0)) / 365) | 0
  const dayOfYear = dayOfEra - (365 * yearOfEra + (yearOfEra >> 2) - ((yearOfEra / 100) | 0))
  const marchMonth = ((5 * dayOfYear + 2) / 153) | 0
  const day = dayOfYear - (((153 * marchMonth + 2) / 5) | 0) + 1
  const month = marchMonth < 10 ? marchMonth + 3 : marchMonth - 9
  const year = yearOfEra + era * 400 - 400 + (month <= 2 ? 1 : 0)
  return `${year >= 1000 ? year : String(year).padStart(4, '0')}-${two(month)}-${two(day)}`
}

// Der Text eines Tages, wie der Kalender ihn schreibt; `n` ist seine Nummer (`dayNumber(d)`, vorher gerechnet). Für
// einen Tag, den es gibt, der Text selbst.
export function canonical(d: string, n: number): string {
  if (ODD.size === 0) return d
  return oddFull || ODD.has(d) ? dayOf(n) : d
}

// Ein Monat 'JJJJ-MM' als laufende Zahl (Jahr × 12 + Monat − 1). Wirft bei jedem anderen Text und bei einem Monat
// außerhalb von 01 bis 12.
export function monthIndex(m: string): number {
  if (typeof m === 'string' && m.length === 7 && m.charCodeAt(4) === 45) {
    const c0 = m.charCodeAt(0) - 48, c1 = m.charCodeAt(1) - 48, c2 = m.charCodeAt(2) - 48, c3 = m.charCodeAt(3) - 48
    const month = (m.charCodeAt(5) - 48) * 10 + m.charCodeAt(6) - 48
    if ((c0 >>> 0) <= 9 && (c1 >>> 0) <= 9 && (c2 >>> 0) <= 9 && (c3 >>> 0) <= 9 && ((m.charCodeAt(5) - 48) >>> 0) <= 9 && ((m.charCodeAt(6) - 48) >>> 0) <= 9 && month >= 1 && month <= 12) {
      return (c0 * 1000 + c1 * 100 + c2 * 10 + c3) * 12 + month - 1
    }
  }
  throw new UnreadableDate(`Kein Monat der Form JJJJ-MM: „${String(m)}“.`)
}
// Erster und letzter Tag eines Monats als Nummern, gemerkt wie die Tage (bisher `monthBounds` in monthRate.ts):
// Mietkonto, Tilgung und Steuer fragen dieselben Monate zehntausendfach. Wirft wie `monthIndex`.
const BOUNDS = new Map<string, { readonly first: number; readonly last: number }>()
export function monthBounds(m: string): { readonly first: number; readonly last: number } {
  const hit = BOUNDS.get(m)
  if (hit !== undefined) return hit
  const index = monthIndex(m)
  const year = (index / 12) | 0
  const first = dayNumberOf(year, index - year * 12 + 1, 1)
  const value = { first, last: first + monthLength(year, index - year * 12 + 1) - 1 }
  if (BOUNDS.size >= NUMBERS_MAX) BOUNDS.clear()
  BOUNDS.set(m, value)
  return value
}
export function monthText(index: number): string {
  const year = Math.floor(index / 12)
  if (!Number.isInteger(index) || year < 0 || year > 9999) throw new UnreadableDate(`Kein Monat: ${index} lässt sich nicht als Monat schreiben.`)
  return `${year >= 1000 ? year : String(year).padStart(4, '0')}-${two(index - year * 12 + 1)}`
}
export const dayText = (monthIndexOf: number, day: number): string => `${monthText(monthIndexOf)}-${two(day)}`
