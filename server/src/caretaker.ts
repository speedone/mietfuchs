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
// Mietzahlung im Objekt gibt es keine. Gebildet bis zum Ende des Kalenderjahres, in dem der Zeitraum endet.
import { monthSoll, rateInMonth } from '../../shared/monthRate.ts'
import { compareText } from './apportion.ts'
import { ledgerStartOf, recordingStart } from './rentAllocation.ts'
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

export function caretakerOffsets(t: Pick<SnapshotTenancy, 'id' | 'start' | 'end' | 'caretakerFees' | 'contractDate' | 'rentDue' | 'rentDueDay' | 'baseRents' | 'prepayments' | 'flatRates' | 'heatingPrepayments' | 'parking' | 'parkingRents'>, objectPayments: readonly SnapshotPayment[], untilMonth: string): SnapshotPayment[] {
  const fees = t.caretakerFees ?? []
  if (fees.length === 0) return []
  const recorded = objectPayments.filter((p) => !p.caretakerOffset)
  const year = Number(untilMonth.slice(0, 4))
  if (!recordingStart(recorded, year).fromPayment) return []
  const first = ledgerStartOf(t, recorded, year).start.slice(0, 7)
  const last = t.end !== null && compareText(t.end.slice(0, 7), untilMonth) < 0 ? t.end.slice(0, 7) : untilMonth
  const out: SnapshotPayment[] = []
  for (let month = first; compareText(month, last) <= 0; month = nextMonth(month)) {
    const cents = caretakerFeeInMonth(t, month).offsetCents
    if (cents <= 0) continue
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
  return [...payments, ...paid.flatMap((t) => caretakerOffsets(t, payments, untilMonth))]
}

// **Nur bis zum Stichtag** (Durchsicht M1): Der Schnappschuss bildet die Verrechnung bis Dezember, denn er kennt den Tag
// nicht. Mietkonto, Auszug, Erinnerung, Steuer und Abrechnungsreife mit Stichtag lassen spätere fallen, sonst zählte im
// laufenden Jahr eine Verrechnung für Monate, die noch nicht begonnen haben, als bezahlt. Ohne Stichtag (Tests, ein
// vergangenes Jahr) bleibt alles; nichts verrechnet, dieselbe Liste.
export function caretakerOffsetsAsOf<P extends { caretakerOffset?: true, date: string }>(payments: P[], asOf: string | undefined): P[] {
  if (asOf === undefined || !payments.some((p) => p.caretakerOffset === true && compareText(p.date, asOf) > 0)) return payments
  return payments.filter((p) => p.caretakerOffset !== true || compareText(p.date, asOf) <= 0)
}
