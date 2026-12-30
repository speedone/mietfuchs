// Rückgaben erkennen (#1512): eine Lastschrift, die nicht eingelöst oder der widersprochen wurde, und eine Überweisung, die
// zurückging. Rein. Zwei Fragen: Sagt die Bank, dass ein Umsatz eine Rückgabe ist, und welche frühere Zahlung ging zurück?
//
// Quelle der Kennungen: Deutsche Kreditwirtschaft, DFÜ-Abkommen, Anlage 3 „Spezifikation der Datenformate“, Version 3.5,
// gültig ab 21.11.2021, gelesen am 29.12.2026:
// - Anhang 1 (Geschäftsvorfallcode → ISO Bank Transaction Code): 108 und 109 SEPA-Lastschrift Rückbelastung (Firmen, Basis),
//   Soll, PMNT/IDDT/UPDD; 193 Reversal, PMNT/IDDT/RCDD; 159 und 160 Rückbuchung einer unanbringlichen oder zurückgerufenen
//   (Echtzeit-)Überweisung, Soll PMNT/RCDT bzw. RRCT/RRTN, Haben PMNT/ICDT bzw. IRCT/RRTN; 181 und 184 Wiedergutschrift
//   einer Lastschrift, Haben, PMNT/RDDT/UPDD. 201 und 202 (Auslandszahlung) sind nur mit XRTN eine Rückgabe, die Nummer allein nicht.
// - Teil 4 (camt), 4.2.15: `BkTxCd/Prtry/Cd` trägt „NRTI+109++901“ oder nur „109“ und ist auf beiden Ebenen Pflicht, `Domn`
//   freiwillig; 4.2.26: `RtrInf` steht nur bei Rückgaben; `RvslInd` meint ein Storno und ist nicht vorgeschrieben;
//   4.2.15.4: Die Beteiligten werden bei einer Rückgabe nicht gedreht; Beispiel 3 dort: Das Entgelt der Banken steckt im Betrag.
// - Teil 5 (MT940): Buchungsschlüssel NRTI („Returned item“) in :61:, der Geschäftsvorfallcode vorn in :86:; hinter SVWZ+
//   steht „REJECT“, „RETURN/REFUND“ oder „RUECKLASTSCHRIFT“.
import type { ReturnReference } from './purposeMonth.ts'

const RETURN_GVC = new Set(['108', '109', '159', '160', '181', '184', '193'])
// ISO 20022, SubFamily unter PMNT: „Reversal due to …“ Return/Unpaid Direct Debit, Payment Return, Payment Cancellation Request
const RETURN_SUBFAMILY = new Set(['UPDD', 'RRTN', 'RCDD', 'RPCR', 'XRTN'])
export const isReturnGvc = (gvc: string): boolean => RETURN_GVC.has(gvc)
export const isReturnSwiftKey = (key: string): boolean => /^[NFS]RTI$/.test(key)
export const isReturnSubFamily = (domain: string, subFamily: string): boolean => domain === 'PMNT' && RETURN_SUBFAMILY.has(subFamily)
// „NRTI+109++901“, „NTRF+116“, „109“
export function isReturnProprietary(code: string): boolean {
  const [head = '', second = ''] = code.replace(/\s+/g, '').toUpperCase().split('+')
  return isReturnSwiftKey(head) || isReturnGvc(/^\d{3}$/.test(head) ? head : second)
}

const fold = (text: string): string => text.normalize('NFC').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
// Im Buchungstext, den die Bank vergibt. „Kautionsrückgabe“ schreibt ein Mensch.
// Nicht „Druckueberweisung“; mit Bindestrich („Rück-Lastschrift“) und abgekürzt („Lastschr.-Rückg.“).
const BOOKING_TEXT = /(?:rueck|(?<!d)ruck)[- ]?(?:lastschr|buchung|gabe|belastung|ueberweisung)|lastschr(?:ift)?[-. ]*r(?:ue|u)ckg|retoure|storno/
export const isReturnBookingText = (text: string): boolean => BOOKING_TEXT.test(fold(text)) && !PAYOUT_WORDS.test(fold(text))
// Im Verwendungszweck schwächer: Den schreibt auch der Vermieter („Guthaben abzüglich Rücklastschrift“). „Rückgabe“ allein zählt
// hier nicht, und allein entscheidet das Wort nie (match.ts).
const PURPOSE = /(?:rueck|(?<!d)ruck)[- ]?(?:lastschr|buchung|belastung|ueberweisung)|lastschr(?:ift)?[-. ]*r(?:ue|u)ckg|r(?:ue|u)ckgabe (?:der |einer )?lastschrift|retoure|storno|^(?:reject|return|refund)(?![a-z])/
export const namesReturn = (purpose: string): boolean => PURPOSE.test(fold(purpose))
// Bei einem Eingang genügt auch „Rückzahlung“, „Rückerstattung“ oder „zurück“; bei einem Ausgang schreibt das der Vermieter selbst.
// „Schlüssel zurückgegeben“ steht neben einer gewöhnlichen Miete.
export const creditNamesReturn = (purpose: string): boolean => namesReturn(purpose) || /(?<!d)r(?:ue|u)ck[- ]?(?:zahlung|gabe|erstattung|laeufer)|(?<![a-z])zur(?:ue|u)ck(?![a-z])|zur(?:ue|u)ck(?:ge)?(?:zahl|buch|wies|weis|erstatt|ueberw)/.test(fold(purpose))
const PAYOUT_WORDS = /kaution|guthaben/
export const namesPayout = (purpose: string): boolean => PAYOUT_WORDS.test(fold(purpose))

// Eine frühere Zahlung des Mietverhältnisses, gebucht oder für einen offenen Umsatz vorgeschlagen; negativ eine Rücknahme
export type EarlierPayment = { date: string; amountCents: number; kind: string; month: string | null }

// So lange kann eine Lastschrift zurückgehen: acht Wochen ohne Grund (§ 675x Abs. 4 BGB), 13 Monate ohne gültiges Mandat
// (§ 676b Abs. 2 BGB).
export const RETURN_DAYS = 396
const RECENT_DAYS = 56
// Bis hier gilt ein Mehrbetrag als Entgelt der Banken. Eine Schätzung mit Spielraum, keine Vorschrift; üblich sind wenige Euro.
export const RETURN_FEE_CENTS = 2000

const dayNumber = (d: string): number => Date.parse(`${d}T00:00:00Z`) / 86_400_000
// In der Frist, in der eine Lastschrift ohne Grund zurückgeht
export const isRecent = (paid: string, back: string): boolean => dayNumber(back) - dayNumber(paid) <= RECENT_DAYS
const latest = <T extends { date: string }>(list: readonly T[]): T | undefined => list.reduce<T | undefined>((a, b) => (a !== undefined && a.date > b.date ? a : b), undefined)

// Die Zahlung nennt den Monat, oder sie nennt keinen und ging in ihm ein oder in den letzten zehn Tagen davor
const paidFor = (p: EarlierPayment, month: string): boolean => {
  const days = dayNumber(`${month}-01`) - dayNumber(p.date)
  return p.month === null ? p.date.slice(0, 7) === month || (days > 0 && days <= 10) : p.month === month
}

// Die Zahlungen, die für den Monat zählen. Wer am Monatsende für den nächsten zahlt, hat zwei in Reichweite: Die am Ende des
// Monats ist dann die des nächsten, keine zweite für diesen.
const paymentsFor = (list: readonly EarlierPayment[], month: string): EarlierPayment[] => {
  const near = list.filter((p) => paidFor(p, month))
  if (!near.some((p) => p.month === null && p.date < `${month}-01`)) return near
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7)
  return near.filter((p) => p.month !== null || p.date < `${month}-01` || !paidFor(p, next))
}
// So weit darf der Tag der Lastschrift laut Zweck neben dem Buchungstag der Miete liegen
const BOOKED_WITHIN_DAYS = 3
// So kurz vor der Buchung der Rückgabe ist der genannte Tag meist der der Rückgabe („Ruecklastschrift vom 03.07.“, gebucht am 04.07.)
const RETURNED_WITHIN_DAYS = 5

// `sure`: Nur diese Zahlung kommt infrage. `month`: der Monat, den die Rückgabe nennen darf (#1532), sonst null. `twice`: Für ihren Monat ist noch eine Zahlung da.
export type ReturnedPayment = { payment: EarlierPayment; feeCents: number; laterRent: boolean; sure: boolean; month: string | null; twice: boolean }

// Welche frühere Miete ging mit einem Ausgang über `cents` am Tag `date` zurück? Der genaue Betrag geht vor; sonst einer, zu dem
// ein Entgelt der Banken passt. Von mehreren gleichen die jüngste, dann aber nicht `sure`. `null`, wenn keine passt, wenn verschiedene
// Beträge infrage kommen oder auch eine Zahlung, die keine Miete ist. Nennt der Zweck einen Monat, zählt nur eine Zahlung für ihn:
// Ist sie schon zurückgegangen oder beiseitegelegt, nähme die Rückgabe sonst eine andere Miete zurück.
// Was schon zurückging, steht nicht noch einmal zur Wahl: Jede frühere Rücknahme verbraucht die jüngste passende Zahlung davor.
// Der Monat gilt nur, wenn der Zweck ihn sicher nennt oder den Tag der einen Zahlung, oder wenn er beides nicht nennt und nur eine
// Miete infrage kommt; nie bei zwei Zahlungen für denselben Monat, denn dann war eine davon zu viel.
export function returnedPayment(earlier: readonly EarlierPayment[], cents: number, date: string, reference: ReturnReference): ReturnedPayment | null {
  const { month, paidOn, debit, silent } = reference
  const known = earlier.filter((p) => p.date <= date)
  let left = known.filter((p) => p.amountCents > 0)
  const candidates = (amount: number, until: string, month: string | null, kind?: string): EarlierPayment[] => {
    const near = left.filter((p) => p.date <= until && dayNumber(until) - dayNumber(p.date) <= RETURN_DAYS && (kind === undefined || p.kind === kind) && (month === null || paidFor(p, month)))
    const exact = near.filter((p) => p.amountCents === amount)
    if (exact.length > 0) return exact
    // Mit Entgelt zuerst die letzten acht Wochen, sonst machte jede kleine Mieterhöhung ein Jahr lang zwei Beträge möglich
    const withFee = near.filter((p) => amount > p.amountCents && amount - p.amountCents <= RETURN_FEE_CENTS)
    const recent = withFee.filter((p) => isRecent(p.date, until))
    return recent.length > 0 ? recent : withFee
  }
  for (const back of known.filter((p) => p.amountCents < 0).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const own = back.month === null ? [] : candidates(-back.amountCents, back.date, back.month, back.kind)
    const gone = latest(own.length > 0 ? own : candidates(-back.amountCents, back.date, null, back.kind))
    left = left.filter((p) => p !== gone)
  }
  const found = candidates(cents, date, month)
  if (found.some((p) => p.kind !== 'rent' || p.amountCents !== found[0]?.amountCents)) return null
  // Bei mehreren Mieten zählt ein Tag kurz vor der Rückgabe nur, wenn er genau der einer Miete ist und als Lastschrift dasteht
  const nearReturn = paidOn !== null && found.length > 1 && dayNumber(date) - dayNumber(paidOn) <= RETURNED_WITHIN_DAYS
  const within = !nearReturn ? BOOKED_WITHIN_DAYS : debit ? 0 : -1
  const onDay = month === null && paidOn !== null ? found.filter((p) => Math.abs(dayNumber(p.date) - dayNumber(paidOn)) <= within) : []
  const fits = month !== null ? paymentsFor(found, month) : onDay.length === 1 ? onDay : found
  const payment = latest(fits)
  if (payment === undefined) return null
  const sure = fits.length === 1 && (month !== null || silent || onDay.length === 1)
  const named = month ?? payment.month
  const twice = named !== null && paymentsFor(candidates(cents, date, named), named).length > 1
  return { payment, feeCents: cents - payment.amountCents, laterRent: left.some((p) => p.kind === 'rent' && p.date > payment.date), sure, month: sure && !twice ? named : null, twice }
}
