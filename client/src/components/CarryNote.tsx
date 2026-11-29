// #760: Stücke eines Satzes mit Begriffen des Lexikons (Zeile unter der Kachel „Gesamtkosten“, Satz im Kostenvergleich,
// Zeile der Kontrolle). Logik in settlementOverview.ts (`carryNote`, `carryParts`).
import { Fragment } from 'react'
import Term from './Term'
import { carryNote, type NotePart } from '../settlementOverview'
import type { SettlementTotals } from '../../../shared/settlementTotals.ts'

export function NoteText({ parts }: { parts: readonly NotePart[] }) {
  return <>{parts.map((p, i) => (typeof p === 'string' ? <Fragment key={i}>{p}</Fragment> : <Term key={i} id={p.term}>{p.text}</Term>))}</>
}

export default function CarryNote({ totals }: { totals: SettlementTotals | null }) {
  const note = totals ? carryNote(totals) : null
  if (!note) return null
  return <div className="l muted"><NoteText parts={note} /></div>
}
