// Umsatzsteuer nachtragen (#316, Plan S1-4.3, Spezifikation Stelle 68): alle Positionen des Zeitraums, die einen Mieter
// mit Umsatzsteuer treffen, in einem Seitenfenster; „Speichern“ schreibt alle in einem Schritt (eine Gruppe im Verlauf,
// ein Rücksprung nimmt alle zurück). Logik in inputVatForm.ts (`nachtragenRows`, `nachtragenBody`). Die Seite Kosten
// zeigt den Knopf nur, wenn es solche Positionen gibt; im Plan als eigene Seite gedacht, als Seitenfenster bleibt der
// Vermieter bei seinen Kosten.
import { useState } from 'react'
import { api, errorText, fmtEuro } from '../api'
import { nachtragenBody, type NachtragenRow } from '../inputVatForm'
import { withProperty } from '../property'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import InputVatField from './InputVatField'
import { useToast } from './feedback'

export default function UstNachtragen({ rows: initial, propertyId, periodTo, onClose, onSaved }: {
  rows: NachtragenRow[]
  // Das gewählte Objekt: Der Server prüft jede Position dagegen (Durchsicht S1-4).
  propertyId: string | null
  periodTo: string
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [rows, setRows] = useState(initial)
  const errors = useFormError<'inputVat'>()
  const saving = useSaving()
  const toast = useToast()
  const save = () => saving.run(async () => {
    const built = nachtragenBody(rows)
    if ('problems' in built) {
      errors.show(built.problems.map((p) => p.text).join(' '))
      return
    }
    errors.clear()
    if (built.body.items.length === 0) {
      onClose()
      return
    }
    try {
      await api(withProperty('/api/cost-items/input-vat', propertyId), { method: 'PUT', body: JSON.stringify(built.body) })
    } catch (e) {
      errors.show(errorText(e))
      return
    }
    await onSaved()
    toast(`Umsatzsteuer an ${built.body.items.length === 1 ? 'einer Position' : `${built.body.items.length} Positionen`} gespeichert.`)
    onClose()
  })
  return (
    <Drawer open title="Umsatzsteuer nachtragen" width={720} onClose={onClose} onSubmit={() => void save()} value={rows} busy={saving.busy} errors={errors}
      actions={<button className="btn" onClick={() => void save()}>Speichern</button>}>
      <p className="muted">Die enthaltene Umsatzsteuer aller Positionen dieses Zeitraums, die einen Mieter mit Umsatzsteuer betreffen. Mietfuchs rechnet mit Ihren Angaben und ersetzt keine Steuerberatung.</p>
      {rows.map((r, i) => (
        <fieldset key={r.id} className="field-group">
          <legend className="field-group-label">{r.description} · {fmtEuro(r.amountCents)}</legend>
          <InputVatField form={r.form} onChange={(form) => setRows(rows.map((x, k) => (k === i ? { ...x, form } : x)))} category={r.category} costKey={r.key} serviceTo={r.serviceTo} periodTo={periodTo} />
        </fieldset>
      ))}
    </Drawer>
  )
}
