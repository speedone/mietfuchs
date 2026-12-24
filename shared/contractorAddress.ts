// Die Anschrift eines Dienstleisters aus seinen Rechnungen vorschlagen (#1277). **Ein Vorschlag, nie mehr**: Gespeichert wird
// sie erst, wenn der Vermieter sie gesehen hat. Nennen mehrere Rechnungen verschiedene Anschriften, gilt die der jüngsten, und
// die Oberfläche sagt es: Eine Firma zieht um, eine ältere Rechnung weiß davon nichts.
import { contractorSimilarKey } from './contractors.ts'
import { germanDate } from './law/register.ts'

// `date`: das Rechnungsdatum, 'JJJJ-MM-TT', `null` ohne Angabe. `seller`: wen die E-Rechnung als Verkäufer nennt; an der
// Kostenposition kann ein anderer Name stehen
export type FoundAddress = { address: string; date: string | null; file: string; seller?: string | null }
// Zu jedem Namen aus „Schon erfasst“ und zu jedem Dienstleister ohne Anschrift: was die E-Rechnungen (XML) nennen, welche PDFs
// mit E-Rechnung der Browser noch lesen kann (der Server öffnet keine PDFs) und die jüngste Rechnung, die eine KI lesen könnte.
export type ContractorInvoices = {
  key: string
  name: string
  contractorId: string | null
  addresses: FoundAddress[]
  pdfs: { file: string; date: string | null }[]
  receipt: { file: string; date: string | null; mimeType: string } | null
}
// So viele der jüngsten E-Rechnungen je Name werden gelesen; ein Versorger schickt jeden Monat eine
export const INVOICES_PER_NAME = 5

const compareDate = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? 1 : -1)
export const newestFirst = <T extends { date: string | null }>(list: readonly T[]): T[] => [...list].sort((a, b) => compareDate(a.date, b.date))

// Dieselbe Anschrift, anders geschrieben: „Hauptstr. 7“ und „Hauptstraße 7“, mit und ohne Komma. Zwischen zwei Zahlen bleibt
// ein Leerzeichen, sonst ergäben „Weg 1, 20095 …“ und „Weg 12, 0095 …“ dasselbe.
export const addressKey = (address: string): string => address.normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/str(?:asse|\.|(?=\s*\d))/g, 'str').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/(?<!\d) | (?!\d)/g, '')
// Dieselbe Schreibweise mit Wortgrenzen: „Weg 2“ steht nicht in „Neuweg 2“, „Berlin“ nicht in „Berliner Straße“
export const addressWords = (address: string): string => ` ${address.normalize('NFC').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/str(?:asse|\.|(?=\s*\d))/g, 'str').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
// Ob ein Text die Angabe nennt: ganze Zahlen, „Weg 1“ steht nicht in „Weg 12“
export function mentions(textKey: string, part: string): boolean {
  const key = addressKey(part)
  if (key === '') return false
  const digit = (c: string | undefined) => c !== undefined && /\d/.test(c)
  for (let i = textKey.indexOf(key); i !== -1; i = textKey.indexOf(key, i + 1)) {
    if (!(digit(key[0]) && digit(textKey[i - 1])) && !(digit(key.at(-1)) && digit(textKey[i + key.length]))) return true
  }
  return false
}

export type AddressSuggestion = FoundAddress & { other: { address: string; date: string | null } | null }
export function suggestedAddress(found: readonly FoundAddress[]): AddressSuggestion | null {
  const [first, ...older] = newestFirst(found)
  if (!first) return null
  const other = older.find((f) => addressKey(f.address) !== addressKey(first.address))
  return { ...first, other: other ? { address: other.address, date: other.date } : null }
}
// Nennt der Beleg einen anderen Aussteller als die Zeile, steht er dabei: Die Anschrift ist dann seine
export const issuerText = (name: string, issuer: string | null | undefined): string =>
  issuer && contractorSimilarKey(issuer) !== contractorSimilarKey(name) ? ` Als Aussteller steht dort „${issuer}“.` : ''
export function suggestionText(name: string, s: Pick<AddressSuggestion, 'date' | 'other' | 'seller'>): string {
  const from = (date: string | null) => (date === null ? 'einer Rechnung ohne Datum' : `der Rechnung vom ${germanDate(date)}`)
  return `Aus ${from(s.date)}.${issuerText(name, s.seller)}${s.other ? ` Die Rechnungen nennen verschiedene Anschriften, vorgeschlagen ist die jüngste; in ${from(s.other.date)} steht „${s.other.address}“.` : ''}`
}
