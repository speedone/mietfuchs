// Das Fenster „Versand“ eines Mieters (#699): wie die übrigen, an einem anderen Tag oder noch nicht versendet, dazu
// freiwillig, wie zugestellt wurde. Logik in dispatchView.ts; geöffnet aus „Abrechnungen je Mieter“ einer abgeschlossenen
// Abrechnung, auch einer getrennten Heizkostenabrechnung (`path`: Pfad der Abrechnung).
import { useState } from 'react'
import { api, ApiError, errorText } from '../api'
import { commonLabel, dispatchBody, dispatchFormOf, dispatchSavedText, type DispatchField, type DispatchMode } from '../dispatchView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, type StaleFields } from '../staleRecord'
import type { ClosedInfo } from '../types'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'

const STALE_FIELDS: StaleFields = { ownDate: 'Abrechnung versendet', sentAt: 'Versendet am', delivery: 'Wie zugestellt' }

export default function DispatchDrawer({ path, propertyId, tenant, closed, periodTo, confirmMonth, onSaved, onClose }: {
  path: string
  propertyId: string | null
  tenant: { tenancyId: string; tenantName: string }
  closed: ClosedInfo
  periodTo: string
  // Passt der Monat der Anpassung im Schreiben zum neuen Tag? Dieselbe Rückfrage wie beim gemeinsamen Datum.
  confirmMonth: (sentAt: string) => Promise<boolean>
  onSaved: () => Promise<void>
  onClose: () => void
}) {
  const own = closed.dispatches?.find((d) => d.tenancyId === tenant.tenancyId)
  const [form, setForm] = useState(() => dispatchFormOf(own))
  // Der Stand beim Öffnen; ein anderes Fenster überschreibt er nicht.
  const [seen] = useState(() => ({ ownDate: own?.ownDate ?? false, sentAt: own?.sentAt ?? null, delivery: own?.delivery ?? null }))
  const errors = useFormError<DispatchField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const modes: { value: DispatchMode; label: string }[] = [
    { value: 'common', label: commonLabel(closed.sentAt) },
    { value: 'own', label: 'An einem anderen Tag versendet' },
    { value: 'none', label: 'Noch nicht versendet' },
  ]

  async function submit() {
    const result = dispatchBody(form, periodTo, localToday())
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    const { body } = result
    if (body.sentAt && !(await confirmMonth(body.sentAt))) return
    const put = (extra: object) => api(withProperty(`${path}/dispatch/${encodeURIComponent(tenant.tenancyId)}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...body, ...ifUnchanged(seen), ...extra }) })
    try {
      try {
        await put({})
      } catch (e) {
        // #1013: wie beim gemeinsamen Versanddatum (Seite Abrechnung)
        if (!(e instanceof ApiError && e.status === 409 && Array.isArray(e.data.offsetChanged))) throw e
        const ok = await confirm({ title: 'Offene Miete hat sich geändert', message: e.message, confirmLabel: 'Nur das Offene aufrechnen', defaultChoice: 'cancel' })
        if (!ok) return
        await put({ confirmOffset: true })
      }
      await onSaved()
      toast(dispatchSavedText(body, tenant.tenantName))
    } catch (e) {
      errors.show((isStale(e) ? staleText(e, seen, STALE_FIELDS) : null) ?? errorText(e))
    }
  }

  return (
    <Drawer open title={`Versand an ${tenant.tenantName}`} width={520} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <div className="field-group">
        <p className="muted m-0">Nur nötig, wenn dieser Mieter seine Abrechnung nicht am selben Tag bekommt wie die übrigen. Die Fristen nach § 556 Abs. 3 BGB laufen je Mieter.</p>
        <fieldset className="field-group">
          <legend className="field-legend">Abrechnung versendet</legend>
          {modes.map((m) => (
            <label key={m.value} className="checkline">
              <input type="radio" name="dispatch-mode" checked={form.mode === m.value} onChange={() => setForm({ ...form, mode: m.value })} /> {m.label}
            </label>
          ))}
        </fieldset>
        {form.mode === 'own' && (
          <Field label="Versendet am" required width="s" {...errors.field('sentAt')}>
            <input type="date" value={form.sentAt} onChange={(e) => setForm({ ...form, sentAt: e.target.value })} />
          </Field>
        )}
        {form.mode === 'none' && <p className="muted m-0">Die Abrechnungsfrist bleibt für diesen Mieter offen, bis Sie einen Tag eintragen.</p>}
        {form.mode !== 'none' && (
          <Field label="Wie zugestellt" {...errors.field('delivery')} hint="Freiwillig, für Ihre Unterlagen: etwa „Einwurf mit Zeugen“, „Post“ oder „persönlich übergeben“. Für die Frist zählt der Zugang beim Mieter, und den müssen Sie im Streit belegen.">
            <input value={form.delivery} onChange={(e) => setForm({ ...form, delivery: e.target.value })} />
          </Field>
        )}
      </div>
    </Drawer>
  )
}
