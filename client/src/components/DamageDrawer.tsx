// Schaden (#801, PR 7, Entwurf 8 und 10.4): Titel, bemerkt am, gemeldet von, Ort (Haus, Wohnung oder Gerät), betroffenes
// bzw. verursachendes Mietverhältnis, Beschreibung, Ursache, Versicherung und Stand bis erledigt. **Kein Betrag am
// Schaden** (E4, E30): Kosten entstehen als Arbeit zum Schaden mit verknüpfter Kostenposition, eine Erstattung der
// Versicherung als Gutschrift bei den Kosten. Ursache „durch den Mieter“ mit Mietverhältnis zeigt den Weg zur Kaution
// (Entwurf 8.4), verrechnet wird dort. Logik in damageForm.ts. Beim Bearbeiten holt das Fenster den Schaden frisch und
// schickt den gezeigten Stand als `ifUnchanged` mit (Muster WorkDrawer).
import { useState } from 'react'
import { sameDraft } from '../draft'
import { api, errorText } from '../api'
import { useOptionalProperty, withProperty } from '../property'
import { ifUnchanged, isStale, staleText, useSeenRecord } from '../staleRecord'
import type { Damage, Equipment, Tenancy, Unit, WorkEntry } from '../../../shared/types.ts'
import { isDamageCause, isDamageInsurance, isDamageStatus } from '../../../shared/damages.ts'
import { useSaving } from '../useSaving'
import {
  DAMAGE_CAUSE_OPTIONS, DAMAGE_INSURANCE_OPTIONS, DAMAGE_MONEY_HINT, DAMAGE_STALE_FIELDS, DAMAGE_STATUS_OPTIONS, DEPOSIT_DAMAGE_TEXT,
  clipLabel, damageBody, damageDeleteQuestion, damageFormOf, damageRecordLines, damageTenancyOptions, depositJumpOf, insuranceHint, unitOfPlace, withDamagePlace,
  withDamageStatus, type DamageField,
} from '../damageForm'
import { workPlaceOptions } from '../workForm'
import AttachedDocuments from './AttachedDocuments'
import { CardHeader } from './Card'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'

export default function DamageDrawer({ propertyId, damage, place, units, equipment, tenancies, works, today, onSaved, onClose, onStale, onDeposit, onOpenWork, onNewWork }: {
  propertyId: string | null
  damage: Damage | null
  // Vorbelegter Ort beim Anlegen aus einer Zeile (`unit:…`, `equipment:…`)
  place?: string
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Equipment[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end'>[]
  // Die Arbeiten zu diesem Schaden: Liste im Fenster (Entwurf 10.4) und Zahl für die Löschfrage
  works: readonly Pick<WorkEntry, 'id' | 'kind' | 'doneOn' | 'contractor'>[]
  today: string
  onSaved: () => void
  onClose: () => void
  onStale?: () => void
  // Sprung ins Fenster „Kaution“ des Mietverhältnisses
  onDeposit?: (tenancyId: string) => void
  // Eine Arbeit des Schadens öffnen bzw. eine neue zu ihm anlegen (dort „Rechnung erfassen“); ohne nur die Liste
  onOpenWork?: (workId: string) => void
  onNewWork?: () => void
}) {
  const [form, setForm] = useState(() => damageFormOf(damage, today, place, equipment, tenancies))
  const seen = useSeenRecord(damage?.id, damage ? [damage] : [], {
    load: () => api<Damage[]>(withProperty('/api/damages', propertyId)),
    adopt: (now) => setForm(damageFormOf(now, today)),
  })
  const errors = useFormError<DamageField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const creating = damage === null
  const places = workPlaceOptions(units, equipment, form.place, useOptionalProperty()?.property?.kind)
  const tenancyChoices = damageTenancyOptions(tenancies, units, unitOfPlace(form.place, equipment), form.tenancyId)
  const deposit = depositJumpOf(form)
  const insurance = insuranceHint(form)
  const records = damageRecordLines(works, [])
  const path = damage ? `/api/damages/${encodeURIComponent(damage.id)}` : '/api/damages'
  // Geändert gegen den gesehenen Stand: dann wird vor dem Sprung in eine Arbeit gespeichert (Durchsicht S5, Muster WorkDrawer)
  const changed = creating || !sameDraft(form, damageFormOf(seen.current ?? damage, today, place, equipment, tenancies))

  // Speichert; `false` bei einer Meldung (sie steht dann im Fuß des Fensters).
  async function store(): Promise<boolean> {
    const result = damageBody(form, today)
    if ('problems' in result) {
      errors.report(result.problems)
      return false
    }
    try {
      await api(withProperty(path, propertyId), { method: creating ? 'POST' : 'PUT', body: JSON.stringify(creating ? result.body : { ...result.body, ...ifUnchanged(seen.current) }) })
      toast(creating ? `Schaden „${result.body.title}“ angelegt.` : `Schaden „${result.body.title}“ gespeichert.`)
      return true
    } catch (e) {
      errors.show(staleText(e, seen.current, DAMAGE_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
      return false
    }
  }

  async function submit() {
    if (await store()) onSaved()
  }

  // In eine Arbeit wechseln: unverändert sofort, sonst erst speichern; ein gescheitertes Speichern bleibt im Fenster.
  async function toWork(go: () => void) {
    if (changed) {
      if (!(await store())) return
      onSaved()
    }
    go()
  }

  async function remove() {
    if (!damage) return
    const ok = await confirm({ title: `Schaden „${damage.title}“ löschen?`, message: damageDeleteQuestion(works.length), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(path, propertyId), { method: 'DELETE' })
      toast('Schaden gelöscht.')
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={damage ? 'Schaden bearbeiten' : 'Schaden anlegen'} width={560} onClose={onClose}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{creating ? 'Anlegen' : 'Speichern'}</button>}>
      <div className="field-group">
        <Field label="Titel" required {...errors.field('title')} hint="Kurz, etwa „Balkontür beschädigt“ oder „Wasserfleck an der Decke“.">
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="field-grid">
          <Field label="Bemerkt am" required width="s" {...errors.field('noticedOn')}>
            <input type="date" value={form.noticedOn} onChange={(e) => setForm({ ...form, noticedOn: e.target.value })} />
          </Field>
          <Field label="Gemeldet von" {...errors.field('reportedBy')}>
            <input value={form.reportedBy} onChange={(e) => setForm({ ...form, reportedBy: e.target.value })} />
          </Field>
        </div>
        <Field label="Wo">
          <select value={form.place} onChange={(e) => {
            const v = places.find((o) => o.value === e.target.value)?.value
            if (v !== undefined) setForm(withDamagePlace(form, v, equipment, tenancies, today))
          }}>
            {places.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Mietverhältnis" hint="Wer betroffen ist oder den Schaden verursacht hat.">
          <select value={form.tenancyId} onChange={(e) => {
            const v = tenancyChoices.find((o) => o.value === e.target.value)?.value
            if (v !== undefined) setForm({ ...form, tenancyId: v })
          }}>
            {tenancyChoices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Beschreibung" {...errors.field('description')}>
          <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Ursache">
          <select value={form.cause} onChange={(e) => { if (isDamageCause(e.target.value)) setForm({ ...form, cause: e.target.value }) }}>
            {DAMAGE_CAUSE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {deposit && (
          <div className="flex flex-wrap gap-2 items-baseline">
            <p className="muted m-0">{DEPOSIT_DAMAGE_TEXT}</p>
            {onDeposit && <button type="button" className="btn small secondary" onClick={() => onDeposit(deposit)}>Zur Kaution</button>}
          </div>
        )}
        <Field label="Versicherung">
          <select value={form.insurance} onChange={(e) => {
            const v = e.target.value
            if (v === '' || isDamageInsurance(v)) setForm({ ...form, insurance: v })
          }}>
            {DAMAGE_INSURANCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {insurance && <p className="muted m-0">{insurance}</p>}
        <div className="field-grid">
          <Field label="Stand">
            <select value={form.status} onChange={(e) => { if (isDamageStatus(e.target.value)) setForm(withDamageStatus(form, e.target.value, today)) }}>
              {DAMAGE_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          {form.status === 'done' && (
            <Field label="Erledigt am" width="s" {...errors.field('doneOn')}>
              <input type="date" value={form.doneOn} onChange={(e) => setForm({ ...form, doneOn: e.target.value })} />
            </Field>
          )}
        </div>
        <p className="muted m-0">{DAMAGE_MONEY_HINT}</p>
        {damage && (
          <section aria-label="Arbeiten" className="field-group">
            <CardHeader level={3} title={`Arbeiten (${works.length})`}
              aside={onNewWork && (
                <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => toWork(onNewWork))}>
                  {changed ? 'Speichern und Arbeit anlegen' : '+ Arbeit anlegen'}
                </button>
              )} />
            {records.length === 0
              ? <p className="muted m-0">Noch keine Arbeit. Die Rechnung des Handwerkers erfassen Sie über die Arbeit.</p>
              : (
                <ul aria-label="Zu diesem Schaden" className="m-0">
                  {records.map((r) => (
                    <li key={r.key}>
                      {onOpenWork
                        ? (
                          <button type="button" className="btn small ghost" disabled={saving.busy} onClick={() => void saving.run(() => toWork(() => onOpenWork(r.key.slice(2))))}>
                            {changed ? `Speichern und Arbeit öffnen: ${r.text}` : r.text}
                          </button>
                        )
                        : r.text}
                    </li>
                  ))}
                </ul>
              )}
          </section>
        )}
        {damage && (
          <AttachedDocuments propertyId={propertyId} subject={`d:${damage.id}`} subjectLabel={`Schaden: ${clipLabel(damage.title, 21)}`} kind="foto"
            date={damage.noticedOn} today={today} />
        )}
        {!creating && (
          <div className="flex gap-2">
            <button type="button" className="btn ghost danger-ghost ml-auto" disabled={saving.busy} onClick={() => void saving.run(remove)}>Schaden löschen …</button>
          </div>
        )}
      </div>
    </Drawer>
  )
}
