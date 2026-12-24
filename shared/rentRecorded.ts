// Ob im Objekt Mieten erfasst sind (#1293): **eine Regel** für „Offene Posten“, „Mieteinnahmen“, Mietkonto und Schnittstelle.
// Ohne erfasste Zahlung steht jede fällige Miete als Rückstand da, und das sagt dann nichts über die Mieter.
import type { RentLedgerRow } from './types.ts'

// `fromDeposit`: aus der Kaution verrechnet
export type RecordedPayment = { kind: string; amountCents: number; date: string; fromDeposit?: boolean }

// Je eine Mietzahlung, wie der Beginn der Erfassung (`recordingStart`)
export const rentRecorded = (payments: readonly Pick<RecordedPayment, 'kind' | 'amountCents'>[]): boolean => payments.some((p) => p.kind === 'rent' && p.amountCents > 0)

// Im Jahr des Mietkontos ist Miete im Rückstand, aber seit seinem 1. Januar keine Zahlung erfasst. Gezählt wird das ganze
// Objekt: Zahlt einer von mehreren nicht, ist es ein gewöhnlicher Rückstand. Solange im Jahr noch nichts fällig ist
// (Januar, erstes Mietverhältnis), gibt es keinen offenen Monat und damit keinen Hinweis.
export function rentMissingIn(ledger: { year: number; rows: readonly Pick<RentLedgerRow, 'months' | 'arrearsCents'>[] }, payments: readonly RecordedPayment[]): boolean {
  const from = `${ledger.year}-01-01`
  return ledger.rows.some((r) => r.arrearsCents > 0 && r.months.some((m) => m.status === 'open' || m.status === 'partial'))
    && !payments.some((p) => p.kind === 'rent' && p.amountCents > 0 && p.fromDeposit !== true && p.date >= from)
}

// Ob das Mietkonto in diesem Jahr einen Monat des Mietverhältnisses führt oder etwas eingegangen ist; sonst ist „0 € eingegangen“
// keine Auskunft (nicht erfasst oder in einem anderen Programm).
export const keepsRentOf = (row: Pick<RentLedgerRow, 'months' | 'paidYearCents'>): boolean => {
  const months = row.months.some((m) => m.sollCents > 0) ? row.months.filter((m) => m.sollCents > 0) : row.months
  return row.paidYearCents !== 0 || months.some((m) => m.status !== 'notRecorded')
}
