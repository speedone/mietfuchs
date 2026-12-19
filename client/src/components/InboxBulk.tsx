// Mehrere Belege im Eingang auf einmal (#974): „Alle auswählen“ über der Liste „Ohne Position“, die Leiste mit den
// Aktionen für die Auswahl (nur, solange etwas ausgewählt ist) und der Stand von „Per KI auswerten“ für die Auswahl.
// Regeln und Texte in inboxSelection.ts; was geschieht, entscheidet die Seite (pages/BelegeEingang.tsx).
import { useEffect, useId, useRef } from 'react'
import { batchDone, batchProgressText, selectAllLabel, selectedCountText, type BatchStatus, type SelectionState } from '../inboxSelection'

// Auch auf der Seite Kosten (#1012): dort mit „Position“ statt „Beleg“ (`countText`).
export function SelectAllRow({ count, state, onToggle, note, selected, countText = selectedCountText, disabled = false }: {
  count: number
  // Gesperrt, solange eine Aktion für die Auswahl läuft (Kosten, #1012)
  disabled?: boolean
  countText?: (n: number) => string
  state: SelectionState
  onToggle: () => void
  // Was eine Aktion übergangen hat (schon ausgewertete Belege)
  note: string
  selected: number
}) {
  const ref = useRef<HTMLInputElement>(null)
  // Der Teilzustand ist keine Eigenschaft von HTML, nur von DOM: Vorleser sagen ihn als „teilweise“ an.
  useEffect(() => { if (ref.current) ref.current.indeterminate = state === 'some' }, [state])
  return (
    <div className="row center no-print">
      <label className="row center">
        <input ref={ref} type="checkbox" data-select-all checked={state === 'all'} disabled={disabled} onChange={onToggle} />
        {selectAllLabel(count)}
      </label>
      {/* Die Zahl der Auswahl für Vorleser; sichtbar steht sie in der Leiste */}
      <span className="sr-only" role="status">{selected > 0 ? countText(selected) : ''}</span>
      {/* Immer da, damit Vorleser den Satz ansagen, sobald er erscheint */}
      <span className="muted" role="status">{note}</span>
    </div>
  )
}

export function BulkBar({ count, aiBlocked, onEvaluate, onDocument, onDelete, onClear, busy }: {
  count: number
  // Ohne erreichbare KI gesperrt, mit Grund daneben
  aiBlocked: boolean
  onEvaluate: () => void
  onDocument: () => void
  onDelete: () => void
  onClear: () => void
  busy: boolean
}) {
  const reasonId = useId()
  return (
    <div className="sticky-bar flex-wrap no-print" role="group" aria-label="Aktionen für die ausgewählten Belege">
      <strong>{selectedCountText(count)}</strong>
      <div className="grow" />
      <button type="button" className="btn secondary" disabled={aiBlocked || busy} aria-describedby={aiBlocked ? reasonId : undefined} onClick={onEvaluate}>Per KI auswerten</button>
      {aiBlocked && <span id={reasonId} className="muted">Die KI ist nicht eingerichtet oder antwortet gerade nicht.</span>}
      <button type="button" className="btn secondary" disabled={busy} onClick={onDocument}>Ist keine Rechnung</button>
      <button type="button" className="btn ghost" onClick={onClear}>Auswahl aufheben</button>
      <button type="button" className="btn ghost danger-ghost" disabled={busy} onClick={onDelete}>Löschen …</button>
    </div>
  )
}

export function BatchNotice({ status, onCancel, onClose }: { status: BatchStatus; onCancel: () => void; onClose: () => void }) {
  const done = batchDone(status)
  return (
    <div className="card no-print" data-batch tabIndex={-1}>
      <div className="row center">
        <span role="status">{batchProgressText(status)}</span>
        <div className="grow" />
        {done
          ? <button type="button" className="btn small ghost" onClick={onClose}>Meldung schließen</button>
          : <button type="button" className="btn small secondary" onClick={onCancel}>Auswertung abbrechen</button>}
      </div>
      {done && status.failures.length > 0 && (
        <ul aria-label="Nicht ausgewertet">
          {status.failures.map((f, i) => <li key={i}>{f.fileName}: {f.text}</li>)}
        </ul>
      )}
    </div>
  )
}
