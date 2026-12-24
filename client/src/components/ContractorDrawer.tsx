// Dienstleister anlegen und bearbeiten (#901). Pflicht ist nur der Name. Beim Bearbeiten holt das Fenster ihn frisch und schickt
// den gezeigten Stand als `ifUnchanged` mit (Muster ReminderDrawer). Logik in contractorForm.ts.
import { useState } from 'react'
import type { Contractor, ContractorList } from '../../../shared/types.ts'
import type { ContractorField } from '../../../shared/contractors.ts'
import { api, errorText } from '../api'
import { CONTRACTOR_STALE_FIELDS, contractorBody, contractorFormOf, contractorKey } from '../contractorForm'
import { ifUnchanged, isStale, staleText, useSeenRecord } from '../staleRecord'
import { useSaving } from '../useSaving'
import Drawer from './Drawer'
import { useFormError } from './ErrorSummary'
import { useConfirm, useToast } from './feedback'
import Field from './Field'
import InvoiceAddressHint from './InvoiceAddressHint'

export default function ContractorDrawer({ contractor, name, all, onSaved, onClose, onStale }: {
  contractor: Contractor | null
  // Vorbelegter Name aus „Schon erfasst“
  name?: string
  all: readonly Contractor[]
  onSaved: (id?: string) => void
  onClose: () => void
  onStale: () => void
}) {
  const [form, setForm] = useState(() => contractorFormOf(contractor, name))
  const seen = useSeenRecord(contractor?.id, contractor ? [contractor] : [], {
    load: async () => (await api<ContractorList>('/api/contractors')).contractors,
    adopt: (now) => setForm(contractorFormOf(now)),
  })
  const errors = useFormError<ContractorField>()
  const saving = useSaving()
  const toast = useToast()
  const confirm = useConfirm()
  const path = contractor ? `/api/contractors/${encodeURIComponent(contractor.id)}` : '/api/contractors'
  const renamed = contractor !== null && contractorKey(form.name) !== contractorKey(contractor.name)
  // Nur wer schon irgendwo steht, kann eine Rechnung haben
  const knownName = contractor?.name ?? name
  const set = (id: ContractorField) => (e: { target: { value: string } }) => setForm({ ...form, [id]: e.target.value })

  async function submit() {
    const result = contractorBody(form, all.filter((c) => c.id !== contractor?.id))
    if ('problems' in result) { errors.report(result.problems); return }
    try {
      const saved = await api<Contractor>(path, { method: contractor ? 'PUT' : 'POST', body: JSON.stringify(contractor ? { ...result.body, ...ifUnchanged(seen.current) } : result.body) })
      toast(contractor ? `„${saved.name}“ gespeichert.` : `„${saved.name}“ angelegt.`)
      onSaved(saved.id)
    } catch (e) {
      errors.show(staleText(e, seen.current, CONTRACTOR_STALE_FIELDS) ?? errorText(e))
      if (isStale(e)) onStale()
    }
  }
  async function remove() {
    if (!contractor) return
    if (!(await confirm({ title: `„${contractor.name}“ löschen?`, message: 'Telefon, Anschrift und Notiz gehen verloren. An Arbeiten, Schäden und Kosten bleibt der Name stehen. Über den Verlauf lässt sich der Eintrag zurückholen.', confirmLabel: 'Löschen', danger: true }))) return
    try {
      await api(path, { method: 'DELETE' })
      toast(`„${contractor.name}“ gelöscht.`)
      onSaved()
    } catch (e) {
      errors.show(errorText(e))
    }
  }

  return (
    <Drawer open title={contractor ? `${contractor.name} bearbeiten` : 'Dienstleister anlegen'} width={560} onClose={onClose}
      remove={contractor ? { onRemove: () => void remove() } : undefined}
      value={form} busy={saving.busy} errors={errors} onSubmit={() => void saving.run(submit)}
      actions={<button className="btn" disabled={saving.busy} onClick={() => void saving.run(submit)}>{contractor ? 'Speichern' : 'Anlegen'}</button>}>
      <div className="field-group">
        <Field label="Name" required {...errors.field('name')} hint="Firma oder Person, so wie sie auf der Rechnung steht.">
          <input value={form.name} onChange={set('name')} />
        </Field>
        {renamed && <p className="muted m-0">Der neue Name gilt auch in allen Arbeiten, Schäden und Meldungen, in denen „{contractor.name}“ steht. Kosten behalten den Namen der Rechnung.</p>}
        <div className="field-grid">
          <Field label="Gewerk" {...errors.field('trade')}><input value={form.trade} placeholder="z. B. Sanitär" onChange={set('trade')} /></Field>
          <Field label="Ansprechpartner" {...errors.field('contactPerson')}><input value={form.contactPerson} onChange={set('contactPerson')} /></Field>
        </div>
        <div className="field-grid">
          <Field label="Telefon" {...errors.field('phone')}><input type="tel" value={form.phone} onChange={set('phone')} /></Field>
          <Field label="Notdienst" {...errors.field('emergencyPhone')}><input type="tel" value={form.emergencyPhone} onChange={set('emergencyPhone')} /></Field>
        </div>
        <Field label="E-Mail" {...errors.field('email')}><input type="text" inputMode="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Anschrift" {...errors.field('address')}><input value={form.address} placeholder="Straße 1, 12345 Ort" onChange={set('address')} /></Field>
        {form.address.trim() === '' && knownName !== undefined && <InvoiceAddressHint nameKey={contractorKey(knownName)} onTake={(address) => setForm((now) => ({ ...now, address }))} />}
        <Field label="Ihre Kundennummer" {...errors.field('customerNumber')} hint="Unter der die Firma Sie führt."><input value={form.customerNumber} onChange={set('customerNumber')} /></Field>
        <Field label="Notiz" {...errors.field('note')}><textarea rows={3} value={form.note} onChange={set('note')} /></Field>
      </div>
    </Drawer>
  )
}
