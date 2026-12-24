// Erledigte Arbeit (#801, PR 5, Entwurf 6 und 10.4): Art, Tag, Ort (Haus, Wohnung oder Gerät), bei Prüfung oder Wartung
// an einem Gerät die Prüfpflicht, die sie erledigt (setzt deren letzte Prüfung), Ausführender, Beschreibung, Notiz und die
// verknüpften Kostenpositionen. **Geld steht nie an der Arbeit** (E4): Der Betrag wird als Kostenposition erfasst (Seite
// Kosten oder Beleg im Eingang) und hier nur verknüpft. Logik in workForm.ts. Beim Bearbeiten holt das Fenster die
// Arbeit frisch und schickt den gezeigten Stand als `ifUnchanged` mit (Muster ReminderDrawer).
import { useState } from 'react'
import { api, errorText, fmtDate } from '../api'
import { sameDraft } from '../draft'
import { documentKindFor } from '../documentForm'
import { useOptionalProperty, withProperty } from '../property'
import { ifUnchanged, isStale, staleText, useSeenRecord } from '../staleRecord'
import type { CostItem, Damage, Equipment, Unit, WorkEntry } from '../../../shared/types.ts'
import { workDamageOptions } from '../damageForm'
import { COMMUNITY_INVOICE_NOTE } from '../workInvoice'
import { useSaving } from '../useSaving'
import {
  WORK_KIND_OPTIONS, WORK_STALE_FIELDS, workBody, workCostChoices, workCostEmptyText, workDeleteQuestion, workDutyOptions, workDutyTargets, workFormOf, workKindLabel, renewalHint, withDuty,
  withKind, withPlace, workPlaceOptions, renewableEquipment, workContractors, type WorkField, type WorkPreset,
} from '../workForm'
import { isDamageClosed } from '../../../shared/damages.ts'
import { isWorkKind } from '../../../shared/works.ts'
import { claimCaseOfWork, claimOffer, claimStart } from '../claimStart'
import { unitOfPlace } from '../damageForm'
import AttachedDocuments from './AttachedDocuments'
import ClaimOfferBlock, { type ClaimWay } from './ClaimOfferBlock'
import ContractorField from './ContractorField'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field, { FieldMessage } from './Field'

export const WORK_MONEY_HINT = 'Den Betrag erfassen Sie als Kostenposition auf der Seite Kosten oder über den Beleg im Eingang; hier verknüpfen Sie ihn nur. So zählt er einmal, in Abrechnung, Steuer und „Kosten je Wohnung“.'

export default function WorkDrawer({ propertyId, work, preset, units, equipment, costItems, damages = [], today, onSaved, onClose, onStale, onInvoice, onRenew, onLetter, claim }: {
  propertyId: string | null
  work: WorkEntry | null
  // Vorbelegung aus der Zeile, an der „Arbeit anlegen“ gewählt wurde
  preset?: WorkPreset
  units: readonly Pick<Unit, 'id' | 'name'>[]
  equipment: readonly Equipment[]
  costItems: readonly CostItem[]
  // Schäden des Objekts (#801, PR 7) für „Zum Schaden“; ohne Schaden fehlt das Feld
  damages?: readonly Damage[]
  today: string
  // Mit der Kennung des Gespeicherten; nach dem Löschen ohne
  onSaved: (id?: string) => void
  onClose: () => void
  onStale?: () => void
  // „Kostenposition anlegen“ (Praxisrunde B): ins bestehende Formular der Seite Kosten; die Seite verknüpft danach.
  // `refund` für die Erstattung der Versicherung. Ohne fehlen die Knöpfe.
  onInvoice?: (work: WorkEntry, refund: boolean) => void
  // „Gerät erneuern“ (#893, E6): nach dem Speichern ins Fenster „Erneuern“ des Geräts; ohne fehlt der Knopf.
  onRenew?: (equipment: Equipment) => void
  // „Brief schreiben“ an den Ausführenden (#1228), nach dem Speichern; ohne fehlt der Knopf.
  onLetter?: (work: WorkEntry, name: string) => void
  // „Forderung anlegen“ im Mietkonto (#1125); ohne fehlt der Abschnitt
  claim?: ClaimWay
}) {
  const [form, setForm] = useState(() => workFormOf(work, today, preset, equipment))
  const seen = useSeenRecord(work?.id, work ? [work] : [], {
    load: () => api<WorkEntry[]>(withProperty('/api/works', propertyId)),
    adopt: (now) => setForm(workFormOf(now, today, {}, equipment)),
  })
  const errors = useFormError<WorkField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const creating = work === null
  const places = workPlaceOptions(units, equipment, form.place, useOptionalProperty()?.property?.kind)
  const duties = workDutyOptions(equipment, form)
  const targets = workDutyTargets(units, equipment, form)
  const damageChoices = damages.length > 0 || form.damageId !== '' ? workDamageOptions(damages, form.damageId) : null
  // Gespeicherte und angehakte Verknüpfungen bleiben stehen, auch abgewählt oder nach einem anderen Datum.
  const costs = workCostChoices(costItems, form.doneOn, [...new Set([...(work?.costItemIds ?? []), ...form.costItemIds])], form.kind)
  // Verglichen mit dem gesehenen Stand (nach `adopt` der frisch geholte), nicht mit dem beim Öffnen
  const changed = creating || !sameDraft(form, workFormOf(seen.current ?? work, today, {}, equipment))
  const damage = damages.find((d) => d.id === form.damageId) ?? null
  const refundOpen = damage?.insurance === 'paid'
  const renewable = renewableEquipment(form, equipment, today)
  const addressees = workContractors(form, costItems)
  const path = work ? `/api/works/${encodeURIComponent(work.id)}` : '/api/works'

  // Das Angebot folgt dem Formular (Ort, Tag, Meldung, Kosten), die Vorbelegung dem gespeicherten Stand.
  const claimStock = (w: WorkEntry) => (claim ? { ...claim.stock, works: [...claim.stock.works.filter((x) => x.id !== w.id), w] } : null)
  const draft: WorkEntry | null = work && form.kind !== '' ? {
    ...work, kind: form.kind, doneOn: form.doneOn, unitId: unitOfPlace(form.place, equipment), equipmentId: null, damageId: form.damageId === '' ? null : form.damageId,
    description: form.description, costItemIds: form.costItemIds,
  } : null
  const draftStock = draft && claimStock(draft)
  const claimCase = draft && draftStock ? claimCaseOfWork(draft, draftStock) : null

  // Speichert und gibt die gespeicherte Arbeit zurück; `null` bei einer Meldung.
  async function store(): Promise<WorkEntry | null> {
    const result = workBody(form, today, damages)
    if ('problems' in result) {
      errors.report(result.problems)
      return null
    }
    try {
      const saved = await api<WorkEntry>(withProperty(path, propertyId), { method: creating ? 'POST' : 'PUT', body: JSON.stringify(creating ? result.body : { ...result.body, ...ifUnchanged(seen.current) }) })
      toast(creating ? `${workKindLabel(result.body.kind)} ${preset?.done ? 'eingetragen' : 'angelegt'}.` : `${workKindLabel(result.body.kind)} gespeichert.`)
      return saved
    } catch (e) {
      errors.show(staleText(e, seen.current, WORK_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale?.()
      return null
    }
  }

  async function submit() {
    const saved = await store()
    if (saved) onSaved(saved.id)
  }

  // Eine neue oder geänderte Arbeit wird erst gespeichert, sonst verknüpfte die Seite mit einem Stand, den es nicht gibt.
  async function invoice(refund: boolean) {
    if (!onInvoice) return
    const saved = changed ? await store() : seen.current ?? work
    if (saved) onInvoice(saved, refund)
  }

  // Ins Mietkonto (#1125): bei Änderungen erst speichern.
  async function toClaim(go: (saved: WorkEntry) => void) {
    const saved = changed ? await store() : seen.current ?? work
    if (saved) go(saved)
  }
  const newClaim = (saved: WorkEntry) => {
    const stock = claimStock(saved)
    const c = stock && claimCaseOfWork(saved, stock)
    if (c && stock && claim) claim.onNew(claimStart(c, stock, today))
  }

  // Erst speichern (bei Änderungen), dann das Fenster „Erneuern“ des Geräts.
  async function renew(eq: Equipment) {
    if (!onRenew) return
    const saved = changed ? await store() : seen.current ?? work
    if (saved) onRenew(eq)
  }

  // Der Brief hängt an der Arbeit und nennt sie; Geändertes also erst speichern.
  async function letter(name: string) {
    if (!onLetter) return
    const saved = changed ? await store() : seen.current ?? work
    if (saved) onLetter(saved, name)
  }

  async function remove() {
    if (!work) return
    const ok = await confirm({ title: `${workKindLabel(work.kind)} vom ${work.doneOn.split('-').reverse().join('.')} löschen?`, message: workDeleteQuestion(work), confirmLabel: 'Löschen', danger: true })
    if (!ok) return
    try {
      await api(withProperty(path, propertyId), { method: 'DELETE' })
      toast('Arbeit gelöscht.')
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  const toggleCost = (id: string, on: boolean) =>
    setForm({ ...form, costItemIds: on ? [...form.costItemIds, id] : form.costItemIds.filter((c) => c !== id) })

  return (
    <Drawer open title={work ? 'Arbeit bearbeiten' : preset?.done ? 'Erledigt eintragen' : 'Arbeit anlegen'} width={560} onClose={onClose}
      remove={creating ? undefined : { onRemove: () => void remove() }}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{creating ? 'Anlegen' : 'Speichern'}</button>}>
      <div className="field-group">
        <div className="field-grid">
          <Field label="Art" required {...errors.field('kind')}>
            <select value={form.kind} onChange={(e) => {
              const v = e.target.value
              if (v === '' || isWorkKind(v)) setForm(withKind(form, v))
            }}>
              <option value="">Bitte wählen …</option>
              {WORK_KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="Am" required width="s" {...errors.field('doneOn')}>
            <input type="date" value={form.doneOn} onChange={(e) => setForm({ ...form, doneOn: e.target.value })} />
          </Field>
        </div>
        <Field label="Wo">
          <select value={form.place} onChange={(e) => {
            const v = places.find((o) => o.value === e.target.value)?.value
            if (v !== undefined) setForm(withPlace(form, v))
          }}>
            {places.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {renewalHint(form) && (
          <div className="flex flex-wrap gap-2 items-baseline">
            <p className="muted m-0">{renewalHint(form)}</p>
            {onRenew && renewable && (
              <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => renew(renewable))}>
                {changed ? 'Speichern und Gerät erneuern' : 'Gerät erneuern'}
              </button>
            )}
          </div>
        )}
        {duties && (
          <Field label="Erledigt die Prüfung" hint="Dann gilt dieser Tag als letzte Prüfung, und der nächste Termin rückt weiter.">
            <select value={form.dutyKey} onChange={(e) => {
              const v = duties.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm(withDuty(form, v, equipment))
            }}>
              {duties.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        {targets && (
          <fieldset className="field-group" id={errors.field('dutyEquipmentIds').id} tabIndex={-1}>
            <legend className="field-legend">Erledigt die Prüfung für:</legend>
            <p className="muted m-0">Für jedes angehakte Gerät gilt dieser Tag als letzte Prüfung.</p>
            {errors.field('dutyEquipmentIds').error && <FieldMessage error={errors.field('dutyEquipmentIds').error ?? ''} />}
            {targets.map((t) => (
              <label key={t.id} className="checkline">
                <input type="checkbox" checked={t.checked} onChange={(e) => setForm({
                  ...form, dutyEquipmentIds: e.target.checked ? [...form.dutyEquipmentIds, t.id] : form.dutyEquipmentIds.filter((id) => id !== t.id),
                })} />
                {' '}{t.label}
              </label>
            ))}
          </fieldset>
        )}
        {damageChoices && (
          <Field label="Zur Meldung oder zum Schaden" hint="Die Kosten dieser Arbeit zählen dann dort mit.">
            <select value={form.damageId} onChange={(e) => {
              const v = damageChoices.find((o) => o.value === e.target.value)?.value
              if (v !== undefined) setForm({ ...form, damageId: v, damageDone: v === '' ? false : form.damageDone })
            }}>
              {damageChoices.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </Field>
        )}
        {damage && !isDamageClosed(damage.status) && (
          <label className="checkline">
            <input type="checkbox" checked={form.damageDone} onChange={(e) => setForm({ ...form, damageDone: e.target.checked })} />
            {' '}{damage.kind === 'request' ? 'Meldung damit erledigt' : 'Schaden damit erledigt'}
          </label>
        )}
        <ContractorField label="Ausgeführt von" {...errors.field('contractor')} hint="Leer heißt: der Rechnungssteller der verknüpften Kosten."
          value={form.contractor} onChange={(contractor) => setForm({ ...form, contractor })} />
        {onLetter && addressees.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {addressees.map((name) => (
              <button key={name} type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => letter(name))}>
                {`${changed ? 'Speichern und Brief schreiben' : 'Brief schreiben'}${form.contractor.trim() === '' ? ` an ${name}` : ''} …`}
              </button>
            ))}
          </div>
        )}
        <label className="checkline">
          <input type="checkbox" checked={form.byCommunity} onChange={(e) => setForm({ ...form, byCommunity: e.target.checked })} />
          {' '}Durch die Gemeinschaft der Eigentümer veranlasst
        </label>
        <Field label="Was wurde gemacht" {...errors.field('description')}>
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <fieldset className="field-group">
          <legend className="field-legend">Kosten</legend>
          <p className="muted m-0">{WORK_MONEY_HINT}</p>
          {onInvoice && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => invoice(false))}>
                {changed ? 'Speichern und Kostenposition anlegen' : 'Kostenposition anlegen'}
              </button>
              {form.byCommunity && <p className="muted m-0 basis-full">{COMMUNITY_INVOICE_NOTE}</p>}
              {refundOpen && (
                <button type="button" className="btn small secondary" disabled={saving.busy} onClick={() => void saving.run(() => invoice(true))}>Gutschrift der Versicherung anlegen</button>
              )}
            </div>
          )}
          {costs.length === 0
            ? <p className="muted m-0">{workCostEmptyText(form.doneOn)}</p>
            : costs.map((c) => (
              <label key={c.id} className="checkline">
                <input type="checkbox" checked={form.costItemIds.includes(c.id)} onChange={(e) => toggleCost(c.id, e.target.checked)} />
                {' '}{c.label}
              </label>
            ))}
        </fieldset>
        {claimCase && claim && draftStock && (
          <ClaimOfferBlock offer={claimOffer(claimCase, draftStock)} changed={changed} busy={saving.busy}
            onNew={() => void saving.run(() => toClaim(newClaim))} onShow={(c) => void saving.run(() => toClaim(() => claim.onShow(c)))} />
        )}
        <Field label="Notiz" {...errors.field('note')}>
          <textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </Field>
        {work && (
          <AttachedDocuments propertyId={propertyId} subject={`w:${work.id}`} subjectLabel={`${workKindLabel(work.kind)} vom ${fmtDate(work.doneOn)}`}
            kind={documentKindFor(`w:${work.id}`, { works: [work] })} date={work.doneOn} today={today} />
        )}
      </div>
    </Drawer>
  )
}
