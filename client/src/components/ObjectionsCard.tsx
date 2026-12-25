// „Einwendungen“ auf der Seite Abrechnung (#1016): was Mieter gegen diese Abrechnung eingewendet haben, auch gegen eine
// frühere, wieder geöffnete Fassung. Die Karte steht nur, wenn es eine gibt; den Einstieg ohne Karte hat „Mehr“.
import { useState } from 'react'
import { api, errorText, fmtDate } from '../api'
import type { JumpProps } from '../focus'
import {
  deadlineText, lateText, sentDayText, unreadableSentText, objectionBody, objectionFormOf, objectionVersion, OBJECTIONS_INTRO, STATUS_LABEL, type ObjectionField,
} from '../objectionView'
import { localToday } from '../periodForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, type StaleFields } from '../staleRecord'
import type { ObjectionStatus, SettlementObjection, SettlementObjections } from '../types'
import { useSaving } from '../useSaving'
import Card from './Card'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import Table from './Table'

export function ObjectionsCard({ list, jump, onEdit, onAdd }: { list: SettlementObjections; jump: JumpProps; onEdit: (o: SettlementObjection) => void; onAdd: () => void }) {
  return (
    <Card title="Einwendungen" tabIndex={-1} {...jump}
      aside={list.tenants.length > 0 ? <button type="button" className="btn small secondary" onClick={onAdd}>Einwendung eintragen</button> : undefined}>
      <p className="muted">{OBJECTIONS_INTRO}</p>
      <Table className="stacked" aria-label="Einwendungen">
        <thead>
          <tr>
            <th scope="col">Mieter</th>
            <th scope="col">Eingegangen am</th>
            <th scope="col">Stand</th>
            <th scope="col">Notiz</th>
            <th scope="col"><span className="sr-only">Aktion</span></th>
          </tr>
        </thead>
        <tbody>
          {list.objections.map((o) => (
            <tr key={o.id}>
              <td data-label="Mieter">
                {o.tenantName}
                {o.earlier && <div className="muted">{`gegen die frühere Fassung${o.sentAt ? `, versendet am ${sentDayText(o.sentAt)}` : ''}`}</div>}
                {o.sentAtUnreadable && <div className="muted">{unreadableSentText(o.sentAt, o.earlier)}</div>}
              </td>
              <td data-label="Eingegangen am">
                {fmtDate(o.receivedOn)}
                {lateText(o.receivedOn, o) && <div className="muted">vermutlich verspätet</div>}
              </td>
              <td data-label="Stand"><span className={o.status === 'open' ? 'badge amber' : 'badge green'}>{STATUS_LABEL[o.status]}</span></td>
              <td data-label="Notiz" style={{ whiteSpace: 'pre-line' }}>{o.note ?? '-'}</td>
              <td className="actions">
                <button type="button" className="btn small secondary" onClick={() => onEdit(o)}>
                  ✎ Bearbeiten{' '}<span className="sr-only">{`(Einwendung ${o.tenantName} vom ${fmtDate(o.receivedOn)})`}</span>
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
    </Card>
  )
}

const STALE_FIELDS: StaleFields = { receivedOn: 'Eingegangen am', status: 'Stand', note: 'Notiz' }
const STATUSES: ObjectionStatus[] = ['open', 'done']

export function ObjectionDrawer({ path, propertyId, objection, list, onSaved, onClose }: {
  // Pfad der Abrechnung, auch einer getrennten Heizkostenabrechnung
  path: string
  propertyId: string | null
  objection: SettlementObjection | null
  list: SettlementObjections
  onSaved: () => Promise<void>
  onClose: () => void
}) {
  const [form, setForm] = useState(() => objectionFormOf(objection, list.tenants))
  // Der Stand beim Öffnen; ein anderes Fenster überschreibt er nicht.
  const [seen] = useState(() => (objection ? { receivedOn: objection.receivedOn, status: objection.status, note: objection.note } : null))
  const errors = useFormError<ObjectionField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  // Versand und Frist der Fassung, die am Tag des Eingangs schon versendet war
  const tenant = list.tenants.find((t) => t.tenancyId === form.tenancyId)
  const settled = objectionVersion(objection, list.tenants, form)
  const tenantName = objection?.tenantName ?? tenant?.tenantName ?? ''
  const url = withProperty(`${path}/objections${objection ? `/${encodeURIComponent(objection.id)}` : ''}`, propertyId)
  const late = settled ? lateText(form.receivedOn, settled) : null

  async function submit() {
    const result = objectionBody(form, settled?.sentAt ?? null, localToday(), objection?.receivedOn ?? null)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    try {
      await api(url, { method: objection ? 'PUT' : 'POST', body: JSON.stringify({ ...result.body, ...ifUnchanged(seen) }) })
      await onSaved()
      toast(`Einwendung von ${tenantName} gespeichert.`)
    } catch (e) {
      errors.show((seen && isStale(e) ? staleText(e, seen, STALE_FIELDS) : null) ?? errorText(e))
    }
  }

  async function remove() {
    if (!objection) return
    const ok = await confirm({ title: `Einwendung von ${objection.tenantName} löschen?`, message: 'Löschen Sie nur, was versehentlich eingetragen ist; eine geklärte Einwendung setzen Sie auf „Erledigt“. Über den Verlauf lässt sie sich zurückholen.', confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(url, { method: 'DELETE' })
      await onSaved()
      toast(`Einwendung von ${objection.tenantName} gelöscht.`)
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={objection ? `Einwendung von ${objection.tenantName}` : 'Einwendung eintragen'} width={520} onClose={onClose}
      remove={objection ? { onRemove: () => void remove() } : undefined}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{objection ? 'Speichern' : 'Eintragen'}</button>}>
      <div className="field-group">
        {!objection && (
          <Field label="Mieter" required {...errors.field('tenancyId')} hint="Zur Wahl stehen die Mieter, für die ein Versand der Abrechnung eingetragen ist.">
            <select value={form.tenancyId} onChange={(e) => setForm({ ...form, tenancyId: e.target.value })}>
              <option value="">Bitte wählen</option>
              {list.tenants.map((t) => <option key={t.tenancyId} value={t.tenancyId}>{t.tenantName}</option>)}
            </select>
          </Field>
        )}
        {settled?.earlier && settled.sentAt && <p className="muted m-0">{`Es geht um die frühere Fassung der Abrechnung, versendet am ${sentDayText(settled.sentAt)}.`}</p>}
        <Field label="Eingegangen am" required width="s" {...errors.field('receivedOn')} hint={(settled && deadlineText(settled)) ?? undefined}>
          <input type="date" value={form.receivedOn} onChange={(e) => setForm({ ...form, receivedOn: e.target.value })} />
        </Field>
        <div aria-live="polite">{late && <p className="m-0">{late}</p>}</div>
        <fieldset className="field-group">
          <legend className="field-legend">Stand</legend>
          {STATUSES.map((s) => (
            <label key={s} className="checkline">
              <input type="radio" name="objection-status" checked={form.status === s} onChange={() => setForm({ ...form, status: s })} /> {STATUS_LABEL[s]}
            </label>
          ))}
        </fieldset>
        <Field label="Notiz" {...errors.field('note')} hint="Freiwillig: worum es geht und was Sie geantwortet haben.">
          <textarea rows={4} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </div>
    </Drawer>
  )
}
