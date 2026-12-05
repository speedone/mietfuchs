// „Rauchwarnmelder für alle Wohnungen anlegen“ (#801, Entwurf 10.2): je Wohnung eine Anzahl (leer heißt keine), dazu
// gemeinsam „Eingebaut seit“ und Eigentum. Darüber der Satz zum Landesrecht des Objekts (`smokeAlarmLawSentence`, Register
// shared/law/maintenance.ts). Gespeichert über `POST /api/equipment/smoke-alarms`, eine Zeile je Wohnung.
import { useState } from 'react'
import { api, errorText } from '../api'
import { OWNERSHIP_OPTIONS, emptySmokeAlarmsForm, smokeAlarmsBody, type SmokeAlarmsField } from '../equipmentForm'
import { withProperty } from '../property'
import { smokeAlarmLawSentence } from '../../../shared/equipment.ts'
import type { Equipment, FederalState, Unit } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'

export default function SmokeAlarmsDrawer({ propertyId, state, units, today, onSaved, onClose }: {
  propertyId: string | null
  state: FederalState | null | undefined
  units: readonly Unit[]
  today: string
  onSaved: (created: Equipment[]) => void
  onClose: () => void
}) {
  const [form, setForm] = useState(emptySmokeAlarmsForm)
  const errors = useFormError<SmokeAlarmsField>()
  const saving = useSaving()
  const toast = useToast()

  async function submit() {
    const result = smokeAlarmsBody(form, units)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    try {
      const created = await api<Equipment[]>(withProperty('/api/equipment/smoke-alarms', propertyId), { method: 'POST', body: JSON.stringify(result.body) })
      toast(created.length === 1 ? 'Rauchwarnmelder für eine Wohnung angelegt.' : `Rauchwarnmelder für ${created.length} Wohnungen angelegt.`)
      onSaved(created)
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title="Rauchwarnmelder für alle Wohnungen anlegen" width={520} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Anlegen</button>}>
      <div className="field-group">
        <p className="m-0">{smokeAlarmLawSentence(state, today)}</p>
        <p className="muted m-0">Tragen Sie je Wohnung ein, wie viele Melder dort hängen. Leer heißt keine.</p>
        {units.map((u, i) => (
          <Field key={u.id} label={u.name} width="s" {...(i === 0 ? errors.field('counts') : {})}>
            <input inputMode="numeric" value={form.counts[u.id] ?? ''} onChange={(e) => setForm({ ...form, counts: { ...form.counts, [u.id]: e.target.value } })} />
          </Field>
        ))}
        <Field label="Eingebaut seit (Jahr genügt)" width="s" {...errors.field('installedOn')} hint="Etwa 2018, 03.2018 oder 15.03.2018. Leer heißt unbekannt.">
          <input value={form.installedOn} onChange={(e) => setForm({ ...form, installedOn: e.target.value })} />
        </Field>
        <Field label="Wann zuletzt geprüft bzw. gewartet?" width="s" hint="Gilt für alle Melder. Leer heißt: weiß ich nicht. Dann steht die Prüfung unter „Datum der letzten Prüfung fehlt“, nicht als überfällig.">
          <input type="date" value={form.lastDoneOn} onChange={(e) => setForm({ ...form, lastDoneOn: e.target.value })} />
        </Field>
        <Field label="Eigentum">
          <select value={form.ownership} onChange={(e) => {
            const v = OWNERSHIP_OPTIONS.find((o) => o.value === e.target.value)?.value
            if (v !== undefined) setForm({ ...form, ownership: v })
          }}>
            {OWNERSHIP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
      </div>
    </Drawer>
  )
}
