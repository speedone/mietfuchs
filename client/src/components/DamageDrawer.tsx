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
import type { CustomReminder, Damage, Equipment, Tenancy, Unit, WorkEntry } from '../../../shared/types.ts'
import { isDamageCause, isDamageClosed, isDamageInsurance, isDamageStatus } from '../../../shared/damages.ts'
import type { DamageKind } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import {
  DAMAGE_CAUSE_OPTIONS, DAMAGE_INSURANCE_OPTIONS, DAMAGE_KIND_HINT, DAMAGE_MONEY_HINT, REQUEST_MONEY_HINT, damageKindOptions, withDamageKind, damageStaleFields, damageStatusOptions, DEPOSIT_DAMAGE_TEXT,
  clipLabel, damageBody, damageDeleteQuestion, damageFormOf, damageRecordLines, damageReminderLines, damageTenancyOptions, depositJumpOf, insuranceHint, unitOfPlace, withDamagePlace,
  withDamageStatus, type DamageField,
} from '../damageForm'
import { placeChoice } from '../placeChoice'
import { claimCaseOfDamage, claimOffer, claimStart } from '../claimStart'
import AttachedDocuments from './AttachedDocuments'
import { CardHeader } from './Card'
import ClaimOfferBlock, { type ClaimWay } from './ClaimOfferBlock'
import ContractorField from './ContractorField'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import PlaceFields from './PlaceFields'

export default function DamageDrawer({ propertyId, damage, kind = null, place, units, equipment, tenancies, works, reminders = [], today, onSaved, onClose, onStale, onDeposit, onOpenWork, onNewWork, onOpenReminder, onNewReminder, claim }: {
  propertyId: string | null
  damage: Damage | null
  // Beim Anlegen: Meldung (#893) oder Schaden (`null`)
  kind?: DamageKind | null
  // Vorbelegter Ort beim Anlegen aus einer Zeile (`unit:…`, `equipment:…`)
  place?: string
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Equipment[]
  tenancies: readonly Pick<Tenancy, 'id' | 'unitId' | 'tenantName' | 'start' | 'end'>[]
  // Die Arbeiten zu diesem Schaden: Liste im Fenster (Entwurf 10.4) und Zahl für die Löschfrage
  works: readonly Pick<WorkEntry, 'id' | 'kind' | 'doneOn' | 'contractor'>[]
  // Die eigenen Termine dazu (#1224)
  reminders?: readonly CustomReminder[]
  today: string
  // Mit der Kennung des Gespeicherten; nach dem Löschen ohne
  onSaved: (id?: string) => void
  onClose: () => void
  onStale?: () => void
  // Sprung ins Fenster „Kaution“ des Mietverhältnisses
  onDeposit?: (tenancyId: string) => void
  // Eine Arbeit des Schadens öffnen bzw. eine neue zu ihm anlegen (dort „Kostenposition anlegen“); ohne nur die Liste
  onOpenWork?: (workId: string) => void
  onNewWork?: () => void
  // Einen Termin dazu öffnen bzw. anlegen (#1224), vorbelegt aus dem gespeicherten Stand; ohne `onNewReminder` fehlt der Abschnitt
  onOpenReminder?: (reminderId: string) => void
  onNewReminder?: (saved: Damage) => void
  // „Forderung anlegen“ im Mietkonto (#1125); ohne fehlt der Abschnitt
  claim?: ClaimWay
}) {
  const [form, setForm] = useState(() => damageFormOf(damage, today, place, equipment, tenancies, kind))
  const seen = useSeenRecord(damage?.id, damage ? [damage] : [], {
    load: () => api<Damage[]>(withProperty('/api/damages', propertyId)),
    adopt: (now) => setForm(damageFormOf(now, today)),
  })
  const errors = useFormError<DamageField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const creating = damage === null
  const places = placeChoice(units, equipment, form.place, useOptionalProperty()?.property?.kind)
  const tenancyChoices = damageTenancyOptions(tenancies, units, unitOfPlace(form.place, equipment), form.tenancyId)
  const deposit = depositJumpOf(form)
  const insurance = insuranceHint(form)
  const records = damageRecordLines(works, [])
  const request = form.kind === 'request'
  const noun = request ? 'Meldung' : 'Schaden'
  const kinds = damageKindOptions(form)
  const blockedKind = kinds.find((o) => o.disabled)
  const path = damage ? `/api/damages/${encodeURIComponent(damage.id)}` : '/api/damages'
  // Geändert gegen den gesehenen Stand: dann wird vor dem Sprung in eine Arbeit gespeichert (Durchsicht S5, Muster WorkDrawer)
  const changed = creating || !sameDraft(form, damageFormOf(seen.current ?? damage, today, place, equipment, tenancies, kind))

  const claimCase = damage && claim ? claimCaseOfDamage({ ...form, id: damage.id, tenancyId: form.tenancyId === '' ? null : form.tenancyId }, claim.stock) : null

  // Speichert und gibt den gespeicherten Stand zurück; `null` bei einer Meldung (sie steht dann im Fuß des Fensters).
  async function store(): Promise<Damage | null> {
    const result = damageBody(form, today)
    if ('problems' in result) {
      errors.report(result.problems)
      return null
    }
    try {
      const saved = await api<Damage>(withProperty(path, propertyId), { method: creating ? 'POST' : 'PUT', body: JSON.stringify(creating ? result.body : { ...result.body, ...ifUnchanged(seen.current) }) })
      const said = result.body.kind === 'request' ? 'Meldung' : 'Schaden'
      toast(creating ? `${said} „${result.body.title}“ angelegt.` : `${said} „${result.body.title}“ gespeichert.`)
      return saved
    } catch (e) {
      errors.show(staleText(e, seen.current, damageStaleFields(form.kind)) ?? errorText(e))
      if (isStale(e)) onStale?.()
      return null
    }
  }

  async function submit() {
    const saved = await store()
    if (saved) onSaved(saved.id)
  }

  // In eine Arbeit oder einen Termin wechseln: unverändert sofort, sonst erst speichern; ein gescheitertes Speichern bleibt im Fenster.
  async function toWork(go: (saved: Damage) => void) {
    const saved = changed ? await store() : seen.current ?? damage
    if (!saved) return
    if (changed) onSaved(saved.id)
    go(saved)
  }

  // Ins Mietkonto (#1125): wie in eine Arbeit, vorbelegt aus dem gespeicherten Stand.
  async function toClaim(go: (saved: Damage) => void) {
    const saved = changed ? await store() : seen.current ?? damage
    if (saved) go(saved)
  }
  const newClaim = (saved: Damage) => {
    const c = claim ? claimCaseOfDamage(saved, claim.stock) : null
    if (c && claim) claim.onNew(claimStart(c, claim.stock, today))
  }

  async function remove() {
    if (!damage) return
    const ok = await confirm({ title: `${noun} „${damage.title}“ löschen?`, message: damageDeleteQuestion(works.length, request, reminders.length), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(path, propertyId), { method: 'DELETE' })
      toast(`${noun} gelöscht.`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={`${noun} ${damage ? 'bearbeiten' : 'anlegen'}`} width={560} onClose={onClose}
      remove={creating ? undefined : { onRemove: () => void remove() }}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{creating ? 'Anlegen' : 'Speichern'}</button>}>
      <div className="field-group">
        {!creating && (
          <Field label="Art" hint={blockedKind?.reason ?? DAMAGE_KIND_HINT}>
            <select value={form.kind ?? ''} onChange={(e) => {
              const v = kinds.find((o) => o.value === e.target.value && !o.disabled)?.value
              if (v !== undefined) setForm(withDamageKind(form, v))
            }}>
              {kinds.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
            </select>
          </Field>
        )}
        <Field label={request ? 'Was wurde gemeldet' : 'Titel'} required {...errors.field('title')}
          hint={request ? 'Kurz, etwa „Abfluss im Bad verstopft“ oder „Nachschlüssel für die Haustür“.' : 'Kurz, etwa „Balkontür beschädigt“ oder „Wasserfleck an der Decke“.'}>
          <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <div className="field-grid">
          <Field label={request ? 'Gemeldet am' : 'Bemerkt am'} required width="s" {...errors.field('noticedOn')}>
            <input type="date" value={form.noticedOn} onChange={(e) => setForm({ ...form, noticedOn: e.target.value })} />
          </Field>
          <Field label="Gemeldet von" {...errors.field('reportedBy')}>
            <input value={form.reportedBy} onChange={(e) => setForm({ ...form, reportedBy: e.target.value })} />
          </Field>
        </div>
        <PlaceFields choice={places} onChange={(place) => setForm(withDamagePlace(form, place, equipment, tenancies))} />
        <Field label="Mietverhältnis" hint={request ? 'Wer gemeldet hat oder betroffen ist.' : 'Wer betroffen ist oder den Schaden verursacht hat.'}>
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
        {!request && (<>
        <Field label="Ursache">
          <select value={form.cause} onChange={(e) => { if (isDamageCause(e.target.value)) setForm({ ...form, cause: e.target.value }) }}>
            {DAMAGE_CAUSE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {claim && damage && form.cause === 'unknown' && (
          <p className="muted m-0">Hat der Mieter den Schaden verursacht, wählen Sie „durch den Mieter“; dann können Sie hier die Forderung anlegen.</p>
        )}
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
        </>)}
        <div className="field-grid">
          <Field label="Stand">
            <select value={form.status} onChange={(e) => { if (isDamageStatus(e.target.value)) setForm(withDamageStatus(form, e.target.value, today)) }}>
              {damageStatusOptions(form).map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}
            </select>
          </Field>
          {form.status === 'done' && (
            <Field label="Erledigt am" width="s" {...errors.field('doneOn')}>
              <input type="date" value={form.doneOn} onChange={(e) => setForm({ ...form, doneOn: e.target.value })} />
            </Field>
          )}
        </div>
        <ContractorField label="Beauftragt" {...errors.field('contractor')} hint="Wer sich darum kümmert. Steht bei „Arbeit anlegen“ gleich unter „Ausgeführt von“."
          value={form.contractor} onChange={(contractor) => setForm({ ...form, contractor })} />
        <p className="muted m-0">{request ? REQUEST_MONEY_HINT : DAMAGE_MONEY_HINT}</p>
        {damage && onNewReminder && (reminders.length > 0 || !isDamageClosed(form.status)) && (
          <section aria-label="Termine" className="field-group">
            <CardHeader level={3} title={`Termine (${reminders.length})`}
              aside={!isDamageClosed(form.status) && (
                <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => toWork(onNewReminder))}>
                  {changed ? 'Speichern und Termin anlegen' : '+ Termin anlegen'}
                </button>
              )} />
            {reminders.length === 0
              ? <p className="muted m-0">Noch kein Termin, etwa für den Besuch des Handwerkers. Er steht dann auch in „Demnächst fällig“.</p>
              : (
                <ul aria-label={request ? 'Termine zu dieser Meldung' : 'Termine zu diesem Schaden'} className="m-0">
                  {damageReminderLines(reminders).map((r) => (
                    <li key={r.id}>
                      {onOpenReminder
                        ? (
                          <button type="button" className="btn small ghost" disabled={saving.busy} onClick={() => void saving.run(() => toWork(() => onOpenReminder(r.id)))}>
                            {changed ? `Speichern und Termin öffnen: ${r.text}` : r.text}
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
          <section aria-label="Arbeiten" className="field-group">
            <CardHeader level={3} title={`Arbeiten (${works.length})`}
              aside={onNewWork && (
                <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => toWork(onNewWork))}>
                  {changed ? 'Speichern und Arbeit anlegen' : '+ Arbeit anlegen'}
                </button>
              )} />
            {records.length === 0
              ? <p className="muted m-0">{request ? 'Noch keine Arbeit. Ist die Meldung erledigt, tragen Sie die Arbeit ein; die Rechnung erfassen Sie über die Arbeit.' : 'Noch keine Arbeit. Die Rechnung des Handwerkers erfassen Sie über die Arbeit.'}</p>
              : (
                <ul aria-label={request ? 'Zu dieser Meldung' : 'Zu diesem Schaden'} className="m-0">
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
        {claimCase && claim && (
          <ClaimOfferBlock offer={claimOffer(claimCase, claim.stock)} changed={changed} busy={saving.busy}
            onNew={() => void saving.run(() => toClaim(newClaim))} onShow={(c) => void saving.run(() => toClaim(() => claim.onShow(c)))} />
        )}
        {damage && (
          <AttachedDocuments propertyId={propertyId} subject={`d:${damage.id}`} subjectLabel={`${noun}: ${clipLabel(damage.title, 21)}`} kind={request ? '' : 'foto'}
            date={damage.noticedOn} today={today} />
        )}
      </div>
    </Drawer>
  )
}
