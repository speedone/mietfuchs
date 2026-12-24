// Nummer einer sonstigen Forderung (#1250), freiwillig: Das Schreiben zur Forderung und die Zahlungserinnerung nennen sie,
// damit sich die Forderung in einem anderen Programm einbuchen lässt. Ein eigener Kreis mit dem Kürzel „F“ neben den
// Rechnungsnummern (invoiceNumber.ts, Kürzel B, H, D, K): Das Schreiben ist keine Rechnung mit Umsatzsteuer.
//
// Der Vorschlag kommt wie dort aus dem Zeitpunkt und nicht aus einer Zähltabelle, `F-JJJJMMTT-hhmmss`. So wird die Nummer
// einer gelöschten Forderung nie von selbst wieder vergeben. Jede andere Form ist erlaubt.
import { epcText } from './epcQr.ts'
import { hasInvisible } from './reportViews.ts'

export const CLAIM_NUMBER_MAX = 40

// Die gespeicherte Nummer. Der Schlüssel nennt auch das Mietverhältnis: Wird eine Kleinreparatur umgeordnet, geht sie nicht mit.
export type ClaimNumber = { tenancyId: string; designation: string; number: string }
// Eine vergebene Nummer für Vorschlag und Hinweis (GET /api/claim-numbers), über alle Objekte. `label` ist `null`, wenn es
// die Forderung nicht mehr gibt.
export type TakenClaimNumber = ClaimNumber & { tenantName: string; unitName: string; propertyName: string; label: string | null }

export const claimNumberOf = (text: string): string => text.trim().replace(/\s+/g, ' ')
export function claimNumberProblem(text: string): string | null {
  // Zeilenumbrüche und Tabulatoren am Rand sind weg, dazwischen ein Leerzeichen; geprüft wird, was gespeichert würde.
  const number = claimNumberOf(text)
  if (number === '') return null
  if ([...number].length > CLAIM_NUMBER_MAX) return `Die Nummer hat höchstens ${CLAIM_NUMBER_MAX} Zeichen.`
  if (hasInvisible(number)) return 'In der Nummer steht ein Zeichen, das nicht zu sehen ist. Bitte tippen Sie sie neu ein.'
  return /[\p{L}\p{N}]/u.test(number) ? null : 'Die Nummer braucht einen Buchstaben oder eine Ziffer.'
}

const compared = (number: string): string => claimNumberOf(number).normalize('NFC').toLowerCase()
export const sameClaimNumber = (a: string, b: string): boolean => compared(a) !== '' && compared(a) === compared(b)

const pad = (n: number): string => String(n).padStart(2, '0')
// Tag und Uhrzeit von `now` nach der Uhr des Rechners; ist die Nummer vergeben, die nächste freie Sekunde. Gezählt wird in
// UTC-Feldern, damit keine Zeitumstellung dazwischenkommt.
export function suggestedClaimNumber(now: Date, taken: readonly string[]): string {
  const used = new Set(taken.map(compared))
  for (let ms = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()); ; ms += 1000) {
    const d = new Date(ms)
    const number = `F-${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`
    if (!used.has(compared(number))) return number
  }
}
// Nur diese Form ist lang und eigen genug, um eine Forderung im Kontoauszug für sich zu nennen (bank/purposeClaims.ts); eine
// „12“ aus einem anderen Programm steht auch in „Miete 12/2026“.
export const isOwnClaimNumber = (number: string): boolean => /^F-\d{8}-\d{6}$/i.test(number)

// Die Nummer, wie sie in den Verwendungszweck darf, sonst `null`: nur Zeichen einer Überweisung (sonst stünde dort eine andere)
// und kein Wort, an dem der Kontoauszug Miete oder Kaution erkennt.
export function purposeNumber(number: string | undefined): string | null {
  const text = claimNumberOf(number ?? '')
  return text !== '' && epcText(text) === text && !/kaution|miet|pacht/i.test(text) ? text : null
}
