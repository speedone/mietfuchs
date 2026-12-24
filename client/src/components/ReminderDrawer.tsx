// Eigener Termin (#801, PR 4, Entwurf 9.2): Titel, Tag, Wiederholung, Ort (Objekt, Wohnung oder Gerät) und Notiz; „für
// alle Objekte“ nur beim Anlegen (der Server lehnt einen Wechsel ab). Beim Bearbeiten steht „Erledigt“ neben
// „Speichern“ im Fuß, „Löschen …“ links daneben (Drawer `remove`, #991); „Erledigt“ rückt einen wiederkehrenden Termin weiter, einen einmaligen schließt es. Logik in dutyForm.ts.
// Gehört der Termin zu einer Meldung oder einem Schaden (#1224), führt ein Knopf dorthin. „Erledigt“ schließt sie nie von
// selbst, es bietet nur an, die Arbeit einzutragen. Wie die Knöpfe daneben speichert es zuerst, was im Fenster geändert ist.
// Beim Öffnen holt es den Termin frisch und schickt den gezeigten Stand als `ifUnchanged` mit (Durchsicht S1).
import { useRef, useState } from 'react'
import { api, errorText } from '../api'
import {
  NAME_HIDDEN_HINT, REMINDER_ALL_HINT, reminderBody, reminderFormOf, repeatOptions, type ReminderField, type ReminderPreset,
} from '../dutyForm'
import { placeChoice } from '../placeChoice'
import { useOptionalProperty, withProperty } from '../property'
import { ifUnchanged, isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import type { CustomReminder, Damage, Equipment, Unit } from '../../../shared/types.ts'
import { damageNoun, isDamageClosed } from '../../../shared/damages.ts'
import { workDamageOptions } from '../damageForm'
import { sameDraft } from '../draft'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { CALENDAR_OWN_TEXT } from '../../../shared/calendarTexts.ts'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import PlaceFields from './PlaceFields'

const REMINDER_STALE_FIELDS: StaleFields = { title: 'Titel', dueOn: 'Am', repeatMonths: 'Wiederholung', note: 'Notiz', unitId: 'Wo', equipmentId: 'Wo', doneOn: 'Erledigt', damageId: 'Zur Meldung oder zum Schaden' }

export default function ReminderDrawer({ propertyId, reminder, preset = null, units, equipment, damages = [], multipleProperties, onSaved, onClose, onStale, onOpenDamage, onDamageWork }: {
  propertyId: string | null
  reminder: CustomReminder | null
  // Beim Anlegen aus einer Meldung oder einem Schaden
  preset?: ReminderPreset | null
  units: readonly Unit[]
  equipment: readonly Equipment[]
  // Meldungen und Schäden des Objekts; ohne sie fehlt das Feld
  damages?: readonly Damage[]
  multipleProperties: boolean
  // Mit der Kennung des Gespeicherten; nach dem Löschen ohne
  onSaved: (id?: string) => void
  onClose: () => void
  // Nach einer Ablehnung, weil ein anderes Fenster gespeichert hat: Die Seite lädt ihre Liste neu.
  onStale?: () => void
  // Zur Meldung bzw. zum Schaden, und „Arbeit anlegen“ dazu; gerufen, wenn der Termin gespeichert ist
  onOpenDamage?: (damage: Damage) => void
  onDamageWork?: (damage: Damage) => void
}) {
  const [form, setForm] = useState(() => reminderFormOf(reminder, preset))
  const seen = useSeenRecord(reminder?.id, reminder ? [reminder] : [], {
    load: () => api<CustomReminder[]>(withProperty('/api/custom-reminders', propertyId)),
    adopt: (now) => setForm(reminderFormOf(now)),
  })
  // Der eigene gespeicherte Stand, wenn das Fenster danach offen bleibt („Erledigt“ gescheitert)
  const own = useRef<CustomReminder | null>(null)
  const known = () => own.current ?? seen.current
  const errors = useFormError<ReminderField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const creating = reminder === null
  const places = placeChoice(units, equipment, form.place, useOptionalProperty()?.property?.kind)
  const repeats = repeatOptions(form.repeatMonths)
  const damageChoices = damages.length > 0 || form.damageId !== '' ? workDamageOptions(damages, form.damageId) : null
  const damage = damages.find((d) => d.id === form.damageId) ?? null
  const changed = creating || !sameDraft(form, reminderFormOf(known() ?? reminder))
  const path = reminder ? `/api/custom-reminders/${encodeURIComponent(reminder.id)}` : '/api/custom-reminders'

  // Speichert und gibt den gespeicherten Termin zurück; `null` bei einer Meldung (sie steht dann im Fuß des Fensters).
  async function store(): Promise<CustomReminder | null> {
    const result = reminderBody(form, creating)
    if ('problems' in result) {
      errors.report(result.problems)
      return null
    }
    try {
      const saved = await api<CustomReminder>(withProperty(path, propertyId), { method: creating ? 'POST' : 'PUT', body: JSON.stringify(creating ? result.body : { ...result.body, ...ifUnchanged(known()) }) })
      own.current = saved
      return saved
    } catch (e) {
      errors.show(staleText(e, known(), REMINDER_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
      return null
    }
  }

  async function submit() {
    const saved = await store()
    if (!saved) return
    savedToast(saved)
    onSaved(saved.id)
  }
  const savedToast = (saved: CustomReminder) => toast(`Termin „${saved.title}“ ${creating ? 'angelegt' : 'gespeichert'}.`)

  // Weiter zur Meldung oder zur Arbeit: unverändert sofort, sonst erst speichern (Muster DamageDrawer).
  async function leave(go: () => void) {
    if (changed) {
      const saved = await store()
      if (!saved) return
      savedToast(saved)
      onSaved(saved.id)
    }
    go()
  }

  async function done() {
    if (!reminder) return
    if (changed && !(await store())) return
    try {
      // Mit dem gesehenen Stand, sonst rückte ein zweiter Tab den Termin ein zweites Mal weiter (Durchsicht K5).
      const next = await api<CustomReminder>(withProperty(`${path}/done`, propertyId), { method: 'POST', body: JSON.stringify(ifUnchanged(known())) })
      toast(next.doneOn ? `„${next.title}“ erledigt.` : `„${next.title}“ erledigt, nächster Termin am ${next.dueOn.split('-').reverse().join('.')}.`)
      const open = damages.find((d) => d.id === next.damageId && !isDamageClosed(d.status))
      const work = open && onDamageWork ? await confirm({
        title: 'Erledigte Arbeit eintragen?',
        message: open.kind === 'request'
          ? `Die Meldung „${open.title}“ bleibt offen, bis Sie sie selbst auf erledigt setzen. Mit der Arbeit halten Sie fest, was gemacht wurde, und können sie dabei abschließen.`
          : `Der Schaden „${open.title}“ bleibt offen, bis Sie ihn selbst auf erledigt setzen. Mit der Arbeit halten Sie fest, was gemacht wurde, und können ihn dabei abschließen.`,
        confirmLabel: 'Arbeit anlegen', cancelLabel: 'Später',
      }) : false
      onSaved(next.id)
      if (work && open) onDamageWork?.(open)
    } catch (e) {
      errors.show(staleText(e, known(), REMINDER_STALE_FIELDS) ?? errorText(e))
      if (isStale(e) || own.current) onStale?.()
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
      remove={creating ? undefined : { onRemove: () => void remove() }}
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
        {creating && preset?.nameHidden && form.title === preset.title && <p className="muted m-0">{NAME_HIDDEN_HINT}</p>}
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
        {creating && multipleProperties && form.damageId === '' && (
          <label className="field checkline">
            <input type="checkbox" checked={form.allProperties} onChange={(e) => setForm({ ...form, allProperties: e.target.checked })} />
            {' '}Für alle Objekte
          </label>
        )}
        {creating && multipleProperties && form.allProperties && <p className="muted m-0">{REMINDER_ALL_HINT}</p>}
        {!form.allProperties && <PlaceFields choice={places} onChange={(place) => setForm({ ...form, place })} />}
        {!form.allProperties && damageChoices && (
          <Field label="Zur Meldung oder zum Schaden" hint="Der Termin steht dann auch dort. Ein erledigter Termin schließt sie nicht.">
            <select value={form.damageId} onChange={(e) => {
              const v = damageChoices.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm({ ...form, damageId: v })
            }}>
              {damageChoices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        {!creating && damage && (
          <div className="flex flex-wrap gap-2">
            {onOpenDamage && (
              <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => leave(() => onOpenDamage(damage)))}>
                {`${changed ? 'Speichern und ' : ''}${damageNoun(damage)} öffnen`}
              </button>
            )}
            {onDamageWork && reminder?.doneOn && !isDamageClosed(damage.status) && (
              <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => leave(() => onDamageWork(damage)))}>
                {changed ? 'Speichern und Arbeit anlegen' : 'Arbeit anlegen'}
              </button>
            )}
          </div>
        )}
        <Field label="Notiz" {...errors.field('note')}>
          <textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
      </div>
    </Drawer>
  )
}
