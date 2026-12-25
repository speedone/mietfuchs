// Beträge, Tage und Zeiträume, wie sie in gewachsenen Tabellen stehen (#1024). Was zwei Lesarten hat, wird genannt und nicht
// gedeutet: „03/04/2025“ fragt die Vorschau nach, „1,200“ entscheiden die übrigen Beträge der Tabelle.
import { ambiguousComma, ambiguousNumber, ambiguousThousands, parseAmbiguousNumber, numberStyleEvidence, parseNumberDe, type NumberStyle } from '../../../shared/numbers.ts'
import { NAMES } from '../bank/purposeMonth.ts'
import { fold, parseDay } from './tableText.ts'

const monthNumber = (name: string): number | undefined => (Object.hasOwn(NAMES, fold(name)) ? NAMES[fold(name)] : undefined)

type Problem = { problem: string }

// ---------- Beträge ----------

// Vorzeichen und Ziffern: „-54,00“, „54,00-“, „(54,00)“, „54,00 €“, „EUR 54“, „54,-“
function signed(raw: string): { negative: boolean; digits: string } {
  let text = raw.trim().replace(/−/g, '-').replace(/€|\beuro?\b/gi, '').replace(/\s/g, '').replace(/(\d)[,.](?:-{1,2}|[\u2013\u2014])$/, '$1')
  let negative = false
  const bracket = /^\((.+)\)$/.exec(text)
  if (bracket) [negative, text] = [true, bracket[1] ?? '']
  const sign = /^([+-])(.+)$/.exec(text) ?? /^(.+?)([+-])$/.exec(text)
  if (sign && !bracket) {
    const [a, b] = [sign[1] ?? '', sign[2] ?? '']
    const lead = a === '+' || a === '-'
    negative = (lead ? a : b) === '-'
    text = lead ? b : a
  }
  return { negative, digits: text }
}
// Welche Schreibweise die Tabelle beweist; `null` ohne Beweis oder bei Widerspruch
export function amountStyle(cells: readonly string[]): NumberStyle | null {
  const found = new Set(cells.map((c) => numberStyleEvidence(signed(c).digits)).filter((s) => s !== null))
  return found.size === 1 ? [...found][0] ?? null : null
}
// Manche Programme schreiben jeden Betrag mit drei Nachkommastellen („850.000“ für 850 €): `cents`
export type AmountStyle = NumberStyle | 'cents'
const THREE_PLACES = /^(?:\d+|\d{1,3}(?:([.,])\d{3})+)([.,])\d{3}$/
// Dazu, ob gefragt werden muss (#1018): Trägt jeder Betrag genau drei Stellen, kann „850.000“ beides heißen. Ein Betrag ohne sie
// („850“) schließt feste Stellen aus, „1200.000“, „0.500“ und „1.850,000“ beweisen sie, und „1.234“ hat keine Cent.
export function amountStyleOf(cells: readonly string[]): { style: AmountStyle | null; asks: boolean; sample: string | null } {
  const found = cells.map((c) => ({ c: c.trim(), digits: signed(c).digits })).filter((x) => /^\d[\d.,]*$/.test(x.digits))
  const three = found.map((x) => THREE_PLACES.exec(x.digits))
  const [first] = three
  const fixed = first && found.every((x) => x.digits.endsWith('0')) && three.every((m) => m !== null && m[1] !== m[2] && m[2] === first[2])
  if (!fixed) return { style: amountStyle(cells), asks: false, sample: null }
  const proven = found.some((x, i) => three[i]?.[1] !== undefined || /^(?:0|\d{4,})[.,]/.test(x.digits))
  return proven ? { style: 'cents', asks: false, sample: null } : { style: null, asks: true, sample: found[0]?.c ?? null }
}
const thousandsStyle = (sample: string): NumberStyle => (signed(sample).digits.includes(',') ? 'technical' : 'german')
// Beide Lesarten am Beispiel, als Antworten der Rückfrage, und was die Antwort bedeutet
export function amountChoices(sample: string): { value: string; label: string }[] {
  const label = (style: AmountStyle): string => {
    const read = readAmount(sample, style)
    return 'cents' in read ? `${(read.cents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : sample
  }
  return [{ value: 'thousands', label: label(thousandsStyle(sample)) }, { value: 'cents', label: label('cents') }]
}
export const chosenStyle = (sample: string, answer: string): AmountStyle => (answer === 'cents' ? 'cents' : thousandsStyle(sample))

export function readAmount(raw: string, style: AmountStyle | null): { cents: number } | Problem {
  const { negative, digits } = signed(raw)
  if (style === 'cents' && THREE_PLACES.test(digits)) {
    const cents = Number(digits.replace(/[.,]/g, '')) / 10
    if (!Number.isInteger(cents)) return { problem: `„${raw.trim()}“ hat drei Stellen nach dem Trennzeichen und ist so kein Betrag in Euro und Cent.` }
    return { cents: negative && cents !== 0 ? -cents : cents }
  }
  // Drei Stellen nach dem Trennzeichen sind keine Cent, also Tausender: Gegen die Schreibweise der übrigen Beträge spricht das
  const clash = (ambiguousThousands(digits) && style === 'technical') || (ambiguousComma(digits) && style !== 'technical')
  if (clash) return { problem: `„${raw.trim()}“ hat drei Stellen nach dem Trennzeichen und ist so kein eindeutiger Betrag. Bitte schreiben Sie ihn mit Cent, zum Beispiel 1.200,00.` }
  const technical = /^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(digits)
  const value = /^[\d.,]+$/.test(digits) ? parseNumberDe(technical ? digits.replace(/,/g, '') : digits) : null
  if (value === null || (!technical && /,\d{3,}$/.test(digits)) || /\.\d{4,}$/.test(digits)) return { problem: `„${raw.trim()}“ ist kein Betrag in Euro. Bitte schreiben Sie ihn als Zahl, zum Beispiel 1.234,56.` }
  const cents = Math.round(value * 100)
  return { cents: negative && cents !== 0 ? -cents : cents }
}

// ---------- Flächen und andere Mengen (#1019) ----------

// „65,5 m²“, „ca. 65.5 qm“, „3 Zi.“: die Zahl ohne Einheit
const bareQuantity = (raw: string): string => raw.trim().replace(/−/g, '-').replace(/^(?:ca|rd)\.?\s*/i, '').replace(/\s*(?:m²|m2|m\^2|qm|quadratmeter|zimmer|zi)\.?$/i, '').replace(/\s/g, '')
export function quantityStyle(cells: readonly string[]): NumberStyle | null {
  const found = new Set(cells.map((c) => numberStyleEvidence(bareQuantity(c))).filter((s) => s !== null))
  return found.size === 1 ? [...found][0] ?? null : null
}
// „65.125“ ist 65125 oder 65,125: Das entscheiden die übrigen Zahlen der Tabelle, sonst ist es keine lesbare Angabe
export function readQuantity(raw: string, style: NumberStyle | null): { value: number } | Problem {
  const text = bareQuantity(raw)
  const unclear = ambiguousNumber(text)
  if (unclear && style === null) return { problem: `„${raw.trim()}“ hat drei Stellen nach dem Trennzeichen und ist nicht eindeutig. Bitte schreiben Sie die Zahl zum Beispiel als 65,5 oder 1200.` }
  const value = !/^\d[\d.,]*$/.test(text) ? null : unclear && style ? parseAmbiguousNumber(text, style) : parseNumberDe(/^\d{1,3}(,\d{3})+\.\d+$/.test(text) ? text.replace(/,/g, '') : text)
  return value === null ? { problem: `„${raw.trim()}“ ist keine Zahl. Bitte schreiben Sie sie zum Beispiel als 65,5.` } : { value }
}

// ---------- Tage ----------

export type DateOrder = 'dayFirst' | 'monthFirst'
const slashed = (raw: string): RegExpExecArray | null => /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(raw.trim().replace(/[ T]0?0:00(:00)?$/, ''))
const fullYear = (year: string): string => (year.length === 2 ? `20${year}` : year)
// Was die Daten mit Schrägstrich beweisen: „31/12/2025“ den Tag zuerst. `asks`: Es gibt solche Daten, und sie beweisen nichts
export function dateOrderOf(cells: readonly string[]): { order: DateOrder | null; asks: boolean; sample: string | null } {
  const found = cells.map((c) => ({ c, m: slashed(c) })).filter((x) => x.m !== null)
  const day = found.some((x) => Number(x.m?.[1]) > 12)
  const month = found.some((x) => Number(x.m?.[2]) > 12)
  const order = day === month ? null : day ? 'dayFirst' : 'monthFirst'
  const open = found.find((x) => x.m?.[1] !== x.m?.[2] && Number(x.m?.[1]) <= 12 && Number(x.m?.[2]) <= 12)
  return { order, asks: order === null && open !== undefined, sample: open?.c ?? null }
}
export function readDay(raw: string, order: DateOrder | null): { day: string } | { ambiguous: true } | Problem {
  const text = raw.trim().replace(/[ T]0?0:00(:00)?$/, '')
  const m = slashed(text)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    const by = a > 12 ? 'dayFirst' : b > 12 ? 'monthFirst' : a === b ? 'dayFirst' : order
    if (by === null) return { ambiguous: true }
    return parseDay(by === 'dayFirst' ? `${a}.${b}.${fullYear(m[3] ?? '')}` : `${b}.${a}.${fullYear(m[3] ?? '')}`)
  }
  const short = /^(\d{1,2}\.\d{1,2}\.)(\d{2})$/.exec(text)
  return parseDay(short ? `${short[1]}20${short[2]}` : text.replace(/^(\d{4})\/(\d{2})\/(\d{2})$/, '$1-$2-$3'))
}

// ---------- Zeiträume ----------

export type PeriodText = { year: number } | { from: string; to: string } | null
const lastDay = (month: string): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
const POINT = String.raw`\d{1,2}\.\d{1,2}\.(?:\d{4}|\d{2})?|\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{4}|\d{4}-\d{2}`
const RANGE = new RegExp(`^(${POINT})\\s*(?:-|–|bis)\\s*(${POINT})$`, 'i')
function monthOf(text: string): string | null {
  const m = /^(\d{1,2})[./](\d{4})$/.exec(text)
  const month = m ? `${m[2]}-${(m[1] ?? '').padStart(2, '0')}` : /^\d{4}-\d{2}$/.test(text) ? text : null
  return month !== null && /-(0[1-9]|1[0-2])$/.test(month) ? month : null
}
// „2025“, „01.01.2025 - 31.12.2025“, „01.07.–31.12.2025“, „01/2025 bis 06/2025“, „03.2025“. Alles andere ergibt `null`: Welcher
// Zeitraum gemeint ist, wählt der Vermieter.
export function readPeriod(raw: string): PeriodText {
  const text = raw.trim()
  if (/^(19|20)\d{2}$/.test(text)) return { year: Number(text) }
  const single = monthOf(text)
  if (single) return { from: `${single}-01`, to: lastDay(single) }
  const range = RANGE.exec(text)
  if (!range) return null
  const [a, b] = [range[1] ?? '', range[2] ?? '']
  const [monthA, monthB] = [monthOf(a), monthOf(b)]
  if (monthA && monthB) return monthA <= monthB ? { from: `${monthA}-01`, to: lastDay(monthB) } : null
  const end = readDay(b, null)
  if (!('day' in end)) return null
  const yearOf = (year: number) => readDay(/\.$/.test(a) ? `${a}${year}` : a, null)
  let start = yearOf(Number(end.day.slice(0, 4)))
  // „01.07. - 30.06.2025“ beginnt im Jahr davor
  if ('day' in start && start.day > end.day && /^\d{1,2}\.\d{1,2}\.$/.test(a)) start = yearOf(Number(end.day.slice(0, 4)) - 1)
  return 'day' in start && start.day <= end.day ? { from: start.day, to: end.day } : null
}

// ---------- Monate ----------

const monthKey = (index: number): string => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
// Der Monat, für den eine Zahlung gilt: „03/2025“, „2025-03“, „März 2025“, „Mrz 25“, „01.03.2025“ (so macht ein Tabellenprogramm
// aus „März 2025“ einen Tag). Ohne Jahr („Dezember“) der nächstliegende um den Tag der Zahlung, sonst nichts; `guessed` nennt das.
export function readMonth(raw: string, paidOn: string): { month: string; guessed?: true } | Problem {
  const text = raw.trim()
  const single = monthOf(text)
  if (single) return { month: single }
  const day = parseDay(text)
  if ('day' in day && day.day.endsWith('-01')) return { month: day.day.slice(0, 7) }
  const named = /^([a-zäöü]+)\.?[\s/.-]*(\d{4}|\d{2})?$/i.exec(text)
  const month = named ? monthNumber(named[1] ?? '') : /^(0?[1-9]|1[0-2])$/.test(text) ? Number(text) : undefined
  if (month === undefined) return { problem: `„${text}“ ist kein einzelner Monat. Bitte schreiben Sie ihn als 03/2025 oder März 2025, oder lassen Sie die Zelle leer.` }
  if (named?.[2]) return { month: `${fullYear(named[2])}-${String(month).padStart(2, '0')}` }
  const year = Number(paidOn.slice(0, 4))
  const paid = year * 12 + Number(paidOn.slice(5, 7)) - 1
  const near = [-12, 0, 12].map((shift) => year * 12 + month - 1 + shift).find((i) => i >= paid - 3 && i <= paid + 1)
  return near === undefined ? { problem: `Zum Monat „${text}“ fehlt das Jahr. Bitte schreiben Sie ihn zum Beispiel als ${String(month).padStart(2, '0')}/${year}.` } : { month: monthKey(near), guessed: true }
}
// „Januar“, „Mrz 25“, „03/2025“: als Spaltenname oder Überschrift
export const isMonthName = (text: string): boolean => 'month' in readMonth(text, '2025-06-15') || monthNumber(/^([a-zäöü]+)\.?$/i.exec(text.trim())?.[1] ?? '') !== undefined
