import type { ReactNode } from 'react'
import type { Labor35aKind } from '../types'
import { LABOR_35A_KINDS, LABOR_35A_LABELS, LABOR_35A_SHORT, readLabor35aKind } from '../../../shared/labor35a.ts'
import Field from './Field'

// Die Auswahl der Art von Arbeitskosten nach § 35a EStG (#698), gleich im Kostenformular, in der Belegprüfung und beim
// Zusammenfassen von Zeilen. Ist nichts gewählt, sagt sie das und nennt den Vorschlag; übernommen wird er erst auf Klick.
// `compact`: in einer Tabellenzelle, mit den kurzen Namen. Der Knopf steht neben dem Feld, nicht darin (ein `<label>`
// darf kein zweites Bedienelement enthalten).
export default function Labor35aKindField({ value, suggested, onChange, compact, hint }: {
  value: Labor35aKind | ''
  suggested: Labor35aKind | null
  onChange: (kind: Labor35aKind | '') => void
  compact?: boolean
  hint?: ReactNode
}) {
  const options = [<option key="" value="">Nicht angegeben</option>, ...LABOR_35A_KINDS.map((k) => <option key={k} value={k}>{(compact ? LABOR_35A_SHORT : LABOR_35A_LABELS)[k]}</option>)]
  const choose = (v: string) => onChange(readLabor35aKind(v) ?? '')
  return (
    <div className={compact ? 'labor-kind' : undefined}>
      {compact
        ? <label className="stack tight"><span className="muted" aria-hidden="true">Art der Arbeitskosten</span><select aria-label="Art der Arbeitskosten" value={value} onChange={(e) => choose(e.target.value)}>{options}</select></label>
        : <Field label="Art der Arbeitskosten" hint={hint}><select value={value} onChange={(e) => choose(e.target.value)}>{options}</select></Field>}
      {value === '' && suggested !== null && (
        <div className="row center">
          <span className="muted">Vorschlag: {(compact ? LABOR_35A_SHORT : LABOR_35A_LABELS)[suggested]}</span>
          <button type="button" className="btn small secondary" onClick={() => onChange(suggested)}>Übernehmen<span className="sr-only"> (Art der Arbeitskosten: {LABOR_35A_LABELS[suggested]})</span></button>
        </div>
      )}
    </div>
  )
}
