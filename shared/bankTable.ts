// Die CSV-Datei der Bank im Reiter „Kontoauszug“ (#1018): was Server (bank/table.ts) und Einlesefenster (BankImportDrawer.tsx) teilen.
import type { ImportDecisions } from './tableImport.ts'

export const BANK_TABLE_COLUMNS = [
  { id: 'bookingDate', label: 'Buchungstag' },
  { id: 'valueDate', label: 'Wertstellung' },
  { id: 'amount', label: 'Betrag' },
  { id: 'debit', label: 'Ausgang (Soll)' },
  { id: 'credit', label: 'Eingang (Haben)' },
  { id: 'direction', label: 'Kennzeichen Soll oder Haben' },
  { id: 'currency', label: 'Währung' },
  { id: 'party', label: 'Name der Gegenseite' },
  { id: 'payer', label: 'Auftraggeber (Name bei Eingängen)' },
  { id: 'payee', label: 'Empfänger (Name bei Ausgängen)' },
  { id: 'partyIban', label: 'IBAN der Gegenseite' },
  { id: 'ultimate', label: 'Abweichender Zahler oder Empfänger' },
  { id: 'purpose', label: 'Verwendungszweck' },
  { id: 'bookingText', label: 'Buchungstext (Art des Umsatzes)' },
  { id: 'status', label: 'Status (gebucht oder vorgemerkt)' },
  { id: 'reference', label: 'Kundenreferenz' },
  { id: 'balance', label: 'Saldo nach dem Umsatz' },
  { id: 'account', label: 'Ihr eigenes Konto' },
] as const
export type BankTableColumn = (typeof BANK_TABLE_COLUMNS)[number]['id']
export type BankTableDecisions = Omit<ImportDecisions<BankTableColumn>, 'answers'>

// `iban`: Die Antwort ist eine eingegebene IBAN statt einer Auswahl
export type BankTableQuestion = { id: string; label: string; hint: string | null; options: { value: string; label: string }[]; iban?: true; answer: string; problem: string | null }
export type BankTableRow = { line: number; bookingDate: string; amountCents: number; party: string | null; purpose: string }
export type BankTableSums = { count: number; from: string; to: string; credits: number; creditCents: number; debits: number; debitCents: number }
export type BankTablePreview = {
  header: boolean
  headerLine: number | null
  notices: { level: 'hint' | 'warning'; text: string }[]
  columns: { name: string; sample: string | null; target: BankTableColumn | null }[]
  // Warum sich mit dieser Zuordnung nichts lesen lässt
  problem: string | null
  questions: BankTableQuestion[]
  // Die ersten Umsätze, wie Mietfuchs sie liest, und die Summe aller: Hier fällt eine falsche Spalte auf
  sample: BankTableRow[]
  sums: BankTableSums | null
}
