// „Erneuern“ eines Geräts (#801, Entwurf 10.2): Tag des Einbaus (ganzer Tag, denn die bisherige Zeile endet am Tag davor),
// Anzahl, Hersteller, Modell und Eigentum des neuen Geräts (vorbelegt „gekauft“, Durchsicht K7). Zuständigkeit, Heizanlage
// und Antworten übernimmt der Server. Gespeichert über `POST /api/equipment/:id/renew`; bei 409 (inzwischen erneuert oder
// ausgebaut) lädt die Seite die Liste neu (`onStale`, Durchsicht K3), das Fenster bleibt mit der Meldung offen.
import { useState } from 'react'
import { ApiError, api, errorText } from '../api'
import { OWNERSHIP_OPTIONS, RENEW_OWNERSHIP_NOTE, partialDateLabel, renewBody, renewFormOf, type RenewField } from '../equipmentForm'
import { withProperty } from '../property'
import type { Equipment } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'

export default function RenewEquipmentDrawer({ propertyId, eq, today, onSaved, onClose, onStale }: {
  propertyId: string | null
  eq: Equipment
  today: string
  onSaved: () => void
  onClose: () => void
  onStale?: () => void
}) {
  const [form, setForm] = useState(() => renewFormOf(eq, today))
  const errors = useFormError<RenewField>()
  const saving = useSaving()
  const toast = useToast()

  async function submit() {
    const result = renewBody(form, eq)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    try {
      await api(withProperty(`/api/equipment/${encodeURIComponent(eq.id)}/renew`, propertyId), { method: 'POST', body: JSON.stringify(result.body) })
      toast(`„${eq.label}“ erneuert.`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
      if (e instanceof ApiError && e.status === 409) onStale?.()
    }
  }

  return (
    <Drawer open title={`${eq.label} erneuern`} width={480} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <div className="field-group">
        <p className="m-0">
          Das bisherige Gerät{eq.installedOn ? ` (seit ${partialDateLabel(eq.installedOn)})` : ''} gilt als ausgebaut am Tag vor dem Einbau des neuen und bleibt unter „Ausgebaute zeigen“ im Verlauf.
        </p>
        <Field label="Eingebaut am" required {...errors.field('installedOn')}>
          <input type="date" value={form.installedOn} onChange={(e) => setForm({ ...form, installedOn: e.target.value })} />
        </Field>
        <Field label="Anzahl" required width="s" {...errors.field('quantity')}>
          <input inputMode="numeric" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
        </Field>
        <Field label="Eigentum" hint={RENEW_OWNERSHIP_NOTE}>
          <select value={form.ownership} onChange={(e) => {
            const found = OWNERSHIP_OPTIONS.find((o) => o.value === e.target.value)
            if (found) setForm({ ...form, ownership: found.value })
          }}>
            {OWNERSHIP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <div className="field-grid">
          <Field label="Hersteller" width="m">
            <input value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} />
          </Field>
          <Field label="Modell" width="m">
            <input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          </Field>
        </div>
      </div>
    </Drawer>
  )
}
