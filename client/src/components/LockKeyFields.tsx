// Schlüssel (#1198) in „Wohnung bearbeiten“ und „Objekt bearbeiten“: aufklappbar, je Zeile Art und Anzahl. Die Art ist frei,
// die üblichen schlägt das Feld vor. Eigener Baustein, damit der Bereich beim Entfernen der letzten Zeile offen bleibt.
import { useId, useRef, useState } from 'react'
import { LOCK_KEY_KIND_MAX, LOCK_KEYS_MAX } from '../../../shared/lockKeys.ts'
import { lockKeyField, type LockKeyField, type LockKeyRow } from '../lockKeysForm'
import Field from './Field'

export default function LockKeyFields({ rows, kinds, hint, errorOf, onChange, onRemoved }: {
  rows: LockKeyRow[]
  kinds: readonly string[]
  hint: string
  errorOf: (field: LockKeyField) => { id: string; error?: string }
  onChange: (rows: LockKeyRow[]) => void
  onRemoved: () => void
}) {
  const listId = useId()
  const [open, setOpen] = useState(rows.length > 0)
  const summary = useRef<HTMLElement>(null)
  const setRow = (i: number, patch: Partial<LockKeyRow>) => onChange(rows.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const free = kinds.filter((k) => !rows.some((r) => r.kind.trim().toLocaleLowerCase('de') === k.toLocaleLowerCase('de')))
  return (
    <details className="extra-details" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary ref={summary}>Schlüssel - Arten und Anzahl (optional)</summary>
      <div className="field-group">
        {rows.map((r, i) => (
          <div className="staffel-row" key={i}>
            <Field label="Art des Schlüssels" required width="m" {...errorOf(lockKeyField(i, 'kind'))}>
              <input value={r.kind} list={listId} maxLength={LOCK_KEY_KIND_MAX} placeholder={`z. B. ${free[0] ?? 'Haustür'}`} onChange={(e) => setRow(i, { kind: e.target.value })} />
            </Field>
            <Field label="Anzahl" required width="s" {...errorOf(lockKeyField(i, 'count'))}>
              <input inputMode="numeric" value={r.count} onChange={(e) => setRow(i, { count: e.target.value })} />
            </Field>
            <button type="button" className="icon-btn danger" title="Zeile entfernen" aria-label={`Schlüssel ${i + 1} entfernen`} onClick={() => { onRemoved(); summary.current?.focus(); onChange(rows.filter((_, k) => k !== i)) }}>🗑</button>
          </div>
        ))}
        <datalist id={listId}>{free.map((k) => <option key={k} value={k} />)}</datalist>
        <small className="muted">{hint}</small>
        <button type="button" className="btn small secondary field-add" disabled={rows.length >= LOCK_KEYS_MAX} onClick={() => onChange([...rows, { kind: '', count: '1' }])}>+ Schlüssel …</button>
      </div>
    </details>
  )
}
