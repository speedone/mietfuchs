// Die erledigten Umsätze des Kontoauszugs über den Baustein der Tabellen (#1139, #1140): Sie werden mit jedem Auszug mehr.
import { fmtEuro } from './api'
import { SET_ASIDE_OPTIONS } from './bankView'
import { monthLabel } from './monthText'
import { centsSearchText, type TableSpec } from './tableView'
import { dateSearchText } from '../../shared/search.ts'
import type { BankTransactionView } from './types'

export const bankPartyText = (tx: Pick<BankTransactionView, 'counterpartyName' | 'counterpartyIban'>): string => tx.counterpartyName ?? tx.counterpartyIban ?? ''
// Was beiseitegelegt ist und warum (#644), auf der Seite und auf dem Blatt derselbe Satz
export function asideText(tx: BankTransactionView): string | null {
  if (tx.setAside === null) return null
  const reason = SET_ASIDE_OPTIONS.find((o) => o.value === tx.setAside)?.label
  const linked = tx.links.reduce((a, l) => a + l.cents, 0)
  return `${tx.links.length > 0 ? `Rest ${fmtEuro(tx.amountCents - linked)} ` : ''}beiseitegelegt${reason ? ` (${reason})` : ''}`
}
// „Erledigt durch“ in Worten: die Zuordnungen und was beiseitegelegt ist
function doneBy(tx: BankTransactionView): string {
  return [
    ...tx.links.map((l) => `${l.depositEntryId ? 'Kautionsbuchung' : 'Zahlung'} über ${fmtEuro(l.cents)}`),
    asideText(tx),
  ].filter(Boolean).join('; ')
}
const total = (rows: readonly BankTransactionView[], sign: 1 | -1): number | null => {
  const own = rows.filter((r) => Math.sign(r.amountCents) === sign)
  return own.length === 0 ? null : own.reduce((a, r) => a + r.amountCents, 0)
}

export const bankDoneSpec: TableSpec<BankTransactionView> = {
  key: (tx) => tx.id,
  text: (tx) => [bankPartyText(tx), tx.purpose, dateSearchText(tx.bookingDate), centsSearchText(tx.amountCents), doneBy(tx)].join(' '),
  columns: [
    { id: 'date', label: 'Datum', value: (tx) => tx.bookingDate, format: 'date' },
    { id: 'amount', label: 'Betrag', value: (tx) => tx.amountCents, format: 'cents' },
    { id: 'party', label: 'Gegenseite', value: (tx) => bankPartyText(tx) || null, then: (tx) => tx.bookingDate },
    { id: 'purpose', label: 'Zweck', value: (tx) => tx.purpose || null },
    { id: 'done', label: 'Erledigt durch', value: doneBy, in: ['print', 'csv'] },
  ],
  groupings: [
    { id: 'month', label: 'Monat', of: (tx) => { const m = tx.bookingDate.slice(0, 7); return { key: m, label: monthLabel(m), order: -Number(m.replace('-', '')) } } },
    { id: 'party', label: 'Gegenseite', none: 'Ohne Gegenseite', of: (tx) => (bankPartyText(tx) ? { key: bankPartyText(tx), label: bankPartyText(tx) } : null) },
  ],
  sums: [
    { label: 'Eingänge', format: 'cents', of: (rows) => total(rows, 1) },
    { label: 'Ausgänge', format: 'cents', of: (rows) => total(rows, -1) },
  ],
  filters: [
    { id: 'in', label: 'Eingang', group: 'Richtung', test: (tx) => tx.amountCents > 0 },
    { id: 'out', label: 'Ausgang', group: 'Richtung', test: (tx) => tx.amountCents < 0 },
    { id: 'linked', label: 'zugeordnet', group: 'Erledigt durch', test: (tx) => tx.links.length > 0 },
    { id: 'aside', label: 'beiseitegelegt', group: 'Erledigt durch', test: (tx) => tx.setAside !== null },
  ],
}
