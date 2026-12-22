// Die mit der Miete verrechnete Vergütung für Hauswarttätigkeiten (#830).
//
// Erhält ein Mieter für Hauswarttätigkeiten eine Vergütung und zahlt er dafür die Miete um diesen Betrag gekürzt, ist das
// eine Verrechnung, die die Parteien vereinbart haben: Die Mietforderung des Monats erlischt in Höhe der Vergütung
// (Verrechnungsabrede der Parteien, keine einseitige Aufrechnung nach § 388 BGB je Monat). Das Mietkonto muss den Monat deshalb als
// bezahlt führen, und die Steuer sieht die volle Miete als zugeflossen (die Aufrechnung mit einer fälligen Gegenforderung
// ist eine Leistung, H 11 EStH mit BFH vom 19.04.1977, BStBl II S. 601; spiegelbildlich für die Miete als Auslegung von
// Mietfuchs). Die Vergütung selbst sind Werbungskosten und umlagefähige Kosten für den Hauswart; beides nur über eine
// Kostenposition, die der Vermieter erfasst (Hinweis `caretaker.fee` in calc.ts).
//
// Gebildet wird je Monat eine Tilgung wie eine Mietzahlung mit Monat laut Verwendungszweck (§ 366 Abs. 1 BGB), datiert auf
// den Monatsersten (frühestens den Einzug), über den Betrag der Staffel im Monat (im angebrochenen Monat anteilig wie die
// Miete, `rateInMonth`). **Erst ab dem Beginn des Mietkontos** (`ledgerStartOf` über die erfassten Zahlungen): Fehlende
// Erfassung ist keine Nichtzahlung, und eine Verrechnung allein beginnt die Erfassung nicht; ohne eine einzige erfasste
// Mietzahlung im Objekt gibt es keine. Ausnahme (#915): ein Monat, dessen ganze Forderung die Vergütung tilgt; für ihn war
// nichts zu erfassen (`fullyOffset`, unten). Gebildet bis zum Ende des Kalenderjahres, in dem der Zeitraum endet.
import { monthSoll, rateInMonth } from '../../shared/monthRate.ts'
import { compareText } from './apportion.ts'
import { ledgerStartOf, recordingStart, rentElsewhereOf } from './rentAllocation.ts'
import type { SnapshotPayment, SnapshotTenancy } from './snapshot.ts'

export const CARETAKER_OFFSET_PREFIX = 'hauswart:'

const nextMonth = (month: string): string => {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

// Die Vergütung eines Monats, geteilt in den Teil, der mit der Miete verrechnet wird, und den Rest (Durchsicht S1).
// **Verrechnet wird höchstens das Soll des Monats** (Kaltmiete, Vorauszahlungen, Pauschale und ein Stellplatz als eigener
// Posten, #829, laut Staffel, wie das Mietkonto es führt): Darüber gibt es keine Miete, gegen die verrechnet werden
// könnte; der Rest wird getrennt ausgezahlt, und der Hinweis `caretaker.fee` sagt es.
type FeeTenancy = Pick<SnapshotTenancy, 'start' | 'end' | 'caretakerFees' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents'>
export function caretakerFeeInMonth(t: FeeTenancy, month: string): { offsetCents: number, excessCents: number } {
  const fee = Math.max(0, rateInMonth(t.caretakerFees ?? [], t, month))
  if (fee === 0) return { offsetCents: 0, excessCents: 0 }
  // Ohne Kaltmiete, Pauschale und eigene Stellplatzmiete gibt es keine Miete, an der zu messen wäre: dann wie angegeben.
  const parkingRents = t.parking === 'separate' ? (t.parkingRents ?? []) : []
  if ((t.baseRents ?? []).length === 0 && (t.flatRates ?? []).length === 0 && parkingRents.length === 0) return { offsetCents: fee, excessCents: 0 }
  const s = monthSoll(t, month)
  const soll = Math.max(0, s.baseRent + s.prepayment + s.heatingPrepayment + s.flatRate + s.parkingRent)
  const offsetCents = Math.min(fee, soll)
  return { offsetCents, excessCents: fee - offsetCents }
}

const previousMonth = (month: string): string => {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

// Tilgt die Verrechnung die ganze Forderung des Monats (je Bestandteil das Soll, ein negatives als 0, wie die Tilgung)?
export function fullyOffset(t: FeeTenancy, month: string): boolean {
  const s = monthSoll(t, month)
  const claim = Math.max(0, s.baseRent) + Math.max(0, s.prepayment) + Math.max(0, s.heatingPrepayment) + Math.max(0, s.flatRate) + Math.max(0, s.parkingRent)
  return claim > 0 && caretakerFeeInMonth(t, month).offsetCents >= claim
}

export function caretakerOffsets(t: Pick<SnapshotTenancy, 'id' | 'start' | 'end' | 'caretakerFees' | 'rentElsewhereFrom' | 'rentTransferFrom' | 'contractDate' | 'rentDue' | 'rentDueDay' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents'>, objectPayments: readonly SnapshotPayment[], untilMonth: string, objectTenancies: readonly SnapshotTenancy[]): SnapshotPayment[] {
  const fees = t.caretakerFees ?? []
  if (fees.length === 0) return []
  const recorded = objectPayments.filter((p) => !p.caretakerOffset)
  const year = Number(untilMonth.slice(0, 4))
  // #915: Ohne erfasste Mietzahlung im Objekt nur die Monate, deren Forderung die Vergütung ganz tilgt. Für sie war nichts
  // zu erfassen; ein Mieter, dessen Vergütung die Miete immer übersteigt, überweist nie etwas, und seine Miete flösse sonst
  // nie zu. Die Erfassung des Objekts beginnt damit nicht (`recordingStart` zählt keine Verrechnung).
  const recording = recordingStart(recorded, year).fromPayment
  let first = ledgerStartOf(t, recorded, year, objectTenancies).start.slice(0, 7)
  // #915: Vor dem Beginn des Kontos, bis zum Mietbeginn zurück, jeder Monat, dessen Forderung die Vergütung ganz tilgt;
  // ledgerStartOf beginnt das Konto dann mit ihm, sobald seine Verrechnung in den Zahlungen steht. Ein Monat, in dem der
  // Mieter etwas hätte überweisen müssen, beendet die Suche: Ob das kam, weiß niemand.
  const fromPayments = first
  if (recording) for (let month = previousMonth(first); compareText(month, t.start.slice(0, 7)) >= 0 && fullyOffset(t, month); month = previousMonth(month)) first = month
  // Durchsicht #915, Muss 1: Gefundene Monate stehen lückenlos bis vor den Beginn aus den Zahlungen in der Liste, auch über
  // `untilMonth` hinaus. Liegt die erste Überweisung in einem späteren Jahr, riss die Kette sonst im Schnappschuss des
  // früheren Jahres am Dezember ab: Dort begann das Konto erst mit der Überweisung, und dieselbe Verrechnung tilgte andere
  // Monate als im Schnappschuss des späteren Jahres (Endsaldo ≠ Anfangssaldo).
  const until = first !== fromPayments && compareText(previousMonth(fromPayments), untilMonth) > 0 ? previousMonth(fromPayments) : untilMonth
  // #1119: keine Verrechnung in Monaten, die ein anderes Programm führt; die Steuer zählt sie weiter (`caretakerOffsetsForTax`).
  const elsewhere = rentElsewhereOf(t, recorded, year, objectTenancies)
  if (elsewhere?.from === null) return []
  let last = t.end !== null && compareText(t.end.slice(0, 7), until) < 0 ? t.end.slice(0, 7) : until
  if (elsewhere !== null && compareText(previousMonth(elsewhere.from), last) < 0) last = previousMonth(elsewhere.from)
  // #1161: Nach dem Übergang eines verkauften Objekts schuldet der bisherige Vermieter keine Vergütung und bekommt keine Miete.
  if (t.rentTransferFrom !== undefined && compareText(previousMonth(t.rentTransferFrom), last) < 0) last = previousMonth(t.rentTransferFrom)
  const out: SnapshotPayment[] = []
  for (let month = first; compareText(month, last) <= 0; month = nextMonth(month)) {
    const cents = caretakerFeeInMonth(t, month).offsetCents
    if (cents <= 0 || (!recording && !fullyOffset(t, month))) continue
    const day = `${month}-01`
    out.push({
      id: `${CARETAKER_OFFSET_PREFIX}${t.id}:${month}`, tenancyId: t.id, date: compareText(t.start, day) > 0 ? t.start : day,
      amountCents: cents, kind: 'rent', designatedMonth: month, caretakerOffset: true,
    })
  }
  return out
}

// Die Zahlungen des Schnappschusses samt den Verrechnungen aller Mietverhältnisse mit Vergütung. Ohne Vergütung genau
// dieselbe Liste (dasselbe Objekt), damit keine Zahl wandert.
export function withCaretakerOffsets<P extends SnapshotPayment>(payments: P[], tenancies: readonly SnapshotTenancy[], period: { to: string }): (P | SnapshotPayment)[] {
  const paid = tenancies.filter((t) => (t.caretakerFees ?? []).length > 0)
  if (paid.length === 0) return payments
  const untilMonth = `${period.to.slice(0, 4)}-12`
  return [...payments, ...paid.flatMap((t) => caretakerOffsets(t, payments, untilMonth, tenancies))]
}

// **Nur bis zum Stichtag** (Durchsicht M1): Der Schnappschuss bildet die Verrechnung bis Dezember, denn er kennt den Tag
// nicht. Mietkonto, Auszug, Erinnerung, Steuer und Abrechnungsreife mit Stichtag lassen spätere fallen, sonst zählte im
// laufenden Jahr eine Verrechnung für Monate, die noch nicht begonnen haben, als bezahlt. Ohne Stichtag (Tests, ein
// vergangenes Jahr) bleibt alles; nichts verrechnet, dieselbe Liste.
export function caretakerOffsetsAsOf<P extends { caretakerOffset?: true, date: string }>(payments: P[], asOf: string | undefined): P[] {
  if (asOf === undefined || !payments.some((p) => p.caretakerOffset === true && compareText(p.date, asOf) > 0)) return payments
  return payments.filter((p) => p.caretakerOffset !== true || compareText(p.date, asOf) <= 0)
}

// **Nur für die Steuer** (#924): die Verrechnung jedes Monats des Kalenderjahres, die die Zahlungen des Schnappschusses
// nicht führen. Die Abrede tilgt die Miete je Monat, ob erfasst wird oder nicht, und die Tilgung ist Zufluss (H 11 EStH,
// oben); das Mietkonto führt sie erst ab dem Beginn der Erfassung (`caretakerOffsets`), und der hängt an Zahlungen
// anderer Mieter. Die Einnahmen eines Mieters hingen sonst davon ab, ob und wann ein anderer etwas erfasst hat. Mietkonto,
// „Geführt ab“, Monate als bezahlt und Kontoauszug bleiben unberührt: Die Liste geht nur in `receivedIncome`. Dieselbe
// Gestalt wie `caretakerOffsets` (Monat bestimmt, Erster bzw. Einzug, `caretakerOffset: true`), eigene Kennung; mit
// Stichtag nur bis zu ihm (Durchsicht M1).
export const CARETAKER_TAX_OFFSET_PREFIX = 'hauswart-steuer:'
export function caretakerOffsetsForTax(t: FeeTenancy & Pick<SnapshotTenancy, 'id' | 'rentTransferFrom'>, payments: readonly SnapshotPayment[], year: number, asOf?: string): SnapshotPayment[] {
  if ((t.caretakerFees ?? []).length === 0) return []
  const have = new Set(payments.flatMap((p) => (p.caretakerOffset === true && p.tenancyId === t.id && p.designatedMonth !== undefined ? [p.designatedMonth] : [])))
  const out: SnapshotPayment[] = []
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`
    if (compareText(month, t.start.slice(0, 7)) < 0 || (t.end !== null && compareText(month, t.end.slice(0, 7)) > 0) || have.has(month)) continue
    if (t.rentTransferFrom !== undefined && compareText(month, t.rentTransferFrom) >= 0) continue
    const cents = caretakerFeeInMonth(t, month).offsetCents
    if (cents <= 0) continue
    const day = `${month}-01`
    const date = compareText(t.start, day) > 0 ? t.start : day
    if (asOf !== undefined && compareText(date, asOf) > 0) continue
    out.push({ id: `${CARETAKER_TAX_OFFSET_PREFIX}${t.id}:${month}`, tenancyId: t.id, date, amountCents: cents, kind: 'rent', designatedMonth: month, caretakerOffset: true })
  }
  return out
}
