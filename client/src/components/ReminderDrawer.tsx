// Eigener Termin (#801, PR 4, Entwurf 9.2): Titel, Tag, Wiederholung, Ort (Objekt, Wohnung oder Gerät) und Notiz; „für
// alle Objekte“ nur beim Anlegen (der Server lehnt einen Wechsel ab). Beim Bearbeiten steht „Erledigt“ neben
// „Speichern“ und „Termin löschen …“ im Körper (S12b); „Erledigt“ rückt einen wiederkehrenden Termin weiter, einen einmaligen schließt es. Logik in dutyForm.ts.
// Beim Öffnen holt es den Termin frisch und schickt den gezeigten Stand als `ifUnchanged` mit (Durchsicht S1).
import { useState } from 'react'
import { api, errorText } from '../api'
import {
  REMINDER_ALL_HINT, reminderBody, reminderFormOf, reminderPlaceOptions, repeatOptions, type ReminderField,
} from '../dutyForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import type { CustomReminder, Equipment, Unit } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { CALENDAR_OWN_TEXT } from '../../../shared/calendarTexts.ts'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'

const REMINDER_STALE_FIELDS: StaleFields = { title: 'Titel', dueOn: 'Am', repeatMonths: 'Wiederholung', note: 'Notiz', unitId: 'Wozu', equipmentId: 'Wozu', doneOn: 'Erledigt' }

export default function ReminderDrawer({ propertyId, reminder, units, equipment, multipleProperties, onSaved, onClose, onStale }: {
  propertyId: string | null
  reminder: CustomReminder | null
  units: readonly Unit[]
  equipment: readonly Equipment[]
  multipleProperties: boolean
  onSaved: () => void
  onClose: () => void
  // Nach einer Ablehnung, weil ein anderes Fenster gespeichert hat: Die Seite lädt ihre Liste neu.
  onStale?: () => void
}) {
  const [form, setForm] = useState(() => reminderFormOf(reminder))
  const seen = useSeenRecord(reminder?.id, reminder ? [reminder] : [], {
    load: () => api<CustomReminder[]>(withProperty('/api/custom-reminders', propertyId)),
    adopt: (now) => setForm(reminderFormOf(now)),
  })
  const errors = useFormError<ReminderField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const creating = reminder === null
  const places = reminderPlaceOptions(units, equipment, form.place)
  const repeats = repeatOptions(form.repeatMonths)
  const path = reminder ? `/api/custom-reminders/${encodeURIComponent(reminder.id)}` : '/api/custom-reminders'

  async function submit() {
    const result = reminderBody(form, creating)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    try {
      await api(withProperty(path, propertyId), { method: creating ? 'POST' : 'PUT', body: JSON.stringify(creating ? result.body : { ...result.body, ...ifUnchanged(seen.current) }) })
      toast(creating ? `Termin „${result.body.title}“ angelegt.` : `Termin „${result.body.title}“ gespeichert.`)
      onSaved()
    } catch (e) {
      errors.show(staleText(e, seen.current, REMINDER_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
    }
  }

  async function done() {
    if (!reminder) return
    try {
      // Mit dem gesehenen Stand, sonst rückte ein zweiter Tab den Termin ein zweites Mal weiter (Durchsicht K5).
      const next = await api<CustomReminder>(withProperty(`${path}/done`, propertyId), { method: 'POST', body: JSON.stringify(ifUnchanged(seen.current)) })
      toast(next.doneOn ? `„${reminder.title}“ erledigt.` : `„${reminder.title}“ erledigt, nächster Termin am ${next.dueOn.split('-').reverse().join('.')}.`)
      onSaved()
    } catch (e) {
      errors.show(staleText(e, seen.current, REMINDER_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
    }
  }

  async function remove() {
    if (!reminder) return
    const ok = await confirm({ title: `Termin „${reminder.title}“ löschen?`, message: 'Der Termin verschwindet aus der Liste und aus „Demnächst fällig“. Über den Verlauf lässt er sich zurückholen.', confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(path, propertyId), { method: 'DELETE' })
      toast(`Termin „${reminder.title}“ gelöscht.`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={reminder ? `${reminder.title} bearbeiten` : 'Termin anlegen'} width={520} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={(
        <>
          <button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{creating ? 'Anlegen' : 'Speichern'}</button>
          {reminder && !reminder.doneOn && <button className="btn secondary" disabled={saving.busy} onClick={() => void saving.run(done)}>Erledigt</button>}
        </>
      )}>
      <div className="field-group">
        <Field label="Titel" required {...errors.field('title')} hint={`Etwa „Dachrinne reinigen“ oder „Heizöl bestellen“. ${CALENDAR_OWN_TEXT}`}>
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="field-grid">
          <Field label="Am" required width="s" {...errors.field('dueOn')}>
            <input type="date" value={form.dueOn} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
          </Field>
          <Field label="Wiederholung" {...errors.field('repeatMonths')}>
            <select value={form.repeatMonths} onChange={(e) => {
              const v = repeats.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm({ ...form, repeatMonths: v })
            }}>
              {repeats.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        </div>
        {creating && multipleProperties && (
          <label className="field checkline">
            <input type="checkbox" checked={form.allProperties} onChange={(e) => setForm({ ...form, allProperties: e.target.checked })} />
            {' '}Für alle Objekte
          </label>
        )}
        {creating && multipleProperties && form.allProperties && <p className="muted m-0">{REMINDER_ALL_HINT}</p>}
        {!form.allProperties && (
          <Field label="Wozu">
            <select value={form.place} onChange={(e) => {
              const v = places.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm({ ...form, place: v })
            }}>
              {places.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        <Field label="Notiz" {...errors.field('note')}>
          <textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
        {!creating && (
          <div className="flex gap-2">
            <button type="button" className="btn ghost danger-ghost ml-auto" disabled={saving.busy} onClick={() => void saving.run(remove)}>Termin löschen …</button>
          </div>
        )}
      </div>
    </Drawer>
  )
}
