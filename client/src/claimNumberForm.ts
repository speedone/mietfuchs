// Die Nummer einer Forderung im Fenster der Forderung und im Druckfenster (#1250), ohne DOM. Regeln in shared/claimNumber.ts.
import { purposeNumber, sameClaimNumber, type TakenClaimNumber } from '../../shared/claimNumber.ts'

export const CLAIM_NUMBER_HINT = 'Freiwillig, etwa wenn Sie die Forderung in einem anderen Programm einbuchen. Das Schreiben und die Zahlungserinnerung nennen dann dieselbe Nummer. Eine Rechnung mit Umsatzsteuer wird daraus nicht.'
export const CLAIM_NUMBERS_UNKNOWN = 'Ob die Nummer schon vergeben ist, ließ sich nicht prüfen.'

type Self = { tenancyId: string; designation: string | null }
// Wer die Nummer schon hat, ohne Sperre: Sie kann aus einem anderen Programm kommen. `siblings`: die übrigen Forderungen
// desselben Schreibens mit dem, was gerade im Fenster steht.
export function claimNumberDuplicate(number: string, self: Self, taken: readonly TakenClaimNumber[], siblings: readonly { designation: string; label: string; number: string }[] = []): string | null {
  const sibling = siblings.find((s) => s.designation !== self.designation && sameClaimNumber(s.number, number))
  const here = new Set(siblings.map((s) => s.designation))
  const other = sibling ? undefined : taken.find((n) => sameClaimNumber(n.number, number) && !(n.tenancyId === self.tenancyId && (n.designation === self.designation || here.has(n.designation))))
  if (!sibling && !other) return null
  const place = other ? [other.tenantName, other.unitName, other.propertyName].filter((x) => x !== '').join(', ') : ''
  const who = sibling ? `die Forderung „${sibling.label}“` : other?.label ? `die Forderung „${other.label}“ (${place})` : `eine gelöschte Forderung (${place})`
  return `Diese Nummer hat schon ${who}. Sie können sie trotzdem verwenden, eindeutig ist sie dann nicht.`
}

// Warum die Nummer nicht im Verwendungszweck steht, obwohl genau eine der Forderungen eine hat.
export function claimNumberPurposeNote(numbers: readonly string[]): string | null {
  const given = numbers.filter((n) => n.trim() !== '')
  if (given.length > 1) return 'Im Verwendungszweck steht keine Nummer, weil mehrere Forderungen eine haben. Im Schreiben steht jede in ihrer Zeile.'
  if (given.length === 0 || purposeNumber(given[0]) !== null) return null
  return 'Diese Nummer steht im Schreiben, aber nicht im Verwendungszweck: Eine Überweisung überträgt nicht alle ihre Zeichen, oder der Kontoauszug läse sie als Miete oder Kaution.'
}
