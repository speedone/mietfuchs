// Zustimmungs- und Klagefrist eines Verlangens nach § 558 BGB (#1178): für welches Verlangen sie noch zählt und in welchem
// Abschnitt es steht. Die Tage selbst rechnet `consentDates` (server/src/rentIncrease.ts). Hier, weil „Demnächst fällig“,
// der Kalender und die Ansichten der Mieterhöhung dieselbe Antwort geben müssen.
import type { RentIncrease, RentIncreaseConsent } from './types.ts'

export type ConsentMissing = 'unanswered' | 'refused' | 'partial'

// Was zur verlangten Miete noch fehlt, `null`, wenn nichts mehr läuft. Klagen kann der Vermieter, „soweit“ der Mieter nicht
// zustimmt (§ 558b Abs. 2 Satz 1 BGB), also gerade nach einer Ablehnung und nach einer teilweisen Zustimmung. Eine Erklärung
// zur Indexmiete braucht keine Zustimmung (§ 557b Abs. 3 BGB).
export function consentMissing(x: Pick<RentIncrease, 'kind' | 'status' | 'receivedOn'> & Partial<Pick<RentIncrease, 'toCents' | 'agreedCents'>>): ConsentMissing | null {
  if (x.kind !== 'comparison' || x.receivedOn === null) return null
  if (x.status === 'sent') return 'unanswered'
  if (x.status === 'refused') return 'refused'
  if (x.status !== 'partial') return null
  return x.agreedCents != null && x.toCents !== undefined && x.agreedCents >= x.toCents ? null : 'partial'
}

// `running`: Die Zustimmungsfrist läuft (bis zum nach § 193 BGB verschobenen Werktag, eine Klage käme zu früh), `suit`: die
// Klagefrist läuft, `lapsed`: auch sie ist vorbei.
export type ConsentStage = 'running' | 'suit' | 'lapsed'
export const consentStage = (c: Pick<RentIncreaseConsent, 'consentEndOnWorkday' | 'suitEnd'>, today: string): ConsentStage =>
  today <= c.consentEndOnWorkday ? 'running' : today <= c.suitEnd ? 'suit' : 'lapsed'
