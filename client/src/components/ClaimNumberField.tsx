// Das Feld „Nummer“ einer Forderung (#1250), gleich im Fenster der Forderung und im Druckfenster: frei, mit Vorschlag und
// dem Hinweis auf eine schon vergebene Nummer. `useTakenClaimNumbers` holt die vergebenen aller Objekte einmal je Fenster.
import { useEffect, useState } from 'react'
import { claimNumberOf, suggestedClaimNumber, type TakenClaimNumber } from '../../../shared/claimNumber.ts'
import { api } from '../api'
import { CLAIM_NUMBERS_UNKNOWN, claimNumberDuplicate } from '../claimNumberForm'
import Field from './Field'
import { useConfirm } from './feedback'

export type TakenNumbers = { list: readonly TakenClaimNumber[]; failed: boolean }
export function useTakenClaimNumbers(open: boolean): TakenNumbers {
  const [taken, setTaken] = useState<TakenNumbers>({ list: [], failed: false })
  useEffect(() => {
    if (!open) return
    let alive = true
    api<unknown>('/api/claim-numbers')
      .then((x) => { if (alive) setTaken(Array.isArray(x) ? { list: x as TakenClaimNumber[], failed: false } : { list: [], failed: true }) })
      .catch(() => { if (alive) setTaken({ list: [], failed: true }) })
    return () => { alive = false }
  }, [open])
  return taken
}

export default function ClaimNumberField({ label = null, hint, value, stored, self, taken, siblings = [], error, onChange }: {
  // Steht in einem Schreiben mit mehreren Forderungen dabei
  label?: string | null
  hint?: string
  value: string
  // Die gespeicherte Nummer, leer für keine: Sie kann schon auf einem Schreiben stehen, „Nächste Nummer“ fragt dann erst.
  stored: string
  self: { tenancyId: string; designation: string | null }
  taken: TakenNumbers
  siblings?: readonly { designation: string; label: string; number: string }[]
  error: object
  onChange: (number: string) => void
}) {
  const note = claimNumberDuplicate(value, self, taken.list, siblings) ?? (taken.failed && value.trim() !== '' ? CLAIM_NUMBERS_UNKNOWN : null)
  const confirm = useConfirm()
  async function next() {
    const ok = stored === '' || claimNumberOf(value) !== stored || await confirm({
      title: 'Nummer ersetzen?', message: `„${stored}“ ist schon gespeichert und kann auf einem gedruckten Schreiben stehen. Eine neue Nummer steht nur auf künftigen.`, confirmLabel: 'Nummer ersetzen',
    })
    if (ok) onChange(suggestedClaimNumber(new Date(), [...taken.list.map((n) => n.number), ...siblings.map((s) => s.number)]))
  }
  return (
    <div className="flex flex-col gap-1">
      <Field label={label === null ? 'Nummer' : `Nummer: ${label}`} {...(hint !== undefined ? { hint } : {})} {...error}>
        <input value={value} placeholder="ohne Nummer" onChange={(e) => onChange(e.target.value)} />
      </Field>
      <div>
        <button type="button" className="btn small secondary" onClick={() => void next()}>
          Nächste Nummer{label !== null && <span className="sr-only">{` für ${label}`}</span>}
        </button>
      </div>
      <p className={note === null ? 'sr-only' : 'muted m-0'} role="status">{note}</p>
    </div>
  )
}
