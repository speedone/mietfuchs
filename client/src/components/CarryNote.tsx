// #760: die Zeile unter der Kachel „Gesamtkosten“ (Abrechnung, Cockpit, Kostenvergleich): Rechnungen und Übertrag in
// Worten, dazu der Begriff, der den Übertrag erklärt (Durchsicht K2). Logik in settlementOverview.ts (`carryNote`).
import Term from './Term'
import { carryNote } from '../settlementOverview'
import type { SettlementTotals } from '../../../shared/settlementTotals.ts'

export default function CarryNote({ totals }: { totals: SettlementTotals | null }) {
  const note = totals ? carryNote(totals) : null
  if (!note) return null
  return (
    <div className="l muted">
      {note.text} (<Term id={note.term}>{note.term === 'fuelStock' ? 'Vorrat' : 'Abgrenzung'}</Term>)
    </div>
  )
}
