// Die Forderungen, die ein Verwendungszweck nennt (#1220). Rein. Das Schreiben zur Forderung und sein QR-Code bitten um
// „<Art>: <Grund> vom <Tag>, <Wohnung>“, bei mehreren um „<Art> vom <Tag>, <Art> vom <Tag>, <Wohnung>“ oder „Forderungen laut
// Schreiben vom <Tag>, <Wohnung>“ (client/src/claimLetter.ts, `purposeOf`; wer die Form dort ändert, ändert sie hier). Ein
// langer Grund ist mit „...“ gekürzt. Die Beschriftung der Forderung hat dieselbe Form (server/src/tenantClaims.ts).
//
// Verglichen werden nur Buchstaben und Ziffern: Banken liefern den Zweck groß, ohne Umlaute und mit Umbrüchen mitten im Wort.
// Der Grund ist freier Text („Miete November 2026“); er entscheidet nie über einen Monat der Miete (match.ts).

type Labelled = { designation: string; label: string; openCents: number }

const keyOf = (text: string): string => text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]/g, '').replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u')
const LABEL = /^([^:]+): (.*) vom (\d{2}\.\d{2}\.\d{4})$/s

export function claimsInPurpose<C extends Labelled>(purpose: string, claims: readonly C[]): C[] {
  const text = keyOf(purpose)
  const shortened = purpose.includes('..')
  return claims.filter((c) => {
    const m = LABEL.exec(c.label)
    if (!m) return false
    const kind = keyOf(m[1] ?? '')
    const reason = keyOf(m[2] ?? '')
    const day = `vom${keyOf(m[3] ?? '')}`
    for (let at = text.indexOf(day); at >= 0; at = text.indexOf(day, at + 1)) {
      const before = text.slice(0, at)
      if (before.endsWith(kind + reason) || before.endsWith(kind)) return true
      if (shortened && [...reason].some((_, n) => before.endsWith(kind + reason.slice(0, n)))) return true
    }
    return false
  })
}

// Hat der Zweck die Form eines Schreibens zur Forderung, auch wenn die Forderung nicht (mehr) offen ist?
const CLAIM_FORM = /(?:schaden|schl(?:ü|ue|u)ssel|sonstiges|kleinreparatur|anderen programm)(?::.*)? vom \d{2}\.\d{2}\.\d{4}|forderungen laut schreiben/
export const purposeNamesClaim = (purpose: string): boolean => CLAIM_FORM.test(purpose.toLowerCase().replace(/\s+/g, ' '))
