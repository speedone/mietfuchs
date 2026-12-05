// „Prüfung einstellen“ (#801, PR 4, Entwurf 5.2): letzte Prüfung, eigener Abstand (nur wo `dutiesOf` ihn rechnet), Termin
// laut Bescheid, abschalten mit Grund, Fälligkeitsmonat laut Prüfbuch (Aufzug) und Optimierungsbedarf (§ 60a, § 60b
// GModG). `PUT /api/equipment/:id/duties/:dutyKey` ersetzt die ganze Zeile; ohne jede Angabe fällt sie weg. Logik in
// dutyForm.ts. Beim Öffnen holt es die Pflicht frisch und schickt die gezeigte Einstellung als `ifUnchanged` mit, ohne
// gespeicherte Einstellung den leeren Stand (Durchsicht S1).
import { useState } from 'react'
import { api, errorText } from '../api'
import {
  asksDueMonth, asksOptimization, dutySettingsBody, dutySettingsFormOf, intervalHint, type DutySettingsField,
} from '../dutyForm'
import { dutyBasis } from '../dutyView'
import { withProperty } from '../property'
import { DUTY_KEYS_DATED_BY_NOTICE } from '../../../shared/dutySettings.ts'
import { isStale, staleText, useSeenRecord, type StaleFields } from '../staleRecord'
import type { DutyListItem } from '../../../shared/maintenance/duties.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'
import MonthField from './MonthField'

const OPTIMIZATION_OPTIONS = [
  { value: '', label: 'Keine Angabe' },
  { value: 'no', label: 'Nein' },
  { value: 'yes', label: 'Ja' },
] as const

const DUTY_STALE_FIELDS: StaleFields = {
  lastDoneOn: 'Zuletzt erledigt am', intervalMonths: 'Eigener Abstand', dueOverride: 'Termin laut Bescheid oder Prüfbuch',
  lastDueMonth: 'Fälligkeitsmonat laut Prüfbuch', optimizationNeeded: 'Optimierungsbedarf', disabledReason: 'Grund',
}

export default function DutySettingsDrawer({ propertyId, item, today, onSaved, onClose, onStale }: {
  propertyId: string | null
  item: DutyListItem
  today: string
  onSaved: () => void
  onClose: () => void
  // Nach einer Ablehnung, weil ein anderes Fenster gespeichert hat: Die Seite lädt ihre Liste neu.
  onStale?: () => void
}) {
  const [form, setForm] = useState(() => dutySettingsFormOf(item))
  const seen = useSeenRecord(item.id, [item], {
    load: async () => (await api<{ items: DutyListItem[] }>(withProperty('/api/duties', propertyId))).items,
    adopt: (now) => setForm(dutySettingsFormOf(now)),
  })
  const errors = useFormError<DutySettingsField>()
  const saving = useSaving()
  const toast = useToast()
  const hint = intervalHint(item)

  async function submit() {
    const result = dutySettingsBody(form, item, today)
    if ('problems' in result) {
      errors.report(result.problems)
      return
    }
    if (!item.equipmentId) return
    try {
      await api(withProperty(`/api/equipment/${encodeURIComponent(item.equipmentId)}/duties/${encodeURIComponent(item.dutyKey)}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...result.body, ifUnchanged: seen.current?.setting ?? {} }) })
      toast(`„${item.title}“ gespeichert.`)
      onSaved()
    } catch (e) {
      // Der Server nennt nur die Angaben, ohne Gerät und Pflicht.
      const { equipmentId: _e, dutyKey: _k, ...shown } = seen.current?.setting ?? { equipmentId: '', dutyKey: '' }
      errors.show(staleText(e, shown, DUTY_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
    }
  }

  const where = [item.equipmentLabel, item.unitName].filter(Boolean).join(', ')
  return (
    <Drawer open title={`${item.title} einstellen`} width={520} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>Speichern</button>}>
      <div className="field-group">
        <p className="m-0">{`${where}. ${dutyBasis(item)}`}</p>
        <Field label="Zuletzt erledigt am" width="s" {...errors.field('lastDoneOn')} hint="Daraus rechnet Mietfuchs den nächsten Termin.">
          <input type="date" value={form.lastDoneOn} max={today} onChange={(e) => setForm({ ...form, lastDoneOn: e.target.value })} />
        </Field>
        {hint !== null && (
          <Field label="Eigener Abstand in Monaten" width="s" {...errors.field('intervalMonths')} hint={hint}>
            <input inputMode="numeric" value={form.intervalMonths} placeholder={item.setting?.intervalMonths == null && item.intervalMonths !== null ? String(item.intervalMonths) : undefined}
              onChange={(e) => setForm({ ...form, intervalMonths: e.target.value })} />
          </Field>
        )}
        <Field label="Termin laut Bescheid oder Prüfbuch" width="s" {...errors.field('dueOverride')}
          hint={`Steht der nächste Termin in einem Bescheid, etwa dem Feuerstättenbescheid, geht er dem errechneten vor.${item.rank === 'due' && !DUTY_KEYS_DATED_BY_NOTICE.some((k) => k === item.dutyKey) ? ' Später als die gesetzliche Frist geht er nicht.' : ''}`}>
          <input type="date" value={form.dueOverride} onChange={(e) => setForm({ ...form, dueOverride: e.target.value })} />
        </Field>
        {asksDueMonth(item) && (
          <MonthField label="Fälligkeitsmonat laut Prüfbuch" value={form.lastDueMonth} today={today} {...errors.field('lastDueMonth')}
            hint="Der Monat, zu dem die letzte Prüfung fällig war. Die nächste Frist läuft von ihm aus (§ 14 Abs. 5 BetrSichV)."
            onChange={(lastDueMonth) => setForm({ ...form, lastDueMonth })} />
        )}
        {asksOptimization(item) && (
          <Field label="Optimierungsbedarf festgestellt" hint="Laut Bericht der letzten Prüfung.">
            <select value={form.optimizationNeeded} onChange={(e) => {
              const v = OPTIMIZATION_OPTIONS.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm({ ...form, optimizationNeeded: v })
            }}>
              {OPTIMIZATION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        <label className="field checkline">
          <input type="checkbox" checked={form.disabled} onChange={(e) => setForm({ ...form, disabled: e.target.checked })} />
          {' '}Diese Prüfung fällt hier nicht an
        </label>
        {form.disabled && (
          <Field label="Grund" required {...errors.field('disabledReason')} hint="Steht in der Liste an der Prüfung, etwa „Wartung übernimmt der Mieter laut Vertrag“.">
            <input value={form.disabledReason} onChange={(e) => setForm({ ...form, disabledReason: e.target.value })} />
          </Field>
        )}
      </div>
    </Drawer>
  )
}
