// Das Seitenfenster eines Geräts der Ausstattung (#801, Entwurf 10.2): Ort, Art, Anzahl und „Eingebaut seit (Jahr
// genügt)“ offen, alles Weitere zugeklappt unter „Weitere Angaben“ (Bezeichnung, Hersteller, Modell, Zustand, Eigentum
// mit den Angaben zum Mieter, Zuständigkeit, Heizanlage, Notiz, „Ausgebaut am“ und die Fragen der Art mit „Weiß ich
// nicht“). Logik in equipmentForm.ts. Anlegen über `POST /api/equipment`, mit `eq` Bearbeiten über `PUT` mit dem Stand
// beim Öffnen (`ifUnchanged`); beim Öffnen holt es den Datensatz frisch (`useSeenRecord`, Durchsicht K4).
import { useState } from 'react'
import { api, errorText } from '../api'
import {
  CONDITION_OPTIONS, EQUIPMENT_STALE_FIELDS, HOUSE, OWNERSHIP_OPTIONS, answerOptions, emptyEquipmentForm, equipmentFormBody, equipmentKindOptions,
  equipmentFieldsOf, formFromEquipment, kindForPlace, placeOptions, responsibleOptions, takesHeatingPlant, tenantOptions, withKind, asksCertificateUnits, certificateUnits, type EquipmentField, type EquipmentFormState, lastDoneDuties } from '../equipmentForm'
import { withProperty } from '../property'
import { ifUnchanged, isStale, staleText, useSeenRecord } from '../staleRecord'
import { EQUIPMENT_QUESTIONS } from '../../../shared/equipment.ts'
import { kindSpec } from '../../../shared/maintenance/catalog.ts'
import type { Equipment, HeatingPlant, PropertyKind, Tenancy, Unit } from '../../../shared/types.ts'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useToast } from './feedback'
import Field from './Field'

const hasExtras = (f: EquipmentFormState): boolean =>
  f.label !== '' || f.manufacturer !== '' || f.model !== '' || f.condition !== '' || f.ownership !== '' || f.responsible !== ''
  || f.heatingPlantId !== '' || f.note !== '' || f.removedOn !== ''

export default function EquipmentDrawer({ propertyId, propertyKind, units, tenancies, plants, eq, unitId: initialUnit = null, removeOn, onSaved, onClose, onStale, onDelete }: {
  // „Löschen …“ im Fuß beim Bearbeiten (#991: gelöscht wird im Fenster, nicht im Menü). Fragt selbst, ergibt false bei
  // „Abbrechen“ und wirft bei einer Ablehnung; die steht dann in der Sammelmeldung.
  onDelete?: () => Promise<boolean>
  propertyId: string | null
  propertyKind: PropertyKind | null
  units: readonly Unit[]
  tenancies: readonly Tenancy[]
  plants: readonly HeatingPlant[]
  // Das gespeicherte Gerät zum Bearbeiten; ohne wird angelegt.
  eq?: Equipment
  // Beim Anlegen der vorgewählte Ort (null: ganzes Haus).
  unitId?: string | null
  // „Ausbauen“: „Ausgebaut am“ mit diesem Tag vorbelegt (deutsch, „05.12.2026“).
  removeOn?: string
  onSaved: (eq: Equipment) => void
  onClose: () => void
  onStale?: () => void
}) {
  const [unitId, setUnitId] = useState<string>(() => (eq ? eq.unitId : initialUnit) ?? HOUSE)
  const place = unitId === HOUSE ? 'property' : 'unit'
  const start = eq ? formFromEquipment(eq) : emptyEquipmentForm(place)
  const [form, setForm] = useState<EquipmentFormState>(() => (removeOn ? { ...start, removedOn: removeOn } : start))
  const [extrasOpen, setExtrasOpen] = useState(() => removeOn !== undefined || hasExtras(form))
  // Der Stand beim Öffnen, frisch geholt: Weicht er von der Liste ab und hat der Nutzer noch nichts getan, zeigt das
  // Fenster ihn (client/CLAUDE.md, „Ein Formular, das einen Datensatz ganz schickt …“).
  const seen = useSeenRecord(eq?.id, eq ? [eq] : [], {
    load: () => api<Equipment[]>(withProperty('/api/equipment', propertyId)),
    adopt: (now) => {
      const next = formFromEquipment(now)
      setUnitId(now.unitId ?? HOUSE)
      setForm(removeOn ? { ...next, removedOn: removeOn } : next)
    },
  })
  // Die Zahl der Wohnungen beantwortet Fragen wie „mindestens 6 Wohnungen?“ vor (Praxisrunde A); Zimmer zählen nicht.
  const stock = { unitCount: units.filter((u) => !u.parentUnitId).length, propertyKind }
  // Beim Anlegen je wiederkehrender Pflicht die letzte Prüfung (Durchsicht M1); folgt den Antworten oben.
  const lastDoneQuestions = eq ? [] : lastDoneDuties(form, stock)
  const errors = useFormError<EquipmentField>()
  const saving = useSaving()
  const toast = useToast()
  const spec = kindSpec(form.kind)
  const unitOrNull = unitId === HOUSE ? null : unitId
  const kinds = equipmentKindOptions(place, eq?.kind)
  const places = placeOptions(units, eq ? eq.unitId : null, propertyKind)
  const ownPlants = plants.filter((p) => propertyId === null || p.propertyId === propertyId)
  const plantOptions = [{ value: '', label: 'Keine' }, ...ownPlants.map((p) => ({ value: p.id, label: p.name }))]
  if (form.heatingPlantId !== '' && !plantOptions.some((o) => o.value === form.heatingPlantId)) plantOptions.push({ value: form.heatingPlantId, label: 'Andere Anlage' })

  async function submit() {
    const result = equipmentFormBody(form, stock)
    if ('problems' in result) {
      errors.report(result.problems)
      if (result.problems.some((p) => p.field !== 'quantity' && p.field !== 'installedOn' && p.field !== 'kind' && p.field !== 'answers')) setExtrasOpen(true)
      return
    }
    const body = { ...result.body, unitId: unitOrNull }
    try {
      const saved = eq
        ? await api<Equipment>(withProperty(`/api/equipment/${encodeURIComponent(eq.id)}`, propertyId), { method: 'PUT', body: JSON.stringify({ ...body, ...ifUnchanged(seen.current) }) })
        : await api<Equipment>(withProperty('/api/equipment', propertyId), { method: 'POST', body: JSON.stringify(body) })
      toast(eq ? `„${saved.label}“ gespeichert.` : `„${saved.label}“ angelegt.`)
      onSaved(saved)
    } catch (e) {
      errors.show((eq ? staleText(e, seen.current, EQUIPMENT_STALE_FIELDS) : null) ?? errorText(e))
      if (isStale(e)) onStale?.()
    }
  }

  const set = (patch: Partial<EquipmentFormState>) => setForm({ ...form, ...patch })
  const tenant = form.ownership === 'tenant'
  const fields = equipmentFieldsOf(form.kind)

  return (
    <Drawer open title={eq ? `${eq.label} ${removeOn ? 'ausbauen' : 'bearbeiten'}` : fields.create} width={540} onClose={onClose}
      value={{ form, unitId }} changedFrom={removeOn ? { value: { form: start, unitId } } : undefined}
      busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      remove={eq && !removeOn && onDelete ? { onRemove: () => void onDelete().catch((e: unknown) => errors.show(errorText(e))) } : undefined}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{eq ? 'Speichern' : 'Anlegen'}</button>}>
      <div className="field-group">
        <Field label="Wo">
          <select value={unitId} onChange={(e) => {
            const chosen = places.find((o) => o.value === e.target.value)?.value
            if (chosen === undefined) return
            setUnitId(chosen)
            setForm(kindForPlace({ ...form, tenantTenancyId: '' }, chosen === HOUSE ? 'property' : 'unit'))
          }}>
            {places.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        <Field label="Art">
          <select value={form.kind} onChange={(e) => {
            const kind = kinds.find((o) => o.value === e.target.value)?.value
            if (kind) setForm(withKind(form, kind))
          }}>
            {kinds.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {fields.device && (
          <Field label="Anzahl" required width="s" {...errors.field('quantity')}>
            <input inputMode="numeric" value={form.quantity} onChange={(e) => set({ quantity: e.target.value })} />
          </Field>
        )}
        <Field label={fields.installedOn} width="s" {...errors.field('installedOn')} hint="Etwa 2018, 03.2018 oder 15.03.2018. Leer heißt unbekannt.">
          <input value={form.installedOn} onChange={(e) => set({ installedOn: e.target.value })} />
        </Field>
        {spec.questions.length > 0 && (
          <fieldset className="field-group">
            <legend className="field-legend">{fields.questions}</legend>
        {spec.questions.map((q) => {
          const options = answerOptions(q, stock)
          const value = form.answers[q] ?? ''
          const setAnswer = (v: string) => set({ answers: { ...form.answers, [q]: v } })
          return (
            <Field key={q} label={EQUIPMENT_QUESTIONS[q].text} {...(options ? {} : { width: 's' as const, ...errors.field('answers') })} hint={options ? undefined : 'Leer heißt „Weiß ich nicht“.'}>
              {options
                ? (
                  <select value={value} onChange={(e) => {
                    const v = options.find((o) => o.value === e.target.value)?.value
                    if (v !== undefined) setAnswer(v)
                  }}>
                    {(options.some((o) => o.value === value) ? options : [...options, { value, label: value }]).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                )
                : <input inputMode="decimal" value={value} onChange={(e) => setAnswer(e.target.value)} />}
            </Field>
          )
        })}
          </fieldset>
        )}
        {asksCertificateUnits(form, units) && (
          <>
            <Field label="Gilt für" hint="Ein Energieausweis gilt für ein Gebäude (§ 79 Abs. 2 GModG). Stehen in diesem Objekt mehrere, legen Sie je Gebäude einen an und wählen seine Wohnungen.">
              <select value={form.onlyUnits ? 'units' : 'all'} onChange={(e) => set({ onlyUnits: e.target.value === 'units' })}>
                <option value="all">Ganzes Objekt</option>
                <option value="units">Nur diese Wohnungen</option>
              </select>
            </Field>
            {form.onlyUnits && (
              <fieldset className="grid gap-1">
                <legend className="field-legend">Wohnungen, für die der Ausweis gilt</legend>
                {certificateUnits(units, form.forUnitIds).map((u) => (
                  <label key={u.id} className="checkline">
                    <input type="checkbox" checked={form.forUnitIds.includes(u.id)} {...errors.field('forUnitIds')}
                      onChange={(e) => set({ forUnitIds: e.target.checked ? [...form.forUnitIds, u.id] : form.forUnitIds.filter((id) => id !== u.id) })} />
                    <span>{u.name}{u.address?.trim() ? <span className="muted">{` (${u.address.trim()})`}</span> : null}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        {lastDoneQuestions.map((q, i) => (
          <Field key={q.dutyKey} label={q.label} width="s" hint={i === lastDoneQuestions.length - 1 ? 'Leer heißt: weiß ich nicht. Dann steht die Prüfung unter „Datum der letzten Prüfung fehlt“, nicht als überfällig.' : undefined}>
            <input type="date" value={form.lastDone[q.dutyKey] ?? ''} onChange={(e) => set({ lastDone: { ...form.lastDone, [q.dutyKey]: e.target.value } })} />
          </Field>
        ))}
        <details open={extrasOpen} onToggle={(e) => setExtrasOpen(e.currentTarget.open)}>
          <summary>Weitere Angaben</summary>
          <div className="field-group">
            <Field label="Bezeichnung" {...errors.field('label')} hint={`Leer heißt „${spec.label}“.`}>
              <input value={form.label} onChange={(e) => set({ label: e.target.value })} />
            </Field>
            {fields.device && (<>
            <div className="field-grid">
              <Field label="Hersteller" width="m" {...errors.field('manufacturer')}>
                <input value={form.manufacturer} onChange={(e) => set({ manufacturer: e.target.value })} />
              </Field>
              <Field label="Modell" width="m" {...errors.field('model')}>
                <input value={form.model} onChange={(e) => set({ model: e.target.value })} />
              </Field>
            </div>
            <Field label="Zustand">
              <select value={form.condition} onChange={(e) => {
                const v = CONDITION_OPTIONS.find((o) => o.value === e.target.value)?.value
                if (v !== undefined) set({ condition: v })
              }}>
                {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            <Field label="Eigentum">
              <select value={form.ownership} onChange={(e) => {
                const v = OWNERSHIP_OPTIONS.find((o) => o.value === e.target.value)?.value
                if (v !== undefined) set({ ownership: v })
              }}>
                {OWNERSHIP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            {tenant && (
              <>
                <Field label="Eingebaut von" hint="Vom Mieter Eingebautes zählt bei einer Mieterhöhung auf die Vergleichsmiete nicht mit, außer Sie haben ihm die Kosten erstattet.">
                  <select value={form.tenantTenancyId} onChange={(e) => set({ tenantTenancyId: e.target.value })}>
                    {tenantOptions(tenancies, unitOrNull, form.tenantTenancyId).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </Field>
                <Field label="Haben Sie es dem Mieter erstattet?">
                  <select value={form.tenantReimbursed} onChange={(e) => {
                    const v = e.target.value
                    if (v === '' || v === 'yes' || v === 'no') set({ tenantReimbursed: v })
                  }}>
                    <option value="">Nicht angegeben</option>
                    <option value="yes">Ja</option>
                    <option value="no">Nein</option>
                  </select>
                </Field>
              </>
            )}
            <Field label="Zuständig für Prüfung und Wartung">
              <select value={form.responsible} onChange={(e) => {
                const options = responsibleOptions(form, unitOrNull, propertyKind)
                const v = options.find((o) => o.value === e.target.value)?.value
                if (v !== undefined) set({ responsible: v })
              }}>
                {responsibleOptions(form, unitOrNull, propertyKind).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Field>
            </>)}
            {takesHeatingPlant(form.kind) && ownPlants.length > 0 && (
              <Field label="Heizanlage" hint="Die Anlage der Heizkostenabrechnung, zu der das Gerät gehört.">
                <select value={form.heatingPlantId} onChange={(e) => set({ heatingPlantId: e.target.value })}>
                  {plantOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </Field>
            )}
            <Field label={fields.removedOn} width="s" {...errors.field('removedOn')} hint="Jahr, Monat oder Tag. Ein ausgebautes Gerät bleibt im Verlauf und steht unter „Ausgebaute zeigen“.">
              <input value={form.removedOn} onChange={(e) => set({ removedOn: e.target.value })} />
            </Field>
            <Field label="Notiz" {...errors.field('note')}>
              <textarea rows={3} value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          </div>
        </details>
      </div>
    </Drawer>
  )
}
